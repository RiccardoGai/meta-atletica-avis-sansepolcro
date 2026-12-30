begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

-- Starts from an empty database, whatever is in the local one: the rollback puts it back.
-- Not "delete": published posts cannot be deleted.
truncate public.posts cascade;
delete from public.activity_log;
-- Approving needs working channels.
update public.channels set can_publish = true, status = 'connected', meta_id = id::text;

create temp table t (id uuid);
create function pg_temp.version() returns timestamptz language sql as
$$select updated_at from public.posts where id = (select id from t)$$;

-- Create
insert into t (id) select public.save_post('claude', null, null, 'atletica', 'carousel', 'One', now() + interval '1 day',
  array['facebook', 'instagram']::public.platform[],
  '[{"path":"media/a.jpg","alt":"A","width":1080,"height":1350},{"path":"media/b.jpg","alt":"","width":1080,"height":1350}]');
select is((select status::text from public.posts), 'draft', 'a saved post is a draft');
select results_eq('select storage_path from public.post_media order by position', $$values ('media/a.jpg'), ('media/b.jpg')$$,
  'images keep their order');
select is((select count(*)::int from public.post_targets), 2, 'one target per channel');
select results_eq('select actor::text, action from public.activity_log', $$values ('claude', 'created')$$, 'creation is logged');

-- Update
select lives_ok($$select public.save_post('person', (select id from t), pg_temp.version(), 'triathlon', 'carousel', 'Two',
  now() + interval '2 days', array['facebook']::public.platform[],
  '[{"path":"media/b.jpg","alt":"","width":1080,"height":1350},{"path":"media/a.jpg","alt":"","width":1080,"height":1350}]')$$,
  'a post can change brand, channels and image order at once');
select is((select brand_id from public.post_targets), 'triathlon', 'the targets follow the brand');
select results_eq('select storage_path from public.post_media order by position', $$values ('media/b.jpg'), ('media/a.jpg')$$,
  'images are reordered');
select throws_ok($$select public.save_post('person', (select id from t), '2020-01-01', 'atletica', 'single', 'x', null, '{}', '[]')$$,
  'P0001', 'stale', 'an outdated page cannot overwrite the post');
select throws_ok($$select public.save_post('person', (select id from t), null, 'atletica', 'single', 'x', null, '{}', '[]')$$,
  'P0001', 'stale', 'the version is mandatory');
select throws_ok($$select public.save_post('person', gen_random_uuid(), now(), 'atletica', 'single', 'x', null, '{}', '[]')$$,
  'P0001', 'not_found', 'a missing post is reported');

-- Approve
select throws_ok($$select public.approve_post((select id from t), '2020-01-01')$$, 'P0001', 'stale',
  'only the version on screen can be approved');
select lives_ok($$select public.approve_post((select id from t), pg_temp.version())$$, 'a complete post is approved');
select is((select status::text from public.posts), 'approved', 'it is approved');
select is((select actor::text from public.activity_log where action = 'approved'), 'person', 'approvals always belong to a person');
select throws_ok($$select public.approve_post((select id from t), pg_temp.version())$$, 'P0001', 'not_draft', 'not twice');

-- Claude cannot delete an approved post, but its edits send it back to draft
select throws_ok($$select public.delete_post('claude', (select id from t), pg_temp.version())$$, 'P0001', 'not_draft',
  'Claude deletes only drafts');
select lives_ok($$select public.reschedule_post('claude', (select id from t), pg_temp.version(), now() + interval '3 days')$$,
  'the date can change');
select is((select status::text from public.posts), 'draft', 'a new date goes back to draft');

-- Withdraw an approval
select public.approve_post((select id from t), pg_temp.version());
select public.unapprove_post((select id from t), pg_temp.version());
select is((select status::text from public.posts), 'draft', 'an approval can be withdrawn');

-- Incomplete posts
select public.reschedule_post('person', (select id from t), pg_temp.version(), now() - interval '1 minute');
select throws_ok($$select public.approve_post((select id from t), pg_temp.version())$$, 'P0001', 'incomplete', 'no past dates');
select public.save_post('person', (select id from t), pg_temp.version(), 'atletica', 'single', '', now() + interval '1 day', '{}',
  '[{"path":"media/a.jpg","alt":"","width":1,"height":1}]');
select throws_ok($$select public.approve_post((select id from t), pg_temp.version())$$, 'P0001', 'incomplete', 'a channel is needed');
select public.save_post('person', (select id from t), pg_temp.version(), 'atletica', 'carousel', '', now() + interval '1 day',
  array['facebook']::public.platform[], '[{"path":"media/a.jpg","alt":"","width":1,"height":1}]');
select throws_ok($$select public.approve_post((select id from t), pg_temp.version())$$, 'P0001', 'incomplete',
  'a carousel needs two images');

-- Frozen
update public.post_targets set status = 'published';
select throws_ok($$select public.save_post('person', (select id from t), pg_temp.version(), 'atletica', 'single', 'x', null, '{}', '[]')$$,
  'P0001', 'frozen', 'a post already out on one channel cannot be edited');
select throws_ok($$select public.delete_post('person', (select id from t), pg_temp.version())$$, 'P0001', 'frozen', 'nor deleted');
update public.post_targets set status = 'pending';

-- Delete
select results_eq($$select unnest(public.delete_post('person', (select id from t), pg_temp.version()))$$, $$values ('media/a.jpg')$$,
  'deleting returns the files to remove');

-- Privileges
select is((select count(*)::int from pg_proc p, unnest(array['anon', 'authenticated']) r
  where p.pronamespace = 'public'::regnamespace and has_function_privilege(r, p.oid, 'execute')), 0,
  'public roles cannot run any function');
select results_eq($$select public from storage.buckets where id = 'post-media'$$, $$values (false)$$, 'the image store is private');

select * from finish();
rollback;
