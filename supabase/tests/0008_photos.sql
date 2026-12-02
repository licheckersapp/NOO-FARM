-- Checks for 0008 (several photos). Runs after 0001-0007 on the same scratch database.
\set ON_ERROR_STOP 1
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;

select pg_temp.act('00000000-0000-0000-0000-000000000002');
select public.add_money('out', 'Fuel', 90000, current_date, 'Diesel, two pages', 'MPPAGES',
  array['receipts/00000000-0000-0000-0000-000000000002/a.jpg', 'receipts/00000000-0000-0000-0000-000000000002/b.jpg']) as fuel_id \gset
select case when cardinality(receipt_paths) = 2 then 'PASS one record keeps two receipt photos' else 'FAIL' end from public.ledger where id = :'fuel_id';
select pg_temp.expect_error($$select public.add_money('out', 'Fuel', 1, current_date, 'x', 'MPX1', array['receipts/someone-else/a.jpg'])$$, 'receipt photos must be your own uploads');
select pg_temp.expect_error(format($$select public.add_money('out', 'Fuel', 1, current_date, 'x', 'MPX2', %L)$$,
  (select array_agg('receipts/00000000-0000-0000-0000-000000000002/' || g || '.jpg') from generate_series(1, 11) g)), 'at most 10 receipt photos');
select public.edit_money(:'fuel_id', 'Fuel', 90000, current_date, 'Diesel, two pages', 'MPPAGES', array['receipts/00000000-0000-0000-0000-000000000002/c.jpg']);
select case when receipt_paths = array['receipts/00000000-0000-0000-0000-000000000002/a.jpg', 'receipts/00000000-0000-0000-0000-000000000002/b.jpg', 'receipts/00000000-0000-0000-0000-000000000002/c.jpg']
  and edits::text like '%Receipt photos%' then 'PASS edit adds photos, keeps old ones, and records the change' else 'FAIL' end from public.ledger where id = :'fuel_id';
select case when app.can_see_file('receipts/00000000-0000-0000-0000-000000000002/b.jpg') then 'PASS second receipt photo opens for the owner' else 'FAIL' end;
reset role;
select pg_temp.act('00000000-0000-0000-0000-000000000005');   -- a worker without see_finance
select case when not app.can_see_file('receipts/00000000-0000-0000-0000-000000000002/b.jpg') then 'PASS a worker cannot open money receipts' else 'FAIL' end;
reset role;
select case when not exists (select 1 from information_schema.columns where table_name in ('ledger', 'payments') and column_name in ('receipt_path', 'proxy_photo'))
  then 'PASS old one-photo columns are gone' else 'FAIL' end;
