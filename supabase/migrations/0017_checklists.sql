-- Simple checklists the owner side makes (morning kraal check, milking hygiene, fence walk), filled in on a phone.
-- Each item is a yes/no, a number or a short text. A filled-in checklist keeps a copy of the items as they were,
-- so changing a checklist later never changes what someone already answered. A "no" on a yes/no item is a problem:
-- the owner side and managers are told at once.

create table public.checklists (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 80),
  about text not null default '',
  section_id text references public.sections (id),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);
create table public.checklist_runs (
  id uuid primary key default gen_random_uuid(),
  checklist_id uuid not null references public.checklists (id),
  run_date date not null check (run_date <= current_date + 1),
  items jsonb not null,            -- the items as they were when filled in
  answers jsonb not null,          -- { item id: true/false, a number or text }
  problems int not null default 0, -- how many yes/no items were answered "no"
  note text not null default '',
  status text not null default 'ok' check (status in ('ok', 'voided')),
  void_reason text, voided_by uuid references public.profiles (id), voided_at timestamptz,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index checklist_runs_by_list on public.checklist_runs (checklist_id, run_date desc);

alter table public.checklists enable row level security;
alter table public.checklist_runs enable row level security;
grant select on public.checklists, public.checklist_runs to authenticated;
grant select, insert, update, delete on public.checklists, public.checklist_runs to service_role;
create policy "members read checklists" on public.checklists for select to authenticated using (app.is_member());
create policy "members read checklist runs" on public.checklist_runs for select to authenticated using (app.is_member());

-- Items come in as [{ "label": "...", "kind": "yes" | "number" | "text", "required": true }]; ids are given here.
create function app.clean_check_items(p_items jsonb, p_old jsonb default '[]') returns jsonb
language plpgsql stable set search_path = '' as $$
declare it jsonb; out jsonb := '[]'; n int := 0; v_id text;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item to check.'; end if;
  if jsonb_array_length(p_items) > 40 then raise exception 'A checklist can have at most 40 items.'; end if;
  for it in select value from jsonb_array_elements(p_items) loop
    n := n + 1;
    if length(trim(coalesce(it ->> 'label', ''))) = 0 then raise exception 'Item % has no words.', n; end if;
    if length(it ->> 'label') > 120 then raise exception 'Item % is too long.', n; end if;
    if coalesce(it ->> 'kind', '') not in ('yes', 'number', 'text') then raise exception 'Item % has an unknown kind.', n; end if;
    -- keep the id of an item that already existed, so history lines up
    v_id := coalesce(nullif(it ->> 'id', ''), 'i' || substr(md5(random()::text || clock_timestamp()::text || n), 1, 8));
    if nullif(it ->> 'id', '') is not null and not exists (select 1 from jsonb_array_elements(p_old) o where o.value ->> 'id' = v_id) then
      raise exception 'Item % does not belong to this checklist.', n;
    end if;
    out := out || jsonb_build_array(jsonb_build_object('id', v_id, 'label', trim(it ->> 'label'), 'kind', it ->> 'kind', 'required', coalesce((it ->> 'required')::boolean, true)));
  end loop;
  return out;
end $$;

create function app.require_list_maker() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  if not (app.is_top(app.my_role()) or app.my_role() = 'manager') then
    raise exception 'Only the owner side and managers can make checklists.' using errcode = '42501';
  end if;
end $$;

create function public.save_checklist(p_title text, p_about text, p_items jsonb, p_section text default null, p_id uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.checklists; v_id uuid; v_items jsonb; ch jsonb;
begin
  perform app.require_list_maker();
  if p_section is not null and not exists (select 1 from public.sections where id = p_section) then raise exception 'Section not found.'; end if;
  if p_id is null then
    v_items := app.clean_check_items(p_items);
    insert into public.checklists (title, about, section_id, items, created_by)
    values (trim(p_title), coalesce(trim(p_about), ''), p_section, v_items, auth.uid()) returning id into v_id;
    perform app.audit('created', 'Checklist', v_id::text, format('Made the checklist "%s" (%s items).', trim(p_title), jsonb_array_length(v_items)));
    return v_id;
  end if;
  select * into o from public.checklists where id = p_id and status = 'active';
  if o.id is null then raise exception 'Checklist not found.'; end if;
  v_items := app.clean_check_items(p_items, o.items);
  ch := app.diff(to_jsonb(o), jsonb_build_object('title', trim(p_title), 'about', coalesce(trim(p_about), ''), 'section_id', p_section, 'items', v_items),
                 '{"title":"Name","about":"About","section_id":"Section","items":"Items"}');
  if jsonb_array_length(ch) = 0 then return p_id; end if;
  update public.checklists set title = trim(p_title), about = coalesce(trim(p_about), ''), section_id = p_section, items = v_items,
    edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Checklist', p_id::text, format('Changed the checklist "%s".', trim(p_title)));
  return p_id;
end $$;

create function public.archive_checklist(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.checklists; r text := app.require_reason(p_reason);
begin
  perform app.require_list_maker();
  select * into o from public.checklists where id = p_id and status = 'active';
  if o.id is null then raise exception 'Checklist not found.'; end if;
  update public.checklists set status = 'archived',
    edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'status', 'label', 'Status', 'from', 'in use', 'to', 'put away', 'reason', r)))
  where id = p_id;
  perform app.audit('archived', 'Checklist', p_id::text, format('Put away the checklist "%s". Reason: %s', o.title, r));
end $$;

create function public.fill_checklist(p_id uuid, p_date date, p_answers jsonb, p_note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.checklists; it jsonb; v jsonb; v_id uuid; v_problems int := 0; v_clean jsonb := '{}'; v_bad text[] := '{}';
begin
  perform app.require('add_records');
  select * into o from public.checklists where id = p_id and status = 'active';
  if o.id is null then raise exception 'This checklist is no longer in use.'; end if;
  if p_date > current_date then raise exception 'The date cannot be in the future.'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}')) <> 'object' then raise exception 'The answers are not readable. Fill it in again.'; end if;
  for it in select value from jsonb_array_elements(o.items) loop
    v := p_answers -> (it ->> 'id');
    if v is null or v = 'null'::jsonb or (jsonb_typeof(v) = 'string' and trim(v #>> '{}') = '') then
      if (it ->> 'required')::boolean then raise exception 'Answer "%".', it ->> 'label'; end if;
      continue;
    end if;
    case it ->> 'kind'
      when 'yes' then
        if jsonb_typeof(v) <> 'boolean' then raise exception 'Answer yes or no for "%".', it ->> 'label'; end if;
        if not (v #>> '{}')::boolean then v_problems := v_problems + 1; v_bad := v_bad || (it ->> 'label'); end if;
      when 'number' then
        if jsonb_typeof(v) <> 'number' then raise exception 'Write a number for "%".', it ->> 'label'; end if;
      else
        if jsonb_typeof(v) <> 'string' or length(v #>> '{}') > 500 then raise exception 'Write a short answer for "%".', it ->> 'label'; end if;
        v := to_jsonb(trim(v #>> '{}'));
    end case;
    v_clean := v_clean || jsonb_build_object(it ->> 'id', v);
  end loop;
  insert into public.checklist_runs (checklist_id, run_date, items, answers, problems, note, created_by)
  values (p_id, p_date, o.items, v_clean, v_problems, coalesce(trim(p_note), ''), auth.uid()) returning id into v_id;
  perform app.audit('created', 'Checklist', v_id::text, format('Filled in "%s" for %s%s.', o.title, p_date,
    case when v_problems > 0 then format(': %s problem%s', v_problems, case when v_problems = 1 then '' else 's' end) else '' end));
  if v_problems > 0 then
    perform app.notify(array(select id from public.profiles where status = 'active' and (app.is_top(role) or role = 'manager') and id <> auth.uid()),
      format('%s: %s', o.title, array_to_string(v_bad, ', ')), jsonb_build_object('view', 'checks', 'open', v_id));
  end if;
  return v_id;
end $$;

create function public.void_checklist_run(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.checklist_runs; r text := app.require_reason(p_reason);
begin
  perform app.require('void_records');
  select * into o from public.checklist_runs where id = p_id and status = 'ok';
  if o.id is null then raise exception 'Record not found or already cancelled.'; end if;
  update public.checklist_runs set status = 'voided', void_reason = r, voided_by = auth.uid(), voided_at = now() where id = p_id;
  perform app.audit('voided', 'Checklist', p_id::text, format('Cancelled a filled-in checklist from %s. Reason: %s', o.run_date, r));
end $$;

-- a checklist can be filled in with no signal and sent later
create or replace function app.offline_fns() returns text[] language sql immutable set search_path = '' as $$
  select array['add_money', 'save_milk', 'add_daily_report', 'add_livestock_event', 'add_sick_case', 'update_sick_case',
               'submit_task_proof', 'issue_item', 'return_item', 'mark_health_done', 'send_message', 'add_document',
               'create_task', 'record_payment', 'register_animal', 'move_animals', 'fill_checklist']
$$;

do $$ begin
  alter publication supabase_realtime add table public.checklists, public.checklist_runs;
exception when undefined_object or duplicate_object then null; end $$;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
revoke execute on function app.send_reminders(date) from authenticated;
grant execute on function public.save_checklist, public.archive_checklist, public.fill_checklist, public.void_checklist_run to authenticated;
