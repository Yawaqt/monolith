// Matchup (admins, in test): two armies side by side – saved lists from the list builder or any faction with a detachment – and
// single units pinned against each other. Every pin simulates the attacker's weapons against the target unit (MathHammer engine)
// with the army, detachment, stratagem, enhancement, aura and datasheet rules that apply (IRONBUILT rule effects, CC BY-SA 4.0).
import { loadList } from './lb-view.js?v=202612252023';
import { db } from './db.js?v=202612252023';
import { getLang } from './i18n.js?v=202612252023';
import { esc, toast } from './core.js?v=202612252023';
import { kdcFactions } from './lb-core.js?v=202612252023';
import { buildPin, weaponList, members, SRC, modCount, dmodCount } from './mu-core.js?v=202612252023';
import { simulateUnit } from './mh-core.js?v=202612252023';
import { appHead, abar, swipe } from './ui.js?v=202612252023';

const L = (de, en) => getLang() === 'de' ? de : en;
const K = 'monolith.matchup.v1';
const uid = () => Math.random().toString(36).slice(2, 9);
const load = () => { try { return JSON.parse(localStorage.getItem(K)) || null; } catch (_) { return null; } };
let S = null; // { a: { src: 'l:12' | 'f:drukhari', det, units: [] }, b: {…}, pins: [], sel: null }
const keep = () => { try { const { sel, ...x } = S; localStorage.setItem(K, JSON.stringify(x)); } catch (_) {} };
let LISTS = [], FACS = [], SIDE = { a: null, b: null }, el0 = null, BUILT = '';
const BC = new Map();
async function buffs(id) { if (!BC.has(id)) { let v = { off: [], def: [] }; try { const r = await fetch(`assets/data/ib/buffs/${id}.json?b=${encodeURIComponent(BUILT)}`); if (r.ok) v = await r.json(); } catch (_) {} BC.set(id, v); } return BC.get(id); }

export async function matchup(el) {
  el0 = el; el.innerHTML = head() + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  S = { a: { src: '', det: '', units: [] }, b: { src: '', det: '', units: [] }, pins: [], ...(load() || {}), sel: null }; S.tab = S.pins.length ? 'p' : 'a';
  try { const [ls, ix] = await Promise.all([db.list('lb_lists', ['updated_at', 'desc']).catch(() => []), fetch('assets/data/ib/lb/index.json', { cache: 'no-cache' }).then(r => r.json())]);
    LISTS = ls || []; FACS = kdcFactions(ix); BUILT = ix.built_at || ''; } catch (e) { el.innerHTML = head() + `<p class="err">${esc(e.message)}</p>`; return; }
  if (!S.a.src && LISTS[0]) S.a.src = 'l:' + LISTS[0].id;
  await Promise.all(['a', 'b'].map(side));
  draw(); bind(el);
}
const head = () => appHead({ title: 'Matchup', items: [['Matchup']], tag: L('Test · nur Admins', 'Test · admins only'), intro: L('Zwei Armeen laden, Einheiten gegeneinander pinnen: erwarteter Schaden mit Armee-, Detachment- und Stratagem-Regeln, Enhancements und Auren.', 'Load two armies and pin units against each other: expected damage with army, detachment and stratagem rules, enhancements and auras.') });

// ---------- one side: a saved list, or a faction with a detachment and units picked here
async function side(k) {
  const x = S[k]; SIDE[k] = null; if (!x.src) return;
  try {
    let row;
    if (x.src.startsWith('l:')) { row = await db.get('lb_lists', { id: +x.src.slice(2) }); if (!row) { x.src = ''; return; } }
    else { const f = x.src.slice(2); row = { id: null, faction: f, name: (FACS.find(y => y.key === f) || {}).name || f, data: { size: 'strike', dets: x.det ? [x.det] : [], fd: '', units: x.units || [] } }; }
    const ctx = await loadList(row); const fid = ctx.fac.parent || ctx.fac.kdc;
    SIDE[k] = { ...ctx, rows: ctx.v.rows, buffs: await buffs(fid), name: row.name };
  } catch (e) { toast(e.message, true); }
}
const top = sd => sd.rows.filter(r => r.c && !(r.u.lead && sd.rows.some(x => x.u.uid === r.u.lead)));
const findRow = (k, u) => SIDE[k] && SIDE[k].rows.find(r => r.u.uid === u);
const label = (sd, r) => { const g = members(sd, r).slice(1).map(x => x.c.name); return `${r.c.name}${r.u.size > 1 ? ` (${r.u.size})` : ''}${g.length ? ' + ' + g.join(', ') : ''}`; };

function sideHtml(k) {
  const x = S[k], sd = SIDE[k]; const isFac = x.src.startsWith('f:');
  const src = `<select data-src="${k}" aria-label="${esc(L('Armee', 'Army'))}"><option value="">${esc(L('– Armee wählen –', '– choose army –'))}</option>
    ${LISTS.length ? `<optgroup label="${esc(L('Meine Listen', 'My lists'))}">${LISTS.map(l => `<option value="l:${l.id}"${x.src === 'l:' + l.id ? ' selected' : ''}>${esc(l.name)} · ${l.points}</option>`).join('')}</optgroup>` : ''}
    <optgroup label="${esc(L('Fraktion (Einheiten hier wählen)', 'Faction (pick units here)'))}">${FACS.map(f => `<option value="f:${f.key}"${x.src === 'f:' + f.key ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</optgroup></select>`;
  const sel = S.sel && S.sel.k !== k && findRow(S.sel.k, S.sel.u); const pick = sel ? `<p class="mu-pickt">${esc(L('Ziel wählen für', 'Choose the target for'))} <b>${esc(sel.c.name)}</b></p>` : '';
  if (!sd) return `<section class="mu-side" data-side="${k}"><h2>${k === 'a' ? L('Armee A', 'Army A') : L('Armee B', 'Army B')}</h2>${src}</section>`;
  const det = isFac ? `<select data-det="${k}"><option value="">${esc(L('– Detachment –', '– detachment –'))}</option>${sd.dets.map(d => `<option${x.det === d.n ? ' selected' : ''}>${esc(d.n)}</option>`).join('')}</select>` : `<p class="mute small">${esc(sd.list.dets.join(', ') || L('kein Detachment', 'no detachment'))}</p>`;
  const units = top(sd).map(r => { const on = S.sel && S.sel.k === k && S.sel.u === r.u.uid; const pinned = S.pins.filter(p => (p.from === k && p.au === r.u.uid) || (p.from !== k && p.tu === r.u.uid)).length;
    return `<div class="mu-u${on ? ' on' : ''}" data-g="${esc(r.c.group)}"><button type="button" class="mu-u-b" data-u="${k}|${r.u.uid}"><b>${esc(label(sd, r))}</b><small>${r.pts + members(sd, r).slice(1).reduce((a, g) => a + g.pts, 0)} ${esc(L('Pkt', 'pts'))}${pinned ? ` · ${pinned} Pin${pinned > 1 ? 's' : ''}` : ''}</small></button>
      ${isFac ? `<span class="mu-u-x">${r.c.sizes.length > 1 ? `<select data-usz="${k}|${r.u.uid}">${r.c.sizes.map(n => `<option${n === r.u.size ? ' selected' : ''}>${n}</option>`).join('')}</select>` : ''}<button type="button" class="icon xs" data-urm="${k}|${r.u.uid}" aria-label="${esc(L('Entfernen', 'Remove'))}">✕</button></span>` : ''}</div>`; }).join('');
  const add = isFac ? `<div class="mu-add"><input type="search" data-fq="${k}" placeholder="${esc(L('Einheit hinzufügen …', 'Add unit …'))}" value="${esc(x.q || '')}"><div class="mu-res">${x.q ? sd.cat.filter(c => c.name.toLowerCase().includes(x.q.toLowerCase())).slice(0, 60).map(c => `<button type="button" data-fadd="${k}|${esc(c.key)}">${esc(c.name)} <small>${c.sizes.join('/')}</small></button>`).join('') : ''}</div></div>` : '';
  return `<section class="mu-side${sel ? ' picking' : ''}" data-side="${k}"><h2>${k === 'a' ? L('Armee A', 'Army A') : L('Armee B', 'Army B')} <small class="mute">${esc(sd.fac.name)}</small></h2>${pick}${src}${det}
    <div class="mu-units">${units || `<p class="mute small">${esc(isFac ? L('Noch keine Einheiten – unten suchen und hinzufügen.', 'No units yet – search and add below.') : L('Die Liste ist leer.', 'The list is empty.'))}</p>`}</div>${add}</section>`;
}

// ---------- pins
// ---------- simulation: in a worker, results cached by their inputs – only pairings that changed are recalculated
const RES = new Map(), WAIT = new Set(); let WK = null;
function worker() {
  if (WK !== null) return WK;
  try { WK = new Worker(new URL('./mu-worker.js' + new URL(import.meta.url).search, import.meta.url), { type: 'module' });
    WK.onmessage = e => { const { key, r } = e.data; WAIT.delete(key); RES.set(key, r); if (RES.size > 300) RES.delete(RES.keys().next().value); refresh(); };
    WK.onerror = () => { WK = false; WAIT.clear(); refresh(); }; } catch (_) { WK = false; }
  return WK;
}
function result(P) {
  if (!P.profiles.length) return { r: null };
  const key = JSON.stringify([P.profiles, P.pool]); if (RES.has(key)) return { r: RES.get(key) };
  const w = worker(); if (!w) { const r = simulateUnit(P.profiles, P.pool, 4000); RES.set(key, r); return { r }; }
  if (!WAIT.has(key)) { WAIT.add(key); w.postMessage({ key, profiles: P.profiles, pool: P.pool, runs: 8000 }); }
  return { r: null, wait: true };
}
const LAST = new Map(); // pin id → last shown result, shown dimmed while the new one is calculated
let RT = 0;
// swap in the pairings whose result has arrived (only those cards are redrawn; open sections stay open)
const refresh = () => { cancelAnimationFrame(RT); RT = requestAnimationFrame(() => { for (const p of S.pins) { const box = el0 && el0.querySelector(`[data-pin="${p.id}"]`); if (!box || !box.dataset.wait) continue;
  const open = [...box.querySelectorAll('details.mu-d')].map(d => d.open); const t = document.createElement('div'); t.innerHTML = pinHtml(p); const nb = t.firstElementChild; nb.querySelectorAll('details.mu-d').forEach((d, i) => { if (open[i]) d.open = true; }); box.replaceWith(nb); } }); };
const f1 = x => (Math.round(x * 10) / 10).toLocaleString(getLang() === 'de' ? 'de-AT' : 'en-GB');
// the rest of the chosen detachments' stratagems and rules: listed too (as text) when the data has no effect the simulation can use
function extra(sd, phase, def, have) {
  const out = []; const seen = new Set(have.map(r => (r.b.detachment || '') + '|' + String(r.b.name || '').toLowerCase()));
  for (const d of sd.dets.filter(x => (sd.list.dets || []).includes(x.n))) {
    for (const [n, type, cp, when, target, eff] of d.st || []) { const w = String(when || '').toLowerCase(); if (seen.has(d.n + '|' + n.toLowerCase())) continue;
      const opp = /opponent/.test(w); const ph = /any phase/.test(w) || (phase === 'ranged' ? /shooting phase/.test(w) : /fight phase/.test(w));
      if (def ? !(opp || /fight phase/.test(w) && phase === 'melee') : (opp && !/fight phase/.test(w))) continue;
      out.push({ b: { id: 'x:' + d.n + ':' + n, name: n, src: ph ? 'strat' : 'strat2', detachment: d.n, cp, note: `${when ? 'When: ' + when + ' ' : ''}${eff || ''}`.slice(0, 320) }, id: 'x:' + d.n + ':' + n, ok: false, auto: false }); }
    if (!def && !have.some(r => r.b.src === 'det' && r.b.detachment === d.n)) for (const [n, tx] of d.rule || []) out.push({ b: { id: 'xr:' + d.n, name: n, src: 'det', detachment: d.n, note: String(tx || '').slice(0, 320) }, id: 'xr:' + d.n, ok: false, auto: false });
  }
  return out;
}
// own modifiers per pairing: re-rolls, ±1, abilities – for anything the rules data does not cover ("full re-rolls against CHARACTER units")
function modsHtml(p) {
  const m = p.mod || {}, d = p.dmod || {}; const n = modCount(m) + dmodCount(d);
  const sel = (kind, k, label, opts) => { const v = String((kind === 'mod' ? m : d)[k] ?? ''); return `<label class="mu-m"><span>${esc(label)}</span><select data-${kind}="${p.id}|${k}">${opts.map(([x, t]) => `<option value="${x}"${String(x) === v || (!v && x === '') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`; };
  const tog = (kind, k, label) => `<button type="button" class="mu-mt" data-${kind}t="${p.id}|${k}" aria-pressed="${!!(kind === 'mod' ? m : d)[k]}">${esc(label)}</button>`;
  const pm = [['', '±0'], ['1', '+1'], ['-1', '−1']], rr = [['', '–'], ['ones', L('1er', '1s')], ['all', L('alle', 'all')]];
  return `<details class="mu-d"${p.modOpen ? ' open' : ''} data-modd="${p.id}"><summary>${esc(L('Eigene Modifikatoren', 'Own modifiers'))} <small class="mute">${n ? n + ' ' + esc(L('aktiv', 'active')) : ''}</small></summary>
    <p class="mu-rg">${esc(L('Angreifer', 'Attacker'))}</p><div class="mu-mods">${sel('mod', 'hitRr', 'Re-roll Hit', rr)}${sel('mod', 'woundRr', 'Re-roll Wound', rr)}${sel('mod', 'dmgRr', 'Re-roll Damage', [['', '–'], ['one', L('einen', 'one')], ['all', L('alle', 'all')]])}
      ${sel('mod', 'hitMod', 'Hit', pm)}${sel('mod', 'woundMod', 'Wound', pm)}${sel('mod', 'apMod', 'AP', [['', '±0'], ['1', L('+1 (besser)', '+1 (better)')], ['2', '+2']])}
      ${sel('mod', 'sMod', 'Strength', [['', '±0'], ['1', '+1'], ['2', '+2'], ['3', '+3']])}${sel('mod', 'atkMod', 'Attacks', [['', '±0'], ['1', '+1'], ['2', '+2']])}${sel('mod', 'dmgMod', 'Damage', [['', '±0'], ['1', '+1'], ['2', '+2']])}
      ${sel('mod', 'crit', 'Critical Hit', [['', '6+'], ['5', '5+'], ['4', '4+']])}${sel('mod', 'sus', 'Sustained Hits', [['', '–'], ['1', '1'], ['2', '2'], ['3', '3']])}</div>
    <div class="mu-sit">${tog('mod', 'lethal', 'Lethal Hits')}${tog('mod', 'dev', 'Devastating Wounds')}${tog('mod', 'lance', 'Lance')}${tog('mod', 'ignoreCover', 'Ignores Cover')}</div>
    <p class="mu-rg">${esc(L('Verteidiger', 'Defender'))}</p><div class="mu-mods">${sel('dmod', 'hitPen', L('Hit gegen ihn', 'Hit against it'), [['', '±0'], ['1', '−1']])}${sel('dmod', 'woundPen', L('Wound gegen ihn', 'Wound against it'), [['', '±0'], ['1', '−1']])}
      ${sel('dmod', 'inv', 'Invulnerable Save', [['', '–'], ['6', '6+'], ['5', '5+'], ['4', '4+'], ['3', '3+']])}${sel('dmod', 'fnp', 'Feel No Pain', [['', '–'], ['6', '6+'], ['5', '5+'], ['4', '4+']])}</div>
    <div class="mu-sit">${tog('dmod', 'apW', L('AP um 1 schlechter', 'Worsen AP by 1'))}${tog('dmod', 'dmgRed', 'Damage −1')}${tog('dmod', 'saveMod', L('+1 Rüstungswurf', '+1 Save'))}</div>
    ${n ? `<button type="button" class="btn ghost sm" data-modclr="${p.id}">${esc(L('Zurücksetzen', 'Reset'))}</button>` : ''}</details>`;
}
function pinHtml(p) {
  const A = SIDE[p.from], B = SIDE[p.from === 'a' ? 'b' : 'a']; const ar = findRow(p.from, p.au), br = findRow(p.from === 'a' ? 'b' : 'a', p.tu);
  if (!A || !B || !ar || !br) return `<article class="mu-pin bad"><p class="mute">${esc(L('Eine der Einheiten gibt es nicht mehr.', 'One of the units no longer exists.'))}</p><button type="button" class="btn ghost sm" data-prm="${p.id}">${esc(L('Entfernen', 'Remove'))}</button></article>`;
  const P = buildPin(A, ar, B, br, p); const got = result(P); const R = got.r || (got.wait ? LAST.get(p.id) : null); if (got.r) LAST.set(p.id, got.r);
  const ws = weaponList(A, ar, p.ph === 'melee' ? 'melee' : 'ranged'); const sit = p.sit || {}; const ph = p.ph === 'melee' ? 'melee' : 'ranged';
  const offAll = [...P.offR, ...extra(A, ph, false, P.offR)], defAll = [...P.defR, ...extra(B, ph, true, P.defR)];
  const rd = (rs, kind) => { if (!rs.length) return `<p class="mute small">${esc(L('Keine passenden Regeln in den Daten.', 'No matching rules in the data.'))}</p>`;
    const by = new Map(); for (const r of rs) { const g = r.b.src || 'army'; if (!by.has(g)) by.set(g, []); by.get(g).push(r); }
    return [...by].map(([g, xs]) => `<p class="mu-rg">${esc(L(...(SRC[g] || SRC.army)))}</p>${xs.map(r => { const v = (p[kind] || {})[r.id]; const on = r.ok && (v == null ? r.auto : !!v);
      return `<label class="mu-r${r.ok ? '' : ' na'}"><input type="checkbox" data-rule="${p.id}|${kind}|${esc(r.id)}"${on ? ' checked' : ''}${r.ok ? '' : ' disabled'}><span><b>${esc(r.b.name || (r.b.note || '').split(/[.—]/)[0])}</b>${r.b.cp != null && r.b.src === 'strat' ? ` <em>${r.b.cp} CP</em>` : ''}${r.b.detachment && r.b.src !== 'strat' ? ` <em>${esc(r.b.detachment)}</em>` : ''}${r.ok ? '' : ` <em>${esc(L('nicht berechnet', 'not simulated'))}</em>`}
        ${r.b.note || r.b.desc ? `<small>${esc(r.b.note || r.b.desc)}</small>` : ''}${r.b.tier && on ? `<span class="mu-tier"><input type="checkbox" data-tier="${p.id}|${esc(r.id)}"${(p.tier || {})[r.id] ? ' checked' : ''}> ${esc(L('stärker: ', 'stronger: '))}${esc(r.b.tier.when || '')}</span>` : ''}</span></label>`; }).join('')}`).join(''); };
  const nOn = (rs, kind) => rs.filter(r => r.ok && ((p[kind] || {})[r.id] == null ? r.auto : (p[kind] || {})[r.id])).length;
  const N = P.pool.length; const bars = R ? R.killsAtLeast.slice(1, Math.min(N, 12) + 1) : [];
  return `<article class="mu-pin${got.wait ? ' wait' : ''}" data-pin="${p.id}"${got.wait ? ' data-wait="1"' : ''}>
    <header class="mu-ph"><span class="mu-who"><b class="a${p.from}">${esc(label(A, ar))}</b><i>→</i><b class="a${p.from === 'a' ? 'b' : 'a'}">${esc(label(B, br))}</b></span>
      <span class="mu-pa"><button type="button" class="icon xs" data-pswap="${p.id}" title="${esc(L('Richtung tauschen', 'Swap direction'))}">⇄</button><button type="button" class="icon xs" data-prm="${p.id}" aria-label="${esc(L('Entfernen', 'Remove'))}">✕</button></span></header>
    <div class="mu-ctl"><div class="seg"><button type="button" data-ph="${p.id}|ranged" aria-pressed="${p.ph !== 'melee'}">Shooting</button><button type="button" data-ph="${p.id}|melee" aria-pressed="${p.ph === 'melee'}">Fight</button></div>
      <div class="mu-sit">${(p.ph === 'melee' ? [['charged', 'Charged (Lance)']] : [['cover', 'Benefit of Cover'], ['still', 'Remained Stationary (Heavy)'], ['half', 'Half Range (Melta, Rapid Fire)'], ['indirect', 'Indirect Fire']]).map(([s, t]) => `<button type="button" data-sit="${p.id}|${s}" aria-pressed="${!!sit[s]}">${esc(t)}</button>`).join('')}</div></div>
    ${R ? `<div class="mu-res-g"><div><small>${esc(L('Ø Schaden', 'Avg damage'))}</small><b class="num">${f1(R.dmg)}</b></div><div><small>${esc(L('Ø Modelle', 'Avg models'))}</small><b class="num">${f1(R.kills)}<span>/${N}</span></b></div><div><small>${esc(L('Vernichtet', 'Wiped'))}</small><b class="num">${Math.round(R.wipe * 100)}%</b></div></div>
      <div class="mu-bars" title="${esc(L('Wahrscheinlichkeit, mindestens so viele Modelle auszuschalten', 'Chance to remove at least this many models'))}">${bars.map((q, i) => `<span><i style="height:${Math.round(q * 100)}%"></i><small>${i + 1}</small><em>${Math.round(q * 100)}%</em></span>`).join('')}${N > 12 ? '<span class="more">…</span>' : ''}</div>`
      : got.wait ? `<p class="mute mu-calc">${esc(L('Rechnet …', 'Calculating …'))}</p>` : `<p class="mute">${esc(P.labels.length || ws.length ? L('Keine Waffe gewählt.', 'No weapon selected.') : L('Keine Waffen für diese Phase.', 'No weapons for this phase.'))}</p>`}
    <details class="mu-d"><summary>${esc(L('Waffen', 'Weapons'))} <small class="mute">${P.labels.length}/${ws.length}</small></summary>${ws.map(w => { const i = P.labels.findIndex(l => l.key === w.key); const per = R && i >= 0 ? R.per[i] : null;
      return `<label class="mu-r"><input type="checkbox" data-w="${p.id}|${esc(w.key)}"${(p.ws || {})[w.key] === false ? '' : ' checked'}><span><b>${w.n > 1 ? w.n + '× ' : ''}${esc(w.name)}</b>${members(A, ar).length > 1 ? ` <em>${esc(w.who)}</em>` : ''}${per ? ` <em>Ø ${f1(per.dmg)} ${esc(L('Schaden', 'dmg'))}</em>` : ''}${w.kw ? `<small>${esc(w.kw)}</small>` : ''}</span></label>`; }).join('')}</details>
    ${modsHtml(p)}
    <details class="mu-d"><summary>${esc(L('Regeln Angreifer', 'Attacker rules'))} <small class="mute">${nOn(P.offR, 'off')} ${esc(L('aktiv', 'active'))} · ${offAll.length}</small></summary>${rd(offAll, 'off')}</details>
    <details class="mu-d"><summary>${esc(L('Regeln Verteidiger', 'Defender rules'))} <small class="mute">${nOn(P.defR, 'def')} ${esc(L('aktiv', 'active'))} · ${defAll.length}</small></summary>${rd(defAll, 'def')}
      <p class="mute small">T${esc(P.T0.t)} · Sv ${esc(P.T0.sv)}+${+P.T0.inv ? ` · ${esc(P.T0.inv)}++` : ''}${+P.T0.fnp ? ` · FNP ${esc(P.T0.fnp)}+` : ''} · ${N} ${esc(L('Modelle', 'models'))} (${esc(P.pool.join('/').slice(0, 60))} ${esc(L('LP', 'W'))})</p></details></article>`;
}

function draw() {
  const el = el0; const open = new Set([...el.querySelectorAll('details.mu-d[open]')].map(d => d.closest('[data-pin]').dataset.pin + '|' + [...d.parentElement.querySelectorAll(':scope > details.mu-d')].indexOf(d)));
  const y = scrollY;
  const nm = k => SIDE[k] ? SIDE[k].fac.name : (k === 'a' ? 'A' : 'B');
  el.innerHTML = head() + `<div class="mu" data-mt="${S.tab || 'a'}">${sideHtml('a')}<main class="mu-pins">
      <p class="mu-hint">${esc(S.sel ? L('Jetzt das Ziel auf der anderen Seite antippen.', 'Now tap the target on the other side.') : L('Eine Einheit antippen (Angreifer), dann eine Einheit der anderen Armee (Ziel).', 'Tap a unit (attacker), then a unit of the other army (target).'))}</p>
      ${S.pins.map(pinHtml).join('') || `<div class="empty">${esc(L('Noch keine Paarungen.', 'No pairings yet.'))}</div>`}
      <p class="mute small">${esc(L('8 000 simulierte Durchgänge je Paarung, Regeln der 11. Edition. Regeln mit Bedingungen sind aus, bis du sie anhakst; „nicht berechnet“ heißt, dass sich die Wirkung nicht simulieren lässt. Regel-Daten: IRONBUILT (CC BY-SA 4.0).', 'Simulated rolls per pairing, 11th edition rules. Rules with conditions are off until you tick them; “not simulated” means the effect cannot be simulated. Rule data: IRONBUILT (CC BY-SA 4.0).'))}</p></main>${sideHtml('b')}</div>`
    + abar(['a', 'p', 'b'].map(k => `<button type="button" data-tab="${k}" aria-pressed="${(S.tab || 'a') === k}">${k === 'p' ? `${esc(L('Paarungen', 'Pairings'))} <small>${S.pins.length}</small>` : `${k.toUpperCase()} <small>${esc(nm(k))}</small>`}</button>`).join(''));
  // phones: swipe between army A, the pairings and army B
  const mu = el.querySelector('.mu'); const ORD = ['a', 'p', 'b']; const pane = () => mu.querySelector(S.tab === 'p' ? '.mu-pins' : `[data-side="${S.tab || 'a'}"]`);
  if (S.slide) { const v = pane(); if (v) v.classList.add('ui-in-' + S.slide); S.slide = null; }
  swipe(mu, { enabled: () => innerWidth <= 640,
    move: dx => { const v = pane(); const i = ORD.indexOf(S.tab || 'a'); const edge = (i === 0 && dx > 0) || (i === 2 && dx < 0); if (v) { v.style.transition = 'none'; v.style.transform = `translate3d(${edge ? dx / 3 : dx}px,0,0)`; } },
    end: (dx, go) => { const v = pane(); const i = ORD.indexOf(S.tab || 'a'); const j = go ? i + (dx < 0 ? 1 : -1) : i;
      if (j === i || j < 0 || j > 2) { if (v) { v.style.transition = 'transform .25s cubic-bezier(.22,.8,.26,1)'; v.style.transform = ''; } return; }
      S.tab = ORD[j]; S.slide = dx < 0 ? 'l' : 'r'; draw(); } });
  el.querySelectorAll('details.mu-d').forEach(d => { const k = d.closest('[data-pin]').dataset.pin + '|' + [...d.parentElement.querySelectorAll(':scope > details.mu-d')].indexOf(d); if (open.has(k)) d.open = true; });
  scrollTo(0, y);
}
function bind(el) {
  const pin = id => S.pins.find(p => p.id === id);
  const redo = () => { keep(); draw(); };
  el.onchange = async e => {
    const t = e.target, d = k => t.dataset[k];
    if (d('src')) { const k = d('src'); S[k] = { src: t.value, det: '', units: [] }; await side(k); S.pins = S.pins.filter(p => findRow(p.from, p.au) && findRow(p.from === 'a' ? 'b' : 'a', p.tu)); return redo(); }
    if (d('det') !== undefined && t.matches('[data-det]')) { S[d('det')].det = t.value; await side(d('det')); return redo(); }
    if (d('usz')) { const [k, u] = d('usz').split('|'); const x = S[k].units.find(z => z.uid === u); if (x) { x.size = +t.value; delete x.lo; } await side(k); return redo(); }
    if (d('rule')) { const [id, kind, rid] = d('rule').split('|'); const p = pin(id); if (!p) return; p[kind] = { ...(p[kind] || {}), [rid]: t.checked };
      // rules of one group exclude each other (orders, contracts, combat drugs …)
      const sd = kind === 'off' ? SIDE[p.from] : SIDE[p.from === 'a' ? 'b' : 'a']; const b = sd && sd.buffs[kind].find(x => x.id === rid);
      if (b && b.group && t.checked) for (const o of sd.buffs[kind]) if (o.group === b.group && o.id !== rid) p[kind][o.id] = false;
      return redo(); }
    if (d('mod') || d('dmod')) { const kind = d('mod') ? 'mod' : 'dmod'; const [id, k] = d(kind).split('|'); const p = pin(id); if (!p) return; p[kind] = { ...(p[kind] || {}), [k]: t.value }; if (!t.value) delete p[kind][k]; p.modOpen = true; return redo(); }
    if (d('tier')) { const [id, rid] = d('tier').split('|'); const p = pin(id); if (p) { p.tier = { ...(p.tier || {}), [rid]: t.checked }; redo(); } return; }
    if (d('w')) { const [id, ...rest] = d('w').split('|'); const key = rest.join('|'); const p = pin(id); if (p) { p.ws = { ...(p.ws || {}), [key]: t.checked }; redo(); } return; }
  };
  el.oninput = e => { const t = e.target; if (t.dataset.fq) { const k = t.dataset.fq; S[k].q = t.value; const box = t.parentElement.querySelector('.mu-res'); const sd = SIDE[k];
    box.innerHTML = t.value && sd ? sd.cat.filter(c => c.name.toLowerCase().includes(t.value.toLowerCase())).slice(0, 60).map(c => `<button type="button" data-fadd="${k}|${esc(c.key)}">${esc(c.name)} <small>${c.sizes.join('/')}</small></button>`).join('') : ''; } };
  el.onclick = async e => {
    const q = s => e.target.closest(s); let b;
    if ((b = q('[data-u]'))) { const [k, u] = b.dataset.u.split('|');
      if (S.sel && S.sel.k !== k) { S.pins.unshift({ id: uid(), from: S.sel.k, au: S.sel.u, tu: u, ph: 'ranged', sit: {} }); S.sel = null; S.tab = 'p'; redo(); return scrollTo(0, 0); }
      S.sel = S.sel && S.sel.u === u ? null : { k, u }; if (S.sel) S.tab = k === 'a' ? 'b' : 'a'; draw(); if (S.sel && innerWidth <= 640) scrollTo(0, 0); return; }
    if ((b = q('[data-tab]'))) { S.tab = b.dataset.tab; draw(); return scrollTo(0, 0); }
    if ((b = q('[data-fadd]'))) { const [k, key] = b.dataset.fadd.split('|'); const c = SIDE[k] && SIDE[k].cat.find(x => x.key === key); if (!c) return;
      S[k].units.push({ uid: uid(), key, size: c.sizes[0] || 1, opts: {}, wg: {}, enh: null, lead: null }); S[k].q = ''; await side(k); return redo(); }
    if ((b = q('[data-urm]'))) { const [k, u] = b.dataset.urm.split('|'); S[k].units = S[k].units.filter(x => x.uid !== u); S.pins = S.pins.filter(p => !((p.from === k && p.au === u) || (p.from !== k && p.tu === u))); await side(k); return redo(); }
    if ((b = q('[data-prm]'))) { S.pins = S.pins.filter(p => p.id !== b.dataset.prm); return redo(); }
    if ((b = q('[data-pswap]'))) { const p = pin(b.dataset.pswap); if (p) { const a = p.au; p.au = p.tu; p.tu = a; p.from = p.from === 'a' ? 'b' : 'a'; p.off = {}; p.def = {}; p.ws = {}; p.tier = {}; } return redo(); }
    if ((b = q('[data-ph]'))) { const [id, ph] = b.dataset.ph.split('|'); const p = pin(id); if (p && p.ph !== ph) { p.ph = ph; p.ws = {}; } return redo(); }
    if ((b = q('[data-modt],[data-dmodt]'))) { const kind = b.dataset.modt ? 'mod' : 'dmod'; const [id, k] = b.dataset[kind + 't'].split('|'); const p = pin(id); if (!p) return; p[kind] = { ...(p[kind] || {}), [k]: !(p[kind] || {})[k] }; if (!p[kind][k]) delete p[kind][k]; p.modOpen = true; return redo(); }
    if ((b = q('[data-modclr]'))) { const p = pin(b.dataset.modclr); if (p) { p.mod = {}; p.dmod = {}; } return redo(); }
    if ((b = q('[data-modd] > summary'))) { const p = pin(b.parentElement.dataset.modd); if (p) { p.modOpen = !b.parentElement.open; keep(); } return; }
    if ((b = q('[data-sit]'))) { const [id, s] = b.dataset.sit.split('|'); const p = pin(id); if (p) p.sit = { ...(p.sit || {}), [s]: !(p.sit || {})[s] }; return redo(); }
  };
}
