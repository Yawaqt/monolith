// Monolith 40k – list builder data sync (admins only).
// POST { source: "wahapedia" | "mfm" | "missions" | "layouts" | "all" } with an admin's sign-in token,
// or with the x-sync-key header (weekly pg_cron job; the key lives in public.lb_settings, readable only by the service role).
// Wahapedia: the public CSV data export (datasheets, wargear, options, detachments, enhancements) – "powered by Wahapedia".
// MFM: the online Munitorum Field Manual (points, requisition thresholds, Detachment Points, enhancement costs).
// Results are stored per faction in public.lb_data (readable by admins only).
import { flight, rows, tokens, parseMfm, tier } from "./mfm-parse.ts";
import { parseDeck } from "./missions-parse.ts";

const WH = "https://wahapedia.ru/wh40k11ed/";
const MFM = "https://mfm.warhammer-community.com/en/";
const UA = { "user-agent": "Mozilla/5.0 (compatible; Monolith40k-listbuilder/1.0; +https://monolith40k.at)" };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------- helpers
async function text(url: string): Promise<string> {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return (await r.text()).replace(/^﻿/, "");
}
function csv(t: string): Record<string, string>[] {
  const lines = t.split(/\r?\n/).filter(l => l.length);
  const head = lines[0].split("|").map(h => h.trim());
  return lines.slice(1).map(l => { const v = l.split("|"); const o: Record<string, string> = {}; head.forEach((h, i) => { if (h) o[h] = (v[i] ?? "").trim(); }); return o; });
}
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…", times: "×" };
const plain = (h: string) => (h || "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<li[^>]*>/gi, "\n• ").replace(/<\/(p|ul|div)>/gi, "\n")
  .replace(/<[^>]+>/g, "")
  .replace(/&(#\d+|[a-z]+);/gi, (_, e) => e[0] === "#" ? String.fromCharCode(+e.slice(1)) : (ENT[e.toLowerCase()] ?? `&${e};`))
  .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
const group = <T extends Record<string, string>>(list: T[], key: string) => { const m = new Map<string, T[]>(); for (const r of list) { const k = r[key]; if (!m.has(k)) m.set(k, []); m.get(k)!.push(r); } return m; };
const byLine = (a: Record<string, string>, b: Record<string, string>) => (+a.line || 0) - (+b.line || 0);

async function store(rowsIn: { key: string; data: unknown }[]) {
  const base = Deno.env.get("SUPABASE_URL")!, key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  for (let i = 0; i < rowsIn.length; i += 4) {
    const chunk = rowsIn.slice(i, i + 4).map(r => ({ ...r, updated_at: new Date().toISOString() }));
    const r = await fetch(`${base}/rest/v1/lb_data`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(chunk) });
    if (!r.ok) throw new Error(`store ${r.status}: ${(await r.text()).slice(0, 200)}`);
  }
}

// ---------- Wahapedia
async function syncWahapedia() {
  const files = ["Last_update", "Factions", "Source", "Datasheets", "Datasheets_models", "Datasheets_wargear", "Datasheets_options", "Datasheets_unit_composition", "Datasheets_keywords", "Datasheets_models_cost", "Datasheets_leader", "Datasheets_abilities", "Abilities", "Detachments", "Enhancements"];
  const raw: Record<string, Record<string, string>[]> = {};
  await Promise.all(files.map(async f => { raw[f] = csv(await text(`${WH}${f}.csv`)); }));
  const last = raw.Last_update[0]?.last_update || "";
  const legendsSrc = new Set(raw.Source.filter(s => /legend/i.test(s.name) || /legend/i.test(s.type)).map(s => s.id));
  const models = group(raw.Datasheets_models, "datasheet_id"), wg = group(raw.Datasheets_wargear, "datasheet_id"), opts = group(raw.Datasheets_options, "datasheet_id");
  const comp = group(raw.Datasheets_unit_composition, "datasheet_id"), kws = group(raw.Datasheets_keywords, "datasheet_id"), cost = group(raw.Datasheets_models_cost, "datasheet_id");
  const abil = group(raw.Datasheets_abilities, "datasheet_id"), abById = new Map(raw.Abilities.map(a => [a.id, a]));
  const leads = new Map<string, string[]>(); for (const l of raw.Datasheets_leader) { if (!leads.has(l.leader_id)) leads.set(l.leader_id, []); leads.get(l.leader_id)!.push(l.attached_id); }
  const out: { key: string; data: unknown }[] = []; const index: unknown[] = [];
  for (const f of raw.Factions) {
    const ds = raw.Datasheets.filter(d => d.faction_id === f.id && d.virtual !== "true").map(d => {
      const k = (kws.get(d.id) || []);
      let tierNow: [number, number] = [1, 0]; const c: [number, number, number, string][] = [];
      for (const r of (cost.get(d.id) || []).sort(byLine)) { if (!r.cost) { tierNow = tier(r.description.toUpperCase()); continue; } const m = r.description.match(/(\d+)/); c.push([tierNow[0], tierNow[1], +r.cost, m ? m[1] : r.description]); }
      return {
        i: d.id, n: d.name, r: d.role, lg: legendsSrc.has(d.source_id), lo: plain(d.loadout), tr: plain(d.transport), sup: d.is_support === "true", lk: d.link,
        kw: k.filter(x => x.is_faction_keyword !== "true").map(x => x.keyword), fk: k.filter(x => x.is_faction_keyword === "true").map(x => x.keyword),
        m: (models.get(d.id) || []).sort(byLine).map(x => [x.name, x.M, x.T, x.Sv, x.inv_sv, x.W, x.Ld, x.OC]),
        w: (wg.get(d.id) || []).sort(byLine).map(x => [x.name, x.range, x.type, x.A, x.BS_WS, x.S, x.AP, x.D, plain(x.description)]),
        o: (opts.get(d.id) || []).sort(byLine).map(x => { const ch = [...x.description.matchAll(/<li[^>]*>(.*?)<\/li>/gi)].map(m => plain(m[1])); let choices = ch;
          if (!choices.length) { const m = plain(x.description).match(/(?:one of the following|replaced with)[:\s]+(.+?)\.?$/i); if (m && /,/.test(m[1])) choices = m[1].split(/,\s*(?:or\s+)?|\s+or\s+/).map(s => s.trim()).filter(Boolean); }
          return { t: plain(x.description.replace(/<ul[\s\S]*<\/ul>/i, "")), c: choices }; }),
        uc: (comp.get(d.id) || []).sort(byLine).map(x => plain(x.description)),
        c,
        ab: (abil.get(d.id) || []).sort(byLine).map(x => { const a = x.ability_id ? abById.get(x.ability_id) : null; return [x.name || a?.name || "", x.type, plain(x.description || (x.type === "Datasheet" ? a?.description || "" : "")), x.parameter || ""]; }).filter(a => a[0]),
        ld: leads.get(d.id) || [],
      };
    });
    const det = raw.Detachments.filter(d => d.faction_id === f.id).map(d => ({ i: d.id, n: d.name, dp: +d.dp || 0, fd: (d.force_disposition || "").split(/,\s*/).filter(Boolean), t: d.type }));
    const enh = raw.Enhancements.filter(e => e.faction_id === f.id).map(e => ({ i: e.id, n: e.name, c: +e.cost || 0, d: e.detachment_id, dn: e.detachment, up: e.upgrade === "true", tx: plain(e.description) }));
    out.push({ key: `wh:${f.id}`, data: { id: f.id, name: f.name, ds, det, enh } });
    index.push({ id: f.id, name: f.name, n: ds.length });
  }
  out.push({ key: "wh:meta", data: { last_update: last, synced_at: new Date().toISOString(), factions: index } });
  await store(out);
  return { factions: index.length, datasheets: raw.Datasheets.length, last_update: last };
}

// ---------- MFM
async function syncMfm() {
  const home = await text(MFM);
  const slugs = [...new Set([...home.matchAll(/href="\/en\/([a-z0-9-]+)"/g)].map(m => m[1]))];
  const out: { key: string; data: unknown }[] = []; const index: unknown[] = []; const errors: string[] = [];
  for (let i = 0; i < slugs.length; i += 6) {
    await Promise.all(slugs.slice(i, i + 6).map(async slug => {
      try {
        const t = tokens(rows(flight(await text(MFM + slug)))).map(x => x.t);
        const p = parseMfm(t);
        if (!p.units.length) { errors.push(`${slug}: no units`); return; }
        out.push({ key: `mfm:${slug}`, data: { slug, ...p } });
        index.push({ slug, name: p.name, version: p.version, units: p.units.length, dets: p.dets.length });
      } catch (e) { errors.push(`${slug}: ${(e as Error).message}`); }
    }));
  }
  if (!index.length) throw new Error("MFM: nothing parsed – " + errors.join("; "));
  out.push({ key: "mfm:meta", data: { synced_at: new Date().toISOString(), factions: index, errors } });
  await store(out);
  return { factions: index.length, errors };
}

// ---------- Mission Deck (Primary and Secondary Mission card texts for the mission tracker)
async function syncMissions() {
  const page = await text(WH + "the-rules/mission-deck-2026-27/");
  const { pm, sm } = parseDeck(page);
  const np = Object.keys(pm).length, ns = Object.keys(sm).length;
  if (np < 10 || ns < 10) throw new Error(`Mission Deck: nur ${np} Primary / ${ns} Secondary gefunden`);
  await store([{ key: "missions", data: { pm, sm, synced_at: new Date().toISOString(), src: "Chapter Approved 2026-27: Mission Deck" } }]);
  return { primary: np, secondary: ns };
}

// ---------- Terrain layouts (GDM 2026, layouts by Battlemaster): image addresses per Force Disposition matchup
const GDM = "https://gdmissions.app";
const FD: [string, string][] = [["hold", "take-and-hold"], ["purge", "purge-the-foe"], ["recon", "reconnaissance"], ["assets", "priority-assets"], ["disrupt", "disruption"]];
async function syncLayouts() {
  type Lay = { n: number; img: string; meas: string; labels?: string; ov?: boolean; portrait: boolean; group: string };
  const pairs: Record<string, Lay[]> = {}; const errors: string[] = [];
  const jobs: [string, string, string, string][] = [];
  for (let i = 0; i < FD.length; i++) for (let j = i; j < FD.length; j++) jobs.push([FD[i][0], FD[j][0], FD[i][1], FD[j][1]]);
  await Promise.all(jobs.map(async ([a, b, sa, sb]) => {
    try {
      // the page data is JSON escaped once or several times inside the HTML: without the backslashes it reads as plain JSON
      const html = (await text(`${GDM}/11th/layouts/${sa}/${sb}`)).replace(/\\/g, "");
      const grp = (html.match(/"name":"([^"]+)","layouts"/) || [])[1] || "";
      const seen = new Map<number, Lay>(); let m;
      // since Dec 2026 (Event Companion 1.4): base picture plus transparent overlays (measurements, area letters)
      const re = /"number":(\d+),"name":"[^"]*","image":"([^"]+)","overlays":\{"measurements":"([^"]+)"(?:,"areaLabels":"([^"]+)")?/g;
      while ((m = re.exec(html))) { const n = +m[1]; if (!seen.has(n)) seen.set(n, { n, img: GDM + m[2], meas: GDM + m[3], ...(m[4] ? { labels: GDM + m[4] } : {}), ov: true, portrait: /portrait/.test(m[2]), group: grp }); }
      // the older format: a picture without and one with measurements
      const re0 = /"number":(\d+),"name":"[^"]*","image":"([^"]+)","measurementsImage":"([^"]+)/g;
      if (!seen.size) while ((m = re0.exec(html))) { const n = +m[1]; if (!seen.has(n)) seen.set(n, { n, img: GDM + m[2], meas: GDM + m[3], portrait: /portrait/.test(m[3]), group: grp }); }
      const list = [...seen.values()].sort((x, y) => x.n - y.n);
      if (!list.length) { errors.push(`${sa}/${sb}: keine Layouts`); return; }
      pairs[[a, b].sort().join("|")] = list;
    } catch (e) { errors.push(`${sa}/${sb}: ${(e as Error).message}`); }
  }));
  if (Object.keys(pairs).length < 10) throw new Error("Layouts: " + errors.join("; "));
  await store([{ key: "layouts", data: { pairs, synced_at: new Date().toISOString(), src: GDM + "/11th/layouts", errors } }]);
  return { matchups: Object.keys(pairs).length, errors };
}
async function syncKey(): Promise<string | null> {
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/lb_settings?key=eq.sync_key&select=value`, { headers: { apikey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}` } });
  if (!r.ok) return null; const rows = await r.json(); return rows[0]?.value || null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  // admins only (checked with the database's own role function), or the scheduled job with the sync key
  const sent = req.headers.get("x-sync-key");
  const viaKey = !!sent && sent.length >= 32 && sent === await syncKey();
  if (!viaKey) {
    const chk = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/has_role`, { method: "POST", headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: req.headers.get("authorization") || "", "Content-Type": "application/json" }, body: JSON.stringify({ min_role: "admin" }) });
    if (!chk.ok || (await chk.json()) !== true) return json({ error: "Nur für Admins." }, 403);
  }
  let source = "all"; try { source = (await req.json())?.source || "all"; } catch (_) { /* default */ }
  try {
    const res: Record<string, unknown> = {};
    if (source === "wahapedia" || source === "all") res.wahapedia = await syncWahapedia();
    if (source === "mfm" || source === "all") res.mfm = await syncMfm();
    if (source === "missions" || source === "all") res.missions = await syncMissions();
    if (source === "layouts" || source === "all") res.layouts = await syncLayouts();
    return json({ ok: true, ...res });
  } catch (e) { return json({ error: (e as Error).message }, 500); }
});
