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

-- weekly automatic update (Monday ~04:17–04:41 Vienna winter time): the sync function checks this key (only the service role can read it)
create extension if not exists pg_cron;
create table if not exists public.lb_settings (key text primary key, value text not null);
alter table public.lb_settings enable row level security;
revoke all on public.lb_settings from anon, authenticated;
grant select on public.lb_settings to service_role;
insert into public.lb_settings (key, value) values ('sync_key', encode(extensions.gen_random_bytes(24), 'hex')) on conflict (key) do nothing;
select cron.schedule('lb-sync-' || s, m || ' 3 * * 1', format($c$select net.http_post('https://xzovnbxwykzjibiqoueb.supabase.co/functions/v1/lb-sync', '{"source":"%s"}'::jsonb, '{}'::jsonb, jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.lb_settings where key='sync_key')), 150000)$c$, s))
from (values ('wahapedia', 17), ('mfm', 27), ('missions', 37), ('layouts', 41)) v(s, m);

-- 2026-12-02: datasheets/points now come from 40kdc (static files assets/data/kdc, built weekly by .github/workflows/kdc.yml).
-- The Wahapedia and MFM cron jobs were removed:  select cron.unschedule('lb-sync-wahapedia'); select cron.unschedule('lb-sync-mfm');
