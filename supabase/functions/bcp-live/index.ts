// Monolith 40k – public live tracker for a Best Coast Pairings event.
// GET ?event=<BCP event id>  → event, tracked players (from table bcp_trackers) with their games per round and the standings.
// BCP is asked at most every 4 minutes per event. Only the small finished answer is cached (bcp_live.view / view_admin),
// so a normal request reads a few KB from the database instead of the full event (~1.5 MB) – this keeps database egress low.
// Uses the same public JSON the BCP website loads (no login). Opponent names here come from BCP's public pairings.
const BCP = "https://newprod-api.bestcoastpairings.com";
const RANK_VIEWERS = ["b52ec10a-e86b-4c04-9457-5d0e71b6aa73"]; // accounts that see the global ranking (Yawa)
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const H = { accept: "application/json", "client-id": "web-app", env: "bcp", origin: "https://www.bestcoastpairings.com", referer: "https://www.bestcoastpairings.com/", "user-agent": "Mozilla/5.0 (compatible; Monolith40k-live/1.0; +https://monolith40k.at)" };
async function get(path: string) { const r = await fetch(BCP + path, { headers: H }); let data: any = null; try { data = await r.json(); } catch (_) {} return { ok: r.ok, status: r.status, data }; }
const rows = (p: any): any[] => Array.isArray(p) ? p : Array.isArray(p?.data) ? p.data : Array.isArray(p?.active) ? p.active : Array.isArray(p?.results) ? p.results : [];
const num = (...v: any[]) => { for (const x of v) { const n = typeof x === "string" ? Number(x) : x; if (typeof n === "number" && Number.isFinite(n)) return n; } return null; };
const nameOf = (p: any) => { if (!p) return ""; const u = p.user || p; return `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || (typeof p.name === "string" ? p.name : ""); };
const fac = (p: any) => p?.faction?.name ?? p?.army?.name ?? p?.armyName ?? null;
const nk = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z]+/g, " ").trim();
function side(x: any, n: 1 | 2) {
  const p = x[`player${n}`]; const g = x[`player${n}Game`] || {}; const md = x.metaData || {};
  return p ? { id: String(p.id ?? ""), name: nameOf(p), faction: fac(p), score: num(g.points, g.battlePoints, g.gamePoints, md[`p${n}-gamePoints`], md[`p${n}-points`], x[`player${n}Score`]), result: num(g.gameResult, md[`p${n}-gameResult`]) } : null;
}
// global ranking (e.g. Warhammer Global Rankings) – a big list, fetched once and kept in bcp_ranks as { userId: [placing, points] }
async function fetchRanks(league: string) {
  const out: Record<string, [number, number]> = {}; let next = "", name = null;
  for (let page = 0; page < 80; page++) {
    const r = await get(`/v1/placings?limit=1000&placingsType=player&leagueId=${league}&sortAscending=false${next ? `&nextKey=${encodeURIComponent(next)}` : ""}`);
    if (!r.ok) break; const rows0 = rows(r.data);
    for (const x of rows0) { const u = x.userId ?? x.user?.id; const pl = num(x.placing); if (u && pl) out[u] = [pl, Math.round((num(x.totalPoints, x.ITCPoints) || 0) * 10) / 10]; name = name || x.league?.name || null; }
    next = r.data?.nextKey || ""; if (!next || !rows0.length) break;
  }
  return { name, data: out, n: Object.keys(out).length };
}
async function fetchAll(id: string) {
  const ev = await get(`/v1/events/${id}`); if (!ev.ok) return { error: ev.status === 404 ? "not_found" : "bcp_error", status: ev.status };
  // players: without a limit BCP returns all of them (with limit it caps at 499)
  const pl = await get(`/v1/events/${id}/players`); const plist = rows(pl.data);
  // fetched round by round in pages of 200 (BCP stops paging big events after ~500 games, and bigger pages time out)
  const games: any[] = []; const nr = Math.min(num(ev.data?.numberOfRounds) || 8, 12);
  // all rounds in parallel (BCP answers slowly; one after the other would run past the function's time limit)
  const perRound = await Promise.all(Array.from({ length: nr }, async (_, i) => {
    const rd = i + 1, out: any[] = []; let next = "";
    for (let page = 0; page < 10; page++) {
      const pr = await get(`/v1/pairings?eventId=${id}&round=${rd}&limit=200&pairingType=Pairing&expand%5B%5D=player1&expand%5B%5D=player2&expand%5B%5D=player1Game&expand%5B%5D=player2Game${next ? `&nextKey=${encodeURIComponent(next)}` : ""}`);
      if (!pr.ok) break; const list = rows(pr.data);
      for (const x of list) { const g = { round: num(x.round, x.roundNumber) ?? rd, table: num(x.table, x.tableNum), done: !!x.isDone, p1: side(x, 1), p2: side(x, 2), bye: !x.player1 || !x.player2 }; if (g.p1 || g.p2) out.push(g); }
      next = pr.data?.nextKey || ""; if (!next || !list.length) break;
    }
    return out;
  }));
  for (const l of perRound) games.push(...l);
  const e = ev.data || {};
  const players = plist.map((p: any) => ({ id: String(p.id ?? ""), uid: String(p.userId ?? p.user?.id ?? ""), name: nameOf(p), faction: fac(p), group: p.extendedGroupName ?? p.groupName ?? null, list: p.listId ?? null, det: p.subFaction?.name ?? null, team: p.team?.name ?? null, dropped: !!(p.dropped ?? p.isDropped), placing: num(p.placing, p.rank, p.place), wins: num(p.wins, p.numWins), losses: num(p.losses), draws: num(p.draws, p.ties), points: num(p.battlePoints, p.points, p.totalPoints) }));
  return { event: { id, name: e.name ?? null, start: String(e.eventDate ?? e.startDate ?? "").slice(0, 10) || null, rounds: num(e.numberOfRounds, e.status?.numberOfRounds), currentRound: num(e.currentRound, e.status?.currentRound, e.round), ended: !!(e.ended ?? e.isEnded) }, players, games };
}
// standings from the games (W/D/L and points), placing among all players by wins then points → the answer for the tracked names
function buildView(data: any, names: string[], admin: boolean) {
  const byId = new Map<string, any>(data.players.map((p: any) => [p.id, p])), byName = new Map<string, any>(data.players.map((p: any) => [nk(p.name), p]));
  const pOf = (x: any) => x ? (byId.get(x.id) || byName.get(nk(x.name)) || null) : null;
  const st = new Map<string, any>();
  for (const p of data.players) st.set(p.id, { ...p, w: 0, d: 0, l: 0, pts: 0, games: [] as any[] });
  for (const g of data.games) for (const [a0, b0] of [[g.p1, g.p2], [g.p2, g.p1]]) {
    if (!a0) continue; const a = { ...a0 }, b = b0;
    const s = st.get(a.id) || st.get(pOf(a)?.id) || (st.set(a.id, { id: a.id, name: a.name, faction: a.faction, w: 0, d: 0, l: 0, pts: 0, games: [] }), st.get(a.id));
    const done = !!g.done || (a.result !== null && (b ? b.result !== null : true));
    if (done && a.result === null && b && a.score !== null && b.score !== null) a.result = a.score > b.score ? 2 : a.score < b.score ? 0 : 1;
    s.games.push({ round: g.round, table: g.table, opp: b ? b.name : null, oppFaction: b ? b.faction : null, oppList: pOf(b)?.list ?? null, oppDet: pOf(b)?.det ?? null, oppRank: pOf(b)?.grank ?? null, score: a.score, oppScore: b ? b.score : null, result: a.result, done, bye: !b });
    if (done) { if (a.result === 2) s.w++; else if (a.result === 1) s.d++; else if (a.result === 0) s.l++; s.pts += a.score || 0; }
  }
  const all = [...st.values()].filter((s) => !s.dropped);
  const ranked = all.slice().sort((x, y) => (y.w * 2 + y.d) - (x.w * 2 + x.d) || y.pts - x.pts);
  const anyDone = data.games.some((g: any) => g.done);
  ranked.forEach((s, i) => { s.rank = s.placing ?? (anyDone ? i + 1 : null); });
  const want = names.map(nk);
  const tracked = names.map((n, i) => { const s = all.find((x) => nk(x.name) === want[i]) || [...st.values()].find((x) => nk(x.name) === want[i]) || all.find((x) => nk(x.name).includes(want[i]) || want[i].includes(nk(x.name)));
    return s ? { name: n, bcpName: s.name, faction: s.faction, det: s.det || null, list: s.list || null, grank: s.grank ?? null, group: s.group || null, team: s.team || null, rank: s.rank, w: s.w, d: s.d, l: s.l, pts: s.pts, games: s.games.sort((a: any, b: any) => a.round - b.round) } : { name: n, missing: true }; });
  if (!admin) for (const t of tracked as any[]) { delete t.grank; for (const g of t.games || []) delete g.oppRank; }
  return { event: data.event, rankName: admin ? data.rankName || null : null, total: all.length, tracked };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const q = new URL(req.url).searchParams; const id = q.get("event") || ""; const maxAge = q.get("fresh") ? 60e3 : 4 * 60e3; // "refresh now": at most once a minute
  if (!/^[A-Za-z0-9]{6,20}$/.test(id)) return json({ error: "bad_event" }, 400);
  const base = Deno.env.get("SUPABASE_URL")!, key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const sb = (path: string, init: RequestInit = {}) => fetch(`${base}/rest/v1/${path}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  const tr = await (await sb(`bcp_trackers?event_id=eq.${id}&select=title,names,friends,rank_league`)).json();
  if (!Array.isArray(tr) || !tr.length) return json({ error: "not_tracked" }, 404);
  const names: string[] = tr[0].names || []; const namesKey = JSON.stringify(names);
  // global ranking is shown to RANK_VIEWERS only (Yawa): check the caller's login
  let admin = false; const auth = req.headers.get("authorization") || "";
  if (/^Bearer ey/.test(auth)) {
    try { const p = JSON.parse(atob(auth.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); // cheap pre-check, then verified below
      if (RANK_VIEWERS.includes(p?.sub)) { const r = await fetch(`${base}/auth/v1/user`, { headers: { apikey: key, Authorization: auth } }); const u = r.ok ? await r.json() : null; admin = !!u?.id && RANK_VIEWERS.includes(u.id); } } catch (_) {}
  }
  const col = admin ? "view_admin" : "view";
  // only the small columns – never the big "data" column
  const cached = (await (await sb(`bcp_live?event_id=eq.${id}&select=${col},fetched_at,n_games,names_key`)).json())?.[0];
  let view = cached?.[col], at = cached?.fetched_at;
  const stale = !view || view.v !== 5 || cached?.names_key !== namesKey || Date.now() - Date.parse(at) > maxAge;
  if (stale) {
    const fresh: any = await fetchAll(id);
    const ok = !("error" in fresh) && !(fresh.games.length < (cached?.n_games || 0) * 0.9); // a partly failed fetch never replaces a fuller cache
    if (ok) {
      const lg = tr[0].rank_league; let rsubNew: any = null;
      if (lg) { // global ranks: only the ranks of this event's players are kept (bcp_live.rsub, refreshed daily or when players change)
        const sub = (await (await sb(`bcp_live?event_id=eq.${id}&select=rsub,rsub_at`)).json())?.[0];
        let rsub = sub?.rsub;
        const uids = fresh.players.map((p: any) => p.uid).filter(Boolean);
        if (!rsub || rsub.lg !== lg || rsub.n !== uids.length || Date.now() - Date.parse(sub.rsub_at) > 864e5) {
          const rk = (await (await sb(`bcp_ranks?league_id=eq.${lg}&select=name,data`)).json())?.[0];
          let rmap = rk?.data, rname = rk?.name;
          // the ranking is a list of ~50,000 players: loaded from BCP only when missing; to refresh it, delete the row in bcp_ranks
          if (!rk) { const r = await fetchRanks(lg); rmap = r.data; rname = r.name; if (r.n > 100) await sb("bcp_ranks", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ league_id: lg, name: r.name, data: r.data, fetched_at: new Date().toISOString() }) }); }
          if (rmap) { const m: Record<string, any> = {}; for (const u of uids) if (rmap[u]) m[u] = rmap[u]; rsub = rsubNew = { lg, n: uids.length, name: rname, m }; }
        }
        if (rsub) { fresh.rankName = rsub.name; for (const p of fresh.players) { const v = rsub.m[p.uid]; if (v) { p.grank = v[0]; p.gpts = v[1]; } } }
      }
      at = new Date().toISOString();
      const v = { ...buildView(fresh, names, false), v: 5 }, va = { ...buildView(fresh, names, true), v: 5 };
      view = admin ? va : v;
      await sb("bcp_live", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ event_id: id, data: null, view: v, view_admin: va, n_games: fresh.games.length, names_key: namesKey, fetched_at: at, ...(rsubNew ? { rsub: rsubNew, rsub_at: at } : {}) }) });
    } else if (!view) return json("error" in fresh ? fresh : { error: "bcp_error" }, 502);
  }
  const { v: _v, ...rest } = view;
  return json({ ...rest, title: tr[0].title, friends: !!tr[0].friends, fetchedAt: at });
});
