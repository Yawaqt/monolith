-- Team tournament: one tracker game per paired team member (on that member's account); a game not started yet follows pairing changes.
create or replace function public.mg_round_games(p_tround bigint, p_games jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare g jsonb; own uuid; ex record; c int := 0; u int := 0; k int := 0; n int := 0;
begin
  if not public.has_role('team') then raise exception 'Nur für Teammitglieder.'; end if;
  if not exists (select 1 from public.tevent_rounds where id = p_tround) then raise exception 'Runde nicht gefunden.'; end if;
  for g in select * from jsonb_array_elements(coalesce(p_games, '[]'::jsonb)) loop
    select id into own from public.profiles where player_id = (g->>'player_id')::bigint order by created_at limit 1;
    if own is null then n := n + 1; continue; end if;
    select * into ex from public.mission_games where owner = own and not done and (meta->>'tround_id') = p_tround::text order by created_at desc limit 1;
    if found then
      if coalesce((ex.state->>'started')::boolean, false) then k := k + 1;
      else update public.mission_games set state = g->'state', meta = g->'meta', version = version + 1, updated_at = now() where id = ex.id; u := u + 1; end if;
    else
      insert into public.mission_games (owner, state, meta) values (own, g->'state', g->'meta'); c := c + 1;
    end if;
  end loop;
  return jsonb_build_object('created', c, 'updated', u, 'kept', k, 'no_account', n);
end $$;
revoke all on function public.mg_round_games(bigint, jsonb) from public;
grant execute on function public.mg_round_games(bigint, jsonb) to authenticated;
-- live scores of one team tournament round (every game of it, started or not)
create or replace function public.mg_round_live(p_tround bigint) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'owner_name', coalesce(pl.name, p.display_name), 'player_id', p.player_id, 'meta', g.meta, 'state', g.state, 'done', g.done, 'updated_at', g.updated_at) order by g.created_at), '[]'::jsonb)
  from public.mission_games g join public.profiles p on p.id = g.owner left join public.players pl on pl.id = p.player_id
  where public.has_role('team') and not g.ended and (g.meta->>'tround_id') = p_tround::text and public.role_rank(p.role) >= public.role_rank('team');
$$;
revoke all on function public.mg_round_live(bigint) from public;
grant execute on function public.mg_round_live(bigint) to authenticated;
