-- Checks for 0014: the farm always keeps an active Owner. Runs after the other tests on the same scratch database.
\set ON_ERROR_STOP 1
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;

select case when count(*) = 1 then 'PASS one active owner to start' else 'FAIL owners: ' || count(*) end
from public.profiles where role = 'owner' and status = 'active';

select pg_temp.act('00000000-0000-0000-0000-000000000001');   -- the developer
select pg_temp.expect_error($$select public.set_person_role('00000000-0000-0000-0000-000000000002', 'manager')$$, 'the only owner cannot be demoted');
select pg_temp.expect_error($$select public.remove_person('00000000-0000-0000-0000-000000000002', 'testing')$$, 'the only owner cannot be removed');
-- with a second owner, the first can be changed
select public.set_person_role('00000000-0000-0000-0000-000000000003', 'owner');
select public.set_person_role('00000000-0000-0000-0000-000000000002', 'manager');
select case when role = 'manager' then 'PASS an owner can step down once another owner exists' else 'FAIL' end
from public.profiles where id = '00000000-0000-0000-0000-000000000002';
select pg_temp.expect_error($$select public.remove_person('00000000-0000-0000-0000-000000000003', 'testing')$$, 'the new only owner is protected too');
-- put things back for any later test
select public.set_person_role('00000000-0000-0000-0000-000000000002', 'owner');
select public.set_person_role('00000000-0000-0000-0000-000000000003', 'manager');
reset role;
