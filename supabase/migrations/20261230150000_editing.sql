-- Saving, approving and deleting posts, and the private store for their images.
-- Each function is one transaction. The caller passes the version (updated_at) shown on screen:
-- if the post has changed since then, nothing happens and the error is "stale".

update public.brands set logo_path = '/brands/atletica-avis-sansepolcro.webp' where id = 'atletica';

-- Private: people and Meta see an image only through a temporary signed address.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-media', 'post-media', false, 26214400, array['image/jpeg', 'image/png', 'image/webp']);

create function public.lock_post(p_post_id uuid, p_version timestamptz) returns public.posts
language plpgsql set search_path = '' as $$
declare
  post public.posts;
begin
  select * into post from public.posts where id = p_post_id for update;
  if not found then raise exception 'not_found'; end if;
  if post.updated_at is distinct from p_version then raise exception 'stale'; end if;
  if public.post_is_frozen(post.id, post.status) then raise exception 'frozen'; end if;
  return post;
end $$;

-- Creates the post when p_post_id is null, otherwise replaces its whole content. Either way it ends up a draft.
-- p_media: [{"path", "alt", "width", "height"}, ...] in the order of publication.
create function public.save_post(
  p_actor public.actor,
  p_post_id uuid,
  p_version timestamptz,
  p_brand_id text,
  p_type public.post_type,
  p_caption text,
  p_scheduled_at timestamptz,
  p_platforms public.platform[],
  p_media jsonb
) returns uuid
language plpgsql set search_path = '' as $$
declare
  saved_id uuid := p_post_id;
begin
  if p_post_id is null then
    insert into public.posts (brand_id, type, caption, scheduled_at)
    values (p_brand_id, p_type, p_caption, p_scheduled_at) returning id into saved_id;
  else
    perform public.lock_post(p_post_id, p_version);
    -- Before the post, because the old targets belong to the old brand.
    delete from public.post_targets where post_id = p_post_id;
    delete from public.post_media where post_id = p_post_id;
    update public.posts set brand_id = p_brand_id, type = p_type, caption = p_caption, scheduled_at = p_scheduled_at,
      status = 'draft', approved_at = null
    where id = p_post_id;
  end if;

  insert into public.post_targets (post_id, brand_id, channel_id)
  select saved_id, brand_id, id from public.channels where brand_id = p_brand_id and platform = any (p_platforms);

  insert into public.post_media (post_id, storage_path, position, alt_text, width, height)
  select saved_id, item ->> 'path', index - 1, item ->> 'alt', (item ->> 'width')::integer, (item ->> 'height')::integer
  from jsonb_array_elements(p_media) with ordinality as list (item, index);

  insert into public.activity_log (actor, action, post_id)
  values (p_actor, case when p_post_id is null then 'created' else 'updated' end, saved_id);
  return saved_id;
end $$;

create function public.reschedule_post(
  p_actor public.actor, p_post_id uuid, p_version timestamptz, p_scheduled_at timestamptz
) returns void
language plpgsql set search_path = '' as $$
begin
  perform public.lock_post(p_post_id, p_version);
  -- The posts_before_update trigger sends an approved post back to draft.
  update public.posts set scheduled_at = p_scheduled_at where id = p_post_id;
  insert into public.activity_log (actor, action, post_id, details)
  values (p_actor, 'rescheduled', p_post_id, jsonb_build_object('scheduled_at', p_scheduled_at));
end $$;

-- No actor here: an approval always belongs to the person. Never call it from the MCP server.
create function public.approve_post(p_post_id uuid, p_version timestamptz) returns void
language plpgsql set search_path = '' as $$
declare
  post public.posts := public.lock_post(p_post_id, p_version);
  images integer := (select count(*) from public.post_media where post_id = p_post_id);
begin
  if post.status <> 'draft' then raise exception 'not_draft'; end if;
  if post.scheduled_at is null or post.scheduled_at <= now()
     or not exists (select 1 from public.post_targets where post_id = p_post_id)
     or (post.type = 'carousel' and images not between 2 and 20)
     or (post.type <> 'carousel' and images <> 1) then
    raise exception 'incomplete';
  end if;
  update public.posts set status = 'approved', approved_at = now() where id = p_post_id;
  insert into public.activity_log (actor, action, post_id) values ('person', 'approved', p_post_id);
end $$;

create function public.unapprove_post(p_post_id uuid, p_version timestamptz) returns void
language plpgsql set search_path = '' as $$
begin
  perform public.lock_post(p_post_id, p_version);
  update public.posts set status = 'draft', approved_at = null where id = p_post_id;
  insert into public.activity_log (actor, action, post_id) values ('person', 'unapproved', p_post_id);
end $$;

-- Returns the image files, which the caller removes from the store.
create function public.delete_post(p_actor public.actor, p_post_id uuid, p_version timestamptz) returns text[]
language plpgsql set search_path = '' as $$
declare
  post public.posts := public.lock_post(p_post_id, p_version);
  files text[] := (select coalesce(array_agg(storage_path order by position), '{}') from public.post_media
                   where post_id = p_post_id);
begin
  if p_actor <> 'person' and post.status <> 'draft' then raise exception 'not_draft'; end if;
  delete from public.posts where id = p_post_id;
  insert into public.activity_log (actor, action, details)
  values (p_actor, 'deleted', jsonb_build_object('post_id', p_post_id, 'caption', left(post.caption, 100)));
  return files;
end $$;

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
