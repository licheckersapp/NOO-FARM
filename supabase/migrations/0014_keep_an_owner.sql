-- The farm must always keep at least one active Owner. Without one, nobody could approve money above the limit,
-- manage the top roles or hand the farm on. This holds for every way a person changes: a new role, removal,
-- or anything added later, because it is checked on the table itself.
create function app.keep_an_owner() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'owner' and old.status = 'active' and (new.role <> 'owner' or new.status <> 'active')
     and not exists (select 1 from public.profiles where role = 'owner' and status = 'active') then
    raise exception '% is the only Owner. Make someone else Owner first.', old.full_name;
  end if;
  return null;
end $$;
create constraint trigger profiles_keep_an_owner after update of role, status on public.profiles
  for each row execute function app.keep_an_owner();
revoke execute on function app.keep_an_owner() from public, anon;
