// Models for sale – a private tool for the site owner: models with quantity, condition (NiB / built / primed / painted) and
// sales status (available / reserved / sold), the Siren Games price and a price 20 % below it.
// Only the owner sees his own rows (RLS: owner = auth.uid() and admin). Siren Games blocks automatic price queries
// (bot check), so the price is looked up with one click on the shop's search and typed in.
import { db } from './db.js?v=202701012022';
import { getLang } from './i18n.js?v=202701012022';
import { esc, toast, confirmBox, pageHead, money, opts, modal, resizeImage, safeImg } from './core.js?v=202701012022';
import { FACTIONS } from './data.js?v=202701012022';

const L = (de, en) => getLang() === 'de' ? de : en;
const COND = () => [['nib', 'NiB'], ['built', L('Zusammengebaut', 'Built')], ['primed', L('Grundiert', 'Primed')], ['painted', L('Bemalt', 'Painted')]];
const STAT = () => [['available', L('Verfügbar', 'Available')], ['reserved', L('Reserviert', 'Reserved')], ['paused', L('Nicht verfügbar', 'Unavailable')], ['sold', L('Verkauft', 'Sold')]];
const DISC = 0.8; // our price: 20 % below Siren Games
let ROWS = [], filter = 'open', q = '';
// factions folded shut (kept in this browser) and the faction last used for a new model
const NONE = '—';
const shut = (() => { try { return new Set(JSON.parse(localStorage.getItem('monolith.sales.shut') || '[]')); } catch (_) { return new Set(); } })();
const keepShut = () => { try { localStorage.setItem('monolith.sales.shut', JSON.stringify([...shut])); } catch (_) {} };
let lastFac = (() => { try { return localStorage.getItem('monolith.sales.fac') || ''; } catch (_) { return ''; } })();
const facOf = r => r.faction || NONE;
// "2×10" = 2 boxes of 10 models; without a box size just "2×"
const qtyTxt = r => r.per_box ? `${r.qty}×${r.per_box}` : (r.qty > 1 ? `${r.qty}×` : '');
const sirenSearch = name => 'https://www.sirengames.at/de/search?page=search&page_action=query&desc=on&sdesc=on&keywords=' + encodeURIComponent(String(name).replace(/^W40K:\s*/i, ''));
// own price: a typed-in sale price wins, otherwise 20 % below Siren Games
const auto = r => r.price != null ? Math.round(+r.price * DISC * 100) / 100 : null;
const our = r => r.sale_price != null ? +r.sale_price : auto(r);
const label = (list, k) => (list.find(x => x[0] === k) || [k, k])[1];

async function load() { ROWS = (await db.list('sale_items', ['sort', 'asc'])) || []; ROWS.sort((a, b) => (a.sort - b.sort) || (a.id - b.id)); }
async function save(r, patch) { Object.assign(r, patch); try { await db.update('sale_items', { id: r.id }, Object.assign({ updated_at: new Date().toISOString() }, patch)); } catch (err) { toast(err.message, true); } }

export async function sales(el) {
  el.innerHTML = pageHead(L('Modelle zu verkaufen', 'Models for sale'), L('Nur für dich sichtbar.', 'Only visible to you.')) + `<p class="mute">…</p>`;
  try { await load(); } catch (err) { el.innerHTML = `<p class="notice bad">${esc(err.message)}</p>`; return; }
  render(el);
}
function render(el) {
  const shown = ROWS.filter(r => (filter === 'all' || (filter === 'open' ? r.status !== 'sold' : r.status === filter)) && (!q || r.name.toLowerCase().includes(q.toLowerCase())));
  const sum = (rs, f) => rs.reduce((a, r) => a + (f(r) != null ? f(r) * r.qty : 0), 0);
  const avail = ROWS.filter(r => r.status === 'available'), sold = ROWS.filter(r => r.status === 'sold');
  el.innerHTML = pageHead(L('Modelle zu verkaufen', 'Models for sale'), L('Nur für dich sichtbar. Preis von Siren Games eintragen (🔎 öffnet die Suche dort) – der Verkaufspreis mit −20 % wird berechnet, du kannst ihn aber überschreiben.', 'Only visible to you. Enter the Siren Games price (🔎 opens their search) – the sale price at −20 % is calculated, but you can override it.'), `<label class="btn ghost sm" title="${esc(L('Mehrere Fotos auf einmal hochladen und den Modellen zuordnen', 'Upload many photos at once and assign them to models'))}">📷 ${esc(L('Fotos zuordnen', 'Assign photos'))}<input type="file" accept="image/*" multiple data-spfiles hidden></label><button class="btn primary sm" data-sshare>🔗 ${esc(L('Link teilen', 'Share link'))}</button><button class="btn ghost sm" data-scopy>${esc(L('Verkaufsliste kopieren', 'Copy sale list'))}</button>`) + `
    <div class="tiles sale-tiles"><div class="tile main"><div class="tile-l">${esc(L('Verfügbar', 'Available'))}</div><div class="tile-big num">${money(sum(avail, our))}</div><div class="tile-s">${avail.reduce((a, r) => a + r.qty, 0)} ${esc(L('Stück', 'pieces'))} · Siren ${money(sum(avail, r => r.price))}</div></div>
      <div class="tile"><div class="tile-l">${esc(L('Verkauft', 'Sold'))}</div><div class="tile-big num">${money(sum(sold, our))}</div><div class="tile-s">${sold.reduce((a, r) => a + r.qty, 0)} ${esc(L('Stück', 'pieces'))}</div></div></div>
    <form class="card sale-add" data-sadd><div class="sale-add-g">
      <label>${esc(L('Modell', 'Model'))}<input name="name" required maxlength="200" placeholder="${esc(L('z. B. Battle Sisters Squad', 'e.g. Battle Sisters Squad'))}" autocomplete="off"></label>
      <label>${esc(L('Fraktion', 'Faction'))}<select name="faction">${opts(FACTIONS, lastFac, '–')}</select></label>
      <label>${esc(L('Anzahl', 'Qty'))}<input name="qty" type="number" min="1" max="9999" value="1" inputmode="numeric"></label>
      <label title="${esc(L('Modelle pro Box', 'Models per box'))}">${esc(L('Pro Box', 'Per box'))}<input name="per_box" type="number" min="1" max="500" inputmode="numeric" placeholder="z. B. 10"></label>
      <label>${esc(L('Zustand', 'Condition'))}<select name="condition">${opts(COND(), 'nib')}</select></label>
      <label>${esc(L('Siren-Preis (€)', 'Siren price (€)'))}<input name="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="z. B. 10"></label>
      <button class="btn primary">${esc(L('Hinzufügen', 'Add'))}</button></div></form>
    <div class="sale-bar"><div class="chips">${[['open', L('Offen', 'Open')], ...STAT(), ['all', L('Alle', 'All')]].map(([k, l]) => `<button type="button" class="chip${filter === k ? ' on' : ''}" data-sf="${k}">${esc(l)} <small>${k === 'all' ? ROWS.length : k === 'open' ? ROWS.filter(r => r.status !== 'sold').length : ROWS.filter(r => r.status === k).length}</small></button>`).join('')}</div>
      <input type="search" data-sq value="${esc(q)}" placeholder="${esc(L('Suchen …', 'Search …'))}" aria-label="${esc(L('Suchen', 'Search'))}"></div>
    ${shown.length ? `<div class="sale-gbar"><button type="button" class="btn ghost sm" data-sall="open">${esc(L('Alle aufklappen', 'Expand all'))}</button><button type="button" class="btn ghost sm" data-sall="shut">${esc(L('Alle zuklappen', 'Collapse all'))}</button></div>
      ${groups(shown).map(([f, rs]) => `<details class="sale-g" data-sg="${esc(f)}"${shut.has(f) ? '' : ' open'}><summary><b>${esc(f === NONE ? L('Ohne Fraktion', 'No faction') : f)}</b><span class="mute">${rs.reduce((a, r) => a + r.qty, 0)} ${esc(L('Stück', 'pcs'))}</span><span class="num sale-gsum">${money(sum(rs.filter(r => r.status !== 'sold'), our))}</span></summary>
      <div class="scroll"><table class="sale-t"><thead><tr><th>${esc(L('Modell', 'Model'))}</th><th>${esc(L('Anz.', 'Qty'))}</th><th>${esc(L('Zustand', 'Condition'))}</th><th>${esc(L('Status', 'Status'))}</th><th>Siren</th><th>${esc(L('Verkauf', 'Sale'))}</th><th>${esc(L('Summe', 'Total'))}</th><th></th></tr></thead><tbody>
      ${rs.map(rowHtml).join('')}</tbody></table></div></details>`).join('')}`
      : `<p class="mute">${esc(ROWS.length ? L('Nichts in dieser Ansicht.', 'Nothing in this view.') : L('Noch keine Modelle – oben eintragen.', 'No models yet – add them above.'))}</p>`}`;
  bind(el);
}
function groups(rs) {
  const m = new Map(); for (const r of rs) { const f = facOf(r); if (!m.has(f)) m.set(f, []); m.get(f).push(r); }
  for (const l of m.values()) l.sort((a, b) => a.name.localeCompare(b.name));
  return [...m].sort((a, b) => (a[0] === NONE) - (b[0] === NONE) || a[0].localeCompare(b[0]));
}
function rowHtml(r) {
  const ph = (r.images || []).map(safeImg).filter(Boolean);
  return `<tr data-sr="${r.id}" class="st-${r.status}"><td><input data-k="name" value="${esc(r.name)}" maxlength="200" aria-label="${esc(L('Modell', 'Model'))}">
    <div class="sale-sub"><select data-k="faction" aria-label="${esc(L('Fraktion', 'Faction'))}">${opts(FACTIONS, r.faction || '', '–')}</select><input data-k="note" class="sale-note" value="${esc(r.note || '')}" maxlength="500" placeholder="${esc(L('Notiz', 'Note'))}" aria-label="${esc(L('Notiz', 'Note'))}"></div>
    <div class="sale-ph">${ph.map((u, i) => `<span class="sale-phi"><button type="button" data-simg="${esc(u)}" aria-label="${esc(L('Foto vergrößern', 'Enlarge photo'))}"><img src="${esc(u)}" alt="${esc(r.name)} ${i + 1}" loading="lazy"></button><button type="button" class="icon xs" data-simgdel="${r.id}|${i}" aria-label="${esc(L('Foto entfernen', 'Remove photo'))}">✕</button></span>`).join('')}
      ${ph.length < 12 ? `<label class="sale-phadd" title="${esc(L('Foto hinzufügen', 'Add photo'))}">📷<input type="file" accept="image/*" multiple data-sup="${r.id}" hidden></label>` : ''}</div></td>
    <td class="nowrap"><input data-k="qty" type="number" min="1" max="9999" value="${r.qty}" class="sale-n" aria-label="${esc(L('Anzahl', 'Qty'))}"><span class="mute">×</span><input data-k="per_box" type="number" min="1" max="500" value="${r.per_box || ''}" placeholder="${esc(L('Box', 'Box'))}" class="sale-n" title="${esc(L('Modelle pro Box, z. B. 10 → 2×10', 'Models per box, e.g. 10 → 2×10'))}" aria-label="${esc(L('Modelle pro Box', 'Models per box'))}"></td>
    <td><select data-k="condition" aria-label="${esc(L('Zustand', 'Condition'))}">${opts(COND(), r.condition)}</select></td>
    <td><select data-k="status" aria-label="Status">${opts(STAT(), r.status)}</select></td>
    <td class="nowrap"><input data-k="price" type="number" min="0" step="0.01" inputmode="decimal" value="${r.price != null ? esc(r.price) : ''}" class="sale-p" aria-label="Siren"> <a class="btn ghost sm" href="${esc(sirenSearch(r.name))}" target="_blank" rel="noopener" title="${esc(L('Bei Siren Games suchen', 'Search Siren Games'))}">🔎</a></td>
    <td class="nowrap"><input data-k="sale_price" type="number" min="0" step="0.01" inputmode="decimal" value="${r.sale_price != null ? esc(r.sale_price) : ''}" placeholder="${auto(r) != null ? esc(auto(r).toFixed(2)) : '−20 %'}" class="sale-p${r.sale_price != null ? ' sale-own' : ''}" title="${esc(L('Leer = Siren −20 %. Eigenen Preis eintragen, um ihn zu überschreiben.', 'Empty = Siren −20 %. Type a price to override it.'))}" aria-label="${esc(L('Verkaufspreis', 'Sale price'))}"></td>
    <td class="num">${our(r) != null ? money(our(r) * r.qty) : '–'}</td>
    <td><button type="button" class="icon xs" data-sdel="${r.id}" aria-label="${esc(L('Löschen', 'Delete'))}">✕</button></td></tr>`;
}
function bind(el) {
  // folding a faction is remembered (toggle does not bubble, so it is caught on the way down)
  if (!el._saleT) { el._saleT = true; el.addEventListener('toggle', e => { const d = e.target; if (!d.matches || !d.matches('[data-sg]')) return; if (d.open) shut.delete(d.dataset.sg); else shut.add(d.dataset.sg); keepShut(); }, true); }
  el.onsubmit = async e => { const f = e.target.closest('[data-sadd]'); if (!f) return; e.preventDefault();
    lastFac = f.faction.value; try { localStorage.setItem('monolith.sales.fac', lastFac); } catch (_) {}
    const row = { name: f.name.value.trim(), faction: f.faction.value || null, qty: Math.max(1, Math.min(9999, +f.qty.value || 1)), per_box: +f.per_box.value > 0 ? Math.min(500, Math.round(+f.per_box.value)) : null, condition: f.condition.value, status: 'available', price: f.price.value === '' ? null : Math.max(0, +String(f.price.value).replace(',', '.')), sort: ROWS.length ? Math.max(...ROWS.map(r => r.sort || 0)) + 1 : 0 };
    if (!row.name) return;
    try { const s = await db.insert('sale_items', row); ROWS.push(s); render(el); el.querySelector('[data-sadd] [name=name]')?.focus(); } catch (err) { toast(err.message, true); } };
  el.onclick = async e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sshare !== undefined) return shareDlg();
    if (b.dataset.sf) { filter = b.dataset.sf; return render(el); }
    if (b.dataset.sall) { const all = [...new Set(ROWS.map(facOf))]; if (b.dataset.sall === 'shut') all.forEach(f => shut.add(f)); else shut.clear(); keepShut(); return render(el); }
    if (b.dataset.simg) return modal(L('Foto', 'Photo'), `<img src="${esc(b.dataset.simg)}" alt="" class="sale-big">`, { submit: L('Schließen', 'Close'), wide: true, single: true });
    if (b.dataset.simgdel) { const [id, i] = b.dataset.simgdel.split('|'); const r = ROWS.find(x => x.id === +id); if (!r || !await confirmBox(L('Foto entfernen?', 'Remove photo?'), { title: r.name, submit: L('Entfernen', 'Remove') })) return;
      await save(r, { images: (r.images || []).filter((_, k) => k !== +i) }); return render(el); }
    if (b.dataset.sdel) { const r = ROWS.find(x => x.id === +b.dataset.sdel); if (!r || !await confirmBox(r.name)) return; try { await db.remove('sale_items', { id: r.id }); ROWS = ROWS.filter(x => x !== r); render(el); } catch (err) { toast(err.message, true); } return; }
    if (b.dataset.scopy !== undefined) { const txt = groups(ROWS.filter(r => r.status === 'available' || r.status === 'reserved')).map(([f, rs]) => `*${f === NONE ? L('Sonstiges', 'Other') : f}*\n` + rs.map(r => `${qtyTxt(r) || '1×'} ${r.name} (${label(COND(), r.condition)})${our(r) != null ? ` – ${money(our(r))}${r.qty > 1 ? ' ' + L('pro Stück', 'each') : ''}` : ''}${r.status === 'reserved' ? ' – ' + L('reserviert', 'reserved') : ''}`).join('\n')).join('\n\n');
      try { await navigator.clipboard.writeText(txt); toast(L('Verkaufsliste kopiert', 'Sale list copied')); } catch (_) { toast(txt); } } };
  el.onchange = async e => { const t = e.target;
    if (t.dataset.spfiles !== undefined) { const fs = [...(t.files || [])]; t.value = ''; if (fs.length) photoStack(el, fs); return; }
    if (t.dataset.sup && t.files && t.files.length) { const r = ROWS.find(x => x.id === +t.dataset.sup); if (!r) return; const imgs = [...(r.images || [])];
      toast(L('Lade Foto hoch …', 'Uploading photo …'));
      for (const file of [...t.files].slice(0, 12 - imgs.length)) { try { const blob = await resizeImage(file, 1600); const rnd = Math.random().toString(36).slice(2, 12);
        imgs.push(await db.upload(`sales/${rnd}-${Date.now()}.jpg`, blob)); } catch (err) { toast(err.message, true); } }
      await save(r, { images: imgs }); toast(L('Foto hinzugefügt', 'Photo added')); return render(el); }
    const tr = t.closest('[data-sr]'); if (!tr || !t.dataset.k) return; const r = ROWS.find(x => x.id === +tr.dataset.sr); if (!r) return; const k = t.dataset.k;
    let v = t.value; if (k === 'qty') v = Math.max(1, Math.min(9999, Math.round(+v) || 1)); if (k === 'per_box') v = +v > 0 ? Math.min(500, Math.round(+v)) : null; if (k === 'price' || k === 'sale_price') v = v === '' ? null : Math.max(0, Math.round(+String(v).replace(',', '.') * 100) / 100);
    if (k === 'name') { v = v.trim(); if (!v) { t.value = r.name; return; } } if (k === 'note') v = v.trim() || null; if (k === 'faction') v = v || null;
    save(r, { [k]: v }).then(() => { if (k === 'status' || k === 'qty' || k === 'price' || k === 'sale_price' || k === 'faction') render(el); }); };
  el.oninput = e => { const t = e.target; if (t.dataset.sq !== undefined) { q = t.value; const pos = t.selectionStart; render(el); const n = el.querySelector('[data-sq]'); n.focus(); n.setSelectionRange(pos, pos); } };
}

// ---------------------------------------------------------------- share link: view-only page without an account (#/sale/<code>)
const shareUrl = code => `${location.origin}${location.pathname}#/sale/${code}`;
async function shareDlg() {
  let sh = null; try { sh = ((await db.list('sale_shares')) || [])[0] || null; } catch (err) { return toast(err.message, true); }
  const link = sh ? shareUrl(sh.code) : '';
  const wa = link ? `https://wa.me/?text=${encodeURIComponent(L('Modelle zu verkaufen:', 'Models for sale:') + ' ' + link)}` : '';
  await modal(L('Verkaufsliste teilen', 'Share sale list'), `<p class="mute">${esc(L('Wer den Link hat, sieht die verfügbaren und reservierten Modelle mit Fotos und Preisen – ohne Account und ohne etwas ändern zu können. Notizen und verkaufte Modelle sind nicht dabei.', 'Anyone with the link sees available and reserved models with photos and prices – no account, read-only. Notes and sold models are not included.'))}</p>
    ${link ? `<div class="share-link"><input readonly value="${esc(link)}" aria-label="Link"><button type="button" class="btn ghost sm" data-copy>${esc(L('Kopieren', 'Copy'))}</button></div>
      <div class="form-actions"><a class="btn ghost sm" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a><a class="btn ghost sm" href="${esc(link)}" target="_blank" rel="noopener">${esc(L('Ansehen', 'Open'))}</a><button type="button" class="btn ghost sm" data-kill>${esc(L('Link deaktivieren', 'Disable link'))}</button></div>`
      : `<button type="button" class="btn primary" data-make>${esc(L('Link erstellen', 'Create link'))}</button>`}`, { submit: L('Schließen', 'Close'), single: true, onOpen: f => {
    f.addEventListener('click', async ev => {
      const b = ev.target.closest('button'); if (!b) return;
      const close = () => { const m = document.querySelector('#modal'); m.classList.remove('on'); m.innerHTML = ''; };
      if (b.dataset.copy !== undefined) { try { await navigator.clipboard.writeText(link); toast(L('Link kopiert', 'Link copied')); } catch (_) { f.querySelector('.share-link input').select(); } }
      if (b.dataset.make !== undefined) { const code = [...crypto.getRandomValues(new Uint8Array(16))].map(x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
        try { await db.insert('sale_shares', { code }); } catch (err) { return toast(err.message, true); } close(); shareDlg(); }
      if (b.dataset.kill !== undefined) { if (!await confirmBox(L('Link deaktivieren? Der alte Link funktioniert dann nicht mehr.', 'Disable the link? The old link will stop working.'))) return;
        try { await db.remove('sale_shares', { code: sh.code }); toast(L('Link deaktiviert', 'Link disabled')); } catch (err) { return toast(err.message, true); } close(); }
    });
  } });
}

export async function publicSales(el, code) {
  const title = L('Modelle zu verkaufen', 'Models for sale');
  let data; try { data = await db.rpc('public_sales', { p_code: code }); } catch (err) { el.innerHTML = `<div class="notice bad">${esc(err.message)}</div>`; return; }
  if (!data || data.error) { el.innerHTML = pageHead(title, '') + `<div class="notice">${esc(L('Dieser Link ist nicht (mehr) gültig.', 'This link is not valid (anymore).'))}</div>`; return; }
  const items = data.items || [];
  const cn = Object.fromEntries(COND()), sn = Object.fromEntries(STAT());
  const gs = groups(items.map(r => Object.assign({ id: 0 }, r)));
  const cards = rs => rs.map(r => { const ph = (r.images || []).map(safeImg).filter(Boolean); const p = our(r);
    return `<article class="ps-card${r.status === 'reserved' ? ' res' : ''}">${ph.length ? `<div class="ps-ph">${ph.map((u, i) => `<button type="button" data-simg="${esc(u)}" aria-label="${esc(L('Foto vergrößern', 'Enlarge photo'))}"><img src="${esc(u)}" alt="${esc(r.name)} ${i + 1}" loading="lazy"></button>`).join('')}</div>` : ''}
      <div class="ps-b"><h3>${qtyTxt(r) ? `<span class="mute">${esc(qtyTxt(r))}</span> ` : ''}${esc(r.name)}</h3><p class="mute">${esc(cn[r.condition] || r.condition || '')}${r.status === 'reserved' ? ` · <b class="ps-rs">${esc(sn.reserved)}</b>` : ''}</p>
      <p class="ps-pr">${p != null ? `<b class="num">${money(p)}</b>${r.per_box ? ` <span class="mute">${esc(L('pro Box', 'per box'))}</span>` : r.qty > 1 ? ` <span class="mute">${esc(L('pro Stück', 'each'))}</span>` : ''} ${r.price != null && +r.price > p ? `<s class="mute num">${money(r.price)}</s>` : ''}` : `<span class="mute">${esc(L('Preis auf Anfrage', 'Price on request'))}</span>`}</p></div></article>`; }).join('');
  el.innerHTML = pageHead(title, L('Neupreis (Siren Games) durchgestrichen.', 'New price (Siren Games) crossed out.')) +
    (items.length ? gs.map(([f, rs]) => `<details class="sale-g ps-g" open><summary><b>${esc(f === NONE ? L('Sonstiges', 'Other') : f)}</b><span class="mute">${rs.reduce((a, r) => a + r.qty, 0)} ${esc(L('Stück', 'pcs'))}</span></summary><div class="ps-grid">${cards(rs)}</div></details>`).join('')
      : `<div class="notice">${esc(L('Gerade ist nichts zu verkaufen.', 'Nothing for sale right now.'))}</div>`);
  el.onclick = ev => { const b = ev.target.closest('[data-simg]'); if (b) modal(L('Foto', 'Photo'), `<img src="${esc(b.dataset.simg)}" alt="" class="sale-big">`, { submit: L('Schließen', 'Close'), wide: true, single: true }); };
}

// ---------------------------------------------------------------- photo stack: pick many photos at once, then tap the model for each one
function photoStack(el, files) {
  const list = files.filter(f => /^image\//.test(f.type)).slice(0, 100); if (!list.length) return;
  const urls = list.map(f => URL.createObjectURL(f));
  let i = 0, last = null, fq = '', busy = false, added = 0;
  const ov = document.createElement('div'); ov.className = 'sp-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
  document.body.appendChild(ov); document.body.classList.add('sp-lock');
  const done = () => { urls.forEach(u => URL.revokeObjectURL(u)); ov.remove(); document.body.classList.remove('sp-lock'); document.removeEventListener('keydown', key);
    if (added) toast(L(`${added} Foto(s) zugeordnet`, `${added} photo(s) assigned`)); render(el); };
  const key = e => { if (e.key === 'Escape') done(); };
  document.addEventListener('keydown', key);
  const nm = r => `${esc(r.name)}${qtyTxt(r) ? ` <span class="mute">${esc(qtyTxt(r))}</span>` : ''}`;
  const cand = () => ROWS.filter(r => r.status !== 'sold' && (!fq || (r.name + ' ' + (r.faction || '')).toLowerCase().includes(fq.toLowerCase())));
  const listHtml = () => { const gs = groups(cand()); return gs.length ? gs.map(([f, rs]) => `<h4>${esc(f === NONE ? L('Ohne Fraktion', 'No faction') : f)}</h4>${rs.map(r => { const ph = (r.images || []).map(safeImg).filter(Boolean); const full = ph.length >= 12;
      return `<button type="button" class="sp-m${r === last ? ' last' : ''}" data-spa="${r.id}"${full ? ' disabled' : ''}>${ph[0] ? `<img src="${esc(ph[0])}" alt="">` : '<span class="sp-noimg">📷</span>'}<span class="sp-mn">${nm(r)}</span><span class="mute">${ph.length ? ph.length + ' 📷' : ''}</span></button>`; }).join('')}`).join('')
    : `<p class="mute">${esc(L('Kein Modell gefunden.', 'No model found.'))}</p>`; };
  const draw = () => {
    if (i >= list.length) return done();
    ov.innerHTML = `<div class="sp-top"><b>${esc(L('Foto', 'Photo'))} ${i + 1} / ${list.length}</b><span class="mute">${added ? esc(L(`${added} zugeordnet`, `${added} assigned`)) : ''}</span><button type="button" class="btn ghost sm" data-spx>${esc(L('Fertig', 'Done'))}</button></div>
      <div class="sp-body"><div class="sp-img"><img src="${urls[i]}" alt="${esc(L('Foto', 'Photo'))} ${i + 1}"></div>
      <div class="sp-side"><div class="sp-act">${last ? `<button type="button" class="btn primary" data-spa="${last.id}">＋ ${esc(L('Auch zu', 'Also to'))}: ${esc(last.name)}</button>` : ''}<button type="button" class="btn ghost" data-spskip>${esc(L('Überspringen', 'Skip'))}</button></div>
      <input type="search" data-spq value="${esc(fq)}" placeholder="${esc(L('Modell suchen …', 'Search model …'))}" aria-label="${esc(L('Modell suchen', 'Search model'))}">
      <div class="sp-list">${listHtml()}</div></div></div>`;
  };
  ov.addEventListener('input', e => { if (e.target.matches('[data-spq]')) { fq = e.target.value; ov.querySelector('.sp-list').innerHTML = listHtml(); } });
  ov.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || busy) return;
    if (b.dataset.spx !== undefined) return done();
    if (b.dataset.spskip !== undefined) { i++; return draw(); }
    if (b.dataset.spa) { const r = ROWS.find(x => x.id === +b.dataset.spa); if (!r) return;
      busy = true; ov.classList.add('busy'); b.textContent = L('Lade hoch …', 'Uploading …');
      try { const blob = await resizeImage(list[i], 1600); const rnd = Math.random().toString(36).slice(2, 12);
        const url = await db.upload(`sales/${rnd}-${Date.now()}.jpg`, blob);
        await save(r, { images: [...(r.images || []), url].slice(0, 12) }); last = r; added++; i++; fq = ''; }
      catch (err) { toast(err.message, true); }
      busy = false; ov.classList.remove('busy'); draw(); }
  });
  draw();
}
