-- Several tracker games per account (open / finished), game types, own tournaments, link to the match history.
-- meta is private to the owner (never sent through the opponent's game link): kind, tournament, team tournament link.

alter table public.mission_games add column if not exists meta jsonb not null default '{}'::jsonb;
alter table public.mission_games add column if not exists done boolean not null default false;
alter table public.mission_games add column if not exists done_at timestamptz;
alter table public.mission_games add column if not exists history_id bigint;

create table if not exists public.tournaments (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  rounds int not null default 3 check (rounds between 1 and 12),
  created_at timestamptz not null default now()
);
alter table public.tournaments enable row level security;
drop policy if exists tournaments_own on public.tournaments;
create policy tournaments_own on public.tournaments for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.tournaments to authenticated;

alter table public.personal_games add column if not exists mission_game_id bigint references public.mission_games(id) on delete set null;
alter table public.personal_games add column if not exists meta jsonb;

-- create with meta
drop function if exists public.mg_create(jsonb, uuid);
create or replace function public.mg_create(p_state jsonb, p_guest uuid default null, p_meta jsonb default '{}'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.has_role('admin') then raise exception 'Nur für Admins'; end if;
  insert into public.mission_games (state, guest, meta) values (coalesce(p_state, '{}'::jsonb), p_guest, coalesce(p_meta, '{}'::jsonb)) returning token into t;
  return t;
end $$;

-- the newest open game
create or replace function public.mg_current() returns text
language sql stable security definer set search_path = public as $$
  select token from public.mission_games where owner = auth.uid() and not ended and not done order by updated_at desc limit 1;
$$;

-- my games (open and finished)
create or replace function public.mg_list() returns table (id bigint, token text, state jsonb, meta jsonb, done boolean, done_at timestamptz, history_id bigint, created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select id, token, state, meta, done, done_at, history_id, created_at, updated_at from public.mission_games
  where owner = auth.uid() and not ended order by done, updated_at desc limit 100;
$$;

-- one game for the match history detail view (owner only)
create or replace function public.mg_view(p_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'state', state, 'meta', meta, 'done', done, 'done_at', done_at, 'created_at', created_at)
  from public.mission_games where id = p_id and owner = auth.uid();
$$;

create or replace function public.mg_set_meta(p_token text, p_meta jsonb) returns void
language sql security definer set search_path = public as $$
  update public.mission_games set meta = coalesce(p_meta, '{}'::jsonb), updated_at = now() where token = p_token and owner = auth.uid();
$$;

-- finish / reopen; remembers the match history entry
create or replace function public.mg_finish(p_token text, p_done boolean, p_history bigint default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare i bigint;
begin
  update public.mission_games set done = p_done, done_at = case when p_done then now() else null end, history_id = coalesce(p_history, history_id), updated_at = now()
    where token = p_token and owner = auth.uid() returning id into i;
  return i;
end $$;

-- delete one of my games (not the match history entry)
create or replace function public.mg_delete(p_token text) returns void
language sql security definer set search_path = public as $$
  update public.mission_games set ended = true, updated_at = now() where token = p_token and owner = auth.uid();
$$;

revoke all on function public.mg_create(jsonb, uuid, jsonb), public.mg_list(), public.mg_view(bigint), public.mg_set_meta(text, jsonb), public.mg_finish(text, boolean, bigint), public.mg_delete(text) from public;
grant execute on function public.mg_create(jsonb, uuid, jsonb), public.mg_list(), public.mg_view(bigint), public.mg_set_meta(text, jsonb), public.mg_finish(text, boolean, bigint), public.mg_delete(text) to authenticated;

-- match history: training and team tournaments too
alter table public.personal_games drop constraint if exists personal_games_kind_check;
alter table public.personal_games add constraint personal_games_kind_check check (kind in ('Casual', 'Tournament', 'Training', 'Team Tournament'));

-- anonymous statistics: a tracker game that also went into the team match log (or a team tournament game, which reaches
-- the match log through the team tournament) is counted only once
CREATE OR REPLACE FUNCTION public.game_stats()
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  with g as (
    select army, opp_army, my_score, opp_score, 'u' || user_id::text as who from public.personal_games
     where not coalesce((meta->>'in_team_log')::boolean, false) and kind <> 'Team Tournament'
    union all
    select army, opp_faction, our_score, opp_score, 'p' || player_id::text from public.matches
     where our_score is not null and opp_score is not null and coalesce(army, '') <> '' and coalesce(opp_faction, '') <> ''
  )
  select jsonb_build_object(
    'games', (select count(*) from g),
    'players', (select count(distinct who) from g),
    'rows', coalesce((select jsonb_agg(x) from (
      select army, opp_army, count(*)::int as games,
             count(*) filter (where my_score > opp_score)::int as wins,
             count(*) filter (where my_score = opp_score)::int as draws,
             count(*) filter (where my_score < opp_score)::int as losses,
             sum(my_score)::int as pts_for, sum(opp_score)::int as pts_against
      from g group by army, opp_army) x), '[]'::jsonb))
$function$;

-- a personal tournament can come from a calendar event (singles tournament)
alter table public.tournaments add column if not exists event_id bigint references public.events(id) on delete set null;

-- the mission tracker is open for admins and for team members whose account is linked to a player
create or replace function public.can_track() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role('admin') or (public.has_role('team') and public.my_player() is not null);
$$;
grant execute on function public.can_track() to authenticated;
-- mg_create, mg_people and mission_texts check can_track() instead of the admin role (see migration mission_tracker_for_team)
