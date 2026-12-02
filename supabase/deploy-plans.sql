-- Deployment planner: saved board states, each account only sees its own; access follows the app settings (app_ok 'deploy').
create table if not exists public.dp_plans (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null default 'Aufstellung' check (length(name) <= 80),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
alter table public.dp_plans enable row level security;
drop policy if exists dp_plans_own on public.dp_plans;
create policy dp_plans_own on public.dp_plans for all using (user_id = auth.uid() and public.app_ok('deploy', 'admin')) with check (user_id = auth.uid() and public.app_ok('deploy', 'admin'));
grant select, insert, update, delete on public.dp_plans to authenticated;
