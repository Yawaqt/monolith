// Notifications (bell in the header): new events, team tournament pairings, mission tracker invitations and change requests.
// Rows are written by database triggers (public.notify); each account reads and marks only its own.
import { db, DEMO } from './db.js?v=202612101204';
import { getLang } from './i18n.js?v=202612101204';
import { state, esc } from './core.js?v=202612101204';

const L = (de, en) => getLang() === 'de' ? de : en;
let ROWS = [], timer = null, seen = new Set(), first = true;
const unread = () => ROWS.filter(n => !n.read_at);
const ago = ts => { const m = Math.round((Date.now() - new Date(ts)) / 60000); return m < 1 ? L('gerade eben', 'just now') : m < 60 ? L(`vor ${m} min`, `${m} min ago`) : m < 1440 ? L(`vor ${Math.round(m / 60)} h`, `${Math.round(m / 60)} h ago`) : new Date(ts).toLocaleDateString(getLang() === 'de' ? 'de-AT' : 'en-GB', { day: '2-digit', month: '2-digit' }); };

export const bellHtml = () => state.session ? `<button type="button" class="icon bell" data-bell aria-label="${esc(L('Benachrichtigungen', 'Notifications'))}" aria-expanded="false">🔔<span class="bell-n" ${unread().length ? '' : 'hidden'}>${unread().length > 9 ? '9+' : unread().length}</span></button>` : '';
function paintBadge() { document.querySelectorAll('.bell-n').forEach(b => { const n = unread().length; b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n); }); }

export async function loadNotes() {
  if (!state.session || DEMO) return;
  try { ROWS = (await db.list('notifications', ['created_at', 'desc'])) || []; } catch (_) { return; }
  // a new note while the tab is in the background: a system notification, if the person allowed it
  const fresh = unread().filter(n => !seen.has(n.id)); ROWS.forEach(n => seen.add(n.id));
  if (!first && fresh.length && document.visibilityState === 'hidden' && 'Notification' in window && Notification.permission === 'granted') {
    for (const n of fresh.slice(0, 3)) { try { const x = new Notification(n.title, { body: n.body || '', icon: 'assets/icon-192.png', tag: 'n' + n.id }); x.onclick = () => { focus(); if (n.link) location.hash = n.link.replace(/^#/, ''); }; } catch (_) {} } }
  first = false; paintBadge(); const p = document.getElementById('notes'); if (p && !p.hidden) paint(p);
}
export function startNotes() { clearInterval(timer); if (!state.session || DEMO) return; loadNotes(); timer = setInterval(loadNotes, 60000); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadNotes(); }); }

function paint(p) {
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  p.innerHTML = `<div class="notes-h"><b>${esc(L('Benachrichtigungen', 'Notifications'))}</b>${unread().length ? `<button type="button" class="btn ghost sm" data-nall>${esc(L('Alle gelesen', 'Mark all read'))}</button>` : ''}</div>
    ${ROWS.length ? `<ul class="notes-l">${ROWS.slice(0, 30).map(n => `<li class="${n.read_at ? '' : 'new'}"><button type="button" data-note="${n.id}"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}<small>${esc(ago(n.created_at))}</small></button></li>`).join('')}</ul>`
      : `<p class="mute small notes-e">${esc(L('Noch nichts – hier erscheinen neue Termine, Teamturnier-Paarungen und Einladungen.', 'Nothing yet – new events, team tournament pairings and invitations show up here.'))}</p>`}
    ${perm === 'default' ? `<button type="button" class="btn ghost sm notes-perm" data-nperm>${esc(L('Auch als Mitteilung am Gerät anzeigen', 'Also show as device notifications'))}</button>` : ''}`;
}
async function markRead(ids) {
  const now = new Date().toISOString(); ROWS.forEach(n => { if (ids.includes(n.id)) n.read_at = now; }); paintBadge();
  for (const id of ids) { try { await db.update('notifications', { id }, { read_at: now }); } catch (_) {} }
}
export function bindBell() {
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-bell]'); let p = document.getElementById('notes');
    if (b) { if (!p) { p = document.createElement('div'); p.id = 'notes'; p.className = 'notes'; p.hidden = true; document.body.appendChild(p); }
      p.hidden = !p.hidden; b.setAttribute('aria-expanded', String(!p.hidden)); if (!p.hidden) { paint(p); loadNotes(); } return; }
    if (!p || p.hidden) return;
    const it = e.target.closest('[data-note]'); if (it) { const n = ROWS.find(x => x.id === +it.dataset.note); p.hidden = true; if (n && !n.read_at) markRead([n.id]); if (n && n.link) location.hash = n.link.replace(/^#/, ''); return; }
    if (e.target.closest('[data-nall]')) { await markRead(unread().map(n => n.id)); paint(p); return; }
    if (e.target.closest('[data-nperm]')) { try { await Notification.requestPermission(); } catch (_) {} paint(p); return; }
    if (!e.target.closest('#notes')) { p.hidden = true; document.querySelectorAll('[data-bell]').forEach(x => x.setAttribute('aria-expanded', 'false')); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const p = document.getElementById('notes'); if (p) p.hidden = true; } });
}
export const notesFor = () => ROWS;
