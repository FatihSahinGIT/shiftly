-- Capture the actor at write time. Later pickup edits can change updated_by.
create function public.notify_calendar_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  details jsonb;
begin
  if actor is null then return new; end if;
  if tg_table_name = 'pickup_assignments' then
    if not new.cat_sitting or (tg_op = 'UPDATE' and old.cat_sitting)
      or new.updated_by is distinct from actor then return new; end if;
    select jsonb_build_object('event_type', 'cat_sitting.assigned', 'name', display_name)
      into details from public.profiles where id = actor;
    if details is null then return new; end if;
  else
    details := jsonb_build_object('event_type', 'shift.changed',
      'previous_type', old.type, 'type', new.type);
  end if;
  perform public.enqueue_calendar_notification(details || jsonb_build_object(
    'actor_id', actor, 'date', to_char(new.date, 'YYYY-MM-DD')
  ));
  return new;
end;
$$;

revoke all on function public.notify_calendar_change() from public, anon, authenticated;

create trigger cat_sitting_notify_assigned
after insert or update on public.pickup_assignments
for each row when (new.cat_sitting) execute function public.notify_calendar_change();

create trigger shifts_notify_type_changed
after update on public.shifts
for each row when (old.type is distinct from new.type)
execute function public.notify_calendar_change();
