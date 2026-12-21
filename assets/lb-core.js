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
  // units of other chapters stay in, marked: a detachment can allow some of them (Deathwatch Support)
  const mark = d => fits(d) ? d : (d.xfk || []).map(norm).includes(ch || '\u0000') ? null : { ...d, xch: (d.fk || []).find(k => chapters.includes(norm(k)) && norm(k) !== ch) };
  const keep = arr => arr.map(mark).filter(Boolean);
  if (!par) return { ...own, ds: keep(own.ds), kdc: true };
  const ds = [...keep(own.ds), ...keep(par.ds.filter(d => !own.ds.some(o => o.i === d.i)))];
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
  const allyCh = new Set(((wh && wh.det) || []).filter(d => d.ca).map(d => norm(d.ca.ch)));
  const fkCount = new Map(); for (const ds of (wh && wh.ds) || []) if (!ds.xch) for (const k of ds.fk || []) fkCount.set(k, (fkCount.get(k) || 0) + 1);
  const mainFk = new Set([...fkCount].sort((a, b) => b[1] - a[1]).slice(0, 1).map(x => norm(x[0])).concat([norm(fac.name), norm(wh && wh.name)]));
  KNOWN = new Set();
  for (const ds of (wh && wh.ds) || []) {
    if (ds.lg && !legends) continue;
    if (ds.xch && !allyCh.has(norm(ds.xch))) continue;
    const fk = (ds.fk || []).map(norm);
    if ((wh && wh.kdc) || fac.kdc) { /* 40kdc: chapter filtering done in kdcMerge */ }
    else if (fac.chapter) { if (CHAPTER_KW.some(c => c !== fac.chapter && fk.includes(norm(c)))) continue; }
    else if (fac.wh === 'SM' && CHAPTER_KW.some(c => fk.includes(norm(c)))) continue;
    const m = mBy.get(norm(ds.n));
    if (haveMfm && !m && fac.mfm) { if (fac.chapter || EXTRA[fac.mfm]) continue; } // not part of this army (other chapter / other titan legion)
    if (m) used.add(norm(m.n));
    const e = entry(ds, m, haveMfm, !!((wh && wh.kdc) || fac.kdc));
    if (ds.xch) { e.allyCh = ds.xch; e.section = ds.xch; }
    else { const al = (ds.fk || []).filter(k => !mainFk.has(norm(k))); if (al.length && !(ds.fk || []).some(k => mainFk.has(norm(k)))) { e.ally = al[0]; e.section = e.section || al[0]; } }
    for (const k of e.kws) KNOWN.add(k);
    out.push(e);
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
    kws: [...new Set([...(ds ? ds.kw || [] : []), ...(ds ? ds.fk || [] : []), ds ? ds.n : m.n].map(norm))],
    abn: ds ? (ds.ab || []).map(a => norm(a[0])) : [],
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
    return wh.det.filter(d => !seen.has(d.i) && seen.add(d.i)).map(d => ({ n: d.n, name: d.n, dp: d.dp, fd: d.fd, u: d.tags && d.tags.length ? d.tags : null, wi: null, rule: d.rule || [], st: d.st || [], ca: d.ca || null, al: allyGrants(d.rule),
      e: wh.enh.filter(e => e.d === d.i).map(e => ({ n: e.n, pts: e.c, up: e.up, nc: e.nc, eh: e.eh, un: !!e.un, cnt: e.cnt !== false, pv: e.pv, only: e.only ? e.only.map(norm) : null, req: enhReq(e.tx), tx: e.tx })) }));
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
  const t = tierFor(cat.tiers, k); const z = t.z.find(x => x[0] === u.size) || [...t.z].sort((a, b) => b[0] - a[0]).find(x => x[0] <= u.size) || t.z[0];
  let p = z ? z[1] : 0;
  if (cat.ds && cat.ds.cm) p += loPts(cat.ds.cm, loState(cat.ds.cm, u));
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
// abilities that come with wargear (shields, icons, banners …): [[option name, text]]; without a unit: every option that has one
export function wargearAbs(c, u) {
  const cm = c && c.ds && c.ds.cm; if (!cm) return []; const out = new Map();
  if (u) { for (const p of loPicks(cm, loState(cm, u))) if (p.n > 0 && p.o.ab && !out.has(p.o.n)) out.set(p.o.n, p.o.ab); }
  else for (const s of cm.slots) for (const g of s.grp) for (const o of g.o) if (o.ab && !out.has(o.n)) out.set(o.n, o.ab);
  return [...out];
}
export function loadoutLines(c, u) {
  const out = [];
  if (!c || !c.ds) return out;
  if (c.ds.cm) return loLines(c.ds.cm, loState(c.ds.cm, u));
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
  for (const r of rows) if (r.c && r.c.ds && r.c.ds.cm) for (const m of loCheck(r.c.ds.cm, loState(r.c.ds.cm, r.u), r.u.size)) err(`${r.c.name}: ${m}`);
  for (const [k, n] of cnt) { const c = rows.find(r => r.u.key === k).c; if (!c) continue; const lim = limitOf(c, S); if (n > lim) err(`${c.name}: ${n}× (erlaubt ${lim}×).`); }
  // enhancements
  prepEnh(dets, cat); const enh = enhList(list, dets); let nEnh = 0; const eSeen = new Map();
  for (const r of rows) {
    if (!r.u.enh) continue; const e = enh.find(x => x.n === r.u.enh);
    if (!e) { err(`${r.c ? r.c.name : '?'}: Enhancement „${r.u.enh}“ gehört zu keinem gewählten Detachment.`); continue; }
    const n = (eSeen.get(e.n) || 0) + 1; eSeen.set(e.n, n);
    if ((!e.up || n === 1) && e.cnt !== false) nEnh++;
    if (!e.up && n > 1) err(`Enhancement „${e.n}“ ist mehrfach vergeben.`);
    if (e.up && n > 3) err(`Upgrade „${e.n}“ höchstens 3× (jetzt ${n}×).`);
    if (r.c && !e.up && !e.nc && !e.ncOk && !e.un && !r.c.isChar) err(`${r.c.name}: nur CHARACTER-Einheiten bekommen Enhancements.`);
    if (r.c && r.c.isEpic && !e.eh) err(`${r.c.name}: Epic Heroes bekommen keine Enhancements.`);
    if (r.c && e.only && !enhAllowed(e, r.c)) err(`${r.c.name}: „${e.n}“ ist nur für ${e.only.map(x => titleCase(x)).join(', ')}.`);
    else if (r.c && e.rq && !reqOk(e.rq, r.c)) err(`${r.c.name}: „${e.n}“ ist nur für ${titleCase(reqText(e.rq))}.`);
    if (r.c && r.c.allyCh) { const d = chosen.find(x => x.ca && norm(x.ca.ch) === norm(r.c.allyCh)); if (d && e.det !== d.n) err(`${r.c.name}: ${r.c.allyCh}-Einheiten nehmen nur Enhancements aus „${d.n}“.`); }
  }
  if (nEnh > S.enh) err(`Enhancements: ${nEnh}/${S.enh}.`);
  // warlord
  const wl = rows.filter(r => r.u.warlord);
  if (!wl.length) err('Warlord wählen (eine CHARACTER-Einheit).'); else if (wl.length > 1) err('Nur ein Warlord.');
  else if (wl[0].c && !wl[0].c.isChar) err(`${wl[0].c.name} ist kein CHARACTER und kann nicht Warlord sein.`);
  // allies granted by a detachment rule (points cap, no warlord) and allied chapters (Deathwatch Support)
  const grants = []; for (const d of dets) for (const g of d.al || []) grants.push({ ...g, det: d.n });
  for (const kw of new Set(grants.map(g => g.kw))) {
    const rs = rows.filter(r => r.c && r.c.ally && norm(r.c.ally) === kw); if (!rs.length) continue; const gs = grants.filter(g => g.kw === kw); const on = gs.filter(g => (list.dets || []).includes(g.det));
    const nm = gs[0].name;
    if (!on.length) { err(`${nm}: nur mit dem Detachment ${gs.map(g => '„' + g.det + '“').join(' oder ')} erlaubt.`); continue; }
    const cap = on[0].cap[list.size]; const sum = rs.reduce((a, r) => a + r.pts, 0);
    if (cap != null && sum > cap) err(`${nm}: ${sum} Punkte – erlaubt sind höchstens ${cap}.`);
    if (on[0].noWl && rs.some(r => r.u.warlord)) err(`${nm}: kann nicht Warlord sein.`);
  }
  const caCh = new Set(rows.filter(r => r.c && r.c.allyCh).map(r => r.c.allyCh));
  for (const ch of caCh) {
    const rs = rows.filter(r => r.c && r.c.allyCh === ch); const d = chosen.find(x => x.ca && norm(x.ca.ch) === norm(ch));
    if (!d) { const opt = dets.filter(x => x.ca && norm(x.ca.ch) === norm(ch)).map(x => '„' + x.n + '“'); err(`${ch}-Einheiten nur mit dem Detachment ${opt.join(' oder ') || '?'}.`); continue; }
    const lim = d.ca.lim || {}; const kt = rs.filter(r => (r.c.kws || []).includes('KILL TEAM')).length, chn = rs.filter(r => r.c.isChar).length;
    if (lim.killTeam != null && kt > lim.killTeam) err(`${d.n}: höchstens ${lim.killTeam} ${ch} Kill Team (jetzt ${kt}).`);
    if (lim.character != null && chn > lim.character) err(`${d.n}: höchstens ${lim.character} ${ch}-Charakter (jetzt ${chn}).`);
    const other = rs.filter(r => !r.c.isChar && !(r.c.kws || []).includes('KILL TEAM')); if (other.length) err(`${d.n}: nur Kill Teams und Charaktere – ${other.map(r => r.c.name).join(', ')} nicht.`);
    if (rs.some(r => r.u.warlord)) err(`${ch}-Modelle können hier nicht Warlord sein.`);
  }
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
export const enhAllowed = (e, c) => (!e.only || e.only.includes(norm(c.name)) || (c.mfm && e.only.includes(norm(c.mfm.n)))) && reqOk(e.rq !== undefined ? e.rq : e.req, c);
// per catalogue: a requirement nobody in the army meets is not read right – ignored; one only non-characters meet (War Dogs, Trygon) lets those take it
export function prepEnh(dets, cat) {
  for (const d of dets) for (const e of d.e) { if (e._cat === cat) continue; e._cat = cat;
    const fit = e.req ? cat.filter(c => reqOk(e.req, c)) : []; e.rq = fit.length ? e.req : null; e.ncOk = !!(e.rq && !fit.some(c => c.isChar)); }
}
// ---------- "ADEPTUS ASTARTES INFANTRY model only (excluding …)." – who may take an enhancement, read from its text
let KNOWN = new Set(); // every keyword of the current catalogue: phrases made of unknown words are not checked (no false alarms)
export function enhReq(tx) {
  const s = String(tx || '').split(/\n/)[0]; const m = s.match(/^(.+?)\s+(?:models?|units?)\s+(?:with the (.+?) abilit(?:y|ies)\s+)?only(?:\s*\((?:excluding|except) (.+?)\))?\s*\./i); if (!m || m[1].length > 90) return null;
  const alts = t => t.replace(/\b(models?|units?)\b/gi, ' ').split(/\s*(?:,|\bor\b|\/)\s*/i).map(x => norm(x)).filter(Boolean);
  return { any: alts(m[1]), ab: m[2] ? norm(m[2]) : null, ex: m[3] ? alts(m[3]) : [] };
}
// can the words be split into phrases that are all in `set`?
function covers(phrase, set) { const w = phrase.split(' '); const ok = [true]; for (let j = 1; j <= w.length; j++) { ok[j] = false; for (let i = 0; i < j; i++) if (ok[i] && set.has(w.slice(i, j).join(' '))) { ok[j] = true; break; } } return ok[w.length]; }
export function reqOk(req, c) {
  if (!req || !c) return true; const have = new Set(c.kws || []);
  const any = req.any.filter(a => !KNOWN.size || covers(a, KNOWN)); // phrases we can't read are ignored
  if (any.length && !any.some(a => covers(a, have))) return false;
  if (req.ab && !(c.abn || []).some(n => n.includes(req.ab))) return false;
  if (req.ex.some(a => covers(a, have))) return false;
  return true;
}
export const reqText = req => !req ? '' : req.any.join(' / ') + (req.ab ? ` (${req.ab})` : '') + (req.ex.length ? ` – ${req.ex.join(', ')} nicht` : '');
// "PLAGUE LEGIONS ALLIES: … Combined points cap — Incursion: 500 pts, Strike Force: 1000 pts … No PLAGUE LEGIONS models can be your WARLORD."
export function allyGrants(rule) {
  const out = []; for (const [, t] of rule || []) { const re = /([A-Z][A-Z' ]+?) ALLIES:([^]*?)(?=\n[A-Z][A-Z' ]+ ALLIES:|$)/g; let m;
    while ((m = re.exec(String(t || '')))) { const b = m[2]; const inc = b.match(/Incursion:\s*(\d+)/i), sf = b.match(/Strike Force:\s*(\d+)/i);
      out.push({ kw: norm(m[1]), name: titleCase(m[1]), cap: { incursion: inc ? +inc[1] : null, strike: sf ? +sf[1] : null }, noWl: /can be your WARLORD/i.test(b) && /\bNo\b/.test(b) }); } }
  return out;
}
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
      L.push(`${r.c ? r.c.name : '?'} (${r.pts} Points)`); // GW app format: model counts as "Nx" lines below
      if (r.u.warlord) L.push('  • Warlord');
      if (r.enh) L.push(`  • Enhancement: ${r.enh.n} (+${r.enh.pts} Points)`);
      if (r.u.lead) { const b = v.rows.find(x => x.u.uid === r.u.lead); if (b && b.c) L.push(`  • Attached to: ${b.c.name}`); }
      if (r.c && r.c.ds && r.c.ds.cm) for (const l of gwLines(r.c.ds.cm, loState(r.c.ds.cm, r.u), r.u.size)) L.push(l);
      else { if (r.u.size > 1) L.push(`  • ${r.u.size}x ${r.c ? r.c.name : '?'}`); for (const l of loadoutLines(r.c, r.u)) L.push(`  • ${l}`); }
      for (const [i, n] of Object.entries(r.u.wg || {})) if (n > 0 && r.c && r.c.wg[+i]) L.push(`  • ${n}× ${r.c.wg[+i][0].replace(/^per\s+/i, '')}`);
      L.push('');
    }
  }
  return L.filter((x, i, a) => !(x === '' && a[i - 1] === '')).join('\n').trim() + '\n';
}

// the models of a unit split by what they carry: [{ s: slot, n: models, opts: [{ g, o }] }]. Each option of a group goes to
// as many models as took it; models with a different loadout become their own stack ("4x Voidreaver", "1x Voidreaver w/ Blaster").
export function modelStacks(cm, lo) {
  const picks = loPicks(cm, lo); const out = [];
  for (const s of cm.slots) { const cnt = lo.c[s.id] || 0; if (!cnt) continue; let stacks = [{ n: cnt, opts: [] }];
    for (const g of s.grp || []) for (const p of picks.filter(p => p.s === s && p.gr === g && p.n > 0).sort((a, b) => a.n - b.n)) {
      let need = p.n; // groups with several picks per model: later passes add to models that already have one from this group
      for (let pass = 0; pass < 4 && need > 0; pass++) { const next = [];
        for (const st of stacks) { const per = st.opts.filter(o => o.g === g).length; if (need <= 0 || per > pass || st.opts.some(o => o.o === p.o)) { next.push(st); continue; }
          const take = Math.min(need, st.n); need -= take; next.push({ n: take, opts: [...st.opts, { g, o: p.o }] }); if (st.n > take) next.push({ n: st.n - take, opts: st.opts }); }
        stacks = next; } }
    for (const st of stacks) out.push({ s, n: st.n, opts: st.opts }); }
  return out;
}
// what one model of a stack carries: weapon names (profiles of one weapon once) and wargear without weapons
export function stackGear(st) {
  const base = w => String(w).replace(/^➤\s*/, '').replace(/\s+[-–]\s+.*$/, '').trim(); const out = [];
  const add = x => { if (x && !out.includes(x)) out.push(x); };
  for (const { o } of st.opts) if (!(o.w || []).length) add(o.n); else for (const w of o.w) add(base(w));
  for (const [w] of st.s.dw || []) add(base(w));
  return out;
}
// GW app layout: "• 9x Wych" with "◦ 9x Splinter pistol" below; a single model lists its wargear directly
function gwLines(cm, lo, size) {
  const picks = loPicks(cm, lo); const slots = cm.slots.filter(s => lo.c[s.id]); const single = slots.length === 1 && lo.c[slots[0].id] === 1 && size === 1; const out = [];
  for (const s of slots) { const n = lo.c[s.id]; const ws = new Map(); for (const [w, k] of s.dw || []) ws.set(w, (ws.get(w) || 0) + n * k); for (const p of picks) if (p.s === s && p.n > 0) ws.set(p.o.n, (ws.get(p.o.n) || 0) + p.n);
    if (!single) out.push(`  • ${n}x ${s.n}`); for (const [w, k] of ws) out.push(`${single ? '  •' : '    ◦'} ${k}x ${w}`); }
  return out;
}
// ---------- composition and wargear (IRONBUILT model, ds.cm): model slots, option groups per model, caps
// lo (saved on the unit): { c: { slotId: models }, o: { 'slotId|groupIndex': { optionId: models } } }
const slotMax = (s, size) => s.sa && size >= s.sa && s.sm != null ? s.sm : s.max; // e.g. "up to 2 (4 if the unit has 10+ models)"
const slotMin = (cm, s) => s.g >= 0 && cm.tot[s.g] && cm.tot[s.g].min === 0 ? 0 : s.min;
const isPick = gr => gr.min >= 1 && (gr.max == null || gr.max === 1) && gr.o.length > 0;
export const defOf = gr => gr.def && gr.o.some(o => o.id === gr.def) ? gr.def : (gr.o[0] && gr.o[0].id); // without a stated default the first option is what the model has // every model has exactly one of these (default unless replaced)
export function loDefault(cm, size) {
  const c = {}; for (const s of cm.slots) c[s.id] = slotMin(cm, s);
  const sumG = gi => cm.slots.filter(s => s.g === gi).reduce((a, s) => a + c[s.id], 0);
  // room left under the caps that count this model type (e.g. "Initiates: max. 5")
  const capRoom = s => Math.min(Infinity, ...cm.caps.filter(k => k.ids.includes(s.id)).map(k => capLimit(k, size || 0) - cm.slots.filter(x => k.ids.includes(x.id)).reduce((a, x) => a + c[x.id], 0)));
  const room0 = s => Math.max(0, Math.min(slotMax(s, size || 0) - c[s.id], capRoom(s)));
  cm.tot.forEach((G, gi) => { let need = Math.max(0, G.min - sumG(gi)); for (const s of cm.slots.filter(x => x.g === gi)) { const add = Math.min(need, room0(s)); c[s.id] += add; need -= add; } });
  let rest = (size || 0) - Object.values(c).reduce((a, n) => a + n, 0);
  // a single leader model (sergeant, Lead Player, Hekatrix …) first, then the rest in order
  const order = [...cm.slots.filter(s => s.g >= 0 && cm.tot[s.g].max === 1), ...cm.slots.filter(s => !(s.g >= 0 && cm.tot[s.g].max === 1))];
  for (const s of order) { if (rest <= 0) break; let room = room0(s); if (s.g >= 0) room = Math.min(room, cm.tot[s.g].max - sumG(s.g)); const add = Math.max(0, Math.min(rest, room)); c[s.id] += add; rest -= add; }
  return { c, o: {} };
}
export function loState(cm, u) { const lo = u.lo && u.lo.c ? u.lo : loDefault(cm, u.size); for (const s of cm.slots) if (lo.c[s.id] == null) lo.c[s.id] = 0; lo.o = lo.o || {}; return lo; }
export const loSize = (cm, lo) => cm.slots.reduce((a, s) => a + (lo.c[s.id] || 0), 0);
// chosen count of each option (pick groups: the default gets the models nobody changed)
export function loPicks(cm, lo) {
  const out = []; // { s, gi, gr, o, n, def }
  cm.slots.forEach(s => s.grp.forEach((gr, gi) => { const sel = lo.o[s.id + '|' + gi] || {}; const n0 = lo.c[s.id] || 0;
    const other = gr.o.filter(o => o.id !== defOf(gr)).reduce((a, o) => a + (sel[o.id] || 0), 0);
    // a group every model must fill ("3 weapons from this list"): what is not chosen is the default option
    const need = isPick(gr) ? n0 : gr.min >= 1 && gr.o.length > 1 ? gr.min * n0 : 0;
    for (const o of gr.o) { const isDef = need > 0 && o.id === defOf(gr); const n = isDef ? Math.max(0, need - other) : (sel[o.id] || 0); out.push({ s, gi, gr, o, n, def: isDef }); } }));
  return out;
}
const lim = (x, size) => x == null ? Infinity : x;
function capLimit(c, size) { if (c.per) return Math.floor(size / c.per) * (c.pm || 1); if (c.max != null) return c.sa && size >= c.sa && c.sm != null ? c.sm : c.max; return Infinity; }
// every broken limit as a message (empty = fine)
export function loCheck(cm, lo, size) {
  const out = []; const picks = loPicks(cm, lo); const sumG = gi => cm.slots.filter(s => s.g === gi).reduce((a, s) => a + (lo.c[s.id] || 0), 0);
  for (const s of cm.slots) { const n = lo.c[s.id] || 0; const mx = slotMax(s, size); if (n > mx) out.push(`${s.n}: max. ${mx}`); if (s.g < 0 && n < s.min) out.push(`${s.n}: min. ${s.min}`); }
  cm.tot.forEach((G, gi) => { const n = sumG(gi); if (n > G.max) out.push(`${G.n}: max. ${G.max}`); if (n < G.min) out.push(`${G.n}: min. ${G.min}`); });
  cm.slots.forEach(s => s.grp.forEach((gr, gi) => { const n0 = lo.c[s.id] || 0; const ps = picks.filter(p => p.s === s && p.gi === gi && !p.def && p.n > 0); const tot = ps.reduce((a, p) => a + p.n, 0);
    const gmax = isPick(gr) ? n0 : n0 * (gr.max == null ? gr.o.length : gr.max); if (tot > gmax) out.push(`${s.n} – ${gr.n}: max. ${gmax}`);
    const gl = Math.min(lim(gr.um), gr.per ? Math.floor(size / gr.per) * (gr.pm || 1) : Infinity, gr.sa && size >= gr.sa && gr.sm != null ? gr.sm : Infinity); if (tot > gl) out.push(`${gr.n}: max. ${gl}`);
    for (const p of ps) { const o = p.o; const l = Math.min(n0 * (o.max == null ? 1 : o.max), lim(o.um), o.per ? Math.floor(size / o.per) * (o.pm || 1) : Infinity); if (p.n > l) out.push(`${o.n}: max. ${l}`); } }));
  for (const c of cm.caps) { const l = capLimit(c, size); if (l === Infinity) continue;
    const n = picks.filter(p => !p.def && (c.ids.includes(p.o.id) || c.keys.includes(nk(p.o.n)))).reduce((a, p) => a + p.n, 0) + cm.slots.filter(s => c.ids.includes(s.id)).reduce((a, s) => a + (lo.c[s.id] || 0), 0);
    if (n > l) out.push(`${c.n || 'Limit'}: max. ${l}`); }
  return out;
}
const nk = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const loPts = (cm, lo) => loPicks(cm, lo).reduce((a, p) => a + (p.def ? 0 : p.n * (p.o.p || 0)), 0);
// change the number of models of one slot; inside a group the total stays the same where it can (the plain model gives / takes)
export function loSlot(cm, lo, sid, d) {
  const s = cm.slots.find(x => x.id === sid); if (!s) return lo; const c = lo.c;
  if (s.g >= 0) { const G = cm.tot[s.g]; const mates = cm.slots.filter(x => x.g === s.g && x.id !== sid); const sum = cm.slots.filter(x => x.g === s.g).reduce((a, x) => a + (c[x.id] || 0), 0);
    // the unit size stays: another model of the group gives way (the first one that can – usually the plain model)
    if (d > 0) { if ((c[sid] || 0) >= slotMax(s, loSize(cm, lo))) return lo; const giver = mates.find(x => (c[x.id] || 0) > slotMin(cm, x) && !x.grp.length) || mates.find(x => (c[x.id] || 0) > slotMin(cm, x)); if (giver) c[giver.id]--; else if (sum >= G.max) return lo; c[sid] = (c[sid] || 0) + 1; }
    else { if ((c[sid] || 0) <= slotMin(cm, s)) return lo; const taker = mates.find(x => (c[x.id] || 0) < x.max && !x.grp.length) || mates.find(x => (c[x.id] || 0) < x.max); if (!taker && sum - 1 < G.min) return lo; c[sid]--; if (taker) c[taker.id]++; } }
  else { c[sid] = Math.max(slotMin(cm, s), Math.min(slotMax(s, loSize(cm, lo)), (c[sid] || 0) + d)); }
  // options can't outnumber their models
  s.grp.forEach((gr, gi) => { const sel = lo.o[sid + '|' + gi]; if (!sel) return; let tot = 0; for (const k of Object.keys(sel)) { sel[k] = Math.max(0, Math.min(sel[k], c[sid] - (isPick(gr) ? tot : 0))); tot += sel[k]; } });
  return lo;
}
export function loOpt(cm, lo, sid, gi, oid, d) {
  const s = cm.slots.find(x => x.id === sid); const gr = s && s.grp[gi]; if (!gr) return lo; const key = sid + '|' + gi; const sel = lo.o[key] = lo.o[key] || {};
  if (isPick(gr) && (lo.c[sid] || 0) === 1 && d === 'set') { for (const k of Object.keys(sel)) delete sel[k]; if (oid !== defOf(gr)) sel[oid] = 1; return lo; }
  sel[oid] = Math.max(0, (sel[oid] || 0) + d); if (!sel[oid]) delete sel[oid]; return lo;
}
export function loLines(cm, lo) {
  const picks = loPicks(cm, lo); const out = [];
  for (const s of cm.slots) { const n = lo.c[s.id] || 0; if (!n) continue;
    const ch = picks.filter(p => p.s === s && p.n > 0 && (!p.def || n === 1)).map(p => `${n > 1 ? p.n + '× ' : ''}${p.o.n}`);
    out.push(`${n > 1 ? n + '× ' : ''}${s.n}${ch.length ? ': ' + ch.join(', ') : ''}`); }
  return out;
}

// how many of each weapon the unit carries (by the chosen composition and wargear); null without composition data
export function weaponCounts(ds, u) {
  if (!ds || !ds.cm) return null; const cm = ds.cm; const lo = loState(cm, u); const out = new Map(); const add = (n, k) => { if (k > 0) out.set(n, (out.get(n) || 0) + k); };
  for (const s of cm.slots) { const n = lo.c[s.id] || 0; for (const [w, k] of s.dw || []) add(w, n * k); }
  for (const p of loPicks(cm, lo)) for (const w of p.o.w || []) add(w, p.n);
  return out;
}
