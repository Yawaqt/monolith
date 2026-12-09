-- Current Munitorum Field Manual points per faction (filled by the mfm-ingest function, see tools/mfm). Readable when signed in.
create table if not exists public.mfm_factions (slug text primary key, name text not null, version text, data jsonb not null default '{}'::jsonb, fetched_at timestamptz not null default now());
alter table public.mfm_factions enable row level security;
drop policy if exists mfm_factions_read on public.mfm_factions;
create policy mfm_factions_read on public.mfm_factions for select using (auth.uid() is not null);
grant select on public.mfm_factions to authenticated; grant all on public.mfm_factions to service_role;
-- the ingest token lives in lb_settings (key mfm_token); the app is registered in app_settings (key lists, min team)
