-- Only on a disposable local Supabase database. Never commit the pg_net queue.
begin;
insert into auth.users(id) values
  ('00000000-0000-4000-8000-000000000011'),
  ('00000000-0000-4000-8000-000000000012');
insert into public.profiles(id, username, display_name, role) values
  ('00000000-0000-4000-8000-000000000011', 'calendar_test_admin', 'Mama', 'admin'),
  ('00000000-0000-4000-8000-000000000012', 'calendar_test_viewer', 'Viewer', 'viewer');
insert into public.shifts(date, type, created_by)
  values ('2099-12-01', 'early', '00000000-0000-4000-8000-000000000011');

delete from vault.secrets where name in ('pickup_webhook_url','pickup_webhook_secret');
select vault.create_secret('https://calendar-test.supabase.co/functions/v1/notify-pickup', 'pickup_webhook_url');
select vault.create_secret(repeat('x', 64), 'pickup_webhook_secret');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000011';

-- Existing day outside the range, unsorted new days with gaps.
insert into public.shifts(date, type, created_by) values
  ('2099-12-24','late',auth.uid()), ('2099-12-01','night',auth.uid()),
  ('2099-12-20','early',auth.uid()), ('2099-12-21','night',auth.uid())
  on conflict(date) do update set type = excluded.type;
insert into public.shifts(date, type, created_by) values ('2099-12-24','late',auth.uid())
  on conflict(date) do update set type = excluded.type;
insert into public.shifts(date, type, created_by) values ('2099-12-24','early',auth.uid())
  on conflict(date) do nothing;
update public.shifts set type = 'night' where date = '2099-12-01';
update public.shifts set type = 'late' where date = '2099-12-01';
delete from public.shifts where date = '2099-12-01';
insert into public.shifts(date, type, created_by) values ('2100-01-03','late',auth.uid());

-- Use local start dates even around midnight, during summer and across years.
insert into public.appointments(title, start_at, end_at, created_by) values
  ('Winter', '2099-12-31 23:15Z','2100-01-02 10:00Z',auth.uid()),
  ('Sommer', '2099-06-30 22:30Z','2099-06-30 23:30Z',auth.uid());
insert into public.appointments(title, start_at, end_at, created_by)
  values ('Einzeln', '2099-11-02 13:15Z','2099-11-02 14:15Z',auth.uid());
update public.appointments set title = 'Geändert' where title = 'Einzeln';
delete from public.appointments where title = 'Geändert';

savepoint discard_batch;
insert into public.shifts(date, type, created_by) values ('2099-10-10','late',auth.uid());
rollback to savepoint discard_batch;
do $$
begin
  begin
    insert into public.appointments(title, start_at, end_at, created_by) values
      ('Valid', '2099-12-01 10:00Z','2099-12-01 11:00Z',auth.uid()),
      ('Invalid', '2099-12-01 13:00Z','2099-12-01 11:00Z',auth.uid());
    raise exception 'partial appointment batch accepted';
  exception when check_violation then null;
  end;
  assert not exists (select 1 from public.appointments where title = 'Valid');
  begin
    perform public.enqueue_calendar_notification('{}'::jsonb);
    raise exception 'client may forge notifications';
  exception when insufficient_privilege then null;
  end;
end;
$$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000012';
do $$
begin
  begin
    insert into public.shifts(date, type, created_by) values ('2099-11-11','late',auth.uid());
    raise exception 'viewer saved shifts';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

do $$
declare
  events jsonb[];
  event jsonb;
begin
  select array_agg(convert_from(body,'UTF8')::jsonb order by id) into events
    from net.http_request_queue where url = 'https://calendar-test.supabase.co/functions/v1/notify-pickup';
  assert cardinality(events) = 6;
  assert events[1] @> '{"event_type":"shift.changed","previous_type":"early","type":"night","date":"2099-12-01"}';
  assert events[3] @> '{"event_type":"shift.changed","previous_type":"night","type":"late","date":"2099-12-01"}';
  events := array[events[2],events[4],events[5],events[6]];
  assert cardinality(events) = 4, 'expected exactly four successful insert batches';
  foreach event in array events loop
    assert event->>'actor_id' = '00000000-0000-4000-8000-000000000011';
    assert (event->>'occurred_at')::timestamptz is not null;
    assert (event->>'event_id')::uuid is not null;
    assert not (event ?| array['note','title','start_at','end_at']);
  end loop;
  assert (select count(distinct value->>'event_id') from unnest(events) value) = 4;
  assert events[1] @> '{"event_type":"shifts.created","count":3,"first_date":"2099-12-20","last_date":"2099-12-24"}';
  assert events[2] @> '{"event_type":"shifts.created","count":1,"first_date":"2100-01-03","last_date":"2100-01-03"}';
  assert events[3] @> '{"event_type":"appointments.created","count":2,"first_date":"2099-07-01","last_date":"2100-01-01"}';
  assert events[4] @> '{"event_type":"appointments.created","count":1,"first_date":"2099-11-02","last_date":"2099-11-02"}';
end;
$$;
rollback;
