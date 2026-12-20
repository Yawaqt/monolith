// Mission tracker (admins, in test): score tracker + chess clock with the 11th edition mission deck –
// Primary Mission from both Force Dispositions, Tactical Secondary cards drawn at random per round (or Fixed),
// and every scoring condition as a button, so VP and the caps (15 per round, 45 each) are counted automatically.
import { db, DEMO } from './db.js?v=202612200149';
import { t, getLang } from './i18n.js?v=202612200149';
import { state, esc, opts, toast, modal, can, myPlayer, players, pname, fmtDate, loadData } from './core.js?v=202612200149';
import { FACTIONS, DISPOSITIONS as TEAM_DISP } from './data.js?v=202612200149';
import { swipe } from './ui.js?v=202612200149';
import { loadList, parts as lvParts, myLists } from './lb-view.js?v=202612200149';
import qrcode from './qr.js?v=202612200149';
import { layouts, LAYOUT_SRC, DISPOSITIONS, MATRIX, PRIMARY, SECONDARIES, secById, allowed, P_ROUND, P_MAX, S_ROUND, S_MAX, FIXED_MAX } from './missions-data.js?v=202612200149';

const L = (de, en) => getLang() === 'de' ? de : en;
const lab = o => o[1]; // mission and card texts always in English, like the printed cards
const KEY = 'monolith.missions.v1';
const KEY_G = 'monolith.missions.guest';
const store = v => { const k = SH && SH.guest ? KEY_G : KEY; try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } };
const side = name => ({ name, army: '', disp: '', mode: 'tactical', fixed: [], cp: 0, painted: false, used: 0, prim: [], sec: [], deck: SECONDARIES.map(s => s.id), active: [], done: [], swapUsed: false });
const fresh = (min = 90) => ({ round: 1, minutes: min, a: side(L('Ich', 'Me')), b: side(L('Gegner', 'Opponent')), active: null, since: null, big: false });
let M = null, tick = null, wake = null;
let SH = null, pollT = null, pushT = null, curEl = null, TX; // SH: shared game { token, side, guest, version, base, online, names }
const save = () => { store(M); if (SH) { clearTimeout(pushT); pushT = setTimeout(push, 250); } };

// ---------- shared game: both players see the same state (polling + optimistic writes with a 3-way merge)
const LOCAL = ['view', 'big', 'setup', 'share', 'logSeen', 'meta', 'gid'];
const shared = m => { const o = {}; for (const k of Object.keys(m)) if (!LOCAL.includes(k)) o[k] = m[k]; return o; };
const J = v => JSON.stringify(v);
function merge3(base, mine, theirs) {
  const pick = (b, m, t) => J(m) !== J(b) ? m : t; const out = {};
  for (const k of new Set([...Object.keys(mine || {}), ...Object.keys(theirs || {})])) {
    if (k === 'conf' || k === 'req') { const b0 = (base || {})[k] || {}, m0 = mine[k] || {}, t0 = theirs[k] || {}; const o = {};
      for (const r of new Set([...Object.keys(m0), ...Object.keys(t0), ...Object.keys(b0)])) {
        let v;
        if (k === 'conf' && (m0[r] || t0[r])) { v = {}; for (const sd of ['a', 'b']) { const x = pick((b0[r] || {})[sd], (m0[r] || {})[sd], (t0[r] || {})[sd]); if (x) v[sd] = x; } }
        else v = pick(b0[r], m0[r], t0[r]);
        if (v && (k !== 'conf' || Object.keys(v).length)) o[r] = v;
      }
      out[k] = o; continue; }
    if (k === 'log') { const m = new Map(); for (const e of [...(theirs.log || []), ...(mine.log || [])]) m.set(e.id, e); out.log = [...m.values()].sort((x, y) => x.t - y.t).slice(-400); continue; }
    if ((k === 'a' || k === 'b') && mine[k] && theirs[k]) { const o = {}; const bk = (base || {})[k] || {}; for (const kk of new Set([...Object.keys(mine[k]), ...Object.keys(theirs[k])])) o[kk] = pick(bk[kk], mine[k][kk], theirs[k][kk]); out[k] = o; }
    else out[k] = pick((base || {})[k], mine[k], theirs[k]);
  }
  return out;
}
const withLocal = st => { const o = { ...st }; for (const k of LOCAL) if (M && M[k] !== undefined) o[k] = M[k]; return o; };
async function push(tries = 0) {
  if (!SH || SH.ended) return; const st = shared(M); const js = J(st); if (js === SH.base) return;
  try {
    const r = await db.rpc('mg_push', { p_token: SH.token, p_state: st, p_base: SH.version });
    if (r.ok) { SH.version = r.version; SH.base = js; return; }
    if (r.missing || r.ended) { SH.ended = true; return rerender(); }
    const merged = merge3(JSON.parse(SH.base || '{}'), st, r.state); SH.version = r.version; SH.base = J(r.state);
    M = withLocal(merged); store(M); if (tries < 3) await push(tries + 1); rerender();
  } catch (e) { SH.err = true; }
}
async function poll() {
  if (!SH) return;
  try {
    const r = await db.rpc('mg_pull', { p_token: SH.token, p_since: SH.version, p_side: SH.side });
    SH.err = false;
    if (r.missing) { SH.ended = true; return rerender(); }
    const was = J([SH.online, SH.ended, SH.names]);
    SH.online = { a: !!r.online_a, b: !!r.online_b }; SH.names = { a: r.owner_name, b: r.guest_name }; SH.ended = !!r.ended;
    if (r.state) { const mine = shared(M); const dirty = SH.base != null && J(mine) !== SH.base;
      M = withLocal(dirty ? merge3(JSON.parse(SH.base || '{}'), mine, r.state) : r.state); SH.version = r.version; SH.base = J(r.state); store(M);
      if (dirty) push(); return rerender(); }
    const wasErr = SH.err0; SH.err0 = false;
    // offline changes that never reached the server: send them now (the 3-way merge in push handles the opponent's changes)
    if (SH.base != null && J(shared(M)) !== SH.base) push();
    if (was !== J([SH.online, SH.ended, SH.names]) || wasErr) rerender(true);
  } catch (e) { if (SH) { const before = SH.err0; SH.err = true; SH.err0 = true; if (!before) rerender(true); } }
}
addEventListener('online', () => { if (SH) poll(); });
function stopPollIfGone() { if (SH && SH.guest && !location.hash.startsWith('#/game/')) stopShare(); else if (SH && !SH.guest && location.hash !== '#/missions' && !location.hash.startsWith('#/game/')) { clearInterval(pollT); pollT = null; } }
// the owner's game lives on the account: open the current one (or create it) so PC and phone show the same game
let resuming = false;
async function resume() {
  if (resuming || SH) return; resuming = true;
  try {
    const list = await loadGames(); const open = list.filter(g => !g.done);
    const pick = open.find(g => g.token === M.share) || open[0];
    if (pick) await openGame(pick.token, pick, true);
    else if (NO_AUTO) { LIST = true; rerender(); }
    else { const st = { ...fresh(M.minutes || 90), started: false }; if (M.a && M.a.name) st.a.name = M.a.name; // no open game: start a casual one right away
      const nt = await db.rpc('mg_create', { p_state: st, p_guest: null, p_meta: { kind: 'Casual' } }); await loadGames(); await openGame(nt, null, true); }
  } catch (e) { /* offline: keep playing on this device only */ } finally { resuming = false; NO_AUTO = false; }
}
// ---------- several games per account: list, open, create, finish
let LIST = false, GAMES = null, SHOW_DONE = false, PENDING_NEW = false, NO_AUTO = false;
// floating "Neues Spiel" button: open the tracker and the new-game dialog
export function startNew() { if (location.hash === '#/missions' && curEl && document.body.contains(curEl)) return newGameDialog(); PENDING_NEW = true; NO_AUTO = true; location.hash = '#/missions'; }
const KINDS = [['Training', 'Training', 'Training'], ['Casual', 'Casual', 'Casual'], ['Tournament', 'Turnier', 'Tournament'], ['Team Tournament', 'Teamturnier', 'Team tournament']];
const kindName = k => { const x = KINDS.find(y => y[0] === k); return x ? L(x[1], x[2]) : (k || 'Casual'); };
const metaLine = m => { if (!m || !m.kind) return ''; const r = m.round ? ` · ${L('Runde', 'Round')} ${m.round}${m.rounds ? '/' + m.rounds : ''}` : '';
  return m.kind === 'Training' && m.title ? `${kindName(m.kind)} · ${m.title}` : m.kind === 'Tournament' ? `${kindName(m.kind)} · ${m.title || ''}${r}` : m.kind === 'Team Tournament' ? `${kindName(m.kind)} · ${m.title || ''}${r}${m.opp_team ? ` · vs ${m.opp_team}` : ''}` : kindName(m.kind); };
async function loadGames() { GAMES = await db.rpc('mg_list') || []; return GAMES; }
async function openGame(token, row, quiet) {
  if (!row) row = (GAMES || []).find(g => g.token === token) || (await loadGames()).find(g => g.token === token);
  const r = await db.rpc('mg_pull', { p_token: token, p_since: 0, p_side: 'a' }); if (r.missing) { toast(L('Spiel nicht gefunden.', 'Game not found.'), true); return; }
  stopShare(); const loc = store() || {};
  M = { ...fresh(), ...r.state, view: loc.view || 'a', share: token, meta: (row && row.meta) || {}, gid: row && row.id };
  SH = { token, side: 'a', guest: false, version: r.version, base: J(r.state) }; TX = undefined; LIST = false; store(M); startPoll();
  if (!quiet) { missions(curEl); scrollTo(0, 0); } else rerender();
}
const dispId = name => { const n = String(name || '').toLowerCase(); const d = DISPOSITIONS.find(x => x[1].toLowerCase() === n || x[0] === n); return d ? d[0] : ''; };
async function newGameDialog() {
  const team = can('team') && !!myPlayer();
  let tours = [], tevs = [], trs = [], evs = []; try { tours = await db.list('tournaments', ['created_at', 'desc']); } catch (_) {}
  if (can('team')) { try { evs = await db.list('events', ['starts_on', 'desc']); } catch (_) {} }
  const ago = d => { const x = new Date(); x.setDate(x.getDate() - d); return x.toISOString().slice(0, 10); };
  const recent = e => (e.ends_on || e.starts_on) >= ago(60) && e.starts_on <= ago(-30); // last two months up to a month ahead
  const calT = evs.filter(e => e.kind === 'Singles' && recent(e) && !tours.some(x => +x.event_id === +e.id)).sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  const calTr = evs.filter(e => /^Training/.test(e.kind || '') && recent(e)).sort((a, b) => b.starts_on.localeCompare(a.starts_on));
  const evLabel = e => `${e.title || e.kind} · ${fmtDate(e.starts_on)}`;
  if (team) { try { [tevs, trs] = await Promise.all([db.list('tevents', ['created_at', 'desc']), db.list('tevent_rounds')]); } catch (_) {} }
  const games = GAMES || await loadGames();
  const nextRoundNo = tid => games.filter(g => g.meta && +g.meta.tour_id === +tid).length + 1;
  const v = await modal(L('Neues Spiel', 'New game'), `<div class="seg ms2-kind" role="group">${KINDS.filter(k => team || k[0] !== 'Team Tournament').map(([k], i) => `<button type="button" data-k="${k}" aria-pressed="${i === 1}">${esc(kindName(k))}</button>`).join('')}</div><input type="hidden" name="kind" value="Casual">
    <div data-box="Tournament" hidden><label>${esc(L('Turnier', 'Tournament'))}<select name="tour">${tours.length ? `<optgroup label="${esc(L('Meine Turniere', 'My tournaments'))}">${tours.map(x => `<option value="${x.id}">${esc(x.name)} (${x.rounds} ${esc(L('Runden', 'rounds'))})</option>`).join('')}</optgroup>` : ''}${calT.length ? `<optgroup label="${esc(L('Aus dem Kalender', 'From the calendar'))}">${calT.map(e => `<option value="ev:${e.id}">${esc(evLabel(e))}</option>`).join('')}</optgroup>` : ''}<option value="new">✎ ${esc(L('Selbst eingeben …', 'Enter yourself …'))}</option></select></label>
      <div class="ms2-nt"><label class="ms2-nt-n">${esc(L('Name', 'Name'))}<input name="tname" maxlength="80" placeholder="${esc(L('z. B. Vienna GT', 'e.g. Vienna GT'))}"></label><label>${esc(L('Runden', 'Rounds'))}<input name="trounds" type="number" min="1" max="12" value="5"></label></div>
      <label>${esc(L('Dieses Spiel ist Runde', 'This game is round'))}<input name="tround" type="number" min="1" max="12" value="1"></label></div>
    <div data-box="Training" hidden><label>${esc(L('Training', 'Training'))}<select name="trsel"><option value="">–</option>${calTr.map(e => `<option value="${e.id}">${esc(evLabel(e))}</option>`).join('')}<option value="own">✎ ${esc(L('Selbst eingeben …', 'Enter yourself …'))}</option></select></label>
      <label class="ms2-tr-own" hidden>${esc(L('Bezeichnung', 'Label'))}<input name="trname" maxlength="80" placeholder="${esc(L('z. B. Trainingsabend im Club', 'e.g. club training night'))}"></label></div>
    ${team ? `<div data-box="Team Tournament" hidden>${tevs.length ? `<label>${esc(L('Teamturnier', 'Team tournament'))}<select name="tev">${tevs.map(x => `<option value="${x.id}">${esc(x.title)}</option>`).join('')}</select></label><label>${esc(L('Runde', 'Round'))}<select name="tevr"></select></label>
      <p class="mute small">${esc(L('Armeen, Dispositionen und Gegner kommen aus deiner Paarung in dieser Runde. Nur intern im Team sichtbar.', 'Armies, dispositions and opponent come from your pairing in this round. Visible inside the team only.'))}</p>` : `<p class="mute">${esc(L('Noch kein Teamturnier angelegt (Team → Teamturniere).', 'No team tournament yet (Team → Team tournaments).'))}</p>`}</div>` : ''}`,
    { submit: L('Spiel anlegen', 'Create game'), onOpen: f => {
      const show = k => { f.kind.value = k; f.querySelectorAll('[data-k]').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k)); f.querySelectorAll('[data-box]').forEach(b => { b.hidden = b.dataset.box !== k; }); };
      f.querySelectorAll('[data-k]').forEach(b => b.onclick = () => show(b.dataset.k));
      const ts = f.tour; const nt = f.querySelector('.ms2-nt'), ntn = f.querySelector('.ms2-nt-n');
      const syncT = () => { const v0 = ts.value; nt.hidden = !(v0 === 'new' || v0.startsWith('ev:')); ntn.hidden = v0 !== 'new'; f.tround.value = /^\d+$/.test(v0) ? nextRoundNo(v0) : 1; };
      if (ts) { ts.onchange = syncT; ts.value = tours.length ? String(tours[0].id) : calT.length ? 'ev:' + calT[0].id : 'new'; syncT(); }
      const tr = f.trsel; if (tr) { const own = f.querySelector('.ms2-tr-own'); tr.onchange = () => { own.hidden = tr.value !== 'own'; }; if (calTr.length) tr.value = String(calTr[0].id); }
      const tv = f.tev; const fillR = () => { const rs = trs.filter(r => +r.tevent_id === +tv.value).sort((a, b) => a.round_no - b.round_no); f.tevr.innerHTML = rs.map(r => `<option value="${r.id}">${esc(L('Runde', 'Round'))} ${r.round_no}${r.opp_name ? ' · vs ' + esc(r.opp_name) : ''}</option>`).join('') || `<option value="">–</option>`; if (rs.length) f.tevr.value = String(rs[rs.length - 1].id); }; if (tv) { tv.onchange = fillR; fillR(); }
    } });
  if (!v) return;
  const st = fresh(M ? M.minutes : 90); st.started = false; st.a.name = (M && M.a && M.a.name) || st.a.name; let meta = { kind: v.kind };
  try {
    if (v.kind === 'Tournament') {
      let tid = v.tour, tname, rounds;
      if (tid === 'new') { tname = (v.tname || '').trim(); if (!tname) { toast(L('Bitte einen Turniernamen eingeben.', 'Please enter a tournament name.'), true); return; } rounds = Math.max(1, Math.min(12, +v.trounds || 5)); const row = await db.insert('tournaments', { name: tname, rounds }); tid = row.id; }
      else if (tid.startsWith('ev:')) { const ev = evs.find(e => +e.id === +tid.slice(3)); tname = (ev && ev.title) || L('Turnier', 'Tournament'); rounds = Math.max(1, Math.min(12, +v.trounds || 5)); const row = await db.insert('tournaments', { name: tname, rounds, event_id: ev ? ev.id : null }); tid = row.id; }
      else { const tr = tours.find(x => +x.id === +tid); tname = tr.name; rounds = tr.rounds; }
      meta = { kind: 'Tournament', tour_id: +tid, title: tname, rounds, round: Math.max(1, +v.tround || 1) };
    }
    if (v.kind === 'Training') {
      if (v.trsel === 'own') { const n = (v.trname || '').trim(); if (n) meta = { kind: 'Training', title: n }; }
      else if (v.trsel) { const ev = evs.find(e => +e.id === +v.trsel); if (ev) meta = { kind: 'Training', title: ev.title || L('Training', 'Training'), event_id: ev.id, date: ev.starts_on }; }
    }
    if (v.kind === 'Team Tournament') {
      const ev = tevs.find(x => +x.id === +v.tev), rd = trs.find(x => +x.id === +v.tevr); if (!ev || !rd) { toast(L('Bitte Teamturnier und Runde wählen.', 'Please choose a team tournament and round.'), true); return; }
      meta = { kind: 'Team Tournament', tevent_id: ev.id, tround_id: rd.id, title: ev.title, round: rd.round_no, opp_team: rd.opp_name || rd.opp_team || '' };
      const li = (ev.lineup || []).findIndex(l => +l.player_id === +myPlayer());
      if (li >= 0) { const l = ev.lineup[li]; st.a.army = l.faction || ''; st.a.disp = dispId(l.disposition); meta.slot = li;
        const pr = (rd.pairings || []).find(p => p.o === li); const x = pr && pr.t !== '' && pr.t != null ? (rd.opp || [])[+pr.t] : null;
        if (x) { st.b.army = x.faction || ''; st.b.disp = dispId(x.disposition); if (x.name) st.b.name = x.name; } }
    }
    const token = await db.rpc('mg_create', { p_state: st, p_guest: null, p_meta: meta });
    await loadGames(); await openGame(token);
  } catch (e) { toast(e.message, true); }
}
function listView() {
  if (GAMES === null) { loadGames().then(() => rerender()).catch(() => { GAMES = []; rerender(); }); return `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`; }
  const sum = g => { const st = g.state || {}; const a = st.a || {}, b = st.b || {}; const tot = x => { try { return total({ prim: [], sec: [], ...x }); } catch (_) { return 0; } };
    return `<div class="ms2-glw">${!g.done ? `<button type="button" class="ms2-gl-del" data-gdel="${esc(g.token)}" aria-label="${esc(L('Spiel löschen', 'Delete game'))}">🗑</button>` : ''}<button type="button" class="ms2-gl${g.token === (M && M.share) && !g.done ? ' cur' : ''}" data-game="${esc(g.token)}"><span class="ms2-gl-k">${esc(metaLine(g.meta) || kindName('Casual'))}</span>
      <b>${esc(a.name || '–')} <span class="mute">${esc(a.army || '')}</span> <span class="num">${tot(a)} : ${tot(b)}</span> ${esc(b.name || '–')} <span class="mute">${esc(b.army || '')}</span></b>
      <small>${esc(g.done ? L(`abgeschlossen ${fmtDate(String(g.done_at).slice(0, 10))}`, `finished ${fmtDate(String(g.done_at).slice(0, 10))}`) : L(`Runde ${st.round || 1} · zuletzt ${fmtDate(String(g.updated_at).slice(0, 10))}`, `round ${st.round || 1} · last ${fmtDate(String(g.updated_at).slice(0, 10))}`))}${g.history_id ? ' · ' + esc(L('in der Match History', 'in match history')) : ''}</small></button></div>`; };
  const open = GAMES.filter(g => !g.done), done = GAMES.filter(g => g.done);
  return `<div class="ms2 ms2-glv">${can('team') ? `<a class="ms2-live" href="#/watch"><span class="wt-dot"></span>${esc(L('Live im Team – laufende Spiele und Teamturnier-Stand ansehen', 'Live in the team – watch running games and team tournament scores'))}</a>` : ''}<header class="ms2-sv-h"><div><span class="ms2-kick">${esc(t('app_missions'))}</span><h2>${esc(L('Meine Spiele', 'My games'))}</h2></div><button type="button" class="btn primary" data-newgame>+ ${esc(L('Neues Spiel', 'New game'))}</button></header>
    <section class="ms2-card ms2-gls"><span class="ms2-l">${esc(L('Offen', 'Open'))} · ${open.length}</span>${open.map(sum).join('') || `<p class="mute">${esc(L('Kein offenes Spiel.', 'No open game.'))}</p>`}</section>
    <section class="ms2-card ms2-gls"><button type="button" class="ms2-l ms2-gl-t" data-showdone>${esc(L('Abgeschlossen', 'Finished'))} · ${done.length} ${SHOW_DONE ? '▾' : '▸'}</button>${SHOW_DONE ? done.map(sum).join('') || `<p class="mute">–</p>` : ''}</section></div>`;
}
// ---------- finish: match history for everyone, the team match log for team members (team tournaments: result into the pairing)
async function finishGame() {
  const a = M.a, b = M.b, meta = M.meta || {}; const kind = meta.kind || 'Casual';
  const team = can('team') && !!myPlayer(); const toLog = team && (kind === 'Training' || kind === 'Tournament');
  const toPair = team && kind === 'Team Tournament' && meta.tround_id != null && meta.slot != null;
  const mates = team ? players().filter(p => +p.id !== +myPlayer()) : [];
  const v = await modal(L('Spiel abschließen', 'Finish game'), `<p><b>${esc(a.army || a.name)}</b> ${total(a)} : ${total(b)} <b>${esc(b.army || b.name)}</b></p><p class="mute small">${esc(metaLine(meta) || kindName(kind))}</p>
    <label class="lb-chk"><input type="checkbox" name="hist" checked><span>${esc(L('In meine Match History (mit allen Details und Log)', 'Into my match history (with all details and the log)'))}</span></label>
    ${toLog ? `<label class="lb-chk"><input type="checkbox" name="log" checked><span>${esc(L('Auch in den Match-Log des Teams', 'Also into the team match log'))}</span></label>
      <label>${esc(L('Gegner aus dem Team (optional)', 'Opponent from the team (optional)'))}<select name="opp_pid"><option value="">–</option>${mates.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>` : ''}
    ${kind === 'Tournament' && meta.round && meta.rounds && meta.round < meta.rounds ? `<label class="lb-chk"><input type="checkbox" name="next" checked><span>${esc(L(`Danach gleich Runde ${meta.round + 1} von ${meta.rounds} starten (deine Armee bleibt eingetragen)`, `Then start round ${meta.round + 1} of ${meta.rounds} right away (your army stays filled in)`))}</span></label>` : ''}
    ${toPair ? `<label class="lb-chk"><input type="checkbox" name="pair" checked><span>${esc(L('Ergebnis in die Paarung des Teamturniers eintragen', 'Enter the result into the team tournament pairing'))}</span></label>` : ''}
    ${!team && kind !== 'Casual' ? `<p class="mute small">${esc(L('Nur Teammitglieder schreiben auch in den Match-Log des Teams.', 'Only team members also write to the team match log.'))}</p>` : ''}`, { submit: L('Abschließen', 'Finish') });
  if (!v) return;
  if ((v.hist || v.log) && (!a.army || !b.army)) { toast(L('Bitte beide Armeen eintragen (Setup).', 'Please enter both armies (setup).'), true); return; }
  const d = new Date(); const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const open = confOn() ? [1, 2, 3, 4, 5].filter(r => r <= (M.maxRound || M.round) && (!locked(r) || (M.req || {})[r])) : [];
  const roundTxt = meta.round ? `${L('Runde', 'Round')} ${meta.round}` : '';
  const notes = [kind === 'Training' && meta.title ? meta.title : '', b.name && b.name !== L('Gegner', 'Opponent') ? `vs ${b.name}` : '', roundTxt, meta.opp_team ? `vs ${meta.opp_team}` : '', primaryOf('a') || '', open.length ? L(`nicht vollständig bestätigt (Runde ${open.join(', ')})`, `not fully confirmed (round ${open.join(', ')})`) : ''].filter(Boolean).join(' · ') || null;
  let hid = null;
  try {
    if (v.hist && state.session) {
      const row = await db.insert('personal_games', { played_on: today, army: a.army, opp_army: b.army, my_score: total(a), opp_score: total(b), kind, event: meta.title || null, opp_name: b.name && b.name !== L('Gegner', 'Opponent') ? b.name : null, notes, mission_game_id: M.gid || null, meta: { ...meta, ...(v.log && toLog ? { in_team_log: true } : {}), ...(a.lst && a.lst.id ? { list: { id: a.lst.id, name: a.lst.name } } : {}) }, ...(DEMO ? { user_id: 'demo-user' } : {}) });
      hid = row && row.id;
    }
    if (v.log && toLog) {
      const dn = id => { const x = DISPOSITIONS.find(y => y[0] === id); if (!x) return null; return TEAM_DISP.find(n => n.toLowerCase() === x[1].toLowerCase()) || x[1]; };
      await db.insert('matches', { type: kind === 'Tournament' ? 'Tournament' : 'Practice', tournament: kind === 'Tournament' ? meta.title || null : null, played_on: today, player_id: +myPlayer(), army: a.army, disposition: dn(a.disp), opp_faction: b.army, opp_disposition: dn(b.disp),
        opp_player_id: v.opp_pid ? +v.opp_pid : null, opp_name: v.opp_pid ? null : (b.name && b.name !== L('Gegner', 'Opponent') ? b.name : null), our_score: total(a), opp_score: total(b), notes, mission_game_id: M.gid || null });
      loadData(['matches']).catch(() => {});
    }
    if (v.pair && toPair) {
      const rd = (await db.list('tevent_rounds')).find(x => +x.id === +meta.tround_id);
      if (rd) { const pairs = (rd.pairings || []).map(p => p.o === meta.slot ? { ...p, us: total(a), them: total(b) } : p); await db.update('tevent_rounds', { id: rd.id }, { pairings: pairs, updated_at: new Date().toISOString() }); }
    }
    await db.rpc('mg_finish', { p_token: SH.token, p_done: true, p_history: hid });
    addLog('round', L(`Spiel abgeschlossen – Endstand ${nm('a')} ${total(a)} : ${total(b)} ${nm('b')}`, `Game finished – final score ${nm('a')} ${total(a)} : ${total(b)} ${nm('b')}`)); save(); await push();
    toast(L('Spiel abgeschlossen', 'Game finished') + (hid ? ' · ' + L('in der Match History', 'in match history') : ''));
    if (v.next && kind === 'Tournament') return nextRound(meta);
    stopShare(); delete M.share; store(M); GAMES = null; LIST = true; missions(curEl); scrollTo(0, 0);
  } catch (e) { toast(t('error') + ': ' + e.message, true); }
}
// next game of the same tournament: keep my side (name, army, disposition, painted, secondary mode) and the clock time
async function nextRound(meta) {
  const me = M.a; const st = { ...fresh(M.minutes || 90), started: false };
  Object.assign(st.a, { name: me.name, army: me.army, disp: me.disp, painted: me.painted, mode: me.mode, manual: me.manual });
  const nm2 = { kind: 'Tournament', tour_id: meta.tour_id, title: meta.title, rounds: meta.rounds, round: Math.min(meta.rounds || 12, (meta.round || 0) + 1) };
  try { const tk = await db.rpc('mg_create', { p_state: st, p_guest: null, p_meta: nm2 }); await loadGames(); await openGame(tk);
    toast(L(`Runde ${nm2.round} von ${nm2.rounds} angelegt`, `Round ${nm2.round} of ${nm2.rounds} created`)); }
  catch (e) { toast(e.message, true); stopShare(); GAMES = null; LIST = true; missions(curEl); }
}
// ---------- read-only view of a game (finished games, match history details)
export function gameDetailHtml(state, meta) {
  const keep = M; M = { ...fresh(), ...state };
  try {
    const nmx = k => esc(M[k].name || (k === 'a' ? L('Spieler 1', 'Player 1') : L('Spieler 2', 'Player 2')));
    const dn = id => (DISPOSITIONS.find(d => d[0] === id) || [, '–'])[1];
    const rows = k => [1, 2, 3, 4, 5].map(r => `<td class="num">${Math.min(P_ROUND, primRound(M[k], r))}<span class="mute">+</span>${Math.min(S_ROUND, secRound(M[k], r))}</td>`).join('') + `<td class="num">${sum(M[k].prim.filter(e => e.end))}</td><td class="num">${M[k].painted ? 10 : 0}</td>`;
    const capped = k => { const pr = [1, 2, 3, 4, 5].reduce((a, r) => a + Math.min(P_ROUND, primRound(M[k], r)), 0) + sum(M[k].prim.filter(e => e.end)), se = [1, 2, 3, 4, 5].reduce((a, r) => a + Math.min(S_ROUND, secRound(M[k], r)), 0);
      return [pr > P_MAX ? L(`Primär ${pr} → max. ${P_MAX}`, `primary ${pr} → max ${P_MAX}`) : '', se > S_MAX ? L(`Sekundär ${se} → max. ${S_MAX}`, `secondary ${se} → max ${S_MAX}`) : ''].filter(Boolean).map(x => `${nmx(k)}: ${x}`); };
    const caps = [...capped('a'), ...capped('b')];
    const secs = k => M[k].sec.slice().sort((x, y) => x.r - y.r).map(e => `<li><span class="mute">R${e.r}</span> ${esc((secById(e.card) || {}).name || e.card)} <b>+${e.vp}</b></li>`).join('');
    const prims = k => M[k].prim.slice().sort((x, y) => x.r - y.r).map(e => { const o = (PRIMARY[primaryOf(k)] || [])[e.i]; return `<li><span class="mute">R${e.r}</span> ${esc(o ? lab(o) : '?')} <b>+${e.vp}</b></li>`; }).join('');
    const log = (M.log || []).slice().reverse().map(e => `<li class="mlog-${e.k}${e.late ? ' late' : ''}"><span class="mlog-tm num">${new Date(e.t).toLocaleTimeString(getLang() === 'de' ? 'de-AT' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}</span><span class="mlog-r">R${e.r}</span><span class="mlog-m">${esc(e.m)}${e.late ? ` <em>${esc(L('nachträglich', 'later change'))}</em>` : ''}</span></li>`).join('');
    const side = k => `<div class="gd-side"><b>${nmx(k)}</b><span>${esc(M[k].army || '–')}</span><small>${esc(dn(M[k].disp))} · Primary: ${esc(primaryOf(k) || '–')}${M[k].painted ? ' · ' + esc(L('bemalt +10', 'painted +10')) : ''} · CP ${M[k].cp}</small>
      ${M[k].prim.length ? `<ul class="gd-l">${prims(k)}</ul>` : ''}${M[k].sec.length ? `<ul class="gd-l">${secs(k)}</ul>` : ''}</div>`;
    return `<div class="gd">${meta && meta.kind ? `<p class="gd-meta">${esc(metaLine(meta))}</p>` : ''}
      <div class="gd-score"><span>${nmx('a')}</span><b class="num">${total(M.a)} : ${total(M.b)}</b><span>${nmx('b')}</span></div>
      <div class="scroll"><table class="compact-stat gd-t"><thead><tr><th></th>${[1, 2, 3, 4, 5].map(n => `<th>R${n}</th>`).join('')}<th title="${esc(L('End of game scoring', 'End of game scoring'))}">${esc(L('Ende', 'End'))}</th><th>${esc(L('Bemalt', 'Painted'))}</th><th>Σ</th></tr></thead><tbody>
        <tr><td><b>${nmx('a')}</b></td>${rows('a')}<td class="num"><b>${total(M.a)}</b></td></tr><tr><td><b>${nmx('b')}</b></td>${rows('b')}<td class="num"><b>${total(M.b)}</b></td></tr></tbody></table></div>${caps.length ? `<p class="mute small">${esc(caps.join(' · '))}</p>` : ''}
      <div class="gd-sides">${side('a')}${side('b')}</div>
      ${M.layout ? `<p class="small">${esc(L('Terrain', 'Terrain'))}: Layout ${M.layout}</p>` : ''}
      <h4>${esc(L('Spiel-Log', 'Game log'))} <small class="mute">${(M.log || []).length}</small></h4>${log ? `<ol class="mlog-l">${log}</ol>` : `<p class="mute small">${esc(L('Kein Log (Spiel vor dem Log gestartet).', 'No log (game started before the log existed).'))}</p>`}</div>`;
  } finally { M = keep; }
}
export async function showGameDetail(id, title) {
  let g; try { g = await db.rpc('mg_view', { p_id: id }); } catch (e) { toast(e.message, true); return; }
  if (!g) { toast(L('Die Spieldetails sind nicht mehr verfügbar.', 'The game details are no longer available.'), true); return; }
  return modal(title || L('Spieldetails', 'Game details'), gameDetailHtml(g.state || {}, g.meta), { submit: L('Schließen', 'Close'), single: true, wide: true });
}
function startPoll() { clearInterval(pollT); pollT = setInterval(() => { if (!document.hidden) poll(); }, 2000); poll(); }
function stopShare() { clearInterval(pollT); clearTimeout(pushT); SH = null; }
// re-draw after a remote change, but not while someone is typing or a dialog is open
function rerender(statusOnly) {
  if (!curEl || !document.body.contains(curEl)) return;
  const a = document.activeElement; if ((a && curEl.contains(a) && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) || document.querySelector('#modal.on')) { SH && (SH.later = true); return; }
  if (statusOnly) { const c = curEl.querySelector('.ms2-link'); if (c) c.outerHTML = linkChip(); const cl = curEl.querySelector('.ms2-cloud'); if (cl) { cl.classList.toggle('off', !SH || !!SH.err0); cl.textContent = SH && SH.err0 ? L('⚡ Offline – läuft weiter, wird später synchronisiert', '⚡ Offline – keeps going, syncs later') : SH ? L('☁ am Konto gespeichert', '☁ saved to your account') : L('nur auf diesem Gerät', 'this device only'); } return; }
  const y = scrollY; missions(curEl); scrollTo(0, y);
}
const shareUrl = t => location.origin + location.pathname + '#/game/' + t;
function linkChip() {
  if (!SH || (!SH.guest && !M.linked)) return `<button type="button" class="ms2-link" data-share>🔗 ${esc(L('Mit Gegner verbinden', 'Connect opponent'))}</button>`;
  const other = SH.side === 'a' ? 'b' : 'a'; const on = SH.online && SH.online[other];
  return `<button type="button" class="ms2-link on${on ? '' : ' wait'}${SH.ended ? ' end' : ''}" data-share><i></i>${esc(SH.ended ? L('Verbindung beendet', 'Connection ended') : on ? L('Live verbunden', 'Live connected') : L('Verbunden · Gegner offline', 'Connected · opponent offline'))}</button>`;
}
// ---------- mission card texts (Wahapedia Mission Deck, synced in the list builder)
const keyName = s => String(s || '').toUpperCase().replace(/[’`]/g, "'").replace(/[^A-Z0-9']+/g, ' ').trim();
let TXAT = 0;
async function texts() {
  if (TX !== undefined && (Date.now() - TXAT < 3 * 3600e3 || !navigator.onLine)) return TX; // an app left open for hours reloads the texts and layouts
  TXAT = Date.now();
  try { TX = await db.rpc('mission_texts', { p_token: SH ? SH.token : null }); if (Array.isArray(TX)) TX = TX[0] || null; try { if (TX) localStorage.setItem('monolith.missions.tx', JSON.stringify(TX)); } catch (_) {} }
  catch (e) { try { TX = JSON.parse(localStorage.getItem('monolith.missions.tx')) || null; } catch (_) { TX = null; } } // offline: last loaded texts
  return TX;
}
function cardHtml(c) {
  const vp = v => (v || []).map(([x, l]) => `<span class="mx-vp"><b>${esc(x)}</b>${l ? `<small>${esc(l)}</small>` : ''}</span>`).join('');
  return `${c.lg ? `<p class="mx-lg">${esc(c.lg)}</p>` : ''}<div class="mx-b">${c.b.map(([k, t, v]) => k === 'h' ? `<h4>${esc(t)}</h4>` : k === 'w' ? `<p class="mx-w"><b>WHEN:</b> ${esc(t)}</p>`
    : k === 's' ? `<div class="mx-s"><span>${esc(t)}</span><span class="mx-vps">${vp(v)}</span></div>` : k === 'i' ? `<p class="mx-i">${esc(t)}</p>` : k === 'n' ? `<p class="mx-n">${esc(t)}</p>`
    : k === 'a' ? `<div class="mx-a"><b>${esc(t)}</b><p>${esc(((v && v[0] && v[0][0]) || '').replace(/\s*\b(STARTS|UNITS|USE LIMIT|COMPLETES|EFFECT|RESTRICTIONS):/g, '\n$1:').trim())}</p></div>` : `<p>${esc(t)}</p>`).join('')}</div>`;
}
async function showCard(kind, name) {
  const tx = await texts(); const c = tx && tx[kind] && (tx[kind][keyName(name)] || Object.values(tx[kind]).find(x => keyName(x.n) === keyName(name)));
  let body;
  if (c) body = cardHtml(c) + `<p class="mute small">${esc(tx.src || 'Mission Deck')} · Wahapedia</p>`;
  else if (kind === 'pm') body = `<div class="mx-b">${(PRIMARY[name] || []).map(o => `<div class="mx-s"><span>${esc(lab(o))}</span><span class="mx-vps"><span class="mx-vp"><b>${o[4] ? '' : ''}${o[2]}VP</b>${o[4] ? `<small>${esc(L('je', 'each'))}</small>` : ''}</span></span></div>`).join('')}</div><p class="mute small">${esc(L('Kurzfassung – der volle Kartentext fehlt noch (im List Builder „Mission Deck“ aktualisieren).', 'Summary – the full card text is missing (update “Mission Deck” in the list builder).'))}</p>`;
  else { const sc = SECONDARIES.find(x => keyName(x.name) === keyName(name)); body = sc ? `<div class="mx-b">${sc.note ? `<p class="mx-i">${esc(lab(sc.note))}</p>` : ''}${sc.opts.map(o => `<div class="mx-s"><span>${esc(lab(o))}</span><span class="mx-vps"><span class="mx-vp"><b>${o[2]}VP</b><small>${esc(L('Taktisch', 'Tactical'))}</small></span>${o[3] != null ? `<span class="mx-vp"><b>${o[3]}VP</b><small>${esc(L('Fest', 'Fixed'))}</small></span>` : ''}</span></div>`).join('')}</div><p class="mute small">${esc(L('Kurzfassung – der volle Kartentext fehlt noch.', 'Summary – the full card text is missing.'))}</p>` : ''; }
  await modal(c ? c.n : name, `<div class="mx">${body}</div>`, { submit: L('Schließen', 'Close'), single: true });
}
const info = (kind, name) => `<button type="button" class="ms2-info" data-info="${kind}|${esc(name)}" aria-label="${esc(L('Kartentext lesen', 'Read card text'))}">i</button>`;
const other = k => k === 'a' ? 'b' : 'a';
const primaryOf = k => { const s = M[k], o = M[other(k)]; return s.disp && o.disp ? MATRIX[s.disp][o.disp] : null; };

// ---------- scores (caps: 15 per round and 45 in total for primary and secondary; end-of-battle primary is outside the round cap; each fixed card max 20)
const sum = list => list.reduce((a, e) => a + e.vp, 0);
const primRound = (s, r) => sum(s.prim.filter(e => e.r === r && !e.end));
const primTotal = s => Math.min(P_MAX, [1, 2, 3, 4, 5].reduce((a, r) => a + Math.min(P_ROUND, primRound(s, r)), 0) + sum(s.prim.filter(e => e.end)));
const secRound = (s, r) => sum(s.sec.filter(e => e.r === r));
const secTotal = s => Math.min(S_MAX, [1, 2, 3, 4, 5].reduce((a, r) => a + Math.min(S_ROUND, secRound(s, r)), 0));
const total = s => primTotal(s) + secTotal(s) + (s.painted ? 10 : 0);
const fixedSum = (s, id) => sum(s.sec.filter(e => e.card === id));

// ---------- clock
const usedMs = k => M[k].used + (M.active === k && M.since ? Date.now() - M.since : 0);
const clockTxt = k => { const left = M.minutes * 60000 - usedMs(k); const s = Math.floor(Math.abs(left) / 1000); return (left < 0 ? '−' : '') + Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
async function keepAwake(on) { try { if (on && 'wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } if (!on && wake) { await wake.release(); wake = null; } } catch (_) {} }
function setActive(k) { const now = Date.now(); if (M.active && M.since) M[M.active].used += now - M.since; if (M.active) M.last = M.active; M.active = k; M.since = k ? now : null; save(); keepAwake(!!k || !!M.started); }
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
function enterFull() { const d = document.documentElement; try { if (fsEl()) return; const f = d.requestFullscreen || d.webkitRequestFullscreen; if (f) { const r = f.call(d, { navigationUI: 'hide' }); if (r && r.catch) r.catch(() => {}); } } catch (_) {} }
function exitFull() { try { if (!fsEl()) return; const f = document.exitFullscreen || document.webkitExitFullscreen; if (f) { const r = f.call(document); if (r && r.catch) r.catch(() => {}); } } catch (_) {} }
const BIG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const SMALL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';

// ---------- game log: CP, scoring, score per round and later changes – so both players can follow every change
const nm = k => (M[k] && M[k].name) || (k === 'a' ? L('Spieler 1', 'Player 1') : L('Spieler 2', 'Player 2'));
function addLog(kind, m, side) {
  const late = kind !== 'round' && kind !== 'nav' && M.round < (M.maxRound || M.round);
  (M.log ||= []).push({ id: Math.random().toString(36).slice(2, 10), t: Date.now(), r: M.round, by: SH ? SH.side : '', k: kind, m, ...(side ? { s: side } : {}), ...(late ? { late: true } : {}) });
  if (M.log.length > 400) M.log = M.log.slice(-400);
}
// ---------- rounds confirmed by both players (only for connected games): a confirmed round is locked –
// a later change unlocks it again and becomes a request the other player accepts or rejects. Nothing ever blocks the game:
// a player can also confirm on the other phone (e.g. empty battery), which the log records.
const confOn = () => !!(SH && (SH.guest || M.linked));
const meSide = () => (SH ? SH.side : 'a');
const otherSide = k => (k === 'a' ? 'b' : 'a');
const locked = r => { const c = (M.conf || {})[r]; return !!(c && c.a && c.b); };
const snapRound = r => JSON.parse(JSON.stringify({ a: { prim: M.a.prim.filter(e => e.r === r), sec: M.a.sec.filter(e => e.r === r) }, b: { prim: M.b.prim.filter(e => e.r === r), sec: M.b.sec.filter(e => e.r === r) } }));
function touchRound(r, desc) {
  if (!confOn()) return; const c = (M.conf || {})[r]; if (!c) return;
  const me = meSide(), ot = otherSide(me);
  if (c.a && c.b) { M.req ||= {}; if (!M.req[r]) M.req[r] = { by: me, t: Date.now(), items: [], snap: snapRound(r), conf: JSON.parse(JSON.stringify(c)) }; M.req[r].items.push(desc); }
  if (c[ot]) { delete c[ot]; M.conf = { ...M.conf, [r]: { ...c } }; }
}
function confirmRound(r, side, here) {
  M.conf = { ...(M.conf || {}), [r]: { ...((M.conf || {})[r] || {}), [side]: { t: Date.now(), dev: meSide() } } };
  addLog('confirm', here ? L(`${nm(side)} bestätigt Runde ${r} (am Gerät von ${nm(meSide())})`, `${nm(side)} confirms round ${r} (on the device of ${nm(meSide())})`) : L(`${nm(side)} bestätigt Runde ${r} – Stand ${nm('a')} ${cumAfter(M.a, r)} : ${cumAfter(M.b, r)} ${nm('b')}`, `${nm(side)} confirms round ${r} – score ${nm('a')} ${cumAfter(M.a, r)} : ${cumAfter(M.b, r)} ${nm('b')}`), side);
}
function decide(r, accept, side, here) {
  const q = (M.req || {})[r]; if (!q) return;
  if (accept) { M.conf = { ...(M.conf || {}), [r]: { ...((M.conf || {})[r] || {}), [side]: { t: Date.now(), dev: meSide() } } }; addLog('confirm', L(`${nm(side)} nimmt die Änderung an Runde ${r} an${here ? ` (am Gerät von ${nm(meSide())})` : ''}`, `${nm(side)} accepts the change to round ${r}${here ? ` (on the device of ${nm(meSide())})` : ''}`), side); }
  else { for (const k of ['a', 'b']) { M[k].prim = M[k].prim.filter(e => e.r !== +r).concat(q.snap[k].prim); M[k].sec = M[k].sec.filter(e => e.r !== +r).concat(q.snap[k].sec); }
    M.conf = { ...(M.conf || {}), [r]: q.conf }; addLog('edit', L(`${nm(side)} lehnt die Änderung an Runde ${r} ab – bestätigter Stand wiederhergestellt${here ? ` (am Gerät von ${nm(meSide())})` : ''}`, `${nm(side)} rejects the change to round ${r} – confirmed score restored${here ? ` (on the device of ${nm(meSide())})` : ''}`), side); }
  const rq = { ...M.req }; delete rq[r]; M.req = rq;
}
// the banners shown above the cards: open requests first, then the oldest finished round that is not confirmed by both
function confBanner() {
  if (!confOn() || !M.started) return '';
  const me = meSide(), ot = otherSide(me), out = [];
  for (const [r, q] of Object.entries(M.req || {})) {
    const mine = q.by === me; const decider = otherSide(q.by);
    out.push(`<section class="ms2-cf req"><div class="ms2-cf-h"><b>${esc(L(`Runde ${r} nachträglich geändert`, `Round ${r} changed afterwards`))}</b><span>${esc(L(`von ${nm(q.by)}`, `by ${nm(q.by)}`))}</span></div>
      <ul>${q.items.slice(-6).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      ${mine ? `<p class="small">${esc(L(`Wartet auf ${nm(decider)}.`, `Waiting for ${nm(decider)}.`))}</p><div class="ms2-cf-a"><button type="button" class="btn ghost sm" data-dec="${r}|0|${q.by}">${esc(L('Änderung zurückziehen', 'Withdraw change'))}</button><button type="button" class="btn ghost sm" data-dec="${r}|1|${decider}|here">${esc(L(`${nm(decider)} nimmt hier an`, `${nm(decider)} accepts here`))}</button></div>`
        : `<div class="ms2-cf-a"><button type="button" class="btn primary sm" data-dec="${r}|1|${me}">${esc(L('Annehmen', 'Accept'))}</button><button type="button" class="btn ghost sm danger-text" data-dec="${r}|0|${me}">${esc(L('Ablehnen', 'Reject'))}</button></div>`}</section>`);
  }
  const last = M.round === 5 ? 5 : M.round - 1;
  for (let r = 1; r <= last; r++) { const c = (M.conf || {})[r] || {}; if ((M.req || {})[r] || (c.a && c.b)) continue;
    const chip = k => `<span class="ms2-cf-c${c[k] ? ' ok' : ''}">${esc(nm(k))} ${c[k] ? '✓' : '…'}</span>`;
    out.push(`<section class="ms2-cf"><div class="ms2-cf-h"><b>${esc(r === 5 && M.round === 5 ? L('Endstand bestätigen', 'Confirm final score') : L(`Runde ${r} abschließen`, `Close round ${r}`))}</b><span class="num">${cumAfter(M.a, r)} : ${cumAfter(M.b, r)}</span></div>
      <div class="ms2-cf-cs">${chip('a')}${chip('b')}</div>
      <div class="ms2-cf-a">${!c[me] ? `<button type="button" class="btn primary sm" data-conf="${r}|${me}">${esc(L(`Ich bestätige Runde ${r}`, `I confirm round ${r}`))}</button>` : ''}${!c[ot] ? `<button type="button" class="btn ghost sm" data-conf="${r}|${ot}|here">${esc(L(`${nm(ot)} bestätigt hier`, `${nm(ot)} confirms here`))}</button>` : ''}</div></section>`);
    break;
  }
  return out.join('');
}
const cumAfter = (s, r) => [1, 2, 3, 4, 5].filter(i => i <= r).reduce((a, i) => a + Math.min(P_ROUND, primRound(s, i)) + Math.min(S_ROUND, secRound(s, i)), 0);
const unseen = () => (M.log || []).filter(e => SH && e.by && e.by !== SH.side && e.t > (M.logSeen || 0)).length;
function logDialog() {
  const fmtT = t => new Date(t).toLocaleTimeString(getLang() === 'de' ? 'de-AT' : 'en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const seen = M.logSeen || 0; const last = M.maxRound || M.round;
  const table = `<table class="mlog-t"><thead><tr><th>${esc(L('Runde', 'Round'))}</th><th>${esc(nm('a'))}</th><th>${esc(nm('b'))}</th>${confOn() ? `<th>${esc(L('Bestätigt', 'Confirmed'))}</th>` : ''}</tr></thead><tbody>${[1, 2, 3, 4, 5].filter(r => r <= last).map(r => { const c = (M.conf || {})[r] || {}; return `<tr${r === M.round ? ' class="cur"' : ''}><td>${r}</td><td class="num">${cumAfter(M.a, r)}</td><td class="num">${cumAfter(M.b, r)}</td>${confOn() ? `<td>${(M.req || {})[r] ? '⚠️' : c.a && c.b ? '✓✓' : c.a || c.b ? '✓' : '–'}</td>` : ''}</tr>`; }).join('')}
    <tr class="tot"><td>${esc(L('Gesamt', 'Total'))}</td><td class="num">${total(M.a)}</td><td class="num">${total(M.b)}</td>${confOn() ? '<td></td>' : ''}</tr></tbody></table>`;
  const list = (M.log || []).slice().reverse();
  const rows = list.map(e => { const other = SH && e.by && e.by !== SH.side; const fresh = other && e.t > seen;
    return `<li class="mlog-${e.k}${e.late ? ' late' : ''}${fresh ? ' new' : ''}"><span class="mlog-tm num">${fmtT(e.t)}</span><span class="mlog-r">R${e.r}</span><span class="mlog-m">${esc(e.m)}${e.late ? ` <em>${esc(L('nachträglich', 'later change'))}</em>` : ''}${SH && e.by ? ` <small>· ${esc(L('am Gerät von', 'on the device of'))} ${esc(nm(e.by))}</small>` : ''}</span>${fresh ? `<b class="mlog-new">${esc(L('neu', 'new'))}</b>` : ''}</li>`; }).join('');
  M.logSeen = Date.now(); store(M);
  return modal(L('Spiel-Log', 'Game log'), `<div class="mlog"><h4>${esc(L('Punktestand nach jeder Runde', 'Score after each round'))}</h4>${table}<h4>${esc(L('Änderungen', 'Changes'))} <small class="mute">${list.length}</small></h4>${rows ? `<ol class="mlog-l">${rows}</ol>` : `<p class="mute">${esc(L('Noch keine Einträge.', 'No entries yet.'))}</p>`}</div>`, { submit: L('Schließen', 'Close'), single: true, wide: true });
}

// ---------- secondary deck: two new cards every round (no limit on how many are active); replacements draw one
const rnd = list => list[Math.floor(Math.random() * list.length)];
const drawnIn = (s, r) => ((s.drawn || {})[r] || 0);
function drawCards(s, msgs, n = 1) {
  let guard = 40; const want = s.active.length + n;
  while (s.active.length < want && s.deck.length && guard--) {
    const id = rnd(s.deck); s.deck = s.deck.filter(x => x !== id); const c = secById(id);
    if (c.redraw === 'r1-must' && M.round === 1) { s.deck.push(id); if (s.deck.length === 1) break; msgs.push(L(`${c.name} wurde in Runde 1 gezogen und zurückgemischt.`, `${c.name} was drawn in round 1 and shuffled back.`)); continue; }
    s.active.push(id); s.drawnAt = { ...(s.drawnAt || {}), [id]: M.round };
  }
}
const canRedraw = (s, c) => ((c.redraw === 'r1-may' || c.redraw === 'r1-must') && M.round === 1) || c.redraw === 'target' || (c.redraw === 'plunder' && s.active.includes('plunder')) || (c.redraw === 'cleanse' && s.active.includes('cleanse'));
const lays = () => layouts(M.a.disp, M.b.disp, TX && TX.layouts);
const redrawDiscards = c => c.redraw === 'target'; // otherwise the card is shuffled back into the deck
// pick cards by hand (players who draw the physical cards): returns the chosen ids
async function pickCards(s, title, max) {
  const list = s.deck.map(secById).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) { toast(L('Der Stapel ist leer.', 'The deck is empty.'), true); return []; }
  const v = await modal(title, `<p class="mute small">${esc(max === 1 ? L('Wähle die Karte, die du gezogen hast.', 'Choose the card you drew.') : L('Wähle die Karten, die du gezogen hast.', 'Choose the cards you drew.'))}</p>
    <div class="ms2-pick">${list.map(c => `<label class="ms2-pk"><input type="checkbox" name="c_${c.id}"><span>${esc(c.name)}</span></label>`).join('')}</div>`, { submit: L('Übernehmen', 'Take'),
    onOpen: f => { if (max === 1) f.addEventListener('change', e => { if (e.target.checked) for (const x of f.querySelectorAll('.ms2-pk input')) if (x !== e.target) x.checked = false; }); } });
  if (!v) return [];
  return Object.entries(v).filter(([k, on]) => on && k.startsWith('c_')).map(([k]) => k.slice(2));
}
function takeCards(s, ids) { for (const id of ids) { s.deck = s.deck.filter(x => x !== id); if (!s.active.includes(id)) s.active.push(id); s.drawnAt = { ...(s.drawnAt || {}), [id]: M.round }; } }

// screen stays on while a game is open (not only while a clock runs); re-taken when the tab comes back, released when leaving the tracker
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && M && M.started && /^#\/(missions|game\/)/.test(location.hash)) { wake = null; keepAwake(true); } });
addEventListener('hashchange', () => { if (!/^#\/(missions|game\/)/.test(location.hash)) keepAwake(false); });

const bar = (v, max) => `<span class="ms2-bar"><i style="width:${Math.min(100, Math.round(v / max * 100))}%"></i></span>`;
export async function missions(el, opts) {
  if (opts && opts.token) { // opponent (or owner) opened a shared game link
    if (!SH || SH.token !== opts.token) {
      stopShare(); SH = { token: opts.token, side: 'b', guest: true, version: 0, base: null }; TX = undefined;
      el.innerHTML = `<p class="mute">${esc(L('Verbinde …', 'Connecting …'))}</p>`;
      try { const r = await db.rpc('mg_pull', { p_token: opts.token, p_since: 0, p_side: null });
        if (r.missing || r.ended) { stopShare(); el.innerHTML = `<div class="empty">${esc(L('Dieses Spiel gibt es nicht mehr.', 'This game no longer exists.'))}</div>`; return; }
        if (r.is_owner) { SH.side = 'a'; SH.guest = false; const own = store() || fresh(); M = { ...own, ...r.state, share: opts.token }; }
        else { const loc = store(); M = { ...(loc || {}), ...r.state, view: loc && loc.view || 'b' }; }
        SH.version = r.version; SH.base = J(r.state); store(M); startPoll();
      } catch (e) { stopShare(); el.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    }
  } else if (SH && SH.guest && !location.hash.startsWith('#/game/')) stopShare();
  curEl = el;
  if (TX === undefined && !texts.busy) { texts.busy = true; texts().then(x => { texts.busy = false; if (x && x.layouts) rerender(); }); }
  M = store() || fresh(); clearInterval(tick);
  // opened from the team home ("my open games"): that game, even if another one is open
  const want = !opts && sessionStorage.getItem('monolith.missions.open');
  if (want) { sessionStorage.removeItem('monolith.missions.open'); LIST = false; if (!SH || SH.token !== want) { loadGames().then(() => openGame(want, null, true)).catch(() => {}); } }
  else if (!SH && !opts && !LIST) resume();
  if (PENDING_NEW && !(SH && SH.guest)) { PENDING_NEW = false; setTimeout(() => newGameDialog(), 60); }
  if (!M.view) M.view = 'a';
  if (M.started === undefined) M.started = !!(M.a.disp && M.b.disp); // games saved before the setup screen existed
  const r = M.round;
  const dispName = id => (DISPOSITIONS.find(d => d[0] === id) || [, ''])[1];
  const clock = k => { const s = M[k];
    return `<button type="button" class="ms2-clock${M.active === k ? ' on' : ''}" data-clock="${k}"><span class="ms2-who">${esc(s.name || '–')}</span>
      <span class="num ms2-time" data-time="${k}">${clockTxt(k)}</span><span class="ms2-pts"><b class="num">${total(s)}</b> ${esc(L('Pkt', 'pts'))} · CP ${s.cp}</span></button>`; };
  const vpPill = (vp, per) => `<b class="ms2-vp num">+${vp}${per ? `<small>${esc(L('je', 'ea'))}</small>` : ''}</b>`;
  // ---- setup screen: everything that is decided before the game, so the game screen stays clean
  const player = k => { const s = M[k];
    return `<section class="ms2-card ms2-sv-p" data-side="${k}"><header class="ms2-sv-ph"><span class="ms2-sv-dot ${k}"></span><b>${esc(k === 'a' ? L('Spieler 1', 'Player 1') : L('Spieler 2', 'Player 2'))}</b></header>
      <div class="ms2-sv-f"><label><span>${esc(L('Name', 'Name'))}</span><input data-f="name" maxlength="30" value="${esc(s.name)}"></label>
        <label><span>${esc(t('army'))}</span><select data-f="army"><option value="">${esc(L('Fraktion wählen …', 'Choose faction …'))}</option>${(s.army && !FACTIONS.includes(s.army) ? [s.army, ...FACTIONS] : FACTIONS).map(f => `<option value="${esc(f)}"${f === s.army ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></label></div>
      <span class="ms2-l">Force Disposition</span>
      <div class="ms2-disp">${DISPOSITIONS.map(([id, n]) => `<button type="button" data-disp="${k}|${id}" aria-pressed="${s.disp === id}">${esc(n)}</button>`).join('')}</div>
      <span class="ms2-l">${esc(L('Secondary Missions', 'Secondary missions'))}</span>
      <div class="seg ms2-mode" role="group"><button type="button" data-mode="${k}|tactical" aria-pressed="${s.mode === 'tactical'}">${esc(L('Taktisch', 'Tactical'))}</button><button type="button" data-mode="${k}|fixed" aria-pressed="${s.mode === 'fixed'}">${esc(L('Fest', 'Fixed'))}</button></div>
      <label class="ms2-paint"><input type="checkbox" data-f="painted"${s.painted ? ' checked' : ''}><span>${esc(L('Armee bemalt', 'Army painted'))} <b>+10</b></span></label></section>`; };
  // terrain layouts for the matchup (three per matchup; pick one, then set up with the measurement view)
  const terrain = () => { const ls = lays(); if (!ls.length) return '';
    return `<section class="ms2-card ms2-terr"><div class="ms2-terr-h"><span class="ms2-l">${esc(L('Terrain-Layout', 'Terrain layout'))}</span><a href="${LAYOUT_SRC}" target="_blank" rel="noopener">GDM 2026 · Battlemaster ↗</a></div>
      <div class="ms2-lays">${ls.map(l => `<button type="button" class="ms2-lay${M.layout === l.n ? ' on' : ''}" data-layout="${l.n}" aria-pressed="${M.layout === l.n}"><span class="ms2-lay-i"><img src="${l.img}" alt="Layout ${l.n}" loading="lazy"></span><span>Layout ${l.n}${l.portrait ? ` · ${esc(L('hochkant', 'portrait'))}` : ''}</span></button>`).join('')}</div>
      ${M.layout ? `<button type="button" class="btn primary ms2-terr-b" data-terrain>📐 ${esc(L('Aufbau mit Maßen anzeigen', 'Show set-up with measurements'))}</button>` : `<p class="mute small">${esc(L('Layout wählen – danach mit allen Maßen aufbauen.', 'Choose a layout – then set it up with all measurements.'))}</p>`}</section>`; };
  const setupView = () => { const ready = M.a.disp && M.b.disp;
    const pmRow = k => `<div class="ms2-sv-pm"><span>${esc(M[k].name || '–')}</span><b>${esc(primaryOf(k) || '–')} ${primaryOf(k) ? info('pm', primaryOf(k)) : ''}</b></div>`;
    return `<div class="ms2 ms2-sv"><header class="ms2-sv-h"><div><span class="ms2-kick">${esc(L('Spiel vorbereiten', 'Game setup'))}</span><h2>${esc(M.started ? L('Setup bearbeiten', 'Edit setup') : L('Neues Spiel', 'New game'))}</h2></div>${linkChip()}</header>
      <div class="ms2-sv-grid">${player('a')}${player('b')}</div>${terrain()}
      <section class="ms2-card ms2-sv-go"><span class="ms2-l">Primary Missions</span>${ready ? pmRow('a') + pmRow('b') : `<p class="ms2-empty">${esc(L('Beide Spieler wählen ihre Force Disposition – dann stehen die Primary Missions fest.', 'Both players choose their Force Disposition – then the Primary Missions are set.'))}</p>`}
        <label class="ms2-sv-min"><span>${esc(L('Minuten pro Spieler', 'Minutes per player'))}</span><input type="number" min="5" max="300" step="5" value="${M.minutes}" data-min></label>
        <button type="button" class="btn primary ms2-start" data-start${ready ? '' : ' disabled'}>${esc(M.started ? L('Zurück zum Spiel', 'Back to the game') : L('Spiel starten', 'Start game'))}</button></section></div>`; };
  // ---- primary
  const primary = k => { const s = M[k], pm = primaryOf(k);
    const head = v => `<header class="ms2-h prim"><div><span class="ms2-kick">${esc(L('Primary Mission', 'Primary mission'))}</span><h3>${esc(v)}</h3></div>
      <div class="ms2-score"><b class="num">${Math.min(P_ROUND, primRound(s, r))}</b><small>/${P_ROUND} R${r}</small></div></header>`;
    if (!pm) return `<section class="ms2-card">${head(L('Noch offen', 'Not set yet'))}<p class="ms2-empty">${esc(M[other(k)].disp ? L('Wähle oben deine Force Disposition.', 'Choose your Force Disposition above.') : L('Beide Spieler wählen ihre Force Disposition – dann steht die Primary Mission fest.', 'Both players choose their Force Disposition – then the Primary Mission is set.'))}</p></section>`;
    const row = ([o, i], end) => { const n = s.prim.filter(e => e.r === r && e.i === i && !!e.end === end).length;
      return `<button type="button" class="ms2-row${n ? ' hit' : ''}" data-prim="${k}|${i}|${end ? 1 : 0}"><span class="ms2-row-t">${esc(lab(o))}</span>${n ? `<i class="ms2-n num">${o[4] ? n + '×' : '✓'}</i>` : ''}${vpPill(o[2], o[4])}</button>`; };
    const list = PRIMARY[pm].map((o, i) => [o, i]);
    const now = list.filter(([o]) => o[3] !== 'end' && allowed(o[3], r)), end = list.filter(([o]) => o[3] === 'end');
    const got = s.prim.filter(e => e.r === r);
    return `<section class="ms2-card">${head(pm).replace('</h3>', ' ' + info('pm', pm) + '</h3>')}
      <div class="ms2-prog">${bar(primRound(s, r), P_ROUND)}<span>${esc(L('Gesamt', 'Total'))} <b class="num">${primTotal(s)}</b>/${P_MAX}${primRound(s, r) > P_ROUND ? ` · <em>${esc(L('Rundenlimit erreicht', 'round cap reached'))}</em>` : ''}</span></div>
      <div class="ms2-rows">${now.map(x => row(x, false)).join('') || `<p class="ms2-empty">${esc(L('In dieser Runde nichts zu werten.', 'Nothing to score this round.'))}</p>`}</div>
      ${r === 5 && end.length ? `<div class="ms2-sub">${esc(L('Am Spielende', 'End of battle'))}</div><div class="ms2-rows">${end.map(x => row(x, true)).join('')}</div>` : ''}
      ${got.length ? `<div class="ms2-chips">${got.map(e => `<span class="ms2-chip">${esc(lab(PRIMARY[pm][e.i] || ['?', '?']))} <b>+${e.vp}</b><button type="button" data-undo="${k}|prim|${s.prim.indexOf(e)}" aria-label="${esc(L('Rückgängig', 'Undo'))}">✕</button></span>`).join('')}</div>` : ''}</section>`; };
  // ---- secondary
  const card = (k, id, fixed) => { const s = M[k], c = secById(id);
    const opt = (o, i) => { const vp = fixed ? o[3] : o[2]; if (vp == null) return '';
      return o[4] ? `<div class="ms2-per"><span class="ms2-row-t">${esc(lab(o))} ${vpPill(vp, true)}</span><span class="ms2-cnt"><button type="button" data-cnt="${k}|${id}|${i}|-1" aria-label="−">−</button><b class="num" data-cv="${k}|${id}|${i}">1</b><button type="button" data-cnt="${k}|${id}|${i}|1" aria-label="+">+</button></span><button type="button" class="ms2-go" data-sec="${k}|${id}|${i}|per">${esc(L('Werten', 'Score'))}</button></div>`
        : `<button type="button" class="ms2-row light" data-sec="${k}|${id}|${i}|one"><span class="ms2-row-t">${esc(lab(o))}</span>${vpPill(vp)}</button>`; };
    return `<article class="ms2-sc${fixed ? ' fixed' : ''}"><div class="ms2-sc-h"><span class="ms2-sc-ico" aria-hidden="true">${fixed ? '📌' : '🎴'}</span><b>${esc(c.name)}</b>${info('sm', c.name)}${fixed ? `<span class="ms2-sc-cap num">${fixedSum(s, id)}/${FIXED_MAX}</span>` : ''}</div>
      ${c.note ? `<p class="ms2-note">${esc(lab(c.note))}</p>` : ''}<div class="ms2-rows">${c.opts.map(opt).join('')}</div>
      ${fixed ? '' : `<div class="ms2-sc-a"><button type="button" data-putback="${k}|${id}" title="${esc(L('Versehentlich gezogen: Karte zurück in den Stapel', 'Drawn by mistake: card back into the deck'))}">↩ ${esc(L('Zurücklegen', 'Put back'))}</button><button type="button" data-discard="${k}|${id}">${esc(L('Abwerfen · +1 CP', 'Discard · +1 CP'))}</button><button type="button" data-swap="${k}|${id}"${s.swapUsed || s.cp < 1 ? ' disabled' : ''}>${esc(L('Tauschen · 1 CP', 'Swap · 1 CP'))}</button>${canRedraw(s, c) ? `<button type="button" data-redraw="${k}|${id}">${esc(redrawDiscards(c) ? L('Abwerfen & neu ziehen · gratis', 'Discard & draw new · free') : c.redraw === 'r1-must' ? L('Zurückmischen & neu ziehen · Pflicht in Runde 1', 'Shuffle back & draw new · required in round 1') : L('Zurückmischen & neu ziehen · gratis', 'Shuffle back & draw new · free'))}</button>` : ''}</div>`}</article>`; };
  const secondary = k => { const s = M[k]; const got = s.sec.filter(e => e.r === r);
    let body;
    if (s.mode === 'fixed') {
      const fx = SECONDARIES.filter(c => c.fixed);
      body = (s.fixed.filter(Boolean).length < 2 ? `<div class="ms2-fix">${[0, 1].map(i => `<select data-fix="${k}|${i}" aria-label="${esc(L('Feste Mission', 'Fixed mission'))} ${i + 1}"><option value="">${esc(L('Feste Mission', 'Fixed mission'))} ${i + 1} …</option>${fx.map(c => `<option value="${c.id}"${s.fixed[i] === c.id ? ' selected' : ''}${s.fixed[1 - i] === c.id ? ' disabled' : ''}>${esc(c.name)}</option>`).join('')}</select>`).join('')}</div>` : '')
        + s.fixed.filter(Boolean).map(id => card(k, id, true)).join('');
    } else {
      const left = Math.max(0, 2 - drawnIn(s, r)); const can = left > 0 && s.deck.length;
      const how = `<div class="seg ms2-how" role="group"><button type="button" data-how="${k}|rnd" aria-pressed="${!s.manual}">🎴 ${esc(L('Zufällig ziehen', 'Random draw'))}</button><button type="button" data-how="${k}|man" aria-pressed="${!!s.manual}">✋ ${esc(L('Karten selbst wählen', 'Pick cards'))}</button></div>`;
      const pick = s.manual && s.deck.length ? `<button type="button" class="ms2-draw man" data-pick="${k}"><span aria-hidden="true">✋</span><b>${esc(L('Gezogene Karten wählen', 'Choose drawn cards'))}</b><small>${esc(can ? L(`Runde ${r}: noch ${left} von 2`, `Round ${r}: ${left} of 2 left`) : L(`${s.deck.length} im Stapel`, `${s.deck.length} in deck`))}</small></button>` : '';
      body = how + s.active.map(id => card(k, id, false)).join('') + (s.manual ? pick : can ? `<button type="button" class="ms2-draw" data-draw="${k}"><span aria-hidden="true">🎴</span><b>${esc(left === 2 ? L(`2 Karten ziehen · Runde ${r}`, `Draw 2 cards · round ${r}`) : L(`Zweite Karte ziehen · Runde ${r}`, `Draw second card · round ${r}`))}</b><small>${esc(L(`${s.deck.length} im Stapel`, `${s.deck.length} in deck`))}</small></button>` : '');
    }
    return `<section class="ms2-card"><header class="ms2-h sec"><div><span class="ms2-kick">${esc(s.mode === 'fixed' ? L('Secondary · Fest', 'Secondary · fixed') : L('Secondary · Taktisch', 'Secondary · tactical'))}</span><h3>${esc(s.mode === 'fixed' ? L('Feste Missionen', 'Fixed missions') : L(`${s.done.length} erledigt`, `${s.done.length} done`))}</h3></div>
      <div class="ms2-score"><b class="num">${Math.min(S_ROUND, secRound(s, r))}</b><small>/${S_ROUND} R${r}</small></div></header>
      <div class="ms2-prog">${bar(secRound(s, r), S_ROUND)}<span>${esc(L('Gesamt', 'Total'))} <b class="num">${secTotal(s)}</b>/${S_MAX}${secRound(s, r) > S_ROUND ? ` · <em>${esc(L('Rundenlimit erreicht', 'round cap reached'))}</em>` : ''}</span></div>
      <div class="ms2-secs">${body}</div>
      ${got.length ? `<div class="ms2-chips">${got.map(e => `<span class="ms2-chip">${esc(secById(e.card).name)} <b>+${e.vp}</b><button type="button" data-undo="${k}|sec|${s.sec.indexOf(e)}" aria-label="${esc(L('Rückgängig', 'Undo'))}">✕</button></span>`).join('')}</div>` : ''}</section>`; };
  const panel = k => { const s = M[k];
    return `<div class="ms2-panel${M.view === k ? ' cur' : ''}" data-side="${k}">${primary(k)}${secondary(k)}
      <section class="ms2-card ms2-misc"><div class="ms2-cp"><span>CP</span><span class="ms2-cnt big"><button type="button" data-cp="${k}|-1" aria-label="−1">−</button><b class="num">${s.cp}</b><button type="button" data-cp="${k}|1" aria-label="+1">+</button></span></div>
        ${s.painted ? `<span class="ms2-painted">${esc(L('Bemalt', 'Painted'))} <b>+10</b></span>` : ''}</section></div>`; };
  const trow = s => `<tr><td><b>${esc(s.name || '–')}</b></td>${[1, 2, 3, 4, 5].map(n => `<td class="r num${r === n ? ' cur' : ''}">${Math.min(P_ROUND, primRound(s, n))}<span class="mute">+</span>${Math.min(S_ROUND, secRound(s, n))}</td>`).join('')}<td class="r num">${sum(s.prim.filter(e => e.end))}</td><td class="r num"><b>${total(s)}</b></td></tr>`;
  const eyebrow = `<datalist id="factions">${FACTIONS.map(f => `<option value="${esc(f)}">`).join('')}</datalist>
    <p class="eyebrow ms2-eyebrow">${SH && SH.guest ? `${esc(t('app_missions'))} · ${esc(L('Geteiltes Spiel', 'Shared game'))}${SH.names && SH.names.a ? ` ${esc(L('von', 'by'))} ${esc(SH.names.a)}` : ''}` : `<a href="#/apps">← ${esc(t('p_apps'))}</a> · ${esc(t('app_missions'))} <span class="tag">Beta</span> ${LIST ? '' : `<span class="ms2-cloud${SH && !SH.err0 ? '' : ' off'}">${esc(SH && SH.err0 ? L('⚡ Offline – läuft weiter, wird später synchronisiert', '⚡ Offline – keeps going, syncs later') : SH ? L('☁ am Konto gespeichert', '☁ saved to your account') : L('nur auf diesem Gerät', 'this device only'))}</span>`}`}</p>
    ${SH && SH.guest ? '' : `<div class="ms2-gbar"><button type="button" class="ms2-games main" data-games><span>☰ ${esc(L('Meine Spiele', 'My games'))}</span>${GAMES && GAMES.filter(g => !g.done).length > 1 ? `<i>${GAMES.filter(g => !g.done).length} ${esc(L('offen', 'open'))}</i>` : ''}</button>${LIST ? '' : `<button type="button" class="ms2-games" data-newgame>+ ${esc(L('Neues Spiel', 'New game'))}</button>`}${!LIST && M.meta && M.meta.kind ? `<span class="ms2-meta">${esc(metaLine(M.meta))}</span>` : ''}</div>`}`;
  if (LIST && !(SH && SH.guest)) { M.big = false; document.body.classList.remove('sc-big-on'); el.innerHTML = eyebrow + listView(); }
  else if (!M.started || M.setup) { M.big = false; document.body.classList.remove('sc-big-on'); el.innerHTML = eyebrow + setupView(); }
  else el.innerHTML = `${eyebrow}<div class="ms2-swipe"><div class="ms2-wrap" style="--i:${LVI}">${lvAside('a')}
    <div class="ms2">
    <div class="ms2-top"><div class="ms2-clocks">${clock('a')}<div class="ms2-mid"><button type="button" class="ms2-ctl" data-pause aria-label="Pause">${M.active ? '❚❚' : '▶'}</button><button type="button" class="ms2-ctl" data-big aria-label="${esc(L('Große Schachuhr', 'Big chess clock'))}">${BIG}</button></div>${clock('b')}</div>
      <div class="ms2-nav">${linkChip()}${M.gid && !(SH && SH.guest) ? `<button type="button" class="ms2-logb" data-watchlink title="${esc(L('Zuschauer-Link fürs Team kopieren', 'Copy the spectator link for the team'))}">👁</button>` : ''}${M.layout && lays().length ? `<button type="button" class="ms2-logb" data-terrain>📐 Terrain</button>` : ''}<button type="button" class="ms2-logb" data-log>${esc(L('Log', 'Log'))}${unseen() ? `<i>${unseen()}</i>` : ''}</button><div class="seg ms2-who-sel" role="tablist">${['a', 'b'].map(k => `<button type="button" role="tab" data-view="${k}" aria-selected="${M.view === k}">${esc(M[k].name || '–')}</button>`).join('')}</div>
        <div class="ms2-round"><button type="button" data-rstep="-1" aria-label="${esc(L('Vorige Runde', 'Previous round'))}"${r <= 1 ? ' disabled' : ''}>‹</button><b>${esc(L('Runde', 'Round'))} ${r}</b><button type="button" data-rstep="1" aria-label="${esc(L('Nächste Runde', 'Next round'))}"${r >= 5 ? ' disabled' : ''}>›</button></div></div></div>
    ${confBanner()}<div class="ms2-panels">${panel('a')}${panel('b')}</div>
    <section class="ms2-card ms2-game"><div class="scroll"><table class="compact-stat"><thead><tr><th></th>${[1, 2, 3, 4, 5].map(n => `<th class="r${r === n ? ' cur' : ''}">R${n}</th>`).join('')}<th class="r">${esc(L('Ende', 'End'))}</th><th class="r">Σ</th></tr></thead><tbody>${trow(M.a)}${trow(M.b)}</tbody></table></div>
      <p class="mute small">${esc(L('Primär + Sekundär pro Runde (je max. 15). Max. 45 Primär, 45 Sekundär (feste Karte max. 20), +10 bemalt. Missionen: Chapter Approved 2026-27.', 'Primary + secondary per round (max 15 each). Max 45 primary, 45 secondary (fixed card max 20), +10 painted. Missions: Chapter Approved 2026-27.'))}</p>
      <div class="ms2-end"><button type="button" class="btn ghost" data-setup>${esc(L('Setup', 'Setup'))}</button>
        ${SH && SH.guest ? '' : `<button type="button" class="btn primary" data-finish>${esc(L('Spiel abschließen', 'Finish game'))}</button><button type="button" class="btn ghost" data-newgame>+ ${esc(L('Neues Spiel', 'New game'))}</button>`}</div></section>
    </div>${lvAside('b')}</div></div>${M.big ? bigClock() : ''}`;
  lvFill(el);
  document.body.classList.toggle('sc-big-on', !!M.big && M.started && !M.setup);
  const top = el.querySelector('.ms2-top'), hdr = document.querySelector('.top'); if (top && hdr) top.style.top = (matchMedia('(orientation: landscape) and (max-height: 520px)').matches ? 0 : hdr.offsetHeight) + 'px'; // stay below the site header (phones held sideways: the header scrolls away)
  const refresh = () => { if (!document.body.contains(el) || (location.hash !== '#/missions' && !location.hash.startsWith('#/game/'))) { if (!document.body.contains(el)) stopPollIfGone(); document.body.classList.remove('sc-big-on'); return clearInterval(tick); } for (const k of ['a', 'b']) for (const n of el.querySelectorAll(`[data-time="${k}"]`)) { n.textContent = clockTxt(k); n.classList.toggle('over', M.minutes * 60000 - usedMs(k) < 0); } };
  tick = setInterval(refresh, 500); refresh(); if (M.active) keepAwake(true);
  const counts = {};
  const keepY = () => { const y = scrollY; missions(el); scrollTo(0, y); };
  keepAwake(!LIST && !!M.started);
  el.onclick = async e => {
    const q = s => e.target.closest(s);
    if (q('[data-lvpick]')) return lvPick(q('[data-lvpick]').dataset.lvpick, el);
    if (q('[data-lvtab]')) { const [k, tb] = q('[data-lvtab]').dataset.lvtab.split('|'); LVTAB[k] = tb; return lvFill(el); }
    if (q('[data-lvu]')) { const id = q('[data-lvu]').dataset.lvu; if (LVOPEN.has(id)) LVOPEN.delete(id); else LVOPEN.add(id); return lvFill(el); }
    if (q('[data-lvgo]')) { const w = el.querySelector('.ms2-wrap'); const g = q('[data-lvgo]').dataset.lvgo; if (w) lvGo(w, g === 'a' ? 0 : g === 'b' ? 2 : 1); return; }
    const c = q('[data-clock]'); if (c) { const k = c.dataset.clock; const nk = M.active === k ? other(k) : k; setActive(nk); M.view = nk; save(); if (navigator.vibrate) navigator.vibrate(30); return keepY(); }
    const dp = q('[data-disp]'); if (dp) { const [k, id] = dp.dataset.disp.split('|'); const s = M[k]; if (s.disp === id) return;
      if ((M.a.prim.length || M.b.prim.length) && !(await modal(L('Disposition ändern', 'Change disposition'), `<p>${esc(L('Damit ändern sich die Primary Missions – bisher gewertete Primary-Punkte werden gelöscht.', 'This changes the Primary Missions – primary VP scored so far are cleared.'))}</p>`, { submit: L('Ändern', 'Change'), danger: true }))) return;
      const hadPrim = M.a.prim.length || M.b.prim.length; M.a.prim = []; M.b.prim = []; s.disp = id; if (M.started) addLog('edit', L(`${nm(k)}: Disposition → ${(DISPOSITIONS.find(d => d[0] === id) || [, id])[1]}${hadPrim ? ' · Primary-Punkte gelöscht' : ''}`, `${nm(k)}: disposition → ${(DISPOSITIONS.find(d => d[0] === id) || [, id])[1]}${hadPrim ? ' · primary VP cleared' : ''}`), k); save(); return keepY(); }
    if (q('[data-start]')) { if (!(M.a.disp && M.b.disp)) return; if (!M.started) addLog('round', L(`Spiel gestartet – ${nm('a')}: ${primaryOf('a')} · ${nm('b')}: ${primaryOf('b')}`, `Game started – ${nm('a')}: ${primaryOf('a')} · ${nm('b')}: ${primaryOf('b')}`)); M.started = true; M.setup = false; M.view = M.view || 'a'; save(); missions(el); return scrollTo(0, 0); }
    if (q('[data-setup]')) { setActive(null); M.setup = true; save(); missions(el); return scrollTo(0, 0); }
    const inf = q('[data-info]'); if (inf) { const [k, ...n] = inf.dataset.info.split('|'); return showCard(k, n.join('|')); }
    if (q('[data-share]')) return shareDialog(el);
    if (q('[data-watchlink]')) { const url = location.origin + location.pathname + '#/watch/' + M.gid;
      try { await navigator.clipboard.writeText(url); toast(L('Zuschauer-Link kopiert – Teammitglieder sehen das Spiel live (nur lesen).', 'Spectator link copied – team members can watch live (read-only).')); }
      catch (_) { modal(L('Zuschauer-Link', 'Spectator link'), `<input readonly value="${esc(url)}" onclick="this.select()">`, { submit: L('Schließen', 'Close'), single: true }); } return; }
    const cf = q('[data-conf]'); if (cf) { const [rr, sd, here] = cf.dataset.conf.split('|'); confirmRound(+rr, sd, !!here); save(); return keepY(); }
    const dc2 = q('[data-dec]'); if (dc2) { const [rr, acc, sd, here] = dc2.dataset.dec.split('|'); if (acc === '0' && ((M.req || {})[rr] || {}).by !== meSide() && !(await modal(L('Änderung ablehnen', 'Reject change'), `<p>${esc(L(`Runde ${rr} wird auf den bestätigten Stand zurückgesetzt.`, `Round ${rr} is reset to the confirmed score.`))}</p>`, { submit: L('Ablehnen', 'Reject'), danger: true }))) return; decide(rr, acc === '1', sd, !!here); save(); return keepY(); }
    if (q('[data-log]')) { await logDialog(); return keepY(); }
    const ly = q('[data-layout]'); if (ly) { M.layout = M.layout === +ly.dataset.layout ? null : +ly.dataset.layout; save(); return keepY(); }
    if (q('[data-terrain]')) return terrainDialog();
    if (q('[data-pause]')) { setActive(M.active ? null : (M.last || 'a')); return keepY(); }
    if (q('[data-big]')) { M.big = true; save(); enterFull(); keepAwake(true); return missions(el); }
    if (q('[data-small]')) { M.big = false; save(); exitFull(); if (!M.active && !M.started) keepAwake(false); return missions(el); }
    const vw = q('[data-view]'); if (vw) { M.view = vw.dataset.view; save(); return keepY(); }
    const rs = q('[data-rstep]'); if (rs) { const from = M.round; const to = Math.max(1, Math.min(5, from + +rs.dataset.rstep)); if (to === from) return;
      if (to > from && to <= (M.maxRound || 1)) { M.round = to; addLog('nav', L(`Weiter zu Runde ${to} – Stand jetzt ${nm('a')} ${cumAfter(M.a, from)} : ${cumAfter(M.b, from)} ${nm('b')} nach Runde ${from}`, `On to round ${to} – score now ${nm('a')} ${cumAfter(M.a, from)} : ${cumAfter(M.b, from)} ${nm('b')} after round ${from}`)); }
      else if (to > from) { addLog('round', L(`Ende Runde ${from} – Stand ${nm('a')} ${cumAfter(M.a, from)} : ${cumAfter(M.b, from)} ${nm('b')}`, `End of round ${from} – score ${nm('a')} ${cumAfter(M.a, from)} : ${cumAfter(M.b, from)} ${nm('b')}`)); M.round = to; M.maxRound = Math.max(M.maxRound || 1, to); }
      else { M.round = to; addLog('nav', L(`Zurück zu Runde ${to} – Änderungen ab hier sind nachträglich`, `Back to round ${to} – changes from here are later changes`)); }
      save(); return keepY(); }
    const p = q('[data-prim]'); if (p) { const [k, i, end] = p.dataset.prim.split('|'); const s = M[k]; const o = PRIMARY[primaryOf(k)][+i];
      const n = s.prim.filter(x => x.r === r && x.i === +i && !!x.end === !!+end).length;
      touchRound(r, `${nm(k)}: Primary ${!o[4] && n ? '−' : '+'}${o[2]} VP – ${lab(o)}`);
      if (!o[4] && n) { s.prim = s.prim.filter(x => !(x.r === r && x.i === +i && !!x.end === !!+end)); addLog('edit', L(`${nm(k)}: Primary zurückgenommen −${o[2] * n} VP – ${lab(o)}`, `${nm(k)}: primary taken back −${o[2] * n} VP – ${lab(o)}`), k); } // tap again = take back
      else { s.prim.push({ r, i: +i, vp: o[2], ...(+end ? { end: true } : {}) }); addLog('score', `${nm(k)}: Primary +${o[2]} VP – ${lab(o)}`, k); }
      if (navigator.vibrate) navigator.vibrate(15); save(); return keepY(); }
    const cn = q('[data-cnt]'); if (cn) { const [k, id, i, d] = cn.dataset.cnt.split('|'); const key = k + '|' + id + '|' + i; counts[key] = Math.max(1, Math.min(10, (counts[key] || 1) + +d)); const v = el.querySelector(`[data-cv="${key}"]`); if (v) v.textContent = counts[key]; return; }
    const sc = q('[data-sec]'); if (sc) { const [k, id, i, kind] = sc.dataset.sec.split('|'); const s = M[k], cd = secById(id), o = cd.opts[+i]; const fixed = s.mode === 'fixed';
      let vp = (fixed ? o[3] : o[2]) * (kind === 'per' ? (counts[k + '|' + id + '|' + i] || 1) : 1);
      vp = fixed ? Math.max(0, Math.min(vp, FIXED_MAX - fixedSum(s, id))) : Math.min(cd.max, vp);
      if (!vp) { toast(L('Diese feste Mission hat schon 20 VP.', 'This fixed mission already has 20 VP.'), true); return; }
      touchRound(r, `${nm(k)}: ${cd.name} +${vp} VP`);
      s.sec.push({ r, card: id, vp, ...(fixed ? {} : { from: 'active' }) }); addLog('score', `${nm(k)}: ${cd.name} +${vp} VP – ${lab(o)}`, k);
      if (!fixed) { s.active = s.active.filter(x => x !== id); s.done.push(id); }
      if (navigator.vibrate) navigator.vibrate(15); save(); toast(`${cd.name}: +${vp} VP`); return keepY(); }
    // drawn by mistake: the card goes back into the deck; if it was drawn this round, the draw of this round is given back too
    const pb = q('[data-putback]'); if (pb) { const [k, id] = pb.dataset.putback.split('|'); const s = M[k]; if (!s.active.includes(id)) return;
      s.active = s.active.filter(x => x !== id); if (!s.deck.includes(id)) s.deck.push(id);
      const at = (s.drawnAt || {})[id] ?? M.round; /* cards drawn before this was recorded: the current round */ if (at != null && drawnIn(s, at) > 0) s.drawn = { ...(s.drawn || {}), [at]: drawnIn(s, at) - 1 }; if (s.drawnAt) delete s.drawnAt[id];
      addLog('card', L(`${nm(k)}: ${secById(id).name} zurück in den Stapel`, `${nm(k)}: ${secById(id).name} put back into the deck`), k); save(); toast(L(`${secById(id).name} zurückgelegt.`, `${secById(id).name} put back.`)); return keepY(); }
    const dc = q('[data-discard]'); if (dc) { const [k, id] = dc.dataset.discard.split('|'); const s = M[k]; s.active = s.active.filter(x => x !== id); s.done.push(id); s.cp += 1; addLog('cp', L(`${nm(k)}: ${secById(id).name} abgeworfen · CP +1 → ${s.cp}`, `${nm(k)}: ${secById(id).name} discarded · CP +1 → ${s.cp}`), k); save(); return keepY(); }
    const sw = q('[data-swap]'); if (sw && M[sw.dataset.swap.split('|')[0]].manual) { const [k, id] = sw.dataset.swap.split('|'); const s = M[k]; if (s.swapUsed || s.cp < 1) return;
      const ids = await pickCards(s, L(`${secById(id).name} tauschen (1 CP)`, `Swap ${secById(id).name} (1 CP)`), 1); if (!ids.length) return;
      s.active = s.active.filter(x => x !== id); s.done.push(id); s.cp -= 1; s.swapUsed = true; takeCards(s, ids);
      addLog('cp', L(`${nm(k)}: ${secById(id).name} getauscht gegen ${secById(ids[0]).name} · CP −1 → ${s.cp}`, `${nm(k)}: ${secById(id).name} swapped for ${secById(ids[0]).name} · CP −1 → ${s.cp}`), k); save(); return keepY(); }
    if (sw) { const [k, id] = sw.dataset.swap.split('|'); const s = M[k]; if (s.swapUsed || s.cp < 1) return; s.active = s.active.filter(x => x !== id); s.done.push(id); s.cp -= 1; s.swapUsed = true; const m = []; drawCards(s, m); addLog('cp', L(`${nm(k)}: ${secById(id).name} getauscht gegen ${secById(s.active[s.active.length - 1]) ? secById(s.active[s.active.length - 1]).name : '–'} · CP −1 → ${s.cp}`, `${nm(k)}: ${secById(id).name} swapped for ${secById(s.active[s.active.length - 1]) ? secById(s.active[s.active.length - 1]).name : '–'} · CP −1 → ${s.cp}`), k); save(); m.forEach(x => toast(x)); return keepY(); }
    const hw = q('[data-how]'); if (hw) { const [k, h] = hw.dataset.how.split('|'); M[k].manual = h === 'man'; save(); return keepY(); }
    const pk = q('[data-pick]'); if (pk) { const k = pk.dataset.pick, s = M[k]; const ids = await pickCards(s, L('Gezogene Karten', 'Drawn cards'), 0); if (!ids.length) return;
      takeCards(s, ids); s.drawn = { ...(s.drawn || {}), [M.round]: drawnIn(s, M.round) + ids.length }; addLog('card', L(`${nm(k)}: gewählt – ${ids.map(x => secById(x).name).join(', ')}`, `${nm(k)}: picked – ${ids.map(x => secById(x).name).join(', ')}`), k); save(); return keepY(); }
    const rw = q('[data-redraw]'); if (rw && M[rw.dataset.redraw.split('|')[0]].manual) { const [k, id] = rw.dataset.redraw.split('|'); const s = M[k]; const c = secById(id);
      const ids = await pickCards({ ...s, deck: s.deck.filter(x => x !== id) }, L(`${c.name} ersetzen`, `Replace ${c.name}`), 1); if (!ids.length) return;
      s.active = s.active.filter(x => x !== id); if (redrawDiscards(c)) s.done.push(id); takeCards(s, ids); if (!redrawDiscards(c)) s.deck.push(id);
      addLog('card', L(`${nm(k)}: ${c.name} ${redrawDiscards(c) ? 'abgeworfen' : 'zurückgemischt'} → ${secById(ids[0]).name} (gratis)`, `${nm(k)}: ${c.name} ${redrawDiscards(c) ? 'discarded' : 'shuffled back'} → ${secById(ids[0]).name} (free)`), k); save(); return keepY(); }
    if (rw) { const [k, id] = rw.dataset.redraw.split('|'); const s = M[k]; const c0 = secById(id); s.active = s.active.filter(x => x !== id); const m = []; drawCards(s, m); if (redrawDiscards(c0)) s.done.push(id); else s.deck.push(id); addLog('card', L(`${nm(k)}: ${secById(id).name} ${redrawDiscards(c0) ? 'abgeworfen' : 'zurückgemischt'}, neu gezogen → ${secById(s.active[s.active.length - 1]) ? secById(s.active[s.active.length - 1]).name : '–'}`, `${nm(k)}: ${secById(id).name} redrawn → ${secById(s.active[s.active.length - 1]) ? secById(s.active[s.active.length - 1]).name : '–'}`), k); save(); m.forEach(x => toast(x)); return keepY(); }
    const dr = q('[data-draw]'); if (dr) { const s = M[dr.dataset.draw]; const m = []; const left = Math.max(0, 2 - drawnIn(s, M.round)); const before = s.active.length; drawCards(s, m, left); s.drawn = { ...(s.drawn || {}), [M.round]: drawnIn(s, M.round) + (s.active.length - before) }; const dk = dr.dataset.draw; if (s.active.length > before) addLog('card', L(`${nm(dk)}: gezogen – ${s.active.slice(before).map(x => secById(x).name).join(', ')}`, `${nm(dk)}: drew – ${s.active.slice(before).map(x => secById(x).name).join(', ')}`), dk); save(); m.forEach(x => toast(x)); if (navigator.vibrate) navigator.vibrate(20); return keepY(); }
    const md = q('[data-mode]'); if (md) { const [k, mode] = md.dataset.mode.split('|'); const s = M[k]; if (s.mode === mode) return;
      if (s.sec.length && !(await modal(L('Modus wechseln', 'Switch mode'), `<p>${esc(L('Bisher gewertete Sekundärpunkte bleiben, die Karten werden zurückgesetzt.', 'Secondary VP scored so far stay, the cards are reset.'))}</p>`, { submit: L('Wechseln', 'Switch') }))) return;
      s.mode = mode; s.deck = SECONDARIES.map(x => x.id); s.active = []; s.done = []; if (M.started) addLog('edit', L(`${nm(k)}: Secondary-Modus → ${mode === 'fixed' ? 'Fest' : 'Taktisch'}`, `${nm(k)}: secondary mode → ${mode}`), k); save(); return keepY(); }
    const cp = q('[data-cp]'); if (cp) { const [k, d] = cp.dataset.cp.split('|'); const was = M[k].cp; M[k].cp = Math.max(0, was + +d); if (M[k].cp !== was) addLog('cp', `${nm(k)}: CP ${+d > 0 ? '+' : '−'}1 → ${M[k].cp}`, k); save(); return keepY(); }
    const un = q('[data-undo]'); if (un) { const [k, f, i] = un.dataset.undo.split('|'); const s = M[k]; const e2 = s[f][+i]; if (e2) touchRound(e2.r, L(`${nm(k)}: Wertung gelöscht – ${f === 'sec' ? secById(e2.card).name : 'Primary'} (−${e2.vp} VP)`, `${nm(k)}: score removed – ${f === 'sec' ? secById(e2.card).name : 'primary'} (−${e2.vp} VP)`)); s[f].splice(+i, 1);
      if (e2) { const what = f === 'sec' ? secById(e2.card).name : `Primary – ${lab(PRIMARY[primaryOf(k)][e2.i] || ['?', '?'])}`; addLog('edit', L(`${nm(k)}: Wertung gelöscht – ${what} (−${e2.vp} VP, Runde ${e2.r})`, `${nm(k)}: score removed – ${what} (−${e2.vp} VP, round ${e2.r})`), k); }
      if (f === 'sec' && e2 && e2.from === 'active' && s.mode === 'tactical' && s.done.includes(e2.card)) { s.done = s.done.filter(x => x !== e2.card); s.active.push(e2.card); }
      save(); return keepY(); }
    if (q('[data-newgame]')) return newGameDialog();
    if (q('[data-finish]')) return finishGame();
    if (q('[data-games]')) { LIST = true; GAMES = null; setActive(null); missions(el); return scrollTo(0, 0); }
    if (q('[data-showdone]')) { SHOW_DONE = !SHOW_DONE; return keepY(); }
    const gd = q('[data-gdel]'); if (gd) { const g = (GAMES || []).find(x => x.token === gd.dataset.gdel); if (!g) return; const st = g.state || {}, a = st.a || {}, b = st.b || {};
      if (!(await modal(L('Spiel löschen', 'Delete game'), `<p>${esc(metaLine(g.meta) || kindName('Casual'))}<br><b>${esc(a.name || '–')} ${esc(a.army || '')}</b> vs <b>${esc(b.name || '–')} ${esc(b.army || '')}</b></p><p class="mute small">${esc(L('Das Spiel mit Punkten, Karten und Log wird gelöscht. Ein verbundener Gegner verliert den Zugang.', 'The game with score, cards and log is deleted. A connected opponent loses access.'))}</p>`, { submit: L('Löschen', 'Delete'), danger: true }))) return;
      try { await db.rpc('mg_delete', { p_token: g.token }); if (M && M.share === g.token) { stopShare(); delete M.share; store(M); } await loadGames(); toast(L('Spiel gelöscht', 'Game deleted')); } catch (e) { toast(e.message, true); } return keepY(); }
    const gm = q('[data-game]'); if (gm) { const g = (GAMES || []).find(x => x.token === gm.dataset.game); if (!g) return;
      if (!g.done) return openGame(g.token, g);
      const re = await modal(L('Abgeschlossenes Spiel', 'Finished game'), gameDetailHtml(g.state || {}, g.meta), { submit: L('Wieder öffnen', 'Reopen'), wide: true });
      if (re) { try { await db.rpc('mg_finish', { p_token: g.token, p_done: false }); await loadGames(); await openGame(g.token); } catch (e) { toast(e.message, true); } } return; }
    if (q('[data-save]')) return saveGame();
  };
  el.onchange = e => {
    if (e.target.matches('[data-min]')) { M.minutes = Math.max(5, Math.min(300, +e.target.value || 90)); save(); return refresh(); }
    const fx = e.target.closest('[data-fix]'); if (fx) { const [k, i] = fx.dataset.fix.split('|'); M[k].fixed[+i] = fx.value || ''; save(); return keepY(); }
    const sd = e.target.closest('[data-side]'); if (!sd) return; const s = M[sd.dataset.side]; const f = e.target.dataset.f; if (!f) return;
    if (f === 'painted') { s.painted = e.target.checked; if (M.started) addLog('edit', `${nm(sd.dataset.side)}: ${L('Bemalt', 'Painted')} ${s.painted ? '+10' : '−10'} VP`, sd.dataset.side); } else s[f] = e.target.value.trim();
    save(); if (f === 'painted') keepY();
  };
}
// ---------- connect the opponent: account invite and/or QR code with the game link
async function shareDialog(el) {
  if (SH && SH.guest) { await modal(L('Geteiltes Spiel', 'Shared game'), `<p>${esc(L('Du bist mit dem Spiel verbunden. Änderungen siehst du beide sofort.', 'You are connected to this game. Both of you see every change right away.'))}</p>`, { submit: 'OK', single: true }); return; }
  if (!SH) { await resume(); if (!SH) { toast(L('Keine Verbindung zum Server – das Spiel läuft gerade nur auf diesem Gerät.', 'No connection to the server – the game currently runs on this device only.'), true); return; } }
  if (!M.linked) { M.linked = true; save(); }
  let people = []; try { people = await db.rpc('mg_people'); } catch (_) {}
  const url = shareUrl(SH.token); let svg = '';
  try { const q = qrcode(0, 'M'); q.addData(url); q.make(); svg = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); } catch (_) {}
  const r = await modal(L('Gegner verbinden', 'Connect opponent'), `<div class="ms2-qr">${svg}</div><p class="ms2-qr-t">${esc(L('Gegner scannt den Code mit der Handykamera – oder Link schicken:', 'Your opponent scans the code with their phone camera – or send the link:'))}</p>
    <div class="ms2-qr-l"><input readonly value="${esc(url)}" onclick="this.select()"><button type="button" class="btn ghost sm" data-copylink>${esc(L('Kopieren', 'Copy'))}</button></div>
    <label>${esc(L('Gegner mit Konto einladen (optional)', 'Invite an opponent with an account (optional)'))}<select data-guest><option value="">–</option>${people.map(p => `<option value="${esc(p.id)}"${SH.names && SH.names.b === p.name ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
    <p class="mute small">${esc(L('Mit Konto sieht er die Einladung unter Apps. „Verbindung trennen“ macht den Link ungültig – dein Spiel bleibt am Konto.', 'With an account the invite shows up under Apps. “Disconnect” makes the link invalid – your game stays on your account.'))}</p>`, { submit: L('Verbindung trennen', 'Disconnect'), danger: true,
    onOpen: f => { const g = f.querySelector('[data-guest]'); if (g) g.onchange = async () => { try { await db.rpc('mg_invite', { p_token: SH.token, p_guest: g.value || null }); toast(g.value ? L('Eingeladen', 'Invited') : L('Einladung entfernt', 'Invite removed')); } catch (e) { toast(e.message, true); } };
      const b = f.querySelector('[data-copylink]'); if (b) b.onclick = async () => { try { await navigator.clipboard.writeText(url); toast(L('Link kopiert', 'Link copied')); } catch (_) { toast(L('Bitte Link markieren und kopieren.', 'Please select and copy the link.'), true); } }; } });
  if (r) { try { const nt = await db.rpc('mg_rotate', { p_token: SH.token }); SH.token = nt; M.share = nt; } catch (e) { toast(e.message, true); return; } M.linked = false; save(); toast(L('Verbindung getrennt – der alte Link gilt nicht mehr', 'Disconnected – the old link no longer works')); missions(el); }
  else if (SH && SH.later) { SH.later = false; rerender(); }
}
// full-screen terrain view; the picture is turned back against the phone's rotation so it stays aligned with the table
function terrainDialog() {
  const l = lays().find(x => x.n === M.layout); if (!l) return;
  const dn = id => (DISPOSITIONS.find(d => d[0] === id) || [, ''])[1];
  const ov = document.createElement('div'); ov.className = 'tv-full'; ov.setAttribute('role', 'dialog');
  // since EC 1.4 GDM gives a base picture plus transparent overlays (measurements, area letters) that are laid on top
  ov.innerHTML = `<div class="tv-bar"><b>Layout ${l.n}</b><label class="tv-meas"><input type="checkbox" data-tg="meas" checked><span>${esc(L('Maße', 'Measurements'))}</span></label>${l.ov && l.labels ? `<label class="tv-meas"><input type="checkbox" data-tg="lab"><span>${esc(L('Bereiche', 'Areas'))}</span></label>` : ''}<button type="button" class="tv-x" aria-label="${esc(L('Schließen', 'Close'))}">✕</button></div>
    <div class="tv-stage">${l.ov ? `<div class="tv-pic"><img src="${l.img}" alt="Layout ${l.n}"><img class="tv-ov" data-ov="meas" src="${l.meas}" alt=""><img class="tv-ov" data-ov="lab" src="${l.labels || ''}" alt="" hidden></div>` : `<img src="${l.meas}" alt="Layout ${l.n}">`}</div>
    <div class="tv-foot">${esc(`${M.a.name}: ${dn(M.a.disp)} · ${M.b.name}: ${dn(M.b.disp)}`)} · Layouts: GDM 2026 · Battlemaster</div>`;
  document.body.appendChild(ov); document.body.classList.add('tv-on');
  const img = ov.querySelector('img'), stage = ov.querySelector('.tv-stage'), pic = ov.querySelector('.tv-pic') || img;
  const angle = () => { const a = screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : (typeof window.orientation === 'number' ? window.orientation : 0); return ((a % 360) + 360) % 360; };
  const base = angle(); // the orientation when the view was opened is "upright"
  const fit = () => { const d = (angle() - base + 360) % 360; const side = d === 90 || d === 270; const w = stage.clientWidth, h = stage.clientHeight;
    img.style.maxWidth = (side ? h : w) + 'px'; img.style.maxHeight = (side ? w : h) + 'px'; pic.style.transform = `rotate(${-d}deg)`; };
  const onRot = () => setTimeout(fit, 120);
  ov.querySelectorAll('[data-tg]').forEach(i => { i.onchange = () => { if (!l.ov) { img.src = i.checked ? l.meas : l.img; return; } const o = ov.querySelector(`[data-ov="${i.dataset.tg}"]`); if (o) o.hidden = !i.checked; }; });
  const close = () => { window.removeEventListener('resize', onRot); window.removeEventListener('orientationchange', onRot); if (screen.orientation) screen.orientation.removeEventListener('change', onRot); ov.remove(); document.body.classList.remove('tv-on'); };
  ov.querySelector('.tv-x').onclick = close;
  window.addEventListener('resize', onRot); window.addEventListener('orientationchange', onRot); if (screen.orientation) screen.orientation.addEventListener('change', onRot);
  img.onload = fit; fit();
}
// ---------- army lists beside the game: on wide screens left (side a) and right (side b), on phones a swipe to the left /
// right of the game screen. Each side picks one of the lists saved in their own account (list builder); a copy of it
// travels with the game state, so both devices see both lists.
const LV = {}; const LVTAB = { a: 'units', b: 'units' }; const LVOPEN = new Set(); let MYL = null, LVI = 1; // phone: 0 = list a, 1 = game, 2 = list b
function lvGo(w, i) { LVI = Math.max(0, Math.min(2, i)); w.style.setProperty('--i', LVI); w.querySelectorAll(':scope > *').forEach((c, n) => c.classList.toggle('lv-off', n !== LVI));
  // only scroll up when the top of the panel is out of sight (no extra jump after every swipe)
  if (innerWidth < 1100) { const hdr = (document.querySelector('.top') || {}).offsetHeight || 0; const top = w.getBoundingClientRect().top + scrollY - hdr - 8; if (scrollY > top) scrollTo({ top, behavior: 'smooth' }); } }
const lvKey = k => { const x = M[k] && M[k].lst; return x ? JSON.stringify([x.faction, x.at || x.name]) : ''; };
function lvAside(k) { return `<aside class="ms2-lv" data-side="${k}"><div class="ms2-lv-in" data-lvfill="${k}"></div></aside>`; }
async function lvFill(el) {
  const w = el.querySelector('.ms2-wrap'); if (!w) return;
  if (!w.dataset.x) { w.dataset.x = '1'; lvGo(w, LVI);
    // the panels follow the finger and snap to the next one (or back) when let go; a little resistance at both ends
    swipe(w, { enabled: () => innerWidth < 1100,
      move: dx => { const edge = (LVI === 0 && dx > 0) || (LVI === 2 && dx < 0); w.classList.add('drag'); w.querySelectorAll(':scope > .lv-off').forEach(c => c.classList.remove('lv-off')); w.style.transform = `translate3d(calc(${-LVI * 33.3333}% + ${edge ? dx / 3 : dx}px),0,0)`; },
      end: (dx, go) => { w.classList.remove('drag'); w.style.transform = ''; lvGo(w, go ? LVI + (dx < 0 ? 1 : -1) : LVI); } }); }
  for (const k of ['a', 'b']) {
    const box = w.querySelector(`[data-lvfill="${k}"]`); if (!box) continue; const x = M[k].lst; const who = esc(M[k].name || (k === 'a' ? L('Spieler A', 'Player A') : L('Spieler B', 'Player B')));
    const back = `<button type="button" class="ms2-lv-back" data-lvgo="g">${k === 'a' ? '' : '‹ '}${esc(L('Zum Spiel', 'To the game'))}${k === 'a' ? ' ›' : ''}</button>`;
    if (!x) { box.innerHTML = back + `<div class="ms2-lv-h"><b>${who}</b><small>${esc(L('Keine Armeeliste', 'No army list'))}</small></div><p class="mute small">${esc(L('Eine Liste aus dem List Builder deines Kontos auswählen – sie ist dann für beide Seiten sichtbar.', 'Pick a list from the list builder in your account – both sides can then see it.'))}</p><button type="button" class="btn primary sm" data-lvpick="${k}">${esc(L('Liste wählen', 'Choose list'))}</button>`; continue; }
    const key = lvKey(k); if (!LV[key]) { box.innerHTML = `<p class="mute small">${esc(L('Lädt …', 'Loading …'))}</p>`; try { LV[key] = lvParts(await loadList({ name: x.name, faction: x.faction, data: x.data })); } catch (e) { box.innerHTML = `<p class="err small">${esc(e.message)}</p>`; continue; } }
    const P = LV[key]; const tab = LVTAB[k];
    box.innerHTML = back + `<div class="ms2-lv-h"><b>${esc(P.title)}</b><small>${who} · ${esc(P.sub)}</small><button type="button" class="icon xs" data-lvpick="${k}" title="${esc(L('Andere Liste', 'Other list'))}" aria-label="${esc(L('Andere Liste', 'Other list'))}">⇄</button></div>
      <div class="seg ms2-lv-tabs" role="tablist">${[['units', L('Einheiten', 'Units')], ['rules', L('Regeln', 'Rules')], ['strats', 'Stratagems']].map(([t, n]) => `<button type="button" role="tab" data-lvtab="${k}|${t}" aria-selected="${tab === t}">${esc(n)}</button>`).join('')}</div>
      <div class="lv ms2-lv-body">${tab === 'units' ? P.units.map(u => { const id = k + ':' + u.uid; const open = LVOPEN.has(id);
        return `<div class="ms2-lvu${open ? ' open' : ''}" data-g="${esc(u.group)}"><button type="button" class="ms2-lvu-h" data-lvu="${esc(id)}" aria-expanded="${open}"><span>${esc(u.name)}${u.size > 1 ? ` <small>×${u.size}</small>` : ''}${u.warlord ? ' <small class="wl">WL</small>' : ''}${u.enh ? ` <small>· ${esc(u.enh)}</small>` : ''}</span><b>${u.pts}</b></button>${open ? u.html : ''}</div>`; }).join('') : tab === 'rules' ? P.rules : P.strats}</div>`;
  }
  if (innerWidth < 1100) { const nav = el.querySelector('.ms2-lvnav'); if (!nav) { const g = w.querySelector('.ms2'); g.insertAdjacentHTML('afterbegin', `<div class="ms2-lvnav"><button type="button" data-lvgo="a">‹ ${esc(L('Liste', 'List'))} ${esc(M.a.name || 'A')}</button><button type="button" data-lvgo="b">${esc(L('Liste', 'List'))} ${esc(M.b.name || 'B')} ›</button></div>`); } }
}
async function lvPick(k, el) {
  if (!MYL) MYL = await myLists();
  if (!MYL.length) return toast(L('In deinem Konto ist keine Liste gespeichert (List Builder).', 'No list saved in your account (list builder).'), true);
  const v = await modal(L('Armeeliste wählen', 'Choose army list'), `<label>${esc(M[k].name || k)}<select name="id">${MYL.map(r => `<option value="${r.id}">${esc(r.name)} · ${r.points} ${esc(L('Pkt', 'pts'))}</option>`).join('')}</select></label>${M[k].lst ? `<label class="lb-chk"><input type="checkbox" name="off"><span>${esc(L('Liste entfernen', 'Remove list'))}</span></label>` : ''}`, { submit: L('Übernehmen', 'Use') });
  if (!v) return; if (v.off) M[k].lst = null; else { const r = MYL.find(x => x.id === +v.id); if (!r) return; M[k].lst = { id: r.id, name: r.name, faction: r.faction, data: r.data, at: r.updated_at }; }
  save(); lvFill(el);
}
function bigClock() {
  const half = k => { const s = M[k]; const run = M.active === k;
    return `<button type="button" class="scb-half scb-${k}${run ? ' on' : ''}${M.active && !run ? ' wait' : ''}" data-clock="${k}"><span class="scb-who">${esc(s.name || '–')}${s.army ? ` · ${esc(s.army)}` : ''}</span><span class="num scb-time" data-time="${k}">${clockTxt(k)}</span><span class="scb-pts"><b class="num">${total(s)}</b> ${esc(L('Pkt', 'pts'))} · CP ${s.cp}</span></button>`; };
  return `<div class="scb" role="dialog">${half('b')}<div class="scb-mid"><span class="scb-round">${esc(L('Runde', 'Round'))} ${M.round}</span><button type="button" class="scb-btn" data-pause aria-label="Pause">${M.active ? '❚❚' : '▶'}</button><button type="button" class="scb-btn" data-small aria-label="${esc(L('Zurück', 'Back'))}">${SMALL}</button></div>${half('a')}</div>`;
}
async function saveGame() {
  if (!state.session) { toast(L('Zum Speichern bitte anmelden.', 'Please sign in to save.'), true); return; }
  const a = M.a, b = M.b;
  if (!a.army || !b.army) { toast(L('Bitte beide Armeen eintragen.', 'Please enter both armies.'), true); return; }
  const pm = primaryOf('a');
  const ok = await modal(L('In Match History speichern', 'Save to match history'), `<p><b>${esc(a.army)}</b> ${total(a)} : ${total(b)} <b>${esc(b.army)}</b></p><p class="mute">${esc(L('Wird als freies Spiel mit heutigem Datum gespeichert.', 'Saved as a casual game with today\'s date.'))}</p>`, { submit: L('Speichern', 'Save') });
  if (!ok) return;
  const d = new Date(); const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const open = confOn() ? [1, 2, 3, 4, 5].filter(r => r <= (M.maxRound || M.round) && (!locked(r) || (M.req || {})[r])) : [];
  const note = [b.name && b.name !== L('Gegner', 'Opponent') ? `vs ${b.name}` : '', pm ? `${pm}` : '', open.length ? L(`nicht vollständig bestätigt (Runde ${open.join(', ')})`, `not fully confirmed (round ${open.join(', ')})`) : ''].filter(Boolean).join(' · ') || null;
  try { await db.insert('personal_games', { played_on: today, army: a.army, opp_army: b.army, my_score: total(a), opp_score: total(b), kind: 'Casual', event: null, notes: note, ...(DEMO ? { user_id: 'demo-user' } : {}) });
    toast(L('In Match History gespeichert', 'Saved to match history')); } catch (err) { toast(t('error') + ': ' + err.message, true); }
}

// ================= spectators (team only, read-only): one game live, or every running game of the team with team tournament rounds summed up
let watchT = null;
const ago = ts => { const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000)); return s < 60 ? L(`vor ${s} s`, `${s}s ago`) : s < 3600 ? L(`vor ${Math.round(s / 60)} min`, `${Math.round(s / 60)} min ago`) : L(`vor ${Math.round(s / 3600)} h`, `${Math.round(s / 3600)} h ago`); };
function withM(st, fn) { const keep = M; M = { ...fresh(), ...st }; try { return fn(); } finally { M = keep; } }
const liveTotals = st => withM(st, () => [total(M.a), total(M.b)]);
const liveClocks = st => withM(st, () => (M.minutes ? [clockTxt('a'), clockTxt('b'), M.active] : null));
function gpOf(a, b) { const d = a - b, x = Math.abs(d); const w = x <= 5 ? 10 : Math.min(20, 10 + Math.ceil((x - 5) / 5)); return d >= 0 ? [w, 20 - w] : [20 - w, w]; }
export async function watch(el, id) {
  clearInterval(watchT);
  const head = `<p class="eyebrow"><a href="#/watch">👁 ${esc(L('Live', 'Live'))}</a>${id ? '' : ''} · ${esc(L('nur lesen, für das Team', 'read-only, for the team'))}</p>`;
  const tick = async () => {
    if (!document.body.contains(el)) return clearInterval(watchT);
    if (id ? !location.hash.startsWith('#/watch/' + id) : location.hash !== '#/watch') return clearInterval(watchT);
    let html;
    try { html = id ? await one(+id) : await all(); } catch (e) { html = `<p class="err">${esc(e.message)}</p>`; }
    const y = scrollY; el.innerHTML = head + html; scrollTo(0, y);
  };
  el.innerHTML = head + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  await tick(); watchT = setInterval(() => { if (!document.hidden) tick(); }, id ? 4000 : 8000);
}
async function one(id) {
  const g = await db.rpc('mg_watch', { p_id: id });
  if (!g) return `<div class="empty">${esc(L('Dieses Spiel ist nicht (mehr) sichtbar.', 'This game is not visible (any more).'))}</div>`;
  const st = g.state || {}; const [ta, tb] = liveTotals(st); const ck = !g.done && liveClocks(st);
  return `<div class="wt-one"><header class="wt-h"><div><span class="ms2-kick">${esc(g.owner_name || '')}${g.meta && g.meta.kind ? ' · ' + esc(metaLine(g.meta)) : ''}</span>
      <h1 class="wt-score"><span>${esc((st.a || {}).name || '–')}</span><b class="num">${ta} : ${tb}</b><span>${esc((st.b || {}).name || '–')}</span></h1>
      <p class="mute small">${g.done ? esc(L('Beendet', 'Finished')) : `<span class="wt-dot"></span>${esc(L(`Runde ${st.round || 1}`, `Round ${st.round || 1}`))}`} · ${esc(L('aktualisiert', 'updated'))} ${esc(ago(g.updated_at))}</p></div>
      ${ck ? `<div class="wt-clk"><span class="${ck[2] === 'a' ? 'on' : ''}">${esc(ck[0])}</span><span class="${ck[2] === 'b' ? 'on' : ''}">${esc(ck[1])}</span></div>` : ''}</header>
    ${gameDetailHtml(st, g.meta)}</div>`;
}
async function all() {
  const rows = (await db.rpc('mg_live')) || [];
  if (!rows.length) return `<div class="empty">${esc(L('Gerade läuft kein Spiel im Team.', 'No team game running right now.'))}</div>`;
  const card = g => { const st = g.state || {}; const [ta, tb] = liveTotals(st);
    return `<a class="wt-card${g.done ? ' done' : ''}" href="#/watch/${g.id}"><span class="wt-k">${g.done ? esc(L('Beendet', 'Finished')) : `<span class="wt-dot"></span>${esc(L(`Runde ${st.round || 1}`, `Round ${st.round || 1}`))}`} · ${esc(g.owner_name || '')}</span>
      <b><span>${esc((st.a || {}).army || (st.a || {}).name || '–')}</span><span class="num">${ta} : ${tb}</span><span>${esc((st.b || {}).army || (st.b || {}).name || '–')}</span></b>
      <small class="mute">${esc(metaLine(g.meta) || kindName('Casual'))} · ${esc(ago(g.updated_at))}</small></a>`; };
  const rounds = new Map(), rest = [];
  for (const g of rows) { const m = g.meta || {}; if (m.kind === 'Team Tournament' && m.tround_id != null) { const k = m.tround_id; if (!rounds.has(k)) rounds.set(k, []); rounds.get(k).push(g); } else rest.push(g); }
  const roundHtml = ([k, gs]) => { let us = 0, them = 0; const m = gs[0].meta || {};
    for (const g of gs) { const [a, b] = liveTotals(g.state || {}); const p = gpOf(a, b); us += p[0]; them += p[1]; }
    return `<section class="wt-round"><header><div><span class="ms2-kick">${esc(L('Teamturnier', 'Team tournament'))}</span><h2>${esc(m.title || '')}${m.round ? ' · ' + esc(L(`Runde ${m.round}`, `Round ${m.round}`)) : ''}${m.opp_team ? ' · vs ' + esc(m.opp_team) : ''}</h2></div>
      <div class="wt-team"><b class="num">${us} : ${them}</b><small>${esc(L(`${gs.length} Tische · Stand nach Punktdifferenz (live)`, `${gs.length} tables · by point difference (live)`))}</small></div></header>
      <div class="wt-grid">${gs.sort((a, b) => ((a.meta || {}).slot ?? 99) - ((b.meta || {}).slot ?? 99)).map(card).join('')}</div></section>`; };
  return `<h1>${esc(L('Live im Team', 'Live in the team'))}</h1><p class="intro">${esc(L('Laufende Spiele der Teammitglieder – tippe auf ein Spiel für Punkte pro Runde, Karten und Log.', 'Running games of team members – tap a game for points per round, cards and log.'))}</p>
    ${[...rounds].map(roundHtml).join('')}${rest.length ? `<section class="wt-round"><div class="wt-grid">${rest.map(card).join('')}</div></section>` : ''}`;
}

// ================= team tournament rounds: a tracker game for every paired team member, and live scores for the round view
export async function roundGames(ev, rd, quiet) {
  const games = [];
  for (const p of rd.pairings || []) {
    if (p.t === '' || p.t == null) continue; const l = (ev.lineup || [])[p.o]; if (!l || !l.player_id) continue; const x = (rd.opp || [])[+p.t] || {};
    const st = { ...fresh(90), started: false };
    st.a.name = pname(l.player_id); st.a.army = l.faction || ''; st.a.disp = dispId(l.disposition);
    st.b.name = x.name || L('Gegner', 'Opponent'); st.b.army = x.faction || ''; st.b.disp = dispId(x.disposition);
    if (l.list && l.list.data) st.a.lst = { id: l.list.id, name: l.list.name, faction: l.list.faction, data: l.list.data, at: l.list.at }; // list submitted in the team event
    games.push({ player_id: l.player_id, state: st, meta: { kind: 'Team Tournament', tevent_id: ev.id, tround_id: rd.id, title: ev.title, round: rd.round_no, opp_team: rd.opp_name || '', slot: p.o } });
  }
  if (!games.length) return null;
  try { const r = await db.rpc('mg_round_games', { p_tround: rd.id, p_games: games });
    if (!quiet || r.created) toast(L(`Missions-Tracker: ${r.created} Spiele angelegt${r.updated ? `, ${r.updated} angepasst` : ''}${r.no_account ? ` · ${r.no_account} ohne Konto` : ''}.`, `Mission tracker: ${r.created} games created${r.updated ? `, ${r.updated} updated` : ''}${r.no_account ? ` · ${r.no_account} without account` : ''}.`));
    return r; } catch (e) { if (!quiet) toast(e.message, true); return null; }
}
export const liveScore = st => { st = st || {}; const [a, b] = liveTotals(st); return { a, b, round: st.round || 1, started: !!st.started }; };
