// Army list import for the deployment planner: NewRecruit / BattleScribe JSON, or the text export of the GW app / NewRecruit.
// Returns { faction: <guess or null>, units: [{ name, size, pts }] }; matching to 40kdc datasheets happens in the planner.
export const nk = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const ALIAS = { 'space marines': 'adeptus-astartes', 'astartes': 'adeptus-astartes', 'imperial guard': 'astra-militarum', 'guard': 'astra-militarum', 'eldar': 'aeldari', 'craftworlds': 'aeldari',
  'tau': 'tau-empire', 't au empire': 'tau-empire', 'sisters of battle': 'adepta-sororitas', 'custodes': 'adeptus-custodes', 'admech': 'adeptus-mechanicus', 'votann': 'leagues-of-votann',
  'heretic astartes': 'chaos-space-marines', 'chaos space marines': 'chaos-space-marines', 'daemons': 'chaos-daemons', 'knights': 'imperial-knights', 'gsc': 'genestealer-cults', 'emperor s children': 'emperors-children' };
export function guessFaction(text, facs) {
  const cands = []; for (const f of facs) cands.push([nk(f.name), f.key]); for (const [a, k] of Object.entries(ALIAS)) cands.push([a, k]);
  cands.sort((a, b) => b[0].length - a[0].length); // chapters ("blood angels") before the parent ("space marines")
  // points in brackets are dropped first ("Army Roster (Imperium - Adeptus Custodes) [2000pts]")
  const lines = String(text).split(/\r?\n/).slice(0, 40).map(l => nk(l.replace(/[([][^)\]]*\d+\s*(?:points?|pts?)[^)\]]*[)\]]/gi, ' ')));
  const all = ' ' + lines.join(' ') + ' ';
  // longest names first; short aliases ("guard", "knights") only on a line of their own or at its start/end, so a unit such as
  // "Custodian Guard" cannot win over the faction named in the header
  for (const [n, k] of cands) if (lines.some(l => l === n || l.endsWith(' ' + n) || l.startsWith(n + ' ')) || (n.length >= 8 && all.includes(' ' + n + ' '))) return k;
  return null;
}
// ---- NewRecruit / BattleScribe roster JSON
function modelsIn(sel) { if (sel.type === 'model') return +sel.number || 1; return (sel.selections || []).reduce((a, c) => a + modelsIn(c), 0); }
function ptsOf(sel) { const c = (sel.costs || []).find(c => /pts|points/i.test(c.name || '')); return (c ? +c.value || 0 : 0) + (sel.selections || []).reduce((a, x) => a + ptsOf(x), 0); }
export function fromJson(j) {
  const r = j.roster || j; const forces = r.forces || (r.force ? [].concat(r.force) : []); const units = []; let fac = null;
  const walk = (sels) => { for (const s of sels || []) {
    if (s.type === 'unit' || s.type === 'model') { units.push({ name: s.name, size: s.type === 'model' ? (+s.number || 1) : (modelsIn(s) || 1), pts: ptsOf(s) }); continue; }
    walk(s.selections); } };
  for (const f of forces) { fac = fac || String(f.catalogueName || '').split(' - ').pop(); walk(f.selections); for (const sub of f.forces || []) walk(sub.selections); }
  return { factionText: [fac, r.name].filter(Boolean).join('\n'), units };
}
// ---- text: GW app ("Necron Warriors (90 Points)" + "• 10x Necron Warrior") and NewRecruit ("Necron Warriors [90 pts]: …", "Char1: 10x …")
const HEAD = /^\s*(?:char\d+:\s*)?(?:\d+x\s+)?(.+?)\s*[([]\s*(\d+)\s*(?:points?|pts?|p)\s*[)\]]\s*:?(.*)$/i;
const SKIP = /^(strike force|incursion|onslaught|combat patrol|army roster|\+\+|exported|detachment|battle size|warlord|enhancement)/i;
export function fromText(text) {
  const lines = String(text).replace(/\t/g, '  ').split(/\r?\n/); const units = []; let cur = null, first = true;
  const firstLine = lines.findIndex(l => l.trim());
  for (const [li, raw] of lines.entries()) {
    const ln = raw.replace(/\s+$/, ''); if (!ln.trim()) continue;
    const h = !/^\s*[•◦\-*+]/.test(ln) && ln.match(HEAD);
    if (h) { if (first) { first = false; if (!/^\s*(char\d+:|\d+x )/i.test(ln) && units.length === 0 && /\d{2,4}\s*(points|pts)/i.test(ln) && (+h[2] >= 500 || li === firstLine)) continue; } // the list title is the very first line // list title "My list (2000 Points)"
      if (SKIP.test(h[1].trim())) continue;
      const lead = ln.match(/^\s*(?:char\d+:\s*)?(\d+)x\s+/i);
      cur = { name: h[1].replace(/^\s*(char\d+:\s*)/i, '').trim(), size: 0, pts: +h[2], lead: lead ? +lead[1] : 0, rest: h[3] || '' }; units.push(cur); continue; }
    if (!cur) continue;
    const m = ln.match(/^(\s*)[•◦\-*+]?\s*(\d+)\s*x\s+(.+)$/i); if (!m) continue;
    const depth = m[1].length; (cur.items = cur.items || []).push({ depth, n: +m[2], name: m[3].replace(/[:(].*$/, '').trim() });
  }
  for (const u of units) {
    const its = u.items || []; const d0 = its.length ? Math.min(...its.map(i => i.depth)) : 0; const top = its.filter(i => i.depth === d0);
    // NewRecruit one-liners: "Necron Warriors [90 pts]: 10x Necron Warrior, …" – models before the weapons
    if (!its.length && u.rest) { const mm = [...u.rest.matchAll(/(\d+)x\s+([^,:]+)/g)]; u.cand = mm.map(x => ({ n: +x[1], name: x[2].trim() })); }
    else u.cand = top;
    delete u.items; delete u.rest;
  }
  return { factionText: lines.slice(0, 15).join('\n'), units };
}
// size from the candidate lines: count those that are model types of the datasheet (or everything when the first-level lines are all "Nx")
export function sizeFor(u, ds) {
  if (u.size) return u.size; if (u.lead) return u.lead;
  const types = (ds.mb || []).map(t => nk(t[0])); const c = u.cand || [];
  const hit = c.filter(i => types.some(t => t && (nk(i.name) === t || nk(i.name).replace(/s$/, '') === t.replace(/s$/, '') || nk(i.name).includes(t) || t.includes(nk(i.name)))));
  if (hit.length) return hit.reduce((a, i) => a + i.n, 0);
  return 0; // unknown → the planner uses the minimum
}
export function matchDs(name, dss) {
  const n = nk(name); if (!n) return null; let best = dss.find(d => nk(d.n) === n); if (best) return best;
  const sing = s => s.replace(/s\b/g, ''); best = dss.find(d => sing(nk(d.n)) === sing(n)); if (best) return best;
  const c = dss.filter(d => nk(d.n).startsWith(n) || n.startsWith(nk(d.n))); if (c.length) return c.sort((a, b) => Math.abs(nk(a.n).length - n.length) - Math.abs(nk(b.n).length - n.length))[0];
  const words = n.split(' ').filter(w => w.length > 2); let top = null, sc = 0;
  for (const d of dss) { const dn = nk(d.n); const k = words.filter(w => dn.includes(w)).length / Math.max(words.length, dn.split(' ').length); if (k > sc) { sc = k; top = d; } }
  return sc >= .6 ? top : null;
}
export function parseAny(text) {
  const t = String(text || '').trim(); if (!t) return null;
  if (t[0] === '{' || t[0] === '[') { try { return fromJson(JSON.parse(t)); } catch (_) {} }
  return fromText(t);
}
