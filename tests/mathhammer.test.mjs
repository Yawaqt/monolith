// MathHammer engine tests: every simulated average is compared with the exact value worked out by hand
// (probabilities of the 11th edition attack sequence). Run: node --test tests/mathhammer.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MH0, simulate, parseDice, woundTarget } from '../assets/mh-core.js';

const RUNS = 150000;
// Base profile used everywhere: 10 attacks, BS 3+, S4 AP0 D1 against T4 3+ W1, unit big enough never to be wiped
const BASE = { ...MH0, attacks: '10', models: 1, skill: 3, s: 4, ap: 0, dmg: '1', t: 4, sv: 3, inv: 0, w: 1, tmodels: 60 };
const sim = (x = {}) => simulate({ ...BASE, ...x }, RUNS);
function near(actual, expected, label) {
  const tol = Math.max(0.04, Math.abs(expected) * 0.02);
  assert.ok(Math.abs(actual - expected) <= tol, `${label}: simulated ${actual.toFixed(3)}, expected ${expected.toFixed(3)} (±${tol.toFixed(3)})`);
}
const H = 4 / 6, W = 3 / 6; // base hit and wound chance

test('dice expressions', () => {
  assert.deepEqual(parseDice('4'), { n: 0, d: 0, k: 4 });
  assert.deepEqual(parseDice('D6'), { n: 1, d: 6, k: 0 });
  assert.deepEqual(parseDice('2d6+1'), { n: 2, d: 6, k: 1 });
  assert.deepEqual(parseDice('D3-1'), { n: 1, d: 3, k: -1 });
  assert.equal(parseDice('W6'), null); assert.equal(parseDice(''), null);
  assert.equal(simulate({ ...BASE, attacks: 'x' }), null);
});

test('wound table (S vs T)', () => {
  for (const [s, t, need] of [[8, 4, 2], [9, 4, 2], [7, 4, 3], [5, 4, 3], [4, 4, 4], [3, 4, 5], [4, 5, 5], [4, 7, 5], [4, 8, 6], [2, 4, 6], [12, 6, 2], [6, 12, 6]])
    assert.equal(woundTarget(s, t), need, `S${s} vs T${t}`);
});

test('basic chain: hits, wounds, unsaved, damage', () => {
  const r = sim();
  near(r.hits, 10 * H, 'hits'); near(r.wounds, 10 * H * W, 'wounds'); near(r.unsaved, 10 * H * W * 2 / 6, 'unsaved'); near(r.dmg, 10 * H * W * 2 / 6, 'damage');
});

test('saves (11th): invulnerable on the unmodified roll, else armour after AP, unmodified 1 fails', () => {
  const wounds = 10 * H * W;
  near(sim({ ap: 2, inv: 4 }).unsaved, wounds * 3 / 6, '3+ vs AP2 with 4++ → saves on 4+');
  near(sim({ ap: 4, inv: 0 }).unsaved, wounds, '3+ vs AP4 → no save');
  near(sim({ ap: 1, inv: 5, saveMod: true }).unsaved, wounds * 2 / 6, '+1 save helps armour only: 3+ → 2+ → AP1 → 3+');
  near(sim({ sv: 2, saveMod: true }).unsaved, wounds * 1 / 6, 'save can not become 1+');
  near(sim({ sv: 7 }).unsaved, wounds, 'no save');
  near(sim({ sv: 7, inv: 2 }).unsaved, wounds * 1 / 6, '2++ still fails on a 1');
  near(sim({ ap: 1, apMod: true }).unsaved, wounds * 2 / 6, 'defender worsens AP1 to AP0');
  const r = sim({ ap: 2, inv: 4 }); assert.equal(r.inv, 4); assert.equal(r.armour, 5);
});

test('hit modifiers, BS changes and caps', () => {
  near(sim({ hitMod: 1 }).hits, 10 * 5 / 6, '+1 to hit');
  near(sim({ hitMod: -1 }).hits, 10 * 3 / 6, '−1 to hit');
  near(sim({ hitMod: -1, ignoreMods: true }).hits, 10 * H, 'ignore negative modifiers');
  near(sim({ cover: true }).hits, 10 * 3 / 6, 'cover: BS 3+ → 4+');
  near(sim({ cover: true, ignoreCover: true }).hits, 10 * H, 'ignores cover');
  near(sim({ plunging: true }).hits, 10 * 5 / 6, 'plunging fire: BS 3+ → 2+');
  near(sim({ cover: true, plunging: true }).hits, 10 * H, 'cover and plunging cancel out');
  near(sim({ skill: 2, plunging: true }).hits, 10 * 5 / 6, 'BS can not go below 2+');
  near(sim({ skill: 6, cover: true }).hits, 10 * 1 / 6, 'BS worse than 6+ still hits on a 6');
});

test('wound modifiers (capped at ±1)', () => {
  near(sim({ woundMod: 1 }).wounds, 10 * H * 4 / 6, '+1 to wound');
  near(sim({ woundMod: 1, lance: true }).wounds, 10 * H * 4 / 6, '+2 is capped at +1');
  near(sim({ lance: true }).wounds, 10 * H * 4 / 6, 'lance');
  near(sim({ s: 4, t: 5, wPlus: true }).wounds, 10 * H * 3 / 6, '+1 to wound if S < T: 5+ → 4+');
  near(sim({ s: 5, t: 4, wMinus: true }).wounds, 10 * H * 3 / 6, '−1 to wound if S > T: 3+ → 4+');
  near(sim({ woundMod: -1, ignoreMods: true }).wounds, 10 * H * W, 'ignore negative wound modifier');
});

test('re-rolls', () => {
  near(sim({ hitRr: 'ones' }).hits, 10 * (H + 1 / 6 * H), 're-roll hit 1s');
  near(sim({ hitRr: 'all' }).hits, 10 * (H + 2 / 6 * H), 're-roll failed hits');
  near(sim({ hitRr: 'one' }).hits, 10 * H + (1 - Math.pow(H, 10)) * H, 're-roll one hit');
  near(sim({ woundRr: 'all' }).wounds, 10 * H * (W + W * W), 're-roll failed wounds (twin-linked)');
  near(sim({ woundRr: 'ones' }).wounds, 10 * H * (W + 1 / 6 * W), 're-roll wound 1s');
  // fish for crits with Lethal Hits: everything but a 6 is re-rolled
  const pCrit = 1 / 6 + 5 / 6 * 1 / 6, pHit = 5 / 6 * 3 / 6;
  near(sim({ hitRr: 'fish', lethal: true }).wounds, 10 * (pCrit + pHit * W), 'fish for critical hits');
  near(sim({ attacks: 'D6', atkRr: true }).hits, (0.5 * 5 + 0.5 * 3.5) * H, 're-roll attacks below average (D6 → 4.25)');
  near(sim({ dmg: 'D6', sv: 7, w: 100, dmgRr: 'all' }).dmg, 10 * H * W * 4.25, 're-roll damage below average');
  near(sim({ dmg: 'D6', sv: 7, w: 100, dmgRr: 'ones' }).dmg, 10 * H * W * (3.5 + 2.5 / 6), 're-roll damage 1s');
  near(sim({ indirect: '5', hitRr: 'all' }).hits, 10 / 6, 'indirect fire forbids hit re-rolls');
});

test('critical hits: Lethal and Sustained Hits', () => {
  near(sim({ lethal: true }).wounds, 10 * (1 / 6 + 3 / 6 * W), 'lethal hits');
  near(sim({ sustained: '1' }).hits, 10 * (H + 1 / 6), 'sustained 1');
  near(sim({ sustained: '2' }).hits, 10 * (H + 2 / 6), 'sustained 2');
  near(sim({ sustained: 'D3' }).hits, 10 * (H + 2 / 6), 'sustained D3 (avg 2)');
  near(sim({ sustained: 'D6' }).hits, 10 * (H + 3.5 / 6), 'sustained D6 (avg 3.5)');
  near(sim({ critHit: '5', lethal: true }).wounds, 10 * (2 / 6 + 2 / 6 * W), 'critical hits on 5+');
  near(sim({ critHit: '4', sustained: '1' }).hits, 10 * (H + 3 / 6), 'critical hits on 4+');
  near(sim({ critHit: 'bs', lethal: true }).wounds, 10 * H, 'every hit is critical');
  near(sim({ lethal: true, sustained: '1' }).wounds, 10 * (1 / 6 + (3 / 6 + 1 / 6) * W), 'lethal + sustained: extra hit still rolls to wound');
});

test('Devastating Wounds and Anti-X', () => {
  // D2 against W2 2+ save: critical wounds bypass the save as mortal wounds
  const hits = 10 * H;
  near(sim({ dev: true, dmg: '2', sv: 2, w: 2 }).dmg, hits * (1 / 6 * 2 + 2 / 6 * 1 / 6 * 2), 'devastating wounds');
  near(sim({ s: 4, t: 8, anti: 4 }).wounds, hits * 3 / 6, 'anti 4+ against a 6+ wound roll');
  near(sim({ s: 4, t: 8, anti: 4, dev: true, sv: 2, dmg: '1', w: 1 }).dmg, hits * 3 / 6, 'anti 4+ with devastating wounds: every wound gets through');
  // 11th: mortal wounds from one critical wound damage at most one model, the rest is lost (no spill-over)
  const big = simulate({ ...BASE, attacks: '2', skill: 4, s: 24, ap: 5, dmg: '12', dev: true, t: 10, sv: 3, w: 1, tmodels: 10 }, RUNS);
  near(big.kills, 2 * 3 / 6 * 5 / 6, 'D12 devastating wounds vs W1: at most one model per wound');
  assert.ok(Math.max(...big.exactly.map((p, d) => p > 0 ? d : 0)) <= 2, 'two shots can never deal more than 2 damage to W1 models');
  near(sim({ dev: true, dmg: '3', sv: 2, w: 2 }).dmg, hits * (1 / 6 * 2 + 2 / 6 * 1 / 6 * 2), 'damage 3 devastating vs W2: excess lost');
  near(sim({ dev: true, dmg: '4', sv: 7, w: 100, dmgRed: 'half' }).dmg, hits * W * 2, 'damage reduction also halves devastating wounds');
});

test('extra attacks: Blast, Cleave, Rapid Fire', () => {
  near(sim({ blast: true, tmodels: 10 }).hits, 12 * H, 'blast vs 10 models: +2');
  near(sim({ blast: true, tmodels: 4 }).hits, 10 * H, 'blast vs 4 models: +0');
  near(sim({ cleave: 2, tmodels: 10 }).hits, 14 * H, 'cleave 2 vs 10 models: +4');
  near(sim({ rapid: 2 }).hits, 12 * H, 'rapid fire 2');
  near(sim({ rapid: 1, models: 3 }).hits, 33 * H, 'rapid fire is per model');
});

test('indirect fire and overwatch', () => {
  near(sim({ indirect: '5' }).hits, 10 / 6, 'indirect: only unmodified 6s hit');
  near(sim({ indirect: '3' }).hits, 10 * 3 / 6, 'indirect stationary + spotted: 1–3 fail, target in cover');
  near(sim({ indirect: '3', ignoreCover: true, skill: 2 }).hits, 10 * 3 / 6, 'indirect stationary: 1–3 still fail with BS 2+');
  near(sim({ overwatch: true }).hits, 10 / 6, 'overwatch: only 6s');
  near(sim({ overwatch: true, lethal: true, sustained: '2' }).wounds, 10 / 6 * W, 'overwatch hits are not critical');
});

test('damage: bonus, melta, reduction, feel no pain', () => {
  const unsaved = 10 * H * W; // against no save
  near(sim({ sv: 7, w: 100, dmgMod: 1 }).dmg, unsaved * 2, '+1 damage');
  near(sim({ sv: 7, w: 100, melta: 2 }).dmg, unsaved * 3, 'melta 2');
  near(sim({ sv: 7, w: 100, dmg: '4', dmgRed: 'half' }).dmg, unsaved * 2, 'halve damage');
  near(sim({ sv: 7, w: 100, dmg: '3', dmgRed: 'half' }).dmg, unsaved * 2, 'halve rounds up');
  near(sim({ sv: 7, w: 100, dmg: '1', dmgRed: '1' }).dmg, unsaved * 1, '−1 damage never below 1');
  near(sim({ sv: 7, w: 100, dmg: '4', dmgRed: 'half1' }).dmg, unsaved * 1, 'halve then −1');
  near(sim({ sv: 7, fnp: 5 }).dmg, unsaved * 4 / 6, 'feel no pain 5+');
  near(sim({ sv: 7, fnpPsy: 4 }).dmg, unsaved, 'FNP vs psychic ignores normal weapons');
  near(sim({ sv: 7, fnpPsy: 4, psychic: true }).dmg, unsaved * 3 / 6, 'FNP vs psychic');
  near(sim({ sv: 2, dev: true, w: 100, fnpMw: 4 }).dmg, 10 * H * (1 / 6 * 3 / 6 + 2 / 6 * 1 / 6), 'FNP vs mortal wounds only on devastating wounds');
});

test('models killed and unit wiped', () => {
  // D2 against W2: every unsaved wound kills one model
  const r = sim({ dmg: '2', w: 2, sv: 7 }); near(r.kills, 10 * H * W, 'kills with exact damage');
  // D3 against W2: excess damage is lost, still one kill per wound
  near(sim({ dmg: '3', w: 2, sv: 7 }).dmg, 10 * H * W * 2, 'excess damage is lost');
  // wipe chance: S8 vs T4, no save, 3 models W1 → P(at least 3 successes of 10, p = 4/6·5/6)
  const p = H * 5 / 6; const C = (n, k) => { let c = 1; for (let i = 1; i <= k; i++) c = c * (n - k + i) / i; return c; };
  let pLess = 0; for (let k = 0; k < 3; k++) pLess += C(10, k) * p ** k * (1 - p) ** (10 - k);
  const w = simulate({ ...BASE, s: 8, sv: 7, tmodels: 3 }, RUNS);
  near(w.wipe, 1 - pLess, 'chance to wipe 3 models');
  assert.ok(w.kills <= 3, 'kills never exceed the unit size');
});

test('torrent', () => {
  const r = sim({ torrent: true, hitMod: -1, cover: true, hitRr: 'all' });
  near(r.hits, 10, 'torrent always hits, modifiers and re-rolls do not matter'); near(r.wounds, 5, 'torrent wounds');
});

test('damage distribution adds up', () => {
  const r = sim({ dmg: 'D3', sv: 7, w: 100 });
  const total = r.exactly.reduce((a, x) => a + (x || 0), 0); near(total, 1, 'exactly sums to 100 %');
  near(r.atLeast[0], 1, 'at least 0 = 100 %');
  const mean = r.exactly.reduce((a, x, d) => a + (x || 0) * d, 0); near(mean, r.dmg, 'distribution mean = average damage');
});
