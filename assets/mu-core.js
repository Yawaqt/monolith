// Matchup engine (no DOM): which army / detachment / stratagem / enhancement / aura / datasheet rules apply when one unit attacks
// another, and the MathHammer option sets for every weapon of the attacking unit with those rules applied.
// Rule effects: IRONBUILT's machine-readable buffs (assets/data/ib/buffs/<army>.json, CC BY-SA 4.0).
import { norm } from './lb-core.js?v=202612221616';
import { mhAttacker, mhTarget, weaponsOf, modelsOf, statFor } from './lb-tools.js?v=202612221616';

const N = s => norm(s);
const has = (set, k) => set.has(N(k));
// keyword selectors of a buff ({ keywordsAny, keywordsAll, keywordsNone, nameAny }) against a set of normalised keywords
export function selOk(sel, kws, name) {
  if (!sel) return true;
  if (sel.keywordsAny && !sel.keywordsAny.some(k => has(kws, k))) return false;
  if (sel.keywordsAll && !sel.keywordsAll.every(k => has(kws, k))) return false;
  if (sel.keywordsNone && sel.keywordsNone.some(k => has(kws, k))) return false;
  if (sel.nameAny && !sel.nameAny.some(n => N(name).includes(N(n)))) return false;
  if (sel.mark && !has(kws, sel.mark)) return false;
  return true;
}
// effects the simulation can take into account
const OFF = new Set(['hitMod', 'woundMod', 'bsMod', 'wsMod', 'bsSet', 'sMod', 'tMod', 'attacksMod', 'attacksSetTorrent', 'apMod', 'damageMod', 'damageSet', 'hitRerollOnes', 'hitRerollFull', 'hitRerollOne',
  'woundRerollOnes', 'woundRerollFull', 'woundRerollOne', 'damageRerollFull', 'damageRerollOne', 'attacksReroll', 'addsLethal', 'lethalHits', 'addsSustained', 'sustainedHits', 'addsDevastating', 'addsLance', 'addsBlast',
  'addsRapid', 'addsCleave', 'addsHeavy', 'ignoreCover', 'critHitOn', 'critWoundOn', 'addsAnti', 'ignoreHitMods', 'ignoreWoundMods', 'woundModIfSltT', 'woundModIfSleT', 'addsPrecision', 'rangeSet', 'miracleHit6', 'miracleWound6', 'branchingFates']);
const DEF = new Set(['miracleSave', 'miracleSaveAny', 'apWorsen', 'fnp', 'fnpMortal', 'inv', 'dmgReduction', 'hitPenalty', 'woundPenalty', 'woundPenaltyIfSgtT', 'coverGranted', 'tBuff', 'saveMod', 'svSet', 'dmgCap']);
const effOf = (b, def) => (def ? b.defEffect || b.effect : b.effect) || {};
export const supported = (b, def) => { const e = effOf(b, def); const ks = Object.keys(e).concat(Object.keys((b.byPhase || {}).ranged || {}), Object.keys((b.byPhase || {}).melee || {}));
  return ks.length > 0 && ks.some(k => (def ? DEF : OFF).has(k)) && !b.mhOnly && !b.ltOnly && !b.miracleDice && !b.aspectTokens && !b.psyCommunion; };

export const SRC = { army: ['Army Rule', 'Army Rule'], det: ['Detachment', 'Detachment'], strat: ['Stratagem', 'Stratagem'], enh: ['Enhancement', 'Enhancement'], aura: ['Aura', 'Aura'], unit: ['Datasheet', 'Datasheet'], strat2: ['Stratagem – andere Phase', 'Stratagem – other phase'] };

// side = { fac, list: { dets, units }, rows (validate rows), buffs: { off, def } }; unit = a top-level row with its attached leaders
export function members(side, row) { return [row, ...side.rows.filter(x => x.u.lead === row.u.uid)].filter(r => r.c); }
function unitInfo(side, row) {
  const ms = members(side, row); const kws = new Set(); const abn = new Set(); const names = new Set(); const enh = new Set();
  for (const r of ms) { for (const k of r.c.kws || []) kws.add(k); for (const a of r.c.abn || []) abn.add(a); names.add(N(r.c.name)); if (r.u.enh) enh.add(N(r.u.enh)); }
  return { ms, kws, abn, names, enh };
}
// rules of one side that can matter for this unit: [{ b, id, auto, ok, why }]
export function rulesFor(side, row, phase, other, otherRow, def) {
  const me = unitInfo(side, row), them = otherRow ? unitInfo(other, otherRow) : null; const dets = new Set((side.list.dets || []).map(N));
  const armyNames = new Set(side.rows.filter(r => r.c).map(r => N(r.c.name)));
  const ch = side.fac && side.fac.chapter ? N(side.fac.chapter) : null;
  const out = []; let miracle = false;
  for (const b of (def ? side.buffs.def : side.buffs.off) || []) {
    if (b.mhOnly || b.ltOnly || b.miracleDice || b.aspectTokens || b.psyCommunion || b.gate) { if (b.miracleDice || (def && /miracle/i.test(b.id || ''))) miracle = true; continue; } // MathHammer-only dice settings: replaced by the Acts of Faith below
    const sc = def ? (b.defScope || b.scope || 'all') : (b.scope || 'all'); if (sc !== 'all' && sc !== phase) continue;
    if (b.detachment && !dets.has(N(b.detachment))) continue;
    if (b.chapter && !(ch === N(b.chapter) || me.kws.has(N(b.chapter)) || (!ch && N(b.chapter) === 'CODEX'))) continue;
    if (b.src === 'enh' && !me.enh.has(N(b.enh || b.name))) continue;
    if (b.src === 'aura' && b.enh && !side.rows.some(r => r.u.enh && N(r.u.enh) === N(b.enh))) continue;
    if (b.src === 'unit' && !((b.ability && me.abn.has(N(b.ability))) || (b.unit && me.names.has(N(b.unit))))) continue;
    if (b.src === 'aura' && b.unit && !armyNames.has(N(b.unit)) && !me.names.has(N(b.unit))) continue;
    if (b.src === 'aura' && b.kw && !side.rows.some(r => r.c && (r.c.kws || []).includes(N(b.kw)))) continue; // e.g. orders need an OFFICER in the army
    if (b.requireAttached && b.unit && !me.names.has(N(b.unit))) continue;
    if (b.unlessAbility && me.abn.has(N(b.unlessAbility))) continue;
    // whose keywords: a "self model only" rule needs one member that has them; otherwise the unit as a whole
    const at = b.appliesTo; const okAt = b.selfModelOnly ? me.ms.some(r => selOk(at, new Set(r.c.kws), r.c.name)) : selOk(at, me.kws);
    if (!okAt) continue;
    if (them && !selOk(b.appliesToTarget, them.kws)) continue;
    if (def && b.protects && !selOk(b.protects, me.kws)) continue;
    const ok = supported(b, def);
    const auto = ok && !b.cond && (b.locked || b.defaultOn || (b.src === 'enh' && !b.group) || (b.src === 'unit' && !b.group) || (b.requireAttached && b.unit && me.names.has(N(b.unit))));
    out.push({ b, id: b.id, auto: !!auto, ok, sel: b.selfModelOnly ? me.ms.filter(r => selOk(at, new Set(r.c.kws), r.c.name)).map(r => r.u.uid) : null });
  }
  if (miracle && me.kws.has('ADEPTA SORORITAS')) {
    const m = (id, name, eff, note) => out.push({ b: { id, name, src: 'army', group: def ? 'aof-d' : 'aof', [def ? 'defEffect' : 'effect']: eff, note }, id, auto: false, ok: true, sel: null });
    if (def) m('aof:save', 'Act of Faith: saving throw → 6', { miracleSave: 1 }, 'One failed saving throw is replaced by a Miracle dice showing 6.');
    else { m('aof:hit', 'Act of Faith: Hit roll → 6', { miracleHit6: 1 }, 'One failed Hit roll is replaced by a Miracle dice showing 6 (Critical Hit).');
      m('aof:wound', 'Act of Faith: Wound roll → 6', { miracleWound6: 1 }, 'One failed Wound roll is replaced by a Miracle dice showing 6 (Critical Wound).'); }
  }
  return out;
}

const rrRank = { none: 0, one: 1, ones: 2, all: 3, fish: 3 };
const best = (a, b) => (rrRank[b] || 0) > (rrRank[a] || 0) ? b : a;
const addExpr = (e, n) => { const m = String(e).toUpperCase().match(/^(\d*D[36])([+-]\d+)?$/); if (m) { const k = (+m[2] || 0) + n; return m[1] + (k ? (k > 0 ? '+' : '') + k : ''); } return String(Math.max(0, (+e || 0) + n)); };
function offApply(o, e, ctx) {
  const v = x => typeof x === 'number' ? x : 1;
  for (const [k, x] of Object.entries(e)) switch (k) {
    case 'hitMod': o.hitMod += v(x); break; case 'woundMod': o.woundMod += v(x); break;
    case 'bsMod': if (ctx.ranged) o.skill = Math.max(2, o.skill - v(x)); break; case 'wsMod': if (!ctx.ranged) o.skill = Math.max(2, o.skill - v(x)); break; case 'bsSet': if (ctx.ranged) o.skill = Math.min(o.skill, x); break;
    case 'sMod': o.s += v(x); break; case 'tMod': o.t = Math.max(1, o.t + v(x)); break;
    case 'attacksMod': o.attacks = addExpr(o.attacks, v(x)); break; case 'attacksSetTorrent': if (o.torrent) o.attacks = String(x); break;
    case 'apMod': o.ap += v(x); break; case 'damageMod': o.dmgMod += v(x); break; case 'damageSet': o.dmg = String(x); break;
    case 'hitRerollOnes': o.hitRr = best(o.hitRr, 'ones'); break; case 'hitRerollFull': o.hitRr = best(o.hitRr, 'all'); break; case 'hitRerollOne': o.hitRr = best(o.hitRr, 'one'); break;
    case 'woundRerollOnes': o.woundRr = best(o.woundRr, 'ones'); break; case 'woundRerollFull': o.woundRr = best(o.woundRr, 'all'); break; case 'woundRerollOne': o.woundRr = best(o.woundRr, 'one'); break;
    case 'damageRerollFull': o.dmgRr = 'all'; break; case 'damageRerollOne': if (o.dmgRr === 'none') o.dmgRr = 'one'; break; case 'attacksReroll': o.atkRr = true; break;
    case 'addsLethal': case 'lethalHits': o.lethal = true; break; case 'addsDevastating': o.dev = true; break; case 'addsLance': o.lance = true; break; case 'addsBlast': o.blast = true; break;
    case 'addsSustained': case 'sustainedHits': o.sustained = String(Math.max(+o.sustained || 0, v(x))); break;
    case 'addsRapid': if (ctx.half) o.rapid += v(x); break; case 'addsCleave': o.cleave += v(x); break; case 'addsHeavy': if (ctx.still && !ctx.heavy) { o.hitMod += 1; ctx.heavy = true; } break;
    case 'ignoreCover': o.ignoreCover = true; break; case 'critHitOn': o.critHit = String(Math.min(+o.critHit || 6, x)); break; case 'critWoundOn': o.anti = Math.min(+o.anti || 6, x); break;
    case 'addsAnti': { const t = typeof x === 'object' ? Object.entries(x).filter(([kw]) => ctx.tk.has(N(kw))).map(([, n]) => n) : [x]; if (t.length) o.anti = Math.min(+o.anti || 7, ...t); break; }
    case 'ignoreHitMods': case 'ignoreWoundMods': o.ignoreMods = true; break;
    case 'woundModIfSltT': if (o.s < o.t) o.woundMod += v(x); break; case 'woundModIfSleT': if (o.s <= o.t) o.woundMod += v(x); break;
    case 'miracleHit6': case 'branchingFates': if (!ctx.fix) { o.fixHit = 1; ctx.fix = true; } break; case 'miracleWound6': if (!ctx.fix) { o.fixWound = 1; ctx.fix = true; } break;
  }
}
function defApply(o, e, ctx) {
  const v = x => typeof x === 'number' ? x : 1;
  for (const [k, x] of Object.entries(e)) switch (k) {
    case 'apWorsen': o.apMod = true; break; case 'fnp': o.fnp = +o.fnp >= 2 ? Math.min(+o.fnp, x) : x; break; case 'fnpMortal': o.fnpMw = +o.fnpMw >= 2 ? Math.min(+o.fnpMw, x) : x; break;
    case 'inv': o.inv = +o.inv >= 2 ? Math.min(+o.inv, x) : x; break; case 'dmgReduction': o.dmgRed = '1'; break;
    case 'hitPenalty': o.hitMod -= v(x); break; case 'woundPenalty': o.woundMod -= v(x); break; case 'woundPenaltyIfSgtT': if (o.s > o.t) o.woundMod -= v(x); break;
    case 'coverGranted': if (ctx.ranged) o.cover = true; break; case 'tBuff': o.t += v(x); break; case 'saveMod': o.saveMod = true; break; case 'svSet': o.sv = Math.min(o.sv, x); break;
    case 'dmgCap': o.dmg = '1'; o.dmgMod = 0; o.melta = 0; break;
    case 'miracleSave': case 'miracleSaveAny': if (!ctx.fixS) { o.fixSave = 1; ctx.fixS = true; } break;
  }
}
const pickEff = (b, def, phase, kws, tier) => { let e = tier && b.tier && b.tier.effect ? { ...effOf(b, def), ...b.tier.effect } : effOf(b, def); if (b.byPhase && b.byPhase[phase]) e = { ...e, ...b.byPhase[phase] };
  for (const bk of b.byKeyword || []) if (kws.has(N(bk.kw))) e = { ...e, ...bk.effect }; return e; };
// weapon keyword rules that depend on the situation (anti-X needs the target keyword, Melta/Rapid Fire half range, Lance on the charge, Heavy standing still)
function weaponBase(w, n, tk, sit) {
  const a = mhAttacker(w, n); const kw = String(w[8] || '');
  const o = { ...a, models: Math.max(1, n), skill: +a.skill, s: +a.s, ap: +a.ap, hitMod: 0, woundMod: 0, dmgMod: 0, hitRr: 'none', woundRr: 'none', dmgRr: 'none', atkRr: false, critHit: '6', cleave: 0, ignoreMods: false, ignoreCover: /ignores cover/i.test(kw), psychic: /psychic/i.test(kw), overwatch: false, plunging: false, indirect: /indirect fire/i.test(kw) && sit.indirect ? '5' : '0' };
  o.anti = 0; for (const m of kw.matchAll(/anti-([a-z ]+?)\s*(\d)\+/gi)) if (tk.has(N(m[1]))) o.anti = Math.min(o.anti || 7, +m[2]);
  o.melta = sit.half ? +a.melta : 0; o.rapid = sit.half ? +a.rapid : 0; o.lance = a.lance && !!sit.charged; o.sustained = a.sustained;
  if (/twin-linked/i.test(kw)) o.woundRr = 'all';
  if (/\bheavy\b/i.test(kw) && sit.still) o.hitMod += 1;
  if (sit.indirect && o.indirect === '0' && !/indirect fire/i.test(kw)) return null; // without line of sight only Indirect Fire weapons can shoot
  return o;
}
// own modifiers → rule effects
export function modEff(m) {
  const e = {}; const n = k => +m[k] || 0;
  if (m.hitRr === 'ones') e.hitRerollOnes = 1; if (m.hitRr === 'all') e.hitRerollFull = 1; if (m.woundRr === 'ones') e.woundRerollOnes = 1; if (m.woundRr === 'all') e.woundRerollFull = 1;
  if (m.dmgRr === 'one') e.damageRerollOne = 1; if (m.dmgRr === 'all') e.damageRerollFull = 1;
  if (n('hitMod')) e.hitMod = n('hitMod'); if (n('woundMod')) e.woundMod = n('woundMod'); if (n('apMod')) e.apMod = n('apMod'); if (n('dmgMod')) e.damageMod = n('dmgMod'); if (n('sMod')) e.sMod = n('sMod'); if (n('atkMod')) e.attacksMod = n('atkMod');
  if (n('crit') && n('crit') < 6) e.critHitOn = n('crit'); if (n('sus')) e.addsSustained = n('sus'); if (m.lethal) e.addsLethal = 1; if (m.dev) e.addsDevastating = 1; if (m.lance) e.addsLance = 1; if (m.ignoreCover) e.ignoreCover = 1;
  return e;
}
export function dmodEff(m) {
  const e = {}; const n = k => +m[k] || 0;
  if (n('hitPen')) e.hitPenalty = n('hitPen'); if (n('woundPen')) e.woundPenalty = n('woundPen'); if (m.apW) e.apWorsen = 1; if (m.dmgRed) e.dmgReduction = 1; if (n('fnp')) e.fnp = n('fnp'); if (n('inv')) e.inv = n('inv'); if (m.saveMod) e.saveMod = 1;
  return e;
}
export const modCount = m => Object.keys(modEff(m || {})).length, dmodCount = m => Object.keys(dmodEff(m || {})).length;
// all option sets for one pin: attacker unit → target unit in a phase, with the chosen rules
export function buildPin(A, arow, B, brow, pin) {
  const phase = pin.ph === 'melee' ? 'melee' : 'ranged'; const ranged = phase === 'ranged';
  const tgt = unitInfo(B, brow); const tk = tgt.kws; const sit = pin.sit || {};
  // target: bodyguard first, attached leaders last; toughness, saves and FNP from the bodyguard
  const tms = members(B, brow); const pool = []; for (const r of tms) for (const [m, n] of modelsOf(r.c, r.u)) for (let i = 0; i < n; i++) pool.push(Math.max(1, +String((m || [])[5] || 1).replace(/\D/g, '') || 1));
  const T0 = mhTarget(brow.c, brow.u) || { t: '4', sv: '7', inv: '0', fnp: '0' };
  const offR = rulesFor(A, arow, phase, B, brow, false), defR = rulesFor(B, brow, phase, A, arow, true);
  const on = (r, map) => { const v = (map || {})[r.id]; return v == null ? r.auto : !!v; };
  const offOn = offR.filter(r => r.ok && on(r, pin.off)), defOn = defR.filter(r => r.ok && on(r, pin.def));
  const profiles = [], labels = []; let usedFix = false, usedFixS = false;
  for (const r of members(A, arow)) for (const [w, n] of weaponsOf(r.c, r.u)) {
    if ((w[2] === 'Melee') !== !ranged) continue; const key = r.u.uid + '|' + w[0]; if (pin.ws && pin.ws[key] === false) continue;
    const o = weaponBase(w, n, tk, sit); if (!o) continue;
    Object.assign(o, { t: +T0.t, sv: +T0.sv, inv: +T0.inv, fnp: +T0.fnp, w: 1, tmodels: pool.length, cover: ranged && !!sit.cover, saveMod: false, apMod: false, dmgRed: T0.dmgRed || '0', fnpPsy: 0, fnpMw: 0, wMinus: false, wPlus: false });
    const ctx = { ranged, tk, half: sit.half, still: sit.still, heavy: /\bheavy\b/i.test(w[8] || '') && sit.still, fix: usedFix, fixS: usedFixS };
    for (const x of offOn) { if (x.sel && !x.sel.includes(r.u.uid)) continue; if (!selOk(x.b.appliesToWeapon, new Set(String(w[8] || '').split(/,\s*/).map(N)), w[0])) continue; offApply(o, pickEff(x.b, false, phase, tk, (pin.tier || {})[x.id]), ctx); }
    for (const x of defOn) { if (x.b.vsKeyword && !String(w[8] || '').toLowerCase().includes(String(x.b.vsKeyword).toLowerCase())) continue; defApply(o, pickEff(x.b, true, phase, tk, (pin.tier || {})[x.id]), ctx); }
    if (ctx.fix) usedFix = true; if (ctx.fixS) usedFixS = true; // one Act of Faith per unit, not per weapon
    // own modifiers of this pairing (like in MathHammer), on top of the rules
    if (pin.mod) offApply(o, modEff(pin.mod), ctx); if (pin.dmod) defApply(o, dmodEff(pin.dmod), ctx);
    profiles.push(o); labels.push({ key, name: w[0], n, who: r.c.name, kw: w[8] || '' });
  }
  return { profiles, labels, pool, offR, defR, T0 };
}
// all weapons of a unit in a phase (for the weapon checkboxes)
export function weaponList(side, row, phase) {
  const out = []; for (const r of members(side, row)) for (const [w, n] of weaponsOf(r.c, r.u)) if ((w[2] === 'Melee') === (phase === 'melee')) out.push({ key: r.u.uid + '|' + w[0], name: w[0], n, who: r.c.name, kw: w[8] || '' });
  return out;
}
export { statFor };
