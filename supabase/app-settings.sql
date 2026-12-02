-- App management for admins: who sees which app (or nobody), order, own title/description, test badge, and access for single accounts.
create table if not exists public.app_settings (
  key text primary key,
  min text not null default 'team' check (min in ('anon', 'guest', 'team', 'tracker', 'captain', 'admin', 'off')),
  sort int not null default 0,
  title text check (title is null or length(title) <= 60),
  descr text check (descr is null or length(descr) <= 240),
  test boolean not null default false,
  updated_at timestamptz not null default now());
create table if not exists public.app_grants (
  app_key text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (app_key, user_id));
alter table public.app_settings enable row level security;
alter table public.app_grants enable row level security;
drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select using (true);
drop policy if exists app_settings_admin on public.app_settings;
create policy app_settings_admin on public.app_settings for all using (public.has_role('admin')) with check (public.has_role('admin'));
drop policy if exists app_grants_read on public.app_grants;
create policy app_grants_read on public.app_grants for select using (user_id = auth.uid() or public.has_role('admin'));
drop policy if exists app_grants_admin on public.app_grants;
create policy app_grants_admin on public.app_grants for all using (public.has_role('admin')) with check (public.has_role('admin'));
grant select on public.app_settings to anon, authenticated;
grant insert, update, delete on public.app_settings to authenticated;
grant select, insert, delete on public.app_grants to authenticated;

-- may the current user use this app? (admins always; single-account access; otherwise the configured level, or the default)
create or replace function public.app_ok(p_key text, p_default text) returns boolean language plpgsql stable security definer set search_path to 'public' as $$
declare m text;
begin
  if public.has_role('admin') then return true; end if;
  if auth.uid() is not null and exists (select 1 from public.app_grants where app_key = p_key and user_id = auth.uid()) then return true; end if;
  select min into m from public.app_settings where key = p_key; m := coalesce(m, p_default);
  return case m when 'off' then false when 'anon' then true when 'guest' then auth.uid() is not null
    when 'tracker' then public.has_role('team') and public.my_player() is not null else public.has_role(m) end;
end $$;
revoke all on function public.app_ok(text, text) from public;
grant execute on function public.app_ok(text, text) to anon, authenticated;

-- the mission tracker and the list builder follow the app settings
create or replace function public.can_track() returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.app_ok('missions', 'tracker');
$$;
drop policy if exists lb_data_read on public.lb_data;
create policy lb_data_read on public.lb_data for select using (public.app_ok('listbuilder', 'admin'));
drop policy if exists lb_lists_own on public.lb_lists;
create policy lb_lists_own on public.lb_lists for all using (user_id = auth.uid() and public.app_ok('listbuilder', 'admin')) with check (user_id = auth.uid() and public.app_ok('listbuilder', 'admin'));
