// MathHammer engine (11th edition): Monte Carlo simulation of one weapon profile against one target.
// Kept free of page code so it can be tested with node (tests/mathhammer.test.mjs).
export const MH0 = { attacks: '10', models: 1, skill: 3, s: 4, ap: 0, dmg: '1', t: 4, sv: 3, inv: 0, fnp: 0, w: 1, hitMod: 0, woundMod: 0, hitRr: 'none', woundRr: 'none', torrent: false, lethal: false, sustained: '0', dev: false, critHit: '6', anti: 0,
  atkRr: false, dmgRr: 'none', dmgMod: 0, melta: 0, blast: false, cleave: 0, lance: false, indirect: '0', overwatch: false, plunging: false, rapid: 0, ignoreCover: false, psychic: false, ignoreMods: false, wPlus: false,
  tmodels: 10, cover: false, saveMod: false, apMod: false, dmgRed: '0', fnpPsy: 0, fnpMw: 0, wMinus: false, chart: 'least' };
export function parseDice(expr) { // "2D6+1", "D3", "4"
  const m = String(expr || '').toUpperCase().replace(/\s/g, '').match(/^(\d*)D(3|6)([+-]\d+)?$|^(\d+)$/);
  if (!m) return null;
  if (m[4]) return { n: 0, d: 0, k: +m[4] };
  return { n: +(m[1] || 1), d: +m[2], k: +(m[3] || 0) };
}
const roll = d => 1 + Math.floor(Math.random() * d);
const avgExpr = p => p.k + p.n * (p.d + 1) / 2;
// rr: 'ones' re-rolls dice showing 1, 'low' re-rolls the whole roll when it is below average
const rollExpr = (p, rr) => { let s = p.k, ones = false; const dice = []; for (let i = 0; i < p.n; i++) { let d = roll(p.d); if (rr === 'ones' && d === 1) d = roll(p.d); dice.push(d); s += d; }
  if (rr === 'low' && p.n && s < avgExpr(p)) return rollExpr(p); return Math.max(0, s); };
export const woundTarget = (s, t) => s >= 2 * t ? 2 : s > t ? 3 : s === t ? 4 : 2 * s <= t ? 6 : 5;
const cap1 = x => Math.max(-1, Math.min(1, x));
// one weapon profile prepared for many runs; fire(st) shoots once at the shared target state st = { pool: [wounds per model], i: model index, cur: wounds left on it }
function prepare(o) {
  const A = parseDice(o.attacks), D = parseDice(o.dmg); if (!A || !D) return null;
  const S = +o.s, T = +o.t, tm = Math.max(0, +o.tmodels || 0);
  const wt = woundTarget(S, T);
  // 11th edition saves: one roll per wound. Unmodified 1 fails. Unmodified roll ≥ invulnerable save saves; otherwise the armour save is
  // checked after AP (the defender may worsen AP by 1; "+1 to saves" helps only the armour roll and never beyond 2+). Cover no longer helps saves.
  const indirect = o.indirect === true ? '5' : String(o.indirect || '0');
  const ap = Math.max(0, +o.ap - (o.apMod ? 1 : 0));
  const inv = +o.inv >= 2 ? +o.inv : 7;
  const armour = +o.sv >= 7 && !o.saveMod ? 7 : Math.min(7, Math.max(2, +o.sv - (o.saveMod ? 1 : 0)) + ap); // roll needed on the die for the armour save
  const saved = d => d !== 1 && (d >= inv || d >= armour);
  const save = Math.min(inv, armour);
  // hit and wound roll modifiers are capped at ±1; cover (−1 BS) and plunging fire (+1 BS) change the BS characteristic instead
  const inCover = (o.cover || indirect !== '0') && !o.ignoreCover && !(o.ignoreMods);
  let hm = +o.hitMod, wm = +o.woundMod + (o.lance ? 1 : 0) + (o.wPlus && S < T ? 1 : 0) + (o.wMinus && S > T ? -1 : 0);
  if (o.ignoreMods) { hm = Math.max(0, hm); wm = Math.max(0, wm); }
  const hitMod = cap1(hm), woundMod = cap1(wm);
  const sk = Math.max(2, Math.min(7, +o.skill + (inCover ? 1 : 0) - (o.plunging ? 1 : 0)));
  const indFail = indirect === '3' ? 3 : indirect !== '0' ? 5 : 0; // indirect fire: unmodified 1–5 fail (1–3 if stationary and spotted)
  const chT = o.critHit === 'bs' ? sk : Math.max(2, +o.critHit || 6), cw = +o.anti >= 2 && +o.anti <= 6 ? +o.anti : 6;
  const hitRr = indirect !== '0' || o.overwatch ? 'none' : o.hitRr;
  const sus = String(o.sustained || '0');
  const susN = () => sus === 'D3' ? roll(3) : sus === 'D6' ? roll(6) : +sus;
  const extraAtk = (tm ? (o.blast ? Math.floor(tm / 5) : 0) + (+o.cleave || 0) * Math.floor(tm / 5) : 0) + (+o.rapid || 0);
  const fnpOf = mortal => { const c = [+o.fnp, o.psychic ? +o.fnpPsy : 0, mortal ? +o.fnpMw : 0].filter(x => x >= 2); return c.length ? Math.min(...c) : 0; };
  const dmgRrMode = o.dmgRr === 'all' ? 'low' : o.dmgRr === 'ones' ? 'ones' : null;
  const reduce = d => { if (o.dmgRed === 'half' || o.dmgRed === 'half1') d = Math.ceil(d / 2); if (o.dmgRed === '1' || o.dmgRed === 'half1') d -= 1; return Math.max(1, d); };
  const fire = st => {
    let attacks = 0; for (let m = 0; m < Math.max(1, +o.models); m++) attacks += rollExpr(A, o.atkRr ? 'low' : null) + extraAtk;
    let hits = 0, autoW = 0, oneHit = hitRr === 'one', oneWound = o.woundRr === 'one', oneDmg = o.dmgRr === 'one', fixHit = +o.fixHit || 0, fixWound = +o.fixWound || 0, fixSave = +o.fixSave || 0;
    for (let i = 0; i < attacks; i++) {
      if (o.torrent) { hits++; continue; }
      let d = roll(6);
      if (o.overwatch) { if (d === 6) hits++; continue; } // overwatch: only unmodified 6s hit, and they are not critical
      const crit = x => x >= chT; // critical hit: unmodified roll of 6 (or the lowered threshold)
      const fail = x => !crit(x) && (x === 1 || x <= indFail || x + hitMod < sk);
      const want = x => fail(x) ? true : (hitRr === 'fish' && !crit(x));
      if ((hitRr === 'ones' && d === 1) || ((hitRr === 'all' || hitRr === 'fish') && want(d)) || (oneHit && fail(d))) { if (oneHit && fail(d)) oneHit = false; d = roll(6); }
      if (fail(d) && fixHit > 0) { fixHit--; d = 6; } // Act of Faith / Branching Fates: one Hit roll becomes a 6
      if (fail(d)) continue;
      if (crit(d) && o.lethal) autoW++; else hits++;
      if (crit(d) && sus !== '0') hits += susN();
    }
    let wounds = 0; const devs = [];
    let normal = autoW;
    for (let i = 0; i < hits; i++) {
      let d = roll(6);
      const crit = x => x >= cw;
      const fail = x => !crit(x) && (x === 1 || x + woundMod < wt);
      const want = x => fail(x) ? true : (o.woundRr === 'fish' && !crit(x));
      if ((o.woundRr === 'ones' && d === 1) || ((o.woundRr === 'all' || o.woundRr === 'fish') && want(d)) || (oneWound && fail(d))) { if (oneWound && fail(d)) oneWound = false; d = roll(6); }
      if (fail(d) && fixWound > 0) { fixWound--; d = 6; } // one Wound roll becomes a 6
      if (fail(d)) continue;
      wounds++;
      if (crit(d) && o.dev) { let dd = rollExpr(D, dmgRrMode); if (oneDmg && D.n && dd < avgExpr(D)) { oneDmg = false; dd = rollExpr(D); } devs.push(reduce(dd + (+o.dmgMod || 0) + (+o.melta || 0))); } else normal++;
    }
    wounds += autoW;
    let unsaved = 0; const dmgs = [];
    for (let i = 0; i < normal; i++) { let d = roll(6); if (!saved(d) && fixSave > 0) { fixSave--; d = 6; } if (!saved(d)) { unsaved++;
      let dd = rollExpr(D, dmgRrMode); if (oneDmg && D.n && dd < avgExpr(D)) { oneDmg = false; dd = rollExpr(D); }
      dmgs.push(reduce(dd + (+o.dmgMod || 0) + (+o.melta || 0))); } }
    const fnpRoll = (x, mortal) => { const f = fnpOf(mortal); if (!f) return x; let s = 0; for (let i = 0; i < x; i++) if (roll(6) < f) s++; return s; };
    let dmg = 0, kills = 0; const dead = () => st.i >= st.pool.length;
    const hit = (d0, mortal) => { if (dead()) return; const d = Math.min(fnpRoll(d0, mortal), st.cur); dmg += d; st.cur -= d; if (st.cur <= 0) { kills++; st.i++; st.cur = st.pool[st.i] ?? st.w ?? 0; } };
    for (const d0 of dmgs) hit(d0, false);
    // Devastating Wounds: mortal wounds equal to D, after normal damage; each critical wound can damage at most one model, the rest is lost
    for (const d0 of devs) hit(d0, true);
    return { hits: hits + autoW, wounds, unsaved, dmg, kills };
  };
  return { fire, tm, w: Math.max(1, +o.w), info: { wt, save, inv, armour, sk, ch: chT, cw, hitMod, woundMod, extraAtk, inCover } };
}
const poolOf = (tm, w) => Array.from({ length: tm || 100000 }, () => w);
export function simulate(o, runs = 20000) {
  const P = prepare(o); if (!P) return null; const tm = P.tm; const pool = tm ? poolOf(tm, P.w) : null;
  const hist = new Map(); let sumHits = 0, sumWounds = 0, sumUnsaved = 0, sumDmg = 0, sumKills = 0, wiped = 0;
  for (let r = 0; r < runs; r++) {
    const st = tm ? { pool, i: 0, cur: P.w } : { pool: { length: Infinity }, i: 0, cur: P.w, w: P.w }; // no model count: the target never runs out
    const x = P.fire(st);
    if (tm && st.i >= tm) wiped++;
    sumHits += x.hits; sumWounds += x.wounds; sumUnsaved += x.unsaved; sumDmg += x.dmg; sumKills += x.kills;
    hist.set(x.dmg, (hist.get(x.dmg) || 0) + 1);
  }
  const max = Math.max(...hist.keys()); const atLeast = [], exactly = []; let acc = 0;
  for (let d = max; d >= 0; d--) { const n = hist.get(d) || 0; acc += n; atLeast[d] = acc / runs; exactly[d] = n / runs; }
  return { hits: sumHits / runs, wounds: sumWounds / runs, unsaved: sumUnsaved / runs, dmg: sumDmg / runs, kills: sumKills / runs, wipe: tm ? wiped / runs : null, atLeast, exactly, ...P.info };
}
// a whole unit firing several weapon profiles, one after the other, into the same target. pool: wounds of each target model in
// the order they are removed (bodyguard first, attached leaders last). Each profile is a full MathHammer option set (o).
export function simulateUnit(profiles, pool, runs = 6000) {
  const Ps = profiles.map(prepare).filter(Boolean); if (!Ps.length || !pool.length) return null;
  const hist = new Map(); let sD = 0, sK = 0, wiped = 0; const per = Ps.map(() => ({ dmg: 0, kills: 0 }));
  for (let r = 0; r < runs; r++) {
    const st = { pool, i: 0, cur: pool[0] }; let dmg = 0, kills = 0;
    Ps.forEach((P, j) => { if (st.i >= pool.length) return; const x = P.fire(st); dmg += x.dmg; kills += x.kills; per[j].dmg += x.dmg; per[j].kills += x.kills; });
    if (st.i >= pool.length) wiped++; sD += dmg; sK += kills; hist.set(kills, (hist.get(kills) || 0) + 1);
  }
  const killsAtLeast = []; let acc = 0; for (let k = pool.length; k >= 0; k--) { acc += hist.get(k) || 0; killsAtLeast[k] = acc / runs; }
  return { dmg: sD / runs, kills: sK / runs, wipe: wiped / runs, killsAtLeast, per: per.map(x => ({ dmg: x.dmg / runs, kills: x.kills / runs })), info: Ps.map(P => P.info) };
}
