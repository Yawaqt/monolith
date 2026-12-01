// Parse the online Munitorum Field Manual (a Next.js page): the React flight data in self.__next_f holds the whole tree.
export function flight(html: string): string {
  let out = "";
  const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  let m;
  while ((m = re.exec(html))) { try { out += JSON.parse(m[1]); } catch (_) { /* skip */ } }
  return out;
}
export function rows(fl: string): Map<string, unknown> {
  const map = new Map<string, unknown>();
  let i = 0;
  while (i < fl.length) {
    const c = fl.indexOf(":", i); if (c < 0) break;
    const id = fl.slice(i, c);
    if (!/^[0-9a-f]+$/.test(id)) { const nl = fl.indexOf("\n", i); if (nl < 0) break; i = nl + 1; continue; }
    if (fl[c + 1] === "T") { const comma = fl.indexOf(",", c); const len = parseInt(fl.slice(c + 2, comma), 16); const enc = new TextEncoder().encode(fl.slice(comma + 1)); map.set(id, new TextDecoder().decode(enc.slice(0, len))); i = comma + 1 + new TextDecoder().decode(enc.slice(0, len)).length; continue; }
    const nl = fl.indexOf("\n", c); const body = fl.slice(c + 1, nl < 0 ? fl.length : nl);
    try { map.set(id, JSON.parse(body)); } catch (_) { map.set(id, body); }
    i = nl < 0 ? fl.length : nl + 1;
  }
  return map;
}
export type Tok = { t: string; c: string };
export function tokens(map: Map<string, unknown>, rootId = "0"): Tok[] {
  const out: Tok[] = []; const seen = new Set<string>();
  const walk = (n: unknown, cls: string, depth: number) => {
    if (depth > 400 || n == null || n === false || n === true) return;
    if (typeof n === "string") {
      const r = n.match(/^\$[L@]?([0-9a-f]+)$/);
      if (r) { if (!seen.has(r[1]) && map.has(r[1])) { seen.add(r[1]); walk(map.get(r[1]), cls, depth + 1); } return; }
      if (n.startsWith("$")) return;
      const s = n.trim(); if (s) out.push({ t: s, c: cls }); return;
    }
    if (typeof n === "number") { out.push({ t: String(n), c: cls }); return; }
    if (Array.isArray(n)) {
      if (n[0] === "$" && typeof n[1] === "string" && n.length >= 4) { const p = (n[3] || {}) as Record<string, unknown>; walk(p.children, String(p.className || cls), depth + 1); return; }
      for (const x of n) walk(x, cls, depth + 1); return;
    }
    if (typeof n === "object") { const o = n as Record<string, unknown>; if ("children" in o) walk(o.children, String(o.className || cls), depth + 1); }
  };
  // walk every row so lazily streamed parts are included, in id order of first use from the root
  walk(map.get(rootId), "", 0);
  for (const [id, v] of map) if (!seen.has(id)) { seen.add(id); walk(v, "", 0); }
  return out;
}

// ---------- MFM token stream -> units, detachments
const DISPO = ["TAKE AND HOLD", "PURGE THE FOE", "DISRUPTION", "RECONNAISSANCE", "PRIORITY ASSETS"];
const isTier = (s: string) => /^YOUR\b.*\bCOSTS?$/.test(s);
export function tier(h: string): [number, number] { // "YOUR 1ST TO 2ND UNITS COST" -> [1,2]; "YOUR 3RD + UNIT COSTS" -> [3,0] (0 = no upper limit)
  const n = [...h.matchAll(/(\d+)\s*(?:ST|ND|RD|TH)/gi)].map(m => +m[1]);
  if (n.length >= 2) return [n[0], n[1]];
  if (n.length === 1) return /\+/.test(h) ? [n[0], 0] : [n[0], n[0]];
  return [1, 0];
}
const isUpper = (s: string) => /[A-Z]/.test(s) && s === s.toUpperCase() && !/pts$/.test(s);
const ptsOf = (s: string) => { const m = s.match(/(\d+)\s*pts$/); return m ? +m[1] : null; };
export type MfmUnit = { n: string; s: string; t: { f: number; to: number; z: [number, number][] }[]; ld?: string[]; sp?: string[]; wg?: [string, number][] };
export type MfmDet = { n: string; dp: number; fd: string[]; u?: string; e: [string, number, boolean, string[]?][] };
export function parseMfm(t: string[]) {
  const start = t.lastIndexOf("UNITS"); const dIdx = t.indexOf("DETACHMENTS", start);
  const name = t[t.findIndex(x => /^v\d/.test(x)) - 1] || "";
  const version = t.find(x => /^v\d/.test(x)) || "";
  const units: MfmUnit[] = []; const dets: MfmDet[] = [];
  let section = ""; let u: MfmUnit | null = null; let cur: { f: number; to: number; z: [number, number][] } | null = null; let mode = "";
  const end = dIdx > 0 ? dIdx : t.length;
  for (let i = start + 1; i < end; i++) {
    const s = t[i].replace(/‑/g, "-");
    if (s === "▲" || s === "▼" || s === "Show Legends") continue;
    if (isTier(s)) { if (u) { const [f, to] = tier(s); cur = { f, to, z: [] }; u.t.push(cur); mode = "tier"; } continue; }
    const mm = s.match(/^(\d+)\s+models?$/i);
    if (mm && mode === "tier" && cur) { const p = ptsOf(t[i + 1] || ""); if (p != null) { cur.z.push([+mm[1], p]); i++; } continue; }
    if (s === "LEADER" || s === "SUPPORT") { if (u) { const list = (t[i + 1] || "").split(/,\s*/).map(x => x.trim()).filter(Boolean); if (s === "LEADER") u.ld = list; else u.sp = list; i++; } mode = ""; continue; }
    if (s === "WARGEAR OPTIONS") { mode = "wg"; continue; }
    if (s === "UPDATED") { i++; mode = ""; continue; }
    if (mode === "wg" && u) { const p = ptsOf(t[i + 1] || ""); if (p != null && !isUpper(s)) { (u.wg ||= []).push([s, p]); i++; continue; } }
    if (isUpper(s)) {
      const nx = (t[i + 1] || "").replace(/‑/g, "-");
      if (isTier(nx) || nx === "▲" || nx === "▼") { u = { n: s, s: section, t: [] }; units.push(u); cur = null; mode = ""; }
      else { section = s; u = null; mode = ""; }
    }
  }
  let d: MfmDet | null = null; mode = "";
  for (let i = dIdx + 1; dIdx > 0 && i < t.length; i++) {
    const s = t[i].replace(/‑/g, "-");
    if (s.startsWith("data-") || s.startsWith("Warhammer 40,000:") || /^E\{/.test(s)) break;
    const dp = s.match(/^(\d)\s*DP$/);
    if (dp && d) { d.dp = +dp[1]; continue; }
    if (DISPO.includes(s) && d && mode !== "enh") { d.fd.push(s); continue; }
    if (s.startsWith("UNIQUE:") && d) { d.u = s.slice(7).trim(); continue; }
    if (s === "ENHANCEMENTS") { mode = "enh"; continue; }
    if (/^(LEADER|SUPPORT|BODYGUARD)S?:$/.test(s)) { const e = d && d.e[d.e.length - 1]; if (e) e[3] = (t[i + 1] || "").split(/,\s*/).map(x => x.trim()).filter(Boolean); i++; continue; } // enhancement only for these units
    const p = ptsOf(t[i + 1] || "");
    if (mode === "enh" && d && p != null && !/^\d+\s*pts$/.test(s)) { d.e.push([s.replace(/\s*\(Upgrade\)\s*/i, " ").trim(), p, /\(Upgrade\)/i.test(s)]); i++; continue; }
    if (isUpper(s) && /^\d\s*DP$/.test(t[i + 1] || "")) { d = { n: s, dp: 0, fd: [], e: [] }; dets.push(d); mode = ""; continue; }
    if (isUpper(s) && i > dIdx + 1 && t[i + 1] && /^\d\s*DP$/.test(t[i + 1])) continue;
  }
  return { name, version, units, dets };
}
