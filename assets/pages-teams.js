// Team events (3–8 players): overview with preparation checklist, line-up with rule checks, army lists from the list builder and a
// bench, event matrix, scouted opponent teams (with pasted lists), and rounds with the defender/attacker pairing process,
// predictions, primary missions and layouts per pairing, results, live scores and sharing.
import { db } from './db.js?v=202612202214';
import { t, getLang } from './i18n.js?v=202612202214';
import { state, can, myPlayer, esc, $, $$, opts, players, playerById, pname, fmtDate, act, modal, confirmBox, empty, pageHead, toast, resultBadge, loadData, setting, evRange } from './core.js?v=202612202214';
import { roundGames, liveScore } from './pages-missions.js?v=202612202214';
import { FACTIONS, MATRIX_COLS, DISPOSITIONS, gp, resultOf, scoreStr, records, avg, fmt1, today } from './data.js?v=202612202214';
import { MATRIX as PRIMARY_MX, DISPOSITIONS as MDISP, layouts } from './missions-data.js?v=202612202214';
import { swipe } from './ui.js?v=202612202214';

const L = (de, en) => getLang() === 'de' ? de : en;
const D = () => state.data;
const CHAPTERS = ['Black Templars', 'Blood Angels', 'Dark Angels', 'Deathwatch', 'Imperial Fists', 'Iron Hands', 'Raven Guard', 'Salamanders', 'Space Wolves', 'Ultramarines', 'White Scars'];
const RATING_GP = { 1: 3, 1.5: 4.5, 2: 6, 2.5: 8, 3: 10, 3.5: 12, 4: 14, 4.5: 15.5, 5: 17 };
const PRED_VALUES = [2, 4, 6, 8, 9, 10, 11, 12, 14, 16, 18];
const STEPS = ['summary', 'lineup', 'matrix', 'opps', 'rounds'];
const TAB_ICONS = { summary: '☰', lineup: '👥', matrix: '▦', opps: '⚔', rounds: '⇄' };
const BENCH_MAX = 3;
let sel = null;          // selected team event id
let roundSel = 1;        // selected round number
let step = 'summary';    // summary | lineup | matrix | opps | rounds
let slide = '';          // tab change by swipe: 'l' | 'r'
let allCols = false;     // matrix: show all factions
let oppOpen = null;      // opponent team shown open
let pairMode = false;    // live pairing board (rounds)
const pending = new Map(); // debounced saves: key -> timer

const heat = v => v == null || v === '' ? 'h0' : v <= 6 ? 'h1' : v < 9 ? 'h2' : v <= 11 ? 'h3' : v < 14 ? 'h4' : 'h5';
const short = f => (f || '').replace('Adeptus ', 'A. ').replace('Adepta ', 'A. ').replace('Chaos Space Marines', 'CSM').replace('Space Marines', 'SM').replace('Leagues of Votann', 'Votann').replace('Genestealer Cults', 'GSC').replace("Emperor's Children", 'EC');
const nrm = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
const LET = j => String.fromCharCode(65 + j);
// list builder faction key ("adepta-sororitas") → team faction name; dispositions in any spelling → the team's spelling
const facName = key => FACTIONS.find(f => nrm(f) === nrm(key)) || '';
const dispName = s => DISPOSITIONS.find(d => nrm(d) === nrm(s)) || '';
const dispId = s => { const n = nrm(s); const d = MDISP.find(x => nrm(x[1]) === n || x[0] === n); return d ? d[0] : ''; };
// our primary mission comes from both force dispositions (Chapter Approved 2026-27)
const primaryOf = (ours, theirs) => { const a = dispId(ours), b = dispId(theirs); return a && b ? PRIMARY_MX[a][b] : ''; };
const fmtN = v => fmt1(v).replace('.0', '');

// ---------- rules
export function checkLineup(lineup, rules, bench = []) {
  const errs = []; const r = rules || {};
  const norm = f => (r.chapters_as_sm && CHAPTERS.includes(f)) ? 'Space Marines' : f;
  const by = new Map();
  lineup.forEach((l, i) => { if (!l.faction) return; const k = norm(l.faction); if (!by.has(k)) by.set(k, []); by.get(k).push(i + 1); });
  if (r.no_dup) for (const [f, s] of by) if (s.length > 1) errs.push({ slots: s, msg: t('err_dup', { f, s: s.join(', ') }) });
  if (r.disp_max) {
    const d = new Map(); lineup.forEach((l, i) => { if (!l.disposition) return; if (!d.has(l.disposition)) d.set(l.disposition, []); d.get(l.disposition).push(i + 1); });
    for (const [k, s] of d) if (s.length > r.disp_max) errs.push({ slots: s, msg: t('err_disp', { d: k, n: s.length, m: r.disp_max }) });
  }
  const pl = new Map(); lineup.forEach((l, i) => { if (!l.player_id) return; if (!pl.has(l.player_id)) pl.set(l.player_id, []); pl.get(l.player_id).push(i + 1); });
  for (const [p, s] of pl) if (s.length > 1) errs.push({ slots: s, msg: t('err_player', { p: pname(p) }) });
  lineup.forEach((l, i) => { if (l.list && l.faction && facName(l.list.faction) && facName(l.list.faction) !== l.faction) errs.push({ slots: [i + 1], msg: L(`Platz ${i + 1}: Die Liste „${l.list.name}“ ist ${facName(l.list.faction)}, eingetragen ist ${l.faction}.`, `Slot ${i + 1}: the list “${l.list.name}” is ${facName(l.list.faction)}, but ${l.faction} is entered.`) }); });
  for (const b of bench) if (b.player_id && pl.has(b.player_id)) errs.push({ slots: pl.get(b.player_id), msg: L(`${pname(b.player_id)} steht in der Aufstellung und auf der Ersatzbank.`, `${pname(b.player_id)} is in the line-up and on the bench.`) });
  return errs;
}

// ---------- suggestions from the match log / master matrix
function suggest(slot, oppFaction) {
  if (!slot || !slot.faction || !oppFaction) return null;
  const recs = records(D().matches || []);
  const own = recs.filter(r => r.player_id === +slot.player_id && r.army === slot.faction && r.opp === oppFaction);
  if (own.length) return { v: avg(own.map(r => r.g)), n: own.length, src: 'p' };
  const team = recs.filter(r => r.army === slot.faction && r.opp === oppFaction);
  if (team.length) return { v: avg(team.map(r => r.g)), n: team.length, src: 't' };
  const rating = (D().ratings || []).find(r => r.player_id === +slot.player_id && r.faction === oppFaction);
  if (rating) return { v: RATING_GP[+rating.value] ?? 10, n: 0, src: 'm' };
  return null;
}

// ---------- event matrix (our army vs. opponent faction, rating 1–5)
// Taken from the Live Matrix when the event is created; editable afterwards.
const RATINGS = ['1', '1.5', '2', '2.5', '3', '3.5', '4', '4.5', '5'];
const gpToRating = g => { const r = Math.round(g); return r <= 4 ? 1 : r <= 7 ? 2 : r <= 9 ? 2.5 : r === 10 ? 3 : r <= 12 ? 3.5 : r <= 14 ? 4 : 5; };
const mkey = (army, f) => `${army}|${f}`;
function teamArmies() {
  return [...new Set([...setting('matrix_armies', []), ...players().flatMap(p => (p.armies || []).map(a => a.army)).filter(Boolean)])];
}
function liveRatings(armies, onlyMissing = {}) {
  const recs = records(D().matches || []); const out = {};
  for (const a of armies) for (const f of FACTIONS) {
    const k = mkey(a, f); if (onlyMissing[k] != null) continue;
    const l = recs.filter(r => r.army === a && r.opp === f);
    if (l.length) out[k] = gpToRating(avg(l.map(r => r.g)));
  }
  return out;
}
const rateOf = (e, army, f) => { const v = (e.matrix || {})[mkey(army, f)]; return v == null ? null : +v; };
const rtClass = v => v == null ? '' : 'rt' + Math.round(v);
// Best assignment of the given players (every permutation, fine up to 8), highest predicted total wins
function bestAssign(ours, theirs, value) {
  let best = null, bestSum = -1; const arr = theirs.slice();
  const perm = k => { if (k === arr.length) { let s = 0; for (let i = 0; i < ours.length; i++) s += value(ours[i], arr[i]); if (s > bestSum) { bestSum = s; best = arr.slice(); } return; }
    for (let i = k; i < arr.length; i++) { [arr[k], arr[i]] = [arr[i], arr[k]]; perm(k + 1); [arr[k], arr[i]] = [arr[i], arr[k]]; } };
  if (ours.length && ours.length === theirs.length) perm(0); return { map: best, total: Math.max(0, bestSum) };
}
const bestPairing = (n, value) => bestAssign([...Array(n).keys()], [...Array(n).keys()], value);
const newOpp = size => ({ id: Math.random().toString(36).slice(2, 10), name: '', note: '', players: [...Array(size)].map(() => ({ faction: '', disposition: '', name: '', note: '' })) });

// Prediction for a matchup: event matrix first, otherwise match log / master ratings
function predictFor(e, l, faction) {
  const r = l && l.faction && faction ? rateOf(e, l.faction, faction) : null;
  if (r != null) return { v: RATING_GP[r] ?? 10, n: 0, src: 'x', r };
  return suggest(l, faction);
}
// ---------- saving (debounced, so live typing doesn't spam the database)
function saveLater(key, fn, ms = 700) {
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(async () => { pending.delete(key); try { await fn(); } catch (e) { toast(t('error') + ': ' + e.message, true); } }, ms));
}
const tev = () => (D().tevents || []).find(e => e.id === sel);
// Who may edit: players in the line-up or on the bench, captains and admins. Everyone else in the team can look.
const inLineup = e => !!myPlayer() && (e.lineup || []).some(l => +l.player_id === +myPlayer());
const inTeam = e => inLineup(e) || (!!myPlayer() && (e.bench || []).some(l => +l.player_id === +myPlayer()));
const canEditTE = e => can('captain') || inTeam(e);
const rounds = id => (D().tevent_rounds || []).filter(r => r.tevent_id === id).sort((a, b) => a.round_no - b.round_no);
const evOf = e => (D().events || []).find(x => x.id === e.event_id);
const rsvpOf = (eid, pid) => (D().rsvps || []).find(r => r.event_id === eid && r.player_id === pid)?.status;
// Changes made in quick succession are merged, so none of them gets lost.
const queued = new Map();
function queue(key, table, id, patch) {
  const all = Object.assign(queued.get(key) || {}, patch); queued.set(key, all);
  saveLater(key, () => { const p = queued.get(key); queued.delete(key); return db.update(table, { id }, p); });
}
function patchEvent(patch) { const e = tev(); Object.assign(e, patch); queue('ev' + e.id, 'tevents', e.id, patch); }
function patchRound(r, patch) { Object.assign(r, patch); queue('r' + r.id, 'tevent_rounds', r.id, Object.assign({ updated_at: new Date().toISOString() }, patch)); }
const fullLineup = e => [...Array(e.size)].map((_, i) => Object.assign({ player_id: null, faction: '', disposition: '' }, (e.lineup || [])[i] || {}));

// ---------- live updates from teammates (a refresh waits only while someone types in a field)
const typing = () => { const a = document.activeElement; return !!a && $('#view')?.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName); };
let subscribed = false, dirtyRemote = false;
function subscribeOnce() {
  if (subscribed) return; subscribed = true;
  let t0;
  db.subscribe(['tevents', 'tevent_rounds'], () => {
    clearTimeout(t0); t0 = setTimeout(async () => {
      if (pending.size) return; // our own save is still running
      await loadData(['tevents', 'tevent_rounds']);
      const view = $('#view');
      if (location.hash.startsWith('#/teams') && view && !typing() && !$('#modal.on')) state.render(); else dirtyRemote = true;
    }, 400);
  });
  document.addEventListener('focusout', () => setTimeout(() => { if (dirtyRemote && location.hash.startsWith('#/teams') && !typing() && !$('#modal.on')) { dirtyRemote = false; state.render(); } }, 300));
}

// ---------------------------------------------------------------- page
export function teams(el) {
  subscribeOnce();
  const list = (D().tevents || []).slice().sort((a, b) => ((evOf(b) || {}).starts_on || b.created_at || '').localeCompare((evOf(a) || {}).starts_on || a.created_at || ''));
  if (sel && !list.find(e => e.id === sel)) sel = null;
  if (!sel) return listView(el, list);
  detail(el);
}

// finished: its calendar event is over, or (without event) every round is logged
function isFinished(e) { const ev = evOf(e); if (ev) return (ev.ends_on || ev.starts_on) < today(); const rs = rounds(e.id); return rs.length > 0 && rs.every(r => r.logged); }
function teamResult(e) { let w = 0, d = 0, l = 0, us = 0, them = 0;
  for (const r of rounds(e.id)) { let a = 0, b = 0, n = 0; for (const p of r.pairings || []) { const g = gp(p.us, p.them); if (g) { a += g[0]; b += g[1]; n++; } } if (!n) continue; us += a; them += b; if (a > b) w++; else if (a < b) l++; else d++; }
  return { w, d, l, us, them }; }
// days until the linked event: "in 5 Tagen" · "heute" · "läuft"
function countdown(ev) {
  if (!ev) return '';
  const d0 = Math.round((new Date(ev.starts_on) - new Date(today())) / 864e5), d1 = Math.round((new Date(ev.ends_on || ev.starts_on) - new Date(today())) / 864e5);
  if (d1 < 0) return ''; if (d0 > 1) return L(`in ${d0} Tagen`, `in ${d0} days`); if (d0 === 1) return L('morgen', 'tomorrow'); if (d0 === 0) return L('heute', 'today'); return L('läuft', 'running');
}
// preparation checklist (overview and list cards)
function readiness(e) {
  const lineup = fullLineup(e); const errs = checkLineup(lineup, e.rules, e.bench || []); const filled = lineup.filter(l => l.player_id && l.faction).length;
  const lists = lineup.filter(l => l.list).length; const opps = (e.opponents || []).filter(o => o.players.some(p => p.faction));
  const facs = [...new Set(lineup.map(l => l.faction).filter(Boolean))];
  const cols = [...new Set(opps.flatMap(o => o.players.map(p => p.faction)).filter(Boolean))];
  const need = facs.length * (cols.length || 1); const have = facs.reduce((a, f) => a + (cols.length ? cols.filter(c => rateOf(e, f, c) != null).length : (Object.keys(e.matrix || {}).some(k => k.startsWith(f + '|')) ? 1 : 0)), 0);
  const rs = rounds(e.id); const logged = rs.filter(r => r.logged).length; const ev = evOf(e);
  const yes = ev ? players(true).filter(p => rsvpOf(ev.id, p.id) === 'yes').length : null;
  const items = [
    ev ? { k: 'lineup', ok: yes >= e.size, label: L('Zusagen im Kalender', 'Calendar sign-ups'), val: `${yes} / ${e.size}` } : null,
    { k: 'lineup', ok: filled === e.size && !errs.length, label: L('Aufstellung', 'Line-up'), val: errs.length ? `⚠ ${errs.length}` : `${filled} / ${e.size}` },
    { k: 'lineup', ok: lists === e.size, label: L('Armeelisten eingereicht', 'Army lists submitted'), val: `${lists} / ${e.size}` },
    { k: 'opps', ok: opps.length > 0, label: L('Gegnerteams gescoutet', 'Opponent teams scouted'), val: String(opps.length) },
    { k: 'matrix', ok: need > 0 && have >= need, label: L('Matrix bewertet', 'Matrix rated'), val: need ? `${Math.min(100, Math.round(have / need * 100))} %` : '–' },
    { k: 'rounds', ok: rs.length > 0 && logged === rs.length && rs.some(r => (r.pairings || []).length), label: L('Runden ins Match Log', 'Rounds in the match log'), val: `${logged} / ${rs.length}` },
  ].filter(Boolean);
  return { items, done: items.filter(x => x.ok).length, lineup, errs, filled, lists };
}
function listView(el, list) {
  const cur = list.filter(e => !isFinished(e)), arch = list.filter(isFinished);
  const planned = new Set(list.map(e => e.event_id).filter(Boolean));
  const unplanned = (D().events || []).filter(ev => ev.kind === 'Team Tournament' && (ev.ends_on || ev.starts_on) >= today() && !planned.has(ev.id)).sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  const card = e => { const ev = evOf(e); const rs = rounds(e.id); const fin = isFinished(e); const tr = fin ? teamResult(e) : null; const rd = fin ? null : readiness(e); const cd = countdown(ev);
    const facs = fullLineup(e).map(l => l.faction).filter(Boolean);
    return `<button class="te-card${fin ? ' fin' : ''}" data-open="${e.id}"><span class="te-card-h"><b>${esc(e.title)}</b>${cd ? `<span class="tag${cd === L('läuft', 'running') || cd === L('heute', 'today') ? ' team' : ''}">${esc(cd)}</span>` : ''}</span>
      <span class="mute">${esc(t('te_size_n', { n: e.size }))}${ev ? ' · ' + esc(evRange(ev)) + (ev.location ? ' · ' + esc(ev.location) : '') : ''}${rs.length ? ` · ${rs.length} ${esc(t('te_rounds'))}` : ''}</span>
      ${facs.length ? `<span class="te-facs">${facs.map(f => `<i>${esc(short(f))}</i>`).join('')}</span>` : ''}
      ${fin ? `<span class="tag">${tr.w}-${tr.d}-${tr.l} · ${tr.us}:${tr.them}</span>` : `<span class="te-prog" title="${esc(L('Vorbereitung', 'Preparation'))}"><span style="width:${Math.round(rd.done / rd.items.length * 100)}%"></span></span><small class="mute">${esc(L('Vorbereitung', 'Preparation'))} ${rd.done}/${rd.items.length}${rd.errs.length ? ' · ⚠ ' + rd.errs.length : ''}</small>`}
      ${inTeam(e) ? `<span class="tag team">${esc(t('te_you_tag'))}</span>` : ''}</button>`; };
  el.innerHTML = pageHead(t('nav_teams'), L('Teamturniere planen und spielen: Aufstellung mit Armeelisten, Matrix, gescoutete Gegnerteams, Pairing-Prozess, Ergebnisse und Live-Stand – alles automatisch gespeichert und live mit dem Team.', 'Plan and play team events: line-up with army lists, matrix, scouted opponent teams, pairing process, results and live scores – saved automatically and live with the team.'), can('captain') ? `<button class="btn primary" data-new>${esc(t('new_tevent'))}</button>` : '') +
    (unplanned.length && can('captain') ? `<div class="te-sugs">${unplanned.map(ev => `<div class="te-sug"><span>📅 <b>${esc(ev.title)}</b> <span class="mute">${esc(evRange(ev))}${ev.team_size ? ' · ' + esc(t('te_size_n', { n: ev.team_size })) : ''} · ${esc(L('noch nicht geplant', 'not planned yet'))}</span></span><button type="button" class="btn ghost sm" data-plan="${ev.id}">${esc(L('Planen', 'Plan'))}</button></div>`).join('')}</div>` : '') +
    (cur.length ? `<div class="te-list">${cur.map(card).join('')}</div>` : (arch.length ? '' : empty(t('te_none')))) +
    (arch.length ? `<h2 class="te-arch-h">${esc(t('te_archive'))} <small class="mute">${arch.length}</small></h2><div class="te-list">${arch.map(card).join('')}</div>` : '');
  el.onclick = e => { const o = e.target.closest('[data-open]'); if (o) { sel = +o.dataset.open; roundSel = 1; step = 'summary'; slide = ''; state.render(); scrollTo(0, 0); return; }
    const p = e.target.closest('[data-plan]'); if (p) return editEvent(null, +p.dataset.plan);
    if (e.target.closest('[data-new]')) editEvent(null); };
}

async function editEvent(ev, evId) {
  const pre = evId ? (D().events || []).find(e => e.id === evId) : null;
  const x = ev || { title: pre ? pre.title : '', size: pre && pre.team_size || 5, event_id: pre ? pre.id : null, rules: { no_dup: true, chapters_as_sm: true, disp_max: null } };
  const evs = (D().events || []).filter(e => e.kind === 'Team Tournament' || e.id === x.event_id).sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  const r = await modal(ev ? t('te_settings') : t('new_tevent'), `<label>${esc(t('title'))}<input name="title" required maxlength="80" value="${esc(x.title)}"></label>
    <div class="grid2"><label>${esc(t('te_size'))}<select name="size">${opts([3, 4, 5, 6, 8].map(n => [n, t('te_size_n', { n })]), x.size)}</select></label>
    <label>${esc(t('te_link_event'))}<select name="event_id">${opts(evs.map(e => [e.id, `${fmtDate(e.starts_on, { day: '2-digit', month: '2-digit', year: 'numeric' })} · ${e.title}`]), x.event_id, '–')}</select></label></div>
    ${ev ? `<p class="mute small">${esc(L('Eine andere Teamgröße passt Aufstellung und Gegnerteams an; neue Plätze sind leer, überzählige fallen weg.', 'Another team size adjusts the line-up and opponent teams; new slots are empty, extra ones are dropped.'))}</p>` : ''}
    <fieldset><legend>${esc(t('te_rules'))}</legend>
      <label class="check"><input type="checkbox" name="no_dup" ${x.rules.no_dup ? 'checked' : ''}> ${esc(t('rule_no_dup'))}</label>
      <label class="check"><input type="checkbox" name="chapters_as_sm" ${x.rules.chapters_as_sm ? 'checked' : ''}> ${esc(t('rule_chapters'))}</label>
      <label>${esc(t('rule_disp_max'))}<select name="disp_max">${opts([['', t('no_limit')], [1, '1'], [2, '2'], [3, '3'], [4, '4']], x.rules.disp_max ?? '')}</select></label></fieldset>`,
    { onOpen: f => f.event_id.addEventListener('change', () => { const e = evs.find(q => q.id === +f.event_id.value); if (e) { if (!f.title.value) f.title.value = e.title; if (e.team_size) f.size.value = e.team_size; } }) });
  if (!r) return;
  const row = { title: r.title.trim(), size: +r.size, event_id: r.event_id ? +r.event_id : null, rules: { no_dup: !!r.no_dup, chapters_as_sm: !!r.chapters_as_sm, disp_max: r.disp_max ? +r.disp_max : null } };
  if (ev) {
    if (row.size !== ev.size) { const fit = (a, mk) => [...Array(row.size)].map((_, i) => (a || [])[i] || mk());
      row.lineup = fit(ev.lineup, () => ({ player_id: null, faction: '', disposition: '' }));
      row.opponents = (ev.opponents || []).map(o => Object.assign({}, o, { players: fit(o.players, () => ({ faction: '', disposition: '', name: '', note: '' })) })); }
    return act(() => db.update('tevents', { id: ev.id }, row), ['tevents']);
  }
  await act(async () => {
    const lineup = [...Array(row.size)].map(() => ({ player_id: null, faction: '', disposition: '' }));
    const saved = await db.insert('tevents', Object.assign(row, { lineup, bench: [], matrix: liveRatings(teamArmies()), opponents: [] }));
    await db.insert('tevent_rounds', { tevent_id: saved.id, round_no: 1, opp_name: '', opp: [...Array(row.size)].map(() => ({ faction: '', disposition: '', name: '' })), predictions: {}, pairings: [] });
    sel = saved.id; roundSel = 1; step = 'lineup';
  }, ['tevents', 'tevent_rounds']);
}

const slotName = (l, o) => l && l.player_id ? pname(l.player_id) : `${t('te_slot')} ${o + 1}`;
const oppName = (x, j) => `${LET(j)} · ${x.name ? x.name + ' · ' : ''}${short(x.faction) || '–'}`;

function detail(el) {
  const e = tev(); const size = e.size;
  const lineup = fullLineup(e);
  // Older events have no matrix yet: take it from the Live Matrix once
  const ro = !canEditTE(e);
  if (!ro && (!e.matrix || !Object.keys(e.matrix).length)) { const m = liveRatings(teamArmies()); if (Object.keys(m).length) patchEvent({ matrix: m }); }
  const rd0 = readiness(e); const errs = rd0.errs; const bad = new Set(errs.flatMap(x => x.slots));
  const rs = rounds(e.id); if (!rs.find(r => r.round_no === roundSel)) roundSel = rs[0]?.round_no || 1;
  const rd = rs.find(r => r.round_no === roundSel);
  const ev = evOf(e); const cd = countdown(ev);
  const steps = [['summary', t('st_summary'), false], ['lineup', t('st_lineup'), rd0.filled === size && !errs.length], ['matrix', t('st_matrix'), Object.keys(e.matrix || {}).length > 0], ['opps', L('Gegner', 'Opponents'), (e.opponents || []).length > 0], ['rounds', L('Runden', 'Rounds'), rs.some(r => r.logged)]];
  let body = '';
  if (step === 'summary') body = summaryView(e, lineup, rd0);
  if (step === 'lineup') body = lineupView(e, lineup, errs, bad);
  if (step === 'matrix') body = matrixView(e, lineup);
  if (step === 'opps') body = oppsView(e, lineup);
  if (step === 'rounds' && pairMode && rd) { el.innerHTML = pairBoard(e, lineup, rd); slide = ''; bind(el, e, lineup, rd, ro); if (ro) $$('[data-pm],[data-pmundo],[data-paapply]', el).forEach(b => { b.disabled = true; }); return; }
  pairMode = false;
  if (step === 'rounds') body = `<div class="round-tabs" role="tablist">${rs.map(r => `<button role="tab" type="button" data-round="${r.round_no}" aria-selected="${r.round_no === roundSel}">${esc(t('round'))} ${r.round_no}${r.opp_name ? ` · ${esc(r.opp_name)}` : ''}${r.logged ? ' ✓' : ''}</button>`).join('')}
      <button type="button" class="add-round" data-addround>${esc(t('add_round_te'))}</button></div>${rd ? roundView(e, lineup, rd) : ''}
    ${rd && can('captain') ? `<div class="form-actions"><button type="button" class="btn ghost sm danger-text" data-rddel="${rd.id}">${esc(t('rd_delete', { n: rd.round_no }))}</button></div>` : ''}`;
  const meta = [t('te_size_n', { n: size }), ev ? evRange(ev) : '', ev && ev.location ? ev.location : ''].filter(Boolean);
  el.innerHTML = `<p class="eyebrow"><a href="#/teams" data-back>← ${esc(t('nav_teams'))}</a></p>
    <div class="page-head te-head"><div><h1>${esc(e.title)}</h1><p class="te-meta">${meta.map(m => `<span>${esc(m)}</span>`).join('')}${cd ? `<span class="tag team">${esc(cd)}</span>` : ''}<span class="live-dot" title="${esc(t('te_saved_auto'))}">● ${esc(t('te_live'))}</span></p></div>
      ${can('captain') ? `<div class="head-actions"><button class="btn ghost sm" data-share>${esc(t('te_share'))}</button><button class="btn ghost sm" data-settings>${esc(t('te_settings'))}</button><button class="btn ghost sm danger-text" data-tedel>${esc(t('delete'))}</button></div>` : ''}</div>
    ${ro ? `<p class="notice">👁 ${esc(t('te_readonly'))}</p>` : ''}
    <nav class="te-tabs" role="tablist" aria-label="${esc(t('st_nav'))}">${steps.map(([k, l, ok]) => `<button type="button" role="tab" data-step="${k}" aria-selected="${step === k}"><span class="tab-ico" aria-hidden="true">${TAB_ICONS[k]}</span><span>${esc(l)}</span>${ok ? '<i class="tab-ok" aria-hidden="true">✓</i>' : ''}</button>`).join('')}</nav>
    <div class="te-body${slide ? ' in-' + slide : ''}" data-tebody>${body}</div>`;
  slide = '';
  bind(el, e, lineup, rd, ro);
  if (rd && step === 'rounds') updateTotals(rd);
  // Read-only: lock every field and remove the editing buttons (navigation and viewing stay)
  if (!can('captain')) $$('[data-slot] select, [data-bench] select', el).forEach(x => { x.disabled = true; });
  if (ro) {
    $$('input, select, textarea', el).forEach(x => { if (x.dataset.allcols === undefined) x.disabled = true; });
    $$('[data-mkgames],[data-oppadd],[data-oppdel],[data-mxfill],[data-mxreset],[data-apply],[data-usepair],[data-tolog],[data-addround],[data-oppround],[data-paapply],[data-pareset],[data-benchadd],[data-benchdel],[data-lpick],[data-bcpimp]', el).forEach(b => b.remove());
  }
  // phones: swipe left / right between the sections
  const bd = $('[data-tebody]', el);
  if (bd) swipe(bd, { enabled: () => innerWidth <= 640 && !$('#modal.on'),
    move: dx => { const i = STEPS.indexOf(step); const edge = (i === 0 && dx > 0) || (i === STEPS.length - 1 && dx < 0); bd.style.transition = 'none'; bd.style.transform = `translate3d(${edge ? dx / 3 : dx}px,0,0)`; },
    end: (dx, go) => { const i = STEPS.indexOf(step); const j = go ? i + (dx < 0 ? 1 : -1) : i;
      if (j === i || j < 0 || j >= STEPS.length) { bd.style.transition = 'transform .25s cubic-bezier(.22,.8,.26,1)'; bd.style.transform = ''; return; }
      step = STEPS[j]; slide = dx < 0 ? 'l' : 'r'; state.render(); const tb = $('.te-tabs', el); if (tb && tb.getBoundingClientRect().top < 0) tb.scrollIntoView({ block: 'start' }); } });
}

// ---------- overview: preparation, line-up at a glance, results
function summaryView(e, lineup, rd) {
  const rs = rounds(e.id); const tr = teamResult(e); const ev = evOf(e); const played = rs.some(r => (r.pairings || []).some(p => gp(p.us, p.them)));
  const bench = (e.bench || []).filter(b => b.player_id);
  const tot = r => { let a = 0, b = 0, n = 0; for (const p of r.pairings || []) { const g = gp(p.us, p.them); if (g) { a += g[0]; b += g[1]; n++; } } return n ? [a, b] : null; };
  const rows = r => { const opp = r.opp || []; return (r.pairings || []).slice().sort((a, b) => a.o - b.o).map(p => { const l = lineup[p.o] || {}; const x = opp[+p.t] || {}; const g = gp(p.us, p.them); const pm = primaryOf(l.disposition, x.disposition);
    return `<tr><td><b>${esc(slotName(l, p.o))}</b><br><small class="mute">${esc(l.faction || '–')}</small></td><td>${esc(x.name || '')}<br><small class="mute">${esc(x.faction || '–')}${pm ? ' · ' + esc(pm) : ''}</small></td><td class="num">${p.us !== '' && p.us != null ? `${esc(p.us)} : ${esc(p.them)}` : '–'}</td><td>${g ? `<span class="tag ${g[0] > 10 ? 'win' : g[0] < 10 ? 'loss' : ''}">${g[0]}–${g[1]}</span>` : ''}</td></tr>`; }).join(''); };
  return `${played ? `<section class="card te-sum"><div class="tiles">
      <div class="tile main"><div class="tile-l">${esc(t('te_sum_rec'))}</div><div class="tile-big num">${tr.w}-${tr.d}-${tr.l}</div><div class="tile-s">${esc(t('te_sum_gp'))} ${tr.us}:${tr.them}</div></div>
      <div class="tile"><div class="tile-l">${esc(t('te_rounds'))}</div><div class="tile-big num">${rs.length}</div><div class="tile-s">${ev ? esc(evRange(ev)) : ''}</div></div></div></section>` : ''}
    <section class="card"><div class="block-head"><h2>${esc(L('Vorbereitung', 'Preparation'))}</h2><span class="mute small">${rd.done} / ${rd.items.length}</span></div>
      <ul class="te-check">${rd.items.map(x => `<li class="${x.ok ? 'ok' : ''}"><button type="button" data-step="${x.k}"><span class="te-ck" aria-hidden="true">${x.ok ? '✓' : ''}</span><span>${esc(x.label)}</span><b class="num">${esc(x.val)}</b><span class="te-go" aria-hidden="true">›</span></button></li>`).join('')}</ul></section>
    <section class="card"><div class="block-head"><h2>${esc(t('te_lineup'))}</h2><button type="button" class="btn ghost sm" data-step="lineup">${esc(L('Bearbeiten', 'Edit'))}</button></div>
      <div class="te-ov">${lineup.map((l, i) => `<div class="te-ov-c${l.player_id ? '' : ' empty'}"><span class="lu-n">${i + 1}</span><div><b>${esc(l.player_id ? pname(l.player_id) : t('te_slot') + ' ' + (i + 1))}</b><small>${esc(l.faction || '–')}${l.disposition ? ' · ' + esc(l.disposition) : ''}</small>
        ${l.list ? `<button type="button" class="te-lchip" data-lview="${i}">📋 ${esc(l.list.name)} · ${esc(l.list.points)}</button>` : `<small class="mute">${esc(L('Keine Liste', 'No list'))}</small>`}</div></div>`).join('')}</div>
      ${bench.length ? `<p class="mute small te-bench-ov">${esc(L('Ersatzbank', 'Bench'))}: ${bench.map(b => esc(pname(b.player_id) + (b.faction ? ` (${short(b.faction)})` : ''))).join(', ')}</p>` : ''}</section>
    ${played ? rs.map(r => { const tt = tot(r); return `<section class="card"><div class="block-head"><h2>${esc(t('round'))} ${r.round_no}${r.opp_name ? ' · vs ' + esc(r.opp_name) : ''}</h2>${tt ? `<b class="num te-rt ${tt[0] > tt[1] ? 'win' : tt[0] < tt[1] ? 'loss' : ''}">${tt[0]} : ${tt[1]}</b>` : ''}</div>
      ${(r.pairings || []).length ? `<div class="scroll"><table class="pairs"><thead><tr><th>${esc(t('player'))}</th><th>${esc(t('te_vs'))}</th><th>${esc(t('te_scores'))}</th><th>${esc(t('te_actual'))}</th></tr></thead><tbody>${rows(r)}</tbody></table></div>` : `<p class="mute small">${esc(t('te_sum_nopair'))}</p>`}
      ${r.notes ? `<p class="te-note">${esc(r.notes)}</p>` : ''}</section>`; }).join('') : ''}
    <section class="card"><h2>${esc(t('te_notes'))}</h2><textarea class="notes" data-evnotes rows="4" maxlength="8000" placeholder="${esc(t('te_notes_ph'))}">${esc(e.notes || '')}</textarea></section>`;
}

// ---------- line-up: players (sign-ups first), factions, dispositions, army lists, bench
function playerOpts(e, cur) {
  const ev = evOf(e); const rank = { yes: 0, maybe: 1 };
  const ps = players().slice().sort((a, b) => ev ? (rank[rsvpOf(ev.id, a.id)] ?? 2) - (rank[rsvpOf(ev.id, b.id)] ?? 2) : 0);
  const mark = p => { const s = ev ? rsvpOf(ev.id, p.id) : null; return (s === 'yes' ? '✓ ' : s === 'maybe' ? '? ' : s === 'no' ? '✕ ' : '') + p.name + (p.reserve ? L(' · Ersatz', ' · reserve') : ''); };
  return opts(ps.map(p => [p.id, mark(p)]), cur, t('player'));
}
function listCell(l, i) {
  const mine = l.player_id && +l.player_id === +myPlayer();
  if (l.list) { const det = ((l.list.data || {}).dets || [])[0];
    return `<div class="lu-list"><button type="button" class="te-lchip" data-lview="${i}" title="${esc(L('Liste ansehen', 'View list'))}">📋 <b>${esc(l.list.name)}</b> <span class="mute">${esc(l.list.points)} ${esc(L('Pkt', 'pts'))}${det ? ' · ' + esc(det) : ''}</span></button>${mine ? `<button type="button" class="btn ghost sm" data-lpick="${i}">${esc(L('Ändern', 'Change'))}</button>` : ''}</div>`; }
  return `<div class="lu-list">${mine ? `<button type="button" class="btn ghost sm" data-lpick="${i}">📋 ${esc(L('Liste einreichen', 'Submit list'))}</button>` : `<small class="mute">${esc(l.player_id ? L('Noch keine Liste eingereicht', 'No list submitted yet') : '')}</small>`}</div>`;
}
function lineupView(e, lineup, errs, bad) {
  const rulesTxt = [e.rules?.no_dup && t('rule_no_dup'), e.rules?.chapters_as_sm && t('rule_chapters'), e.rules?.disp_max && `${t('rule_disp_max')}: ${e.rules.disp_max}`].filter(Boolean);
  const bench = e.bench || [];
  return `<section class="card"><div class="block-head"><h2>${esc(t('te_lineup'))}</h2><div class="chips te-rules">${rulesTxt.map(x => `<span class="chip">${esc(x)}</span>`).join('')}</div></div>
      ${evOf(e) ? `<p class="mute small">${esc(L('✓ = Zusage, ? = vielleicht, ✕ = Absage im Kalender. Zugesagte stehen oben in der Auswahl.', '✓ = yes, ? = maybe, ✕ = no in the calendar. Players who said yes are listed first.'))}</p>` : ''}
      <div class="lineup">${lineup.map((l, i) => { const pl = playerById(l.player_id); const armies = (pl?.armies || []).map(a => a.army).filter(Boolean);
        return `<div class="lu lu2${bad.has(i + 1) ? ' bad' : ''}" data-slot="${i}"><span class="lu-n">${i + 1}</span>
          <select data-f="player_id" aria-label="${esc(t('player'))} ${i + 1}">${playerOpts(e, l.player_id)}</select>
          <select data-f="faction" aria-label="${esc(t('faction'))} ${i + 1}">${opts([...new Set([...armies, ...FACTIONS])], l.faction, t('faction'))}</select>
          <select data-f="disposition" aria-label="${esc(t('disposition'))} ${i + 1}">${opts(DISPOSITIONS, l.disposition, t('disposition'))}</select>${listCell(l, i)}</div>`; }).join('')}</div>
      <div class="rule-msgs" aria-live="polite">${errs.length ? errs.map(x => `<p class="rule-err">⚠ ${esc(x.msg)}</p>`).join('') : `<p class="rule-ok">✓ ${esc(t('te_ok'))}</p>`}</div>
      <p class="mute small">${esc(L('Jeder reicht seine eigene Liste aus dem List Builder ein – das Team sieht sie hier, in den Runden und im Missions-Tracker. Nach Änderungen im List Builder einfach neu einreichen.', 'Everyone submits their own list from the list builder – the team sees it here, in the rounds and in the mission tracker. After changes in the list builder just submit it again.'))}</p></section>
    <section class="card"><div class="block-head"><h2>${esc(L('Ersatzbank', 'Bench'))}</h2>${can('captain') && bench.length < BENCH_MAX ? `<button type="button" class="btn ghost sm" data-benchadd>+ ${esc(L('Ersatzspieler', 'Substitute'))}</button>` : ''}</div>
      ${bench.length ? `<div class="lineup">${bench.map((b, i) => { const pl = playerById(b.player_id); const armies = (pl?.armies || []).map(a => a.army).filter(Boolean);
        return `<div class="lu lu-b" data-bench="${i}"><span class="lu-n">E${i + 1}</span><select data-bf="player_id" aria-label="${esc(t('player'))}">${playerOpts(e, b.player_id)}</select>
          <select data-bf="faction" aria-label="${esc(t('faction'))}">${opts([...new Set([...armies, ...FACTIONS])], b.faction, t('faction'))}</select>${can('captain') ? `<button type="button" class="icon xs" data-benchdel="${i}" aria-label="${esc(t('delete'))}">✕</button>` : '<span></span>'}</div>`; }).join('')}</div>`
        : `<p class="mute small">${esc(L('Ersatzspieler (auch Anwärter / Ersatz) sehen und bearbeiten das Teamturnier wie die Aufstellung.', 'Substitutes (also prospects / reserves) can see and edit the team event like the line-up.'))}</p>`}</section>`;
}
async function pickList(e, i) {
  const { myLists } = await import('./lb-view.js?v=202612171057');
  const ls = await myLists(); const lineup = fullLineup(e); const cur = lineup[i].list;
  if (!ls.length) return toast(L('Du hast noch keine Listen im List Builder (Apps → List Builder).', 'You have no lists in the list builder yet (Apps → List Builder).'), true);
  const want = lineup[i].faction; const sorted = ls.slice().sort((a, b) => (facName(b.faction) === want) - (facName(a.faction) === want));
  const v = await modal(L('Armeeliste einreichen', 'Submit army list'), `<p class="mute small">${esc(L('Das Team sieht die Liste in diesem Teamturnier (nicht auf öffentlichen Seiten). Es wird der aktuelle Stand übernommen.', 'The team sees the list in this team event (not on public pages). The current version is used.'))}</p>
    <label>${esc(L('Liste', 'List'))}<select name="id">${opts(sorted.map(r => [r.id, `${r.name} · ${facName(r.faction) || r.faction} · ${r.points} ${L('Pkt', 'pts')}`]), cur?.id)}</select></label>
    ${cur ? `<label class="check"><input type="checkbox" name="off"> ${esc(L('Liste entfernen', 'Remove list'))}</label>` : ''}`, { submit: L('Einreichen', 'Submit') });
  if (!v) return;
  const next = fullLineup(tev()).map(x => Object.assign({}, x));
  if (v.off) delete next[i].list;
  else { const r = ls.find(x => x.id === +v.id); if (!r) return;
    next[i].list = { id: r.id, name: r.name, faction: r.faction, points: r.points, data: r.data, at: r.updated_at };
    const f = facName(r.faction); if (f && !next[i].faction) next[i].faction = f;
    const d = dispName((r.data || {}).fd); if (d && !next[i].disposition) next[i].disposition = d; }
  patchEvent({ lineup: next }); state.render(); toast(v.off ? L('Liste entfernt', 'List removed') : L('Liste eingereicht', 'List submitted'));
}
async function viewList(snap, who) {
  if (!snap) return;
  try { const { loadList, listHtml } = await import('./lb-view.js?v=202612171057');
    const ctx = await loadList({ name: snap.name, faction: snap.faction, data: snap.data });
    modal(who ? `${who} · ${snap.name}` : snap.name, `<div class="te-lv">${listHtml(ctx)}</div>`, { submit: t('close'), wide: true, single: true });
  } catch (err) { toast(err.message, true); }
}

function matrixCols(e) {
  const fromOpps = [...new Set((e.opponents || []).flatMap(o => o.players.map(p => p.faction)).filter(Boolean))];
  return allCols || !fromOpps.length ? MATRIX_COLS : fromOpps;
}
function matrixView(e, lineup) {
  const rows = lineup.filter(l => l.faction); const cols = matrixCols(e);
  const hasOpps = (e.opponents || []).some(o => o.players.some(p => p.faction));
  return `<section class="card"><div class="block-head"><h2>${esc(t('st_matrix'))}</h2>
      <div class="row-actions">${hasOpps ? `<label class="check small"><input type="checkbox" data-allcols${allCols ? ' checked' : ''}> ${esc(t('mx_all'))}</label>` : ''}
      <button type="button" class="btn ghost sm" data-mxfill>${esc(t('mx_fill'))}</button>${can('captain') ? `<button type="button" class="btn ghost sm" data-mxreset>${esc(t('mx_reset'))}</button>` : ''}</div></div>
      <p class="mute small">${esc(t('mx_intro'))}${hasOpps && !allCols ? ' ' + L('Gezeigt werden die Fraktionen der gescouteten Gegnerteams.', 'Showing the factions of the scouted opponent teams.') : ''}</p>
      ${rows.length ? `<div class="scroll matrix-wrap"><table class="matrix ratings evmx"><thead><tr><th class="corner">${esc(t('our_lineup'))}</th>${cols.map(f => `<th class="vert" title="${esc(f)}"><span>${esc(short(f))}</span></th>`).join('')}<th>Ø</th></tr></thead><tbody>
        ${rows.map(l => { const vals = cols.map(f => rateOf(e, l.faction, f)); const ok = vals.filter(v => v != null);
          return `<tr><th>${esc(l.player_id ? pname(l.player_id) : '')}<br><small class="mute">${esc(short(l.faction))}</small></th>${cols.map((f, j) => `<td class="rt ${rtClass(vals[j])}"><select data-mx="${esc(mkey(l.faction, f))}" aria-label="${esc(l.faction)} vs ${esc(f)}">${opts(RATINGS, vals[j] != null ? String(vals[j]) : '', '·')}</select></td>`).join('')}
            <td class="num">${ok.length ? fmt1(avg(ok)) : ''}</td></tr>`; }).join('')}</tbody></table></div>
        <div class="chips mx-legend">${[['1', 'mx_l1'], ['2', 'mx_l2'], ['3', 'mx_l3'], ['4', 'mx_l4'], ['5', 'mx_l5']].map(([v, k]) => `<span class="chip rt rt${v}"><b>${v}</b> ${esc(t(k))}</span>`).join('')}</div>`
      : `<p class="notice">${esc(t('mx_need_lineup'))}</p>`}</section>`;
}

// ---------- opponent teams: factions, dispositions, names, notes and pasted army lists
function detectList(text) {
  const head = String(text || '').split(/\r?\n/).slice(0, 25).join('\n').toLowerCase();
  const hits = FACTIONS.map(f => ({ f, i: head.indexOf(f.toLowerCase()) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i);
  const chapter = hits.find(x => x.f !== 'Space Marines' && x.f !== 'Chaos Space Marines' && (CHAPTERS.includes(x.f) || x.f === 'Chaos Space Marines'));
  const csm = hits.find(x => x.f === 'Chaos Space Marines');
  const faction = csm ? 'Chaos Space Marines' : chapter ? chapter.f : hits[0] ? hits[0].f : '';
  const disposition = DISPOSITIONS.find(d => head.includes(d.toLowerCase())) || '';
  const pts = String(text || '').match(/(\d{3,4})\s*(?:points|pts|punkte)\b/i);
  return { faction, disposition, points: pts ? +pts[1] : null };
}
function oppsView(e, lineup) {
  const opps = e.opponents || []; const ours = lineup.filter(l => l.faction);
  return `<p class="mute">${esc(t('opps_intro'))} ${esc(L('Listen der Gegner (Text-Export aus GW-App, New Recruit o. Ä.) kannst du mit 📋 einfügen – Fraktion und Disposition werden erkannt.', 'Opponent lists (text export from the GW app, New Recruit etc.) can be pasted with 📋 – faction and disposition are detected.'))}</p>
    ${opps.map((o, oi) => { const isOpen = oppOpen === o.id || (oppOpen == null && oi === opps.length - 1);
      const factions = o.players.filter(p => p.faction);
      const pv = (l, p) => rateOf(e, l.faction, p.faction);
      return `<details class="card opp" data-opp="${o.id}"${isOpen ? ' open' : ''}><summary><b>${esc(o.name || t('opp_unnamed'))}</b> <span class="mute small">${factions.map(p => esc(short(p.faction))).join(' · ') || ''}</span>${o.players.some(p => p.list) ? ` <span class="tag">📋 ${o.players.filter(p => p.list).length}</span>` : ''}</summary>
      <div class="grid2"><label>${esc(t('opp_team_name'))}<input data-oname value="${esc(o.name)}" maxlength="60"></label><span></span></div>
      <div class="opp-rows">${o.players.map((p, j) => `<div class="opp-row" data-op="${j}"><span class="lu-n">${LET(j)}</span>
        <select data-k="faction" aria-label="${esc(t('opp_faction'))} ${j + 1}">${opts(FACTIONS, p.faction, t('opp_faction'))}</select>
        <select data-k="disposition" aria-label="${esc(t('opp_disp'))} ${j + 1}">${opts(DISPOSITIONS, p.disposition, t('opp_disp'))}</select>
        <input data-k="name" value="${esc(p.name || '')}" maxlength="40" placeholder="${esc(t('opp_name'))}">
        <input data-k="note" class="wide" value="${esc(p.note || '')}" maxlength="200" placeholder="${esc(t('opp_player_note'))}">
        <span class="opp-lb"><button type="button" class="btn ghost sm${p.list ? ' has' : ''}" data-oplist="${j}" title="${esc(L('Armeeliste', 'Army list'))}">📋${p.list ? ' ✓' : ''}</button>${p.bcpList ? `<a class="btn ghost sm" href="${bcpListUrl(p.bcpList)}" target="_blank" rel="noopener" title="${esc(L('Liste auf BCP', 'List on BCP'))}">BCP ↗</a>` : ''}</span></div>`).join('')}</div>
      ${ours.length && factions.length ? `<h3 class="sub">${esc(t('mt_title'))}</h3><div class="scroll matrix-wrap"><table class="matrix ratings"><thead><tr><th class="corner"></th>${ours.map(l => `<th>${esc(l.player_id ? pname(l.player_id) : '')}<br><small class="mute">${esc(short(l.faction))}</small></th>`).join('')}<th>Ø</th></tr></thead><tbody>
        ${factions.map(p => { const vals = ours.map(l => pv(l, p)); const ok = vals.filter(v => v != null); return `<tr><th>${esc(short(p.faction))}${p.disposition ? `<br><small class="mute">${esc(p.disposition)}</small>` : ''}</th>${vals.map(v => `<td class="rt ${rtClass(v)}">${v ?? '·'}</td>`).join('')}<td class="num">${ok.length ? fmt1(avg(ok)) : ''}</td></tr>`; }).join('')}
        <tr class="sum"><th>Ø</th>${ours.map(l => { const ok = factions.map(p => pv(l, p)).filter(v => v != null); return `<td class="num">${ok.length ? fmt1(avg(ok)) : ''}</td>`; }).join('')}<td></td></tr></tbody></table></div>` : ''}
      <label>${esc(t('opp_team_note'))}<textarea class="notes" data-onote rows="3" maxlength="2000">${esc(o.note || '')}</textarea></label>
      <div class="form-actions"><button type="button" class="btn primary sm" data-oppround="${o.id}"${factions.length ? '' : ' disabled'}>${esc(t('opp_to_round'))}</button>${can('captain') ? `<button type="button" class="btn ghost sm" data-oppdel="${o.id}">${esc(t('delete'))}</button>` : ''}</div></details>`; }).join('')}
    <div class="row-actions"><button type="button" class="btn ghost" data-oppadd>+ ${esc(t('opp_add'))}</button><button type="button" class="btn ghost" data-bcpimp>⇣ ${esc(L('Teams aus BCP importieren', 'Import teams from BCP'))}</button></div>`;
}
async function oppList(e, oid, j, ro) {
  const o = (e.opponents || []).find(x => x.id === oid); if (!o) return; const p = o.players[j] || {};
  if (ro) return showOppList(p, j);
  const v = await modal(L(`Armeeliste ${LET(j)}${p.name ? ' · ' + p.name : ''}`, `Army list ${LET(j)}${p.name ? ' · ' + p.name : ''}`), `<p class="mute small">${esc(L('Text-Export der Liste einfügen. Fraktion, Disposition und Punkte werden erkannt und leere Felder ausgefüllt.', 'Paste the text export of the list. Faction, disposition and points are detected and empty fields filled in.'))}</p>
    ${p.bcpList ? `<p><a class="btn ghost sm" href="${bcpListUrl(p.bcpList)}" target="_blank" rel="noopener">${esc(L('Liste auf BCP öffnen ↗', 'Open list on BCP ↗'))}</a> <small class="mute">${esc(L('dort kopieren und hier einfügen', 'copy it there and paste it here'))}</small></p>` : ''}
    <textarea name="list" rows="14" maxlength="12000" class="te-paste" placeholder="${esc(L('Liste hier einfügen …', 'Paste the list here …'))}">${esc(p.list || '')}</textarea>`, { submit: t('save'), wide: true });
  if (!v) return;
  const txt = v.list.trim(); const d = detectList(txt);
  editOpp(e, oid, x => { const q = x.players[j]; if (txt) q.list = txt; else delete q.list; if (d.faction && (!q.faction || q.faction !== d.faction)) q.faction = d.faction; if (d.disposition && !q.disposition) q.disposition = d.disposition; if (d.points) q.points = d.points; });
  oppOpen = oid; state.render();
  if (txt) toast(d.faction ? L(`Erkannt: ${d.faction}${d.disposition ? ' · ' + d.disposition : ''}`, `Detected: ${d.faction}${d.disposition ? ' · ' + d.disposition : ''}`) : L('Liste gespeichert – Fraktion bitte selbst wählen.', 'List saved – please choose the faction yourself.'));
}
function showOppList(p, j) { if (!p || !p.list) return; modal(`${LET(j)}${p.name ? ' · ' + p.name : ''} · ${p.faction || ''}`, `<pre class="te-pre">${esc(p.list)}</pre>`, { submit: t('close'), wide: true, single: true }); }

// ---------- pairing process (defender / attackers / choice), with tips from the predictions
// draft.steps[k] = { ud, td, ua: [o, o], ta: [j, j], uc, tc }: our / their defender, our / their two attackers,
// uc = the attacker of theirs our defender plays, tc = our attacker their defender picks. A step is the last one when 4 or
// fewer players of each team are left: the refused attackers play each other, the last players play each other.
function draftRun(size, steps) {
  let ours = [...Array(size).keys()], theirs = [...Array(size).keys()]; const games = []; const out = [];
  for (const s of steps) {
    if (ours.length <= 1) break;
    const st = { s, final: ours.length <= 4, ours: ours.slice(), theirs: theirs.slice() }; out.push(st);
    st.complete = s.ud != null && s.td != null && (s.ua || []).length === 2 && (s.ta || []).length === 2 && s.uc != null && s.tc != null;
    if (!st.complete) break;
    games.push({ o: s.ud, t: s.uc, k: 'D' }, { o: s.tc, t: s.td, k: 'A' });
    const ru = s.ua.find(x => x !== s.tc), rt = s.ta.find(x => x !== s.uc);
    ours = ours.filter(x => x !== s.ud && x !== s.tc); theirs = theirs.filter(x => x !== s.td && x !== s.uc);
    if (st.final) { games.push({ o: ru, t: rt, k: 'R' }); ours = ours.filter(x => x !== ru); theirs = theirs.filter(x => x !== rt); }
  }
  if (ours.length === 1 && theirs.length === 1) { games.push({ o: ours[0], t: theirs[0], k: 'L' }); ours = []; theirs = []; }
  return { out, games, ours, theirs, done: !ours.length };
}
const second = (arr, dir) => { const s = arr.slice().sort((a, b) => dir * (a - b)); return s.length > 1 ? s[1] : s[0]; };
function pairAssist(e, lineup, opp, rd, val) {
  const size = e.size; const steps = ((rd.draft || {}).steps || []).map(s => Object.assign({ ua: [], ta: [] }, s));
  const run = draftRun(size, steps);
  let last = run.out[run.out.length - 1];
  if ((!last || last.complete) && !run.done) { const ns = { ua: [], ta: [] }; steps.push(ns); const r2 = draftRun(size, steps); last = r2.out[r2.out.length - 1]; run.out = r2.out; }
  const on = n => esc(slotName(lineup[n], n)), tn = j => esc(oppName(opp[j], j));
  const vv = (o, j) => fmtN(val(o, j));
  const stepHtml = (st, k) => {
    const s = st.s; const cur = !st.complete;
    if (!cur) { const ru = s.ua.find(x => x !== s.tc), rt = s.ta.find(x => x !== s.uc);
      return `<li class="pa-done"><b>${esc(L('Schritt', 'Step'))} ${k + 1}</b> · ${esc(L('Defender', 'Defender'))} ${on(s.ud)} ${esc(t('te_vs'))} ${tn(s.uc)} · ${on(s.tc)} ${esc(t('te_vs'))} ${tn(s.td)} (${esc(L('Defender', 'defender'))})${st.final ? ` · ${on(ru)} ${esc(t('te_vs'))} ${tn(rt)} (${esc(L('abgelehnt', 'refused'))})` : ` · ${esc(L('abgelehnt zurück', 'refused back'))}: ${on(ru)}, ${tn(rt)}`}</li>`; }
    // tips: our defender = best worst case (they send their two best attackers, we take the better one = 2nd lowest)
    const dScore = d => second(st.theirs.map(j => val(d, j)), 1);
    const tipD = st.ours.slice().sort((a, b) => dScore(b) - dScore(a))[0];
    const likelyTD = st.theirs.slice().sort((a, b) => second(st.ours.map(o => val(o, a)), -1) - second(st.ours.map(o => val(o, b)), -1))[0];
    const restOurs = st.ours.filter(x => x !== s.ud), restTheirs = st.theirs.filter(x => x !== s.td);
    const tipA = s.td != null ? restOurs.slice().sort((a, b) => val(b, s.td) - val(a, s.td)).slice(0, 2) : [];
    const tipC = (s.ta || []).length === 2 && s.ud != null ? s.ta.slice().sort((a, b) => val(s.ud, b) - val(s.ud, a))[0] : null;
    const sel2 = (f, list, v, fmt, blank) => `<select data-pa="${k}|${f}">${opts(list.map(x => [x, fmt(x)]), v ?? '', blank)}</select>`;
    const tip = txt => txt ? `<small class="pa-tip">💡 ${txt}</small>` : '';
    const uaOpts = i => restOurs.filter(x => x !== (s.ua || [])[1 - i]);
    const taOpts = i => restTheirs.filter(x => x !== (s.ta || [])[1 - i]);
    return `<li class="pa-cur"><b>${esc(L('Schritt', 'Step'))} ${k + 1}${st.final ? ' · ' + esc(L('letzter', 'last')) : ''}</b> <span class="mute small">${st.ours.length} ${esc(L('je Team übrig', 'left per team'))}</span>
      <div class="pa-grid">
        <label>${esc(L('Unser Defender', 'Our defender'))}${sel2('ud', st.ours, s.ud, x => slotName(lineup[x], x), '–')}${tip(tipD != null ? `${on(tipD)} (${esc(L('mind.', 'at least'))} ≈${fmtN(dScore(tipD))})` : '')}</label>
        <label>${esc(L('Ihr Defender', 'Their defender'))}${sel2('td', st.theirs, s.td, x => oppName(opp[x], x), '–')}${tip(likelyTD != null && s.td == null ? `${esc(L('wahrscheinlich', 'likely'))} ${tn(likelyTD)}` : '')}</label>
        <label>${esc(L('Unsere Attacker', 'Our attackers'))}<span class="pa-two">${sel2('ua0', uaOpts(0), (s.ua || [])[0], x => slotName(lineup[x], x), '–')}${sel2('ua1', uaOpts(1), (s.ua || [])[1], x => slotName(lineup[x], x), '–')}</span>${tip(tipA.length ? `${tipA.map(on).join(' + ')} (${tipA.map(o => '≈' + vv(o, s.td)).join(', ')})` : s.td == null ? esc(L('erst ihren Defender wählen', 'choose their defender first')) : '')}</label>
        <label>${esc(L('Ihre Attacker', 'Their attackers'))}<span class="pa-two">${sel2('ta0', taOpts(0), (s.ta || [])[0], x => oppName(opp[x], x), '–')}${sel2('ta1', taOpts(1), (s.ta || [])[1], x => oppName(opp[x], x), '–')}</span></label>
        <label>${esc(L('Unser Defender spielt gegen', 'Our defender plays'))}${sel2('uc', s.ta || [], s.uc, x => `${oppName(opp[x], x)}${s.ud != null ? ' · ≈' + vv(s.ud, x) : ''}`, '–')}${tip(tipC != null && s.uc == null ? `${tn(tipC)} (≈${vv(s.ud, tipC)})` : '')}</label>
        <label>${esc(L('Ihr Defender wählt', 'Their defender picks'))}${sel2('tc', s.ua || [], s.tc, x => `${slotName(lineup[x], x)}${s.td != null ? ' · ≈' + vv(x, s.td) : ''}`, '–')}</label>
      </div></li>`;
  };
  const fixed = run.games; const fixSum = fixed.reduce((a, g) => a + val(g.o, g.t), 0);
  const rest = run.done ? { total: 0 } : bestAssign(run.ours, run.theirs, val);
  const kind = { D: L('Defender', 'Defender'), A: L('Attacker', 'Attacker'), R: L('Abgelehnt', 'Refused'), L: L('Letztes Spiel', 'Last game') };
  return `<details class="card pa"${(rd.pairings || []).length === size ? '' : ' open'}><summary><h2>${esc(L('Pairing-Prozess', 'Pairing process'))}</h2><span class="mute small">${esc(L('Defender · Attacker · Wahl', 'defender · attackers · choice'))}</span></summary>
    <p class="mute small">${esc(L('Schritt für Schritt eintragen, was beide Teams legen. Die Tipps (💡) kommen aus der Vorhersage-Matrix unten: Defender mit dem besten schlechtesten Fall, die zwei stärksten Attacker gegen ihren Defender, die bessere Wahl.', 'Enter step by step what both teams put down. The tips (💡) come from the prediction matrix below: the defender with the best worst case, the two strongest attackers against their defender, the better choice.'))}</p>
    <ol class="pa-steps">${run.out.map(stepHtml).join('')}</ol>
    ${fixed.length ? `<div class="pa-fixed"><b>${esc(L('Feste Paarungen', 'Fixed pairings'))}</b><ul>${fixed.map(g => `<li><span>${on(g.o)} ${esc(t('te_vs'))} ${tn(g.t)} <small class="mute">${esc(kind[g.k])}</small></span><span class="num ${heat(val(g.o, g.t))}">≈${vv(g.o, g.t)}</span></li>`).join('')}</ul>
      <p class="small">${esc(L('Erwartet', 'Expected'))}: <b>≈ ${fmtN(fixSum + rest.total)} GP</b>${run.done ? '' : ` <span class="mute">(${esc(L('fest', 'fixed'))} ${fmtN(fixSum)} + ${esc(L('bestmöglicher Rest', 'best possible rest'))} ${fmtN(rest.total)})`}</span></p></div>` : ''}
    <div class="form-actions">${run.done ? `<button type="button" class="btn primary sm" data-paapply>${esc(L('Als Pairings übernehmen', 'Use as pairings'))}</button>` : ''}${steps.some(s => s.ud != null || s.td != null) ? `<button type="button" class="btn ghost sm" data-pareset>${esc(L('Neu starten', 'Start over'))}</button>` : ''}</div></details>`;
}
function paChange(rd, key, value, size) {
  const [k, f] = key.split('|'); const steps = JSON.parse(JSON.stringify(((rd.draft || {}).steps) || [])).slice(0, +k + 1);
  while (steps.length <= +k) steps.push({ ua: [], ta: [] });
  const s = Object.assign({ ua: [], ta: [] }, steps[+k]); const v = value === '' ? null : +value;
  if (f === 'ud') { s.ud = v; s.ua = []; s.tc = null; s.uc = null; }
  if (f === 'td') { s.td = v; s.ta = []; s.uc = null; s.tc = null; }
  if (f === 'ua0' || f === 'ua1') { const a = s.ua.slice(); a[f === 'ua0' ? 0 : 1] = v; s.ua = a.filter(x => x != null); s.tc = null; }
  if (f === 'ta0' || f === 'ta1') { const a = s.ta.slice(); a[f === 'ta0' ? 0 : 1] = v; s.ta = a.filter(x => x != null); s.uc = null; }
  if (f === 'uc') s.uc = v; if (f === 'tc') s.tc = v;
  // last step with 3 left: after the defender the other two are the attackers
  const run = draftRun(size, steps.slice(0, +k)); const pool = run.ours.length;
  if (pool === 3) { if (s.ud != null && s.ua.length < 2) s.ua = run.ours.filter(x => x !== s.ud); if (s.td != null && s.ta.length < 2) s.ta = run.theirs.filter(x => x !== s.td); }
  steps[+k] = s; patchRound(rd, { draft: { steps } });
}

// ---------- BCP: teams, players, factions and list links of a team event (the list texts need a BCP login, so they are linked)
const bcpListUrl = id => 'https://www.bestcoastpairings.com/list/' + encodeURIComponent(id);
const bcpFac = p => { if (p.sub && CHAPTERS.includes(p.sub)) return p.sub; const n = nrm(p.faction); const f = n && (FACTIONS.find(x => nrm(x) === n) || FACTIONS.find(x => nrm(x).startsWith(n) || n.startsWith(nrm(x)))); if (f) return f; return FACTIONS.find(x => p.sub && nrm(x) === nrm(p.sub)) || ''; };
async function bcpImport(e) {
  const ev = evOf(e); const url0 = e.bcp_url || (ev && ev.bcp_url) || '';
  const v = await modal(L('Teams aus BCP importieren', 'Import teams from BCP'), `<p class="mute small">${esc(L('Link zum Event auf Best Coast Pairings. Übernommen werden alle Teams mit Spielern, Fraktionen und dem Link zu jeder Liste. Erneut importieren aktualisiert die Teams – Notizen, Dispositionen und eingefügte Listen bleiben.', 'Link to the event on Best Coast Pairings. All teams are taken over with players, factions and the link to each list. Importing again updates the teams – notes, dispositions and pasted lists stay.'))}</p>
    <label>BCP-Link<input name="url" type="url" required inputmode="url" placeholder="https://www.bestcoastpairings.com/event/…" value="${esc(url0)}"></label>`, { submit: L('Laden', 'Load') });
  if (!v) return;
  const url = v.url.trim(); if (!/^https:\/\/([a-z0-9-]+\.)*bestcoastpairings\.com\//i.test(url)) return toast(L('Bitte einen Link zu bestcoastpairings.com angeben.', 'Please enter a link to bestcoastpairings.com.'), true);
  toast(L('Lade Teams von BCP …', 'Loading teams from BCP …'));
  let r; try { r = await db.fn('bcp-import', { url, teams: true }); } catch (err) { return toast(L('BCP konnte nicht geladen werden: ', 'Could not load BCP: ') + err.message, true); }
  if (!r || r.error || !(r.teams || []).length) return toast(r && r.error === 'not_found' ? L('Event auf BCP nicht gefunden.', 'Event not found on BCP.') : L('Keine Teams gefunden – sind Teams auf BCP schon eingetragen?', 'No teams found – are teams entered on BCP yet?'), true);
  const ours = new Set(players(true).map(p => nrm(p.name)));
  const isOurs = tm => /monolith/i.test(tm.name) || tm.players.filter(p => ours.has(nrm(p.name))).length >= 2;
  const have = new Set((e.opponents || []).map(o => o.bcp || nrm(o.name)));
  const c = await modal(L(`${r.teams.length} Teams auf BCP`, `${r.teams.length} teams on BCP`), `<p class="mute small">${esc(r.event && r.event.name || '')}</p><div class="bcp-teams">${r.teams.map((tm, i) => `<label class="check bcp-team"><input type="checkbox" name="t${i}" ${isOurs(tm) ? '' : 'checked'}><span><b>${esc(tm.name || '?')}</b>${isOurs(tm) ? ` <span class="tag team">${esc(L('wir', 'us'))}</span>` : have.has(tm.id) || have.has(nrm(tm.name)) ? ` <span class="tag">${esc(L('aktualisieren', 'update'))}</span>` : ''}<small class="mute">${tm.players.map(p => esc(short(bcpFac(p)) || p.faction || '?')).join(' · ')}</small></span></label>`).join('')}</div>`, { submit: L('Importieren', 'Import'), wide: true });
  if (!c) return;
  const list = JSON.parse(JSON.stringify(e.opponents || [])); let added = 0, upd = 0;
  r.teams.forEach((tm, i) => { if (!c['t' + i]) return;
    let o = list.find(x => (tm.id && x.bcp === tm.id) || nrm(x.name) === nrm(tm.name));
    if (!o) { o = newOpp(e.size); list.push(o); added++; } else upd++;
    o.name = tm.name; o.bcp = tm.id || o.bcp || null;
    while (o.players.length < e.size) o.players.push({ faction: '', disposition: '', name: '', note: '' });
    tm.players.slice(0, e.size).forEach((bp, j) => { const q = o.players[j]; q.name = bp.name || q.name; const f = bcpFac(bp); if (f) q.faction = f; if (bp.listId) q.bcpList = bp.listId; });
  });
  patchEvent({ bcp_url: url }); patchOpps(e, list); oppOpen = null; state.render();
  toast(L(`${added} Teams neu, ${upd} aktualisiert`, `${added} teams added, ${upd} updated`));
}

// ---------- live pairing board: tap our defender, their defender, the attackers – the better pick shows right away
function curStep(size, rd) {
  const steps = JSON.parse(JSON.stringify(((rd.draft || {}).steps) || [])).map(x => Object.assign({ ua: [], ta: [] }, x));
  let run = draftRun(size, steps); let last = run.out[run.out.length - 1];
  if ((!last || last.complete) && !run.done) { steps.push({ ua: [], ta: [] }); run = draftRun(size, steps); last = run.out[run.out.length - 1]; }
  return { steps, run, k: run.done ? -1 : run.out.length - 1, st: run.done ? null : last };
}
// expected team total if our defender plays their attacker j (their defender takes our weaker attacker, rest paired at best)
function projChoice(size, steps, k, s, j, val) {
  const run = draftRun(size, steps.slice(0, k)); let ours = run.ours.slice(), theirs = run.theirs.slice();
  let sum = run.games.reduce((a, g) => a + val(g.o, g.t), 0) + val(s.ud, j);
  ours = ours.filter(x => x !== s.ud); theirs = theirs.filter(x => x !== j);
  if (s.td != null && s.ua.length === 2) { const tc = s.tc ?? s.ua.slice().sort((a, b) => val(a, s.td) - val(b, s.td))[0]; sum += val(tc, s.td); ours = ours.filter(x => x !== tc); theirs = theirs.filter(x => x !== s.td); }
  if (ours.length === theirs.length) sum += bestAssign(ours, theirs, val).total;
  return sum;
}
function pmVal(e, lineup, rd) {
  const opp = [...Array(e.size)].map((_, i) => Object.assign({ faction: '', disposition: '', name: '' }, (rd.opp || [])[i] || {})); const pred = rd.predictions || {};
  return { opp, val: (o, j) => { const v = pred[`${o}-${j}`]; if (v != null) return +v; const sg = predictFor(e, lineup[o], opp[j].faction); return sg ? sg.v : 10; } };
}
function pairBoard(e, lineup, rd) {
  const size = e.size; const { opp, val } = pmVal(e, lineup, rd); const { steps, run, k, st } = curStep(size, rd);
  const on = n => esc(slotName(lineup[n], n)), tn = j => esc(oppName(opp[j], j)); const vv = v => fmtN(v);
  const s = st ? st.s : null;
  const phase = !st ? 'done' : (s.ud == null || s.td == null) ? 'D' : (s.ua.length < 2 || s.ta.length < 2) ? 'A' : 'C';
  const dScore = d => second(st.theirs.map(j => val(d, j)), 1);
  const instr = { D: L('Defender legen: tippe unseren Defender (links) und ihren Defender (rechts).', 'Put down defenders: tap our defender (left) and their defender (right).'),
    A: L('Attacker: tippe unsere zwei Attacker gegen ihren Defender und die zwei Attacker, die sie uns geben.', 'Attackers: tap our two attackers against their defender and the two attackers they give us.'),
    C: L('Wahl: tippe rechts, welchen Attacker unser Defender nimmt, und links, welchen unserer Attacker sie nehmen.', 'Choice: tap on the right which attacker our defender takes, and on the left which of our attackers they take.'),
    done: L('Alle Paarungen stehen.', 'All pairings are set.') }[phase];
  const ourRole = x => !s ? '' : x === s.ud ? 'D' : s.ua.includes(x) ? (s.tc === x ? '✓' : 'A') : '';
  const theirRole = j => !s ? '' : j === s.td ? 'D' : s.ta.includes(j) ? (s.uc === j ? '✓' : 'A') : '';
  const card = (side, x) => { const ours = side === 'o'; const l = ours ? lineup[x] : opp[x]; const role = ours ? ourRole(x) : theirRole(x);
    let v = null, vl = '';
    if (phase === 'D' && ours) { v = dScore(x); vl = L('min', 'min'); }
    else if (ours && s && s.td != null) { v = val(x, s.td); vl = L('vs D', 'vs D'); }
    else if (!ours && s && s.ud != null) { v = val(s.ud, x); vl = L('für D', 'for D'); }
    const pick = (phase === 'C' && ((ours && s.ua.includes(x)) || (!ours && s.ta.includes(x)))) || (phase === 'A' && x !== (ours ? s.ud : s.td)) || phase === 'D';
    return `<button type="button" class="pm-card${role ? ' r-' + (role === '✓' ? 'ok' : role) : ''}${pick || role ? '' : ' dim'}" data-pm="${side}|${x}">${role ? `<span class="pm-badge">${role}</span>` : ''}<b>${ours ? on(x) : esc(LET(x) + (l.name ? ' · ' + l.name : ''))}</b><small>${esc(l.faction || '–')}${l.disposition ? ' · ' + esc(l.disposition) : ''}</small>${v != null ? `<span class="pm-v ${heat(v)}"><small>${esc(vl)}</small> ${vv(v)}</span>` : ''}</button>`; };
  // recommendation
  let reco = '';
  if (phase === 'D') { const rank = st.ours.slice().sort((a, b) => dScore(b) - dScore(a)); const likely = st.theirs.slice().sort((a, b) => second(st.ours.map(o => val(o, a)), -1) - second(st.ours.map(o => val(o, b)), -1))[0];
    reco = `<div class="pm-reco"><b>💡 ${esc(L('Bester Defender', 'Best defender'))}: ${on(rank[0])}</b> <span class="mute">(${esc(L('mindestens', 'at least'))} ≈${vv(dScore(rank[0]))})</span>
      <ol class="pm-rank">${rank.slice(0, 3).map(o => `<li>${on(o)} <span class="num ${heat(dScore(o))}">≈${vv(dScore(o))}</span></li>`).join('')}</ol>
      ${likely != null ? `<p class="small mute">${esc(L('Ihr Defender wahrscheinlich', 'Their likely defender'))}: ${tn(likely)}</p>` : ''}</div>`; }
  if (phase === 'A' || phase === 'C') {
    const restOurs = st.ours.filter(x => x !== s.ud); const tipA = restOurs.slice().sort((a, b) => val(b, s.td) - val(a, s.td)).slice(0, 2);
    const cand = s.ta.length ? s.ta : []; const proj = cand.map(j => ({ j, g: val(s.ud, j), tot: projChoice(size, steps, k, s, j, val) })).sort((a, b) => b.tot - a.tot || b.g - a.g);
    const likelyTc = s.ua.length === 2 ? s.ua.slice().sort((a, b) => val(a, s.td) - val(b, s.td))[0] : null;
    reco = `<div class="pm-reco">${s.ua.length < 2 ? `<p><b>💡 ${esc(L('Unsere Attacker gegen', 'Our attackers against'))} ${tn(s.td)}:</b> ${tipA.map(o => `${on(o)} <span class="num ${heat(val(o, s.td))}">≈${vv(val(o, s.td))}</span>`).join(' + ')}</p>` : ''}
      ${proj.length ? `<div class="pm-cmp"><p class="pm-cmp-h">${esc(L('Welchen Attacker nimmt', 'Which attacker does'))} ${on(s.ud)}${esc(L('?', ' take?'))}</p>${proj.map((x, i) => `<div class="pm-opt${i === 0 && proj.length > 1 ? ' best' : ''}${s.uc === x.j ? ' chosen' : ''}"><span>${i === 0 && proj.length > 1 ? '✓ ' : ''}${tn(x.j)}</span><span class="num ${heat(x.g)}">≈${vv(x.g)}</span><small class="mute">${esc(L('Team', 'team'))} ≈${vv(x.tot)}</small></div>`).join('')}
        ${proj.length === 2 ? `<p class="small">${esc(L('Unterschied', 'Difference'))}: <b>${vv(Math.abs(proj[0].tot - proj[1].tot))} GP</b> ${esc(L('fürs Team', 'for the team'))}</p>` : `<p class="small mute">${esc(L('Zweiten Attacker eintragen für den Vergleich.', 'Enter the second attacker to compare.'))}</p>`}</div>` : ''}
      ${likelyTc != null && s.tc == null ? `<p class="small">${esc(L('Sie nehmen wahrscheinlich', 'They will probably take'))} ${on(likelyTc)} <span class="num ${heat(val(likelyTc, s.td))}">≈${vv(val(likelyTc, s.td))}</span></p>` : ''}</div>`; }
  const fixed = run.games; const fixSum = fixed.reduce((a, g) => a + val(g.o, g.t), 0); const rest = run.done ? { total: 0 } : bestAssign(run.ours, run.theirs, val);
  const kind = { D: 'Defender', A: 'Attacker', R: L('abgelehnt', 'refused'), L: L('letztes', 'last') };
  return `<section class="pm">
    <header class="pm-h"><div><span class="eyebrow">${esc(e.title)} · ${esc(t('round'))} ${rd.round_no}${rd.opp_name ? ' · vs ' + esc(rd.opp_name) : ''}</span>
      <h1>${esc(L('Pairing', 'Pairing'))}${st ? ` · ${esc(L('Schritt', 'Step'))} ${k + 1}${st.final ? ' ' + esc(L('(letzter)', '(last)')) : ''}` : ''} <span class="live-dot">● ${esc(t('te_live'))}</span></h1></div>
      <div class="pm-ha"><button type="button" class="btn ghost sm" data-pmundo${steps.some(x => x.ud != null || x.td != null) ? '' : ' disabled'}>↶ ${esc(L('Zurück', 'Undo'))}</button><button type="button" class="btn ghost sm" data-pmclose>✕ ${esc(L('Schließen', 'Close'))}</button></div></header>
    <p class="pm-instr">${esc(instr)}</p>
    ${st ? `<div class="pm-cols"><div class="pm-col"><h3>${esc(L('Wir', 'Us'))} <small class="mute">${st.ours.length}</small></h3>${st.ours.map(x => card('o', x)).join('')}</div><div class="pm-col"><h3>${esc(rd.opp_name || L('Gegner', 'Opponent'))} <small class="mute">${st.theirs.length}</small></h3>${st.theirs.map(x => card('t', x)).join('')}</div></div>${reco}` : ''}
    ${fixed.length ? `<div class="pm-fixed"><h3>${esc(L('Feste Paarungen', 'Fixed pairings'))}</h3><ul>${fixed.map(g => `<li><span>${on(g.o)} <small class="mute">${esc(t('te_vs'))}</small> ${tn(g.t)} <small class="mute">${esc(kind[g.k])}</small></span><span class="num ${heat(val(g.o, g.t))}">≈${vv(val(g.o, g.t))}</span></li>`).join('')}</ul>
      <p>${esc(L('Erwartet', 'Expected'))}: <b>≈ ${vv(fixSum + rest.total)} GP</b>${run.done ? '' : ` <small class="mute">(${esc(L('fest', 'fixed'))} ${vv(fixSum)} + ${esc(L('bester Rest', 'best rest'))} ${vv(rest.total)})</small>`}</p></div>` : ''}
    ${run.done ? `<div class="form-actions"><button type="button" class="btn primary" data-paapply>${esc(L('Als Pairings übernehmen', 'Use as pairings'))}</button></div>` : ''}
  </section>`;
}
function pmTap(e, rd, side, x) {
  const size = e.size; const { steps, k, st } = curStep(size, rd); if (!st) return;
  const s = steps[k]; const phase = (s.ud == null || s.td == null) ? 'D' : (s.ua.length < 2 || s.ta.length < 2) ? 'A' : 'C';
  const tog = (a, v) => a.includes(v) ? a.filter(y => y !== v) : a.length < 2 ? [...a, v] : a;
  if (side === 'o') {
    if (x === s.ud) { s.ud = null; s.ua = []; s.tc = null; s.uc = null; }
    else if (s.ud == null) { s.ud = x; s.ua = s.ua.filter(y => y !== x); }
    else if (phase === 'C' && s.ua.includes(x)) s.tc = s.tc === x ? null : x;
    else { s.ua = tog(s.ua, x); s.tc = null; }
  } else {
    if (x === s.td) { s.td = null; s.ta = []; s.uc = null; s.tc = null; }
    else if (s.td == null) { s.td = x; s.ta = s.ta.filter(y => y !== x); }
    else if (phase === 'C' && s.ta.includes(x)) s.uc = s.uc === x ? null : x;
    else { s.ta = tog(s.ta, x); s.uc = null; }
  }
  const pre = draftRun(size, steps.slice(0, k)); // last step with 3 left: the two others are the attackers
  if (pre.ours.length === 3) { if (s.ud != null && s.ua.length < 2) s.ua = pre.ours.filter(y => y !== s.ud); if (s.td != null && s.ta.length < 2) s.ta = pre.theirs.filter(y => y !== s.td); }
  patchRound(rd, { draft: { steps: steps.slice(0, k + 1) } });
}
function pmUndo(rd) {
  const steps = JSON.parse(JSON.stringify(((rd.draft || {}).steps) || [])).map(x => Object.assign({ ua: [], ta: [] }, x));
  const empty0 = x => x.ud == null && x.td == null && !x.ua.length && !x.ta.length;
  while (steps.length && empty0(steps[steps.length - 1])) steps.pop(); if (!steps.length) return;
  const s = steps[steps.length - 1];
  if (s.tc != null) s.tc = null; else if (s.uc != null) s.uc = null; else if (s.ta.length) s.ta = s.ta.slice(0, -1); else if (s.ua.length) s.ua = s.ua.slice(0, -1); else if (s.td != null) s.td = null; else s.ud = null;
  patchRound(rd, { draft: { steps } });
}

function roundView(e, lineup, rd) {
  setTimeout(() => liveRound(e, lineup, rd), 0);
  const size = e.size;
  const opp = [...Array(size)].map((_, i) => Object.assign({ faction: '', disposition: '', name: '' }, (rd.opp || [])[i] || {}));
  const pred = rd.predictions || {}; const pairs = rd.pairings || [];
  const pairOf = o => pairs.find(p => p.o === o);
  const used = new Set(pairs.filter(p => p.t != null && p.t !== '').map(p => +p.t));
  const linked = (e.opponents || []).find(o => o.id === rd.opp_team);
  const oppPl = j => linked ? linked.players[j] : null;
  let predTot = 0, predN = 0, ourTot = 0, theirTot = 0, done = 0;
  const rows = lineup.map((l, o) => {
    const p = pairOf(o) || {}; const tIdx = p.t === '' || p.t == null ? null : +p.t;
    const pv = tIdx != null ? pred[`${o}-${tIdx}`] : null;
    const g = tIdx != null ? gp(p.us, p.them) : null;
    if (pv != null && tIdx != null) { predTot += +pv; predN++; }
    if (g) { ourTot += g[0]; theirTot += g[1]; done++; }
    const delta = g && pv != null ? g[0] - pv : null;
    const x = tIdx != null ? opp[tIdx] : null; const pm = x ? primaryOf(l.disposition, x.disposition) : '';
    const op = tIdx != null ? oppPl(tIdx) : null; const mine = l.player_id && +l.player_id === +myPlayer();
    const links = [l.list ? `<button type="button" class="te-mini" data-lview="${o}">📋 ${esc(L('Liste', 'List'))}</button>` : '', op && op.list ? `<button type="button" class="te-mini" data-oplview="${tIdx}">📋 ${esc(L('Gegner', 'Opponent'))}</button>` : op && op.bcpList ? `<a class="te-mini" href="${bcpListUrl(op.bcpList)}" target="_blank" rel="noopener">BCP ↗</a>` : '',
      pm ? `<button type="button" class="te-mini" data-lay="${o}">🗺 ${esc(L('Layouts', 'Layouts'))}</button>` : '', mine && l.list && can('app:deploy') ? `<button type="button" class="te-mini" data-deploy="${o}">⤢ ${esc(L('Aufstellen', 'Deploy'))}</button>` : ''].filter(Boolean).join('');
    return `<tr data-o="${o}"><th>${esc(slotName(l, o))}<br><small class="mute">${esc(l.faction || '–')}</small></th>
      <td><select data-pair="${o}" aria-label="${esc(t('te_vs'))}">${opts(opp.map((y, j) => [j, `${LET(j)} · ${y.name ? y.name + ' · ' : ''}${y.faction || t('te_slot') + ' ' + (j + 1)}`]).filter(([j]) => j === tIdx || !used.has(j)), tIdx, t('unpaired'))}</select>
        ${pm ? `<small class="te-pm">Primary: ${esc(pm)}</small>` : ''}${links ? `<span class="te-links">${links}</span>` : ''}</td>
      <td class="num ${heat(pv)}">${pv != null ? esc(pv) : '–'}</td>
      <td class="nowrap"><input class="sc" data-us="${o}" type="number" inputmode="numeric" min="0" max="200" value="${esc(p.us ?? '')}" aria-label="${esc(t('our_score'))}" ${tIdx == null ? 'disabled' : ''}> : <input class="sc" data-them="${o}" type="number" inputmode="numeric" min="0" max="200" value="${esc(p.them ?? '')}" aria-label="${esc(t('opp_score'))}" ${tIdx == null ? 'disabled' : ''}></td>
      <td class="nowrap" data-res="${o}">${resCell(g)}</td>
      <td class="num ${deltaCls(delta)}" data-delta="${o}">${deltaTxt(delta)}</td></tr>`;
  }).join('');
  const allDone = done === size && size > 0;
  // values for best pairing and pairing tips: the predictions, else the matrix / match log, else 10
  const val = (o, j) => { const v = pred[`${o}-${j}`]; if (v != null) return +v; const sg = predictFor(e, lineup[o], opp[j].faction); return sg ? sg.v : 10; };
  const ready = opp.every(x => x.faction) && lineup.every(l => l.faction);
  const bp = ready ? bestPairing(size, val) : null;
  return `<section class="card"><div class="grid2"><label>${esc(t('rd_opp_team'))}<select data-opplink>${opts((e.opponents || []).map(o => [o.id, o.name || t('opp_unnamed')]), rd.opp_team || '', t('rd_manual'))}</select></label>
      <label>${esc(t('opp_team_name'))}<input data-oppname value="${esc(rd.opp_name || '')}" maxlength="60"${linked ? ' readonly' : ''}></label></div>
      ${linked ? `<div class="chips opp-chips">${opp.map((x, j) => `<span class="chip"><b>${LET(j)}</b> ${esc(x.faction || '–')}${x.disposition ? ` · <small>${esc(x.disposition)}</small>` : ''}${x.name ? ` · <small>${esc(x.name)}</small>` : ''}${oppPl(j) && oppPl(j).list ? ` <button type="button" class="te-mini" data-oplview="${j}" aria-label="${esc(L('Armeeliste', 'Army list'))}">📋</button>` : ''}</span>`).join('')}</div><p class="mute small">${esc(t('rd_linked_hint'))}</p>` : `<h3 class="sub">${esc(t('te_opp_lineup'))}</h3>
      <div class="lineup">${opp.map((x, j) => `<div class="lu" data-oslot="${j}"><span class="lu-n">${LET(j)}</span>
        <select data-of="faction" aria-label="${esc(t('opp_faction'))} ${j + 1}">${opts(FACTIONS, x.faction, t('opp_faction'))}</select>
        <select data-of="disposition" aria-label="${esc(t('opp_disp'))} ${j + 1}">${opts(DISPOSITIONS, x.disposition, t('opp_disp'))}</select>
        <input data-of="name" value="${esc(x.name || '')}" maxlength="40" placeholder="${esc(t('opp_name'))}" aria-label="${esc(t('opp_name'))} ${j + 1}"></div>`).join('')}</div>`}</section>
    <section class="card"><div class="block-head"><h2>${esc(t('te_matrix'))}</h2><button class="btn ghost sm" data-apply>${esc(t('te_apply'))}</button></div>
      <div class="scroll matrix-wrap"><table class="matrix heat"><thead><tr><th class="corner"></th>${opp.map((x, j) => `<th><span class="oh">${LET(j)}</span>${esc(short(x.faction) || '–')}${x.name ? `<br><small class="mute">${esc(x.name)}</small>` : ''}</th>`).join('')}<th>Ø</th></tr></thead><tbody>
      ${lineup.map((l, o) => { const vals = [];
        const cells = opp.map((x, j) => { const v = pred[`${o}-${j}`]; const sg = predictFor(e, l, x.faction); if (v != null) vals.push(+v);
          const paired = (pairOf(o) || {}).t; const isPair = paired !== '' && paired != null && +paired === j; const pm = primaryOf(l.disposition, x.disposition);
          return `<td class="${heat(v ?? null)}${isPair ? ' paired' : ''}"${pm ? ` title="Primary: ${esc(pm)}"` : ''}><select data-pred="${o}-${j}" aria-label="${esc(pname(l.player_id))} vs ${esc(x.faction || '')}">${opts(PRED_VALUES.map(n => [n, String(n)]), v ?? '', '·')}</select>
            ${sg ? `<small class="sg" title="${esc(sg.src === 'x' ? t('st_matrix') + ' ' + sg.r : sg.src === 'm' ? 'Master Matrix' : sg.src === 'p' ? t('player') : 'Team')}">≈${esc(fmtN(sg.v))}${sg.n ? ` (${sg.n})` : ''}</small>` : ''}</td>`; }).join('');
        return `<tr><th>${esc(slotName(l, o))}<br><small class="mute">${esc(short(l.faction) || '–')}</small></th>${cells}<td class="num ${heat(vals.length ? avg(vals) : null)}">${vals.length ? fmt1(avg(vals)) : ''}</td></tr>`; }).join('')}
      </tbody></table></div><p class="mute small">${esc(t('te_suggest_note2'))}</p></section>
    ${ready ? `<div class="pm-start"><button type="button" class="btn primary" data-pmopen>▶ ${esc(L('Pairing-Modus (live)', 'Pairing mode (live)'))}</button><small class="mute">${esc(L('Große Ansicht zum Tippen am Tisch – alle sehen jeden Schritt sofort.', 'Big tap view for the table – everyone sees every step right away.'))}</small></div>` + pairAssist(e, lineup, opp, rd, val) : ''}
    <section class="card"><h2>${esc(t('te_pairings'))}</h2>
      ${bp ? `<div class="pair-sug"><div><b>${esc(t('ps_title'))}</b> <span class="mute">≈ ${fmtN(bp.total)} GP</span><br><small>${bp.map.map((j, o) => `${esc(slotName(lineup[o], o))} → ${LET(j)} ${esc(short(opp[j].faction))}`).join(' · ')}</small></div>
        <button type="button" class="btn ghost sm" data-usepair="${bp.map.join(',')}">${esc(t('ps_use'))}</button></div>` : `<p class="mute small">${esc(t('ps_need'))}</p>`}
      <div class="scroll"><table class="pairs"><thead><tr><th>${esc(t('player'))}</th><th>${esc(t('te_vs'))}</th><th>${esc(t('te_pred'))}</th><th>${esc(t('te_scores'))}</th><th>${esc(t('te_actual'))}</th><th>${esc(t('te_delta'))}</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><th colspan="2">${esc(t('te_total'))}</th><td class="num" data-tot="pred">${predN ? fmtN(predTot) : '–'}</td><td></td><td><b class="num" data-tot="act">${done ? `${ourTot}–${theirTot}` : '–'}</b></td><td class="num" data-tot="delta"></td></tr></tfoot></table></div>
      <div class="form-actions">${rd.logged ? `<span class="tag">✓ ${esc(t('te_logged'))}</span>` : can('captain') ? `<button class="btn primary sm" data-tolog ${allDone ? '' : 'disabled'}>${esc(t('te_to_log'))}</button>` : `<small class="mute">${esc(t('te_log_captain'))}</small>`}</div></section>
    <section class="card live-round" data-liveround="${rd.id}"><div class="block-head"><h2><span class="wt-dot"></span>Live</h2><span class="row-actions"><a class="btn ghost sm" href="#/watch">${esc(t('lr_all'))}</a>${rd.logged ? '' : `<button type="button" class="btn ghost sm" data-mkgames>${esc(t('lr_make'))}</button>`}</span></div>
      <div data-livebox><p class="mute small">${esc(t('loading'))}</p></div></section>
    <section class="card"><h2>${esc(t('rd_notes'))}</h2><textarea class="notes" data-rdnotes rows="4" maxlength="8000" placeholder="${esc(t('rd_notes_ph'))}">${esc(rd.notes || '')}</textarea></section>`;
}
async function showLayouts(l, x) {
  const pm = primaryOf(l.disposition, x.disposition);
  let tx = null; try { tx = await db.rpc('mission_texts', { p_token: null }); if (Array.isArray(tx)) tx = tx[0] || null; } catch (_) {}
  const ls = layouts(dispId(l.disposition), dispId(x.disposition), tx && tx.layouts);
  modal(`${l.disposition} vs ${x.disposition}`, `<p>${esc(L('Unsere Primary Mission', 'Our primary mission'))}: <b>${esc(pm || '–')}</b></p>
    ${ls.length ? `<div class="te-lays">${ls.map(y => `<figure class="te-lay${y.portrait ? ' portrait' : ''}"><div><img src="${esc(y.img)}" alt="Layout ${esc(y.n)}" loading="lazy">${y.ov && y.labels ? `<img class="ov" src="${esc(y.labels)}" alt="" loading="lazy">` : ''}</div><figcaption>Layout ${esc(y.n)}</figcaption></figure>`).join('')}</div>
      <p class="mute small">${esc(L('Quelle', 'Source'))}: gdmissions.app</p>` : `<p class="mute">${esc(L('Keine Layouts gefunden.', 'No layouts found.'))}</p>`}`, { submit: t('close'), wide: true, single: true });
}

// pairing set → a tracker game for each paired player (debounced, quiet unless new games were created); live scores polled while the round is open
let agT = null;
function autoGames(e, rd) { if (rd.logged) return; clearTimeout(agT); agT = setTimeout(() => roundGames(e, rd, true), 1200); }
let liveT = null;
function liveRound(e, lineup, rd) {
  clearInterval(liveT);
  const fill = async () => {
    const box = document.querySelector(`[data-liveround="${rd.id}"] [data-livebox]`); if (!box) return clearInterval(liveT);
    let rows = []; try { rows = (await db.rpc('mg_round_live', { p_tround: rd.id })) || []; } catch (err) { box.innerHTML = `<p class="err small">${esc(err.message)}</p>`; return; }
    const bySlot = new Map(); for (const g of rows) { const k = (g.meta || {}).slot; if (k == null) continue; const cur = bySlot.get(k); if (!cur || (!g.done && cur.done) || g.updated_at > cur.updated_at) bySlot.set(k, g); }
    let us = 0, them = 0, n = 0;
    const tr = lineup.map((l, o) => { const g = bySlot.get(o); const p = (rd.pairings || []).find(x => x.o === o); const x = p && p.t !== '' && p.t != null ? (rd.opp || [])[+p.t] || {} : null;
      let cell = `<span class="mute">${esc(x ? t('lr_nogame') : t('unpaired'))}</span>`, gpc = '';
      if (g) { const sc = liveScore(g.state); if (sc.started || g.done) { const v = gp(sc.a, sc.b); us += v[0]; them += v[1]; n++; gpc = `<span class="tag ${v[0] > 10 ? 'win' : v[0] < 10 ? 'loss' : ''}">${v[0]}–${v[1]}</span>`; }
        cell = `<a href="#/watch/${g.id}" class="lr-sc"><b class="num">${sc.a} : ${sc.b}</b> <small class="mute">${esc(g.done ? t('lr_done') : sc.started ? `${t('round')} ${sc.round}` : t('lr_notstarted'))}</small></a>`; }
      return `<tr><th>${esc(slotName(l, o))}<br><small class="mute">${esc(l.faction || '–')}</small></th><td>${x ? `${esc(x.name || '')}<br><small class="mute">${esc(x.faction || '–')}</small>` : '–'}</td><td>${cell}</td><td>${gpc}</td></tr>`; }).join('');
    box.innerHTML = `<div class="scroll"><table class="pairs"><thead><tr><th>${esc(t('player'))}</th><th>${esc(t('te_vs'))}</th><th>${esc(t('lr_score'))}</th><th>${esc(t('te_actual'))}</th></tr></thead><tbody>${tr}</tbody>
      <tfoot><tr><th colspan="3">${esc(t('lr_team'))} <small class="mute">(${n}/${lineup.length})</small></th><td><b class="num">${n ? `${us}–${them}` : '–'}</b></td></tr></tfoot></table></div><p class="mute small">${esc(t('lr_hint'))}</p>`;
  };
  fill(); liveT = setInterval(() => { if (document.visibilityState === 'visible') fill(); }, 8000);
}

// Opponent teams are kept on the event; rounds linked to a team follow its changes until they are logged.
function patchOpps(e, opponents) {
  patchEvent({ opponents });
  for (const r of rounds(e.id)) { const o = opponents.find(x => x.id === r.opp_team); if (!o || r.logged) continue;
    const opp = o.players.map(p => ({ faction: p.faction, disposition: p.disposition, name: p.name }));
    if (JSON.stringify(opp) !== JSON.stringify(r.opp) || r.opp_name !== o.name) patchRound(r, { opp, opp_name: o.name }); }
}
function editOpp(e, id, fn) { const list = JSON.parse(JSON.stringify(e.opponents || [])); const o = list.find(x => x.id === id); if (!o) return; fn(o); patchOpps(e, list); }
function fillPred(e, lineup, oppPlayers, cur) {
  const pred = Object.assign({}, cur || {});
  lineup.forEach((l, o) => oppPlayers.forEach((x, j) => { const k = `${o}-${j}`; if (pred[k] == null) { const sg = predictFor(e, l, x.faction); if (sg) pred[k] = Math.round(sg.v); } }));
  return pred;
}
async function roundForOpp(e, lineup, oid) {
  const o = (e.opponents || []).find(x => x.id === oid); if (!o) return;
  const rs = rounds(e.id);
  const existing = rs.find(r => r.opp_team === oid);
  if (existing) { roundSel = existing.round_no; step = 'rounds'; return state.render(); }
  const blank = rs.find(r => !r.logged && !r.opp_team && !(r.opp || []).some(x => x.faction) && !(r.pairings || []).length);
  const patch = { opp_team: o.id, opp_name: o.name, opp: o.players.map(p => ({ faction: p.faction, disposition: p.disposition, name: p.name })), predictions: fillPred(e, lineup, o.players, {}) };
  if (blank) { patchRound(blank, patch); roundSel = blank.round_no; step = 'rounds'; return state.render(); }
  const n = Math.max(0, ...rs.map(r => r.round_no)) + 1;
  await act(async () => { await db.insert('tevent_rounds', Object.assign({ tevent_id: e.id, round_no: n, pairings: [] }, patch)); roundSel = n; step = 'rounds'; }, ['tevent_rounds'], false);
}
function setBench(e, fn) { const b = JSON.parse(JSON.stringify(e.bench || [])); fn(b); patchEvent({ bench: b }); }
function bind(el, e, lineup, rd, ro) {
  el.onclick = async ev => {
    const back = ev.target.closest('[data-back]'); if (back) { ev.preventDefault(); sel = null; return state.render(); }
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.step) { const was = step; step = b.dataset.step; slide = STEPS.indexOf(step) > STEPS.indexOf(was) ? 'l' : STEPS.indexOf(step) < STEPS.indexOf(was) ? 'r' : ''; state.render(); if (b.closest('.te-check, .block-head')) $('.te-tabs', el)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    if (b.dataset.round) { roundSel = +b.dataset.round; return state.render(); }
    // viewing works for everyone
    if (b.dataset.lview != null) { const l = lineup[+b.dataset.lview]; return viewList(l && l.list, l && l.player_id ? pname(l.player_id) : ''); }
    if (b.dataset.oplview != null && rd) { const o = (e.opponents || []).find(x => x.id === rd.opp_team); return showOppList(o && o.players[+b.dataset.oplview], +b.dataset.oplview); }
    if (b.dataset.lay != null && rd) { const o = +b.dataset.lay; const p = (rd.pairings || []).find(x => x.o === o); if (p) showLayouts(lineup[o], (rd.opp || [])[+p.t] || {}); return; }
    if (b.dataset.oplist != null && ro) { const oc = b.closest('[data-opp]'); return oppList(e, oc.dataset.opp, +b.dataset.oplist, true); }
    if (b.dataset.pmclose !== undefined) { pairMode = false; state.render(); scrollTo(0, 0); return; }
    if (b.dataset.pmopen !== undefined) { pairMode = true; state.render(); scrollTo(0, 0); return; }
    if (b.dataset.deploy != null) { const l = lineup[+b.dataset.deploy]; if (l && l.list) { try { sessionStorage.setItem('monolith.deploy.lb', String(l.list.id)); } catch (_) {} location.hash = '#/deploy'; } return; }
    if (ro) return;
    if (b.dataset.tedel !== undefined && can('captain')) {
      if (!await confirmBox(t('te_delete_q', { title: e.title }))) return;
      const id = e.id; sel = null; return act(() => db.remove('tevents', { id }), ['tevents', 'tevent_rounds'], t('te_deleted')); }
    if (b.dataset.rddel && can('captain')) {
      if (!await confirmBox(t('rd_delete_q', { n: rd.round_no }))) return;
      roundSel = 1; return act(() => db.remove('tevent_rounds', { id: +b.dataset.rddel }), ['tevent_rounds']); }
    if (b.dataset.lpick != null) return pickList(e, +b.dataset.lpick);
    if (b.dataset.pm && rd) { const [sd, x] = b.dataset.pm.split('|'); pmTap(e, rd, sd, +x); return state.render(); }
    if (b.dataset.pmundo !== undefined && rd) { pmUndo(rd); return state.render(); }
    if (b.dataset.bcpimp !== undefined) return bcpImport(e);
    if (b.dataset.benchadd !== undefined && can('captain')) { setBench(e, x => x.push({ player_id: null, faction: '' })); return state.render(); }
    if (b.dataset.benchdel != null && can('captain')) { setBench(e, x => x.splice(+b.dataset.benchdel, 1)); return state.render(); }
    if (b.dataset.oplist != null) { const oc = b.closest('[data-opp]'); return oppList(e, oc.dataset.opp, +b.dataset.oplist, false); }
    if (b.dataset.mxfill !== undefined) { const add = liveRatings([...new Set([...lineup.map(l => l.faction).filter(Boolean), ...teamArmies()])], e.matrix || {});
      patchEvent({ matrix: Object.assign({}, e.matrix, add) }); toast(t('mx_filled', { n: Object.keys(add).length })); return state.render(); }
    if (b.dataset.mxreset !== undefined) { if (!await confirmBox(t('mx_reset_q'), { title: t('mx_reset'), submit: t('mx_reset') })) return; patchEvent({ matrix: liveRatings([...new Set([...lineup.map(l => l.faction).filter(Boolean), ...teamArmies()])]) }); return state.render(); }
    if (b.dataset.oppadd !== undefined) { const o = newOpp(e.size); oppOpen = o.id; patchOpps(e, [...(e.opponents || []), o]); return state.render(); }
    if (b.dataset.oppdel) { const o = (e.opponents || []).find(x => x.id === b.dataset.oppdel); if (o && await confirmBox(o.name || t('opp_unnamed'))) { patchOpps(e, e.opponents.filter(x => x.id !== o.id)); state.render(); } return; }
    if (b.dataset.oppround) return roundForOpp(e, lineup, b.dataset.oppround);
    if (b.dataset.usepair && rd) { const map = b.dataset.usepair.split(',').map(Number); const old = rd.pairings || [];
      const pairs = map.map((j, o) => { const p = old.find(x => x.o === o && +x.t === j) || {}; return { o, t: j, us: p.us ?? '', them: p.them ?? '' }; });
      patchRound(rd, { pairings: pairs }); autoGames(e, rd); return state.render(); }
    if (b.dataset.paapply !== undefined && rd) { const run = draftRun(e.size, ((rd.draft || {}).steps) || []); if (!run.done) return; const old = rd.pairings || [];
      const pairs = run.games.map(g => { const p = old.find(x => x.o === g.o && +x.t === g.t) || {}; return { o: g.o, t: g.t, us: p.us ?? '', them: p.them ?? '' }; }).sort((a, b) => a.o - b.o);
      patchRound(rd, { pairings: pairs }); autoGames(e, rd); toast(L('Pairings übernommen', 'Pairings applied')); pairMode = false; return state.render(); }
    if (b.dataset.pareset !== undefined && rd) { if (!await confirmBox(L('Den Pairing-Prozess dieser Runde neu beginnen?', 'Start the pairing process of this round over?'), { title: L('Neu starten', 'Start over'), submit: L('Neu starten', 'Start over') })) return; patchRound(rd, { draft: {} }); return state.render(); }
    if (b.dataset.mkgames !== undefined && rd) { roundGames(e, rd); return; }
    if (b.dataset.settings !== undefined) return editEvent(e);
    if (b.dataset.share !== undefined) return share(e);
    if (b.dataset.addround !== undefined) {
      const n = Math.max(0, ...rounds(e.id).map(r => r.round_no)) + 1;
      return act(async () => { await db.insert('tevent_rounds', { tevent_id: e.id, round_no: n, opp_name: '', opp: [...Array(e.size)].map(() => ({ faction: '', disposition: '', name: '' })), predictions: {}, pairings: [] }); roundSel = n; }, ['tevent_rounds'], false);
    }
    if (b.dataset.apply !== undefined && rd) {
      const pred = Object.assign({}, rd.predictions);
      lineup.forEach((l, o) => (rd.opp || []).forEach((x, j) => { const k = `${o}-${j}`; if (pred[k] == null) { const sg = predictFor(e, l, x.faction); if (sg) pred[k] = Math.round(sg.v); } }));
      patchRound(rd, { predictions: pred }); return state.render();
    }
    if (b.dataset.tolog !== undefined && rd) {
      const rows = (rd.pairings || []).filter(p => p.t != null && p.t !== '' && gp(p.us, p.them)).map(p => { const l = lineup[p.o], x = (rd.opp || [])[+p.t] || {};
        return { type: 'Team Tournament', tournament: e.title, played_on: today(), player_id: +l.player_id, army: l.faction, disposition: l.disposition || null, opp_faction: x.faction, opp_disposition: x.disposition || null,
          opp_player_id: null, opp_name: x.name || null, our_score: +p.us, opp_score: +p.them, notes: rd.opp_name ? `${t('round')} ${rd.round_no} vs ${rd.opp_name}` : `${t('round')} ${rd.round_no}` }; });
      if (rows.some(r => !r.player_id || !r.army || !r.opp_faction)) return toast(t('rounds_missing'), true);
      return act(async () => { for (const m of rows) await db.insert('matches', m); await db.update('tevent_rounds', { id: rd.id }, { logged: true }); }, ['matches', 'tevent_rounds'], t('rounds_saved', { n: rows.length }));
    }
  };
  el.onchange = ev => {
    const s = ev.target;
    if (s.dataset.allcols !== undefined) { allCols = s.checked; return state.render(); }
    if (ro) return;
    if ((s.closest('[data-slot]') || s.closest('[data-bench]')) && !can('captain')) return;
    if (s.dataset.mx) { const m = Object.assign({}, e.matrix); if (s.value === '') delete m[s.dataset.mx]; else m[s.dataset.mx] = +s.value; patchEvent({ matrix: m }); return state.render(); }
    if (s.dataset.pa && rd) { paChange(rd, s.dataset.pa, s.value, e.size); return state.render(); }
    const bn = s.closest('[data-bench]');
    if (bn && s.dataset.bf) { const i = +bn.dataset.bench; setBench(e, x => { x[i][s.dataset.bf] = s.dataset.bf === 'player_id' ? (s.value ? +s.value : null) : s.value;
      if (s.dataset.bf === 'player_id' && s.value && !x[i].faction) { const a = (playerById(s.value)?.armies || []).find(y => y.army); if (a) x[i].faction = a.army; } }); return state.render(); }
    const oc = s.closest('[data-opp]'); const orow = s.closest('[data-op]');
    if (oc && orow && s.tagName === 'SELECT') { oppOpen = oc.dataset.opp; editOpp(e, oc.dataset.opp, o => { o.players[+orow.dataset.op][s.dataset.k] = s.value; }); return state.render(); }
    if (s.dataset.opplink !== undefined && rd) { const o = (e.opponents || []).find(x => x.id === s.value);
      if (o) patchRound(rd, Object.assign({ opp_team: o.id, opp_name: o.name, opp: o.players.map(p => ({ faction: p.faction, disposition: p.disposition, name: p.name })) }, { predictions: fillPred(e, lineup, o.players, rd.predictions) }));
      else patchRound(rd, { opp_team: null });
      return state.render(); }
    const lu = s.closest('[data-slot]');
    if (lu && s.dataset.f) {
      const i = +lu.dataset.slot; const next = lineup.map(x => Object.assign({}, x));
      const was = next[i].player_id;
      next[i][s.dataset.f] = s.dataset.f === 'player_id' ? (s.value ? +s.value : null) : s.value;
      if (s.dataset.f === 'player_id' && next[i].player_id !== was) delete next[i].list; // a list belongs to its player
      if (s.dataset.f === 'player_id' && s.value) { const a = (playerById(s.value)?.armies || []).find(x => x.army); if (a && !next[i].faction) { next[i].faction = a.army; next[i].disposition = next[i].disposition || a.d1 || ''; } }
      if (s.dataset.f === 'faction') { const a = (playerById(next[i].player_id)?.armies || []).find(x => x.army === s.value); if (a && a.d1 && !next[i].disposition) next[i].disposition = a.d1; }
      const missing = liveRatings(next.map(x => x.faction).filter(Boolean), e.matrix || {});
      patchEvent(Object.keys(missing).length ? { lineup: next, matrix: Object.assign({}, e.matrix, missing) } : { lineup: next }); return state.render();
    }
    if (!rd) return;
    const os = s.closest('[data-oslot]');
    if (os && s.dataset.of && s.tagName === 'SELECT') { const opp = (rd.opp || []).map(x => Object.assign({}, x)); while (opp.length < e.size) opp.push({ faction: '', disposition: '', name: '' }); opp[+os.dataset.oslot][s.dataset.of] = s.value; patchRound(rd, { opp }); return state.render(); }
    if (s.dataset.pred) { const pred = Object.assign({}, rd.predictions); if (s.value === '') delete pred[s.dataset.pred]; else pred[s.dataset.pred] = +s.value; patchRound(rd, { predictions: pred }); return state.render(); }
    if (s.dataset.pair !== undefined) { const o = +s.dataset.pair; const pairs = (rd.pairings || []).filter(p => p.o !== o); const old = (rd.pairings || []).find(p => p.o === o) || {};
      if (s.value !== '') pairs.push({ o, t: +s.value, us: old.us ?? '', them: old.them ?? '' }); patchRound(rd, { pairings: pairs.sort((a, b) => a.o - b.o) }); autoGames(e, rd); return state.render(); }
    if (s.dataset.us !== undefined || s.dataset.them !== undefined) { scoreInput(s, rd); return; }
  };
  el.oninput = ev => {
    const s = ev.target; if (ro) return;
    if (s.dataset.evnotes !== undefined) return patchEvent({ notes: s.value });
    const oc = s.closest('[data-opp]');
    if (oc) { oppOpen = oc.dataset.opp; const orow = s.closest('[data-op]');
      if (s.dataset.oname !== undefined) { editOpp(e, oc.dataset.opp, o => { o.name = s.value; }); const sum = oc.querySelector('summary b'); if (sum) sum.textContent = s.value || t('opp_unnamed'); }
      if (s.dataset.onote !== undefined) editOpp(e, oc.dataset.opp, o => { o.note = s.value; });
      if (orow && s.tagName === 'INPUT') editOpp(e, oc.dataset.opp, o => { o.players[+orow.dataset.op][s.dataset.k] = s.value; });
      return; }
    if (!rd) return;
    if (s.dataset.rdnotes !== undefined) return patchRound(rd, { notes: s.value });
    if (s.dataset.oppname !== undefined) patchRound(rd, { opp_name: s.value });
    const os = s.closest('[data-oslot]'); if (os && s.dataset.of === 'name') { const opp = (rd.opp || []).map(x => Object.assign({}, x)); while (opp.length < e.size) opp.push({ faction: '', disposition: '', name: '' }); opp[+os.dataset.oslot].name = s.value; patchRound(rd, { opp }); }
    if (s.dataset.us !== undefined || s.dataset.them !== undefined) scoreInput(s, rd);
  };
}
const resCell = g => g ? `<b class="num">${scoreStr(g)}</b> ${resultBadge(resultOf(g))}` : '';
const deltaCls = d => d == null ? '' : d > 0 ? 'up' : d < 0 ? 'down' : '';
const deltaTxt = d => d == null ? '' : (d > 0 ? '+' : '') + fmtN(d);
function scoreInput(s, rd) {
  const o = +(s.dataset.us ?? s.dataset.them); const pairs = (rd.pairings || []).map(p => Object.assign({}, p)); const p = pairs.find(x => x.o === o); if (!p) return;
  if (s.dataset.us !== undefined) p.us = s.value === '' ? '' : +s.value; else p.them = s.value === '' ? '' : +s.value;
  patchRound(rd, { pairings: pairs });
  updateTotals(rd);
}
// Update result cells in place, so typing a score never moves the cursor away.
function updateTotals(rd) {
  const pred = rd.predictions || {}; let predTot = 0, predN = 0, us = 0, them = 0, done = 0;
  for (const p of rd.pairings || []) {
    if (p.t === '' || p.t == null) continue;
    const g = gp(p.us, p.them); const pv = pred[`${p.o}-${p.t}`]; const d = g && pv != null ? g[0] - pv : null;
    if (pv != null) { predTot += +pv; predN++; } if (g) { us += g[0]; them += g[1]; done++; }
    const rc = document.querySelector(`[data-res="${p.o}"]`); if (rc) rc.innerHTML = resCell(g);
    const dc = document.querySelector(`[data-delta="${p.o}"]`); if (dc) { dc.className = 'num ' + deltaCls(d); dc.textContent = deltaTxt(d); }
  }
  const a = document.querySelector('[data-tot="act"]'); if (a) a.textContent = done ? `${us}–${them}` : '–';
  const dt = document.querySelector('[data-tot="delta"]'); if (dt) { const d = done && predN === done ? us - predTot : null; dt.className = 'num ' + deltaCls(d); dt.textContent = deltaTxt(d); }
  const tl = document.querySelector('[data-tolog]'); if (tl) { const size = tev()?.size || 0; tl.disabled = !(done === size && size > 0); }
}

async function share(e) {
  const hasPw = await db.rpc('tevent_has_password', { p_id: e.id }).catch(() => false);
  const link = e.share_code ? `${location.origin}${location.pathname}#/live/${e.share_code}` : '';
  const r = await modal(t('te_share'), `<p class="mute">${esc(t('te_share_intro'))} ${esc(L('Armeelisten und Notizen sind im Link nicht enthalten.', 'Army lists and notes are not part of the link.'))}</p>
    ${link ? `<div class="share-link"><input readonly value="${esc(link)}" aria-label="Link"><button type="button" class="btn ghost sm" data-copy>${esc(t('copy_link'))}</button></div>
      <label>${esc(t('te_pw'))}<input name="pw" type="text" autocomplete="off" placeholder="${hasPw ? esc(t('te_pw_set')) + ' ••••' : ''}"></label>
      <div class="form-actions"><button type="button" class="btn ghost sm" data-pwsave>${esc(t('te_pw_save'))}</button>${hasPw ? `<button type="button" class="btn ghost sm" data-pwclear>${esc(t('te_pw_clear'))}</button>` : ''}<button type="button" class="btn ghost sm" data-kill>${esc(t('te_kill_link'))}</button></div>`
      : `<button type="button" class="btn primary" data-make>${esc(t('te_make_link'))}</button>`}`, { submit: t('close'), single: true, onOpen: f => {
    f.addEventListener('click', async ev => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.copy !== undefined) { try { await navigator.clipboard.writeText(link); toast(t('copied')); } catch (_) { $('.share-link input', f).select(); } }
      if (b.dataset.make !== undefined) { const code = [...crypto.getRandomValues(new Uint8Array(9))].map(x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('') + 'm'; $('#modal').classList.remove('on'); $('#modal').innerHTML = '';
        await act(() => db.update('tevents', { id: e.id }, { share_code: code }), ['tevents'], false); share(tev()); }
      if (b.dataset.kill !== undefined) { $('#modal').classList.remove('on'); $('#modal').innerHTML = ''; await act(() => db.update('tevents', { id: e.id }, { share_code: null }), ['tevents']); }
      if (b.dataset.pwsave !== undefined) { const v = f.pw.value; if (!v) return; await act(() => db.rpc('set_tevent_password', { p_id: e.id, p_password: v }), null); f.pw.value = ''; f.pw.placeholder = t('te_pw_set') + ' ••••'; }
      if (b.dataset.pwclear !== undefined) { await act(() => db.rpc('set_tevent_password', { p_id: e.id, p_password: '' }), null); b.remove(); f.pw.placeholder = ''; }
    });
  } });
  return r;
}

// ---------------------------------------------------------------- view-only page for a share link (#/live/<code>)
let liveTimer = null;
export async function live(el, code) {
  clearInterval(liveTimer);
  const pwKey = 'monolith.livepw.' + code;
  let pw = null; try { pw = sessionStorage.getItem(pwKey); } catch (_) {}
  let data;
  try { data = await db.rpc('public_tevent', { p_code: code, p_password: pw }); } catch (err) { el.innerHTML = `<div class="notice bad">${esc(err.message)}</div>`; return; }
  if (!location.hash.startsWith('#/live/')) return;
  if (data.error === 'not_found') { el.innerHTML = pageHead(t('live_title'), '') + `<div class="notice">${esc(t('live_nf'))}</div>`; return; }
  if (data.error === 'password') {
    el.innerHTML = `<div class="auth"><form class="card form" id="lpw"><h1>${esc(t('live_title'))}</h1><p class="mute">${esc(t('live_pw'))}</p><label>${esc(t('password'))}<input name="pw" type="password" required autocomplete="off"></label>${pw ? `<p class="rule-err">${esc(t('error'))}</p>` : ''}<button class="btn primary block">${esc(t('open_app'))}</button></form></div>`;
    $('#lpw').addEventListener('submit', ev => { ev.preventDefault(); try { sessionStorage.setItem(pwKey, ev.target.pw.value); } catch (_) {} live(el, code); });
    return;
  }
  const size = data.size; let tu = 0, tt = 0;
  const rhtml = (data.rounds || []).map(r => {
    const pairs = r.pairings || []; let us = 0, them = 0, n = 0;
    const lines = pairs.filter(p => p.t !== '' && p.t != null).map(p => { const l = (data.lineup || [])[p.o] || {}, x = (r.opp || [])[+p.t] || {}; const g = gp(p.us, p.them); if (g) { us += g[0]; them += g[1]; n++; }
      const pm = primaryOf(l.disposition, x.disposition);
      return `<li><span><b>${esc(l.player || '')}</b> <span class="mute">${esc(l.faction || '')}</span> ${esc(t('te_vs'))} <span class="mute">${esc(x.faction || '')}${x.name ? ' (' + esc(x.name) + ')' : ''}</span>${pm ? `<br><small class="mute">Primary: ${esc(pm)}</small>` : ''}</span><span>${g ? `<b class="num">${scoreStr(g)}</b> ${resultBadge(resultOf(g))}` : ''}</span></li>`; }).join('');
    if (n) { tu += us; tt += them; }
    return `<section class="card"><div class="block-head"><h2>${esc(t('round'))} ${r.round_no}${r.opp_name ? ' · ' + esc(r.opp_name) : ''}</h2>${n ? `<b class="num live-score ${us > them ? 'win' : us < them ? 'loss' : ''}">${us}–${them}</b>` : ''}</div>${lines ? `<ul class="list live-pairs">${lines}</ul>` : `<p class="mute">${esc(t('unpaired'))}</p>`}</section>`;
  }).reverse().join('');
  el.innerHTML = pageHead(data.title, `${t('te_size_n', { n: size })} · ${t('live_refresh')}`, `<span class="live-dot">● ${esc(t('te_live'))}</span>`) +
    (tu || tt ? `<section class="card te-sum"><div class="tiles"><div class="tile main"><div class="tile-l">${esc(t('te_sum_gp'))}</div><div class="tile-big num">${tu}:${tt}</div></div></div></section>` : '') + rhtml +
    `<section class="card"><h2>${esc(t('te_lineup'))}</h2><ol class="live-lu">${(data.lineup || []).map(l => `<li><b>${esc(l.player || '–')}</b> <span class="mute">${esc(l.faction || '')}${l.disposition ? ' · ' + esc(l.disposition) : ''}</span></li>`).join('')}</ol></section>`;
  liveTimer = setInterval(() => { if (location.hash === '#/live/' + code) live(el, code); else clearInterval(liveTimer); }, 30000);
}
