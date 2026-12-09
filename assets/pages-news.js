// News: public blog pages and the editor for members (Team role and above).
import { db } from './db.js?v=202612091013';
import { t, getLang } from './i18n.js?v=202612091013';
import { state, can, isContent, esc, $, $$, fmtDate, act, confirmBox, empty, pageHead, toast, resizeImage, safeImg, myPlayer, playerById, modal } from './core.js?v=202612091013';

const D = () => state.data;
const PUBN = () => (state.pub && state.pub.news) || [];
const uid = () => state.session && state.session.user.id;
const canEdit = n => can('captain') || isContent() || (can('team') && n.author_id === uid());
const longDate = d => fmtDate(String(d).slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' });

// ---------- Small, safe text formatting (everything is escaped first)
//   # Heading   ## Subheading   **bold**   *italic*   [Text](https://…)   - list   ![](picture)
function inline(s) {
  return s
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^\s)"<>]+)\)/g, (m, txt, url) => `<a href="${url}" target="_blank" rel="noopener">${txt}</a>`);
}
export function md(src) {
  const lines = esc(src || '').replace(/\r/g, '').split('\n');
  const out = []; let para = [], list = [];
  const flushP = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
  const flushL = () => { if (list.length) out.push(`<ul>${list.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`); list = []; };
  for (const raw of lines) {
    const l = raw.trimEnd();
    const img = l.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
    if (img) { flushP(); flushL(); const u = safeImg(img[2].replace(/&amp;/g, '&')); if (u) out.push(`<figure><img src="${esc(u)}" alt="${img[1]}" loading="lazy"></figure>`); continue; }
    if (/^## /.test(l)) { flushP(); flushL(); out.push(`<h3>${inline(l.slice(3))}</h3>`); continue; }
    if (/^# /.test(l)) { flushP(); flushL(); out.push(`<h2>${inline(l.slice(2))}</h2>`); continue; }
    if (/^[-*] /.test(l)) { flushP(); list.push(l.slice(2)); continue; }
    if (!l.trim()) { flushP(); flushL(); continue; }
    flushL(); para.push(l);
  }
  flushP(); flushL();
  return out.join('');
}
const plain = s => (s || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^\s*(#{1,6}|[-*])\s+/gm, '').replace(/\*\*?([^*]+)\*\*?/g, '$1').replace(/\s+/g, ' ').trim();
const excerpt = s => { const p = plain(s); return p.length > 180 ? p.slice(0, 177).replace(/\s\S*$/, '') + ' …' : p; };
const cover = (n, cls) => safeImg(n.cover_url) ? `<img class="${cls}" src="${esc(safeImg(n.cover_url))}" alt="" loading="lazy">` : '';
// a published article with publish_at in the future is scheduled: hidden from visitors until then
export const isLive = n => !!n.published && (!n.publish_at || new Date(n.publish_at) <= new Date());
// the day it went live: when it was switched to published, or the scheduled time if that came later
export const pubDate = n => (n.publish_at && (!n.published_at || n.publish_at > n.published_at)) ? n.publish_at : (n.published_at || n.created_at);
const isScheduled = n => !!n.published && !!n.publish_at && new Date(n.publish_at) > new Date();
const whenTxt = iso => new Date(iso).toLocaleString(getLang() === 'de' ? 'de-AT' : 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const statusTag = n => !n.published ? `<span class="tag">${esc(t('news_draft'))}</span>` : isScheduled(n) ? `<span class="tag sched">🕒 ${esc(t('news_sched_for', { d: whenTxt(n.publish_at) }))}</span>` : '';
// public pages show only the date; the editor list also shows who wrote it
const byline = (n, author) => `${esc(longDate(pubDate(n)))}${author && n.author_name ? ' · ' + esc(n.author_name) : ''}`;

// small copy next to every uploaded picture (…-t.jpg, 480 px) for cards and grids; older pictures without one fall back to the original
async function upThumb(path, file, blob) { const url = await db.upload(path, blob); try { await db.upload(path.replace(/\.jpg$/, '-t.jpg'), await resizeImage(file, 480)); } catch (_) {} return url; }
export const thumb = u => /\/storage\/v1\/object\/public\/media\/news\/\d+-[a-z0-9]+\.jpg$/.test(u || '') ? u.replace(/\.jpg$/, '-t.jpg') : u;
const timg = (u, cls, alt = '') => `<img${cls ? ` class="${cls}"` : ''} src="${esc(thumb(u))}" data-full="${esc(u)}" onerror="if(this.src!==this.dataset.full){this.src=this.dataset.full}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
const firstImg = n => safeImg(n.cover_url) || (n.images || []).map(safeImg).find(Boolean) || '';
export const newsCard = n => `<a class="ncard" href="#/news/${n.id}">${firstImg(n) ? timg(firstImg(n), 'ncard-img') : ''}<div class="ncard-b"><p class="mute small"><span class="cat cat-${catKey(n.category)}">${esc(catLabel(n.category || 'News'))}</span> ${byline(n)}</p><h3>${esc(n.title)}</h3><p>${esc(excerpt(n.body))}</p></div></a>`;

// ---------- Public
const catKey = c => ({ 'Tournament Recap': 'recap', Advertisement: 'ad', Member: 'member' }[c] || 'news');
let catSel = '';
export function list(el) {
  const all = PUBN(); const items = catSel ? all.filter(n => (n.category || 'News') === catSel) : all;
  const used = CATS.filter(c => all.some(n => (n.category || 'News') === c));
  el.innerHTML = pageHead(t('p_news'), t('news_intro'), can('news') ? `<a class="btn ghost" href="#/newsedit">${esc(t('news_write'))}</a>` : '') +
    (used.length > 1 ? `<div class="chips cat-filter" role="group" aria-label="${esc(t('news_category'))}"><button type="button" class="chip${catSel ? '' : ' on'}" data-cf="">${esc(t('all'))}</button>${used.map(c => `<button type="button" class="chip${catSel === c ? ' on' : ''}" data-cf="${c}">${esc(catLabel(c))}</button>`).join('')}</div>` : '') +
    (items.length ? `<div class="ngrid">${items.map(newsCard).join('')}</div>` : empty(t('news_none')));
  el.onclick = e => { const b = e.target.closest('[data-cf]'); if (b) { catSel = b.dataset.cf; list(el); } };
}
export function article(el, id) {
  const n = PUBN().find(x => String(x.id) === String(id)) || (D() && (D().news || []).find(x => String(x.id) === String(id)));
  if (!n) { el.innerHTML = `<p><a href="#/news">${esc(t('news_back'))}</a></p>` + empty(t('news_nf')); return; }
  document.title = n.title;
  el.innerHTML = `<article class="post"><p><a class="mute" href="#/news">${esc(t('news_back'))}</a></p>
    <p class="cat-line"><span class="cat cat-${catKey(n.category)}">${esc(catLabel(n.category || 'News'))}</span>${(n.tournaments || []).map(x => ` <a class="chip" href="#/gallery" data-gt="${esc(x)}">🏆 ${esc(x)}</a>`).join('')}</p>
    <h1>${esc(n.title)}</h1><p class="mute">${byline(n)}${isLive(n) ? '' : ` · ${statusTag(n)}`}</p>
    ${cover(n, 'post-cover')}<div class="post-body">${md(n.body)}</div>
    ${(n.images || []).filter(safeImg).length ? `<div class="pgal">${n.images.filter(safeImg).map((u, i) => `<button type="button" class="pgal-i" data-lb="${i}" aria-label="${esc(t('news_image'))} ${i + 1}">${timg(u, '', `${n.title} ${i + 1}`)}</button>`).join('')}</div>` : ''}
    <p class="post-acts">${isLive(n) ? `<button type="button" class="btn ghost sm" data-sharelink>🔗 ${esc(t('news_share'))}</button>` : ''}${canEdit(n) ? `<a class="btn ghost sm" href="#/newsedit" data-goedit="${n.id}">${esc(t('edit'))}</a>` : ''}</p></article>`;
  el.onclick = async e => { if (e.target.closest('[data-sharelink]')) return shareLink(n); const g = e.target.closest('[data-goedit]'); if (g) editing = +g.dataset.goedit;
    const lb = e.target.closest('[data-lb]'); if (lb) lightbox(n.images.filter(safeImg), +lb.dataset.lb);
    const gt = e.target.closest('[data-gt]'); if (gt) galSel = gt.dataset.gt; };
}

// ---------- Editor (portal)
let editing = null; // null = list, 'new' or an article id
let draft = null, schedOpen = false;
const localInput = iso => { if (!iso) return ''; const d = new Date(iso); const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
export function editor(el) {
  if (editing != null) return form(el);
  const items = (D().news || []).slice().sort((a, b) => String(pubDate(b)).localeCompare(String(pubDate(a))));
  el.innerHTML = pageHead(t('nav_newsedit'), t('news_edit_intro'), `<button class="btn primary" data-new>${esc(t('news_new'))}</button>`) +
    `<section class="card">${items.length ? `<ul class="list">${items.map(n => `<li><span>${safeImg(n.cover_url) ? `<img class="nthumb" src="${esc(safeImg(n.cover_url))}" alt="" loading="lazy" decoding="async">` : ''}<span><b>${esc(n.title)}</b> ${statusTag(n)}<br><small class="mute">${byline(n, true)}</small></span></span>
      <span class="nowrap"><a class="icon" href="#/news/${n.id}" aria-label="${esc(t('news_view'))}">👁</a>${canEdit(n) ? `<button class="icon" data-edit="${n.id}" aria-label="${esc(t('edit'))}">✎</button><button class="icon" data-del="${n.id}" aria-label="${esc(t('delete'))}">🗑</button>` : ''}</span></li>`).join('')}</ul>` : empty(t('news_none'))}</section>`;
  el.onclick = async e => {
    if (e.target.closest('[data-new]')) { editing = 'new'; draft = null; return state.render(); }
    const ed = e.target.closest('[data-edit]'); if (ed) { editing = +ed.dataset.edit; draft = null; return state.render(); }
    const del = e.target.closest('[data-del]');
    if (del) { const n = D().news.find(x => x.id === +del.dataset.del); if (n && await confirmBox(n.title)) await act(() => db.remove('news', { id: n.id }), ['news']); }
  };
}
function authorName() {
  const p = playerById(myPlayer()); return p ? p.name : (state.me && state.me.display_name) || '';
}
export const CATS = ['News', 'Advertisement', 'Tournament Recap', 'Member'];
export const catLabel = c => t({ News: 'cat_news', Advertisement: 'cat_ad', 'Tournament Recap': 'cat_recap', Member: 'cat_member' }[c] || 'cat_news');
// Known tournaments: from the match log and the events list, newest first
function knownTours() {
  const m = new Map();
  for (const x of D().matches || []) if (x.tournament && x.type !== 'Practice') { const d = m.get(x.tournament); if (!d || x.played_on > d) m.set(x.tournament, x.played_on); }
  for (const e of D().events || []) if (e.title && !m.has(e.title)) m.set(e.title, e.starts_on);
  for (const r of (state.pub && state.pub.results) || []) if (r.tournament && !m.has(r.tournament)) m.set(r.tournament, r.date_to);
  for (const e of (state.pub && state.pub.events) || []) if (e.title && !m.has(e.title)) m.set(e.title, e.starts_on);
  return [...m.entries()].sort((a, b) => String(b[1]).localeCompare(String(a[1]))).map(x => x[0]);
}
function tourPicker() {
  const all = [...new Set([...draft.tournaments, ...knownTours()])];
  return `<div class="tpick"><span class="lbl">${esc(t('news_tours'))}</span><p class="mute small">${esc(t('news_tours_hint'))}</p>
    <div class="tlist">${all.map(x => `<label class="tchk"><input type="checkbox" data-tour value="${esc(x)}"${draft.tournaments.includes(x) ? ' checked' : ''}> ${esc(x)}</label>`).join('')}</div>
    <div class="tnew"><input data-tnew maxlength="80" placeholder="${esc(t('news_tour_other'))}"><button type="button" class="btn ghost sm" data-tadd>+ ${esc(t('add'))}</button></div></div>`;
}
const TOOLS = [['b', 'B', 'news_t_bold'], ['i', 'I', 'news_t_italic'], ['h', 'H', 'news_t_head'], ['l', '•', 'news_t_list'], ['a', '🔗', 'news_t_link'], ['img', '🖼', 'news_t_img']];
function form(el) {
  const n = editing === 'new' ? null : (D().news || []).find(x => x.id === editing);
  if (editing !== 'new' && (!n || !canEdit(n))) { editing = null; return editor(el); }
  if (!draft) draft = { title: n ? n.title : '', body: n ? n.body : '', cover_url: n ? n.cover_url : null, published: n ? n.published : false, publish_at: n ? n.publish_at || null : null, category: n?.category || 'News', images: (n?.images || []).slice(), tournaments: (n?.tournaments || []).slice() };
  el.innerHTML = pageHead(n ? t('news_edit') : t('news_new'), '') + `<form class="card form neditor" id="nf" novalidate>
    <label>${esc(t('news_title'))}<input name="title" required maxlength="160" value="${esc(draft.title)}"></label>
    <div><span class="lbl">${esc(t('news_category'))}</span><div class="seg cat-seg" role="group" aria-label="${esc(t('news_category'))}">${CATS.map(c => `<button type="button" data-cat="${c}" aria-pressed="${draft.category === c}">${esc(catLabel(c))}</button>`).join('')}</div></div>
    ${draft.category === 'Tournament Recap' ? tourPicker() : ''}
    <div class="ncover"><span class="lbl">${esc(t('news_cover'))}</span>${safeImg(draft.cover_url) ? `<img src="${esc(safeImg(draft.cover_url))}" alt="">` : ''}
      <label class="btn ghost sm file">${esc(draft.cover_url ? t('news_cover_change') : t('news_cover_add'))}<input type="file" accept="image/*" data-cover hidden></label>
      ${draft.cover_url ? `<button type="button" class="btn ghost sm" data-nocover>${esc(t('remove'))}</button>` : ''}</div>
    <div class="ntools" role="toolbar" aria-label="${esc(t('news_format'))}">${TOOLS.map(([k, s, l]) => `<button type="button" class="tool" data-tool="${k}" title="${esc(t(l))}" aria-label="${esc(t(l))}">${s}</button>`).join('')}
      <input type="file" accept="image/*" data-bodyimg hidden></div>
    <div class="nsplit"><label class="ntext">${esc(t('news_text'))}<textarea name="body" rows="16" maxlength="40000">${esc(draft.body)}</textarea></label>
      <div class="npreview"><span class="lbl">${esc(t('news_preview'))}</span><div class="post-body" id="npv">${md(draft.body)}</div></div></div>
    <p class="mute small">${esc(t('news_help'))}</p>
    <div class="nimgs"><span class="lbl">${esc(t('news_images'))} <span class="mute small">(${draft.images.length})</span></span>
      <p class="mute small">${esc(draft.category === 'Tournament Recap' ? t('news_images_hint_recap') : t('news_images_hint'))}</p>
      <div class="gphotos">${draft.images.map((u, i) => `<figure><img src="${esc(safeImg(u))}" alt="${esc(t('news_image'))} ${i + 1}"><figcaption>
        <button type="button" class="icon xs" data-imv="${i}:-1" aria-label="${esc(t('move_left'))}"${i ? '' : ' disabled'}>←</button>
        <button type="button" class="icon xs" data-imv="${i}:1" aria-label="${esc(t('move_right'))}"${i < draft.images.length - 1 ? '' : ' disabled'}>→</button>
        <button type="button" class="icon xs" data-irm="${i}" aria-label="${esc(t('delete'))}">🗑</button></figcaption></figure>`).join('')}
        <label class="gadd"><input type="file" accept="image/*" multiple data-imgs hidden><span>+</span>${esc(t('photos_add'))}</label></div></div>
    <div class="npub"><p class="npub-status">${esc(t('news_status'))}: <b>${esc(!draft.published ? t('news_draft') : isScheduled(draft) ? t('news_sched_for', { d: whenTxt(draft.publish_at) }) : t('news_live'))}</b></p>
      <div class="npub-sched"${schedOpen ? '' : ' hidden'}><label>${esc(t('news_sched_at'))}<input type="datetime-local" name="when" value="${esc(localInput(draft.publish_at && isScheduled(draft) ? draft.publish_at : null))}" min="${esc(localInput(new Date().toISOString()))}"></label>
        <button type="button" class="btn primary" data-pub="sched">${esc(t('news_sched_btn'))}</button></div>
      <div class="form-actions"><button type="button" class="btn ghost" data-cancel>${esc(t('cancel'))}</button>
        <button type="button" class="btn ghost" data-pub="draft">${esc(draft.published ? t('news_unpublish') : t('news_save_draft'))}</button>
        <button type="button" class="btn ghost" data-insta>${esc(t('ig_btn'))}</button>
        <button type="button" class="btn ghost" data-schedtoggle aria-expanded="${schedOpen}">🕒 ${esc(t('news_schedule'))}</button>
        <button type="button" class="btn primary" data-pub="now">${esc(n && isLive(n) ? t('news_update') : t('news_publish_now'))}</button></div></div></form>`;
  const f = $('#nf'), ta = f.body;
  const sync = () => { draft.title = f.title.value; draft.body = ta.value; };
  const wrap = (a, b, ph) => { const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e) || ph; ta.setRangeText(a + sel + b, s, e, 'end'); ta.focus(); upd(); };
  const linePrefix = p => { const s = ta.selectionStart; const ls = ta.value.lastIndexOf('\n', s - 1) + 1; ta.setRangeText(p, ls, ls, 'end'); ta.focus(); upd(); };
  const insertBlock = txt => { const s = ta.selectionStart; const pre = s && ta.value[s - 1] !== '\n' ? '\n\n' : ''; ta.setRangeText(pre + txt + '\n', s, ta.selectionEnd, 'end'); ta.focus(); upd(); };
  const upd = () => { sync(); $('#npv').innerHTML = md(ta.value); };
  ta.addEventListener('input', upd); f.title.addEventListener('input', sync);
  const up = async (file, kind) => {
    const blob = await resizeImage(file, kind === 'cover' ? 1600 : 1400);
    toast(t('uploading'));
    return upThumb(`news/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`, file, blob);
  };
  f.onclick = async e => {
    const tb = e.target.closest('[data-tool]');
    if (tb) { const k = tb.dataset.tool;
      if (k === 'b') wrap('**', '**', t('news_t_bold'));
      if (k === 'i') wrap('*', '*', t('news_t_italic'));
      if (k === 'h') linePrefix('## ');
      if (k === 'l') linePrefix('- ');
      if (k === 'a') { const url = prompt(t('news_link_prompt'), 'https://'); if (url && /^https:\/\/\S+$/.test(url)) wrap('[', `](${url})`, t('news_link_text')); }
      if (k === 'img') $('[data-bodyimg]', f).click();
    }
    if (e.target.closest('[data-nocover]')) { sync(); draft.cover_url = null; form(el); }
    const cb = e.target.closest('[data-cat]'); if (cb) { sync(); draft.category = cb.dataset.cat; return form(el); }
    const imv = e.target.closest('[data-imv]'); if (imv) { sync(); const [i, d] = imv.dataset.imv.split(':').map(Number); [draft.images[i], draft.images[i + d]] = [draft.images[i + d], draft.images[i]]; return form(el); }
    const irm = e.target.closest('[data-irm]'); if (irm) { sync(); draft.images.splice(+irm.dataset.irm, 1); return form(el); }
    const trm = e.target.closest('[data-trm]'); if (trm) { sync(); draft.tournaments = draft.tournaments.filter(x => x !== trm.dataset.trm); return form(el); }
    if (e.target.closest('[data-tadd]')) { sync(); const inp = $('[data-tnew]', f); const v = (inp.value || '').trim(); if (v && !draft.tournaments.includes(v)) draft.tournaments.push(v); return form(el); }
    if (e.target.closest('[data-cancel]')) { editing = null; draft = null; schedOpen = false; state.render(); }
    if (e.target.closest('[data-schedtoggle]')) { schedOpen = !schedOpen; const box = $('.npub-sched', f); box.hidden = !schedOpen; e.target.closest('[data-schedtoggle]').setAttribute('aria-expanded', schedOpen); if (schedOpen) f.when.focus(); }
    if (e.target.closest('[data-insta]')) { sync(); return instaShare(draft); }
    const pb = e.target.closest('[data-pub]'); if (pb) saveAs(pb.dataset.pub);
  };
  f.onchange = async e => {
    if (e.target.matches('[data-tour]')) { sync(); const v = e.target.value; draft.tournaments = e.target.checked ? [...new Set([...draft.tournaments, v])] : draft.tournaments.filter(x => x !== v); return form(el); }
    if (e.target.matches('[data-imgs]') && e.target.files.length) { sync(); const files = [...e.target.files];
      try { for (const [i, file] of files.entries()) { toast(`${t('uploading')} (${i + 1}/${files.length})`); const blob = await resizeImage(file, 1600);
        draft.images.push(await upThumb(`news/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`, file, blob)); } } catch (err) { toast(t('error') + ': ' + err.message, true); }
      return form(el); }
    if (e.target.matches('[data-cover]') && e.target.files[0]) { sync(); try { draft.cover_url = await up(e.target.files[0], 'cover'); form(el); } catch (err) { toast(t('error') + ': ' + err.message, true); } }
    if (e.target.matches('[data-bodyimg]') && e.target.files[0]) { try { const u = await up(e.target.files[0], 'body'); insertBlock(`![](${u})`); } catch (err) { toast(t('error') + ': ' + err.message, true); } }
  };
  f.onsubmit = e => { e.preventDefault(); };
  // draft: not public · now: public right away · sched: public from the chosen date and time
  const saveAs = async mode => {
    sync(); if (!draft.title.trim()) { f.title.focus(); return toast(t('news_need_title'), true); }
    if (mode === 'sched') { const v = f.when.value; const d = v ? new Date(v) : null;
      if (!d || isNaN(d)) { f.when.focus(); return toast(t('news_sched_need'), true); }
      if (d <= new Date()) { f.when.focus(); return toast(t('news_sched_past'), true); }
      draft.published = true; draft.publish_at = d.toISOString(); }
    else if (mode === 'now') { draft.published = true; draft.publish_at = null; }
    else { draft.published = false; draft.publish_at = null; }
    if (draft.category === 'Tournament Recap' && !draft.tournaments.length) return toast(t('news_need_tour'), true);
    const row = { title: draft.title.trim(), body: draft.body, cover_url: draft.cover_url || null, published: draft.published, publish_at: draft.publish_at || null, category: draft.category,
      images: draft.images.filter(safeImg), tournaments: draft.category === 'Tournament Recap' ? draft.tournaments : [], updated_at: new Date().toISOString() };
    const ok = await act(() => n ? db.update('news', { id: n.id }, row) : db.insert('news', Object.assign(row, { author_id: uid(), author_name: authorName(), created_at: new Date().toISOString() })), ['news'], mode === 'sched' ? t('news_sched_done', { d: whenTxt(draft.publish_at) }) : mode === 'now' ? t('news_live_done') : t('news_draft_done'));
    if (ok) { editing = null; draft = null; schedOpen = false; state.render(); }
  };
}

// ---------- share link: the article's own page (news/<id>-<title>/, built every 30 min) has a proper preview for WhatsApp, Instagram & Co.
async function shareLink(n) {
  let path = null; try { const r = await fetch('news/links.json', { cache: 'no-cache' }); if (r.ok) path = (await r.json())[n.id] || null; } catch (_) {}
  // the article page is built up to 30 min after publishing; until then a link only shows the start page preview (and WhatsApp keeps that preview)
  if (!path && !await modal(t('news_share'), `<p>${esc(t('news_link_wait'))}</p>`, { submit: t('news_link_anyway') })) return;
  const url = location.origin + (path || location.pathname + '#/news/' + n.id);
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: n.title, url }); return; } catch (err) { if (err && err.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast(path ? t('news_link_ok') : t('news_link_soon')); } catch (_) { toast(url); }
}

// ---------- Instagram (test): photos of the article + the text as caption, shared through the phone's share sheet.
// Instagram ignores text handed over by the share sheet, so the caption is copied to the clipboard to paste it there.
export function igCaption(n, tags = '#warhammer40k #40k #wh40k #monolith40k') {
  const txt = String(n.body || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')                      // pictures
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1')               // links → their text (Instagram does not link anyway)
    .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/^#{1,3}\s+/gm, '').replace(/^[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n').trim();
  return [String(n.title || '').trim(), txt, tags].filter(Boolean).join('\n\n').slice(0, 2200);
}
async function instaShare(n) {
  const pics = [safeImg(n.cover_url), ...(n.images || []).map(safeImg)].filter(Boolean).slice(0, 20);
  if (!pics.length) return toast(t('ig_nopics'), true);
  // load the photos right away, so the share button can open the share sheet straight from the tap (Safari needs that)
  let files = null; const load = Promise.all(pics.map(async (u, i) => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); const b = await r.blob();
    return new File([b], `monolith-${i + 1}.jpg`, { type: b.type || 'image/jpeg' }); })).then(f => { files = f; return f; });
  load.catch(() => {});
  const canFiles = f => !!(navigator.canShare && navigator.share && navigator.canShare({ files: f }));
  const body = `<p class="mute small">${esc(t('ig_how'))}</p>
    <div class="ig-pics">${pics.map((u, i) => `<img src="${esc(u)}" alt="${esc(t('news_image'))} ${i + 1}">`).join('')}</div>
    <label>${esc(t('ig_caption'))} <small class="mute" data-iglen></small><textarea name="cap" rows="9" maxlength="2200">${esc(igCaption(n))}</textarea></label>
    <div class="ig-acts"><button type="button" class="btn primary" data-igshare>${esc(t('ig_share'))}</button><button type="button" class="btn ghost" data-igcopy>${esc(t('ig_copy'))}</button><button type="button" class="btn ghost" data-igdl>${esc(t('ig_dl'))}</button><a class="btn ghost" href="instagram://library" data-igopen>${esc(t('ig_open'))}</a></div>
    <p class="mute small">${esc(t('ig_alt'))}</p>`;
  const p = modal(t('ig_title'), body, { submit: t('close'), single: true, wide: true });
  const box = document.querySelector('#modal'); if (!box) return p;
  const ta = box.querySelector('textarea[name=cap]'), len = box.querySelector('[data-iglen]');
  const upd = () => { len.textContent = `${ta.value.length}/2200`; }; upd(); ta.addEventListener('input', upd);
  const copy = async () => { try { await navigator.clipboard.writeText(ta.value); return true; } catch { ta.select(); try { return document.execCommand('copy'); } catch { return false; } } };
  box.addEventListener('click', async e => {
    if (e.target.closest('[data-igcopy]')) { toast(await copy() ? t('ig_copied') : t('error'), false); }
    if (e.target.closest('[data-igshare]')) {
      const copied = await copy();
      if (!files) { toast(t('ig_loading')); try { await load; } catch { return toast(t('ig_loadfail'), true); } }
      if (!canFiles(files)) return toast(t('ig_noshare'), true);
      // only the pictures: with text attached Instagram does not show up in the share sheet (iOS); its share extension takes up to 10
      const pick = files.slice(0, 10); if (files.length > 10) toast(t('ig_max10'));
      try { await navigator.share({ files: pick }); toast(copied ? t('ig_paste') : t('ig_copyfirst')); }
      catch (err) { if (err && err.name !== 'AbortError') toast(t('error') + ': ' + err.message, true); }
    }
    if (e.target.closest('[data-igopen]')) { await copy(); }
    if (e.target.closest('[data-igdl]')) {
      try { const f = files || await load; for (const x of f) { const a = document.createElement('a'); a.href = URL.createObjectURL(x); a.download = x.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); await new Promise(r => setTimeout(r, 250)); }
        toast(t('ig_dldone')); } catch { toast(t('ig_loadfail'), true); }
    }
  });
  return p;
}

// ---------- Lightbox: big picture, arrows, swipe, Esc
export function lightbox(list, start = 0) {
  let i = start; const box = document.createElement('div'); box.className = 'lb'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  const draw = () => { box.innerHTML = `<button type="button" class="lb-x" data-lbx aria-label="${esc(t('close'))}">✕</button>
    ${list.length > 1 ? `<button type="button" class="lb-n prev" data-lbn="-1" aria-label="${esc(t('sl_prev'))}">‹</button><button type="button" class="lb-n next" data-lbn="1" aria-label="${esc(t('sl_next'))}">›</button>` : ''}
    <img src="${esc(list[i])}" alt=""><div class="lb-c">${i + 1} / ${list.length}</div>`; };
  const close = () => { box.remove(); document.removeEventListener('keydown', key); };
  const go = d => { i = (i + d + list.length) % list.length; draw(); };
  const key = e => { if (e.key === 'Escape') close(); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
  box.onclick = e => { if (e.target.closest('[data-lbx]') || e.target === box) return close(); const n = e.target.closest('[data-lbn]'); if (n) go(+n.dataset.lbn); };
  let x0 = null; box.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); x0 = null; });
  document.addEventListener('keydown', key); draw(); document.body.appendChild(box);
}

// ---------- Public gallery: every picture from tournament recaps, grouped by tournament
let galSel = '';
export const showGalleryFor = name => { galSel = name || ''; };
export function gallery(el) {
  const res = (state.pub && state.pub.results) || [];
  const dateOf = name => { const r = res.filter(x => x.tournament === name).map(x => x.date_to).sort().pop(); return r || null; };
  const groups = new Map();
  for (const n of PUBN()) {
    if (n.category !== 'Tournament Recap') continue;
    const pics = [safeImg(n.cover_url), ...(n.images || []).map(safeImg)].filter(Boolean); if (!pics.length) continue;
    for (const tn of n.tournaments || []) { const g = groups.get(tn) || { name: tn, pics: [], posts: [], date: dateOf(tn) || String(n.created_at).slice(0, 10) };
      for (const u of pics) if (!g.pics.includes(u)) g.pics.push(u); g.posts.push(n); groups.set(tn, g); }
  }
  const list = [...groups.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const shown = galSel && groups.has(galSel) ? [groups.get(galSel)] : list;
  el.innerHTML = pageHead(t('p_gallery'), t('gallery_intro')) +
    (list.length > 1 ? `<div class="chips cat-filter"><button type="button" class="chip${galSel ? '' : ' on'}" data-gs="">${esc(t('all'))}</button>${list.map(g => `<button type="button" class="chip${galSel === g.name ? ' on' : ''}" data-gs="${esc(g.name)}">${esc(g.name)}</button>`).join('')}</div>` : '') +
    (shown.length ? shown.map((g, gi) => `<section class="gal-group"><div class="block-head"><h2>${esc(g.name)}</h2><span class="mute">${esc(fmtDate(g.date, { month: 'long', year: 'numeric' }))} · ${esc(t('n_photos', { n: g.pics.length }))}</span></div>
      <div class="pgal">${g.pics.map((u, i) => `<button type="button" class="pgal-i" data-g="${gi}" data-i="${i}" aria-label="${esc(g.name)} ${i + 1}">${timg(u)}</button>`).join('')}</div>
      <p class="small">${g.posts.map(p => `<a href="#/news/${p.id}">${esc(p.title)} →</a>`).join(' · ')}</p></section>`).join('') : empty(t('gallery_none')));
  el.onclick = e => { const s2 = e.target.closest('[data-gs]'); if (s2) { galSel = s2.dataset.gs; return gallery(el); }
    const b = e.target.closest('[data-g]'); if (b) lightbox(shown[+b.dataset.g].pics, +b.dataset.i); };
}
