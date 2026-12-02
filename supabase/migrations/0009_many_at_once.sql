-- Doing the same thing to many records at once: check money records, confirm, give out or cancel jobs,
-- move or archive documents.
-- Each one runs the same single-record step the app already uses, so every rule, edit history, audit line
-- and notification is exactly as if they were done one by one.
-- It is all or nothing: if one record cannot be changed, none are, and the message says which one.

create function app.check_many(p_ids uuid[]) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if cardinality(coalesce(p_ids, '{}')) = 0 then raise exception 'Tick at least one record.'; end if;
  if cardinality(p_ids) > 200 then raise exception 'Choose at most 200 at a time.'; end if;
  if cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x) then raise exception 'A record was ticked twice.'; end if;
end $$;

-- ---------------------------------------------------------------- money
create function public.review_money_many(p_ids uuid[], p_approve boolean, p_note text default '') returns int
language plpgsql security definer set search_path = '' as $$
declare v uuid; i int := 0; n int := cardinality(p_ids); d text;
begin
  perform app.check_many(p_ids);
  foreach v in array p_ids loop
    i := i + 1;
    begin
      perform public.review_money(v, p_approve, p_note);
    exception when others then
      select coalesce(nullif(description, ''), category) into d from public.ledger where id = v;
      raise exception 'Nothing was changed. "%" (% of %): %', coalesce(d, 'a record'), i, n, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- jobs
create function public.verify_tasks_many(p_ids uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare v uuid; i int := 0; n int := cardinality(p_ids); t text;
begin
  perform app.check_many(p_ids);
  foreach v in array p_ids loop
    i := i + 1;
    begin
      perform public.verify_task(v);
    exception when others then
      select title into t from public.tasks where id = v;
      raise exception 'Nothing was changed. "%" (% of %): %', coalesce(t, 'a job'), i, n, sqlerrm;
    end;
  end loop;
  return n;
end $$;

create function public.cancel_tasks_many(p_ids uuid[], p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare v uuid; i int := 0; n int := cardinality(p_ids); t text;
begin
  perform app.check_many(p_ids);
  foreach v in array p_ids loop
    i := i + 1;
    begin
      perform public.cancel_task(v, p_reason);
    exception when others then
      select title into t from public.tasks where id = v;
      raise exception 'Nothing was changed. "%" (% of %): %', coalesce(t, 'a job'), i, n, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- Give many jobs to one person: only the person changes, everything else about each job stays.
create function public.assign_tasks_many(p_ids uuid[], p_assignee uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v uuid; o public.tasks; i int := 0; n int := cardinality(p_ids);
begin
  perform app.check_many(p_ids);
  if not exists (select 1 from public.profiles where id = p_assignee and status = 'active') then raise exception 'Choose someone who is on the farm.'; end if;
  foreach v in array p_ids loop
    i := i + 1;
    select * into o from public.tasks where id = v;
    begin
      if o.id is null then raise exception 'Job not found.'; end if;
      perform public.edit_task(o.id, o.title, o.notes, p_assignee, o.due, o.priority, o.repeat, o.require_proof);
    exception when others then
      raise exception 'Nothing was changed. "%" (% of %): %', coalesce(o.title, 'a job'), i, n, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- documents
create function public.move_documents(p_ids uuid[], p_category text) returns int
language plpgsql security definer set search_path = '' as $$
declare v uuid; o public.documents; i int := 0; n int := cardinality(p_ids);
begin
  perform app.check_many(p_ids);
  if p_category = 'Credentials' and not app.can('see_credentials') then raise exception 'Only people allowed to see private documents can file credentials.' using errcode = '42501'; end if;
  foreach v in array p_ids loop
    i := i + 1;
    select * into o from public.documents where id = v;
    begin
      if o.id is null then raise exception 'Document not found.'; end if;
      -- credentials are always private
      perform public.edit_document(o.id, o.title, p_category, o.section_id, o.private or p_category = 'Credentials', o.note);
    exception when others then
      raise exception 'Nothing was changed. "%" (% of %): %', coalesce(o.title, 'a document'), i, n, sqlerrm;
    end;
  end loop;
  return n;
end $$;

create function public.archive_documents(p_ids uuid[], p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare v uuid; i int := 0; n int := cardinality(p_ids); t text;
begin
  perform app.check_many(p_ids);
  foreach v in array p_ids loop
    i := i + 1;
    begin
      perform public.archive_document(v, p_reason);
    exception when others then
      select title into t from public.documents where id = v;
      raise exception 'Nothing was changed. "%" (% of %): %', coalesce(t, 'a document'), i, n, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- notifications
-- A notice is a message to one person, not a farm record, so they may clear it from their own list.
-- It is kept (cleared_at), never deleted.
alter table public.notifications add column cleared_at timestamptz;
create function public.clear_notifications(p_ids uuid[]) returns int
language sql security definer set search_path = '' as $$
  with done as (
    update public.notifications set cleared_at = now(), read_at = coalesce(read_at, now())
    where to_user = auth.uid() and cleared_at is null and id = any (coalesce(p_ids, '{}')) returning 1)
  select count(*)::int from done
$$;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
grant execute on function public.review_money_many, public.verify_tasks_many, public.cancel_tasks_many, public.assign_tasks_many,
  public.move_documents, public.archive_documents, public.clear_notifications to authenticated;
