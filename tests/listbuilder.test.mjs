import test from 'node:test';
import assert from 'node:assert/strict';
import { factionList, catalog, detachments, priced, validate, total, optMax, exportText, tierFor, norm, canLead } from '../assets/lb-core.js';

// Small sample in the shape lb-sync stores (Wahapedia + MFM)
const wh = { id: 'AC', name: 'Adeptus Custodes', det: [{ i: 'd1', n: 'Auric Champions', dp: 1, fd: ['Purge the Foe'] }], enh: [{ i: 'e1', n: 'Inspirational Exemplar', c: 10, d: 'd1', up: false, tx: 'ADEPTUS CUSTODES model only.' }],
  ds: [
    { i: '1', n: 'Shield-Captain', kw: ['Infantry', 'Character'], fk: ['Adeptus Custodes'], ld: ['3'], o: [{ t: "This model's guardian spear can be replaced with one of the following:", c: ['1 Castellan axe', '1 Sentinel blade and 1 Praesidium Shield'] }], c: [], m: [], w: [], ab: [], uc: [], lo: 'Every model is equipped with: guardian spear.' },
    { i: '2', n: 'Trajann Valoris', kw: ['Infantry', 'Character', 'Epic Hero'], fk: ['Adeptus Custodes'], ld: ['3'], o: [], c: [], m: [], w: [], ab: [], uc: [] },
    { i: '3', n: 'Custodian Guard Sodality', kw: ['Infantry', 'Battleline'], fk: ['Adeptus Custodes'], ld: [], o: [{ t: 'For every 5 models in this unit, 1 model can be equipped with 1 vexilla.', c: [] }, { t: "Any number of models can each have their guardian spear replaced with:", c: ['1 Sentinel blade', '1 Castellan axe'] }], c: [], m: [], w: [], ab: [], uc: [] },
    { i: '4', n: 'Old Unit Without Points', kw: ['Vehicle'], fk: ['Adeptus Custodes'], ld: [], o: [], c: [[1, 0, 99, '1']], m: [], w: [], ab: [], uc: [] },
    { i: '6', n: 'Allarus Custodians', kw: ['Infantry'], fk: ['Adeptus Custodes'], ld: [], o: [], c: [], m: [], w: [], ab: [], uc: [] },
    { i: '5', n: 'Blood Angels Only', kw: ['Infantry'], fk: ['Adeptus Astartes', 'Blood Angels'], ld: [], o: [], c: [], m: [], w: [], ab: [], uc: [] },
  ] };
const mfm = { units: [
  { n: 'SHIELD-CAPTAIN', s: '', t: [{ f: 1, to: 1, z: [[1, 180]] }, { f: 2, to: 0, z: [[1, 200]] }], ld: ['CUSTODIAN GUARD SODALITY'], wg: [['per Praesidium Shield', 25]] },
  { n: 'TRAJANN VALORIS', s: '', t: [{ f: 1, to: 0, z: [[1, 265]] }] },
  { n: 'CUSTODIAN GUARD SODALITY', s: '', t: [{ f: 1, to: 3, z: [[3, 240], [5, 400]] }, { f: 4, to: 0, z: [[3, 270], [5, 430]] }] },
  { n: 'ALLARUS CUSTODIANS', s: '', t: [{ f: 1, to: 0, z: [[2, 180]] }] },
  { n: 'KNIGHT-CENTURA', s: 'ANATHEMA PSYKANA', t: [{ f: 1, to: 0, z: [[1, 55]] }], sp: ['PROSECUTOR SQUAD'] },
], dets: [
  { n: 'AURIC CHAMPIONS', dp: 1, fd: ['PURGE THE FOE'], e: [['Inspirational Exemplar', 10, false]] },
  { n: 'AQUILAN SHIELD', dp: 1, fd: ['TAKE AND HOLD'], u: 'SHIELD HOST', e: [['Not a Shell Wasted', 10, false]] },
  { n: 'DREAD HOST', dp: 1, fd: ['PURGE THE FOE'], u: 'SHIELD HOST', e: [] },
  { n: 'GUARDIANS OF THE THRONE', dp: 3, fd: ['PRIORITY ASSETS', 'PURGE THE FOE'], e: [['Castellan’s Mark', 25, false]] },
  { n: 'GRAV-ASSAULT FORCE', dp: 1, fd: ['RECONNAISSANCE'], e: [['Combat Deployment', 20, true]] },
] };
const fac = { key: 'adeptus-custodes', name: 'Adeptus Custodes', mfm: 'adeptus-custodes', wh: 'AC', chapter: null, parent: null };
const cat = catalog(fac, wh, mfm, null), dets = detachments(wh, mfm, null);
const C = n => cat.find(c => c.name === n);
let n = 0; const U = (name, x = {}) => ({ uid: 'u' + (++n), key: C(name).key, size: C(name).sizes[0], opts: {}, wg: {}, enh: null, lead: null, warlord: false, ...x });
const base = (units, x = {}) => ({ name: 'Test', size: 'strike', dets: ['AURIC CHAMPIONS'], fd: 'Purge the Foe', units, ...x });
const errs = l => validate(l, cat, dets).msgs.filter(m => m.lvl === 'err').map(m => m.m);

test('catalogue joins Wahapedia and MFM by name', () => {
  assert.equal(C('Shield-Captain').src, 'MFM');
  assert.equal(C('Shield-Captain').isChar, true);
  assert.equal(C('Trajann Valoris').isEpic, true);
  assert.equal(C('Custodian Guard Sodality').isBL, true);
  assert.deepEqual(C('Custodian Guard Sodality').sizes, [3, 5]);
  assert.ok(C('Knight-Centura'), 'MFM-only units (allies) are listed');
  assert.equal(C('Knight-Centura').support, true);
  assert.equal(C('Knight-Centura').section, 'Anathema Psykana');
  assert.equal(C('Old Unit Without Points').noMfm, true, 'units missing in the MFM fall back to Wahapedia points');
  assert.equal(norm('Grav‑Assault Force'), 'GRAV ASSAULT FORCE');
});
test('requisition thresholds: 1st unit vs 2nd+ unit cost', () => {
  const l = base([U('Shield-Captain', { warlord: true }), U('Shield-Captain')]);
  const r = priced(l, cat, dets); assert.deepEqual(r.map(x => x.pts), [180, 200]);
  const g = base([U('Custodian Guard Sodality'), U('Custodian Guard Sodality'), U('Custodian Guard Sodality'), U('Custodian Guard Sodality', { size: 5 })]);
  assert.deepEqual(priced(g, cat, dets).map(x => x.pts), [240, 240, 240, 430]);
  assert.equal(tierFor(C('Custodian Guard Sodality').tiers, 4).f, 4);
});
test('wargear and enhancement points are added', () => {
  const l = base([U('Shield-Captain', { warlord: true, wg: { 0: 1 }, enh: 'Inspirational Exemplar' })]);
  assert.equal(total(priced(l, cat, dets)), 180 + 25 + 10);
});
test('unit limits: 3 normal, 6 battleline, epic hero 1 (Strike Force); 2/4/1 at Incursion', () => {
  const sc = Array.from({ length: 4 }, (_, i) => U('Shield-Captain', { warlord: i === 0 }));
  assert.ok(errs(base(sc)).some(m => m.includes('Shield-Captain: 4×')));
  assert.ok(!errs(base(sc.slice(0, 3))).some(m => m.includes('Shield-Captain:')));
  const bl = Array.from({ length: 6 }, () => U('Custodian Guard Sodality'));
  assert.ok(!errs(base([U('Shield-Captain', { warlord: true }), ...bl])).some(m => m.includes('Sodality:')));
  assert.ok(errs(base([U('Shield-Captain', { warlord: true }), ...bl, U('Custodian Guard Sodality')])).some(m => m.includes('Sodality: 7×')));
  assert.ok(errs(base([U('Trajann Valoris', { warlord: true }), U('Trajann Valoris')])).some(m => m.includes('Trajann Valoris: 2×')));
  assert.ok(errs(base(sc.slice(0, 3), { size: 'incursion' })).some(m => m.includes('Shield-Captain: 3× (erlaubt 2×)')));
});
test('detachment points, unique tags, incursion 3DP exception', () => {
  const u = [U('Shield-Captain', { warlord: true })];
  assert.ok(errs(base(u, { dets: ['AURIC CHAMPIONS', 'GUARDIANS OF THE THRONE'] })).some(m => m.includes('4/3 DP')));
  assert.ok(errs(base(u, { dets: ['AQUILAN SHIELD', 'DREAD HOST'], fd: 'Take and Hold' })).some(m => m.includes('Unique')));
  assert.ok(!errs(base(u, { size: 'incursion', dets: ['GUARDIANS OF THE THRONE'], fd: 'Priority Assets' })).some(m => m.includes('DP')));
  assert.ok(errs(base(u, { size: 'incursion', dets: ['GUARDIANS OF THE THRONE', 'AURIC CHAMPIONS'], fd: 'Priority Assets' })).some(m => m.includes('DP')));
  assert.ok(errs(base(u, { fd: 'Reconnaissance' })).some(m => m.includes('Force Disposition')));
  assert.ok(errs(base(u, { dets: [] })).some(m => m.includes('Detachment')));
});
test('enhancements: characters only, not epic heroes, no duplicates, upgrades up to 3, limit counts upgrades once', () => {
  assert.ok(errs(base([U('Trajann Valoris', { warlord: true, enh: 'Inspirational Exemplar' })])).some(m => m.includes('Epic Heroes')));
  assert.ok(errs(base([U('Shield-Captain', { warlord: true }), U('Custodian Guard Sodality', { enh: 'Inspirational Exemplar' })])).some(m => m.includes('nur CHARACTER')));
  assert.ok(errs(base([U('Shield-Captain', { warlord: true, enh: 'Inspirational Exemplar' }), U('Shield-Captain', { enh: 'Inspirational Exemplar' })])).some(m => m.includes('mehrfach')));
  const dd = ['AURIC CHAMPIONS', 'GRAV-ASSAULT FORCE'];
  const up = k => Array.from({ length: k }, () => U('Custodian Guard Sodality', { enh: 'Combat Deployment' }));
  assert.ok(!errs(base([U('Shield-Captain', { warlord: true }), ...up(3)], { dets: dd })).some(m => m.includes('Upgrade') || m.includes('Enhancements:')));
  assert.ok(errs(base([U('Shield-Captain', { warlord: true }), ...up(4)], { dets: dd })).some(m => m.includes('höchstens 3×')));
  const v = validate(base([U('Shield-Captain', { warlord: true }), ...up(3)], { dets: dd }), cat, dets); assert.equal(v.nEnh, 1);
  assert.ok(errs(base([U('Shield-Captain', { warlord: true, enh: 'Not a Shell Wasted' })])).some(m => m.includes('keinem gewählten Detachment')));
});
test('warlord and leaders / support units', () => {
  assert.ok(errs(base([U('Shield-Captain')])).some(m => m.includes('Warlord wählen')));
  const body = U('Custodian Guard Sodality'); const sc = U('Shield-Captain', { warlord: true, lead: body.uid });
  assert.ok(canLead(C('Shield-Captain'), C('Custodian Guard Sodality')));
  assert.deepEqual(errs(base([sc, body])), []);
  const sc2 = U('Shield-Captain', { lead: body.uid });
  assert.ok(errs(base([sc, sc2, body])).some(m => m.includes('höchstens ein Leader')));
  assert.ok(errs(base([sc, body, U('Knight-Centura')])).some(m => m.includes('Support-Einheit')));
  assert.ok(errs(base([U('Shield-Captain', { warlord: true, lead: 'nope' })])).some(m => m.includes('gibt es nicht mehr')));
});
test('a legal list has no errors and exports as text', () => {
  const body = U('Custodian Guard Sodality', { size: 5, opts: { 0: 1, 1: { 0: 2 } } }); const sc = U('Shield-Captain', { warlord: true, lead: body.uid, enh: 'Inspirational Exemplar', opts: { 0: 2 } });
  const l = base([sc, body]); assert.deepEqual(errs(l), []);
  const txt = exportText(l, fac, cat, dets);
  assert.match(txt, /Test \(590 Points\)/); assert.match(txt, /Auric Champions \(1 DP\)/); assert.match(txt, /Force Disposition: Purge the Foe/);
  assert.match(txt, /Enhancement: Inspirational Exemplar/); assert.match(txt, /Attached to: Custodian Guard Sodality/);
  assert.match(txt, /1 Sentinel blade and 1 Praesidium Shield/); assert.match(txt, /2× 1 Sentinel blade/); assert.match(txt, /Warlord/);
});
test('option limits from the option text', () => {
  assert.equal(optMax('For every 5 models in this unit, 1 model can …', 10), 2);
  assert.equal(optMax('For every 5 models in this unit, 1 model can …', 3), 0);
  assert.equal(optMax('Up to 2 models can each …', 10), 2);
  assert.equal(optMax('Any number of models can each …', 7), 7);
  assert.equal(optMax("This model's spear can be replaced …", 1), 1);
});
test('chapters: Space Marine chapters only see generic and their own units', () => {
  const smWh = { id: 'SM', ds: [{ i: 'a', n: 'Intercessor Squad', kw: ['Battleline'], fk: ['Adeptus Astartes'], ld: [], o: [], c: [], m: [], w: [], ab: [], uc: [] }, { i: 'b', n: 'Death Company', kw: [], fk: ['Adeptus Astartes', 'Blood Angels'], ld: [], o: [], c: [], m: [], w: [], ab: [], uc: [] }, { i: 'c', n: 'Ravenwing', kw: [], fk: ['Adeptus Astartes', 'Dark Angels'], ld: [], o: [], c: [], m: [], w: [], ab: [], uc: [] }], det: [], enh: [] };
  const ba = { units: [{ n: 'DEATH COMPANY', s: '', t: [{ f: 1, to: 0, z: [[5, 100]] }] }], dets: [] };
  const sm = { units: [{ n: 'INTERCESSOR SQUAD', s: '', t: [{ f: 1, to: 0, z: [[5, 80]] }] }], dets: [] };
  const f = factionList({ factions: [{ id: 'SM', name: 'Space Marines' }] }, { factions: [{ slug: 'blood-angels', name: 'BLOOD ANGELS' }, { slug: 'space-marines', name: 'SPACE MARINES' }] });
  const baF = f.find(x => x.key === 'blood-angels'), smF = f.find(x => x.key === 'space-marines');
  assert.equal(baF.wh, 'SM'); assert.equal(baF.parent, 'space-marines');
  const names = catalog(baF, smWh, ba, sm).map(c => c.name).sort(); assert.deepEqual(names, ['Death Company', 'Intercessor Squad']);
  assert.deepEqual(catalog(smF, smWh, sm, null).map(c => c.name), ['Intercessor Squad']);
});
test('enhancements limited to named units (MFM "LEADER:" line)', () => {
  const m2 = { ...mfm, dets: [...mfm.dets, { n: 'ABHUMAN AUXILIARIES', dp: 1, fd: ['TAKE AND HOLD'], e: [['Exemplar of Duty', 10, true, ['CUSTODIAN GUARD SODALITY']]] }] };
  const d2 = detachments(wh, m2, null);
  const l = base([U('Shield-Captain', { warlord: true }), U('Custodian Guard Sodality', { enh: 'Exemplar of Duty' }), U('Allarus Custodians', { enh: 'Exemplar of Duty' })], { dets: ['AURIC CHAMPIONS', 'ABHUMAN AUXILIARIES'] });
  const e = validate(l, cat, d2).msgs.filter(m => m.lvl === 'err').map(m => m.m);
  assert.ok(e.some(m => m.includes('Allarus') && m.includes('nur für')));
  assert.ok(!e.some(m => m.includes('Sodality:') && m.includes('nur für')));
});

// ---------- 40kdc data (assets/data/kdc, built by tools/kdc)
import { readFileSync, existsSync } from 'node:fs';
import { kdcFactions, kdcMerge, isLeader, enhAllowed } from '../assets/lb-core.js';
const KD = new URL('../assets/data/kdc/', import.meta.url);
const kd = id => JSON.parse(readFileSync(new URL(id + '.json', KD)));
test('40kdc: Necrons catalogue, points tiers, detachments and a legal list', { skip: !existsSync(new URL('index.json', KD)) }, () => {
  const ix = kd('index'); const fac = kdcFactions(ix).find(f => f.key === 'necrons');
  const wh = kdcMerge(fac, kd('necrons'), null, ix);
  const cat = catalog(fac, wh, null, null); const dets = detachments(wh, null, null);
  const war = cat.find(c => c.name === 'Necron Warriors'); assert.ok(war && war.isBL); assert.deepEqual(war.sizes, [10, 20]);
  const ov = cat.find(c => c.name === 'Overlord'); assert.ok(ov && ov.isChar && isLeader(ov));
  assert.ok(canLead(ov, war), 'Overlord leads Necron Warriors');
  const d = dets.find(x => x.e.length && x.fd.length); assert.ok(d && d.dp > 0);
  const e = d.e.find(x => x.only && x.only.length); 
  const list = { size: 'strike', dets: [d.n], fd: d.fd[0], units: [{ uid: 'a', key: ov.key, size: 1, warlord: true, lead: 'b', enh: e && enhAllowed(e, ov) ? e.n : null }, { uid: 'b', key: war.key, size: 20 }] };
  const v = validate(list, cat, dets);
  assert.deepEqual(v.msgs.filter(m => m.lvl === 'err').map(m => m.m), []);
  assert.ok(v.pts > 190);
});
test('40kdc: chapter armies get the Space Marine datasheets but not other chapters', { skip: !existsSync(new URL('index.json', KD)) }, () => {
  const ix = kd('index'); const fac = kdcFactions(ix).find(f => f.key === 'blood-angels'); assert.equal(fac.parent, 'adeptus-astartes');
  const wh = kdcMerge(fac, kd('blood-angels'), kd('adeptus-astartes'), ix);
  const names = catalog(fac, wh, null, null).map(c => c.name);
  assert.ok(names.includes('Intercessor Squad')); assert.ok(names.some(n => /Sanguinary|Death Company/.test(n)));
  assert.ok(!names.some(n => /Wolf Guard|Deathwing/.test(n)));
  const sm = kdcFactions(ix).find(f => f.key === 'adeptus-astartes'); const gen = catalog(sm, kdcMerge(sm, kd('adeptus-astartes'), null, ix), null, null).map(c => c.name);
  assert.ok(gen.includes('Intercessor Squad') && !gen.includes('Sanguinary Priest'));
});
