begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- Starts from known data, whatever is in the local database: the rollback puts it back.
truncate public.posts cascade;
delete from public.alerts;
delete from public.channel_secrets;
update public.channels set can_publish = true, status = 'connected', meta_id = brand_id || '-' || platform,
  next_check_at = now() + interval '1 day', token_expires_at = null;
insert into public.channel_secrets (channel_id, token_encrypted) select id, 'T' || meta_id from public.channels;

create function pg_temp.channel() returns uuid language sql as
$$select id from public.channels where brand_id = 'atletica' and platform = 'instagram'$$;
create function pg_temp.alerts(p_kind text) returns integer language sql as
$$select count(*)::int from public.alerts where kind = p_kind$$;
create function pg_temp.check_token(p_valid boolean, p_expires timestamptz, p_token text default 'Tatletica-instagram')
returns void language sql as $$select public.save_token_check(pg_temp.channel(), p_token, p_valid, p_expires)$$;

select ok(not has_table_privilege(r, 'public.alerts', 'select'), r || ' cannot read the alerts')
from unnest(array['anon', 'authenticated']) r;
select ok(not has_function_privilege(r, 'public.claim_token_checks()', 'execute'), r || ' cannot take the tokens')
from unnest(array['anon', 'authenticated']) r;

-- Posts
insert into public.posts (brand_id, type, caption, scheduled_at)
values ('atletica', 'single', 'late post', now() - interval '2 hours');
insert into public.post_targets (post_id, brand_id, channel_id) select id, 'atletica', pg_temp.channel() from public.posts;
insert into public.post_media (post_id, storage_path, position, width, height) select id, 'a', 0, 1080, 1080 from public.posts;
update public.posts set status = 'approved', approved_at = now();
select is(pg_temp.alerts('post_failed'), 0, 'nothing to say while the post waits');
select public.claim_targets();
select is(pg_temp.alerts('post_failed'), 1, 'a late post is reported');
create temp table claimed as select public.claim_alerts() alert;
select is((select alert ->> 'error' from claimed), 'late', 'with its reason');
select is((select alert ->> 'caption' from claimed), 'late post', 'and its text');
select is((select count(*)::int from public.claim_alerts()), 0, 'two runs do not send the same alert');
update public.alerts set next_try_at = now();
select is((select count(*)::int from public.claim_alerts()), 1, 'an alert not sent is tried again');
select public.confirm_alerts(array(select (alert ->> 'id')::uuid from claimed));
update public.alerts set next_try_at = now();
select is((select count(*)::int from public.claim_alerts()), 0, 'once sent, never again');
update public.alerts set sent_at = null, created_at = now() - interval '3 days';
select is((select count(*)::int from public.claim_alerts()), 0, 'an old alert is given up');

-- Tokens
select is((select count(*)::int from public.claim_token_checks()), 0, 'no check before its time');
update public.channels set next_check_at = now() where id = pg_temp.channel();
select is((select public.claim_token_checks() ->> 'token'), 'Tatletica-instagram', 'the check gets the token');
select is((select count(*)::int from public.claim_token_checks()), 0, 'one check at a time');
select pg_temp.check_token(true, now() + interval '60 days');
select is((select token_expires_at from public.channels where id = pg_temp.channel()), now() + interval '60 days', 'the expiry is saved');
select is(pg_temp.alerts('channel_expiring'), 0, 'a far expiry is not reported');
select pg_temp.check_token(true, null);
select is(pg_temp.alerts('channel_expiring'), 0, 'nor is a token without expiry');
select pg_temp.check_token(true, now() + interval '10 days');
select pg_temp.check_token(true, now() + interval '10 days');
select is(pg_temp.alerts('channel_expiring'), 1, 'a near expiry is reported, not every day');
select pg_temp.check_token(false, null, 'old token');
select is((select status::text from public.channels where id = pg_temp.channel()), 'connected', 'the answer about an old token is ignored');
select pg_temp.check_token(false, null);
select is((select status::text from public.channels where id = pg_temp.channel()), 'error', 'a refused token shows on the channel');
select is(pg_temp.alerts('channel_error'), 1, 'and is reported');
update public.channels set status = 'error' where id = pg_temp.channel();
select is(pg_temp.alerts('channel_error'), 1, 'only once');
update public.channels set status = 'disconnected' where id = pg_temp.channel();
select ok((select token_checked_at is null and next_check_at <= now() from public.channels where id = pg_temp.channel()),
  'connecting again starts from a new check');

select * from finish();
rollback;
