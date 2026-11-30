-- NOO Farm 0005: two fixes found while connecting the screens.
-- 1. A daily report's births now also add the newborn animals (as birth events), in the same step, so the count is right.
-- 2. A stock count is the total found, including what people have taken out. Missing = should have − counted.

create or replace function public.add_daily_report(p_section text, p_date date, p_births_m int, p_births_f int, p_treatments text, p_checks jsonb,
  p_pasture text, p_water boolean, p_comments text, p_photos text[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_sec public.sections; v_cat text; b record;
begin
  perform app.require('add_records');
  select * into v_sec from public.sections where id = p_section;
  if v_sec.id is null then raise exception 'Section not found.'; end if;
  if p_date > current_date then raise exception 'The date cannot be in the future.'; end if;
  perform app.check_paths('reports', p_photos);
  -- births go into the young group of the same sex, or the only young group
  for b in select * from (values ('m', greatest(coalesce(p_births_m, 0), 0)), ('f', greatest(coalesce(p_births_f, 0), 0))) as x(sex, n) where n > 0 loop
    select id into v_cat from public.categories where section_id = p_section and young order by (sex = b.sex) desc nulls last, (sex is null) desc, sort limit 1;
    if v_cat is null then raise exception '% has no group for young animals. Add the births as events instead.', v_sec.name; end if;
    insert into public.livestock_events (category_id, type, qty, event_date, note, created_by)
    values (v_cat, 'birth', b.n, p_date, 'From the daily report.', auth.uid());
  end loop;
  insert into public.daily_reports (section_id, report_date, total_at_report, births_m, births_f, treatments, checks, pasture, water, comments, photos, created_by)
  values (p_section, p_date, (select coalesce(sum(app.cat_count(id)), 0) from public.categories where section_id = p_section),
          greatest(coalesce(p_births_m, 0), 0), greatest(coalesce(p_births_f, 0), 0), coalesce(trim(p_treatments), ''), coalesce(p_checks, '{}'),
          coalesce(trim(p_pasture), ''), p_water, coalesce(trim(p_comments), ''),
          (select coalesce(jsonb_agg(jsonb_build_object('path', p, 'at', now(), 'by', auth.uid())), '[]') from unnest(p_photos) p), auth.uid())
  returning id into v_id;
  perform app.audit('created', 'Daily report', v_id::text, format('Daily report for %s, %s.', v_sec.name, p_date));
  perform app.notify(array(select id from public.profiles where status = 'active' and (app.is_top(role) or role = 'manager')),
    format('%s sent the %s daily report.', (select full_name from public.profiles where id = auth.uid()), v_sec.name), jsonb_build_object('view', 'livestock', 'sec', p_section, 'tab', 'reports'));
  return v_id;
end $$;

create or replace function public.count_item(p_id uuid, p_counted numeric, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.inventory_items; v_short numeric;
begin
  perform app.require('manage_inventory');
  select * into o from public.inventory_items where id = p_id;
  if o.id is null then raise exception 'Item not found.'; end if;
  if p_counted < 0 then raise exception 'The count cannot be below zero.'; end if;
  if p_counted < app.item_out(p_id) then raise exception '% % of % are with people, so the count cannot be lower than that.', app.item_out(p_id), o.unit, o.name; end if;
  update public.inventory_items set counted = p_counted, checked_at = now(), checked_by = auth.uid(),
    edits = case when o.counted = p_counted then edits
                 else edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'counted', 'label', 'Counted', 'from', o.counted, 'to', p_counted, 'note', coalesce(trim(p_note), '')))) end
  where id = p_id;
  v_short := o.expected - p_counted;
  perform app.audit('counted', 'Equipment', p_id::text, format('Counted %s %s: %s%s.', p_counted, o.unit, o.name,
    case when v_short > 0 then format(' (%s missing)', v_short) else '' end));
  if v_short > 0 then
    perform app.notify(app.top_people(), format('Stock count: %s %s %s missing.', v_short, o.unit, o.name), jsonb_build_object('view', 'equipment', 'open', p_id));
  end if;
end $$;

revoke execute on function public.add_daily_report, public.count_item from public, anon;
grant execute on function public.add_daily_report, public.count_item to authenticated;
