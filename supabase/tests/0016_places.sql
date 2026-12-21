-- Checks for 0016: locations on records and the farm map. Runs after the other tests on the same scratch database.
\set ON_ERROR_STOP 1
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;

select pg_temp.act('00000000-0000-0000-0000-000000000002');
select public.add_daily_report((select id from public.sections order by sort limit 1), current_date, 0, 0, '', '{}', '', true, 'with gps', '{}', null,
  0.3476, 32.5825, 12) as rid \gset
select case when lat = 0.3476 and lng = 32.5825 and gps_acc = 12 then 'PASS report keeps where it was made' else 'FAIL' end from public.daily_reports where id = :'rid';
select pg_temp.expect_error($$select public.add_daily_report((select id from public.sections order by sort limit 1), current_date, 0, 0, '', '{}', '', true, '', '{}', null, 95, 32, 5)$$, 'impossible latitude refused');
select pg_temp.expect_error($$select public.add_daily_report((select id from public.sections order by sort limit 1), current_date, 0, 0, '', '{}', '', true, '', '{}', null, 0.3, null, 5)$$, 'half a location refused');
select public.add_daily_report((select id from public.sections order by sort limit 1), current_date, 0, 0, '', '{}', '', true, 'no gps', '{}') is not null as saved_without_gps;

select public.save_place('Main kraal', 'kraal', 0.3480, 32.5830, 'Near the gate') as pid \gset
select public.save_place('Main kraal', 'kraal', 0.3481, 32.5830, 'Near the gate', :'pid') = :'pid' as same_place;
select case when jsonb_array_length(edits) = 1 then 'PASS moving a place keeps its history' else 'FAIL' end from public.farm_places where id = :'pid';
select pg_temp.expect_error($$select public.save_place('Nowhere', 'kraal', null, null)$$, 'a place needs a point on the map');
reset role;

-- a worker can see the map but not change it
select pg_temp.act((select id from public.profiles where role = 'worker' and status = 'active' limit 1));
select case when count(*) = 1 then 'PASS workers see the farm places' else 'FAIL' end from public.farm_places;
select pg_temp.expect_error(format($$select public.remove_place(%L, 'not mine')$$, :'pid'), 'workers cannot remove places');
reset role;
