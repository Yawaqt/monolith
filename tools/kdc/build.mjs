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
writeFileSync(new URL('index.json', OUT), JSON.stringify(index, null, 1));
console.log(`40kdc ${pkgVersion}: ${index.factions.length} factions, ${index.factions.reduce((a, f) => a + f.units, 0)} units`);
