-- NOO Farm 0003: livestock, sick animals, daily reports, health calendar, milk, prices, land, money, worker payments.
-- Same rules as 0001: reads through RLS, writes only through the checked functions at the bottom.

create type public.event_type as enum ('birth', 'purchase', 'sale', 'death', 'out');
create type public.sick_status as enum ('treating', 'recovering', 'recovered');
create type public.money_status as enum ('pending', 'approved', 'queried', 'voided');
create type public.payment_status as enum ('recorded', 'confirmed', 'disputed', 'matched', 'voided');

-- ================================================================ livestock
create table public.sections (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  name text not null,
  icon text not null default '🐾',
  sort smallint not null default 100,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.categories (
  id text primary key check (id ~ '^[a-z0-9-]{2,80}$'),
  section_id text not null references public.sections (id),
  name text not null,
  opening_count int not null default 0 check (opening_count >= 0),   -- the count on the day the app started; later changes come from events
  young boolean not null default false,
  sex text check (sex in ('m', 'f')),
  sort smallint not null default 100,
  edits jsonb not null default '[]',
  unique (section_id, name)
);

create table public.livestock_events (
  id uuid primary key default gen_random_uuid(),
  category_id text not null references public.categories (id),
  type public.event_type not null,
  qty int not null check (qty > 0),
  event_date date not null check (event_date <= current_date + 1),
  note text not null default '',
  visibility text not null default 'owner' check (visibility in ('owner', 'team')),  -- sales only: who may see price, buyer, photos
  ledger_id uuid,
  status text not null default 'ok' check (status in ('ok', 'voided')),
  void_reason text, voided_by uuid references public.profiles (id), voided_at timestamptz,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]',
  constraint death_has_cause check (type <> 'death' or length(trim(note)) > 0)
);
create index livestock_events_cat on public.livestock_events (category_id, event_date desc);

-- Private part of a sale. Kept apart so everyone can see the animal left, but only allowed people see the price.
create table public.sale_details (
  event_id uuid primary key references public.livestock_events (id),
  price bigint check (price is null or price >= 0),
  buyer text not null default '',
  photos jsonb not null default '[]',   -- [{path, at, by}] in the "farm" storage bucket
  edits jsonb not null default '[]'
);

create table public.sick_cases (
  id uuid primary key default gen_random_uuid(),
  category_id text not null references public.categories (id),
  qty int not null default 1 check (qty > 0),
  animal text not null default '',       -- name or ear tag
  problem text not null check (length(trim(problem)) > 0),   -- the disease
  signs text not null default '',
  treatment text not null check (length(trim(treatment)) > 0),
  since date not null default current_date,
  status public.sick_status not null default 'treating',
  photos jsonb not null default '[]',
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);

create table public.daily_reports (
  id uuid primary key default gen_random_uuid(),
  section_id text not null references public.sections (id),
  report_date date not null check (report_date <= current_date),
  total_at_report int not null,
  births_m int not null default 0 check (births_m >= 0),
  births_f int not null default 0 check (births_f >= 0),
  treatments text not null default '',
  checks jsonb not null default '{}',
  pasture text not null default '',
  water boolean,
  comments text not null default '',
  photos jsonb not null default '[]',
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);

-- Health calendar: dates and days, never a countdown.
create table public.health_schedules (
  id uuid primary key default gen_random_uuid(),
  section_id text not null references public.sections (id),
  kind text not null check (kind in ('deworm', 'spray', 'vaccine', 'medicine', 'other')),
  name text not null,
  product text not null default '',
  every_days int check (every_days is null or every_days > 0),   -- null: one time only
  next_due date not null,
  due_time time,
  notify uuid[] not null default '{}',
  active boolean not null default true,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);
create table public.health_done (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.health_schedules (id),
  done_on date not null,
  note text not null default '',
  done_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);

-- ================================================================ production
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  unit text not null,
  price bigint not null check (price >= 0),
  per_day numeric not null default 0 check (per_day >= 0),   -- usual amount per day, for the calculator
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);
create table public.price_history (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id),
  price bigint not null,
  changed_by uuid not null references public.profiles (id),
  changed_at timestamptz not null default now()
);

create table public.milk_records (
  id uuid primary key default gen_random_uuid(),
  record_date date not null check (record_date <= current_date),
  am numeric not null default 0 check (am >= 0),
  pm numeric not null default 0 check (pm >= 0),
  cows int check (cows is null or cows >= 0),
  note text not null default '',
  status text not null default 'ok' check (status in ('ok', 'voided')),
  void_reason text,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);
create unique index milk_one_per_day on public.milk_records (record_date) where status = 'ok';

create table public.land_plots (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  use text not null default '',
  acres numeric not null check (acres > 0),
  planted date,
  harvest date,
  state text not null default '',
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);

-- ================================================================ money
create table public.ledger (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('in', 'out')),
  category text not null,
  amount bigint not null check (amount > 0),
  entry_date date not null check (entry_date <= current_date),
  description text not null default '',
  tx_id text not null default '',
  receipt_path text,
  status public.money_status not null,
  review_note text not null default '',
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  void_reason text,
  event_id uuid references public.livestock_events (id),
  payment_id uuid,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);
create index ledger_date on public.ledger (entry_date desc);
alter table public.livestock_events add constraint livestock_events_ledger_fk foreign key (ledger_id) references public.ledger (id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references public.profiles (id),
  amount bigint not null check (amount > 0),
  paid_on date not null check (paid_on <= current_date),
  paid_time time,
  period text not null,
  method text not null check (method in ('Mobile money', 'Bank', 'Cash')),
  tx_id text not null default '',
  note text not null default '',
  status public.payment_status not null default 'recorded',
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz,
  confirm_mode text check (confirm_mode in ('self', 'proxy')),
  proxy_photo text,
  dispute_reason text,
  matched_by uuid references public.profiles (id),
  matched_at timestamptz,
  void_reason text,
  ledger_id uuid references public.ledger (id),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]',
  constraint tx_needed check (method = 'Cash' or length(trim(tx_id)) >= 4)
);
-- The same transaction ID can never pay twice.
create unique index payments_tx_unique on public.payments (upper(tx_id)) where status <> 'voided' and method <> 'Cash';
alter table public.ledger add constraint ledger_payment_fk foreign key (payment_id) references public.payments (id);

-- ================================================================ derived numbers
create function app.event_sign(t public.event_type) returns int language sql immutable set search_path = '' as $$
  select case when t in ('birth', 'purchase') then 1 else -1 end
$$;

-- Animals in a group now = starting count + births and purchases − sales, deaths and moves. Never typed.
create function app.cat_count(cat text) returns int language sql stable security definer set search_path = '' as $$
  select c.opening_count + coalesce((select sum(app.event_sign(e.type) * e.qty) from public.livestock_events e where e.category_id = c.id and e.status = 'ok'), 0)::int
  from public.categories c where c.id = cat
$$;
create function app.cat_sick(cat text) returns int language sql stable security definer set search_path = '' as $$
  select coalesce(sum(qty), 0)::int from public.sick_cases where category_id = cat and status <> 'recovered'
$$;

create view public.category_counts with (security_invoker = true) as
  select c.id as category_id, c.section_id, app.cat_count(c.id) as total, app.cat_sick(c.id) as sick,
         greatest(app.cat_count(c.id) - app.cat_sick(c.id), 0) as healthy
  from public.categories c;

create function app.can_see_sale(ev uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.livestock_events e where e.id = ev
    and (e.visibility = 'team' or e.created_by = auth.uid() or app.is_top(app.my_role())))
$$;

-- ================================================================ grants + RLS (read only for signed-in members)
do $$ declare t text; begin
  foreach t in array array['sections','categories','livestock_events','sale_details','sick_cases','daily_reports','health_schedules','health_done',
                           'products','price_history','milk_records','land_plots','ledger','payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update on public.%I to service_role', t);
  end loop;
end $$;
grant select on public.category_counts to authenticated;

create policy "members read" on public.sections         for select to authenticated using (app.is_member());
create policy "members read" on public.categories       for select to authenticated using (app.is_member());
create policy "members read" on public.livestock_events for select to authenticated using (app.is_member());
create policy "allowed read sale details" on public.sale_details for select to authenticated using (app.is_member() and app.can_see_sale(event_id));
create policy "members read" on public.sick_cases       for select to authenticated using (app.is_member());
create policy "members read" on public.daily_reports    for select to authenticated using (app.is_member());
create policy "members read" on public.health_schedules for select to authenticated using (app.is_member());
create policy "members read" on public.health_done      for select to authenticated using (app.is_member());
create policy "members read" on public.products         for select to authenticated using (app.is_member());
create policy "members read" on public.price_history    for select to authenticated using (app.is_member());
create policy "members read" on public.milk_records     for select to authenticated using (app.is_member());
create policy "members read" on public.land_plots       for select to authenticated using (app.is_member());
create policy "money readers" on public.ledger   for select to authenticated using (app.can('see_finance') or (app.is_member() and created_by = auth.uid()));
create policy "payroll readers" on public.payments for select to authenticated using (app.can('see_payroll') or (app.is_member() and (worker_id = auth.uid() or created_by = auth.uid())));

-- ================================================================ shared write helpers
create function app.require_reason(reason text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if length(trim(coalesce(reason, ''))) < 3 then raise exception 'Please write the reason.'; end if;
  return trim(reason);
end $$;

-- Add a money record. The owner side's records are approved at once; others wait for a check,
-- unless the farm set an approval limit and the amount is within it.
create function app.add_ledger(p_kind text, p_category text, p_amount bigint, p_date date, p_desc text, p_tx text,
  p_receipt text default null, p_event uuid default null, p_payment uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_ok boolean; v_limit bigint;
begin
  select approval_limit into v_limit from public.farm_settings;
  v_ok := app.can('approve_finance') or (v_limit is not null and p_amount <= v_limit);
  insert into public.ledger (kind, category, amount, entry_date, description, tx_id, receipt_path, status, reviewed_by, reviewed_at, event_id, payment_id, created_by)
  values (p_kind, p_category, p_amount, p_date, coalesce(trim(p_desc), ''), coalesce(trim(p_tx), ''), p_receipt,
          case when v_ok then 'approved' else 'pending' end::public.money_status,
          case when v_ok then auth.uid() end, case when v_ok then now() end, p_event, p_payment, auth.uid())
  returning id into v_id;
  perform app.audit('created', 'Money', v_id::text, format('Added UGX %s money %s for %s%s.', to_char(p_amount, 'FM999,999,999,999'), p_kind, p_category, case when v_ok then '' else ' (waiting for check)' end));
  if not v_ok then
    perform app.notify(app.top_people(), format('%s added UGX %s for %s. It waits for your check.',
      (select full_name from public.profiles where id = auth.uid()), to_char(p_amount, 'FM999,999,999,999'), p_category), jsonb_build_object('view', 'money', 'open', v_id));
  end if;
  return v_id;
end $$;

-- ================================================================ livestock functions
create function public.add_section(p_name text, p_icon text, p_groups jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id text := trim(both '-' from regexp_replace(lower(trim(p_name)), '[^a-z0-9]+', '-', 'g')); g jsonb; n int := 0;
begin
  perform app.require('add_records');
  if length(v_id) < 2 then raise exception 'Write a name for the section.'; end if;
  if exists (select 1 from public.sections where id = v_id) then raise exception 'That section already exists.'; end if;
  if jsonb_array_length(coalesce(p_groups, '[]')) = 0 then raise exception 'Add at least one group, for example "Does".'; end if;
  insert into public.sections (id, name, icon, sort, created_by) values (v_id, trim(p_name), coalesce(nullif(trim(p_icon), ''), '🐾'), (select coalesce(max(sort), 0) + 1 from public.sections), auth.uid());
  for g in select * from jsonb_array_elements(p_groups) loop
    n := n + 1;
    insert into public.categories (id, section_id, name, opening_count, young, sort)
    values (v_id || '-' || trim(both '-' from regexp_replace(lower(trim(g ->> 'name')), '[^a-z0-9]+', '-', 'g')), v_id, trim(g ->> 'name'),
            greatest(coalesce((g ->> 'count')::int, 0), 0), coalesce((g ->> 'young')::boolean, false), n);
  end loop;
  perform app.audit('created', 'Livestock', v_id, format('Added the section %s with %s groups.', trim(p_name), n));
  return v_id;
end $$;

-- Fix a group's starting count (for example after the first real head count). Owner side only, with a reason.
create function public.set_opening_count(p_category text, p_count int, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.categories; r text := app.require_reason(p_reason);
begin
  if not app.is_top(app.my_role()) then raise exception 'Only the owner side can change a starting count.' using errcode = '42501'; end if;
  select * into c from public.categories where id = p_category;
  if c.id is null then raise exception 'Group not found.'; end if;
  if p_count < 0 then raise exception 'The count cannot be below zero.'; end if;
  if c.opening_count = p_count then return; end if;
  update public.categories set opening_count = p_count,
    edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'opening_count', 'label', 'Starting count', 'from', c.opening_count, 'to', p_count, 'reason', r)))
  where id = p_category;
  perform app.audit('changed', 'Livestock', p_category, format('Starting count of %s: %s → %s. Reason: %s', c.name, c.opening_count, p_count, r));
end $$;

create function public.add_livestock_event(p_category text, p_type public.event_type, p_qty int, p_date date, p_note text,
  p_price bigint default null, p_tx text default '', p_buyer text default '', p_visibility text default 'owner', p_photos jsonb default '[]') returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.categories; v_id uuid; v_ledger uuid; v_vis text; v_sec public.sections; v_inc text;
begin
  perform app.require('add_records');
  select * into c from public.categories where id = p_category;
  if c.id is null then raise exception 'Group not found.'; end if;
  select * into v_sec from public.sections where id = c.section_id;
  if p_qty is null or p_qty < 1 then raise exception 'How many must be at least 1.'; end if;
  if p_type = 'death' and length(trim(coalesce(p_note, ''))) = 0 then raise exception 'Please write the cause of death.'; end if;
  if app.event_sign(p_type) < 0 and p_qty > app.cat_count(c.id) then
    raise exception 'There are only % in "%".', app.cat_count(c.id), c.name;
  end if;
  v_vis := case when p_type = 'sale' and app.is_top(app.my_role()) and p_visibility = 'team' then 'team' else 'owner' end;
  insert into public.livestock_events (category_id, type, qty, event_date, note, visibility, created_by)
  values (c.id, p_type, p_qty, p_date, coalesce(trim(p_note), ''), v_vis, auth.uid()) returning id into v_id;
  if p_type = 'sale' then
    insert into public.sale_details (event_id, price, buyer, photos)
    values (v_id, case when app.can('add_finance') then p_price end, coalesce(trim(p_buyer), ''), coalesce(p_photos, '[]'));
  end if;
  if coalesce(p_price, 0) > 0 and p_type in ('sale', 'purchase') and app.can('add_finance') then
    v_inc := case lower(v_sec.id) when 'cattle' then 'Cattle sales' when 'goats' then 'Goat sales' when 'sheep' then 'Sheep sales'
                                  when 'hens' then 'Hens & eggs' when 'turkeys' then 'Turkey sales' else 'Other income' end;
    v_ledger := app.add_ledger(case when p_type = 'sale' then 'in' else 'out' end, case when p_type = 'sale' then v_inc else 'Livestock purchase' end,
                               p_price, p_date, format('%s %s %s', initcap(p_type::text), p_qty, lower(c.name)), p_tx, null, v_id);
    update public.livestock_events set ledger_id = v_ledger where id = v_id;
  end if;
  perform app.audit('created', 'Livestock', v_id::text, format('%s: %s %s (%s).', initcap(p_type::text), p_qty, c.name, v_sec.name));
  if v_vis = 'team' then
    perform app.notify(array(select id from public.profiles where status = 'active'), format('A sale was shared: %s %s sold.', p_qty, c.name),
                       jsonb_build_object('view', 'livestock', 'sec', c.section_id, 'tab', 'sold'));
  end if;
  return v_id;
end $$;

create function public.edit_livestock_event(p_id uuid, p_category text, p_type public.event_type, p_qty int, p_date date, p_note text,
  p_buyer text default null, p_visibility text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.livestock_events; sd public.sale_details; n jsonb; ch jsonb; v_new_total int;
begin
  perform app.require('edit_records');
  select * into o from public.livestock_events where id = p_id and status = 'ok';
  if o.id is null then raise exception 'Record not found or cancelled.'; end if;
  if o.ledger_id is not null and (p_type <> o.type or p_qty <> o.qty) then
    raise exception 'This record is linked to money. Cancel it and record it again instead.';
  end if;
  if (select section_id from public.categories where id = p_category) <> (select section_id from public.categories where id = o.category_id) then
    raise exception 'Choose a group in the same section.';
  end if;
  -- the new count of every group touched must stay at zero or above
  v_new_total := app.cat_count(p_category) + app.event_sign(p_type) * p_qty - case when p_category = o.category_id then app.event_sign(o.type) * o.qty else 0 end;
  if v_new_total < 0 or (p_category <> o.category_id and app.cat_count(o.category_id) - app.event_sign(o.type) * o.qty < 0) then
    raise exception 'That would make a count go below zero.';
  end if;
  n := jsonb_build_object('category_id', p_category, 'type', p_type, 'qty', p_qty, 'event_date', p_date, 'note', coalesce(trim(p_note), ''),
                          'visibility', case when o.type = 'sale' and app.is_top(app.my_role()) and p_visibility in ('owner', 'team') then p_visibility else o.visibility end);
  ch := app.diff(to_jsonb(o), n, '{"category_id":"Group","type":"What happened","qty":"How many","event_date":"Date","note":"Note","visibility":"Who can see it"}');
  if jsonb_array_length(ch) > 0 then
    update public.livestock_events set category_id = p_category, type = p_type, qty = p_qty, event_date = p_date, note = n ->> 'note',
      visibility = n ->> 'visibility', edits = edits || app.edit_entry(ch) where id = p_id;
  end if;
  if o.type = 'sale' and p_buyer is not null and app.can_see_sale(p_id) then
    select * into sd from public.sale_details where event_id = p_id;
    if sd.buyer is distinct from trim(p_buyer) then
      update public.sale_details set buyer = trim(p_buyer),
        edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'buyer', 'label', 'Buyer', 'from', sd.buyer, 'to', trim(p_buyer))))
      where event_id = p_id;
      ch := ch || '[{"field":"buyer"}]';
    end if;
  end if;
  if jsonb_array_length(ch) > 0 then perform app.audit('edited', 'Livestock', p_id::text, format('Edited a %s record.', o.type)); end if;
  if o.visibility = 'owner' and n ->> 'visibility' = 'team' then
    perform app.notify(array(select id from public.profiles where status = 'active'), format('A sale was shared: %s animals sold.', p_qty),
                       jsonb_build_object('view', 'livestock', 'tab', 'sold'));
  end if;
end $$;

create function public.add_sale_photos(p_event uuid, p_paths text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('edit_records');
  if not app.can_see_sale(p_event) then raise exception 'You cannot change this sale.' using errcode = '42501'; end if;
  update public.sale_details set photos = photos || (select coalesce(jsonb_agg(jsonb_build_object('path', p, 'at', now(), 'by', auth.uid())), '[]') from unnest(p_paths) p)
  where event_id = p_event;
  perform app.audit('edited', 'Livestock', p_event::text, format('Added %s photo(s) to a sale.', cardinality(p_paths)));
end $$;

create function public.void_livestock_event(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.livestock_events; r text := app.require_reason(p_reason);
begin
  perform app.require('void_records');
  select * into o from public.livestock_events where id = p_id and status = 'ok';
  if o.id is null then raise exception 'Record not found or already cancelled.'; end if;
  if app.event_sign(o.type) > 0 and app.cat_count(o.category_id) - o.qty < 0 then raise exception 'Cancelling this would make the count go below zero.'; end if;
  update public.livestock_events set status = 'voided', void_reason = r, voided_by = auth.uid(), voided_at = now() where id = p_id;
  if o.ledger_id is not null then
    update public.ledger set status = 'voided', void_reason = 'Livestock record cancelled: ' || r where id = o.ledger_id;
  end if;
  perform app.audit('voided', 'Livestock', p_id::text, format('Cancelled a %s of %s. Reason: %s', o.type, o.qty, r));
end $$;

create function public.add_sick_case(p_category text, p_qty int, p_animal text, p_problem text, p_signs text, p_treatment text,
  p_status public.sick_status default 'treating', p_photos text[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.categories; v_id uuid;
begin
  perform app.require('add_records');
  select * into c from public.categories where id = p_category;
  if c.id is null then raise exception 'Group not found.'; end if;
  if p_qty < 1 or p_qty > app.cat_count(c.id) - app.cat_sick(c.id) then
    raise exception 'Only % healthy in "%".', app.cat_count(c.id) - app.cat_sick(c.id), c.name;
  end if;
  insert into public.sick_cases (category_id, qty, animal, problem, signs, treatment, status, photos, created_by)
  values (c.id, p_qty, coalesce(trim(p_animal), ''), trim(p_problem), coalesce(trim(p_signs), ''), trim(p_treatment), p_status,
          (select coalesce(jsonb_agg(jsonb_build_object('path', p, 'at', now(), 'by', auth.uid())), '[]') from unnest(p_photos) p), auth.uid())
  returning id into v_id;
  perform app.audit('created', 'Sick animal', v_id::text, format('%s %s: %s.', p_qty, c.name, trim(p_problem)));
  perform app.notify(array(select id from public.profiles where status = 'active' and (app.is_top(role) or role = 'manager')),
    format('Sick animal reported: %s, %s.', c.name, trim(p_problem)), jsonb_build_object('view', 'livestock', 'sec', c.section_id, 'tab', 'sick'));
  return v_id;
end $$;

create function public.update_sick_case(p_id uuid, p_animal text, p_problem text, p_signs text, p_treatment text,
  p_status public.sick_status, p_new_photos text[] default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.sick_cases; n jsonb; ch jsonb;
begin
  perform app.require('edit_records');
  select * into o from public.sick_cases where id = p_id;
  if o.id is null then raise exception 'Record not found.'; end if;
  n := jsonb_build_object('animal', coalesce(trim(p_animal), ''), 'problem', trim(p_problem), 'signs', coalesce(trim(p_signs), ''), 'treatment', trim(p_treatment), 'status', p_status);
  ch := app.diff(to_jsonb(o), n, '{"animal":"Name or tag","problem":"What is wrong","signs":"Signs","treatment":"Treatment","status":"Status"}');
  update public.sick_cases set animal = n ->> 'animal', problem = n ->> 'problem', signs = n ->> 'signs', treatment = n ->> 'treatment', status = p_status,
    photos = photos || (select coalesce(jsonb_agg(jsonb_build_object('path', p, 'at', now(), 'by', auth.uid())), '[]') from unnest(p_new_photos) p),
    edits = case when jsonb_array_length(ch) > 0 then edits || app.edit_entry(ch) else edits end
  where id = p_id;
  if jsonb_array_length(ch) > 0 or cardinality(p_new_photos) > 0 then
    perform app.audit('edited', 'Sick animal', p_id::text, format('Updated %s%s.', o.problem, case when cardinality(p_new_photos) > 0 then format(' and added %s photo(s)', cardinality(p_new_photos)) else '' end));
  end if;
end $$;

create function public.add_daily_report(p_section text, p_date date, p_births_m int, p_births_f int, p_treatments text, p_checks jsonb,
  p_pasture text, p_water boolean, p_comments text, p_photos text[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require('add_records');
  if not exists (select 1 from public.sections where id = p_section) then raise exception 'Section not found.'; end if;
  insert into public.daily_reports (section_id, report_date, total_at_report, births_m, births_f, treatments, checks, pasture, water, comments, photos, created_by)
  values (p_section, p_date, (select coalesce(sum(app.cat_count(id)), 0) from public.categories where section_id = p_section),
          greatest(coalesce(p_births_m, 0), 0), greatest(coalesce(p_births_f, 0), 0), coalesce(trim(p_treatments), ''), coalesce(p_checks, '{}'),
          coalesce(trim(p_pasture), ''), p_water, coalesce(trim(p_comments), ''),
          (select coalesce(jsonb_agg(jsonb_build_object('path', p, 'at', now(), 'by', auth.uid())), '[]') from unnest(p_photos) p), auth.uid())
  returning id into v_id;
  perform app.audit('created', 'Daily report', v_id::text, format('Daily report for %s, %s.', p_section, p_date));
  return v_id;
end $$;

create function public.edit_daily_report(p_id uuid, p_treatments text, p_checks jsonb, p_pasture text, p_water boolean, p_comments text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.daily_reports; n jsonb; ch jsonb;
begin
  perform app.require('edit_records');
  select * into o from public.daily_reports where id = p_id;
  if o.id is null then raise exception 'Report not found.'; end if;
  n := jsonb_build_object('treatments', coalesce(trim(p_treatments), ''), 'checks', coalesce(p_checks, '{}'), 'pasture', coalesce(trim(p_pasture), ''), 'water', p_water, 'comments', coalesce(trim(p_comments), ''));
  ch := app.diff(to_jsonb(o), n, '{"treatments":"Treatments","checks":"Checklist","pasture":"Pasture","water":"Water","comments":"Comments"}');
  if jsonb_array_length(ch) = 0 then return; end if;
  update public.daily_reports set treatments = n ->> 'treatments', checks = n -> 'checks', pasture = n ->> 'pasture', water = p_water,
    comments = n ->> 'comments', edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Daily report', p_id::text, format('Edited the daily report of %s.', o.report_date));
end $$;

-- ================================================================ health calendar
create function public.save_health_schedule(p_id uuid, p_section text, p_kind text, p_name text, p_product text, p_every_days int,
  p_next_due date, p_due_time time, p_notify uuid[], p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.health_schedules; n jsonb; ch jsonb; v_id uuid := p_id;
begin
  if p_id is null then
    perform app.require('add_records');
    insert into public.health_schedules (section_id, kind, name, product, every_days, next_due, due_time, notify, created_by)
    values (p_section, p_kind, trim(p_name), coalesce(trim(p_product), ''), p_every_days, p_next_due, p_due_time, coalesce(p_notify, '{}'), auth.uid())
    returning id into v_id;
    perform app.audit('created', 'Health', v_id::text, format('Planned "%s" for %s.', trim(p_name), p_next_due));
    return v_id;
  end if;
  perform app.require('edit_records');
  select * into o from public.health_schedules where id = p_id;
  if o.id is null then raise exception 'Plan not found.'; end if;
  n := jsonb_build_object('section_id', p_section, 'kind', p_kind, 'name', trim(p_name), 'product', coalesce(trim(p_product), ''), 'every_days', p_every_days,
                          'next_due', p_next_due, 'due_time', p_due_time, 'notify', to_jsonb(coalesce(p_notify, '{}')), 'active', p_active);
  ch := app.diff(to_jsonb(o), n, '{"section_id":"Section","kind":"Type","name":"Name","product":"Medicine","every_days":"Every (days)","next_due":"Next date","due_time":"Time","notify":"Who is reminded","active":"Active"}');
  if jsonb_array_length(ch) = 0 then return p_id; end if;
  update public.health_schedules set section_id = p_section, kind = p_kind, name = trim(p_name), product = n ->> 'product', every_days = p_every_days,
    next_due = p_next_due, due_time = p_due_time, notify = coalesce(p_notify, '{}'), active = p_active, edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Health', p_id::text, format('Edited the plan "%s".', o.name));
  return p_id;
end $$;

-- Mark a planned treatment as done. Repeating plans move to the next date counted from the day it was done.
create function public.mark_health_done(p_id uuid, p_done_on date, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.health_schedules;
begin
  perform app.require('add_records');
  select * into o from public.health_schedules where id = p_id and active;
  if o.id is null then raise exception 'Plan not found or stopped.'; end if;
  if p_done_on > current_date then raise exception 'The date cannot be in the future.'; end if;
  insert into public.health_done (schedule_id, done_on, note, done_by) values (p_id, p_done_on, coalesce(trim(p_note), ''), auth.uid());
  update public.health_schedules set next_due = case when every_days is null then next_due else p_done_on + every_days end,
    active = every_days is not null where id = p_id;
  perform app.audit('done', 'Health', p_id::text, format('Done: %s on %s.', o.name, p_done_on));
end $$;

-- ================================================================ production
create function public.save_product(p_id uuid, p_name text, p_unit text, p_price bigint, p_per_day numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.products; v_id uuid := p_id;
begin
  perform app.require('set_prices');
  if p_price < 0 or p_per_day < 0 then raise exception 'Numbers cannot be below zero.'; end if;
  if p_id is null then
    insert into public.products (name, unit, price, per_day) values (trim(p_name), trim(p_unit), p_price, p_per_day) returning id into v_id;
    insert into public.price_history (product_id, price, changed_by) values (v_id, p_price, auth.uid());
    perform app.audit('created', 'Price', v_id::text, format('Added %s at UGX %s per %s.', trim(p_name), p_price, trim(p_unit)));
    return v_id;
  end if;
  select * into o from public.products where id = p_id;
  update public.products set name = trim(p_name), unit = trim(p_unit), price = p_price, per_day = p_per_day,
    edits = edits || app.edit_entry(app.diff(to_jsonb(o), jsonb_build_object('name', trim(p_name), 'unit', trim(p_unit), 'price', p_price, 'per_day', p_per_day),
                                             '{"name":"Name","unit":"Unit","price":"Price","per_day":"Usual per day"}'))
  where id = p_id;
  if o.price <> p_price then
    insert into public.price_history (product_id, price, changed_by) values (p_id, p_price, auth.uid());
    perform app.audit('changed', 'Price', p_id::text, format('%s price changed from UGX %s to UGX %s.', o.name, o.price, p_price));
  end if;
  return p_id;
end $$;

create function public.save_milk(p_id uuid, p_date date, p_am numeric, p_pm numeric, p_cows int, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.milk_records; ch jsonb; v_id uuid := p_id;
begin
  if p_am < 0 or p_pm < 0 then raise exception 'Litres cannot be below zero.'; end if;
  if p_id is null then
    perform app.require('add_records');
    if exists (select 1 from public.milk_records where record_date = p_date and status = 'ok') then
      raise exception 'Milk for % is already recorded. Edit that record instead.', p_date;
    end if;
    insert into public.milk_records (record_date, am, pm, cows, note, created_by) values (p_date, p_am, p_pm, p_cows, coalesce(trim(p_note), ''), auth.uid()) returning id into v_id;
    perform app.audit('created', 'Milk', v_id::text, format('Milk for %s: %s litres.', p_date, p_am + p_pm));
    return v_id;
  end if;
  perform app.require('edit_records');
  select * into o from public.milk_records where id = p_id and status = 'ok';
  if o.id is null then raise exception 'Record not found.'; end if;
  ch := app.diff(to_jsonb(o), jsonb_build_object('record_date', p_date, 'am', p_am, 'pm', p_pm, 'cows', p_cows, 'note', coalesce(trim(p_note), '')),
                 '{"record_date":"Date","am":"Morning litres","pm":"Evening litres","cows":"Cows milked","note":"Note"}');
  if jsonb_array_length(ch) = 0 then return p_id; end if;
  update public.milk_records set record_date = p_date, am = p_am, pm = p_pm, cows = p_cows, note = coalesce(trim(p_note), ''), edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Milk', p_id::text, format('Edited milk for %s.', o.record_date));
  return p_id;
end $$;

create function public.void_milk(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r text := app.require_reason(p_reason);
begin
  perform app.require('void_records');
  update public.milk_records set status = 'voided', void_reason = r where id = p_id and status = 'ok';
  if not found then raise exception 'Record not found.'; end if;
  perform app.audit('voided', 'Milk', p_id::text, 'Cancelled a milk record. Reason: ' || r);
end $$;

create function public.save_plot(p_id uuid, p_name text, p_use text, p_acres numeric, p_planted date, p_harvest date, p_state text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.land_plots; ch jsonb; v_id uuid := p_id;
begin
  if p_id is null then
    perform app.require('add_records');
    insert into public.land_plots (name, use, acres, planted, harvest, state, created_by)
    values (trim(p_name), coalesce(trim(p_use), ''), p_acres, p_planted, p_harvest, coalesce(trim(p_state), ''), auth.uid()) returning id into v_id;
    perform app.audit('created', 'Land', v_id::text, format('Added %s (%s acres).', trim(p_name), p_acres));
    return v_id;
  end if;
  perform app.require('edit_records');
  select * into o from public.land_plots where id = p_id;
  ch := app.diff(to_jsonb(o), jsonb_build_object('name', trim(p_name), 'use', coalesce(trim(p_use), ''), 'acres', p_acres, 'planted', p_planted, 'harvest', p_harvest, 'state', coalesce(trim(p_state), '')),
                 '{"name":"Name","use":"Crop or use","acres":"Acres","planted":"Planted","harvest":"Harvest","state":"Status"}');
  if jsonb_array_length(ch) = 0 then return p_id; end if;
  update public.land_plots set name = trim(p_name), use = coalesce(trim(p_use), ''), acres = p_acres, planted = p_planted, harvest = p_harvest,
    state = coalesce(trim(p_state), ''), edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Land', p_id::text, format('Edited %s.', o.name));
  return p_id;
end $$;

-- ================================================================ money functions
create function public.add_money(p_kind text, p_category text, p_amount bigint, p_date date, p_desc text, p_tx text, p_receipt text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('add_finance');
  if p_kind not in ('in', 'out') then raise exception 'Choose money in or money out.'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'The amount must be more than zero.'; end if;
  if p_date > current_date then raise exception 'The date cannot be in the future.'; end if;
  return app.add_ledger(p_kind, trim(p_category), p_amount, p_date, p_desc, p_tx, p_receipt);
end $$;

-- Editing an approved record by someone who cannot approve sends it back for a check. A queried record goes back to waiting.
create function public.edit_money(p_id uuid, p_category text, p_amount bigint, p_date date, p_desc text, p_tx text, p_receipt text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.ledger; ch jsonb; v_status public.money_status;
begin
  select * into o from public.ledger where id = p_id;
  if o.id is null or o.status = 'voided' then raise exception 'Record not found or cancelled.'; end if;
  if o.created_by <> auth.uid() then perform app.require('approve_finance'); else perform app.require('add_finance'); end if;
  if o.event_id is not null or o.payment_id is not null then raise exception 'This record comes from a sale or a payment. Change it there.'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'The amount must be more than zero.'; end if;
  ch := app.diff(to_jsonb(o), jsonb_build_object('category', trim(p_category), 'amount', p_amount, 'entry_date', p_date, 'description', coalesce(trim(p_desc), ''),
                                                 'tx_id', coalesce(trim(p_tx), ''), 'receipt_path', coalesce(p_receipt, o.receipt_path)),
                 '{"category":"Category","amount":"Amount","entry_date":"Date","description":"Details","tx_id":"Transaction ID","receipt_path":"Receipt"}');
  if jsonb_array_length(ch) = 0 then return; end if;
  v_status := case when app.can('approve_finance') then o.status when o.status in ('approved', 'queried') then 'pending' else o.status end;
  update public.ledger set category = trim(p_category), amount = p_amount, entry_date = p_date, description = coalesce(trim(p_desc), ''), tx_id = coalesce(trim(p_tx), ''),
    receipt_path = coalesce(p_receipt, receipt_path), status = v_status, edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Money', p_id::text, format('Edited "%s"%s.', coalesce(nullif(o.description, ''), o.category), case when v_status = 'pending' and o.status <> 'pending' then ' (sent back for a check)' else '' end));
  if v_status = 'pending' and o.status <> 'pending' then
    perform app.notify(app.top_people(), format('A money record was changed and waits for your check: %s.', o.category), jsonb_build_object('view', 'money', 'open', p_id));
  end if;
end $$;

-- The second pair of eyes: approve, or query with a comment. Nobody checks their own record.
create function public.review_money(p_id uuid, p_approve boolean, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.ledger;
begin
  perform app.require('approve_finance');
  select * into o from public.ledger where id = p_id;
  if o.id is null or o.status not in ('pending', 'queried') then raise exception 'This record is not waiting for a check.'; end if;
  if o.created_by = auth.uid() then raise exception 'Someone else must check your own record.'; end if;
  if not p_approve and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Write what does not make sense, so it can be fixed.'; end if;
  update public.ledger set status = case when p_approve then 'approved' else 'queried' end::public.money_status, review_note = coalesce(trim(p_note), ''),
    reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
  perform app.audit(case when p_approve then 'approved' else 'queried' end, 'Money', p_id::text,
    format('%s UGX %s for %s.%s', case when p_approve then 'Approved' else 'Queried' end, to_char(o.amount, 'FM999,999,999,999'), o.category,
           case when p_approve then '' else ' Comment: ' || trim(p_note) end));
  perform app.notify(array[o.created_by], case when p_approve then format('Your record for %s was approved.', o.category)
                                               else format('Your record for %s was queried: %s', o.category, trim(p_note)) end, jsonb_build_object('view', 'money', 'open', p_id));
end $$;

create function public.void_money(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.ledger; r text := app.require_reason(p_reason);
begin
  perform app.require('void_records');
  select * into o from public.ledger where id = p_id and status <> 'voided';
  if o.id is null then raise exception 'Record not found or already cancelled.'; end if;
  if o.event_id is not null or o.payment_id is not null then raise exception 'Cancel the sale or payment this came from instead.'; end if;
  update public.ledger set status = 'voided', void_reason = r where id = p_id;
  perform app.audit('voided', 'Money', p_id::text, format('Cancelled UGX %s for %s. Reason: %s', to_char(o.amount, 'FM999,999,999,999'), o.category, r));
end $$;

-- ================================================================ worker payments
-- recorded (with transaction ID) → confirmed by the worker, or by someone else with a photo if they have no smartphone → matched to the statement.
create function public.record_payment(p_worker uuid, p_amount bigint, p_paid_on date, p_paid_time time, p_period text, p_method text, p_tx text, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; w public.profiles; v_ledger uuid;
begin
  perform app.require('pay_workers');
  select * into w from public.profiles where id = p_worker and status = 'active';
  if w.id is null then raise exception 'Choose an active person.'; end if;
  if p_worker = auth.uid() then raise exception 'You cannot record a payment to yourself.'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'The amount must be more than zero.'; end if;
  if p_method <> 'Cash' and length(trim(coalesce(p_tx, ''))) < 4 then raise exception 'Write the transaction ID from the mobile money or bank message.'; end if;
  if p_method <> 'Cash' and exists (select 1 from public.payments where upper(tx_id) = upper(trim(p_tx)) and status <> 'voided' and method <> 'Cash') then
    raise exception 'This transaction ID was already used for another payment.';
  end if;
  insert into public.payments (worker_id, amount, paid_on, paid_time, period, method, tx_id, note, created_by)
  values (p_worker, p_amount, p_paid_on, p_paid_time, trim(p_period), p_method, coalesce(trim(p_tx), ''), coalesce(trim(p_note), ''), auth.uid()) returning id into v_id;
  v_ledger := app.add_ledger('out', 'Wages', p_amount, p_paid_on, format('%s: %s', trim(p_period), w.full_name), p_tx, null, null, v_id);
  update public.payments set ledger_id = v_ledger where id = v_id;
  perform app.audit('created', 'Payment', v_id::text, format('Recorded UGX %s for %s (%s).', to_char(p_amount, 'FM999,999,999,999'), w.full_name, trim(p_period)));
  perform app.notify(array[p_worker], format('A payment of UGX %s was recorded for you (%s). Please confirm you received it.', to_char(p_amount, 'FM999,999,999,999'), trim(p_period)),
                     jsonb_build_object('view', 'people', 'tab', 'pay', 'open', v_id));
  return v_id;
end $$;

create function public.confirm_payment(p_id uuid, p_proxy_photo text default null) returns void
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
    if p_proxy_photo is null then raise exception 'Add a photo of the payment message as proof.'; end if;
  end if;
  update public.payments set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(), confirm_mode = case when v_proxy then 'proxy' else 'self' end,
    proxy_photo = p_proxy_photo where id = p_id;
  perform app.audit('confirmed', 'Payment', p_id::text, format('%s confirmed receiving UGX %s%s.', w.full_name, to_char(o.amount, 'FM999,999,999,999'),
    case when v_proxy then format(' (confirmed by %s with a photo)', (select full_name from public.profiles where id = auth.uid())) else '' end));
  perform app.notify(array[o.created_by], format('%s confirmed the payment of UGX %s.', w.full_name, to_char(o.amount, 'FM999,999,999,999')), jsonb_build_object('view', 'people', 'tab', 'pay', 'open', p_id));
end $$;

create function public.dispute_payment(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.payments; r text := app.require_reason(p_reason);
begin
  select * into o from public.payments where id = p_id and status = 'recorded';
  if o.id is null then raise exception 'This payment cannot be disputed now.'; end if;
  if o.worker_id <> auth.uid() then raise exception 'Only the person paid can say they did not receive it.' using errcode = '42501'; end if;
  update public.payments set status = 'disputed', dispute_reason = r where id = p_id;
  perform app.audit('disputed', 'Payment', p_id::text, format('Said not received: UGX %s. Reason: %s', to_char(o.amount, 'FM999,999,999,999'), r));
  perform app.notify(app.top_people() || o.created_by, format('A payment was disputed: %s', r), jsonb_build_object('view', 'people', 'tab', 'pay', 'open', p_id));
end $$;

create function public.match_payment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.payments;
begin
  perform app.require('approve_finance');
  select * into o from public.payments where id = p_id and status = 'confirmed';
  if o.id is null then raise exception 'Only confirmed payments can be matched to the statement.'; end if;
  update public.payments set status = 'matched', matched_by = auth.uid(), matched_at = now() where id = p_id;
  perform app.audit('matched', 'Payment', p_id::text, format('Matched transaction %s to the statement.', coalesce(nullif(o.tx_id, ''), '(cash)')));
end $$;

create function public.edit_payment(p_id uuid, p_amount bigint, p_paid_on date, p_paid_time time, p_period text, p_method text, p_tx text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.payments; ch jsonb;
begin
  perform app.require('pay_workers');
  select * into o from public.payments where id = p_id and status in ('recorded', 'disputed');
  if o.id is null then raise exception 'Only payments that are not yet confirmed can be changed. Cancel and record again instead.'; end if;
  if p_method <> 'Cash' and length(trim(coalesce(p_tx, ''))) < 4 then raise exception 'Write the transaction ID from the mobile money or bank message.'; end if;
  if p_method <> 'Cash' and exists (select 1 from public.payments where id <> p_id and upper(tx_id) = upper(trim(p_tx)) and status <> 'voided' and method <> 'Cash') then
    raise exception 'This transaction ID was already used for another payment.';
  end if;
  ch := app.diff(to_jsonb(o), jsonb_build_object('amount', p_amount, 'paid_on', p_paid_on, 'paid_time', p_paid_time, 'period', trim(p_period), 'method', p_method, 'tx_id', coalesce(trim(p_tx), ''), 'note', coalesce(trim(p_note), '')),
                 '{"amount":"Amount","paid_on":"Date paid","paid_time":"Time","period":"For","method":"Method","tx_id":"Transaction ID","note":"Note"}');
  if jsonb_array_length(ch) = 0 then return; end if;
  update public.payments set amount = p_amount, paid_on = p_paid_on, paid_time = p_paid_time, period = trim(p_period), method = p_method, tx_id = coalesce(trim(p_tx), ''),
    note = coalesce(trim(p_note), ''), status = 'recorded', dispute_reason = null, edits = edits || app.edit_entry(ch) where id = p_id;
  update public.ledger set amount = p_amount, entry_date = p_paid_on, tx_id = coalesce(trim(p_tx), ''),
    status = case when app.can('approve_finance') then status else 'pending' end, edits = edits || app.edit_entry(ch) where id = o.ledger_id;
  perform app.audit('edited', 'Payment', p_id::text, 'Edited a payment.');
  perform app.notify(array[o.worker_id], 'A payment to you was corrected. Please check and confirm it.', jsonb_build_object('view', 'people', 'tab', 'pay', 'open', p_id));
end $$;

create function public.void_payment(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.payments; r text := app.require_reason(p_reason);
begin
  perform app.require('void_records');
  select * into o from public.payments where id = p_id and status <> 'voided';
  if o.id is null then raise exception 'Payment not found or already cancelled.'; end if;
  update public.payments set status = 'voided', void_reason = r where id = p_id;
  update public.ledger set status = 'voided', void_reason = 'Payment cancelled: ' || r where id = o.ledger_id;
  perform app.audit('voided', 'Payment', p_id::text, format('Cancelled a payment of UGX %s. Reason: %s', to_char(o.amount, 'FM999,999,999,999'), r));
end $$;

-- ================================================================ the farm's real starting data
-- Sections and groups of NOO Farm. Cattle counts come from the farm's paper report of 02/02/2026
-- (male calves read as 34 so the total matches 142 — to be confirmed). Other counts start at 0 until the first head count.
insert into public.sections (id, name, icon, sort) values
  ('cattle', 'Cattle', '🐄', 1), ('goats', 'Goats', '🐐', 2), ('sheep', 'Sheep', '🐑', 3), ('hens', 'Hens & chickens', '🐓', 4), ('turkeys', 'Turkeys', '🦃', 5);
insert into public.categories (id, section_id, name, opening_count, young, sex, sort) values
  ('cattle-bulls', 'cattle', 'Bulls', 7, false, 'm', 1), ('cattle-castrates', 'cattle', 'Castrates', 10, false, 'm', 2), ('cattle-cows', 'cattle', 'Cows', 38, false, 'f', 3),
  ('cattle-male-calves', 'cattle', 'Male calves', 34, true, 'm', 4), ('cattle-female-calves', 'cattle', 'Female calves', 53, true, 'f', 5),
  ('goats-bucks', 'goats', 'Bucks', 0, false, 'm', 1), ('goats-does', 'goats', 'Does', 0, false, 'f', 2), ('goats-kids', 'goats', 'Kids', 0, true, null, 3),
  ('sheep-rams', 'sheep', 'Rams', 0, false, 'm', 1), ('sheep-ewes', 'sheep', 'Ewes', 0, false, 'f', 2), ('sheep-lambs', 'sheep', 'Lambs', 0, true, null, 3),
  ('hens-layers', 'hens', 'Layers', 0, false, 'f', 1), ('hens-growers', 'hens', 'Growers', 0, true, null, 2), ('hens-cockerels', 'hens', 'Cockerels', 0, false, 'm', 3),
  ('turkeys-toms', 'turkeys', 'Toms', 0, false, 'm', 1), ('turkeys-hens', 'turkeys', 'Hens', 0, false, 'f', 2), ('turkeys-poults', 'turkeys', 'Poults', 0, true, null, 3);

-- ================================================================ function access
revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
grant execute on function public.add_section, public.set_opening_count, public.add_livestock_event, public.edit_livestock_event, public.add_sale_photos,
  public.void_livestock_event, public.add_sick_case, public.update_sick_case, public.add_daily_report, public.edit_daily_report,
  public.save_health_schedule, public.mark_health_done, public.save_product, public.save_milk, public.void_milk, public.save_plot,
  public.add_money, public.edit_money, public.review_money, public.void_money,
  public.record_payment, public.confirm_payment, public.dispute_payment, public.match_payment, public.edit_payment, public.void_payment to authenticated;
