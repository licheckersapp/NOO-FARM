-- Voice notes and signatures.
-- Voice: a short recording on a sick animal, a daily report or a chat message, for people who find typing slow.
-- Signature: the person receiving money or equipment signs on the screen. It is extra proof kept with the record;
-- it does not replace the photo needed when someone confirms a payment for a worker without a smartphone.
-- Files go in their own folders ('voice', 'signatures') under the uploader's id, like every other file.

alter table public.sick_cases add column voice_path text;
alter table public.daily_reports add column voice_path text;
alter table public.messages add column voice_path text;
alter table public.payments add column signature_path text;
alter table public.inventory_issues add column signature_path text;

-- the storage bucket accepts short sound recordings too (phones record webm, ogg or mp4 sound)
update storage.buckets set allowed_mime_types = array(select distinct unnest(allowed_mime_types || array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac']))
where id = 'farm';

-- a chat message may now be only a voice note
alter table public.messages drop constraint not_empty;
alter table public.messages add constraint not_empty check (length(trim(body)) > 0 or image_path is not null or voice_path is not null);

drop function public.add_sick_case(text, int, text, text, text, text, public.sick_status, text[], uuid);
create function public.add_sick_case(p_category text, p_qty int, p_animal text, p_problem text, p_signs text, p_treatment text,
  p_status public.sick_status default 'treating', p_photos text[] default '{}', p_animal_id uuid default null, p_voice text default null) returns uuid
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
  insert into public.sick_cases (category_id, qty, animal, animal_id, problem, signs, treatment, status, photos, voice_path, created_by)
  values (c.id, p_qty, coalesce(trim(p_animal), ''), p_animal_id, trim(p_problem), coalesce(trim(p_signs), ''), trim(p_treatment), p_status,
          (select coalesce(jsonb_agg(jsonb_build_object('path', p, 'at', now(), 'by', auth.uid())), '[]') from unnest(p_photos) p), p_voice, auth.uid())
  returning id into v_id;
  perform app.audit('created', 'Sick animal', v_id::text, format('%s %s: %s.', p_qty, c.name, trim(p_problem)));
  perform app.notify(array(select id from public.profiles where status = 'active' and (app.is_top(role) or role = 'manager')),
    format('Sick animal reported: %s, %s.', coalesce(nullif(trim(p_animal), ''), c.name), trim(p_problem)), jsonb_build_object('view', 'livestock', 'sec', c.section_id, 'tab', 'sick'));
  return v_id;
end $$;


drop function public.add_daily_report(text, date, int, int, text, jsonb, text, boolean, text, text[]);
create function public.add_daily_report(p_section text, p_date date, p_births_m int, p_births_f int, p_treatments text, p_checks jsonb,
  p_pasture text, p_water boolean, p_comments text, p_photos text[] default '{}', p_voice text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_sec public.sections; v_cat text; b record;
begin
  perform app.require('add_records');
  select * into v_sec from public.sections where id = p_section;
  if v_sec.id is null then raise exception 'Section not found.'; end if;
  if p_date > current_date then raise exception 'The date cannot be in the future.'; end if;
  perform app.check_paths('reports', p_photos);
  perform app.check_paths('voice', array_remove(array[p_voice], null));
  -- births go into the young group of the same sex, or the only young group
  for b in select * from (values ('m', greatest(coalesce(p_births_m, 0), 0)), ('f', greatest(coalesce(p_births_f, 0), 0))) as x(sex, n) where n > 0 loop
    select id into v_cat from public.categories where section_id = p_section and young order by (sex = b.sex) desc nulls last, (sex is null) desc, sort limit 1;
    if v_cat is null then raise exception '% has no group for young animals. Add the births as events instead.', v_sec.name; end if;
    insert into public.livestock_events (category_id, type, qty, event_date, note, created_by)
    values (v_cat, 'birth', b.n, p_date, 'From the daily report.', auth.uid());
  end loop;
  insert into public.daily_reports (section_id, report_date, total_at_report, births_m, births_f, treatments, checks, pasture, water, comments, photos, voice_path, created_by)
  values (p_section, p_date, (select coalesce(sum(app.cat_count(id)), 0) from public.categories where section_id = p_section),
          greatest(coalesce(p_births_m, 0), 0), greatest(coalesce(p_births_f, 0), 0), coalesce(trim(p_treatments), ''), coalesce(p_checks, '{}'),
          coalesce(trim(p_pasture), ''), p_water, coalesce(trim(p_comments), ''),
          (select coalesce(jsonb_agg(jsonb_build_object('path', p, 'at', now(), 'by', auth.uid())), '[]') from unnest(p_photos) p), p_voice, auth.uid())
  returning id into v_id;
  perform app.audit('created', 'Daily report', v_id::text, format('Daily report for %s, %s.', v_sec.name, p_date));
  perform app.notify(array(select id from public.profiles where status = 'active' and (app.is_top(role) or role = 'manager')),
    format('%s sent the %s daily report.', (select full_name from public.profiles where id = auth.uid()), v_sec.name), jsonb_build_object('view', 'livestock', 'sec', p_section, 'tab', 'reports'));
  return v_id;
end $$;


drop function public.send_message(text, text, text, uuid);
create function public.send_message(p_channel text, p_body text, p_image text default null, p_reply_to uuid default null, p_voice text default null) returns uuid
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
  perform app.check_paths('voice', array_remove(array[p_voice], null));
  if p_reply_to is not null then
    select sender into v_reply_author from public.messages where id = p_reply_to and channel_id = p_channel;
    if v_reply_author is null then raise exception 'The message you replied to is not in this chat.'; end if;
  end if;
  v_people := app.channel_people(p_channel);
  -- @name mentions people in this chat; @all mentions everyone in it
  select coalesce(array_agg(distinct p.id), '{}') into v_mentions from public.profiles p
   where p.id = any (v_people) and p.id <> auth.uid()
     and (lower(coalesce(p_body, '')) ~ ('(^|[^a-z0-9_])@' || p.handle || '([^a-z0-9_]|$)') or lower(coalesce(p_body, '')) ~ '(^|[^a-z0-9_])@all([^a-z0-9_]|$)');
  insert into public.messages (channel_id, sender, body, image_path, voice_path, reply_to, mentions)
  values (p_channel, auth.uid(), coalesce(trim(p_body), ''), p_image, p_voice, p_reply_to, v_mentions) returning id into v_id;
  select full_name into v_name from public.profiles where id = auth.uid();
  v_snip := coalesce(nullif(left(trim(p_body), 60), ''), case when p_voice is not null then 'sent a voice note' else 'sent a photo' end);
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


drop function public.issue_item(uuid, uuid, numeric, text);
create function public.issue_item(p_id uuid, p_person uuid, p_qty numeric, p_note text, p_signature text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.inventory_items; v_id uuid; who text;
begin
  perform app.require('manage_inventory');
  select * into o from public.inventory_items where id = p_id;
  if o.id is null then raise exception 'Item not found.'; end if;
  if p_qty <= 0 or p_qty > o.counted - app.item_out(p_id) then raise exception 'Only % available.', o.counted - app.item_out(p_id); end if;
  select full_name into who from public.profiles where id = p_person and status = 'active';
  if who is null then raise exception 'Choose an active person.'; end if;
  perform app.check_paths('signatures', array_remove(array[p_signature], null));
  insert into public.inventory_issues (item_id, person, qty, note, signature_path, issued_by) values (p_id, p_person, p_qty, coalesce(trim(p_note), ''), p_signature, auth.uid()) returning id into v_id;
  perform app.audit('issued', 'Equipment', p_id::text, format('Gave %s %s %s to %s%s.', p_qty, o.unit, o.name, who, case when p_signature is not null then ', who signed for it' else '' end));
  return v_id;
end $$;


drop function public.confirm_payment(uuid, text[]);
create function public.confirm_payment(p_id uuid, p_proxy_photos text[] default '{}', p_signature text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.payments; w public.profiles; v_proxy boolean;
begin
  perform app.require_member();
  select * into o from public.payments where id = p_id and status in ('recorded', 'disputed');
  if o.id is null then raise exception 'This payment is not waiting for a confirmation.'; end if;
  select * into w from public.profiles where id = o.worker_id;
  v_proxy := auth.uid() <> o.worker_id;
  if v_proxy then
    -- confirming for someone else is only for workers without a smartphone, needs a photo, and not by the person who paid
    if w.has_smartphone then raise exception '% has a smartphone and must confirm personally.', w.full_name; end if;
    if not (app.can('verify_tasks') or app.can('pay_workers')) then raise exception 'You cannot confirm for someone else.' using errcode = '42501'; end if;
    if o.created_by = auth.uid() then raise exception 'The person who paid cannot also confirm it.'; end if;
    if cardinality(coalesce(p_proxy_photos, '{}')) = 0 then raise exception 'Add a photo of the payment message as proof.'; end if;
  end if;
  if cardinality(coalesce(p_proxy_photos, '{}')) > 10 then raise exception 'Add at most 10 proof photos.'; end if;
  perform app.check_paths('payments', p_proxy_photos);
  perform app.check_paths('signatures', array_remove(array[p_signature], null));
  update public.payments set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(), confirm_mode = case when v_proxy then 'proxy' else 'self' end,
    proxy_photos = coalesce(p_proxy_photos, '{}'), signature_path = p_signature where id = p_id;
  perform app.audit('confirmed', 'Payment', p_id::text, format('%s confirmed receiving UGX %s%s.', w.full_name, to_char(o.amount, 'FM999,999,999,999'),
    case when v_proxy then format(' (confirmed by %s with %s photo%s)', (select full_name from public.profiles where id = auth.uid()),
      cardinality(p_proxy_photos), case when cardinality(p_proxy_photos) = 1 then '' else 's' end) else '' end));
  perform app.notify(array[o.created_by], format('%s confirmed the payment of UGX %s.', w.full_name, to_char(o.amount, 'FM999,999,999,999')), jsonb_build_object('view', 'people', 'tab', 'pay', 'open', p_id));
end $$;

-- who may open a voice note or a signature: whoever may see the record it belongs to
create or replace function app.can_see_file(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member() and case split_part(p_name, '/', 1)
    when 'sick' then true
    when 'reports' then true
    when 'tasks' then true
    when 'animals' then true
    when 'sales' then exists (select 1 from public.sale_details sd where sd.photos @> jsonb_build_array(jsonb_build_object('path', p_name)) and app.can_see_sale(sd.event_id))
    when 'docs' then exists (select 1 from public.documents d where d.path = p_name and app.can_see_doc(d))
    when 'chat' then exists (select 1 from public.messages m where m.image_path = p_name and app.in_channel(m.channel_id))
    when 'receipts' then exists (select 1 from public.ledger l where p_name = any (l.receipt_paths) and (app.can('see_finance') or l.created_by = auth.uid()))
    when 'payments' then exists (select 1 from public.payments p where p_name = any (p.proxy_photos)
                                 and (app.can('see_payroll') or p.worker_id = auth.uid() or p.created_by = auth.uid()))
    when 'voice' then exists (select 1 from public.sick_cases where voice_path = p_name)
                   or exists (select 1 from public.daily_reports where voice_path = p_name)
                   or exists (select 1 from public.messages m where m.voice_path = p_name and app.in_channel(m.channel_id))
    when 'signatures' then exists (select 1 from public.inventory_issues where signature_path = p_name)
                        or exists (select 1 from public.payments p where p.signature_path = p_name
                                   and (app.can('see_payroll') or p.worker_id = auth.uid() or p.created_by = auth.uid()))
    else false end
$$;

drop policy "farm members upload to their own folder" on storage.objects;
create policy "farm members upload to their own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'farm' and app.is_member()
              and (storage.foldername(name))[1] in ('sick', 'sales', 'reports', 'tasks', 'docs', 'chat', 'receipts', 'payments', 'animals', 'voice', 'signatures')
              and (storage.foldername(name))[2] = auth.uid()::text);

revoke execute on all functions in schema public from public, anon;
grant execute on function public.add_sick_case, public.add_daily_report, public.send_message, public.issue_item, public.confirm_payment to authenticated;
