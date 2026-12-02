// Deployment planner (admins, in test): a true-scale 60 × 44" board with the 11th edition terrain layouts (45 layouts, 15 matchups),
// both armies from the list builder with their real base sizes, measuring edge to edge, movement / threat / aura rings,
// coherency (11th: within 2" of another model, all within 9"), a simplified line of sight, JPEG export, and saved board states (dp_plans, grouped by army). Data: assets/data/kdc (40kdc, CC BY 4.0).
import { db, DEMO } from './db.js?v=202612020933';
import { getLang } from './i18n.js?v=202612020933';
import { state, esc, toast, modal, confirmBox, fmtDate } from './core.js?v=202612020933';
import { kdcFactions, kdcMerge, kdcKey } from './lb-core.js?v=202612020933';

const L = (de, en) => getLang() === 'de' ? de : en;
const W = 60, H = 44, MM = 25.4;
const DISP = ['Take and Hold', 'Purge the Foe', 'Disruption', 'Reconnaissance', 'Priority Assets'];
const slug = s => String(s).toLowerCase().replace(/\s+/g, '-');
const SIDE = { a: { col: '#1D9E75', ink: '#0b4d39', name: () => L('Ich', 'Me') }, b: { col: '#c0392b', ink: '#6e1c13', name: () => L('Gegner', 'Opponent') } };
const uid = () => Math.random().toString(36).slice(2, 9);
const cache = new Map();
async function json(path) { if (cache.has(path)) return cache.get(path); const ix = path.endsWith('index.json') ? null : await json('assets/data/kdc/index.json');
  const r = await fetch(path + (ix ? `?b=${encodeURIComponent(ix.built_at)}` : ''), ix ? {} : { cache: 'no-cache' }); if (!r.ok) throw new Error(L('Spieldaten fehlen.', 'Game data missing.')); const v = await r.json(); cache.set(path, v); return v; }

let D = null;        // deploy.json: layouts, matchups, hulls
let P = null;        // the plan: { name, me, opp, v, flip, units:[…], show:{…}, aura }
let PLAN = null;     // saved row { id, name } or null
let S = { sel: null, mode: 'move', unitDrag: true, ruler: [], place: null, vb: null };
let PLANS = null; // saved plans of this account (list for the save panel)
let el0 = null;

const fresh = () => ({ name: L('Neue Aufstellung', 'New deployment'), me: 'Take and Hold', opp: 'Take and Hold', v: 1, flip: false, units: [],
  show: { obj: true, ter: true, move: true, threat: false, aura: false, los: false }, aura: 6 });

export async function deploy(el) {
  el0 = el; el.innerHTML = head() + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  try { D = await json('assets/data/kdc/deploy.json'); } catch (e) { el.innerHTML = head() + `<p class="err">${esc(e.message)}</p>`; return; }
  if (!P) { try { P = JSON.parse(localStorage.getItem('monolith.deploy.v1')) || fresh(); } catch { P = fresh(); } PLAN = P._plan || null; }
  S.vb = S.vb || [-1, -1, W + 2, H + 2];
  draw();
}
const head = () => `<p class="eyebrow"><a href="#/apps">← Apps</a> · ${esc(L('Deployment-Planer', 'Deployment planner'))} <span class="tag">${esc(L('Test · nur Admins', 'Test · admins only'))}</span></p>`;
const keep = () => { try { localStorage.setItem('monolith.deploy.v1', JSON.stringify({ ...P, _plan: PLAN })); } catch {} };

// ---------- layout of the current matchup
const matchup = () => { const a = slug(P.me), b = slug(P.opp); return D.matchups.find(m => (slug(m.a) === a && slug(m.b) === b) || (slug(m.a) === b && slug(m.b) === a)); };
const layout = () => { const m = matchup(); return m ? D.layouts.find(l => l.mu === m.id && l.v === P.v) || null : null; };
// which zone is mine: the attacker zone by default, "flip" swaps
const myRole = () => P.flip ? 'defender' : 'attacker';

// ---------- geometry
const inch = mm => mm / MM;
function shapeOf(m) {
  if (m.sh === 'h' && D.hulls[m.hull]) return { k: 'p', pts: D.hulls[m.hull].p };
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
  const ms = u.models.filter(m => m.on); const bad = new Set(); if (ms.length < 2) return { ok: true, bad };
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
// A footprint the observer stands on (centre of its base inside) does not block that observer's view.
const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
function shadows(o) {
  const lay = layout(); if (!lay) return ''; const far = 200; const q = [];
  const cast = (A, B) => { const pa = [A[0] + (A[0] - o.x) * far, A[1] + (A[1] - o.y) * far], pb = [B[0] + (B[0] - o.x) * far, B[1] + (B[1] - o.y) * far]; q.push(poly([A, B, pb, pa], '')); };
  for (const pc of lay.pieces) {
    if (pc.t === 'a') { if (inPoly(o.x, o.y, pc.v)) continue; for (let i = 0; i < pc.v.length; i++) cast(pc.v[i], pc.v[(i + 1) % pc.v.length]); continue; }
    if (pc.c !== 'dense') continue;
    for (const w of pc.w) for (let i = 0; i < w.p.length - 1; i++) cast(w.p[i], w.p[i + 1]);
  }
  return `<g class="dp-los" opacity=".42" fill="#0e1012">${q.join('')}</g>`;
}
function board() {
  const lay = layout(); const sel = P.units.find(u => u.uid === S.sel?.u);
  const zones = lay ? lay.zones.map(z => poly(z.p, `class="dp-zone ${z.pl === myRole() ? 'me' : 'op'}"`)).join('') : '';
  const ter = lay && P.show.ter ? lay.pieces.map(pc => pc.t === 'a' ? poly(pc.v, 'class="dp-area"') : (pc.w.length ? pc.w.map(w => `<polyline points="${w.p.map(x => x.join(',')).join(' ')}" class="dp-wall ${pc.c}" stroke-width="${w.th}"/>`).join('') : poly(pc.v, `class="dp-feat ${pc.c}"`))).join('') : '';
  const obj = lay && P.show.obj ? lay.obj.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${3 + 20 / MM}" class="dp-ocr"/><circle cx="${x}" cy="${y}" r="${20 / MM}" class="dp-obj"/>`).join('') : '';
  // rings of the selected unit (drawn per model inside one group, so overlaps don't add up)
  const ring = (add, cls) => sel ? `<g class="${cls}">${sel.models.filter(m => m.on).map(m => `<circle cx="${m.x}" cy="${m.y}" r="${maxR(m) + add}"/>`).join('')}</g>` : '';
  const rings = sel ? [P.show.threat ? ring(sel.M + 12, 'dp-r threat') : '', P.show.move ? ring(sel.M, 'dp-r move') : '', P.show.aura && P.aura > 0 ? ring(+P.aura, 'dp-r aura') : ''].join('') : '';
  const losFrom = sel && P.show.los ? (sel.models.find(m => m.id === S.sel.m && m.on) || sel.models.find(m => m.on)) : null;
  const models = P.units.map(u => { const co = coherency(u);
    return `<g data-u="${u.uid}" class="dp-unit${S.sel?.u === u.uid ? ' sel' : ''}">${u.models.filter(m => m.on).map(m => `<g data-m="${m.id}" transform="translate(${m.x} ${m.y}) rotate(${m.rot || 0})">${shapeSvg(m, `fill="${SIDE[u.side].col}" class="dp-base${S.sel?.m === m.id ? ' cur' : ''}${co.bad.has(m.id) ? ' incoh' : ''}"`)}</g>`).join('')}</g>`; }).join('');
  const r = S.ruler; let rul = '';
  if (r.length) { const pts = r.map(x => x.m ? allModels().find(m => m.id === x.m) || null : x).filter(Boolean);
    if (pts.length === 2) { const [a, b] = pts; const dx = b.x - a.x, dy = b.y - a.y, Ld = Math.hypot(dx, dy) || 1;
      const ea = a.u ? edge(a, dx, dy) : 0, eb = b.u ? edge(b, -dx, -dy) : 0; const d = Math.max(0, Ld - ea - eb);
      const p1 = [a.x + dx / Ld * ea, a.y + dy / Ld * ea], p2 = [b.x - dx / Ld * eb, b.y - dy / Ld * eb];
      rul = `<line x1="${p1[0]}" y1="${p1[1]}" x2="${p2[0]}" y2="${p2[1]}" class="dp-rul"/><g transform="translate(${(p1[0] + p2[0]) / 2} ${(p1[1] + p2[1]) / 2})"><rect x="-2.3" y="-1.05" width="4.6" height="1.6" rx=".4" class="dp-rlb"/><text y=".2" class="dp-rlt">${(Math.round(d * 10) / 10).toFixed(1)}″</text></g>`;
    } else if (pts.length === 1) rul = `<circle cx="${pts[0].x}" cy="${pts[0].y}" r=".35" class="dp-rp"/>`; }
  const grid = [...Array(W + 1).keys()].filter(i => i % 6 === 0).map(i => `<line x1="${i}" y1="0" x2="${i}" y2="${H}" class="dp-grid"/>`).join('') + [...Array(H + 1).keys()].filter(i => i % 6 === 0 || i === 22).map(i => `<line x1="0" y1="${i}" x2="${W}" y2="${i}" class="dp-grid${i === 22 ? ' mid' : ''}"/>`).join('');
  const place = S.place ? `<rect x="0" y="0" width="${W}" height="${H}" class="dp-placehint"/>` : '';
  return `<svg class="dp-svg" viewBox="${S.vb.join(' ')}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(L('Spielfeld 60 × 44 Zoll', 'Board 60 × 44 inches'))}">
    <defs><clipPath id="dpclip"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>
    <rect x="0" y="0" width="${W}" height="${H}" class="dp-board"/>${grid}${zones}${ter}${obj}<g clip-path="url(#dpclip)">${losFrom ? shadows(losFrom) : ''}${rings}</g>${models}${rul}${place}
    <rect x="0" y="0" width="${W}" height="${H}" class="dp-edge"/></svg>`;
}

// ---------- page
function draw() {
  const lay = layout(); const mu = matchup(); const sel = P.units.find(u => u.uid === S.sel?.u);
  const tray = side => { const us = P.units.filter(u => u.side === side);
    return `<div class="dp-army"><div class="dp-army-h"><b style="color:${SIDE[side].ink}">${esc(SIDE[side].name())}</b><span><button type="button" class="btn ghost sm" data-imp="${side}">${esc(L('Liste laden', 'Load list'))}</button><button type="button" class="btn ghost sm" data-addu="${side}">+ ${esc(L('Einheit', 'Unit'))}</button></span></div>
      ${us.length ? `<ul class="dp-ul">${us.map(u => { const on = u.models.filter(m => m.on).length;
        const co = on ? coherency(u) : { ok: true };
        return `<li class="${S.sel?.u === u.uid ? 'sel' : ''}${S.place === u.uid ? ' placing' : ''}"><button type="button" class="dp-un" data-pick="${u.uid}"><b>${esc(u.name)}</b><small>${u.models.length} ${esc(L('Modelle', 'models'))} · M ${u.M}″${on ? '' : ' · ' + esc(L('nicht aufgestellt', 'not deployed'))}</small>${co.ok ? '' : `<small class="dp-bad">⚠ ${esc(co.far ? L('nicht in Kohärenz (über 9″ auseinander)', 'out of coherency (over 9″ apart)') : L('nicht in Kohärenz (2″)', 'out of coherency (2″)'))}</small>`}</button>
          <span class="dp-ua">${on ? `<button type="button" class="icon xs" data-off="${u.uid}" title="${esc(L('Zurück in die Ablage', 'Back to reserves'))}" aria-label="${esc(L('Zurück in die Ablage', 'Back to reserves'))}">↩</button>` : `<button type="button" class="btn ghost sm" data-place="${u.uid}">${esc(L('Aufstellen', 'Deploy'))}</button>`}<button type="button" class="icon xs" data-del="${u.uid}" aria-label="${esc(L('Entfernen', 'Remove'))}">✕</button></span></li>`; }).join('')}</ul>` : `<p class="mute small">${esc(L('Noch keine Einheiten.', 'No units yet.'))}</p>`}</div>`; };
  el0.innerHTML = head() + `<div class="dp">
    <div class="dp-bar">
      <input class="dp-name" data-name value="${esc(P.name)}" maxlength="80" aria-label="${esc(L('Name', 'Name'))}">
      <label>${esc(L('Ich', 'Me'))}<select data-me>${DISP.map(d => `<option${d === P.me ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
      <label>${esc(L('Gegner', 'Opponent'))}<select data-opp>${DISP.map(d => `<option${d === P.opp ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
      <div class="seg dp-lay" role="group" aria-label="Layout">${[1, 2, 3].map(v => `<button type="button" data-v="${v}" aria-pressed="${P.v === v}">${'ABC'[v - 1]}</button>`).join('')}</div>
      <button type="button" class="btn ghost sm" data-flip title="${esc(L('Aufstellungszonen tauschen', 'Swap deployment zones'))}">⇅ ${esc(L('Zone tauschen', 'Swap zones'))}</button>
    </div>
    <p class="mute small dp-info">${lay ? `${esc(lay.dpn)} · ${esc(L('Layout', 'Layout'))} ${'ABC'[P.v - 1]}${mu ? ` · ${esc(mu.mission.replace(/-/g, ' '))}` : ''}` : esc(L('Für dieses Matchup gibt es kein Layout.', 'No layout for this matchup.'))}</p>
    <div class="dp-grid2"><div class="dp-main">
      <div class="dp-tools" role="toolbar">
        <div class="seg">${[['move', L('Bewegen', 'Move')], ['ruler', L('Messen', 'Measure')]].map(([k, l]) => `<button type="button" data-mode="${k}" aria-pressed="${S.mode === k}">${esc(l)}</button>`).join('')}</div>
        ${S.mode === 'move' ? `<div class="seg dp-drag" role="group" aria-label="${esc(L('Ziehen', 'Drag'))}"><button type="button" data-drag="model" aria-pressed="${!S.unitDrag}">${esc(L('Einzelnes Modell', 'Single model'))}</button><button type="button" data-drag="unit" aria-pressed="${S.unitDrag}">${esc(L('Ganze Einheit', 'Whole unit'))}</button></div>` : ''}
        <span class="dp-zoom"><button type="button" class="icon" data-zoom="0.8" aria-label="Zoom +">+</button><button type="button" class="icon" data-zoom="1.25" aria-label="Zoom −">−</button><button type="button" class="btn ghost sm" data-fit>${esc(L('Ganzes Feld', 'Fit'))}</button></span>
        ${sel ? `<span class="dp-rot"><button type="button" class="icon" data-rot="-15" aria-label="${esc(L('Drehen', 'Rotate'))} −15°">⟲</button><button type="button" class="icon" data-rot="15" aria-label="${esc(L('Drehen', 'Rotate'))} +15°">⟳</button></span>` : ''}
      </div>
      <div class="dp-stage" data-stage>${board()}</div>
      <p class="mute small dp-hint">${esc(S.place ? L('Tippe aufs Feld, wo die Einheit stehen soll.', 'Tap the board where the unit should go.') : S.mode === 'ruler' ? L('Zwei Modelle (oder Punkte) antippen – gemessen wird von Base-Kante zu Base-Kante.', 'Tap two models (or points) – measured base edge to base edge.') : L('Oben wählen, ob ein einzelnes Modell oder die ganze Einheit gezogen wird (mit gedrückter Umschalttaste umgekehrt). Leere Fläche ziehen = verschieben, Mausrad oder zwei Finger = Zoom.', 'Choose above whether a single model or the whole unit is dragged (hold Shift for the other). Drag empty space to pan, mouse wheel or two fingers to zoom.'))}</p>
    </div>
    <aside class="dp-side">
      <section class="dp-card"><h3>${esc(L('Anzeigen', 'Show'))}</h3>
        ${[['ter', L('Gelände', 'Terrain')], ['obj', L('Missionsziele (3″)', 'Objectives (3″)')], ['move', L('Bewegung (M)', 'Movement (M)')], ['threat', L('Bedrohung (M + 12″ Angriff)', 'Threat (M + 12″ charge)')], ['aura', L('Aura', 'Aura')], ['los', L('Sichtlinie (vereinfacht)', 'Line of sight (simplified)')]].map(([k, l]) => `<label class="lb-chk dp-chk"><input type="checkbox" data-show="${k}"${P.show[k] ? ' checked' : ''}><span>${esc(l)}</span></label>${k === 'aura' ? `<span class="dp-aurab"><input type="number" class="dp-aura" data-aura min="1" max="24" value="${P.aura}" aria-label="${esc(L('Aura in Zoll', 'Aura in inches'))}">″</span>` : ''}`).join('')}
        <p class="mute small">${esc(L('Ringe und Sichtlinie gelten für die ausgewählte Einheit. Sichtlinie: Footprints und dichte Wände blockieren – außer dem Footprint, auf dem das Modell steht. Ohne Höhen.', 'Rings and line of sight are for the selected unit. Line of sight: footprints and dense walls block – except the footprint the model stands on. No heights.'))}</p></section>
      <section class="dp-card">${tray('a')}${tray('b')}</section>
      <section class="dp-card"><h3>${esc(L('Speichern', 'Save'))}</h3><div class="dp-save"><button type="button" class="btn primary sm" data-save>${esc(PLAN ? L('Speichern', 'Save') : L('Am Konto speichern', 'Save to account'))}</button>${PLAN ? `<button type="button" class="btn ghost sm" data-saveas>${esc(L('Als neue speichern', 'Save as new'))}</button>` : ''}<button type="button" class="btn ghost sm" data-jpg>${esc(L('Als JPEG', 'As JPEG'))}</button><button type="button" class="btn ghost sm" data-new>${esc(L('Neu', 'New'))}</button></div>
        ${PLAN ? `<p class="mute small">${esc(L('Geöffnet', 'Open'))}: „${esc(PLAN.name)}“</p>` : ''}${plansHtml()}</section>
      <p class="mute small">${esc(L('Layouts, Basegrößen und Profile:', 'Layouts, base sizes and profiles:'))} <a href="https://github.com/wn-mitch/40kdc-data" target="_blank" rel="noopener">40kdc-data</a> (CC BY 4.0). Warhammer 40,000 © Games Workshop.</p>
    </aside></div></div>`;
  bind();
  if (S.place) { const st = el0.querySelector('[data-stage]'); const r = st.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) st.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}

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
    if (pinch) return;
    const pt = svgPt(svg, e); const g = e.target.closest('[data-m]'); const ug = e.target.closest('[data-u]');
    if (S.place) { placeUnit(S.place, pt); S.place = null; keep(); return draw(); }
    if (S.mode === 'ruler') { const mid = g ? g.dataset.m : null; const hit = mid ? { m: mid } : { x: pt.x, y: pt.y }; S.ruler = S.ruler.length >= 2 ? [hit] : [...S.ruler, hit]; return redrawBoard(); }
    if (g && ug) { const u = P.units.find(x => x.uid === ug.dataset.u); S.sel = { u: u.uid, m: g.dataset.m };
      const whole = (e.shiftKey || e.altKey) ? !S.unitDrag : S.unitDrag;
      drag = { kind: whole ? 'unit' : 'model', u, m: u.models.find(m => m.id === g.dataset.m), start: pt, el: whole ? ug : g, moved: false };
      svg.querySelectorAll('.dp-unit.sel').forEach(x => x.classList.remove('sel')); ug.classList.add('sel');
      svg.setPointerCapture(e.pointerId); return; }
    drag = { kind: 'pan', start: { x: e.clientX, y: e.clientY }, vb: S.vb.slice(), moved: false }; svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', e => {
    if (!drag) return;
    if (drag.kind === 'pan') { const r = svg.getBoundingClientRect(); const k = Math.max(drag.vb[2] / r.width, drag.vb[3] / r.height);
      S.vb = [drag.vb[0] - (e.clientX - drag.start.x) * k, drag.vb[1] - (e.clientY - drag.start.y) * k, drag.vb[2], drag.vb[3]]; svg.setAttribute('viewBox', S.vb.join(' ')); drag.moved = true; return; }
    const pt = svgPt(svg, e); const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y; drag.moved = true; drag.d = [dx, dy];
    if (drag.kind === 'unit') drag.el.setAttribute('transform', `translate(${dx} ${dy})`);
    else drag.el.setAttribute('transform', `translate(${drag.m.x + dx} ${drag.m.y + dy}) rotate(${drag.m.rot || 0})`);
  });
  const end = () => { if (!drag) return; const d = drag; drag = null;
    if (d.kind !== 'pan' && d.moved && d.d) { const [dx, dy] = d.d; const list = d.kind === 'unit' ? d.u.models.filter(m => m.on) : [d.m];
      for (const m of list) { m.x = Math.min(W, Math.max(0, m.x + dx)); m.y = Math.min(H, Math.max(0, m.y + dy)); } keep(); }
    if (d.kind === 'pan' && !d.moved) { S.sel = null; }
    if (d.kind === 'pan') redrawBoard(); else draw(); };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87, svgPt(svg, e)); }, { passive: false });
}
function redrawBoard() { const st = el0.querySelector('[data-stage]'); if (!st) return; st.innerHTML = board(); bindBoard();
  // the side panel shows the selected unit (rotate buttons)
  const hasRot = !!el0.querySelector('.dp-rot'); if (hasRot !== !!S.sel) draw(); }
function zoom(k, at) { const [x, y, w, h] = S.vb; const nw = Math.min(W * 2, Math.max(6, w * k)), nh = nw * h / w; const c = at || { x: x + w / 2, y: y + h / 2 };
  S.vb = [c.x - (c.x - x) * nw / w, c.y - (c.y - y) * nh / h, nw, nh]; const svg = el0.querySelector('.dp-svg'); if (svg) svg.setAttribute('viewBox', S.vb.join(' ')); }

// ---------- placing a unit: a compact block, bases ¾″ apart (inside the 2″ / 9″ coherency)
function placeUnit(id, pt) {
  const u = P.units.find(x => x.uid === id); if (!u) return; const ms = u.models; const per = Math.max(1, Math.ceil(Math.sqrt(ms.length * 1.3)));
  const sz = ms.map(m => { const s = shapeOf(m); return s.k === 'c' ? s.r * 2 : s.k === 'e' ? Math.max(s.a, s.b) * 2 : maxR(m) * 2; });
  const step = Math.max(...sz) + 0.75; const rows = Math.ceil(ms.length / per);
  ms.forEach((m, i) => { const c = i % per, r = Math.floor(i / per); m.x = Math.min(W, Math.max(0, pt.x + (c - (per - 1) / 2) * step)); m.y = Math.min(H, Math.max(0, pt.y + (r - (rows - 1) / 2) * step)); m.on = true; });
  S.sel = { u: u.uid, m: ms[0].id };
}

// ---------- units from 40kdc datasheets
const mOf = ds => { const v = parseInt(String((ds.m && ds.m[0] && ds.m[0][1]) || '6'), 10); return isNaN(v) ? 0 : v; };
function unitFrom(ds, size, side, fac) {
  const types = (ds.mb && ds.mb.length ? ds.mb : [[ds.n, 1, 1, 'r', 32, 32, null]]).map(t => ({ n: t[0], min: t[1], max: t[2], sh: t[3], w: t[4], l: t[5], hull: t[6] }));
  // models per type for the chosen unit size: every type its minimum, the rest goes to the type that can take the most
  const want = Math.max(size || types.reduce((a, t) => a + t.min, 0), types.reduce((a, t) => a + t.min, 0)); const cnt = types.map(t => t.min); let left = want - cnt.reduce((a, b) => a + b, 0);
  for (const i of types.map((t, i) => i).sort((a, b) => (types[b].max - types[b].min) - (types[a].max - types[a].min))) { const add = Math.min(left, types[i].max - cnt[i]); cnt[i] += add; left -= add; }
  const models = []; types.forEach((t, i) => { for (let k = 0; k < cnt[i]; k++) models.push({ id: uid(), n: t.n, sh: t.sh === '?' ? 'r' : t.sh, w: t.sh === '?' ? 40 : t.w, l: t.sh === '?' ? 40 : t.l, hull: t.hull, x: 0, y: 0, rot: 0, on: false }); });
  return { uid: uid(), side, fac: fac || '', name: ds.n, M: mOf(ds), models };
}
async function factionDoc(key) { const ix = await json('assets/data/kdc/index.json'); const fac = kdcFactions(ix).find(f => f.key === kdcKey(key)); if (!fac) return null;
  const [own, par] = await Promise.all([json(`assets/data/kdc/${fac.kdc}.json`), fac.parent ? json(`assets/data/kdc/${fac.parent}.json`) : null]); return { fac, doc: kdcMerge(fac, own, par, ix) }; }
async function importList(side) {
  if (DEMO) return toast(L('In der Demo gibt es keine gespeicherten Listen – „+ Einheit“ nutzen.', 'No saved lists in the demo – use “+ Unit”.'), true);
  let lists = []; try { lists = await db.list('lb_lists', ['updated_at', 'desc']); } catch (e) { return toast(e.message, true); }
  if (!lists.length) return toast(L('Noch keine Listen im List Builder.', 'No lists in the list builder yet.'), true);
  const v = await modal(L('Liste laden', 'Load list'), `<label>${esc(L('Liste aus dem List Builder', 'List from the list builder'))}<select name="id">${lists.map(l => `<option value="${l.id}">${esc(l.name)} · ${l.points} ${esc(L('Pkt', 'pts'))}</option>`).join('')}</select></label>
    <p class="mute small">${esc(L('Die Einheiten kommen in die Ablage und werden dann einzeln aufgestellt.', 'Units go to reserves and are deployed one by one.'))}</p>`, { submit: L('Laden', 'Load') });
  if (!v) return; const row = lists.find(l => +l.id === +v.id); const f = await factionDoc(row.faction); if (!f) return toast(L('Fraktion nicht gefunden.', 'Faction not found.'), true);
  const by = new Map(f.doc.ds.map(d => [d.i, d])); let n = 0;
  for (const u of (row.data && row.data.units) || []) { const ds = by.get(u.key); if (!ds) continue; P.units.push(unitFrom(ds, u.size, side, f.fac.name)); n++; }
  keep(); toast(L(`${n} Einheiten geladen.`, `${n} units loaded.`)); draw();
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
async function loadPlans() { if (DEMO) { PLANS = []; return; } try { PLANS = await db.list('dp_plans', ['updated_at', 'desc']); } catch { PLANS = []; } }
function plansHtml() {
  if (PLANS === null) { loadPlans().then(() => { if (el0 && el0.querySelector('.dp')) draw(); }); return `<p class="mute small">${esc(L('Lädt …', 'Loading …'))}</p>`; }
  if (!PLANS.length) return `<p class="mute small">${esc(DEMO ? L('In der Demo wird nur auf diesem Gerät gespeichert.', 'In the demo only this device is used.') : L('Noch keine gespeicherten Aufstellungen.', 'No saved deployments yet.'))}</p>`;
  const groups = new Map(); for (const r of PLANS) { const k = (r.data && r.data.army) || L('Ohne Armee', 'No army'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  return `<div class="dp-plans">${[...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([k, rs]) => `<div class="dp-pg"><span class="lbl">${esc(k)} <small class="mute">${rs.length}</small></span>
    <ul>${rs.map(r => `<li class="${PLAN && PLAN.id === r.id ? 'cur' : ''}"><button type="button" class="dp-pl" data-load="${r.id}"><b>${esc(r.name)}</b><small>${esc([r.data && r.data.opp_army ? 'vs ' + r.data.opp_army : '', r.data ? `${r.data.me || ''} vs ${r.data.opp || ''} · ${'ABC'[(r.data.v || 1) - 1]}` : '', fmtDate(String(r.updated_at).slice(0, 10))].filter(Boolean).join(' · '))}</small></button><button type="button" class="icon xs" data-pdel="${r.id}" aria-label="${esc(L('Löschen', 'Delete'))}">🗑</button></li>`).join('')}</ul></div>`).join('')}</div>`;
}
async function loadPlan(id) { const r = (PLANS || []).find(x => +x.id === +id); if (!r) return; P = { ...fresh(), ...r.data }; PLAN = { id: r.id, name: r.name }; S.sel = null; S.ruler = []; keep(); draw(); }
async function delPlan(id) { const r = (PLANS || []).find(x => +x.id === +id); if (!r || !await confirmBox(L(`„${r.name}“ löschen?`, `Delete “${r.name}”?`))) return;
  try { await db.remove('dp_plans', { id: r.id }); if (PLAN && PLAN.id === r.id) PLAN = null; PLANS = PLANS.filter(x => x.id !== r.id); toast(L('Gelöscht.', 'Deleted.')); } catch (e) { toast(e.message, true); } draw(); }

// ---------- JPEG: the whole board with the layout, both armies and the current overlays, a title line on top
async function exportJpeg() {
  const css = [...document.styleSheets].flatMap(sh => { try { return [...sh.cssRules]; } catch { return []; } }).filter(r => r.selectorText && /\.dp-/.test(r.selectorText) && !/\.dp-(svg|stage)\b/.test(r.selectorText)).map(r => r.cssText).join('\n');
  const vb0 = S.vb; S.vb = [-1, -1, W + 2, H + 2]; const html = board(); S.vb = vb0;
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
  bindBoard();
  el0.onclick = async e => {
    const q = s => e.target.closest(s);
    if (q('[data-v]')) { P.v = +q('[data-v]').dataset.v; keep(); return draw(); }
    if (q('[data-flip]')) { P.flip = !P.flip; keep(); return draw(); }
    if (q('[data-mode]')) { S.mode = q('[data-mode]').dataset.mode; S.ruler = []; return draw(); }
    if (q('[data-drag]')) { S.unitDrag = q('[data-drag]').dataset.drag === 'unit'; return draw(); }
    if (q('[data-zoom]')) return zoom(+q('[data-zoom]').dataset.zoom);
    if (q('[data-fit]')) { S.vb = [-1, -1, W + 2, H + 2]; return redrawBoard(); }
    if (q('[data-rot]')) { const u = P.units.find(x => x.uid === S.sel?.u); if (!u) return; const d = +q('[data-rot]').dataset.rot;
      const list = S.unitDrag ? u.models.filter(m => m.on) : u.models.filter(m => m.id === S.sel.m); list.forEach(m => { m.rot = ((m.rot || 0) + d + 360) % 360; }); keep(); return redrawBoard(); }
    if (q('[data-imp]')) return importList(q('[data-imp]').dataset.imp);
    if (q('[data-addu]')) return addUnit(q('[data-addu]').dataset.addu);
    if (q('[data-place]')) { S.place = q('[data-place]').dataset.place; S.mode = 'move'; return draw(); }
    if (q('[data-pick]')) { const u = P.units.find(x => x.uid === q('[data-pick]').dataset.pick); if (!u) return; if (!u.models.some(m => m.on)) { S.place = u.uid; return draw(); } S.sel = { u: u.uid, m: u.models.find(m => m.on).id }; return draw(); }
    if (q('[data-off]')) { const u = P.units.find(x => x.uid === q('[data-off]').dataset.off); u.models.forEach(m => { m.on = false; }); if (S.sel?.u === u.uid) S.sel = null; keep(); return draw(); }
    if (q('[data-del]')) { const id = q('[data-del]').dataset.del; P.units = P.units.filter(u => u.uid !== id); if (S.sel?.u === id) S.sel = null; keep(); return draw(); }
    if (q('[data-save]')) return save();
    if (q('[data-saveas]')) return save(true);
    if (q('[data-jpg]')) return exportJpeg().catch(err => { console.error(err); toast(L('Export fehlgeschlagen: ', 'Export failed: ') + (err && err.message || err), true); });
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
    if (t.matches('[data-aura]')) { P.aura = Math.max(1, Math.min(24, +t.value || 6)); keep(); return redrawBoard(); }
  };
}
