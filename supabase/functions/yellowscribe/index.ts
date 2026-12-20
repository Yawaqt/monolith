// Monolith 40k – send a list from the list builder to Yellowscribe (Tabletop Simulator) and return the army code.
// POST { army } with the member's sign-in token; army is Yellowscribe's own data model ({ edition, order, units }).
// Yellowscribe's site does not allow other websites to call it from the browser, so this function forwards the call.
const YS = "https://yellowscribe.link/getArmyCode?uiHeight=700&uiWidth=1200&decorativeNames=&modules=MatchedPlay";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  // Only signed-in team members (checked with the database's own role function)
  const auth = req.headers.get("authorization") || "";
  const chk = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/has_role`, {
    method: "POST",
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ min_role: "team" }),
  });
  if (!chk.ok || (await chk.json()) !== true) return json({ error: "forbidden" }, 403);

  const raw = await req.text();
  if (raw.length > 3_000_000) return json({ error: "too_big" }, 413);
  let army: any;
  try { army = JSON.parse(raw).army; } catch (_) { return json({ error: "bad_json" }, 400); }
  if (!army || !Array.isArray(army.order) || typeof army.units !== "object" || !army.order.length) return json({ error: "empty" }, 400);

  const r = await fetch(YS, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ edition: army.edition || "11e", order: army.order, units: army.units }) });
  let data: any = null; try { data = await r.json(); } catch (_) { /* not json */ }
  if (!r.ok || !data || !data.code) { console.log("yellowscribe", r.status, JSON.stringify(data)?.slice(0, 300)); return json({ error: "yellowscribe", status: r.status }, 502); }
  return json({ code: String(data.code) });
});
