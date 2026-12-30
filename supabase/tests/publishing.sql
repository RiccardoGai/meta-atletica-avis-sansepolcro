begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

-- Starts from known data, whatever is in the local database: the rollback puts it back.
-- Not "delete": published posts cannot be deleted.
truncate public.posts cascade;
delete from public.activity_log;
delete from public.channel_secrets;
update public.channels set can_publish = true, status = 'connected', meta_id = brand_id || '-' || platform;

create function pg_temp.new_post(p_name text, p_type public.post_type, p_images integer, p_due timestamptz,
  p_platforms public.platform[], p_created timestamptz default now()) returns void language plpgsql as $$
declare
  new_id uuid;
begin
  insert into public.posts (brand_id, type, caption, scheduled_at, created_at)
  values ('atletica', p_type, p_name, p_due, p_created) returning id into new_id;
  insert into public.post_targets (post_id, brand_id, channel_id)
  select new_id, 'atletica', id from public.channels where brand_id = 'atletica' and platform = any (p_platforms);
  insert into public.post_media (post_id, storage_path, position, width, height)
  select new_id, p_name || index, index, 1080, 1350 from generate_series(0, p_images - 1) index;
  update public.posts set status = 'approved', approved_at = now() where id = new_id;
end $$;
create temp table jobs (job jsonb);
create function pg_temp.claim() returns integer language plpgsql as $$
begin
  delete from jobs where true;
  insert into jobs select public.claim_targets();
  return (select count(*) from jobs);
end $$;
create function pg_temp.target() returns uuid language sql as $$select (job ->> 'targetId')::uuid from jobs limit 1$$;
create function pg_temp.key() returns uuid language sql as $$select (job ->> 'claim')::uuid from jobs limit 1$$;
create function pg_temp.caption() returns text language sql as $$select job ->> 'caption' from jobs limit 1$$;
create function pg_temp.post(p_name text) returns text language sql as
$$select status::text from public.posts where caption = p_name$$;
create function pg_temp.version(p_name text) returns timestamptz language sql as
$$select updated_at from public.posts where caption = p_name$$;
create function pg_temp.id(p_name text) returns uuid language sql as $$select id from public.posts where caption = p_name$$;
create function pg_temp.fail(p_error text, p_retry boolean, p_keep boolean default false) returns void language sql as
$$select public.fail_target(pg_temp.target(), pg_temp.key(), 0, p_error, p_retry, p_keep, true, false)$$;
-- As if the minutes to wait had passed.
create function pg_temp.wait() returns void language sql as
$$update public.post_targets set next_try_at = null, claimed_until = null where true$$;

-- Only approved posts, only when their time has come
select pg_temp.new_post('future', 'single', 1, now() + interval '1 minute', array['facebook']::public.platform[]);
select pg_temp.new_post('draft', 'single', 1, now(), array['facebook']::public.platform[]);
update public.posts set status = 'draft' where caption = 'draft';
select is(pg_temp.claim(), 0, 'drafts and future posts are not taken');
update public.channels set can_publish = false;
select pg_temp.new_post('off', 'single', 1, now(), array['facebook']::public.platform[]);
select is(pg_temp.claim(), 0, 'a channel not switched on never publishes');
update public.channels set can_publish = true;
delete from public.posts;

-- Same time: order of creation. One at a time for each channel
select pg_temp.new_post('second', 'single', 1, now(), array['facebook']::public.platform[], now() - interval '1 minute');
select pg_temp.new_post('first', 'single', 1, now(), array['facebook']::public.platform[], now() - interval '2 minutes');
select pg_temp.new_post('earlier', 'single', 1, now() - interval '5 minutes', array['facebook']::public.platform[]);
select is(pg_temp.claim(), 1, 'one post at a time on a channel');
select is(pg_temp.caption(), 'earlier', 'the earliest time goes first');
select is((select count(*)::int from public.claim_targets()), 0, 'a second timer finds nothing to do');
select is(pg_temp.post('earlier'), 'publishing', 'it is being published');
select throws_ok($$select public.unapprove_post(pg_temp.id('earlier'), pg_temp.version('earlier'))$$, 'P0001', 'frozen',
  'too late to withdraw it');
select is(public.start_sending(pg_temp.target(), gen_random_uuid(), 0), 'lost', 'another worker cannot send it');
select is(public.start_sending(pg_temp.target(), pg_temp.key(), 0), 'ok', 'its worker can');
select is(public.start_sending(pg_temp.target(), pg_temp.key(), 0), 'lost', 'but only once');
select throws_ok($$select public.save_uploads(pg_temp.target(), pg_temp.key(), 0, '{x}')$$, 'P0001', 'claim_lost',
  'nothing changes while the outcome is unknown');
select public.mark_published(pg_temp.target(), 0, '99');
select is(pg_temp.post('earlier'), 'published', 'the post is published');
select is(public.start_sending(pg_temp.target(), pg_temp.key(), 0), 'lost', 'a published post cannot be sent again');
select pg_temp.claim();
select is(pg_temp.caption(), 'first', 'at the same time, the one created first');
select pg_temp.fail('busy', true);
select is(pg_temp.claim(), 0, 'the next post waits while the one before is trying again');
select pg_temp.wait();
select pg_temp.claim();
select is(pg_temp.caption(), 'first', 'then the same post is tried again');
select pg_temp.fail('busy', true);
select pg_temp.wait();
select pg_temp.claim();
select pg_temp.fail('busy', true);
select is(pg_temp.post('first'), 'error', 'three attempts at most');
select is(pg_temp.claim() || pg_temp.caption(), '1second', 'then the next post goes');
select pg_temp.fail('refused', false);
select is(pg_temp.post('second'), 'error', 'a permanent error is not tried again');

-- An old worker, stopped and replaced
delete from public.posts where not public.post_is_frozen(id, status);
select pg_temp.new_post('crash', 'single', 1, now(), array['facebook']::public.platform[]);
select pg_temp.claim();
create temp table old as select * from jobs;
select pg_temp.wait();
select is(pg_temp.claim(), 1, 'the work of a stopped worker is taken again');
select is((select public.start_sending((job ->> 'targetId')::uuid, (job ->> 'claim')::uuid, 0) from old), 'lost',
  'and the old worker cannot send any more');
update public.post_targets set claimed_until = now() + interval '1 minute' where id = pg_temp.target();
select is(public.start_sending(pg_temp.target(), pg_temp.key(), 0), 'lost', 'nor can one about to expire');
update public.post_targets set claimed_until = now() + interval '5 minutes' where id = pg_temp.target();
select is(public.start_sending(pg_temp.target(), pg_temp.key(), 0), 'ok', 'the new one can');

-- Unknown outcome
select pg_temp.wait();
select pg_temp.claim();
select ok((select job -> 'parts' -> 0 ->> 'sendingSince' from jobs) is not null, 'the next worker knows it may be out');
select is(public.start_sending(pg_temp.target(), pg_temp.key(), 0), 'lost', 'and cannot send it again');
select pg_temp.fail('uncertain', false, true);
select is(pg_temp.post('crash'), 'error', 'the person is told');
select throws_ok($$select public.delete_post('person', pg_temp.id('crash'), pg_temp.version('crash'))$$, 'P0001', 'frozen',
  'a post that may be out cannot be edited or deleted');
select throws_ok($$select public.retry_post(pg_temp.id('crash'), '2020-01-01')$$, 'P0001', 'stale',
  'only the version on screen can be tried again');
select public.retry_post(pg_temp.id('crash'), pg_temp.version('crash'));
select pg_temp.claim();
select is((select job -> 'parts' -> 0 ->> 'confirmedAbsent' from jobs), 'true', 'the person says that it is not out');
select is(public.start_sending(pg_temp.target(), pg_temp.key(), 0), 'lost', 'even so, Meta is checked before sending');
select public.mark_published(pg_temp.target(), 0, null);
select throws_ok($$select public.retry_post(pg_temp.id('crash'), pg_temp.version('crash'))$$, 'P0001', 'not_error',
  'a published post cannot be tried again');

-- Stories: every image, in order
select pg_temp.new_post('story', 'story', 3, now(), array['instagram']::public.platform[]);
select pg_temp.claim();
select is((select jsonb_array_length(job -> 'parts') from jobs), 3, 'a story has one publication for each image');
select is(public.start_sending(pg_temp.target(), pg_temp.key(), 1), 'lost', 'the second image waits for the first');
select public.start_sending(pg_temp.target(), pg_temp.key(), 0) is null;
select public.mark_published(pg_temp.target(), 0, '1');
select is(pg_temp.post('story'), 'publishing', 'the story goes on');
select is(public.start_sending(pg_temp.target(), pg_temp.key(), 1), 'ok', 'now it is the turn of the second');
select public.fail_target(pg_temp.target(), pg_temp.key(), 1, 'refused', false, false, false, false);
select public.retry_post(pg_temp.id('story'), pg_temp.version('story'));
select pg_temp.claim();
select is((select jsonb_path_query_array(job, '$.parts[*].published')::text from jobs), '[true, false, false]',
  'trying again leaves out the images already published');
select public.mark_published(pg_temp.target(), 1, '2');
select public.mark_published(pg_temp.target(), 2, '3');
select is(pg_temp.post('story'), 'published', 'the story ends with its last image');

-- One channel fails, the other does not
select pg_temp.new_post('both', 'carousel', 2, now(), array['facebook', 'instagram']::public.platform[]);
select is(pg_temp.claim(), 2, 'both channels work at the same time');
select pg_temp.fail('refused', false);
select is(pg_temp.post('both'), 'publishing', 'an error on one channel does not stop the other');
delete from jobs where job = (select job from jobs limit 1);
select public.mark_published(pg_temp.target(), 0, '5');
select is(pg_temp.post('both'), 'error', 'the post shows that a channel failed');

-- Late, disconnected, moved
select pg_temp.new_post('late', 'single', 1, now() - interval '61 minutes', array['facebook']::public.platform[]);
select is(pg_temp.claim(), 0, 'a post more than one hour late does not go out');
select is((select error from public.post_targets where post_id = pg_temp.id('late')), 'late', 'and says why');
select pg_temp.new_post('moved', 'single', 1, now(), array['facebook']::public.platform[]);
select pg_temp.claim();
select pg_temp.fail('busy', true);
select pg_temp.wait();
update public.channels set meta_id = 'other' where brand_id = 'atletica' and platform = 'facebook';
select pg_temp.claim();
select is((select error from public.post_targets where post_id = pg_temp.id('moved')), 'channel_changed',
  'a publication never moves to another page');
select pg_temp.new_post('token', 'single', 1, now(), array['facebook']::public.platform[]);
select pg_temp.claim();
select public.fail_target(pg_temp.target(), pg_temp.key(), 0, 'x', false, false, false, true);
select is((select status::text from public.channels where meta_id = 'other'), 'error', 'a refused token shows on the channel');

-- Approval
update public.posts set scheduled_at = now() + interval '1 day' where caption = 'token';
select throws_ok($$select public.approve_post(pg_temp.id('token'), pg_temp.version('token'))$$, 'P0001', 'not_connected',
  'approving needs a working channel');

-- The timer stays quiet until it is set up
select is((select count(*)::int from cron.job where jobname = 'publish' and schedule = '* * * * *'), 1, 'the timer runs every minute');
select ok(not has_function_privilege(r, 'public.call_publisher()', 'execute'), r || ' cannot run the timer')
from unnest(array['anon', 'authenticated', 'service_role']) r;

select * from finish();
rollback;
