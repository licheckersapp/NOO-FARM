-- Checks for 0003. Run after 0001_people.sql on a scratch database.
\set ON_ERROR_STOP 1
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;
\set dad '00000000-0000-0000-0000-000000000002'
\set kato '00000000-0000-0000-0000-000000000003'
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000005', 'sarah@noo.farm');

-- nothing is counted until the owner records a head count
select case when bool_and(not counted) then 'PASS every group starts not counted' else 'FAIL' end from public.category_counts;
select pg_temp.act(:'kato');
select pg_temp.expect_error($$select public.record_head_count('[{"category":"cattle-cows","count":38}]')$$, 'manager cannot record a head count');
reset role;
select pg_temp.act(:'dad');
select public.record_head_count('[{"category":"cattle-bulls","count":7},{"category":"cattle-castrates","count":10},{"category":"cattle-cows","count":38},{"category":"cattle-male-calves","count":34},{"category":"cattle-female-calves","count":53}]');
select pg_temp.expect_error($$select public.record_head_count('[{"category":"cattle-cows","count":40}]')$$, 'correcting a count needs a reason');
reset role;
select case when sum(total) = 142 and bool_and(counted) then 'PASS first head count recorded: cattle 142' else 'FAIL ' || sum(total) end from public.category_counts where section_id = 'cattle';

-- manager records a sale with a price: money waits, price stays private, count drops
select pg_temp.act(:'kato');
select public.add_livestock_event('cattle-bulls', 'sale', 2, current_date, 'Sold at market', 3000000, 'MP111', 'Butcher', 'team') is not null;
select case when total = 5 then 'PASS count derived after sale' else 'FAIL' end from public.category_counts where category_id = 'cattle-bulls';
select case when e.visibility = 'owner' then 'PASS manager sale forced private' else 'FAIL' end from public.livestock_events e where type = 'sale';
select case when status = 'pending' then 'PASS manager money waits for check' else 'FAIL ' || status end from public.ledger where category = 'Cattle sales';
select pg_temp.expect_error($$select public.add_livestock_event('cattle-bulls','death',9,current_date,'x')$$, 'cannot remove more than there are');
select pg_temp.expect_error($$select public.add_livestock_event('cattle-bulls','death',1,current_date,'')$$, 'death needs a cause');
reset role;

select pg_temp.act('00000000-0000-0000-0000-000000000005');   -- Sarah, a worker
select case when count(*) = 0 then 'PASS worker cannot see private sale price' else 'FAIL' end from public.sale_details;
select case when count(*) = 0 then 'PASS worker cannot see money' else 'FAIL' end from public.ledger;
select case when count(*) = 1 then 'PASS worker sees the sale happened' else 'FAIL' end from public.livestock_events where type = 'sale';
select pg_temp.expect_error($$select public.add_money('out','Medicine',1000,current_date,'x','')$$, 'worker cannot add money');
select public.add_sick_case('cattle-cows', 2, 'Tag 14', 'Mastitis', 'Hard udder', 'Antibiotic') is not null;
select case when sick = 2 and healthy = 36 then 'PASS healthy = total - sick' else 'FAIL' end from public.category_counts where category_id = 'cattle-cows';
select pg_temp.expect_error($$select public.add_sick_case('cattle-bulls', 9, '', 'x', '', 'y')$$, 'cannot mark more sick than healthy');
select pg_temp.expect_error($$select public.void_livestock_event((select id from public.livestock_events limit 1), 'mistake')$$, 'worker cannot void');
reset role;

-- owner checks the manager's record
select pg_temp.act(:'dad');
select pg_temp.expect_error($$select public.review_money((select id from public.ledger limit 1), false, '')$$, 'query needs a comment');
select public.review_money((select id from public.ledger limit 1), false, 'Price looks low, attach receipt');
reset role;
select case when status = 'queried' then 'PASS owner queried' else 'FAIL' end from public.ledger limit 1;
select case when count(*) >= 1 then 'PASS manager notified of query' else 'FAIL' end from public.notifications where to_user = :'kato' and text like '%queried%';

-- owner's own money is approved at once; owner cannot approve own
select pg_temp.act(:'dad');
select public.add_money('out', 'Medicine', 185000, current_date, 'Penicillin', 'MP999') is not null;
select case when status = 'approved' then 'PASS owner money auto-approved' else 'FAIL' end from public.ledger where category = 'Medicine';
-- payment with a duplicate transaction ID is blocked
select public.record_payment('00000000-0000-0000-0000-000000000005', 250000, current_date, '09:00', 'November', 'Mobile money', 'MP777', '') is not null;
select pg_temp.expect_error($$select public.record_payment('00000000-0000-0000-0000-000000000005', 1000, current_date, null, 'x', 'Mobile money', 'mp777', '')$$, 'same transaction ID cannot pay twice');
select pg_temp.expect_error($$select public.record_payment('00000000-0000-0000-0000-000000000005', 1000, current_date, null, 'x', 'Mobile money', '', '')$$, 'mobile money needs a transaction ID');
select pg_temp.expect_error($$select public.match_payment((select id from public.payments limit 1))$$, 'cannot match before worker confirms');
reset role;

select id as pay_id from public.payments limit 1 \gset
select pg_temp.act(:'kato');
select pg_temp.expect_error(format($$select public.confirm_payment(%L, array['payments/x.jpg'])$$, :'pay_id'), 'manager cannot confirm for a worker with a smartphone');
reset role;
select pg_temp.act('00000000-0000-0000-0000-000000000005');
select public.confirm_payment((select id from public.payments limit 1));
select case when count(*) = 1 then 'PASS worker sees own payment' else 'FAIL' end from public.payments;
reset role;
select pg_temp.act(:'dad');
select public.match_payment((select id from public.payments limit 1));
reset role;
select case when status = 'matched' then 'PASS payment recorded → confirmed → matched' else 'FAIL' end from public.payments;
select case when count(*) = 1 then 'PASS payment created a wages record' else 'FAIL' end from public.ledger where category = 'Wages';

-- void instead of delete, and a voided sale gives the animals back
select pg_temp.act(:'dad');
select public.void_livestock_event((select id from public.livestock_events where type = 'sale'), 'Entered twice');
reset role;
select case when total = 7 then 'PASS void restores the count' else 'FAIL ' || total end from public.category_counts where category_id = 'cattle-bulls';
select case when status = 'voided' then 'PASS linked money voided too' else 'FAIL' end from public.ledger where category = 'Cattle sales';

-- health plan repeats from the day it was done
select pg_temp.act(:'kato');
select public.save_health_schedule(null, 'cattle', 'deworm', 'Deworm all cattle', 'Albendazole', 60, current_date, '07:00', '{}') is not null;
select public.mark_health_done((select id from public.health_schedules limit 1), current_date - 1, 'Done');
reset role;
select case when next_due = current_date + 59 then 'PASS next date = done date + 60 days' else 'FAIL ' || next_due end from public.health_schedules;

select pg_temp.act(:'kato');
select public.save_milk(null, current_date, 15, 14, 12, '') is not null;
select pg_temp.expect_error($$select public.save_milk(null, current_date, 1, 1, 1, '')$$, 'one milk record per day');
reset role;
set role anon;
select pg_temp.expect_error($$select count(*) from public.ledger$$, 'signed-out visitors have no table rights');
reset role;

-- a later correction keeps the recorded events on top of the new number
select pg_temp.act(:'dad');
select public.record_head_count('[{"category":"cattle-cows","count":40}]', 'Recount after market day');
reset role;
select case when total = 40 then 'PASS corrected count shows exactly what was counted' else 'FAIL ' || total end from public.category_counts where category_id = 'cattle-cows';
-- people confirm their own details
select pg_temp.act(:'kato');
select pg_temp.expect_error($$select public.confirm_my_details('K', '', true)$$, 'details need a real name and phone');
select public.confirm_my_details('Kato Joseph Mukasa', '+256 700 123 456', true);
reset role;
select case when details_confirmed and full_name = 'Kato Joseph Mukasa' then 'PASS person confirmed their own details' else 'FAIL' end from public.profiles where id = :'kato';
