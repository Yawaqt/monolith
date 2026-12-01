// Mission tracker (admins, in test): score tracker + chess clock with the 11th edition mission deck –
// Primary Mission from both Force Dispositions, Tactical Secondary cards drawn at random per round (or Fixed),
// and every scoring condition as a button, so VP and the caps (15 per round, 45 each) are counted automatically.
import { db, DEMO } from './db.js?v=202612011223';
import { t, getLang } from './i18n.js?v=202612011223';
import { state, esc, opts, toast, modal } from './core.js?v=202612011223';
import { FACTIONS } from './data.js?v=202612011223';
import { DISPOSITIONS, MATRIX, PRIMARY, SECONDARIES, secById, allowed, P_ROUND, P_MAX, S_ROUND, S_MAX, FIXED_MAX } from './missions-data.js?v=202612011223';

const L = (de, en) => getLang() === 'de' ? de : en;
const lab = o => L(o[0], o[1]);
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

export function missions(el) {
  M = store() || fresh(); clearInterval(tick);
  const ord = (k, i) => i + 1;
  const dispName = id => (DISPOSITIONS.find(d => d[0] === id) || [, '–'])[1];
  const clock = k => { const s = M[k];
    return `<button type="button" class="sc-clock${M.active === k ? ' on' : ''}" data-clock="${k}"><span class="sc-who">${esc(s.name || '–')}</span>
      <span class="num sc-time" data-time="${k}">${clockTxt(k)}</span><span class="sc-pts"><b class="num">${total(s)}</b> ${esc(L('Pkt', 'pts'))}</span></button>`; };
  const r = M.round;
  const primBlock = k => { const s = M[k], pm = primaryOf(k);
    if (!pm) return `<p class="ms-hint">${esc(L('Beide Force Dispositions wählen, dann erscheint die Primary Mission.', 'Choose both Force Dispositions to get the Primary Mission.'))}</p>`;
    const optsR = PRIMARY[pm].map((o, i) => [o, i]).filter(([o]) => o[3] !== 'end' && allowed(o[3], r));
    const optsE = PRIMARY[pm].map((o, i) => [o, i]).filter(([o]) => o[3] === 'end');
    const btn = ([o, i], end) => { const n = s.prim.filter(e => e.r === r && e.i === i && !!e.end === end).length;
      return `<button type="button" class="ms-opt${n ? ' hit' : ''}" data-prim="${k}|${i}|${end ? 1 : 0}"><span>${esc(lab(o))}</span><b class="num">+${o[2]}${o[4] ? ' ' + esc(L('je', 'ea')) : ''}</b>${n ? `<i class="num">${o[4] ? n + '×' : '✓'}</i>` : ''}</button>`; };
    const got = s.prim.filter(e => e.r === r);
    return `<div class="ms-mission"><span class="ms-tag">${esc(L('Primär', 'Primary'))}</span><b>${esc(pm)}</b></div>
      <div class="ms-opts">${optsR.map(x => btn(x, false)).join('') || `<p class="ms-hint">${esc(L('In dieser Runde nichts zu werten.', 'Nothing to score this round.'))}</p>`}</div>
      ${r === 5 && optsE.length ? `<div class="ms-sub">${esc(L('Spielende', 'End of battle'))}</div><div class="ms-opts">${optsE.map(x => btn(x, true)).join('')}</div>` : ''}
      ${got.length ? `<div class="ms-got">${got.map(e => `<span class="ms-chip">${esc(lab(PRIMARY[pm][e.i] || ['?', '?']))} <b class="num">+${e.vp}</b><button type="button" data-undo="${k}|prim|${s.prim.indexOf(e)}" aria-label="${esc(L('Rückgängig', 'Undo'))}">✕</button></span>`).join('')}</div>` : ''}
      <div class="ms-sum">${esc(L('Runde', 'Round'))} ${r}: <b class="num">${Math.min(P_ROUND, primRound(s, r))}</b>/${P_ROUND}${primRound(s, r) > P_ROUND ? ` <span class="ms-cap">${esc(L('Limit erreicht', 'cap reached'))}</span>` : ''} · ${esc(L('Gesamt', 'Total'))} <b class="num">${primTotal(s)}</b>/${P_MAX}</div>`; };
  const cardBox = (k, id, fixed) => { const s = M[k], c = secById(id);
    const opt = (o, i) => { const vp = fixed ? o[3] : o[2]; if (vp == null) return '';
      return o[4] ? `<div class="ms-per"><span>${esc(lab(o))} <b class="num">+${vp} ${esc(L('je', 'ea'))}</b></span><span class="ms-cnt"><button type="button" data-cnt="${k}|${id}|${i}|-1" aria-label="−">−</button><b class="num" data-cv="${k}|${id}|${i}">1</b><button type="button" data-cnt="${k}|${id}|${i}|1" aria-label="+">+</button></span><button type="button" class="btn primary sm" data-sec="${k}|${id}|${i}|per">${esc(L('Werten', 'Score'))}</button></div>`
        : `<button type="button" class="ms-opt" data-sec="${k}|${id}|${i}|one"><span>${esc(lab(o))}</span><b class="num">+${vp}</b></button>`; };
    return `<div class="ms-card${fixed ? ' fixed' : ''}"><div class="ms-card-h"><b>${esc(c.name)}</b>${fixed ? `<small class="num">${fixedSum(s, id)}/${FIXED_MAX}</small>` : ''}</div>
      ${c.note ? `<p class="ms-note">${esc(lab(c.note))}</p>` : ''}<div class="ms-opts">${c.opts.map(opt).join('')}</div>
      ${fixed ? '' : `<div class="ms-card-a"><button type="button" class="link" data-discard="${k}|${id}">${esc(L('Abwerfen (+1 CP)', 'Discard (+1 CP)'))}</button>
        <button type="button" class="link" data-swap="${k}|${id}"${s.swapUsed || s.cp < 1 ? ' disabled' : ''}>${esc(L('Tauschen (1 CP, 1×)', 'Swap (1 CP, once)'))}</button>
        ${canRedraw(s, c) ? `<button type="button" class="link" data-redraw="${k}|${id}">${esc(c.redraw === 'target' ? L('Neu ziehen (kein passendes Ziel)', 'Redraw (no valid target)') : c.redraw === 'plunder' ? L('Neu ziehen (Plunder aktiv)', 'Redraw (Plunder active)') : L('Neu ziehen (Runde 1)', 'Redraw (round 1)'))}</button>` : ''}</div>`}</div>`; };
  const secBlock = k => { const s = M[k];
    const got = s.sec.filter(e => e.r === r);
    const head = `<div class="ms-mission"><span class="ms-tag sec">${esc(L('Sekundär', 'Secondary'))}</span><div class="seg ms-mode" role="group"><button type="button" data-mode="${k}|tactical" aria-pressed="${s.mode === 'tactical'}">${esc(L('Taktisch', 'Tactical'))}</button><button type="button" data-mode="${k}|fixed" aria-pressed="${s.mode === 'fixed'}">${esc(L('Fest', 'Fixed'))}</button></div></div>`;
    let body;
    if (s.mode === 'fixed') {
      const fx = SECONDARIES.filter(c => c.fixed);
      body = `<div class="ms-fixsel">${[0, 1].map(i => `<select data-fix="${k}|${i}" aria-label="${esc(L('Feste Mission', 'Fixed mission'))} ${i + 1}"><option value="">${esc(L('Feste Mission wählen …', 'Choose fixed mission…'))}</option>${fx.map(c => `<option value="${c.id}"${s.fixed[i] === c.id ? ' selected' : ''}${s.fixed[1 - i] === c.id ? ' disabled' : ''}>${esc(c.name)}</option>`).join('')}</select>`).join('')}</div>
        ${s.fixed.filter(Boolean).map(id => cardBox(k, id, true)).join('')}`;
    } else {
      body = `<div class="ms-draw"><button type="button" class="btn primary" data-draw="${k}"${s.active.length >= 2 || !s.deck.length ? ' disabled' : ''}>🎴 ${esc(L('Karten ziehen', 'Draw cards'))}</button><small class="mute">${esc(L(`${s.deck.length} im Stapel · ${s.done.length} erledigt`, `${s.deck.length} in deck · ${s.done.length} done`))}</small></div>
        ${s.active.map(id => cardBox(k, id, false)).join('') || `<p class="ms-hint">${esc(L('Zu Beginn deiner Command Phase zwei Karten ziehen.', 'Draw two cards at the start of your Command phase.'))}</p>`}`;
    }
    return head + body + `${got.length ? `<div class="ms-got">${got.map(e => `<span class="ms-chip">${esc(secById(e.card).name)} <b class="num">+${e.vp}</b><button type="button" data-undo="${k}|sec|${s.sec.indexOf(e)}" aria-label="${esc(L('Rückgängig', 'Undo'))}">✕</button></span>`).join('')}</div>` : ''}
      <div class="ms-sum">${esc(L('Runde', 'Round'))} ${r}: <b class="num">${Math.min(S_ROUND, secRound(s, r))}</b>/${S_ROUND}${secRound(s, r) > S_ROUND ? ` <span class="ms-cap">${esc(L('Limit erreicht', 'cap reached'))}</span>` : ''} · ${esc(L('Gesamt', 'Total'))} <b class="num">${secTotal(s)}</b>/${S_MAX}</div>`; };
  const col = k => { const s = M[k];
    return `<section class="sc-col ms-col" data-side="${k}">
      <input class="sc-name" data-f="name" maxlength="30" value="${esc(s.name)}" aria-label="${esc(L('Name', 'Name'))}">
      <input class="sc-army" data-f="army" list="factions" maxlength="60" placeholder="${esc(t('army'))}" value="${esc(s.army)}">
      <label class="ms-disp"><span>Force Disposition</span><select data-f="disp"><option value="">–</option>${opts(DISPOSITIONS.map(d => [d[0], d[1]]), s.disp)}</select></label>
      <div class="ms-block">${primBlock(k)}</div>
      <div class="ms-block">${secBlock(k)}</div>
      <div class="ms-foot"><span>CP</span><span class="ms-cnt big"><button type="button" data-cp="${k}|-1" aria-label="−1">−</button><b class="num">${s.cp}</b><button type="button" data-cp="${k}|1" aria-label="+1">+</button></span>
        <label class="check"><input type="checkbox" data-f="painted"${s.painted ? ' checked' : ''}> ${esc(L('Bemalt +10', 'Painted +10'))}</label></div>
    </section>`; };
  const row = s => `<tr><td><b>${esc(s.name || '–')}</b></td>${[1, 2, 3, 4, 5].map(n => `<td class="r num${r === n ? ' cur' : ''}">${Math.min(P_ROUND, primRound(s, n))}+${Math.min(S_ROUND, secRound(s, n))}</td>`).join('')}<td class="r num">${sum(s.prim.filter(e => e.end))}</td><td class="r num"><b>${total(s)}</b></td></tr>`;
  el.innerHTML = `<datalist id="factions">${FACTIONS.map(f => `<option value="${esc(f)}">`).join('')}</datalist><p class="eyebrow"><a href="#/apps">← ${esc(t('p_apps'))}</a> · ${esc(t('app_missions'))} <span class="tag">${esc(t('admin_test'))}</span></p><div class="sc-app ms-app">
    <div class="sc-clocks">${clock('a')}<div class="sc-mid"><button type="button" class="sc-pause" data-pause aria-label="Pause">${M.active ? '❚❚' : '▶'}</button><button type="button" class="sc-pause" data-big aria-label="${esc(L('Große Schachuhr', 'Big chess clock'))}">${BIG}</button></div>${clock('b')}</div>
    <div class="sc-rounds seg" role="group" aria-label="${esc(L('Runde', 'Round'))}">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-round="${n}" aria-pressed="${r === n}">R${n}</button>`).join('')}</div>
    <div class="sc-grid">${col('a')}${col('b')}</div>
    <div class="card sc-table"><div class="scroll"><table class="compact-stat"><thead><tr><th></th>${[1, 2, 3, 4, 5].map(n => `<th class="r${r === n ? ' cur' : ''}">R${n}</th>`).join('')}<th class="r">${esc(L('Ende', 'End'))}</th><th class="r">Σ</th></tr></thead><tbody>${row(M.a)}${row(M.b)}</tbody></table></div>
      <p class="mute small">${esc(L('Primär + Sekundär pro Runde (je max. 15), „Ende“ = Primär am Spielende. Max. 45 Primär, 45 Sekundär (feste Karte max. 20), +10 bemalt. Missionen: Chapter Approved 2026-27.', 'Primary + secondary per round (max 15 each), “End” = end-of-battle primary. Max 45 primary, 45 secondary (fixed card max 20), +10 painted. Missions: Chapter Approved 2026-27.'))}</p></div>
    <div class="sc-end"><label class="sc-min">${esc(L('Minuten pro Spieler', 'Minutes per player'))}<input type="number" min="5" max="300" step="5" value="${M.minutes}" data-min></label>
      <div class="row-actions"><button type="button" class="btn primary" data-save>${esc(L('In Match History speichern', 'Save to match history'))}</button><button type="button" class="btn ghost" data-newgame>${esc(L('Neues Spiel', 'New game'))}</button></div></div>
  </div>${M.big ? bigClock() : ''}`;
  document.body.classList.toggle('sc-big-on', !!M.big);
  const refresh = () => { if (!document.body.contains(el) || location.hash !== '#/missions') { document.body.classList.remove('sc-big-on'); return clearInterval(tick); } for (const k of ['a', 'b']) for (const n of el.querySelectorAll(`[data-time="${k}"]`)) { n.textContent = clockTxt(k); n.classList.toggle('over', M.minutes * 60000 - usedMs(k) < 0); } };
  tick = setInterval(refresh, 500); refresh(); if (M.active) keepAwake(true);
  const counts = {};
  el.onclick = async e => {
    const q = s => e.target.closest(s);
    const c = q('[data-clock]'); if (c) { const k = c.dataset.clock; setActive(M.active === k ? other(k) : k); if (navigator.vibrate) navigator.vibrate(30); return missions(el); }
    if (q('[data-pause]')) { setActive(M.active ? null : (M.last || 'a')); return missions(el); }
    if (q('[data-big]')) { M.big = true; save(); enterFull(); keepAwake(true); return missions(el); }
    if (q('[data-small]')) { M.big = false; save(); exitFull(); if (!M.active) keepAwake(false); return missions(el); }
    const rd = q('[data-round]'); if (rd) { M.round = +rd.dataset.round; save(); return missions(el); }
    const p = q('[data-prim]'); if (p) { const [k, i, end] = p.dataset.prim.split('|'); const s = M[k]; const o = PRIMARY[primaryOf(k)][+i];
      const n = s.prim.filter(x => x.r === r && x.i === +i && !!x.end === !!+end).length;
      if (!o[4] && n) { s.prim = s.prim.filter(x => !(x.r === r && x.i === +i && !!x.end === !!+end)); } // tap again = take back
      else s.prim.push({ r, i: +i, vp: o[2], ...(+end ? { end: true } : {}) });
      save(); return missions(el); }
    const cn = q('[data-cnt]'); if (cn) { const [k, id, i, d] = cn.dataset.cnt.split('|'); const key = k + '|' + id + '|' + i; counts[key] = Math.max(1, Math.min(10, (counts[key] || 1) + +d)); const v = el.querySelector(`[data-cv="${key}"]`); if (v) v.textContent = counts[key]; return; }
    const sc = q('[data-sec]'); if (sc) { const [k, id, i, kind] = sc.dataset.sec.split('|'); const s = M[k], card = secById(id), o = card.opts[+i]; const fixed = s.mode === 'fixed';
      let vp = (fixed ? o[3] : o[2]) * (kind === 'per' ? (counts[k + '|' + id + '|' + i] || 1) : 1);
      if (!fixed) vp = Math.min(card.max, vp); else vp = Math.max(0, Math.min(vp, FIXED_MAX - fixedSum(s, id)));
      if (!vp) { toast(L('Diese feste Mission hat schon 20 VP.', 'This fixed mission already has 20 VP.'), true); return; }
      s.sec.push({ r, card: id, vp, ...(fixed ? {} : { from: 'active' }) });
      if (!fixed) { s.active = s.active.filter(x => x !== id); s.done.push(id); }
      save(); toast(`${card.name}: +${vp} VP`); return missions(el); }
    const dc = q('[data-discard]'); if (dc) { const [k, id] = dc.dataset.discard.split('|'); const s = M[k]; s.active = s.active.filter(x => x !== id); s.done.push(id); s.cp += 1; save(); return missions(el); }
    const sw = q('[data-swap]'); if (sw) { const [k, id] = sw.dataset.swap.split('|'); const s = M[k]; if (s.swapUsed || s.cp < 1) return; s.active = s.active.filter(x => x !== id); s.done.push(id); s.cp -= 1; s.swapUsed = true; const m = []; drawCards(s, m); save(); m.forEach(x => toast(x)); return missions(el); }
    const rw = q('[data-redraw]'); if (rw) { const [k, id] = rw.dataset.redraw.split('|'); const s = M[k]; s.active = s.active.filter(x => x !== id); const m = []; drawCards(s, m); s.deck.push(id); save(); m.forEach(x => toast(x)); return missions(el); }
    const dr = q('[data-draw]'); if (dr) { const s = M[dr.dataset.draw]; const m = []; drawCards(s, m); save(); m.forEach(x => toast(x)); if (navigator.vibrate) navigator.vibrate(20); return missions(el); }
    const md = q('[data-mode]'); if (md) { const [k, mode] = md.dataset.mode.split('|'); const s = M[k]; if (s.mode === mode) return;
      if (s.sec.length && !(await modal(L('Modus wechseln', 'Switch mode'), `<p>${esc(L('Bisher gewertete Sekundärpunkte bleiben, die Karten werden zurückgesetzt.', 'Secondary VP scored so far stay, the cards are reset.'))}</p>`, { submit: L('Wechseln', 'Switch') }))) return;
      s.mode = mode; s.deck = SECONDARIES.map(x => x.id); s.active = []; s.done = []; save(); return missions(el); }
    const cp = q('[data-cp]'); if (cp) { const [k, d] = cp.dataset.cp.split('|'); M[k].cp = Math.max(0, M[k].cp + +d); save(); return missions(el); }
    const un = q('[data-undo]'); if (un) { const [k, f, i] = un.dataset.undo.split('|'); const s = M[k]; const e2 = s[f][+i]; s[f].splice(+i, 1);
      if (f === 'sec' && e2 && e2.from === 'active' && s.mode === 'tactical' && s.done.includes(e2.card) && s.active.length < 2) { s.done = s.done.filter(x => x !== e2.card); s.active.push(e2.card); }
      save(); return missions(el); }
    if (q('[data-newgame]')) { if (!(await modal(L('Neues Spiel', 'New game'), `<p>${esc(L('Punkte, Karten und Uhr zurücksetzen?', 'Reset points, cards and clock?'))}</p>`, { submit: L('Zurücksetzen', 'Reset'), danger: true }))) return;
      setActive(null); const keep = [M.a.name, M.a.army, M.a.disp]; M = fresh(M.minutes); [M.a.name, M.a.army, M.a.disp] = keep; save(); return missions(el); }
    if (q('[data-save]')) return saveGame();
  };
  el.onchange = e => {
    if (e.target.matches('[data-min]')) { M.minutes = Math.max(5, Math.min(300, +e.target.value || 90)); save(); return refresh(); }
    const fx = e.target.closest('[data-fix]'); if (fx) { const [k, i] = fx.dataset.fix.split('|'); M[k].fixed[+i] = fx.value || ''; save(); return missions(el); }
    const sd = e.target.closest('[data-side]'); if (!sd) return; const s = M[sd.dataset.side]; const f = e.target.dataset.f; if (!f) return;
    if (f === 'painted') s.painted = e.target.checked; else s[f] = e.target.value.trim();
    save(); if (['name', 'disp', 'painted'].includes(f)) missions(el);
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
