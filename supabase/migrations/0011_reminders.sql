-- Reminders, sent by the farm's database every morning, so they reach people even when nobody opened the app.
-- They arrive in the bell (and are marked for SMS for people without a smartphone, like every notice).
--   Health jobs (deworming, spraying, vaccines, medicine): the day before, on the day, the day after, then weekly while late.
--     They go to the people ticked on the job; if nobody is ticked, to the owner side.
--   Jobs: to the person on the day; when a day late, to them and to whoever gave the job; then weekly while late.
--   Equipment and medicine with an expiry date: to the owner side two weeks before, one week before, on the day and the day after.
-- Each reminder is sent at most once per thing per day, so running it twice changes nothing.

create table app.reminders_sent (
  kind text not null,
  ref uuid not null,
  day date not null,
  primary key (kind, ref, day)
);

-- The farm's own calendar day (Kampala), whatever the server's clock zone.
create function app.farm_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Africa/Kampala')::date
$$;

-- When to remind, counted in days after the date (negative = before): before, on the day, just after, then every week.
create function app.remind_on(p_late int, p_before int[]) returns boolean language sql immutable set search_path = '' as $$
  select p_late = any (p_before) or p_late in (0, 1) or (p_late > 1 and p_late % 7 = 0)
$$;

create function app.send_reminders(p_day date default null) returns int
language plpgsql security definer set search_path = '' as $$
declare d date := coalesce(p_day, app.farm_today()); n int := 0; r record; late int; who uuid[]; msg text;
begin
  -- only the morning schedule sends reminders: it runs with nobody signed in
  if auth.uid() is not null then raise exception 'Reminders are sent by the morning schedule only.' using errcode = '42501'; end if;
  -- health jobs
  for r in select s.*, sec.name as section from public.health_schedules s join public.sections sec on sec.id = s.section_id
           where s.active and s.next_due <= d + 1 loop
    late := d - r.next_due;
    continue when not app.remind_on(late, array[-1]);
    who := case when cardinality(r.notify) > 0 then r.notify else app.top_people() end;
    msg := format('%s: %s for %s%s.',
      case when late = -1 then 'Tomorrow' when late = 0 then 'Due today' else format('Late by %s day%s', late, case when late = 1 then '' else 's' end) end,
      r.name, r.section, case when r.product <> '' then format(' (%s)', r.product) else '' end);
    insert into app.reminders_sent values ('health', r.id, d) on conflict do nothing;
    if found then perform app.notify(who, msg, '{"view":"health"}'); n := n + 1; end if;
  end loop;

  -- jobs not finished
  for r in select * from public.tasks where status = 'todo' and due <= d loop
    late := d - r.due;
    continue when not app.remind_on(late, '{}');
    who := case when late = 0 then array[r.assignee] else array[r.assignee, r.created_by] end;
    msg := case when late = 0 then format('Job due today: %s.', r.title)
                else format('Job late by %s day%s: %s (%s).', late, case when late = 1 then '' else 's' end, r.title,
                            (select full_name from public.profiles where id = r.assignee)) end;
    insert into app.reminders_sent values ('task', r.id, d) on conflict do nothing;
    if found then perform app.notify(who, msg, jsonb_build_object('view', 'tasks', 'open', r.id)); n := n + 1; end if;
  end loop;

  -- things that expire
  for r in select * from public.inventory_items where expiry is not null and expiry between d - 1 and d + 14 loop
    late := d - r.expiry;
    continue when not late = any (array[-14, -7, 0, 1]);
    msg := case when late < 0 then format('%s expires in %s days (%s).', r.name, -late, to_char(r.expiry, 'FMDD Mon YYYY'))
                when late = 0 then format('%s expires today.', r.name)
                else format('%s has expired. Use none of it; replace it or record it as thrown away.', r.name) end;
    insert into app.reminders_sent values ('expiry', r.id, d) on conflict do nothing;
    if found then perform app.notify(app.top_people(), msg, jsonb_build_object('view', 'equipment', 'open', r.id)); n := n + 1; end if;
  end loop;
  return n;
end $$;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
revoke execute on function app.send_reminders(date) from authenticated;   -- only the morning schedule sends reminders

-- Every morning at 06:00 Kampala time (03:00 UTC). Where the scheduler is not installed (a test database), this step is skipped.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('noo-farm-reminders', '0 3 * * *', 'select app.send_reminders()');
  else
    raise notice 'pg_cron is not available here: reminders are not scheduled on this database.';
  end if;
end $$;
