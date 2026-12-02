-- Entries made with no signal.
-- The app keeps a new entry on the phone and sends it later. A weak signal can drop the answer after the farm's
-- database already saved the entry; sending again must not save it twice (two money records for one purchase).
-- So every entry carries a reference made on the phone, and replay() runs it at most once per reference:
-- a second send with the same reference gets the first answer back and changes nothing.
--
-- Only new entries can wait offline (a purchase, milk, a report, a sick animal, job proof, a message…).
-- Checking, editing and cancelling need the current state of the record, so they need a connection.

create table app.replayed (
  ref uuid primary key,
  user_id uuid not null references public.profiles (id),
  fn text not null,
  result jsonb,
  at timestamptz not null default now()
);

create function app.offline_fns() returns text[] language sql immutable set search_path = '' as $$
  select array['add_money', 'save_milk', 'add_daily_report', 'add_livestock_event', 'add_sick_case', 'update_sick_case',
               'submit_task_proof', 'issue_item', 'return_item', 'mark_health_done', 'send_message', 'add_document',
               'create_task', 'record_payment']
$$;

create function public.replay(p_ref uuid, p_fn text, p_args jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_prev app.replayed; p pg_proc; v_names text[]; v_types text[]; v_parts text[] := '{}'; v_call text; v_res jsonb;
begin
  perform app.require_member();
  if p_ref is null then raise exception 'The entry has no reference.'; end if;
  if not p_fn = any (app.offline_fns()) then raise exception 'This kind of change cannot wait offline. Please do it when you are online.'; end if;
  if jsonb_typeof(coalesce(p_args, '{}')) <> 'object' then raise exception 'The entry is damaged. Please make it again.'; end if;

  -- already sent: hand back the first answer
  select * into v_prev from app.replayed where ref = p_ref;
  if v_prev.ref is not null then
    if v_prev.user_id <> auth.uid() then raise exception 'This entry belongs to someone else.' using errcode = '42501'; end if;
    return v_prev.result;
  end if;

  select pr.* into p from pg_proc pr join pg_namespace n on n.oid = pr.pronamespace where n.nspname = 'public' and pr.proname = p_fn;
  select array_agg(nm order by i), array_agg(format_type(t, null) order by i) into v_names, v_types
  from unnest(p.proargnames[1:p.pronargs], p.proargtypes::oid[]) with ordinality u(nm, t, i);

  -- pass only the values the app sent (by name), each turned into the type the step expects; the rest keep their defaults
  if exists (select 1 from jsonb_object_keys(coalesce(p_args, '{}')) k where not k = any (v_names)) then
    raise exception 'The entry is damaged. Please make it again.';
  end if;
  for i in 1 .. coalesce(array_length(v_names, 1), 0) loop
    continue when not p_args ? v_names[i];
    v_parts := v_parts || format('%I => %s', v_names[i], case
      when v_types[i] like '%[]' then format('(select array_agg(x order by o) from jsonb_array_elements_text($1 -> %L) with ordinality e(x, o))::%s', v_names[i], v_types[i])
      else format('($1 ->> %L)::%s', v_names[i], v_types[i]) end);
  end loop;
  v_call := format('public.%I(%s)', p_fn, array_to_string(v_parts, ', '));

  if p.prorettype = 'void'::regtype then
    execute 'select ' || v_call using p_args;
  else
    execute format('select to_jsonb(%s)', v_call) into v_res using p_args;
  end if;
  insert into app.replayed (ref, user_id, fn, result) values (p_ref, auth.uid(), p_fn, v_res);
  return v_res;
end $$;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
grant execute on function public.replay to authenticated;
