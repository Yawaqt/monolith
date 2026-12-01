-- List builder (admins, in test): game data synced from Wahapedia (datasheets) and the online Munitorum Field Manual (points),
-- plus each admin's own saved army lists. The game data is only readable by admins and only written by the lb-sync edge function.

create table if not exists public.lb_data (
  key text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.lb_data enable row level security;
drop policy if exists lb_data_read on public.lb_data;
create policy lb_data_read on public.lb_data for select to authenticated using (public.has_role('admin'));

create table if not exists public.lb_lists (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  faction text not null,
  points int not null default 0,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.lb_lists enable row level security;
drop policy if exists lb_lists_own on public.lb_lists;
create policy lb_lists_own on public.lb_lists for all to authenticated
  using (user_id = auth.uid() and public.has_role('admin'))
  with check (user_id = auth.uid() and public.has_role('admin'));
create index if not exists lb_lists_user on public.lb_lists (user_id, updated_at desc);
grant select, insert, update, delete on public.lb_data to service_role;
grant select on public.lb_data to authenticated;
grant select, insert, update, delete on public.lb_lists to authenticated;
