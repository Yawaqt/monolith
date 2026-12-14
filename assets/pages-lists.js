// Simple list builder on the current Munitorum Field Manual points (public.mfm_factions, read from the official online MFM).
// Only points: pick a faction and detachment, add units in their sizes, wargear and enhancements; the costs follow the MFM
// tiers ("your 1st to 2nd units cost …, your 3rd+ …"). Lists are kept on the device and, when signed in, in the account (public.ls_lists: same on every device, can be shared with the team read-only); export as text (also loads into the
// deployment planner). Datasheets, wargear, detachment rules, stratagems and enhancement texts come from the IRONBUILT
// community dataset (CC BY-SA 4.0, built into assets/data/ib by tools/ib/build.mjs, twice a week).
import { client, DEMO } from './db.js?v=202612140847';
import { getLang } from './i18n.js?v=202612140847';
import { esc, toast, confirmBox, modal } from './core.js?v=202612140847';

const L = (de, en) => getLang() === 'de' ? de : en;
const KEY = 'monolith.lists.v1';
const LIMITS = [500, 1000, 1500, 2000, 2500, 3000];
// battle size: detachment points and enhancement limit (Incursion 1000: 2 DP / 2 enhancements, Strike Force 2000: 3 DP / 4)
const sizeRule = lim => lim <= 1000 ? { dp: 2, enh: 2, unit: 2 } : { dp: 3, enh: 4, unit: 3 };
const uid = () => Math.random().toString(36).slice(2, 9);
const small = new Set(['of', 'the', 'and', 'with', 'in', 'on', 'a', 'to', 'for']);
const title = s => String(s || '').toLowerCase().replace(/(^|[\s(\-/])([a-z’'])/g, (m, a, b) => a + b.toUpperCase()).split(' ').map((w, i) => i && small.has(w.toLowerCase()) ? w.toLowerCase() : w).join(' ');

let el0 = null, FACS = null, DATA = {}, S = { q: '', src: '' };
// units an army can take from another faction's MFM page (no rule check beyond the points): Harlequins for Drukhari,
// agents / knights / titans for Imperium armies, daemons / knights / titans for Chaos armies
const HARLEQUINS = /^(TROUPE|TROUPE MASTER|SOLITAIRE|DEATH JESTER|SHADOWSEER|VOIDWEAVER|STARWEAVER|SKYWEAVERS)$/;
const IMP = ['adepta-sororitas', 'adeptus-custodes', 'adeptus-mechanicus', 'astra-militarum', 'black-templars', 'blood-angels', 'dark-angels', 'deathwatch', 'grey-knights', 'space-marines', 'space-wolves', 'imperial-knights', 'imperial-agents'];
const CHA = ['chaos-space-marines', 'death-guard', 'thousand-sons', 'world-eaters', 'emperors-children', 'chaos-daemons', 'chaos-knights'];
function allies(fac) {
  if (fac === 'drukhari') return [{ slug: 'aeldari', label: 'Harlequins', f: n => HARLEQUINS.test(n) }];
  if (IMP.includes(fac)) return [{ slug: 'imperial-agents', label: 'Imperial Agents' }, { slug: 'imperial-knights', label: 'Imperial Knights' }, { slug: 'titan-legions', label: 'Titan Legions' }].filter(a => a.slug !== fac);
  if (CHA.includes(fac)) return [{ slug: 'chaos-daemons', label: 'Chaos Daemons' }, { slug: 'chaos-knights', label: 'Chaos Knights' }, { slug: 'chaos-titan-legions', label: 'Chaos Titan Legions' }].filter(a => a.slug !== fac);
  return [];
}
let ST = load();
function load() { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && Array.isArray(v.lists)) return v; } catch {} return { lists: [], cur: null }; }
const save = (touch = true) => { const c0 = touch && cur(); if (c0) c0.at = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch {} schedule(); };

// ---------- account sync: every list that differs from what the account holds is written there (debounced); a list that was
// in the account once and is gone there was deleted on another device. Shared lists of other members can be copied.
let ME = null, SHARED = [], SYNC = 'off', timer = null; const PUSHED = {};
const body = l => { const { sy, sh, ...d } = l; return JSON.stringify(d); };
function schedule() { if (!ME) return; clearTimeout(timer); timer = setTimeout(push, 700); }
async function push() { if (!ME) return; const c = await client(); const todo = ST.lists.filter(l => PUSHED[l.id] !== body(l) + '|' + !!l.sh); if (!todo.length) return;
  SYNC = 'busy'; status();
  try { for (const l of todo) { const { error } = await c.from('ls_lists').upsert({ user_id: ME, id: l.id, name: l.name.slice(0, 120), data: JSON.parse(body(l)), shared: !!l.sh, updated_at: new Date().toISOString() }, { onConflict: 'user_id,id' }); if (error) throw error;
      PUSHED[l.id] = body(l) + '|' + !!l.sh; l.sy = true; }
    try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch {} SYNC = 'ok'; } catch (e) { console.error(e); SYNC = 'err'; } status(); }
async function removeRemote(id) { if (!ME) return; try { const c = await client(); await c.from('ls_lists').delete().match({ user_id: ME, id }); } catch (e) { console.error(e); } }
async function syncDown() {
  if (DEMO) return; const c = await client(); const { data: ses } = await c.auth.getSession(); ME = ses && ses.session ? ses.session.user.id : null; if (!ME) { SYNC = 'off'; return; }
  const { data, error } = await c.from('ls_lists').select('user_id,id,name,data,shared,owner_name,updated_at').order('updated_at', { ascending: false }); if (error) { SYNC = 'err'; return; }
  const mine = (data || []).filter(r => r.user_id === ME); SHARED = (data || []).filter(r => r.user_id !== ME && r.shared);
  const ids = new Set(mine.map(r => r.id));
  ST.lists = ST.lists.filter(l => !l.sy || ids.has(l.id)); // deleted on another device
  for (const r of mine) { const d = { ...r.data, id: r.id, sh: r.shared, sy: true }; const i = ST.lists.findIndex(l => l.id === r.id);
    if (i < 0) ST.lists.push(d); else if ((r.data.at || 0) > (ST.lists[i].at || 0)) ST.lists[i] = d; else ST.lists[i].sh = r.shared;
    const l = ST.lists.find(x => x.id === r.id); PUSHED[r.id] = (l.at || 0) === (r.data.at || 0) ? body(l) + '|' + !!r.shared : ''; } // jsonb reorders keys, so compare by the change time
  ST.lists.sort((a, b) => (b.at || 0) - (a.at || 0)); if (!ST.lists.some(l => l.id === ST.cur)) ST.cur = ST.lists[0] ? ST.lists[0].id : null;
  try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch {} SYNC = 'ok'; push();
}
const stTxt = () => SYNC === 'busy' ? L('Speichert …', 'Saving …') : SYNC === 'ok' ? L('✓ Im Konto gespeichert', '✓ Saved in your account') : SYNC === 'err' ? L('⚠ Konto-Speichern fehlgeschlagen – lokal gespeichert', '⚠ Saving to the account failed – kept on this device') : L('Nur auf diesem Gerät gespeichert (nicht angemeldet)', 'Saved on this device only (not signed in)');
function status() { const e = el0 && el0.querySelector('[data-sync]'); if (e) { e.textContent = stTxt(); e.classList.toggle('err', SYNC === 'err'); } }
const cur = () => { const l = ST.lists.find(x => x.id === ST.cur) || null; if (l && !Array.isArray(l.dets)) { l.dets = l.det ? [l.det] : []; delete l.det; } return l; };

async function facs() {
  if (FACS) return FACS; const c = await client();
  const { data, error } = await c.from('mfm_factions').select('slug,name,version,fetched_at').order('name'); if (error) throw error; FACS = data || []; return FACS;
}
async function fac(slug) {
  if (slug && IB[slug] === undefined) { try { await ib(slug); } catch (_) { IB[slug] = null; } }
  if (DATA[slug]) return DATA[slug]; const c = await client();
  const { data, error } = await c.from('mfm_factions').select('data').eq('slug', slug).maybeSingle(); if (error) throw error; DATA[slug] = data ? data.data : null; return DATA[slug];
}

// ---------- IRONBUILT: rules texts per MFM faction (Space Marine chapters use the Adeptus Astartes file; the "(Codex)" version first)
const nrm = s => String(s || '').toLowerCase().replace(/[’'‘`]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const ASTARTES = ['space-marines', 'blood-angels', 'dark-angels', 'space-wolves', 'black-templars', 'deathwatch'];
let IBX = null; const IB = {};
async function ibIndex() { if (!IBX) { try { const r = await fetch('assets/data/ib/index.json', { cache: 'no-cache' }); IBX = r.ok ? await r.json() : { factions: [] }; } catch { IBX = { factions: [] }; } } return IBX; }
async function ib(slug) {
  if (!slug) return null; if (IB[slug] !== undefined) return IB[slug]; const ix = await ibIndex();
  const f = (FACS || []).find(x => x.slug === slug); const nm = nrm(f ? f.name : slug);
  const keys = ASTARTES.includes(slug) ? ['adeptus astartes codex', 'adeptus astartes'] : slug === 'imperial-agents' ? ['agents of the imperium'] : [nm + ' codex', nm];
  const files = keys.map(k => ix.factions.find(x => x.k === k)).filter(Boolean);
  const docs = (await Promise.all(files.map(x => fetch('assets/data/ib/' + x.file + '?v=' + encodeURIComponent(ix.version || '')).then(r => r.ok ? r.json() : null).catch(() => null)))).filter(Boolean);
  if (!docs.length) return (IB[slug] = null);
  const m = { u: {}, d: {}, e: {}, ar: null }; for (const d of docs.slice().reverse()) { Object.assign(m.u, d.u); Object.assign(m.d, d.d); Object.assign(m.e, d.e); m.ar = d.ar || m.ar; }
  return (IB[slug] = m);
}
const ibUnit = (slug, n) => { const m = IB[slug]; return m ? m.u[nrm(n)] || null : null; };
const para = t => esc(t || '').replace(/\n/g, '<br>');
function sheetHtml(x, mfm) {
  const wr = k => x.w.filter(w => w[1] === k);
  const wt = (k, h) => wr(k).length ? `<table class="ls-wt"><thead><tr><th>${h}</th><th>${k === 'R' ? 'Range' : ''}</th><th>A</th><th>${k === 'R' ? 'BS' : 'WS'}</th><th>S</th><th>AP</th><th>D</th></tr></thead><tbody>${wr(k).map(w => `<tr><td>${esc(w[0])}${w[8] ? `<small>${esc(w[8])}</small>` : ''}</td><td>${k === 'R' ? esc(w[2]) : ''}</td><td>${esc(w[3])}</td><td>${esc(w[4])}</td><td>${esc(w[5])}</td><td>${esc(w[6])}</td><td>${esc(w[7])}</td></tr>`).join('')}</tbody></table>` : '';
  return `<div class="ls-sheet">
    <table class="ls-st"><thead><tr><th></th><th>M</th><th>T</th><th>SV</th><th>W</th><th>LD</th><th>OC</th></tr></thead><tbody>${x.st.map(r => `<tr><td>${esc(r[0])}</td>${r.slice(1).map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    ${x.iv ? `<p class="small"><b>${esc(L('Rettungswurf (unverwundbar)', 'Invulnerable save'))}:</b> ${esc(x.iv)}</p>` : ''}
    ${wt('R', L('Fernkampfwaffen', 'Ranged weapons'))}${wt('M', L('Nahkampfwaffen', 'Melee weapons'))}
    ${x.core.length ? `<p class="small"><b>Core:</b> ${esc(x.core.join(', '))}</p>` : ''}${x.ar.length ? `<p class="small"><b>${esc(L('Armeeregel', 'Army rule'))}:</b> ${esc(x.ar.join(', '))}</p>` : ''}
    ${x.ab.map(a => `<p class="small"><b>${esc(a[0])}:</b> ${para(a[1])}</p>`).join('')}
    ${x.comp.length ? `<p class="small"><b>${esc(L('Zusammensetzung', 'Composition'))}:</b> ${esc(x.comp.map(c => `${c[1] === c[2] ? c[1] : c[1] + '–' + c[2]} ${c[0]}`).join(', '))}${x.b ? ` · Base ${esc(x.b)}` : ''}</p>` : ''}
    ${x.opt.length ? `<details class="ls-optd"><summary class="small">${esc(L('Ausrüstungsoptionen', 'Wargear options'))}</summary>${x.opt.map(g => `<p class="small"><b>${esc(g[0])}:</b> ${esc(g[1].map(o => o[1] ? `${o[0]} (+${o[1]})` : o[0]).join(' · '))}</p>`).join('')}</details>` : ''}
    ${x.ld.length ? `<p class="small"><b>Leader:</b> ${esc(x.ld.join(', '))}</p>` : ''}
    ${mfm && mfm.leader ? `<p class="small mute">MFM Leader: ${esc(mfm.leader.map(title).join(', '))}</p>` : ''}
    <p class="small mute">${esc(x.kw.join(', '))}</p></div>`;
}
async function showSheet(slug, name) {
  await ib(slug); const x = ibUnit(slug, name); const F = DATA[slug];
  if (!x) return toast(L('Für diese Einheit gibt es noch kein Datenblatt.', 'No datasheet for this unit yet.'), true);
  modal(title(name), sheetHtml(x, unitDef(F, name)) + credit(), { submit: L('Schließen', 'Close'), single: true, wide: true });
}
const credit = () => `<p class="small mute ls-cred">${esc(L('Regeltexte: IRONBUILT-Community-Daten', 'Rules texts: IRONBUILT community dataset'))} (<a href="https://github.com/IRONBUILT-LLC/ironbuilt-data" target="_blank" rel="noopener">CC BY-SA 4.0</a>)${IBX && IBX.title ? ' · ' + esc(IBX.title) : ''}</p>`;
async function showDet(slug, dn) {
  const m = await ib(slug); const d = m && m.d[nrm(dn)]; const F = DATA[slug]; const md = (F && F.detachments || []).find(x => x.n === dn);
  if (!d && !md) return;
  const enh = (md ? md.enh : []).map(e => { const t = m && (m.e[nrm(dn) + '|' + nrm(e[0])] || Object.entries(m.e).find(([k]) => k.endsWith('|' + nrm(e[0])))?.[1]); return `<p class="small"><b>${esc(e[0])} (${e[1]})${e[2] ? ` <span class="mute">– ${esc(e[2].map ? e[2].map(title).join(', ') : e[2])}</span>` : ''}:</b> ${t ? para(t.tx) : `<span class="mute">${esc(L('kein Text', 'no text'))}</span>`}</p>`; }).join('');
  modal(title(dn), `${md ? `<p class="small mute">${md.dp} DP · ${esc(md.disp.map(title).join(', '))}${md.unique ? ' · ' + esc(title(md.unique)) : ''}</p>` : ''}
    ${d && d.r ? `<h4>${esc(d.rn || L('Detachment-Regel', 'Detachment rule'))}</h4><p class="small">${para(d.r)}</p>` : ''}
    ${enh ? `<h4>Enhancements</h4>${enh}` : ''}
    ${d && d.s.length ? `<h4>${esc(L('Stratagems', 'Stratagems'))}</h4>${d.s.map(x => `<div class="ls-strat"><b>${esc(x[0])}</b> <span class="mute small">${esc(x[2])} CP · ${esc(x[1])}</span><p class="small"><b>${esc(L('Wann', 'When'))}:</b> ${para(x[3])}<br><b>${esc(L('Ziel', 'Target'))}:</b> ${para(x[4])}<br><b>${esc(L('Effekt', 'Effect'))}:</b> ${para(x[5])}</p></div>`).join('')}` : ''}
    ${!d ? `<p class="mute small">${esc(L('Für dieses Detachment gibt es noch keine Regeltexte.', 'No rules texts for this detachment yet.'))}</p>` : ''}${credit()}`, { submit: L('Schließen', 'Close'), single: true, wide: true });
}
async function showArmyRule(slug) { const m = await ib(slug); if (!m || !m.ar) return toast(L('Keine Armeeregel gefunden.', 'No army rule found.'), true);
  modal(m.ar[0] || L('Armeeregel', 'Army rule'), `<p class="small">${para(m.ar[1])}</p>${credit()}`, { submit: L('Schließen', 'Close'), single: true, wide: true }); }

// ---------- costs
const detsOf = (F, l) => (F && F.detachments || []).filter(d => (l.dets || []).includes(d.n));
const enhOf = (F, l) => detsOf(F, l).flatMap(d => d.enh.map(e => [e[0], e[1], d.n]));
const unitDef = (F, n) => (F && F.units || []).find(u => u.n === n);
function tierFor(def, k) { const ts = def.tiers || []; return ts.find(t => k >= t.from && (t.to == null || k <= t.to)) || ts[ts.length - 1]; }
function sizesOf(def) { const t = (def.tiers || [])[0]; return t ? t.sizes.map(s => s[0]) : [1]; }
function priceOf(F, l) {
  const seen = {}; let total = 0; const rows = [];
  for (const u of l.units) {
    const key = (u.src || '') + '|' + u.n; const def = unitDef(u.src ? DATA[u.src] : F, u.n); seen[key] = (seen[key] || 0) + 1; const k = seen[key];
    let p = 0, note = '';
    if (def) { const t = tierFor(def, k); const s = t && (t.sizes.find(x => x[0] === u.size) || t.sizes[0]); p = s ? s[1] : 0; if (t && (t.from > 1 || t.to != null) && (def.tiers || []).length > 1) note = t.from > 1 ? L(`${k}. Einheit`, `unit no. ${k}`) : '';
      for (const [w, c] of Object.entries(u.wg || {})) { const g = (def.wargear || []).find(x => x[0] === w); if (g) p += g[1] * c; } }
    const e = u.enh ? enhOf(F, l).find(x => x[0] === u.enh) : null; if (e) p += e[1];
    rows.push({ u, def, p, note, k }); total += p;
  }
  return { rows, total };
}

// ---------- page
export async function lists(el) {
  el0 = el; el.innerHTML = head() + `<p class="mute">${esc(L('Lädt …', 'Loading …'))}</p>`;
  if (DEMO) { el.innerHTML = head() + `<p class="mute">${esc(L('In der Demo gibt es keine MFM-Daten.', 'No MFM data in the demo.'))}</p>`; return; }
  try { await facs(); } catch (e) { el.innerHTML = head() + `<p class="err">${esc(e.message)}</p>`; return; }
  if (!FACS.length) { el.innerHTML = head() + `<p class="mute">${esc(L('Noch keine MFM-Daten geladen.', 'No MFM data loaded yet.'))}</p>`; return; }
  try { await syncDown(); } catch (e) { console.error(e); SYNC = 'err'; }
  if (!cur() && ST.lists.length) ST.cur = ST.lists[0].id;
  const l = cur(); if (l && l.fac) { try { await fac(l.fac); await Promise.all([...new Set(l.units.map(u => u.src).filter(Boolean))].map(fac)); } catch (_) {} }
  draw();
}
const head = () => `<p class="eyebrow"><a href="#/apps">← Apps</a> · ${esc(L('Listen (MFM)', 'Lists (MFM)'))}</p>`;
function draw() {
  // keep the page and the unit catalogue where they are: a full redraw would otherwise jump
  const y = scrollY, cs = el0.querySelector('.ls-cat'), cy = cs ? cs.scrollTop : 0;
  render();
  const c2 = el0.querySelector('.ls-cat'); if (c2) c2.scrollTop = cy; if (Math.abs(scrollY - y) > 1) scrollTo(0, y);
}
function render() {
  const l = cur(); const v = FACS[0] ? FACS[0].version : '';
  const top = `<div class="ls-top"><select data-pick aria-label="${esc(L('Liste', 'List'))}">${ST.lists.map(x => `<option value="${x.id}"${x.id === ST.cur ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}${ST.lists.length ? '' : `<option>${esc(L('– keine Liste –', '– no list –'))}</option>`}</select>
    <button type="button" class="btn primary sm" data-new>+ ${esc(L('Neue Liste', 'New list'))}</button>${l ? `<button type="button" class="btn ghost sm" data-dup>${esc(L('Kopieren', 'Duplicate'))}</button><button type="button" class="btn ghost sm" data-del>${esc(L('Löschen', 'Delete'))}</button>` : ''}
    ${l && ME ? `<label class="lb-chk"><input type="checkbox" data-share${l.sh ? ' checked' : ''}><span>${esc(L('Im Team teilen', 'Share with the team'))}</span></label>` : ''}
    ${SHARED.length ? `<select data-shared aria-label="${esc(L('Geteilte Listen', 'Shared lists'))}"><option value="">${esc(L(`Geteilte Listen im Team (${SHARED.length}) …`, `Shared team lists (${SHARED.length}) …`))}</option>${SHARED.map((r, i) => `<option value="${i}">${esc(r.name)} – ${esc(r.owner_name || '?')}</option>`).join('')}</select>` : ''}
    <span class="ls-sync mute small${SYNC === 'err' ? ' err' : ''}" data-sync>${esc(stTxt())}</span>
    <span class="mute small">MFM v${esc(v)} · ${esc(L('Punkte aus dem offiziellen Munitorum Field Manual', 'points from the official Munitorum Field Manual'))} · ${esc(L('Datenblätter und Regeln', 'datasheets and rules'))}: <a href="https://github.com/IRONBUILT-LLC/ironbuilt-data" target="_blank" rel="noopener">IRONBUILT</a> (CC BY-SA 4.0)</span></div>`;
  if (!l) { el0.innerHTML = head() + top + `<p class="mute">${esc(L('Lege eine Liste an, um loszulegen.', 'Create a list to start.'))}</p>`; return bind(); }
  const F = l.fac ? DATA[l.fac] : null; const { rows, total } = priceOf(F, l);
  const R = sizeRule(l.limit); const dsel = detsOf(F, l); const dp = dsel.reduce((a, d) => a + d.dp, 0);
  const over = total > l.limit; const enhUsed = {}; rows.forEach(r => { if (r.u.enh) enhUsed[r.u.enh] = (enhUsed[r.u.enh] || 0) + 1; });
  const cnt = {}; l.units.forEach(u => { cnt[u.n] = (cnt[u.n] || 0) + 1; }); const nEnh = rows.filter(r => r.u.enh).length;
  const warn = [over ? L(`${total - l.limit} Punkte über dem Limit.`, `${total - l.limit} points over the limit.`) : '', dp > R.dp ? L(`Detachments: ${dp} von ${R.dp} DP – zu viele.`, `Detachments: ${dp} of ${R.dp} DP – too many.`) : '',
    nEnh > R.enh ? L(`${nEnh} Enhancements – erlaubt sind ${R.enh}.`, `${nEnh} enhancements – ${R.enh} allowed.`) : '',
    ...Object.entries(cnt).filter(([, c]) => c > R.unit).map(([n, c]) => L(`${title(n)}: ${c}× – erlaubt sind ${R.unit} (Battleline ${R.unit * 2}).`, `${title(n)}: ${c}× – ${R.unit} allowed (battleline ${R.unit * 2}).`)), ...Object.entries(enhUsed).filter(([, c]) => c > 1).map(([e]) => L(`Enhancement „${e}“ ist mehrfach vergeben.`, `Enhancement “${e}” is used more than once.`))].filter(Boolean);
  const al = allies(l.fac); const src = al.find(a => a.slug === S.src) ? S.src : ''; const A = al.find(a => a.slug === src); const CF = src ? DATA[src] : F;
  const cat = CF ? (CF.units || []).filter(u => (!A || !A.f || A.f(u.n)) && (!S.q || u.n.toLowerCase().includes(S.q.toLowerCase()))).map(u => { const k = l.units.filter(x => x.n === u.n && (x.src || '') === src).length + 1; const t = tierFor(u, k);
    return `<li><div class="ls-cn"><b>${esc(title(u.n))}</b>${IB[src || l.fac] && ibUnit(src || l.fac, u.n) ? `<button type="button" class="ls-i" data-info="${esc(u.n)}" data-isrc="${src || l.fac}" title="${esc(L('Datenblatt', 'Datasheet'))}" aria-label="${esc(L('Datenblatt', 'Datasheet'))}">i</button>` : ''}${u.ch ? `<span class="ls-ch">${esc(u.ch)}</span>` : ''}${(u.tiers || []).length > 1 ? `<small class="mute">${esc((u.tiers || []).map(t2 => `${t2.from}${t2.to == null ? '+' : t2.to > t2.from ? '–' + t2.to : ''}: ${t2.sizes.map(s => s[1]).join('/')}`).join(' · '))}</small>` : ''}</div>
      <span class="ls-add">${(t ? t.sizes : []).map(s => `<button type="button" class="btn ghost sm" data-add="${esc(u.n)}" data-src="${src}" data-size="${s[0]}" title="${esc(L('Hinzufügen', 'Add'))}">${s[0]} × · ${s[1]}</button>`).join('')}</span></li>`; }).join('') : '';
  el0.innerHTML = head() + top + `<div class="ls">
    <div class="ls-bar"><input data-name value="${esc(l.name)}" maxlength="80" aria-label="${esc(L('Name', 'Name'))}">
      <label>${esc(L('Fraktion', 'Faction'))}<select data-fac><option value="">–</option>${FACS.map(f => `<option value="${f.slug}"${f.slug === l.fac ? ' selected' : ''}>${esc(title(f.name))}</option>`).join('')}</select></label>
      <label>${esc(L('Größe', 'Size'))}<select data-limit>${LIMITS.map(x => `<option${x === l.limit ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
      <div class="ls-total${over ? ' over' : ''}"><b>${total}</b> / ${l.limit} ${esc(L('Pkt', 'pts'))}</div></div>
    ${F ? `<div class="ls-dets"><span class="lbl">${esc(L('Detachments', 'Detachments'))} <b class="${dp > R.dp ? 'ls-bad' : ''}">${dp} / ${R.dp} DP</b></span>
      ${IB[l.fac] && IB[l.fac].ar ? `<button type="button" class="btn ghost sm" data-arule>${esc(L('Armeeregel', 'Army rule'))}</button>` : ''}
      ${dsel.map(d => `<span class="ls-det"><button type="button" class="ls-detn" data-detinfo="${esc(d.n)}" title="${esc(L('Regeln, Enhancements und Stratagems', 'Rules, enhancements and stratagems'))}">${esc(title(d.n))} <span class="ls-i" aria-hidden="true">i</span></button> <small>${d.dp} DP${d.ch ? ' ' + esc(d.ch) : ''} · ${esc(d.disp.map(title).join(', '))}${d.unique ? ' · ' + esc(title(d.unique)) : ''}</small><button type="button" class="icon xs" data-detrm="${esc(d.n)}" aria-label="${esc(L('Entfernen', 'Remove'))}">✕</button></span>`).join('')}
      ${(F.detachments || []).some(d => !(l.dets || []).includes(d.n) && d.dp <= R.dp - dp) ? `<select data-detadd aria-label="${esc(L('Detachment hinzufügen', 'Add detachment'))}"><option value="">+ ${esc(L('Detachment', 'Detachment'))} (${R.dp - dp} DP ${esc(L('frei', 'left'))})</option>${(F.detachments || []).filter(d => !(l.dets || []).includes(d.n) && d.dp <= R.dp - dp).map(d => `<option value="${esc(d.n)}">${esc(title(d.n))} (${d.dp} DP${d.ch ? ' ' + esc(d.ch) : ''} · ${esc(d.disp.map(title).join(', '))})</option>`).join('')}</select>` : ''}
      <small class="mute">${esc(L(`Enhancements: ${nEnh} / ${R.enh}`, `Enhancements: ${nEnh} / ${R.enh}`))}${l.limit > 2000 ? ' · ' + esc(L('über 2000 Punkte: Grenzen wie Strike Force angenommen', 'above 2000 points: Strike Force limits assumed')) : ''}</small></div>` : ''}
    ${warn.length ? `<p class="dp-warn small">${warn.map(esc).join('<br>')}</p>` : ''}
    <div class="ls-grid"><section class="dp-card"><h3>${esc(L('Armeeliste', 'Army list'))} <small class="mute">${l.units.length} ${esc(L('Einheiten', 'units'))}</small></h3>
      ${rows.length ? `<ul class="ls-list">${rows.map(r => listRow(l, r, enhOf(F, l))).join('')}</ul>` : `<p class="mute small">${esc(F ? L('Rechts Einheiten hinzufügen.', 'Add units from the right.') : L('Zuerst eine Fraktion wählen.', 'Choose a faction first.'))}</p>`}
      <div class="ls-exp"><button type="button" class="btn ghost sm" data-copy>${esc(L('Als Text kopieren', 'Copy as text'))}</button><small class="mute">${esc(L('Format wie die GW-App – lässt sich so auch im Deployment-Planer unter „Liste laden“ einfügen.', 'Same format as the GW app – can be pasted into the deployment planner (“Load list”).'))}</small></div></section>
    <section class="dp-card"><h3>${esc(L('Einheiten', 'Units'))}</h3>${F && al.length ? `<div class="seg ls-src" role="group">${[{ slug: '', label: title((FACS.find(x => x.slug === l.fac) || {}).name || '') }, ...al].map(a => `<button type="button" data-src2="${a.slug}" aria-pressed="${a.slug === src}">${esc(a.label)}</button>`).join('')}</div>${src ? `<p class="mute small">${esc(L('Einheiten aus einer anderen Fraktion – die Punkte stimmen, ob und wie viele erlaubt sind, prüft die App nicht.', 'Units from another faction – the points are right; whether and how many are allowed is not checked.'))}</p>` : ''}` : ''}${F ? `<input type="search" data-q value="${esc(S.q)}" placeholder="${esc(L('Suchen …', 'Search …'))}" class="ls-q">${CF ? `<ul class="ls-cat">${cat}</ul>` : `<p class="mute small">${esc(L('Lädt …', 'Loading …'))}</p>`}` : `<p class="mute small">${esc(L('Fraktion wählen.', 'Choose a faction.'))}</p>`}</section></div></div>`;
  bind();
}
function listRow(l, r, enhs) { // r.def already comes from the unit's own source
  const u = r.u, def = r.def; const sizes = def ? sizesOf(def) : [u.size];
  const wg = def && def.wargear ? def.wargear.map(([w, p]) => `<span class="ls-wg">${esc(w)} (${p}) <button type="button" class="icon xs" data-wg="${u.uid}" data-w="${esc(w)}" data-d="-1" aria-label="−">−</button><b>${(u.wg || {})[w] || 0}</b><button type="button" class="icon xs" data-wg="${u.uid}" data-w="${esc(w)}" data-d="1" aria-label="+">+</button></span>`).join('') : '';
  // enhancements only for characters (units with the Leader or Support ability), or where one is already chosen
  const enh = enhs.length && (u.enh || (def && (def.leader || def.support))) ? `<select data-enh="${u.uid}" aria-label="Enhancement"><option value="">${esc(L('Enhancement –', 'Enhancement –'))}</option>${enhs.map(([e, p, d]) => `<option value="${esc(e)}"${u.enh === e ? ' selected' : ''}${(() => { const m = IB[l.fac]; const t = m && m.e[nrm(d) + '|' + nrm(e)]; return t ? ` title="${esc(t.tx)}"` : ''; })()}>${esc(e)} (${p})${enhs.some(x => x[2] !== d) ? ' · ' + esc(title(d)) : ''}</option>`).join('')}</select>` : '';
  const srcName = u.src ? title((FACS.find(x => x.slug === u.src) || {}).name || u.src) : '';
  const sl = u.src || l.fac; const info = IB[sl] && ibUnit(sl, u.n) ? `<button type="button" class="ls-i" data-info="${esc(u.n)}" data-isrc="${sl}" title="${esc(L('Datenblatt', 'Datasheet'))}" aria-label="${esc(L('Datenblatt', 'Datasheet'))}">i</button>` : '';
  return `<li><div class="ls-lr"><b>${esc(title(u.n))}${info}${srcName ? ` <small class="mute">· ${esc(srcName)}</small>` : ''}</b>${sizes.length > 1 ? `<select data-size2="${u.uid}">${sizes.map(s => `<option${s === u.size ? ' selected' : ''} value="${s}">${s} ${esc(L('Modelle', 'models'))}</option>`).join('')}</select>` : `<small class="mute">${u.size} ${esc(u.size === 1 ? L('Modell', 'model') : L('Modelle', 'models'))}</small>`}
    <span class="ls-p">${r.p}${r.note ? ` <small class="mute">(${esc(r.note)})</small>` : ''}</span><span class="ls-ua"><button type="button" class="icon xs" data-cp="${u.uid}" title="${esc(L('Kopieren', 'Duplicate'))}" aria-label="${esc(L('Kopieren', 'Duplicate'))}">⧉</button><button type="button" class="icon xs" data-rm="${u.uid}" aria-label="${esc(L('Entfernen', 'Remove'))}">✕</button></span></div>
    ${wg || enh ? `<div class="ls-opt">${wg}${enh}</div>` : ''}${!def ? `<small class="dp-bad">${esc(L('Nicht mehr im MFM', 'No longer in the MFM'))}</small>` : ''}</li>`;
}
function textOf(l) {
  const F = DATA[l.fac]; const { rows, total } = priceOf(F, l); const f = FACS.find(x => x.slug === l.fac);
  const size = l.limit <= 1000 ? 'Incursion' : l.limit <= 2000 ? 'Strike Force' : 'Onslaught';
  return [`${l.name} (${total} Points)`, '', f ? title(f.name) : '', (l.dets || []).map(title).join(' + '), `${size} (${l.limit} Points)`, '',
    ...rows.map(r => [`${title(r.u.n)} (${r.p} Points)`, `  • ${r.u.size}x ${title(r.u.n)}`, ...Object.entries(r.u.wg || {}).filter(([, c]) => c > 0).map(([w, c]) => `    ◦ ${c}x ${w}`), ...(r.u.enh ? [`  • Enhancement: ${r.u.enh}`] : []), ''].join('\n')),
    `MFM v${f ? f.version : ''}`].join('\n');
}
// for the deployment planner: my lists from the account as text (GW app format), so they can be loaded as an army
export async function myListTexts() {
  if (DEMO) return []; const c = await client(); const { data: ses } = await c.auth.getSession(); const me = ses && ses.session ? ses.session.user.id : null; if (!me) return [];
  const { data, error } = await c.from('ls_lists').select('id,name,data').eq('user_id', me).order('updated_at', { ascending: false }); if (error || !data || !data.length) return [];
  await facs(); const out = [];
  for (const r of data) { const l = { ...r.data, name: r.name, dets: r.data.dets || [] }; if (!l.fac || !(l.units || []).length) continue;
    try { await fac(l.fac); await Promise.all([...new Set(l.units.map(u => u.src).filter(Boolean))].map(fac)); out.push({ id: r.id, name: r.name, fac: l.fac, txt: textOf(l) }); } catch (_) {} }
  return out;
}
function bind() {
  el0.onclick = async e => {
    const q = s => e.target.closest(s); const l = cur();
    if (q('[data-new]')) { const n = { id: uid(), name: L('Neue Liste', 'New list'), fac: l ? l.fac : '', dets: [], limit: 2000, units: [] }; ST.lists.unshift(n); ST.cur = n.id; save(); return draw(); }
    if (q('[data-dup]') && l) { const n = JSON.parse(JSON.stringify(l)); n.id = uid(); n.name = l.name + ' (2)'; n.units.forEach(u => { u.uid = uid(); }); ST.lists.unshift(n); ST.cur = n.id; save(); return draw(); }
    if (q('[data-del]') && l) { if (!await confirmBox(L(`„${l.name}“ löschen?`, `Delete “${l.name}”?`))) return; ST.lists = ST.lists.filter(x => x !== l); ST.cur = ST.lists[0] ? ST.lists[0].id : null; save(false); if (l.sy) removeRemote(l.id); return draw(); }
    if (q('[data-info]')) { const b = q('[data-info]'); return showSheet(b.dataset.isrc, b.dataset.info); }
    if (!l) return;
    if (q('[data-detinfo]')) return showDet(l.fac, q('[data-detinfo]').dataset.detinfo);
    if (q('[data-arule]')) return showArmyRule(l.fac);
    if (q('[data-add]')) { const b = q('[data-add]'); l.units.push({ uid: uid(), n: b.dataset.add, size: +b.dataset.size, wg: {}, enh: '', ...(b.dataset.src ? { src: b.dataset.src } : {}) }); save(); return draw(); }
    if (q('[data-src2]')) { S.src = q('[data-src2]').dataset.src2; if (S.src && !DATA[S.src]) { draw(); try { await fac(S.src); } catch (_) {} } return draw(); }
    if (q('[data-rm]')) { l.units = l.units.filter(u => u.uid !== q('[data-rm]').dataset.rm); save(); return draw(); }
    if (q('[data-cp]')) { const i = l.units.findIndex(u => u.uid === q('[data-cp]').dataset.cp); if (i >= 0) { const c = JSON.parse(JSON.stringify(l.units[i])); c.uid = uid(); c.enh = ''; l.units.splice(i + 1, 0, c); save(); } return draw(); }
    if (q('[data-wg]')) { const b = q('[data-wg]'); const u = l.units.find(x => x.uid === b.dataset.wg); if (!u) return; u.wg = u.wg || {}; u.wg[b.dataset.w] = Math.max(0, Math.min(20, (u.wg[b.dataset.w] || 0) + +b.dataset.d)); save(); return draw(); }
    if (q('[data-detrm]')) { const n = q('[data-detrm]').dataset.detrm; l.dets = (l.dets || []).filter(x => x !== n); const F = DATA[l.fac]; const ok = new Set(enhOf(F, l).map(x => x[0])); l.units.forEach(u => { if (u.enh && !ok.has(u.enh)) u.enh = ''; }); save(); return draw(); }
    if (q('[data-copy]')) { const t = textOf(l); try { await navigator.clipboard.writeText(t); toast(L('Liste kopiert.', 'List copied.')); } catch { toast(L('Kopieren nicht möglich.', 'Copy failed.'), true); } return; }
  };
  el0.onchange = async e => {
    const t = e.target; const l = cur();
    if (t.matches('[data-shared]')) { const r = SHARED[+t.value]; if (!r) return; const n = { ...JSON.parse(JSON.stringify(r.data)), id: uid(), name: `${r.name} (${r.owner_name || L('geteilt', 'shared')})`.slice(0, 120) }; delete n.sy; delete n.sh; (n.units || []).forEach(u => { u.uid = uid(); });
      ST.lists.unshift(n); ST.cur = n.id; save(); if (n.fac) { await fac(n.fac); await Promise.all([...new Set((n.units || []).map(u => u.src).filter(Boolean))].map(fac)); } toast(L('Als eigene Kopie geöffnet.', 'Opened as your own copy.')); return draw(); }
    if (t.matches('[data-pick]')) { ST.cur = t.value; S.src = ''; save(false); const n = cur(); if (n && n.fac) { await fac(n.fac); await Promise.all([...new Set(n.units.map(u => u.src).filter(Boolean))].map(fac)); } return draw(); }
    if (!l) return;
    if (t.matches('[data-share]')) { l.sh = t.checked; save(false); return; }
    if (t.matches('[data-name]')) { l.name = t.value.trim() || l.name; save(); return draw(); }
    if (t.matches('[data-fac]')) { if (l.units.length && t.value !== l.fac && !await confirmBox(L('Fraktion wechseln? Die Einheiten werden entfernt.', 'Change faction? The units are removed.'))) { t.value = l.fac; return; } if (t.value !== l.fac) { l.units = []; l.dets = []; S.src = ''; } l.fac = t.value; if (l.fac) await fac(l.fac); save(); return draw(); }
    if (t.matches('[data-detadd]')) { if (t.value) { l.dets = [...(l.dets || []), t.value]; save(); } return draw(); }
    if (t.matches('[data-limit]')) { l.limit = +t.value; save(); return draw(); }
    if (t.matches('[data-size2]')) { const u = l.units.find(x => x.uid === t.dataset.size2); if (u) u.size = +t.value; save(); return draw(); }
    if (t.matches('[data-enh]')) { const u = l.units.find(x => x.uid === t.dataset.enh); if (u) u.enh = t.value; save(); return draw(); }
  };
  el0.oninput = e => { if (e.target.matches('[data-q]')) { S.q = e.target.value; const pos = e.target.selectionStart; draw(); const i = el0.querySelector('[data-q]'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch {} } } };
}
