-- Training evenings: tables with two seats each; members put themselves on a free seat
alter table public.events add column if not exists tables smallint not null default 5 check (tables between 1 and 20);
create table if not exists public.training_seats (
  event_id bigint not null references public.events(id) on delete cascade,
  table_no smallint not null check (table_no between 1 and 20),
  seat smallint not null check (seat in (1, 2)),
  player_id bigint not null references public.players(id) on delete cascade,
  army text check (army is null or char_length(army) <= 60),
  created_at timestamptz not null default now(),
  primary key (event_id, table_no, seat),
  unique (event_id, player_id)
);
alter table public.training_seats enable row level security;
create policy seats_read on public.training_seats for select using (public.has_role('team'));
create policy seats_write on public.training_seats for all
  using (public.has_role('captain') or (public.has_role('team') and player_id = public.my_player()))
  with check (public.has_role('captain') or (public.has_role('team') and player_id = public.my_player()));
grant select, insert, update, delete on public.training_seats to authenticated;
