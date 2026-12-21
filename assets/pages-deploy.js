// Deployment planner (team members; access per app settings): a true-scale 60 × 44" board with the 11th edition terrain layouts (45 layouts, 15 matchups),
// both armies from the list builder with their real base sizes, measuring edge to edge, movement / threat / aura rings,
// coherency (11th: within 2" of another model, all within 9"), a simplified line of sight, JPEG export, and saved board states (dp_plans, grouped by army). Data: assets/data/kdc (40kdc, CC BY 4.0).
import { parseAny, guessFaction, matchDs, sizeFor, nk } from './dp-import.js?v=202612211106';
import { db, DEMO } from './db.js?v=202612211106';
import { getLang } from './i18n.js?v=202612211106';
import { state, esc, toast, modal, confirmBox, fmtDate } from './core.js?v=202612211106';
import { kdcFactions, kdcMerge, kdcKey } from './lb-core.js?v=202612211106';
import { crumbs } from './ui.js?v=202612211106';

const L = (de, en) => getLang() === 'de' ? de : en;
const W = 60, H = 44, MM = 25.4;
// below the board: an area for units that are not on the table (strategic reserves, deep strike, embarked in a transport)
// below the board: reserves / deep strike and transports, one row for my army and one for the opponent
const OFF = H + 3, OH = 15, OG = 1, HT = OFF + 2 * OH + OG; const offY = side => side === 'b' ? OFF + OH + OG : OFF; const FIT = [-1, -1, W + 2, HT + 2];
const onBoard = m => m.y <= H + 0.5;
const DISP = ['Take and Hold', 'Purge the Foe', 'Disruption', 'Reconnaissance', 'Priority Assets'];
const slug = s => String(s).toLowerCase().replace(/\s+/g, '-');
// layouts changed in the Warhammer Event Companion 1.4 (9 December 2026) that the 40kdc data does not have yet: shown with a warning
const CHANGED = new Set('Take and Hold|Take and Hold|B,Take and Hold|Take and Hold|C,Take and Hold|Purge the Foe|A,Take and Hold|Purge the Foe|C,Take and Hold|Reconnaissance|B,Take and Hold|Reconnaissance|C,Take and Hold|Priority Assets|C,Purge the Foe|Purge the Foe|C,Reconnaissance|Reconnaissance|A,Reconnaissance|Reconnaissance|C,Priority Assets|Priority Assets|A,Priority Assets|Priority Assets|C,Purge the Foe|Reconnaissance|B,Purge the Foe|Reconnaissance|C,Purge the Foe|Priority Assets|A,Purge the Foe|Priority Assets|C,Purge the Foe|Disruption|A,Disruption|Reconnaissance|A,Disruption|Reconnaissance|B,Disruption|Reconnaissance|C,Disruption|Take and Hold|A,Disruption|Take and Hold|B,Disruption|Take and Hold|C,Disruption|Priority Assets|A,Disruption|Priority Assets|B,Disruption|Priority Assets|C'.split(',').map(x => { const [a, b, v] = x.split('|'); return [slug(a), slug(b)].sort().join('|') + '|' + 'ABC'.indexOf(v); }));
const changedNow = () => D && D.built_pkg !== 'v14' && CHANGED.has([slug(P.me), slug(P.opp)].sort().join('|') + '|' + (P.v - 1));
const SIDE = { a: { col: '#1D9E75', ink: '#0b4d39', name: () => L('Ich', 'Me') }, b: { col: '#c0392b', ink: '#6e1c13', name: () => L('Gegner', 'Opponent') } };
const uid = () => Math.random().toString(36).slice(2, 9);
const cache = new Map();
async function json(path) { if (cache.has(path)) return cache.get(path); const ix = path.endsWith('index.json') ? null : await json('assets/data/kdc/index.json');
  const r = await fetch(path + (ix ? `?b=${encodeURIComponent(ix.built_at)}` : ''), ix ? {} : { cache: 'no-cache' }); if (!r.ok) throw new Error(L('Spieldaten fehlen.', 'Game data missing.')); const v = await r.json(); cache.set(path, v); return v; }

let D = null;        // deploy.json: layouts, matchups, hulls
let P = null;        // the plan: { name, me, opp, v, flip, units:[…], show:{…}, aura }
let PLAN = null;     // saved row { id, name } or null
let S = { sel: null, multi: [], mode: 'move', unitDrag: true, ruler: [], place: null, vb: null, pen: { k: 'a', c: '#c0392b' } };
// marks: measurements that stay on the board ({t:'m', a, b} – an end is a model {m} or a point {x, y}, so it follows the model)
// and pen strokes ({t:'l' line | 'a' arrow, p:[[x,y],[x,y]], c}); each belongs to the round it was made in (r)
const CHG = [[12, '#c0392b'], [9, '#e67e22'], [6, '#e6b800'], [3, '#1D9E75']];
const PEN = ['#c0392b', '#1D9E75', '#2f6fd6', '#e6a100', '#8e44ad', '#111315', '#ffffff'];
const marksHere = () => (P.marks || []).filter(k => (k.r || 0) === P.step);
let PLANS = null; // saved plans of this account (list for the save panel)
let el0 = null;

const fresh = () => ({ sv: 3, name: L('Neue Aufstellung', 'New deployment'), me: 'Take and Hold', opp: 'Take and Hold', v: 1, flip: false, units: [], steps: [], step: 0, marks: [],
  show: { obj: true, ter: true, move: true, threat: false, aura: false, los: false, deny: false, names: true, terr: false, outf: false, resv: false, centre: false, eng: false }, aura: 6 });

export async function deploy(el) {
  el0 = el; el.innerHTML = head() + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  try { MH = await json('assets/data/kdc/hulls-manual.json'); } catch (_) { MH = {}; }
  try { D = await json('assets/data/kdc/deploy.json'); } catch (e) { el.innerHTML = head() + `<p class="err">${esc(e.message)}</p>`; return; }
  if (!P) { try { P = JSON.parse(localStorage.getItem('monolith.deploy.v1')) || fresh(); } catch { P = fresh(); } P = { ...fresh(), sv: P.sv, ...P, show: { ...fresh().show, ...(P.show || {}) } }; migrate(P); PLAN = P._plan || null; }
  S.vb = S.vb || FIT.slice(); rounds(); try { LAST = JSON.stringify(P); } catch {} UNDO = [];
  draw();
  // "deploy in the planner" from the list builder: that list goes to my side
  let lbId = null; try { lbId = sessionStorage.getItem('monolith.deploy.lb'); sessionStorage.removeItem('monolith.deploy.lb'); } catch (_) {}
  if (lbId) { try { const row = await db.get('lb_lists', { id: +lbId }); if (row) { if ((P.units || []).some(u => u.side === 'a') && !(await confirmBox(L(`„${row.name}“ zusätzlich zu den Einheiten auf deiner Seite laden?`, `Load “${row.name}” in addition to the units on your side?`), { title: L('Liste laden', 'Load list'), submit: L('Laden', 'Load') }))) return; await loadLb(row, 'a'); } } catch (e) { toast(e.message, true); } }
}
const head = () => crumbs([[L('Deployment-Planer', 'Deployment planner')]], L('Test · nur Admins', 'Test · admins only'));
// fixed phases: 0 = deployment, 1 = scout moves, 2–6 = battle rounds 1–5; whatever is moved is stored in the phase that is selected
const NS = 7;
const RN = i => i === 0 ? L('Aufstellung', 'Deployment') : i === 1 ? L('Scout-Phase', 'Scout moves') : L(`Runde ${i - 1}`, `Round ${i - 1}`);
// plans saved before the scout phase existed (6 steps: deployment + rounds): the rounds move up by one, marks too
function migrate(p) { if (!p) return p;
  if (p.sv !== 2 && p.sv !== 3) { if (Array.isArray(p.steps) && p.steps.length) p.steps = [p.steps[0] || null, null, ...p.steps.slice(1)];
    if (p.step >= 1) p.step += 1; for (const k of p.marks || []) if ((k.r || 0) >= 1) k.r += 1; p.sv = 2; }
  // v3: the opponent got reserve / transport boxes of its own in a second row – its off-board models move down there
  if (p.sv === 2) { const d = OH + OG, sideOf = new Map((p.units || []).map(u => [u.uid, u.side]));
    for (const u of p.units || []) if (u.side === 'b') for (const m of u.models || []) if (m.y > H + .5) m.y += d;
    for (const st of p.steps || []) if (st && st.pos) for (const [k, arr] of Object.entries(st.pos)) if (sideOf.get(k) === 'b') for (const q of arr) if (q && q[1] > H + .5) q[1] += d;
    p.sv = 3; }
  return p; }
function rounds() { migrate(P); if (!Array.isArray(P.steps)) P.steps = []; P.steps = P.steps.slice(0, NS).map(x => x && x.pos ? { pos: x.pos } : null); while (P.steps.length < NS) P.steps.push(null); if (!(P.step >= 0 && P.step < NS)) P.step = 0; }
// undo: every saved change keeps the state before it (up to 80 steps, this session)
let UNDO = [], LAST = null;
const keep = () => { try { if (P && P.steps && P.steps.length === NS && !S.playing && !anim) P.steps[P.step] = snap(); } catch {}
  try { const str = JSON.stringify(P); if (str !== LAST) { if (LAST) { UNDO.push(LAST); if (UNDO.length > 80) UNDO.shift(); } LAST = str; } } catch {}
  try { const ub = el0 && el0.querySelector('[data-undo]'); if (ub) ub.disabled = !UNDO.length; } catch {}
  try { localStorage.setItem('monolith.deploy.v1', JSON.stringify({ ...P, _plan: PLAN })); } catch {} };
function undo() { if (!UNDO.length) return; LAST = UNDO.pop(); P = JSON.parse(LAST); S.sel = null; S.ruler = []; S.place = null;
  try { localStorage.setItem('monolith.deploy.v1', JSON.stringify({ ...P, _plan: PLAN })); } catch {} draw(); }

// ---------- layout of the current matchup
const matchup = () => { const a = slug(P.me), b = slug(P.opp); return D.matchups.find(m => (slug(m.a) === a && slug(m.b) === b) || (slug(m.a) === b && slug(m.b) === a)); };
const layout = () => { const m = matchup(); return m ? D.layouts.find(l => l.mu === m.id && l.v === P.v) || null : null; };
// which zone is mine: the attacker zone by default, "flip" swaps
const myRole = () => P.flip ? 'defender' : 'attacker';

// ---------- geometry
const inch = mm => mm / MM;
function shapeOf(m) {
  if (m.sh === 'h' && D.hulls[m.hull]) return { k: 'p', pts: D.hulls[m.hull].p };
  if (m.sh === 'q') { const a = inch(m.w || 60) / 2, b = inch(m.l || 100) / 2; return { k: 'p', pts: [[-a, -b], [a, -b], [a, b], [-a, b]] }; } // hull entered by hand (rectangle, mm)
  if (m.sh === 'o') return { k: 'e', a: inch(m.w) / 2, b: inch(m.l) / 2 };
  return { k: 'c', r: inch(m.w || 32) / 2 };
}
const rot = (x, y, deg) => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [x * c - y * s, x * s + y * c]; };
// distance from the model's centre to its base edge in direction (dx, dy)
function edge(m, dx, dy) {
  const s = shapeOf(m); const L0 = Math.hypot(dx, dy) || 1; dx /= L0; dy /= L0;
  if (s.k === 'c') return s.r;
  const [lx, ly] = rot(dx, dy, -(m.rot || 0));
  if (s.k === 'e') return (s.a * s.b) / Math.sqrt((s.b * lx) ** 2 + (s.a * ly) ** 2);
  let best = 0; const p = s.pts; // ray from the centre against the hull outline
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; const ex = x2 - x1, ey = y2 - y1; const den = lx * ey - ly * ex; if (Math.abs(den) < 1e-9) continue;
    const t = (x1 * ey - y1 * ex) / den, u = (x1 * ly - y1 * lx) / den; if (t > 0 && u >= 0 && u <= 1) best = Math.max(best, t); }
  return best || 1;
}
const maxR = m => { const s = shapeOf(m); return s.k === 'c' ? s.r : s.k === 'e' ? Math.max(s.a, s.b) : Math.max(...s.pts.map(([x, y]) => Math.hypot(x, y))); };
// coherency (11th edition): every model within 2″ of at least one other model of its unit, and every model within 9″ of every other one
function coherency(u) {
  const ms = u.models.filter(m => m.on && onBoard(m)); const bad = new Set(); if (ms.length < 2) return { ok: true, bad };
  const d = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y; return Math.max(0, Math.hypot(dx, dy) - edge(a, dx, dy) - edge(b, -dx, -dy)); };
  // too far apart: mark the models that are far from the most others (the stragglers), not the whole unit
  const farN = new Map();
  for (const a of ms) { let near = false, n = 0; for (const b of ms) { if (a === b) continue; const v = d(a, b); if (v <= 2.0001) near = true; if (v > 9.0001) n++; } farN.set(a.id, n); if (!near) bad.add(a.id); }
  const mx = Math.max(...farN.values()); const far = mx > 0; if (far) for (const [id, n] of farN) if (n === mx) bad.add(id);
  return { ok: !bad.size, bad, far };
}
const allModels = () => P.units.flatMap(u => u.models.filter(m => m.on).map(m => ({ ...m, u })));

// ---------- SVG
function shapeSvg(m, attrs) {
  const s = shapeOf(m);
  if (s.k === 'c') return `<circle cx="0" cy="0" r="${s.r}" ${attrs}/>`;
  if (s.k === 'e') return `<ellipse cx="0" cy="0" rx="${s.a}" ry="${s.b}" ${attrs}/>`;
  return `<polygon points="${s.pts.map(p => p.join(',')).join(' ')}" ${attrs}/>`;
}
const poly = (p, a) => `<polygon points="${p.map(x => x.join(',')).join(' ')}" ${a}/>`;
// simplified line of sight: terrain footprints and dense walls block and cast their shadow away from the observer.
// A model standing on a footprint (any part of its base on it) sees out of it: that footprint and the walls on it do not block it.
// Footprints linked into one terrain area (the eye icon in the event companion, g in the data) count together.
const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const baseOn = (m, p) => { if (inPoly(m.x, m.y, p)) return true;
  for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12, dx = Math.cos(a), dy = Math.sin(a), r = edge(m, dx, dy) + .05; if (inPoly(m.x + dx * r, m.y + dy * r, p)) return true; } return false; }; // touching counts
function shadows(o, body = o) { // o: the point that looks (x, y); body: the model it belongs to (for standing on a footprint)
  const lay = layout(); if (!lay) return ''; const far = 200; const q = [];
  const cast = (A, B) => { const pa = [A[0] + (A[0] - o.x) * far, A[1] + (A[1] - o.y) * far], pb = [B[0] + (B[0] - o.x) * far, B[1] + (B[1] - o.y) * far]; q.push(poly([A, B, pb, pa], '')); };
  let on = lay.pieces.filter(pc => pc.t === 'a' && baseOn(body, pc.v));
  const gs = new Set(on.map(a => a.g).filter(Boolean)); if (gs.size) on = lay.pieces.filter(pc => pc.t === 'a' && (on.includes(pc) || gs.has(pc.g)));
  const ids = new Set(on.map(a => a.a).filter(Boolean));
  // walls of those areas: by the area they belong to; older data without it: walls mostly inside the footprint
  const onIt = (pc, w) => pc.a ? ids.has(pc.a) : on.some(a => w.p.filter(([x, y]) => inPoly(x, y, a.v)).length * 2 >= w.p.length);
  for (const pc of lay.pieces) {
    if (pc.t === 'a') { if (on.includes(pc)) continue; for (let i = 0; i < pc.v.length; i++) cast(pc.v[i], pc.v[(i + 1) % pc.v.length]); continue; }
    if (pc.c !== 'dense') continue;
    for (const w of pc.w) { if (onIt(pc, w)) continue; for (let i = 0; i < w.p.length - 1; i++) cast(w.p[i], w.p[i + 1]); }
  }
  return q.join('');
}
// line of sight of several models (a whole unit): shadow only where none of them can see – the shadows of the first model,
// clipped by the shadows of each other model (nested clip paths intersect)
// a model sees from any point of its base or hull: large ones (vehicles, hulls, bases over 50 mm) look from points along their
// outline as well as from the centre, small bases from the centre
function eyesOf(m) { const pts = [{ x: m.x, y: m.y }]; if (maxR(m) < 1) return pts;
  const n = maxR(m) > 2.5 ? 16 : 8; for (let i = 0; i < n; i++) { const a = i * 2 * Math.PI / n, dx = Math.cos(a), dy = Math.sin(a), r = edge(m, dx, dy) * .97; pts.push({ x: m.x + dx * r, y: m.y + dy * r }); } return pts; }
function losSvg(models) {
  // crisp edges: anti-aliased seams between neighbouring shadow pieces would show through the stacked clip paths as light streaks
  const ms = models.flatMap(m => eyesOf(m).map(p => ({ p, m }))); if (!ms.length) return ''; const sh = ms.map(({ p, m }) => shadows(p, m).replace(/<polygon /g, '<polygon shape-rendering="crispEdges" '));
  if (ms.length === 1) return `<g class="dp-los" opacity=".42" fill="#0e1012">${sh[0]}</g>`;
  const defs = sh.slice(1).map((p, i) => `<clipPath id="dplos${i}">${p}</clipPath>`).join('');
  let g = sh[0]; for (let i = sh.length - 2; i >= 0; i--) g = `<g clip-path="url(#dplos${i})">${g}</g>`;
  return `<defs>${defs}</defs><g class="dp-los" opacity=".42" fill="#0e1012">${g}</g>`;
}
// a measurement from A to B (each a model {m} or a point {x, y}): always the shortest way, base edge to base edge, with the distance in the middle
const ptOf = x => x && x.m ? allModels().find(m => m.id === x.m) || null : x;
// outline of a model as polygon + rounding radius (a round base = its centre + radius), a point = itself
function outlineOf(o) { if (!o.u) return { p: [[o.x, o.y]], r: 0 }; const s = shapeOf(o);
  if (s.k === 'c') return { p: [[o.x, o.y]], r: s.r };
  if (s.k === 'e') { const p = []; for (let i = 0; i < 48; i++) { const a = i * Math.PI / 24, dx = Math.cos(a), dy = Math.sin(a), r = edge(o, dx, dy); p.push([o.x + dx * r, o.y + dy * r]); } return { p, r: 0 }; }
  return { p: s.pts.map(([x, y]) => { const [wx, wy] = rot(x, y, o.rot || 0); return [o.x + wx, o.y + wy]; }), r: 0 }; }
function segPt(px, py, x1, y1, x2, y2) { const ex = x2 - x1, ey = y2 - y1, L = ex * ex + ey * ey; const t = L ? Math.max(0, Math.min(1, ((px - x1) * ex + (py - y1) * ey) / L)) : 0; return [x1 + ex * t, y1 + ey * t]; }
// shortest way between two outlines: [point on A, point on B, distance]; touching or overlapping = 0
function closest(A, B) { let best = [A.p[0], B.p[0], Infinity];
  const scan = (P, Q, sw) => { for (const [px, py] of P) for (let i = 0; i < Q.length; i++) { const [x1, y1] = Q[i], [x2, y2] = Q[(i + 1) % Q.length]; const q = segPt(px, py, x1, y1, x2, y2), d = Math.hypot(q[0] - px, q[1] - py); if (d < best[2]) best = sw ? [q, [px, py], d] : [[px, py], q, d]; } };
  scan(A.p, B.p, false); scan(B.p, A.p, true);
  const inside = (pt, Q) => Q.length > 2 && inPoly(pt[0], pt[1], Q);
  if (A.p.some(pt => inside(pt, B.p)) || B.p.some(pt => inside(pt, A.p))) return [best[0], best[0], 0];
  let [p, q, d] = best; const ux = d ? (q[0] - p[0]) / d : 0, uy = d ? (q[1] - p[1]) / d : 0;
  p = [p[0] + ux * Math.min(A.r, d), p[1] + uy * Math.min(A.r, d)]; q = [q[0] - ux * Math.min(B.r, d), q[1] - uy * Math.min(B.r, d)];
  return [p, q, Math.max(0, d - A.r - B.r)]; }
function rulerSvg(A, B, id) { const a = ptOf(A), b = ptOf(B); if (!a || !b) return ''; const [p1, p2, d] = closest(outlineOf(a), outlineOf(b));
  return `<g class="dp-mk"${id != null ? ` data-mk="${id}"` : ''}><line x1="${p1[0]}" y1="${p1[1]}" x2="${p2[0]}" y2="${p2[1]}" class="dp-rul"/><circle cx="${p1[0]}" cy="${p1[1]}" r=".18" class="dp-rp"/><circle cx="${p2[0]}" cy="${p2[1]}" r=".18" class="dp-rp"/><g class="dp-rlg" transform="translate(${(p1[0] + p2[0]) / 2} ${(p1[1] + p2[1]) / 2})"><rect x="-2.3" y="-1.05" width="4.6" height="1.6" rx=".4" class="dp-rlb"/><text y=".2" class="dp-rlt">${(Math.round(d * 10) / 10).toFixed(1)}″</text></g></g>`; }
// while dragging: the outline where the model stood (dashed) and how far it has moved – every point of the model moves the same distance
function moveSvg(m, dx, dy) { const d = Math.hypot(dx, dy); if (d < .05) return ''; const ol = outlineOf({ ...m, u: 1 });
  const ghost = ol.p.length === 1 ? `<circle cx="${m.x}" cy="${m.y}" r="${ol.r}"/>` : `<polygon points="${ol.p.map(x => x.join(',')).join(' ')}"/>`;
  const x2 = m.x + dx, y2 = m.y + dy;
  return `<g class="dp-ghost">${ghost}</g><g class="dp-mk"><line x1="${m.x}" y1="${m.y}" x2="${x2}" y2="${y2}" class="dp-rul"/><circle cx="${m.x}" cy="${m.y}" r=".18" class="dp-rp"/><g class="dp-rlg" transform="translate(${(m.x + x2) / 2} ${(m.y + y2) / 2})"><rect x="-2.3" y="-1.05" width="4.6" height="1.6" rx=".4" class="dp-rlb"/><text y=".2" class="dp-rlt">${(Math.round(d * 10) / 10).toFixed(1)}″</text></g></g>`; }
function board() {
  const lay = layout(); const sel = P.units.find(u => u.uid === S.sel?.u);
  const zones = lay ? lay.zones.map(z => poly(z.p, `class="dp-zone ${z.pl === myRole() ? 'me' : 'op'}"`)).join('') : '';
  const ter = lay && P.show.ter ? lay.pieces.map(pc => pc.t === 'a' ? poly(pc.v, 'class="dp-area"') : (pc.w.length ? pc.w.map(w => `<polyline points="${w.p.map(x => x.join(',')).join(' ')}" class="dp-wall ${pc.c}" stroke-width="${w.th}"/>`).join('') : poly(pc.v, `class="dp-feat ${pc.c}"`))).join('') : '';
  // eye icons of the event companion: open = the footprints count as one terrain area, crossed = separate
  const eyes = lay && P.show.ter ? (lay.eyes || []).map(([x, y, open]) => `<g class="dp-eye${open ? '' : ' x'}" transform="translate(${x} ${y})"><title>${esc(open ? L('Ein Geländebereich: beide Footprints zählen zusammen', 'Single terrain area: both footprints count together') : L('Getrennte Geländebereiche', 'Separate terrain areas'))}</title><circle r=".95" class="dp-eye-b"/><path d="M-.62 0Q0 -.52 .62 0Q0 .52 -.62 0Z" class="dp-eye-o"/><circle r=".2" class="dp-eye-p"/>${open ? '' : '<line x1="-.6" y1="-.6" x2=".6" y2=".6" class="dp-eye-s"/>'}</g>`).join('') : '';
  // map overlays: territory line (between attacker and defender territory), outflank 6″ and reserves 8″ from the battlefield edges, centre ground 3″ / 6″
  const onEdge = (a, b) => (a[0] === b[0] && (a[0] <= 0.01 || a[0] >= W - .01)) || (a[1] === b[1] && (a[1] <= 0.01 || a[1] >= H - .01));
  const terrLine = lay && P.show.terr ? (() => { const t = (lay.ter || []).find(z => z.pl === 'attacker') || (lay.ter || [])[0]; if (!t) return '';
    return t.p.map((a, i) => { const b = t.p[(i + 1) % t.p.length]; return onEdge(a, b) ? '' : `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" class="dp-terr"/>`; }).join(''); })() : '';
  const band = (d, cls, label) => `<path d="M0 0H${W}V${H}H0Z M${d} ${d}V${H - d}H${W - d}V${d}Z" fill-rule="evenodd" class="${cls}"/><rect x="${d}" y="${d}" width="${W - 2 * d}" height="${H - 2 * d}" class="${cls}-l"/><text x="${d + .4}" y="${d - .35}" class="dp-ovt">${label}</text>`;
  const ovl = (P.show.resv ? band(8, 'dp-resv', esc(L('Reserven 8″', 'Reserves 8″'))) : '') + (P.show.outf ? band(6, 'dp-outf', esc(L('Outflank 6″', 'Outflank 6″'))) : '') +
    (P.show.centre ? `<circle cx="${W / 2}" cy="${H / 2}" r="6" class="dp-cg"/><circle cx="${W / 2}" cy="${H / 2}" r="3" class="dp-cg in"/><text x="${W / 2}" y="${H / 2 - 6.3}" class="dp-ovt mid">${esc(L('Centre Ground', 'Centre ground'))}</text>` : '') + terrLine;
  const obj = lay && P.show.obj ? lay.obj.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${3 + 20 / MM}" class="dp-ocr"/><circle cx="${x}" cy="${y}" r="${20 / MM}" class="dp-obj"/>`).join('') : '';
  // rings of the selected unit (drawn per model inside one group, so overlaps don't add up)
  const live = u => u.models.filter(m => m.on && onBoard(m));
  const ring = (add, cls, u = sel) => u ? `<g class="${cls}">${live(u).map(m => `<circle cx="${m.x}" cy="${m.y}" r="${maxR(m) + add}"/>`).join('')}</g>` : '';
  const wr = sel ? (sel.wr || []).filter(w => (sel.wsel || []).includes(w[0])) : [];
  const rings = sel ? [...wr.map(w => ring(w[1], 'dp-r wpn')), P.show.threat ? ring(sel.M + 12, 'dp-r threat') : '', P.show.move ? ring(sel.M, 'dp-r move') : '', P.show.aura && P.aura > 0 ? ring(+P.aura, 'dp-r aura') : ''].join('') : '';
  // 8″ around the other side's models: where reserves (deep strike) may not be set up
  const denySide = sel ? (sel.side === 'a' ? 'b' : 'a') : 'b';
  const deny = P.show.deny ? `<g class="dp-r deny">${P.units.filter(u => u.side === denySide).flatMap(u => live(u).map(m => `<circle cx="${m.x}" cy="${m.y}" r="${maxR(m) + 8}"/>`)).join('')}</g>` : '';
  // "whole unit" mode: what any model of the unit sees; "single model": only the selected model
  // permanent auras (set per unit, always shown) and the 1″ engagement range around the enemy models (with nothing selected: both sides)
  const pauras = P.units.filter(u => +u.aura > 0).map(u => `<g class="dp-r paura ${u.side}">${live(u).map(m => `<circle cx="${m.x}" cy="${m.y}" r="${maxR(m) + +u.aura}"/>`).join('')}</g>`).join('');
  const engS = sel ? [sel.side === 'a' ? 'b' : 'a'] : ['a', 'b'];
  const eng = P.show.eng ? engS.map(sd => `<g class="dp-r eng ${sd}">${P.units.filter(u => u.side === sd).flatMap(u => live(u).map(m => `<circle cx="${m.x}" cy="${m.y}" r="${maxR(m) + 1}"/>`)).join('')}</g>`).join('') : '';
  const losFrom = sel && P.show.los ? (S.unitDrag ? live(sel) : [live(sel).find(m => m.id === S.sel.m) || live(sel)[0]].filter(Boolean)) : null;
  // unit names: a single model (vehicle, monster) carries its name along its upper edge and turns with it (at most 45°, never upside down);
  // a unit of several models gets it above the highest base edge
  const names = P.show.names ? P.units.map(u => { const ms = u.models.filter(m => m.on); if (!ms.length) return ''; const nm = esc(u.name.length > 22 ? u.name.slice(0, 21) + '…' : u.name);
    if (ms.length === 1) { const m = ms[0]; const norm = x => { x = ((x % 180) + 180) % 180; return x > 90 ? x - 180 : x; };
      // of the model's two edge directions the one closest to horizontal: the name lies along that edge, on the upper side
      const a1 = norm(m.rot || 0), a2 = norm((m.rot || 0) + 90), a = Math.abs(a1) <= Math.abs(a2) ? a1 : a2;
      const r = a * Math.PI / 180, ux = Math.sin(r), uy = -Math.cos(r); const d = edge(m, ux, uy) + .35, x = m.x + ux * d, y = m.y + uy * d;
      return `<text x="${x}" y="${y}" class="dp-name-t" fill="${SIDE[u.side].ink}"${a ? ` transform="rotate(${a} ${x} ${y})"` : ''}>${nm}</text>`; }
    const x = ms.reduce((a, m) => a + m.x, 0) / ms.length, y = Math.min(...ms.map(m => m.y - edge(m, 0, -1)));
    return `<text x="${x}" y="${y - 0.35}" class="dp-name-t" fill="${SIDE[u.side].ink}">${nm}</text>`; }).join('') : '';
  const offArea = `<g class="dp-off">${['a', 'b'].map(sd => { const y = offY(sd), who = sd === 'a' ? L('Ich', 'Me') : L('Gegner', 'Opponent');
    return `<rect x="0" y="${y}" width="${W / 2 - 1}" height="${OH}" rx=".6" class="${sd}"/><rect x="${W / 2 + 1}" y="${y}" width="${W / 2 - 1}" height="${OH}" rx=".6" class="${sd}"/>
    <text x="0.8" y="${y + 1.4}" class="dp-off-t">${esc(who + ' · ' + L('Reserven / Deep Strike', 'Reserves / deep strike'))}</text><text x="${W / 2 + 1.8}" y="${y + 1.4}" class="dp-off-t">${esc(who + ' · ' + L('In Transportern', 'Embarked in transports'))}</text>`; }).join('')}</g>`;
  const models = P.units.map(u => { const co = coherency(u);
    return `<g data-u="${u.uid}" class="dp-unit${S.sel?.u === u.uid ? ' sel' : ''}">${u.models.filter(m => m.on).map(m => `<g data-m="${m.id}"${S.multi.includes(m.id) ? ' class="msel"' : ''} transform="translate(${m.x} ${m.y}) rotate(${m.rot || 0})">${shapeSvg(m, `fill="${SIDE[u.side].col}" class="dp-base${S.sel?.m === m.id ? ' cur' : ''}${co.bad.has(m.id) ? ' incoh' : ''}"`)}</g>`).join('')}</g>`; }).join('');
  // rotation handle on the selected model: drag the knob to turn the model (or, in "whole unit" mode, the whole formation)
  const hm = sel && S.mode === 'move' && !S.place ? sel.models.find(m => m.id === S.sel.m && m.on) : null; let roth = '';
  if (hm) { const R = maxR(hm) + 1.3; roth = `<g class="dp-roth" data-roth transform="translate(${hm.x} ${hm.y}) rotate(${hm.rot || 0})"><line x1="0" y1="0" x2="0" y2="${-R}"/><circle cx="0" cy="${-R}" r=".75" class="dp-roth-k"/><text x="0" y="${-R + .32}" class="dp-roth-t">⟳</text></g>`; }
  const ruler = rulerSvg;
  const mk = marksHere(); const all = P.marks || [];
  const pens = mk.filter(k => k.t === 'l' || k.t === 'a').map(k => { const xy = `x1="${k.p[0][0]}" y1="${k.p[0][1]}" x2="${k.p[1][0]}" y2="${k.p[1][1]}"`;
    return `<g data-mk="${all.indexOf(k)}"><line ${xy} class="dp-penhit"/><line ${xy} class="dp-pen" stroke="${esc(k.c)}"${k.t === 'a' ? ` marker-end="url(#dpa${Math.max(0, PEN.indexOf(k.c))})"` : ''}/></g>`; }).join('');
  // charge circles: 3 / 6 / 9 / 12″ around a point or a model (measured from its base / hull edge, follows the model)
  const chg = mk.filter(k => k.t === 'c').map(k => { const o = ptOf(k.a); if (!o) return ''; const ol = outlineOf(o); const top = o.u ? edge(o, 0, -1) : 0;
    const shape = R => { const r = R + ol.r; return ol.p.length === 1 ? `<circle cx="${ol.p[0][0]}" cy="${ol.p[0][1]}" r="${r}"/>` : `<polygon points="${ol.p.map(x => x.join(',')).join(' ')}" stroke-width="${2 * r}"/>`; };
    // dashed, darker edge of each ring: for an outline the boundary of outline + R (support point per direction)
    const line = R => { const r = R + ol.r; if (ol.p.length === 1) return `<circle cx="${ol.p[0][0]}" cy="${ol.p[0][1]}" r="${r}"/>`;
      const pts = []; for (let i = 0; i < 96; i++) { const a = i * Math.PI / 48, dx = Math.cos(a), dy = Math.sin(a); let best = ol.p[0], bv = -Infinity; for (const q of ol.p) { const v = q[0] * dx + q[1] * dy; if (v > bv) { bv = v; best = q; } } pts.push(`${best[0] + dx * r},${best[1] + dy * r}`); }
      return `<polygon points="${pts.join(' ')}"/>`; };
    return `<g data-mk="${all.indexOf(k)}" class="dp-chg">${CHG.map(([R, c]) => `<g class="dp-chr" fill="${c}" stroke="${c}">${shape(R)}</g>`).join('')}${CHG.map(([R, c]) => `<g class="dp-chl" stroke="${c}">${line(R)}</g>`).join('')}${CHG.map(([R, c]) => `<text x="${o.x}" y="${o.y - top - R + .75}" class="dp-cht" fill="${c}">${R}″</text>`).join('')}${o.u ? '' : `<circle cx="${o.x}" cy="${o.y}" r=".3" class="dp-chp"/>`}</g>`; }).join('');
  let rul = mk.filter(k => k.t === 'm').map(k => ruler(k.a, k.b, all.indexOf(k))).join('');
  if (S.ruler.length === 1) { const a = ptOf(S.ruler[0]); if (a) rul += `<circle cx="${a.x}" cy="${a.y}" r=".35" class="dp-rp"/>`; }
  const arrows = PEN.map((c, i) => `<marker id="dpa${i}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="${c}"/></marker>`).join('');
  const grid = [...Array(W + 1).keys()].filter(i => i % 6 === 0).map(i => `<line x1="${i}" y1="0" x2="${i}" y2="${H}" class="dp-grid"/>`).join('') + [...Array(H + 1).keys()].filter(i => i % 6 === 0 || i === 22).map(i => `<line x1="0" y1="${i}" x2="${W}" y2="${i}" class="dp-grid${i === 22 ? ' mid' : ''}"/>`).join('');
  const place = S.place ? `<rect x="0" y="0" width="${W}" height="${HT}" class="dp-placehint"/>` : '';
  return `<svg class="dp-svg" viewBox="${S.vb.join(' ')}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(L('Spielfeld 60 × 44 Zoll mit Reservebereich', 'Board 60 × 44 inches with reserve area'))}">
    <defs>${arrows}<clipPath id="dpclip"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>
    <rect x="0" y="0" width="${W}" height="${H}" class="dp-board"/>${grid}${zones}${ter}${ovl}${eyes}${obj}<g clip-path="url(#dpclip)">${chg}${losFrom ? losSvg(losFrom) : ''}${pauras}${deny}${eng}${rings}</g>${offArea}${models}${names}${pens}${roth}${rul}<g class="dp-mpv"></g><rect class="dp-box" x="0" y="0" width="0" height="0" visibility="hidden"/><line class="dp-pen dp-pv" x1="0" y1="0" x2="0" y2="0" visibility="hidden"/>${place}
    <rect x="0" y="0" width="${W}" height="${H}" class="dp-edge"/></svg>`;
}

// ---------- page
function draw() {
  const lay = layout(); const mu = matchup(); const sel = P.units.find(u => u.uid === S.sel?.u);
  const tray = side => { const us = P.units.filter(u => u.side === side);
    return `<div class="dp-army"><div class="dp-army-h"><b style="color:${SIDE[side].ink}">${esc(SIDE[side].name())}</b><span><button type="button" class="btn ghost sm" data-imp="${side}">${esc(L('Liste laden', 'Load list'))}</button><button type="button" class="btn ghost sm" data-addu="${side}">+ ${esc(L('Einheit', 'Unit'))}</button>${us.some(u => !u.models.some(m => m.on)) ? `<button type="button" class="btn ghost sm" data-depall="${side}">${esc(L('Alle aufstellen', 'Deploy all'))}</button>` : ''}</span></div>
      ${us.length ? `<ul class="dp-ul">${us.map(u => { const on = u.models.filter(m => m.on).length;
        const co = on ? coherency(u) : { ok: true };
        return `<li class="${S.sel?.u === u.uid ? 'sel' : ''}${S.place === u.uid ? ' placing' : ''}"><button type="button" class="dp-un" data-pick="${u.uid}"><b>${esc(u.name)}</b><small>${u.models.length} ${esc(L('Modelle', 'models'))} · M ${u.M}″${on ? '' : ' · ' + esc(L('nicht aufgestellt', 'not deployed'))}</small>${needsHull(u) ? `<small class="dp-bad">⚠ ${esc(L('Frame: Hull-Maße fehlen – ⬚ tippen', 'Frame: hull size missing – tap ⬚'))}</small>` : ''}${co.ok ? '' : `<small class="dp-bad">⚠ ${esc(co.far ? L('nicht in Kohärenz (über 9″ auseinander)', 'out of coherency (over 9″ apart)') : L('nicht in Kohärenz (2″)', 'out of coherency (2″)'))}</small>`}</button>
          <span class="dp-ua">${on ? `<button type="button" class="icon xs" data-off="${u.uid}" title="${esc(L('Zurück in die Ablage', 'Back to reserves'))}" aria-label="${esc(L('Zurück in die Ablage', 'Back to reserves'))}">↩</button>` : `<button type="button" class="btn ghost sm" data-place="${u.uid}">${esc(L('Aufstellen', 'Deploy'))}</button>`}${u.models.length > 1 ? `<button type="button" class="icon xs" data-split="${u.uid}" title="${esc(L('Einheit teilen', 'Split unit'))}" aria-label="${esc(L('Einheit teilen', 'Split unit'))}">✂</button>` : ''}${u.split && P.units.some(x => x !== u && x.split === u.split && x.side === u.side) ? `<button type="button" class="icon xs" data-merge="${u.uid}" title="${esc(L('Wieder zusammenführen', 'Merge again'))}" aria-label="${esc(L('Wieder zusammenführen', 'Merge again'))}">⧉</button>` : ''}<button type="button" class="icon xs${needsHull(u) ? ' warn' : ''}" data-base="${u.uid}" title="${esc(L('Base / Hull ändern', 'Change base / hull'))}" aria-label="${esc(L('Base / Hull ändern', 'Change base / hull'))}">⬚</button><button type="button" class="icon xs" data-del="${u.uid}" aria-label="${esc(L('Entfernen', 'Remove'))}">✕</button></span></li>`; }).join('')}</ul>` : `<p class="mute small">${esc(L('Noch keine Einheiten.', 'No units yet.'))}</p>`}</div>`; };
  el0.innerHTML = head() + `<div class="dp">
    <div class="dp-bar">
      <input class="dp-name" data-name value="${esc(P.name)}" maxlength="80" aria-label="${esc(L('Name', 'Name'))}">
      <label>${esc(L('Ich', 'Me'))}<select data-me>${DISP.map(d => `<option${d === P.me ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
      <label>${esc(L('Gegner', 'Opponent'))}<select data-opp>${DISP.map(d => `<option${d === P.opp ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
      <div class="seg dp-lay" role="group" aria-label="Layout">${[1, 2, 3].map(v => `<button type="button" data-v="${v}" aria-pressed="${P.v === v}">${'ABC'[v - 1]}</button>`).join('')}</div>
      <button type="button" class="btn ghost sm" data-ecmap title="${esc(L('Das Layout aus dem Event Companion 1.4 als Bild', 'The layout from the Event Companion 1.4 as a picture'))}">${esc(L('Original (EC 1.4)', 'Original (EC 1.4)'))}</button>
      <button type="button" class="btn ghost sm" data-flip title="${esc(L('Aufstellungszonen tauschen', 'Swap deployment zones'))}">⇅ ${esc(L('Zone tauschen', 'Swap zones'))}</button>
    </div>
    ${changedNow() ? `<p class="dp-warn small">⚠ ${esc(L('Dieses Layout wurde im Event Companion 1.4 (9. Dezember 2026) geändert. Der Planer zeigt noch die vorige Version, bis die Layout-Daten nachgezogen sind – Gelände bitte mit dem PDF vergleichen.', 'This layout was changed in the Event Companion 1.4 (9 December 2026). The planner still shows the previous version until the layout data catches up – please compare the terrain with the PDF.'))} <button type="button" class="linkbtn" data-ecmap>${esc(L('Original-Layout ansehen', 'View the original layout'))}</button></p>` : ''}
    <p class="mute small dp-info">${lay ? `${esc(lay.dpn)} · ${esc(L('Layout', 'Layout'))} ${'ABC'[P.v - 1]}${mu ? ` · ${esc(mu.mission.replace(/-/g, ' '))}` : ''}` : esc(L('Für dieses Matchup gibt es kein Layout.', 'No layout for this matchup.'))}</p>
    <div class="dp-grid2"><div class="dp-main">
      <div class="dp-tools" role="toolbar">
        <div class="seg">${[['move', L('Bewegen', 'Move')], ['ruler', L('Messen', 'Measure')], ['pen', L('Zeichnen', 'Draw')], ['charge', L('Charge-Kreis', 'Charge circle')]].map(([k, l]) => `<button type="button" data-mode="${k}" aria-pressed="${S.mode === k}">${esc(l)}</button>`).join('')}</div>
        ${S.mode === 'move' ? `<div class="seg dp-drag" role="group" aria-label="${esc(L('Ziehen', 'Drag'))}"><button type="button" data-drag="model" aria-pressed="${!S.unitDrag}">${esc(L('Einzelnes Modell', 'Single model'))}</button><button type="button" data-drag="unit" aria-pressed="${S.unitDrag}">${esc(L('Ganze Einheit', 'Whole unit'))}</button></div>` : ''}
        ${S.mode === 'pen' ? `<div class="seg" role="group" aria-label="${esc(L('Stift', 'Pen'))}"><button type="button" data-penk="l" aria-pressed="${S.pen.k === 'l'}">${esc(L('Linie', 'Line'))}</button><button type="button" data-penk="a" aria-pressed="${S.pen.k === 'a'}">${esc(L('Pfeil', 'Arrow'))}</button></div>
          <span class="dp-pens" role="group" aria-label="${esc(L('Farbe', 'Colour'))}">${PEN.map(c => `<button type="button" class="dp-sw" data-penc="${c}" style="background:${c}" aria-pressed="${S.pen.c === c}" aria-label="${c}"></button>`).join('')}</span>` : ''}
        <button type="button" class="btn ghost sm dp-undo" data-undo${UNDO.length ? '' : ' disabled'} title="${esc(L('Letzten Schritt rückgängig (Strg+Z)', 'Undo the last step (Ctrl+Z)'))}">↶ ${esc(L('Rückgängig', 'Undo'))}</button>
        ${S.mode !== 'move' && marksHere().length ? `<span class="dp-mka"><button type="button" class="btn ghost sm" data-mkclr>${esc(L('Alle entfernen', 'Remove all'))} (${marksHere().length})</button></span>` : ''}
        <span class="dp-zoom"><button type="button" class="icon" data-zoom="0.8" aria-label="Zoom +">+</button><button type="button" class="icon" data-zoom="1.25" aria-label="Zoom −">−</button><button type="button" class="btn ghost sm" data-fit>${esc(L('Ganzes Feld', 'Fit'))}</button></span>
        ${sel ? `<span class="dp-rot"><button type="button" class="icon" data-rot="-15" aria-label="${esc(L('Drehen', 'Rotate'))} −15°">⟲</button><button type="button" class="icon" data-rot="15" aria-label="${esc(L('Drehen', 'Rotate'))} +15°">⟳</button></span>` : ''}
      </div>
      <div class="dp-stage" data-stage>${board()}</div>
      ${stepsHtml()}
      <p class="mute small dp-hint">${esc(S.place ? L('Tippe aufs Feld, wo die Einheit stehen soll.', 'Tap the board where the unit should go.') : S.mode === 'ruler' ? L('Ziehen = live messen (z. B. wie weit 12″ sind), loslassen = Messung bleibt stehen. Oder zwei Modelle (oder Punkte) antippen – gemessen wird von Base-Kante zu Base-Kante. Die Messung bleibt stehen und wandert mit den Modellen mit; Zahl antippen = entfernen.', 'Drag to measure live (e.g. how far 12″ is), release and the measurement stays. Or tap two models (or points) – measured base edge to base edge. The measurement stays and follows the models; tap the number to remove it.') : S.mode === 'charge' ? L('Auf einen Punkt oder ein Modell tippen = Charge-Kreis mit 3″ / 6″ / 9″ / 12″ (bei Modellen ab der Base-Kante, wandert mit). Einen Kreis antippen = entfernen.', 'Tap a point or a model to place a charge circle with 3″ / 6″ / 9″ / 12″ (from the base edge for models, follows them). Tap a circle to remove it.') : S.mode === 'pen' ? L('Ziehen = Linie oder Pfeil zeichnen. Eine Linie antippen = entfernen. Gezeichnetes gehört zur gewählten Runde.', 'Drag to draw a line or arrow. Tap a stroke to remove it. Drawings belong to the selected round.') : L('Oben wählen, ob ein einzelnes Modell oder die ganze Einheit gezogen wird (mit gedrückter Umschalttaste umgekehrt). Drehen: den Griff ⟳ am ausgewählten Modell ziehen, die Knöpfe ⟲ ⟳ oder Q / E. Leere Fläche ziehen = Rahmen aufziehen und mehrere Modelle auswählen (Strg+Klick = einzeln dazu), dann gemeinsam ziehen oder drehen. Karte verschieben: Mausrad gedrückt halten (am Handy mit einem Finger), Mausrad oder zwei Finger = Zoom.', 'Choose above whether a single model or the whole unit is dragged (hold Shift for the other). Rotate: drag the ⟳ handle on the selected model, the ⟲ ⟳ buttons or Q / E. Drag on empty space to draw a box and select several models (Ctrl+click adds one), then drag or rotate them together. Move the map: hold the mouse wheel (one finger on a phone); mouse wheel or two fingers zoom.'))}</p>
    </div>
    <aside class="dp-side">
      <section class="dp-card"><h3>${esc(L('Anzeigen', 'Show'))}</h3>
        ${[['ter', L('Gelände', 'Terrain')], ['obj', L('Missionsziele (3″)', 'Objectives (3″)')], ['names', L('Namen am Feld', 'Names on the board')], ['terr', L('Territory-Linie', 'Territory line')], ['centre', L('Centre Ground (3″ / 6″)', 'Centre ground (3″ / 6″)')], ['outf', L('Outflank (6″ vom Rand)', 'Outflank (6″ from the edges)')], ['eng', L('Engagement Range (1″ um den Gegner)', 'Engagement range (1″ around the enemy)')], ['resv', L('Reserven (8″ vom Rand)', 'Reserves (8″ from the edges)')], ['deny', L('Sperrzone 8″ um den Gegner', '8″ exclusion zone around the enemy')], ['move', L('Bewegung (M)', 'Movement (M)')], ['threat', L('Bedrohung (M + 12″ Angriff)', 'Threat (M + 12″ charge)')], ['aura', L('Aura', 'Aura')], ['los', L('Sichtlinie (vereinfacht)', 'Line of sight (simplified)')]].map(([k, l]) => `<label class="lb-chk dp-chk"><input type="checkbox" data-show="${k}"${P.show[k] ? ' checked' : ''}><span>${esc(l)}</span></label>${k === 'aura' ? `<span class="dp-aurab"><input type="number" class="dp-aura" data-aura min="1" max="24" value="${P.aura}" aria-label="${esc(L('Aura in Zoll', 'Aura in inches'))}">″</span>` : ''}`).join('')}
        <p class="mute small">${esc(L('Ringe und Sichtlinie gelten für die ausgewählte Einheit. Sichtlinie: Footprints und dichte Wände blockieren – steht ein Modell auf einem Footprint oder berührt ihn, blockieren dieser und seine Wände für dieses Modell nicht. Bei „Ganze Einheit“ zählt, was irgendein Modell der Einheit sieht, bei „Einzelnes Modell“ nur das ausgewählte; Footprints mit offenem Auge (👁) zählen als einer, durchgestrichenes Auge = getrennt. Ohne Höhen.', 'Rings and line of sight are for the selected unit. Line of sight: footprints and dense walls block – a model on or touching a footprint sees past it and its walls. “Whole unit” shows what any model of the unit sees, “single model” only the selected one; footprints with an open eye (👁) count as one, a crossed eye means separate. No heights.'))}</p></section>
      ${sel ? `<section class="dp-card dp-selc"><h3>${esc(sel.name)}</h3>
        ${(sel.wr || []).length ? `<span class="lbl">${esc(L('Waffenreichweiten', 'Weapon ranges'))}</span>${sel.wr.map(w => `<label class="lb-chk dp-chk"><input type="checkbox" data-wr="${esc(w[0])}"${(sel.wsel || []).includes(w[0]) ? ' checked' : ''}><span>${esc(w[0])} <b>${w[1]}″</b></span></label>`).join('')}` : `<p class="mute small">${esc(L('Keine Fernkampfwaffen.', 'No ranged weapons.'))}</p>`}
        <label class="dp-uaura">${esc(L('Dauerhafte Aura', 'Permanent aura'))} <input type="number" data-uaura min="0" max="36" step="0.5" value="${+sel.aura || ''}" placeholder="–" aria-label="${esc(L('Dauerhafte Aura in Zoll', 'Permanent aura in inches'))}">″ <small class="mute">${esc(L('immer sichtbar, 0 = aus', 'always shown, 0 = off'))}</small></label>
        <div class="dp-offb"><button type="button" class="btn ghost sm" data-res="0">${esc(L('In Reserve', 'To reserves'))}</button><button type="button" class="btn ghost sm" data-res="1">${esc(L('In Transporter', 'Embark'))}</button></div></section>` : ''}
      <section class="dp-card">${tray('a')}${tray('b')}</section>
      <section class="dp-card"><h3>${esc(L('Speichern', 'Save'))}</h3><div class="dp-save"><button type="button" class="btn primary sm" data-save>${esc(PLAN ? L('Speichern', 'Save') : L('Am Konto speichern', 'Save to account'))}</button>${PLAN ? `<button type="button" class="btn ghost sm" data-saveas>${esc(L('Als neue speichern', 'Save as new'))}</button>` : ''}<button type="button" class="btn ghost sm" data-jpg>${esc(L('Als JPEG', 'As JPEG'))}</button><button type="button" class="btn ghost sm" data-new>${esc(L('Neu', 'New'))}</button></div>
        ${PLAN ? `<p class="mute small">${esc(L('Geöffnet', 'Open'))}: „${esc(PLAN.name)}“</p><label class="lb-chk dp-chk"><input type="checkbox" data-share${PLAN.shared ? ' checked' : ''}><span>${esc(L('Im Team teilen (andere sehen und laden sie, ändern können nur du)', 'Share with the team (others can see and load it, only you can change it)'))}</span></label>` : ''}${plansHtml()}</section>
      <p class="mute small">${esc(L('Layouts, Basegrößen und Profile:', 'Layouts, base sizes and profiles:'))} <a href="https://github.com/wn-mitch/40kdc-data" target="_blank" rel="noopener">40kdc-data</a> (CC BY 4.0). Warhammer 40,000 © Games Workshop.</p>
    </aside></div></div>`;
  bind(); stickTop();
  if (S.place) { const st = el0.querySelector('[data-stage]'); const r = st.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) st.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}

// wide screens: the board column stays in place below the sticky page header, only the side panel scrolls with the page
function stickTop() { const t = Math.max(0, ...[...document.querySelectorAll('.top, .sub')].filter(x => getComputedStyle(x).position === 'sticky').map(x => x.getBoundingClientRect().height + (parseFloat(getComputedStyle(x).top) || 0)));
  el0.style.setProperty('--dp-top', Math.round(t + 8) + 'px'); }

// ---------- right click on a model: copy the model (into its unit) or the whole unit
function ctxMenu(e, u, m) {
  closeCtx(); const box = document.createElement('div'); box.className = 'dp-ctx'; box.setAttribute('role', 'menu');
  const it = (k, t) => `<button type="button" role="menuitem" data-cx="${k}">${esc(t)}</button>`; const hr = '<hr>';
  box.innerHTML = it('m', L('Modell kopieren', 'Copy model')) + it('u', L('Einheit kopieren', 'Copy unit')) + (u.models.length > 1 ? it('d', L('Modell entfernen', 'Remove model')) : '') + hr +
    it('r90', L('Um 90° drehen', 'Rotate 90°')) + it('r180', L('Um 180° drehen', 'Rotate 180°')) + hr +
    it('ruler', L('Von hier messen', 'Measure from here')) + it('chg', L('Charge-Kreis (3/6/9/12″)', 'Charge circle (3/6/9/12″)')) + it('los', L('Sichtlinie von diesem Modell', 'Line of sight from this model')) + it('rings', L('Bewegung + Bedrohung zeigen', 'Show movement + threat')) + it('aura', +u.aura ? L(`Dauerhafte Aura (${u.aura}″) ändern`, `Change permanent aura (${u.aura}″)`) : L('Dauerhafte Aura …', 'Permanent aura …')) + hr +
    it('res0', L('In Reserve', 'To reserves')) + it('res1', L('In Transporter', 'Embark')) + it('off', L('Zurück in die Ablage', 'Back to the tray')) + hr +
    it('base', L('Base / Hull ändern', 'Change base / hull')) + (u.models.length > 1 ? it('split', L('Einheit teilen', 'Split unit')) : '');
  box.style.left = Math.min(e.clientX, innerWidth - 230) + 'px'; box.style.top = Math.max(8, Math.min(e.clientY, innerHeight - 470)) + 'px'; document.body.appendChild(box);
  box.addEventListener('click', async ev => { const b = ev.target.closest('[data-cx]'); if (!b) return; closeCtx(); const k = b.dataset.cx;
    if (k === 'm') { const c = { ...m, id: uid() }; const d = 2 * maxR(m) + .4; c.x = Math.min(W, m.x + d); u.models.push(c); S.sel = { u: u.uid, m: c.id }; }
    if (k === 'u') { const off = Math.max(...u.models.map(x => maxR(x))) * 2 + 1.5; const nu = { ...u, uid: uid(), wsel: [...(u.wsel || [])], models: u.models.map(x => ({ ...x, id: uid(), y: Math.min(HT, x.y + (x.on ? off : 0)) })) }; delete nu.split; delete nu.base;
      P.units.splice(P.units.indexOf(u) + 1, 0, nu); S.sel = { u: nu.uid, m: nu.models[0].id }; }
    if (k === 'd') { u.models = u.models.filter(x => x.id !== m.id); S.sel = { u: u.uid, m: (u.models.find(x => x.on) || u.models[0]).id }; }
    if (k === 'r90' || k === 'r180') return rotateSel(k === 'r90' ? 90 : 180);
    if (k === 'ruler') { S.mode = 'ruler'; S.ruler = [{ m: m.id }]; return draw(); }
    if (k === 'chg') { if (!P.marks) P.marks = []; P.marks.push({ t: 'c', a: { m: m.id }, r: P.step }); keep(); return draw(); }
    if (k === 'los') { P.show.los = true; S.unitDrag = false; keep(); return draw(); }
    if (k === 'rings') { P.show.move = true; P.show.threat = true; keep(); return draw(); }
    if (k === 'res0' || k === 'res1') { placeOff(u.uid, k === 'res1' ? 1 : 0); keep(); return draw(); }
    if (k === 'off') { u.models.forEach(x => { x.on = false; }); S.sel = null; keep(); return draw(); }
    if (k === 'base') return editBases(u);
    if (k === 'aura') { const v = await modal(L('Dauerhafte Aura', 'Permanent aura'), `<label>${esc(L('Reichweite in Zoll (0 = aus)', 'Range in inches (0 = off)'))}<input type="number" name="r" min="0" max="36" step="0.5" value="${+u.aura || 6}"></label><p class="mute small">${esc(L('Wird um jedes Modell der Einheit gezeichnet, gemessen ab der Base – auch wenn die Einheit nicht ausgewählt ist.', 'Drawn around every model of the unit, measured from the base – also when the unit is not selected.'))}</p>`, { submit: 'OK' });
      if (!v) return; const r = Math.max(0, Math.min(36, +v.r || 0)); if (r) u.aura = r; else delete u.aura; keep(); return draw(); }
    if (k === 'split') return splitUnit(u);
    keep(); draw(); toast(k === 'm' ? L('Modell kopiert.', 'Model copied.') : k === 'u' ? L('Einheit kopiert.', 'Unit copied.') : L('Modell entfernt.', 'Model removed.')); });
  setTimeout(() => { document.addEventListener('pointerdown', ctxAway, true); addEventListener('scroll', closeCtx, { once: true, capture: true }); document.addEventListener('keydown', ctxEsc); }, 0);
}
function ctxAway(e) { if (!e.target.closest('.dp-ctx')) closeCtx(); }
function ctxEsc(e) { if (e.key === 'Escape') closeCtx(); }
function closeCtx() { document.querySelectorAll('.dp-ctx').forEach(x => x.remove()); document.removeEventListener('pointerdown', ctxAway, true); document.removeEventListener('keydown', ctxEsc); }

// ---------- pointer handling on the board
const svgPt = (svg, e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const q = p.matrixTransform(svg.getScreenCTM().inverse()); return { x: q.x, y: q.y }; };
function bindBoard() {
  const stage = el0.querySelector('[data-stage]'); const svg = stage.querySelector('svg'); let drag = null;
  // two fingers: pinch to zoom (cancels a model drag that the first finger started)
  const touches = new Map(); let pinch = null;
  const pinchStart = () => { const [a, b] = [...touches.values()]; if (drag && drag.el && drag.kind !== 'pan') drag.el.setAttribute('transform', drag.kind === 'unit' ? '' : `translate(${drag.m.x} ${drag.m.y}) rotate(${drag.m.rot || 0})`);
    drag = null; pinch = { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, vb: S.vb.slice(), mid: svgPt(svg, { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }) }; };
  svg.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (touches.size === 2) { pinchStart(); return; } } }, true);
  svg.addEventListener('pointermove', e => { if (!touches.has(e.pointerId)) return; touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size >= 2) { const [a, b] = [...touches.values()]; const k = pinch.d / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
      const [x, y, w, h] = pinch.vb; const nw = Math.min(W * 2, Math.max(6, w * k)), nh = nw * h / w; const c = pinch.mid;
      S.vb = [c.x - (c.x - x) * nw / w, c.y - (c.y - y) * nh / h, nw, nh]; svg.setAttribute('viewBox', S.vb.join(' ')); e.stopImmediatePropagation(); } }, true);
  const tEnd = e => { touches.delete(e.pointerId); if (pinch && touches.size < 2) { pinch = null; drag = null; e.stopImmediatePropagation(); } };
  svg.addEventListener('pointerup', tEnd, true); svg.addEventListener('pointercancel', tEnd, true);
  svg.addEventListener('pointerdown', e => {
    if (pinch || e.button === 2) return; // right button: context menu
    // middle button (mouse wheel held): move the map, wherever the pointer is
    if (e.button === 1) { e.preventDefault(); drag = { kind: 'pan', start: { x: e.clientX, y: e.clientY }, vb: S.vb.slice(), moved: false, mid: true }; svg.setPointerCapture(e.pointerId); return; }
    const pt = svgPt(svg, e); const g = e.target.closest('[data-m]'); const ug = e.target.closest('[data-u]');
    if (S.place) { placeUnit(S.place, pt); S.place = null; keep(); return draw(); }
    if (e.target.closest('[data-roth]')) { const u = P.units.find(x => x.uid === S.sel?.u); const m = u && u.models.find(x => x.id === S.sel.m);
      if (u && m) { const list = (S.multi.includes(m.id) && multiModels()) || (S.unitDrag ? u.models.filter(x => x.on && onBoard(x) === onBoard(m)) : [m]); const c = list.length > 1 ? { x: list.reduce((a, x) => a + x.x, 0) / list.length, y: list.reduce((a, x) => a + x.y, 0) / list.length } : { x: m.x, y: m.y };
        drag = { kind: 'rot', u, m, list, c, a0: Math.atan2(pt.y - c.y, pt.x - c.x), orig: list.map(x => [x.x, x.y, x.rot || 0]), moved: false }; svg.setPointerCapture(e.pointerId); e.preventDefault(); return; } }
    const mkHit = e.target.closest('[data-mk]');
    if (S.mode === 'ruler') { if (mkHit && e.target.closest('.dp-rlg')) { P.marks.splice(+mkHit.dataset.mk, 1); keep(); return redrawBoard(); } // tap a distance label to remove it
      const mid = g ? g.dataset.m : null; const hit = mid ? { m: mid } : { x: pt.x, y: pt.y };
      // press and drag: a live measurement from here (the distance follows the pointer); a tap without dragging: tap-tap as before
      drag = { kind: 'meas', a: S.ruler.length ? null : hit, hit, start: pt, moved: false, pv: svg.querySelector('.dp-mpv'), cx: e.clientX, cy: e.clientY }; svg.setPointerCapture(e.pointerId); e.preventDefault(); return; }
    if (S.mode === 'charge') { e.preventDefault(); // tapping the centre point of a circle (within 1″) removes it, anywhere else inside sets a further one
      const mh = g ? -1 : (P.marks || []).findIndex(k => k.t === 'c' && (k.r || 0) === P.step && !k.a.m && Math.hypot(k.a.x - pt.x, k.a.y - pt.y) < 1);
      if (mh >= 0) { P.marks.splice(mh, 1); keep(); return redrawBoard(); }
      if (g) { const old = (P.marks || []).findIndex(k => k.t === 'c' && (k.r || 0) === P.step && k.a.m === g.dataset.m); if (old >= 0) { P.marks.splice(old, 1); keep(); return redrawBoard(); } }
      if (!P.marks) P.marks = []; const r2 = x => Math.round(x * 100) / 100; P.marks.push({ t: 'c', a: g ? { m: g.dataset.m } : { x: r2(pt.x), y: r2(pt.y) }, r: P.step }); keep(); return redrawBoard(); }
    if (S.mode === 'pen') { drag = { kind: 'pen', start: pt, end: pt, hit: mkHit ? +mkHit.dataset.mk : null, pv: svg.querySelector('.dp-pv') };
      const v = drag.pv; v.setAttribute('x1', pt.x); v.setAttribute('y1', pt.y); v.setAttribute('x2', pt.x); v.setAttribute('y2', pt.y); v.setAttribute('stroke', S.pen.c);
      if (S.pen.k === 'a') v.setAttribute('marker-end', `url(#dpa${PEN.indexOf(S.pen.c)})`); else v.removeAttribute('marker-end');
      svg.setPointerCapture(e.pointerId); e.preventDefault(); return; }
    if (g && ug && (e.ctrlKey || e.metaKey)) { const id = g.dataset.m; S.multi = S.multi.includes(id) ? S.multi.filter(x => x !== id) : [...S.multi, id]; if (S.multi.length) { const u = P.units.find(x => x.uid === ug.dataset.u); S.sel = { u: u.uid, m: id }; } return redrawBoard(); }
    if (g && ug && S.multi.length > 1 && S.multi.includes(g.dataset.m)) { const list = multiModels(); S.sel = { u: ug.dataset.u, m: g.dataset.m };
      drag = { kind: 'multi', list, els: list.map(m => svg.querySelector(`[data-m="${m.id}"]`)), start: pt, moved: false }; svg.setPointerCapture(e.pointerId); return; }
    if (g && ug) { S.multi = []; const u = P.units.find(x => x.uid === ug.dataset.u); S.sel = { u: u.uid, m: g.dataset.m };
      const whole = (e.shiftKey || e.altKey) ? !S.unitDrag : S.unitDrag;
      drag = { kind: whole ? 'unit' : 'model', u, m: u.models.find(m => m.id === g.dataset.m), start: pt, el: whole ? ug : g, moved: false };
      svg.querySelectorAll('.dp-unit.sel').forEach(x => x.classList.remove('sel')); ug.classList.add('sel');
      svg.setPointerCapture(e.pointerId); return; }
    if (e.pointerType === 'mouse') { drag = { kind: 'box', start: pt, end: pt, moved: false, el: svg.querySelector('.dp-box'), add: e.ctrlKey || e.metaKey || e.shiftKey }; svg.setPointerCapture(e.pointerId); return; }
    drag = { kind: 'pan', start: { x: e.clientX, y: e.clientY }, vb: S.vb.slice(), moved: false }; svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', e => {
    if (!drag) return;
    if (drag.kind === 'pan') { const r = svg.getBoundingClientRect(); const k = Math.max(drag.vb[2] / r.width, drag.vb[3] / r.height);
      S.vb = [drag.vb[0] - (e.clientX - drag.start.x) * k, drag.vb[1] - (e.clientY - drag.start.y) * k, drag.vb[2], drag.vb[3]]; svg.setAttribute('viewBox', S.vb.join(' ')); drag.moved = true; return; }
    if (drag.kind === 'box') { const pt = svgPt(svg, e); drag.end = pt; if (Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) > .3) drag.moved = true;
      const r = drag.el; r.setAttribute('x', Math.min(pt.x, drag.start.x)); r.setAttribute('y', Math.min(pt.y, drag.start.y)); r.setAttribute('width', Math.abs(pt.x - drag.start.x)); r.setAttribute('height', Math.abs(pt.y - drag.start.y)); r.setAttribute('visibility', drag.moved ? 'visible' : 'hidden'); return; }
    if (drag.kind === 'multi') { const pt = svgPt(svg, e); const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y; drag.moved = true; drag.d = [dx, dy];
      drag.list.forEach((m, i) => { if (drag.els[i]) drag.els[i].setAttribute('transform', `translate(${m.x + dx} ${m.y + dy}) rotate(${m.rot || 0})`); });
      const pv = svg.querySelector('.dp-mpv'); if (pv) pv.innerHTML = moveSvg(drag.list.find(m => m.id === S.sel?.m) || drag.list[0], dx, dy); return; }
    if (drag.kind === 'meas') { const pt = svgPt(svg, e); drag.cx = e.clientX; drag.cy = e.clientY; if (!drag.a) return;
      if (!drag.moved && Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) > .3) drag.moved = true;
      if (drag.moved) { drag.end = pt; drag.pv.innerHTML = rulerSvg(drag.a, { x: pt.x, y: pt.y }); } return; }
    if (drag.kind === 'pen') { const pt = svgPt(svg, e); drag.end = pt; const v = drag.pv; v.setAttribute('x2', pt.x); v.setAttribute('y2', pt.y);
      if (Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) > .3) v.setAttribute('visibility', 'visible'); return; }
    if (drag.kind === 'rot') { const pt = svgPt(svg, e); const c = drag.c; let d = (Math.atan2(pt.y - c.y, pt.x - c.x) - drag.a0) * 180 / Math.PI; const st = e.shiftKey ? 1 : 5; d = Math.round(d / st) * st;
      turn(drag.list, drag.orig, c, d); drag.moved = true;
      for (const m of drag.list) { const g = svg.querySelector(`[data-m="${m.id}"]`); if (g) g.setAttribute('transform', `translate(${m.x} ${m.y}) rotate(${m.rot})`); }
      const h = svg.querySelector('[data-roth]'); if (h) h.setAttribute('transform', `translate(${drag.m.x} ${drag.m.y}) rotate(${drag.m.rot})`); return; }
    const pt = svgPt(svg, e); const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y; drag.moved = true; drag.d = [dx, dy];
    if (drag.kind === 'unit') drag.el.setAttribute('transform', `translate(${dx} ${dy})`);
    else drag.el.setAttribute('transform', `translate(${drag.m.x + dx} ${drag.m.y + dy}) rotate(${drag.m.rot || 0})`);
    const pv = svg.querySelector('.dp-mpv'); if (pv && drag.m) pv.innerHTML = moveSvg(drag.m, dx, dy);
  });
  const end = () => { if (!drag) return; const d = drag; drag = null;
    if (d.kind === 'rot') { if (d.moved) keep(); return draw(); }
    if (d.kind === 'box') { d.el.setAttribute('visibility', 'hidden'); if (!d.moved) { S.sel = null; S.multi = []; return draw(); }
      const x0 = Math.min(d.start.x, d.end.x), x1 = Math.max(d.start.x, d.end.x), y0 = Math.min(d.start.y, d.end.y), y1 = Math.max(d.start.y, d.end.y);
      const hit = allModels().filter(m => m.x >= x0 && m.x <= x1 && m.y >= y0 && m.y <= y1);
      // in "whole unit" mode a unit touched by the box comes along completely
      const ids = S.unitDrag ? [...new Set(hit.map(m => m.u))].flatMap(u => u.models.filter(x => x.on).map(x => x.id)) : hit.map(m => m.id);
      S.multi = [...new Set([...(d.add ? S.multi : []), ...ids])]; const f = allModels().find(m => S.multi.includes(m.id)); S.sel = f ? { u: f.u.uid, m: f.id } : null;
      if (S.multi.length === 1) S.multi = []; return draw(); }
    if (d.kind === 'multi') { if (d.moved && d.d) { const [dx, dy] = d.d; for (const m of d.list) { m.x = Math.min(W, Math.max(0, m.x + dx)); m.y = Math.min(HT, Math.max(0, m.y + dy)); } keep(); } return draw(); }
    if (d.kind === 'meas') { if (d.pv) d.pv.innerHTML = '';
      if (d.moved && d.end) { const t = document.elementFromPoint(d.cx, d.cy); const gm = t && t.closest && t.closest('[data-m]'); const b = gm && (!d.a.m || gm.dataset.m !== d.a.m) ? { m: gm.dataset.m } : { x: d.end.x, y: d.end.y };
        if (!P.marks) P.marks = []; P.marks.push({ t: 'm', a: d.a, b, r: P.step }); S.ruler = []; keep(); return redrawBoard(); }
      if (!S.ruler.length) { S.ruler = [d.hit]; return redrawBoard(); }
      if (!P.marks) P.marks = []; P.marks.push({ t: 'm', a: S.ruler[0], b: d.hit, r: P.step }); S.ruler = []; keep(); return redrawBoard(); }
    if (d.kind === 'pen') { const len = Math.hypot(d.end.x - d.start.x, d.end.y - d.start.y);
      if (len > .3) { if (!P.marks) P.marks = []; const r2 = x => Math.round(x * 100) / 100; P.marks.push({ t: S.pen.k, p: [[r2(d.start.x), r2(d.start.y)], [r2(d.end.x), r2(d.end.y)]], c: S.pen.c, r: P.step }); keep(); }
      else if (d.hit != null) { P.marks.splice(d.hit, 1); keep(); } // a tap on a stroke removes it
      return redrawBoard(); }
    if (d.kind !== 'pan' && d.moved && d.d) { const [dx, dy] = d.d; const list = d.kind === 'unit' ? d.u.models.filter(m => m.on) : [d.m];
      for (const m of list) { m.x = Math.min(W, Math.max(0, m.x + dx)); m.y = Math.min(HT, Math.max(0, m.y + dy)); } keep(); }
    if (d.kind === 'pan' && !d.moved && !d.mid) { S.sel = null; S.multi = []; }
    if (d.kind === 'pan') redrawBoard(); else draw(); };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  svg.addEventListener('contextmenu', e => { const g = e.target.closest('[data-m]'), ug = e.target.closest('[data-u]'); e.preventDefault(); if (!g || !ug) return;
    const u = P.units.find(x => x.uid === ug.dataset.u); const m = u && u.models.find(x => x.id === g.dataset.m); if (!m) return; drag = null; S.sel = { u: u.uid, m: m.id }; ctxMenu(e, u, m); });
  svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87, svgPt(svg, e)); }, { passive: false });
}
// turn models around centre c by d degrees from their original [x, y, rot]: facing and position (a formation turns as one)
function turn(list, orig, c, d) { list.forEach((m, i) => { const [x, y, r0] = orig[i]; const [rx, ry] = rot(x - c.x, y - c.y, d);
  m.x = Math.min(W, Math.max(0, c.x + rx)); m.y = Math.min(HT, Math.max(0, c.y + ry)); m.rot = ((r0 + d) % 360 + 360) % 360; }); }
const multiModels = () => S.multi.length > 1 ? allModels().filter(m => S.multi.includes(m.id)).map(m => m.u.models.find(x => x.id === m.id)) : null;
function rotateSel(d) { const mm = multiModels(); const u = P.units.find(x => x.uid === S.sel?.u); if (!u && !mm) return; const m = mm ? mm[0] : u.models.find(x => x.id === S.sel.m) || u.models.find(x => x.on);
  const list = mm || (S.unitDrag ? u.models.filter(x => x.on && onBoard(x) === onBoard(m)) : [m]); if (!list.length) return;
  const c = list.length > 1 ? { x: list.reduce((a, x) => a + x.x, 0) / list.length, y: list.reduce((a, x) => a + x.y, 0) / list.length } : { x: m.x, y: m.y };
  turn(list, list.map(x => [x.x, x.y, x.rot || 0]), c, d); keep(); redrawBoard(); }
// keyboard: Q / E turn the selection by 15° (with Shift 5°)
let keysOn = false;
function bindKeys() { if (keysOn) return; keysOn = true;
  document.addEventListener('keydown', e => { if (!el0 || !el0.isConnected || !el0.querySelector('.dp')) return;
    if (/^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable || document.querySelector('.dialog')) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
    if (e.key === 'Escape' && (S.multi.length || S.sel)) { S.multi = []; S.sel = null; return draw(); }
    if (!S.sel || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase(); if (k !== 'q' && k !== 'e') return; e.preventDefault(); rotateSel((k === 'q' ? -1 : 1) * (e.shiftKey ? 5 : 15)); }); }
function redrawBoard() { const st = el0.querySelector('[data-stage]'); if (!st) return; st.innerHTML = board(); bindBoard();
  // the side panel shows the selected unit (rotate buttons)
  const hasRot = !!el0.querySelector('.dp-rot'); if (hasRot !== !!S.sel) draw(); }
function zoom(k, at) { const [x, y, w, h] = S.vb; const nw = Math.min(W * 2, Math.max(6, w * k)), nh = nw * h / w; const c = at || { x: x + w / 2, y: y + h / 2 };
  S.vb = [c.x - (c.x - x) * nw / w, c.y - (c.y - y) * nh / h, nw, nh]; const svg = el0.querySelector('.dp-svg'); if (svg) svg.setAttribute('viewBox', S.vb.join(' ')); }

// ---------- placing a unit: a compact block, bases ¾″ apart (inside the 2″ / 9″ coherency)
function blockAt(u, pt) { const ms = u.models; const per = Math.max(1, Math.min(ms.length, Math.ceil(Math.sqrt(ms.length * 1.3)))); // a single model sits on the point itself
  const sz = ms.map(m => { const s = shapeOf(m); return s.k === 'c' ? s.r * 2 : s.k === 'e' ? Math.max(s.a, s.b) * 2 : maxR(m) * 2; });
  const step = Math.max(...sz) + 0.75; const rows = Math.ceil(ms.length / per);
  return ms.map((m, i) => { const c = i % per, r = Math.floor(i / per); return { x: Math.min(W, Math.max(0, pt.x + (c - (per - 1) / 2) * step)), y: Math.min(HT, Math.max(0, pt.y + (r - (rows - 1) / 2) * step)) }; }); }
function placeUnit(id, pt) {
  const u = P.units.find(x => x.uid === id); if (!u) return;
  blockAt(u, pt).forEach((q, i) => Object.assign(u.models[i], q, { on: true }));
  S.sel = { u: u.uid, m: u.models[0].id };
}
// "deploy all": every unit of a side that is not on the board yet goes into that side's deployment zone, as a block that fits
// wholly inside the zone and does not touch other models; what does not fit goes to reserves
function deployAll(side) {
  const lay = layout(); const role = side === 'a' ? myRole() : (myRole() === 'attacker' ? 'defender' : 'attacker');
  const zs = lay ? lay.zones.filter(z => z.pl === role).map(z => z.p) : []; if (!zs.length) return toast(L('Keine Aufstellungszone für dieses Layout.', 'No deployment zone for this layout.'), true);
  const inZone = (x, y) => zs.some(z => inPoly(x, y, z));
  const fits = (m, q) => { if (!inZone(q.x, q.y)) return false; for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, dx = Math.cos(a), dy = Math.sin(a), r = edge(m, dx, dy) + .05; if (!inZone(q.x + dx * r, q.y + dy * r)) return false; } return true; };
  const others = () => P.units.flatMap(x => x.models.filter(m => m.on && onBoard(m)));
  const all = zs.flat(); const x0 = Math.min(...all.map(v => v[0])), x1 = Math.max(...all.map(v => v[0])), y0 = Math.min(...all.map(v => v[1])), y1 = Math.max(...all.map(v => v[1]));
  // candidate spots: from the back of the zone (far from the board centre) towards the front, the middle of each band first
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; const cand = []; for (let y = y0; y <= y1; y += .75) for (let x = x0; x <= x1; x += .75) cand.push({ x, y });
  const band = q => -Math.round(Math.hypot(q.x - W / 2, q.y - H / 2) / 2); cand.sort((a, b) => band(a) - band(b) || Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
  let n = 0, res = 0;
  for (const u of P.units.filter(x => x.side === side && !x.models.some(m => m.on))) {
    const os = others(); let done = false;
    for (const c of cand) { const qs = blockAt(u, c); let ok = true;
      for (let i = 0; i < qs.length && ok; i++) { const m = u.models[i], q = qs[i]; if (!fits(m, q)) ok = false;
        else for (const o of os) { if (Math.hypot(o.x - q.x, o.y - q.y) < maxR(m) + maxR(o) + .25) { ok = false; break; } } }
      if (ok) { qs.forEach((q, i) => Object.assign(u.models[i], q, { on: true })); n++; done = true; break; } }
    if (!done) { placeOff(u.uid, 0); res++; }
  }
  S.sel = null; keep(); draw();
  toast(L(`${n} Einheiten aufgestellt${res ? `, ${res} passten nicht und sind in der Reserve` : ''}.`, `${n} units deployed${res ? `, ${res} did not fit and went to reserves` : ''}.`));
}

function placeOff(id, area) { // area 0 = reserves, 1 = transports: next free slot in that box of the unit's own side
  const u0 = P.units.find(u => u.uid === id); const y0 = offY(u0 ? u0.side : 'a');
  const x0 = area ? W / 2 + 1 : 0; const inBox = u => u.uid !== id && u.models.some(m => m.on && m.y >= y0 && m.y <= y0 + OH && (area ? m.x > W / 2 : m.x < W / 2));
  const k = P.units.filter(inBox).length; placeUnit(id, { x: x0 + 5 + (k % 3) * 9.5, y: y0 + 6 + Math.floor(k / 3) * 5 });
}
// ---------- replay: steps keep every model's position; playing moves the models smoothly from step to step
const snap = () => ({ pos: Object.fromEntries(P.units.map(u => [u.uid, u.models.map(m => [m.x, m.y, m.rot || 0, m.on ? 1 : 0])])) });
let anim = null;
function animateTo(st, ms = 800) {
  return new Promise(res => {
    const from = snap().pos; const t0 = performance.now(); S.sel = null; S.ruler = [];
    const step = now => { const k = Math.min(1, (now - t0) / ms); const e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      for (const u of P.units) { const a = from[u.uid], b = st.pos[u.uid]; if (!a || !b) continue;
        u.models.forEach((m, i) => { const p = a[i], q = b[i]; if (!p || !q) return; m.x = p[0] + (q[0] - p[0]) * e; m.y = p[1] + (q[1] - p[1]) * e; m.rot = p[2] + (q[2] - p[2]) * e; m.on = k < 1 ? !!(p[3] || q[3]) : !!q[3]; }); }
      redrawBoard(); if (k < 1) anim = requestAnimationFrame(step); else { anim = null; res(); } };
    cancelAnimationFrame(anim); anim = requestAnimationFrame(step);
  });
}
async function play() {
  const idx = P.steps.map((x, i) => x ? i : -1).filter(i => i >= 0); if (idx.length < 2 || S.playing) return; S.playing = true; draw();
  for (let j = 0; j < idx.length && S.playing; j++) { P.step = idx[j]; markStep(); await animateTo(P.steps[idx[j]], j ? 900 : 300); await new Promise(r => setTimeout(r, 700)); }
  S.playing = false; keep(); draw();
}
// ---------- the stored phases as a video (MP4): every frame is the board drawn as SVG onto a canvas, encoded with WebCodecs (no screen recording, so it is smooth on any device)
function setPos(a, b, e) { for (const u of P.units) { const A = a[u.uid], B = b[u.uid]; if (!A || !B) continue;
  u.models.forEach((m, i) => { const p = A[i], q = B[i]; if (!p || !q) return; m.x = p[0] + (q[0] - p[0]) * e; m.y = p[1] + (q[1] - p[1]) * e; m.rot = p[2] + (q[2] - p[2]) * e; m.on = e < 1 ? !!(p[3] || q[3]) : !!q[3]; }); } }
function svgCss() { let css = ''; const vars = new Set();
  for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; }
    for (const r of rules) if (r.selectorText && /dp-/.test(r.selectorText)) { css += r.cssText + '\n'; (r.cssText.match(/var\(--[\w-]+/g) || []).forEach(v => vars.add(v.slice(4))); } }
  const cs = getComputedStyle(document.body); return `svg{font-family:${cs.fontFamily};${[...vars].map(v => `${v}:${cs.getPropertyValue(v)}`).join(';')}}\n` + css; }
async function saveClip() {
  if (!('VideoEncoder' in window)) return toast(L('Dieser Browser kann keine Videos erzeugen – bitte Chrome, Edge oder ein aktuelles Safari verwenden.', 'This browser cannot create videos – please use Chrome, Edge or a current Safari.'), true);
  const idx = P.steps.map((x, i) => x ? i : -1).filter(i => i >= 0); if (idx.length < 2) return toast(L('Mindestens zwei gespeicherte Phasen nötig.', 'At least two stored phases needed.'), true);
  const FPS = 30, CW = 1280, BH = Math.round(CW * (H + 2) / (W + 2) / 2) * 2, TOP = 64, CH = BH + TOP;
  let cfg = { codec: 'avc1.640028', width: CW, height: CH, bitrate: 6e6, framerate: FPS };
  if (!(await VideoEncoder.isConfigSupported(cfg)).supported) cfg = { ...cfg, codec: 'avc1.4d0028' };
  if (!(await VideoEncoder.isConfigSupported(cfg)).supported) return toast(L('H.264-Video wird hier nicht unterstützt.', 'H.264 video is not supported here.'), true);
  const { Muxer, ArrayBufferTarget } = await import('./vendor/mp4-muxer.mjs');
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: CW, height: CH }, fastStart: 'in-memory' });
  let fail = null; const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { fail = e; } }); enc.configure(cfg);
  const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH; const cx = cv.getContext('2d');
  const css = svgCss().replace(/</g, '&lt;'); const saved = snap().pos, keepS = { vb: S.vb, sel: S.sel, multi: S.multi, ruler: S.ruler, step: P.step };
  S.vb = [-1, -1, W + 2, H + 2]; S.sel = null; S.multi = []; S.ruler = []; S.playing = true;
  const btn = el0.querySelector('[data-stclip]'); const lbl = btn ? btn.textContent : '';
  const frames = idx.reduce((a, _, j) => a + Math.round((j ? 0.9 : 0) * FPS) + Math.round((j === idx.length - 1 ? 1.6 : 0.8) * FPS), 0); let n = 0;
  const frame = async step => { const svg = board().replace('<svg class="dp-svg"', `<svg xmlns="http://www.w3.org/2000/svg" width="${CW}" height="${BH}" class="dp-svg"`).replace('<defs>', `<defs><style>${css}</style>`);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })); const img = new Image(); img.src = url; await img.decode(); URL.revokeObjectURL(url);
    cx.fillStyle = '#111315'; cx.fillRect(0, 0, CW, CH); cx.drawImage(img, 0, TOP, CW, BH);
    cx.fillStyle = '#fff'; cx.font = `700 30px ${getComputedStyle(document.body).fontFamily}`; cx.textBaseline = 'middle'; cx.fillText(RN(step), 24, TOP / 2);
    cx.textAlign = 'right'; cx.font = `500 22px ${getComputedStyle(document.body).fontFamily}`; cx.fillStyle = '#b9bec4'; cx.fillText((P.name || '').slice(0, 60), CW - 24, TOP / 2); cx.textAlign = 'left';
    const vf = new VideoFrame(cv, { timestamp: Math.round(n * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); enc.encode(vf, { keyFrame: n % (FPS * 2) === 0 }); vf.close(); n++;
    if (enc.encodeQueueSize > 8) await new Promise(r => enc.addEventListener('dequeue', r, { once: true }));
    if (btn && n % 5 === 0) btn.textContent = `${L('Video', 'Video')} ${Math.round(n / frames * 100)} %`; };
  try {
    for (let j = 0; j < idx.length && !fail; j++) { const to = P.steps[idx[j]].pos; P.step = idx[j];
      if (j) { const from = P.steps[idx[j - 1]].pos, T = Math.round(0.9 * FPS); for (let f = 1; f <= T; f++) { const k = f / T; setPos(from, to, k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2); await frame(idx[j]); } }
      else setPos(to, to, 1);
      const hold = Math.round((j === idx.length - 1 ? 1.6 : 0.8) * FPS); for (let f = 0; f < hold; f++) await frame(idx[j]); }
    await enc.flush(); if (fail) throw fail; muxer.finalize();
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([muxer.target.buffer], { type: 'video/mp4' }));
    a.download = `${(P.name || 'aufstellung').replace(/[^\w\-äöüÄÖÜß ]+/g, '').trim().replace(/\s+/g, '-') || 'aufstellung'}.mp4`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(L('Video gespeichert.', 'Video saved.'));
  } catch (e) { console.error(e); toast(L('Video konnte nicht erstellt werden.', 'Could not create the video.'), true); }
  finally { try { enc.close(); } catch {} setPos(saved, saved, 1); Object.assign(S, { vb: keepS.vb, sel: keepS.sel, multi: keepS.multi, ruler: keepS.ruler, playing: false }); P.step = keepS.step; if (btn) btn.textContent = lbl; draw(); }
}
async function goRound(i) {
  if (S.playing || i < 0 || i >= NS) return; let src = P.steps[i];
  if (!src) for (let k = i - 1; k >= 0 && !src; k--) src = P.steps[k]; // empty round: start from the last stored one
  P.step = i; markStep(); if (src) await animateTo(src, 500); P.steps[i] = snap(); keep(); draw();
}
function markStep() { el0.querySelectorAll('[data-step]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.step === P.step))); }
function stepsHtml() {
  rounds(); const n = P.steps.filter(Boolean).length;
  return `<div class="dp-steps"><span class="lbl">${esc(L('Runde', 'Round'))}</span>
    <div class="dp-steps-l">${P.steps.map((x, i) => `<button type="button" class="dp-step${x ? ' has' : ''}" data-step="${i}" aria-pressed="${P.step === i}" title="${esc(RN(i))}">${i === 0 ? esc(L('Aufst.', 'Depl.')) : i === 1 ? 'Scout' : i - 1}</button>`).join('')}</div>
    <div class="dp-steps-a">${n > 1 ? `<button type="button" class="btn ${S.playing ? 'primary' : 'ghost'} sm" data-stplay>${esc(S.playing ? L('■ Stopp', '■ Stop') : L('▶ Abspielen', '▶ Play'))}</button><button type="button" class="btn ghost sm" data-stclip${S.playing ? ' disabled' : ''} title="${esc(L('Alle gespeicherten Phasen als MP4-Video herunterladen', 'Download all stored phases as an MP4 video'))}">${esc(L('🎬 Als Video speichern', '🎬 Save as video'))}</button>` : ''}
      ${P.step > 0 && P.steps[P.step] ? `<button type="button" class="btn ghost sm" data-stdel>${esc(L(`${RN(P.step)} leeren`, `Clear ${RN(P.step).toLowerCase()}`))}</button>` : ''}</div>
    <p class="mute small dp-steps-h">${esc(L(`${RN(P.step)}: Bewegungen werden hier gespeichert. Eine leere Phase übernimmt den Stand davor.`, `${RN(P.step)}: moves are stored here. An empty phase starts from the one before.`))}</p></div>`;
}

// ---------- own bases / hulls: Frame models measure to their hull, which 40kdc often lacks → enter it by hand; remembered per model name
const BASES_KEY = 'monolith.deploy.bases';
let MH = {}; // team list of hull sizes in mm: { model name: [width, length] } (assets/data/kdc/hulls-manual.json)
const baseStore = () => { try { return JSON.parse(localStorage.getItem(BASES_KEY)) || {}; } catch { return {}; } };
const needsHull = u => u.frame && u.models.some(m => m.sh !== 'h' && m.sh !== 'q');
async function editBases(u) {
  const types = [...new Map(u.models.map(m => [m.n, m])).values()];
  const SH = [['r', L('Rund', 'Round')], ['o', L('Oval', 'Oval')], ['q', L('Rechteck (Hull)', 'Rectangle (hull)')]];
  const v = await modal(L('Base / Hull', 'Base / hull'), `${u.frame ? `<p class="small">${esc(L('Diese Einheit hat das Keyword Frame: gemessen wird zur Hull. Maße des Modells (meist ein Rechteck) in Millimetern eingeben.', 'This unit has the Frame keyword: measure to the hull. Enter the model’s size (usually a rectangle) in millimetres.'))}</p>` : ''}
    ${types.map((m, i) => `<fieldset class="dp-basef"><legend>${esc(m.n)}</legend><input type="hidden" name="n${i}" value="${esc(m.n)}">
      <label>${esc(L('Form', 'Shape'))}<select name="sh${i}" data-bsh="${i}">${SH.map(([k, l]) => `<option value="${k}"${m.sh === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}${m.hull && D.hulls[m.hull] ? `<option value="h"${m.sh === 'h' ? ' selected' : ''}>${esc(L('Hull aus 40kdc', 'Hull from 40kdc'))}</option>` : ''}</select></label>
      <div class="dp-basewl"><label>${esc(L('Breite (mm)', 'Width (mm)'))}<input name="w${i}" type="number" min="10" max="1000" step="1" value="${m.sh === 'h' ? 80 : (m.w || 32)}"></label>
      <label data-bl="${i}"${m.sh === 'r' ? ' hidden' : ''}>${esc(L('Länge (mm)', 'Length (mm)'))}<input name="l${i}" type="number" min="10" max="1000" step="1" value="${m.sh === 'h' ? 120 : (m.l || m.w || 32)}"></label></div></fieldset>`).join('')}
    <label class="chk"><input type="checkbox" name="keep" checked> ${esc(L('Für diese Modelle merken (auch in neuen Aufstellungen)', 'Remember for these models (also in new deployments)'))}</label>`,
    { onOpen: f => f.querySelectorAll('[data-bsh]').forEach(sel => sel.addEventListener('change', () => { const i = sel.dataset.bsh; f.querySelector(`[data-bl="${i}"]`).hidden = sel.value === 'r'; f.querySelector(`[name=w${i}]`).closest('.dp-basewl').hidden = sel.value === 'h'; })) });
  if (!v) return; const st = baseStore();
  types.forEach((t, i) => { const sh = v['sh' + i]; const w = Math.min(1000, Math.max(10, +v['w' + i] || 32)); const l = sh === 'r' ? w : Math.min(1000, Math.max(10, +v['l' + i] || w));
    const o = sh === 'h' ? { sh: 'h' } : { sh, w, l };
    for (const m of u.models) if (m.n === t.n) Object.assign(m, o);
    if (v.keep) { if (sh === 'h') delete st[nk(t.n)]; else st[nk(t.n)] = o; } });
  if (v.keep) try { localStorage.setItem(BASES_KEY, JSON.stringify(st)); } catch {}
  keep(); draw();
}

// ---------- splitting a unit (combat squads, units that split into single models) and merging the parts again.
// The parts keep their models (ids and positions); stored rounds are split / joined the same way.
const sizesFor = (n, k) => [...Array(k)].map((_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));
async function splitUnit(u) {
  const n = u.models.length; const opts = [...Array(n - 1)].map((_, i) => i + 2).filter(k => k <= n);
  const v = await modal(L('Einheit teilen', 'Split unit'), `<p class="small">${esc(L('Die Teile werden eigene Einheiten mit eigener Kohärenz. „Zusammenführen“ (⧉) macht das rückgängig.', 'The parts become units of their own with their own coherency. “Merge” (⧉) undoes it.'))}</p>
    <label>${esc(L('Aufteilen in', 'Split into'))}<select name="k">${opts.map(k => `<option value="${k}"${k === (n % 2 === 0 && n > 2 ? 2 : n) ? ' selected' : ''}>${k === n ? esc(L(`${n} Einzelmodelle`, `${n} single models`)) : esc(L(`${k} Teile`, `${k} parts`)) + ' (' + sizesFor(n, k).join(' + ') + ')'}</option>`).join('')}</select></label>`, { submit: L('Teilen', 'Split') });
  if (!v) return; const k = Math.max(2, Math.min(n, +v.k || 2)); const sz = sizesFor(n, k); const base = u.base || u.name; const grp = u.split || u.uid;
  const at = P.units.indexOf(u); const parts = []; const ms = u.models; let o = 0;
  sz.forEach((c, i) => { const part = i === 0 ? u : { ...u, uid: uid(), wsel: [...(u.wsel || [])] }; part.models = ms.slice(o, o + c); o += c; parts.push(part); });
  // stored rounds: the original keeps the first models, the new parts get the rest
  for (const st of P.steps || []) { if (!st || !st.pos || !st.pos[u.uid]) continue; const arr = st.pos[u.uid]; let q = 0; parts.forEach((pt, i) => { st.pos[pt.uid] = arr.slice(q, q + sz[i]); q += sz[i]; }); }
  parts.forEach((pt, i) => { pt.split = grp; pt.base = base; pt.name = `${base} (${i + 1}/${k})`; });
  P.units.splice(at + 1, 0, ...parts.slice(1)); keep(); draw(); toast(L(`In ${k} Einheiten geteilt.`, `Split into ${k} units.`));
}
function mergeUnit(u) {
  const parts = P.units.filter(x => x.split === u.split && x.side === u.side); if (parts.length < 2) return; const first = parts[0];
  for (const st of P.steps || []) { if (!st || !st.pos) continue; const all = []; let ok = true; for (const pt of parts) { if (!st.pos[pt.uid]) { ok = false; break; } all.push(...st.pos[pt.uid]); }
    parts.forEach(pt => { if (pt !== first) delete st.pos[pt.uid]; }); if (ok) st.pos[first.uid] = all; else delete st.pos[first.uid]; }
  first.models = parts.flatMap(pt => pt.models); first.name = first.base || first.name; delete first.split; delete first.base;
  P.units = P.units.filter(x => x === first || !parts.includes(x)); if (S.sel && parts.some(pt => pt.uid === S.sel.u)) S.sel = { u: first.uid, m: S.sel.m };
  keep(); draw(); toast(L('Wieder zusammengeführt.', 'Merged again.'));
}

// ---------- units from 40kdc datasheets
const mOf = ds => { const v = parseInt(String((ds.m && ds.m[0] && ds.m[0][1]) || '6'), 10); return isNaN(v) ? 0 : v; };
function unitFrom(ds, size, side, fac) {
  // unknown base ('?') or a hull that 40kdc names but does not have: a 40 mm placeholder (Frame units then ask for the hull size)
  const types = (ds.mb && ds.mb.length ? ds.mb : [[ds.n, 1, 1, 'r', 32, 32, null]]).map(t => ({ n: t[0], min: t[1], max: t[2], sh: t[3], w: t[4], l: t[5], hull: t[6] }))
    .map(t => t.sh === '?' || (t.sh === 'h' && !D.hulls[t.hull]) || ((t.sh === 'r' || t.sh === 'o') && !t.w) ? { ...t, sh: 'r', w: 40, l: 40 } : t);
  // models per type for the chosen unit size: every type its minimum, the rest goes to the type that can take the most
  const want = Math.max(size || types.reduce((a, t) => a + t.min, 0), types.reduce((a, t) => a + t.min, 0)); const cnt = types.map(t => t.min); let left = want - cnt.reduce((a, b) => a + b, 0);
  for (const i of types.map((t, i) => i).sort((a, b) => (types[b].max - types[b].min) - (types[a].max - types[a].min))) { const add = Math.min(left, types[i].max - cnt[i]); cnt[i] += add; left -= add; }
  const models = []; types.forEach((t, i) => { for (let k = 0; k < cnt[i]; k++) models.push({ id: uid(), n: t.n, sh: t.sh, w: t.w, l: t.l, hull: t.hull, x: 0, y: 0, rot: 0, on: false }); });
  const wr = []; for (const w of ds.w || []) { if (w[2] === 'Melee') continue; const r = parseInt(String(w[1]), 10); if (!r || wr.some(x => x[0] === w[0])) continue; wr.push([w[0], r]); }
  // hull sizes collected by the team (Frame models without a hull in 40kdc), then the user's own entries on this device
  for (const m of models) { if (m.sh === 'h' && D.hulls[m.hull]) continue; const h = MH[nk(m.n)] || MH[nk(ds.n)]; if (h) Object.assign(m, { sh: 'q', w: h[0], l: h[1] }); }
  const ov = baseStore(); for (const m of models) { const o = ov[nk(m.n)]; if (o) Object.assign(m, o); }
  return { uid: uid(), side, fac: fac || '', name: ds.n, M: mOf(ds), models, wr: wr.sort((a, b) => b[1] - a[1]), wsel: [], frame: (ds.kw || []).some(k => /^frame$/i.test(k)) };
}
async function factionDoc(key) { const ix = await json('assets/data/kdc/index.json'); const fac = kdcFactions(ix).find(f => f.key === kdcKey(key)); if (!fac) return null;
  const [own, par] = await Promise.all([json(`assets/data/kdc/${fac.kdc}.json`), fac.parent ? json(`assets/data/kdc/${fac.parent}.json`) : null]); return { fac, doc: kdcMerge(fac, own, par, ix) }; }
// units an army can take from another faction (Harlequins in a Drukhari list, agents / knights in Imperium lists, daemons /
// knights in Chaos lists): entries not found in the army's own datasheets are looked up there, then in every other faction
const IMP_K = ['adepta-sororitas', 'adeptus-astartes', 'adeptus-custodes', 'adeptus-mechanicus', 'astra-militarum', 'black-templars', 'blood-angels', 'dark-angels', 'deathwatch', 'grey-knights', 'imperial-fists', 'iron-hands', 'raven-guard', 'salamanders', 'space-wolves', 'ultramarines', 'white-scars', 'imperial-knights', 'agents-of-the-imperium'];
const CHA_K = ['chaos-space-marines', 'death-guard', 'thousand-sons', 'world-eaters', 'emperors-children', 'chaos-daemons', 'chaos-knights'];
const allyKdc = k => k === 'drukhari' ? ['aeldari'] : k === 'aeldari' ? ['drukhari'] : IMP_K.includes(k) ? ['agents-of-the-imperium', 'imperial-knights', 'adeptus-titanicus'] : CHA_K.includes(k) ? ['chaos-daemons', 'chaos-knights', 'titanicus-traitoris'] : [];
async function findElsewhere(names, fac, facs) {
  const found = new Map(); let left = [...names];
  const order = [...allyKdc(fac.kdc), ...facs.map(f => f.kdc).filter(k => !allyKdc(fac.kdc).includes(k))].filter(k => k !== fac.kdc && k !== fac.parent);
  for (const k of [...new Set(order)]) { if (!left.length) break; const f = facs.find(x => x.kdc === k); if (!f) continue;
    let doc; try { doc = await json(`assets/data/kdc/${k}.json`); } catch (_) { continue; }
    for (const n of [...left]) { const ds = matchDs(n, doc.ds || []); if (ds) { found.set(n, { ds, fac: f.name }); left = left.filter(x => x !== n); } } }
  return found;
}
// load an army: file (NewRecruit JSON / text), pasted text from the GW app or NewRecruit, or a list from our list builder
// the Event Companion page of the current layout (IRONBUILT community dataset, assets/data/ib/maps.json; matchups unordered)
let ECM;
async function ecMap() {
  if (ECM === undefined) { try { const r = await fetch('assets/data/ib/maps.json', { cache: 'no-cache' }); ECM = r.ok ? await r.json() : null; } catch { ECM = null; } }
  const k = [slug(P.me), slug(P.opp)].sort().join('|'), l = 'ABC'[(P.v || 1) - 1];
  const m = ECM && ECM.maps.find(x => [slug(x.a), slug(x.b)].sort().join('|') === k && x.l === l);
  if (!m) return toast(L('Für diese Paarung gibt es kein Bild.', 'No picture for this matchup.'), true);
  modal(`${m.a} vs ${m.b} · Layout ${l}`, `<p class="mute small">${esc(m.mission)} · Event Companion 1.4, ${esc(L('Seite', 'page'))} ${m.page}</p><a href="${esc(m.img)}" target="_blank" rel="noopener"><img src="${esc(m.img)}" alt="Layout ${l}" class="dp-ecimg"></a>
    ${ECM.key ? `<details><summary class="small">${esc(L('Legende', 'Key'))}</summary><img src="${esc(ECM.key)}" alt="" class="dp-ecimg"></details>` : ''}
    <p class="mute small">${esc(L('Bild: IRONBUILT community datasets', 'Picture: IRONBUILT community datasets'))} (<a href="https://github.com/IRONBUILT-LLC/ironbuilt-data" target="_blank" rel="noopener">CC BY-SA 4.0</a>) · © Games Workshop</p>`, { submit: L('Schließen', 'Close'), single: true, wide: true });
}
// a list of the list builder: every unit into the tray of that side
async function loadLb(row, side) {
  if (!row) return; const f = await factionDoc(row.faction); if (!f) return toast(L('Fraktion nicht gefunden.', 'Faction not found.'), true);
  const by = new Map(f.doc.ds.map(d => [d.i, d])); const byN = new Map(f.doc.ds.map(d => [nk(d.n), d])); let n = 0, miss = 0;
  for (const u of (row.data && row.data.units) || []) { const ds = by.get(u.key) || byN.get(nk(String(u.key).replace(/-/g, ' '))); if (!ds) { miss++; continue; } P.units.push(unitFrom(ds, u.size, side, f.fac.name)); n++; }
  const fd = row.data && row.data.fd; if (DISP.includes(fd)) { if (side === 'a') P.me = fd; else P.opp = fd; rounds(); }
  keep(); toast(L(`${row.name}: ${n} Einheiten geladen${miss ? `, ${miss} nicht gefunden` : ''}.`, `${row.name}: ${n} units loaded${miss ? `, ${miss} not found` : ''}.`)); return draw();
}
async function importList(side) {
  const ix = await json('assets/data/kdc/index.json'); const facs = kdcFactions(ix);
  let lists = [], saved = []; if (!DEMO) { try { lists = await db.list('lb_lists', ['updated_at', 'desc']); } catch (_) {}
    try { saved = await db.list('dp_lists', ['updated_at', 'desc']); } catch (_) {} }
  // saved army lists (pasted text, mine and shared in the team), loaded as text
  const pick = [...saved.map(r => ({ v: 's' + r.id, t: `${r.name}${mine(r) ? '' : ' · ' + (r.owner_name || '')}`, txt: r.txt, fac: r.fac, r }))];
  if (PLANS === null) await loadPlans();
  // armies from saved deployments: my own and those shared in the team (each plan has two sides)
  const armies = (PLANS || []).filter(r => (mine(r) || r.shared) && r.data && (r.data.units || []).length).flatMap(r => ['a', 'b'].filter(sd => r.data.units.some(u => u.side === sd)).map(sd => ({ v: `${r.id}:${sd}`,
    t: `${r.name}${mine(r) ? '' : ' · ' + (r.owner_name || '')} – ${(sd === 'a' ? r.data.army : r.data.opp_army) || (sd === 'a' ? L('Ich-Seite', 'my side') : L('Gegner-Seite', 'opponent side'))} (${r.data.units.filter(u => u.side === sd).length} ${L('Einheiten', 'units')})` })));
  const v = await modal(L('Armeeliste laden', 'Load army list'), `
    <div class="dp-drop" data-drop tabindex="0"><b>${esc(L('Datei hierher ziehen', 'Drop a file here'))}</b><span>${esc(L('oder tippen zum Auswählen – NewRecruit JSON oder Text (.json, .txt)', 'or tap to choose – NewRecruit JSON or text (.json, .txt)'))}</span><input type="file" accept=".json,.txt,.ros,application/json,text/plain" hidden data-file></div>
    <label>${esc(L('…oder Liste einfügen (GW App: „Liste teilen → Text kopieren“, NewRecruit: „Export → Text/JSON“)', '…or paste a list (GW app: “Share list → copy text”, NewRecruit: “Export → text/JSON”)'))}<textarea name="txt" rows="6" placeholder="Necron Warriors (90 Points)&#10;  • 10x Necron Warrior"></textarea></label>
    ${pick.length ? `<label>${esc(L('…oder gespeicherte Liste', '…or a saved list'))}<select name="sv"><option value="">–</option>${pick.map(a => `<option value="${a.v}">${esc(a.t)}</option>`).join('')}</select></label>
      ${saved.some(mine) ? `<details class="dp-svl"><summary class="mute small">${esc(L('Gespeicherte Listen verwalten', 'Manage saved lists'))}</summary>${saved.filter(mine).map(r => `<div class="dp-svr" data-svr="${r.id}"><span>${esc(r.name)}</span><label class="lb-chk"><input type="checkbox" data-svsh="${r.id}"${r.shared ? ' checked' : ''}><span>${esc(L('Team', 'Team'))}</span></label><button type="button" class="btn ghost sm" data-svdel="${r.id}">${esc(L('Löschen', 'Delete'))}</button></div>`).join('')}</details>` : ''}` : ''}
    ${DEMO ? '' : `<div class="dp-svsave"><label class="lb-chk"><input type="checkbox" name="keep"><span>${esc(L('Eingefügte Liste speichern als', 'Save the pasted list as'))}</span></label><input name="kname" maxlength="120" placeholder="${esc(L('Name, z. B. Drukhari Raider-Spam', 'Name, e.g. Drukhari raider spam'))}"><label class="lb-chk"><input type="checkbox" name="kshare"><span>${esc(L('im Team teilen', 'share with the team'))}</span></label></div>`}
    <label>${esc(L('Fraktion', 'Faction'))}<select name="f"><option value="">${esc(L('automatisch erkennen', 'detect automatically'))}</option>${facs.map(f => `<option value="${f.key}">${esc(f.name)}</option>`).join('')}</select></label>
    ${lists.length ? `<label>${esc(L('…oder aus dem List Builder', '…or from the list builder'))}<select name="id"><option value="">–</option>${lists.map(l => `<option value="${l.id}">${esc(l.name)} · ${l.points} ${esc(L('Pkt', 'pts'))}</option>`).join('')}</select></label>` : ''}
    ${armies.length ? `<label>${esc(L('…oder Armee aus einer gespeicherten Aufstellung (eigene und im Team geteilte)', '…or an army from a saved deployment (yours and shared in the team)'))}<select name="arm"><option value="">–</option>${armies.map(a => `<option value="${a.v}">${esc(a.t)}</option>`).join('')}</select></label>
      <label class="lb-chk"><input type="checkbox" name="both" checked><span>${esc(side === 'a' ? L('Die andere Armee dieser Aufstellung als Gegner mitladen', 'Also load the other army of that deployment as the opponent') : L('Die andere Armee dieser Aufstellung als meine Seite mitladen', 'Also load the other army of that deployment as my side'))}</span></label>
      <p class="mute small">${esc(L('Geladen wird eine Kopie: Änderungen hier ändern die gespeicherte bzw. geteilte Aufstellung nicht.', 'A copy is loaded: changes here do not change the saved or shared deployment.'))}</p>` : ''}
    <p class="mute small">${esc(L('Die Einheiten kommen in die Ablage und werden dann einzeln aufgestellt.', 'Units go to reserves and are deployed one by one.'))}</p>`, { submit: L('Laden', 'Load'), onOpen: f => {
      const dz = f.querySelector('[data-drop]'), fi = f.querySelector('[data-file]'), ta = f.querySelector('[name=txt]');
      const read = async file => { if (!file) return; if (file.size > 3e6) return toast(L('Datei zu groß.', 'File too large.'), true); ta.value = await file.text(); dz.classList.add('ok'); dz.querySelector('b').textContent = file.name;
        const g = guessFaction(parseAny(ta.value)?.factionText || ta.value, facs); if (g) f.querySelector('[name=f]').value = g; };
      dz.addEventListener('click', () => fi.click()); dz.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
      fi.addEventListener('change', () => read(fi.files[0]));
      ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
      ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
      dz.addEventListener('drop', e => read(e.dataTransfer.files[0]));
      const sv = f.querySelector('[name=sv]'); if (sv) sv.addEventListener('change', () => { const a = pick.find(x => x.v === sv.value); if (!a) return; ta.value = a.txt; const g = a.fac || guessFaction(parseAny(ta.value)?.factionText || ta.value, facs); if (g) f.querySelector('[name=f]').value = g; const k = f.querySelector('[name=keep]'); if (k) k.checked = false; });
      f.addEventListener('click', async e => { const d = e.target.closest('[data-svdel]'); if (!d) return; e.preventDefault(); try { await db.remove('dp_lists', { id: +d.dataset.svdel }); d.closest('.dp-svr').remove(); const o = sv && sv.querySelector(`option[value="s${d.dataset.svdel}"]`); if (o) o.remove(); toast(L('Liste gelöscht.', 'List deleted.')); } catch (er) { toast(er.message, true); } });
      f.addEventListener('change', async e => { const c = e.target.closest('[data-svsh]'); if (!c) return; try { await db.update('dp_lists', { id: +c.dataset.svsh }, { shared: c.checked }); toast(c.checked ? L('Im Team geteilt.', 'Shared with the team.') : L('Nicht mehr geteilt.', 'No longer shared.')); } catch (er) { toast(er.message, true); } });
      ta.addEventListener('input', () => { const g = guessFaction(parseAny(ta.value)?.factionText || ta.value, facs); if (g) f.querySelector('[name=f]').value = g; });
    } });
  if (!v) return;
  if (v.arm && !String(v.txt || '').trim()) { const [pid, sd] = v.arm.split(':'); const r = (PLANS || []).find(x => +x.id === +pid); if (!r) return;
    // a copy of the army (and, if wanted, the other army of that plan on the other side): the saved / shared plan stays as it is
    const load = (from, to) => { const src = r.data.units.filter(u => u.side === from); if (!src.length) return 0; const us = cloneUnits(src, to);
      // units that were in reserves / transports there go into the same box of the side they are loaded to; the rest to the tray
      const box = src.map(u => { const m = u.models.find(x => x.on && x.y > H + .5); return m ? (m.x > W / 2 ? 1 : 0) : -1; });
      us.forEach(u => { u.models.forEach(m => { m.on = false; }); }); P.units.push(...us); us.forEach((u, i) => { if (box[i] >= 0) placeOff(u.uid, box[i]); }); return us.length; };
    const other = side === 'a' ? 'b' : 'a'; const n1 = load(sd, side), n2 = v.both ? load(sd === 'a' ? 'b' : 'a', other) : 0; S.sel = null;
    keep(); draw(); return toast(n2 ? L(`${n1} + ${n2} Einheiten geladen (beide Armeen).`, `${n1} + ${n2} units loaded (both armies).`) : L(`${n1} Einheiten geladen.`, `${n1} units loaded.`)); }
  if (v.id && !String(v.txt || '').trim()) { // list builder
    return loadLb(lists.find(l => +l.id === +v.id), side);
  }
  const res = parseAny(v.txt); if (!res || !res.units.length) return toast(L('In der Liste wurden keine Einheiten erkannt.', 'No units found in the list.'), true);
  if (v.keep && !DEMO) { const nm = String(v.kname || '').trim() || String(v.txt).split('\n').map(x => x.trim()).find(Boolean).replace(/\s*\([^)]*\)\s*$/, '').slice(0, 120) || L('Liste', 'List');
    try { await db.insert('dp_lists', { name: nm, txt: String(v.txt).slice(0, 200000), fac: v.f || guessFaction(res.factionText, facs) || null, shared: !!v.kshare }); toast(L(`„${nm}“ gespeichert.`, `“${nm}” saved.`)); } catch (e) { toast(e.message, true); } }
  const fk = v.f || guessFaction(res.factionText, facs); if (!fk) return toast(L('Fraktion nicht erkannt – bitte auswählen.', 'Faction not detected – please choose it.'), true);
  const f = await factionDoc(fk); if (!f) return toast(L('Fraktion nicht gefunden.', 'Faction not found.'), true);
  S.lastFac = fk; let n = 0; const miss = [];
  const later = [];
  for (const u of res.units) { const ds = matchDs(u.name, f.doc.ds); if (!ds) { later.push(u); continue; } P.units.push(unitFrom(ds, sizeFor(u, ds), side, f.fac.name)); n++; }
  if (later.length) { const el = await findElsewhere([...new Set(later.map(u => u.name))], f.fac, facs);
    for (const u of later) { const h = el.get(u.name); if (!h) { miss.push(u.name); continue; } P.units.push(unitFrom(h.ds, sizeFor(u, h.ds), side, h.fac)); n++; } }
  keep(); draw();
  if (miss.length) await modal(L(`${n} Einheiten geladen`, `${n} units loaded`), `<p>${esc(L('Diese Einträge wurden nicht gefunden und fehlen – über „+ Einheit“ ergänzen:', 'These entries were not found – add them with “+ Unit”:'))}</p><ul>${miss.map(m => `<li>${esc(m)}</li>`).join('')}</ul>`, { submit: 'OK', single: true });
  else toast(L(`${n} Einheiten geladen.`, `${n} units loaded.`));
}
async function addUnit(side) {
  const ix = await json('assets/data/kdc/index.json'); const facs = kdcFactions(ix);
  const last = S.lastFac || 'necrons';
  const v = await modal(L('Einheit hinzufügen', 'Add unit'), `<label>${esc(L('Fraktion', 'Faction'))}<select name="f" data-dpf>${facs.map(f => `<option value="${f.key}"${f.key === last ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
    <label>${esc(L('Datenblatt', 'Datasheet'))}<select name="ds" data-dpds><option>…</option></select></label>
    <label>${esc(L('Modelle', 'Models'))}<input type="number" name="n" min="1" max="60" value="" placeholder="${esc(L('Mindestgröße', 'minimum size'))}"></label>`, { submit: L('Hinzufügen', 'Add'), onOpen: async box => {
      const fill = async () => { const f = await factionDoc(box.querySelector('[data-dpf]').value); const sel = box.querySelector('[data-dpds]');
        sel.innerHTML = f ? f.doc.ds.filter(d => !d.lg).sort((a, b) => a.n.localeCompare(b.n)).map(d => `<option value="${esc(d.i)}">${esc(d.n)}</option>`).join('') : ''; };
      box.querySelector('[data-dpf]').addEventListener('change', fill); fill(); } });
  if (!v || !v.ds) return; S.lastFac = v.f; const f = await factionDoc(v.f); const ds = f && f.doc.ds.find(d => d.i === v.ds); if (!ds) return;
  const u = unitFrom(ds, +v.n || 0, side, f.fac.name); P.units.push(u); S.place = u.uid; keep(); draw();
}

// ---------- saving
async function save(asNew) {
  if (DEMO) { keep(); return toast(L('In der Demo nur auf diesem Gerät gespeichert.', 'In the demo saved on this device only.')); }
  const data = { ...P, army: armyOf('a'), opp_army: armyOf('b') }; delete data._plan;
  try { if (PLAN && !asNew) { await db.update('dp_plans', { id: PLAN.id }, { name: P.name, data, updated_at: new Date().toISOString() }); PLAN.name = P.name; }
    else { const r = await db.insert('dp_plans', { name: P.name, data }); PLAN = { id: r.id, name: r.name }; }
    keep(); await loadPlans(); toast(L(`Gespeichert${data.army ? ' unter ' + data.army : ''}.`, `Saved${data.army ? ' under ' + data.army : ''}.`)); draw(); } catch (e) { toast(e.message, true); }
}
// saved plans of this account, grouped by my army (the faction most of my units come from)
const armyOf = (side = 'a') => { const c = new Map(); for (const u of P.units) if (u.side === side && u.fac) c.set(u.fac, (c.get(u.fac) || 0) + 1); return [...c].sort((x, y) => y[1] - x[1])[0]?.[0] || ''; };
const myId = () => state.session && state.session.user ? state.session.user.id : null;
const mine = r => !r.user_id || r.user_id === myId();
async function loadPlans() { if (DEMO) { PLANS = []; return; } try { PLANS = await db.list('dp_plans', ['updated_at', 'desc']); } catch { PLANS = []; } }
// a copy of someone else's shared plan (or of an army from any saved plan) – units get new ids, nothing links back
const cloneUnits = (us, side) => us.map(u => { const n = { ...JSON.parse(JSON.stringify(u)), uid: uid(), side: side || u.side }; n.models = n.models.map(m => ({ ...m, id: uid() })); return n; });
async function openShared(id) { const r = (PLANS || []).find(x => +x.id === +id); if (!r) return;
  const d = JSON.parse(JSON.stringify(r.data || {})); P = { ...fresh(), sv: d.sv, ...d }; migrate(P); P.show = { ...fresh().show, ...(d.show || {}) };
  const map = new Map(); P.units = (P.units || []).map(u => { const n = { ...u, uid: uid(), models: u.models.map(m => ({ ...m, id: uid() })) }; map.set(u.uid, n); return n; });
  // stored rounds and marks follow the new ids
  P.steps = (P.steps || []).map(st => st && st.pos ? { pos: Object.fromEntries(Object.entries(st.pos).filter(([k]) => map.has(k)).map(([k, v]) => [map.get(k).uid, v])) } : null);
  const mid = new Map(); for (const u of d.units || []) { const n = map.get(u.uid); if (n) u.models.forEach((m, i) => mid.set(m.id, n.models[i].id)); }
  P.marks = (P.marks || []).map(k => k.t === 'm' ? { ...k, a: k.a && k.a.m ? { m: mid.get(k.a.m) } : k.a, b: k.b && k.b.m ? { m: mid.get(k.b.m) } : k.b } : k);
  P.name = `${r.name} (${r.owner_name || L('Team', 'team')})`; delete P.army; delete P.opp_army; PLAN = null; S.sel = null; S.ruler = []; keep(); draw();
  toast(L('Kopie geöffnet – „Am Konto speichern“ legt sie bei dir an.', 'Copy opened – “Save to account” keeps it in your list.')); }
async function setShared(on) { if (!PLAN) return; try { await db.update('dp_plans', { id: PLAN.id }, { shared: on }); PLAN.shared = on; await loadPlans(); toast(on ? L('Im Team geteilt.', 'Shared with the team.') : L('Nicht mehr geteilt.', 'No longer shared.')); } catch (e) { toast(e.message, true); } draw(); }
function plansHtml() {
  if (PLANS === null) { loadPlans().then(() => { if (el0 && el0.querySelector('.dp')) draw(); }); return `<p class="mute small">${esc(L('Lädt …', 'Loading …'))}</p>`; }
  const own = PLANS.filter(mine), sh = PLANS.filter(r => !mine(r) && r.shared);
  const shHtml = sh.length ? `<div class="dp-plans dp-shared"><span class="lbl">${esc(L('Im Team geteilt', 'Shared in the team'))}</span><ul>${sh.map(r => `<li><button type="button" class="dp-pl" data-shopen="${r.id}"><b>${esc(r.name)}</b><small>${esc([r.owner_name || '', r.data && r.data.army ? r.data.army + (r.data.opp_army ? ' vs ' + r.data.opp_army : '') : '', r.data ? `${r.data.me || ''} vs ${r.data.opp || ''} · ${'ABC'[(r.data.v || 1) - 1]}` : '', fmtDate(String(r.updated_at).slice(0, 10))].filter(Boolean).join(' · '))}</small></button></li>`).join('')}</ul></div>` : '';
  if (!own.length) return `<p class="mute small">${esc(DEMO ? L('In der Demo wird nur auf diesem Gerät gespeichert.', 'In the demo only this device is used.') : L('Noch keine gespeicherten Aufstellungen.', 'No saved deployments yet.'))}</p>${shHtml}`;
  const groups = new Map(); for (const r of own) { const k = (r.data && r.data.army) || L('Ohne Armee', 'No army'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  return `<div class="dp-plans">${[...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([k, rs]) => `<div class="dp-pg"><span class="lbl">${esc(k)} <small class="mute">${rs.length}</small></span>
    <ul>${rs.map(r => `<li class="${PLAN && PLAN.id === r.id ? 'cur' : ''}"><button type="button" class="dp-pl" data-load="${r.id}"><b>${esc(r.name)}${r.shared ? ` <span class="tag">${esc(L('geteilt', 'shared'))}</span>` : ''}</b><small>${esc([r.data && r.data.opp_army ? 'vs ' + r.data.opp_army : '', r.data ? `${r.data.me || ''} vs ${r.data.opp || ''} · ${'ABC'[(r.data.v || 1) - 1]}` : '', fmtDate(String(r.updated_at).slice(0, 10))].filter(Boolean).join(' · '))}</small></button><button type="button" class="icon xs" data-pdel="${r.id}" aria-label="${esc(L('Löschen', 'Delete'))}">🗑</button></li>`).join('')}</ul></div>`).join('')}</div>`+ shHtml;
}
async function loadPlan(id) { const r = (PLANS || []).find(x => +x.id === +id); if (!r) return; P = { ...fresh(), sv: r.data.sv, ...r.data }; migrate(P); P.show = { ...fresh().show, ...(r.data.show || {}) }; PLAN = { id: r.id, name: r.name, shared: !!r.shared }; S.sel = null; S.ruler = []; keep(); draw(); }
async function delPlan(id) { const r = (PLANS || []).find(x => +x.id === +id); if (!r || !await confirmBox(L(`„${r.name}“ löschen?`, `Delete “${r.name}”?`))) return;
  try { await db.remove('dp_plans', { id: r.id }); if (PLAN && PLAN.id === r.id) PLAN = null; PLANS = PLANS.filter(x => x.id !== r.id); toast(L('Gelöscht.', 'Deleted.')); } catch (e) { toast(e.message, true); } draw(); }

// ---------- JPEG: the whole board with the layout, both armies and the current overlays, a title line on top
async function exportJpeg() {
  const css = [...document.styleSheets].flatMap(sh => { try { return [...sh.cssRules]; } catch { return []; } }).filter(r => r.selectorText && /\.dp-/.test(r.selectorText) && !/\.dp-(svg|stage)\b/.test(r.selectorText)).map(r => r.cssText).join('\n');
  const vb0 = S.vb; S.vb = FIT.slice(); const html = board(); S.vb = vb0;
  const scale = 40, wpx = (W + 2) * scale, hpx = (H + 2) * scale, top = 120;
  const svgTxt = html.replace('<svg class="dp-svg"', `<svg xmlns="http://www.w3.org/2000/svg" width="${wpx}" height="${hpx}" class="dp-svg"`).replace(/<rect x="0" y="0" width="60" height="44" class="dp-placehint"\/>/, '').replace('>', `><style>${css.replace(/</g, '')} text{font-family:Arial,sans-serif}</style>`);
  const img = new Image(); const url = URL.createObjectURL(new Blob([svgTxt], { type: 'image/svg+xml' }));
  try { await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; }); } catch { URL.revokeObjectURL(url); return toast(L('Export fehlgeschlagen.', 'Export failed.'), true); }
  const c = document.createElement('canvas'); c.width = wpx; c.height = hpx + top; const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, top); URL.revokeObjectURL(url);
  const lay = layout(); x.fillStyle = '#111315'; x.font = 'bold 46px Arial, sans-serif'; x.fillText(P.name, 40, 62);
  x.font = '28px Arial, sans-serif'; x.fillStyle = '#6b7176';
  x.fillText([`${P.me} vs ${P.opp}`, lay ? `${lay.dpn} · Layout ${'ABC'[P.v - 1]}` : '', [armyOf('a'), armyOf('b')].filter(Boolean).join(' vs ')].filter(Boolean).join('   ·   '), 40, 100);
  x.fillStyle = '#1D9E75'; x.fillRect(0, c.height - 10, c.width, 10);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9)); const name = (P.name || 'aufstellung').replace(/[^\w\-äöüÄÖÜß ]+/g, '').trim().replace(/\s+/g, '-') + '.jpg';
  const file = new File([blob], name, { type: 'image/jpeg' });
  if (navigator.canShare && navigator.share && matchMedia('(pointer: coarse)').matches && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: P.name }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(L('JPEG gespeichert.', 'JPEG saved.'));
}

function bind() {
  bindBoard(); bindKeys();
  el0.onclick = async e => {
    const q = s => e.target.closest(s);
    if (q('[data-v]')) { P.v = +q('[data-v]').dataset.v; keep(); return draw(); }
    if (q('[data-ecmap]')) return ecMap();
    if (q('[data-flip]')) { P.flip = !P.flip; keep(); return draw(); }
    if (q('[data-mode]')) { S.mode = q('[data-mode]').dataset.mode; S.ruler = []; return draw(); }
    if (q('[data-drag]')) { S.unitDrag = q('[data-drag]').dataset.drag === 'unit'; return draw(); }
    if (q('[data-zoom]')) return zoom(+q('[data-zoom]').dataset.zoom);
    if (q('[data-fit]')) { S.vb = FIT.slice(); return redrawBoard(); }
    if (q('[data-rot]')) return rotateSel(+q('[data-rot]').dataset.rot);
    if (q('[data-penk]')) { S.pen.k = q('[data-penk]').dataset.penk; return draw(); }
    if (q('[data-penc]')) { S.pen.c = q('[data-penc]').dataset.penc; return draw(); }
    if (q('[data-undo]')) return undo();
    if (q('[data-mkundo]')) { const h = marksHere(); if (h.length) { P.marks.splice(P.marks.lastIndexOf(h[h.length - 1]), 1); keep(); } return draw(); }
    if (q('[data-mkclr]')) { if (!await confirmBox(L('Alle Messungen und Zeichnungen dieser Runde entfernen?', 'Remove all measurements and drawings of this round?'))) return; P.marks = (P.marks || []).filter(k => (k.r || 0) !== P.step); keep(); return draw(); }
    if (q('[data-depall]')) return deployAll(q('[data-depall]').dataset.depall);
    if (q('[data-imp]')) return importList(q('[data-imp]').dataset.imp);
    if (q('[data-addu]')) return addUnit(q('[data-addu]').dataset.addu);
    if (q('[data-place]')) { S.place = q('[data-place]').dataset.place; S.mode = 'move'; return draw(); }
    if (q('[data-pick]')) { const u = P.units.find(x => x.uid === q('[data-pick]').dataset.pick); if (!u) return; if (!u.models.some(m => m.on)) { S.place = u.uid; return draw(); } S.sel = { u: u.uid, m: u.models.find(m => m.on).id }; return draw(); }
    if (q('[data-off]')) { const u = P.units.find(x => x.uid === q('[data-off]').dataset.off); u.models.forEach(m => { m.on = false; }); if (S.sel?.u === u.uid) S.sel = null; keep(); return draw(); }
    if (q('[data-split]')) { const u = P.units.find(x => x.uid === q('[data-split]').dataset.split); if (u) return splitUnit(u); return; }
    if (q('[data-merge]')) { const u = P.units.find(x => x.uid === q('[data-merge]').dataset.merge); if (u) return mergeUnit(u); return; }
    if (q('[data-base]')) { const u = P.units.find(x => x.uid === q('[data-base]').dataset.base); if (u) return editBases(u); return; }
    if (q('[data-del]')) { const id = q('[data-del]').dataset.del; P.units = P.units.filter(u => u.uid !== id); if (S.sel?.u === id) S.sel = null; keep(); return draw(); }
    if (q('[data-res]')) { if (!S.sel) return; placeOff(S.sel.u, +q('[data-res]').dataset.res); keep(); return draw(); }
    if (q('[data-step]')) return goRound(+q('[data-step]').dataset.step);
    if (q('[data-stclip]')) return saveClip();
    if (q('[data-stplay]')) { if (S.playing) { S.playing = false; return; } return play(); }
    if (q('[data-stdel]')) { if (P.step > 0) { P.steps[P.step] = null; P.marks = (P.marks || []).filter(k => (k.r || 0) !== P.step); } P.step = Math.max(0, P.step - 1); if (P.steps[P.step]) await animateTo(P.steps[P.step], 400); keep(); return draw(); }
    if (q('[data-save]')) return save();
    if (q('[data-saveas]')) return save(true);
    if (q('[data-jpg]')) return exportJpeg().catch(err => { console.error(err); toast(L('Export fehlgeschlagen: ', 'Export failed: ') + (err && err.message || err), true); });
    if (q('[data-shopen]')) return openShared(q('[data-shopen]').dataset.shopen);
    if (q('[data-load]')) return loadPlan(q('[data-load]').dataset.load);
    if (q('[data-pdel]')) return delPlan(q('[data-pdel]').dataset.pdel);
    if (q('[data-new]')) { if (P.units.length && !await confirmBox(L('Neue Aufstellung beginnen? Nicht gespeicherte Änderungen gehen verloren.', 'Start a new deployment? Unsaved changes are lost.'))) return; P = fresh(); PLAN = null; S.sel = null; S.ruler = []; keep(); return draw(); }
  };
  el0.onchange = e => {
    const t = e.target;
    if (t.matches('[data-me]')) { P.me = t.value; keep(); return draw(); }
    if (t.matches('[data-opp]')) { P.opp = t.value; keep(); return draw(); }
    if (t.matches('[data-name]')) { P.name = t.value.trim() || P.name; keep(); return; }
    if (t.matches('[data-unitdrag]')) { S.unitDrag = t.checked; return; }
    if (t.matches('[data-show]')) { P.show[t.dataset.show] = t.checked; keep(); return redrawBoard(); }
    if (t.matches('[data-wr]')) { const u = P.units.find(x => x.uid === S.sel?.u); if (!u) return; u.wsel = (u.wsel || []).filter(x => x !== t.dataset.wr); if (t.checked) u.wsel.push(t.dataset.wr); keep(); return redrawBoard(); }
    if (t.matches('[data-uaura]')) { const u = P.units.find(x => x.uid === S.sel?.u); if (!u) return; const v = Math.max(0, Math.min(36, +t.value || 0)); if (v) u.aura = v; else delete u.aura; keep(); return redrawBoard(); }
    if (t.matches('[data-share]')) return setShared(t.checked);
    if (t.matches('[data-aura]')) { P.aura = Math.max(1, Math.min(24, +t.value || 6)); keep(); return redrawBoard(); }
  };
}
