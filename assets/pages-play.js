// Game mode for a saved army list (#/listbuilder/<id>/play): made for the phone at the table.
// One unit per card with its stats always visible, a phase bar that shows only what matters right now
// (ranged weapons in the shooting phase, melee in the fight phase, rules that mention the phase),
// stratagems for the phase with a CP counter, a models/wounds tracker and a search over everything.
// The game state (round, CP, losses, phase) stays in this browser per list; the screen is kept awake while open.
import { db } from './db.js?v=202701012022';
import { getLang } from './i18n.js?v=202701012022';
import { esc, toast, confirmBox } from './core.js?v=202701012022';
import { loadList, teams, teamCard, statRows, weaponRows, weaponTable, rulesHtml } from './lb-view.js?v=202701012022';
import { wargearAbs, GROUP_ORDER, SIZES } from './lb-core.js?v=202701012022';

const L = (de, en) => getLang() === 'de' ? de : en;
const PHASES = [
  ['all', L('Alle', 'All'), null],
  ['cmd', L('Befehl', 'Command'), /command phase|battle-?shock|command point|\bCP\b|start of (your|the) turn|start of (any|each|the) (battle )?round/i],
  ['move', L('Bewegung', 'Move'), /movement phase|\bmov(e|es|ed|ing)\b|advance|fall(s)? back|deep strike|scouts?\b|infiltrators|reserves|redeploy|set (it|them|this unit) up|teleport|fly\b/i],
  ['shoot', L('Schuss', 'Shoot'), /shooting phase|ranged|\bshoot|shot\b|hit roll|ballistic|lone operative|stealth|benefit of cover|indirect|overwatch/i],
  ['charge', L('Angriff', 'Charge'), /charge/i],
  ['fight', L('Nahkampf', 'Fight'), /fight phase|fights? first|melee|\bfight\b|pile.?in|consolidat|close combat/i]];
const PH = Object.fromEntries(PHASES.map(p => [p[0], p]));
let wake = null;
async function keepAwake(on) { try { if (on && 'wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } if (!on && wake) { await wake.release(); wake = null; } } catch (_) {} }

const KEY = id => 'monolith.play.' + id;
const loadState = id => { try { return JSON.parse(localStorage.getItem(KEY(id)) || 'null') || null; } catch (_) { return null; } };
const fresh = () => ({ round: 1, cp: 0, phase: 'all', tab: 'units', hp: {}, open: {}, used: {} });

export async function playView(el, id) {
  el.innerHTML = `<p class="mute" style="padding:20px">${esc(L('Lädt …', 'Loading …'))}</p>`;
  let ctx; try { const row = await db.get('lb_lists', { id: +id }); if (!row) throw new Error(L('Liste nicht gefunden.', 'List not found.')); ctx = await loadList(row); }
  catch (e) { el.innerHTML = `<p class="err" style="padding:20px">${esc(e.message)}</p><p style="padding:0 20px"><a class="btn ghost" href="#/listbuilder">← List Builder</a></p>`; return; }
  const S = Object.assign(fresh(), loadState(id) || {}); let q = '';
  const save = () => { try { localStorage.setItem(KEY(id), JSON.stringify(S)); } catch (_) {} };
  const rows = ctx.v.rows; const T = teams(rows);
  const order = new Map(GROUP_ORDER.map((g, i) => [g, i]));
  T.sort((a, b) => (order.get(a.r.c ? a.r.c.group : 'Other') ?? 9) - (order.get(b.r.c ? b.r.c.group : 'Other') ?? 9));
  const chosen = ctx.dets.filter(d => (ctx.list.dets || []).includes(d.n));
  const strats = chosen.flatMap(d => (d.st || []).map(s => ({ s, det: d.name })));
  const sz = SIZES[ctx.list.size] || SIZES.strike;

  // trackers: models for squads, wounds for single models
  const tracks = t => [t.r, ...t.guests].filter(r => r.c && r.c.ds).map(r => { const sr = statRows(r); const w = parseInt((sr[0] && sr[0].m[5]) || '1', 10) || 1;
    const multi = (r.u.size || 1) > 1; return { key: r.u.uid, name: r.c.name, max: multi ? r.u.size : w, unit: multi ? L('Modelle', 'models') : 'W' }; });
  const hp = tr => S.hp[tr.key] == null ? tr.max : S.hp[tr.key];
  const dead = t => tracks(t).every(tr => hp(tr) <= 0);
  const chip = (k, v) => `<span class="pl-c"><i>${k}</i>${esc(v)}</span>`;
  const statChips = r => statRows(r).map(({ label, m, inv, n }) => `<div class="pl-st">${statRows(r).length > 1 || n > 0 && false ? `<small>${n ? n + '× ' : ''}${esc(label)}</small>` : ''}${chip('M', m[1])}${chip('T', m[2])}${chip('Sv', m[3])}${inv ? chip('Inv', inv + '++') : ''}${chip('W', m[5])}${chip('Ld', m[6])}${chip('OC', m[7])}</div>`).join('');
  const abilities = r => { const ds = r.c.ds; return [...ds.ab.filter(a => a[1] !== 'Core' && a[2]).map(a => [a[0], a[2]]), ...wargearAbs(r.c, r.u), ...(r.enh && r.enh.tx ? [['Enhancement: ' + r.enh.n, r.enh.tx]] : [])]; };
  const hit = (re, t) => !re || re.test(t);
  const para = t => esc(t || '').replace(/\n/g, '<br>');

  function phaseBody(t) {
    const all = [t.r, ...t.guests].filter(r => r.c && r.c.ds); const re = PH[S.phase][2]; const out = [];
    const wr = weaponRows(all.map(r => ({ ds: r.c.ds, u: r.u, name: r.c.name })));
    if (S.phase === 'shoot') out.push(weaponTable(wr, 'R'));
    if (S.phase === 'fight') out.push(weaponTable(wr, 'M'));
    const ab = all.flatMap(r => abilities(r).filter(([n, tx]) => hit(re, n + ' ' + tx)).map(([n, tx]) => `<p class="lv-ab"><b>${esc(n)}</b>${all.length > 1 ? ` <em class="lv-who">${esc(r.c.name)}</em>` : ''} – ${para(tx)}</p>`));
    const core = [...new Set(all.flatMap(r => r.c.ds.ab.filter(a => a[1] === 'Core').map(a => a[0])))].filter(n => hit(re, n));
    if (core.length) out.push(`<p class="lv-core"><b>Core:</b> ${esc(core.join(', '))}</p>`);
    out.push(...ab);
    return out.filter(Boolean).join('');
  }
  function unitCard(t) {
    const all = [t.r, ...t.guests]; const name = all.map(r => r.c ? r.c.name : '?').join(' + '); const pts = all.reduce((a, r) => a + r.pts, 0);
    const isDead = dead(t); const open = S.phase === 'all' ? !!S.open[t.r.u.uid] : true;
    const body = S.phase === 'all' ? (open ? teamCard(all, rows) : '') : phaseBody(t);
    const trk = tracks(t).map(tr => `<div class="pl-trk${hp(tr) <= 0 ? ' z' : ''}"><span>${tracks(t).length > 1 ? esc(tr.name) : esc(tr.unit)}</span><button type="button" data-hp="${esc(tr.key)}|-1|${tr.max}" aria-label="−">−</button><b>${hp(tr)}<small>/${tr.max}</small></b><button type="button" data-hp="${esc(tr.key)}|1|${tr.max}" aria-label="+">+</button></div>`).join('');
    const search = (name + ' ' + all.map(r => r.c ? r.c.ds.kw.join(' ') + ' ' + abilities(r).map(a => a.join(' ')).join(' ') + ' ' + r.c.ds.w.map(w => w[0]).join(' ') : '').join(' ')).toLowerCase();
    if (q && !search.includes(q)) return '';
    const empty = S.phase !== 'all' && !body;
    return `<article class="pl-u${isDead ? ' dead' : ''}${empty ? ' quiet' : ''}" data-u="${esc(t.r.u.uid)}">
      <header data-toggle="${esc(t.r.u.uid)}"><h3>${esc(name)}${all.some(r => r.u.warlord) ? ' <span class="pl-wl">Warlord</span>' : ''}</h3><span class="pl-pts">${pts}</span>${S.phase === 'all' ? `<span class="pl-car">${open ? '▾' : '▸'}</span>` : ''}</header>
      ${all.filter(r => r.c && r.c.ds).map(r => `${all.length > 1 ? `<div class="pl-who">${esc(r.c.name)}${r.enh ? ` · <em>${esc(r.enh.n)}</em>` : ''}</div>` : r.enh ? `<div class="pl-who"><em>${esc(r.enh.n)}</em></div>` : ''}${statChips(r)}`).join('')}
      <div class="pl-trks">${trk}</div>
      ${body ? `<div class="pl-body">${body}</div>` : empty ? `<p class="pl-none">${esc(L('Nichts Besonderes in dieser Phase', 'Nothing special this phase'))}</p>` : ''}</article>`;
  }
  function stratCard({ s, det }) {
    const txt = (s.join(' ') + ' ' + det).toLowerCase(); if (q && !txt.includes(q)) return '';
    const re = PH[S.phase][2]; const anyPh = /any phase/i.test(s[3]);
    if (S.phase !== 'all' && !anyPh && !hit(re, s[3])) return '';
    const opp = /opponent's/i.test(s[3]); const cp = parseInt(s[2], 10) || 0; const used = S.used[s[0]] === S.round;
    return `<article class="pl-s${used ? ' used' : ''}"><header><b>${esc(s[0])}</b><span class="pl-cp">${esc(s[2])} CP</span></header>
      <p class="pl-s-t">${esc(s[1])}${opp ? ` · <b>${esc(L('Gegnerzug', 'Opponent’s turn'))}</b>` : ''}${anyPh ? ` · ${esc(L('jede Phase', 'any phase'))}` : ''} · ${esc(det)}</p>
      <p><b>${esc(L('Wann', 'When'))}:</b> ${para(s[3])}</p><p><b>${esc(L('Ziel', 'Target'))}:</b> ${para(s[4])}</p><p><b>${esc(L('Effekt', 'Effect'))}:</b> ${para(s[5])}</p>
      <button type="button" class="btn ${used ? 'ghost' : 'primary'} sm" data-use="${esc(s[0])}|${cp}"${used ? ' disabled' : ''}>${used ? esc(L('Diese Runde eingesetzt', 'Used this round')) : `${esc(L('Einsetzen', 'Use'))} (−${cp} CP)`}</button></article>`;
  }
  function body() {
    if (S.tab === 'strats') { const h = strats.map(stratCard).join(''); return h || `<p class="pl-empty">${esc(strats.length ? L('Keine Stratagems für diese Phase.', 'No stratagems for this phase.') : L('Keine Stratagems (kein Detachment gewählt).', 'No stratagems (no detachment chosen).'))}</p>`; }
    if (S.tab === 'rules') { const h = rulesHtml(ctx); const div = document.createElement('div'); div.innerHTML = h;
      if (q) [...div.querySelectorAll('section')].forEach(sec => { if (!sec.textContent.toLowerCase().includes(q)) sec.remove(); });
      return `<div class="pl-rules">${div.innerHTML || `<p class="pl-empty">${esc(L('Nichts gefunden.', 'Nothing found.'))}</p>`}</div>`; }
    const live = T.filter(t => !dead(t)), gone = T.filter(dead);
    const h = live.map(unitCard).join('') + (gone.length ? `<h4 class="pl-gh">${esc(L('Vernichtet', 'Destroyed'))}</h4>` + gone.map(unitCard).join('') : '');
    return h || `<p class="pl-empty">${esc(L('Nichts gefunden.', 'Nothing found.'))}</p>`;
  }
  function render() {
    const alive = T.filter(t => !dead(t)).length;
    el.innerHTML = `<div class="pl">
      <header class="pl-top"><a class="pl-back" href="#/listbuilder/${ctx.row.id}" aria-label="${esc(L('Zurück zur Liste', 'Back to the list'))}">←</a>
        <div class="pl-tt"><b>${esc(ctx.list.name)}</b><small>${esc(ctx.fac.name)} · ${ctx.v.pts}/${sz.pts} · ${alive}/${T.length} ${esc(L('Einheiten', 'units'))}</small></div>
        <div class="pl-ctr"><small>${esc(L('Runde', 'Round'))}</small><button type="button" data-rd="-1">−</button><b>${S.round}</b><button type="button" data-rd="1">+</button></div>
        <div class="pl-ctr cp"><small>CP</small><button type="button" data-cp="-1">−</button><b>${S.cp}</b><button type="button" data-cp="1">+</button></div>
        <button type="button" class="pl-menu" data-menu aria-label="${esc(L('Menü', 'Menu'))}">⋯</button></header>
      <nav class="pl-ph" aria-label="${esc(L('Phase', 'Phase'))}">${PHASES.map(([k, n]) => `<button type="button" data-ph="${k}" aria-pressed="${S.phase === k}">${esc(n)}</button>`).join('')}</nav>
      <div class="pl-q"><input type="search" data-q value="${esc(q)}" placeholder="${esc(L('Suchen: Einheit, Waffe, Regel …', 'Search: unit, weapon, rule …'))}" aria-label="${esc(L('Suchen', 'Search'))}"></div>
      <main class="pl-main">${body()}</main>
      <nav class="pl-tabs">${[['units', L('Einheiten', 'Units')], ['strats', 'Stratagems'], ['rules', L('Regeln', 'Rules')]].map(([k, n]) => `<button type="button" data-tab="${k}" aria-pressed="${S.tab === k}">${esc(n)}</button>`).join('')}</nav></div>`;
  }
  const rerender = () => { const y = window.scrollY; render(); window.scrollTo(0, y); };
  const refreshMain = () => { const m = el.querySelector('.pl-main'); if (m) m.innerHTML = body(); };
  render(); document.body.classList.add('pl-page'); keepAwake(true);
  const vis = () => { if (document.visibilityState === 'visible' && location.hash.endsWith('/play')) keepAwake(true); };
  document.addEventListener('visibilitychange', vis);
  const off = () => { if (!location.hash.endsWith('/play')) { document.body.classList.remove('pl-page'); keepAwake(false); document.removeEventListener('visibilitychange', vis); removeEventListener('hashchange', off); } };
  addEventListener('hashchange', off);

  el.oninput = e => { if (e.target.matches('[data-q]')) { q = e.target.value.trim().toLowerCase(); refreshMain(); } };
  el.onclick = async e => {
    const b = e.target.closest('button, header[data-toggle]'); if (!b) return;
    const d = b.dataset;
    if (d.ph) { S.phase = d.ph; if (S.tab === 'rules') S.tab = 'units'; save(); window.scrollTo(0, 0); return render(); }
    if (d.tab) { S.tab = d.tab; save(); window.scrollTo(0, 0); return render(); }
    if (d.rd) { S.round = Math.max(1, Math.min(5, S.round + +d.rd)); if (+d.rd > 0) { S.cp += 1; toast(L(`Runde ${S.round} · +1 CP`, `Round ${S.round} · +1 CP`)); } save(); return rerender(); }
    if (d.cp) { S.cp = Math.max(0, S.cp + +d.cp); save(); return rerender(); }
    if (d.hp) { const [k, dv, mx] = d.hp.split('|'); const cur = S.hp[k] == null ? +mx : S.hp[k]; S.hp[k] = Math.max(0, Math.min(+mx, cur + +dv)); save(); return rerender(); }
    if (d.use) { const [n, cp] = d.use.split('|'); if (S.cp < +cp) return toast(L('Zu wenig CP.', 'Not enough CP.'), true); S.cp -= +cp; S.used[n] = S.round; save(); toast(`${n}: −${cp} CP`); return rerender(); }
    if (d.toggle && S.phase === 'all') { S.open[d.toggle] = !S.open[d.toggle]; save(); return rerender(); }
    if (d.menu !== undefined) {
      const act = await confirmBox(L('Neues Spiel starten? Runde, CP und Verluste werden zurückgesetzt.', 'Start a new game? Round, CP and losses are reset.'), { title: L('Neues Spiel', 'New game'), submit: L('Neues Spiel', 'New game') });
      if (act) { const keep = { phase: S.phase, tab: S.tab, open: S.open }; Object.assign(S, fresh(), keep); save(); window.scrollTo(0, 0); render(); toast(L('Neues Spiel gestartet', 'New game started')); }
    }
  };
}
