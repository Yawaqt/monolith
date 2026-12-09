// Builds assets/data/kdc/<faction>.json for the list builder from the 40kdc dataset (https://github.com/wn-mitch/40kdc-data, CC BY 4.0, © Alpaca Software and the 40kdc community).
// Changes made: reshaped into the compact format the list builder reads; ability texts are 40kdc's generated descriptions (no GW rules text).
// Run: cd tools/kdc && npm install && node build.mjs   (the weekly GitHub workflow does this)
import * as K from '@alpaca-software/40kdc-data';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';

const OUT = new URL('../../assets/data/kdc/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const D = K.dataset;
const pkgVersion = JSON.parse(readFileSync(new URL('node_modules/@alpaca-software/40kdc-data/package.json', import.meta.url))).version;

const all = coll => coll.all.map(v => v.raw || v);
const units = all(K.units), dets = all(K.detachments), enhs = all(K.enhancements), facs = all(K.factions);
const wopts = all(K.wargearOptions), fdisp = all(K.forceDispositions), wkw = all(K.weaponKeywords);
const weap = new Map(all(K.weapons).map(w => [w.id, w]));
const lead = new Map(); for (const a of D.leaderAttachments) lead.set(a.leader_id, a);
const comp = new Map(); for (const c of D.unitCompositions) comp.set(c.unit_id, c);
const fdName = new Map(fdisp.map(f => [f.id, f.name])), kwName = new Map(wkw.map(k => [k.id, k.name]));
const uName = new Map(units.map(u => [u.id, u.name])), wName = id => (weap.get(id) || {}).name || id.replace(/-/g, ' ');
const ab = id => { try { return K.abilities.get(id); } catch { try { return K.abilities.getAny(id); } catch { return null; } } };
const desc = id => { if (!id) return ''; const a = ab(id); try { return a ? a.describe() : ''; } catch { return ''; } };
const abName = id => { const a = ab(id); return a ? a.name : cap(String(id).replace(/-/g, ' ')); };
const cap = s => String(s).replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
const tk = v => Array.isArray(v) ? v.map(cap).join('/') : cap(v || '');

function wkText(k) {
  const n = kwName.get(k.keyword_id) || cap(k.keyword_id.replace(/-/g, ' ')); const p = k.parameters || {};
  if (k.keyword_id === 'anti') return `Anti-${tk(p.target_keyword)} ${p.threshold}+`;
  if (k.keyword_id === 'hunter') return `Hunter ${tk(p.target_keyword)}`;
  return p.value != null ? `${n} ${p.value}` : n;
}
const fmtR = r => typeof r === 'number' ? r + '"' : String(r ?? '');
const ap = v => v == null ? '' : v === 0 ? '0' : String(v);
function weaponRows(ids) {
  const out = []; const seen = new Set();
  for (const id of ids || []) { const w = weap.get(id); if (!w || seen.has(id)) continue; seen.add(id);
    for (const p of w.profiles || []) { const s = p.stats || {}; const melee = w.type === 'melee' || p.range === 'Melee';
      out.push([p.name || w.name, fmtR(p.range), melee ? 'Melee' : 'Ranged', String(s.A ?? ''), s.BS != null ? s.BS + '+' : s.WS != null ? s.WS + '+' : 'N/A', String(s.S ?? ''), ap(s.AP), String(s.D ?? ''), (p.keywords || []).map(wkText).join(', ')]); } }
  return out.sort((a, b) => (a[2] === 'Melee') - (b[2] === 'Melee'));
}
// wargear option → { t: text the list builder parses for "how many", c: choices }
function optText(o) {
  const mc = o.model_constraint || {}; const who = mc.model_name ? `${mc.model_name} model` : 'model';
  const rep = (o.replaces || []).length ? `its ${[...new Set(o.replaces)].map(wName).join(' and ')} replaced with` : 'equipped with';
  let head;
  if (mc.per_n_models) head = `For every ${mc.per_n_models} models, 1 ${who} can have ${rep}`;
  else if (mc.any_number && mc.max_count) head = `Up to ${mc.max_count} ${who}s can each have ${rep}`;
  else if (mc.any_number) head = `Any number of models${mc.model_name ? ` (${mc.model_name})` : ''} can each have ${rep}`;
  else if (mc.max_count) head = `${mc.max_count} ${who}${mc.max_count > 1 ? 's' : ''} can have ${rep}`;
  else head = `This ${who} can have ${rep}`;
  const bundle = arr => { const c = new Map(); for (const id of arr) c.set(id, (c.get(id) || 0) + 1); return [...c].map(([id, n]) => (n > 1 && (o.replaces || []).filter(x => x === id).length !== n ? n + '× ' : '') + wName(id)).join(' + '); };
  const choices = o.replacement_choice ? o.replacement_choice.map(bundle) : o.replacement ? [bundle(o.replacement)] : [];
  return { t: head + (choices.length > 1 ? ' one of the following:' : ':'), c: choices };
}
// models with their bases: [name, min, max, shape r|o|h|?, width mm, length mm, hull id]
function modelBases(u) {
  const c = comp.get(u.id); const ms = c ? c.models || [] : [];
  const one = (m, b) => { b = b || {}; const sh = b.shape === 'round' ? 'r' : b.shape === 'oval' || b.shape === 'flying-base' ? 'o' : b.shape === 'hull' ? 'h' : '?';
    return [m.name || u.name, m.min ?? 1, m.max ?? m.min ?? 1, sh, b.diameter || b.width || 0, b.diameter || b.length || 0, m.hull_shape_id || null]; };
  if (ms.length) return ms.map(m => one(m, m.base_size_mm || u.base_size_mm));
  const mc = u.model_count || {}; return [one({ name: u.name, min: mc.min || 1, max: mc.max || mc.min || 1 }, u.base_size_mm)];
}
function compLines(c) {
  if (!c) return [];
  return (c.models || []).map(m => `${m.min === m.max ? m.min : `${m.min}–${m.max}`} ${m.name}`);
}
function pointsRows(u) {
  return (u.points || []).map(p => [p.unit_count_min || 1, p.unit_count_max == null ? 0 : p.unit_count_max, p.cost, p.models_max || p.models]);
}
function sheet(u) {
  const role = u.attachment_role; const la = lead.get(u.id);
  return {
    i: u.id, n: u.name, kw: u.keywords || [], fk: u.faction_keywords || [], lg: !!u.is_legend, sup: role === 'support', xfk: u.excluded_faction_keywords || [],
    ld: la ? la.eligible_bodyguard_ids || [] : [], ldk: la ? la.eligible_bodyguard_keywords || [] : [],
    m: (u.profiles || []).map(p => [p.name, p.M != null ? p.M + '"' : '-', String(p.T ?? ''), p.Sv != null ? p.Sv + '+' : '-', p.invuln_sv ? String(p.invuln_sv) : '-', String(p.W ?? ''), p.Ld != null ? p.Ld + '+' : '-', String(p.OC ?? '')]),
    w: weaponRows(u.weapon_ids),
    ab: (u.ability_ids || []).map(id => [abName(id), 'Datasheet', desc(id), '']),
    uc: compLines(comp.get(u.id)),
    o: wopts.filter(o => o.unit_id === u.id).map(optText),
    lo: '',
    c: pointsRows(u),
    wg: (u.wargear_costs || []).map(x => [wName(x.item_id), x.cost]),
    pv: !!u.points_provisional,
    mb: modelBases(u),
  };
}

const index = { source: '40kdc-data', package: pkgVersion, built_at: new Date().toISOString(), license: 'CC BY 4.0 – Alpaca Software and the 40kdc community', factions: [] };
const facView = id => K.factions.get(id);
for (const f of facs) {
  const us = units.filter(u => u.faction_id === f.id && !(u.game_modes && u.game_modes.length && !u.game_modes.includes('matched-play')));
  const ds = us.map(sheet);
  const myDets = dets.filter(d => d.faction_id === f.id && !(d.game_modes && d.game_modes.length && !d.game_modes.includes('matched-play')));
  const det = myDets.map(d => ({ i: d.id, n: d.name, dp: d.detachment_points, fd: (d.force_dispositions || []).map(x => fdName.get(x) || cap(x.replace(/-/g, ' '))), tags: d.tags || [],
    req: (d.restrictions && d.restrictions.required_keywords) || [], rule: (d.detachment_rule_ids || [d.detachment_rule_id]).filter(Boolean).map(id => [abName(id), desc(id)]) }));
  // enhancements with the units that may take them (checked with 40kdc's own rule)
  const pool = [...us, ...(f.parent_faction_id ? units.filter(u => u.faction_id === f.parent_faction_id) : [])].map(u => { try { return K.units.getInFaction(u.id, u.faction_id); } catch { return null; } }).filter(Boolean);
  const enh = enhs.filter(e => myDets.some(d => d.id === e.detachment_id)).map(e => {
    let ok = []; try { ok = pool.filter(v => K.canTakeEnhancement(D, e, v)).map(v => v.name); } catch { ok = []; }
    return { n: e.name, d: e.detachment_id, c: e.cost, up: !!e.upgrade_tag, nc: !!e.equipable_by_non_character, eh: !!e.equipable_by_epic_hero, cnt: e.counts_toward_enhancement_limit !== false, tx: desc(e.ability_id), only: ok, pv: !!e.points_provisional };
  });
  const doc = { id: f.id, name: f.name, parent: f.parent_faction_id || null, dataslate: (f.game_version || {}).dataslate || '', rules: (f.faction_rule_ids || []).map(id => [abName(id), desc(id)]), ds, det, enh };
  writeFileSync(new URL(f.id + '.json', OUT), JSON.stringify(doc));
  index.factions.push({ id: f.id, name: f.name, parent: f.parent_faction_id || null, units: ds.length, dets: det.length });
}
index.factions.sort((a, b) => a.name.localeCompare(b.name));

// ---------- deployment planner: 11th edition terrain layouts (board space, inches, y down, 60 × 44) and vehicle hull outlines
const r2 = v => Math.round(v * 100) / 100;
// Douglas–Peucker: the curvy terrain outlines have hundreds of points; 0.04" is far below what anyone sees on the board
function simplify(a, eps = 0.04) {
  if (a.length < 4) return a;
  const d = (p, s, e) => { const dx = e.x - s.x, dy = e.y - s.y, L = Math.hypot(dx, dy) || 1e-9; return Math.abs(dy * p.x - dx * p.y + e.x * s.y - e.y * s.x) / L; };
  const rec = (lo, hi, out) => { let mx = 0, ix = -1; for (let i = lo + 1; i < hi; i++) { const v = d(a[i], a[lo], a[hi]); if (v > mx) { mx = v; ix = i; } }
    if (mx > eps) { rec(lo, ix, out); rec(ix, hi, out); } else out.push(a[lo]); };
  // closed outline (start ≈ end): split at the point farthest from the start, otherwise everything collapses onto one line
  let k = 0, mx = -1; for (let i = 1; i < a.length; i++) { const v = Math.hypot(a[i].x - a[0].x, a[i].y - a[0].y); if (v > mx) { mx = v; k = i; } }
  const out = []; rec(0, k, out); rec(k, a.length - 1, out); out.push(a[a.length - 1]); return out;
}
const pts = (a, simp) => (simp ? simplify(a) : a).map(p => [r2(p.x), r2(p.y)]);
const pats = new Map(all(K.deploymentPatterns).map(p => [p.id, p]));
const tpls = all(K.terrainTemplates);
// zone shapes: polygons, or rectangles given as width × height from the position
const shapePts = (z) => { const sh = z.shape || {}; const ox = (z.position || {}).x || 0, oy = (z.position || {}).y || 0;
  const raw = sh.points ? sh.points : sh.type === 'rectangle' ? [{ x: 0, y: 0 }, { x: sh.width, y: 0 }, { x: sh.width, y: sh.height }, { x: 0, y: sh.height }] : [];
  return raw.map(p => ({ x: p.x + ox, y: p.y + oy })); };
// footprints that touch form one terrain area (the eye icon in the event companion layouts); 40kdc links only the central pair,
// so touching areas (gap under 0.05") are joined into one group g as well
function linkTouching(pieces) {
  const A = pieces.filter(p => p.t === 'a'); const par = A.map((_, i) => i); const f = i => par[i] === i ? i : (par[i] = f(par[i]));
  const segd = ([px, py], [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1e-9; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)); return Math.hypot(ax + t * dx - px, ay + t * dy - py); };
  const d1 = (P, Q) => Math.min(...P.map(p => Math.min(...Q.map((q, i) => segd(p, q, Q[(i + 1) % Q.length])))));
  const box = P => [Math.min(...P.map(p => p[0])), Math.min(...P.map(p => p[1])), Math.max(...P.map(p => p[0])), Math.max(...P.map(p => p[1]))];
  const bb = A.map(a => box(a.v));
  for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) {
    const [a, b] = [bb[i], bb[j]]; if (a[0] > b[2] + .1 || b[0] > a[2] + .1 || a[1] > b[3] + .1 || b[1] > a[3] + .1) continue;
    if ((A[i].g && A[i].g === A[j].g) || Math.min(d1(A[i].v, A[j].v), d1(A[j].v, A[i].v)) < 0.05) par[f(i)] = f(j); }
  const size = new Map(); A.forEach((_, i) => size.set(f(i), (size.get(f(i)) || 0) + 1));
  A.forEach((a, i) => { const r = f(i); if (size.get(r) > 1) a.g = A[r].g || 'linked-' + A[r].a; else delete a.g; });
}
const layouts = all(K.terrainLayouts).filter(l => l.mission_matchup_id).map(l => {
  const pat = pats.get(l.deployment_pattern_id) || {}; let pieces = [];
  // a: the terrain area a piece belongs to (features are "<area>--feature-n"); g: areas linked into one terrain area (the eye icon in the event companion)
  const grp = new Map((l.pieces || []).filter(p => p.link_group).map(p => [p.id, p.link_group]));
  try { pieces = K.resolveLayout(l, tpls).map(p => { const a = String(p.id || '').split('--')[0];
    return { t: p.piece_type === 'feature' ? 'f' : 'a', c: p.terrain_category || '', fl: p.floor || 0, v: pts(p.vertices, true), w: (p.walls || []).map(w => ({ p: pts(w.points, true), th: w.thickness || 0.5 })), a, ...(p.piece_type !== 'feature' && grp.has(p.id) ? { g: grp.get(p.id) } : {}) }; }); } catch (e) { console.warn('layout', l.id, e.message); }
  linkTouching(pieces);
  const objs = (l.pieces || []).filter(p => p.is_objective && p.objective).map(p => [r2(p.objective.position.x), r2(p.objective.position.y), p.objective_role || '']);
  return { id: l.id, name: l.name, mu: l.mission_matchup_id, v: l.variant, dp: pat.id || l.deployment_pattern_id, dpn: pat.name || '',
    zones: (pat.zones || []).map(z => ({ pl: z.player, n: z.name, p: pts(shapePts(z)) })), ter: (pat.territories || []).map(z => ({ pl: z.player, p: pts(shapePts(z)) })),
    obj: objs.length ? objs : pts(pat.objectives || []).map(p => [...p, '']), pieces };
});
const mus = all(K.missionMatchups).map(m => ({ id: m.id, a: fdName.get(m.disposition) || m.disposition, b: fdName.get(m.opponent_disposition) || m.opponent_disposition, mission: m.mission_id }));
const hulls = Object.fromEntries(all(K.hullShapes).map(h => [h.id, { n: h.name, p: pts(h.points, true) }]));
writeFileSync(new URL('deploy.json', OUT), JSON.stringify({ layouts, matchups: mus, hulls }));
index.layouts = layouts.length;
writeFileSync(new URL('index.json', OUT), JSON.stringify(index, null, 1));
console.log(`40kdc ${pkgVersion}: ${index.factions.length} factions, ${index.factions.reduce((a, f) => a + f.units, 0)} units`);
