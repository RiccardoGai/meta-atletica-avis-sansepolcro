-- Brands, channels, posts and the activity log.
-- The browser never talks to the database: only the server does, with the secret key.
-- So row level security is on with no policies, and the public roles have no privileges.

create type public.platform as enum ('facebook', 'instagram');
create type public.ribbon as enum ('blue', 'night');
create type public.channel_status as enum ('disconnected', 'connected', 'error');
create type public.post_type as enum ('single', 'carousel', 'story');
create type public.post_status as enum ('draft', 'approved', 'publishing', 'published', 'error');
create type public.target_status as enum ('pending', 'publishing', 'published', 'error');
create type public.actor as enum ('person', 'claude', 'timer');

create table public.brands (
  id text primary key,
  name text not null unique,
  logo_path text,
  ribbon public.ribbon not null
);

create table public.channels (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null references public.brands (id),
  platform public.platform not null,
  meta_id text,
  status public.channel_status not null default 'disconnected',
  token_expires_at timestamptz,
  unique (brand_id, platform),
  unique (platform, meta_id),
  unique (id, brand_id),
  check (status <> 'connected' or meta_id is not null)
);

-- Apart from channels, so that reading a channel can never return its token by mistake.
create table public.channel_secrets (
  channel_id uuid primary key references public.channels (id) on delete cascade,
  token_encrypted text not null,
  updated_at timestamptz not null default now()
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null references public.brands (id),
  type public.post_type not null,
  caption text not null default '',
  scheduled_at timestamptz,
  status public.post_status not null default 'draft',
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, brand_id),
  check (status = 'draft' or (scheduled_at is not null and approved_at is not null))
);
create index posts_scheduled_at_idx on public.posts (scheduled_at);

create table public.post_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  storage_path text not null,
  position smallint not null check (position >= 0),
  alt_text text not null default '' check (char_length(alt_text) <= 1000),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  -- Deferrable, so that two images can swap places in one transaction.
  unique (post_id, position) deferrable initially deferred
);

create table public.post_targets (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null,
  -- Repeated here so that the foreign keys force post and channel to share the brand.
  brand_id text not null,
  channel_id uuid not null,
  status public.target_status not null default 'pending',
  meta_id text,
  attempts smallint not null default 0 check (attempts >= 0),
  error text,
  unique (post_id, channel_id),
  foreign key (post_id, brand_id) references public.posts (id, brand_id) on delete cascade,
  foreign key (channel_id, brand_id) references public.channels (id, brand_id)
);
create index post_targets_channel_idx on public.post_targets (channel_id, brand_id);

create table public.activity_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor public.actor not null,
  action text not null,
  post_id uuid references public.posts (id) on delete set null,
  details jsonb not null default '{}'
);
create index activity_log_post_idx on public.activity_log (post_id);

-- True once Meta may already have the post, on any channel.
create function public.post_is_frozen(p_post_id uuid, p_status public.post_status) returns boolean
language sql stable set search_path = '' as $$
  select p_status in ('publishing', 'published') or exists (
    select 1 from public.post_targets
    where post_id = p_post_id and status in ('publishing', 'published')
  )
$$;

-- An approval covers exactly what the person saw: any change to the content cancels it.
create function public.posts_before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if (new.brand_id, new.type, new.caption, new.scheduled_at)
     is distinct from (old.brand_id, old.type, old.caption, old.scheduled_at) then
    if public.post_is_frozen(old.id, old.status) then
      raise exception 'post % is going out or already published and cannot be edited', old.id;
    end if;
    new.status := 'draft';
    new.approved_at := null;
  end if;
  return new;
end $$;
create trigger posts_before_update before update on public.posts
for each row execute function public.posts_before_update();

create function public.posts_before_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.post_is_frozen(old.id, old.status) then
    raise exception 'post % is going out or already published and cannot be deleted', old.id;
  end if;
  return old;
end $$;
create trigger posts_before_delete before delete on public.posts
for each row execute function public.posts_before_delete();

-- Same rule for the images and the choice of channels.
create function public.post_children_changed() returns trigger
language plpgsql set search_path = '' as $$
declare
  changed_post_id uuid := case when tg_op = 'DELETE' then old.post_id else new.post_id end;
  post_status public.post_status;
begin
  -- Not found while the post itself is being deleted: nothing to protect then.
  select status into post_status from public.posts where id = changed_post_id for update;
  if found then
    if public.post_is_frozen(changed_post_id, post_status) then
      raise exception 'post % is going out or already published and cannot be edited', changed_post_id;
    end if;
    update public.posts set status = 'draft', approved_at = null where id = changed_post_id;
  end if;
  return null;
end $$;
create trigger post_media_changed after insert or update or delete on public.post_media
for each row execute function public.post_children_changed();
-- Status, attempts and errors are written while publishing: they are not edits.
create trigger post_targets_changed after insert or delete or update of post_id, brand_id, channel_id
on public.post_targets for each row execute function public.post_children_changed();

alter table public.brands enable row level security;
alter table public.channels enable row level security;
alter table public.channel_secrets enable row level security;
alter table public.posts enable row level security;
alter table public.post_media enable row level security;
alter table public.post_targets enable row level security;
alter table public.activity_log enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

insert into public.brands (id, name, logo_path, ribbon) values
  ('triathlon', 'Triathlon Altotevere', '/brands/triathlon-altotevere.webp', 'blue'),
  -- No logo yet: the one on the club website is the old version.
  ('atletica', 'Atletica Avis Sansepolcro', null, 'night');
insert into public.channels (brand_id, platform)
select brands.id, platform from public.brands, unnest(enum_range(null::public.platform)) as platform;
