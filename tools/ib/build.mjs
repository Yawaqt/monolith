// Builds assets/data/ib from the IRONBUILT community dataset (github.com/IRONBUILT-LLC/ironbuilt-data, CC BY-SA 4.0):
// datasheets, wargear, detachment rules, stratagems and enhancement texts for the list builder, plus the current points
// (points.json) that the 40kdc build lays over its own until 40kdc catches up with a newer balance update.
// Usage: node build.mjs            – fetches manifest.json and the wh40k-11e dataset from GitHub
//        IB_DIR=/path/to/clone node build.mjs   – reads a local clone instead
import { mkdirSync, writeFileSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
const OUT = new URL('../../assets/data/ib/', import.meta.url); mkdirSync(OUT, { recursive: true });
const RAW = 'https://raw.githubusercontent.com/IRONBUILT-LLC/ironbuilt-data/main/';
const parse = t => JSON.parse(t.replace(/^﻿/, ''));
async function load(rel) {
  if (process.env.IB_DIR) return parse(readFileSync(`${process.env.IB_DIR}/${rel}`, 'utf8'));
  const r = await fetch(RAW + rel); if (!r.ok) throw new Error(`${rel}: HTTP ${r.status}`); return parse(await r.text());
}
const man = await load('manifest.json');
const entry = man.datasets.find(d => d.id === 'wh40k-11e'); if (!entry) throw new Error('wh40k-11e not in manifest');
const D = await load('datasets/wh40k-11e.json');
if (!D.factions || Object.keys(D.factions).length < 15) throw new Error('dataset looks incomplete');
// companion bundles: Titans (Adeptus Titanicus / Titanicus Traitoris) as factions of their own; Legends units into their faction
for (const [id, kind] of [['wh40k-11e-titans', 'titans'], ['wh40k-11e-legends', 'legends']]) {
  const e = man.datasets.find(d => d.id === id); if (!e) continue; let X; try { X = await load(`datasets/${id}.json`); } catch (err) { console.warn(id, err.message); continue; }
  for (const [name, F] of Object.entries(X.factions || {})) {
    const us = (F.data && F.data.units) || F.units || []; if (!us.length) continue;
    if (!D.factions[name]) D.factions[name] = { data: { faction: name, enhancements: [], units: [] }, detData: F.detData || {} };
    const have = new Set(D.factions[name].data.units.map(u => u.name));
    for (const u of us) if (!have.has(u.name)) D.factions[name].data.units.push(kind === 'legends' ? { ...u, legend: true } : u);
  }
}

export const norm = s => String(s || '').toLowerCase().replace(/[’'‘`]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
// rules texts carry the app's own markup (^^KEYWORD^^, **bold**): plain text here
const tx = s => String(s || '').replace(/\^\^|\*\*/g, '').replace(/[ \t]{2,}/g, ' ');
const slug = s => norm(s).replace(/ /g, '-');
const inv = u => ((u.coreRules || []).find(c => /invulnerable/i.test(c.name)) || {}).value || '';
const W = w => [w.name, /melee/i.test(w.type || '') ? 'M' : 'R', w.Range || '', w.A || '', w.BS || w.WS || '', w.S || '', w.AP || '', w.D || '', w.Keywords && w.Keywords !== '-' ? w.Keywords : ''];
const ST = (n, s) => [n, s.M || '', s.T || '', s.SV || '', s.W || '', s.LD || '', s.OC || ''];
// copies: [[from, to (0 = no limit), [[models, pts], …]]]
function copies(u) {
  if (u.ptsCopies && u.ptsCopies.length) { let from = 1; return u.ptsCopies.map(c => { const r = [from, c.to || 0, c.t]; from = (c.to || 0) + 1; return r; }); }
  if (u.ptsTiers && u.ptsTiers.length) return [[1, 0, u.ptsTiers]];
  return (u.ptsTable || []).length ? [[1, 0, u.ptsTable.map(p => [p.minModels, p.pts])]] : [];
}
function unit(u) {
  const ms = u.models || []; const weapons = new Map(); const add = w => { if (w && w.name && !weapons.has(w.name)) weapons.set(w.name, W(w)); };
  const st = []; const seenSt = new Set(); const opt = [];
  for (const m of ms) {
    if (m.stats) { const r = ST(m.name, m.stats); const k = r.slice(1).join('|'); if (!seenSt.has(k)) { seenSt.add(k); st.push(r); } }
    (m.default || []).forEach(add);
    for (const g of m.groups || []) { (g.options || []).forEach(o => (o.weapons || []).forEach(add));
      const os = (g.options || []).map(o => [o.name, o.pts || 0]); if (os.length > 1 || os.some(o => o[1])) opt.push([`${m.name}: ${g.name}`.replace(/^(.+): \1 /, '$1: '), os]); }
  }
  if (!st.length && u.stats) st.push(ST(u.name, u.stats));
  const ab = (u.abilities || []).filter(a => !/^invulnerable save$/i.test(a.name)).map(a => [a.name, tx(a.desc)]);
  const lead = (u.abilities || []).find(a => a.name === 'Leader'); const ld = lead ? (tx(lead.desc).match(/^\s*-\s*(.+)$/gm) || []).map(x => x.replace(/^\s*-\s*/, '').replace(/\s*\*+$/, '').trim()) : [];
  return { n: u.name, r: u.role || '', kw: u.keywords || [], ...(u.enhancements ? { en: true } : {}), st, iv: inv(u), core: (u.coreRules || []).filter(c => !/invulnerable/i.test(c.name)).map(c => c.value ? `${c.name} ${c.value}` : c.name),
    ab, w: [...weapons.values()], ...(u.legend ? { lg: true } : {}), comp: ms.map(m => [m.name, m.min ?? 1, m.max ?? m.min ?? 1]), opt, ld, b: u.baseSize || '', c: copies(u), ar: u.armyRules || [] };
}
for (const f of readdirSync(OUT)) if (f.endsWith('.json')) unlinkSync(new URL(f, OUT));
const index = { source: 'IRONBUILT community datasets', url: 'https://github.com/IRONBUILT-LLC/ironbuilt-data', license: 'CC BY-SA 4.0 – IRONBUILT community', version: D.version, rules: D.rulesRevision, title: D.rulesTitle, built_at: new Date().toISOString(), factions: [] };
const points = { v: D.rulesRevision, label: D.rulesTitle, version: D.version, f: {} };
for (const [name, F] of Object.entries(D.factions)) {
  const units = (F.data && F.data.units) || []; const dd = F.detData || {};
  const u = {}; for (const x of units) u[norm(x.name)] = unit(x);
  const d = {}; for (const [k, v] of Object.entries(dd)) if (!k.startsWith('_') && v) d[norm(k)] = { n: k, dp: v.dp ?? null, rn: v.ruleName || '', r: tx(v.rule), s: (v.stratagems || []).map(s => [s.name, s.type || '', s.cp ?? '', tx(s.when), tx(s.target), tx(s.effect)]) };
  const e = {}; for (const x of (F.data && F.data.enhancements) || []) e[norm(x.detachment) + '|' + norm(x.name)] = { n: x.name, d: x.detachment, c: x.pts, tx: tx(x.desc) };
  const ar = dd._armyRule ? [dd._armyRule.name || '', tx(dd._armyRule.rule)] : null;
  const file = slug(name) + '.json';
  writeFileSync(new URL(file, OUT), JSON.stringify({ n: name, ar, u, d, e }));
  index.factions.push({ n: name, k: norm(name), file, units: units.length, dets: Object.keys(d).length });
  points.f[norm(name)] = Object.fromEntries(units.map(x => { const o = unit(x); const wg = o.opt.flatMap(g => g[1]).filter(z => z[1] > 0); return [norm(x.name), { c: o.c, ...(wg.length ? { wg } : {}), ...(o.b ? { b: o.b } : {}), ...(x.legend ? { lg: 1 } : {}) }]; }));
  // enhancement costs ("detachment|enhancement") and Detachment Points, for builders that take their datasheets from elsewhere
  points.e = points.e || {}; points.dp = points.dp || {};
  points.e[norm(name)] = Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v.c]));
  points.fd = points.fd || {};
  points.fd[norm(name)] = Object.fromEntries(Object.entries(dd).filter(([k, v]) => !k.startsWith('_') && v && v.fd).map(([k, v]) => [norm(k), String(v.fd).split(/\s*[,/]\s*/).filter(Boolean)]));
  points.dp[norm(name)] = Object.fromEntries(Object.entries(dd).filter(([k, v]) => !k.startsWith('_') && v && v.dp != null).map(([k, v]) => [norm(k), +v.dp]));
}
// Event Companion layouts as pictures (deployment planner: "original" view next to the drawn board); matchups are unordered
try { const M = await load('datasets/wh40k-11e-maps.json');
  writeFileSync(new URL('maps.json', OUT), JSON.stringify({ version: M.version, note: M.note || '', key: M.key && M.key.image, maps: (M.layouts || []).map(l => ({ a: l.attacker.disposition, b: l.defender.disposition, l: l.layout, mission: l.attacker.mission, page: l.page, img: l.image })) }));
  index.maps = (M.layouts || []).length; } catch (err) { console.warn('maps', err.message); }
writeFileSync(new URL('index.json', OUT), JSON.stringify(index, null, 1));
writeFileSync(new URL('points.json', OUT), JSON.stringify(points));
console.log(`ironbuilt ${D.version} (${D.rulesTitle}): ${index.factions.length} factions, ${index.factions.reduce((a, f) => a + f.units, 0)} units`);
