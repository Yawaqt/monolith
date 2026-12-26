// App shell: public site + team area, authentication, routing, profile, members.
import { CONFIG } from './config.js?v=202612261401';
import { db, DEMO, resetDemo, demoRole, setDemoRole, cameFromRecovery } from './db.js?v=202612261401';
import { t, setLang, getLang } from './i18n.js?v=202612261401';
import { state, role, can, esc, $, opts, players, pname, playerById, loadData, act, toast, pageHead, modal, confirmBox, fmtDate, empty } from './core.js?v=202612261401';
import * as T from './pages-team.js?v=202612261401';
import * as A from './pages-analysis.js?v=202612261401';
import * as P from './pages-public.js?v=202612261401';
import * as TE from './pages-teams.js?v=202612261401';
import { FACTIONS } from './data.js?v=202612261401';
import * as SITE from './pages-site.js?v=202612261401';
import * as H from './pages-history.js?v=202612261401';
import * as LG from './pages-legal.js?v=202612261401';
import * as AP from './pages-apps.js?v=202612261401';
import * as MS from './pages-missions.js?v=202612261401';
import * as LB from './pages-listbuilder.js?v=202612261401';
import * as MU from './pages-matchup.js?v=202612261401';
import * as OR from './pages-orders.js?v=202612261401';
import * as SA from './pages-sales.js?v=202612261401';
import * as AG from './pages-agenda.js?v=202612261401';
import * as N from './pages-news.js?v=202612261401';
import * as AA from './pages-appsadmin.js?v=202612261401';
import * as NT from './notify.js?v=202612261401';
import * as BL from './pages-bcplive.js?v=202612261401';
import * as DP from './pages-deploy.js?v=202612261401';

// Public pages (top navigation)
// public menu: five entries; News holds the gallery, Turniere holds upcoming and past (each with tabs on the page)
const NAV = [['home', 'p_home', ['home']], ['news', 'p_news', ['news', 'gallery']], ['team', 'p_team', ['team']], ['upcoming', 'p_tournaments', ['upcoming', 'results']], ['apps', 'p_apps', ['apps']]];
const PTABS = { news: [['news', 'tab_reports'], ['gallery', 'p_gallery']], gallery: 'news', upcoming: [['upcoming', 'tab_upcoming'], ['results', 'tab_past']], results: 'upcoming' };
const navCur = r => (NAV.find(n => n[2].includes(r)) || [])[0];
const PUBLIC = [['home', 'p_home', P.home], ['news', 'p_news', N.list], ['gallery', 'p_gallery', N.gallery], ['team', 'p_team', P.team], ['results', 'p_results', P.results], ['upcoming', 'p_events', P.upcoming], ['apps', 'p_apps', P.apps]];
// Team area (needs an account); grouped for the sub-navigation
const PORTAL = [
  { group: null, items: [['portal', 'nav_home', 'guest', T.home]] },
  // personal things first …
  { group: 'nav_mine', items: [['mystats', 'nav_mystats', 'team', A.mystats], ['history', 'nav_history', 'guest', H.history, 'guestOnly'], ['data', 'nav_data', 'guest', H.data, 'guestOnly']] },
  // … team things after
  { group: 'nav_team', items: [['play', 'nav_hub_play', 'team', T.play], ['matches', 'nav_matches', 'team', T.matches], ['archive', 'nav_archive', 'team', T.archive], ['events', 'nav_events', 'team', T.events], ['calendar', 'nav_calendar', 'team', T.calendar],
    ['teams', 'nav_teams', 'team', TE.teams], ['orders', 'nav_orders', 'tracker', OR.orders], ['sales', 'nav_sales', 'admin', SA.sales], ['newsedit', 'nav_newsedit', 'news', N.editor], ['profile', 'nav_profile', 'guest', profile], ['roster', 'nav_roster', 'team', T.roster]] },
  { group: 'nav_analysis', items: [['matrix', 'nav_matrix', 'team', A.matrix], ['stats', 'nav_stats', 'team', A.stats]] },
  { group: 'nav_admin', items: [['site', 'nav_site', 'captain', SITE.editor], ['members', 'nav_members', 'admin', members], ['log', 'nav_log', 'admin', activityLog], ['traffic', 'nav_traffic', 'admin', traffic], ['appsadmin', 'nav_appsadmin', 'admin', el => AA.appsAdmin(el)]] },
  // members and up: the general tools (match history, data) sit at the very end
  { group: 'nav_tools', items: [['history', 'nav_history', 'team', H.history], ['data', 'nav_data', 'team', H.data]] },
];
const ROUTES = Object.fromEntries([
  ...PUBLIC.map(([k, label, fn]) => [k, { label, min: 'anon', fn, pub: true }]),
  ...PORTAL.flatMap(g => g.items).filter(it => it[4] !== undefined || !['history', 'data'].includes(it[0])).map(([k, label, min, fn]) => [k, { label, min: ['history', 'data'].includes(k) ? 'guest' : min, fn }]),
  ['privacy', { label: 'p_privacy', min: 'anon', fn: LG.privacy, pub: true }],
  ['recipes', { label: 'app_recipes', min: 'anon', fn: AP.recipes, pub: true }],
  ['score', { label: 'app_score', min: 'app:score', fn: AP.score, pub: true }],
  ['mathhammer', { label: 'app_mathhammer', min: 'app:mathhammer', fn: AP.mathhammer, pub: true }],
  ['pairtrain', { label: 'app_pairtrain', min: 'app:pairtrain', fn: AP.pairtrain, pub: true }],
  ['missions', { label: 'app_missions', min: 'app:missions', fn: MS.missions, pub: true }],
  ['agenda', { label: 'nav_agenda', min: 'agenda', fn: el => AG.agenda(el) }],
  ['listbuilder', { label: 'app_listbuilder', min: 'app:listbuilder', fn: el => LB.listbuilder(el), pub: true }],
  ['matchup', { label: 'app_matchup', min: 'app:matchup', fn: el => MU.matchup(el), pub: true }],
  ['deploy', { label: 'app_deploy', min: 'app:deploy', fn: el => DP.deploy(el), pub: true }],
  // the former members' MFM list builder (#/lists) was removed: the admin list builder has the current points (IRONBUILT)
  ['lists', { label: 'app_lists', min: 'team', fn: () => { location.replace('#/apps'); }, pub: true }],
]);
// Navigation hubs: related pages share one menu entry and show tabs at the top
// four main areas (plus administration for those with rights); related pages share one entry and show tabs at the top
const HUBS = [
  { key: 'home', label: 'nav_hub_start', icon: 'home', routes: ['portal', 'profile'] },
  { key: 'play', label: 'nav_hub_play', icon: 'dice', routes: ['play', 'matches', 'archive', 'teams'] },
  { key: 'stats', label: 'nav_hub_eval', icon: 'chart', routes: ['mystats', 'stats', 'matrix', 'history', 'data'] },
  { key: 'team', label: 'nav_hub_team', icon: 'cal', routes: ['events', 'calendar', 'roster', 'orders'] },
  { key: 'admin', label: 'nav_admin', icon: 'gear', routes: ['newsedit', 'members', 'appsadmin', 'site', 'log', 'traffic', 'agenda'] },
];
// tab names inside an area, where the page title would be too long
const TAB_LABEL = { mystats: 'tab_me', stats: 'tab_team', portal: 'tab_overview', profile: 'nav_profile' };
const visibleRoutes = h => h.routes.filter(k => ROUTES[k] && can(ROUTES[k].min));
const hubOf = r => HUBS.find(h => h.routes.includes(r) || h.routes.includes(String(r).split('/')[0]));
const ICONS = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.2"/><circle cx="15.5" cy="15.5" r="1.2"/><circle cx="12" cy="12" r="1.2"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  pen: '<path d="M4 20h4L20 8l-4-4L4 16z"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', talk: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 10.5h7M8.5 14h4"/>', more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
};
const icon = n => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;
// Official logo (mark + MONOLITH)
export const IG_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>';
const igLink = cls => CONFIG.INSTAGRAM ? `<a class="${cls}" href="${esc(CONFIG.INSTAGRAM)}" target="_blank" rel="noopener" aria-label="Instagram">${IG_ICON}</a>` : '';
const BRAND = `<span class="lockup"><img src="assets/logo-mark.svg" alt="" width="130" height="250"><span class="wm">MONOLITH</span></span>`;

const route = () => { const h = location.hash.replace(/^#\/?/, '').split('?')[0]; return h || 'home'; };
const label = (k, l) => k === 'cash' && !can('admin') ? t('cash_own') : t(l);

function header() {
  const r = route(); const signed = !!state.session;
  const acct = !signed ? `<a class="btn primary sm" href="#/login">${esc(t('sign_in'))}</a>`
    : `<a class="btn ${ROUTES[r]?.pub ? 'primary' : 'dark'} sm" href="#/portal">${esc(can('team') ? t('portal') : t('my_account'))}</a>`;
  $('#top').innerHTML = `<div class="top-in"><a class="brand" href="#/home" aria-label="Monolith 40k">${BRAND}</a>
    <nav class="pubnav" aria-label="Main">${NAV.map(([k, l]) => `<a href="#/${k}"${navCur(r) === k ? ' aria-current="page"' : ''}>${esc(t(l))}</a>`).join('')}</nav>
    <div class="top-tools">${igLink('ig')}<div class="lang" role="group" aria-label="${esc(t('language'))}"><button type="button" data-lang="de" aria-pressed="${getLang() === 'de'}">DE</button><button type="button" data-lang="en" aria-pressed="${getLang() === 'en'}">EN</button></div>${NT.bellHtml()}${acct}${signed ? `<button type="button" class="btn ghost sm out-top" data-out>${esc(t('sign_out'))}</button>` : ''}
    <button class="icon menu" id="menuBtn" aria-label="${esc(t('menu'))}" aria-expanded="false">☰</button></div></div>
    <nav class="mobnav" aria-label="Mobile">${NAV.map(([k, l]) => `<a href="#/${k}">${esc(t(l))}</a>`).join('')}${CONFIG.INSTAGRAM ? `<a href="${esc(CONFIG.INSTAGRAM)}" target="_blank" rel="noopener">Instagram ↗</a>` : ''}${signed ? `<button type="button" class="mob-out" data-out>${esc(t('sign_out'))}</button>` : ''}<div class="lang mob" role="group" aria-label="${esc(t('language'))}"><button type="button" data-lang="de" aria-pressed="${getLang() === 'de'}">Deutsch</button><button type="button" data-lang="en" aria-pressed="${getLang() === 'en'}">English</button></div></nav>`;
  // one "+" for everything new: result, tracker game, event (phones use the "+" in the bottom bar)
  let fab = $('#fab');
  if (!fab) { fab = document.createElement('button'); fab.id = 'fab'; fab.className = 'fab'; fab.type = 'button'; document.body.appendChild(fab); fab.onclick = () => plusMenu(); }
  fab.innerHTML = `<span aria-hidden="true">+</span> ${esc(t('plus_btn'))}`; fab.setAttribute('aria-label', t('plus_title'));
  fab.hidden = !(signed && can('team')) || r === 'login' || r.startsWith('live/') || r.startsWith('sale/') || r.startsWith('agenda') || r.startsWith('listbuilder') || r.startsWith('game/') || r.startsWith('deploy') || r.startsWith('watch') || r.startsWith('bcp/') || ['score', 'mathhammer', 'pairtrain', 'recipes', 'missions', 'matchup'].includes(r);
  const f2 = $('#fab2'); if (f2) f2.remove();
  const fl = ([k, l]) => `<a href="#/${k}"${r === k ? ' aria-current="page"' : ''}>${esc(t(l))}</a>`;
  $('.foot-in').innerHTML = `<div class="foot-brand"><a href="#/home" class="lockup" aria-label="Monolith 40k"><img src="assets/logo-mark-light.svg" alt="" width="130" height="250"><span class="wm">MONOLITH</span></a>
      <p>${esc(t('footer_text'))}</p>
      ${CONFIG.INSTAGRAM ? `<a class="foot-ig" href="${esc(CONFIG.INSTAGRAM)}" target="_blank" rel="noopener">${IG_ICON}<span>@${esc((CONFIG.INSTAGRAM.match(/instagram\.com\/([^/?#]+)/) || [, 'Instagram'])[1])}</span></a>` : ''}</div>
    <nav class="foot-col" aria-label="${esc(t('f_explore'))}"><h3>${esc(t('f_explore'))}</h3>${NAV.slice(1, 4).map(fl).join('')}</nav>
    <nav class="foot-col" aria-label="${esc(t('f_more'))}"><h3>${esc(t('f_more'))}</h3>${NAV.slice(4).map(fl).join('')}${fl(['portal', 'portal'])}${fl(['privacy', 'p_privacy'])}</nav>
    <div class="foot-bottom"><span>© ${new Date().getFullYear()} Monolith 40k · Wien</span><span>${esc(t('footer_note'))}</span></div>`;
}
async function plusMenu() {
  const items = [['res', '＋', t('plus_res_t'), t('plus_res')], can('tracker') && ['game', '🎯', t('plus_game_t'), t('plus_game')], can('app:listbuilder') && ['list', '📜', getLang() === 'de' ? 'Neue Armeeliste' : 'New army list', getLang() === 'de' ? 'Im List Builder anlegen' : 'Create it in the list builder'], can('captain') && ['event', '📅', t('plus_event_t'), t('plus_event')]].filter(Boolean);
  if (items.length === 1) return T.quickResult();
  const v = await modal(t('plus_title'), `<input type="hidden" name="pk" value=""><div class="plus-pick">${items.map(([k, ic, l, sub]) => `<button type="button" class="plus-it" data-pk="${k}"><span aria-hidden="true">${ic}</span><span><b>${esc(l)}</b><small>${esc(sub)}</small></span></button>`).join('')}</div>`,
    { submit: t('cancel'), single: true, onOpen: f => f.querySelectorAll('[data-pk]').forEach(b => b.addEventListener('click', () => { f.querySelector('[name=pk]').value = b.dataset.pk; f.requestSubmit(); })) });
  if (!v) return; if (v.pk === 'res') T.quickResult(); else if (v.pk === 'game') MS.startNew(); else if (v.pk === 'event') T.newEvent(); else if (v.pk === 'list') { try { sessionStorage.setItem('monolith.lb.new', '1'); } catch (_) {} location.hash = '#/listbuilder'; }
}
// Phones: a fixed bar at the bottom with the most used places, the result button in the middle and "Mehr" for the rest
function bottomBar() {
  let bar = $('#bbar'); const r = route();
  const show = state.session && can('team') && !(ROUTES[r]?.pub) && r !== 'login' && !r.startsWith('live/') && !r.startsWith('sale/') && !r.startsWith('news/');
  document.body.classList.toggle('has-bbar', !!show);
  if (!show) { if (bar) bar.hidden = true; return; }
  if (!bar) { bar = document.createElement('nav'); bar.id = 'bbar'; bar.className = 'bbar'; document.body.appendChild(bar);
    bar.addEventListener('click', e => { if (e.target.closest('[data-bplus]')) { e.preventDefault(); plusMenu(); } }); }
  bar.hidden = false; bar.setAttribute('aria-label', t('portal'));
  const cur = hubOf(r)?.key;
  const link = (key, href, ic, lab) => `<a href="${href}"${cur === key ? ' aria-current="page"' : ''}>${icon(ic)}<span>${esc(lab)}</span></a>`;
  const adminVis = visibleRoutes(HUBS.find(h => h.key === 'admin'));
  bar.innerHTML = `${link('home', '#/portal', 'home', t('nav_hub_start'))}${link('play', '#/play', 'dice', t('nav_hub_play'))}
    <button type="button" class="bplus" data-bplus aria-label="${esc(t('plus_title'))}">${icon('plus')}</button>
    ${link('stats', '#/mystats', 'chart', t('nav_hub_eval'))}${cur === 'admin' ? link('admin', '#/' + adminVis[0], 'gear', t('nav_admin')) : link('team', '#/events', 'cal', t('nav_hub_team'))}`;
}

function subnav() {
  const r = route(); const el = $('#sub');
  if (ROUTES[r]?.pub || r === 'login' || r.startsWith('live/') || r.startsWith('sale/') || r.startsWith('news/') || !state.session) { el.innerHTML = ''; el.hidden = true; return; }
  el.hidden = false;
  const order = HUBS;
  const items = order.map(h => ({ h, vis: visibleRoutes(h) })).filter(x => x.vis.length).map(({ h, vis }) => ({ it: [vis[0], h.label], cur: h.routes.includes(r.split('/')[0]), first: false, hub: h }));
  el.innerHTML = `<div class="sub-in"><nav class="subnav scroll" aria-label="${esc(t('portal'))}">${items.map(({ it: [k, l], first, cur, hub }) => `${first ? '<span class="sep" aria-hidden="true"></span>' : ''}<a href="#/${k}"${cur ? ' aria-current="page"' : ''}>${esc(t(l))}${hub.key === 'admin' && pendingList().length ? ` <span class="badge">${pendingList().length}</span>` : ''}</a>`).join('')}${can('app:listbuilder') ? `<a href="#/listbuilder" class="sub-tool"${r.startsWith('listbuilder') ? ' aria-current="page"' : ''}>📜 ${getLang() === 'de' ? 'Listen' : 'Lists'}</a>` : ''}</nav>
    <div class="who"><span>${esc(state.me?.display_name || '')}</span><span class="tag role-${esc(role())}">${esc(t('r_' + role()))}</span>${state.me?.content ? '<span class="tag">Content</span>' : ''}${DEMO ? '' : `<button class="link" data-out>${esc(t('sign_out'))}</button>`}</div></div>
    ${DEMO ? `<div class="demo"><b>${esc(t('demo'))}</b> · ${esc(t('demo_as'))} <select id="demoRole" aria-label="${esc(t('demo_as'))}">${opts(['guest', 'team', 'captain', 'admin'].map(x => [x, t('r_' + x)]), demoRole())}</select><button class="link" data-reset>${esc(t('demo_reset'))}</button></div>` : ''}`;
  const cur = $('[aria-current]', el); if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
}

// Cookieless visit counter (see supabase/page-views.sql): one call per page shown; admins and the demo are not counted.
let lastTracked = '', firstView = true;
function trackView(r) {
  try {
    if (DEMO || can('admin')) return;
    const path = (r || 'home').split('/')[0].replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'home';
    if (path === lastTracked || path === 'login') return; lastTracked = path;
    let ref = null;
    if (firstView && document.referrer) { try { const h = new URL(document.referrer).hostname.replace(/^(www|m|l|lm)\./, ''); if (h && h !== location.hostname.replace(/^www\./, '')) ref = h; } catch (_) {} }
    firstView = false;
    const device = matchMedia('(max-width: 700px), (pointer: coarse)').matches ? 'mobile' : 'desktop';
    db.rpc('track_view', { p_path: path, p_ref: ref, p_device: device }).catch(() => {});
  } catch (_) {}
}

export function render() {
  header(); subnav(); bottomBar(); pendingPopup();
  document.body.classList.remove('nav-open'); document.body.classList.remove('has-abar'); // app pages with a bottom action bar set it again
  const el = $('#view'); el.onclick = null; el.onchange = null;
  const r = route();
  trackView(r);
  document.body.dataset.area = ROUTES[r]?.pub || r === 'login' ? 'public' : 'portal';
  document.body.classList.toggle('dp-page', r.startsWith('deploy')); // deployment planner: board fixed, no footer on wide screens
  if (r === 'quick') { location.replace('#/portal'); if (can('team')) setTimeout(() => T.quickResult(), 50); return; }
  if (r === 'login') {
    if (!state.session) return login(el);
    // Back to an app (e.g. the collection tracker) that sent the user here to sign in
    let back = null; try { back = sessionStorage.getItem('monolith.return'); sessionStorage.removeItem('monolith.return'); } catch (e) {}
    if (back && back.startsWith('apps/')) { location.href = back; return; }
    if (back && /^#\/[a-z]+(\/\d+)?$/.test(back)) return (location.hash = back);
    return (location.hash = '#/portal');
  }
  if (/^events\/\d+$/.test(r)) { if (!state.session) { try { sessionStorage.setItem('monolith.return', '#/' + r); } catch (_) {} return login(el); } T.focusEvent(+r.slice(7)); location.replace('#/events'); return; }
  if (r.startsWith('news/')) { document.body.dataset.area = 'public'; return N.article(el, r.slice(5)); }
  if (r.startsWith('game/')) { document.title = `${t('app_missions')} · ${CONFIG.TEAM_NAME || 'Monolith'}`; return MS.missions(el, { token: r.slice(5) }); }
  if (r.startsWith('listbuilder/')) { if (!state.session) return login(el); if (!can('app:listbuilder')) { el.innerHTML = `<div class="notice">${esc(t('no_access'))}</div>`; return; } document.title = `List Builder · ${CONFIG.TEAM_NAME || 'Monolith'}`; return LB.listbuilder(el, r.slice(12)); }
  if (r.startsWith('agenda/')) { if (!state.session) return login(el); if (!can('agenda')) { el.innerHTML = `<div class="notice">${esc(t('no_access'))}</div>`; return; } document.title = `${t('nav_agenda')} · ${CONFIG.TEAM_NAME || 'Monolith'}`; const tb = visibleRoutes(hubOf('agenda')); if (tb.length > 1) { el.innerHTML = hubTabs(hubOf('agenda'), tb, 'agenda'); curTab(); return AG.agenda($('#hubpage'), r.slice(7)); } return AG.agenda(el, r.slice(7)); }
  if (r.startsWith('live/')) { document.body.dataset.area = 'public'; document.title = `${t('live_title')} · ${CONFIG.TEAM_NAME || 'Monolith'}`; return TE.live(el, r.slice(5)); }
  if (r.startsWith('sale/')) { document.body.dataset.area = 'public'; document.title = `Models for sale · ${CONFIG.TEAM_NAME || 'Monolith'}`; return SA.publicSales(el, r.slice(5)); }
  if (r.startsWith('bcp/')) { document.body.dataset.area = 'public'; return BL.bcpLive(el, r.slice(4)); }
  if (r === 'watch' || r.startsWith('watch/')) { if (!state.session) return login(el); if (!can('team')) { el.innerHTML = `<div class="notice">${esc(t('no_access'))}</div>`; return; } document.body.dataset.area = 'public'; document.title = `Live · ${CONFIG.TEAM_NAME || 'Monolith'}`; return MS.watch(el, r.slice(6) || null); }
  const R = ROUTES[r];
  if (!R) { location.hash = '#/home'; return; }
  const open = R.min === 'anon' || (String(R.min).startsWith('app:') && can(R.min));
  if (!open && !state.session) return login(el);
  if (!open && !can(R.min)) { el.innerHTML = pageHead(t(R.label), '') + `<div class="notice">${esc(t('no_access'))}</div>`; return; }
  const hub = hubOf(r), tabs = hub ? visibleRoutes(hub) : [];
  let page = el;
  if (tabs.length > 1 || (hub && hub.key === 'team' && visibleRoutes(HUBS.find(h => h.key === 'admin')).length)) {
    el.innerHTML = hubTabs(hub, tabs, r); curTab();
    page = $('#hubpage');
  }
  try { R.fn(page); const pt = typeof PTABS[r] === 'string' ? PTABS[PTABS[r]] : PTABS[r];
    if (pt) page.insertAdjacentHTML('afterbegin', `<nav class="ptabs" aria-label="${esc(t(navCur(r) === 'news' ? 'p_news' : 'p_tournaments'))}">${pt.map(([k, l]) => `<a href="#/${k}"${k === r ? ' aria-current="page"' : ''}>${esc(t(l))}</a>`).join('')}</nav>`); } catch (e) { console.error(e); el.innerHTML = `<div class="notice bad">${esc(t('error'))}: ${esc(e.message)}</div>`; }
  document.title = r === 'home' ? (CONFIG.TEAM_NAME || 'Monolith 40k') : `${t(R.label)} · ${CONFIG.TEAM_NAME || 'Monolith'}`;
}
state.render = render;
const curTab = () => { const a = $('.hubtabs [aria-current]'); if (a) { const n = a.parentElement; n.scrollLeft = a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2; } };
function hubTabs(hub, tabs, r) {
  const adm = hub.key === 'team' ? visibleRoutes(HUBS.find(h => h.key === 'admin')) : [];
  return `<nav class="hubtabs seg" aria-label="${esc(t(hub.label))}">${adm.length ? `<a href="#/${adm[0]}" class="hub-adm">⚙ ${esc(t('nav_admin'))}${pendingList().length ? ` <span class="badge">${pendingList().length}</span>` : ''}</a>` : ''}${tabs.map(k => `<a href="#/${k}"${k === r ? ' aria-current="page"' : ''}>${esc(t(TAB_LABEL[k] || ROUTES[k].label))}${k === 'members' && pendingList().length ? ` <span class="badge">${pendingList().length}</span>` : ''}</a>`).join('')}</nav><div id="hubpage"></div>`;
}

// ---------------------------------------------------------------- Auth
let lastReset = 0;
let authMode = 'in', authMsg = '', authEmail = '', resendFor = '', lastResend = 0;
// Supabase error texts → our own words
const authErr = err => { const m = String(err && err.message || err || ''), c = err && err.code || '';
  if (c === 'email_not_confirmed' || /not confirmed/i.test(m)) return 'not_confirmed';
  if (c === 'invalid_credentials' || /invalid login credentials/i.test(m)) return t('err_login');
  if (/at least|password should/i.test(m)) return t('err_pw_short');
  if (c === 'over_email_send_rate_limit' || /rate limit|too many/i.test(m)) return t('err_rate');
  return t('error') + ': ' + m; };
function login(el) {
  const up = authMode === 'up';
  el.innerHTML = `<div class="auth"><form class="card form" id="auth" novalidate><h1>${esc(authMode === 'reset' ? t('forgot') : up ? t('sign_up') : t('sign_in'))}</h1><p class="mute">${esc(t('login_sub'))}</p>
      ${up ? `<label>${esc(t('display_name'))}<input name="name" required maxlength="40" autocomplete="nickname"></label>` : ''}
      <label>${esc(t('email'))}<input name="email" type="email" required autocomplete="email" value="${esc(authEmail)}"></label>
      ${authMode !== 'reset' ? `<label>${esc(t('password'))}<input name="password" type="password" required minlength="8" autocomplete="${up ? 'new-password' : 'current-password'}"></label>` : ''}
      ${authMode !== 'reset' ? `<label class="check small"><input type="checkbox" name="remember"${localStorage.getItem('monolith.remember') === '0' ? '' : ' checked'}> ${esc(t('remember_me'))}</label>` : ''}
      ${up ? `<p class="mute small">${esc(t('signup_privacy'))} <a href="#/privacy" target="_blank">${esc(t('p_privacy'))}</a></p>` : ''}
      ${authMsg ? `<p class="notice auth-msg" role="alert">${esc(authMsg)}</p>` : ''}
      ${resendFor && authMode !== 'reset' ? `<p class="small mute resend-box">${esc(t('resend_hint'))} <button type="button" class="link" data-resend>${esc(t('resend_btn'))}</button></p>` : ''}
      <button class="btn primary block">${esc(authMode === 'reset' ? t('forgot') : up ? t('sign_up') : t('sign_in'))}</button>
      ${CONFIG.GOOGLE_LOGIN && authMode !== 'reset' ? `<button type="button" class="btn ghost block" data-google>${esc(t('google'))}</button>` : ''}
      <p class="auth-links"><button type="button" class="link" data-mode="${up ? 'in' : 'up'}">${esc(up ? t('have_account') : t('no_account'))}</button>${!up && authMode !== 'reset' ? `<button type="button" class="link" data-mode="reset">${esc(t('forgot'))}</button>` : ''}${authMode === 'reset' ? `<button type="button" class="link" data-mode="in">${esc(t('sign_in'))}</button>` : ''}</p></form></div>`;
  const f = $('#auth');
  const msgEl = $('.auth-msg', f); if (msgEl) { msgEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (/stimmt nicht|incorrect/.test(msgEl.textContent) && f.password) f.password.select(); }
  f.addEventListener('submit', async e => {
    e.preventDefault(); if (!f.reportValidity()) return;
    const btn = f.querySelector('button.primary'); if (btn.disabled) return;
    if (authMode === 'reset' && Date.now() - lastReset < 60000) { authMsg = t('reset_wait'); return render(); }
    btn.disabled = true; authMsg = ''; authEmail = f.email.value.trim();
    if (f.remember) { try { localStorage.setItem('monolith.remember', f.remember.checked ? '1' : '0'); sessionStorage.setItem('monolith.alive', '1'); } catch (_) {} }
    try {
      if (authMode === 'reset') { await db.reset(f.email.value.trim()); lastReset = Date.now(); authMsg = t('reset_sent'); }
      else if (up) { const confirm = await db.signUp(authEmail, f.password.value, f.name.value.trim());
        if (confirm === 'exists') { authMsg = t('signup_exists'); authMode = 'in'; resendFor = ''; }
        else if (confirm) { authMsg = t('check_mail_to', { email: authEmail }); resendFor = authEmail; lastResend = Date.now(); } }
      else { await db.signIn(authEmail, f.password.value); resendFor = ''; }
    } catch (err) { const m = authErr(err); if (m === 'not_confirmed') { authMsg = t('not_confirmed'); resendFor = authEmail; } else authMsg = m; }
    render();
  });
  el.onclick = async e => {
    if (e.target.closest('[data-resend]')) {
      const email = (f.email.value || resendFor).trim(); if (!email) return;
      if (Date.now() - lastResend < 60000) { authMsg = t('resend_wait'); return login(el); }
      try { await db.resend(email); lastResend = Date.now(); authMsg = t('resend_done', { email }); } catch (err) { authMsg = authErr(err); }
      authEmail = email; return login(el);
    }
    const m = e.target.closest('[data-mode]'); if (m) { authMode = m.dataset.mode; authMsg = ''; login(el); } if (e.target.closest('[data-google]')) { if (f.remember) { try { localStorage.setItem('monolith.remember', f.remember.checked ? '1' : '0'); sessionStorage.setItem('monolith.alive', '1'); } catch (_) {} } db.google().catch(err => toast(err.message, true)); } };
}

async function newPasswordDialog() {
  const r = await modal(t('new_pw_title'), `<p class="mute">${esc(t('new_pw_intro'))}</p><label>${esc(t('new_password'))}<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>`, { submit: t('save_password') });
  if (!r) return;
  try { await db.setPassword(r.password); toast(t('pw_saved')); } catch (e) { toast(t('error') + ': ' + e.message, true); newPasswordDialog(); }
}

// ---------------------------------------------------------------- Profile
function profile(el) {
  const me = state.me || {};
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const appCard = standalone ? '' : `<section class="card app-install"><h2>${esc(t('app_title'))}</h2><p class="mute">${esc(t('app_text'))}</p>
    ${canInstall() ? `<button type="button" class="btn primary" data-install>${esc(t('app_install'))}</button>` : `<p>${esc(t(ios ? 'app_ios' : 'app_android'))}</p>`}</section>`;
  el.innerHTML = pageHead(t('nav_profile'), '') + appCard + `<div class="cols"><form class="card form" id="pf"><h2>${esc(t('account'))}</h2>
      <label>${esc(t('display_name'))}<input name="display_name" required maxlength="40" value="${esc(me.display_name || '')}"></label>
      <label>${esc(t('language'))}<select name="lang">${opts([['de', 'Deutsch'], ['en', 'English']], me.lang || getLang())}</select></label>
      <p class="mute">${esc(t('role'))}: <b>${esc(t('r_' + role()))}${state.me?.content ? ' + Content' : ''}</b> · ${esc(t('linked_player'))}: <b>${esc(me.player_id ? pname(me.player_id) : t('none_linked'))}</b></p>
      <div class="form-actions"><button class="btn primary">${esc(t('save'))}</button>${DEMO ? '' : `<button type="button" class="btn ghost" data-out>${esc(t('sign_out'))}</button>`}</div></form>
    ${me.player_id && can('team') ? (() => { const pl = (state.data.players || []).find(x => x.id === me.player_id) || { name: pname(me.player_id) }; return `<form class="card form" id="bio"><h2>${esc(t('my_profile'))}</h2>
      <p class="mute small">${esc(t('my_profile_hint'))}</p>
      <div class="photo-edit">${T.avatar(pl, 'lg')}<div><p class="mute small">${esc(t('photo_hint'))}</p><button type="button" class="btn ghost sm" data-myphoto="${me.player_id}">${esc(t('photo_pick'))}</button></div></div>
      <label>${esc(t('fav_army'))}<select name="fav_army">${opts(FACTIONS, pl.fav_army || '', '–')}</select></label>
      <label>${esc(t('bio'))}<textarea name="bio" rows="4" maxlength="600" placeholder="${esc(t('bio_ph'))}">${esc(pl.bio || '')}</textarea><small class="mute"><span data-bioc>${(pl.bio || '').length}</span>/600</small></label>
      <div class="form-actions"><button class="btn primary">${esc(t('save'))}</button><a class="btn ghost" href="#/team">${esc(t('site_view'))}</a></div></form>`; })() : ''}
    ${DEMO ? '' : `<form class="card form" id="pw"><h2>${esc(t('password'))}</h2><label>${esc(t('new_password'))}<input name="password" type="password" minlength="8" required autocomplete="new-password"></label><div class="form-actions"><button class="btn primary">${esc(t('save_password'))}</button></div></form>`}</div>
    <section class="card"><h2>${esc(t('my_data'))}</h2><p class="mute">${esc(t('my_data_intro'))} <a href="#/privacy">${esc(t('p_privacy'))}</a></p>
      <div class="form-actions"><button type="button" class="btn ghost" data-export>⬇ ${esc(t('export_data'))}</button>
      ${can('admin') ? `<span class="mute small">${esc(t('delete_admin_first'))}</span>` : `<button type="button" class="btn ghost danger-text" data-delme>${esc(t('delete_account'))}</button>`}</div></section>`;
  $('#pf').addEventListener('submit', async e => { e.preventDefault(); const f = e.target; if (!f.reportValidity()) return;
    const patch = { display_name: f.display_name.value.trim(), lang: f.lang.value };
    if (await act(() => db.update('profiles', { id: me.id }, patch), null)) { Object.assign(state.me, patch); setLang(patch.lang); try { localStorage.setItem('monolith.lang', patch.lang); } catch (_) {} render(); } });
  el.onclick = async e => { if (e.target.closest('[data-install]')) { if (await installApp()) toast(t('app_done')); return profile(el); } const b = e.target.closest('[data-myphoto]'); if (b) T.changePhoto(+b.dataset.myphoto);
    if (e.target.closest('[data-export]')) exportMyData();
    if (e.target.closest('[data-delme]')) deleteMe(); };
  const bio = $('#bio'); if (bio) {
    bio.bio.addEventListener('input', () => { $('[data-bioc]', bio).textContent = bio.bio.value.length; });
    bio.addEventListener('submit', async e => { e.preventDefault();
      await act(() => db.update('players', { id: me.player_id }, { fav_army: bio.fav_army.value || null, bio: bio.bio.value.trim() || null }), ['players'], t('profile_saved')); }); }
  const pw = $('#pw'); if (pw) pw.addEventListener('submit', async e => { e.preventDefault(); if (!pw.reportValidity()) return; await act(() => db.setPassword(pw.password.value), null); pw.reset(); });
}

// ---------------------------------------------------------------- Members
// ---------------------------------------------------------------- GDPR: own data export and account deletion
async function exportMyData() {
  const uid = state.session?.user?.id; if (!uid) return;
  const safe = async f => { try { return await f(); } catch (e) { return null; } };
  const out = { exported_at: new Date().toISOString(), account: { email: state.session.user.email, ...(state.me || {}) } };
  const pid = state.me?.player_id;
  if (pid) { out.player = (state.data.players || []).find(p => p.id === pid) || null; out.team_games = (state.data.matches || []).filter(m => m.player_id === pid || m.opp_player_id === pid); out.rsvps = (state.data.rsvps || []).filter(r => r.player_id === pid); out.payments = (state.data.payments || []).filter(r => r.player_id === pid); }
  out.match_history = await safe(() => db.list('personal_games', ['played_on', 'desc']));
  out.paint_recipes = (await safe(() => db.list('paint_recipes', ['updated_at', 'desc'])) || []).filter(r => r.user_id === state.session?.user?.id);
  out.collection = await safe(async () => (await db.list('collections')).filter(c => c.user_id === uid));
  out.news_articles = await safe(async () => (await db.list('news')).filter(n => n.author_id === uid));
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `monolith-meine-daten-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
  toast(t('export_done'));
}
async function deleteMe() {
  const r = await modal(t('delete_account'), `<p>${esc(t('delete_account_q'))}</p><label>${esc(t('delete_type'))}<input name="confirm" autocomplete="off" required></label>`, { submit: t('delete_account'), danger: true });
  if (!r) return;
  if ((r.confirm || '').trim().toUpperCase() !== t('delete_word')) return toast(t('delete_word_wrong'), true);
  try { await db.rpc('delete_my_account'); } catch (e) { return toast(t('error') + ': ' + e.message, true); }
  try { navigator.serviceWorker && navigator.serviceWorker.controller && navigator.serviceWorker.controller.postMessage('clear-data'); } catch (_) {}
  H.resetHistory(); await db.signOut().catch(() => {}); state.session = null; state.me = null; state.data = {}; location.hash = '#/home'; render(); toast(t('account_deleted'));
}

// ---------------------------------------------------------------- Admin: accounts and players
let mList = [], mails = {};
async function loadEmails() { try { mails = Object.fromEntries(((await db.rpc('admin_account_emails')) || []).map(x => [x.id, x])); } catch (e) { mails = {}; } }
// ---------------------------------------------------------------- Visitor statistics (admins only)
let trDays = 30;
const PATH_LABEL = { home: 'p_home', news: 'p_news', gallery: 'p_gallery', team: 'p_team', results: 'p_results', upcoming: 'p_events', apps: 'p_apps', recipes: 'app_recipes', privacy: 'p_privacy', portal: 'nav_home', history: 'nav_history', data: 'nav_data', mystats: 'nav_mystats', matches: 'nav_matches', archive: 'nav_archive', events: 'nav_events', calendar: 'nav_calendar', teams: 'nav_teams', newsedit: 'nav_newsedit', profile: 'nav_profile', roster: 'nav_roster', matrix: 'nav_matrix', stats: 'nav_stats', live: 'live_title' };
async function traffic(el) {
  el.innerHTML = pageHead(t('nav_traffic'), t('traffic_intro')) + `<p class="mute">${esc(t('loading'))}</p>`;
  let s; try { s = await db.rpc('view_stats', { p_days: trDays }); } catch (e) { el.innerHTML += `<div class="notice bad">${esc(e.message)}</div>`; return; }
  if (location.hash !== '#/traffic') return;
  const daily = s.daily || [], max = Math.max(1, ...daily.map(d => d.views));
  const lab = p => PATH_LABEL[p] ? t(PATH_LABEL[p]) : p;
  const dev = s.devices || {}, devT = Object.values(dev).reduce((a, b) => a + b, 0) || 1;
  const fmtD = d => new Date(d + 'T12:00:00').toLocaleDateString(getLang() === 'de' ? 'de-AT' : 'en-GB', { day: 'numeric', month: 'numeric' });
  const step = Math.ceil(daily.length / 10);
  el.innerHTML = pageHead(t('nav_traffic'), t('traffic_intro')) +
    `<div class="seg" role="group">${[7, 30, 90, 365].map(d => `<button type="button" data-trd="${d}" aria-pressed="${trDays === d}">${esc(t('traffic_days', { n: d }))}</button>`).join('')}</div>
    <section class="stats"><div><b class="num">${s.today?.views ?? 0}</b><span>${esc(t('traffic_today_views'))}</span></div><div><b class="num">${s.today?.visitors ?? 0}</b><span>${esc(t('traffic_today_visitors'))}</span></div>
      <div><b class="num">${s.total?.views ?? 0}</b><span>${esc(t('traffic_views_n', { n: trDays }))}</span></div><div><b class="num">${s.total?.visitors ?? 0}</b><span>${esc(t('traffic_visits_n', { n: trDays }))}</span></div></section>
    <section class="card"><h2>${esc(t('traffic_daily'))}</h2>
      <div class="tr-chart" role="img" aria-label="${esc(t('traffic_daily'))}">${daily.map((d, i) => `<div class="tr-col" title="${esc(fmtD(d.day))}: ${d.views} ${esc(t('traffic_views'))}, ${d.visitors} ${esc(t('traffic_visitors'))}"><i style="height:${Math.round(d.views / max * 100)}%"></i><b style="height:${Math.round(d.visitors / max * 100)}%"></b><small>${i % step === 0 ? esc(fmtD(d.day)) : ''}</small></div>`).join('')}</div>
      <p class="mute small"><span class="tr-key v"></span> ${esc(t('traffic_views'))} · <span class="tr-key u"></span> ${esc(t('traffic_visitors'))} · ${esc(t('traffic_max', { n: max }))}</p></section>
    <div class="cols">
      <section class="card"><h2>${esc(t('traffic_pages'))}</h2>${(s.pages || []).length ? `<table class="compact-stat"><tbody>${s.pages.map(p => `<tr><td>${esc(lab(p.path))}</td><td class="r num">${p.views}</td></tr>`).join('')}</tbody></table>` : empty()}</section>
      <section class="card"><h2>${esc(t('traffic_sources'))}</h2>${(s.refs || []).length ? `<table class="compact-stat"><tbody>${s.refs.map(p => `<tr><td>${esc(p.ref)}</td><td class="r num">${p.views}</td></tr>`).join('')}</tbody></table>` : `<p class="mute">${esc(t('traffic_no_refs'))}</p>`}
        <h2 style="margin-top:20px">${esc(t('traffic_devices'))}</h2><p>${esc(t('traffic_mobile'))} <b class="num">${Math.round((dev.mobile || 0) / devT * 100)}%</b> · ${esc(t('traffic_desktop'))} <b class="num">${Math.round((dev.desktop || 0) / devT * 100)}%</b></p></section></div>`;
  el.onclick = e => { const b = e.target.closest('[data-trd]'); if (b) { trDays = +b.dataset.trd; traffic(el); } };
}

// ---------------------------------------------------------------- Activity log (admins only)
let logWho = '';
async function activityLog(el) {
  el.innerHTML = pageHead(t('nav_log'), t('changelog_intro')) + `<p class="mute">${esc(t('loading'))}</p>`;
  let rows; try { rows = await db.list('activity_log', ['at', 'desc']); } catch (e) { el.innerHTML += `<div class="notice bad">${esc(e.message)}</div>`; return; }
  if (location.hash !== '#/log') return;
  const names = [...new Set(rows.map(r => r.actor_name))].sort();
  const list = rows.filter(r => !logWho || r.actor_name === logWho).slice(0, 300);
  const day = r => r.at.slice(0, 10); let last = '';
  const line = r => { const n = r.n > 1 ? t('log_' + r.action + '_n', { n: r.n }) : t('log_' + r.action);
    const time = new Date(r.at).toLocaleTimeString(getLang() === 'de' ? 'de-AT' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
    return `<li><span class="mute num">${esc(time)}</span><span><b>${esc(r.actor_name || '?')}</b> ${esc(n)}${r.label ? ` <span class="mute">· ${esc(r.label)}</span>` : ''}</span></li>`; };
  el.innerHTML = pageHead(t('nav_log'), t('changelog_intro')) +
    `<form class="filters card"><label>${esc(t('player'))}<select id="logwho">${opts([['', t('log_all')], ...names.map(x => [x, x])], logWho)}</select></label></form>
    ${list.length ? `<section class="card"><ul class="log">${list.map(r => { const d = day(r); const h = d !== last ? `<li class="day">${esc(fmtDate(d))}</li>` : ''; last = d; return h + line(r); }).join('')}</ul></section>` : empty()}`;
  $('#logwho').addEventListener('change', e => { logWho = e.target.value; activityLog(el); });
}

async function members(el) {
  el.innerHTML = pageHead(t('nav_members'), t('admin_intro')) + `<p class="mute">${esc(t('loading'))}</p>`;
  try { mList = await db.list('profiles', ['created_at', 'desc']); } catch (e) { el.innerHTML += `<div class="notice bad">${esc(e.message)}</div>`; return; }
  await loadEmails();
  if (location.hash !== '#/members') return;
  drawMembers(el);
}
function roleCell(p, me) {
  const tag = `<span class="tag role-${esc(p.role)}">${esc(t('r_' + p.role))}</span>`;
  const sel = roles => `<select data-role="${esc(p.id)}" aria-label="${esc(t('role'))}">${opts(roles.map(r => [r, t('r_' + r)]), p.role)}</select>`;
  if (me) return p.role === 'admin' ? `${sel(['admin', 'captain', 'team', 'honorary', 'reserve'])}<br><small class="mute">${esc(t('adm_self_hint'))}</small>` : tag;
  if (isOwner()) return sel(['guest', 'reserve', 'team', 'honorary', 'captain', 'admin']);
  if (p.role === 'admin') return `${tag} <span class="mute small" title="${esc(t('adm_owner_only'))}">🔒</span>`;
  return sel(['guest', 'reserve', 'team', 'honorary', 'captain']);
}
function drawMembers(el) {
  const list = mList.slice().sort((a, b) => (a.role === 'guest' && !a.reviewed_at ? 0 : 1) - (b.role === 'guest' && !b.reviewed_at ? 0 : 1) || (b.created_at || '').localeCompare(a.created_at || ''));
  const waiting = p => p.role === 'guest' && !p.reviewed_at;
  const ps = players(true).slice().sort((a, b) => (b.active - a.active) || (a.sort - b.sort) || a.name.localeCompare(b.name));
  const games = id => (state.data.matches || []).filter(m => m.player_id === id || m.opp_player_id === id).length;
  const accountsOf = id => mList.filter(p => p.player_id === id).map(p => p.display_name || '?');
  el.innerHTML = pageHead(t('nav_members'), t('admin_intro')) +
    `<section class="card"><h2>${esc(t('adm_accounts'))} <span class="mute small">(${list.length})</span></h2><p class="mute small">${esc(t('adm_accounts_hint'))}</p>
      <div class="scroll"><table class="stack adm"><thead><tr><th>${esc(t('display_name'))}</th><th>${esc(t('role'))}</th><th title="${esc(t('content_hint'))}">Content</th><th>${esc(t('linked_player'))}</th><th>${esc(t('joined'))}</th><th></th></tr></thead><tbody>
      ${list.map(p => { const me = p.id === state.me?.id; return `<tr${waiting(p) ? ' class="pending"' : ''}><td><b>${esc(p.display_name || '')}</b>${me ? ' <span class="tag">★</span>' : ''}${mails[p.id]?.email ? `<br><a class="mail" href="mailto:${esc(mails[p.id].email)}">${esc(mails[p.id].email)}</a>` : ''}${waiting(p) ? ` <span class="tag warn-tag">${esc(t('waiting'))}</span><span class="pend-btns"><button type="button" class="btn primary xs" data-approve="${esc(p.id)}">${esc(t('pend_approve'))}</button><button type="button" class="btn ghost xs" data-keepguest="${esc(p.id)}">${esc(t('pend_keep'))}</button></span>` : ''}</td>
        <td>${roleCell(p, me)}</td>
        <td><label class="switch" title="${esc(t('content_hint'))}"><input type="checkbox" data-content="${esc(p.id)}"${p.content ? ' checked' : ''} aria-label="Content: ${esc(p.display_name || '')}"></label></td>
        <td>${!isOwner() && ownerPlayer(p.player_id) ? `<span title="${esc(t('adm_owner_only'))}">${esc(pname(p.player_id))} 🔒</span>` : `<select data-link="${esc(p.id)}" aria-label="${esc(t('linked_player'))}">${opts([...players(true).filter(q => isOwner() || !ownerPlayer(q.id) || q.id === p.player_id).map(q => [q.id, q.name + (q.active ? '' : ' (' + t('inactive') + ')')]), ['__new', '+ ' + t('adm_new_player')]], p.player_id, t('none_linked'))}</select>`}</td>
        <td class="nowrap">${esc((p.created_at || '').slice(0, 10))}</td>
        <td class="r">${me ? '' : p.role === 'admin' ? `<span class="mute small" title="${esc(t('adm_admin_nodel'))}">🔒</span>` : `<button type="button" class="icon" data-deluser="${esc(p.id)}" aria-label="${esc(t('adm_del_account'))}: ${esc(p.display_name || '')}">🗑</button>`}</td></tr>`; }).join('')}
      </tbody></table></div></section>
    <section class="card"><h2>${esc(t('adm_players'))} <span class="mute small">(${ps.length})</span></h2><p class="mute small">${esc(t('adm_players_hint'))}</p>
      <form class="adm-add" id="addp"><input name="name" required maxlength="40" placeholder="${esc(t('adm_player_name'))}" aria-label="${esc(t('adm_player_name'))}"><button class="btn primary">+ ${esc(t('adm_add_player'))}</button></form>
      <div class="scroll"><table class="stack adm"><thead><tr><th>${esc(t('player'))}</th><th>${esc(t('active'))}</th><th>${esc(t('adm_accounts'))}</th><th class="r">${esc(t('games'))}</th><th></th></tr></thead><tbody>
      ${ps.map(q => `<tr${q.active ? '' : ' class="inactive"'}><td><input class="rename" data-rename="${q.id}" value="${esc(q.name)}" maxlength="40" aria-label="${esc(t('player'))}"><input class="rename bcpname" data-bcpname="${q.id}" value="${esc(q.bcp_name || '')}" maxlength="60" placeholder="${esc(t('bcp_name_ph'))}" aria-label="${esc(t('bcp_name_ph'))}"></td>
        <td><label class="switch"><input type="checkbox" data-active="${q.id}"${q.active ? ' checked' : ''}> <span>${esc(q.active ? t('active') : t('inactive'))}</span></label><br><label class="switch"><input type="checkbox" data-honorary="${q.id}"${q.honorary ? ' checked' : ''}> <span>${esc(t('honorary'))}</span></label><br><label class="switch" title="${esc(t('reserve_hint'))}"><input type="checkbox" data-reserve="${q.id}"${q.reserve ? ' checked' : ''}> <span>${esc(t('r_reserve'))}</span></label></td>
        <td>${accountsOf(q.id).map(esc).join(', ') || '<span class="mute">–</span>'}</td><td class="r num">${games(q.id)}</td>
        <td class="r"><button type="button" class="icon" data-delplayer="${q.id}" aria-label="${esc(t('delete'))}: ${esc(q.name)}">🗑</button></td></tr>`).join('')}
      </tbody></table></div></section>`;
  const reload = async () => { mList = await db.list('profiles', ['created_at', 'desc']).catch(() => mList); await loadEmails(); await loadPending(); render(); };
  $('#addp').onsubmit = async e => { e.preventDefault(); const name = e.target.name.value.trim(); if (!name) return;
    if (await act(() => db.insert('players', { name, sort: players(true).length + 1, active: true, armies: [] }), ['players'], t('adm_player_added', { name }))) { await state.reloadPublic?.(); } };
  el.onclick = async e => {
    const ap = e.target.closest('[data-approve]'), kg = e.target.closest('[data-keepguest]'), du = e.target.closest('[data-deluser]'), dp = e.target.closest('[data-delplayer]');
    if (ap) { if (await act(() => db.update('profiles', { id: ap.dataset.approve }, { role: 'team', reviewed_at: new Date().toISOString() }), null, t('pend_approved'))) await reload(); }
    if (kg) { if (await act(() => db.update('profiles', { id: kg.dataset.keepguest }, { reviewed_at: new Date().toISOString() }), null, t('pend_kept'))) await reload(); }
    if (du) { const p = mList.find(x => x.id === du.dataset.deluser);
      if (await confirmBox(t('adm_del_account_q', { name: p?.display_name || '?' })) && await act(() => db.rpc('admin_delete_user', { p_id: p.id }), null, t('adm_account_deleted'))) await reload(); }
    if (dp) { const q = playerById(dp.dataset.delplayer); const n = games(q.id);
      if (!await confirmBox(n ? t('adm_del_player_games', { name: q.name, n }) : t('adm_del_player_q', { name: q.name }))) return;
      if (await act(() => db.remove('players', { id: q.id }), ['players', 'matches', 'rsvps', 'payments', 'ratings'], t('adm_player_deleted', { name: q.name }))) await reload(); }
  };
  el.onchange = async e => {
    const r = e.target.closest('[data-role]'), l = e.target.closest('[data-link]'), a = e.target.closest('[data-active]'), rn = e.target.closest('[data-rename]');
    const rv = e.target.closest('[data-reserve]'); if (rv) { if (await act(() => db.update('players', { id: +rv.dataset.reserve }, { reserve: rv.checked }), ['players'])) await state.reloadPublic?.(); return; }
    const ct = e.target.closest('[data-content]'), hn = e.target.closest('[data-honorary]'), bn = e.target.closest('[data-bcpname]');
    if (bn) { await act(() => db.update('players', { id: +bn.dataset.bcpname }, { bcp_name: bn.value.trim() || null }), ['players'], t('saved')); return; }
    if (hn) { if (await act(() => db.update('players', { id: +hn.dataset.honorary }, { honorary: hn.checked }), ['players'])) await state.reloadPublic?.(); return; }
    if (ct) { if (await act(() => db.update('profiles', { id: ct.dataset.content }, ct.checked ? { content: true, reviewed_at: new Date().toISOString() } : { content: false }), null, ct.checked ? t('content_on') : t('content_off'))) { if (ct.dataset.content === state.me?.id) await refreshMe(); await reload(); } else ct.checked = !ct.checked; return; }
    if (r) { const prof = mList.find(x => x.id === r.dataset.role); const self = prof && prof.id === state.me?.id;
      if (self && r.value !== 'admin' && !await confirmBox(t('adm_giveup_q'))) { r.value = 'admin'; return; }
      if (await act(() => db.update('profiles', { id: r.dataset.role }, { role: r.value, reviewed_at: new Date().toISOString() }), null)) { if (self) { await refreshMe(); location.hash = '#/portal'; } if (['honorary', 'reserve'].includes(r.value) || ['honorary', 'reserve'].includes(prof.role)) await state.reloadPublic?.(); await reload(); } else r.value = prof.role; }
    if (l && l.value === '__new') {
      const prof = mList.find(x => x.id === l.dataset.link);
      const res = await modal(t('adm_new_player'), `<label>${esc(t('adm_player_name'))}<input name="name" required maxlength="40" value="${esc(prof?.display_name || '')}"></label><p class="mute small">${esc(t('adm_new_player_hint', { name: prof?.display_name || '' }))}</p>`, { submit: t('adm_create_link') });
      if (!res || !res.name.trim()) { l.value = prof?.player_id || ''; return; }
      let created = null;
      if (await act(async () => { created = await db.insert('players', { name: res.name.trim(), sort: players(true).length + 1, active: true, armies: [] }); await db.update('profiles', { id: prof.id }, { player_id: created.id }); }, ['players'], t('adm_linked', { name: res.name.trim() }))) await reload();
      return;
    }
    if (l) { if (await act(() => db.update('profiles', { id: l.dataset.link }, { player_id: l.value ? +l.value : null }), null)) await reload(); }
    if (a) await act(() => db.update('players', { id: +a.dataset.active }, { active: a.checked }), ['players']);
    if (rn) { const name = rn.value.trim(); if (name) await act(() => db.update('players', { id: +rn.dataset.rename }, { name }), ['players']); }
  };
}

// ---------------------------------------------------------------- Boot
async function loadPublic() {
  const [players, results, events, news, siteRows, appRows] = await Promise.all([...['public_players', 'public_results', 'public_events'].map(n => db.rpc(n).catch(() => [])),
    db.list('news', ['created_at', 'desc']).catch(() => []), db.list('site_content').catch(() => []), db.list('app_settings').catch(() => [])]);
  state.apps = { ...(state.apps || {}), cfg: Object.fromEntries((appRows || []).map(r => [r.key, r])) };
  const site = Object.fromEntries((siteRows || []).map(r => [r.key, r.value]));
  state.pub = { players, results, events, news: news.filter(N.isLive).sort((a, b) => String(N.pubDate(b)).localeCompare(String(N.pubDate(a)))), site };
}
state.reloadPublic = loadPublic;
async function refreshMe() {
  if (!state.session) { state.me = null; return; }
  try { state.me = await db.me(state.session.user.id); } catch (e) { state.me = null; }
  try { const g = await db.list('app_grants'); state.apps = { ...(state.apps || {}), grants: new Set((g || []).filter(x => x.user_id === state.session.user.id).map(x => x.app_key)) }; } catch (e) { state.apps = { ...(state.apps || {}), grants: new Set() }; }
  if (DEMO && state.me) state.me.role = demoRole();
  if (state.me && state.me.lang) { setLang(state.me.lang); try { localStorage.setItem('monolith.lang', state.me.lang); } catch (_) {} }
  await loadPending();
  state.agenda = state.me && ['team', 'honorary', 'captain', 'admin'].includes(state.me.role) ? await AG.access() : false;
}
// ---------------------------------------------------------------- New sign-ups waiting for an admin
// Owners (Miki, David): the only ones who give or take the admin role
const isOwner = () => can('admin') && !!state.me && (state.ownerPlayers || []).map(Number).includes(+state.me.player_id);
const ownerPlayer = id => (state.ownerPlayers || []).map(Number).includes(+id);
const pendingList = () => (can('admin') && state.pending) || [];
async function loadPending() {
  if (!can('admin')) { state.pending = []; state.ownerPlayers = []; return; }
  try { state.ownerPlayers = (await db.rpc('owner_players')) || []; } catch (e) { state.ownerPlayers = []; }
  try { state.pending = (await db.list('profiles', ['created_at', 'desc'])).filter(p => p.role === 'guest' && !p.reviewed_at && p.id !== state.me?.id); } catch (e) { state.pending = []; }
}
function pendingPopup() {
  let box = $('#pending');
  const list = pendingList(); const r = route();
  let hidden = false; try { hidden = sessionStorage.getItem('monolith.pendingSeen') === list.map(p => p.id).join(','); } catch (_) {}
  if (!list.length || hidden || r === 'members' || r === 'login' || r.startsWith('live/') || r.startsWith('sale/')) { if (box) box.remove(); return; }
  if (!box) { box = document.createElement('aside'); box.id = 'pending'; box.className = 'pending-pop'; box.setAttribute('role', 'status'); document.body.appendChild(box); }
  box.innerHTML = `<div><b>🔔 ${esc(t(list.length === 1 ? 'pend_one' : 'pend_many', { n: list.length }))}</b><p class="mute small">${list.slice(0, 3).map(p => esc(p.display_name || '?')).join(', ')}${list.length > 3 ? ' …' : ''}</p></div>
    <div class="pp-actions"><a class="btn primary sm" href="#/members">${esc(t('pend_open'))}</a><button type="button" class="btn ghost sm" data-pendlater>${esc(t('pend_later'))}</button></div>`;
  box.onclick = e => { if (e.target.closest('[data-pendlater]')) { try { sessionStorage.setItem('monolith.pendingSeen', list.map(p => p.id).join(',')); } catch (_) {} box.remove(); } };
}
setInterval(async () => { if (can('admin') && !document.hidden) { const before = pendingList().length; await loadPending(); if (pendingList().length !== before) render(); } }, 60000);
// Read before the Supabase client parses (and clears) the address: did the user arrive from an e-mail link?
const LINK_HASH = location.hash + location.search;
const FROM_MAIL_LINK = /access_token=|[?&]code=|type=(recovery|signup|magiclink|invite)/.test(LINK_HASH);
const FROM_RECOVERY = /type=recovery/.test(LINK_HASH);
let recoveryShown = false;
async function boot() {
  let saved = null; try { saved = localStorage.getItem('monolith.lang'); } catch (e) {}
  setLang(saved || CONFIG.DEFAULT_LANG || (navigator.language || 'de').slice(0, 2));
  $('#view').innerHTML = `<p class="mute">${esc(t('loading'))}</p>`;
  const hashErr = /error_code=([a-z_]+)/.exec(location.hash) || /error=([a-z_]+)/.exec(location.hash);
  if (hashErr) { authMode = /otp_expired|access_denied/.test(hashErr[1]) ? 'reset' : 'in'; authMsg = t('link_expired'); history.replaceState(null, '', location.pathname + '#/login'); }
  try { state.session = await db.session(); } catch (e) { state.session = null; }
  // "Stay signed in" unticked: the login ends when the browser is closed (a new browser session has no 'alive' mark)
  try { if (state.session && !DEMO && !FROM_MAIL_LINK && !cameFromRecovery() && localStorage.getItem('monolith.remember') === '0' && !sessionStorage.getItem('monolith.alive')) { await db.signOut(); state.session = null; }
    else sessionStorage.setItem('monolith.alive', '1'); } catch (_) {}
  await Promise.all([refreshMe(), loadPublic()]);
  if (can('team')) await loadData(); else if (state.session) await loadData(['players']).catch(() => {});
  render(); NT.bindBell(); NT.startNotes();
  if ((FROM_RECOVERY || cameFromRecovery()) && state.session) { recoveryShown = true; if (!location.hash.startsWith('#/')) location.hash = '#/portal'; newPasswordDialog(); }
  db.onAuth(async (ev, session) => {
    if (ev === 'TOKEN_REFRESHED' || ev === 'INITIAL_SESSION') { state.session = session; return; }
    if (ev === 'PASSWORD_RECOVERY') { if (recoveryShown) return; recoveryShown = true; state.session = session; await refreshMe(); location.hash = '#/portal'; render(); return newPasswordDialog(); }
    state.session = session; await refreshMe(); if (can('team')) await loadData(); render(); NT.startNotes();
  });
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
// Phone tables: label each cell with its column header
new MutationObserver(() => { for (const td of document.querySelectorAll('table.stack td:not([data-l])')) { const tb = td.closest('table'); const th = tb.tHead && tb.tHead.rows[0] && tb.tHead.rows[0].cells[td.cellIndex]; td.dataset.l = th ? th.textContent : ''; } })
  .observe(document.getElementById('view'), { childList: true, subtree: true });
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.lang) { setLang(b.dataset.lang); try { localStorage.setItem('monolith.lang', b.dataset.lang); } catch (_) {} if (state.me) { state.me.lang = b.dataset.lang; db.update('profiles', { id: state.me.id }, { lang: b.dataset.lang }).catch(() => {}); } render(); }
  if (b.dataset.out !== undefined) { document.body.classList.remove('nav-open'); H.resetHistory();
    db.signOut().then(() => { state.session = null; state.me = null; state.data = {}; location.hash = '#/home'; render(); toast(t('signed_out')); }); }
  if (DEMO && b.dataset.reset !== undefined) resetDemo(); // only the demo bar's reset button
  if (b.id === 'menuBtn') { const o = document.body.classList.toggle('nav-open'); b.setAttribute('aria-expanded', o); }
});
// Installable app: service worker + remember the install prompt (Android/Chrome) for the profile page
// "Install as app": Android/Chrome hand over the install prompt; on iPhone it goes through Share → Add to Home Screen
let installEv = null; window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEv = e; document.body.classList.add('can-install'); });
window.addEventListener('appinstalled', () => { installEv = null; document.body.classList.remove('can-install'); toast(t('pwa_done')); });
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
document.addEventListener('click', async e => { if (!e.target.closest('[data-install]')) return;
  if (installEv) { installEv.prompt(); try { await installEv.userChoice; } catch (_) {} installEv = null; document.body.classList.remove('can-install'); return; }
  modal(t('pwa_title'), `<p>${esc(/iphone|ipad|ipod/i.test(navigator.userAgent) ? t('pwa_ios') : t('pwa_other'))}</p>`, { submit: t('close'), single: true }); });
if ('serviceWorker' in navigator && location.protocol === 'https:') window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
export const canInstall = () => !!installPrompt;
export async function installApp() { if (!installPrompt) return false; installPrompt.prompt(); const r = await installPrompt.userChoice.catch(() => null); installPrompt = null; return r && r.outcome === 'accepted'; }
document.addEventListener('click', e => { if (e.target.closest('[data-quick]')) { e.preventDefault(); T.quickResult(); } });
document.addEventListener('change', async e => { if (e.target.id === 'demoRole') { setDemoRole(e.target.value); await refreshMe(); await loadData(); render(); } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - state.loadedAt > 60000) Promise.all([loadPublic(), can('team') ? loadData() : null]).then(render); });
boot();
