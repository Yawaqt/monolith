-- Models for sale: private list of the site owner (see assets/pages-sales.js)
create table if not exists public.sale_items (
  id bigint generated always as identity primary key,
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  qty integer not null default 1 check (qty between 1 and 9999),
  condition text not null default 'nib' check (condition in ('nib','built','primed','painted')),
  status text not null default 'available' check (status in ('available','reserved','sold')),
  price numeric check (price is null or (price >= 0 and price < 100000)),
  price_url text check (price_url is null or price_url ~* '^https://(www\.)?sirengames\.at/'),
  note text check (note is null or length(note) <= 500),
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.sale_items enable row level security;
create policy sale_items_own on public.sale_items for all to authenticated using (owner = auth.uid() and has_role('admin')) with check (owner = auth.uid() and has_role('admin'));
grant select, insert, update, delete on public.sale_items to authenticated;

-- share link (view-only, no account): sale_shares + public_sales(code) – see migration sale_share_link
