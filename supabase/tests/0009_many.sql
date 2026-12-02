-- Checks for 0009 (many at once). Runs after the earlier test files on the same scratch database.
\set ON_ERROR_STOP 1
\set dad '00000000-0000-0000-0000-000000000002'
\set kato '00000000-0000-0000-0000-000000000003'
\set sarah '00000000-0000-0000-0000-000000000005'
\set peter '00000000-0000-0000-0000-000000000006'
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;

-- the manager adds three money records; they wait for the owner
select pg_temp.act(:'kato');
select public.add_money('out', 'Feed', 30000 + g, current_date, 'Bulk feed ' || g, 'MPBULK' || g) from generate_series(1, 3) g;
reset role;
select array_agg(id order by tx_id) as recs from public.ledger where tx_id like 'MPBULK%' \gset

select pg_temp.act(:'dad');
select public.add_money('out', 'Feed', 5000, current_date, 'Owner own feed', 'MPOWN') as own \gset
-- one of the ticked records is the owner's own: nothing changes, and the message names it
select pg_temp.expect_error(format($$select public.review_money_many(%L::uuid[] || %L::uuid, true)$$, :'recs', :'own'), 'all or nothing, naming the record that failed');
select case when count(*) = 3 then 'PASS nothing approved after the failure' else 'FAIL' end from public.ledger where tx_id like 'MPBULK%' and status = 'pending';
select pg_temp.expect_error($$select public.review_money_many('{}', true)$$, 'must tick at least one');
select pg_temp.expect_error(format($$select public.review_money_many(%L::uuid[], false, '')$$, :'recs'), 'sending back many still needs a comment');
select public.review_money_many(:'recs'::uuid[], true) = 3 as approved_three;
select case when count(*) = 3 then 'PASS three records approved at once' else 'FAIL' end from public.ledger where tx_id like 'MPBULK%' and status = 'approved';
select case when count(*) = 3 then 'PASS each approval is in the audit trail' else 'FAIL ' || count(*) end
from public.audit_log where action = 'approved' and entity = 'Money' and entity_id = any (:'recs'::text[]);
reset role;

-- jobs: give two jobs to one person, then cancel them together
select pg_temp.act(:'dad');
select public.create_task('Fix gate ' || g, '', :'sarah', current_date, 'normal', 'none', false) from generate_series(1, 2) g;
reset role;
select array_agg(id) as jobs from public.tasks where title like 'Fix gate _' \gset
select pg_temp.act(:'sarah');
select pg_temp.expect_error(format($$select public.assign_tasks_many(%L, %L)$$, :'jobs', :'peter'), 'a worker cannot give out jobs');
reset role;
select pg_temp.act(:'dad');
select public.assign_tasks_many(:'jobs'::uuid[], :'peter') = 2 as assigned;
select case when count(*) = 2 then 'PASS two jobs given to one person, with edit history' else 'FAIL' end
from public.tasks where id = any (:'jobs'::uuid[]) and assignee = :'peter' and jsonb_array_length(edits) = 1;
select pg_temp.expect_error(format($$select public.cancel_tasks_many(%L, '')$$, :'jobs'), 'cancelling many needs a reason');
select public.cancel_tasks_many(:'jobs'::uuid[], 'Gate replaced instead') = 2 as cancelled;
select case when count(*) = 2 then 'PASS two jobs cancelled with the reason kept' else 'FAIL' end
from public.tasks where id = any (:'jobs'::uuid[]) and status = 'cancelled' and cancel_reason = 'Gate replaced instead';
reset role;

-- documents: move two to another group, then archive them
select pg_temp.act(:'dad');
select public.add_document('Pasture ' || g, 'Farm photos', 'docs/' || :'dad' || '/p' || g || '.jpg', 'image/jpeg', null, false, '') from generate_series(1, 2) g;
select array_agg(id) as docs from public.documents where title like 'Pasture _' \gset
select public.move_documents(:'docs'::uuid[], 'Receipts') = 2 as moved;
select case when count(*) = 2 then 'PASS two documents moved, with edit history' else 'FAIL' end
from public.documents where id = any (:'docs'::uuid[]) and category = 'Receipts' and jsonb_array_length(edits) = 1;
select public.archive_documents(:'docs'::uuid[], 'Duplicates') = 2 as archived;
select case when count(*) = 2 then 'PASS two documents archived with a reason' else 'FAIL' end
from public.documents where id = any (:'docs'::uuid[]) and status = 'archived';
reset role;

-- notifications: each person clears only their own
select id as note_id from public.notifications where to_user = :'dad' limit 1 \gset
select pg_temp.act(:'kato');
select public.clear_notifications(array[:'note_id']::uuid[]) = 0 as cannot_clear_someone_elses;
reset role;
select pg_temp.act(:'dad');
select case when public.clear_notifications(array[:'note_id']::uuid[]) = 1 then 'PASS owner clears own notice' else 'FAIL' end;
reset role;
select case when cleared_at is not null and read_at is not null then 'PASS a cleared notice is kept, marked cleared' else 'FAIL' end from public.notifications where id = :'note_id';
