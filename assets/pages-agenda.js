// Discussion lists ("Besprechungen"): lists of points to talk about. Miki and David (the owners) create lists and points
// and add team members to a list; members see only their lists and can vote and/or comment, depending on the point.
// Access is enforced in the database (supabase/agenda.sql); this page only shows what the database returns.
import { db } from './db.js?v=202612011645';
import { getLang } from './i18n.js?v=202612011645';
import { state, esc, $, toast, modal, confirmBox, pageHead } from './core.js?v=202612011645';

const L = (de, en) => getLang() === 'de' ? de : en;
const MODES = () => [['both', L('Abstimmung + Kommentare', 'Vote + comments')], ['vote', L('Abstimmung', 'Vote')], ['comment', L('Kommentare', 'Comments')], ['none', L('Nur Info', 'Info only')]];
const MODE_HINT = () => ({ both: L('Auswählen und eigene Antwort schreiben', 'Choose and write an own answer'), vote: L('Nur aus den Antworten auswählen', 'Only choose from the answers'), comment: L('Freie Antworten und Kommentare', 'Free answers and comments'), none: L('Nur zur Info, keine Antworten', 'Information only, no answers') });
const EYE = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7c1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
const DEF_OPTS = () => [L('Ja', 'Yes'), L('Nein', 'No'), L('Enthaltung', 'Abstain')];
const canVote = it => it.mode === 'vote' || it.mode === 'both';
const canComment = it => it.mode === 'comment' || it.mode === 'both';
const when = iso => { const d = new Date(iso); const same = d.toDateString() === new Date().toDateString();
  return same ? d.toLocaleTimeString(getLang() === 'de' ? 'de-AT' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(getLang() === 'de' ? 'de-AT' : 'en-GB', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(getLang() === 'de' ? 'de-AT' : 'en-GB', { hour: '2-digit', minute: '2-digit' }); };

let D = null; // loaded data
let showClosed = false, drafts = {}, timer = null;
export async function access() {
  if (!state.session) return false;
  try { const r = await db.rpc('agenda_access'); return r === true; } catch (e) { return false; }
}
async function load() {
  const [owner, people, lists, members, items, votes, comments] = await Promise.all([
    db.rpc('agenda_owner').catch(() => false), db.rpc('agenda_people').catch(() => []),
    db.list('agenda_lists', ['updated_at', 'desc']), db.list('agenda_members'), db.list('agenda_items', ['position']), db.list('agenda_votes'), db.list('agenda_comments', ['created_at'])]);
  const names = new Map((people || []).map(p => [p.id, p.name]));
  D = { owner: owner === true, people: people || [], names, lists, members, items, votes, comments };
}
const me = () => state.me && state.me.id;
const nameOf = id => (D.names.get(id)) || (id === me() ? (state.me.display_name || '?') : '?');
const ownerNames = () => D.people.filter(p => p.owner).map(p => p.name);

// ---------------------------------------------------------------- overview
export async function agenda(el, id) {
  clearInterval(timer);
  el.innerHTML = `<p class="mute">${esc(L('Lädt …', 'Loading…'))}</p>`;
  try { await load(); } catch (e) { el.innerHTML = `<div class="notice bad">${esc(e.message)}</div>`; return; }
  if (id) return detail(el, +id);
  draw(el);
  timer = setInterval(() => refresh(el, null), 30000);
}
async function refresh(el, id) {
  if (!document.body.contains(el) || document.hidden) { if (!document.body.contains(el)) clearInterval(timer); return; }
  if (document.activeElement && /TEXTAREA|INPUT/.test(document.activeElement.tagName) && document.activeElement.value) return; // do not disturb someone typing
  try { await load(); } catch (e) { return; }
  id ? drawDetail(el, id) : draw(el);
}
function draw(el) {
  const lists = D.lists.filter(l => showClosed || !l.closed);
  const card = l => { const its = D.items.filter(i => i.list_id === l.id); const open = its.filter(i => !i.done).length;
    const mem = D.members.filter(m => m.list_id === l.id).map(m => nameOf(m.user_id));
    const mine = its.filter(i => !i.done && canVote(i) && !D.votes.some(v => v.item_id === i.id && v.user_id === me())).length;
    return `<a class="ag-card${l.closed ? ' closed' : ''}" href="#/agenda/${l.id}"><div class="ag-card-h"><h3>${esc(l.title)}</h3>${l.closed ? `<span class="tag">${esc(L('geschlossen', 'closed'))}</span>` : mine ? `<span class="badge" title="${esc(L('Offene Abstimmungen für dich', 'Votes waiting for you'))}">${mine}</span>` : ''}</div>
      ${l.description ? `<p class="mute ag-desc">${esc(l.description)}</p>` : ''}
      <div class="ag-meta"><span><b>${open}</b> ${esc(L('offen', 'open'))} · ${its.length - open} ${esc(L('erledigt', 'done'))}</span><span>${esc(mem.length ? mem.join(', ') : L('noch niemand hinzugefügt', 'nobody added yet'))}</span><span>${esc(when(l.updated_at))}</span></div></a>`; };
  el.innerHTML = pageHead(L('Besprechungen', 'Discussions'), L('Listen mit Punkten zum Besprechen. Sichtbar nur für Miki, David und die Leute, die zu einer Liste hinzugefügt wurden.', 'Lists of points to discuss. Only visible to Miki, David and the people added to a list.'),
      D.owner ? `<button type="button" class="btn primary" data-newlist>+ ${esc(L('Neue Liste', 'New list'))}</button>` : '') +
    (lists.length ? `<div class="ag-grid">${lists.map(card).join('')}</div>` : `<div class="empty">${esc(D.owner ? L('Noch keine Liste. Lege die erste an.', 'No list yet. Create the first one.') : L('Keine offenen Listen.', 'No open lists.'))}</div>`) +
    (D.lists.some(l => l.closed) ? `<p><label class="check"><input type="checkbox" data-showclosed${showClosed ? ' checked' : ''}> ${esc(L('Geschlossene Listen anzeigen', 'Show closed lists'))}</label></p>` : '');
  el.onclick = async e => {
    if (e.target.closest('[data-newlist]')) return editList(el, null);
  };
  el.onchange = e => { if (e.target.matches('[data-showclosed]')) { showClosed = e.target.checked; draw(el); } };
}
async function editList(el, l) {
  const r = await modal(l ? L('Liste bearbeiten', 'Edit list') : L('Neue Liste', 'New list'),
    `<label>${esc(L('Titel', 'Title'))}<input name="title" required maxlength="120" value="${esc(l ? l.title : '')}" placeholder="${esc(L('z. B. Teamtreffen Dezember', 'e.g. Team meeting December'))}"></label>
     <label>${esc(L('Beschreibung (optional)', 'Description (optional)'))}<textarea name="description" rows="3" maxlength="2000">${esc(l ? l.description || '' : '')}</textarea></label>`, { submit: l ? L('Speichern', 'Save') : L('Anlegen', 'Create') });
  if (!r || !r.title.trim()) return;
  try {
    const row = { title: r.title.trim(), description: r.description.trim() || null };
    if (l) { await db.update('agenda_lists', { id: l.id }, row); await load(); return drawDetail(el, l.id); }
    const n = await db.insert('agenda_lists', { ...row, updated_at: new Date().toISOString(), created_at: new Date().toISOString(), closed: false });
    location.hash = '#/agenda/' + n.id;
  } catch (e) { toast(L('Fehler: ', 'Error: ') + e.message, true); }
}

// ---------------------------------------------------------------- one list
function detail(el, id) {
  if (!D.lists.some(l => l.id === id)) { el.innerHTML = `<p><a href="#/agenda">← ${esc(L('Alle Listen', 'All lists'))}</a></p><div class="notice">${esc(L('Diese Liste gibt es nicht oder du bist nicht dabei.', 'This list does not exist or you are not part of it.'))}</div>`; return; }
  drawDetail(el, id);
  timer = setInterval(() => refresh(el, id), 20000);
}
function voteBlock(it, locked) {
  const vs = D.votes.filter(v => v.item_id === it.id); const mine = vs.find(v => v.user_id === me()); const total = vs.length;
  return `<div class="ag-vote" role="group" aria-label="${esc(L('Abstimmung', 'Vote'))}">${it.options.map((o, i) => { const who = vs.filter(v => v.choice === i); const pct = total ? Math.round(who.length / total * 100) : 0;
    return `<button type="button" class="ag-opt${mine && mine.choice === i ? ' on' : ''}" data-vote="${it.id}|${i}"${locked ? ' disabled' : ''} aria-pressed="${!!(mine && mine.choice === i)}">
      <span class="ag-opt-bar" style="width:${pct}%"></span><span class="ag-opt-l">${mine && mine.choice === i ? '✓ ' : ''}${esc(o)}</span><b class="num">${who.length}</b>
      ${who.length ? `<small>${esc(who.map(v => nameOf(v.user_id)).join(', '))}</small>` : ''}</button>`; }).join('')}
    <p class="mute small">${esc(total === 1 ? L('1 Stimme', '1 vote') : L(`${total} Stimmen`, `${total} votes`))}${!locked && mine ? ' · ' + esc(L('nochmal tippen zum Zurückziehen', 'tap again to withdraw')) : ''}</p></div>`;
}
function commentBlock(it, locked) {
  const cs = D.comments.filter(c => c.item_id === it.id);
  return `<div class="ag-comments">${cs.map(c => `<div class="ag-c"><div class="ag-c-h"><b>${esc(nameOf(c.user_id))}</b><span class="mute small">${esc(when(c.created_at))}</span>${c.user_id === me() || D.owner ? `<button type="button" class="link small" data-cdel="${c.id}" aria-label="${esc(L('Kommentar löschen', 'Delete comment'))}">✕</button>` : ''}</div><p>${esc(c.body)}</p></div>`).join('')}
    ${locked ? (cs.length ? '' : `<p class="mute small">${esc(L('Keine Kommentare.', 'No comments.'))}</p>`) : `<form class="ag-cform" data-cform="${it.id}"><textarea name="body" rows="1" maxlength="2000" placeholder="${esc(L('Antwort oder Kommentar …', 'Reply or comment…'))}" required>${esc(drafts[it.id] || '')}</textarea><button class="btn primary sm">${esc(L('Senden', 'Send'))}</button></form>`}</div>`;
}
function itemCard(it, n, list) {
  const locked = it.done || list.closed;
  const cc = D.comments.filter(c => c.item_id === it.id).length;
  return `<article class="ag-item${it.done ? ' done' : ''}${it.hidden ? ' hid' : ''}" id="ag-i${it.id}">
    <div class="ag-item-h">${D.owner ? `<label class="ag-done" title="${esc(L('Erledigt', 'Done'))}"><input type="checkbox" data-done="${it.id}"${it.done ? ' checked' : ''}${list.closed ? ' disabled' : ''} aria-label="${esc(L('Erledigt', 'Done'))}"></label>` : it.done ? '<span class="ag-check" aria-hidden="true">✓</span>' : `<span class="ag-num">${n}</span>`}
      <div class="ag-item-t"><h3>${esc(it.title)}</h3><span class="ag-mode">${esc(MODES().find(m => m[0] === it.mode)[1])}${canComment(it) && cc ? ` · ${cc} ${esc(cc === 1 ? L('Kommentar', 'comment') : L('Kommentare', 'comments'))}` : ''}</span></div>
      ${D.owner && !list.closed ? `<div class="ag-tools"><button type="button" class="icon" data-up="${it.id}" aria-label="${esc(L('Nach oben', 'Move up'))}">↑</button><button type="button" class="icon" data-down="${it.id}" aria-label="${esc(L('Nach unten', 'Move down'))}">↓</button><button type="button" class="icon${it.hidden ? ' on' : ''}" data-hide="${it.id}" aria-pressed="${!!it.hidden}" aria-label="${esc(it.hidden ? L('Für Teilnehmer einblenden', 'Show to participants') : L('Vor Teilnehmern verstecken', 'Hide from participants'))}" title="${esc(it.hidden ? L('Für Teilnehmer einblenden', 'Show to participants') : L('Vor Teilnehmern verstecken', 'Hide from participants'))}">${it.hidden ? EYE_OFF : EYE}</button><button type="button" class="icon" data-edit="${it.id}" aria-label="${esc(L('Bearbeiten', 'Edit'))}">✎</button></div>` : ''}</div>
    ${it.hidden ? `<p class="ag-hidden-tag">${EYE_OFF} ${esc(L('Versteckt · nur Miki und David sehen diesen Punkt', 'Hidden · only Miki and David see this point'))}</p>` : ''}
    ${it.details ? `<p class="ag-details">${esc(it.details)}</p>` : ''}
    ${canVote(it) ? voteBlock(it, locked) : ''}${canComment(it) ? commentBlock(it, locked) : ''}</article>`;
}
function drawDetail(el, id) {
  const l = D.lists.find(x => x.id === id); if (!l) { location.hash = '#/agenda'; return; }
  const items = D.items.filter(i => i.list_id === id).sort((a, b) => a.position - b.position || a.id - b.id);
  const open = items.filter(i => !i.done), done = items.filter(i => i.done);
  const mem = D.members.filter(m => m.list_id === id).map(m => nameOf(m.user_id));
  const lead = ownerNames();
  el.innerHTML = `<p class="eyebrow"><a href="#/agenda">← ${esc(L('Alle Listen', 'All lists'))}</a></p>
    <div class="page-head"><div><h1>${esc(l.title)}${l.closed ? ` <span class="tag">${esc(L('geschlossen', 'closed'))}</span>` : ''}</h1>${l.description ? `<p class="intro">${esc(l.description)}</p>` : ''}</div>
      ${D.owner ? `<div class="head-actions ag-head">${l.closed ? '' : `<button type="button" class="btn primary" data-newitem>+ ${esc(L('Punkt', 'Point'))}</button>`}<button type="button" class="btn ghost" data-members>${esc(L('Teilnehmer', 'People'))}</button><button type="button" class="btn ghost" data-editlist>${esc(L('Bearbeiten', 'Edit'))}</button>
        <button type="button" class="btn ghost" data-close>${esc(l.closed ? L('Wieder öffnen', 'Reopen') : L('Schließen', 'Close'))}</button><button type="button" class="btn ghost danger-t" data-dellist>${esc(L('Löschen', 'Delete'))}</button></div>` : ''}</div>
    <p class="ag-people">${lead.length ? `<span>${esc(L('Leitung', 'Lead'))}: <b>${esc(lead.join(', '))}</b></span>` : ''}<span>${esc(L('Dabei', 'With'))}: ${mem.length ? `<b>${esc(mem.join(', '))}</b>` : `<span class="mute">${esc(L('noch niemand', 'nobody yet'))}</span>`}</span></p>
    ${l.closed ? `<div class="notice">${esc(L('Diese Liste ist geschlossen – abstimmen und kommentieren geht nicht mehr.', 'This list is closed – voting and commenting are no longer possible.'))}</div>` : ''}
    <div class="ag-items">${open.map((it, i) => itemCard(it, i + 1, l)).join('') || `<div class="empty">${esc(D.owner ? L('Noch keine offenen Punkte. Füge oben einen hinzu.', 'No open points. Add one above.') : L('Keine offenen Punkte.', 'No open points.'))}</div>`}</div>
    ${done.length ? `<details class="ag-donebox"><summary>${esc(L('Erledigt', 'Done'))} (${done.length})</summary><div class="ag-items">${done.map((it, i) => itemCard(it, i + 1, l)).join('')}</div></details>` : ''}`;
  el.oninput = e => { const f = e.target.closest('[data-cform]'); if (f) { drafts[f.dataset.cform] = e.target.value; e.target.style.height = 'auto'; e.target.style.height = Math.min(220, e.target.scrollHeight) + 'px'; } };
  el.onsubmit = async e => { const f = e.target.closest('[data-cform]'); if (!f) return; e.preventDefault(); const body = f.body.value.trim(); if (!body) return;
    const btn = f.querySelector('button'); btn.disabled = true;
    try { await db.insert('agenda_comments', { item_id: +f.dataset.cform, user_id: me(), body, created_at: new Date().toISOString() }); delete drafts[f.dataset.cform]; await reload(el, id, +f.dataset.cform); }
    catch (err) { btn.disabled = false; toast(L('Fehler: ', 'Error: ') + err.message, true); } };
  el.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.closest('[data-cform]')) e.target.closest('form').requestSubmit(); };
  el.onchange = async e => { const d = e.target.closest('[data-done]'); if (!d) return;
    try { await db.update('agenda_items', { id: +d.dataset.done }, { done: d.checked }); await reload(el, id); } catch (err) { toast(err.message, true); } };
  el.onclick = async e => {
    const v = e.target.closest('[data-vote]'); if (v) { const [iid, ch] = v.dataset.vote.split('|').map(Number); const mine = D.votes.find(x => x.item_id === iid && x.user_id === me());
      try { if (mine && mine.choice === ch) await db.remove('agenda_votes', { item_id: iid, user_id: me() }); else await db.upsert('agenda_votes', { item_id: iid, user_id: me(), choice: ch, created_at: new Date().toISOString() }); await reload(el, id, iid); }
      catch (err) { toast(L('Fehler: ', 'Error: ') + err.message, true); } return; }
    const cd = e.target.closest('[data-cdel]'); if (cd) { if (!(await confirmBox(L('Diesen Kommentar löschen?', 'Delete this comment?')))) return; try { await db.remove('agenda_comments', { id: +cd.dataset.cdel }); await reload(el, id); } catch (err) { toast(err.message, true); } return; }
    if (!D.owner) return;
    if (e.target.closest('[data-newitem]')) return editItem(el, l, null);
    const hd = e.target.closest('[data-hide]'); if (hd) { const it = D.items.find(i => i.id === +hd.dataset.hide);
      try { await db.update('agenda_items', { id: it.id }, { hidden: !it.hidden }); await reload(el, id, it.id); toast(it.hidden ? L('Punkt wieder sichtbar', 'Point visible again') : L('Punkt versteckt – nur Miki und David sehen ihn', 'Point hidden – only Miki and David see it')); } catch (err) { toast(err.message, true); } return; }
    const ed = e.target.closest('[data-edit]'); if (ed) return editItem(el, l, D.items.find(i => i.id === +ed.dataset.edit));
    const up = e.target.closest('[data-up],[data-down]'); if (up) { const iid = +(up.dataset.up || up.dataset.down); const list = (D.items.find(i => i.id === iid).done ? done : open).slice(); const i = list.findIndex(x => x.id === iid); const j = up.dataset.up ? i - 1 : i + 1;
      if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]];
      try { await Promise.all(list.map((x, k) => x.position === k ? null : db.update('agenda_items', { id: x.id }, { position: k })).filter(Boolean)); await reload(el, id, iid); } catch (err) { toast(err.message, true); } return; }
    if (e.target.closest('[data-members]')) return editMembers(el, l);
    if (e.target.closest('[data-editlist]')) return editList(el, l);
    if (e.target.closest('[data-close]')) { try { await db.update('agenda_lists', { id }, { closed: !l.closed }); await reload(el, id); } catch (err) { toast(err.message, true); } return; }
    if (e.target.closest('[data-dellist]')) { if (!(await confirmBox(L(`Die Liste „${l.title}“ mit allen Punkten, Stimmen und Kommentaren löschen?`, `Delete the list “${l.title}” with all points, votes and comments?`)))) return;
      try { await db.remove('agenda_lists', { id }); location.hash = '#/agenda'; } catch (err) { toast(err.message, true); } }
  };
}
async function reload(el, id, focusItem) {
  const y = scrollY; await load(); drawDetail(el, id); scrollTo(0, y);
  if (focusItem) { const n = $('#ag-i' + focusItem); if (n && n.getBoundingClientRect().top < 0) n.scrollIntoView({ block: 'start' }); }
}
async function editItem(el, l, it) {
  const opts0 = it ? it.options : DEF_OPTS();
  const r = await modal(it ? L('Punkt bearbeiten', 'Edit point') : L('Neuer Punkt', 'New point'),
    `<label>${esc(L('Frage / Punkt', 'Question / point'))}<input name="title" required maxlength="200" value="${esc(it ? it.title : '')}"></label>
     <label>${esc(L('Details (optional)', 'Details (optional)'))}<textarea name="details" rows="3" maxlength="4000">${esc(it ? it.details || '' : '')}</textarea></label>
     ${it && D.lists.length > 1 ? `<label>${esc(L('Liste', 'List'))}<select name="list">${D.lists.map(x => `<option value="${x.id}"${x.id === l.id ? ' selected' : ''}>${esc(x.title)}${x.closed ? ' (' + esc(L('geschlossen', 'closed')) + ')' : ''}</option>`).join('')}</select></label>` : ''}
     ${it ? `<label class="check"><input type="checkbox" name="hidden"${it.hidden ? ' checked' : ''}> ${esc(L('Versteckt – nur Miki und David sehen diesen Punkt', 'Hidden – only Miki and David see this point'))}</label>` : ''}
     <div class="ag-modes-h">${esc(L('Wie können die Teilnehmer antworten?', 'How can people answer?'))}</div>
     <div class="ag-modes" role="radiogroup">${MODES().map(([k, lab]) => `<label class="ag-mt"><input type="radio" name="mode" value="${k}"${(it ? it.mode : 'both') === k ? ' checked' : ''}><span class="ag-mt-box"><b>${esc(lab)}</b><small>${esc(MODE_HINT()[k])}</small></span></label>`).join('')}</div>
     <label data-optbox>${esc(L('Antwortmöglichkeiten (eine pro Zeile, max. 10)', 'Choices (one per line, max 10)'))}<textarea name="options" rows="4">${esc(opts0.join('\n'))}</textarea></label>
     ${it && D.votes.some(v => v.item_id === it.id) ? `<p class="mute small">${esc(L('Achtung: Werden Antwortmöglichkeiten geändert, bleiben die Stimmen bei ihrer Position (1., 2., …).', 'Note: when choices change, votes keep their position (1st, 2nd, …).'))}</p>` : ''}
     ${it ? `<p><button type="button" class="btn ghost danger-t sm" data-delitem>${esc(L('Punkt löschen', 'Delete point'))}</button></p>` : ''}`,
    { submit: it ? L('Speichern', 'Save') : L('Hinzufügen', 'Add'), onOpen: f => {
      const box = f.querySelector('[data-optbox]'); const sync = () => { const m = f.querySelector('[name=mode]:checked').value; box.hidden = !(m === 'vote' || m === 'both'); };
      f.addEventListener('change', sync); sync();
      const del = f.querySelector('[data-delitem]'); if (del) del.onclick = async () => { if (!(await confirmBox(L('Diesen Punkt mit Stimmen und Kommentaren löschen?', 'Delete this point with its votes and comments?')))) return editItem(el, l, it);
        try { await db.remove('agenda_items', { id: it.id }); await reload(el, l.id); } catch (err) { toast(err.message, true); } };
    } });
  if (!r || !r.title || !r.title.trim()) return;
  let options = String(r.options || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 10);
  if ((r.mode === 'vote' || r.mode === 'both') && options.length < 2) { toast(L('Bitte mindestens zwei Antwortmöglichkeiten angeben.', 'Please give at least two choices.'), true); return editItem(el, l, it); }
  if (!options.length) options = DEF_OPTS();
  const row = { title: r.title.trim(), details: (r.details || '').trim() || null, mode: r.mode || 'both', options };
  const to = it && r.list ? +r.list : l.id;
  if (it) row.hidden = !!r.hidden;
  if (it && to !== l.id) row.position = Math.max(-1, ...D.items.filter(i => i.list_id === to).map(i => i.position)) + 1, row.list_id = to;
  try {
    if (it) { await db.update('agenda_items', { id: it.id }, row); if (to !== l.id) { const dest = D.lists.find(x => x.id === to); await reload(el, l.id); toast(L(`Verschoben nach „${dest.title}“`, `Moved to “${dest.title}”`)); return; } }
    else { const pos = Math.max(-1, ...D.items.filter(i => i.list_id === l.id).map(i => i.position)) + 1; await db.insert('agenda_items', { ...row, list_id: l.id, position: pos, done: false, created_at: new Date().toISOString() }); }
    await reload(el, l.id);
  } catch (err) { toast(L('Fehler: ', 'Error: ') + err.message, true); }
}
async function editMembers(el, l) {
  const cur = new Set(D.members.filter(m => m.list_id === l.id).map(m => m.user_id));
  const people = D.people.filter(p => !p.owner && p.id !== me());
  const r = await modal(L('Teilnehmer', 'People'), `<p class="mute">${esc(L('Wer diese Liste sehen, abstimmen und kommentieren darf. Miki und David sind immer dabei.', 'Who may see this list, vote and comment. Miki and David are always in.'))}</p>
    <div class="ag-pick">${people.map(p => `<label class="check"><input type="checkbox" name="u_${esc(p.id)}"${cur.has(p.id) ? ' checked' : ''}> ${esc(p.name)}</label>`).join('') || `<p class="mute">${esc(L('Keine Team-Mitglieder gefunden.', 'No team members found.'))}</p>`}</div>`, { submit: L('Speichern', 'Save') });
  if (!r) return;
  const want = new Set(Object.keys(r).filter(k => k.startsWith('u_') && r[k]).map(k => k.slice(2)));
  try {
    for (const u of want) if (!cur.has(u)) await db.insert('agenda_members', { list_id: l.id, user_id: u, added_at: new Date().toISOString() });
    for (const u of cur) if (!want.has(u) && people.some(p => p.id === u)) await db.remove('agenda_members', { list_id: l.id, user_id: u });
    await reload(el, l.id); toast(L('Gespeichert', 'Saved'));
  } catch (err) { toast(L('Fehler: ', 'Error: ') + err.message, true); }
}
