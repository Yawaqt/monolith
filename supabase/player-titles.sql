-- Player titles ("Zeugwart", "Präsident" …): shown in grey under the name on the team page; only captains/admins set them
alter table public.players add column if not exists title text check (title is null or length(title) <= 40);
create or replace function public.protect_player() returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if auth.uid() is not null and not public.has_role('captain')
     and (new.name is distinct from old.name or new.sort is distinct from old.sort or new.active is distinct from old.active or new.title is distinct from old.title) then
    raise exception 'Only captains can rename, reorder or title players';
  end if;
  return new;
end $function$;
drop function if exists public.public_players();
create function public.public_players()
 returns table(name text, sort integer, armies text[], photo_url text, fav_army text, bio text, honorary boolean, title text)
 language sql stable security definer set search_path to 'public'
as $$
  select p.name, p.sort,
         coalesce(array(select m.army from public.matches m
                        where m.player_id = p.id and m.type in ('Tournament', 'Team Tournament')
                        group by m.army order by count(*) desc, max(m.played_on) desc), '{}'),
         p.photo_url, p.fav_army, p.bio, p.honorary, p.title
  from public.players p
  where p.active
  order by p.sort, p.name
$$;
revoke all on function public.public_players() from public;
grant execute on function public.public_players() to anon, authenticated;
update public.players set title = v.t from (values (2, 'Zeugwart'), (4, 'Präsident'), (3, 'Leiter der Hooligans'), (5, 'Cheftrainer')) as v(id, t) where players.id = v.id;
