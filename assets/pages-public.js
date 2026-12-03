// Public pages: visible to everyone, built only from the safe public data.
import { t, getLang } from './i18n.js?v=202612031032';
import { state, can, esc, fmtDate, empty, safeImg, evRange, evKind } from './core.js?v=202612031032';
import { newsCard, md, showGalleryFor } from './pages-news.js?v=202612031032';
import { typeLabel, pct } from './data.js?v=202612031032';
import { appsCards } from './pages-team.js?v=202612031032';
import { db } from './db.js?v=202612031032';
import { CONFIG } from './config.js?v=202612031032';
const IG_ICON = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>';

const PUB = () => state.pub || { players: [], results: [], events: [] };
// Public results are team totals per tournament only (no player names, no single games).
const tournaments = () => PUB().results.slice().sort((a, b) => String(b.date_to).localeCompare(String(a.date_to)));
const sum = list => { const s = { n: 0, w: 0, d: 0, l: 0 }; for (const r of list) { s.n += r.games; s.w += r.wins; s.d += r.draws; s.l += r.losses; } s.rate = s.n ? (s.w + s.d / 2) / s.n : null; return s; };
const tourCount = list => new Set(list.map(r => r.tournament)).size;
const record = s => `${s.w}-${s.d}-${s.l}`;
const dateRange = (a, b) => a === b ? fmtDate(a, { day: 'numeric', month: 'long', year: 'numeric' }) : `${fmtDate(a, { day: 'numeric', month: 'short' })} – ${fmtDate(b, { day: 'numeric', month: 'short', year: 'numeric' })}`;

function eventRow(e) {
  return `<li class="pev"><div class="pev-date"><b>${esc(fmtDate(e.starts_on, { day: '2-digit' }))}</b><span>${esc(fmtDate(e.starts_on, { month: 'short' }))}</span></div>
    <div><h3>${esc(e.title)}</h3><p class="mute">${esc(evRange(e, true))}${e.location ? ' · ' + esc(e.location) : ''}</p><span class="tag kind${e.kind === 'Team Tournament' ? ' team' : ''}">${esc(evKind(e))}</span>${/^https:\/\/([a-z0-9-]+\.)*bestcoastpairings\.com\//i.test(e.bcp_url || '') ? ` <a class="bcp-link" href="${esc(e.bcp_url)}" target="_blank" rel="noopener">${esc(t('ev_bcp_open'))} ↗</a>` : ''}</div></li>`;
}
function playerCard(p, full = false) {
  const photo = `<span class="avatar${safeImg(p.photo_url) ? ' photo' : ''}" aria-hidden="true">${safeImg(p.photo_url) ? `<img src="${esc(safeImg(p.photo_url))}" alt="${esc(p.name)}" loading="lazy" decoding="async">` : esc(p.name.slice(0, 1))}</span>`;
  const armies = p.armies.length ? `<div class="chips">${p.armies.map(a => `<span class="chip">${esc(a)}</span>`).join('')}</div>` : `<span class="mute">–</span>`;
  if (!full) return `<article class="pcard"><div class="pcard-top">${photo}<div><h3>${esc(p.name)}</h3></div></div>${p.armies.length ? armies : ''}</article>`;
  // Profile sheet: every field is always shown, empty ones with a dash
  const empty = `<span class="mute">–</span>`;
  return `<article class="pcard sheet"><div class="pcard-top">${photo}<div><h3>${esc(p.name)}</h3>${p.title ? `<p class="ptitle">${esc(p.title)}</p>` : ''}</div></div>
    <dl class="sheet-dl">
      <dt>${esc(t('fav_army'))}</dt><dd>${p.fav_army ? `<b>${esc(p.fav_army)}</b>` : empty}</dd>
      <dt>${esc(t('played_at_tours'))}</dt><dd>${armies}</dd>
      <dt>${esc(t('bio'))}</dt><dd class="bio">${p.bio ? esc(p.bio) : empty}</dd>
    </dl></article>`;
}
// Group photo slideshow: swipe on the phone, arrows and dots, advances by itself every 6 s
export function slideshow(photos) {
  const list = (photos || []).map(safeImg).filter(Boolean); if (!list.length) return '';
  return `<div class="slides" data-slides><div class="slides-track">${list.map((u, i) => `<figure class="slide"><img src="${esc(u)}" alt="${esc(t('group_photo'))} ${i + 1}" loading="${i ? 'lazy' : 'eager'}"></figure>`).join('')}</div>
    ${list.length > 1 ? `<button type="button" class="slides-nav prev" data-sl="-1" aria-label="${esc(t('sl_prev'))}">‹</button><button type="button" class="slides-nav next" data-sl="1" aria-label="${esc(t('sl_next'))}">›</button>
    <div class="slides-dots">${list.map((_, i) => `<button type="button" data-dot="${i}" aria-label="${esc(t('group_photo'))} ${i + 1}"${i ? '' : ' aria-current="true"'}></button>`).join('')}</div>` : ''}</div>`;
}
let slideTimer = null;
export function bindSlides(root) {
  clearInterval(slideTimer);
  const box = root.querySelector('[data-slides]'); if (!box) return;
  const track = box.querySelector('.slides-track'); const n = track.children.length; if (n < 2) return;
  const cur = () => Math.round(track.scrollLeft / track.clientWidth);
  const go = i => track.scrollTo({ left: ((i + n) % n) * track.clientWidth, behavior: 'smooth' });
  track.addEventListener('scroll', () => { const c = cur(); box.querySelectorAll('[data-dot]').forEach((d, i) => d.toggleAttribute('aria-current', i === c)); }, { passive: true });
  box.addEventListener('click', e => { const s = e.target.closest('[data-sl]'); if (s) go(cur() + +s.dataset.sl); const d = e.target.closest('[data-dot]'); if (d) go(+d.dataset.dot); restart(); });
  const restart = () => { clearInterval(slideTimer); slideTimer = setInterval(() => { if (!document.body.contains(box)) return clearInterval(slideTimer); if (!document.hidden) go(cur() + 1); }, 6000); };
  box.addEventListener('pointerdown', restart); restart();
}

// Recap articles and photos that belong to a tournament
function tourLinks(name) {
  const posts = (state.pub.news || []).filter(n => (n.tournaments || []).includes(name));
  const pics = new Set(posts.filter(n => n.category === 'Tournament Recap').flatMap(n => [n.cover_url, ...(n.images || [])]).filter(Boolean));
  if (!posts.length) return '';
  return `<p class="tour-links">${posts.slice(0, 2).map(n => `<a href="#/news/${n.id}">${esc(n.category === 'Tournament Recap' ? t('read_recap') : n.title)} →</a>`).join('')}${pics.size ? `<a href="#/gallery" data-galto="${esc(name)}">${esc(t('n_photos', { n: pics.size }))} →</a>` : ''}</p>`;
}
document.addEventListener('click', e => { const a = e.target.closest('[data-galto]'); if (a) showGalleryFor(a.dataset.galto); });
function tourCard(r) {
  const s = sum([r]);
  return `<article class="tour"><header><div><h3>${esc(r.tournament)}</h3><p class="mute">${esc(dateRange(r.date_from, r.date_to))} · <span class="tag">${esc(typeLabel(r.type, t))}</span> · ${esc(t('n_games', { n: r.games }))}${r.players ? ' · ' + esc(t(r.players === 1 ? 'n_player1' : 'n_players', { n: r.players })) : ''}</p></div>
    <div class="tour-rec num">${record(s)}<small>${pct(s.rate)}</small></div></header>
    <div class="wdl" aria-hidden="true"><i class="w" style="flex:${r.wins}"></i><i class="d" style="flex:${r.draws}"></i><i class="l" style="flex:${r.losses}"></i></div>${tourLinks(r.tournament)}</article>`;
}

const APPS_ICON = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';
// running BCP live trackers (public): a banner on the home and tournaments page
async function liveTrackers(box) {
  if (!box) return; let list = []; try { list = await db.rpc('public_bcp_trackers'); } catch (_) { return; }
  if (!list.length || !box.isConnected) return;
  box.innerHTML = list.map(x => `<a class="bl-banner" href="#/bcp/${esc(x.event_id)}"><span class="bl-dot" aria-hidden="true"></span><span><b>${esc(getLang() === 'en' ? 'Live now' : 'Jetzt live')}: ${esc(x.title || x.name || 'BCP Event')}</b><small>${esc(getLang() === 'en' ? 'Our players, opponents and results per round' : 'Unsere Spieler, Gegner und Ergebnisse pro Runde')}</small></span><span class="bl-go" aria-hidden="true">→</span></a>`).join('');
}
export function home(el) {
  const { players, results, events } = PUB();
  const all = sum(results); const tours = tournaments();
  el.innerHTML = `<section class="hero"><div class="hero-text"><p class="kicker">${esc(t('hero_kicker'))}</p><h1 class="hero-title">Monolith 40k</h1><p class="lead">${esc(t('hero_text'))}</p>
      <div class="hero-cta"><a class="btn primary" href="#/results">${esc(t('see_results'))}</a><a class="btn ghost" href="#/upcoming">${esc(t('see_events'))}</a></div></div>
      <div class="hero-mark" aria-hidden="true"><img src="assets/logo-mark.svg" alt="" width="130" height="250"></div></section><div data-livebcp></div>
    <section class="stats">
      <div><b class="num">${players.filter(p => !p.honorary).length}</b><span>${esc(t('s_players'))}</span></div>
      <div><b class="num">${tourCount(tours)}</b><span>${esc(t('s_tournaments'))}</span></div>
      <div><b class="num">${all.n}</b><span>${esc(t('s_games'))}</span></div>
      <div><b class="num">${record(all)}</b><span>${esc(t('s_record'))}</span></div></section>
    <div class="home-row"><section class="block"><div class="block-head"><h2>${esc(t('next_up'))}</h2><a href="#/upcoming">${esc(t('all_events'))} →</a></div>
      ${events.length ? `<ul class="plist">${events.slice(0, 3).map(eventRow).join('')}</ul>` : empty(t('no_events'))}</section>
    ${(state.pub.news || []).length ? `<section class="block"><div class="block-head"><h2>${esc(t('news_latest'))}</h2><a href="#/news">${esc(t('news_all'))} →</a></div><div class="ngrid">${state.pub.news.slice(0, 2).map(newsCard).join('')}</div></section>` : ''}
    </div>
    <section class="block"><div class="block-head"><h2>${esc(t('meet_team'))}</h2><a href="#/team">${esc(t('whole_team'))} →</a></div>
      ${teamRotator(players)}</section>
    <div class="home-row home-links">${CONFIG.INSTAGRAM ? `<section class="block"><a class="follow" href="${esc(CONFIG.INSTAGRAM)}" target="_blank" rel="noopener"><span class="follow-ico">${IG_ICON}</span><span><b>${esc(t('follow_title'))}</b><span class="mute">${esc(t('follow_text'))}</span></span><span class="btn primary sm">${esc(t('follow_btn'))} ↗</span></a></section>` : ''}
    <section class="block apps-teaser"><a class="follow" href="#/apps"><span class="follow-ico">${APPS_ICON}</span><span><b>${esc(t('apps_teaser'))}</b><span class="mute">${esc(t('apps_teaser_sub'))}</span></span></a></section>
    </div>`;
  liveTrackers(el.querySelector('[data-livebcp]'));
  startRotator(el);
}
// Compact member card for the home page: photo, name and favourite (or most played) army
const miniCard = p => { const img = safeImg(p.photo_url); const army = p.fav_army || p.armies[0] || '';
  return `<a class="mini-p" href="#/team"><span class="avatar${img ? ' photo' : ''}" aria-hidden="true">${img ? `<img src="${esc(img)}" alt="" loading="lazy" decoding="async">` : esc(p.name.slice(0, 1))}</span><b>${esc(p.name)}</b>${army ? `<small>${esc(army)}</small>` : ''}${p.honorary ? `<small class="tag">${esc(t('honorary'))}</small>` : ''}</a>`; };
// Home page: all members alphabetically (honorary members after them), six at a time, switching every 10 seconds
const PER_PAGE = 6, ROTATE_MS = 10000;
let rotTimer = null;
function teamRotator(players) {
  const list = [...byName(players.filter(p => !p.honorary)), ...byName(players.filter(p => p.honorary))];
  const pages = []; for (let i = 0; i < list.length; i += PER_PAGE) pages.push(list.slice(i, i + PER_PAGE));
  return `<div class="rot" data-pages="${pages.length}">${pages.map((pg, i) => `<div class="mini-grid rot-page${i ? '' : ' on'}" data-page="${i}"${i ? ' aria-hidden="true"' : ''}>${pg.map(miniCard).join('')}</div>`).join('')}
    ${pages.length > 1 ? `<div class="rot-dots" role="tablist" aria-label="${esc(t('meet_team'))}">${pages.map((_, i) => `<button type="button" role="tab" data-rot="${i}" aria-selected="${!i}" aria-label="${i + 1} / ${pages.length}"></button>`).join('')}</div>` : ''}</div>`;
}
function startRotator(el) {
  clearInterval(rotTimer);
  const box = el.querySelector('.rot'); if (!box || +box.dataset.pages < 2) return;
  let cur = 0; const n = +box.dataset.pages;
  const show = i => { cur = (i + n) % n; box.querySelectorAll('.rot-page').forEach(p => { const on = +p.dataset.page === cur; p.classList.toggle('on', on); on ? p.removeAttribute('aria-hidden') : p.setAttribute('aria-hidden', 'true'); });
    box.querySelectorAll('[data-rot]').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.rot === cur))); };
  const run = () => { clearInterval(rotTimer); rotTimer = setInterval(() => { if (!document.body.contains(box)) return clearInterval(rotTimer); if (!document.hidden && !box.matches(':hover')) show(cur + 1); }, ROTATE_MS); };
  box.addEventListener('click', e => { const d = e.target.closest('[data-rot]'); if (d) { show(+d.dataset.rot); run(); } });
  run();
}
const byName = list => [...list].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de', { sensitivity: 'base' }));
// "About us": first paragraph as a lead, the rest as body text, next to a few team facts
function aboutBlock(text, players) {
  const html = md(text); const tours = tournaments(); const s = sum(tours);
  const facts = [[players.filter(p => !p.honorary).length, t('s_players')], [tourCount(tours), t('s_tournaments')], [s.n, t('s_games')]].filter(([n]) => n);
  return `<section class="about-hero"><div class="about">${html}</div>
    ${facts.length || CONFIG.INSTAGRAM ? `<aside class="about-facts">${facts.map(([n, l]) => `<div><b class="num">${n}</b><span>${esc(l)}</span></div>`).join('')}
      ${CONFIG.INSTAGRAM ? `<a class="about-ig" href="${esc(CONFIG.INSTAGRAM)}" target="_blank" rel="noopener">${IG_ICON.replace(/width="28" height="28"/, 'width="20" height="20"')}<span>@${esc((CONFIG.INSTAGRAM.match(/instagram\.com\/([^/?#]+)/) || [, 'Instagram'])[1])}</span></a>` : ''}</aside>` : ''}</section>`;
}
export function team(el) {
  const { players } = PUB(); const site = PUB().site || {};
  const about = site.about && ((getLang() === 'en' && site.about.text_en) || site.about.text); // English text when the site is in English (falls back to German)
  el.innerHTML = `<div class="page-head"><div><h1>${esc(t('meet_team'))}</h1></div>${can('captain') ? `<a class="btn ghost sm" href="#/site">${esc(t('edit'))}</a>` : ''}</div>
    ${about ? aboutBlock(about, players) : ''}
    ${slideshow(site.group_photos)}
    <h2 class="sec">${esc(t('profiles'))}</h2>
    <div class="pgrid">${byName(players.filter(p => !p.honorary)).map(p => playerCard(p, true)).join('') || empty()}</div>
    ${players.some(p => p.honorary) ? `<h2 class="hon-h">${esc(t('honorary_members'))}</h2><div class="pgrid">${byName(players.filter(p => p.honorary)).map(p => playerCard(p, true)).join('')}</div>` : ''}`;
  bindSlides(el);
}
export function results(el) {
  const tours = tournaments(); const s = sum(tours);
  el.innerHTML = `<div class="page-head"><div><h1>${esc(t('p_results'))}</h1><p class="intro">${esc(t('results_intro'))}</p></div></div>
    <section class="stats"><div><b class="num">${tourCount(tours)}</b><span>${esc(t('s_tournaments'))}</span></div><div><b class="num">${s.n}</b><span>${esc(t('s_games'))}</span></div>
      <div><b class="num">${record(s)}</b><span>${esc(t('s_record'))}</span></div><div><b class="num">${pct(s.rate)}</b><span>${esc(t('winrate'))}</span></div></section>
    <div class="tours">${tours.map(tourCard).join('') || empty()}</div>`;
}
export function upcoming(el) {
  const { events } = PUB();
  setTimeout(() => liveTrackers(el.querySelector('[data-livebcp]')), 0);
  el.innerHTML = `<div class="page-head"><div><h1>${esc(t('p_events'))}</h1><p class="intro">${esc(t('events_pub_intro'))}</p></div></div><div data-livebcp></div>
    ${events.length ? `<ul class="plist">${events.map(eventRow).join('')}</ul>` : empty(t('no_events'))}`;
}
export function apps(el) {
  el.innerHTML = `<div class="page-head"><div><h1>${esc(t('p_apps'))}</h1><p class="intro">${esc(t('apps_pub_intro'))}</p></div></div>${appsCards()}`;
}
