-- Publishing / changing / unpublishing a news article starts the GitHub workflow news-pages.yml right away.
-- Needs a fine-grained GitHub token (this repo only, Actions: read and write) in lb_settings key 'gh_token' (stored by the owner, never in the repo).
-- See migration "news_pages_dispatch" (2026-12-02): functions news_pages_kick() and tg_news_pages(), trigger news_pages on public.news.

-- publication date: set when a post is switched to published (kept on later edits)
alter table public.news add column if not exists published_at timestamptz;
create or replace function public.news_set_published_at() returns trigger language plpgsql as $$
begin
  if new.published and (tg_op = 'INSERT' or not coalesce(old.published, false)) then new.published_at := now();
  elsif not new.published then new.published_at := null; end if;
  if tg_op = 'UPDATE' and new.published and old.published then new.published_at := old.published_at; end if;
  return new;
end $$;
drop trigger if exists news_published_at on public.news;
create trigger news_published_at before insert or update of published on public.news for each row execute function public.news_set_published_at();
