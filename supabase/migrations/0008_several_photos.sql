-- Several photos where there was room for one: a money record can carry every page of a receipt,
-- and a payment confirmed for a worker without a smartphone can carry several proof photos.
-- The old single-photo columns are copied into the new lists, then removed, so there is one place to look.

alter table public.ledger add column receipt_paths text[] not null default '{}';
update public.ledger set receipt_paths = array[receipt_path] where receipt_path is not null;
alter table public.payments add column proxy_photos text[] not null default '{}';
update public.payments set proxy_photos = array[proxy_photo] where proxy_photo is not null;

-- ---------------------------------------------------------------- money
drop function public.add_money(text, text, bigint, date, text, text, text);
drop function public.edit_money(uuid, text, bigint, date, text, text, text);
drop function app.add_ledger(text, text, bigint, date, text, text, text, uuid, uuid);

create function app.add_ledger(p_kind text, p_category text, p_amount bigint, p_date date, p_desc text, p_tx text,
  p_receipts text[] default '{}', p_event uuid default null, p_payment uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_ok boolean; v_limit bigint;
begin
  select approval_limit into v_limit from public.farm_settings;
  v_ok := app.can('approve_finance') or (v_limit is not null and p_amount <= v_limit);
  insert into public.ledger (kind, category, amount, entry_date, description, tx_id, receipt_paths, status, reviewed_by, reviewed_at, event_id, payment_id, created_by)
  values (p_kind, p_category, p_amount, p_date, coalesce(trim(p_desc), ''), coalesce(trim(p_tx), ''), coalesce(p_receipts, '{}'),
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

create function public.add_money(p_kind text, p_category text, p_amount bigint, p_date date, p_desc text, p_tx text, p_receipts text[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('add_finance');
  if p_kind not in ('in', 'out') then raise exception 'Choose money in or money out.'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'The amount must be more than zero.'; end if;
  if p_date > current_date then raise exception 'The date cannot be in the future.'; end if;
  if cardinality(p_receipts) > 10 then raise exception 'Add at most 10 receipt photos.'; end if;
  perform app.check_paths('receipts', p_receipts);
  return app.add_ledger(p_kind, trim(p_category), p_amount, p_date, p_desc, p_tx, p_receipts);
end $$;

-- Photos added while editing join the ones already there; photos are never taken away.
create function public.edit_money(p_id uuid, p_category text, p_amount bigint, p_date date, p_desc text, p_tx text, p_add_receipts text[] default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.ledger; ch jsonb; v_status public.money_status; v_receipts text[];
begin
  select * into o from public.ledger where id = p_id;
  if o.id is null or o.status = 'voided' then raise exception 'Record not found or cancelled.'; end if;
  if o.created_by <> auth.uid() then perform app.require('approve_finance'); else perform app.require('add_finance'); end if;
  if o.event_id is not null or o.payment_id is not null then raise exception 'This record comes from a sale or a payment. Change it there.'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'The amount must be more than zero.'; end if;
  perform app.check_paths('receipts', p_add_receipts);
  v_receipts := o.receipt_paths || coalesce(p_add_receipts, '{}');
  if cardinality(v_receipts) > 10 then raise exception 'A record can have at most 10 receipt photos.'; end if;
  ch := app.diff(to_jsonb(o), jsonb_build_object('category', trim(p_category), 'amount', p_amount, 'entry_date', p_date, 'description', coalesce(trim(p_desc), ''),
                                                 'tx_id', coalesce(trim(p_tx), ''), 'receipt_paths', to_jsonb(v_receipts)),
                 '{"category":"Category","amount":"Amount","entry_date":"Date","description":"Details","tx_id":"Transaction ID","receipt_paths":"Receipt photos"}');
  if jsonb_array_length(ch) = 0 then return; end if;
  v_status := case when app.can('approve_finance') then o.status when o.status in ('approved', 'queried') then 'pending' else o.status end;
  update public.ledger set category = trim(p_category), amount = p_amount, entry_date = p_date, description = coalesce(trim(p_desc), ''), tx_id = coalesce(trim(p_tx), ''),
    receipt_paths = v_receipts, status = v_status, edits = edits || app.edit_entry(ch) where id = p_id;
  perform app.audit('edited', 'Money', p_id::text, format('Edited "%s"%s.', coalesce(nullif(o.description, ''), o.category), case when v_status = 'pending' and o.status <> 'pending' then ' (sent back for a check)' else '' end));
  if v_status = 'pending' and o.status <> 'pending' then
    perform app.notify(app.top_people(), format('A money record was changed and waits for your check: %s.', o.category), jsonb_build_object('view', 'money', 'open', p_id));
  end if;
end $$;

-- ---------------------------------------------------------------- payment proof
drop function public.confirm_payment(uuid, text);
create function public.confirm_payment(p_id uuid, p_proxy_photos text[] default '{}') returns void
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
  update public.payments set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(), confirm_mode = case when v_proxy then 'proxy' else 'self' end,
    proxy_photos = coalesce(p_proxy_photos, '{}') where id = p_id;
  perform app.audit('confirmed', 'Payment', p_id::text, format('%s confirmed receiving UGX %s%s.', w.full_name, to_char(o.amount, 'FM999,999,999,999'),
    case when v_proxy then format(' (confirmed by %s with %s photo%s)', (select full_name from public.profiles where id = auth.uid()),
      cardinality(p_proxy_photos), case when cardinality(p_proxy_photos) = 1 then '' else 's' end) else '' end));
  perform app.notify(array[o.created_by], format('%s confirmed the payment of UGX %s.', w.full_name, to_char(o.amount, 'FM999,999,999,999')), jsonb_build_object('view', 'people', 'tab', 'pay', 'open', p_id));
end $$;

-- ---------------------------------------------------------------- who may open a file
create or replace function app.can_see_file(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member() and case split_part(p_name, '/', 1)
    when 'sick' then true
    when 'reports' then true
    when 'tasks' then true
    when 'sales' then exists (select 1 from public.sale_details sd where sd.photos @> jsonb_build_array(jsonb_build_object('path', p_name)) and app.can_see_sale(sd.event_id))
    when 'docs' then exists (select 1 from public.documents d where d.path = p_name and app.can_see_doc(d))
    when 'chat' then exists (select 1 from public.messages m where m.image_path = p_name and app.in_channel(m.channel_id))
    when 'receipts' then exists (select 1 from public.ledger l where p_name = any (l.receipt_paths) and (app.can('see_finance') or l.created_by = auth.uid()))
    when 'payments' then exists (select 1 from public.payments p where p_name = any (p.proxy_photos)
                                 and (app.can('see_payroll') or p.worker_id = auth.uid() or p.created_by = auth.uid()))
    else false end
$$;

alter table public.ledger drop column receipt_path;
alter table public.payments drop column proxy_photo;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
grant execute on function public.add_money, public.edit_money, public.confirm_payment to authenticated;
