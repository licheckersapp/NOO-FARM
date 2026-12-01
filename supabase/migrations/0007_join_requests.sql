-- Asking to join.
-- Someone who signs in without an invite is no longer just turned away: their sign-in becomes a request.
-- People who may manage people see the request (email and Google name), and approve it with a role, or decline it.
-- Until then the person is not a member and sees no farm data. Invites still work and skip the wait.

create table public.join_requests (
  user_id uuid primary key references auth.users (id),
  email text not null check (email = lower(trim(email))),
  google_name text,
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  reason text,   -- why it was declined; kept for the records, never shown to the person
  check ((status = 'pending') = (decided_at is null))
);
create index join_requests_pending on public.join_requests (requested_at desc) where status = 'pending';

alter table public.join_requests enable row level security;
grant select on public.join_requests to authenticated;
grant select, insert, update, delete on public.join_requests to service_role;
create policy "people managers read join requests" on public.join_requests for select to authenticated using (app.can('manage_people'));
-- The person may see only their own request, so the app can tell them whether they are still waiting.
create policy "a person reads their own join request" on public.join_requests for select to authenticated using (user_id = auth.uid());

-- Everyone who can approve a request right now.
create function app.people_managers() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id), '{}') from public.profiles where status = 'active' and app.has_perm(id, 'manage_people')
$$;

-- One place that turns an account into a farm member, used by an invite and by an approved request.
create function app.add_member(p_user uuid, p_email text, p_name text, p_role public.app_role, p_phone text,
  p_job_title text, p_has_smartphone boolean, p_wage bigint) returns void
language sql security definer set search_path = '' as $$
  insert into public.profiles (id, full_name, handle, email, phone, role, job_title, has_smartphone, wage)
  values (p_user, p_name, app.unique_handle(p_name), lower(p_email), p_phone, p_role, p_job_title, coalesce(p_has_smartphone, true), p_wage)
$$;

-- The name to start with until the person confirms their own: the inviter's label, then Google's name, then the email.
create function app.first_name_for(p_label text, p_meta jsonb, p_email text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(trim(p_label), ''), nullif(trim(p_meta ->> 'full_name'), ''), nullif(trim(p_meta ->> 'name'), ''), split_part(p_email, '@', 1))
$$;

create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare inv public.invites; v_email text := lower(new.email);
begin
  select * into inv from public.invites
   where email = v_email and accepted_at is null and cancelled_at is null
   order by created_at desc limit 1;
  if inv.id is null then
    -- not invited: ask to join, and tell the people who can approve
    insert into public.join_requests (user_id, email, google_name)
    values (new.id, v_email, app.first_name_for(null, new.raw_user_meta_data, v_email))
    on conflict (user_id) do nothing;
    perform app.notify(app.people_managers(), format('%s asked to join the farm. Approve or decline under People.', v_email), '{"view":"people"}');
    insert into public.audit_log (actor, action, entity, entity_id, summary)
    values (null, 'asked to join', 'Person', new.id::text, format('%s signed in without an invite and asked to join.', v_email));
    return new;
  end if;
  perform app.add_member(new.id, v_email, app.first_name_for(inv.full_name, new.raw_user_meta_data, v_email), inv.role, inv.phone, inv.job_title, inv.has_smartphone, inv.wage);
  update public.invites set accepted_at = now(), accepted_user = new.id where id = inv.id;
  insert into public.audit_log (actor, action, entity, entity_id, summary)
  values (new.id, 'joined', 'Person', new.id::text, format('%s accepted the invite and joined as %s.', v_email, inv.role));
  return new;
end $$;

create function public.approve_join(p_user uuid, p_role public.app_role, p_job_title text default null,
  p_has_smartphone boolean default true, p_wage bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.join_requests;
begin
  perform app.require('manage_people');
  if not app.can_assign(p_role) then raise exception 'You cannot give the role "%".', p_role using errcode = '42501'; end if;
  select * into r from public.join_requests where user_id = p_user for update;
  if r.user_id is null then raise exception 'This request was not found.'; end if;
  if r.status = 'approved' or exists (select 1 from public.profiles where id = p_user) then raise exception 'This person is already on the farm.'; end if;
  perform app.add_member(p_user, r.email, r.google_name, p_role, null, nullif(trim(p_job_title), ''), p_has_smartphone, p_wage);
  update public.join_requests set status = 'approved', decided_by = auth.uid(), decided_at = now() where user_id = p_user;
  update public.invites set cancelled_at = now() where email = r.email and accepted_at is null and cancelled_at is null;
  perform app.audit('approved', 'Person', p_user::text, format('Approved %s to join as %s.', r.email, p_role));
  perform app.notify(array[p_user], 'Welcome to the farm. Please confirm your name and phone.', '{"view":"home"}');
end $$;

create function public.decline_join(p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.join_requests;
begin
  perform app.require('manage_people');
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Write why you are declining. Only farm managers see it.'; end if;
  select * into r from public.join_requests where user_id = p_user for update;
  if r.user_id is null or r.status <> 'pending' then raise exception 'This request is no longer waiting.'; end if;
  update public.join_requests set status = 'declined', decided_by = auth.uid(), decided_at = now(), reason = trim(p_reason) where user_id = p_user;
  perform app.audit('declined', 'Person', p_user::text, format('Declined %s: %s', r.email, trim(p_reason)));
end $$;

-- Changed mind after declining: the request waits again, and can be approved.
create function public.reopen_join(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.join_requests;
begin
  perform app.require('manage_people');
  select * into r from public.join_requests where user_id = p_user for update;
  if r.user_id is null or r.status <> 'declined' then raise exception 'Only a declined request can be looked at again.'; end if;
  update public.join_requests set status = 'pending', decided_by = null, decided_at = null where user_id = p_user;
  perform app.audit('reopened', 'Person', p_user::text, format('Looked again at the request from %s.', r.email));
end $$;

-- An invite cannot reach someone who already signed in (their account exists), so point to the request instead.
create or replace function public.invite_person(p_email text, p_role public.app_role, p_label text default null, p_job_title text default null,
  p_has_smartphone boolean default true, p_wage bigint default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_email text := lower(trim(p_email));
begin
  perform app.require('manage_people');
  if not app.can_assign(p_role) then raise exception 'You cannot give the role "%".', p_role using errcode = '42501'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Write a valid email address.'; end if;
  if exists (select 1 from public.profiles where email = v_email) then raise exception 'This email already belongs to a farm member.'; end if;
  if exists (select 1 from public.join_requests where email = v_email and status <> 'approved') then
    raise exception 'This person already signed in and asked to join. Approve them under “Asking to join”.';
  end if;
  if exists (select 1 from public.invites where email = v_email and accepted_at is null and cancelled_at is null) then raise exception 'This email is already invited.'; end if;
  insert into public.invites (email, full_name, role, job_title, has_smartphone, wage, invited_by)
  values (v_email, nullif(trim(p_label), ''), p_role, nullif(trim(p_job_title), ''), p_has_smartphone, p_wage, auth.uid())
  returning id into v_id;
  perform app.audit('invited', 'Person', v_id::text, format('Invited %s as %s.', v_email, p_role));
  return v_id;
end $$;

-- People who signed in without an invite before this change become requests now.
insert into public.join_requests (user_id, email, google_name, requested_at)
select u.id, lower(u.email), app.first_name_for(null, u.raw_user_meta_data, lower(u.email)), u.created_at
from auth.users u
where u.email is not null and not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (user_id) do nothing;

do $$ begin
  alter publication supabase_realtime add table public.join_requests;
exception when undefined_object or duplicate_object then null; end $$;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
grant execute on function public.approve_join, public.decline_join, public.reopen_join, public.invite_person to authenticated;
