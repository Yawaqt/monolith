// List builder engine (no DOM): datasheets, points and detachments from the 40kdc dataset (older Wahapedia + MFM path kept as fallback), checks the 11th edition muster rules.
// Kept pure so it can be tested with node (tests/listbuilder.test.mjs).

export const SIZES = {
  incursion: { label: 'Incursion', pts: 1000, dp: 2, enh: 2, limit: 2 },
  strike: { label: 'Strike Force', pts: 2000, dp: 3, enh: 4, limit: 3 },
};
export const DISPOSITIONS = ['Take and Hold', 'Purge the Foe', 'Disruption', 'Reconnaissance', 'Priority Assets'];
// Factions the MFM lists on their own but Wahapedia keeps inside a bigger faction (chapters inside Space Marines, both Titan Legions)
const CHAPTERS = { 'blood-angels': 'Blood Angels', 'dark-angels': 'Dark Angels', 'space-wolves': 'Space Wolves', 'black-templars': 'Black Templars', deathwatch: 'Deathwatch' };
const CHAPTER_KW = Object.values(CHAPTERS);
const EXTRA = { 'titan-legions': 'TL', 'chaos-titan-legions': 'TL' };

export const norm = s => String(s || '').toUpperCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[‐-―]/g, '-').replace(/[’'`´]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
const titleCase = s => String(s || '').toLowerCase().replace(/(^|[\s\-(/])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()).replace(/’S\b/g, '’s');
export const dispoName = s => DISPOSITIONS.find(d => norm(d) === norm(s)) || titleCase(s);

// ---------- factions from the 40kdc index (chapters keep their parent, Adeptus Astartes)
const OLD_KEYS = { 'space-marines': 'adeptus-astartes', 'imperial-agents': 'agents-of-the-imperium', 'titan-legions': 'adeptus-titanicus', 'chaos-titan-legions': 'titanicus-traitoris' };
export const kdcKey = k => OLD_KEYS[k] || k;
export function kdcFactions(index) {
  const byId = new Map(((index && index.factions) || []).map(f => [f.id, f]));
  return [...byId.values()].map(f => ({ key: f.id, name: f.name, kdc: f.id, parent: f.parent || null, chapter: f.parent ? f.name : null })).sort((a, b) => a.name.localeCompare(b.name));
}
// one catalogue doc for an army: its own datasheets/detachments plus the parent's (chapter armies). The parent file holds every chapter's
// datasheets (faction keyword "Blood Angels" …): keep the generic ones and this chapter's, drop other chapters' and units the chapter may not take
export function kdcMerge(fac, own, par, index) {
  const chapters = ((index && index.factions) || []).filter(f => f.parent).map(f => norm(f.name));
  const ch = norm(fac.chapter || '');
  const fits = d => { const fk = (d.fk || []).map(norm); return !fk.some(k => chapters.includes(k) && k !== ch) && !(d.xfk || []).map(norm).includes(ch || '\u0000'); };
  if (!par) return { ...own, ds: own.ds.filter(fits), kdc: true };
  const ds = [...own.ds.filter(fits), ...par.ds.filter(d => fits(d) && !own.ds.some(o => o.i === d.i))];
  return { ...own, ds, det: [...own.det, ...par.det.filter(d => !d.req.length || d.req.map(norm).includes(ch))], enh: [...own.enh, ...par.enh], kdc: true };
}

// ---------- factions: one entry per MFM faction (fallback: Wahapedia factions when the MFM has not been synced yet)
export function factionList(whMeta, mfmMeta) {
  const wh = (whMeta && whMeta.factions) || [];
  const whBy = new Map(wh.map(f => [norm(f.name), f]));
  if (mfmMeta && mfmMeta.factions && mfmMeta.factions.length) {
    return mfmMeta.factions.map(f => {
      const ch = CHAPTERS[f.slug];
      const w = ch ? wh.find(x => x.id === 'SM') : EXTRA[f.slug] ? wh.find(x => x.id === EXTRA[f.slug]) : whBy.get(norm(f.name));
      return { key: f.slug, name: titleCase(f.name).replace(/^T’au/i, 'T’au'), mfm: f.slug, wh: w ? w.id : null, chapter: ch || null, parent: ch ? 'space-marines' : null, version: f.version };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  return wh.map(f => ({ key: 'wh-' + f.id, name: f.name, mfm: null, wh: f.id, chapter: null, parent: null })).sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- catalogue of selectable units for one faction
const has = (ds, k) => !!ds && (ds.kw || []).some(x => norm(x) === norm(k));
export function catalog(fac, wh, mfm, mfmParent, { legends = false } = {}) {
  const out = []; const used = new Set();
  const mfmUnits = [...((mfm && mfm.units) || []).map(u => ({ ...u, own: true })), ...((mfmParent && mfmParent.units) || []).map(u => ({ ...u, own: false }))];
  const mBy = new Map(); for (const u of mfmUnits) if (!mBy.has(norm(u.n))) mBy.set(norm(u.n), u);
  const haveMfm = mfmUnits.length > 0;
  for (const ds of (wh && wh.ds) || []) {
    if (ds.lg && !legends) continue;
    const fk = (ds.fk || []).map(norm);
    if ((wh && wh.kdc) || fac.kdc) { /* 40kdc: chapter filtering done in kdcMerge */ }
    else if (fac.chapter) { if (CHAPTER_KW.some(c => c !== fac.chapter && fk.includes(norm(c)))) continue; }
    else if (fac.wh === 'SM' && CHAPTER_KW.some(c => fk.includes(norm(c)))) continue;
    const m = mBy.get(norm(ds.n));
    if (haveMfm && !m && fac.mfm) { if (fac.chapter || EXTRA[fac.mfm]) continue; } // not part of this army (other chapter / other titan legion)
    if (m) used.add(norm(m.n));
    out.push(entry(ds, m, haveMfm, !!((wh && wh.kdc) || fac.kdc)));
  }
  for (const m of mfmUnits) if (!used.has(norm(m.n))) { used.add(norm(m.n)); out.push(entry(null, m, true)); }
  return out.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.name.localeCompare(b.name));
}
export const GROUP_ORDER = ['Epic Hero', 'Character', 'Battleline', 'Dedicated Transport', 'Other'];
function entry(ds, m, haveMfm, kdc) {
  const tiers = m ? m.t.map(t => ({ f: t.f, to: t.to, z: t.z })) : tiersFromWh(ds);
  const kwN = (ds ? ds.kw : []).map(norm);
  const isEpic = kwN.includes('EPIC HERO'), isChar = isEpic || kwN.includes('CHARACTER') || (!ds && !!(m && (m.ld || m.sp)));
  const isBL = kwN.includes('BATTLELINE'), isDT = kwN.includes('DEDICATED TRANSPORT');
  return {
    key: ds ? ds.i : 'mfm:' + norm(m.n), name: ds ? ds.n : titleCase(m.n), ds, mfm: m || null, tiers,
    src: kdc ? '40kdc' : m ? 'MFM' : 'Wahapedia', pv: !!(ds && ds.pv), noMfm: haveMfm && !m, section: m && m.s ? titleCase(m.s) : ds && ds.ally ? ds.ally : '',
    isEpic, isChar, isBL, isDT, support: !!(ds && ds.sup) || !!(m && m.sp && !m.ld),
    group: isEpic ? 'Epic Hero' : isChar ? 'Character' : isBL ? 'Battleline' : isDT ? 'Dedicated Transport' : 'Other',
    leads: ds ? ds.ld || [] : [], leadKw: ds ? (ds.ldk || []).map(norm) : [], leadNames: m ? [...(m.ld || []), ...(m.sp || [])].map(norm) : [],
    wg: m && m.wg ? m.wg : ds && ds.wg ? ds.wg : [],
    sizes: [...new Set(tiers.flatMap(t => t.z.map(z => z[0])))].sort((a, b) => a - b),
  };
}
function tiersFromWh(ds) {
  const map = new Map();
  for (const [f, to, pts, models] of (ds && ds.c) || []) { const k = f + '-' + to; if (!map.has(k)) map.set(k, { f, to, z: [] }); map.get(k).z.push([+models || 1, pts]); }
  return [...map.values()];
}

// ---------- detachments: MFM (DP, dispositions, Unique tag, enhancement points); Wahapedia as fallback and for the rule texts
export function detachments(wh, mfm, mfmParent) {
  if (wh && (wh.kdc || (wh.det && wh.det[0] && wh.det[0].tags))) {
    const seen = new Set();
    return wh.det.filter(d => !seen.has(d.i) && seen.add(d.i)).map(d => ({ n: d.n, name: d.n, dp: d.dp, fd: d.fd, u: d.tags && d.tags.length ? d.tags : null, wi: null, rule: d.rule || [], st: d.st || [],
      e: wh.enh.filter(e => e.d === d.i).map(e => ({ n: e.n, pts: e.c, up: e.up, nc: e.nc, eh: e.eh, cnt: e.cnt !== false, pv: e.pv, only: e.only ? e.only.map(norm) : null, tx: e.tx })) }));
  }
  const whDet = (wh && wh.det) || [], whEnh = (wh && wh.enh) || [];
  const text = name => { const e = whEnh.find(x => norm(x.n) === norm(name)); return e ? e.tx : ''; };
  const link = name => { const d = whDet.find(x => norm(x.n) === norm(name)); return d ? d.i : null; };
  const m = [...((mfm && mfm.dets) || []), ...((mfmParent && mfmParent.dets) || [])];
  if (m.length) { const seen = new Set(); return m.filter(d => !seen.has(norm(d.n)) && seen.add(norm(d.n))).map(d => ({ n: d.n, name: titleCase(d.n), dp: d.dp, fd: d.fd, u: d.u || null, wi: link(d.n), e: d.e.map(([n, pts, up, only]) => ({ n, pts, up, only: only && only.length ? only.map(norm) : null, tx: text(n) })) })); }
  return whDet.map(d => ({ n: d.n, name: d.n, dp: d.dp, fd: d.fd, u: null, wi: d.i, e: whEnh.filter(e => e.d === d.i).map(e => ({ n: e.n, pts: e.c, up: e.up, tx: e.tx })) }));
}

// ---------- points
export function tierFor(tiers, k) { return tiers.find(t => t.f <= k && (!t.to || k <= t.to)) || tiers[tiers.length - 1] || { z: [] }; }
export function unitPts(cat, u, k) {
  const t = tierFor(cat.tiers, k); const z = t.z.find(x => x[0] === u.size) || t.z[0];
  let p = z ? z[1] : 0;
  for (const [i, n] of Object.entries(u.wg || {})) { const w = cat.wg[+i]; if (w && n > 0) p += w[1] * n; }
  return p;
}
export function enhList(list, dets) {
  const out = [];
  for (const d of dets) if ((list.dets || []).includes(d.n)) for (const e of d.e) out.push({ ...e, det: d.n });
  return out;
}
// ordinal of each unit among units with the same datasheet (for the requisition thresholds)
export function priced(list, cat, dets) {
  const byKey = new Map(cat.map(c => [c.key, c])); const seen = new Map(); const enh = enhList(list, dets);
  return (list.units || []).map(u => {
    const c = byKey.get(u.key); const k = (seen.get(u.key) || 0) + 1; seen.set(u.key, k);
    const base = c ? unitPts(c, u, k) : 0; const e = u.enh ? enh.find(x => x.n === u.enh) : null;
    return { u, c, k, base, enh: e, pts: base + (e ? e.pts : 0) };
  });
}
export const total = rows => rows.reduce((a, r) => a + r.pts, 0);

// ---------- loadout options: how many times an option can be taken (by the option text) for a unit of `size` models
export function optMax(text, size) {
  const t = String(text || '');
  let m = t.match(/for every (\d+) models/i); if (m) return Math.max(0, Math.floor(size / +m[1]));
  m = t.match(/up to (\d+)/i); if (m) return +m[1];
  if (/any number of models/i.test(t)) return size;
  m = t.match(/^(\d+) model[’']?s?\b/i); if (m && +m[1] > 1) return +m[1];
  return 1;
}
export function loadoutLines(c, u) {
  const out = [];
  if (!c || !c.ds) return out;
  c.ds.o.forEach((o, i) => {
    const v = (u.opts || {})[i]; if (v == null || v === false || v === 0 || v === '') return;
    if (o.c.length) {
      if (typeof v === 'object') { for (const [ci, n] of Object.entries(v)) if (n > 0) out.push(`${n > 1 || optMax(o.t, u.size) > 1 ? n + '× ' : ''}${o.c[+ci]}`); }
      else if (o.c[+v - 1]) out.push(o.c[+v - 1]);
    } else out.push(typeof v === 'number' && v > 1 ? `${v}× ${shortOpt(o.t)}` : shortOpt(o.t));
  });
  return out;
}
const shortOpt = t => { const m = String(t).match(/(?:equipped with|replaced with)\s+(.+?)\.?$/i); return m ? m[1] : String(t).slice(0, 80); };

// ---------- validation against the muster rules (returns messages; level 'err' blocks a legal list, 'warn' is a hint)
export function validate(list, cat, dets) {
  const S = SIZES[list.size] || SIZES.strike; const out = []; const err = m => out.push({ lvl: 'err', m }), warn = m => out.push({ lvl: 'warn', m });
  const rows = priced(list, cat, dets); const pts = total(rows);
  if (pts > S.pts) err(`Punkte: ${pts}/${S.pts} – ${pts - S.pts} zu viel.`);
  const chosen = dets.filter(d => (list.dets || []).includes(d.n)); const dp = chosen.reduce((a, d) => a + (d.dp || 0), 0);
  const singleBig = list.size === 'incursion' && chosen.length === 1 && chosen[0].dp === 3;
  if (dp > S.dp && !singleBig) err(`Detachments: ${dp}/${S.dp} DP.`);
  if (!chosen.length) err('Mindestens ein Detachment wählen.');
  const tags = new Map(); for (const d of chosen) for (const tg of [].concat(d.u || [])) { if (tags.has(tg)) err(`„${d.n}“ und „${tags.get(tg)}“ haben beide das Tag „Unique: ${dispoName(tg)}“.`); else tags.set(tg, d.n); }
  const fdOk = chosen.flatMap(d => d.fd.map(dispoName));
  if (!list.fd) err('Force Disposition wählen.'); else if (chosen.length && !fdOk.includes(list.fd)) err(`Force Disposition „${list.fd}“ kommt von keinem gewählten Detachment.`);
  // unit limits
  const cnt = new Map(); for (const r of rows) cnt.set(r.u.key, (cnt.get(r.u.key) || 0) + 1);
  for (const [k, n] of cnt) { const c = rows.find(r => r.u.key === k).c; if (!c) continue; const lim = limitOf(c, S); if (n > lim) err(`${c.name}: ${n}× (erlaubt ${lim}×).`); }
  // enhancements
  const enh = enhList(list, dets); let nEnh = 0; const eSeen = new Map();
  for (const r of rows) {
    if (!r.u.enh) continue; const e = enh.find(x => x.n === r.u.enh);
    if (!e) { err(`${r.c ? r.c.name : '?'}: Enhancement „${r.u.enh}“ gehört zu keinem gewählten Detachment.`); continue; }
    const n = (eSeen.get(e.n) || 0) + 1; eSeen.set(e.n, n);
    if ((!e.up || n === 1) && e.cnt !== false) nEnh++;
    if (!e.up && n > 1) err(`Enhancement „${e.n}“ ist mehrfach vergeben.`);
    if (e.up && n > 3) err(`Upgrade „${e.n}“ höchstens 3× (jetzt ${n}×).`);
    if (r.c && !e.up && !e.nc && !r.c.isChar) err(`${r.c.name}: nur CHARACTER-Einheiten bekommen Enhancements.`);
    if (r.c && r.c.isEpic && !e.eh) err(`${r.c.name}: Epic Heroes bekommen keine Enhancements.`);
    if (r.c && e.only && !enhAllowed(e, r.c)) err(`${r.c.name}: „${e.n}“ ist nur für ${e.only.map(x => titleCase(x)).join(', ')}.`);
  }
  if (nEnh > S.enh) err(`Enhancements: ${nEnh}/${S.enh}.`);
  // warlord
  const wl = rows.filter(r => r.u.warlord);
  if (!wl.length) err('Warlord wählen (eine CHARACTER-Einheit).'); else if (wl.length > 1) err('Nur ein Warlord.');
  else if (wl[0].c && !wl[0].c.isChar) err(`${wl[0].c.name} ist kein CHARACTER und kann nicht Warlord sein.`);
  // leaders and support units
  const att = new Map();
  for (const r of rows) {
    if (!r.c) continue;
    if (r.u.lead) {
      const b = rows.find(x => x.u.uid === r.u.lead);
      if (!b) { err(`${r.c.name}: Die Einheit, an die er angeschlossen war, gibt es nicht mehr.`); continue; }
      if (!canLead(r.c, b.c)) err(`${r.c.name} kann sich nicht ${b.c ? b.c.name : '?'} anschließen.`);
      const slot = r.c.support ? 'sp' : 'ld'; const key = b.u.uid + slot;
      if (att.has(key)) err(`${b.c ? b.c.name : '?'}: höchstens ein ${slot === 'sp' ? 'Support' : 'Leader'} angeschlossen.`); att.set(key, 1);
    } else if (r.c.support) err(`${r.c.name} ist eine Support-Einheit und muss einer Einheit angeschlossen werden.`);
  }
  for (const r of rows) if (r.c && r.c.pv) warn(`${r.c.name}: Punkte sind noch vorläufig.`);
  for (const r of rows) if (r.c && r.c.noMfm) warn(`${r.c.name}: nicht im MFM gefunden – Punkte von Wahapedia.`);
  for (const r of rows) if (!r.c) err('Eine Einheit gibt es in den aktuellen Daten nicht mehr – bitte entfernen.');
  return { msgs: out, pts, dp, nEnh, rows };
}
export const enhAllowed = (e, c) => !e.only || e.only.includes(norm(c.name)) || (c.mfm && e.only.includes(norm(c.mfm.n)));
export const limitOf = (c, S) => c.isEpic ? 1 : (c.isBL || c.isDT ? S.limit * 2 : S.limit);
export function canLead(lead, body) {
  if (!lead || !body || lead === body) return false;
  if (body.ds && lead.leads.includes(body.ds.i)) return true;
  if (body.ds && lead.leadKw && lead.leadKw.length && (body.ds.kw || []).some(k => lead.leadKw.includes(norm(k)))) return true;
  return lead.leadNames.includes(norm(body.name)) || (body.mfm && lead.leadNames.includes(norm(body.mfm.n)));
}
export const isLeader = c => !!c && (c.leads.length > 0 || c.leadNames.length > 0 || (c.leadKw || []).length > 0);

// ---------- plain text export (the usual roster layout)
export function exportText(list, fac, cat, dets) {
  const S = SIZES[list.size] || SIZES.strike; const v = validate(list, cat, dets);
  const chosen = dets.filter(d => (list.dets || []).includes(d.n));
  const L = [`${list.name} (${v.pts} Points)`, '', fac ? fac.name : '', `${S.label} (${S.pts} Points)`, ...chosen.map(d => `${titleCase(d.n)} (${d.dp} DP)`), list.fd ? `Force Disposition: ${list.fd}` : '', ''];
  const groups = [['CHARACTERS', r => r.c && r.c.isChar], ['BATTLELINE', r => r.c && !r.c.isChar && r.c.isBL], ['DEDICATED TRANSPORTS', r => r.c && !r.c.isChar && !r.c.isBL && r.c.isDT], ['OTHER DATASHEETS', r => !r.c || (!r.c.isChar && !r.c.isBL && !r.c.isDT)]];
  for (const [h, f] of groups) {
    const rs = v.rows.filter(f); if (!rs.length) continue; L.push(h, '');
    for (const r of rs) {
      L.push(`${r.c ? r.c.name : '?'}${r.u.size > 1 ? ` (${r.u.size} models)` : ''} (${r.pts} Points)`);
      if (r.u.warlord) L.push('  • Warlord');
      if (r.enh) L.push(`  • Enhancement: ${r.enh.n} (+${r.enh.pts} Points)`);
      if (r.u.lead) { const b = v.rows.find(x => x.u.uid === r.u.lead); if (b && b.c) L.push(`  • Attached to: ${b.c.name}`); }
      for (const l of loadoutLines(r.c, r.u)) L.push(`  • ${l}`);
      for (const [i, n] of Object.entries(r.u.wg || {})) if (n > 0 && r.c && r.c.wg[+i]) L.push(`  • ${n}× ${r.c.wg[+i][0].replace(/^per\s+/i, '')}`);
      L.push('');
    }
  }
  return L.filter((x, i, a) => !(x === '' && a[i - 1] === '')).join('\n').trim() + '\n';
}
