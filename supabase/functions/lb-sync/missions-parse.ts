// Mission Deck (Chapter Approved 2026-27) from Wahapedia: the page keeps every card as an HTML string in
// JavaScript arrays (ContentPM = Primary Missions, ContentSM = Secondary Missions). We turn each card into
// a small structure the mission tracker can show: [kind, text, vp?] lines.
type El = { tag: string; cls: string; kids: (El | string)[] };
const VOID = new Set(["br", "img", "hr", "input", "meta", "link", "wbr"]);
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…", times: "×" };
const dec = (s: string) => s.replace(/&(#\d+|[a-z]+);/gi, (_, e) => e[0] === "#" ? String.fromCharCode(+e.slice(1)) : (ENT[e.toLowerCase()] ?? `&${e};`));

export function parseHtml(html: string): El {
  const root: El = { tag: "root", cls: "", kids: [] }; const stack = [root];
  const re = /<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g; let m;
  while ((m = re.exec(html))) {
    if (m[4] != null) { stack[stack.length - 1].kids.push(dec(m[4])); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) { for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; } continue; }
    const cls = (m[3].match(/class\s*=\s*"([^"]*)"/) || [, ""])[1];
    const el: El = { tag, cls, kids: [] }; stack[stack.length - 1].kids.push(el);
    if (tag === "br") el.kids.push("\n");
    if (!VOID.has(tag) && !/\/\s*$/.test(m[3])) stack.push(el);
  }
  return root;
}
const has = (e: El, c: string) => (" " + e.cls + " ").includes(" " + c + " ");
const text = (n: El | string): string => typeof n === "string" ? n : n.kids.map(text).join("");
const clean = (s: string) => s.replace(/[ \t\r]+/g, " ").replace(/ *\n */g, "\n").trim();
function find(e: El, c: string): El | null { for (const k of e.kids) if (typeof k !== "string") { if (has(k, c)) return k; const f = find(k, c); if (f) return f; } return null; }
function all(e: El, c: string, out: El[] = []): El[] { for (const k of e.kids) if (typeof k !== "string") { if (has(k, c)) out.push(k); else all(k, c, out); } return out; }

export type Line = [string, string, [string, string][]?];
export type Card = { n: string; lg: string; fx?: boolean; b: Line[] };
function score(s: El): Line {
  const vps: [string, string][] = []; let t = "";
  const walk = (k: El | string) => {
    if (typeof k === "string") { t += k; return; }
    if (has(k, "caPmVPCol")) { const v = find(k, "caPmVP"); vps.push([clean(v ? text(v) : ""), clean(all(k, "caPmCumul").map(text).join(" "))]); return; }
    if (has(k, "caPmVP")) { vps.push([clean(text(k)), ""]); return; }
    if (has(k, "caPmVPPair")) { for (const x of k.kids) walk(x); return; }
    if (has(k, "caPmPlus")) { t += "+ "; return; }
    if (has(k, "caPmOr")) { t += " OR "; return; }
    for (const x of k.kids) walk(x);
  };
  for (const k of s.kids) walk(k);
  return ["s", clean(t), vps];
}
function body(e: El, out: Line[]) {
  for (const k of e.kids) {
    if (typeof k === "string") { const s = clean(k); if (s) out.push(["t", s]); continue; }
    if (has(k, "caPmBlock")) { body(k, out); continue; }
    if (has(k, "caPmHdr")) { out.push(["h", clean(text(k))]); continue; }
    if (has(k, "caPmWhen")) { out.push(["w", clean(text(k)).replace(/^WHEN:\s*/i, "")]); continue; }
    if (has(k, "caPmScore")) { out.push(score(k)); continue; }
    if (has(k, "caPmIntro")) { out.push(["i", clean(text(k))]); continue; }
    if (has(k, "caPmNote")) { out.push(["n", clean(text(k))]); continue; }
    if (has(k, "caAct")) { const h = find(k, "caActHdr"); const b = find(k, "caActBody"); out.push(["a", clean(h ? text(h) : ""), [[clean(b ? text(b) : text(k)), ""]]]); continue; }
    const s = clean(text(k)); if (s) out.push(["t", s]);
  }
}
export function card(html: string): Card | null {
  const r = parseHtml(html); const nm = find(r, "ca7Name"); if (!nm) return null;
  const lg = find(r, "ca7Legend"), b = find(r, "ca7Body"); const lines: Line[] = []; if (b) body(b, lines);
  return { n: clean(text(nm)), lg: lg ? clean(text(lg)) : "", ...(find(r, "ca7Fixed") ? { fx: true } : {}), b: lines };
}
// the JS array literal "var ContentXX = ['...', '...'];" -> list of HTML strings
export function jsArray(page: string, name: string): string[] {
  const i = page.indexOf(`var ${name} = [`); if (i < 0) return [];
  const out: string[] = []; const re = /'((?:[^'\\]|\\.)*)'\s*(,|\])/g; re.lastIndex = i + name.length + 7; let m;
  while ((m = re.exec(page))) { out.push(m[1].replace(/\\(.)/g, (_, c) => c === "n" ? "\n" : c)); if (m[2] === "]") break; }
  return out;
}
export function parseDeck(page: string) {
  const pm: Record<string, Card> = {}, sm: Record<string, Card> = {};
  for (const h of jsArray(page, "ContentPM")) { const c = card(h); if (c) pm[c.n] = c; }
  for (const h of jsArray(page, "ContentSM")) { const c = card(h); if (c) sm[c.n] = c; }
  return { pm, sm };
}
