-- Checks for 0011 (morning reminders). Runs as the database owner, like the morning schedule.
\set ON_ERROR_STOP 1
\set dad '00000000-0000-0000-0000-000000000002'
\set kato '00000000-0000-0000-0000-000000000003'
\set sarah '00000000-0000-0000-0000-000000000005'
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;
-- the morning schedule runs as nobody in particular (no signed-in person)
create or replace function pg_temp.remind(d date) returns int language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', '', false); return app.send_reminders(d); end $$;
create or replace function pg_temp.notes(u uuid, pat text) returns int language sql as $$
  select count(*)::int from public.notifications where to_user = u and text like pat
$$;

-- a deworming due on 10 Jan for Sarah, a job for Sarah due 10 Jan given by the owner, a medicine expiring 24 Jan
select pg_temp.act(:'dad');
select public.save_health_schedule(null, 'cattle', 'deworm', 'Deworming test', 'Albendazole', 90, '2031-01-10', null, array[:'sarah']::uuid[]) as sched \gset
select public.create_task('Fix the water tank', '', :'sarah', '2031-01-10', 'normal', 'none', false) as job \gset
reset role;
insert into public.inventory_items (name, category, unit, expected, counted, location, condition, expiry, created_by)
values ('Test vaccine', 'Medicine', 'bottle', 2, 2, 'Store', 'Good', '2031-01-24', :'dad');

select pg_temp.remind('2031-01-09') >= 1 as ran;   -- the day before
select case when pg_temp.notes(:'sarah', 'Tomorrow: Deworming test for Cattle (Albendazole).') = 1 then 'PASS the ticked person is told the day before' else 'FAIL' end;
select case when pg_temp.notes(:'sarah', 'Job due today: Fix the water tank.') = 0 then 'PASS no job reminder before its day' else 'FAIL' end;
select case when pg_temp.notes(:'dad', '%Deworming test%') = 0 then 'PASS only the ticked people get health reminders' else 'FAIL' end;

select pg_temp.remind('2031-01-10');
select pg_temp.remind('2031-01-10');   -- run twice the same morning
select case when pg_temp.notes(:'sarah', 'Due today: Deworming test%') = 1 and pg_temp.notes(:'sarah', 'Job due today: Fix the water tank.') = 1
  then 'PASS on the day, once, even if sent twice' else 'FAIL' end;
select case when pg_temp.notes(:'dad', 'Test vaccine expires in 14 days%') = 1 then 'PASS the owner is told two weeks before something expires' else 'FAIL' end;

select pg_temp.remind('2031-01-11');
select case when pg_temp.notes(:'dad', 'Job late by 1 day: Fix the water tank (%') = 1 and pg_temp.notes(:'sarah', 'Job late by 1 day%') = 1
  then 'PASS a late job goes to the worker and to whoever gave it' else 'FAIL' end;
select pg_temp.remind('2031-01-12');
select case when pg_temp.notes(:'sarah', 'Job late by 2 days%') = 0 then 'PASS no daily nagging after that' else 'FAIL' end;
select pg_temp.remind('2031-01-17');
select case when pg_temp.notes(:'sarah', 'Job late by 7 days%') = 1 and pg_temp.notes(:'sarah', 'Late by 7 days: Deworming test%') = 1 then 'PASS weekly while still late' else 'FAIL' end;

-- the job is done: no more reminders
select pg_temp.act(:'dad');
select public.cancel_task(:'job', 'Done another way');
reset role;
select pg_temp.remind('2031-01-24');
select case when pg_temp.notes(:'sarah', 'Job late by 14 days%') = 0 then 'PASS finished or cancelled jobs stop reminding' else 'FAIL' end;
select case when pg_temp.notes(:'dad', 'Test vaccine expires today.') = 1 then 'PASS told on the day it expires' else 'FAIL' end;

select pg_temp.act(:'dad');
select pg_temp.expect_error($$select app.send_reminders('2031-02-01')$$, 'people cannot send reminders themselves');
reset role;
