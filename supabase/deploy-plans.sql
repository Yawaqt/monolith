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

-- Sharing with the team: a plan marked "shared" can be read (not changed) by every team member with access to the planner;
-- owner_name is filled from the profile so the list can show who made it.
alter table public.dp_plans add column if not exists shared boolean not null default false;
alter table public.dp_plans add column if not exists owner_name text;
create or replace function public.dp_plans_owner() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then new.user_id := auth.uid(); end if;
  select display_name into new.owner_name from public.profiles where id = new.user_id;
  return new;
end $$;
drop trigger if exists dp_plans_owner on public.dp_plans;
create trigger dp_plans_owner before insert or update on public.dp_plans for each row execute function public.dp_plans_owner();
drop policy if exists dp_plans_shared on public.dp_plans;
create policy dp_plans_shared on public.dp_plans for select using (shared and public.has_role('team') and public.app_ok('deploy', 'admin'));
