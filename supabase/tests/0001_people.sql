-- Checks for 0001. Run on a scratch database: each block must print PASS.
\set ON_ERROR_STOP 1
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;

-- the developer signs up (invited by the migration)
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000001', 'DanMcLaston@gmail.com');
select case when role = 'developer' then 'PASS developer joined' else 'FAIL' end from public.profiles where email = 'danmclaston@gmail.com';
-- a stranger signs up: no profile
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000009', 'stranger@x.com');
select case when count(*) = 0 then 'PASS stranger has no profile' else 'FAIL' end from public.profiles where email = 'stranger@x.com';

select pg_temp.act('00000000-0000-0000-0000-000000000009');
select case when count(*) = 0 then 'PASS stranger sees no people' else 'FAIL stranger sees people' end from public.profiles;
select pg_temp.expect_error($$select public.invite_person('a@b.com', 'worker', 'A')$$, 'stranger cannot invite');
reset role;

select pg_temp.act('00000000-0000-0000-0000-000000000001');
select public.invite_person('dad@noo.farm', 'owner', 'Dad') is not null as invited_owner;
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000002', 'dad@noo.farm');

select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.expect_error($$select public.invite_person('x@noo.farm', 'admin', 'X')$$, 'owner cannot make an admin');
select public.invite_person('kato@noo.farm', 'manager', 'Kato Joseph') is not null as invited_manager;
select public.invite_person('moses@noo.farm', 'worker', 'Moses Okello', null, false) is not null as invited_worker;
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000003', 'kato@noo.farm'), ('00000000-0000-0000-0000-000000000004', 'moses@noo.farm');

select pg_temp.act('00000000-0000-0000-0000-000000000003');
select pg_temp.expect_error($$select public.invite_person('y@noo.farm', 'manager', 'Y')$$, 'manager without manage_people cannot invite');
select case when app.can('see_finance') and not app.can('approve_finance') then 'PASS manager defaults' else 'FAIL manager defaults' end;
select pg_temp.expect_error($$select public.set_permission('00000000-0000-0000-0000-000000000004','add_finance',true)$$, 'manager cannot change access');
select case when count(*) = 0 then 'PASS manager cannot read audit' else 'FAIL' end from public.audit_log;
reset role;

select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.expect_error($$select public.set_permission('00000000-0000-0000-0000-000000000003','approve_finance',true)$$, 'locked permission stays locked');
select public.set_permission('00000000-0000-0000-0000-000000000003', 'manage_people', true);
select pg_temp.expect_error($$select public.remove_person('00000000-0000-0000-0000-000000000004','')$$, 'remove needs a reason');
select public.remove_person('00000000-0000-0000-0000-000000000004', 'Misconduct: left the gate open');
select pg_temp.expect_error($$select public.remove_person('00000000-0000-0000-0000-000000000001','x reason')$$, 'owner cannot remove the developer');
select public.update_person('00000000-0000-0000-0000-000000000003', 'Kato Joseph', '+256700000003', 'Farm manager', true, 600000);
select case when jsonb_array_length(edits) = 1 then 'PASS edit history kept' else 'FAIL' end from public.profiles where id = '00000000-0000-0000-0000-000000000003';
reset role;

select pg_temp.act('00000000-0000-0000-0000-000000000003');
select case when app.can('manage_people') then 'PASS toggled permission applies' else 'FAIL' end;
select pg_temp.expect_error($$select public.invite_person('z@noo.farm', 'manager', 'Z')$$, 'manager can invite only workers');
select public.invite_person('sarah@noo.farm', 'worker', 'Sarah Nakato') is not null as manager_invited_worker;
reset role;

select pg_temp.act('00000000-0000-0000-0000-000000000004');
select case when count(*) = 0 then 'PASS removed person sees nothing' else 'FAIL removed person sees people' end from public.profiles where id <> auth.uid();
reset role;

select pg_temp.expect_error($$delete from public.audit_log$$, 'audit log cannot be deleted even by the database owner');
select pg_temp.expect_error($$update public.audit_log set summary = 'x'$$, 'audit log cannot be edited');
select case when count(*) >= 6 then 'PASS audit rows written: ' || count(*) else 'FAIL' end from public.audit_log;

select pg_temp.act('00000000-0000-0000-0000-000000000004');
reset role;
select pg_temp.act(null);
select case when count(*) = 0 then 'PASS signed-out sees nothing' else 'FAIL' end from public.profiles;
reset role;
