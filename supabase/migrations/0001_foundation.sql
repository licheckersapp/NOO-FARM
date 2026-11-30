-- NOO Farm 0001: people, roles, permissions, invites, audit trail, notifications.
--
-- How safety works in this database:
--   * The app may READ tables directly; row level security (RLS) decides which rows each person sees.
--   * The app may NOT write tables directly. Every change goes through a function in `public` (an RPC)
--     that checks the person's permission, keeps the old values in the record's `edits`, and writes the
--     audit trail. Nothing can be deleted; records are voided with a reason instead.
--   * Helper functions live in the `app` schema, which the API does not expose.

create schema if not exists app;
grant usage on schema app to authenticated;

create type public.app_role as enum ('developer', 'owner', 'admin', 'manager', 'worker');
create type public.person_status as enum ('active', 'removed');

-- ---------------------------------------------------------------- farm settings (one row)
create table public.farm_settings (
  id smallint primary key default 1 check (id = 1),
  farm_name text not null default 'NOO Farm',
  currency text not null default 'UGX',
  approval_limit bigint check (approval_limit is null or approval_limit >= 0),  -- spending above this always needs the owner
  updated_at timestamptz not null default now()
);
insert into public.farm_settings default values;

-- ---------------------------------------------------------------- permission catalogue
-- The single list of permissions. The app reads it to draw the "what people can do" page.
create table public.permissions (
  key text primary key,
  grp text not null,
  label text not null,
  hint text not null,
  sort smallint not null,
  locked_roles public.app_role[] not null default '{}',   -- these roles can never have it
  manager_default boolean not null default false,
  worker_default boolean not null default false
);
insert into public.permissions (key, grp, label, hint, sort, locked_roles, manager_default, worker_default) values
  ('see_finance',      'Money',  'See money records',                 'Money in, money out and the balance.',                                  1,  '{}', true,  false),
  ('add_finance',      'Money',  'Add money records',                 'A manager''s records wait for the owner to check them.',                2,  '{}', true,  false),
  ('approve_finance',  'Money',  'Check and approve money records',   'The second pair of eyes. Only the owner side can do this.',            3,  '{manager,worker}', false, false),
  ('set_prices',       'Money',  'Change product prices',             'Milk price, egg price and so on. Old prices are kept.',                4,  '{}', false, false),
  ('see_payroll',      'People', 'See all worker payments',           'Without this, a worker only sees their own payments.',                 5,  '{}', false, false),
  ('pay_workers',      'People', 'Record worker payments',            'Needs a transaction ID for mobile money or bank.',                     6,  '{}', false, false),
  ('manage_people',    'People', 'Add or remove people',              'Removing needs a written reason.',                                     7,  '{worker}', false, false),
  ('manage_access',    'People', 'Change what people can do',         'This page. Owner side only.',                                          8,  '{manager,worker}', false, false),
  ('add_records',      'Farm',   'Add farm records',                  'Daily reports, births, deaths, sales, treatments, milk.',              9,  '{}', true,  true),
  ('edit_records',     'Farm',   'Edit records',                      'Allowed, but every change is shown and saved. Nothing is deleted.',    10, '{}', true,  true),
  ('void_records',     'Farm',   'Cancel (void) a record',            'Needs a reason. The record stays visible, crossed out.',               11, '{manager,worker}', false, false),
  ('assign_tasks',     'Work',   'Give tasks to people',              'The person gets a notice (SMS if no smartphone).',                     12, '{}', true,  false),
  ('verify_tasks',     'Work',   'Confirm that work is done',         'Looks at the photo proof. Cannot confirm their own proof.',            13, '{}', true,  false),
  ('manage_inventory', 'Work',   'Change the equipment list',         'Add items, count stock, give items to people.',                        14, '{}', true,  false),
  ('see_credentials',  'Safety', 'See private documents',             'Farm papers, licences and credentials.',                               15, '{}', false, false),
  ('see_audit',        'Safety', 'See the audit trail',               'Who did what, and when.',                                              16, '{}', false, false);

-- ---------------------------------------------------------------- people
create table public.profiles (
  id uuid primary key references auth.users (id),
  full_name text not null check (length(trim(full_name)) > 0),
  handle text not null unique check (handle ~ '^[a-z0-9_]{2,30}$'),   -- used for @mentions
  email text not null unique,
  phone text,
  role public.app_role not null,
  job_title text,
  has_smartphone boolean not null default true,   -- false: notices are queued as SMS
  wage bigint check (wage is null or wage >= 0),
  started_on date not null default current_date,
  status public.person_status not null default 'active',
  removed_reason text,
  removed_at timestamptz,
  removed_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  edits jsonb not null default '[]',
  constraint removed_has_reason check (status = 'active' or length(trim(coalesce(removed_reason, ''))) > 0)
);

-- Owner-chosen changes to a person's default permissions.
create table public.user_perms (
  user_id uuid not null references public.profiles (id),
  perm text not null references public.permissions (key),
  allowed boolean not null,
  changed_by uuid not null references public.profiles (id),
  changed_at timestamptz not null default now(),
  primary key (user_id, perm)
);

-- Sign-in is invite only: an account becomes a farm member only if its email was invited.
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(trim(email)) and email like '%@%'),
  full_name text not null,
  role public.app_role not null,
  phone text,
  job_title text,
  has_smartphone boolean not null default true,
  wage bigint,
  invited_by uuid references public.profiles (id),   -- null only for the first developer invite below
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_user uuid references public.profiles (id),
  cancelled_at timestamptz
);
create unique index invites_one_open_per_email on public.invites (email) where accepted_at is null and cancelled_at is null;

-- ---------------------------------------------------------------- audit trail + notifications
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid references public.profiles (id),
  action text not null,          -- created | edited | voided | approved | queried | removed | ...
  entity text not null,          -- Person | Money | Livestock | ...
  entity_id text,
  summary text not null
);
create index audit_log_at on public.audit_log (at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  to_user uuid not null references public.profiles (id),
  text text not null,
  target jsonb not null default '{}',   -- where tapping the notice takes you in the app
  sms boolean not null default false,   -- recipient has no smartphone: send as SMS
  sms_sent_at timestamptz,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_inbox on public.notifications (to_user, created_at desc);

-- Audit rows can never be changed or removed, even by database functions.
create function app.forbid_change() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% rows cannot be changed or deleted', tg_table_name using errcode = '42501';
end $$;
create trigger audit_log_append_only before update or delete on public.audit_log for each row execute function app.forbid_change();
create trigger audit_log_no_truncate before truncate on public.audit_log for each statement execute function app.forbid_change();

-- ---------------------------------------------------------------- helpers used by policies and functions
create function app.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and status = 'active'
$$;

create function app.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and status = 'active')
$$;

create function app.is_top(r public.app_role) returns boolean
language sql immutable set search_path = '' as $$ select r in ('developer', 'owner', 'admin') $$;

create function app.role_rank(r public.app_role) returns int
language sql immutable set search_path = '' as $$
  select case r when 'developer' then 5 when 'owner' then 4 when 'admin' then 4 when 'manager' then 2 else 1 end
$$;

-- Does person `uid` have permission `perm`? Top roles have everything; locked permissions are never allowed.
create function app.has_perm(uid uuid, perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when app.is_top(p.role) then true
      when p.role = any (k.locked_roles) then false
      else coalesce(up.allowed, case p.role when 'manager' then k.manager_default else k.worker_default end)
    end
    from public.profiles p
    join public.permissions k on k.key = perm
    left join public.user_perms up on up.user_id = p.id and up.perm = k.key
    where p.id = uid and p.status = 'active'
  ), false)
$$;

create function app.can(perm text) returns boolean
language sql stable security definer set search_path = '' as $$ select app.has_perm(auth.uid(), perm) $$;

-- Stop with a clear message unless the caller has the permission.
create function app.require(perm text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can(perm) then
    raise exception 'You are not allowed to do this (%).', (select label from public.permissions where key = perm) using errcode = '42501';
  end if;
end $$;

create function app.require_member() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_member() then raise exception 'You are not a member of this farm.' using errcode = '42501'; end if;
  return auth.uid();
end $$;

create function app.audit(action text, entity text, entity_id text, summary text) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor, action, entity, entity_id, summary) values (auth.uid(), action, entity, entity_id, summary)
$$;

-- Send a notice to people. People without a smartphone get it flagged for SMS.
create function app.notify(recipients uuid[], body text, target jsonb default '{}') returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (to_user, text, target, sms)
  select p.id, body, target, not p.has_smartphone
  from public.profiles p
  where p.id = any (recipients) and p.status = 'active' and p.id is distinct from auth.uid()
$$;

-- People on the owner side (developer, owner, admin) who are active.
create function app.top_people() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id), '{}') from public.profiles where status = 'active' and app.is_top(role)
$$;

-- Compare old and new values and return the list of changes, for a record's edit history.
-- labels maps a field name to the words people see, e.g. {"qty": "How many"}.
create function app.diff(old_row jsonb, new_row jsonb, labels jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('field', k, 'label', coalesce(labels ->> k, k), 'from', old_row -> k, 'to', new_row -> k) order by k), '[]')
  from jsonb_object_keys(labels) k
  where (old_row -> k) is distinct from (new_row -> k)
$$;

-- One entry for a record's `edits` list.
create function app.edit_entry(changes jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('at', now(), 'by', auth.uid(), 'changes', changes)
$$;

-- ---------------------------------------------------------------- invite-only sign-up
create function app.unique_handle(full_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare base text := left(regexp_replace(lower(split_part(trim(full_name), ' ', 1)), '[^a-z0-9_]', '', 'g'), 24); h text; n int := 1;
begin
  if length(base) < 2 then base := 'member'; end if;
  h := base;
  while exists (select 1 from public.profiles where handle = h) loop n := n + 1; h := base || n; end loop;
  return h;
end $$;

create function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare inv public.invites;
begin
  select * into inv from public.invites
   where email = lower(new.email) and accepted_at is null and cancelled_at is null
   order by created_at desc limit 1;
  if inv.id is null then return new; end if;   -- not invited: the account exists but sees nothing
  insert into public.profiles (id, full_name, handle, email, phone, role, job_title, has_smartphone, wage)
  values (new.id, inv.full_name, app.unique_handle(inv.full_name), lower(new.email), inv.phone, inv.role, inv.job_title, inv.has_smartphone, inv.wage);
  update public.invites set accepted_at = now(), accepted_user = new.id where id = inv.id;
  insert into public.audit_log (actor, action, entity, entity_id, summary)
  values (new.id, 'joined', 'Person', new.id::text, inv.full_name || ' accepted the invite and joined as ' || inv.role || '.');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function app.handle_new_user();

-- The first person: the developer. Everyone else is invited from inside the app.
insert into public.invites (email, full_name, role, job_title) values ('danmclaston@gmail.com', 'Dan McLaston', 'developer', 'Developer');

-- ---------------------------------------------------------------- grants + row level security
alter table public.farm_settings enable row level security;
alter table public.permissions   enable row level security;
alter table public.profiles      enable row level security;
alter table public.user_perms    enable row level security;
alter table public.invites       enable row level security;
alter table public.audit_log     enable row level security;
alter table public.notifications enable row level security;

grant select on public.farm_settings, public.permissions, public.profiles, public.user_perms, public.invites, public.audit_log, public.notifications to authenticated;
grant select, insert, update, delete on public.farm_settings, public.permissions, public.profiles, public.user_perms, public.invites, public.notifications to service_role;
grant select, insert on public.audit_log to service_role;

create policy "members read settings"     on public.farm_settings for select to authenticated using (app.is_member());
create policy "members read permissions"  on public.permissions   for select to authenticated using (app.is_member());
create policy "members read people"       on public.profiles      for select to authenticated using (app.is_member() or id = auth.uid());
create policy "own or access managers read perms" on public.user_perms for select to authenticated using (user_id = auth.uid() or app.can('manage_access'));
create policy "people managers read invites" on public.invites    for select to authenticated using (app.can('manage_people'));
create policy "audit readers"             on public.audit_log     for select to authenticated using (app.can('see_audit'));
create policy "read own notices"          on public.notifications for select to authenticated using (to_user = auth.uid());

-- ---------------------------------------------------------------- people functions (called by the app)
-- Who may act on whom: the developer on anyone; the owner side on everyone below it; others only on lower ranks.
create function app.can_manage(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select t.id <> m.id and (m.role = 'developer' or app.role_rank(t.role) < app.role_rank(m.role) or (app.is_top(m.role) and not app.is_top(t.role)))
    from public.profiles m, public.profiles t
    where m.id = auth.uid() and m.status = 'active' and t.id = target
  ), false)
$$;

-- Which roles the caller may give. Only the developer can make someone an Admin or Owner.
create function app.can_assign(r public.app_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select case app.my_role()
    when 'developer' then r <> 'developer'
    when 'owner' then r in ('manager', 'worker')
    when 'admin' then r in ('manager', 'worker')
    when 'manager' then r = 'worker'
    else false end
$$;

create function public.invite_person(p_email text, p_full_name text, p_role public.app_role, p_phone text default null,
  p_job_title text default null, p_has_smartphone boolean default true, p_wage bigint default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_email text := lower(trim(p_email));
begin
  perform app.require('manage_people');
  if not app.can_assign(p_role) then raise exception 'You cannot give the role "%".', p_role using errcode = '42501'; end if;
  if length(trim(coalesce(p_full_name, ''))) = 0 then raise exception 'Write the person''s name.'; end if;
  if exists (select 1 from public.profiles where email = v_email) then raise exception 'This email already belongs to a farm member.'; end if;
  insert into public.invites (email, full_name, role, phone, job_title, has_smartphone, wage, invited_by)
  values (v_email, trim(p_full_name), p_role, nullif(trim(p_phone), ''), nullif(trim(p_job_title), ''), p_has_smartphone, p_wage, auth.uid())
  returning id into v_id;
  perform app.audit('invited', 'Person', v_id::text, format('Invited %s (%s) as %s.', trim(p_full_name), v_email, p_role));
  return v_id;
end $$;

create function public.cancel_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare inv public.invites;
begin
  perform app.require('manage_people');
  select * into inv from public.invites where id = p_invite and accepted_at is null and cancelled_at is null;
  if inv.id is null then raise exception 'This invite is no longer open.'; end if;
  if not app.can_assign(inv.role) then raise exception 'You cannot cancel this invite.' using errcode = '42501'; end if;
  update public.invites set cancelled_at = now() where id = p_invite;
  perform app.audit('cancelled', 'Invite', p_invite::text, format('Cancelled the invite for %s.', inv.email));
end $$;

create function public.update_person(p_id uuid, p_full_name text, p_phone text, p_job_title text, p_has_smartphone boolean, p_wage bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.profiles; n jsonb; ch jsonb;
begin
  perform app.require_member();
  select * into o from public.profiles where id = p_id;
  if o.id is null then raise exception 'Person not found.'; end if;
  if p_id <> auth.uid() then
    perform app.require('manage_people');
    if not app.can_manage(p_id) then raise exception 'You cannot change this person.' using errcode = '42501'; end if;
  end if;
  n := jsonb_build_object('full_name', trim(p_full_name), 'phone', nullif(trim(p_phone), ''), 'job_title', nullif(trim(p_job_title), ''),
                          'has_smartphone', p_has_smartphone, 'wage', p_wage);
  -- people may fix their own name and phone, but not their own wage or job
  if p_id = auth.uid() and not app.is_top(o.role) then n := n || jsonb_build_object('wage', o.wage, 'job_title', o.job_title); end if;
  ch := app.diff(to_jsonb(o), n, '{"full_name":"Name","phone":"Phone","job_title":"Job","has_smartphone":"Has a smartphone","wage":"Wage"}');
  if jsonb_array_length(ch) = 0 then return; end if;
  update public.profiles set full_name = n ->> 'full_name', phone = n ->> 'phone', job_title = n ->> 'job_title',
    has_smartphone = (n ->> 'has_smartphone')::boolean, wage = (n ->> 'wage')::bigint, edits = edits || app.edit_entry(ch)
  where id = p_id;
  perform app.audit('edited', 'Person', p_id::text, format('Edited %s.', o.full_name));
end $$;

create function public.set_person_role(p_id uuid, p_role public.app_role) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.profiles;
begin
  perform app.require('manage_people');
  select * into o from public.profiles where id = p_id;
  if not app.can_manage(p_id) or not app.can_assign(p_role) then raise exception 'You cannot give this role.' using errcode = '42501'; end if;
  if o.role = p_role then return; end if;
  update public.profiles set role = p_role, edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'role', 'label', 'Role', 'from', o.role, 'to', p_role)))
  where id = p_id;
  delete from public.user_perms where user_id = p_id;   -- a new role starts from that role's defaults
  perform app.audit('changed', 'Person', p_id::text, format('Changed %s from %s to %s.', o.full_name, o.role, p_role));
  perform app.notify(array[p_id], format('Your role is now %s.', p_role), '{"view":"people"}');
end $$;

create function public.remove_person(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.profiles;
begin
  perform app.require('manage_people');
  if not app.can_manage(p_id) then raise exception 'You cannot remove this person.' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Write the reason for removing this person.'; end if;
  select * into o from public.profiles where id = p_id and status = 'active';
  if o.id is null then raise exception 'This person is not active.'; end if;
  update public.profiles set status = 'removed', removed_reason = trim(p_reason), removed_at = now(), removed_by = auth.uid() where id = p_id;
  perform app.audit('removed', 'Person', p_id::text, format('Removed %s. Reason: %s', o.full_name, trim(p_reason)));
end $$;

create function public.reinstate_person(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.profiles;
begin
  perform app.require('manage_people');
  if not app.can_manage(p_id) then raise exception 'You cannot bring back this person.' using errcode = '42501'; end if;
  select * into o from public.profiles where id = p_id and status = 'removed';
  if o.id is null then raise exception 'This person is not removed.'; end if;
  update public.profiles set status = 'active', removed_reason = null, removed_at = null, removed_by = null,
    edits = edits || app.edit_entry(jsonb_build_array(jsonb_build_object('field', 'status', 'label', 'Status', 'from', 'removed: ' || o.removed_reason, 'to', 'active')))
  where id = p_id;
  perform app.audit('reinstated', 'Person', p_id::text, format('Brought back %s.', o.full_name));
end $$;

-- Switch one permission for one person. Locked permissions and top roles cannot be changed.
create function public.set_permission(p_user uuid, p_perm text, p_allowed boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.profiles; k public.permissions;
begin
  perform app.require('manage_access');
  select * into t from public.profiles where id = p_user;
  select * into k from public.permissions where key = p_perm;
  if t.id is null or k.key is null then raise exception 'Person or permission not found.'; end if;
  if app.is_top(t.role) then raise exception 'The owner side always has every permission.'; end if;
  if t.role = any (k.locked_roles) then raise exception '"%" can never be given to a %.', k.label, t.role; end if;
  if not app.can_manage(p_user) then raise exception 'You cannot change this person.' using errcode = '42501'; end if;
  insert into public.user_perms (user_id, perm, allowed, changed_by) values (p_user, p_perm, p_allowed, auth.uid())
  on conflict (user_id, perm) do update set allowed = excluded.allowed, changed_by = excluded.changed_by, changed_at = now();
  perform app.audit('changed', 'Access', p_user::text, format('%s %s: %s.', case when p_allowed then 'Allowed' else 'Blocked' end, t.full_name, k.label));
end $$;

create function public.reset_permissions(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.profiles;
begin
  perform app.require('manage_access');
  if not app.can_manage(p_user) then raise exception 'You cannot change this person.' using errcode = '42501'; end if;
  select * into t from public.profiles where id = p_user;
  delete from public.user_perms where user_id = p_user;
  perform app.audit('changed', 'Access', p_user::text, format('Reset %s to the normal %s permissions.', t.full_name, t.role));
end $$;

create function public.update_farm_settings(p_farm_name text, p_approval_limit bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_top(app.my_role()) then raise exception 'Only the owner side can change farm settings.' using errcode = '42501'; end if;
  update public.farm_settings set farm_name = trim(p_farm_name), approval_limit = p_approval_limit, updated_at = now();
  perform app.audit('changed', 'Settings', null, format('Farm settings: name "%s", approval limit %s.', trim(p_farm_name), coalesce(p_approval_limit::text, 'none')));
end $$;

create function public.mark_notifications_read(p_ids uuid[] default null) returns void
language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now()
  where to_user = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids))
$$;

-- Lock down: functions are not callable by anyone until granted.
revoke execute on all functions in schema public from public, anon;
grant execute on function public.invite_person, public.cancel_invite, public.update_person, public.set_person_role, public.remove_person,
  public.reinstate_person, public.set_permission, public.reset_permissions, public.update_farm_settings, public.mark_notifications_read to authenticated;

revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
