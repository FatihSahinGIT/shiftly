-- A driver can delete the row or clear only the pickup while keeping cat sitting.
create function public.notify_pickup_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if tg_op = 'UPDATE' and new.person is not null then return null; end if;

  -- updated_by can belong to a different person after a cat-sitting edit.
  -- Exclude administrative and cascading deletes of the underlying shift.
  if exists (
    select 1 from public.profiles
    where id = actor and role = 'viewer' and username = old.person::text
  ) then
    perform public.enqueue_calendar_notification(jsonb_build_object(
      'event_type', 'pickup.removed',
      'actor_id', actor,
      'person', old.person,
      'date', to_char(old.date, 'YYYY-MM-DD')
    ));
  end if;
  return null;
end;
$$;

revoke all on function public.notify_pickup_removed() from public, anon, authenticated;

create trigger pickup_assignments_notify_removed
after update or delete on public.pickup_assignments
for each row when (old.person is not null)
execute function public.notify_pickup_removed();
