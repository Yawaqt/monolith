// Data access: Supabase when configured, otherwise a demo backend in localStorage.
import { CONFIG } from './config.js?v=202612261401';

export const DEMO = !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY;
export const TABLES = ['players', 'matches', 'events', 'rsvps', 'payments', 'ratings', 'opponent_teams', 'pairings', 'settings', 'tevents', 'tevent_rounds', 'news', 'training_seats'];
// Tables whose API columns are restricted (never select *)
const COLS = { tevents: 'id,title,event_id,size,rules,lineup,bench,bcp_url,share_code,created_by,created_at,updated_at,matrix,opponents,notes' }; // never share_pw
const cols = t => COLS[t] || '*';
const KEYS = { agenda_votes: ['item_id', 'user_id'], agenda_members: ['list_id', 'user_id'], rsvps: ['event_id', 'player_id'], training_seats: ['event_id', 'table_no', 'seat'], ratings: ['player_id', 'faction'], settings: ['key'], collections: ['user_id'], profiles: ['id'], site_content: ['key'], app_settings: ['key'], app_grants: ['app_key', 'user_id'] };

let sb = null, recoveryEvent = false;
export const cameFromRecovery = () => recoveryEvent;
export async function client() {
  if (DEMO) return null;
  if (!sb) {
    const { createClient } = await import('./vendor/supabase.js');
    sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    // The recovery event can fire while the page is still starting, before the app listens – remember it.
    sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') recoveryEvent = true; });
  }
  return sb;
}
const fail = e => { const err = new Error(e.message || String(e)); err.code = e.code; throw err; };

// ---------------- Supabase ----------------
const real = {
  async session() { const c = await client(); const { data } = await c.auth.getSession(); return data.session; },
  onAuth(cb) { client().then(c => c.auth.onAuthStateChange((ev, s) => cb(ev, s))); },
  async signIn(email, password) { const c = await client(); const { error } = await c.auth.signInWithPassword({ email, password }); if (error) fail(error); },
  async signUp(email, password, display_name) {
    const c = await client();
    const { data, error } = await c.auth.signUp({ email, password, options: { data: { display_name }, emailRedirectTo: location.origin + location.pathname } });
    if (error) fail(error);
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) return 'exists'; // address already registered (Supabase hides this on purpose)
    return !data.session; // true = must confirm email
  },
  async resend(email) { const c = await client(); const { error } = await c.auth.resend({ type: 'signup', email, options: { emailRedirectTo: location.origin + location.pathname } }); if (error) fail(error); },
  async google() { const c = await client(); const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }); if (error) fail(error); },
  async reset(email) { const c = await client(); const { error } = await c.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }); if (error) fail(error); },
  async setPassword(password) { const c = await client(); const { error } = await c.auth.updateUser({ password }); if (error) fail(error); },
  async signOut() { const c = await client(); await c.auth.signOut(); },
  async me(uid) { const c = await client(); const { data, error } = await c.from('profiles').select('*').eq('id', uid).maybeSingle(); if (error) fail(error); return data; },
  async list(table, order) {
    const c = await client(); let q = c.from(table).select(cols(table));
    if (order) q = q.order(order[0], { ascending: order[1] !== 'desc' });
    const { data, error } = await q; if (error) fail(error); return data || [];
  },
  async get(table, match) { const c = await client(); const { data, error } = await c.from(table).select(cols(table)).match(match).maybeSingle(); if (error) fail(error); return data; },
  async insert(table, row) { const c = await client(); const { data, error } = await c.from(table).insert(row).select(cols(table)).single(); if (error) fail(error); return data; },
  async update(table, match, patch) { const c = await client(); const { data, error } = await c.from(table).update(patch).match(match).select(cols(table)); if (error) fail(error); if (!data || !data.length) fail({ message: 'not allowed' }); return data[0]; },
  async remove(table, match) { const c = await client(); const { error } = await c.from(table).delete().match(match); if (error) fail(error); },
  async upsert(table, row) { const c = await client(); const { data, error } = await c.from(table).upsert(row, { onConflict: (KEYS[table] || ['id']).join(',') }).select(cols(table)).single(); if (error) fail(error); return data; },
  async fn(name, body) { const c = await client(); const { data, error } = await c.functions.invoke(name, { body });
    if (error) { let msg = error.message; try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (_) {} const e = new Error(msg); e.code = msg; throw e; } return data; },
  async rpc(name, args) { const c = await client(); const { data, error } = await c.rpc(name, args); if (error) fail(error); return data ?? []; },
  // Upload a picture to the public "media" bucket and return its public URL
  async upload(path, blob) {
    const c = await client(); const { error } = await c.storage.from('media').upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: true, cacheControl: '31536000' });
    if (error) fail(error); return c.storage.from('media').getPublicUrl(path).data.publicUrl;
  },
  // Live updates: calls cb() whenever one of the tables changes on the server
  subscribe(tables, cb) { client().then(c => { let ch = c.channel('live-' + tables.join('-')); for (const t of tables) ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, cb); ch.subscribe(); }).catch(() => {}); },
};

// ---------------- Demo (localStorage) ----------------
const DK = 'monolith.demo.v1';
let store = null;
function load() {
  if (store) return store;
  try { store = JSON.parse(localStorage.getItem(DK)); } catch (e) { store = null; }
  if (!store) resetDemo(false);
  return store;
}
function persist() { try { localStorage.setItem(DK, JSON.stringify(store)); } catch (e) {} }
export function resetDemo(reload = true) {
  const d = JSON.parse(JSON.stringify(window.DEMO_DATA || {}));
  store = { tables: {}, profiles: [], seq: {}, role: 'admin' };
  for (const t of TABLES) store.tables[t] = d[t] || [];
  store.tables.collections = [];
  { const F = ['Necrons', 'Orks', 'Aeldari', 'Space Marines', 'Tyranids', 'Death Guard', "T'au Empire", 'Adepta Sororitas']; let seed = 7; const rnd = n => { seed = (seed * 9301 + 49297) % 233280; return Math.floor(seed / 233280 * n); };
    store.tables.personal_games = [...Array(40)].map((_, i) => ({ id: i + 1, user_id: i % 6 ? 'demo-u' + (i % 6) : 'demo-user', played_on: `2026-${String(1 + (i % 11)).padStart(2, '0')}-${String(1 + rnd(27)).padStart(2, '0')}`, army: F[rnd(8)], opp_army: F[rnd(8)], my_score: 40 + rnd(60), opp_score: 40 + rnd(60), kind: i % 3 ? 'Casual' : 'Tournament', event: i % 3 ? null : 'Demo Cup', notes: null })); }
  store.tables.site_content = [{ key: 'about', value: { text: 'Wir sind Monolith 40k – ein kompetitives Warhammer-40k-Team aus Wien. Wir spielen Singles und Teamturniere in ganz Österreich und trainieren jede Woche zusammen.' } }];
  for (const e of store.tables.events || []) { e.ends_on = e.ends_on || e.starts_on; if (e.kind !== 'Singles' && e.kind !== 'Team Tournament') e.kind = /\bteams?\b/i.test(e.title) ? 'Team Tournament' : 'Singles'; if (e.kind === 'Singles') e.team_size = null; }
  if (!store.tables.news.length) store.tables.news = [{ id: 1, title: 'Willkommen auf der neuen Monolith-Seite', body: 'Ab sofort findet ihr hier **Turnierberichte**, Ergebnisse und alles rund ums Team.\n\n## Was kommt\n- Berichte von jedem Turnier\n- Bilder unserer Armeen\n\nFolgt uns auch auf [Instagram](https://www.instagram.com/monolith40k/).', cover_url: null, published: true, author_id: 'demo-user', author_name: 'Miki', created_at: '2026-11-25T10:00:00Z', updated_at: '2026-11-25T10:00:00Z' }];
  store.profiles = [
    { id: 'demo-user', display_name: 'Miki', role: 'admin', player_id: 2, lang: 'de', created_at: '2026-10-21T09:00:00Z' },
    { id: 'demo-2', display_name: 'David', role: 'team', player_id: 4, lang: 'de', created_at: '2026-10-22T09:00:00Z' },
    { id: 'demo-3', display_name: 'Georg', role: 'captain', player_id: 3, lang: 'de', created_at: '2026-10-22T10:00:00Z' },
    { id: 'demo-4', display_name: 'neuer.spieler', role: 'guest', player_id: null, lang: 'de', created_at: '2026-11-24T18:00:00Z' },
  ];
  persist(); if (reload) location.reload();
}
export function demoRole() { return load().role; }
export function setDemoRole(r) { load().role = r; store.profiles[0].role = r; persist(); }
const matches = (row, m) => Object.keys(m).every(k => String(row[k]) === String(m[k]));
const tbl = t => (t === 'profiles' ? load().profiles : (load().tables[t] = load().tables[t] || []));
const demo = {
  async session() { return { user: { id: 'demo-user', email: 'demo@monolith.local' } }; },
  onAuth() {},
  async signIn() {}, async signUp() { return false; }, async resend() {}, async fn(name, body) { if (name === 'yellowscribe') return body && body.army && body.army.order.length ? { code: 'demo1a2b' } : null; if (name !== 'bcp-import') return null; if (body && body.teams) { const nm = ['Anna', 'Tom', 'Lisa', 'Max', 'Eva', 'Jan', 'Sara', 'Paul'], fs = ['Orks', 'Necrons', 'Aeldari', 'Tyranids', 'Death Guard', 'Space Marines', 'Adeptus Custodes', 'World Eaters'];
    return { event: { id: 'demo', name: 'Demo Teams', teamSize: 5 }, teams: ['Iron Wolves', 'Monolith 40k', 'Würfelbande'].map((tn, k) => ({ id: 't' + k, name: tn, players: [0, 1, 2, 3, 4].map(i => ({ name: `${nm[(i + k) % 8]} ${tn.split(' ')[0]}`, faction: fs[(i + k * 3) % 8], sub: fs[(i + k * 3) % 8] === 'Space Marines' ? 'Space Wolves' : null, listId: 'demoList' + k + i })) })) }; } const T = load().tables; const P = (T.players || []).slice(0, 3);
    const opp = ['Anna Berger', 'Tom Huber', 'Lisa Wolf', 'Max Gruber', 'Eva Lang'], fac = ['Orks', 'Necrons', 'Aeldari', 'Tyranids', 'Death Guard'];
    const games = []; P.forEach((p, i) => { for (let r = 1; r <= 3; r++) games.push({ round: r, p1: { id: 'p' + p.id, userId: 'u' + p.id, name: p.name + ' Demo', faction: 'Space Marines', sub: 'Blood Angels', score: 60 + r * 7 + i, result: null }, p2: { id: 'o' + r + i, userId: 'x' + r + i, name: opp[(r + i) % 5], faction: fac[(r + i) % 5], sub: null, score: 55 + ((r * 13 + i * 7) % 40), result: null } }); });
    games.push({ round: 4, p1: games[0].p1, p2: { ...games[3].p1, score: 70 }, table: 1 });
    return { event: { id: 'DEMO123', name: 'Demo GT 2026', start: new Date().toISOString().slice(0, 10), end: new Date().toISOString().slice(0, 10), teamEvent: false, rounds: 4 }, players: [], games, pairingsStatus: 200 }; }, async google() {}, async reset() {}, async setPassword() {}, async signOut() {},
  async me() { return load().profiles[0]; },
  async get(table, m) { const r = tbl(table).find(x => matches(x, m)); return r ? JSON.parse(JSON.stringify(r)) : null; },
  async list(table, order) {
    if (table === 'activity_log' && !tbl(table).length) { const h = x => new Date(Date.now() - x * 3600e3).toISOString(); tbl(table).push(
      { id: 4, at: h(1), actor_name: 'Marius', action: 'match_add', label: 'Rumble Season 7 Event 4 Golden Ticket', n: 5 }, { id: 3, at: h(5), actor_name: 'Miki', action: 'news_pub', label: 'Recap: Golden Ticket', n: 1 },
      { id: 2, at: h(26), actor_name: 'David', action: 'event_add', label: 'Training', n: 8 }, { id: 1, at: h(30), actor_name: 'Miki', action: 'role', label: 'Lukas: team', n: 1 }); }
    const rows = tbl(table).slice().filter(r => table !== 'personal_games' || r.user_id === 'demo-user');
    if (order) rows.sort((a, b) => (a[order[0]] > b[order[0]] ? 1 : a[order[0]] < b[order[0]] ? -1 : 0) * (order[1] === 'desc' ? -1 : 1));
    return JSON.parse(JSON.stringify(rows)).map(r => { delete r._pw; return r; });
  },
  async insert(table, row) {
    const r = Object.assign({}, row);
    if (!KEYS[table]) { const s = load().seq; s[table] = Math.max(s[table] || 0, ...tbl(table).map(x => +x.id || 0)) + 1; r.id = s[table]; }
    if (table === 'matches' && !r.created_by) r.created_by = 'demo-user';
    if (table === 'personal_games' && !r.user_id) r.user_id = 'demo-user';
    tbl(table).push(r); persist(); return JSON.parse(JSON.stringify(r));
  },
  async update(table, m, patch) { const r = tbl(table).find(x => matches(x, m)); if (!r) fail({ message: 'not found' }); Object.assign(r, patch); persist(); return JSON.parse(JSON.stringify(r)); },
  async remove(table, m) {
    if (table === 'players') { for (const t2 of ['matches', 'rsvps', 'payments', 'ratings']) { const arr = tbl(t2); for (let i = arr.length - 1; i >= 0; i--) if (String(arr[i].player_id) === String(m.id)) arr.splice(i, 1); } for (const p of load().profiles) if (String(p.player_id) === String(m.id)) p.player_id = null; }
    const a = tbl(table); for (let i = a.length - 1; i >= 0; i--) if (matches(a[i], m)) a.splice(i, 1); persist(); },
  async upsert(table, row) {
    const keys = KEYS[table] || ['id']; const m = {}; for (const k of keys) m[k] = row[k];
    const r = tbl(table).find(x => matches(x, m));
    if (r) { Object.assign(r, row); persist(); return JSON.parse(JSON.stringify(r)); }
    return demo.insert(table, row);
  },
  subscribe() {},
  // Demo: pictures are kept inside the browser as data URLs
  async upload(path, blob) { return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); }); },
  async rpc(name, args = {}) {
    // Public team page: only armies a player has used at tournaments, most played first
    const tourArmies = (ms, pid) => { const c = new Map(); for (const m of ms) if (m.player_id === pid && (m.type === 'Tournament' || m.type === 'Team Tournament')) c.set(m.army, (c.get(m.army) || 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]); };
    const T = load().tables; const P = T.players || []; const nm = id => (P.find(p => p.id === id) || {}).name;
    const today = new Date().toISOString().slice(0, 10);
    if (name === 'public_bcp_trackers') return [{ event_id: 'ej81ECrIXoRh', title: 'Warhammer 40.000 – World Championships 2026', friends: false }, { event_id: '9E5emIC0LgQo', title: 'Age of Sigmar – World Championships 2026', friends: true }];
    if (name === 'public_sales') { const sh = (T.sale_shares || []).find(x => x.code === args.p_code); if (!sh) return { error: 'not_found' }; return { items: (T.sale_items || []).filter(i => ['available', 'reserved'].includes(i.status)).map(({ name, faction, qty, per_box, condition, status, price, sale_price, images }) => ({ name, faction, qty, per_box, condition, status, price, sale_price, images })) }; }
    if (name === 'view_stats') { const n = args.p_days || 30, daily = []; let seed = 7; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
      for (let i = n - 1; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5); const v = Math.round(20 + rnd() * 60 + (d.getDay() % 6 === 0 ? 40 : 0)); daily.push({ day: d.toISOString().slice(0, 10), views: v, visitors: Math.round(v * (0.35 + rnd() * 0.2)) }); }
      const tv = daily.reduce((a, d) => a + d.views, 0), tu = daily.reduce((a, d) => a + d.visitors, 0);
      return { days: n, today: { views: daily.at(-1).views, visitors: daily.at(-1).visitors }, total: { views: tv, visitors: tu }, daily,
        pages: [['home', .34], ['team', .18], ['results', .14], ['news', .12], ['history', .08], ['apps', .06], ['upcoming', .05], ['gallery', .03]].map(([path, f]) => ({ path, views: Math.round(tv * f) })),
        refs: [{ ref: 'instagram.com', views: Math.round(tv * .12) }, { ref: 'google.com', views: Math.round(tv * .05) }, { ref: 'bestcoastpairings.com', views: Math.round(tv * .02) }],
        devices: { mobile: Math.round(tv * .72), desktop: Math.round(tv * .28) } }; }
    if (name === 'public_players') return P.filter(p => p.active && !p.reserve).sort((a, b) => a.sort - b.sort).map(p => ({ name: p.name, sort: p.sort, armies: tourArmies(T.matches || [], p.id), photo_url: p.photo_url || null, fav_army: p.fav_army || null, bio: p.bio || null, honorary: !!p.honorary, title: p.title || null }));
    if (name === 'public_results') {
      const by = new Map();
      const rows = []; for (const m of T.matches || []) { rows.push({ ...m, pid: m.player_id }); if (m.opp_player_id) rows.push({ ...m, pid: m.opp_player_id, our_score: m.opp_score, opp_score: m.our_score }); }
      for (const m of rows) {
        if (!['Tournament', 'Team Tournament'].includes(m.type) || m.our_score == null || m.opp_score == null) continue;
        const k = (m.tournament || '—') + '|' + m.type; const d = m.our_score - m.opp_score;
        const r = m.type === 'Team Tournament' ? (Math.abs(d) <= 5 ? 'd' : d > 0 ? 'w' : 'l') : (d === 0 ? 'd' : d > 0 ? 'w' : 'l');
        const x = by.get(k) || { tournament: m.tournament || '—', type: m.type, date_from: m.played_on, date_to: m.played_on, games: 0, wins: 0, draws: 0, losses: 0, pids: new Set() };
        x.pids.add(m.pid); x.players = x.pids.size; x.games++; x[{ w: 'wins', d: 'draws', l: 'losses' }[r]]++; if (m.played_on < x.date_from) x.date_from = m.played_on; if (m.played_on > x.date_to) x.date_to = m.played_on; by.set(k, x);
      }
      return [...by.values()].sort((a, b) => b.date_to.localeCompare(a.date_to));
    }
    if (name === 'public_events') return (T.events || []).filter(e => (e.ends_on || e.starts_on) >= today && (e.kind === 'Singles' || e.kind === 'Team Tournament')).sort((a, b) => a.starts_on.localeCompare(b.starts_on)).map(e => ({ starts_on: e.starts_on, ends_on: e.ends_on || e.starts_on, title: e.title, location: e.location, kind: e.kind, team_size: e.team_size, bcp_url: e.bcp_url || null }));
    if (name === 'owner_players') return [2, 4];
    if (name === 'agenda_owner') return load().role === 'admin';
    // shared mission games: kept in their own key so two tabs of the demo see each other's changes
    if (name.startsWith('mg_') || name === 'mission_texts') {
      const MK = 'monolith.demo.mg'; const all = (() => { try { return JSON.parse(localStorage.getItem(MK) || '{}'); } catch (e) { return {}; } })(); const keep = () => localStorage.setItem(MK, JSON.stringify(all));
      const g = all[args.p_token]; const now = Date.now();
      if (name === 'mg_round_games') { let c = 0, u = 0, k = 0; for (const g of args.p_games || []) { const ex = Object.values(all).find(e => !e.done && e.meta && e.meta.tround_id === args.p_tround && e.meta.slot === g.meta.slot);
          if (ex) { if (ex.state && ex.state.started) k++; else { ex.state = g.state; ex.meta = g.meta; ex.version++; u++; } }
          else { const tk = Math.random().toString(36).slice(2, 12); all[tk] = { id: Object.keys(all).length + 1, state: g.state, meta: g.meta, version: 1, own: g.player_id === 2, owner_name: (store.tables.players || []).find(x => x.id === g.player_id)?.name || '?', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }; c++; } }
        keep(); return { created: c, updated: u, kept: k, no_account: 0 }; }
      if (name === 'mg_round_live') return Object.values(all).filter(e => e.meta && e.meta.tround_id === args.p_tround && !e.deleted).map(e => ({ id: e.id, owner_name: e.owner_name || 'Miki', meta: e.meta, state: e.state, done: !!e.done, updated_at: e.updated_at }));
      if (name === 'mg_create') { const tk = Math.random().toString(36).slice(2, 12); all[tk] = { id: Object.keys(all).length + 1, state: args.p_state, meta: args.p_meta || {}, version: 1, guest: args.p_guest, ended: false, own: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }; keep(); return tk; }
      if (name === 'mg_pull') { if (!g) return { missing: true }; if (args.p_side) g['seen_' + args.p_side] = now; keep(); return { version: g.version, ended: g.ended, state: g.version > (args.p_since || 0) ? g.state : null, online_a: now - (g.seen_a || 0) < 12000, online_b: now - (g.seen_b || 0) < 12000, owner_name: 'Miki', guest_name: g.guest ? 'David' : null, is_owner: args.p_side === 'a' }; }
      if (name === 'mg_push') { if (!g) return { ok: false, missing: true }; if (g.version !== args.p_base || g.ended) return { ok: false, version: g.version, state: g.state, ended: g.ended }; g.state = args.p_state; g.version++; g.updated_at = new Date().toISOString(); keep(); return { ok: true, version: g.version }; }
      if (name === 'mg_list') { let i = 0; return Object.entries(all).filter(([, x]) => x.own && !x.ended).map(([token, x]) => ({ id: x.id || ++i, token, state: x.state, meta: x.meta || {}, done: !!x.done, done_at: x.done_at || null, history_id: x.history_id || null, created_at: x.created_at || new Date().toISOString(), updated_at: x.updated_at || new Date().toISOString() })).sort((a, b) => (a.done - b.done) || b.updated_at.localeCompare(a.updated_at)); }
      if (name === 'mg_live') return Object.values(all).filter(e => e.state && e.state.started && !e.deleted).map(e => ({ id: e.id, owner_name: 'Miki', state: e.state, meta: e.meta || {}, done: !!e.done, done_at: e.done_at, updated_at: e.updated_at || new Date().toISOString() }));
      if (name === 'mg_watch') { const e = Object.values(all).find(x => x.id === args.p_id); return e ? { id: e.id, owner_name: 'Miki', state: e.state, meta: e.meta || {}, done: !!e.done, done_at: e.done_at, updated_at: e.updated_at || new Date().toISOString() } : null; }
      if (name === 'mg_view') { const e = Object.values(all).find(x => x.id === args.p_id); return e ? { id: e.id, state: e.state, meta: e.meta || {}, done: !!e.done, done_at: e.done_at } : null; }
      if (name === 'mg_finish') { if (g) { g.done = args.p_done; g.done_at = args.p_done ? new Date().toISOString() : null; if (args.p_history) g.history_id = args.p_history; g.updated_at = new Date().toISOString(); keep(); return g.id; } return null; }
      if (name === 'mg_set_meta') { if (g) { g.meta = args.p_meta; keep(); } return null; }
      if (name === 'mg_delete') { if (g) { delete all[args.p_token]; keep(); } return null; }
      if (name === 'mg_current') { const e = Object.entries(all).filter(([, x]) => x.own && !x.ended).pop(); return e ? e[0] : null; }
      if (name === 'mg_rotate') { if (!g) throw new Error('Spiel nicht gefunden'); const tk = Math.random().toString(36).slice(2, 12); all[tk] = { ...g, guest: null }; delete all[args.p_token]; keep(); return tk; }
      if (name === 'mg_invite') { if (g) { g.guest = args.p_guest; keep(); } return null; }
      if (name === 'mg_end') { if (g) { g.ended = true; keep(); } return null; }
      if (name === 'mg_people') return load().profiles.filter(p => p.id !== 'demo-user').map(p => ({ id: p.id, name: p.display_name }));
      if (name === 'mg_mine') return Object.entries(all).filter(([, x]) => x.guest && !x.ended).map(([token]) => ({ token, owner_name: 'Miki', updated_at: new Date().toISOString() }));
      if (name === 'mission_texts') { const r = tbl('lb_data').find(x => x.key === 'missions'); return r ? r.data : null; }
    }
    if (name === 'agenda_access') return ['team', 'captain', 'admin'].includes(load().role);
    if (name === 'agenda_people') return load().profiles.filter(p => ['team', 'honorary', 'captain', 'admin'].includes(p.role) || p.id === 'demo-user').map(p => ({ id: p.id, name: (P.find(x => x.id === p.player_id) || {}).name || p.display_name, role: p.id === 'demo-user' ? 'admin' : p.role, owner: [2, 4].includes(p.player_id) }));
    if (name === 'link_internal_game') { const m = tbl('matches').find(x => x.id === args.p_id); if (m && !m.opp_player_id) { m.opp_player_id = load().profiles.find(p => p.id === 'demo-user')?.player_id || null; persist(); } return null; }
    if (name === 'admin_account_emails') return load().profiles.map(p => ({ id: p.id, email: (p.display_name || 'user').toLowerCase().replace(/\s+/g, '.') + '@example.com' }));
    if (name === 'delete_my_account') return null;
    if (name === 'game_stats') { const by = new Map(); const G = [...tbl('personal_games'), ...tbl('matches').filter(m => m.army && m.opp_faction && m.our_score != null).map(m => ({ army: m.army, opp_army: m.opp_faction, my_score: m.our_score, opp_score: m.opp_score, user_id: 'p' + m.player_id }))];
      for (const g of G) { const k = g.army + '|' + g.opp_army; const x = by.get(k) || { army: g.army, opp_army: g.opp_army, games: 0, wins: 0, draws: 0, losses: 0, pts_for: 0, pts_against: 0 };
        x.games++; if (g.my_score > g.opp_score) x.wins++; else if (g.my_score < g.opp_score) x.losses++; else x.draws++; x.pts_for += g.my_score; x.pts_against += g.opp_score; by.set(k, x); }
      return { games: G.length, players: new Set(G.map(g => g.user_id)).size, rows: [...by.values()] }; }
    if (name === 'admin_delete_user') { const P2 = load().profiles; const i = P2.findIndex(p => p.id === args.p_id); if (i >= 0) P2.splice(i, 1); persist(); return null; }
    if (name === 'set_tevent_password') { const ev = (T.tevents || []).find(e => e.id === args.p_id); if (ev) { ev._pw = args.p_password || null; persist(); } return null; }
    if (name === 'tevent_has_password') return !!((T.tevents || []).find(e => e.id === args.p_id) || {})._pw;
    if (name === 'public_tevent') {
      const ev = (T.tevents || []).find(e => e.share_code && e.share_code === args.p_code);
      if (!ev) return { error: 'not_found' };
      if (ev._pw && ev._pw !== args.p_password) return { error: 'password' };
      return { title: ev.title, size: ev.size, updated_at: ev.updated_at, lineup: (ev.lineup || []).map(l => ({ player: nm(l.player_id), faction: l.faction, disposition: l.disposition })),
        rounds: (T.tevent_rounds || []).filter(r => r.tevent_id === ev.id).sort((a, b) => a.round_no - b.round_no).map(r => ({ round_no: r.round_no, opp_name: r.opp_name, opp: r.opp, predictions: r.predictions, pairings: r.pairings })) };
    }
    return [];
  },
};

export const db = DEMO ? demo : real;
