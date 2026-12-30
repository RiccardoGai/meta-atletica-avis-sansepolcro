begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- Brands and channels
select results_eq(
  'select id, ribbon::text from public.brands order by id',
  $$values ('atletica', 'night'), ('triathlon', 'blue')$$,
  'the two brands exist, each with its ribbon');
select is((select count(*)::int from public.channels), 4, 'each brand has Facebook and Instagram');
update public.channels set status = 'disconnected', meta_id = null;
select throws_ok(
  $$update public.channels set status = 'connected' where brand_id = 'atletica'$$,
  '23514', null, 'a connected channel needs a Meta id');

-- Nobody reaches the tables with the public key, signed in or not
select ok(
  not has_table_privilege(r, format('public.%I', t), p),
  format('%s cannot %s %s', r, p, t))
from unnest(array['anon', 'authenticated']) r,
     unnest(array['posts', 'channel_secrets', 'activity_log']) t,
     unnest(array['select', 'update']) p;
select is(
  (select count(*)::int from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity),
  0, 'row level security is on for every table');

-- Starts from an empty database, whatever is in the local one: the rollback puts it back.
-- Not "delete": published posts cannot be deleted.
truncate public.posts cascade;

-- Fixtures: one approved post with an image and a target
insert into public.posts (id, brand_id, type, caption, scheduled_at)
values ('00000000-0000-0000-0000-000000000001', 'atletica', 'single', 'One', now() + interval '1 day');
insert into public.post_media (post_id, storage_path, position, width, height)
values ('00000000-0000-0000-0000-000000000001', 'a.jpg', 0, 1080, 1350);
insert into public.post_targets (post_id, brand_id, channel_id)
select '00000000-0000-0000-0000-000000000001', 'atletica', id from public.channels
where brand_id = 'atletica' and platform = 'facebook';

create function pg_temp.approve() returns void language sql as
$$update public.posts set status = 'approved', approved_at = now() where id = '00000000-0000-0000-0000-000000000001'$$;
create function pg_temp.status() returns text language sql as
$$select status::text from public.posts where id = '00000000-0000-0000-0000-000000000001'$$;

select is(pg_temp.status(), 'draft', 'a new post is a draft');
select throws_ok(
  $$insert into public.post_targets (post_id, brand_id, channel_id)
    select '00000000-0000-0000-0000-000000000001', 'triathlon', id from public.channels
    where brand_id = 'triathlon' and platform = 'facebook'$$,
  '23503', null, 'a post cannot target the channel of the other brand');
select throws_ok(
  $$insert into public.posts (brand_id, type, status) values ('atletica', 'single', 'approved')$$,
  '23514', null, 'an approved post needs a date and an approval time');

-- Every change to an approved post sends it back to draft
select pg_temp.approve();
select is(pg_temp.status(), 'approved', 'a complete post can be approved');
update public.posts set caption = 'Two';
select is(pg_temp.status(), 'draft', 'changing the text goes back to draft');
select is((select approved_at from public.posts), null, 'the approval time is cleared');

select pg_temp.approve();
update public.posts set scheduled_at = scheduled_at + interval '1 hour';
select is(pg_temp.status(), 'draft', 'changing the date goes back to draft');

select pg_temp.approve();
update public.post_media set alt_text = 'Runners';
select is(pg_temp.status(), 'draft', 'changing an image goes back to draft');

select pg_temp.approve();
insert into public.post_targets (post_id, brand_id, channel_id)
select '00000000-0000-0000-0000-000000000001', 'atletica', id from public.channels
where brand_id = 'atletica' and platform = 'instagram';
select is(pg_temp.status(), 'draft', 'adding a channel goes back to draft');

select pg_temp.approve();
update public.post_targets set attempts = 1, status = 'publishing';
select is(pg_temp.status(), 'approved', 'publishing progress is not an edit');

-- Once it is going out, the content is frozen
select throws_ok(
  $$update public.posts set caption = 'Three'$$, 'P0001', null, 'a post that is going out cannot be edited');
select throws_ok(
  $$delete from public.posts$$, 'P0001', null, 'a post that is going out cannot be deleted');

-- Drafts can be deleted with everything attached
update public.post_targets set status = 'pending', attempts = 0;
delete from public.posts;
select is((select count(*)::int from public.post_media) + (select count(*)::int from public.post_targets), 0,
  'deleting a post deletes its images and targets');

select * from finish();
rollback;
