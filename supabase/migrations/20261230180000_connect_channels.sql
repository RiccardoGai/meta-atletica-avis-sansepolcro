-- Connecting the channels to Meta. Tokens arrive here already encrypted by the server (src/lib/token-crypto.ts).

-- The name on Meta (page name or @username), so that the person can see where posts will go.
alter table public.channels add column meta_name text;

-- The sign-in to Meta between coming back from Facebook and matching the pages with the clubs.
-- One row at most, deleted as soon as the channels are saved.
create table public.meta_login (
  id boolean primary key default true check (id),
  token_encrypted text not null,
  created_at timestamptz not null default now()
);
alter table public.meta_login enable row level security;
revoke all on public.meta_login from anon, authenticated;
grant select, insert, update, delete on public.meta_login to service_role;

-- p_channels: [{"id", "meta_id", "meta_name", "token"}, ...]. Without meta_id the channel is disconnected.
-- No actor: only the person can do it. Never call it from the MCP server.
create function public.connect_channels(p_channels jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  changed uuid[];
begin
  perform 1 from public.channels where id in (select (item ->> 'id')::uuid from jsonb_array_elements(p_channels) item)
  order by id for update;

  -- An approval was given for the old destination: it does not count for another page or profile.
  select coalesce(array_agg(channels.id), '{}') into changed
  from jsonb_array_elements(p_channels) item join public.channels on channels.id = (item ->> 'id')::uuid
  where channels.meta_id is not null and channels.meta_id is distinct from item ->> 'meta_id';
  with reopened as (
    update public.posts set status = 'draft', approved_at = null
    where status = 'approved' and not public.post_is_frozen(id, status)
      and id in (select post_id from public.post_targets where channel_id = any (changed))
    returning id
  )
  insert into public.activity_log (actor, action, post_id, details)
  select 'person', 'unapproved', id, '{"reason": "channel_changed"}' from reopened;

  -- Emptied first, so that two channels can swap their page.
  update public.channels set meta_id = null, meta_name = null, status = 'disconnected', token_expires_at = null
  where id in (select (item ->> 'id')::uuid from jsonb_array_elements(p_channels) item);
  delete from public.channel_secrets
  where channel_id in (select (item ->> 'id')::uuid from jsonb_array_elements(p_channels) item);

  update public.channels set meta_id = item ->> 'meta_id', meta_name = item ->> 'meta_name', status = 'connected'
  from jsonb_array_elements(p_channels) item
  where channels.id = (item ->> 'id')::uuid and item ->> 'meta_id' is not null;
  insert into public.channel_secrets (channel_id, token_encrypted)
  select (item ->> 'id')::uuid, item ->> 'token' from jsonb_array_elements(p_channels) item
  where item ->> 'meta_id' is not null;

  delete from public.meta_login where id;
  insert into public.activity_log (actor, action, details)
  select 'person', 'channels_connected', jsonb_build_object('channels', coalesce(jsonb_agg(item - 'token'), '[]'))
  from jsonb_array_elements(p_channels) item;
end $$;

-- Forgets every token. The Meta ids stay: connecting the same pages again keeps the approvals.
create function public.disconnect_channels() returns void
language plpgsql set search_path = '' as $$
begin
  update public.channels set status = 'disconnected', token_expires_at = null where true;
  delete from public.channel_secrets where true;
  delete from public.meta_login where id;
  insert into public.activity_log (actor, action) values ('person', 'channels_disconnected');
end $$;

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
