begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- Starts from known data, whatever is in the local database: the rollback puts it back.
-- Not "delete": published posts cannot be deleted.
truncate public.posts cascade;
delete from public.activity_log;
delete from public.meta_login;
delete from public.channel_secrets;
update public.channels set meta_id = null, meta_name = null, status = 'disconnected';

create function pg_temp.channel(p_brand text, p_platform public.platform) returns uuid language sql as
$$select id from public.channels where brand_id = p_brand and platform = p_platform$$;
create function pg_temp.entry(p_brand text, p_platform public.platform, p_meta_id text) returns jsonb language sql as
$$select jsonb_build_object('id', pg_temp.channel(p_brand, p_platform), 'meta_id', p_meta_id, 'meta_name', 'N' || p_meta_id,
  'token', 'T' || p_meta_id)$$;
create function pg_temp.status() returns text language sql as $$select status::text from public.posts$$;
create function pg_temp.approve() returns void language sql as
$$update public.posts set status = 'approved', approved_at = now()$$;

select ok(not has_table_privilege(r, 'public.meta_login', 'select'), r || ' cannot read the sign-in to Meta')
from unnest(array['anon', 'authenticated']) r;
select ok(not has_function_privilege(r, 'public.connect_channels(jsonb)', 'execute'), r || ' cannot connect channels')
from unnest(array['anon', 'authenticated']) r;

insert into public.posts (brand_id, type, scheduled_at) values ('atletica', 'single', now() + interval '1 day');
insert into public.post_targets (post_id, brand_id, channel_id)
select id, 'atletica', pg_temp.channel('atletica', 'facebook') from public.posts;
select pg_temp.approve();
insert into public.meta_login (token_encrypted) values ('x');

select public.connect_channels(jsonb_build_array(
  pg_temp.entry('atletica', 'facebook', '1'), pg_temp.entry('atletica', 'instagram', '2'),
  pg_temp.entry('triathlon', 'facebook', '3')));
select is((select count(*)::int from public.channels where status = 'connected'), 3, 'the given channels are connected');
select is((select token_encrypted from public.channel_secrets where channel_id = pg_temp.channel('atletica', 'instagram')),
  'T2', 'each channel has its own token');
select is((select count(*)::int from public.meta_login), 0, 'the sign-in is forgotten once used');
select is(pg_temp.status(), 'approved', 'the first connection keeps the approvals');
select ok(not exists (select 1 from public.activity_log where details::text like '%T1%'), 'tokens are not in the log');

select public.connect_channels(jsonb_build_array(pg_temp.entry('atletica', 'facebook', '1')));
select is(pg_temp.status(), 'approved', 'connecting the same page again keeps the approvals');

select public.disconnect_channels();
select is((select count(*)::int from public.channel_secrets), 0, 'disconnecting deletes the tokens');
select is((select count(*)::int from public.channels where status <> 'disconnected'), 0, 'disconnecting covers every channel');
select is(pg_temp.status(), 'approved', 'disconnecting keeps the approvals');

select lives_ok($$select public.connect_channels(jsonb_build_array(
  pg_temp.entry('atletica', 'facebook', '3'), pg_temp.entry('triathlon', 'facebook', '1')))$$,
  'two channels can swap their page');
select is(pg_temp.status(), 'draft', 'a different page cancels the approval');

select throws_ok($$select public.connect_channels(jsonb_build_array(pg_temp.entry('atletica', 'facebook', '1')))$$,
  '23505', null, 'a page cannot belong to both clubs');

select public.connect_channels(jsonb_build_array(
  jsonb_build_object('id', pg_temp.channel('atletica', 'facebook'), 'meta_id', null)));
select is((select status::text from public.channels where id = pg_temp.channel('atletica', 'facebook')), 'disconnected',
  'a channel without a Meta id is disconnected');

select * from finish();
rollback;
