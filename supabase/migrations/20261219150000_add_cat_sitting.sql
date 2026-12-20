alter table public.pickup_assignments
add column cat_sitting boolean not null default false;

create or replace function public.validate_pickup_cat_sitting()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.cat_sitting and not exists (
    select 1 from public.shifts
    where shifts.date = new.date and shifts.type = 'early'
  ) then
    raise exception 'Katzensitting ist nur an einem Frühdienst möglich.';
  end if;

  return new;
end;
$$;

create trigger pickup_assignments_validate_cat_sitting
before insert or update on public.pickup_assignments
for each row execute function public.validate_pickup_cat_sitting();

notify pgrst, 'reload schema';
