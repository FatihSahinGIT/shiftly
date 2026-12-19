-- Entfernt bestehende Abholungen ohne Dienst, bevor die Beziehung erzwungen wird.
delete from public.pickup_assignments as pickup
where not exists (
  select 1 from public.shifts as shift
  where shift.date = pickup.date
);

alter table public.pickup_assignments
add constraint pickup_assignments_shift_date_fkey
foreign key (date) references public.shifts(date)
on delete cascade;

notify pgrst, 'reload schema';
