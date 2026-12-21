-- Where things happened, and a map of the farm.
-- A daily report, a sick animal or a job's proof photos can carry the phone's location at the moment they were
-- entered (only if the person allows it, and only that one reading: the app never follows anyone around).
-- The owner side can also pin the farm's own places (kraals, water points, paddocks, the store) on the map.

alter table public.sick_cases add column lat double precision, add column lng double precision, add column gps_acc real;
alter table public.daily_reports add column lat double precision, add column lng double precision, add column gps_acc real;
alter table public.task_proofs add column lat double precision, add column lng double precision, add column gps_acc real;

-- a location must be a real place on Earth, and its accuracy a sensible number of metres
create function app.check_gps(p_lat double precision, p_lng double precision, p_acc real) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if (p_lat is null) <> (p_lng is null) then raise exception 'The location is incomplete. Try again.'; end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lng not between -180 and 180 or coalesce(p_acc, 0) < 0 or coalesce(p_acc, 0) > 100000) then
    raise exception 'The location from this phone is not valid. Save without it, or try again outside.';
  end if;
end $$;

create table public.farm_places (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  kind text not null check (kind in ('kraal', 'water', 'paddock', 'store', 'house', 'gate', 'other')),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  note text not null default '',
  status text not null default 'ok' check (status in ('ok', 'removed')),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);
alter table public.farm_places enable row level security;
grant select on public.farm_places to authenticated;
grant select, insert, update, delete on public.farm_places to service_role;
create policy "members read places" on public.farm_places for select to authenticated using (app.is_member());

create function public.save_place(p_name text, p_kind text, p_lat double precision, p_lng double precision, p_note text default '', p_id uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.farm_places; v_id uuid; ch jsonb;
begin
  perform app.require_member();
  if not (app.is_top(app.my_role()) or app.my_role() = 'manager') then raise exception 'Only the owner side and managers can change the farm map.' using errcode = '42501'; end if;
  perform app.check_gps(p_lat, p_lng, 0);
  if p_lat is null then raise exception 'Choose the place on the map.'; end if;
  if p_id is null then
    insert into public.farm_places (name, kind, lat, lng, note, created_by)
    values (trim(p_name), p_kind, p_lat, p_lng, coalesce(trim(p_note), ''), auth.uid()) returning id into v_id;
    perform app.audit('created', 'Place', v_id::text, format('Put %s on the farm map.', trim(p_name)));
    return v_id;
  end if;
  select * into o from public.farm_places where id = p_id and status = 'ok';
  if o.id is null then raise exception 'Place not found.'; end if;
  ch := app.diff(to_jsonb(o), jsonb_build_object('name', trim(p_name), 'kind', p_kind, 'lat', p_lat, 'lng', p_lng, 'note', coalesce(trim(p_note), '')),
                 '{"name":"Name","kind":"Kind","lat":"Latitude","lng":"Longitude","note":"Note"}');
  if jsonb_array_length(ch) = 0 then return p_id; end if;
  update public.farm_places set name = trim(p_name), kind = p_kind, lat = p_lat, lng = p_lng, note = coalesce(trim(p_note), ''), edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Place', p_id::text, format('Edited %s on the farm map.', trim(p_name)));
  return p_id;
end $$;

create function public.remove_place(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.farm_places; r text := app.require_reason(p_reason);
begin
  perform app.require_member();
  if not (app.is_top(app.my_role()) or app.my_role() = 'manager') then raise exception 'Only the owner side and managers can change the farm map.' using errcode = '42501'; end if;
  select * into o from public.farm_places where id = p_id and status = 'ok';
  if o.id is null then raise exception 'Place not found.'; end if;
  update public.farm_places set status = 'removed',
    edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'status', 'label', 'Status', 'from', 'on the map', 'to', 'removed', 'reason', r)))
  where id = p_id;
  perform app.audit('removed', 'Place', p_id::text, format('Removed %s from the farm map. Reason: %s', o.name, r));
end $$;

drop function public.add_sick_case(text, int, text, text, text, text, public.sick_status, text[], uuid, text);
create function public.add_sick_case(p_category text, p_qty int, p_animal text, p_problem text, p_signs text, p_treatment text,
  p_status public.sick_status default 'treating', p_photos text[] default '{}', p_animal_id uuid default null, p_voice text default null,
  p_lat double precision default null, p_lng double precision default null, p_acc real default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.categories; v_id uuid; a public.animals;
begin
  perform app.require('add_records');
  if p_animal_id is not null then
    select * into a from public.animals where id = p_animal_id and status = 'on_farm';
    if a.id is null then raise exception 'That animal is not on the farm.'; end if;
    if exists (select 1 from public.sick_cases where animal_id = a.id and status <> 'recovered') then raise exception 'Animal % is already being treated. Update that record.', a.tag; end if;
    p_category := a.category_id; p_qty := 1; p_animal := a.tag || case when a.name <> '' then ' ' || a.name else '' end;
  end if;
  select * into c from public.categories where id = p_category;
  if c.id is null then raise exception 'Group not found.'; end if;
  if p_qty < 1 or p_qty > app.cat_count(c.id) - app.cat_sick(c.id) then
    raise exception 'Only % healthy in "%".', app.cat_count(c.id) - app.cat_sick(c.id), c.name;
  end if;
  perform app.check_paths('sick', p_photos);
  perform app.check_paths('voice', array_remove(array[p_voice], null));
  perform app.check_gps(p_lat, p_lng, p_acc);
  insert into public.sick_cases (category_id, qty, animal, animal_id, problem, signs, treatment, status, photos, voice_path, lat, lng, gps_acc, created_by)
  values (c.id, p_qty, coalesce(trim(p_animal), ''), p_animal_id, trim(p_problem), coalesce(trim(p_signs), ''), trim(p_treatment), p_status,
          (select coalesce(jsonb_agg(jsonb_build_object('path', p, 'at', now(), 'by', auth.uid())), '[]') from unnest(p_photos) p), p_voice, p_lat, p_lng, p_acc, auth.uid())
  returning id into v_id;
  perform app.audit('created', 'Sick animal', v_id::text, format('%s %s: %s.', p_qty, c.name, trim(p_problem)));
  perform app.notify(array(select id from public.profiles where status = 'active' and (app.is_top(role) or role = 'manager')),
    format('Sick animal reported: %s, %s.', coalesce(nullif(trim(p_animal), ''), c.name), trim(p_problem)), jsonb_build_object('view', 'livestock', 'sec', c.section_id, 'tab', 'sick'));
  return v_id;
end $$;



drop function public.add_daily_report(text, date, int, int, text, jsonb, text, boolean, text, text[], text);
create function public.add_daily_report(p_section text, p_date date, p_births_m int, p_births_f int, p_treatments text, p_checks jsonb,
  p_pasture text, p_water boolean, p_comments text, p_photos text[] default '{}', p_voice text default null,
  p_lat double precision default null, p_lng double precision default null, p_acc real default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_sec public.sections; v_cat text; b record;
begin
  perform app.require('add_records');
  select * into v_sec from public.sections where id = p_section;
  if v_sec.id is null then raise exception 'Section not found.'; end if;
  if p_date > current_date then raise exception 'The date cannot be in the future.'; end if;
  perform app.check_paths('reports', p_photos);
  perform app.check_paths('voice', array_remove(array[p_voice], null));
  perform app.check_gps(p_lat, p_lng, p_acc);
  -- births go into the young group of the same sex, or the only young group
  for b in select * from (values ('m', greatest(coalesce(p_births_m, 0), 0)), ('f', greatest(coalesce(p_births_f, 0), 0))) as x(sex, n) where n > 0 loop
    select id into v_cat from public.categories where section_id = p_section and young order by (sex = b.sex) desc nulls last, (sex is null) desc, sort limit 1;
    if v_cat is null then raise exception '% has no group for young animals. Add the births as events instead.', v_sec.name; end if;
    insert into public.livestock_events (category_id, type, qty, event_date, note, created_by)
    values (v_cat, 'birth', b.n, p_date, 'From the daily report.', auth.uid());
  end loop;
  insert into public.daily_reports (section_id, report_date, total_at_report, births_m, births_f, treatments, checks, pasture, water, comments, photos, voice_path, lat, lng, gps_acc, created_by)
  values (p_section, p_date, (select coalesce(sum(app.cat_count(id)), 0) from public.categories where section_id = p_section),
          greatest(coalesce(p_births_m, 0), 0), greatest(coalesce(p_births_f, 0), 0), coalesce(trim(p_treatments), ''), coalesce(p_checks, '{}'),
          coalesce(trim(p_pasture), ''), p_water, coalesce(trim(p_comments), ''),
          (select coalesce(jsonb_agg(jsonb_build_object('path', p, 'at', now(), 'by', auth.uid())), '[]') from unnest(p_photos) p), p_voice, p_lat, p_lng, p_acc, auth.uid())
  returning id into v_id;
  perform app.audit('created', 'Daily report', v_id::text, format('Daily report for %s, %s.', v_sec.name, p_date));
  perform app.notify(array(select id from public.profiles where status = 'active' and (app.is_top(role) or role = 'manager')),
    format('%s sent the %s daily report.', (select full_name from public.profiles where id = auth.uid()), v_sec.name), jsonb_build_object('view', 'livestock', 'sec', p_section, 'tab', 'reports'));
  return v_id;
end $$;



drop function public.submit_task_proof(uuid, text[], text[], text);
create function public.submit_task_proof(p_id uuid, p_paths text[], p_kinds text[], p_note text default '',
  p_lat double precision default null, p_lng double precision default null, p_acc real default null) returns void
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
  perform app.check_gps(p_lat, p_lng, p_acc);
  for i in 1 .. coalesce(cardinality(p_paths), 0) loop
    insert into public.task_proofs (task_id, kind, path, uploaded_by, on_behalf_of, lat, lng, gps_acc)
    values (p_id, coalesce(p_kinds[i], 'after'), p_paths[i], auth.uid(), case when v_behalf then o.assignee end, p_lat, p_lng, p_acc);
  end loop;
  update public.tasks set status = 'review', submitted_by = auth.uid(), submitted_at = now(), sent_back_note = null where id = p_id;
  perform app.audit('submitted', 'Task', p_id::text, format('Proof sent for "%s"%s.', o.title, case when v_behalf then ' on behalf of ' || a.full_name else '' end));
  perform app.notify(array(select id from public.profiles where status = 'active' and app.has_perm(id, 'verify_tasks') and id <> auth.uid()),
    format('Proof for "%s" is ready for you to check.', o.title), jsonb_build_object('view', 'tasks', 'open', p_id));
end $$;


do $$ begin
  alter publication supabase_realtime add table public.farm_places;
exception when undefined_object or duplicate_object then null; end $$;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
revoke execute on function app.send_reminders(date) from authenticated;
grant execute on function public.add_sick_case, public.add_daily_report, public.submit_task_proof, public.save_place, public.remove_place to authenticated;
