-- Each animal with its own ear tag and history.
-- Groups still hold the counts (worked out from events, never typed). An animal record says which group a tagged
-- animal is in, who its mother is, and how it left the farm. Its history is gathered from the records that name it:
-- the event it was born or bought in, sick cases, moves between groups, its calves, and the event it left in.
-- Rules that keep it true:
--   - a group can never have more tagged animals on the farm than animals in its count;
--   - a tagged animal that is sold, dies or leaves is named in that event, so the count and the animal agree;
--   - each tag is used once on the farm (letters are read without case or spaces: "ug 001" is "UG001").
-- New here too: moving animals between groups of the same section (a calf growing into a heifer), which changes
-- both counts in one record.

-- ---------------------------------------------------------------- moves between groups
create table public.group_moves (
  id uuid primary key default gen_random_uuid(),
  from_category text not null references public.categories (id),
  to_category text not null references public.categories (id),
  qty int not null check (qty > 0),
  move_date date not null check (move_date <= current_date + 1),
  reason text not null default '',
  animal_ids uuid[] not null default '{}',
  status text not null default 'ok' check (status in ('ok', 'voided')),
  void_reason text, voided_by uuid references public.profiles (id), voided_at timestamptz,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  check (from_category <> to_category)
);

-- Animals in a group now = starting count + births and purchases − sales, deaths and moves out + moves in from other groups.
create or replace function app.cat_count(cat text) returns int language sql stable security definer set search_path = '' as $$
  select coalesce(c.opening_count, 0)
       + coalesce((select sum(app.event_sign(e.type) * e.qty) from public.livestock_events e where e.category_id = c.id and e.status = 'ok'), 0)
       + coalesce((select sum(m.qty) from public.group_moves m where m.to_category = c.id and m.status = 'ok'), 0)
       - coalesce((select sum(m.qty) from public.group_moves m where m.from_category = c.id and m.status = 'ok'), 0)
  from public.categories c where c.id = cat
$$;

-- ---------------------------------------------------------------- animals
create type public.animal_status as enum ('on_farm', 'sold', 'died', 'gone', 'cancelled');

create function app.norm_tag(t text) returns text language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(t, ''), '\s+', '', 'g'))
$$;

create table public.animals (
  id uuid primary key default gen_random_uuid(),
  tag text not null check (tag = app.norm_tag(tag) and length(tag) between 1 and 30),
  name text not null default '',
  category_id text not null references public.categories (id),
  sex text check (sex in ('m', 'f')),
  born_on date check (born_on is null or born_on <= current_date),
  mother_id uuid references public.animals (id),
  breed text not null default '',
  marks text not null default '',              -- colour, horns, scars: how to tell it apart without the tag
  photo_path text,
  note text not null default '',
  status public.animal_status not null default 'on_farm',
  arrived_event uuid references public.livestock_events (id),   -- the birth or purchase it came with, if recorded then
  left_event uuid references public.livestock_events (id),      -- the sale, death or move out it left with
  left_on date,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]'
);
-- one tag per animal still on the farm (a tag can be reused after an animal has left)
create unique index animals_tag_on_farm on public.animals (tag) where status = 'on_farm';
create index animals_category on public.animals (category_id) where status = 'on_farm';

alter table public.livestock_events add column animal_ids uuid[] not null default '{}';
alter table public.sick_cases add column animal_id uuid references public.animals (id);

alter table public.animals enable row level security;
alter table public.group_moves enable row level security;
grant select on public.animals, public.group_moves to authenticated;
grant select, insert, update, delete on public.animals, public.group_moves to service_role;
create policy "members read animals" on public.animals for select to authenticated using (app.is_member());
create policy "members read group moves" on public.group_moves for select to authenticated using (app.is_member());

create function app.tagged_on_farm(cat text) returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.animals where category_id = cat and status = 'on_farm'
$$;

-- Tagging may not run ahead of the count.
create function app.check_tag_room(cat text, adding int) returns void language plpgsql stable security definer set search_path = '' as $$
declare c public.categories;
begin
  select * into c from public.categories where id = cat;
  if app.tagged_on_farm(cat) + adding > app.cat_count(cat) then
    raise exception '"%" has % animals and % already have tags. Record the birth or purchase first, or move the animal into this group.',
      c.name, app.cat_count(cat), app.tagged_on_farm(cat);
  end if;
end $$;

create function app.animal_by_tag(p_tag text) returns public.animals language sql stable security definer set search_path = '' as $$
  select * from public.animals where tag = app.norm_tag(p_tag) and status = 'on_farm'
$$;

-- Make a new animal record (used when tagging and when a tagged animal is born or bought).
create function app.new_animal(p_tag text, p_name text, p_category text, p_sex text, p_born_on date, p_mother uuid, p_breed text,
  p_marks text, p_photo text, p_note text, p_event uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; c public.categories; m public.animals; v_tag text := app.norm_tag(p_tag);
begin
  select * into c from public.categories where id = p_category;
  if c.id is null then raise exception 'Group not found.'; end if;
  if v_tag = '' then raise exception 'Write the ear tag number.'; end if;
  if length(v_tag) > 30 then raise exception 'The tag number is too long.'; end if;
  if (app.animal_by_tag(v_tag)).id is not null then raise exception 'Tag % is already on another animal on the farm.', v_tag; end if;
  if c.sex is not null and p_sex is not null and p_sex <> c.sex then raise exception '"%" is for % animals.', c.name, case c.sex when 'f' then 'female' else 'male' end; end if;
  if p_mother is not null then
    select * into m from public.animals where id = p_mother;
    if m.id is null then raise exception 'Mother not found.'; end if;
    if m.sex = 'm' then raise exception 'The mother must be a female.'; end if;
    if (select section_id from public.categories where id = m.category_id) <> c.section_id then raise exception 'The mother must be in the same section.'; end if;
  end if;
  if p_photo is not null then perform app.check_paths('animals', array[p_photo]); end if;
  insert into public.animals (tag, name, category_id, sex, born_on, mother_id, breed, marks, photo_path, note, arrived_event, created_by)
  values (v_tag, coalesce(trim(p_name), ''), c.id, coalesce(p_sex, c.sex), p_born_on, p_mother, coalesce(trim(p_breed), ''), coalesce(trim(p_marks), ''),
          p_photo, coalesce(trim(p_note), ''), p_event, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Tag an animal that is already counted in a group.
create function public.register_animal(p_tag text, p_category text, p_name text default '', p_sex text default null, p_born_on date default null,
  p_mother_tag text default '', p_breed text default '', p_marks text default '', p_photo text default null, p_note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_mother uuid;
begin
  perform app.require('add_records');
  perform app.check_tag_room(p_category, 1);
  if trim(coalesce(p_mother_tag, '')) <> '' then
    v_mother := (app.animal_by_tag(p_mother_tag)).id;
    if v_mother is null then raise exception 'No animal on the farm has tag %.', app.norm_tag(p_mother_tag); end if;
  end if;
  v_id := app.new_animal(p_tag, p_name, p_category, p_sex, p_born_on, v_mother, p_breed, p_marks, p_photo, p_note, null);
  perform app.audit('created', 'Animal', v_id::text, format('Tagged %s in %s.', app.norm_tag(p_tag), (select name from public.categories where id = p_category)));
  return v_id;
end $$;

-- Change an animal's details. Its group changes only through a move; how it left, only through the event.
create function public.edit_animal(p_id uuid, p_tag text, p_name text, p_sex text, p_born_on date, p_mother_tag text,
  p_breed text, p_marks text, p_note text, p_photo text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.animals; n jsonb; ch jsonb; v_tag text := app.norm_tag(p_tag); v_mother uuid; c public.categories;
begin
  perform app.require('edit_records');
  select * into o from public.animals where id = p_id;
  if o.id is null or o.status = 'cancelled' then raise exception 'Animal not found.'; end if;
  if v_tag = '' then raise exception 'Write the ear tag number.'; end if;
  if v_tag <> o.tag and o.status = 'on_farm' and (app.animal_by_tag(v_tag)).id is not null then raise exception 'Tag % is already on another animal on the farm.', v_tag; end if;
  select * into c from public.categories where id = o.category_id;
  if c.sex is not null and p_sex is not null and p_sex <> c.sex then raise exception '"%" is for % animals.', c.name, case c.sex when 'f' then 'female' else 'male' end; end if;
  if trim(coalesce(p_mother_tag, '')) <> '' then
    select id into v_mother from public.animals where tag = app.norm_tag(p_mother_tag) and id <> p_id order by status = 'on_farm' desc, created_at desc limit 1;
    if v_mother is null then raise exception 'No animal has tag %.', app.norm_tag(p_mother_tag); end if;
  end if;
  if p_photo is not null then perform app.check_paths('animals', array[p_photo]); end if;
  n := jsonb_build_object('tag', v_tag, 'name', coalesce(trim(p_name), ''), 'sex', p_sex, 'born_on', p_born_on, 'mother_id', v_mother,
                          'breed', coalesce(trim(p_breed), ''), 'marks', coalesce(trim(p_marks), ''), 'note', coalesce(trim(p_note), ''),
                          'photo_path', coalesce(p_photo, o.photo_path));
  ch := app.diff(to_jsonb(o), n, '{"tag":"Ear tag","name":"Name","sex":"Sex","born_on":"Born","mother_id":"Mother","breed":"Breed","marks":"Marks","note":"Note","photo_path":"Photo"}');
  if jsonb_array_length(ch) = 0 then return; end if;
  update public.animals set tag = v_tag, name = n ->> 'name', sex = p_sex, born_on = p_born_on, mother_id = v_mother, breed = n ->> 'breed',
    marks = n ->> 'marks', note = n ->> 'note', photo_path = n ->> 'photo_path', edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Animal', p_id::text, format('Edited animal %s.', v_tag));
end $$;

-- Move animals to another group of the same section. Tagged animals named here move with the count.
create function public.move_animals(p_from text, p_to text, p_qty int, p_date date, p_reason text default '', p_animal_ids uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare a public.categories; b public.categories; v_id uuid; v_qty int; v_bad text;
begin
  perform app.require('add_records');
  select * into a from public.categories where id = p_from;
  select * into b from public.categories where id = p_to;
  if a.id is null or b.id is null then raise exception 'Group not found.'; end if;
  if a.id = b.id then raise exception 'Choose two different groups.'; end if;
  if a.section_id <> b.section_id then raise exception 'Animals can only move between groups of the same section.'; end if;
  if p_date > current_date then raise exception 'The date cannot be in the future.'; end if;
  v_qty := case when cardinality(coalesce(p_animal_ids, '{}')) > 0 then cardinality(p_animal_ids) else p_qty end;
  if coalesce(v_qty, 0) < 1 then raise exception 'How many must be at least 1.'; end if;
  if v_qty > app.cat_count(a.id) then raise exception 'There are only % in "%".', app.cat_count(a.id), a.name; end if;
  select string_agg(coalesce(x.tag, '?'), ', ') into v_bad from unnest(coalesce(p_animal_ids, '{}')) i left join public.animals x on x.id = i
   where x.id is null or x.category_id <> a.id or x.status <> 'on_farm';
  if v_bad is not null then raise exception 'Not on the farm in "%": %.', a.name, v_bad; end if;
  if b.sex is not null and exists (select 1 from public.animals where id = any (p_animal_ids) and sex is distinct from b.sex and sex is not null) then
    raise exception '"%" is for % animals.', b.name, case b.sex when 'f' then 'female' else 'male' end;
  end if;
  -- untagged animals moving out must not leave the old group with more tags than animals
  if app.tagged_on_farm(a.id) - cardinality(coalesce(p_animal_ids, '{}')) > app.cat_count(a.id) - v_qty then
    raise exception 'Name the tagged animals that are moving: "%" would have more tags than animals.', a.name;
  end if;
  perform app.check_tag_room(b.id, cardinality(coalesce(p_animal_ids, '{}')) - v_qty);   -- the new count grows by v_qty
  insert into public.group_moves (from_category, to_category, qty, move_date, reason, animal_ids, created_by)
  values (a.id, b.id, v_qty, p_date, coalesce(trim(p_reason), ''), coalesce(p_animal_ids, '{}'), auth.uid()) returning id into v_id;
  update public.animals set category_id = b.id,
    edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'category_id', 'label', 'Group', 'from', a.name, 'to', b.name)))
  where id = any (p_animal_ids);
  perform app.audit('created', 'Livestock', v_id::text, format('Moved %s from %s to %s.', v_qty, a.name, b.name));
  return v_id;
end $$;

create function public.void_group_move(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.group_moves; r text := app.require_reason(p_reason);
begin
  perform app.require('void_records');
  select * into o from public.group_moves where id = p_id and status = 'ok';
  if o.id is null then raise exception 'Record not found or already cancelled.'; end if;
  if app.cat_count(o.to_category) - o.qty < 0 or app.tagged_on_farm(o.to_category) - cardinality(o.animal_ids) > app.cat_count(o.to_category) - o.qty then
    raise exception 'Cancelling this would make a count go below its tagged animals. Move them back instead.';
  end if;
  if exists (select 1 from public.animals where id = any (o.animal_ids) and (status <> 'on_farm' or category_id <> o.to_category)) then
    raise exception 'Some of these animals have moved again or left. Cancel those records first.';
  end if;
  update public.group_moves set status = 'voided', void_reason = r, voided_by = auth.uid(), voided_at = now() where id = p_id;
  update public.animals set category_id = o.from_category,
    edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'category_id', 'label', 'Group', 'from', (select name from public.categories where id = o.to_category),
                                                                          'to', (select name from public.categories where id = o.from_category) || ' (move cancelled)')))
  where id = any (o.animal_ids);
  perform app.audit('voided', 'Livestock', p_id::text, format('Cancelled a move of %s. Reason: %s', o.qty, r));
end $$;

-- ---------------------------------------------------------------- events that name animals
-- p_animal_ids: tagged animals that are sold, died or left (the count is then their number).
-- p_new_tags:   tags for animals born or bought now (up to the number recorded); p_mother_tag for a birth.
drop function public.add_livestock_event(text, public.event_type, int, date, text, bigint, text, text, text, jsonb);
create function public.add_livestock_event(p_category text, p_type public.event_type, p_qty int, p_date date, p_note text,
  p_price bigint default null, p_tx text default '', p_buyer text default '', p_visibility text default 'owner', p_photos jsonb default '[]',
  p_animal_ids uuid[] default '{}', p_new_tags text[] default '{}', p_mother_tag text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.categories; v_id uuid; v_ledger uuid; v_vis text; v_sec public.sections; v_inc text; v_qty int := p_qty; v_bad text; v_mother uuid; t text;
begin
  perform app.require('add_records');
  select * into c from public.categories where id = p_category;
  if c.id is null then raise exception 'Group not found.'; end if;
  select * into v_sec from public.sections where id = c.section_id;
  p_animal_ids := coalesce(p_animal_ids, '{}'); p_new_tags := array(select app.norm_tag(x) from unnest(coalesce(p_new_tags, '{}')) x where app.norm_tag(x) <> '');
  if cardinality(p_animal_ids) > 0 then
    if app.event_sign(p_type) > 0 then raise exception 'Animals already on the farm cannot be born or bought again.'; end if;
    v_qty := cardinality(p_animal_ids);
    select string_agg(coalesce(x.tag, '?'), ', ') into v_bad from unnest(p_animal_ids) i left join public.animals x on x.id = i
     where x.id is null or x.category_id <> c.id or x.status <> 'on_farm';
    if v_bad is not null then raise exception 'Not on the farm in "%": %.', c.name, v_bad; end if;
  end if;
  if v_qty is null or v_qty < 1 then raise exception 'How many must be at least 1.'; end if;
  if p_type = 'death' and length(trim(coalesce(p_note, ''))) = 0 then raise exception 'Please write the cause of death.'; end if;
  if app.event_sign(p_type) < 0 and v_qty > app.cat_count(c.id) then
    raise exception 'There are only % in "%".', app.cat_count(c.id), c.name;
  end if;
  -- untagged animals leaving must not leave the group with more tags than animals
  if app.event_sign(p_type) < 0 and app.tagged_on_farm(c.id) - cardinality(p_animal_ids) > app.cat_count(c.id) - v_qty then
    raise exception 'Choose which tagged animals left: "%" would have more tags than animals.', c.name;
  end if;
  if cardinality(p_new_tags) > 0 then
    if app.event_sign(p_type) < 0 then raise exception 'New tags are for births and purchases.'; end if;
    if cardinality(p_new_tags) > v_qty then raise exception 'You gave % tags for % animals.', cardinality(p_new_tags), v_qty; end if;
    if cardinality(p_new_tags) <> (select count(distinct x) from unnest(p_new_tags) x) then raise exception 'The same tag was written twice.'; end if;
  end if;
  if trim(coalesce(p_mother_tag, '')) <> '' then
    if p_type <> 'birth' then raise exception 'A mother is only for births.'; end if;
    v_mother := (app.animal_by_tag(p_mother_tag)).id;
    if v_mother is null then raise exception 'No animal on the farm has tag %.', app.norm_tag(p_mother_tag); end if;
  end if;
  v_vis := case when p_type = 'sale' and app.is_top(app.my_role()) and p_visibility = 'team' then 'team' else 'owner' end;
  insert into public.livestock_events (category_id, type, qty, event_date, note, visibility, animal_ids, created_by)
  values (c.id, p_type, v_qty, p_date, coalesce(trim(p_note), ''), v_vis, p_animal_ids, auth.uid()) returning id into v_id;
  update public.animals set status = case p_type when 'sale' then 'sold' when 'death' then 'died' else 'gone' end::public.animal_status,
    left_event = v_id, left_on = p_date where id = any (p_animal_ids);
  foreach t in array p_new_tags loop
    perform app.new_animal(t, '', c.id, null, case when p_type = 'birth' then p_date end, v_mother, '', '', null, '', v_id);
  end loop;
  if p_type = 'sale' then
    insert into public.sale_details (event_id, price, buyer, photos)
    values (v_id, case when app.can('add_finance') then p_price end, coalesce(trim(p_buyer), ''), coalesce(p_photos, '[]'));
  end if;
  if coalesce(p_price, 0) > 0 and p_type in ('sale', 'purchase') and app.can('add_finance') then
    v_inc := case lower(v_sec.id) when 'cattle' then 'Cattle sales' when 'goats' then 'Goat sales' when 'sheep' then 'Sheep sales'
                                  when 'hens' then 'Hens & eggs' when 'turkeys' then 'Turkey sales' else 'Other income' end;
    v_ledger := app.add_ledger(case when p_type = 'sale' then 'in' else 'out' end, case when p_type = 'sale' then v_inc else 'Livestock purchase' end,
                               p_price, p_date, format('%s %s %s%s', initcap(p_type::text), v_qty, lower(c.name),
                               case when cardinality(p_animal_ids) > 0 then ' (' || (select string_agg(tag, ', ') from public.animals where id = any (p_animal_ids)) || ')' else '' end),
                               p_tx, '{}', v_id);
    update public.livestock_events set ledger_id = v_ledger where id = v_id;
  end if;
  perform app.audit('created', 'Livestock', v_id::text, format('%s: %s %s (%s)%s.', initcap(p_type::text), v_qty, c.name, v_sec.name,
    case when cardinality(p_animal_ids) > 0 then ', tags ' || (select string_agg(tag, ', ') from public.animals where id = any (p_animal_ids))
         when cardinality(p_new_tags) > 0 then ', new tags ' || array_to_string(p_new_tags, ', ') else '' end));
  if v_vis = 'team' then
    perform app.notify(array(select id from public.profiles where status = 'active'), format('A sale was shared: %s %s sold.', v_qty, c.name),
                       jsonb_build_object('view', 'livestock', 'sec', c.section_id, 'tab', 'sold'));
  end if;
  return v_id;
end $$;

-- An event that names animals keeps its group, type and number: change the animals by cancelling and recording again.
create or replace function app.event_names_animals(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select cardinality(e.animal_ids) > 0 or exists (select 1 from public.animals a where a.arrived_event = e.id) from public.livestock_events e where e.id = p_id
$$;
create function app.guard_event_edit() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = old.status and app.event_names_animals(old.id) and (new.category_id, new.type, new.qty) is distinct from (old.category_id, old.type, old.qty) then
    raise exception 'This record names tagged animals. Cancel it and record it again to change the group, kind or number.';
  end if;
  return new;
end $$;
create trigger livestock_events_animals_fixed before update on public.livestock_events for each row execute function app.guard_event_edit();

-- Cancelling an event puts named animals back; animals tagged with a birth or purchase that is cancelled are cancelled too.
create or replace function public.void_livestock_event(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.livestock_events; r text := app.require_reason(p_reason); v_back int;
begin
  perform app.require('void_records');
  select * into o from public.livestock_events where id = p_id and status = 'ok';
  if o.id is null then raise exception 'Record not found or already cancelled.'; end if;
  if app.event_sign(o.type) > 0 and app.cat_count(o.category_id) - o.qty < 0 then raise exception 'Cancelling this would make the count go below zero.'; end if;
  if app.event_sign(o.type) > 0 and exists (select 1 from public.animals where arrived_event = o.id and (status <> 'on_farm' or category_id <> o.category_id)) then
    raise exception 'An animal tagged with this record has since moved or left. Cancel that record first.';
  end if;
  select count(*) into v_back from public.animals x where x.id = any (o.animal_ids) and exists (select 1 from public.animals y where y.tag = x.tag and y.status = 'on_farm' and y.id <> x.id);
  if v_back > 0 then raise exception 'A tag from this record is now on another animal. Change that tag first.'; end if;
  if app.event_sign(o.type) > 0 and app.tagged_on_farm(o.category_id) - (select count(*) from public.animals where arrived_event = o.id) > app.cat_count(o.category_id) - o.qty then
    raise exception 'Cancelling this would leave more tags than animals in the group.';
  end if;
  update public.livestock_events set status = 'voided', void_reason = r, voided_by = auth.uid(), voided_at = now() where id = p_id;
  update public.animals set status = 'on_farm', left_event = null, left_on = null,
    edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'status', 'label', 'Status', 'from', status::text, 'to', 'on the farm (record cancelled)')))
  where id = any (o.animal_ids);
  update public.animals set status = 'cancelled',
    edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'status', 'label', 'Status', 'from', 'on the farm', 'to', 'cancelled with its record')))
  where arrived_event = o.id;
  if o.ledger_id is not null then
    update public.ledger set status = 'voided', void_reason = 'Livestock record cancelled: ' || r where id = o.ledger_id;
  end if;
  perform app.audit('voided', 'Livestock', p_id::text, format('Cancelled a %s of %s. Reason: %s', o.type, o.qty, r));
end $$;

-- ---------------------------------------------------------------- sick cases that name an animal
drop function public.add_sick_case(text, int, text, text, text, text, public.sick_status, text[]);
create function public.add_sick_case(p_category text, p_qty int, p_animal text, p_problem text, p_signs text, p_treatment text,
  p_status public.sick_status default 'treating', p_photos text[] default '{}', p_animal_id uuid default null) returns uuid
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
  insert into public.sick_cases (category_id, qty, animal, animal_id, problem, signs, treatment, status, photos, created_by)
  values (c.id, p_qty, coalesce(trim(p_animal), ''), p_animal_id, trim(p_problem), coalesce(trim(p_signs), ''), trim(p_treatment), p_status,
          (select coalesce(jsonb_agg(jsonb_build_object('path', p, 'at', now(), 'by', auth.uid())), '[]') from unnest(p_photos) p), auth.uid())
  returning id into v_id;
  perform app.audit('created', 'Sick animal', v_id::text, format('%s %s: %s.', p_qty, c.name, trim(p_problem)));
  perform app.notify(array(select id from public.profiles where status = 'active' and (app.is_top(role) or role = 'manager')),
    format('Sick animal reported: %s, %s.', coalesce(nullif(trim(p_animal), ''), c.name), trim(p_problem)), jsonb_build_object('view', 'livestock', 'sec', c.section_id, 'tab', 'sick'));
  return v_id;
end $$;

-- ---------------------------------------------------------------- photos, offline, realtime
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
    else false end
$$;

-- animal photos go in their own folder, like every other kind of photo
drop policy "farm members upload to their own folder" on storage.objects;
create policy "farm members upload to their own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'farm' and app.is_member()
              and (storage.foldername(name))[1] in ('sick', 'sales', 'reports', 'tasks', 'docs', 'chat', 'receipts', 'payments', 'animals')
              and (storage.foldername(name))[2] = auth.uid()::text);

create or replace function app.offline_fns() returns text[] language sql immutable set search_path = '' as $$
  select array['add_money', 'save_milk', 'add_daily_report', 'add_livestock_event', 'add_sick_case', 'update_sick_case',
               'submit_task_proof', 'issue_item', 'return_item', 'mark_health_done', 'send_message', 'add_document',
               'create_task', 'record_payment', 'register_animal', 'move_animals']
$$;

do $$ begin
  alter publication supabase_realtime add table public.animals, public.group_moves;
exception when undefined_object or duplicate_object then null; end $$;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
revoke execute on function app.send_reminders(date) from authenticated;
grant execute on function public.register_animal, public.edit_animal, public.move_animals, public.void_group_move,
  public.add_livestock_event, public.void_livestock_event, public.add_sick_case to authenticated;
