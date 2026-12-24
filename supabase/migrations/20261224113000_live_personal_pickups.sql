-- RLS already requires a viewer with updated_by = auth.uid(). Check the
-- resulting row after upsert so a cat-sitting edit can keep another driver.
create function public.check_pickup_person()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.date is distinct from old.date then
      raise exception 'Eine Tagesplanung kann nicht verschoben werden.' using errcode = '42501';
    end if;
    if new.person is not distinct from old.person then
      return new;
    end if;
  elsif new.person is null then
    return new;
  end if;

  -- Taking over a pickup requires the new driver's account. Clearing it
  -- while keeping cat sitting requires the previous driver's account.
  if not exists (
    select 1 from public.profiles
    where id = new.updated_by and username = coalesce(new.person, old.person)::text
  ) then
    raise exception 'Du kannst nur deine eigene Abholung eintragen oder entfernen.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.check_pickup_person() from public, anon, authenticated;
create trigger pickup_assignments_check_person
after insert or update on public.pickup_assignments
for each row execute function public.check_pickup_person();

alter policy "family members can delete pickup assignments" on public.pickup_assignments
using (
  public.is_family_member() and (
    person is null or exists (
      select 1 from public.profiles
      where id = (select auth.uid()) and username = pickup_assignments.person::text
    )
  )
);

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pickup_assignments'
  ) then
    alter publication supabase_realtime add table public.pickup_assignments;
  end if;
end;
$$;
