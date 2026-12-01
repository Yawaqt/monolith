// Mission tracker (admins, in test): score tracker + chess clock with the 11th edition mission deck –
// Primary Mission from both Force Dispositions, Tactical Secondary cards drawn at random per round (or Fixed),
// and every scoring condition as a button, so VP and the caps (15 per round, 45 each) are counted automatically.
import { db, DEMO } from './db.js?v=202612011318';
import { t, getLang } from './i18n.js?v=202612011318';
import { state, esc, opts, toast, modal } from './core.js?v=202612011318';
import { FACTIONS } from './data.js?v=202612011318';
import { DISPOSITIONS, MATRIX, PRIMARY, SECONDARIES, secById, allowed, P_ROUND, P_MAX, S_ROUND, S_MAX, FIXED_MAX } from './missions-data.js?v=202612011318';

const L = (de, en) => getLang() === 'de' ? de : en;
const lab = o => o[1]; // mission and card texts always in English, like the printed cards
const KEY = 'monolith.missions.v1';
const store = v => { try { if (v === undefined) return JSON.parse(localStorage.getItem(KEY) || 'null'); localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { return null; } };
const side = name => ({ name, army: '', disp: '', mode: 'tactical', fixed: [], cp: 0, painted: false, used: 0, prim: [], sec: [], deck: SECONDARIES.map(s => s.id), active: [], done: [], swapUsed: false });
const fresh = (min = 90) => ({ round: 1, minutes: min, a: side(L('Ich', 'Me')), b: side(L('Gegner', 'Opponent')), active: null, since: null, big: false });
let M = null, tick = null, wake = null;
const save = () => store(M);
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
function setActive(k) { const now = Date.now(); if (M.active && M.since) M[M.active].used += now - M.since; if (M.active) M.last = M.active; M.active = k; M.since = k ? now : null; save(); keepAwake(!!k); }
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
function enterFull() { const d = document.documentElement; try { if (fsEl()) return; const f = d.requestFullscreen || d.webkitRequestFullscreen; if (f) { const r = f.call(d, { navigationUI: 'hide' }); if (r && r.catch) r.catch(() => {}); } } catch (_) {} }
function exitFull() { try { if (!fsEl()) return; const f = document.exitFullscreen || document.webkitExitFullscreen; if (f) { const r = f.call(document); if (r && r.catch) r.catch(() => {}); } } catch (_) {} }
const BIG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const SMALL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';

// ---------- secondary deck: draw at random until two cards are active
const rnd = list => list[Math.floor(Math.random() * list.length)];
function drawCards(s, msgs) {
  let guard = 40;
  while (s.active.length < 2 && s.deck.length && guard--) {
    const id = rnd(s.deck); s.deck = s.deck.filter(x => x !== id); const c = secById(id);
    if (c.redraw === 'r1-must' && M.round === 1) { s.deck.push(id); if (s.deck.length === 1) break; msgs.push(L(`${c.name} wurde in Runde 1 gezogen und zurückgemischt.`, `${c.name} was drawn in round 1 and shuffled back.`)); continue; }
    s.active.push(id);
  }
}
const canRedraw = (s, c) => (c.redraw === 'r1-may' && M.round === 1) || c.redraw === 'target' || (c.redraw === 'plunder' && s.active.includes('plunder'));

const bar = (v, max) => `<span class="ms2-bar"><i style="width:${Math.min(100, Math.round(v / max * 100))}%"></i></span>`;
export function missions(el) {
  M = store() || fresh(); clearInterval(tick);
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
        <label><span>${esc(t('army'))}</span><input data-f="army" list="factions" maxlength="60" value="${esc(s.army)}" placeholder="${esc(L('Fraktion wählen …', 'Choose faction …'))}"></label></div>
      <span class="ms2-l">Force Disposition</span>
      <div class="ms2-disp">${DISPOSITIONS.map(([id, n]) => `<button type="button" data-disp="${k}|${id}" aria-pressed="${s.disp === id}">${esc(n)}</button>`).join('')}</div>
      <span class="ms2-l">${esc(L('Secondary Missions', 'Secondary missions'))}</span>
      <div class="seg ms2-mode" role="group"><button type="button" data-mode="${k}|tactical" aria-pressed="${s.mode === 'tactical'}">${esc(L('Taktisch', 'Tactical'))}</button><button type="button" data-mode="${k}|fixed" aria-pressed="${s.mode === 'fixed'}">${esc(L('Fest', 'Fixed'))}</button></div>
      <label class="ms2-paint"><input type="checkbox" data-f="painted"${s.painted ? ' checked' : ''}><span>${esc(L('Armee bemalt', 'Army painted'))} <b>+10</b></span></label></section>`; };
  const setupView = () => { const ready = M.a.disp && M.b.disp;
    const pmRow = k => `<div class="ms2-sv-pm"><span>${esc(M[k].name || '–')}</span><b>${esc(primaryOf(k) || '–')}</b></div>`;
    return `<div class="ms2 ms2-sv"><header class="ms2-sv-h"><span class="ms2-kick">${esc(L('Spiel vorbereiten', 'Game setup'))}</span><h2>${esc(M.started ? L('Setup bearbeiten', 'Edit setup') : L('Neues Spiel', 'New game'))}</h2></header>
      <div class="ms2-sv-grid">${player('a')}${player('b')}</div>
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
    return `<section class="ms2-card">${head(pm)}
      <div class="ms2-prog">${bar(primRound(s, r), P_ROUND)}<span>${esc(L('Gesamt', 'Total'))} <b class="num">${primTotal(s)}</b>/${P_MAX}${primRound(s, r) > P_ROUND ? ` · <em>${esc(L('Rundenlimit erreicht', 'round cap reached'))}</em>` : ''}</span></div>
      <div class="ms2-rows">${now.map(x => row(x, false)).join('') || `<p class="ms2-empty">${esc(L('In dieser Runde nichts zu werten.', 'Nothing to score this round.'))}</p>`}</div>
      ${r === 5 && end.length ? `<div class="ms2-sub">${esc(L('Am Spielende', 'End of battle'))}</div><div class="ms2-rows">${end.map(x => row(x, true)).join('')}</div>` : ''}
      ${got.length ? `<div class="ms2-chips">${got.map(e => `<span class="ms2-chip">${esc(lab(PRIMARY[pm][e.i] || ['?', '?']))} <b>+${e.vp}</b><button type="button" data-undo="${k}|prim|${s.prim.indexOf(e)}" aria-label="${esc(L('Rückgängig', 'Undo'))}">✕</button></span>`).join('')}</div>` : ''}</section>`; };
  // ---- secondary
  const card = (k, id, fixed) => { const s = M[k], c = secById(id);
    const opt = (o, i) => { const vp = fixed ? o[3] : o[2]; if (vp == null) return '';
      return o[4] ? `<div class="ms2-per"><span class="ms2-row-t">${esc(lab(o))} ${vpPill(vp, true)}</span><span class="ms2-cnt"><button type="button" data-cnt="${k}|${id}|${i}|-1" aria-label="−">−</button><b class="num" data-cv="${k}|${id}|${i}">1</b><button type="button" data-cnt="${k}|${id}|${i}|1" aria-label="+">+</button></span><button type="button" class="ms2-go" data-sec="${k}|${id}|${i}|per">${esc(L('Werten', 'Score'))}</button></div>`
        : `<button type="button" class="ms2-row light" data-sec="${k}|${id}|${i}|one"><span class="ms2-row-t">${esc(lab(o))}</span>${vpPill(vp)}</button>`; };
    return `<article class="ms2-sc${fixed ? ' fixed' : ''}"><div class="ms2-sc-h"><span class="ms2-sc-ico" aria-hidden="true">${fixed ? '📌' : '🎴'}</span><b>${esc(c.name)}</b>${fixed ? `<span class="ms2-sc-cap num">${fixedSum(s, id)}/${FIXED_MAX}</span>` : ''}</div>
      ${c.note ? `<p class="ms2-note">${esc(lab(c.note))}</p>` : ''}<div class="ms2-rows">${c.opts.map(opt).join('')}</div>
      ${fixed ? '' : `<div class="ms2-sc-a"><button type="button" data-discard="${k}|${id}">${esc(L('Abwerfen · +1 CP', 'Discard · +1 CP'))}</button><button type="button" data-swap="${k}|${id}"${s.swapUsed || s.cp < 1 ? ' disabled' : ''}>${esc(L('Tauschen · 1 CP', 'Swap · 1 CP'))}</button>${canRedraw(s, c) ? `<button type="button" data-redraw="${k}|${id}">${esc(L('Neu ziehen', 'Redraw'))}</button>` : ''}</div>`}</article>`; };
  const secondary = k => { const s = M[k]; const got = s.sec.filter(e => e.r === r);
    let body;
    if (s.mode === 'fixed') {
      const fx = SECONDARIES.filter(c => c.fixed);
      body = (s.fixed.filter(Boolean).length < 2 ? `<div class="ms2-fix">${[0, 1].map(i => `<select data-fix="${k}|${i}" aria-label="${esc(L('Feste Mission', 'Fixed mission'))} ${i + 1}"><option value="">${esc(L('Feste Mission', 'Fixed mission'))} ${i + 1} …</option>${fx.map(c => `<option value="${c.id}"${s.fixed[i] === c.id ? ' selected' : ''}${s.fixed[1 - i] === c.id ? ' disabled' : ''}>${esc(c.name)}</option>`).join('')}</select>`).join('')}</div>` : '')
        + s.fixed.filter(Boolean).map(id => card(k, id, true)).join('');
    } else {
      const can = s.active.length < 2 && s.deck.length;
      body = s.active.map(id => card(k, id, false)).join('') + (can ? `<button type="button" class="ms2-draw" data-draw="${k}"><span aria-hidden="true">🎴</span><b>${esc(s.active.length ? L('Zweite Karte ziehen', 'Draw second card') : L('Karten ziehen', 'Draw cards'))}</b><small>${esc(L(`${s.deck.length} im Stapel`, `${s.deck.length} in deck`))}</small></button>` : '');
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
    <p class="eyebrow ms2-eyebrow"><a href="#/apps">← ${esc(t('p_apps'))}</a> · ${esc(t('app_missions'))} <span class="tag">${esc(t('admin_test'))}</span></p>`;
  if (!M.started || M.setup) { M.big = false; document.body.classList.remove('sc-big-on'); el.innerHTML = eyebrow + setupView(); }
  else el.innerHTML = `${eyebrow}
    <div class="ms2">
    <div class="ms2-top"><div class="ms2-clocks">${clock('a')}<div class="ms2-mid"><button type="button" class="ms2-ctl" data-pause aria-label="Pause">${M.active ? '❚❚' : '▶'}</button><button type="button" class="ms2-ctl" data-big aria-label="${esc(L('Große Schachuhr', 'Big chess clock'))}">${BIG}</button></div>${clock('b')}</div>
      <div class="ms2-nav"><div class="seg ms2-who-sel" role="tablist">${['a', 'b'].map(k => `<button type="button" role="tab" data-view="${k}" aria-selected="${M.view === k}">${esc(M[k].name || '–')}</button>`).join('')}</div>
        <div class="ms2-round"><button type="button" data-rstep="-1" aria-label="${esc(L('Vorige Runde', 'Previous round'))}"${r <= 1 ? ' disabled' : ''}>‹</button><b>${esc(L('Runde', 'Round'))} ${r}</b><button type="button" data-rstep="1" aria-label="${esc(L('Nächste Runde', 'Next round'))}"${r >= 5 ? ' disabled' : ''}>›</button></div></div></div>
    <div class="ms2-panels">${panel('a')}${panel('b')}</div>
    <section class="ms2-card ms2-game"><div class="scroll"><table class="compact-stat"><thead><tr><th></th>${[1, 2, 3, 4, 5].map(n => `<th class="r${r === n ? ' cur' : ''}">R${n}</th>`).join('')}<th class="r">${esc(L('Ende', 'End'))}</th><th class="r">Σ</th></tr></thead><tbody>${trow(M.a)}${trow(M.b)}</tbody></table></div>
      <p class="mute small">${esc(L('Primär + Sekundär pro Runde (je max. 15). Max. 45 Primär, 45 Sekundär (feste Karte max. 20), +10 bemalt. Missionen: Chapter Approved 2026-27.', 'Primary + secondary per round (max 15 each). Max 45 primary, 45 secondary (fixed card max 20), +10 painted. Missions: Chapter Approved 2026-27.'))}</p>
      <div class="ms2-end"><button type="button" class="btn ghost" data-setup>${esc(L('Setup', 'Setup'))}</button>
        <button type="button" class="btn primary" data-save>${esc(L('In Match History speichern', 'Save to match history'))}</button><button type="button" class="btn ghost" data-newgame>${esc(L('Neues Spiel', 'New game'))}</button></div></section>
    </div>${M.big ? bigClock() : ''}`;
  document.body.classList.toggle('sc-big-on', !!M.big && M.started && !M.setup);
  const top = el.querySelector('.ms2-top'), hdr = document.querySelector('.top'); if (top && hdr) top.style.top = hdr.offsetHeight + 'px'; // stay below the site header
  const refresh = () => { if (!document.body.contains(el) || location.hash !== '#/missions') { document.body.classList.remove('sc-big-on'); return clearInterval(tick); } for (const k of ['a', 'b']) for (const n of el.querySelectorAll(`[data-time="${k}"]`)) { n.textContent = clockTxt(k); n.classList.toggle('over', M.minutes * 60000 - usedMs(k) < 0); } };
  tick = setInterval(refresh, 500); refresh(); if (M.active) keepAwake(true);
  const counts = {};
  const keepY = () => { const y = scrollY; missions(el); scrollTo(0, y); };
  el.onclick = async e => {
    const q = s => e.target.closest(s);
    const c = q('[data-clock]'); if (c) { const k = c.dataset.clock; const nk = M.active === k ? other(k) : k; setActive(nk); M.view = nk; save(); if (navigator.vibrate) navigator.vibrate(30); return keepY(); }
    const dp = q('[data-disp]'); if (dp) { const [k, id] = dp.dataset.disp.split('|'); const s = M[k]; if (s.disp === id) return;
      if ((M.a.prim.length || M.b.prim.length) && !(await modal(L('Disposition ändern', 'Change disposition'), `<p>${esc(L('Damit ändern sich die Primary Missions – bisher gewertete Primary-Punkte werden gelöscht.', 'This changes the Primary Missions – primary VP scored so far are cleared.'))}</p>`, { submit: L('Ändern', 'Change'), danger: true }))) return;
      M.a.prim = []; M.b.prim = []; s.disp = id; save(); return keepY(); }
    if (q('[data-start]')) { if (!(M.a.disp && M.b.disp)) return; M.started = true; M.setup = false; M.view = M.view || 'a'; save(); missions(el); return scrollTo(0, 0); }
    if (q('[data-setup]')) { setActive(null); M.setup = true; save(); missions(el); return scrollTo(0, 0); }
    if (q('[data-pause]')) { setActive(M.active ? null : (M.last || 'a')); return keepY(); }
    if (q('[data-big]')) { M.big = true; save(); enterFull(); keepAwake(true); return missions(el); }
    if (q('[data-small]')) { M.big = false; save(); exitFull(); if (!M.active) keepAwake(false); return missions(el); }
    const vw = q('[data-view]'); if (vw) { M.view = vw.dataset.view; save(); return keepY(); }
    const rs = q('[data-rstep]'); if (rs) { M.round = Math.max(1, Math.min(5, M.round + +rs.dataset.rstep)); save(); return keepY(); }
    const p = q('[data-prim]'); if (p) { const [k, i, end] = p.dataset.prim.split('|'); const s = M[k]; const o = PRIMARY[primaryOf(k)][+i];
      const n = s.prim.filter(x => x.r === r && x.i === +i && !!x.end === !!+end).length;
      if (!o[4] && n) s.prim = s.prim.filter(x => !(x.r === r && x.i === +i && !!x.end === !!+end)); // tap again = take back
      else s.prim.push({ r, i: +i, vp: o[2], ...(+end ? { end: true } : {}) });
      if (navigator.vibrate) navigator.vibrate(15); save(); return keepY(); }
    const cn = q('[data-cnt]'); if (cn) { const [k, id, i, d] = cn.dataset.cnt.split('|'); const key = k + '|' + id + '|' + i; counts[key] = Math.max(1, Math.min(10, (counts[key] || 1) + +d)); const v = el.querySelector(`[data-cv="${key}"]`); if (v) v.textContent = counts[key]; return; }
    const sc = q('[data-sec]'); if (sc) { const [k, id, i, kind] = sc.dataset.sec.split('|'); const s = M[k], cd = secById(id), o = cd.opts[+i]; const fixed = s.mode === 'fixed';
      let vp = (fixed ? o[3] : o[2]) * (kind === 'per' ? (counts[k + '|' + id + '|' + i] || 1) : 1);
      vp = fixed ? Math.max(0, Math.min(vp, FIXED_MAX - fixedSum(s, id))) : Math.min(cd.max, vp);
      if (!vp) { toast(L('Diese feste Mission hat schon 20 VP.', 'This fixed mission already has 20 VP.'), true); return; }
      s.sec.push({ r, card: id, vp, ...(fixed ? {} : { from: 'active' }) });
      if (!fixed) { s.active = s.active.filter(x => x !== id); s.done.push(id); }
      if (navigator.vibrate) navigator.vibrate(15); save(); toast(`${cd.name}: +${vp} VP`); return keepY(); }
    const dc = q('[data-discard]'); if (dc) { const [k, id] = dc.dataset.discard.split('|'); const s = M[k]; s.active = s.active.filter(x => x !== id); s.done.push(id); s.cp += 1; save(); return keepY(); }
    const sw = q('[data-swap]'); if (sw) { const [k, id] = sw.dataset.swap.split('|'); const s = M[k]; if (s.swapUsed || s.cp < 1) return; s.active = s.active.filter(x => x !== id); s.done.push(id); s.cp -= 1; s.swapUsed = true; const m = []; drawCards(s, m); save(); m.forEach(x => toast(x)); return keepY(); }
    const rw = q('[data-redraw]'); if (rw) { const [k, id] = rw.dataset.redraw.split('|'); const s = M[k]; s.active = s.active.filter(x => x !== id); const m = []; drawCards(s, m); s.deck.push(id); save(); m.forEach(x => toast(x)); return keepY(); }
    const dr = q('[data-draw]'); if (dr) { const s = M[dr.dataset.draw]; const m = []; drawCards(s, m); save(); m.forEach(x => toast(x)); if (navigator.vibrate) navigator.vibrate(20); return keepY(); }
    const md = q('[data-mode]'); if (md) { const [k, mode] = md.dataset.mode.split('|'); const s = M[k]; if (s.mode === mode) return;
      if (s.sec.length && !(await modal(L('Modus wechseln', 'Switch mode'), `<p>${esc(L('Bisher gewertete Sekundärpunkte bleiben, die Karten werden zurückgesetzt.', 'Secondary VP scored so far stay, the cards are reset.'))}</p>`, { submit: L('Wechseln', 'Switch') }))) return;
      s.mode = mode; s.deck = SECONDARIES.map(x => x.id); s.active = []; s.done = []; save(); return keepY(); }
    const cp = q('[data-cp]'); if (cp) { const [k, d] = cp.dataset.cp.split('|'); M[k].cp = Math.max(0, M[k].cp + +d); save(); return keepY(); }
    const un = q('[data-undo]'); if (un) { const [k, f, i] = un.dataset.undo.split('|'); const s = M[k]; const e2 = s[f][+i]; s[f].splice(+i, 1);
      if (f === 'sec' && e2 && e2.from === 'active' && s.mode === 'tactical' && s.done.includes(e2.card) && s.active.length < 2) { s.done = s.done.filter(x => x !== e2.card); s.active.push(e2.card); }
      save(); return keepY(); }
    if (q('[data-newgame]')) { if (!(await modal(L('Neues Spiel', 'New game'), `<p>${esc(L('Punkte, Karten und Uhr zurücksetzen?', 'Reset points, cards and clock?'))}</p>`, { submit: L('Zurücksetzen', 'Reset'), danger: true }))) return;
      setActive(null); const keep = [M.a.name, M.a.army, M.a.painted]; M = fresh(M.minutes); [M.a.name, M.a.army, M.a.painted] = keep; M.started = false; save(); missions(el); return scrollTo(0, 0); }
    if (q('[data-save]')) return saveGame();
  };
  el.onchange = e => {
    if (e.target.matches('[data-min]')) { M.minutes = Math.max(5, Math.min(300, +e.target.value || 90)); save(); return refresh(); }
    const fx = e.target.closest('[data-fix]'); if (fx) { const [k, i] = fx.dataset.fix.split('|'); M[k].fixed[+i] = fx.value || ''; save(); return keepY(); }
    const sd = e.target.closest('[data-side]'); if (!sd) return; const s = M[sd.dataset.side]; const f = e.target.dataset.f; if (!f) return;
    if (f === 'painted') s.painted = e.target.checked; else s[f] = e.target.value.trim();
    save(); if (f === 'painted') keepY();
  };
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
  const note = [b.name && b.name !== L('Gegner', 'Opponent') ? `vs ${b.name}` : '', pm ? `${pm}` : ''].filter(Boolean).join(' · ') || null;
  try { await db.insert('personal_games', { played_on: today, army: a.army, opp_army: b.army, my_score: total(a), opp_score: total(b), kind: 'Casual', event: null, notes: note, ...(DEMO ? { user_id: 'demo-user' } : {}) });
    toast(L('In Match History gespeichert', 'Saved to match history')); } catch (err) { toast(t('error') + ': ' + err.message, true); }
}
