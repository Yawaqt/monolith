-- List builder unit templates ("Wyches with 3 gladiatorial weapons"): size + wargear per datasheet, own rows only (admins while in test)
create table if not exists public.lb_templates (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  faction text not null, key text not null, name text not null,
  data jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
alter table public.lb_templates enable row level security;
create policy lb_templates_own on public.lb_templates for all
  using (user_id = auth.uid() and app_ok('listbuilder','admin')) with check (user_id = auth.uid() and app_ok('listbuilder','admin'));
create index if not exists lb_templates_user on public.lb_templates(user_id, faction);
grant select, insert, update, delete on public.lb_templates to authenticated;
