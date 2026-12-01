-- Team match log rows written by the mission tracker keep a link to the game, so every team member can open details + log
alter table public.matches add column if not exists mission_game_id bigint references public.mission_games(id) on delete set null;
create or replace function public.mg_view(p_id bigint) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('id', g.id, 'state', g.state, 'meta', g.meta, 'done', g.done, 'done_at', g.done_at, 'created_at', g.created_at)
  from public.mission_games g
  where g.id = p_id and (g.owner = auth.uid()
    or (public.has_role('team') and exists (select 1 from public.matches m where m.mission_game_id = g.id)));
$$;
