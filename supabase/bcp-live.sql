-- Public BCP live tracker (applied 3 Dec 2026). Edge function bcp-live (verify_jwt off) reads these with the service role.
create table if not exists public.bcp_trackers (event_id text primary key check (event_id ~ '^[A-Za-z0-9]{6,20}$'), title text, names text[] not null default '{}', created_at timestamptz not null default now());
create table if not exists public.bcp_live (event_id text primary key, data jsonb, fetched_at timestamptz);
alter table public.bcp_trackers enable row level security;
alter table public.bcp_live enable row level security;
create policy bcp_trackers_admin on public.bcp_trackers for all to authenticated using (public.has_role('captain')) with check (public.has_role('captain'));
grant select, insert, update on public.bcp_trackers, public.bcp_live to service_role;
grant select, insert, update, delete on public.bcp_trackers to authenticated;
-- add or change a tracker:
-- insert into public.bcp_trackers (event_id, title, names) values ('<id>', null, array['Name 1','Name 2']) on conflict (event_id) do update set names = excluded.names;
-- friends: tracker for friends of the team (not our players) – wording on banner and page
alter table public.bcp_trackers add column if not exists friends boolean not null default false;
-- global ranking per tracker (e.g. Warhammer Global Rankings 2026 = BYaaUfKum7z0), cached daily in bcp_ranks
alter table public.bcp_trackers add column if not exists rank_league text;
create table if not exists public.bcp_ranks (league_id text primary key, name text, data jsonb, fetched_at timestamptz);
alter table public.bcp_ranks enable row level security;
grant select, insert, update on public.bcp_ranks to service_role;
