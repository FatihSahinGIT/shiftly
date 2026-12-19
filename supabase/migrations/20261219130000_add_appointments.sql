create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  start_at timestamptz not null,
  end_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references public.profiles(id) on delete restrict,
  constraint appointments_valid_period check (end_at > start_at)
);

create index appointments_period_idx on public.appointments (start_at, end_at);

create trigger appointments_set_updated_at before update on public.appointments
for each row execute function public.set_updated_at();

alter table public.appointments enable row level security;

create policy "authenticated users can read appointments" on public.appointments
for select to authenticated using (true);

create policy "admins can insert appointments" on public.appointments
for insert to authenticated
with check (public.is_admin() and created_by = auth.uid());

create policy "admins can update appointments" on public.appointments
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "admins can delete appointments" on public.appointments
for delete to authenticated using (public.is_admin());

grant select, insert, update, delete on public.appointments to authenticated;

notify pgrst, 'reload schema';
