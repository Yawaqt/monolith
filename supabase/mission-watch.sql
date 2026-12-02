-- Spectators (team only, read-only): running games of team members (and those finished in the last 12 hours), and one game by id.
create or replace function public.mg_live() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'owner_name', coalesce(pl.name, p.display_name), 'meta', g.meta, 'state', g.state, 'done', g.done, 'done_at', g.done_at, 'updated_at', g.updated_at, 'guest', g.guest is not null) order by g.updated_at desc), '[]'::jsonb)
  from public.mission_games g join public.profiles p on p.id = g.owner left join public.players pl on pl.id = p.player_id
  where public.has_role('team') and public.role_rank(p.role) >= public.role_rank('team') and not g.ended
    and g.updated_at > now() - interval '24 hours' and (not g.done or g.done_at > now() - interval '12 hours')
    and coalesce((g.state->>'started')::boolean, false);
$$;
create or replace function public.mg_watch(p_id bigint) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('id', g.id, 'owner_name', coalesce(pl.name, p.display_name), 'meta', g.meta, 'state', g.state, 'done', g.done, 'done_at', g.done_at, 'updated_at', g.updated_at)
  from public.mission_games g join public.profiles p on p.id = g.owner left join public.players pl on pl.id = p.player_id
  where g.id = p_id and not g.ended and public.has_role('team') and public.role_rank(p.role) >= public.role_rank('team');
$$;
revoke all on function public.mg_live() from public; revoke all on function public.mg_watch(bigint) from public;
grant execute on function public.mg_live() to authenticated; grant execute on function public.mg_watch(bigint) to authenticated;
