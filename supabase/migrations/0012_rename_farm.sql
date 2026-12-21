-- The farm's new name: OON The Village Farm. It shows on printouts and downloads.
alter table public.farm_settings alter column farm_name set default 'OON The Village Farm';
update public.farm_settings set farm_name = 'OON The Village Farm', updated_at = now() where farm_name = 'NOO Farm';
insert into public.audit_log (actor, action, entity, entity_id, summary)
values (null, 'changed', 'Settings', null, 'The farm was renamed from NOO Farm to OON The Village Farm.');
