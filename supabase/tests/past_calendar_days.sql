-- Disposable local database only. Seed rows as if created before midnight.
begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000021');
insert into public.profiles(id, username, display_name, role)
values ('00000000-0000-4000-8000-000000000021', 'fatih', 'Fatih', 'viewer');
alter table public.shifts disable trigger guard_calendar_day;
alter table public.pickup_assignments disable trigger guard_calendar_day;
alter table public.appointments disable trigger guard_calendar_day;
insert into public.shifts(date,type,created_by) values ('2000-01-01','early','00000000-0000-4000-8000-000000000021');
insert into public.pickup_assignments(date,person,updated_by) values ('2000-01-01','fatih','00000000-0000-4000-8000-000000000021');
insert into public.appointments(title,start_at,end_at,created_by)
values ('Past','2000-01-01 09:00Z','2000-01-01 10:00Z','00000000-0000-4000-8000-000000000021');
alter table public.shifts enable trigger guard_calendar_day;
alter table public.pickup_assignments enable trigger guard_calendar_day;
alter table public.appointments enable trigger guard_calendar_day;

do $$
declare
  statement text;
  today date := (now() at time zone 'Europe/Berlin')::date;
  midnight timestamptz;
  owner_id uuid := '00000000-0000-4000-8000-000000000021';
begin
  midnight := today::timestamp at time zone 'Europe/Berlin';
  insert into public.shifts(date,type,created_by) values (today,'early',owner_id);
  update public.shifts set type='late' where date=today;
  insert into public.appointments(title,start_at,end_at,created_by)
    values ('Today',midnight,midnight + interval '1 hour',owner_id);
  foreach statement in array array[
    'update public.shifts set date = current_date + 5 where date = ''2000-01-01''',
    'update public.shifts set date = ''2000-01-02'' where type = ''late''',
    'delete from public.shifts where date = ''2000-01-01''',
    'insert into public.shifts(date,type,created_by) select ''2000-01-02'',type,created_by from public.shifts limit 1',
    'update public.pickup_assignments set cat_sitting = true where date = ''2000-01-01''',
    'delete from public.pickup_assignments where date = ''2000-01-01''',
    'insert into public.pickup_assignments select * from public.pickup_assignments limit 1',
    'update public.appointments set title = ''Changed'' where title = ''Past''',
    'update public.appointments set start_at = start_at - interval ''1 second'' where title = ''Today''',
    'delete from public.appointments where title = ''Past''',
    'insert into public.appointments select * from public.appointments where title = ''Past'''
  ] loop
    begin
      execute statement;
      raise exception 'Past write accepted: %', statement;
    exception when insufficient_privilege then
      assert sqlerrm like 'Vergangene Tage%';
    end;
  end loop;
end;
$$;
rollback;
