-- The existing AFTER trigger keeps calling this function. Preserve the actor
-- even when another account subsequently updates only cat_sitting.
create or replace function public.notify_pickup_assigned()
returns trigger
language plpgsql
security definer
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
  if new.person is null or (tg_op = 'UPDATE' and old.person is not distinct from new.person) then
    return new;
  end if;

  select decrypted_secret into webhook_url from vault.decrypted_secrets
    where name = 'pickup_webhook_url';
  select decrypted_secret into signing_key from vault.decrypted_secrets
    where name = 'pickup_webhook_secret';
  if webhook_url is null or signing_key is null or length(signing_key) < 32
    or webhook_url !~ '^(https://[a-z0-9-]+[.]supabase[.]co|http://(kong|host[.]docker[.]internal):(8000|54321))/functions/v1/notify-pickup$'
  then
    return new;
  end if;

  payload := jsonb_build_object(
    'event_type', 'pickup.assigned',
    'operation', tg_op,
    'date', to_char(new.date, 'YYYY-MM-DD'),
    'person', new.person,
    -- RLS checks updated_by against auth.uid(). Capture it before any later edits.
    'actor_id', new.updated_by,
    'previous_person', case when tg_op = 'UPDATE' then old.person end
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
  return new;
exception when others then
  -- Keep the assignment even if Vault or the queue is unavailable.
  raise warning 'pickup.assigned enqueue failed (%)', sqlstate;
  return new;
end;
$$;

revoke all on function public.notify_pickup_assigned() from public, anon, authenticated;
