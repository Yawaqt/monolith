// Monolith 40k – read the results of a Best Coast Pairings (BCP) event for the team's import tool.
// POST { url } with the member's sign-in token. Returns the event, its players and all pairings with scores.
// BCP has no official API; this uses the same public JSON the BCP website loads. Only team members may call it.
const BCP = "https://newprod-api.bestcoastpairings.com";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function bcpHeaders(): Record<string, string> {
  const h: Record<string, string> = {
    accept: "application/json",
    "client-id": "web-app",
    env: "bcp",
    origin: "https://www.bestcoastpairings.com",
    referer: "https://www.bestcoastpairings.com/",
    "user-agent": "Mozilla/5.0 (compatible; Monolith40k-import/1.0; +https://monolith40k.at)",
  };
  const token = Deno.env.get("BCP_TOKEN"); // optional: only needed if BCP ever requires a login for pairings
  if (token) h.authorization = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
  return h;
}

async function get(path: string): Promise<{ ok: boolean; status: number; data: any }> {
  const r = await fetch(BCP + path, { headers: bcpHeaders() });
  let data: any = null;
  try { data = await r.json(); } catch (_) { /* not json */ }
  return { ok: r.ok, status: r.status, data };
}

const rows = (p: any): any[] =>
  Array.isArray(p) ? p : Array.isArray(p?.data) ? p.data : Array.isArray(p?.active) ? p.active : Array.isArray(p?.results) ? p.results : [];

function eventIdFrom(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (!/(^|\.)bestcoastpairings\.com$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/\/event\/([A-Za-z0-9]{6,20})/) || u.pathname.match(/\/events\/([A-Za-z0-9]{6,20})/);
    if (m) return m[1];
    const q = u.searchParams.get("eventId") || u.searchParams.get("event");
    return q && /^[A-Za-z0-9]{6,20}$/.test(q) ? q : null;
  } catch (_) {
    return /^[A-Za-z0-9]{6,20}$/.test(url.trim()) ? url.trim() : null;
  }
}

const name = (p: any): string => {
  if (!p) return "";
  const u = p.user || p;
  const full = `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim();
  return full || (typeof p.name === "string" ? p.name : "") || "";
};
const num = (...v: any[]) => { for (const x of v) { const n = typeof x === "string" ? Number(x) : x; if (typeof n === "number" && Number.isFinite(n)) return n; } return null; };
const faction = (p: any) => ({
  faction: p?.faction?.name ?? p?.army?.name ?? p?.armyName ?? null,
  sub: p?.subFaction?.name ?? p?.subfaction?.name ?? null,
});

function side(pairing: any, n: 1 | 2) {
  const p = pairing[`player${n}`] || null;
  const g = pairing[`player${n}Game`] || {};
  const md = pairing.metaData || {};
  return p
    ? {
        id: String(p.id ?? p.playerId ?? ""),
        userId: String(p.userId ?? p.user?.id ?? ""),
        name: name(p),
        ...faction(p),
        score: num(g.points, g.battlePoints, g.gamePoints, md[`p${n}-gamePoints`], md[`p${n}-points`], pairing[`player${n}Score`]),
        result: num(g.gameResult, md[`p${n}-gameResult`]), // 2 win, 1 draw, 0 loss
      }
    : null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  // Only signed-in team members (checked with the database's own role function)
  const auth = req.headers.get("authorization") || "";
  const base = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const chk = await fetch(`${base}/rest/v1/rpc/has_role`, {
    method: "POST",
    headers: { apikey: anon, Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ min_role: "team" }),
  });
  if (!chk.ok || (await chk.json()) !== true) return json({ error: "forbidden" }, 403);

  let body: any = {};
  try { body = await req.json(); } catch (_) { /* empty */ }
  const id = eventIdFrom(String(body.url || ""));
  if (!id) return json({ error: "bad_link" }, 400);

  const ev = await get(`/v1/events/${id}`);
  if (!ev.ok) {
    console.log("bcp event", id, ev.status, JSON.stringify(ev.data)?.slice(0, 300));
    return json({ error: ev.status === 404 ? "not_found" : "bcp_error", status: ev.status }, 502);
  }
  const pl = await get(`/v1/events/${id}/players?limit=499`);
  // pairings: BCP allows at most 499 per request and pages with nextKey
  const pairs: any[] = []; let pr = { ok: true, status: 200, data: null as any }; let next = "";
  for (let page = 0; page < 10; page++) {
    pr = await get(`/v1/pairings?eventId=${id}&limit=499&pairingType=Pairing&expand%5B%5D=player1&expand%5B%5D=player2&expand%5B%5D=player1Game&expand%5B%5D=player2Game${next ? `&nextKey=${encodeURIComponent(next)}` : ""}`);
    if (!pr.ok) { console.log("bcp pairings", id, pr.status, JSON.stringify(pr.data)?.slice(0, 300)); break; }
    pairs.push(...rows(pr.data));
    next = pr.data?.nextKey || "";
    if (!next) break;
  }
  if (!pl.ok) console.log("bcp players", id, pl.status, JSON.stringify(pl.data)?.slice(0, 300));
  const e = ev.data || {};
  // log the shapes so field names can be checked in the function logs
  const p0 = pairs.find((x) => x.player1 && x.player2) || pairs[0];
  console.log("bcp shapes", id, "pairs:", pairs.length, "| event:", Object.keys(e).join(","), "| team:", JSON.stringify({ t: e.teamEvent, g: e.gameType, ts: e.teamSize }),
    "| pairing:", p0 ? Object.keys(p0).join(",") : "-", "| player:", p0?.player1 ? Object.keys(p0.player1).join(",") : "-",
    "| game:", p0?.player1Game ? JSON.stringify(p0.player1Game).slice(0, 400) : "-", "| meta:", p0?.metaData ? JSON.stringify(p0.metaData).slice(0, 400) : "-",
    "| round:", JSON.stringify({ r: p0?.round, rn: p0?.roundNumber }));

  return json({
    event: {
      id,
      name: e.name ?? e.eventName ?? null,
      start: (e.eventDate ?? e.startDate ?? e.start ?? "").slice?.(0, 10) || null,
      end: (e.eventEndDate ?? e.endDate ?? e.end ?? "").slice?.(0, 10) || null,
      teamEvent: Boolean(e.teamEvent ?? e.isTeamEvent ?? e.teamGame ?? (e.teamSize > 1)),
      rounds: num(e.numberOfRounds, e.status?.numberOfRounds),
    },
    players: rows(pl.data).map((p: any) => ({ id: String(p.id ?? ""), userId: String(p.userId ?? p.user?.id ?? ""), name: name(p), ...faction(p) })),
    games: pairs
      .map((x: any) => ({ round: num(x.round, x.roundNumber, x.round_num), table: num(x.table, x.tableNum), p1: side(x, 1), p2: side(x, 2) }))
      .filter((g: any) => g.p1 && g.p2 && g.p1.name && g.p2.name),
    pairingsStatus: pr.status,
  });
});
