-- List builder (MFM): lists saved to the account so they are the same on every device; a list marked "shared" can be read
-- (not changed) by every team member with access to the app. id is the list's own id from the browser.
create table if not exists public.ls_lists (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  id text not null check (length(id) <= 40),
  name text not null default 'Liste' check (length(name) <= 120),
  data jsonb not null default '{}'::jsonb,
  shared boolean not null default false,
  owner_name text,
  updated_at timestamptz not null default now(),
  primary key (user_id, id));
alter table public.ls_lists enable row level security;
drop policy if exists ls_lists_own on public.ls_lists;
create policy ls_lists_own on public.ls_lists for all using (user_id = auth.uid() and public.app_ok('lists', 'team')) with check (user_id = auth.uid() and public.app_ok('lists', 'team'));
drop policy if exists ls_lists_shared on public.ls_lists;
create policy ls_lists_shared on public.ls_lists for select using (shared and public.has_role('team') and public.app_ok('lists', 'team'));
create or replace function public.ls_lists_owner() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  new.user_id := coalesce(auth.uid(), new.user_id);
  select display_name into new.owner_name from public.profiles where id = new.user_id;
  return new;
end $$;
drop trigger if exists ls_lists_owner on public.ls_lists;
create trigger ls_lists_owner before insert or update on public.ls_lists for each row execute function public.ls_lists_owner();
grant select, insert, update, delete on public.ls_lists to authenticated;

-- Deployment planner: army lists saved as text (pasted / dropped lists) so they can be loaded again; shared ones readable by the team
create table if not exists public.dp_lists (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null default 'Liste' check (length(name) <= 120),
  txt text not null check (length(txt) <= 200000),
  fac text,
  shared boolean not null default false,
  owner_name text,
  updated_at timestamptz not null default now());
alter table public.dp_lists enable row level security;
drop policy if exists dp_lists_own on public.dp_lists;
create policy dp_lists_own on public.dp_lists for all using (user_id = auth.uid() and public.app_ok('deploy', 'admin')) with check (user_id = auth.uid() and public.app_ok('deploy', 'admin'));
drop policy if exists dp_lists_shared on public.dp_lists;
create policy dp_lists_shared on public.dp_lists for select using (shared and public.has_role('team') and public.app_ok('deploy', 'admin'));
drop trigger if exists dp_lists_owner on public.dp_lists;
create trigger dp_lists_owner before insert or update on public.dp_lists for each row execute function public.dp_plans_owner();
grant select, insert, update, delete on public.dp_lists to authenticated;
