-- Only on a disposable local Supabase database. Roll back before pg_net can send.
begin;

insert into auth.users(id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003');
insert into public.profiles(id, username, display_name, role) values
  ('00000000-0000-4000-8000-000000000001', 'push_test_admin', 'Mama', 'admin'),
  ('00000000-0000-4000-8000-000000000002', 'fatih', 'Fatih', 'viewer'),
  ('00000000-0000-4000-8000-000000000003', 'hatice', 'Hatice', 'viewer');
insert into public.shifts(date, type, created_by)
  select d::date, 'early', '00000000-0000-4000-8000-000000000001'
  from generate_series(date '2099-12-20', date '2099-12-24', interval '1 day') d;

create function pg_temp.device(endpoint text) returns jsonb language sql as $$
  select jsonb_build_object('endpoint', endpoint, 'keys', jsonb_build_object(
    'p256dh', 'B' || repeat('A', 86), 'auth', repeat('A', 22)));
$$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
insert into public.push_subscriptions(user_id, endpoint, subscription)
  select auth.uid(), url, pg_temp.device(url) from (values
    ('https://web.push.apple.com/device1'), ('https://web.push.apple.com/device2')
  ) t(url);

do $$
declare
  url text := 'https://web.push.apple.com/device1';
  other uuid := '00000000-0000-4000-8000-000000000002';
  invalid jsonb;
begin
  insert into public.push_subscriptions(user_id, endpoint, subscription)
    values (auth.uid(), url, pg_temp.device(url))
    on conflict (endpoint) do update set subscription = excluded.subscription,
      user_id = excluded.user_id, endpoint = excluded.endpoint;
  assert (select count(*) from public.push_subscriptions) = 2;
  begin
    update public.push_subscriptions set user_id = other;
    raise exception 'ownership transfer allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.push_subscriptions(user_id, endpoint, subscription)
      values (other, url || '3', pg_temp.device(url || '3'));
    raise exception 'foreign insert allowed';
  exception when insufficient_privilege then null;
  end;
  foreach invalid in array array['{}'::jsonb, pg_temp.device(url) - 'keys',
    pg_temp.device(url) #- '{keys,auth}', pg_temp.device(url) #- '{keys,p256dh}',
    jsonb_set(pg_temp.device(url), '{keys,auth}', 'null'),
    jsonb_set(pg_temp.device(url), '{keys,p256dh}', '23'),
    pg_temp.device(url || '3')] loop
    begin
      update public.push_subscriptions set subscription = invalid where endpoint = url;
      raise exception 'invalid JSON accepted';
    exception when check_violation then null;
    end;
  end loop;
  begin
    update public.push_subscriptions set endpoint = 'https://localhost/private',
      subscription = pg_temp.device('https://localhost/private') where endpoint = url;
    raise exception 'unexpected host accepted';
  exception when check_violation then null;
  end;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
declare
  url text := 'https://web.push.apple.com/device1';
begin
  assert (select count(*) from public.push_subscriptions) = 0;
  delete from public.push_subscriptions;
  assert not found;
  update public.push_subscriptions set user_id = auth.uid();
  assert not found;
  begin
    insert into public.push_subscriptions(user_id, endpoint, subscription)
      values (auth.uid(), url, pg_temp.device(url))
      on conflict (endpoint) do update set user_id = excluded.user_id;
    raise exception 'foreign endpoint taken over';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
set local role service_role;
do $$
begin
  assert (select count(*) from public.push_subscriptions) >= 2;
  delete from public.push_subscriptions where endpoint = 'https://web.push.apple.com/device2';
  assert found;
end;
$$;
reset role;

delete from vault.secrets where name in ('pickup_webhook_url','pickup_webhook_secret');
select vault.create_secret('https://push-test.supabase.co/functions/v1/notify-pickup', 'pickup_webhook_url');
select vault.create_secret(repeat('x', 64), 'pickup_webhook_secret');

set local role authenticated;
insert into public.pickup_assignments(date, person, updated_by) values ('2099-12-20','fatih',auth.uid());
do $$
begin
  assert exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pickup_assignments'
  );
  begin
    insert into public.pickup_assignments(date, person, updated_by) values ('2099-12-21','hatice',auth.uid());
    raise exception 'Fatih assigned Hatice';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.pickup_assignments set person = 'hatice' where date = '2099-12-20';
    raise exception 'Fatih switched to Hatice';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.pickup_assignments set person = 'hatice',
      updated_by = '00000000-0000-4000-8000-000000000003' where date = '2099-12-20';
    raise exception 'forged actor allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;
update public.pickup_assignments set person = 'fatih', cat_sitting = true where date = '2099-12-20';
-- A later edit from a different account must not change the first event's actor.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
insert into public.pickup_assignments(date, person, cat_sitting, updated_by)
  values ('2099-12-20', 'fatih', false, auth.uid())
  on conflict (date) do update set person = excluded.person, cat_sitting = excluded.cat_sitting,
    updated_by = excluded.updated_by;
do $$
begin
  delete from public.pickup_assignments where date = '2099-12-20';
  assert not found, 'Hatice deleted Fatih';
  begin
    update public.pickup_assignments set person = null, cat_sitting = true where date = '2099-12-20';
    raise exception 'Hatice cleared Fatih';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.pickup_assignments set date = '2099-12-21' where date = '2099-12-20';
    raise exception 'Hatice moved Fatih';
  exception when insufficient_privilege then null;
  end;
end;
$$;
update public.pickup_assignments set updated_at = now() where date = '2099-12-20';
update public.pickup_assignments set person = 'hatice' where date = '2099-12-20';
update public.pickup_assignments set person = null, cat_sitting = true where date = '2099-12-20';
insert into public.pickup_assignments(date, cat_sitting, updated_by) values ('2099-12-21',true,auth.uid());
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
update public.pickup_assignments set person = 'fatih', updated_by = auth.uid() where date = '2099-12-21';
-- A different last editor must not receive the driver's identity.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
update public.pickup_assignments set cat_sitting = false, updated_by = auth.uid() where date = '2099-12-21';
delete from public.pickup_assignments where date = '2099-12-20';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
delete from public.pickup_assignments where date = '2099-12-21';
savepoint before_assignment;
insert into public.pickup_assignments(date, person, updated_by) values ('2099-12-22','fatih',auth.uid());
rollback to savepoint before_assignment;
do $$
begin
  begin
    insert into public.pickup_assignments(date, person, updated_by) values ('2099-12-25','fatih',auth.uid());
    raise exception 'missing shift accepted';
  exception when foreign_key_violation then null;
  end;
end;
$$;
reset role;

do $$
declare
  events jsonb[];
begin
  select array_agg(convert_from(body,'UTF8')::jsonb order by id) into events
    from net.http_request_queue where url = 'https://push-test.supabase.co/functions/v1/notify-pickup';
  assert cardinality(events) = 8;
  assert events[5] @> '{"event_type":"pickup.removed","person":"hatice","date":"2099-12-20","actor_id":"00000000-0000-4000-8000-000000000003"}';
  assert events[8] @> '{"event_type":"pickup.removed","person":"fatih","date":"2099-12-21","actor_id":"00000000-0000-4000-8000-000000000002"}';
  assert events[2] @> '{"event_type":"cat_sitting.assigned","name":"Fatih","date":"2099-12-20"}';
  assert events[4] @> '{"event_type":"cat_sitting.assigned","name":"Hatice","date":"2099-12-20"}';
  assert events[6] @> '{"event_type":"cat_sitting.assigned","name":"Hatice","date":"2099-12-21"}';
  events := array[events[1],events[3],events[7]];
  assert cardinality(events) = 3, 'wrong event count';
  assert events[1] - 'event_id' - 'occurred_at' = '{"event_type":"pickup.assigned","operation":"INSERT","date":"2099-12-20","person":"fatih","actor_id":"00000000-0000-4000-8000-000000000002","previous_person":null}'::jsonb;
  assert (events[1]->>'event_id')::uuid <> (events[2]->>'event_id')::uuid;
  assert (events[1]->>'occurred_at')::timestamptz is not null;
  assert events[2]->>'previous_person' = 'fatih' and events[2]->>'person' = 'hatice';
  assert events[2]->>'actor_id' = '00000000-0000-4000-8000-000000000003';
  assert events[3]->>'operation' = 'UPDATE' and events[3]->>'previous_person' is null;
  assert events[3]->>'actor_id' = '00000000-0000-4000-8000-000000000002';
  assert events[3]->>'person' = 'fatih';
end;
$$;

-- One immutable notification per profile and event, regardless of device count.
set local role service_role;
insert into public.notifications(recipient_id, event_id, title, message)
  select id, '00000000-0000-4000-8000-000000000004', 'Abholung', username
  from public.profiles where username in ('fatih', 'hatice');
insert into public.notifications(recipient_id, event_id, title, message)
  values ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000004','Test','Duplicate')
  on conflict (recipient_id,event_id) do nothing returning recipient_id;
reset role;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  assert (select count(*) from public.notifications) = 1;
  assert (select message = 'fatih' and not is_read from public.notifications);
  update public.notifications set is_read = true where recipient_id <> auth.uid();
  assert not found;
  begin
    update public.notifications set message = 'changed', is_read = true;
    raise exception 'notification content changed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.notifications set recipient_id = '00000000-0000-4000-8000-000000000003', is_read = true;
    raise exception 'notification recipient changed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.notifications(recipient_id, event_id, title, message) values (auth.uid(),gen_random_uuid(),'Test','Fake');
    raise exception 'user created notification';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.notifications;
    raise exception 'user deleted notification';
  exception when insufficient_privilege then null;
  end;
  update public.notifications set is_read = true where recipient_id = auth.uid() and not is_read;
  assert found;
  update public.notifications set is_read = false;
  assert not found;
  assert (select is_read from public.notifications);
end;
$$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
do $$
begin
  assert (select message = 'hatice' and not is_read from public.notifications);
  assert exists (select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications');
end;
$$;
reset role;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';

-- Force an enqueue error inside the trigger. Assignment must still be stored.
create function pg_temp.fail_queue() returns trigger language plpgsql as $$
begin
  raise exception 'test unavailable queue';
end;
$$;
create trigger test_unavailable before insert on net.http_request_queue
for each row execute function pg_temp.fail_queue();
insert into public.pickup_assignments(date, person, updated_by) values ('2099-12-23','fatih',auth.uid());
do $$
begin
  assert exists (select 1 from public.pickup_assignments where date = '2099-12-23');
end;
$$;
rollback;
