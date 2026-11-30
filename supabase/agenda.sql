-- Discussion lists (agenda / to-do with points to discuss).
-- Only the owners (Miki, David – see public.owners / is_owner()) create lists and points and decide who joins.
-- Invited team members see only the lists they were added to; there they can vote and/or comment, depending on the point.

create table if not exists public.agenda_lists (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 1 and 120),
  description text check (char_length(description) <= 2000),
  closed boolean not null default false,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.agenda_members (
  list_id bigint not null references public.agenda_lists(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (list_id, user_id)
);
create table if not exists public.agenda_items (
  id bigint generated always as identity primary key,
  list_id bigint not null references public.agenda_lists(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  details text check (char_length(details) <= 4000),
  mode text not null default 'both' check (mode in ('none', 'vote', 'comment', 'both')),
  options text[] not null default array['Ja', 'Nein', 'Enthaltung'] check (cardinality(options) <= 10),
  done boolean not null default false,
  position int not null default 0,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists agenda_items_list on public.agenda_items(list_id);
create table if not exists public.agenda_votes (
  item_id bigint not null references public.agenda_items(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  choice int not null check (choice >= 0 and choice < 10),
  created_at timestamptz not null default now(),
  primary key (item_id, user_id)
);
create table if not exists public.agenda_comments (
  id bigint generated always as identity primary key,
  item_id bigint not null references public.agenda_items(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists agenda_comments_item on public.agenda_comments(item_id);

-- helpers
create or replace function public.agenda_owner() returns boolean language sql stable security definer set search_path = public as
$$ select public.is_owner() $$;
create or replace function public.agenda_can_see(p_list bigint) returns boolean language sql stable security definer set search_path = public as
$$ select public.is_owner() or (public.has_role('team') and exists (select 1 from public.agenda_members m where m.list_id = p_list and m.user_id = auth.uid())) $$;
create or replace function public.agenda_item_list(p_item bigint) returns bigint language sql stable security definer set search_path = public as
$$ select list_id from public.agenda_items where id = p_item $$;
-- may this user answer this point (vote or comment)? only while the list is open and the point is not done
create or replace function public.agenda_can_answer(p_item bigint, p_kind text) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.agenda_items i join public.agenda_lists l on l.id = i.list_id
   where i.id = p_item and not l.closed and not i.done and public.agenda_can_see(i.list_id)
     and (i.mode = 'both' or i.mode = p_kind)) $$;
-- Does the signed-in user see the discussion area at all?
create or replace function public.agenda_access() returns boolean language sql stable security definer set search_path = public as
$$ select public.is_owner() or (public.has_role('team') and exists (select 1 from public.agenda_members m where m.user_id = auth.uid())) $$;
-- Names of the people who can take part (team members and up), with the owner flag; only for people with access
create or replace function public.agenda_people() returns table (id uuid, name text, role text, owner boolean) language sql stable security definer set search_path = public as
$$ select p.id, coalesce(pl.name, p.display_name, '?'), p.role, (p.role = 'admin' and exists (select 1 from public.owners o where o.player_id = p.player_id))
   from public.profiles p left join public.players pl on pl.id = p.player_id
   where public.agenda_access() and p.role in ('team', 'honorary', 'captain', 'admin') order by 2 $$;

revoke all on function public.agenda_owner(), public.agenda_can_see(bigint), public.agenda_item_list(bigint), public.agenda_can_answer(bigint, text), public.agenda_access(), public.agenda_people() from public, anon;
grant execute on function public.agenda_owner(), public.agenda_can_see(bigint), public.agenda_item_list(bigint), public.agenda_can_answer(bigint, text), public.agenda_access(), public.agenda_people() to authenticated;

alter table public.agenda_lists enable row level security;
alter table public.agenda_members enable row level security;
alter table public.agenda_items enable row level security;
alter table public.agenda_votes enable row level security;
alter table public.agenda_comments enable row level security;
revoke all on public.agenda_lists, public.agenda_members, public.agenda_items, public.agenda_votes, public.agenda_comments from anon;
grant select, insert, update, delete on public.agenda_lists, public.agenda_members, public.agenda_items, public.agenda_votes, public.agenda_comments to authenticated;

create policy agenda_lists_read on public.agenda_lists for select to authenticated using (public.agenda_can_see(id));
create policy agenda_lists_write on public.agenda_lists for all to authenticated using (public.agenda_owner()) with check (public.agenda_owner());

create policy agenda_members_read on public.agenda_members for select to authenticated using (public.agenda_can_see(list_id));
create policy agenda_members_write on public.agenda_members for all to authenticated using (public.agenda_owner())
  with check (public.agenda_owner() and exists (select 1 from public.profiles p where p.id = user_id and p.role in ('team', 'honorary', 'captain', 'admin')));

create policy agenda_items_read on public.agenda_items for select to authenticated using (public.agenda_can_see(list_id));
create policy agenda_items_write on public.agenda_items for all to authenticated using (public.agenda_owner()) with check (public.agenda_owner());

create policy agenda_votes_read on public.agenda_votes for select to authenticated using (public.agenda_can_see(public.agenda_item_list(item_id)));
create policy agenda_votes_add on public.agenda_votes for insert to authenticated with check (user_id = auth.uid() and public.agenda_can_answer(item_id, 'vote')
  and choice < (select cardinality(options) from public.agenda_items where id = item_id));
create policy agenda_votes_change on public.agenda_votes for update to authenticated using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.agenda_can_answer(item_id, 'vote') and choice < (select cardinality(options) from public.agenda_items where id = item_id));
create policy agenda_votes_remove on public.agenda_votes for delete to authenticated using (user_id = auth.uid() and public.agenda_can_answer(item_id, 'vote'));

create policy agenda_comments_read on public.agenda_comments for select to authenticated using (public.agenda_can_see(public.agenda_item_list(item_id)));
create policy agenda_comments_add on public.agenda_comments for insert to authenticated with check (user_id = auth.uid() and public.agenda_can_answer(item_id, 'comment'));
create policy agenda_comments_edit on public.agenda_comments for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and public.agenda_can_answer(item_id, 'comment'));
create policy agenda_comments_remove on public.agenda_comments for delete to authenticated using (user_id = auth.uid() or public.agenda_owner());

-- keep updated_at of a list fresh when something inside changes (for sorting the overview)
create or replace function public.agenda_touch() returns trigger language plpgsql security definer set search_path = public as $$
declare lid bigint;
begin
  if tg_table_name in ('agenda_items', 'agenda_members') then lid := coalesce(new.list_id, old.list_id);
  else lid := public.agenda_item_list(coalesce(new.item_id, old.item_id)); end if;
  update public.agenda_lists set updated_at = now() where id = lid;
  return null;
end $$;
revoke all on function public.agenda_touch() from public, anon, authenticated;
create trigger agenda_touch_items after insert or update or delete on public.agenda_items for each row execute function public.agenda_touch();
create trigger agenda_touch_votes after insert or update or delete on public.agenda_votes for each row execute function public.agenda_touch();
create trigger agenda_touch_comments after insert or update or delete on public.agenda_comments for each row execute function public.agenda_touch();
create trigger agenda_touch_members after insert or delete on public.agenda_members for each row execute function public.agenda_touch();

-- Hidden points: the owners can hide a point; it (with its votes and comments) is then visible to the owners only.
alter table public.agenda_items add column if not exists hidden boolean not null default false;
create or replace function public.agenda_item_visible(p_item bigint) returns boolean language sql stable security definer set search_path = public as
$$ select public.is_owner() or exists (select 1 from public.agenda_items i where i.id = p_item and not i.hidden and public.agenda_can_see(i.list_id)) $$;
revoke all on function public.agenda_item_visible(bigint) from public, anon;
grant execute on function public.agenda_item_visible(bigint) to authenticated;
create or replace function public.agenda_can_answer(p_item bigint, p_kind text) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.agenda_items i join public.agenda_lists l on l.id = i.list_id
   where i.id = p_item and not l.closed and not i.done and public.agenda_can_see(i.list_id)
     and (not i.hidden or public.is_owner())
     and (i.mode = 'both' or i.mode = p_kind)) $$;
drop policy if exists agenda_items_read on public.agenda_items;
create policy agenda_items_read on public.agenda_items for select to authenticated using (public.agenda_owner() or (not hidden and public.agenda_can_see(list_id)));
drop policy if exists agenda_votes_read on public.agenda_votes;
create policy agenda_votes_read on public.agenda_votes for select to authenticated using (public.agenda_item_visible(item_id));
drop policy if exists agenda_comments_read on public.agenda_comments;
create policy agenda_comments_read on public.agenda_comments for select to authenticated using (public.agenda_item_visible(item_id));
