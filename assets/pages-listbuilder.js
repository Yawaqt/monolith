// List builder (admins, in test): build army lists from the IRONBUILT community dataset (CC BY-SA 4.0; built twice a week into
// assets/data/ib/lb by tools/ib/build.mjs in the list builder's own format – datasheets, points, wargear, detachments, stratagems, enhancements).
// Detachments with Detachment Points, Force Disposition, units with sizes and loadouts, requisition thresholds (1st–2nd / 3rd+ costs),
// unit limits (Battleline / Dedicated Transport double, Epic Heroes 1), enhancements, leaders/support, warlord – checked live.
import { loadList, listHtml } from './lb-view.js?v=202612141102';
import { db, DEMO } from './db.js?v=202612141102';
import { getLang } from './i18n.js?v=202612141102';
import { esc, toast, modal, confirmBox, fmtDate } from './core.js?v=202612141102';
import { loState, loDefault, loCheck, loSlot, loOpt, loPicks, SIZES, DISPOSITIONS, kdcFactions, kdcMerge, kdcKey, catalog, detachments, priced, validate, limitOf, canLead, isLeader, optMax, loadoutLines, exportText, enhList, enhAllowed, dispoName, tierFor, GROUP_ORDER } from './lb-core.js?v=202612141102';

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
const GROUP_DE = { 'Epic Hero': 'Epic Heroes', Character: 'Characters', Battleline: 'Battleline', 'Dedicated Transport': 'Dedicated Transports', Other: L('Weitere Einheiten', 'Other datasheets') };
const uid = () => Math.random().toString(36).slice(2, 9);
const eyebrow = extra => `<p class="eyebrow"><a href="#/apps">← Apps</a> · ${extra ? `<a href="#/listbuilder">List Builder</a> · ${esc(extra)}` : 'List Builder'} <span class="tag">${esc(L('Test · nur Admins', 'Test · admins only'))}</span></p>`;

// ================= overview: saved lists + data status
export async function listbuilder(el, id) {
  if (id && /\/pdf$/.test(id)) return pdfView(el, id.replace(/\/pdf$/, ''));
  if (id) return editor(el, id);
  el.innerHTML = eyebrow() + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  let lists = [], ix = null, msMeta = null, lyMeta = null;
  try { [lists, ix, msMeta, lyMeta] = await Promise.all([db.list('lb_lists', ['updated_at', 'desc']), kidx().catch(() => null), get('missions'), get('layouts')]); } catch (e) { el.innerHTML = eyebrow() + `<p class="err">${esc(e.message)}</p>`; return; }
  const facs = kdcFactions(ix); const fName = k => (facs.find(f => f.key === kdcKey(k)) || {}).name || k;
  const ready = !!ix;
  el.innerHTML = eyebrow() + `<div class="lb-ov">
    <header class="lb-ov-h"><div><h1>List Builder</h1><p class="intro">${esc(L('Armeelisten nach den Regeln der 11. Edition – Datenblätter, Punkte und Detachments aus dem Community-Datensatz IRONBUILT.', 'Army lists by the 11th edition rules – datasheets, points and detachments from the IRONBUILT community dataset.'))}</p></div>
      <button type="button" class="btn primary" data-new${ready ? '' : ' disabled'}>+ ${esc(L('Neue Liste', 'New list'))}</button></header>
    ${lists.length ? `<div class="lb-lists">${lists.map(l => `<a class="lb-li" href="#/listbuilder/${l.id}"><div><b>${esc(l.name)}</b><span>${esc(fName(l.faction))} · ${esc((SIZES[(l.data || {}).size] || SIZES.strike).label)}</span></div><div class="lb-li-r"><b class="num">${l.points}</b><small>${esc(fmtDate(l.updated_at))}</small></div></a>`).join('')}</div>`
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
  el.onclick = async e => {
    const s = e.target.closest('[data-sync]');
    if (s) { if (DEMO) return toast(L('In der Demo nicht verfügbar.', 'Not available in the demo.'), true);
      s.disabled = true; const old = s.textContent; s.textContent = L('Lädt … (bis zu 1 Min.)', 'Loading … (up to 1 min)');
      try { const r = await db.fn('lb-sync', { source: s.dataset.sync }); cache.clear();
        toast(s.dataset.sync === 'layouts' ? L(`Layouts: ${r.layouts.matchups} Matchups aktualisiert`, `Layouts: ${r.layouts.matchups} matchups updated`) : s.dataset.sync === 'missions' ? L(`Mission Deck: ${r.missions.primary} Primary, ${r.missions.secondary} Secondary`, `Mission deck: ${r.missions.primary} primary, ${r.missions.secondary} secondary`) : s.dataset.sync === 'mfm' ? L(`MFM: ${r.mfm.factions} Fraktionen aktualisiert`, `MFM: ${r.mfm.factions} factions updated`) : L(`Wahapedia: ${r.wahapedia.datasheets} Datenblätter aktualisiert`, `Wahapedia: ${r.wahapedia.datasheets} datasheets updated`));
        return listbuilder(el); } catch (err) { toast(err.message, true); s.disabled = false; s.textContent = old; } return; }
    if (e.target.closest('[data-new]')) {
      const v = await modal(L('Neue Liste', 'New list'), `<label>${esc(L('Name', 'Name'))}<input name="name" required maxlength="80" value="${esc(L('Neue Liste', 'New list'))}"></label>
        <label>${esc(L('Fraktion', 'Faction'))}<select name="faction" required><option value="">–</option>${facs.map(f => `<option value="${esc(f.key)}">${esc(f.name)}</option>`).join('')}</select></label>
        <label>${esc(L('Spielgröße', 'Battle size'))}<select name="size">${Object.entries(SIZES).map(([k, s]) => `<option value="${k}"${k === 'strike' ? ' selected' : ''}>${esc(s.label)} (${s.pts})</option>`).join('')}</select></label>`, { submit: L('Anlegen', 'Create') });
      if (!v || !v.faction) return;
      try { const row = await db.insert('lb_lists', { name: v.name.trim() || 'Liste', faction: v.faction, points: 0, data: { size: v.size, dets: [], fd: '', units: [] } }); location.hash = '#/listbuilder/' + row.id; } catch (err) { toast(err.message, true); }
    }
  };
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
    ED = { row, list, fac, wh, mfm: null, par: null, cat: [], dets: detachments(wh, null, null), open: new Set(), pick: false, q: '', tab: 'army' };
    ED.cat = catalog(fac, wh, null, null, { legends: !!list.legends });
  } catch (e) { el.innerHTML = eyebrow() + `<p class="err">${esc(e.message)}</p>`; return; }
  render(el); bind(el);
}
let saveT = null;
function save() {
  clearTimeout(saveT); const { row, list } = ED;
  saveT = setTimeout(async () => { const v = validate(list, ED.cat, ED.dets); const { name, ...data } = list;
    try { await db.update('lb_lists', { id: row.id }, { name: name.trim() || 'Liste', points: v.pts, data, updated_at: new Date().toISOString() }); } catch (e) { toast(L('Speichern fehlgeschlagen: ', 'Save failed: ') + e.message, true); } }, 600);
}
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
    <div class="lb-grid"><main class="lb-main">${army(v, S)}${units(v, S)}${check(v)}
      <section class="lb-card lb-acts"><a class="btn primary" href="#/listbuilder/${ED.row.id}/pdf">${esc(L('PDF mit Datenblättern', 'PDF with datasheets'))}</a><button type="button" class="btn ghost" data-export>${esc(L('Liste exportieren', 'Export list'))}</button><button type="button" class="btn ghost" data-copy>${esc(L('Kopieren', 'Copy'))}</button><button type="button" class="btn ghost" data-dup>${esc(L('Duplizieren', 'Duplicate'))}</button><button type="button" class="btn ghost danger-text" data-del>${esc(L('Liste löschen', 'Delete list'))}</button></section></main>
      <aside class="lb-pick">${picker(v, S)}</aside></div>
    <button type="button" class="lb-fab" data-pick>+ ${esc(L('Einheit', 'Unit'))}</button></div>`;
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
    ${chosen.filter(d => (d.rule || []).length).map(d => `<details class="lb-ds"><summary>${esc(L('Regel, Stratagems und Enhancements', 'Rule, stratagems and enhancements'))}: ${esc(d.name)}</summary>${d.rule.map(([n, tx]) => `<p class="lb-tx"><b>${esc(n)}</b>${tx ? '\n' + esc(tx) : ''}</p>`).join('')}${(d.st || []).length ? `<p class="lb-l">${esc(L('Stratagems', 'Stratagems'))}</p><ul class="lb-ab">${d.st.map(x => `<li><b>${esc(x[0])}</b> · ${esc(x[2])} CP · <small class="mute">${esc(x[1])}</small><br><small><b>${esc(L('Wann', 'When'))}:</b> ${esc(x[3])}<br><b>${esc(L('Ziel', 'Target'))}:</b> ${esc(x[4])}<br><b>${esc(L('Effekt', 'Effect'))}:</b> ${esc(x[5])}</small></li>`).join('')}</ul>` : ''}${d.e.length ? `<ul class="lb-ab">${d.e.map(e => `<li><b>${esc(e.n)}</b> · ${e.pts} ${esc(L('Pkt', 'pts'))}${e.tx ? ' – ' + esc(e.tx) : ''}</li>`).join('')}</ul>` : ''}</details>`).join('')}
    <div class="lb-sub"><span>Force Disposition</span></div>
    <div class="lb-fd">${DISPOSITIONS.map(f => `<button type="button" data-fd="${esc(f)}" aria-pressed="${list.fd === f}"${avail.has(f) ? '' : ' disabled'}>${esc(f)}</button>`).join('')}</div>
    ${!avail.size ? `<p class="mute small">${esc(L('Die Dispositionen kommen von den gewählten Detachments.', 'Dispositions come from the chosen detachments.'))}</p>` : ''}</section>`;
}

// ---------- roster
function units(v, S) {
  const rows = v.rows; if (!rows.length) return `<section class="lb-card"><h2>${esc(L('Einheiten', 'Units'))}</h2><div class="empty">${esc(L('Noch keine Einheiten – rechts bzw. mit „+ Einheit“ hinzufügen.', 'No units yet – add them on the right or with “+ Unit”.'))}</div></section>`;
  const grp = r => r.c ? r.c.group : 'Other';
  const attached = r => r.u.lead && rows.some(x => x.u.uid === r.u.lead);
  const withGuests = rs => rs.flatMap(r => [unitCard(r, v, S), ...rows.filter(x => x.u.lead === r.u.uid).map(g => unitCard(g, v, S, true))]).join('');
  return `<section class="lb-card" id="lb-units"><h2>${esc(L('Einheiten', 'Units'))} <small class="mute">${rows.length}</small></h2>
    ${GROUP_ORDER.map(g => { const rs = rows.filter(r => grp(r) === g && !attached(r)); return rs.length ? `<div class="lb-g" data-g="${esc(g)}"><h3><span>${esc(GROUP_DE[g])} <small>${rs.length}</small></span><span class="num">${rs.reduce((a, r) => a + (r.pts || 0) + rows.filter(x => x.u.lead === r.u.uid).reduce((b, x) => b + (x.pts || 0), 0), 0)}</span></h3>${withGuests(rs)}</div>` : ''; }).join('')}</section>`;
}
// "Wyches #2 (10)" – which copy, so two units of the same datasheet can be told apart
function unitLabel(r, rows) { const same = rows.filter(x => x.u.key === r.u.key); const i = same.indexOf(r); return `${r.c ? r.c.name : '?'}${same.length > 1 ? ' #' + (i + 1) : ''}${r.u.size > 1 ? ` (${r.u.size})` : ''}`; }
function unitCard(r, v, S, guest) {
  const { u, c } = r; const open = ED.open.has(u.uid); const name = c ? c.name : L('Unbekannte Einheit', 'Unknown unit');
  const body = rows => rows.find(x => x.u.uid === u.lead);
  const att = u.lead ? body(v.rows) : null;
  const guests = v.rows.filter(x => x.u.lead === u.uid);
  const badges = [u.warlord ? '<span class="lb-b wl">Warlord</span>' : '', r.enh ? `<span class="lb-b en">${esc(r.enh.n)}</span>` : '', att && att.c ? `<span class="lb-b at">${esc(L('angeschlossen an', 'attached to'))} ${esc(unitLabel(att, v.rows))}</span>` : '', guests.length ? `<span class="lb-b gu">+ ${guests.map(g => esc(g.c ? g.c.name : '?')).join(', ')}</span>` : '', c && c.noMfm ? '<span class="lb-b wa">Wahapedia-Pkt</span>' : ''].join('');
  const tierTxt = c && c.tiers.length > 1 ? `<span class="lb-k">${r.k}.</span>` : '';
  const wgTxt = c ? c.wg.map(([d], i) => (u.wg || {})[i] ? `${(u.wg || {})[i]}× ${d.replace(/^per\s+/i, '')}` : '').filter(Boolean).join(', ') : '';
  const role = c ? c.group : 'Other';
  return `<article class="lb-u${open ? ' open' : ''}${guest ? ' guest' : ''}" data-uid="${u.uid}" data-g="${esc(role)}"><button type="button" class="lb-u-h" data-open="${u.uid}" aria-expanded="${open}">
      <span class="lb-u-n">${tierTxt}<b>${esc(name)}</b>${u.size > 1 ? `<small>${u.size} ${esc(L('Modelle', 'models'))}</small>` : ''}</span><span class="lb-u-p num">${r.pts}</span>${badges || wgTxt ? `<span class="lb-u-b">${badges}${wgTxt ? `<span class="lb-b wg">${esc(wgTxt)}</span>` : ''}</span>` : ''}</button>
    ${open && c ? unitBody(r, v, S) : ''}</article>`;
}
function unitBody(r, v, S) {
  const { u, c } = r; const parts = [];
  if (c.sizes.length > 1) parts.push(`<div class="lb-f"><span>${esc(L('Größe', 'Size'))}</span><div class="seg lb-sz">${c.sizes.map(n => { const z = tierFor(c.tiers, r.k).z.find(x => x[0] === n); return `<button type="button" data-usize="${u.uid}|${n}" aria-pressed="${u.size === n}">${n}${z ? ` <small>${z[1]}</small>` : ''}</button>`; }).join('')}</div></div>`);
  if (c.tiers.length > 1) parts.push(`<p class="lb-hint">${esc(L(`${r.k}. Einheit dieser Art – Kosten: ${tierLabel(tierFor(c.tiers, r.k))}`, `${ordinal(r.k)} unit of this kind – cost tier: ${tierLabel(tierFor(c.tiers, r.k))}`))}</p>`);
  if (c.isChar) parts.push(`<label class="lb-chk"><input type="checkbox" data-wl="${u.uid}"${u.warlord ? ' checked' : ''}><span>Warlord</span></label>`);
  const enh = enhList(ED.list, ED.dets).filter(e => (e.up || e.nc || (c.isChar && (!c.isEpic || e.eh))) && enhAllowed(e, c));
  if (enh.length) parts.push(`<label class="lb-f"><span>Enhancement</span><select data-enh="${u.uid}"><option value="">–</option>${enh.map(e => `<option value="${esc(e.n)}"${u.enh === e.n ? ' selected' : ''}>${esc(e.n)}${e.up ? ' (Upgrade)' : ''} · ${e.pts} ${esc(L('Pkt', 'pts'))}</option>`).join('')}</select></label>${r.enh && r.enh.tx ? `<p class="lb-tx">${esc(r.enh.tx)}</p>` : ''}`);
  if (isLeader(c)) { const cand = v.rows.filter(x => x.u.uid !== u.uid && x.c && canLead(c, x.c));
    parts.push(`<label class="lb-f"><span>${esc(c.support ? L('Support für', 'Support for') : L('Anschließen an', 'Attach to'))}</span><select data-lead="${u.uid}"><option value="">${esc(c.support ? L('– muss angeschlossen werden –', '– must be attached –') : L('– allein –', '– on its own –'))}</option>${cand.map(x => { const others = v.rows.filter(y => y.u.lead === x.u.uid && y.u.uid !== u.uid).map(y => y.c ? y.c.name : '?');
      return `<option value="${x.u.uid}"${u.lead === x.u.uid ? ' selected' : ''}>${esc(unitLabel(x, v.rows))}${others.length ? ' – ' + esc(L('schon mit', 'already with')) + ' ' + esc(others.join(', ')) : ''}</option>`; }).join('')}</select></label>`); }
  c.wg.forEach(([d, p], i) => { const n = (u.wg || {})[i] || 0; parts.push(`<div class="lb-f"><span>${esc(d.replace(/^per\s+/i, ''))} <small>+${p} ${esc(L('je', 'ea'))}</small></span><span class="lb-st"><button type="button" data-wg="${u.uid}|${i}|-1">−</button><b class="num">${n}</b><button type="button" data-wg="${u.uid}|${i}|1">+</button></span></div>`); });
  if (c.ds && c.ds.cm) parts.push(loEditor(c, u)); else if (c.ds) parts.push(loadout(c, u));
  if (c.ds) parts.push(`<details class="lb-ds"><summary>${esc(L('Datenblatt', 'Datasheet'))}</summary>${sheet(c.ds)}</details>`);
  parts.push(`<div class="lb-u-a"><button type="button" class="btn ghost sm" data-udup="${u.uid}">${esc(L('Duplizieren', 'Duplicate'))}</button><button type="button" class="btn ghost sm danger-text" data-urm="${u.uid}">${esc(L('Entfernen', 'Remove'))}</button></div>`);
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
function sheet(ds) {
  const m = ds.m.length ? `<div class="scroll"><table class="lb-t"><thead><tr><th></th><th>M</th><th>T</th><th>Sv</th><th>W</th><th>Ld</th><th>OC</th></tr></thead><tbody>${ds.m.map(x => `<tr><td>${esc(x[0])}${x[4] && x[4] !== '-' ? ` <small>${esc(x[4])}++</small>` : ''}</td><td>${esc(x[1])}</td><td>${esc(x[2])}</td><td>${esc(x[3])}</td><td>${esc(x[5])}</td><td>${esc(x[6])}</td><td>${esc(x[7])}</td></tr>`).join('')}</tbody></table></div>` : '';
  const w = ds.w.length ? `<div class="scroll"><table class="lb-t"><thead><tr><th>${esc(L('Waffe', 'Weapon'))}</th><th>${esc(L('R', 'Range'))}</th><th>A</th><th>BS/WS</th><th>S</th><th>AP</th><th>D</th></tr></thead><tbody>${ds.w.map(x => `<tr><td>${esc(x[0])}${x[8] ? `<small class="lb-wk">${esc(x[8])}</small>` : ''}</td><td>${esc(x[2] === 'Melee' ? 'Melee' : x[1])}</td><td>${esc(x[3])}</td><td>${esc(x[4])}</td><td>${esc(x[5])}</td><td>${esc(x[6])}</td><td>${esc(x[7])}</td></tr>`).join('')}</tbody></table></div>` : '';
  const ab = ds.ab.length ? `<ul class="lb-ab">${ds.ab.map(a => `<li><b>${esc(a[0])}${a[3] ? ' ' + esc(a[3]) : ''}</b>${a[2] ? ` – ${esc(a[2])}` : ` <small class="mute">${esc(a[1])}</small>`}</li>`).join('')}</ul>` : '';
  return m + w + ab + (ds.uc.length ? `<p class="lb-tx">${ds.uc.map(esc).join('<br>')}</p>` : '') + (ds.kw.length ? `<p class="mute small">${esc(ds.kw.join(', '))}</p>` : '') + (ds.lk ? `<p class="small"><a href="${esc(ds.lk)}" target="_blank" rel="noopener">Wahapedia ↗</a></p>` : '');
}
function check(v) {
  return `<section class="lb-card" id="lb-check"><h2>${esc(L('Prüfung', 'Checks'))}</h2>${v.msgs.length ? `<ul class="lb-msgs">${v.msgs.map(m => `<li class="${m.lvl}">${esc(m.m)}</li>`).join('')}</ul>` : `<p class="lb-okay">✓ ${esc(L('Die Liste erfüllt alle Bauregeln.', 'The list meets all muster rules.'))}</p>`}
    <p class="mute small">${esc(L('Geprüft: Punkte, Detachment Points, Unique-Tags, Force Disposition, Einheitenlimit (Battleline/Dedicated Transport doppelt, Epic Heroes 1×), Enhancements, Warlord, Leader/Support. Einschränkungen aus Detachment-Regeln und Ausrüstungstexten bitte selbst prüfen.', 'Checked: points, Detachment Points, Unique tags, Force Disposition, unit limit (Battleline/Dedicated Transport double, Epic Heroes 1×), enhancements, warlord, leaders/support. Please check restrictions from detachment rules and wargear texts yourself.'))}</p></section>`;
}

// ---------- unit picker
function picker(v, S) {
  const { cat, q, list } = ED; const qq = q.trim().toLowerCase(); const cnt = new Map(); for (const r of v.rows) cnt.set(r.u.key, (cnt.get(r.u.key) || 0) + 1);
  const items = cat.filter(c => !qq || c.name.toLowerCase().includes(qq) || (c.section || '').toLowerCase().includes(qq));
  const row = c => { const n = cnt.get(c.key) || 0, lim = limitOf(c, S); const nextT = tierFor(c.tiers, n + 1); const from = nextT.z.length ? Math.min(...nextT.z.map(z => z[1])) : 0;
    return `<button type="button" class="lb-pi" data-g="${esc(c.group)}" data-add="${esc(c.key)}"${n >= lim ? ' disabled' : ''}><span class="lb-pi-n"><b>${esc(c.name)}</b>${c.section ? `<small>${esc(c.section)}</small>` : ''}${c.noMfm ? '<small class="wa">Wahapedia-Pkt</small>' : ''}${c.pv ? `<small class="wa">${esc(L('Pkt vorläufig', 'pts provisional'))}</small>` : ''}</span><span class="lb-pi-p num">${from}</span><span class="lb-pi-c num${n ? ' has' : ''}">${n}/${lim}</span><span class="lb-pi-add" aria-hidden="true">+</span></button>`; };
  return `<div class="lb-pick-h"><b>${esc(L('Einheit hinzufügen', 'Add unit'))}</b><button type="button" class="icon lb-pick-x" data-pick aria-label="${esc(L('Schließen', 'Close'))}">✕</button></div>
    <input type="search" class="lb-q" data-q placeholder="${esc(L('Suchen …', 'Search …'))}" value="${esc(q)}">
    <label class="lb-chk small"><input type="checkbox" data-legends${list.legends ? ' checked' : ''}><span>Legends</span></label>
    <div class="lb-pick-list">${GROUP_ORDER.map(g => { const is = items.filter(c => c.group === g); return is.length ? `<h4>${esc(GROUP_DE[g])}</h4>${is.map(row).join('')}` : ''; }).join('') || `<p class="mute">${esc(L('Nichts gefunden.', 'Nothing found.'))}</p>`}</div>`;
}

// ---------- events
function bind(el) {
  const U = id => ED.list.units.find(x => x.uid === id);
  const change = (fn, rerender = true) => { fn(); save(); if (rerender) keepY(el); };
  el.oninput = e => {
    if (e.target.matches('[data-name]')) { ED.list.name = e.target.value; save(); return; }
    if (e.target.matches('[data-q]')) { ED.q = e.target.value; const v = validate(ED.list, ED.cat, ED.dets); const box = el.querySelector('.lb-pick'); const pos = e.target.selectionStart; box.innerHTML = picker(v, SIZES[ED.list.size] || SIZES.strike); const i = box.querySelector('[data-q]'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (_) {} }
  };
  el.onchange = e => {
    if (e.target.matches('[data-lop]')) { const [id, sid, gi] = e.target.dataset.lop.split('|'); const u = ED.list.units.find(x => x.uid === id); const c = u && ED.cat.find(x => x.key === u.key); if (!c || !c.ds || !c.ds.cm) return;
      const lo = loState(c.ds.cm, u); loOpt(c.ds.cm, lo, sid, +gi, e.target.value, 'set'); u.lo = lo; save(); return keepY(el); }
    const t = e.target, d = k => t.dataset[k];
    if (d('wl')) return change(() => { for (const x of ED.list.units) x.warlord = false; U(d('wl')).warlord = t.checked; });
    if (d('enh') !== undefined) return change(() => { U(d('enh')).enh = t.value || null; });
    if (d('lead') !== undefined) return change(() => { U(d('lead')).lead = t.value || null; });
    if (d('opt')) { const [id, i] = d('opt').split('|'); return change(() => { const u = U(id); u.opts = { ...(u.opts || {}), [i]: t.value ? +t.value : '' }; }); }
    if (d('optb')) { const [id, i] = d('optb').split('|'); return change(() => { const u = U(id); u.opts = { ...(u.opts || {}), [i]: t.checked }; }); }
    if (t.matches('[data-legends]')) return change(() => { ED.list.legends = t.checked; ED.cat = catalog(ED.fac, ED.wh, ED.mfm, ED.par, { legends: t.checked }); });
  };
  el.onclick = async e => {
    const q = s => e.target.closest(s); let b;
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
      if (c.isChar && !ED.list.units.some(x => x.warlord)) u.warlord = true;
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
    if (q('[data-dup]')) { const { name, ...data } = ED.list; try { const r = await db.insert('lb_lists', { name: (name + L(' (Kopie)', ' (copy)')).slice(0, 80), faction: ED.row.faction, points: validate(ED.list, ED.cat, ED.dets).pts, data }); toast(L('Kopie angelegt', 'Copy created')); location.hash = '#/listbuilder/' + r.id; } catch (err) { toast(err.message, true); } return; }
    if (q('[data-del]')) { if (!(await confirmBox(L(`„${ED.list.name}“ löschen?`, `Delete “${ED.list.name}”?`)))) return; clearTimeout(saveT); try { await db.remove('lb_lists', { id: ED.row.id }); location.hash = '#/listbuilder'; } catch (err) { toast(err.message, true); } }
  };
}
async function copy(txt) {
  try { await navigator.clipboard.writeText(txt); toast(L('Liste in die Zwischenablage kopiert', 'List copied to the clipboard')); }
  catch (_) { toast(L('Kopieren nicht möglich – Text bitte markieren.', 'Could not copy – please select the text.'), true); }
}
