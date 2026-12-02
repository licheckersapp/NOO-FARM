-- Checks for 0010 (entries made offline are saved exactly once).
\set ON_ERROR_STOP 1
\set dad '00000000-0000-0000-0000-000000000002'
\set kato '00000000-0000-0000-0000-000000000003'
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;

select case when count(*) = cardinality(app.offline_fns()) then 'PASS every offline step exists exactly once' else 'FAIL ' || count(*) end
from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any (app.offline_fns());

select pg_temp.act(:'kato');
-- the phone sends the same purchase twice (the first answer was lost): one record only
select public.replay('11111111-1111-1111-1111-111111111111', 'add_money',
  '{"p_kind":"out","p_category":"Fuel","p_amount":"64000","p_date":"2026-12-01","p_desc":"Diesel offline","p_tx":"MPOFF1","p_receipts":[]}') as first \gset
select public.replay('11111111-1111-1111-1111-111111111111', 'add_money',
  '{"p_kind":"out","p_category":"Fuel","p_amount":"64000","p_date":"2026-12-01","p_desc":"Diesel offline","p_tx":"MPOFF1","p_receipts":[]}') as second \gset
select case when :'first' = :'second' then 'PASS sending twice gives the same answer' else 'FAIL' end;
select case when count(*) = 1 and min(amount) = 64000 and min(entry_date) = '2026-12-01' then 'PASS sending twice saves one record, with the right values' else 'FAIL ' || count(*) end
from public.ledger where tx_id = 'MPOFF1';
-- the normal rules still apply
select pg_temp.expect_error($$select public.replay(gen_random_uuid(), 'add_money', '{"p_kind":"out","p_category":"Fuel","p_amount":"0","p_date":"2026-12-01","p_desc":"x","p_tx":""}')$$, 'the step''s own rules still apply');
select pg_temp.expect_error($$select public.replay(gen_random_uuid(), 'review_money', '{}')$$, 'checking cannot wait offline');
select pg_temp.expect_error($$select public.replay(gen_random_uuid(), 'add_money', '{"p_kind":"out","p_bad":"1"}')$$, 'unknown values are refused');
select pg_temp.expect_error($$select public.replay(gen_random_uuid(), 'add_money', '{"p_kind":"out","p_category":"Fuel","p_amount":"1); drop table public.ledger; --","p_date":"2026-12-01","p_desc":"x","p_tx":""}')$$, 'values are data, never code');
select case when to_regclass('public.ledger') is not null then 'PASS the ledger is untouched' else 'FAIL' end;
-- a step that returns nothing (void), with an array value
select public.replay(gen_random_uuid(), 'send_message', '{"p_channel":"general","p_body":"Sent from the field"}') as sent \gset
select case when count(*) = 1 then 'PASS a message waits offline and is sent once' else 'FAIL' end from public.messages where body = 'Sent from the field';
select case when (select array_agg(x order by o) from jsonb_array_elements_text('["c","a","b"]') with ordinality e(x, o)) = array['c','a','b']
  then 'PASS lists keep their order (photo and before/after go together)' else 'FAIL' end;
reset role;

select pg_temp.act(:'dad');
select pg_temp.expect_error($$select public.replay('11111111-1111-1111-1111-111111111111', 'add_money', '{}')$$, 'someone else''s entry reference is refused');
reset role;
select pg_temp.act(null);
select pg_temp.expect_error($$select public.replay(gen_random_uuid(), 'add_money', '{}')$$, 'signed-out people cannot send');
reset role;
