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
// model entries can be groups of models ({isGroup, models: […]}): flatten them
const flat = ms => (ms || []).flatMap(m => m && m.isGroup && Array.isArray(m.models) ? flat(m.models) : [m]);
function unit(u) {
  const ms = flat(u.models); const weapons = new Map(); const add = w => { const k = w && w.name ? w.name + '|' + (/melee/i.test(w.type || w.Range || '') ? 'M' : 'R') : ''; if (k && !weapons.has(k)) weapons.set(k, W(w)); }; // a weapon with a ranged and a melee profile of the same name (Laser Lance) keeps both
  // stat lines: models without their own stats use the unit's (Boyz W1, only the Nob has its own line); smap: model name → line
  const st = []; const seenSt = new Map(); const opt = []; const smap = {};
  const line = (name, stats) => { const r = ST(name, stats); const k = r.slice(1).join('|'); if (!seenSt.has(k)) { seenSt.set(k, st.length); st.push(r); } return seenSt.get(k); };
  if (u.stats && ms.some(m => !m.stats)) line(u.name, u.stats);
  for (const m of ms) {
    if (m.stats) smap[m.name] = line(m.name, m.stats); else if (u.stats) smap[m.name] = line(u.name, u.stats);
    (m.default || []).forEach(add);
    for (const g of m.groups || []) { (g.options || []).forEach(o => (o.weapons || []).forEach(add));
      const os = (g.options || []).map(o => [o.name, o.pts || 0]); if (os.length > 1 || os.some(o => o[1])) opt.push([`${m.name}: ${g.name}`.replace(/^(.+): \1 /, '$1: '), os]); }
  }
  if (!st.length && u.stats) line(u.name, u.stats);
  const ab = (u.abilities || []).filter(a => !/^invulnerable save$/i.test(a.name)).map(a => [a.name, tx(a.desc)]);
  // "can be attached to the following unit(s): ■ A ■ B" – bullets on their own lines or inline; notes after the list ("You can attach …") are not units
  const lead = (u.abilities || []).find(a => a.name === 'Leader');
  const ld = lead ? (() => { const t = tx(lead.desc); const i = t.search(/following units?:?/i); const body = (i >= 0 ? t.slice(i).replace(/^following units?:?/i, '') : t).replace(/^\s+/, '');
    return body.split(/\n\s*\n/)[0].split(/[\n■•▪●,]|(?:^|\s)[-*]\s|\s+or\s+/).map(x => x.replace(/\s*[*†‡]+$/, '').replace(/\s*\(.*\)\s*$/, '').replace(/[.;]$/, '').trim())
      .filter(x => x && x.length <= 60 && /^[A-Z0-9'’]/.test(x) && x.split(/\s+/).length <= 8 && !/^(you|this|if|each|while|when|the|that|unless|note|and|with)\b/i.test(x)); })() : [];
  return { n: u.name, r: u.role || '', kw: u.keywords || [], ...(u.enhancements ? { en: true } : {}), st, smap, iv: inv(u), core: (u.coreRules || []).filter(c => !/invulnerable/i.test(c.name)).map(c => c.value ? `${c.name} ${c.value}` : c.name),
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
  const arParts = r => ((r && r.parts) || []).filter(p => p.name && p.desc).map(p => [p.name, tx(p.desc)]); // e.g. the Agile Manoeuvres of Battle Focus
  const ar = dd._armyRule ? [dd._armyRule.name || '', [tx(dd._armyRule.rule), ...arParts(dd._armyRule).map(([n, d]) => `${n}: ${d}`)].join('\n\n')] : null;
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
// ---------- the admin list builder takes ALL its data from here: one document per army in the list builder's format
// (same faction ids as before, so saved lists keep working). Space Marine chapters are own entries with parent
// adeptus-astartes; their detachments: the 40kdc files (if present) say which chapter a detachment belongs to, else the
// rules text names the chapter, else the chapter of the detachment before it (IRONBUILT lists them chapter by chapter).
const LB = new URL('lb/', OUT); mkdirSync(LB, { recursive: true }); for (const f of readdirSync(LB)) unlinkSync(new URL(f, LB));
const KDC = new URL('../kdc/', OUT);
const kdcDoc = id => { try { return JSON.parse(readFileSync(new URL(id + '.json', KDC), 'utf8')); } catch { return null; } };
const lbIndex = { source: 'IRONBUILT community datasets', license: index.license, version: D.version, dataslate: D.rulesRevision, title: D.rulesTitle, built_at: index.built_at, factions: [] };
const names = Object.keys(D.factions); const use = names.filter(n => !(!/\(Codex\)$/.test(n) && names.includes(n + ' (Codex)')));
const fid = n => slug(n.replace(/\s*\(Codex\)$/, ''));
const baseOf = (u, mname) => { const det = String(u.baseSizeDetail || ''); for (const part of det.split('·').slice(1)) { const [who, sz] = part.split(':'); if (sz && who.split(',').map(x => x.trim()).includes(mname)) return sz.trim(); } return String(u.baseSize || '').split(',')[0].trim(); };
const mbOf = (u, ms) => ms.map(m => { const b = baseOf(u, m.name); const o = b.match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/i), r = b.match(/(\d+(?:\.\d+)?)\s*mm/i);
  return [m.name, m.min ?? 1, m.max ?? m.min ?? 1, /hull/i.test(b) ? 'h' : o ? 'o' : 'r', o ? +o[1] : r ? +r[1] : 0, o ? +o[2] : r ? +r[1] : 0, null]; });
// composition and wargear as IRONBUILT models it: model slots (variants inside a group share the group's total),
// per-model option groups (pick one / add-ons), and caps ("for every 5 models up to 1 …", "max 2 …")
const num = v => v == null || v === '' ? null : +v;
function compModel(u) {
  const slots = [], tot = [], caps = [];
  const capOf = c => ({ n: c.name || '', ids: c.ids || [], keys: [...(c.optKeys || []), ...(c.weapKeys || [])].map(norm), per: num(c.per), pm: num(c.perMax), max: num(c.max), sa: num(c.scaleAt ?? c.unitScaleAt), sm: num(c.scaleMax ?? c.unitScaleMax) });
  const slot = (m, g) => ({ id: m.id || slug(m.name), n: m.name, dw: [...(m.default || []).reduce((mp, w) => mp.set(w.name, Math.max(mp.get(w.name) || 0, w.__count || 1)), new Map())], min: num(m.min) ?? 1, max: num(m.max) ?? num(m.min) ?? 1, g, ...(m.unitScaleAt ?? m.scaleAt ? { sa: num(m.unitScaleAt ?? m.scaleAt), sm: num(m.unitScaleMax ?? m.scaleMax) } : {}),
    grp: (m.groups || []).map(gr => ({ n: gr.label || gr.name || '', min: num(gr.min) ?? 0, max: num(gr.max), def: gr.default || null, tg: !!gr.toggle, per: num(gr.per), pm: num(gr.perMax), um: num(gr.unitMax), sa: num(gr.scaleAt ?? gr.unitScaleAt), sm: num(gr.scaleMax ?? gr.unitScaleMax),
      o: (gr.options || []).map(o => ({ id: o.id || slug(o.name), n: o.name, p: o.pts || 0, w: [...new Set((o.weapons || []).map(w => w.name))], max: num(o.max), um: num(o.unitMax), per: num(o.per), pm: num(o.perMax), ...(o.requiresOption ? { req: o.requiresOption } : {}), ...(o.ability ? { ab: String(o.ability).trim() } : {}) })) })) });
  for (const m of u.models || []) {
    if (m && m.isGroup && Array.isArray(m.models)) { const gi = tot.length; tot.push({ n: m.name, min: num(m.min) ?? 0, max: num(m.max) ?? 99 }); for (const x of flat(m.models)) slots.push(slot(x, gi)); (m.capGroups || []).forEach(c => caps.push(capOf(c))); }
    else if (m) { slots.push(slot(m, -1)); (m.capGroups || []).forEach(c => caps.push(capOf(c))); }
  }
  return slots.length ? { slots, tot, caps } : null;
}
function lbUnit(u) {
  const x = unit(u); const fm = flat(u.models); const ms = fm.length ? fm : [{ name: u.name, min: 1, max: 1 }];
  const fk = x.kw.filter(z => /^Faction: /.test(z)).map(z => z.slice(9));
  const defs = []; for (const m of ms) { const w = (m.default || []).map(d => (d.__count > 1 ? d.__count + ' ' : '') + d.name); if (w.length) defs.push(`${ms.length > 1 ? m.name + ': ' : ''}${w.join(', ')}`); }
  const o = []; for (const m of ms) for (const g of m.groups || []) { const os = g.options || []; if (os.length < 2 && !os.some(z => z.pts)) continue;
    const many = (m.max ?? 1) > 1; o.push({ t: `${many ? `Any number of ${m.name} models can each take` : `${m.name}:`} ${g.name}${g.max > 1 ? ` (up to ${g.max})` : ''} – one of the following:`, c: os.map(z => z.pts ? `${z.name} (+${z.pts})` : z.name) }); }
  const wg = []; for (const m of ms) for (const g of m.groups || []) for (const z of g.options || []) if (z.pts && !wg.some(w => w[0] === z.name)) wg.push([z.name, z.pts]);
  return { i: slug(u.name), n: u.name, kw: x.kw.filter(z => !/^Faction: /.test(z)), fk, lg: !!u.legend, sup: (u.abilities || []).some(a => a.name === 'Support'), xfk: [], ld: x.ld.map(slug), ldk: [],
    m: x.st.map(r => [r[0], r[1], r[2], r[3], x.iv ? x.iv.replace(/\+$/, '') : '-', r[4], r[5], r[6]]), ...(Object.keys(x.smap || {}).length && x.st.length > 1 ? { ms: x.smap } : {}), w: x.w.map(w => [w[0], w[2], w[1] === 'M' ? 'Melee' : 'Ranged', w[3], w[4], w[5], w[6], w[7], w[8]]),
    ab: [...x.core.map(c => [c, 'Core', '', '']), ...x.ab.map(a => [a[0], 'Datasheet', a[1], ''])], uc: x.comp.map(c => `${c[1] === c[2] ? c[1] : c[1] + '–' + c[2]} ${c[0]}`),
    ...(() => { const cm = compModel(u); return cm ? { cm, o: [], wg: [] } : { o, wg }; })(), lo: defs.join('; '), c: (() => { const cm = compModel(u); const rows = x.c.flatMap(([f, to, z]) => z.map(([m, p]) => [f, to, p, m]));
      // points given per unit without a model count: use the smallest legal composition as its size
      const least = cm ? cm.tot.reduce((a, G) => a + G.min, 0) + cm.slots.filter(s => s.g < 0).reduce((a, s) => a + s.min, 0) : 1;
      return rows.map(r => [r[0], r[1], r[2], Math.max(r[3], least)]); })(), pv: false, mb: mbOf(u, ms), ...(x.b ? { b: x.b } : {}) };
}
const chapterDocs = {}; // kdc chapter id -> its detachment names (hint)
for (const n of use) {
  const F = D.factions[n]; const id = fid(n); const units = (F.data && F.data.units) || []; const dd = F.detData || {};
  const ds = units.filter(u => (u.ptsTable || u.ptsTiers || u.ptsCopies)).map(lbUnit);
  // IRONBUILT has no leader text for some characters: take 40kdc's list of units they can lead (same unit ids)
  { const kd = kdcDoc(id); const kld = new Map(((kd && kd.ds) || []).map(x => [norm(x.n), x.ld || []]));
    for (const d of ds) if (!d.ld.length && kld.get(norm(d.n)) && kld.get(norm(d.n)).length) d.ld = kld.get(norm(d.n)); }
  // leader targets by name → the unit ids of this army: exact, else datasheets that start with the name ("Acolyte Hybrids" → "… with Autopistols"), else spelled together ("Plague Bearers" → Plaguebearers)
  { const ids = ds.map(d => d.i); const flatId = t => t.replace(/-/g, '');
    for (const d of ds) { if (d.ld.some(t => /battleline/.test(t))) d.ldk = [...new Set([...(d.ldk || []), 'Battleline'])]; d.ld = d.ld.filter(t => !/battleline/.test(t)).map(t => t.replace(/-units?$/, '')); }
    for (const d of ds) d.ld = [...new Set(d.ld.flatMap(t => ids.includes(t) ? [t] : (() => { const pre = ids.filter(x => x.startsWith(t + '-')); if (pre.length) return pre; const f = ids.filter(x => flatId(x) === flatId(t) || flatId(x) === flatId(t) + 's' || flatId(x) + 's' === flatId(t)); if (f.length) return f;
      // several names run together ("Infractors Tormentors", "Poxwalkers unit"): every unit id that appears inside as whole words
      const inside = ids.filter(x => ('-' + t + '-').includes('-' + x + '-')); return inside.length ? inside : [t]; })()))]; }
  const detNames = Object.keys(dd).filter(k => !k.startsWith('_') && dd[k]);
  const kd = kdcDoc(id); const kReq = new Map(((kd && kd.det) || []).map(d => [norm(d.n), d.req || []]));
  const chapters = id === 'adeptus-astartes' ? [...new Set(units.flatMap(u => (u.keywords || []).filter(k => /^Faction: /.test(k)).map(k => k.slice(9))).filter(c => c !== 'Adeptus Astartes'))] : [];
  const kChap = new Map(); for (const c of chapters) { const cd = kdcDoc(slug(c)); for (const d of (cd && cd.det) || []) if (!kReq.has(norm(d.n)) || (d.req || []).length) kChap.set(norm(d.n), c); }
  let prev = null; const det = detNames.map(k => { const v = dd[k]; let req = [];
    if (chapters.length) { const t = [v.rule || '', ...(v.stratagems || []).map(s => `${s.target} ${s.effect}`), ...((F.data.enhancements || []).filter(e => e.detachment === k).map(e => e.desc))].join(' ').toUpperCase();
      const hit = chapters.filter(c => t.includes(c.toUpperCase()));
      const known = kChap.get(norm(k)) || (kReq.has(norm(k)) ? (kReq.get(norm(k))[0] || '') : null); // '' = all chapters
      const ch = known != null ? known : hit.length === 1 ? hit[0] : prev; req = ch ? [ch] : []; prev = ch || (known === '' ? null : prev); }
    return { i: slug(k), n: k, dp: v.dp ?? 1, fd: String(v.fd || '').split(/\s*[,/]\s*/).filter(Boolean), tags: [], req, rule: v.rule ? [[v.ruleName || k, tx(v.rule)]] : [], st: (v.stratagems || []).map(s => [s.name, s.type || '', s.cp ?? '', tx(s.when), tx(s.target), tx(s.effect)]), ...(v.chapterAllies ? { ca: { ch: v.chapterAllies.chapter, lim: v.chapterAllies.limits || {}, ef: v.chapterAllies.enhFrom || k } } : {}) }; });
  const enh = ((F.data && F.data.enhancements) || []).filter(e => detNames.includes(e.detachment)).map(e => ({ n: e.name, d: slug(e.detachment), c: e.pts, up: !!e.upgrade, nc: false, eh: !!e.corsairEnh, cnt: !e.corsairEnh, tx: tx(e.desc), only: null, pv: false, ...(e.unitEnh ? { un: true } : {}) }));
  // unitEnh: for any unit the text names (not only CHARACTERS); corsairEnh (Eldritch Raiders): one per ANHRATHE unit, not counted as one of the army's Enhancements
  const ar = dd._armyRule ? [[dd._armyRule.name || '', tx(dd._armyRule.rule), ((dd._armyRule.parts) || []).filter(p => p.name && p.desc).map(p => [p.name, tx(p.desc)])]] : [];
  writeFileSync(new URL(id + '.json', LB), JSON.stringify({ id, name: n.replace(/\s*\(Codex\)$/, ''), parent: null, dataslate: D.rulesRevision, rules: ar, ds, det, enh }));
  lbIndex.factions.push({ id, name: n.replace(/\s*\(Codex\)$/, ''), parent: null, units: ds.length, dets: det.length });
  for (const c of chapters) { writeFileSync(new URL(slug(c) + '.json', LB), JSON.stringify({ id: slug(c), name: c, parent: id, dataslate: D.rulesRevision, rules: [], ds: [], det: [], enh: [] }));
    lbIndex.factions.push({ id: slug(c), name: c, parent: id, units: ds.filter(u => u.fk.includes(c)).length, dets: det.filter(d => d.req.includes(c)).length }); }
}
// ---------- rule effects for the matchup tool (assets/data/ib/buffs/<army>.json): IRONBUILT's machine-readable buffs of
// army rules, detachment rules, stratagems, enhancements, auras and datasheet abilities (mathBuff / defBuff / context dataset)
{
  const BUF = new URL('buffs/', OUT); mkdirSync(BUF, { recursive: true });
  let CX = null; try { if (man.datasets.some(d => d.id === 'wh40k-11e-context')) CX = await load('datasets/wh40k-11e-context.json'); } catch (err) { console.warn('context', err.message); }
  const cut = t => t ? tx(String(t)).slice(0, 260) : undefined;
  const pack = (b, extra) => { const o = { ...b, ...extra }; if (o.desc) o.desc = cut(o.desc); if (o.note) o.note = cut(o.note); if (o.tier && o.tier.note) o.tier = { ...o.tier, note: cut(o.tier.note) }; return o; };
  const out = new Map(); const get = id => { if (!out.has(id)) out.set(id, { off: [], def: [] }); return out.get(id); };
  const supp = new Set((CX && CX.stratagems && CX.stratagems.suppress) || []);
  for (const [n, F] of Object.entries(D.factions)) {
    const id = slug(n.replace(/\s*\(Codex\)$/, '')); const B = get(id); const dd = F.detData || {}; const seen = new Set();
    for (const [k, v] of Object.entries(dd)) { if (!v || k.startsWith('_')) continue;
      for (const st of v.stratagems || []) { const key = `${k}::${st.name}`; if (supp.has(st.name) || supp.has(key)) continue;
        const fix = CX && CX.stratagems && CX.stratagems.gateFix && CX.stratagems.gateFix[key];
        const off = (CX && CX.stratagems.offence[key]) || st.mathBuff, def = (CX && CX.stratagems.defence[key]) || st.defBuff;
        const base = { id: 'st:' + slug(k) + ':' + slug(st.name), name: st.name, src: 'strat', detachment: k, cp: st.cp ?? null, when: cut(st.when) };
        for (const x of [].concat(off || [])) { B.off.push(pack({ ...x, ...(fix || {}) }, base)); seen.add(key); }
        for (const x of [].concat(def || [])) B.def.push(pack(x, { ...base, id: base.id + ':d' })); } }
    const ar = dd._armyRule; for (const [i, pt] of ((ar && ar.parts) || []).entries()) { if (pt.mathBuff) B.off.push(pack(pt.mathBuff, { id: `ar:${id}:${i}`, name: pt.name, src: 'army' })); if (pt.defBuff) B.def.push(pack(pt.defBuff, { id: `ar:${id}:${i}:d`, name: pt.name, src: 'army' })); }
    if (CX) {
      const fxs = [...new Set([CX.factions[n], CX.factions[n.replace(/\s*\(Codex\)$/, '')], ...(id === 'adeptus-astartes' ? [CX.factions.Deathwatch] : [])].filter(Boolean))]; const kind = x => ({ 'army-rule': 'army', 'detachment-rule': 'det', stratagem: 'strat', 'character-aura': 'aura', datasheet: 'unit', wargear: 'unit' })[(x.source || {}).kind] || 'army';
      if (!B._cx) { B._cx = true; for (const fx of fxs) { for (const x of fx.offence || []) B.off.push(pack(x, { src: kind(x), unit: (x.source || {}).unit, ability: (x.source || {}).ability, kw: (x.source || {}).keyword, ...(fx === CX.factions.Deathwatch ? { chapter: 'Deathwatch' } : {}) }));
        for (const x of fx.defence || []) B.def.push(pack(x, { src: kind(x), unit: (x.source || {}).unit, ability: (x.source || {}).ability, kw: (x.source || {}).keyword })); } }
      const en = new Set(((F.data && F.data.enhancements) || []).map(e => e.name));
      for (const [side, arr] of [['offence', 'off'], ['auras', 'off'], ['defence', 'def']]) for (const [key, x] of Object.entries((CX.enhancements || {})[side] || {})) {
        const [fa, nm] = key.includes('::') ? key.split('::') : [null, key]; if (!en.has(nm) || (fa && fa.replace(/\s*\(Codex\)$/, '') !== n.replace(/\s*\(Codex\)$/, ''))) continue;
        B[arr].push(pack(x, { id: `en:${slug(nm)}${side === 'auras' ? ':a' : ''}${arr === 'def' ? ':d' : ''}`, name: nm, src: side === 'auras' ? 'aura' : 'enh', enh: nm, aura: side === 'auras' || undefined })); }
    }
  }
  let nb = 0; for (const [id, B] of out) { delete B._cx; const ids = new Set(); for (const k of ['off', 'def']) B[k] = B[k].filter(x => { const i = x.id || (x.id = `${k}:${nb++}`); if (ids.has(i)) return false; ids.add(i); return true; });
    nb += B.off.length + B.def.length; writeFileSync(new URL(id + '.json', BUF), JSON.stringify({ id, built: D.rulesRevision, ...B })); }
  console.log(`buffs: ${nb} for ${out.size} armies`);
}
lbIndex.factions.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(new URL('index.json', LB), JSON.stringify(lbIndex, null, 1));
writeFileSync(new URL('index.json', OUT), JSON.stringify(index, null, 1));
writeFileSync(new URL('points.json', OUT), JSON.stringify(points));
console.log(`ironbuilt ${D.version} (${D.rulesTitle}): ${index.factions.length} factions, ${index.factions.reduce((a, f) => a + f.units, 0)} units`);
