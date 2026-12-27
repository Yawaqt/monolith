// List builder (team members): build army lists from the IRONBUILT community dataset (CC BY-SA 4.0; built twice a week into
// assets/data/ib/lb by tools/ib/build.mjs in the list builder's own format – datasheets, points, wargear, detachments, stratagems, enhancements).
// Detachments with Detachment Points, Force Disposition, units with sizes and loadouts, requisition thresholds (1st–2nd / 3rd+ costs),
// unit limits (Battleline / Dedicated Transport double, Epic Heroes 1), enhancements, leaders/support, warlord – checked live.
import { loadList, listHtml } from './lb-view.js?v=202612270235';
import { analyze, diffLists, mhAttacker, mhTarget, toMathhammer, parseList, buildFromImport, ownedOf, gamesOf, record, weaponsOf } from './lb-tools.js?v=202612270235';
import { guessFaction } from './dp-import.js?v=202612270235';
import { crumbs, appHead, abar } from './ui.js?v=202612270235';
import { db, DEMO } from './db.js?v=202612270235';
import { getLang } from './i18n.js?v=202612270235';
import { esc, toast, modal, confirmBox, fmtDate, can } from './core.js?v=202612270235';
import { wargearAbs, loState, loDefault, loCheck, loSlot, loOpt, loPicks, prepEnh, SIZES, DISPOSITIONS, kdcFactions, kdcMerge, kdcKey, catalog, detachments, priced, validate, limitOf, canLead, isLeader, optMax, loadoutLines, exportText, enhList, enhAllowed, dispoName, tierFor, GROUP_ORDER } from './lb-core.js?v=202612270235';

const L = (de, en) => getLang() === 'de' ? de : en;
const cache = new Map();
async function get(key) {
  if (cache.has(key)) return cache.get(key);
  const r = await db.get('lb_data', { key }); const v = r ? r.data : null; if (v) cache.set(key, v); return v;
}
// 40kdc data: static files next to the site, the index says when they were built (used to bust the browser cache)
let KIDX = null;
async function kidx() { if (!KIDX) { const r = await fetch('assets/data/ib/lb/index.json', { cache: 'no-cache' }); if (!r.ok) throw new Error(L('Spieldaten fehlen (IRONBUILT).', 'Game data missing (IRONBUILT).')); KIDX = await r.json(); } return KIDX; }
async function kdoc(id) { const k = 'ib:' + id; if (cache.has(k)) return cache.get(k); const ix = await kidx(); const r = await fetch(`assets/data/ib/lb/${id}.json?b=${encodeURIComponent(ix.built_at)}`); if (!r.ok) return null; const v = await r.json(); cache.set(k, v); return v; }
const GROUP_DE = { 'Epic Hero': 'Epic Heroes', Character: 'Characters', Battleline: 'Battleline', 'Dedicated Transport': 'Dedicated Transports', Other: 'Other Datasheets' };
const uid = () => Math.random().toString(36).slice(2, 9);
const TAG = () => '';
const eyebrow = extra => crumbs(extra ? [['List Builder', '#/listbuilder'], [extra]] : [['List Builder']], TAG());

// ================= overview: saved lists + data status
export async function listbuilder(el, id) {
  if (id && /\/pdf$/.test(id)) return pdfView(el, id.replace(/\/pdf$/, ''));
  if (id && /\/play$/.test(id)) return (await import('./pages-play.js?v=202612261401')).playView(el, id.replace(/\/play$/, ''));
  if (id && id.startsWith('cmp/')) return compareView(el, id.slice(4).split('/'));
  if (id) return editor(el, id);
  el.innerHTML = eyebrow() + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  let lists = [], ix = null, msMeta = null, lyMeta = null, games = [];
  try { [lists, ix, msMeta, lyMeta, games] = await Promise.all([db.list('lb_lists', ['updated_at', 'desc']), kidx().catch(() => null), get('missions'), get('layouts'), db.list('personal_games').catch(() => [])]); } catch (e) { el.innerHTML = eyebrow() + `<p class="err">${esc(e.message)}</p>`; return; }
  const facs = kdcFactions(ix); const fName = k => (facs.find(f => f.key === kdcKey(k)) || {}).name || k;
  const ready = !!ix;
  const ovActs = `<button type="button" class="btn primary" data-new${ready ? '' : ' disabled'}>+ ${esc(L('Neue Liste', 'New list'))}</button><button type="button" class="btn ghost" data-imp${ready ? '' : ' disabled'}>${esc(L('Importieren', 'Import'))}</button>${lists.length > 1 || lists.some(l => ((l.data || {}).vers || []).length) ? `<button type="button" class="btn ghost" data-cmp>${esc(L('Vergleichen', 'Compare'))}</button>` : ''}`;
  el.innerHTML = appHead({ title: 'List Builder', items: [['List Builder']], tag: TAG(), intro: L('Armeelisten nach den Regeln der 11. Edition – Datenblätter, Punkte und Detachments aus dem Community-Datensatz IRONBUILT.', 'Army lists by the 11th edition rules – datasheets, points and detachments from the IRONBUILT community dataset.'), actions: ovActs }) + abar(ready ? `<button type="button" class="pri" data-new>+ ${esc(L('Neue Liste', 'New list'))}</button><button type="button" data-imp>${esc(L('Import', 'Import'))}</button>${lists.length > 1 ? `<button type="button" data-cmp>${esc(L('Vergleich', 'Compare'))}</button>` : ''}` : '') + `<div class="lb-ov">
    ${lists.length ? `<div class="lb-lists">${lists.map(l => { const R = record(gamesOf(games, l.id)); return `<a class="lb-li" href="#/listbuilder/${l.id}"><div><b>${esc(l.name)}</b><span>${esc(fName(l.faction))} · ${esc((SIZES[(l.data || {}).size] || SIZES.strike).label)}${R.n ? ` · ${R.w}–${R.l}–${R.d} (${R.pct}%)` : ''}</span></div><div class="lb-li-r"><b class="num">${l.points}</b><small>${esc(fmtDate(l.updated_at))}</small></div></a>`; }).join('')}</div>`
      : `<div class="empty">${esc(ready ? L('Noch keine Listen. Leg die erste an.', 'No lists yet. Create the first one.') : L('Noch keine Spieldaten.', 'No game data yet.'))}</div>`}
    <section class="lb-sync"><h2>${esc(L('Spieldaten', 'Game data'))}</h2>
      <div class="lb-sync-g">
        <div class="lb-src"><b>IRONBUILT</b><span>${esc(L('Alle Spieldaten: Datenblätter, Punkte, Ausrüstung, Detachments, Stratagems, Enhancements, Verbündete, Legends, Titanen', 'All game data: datasheets, points, wargear, detachments, stratagems, enhancements, allies, Legends, Titans'))}</span>
          <small>${ix ? esc(L(`${ix.title || ''} · ${ix.version} · ${ix.factions.length} Armeen · gebaut ${fmtDate(ix.built_at.slice(0, 10))}`, `${ix.title || ''} · ${ix.version} · ${ix.factions.length} armies · built ${fmtDate(ix.built_at.slice(0, 10))}`)) : esc(L('nicht gefunden', 'not found'))} · <a href="https://github.com/IRONBUILT-LLC/ironbuilt-data" target="_blank" rel="noopener">CC BY-SA 4.0</a></small>
          <a class="btn ghost sm" href="https://github.com/Yawaqt/monolith/actions/workflows/kdc.yml" target="_blank" rel="noopener">${esc(L('Jetzt aktualisieren ↗', 'Update now ↗'))}</a></div>
        <div class="lb-src"><b>Mission Deck 2026-27</b><span>${esc(L('Kartentexte für den Missions-Tracker', 'Card texts for the mission tracker'))}</span>
          <small>${msMeta ? esc(L(`${Object.keys(msMeta.pm || {}).length} Primary · ${Object.keys(msMeta.sm || {}).length} Secondary · geladen ${fmtDate(String(msMeta.synced_at || "").slice(0, 10))}`, `${Object.keys(msMeta.pm || {}).length} primary · ${Object.keys(msMeta.sm || {}).length} secondary · loaded ${fmtDate(String(msMeta.synced_at || "").slice(0, 10))}`)) : esc(L('noch nicht geladen', 'not loaded yet'))}</small>
          <button type="button" class="btn ghost sm" data-sync="missions">${esc(L('Aktualisieren', 'Update'))}</button></div>
        <div class="lb-src"><b>${esc(L('Terrain-Layouts', 'Terrain layouts'))}</b><span>GDM 2026 · Battlemaster</span>
          <small>${lyMeta ? esc(L(`${Object.keys(lyMeta.pairs || {}).length} Matchups · geladen ${fmtDate(String(lyMeta.synced_at || "").slice(0, 10))}`, `${Object.keys(lyMeta.pairs || {}).length} matchups · loaded ${fmtDate(String(lyMeta.synced_at || "").slice(0, 10))}`)) : esc(L('noch nicht geladen', 'not loaded yet'))}</small>
          <button type="button" class="btn ghost sm" data-sync="layouts">${esc(L('Aktualisieren', 'Update'))}</button></div>
      </div>
      <p class="small">${esc(L('Alles wird außerdem automatisch aktualisiert (Spieldaten Montag und Donnerstag, Missionen und Layouts Montag in der Früh).', 'Everything is also updated automatically (game data Monday and Thursday, missions and layouts Monday morning).'))}</p>
      <p class="mute small">${esc(L('Spieldaten:', 'Game data:'))} <a href="https://github.com/IRONBUILT-LLC/ironbuilt-data" target="_blank" rel="noopener">IRONBUILT community datasets</a>, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a> – ${esc(L('für den List Builder umformatiert; inoffiziell, von der Community gepflegt. Warhammer 40,000 © Games Workshop.', 'reformatted for the list builder; unofficial, community maintained. Warhammer 40,000 © Games Workshop.'))}</p></section></div>`;
  if (!can('admin')) el.querySelectorAll('[data-sync], .lb-src a.btn').forEach(x => x.remove()); // updating the game data stays with the admins
  try { if (ready && sessionStorage.getItem('monolith.lb.new')) { sessionStorage.removeItem('monolith.lb.new'); setTimeout(() => el.querySelector('[data-new]')?.click(), 0); } } catch (_) {}
  el.onclick = async e => {
    const s = e.target.closest('[data-sync]');
    if (s) { if (DEMO) return toast(L('In der Demo nicht verfügbar.', 'Not available in the demo.'), true);
      s.disabled = true; const old = s.textContent; s.textContent = L('Lädt … (bis zu 1 Min.)', 'Loading … (up to 1 min)');
      try { const r = await db.fn('lb-sync', { source: s.dataset.sync }); cache.clear();
        toast(s.dataset.sync === 'layouts' ? L(`Layouts: ${r.layouts.matchups} Matchups aktualisiert`, `Layouts: ${r.layouts.matchups} matchups updated`) : s.dataset.sync === 'missions' ? L(`Mission Deck: ${r.missions.primary} Primary, ${r.missions.secondary} Secondary`, `Mission deck: ${r.missions.primary} primary, ${r.missions.secondary} secondary`) : s.dataset.sync === 'mfm' ? L(`MFM: ${r.mfm.factions} Fraktionen aktualisiert`, `MFM: ${r.mfm.factions} factions updated`) : L(`Wahapedia: ${r.wahapedia.datasheets} Datenblätter aktualisiert`, `Wahapedia: ${r.wahapedia.datasheets} datasheets updated`));
        return listbuilder(el); } catch (err) { toast(err.message, true); s.disabled = false; s.textContent = old; } return; }
    if (e.target.closest('[data-imp]')) return importDlg(facs);
    if (e.target.closest('[data-cmp]')) { const opts = lists.flatMap(l => [[String(l.id), `${l.name} · ${l.points}`], ...((l.data || {}).vers || []).map((x, i) => [`${l.id}v${i}`, `${l.name} – ${x.label || 'Version'} (${fmtDate(String(x.at).slice(0, 10))}) · ${x.pts}`])]);
      const sel = (n, d) => `<select name="${n}">${opts.map(([k, t]) => `<option value="${k}"${k === d ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
      const v = await modal(L('Listen vergleichen', 'Compare lists'), `<label>A ${sel('a', opts[0][0])}</label><label>B ${sel('b', (opts[1] || opts[0])[0])}</label>`, { submit: L('Vergleichen', 'Compare') });
      if (v) location.hash = `#/listbuilder/cmp/${v.a}/${v.b}`; return; }
    if (e.target.closest('[data-new]')) {
      const v = await modal(L('Neue Liste', 'New list'), `<label>${esc(L('Name', 'Name'))}<input name="name" required maxlength="80" value="${esc(L('Neue Liste', 'New list'))}"></label>
        <label>${esc(L('Fraktion', 'Faction'))}<select name="faction" required><option value="">–</option>${facs.map(f => `<option value="${esc(f.key)}">${esc(f.name)}</option>`).join('')}</select></label>
        <label>${esc(L('Spielgröße', 'Battle size'))}<select name="size">${Object.entries(SIZES).map(([k, s]) => `<option value="${k}"${k === 'strike' ? ' selected' : ''}>${esc(s.label)} (${s.pts})</option>`).join('')}</select></label>`, { submit: L('Anlegen', 'Create') });
      if (!v || !v.faction) return;
      try { const row = await db.insert('lb_lists', { name: v.name.trim() || 'Liste', faction: v.faction, points: 0, data: { size: v.size, dets: [], fd: '', units: [] } }); location.hash = '#/listbuilder/' + row.id; } catch (err) { toast(err.message, true); }
    }
  };
}

// ================= import (GW app, NewRecruit, ListForge text, NewRecruit JSON)
async function importDlg(facs) {
  const v = await modal(L('Liste importieren', 'Import list'), `<label>${esc(L('Liste einfügen – GW App („Teilen → Text kopieren“), NewRecruit oder ListForge („Export → Text“), auch NewRecruit-JSON', 'Paste a list – GW app (“Share → copy text”), NewRecruit or ListForge (“Export → text”), NewRecruit JSON too'))}<textarea name="txt" rows="10" required placeholder="Drukhari&#10;Strike Force (2000 Points)&#10;Realspace Raiders&#10;&#10;Archon (85 Points)&#10;  • Warlord&#10;  • 1x Huskblade"></textarea></label>
    <label>${esc(L('Fraktion', 'Faction'))}<select name="f"><option value="">${esc(L('automatisch erkennen', 'detect automatically'))}</option>${facs.map(f => `<option value="${esc(f.key)}">${esc(f.name)}</option>`).join('')}</select></label>
    <label>${esc(L('Name', 'Name'))}<input name="name" maxlength="80" placeholder="${esc(L('aus der Liste', 'from the list'))}"></label>
    <p class="mute small">${esc(L('Übernommen werden Detachments, Disposition, Einheiten mit Größe und Ausrüstung, Enhancements und Warlord. Was nicht erkannt wird, wird danach angezeigt. Leader bitte im Listbuilder anschließen.', 'Detachments, disposition, units with size and wargear, enhancements and warlord are taken over. Anything not recognised is shown afterwards. Please attach leaders in the list builder.'))}</p>`, { submit: L('Importieren', 'Import'), wide: true, onOpen: f => {
      const ta = f.querySelector('[name=txt]'); ta.addEventListener('input', () => { const g = guessFaction(ta.value, facs); if (g && !f.querySelector('[name=f]').dataset.set) f.querySelector('[name=f]').value = g; });
      f.querySelector('[name=f]').addEventListener('change', e => { e.target.dataset.set = '1'; }); } });
  if (!v) return; const P = parseList(v.txt); if (!P.units.length) return toast(L('In der Liste wurden keine Einheiten erkannt.', 'No units found in the list.'), true);
  const fk = v.f || guessFaction(v.txt, facs); if (!fk) return toast(L('Fraktion nicht erkannt – bitte auswählen.', 'Faction not detected – please choose it.'), true);
  try { const ctx = await loadList({ faction: fk, name: '', data: {} }); const { list, miss } = buildFromImport(P, ctx.cat, ctx.dets, { size: P.size || 'strike' });
    const name = (String(v.name || '').trim() || P.title || L('Importierte Liste', 'Imported list')).slice(0, 80);
    const pts = validate(list, ctx.cat, ctx.dets).pts; const row = await db.insert('lb_lists', { name, faction: fk, points: pts, data: list });
    location.hash = '#/listbuilder/' + row.id;
    if (miss.length) setTimeout(() => modal(L('Import: nicht übernommen', 'Import: not taken over'), `<p>${esc(L(`${list.units.length} Einheiten übernommen. Nicht erkannt:`, `${list.units.length} units taken over. Not recognised:`))}</p><ul>${miss.map(m => `<li>${esc(m)}</li>`).join('')}</ul>`, { submit: 'OK', single: true }), 400);
    else toast(L(`${list.units.length} Einheiten übernommen`, `${list.units.length} units taken over`));
  } catch (err) { toast(err.message, true); }
}

// ================= compare two lists (or saved versions: "12v0")
async function compareView(el, ids) {
  el.innerHTML = eyebrow(L('Vergleich', 'Compare')) + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  try {
    const one = async k => { const m = String(k || '').match(/^(\d+)(?:v(\d+))?$/); if (!m) throw new Error(L('Ungültiger Vergleich.', 'Invalid comparison.')); const row = await db.get('lb_lists', { id: +m[1] }); if (!row) throw new Error(L('Liste nicht gefunden.', 'List not found.'));
      if (m[2] == null) return { ...(await loadList(row)), label: row.name, href: '#/listbuilder/' + row.id };
      const x = ((row.data || {}).vers || [])[+m[2]]; if (!x) throw new Error(L('Version nicht gefunden.', 'Version not found.')); const { label, at, pts, ...data } = x;
      return { ...(await loadList({ ...row, data })), label: `${row.name} – ${label || 'Version'} (${fmtDate(String(at).slice(0, 10))})`, href: '#/listbuilder/' + row.id }; };
    const A = await one(ids[0]); const B = await one(ids[1]);
    const D = diffLists(A.v.rows, B.v.rows); const aA = analyze(A.v.rows), aB = analyze(B.v.rows);
    const S = x => SIZES[x.list.size] || SIZES.strike;
    const cell = x => !x ? '–' : `${x.n > 1 ? x.n + '× ' : ''}${x.sizes.some(z => z > 1) ? `(${x.sizes.join(', ')}) ` : ''}<b class="num">${x.pts}</b>`;
    const d = (a, b) => { const n = b - a; return n ? `<small class="${n > 0 ? 'up' : 'dn'}">${n > 0 ? '+' : ''}${n}</small>` : ''; };
    const row = (k, a, b) => `<tr><th>${esc(k)}</th><td class="num">${a}</td><td class="num">${b} ${d(a, b)}</td></tr>`;
    const tag = { add: L('neu', 'new'), del: L('weg', 'gone'), chg: L('geändert', 'changed'), same: '' };
    el.innerHTML = eyebrow(L('Vergleich', 'Compare')) + `<div class="lb-cmp">
      <div class="lb-cmp-h"><a href="${A.href}" class="lb-cmp-a"><small>A</small><b>${esc(A.label)}</b><span>${esc(A.fac.name)} · ${A.v.pts}/${S(A).pts}</span><span class="mute">${esc(A.list.dets.join(', ') || '–')} · ${esc(A.list.fd || '–')}</span></a>
        <a href="${B.href}" class="lb-cmp-a"><small>B</small><b>${esc(B.label)}</b><span>${esc(B.fac.name)} · ${B.v.pts}/${S(B).pts}</span><span class="mute">${esc(B.list.dets.join(', ') || '–')} · ${esc(B.list.fd || '–')}</span></a></div>
      <section class="lb-card"><h2>${esc(L('Einheiten', 'Units'))}</h2><div class="scroll"><table class="lb-cmp-t"><thead><tr><th></th><th>A</th><th>B</th></tr></thead><tbody>${D.map(x => `<tr class="${x.st}"><th>${esc(x.name)}${tag[x.st] ? ` <small class="lb-cmp-s">${esc(tag[x.st])}</small>` : ''}</th><td>${cell(x.a)}</td><td>${cell(x.b)}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="lb-card"><h2>${esc(L('Kennzahlen', 'Key numbers'))}</h2><table class="lb-cmp-t"><thead><tr><th></th><th>A</th><th>B</th></tr></thead><tbody>
        ${row(L('Punkte', 'Points'), A.v.pts, B.v.pts)}${row(L('Einheiten', 'Units'), aA.units, aB.units)}${row(L('Aktivierungen', 'Activations'), aA.act, aB.act)}${row(L('Modelle', 'Models'), aA.models, aB.models)}${row(L('Lebenspunkte', 'Wounds'), aA.wounds, aB.wounds)}${row('OC', aA.oc, aB.oc)}
        ${row(L('Schüsse Ø', 'Shots avg'), aA.shots, aB.shots)}${row(L('Nahkampf-Attacken Ø', 'Melee attacks avg'), aA.melee, aB.melee)}${row(L('Anti-Vehicle-Waffen', 'Anti-Vehicle weapons'), aA.at, aB.at)}${row(L('Anti-Infantry-Waffen', 'Anti-Infantry weapons'), aA.ai, aB.ai)}${row(L('Transportplätze', 'Transport capacity'), aA.cap, aB.cap)}
        ${row('Enhancements', A.v.nEnh, B.v.nEnh)}</tbody></table></section></div>`;
  } catch (e) { el.innerHTML = eyebrow() + `<p class="err">${esc(e.message)}</p>`; }
}

// ================= editor
// phone-sized document of the list (all units with datasheets, rules, stratagems last) – saved as PDF with the browser
async function pdfView(el, id) {
  el.innerHTML = eyebrow('PDF') + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  try { const row = await db.get('lb_lists', { id: +id }); if (!row) throw new Error(L('Liste nicht gefunden.', 'List not found.'));
    const ctx = await loadList(row); document.body.classList.add('lv-print-page');
    el.innerHTML = `<div class="lv-bar no-print"><a class="btn ghost sm" href="#/listbuilder/${row.id}">← ${esc(L('Zur Liste', 'Back to the list'))}</a><button type="button" class="btn primary sm" data-print>${esc(L('Als PDF speichern / drucken', 'Save as PDF / print'))}</button><small class="mute">${esc(L('Im Druckdialog „Als PDF speichern“ wählen. Das Seitenformat ist fürs Handy gemacht.', 'Choose “Save as PDF” in the print dialog. The page size is made for phones.'))}</small></div>` + listHtml(ctx);
    el.onclick = e => { if (e.target.closest('[data-print]')) { const t = document.title; document.title = row.name; window.print(); setTimeout(() => { document.title = t; }, 1000); } };
    const off = () => { if (!location.hash.endsWith('/pdf')) { document.body.classList.remove('lv-print-page'); removeEventListener('hashchange', off); } }; addEventListener('hashchange', off);
  } catch (e) { el.innerHTML = eyebrow() + `<p class="err">${esc(e.message)}</p>`; }
}
let ED = null; // { row, list, fac, cat, dets, open:Set, pick:boolean, q:'' }
async function editor(el, id) {
  el.innerHTML = eyebrow('…') + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  try {
    const row = await db.get('lb_lists', { id: +id }); if (!row) { el.innerHTML = eyebrow() + `<div class="empty">${esc(L('Liste nicht gefunden.', 'List not found.'))}</div>`; return; }
    const ix = await kidx();
    const fac = kdcFactions(ix).find(f => f.key === kdcKey(row.faction)); if (!fac) throw new Error(L(`Die Fraktion „${row.faction}“ gibt es in den Spieldaten nicht.`, `Faction “${row.faction}” is not in the game data.`));
    const [own, par] = await Promise.all([kdoc(fac.kdc), fac.parent ? kdoc(fac.parent) : null]);
    const wh = kdcMerge(fac, own, par, ix);
    const list = { size: 'strike', dets: [], fd: '', units: [], ...(row.data || {}), name: row.name };
    ED = { row, list, fac, wh, rules: (own && own.rules && own.rules.length ? own.rules : par && par.rules) || [], mfm: null, par: null, cat: [], dets: detachments(wh, null, null), open: new Set(), pick: false, q: '', tab: 'army', view: ED && ED.row && ED.row.id === row.id ? ED.view : 'role', pf: new Set(), pmax: '', tpl: [], coll: null, games: [] };
    ED.cat = catalog(fac, wh, null, null, { legends: !!list.legends }); prepEnh(ED.dets, ED.cat);
    // extras: unit templates, the member's collection, games played with this list – none of them is needed to edit
    const [tpl, col, gm] = await Promise.all([db.list('lb_templates').catch(() => []), db.list('collections').catch(() => []), db.list('personal_games', ['played_on', 'desc']).catch(() => [])]);
    ED.tpl = (tpl || []).filter(t => t.faction === row.faction); ED.coll = col && col[0] && col[0].data && (col[0].data.items || []).length ? ownedOf(col[0].data.items, null, ED.cat) : null; ED.games = gm || [];
  } catch (e) { el.innerHTML = eyebrow() + `<p class="err">${esc(e.message)}</p>`; return; }
  render(el); bind(el);
}
let saveT = null;
function save() {
  clearTimeout(saveT); const { row, list } = ED;
  saveT = setTimeout(async () => { const v = validate(list, ED.cat, ED.dets); const { name, ...data } = list;
    try { await db.update('lb_lists', { id: row.id }, { name: name.trim() || 'Liste', points: v.pts, data, updated_at: new Date().toISOString() }); } catch (e) { toast(L('Speichern fehlgeschlagen: ', 'Save failed: ') + e.message, true); } }, 600);
}
async function flush() { const { row, list } = ED; const v = validate(list, ED.cat, ED.dets); const { name, ...data } = list; try { await db.update('lb_lists', { id: row.id }, { name: name.trim() || 'Liste', points: v.pts, data, updated_at: new Date().toISOString() }); } catch (_) {} }
const keepY = el => { const y = scrollY; const pk = el.querySelector('.lb-pick-list'); const py = pk ? pk.scrollTop : 0; render(el); scrollTo(0, y); const pk2 = el.querySelector('.lb-pick-list'); if (pk2) pk2.scrollTop = py; };

function render(el) {
  const { list, fac, cat, dets } = ED; const S = SIZES[list.size] || SIZES.strike;
  const v = validate(list, cat, dets); const errs = v.msgs.filter(m => m.lvl === 'err');
  const pct = Math.min(100, Math.round(v.pts / S.pts * 100));
  const hdr = document.querySelector('.top'); if (hdr) el.style.setProperty('--hdr', hdr.offsetHeight + 'px');
  document.body.classList.toggle('lb-noscroll', ED.pick && innerWidth <= 1000);
  el.innerHTML = eyebrow(list.name) + `<div class="lbx${ED.pick ? ' picking' : ''}">
    <header class="lb-top"><div class="lb-top-l"><input class="lb-name" data-name value="${esc(list.name)}" maxlength="80" aria-label="${esc(L('Listenname', 'List name'))}"><span class="lb-fac">${esc(fac.name)} · ${esc(S.label)}</span></div>
      <div class="lb-top-r"><div class="lb-pts${v.pts > S.pts ? ' over' : ''}"><b class="num">${v.pts}</b><small>/ ${S.pts}</small></div>
        <button type="button" class="lb-state ${errs.length ? 'bad' : 'ok'}" data-goto="check">${errs.length ? `${errs.length} ${esc(L(errs.length === 1 ? 'Problem' : 'Probleme', errs.length === 1 ? 'issue' : 'issues'))}` : esc(L('✓ Gültig', '✓ Legal'))}</button></div>
      <span class="lb-bar${v.pts > S.pts ? ' over' : ''}"><i style="width:${pct}%"></i></span>
      <div class="lb-sum">${(() => { const chosen = ED.dets.filter(d => list.dets.includes(d.n)); const nEnh = v.rows.filter(r => r.enh).length; const wl = v.rows.find(r => r.u.warlord);
        return [[L('Detachments', 'Detachments'), `${v.dp}/${S.dp} DP`, v.dp > S.dp], [L('Einheiten', 'Units'), String(v.rows.length)], ['Enhancements', String(nEnh)], ['Disposition', list.fd || '–', !list.fd], ['Warlord', wl && wl.c ? wl.c.name : '–', !wl], [L('Frei', 'Left'), `${S.pts - v.pts}`, v.pts > S.pts]]
          .map(([k, val, bad]) => `<span class="lb-chip${bad ? ' bad' : ''}"><small>${esc(k)}</small><b>${esc(val)}</b></span>`).join('') + (chosen.length ? '' : ''); })()}</div></header>
    <div class="lb-grid"><main class="lb-main">${army(v, S)}${rulesCard(v)}${units(v, S)}${check(v)}${analysis(v)}${gamesCard()}
      <section class="lb-card lb-acts" id="lb-acts"><a class="btn primary" href="#/listbuilder/${ED.row.id}/play">▶ ${esc(L('Spielmodus', 'Game mode'))}</a><a class="btn ghost" href="#/listbuilder/${ED.row.id}/pdf">${esc(L('PDF mit Datenblättern', 'PDF with datasheets'))}</a>${can('app:deploy') ? `<button type="button" class="btn ghost" data-deploy>${esc(L('Im Deployment-Planer aufstellen', 'Deploy in the planner'))}</button>` : ''}${can('app:matchup') ? `<button type="button" class="btn ghost" data-matchup>${esc(L('Im Matchup testen', 'Test in Matchup'))}</button>` : ''}<button type="button" class="btn ghost" data-export>${esc(L('Liste exportieren', 'Export list'))}</button><button type="button" class="btn ghost" data-ys title="${esc(L('Code für Tabletop Simulator', 'Code for Tabletop Simulator'))}">Yellowscribe (TTS)</button><button type="button" class="btn ghost" data-copy>${esc(L('Kopieren', 'Copy'))}</button><button type="button" class="btn ghost" data-dup>${esc(L('Duplizieren', 'Duplicate'))}</button><button type="button" class="btn ghost" data-vsave>${esc(L('Version sichern', 'Save version'))}</button><button type="button" class="btn ghost danger-text" data-del>${esc(L('Liste löschen', 'Delete list'))}</button>
        ${(ED.list.vers || []).length ? `<details class="lb-vers"><summary>${esc(L('Gesicherte Versionen', 'Saved versions'))} <small class="mute">${ED.list.vers.length}</small></summary>${ED.list.vers.map((x, i) => `<div class="lb-ver"><span><b>${esc(x.label || L('Version', 'Version'))}</b> <small class="mute">${esc(fmtDate(String(x.at).slice(0, 10)))} · ${x.pts} ${esc(L('Pkt', 'pts'))}</small></span><a class="btn ghost sm" href="#/listbuilder/cmp/${ED.row.id}v${i}/${ED.row.id}">${esc(L('Vergleichen', 'Compare'))}</a><button type="button" class="btn ghost sm" data-vrest="${i}">${esc(L('Wiederherstellen', 'Restore'))}</button><button type="button" class="icon xs" data-vdel="${i}" aria-label="${esc(L('Löschen', 'Delete'))}">✕</button></div>`).join('')}</details>` : ''}</section></main>
      <aside class="lb-pick">${picker(v, S)}</aside></div>
    <button type="button" class="lb-fab" data-pick>+ ${esc(L('Einheit', 'Unit'))}</button></div>` + (ED.pick ? abar('') : abar(`<button type="button" class="pri" data-pick>+ ${esc(L('Einheit', 'Unit'))}</button><button type="button" class="${errs.length ? 'bad' : 'ok'}" data-goto="check">${errs.length ? `${errs.length} ${esc(L('Probleme', 'issues'))}` : '✓ ' + esc(L('Gültig', 'Legal'))}</button><a href="#/listbuilder/${ED.row.id}/play">▶ ${esc(L('Spielen', 'Play'))}</a><button type="button" data-goto="acts">${esc(L('Mehr', 'More'))}</button>`));
}

// ---------- army: size, detachments (DP), force disposition
function army(v, S) {
  const { list, dets } = ED; const chosen = dets.filter(d => list.dets.includes(d.n));
  const avail = new Set(chosen.flatMap(d => d.fd.map(dispoName)));
  const dpLeft = S.dp - v.dp;
  return `<section class="lb-card"><h2>${esc(L('Armee', 'Army'))}</h2>
    <div class="seg lb-size" role="group">${Object.entries(SIZES).map(([k, s]) => `<button type="button" data-size="${k}" aria-pressed="${list.size === k}">${esc(s.label)} <small>${s.pts}</small></button>`).join('')}</div>
    <div class="lb-sub"><span>Detachments</span><b class="num${v.dp > S.dp ? ' bad' : ''}">${v.dp}/${S.dp} DP</b>${chosen.length ? `<button type="button" class="btn ghost sm" data-detopen>${esc(ED.detOpen ? L('Fertig', 'Done') : L('+ Detachment wählen', '+ Choose detachment'))}</button>` : ''}</div>
    ${chosen.length ? `<div class="lb-chosen">${chosen.map(d => `<div class="lb-cd"><div class="lb-cd-h"><b>${esc(d.name)}</b><span class="num">${d.dp} DP</span><button type="button" class="icon xs" data-det="${esc(d.n)}" aria-label="${esc(L('Entfernen', 'Remove'))}">✕</button></div><div class="lb-cd-f">${d.fd.map(f => `<span class="lb-fdp">${esc(dispoName(f))}</span>`).join('')}${d.u ? ` <em>Unique: ${esc([].concat(d.u).map(dispoName).join(', '))}</em>` : ''}</div>${(d.rule || [])[0] ? `<p class="lb-cd-r"><b>${esc(d.rule[0][0])}</b> · ${esc(String(d.rule[0][1] || '').slice(0, 150))}${String(d.rule[0][1] || '').length > 150 ? '…' : ''}</p>` : ''}</div>`).join('')}</div>` : ''}
    <div class="lb-dets"${chosen.length && !ED.detOpen ? ' hidden' : ''}>${dets.filter(d => !list.dets.includes(d.n)).map(d => { const on = list.dets.includes(d.n); const block = !on && (d.dp > dpLeft && !(list.size === 'incursion' && !chosen.length && d.dp === 3)) ; const tg = [].concat(d.u || []); const tag = !on && tg.length && chosen.some(c => [].concat(c.u || []).some(x => tg.includes(x)));
      return `<button type="button" class="lb-det${on ? ' on' : ''}${block || tag ? ' dim' : ''}" data-det="${esc(d.n)}" aria-pressed="${on}"><span class="lb-det-h"><b>${esc(d.name)}</b><i class="num">${d.dp} DP</i></span><span class="lb-det-f">${d.fd.map(f => esc(dispoName(f))).join(' · ')}${d.u ? ` · <em>Unique: ${esc([].concat(d.u).map(dispoName).join(', '))}</em>` : ''}</span>${d.e.length ? `<span class="lb-det-e">${d.e.map(e => esc(e.n) + ` ${e.pts}`).join(' · ')}</span>` : ''}</button>`; }).join('') || `<p class="mute">${esc(L('Keine Detachments in den Daten.', 'No detachments in the data.'))}</p>`}</div>
    <div class="lb-sub"><span>Force Disposition</span></div>
    <div class="lb-fd">${DISPOSITIONS.map(f => `<button type="button" data-fd="${esc(f)}" aria-pressed="${list.fd === f}"${avail.has(f) ? '' : ' disabled'}>${esc(f)}</button>`).join('')}</div>
    ${!avail.size ? `<p class="mute small">${esc(L('Die Dispositionen kommen von den gewählten Detachments.', 'Dispositions come from the chosen detachments.'))}</p>` : ''}</section>`;
}

// ---------- rules, always readable: army rule, rules of the chosen detachments (open), their stratagems and enhancements
function rulesCard(v) {
  const chosen = ED.dets.filter(d => ED.list.dets.includes(d.n));
  const para = tx => esc(tx || '').replace(/\n+/g, '<br>');
  const ar = (ED.rules || []).map(([n, tx, parts]) => { const who = armyRuleUnits(v, n, tx);
    return `<div class="lb-rl"><b>${esc(n)}</b><p>${para(tx)}</p></div>${(parts || []).length ? `<ul class="lb-parts">${parts.map(([pn, pd]) => { const trig = /^trigger:/i.test(pd); const ok = trig ? partUnits(who, pd) : null;
      const spec = partSpecials(v, pn);
      return `<li><b>${esc(pn)}</b><p>${para(pd)}</p>${spec.length ? `<p class="lb-spec">★ ${spec.map(([u, a]) => `${esc(u)} <small>(${esc(a)})</small>`).join(', ')}</p>` : ''}${ok ? `<p class="lb-use${ok.length ? '' : ' none'}">${ok.length ? `${esc(L('Nutzbar mit', 'Usable by'))}: ${esc(ok.join(', '))}` : esc(L('Keine Einheit in der Liste kann das nutzen.', 'No unit in the list can use this.'))}</p>` : ''}</li>`; }).join('')}</ul>` : ''}`; }).join('');
  const det = chosen.map(d => `<div class="lb-rd"><h3>${esc(d.name)} <small class="mute">Detachment</small></h3>${(d.rule || []).map(([n, tx]) => `<div class="lb-rl"><b>${esc(n)}</b>${tx ? `<p>${para(tx)}</p>` : ''}</div>`).join('')}
    ${(d.st || []).length ? `<details class="lb-ds"><summary>Stratagems <small class="mute">${d.st.length}</small></summary><ul class="lb-ab">${d.st.map(x => `<li><b>${esc(x[0])}</b> · ${esc(x[2])} CP · <small class="mute">${esc(x[1])}</small><br><small><b>${esc(L('Wann', 'When'))}:</b> ${esc(x[3])}<br><b>${esc(L('Ziel', 'Target'))}:</b> ${esc(x[4])}<br><b>${esc(L('Effekt', 'Effect'))}:</b> ${esc(x[5])}</small></li>`).join('')}</ul></details>` : ''}
    ${d.e.length ? `<details class="lb-ds"><summary>Enhancements <small class="mute">${d.e.length}</small></summary><ul class="lb-ab">${d.e.map(e => `<li><b>${esc(e.n)}</b> · ${e.pts} ${esc(L('Pkt', 'pts'))}${e.tx ? ' – ' + esc(e.tx) : ''}</li>`).join('')}</ul></details>` : ''}</div>`).join('');
  if (!ar && !det) return '';
  return `<section class="lb-card lb-rules" id="lb-rules"><details${ED.rulesShut ? '' : ' open'} data-rulesopen><summary><h2>${esc(L('Regeln', 'Rules'))}</h2><small class="mute">${esc([(ED.rules || []).length ? 'Army Rule' : '', chosen.length ? chosen.map(d => d.name).join(', ') : L('kein Detachment gewählt', 'no detachment chosen')].filter(Boolean).join(' · '))}</small></summary>
    ${ar ? `<div class="lb-rd"><h3>${esc(ED.fac.name)} <small class="mute">Army Rule</small></h3>${ar}</div>` : ''}${det}</details></section>`;
}
// units of the list that have the army rule as an ability (e.g. "Battle Focus"), and which of them a part allows
function armyRuleUnits(v, name, text) {
  const n = String(name || '').toLowerCase(); const seen = new Map();
  // the datasheets often do not list the faction ability, so units with the faction the rule names ("If your Army Faction is ASURYANI") count too
  const fk = (String(text || '').match(/[Aa]rmy [Ff]action is ([A-Z][A-Z' -]+[A-Z])\b/) || [])[1];
  const hasIt = c => (c.ds.ab || []).some(a => String(a[0]).toLowerCase() === n) || (fk && (c.ds.fk || []).some(f => f.toLowerCase() === fk.toLowerCase()));
  for (const r of v.rows) { const c = r.c; if (!c || !c.ds || !hasIt(c)) continue; if (!seen.has(c.key)) seen.set(c.key, { c, k: 0 }); seen.get(c.key).k++; }
  return [...seen.values()];
}
// unit abilities that change a part ("Fleet of Foot: … Fade Back without spending a token")
function partSpecials(v, part) {
  const out = new Map(); const re = new RegExp('\\b' + String(part).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
  for (const r of v.rows) { const c = r.c; if (!c || !c.ds) continue; for (const a of c.ds.ab || []) if (a[2] && re.test(a[2]) && !out.has(c.name)) out.set(c.name, a[0]); }
  return [...out];
}
function partUnits(who, text) {
  const only = String(text).match(/eligible ([A-Z][A-Z -]+[A-Z]) unit/); const excl = String(text).match(/\(excluding ([A-Z][A-Z -]+[A-Z]) units?\)/);
  const has = (c, kw) => (c.ds.kw || []).some(k => k.toLowerCase() === kw.toLowerCase());
  return who.filter(({ c }) => (!only || has(c, only[1])) && (!excl || !has(c, excl[1]))).map(({ c, k }) => k > 1 ? `${c.name} ×${k}` : c.name);
}
// datasheet without adding the unit (picker "i")
function dsPreview(key) {
  const c = ED.cat.find(x => x.key === key); if (!c || !c.ds) return;
  const pts = (c.tiers[0] || { z: [] }).z.map(z => `${z[0]} ${z[0] === 1 ? L('Modell', 'model') : L('Modelle', 'models')}: ${z[1]}`).join(' · ');
  modal(c.name, `${pts ? `<p class="mute small">${esc(pts)} ${esc(L('Pkt', 'pts'))}</p>` : ''}<div class="lb-dsv">${sheet(c.ds, c, null)}</div>`, { submit: L('Hinzufügen', 'Add'), wide: true }).then(ok => { if (ok) document.querySelector(`.lb-pick [data-add="${CSS.escape(key)}"]`)?.click(); });
}

// ---------- roster: by role (default) or by own groups ("Raider + Wyches + Succubus"); order by ↑↓ or dragging
function units(v, S) {
  const rows = v.rows; if (!rows.length) return `<section class="lb-card"><h2>${esc(L('Einheiten', 'Units'))}</h2><div class="empty">${esc(L('Noch keine Einheiten – rechts bzw. mit „+ Einheit“ hinzufügen.', 'No units yet – add them on the right or with “+ Unit”.'))}</div></section>`;
  const attached = r => r.u.lead && rows.some(x => x.u.uid === r.u.lead);
  const withGuests = rs => rs.flatMap(r => [unitCard(r, v, S), ...rows.filter(x => x.u.lead === r.u.uid).map(g => unitCard(g, v, S, true))]).join('');
  const sum = rs => rs.reduce((a, r) => a + (r.pts || 0) + rows.filter(x => x.u.lead === r.u.uid).reduce((b, x) => b + (x.pts || 0), 0), 0);
  const groups = viewGroups(rows);
  const tags = [...new Set(ED.list.units.map(u => u.tag).filter(Boolean))];
  return `<section class="lb-card" id="lb-units"><div class="lb-uh"><h2>${esc(L('Einheiten', 'Units'))} <small class="mute">${rows.length}</small></h2>
      <div class="seg lb-view" role="group"><button type="button" data-view="role" aria-pressed="${ED.view !== 'grp'}">${esc(L('Nach Rolle', 'By role'))}</button><button type="button" data-view="grp" aria-pressed="${ED.view === 'grp'}">${esc(L('Eigene Gruppen', 'Own groups'))}</button></div></div>
    ${ED.view === 'grp' && !tags.length ? `<p class="mute small">${esc(L('Gruppen legst du in einer Einheit unter „Gruppe“ an, z. B. „Raider 1“ für Transporter und Insassen.', 'Create groups in a unit under “Group”, e.g. “Raider 1” for a transport and its passengers.'))}</p>` : ''}
    ${groups.map(([g, label, rs]) => rs.length ? `<div class="lb-g" data-g="${esc(g)}"><h3><span>${esc(label)} <small>${rs.length}</small></span><span class="num">${sum(rs)}</span></h3>${withGuests(rs)}</div>` : '').join('')}
    <datalist id="lb-tags">${tags.map(t => `<option value="${esc(t)}">`).join('')}</datalist></section>`;
}
// top-level rows (attached leaders go with their unit) in display groups: [key, label, rows]
function viewGroups(rows) {
  const top = rows.filter(r => !(r.u.lead && rows.some(x => x.u.uid === r.u.lead)));
  if (ED.view === 'grp') { const tags = [...new Set(ED.list.units.map(u => u.tag).filter(Boolean))];
    return [...tags.map(t => ['t:' + t, t, top.filter(r => r.u.tag === t)]), ['t:', L('Ohne Gruppe', 'No group'), top.filter(r => !r.u.tag)]]; }
  const grp = r => r.c ? r.c.group : 'Other';
  return GROUP_ORDER.map(g => [g, GROUP_DE[g], top.filter(r => grp(r) === g)]);
}
const groupOf = (rows, uid) => viewGroups(rows).find(([, , rs]) => rs.some(r => r.u.uid === uid));
// move a unit before another one (or one up/down inside its display group)
function moveUnit(uid, to) {
  const us = ED.list.units; const a = us.findIndex(x => x.uid === uid); if (a < 0) return; const [u] = us.splice(a, 1);
  const b = to ? us.findIndex(x => x.uid === to) : -1; us.splice(b < 0 ? us.length : b, 0, u);
}
function stepUnit(uid, d) {
  const v = validate(ED.list, ED.cat, ED.dets); const g = groupOf(v.rows, uid); if (!g) return; const rs = g[2]; const i = rs.findIndex(r => r.u.uid === uid); const j = i + d; if (j < 0 || j >= rs.length) return;
  if (d < 0) moveUnit(uid, rs[j].u.uid); else { const after = rs[j + 1]; moveUnit(uid, after ? after.u.uid : null); if (!after) { /* last of the group: right after the old neighbour */ const us = ED.list.units; const k = us.findIndex(x => x.uid === uid); const [u] = us.splice(k, 1); us.splice(us.findIndex(x => x.uid === rs[j].u.uid) + 1, 0, u); } }
}
// "Wyches #2 (10)" – which copy, so two units of the same datasheet can be told apart
function unitLabel(r, rows) { const same = rows.filter(x => x.u.key === r.u.key); const i = same.indexOf(r); return `${r.c ? r.c.name : '?'}${same.length > 1 ? ' #' + (i + 1) : ''}${r.u.size > 1 ? ` (${r.u.size})` : ''}`; }
function unitCard(r, v, S, guest) {
  const { u, c } = r; const open = ED.open.has(u.uid); const name = c ? c.name : L('Unbekannte Einheit', 'Unknown unit');
  const body = rows => rows.find(x => x.u.uid === u.lead);
  const att = u.lead ? body(v.rows) : null;
  const guests = v.rows.filter(x => x.u.lead === u.uid);
  const badges = [u.warlord ? '<span class="lb-b wl">Warlord</span>' : '', r.enh ? `<span class="lb-b en">${esc(r.enh.n)}</span>` : '', att && att.c ? `<span class="lb-b at">${esc(L('angeschlossen an', 'attached to'))} ${esc(unitLabel(att, v.rows))}</span>` : '', guests.length ? `<span class="lb-b gu">+ ${guests.map(g => esc(g.c ? g.c.name : '?')).join(', ')}</span>` : '', c && c.noMfm ? '<span class="lb-b wa">Wahapedia-Pkt</span>' : '', collBadge(r, v), ED.view !== 'grp' && u.tag ? `<span class="lb-b tg">${esc(u.tag)}</span>` : ''].join('');
  const tierTxt = c && c.tiers.length > 1 ? `<span class="lb-k">${r.k}.</span>` : '';
  const wgTxt = c ? c.wg.map(([d], i) => (u.wg || {})[i] ? `${(u.wg || {})[i]}× ${d.replace(/^per\s+/i, '')}` : '').filter(Boolean).join(', ') : '';
  const role = c ? c.group : 'Other';
  return `<article class="lb-u${open ? ' open' : ''}${guest ? ' guest' : ''}" data-uid="${u.uid}" data-g="${esc(role)}"${guest ? '' : ' draggable="true"'}><button type="button" class="lb-u-h" data-open="${u.uid}" aria-expanded="${open}">
      <span class="lb-u-n">${tierTxt}<b>${esc(name)}</b>${u.size > 1 ? `<small>${u.size} ${esc(L('Modelle', 'models'))}</small>` : ''}</span><span class="lb-u-p num">${r.pts}</span>${c && c.ds && c.ds.m[0] ? `<span class="lb-u-st">${statLine(c.ds.m[0])}</span>` : ''}${badges || wgTxt ? `<span class="lb-u-b">${badges}${wgTxt ? `<span class="lb-b wg">${esc(wgTxt)}</span>` : ''}</span>` : ''}</button>
    ${open && c ? unitBody(r, v, S) : ''}</article>`;
}
const statLine = m => [['M', m[1]], ['T', m[2]], ['Sv', m[3] + (m[4] && m[4] !== '-' ? ` ${m[4]}++` : '')], ['W', m[5]], ['Ld', m[6]], ['OC', m[7]]].map(([k, x]) => `<i><small>${k}</small>${esc(x)}</i>`).join('');
function unitBody(r, v, S) {
  const { u, c } = r; const parts = [];
  if (c.sizes.length > 1) parts.push(`<div class="lb-f"><span>${esc(L('Größe', 'Size'))}</span><div class="seg lb-sz">${c.sizes.map(n => { const z = tierFor(c.tiers, r.k).z.find(x => x[0] === n); return `<button type="button" data-usize="${u.uid}|${n}" aria-pressed="${u.size === n}">${n}${z ? ` <small>${z[1]}</small>` : ''}</button>`; }).join('')}</div></div>`);
  if (c.tiers.length > 1) parts.push(`<p class="lb-hint">${esc(L(`${r.k}. Einheit dieser Art – Kosten: ${tierLabel(tierFor(c.tiers, r.k))}`, `${ordinal(r.k)} unit of this kind – cost tier: ${tierLabel(tierFor(c.tiers, r.k))}`))}</p>`);
  if (c.isChar) parts.push(`<label class="lb-chk"><input type="checkbox" data-wl="${u.uid}"${u.warlord ? ' checked' : ''}><span>Warlord</span></label>`);
  prepEnh(ED.dets, ED.cat); const enh = enhList(ED.list, ED.dets).filter(e => (e.up || e.nc || (e.un && (!c.isEpic || e.eh)) || (e.ncOk && !c.isChar) || (c.isChar && (!c.isEpic || e.eh))) && enhAllowed(e, c));
  if (enh.length) parts.push(`<label class="lb-f"><span>Enhancement</span><select data-enh="${u.uid}"><option value="">–</option>${enh.map(e => `<option value="${esc(e.n)}"${u.enh === e.n ? ' selected' : ''}>${esc(e.n)}${e.up ? ' (Upgrade)' : ''} · ${e.pts} ${esc(L('Pkt', 'pts'))}</option>`).join('')}</select></label>${r.enh && r.enh.tx ? `<p class="lb-tx">${esc(r.enh.tx)}</p>` : ''}`);
  if (isLeader(c)) { const cand = v.rows.filter(x => x.u.uid !== u.uid && x.c && canLead(c, x.c));
    parts.push(`<label class="lb-f"><span>${esc(c.support ? L('Support für', 'Support for') : L('Anschließen an', 'Attach to'))}</span><select data-lead="${u.uid}"><option value="">${esc(c.support ? L('– muss angeschlossen werden –', '– must be attached –') : L('– allein –', '– on its own –'))}</option>${cand.map(x => { const others = v.rows.filter(y => y.u.lead === x.u.uid && y.u.uid !== u.uid).map(y => y.c ? y.c.name : '?');
      return `<option value="${x.u.uid}"${u.lead === x.u.uid ? ' selected' : ''}>${esc(unitLabel(x, v.rows))}${others.length ? ' – ' + esc(L('schon mit', 'already with')) + ' ' + esc(others.join(', ')) : ''}</option>`; }).join('')}</select></label>`); }
  c.wg.forEach(([d, p], i) => { const n = (u.wg || {})[i] || 0; parts.push(`<div class="lb-f"><span>${esc(d.replace(/^per\s+/i, ''))} <small>+${p} ${esc(L('je', 'ea'))}</small></span><span class="lb-st"><button type="button" data-wg="${u.uid}|${i}|-1">−</button><b class="num">${n}</b><button type="button" data-wg="${u.uid}|${i}|1">+</button></span></div>`); });
  if (c.ds && c.ds.cm) parts.push(loEditor(c, u)); else if (c.ds) parts.push(loadout(c, u));
  if (c.ds) parts.push(`<details class="lb-ds lb-dsu"${ED.dsShut ? '' : ' open'} data-dsopen><summary>${esc(L('Datenblatt', 'Datasheet'))}</summary>${sheet(c.ds, c, u)}</details>`);
  if (!u.lead) parts.push(`<label class="lb-f"><span>${esc(L('Gruppe', 'Group'))}</span><input data-tag="${u.uid}" list="lb-tags" maxlength="40" value="${esc(u.tag || '')}" placeholder="${esc(L('z. B. Raider 1', 'e.g. Raider 1'))}"></label>`);
  parts.push(`<div class="lb-u-a">${u.lead ? '' : `<button type="button" class="btn ghost sm" data-umv="${u.uid}|-1" aria-label="${esc(L('Nach oben', 'Move up'))}">↑</button><button type="button" class="btn ghost sm" data-umv="${u.uid}|1" aria-label="${esc(L('Nach unten', 'Move down'))}">↓</button>`}<button type="button" class="btn ghost sm" data-udup="${u.uid}">${esc(L('Duplizieren', 'Duplicate'))}</button><button type="button" class="btn ghost sm" data-tsave="${u.uid}">${esc(L('Als Vorlage', 'Save as template'))}</button><button type="button" class="btn ghost sm" data-mht="${u.uid}">${esc(L('Als Ziel in MathHammer', 'As MathHammer target'))}</button><button type="button" class="btn ghost sm danger-text" data-urm="${u.uid}">${esc(L('Entfernen', 'Remove'))}</button></div>`);
  return `<div class="lb-u-b2">${parts.join('')}</div>`;
}
const ordinal = n => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
const tierLabel = t => !t || !t.f ? '' : t.to === 0 ? (t.f === 1 ? L('immer gleich', 'always the same') : `${t.f}.+`) : t.f === t.to ? `${t.f}.` : `${t.f}.–${t.to}.`;
// composition and wargear like in IRONBUILT: how many of each model, and per model group what they carry
function loEditor(c, u) {
  const cm = c.ds.cm; const lo = loState(cm, u); const size = u.size; const now = loCheck(cm, lo, size);
  const can = fn => { const t = JSON.parse(JSON.stringify(lo)); fn(t); return JSON.stringify(t) !== JSON.stringify(lo) && loCheck(cm, t, size).length <= now.length; };
  const picks = loPicks(cm, lo); const st = (key, n, plus, minus) => `<span class="lb-st"><button type="button" data-lo="${key}|-1"${minus ? '' : ' disabled'}>−</button><b class="num">${n}</b><button type="button" data-lo="${key}|1"${plus ? '' : ' disabled'}>+</button></span>`;
  const rows = cm.slots.map(s => { const n = lo.c[s.id] || 0; const multi = s.g >= 0 ? cm.slots.filter(x => x.g === s.g).length > 1 || cm.tot[s.g].min !== cm.tot[s.g].max : s.min !== s.max;
    if (!multi && (!n || !s.grp.some(gr => gr.o.length > 1 || gr.o.some(o => o.p) || gr.tg))) return ''; // nothing to choose
    const head = `<div class="lb-lo-s"><span><b>${esc(s.n)}</b></span>${multi ? st(`${u.uid}|s|${s.id}`, n, can(t => loSlot(cm, t, s.id, 1)), can(t => loSlot(cm, t, s.id, -1))) : `<small class="mute">${n}×</small>`}</div>`;
    const groups = n ? s.grp.map((gr, gi) => { const ps = picks.filter(p => p.s === s && p.gi === gi); if (gr.o.length < 2 && !gr.o.some(o => o.p) && !gr.tg) return '';
      if (gr.min >= 1 && (gr.max == null || gr.max === 1) && n === 1) { const cur = (ps.find(p => p.n > 0) || {}).o; return `<label class="lb-lo-g"><span>${esc(gr.n)}</span><select data-lop="${u.uid}|${s.id}|${gi}">${gr.o.map(o => `<option value="${esc(o.id)}"${cur && cur.id === o.id ? ' selected' : ''}>${esc(o.n)}${o.p ? ` (+${o.p})` : ''}</option>`).join('')}</select></label>`; }
      return `<div class="lb-lo-g"><span>${esc(gr.n)}</span>${ps.map(p => p.def ? `<div class="lb-lo-o def"><span>${esc(p.o.n)}</span><small class="mute">${p.n}×</small></div>` : `<div class="lb-lo-o"><span>${esc(p.o.n)}${p.o.p ? ` <small>+${p.o.p}</small>` : ''}</span>${st(`${u.uid}|o|${s.id}|${gi}|${p.o.id}`, p.n, can(t => loOpt(cm, t, s.id, gi, p.o.id, 1)), p.n > 0)}</div>`).join('')}</div>`; }).join('') : '';
    return `<div class="lb-lo-slot">${head}${groups}</div>`; }).join('');
  if (!rows.trim() && !now.length) return '';
  return `<div class="lb-lo"><span class="lb-l">${esc(L('Zusammensetzung und Ausrüstung', 'Composition and wargear'))}</span>${rows}${now.length ? `<p class="lb-bad small">${now.map(esc).join(' · ')}</p>` : ''}</div>`;
}
function loadout(c, u) {
  const o = c.ds.o; const lo = c.ds.lo;
  const ctl = (x, i) => { const max = optMax(x.t, u.size); const val = (u.opts || {})[i];
    if (x.c.length && max > 1) { const cur = typeof val === 'object' && val ? val : {}; const used = Object.values(cur).reduce((a, n) => a + n, 0);
      return `<div class="lb-o"><p>${esc(x.t)} <small class="mute">(${used}/${max})</small></p>${x.c.map((ch, ci) => `<div class="lb-oc"><span>${esc(ch)}</span><span class="lb-st"><button type="button" data-optc="${u.uid}|${i}|${ci}|-1">−</button><b class="num">${cur[ci] || 0}</b><button type="button" data-optc="${u.uid}|${i}|${ci}|1"${used >= max ? ' disabled' : ''}>+</button></span></div>`).join('')}</div>`; }
    if (x.c.length) return `<label class="lb-o"><p>${esc(x.t)}</p><select data-opt="${u.uid}|${i}"><option value="">${esc(L('– unverändert –', '– unchanged –'))}</option>${x.c.map((ch, ci) => `<option value="${ci + 1}"${+val === ci + 1 ? ' selected' : ''}>${esc(ch)}</option>`).join('')}</select></label>`;
    if (max > 1) return `<div class="lb-o lb-oc"><p>${esc(x.t)}</p><span class="lb-st"><button type="button" data-optn="${u.uid}|${i}|-1">−</button><b class="num">${+val || 0}</b><button type="button" data-optn="${u.uid}|${i}|1"${(+val || 0) >= max ? ' disabled' : ''}>+</button></span></div>`;
    return `<label class="lb-o lb-chk"><input type="checkbox" data-optb="${u.uid}|${i}"${val ? ' checked' : ''}><span>${esc(x.t)}</span></label>`; };
  return `<div class="lb-lo"><span class="lb-l">${esc(L('Ausrüstung', 'Wargear'))}</span>${lo ? `<p class="lb-tx">${esc(lo)}</p>` : ''}${o.length ? o.map(ctl).join('') : `<p class="mute small">${esc(L('Keine Ausrüstungsoptionen.', 'No wargear options.'))}</p>`}</div>`;
}
function collBadge(r, v) {
  if (!ED.coll || !r.c) return ''; const o = ED.coll.get(r.u.key) || { n: 0, painted: 0 }; const k = v.rows.filter(x => x.u.key === r.u.key).indexOf(r) + 1;
  return o.n >= k ? (Math.floor(o.painted + 1e-6) >= k ? `<span class="lb-b co p">${esc(L('bemalt', 'painted'))}</span>` : `<span class="lb-b co">${esc(L('vorhanden', 'owned'))}</span>`) : `<span class="lb-b co no">${esc(L('fehlt', 'missing'))}</span>`;
}
function sheet(ds, c, u) {
  const cnt = c && u ? new Map(weaponsOf(c, u).map(([w, n]) => [w, n])) : null;
  const m = ds.m.length ? `<div class="scroll"><table class="lb-t"><thead><tr><th></th><th>M</th><th>T</th><th>Sv</th><th>W</th><th>Ld</th><th>OC</th></tr></thead><tbody>${ds.m.map(x => `<tr><td>${esc(x[0])}${x[4] && x[4] !== '-' ? ` <small>${esc(x[4])}++</small>` : ''}</td><td>${esc(x[1])}</td><td>${esc(x[2])}</td><td>${esc(x[3])}</td><td>${esc(x[5])}</td><td>${esc(x[6])}</td><td>${esc(x[7])}</td></tr>`).join('')}</tbody></table></div>` : '';
  const w = ds.w.length ? `<div class="scroll"><table class="lb-t"><thead><tr><th>${esc(L('Waffe', 'Weapon'))}</th><th>${esc(L('R', 'Range'))}</th><th>A</th><th>BS/WS</th><th>S</th><th>AP</th><th>D</th>${u ? '<th></th>' : ''}</tr></thead><tbody>${ds.w.map((x, i) => { const n = cnt ? cnt.get(x) || 0 : 0; return `<tr${cnt && !n ? ' class="mute"' : ''}><td>${n > 1 ? `<b>${n}×</b> ` : ''}${esc(x[0])}${x[8] ? `<small class="lb-wk">${esc(x[8])}</small>` : ''}</td><td>${esc(x[2] === 'Melee' ? 'Melee' : x[1])}</td><td>${esc(x[3])}</td><td>${esc(x[4])}</td><td>${esc(x[5])}</td><td>${esc(x[6])}</td><td>${esc(x[7])}</td>${u ? `<td><button type="button" class="lb-mh" data-mh="${u.uid}|${i}" title="${esc(L('In MathHammer durchrechnen', 'Run in MathHammer'))}">MH</button></td>` : ''}</tr>`; }).join('')}</tbody></table></div>` : '';
  const ab = ds.ab.length ? `<ul class="lb-ab">${ds.ab.map(a => `<li><b>${esc(a[0])}${a[3] ? ' ' + esc(a[3]) : ''}</b>${a[2] ? ` – ${esc(a[2])}` : ` <small class="mute">${esc(a[1])}</small>`}</li>`).join('')}</ul>` : '';
  const wa = c ? wargearAbs(c, u) : []; const wab = wa.length ? `<p class="lb-l">${esc(L('Ausrüstung mit Fähigkeiten', 'Wargear abilities'))}</p><ul class="lb-ab lb-wab">${wa.map(([n, tx]) => `<li><b>${esc(n)}</b> – ${esc(tx)}</li>`).join('')}</ul>` : '';
  return m + w + ab + wab + (ds.uc.length ? `<p class="lb-tx">${ds.uc.map(esc).join('<br>')}</p>` : '') + (ds.kw.length ? `<p class="mute small">${esc(ds.kw.join(', '))}</p>` : '') + (ds.lk ? `<p class="small"><a href="${esc(ds.lk)}" target="_blank" rel="noopener">Wahapedia ↗</a></p>` : '');
}
// ---------- analysis: key numbers of the army, points by role, collection
const ROLE_DE = { Character: 'Characters', Battleline: 'Battleline', Infantry: 'Infantry', Mounted: 'Mounted', Vehicle: 'Vehicles', Monster: 'Monsters', Transport: 'Dedicated Transports' }; // official keywords, also in German
function analysis(v) {
  if (!v.rows.length) return '';
  const A = analyze(v.rows); const tot = v.pts || 1;
  const stat = (k, val, sub) => `<div class="lb-an-s"><small>${esc(k)}</small><b class="num">${esc(String(val))}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
  const roles = [...A.roles].sort((a, b) => b[1] - a[1]);
  const kw = [...A.kw].map(([k, n]) => `${k.charAt(0) + k.slice(1).toLowerCase()} ${n}`).join(' · ');
  let coll = '';
  if (ED.coll) { const need = new Map(); for (const r of v.rows) need.set(r.u.key, (need.get(r.u.key) || 0) + 1);
    let have = 0, painted = 0, all = 0; const miss = [];
    for (const [k, n] of need) { const o = ED.coll.get(k) || { n: 0, painted: 0 }; all += n; have += Math.min(n, o.n); painted += Math.min(n, Math.floor(o.painted + 1e-6)); if (o.n < n) { const c = ED.cat.find(x => x.key === k); miss.push(`${n - o.n}× ${c ? c.name : k}`); } }
    coll = `<div class="lb-an-coll"><b>${esc(L('Sammlung', 'Collection'))}</b> <span>${esc(L(`${have} von ${all} Einheiten vorhanden, ${painted} bemalt`, `${have} of ${all} units owned, ${painted} painted`))}</span>${miss.length ? `<small>${esc(L('Fehlt: ', 'Missing: '))}${esc(miss.join(', '))}</small>` : `<small class="ok">✓ ${esc(L('Alles vorhanden', 'All owned'))}</small>`} <a class="small" href="apps/collection/">${esc(L('Zur Sammlung ↗', 'Open collection ↗'))}</a></div>`; }
  return `<section class="lb-card" id="lb-an"><details class="lb-an"${ED.anOpen ? ' open' : ''} data-anopen><summary><h2>${esc(L('Analyse', 'Analysis'))}</h2><small class="mute">${A.models} ${esc(L('Modelle', 'models'))} · ${A.wounds} ${esc(L('LP', 'W'))} · ${A.act} ${esc(L('Aktivierungen', 'activations'))}</small></summary>
    <div class="lb-an-g">${stat(L('Modelle', 'Models'), A.models)}${stat(L('Lebenspunkte', 'Wounds'), A.wounds)}${stat('OC', A.oc)}${stat(L('Aktivierungen', 'Activations'), A.act, L(`${A.units} Einheiten`, `${A.units} units`))}
      ${stat(L('Schüsse Ø', 'Shots avg'), A.shots)}${stat(L('Nahkampf-Attacken Ø', 'Melee attacks avg'), A.melee)}${stat('Anti-Vehicle', A.at, L('Waffen: Lance, Melta, Anti-Vehicle, S9+', 'weapons: Lance, Melta, Anti-Vehicle, S9+'))}${stat('Anti-Infantry', A.ai, 'Torrent, Blast, Anti-Infantry, Sustained Hits')}
      ${stat('Precision', A.prec)}${stat('Devastating Wounds', A.dev)}${stat(L('Transportplätze', 'Transport capacity'), A.cap, L(`${A.inf} Infantry-Modelle`, `${A.inf} Infantry models`))}</div>
    <div class="lb-an-r">${roles.map(([k, p]) => `<div class="lb-an-b"><span>${esc(ROLE_DE[k] || k)}</span><i><em style="width:${Math.round(p / tot * 100)}%" data-r="${esc(k)}"></em></i><b class="num">${p}</b><small>${Math.round(p / tot * 100)}%</small></div>`).join('')}</div>
    ${kw ? `<p class="mute small">${esc(kw)}</p>` : ''}${A.atList.length ? `<p class="mute small">${'Anti-Vehicle: '}${esc(A.atList.map(([n, k]) => `${n} ${k}`).join(', '))}</p>` : ''}${coll}
    <p class="mute small">${esc(L('Durchschnittswerte über die gewählte Ausrüstung; Fähigkeiten und Stratagems sind nicht eingerechnet. Einzelne Waffen lassen sich im Datenblatt mit „MH“ in MathHammer durchrechnen.', 'Averages over the chosen wargear; abilities and stratagems are not included. Single weapons can be run in MathHammer with “MH” in the datasheet.'))}</p></details></section>`;
}
// ---------- games played with this list (saved from the mission tracker, or linked here)
function gamesCard() {
  const gs = gamesOf(ED.games, ED.row.id); const R = record(gs);
  const free = ED.games.filter(g => !(g.meta && g.meta.list)).slice(0, 40);
  if (!gs.length && !free.length) return '';
  return `<section class="lb-card" id="lb-games"><h2>${esc(L('Spiele mit dieser Liste', 'Games with this list'))}${R.n ? ` <small class="mute">${R.w}–${R.l}–${R.d} · ${R.pct}%</small>` : ''}</h2>
    ${gs.length ? `<ul class="lb-gm">${gs.map(g => `<li class="${g.my_score > g.opp_score ? 'w' : g.my_score < g.opp_score ? 'l' : 'd'}"><span>${esc(fmtDate(g.played_on))} · ${esc(g.opp_army || '?')}${g.opp_name ? ` <small class="mute">${esc(g.opp_name)}</small>` : ''}</span><b class="num">${g.my_score ?? '–'}:${g.opp_score ?? '–'}</b><button type="button" class="icon xs" data-gunl="${g.id}" aria-label="${esc(L('Zuordnung lösen', 'Unlink'))}">✕</button></li>`).join('')}</ul>`
      : `<p class="mute small">${esc(L('Noch keine Spiele. Wählst du die Liste im Missions-Tracker aus, wird das Spiel beim Speichern in die Match History hier mitgezählt.', 'No games yet. Pick the list in the mission tracker and the game is counted here when you save it to your match history.'))}</p>`}
    ${free.length ? `<label class="lb-f"><span>${esc(L('Früheres Spiel zuordnen', 'Link an earlier game'))}</span><select data-glink><option value="">–</option>${free.map(g => `<option value="${g.id}">${esc(fmtDate(g.played_on))} · ${esc(g.army || '')} vs ${esc(g.opp_army || '?')} ${g.my_score ?? ''}:${g.opp_score ?? ''}</option>`).join('')}</select></label>` : ''}</section>`;
}
function check(v) {
  return `<section class="lb-card" id="lb-check"><h2>${esc(L('Prüfung', 'Checks'))}</h2>${v.msgs.length ? `<ul class="lb-msgs">${v.msgs.map(m => `<li class="${m.lvl}">${esc(m.m)}</li>`).join('')}</ul>` : `<p class="lb-okay">✓ ${esc(L('Die Liste erfüllt alle Bauregeln.', 'The list meets all muster rules.'))}</p>`}
    <p class="mute small">${esc(L('Geprüft: Punkte, Detachment Points, Unique-Tags, Force Disposition, Einheitenlimit (Battleline/Dedicated Transport doppelt, Epic Heroes 1×), Enhancements (auch wer sie laut Text nehmen darf), Warlord, Leader/Support, Ausrüstungsgrenzen, Verbündete (Punktegrenze, kein Warlord, Deathwatch-Limits). Sonderregeln einzelner Detachments bitte selbst prüfen.', 'Checked: points, Detachment Points, Unique tags, Force Disposition, unit limit (Battleline/Dedicated Transport double, Epic Heroes 1×), enhancements (including who may take them by their text), warlord, leaders/support, wargear limits, allies (points cap, no warlord, Deathwatch limits). Please check special rules of single detachments yourself.'))}</p></section>`;
}

// ---------- unit picker: search by name, keyword, ability or weapon rule; filter chips and a points limit; templates
const PF = [['char', 'Character'], ['bl', 'Battleline'], ['INFANTRY', 'Infantry'], ['VEHICLE', 'Vehicle'], ['MONSTER', 'Monster'], ['MOUNTED', 'Mounted'], ['FLY', 'Fly'], ['tr', 'Transport'], ['DEEP STRIKE', 'Deep Strike'], ['at', 'Anti-Vehicle']];
const pfOk = (c, f) => f === 'char' ? c.isChar : f === 'bl' ? c.isBL : f === 'tr' ? c.isDT || (c.kws || []).includes('TRANSPORT') : f === 'at' ? !!(c.ds && (c.ds.w || []).some(w => /anti[- ](vehicle|monster)|\blance\b|\bmelta\b/i.test(w[8] || '') || (+w[5] >= 9)))
  : (c.kws || []).includes(f) || (c.abn || []).some(a => a.startsWith(f));
const hay = c => c._hay || (c._hay = [c.name, c.section, ...(c.ds ? c.ds.kw || [] : []), ...(c.ds ? (c.ds.ab || []).map(a => a[0]) : []), ...(c.ds ? (c.ds.w || []).flatMap(w => [w[0], w[8]]) : [])].filter(Boolean).join(' | ').toLowerCase());
function picker(v, S) {
  const { cat, q, list } = ED; const qq = q.trim().toLowerCase(); const cnt = new Map(); for (const r of v.rows) cnt.set(r.u.key, (cnt.get(r.u.key) || 0) + 1);
  const caOn = new Set(ED.dets.filter(d => d.ca && list.dets.includes(d.n)).map(d => d.ca.ch));
  const fromPts = c => { const nextT = tierFor(c.tiers, (cnt.get(c.key) || 0) + 1); return nextT.z.length ? Math.min(...nextT.z.map(z => z[1])) : 0; };
  const items = cat.filter(c => (!c.allyCh || caOn.has(c.allyCh)) && (!qq || qq.split(/\s+/).every(w => hay(c).includes(w))) && [...ED.pf].every(f => pfOk(c, f)) && (!ED.pmax || fromPts(c) <= +ED.pmax));
  const tplOf = c => ED.tpl.filter(t => t.key === c.key);
  const row = c => { const n = cnt.get(c.key) || 0, lim = limitOf(c, S); const ts = tplOf(c);
    return `<div class="lb-pi-w"><button type="button" class="lb-pi" data-g="${esc(c.group)}" data-add="${esc(c.key)}"${n >= lim ? ' disabled' : ''}><span class="lb-pi-n"><b>${esc(c.name)}</b>${c.section ? `<small>${esc(c.section)}</small>` : ''}${c.pv ? `<small class="wa">${esc(L('Pkt vorläufig', 'pts provisional'))}</small>` : ''}${ED.coll && ED.coll.get(c.key) ? `<small class="co">${esc(L('in Sammlung', 'owned'))} ${ED.coll.get(c.key).n}</small>` : ''}</span><span class="lb-pi-p num">${fromPts(c)}</span><span class="lb-pi-c num${n ? ' has' : ''}">${n}/${lim}</span><span class="lb-pi-add" aria-hidden="true">+</span></button>${c.ds ? `<button type="button" class="lb-pi-i" data-dsview="${esc(c.key)}" aria-label="${esc(L('Datenblatt ansehen', 'View datasheet'))}" title="${esc(L('Datenblatt', 'Datasheet'))}">i</button>` : ''}
      ${ts.length && n < lim ? `<div class="lb-pi-t">${ts.map(t => `<button type="button" data-addtpl="${t.id}">+ ${esc(t.name)}</button><button type="button" class="x" data-tdel="${t.id}" aria-label="${esc(L('Vorlage löschen', 'Delete template'))}">✕</button>`).join('')}</div>` : ''}</div>`; };
  return `<div class="lb-pick-h"><b>${esc(L('Einheit hinzufügen', 'Add unit'))}</b><button type="button" class="icon lb-pick-x" data-pick aria-label="${esc(L('Schließen', 'Close'))}">✕</button></div>
    <input type="search" class="lb-q" data-q placeholder="${esc(L('Name, Keyword, Fähigkeit, Waffenregel …', 'Name, keyword, ability, weapon rule …'))}" value="${esc(q)}">
    <div class="lb-pf">${PF.map(([k, n]) => `<button type="button" data-pf="${esc(k)}" aria-pressed="${ED.pf.has(k)}">${esc(n)}</button>`).join('')}<label class="lb-pmax"><span>${esc(L('bis', 'max'))}</span><input type="number" inputmode="numeric" min="0" step="5" data-pmax value="${esc(ED.pmax)}" placeholder="${esc(L('Pkt', 'pts'))}"></label></div>
    <label class="lb-chk small"><input type="checkbox" data-legends${list.legends ? ' checked' : ''}><span>Legends</span></label>
    <div class="lb-pick-list">${GROUP_ORDER.map(g => { const is = items.filter(c => c.group === g); return is.length ? `<h4>${esc(GROUP_DE[g])} <small>${is.length}</small></h4>${is.map(row).join('')}` : ''; }).join('') || `<p class="mute">${esc(L('Nichts gefunden.', 'Nothing found.'))}</p>`}</div>`;
}

// ---------- events
function bind(el) {
  // remember whether the rules / datasheets are shown open (closing one keeps it closed for this list)
  if (!el._lbToggle) { el._lbToggle = true; el.addEventListener('toggle', e => { const d = e.target; if (!ED || !d.matches) return; if (d.matches('[data-rulesopen]')) ED.rulesShut = !d.open; else if (d.matches('[data-dsopen]')) ED.dsShut = !d.open; }, true); }
  const U = id => ED.list.units.find(x => x.uid === id);
  const change = (fn, rerender = true) => { fn(); save(); if (rerender) keepY(el); };
  el.oninput = e => {
    if (e.target.matches('[data-name]')) { ED.list.name = e.target.value; save(); return; }
    if (e.target.matches('[data-q]') || e.target.matches('[data-pmax]')) { const sel = e.target.matches('[data-q]') ? '[data-q]' : '[data-pmax]'; if (sel === '[data-q]') ED.q = e.target.value; else ED.pmax = e.target.value;
      const v = validate(ED.list, ED.cat, ED.dets); const box = el.querySelector('.lb-pick'); const pos = e.target.selectionStart; box.innerHTML = picker(v, SIZES[ED.list.size] || SIZES.strike); const i = box.querySelector(sel); i.focus(); try { i.setSelectionRange(pos, pos); } catch (_) {} }
  };
  // drag a unit card onto another one of the roster to put it before that one
  let drag = null;
  el.ondragstart = e => { const a = e.target.closest && e.target.closest('.lb-u[draggable]'); if (!a) return; drag = a.dataset.uid; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', drag); } catch (_) {} a.classList.add('dragging'); };
  el.ondragover = e => { if (!drag) return; const a = e.target.closest('.lb-u:not(.guest)'); if (!a || a.dataset.uid === drag) return; e.preventDefault(); el.querySelectorAll('.lb-u.drop').forEach(x => x !== a && x.classList.remove('drop')); a.classList.add('drop'); };
  el.ondragend = () => { drag = null; el.querySelectorAll('.lb-u.drop,.lb-u.dragging').forEach(x => x.classList.remove('drop', 'dragging')); };
  el.ondrop = e => { const a = e.target.closest('.lb-u:not(.guest)'); if (!drag || !a) return; e.preventDefault(); const id = drag; drag = null;
    if (ED.view === 'grp') { const t = ED.list.units.find(x => x.uid === a.dataset.uid); const u = ED.list.units.find(x => x.uid === id); if (t && u) u.tag = t.tag || ''; }
    moveUnit(id, a.dataset.uid); save(); keepY(el); };
  el.onchange = e => {
    if (e.target.matches('[data-lop]')) { const [id, sid, gi] = e.target.dataset.lop.split('|'); const u = ED.list.units.find(x => x.uid === id); const c = u && ED.cat.find(x => x.key === u.key); if (!c || !c.ds || !c.ds.cm) return;
      const lo = loState(c.ds.cm, u); loOpt(c.ds.cm, lo, sid, +gi, e.target.value, 'set'); u.lo = lo; save(); return keepY(el); }
    const t = e.target, d = k => t.dataset[k];
    if (d('wl')) return change(() => { for (const x of ED.list.units) x.warlord = false; U(d('wl')).warlord = t.checked; });
    if (d('enh') !== undefined) return change(() => { U(d('enh')).enh = t.value || null; });
    if (d('lead') !== undefined) return change(() => { U(d('lead')).lead = t.value || null; });
    if (d('opt')) { const [id, i] = d('opt').split('|'); return change(() => { const u = U(id); u.opts = { ...(u.opts || {}), [i]: t.value ? +t.value : '' }; }); }
    if (d('optb')) { const [id, i] = d('optb').split('|'); return change(() => { const u = U(id); u.opts = { ...(u.opts || {}), [i]: t.checked }; }); }
    if (d('tag') !== undefined) return change(() => { U(d('tag')).tag = t.value.trim().slice(0, 40) || undefined; });
    if (t.matches('[data-glink]') && t.value) { const g = ED.games.find(x => +x.id === +t.value); if (!g) return; const meta = { ...(g.meta || {}), list: { id: ED.row.id, name: ED.list.name } };
      return db.update('personal_games', { id: g.id }, { meta }).then(() => { g.meta = meta; toast(L('Spiel zugeordnet', 'Game linked')); keepY(el); }).catch(err => toast(err.message, true)); }
    if (t.matches('[data-legends]')) return change(() => { ED.list.legends = t.checked; ED.cat = catalog(ED.fac, ED.wh, ED.mfm, ED.par, { legends: t.checked }); });
  };
  el.onclick = async e => {
    const q = s => e.target.closest(s); let b;
    if ((b = q('[data-anopen] > summary'))) { ED.anOpen = !b.parentElement.open; return; }
    if ((b = q('[data-view]'))) { ED.view = b.dataset.view; return keepY(el); }
    if ((b = q('[data-pf]'))) { const k = b.dataset.pf; if (ED.pf.has(k)) ED.pf.delete(k); else ED.pf.add(k); return keepY(el); }
    if ((b = q('[data-umv]'))) { const [id, dd] = b.dataset.umv.split('|'); return change(() => stepUnit(id, +dd)); }
    if ((b = q('[data-tsave]'))) { const u = U(b.dataset.tsave); const c = u && ED.cat.find(x => x.key === u.key); if (!c) return;
      const f = await modal(L('Als Vorlage speichern', 'Save as template'), `<label>${esc(L('Name', 'Name'))}<input name="name" maxlength="60" required value="${esc(`${c.name}${u.size > 1 ? ` (${u.size})` : ''}`)}"></label><p class="mute small">${esc(L('Größe und Ausrüstung werden gespeichert. Die Vorlage erscheint im Einheiten-Menü unter der Einheit.', 'Size and wargear are saved. The template shows up in the unit menu below the unit.'))}</p>`, { submit: L('Speichern', 'Save') });
      if (!f) return; try { const r = await db.insert('lb_templates', { faction: ED.row.faction, key: u.key, name: f.name.trim().slice(0, 60) || c.name, data: { size: u.size, lo: u.lo || null, opts: u.opts || {}, wg: u.wg || {} } }); ED.tpl.push(r); toast(L('Vorlage gespeichert', 'Template saved')); keepY(el); } catch (err) { toast(err.message, true); } return; }
    if ((b = q('[data-addtpl]'))) { const t = ED.tpl.find(x => +x.id === +b.dataset.addtpl); const c = t && ED.cat.find(x => x.key === t.key); if (!c) return;
      const u = { uid: uid(), key: c.key, size: c.sizes.includes(t.data.size) ? t.data.size : c.sizes[0] || 1, opts: t.data.opts || {}, wg: t.data.wg || {}, ...(t.data.lo ? { lo: JSON.parse(JSON.stringify(t.data.lo)) } : {}), enh: null, lead: null, warlord: false };
      ED.list.units.push(u); ED.open = new Set([u.uid]); save(); toast(`${t.name} ${L('hinzugefügt', 'added')}`); return keepY(el); }
    if ((b = q('[data-tdel]'))) { const id = +b.dataset.tdel; if (!(await confirmBox(L('Vorlage löschen?', 'Delete template?')))) return; try { await db.remove('lb_templates', { id }); ED.tpl = ED.tpl.filter(x => +x.id !== id); keepY(el); } catch (err) { toast(err.message, true); } return; }
    if ((b = q('[data-mh]'))) { const [id, i] = b.dataset.mh.split('|'); const u = U(id); const c = u && ED.cat.find(x => x.key === u.key); if (!c) return; const w = c.ds.w[+i]; const n = (weaponsOf(c, u).find(x => x[0] === w) || [])[1] || 1;
      toMathhammer(mhAttacker(w, n)); toast(L(`${w[0]} (${n}×) in MathHammer übernommen`, `${w[0]} (${n}×) sent to MathHammer`)); location.hash = '#/mathhammer'; return; }
    if ((b = q('[data-mht]'))) { const u = U(b.dataset.mht); const c = u && ED.cat.find(x => x.key === u.key); const tg = c && mhTarget(c, u); if (!tg) return; toMathhammer(tg); toast(L(`${c.name} als Ziel in MathHammer übernommen`, `${c.name} set as the MathHammer target`)); location.hash = '#/mathhammer'; return; }
    if (q('[data-matchup]')) { try { const K = 'monolith.matchup.v1'; const m = JSON.parse(localStorage.getItem(K) || 'null') || { a: {}, b: { src: '', det: '', units: [] }, pins: [] }; const src = 'l:' + ED.row.id;
        if (!(m.a && m.a.src === src) && !(m.b && m.b.src === src)) { m.a = { src, det: '', units: [] }; m.pins = (m.pins || []).filter(p => false); } localStorage.setItem(K, JSON.stringify(m)); } catch (_) {} clearTimeout(saveT); await flush(); location.hash = '#/matchup'; return; }
    if (q('[data-deploy]')) { try { sessionStorage.setItem('monolith.deploy.lb', String(ED.row.id)); } catch (_) {} clearTimeout(saveT); await flush(); location.hash = '#/deploy'; return; }
    if (q('[data-vsave]')) { const f = await modal(L('Version sichern', 'Save version'), `<label>${esc(L('Bezeichnung', 'Label'))}<input name="label" maxlength="60" value="${esc(L('Version', 'Version') + ' ' + ((ED.list.vers || []).length + 1))}"></label><p class="mute small">${esc(L('Ein Stand der Liste, den du später vergleichen oder wiederherstellen kannst (höchstens 15).', 'A snapshot of the list to compare or restore later (up to 15).'))}</p>`, { submit: L('Sichern', 'Save') });
      if (!f) return; return change(() => { const { name, vers, ...data } = ED.list; ED.list.vers = [{ label: f.label.trim().slice(0, 60), at: new Date().toISOString(), pts: validate(ED.list, ED.cat, ED.dets).pts, ...JSON.parse(JSON.stringify(data)) }, ...(vers || [])].slice(0, 15); }); }
    if ((b = q('[data-vrest]'))) { const x = (ED.list.vers || [])[+b.dataset.vrest]; if (!x) return; if (!(await confirmBox(L(`Stand „${x.label}“ wiederherstellen? Der aktuelle Stand wird vorher als Version gesichert.`, `Restore “${x.label}”? The current state is saved as a version first.`), { title: L('Wiederherstellen', 'Restore'), submit: L('Wiederherstellen', 'Restore') }))) return;
      return change(() => { const { name, vers, ...cur } = ED.list; const { label, at, pts, ...data } = x; const now = { label: L('Vor Wiederherstellung', 'Before restore'), at: new Date().toISOString(), pts: validate(ED.list, ED.cat, ED.dets).pts, ...JSON.parse(JSON.stringify(cur)) };
        ED.list = { ...JSON.parse(JSON.stringify(data)), name, vers: [now, ...(vers || [])].slice(0, 15) }; ED.open = new Set(); }); }
    if ((b = q('[data-vdel]'))) return change(() => { ED.list.vers = (ED.list.vers || []).filter((_, i) => i !== +b.dataset.vdel); });
    if ((b = q('[data-gunl]'))) { const g = ED.games.find(x => +x.id === +b.dataset.gunl); if (!g) return; const { list, ...meta } = g.meta || {};
      try { await db.update('personal_games', { id: g.id }, { meta }); g.meta = meta; keepY(el); } catch (err) { toast(err.message, true); } return; }
    if ((b = q('[data-dsview]'))) return dsPreview(b.dataset.dsview);
    if ((b = q('[data-open]'))) { const id = b.dataset.open; if (ED.open.has(id)) ED.open.delete(id); else ED.open.add(id); return keepY(el); }
    if (q('[data-detopen]')) { ED.detOpen = !ED.detOpen; return keepY(el); }
    if ((b = q('[data-size]'))) return change(() => { ED.list.size = b.dataset.size; });
    if ((b = q('[data-det]'))) return change(() => { const n = b.dataset.det; const l = ED.list; l.dets = l.dets.includes(n) ? l.dets.filter(x => x !== n) : [...l.dets, n];
      if (l.dets.length && ED.dets.filter(d => l.dets.includes(d.n)).reduce((a, d) => a + (d.dp || 0), 0) >= (SIZES[l.size] || SIZES.strike).dp) ED.detOpen = false;
      const avail = new Set(ED.dets.filter(d => l.dets.includes(d.n)).flatMap(d => d.fd.map(dispoName))); if (l.fd && !avail.has(l.fd)) l.fd = ''; if (!l.fd && avail.size === 1) l.fd = [...avail][0];
      const names = new Set(enhList(l, ED.dets).map(x => x.n)); for (const u of l.units) if (u.enh && !names.has(u.enh)) u.enh = null; });
    if ((b = q('[data-fd]'))) return change(() => { ED.list.fd = b.dataset.fd; }); /* tapping the chosen one again keeps it */
    if ((b = q('[data-add]'))) { const c = ED.cat.find(x => x.key === b.dataset.add); if (!c) return;
      const u = { uid: uid(), key: c.key, size: c.sizes[0] || 1, opts: {}, wg: {}, enh: null, lead: null, warlord: false };
      if (c.isChar && !c.ally && !c.allyCh && !ED.list.units.some(x => x.warlord)) u.warlord = true;
      ED.list.units.push(u); ED.open = new Set([u.uid]); /* only the new unit open, so the roster stays readable */ save(); if (navigator.vibrate) navigator.vibrate(15); toast(`${c.name} ${L('hinzugefügt', 'added')}`); return keepY(el); }
    if ((b = q('[data-usize]'))) { const [id, n] = b.dataset.usize.split('|'); return change(() => { const u = U(id); u.size = +n; const c = ED.cat.find(x => x.key === u.key); if (c && c.ds && c.ds.cm) u.lo = loDefault(c.ds.cm, u.size); }); }
    if ((b = q('[data-lo]'))) { const p = b.dataset.lo.split('|'); return change(() => { const u = U(p[0]); const c = ED.cat.find(x => x.key === u.key); if (!c || !c.ds || !c.ds.cm) return; const cm = c.ds.cm; const lo = loState(cm, u);
      if (p[1] === 's') loSlot(cm, lo, p[2], +p[3]); else loOpt(cm, lo, p[2], +p[3], p[4], +p[5]); u.lo = lo; }); }
    if ((b = q('[data-wg]'))) { const [id, i, dd] = b.dataset.wg.split('|'); return change(() => { const u = U(id); u.wg = { ...(u.wg || {}) }; u.wg[i] = Math.max(0, Math.min(u.size, (u.wg[i] || 0) + +dd)); }); }
    if ((b = q('[data-optc]'))) { const [id, i, ci, dd] = b.dataset.optc.split('|'); return change(() => { const u = U(id); const c = ED.cat.find(x => x.key === u.key); const max = optMax(c.ds.o[+i].t, u.size);
      const cur = { ...(typeof (u.opts || {})[i] === 'object' && u.opts[i] ? u.opts[i] : {}) }; const used = Object.values(cur).reduce((a, n) => a + n, 0);
      if (+dd > 0 && used >= max) return; cur[ci] = Math.max(0, (cur[ci] || 0) + +dd); u.opts = { ...(u.opts || {}), [i]: cur }; }); }
    if ((b = q('[data-optn]'))) { const [id, i, dd] = b.dataset.optn.split('|'); return change(() => { const u = U(id); const c = ED.cat.find(x => x.key === u.key); const max = optMax(c.ds.o[+i].t, u.size);
      u.opts = { ...(u.opts || {}), [i]: Math.max(0, Math.min(max, (+(u.opts || {})[i] || 0) + +dd)) }; }); }
    if ((b = q('[data-udup]'))) return change(() => { const u = U(b.dataset.udup); const n = { ...JSON.parse(JSON.stringify(u)), uid: uid(), warlord: false, lead: null, enh: null }; ED.list.units.splice(ED.list.units.indexOf(u) + 1, 0, n); ED.open.add(n.uid); });
    if ((b = q('[data-urm]'))) return change(() => { const id = b.dataset.urm; ED.list.units = ED.list.units.filter(x => x.uid !== id); for (const x of ED.list.units) if (x.lead === id) x.lead = null; });
    if ((b = q('[data-pick]'))) { ED.pick = !ED.pick; document.body.classList.toggle('lb-noscroll', ED.pick); return keepY(el); }
    if ((b = q('[data-goto]'))) { const t = el.querySelector('#lb-' + b.dataset.goto); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (q('[data-export]')) { const txt = exportText(ED.list, ED.fac, ED.cat, ED.dets);
      return modal(L('Liste exportieren', 'Export list'), `<textarea class="lb-exp" rows="16" readonly>${esc(txt)}</textarea>`, { submit: L('Kopieren', 'Copy'), wide: true }).then(ok => { if (ok) copy(txt); }); }
    if (q('[data-copy]')) return copy(exportText(ED.list, ED.fac, ED.cat, ED.dets));
    if (q('[data-ys]')) return yellowscribe();
    if (q('[data-dup]')) { const { name, ...data } = ED.list; try { const r = await db.insert('lb_lists', { name: (name + L(' (Kopie)', ' (copy)')).slice(0, 80), faction: ED.row.faction, points: validate(ED.list, ED.cat, ED.dets).pts, data }); toast(L('Kopie angelegt', 'Copy created')); location.hash = '#/listbuilder/' + r.id; } catch (err) { toast(err.message, true); } return; }
    if (q('[data-del]')) { if (!(await confirmBox(L(`„${ED.list.name}“ löschen?`, `Delete “${ED.list.name}”?`)))) return; clearTimeout(saveT); try { await db.remove('lb_lists', { id: ED.row.id }); location.hash = '#/listbuilder'; } catch (err) { toast(err.message, true); } }
  };
}
// Yellowscribe: the list goes to Yellowscribe (through our function) and comes back as a code for its Tabletop Simulator mod
async function yellowscribe() {
  const v = validate(ED.list, ED.cat, ED.dets); if (!v.rows.length) return toast(L('Die Liste ist leer.', 'The list is empty.'), true);
  const { toYellowscribe } = await import('./lb-tools.js?v=202612200229');
  const enh = ED.dets.filter(d => ED.list.dets.includes(d.n)).flatMap(d => d.e);
  const army = toYellowscribe(v.rows, { armyRule: (ED.rules || []).map(r => r[0]).join(', '), enh });
  toast(L('Erstelle Yellowscribe-Code …', 'Creating Yellowscribe code …'));
  let r; try { r = await db.fn('yellowscribe', { army }); } catch (err) { return toast(L('Yellowscribe nicht erreichbar: ', 'Yellowscribe not reachable: ') + err.message, true); }
  if (!r || !r.code) return toast(L('Yellowscribe hat keinen Code geliefert – bitte später nochmal.', 'Yellowscribe returned no code – please try again later.'), true);
  const ok = await modal('Yellowscribe', `<p class="ys-code num">${esc(r.code)}</p>
    <ol class="small ys-steps"><li>${esc(L('In Tabletop Simulator den Mod „Yellowscribe“ (Steam Workshop) laden.', 'Load the “Yellowscribe” mod (Steam Workshop) in Tabletop Simulator.'))}</li><li>${esc(L('Den Code in die Yellow Machine eingeben – sie legt alle Einheiten mit Werten, Waffen und Fähigkeiten an.', 'Enter the code in the Yellow Machine – it creates every unit with stats, weapons and abilities.'))}</li><li>${esc(L('Modelle selbst platzieren und die Yellowscribe-Daten draufziehen.', 'Place the models yourself and drag the Yellowscribe data onto them.'))}</li></ol>
    <p class="mute small">${esc(L('Der Code gilt bei Yellowscribe nur rund 10 Minuten – danach einfach neu erstellen.', 'The code is only valid for about 10 minutes at Yellowscribe – just create a new one afterwards.'))}</p>`, { submit: L('Code kopieren', 'Copy code') });
  if (ok) { try { await navigator.clipboard.writeText(r.code); toast(L('Code kopiert', 'Code copied')); } catch (_) {} }
}
async function copy(txt) {
  try { await navigator.clipboard.writeText(txt); toast(L('Liste in die Zwischenablage kopiert', 'List copied to the clipboard')); }
  catch (_) { toast(L('Kopieren nicht möglich – Text bitte markieren.', 'Could not copy – please select the text.'), true); }
}
