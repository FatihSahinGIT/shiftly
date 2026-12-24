create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Keep the host list in sync with notify-pickup/push.ts.
  constraint push_subscriptions_endpoint check (
    octet_length(endpoint) <= 2048
    and endpoint ~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com|[a-z0-9-]+[.]notify[.]windows[.]com)/[A-Za-z0-9_./~:?&=%+-]+$'
  ),
  -- CHECK accepts NULL by default. Missing keys must fail the entire predicate.
  constraint push_subscriptions_valid_data check ((
    octet_length(subscription::text) <= 4096
    and jsonb_typeof(subscription) = 'object'
    and jsonb_typeof(subscription->'endpoint') = 'string'
    and subscription->>'endpoint' = endpoint
    and jsonb_typeof(subscription->'keys') = 'object'
    and jsonb_typeof(subscription->'keys'->'p256dh') = 'string'
    and jsonb_typeof(subscription->'keys'->'auth') = 'string'
    and subscription->'keys'->>'p256dh' ~ '^B[A-P][A-Za-z0-9_-]{85}$'
    and subscription->'keys'->>'auth' ~ '^[A-Za-z0-9_-]{22}$'
  ) is true)
);

create index push_subscriptions_user_id_idx on public.push_subscriptions(user_id);

create trigger push_subscriptions_set_updated_at before update on public.push_subscriptions
for each row execute function public.set_updated_at();

alter table public.push_subscriptions enable row level security;

create policy "Users can read own subscriptions" on public.push_subscriptions
for select to authenticated using ((select auth.uid()) = user_id);

create policy "Users can insert own subscriptions" on public.push_subscriptions
for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Users can update own subscriptions" on public.push_subscriptions
for update to authenticated using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete own subscriptions" on public.push_subscriptions
for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.push_subscriptions from public, anon, authenticated, service_role;
grant select, delete, insert (user_id, endpoint, subscription),
  update (user_id, endpoint, subscription) on public.push_subscriptions to authenticated;
grant select, delete on public.push_subscriptions to service_role;
grant select on public.profiles, public.shifts, public.pickup_assignments to service_role;

notify pgrst, 'reload schema';
