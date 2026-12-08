// Admin: manage the apps – who sees each app (or nobody), order, own title/description, test badge, access for single accounts.
// Stored in app_settings / app_grants; the database checks the same rules (app_ok) for the mission tracker and the list builder.
import { db } from './db.js?v=202612082326';
import { t, getLang } from './i18n.js?v=202612082326';
import { state, esc, toast, pageHead, confirmBox, APPS, appCfg, appMin } from './core.js?v=202612082326';

const L = (de, en) => getLang() === 'de' ? de : en;
const LEVELS = () => [
  ['anon', L('Alle – auch ohne Login', 'Everyone – also without signing in')],
  ['guest', L('Angemeldete (auch Gäste)', 'Signed in (guests too)')],
  ['team', L('Team-Mitglieder', 'Team members')],
  ['tracker', L('Team-Mitglieder mit Spielerprofil', 'Team members with a player profile')],
  ['captain', L('Captains', 'Captains')],
  ['admin', L('Nur Admins', 'Admins only')],
];
let accounts = [], grants = [], open = null;

export async function appsAdmin(el) {
  el.innerHTML = pageHead(L('Apps verwalten', 'Manage apps'), L('Wer welche App sieht, Reihenfolge, Name und Freigaben für einzelne Mitglieder. Admins sehen immer alle Apps.', 'Who sees which app, order, name and access for single members. Admins always see every app.')) + `<p class="mute">${esc(t('loading'))}</p>`;
  try { [accounts, grants] = await Promise.all([db.list('profiles', ['display_name', 'asc']), db.list('app_grants')]); await state.reloadPublic?.(); }
  catch (e) { el.innerHTML += `<div class="notice bad">${esc(e.message)}</div>`; return; }
  draw(el); bind(el);
}
const sorted = () => { const o = a => { const c = appCfg(a.key); return c.sort ? c.sort : 100 + APPS.indexOf(a); }; return APPS.slice().sort((a, b) => o(a) - o(b)); };
const accName = id => { const p = accounts.find(x => x.id === id); return p ? p.display_name || L('(ohne Name)', '(no name)') : '?'; };

function draw(el) {
  const list = sorted(); const on = list.filter(a => appMin(a.key) !== 'off'), off = list.filter(a => appMin(a.key) === 'off');
  const row = (a, i, arr) => { const c = appCfg(a.key); const m = appMin(a.key); const g = grants.filter(x => x.app_key === a.key); const isOpen = open === a.key;
    const test = c.key ? !!c.test : !!a.test;
    return `<article class="card aa-app${isOpen ? ' open' : ''}" data-app="${a.key}">
      <header class="aa-h"><div class="aa-t"><b>${esc(c.title || t(a.title))}</b>${test ? ` <span class="tag">${esc(t('admin_test'))}</span>` : ''}<small class="mute">${esc((LEVELS().find(x => x[0] === m) || [, ''])[1])}${g.length ? ` · ${g.length} ${esc(L(g.length === 1 ? 'Einzelfreigabe' : 'Einzelfreigaben', g.length === 1 ? 'single grant' : 'single grants'))}` : ''}</small></div>
        <div class="aa-a">${m !== 'off' ? `<button type="button" class="icon" data-mv="${a.key}|-1" aria-label="${esc(L('Nach oben', 'Up'))}"${i ? '' : ' disabled'}>↑</button><button type="button" class="icon" data-mv="${a.key}|1" aria-label="${esc(L('Nach unten', 'Down'))}"${i < arr.length - 1 ? '' : ' disabled'}>↓</button>` : ''}
          <button type="button" class="btn ghost sm" data-open="${a.key}" aria-expanded="${isOpen}">${esc(isOpen ? L('Schließen', 'Close') : L('Bearbeiten', 'Edit'))}</button></div></header>
      ${isOpen ? `<div class="aa-b">
        ${m === 'off' ? '' : `<label>${esc(L('Sichtbar für', 'Visible to'))}<select data-min="${a.key}">${LEVELS().map(([k, l]) => `<option value="${k}"${k === m ? ' selected' : ''}>${esc(l)}${k === a.min ? ' – ' + esc(L('Standard', 'default')) : ''}</option>`).join('')}</select></label>`}
        <label>${esc(L('Name', 'Name'))}<input data-title="${a.key}" maxlength="60" value="${esc(c.title || '')}" placeholder="${esc(t(a.title))}"></label>
        <label>${esc(L('Beschreibung', 'Description'))}<textarea data-descr="${a.key}" maxlength="240" rows="2" placeholder="${esc(t(a.desc))}">${esc(c.descr || '')}</textarea></label>
        <label class="lb-chk"><input type="checkbox" data-test="${a.key}"${test ? ' checked' : ''}><span>${esc(L('„Test“-Hinweis anzeigen', 'Show the “test” badge'))}</span></label>
        <div class="aa-g"><span class="lbl">${esc(L('Freigabe für einzelne Mitglieder', 'Access for single members'))}</span>
          <p class="mute small">${esc(L('Diese Konten sehen die App zusätzlich – egal welche Stufe oben gewählt ist, auch wenn die App entfernt ist.', 'These accounts also get the app – whatever level is chosen above, even when the app is removed.'))}</p>
          <div class="chips">${g.map(x => `<span class="chip on">${esc(accName(x.user_id))} <button type="button" class="chip-x" data-ungrant="${a.key}|${x.user_id}" aria-label="${esc(L('Freigabe entfernen', 'Remove access'))}">×</button></span>`).join('') || `<span class="mute small">${esc(L('Keine.', 'None.'))}</span>`}</div>
          <select data-grant="${a.key}"><option value="">${esc(L('+ Mitglied freigeben …', '+ Give a member access …'))}</option>${accounts.filter(p => p.role !== 'admin' && !g.some(x => x.user_id === p.id)).map(p => `<option value="${p.id}">${esc(p.display_name || '?')} · ${esc(t('r_' + p.role))}</option>`).join('')}</select></div>
        <div class="aa-f">${m === 'off' ? `<button type="button" class="btn primary sm" data-restore="${a.key}">${esc(L('Wiederherstellen', 'Restore'))}</button>` : `<button type="button" class="btn ghost sm danger-text" data-remove="${a.key}">${esc(L('App entfernen', 'Remove app'))}</button>`}
          ${c.key ? `<button type="button" class="btn ghost sm" data-reset="${a.key}">${esc(L('Auf Standard zurücksetzen', 'Reset to default'))}</button>` : ''}</div>
      </div>` : ''}</article>`; };
  el.innerHTML = pageHead(L('Apps verwalten', 'Manage apps'), L('Wer welche App sieht, Reihenfolge, Name und Freigaben für einzelne Mitglieder. Admins sehen immer alle Apps.', 'Who sees which app, order, name and access for single members. Admins always see every app.')) +
    `<div class="aa-list">${on.map(row).join('')}</div>
    ${off.length ? `<h2 class="aa-sub">${esc(L('Entfernt', 'Removed'))} <small class="mute">${off.length}</small></h2><p class="mute small">${esc(L('Entfernte Apps sieht niemand außer Admins und einzeln freigegebenen Mitgliedern. Sie lassen sich jederzeit wiederherstellen.', 'Removed apps are hidden from everyone but admins and single members with access. They can be restored any time.'))}</p><div class="aa-list">${off.map(row).join('')}</div>` : ''}`;
}

async function saveCfg(key, patch) {
  const cur = appCfg(key); const def = APPS.find(a => a.key === key);
  const row = { key, min: cur.min || def.min, sort: cur.sort || 0, title: cur.title || null, descr: cur.descr || null, test: cur.key ? !!cur.test : !!def.test, ...patch, updated_at: new Date().toISOString() };
  try { if (cur.key) await db.update('app_settings', { key }, row); else await db.insert('app_settings', row); await state.reloadPublic?.(); return true; }
  catch (e) { toast(e.message, true); return false; }
}

function bind(el) {
  el.onclick = async e => {
    const o = e.target.closest('[data-open]'); if (o) { open = open === o.dataset.open ? null : o.dataset.open; return draw(el); }
    const mv = e.target.closest('[data-mv]'); if (mv) { const [k, d] = mv.dataset.mv.split('|'); const list = sorted().filter(a => appMin(a.key) !== 'off'); const i = list.findIndex(a => a.key === k); const j = i + +d; if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      for (const [n, a] of list.entries()) if (appCfg(a.key).sort !== n + 1) { if (!await saveCfg(a.key, { sort: n + 1 })) return; }
      return draw(el); }
    const rm = e.target.closest('[data-remove]'); if (rm) { const a = APPS.find(x => x.key === rm.dataset.remove);
      if (!await confirmBox(L(`„${appCfg(a.key).title || t(a.title)}“ entfernen? Danach sieht die App niemand mehr außer Admins und einzeln freigegebenen Mitgliedern. Gespeicherte Daten (Spiele, Listen …) bleiben erhalten, die App lässt sich wiederherstellen.`, `Remove “${appCfg(a.key).title || t(a.title)}”? Only admins and single members with access will see it. Saved data (games, lists …) stays, the app can be restored.`))) return;
      if (await saveCfg(a.key, { min: 'off' })) { toast(L('App entfernt.', 'App removed.')); draw(el); } return; }
    const rs = e.target.closest('[data-restore]'); if (rs) { const a = APPS.find(x => x.key === rs.dataset.restore); if (await saveCfg(a.key, { min: a.min })) { toast(L('App wiederhergestellt.', 'App restored.')); draw(el); } return; }
    const rz = e.target.closest('[data-reset]'); if (rz) { const k = rz.dataset.reset; try { await db.remove('app_settings', { key: k }); await state.reloadPublic?.(); toast(L('Zurückgesetzt.', 'Reset.')); } catch (err) { toast(err.message, true); } return draw(el); }
    const ug = e.target.closest('[data-ungrant]'); if (ug) { const [k, u] = ug.dataset.ungrant.split('|'); try { await db.remove('app_grants', { app_key: k, user_id: u }); grants = grants.filter(x => !(x.app_key === k && x.user_id === u)); } catch (err) { toast(err.message, true); } return draw(el); }
  };
  el.onchange = async e => {
    const m = e.target.closest('[data-min]'); if (m) { if (await saveCfg(m.dataset.min, { min: m.value })) { toast(L('Gespeichert.', 'Saved.')); draw(el); } return; }
    const tt = e.target.closest('[data-test]'); if (tt) { if (await saveCfg(tt.dataset.test, { test: tt.checked })) draw(el); return; }
    const ti = e.target.closest('[data-title]'); if (ti) { if (await saveCfg(ti.dataset.title, { title: ti.value.trim() || null })) { toast(L('Gespeichert.', 'Saved.')); draw(el); } return; }
    const de = e.target.closest('[data-descr]'); if (de) { if (await saveCfg(de.dataset.descr, { descr: de.value.trim() || null })) { toast(L('Gespeichert.', 'Saved.')); draw(el); } return; }
    const gr = e.target.closest('[data-grant]'); if (gr && gr.value) { const k = gr.dataset.grant; try { const row = await db.insert('app_grants', { app_key: k, user_id: gr.value }); grants.push(row || { app_key: k, user_id: gr.value }); toast(L(`${accName(gr.value)} freigegeben.`, `${accName(gr.value)} has access.`)); } catch (err) { toast(err.message, true); } return draw(el); }
  };
}
