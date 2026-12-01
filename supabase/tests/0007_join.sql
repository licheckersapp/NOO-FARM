-- Checks for 0007 (asking to join). Runs after 0001, 0003 and 0004 on the same scratch database.
\set ON_ERROR_STOP 1
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;

-- the stranger from 0001 signed in before; a new person signs in with Google now
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000071', 'Peter@Gmail.com', '{"full_name":"Peter Ocen"}');
select case when status = 'pending' and google_name = 'Peter Ocen' and email = 'peter@gmail.com' then 'PASS sign-in without invite becomes a request' else 'FAIL' end
from public.join_requests where user_id = '00000000-0000-0000-0000-000000000071';
select case when count(*) = 0 then 'PASS asking to join is not membership' else 'FAIL' end from public.profiles where id = '00000000-0000-0000-0000-000000000071';
select case when count(*) >= 1 then 'PASS the owner is told' else 'FAIL owner not told' end
from public.notifications where to_user = '00000000-0000-0000-0000-000000000002' and text like 'peter@gmail.com asked to join%';

-- the person waiting sees only their own request and nothing of the farm
select pg_temp.act('00000000-0000-0000-0000-000000000071');
select case when count(*) = 1 then 'PASS waiting person sees own request only' else 'FAIL saw ' || count(*) end from public.join_requests;
select case when count(*) = 0 then 'PASS waiting person sees no people' else 'FAIL' end from public.profiles;
select pg_temp.expect_error($$select public.approve_join('00000000-0000-0000-0000-000000000071', 'owner')$$, 'cannot approve yourself');
reset role;

-- a worker cannot see or decide requests
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select case when count(*) >= 2 then 'PASS manager with manage_people sees requests' else 'FAIL' end from public.join_requests;
select pg_temp.expect_error($$select public.approve_join('00000000-0000-0000-0000-000000000071', 'manager')$$, 'manager can approve only as worker');
reset role;

select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.expect_error($$select public.invite_person('peter@gmail.com', 'worker')$$, 'invite points to the waiting request');
select pg_temp.expect_error($$select public.approve_join('00000000-0000-0000-0000-000000000071', 'admin')$$, 'owner cannot approve as admin');
select pg_temp.expect_error($$select public.decline_join('00000000-0000-0000-0000-000000000009', '')$$, 'decline needs a reason');
select public.decline_join('00000000-0000-0000-0000-000000000009', 'Not someone we know');
select pg_temp.expect_error($$select public.decline_join('00000000-0000-0000-0000-000000000009', 'again please')$$, 'cannot decline twice');
select public.approve_join('00000000-0000-0000-0000-000000000071', 'worker', 'Herdsman', false, 250000);
select case when role = 'worker' and full_name = 'Peter Ocen' and job_title = 'Herdsman' and not has_smartphone and wage = 250000 and not details_confirmed
  then 'PASS approved person joins and still confirms own details' else 'FAIL' end from public.profiles where id = '00000000-0000-0000-0000-000000000071';
select pg_temp.expect_error($$select public.approve_join('00000000-0000-0000-0000-000000000071', 'worker')$$, 'cannot approve twice');
select public.reopen_join('00000000-0000-0000-0000-000000000009');
reset role;

select case when status = 'pending' and decided_by is null then 'PASS declined request can be looked at again' else 'FAIL' end
from public.join_requests where user_id = '00000000-0000-0000-0000-000000000009';
select case when count(*) = 3 then 'PASS every decision is in the audit trail' else 'FAIL ' || count(*) end
from public.audit_log where action in ('approved', 'declined', 'reopened') and entity = 'Person' and entity_id in ('00000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-000000000009');

-- requests cannot be changed or removed directly, only through the steps above
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.expect_error($$delete from public.join_requests$$, 'requests cannot be deleted');
select pg_temp.expect_error($$update public.join_requests set status = 'approved'$$, 'requests cannot be edited directly');
reset role;

-- an invite still lets someone straight in, with no request
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select public.invite_person('grace@noo.farm', 'worker') is not null as invited;
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000072', 'grace@noo.farm');
select case when (select count(*) from public.profiles where id = '00000000-0000-0000-0000-000000000072') = 1
  and (select count(*) from public.join_requests where user_id = '00000000-0000-0000-0000-000000000072') = 0 then 'PASS invited person skips the wait' else 'FAIL' end;
