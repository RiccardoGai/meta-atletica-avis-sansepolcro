-- Emails to the person when something needs them, and the daily check of the tokens.
-- The database writes down each alert together with its cause, so none is lost if the app stops; the app sends them.

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('post_failed', 'channel_error', 'channel_expiring')),
  channel_id uuid not null references public.channels (id) on delete cascade,
  post_id uuid references public.posts (id) on delete cascade,
  error text,
  created_at timestamptz not null default now(),
  next_try_at timestamptz not null default now(),
  sent_at timestamptz,
  check ((kind = 'post_failed') = (post_id is not null))
);
create index alerts_to_send_idx on public.alerts (next_try_at) where sent_at is null;
alter table public.alerts enable row level security;
revoke all on public.alerts from anon, authenticated;
grant select, insert, update, delete on public.alerts to service_role;

alter table public.channels
  -- Last time Meta said that the token works.
  add column token_checked_at timestamptz,
  add column next_check_at timestamptz not null default now();

create function public.alert_failed_target() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.alerts (kind, channel_id, post_id, error)
  values ('post_failed', new.channel_id, new.post_id, new.error);
  return null;
end $$;
create trigger alert_failed_target after update on public.post_targets
for each row when (new.status = 'error' and old.status <> 'error') execute function public.alert_failed_target();

create function public.alert_channel_error() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.alerts (kind, channel_id) values ('channel_error', new.id);
  return null;
end $$;
create trigger alert_channel_error after update on public.channels
for each row when (new.status = 'error' and old.status <> 'error') execute function public.alert_channel_error();

-- Connecting a channel again passes through "disconnected": what was known about the old token goes away.
create function public.forget_token_check() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.token_checked_at := null;
  new.next_check_at := now();
  return new;
end $$;
create trigger forget_token_check before update on public.channels
for each row when (new.status = 'disconnected') execute function public.forget_token_check();

-- An alert not confirmed is given again after ten minutes, for two days: at worst an email arrives twice.
create function public.claim_alerts() returns setof jsonb
language sql set search_path = '' as $$
  with claimed as (
    update public.alerts set next_try_at = now() + interval '10 minutes'
    where id in (
      select id from public.alerts
      where sent_at is null and next_try_at <= now() and created_at > now() - interval '2 days'
      for update skip locked
    )
    returning *
  )
  select jsonb_build_object(
    'id', claimed.id, 'kind', claimed.kind, 'error', claimed.error, 'brand', brands.name,
    'platform', channels.platform, 'expiresAt', channels.token_expires_at,
    'postId', posts.id, 'caption', posts.caption, 'scheduledAt', posts.scheduled_at)
  from claimed
  join public.channels on channels.id = claimed.channel_id
  join public.brands on brands.id = channels.brand_id
  left join public.posts on posts.id = claimed.post_id
  order by claimed.created_at, claimed.id
$$;

create function public.confirm_alerts(p_ids uuid[]) returns void
language sql set search_path = '' as $$
  update public.alerts set sent_at = now() where id = any (p_ids) and sent_at is null
$$;

-- A check that does not end is tried again after an hour.
create function public.claim_token_checks() returns setof jsonb
language sql set search_path = '' as $$
  with claimed as (
    update public.channels set next_check_at = now() + interval '1 hour'
    where id in (
      select id from public.channels where status = 'connected' and next_check_at <= now() for update skip locked
    )
    returning id, platform
  )
  select jsonb_build_object('channelId', claimed.id, 'platform', claimed.platform, 'token', token_encrypted)
  from claimed join public.channel_secrets on channel_id = claimed.id
$$;

-- p_token is the encrypted token that was checked: if the channel was connected again meanwhile, the answer is old.
create function public.save_token_check(p_channel_id uuid, p_token text, p_valid boolean, p_expires_at timestamptz)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.channels where id = p_channel_id and status = 'connected' for update;
  if not found or not exists (
    select 1 from public.channel_secrets where channel_id = p_channel_id and token_encrypted = p_token
  ) then
    return;
  end if;
  if not p_valid then
    update public.channels set status = 'error' where id = p_channel_id;
    return;
  end if;
  update public.channels set token_checked_at = now(), token_expires_at = p_expires_at,
    next_check_at = now() + interval '1 day'
  where id = p_channel_id;
  if p_expires_at < now() + interval '14 days' and not exists (
    select 1 from public.alerts
    where channel_id = p_channel_id and kind = 'channel_expiring' and created_at > now() - interval '5 days'
  ) then
    insert into public.alerts (kind, channel_id) values ('channel_expiring', p_channel_id);
  end if;
end $$;

-- The same timer as before, which now also calls the app for alerts and checks.
create or replace function public.call_publisher() returns void
language plpgsql set search_path = '' as $$
declare
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'publisher_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'publisher_secret');
begin
  if url is null or secret is null or not (
    exists (select 1 from public.channels cross join lateral public.next_target(channels.id) where can_publish)
    or exists (select 1 from public.alerts
      where sent_at is null and next_try_at <= now() and created_at > now() - interval '2 days')
    or exists (select 1 from public.channels where status = 'connected' and next_check_at <= now())
  ) then
    return;
  end if;
  perform net.http_post(url := url, body := '{}'::jsonb, timeout_milliseconds := 10000,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret));
end $$;

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
revoke execute on function public.call_publisher() from service_role;
