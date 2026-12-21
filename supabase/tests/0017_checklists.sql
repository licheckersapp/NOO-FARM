-- Checks for 0017: owner-made checklists. Runs after the other tests on the same scratch database.
\set ON_ERROR_STOP 1
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;

select pg_temp.act('00000000-0000-0000-0000-000000000002');
select public.save_checklist('Morning kraal check', 'Before milking', '[{"label":"Water troughs full","kind":"yes"},{"label":"Cows counted","kind":"number"},{"label":"Anything else","kind":"text","required":false}]') as cl \gset
select items -> 0 ->> 'id' as yes_id, items -> 1 ->> 'id' as num_id, items -> 2 ->> 'id' as txt_id from public.checklists where id = :'cl' \gset
select pg_temp.expect_error($$select public.save_checklist('Empty', '', '[]')$$, 'a checklist needs items');
select pg_temp.expect_error($$select public.save_checklist('Bad', '', '[{"label":"x","kind":"photo"}]')$$, 'unknown kinds refused');
reset role;

-- a worker fills it in; a "no" tells the owner side
select pg_temp.act((select id from public.profiles where role = 'worker' and status = 'active' limit 1));
select pg_temp.expect_error(format($$select public.save_checklist('Mine', '', '[{"label":"x","kind":"yes"}]')$$), 'workers cannot make checklists');
select pg_temp.expect_error(format($$select public.fill_checklist(%L, current_date, '{}')$$, :'cl'), 'required answers are needed');
select pg_temp.expect_error(format($$select public.fill_checklist(%L, current_date, jsonb_build_object(%L, 'yes', %L, 40))$$, :'cl', :'yes_id', :'num_id'), 'yes/no must be yes or no');
select public.fill_checklist(:'cl', current_date, jsonb_build_object(:'yes_id', false, :'num_id', 40, :'txt_id', '  one cow limping  '), 'checked at 6') as run \gset
select case when problems = 1 and answers ->> :'txt_id' = 'one cow limping' then 'PASS a "no" counts as a problem; text is tidied' else 'FAIL' end from public.checklist_runs where id = :'run';
reset role;
select case when count(*) >= 1 then 'PASS the owner is told about the problem' else 'FAIL' end
from public.notifications where to_user = '00000000-0000-0000-0000-000000000002' and text like 'Morning kraal check: Water troughs full%';

-- changing the checklist does not change what was answered
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select public.save_checklist('Morning kraal check', 'Before milking', jsonb_build_array(jsonb_build_object('id', :'yes_id', 'label', 'Troughs full and clean', 'kind', 'yes')), null, :'cl');
select case when items -> 0 ->> 'label' = 'Water troughs full' and jsonb_array_length(items) = 3 then 'PASS old answers keep the old items' else 'FAIL' end from public.checklist_runs where id = :'run';
select pg_temp.expect_error(format($$select public.save_checklist('X', '', '[{"id":"nope","label":"x","kind":"yes"}]', null, %L)$$, :'cl'), 'cannot slip in an item id from elsewhere');
select public.archive_checklist(:'cl', 'season over');
reset role;
select pg_temp.act((select id from public.profiles where role = 'worker' and status = 'active' limit 1));
select pg_temp.expect_error(format($$select public.fill_checklist(%L, current_date, jsonb_build_object(%L, true))$$, :'cl', :'yes_id'), 'a put-away checklist cannot be filled');
reset role;
