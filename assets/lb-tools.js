// List builder extras (no DOM state): list analysis, comparison, import of GW app / NewRecruit / ListForge texts,
// hand-over to MathHammer and the collection, games played with a list.
import { fromJson } from './dp-import.js?v=202612221506';
import { modelStacks, wargearAbs, norm, loState, loDefault, loOpt, loPicks, weaponCounts, tierFor, enhList, DISPOSITIONS, SIZES, prepEnh, enhAllowed, defOf, loSlot } from './lb-core.js?v=202612221506';

const nk = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const avg = x => { const t = String(x || '').toUpperCase().replace(/\s/g, ''); const m = t.match(/^(\d*)D(3|6)([+-]\d+)?$/); if (m) return (+m[1] || 1) * (m[2] === '3' ? 2 : 3.5) + (+m[3] || 0); const n = parseFloat(t); return isFinite(n) ? n : 0; };
const num = x => { const n = parseInt(String(x || '').replace(/[^\d-]/g, ''), 10); return isFinite(n) ? n : 0; };

// ---------- stat line of a model type (slot) of a datasheet
export function statFor(ds, name) {
  const m = (ds && ds.m) || []; if (!m.length) return null; if (ds.ms && name != null && ds.ms[name] != null && m[ds.ms[name]]) return m[ds.ms[name]]; // model → stat line from the data
  if (m.length === 1 || !name) return m[0];
  const n = nk(name); return m.find(x => nk(x[0]) === n) || m.find(x => n.includes(nk(x[0])) || nk(x[0]).includes(n)) || m[0];
}
// models of each stat line in a unit: [[statRow, count]]
export function modelsOf(c, u) {
  const ds = c && c.ds; if (!ds) return [];
  if (ds.cm) { const lo = loState(ds.cm, u); return ds.cm.slots.filter(s => lo.c[s.id]).map(s => [statFor(ds, s.n), lo.c[s.id]]); }
  return [[statFor(ds), u.size || 1]];
}
// weapon profiles a unit carries with how many models carry them: [[profileRow, count]]
export function weaponsOf(c, u) {
  const ds = c && c.ds; if (!ds) return []; const cnt = weaponCounts(ds, u); const out = [];
  for (const w of ds.w || []) { let n = 1; if (cnt) { const base = nk(w[0]).replace(/\s*(standard|focused|strike|sweep|dispersed|overcharge|frag|krak|hail|torrent|beam)\b.*$/, '');
      n = cnt.get(w[0]) || [...cnt].filter(([k]) => nk(k) === nk(w[0]) || nk(w[0]).startsWith(nk(k) + ' ') || base === nk(k)).reduce((a, [, k]) => Math.max(a, k), 0); }
    else n = u.size || 1;
    if (n > 0) out.push([w, n]); }
  return out;
}
const isAT = w => /anti[- ](vehicle|monster)|\blance\b|\bmelta\b/i.test(w[8] || '') || (num(w[5]) >= 9 && avg(w[7]) >= 2);
const isAI = w => /anti[- ]infantry|\btorrent\b|\bblast\b|sustained/i.test(w[8] || '');

// ---------- key numbers of a list (rows from validate)
export function analyze(rows) {
  const A = { models: 0, wounds: 0, oc: 0, units: rows.length, act: 0, cap: 0, inf: 0, shots: 0, melee: 0, at: 0, ai: 0, prec: 0, dev: 0, roles: new Map(), kw: new Map(), atList: [] };
  const role = c => { const k = new Set(c.kws || []); return c.isEpic || c.isChar ? 'Character' : c.isBL ? 'Battleline' : k.has('VEHICLE') ? 'Vehicle' : k.has('MONSTER') ? 'Monster' : k.has('MOUNTED') ? 'Mounted' : c.isDT ? 'Transport' : 'Infantry'; };
  for (const r of rows) { const { c, u } = r; if (!c) continue;
    if (!(u.lead && rows.some(x => x.u.uid === u.lead))) A.act++;
    const rl = role(c); A.roles.set(rl, (A.roles.get(rl) || 0) + r.pts);
    for (const k of ['INFANTRY', 'VEHICLE', 'MONSTER', 'MOUNTED', 'FLY', 'DEEP STRIKE', 'INFILTRATORS', 'SCOUTS']) if ((c.kws || []).includes(k) || (c.abn || []).some(a => a.startsWith(k))) A.kw.set(k, (A.kw.get(k) || 0) + 1);
    for (const [m, n] of modelsOf(c, u)) { if (!m) continue; A.models += n; A.wounds += n * num(m[5]); A.oc += n * num(m[7]); if ((c.kws || []).includes('INFANTRY')) A.inf += n; }
    const t = c.ds && (c.ds.ab || []).find(a => /^transport$/i.test(a[0])); if (t) { const m = String(t[2] || t[1] || '').match(/capacity of (\d+)/i); if (m) A.cap += +m[1]; }
    let at = 0;
    for (const [w, n] of weaponsOf(c, u)) { const a = avg(w[3]) * n; if (w[2] === 'Melee') A.melee += a; else A.shots += a;
      if (isAT(w)) { A.at += n; at += n; } if (isAI(w)) A.ai += n; if (/precision/i.test(w[8] || '')) A.prec += n; if (/devastating/i.test(w[8] || '')) A.dev += n; }
    if (at) A.atList.push([c.name, at]);
  }
  A.shots = Math.round(A.shots); A.melee = Math.round(A.melee);
  return A;
}

// ---------- compare two lists: per datasheet how many, sizes and points
export function diffLists(ra, rb) {
  const g = rows => { const m = new Map(); for (const r of rows) { const k = r.u.key; const x = m.get(k) || { name: r.c ? r.c.name : k, n: 0, pts: 0, sizes: [] }; x.n++; x.pts += r.pts; x.sizes.push(r.u.size); m.set(k, x); } return m; };
  const A = g(ra), B = g(rb); const keys = [...new Set([...A.keys(), ...B.keys()])];
  return keys.map(k => { const a = A.get(k), b = B.get(k); const st = !a ? 'add' : !b ? 'del' : a.n !== b.n || a.pts !== b.pts || a.sizes.join() !== b.sizes.join() ? 'chg' : 'same';
    return { key: k, name: (a || b).name, a, b, st }; }).sort((x, y) => ['del', 'add', 'chg', 'same'].indexOf(x.st) - ['del', 'add', 'chg', 'same'].indexOf(y.st) || x.name.localeCompare(y.name));
}

// ---------- MathHammer: weapon profile → attacker values, unit → target values (merged into the app's saved state)
export function mhAttacker(w, n) {
  const k = String(w[8] || ''); const g = re => { const m = k.match(re); return m ? m[1] : null; };
  const torrent = /torrent/i.test(k); const ap = String(Math.abs(num(w[6])));
  return { attacks: String(w[3] || '1').replace(/\s/g, ''), models: Math.max(1, n || 1), skill: torrent ? '2' : String(num(w[4]) || 4), s: String(num(w[5]) || 4), ap: ap === 'NaN' ? '0' : ap, dmg: String(w[7] || '1').replace(/\s/g, ''),
    lethal: /lethal hits/i.test(k), dev: /devastating wounds/i.test(k), torrent, blast: /\bblast\b/i.test(k), lance: /\blance\b/i.test(k),
    sustained: g(/sustained hits\s*(D3|D6|\d)/i) || '0', anti: g(/anti-[a-z ]+?\s*(\d)\+/i) || '0', melta: g(/melta\s*(\d)/i) || '0', rapid: g(/rapid fire\s*(\d)/i) || '0' };
}
export function mhTarget(c, u) {
  const ds = c.ds; const ms = modelsOf(c, u); const m = (ms[0] || [])[0] || statFor(ds); if (!m) return null;
  const fnp = (ds.ab || []).map(a => String(a[0]).match(/feel no pain (\d)\+/i)).find(Boolean);
  // wargear abilities: "has a 4+ invulnerable save", "subtract 1 from the Damage characteristic" (e.g. Scattershield)
  const wa = wargearAbs(c, u).map(x => x[1]).join(' '); const wInv = wa.match(/(\d)\+ invulnerable save/i); const base = m[4] && m[4] !== '-' ? num(m[4]) : 0;
  const inv = wInv ? (base ? Math.min(base, +wInv[1]) : +wInv[1]) : base;
  return { t: String(num(m[2]) || 4), sv: String(num(m[3]) || 7), inv: inv ? String(inv) : '0', w: String(num(m[5]) || 1), tmodels: String(ms.reduce((a, x) => a + x[1], 0) || u.size || 1), fnp: fnp ? fnp[1] : '0', ...(/subtract 1 from the damage/i.test(wa) ? { dmgRed: '1' } : {}) };
}
export function toMathhammer(vals) {
  const K = 'monolith.mathhammer.v1'; let cur = {}; try { cur = JSON.parse(localStorage.getItem(K) || '{}') || {}; } catch (_) {}
  try { localStorage.setItem(K, JSON.stringify({ ...cur, ...vals })); } catch (_) {}
}

// ---------- import: GW app, NewRecruit / ListForge text or NewRecruit JSON → list data
const HEAD = /^\s*(?:char\d+:\s*)?(?:\d+x\s+)?(.+?)\s*[([]\s*(\d+)\s*(?:points?|pts?|p)\s*[)\]]\s*:?(.*)$/i;
const SKIP = /^(strike force|incursion|onslaught|combat patrol|army roster|\+\+|exported|detachment|battle size|warlord|enhancements?)\b/i;
export function parseList(text) {
  const t = String(text || '').trim(); const out = { units: [], lines: [], size: null, title: '' };
  if (!t) return out;
  if (t[0] === '{' || t[0] === '[') { try { const j = fromJson(JSON.parse(t)); out.units = j.units.map(u => ({ name: u.name, pts: u.pts, size: u.size, items: [] })); out.lines = j.factionText.split('\n'); return out; } catch (_) {} }
  const lines = String(t).replace(/\t/g, '  ').split(/\r?\n/); out.lines = lines; let cur = null; const first = lines.findIndex(l => l.trim());
  for (const [li, raw] of lines.entries()) {
    const ln = raw.replace(/\s+$/, ''); if (!ln.trim()) continue;
    if (/incursion/i.test(ln)) out.size = out.size || 'incursion'; if (/strike force/i.test(ln)) out.size = out.size || 'strike';
    const h = !/^\s*[•◦\-*+]/.test(ln) && ln.match(HEAD);
    if (h) { if (li === first && /\d{2,4}\s*(points|pts)/i.test(ln) && (+h[2] >= 500 || !/^\s*[•◦\-*+]?\s*\d+\s*x\s/i.test(lines.slice(li + 1).find(x => x.trim()) || ''))) { out.title = h[1].trim(); continue; }
      if (SKIP.test(h[1].trim())) { cur = null; continue; }
      const lead = ln.match(/^\s*(?:char\d+:\s*)?(\d+)x\s+/i);
      cur = { name: h[1].replace(/^\s*(char\d+:\s*)/i, '').trim(), pts: +h[2], size: lead ? +lead[1] : 0, items: [], enh: null, wl: false, rest: h[3] || '' }; out.units.push(cur);
      if (/warlord/i.test(cur.rest)) cur.wl = true; const er = cur.rest.match(/enhancements?:\s*([^,(\[]+)/i); if (er) cur.enh = er[1].trim();
      continue; }
    if (!cur) continue;
    if (/warlord/i.test(ln) && !/\d+x\s/i.test(ln)) { cur.wl = true; continue; }
    const e = ln.match(/enhancements?:\s*(.+?)\s*(?:[([]|$)/i); if (e) { cur.enh = e[1].trim(); continue; }
    const m = ln.match(/^(\s*)[•◦\-*+]?\s*(\d+)\s*x\s+(.+)$/i); if (!m) continue;
    cur.items.push({ depth: m[1].length + (/[◦]/.test(ln) ? 1 : 0), n: +m[2], name: m[3].replace(/[:(\[].*$/, '').trim() });
  }
  for (const u of out.units) if (!u.items.length && u.rest) u.items = [...u.rest.matchAll(/(\d+)x\s+([^,:]+)/g)].map(x => ({ depth: 0, n: +x[1], name: x[2].trim() }));
  return out;
}
// match a name to a catalogue entry
export function matchCat(name, cat) {
  const n = nk(name); if (!n) return null; const sing = s => s.replace(/s\b/g, '');
  return cat.find(c => nk(c.name) === n) || cat.find(c => sing(nk(c.name)) === sing(n)) || cat.filter(c => nk(c.name).startsWith(n) || n.startsWith(nk(c.name))).sort((a, b) => Math.abs(nk(a.name).length - n.length) - Math.abs(nk(b.name).length - n.length))[0] || null;
}
// parsed list → list data for the builder. Returns { list, report: [lines that could not be used] }
export function buildFromImport(P, cat, dets, base) {
  const list = { size: P.size || base.size || 'strike', dets: [], fd: '', units: [], ...base }; list.units = []; const miss = [];
  const text = P.lines.map(nk); const all = ' ' + text.join(' ') + ' ';
  list.dets = dets.filter(d => text.some(l => l === nk(d.n) || l.startsWith(nk(d.n) + ' ') || l.includes('detachment ' + nk(d.n)))).map(d => d.n);
  const fd = DISPOSITIONS.find(f => all.includes(' ' + nk(f) + ' ')); const avail = new Set(dets.filter(d => list.dets.includes(d.n)).flatMap(d => d.fd.map(x => nk(x))));
  list.fd = fd && (!avail.size || avail.has(nk(fd))) ? fd : avail.size === 1 ? DISPOSITIONS.find(f => avail.has(nk(f))) || '' : '';
  prepEnh(dets, cat); const enh = enhList(list, dets); const seen = new Map();
  for (const p of P.units) {
    const c = matchCat(p.name, cat); if (!c) { miss.push(`${p.name} (${p.pts})`); continue; }
    const k = (seen.get(c.key) || 0) + 1; seen.set(c.key, k);
    const e = p.enh ? enh.find(x => nk(x.n) === nk(p.enh)) : null;
    const zs = tierFor(c.tiers, k).z; const pts = p.pts - (e ? e.pts : 0);
    // size: model lines that are model types of the datasheet, else the size whose points fit, else the smallest
    const types = c.ds && c.ds.cm ? c.ds.cm.slots.map(s => nk(s.n)) : ((c.ds && c.ds.mb) || []).map(t => nk(t[0]));
    const top = p.items.length ? p.items.filter(i => i.depth === Math.min(...p.items.map(x => x.depth))) : [];
    const mods = top.filter(i => types.some(t => t && (nk(i.name) === t || nk(i.name).replace(/s$/, '') === t.replace(/s$/, '') || t.includes(nk(i.name)))));
    let size = p.size || mods.reduce((a, i) => a + i.n, 0);
    if (!c.sizes.includes(size)) { const z = zs.find(x => x[1] === pts) || zs.find(x => x[1] === p.pts); size = z ? z[0] : c.sizes.includes(size) ? size : c.sizes[0] || 1; }
    const u = { uid: Math.random().toString(36).slice(2, 9), key: c.key, size, opts: {}, wg: {}, enh: null, lead: null, warlord: !!p.wl && c.isChar };
    if (e && (e.up || e.nc || e.ncOk || c.isChar) && enhAllowed(e, c)) u.enh = e.n; else if (p.enh) miss.push(`${c.name}: Enhancement „${p.enh}“`);
    if (c.ds && c.ds.cm) u.lo = loFromItems(c.ds.cm, size, p.items, mods);
    list.units.push(u);
  }
  if (!list.units.some(u => u.warlord)) { const ch = list.units.find(u => (cat.find(c => c.key === u.key) || {}).isChar); if (ch) ch.warlord = true; }
  return { list, miss };
}
// composition and wargear from the export lines: model lines set the model counts, weapon lines the options
function loFromItems(cm, size, items, mods) {
  const lo = loDefault(cm, size); const slotOf = name => cm.slots.find(s => nk(s.n) === nk(name)) || cm.slots.find(s => nk(s.n).replace(/s$/, '') === nk(name).replace(/s$/, '')) || cm.slots.find(s => nk(s.n).includes(nk(name)) || nk(name).includes(nk(s.n)));
  const ms = mods.map(i => [slotOf(i.name), i.n]).filter(x => x[0]);
  if (ms.length && ms.reduce((a, x) => a + x[1], 0) === size) { for (const s of cm.slots) lo.c[s.id] = 0; for (const [s, n] of ms) lo.c[s.id] += n; }
  // weapons: below a model line they belong to that model type
  let parent = null; const d0 = items.length ? Math.min(...items.map(i => i.depth)) : 0;
  for (const it of items) {
    const s0 = slotOf(it.name); if (it.depth === d0 && s0 && mods.includes(it)) { parent = s0; continue; }
    if (cm.slots.some(s => (s === parent || !parent) && (s.dw || []).some(([w]) => nk(w) === nk(it.name)))) continue; // a weapon every such model has anyway
    const where = [...(parent ? [parent] : []), ...cm.slots.filter(s => s !== parent)];
    let done = false;
    for (const pass of [x => nk(x.n) === nk(it.name), x => (x.w || []).some(w => nk(w) === nk(it.name))]) { if (done) break;
    for (const s of where) { if (!lo.c[s.id]) continue; s.grp.forEach((gr, gi) => { if (done) return; const o = gr.o.find(pass);
      if (!o) return; done = true; const isDef = defOf(gr) === o.id; const pick = gr.min >= 1 && (gr.max == null || gr.max === 1);
      if (pick && isDef) return; const have = (lo.o[s.id + '|' + gi] || {})[o.id] || 0; const add = Math.min(it.n, lo.c[s.id]) - have; if (add > 0) loOpt(cm, lo, s.id, gi, o.id, add); }); if (done) break; } }
    // "9x Kabalite Warrior ◦ 1x Dark lance": the special weapon is a model type of its own ("Kabalite Warrior with Dark Lance")
    if (!done) { const w = nk(it.name); const ws = cm.slots.find(s => s !== parent && (nk(s.n).endsWith(' ' + w) || nk(s.n).includes('with ' + w) || nk(s.n).includes('w ' + w)));
      if (ws) for (let i = 0; i < it.n && (lo.c[ws.id] || 0) < (ws.max ?? 99); i++) { const before = lo.c[ws.id] || 0; loSlot(cm, lo, ws.id, 1); if ((lo.c[ws.id] || 0) === before) break; } }
  }
  return lo;
}

// ---------- collection (apps/collection): units of a faction the member owns, painted share
export function ownedOf(items, fac, cat) {
  const out = new Map(); const byName = new Map(cat.map(c => [nk(c.name), c.key]));
  for (const it of items || []) { if (it.s === 'w') continue; if (fac && it.f && it.f !== fac) continue; const key = cat.some(c => c.key === it.u) ? it.u : byName.get(nk(it.name)); if (!key) continue;
    const T = (it.m || 1) * (it.n || 1); let p = it.s === 'p' ? 1 : 0; if (it.s === 'x') { const c = it.c || {}; p = T ? Math.min(T, +c.p || 0) / T : 0; }
    const x = out.get(key) || { n: 0, painted: 0, models: 0 }; x.n += it.n || 1; x.painted += (it.n || 1) * p; x.models += T; out.set(key, x); }
  return out;
}

// ---------- games played with a list (personal_games.meta.list)
export function gamesOf(games, id) { return (games || []).filter(g => g.meta && g.meta.list && +g.meta.list.id === +id); }
export function record(gs) { let w = 0, l = 0, d = 0; for (const g of gs) { if (g.my_score == null || g.opp_score == null) continue; if (g.my_score > g.opp_score) w++; else if (g.my_score < g.opp_score) l++; else d++; } return { w, l, d, n: w + l + d, pct: w + l + d ? Math.round((w + d / 2) / (w + l + d) * 100) : null }; }
export { SIZES };

// ---------- Yellowscribe (Tabletop Simulator): the list in Yellowscribe's own data model (edition "11e", as its /getArmyCode
// endpoint expects it). Each model type becomes a stack; wargear options split stacks ("Guardian Defender w/ Bright Lance").
export function toYellowscribe(rows, { armyRule = '', enh = [] } = {}) {
  const clean = s => String(s || '').replace(/^➤\s*/, '').trim();
  const out = { edition: '11e', order: [], units: {} }; let n = 0;
  const id = (len = 8) => Array.from({ length: len }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  for (const r of rows) {
    const c = r.c, u = r.u; if (!c || !c.ds) continue; const ds = c.ds; const uuid = id(8) + (n++).toString(16);
    // weapons of the datasheet, by their clean name
    const weapons = {}; const wNames = new Map(); // weapon name → profile keys (a ranged and a melee profile of one name both stay)
    for (const w of ds.w || []) { let nm = clean(w[0]); if (weapons[nm]) { if (weapons[nm].range === 'Melee' && w[2] === 'Melee' || weapons[nm].range !== 'Melee' && w[2] !== 'Melee') continue; nm = `${nm} (${w[2] === 'Melee' ? 'Melee' : 'Ranged'})`; }
      if (!wNames.has(clean(w[0]))) wNames.set(clean(w[0]), []); wNames.get(clean(w[0])).push(nm);
      weapons[nm] = { name: nm, range: w[2] === 'Melee' ? 'Melee' : w[1], a: String(w[3]), bsws: String(w[4]), s: String(w[5]), ap: String(w[6]), d: String(w[7]), number: 1, abilities: w[8] ? String(w[8]) : '-', shortAbilities: w[8] ? String(w[8]) : '-' }; }
    // abilities: datasheet ones, wargear, enhancement; core abilities and the army rule as one line each (like Yellowscribe does)
    const abilities = {}; const core = [];
    for (const a of ds.ab || []) { if (String(a[1]).toLowerCase() === 'core') core.push(a[0]); else abilities[a[0]] = { name: a[0], desc: String(a[2] || '') }; }
    for (const [wn, wt] of wargearAbs(c, u)) abilities[wn] = { name: wn, desc: wt };
    if (u.enh) { const e = enh.find(x => x.n === u.enh); abilities[u.enh] = { name: u.enh, desc: `Enhancement${e && e.tx ? ': ' + e.tx : ''}` }; }
    if (u.warlord) abilities.Warlord = { name: 'Warlord', desc: 'This model is your WARLORD.' };
    if (armyRule) abilities.Faction = { name: 'Faction', desc: armyRule };
    if (core.length) abilities.Core = { name: 'Core', desc: core.join(', ') };
    const abNames = Object.keys(abilities);
    // model profiles (stat lines)
    const modelProfiles = {}; const inv = (() => { const wa = wargearAbs(c, u).map(x => x[1]).join(' ').match(/(\d)\+ invulnerable save/i); return wa ? wa[1] + '+' : null; })();
    for (const m of ds.m || []) modelProfiles[m[0]] = { name: m[0], m: m[1], t: m[2], sv: m[3], w: m[5], ld: m[6], oc: m[7], insv: (!ds.cm && inv) || (m[4] && m[4] !== '-' ? (/\+$/.test(m[4]) ? m[4] : m[4] + '+') : '-') };
    // models: one stack per model type, split by the wargear options taken
    const models = {}; let total = 0;
    const push = (name, count, wl, profile) => { if (count <= 0) return; const ws = new Map(); for (const [w, k] of wl) for (const nm of wNames.get(clean(w)) || []) ws.set(nm, (ws.get(nm) || 0) + k);
      models[id(16)] = { name, abilities: abNames, weapons: [...ws].map(([name, number]) => ({ name, number })), number: count, ...(profile ? { profileID: profile } : {}) }; total += count; };
    if (ds.cm) {
      const st = modelStacks(ds.cm, loState(ds.cm, u)); const bySlot = new Map(); for (const x of st) { if (!bySlot.has(x.s)) bySlot.set(x.s, []); bySlot.get(x.s).push(x); }
      for (const [s, list] of bySlot) { const prof = (statFor(ds, s.n) || [])[0]; const big = list.reduce((a, b) => (b.n > a.n ? b : a), list[0]);
        for (const x of list) { const wl = [...(s.dw || []).map(([w, k]) => [w, k])]; for (const { o } of x.opts) for (const w of o.w || []) wl.push([w, 1]);
          const extra = x === big ? [] : x.opts.filter(y => !big.opts.some(z => z.o === y.o)).map(y => y.o.n);
          // wargear that gives the bearer an invulnerable save (Mistshield): a stat line of its own for these models
          const give = x.opts.map(y => [y.o.n, ((y.o.ab || '').match(/(\d)\+ invulnerable save/i) || [])[1]]).filter(y => y[1]); let pid = prof && modelProfiles[prof] ? prof : null;
          if (give.length && pid) { const k = `${pid} (${give.map(y => y[0]).join(', ')})`; modelProfiles[k] = { ...modelProfiles[pid], name: k, insv: Math.min(...give.map(y => +y[1])) + '+' }; pid = k; }
          push(extra.length ? `${s.n} w/ ${extra.join(', ')}` : s.n, x.n, wl, pid); } }
    } else {
      const prof = (statFor(ds) || [])[0]; push(prof || c.name, u.size || 1, [...new Set((ds.w || []).map(w => w[0]))].map(w => [w, 1]), prof || null);
    }
    const used = new Set(Object.values(models).flatMap(m => m.weapons.map(w => w.name))); for (const k of Object.keys(weapons)) if (!used.has(k)) delete weapons[k]; // only what the models carry
    out.order.push(uuid);
    out.units[uuid] = { name: c.name, factionKeywords: [...(ds.fk || [])], keywords: [...(ds.kw || [])], abilities, models: { models, totalNumberOfModels: total }, modelProfiles, weapons, isSingleModel: total === 1, uuid, rules: [], unassignedWeapons: [] };
  }
  return out;
}
