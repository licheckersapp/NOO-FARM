-- Checks for 0004. Run after 0001 and 0003 checks on a scratch database.
\set ON_ERROR_STOP 1
create or replace function pg_temp.act(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns text language plpgsql as $$
begin execute sql; return 'FAIL (no error): ' || msg; exception when others then return 'PASS ' || msg || ' -> ' || sqlerrm; end $$;
\set dad '00000000-0000-0000-0000-000000000002'
\set kato '00000000-0000-0000-0000-000000000003'
\set sarah '00000000-0000-0000-0000-000000000005'
reset role;
-- Peter has no smartphone
select pg_temp.act(:'dad');
select public.invite_person('peter@noo.farm', 'Peter Okot', 'worker', null, null, false) is not null;
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000006', 'peter@noo.farm');
\set peter '00000000-0000-0000-0000-000000000006'

-- jobs: proof by someone else only for a worker without a smartphone; proof sender cannot confirm
select pg_temp.act(:'dad');
select public.create_task('Slash north pasture', '', :'peter', current_date, 'high', 'weekly', true) as t1 \gset
select public.create_task('Clean kraal', '', :'sarah', current_date, 'normal', 'none', true) as t2 \gset
reset role;
select pg_temp.act(:'kato');
select pg_temp.expect_error(format($$select public.submit_task_proof(%L, '{}', '{}')$$, :'t1'), 'proof needs a photo');
select pg_temp.expect_error(format($$select public.submit_task_proof(%L, '{tasks/someoneelse/a.jpg}', '{after}')$$, :'t1'), 'cannot claim another person''s upload');
select public.submit_task_proof(:'t1', array['tasks/' || :'kato' || '/before.jpg', 'tasks/' || :'kato' || '/after.jpg'], '{before,after}');
select pg_temp.expect_error(format($$select public.submit_task_proof(%L, array['tasks/%s/x.jpg'], '{after}')$$, :'t2', :'kato'), 'manager cannot send proof for a worker who has a smartphone');
select pg_temp.expect_error(format($$select public.verify_task(%L)$$, :'t1'), 'proof sender cannot confirm');
reset role;
select pg_temp.act(:'dad');
select public.verify_task(:'t1');
reset role;
select case when count(*) = 1 then 'PASS weekly job came back for next week' else 'FAIL' end from public.tasks where repeat_of = :'t1' and due = current_date + 7;
select case when on_behalf_of = :'peter' then 'PASS proof marked on behalf of Peter' else 'FAIL' end from public.task_proofs limit 1;

-- equipment: cannot give out more than is there; missing items reported
select pg_temp.act(:'kato');
select public.save_item(null, 'Pangas', 'Tools', 'pcs', 18, 'Tool store', 'Good', null) as item \gset
select public.issue_item(:'item', :'peter', 2, '') is not null;
select pg_temp.expect_error(format($$select public.issue_item(%L, %L, 17, '')$$, :'item', :'peter'), 'cannot issue more than available');
select public.count_item(:'item', 15, 'Weekly count');
reset role;
select case when count(*) >= 1 then 'PASS missing pangas reported to owner' else 'FAIL' end from public.notifications where to_user = :'dad' and text like '%missing%';

-- documents: private stays private
select pg_temp.act(:'dad');
select public.add_document('Land title', 'Credentials', 'docs/' || :'dad' || '/title.pdf', 'application/pdf', null, true, '') is not null;
reset role;
select pg_temp.act(:'sarah');
select case when count(*) = 0 then 'PASS worker cannot see private document' else 'FAIL' end from public.documents;
select case when not app.can_see_file('docs/' || :'dad' || '/title.pdf') then 'PASS worker cannot open the private file' else 'FAIL' end;
reset role;

-- chat: DMs private, mentions, replies, ticks, reactions
select pg_temp.act(:'dad');
select public.send_message('general', 'Morning team. @sarah please check the calves', null, null) as m1 \gset
select case when (select mentions from public.messages where id = :'m1') = array[:'sarah'::uuid] then 'PASS mention found' else 'FAIL' end;
select public.send_message('dm:' || least(:'dad', :'kato') || '+' || greatest(:'dad', :'kato'), 'Kato, private note', null, null) as m2 \gset
reset role;
select pg_temp.act(:'sarah');
select case when count(*) = 0 then 'PASS Sarah cannot read Dad and Kato''s private chat' else 'FAIL' end from public.messages where id = :'m2';
select pg_temp.expect_error(format($$select public.send_message('dm:%s+%s', 'sneak', null, null)$$, :'dad', :'kato'), 'cannot post into someone else''s private chat');
select public.mark_delivered();
select public.send_message('general', 'Done', null, :'m1') is not null;
select public.react_to_message(:'m1', '👍');
select public.react_to_message(:'m1', '❤️');
select pg_temp.expect_error(format($$select public.react_to_message(%L, '👍')$$, :'m2'), 'cannot react in a chat you are not in');
reset role;
select case when emoji = '❤️' and (select count(*) from public.message_reactions where message_id = :'m1') = 1 then 'PASS one reaction per person' else 'FAIL' end
  from public.message_reactions where message_id = :'m1';
select case when seen_at is null then 'PASS delivered but not seen yet' else 'FAIL' end from public.message_receipts where message_id = :'m1' and user_id = :'sarah';
select pg_temp.act(:'sarah'); select public.mark_seen('general'); reset role;
select case when seen_at is not null then 'PASS seen after opening the chat' else 'FAIL' end from public.message_receipts where message_id = :'m1' and user_id = :'sarah';
select case when count(*) >= 1 then 'PASS reply notified the author' else 'FAIL' end from public.notifications where to_user = :'dad' and text like '%replied to you%';

-- files
select pg_temp.act(:'sarah');
select pg_temp.expect_error(format($$insert into storage.objects (bucket_id, name, owner_id) values ('farm', 'sick/%s/x.jpg', %L)$$, :'dad', :'sarah'), 'cannot upload into someone else''s folder');
insert into storage.objects (bucket_id, name, owner_id) values ('farm', 'sick/' || :'sarah' || '/cow.jpg', :'sarah');
reset role;
select 'PASS uploaded into own folder';
