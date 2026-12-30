-- Publishing the approved posts. A timer calls the app every minute; the app claims work here, one post at a time for
-- each channel, and writes down every step before and after talking to Meta.
--
-- What makes sure that nothing goes out twice:
-- 1. A channel has one worker at a time (claim_targets), and an old worker cannot send (start_sending).
-- 2. "sending_since" is saved before asking Meta to publish. While it is set, nobody sends again:
--    the app first has to find out on Meta how it went.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Off until the channel has been tried: posts for it cannot even be approved.
alter table public.channels add column can_publish boolean not null default false;

alter table public.post_targets
  drop column meta_id,
  -- Page or profile chosen when the publication began: a later change of the channel must not move it.
  add column destination_id text,
  -- Set when the person tries again after an error; otherwise the time of the post counts.
  add column due_at timestamptz,
  add column claim_id uuid,
  add column claimed_until timestamptz,
  add column next_try_at timestamptz;

-- What goes out on a channel: one row for a post or a carousel, one for each image of a story.
create table public.publications (
  target_id uuid not null references public.post_targets (id) on delete cascade,
  position smallint not null check (position >= 0),
  -- Photos or containers prepared on Meta, still invisible.
  uploads text[] not null default '{}',
  sending_since timestamptz,
  -- The person looked on Meta and says that it did not go out.
  confirmed_absent boolean not null default false,
  published_at timestamptz,
  meta_id text,
  primary key (target_id, position)
);
alter table public.publications enable row level security;
revoke all on public.publications from anon, authenticated;
grant select, insert, update, delete on public.publications to service_role;

-- Also true when the outcome is unknown: an edit would lose track of what may be out.
create or replace function public.post_is_frozen(p_post_id uuid, p_status public.post_status) returns boolean
language sql stable set search_path = '' as $$
  select p_status in ('publishing', 'published') or exists (
    select 1 from public.post_targets where post_id = p_post_id and status in ('publishing', 'published')
  ) or exists (
    select 1 from public.publications join public.post_targets on post_targets.id = target_id
    where post_id = p_post_id and (sending_since is not null or published_at is not null)
  )
$$;

create or replace function public.approve_post(p_post_id uuid, p_version timestamptz) returns void
language plpgsql set search_path = '' as $$
declare
  post public.posts := public.lock_post(p_post_id, p_version);
  images integer := (select count(*) from public.post_media where post_id = p_post_id);
begin
  if post.status <> 'draft' then raise exception 'not_draft'; end if;
  if post.scheduled_at is null or post.scheduled_at <= now()
     or not exists (select 1 from public.post_targets where post_id = p_post_id)
     or (post.type = 'single' and images <> 1)
     or (post.type = 'carousel' and images not between 2 and 20)
     or (post.type = 'story' and images not between 1 and 20) then
    raise exception 'incomplete';
  end if;
  if exists (
    select 1 from public.post_targets join public.channels on channels.id = channel_id
    where post_id = p_post_id and (channels.status <> 'connected' or not can_publish)
  ) then
    raise exception 'not_connected';
  end if;
  update public.posts set status = 'approved', approved_at = now() where id = p_post_id;
  insert into public.activity_log (actor, action, post_id) values ('person', 'approved', p_post_id);
end $$;

-- Every function below locks the post first, so that they cannot wait for each other in a circle.
create function public.lock_target(p_target_id uuid) returns public.post_targets
language plpgsql set search_path = '' as $$
declare
  target public.post_targets;
begin
  perform 1 from public.posts where id = (select post_id from public.post_targets where id = p_target_id) for update;
  select * into target from public.post_targets where id = p_target_id for update;
  if not found then raise exception 'not_found'; end if;
  return target;
end $$;

-- Ends a target, and the post with it when it was the last one. Without an error, it is published.
create function public.close_target(p_target_id uuid, p_error text default null) returns void
language plpgsql set search_path = '' as $$
declare
  target public.post_targets := public.lock_target(p_target_id);
begin
  update public.post_targets set
    status = case when p_error is null then 'published' else 'error' end::public.target_status,
    error = p_error, claim_id = null, claimed_until = null, next_try_at = null
  where id = p_target_id;
  insert into public.activity_log (actor, action, post_id, details)
  values ('timer', case when p_error is null then 'published' else 'failed' end, target.post_id,
    jsonb_strip_nulls(jsonb_build_object('channel_id', target.channel_id, 'error', p_error)));
  update public.posts set status = (
    case when exists (select 1 from public.post_targets where post_id = target.post_id and status = 'error')
      then 'error' else 'published' end)::public.post_status
  where id = target.post_id and not exists (
    select 1 from public.post_targets where post_id = target.post_id and status in ('pending', 'publishing'));
end $$;

-- The next post to go out on a channel: by time, then in order of creation.
create function public.next_target(p_channel_id uuid)
returns table (target_id uuid, post_id uuid, due timestamptz)
language sql stable set search_path = '' as $$
  select post_targets.id, posts.id, coalesce(due_at, scheduled_at)
  from public.post_targets join public.posts on posts.id = post_targets.post_id
  where channel_id = p_channel_id and post_targets.status in ('pending', 'publishing')
    and posts.status in ('approved', 'publishing') and coalesce(due_at, scheduled_at) <= now()
  order by coalesce(due_at, scheduled_at), posts.created_at, posts.id
  limit 1
$$;

-- Gives the caller at most one target for each channel, and nobody else can have them for six minutes.
-- The app runs for five at most. A post waits until the one before it, on the same channel, is over.
create function public.claim_targets() returns setof jsonb
language plpgsql set search_path = '' as $$
declare
  channel public.channels;
  head record;
  target public.post_targets;
  post public.posts;
  problem text;
begin
  for channel in select * from public.channels where can_publish order by id for no key update skip locked loop
    loop
      select * into head from public.next_target(channel.id);
      exit when not found;
      -- Being edited right now: next minute.
      perform 1 from public.posts where id = head.post_id for update skip locked;
      exit when not found;
      -- Read again now that nobody can change it.
      exit when head.target_id is distinct from (select target_id from public.next_target(channel.id));
      select * into target from public.post_targets where id = head.target_id for update;
      select * into post from public.posts where id = head.post_id;
      exit when target.claimed_until > now() or target.next_try_at > now();

      problem := case
        when channel.status <> 'connected' then 'disconnected'
        when target.destination_id <> channel.meta_id then 'channel_changed'
        -- What may already be out still has to be checked, however late.
        when coalesce(target.due_at, post.scheduled_at) < now() - interval '1 hour' and not exists (
          select 1 from public.publications
          where target_id = target.id and sending_since is not null and published_at is null) then 'late'
      end;
      if problem is not null then
        perform public.close_target(target.id, problem);
        continue;
      end if;

      update public.posts set status = 'publishing' where id = post.id and status = 'approved';
      update public.post_targets set status = 'publishing', destination_id = channel.meta_id,
        claim_id = gen_random_uuid(), claimed_until = now() + interval '6 minutes', next_try_at = null
      where id = target.id returning * into target;
      insert into public.publications (target_id, position)
      select target.id, index from generate_series(0, case when post.type = 'story'
        then (select count(*)::integer - 1 from public.post_media where post_id = post.id) else 0 end) index
      on conflict do nothing;

      return next jsonb_build_object(
        'targetId', target.id, 'claim', target.claim_id, 'channelId', channel.id, 'platform', channel.platform,
        'accountId', channel.meta_id, 'type', post.type, 'caption', post.caption,
        'token', (select token_encrypted from public.channel_secrets where channel_id = channel.id),
        'images', (select jsonb_agg(jsonb_build_object('path', storage_path, 'alt', alt_text) order by position)
                   from public.post_media where post_id = post.id),
        'parts', (select jsonb_agg(jsonb_build_object('position', position, 'uploads', uploads,
                    'sendingSince', sending_since, 'confirmedAbsent', confirmed_absent,
                    'published', published_at is not null) order by position)
                  from public.publications where target_id = target.id));
      exit;
    end loop;
  end loop;
end $$;

create function public.save_uploads(p_target_id uuid, p_claim uuid, p_position integer, p_uploads text[]) returns void
language plpgsql set search_path = '' as $$
begin
  if (public.lock_target(p_target_id)).claim_id is distinct from p_claim then raise exception 'claim_lost'; end if;
  update public.publications set uploads = p_uploads
  where target_id = p_target_id and position = p_position and sending_since is null and published_at is null;
  if not found then raise exception 'claim_lost'; end if;
end $$;

-- The only way to be allowed to publish. "ok" is given once, until the outcome of that attempt is known.
create function public.start_sending(p_target_id uuid, p_claim uuid, p_position integer) returns text
language plpgsql set search_path = '' as $$
declare
  target public.post_targets := public.lock_target(p_target_id);
begin
  -- The request to Meta may last a minute: it has to end while the claim is still valid.
  if target.claim_id is distinct from p_claim or target.status <> 'publishing'
     or target.claimed_until < now() + interval '90 seconds' then
    return 'lost';
  end if;
  if (select coalesce(target.due_at, scheduled_at) from public.posts where id = target.post_id)
     < now() - interval '1 hour' then
    return 'late';
  end if;
  update public.publications set sending_since = now(), confirmed_absent = false
  where target_id = p_target_id and position = p_position and sending_since is null and published_at is null
    -- The images of a story go out in order.
    and not exists (select 1 from public.publications earlier where earlier.target_id = p_target_id
      and earlier.position < p_position and earlier.published_at is null);
  return case when found then 'ok' else 'lost' end;
end $$;

-- No claim needed: if it is out, it is out.
create function public.mark_published(p_target_id uuid, p_position integer, p_meta_id text) returns void
language plpgsql set search_path = '' as $$
begin
  perform public.lock_target(p_target_id);
  update public.publications set published_at = now(), sending_since = null, meta_id = p_meta_id
  where target_id = p_target_id and position = p_position and published_at is null;
  update public.post_targets set attempts = 0, error = null where id = p_target_id;
  if not exists (select 1 from public.publications where target_id = p_target_id and published_at is null) then
    perform public.close_target(p_target_id);
  end if;
end $$;

create function public.release_target(p_target_id uuid, p_claim uuid, p_seconds integer) returns void
language plpgsql set search_path = '' as $$
begin
  if (public.lock_target(p_target_id)).claim_id is distinct from p_claim then return; end if;
  update public.post_targets set claim_id = null, claimed_until = null,
    next_try_at = now() + make_interval(secs => p_seconds)
  where id = p_target_id;
end $$;

-- Three attempts for each publication, the second after a minute and the third after three more.
create function public.fail_target(
  p_target_id uuid, p_claim uuid, p_position integer, p_error text,
  p_retry boolean, p_keep_sending boolean, p_keep_uploads boolean, p_token_refused boolean
) returns void
language plpgsql set search_path = '' as $$
declare
  target public.post_targets := public.lock_target(p_target_id);
  again boolean := p_retry and target.attempts < 2;
begin
  if target.claim_id is distinct from p_claim then return; end if;
  update public.publications set
    sending_since = case when p_keep_sending then sending_since end,
    uploads = case when p_keep_sending or (p_keep_uploads and again) then uploads else '{}' end
  where target_id = p_target_id and position = p_position and published_at is null;
  update public.post_targets set attempts = attempts + 1, error = p_error, claim_id = null, claimed_until = null,
    next_try_at = now() + case when attempts = 0 then interval '1 minute' else interval '3 minutes' end
  where id = p_target_id;
  if p_token_refused then
    update public.channels set status = 'error' where id = target.channel_id and meta_id = target.destination_id;
  end if;
  if not again then perform public.close_target(p_target_id, p_error); end if;
end $$;

-- The person tries again, now, only what did not go out. No actor: never call it from the MCP server.
create function public.retry_post(p_post_id uuid, p_version timestamptz) returns void
language plpgsql set search_path = '' as $$
declare
  post public.posts;
begin
  select * into post from public.posts where id = p_post_id for update;
  if not found then raise exception 'not_found'; end if;
  if post.updated_at is distinct from p_version then raise exception 'stale'; end if;
  if post.status <> 'error' then raise exception 'not_error'; end if;
  if exists (
    select 1 from public.post_targets join public.channels on channels.id = channel_id
    where post_id = p_post_id and post_targets.status = 'error'
      and (channels.status <> 'connected' or not can_publish or destination_id <> channels.meta_id)
  ) then
    raise exception 'not_connected';
  end if;
  update public.publications set confirmed_absent = true
  where sending_since is not null and published_at is null
    and target_id in (select id from public.post_targets where post_id = p_post_id and status = 'error');
  update public.post_targets set status = 'pending', attempts = 0, error = null, due_at = now()
  where post_id = p_post_id and status = 'error';
  update public.posts set status = 'approved', approved_at = now() where id = p_post_id;
  insert into public.activity_log (actor, action, post_id) values ('person', 'retried', p_post_id);
end $$;

-- The timer. It does nothing until the address of the app and the secret are in the Vault:
--   select vault.create_secret('https://.../api/pubblica', 'publisher_url');
--   select vault.create_secret('...', 'publisher_secret');
create function public.call_publisher() returns void
language plpgsql set search_path = '' as $$
declare
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'publisher_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'publisher_secret');
begin
  if url is null or secret is null or not exists (
    select 1 from public.channels cross join lateral public.next_target(channels.id) where can_publish
  ) then
    return;
  end if;
  perform net.http_post(url := url, body := '{}'::jsonb, timeout_milliseconds := 10000,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret));
end $$;

select cron.schedule('publish', '* * * * *', 'select public.call_publisher()');
select cron.schedule('clean-timer-history', '0 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
revoke execute on function public.call_publisher() from service_role;
