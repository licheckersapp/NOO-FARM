-- NOO Farm 0004: jobs with photo proof, equipment, documents, chat, and the photo/file store.

create type public.task_status as enum ('todo', 'review', 'done', 'cancelled');

-- ================================================================ files
-- Every file lives in the private "farm" bucket at  <area>/<uploader id>/<file name>.
-- A person may upload only into their own folder. A file can be opened by its uploader, or by anyone
-- who may see the record that points to it (a private sale photo stays private, a DM photo stays in the DM).
create function app.check_paths(p_area text, p_paths text[]) returns void
language plpgsql stable set search_path = '' as $$
declare p text;
begin
  foreach p in array coalesce(p_paths, '{}') loop
    if split_part(p, '/', 1) <> p_area or split_part(p, '/', 2) <> auth.uid()::text then
      raise exception 'A file was not uploaded to the right place. Please upload it again.';
    end if;
  end loop;
end $$;

-- ================================================================ jobs
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  notes text not null default '',
  assignee uuid not null references public.profiles (id),
  due date not null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status public.task_status not null default 'todo',
  repeat text not null default 'none' check (repeat in ('none', 'daily', 'weekly', 'monthly')),
  require_proof boolean not null default true,
  submitted_by uuid references public.profiles (id),
  submitted_at timestamptz,
  verified_by uuid references public.profiles (id),
  verified_at timestamptz,
  sent_back_note text,
  cancel_reason text,
  repeat_of uuid references public.tasks (id),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);
create index tasks_assignee on public.tasks (assignee, status);

create table public.task_proofs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id),
  kind text not null check (kind in ('before', 'after', 'other')),
  path text not null,
  uploaded_by uuid not null references public.profiles (id),
  on_behalf_of uuid references public.profiles (id),   -- a worker without a smartphone
  created_at timestamptz not null default now()
);

-- ================================================================ equipment
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  category text not null,
  unit text not null default 'pcs',
  expected numeric not null default 0 check (expected >= 0),   -- how many should be on the farm
  counted numeric not null default 0 check (counted >= 0),     -- last stock count
  location text not null default '',
  condition text not null default 'Good',
  expiry date,
  checked_at timestamptz,
  checked_by uuid references public.profiles (id),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);
create table public.inventory_issues (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id),
  person uuid not null references public.profiles (id),
  qty numeric not null check (qty > 0),
  note text not null default '',
  issued_by uuid not null references public.profiles (id),
  issued_at timestamptz not null default now(),
  returned_by uuid references public.profiles (id),
  returned_at timestamptz
);
create function app.item_out(item uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(qty), 0) from public.inventory_issues where item_id = item and returned_at is null
$$;

-- ================================================================ documents and photos library
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  category text not null,
  path text not null,
  mime text not null default '',
  section_id text references public.sections (id),
  private boolean not null default false,   -- private documents: owner side and people allowed to see credentials
  note text not null default '',
  status text not null default 'ok' check (status in ('ok', 'archived')),
  archive_reason text,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);
create function app.can_see_doc(d public.documents) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member() and (not d.private or d.created_by = auth.uid() or app.can('see_credentials'))
$$;

-- ================================================================ chat
create table public.channels (
  id text primary key,                     -- 'general', a team slug, or 'dm:<id>+<id>' (ids sorted)
  name text not null,
  about text not null default '',
  kind text not null check (kind in ('everyone', 'group', 'dm')),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create table public.channel_members (
  channel_id text not null references public.channels (id),
  user_id uuid not null references public.profiles (id),
  primary key (channel_id, user_id)
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  channel_id text not null references public.channels (id),
  sender uuid not null references public.profiles (id),
  body text not null default '',
  image_path text,
  reply_to uuid references public.messages (id),
  mentions uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint not_empty check (length(trim(body)) > 0 or image_path is not null)
);
create index messages_channel on public.messages (channel_id, created_at);
create table public.message_receipts (
  message_id uuid not null references public.messages (id),
  user_id uuid not null references public.profiles (id),
  delivered_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key (message_id, user_id)
);
create table public.message_reactions (
  message_id uuid not null references public.messages (id),
  user_id uuid not null references public.profiles (id),
  emoji text not null check (emoji in ('👍', '❤️', '😂', '🙏', '✅', '👀')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)          -- one reaction per person, like WhatsApp
);

create function app.in_channel(ch text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member() and case
    when ch like 'dm:%' then auth.uid()::text = any (string_to_array(substr(ch, 4), '+'))
    else exists (select 1 from public.channels c where c.id = ch and (c.kind = 'everyone'
           or exists (select 1 from public.channel_members m where m.channel_id = ch and m.user_id = auth.uid())))
  end
$$;
create function app.channel_people(ch text) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.id), '{}') from public.profiles p where p.status = 'active' and case
    when ch like 'dm:%' then p.id::text = any (string_to_array(substr(ch, 4), '+'))
    when (select kind from public.channels where id = ch) = 'everyone' then true
    else exists (select 1 from public.channel_members m where m.channel_id = ch and m.user_id = p.id)
  end
$$;

insert into public.channels (id, name, about, kind) values ('general', 'General', 'Everyone on the farm', 'everyone');

-- ================================================================ grants + RLS
do $$ declare t text; begin
  foreach t in array array['tasks','task_proofs','inventory_items','inventory_issues','documents','channels','channel_members','messages','message_receipts','message_reactions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update on public.%I to service_role', t);
  end loop;
end $$;

create policy "members read" on public.tasks            for select to authenticated using (app.is_member());
create policy "members read" on public.task_proofs      for select to authenticated using (app.is_member());
create policy "members read" on public.inventory_items  for select to authenticated using (app.is_member());
create policy "members read" on public.inventory_issues for select to authenticated using (app.is_member());
create policy "allowed read" on public.documents        for select to authenticated using (app.can_see_doc(documents));
create policy "own channels" on public.channels         for select to authenticated using (app.in_channel(id));
create policy "own channels" on public.channel_members  for select to authenticated using (app.in_channel(channel_id));
create policy "own channels" on public.messages         for select to authenticated using (app.in_channel(channel_id));
create policy "own channels" on public.message_receipts for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and app.in_channel(m.channel_id)));
create policy "own channels" on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and app.in_channel(m.channel_id)));

-- ================================================================ job functions
create function public.create_task(p_title text, p_notes text, p_assignee uuid, p_due date, p_priority text, p_repeat text, p_require_proof boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; a public.profiles;
begin
  perform app.require('assign_tasks');
  select * into a from public.profiles where id = p_assignee and status = 'active';
  if a.id is null then raise exception 'Choose an active person.'; end if;
  insert into public.tasks (title, notes, assignee, due, priority, repeat, require_proof, created_by)
  values (trim(p_title), coalesce(trim(p_notes), ''), p_assignee, p_due, p_priority, p_repeat, p_require_proof, auth.uid()) returning id into v_id;
  perform app.audit('created', 'Task', v_id::text, format('Gave "%s" to %s, due %s.', trim(p_title), a.full_name, p_due));
  perform app.notify(array[p_assignee], format('New job for you: %s (due %s).', trim(p_title), to_char(p_due, 'Dy DD Mon')), jsonb_build_object('view', 'tasks', 'open', v_id));
  return v_id;
end $$;

create function public.edit_task(p_id uuid, p_title text, p_notes text, p_assignee uuid, p_due date, p_priority text, p_repeat text, p_require_proof boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.tasks; ch jsonb;
begin
  perform app.require('assign_tasks');
  select * into o from public.tasks where id = p_id and status in ('todo', 'review');
  if o.id is null then raise exception 'Only open jobs can be changed.'; end if;
  ch := app.diff(to_jsonb(o), jsonb_build_object('title', trim(p_title), 'notes', coalesce(trim(p_notes), ''), 'assignee', p_assignee, 'due', p_due,
                                                 'priority', p_priority, 'repeat', p_repeat, 'require_proof', p_require_proof),
                 '{"title":"Job","notes":"Details","assignee":"Given to","due":"Due","priority":"Priority","repeat":"Repeats","require_proof":"Photo proof needed"}');
  if jsonb_array_length(ch) = 0 then return; end if;
  update public.tasks set title = trim(p_title), notes = coalesce(trim(p_notes), ''), assignee = p_assignee, due = p_due, priority = p_priority,
    repeat = p_repeat, require_proof = p_require_proof, edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Task', p_id::text, format('Edited the job "%s".', o.title));
  if p_assignee <> o.assignee then perform app.notify(array[p_assignee], format('New job for you: %s.', trim(p_title)), jsonb_build_object('view', 'tasks', 'open', p_id)); end if;
end $$;

-- The worker (or a manager for a worker with no smartphone) sends photo proof. Then it waits for a check.
create function public.submit_task_proof(p_id uuid, p_paths text[], p_kinds text[], p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.tasks; a public.profiles; v_behalf boolean; i int;
begin
  perform app.require_member();
  select * into o from public.tasks where id = p_id and status = 'todo';
  if o.id is null then raise exception 'This job is not waiting for proof.'; end if;
  select * into a from public.profiles where id = o.assignee;
  v_behalf := auth.uid() <> o.assignee;
  if v_behalf and (a.has_smartphone or not (app.can('verify_tasks') or app.can('assign_tasks'))) then
    raise exception 'Only % can send proof for this job.', a.full_name using errcode = '42501';
  end if;
  if o.require_proof and cardinality(coalesce(p_paths, '{}')) = 0 then raise exception 'Add at least one photo as proof.'; end if;
  perform app.check_paths('tasks', p_paths);
  for i in 1 .. coalesce(cardinality(p_paths), 0) loop
    insert into public.task_proofs (task_id, kind, path, uploaded_by, on_behalf_of)
    values (p_id, coalesce(p_kinds[i], 'after'), p_paths[i], auth.uid(), case when v_behalf then o.assignee end);
  end loop;
  update public.tasks set status = 'review', submitted_by = auth.uid(), submitted_at = now(), sent_back_note = null where id = p_id;
  perform app.audit('submitted', 'Task', p_id::text, format('Proof sent for "%s"%s.', o.title, case when v_behalf then ' on behalf of ' || a.full_name else '' end));
  perform app.notify(array(select id from public.profiles where status = 'active' and app.has_perm(id, 'verify_tasks') and id <> auth.uid()),
    format('Proof for "%s" is ready for you to check.', o.title), jsonb_build_object('view', 'tasks', 'open', p_id));
end $$;

-- Confirm the work. The person who sent the proof cannot confirm it. Repeating jobs come back for the next date.
create function public.verify_task(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.tasks; v_next date;
begin
  perform app.require('verify_tasks');
  select * into o from public.tasks where id = p_id and status = 'review';
  if o.id is null then raise exception 'This job is not waiting for a check.'; end if;
  if o.submitted_by = auth.uid() or o.assignee = auth.uid() then raise exception 'Someone else must confirm work you sent proof for.'; end if;
  update public.tasks set status = 'done', verified_by = auth.uid(), verified_at = now() where id = p_id;
  perform app.audit('verified', 'Task', p_id::text, format('Confirmed "%s" is done.', o.title));
  perform app.notify(array[o.assignee], format('Your job "%s" was confirmed. Well done.', o.title), jsonb_build_object('view', 'tasks', 'open', p_id));
  if o.repeat <> 'none' then
    v_next := greatest(o.due, current_date) + case o.repeat when 'daily' then interval '1 day' when 'weekly' then interval '7 days' else interval '1 month' end;
    insert into public.tasks (title, notes, assignee, due, priority, repeat, require_proof, repeat_of, created_by)
    values (o.title, o.notes, o.assignee, v_next, o.priority, o.repeat, o.require_proof, o.id, o.created_by);
  end if;
end $$;

create function public.send_back_task(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.tasks; r text := app.require_reason(p_note);
begin
  perform app.require('verify_tasks');
  select * into o from public.tasks where id = p_id and status = 'review';
  if o.id is null then raise exception 'This job is not waiting for a check.'; end if;
  update public.tasks set status = 'todo', sent_back_note = r where id = p_id;
  perform app.audit('sent back', 'Task', p_id::text, format('Sent back "%s": %s', o.title, r));
  perform app.notify(array[o.assignee, o.submitted_by], format('"%s" was sent back: %s', o.title, r), jsonb_build_object('view', 'tasks', 'open', p_id));
end $$;

create function public.cancel_task(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.tasks; r text := app.require_reason(p_reason);
begin
  perform app.require('assign_tasks');
  select * into o from public.tasks where id = p_id and status in ('todo', 'review');
  if o.id is null then raise exception 'Only open jobs can be cancelled.'; end if;
  update public.tasks set status = 'cancelled', cancel_reason = r where id = p_id;
  perform app.audit('cancelled', 'Task', p_id::text, format('Cancelled "%s". Reason: %s', o.title, r));
  perform app.notify(array[o.assignee], format('The job "%s" was cancelled.', o.title), jsonb_build_object('view', 'tasks'));
end $$;

-- ================================================================ equipment functions
create function public.save_item(p_id uuid, p_name text, p_category text, p_unit text, p_expected numeric, p_location text, p_condition text, p_expiry date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.inventory_items; ch jsonb; v_id uuid := p_id;
begin
  perform app.require('manage_inventory');
  if p_expected < 0 then raise exception 'The number cannot be below zero.'; end if;
  if p_id is null then
    insert into public.inventory_items (name, category, unit, expected, counted, location, condition, expiry, checked_at, checked_by, created_by)
    values (trim(p_name), p_category, coalesce(nullif(trim(p_unit), ''), 'pcs'), p_expected, p_expected, coalesce(trim(p_location), ''), coalesce(nullif(trim(p_condition), ''), 'Good'),
            p_expiry, now(), auth.uid(), auth.uid()) returning id into v_id;
    perform app.audit('created', 'Equipment', v_id::text, format('Added %s %s %s.', p_expected, coalesce(nullif(trim(p_unit), ''), 'pcs'), trim(p_name)));
    return v_id;
  end if;
  select * into o from public.inventory_items where id = p_id;
  ch := app.diff(to_jsonb(o), jsonb_build_object('name', trim(p_name), 'category', p_category, 'unit', trim(p_unit), 'expected', p_expected, 'location', coalesce(trim(p_location), ''),
                                                 'condition', trim(p_condition), 'expiry', p_expiry),
                 '{"name":"Name","category":"Type","unit":"Unit","expected":"Should have","location":"Kept at","condition":"Condition","expiry":"Expires"}');
  if jsonb_array_length(ch) = 0 then return p_id; end if;
  update public.inventory_items set name = trim(p_name), category = p_category, unit = trim(p_unit), expected = p_expected, location = coalesce(trim(p_location), ''),
    condition = trim(p_condition), expiry = p_expiry, edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Equipment', p_id::text, format('Edited %s.', o.name));
  return p_id;
end $$;

-- A stock count: how many are really there today. Shortages are written in the audit trail and the owner side is told.
create function public.count_item(p_id uuid, p_counted numeric, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.inventory_items; v_short numeric;
begin
  perform app.require('manage_inventory');
  select * into o from public.inventory_items where id = p_id;
  if o.id is null then raise exception 'Item not found.'; end if;
  if p_counted < 0 then raise exception 'The count cannot be below zero.'; end if;
  update public.inventory_items set counted = p_counted, checked_at = now(), checked_by = auth.uid(),
    edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'counted', 'label', 'Counted', 'from', o.counted, 'to', p_counted, 'note', coalesce(trim(p_note), ''))))
  where id = p_id;
  v_short := o.expected - p_counted - app.item_out(p_id);
  perform app.audit('counted', 'Equipment', p_id::text, format('Counted %s %s: %s%s.', p_counted, o.unit, o.name,
    case when v_short > 0 then format(' (%s missing)', v_short) else '' end));
  if v_short > 0 then
    perform app.notify(app.top_people(), format('Stock count: %s %s %s missing.', v_short, o.unit, o.name), jsonb_build_object('view', 'equipment', 'open', p_id));
  end if;
end $$;

create function public.issue_item(p_id uuid, p_person uuid, p_qty numeric, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.inventory_items; v_id uuid; who text;
begin
  perform app.require('manage_inventory');
  select * into o from public.inventory_items where id = p_id;
  if o.id is null then raise exception 'Item not found.'; end if;
  if p_qty <= 0 or p_qty > o.counted - app.item_out(p_id) then raise exception 'Only % available.', o.counted - app.item_out(p_id); end if;
  select full_name into who from public.profiles where id = p_person and status = 'active';
  if who is null then raise exception 'Choose an active person.'; end if;
  insert into public.inventory_issues (item_id, person, qty, note, issued_by) values (p_id, p_person, p_qty, coalesce(trim(p_note), ''), auth.uid()) returning id into v_id;
  perform app.audit('issued', 'Equipment', p_id::text, format('Gave %s %s %s to %s.', p_qty, o.unit, o.name, who));
  return v_id;
end $$;

create function public.return_item(p_issue uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.inventory_issues;
begin
  perform app.require('manage_inventory');
  select * into i from public.inventory_issues where id = p_issue and returned_at is null;
  if i.id is null then raise exception 'Already returned.'; end if;
  update public.inventory_issues set returned_at = now(), returned_by = auth.uid() where id = p_issue;
  perform app.audit('returned', 'Equipment', i.item_id::text, format('%s returned %s %s.', (select full_name from public.profiles where id = i.person), i.qty,
    (select name from public.inventory_items where id = i.item_id)));
end $$;

-- ================================================================ document functions
create function public.add_document(p_title text, p_category text, p_path text, p_mime text, p_section text, p_private boolean, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require('add_records');
  perform app.check_paths('docs', array[p_path]);
  if p_private and not app.can('see_credentials') then raise exception 'Only people allowed to see private documents can add one.' using errcode = '42501'; end if;
  insert into public.documents (title, category, path, mime, section_id, private, note, created_by)
  values (trim(p_title), p_category, p_path, coalesce(p_mime, ''), p_section, coalesce(p_private, false), coalesce(trim(p_note), ''), auth.uid()) returning id into v_id;
  perform app.audit('created', 'Document', v_id::text, format('Added "%s"%s.', trim(p_title), case when p_private then ' (private)' else '' end));
  return v_id;
end $$;

create function public.edit_document(p_id uuid, p_title text, p_category text, p_section text, p_private boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.documents; ch jsonb;
begin
  perform app.require('edit_records');
  select * into o from public.documents where id = p_id and status = 'ok';
  if o.id is null or not app.can_see_doc(o) then raise exception 'Document not found.'; end if;
  if p_private <> o.private and not app.can('see_credentials') then raise exception 'You cannot change who sees this document.' using errcode = '42501'; end if;
  ch := app.diff(to_jsonb(o), jsonb_build_object('title', trim(p_title), 'category', p_category, 'section_id', p_section, 'private', p_private, 'note', coalesce(trim(p_note), '')),
                 '{"title":"Title","category":"Type","section_id":"Section","private":"Private","note":"Note"}');
  if jsonb_array_length(ch) = 0 then return; end if;
  update public.documents set title = trim(p_title), category = p_category, section_id = p_section, private = p_private, note = coalesce(trim(p_note), ''),
    edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Document', p_id::text, format('Edited "%s".', o.title));
end $$;

create function public.archive_document(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.documents; r text := app.require_reason(p_reason);
begin
  perform app.require('void_records');
  select * into o from public.documents where id = p_id and status = 'ok';
  if o.id is null then raise exception 'Document not found.'; end if;
  update public.documents set status = 'archived', archive_reason = r where id = p_id;
  perform app.audit('archived', 'Document', p_id::text, format('Archived "%s". Reason: %s', o.title, r));
end $$;

-- ================================================================ chat functions
create function public.create_channel(p_name text, p_about text, p_members uuid[]) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id text := trim(both '-' from regexp_replace(lower(trim(p_name)), '[^a-z0-9]+', '-', 'g'));
begin
  if not (app.is_top(app.my_role()) or app.can('assign_tasks')) then raise exception 'You cannot create group chats.' using errcode = '42501'; end if;
  if length(v_id) < 2 or v_id like 'dm%' or v_id = 'general' then raise exception 'Choose another name.'; end if;
  insert into public.channels (id, name, about, kind, created_by) values (v_id, trim(p_name), coalesce(trim(p_about), ''), 'group', auth.uid());
  insert into public.channel_members (channel_id, user_id)
  select v_id, id from public.profiles where status = 'active' and (id = any (p_members) or id = auth.uid() or app.is_top(role)) on conflict do nothing;
  perform app.audit('created', 'Chat', v_id, format('Created the group chat %s.', trim(p_name)));
  return v_id;
end $$;

create function public.send_message(p_channel text, p_body text, p_image text default null, p_reply_to uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_ids text[]; v_other uuid; v_mentions uuid[]; v_people uuid[]; v_name text; v_snip text; v_reply_author uuid;
begin
  perform app.require_member();
  if p_channel like 'dm:%' then
    v_ids := string_to_array(substr(p_channel, 4), '+');
    if cardinality(v_ids) <> 2 or v_ids[1] >= v_ids[2] or not auth.uid()::text = any (v_ids) then raise exception 'Chat not found.'; end if;
    v_other := (case when v_ids[1] = auth.uid()::text then v_ids[2] else v_ids[1] end)::uuid;
    if not exists (select 1 from public.profiles where id = v_other and status = 'active') then raise exception 'This person is no longer on the farm.'; end if;
    insert into public.channels (id, name, kind, created_by) values (p_channel, 'Private', 'dm', auth.uid()) on conflict do nothing;
  elsif not app.in_channel(p_channel) then
    raise exception 'You are not in this chat.' using errcode = '42501';
  end if;
  if p_image is not null then perform app.check_paths('chat', array[p_image]); end if;
  if p_reply_to is not null then
    select sender into v_reply_author from public.messages where id = p_reply_to and channel_id = p_channel;
    if v_reply_author is null then raise exception 'The message you replied to is not in this chat.'; end if;
  end if;
  v_people := app.channel_people(p_channel);
  -- @name mentions people in this chat; @all mentions everyone in it
  select coalesce(array_agg(distinct p.id), '{}') into v_mentions from public.profiles p
   where p.id = any (v_people) and p.id <> auth.uid()
     and (lower(coalesce(p_body, '')) ~ ('(^|[^a-z0-9_])@' || p.handle || '([^a-z0-9_]|$)') or lower(coalesce(p_body, '')) ~ '(^|[^a-z0-9_])@all([^a-z0-9_]|$)');
  insert into public.messages (channel_id, sender, body, image_path, reply_to, mentions)
  values (p_channel, auth.uid(), coalesce(trim(p_body), ''), p_image, p_reply_to, v_mentions) returning id into v_id;
  select full_name into v_name from public.profiles where id = auth.uid();
  v_snip := coalesce(nullif(left(trim(p_body), 60), ''), 'sent a photo');
  if p_channel like 'dm:%' then
    perform app.notify(array[v_other], format('%s: %s', split_part(v_name, ' ', 1), v_snip), jsonb_build_object('view', 'chat', 'ch', p_channel));
  else
    perform app.notify(v_mentions, format('%s mentioned you: %s', split_part(v_name, ' ', 1), v_snip), jsonb_build_object('view', 'chat', 'ch', p_channel));
    if v_reply_author is not null and not v_reply_author = any (v_mentions) then
      perform app.notify(array[v_reply_author], format('%s replied to you: %s', split_part(v_name, ' ', 1), v_snip), jsonb_build_object('view', 'chat', 'ch', p_channel));
    end if;
  end if;
  return v_id;
end $$;

-- Ticks: having the app open marks messages as delivered; opening a chat marks them as seen.
create function public.mark_delivered() returns void
language sql security definer set search_path = '' as $$
  insert into public.message_receipts (message_id, user_id)
  select m.id, auth.uid() from public.messages m
  where m.sender <> auth.uid() and app.in_channel(m.channel_id) and m.created_at > now() - interval '60 days'
  on conflict do nothing
$$;
create function public.mark_seen(p_channel text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.in_channel(p_channel) then return; end if;
  insert into public.message_receipts (message_id, user_id, seen_at)
  select m.id, auth.uid(), now() from public.messages m where m.channel_id = p_channel and m.sender <> auth.uid()
  on conflict (message_id, user_id) do update set seen_at = coalesce(public.message_receipts.seen_at, excluded.seen_at);
end $$;

create function public.react_to_message(p_message uuid, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
declare ch text;
begin
  select channel_id into ch from public.messages where id = p_message;
  if ch is null or not app.in_channel(ch) then raise exception 'Message not found.'; end if;
  if p_emoji is null or exists (select 1 from public.message_reactions where message_id = p_message and user_id = auth.uid() and emoji = p_emoji) then
    delete from public.message_reactions where message_id = p_message and user_id = auth.uid();   -- tapping your own reaction again removes it
  else
    insert into public.message_reactions (message_id, user_id, emoji) values (p_message, auth.uid(), p_emoji)
    on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
end $$;

-- ================================================================ storage bucket + rules
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('farm', 'farm', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;

create function app.can_see_file(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member() and case split_part(p_name, '/', 1)
    when 'sick' then true
    when 'reports' then true
    when 'tasks' then true
    when 'sales' then exists (select 1 from public.sale_details sd where sd.photos @> jsonb_build_array(jsonb_build_object('path', p_name)) and app.can_see_sale(sd.event_id))
    when 'docs' then exists (select 1 from public.documents d where d.path = p_name and app.can_see_doc(d))
    when 'chat' then exists (select 1 from public.messages m where m.image_path = p_name and app.in_channel(m.channel_id))
    when 'receipts' then exists (select 1 from public.ledger l where l.receipt_path = p_name and (app.can('see_finance') or l.created_by = auth.uid()))
    when 'payments' then exists (select 1 from public.payments p where p.proxy_photo = p_name
                                 and (app.can('see_payroll') or p.worker_id = auth.uid() or p.created_by = auth.uid()))
    else false end
$$;

create policy "farm members upload to their own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'farm' and app.is_member()
              and (storage.foldername(name))[1] in ('sick', 'sales', 'reports', 'tasks', 'docs', 'chat', 'receipts', 'payments')
              and (storage.foldername(name))[2] = auth.uid()::text);
create policy "farm files open to uploader or allowed readers" on storage.objects for select to authenticated
  using (bucket_id = 'farm' and (owner_id = auth.uid()::text or app.can_see_file(name)));
-- No update or delete policy: files cannot be changed or removed from the app.

-- ================================================================ live updates
do $$ declare t text; begin
  foreach t in array array['notifications','messages','message_receipts','message_reactions','livestock_events','sick_cases','daily_reports','health_schedules',
                           'milk_records','ledger','payments','tasks','inventory_items','inventory_issues','documents','profiles'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t); exception when undefined_object or duplicate_object then null; end;
  end loop;
end $$;

-- ================================================================ function access
revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
grant execute on function public.create_task, public.edit_task, public.submit_task_proof, public.verify_task, public.send_back_task, public.cancel_task,
  public.save_item, public.count_item, public.issue_item, public.return_item, public.add_document, public.edit_document, public.archive_document,
  public.create_channel, public.send_message, public.mark_delivered, public.mark_seen, public.react_to_message to authenticated;
