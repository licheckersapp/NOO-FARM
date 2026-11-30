-- NOO Farm 0006: no numbers or names typed in by the developer.
-- 1. Every group starts "not counted yet" (opening_count is null). The owner side records the real number in a head count.
-- 2. A head count says how many animals are in a group today; the app keeps births, deaths and sales on top of it.
-- 3. Each person confirms their own name and phone the first time they sign in. An invite needs only an email and a role.

-- ---------------------------------------------------------------- 1 + 2: head counts
alter table public.categories alter column opening_count drop not null, alter column opening_count set default null;
update public.categories set opening_count = null;   -- the earlier numbers were typed in by the developer, not counted by the farm

create or replace function app.cat_count(cat text) returns int language sql stable security definer set search_path = '' as $$
  select coalesce(c.opening_count, 0) + coalesce((select sum(app.event_sign(e.type) * e.qty) from public.livestock_events e where e.category_id = c.id and e.status = 'ok'), 0)::int
  from public.categories c where c.id = cat
$$;

create or replace view public.category_counts with (security_invoker = true) as
  select c.id as category_id, c.section_id, app.cat_count(c.id) as total, app.cat_sick(c.id) as sick,
         greatest(app.cat_count(c.id) - app.cat_sick(c.id), 0) as healthy, c.opening_count is not null as counted
  from public.categories c;

-- Record how many animals are in each group today. The first count needs no reason; correcting a count later needs one.
-- p_counts: [{"category": "cattle-cows", "count": 38}, ...]
create function public.record_head_count(p_counts jsonb, p_reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare item jsonb; c public.categories; v_now int; v_new int; v_delta int; v_first boolean; v_reason text := trim(coalesce(p_reason, ''));
begin
  if not app.is_top(app.my_role()) then raise exception 'Only the owner side can record a head count.' using errcode = '42501'; end if;
  if jsonb_array_length(coalesce(p_counts, '[]')) = 0 then raise exception 'Type at least one number.'; end if;
  for item in select * from jsonb_array_elements(p_counts) loop
    select * into c from public.categories where id = item ->> 'category';
    if c.id is null then raise exception 'Group not found.'; end if;
    v_new := (item ->> 'count')::int;
    if v_new is null or v_new < 0 then raise exception 'The count for "%" must be 0 or more.', c.name; end if;
    v_first := c.opening_count is null;
    if not v_first and length(v_reason) < 3 then raise exception 'Write why the count of "%" is being corrected.', c.name; end if;
    v_now := app.cat_count(c.id);
    if not v_first and v_new = v_now then continue; end if;
    v_delta := v_now - coalesce(c.opening_count, 0);          -- births, deaths and sales already recorded
    if v_new - v_delta < 0 then raise exception 'The count for "%" is lower than the animals already recorded leaving. Check the recorded events.', c.name; end if;
    update public.categories set opening_count = v_new - v_delta,
      edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'count', 'label', case when v_first then 'First head count' else 'Head count corrected' end,
                                                                           'from', case when v_first then null else v_now end, 'to', v_new, 'reason', nullif(v_reason, ''))))
    where id = c.id;
    perform app.audit(case when v_first then 'counted' else 'corrected' end, 'Livestock', c.id,
      case when v_first then format('First head count: %s %s.', v_new, c.name)
           else format('Head count of %s corrected from %s to %s. Reason: %s', c.name, v_now, v_new, v_reason) end);
  end loop;
end $$;
drop function public.set_opening_count(text, int, text);   -- replaced by record_head_count

-- New sections start not counted too; the owner records the head count afterwards.
create or replace function public.add_section(p_name text, p_icon text, p_groups jsonb) returns text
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
    values (v_id || '-' || trim(both '-' from regexp_replace(lower(trim(g ->> 'name')), '[^a-z0-9]+', '-', 'g')), v_id, trim(g ->> 'name'), null, coalesce((g ->> 'young')::boolean, false), n);
  end loop;
  perform app.audit('created', 'Livestock', v_id, format('Added the section %s with %s groups.', trim(p_name), n));
  return v_id;
end $$;

-- ---------------------------------------------------------------- 3: people confirm their own details
alter table public.profiles add column details_confirmed boolean not null default false;
alter table public.invites alter column full_name drop not null;

-- The name to start from: what the owner typed in the invite, else the name from Google, else the start of the email.
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare inv public.invites; v_name text;
begin
  select * into inv from public.invites
   where email = lower(new.email) and accepted_at is null and cancelled_at is null
   order by created_at desc limit 1;
  if inv.id is null then return new; end if;   -- not invited: the account exists but sees nothing
  v_name := coalesce(nullif(trim(inv.full_name), ''), nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1));
  insert into public.profiles (id, full_name, handle, email, phone, role, job_title, has_smartphone, wage)
  values (new.id, v_name, app.unique_handle(v_name), lower(new.email), inv.phone, inv.role, inv.job_title, inv.has_smartphone, inv.wage);
  update public.invites set accepted_at = now(), accepted_user = new.id where id = inv.id;
  insert into public.audit_log (actor, action, entity, entity_id, summary)
  values (new.id, 'joined', 'Person', new.id::text, format('%s accepted the invite and joined as %s.', lower(new.email), inv.role));
  return new;
end $$;

create function public.confirm_my_details(p_full_name text, p_phone text, p_has_smartphone boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.profiles; n jsonb; ch jsonb;
begin
  perform app.require_member();
  select * into o from public.profiles where id = auth.uid();
  if length(trim(coalesce(p_full_name, ''))) < 2 then raise exception 'Write your full name.'; end if;
  if length(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g')) < 9 then raise exception 'Write your phone number, for example +256 7XX XXX XXX.'; end if;
  n := jsonb_build_object('full_name', trim(p_full_name), 'phone', trim(p_phone), 'has_smartphone', coalesce(p_has_smartphone, true));
  ch := app.diff(to_jsonb(o), n, '{"full_name":"Name","phone":"Phone","has_smartphone":"Has a smartphone"}');
  update public.profiles set full_name = n ->> 'full_name', phone = n ->> 'phone', has_smartphone = (n ->> 'has_smartphone')::boolean, details_confirmed = true,
    edits = case when jsonb_array_length(ch) > 0 then edits || app.edit_entry(ch) else edits end
  where id = auth.uid();
  perform app.audit('confirmed', 'Person', auth.uid()::text, format('%s confirmed their own details.', trim(p_full_name)));
end $$;

-- An invite needs only an email and a role; the person writes their own name when they first sign in.
drop function public.invite_person(text, text, public.app_role, text, text, boolean, bigint);
create function public.invite_person(p_email text, p_role public.app_role, p_label text default null, p_job_title text default null,
  p_has_smartphone boolean default true, p_wage bigint default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_email text := lower(trim(p_email));
begin
  perform app.require('manage_people');
  if not app.can_assign(p_role) then raise exception 'You cannot give the role "%".', p_role using errcode = '42501'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Write a valid email address.'; end if;
  if exists (select 1 from public.profiles where email = v_email) then raise exception 'This email already belongs to a farm member.'; end if;
  if exists (select 1 from public.invites where email = v_email and accepted_at is null and cancelled_at is null) then raise exception 'This email is already invited.'; end if;
  insert into public.invites (email, full_name, role, job_title, has_smartphone, wage, invited_by)
  values (v_email, nullif(trim(p_label), ''), p_role, nullif(trim(p_job_title), ''), p_has_smartphone, p_wage, auth.uid())
  returning id into v_id;
  perform app.audit('invited', 'Person', v_id::text, format('Invited %s as %s.', v_email, p_role));
  return v_id;
end $$;

-- The developer's name was typed by the developer's assistant; ask everyone already here to confirm it themselves.
update public.profiles set details_confirmed = false;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
grant execute on function public.record_head_count, public.add_section, public.confirm_my_details, public.invite_person to authenticated;
grant select on public.category_counts to authenticated;
