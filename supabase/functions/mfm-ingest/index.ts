// MFM ingest: receives the rendered text of a faction page of the online Munitorum Field Manual (posted from a browser that
// has the page open, with the token from lb_settings 'mfm_token'), parses it and stores it in public.mfm_factions. Earlier header kept below:
// MFM sync: reads the online Munitorum Field Manual (40k-rules.warhammer-community.com, the official points pages) and stores
// per faction the unit costs (with the "1st to 2nd / 3rd+" tiers), wargear costs, leader/support targets, detachments and
// enhancements in public.mfm_factions. ?f=<slug> syncs one faction; ?all=1 reads the faction list and runs every faction as
// its own call (each has its own CPU budget). Called daily by pg_cron and by hand; only public points data is stored.
const BASE = 'https://40k-rules.warhammer-community.com/en';
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', accept: 'text/html' };
const DISP = new Set(['TAKE AND HOLD', 'PURGE THE FOE', 'DISRUPTION', 'RECONNAISSANCE', 'PRIORITY ASSETS']);
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—' };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e] ?? m));
function lines(html: string) {
  const a = html.indexOf('<main'), b = html.indexOf('</main>'); let h = a >= 0 ? html.slice(a, b > a ? b : undefined) : html;
  h = h.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, '\n');
  return decode(h).split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
const up = (s: string) => /[A-Z]/.test(s) && s === s.toUpperCase();
const arrows = (s: string) => /^[▲▼]+$/.test(s);
const price = (s: string) => { const m = s.match(/(\d[\d,]*)\s*pts$/i); return m ? +m[1].replace(/,/g, '') : null; };
function tier(h: string) {
  if (/^YOUR UNITS? COSTS?$/i.test(h)) return { from: 1, to: null };
  const m = h.match(/YOUR (\d+)(?:ST|ND|RD|TH)(?: TO (\d+)(?:ST|ND|RD|TH))?\s*(\+)?\s*UNITS? COSTS?/i);
  if (!m) return { from: 1, to: null };
  return { from: +m[1], to: m[2] ? +m[2] : (m[3] ? null : +m[1]) };
}
function parse(L: string[]) {
  const version = (L.find(x => /^v\d+(\.\d+)*$/.test(x)) || '').slice(1);
  const name = L[0];
  const iU = L.indexOf('UNITS'); const iD = L.indexOf('DETACHMENTS', iU + 1);
  const units: any[] = []; let u: any = null, t: any = null, mode = '', pend: number | null = null, wg: string | null = null;
  const isStart = (i: number) => { if (!up(L[i]) || /^YOUR /.test(L[i]) || /^(LEADER|SUPPORT|WARGEAR OPTIONS)$/.test(L[i])) return false; let j = i + 1; while (j < L.length && arrows(L[j])) j++; return /^YOUR /.test(L[j] || ''); };
  for (let i = iU + 1; i < (iD > 0 ? iD : L.length); i++) {
    const x = L[i];
    if (isStart(i)) { u = { n: x, tiers: [], wargear: [], leader: [], support: [], ch: '' }; units.push(u); t = null; mode = ''; pend = null; continue; }
    if (!u) continue;
    if (arrows(x)) { if (!u.tiers.length) u.ch = x; continue; }
    if (/^YOUR /.test(x)) { t = { ...tier(x), sizes: [] }; u.tiers.push(t); mode = 'cost'; continue; }
    if (x === 'WARGEAR OPTIONS') { mode = 'wg'; continue; }
    if (x === 'LEADER' || x === 'SUPPORT') { const nx = L[i + 1] || ''; (x === 'LEADER' ? u.leader : u.support).push(...nx.split(/,\s*/).filter(Boolean)); i++; continue; }
    if (mode === 'cost') { const m = x.match(/^(\d+) models?$/i); if (m) { pend = +m[1]; continue; } const p = price(x); if (p != null && pend != null && t) { t.sizes.push([pend, p]); pend = null; } continue; }
    if (mode === 'wg') { if (/^per /i.test(x)) { wg = x.replace(/^per /i, ''); continue; } const p = price(x); if (p != null && wg) { u.wargear.push([wg, p]); wg = null; } }
  }
  const dets: any[] = []; let d: any = null, en: string | null = null, emode = false;
  if (iD > 0) for (let i = iD + 1; i < L.length; i++) {
    const x = L[i];
    if (up(x) && /^\d+DP$/.test(L[i + 1] || '')) { d = { n: x, dp: parseInt(L[i + 1]), disp: [], unique: '', enh: [] }; dets.push(d); i++; emode = false; continue; }
    if (!d) continue;
    if (DISP.has(x) && !emode) { d.disp.push(x); continue; }
    if (/^UNIQUE:/i.test(x)) { d.unique = x.replace(/^UNIQUE:\s*/i, ''); continue; }
    if (x === 'ENHANCEMENTS') { emode = true; continue; }
    if (!emode) continue;
    if (/^(LEADER|UNIQUE|ONLY|KEYWORD)[^:]*:/i.test(x)) { const last = d.enh[d.enh.length - 1]; if (last) last[2] = x; continue; }
    const p = price(x); if (p != null && en) { d.enh.push([en, p]); en = null; continue; }
    if (!arrows(x)) en = x;
  }
  for (const x of units) { if (!x.ch) delete x.ch; for (const k of ['wargear', 'leader', 'support']) if (!x[k].length) delete x[k]; }
  return { name, version, units, detachments: dets };
}
async function token() { const url = Deno.env.get('SUPABASE_URL')!, key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!; const r = await fetch(`${url}/rest/v1/lb_settings?key=eq.mfm_token&select=value`, { headers: { apikey: key, Authorization: `Bearer ${key}` } }); if (!r.ok) return null; const j = await r.json(); return j[0] ? String(j[0].value).replace(/^"|"$/g, '') : null; }
async function store(slug: string, v: any) {
  const url = Deno.env.get('SUPABASE_URL')!, key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const r = await fetch(`${url}/rest/v1/mfm_factions?on_conflict=slug`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ slug, name: v.name, version: v.version, data: v, fetched_at: new Date().toISOString() }) });
  if (!r.ok) throw new Error('store ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
const CORS = { 'access-control-allow-origin': 'https://40k-rules.warhammer-community.com', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
Deno.serve(async (req) => {
  const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...CORS } });
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    const b = await req.json(); const tok = await token();
    if (!tok || b.token !== tok) return json({ error: 'token' }, 401);
    if (!b.slug || !/^[a-z0-9-]+$/.test(b.slug) || typeof b.text !== 'string' || b.text.length > 400000) return json({ error: 'input' }, 400);
    const L = b.text.split('\n').map((x: string) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const v = parse(L); if (!v.units.length) return json({ error: 'no units', name: v.name, first: L.slice(0, 20) }, 422);
    await store(b.slug, v); return json({ name: v.name, version: v.version, units: v.units.length, detachments: v.detachments.length });
  } catch (e) { return json({ error: String(e) }, 500); }
});
