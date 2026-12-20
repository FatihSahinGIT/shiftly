alter table public.pickup_assignments
alter column person drop not null;

create or replace function public.validate_pickup_cat_sitting()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.person is null and not new.cat_sitting then
    raise exception 'Eine Tagesplanung benötigt eine Abholung oder Katzensitting.';
  end if;

  if new.cat_sitting and not exists (
    select 1 from public.shifts
    where shifts.date = new.date and shifts.type = 'early'
  ) then
    raise exception 'Katzensitting ist nur an einem Frühdienst möglich.';
  end if;

  return new;
end;
$$;

notify pgrst, 'reload schema';
