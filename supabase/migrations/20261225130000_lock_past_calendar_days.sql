-- Check both sides of an update to prevent moving entries across the boundary.
create function public.guard_calendar_day()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  today date := (statement_timestamp() at time zone 'Europe/Berlin')::date;
  prior_day date;
  next_day date;
begin
  if tg_table_name = 'appointments' then
    prior_day := (old.start_at at time zone 'Europe/Berlin')::date;
    next_day := (new.start_at at time zone 'Europe/Berlin')::date;
  else
    prior_day := old.date;
    next_day := new.date;
  end if;
  if prior_day < today or next_day < today then
    raise exception 'Vergangene Tage können nicht mehr geändert werden.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.guard_calendar_day() from public, anon, authenticated;

create trigger guard_calendar_day before insert or update or delete on public.shifts
for each row execute function public.guard_calendar_day();

create trigger guard_calendar_day before insert or update or delete on public.pickup_assignments
for each row execute function public.guard_calendar_day();

create trigger guard_calendar_day before insert or update or delete on public.appointments
for each row execute function public.guard_calendar_day();
