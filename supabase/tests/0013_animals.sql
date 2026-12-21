-- Checks for 0013 (each animal with its ear tag). Runs after the earlier files on the same scratch database.
\set ON_ERROR_STOP 1
\set dad '00000000-0000-0000-0000-000000000002'
\set kato '00000000-0000-0000-0000-000000000003'
\set sarah '00000000-0000-0000-0000-000000000005'
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;

select pg_temp.act(:'kato');
select app.cat_count('cattle-cows') as cows0, app.cat_count('cattle-female-calves') as fcalves0 \gset
-- tag a cow that is already counted
select public.register_animal(' ug 001 ', 'cattle-cows', 'Nalongo', 'f', '2021-03-01', '', 'Ankole', 'Long horns, white face') as cow \gset
select case when tag = 'UG001' and sex = 'f' and status = 'on_farm' then 'PASS a tag is stored the same way however it was typed' else 'FAIL' end from public.animals where id = :'cow';
select case when app.cat_count('cattle-cows') = :cows0 then 'PASS tagging does not change the count' else 'FAIL' end;
select pg_temp.expect_error($$select public.register_animal('UG001', 'cattle-cows')$$, 'one tag per animal on the farm');
select pg_temp.expect_error($$select public.register_animal('UG050', 'cattle-bulls', '', 'f')$$, 'a female cannot be tagged into the bulls');
select pg_temp.expect_error($$select public.register_animal('UG051', 'cattle-cows', '', null, null, 'NOPE')$$, 'the mother tag must exist');

-- a birth with the calf's tag and its mother
select public.add_livestock_event('cattle-female-calves', 'birth', 1, current_date, 'Calved at night', null, '', '', 'owner', '[]', '{}', array['ug 101'], 'UG001') as birth \gset
select case when count(*) = 1 and min(mother_id::text) = :'cow' and min(born_on) = current_date then 'PASS a calf is tagged at birth, with its mother' else 'FAIL' end
from public.animals where tag = 'UG101' and status = 'on_farm';
select case when app.cat_count('cattle-female-calves') = :fcalves0 + 1 then 'PASS the birth adds to the count' else 'FAIL' end;
select id as calf from public.animals where tag = 'UG101' and status = 'on_farm' \gset
select pg_temp.expect_error($$select public.add_livestock_event('cattle-cows', 'birth', 1, current_date, '', null, '', '', 'owner', '[]', '{}', array['A1','A2'])$$, 'more tags than animals is refused');
select pg_temp.expect_error(format($$update public.livestock_events set qty = 3 where id = %L$$, :'birth'), 'nobody can change records directly');
reset role;
select pg_temp.expect_error(format($$update public.livestock_events set qty = 3 where id = %L$$, :'birth'), 'a record that names tagged animals keeps its number');
select pg_temp.act(:'kato');

-- the calf grows up: move it to the cows with its tag
select public.move_animals('cattle-female-calves', 'cattle-cows', 1, current_date, 'Grown into a heifer', array[:'calf']::uuid[]) as mv \gset
select case when (select category_id from public.animals where id = :'calf') = 'cattle-cows' and app.cat_count('cattle-cows') = :cows0 + 1
  and app.cat_count('cattle-female-calves') = :fcalves0 then 'PASS a move changes both counts and the animal''s group' else 'FAIL' end;
select pg_temp.expect_error($$select public.move_animals('cattle-cows', 'goats-does', 1, current_date)$$, 'no moves between sections');

-- tags can never outnumber the animals in a group
select app.cat_count('turkeys-toms') as toms \gset
select pg_temp.expect_error(format($$select public.register_animal(t, 'turkeys-toms') from (select 'T' || g as t from generate_series(1, %s) g) x$$, :toms + 1), 'tags cannot outnumber the count');

-- a tagged cow is sold: the count, the animal and the money agree
reset role;
select pg_temp.act(:'dad');
select public.add_livestock_event('cattle-cows', 'sale', 9, current_date, 'Market', 2500000, 'MPCOW1', 'Butcher', 'owner', '[]', array[:'cow']::uuid[]) as sale \gset
select case when (select status from public.animals where id = :'cow') = 'sold' and (select qty from public.livestock_events where id = :'sale') = 1
  and app.cat_count('cattle-cows') = :cows0 then 'PASS selling a tagged cow sells exactly that one' else 'FAIL' end;
select case when description like '%(UG001)%' then 'PASS the money record names the tag' else 'FAIL ' || description end from public.ledger where tx_id = 'MPCOW1';
select pg_temp.expect_error(format($$select public.add_livestock_event('cattle-cows', 'death', 1, current_date, 'x', null, '', '', 'owner', '[]', array[%L]::uuid[])$$, :'cow'), 'a sold animal cannot die again');
select public.register_animal('UG001', 'cattle-cows', 'Second cow') as reused \gset
select 'PASS a tag can be reused once its animal has left' as reuse;
reset role;
select pg_temp.act(:'dad');
select pg_temp.expect_error(format($$select public.void_livestock_event(%L, 'Wrong cow')$$, :'sale'), 'the sale cannot be cancelled while its tag is on another animal');
select public.edit_animal(:'reused', 'UG001B', 'Second cow', 'f', null, '', '', '', '');
select public.void_livestock_event(:'sale', 'Wrong cow');
select case when (select status from public.animals where id = :'cow') = 'on_farm' and (select status from public.ledger where tx_id = 'MPCOW1') = 'voided'
  then 'PASS cancelling the sale brings the cow back and cancels the money' else 'FAIL' end;
reset role;

-- a sick case that names the animal
select pg_temp.act(:'sarah');
select public.add_sick_case(null, null, '', 'Mastitis', 'Swollen udder', 'Antibiotic', 'treating', '{}', :'cow') as sick \gset
select case when category_id = 'cattle-cows' and qty = 1 and animal like 'UG001%' then 'PASS a sick record follows the animal' else 'FAIL' end from public.sick_cases where id = :'sick';
select pg_temp.expect_error(format($$select public.add_sick_case(null, null, '', 'Again', '', 'x', 'treating', '{}', %L)$$, :'cow'), 'one open sick record per animal');
select public.edit_animal(:'cow', 'UG001', 'Nalongo', 'f', '2021-03-01', '', 'Ankole', 'Long horns, white face, notched left ear', '');
reset role;
select case when edits::text like '%notched%' and edits::text like '%"Marks"%' then 'PASS an edit is kept in the animal''s history' else 'FAIL' end from public.animals where id = :'cow';
select pg_temp.act(:'sarah');
reset role;
select case when count(*) > 0 then 'PASS each step is in the audit trail' else 'FAIL' end from public.audit_log where entity = 'Animal';
