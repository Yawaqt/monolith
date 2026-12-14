// Army list as a readable "card" document: every unit with its datasheet and the chosen loadout, the army rule and
// detachment rules, enhancements, and at the very end all stratagems of the chosen detachments. Used by the list
// builder's PDF export (phone-sized pages, printed with the browser) and by the mission tracker during a game.
// Data: the list builder's IRONBUILT documents (assets/data/ib/lb, CC BY-SA 4.0).
import { db } from './db.js?v=202612141023';
import { getLang } from './i18n.js?v=202612141023';
import { esc } from './core.js?v=202612141023';
import { SIZES, kdcFactions, kdcMerge, kdcKey, catalog, detachments, validate, loadoutLines, dispoName, GROUP_ORDER } from './lb-core.js?v=202612141023';

const L = (de, en) => getLang() === 'de' ? de : en;
const cache = new Map();
async function ix() { if (!cache.has('ix')) { const r = await fetch('assets/data/ib/lb/index.json', { cache: 'no-cache' }); if (!r.ok) throw new Error(L('Spieldaten fehlen.', 'Game data missing.')); cache.set('ix', await r.json()); } return cache.get('ix'); }
async function doc(id) { const k = 'd:' + id; if (!cache.has(k)) { const i = await ix(); const r = await fetch(`assets/data/ib/lb/${id}.json?b=${encodeURIComponent(i.built_at)}`); cache.set(k, r.ok ? await r.json() : null); } return cache.get(k); }

// everything needed to show one saved list (a row of public.lb_lists)
export async function loadList(row) {
  const i = await ix(); const fac = kdcFactions(i).find(f => f.key === kdcKey(row.faction)); if (!fac) throw new Error(L('Fraktion nicht gefunden.', 'Faction not found.'));
  const [own, par] = await Promise.all([doc(fac.kdc), fac.parent ? doc(fac.parent) : null]);
  const wh = kdcMerge(fac, own, par, i); const list = { size: 'strike', dets: [], fd: '', units: [], ...(row.data || {}), name: row.name };
  const dets = detachments(wh, null, null); const cat = catalog(fac, wh, null, null, { legends: !!list.legends });
  const rules = (own && own.rules && own.rules.length ? own.rules : par && par.rules) || [];
  return { row, list, fac, cat, dets, rules, v: validate(list, cat, dets), src: i };
}
export async function myLists() { try { return await db.list('lb_lists', ['updated_at', 'desc']); } catch { return []; } }

const GROUP_DE = { 'Epic Hero': 'Epic Heroes', Character: 'Characters', Battleline: 'Battleline', 'Dedicated Transport': 'Dedicated Transports', Other: L('Weitere Einheiten', 'Other units') };
const para = t => esc(t || '').replace(/\n/g, '<br>');
function stats(ds) {
  return `<table class="lv-st"><thead><tr><th></th><th>M</th><th>T</th><th>SV</th><th>W</th><th>LD</th><th>OC</th></tr></thead><tbody>${ds.m.map(x => `<tr><td>${esc(x[0])}${x[4] && x[4] !== '-' ? ` <small>${esc(x[4])}++</small>` : ''}</td><td>${esc(x[1])}</td><td>${esc(x[2])}</td><td>${esc(x[3])}</td><td>${esc(x[5])}</td><td>${esc(x[6])}</td><td>${esc(x[7])}</td></tr>`).join('')}</tbody></table>`;
}
function weapons(ds, kind) {
  const ws = ds.w.filter(w => (w[2] === 'Melee') === (kind === 'M')); if (!ws.length) return '';
  return `<table class="lv-w"><thead><tr><th>${esc(kind === 'M' ? L('Nahkampf', 'Melee') : L('Fernkampf', 'Ranged'))}</th>${kind === 'M' ? '' : '<th>R</th>'}<th>A</th><th>${kind === 'M' ? 'WS' : 'BS'}</th><th>S</th><th>AP</th><th>D</th></tr></thead><tbody>${ws.map(w => `<tr><td>${esc(w[0])}${w[8] ? `<small>${esc(w[8])}</small>` : ''}</td>${kind === 'M' ? '' : `<td>${esc(w[1])}</td>`}<td>${esc(w[3])}</td><td>${esc(w[4])}</td><td>${esc(w[5])}</td><td>${esc(w[6])}</td><td>${esc(w[7])}</td></tr>`).join('')}</tbody></table>`;
}
function unitBlock(r, rows) {
  const { u, c } = r; if (!c || !c.ds) return `<section class="lv-u"><h3>${esc(c ? c.name : '?')}</h3></section>`;
  const ds = c.ds; const lo = loadoutLines(c, u); const att = u.lead ? rows.find(x => x.u.uid === u.lead) : null; const guests = rows.filter(x => x.u.lead === u.uid);
  const core = ds.ab.filter(a => a[1] === 'Core').map(a => a[0]); const ab = ds.ab.filter(a => a[1] !== 'Core');
  return `<section class="lv-u" data-g="${esc(c.group)}"><header><h3>${esc(c.name)}</h3><span class="lv-p">${r.pts}</span></header>
    <p class="lv-meta">${u.size > 1 ? `${u.size} ${esc(L('Modelle', 'models'))} · ` : ''}${u.warlord ? '<b>Warlord</b> · ' : ''}${att && att.c ? `${esc(L('angeschlossen an', 'attached to'))} ${esc(att.c.name)} · ` : ''}${guests.length ? `${esc(L('mit', 'with'))} ${guests.map(g => esc(g.c ? g.c.name : '?')).join(', ')} · ` : ''}${esc(GROUP_DE[c.group] || '')}</p>
    ${stats(ds)}${weapons(ds, 'R')}${weapons(ds, 'M')}
    ${lo.length || ds.lo ? `<p class="lv-lo"><b>${esc(L('Ausrüstung', 'Wargear'))}:</b> ${esc(lo.length ? lo.join(', ') : ds.lo)}</p>` : ''}
    ${r.enh ? `<div class="lv-enh"><b>Enhancement: ${esc(r.enh.n)}</b>${r.enh.tx ? `<p>${para(r.enh.tx)}</p>` : ''}</div>` : ''}
    ${core.length ? `<p class="lv-core"><b>Core:</b> ${esc(core.join(', '))}</p>` : ''}
    ${ab.map(a => `<p class="lv-ab"><b>${esc(a[0])}</b>${a[2] ? ' – ' + para(a[2]) : ''}</p>`).join('')}
    ${ds.kw.length ? `<p class="lv-kw">${esc(ds.kw.join(', '))}</p>` : ''}</section>`;
}
function rulesHtml(ctx) {
  const { list, dets, rules } = ctx; const chosen = dets.filter(d => (list.dets || []).includes(d.n));
  return rules.map(([n, t]) => `<section class="lv-r"><h3>${esc(n)}</h3><p>${para(t)}</p></section>`).join('') +
    chosen.map(d => `<section class="lv-r"><h3>${esc(d.name)} <small>${d.dp} DP · ${esc(d.fd.map(dispoName).join(', '))}</small></h3>${(d.rule || []).map(([n, t]) => `<p><b>${esc(n)}</b><br>${para(t)}</p>`).join('')}
      ${d.e.length ? `<h4>Enhancements</h4>${d.e.map(e => `<p class="lv-ab"><b>${esc(e.n)} (${e.pts})</b>${e.tx ? ' – ' + para(e.tx) : ''}</p>`).join('')}` : ''}</section>`).join('');
}
function stratsHtml(ctx) {
  const { list, dets } = ctx; const strats = dets.filter(d => (list.dets || []).includes(d.n)).flatMap(d => (d.st || []).map(s => ({ s, det: d.name })));
  return strats.map(({ s, det }) => `<section class="lv-s"><header><b>${esc(s[0])}</b><span>${esc(s[2])} CP</span></header><p class="lv-s-t">${esc(s[1])} · ${esc(det)}</p>
    <p><b>${esc(L('Wann', 'When'))}:</b> ${para(s[3])}</p><p><b>${esc(L('Ziel', 'Target'))}:</b> ${para(s[4])}</p><p><b>${esc(L('Effekt', 'Effect'))}:</b> ${para(s[5])}</p></section>`).join('') || `<p class="mute">${esc(L('Keine Stratagems (kein Detachment gewählt).', 'No stratagems (no detachment chosen).'))}</p>`;
}
// attached characters go with their unit: one entry per unit with its leaders (bodyguard first)
function teams(rows) {
  const att = r => r.u.lead && rows.some(x => x.u.uid === r.u.lead);
  return rows.filter(r => !att(r)).map(r => ({ r, guests: rows.filter(x => x.u.lead === r.u.uid) }));
}
function teamBlock(t, rows) {
  if (!t.guests.length) return unitBlock(t.r, rows);
  const pts = t.r.pts + t.guests.reduce((a, g) => a + g.pts, 0);
  return `<div class="lv-team"><p class="lv-team-h"><b>${esc([t.r, ...t.guests].map(x => x.c ? x.c.name : '?').join(' + '))}</b><span>${pts}</span></p>${unitBlock(t.r, rows)}${t.guests.map(g => unitBlock(g, rows)).join('')}</div>`;
}
// pieces for the mission tracker's side panels
export function parts(ctx) {
  const rows = ctx.v.rows; const S = SIZES[ctx.list.size] || SIZES.strike;
  return { title: ctx.list.name, sub: `${ctx.fac.name} · ${S.label} · ${ctx.v.pts} ${L('Pkt', 'pts')}`,
    units: teams(rows).map(t => { const all = [t.r, ...t.guests]; return { uid: t.r.u.uid, name: all.map(x => x.c ? x.c.name : '?').join(' + '), pts: all.reduce((a, x) => a + x.pts, 0), size: t.r.u.size, enh: all.map(x => x.enh ? x.enh.n : '').filter(Boolean).join(', '), group: t.r.c ? t.r.c.group : 'Other', warlord: all.some(x => x.u.warlord), html: all.map(x => unitBlock(x, rows)).join('') }; }),
    rules: rulesHtml(ctx), strats: stratsHtml(ctx) };
}
// the whole document; opts.nav adds a jump bar (units / rules / stratagems)
// the whole document; opts.nav adds a jump bar (units / rules / stratagems)
export function listHtml(ctx, opts = {}) {
  const { list, fac, dets, rules, v } = ctx; const S = SIZES[list.size] || SIZES.strike; const rows = v.rows;
  const chosen = dets.filter(d => (list.dets || []).includes(d.n));
  const T = teams(rows); const units = GROUP_ORDER.map(g => { const ts = T.filter(t => (t.r.c ? t.r.c.group : 'Other') === g); return ts.length ? `<h2 class="lv-gh">${esc(GROUP_DE[g])}</h2>${ts.map(t => teamBlock(t, rows)).join('')}` : ''; }).join('');
  return `<div class="lv">
    <header class="lv-head"><h1>${esc(list.name)}</h1><p>${esc(fac.name)} · ${esc(S.label)} · <b>${v.pts}</b> / ${S.pts} ${esc(L('Pkt', 'pts'))}</p>
      <p>${chosen.map(d => `${esc(d.name)} (${d.dp} DP)`).join(' · ') || '–'}${list.fd ? ` · ${esc(L('Disposition', 'Disposition'))}: <b>${esc(list.fd)}</b>` : ''}</p>
      <ol class="lv-toc">${T.flatMap(t => [t.r, ...t.guests]).map(r => `<li><span>${esc(r.c ? r.c.name : '?')}${r.u.size > 1 ? ` <small>×${r.u.size}</small>` : ''}${r.enh ? ` <small>· ${esc(r.enh.n)}</small>` : ''}</span><span>${r.pts}</span></li>`).join('')}</ol></header>
    ${opts.nav ? `<nav class="lv-nav"><a href="#lv-units" data-lvjump="units">${esc(L('Einheiten', 'Units'))}</a><a href="#lv-rules" data-lvjump="rules">${esc(L('Regeln', 'Rules'))}</a><a href="#lv-strats" data-lvjump="strats">Stratagems</a></nav>` : ''}
    <div id="lv-units" class="lv-sec">${units}</div>
    <div id="lv-rules" class="lv-sec lv-break"><h2 class="lv-gh">${esc(L('Armee- und Detachment-Regeln', 'Army and detachment rules'))}</h2>${rulesHtml(ctx)}</div>
    <div id="lv-strats" class="lv-sec lv-break"><h2 class="lv-gh">Stratagems</h2>${stratsHtml(ctx)}</div>
    <p class="lv-src">${esc(L('Regeltexte', 'Rules texts'))}: IRONBUILT community datasets (CC BY-SA 4.0) · ${esc(ctx.src && ctx.src.title || '')} · Warhammer 40,000 © Games Workshop</p></div>`;
}
