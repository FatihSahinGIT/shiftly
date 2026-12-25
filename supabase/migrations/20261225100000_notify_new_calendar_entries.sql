-- The two trigger functions below share the existing authenticated webhook.
-- Only the definer of those functions may invoke this queue helper.
create function public.enqueue_calendar_notification(event jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  webhook_url text;
  signing_key text;
  payload jsonb;
  sent_at text;
  signature text;
  crypto_schema name;
begin
  select decrypted_secret into webhook_url from vault.decrypted_secrets
    where name = 'pickup_webhook_url';
  select decrypted_secret into signing_key from vault.decrypted_secrets
    where name = 'pickup_webhook_secret';
  if webhook_url is null or signing_key is null or length(signing_key) < 32
    or webhook_url !~ '^(https://[a-z0-9-]+[.]supabase[.]co|http://(kong|host[.]docker[.]internal):(8000|54321))/functions/v1/notify-pickup$'
  then
    return;
  end if;

  payload := event || jsonb_build_object(
    'event_id', gen_random_uuid(),
    'occurred_at', statement_timestamp()
  );
  sent_at := floor(extract(epoch from clock_timestamp()))::bigint::text;

  -- pg_net serializes the JSONB as text. Never put the secret in its request queue.
  -- pgcrypto may have been installed in public or extensions by the initial setup.
  select n.nspname into strict crypto_schema
    from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pgcrypto';
  execute format('select encode(%I.hmac($1, $2, ''sha256''::text), ''hex'')', crypto_schema)
    into signature using sent_at || '.' || payload::text, signing_key;

  -- The worker only sees committed requests. Rollback also discards the webhook.
  perform net.http_post(
    url := webhook_url,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'X-Shiftly-Timestamp', sent_at, 'X-Shiftly-Signature', signature),
    body := payload,
    timeout_milliseconds := 20000
  );
exception when others then
  -- A delivery outage must not undo the calendar change.
  raise warning 'calendar notification enqueue failed (%)', sqlstate;
end;
$$;

revoke all on function public.enqueue_calendar_notification(jsonb) from public, anon, authenticated;

-- Preserve the existing pickup payload, actor and no-op rules.
create or replace function public.notify_pickup_assigned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.person is null or (tg_op = 'UPDATE' and old.person is not distinct from new.person) then
    return new;
  end if;

  perform public.enqueue_calendar_notification(jsonb_build_object(
    'event_type', 'pickup.assigned',
    'operation', tg_op,
    'date', to_char(new.date, 'YYYY-MM-DD'),
    'person', new.person,
    'actor_id', new.updated_by,
    'previous_person', case when tg_op = 'UPDATE' then old.person end
  ));
  return new;
end;
$$;

-- An INSERT transition table contains only inserted rows, even for an upsert.
-- The existing insert policies require an admin and created_by = auth.uid().
create function public.notify_calendar_entries_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  entry_count bigint;
  first_day date;
  last_day date;
begin
  if actor is null then return null; end if;
  if tg_table_name = 'shifts' then
    select count(*), min(date), max(date)
      into entry_count, first_day, last_day
      from inserted_entries where created_by = actor;
  else
    select count(*), min(day), max(day)
      into entry_count, first_day, last_day
      from (
        select (start_at at time zone 'Europe/Berlin')::date as day
        from inserted_entries where created_by = actor
      ) as dates;
  end if;
  if entry_count = 0 then return null; end if;

  perform public.enqueue_calendar_notification(jsonb_build_object(
    'event_type', tg_table_name || '.created',
    'actor_id', actor,
    'count', entry_count,
    'first_date', to_char(first_day, 'YYYY-MM-DD'),
    'last_date', to_char(last_day, 'YYYY-MM-DD')
  ));
  return null;
end;
$$;

revoke all on function public.notify_calendar_entries_created() from public, anon, authenticated;

create trigger shifts_notify_created
after insert on public.shifts
referencing new table as inserted_entries
for each statement execute function public.notify_calendar_entries_created();

create trigger appointments_notify_created
after insert on public.appointments
referencing new table as inserted_entries
for each statement execute function public.notify_calendar_entries_created();
