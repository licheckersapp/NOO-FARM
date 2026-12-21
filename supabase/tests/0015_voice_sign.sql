-- Checks for 0015: voice notes and signatures. Runs after the other tests on the same scratch database.
\set ON_ERROR_STOP 1
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;

-- the owner sends a voice note with no words in a private chat with the manager
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select public.send_message('dm:00000000-0000-0000-0000-000000000002+00000000-0000-0000-0000-000000000003', '', null, null,
  'voice/00000000-0000-0000-0000-000000000002/v1.webm') as vm \gset
select case when voice_path like 'voice/%' and body = '' then 'PASS a message can be only a voice note' else 'FAIL' end from public.messages where id = :'vm';
select pg_temp.expect_error($$select public.send_message('general', '', null, null, 'chat/00000000-0000-0000-0000-000000000002/v.webm')$$, 'voice must be in the voice folder');
select pg_temp.expect_error($$select public.send_message('general', '', null, null, 'voice/00000000-0000-0000-0000-000000000003/v.webm')$$, 'voice must be your own upload');
select pg_temp.expect_error($$select public.send_message('general', '   ')$$, 'an empty message is still refused');
select case when app.can_see_file('voice/00000000-0000-0000-0000-000000000002/v1.webm') then 'PASS sender can play it' else 'FAIL' end;
reset role;
-- someone outside that private chat cannot play it
select pg_temp.act('00000000-0000-0000-0000-000000000001');
select case when not app.can_see_file('voice/00000000-0000-0000-0000-000000000002/v1.webm') then 'PASS outsider cannot play a private voice note' else 'FAIL' end;
reset role;

-- a daily report and a sick case can carry a voice note
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select public.add_daily_report((select id from public.sections order by sort limit 1), current_date, 0, 0, '', '{}', '', true, '', '{}',
  'voice/00000000-0000-0000-0000-000000000002/r.webm') as rid \gset
select case when voice_path = 'voice/00000000-0000-0000-0000-000000000002/r.webm' then 'PASS report keeps its voice note' else 'FAIL' end from public.daily_reports where id = :'rid';
reset role;

-- a signature is kept with the equipment given out
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select public.issue_item((select id from public.inventory_items order by name limit 1), '00000000-0000-0000-0000-000000000003', 1, 'signed',
  'signatures/00000000-0000-0000-0000-000000000002/s.png') as iid \gset
select case when signature_path like 'signatures/%' then 'PASS issue keeps the signature' else 'FAIL' end from public.inventory_issues where id = :'iid';
select case when summary like '%who signed for it%' then 'PASS the history says it was signed' else 'FAIL' end from public.audit_log where entity = 'Equipment' order by at desc limit 1;
reset role;
