-- Shared mission tracker games: both players see and change the same game state live.
-- The owner (an admin using the mission tracker) creates a game; the opponent joins with the secret link / QR code
-- (no account needed) or is invited by account. Everything goes through the functions below, which check the token.

create table if not exists public.mission_games (
  id bigint generated always as identity primary key,
  token text not null unique default replace(replace(encode(extensions.gen_random_bytes(18), 'base64'), '/', '_'), '+', '-'),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  guest uuid references public.profiles(id) on delete set null,
  state jsonb not null default '{}'::jsonb,
  version int not null default 1,
  seen_a timestamptz, seen_b timestamptz,
  ended boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.mission_games enable row level security; -- no policies: only the functions below touch it
create index if not exists mission_games_guest on public.mission_games (guest, updated_at desc);

-- start a shared game (admins: the mission tracker is admin-only for now)
create or replace function public.mg_create(p_state jsonb, p_guest uuid default null) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.has_role('admin') then raise exception 'Nur für Admins'; end if;
  insert into public.mission_games (state, guest) values (coalesce(p_state, '{}'::jsonb), p_guest) returning token into t;
  return t;
end $$;

-- invite / change the invited account
create or replace function public.mg_invite(p_token text, p_guest uuid) returns void
language sql security definer set search_path = public as $$
  update public.mission_games set guest = p_guest, updated_at = now() where token = p_token and owner = auth.uid();
$$;

-- read the game if it changed since p_since; p_side ('a' owner, 'b' opponent) marks who is online
create or replace function public.mg_pull(p_token text, p_since int default 0, p_side text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g public.mission_games;
begin
  update public.mission_games set seen_a = case when p_side = 'a' then now() else seen_a end, seen_b = case when p_side = 'b' then now() else seen_b end
    where token = p_token returning * into g;
  if g.id is null then return jsonb_build_object('missing', true); end if;
  return jsonb_build_object('version', g.version, 'ended', g.ended,
    'state', case when g.version > coalesce(p_since, 0) then g.state else null end,
    'online_a', g.seen_a > now() - interval '12 seconds', 'online_b', g.seen_b > now() - interval '12 seconds',
    'owner_name', (select display_name from public.profiles where id = g.owner),
    'guest_name', (select display_name from public.profiles where id = g.guest),
    'is_owner', g.owner = auth.uid());
end $$;

-- write the game; only if nobody else wrote since p_base (otherwise the caller merges and tries again)
create or replace function public.mg_push(p_token text, p_state jsonb, p_base int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g public.mission_games;
begin
  if p_state is null or pg_column_size(p_state) > 200000 then raise exception 'state too large'; end if;
  update public.mission_games set state = p_state, version = version + 1, updated_at = now()
    where token = p_token and version = p_base and not ended returning * into g;
  if g.id is not null then return jsonb_build_object('ok', true, 'version', g.version); end if;
  select * into g from public.mission_games where token = p_token;
  if g.id is null then return jsonb_build_object('ok', false, 'missing', true); end if;
  return jsonb_build_object('ok', false, 'version', g.version, 'state', g.state, 'ended', g.ended);
end $$;

-- end the shared game (owner)
create or replace function public.mg_end(p_token text) returns void
language sql security definer set search_path = public as $$
  update public.mission_games set ended = true, updated_at = now() where token = p_token and owner = auth.uid();
$$;

-- games I was invited to (last 12 hours)
create or replace function public.mg_mine() returns table (token text, owner_name text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select g.token, p.display_name, g.updated_at from public.mission_games g join public.profiles p on p.id = g.owner
  where g.guest = auth.uid() and not g.ended and g.updated_at > now() - interval '12 hours' order by g.updated_at desc;
$$;

-- accounts to invite (admins)
create or replace function public.mg_people() returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select id, display_name from public.profiles where public.has_role('admin') and id <> auth.uid() and display_name is not null order by display_name;
$$;

-- mission card texts (from the list builder sync): admins, or anyone holding a game link
create or replace function public.mission_texts(p_token text default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select data from public.lb_data where key = 'missions'
    and (public.has_role('admin') or exists (select 1 from public.mission_games where token = p_token and not ended));
$$;

revoke all on function public.mg_create(jsonb, uuid), public.mg_invite(text, uuid), public.mg_pull(text, int, text), public.mg_push(text, jsonb, int), public.mg_end(text), public.mg_mine(), public.mg_people(), public.mission_texts(text) from public;
grant execute on function public.mg_pull(text, int, text), public.mg_push(text, jsonb, int), public.mission_texts(text) to anon, authenticated;
grant execute on function public.mg_create(jsonb, uuid), public.mg_invite(text, uuid), public.mg_end(text), public.mg_mine(), public.mg_people() to authenticated;

-- the owner's current game (so the tracker continues on any device of the same account)
create or replace function public.mg_current() returns text
language sql stable security definer set search_path = public as $$
  select token from public.mission_games where owner = auth.uid() and not ended order by updated_at desc limit 1;
$$;
-- new secret link for the same game (cuts off whoever had the old link / invite)
create or replace function public.mg_rotate(p_token text) returns text
language plpgsql security definer set search_path = public as $$
declare t text := replace(replace(encode(extensions.gen_random_bytes(18), 'base64'), '/', '_'), '+', '-');
begin
  update public.mission_games set token = t, guest = null, updated_at = now() where token = p_token and owner = auth.uid();
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  return t;
end $$;
revoke all on function public.mg_current(), public.mg_rotate(text) from public;
grant execute on function public.mg_current(), public.mg_rotate(text) to authenticated;

-- card texts + terrain layouts for the tracker (admins, or anyone holding a game link)
create or replace function public.mission_texts(p_token text default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select data from public.lb_data where key = 'missions'), '{}'::jsonb)
         || jsonb_build_object('layouts', (select data from public.lb_data where key = 'layouts'))
  where public.has_role('admin') or exists (select 1 from public.mission_games where token = p_token and not ended);
$$;
