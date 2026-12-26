// Group orders (team jerseys …): every member with a player entry signs up with size, quantity and the name to print.
// Visible only to team members linked to a player (RLS: order_member()). The buyer of an order and admins see the
// full list, can export it, edit entries and close the order.
import { db } from './db.js?v=202612261401';
import { getLang } from './i18n.js?v=202612261401';
// price per piece: cents, or more digits when it is not a whole cent amount (e.g. 0,9514 € for a shared bulk price)
// effective price per piece: total cost split across everything ordered, else the fixed price
function pp(o) { if (o.total_cost != null) { const q = total(itemsOf(o)); return q ? +o.total_cost / q : null; } return o.price != null ? +o.price : null; }
const unitPrice = v => { const n = +v; return Math.abs(n * 100 - Math.round(n * 100)) < 1e-9 ? money(n) : n.toLocaleString(document.documentElement.lang === 'en' ? 'en-GB' : 'de-AT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 4, maximumFractionDigits: 4 }); };
import { state, can, myPlayer, esc, pname, players, fmtDate, toast, modal, confirmBox, pageHead, money, resizeImage, safeImg } from './core.js?v=202612261401';

const L = (de, en) => getLang() === 'de' ? de : en;
const today = () => new Date().toISOString().slice(0, 10);
let ORD = [], IT = [];
async function load() { [ORD, IT] = await Promise.all([db.list('orders', ['created_at', 'desc']), db.list('order_items', ['created_at', 'asc'])]); ORD = ORD || []; IT = IT || []; }
const uid = () => state.session && state.session.user.id;
const isBuyer = o => can('admin') || (o.buyer_player_id && o.buyer_player_id === myPlayer());
const isOpen = o => !o.closed && (!o.deadline || o.deadline >= today());
const itemsOf = o => IT.filter(i => i.order_id === o.id);
const mine = o => itemsOf(o).filter(i => i.user_id === uid());
const total = rs => rs.reduce((a, i) => a + (+i.qty || 0), 0);
// photos of the order (site files under assets/ or uploaded to the media bucket); tap to enlarge
const imgUrl = u => /^assets\/[\w/.-]+$/.test(String(u || '')) ? u : safeImg(u);
const imgsHtml = (o, small) => (o.images || []).map(imgUrl).filter(Boolean).length ? `<div class="ord-img${small ? ' sm' : ''}">${(o.images || []).map(imgUrl).filter(Boolean).map((u, i) => `<button type="button" class="ord-ph" data-oimg="${esc(u)}" aria-label="${esc(L('Foto vergrößern', 'Enlarge photo'))}"><img src="${esc(u)}" alt="${esc(o.title)} ${i + 1}" loading="lazy"></button>${!small && can('admin') ? `<button type="button" class="icon xs ord-phx" data-oimgdel="${o.id}|${i}" aria-label="${esc(L('Foto entfernen', 'Remove photo'))}">✕</button>` : ''}`).join('')}</div>` : '';
function zoom(u) { const d = document.createElement('div'); d.className = 'ord-zoom'; d.innerHTML = `<img src="${esc(u)}" alt=""><button type="button" aria-label="${esc(L('Schließen', 'Close'))}">✕</button>`; d.onclick = () => d.remove(); document.body.appendChild(d); }
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-oimg]'); if (b) { e.preventDefault(); zoom(b.dataset.oimg); } });
const defName = () => String(pname(myPlayer()) || '').toUpperCase().slice(0, 24);
// per person: pieces, amount and whether the buyer has marked it paid
function payRows(o) { const m = new Map(); for (const i of itemsOf(o)) m.set(i.player_id, (m.get(i.player_id) || 0) + (+i.qty || 0));
  return [...m].map(([pid, n]) => ({ pid, n, sum: pp(o) != null ? n * pp(o) : null, paid: !!(o.paid || {})[pid] })).sort((a, b) => pname(a.pid).localeCompare(pname(b.pid))); }
function payHtml(o, buyer) {
  const rs = payRows(o); if (!rs.length) return '';
  const tot = rs.reduce((a, r) => a + (r.sum || 0), 0), got = rs.filter(r => r.paid).reduce((a, r) => a + (r.sum || 0), 0);
  return `<h3>${esc(L('Bezahlung', 'Payment'))} <small class="mute">${pp(o) != null ? `${esc(unitPrice(pp(o)))} ${esc(L('pro Stück', 'per piece'))}` + (o.total_cost != null ? ` · ${esc(L(`${money(o.total_cost)} Gesamtkosten ÷ ${total(itemsOf(o))} Stück`, `${money(o.total_cost)} total cost ÷ ${total(itemsOf(o))} pieces`))}` : '') : esc(L('Preis noch offen', 'price not set yet'))}</small></h3>
    <div class="scroll"><table class="ord-t ord-pay"><thead><tr><th>${esc(L('Spieler', 'Player'))}</th><th class="num">${esc(L('Stück', 'Pcs'))}</th><th class="num">${esc(L('Gesamtpreis', 'Total'))}</th><th>Status</th></tr></thead><tbody>
    ${rs.map(r => `<tr class="${r.paid ? 'paid' : ''}"><td>${esc(pname(r.pid))}</td><td class="num">${r.n}</td><td class="num">${r.sum != null ? esc(money(r.sum)) : '–'}</td>
      <td>${buyer ? `<button type="button" class="ord-st${r.paid ? ' on' : ''}" data-opaid="${o.id}|${r.pid}">${esc(r.paid ? L('Bezahlt', 'Paid') : L('Unbezahlt', 'Unpaid'))}</button>` : `<span class="ord-st${r.paid ? ' on' : ''}">${esc(r.paid ? L('Bezahlt', 'Paid') : L('Unbezahlt', 'Unpaid'))}</span>`}</td></tr>`).join('')}</tbody>
    ${pp(o) != null ? `<tfoot><tr><th>${esc(L('Gesamt', 'Total'))}</th><th class="num">${total(itemsOf(o))}</th><th class="num">${esc(money(tot))}</th><th>${esc(L(`${money(got)} bezahlt · ${money(tot - got)} offen`, `${money(got)} paid · ${money(tot - got)} open`))}</th></tr></tfoot>` : ''}</table></div>`;
}
function bySize(o) { const m = new Map(o.sizes.map(s => [s, 0])); for (const i of itemsOf(o)) m.set(i.size, (m.get(i.size) || 0) + (+i.qty || 0)); return m; }
const statusChip = o => o.published === false ? `<span class="chip warn">${esc(L('Entwurf · nur für dich sichtbar', 'Draft · only you can see it'))}</span>` : o.closed ? `<span class="chip">${esc(L('geschlossen', 'closed'))}</span>` : o.deadline && o.deadline < today() ? `<span class="chip">${esc(L('Frist vorbei', 'deadline passed'))}</span>`
  : `<span class="chip ok">${esc(L('offen', 'open'))}${o.deadline ? ' · ' + esc(L('bis ', 'until ')) + esc(fmtDate(o.deadline)) : ''}</span>`;

// ---------- page #/orders
export async function orders(el) {
  el.innerHTML = pageHead(L('Sammelbestellungen', 'Group orders'), '') + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  try { await load(); } catch (e) { el.innerHTML = pageHead(L('Sammelbestellungen', 'Group orders'), '') + `<p class="err">${esc(e.message)}</p>`; return; }
  draw(el); bind(el);
}
function draw(el) {
  const open = ORD.filter(o => !o.closed), done = ORD.filter(o => o.closed);
  el.innerHTML = pageHead(L('Sammelbestellungen', 'Group orders'), L('Trag dich mit Größe, Anzahl und dem Namen ein, der aufgedruckt werden soll. Sichtbar nur für Mitglieder im Team.', 'Sign up with size, quantity and the name to print. Visible to team members only.'),
      can('admin') ? `<button type="button" class="btn primary" data-onew>+ ${esc(L('Neue Bestellung', 'New order'))}</button>` : '')
    + (open.length ? open.map(card).join('') : `<div class="empty">${esc(L('Gerade läuft keine Sammelbestellung.', 'No group order running right now.'))}</div>`)
    + (done.length ? `<details class="ord-old"><summary>${esc(L('Abgeschlossene Bestellungen', 'Closed orders'))} <small class="mute">${done.length}</small></summary>${done.map(card).join('')}</details>` : '');
}
function card(o) {
  const my = mine(o), all = itemsOf(o), sz = bySize(o), can2 = isOpen(o), buyer = isBuyer(o);
  const sizeSel = (i, dis) => `<select data-oi="${i.id}" data-k="size"${dis ? ' disabled' : ''}>${o.sizes.map(s => `<option${s === i.size ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>`;
  const qtySel = (i, dis) => `<input type="number" inputmode="numeric" min="1" max="1000" step="1" data-oi="${i.id}" data-k="qty" value="${esc(i.qty)}"${dis ? ' disabled' : ''}>`;
  const nameIn = (i, dis) => `<input data-oi="${i.id}" data-k="print_name" maxlength="24" value="${esc(i.print_name || '')}" placeholder="${esc(L('Name am Rücken', 'Name on the back'))}"${dis ? ' disabled' : ''}>`;
  const people = new Set(all.map(i => i.player_id)).size;
  return `<section class="card ord" data-order="${o.id}">
    <div class="ord-h"><h2>${esc(o.title)}</h2>${statusChip(o)}</div>
    ${o.descr ? `<p>${esc(o.descr)}</p>` : ''}${imgsHtml(o)}
    ${can('admin') ? `<label class="btn ghost sm ord-up">${esc(L('+ Foto hinzufügen', '+ Add photo'))}<input type="file" accept="image/*" data-oup="${o.id}" hidden></label>` : ''}
    ${o.buyer_player_id ? `<p class="mute small">${esc(L('Bestellt von', 'Ordered by'))} <b>${esc(pname(o.buyer_player_id))}</b>${buyer ? ` · ${esc(o.reserve_ok ? L('auch für Anwärter & Ersatzspieler', 'also for prospects & reserves') : L('nur Mitglieder', 'members only'))}` : ''}</p>` : ''}
    <h3>${esc(L('Deine Bestellung', 'Your order'))}</h3>
    ${my.length ? `<div class="ord-mine">${my.map(i => `<div class="ord-row${o.ask_size === false ? ' nosz' : ''}${o.ask_name === false ? ' nonm' : ''}">${o.ask_size === false ? '' : `<label><span>${esc(L('Größe', 'Size'))}</span>${sizeSel(i, !can2)}</label>`}<label><span>${esc(L('Anzahl', 'Qty'))}</span>${qtySel(i, !can2)}</label>${o.ask_name === false ? '' : `<label class="ord-name"><span>Name</span>${nameIn(i, !can2)}</label>`}${can2 ? `<button type="button" class="icon xs" data-odel="${i.id}" aria-label="${esc(L('Entfernen', 'Remove'))}">✕</button>` : ''}</div>`).join('')}</div>`
      : `<p class="mute">${esc(can2 ? L('Du hast dich noch nicht eingetragen.', 'You have not signed up yet.') : L('Du hast nichts bestellt.', 'You did not order anything.'))}</p>`}
    ${can2 ? `<button type="button" class="btn ${my.length ? 'ghost' : 'primary'}" data-oadd="${o.id}">+ ${esc(my.length ? (o.ask_size === false && o.ask_name === false ? L('Weitere Zeile', 'Another line') : L('Weiteres Stück', 'Another one')) : L('Eintragen', 'Sign up'))}</button>` : ''}
    <h3>${esc(L('Übersicht', 'Overview'))} <small class="mute">${total(all)} ${esc(L('Stück', 'pcs'))} · ${people} ${esc(L(people === 1 ? 'Person' : 'Personen', people === 1 ? 'person' : 'people'))}</small></h3>
    ${o.ask_size === false ? '' : `<div class="ord-sz">${[...sz].map(([s, n]) => `<div><small>${esc(s)}</small><b class="num">${n}</b></div>`).join('')}</div>`}
    ${all.length ? `<div class="scroll"><table class="ord-t"><thead><tr><th>${esc(L('Spieler', 'Player'))}</th>${o.ask_size === false ? '' : `<th>${esc(L('Größe', 'Size'))}</th>`}<th>${esc(L('Anzahl', 'Qty'))}</th>${o.ask_name === false ? '' : '<th>Name</th>'}${buyer ? '<th></th>' : ''}</tr></thead><tbody>
      ${all.slice().sort((a, b) => pname(a.player_id).localeCompare(pname(b.player_id))).map(i => `<tr><td>${esc(pname(i.player_id))}</td>${o.ask_size === false ? '' : `<td>${buyer ? sizeSel(i) : esc(i.size)}</td>`}<td class="num">${buyer ? qtySel(i) : esc(i.qty)}</td>${o.ask_name === false ? '' : `<td>${buyer ? nameIn(i) : `<b>${esc(i.print_name || '–')}</b>`}</td>`}${buyer ? `<td><button type="button" class="icon xs" data-odel="${i.id}" aria-label="${esc(L('Entfernen', 'Remove'))}">✕</button></td>` : ''}</tr>`).join('')}</tbody></table></div>` : ''}
    ${payHtml(o, buyer)}
    ${o.pay_info && (my.length || buyer) ? `<div class="ord-bank"><b>${esc(L('Überweisen an', 'Transfer to'))}</b><pre>${esc(o.pay_info)}</pre>${my.length && pp(o) != null ? `<small>${esc(L(`Dein Betrag: ${money(total(my) * pp(o))} · Verwendungszweck: ${o.title} ${pname(myPlayer())}`, `Your amount: ${money(total(my) * pp(o))} · reference: ${o.title} ${pname(myPlayer())}`))}</small>` : ''}<button type="button" class="btn ghost sm" data-ocpy="${o.id}">${esc(L('Kopieren', 'Copy'))}</button></div>` : ''}
    ${buyer ? `<div class="ord-price"><label>${esc(L('Kontodaten für die Überweisung', 'Bank details for the transfer'))}<textarea rows="3" maxlength="300" data-opay="${o.id}" placeholder="${esc(L('Empfänger, IBAN, BIC', 'Recipient, IBAN, BIC'))}">${esc(o.pay_info || '')}</textarea></label></div>` : ''}
    ${buyer ? `<div class="ord-price"><label>${esc(L('Gesamtkosten (€) – werden auf alle bestellten Stück aufgeteilt', 'Total cost (€) – split across all ordered pieces'))}<input type="number" inputmode="decimal" min="0" step="any" data-ototal="${o.id}" value="${o.total_cost != null ? esc(o.total_cost) : ''}" placeholder="${esc(L('leer = fester Stückpreis', 'empty = fixed price per piece'))}"></label></div>` : ''}
    ${buyer ? `<div class="ord-price"><label>${esc(L('Preis pro Stück (€)', 'Price per piece (€)'))}<input type="number" inputmode="decimal" min="0" step="any" data-oprice="${o.id}" value="${o.price != null ? esc(o.price) : ''}" placeholder="z. B. 35"></label></div>` : ''}
    ${buyer ? `<div class="row-actions"><button type="button" class="btn ghost sm" data-ocopy="${o.id}">${esc(L('Liste kopieren', 'Copy list'))}</button><button type="button" class="btn ghost sm" data-ocsv="${o.id}">CSV</button>
      <button type="button" class="btn ghost sm" data-oclose="${o.id}">${esc(o.closed ? L('Wieder öffnen', 'Reopen') : L('Bestellung schließen', 'Close order'))}</button>${o.published === false ? `<button type="button" class="btn primary sm" data-opub="${o.id}">${esc(L('Für alle freischalten', 'Publish'))}</button>` : ''}${can('admin') ? `<button type="button" class="btn ghost sm" data-oedit="${o.id}">${esc(L('Bearbeiten', 'Edit'))}</button><button type="button" class="btn ghost sm danger-text" data-orm="${o.id}">${esc(L('Löschen', 'Delete'))}</button>` : ''}</div>
      ${!all.length ? '' : (() => { const miss = players().filter(p => p.active !== false && (!p.reserve || o.reserve_ok) && !all.some(i => i.player_id === p.id)); return miss.length ? `<p class="mute small">${esc(L('Noch nicht eingetragen: ', 'Not signed up yet: '))}${esc(miss.map(p => p.name).join(', '))}</p>` : ''; })()}` : ''}
  </section>`;
}
function listText(o) {
  const sz = bySize(o); const rows = itemsOf(o).slice().sort((a, b) => a.size.localeCompare(b.size) || pname(a.player_id).localeCompare(pname(b.player_id)));
  return `${o.title}\n${[...sz].map(([s, n]) => `${s}: ${n}`).join(' · ')} · ${L('gesamt', 'total')} ${total(itemsOf(o))}\n\n` + rows.map(i => `${i.qty}× ${i.size} – ${i.print_name || '(ohne Name)'} (${pname(i.player_id)})`).join('\n');
}
function bind(el) {
  const T = new Map();
  const save = (id, k, v) => { const i = IT.find(x => x.id === +id); if (!i) return; i[k] = v; clearTimeout(T.get(id)); T.set(id, setTimeout(async () => {
    try { await db.update('order_items', { id: +id }, { [k]: v, updated_at: new Date().toISOString() }); toast(L('Gespeichert', 'Saved')); } catch (e) { toast(e.message, true); } }, k === 'print_name' ? 600 : 0)); };
  el.oninput = e => { const t = e.target; if (t.dataset.oi && t.dataset.k === 'print_name') { const v = t.value.toUpperCase().slice(0, 24); if (t.value !== v) { const p = t.selectionStart; t.value = v; try { t.setSelectionRange(p, p); } catch (_) {} } save(t.dataset.oi, 'print_name', v); } };
  el.onchange = async e => { const t = e.target;
    if (t.dataset.oup && t.files && t.files[0]) { const o = ORD.find(x => x.id === +t.dataset.oup); try { const blob = await resizeImage(t.files[0], 1400); const url = await db.upload(`orders/${o.id}-${Date.now()}.jpg`, blob);
        const images = [...(o.images || []), url]; await db.update('orders', { id: o.id }, { images }); o.images = images; toast(L('Foto hinzugefügt', 'Photo added')); keep(el); } catch (err) { toast(err.message, true); } return; }
    if (t.dataset.opay) { const o = ORD.find(x => x.id === +t.dataset.opay); const v = t.value.trim().slice(0, 300) || null;
      try { await db.update('orders', { id: o.id }, { pay_info: v }); o.pay_info = v; toast(L('Kontodaten gespeichert', 'Bank details saved')); keep(el); } catch (err) { toast(err.message, true); } return; }
    if (t.dataset.ototal) { const o = ORD.find(x => x.id === +t.dataset.ototal); const v = t.value === '' ? null : Math.max(0, Math.round(+String(t.value).replace(',', '.') * 100) / 100);
      try { await db.update('orders', { id: o.id }, { total_cost: v }); o.total_cost = v; toast(L('Gesamtkosten gespeichert', 'Total cost saved')); keep(el); } catch (err) { toast(err.message, true); } return; }
    if (t.dataset.oprice) { const o = ORD.find(x => x.id === +t.dataset.oprice); const v = t.value === '' ? null : Math.max(0, Math.round(+String(t.value).replace(',', '.') * 1e11) / 1e11);
      try { await db.update('orders', { id: o.id }, { price: v }); o.price = v; toast(L('Preis gespeichert', 'Price saved')); keep(el); } catch (err) { toast(err.message, true); } return; } if (t.dataset.oi && t.dataset.k !== 'print_name') { if (t.dataset.k === 'qty') { const n = Math.max(1, Math.min(1000, Math.round(+t.value) || 1)); t.value = n; save(t.dataset.oi, 'qty', n); } else save(t.dataset.oi, t.dataset.k, t.value); setTimeout(() => keep(el), 50); } };
  el.onclick = async e => {
    const q = s => e.target.closest(s); let b;
    if ((b = q('[data-oadd]'))) { const o = ORD.find(x => x.id === +b.dataset.oadd); if (!o) return;
      try { const r = await db.insert('order_items', { order_id: o.id, user_id: uid(), player_id: myPlayer(), size: o.ask_size === false ? '' : o.sizes.includes('L') ? 'L' : o.sizes[0], qty: 1, print_name: o.ask_name === false || mine(o).length ? '' : defName() }); IT.push(r); keep(el);
        const inp = el.querySelector(`input[data-oi="${r.id}"]`); if (inp) inp.focus(); } catch (err) { toast(err.message, true); } return; }
    if ((b = q('[data-odel]'))) { const id = +b.dataset.odel; if (!(await confirmBox(L('Eintrag entfernen?', 'Remove entry?')))) return;
      try { await db.remove('order_items', { id }); IT = IT.filter(i => i.id !== id); keep(el); } catch (err) { toast(err.message, true); } return; }
    if ((b = q('[data-ocopy]'))) { const o = ORD.find(x => x.id === +b.dataset.ocopy); try { await navigator.clipboard.writeText(listText(o)); toast(L('Liste kopiert', 'List copied')); } catch (_) { modal(o.title, `<textarea rows="14" readonly>${esc(listText(o))}</textarea>`, { submit: 'OK', single: true }); } return; }
    if ((b = q('[data-ocsv]'))) { const o = ORD.find(x => x.id === +b.dataset.ocsv); const c = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = '\ufeff' + [['Spieler', 'Größe', 'Anzahl', 'Name', 'Preis', 'Bezahlt'], ...itemsOf(o).map(i => [pname(i.player_id), i.size, i.qty, i.print_name, pp(o) != null ? String(pp(o) * i.qty).replace('.', ',') : '', (o.paid || {})[i.player_id] ? 'ja' : 'nein'])].map(r => r.map(c).join(';')).join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `${o.title.replace(/[^\w-]+/g, '_')}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); return; }
    if ((b = q('[data-oimgdel]'))) { const [oid, i] = b.dataset.oimgdel.split('|'); const o = ORD.find(x => x.id === +oid); if (!(await confirmBox(L('Foto entfernen?', 'Remove photo?')))) return;
      const images = (o.images || []).filter((_, k) => k !== +i); try { await db.update('orders', { id: o.id }, { images }); o.images = images; keep(el); } catch (err) { toast(err.message, true); } return; }
    if ((b = q('[data-ocpy]'))) { const o = ORD.find(x => x.id === +b.dataset.ocpy); try { await navigator.clipboard.writeText(o.pay_info || ''); toast(L('Kontodaten kopiert', 'Bank details copied')); } catch (_) {} return; }
    if ((b = q('[data-opaid]'))) { const [oid, pid] = b.dataset.opaid.split('|'); const o = ORD.find(x => x.id === +oid); const paid = { ...(o.paid || {}) };
      if (paid[pid]) delete paid[pid]; else paid[pid] = new Date().toISOString().slice(0, 10);
      try { await db.update('orders', { id: o.id }, { paid }); o.paid = paid; keep(el); } catch (err) { toast(err.message, true); } return; }
    if ((b = q('[data-opub]'))) { const o = ORD.find(x => x.id === +b.dataset.opub); if (!(await confirmBox(L(`„${o.title}“ für alle Mitglieder freischalten? Alle bekommen eine Benachrichtigung.`, `Publish “${o.title}” to all members? Everyone gets a notification.`), { title: L('Freischalten', 'Publish'), submit: L('Für alle freischalten', 'Publish') }))) return;
      try { await db.update('orders', { id: o.id }, { published: true }); o.published = true; keep(el); toast(L('Freigeschaltet', 'Published')); } catch (err) { toast(err.message, true); } return; }
    if ((b = q('[data-oclose]'))) { const o = ORD.find(x => x.id === +b.dataset.oclose); try { await db.update('orders', { id: o.id }, { closed: !o.closed }); o.closed = !o.closed; keep(el); } catch (err) { toast(err.message, true); } return; }
    if ((b = q('[data-orm]'))) { const o = ORD.find(x => x.id === +b.dataset.orm); if (!(await confirmBox(L(`„${o.title}“ mit allen Einträgen löschen?`, `Delete “${o.title}” with all entries?`)))) return;
      try { await db.remove('orders', { id: o.id }); ORD = ORD.filter(x => x !== o); IT = IT.filter(i => i.order_id !== o.id); keep(el); } catch (err) { toast(err.message, true); } return; }
    if ((b = q('[data-onew],[data-oedit]'))) { const o = b.dataset.oedit ? ORD.find(x => x.id === +b.dataset.oedit) : null;
      const f = await modal(o ? L('Bestellung bearbeiten', 'Edit order') : L('Neue Sammelbestellung', 'New group order'), `<label>${esc(L('Titel', 'Title'))}<input name="title" required maxlength="80" value="${esc(o ? o.title : L('Teamtrikots', 'Team jerseys'))}"></label>
        <label>${esc(L('Beschreibung', 'Description'))}<textarea name="descr" rows="3" maxlength="600">${esc(o ? o.descr || '' : '')}</textarea></label>
        <label>${esc(L('Größen (mit Komma getrennt)', 'Sizes (comma separated)'))}<input name="sizes" value="${esc((o ? o.sizes : ['S', 'M', 'L', 'XL']).join(', '))}"></label>
        <label>${esc(L('Preis pro Stück (€, optional)', 'Price per piece (€, optional)'))}<input type="number" step="any" min="0" name="price" value="${esc(o && o.price != null ? o.price : '')}"></label>
        <label>${esc(L('Eintragen bis', 'Sign up until'))}<input type="date" name="deadline" value="${esc(o && o.deadline || '')}"></label>
        <label class="chk"><input type="checkbox" name="ask_size"${!o || o.ask_size !== false ? ' checked' : ''}> ${esc(L('Größe abfragen', 'Ask for size'))}</label>
        <label class="chk"><input type="checkbox" name="ask_name"${!o || o.ask_name !== false ? ' checked' : ''}> ${esc(L('Namen zum Aufdrucken abfragen', 'Ask for a name to print'))}</label>
        <label class="chk"><input type="checkbox" name="reserve_ok"${o && o.reserve_ok ? ' checked' : ''}> ${esc(L('Auch für Anwärter & Ersatzspieler', 'Also for prospects & reserves'))}</label>
        ${o ? '' : `<label class="chk"><input type="checkbox" name="draft" checked> ${esc(L('Als Entwurf anlegen (nur der Besteller sieht sie)', 'Create as draft (only the buyer sees it)'))}</label>`}
        <label>${esc(L('Bestellt von', 'Ordered by'))}<select name="buyer"><option value="">–</option>${players().map(p => `<option value="${p.id}"${o && o.buyer_player_id === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>`, { submit: L('Speichern', 'Save') });
      if (!f) return; const row = { title: f.title.trim(), descr: f.descr.trim() || null, sizes: f.sizes.split(/[,;\s]+/).map(s => s.trim().toUpperCase()).filter(Boolean), deadline: f.deadline || null, buyer_player_id: f.buyer ? +f.buyer : null, price: f.price === '' ? null : +f.price, ask_size: !!f.ask_size, ask_name: !!f.ask_name, reserve_ok: !!f.reserve_ok, ...(o ? {} : { published: !f.draft }) };
      if (!row.sizes.length) row.sizes = ['S', 'M', 'L', 'XL'];
      try { if (o) { await db.update('orders', { id: o.id }, row); Object.assign(o, row); } else ORD.unshift(await db.insert('orders', row)); keep(el); } catch (err) { toast(err.message, true); } return; }
  };
}
const keep = el => { const y = scrollY; const open = el.querySelector('.ord-old')?.open; draw(el); if (open) el.querySelector('.ord-old').open = true; scrollTo(0, y); };

// ---------- card on the member home page: open orders, what I signed up for
export async function orderCard(box) {
  if (!box || !can('tracker')) return;
  try { await load(); } catch (_) { return; }
  const open = ORD.filter(o => o.published !== false).filter(o => isOpen(o) || (mine(o).length && pp(o) != null && !(o.paid || {})[myPlayer()])); if (!open.length) return;
  box.innerHTML = open.map(o => { const my = mine(o); const n = total(itemsOf(o));
    return `<section class="card ord-home"><div class="ord-h"><h2>👕 ${esc(o.title)}</h2>${statusChip(o)}</div>${imgsHtml(o, true)}
      ${my.length ? `<p>${esc(L('Du hast bestellt: ', 'Your order: '))}<b>${esc(my.map(i => `${i.qty}×${i.size ? ' ' + i.size : ''}${i.print_name ? ` „${i.print_name}“` : ''}`).join(', '))}</b></p>`
        : `<p><b>${esc(L('Du hast dich noch nicht eingetragen.', 'You have not signed up yet.'))}</b>${o.buyer_player_id ? ` <span class="mute">${esc(L('Bestellt wird von ', 'Ordered by '))}${esc(pname(o.buyer_player_id))}.</span>` : ''}</p>`}
      ${my.length && pp(o) != null ? (() => { const sum = total(my) * pp(o); const pd = !!(o.paid || {})[myPlayer()]; return `<p>${esc(L('Zu zahlen: ', 'To pay: '))}<b>${esc(money(sum))}</b> <span class="ord-st${pd ? ' on' : ''}">${esc(pd ? L('Bezahlt', 'Paid') : L('Unbezahlt', 'Unpaid'))}</span></p>${!pd && o.pay_info ? `<div class="ord-bank"><b>${esc(L('Überweisen an', 'Transfer to'))}</b><pre>${esc(o.pay_info)}</pre></div>` : ''}`; })() : ''}
      <p class="mute small">${esc(L(`Bisher ${n} Stück im Team.`, `${n} pieces in the team so far.`))}</p>
      <a class="btn ${my.length ? 'ghost' : 'primary'} sm" href="#/orders">${esc(my.length ? L('Ändern', 'Change') : L('Jetzt eintragen', 'Sign up now'))}</a></section>`; }).join('');
}
