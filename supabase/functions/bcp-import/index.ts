// Monolith 40k – read the results of a Best Coast Pairings (BCP) event for the team's import tool.
// POST { url } with the member's sign-in token. Returns the event, its players and all pairings with scores.
// POST { url, teams: true }: the teams of a team event with players, factions and list addresses (the list texts need a BCP login).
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
const sm = (f: string | null) => f === "Space Marines (Astartes)" ? "Space Marines" : f;
const faction = (p: any) => ({
  faction: sm(p?.faction?.name ?? p?.army?.name ?? p?.armyName ?? null),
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
  // teams mode (team events): teams with their players, factions and the address of each player's BCP list – no pairings
  if (body.teams && ev.ok) {
    const pl = await get(`/v1/events/${id}/players`);
    if (!pl.ok) return json({ error: "bcp_error", status: pl.status }, 502);
    const teams = new Map<string, any>();
    for (const p of rows(pl.data)) {
      if (p.dropped) continue;
      const tid = String(p.teamId ?? p.team?.id ?? ""), tname = p.team?.name ?? "";
      if (!tid && !tname) continue;
      if (!teams.has(tid || tname)) teams.set(tid || tname, { id: tid, name: tname, players: [] });
      teams.get(tid || tname).players.push({ name: name(p), ...faction(p), listId: typeof p.listId === "string" && /^[A-Za-z0-9]{6,20}$/.test(p.listId) ? p.listId : null });
    }
    const e = ev.data || {};
    return json({ event: { id, name: e.name ?? null, teamSize: num(e.teamSize, e.numberOfPlayersPerTeam) }, teams: [...teams.values()].sort((a, b) => a.name.localeCompare(b.name)) });
  }
  if (!ev.ok) {
    console.log("bcp event", id, ev.status, JSON.stringify(ev.data)?.slice(0, 300));
    return json({ error: ev.status === 404 ? "not_found" : "bcp_error", status: ev.status }, 502);
  }
  const pl = await get(`/v1/events/${id}/players`); // without a limit BCP returns all players (with limit it caps at 499)
  if (!pl.ok) console.log("bcp players", id, pl.status, JSON.stringify(pl.data)?.slice(0, 300));
  // pairings: fetched round by round in pages of 200 (BCP stops paging big events after ~500 games, and bigger pages time out),
  // all rounds in parallel (BCP answers slowly; one after the other runs past the function's time limit), each page reduced right away
  const games: any[] = []; let pr = { ok: true, status: 200, data: null as any }; let p0: any = null; const nr = Math.min(num(ev.data?.numberOfRounds) || 8, 12);
  const perRound = await Promise.all(Array.from({ length: nr }, async (_, i) => {
    const rd = i + 1, out: any[] = []; let next = "";
    for (let page = 0; page < 10; page++) {
      const r = await get(`/v1/pairings?eventId=${id}&round=${rd}&limit=200&pairingType=Pairing&expand%5B%5D=player1&expand%5B%5D=player2&expand%5B%5D=player1Game&expand%5B%5D=player2Game${next ? `&nextKey=${encodeURIComponent(next)}` : ""}`);
      if (!r.ok) { if (r.status !== 404) { pr = r; console.log("bcp pairings", id, rd, r.status, JSON.stringify(r.data)?.slice(0, 200)); } break; }
      const list = rows(r.data); if (!p0) p0 = list.find((x) => x.player1 && x.player2) || list[0] || null;
      for (const x of list) { const g = { round: num(x.round, x.roundNumber, x.round_num) ?? rd, table: num(x.table, x.tableNum), p1: side(x, 1), p2: side(x, 2) }; if (g.p1 && g.p2 && g.p1.name && g.p2.name) out.push(g); }
      next = r.data?.nextKey || ""; if (!next || !list.length) break;
    }
    return out;
  }));
  for (const l of perRound) games.push(...l);
  const e = ev.data || {};
  console.log("bcp import", id, "games:", games.length, "| pairing:", p0 ? Object.keys(p0).join(",") : "-");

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
    games,
    pairingsStatus: pr.status,
  });
});
