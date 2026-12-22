// Models for sale – a private tool for the site owner: models with quantity, condition (NiB / built / primed / painted) and
// sales status (available / reserved / sold), the Siren Games price and a price 20 % below it.
// Only the owner sees his own rows (RLS: owner = auth.uid() and admin). Siren Games blocks automatic price queries
// (bot check), so the price is looked up with one click on the shop's search and typed in.
import { db } from './db.js?v=202612221341';
import { getLang } from './i18n.js?v=202612221341';
import { esc, toast, confirmBox, pageHead, money, opts } from './core.js?v=202612221341';

const L = (de, en) => getLang() === 'de' ? de : en;
const COND = () => [['nib', 'NiB'], ['built', L('Zusammengebaut', 'Built')], ['primed', L('Grundiert', 'Primed')], ['painted', L('Bemalt', 'Painted')]];
const STAT = () => [['available', L('Verfügbar', 'Available')], ['reserved', L('Reserviert', 'Reserved')], ['sold', L('Verkauft', 'Sold')]];
const DISC = 0.8; // our price: 20 % below Siren Games
let ROWS = [], filter = 'open', q = '';
const sirenSearch = name => 'https://www.sirengames.at/de/search?page=search&page_action=query&desc=on&sdesc=on&keywords=' + encodeURIComponent(String(name).replace(/^W40K:\s*/i, ''));
const our = r => r.price != null ? Math.round(+r.price * DISC * 100) / 100 : null;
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
  el.innerHTML = pageHead(L('Modelle zu verkaufen', 'Models for sale'), L('Nur für dich sichtbar. Preis von Siren Games eintragen (🔎 öffnet die Suche dort) – der Verkaufspreis mit −20 % wird berechnet.', 'Only visible to you. Enter the Siren Games price (🔎 opens their search) – the sale price at −20 % is calculated.'), `<button class="btn ghost sm" data-scopy>${esc(L('Verkaufsliste kopieren', 'Copy sale list'))}</button>`) + `
    <div class="tiles sale-tiles"><div class="tile main"><div class="tile-l">${esc(L('Verfügbar', 'Available'))}</div><div class="tile-big num">${money(sum(avail, our))}</div><div class="tile-s">${avail.reduce((a, r) => a + r.qty, 0)} ${esc(L('Stück', 'pieces'))} · Siren ${money(sum(avail, r => r.price))}</div></div>
      <div class="tile"><div class="tile-l">${esc(L('Verkauft', 'Sold'))}</div><div class="tile-big num">${money(sum(sold, our))}</div><div class="tile-s">${sold.reduce((a, r) => a + r.qty, 0)} ${esc(L('Stück', 'pieces'))}</div></div></div>
    <form class="card sale-add" data-sadd><div class="sale-add-g">
      <label>${esc(L('Modell', 'Model'))}<input name="name" required maxlength="200" placeholder="${esc(L('z. B. Battle Sisters Squad', 'e.g. Battle Sisters Squad'))}" autocomplete="off"></label>
      <label>${esc(L('Anzahl', 'Qty'))}<input name="qty" type="number" min="1" max="9999" value="1" inputmode="numeric"></label>
      <label>${esc(L('Zustand', 'Condition'))}<select name="condition">${opts(COND(), 'nib')}</select></label>
      <label>${esc(L('Siren-Preis (€)', 'Siren price (€)'))}<input name="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="${esc(L('optional', 'optional'))}"></label>
      <button class="btn primary">${esc(L('Hinzufügen', 'Add'))}</button></div></form>
    <div class="sale-bar"><div class="chips">${[['open', L('Offen', 'Open')], ...STAT(), ['all', L('Alle', 'All')]].map(([k, l]) => `<button type="button" class="chip${filter === k ? ' on' : ''}" data-sf="${k}">${esc(l)} <small>${k === 'all' ? ROWS.length : k === 'open' ? ROWS.filter(r => r.status !== 'sold').length : ROWS.filter(r => r.status === k).length}</small></button>`).join('')}</div>
      <input type="search" data-sq value="${esc(q)}" placeholder="${esc(L('Suchen …', 'Search …'))}" aria-label="${esc(L('Suchen', 'Search'))}"></div>
    ${shown.length ? `<div class="scroll"><table class="sale-t"><thead><tr><th>${esc(L('Modell', 'Model'))}</th><th>${esc(L('Anz.', 'Qty'))}</th><th>${esc(L('Zustand', 'Condition'))}</th><th>${esc(L('Status', 'Status'))}</th><th>Siren</th><th>−20 %</th><th>${esc(L('Summe', 'Total'))}</th><th></th></tr></thead><tbody>
      ${shown.map(r => `<tr data-sr="${r.id}" class="st-${r.status}"><td><input data-k="name" value="${esc(r.name)}" maxlength="200" aria-label="${esc(L('Modell', 'Model'))}"><input data-k="note" class="sale-note" value="${esc(r.note || '')}" maxlength="500" placeholder="${esc(L('Notiz', 'Note'))}" aria-label="${esc(L('Notiz', 'Note'))}"></td>
        <td><input data-k="qty" type="number" min="1" max="9999" value="${r.qty}" class="sale-n" aria-label="${esc(L('Anzahl', 'Qty'))}"></td>
        <td><select data-k="condition" aria-label="${esc(L('Zustand', 'Condition'))}">${opts(COND(), r.condition)}</select></td>
        <td><select data-k="status" aria-label="Status">${opts(STAT(), r.status)}</select></td>
        <td class="nowrap"><input data-k="price" type="number" min="0" step="0.01" inputmode="decimal" value="${r.price != null ? esc(r.price) : ''}" class="sale-p" aria-label="Siren"> <a class="btn ghost sm" href="${esc(sirenSearch(r.name))}" target="_blank" rel="noopener" title="${esc(L('Bei Siren Games suchen', 'Search Siren Games'))}">🔎</a></td>
        <td class="num"><b data-our="${r.id}">${our(r) != null ? money(our(r)) : '–'}</b></td>
        <td class="num" data-tot="${r.id}">${our(r) != null ? money(our(r) * r.qty) : '–'}</td>
        <td><button type="button" class="icon xs" data-sdel="${r.id}" aria-label="${esc(L('Löschen', 'Delete'))}">✕</button></td></tr>`).join('')}</tbody></table></div>`
      : `<p class="mute">${esc(ROWS.length ? L('Nichts in dieser Ansicht.', 'Nothing in this view.') : L('Noch keine Modelle – oben eintragen.', 'No models yet – add them above.'))}</p>`}`;
  bind(el);
}
function bind(el) {
  el.onsubmit = async e => { const f = e.target.closest('[data-sadd]'); if (!f) return; e.preventDefault();
    const row = { name: f.name.value.trim(), qty: Math.max(1, Math.min(9999, +f.qty.value || 1)), condition: f.condition.value, status: 'available', price: f.price.value === '' ? null : Math.max(0, +String(f.price.value).replace(',', '.')), sort: ROWS.length ? Math.max(...ROWS.map(r => r.sort || 0)) + 1 : 0 };
    if (!row.name) return;
    try { const s = await db.insert('sale_items', row); ROWS.push(s); render(el); el.querySelector('[data-sadd] [name=name]')?.focus(); } catch (err) { toast(err.message, true); } };
  el.onclick = async e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sf) { filter = b.dataset.sf; return render(el); }
    if (b.dataset.sdel) { const r = ROWS.find(x => x.id === +b.dataset.sdel); if (!r || !await confirmBox(r.name)) return; try { await db.remove('sale_items', { id: r.id }); ROWS = ROWS.filter(x => x !== r); render(el); } catch (err) { toast(err.message, true); } return; }
    if (b.dataset.scopy !== undefined) { const txt = ROWS.filter(r => r.status !== 'sold').map(r => `${r.qty}× ${r.name} (${label(COND(), r.condition)})${our(r) != null ? ` – ${money(our(r))}${r.qty > 1 ? ' ' + L('pro Stück', 'each') : ''}` : ''}${r.status === 'reserved' ? ' – ' + L('reserviert', 'reserved') : ''}`).join('\n');
      try { await navigator.clipboard.writeText(txt); toast(L('Verkaufsliste kopiert', 'Sale list copied')); } catch (_) { toast(txt); } } };
  el.onchange = e => { const t = e.target; const tr = t.closest('[data-sr]'); if (!tr || !t.dataset.k) return; const r = ROWS.find(x => x.id === +tr.dataset.sr); if (!r) return; const k = t.dataset.k;
    let v = t.value; if (k === 'qty') v = Math.max(1, Math.min(9999, Math.round(+v) || 1)); if (k === 'price') v = v === '' ? null : Math.max(0, Math.round(+String(v).replace(',', '.') * 100) / 100);
    if (k === 'name') { v = v.trim(); if (!v) { t.value = r.name; return; } } if (k === 'note') v = v.trim() || null;
    save(r, { [k]: v }).then(() => { if (k === 'status' || k === 'qty' || k === 'price') render(el); }); };
  el.oninput = e => { const t = e.target; if (t.dataset.sq !== undefined) { q = t.value; const pos = t.selectionStart; render(el); const n = el.querySelector('[data-sq]'); n.focus(); n.setSelectionRange(pos, pos); } };
}
