create type public.pickup_person as enum ('fatih', 'hatice');

create table public.pickup_assignments (
  date date primary key,
  person public.pickup_person not null,
  updated_at timestamptz not null default now(),
  updated_by uuid not null references public.profiles(id) on delete restrict
);

create trigger pickup_assignments_set_updated_at before update on public.pickup_assignments
for each row execute function public.set_updated_at();

create or replace function public.is_family_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'viewer');
$$;

revoke all on function public.is_family_member() from public;
grant execute on function public.is_family_member() to authenticated;

alter table public.pickup_assignments enable row level security;

create policy "authenticated users can read pickup assignments" on public.pickup_assignments
for select to authenticated using (true);

create policy "family members can insert pickup assignments" on public.pickup_assignments
for insert to authenticated
with check (public.is_family_member() and updated_by = auth.uid());

create policy "family members can update pickup assignments" on public.pickup_assignments
for update to authenticated
using (public.is_family_member())
with check (public.is_family_member() and updated_by = auth.uid());

create policy "family members can delete pickup assignments" on public.pickup_assignments
for delete to authenticated using (public.is_family_member());

grant select, insert, update, delete on public.pickup_assignments to authenticated;
