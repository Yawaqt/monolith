// Army list as a readable "card" document: every unit with its datasheet and the chosen loadout, the army rule and
// detachment rules, enhancements, and at the very end all stratagems of the chosen detachments. Used by the list
// builder's PDF export (phone-sized pages, printed with the browser) and by the mission tracker during a game.
// Data: the list builder's IRONBUILT documents (assets/data/ib/lb, CC BY-SA 4.0).
import { db } from './db.js?v=202612270235';
import { getLang } from './i18n.js?v=202612270235';
import { esc } from './core.js?v=202612270235';
import { modelStacks, stackGear, loState, wargearAbs, weaponCounts, SIZES, kdcFactions, kdcMerge, kdcKey, catalog, detachments, validate, loadoutLines, dispoName, GROUP_ORDER } from './lb-core.js?v=202612270235';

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

// stat lines of a unit: one per profile, plus separate lines for models whose wargear gives an invulnerable save (Mistshield)
const nk = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const statOf = (ds, name) => { const m = ds.m || []; if (ds.ms && ds.ms[name] != null && m[ds.ms[name]]) return m[ds.ms[name]]; return m.find(x => nk(x[0]) === nk(name)) || m.find(x => nk(name).includes(nk(x[0])) || nk(x[0]).includes(nk(name))) || m[0]; };
const invN = x => { const n = parseInt(String(x || ''), 10); return n >= 2 && n <= 6 ? n : 0; };
function statRows(r) {
  const ds = r.c.ds; if (!ds.cm) return ds.m.map(x => ({ label: x[0], m: x, inv: invN(x[4]) }));
  const rows = new Map();
  for (const st of modelStacks(ds.cm, loState(ds.cm, r.u))) { const m = statOf(ds, st.s.n); if (!m) continue;
    const give = st.opts.map(o => [o.o.n, ((o.o.ab || '').match(/(\d)\+ invulnerable save/i) || [])[1]]).filter(x => x[1]);
    const inv = give.length ? Math.min(...give.map(x => +x[1]), invN(m[4]) || 7) : invN(m[4]);
    const label = give.length ? `${st.s.n} (${give.map(x => x[0]).join(', ')})` : ds.m.length > 1 ? m[0] : r.c.name;
    const k = label + '|' + inv; if (!rows.has(k)) rows.set(k, { label, m, inv, n: 0 }); rows.get(k).n += st.n; }
  return [...rows.values()];
}
// the models one by one: "4× Voidreaver with Shuriken rifle: Shuriken rifle, Close Combat Weapon"
function compLines(r) {
  const ds = r.c.ds; if (!ds.cm) return null; const st = modelStacks(ds.cm, loState(ds.cm, r.u)); if (!st.length) return null;
  return st.map(x => `${x.n}× ${x.s.n}: ${stackGear(x).join(', ')}`);
}
const GROUP_DE = { 'Epic Hero': 'Epic Heroes', Character: 'Characters', Battleline: 'Battleline', 'Dedicated Transport': 'Dedicated Transports', Other: 'Other Datasheets' };
const para = t => esc(t || '').replace(/\n/g, '<br>');
function stats(ds) {
  return `<table class="lv-st"><thead><tr><th></th><th>M</th><th>T</th><th>SV</th><th>W</th><th>LD</th><th>OC</th></tr></thead><tbody>${ds.m.map(x => `<tr><td>${esc(x[0])}${x[4] && x[4] !== '-' ? ` <small>${esc(x[4])}++</small>` : ''}</td><td>${esc(x[1])}</td><td>${esc(x[2])}</td><td>${esc(x[3])}</td><td>${esc(x[5])}</td><td>${esc(x[6])}</td><td>${esc(x[7])}</td></tr>`).join('')}</tbody></table>`;
}
// weapon rows of one or more units (unit + attached characters) with how many models carry each; weapons nobody carries are left out
const wkey = n => String(n || '').toLowerCase().replace(/^[➤>\s]+/, '').trim();
function weaponRows(members) {
  const rows = []; // { w, n, who }
  for (const { ds, u, name } of members) { const cnt = weaponCounts(ds, u); const ck = cnt ? new Map([...cnt].map(([k, v]) => [wkey(k), v])) : null;
    for (const w of ds.w) { const n = ck ? (ck.get(wkey(w[0])) || 0) : null; if (ck && !n) continue; rows.push({ w, n, who: members.length > 1 ? name : '' }); } }
  return rows;
}
function weapons(rows, kind) {
  const ws = rows.filter(r => (r.w[2] === 'Melee') === (kind === 'M')); if (!ws.length) return '';
  return `<table class="lv-w"><thead><tr><th>${esc(kind === 'M' ? 'Melee Weapons' : 'Ranged Weapons')}</th>${kind === 'M' ? '' : '<th>R</th>'}<th>A</th><th>${kind === 'M' ? 'WS' : 'BS'}</th><th>S</th><th>AP</th><th>D</th></tr></thead><tbody>${ws.map(({ w, n, who }) => `<tr><td>${n ? `<b class="lv-n">${n}×</b> ` : ''}${esc(String(w[0]).replace(/^➤\s*/, ''))}${who ? ` <em class="lv-who">${esc(who)}</em>` : ''}${w[8] ? `<small>${esc(w[8])}</small>` : ''}</td>${kind === 'M' ? '' : `<td>${esc(w[1])}</td>`}<td>${esc(w[3])}</td><td>${esc(w[4])}</td><td>${esc(w[5])}</td><td>${esc(w[6])}</td><td>${esc(w[7])}</td></tr>`).join('')}</tbody></table>`;
}
function unitBlock(r, rows) { return teamCard([r], rows); }
// one card for a unit and the characters attached to it: one stats table, one weapons table (with counts), all rules
function teamCard(rs, rows) {
  const ok = rs.filter(r => r.c && r.c.ds); if (!ok.length) return `<section class="lv-u"><h3>${esc(rs.map(r => r.c ? r.c.name : '?').join(' + '))}</h3></section>`;
  const main = ok[0]; const pts = rs.reduce((a, r) => a + r.pts, 0); const name = rs.map(r => r.c ? r.c.name : '?').join(' + ');
  const members = ok.map(r => ({ ds: r.c.ds, u: r.u, name: r.c.name })); const wr = weaponRows(members);
  const st = `<table class="lv-st"><thead><tr><th></th><th>M</th><th>T</th><th>SV</th><th>W</th><th>LD</th><th>OC</th></tr></thead><tbody>${ok.flatMap(r => statRows(r).map(({ label, m: x, inv, n }) => `<tr><td>${n && ok.length + statRows(r).length > 2 ? `<b class="lv-n">${n}×</b> ` : ''}${esc(label)}${inv ? ` <small>${inv}++</small>` : ''}</td><td>${esc(x[1])}</td><td>${esc(x[2])}</td><td>${esc(x[3])}</td><td>${esc(x[5])}</td><td>${esc(x[6])}</td><td>${esc(x[7])}</td></tr>`)).join('')}</tbody></table>`;
  const meta = [main.u.size > 1 ? `${main.u.size} ${L('Modelle', 'models')}` : '', ...ok.filter(r => r.u.warlord).map(r => `Warlord: ${r.c.name}`), GROUP_DE[main.c.group] || ''].filter(Boolean).join(' · ');
  const rules = ok.map(r => { const ds = r.c.ds; const lo = compLines(r) || loadoutLines(r.c, r.u); const core = ds.ab.filter(a => a[1] === 'Core').map(a => a[0]); const ab = ds.ab.filter(a => a[1] !== 'Core');
    return `${ok.length > 1 ? `<h4 class="lv-sub">${esc(r.c.name)}${r.pts ? ` <span>${r.pts}</span>` : ''}</h4>` : ''}
      ${lo.length || ds.lo ? (compLines(r) ? `<div class="lv-lo"><b>${esc(L('Modelle', 'Models'))}:</b><ul>${lo.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : `<p class="lv-lo"><b>${esc(L('Ausrüstung', 'Wargear'))}:</b> ${esc(lo.length ? lo.join(', ') : ds.lo)}</p>`) : ''}
      ${r.enh ? `<div class="lv-enh"><b>Enhancement: ${esc(r.enh.n)}</b>${r.enh.tx ? `<p>${para(r.enh.tx)}</p>` : ''}</div>` : ''}
      ${wargearAbs(r.c, r.u).map(([n, tx]) => `<p class="lv-ab"><b>${esc(n)}</b> – ${para(tx)}</p>`).join('')}
      ${core.length ? `<p class="lv-core"><b>Core:</b> ${esc(core.join(', '))}</p>` : ''}
      ${ab.map(a => `<p class="lv-ab"><b>${esc(a[0])}</b>${a[2] ? ' – ' + para(a[2]) : ''}</p>`).join('')}`; }).join('');
  return `<section class="lv-u${ok.length > 1 ? ' lv-team' : ''}" data-g="${esc(main.c.group)}"><header><h3>${esc(name)}</h3><span class="lv-p">${pts}</span></header>
    <p class="lv-meta">${esc(meta)}</p>${st}${weapons(wr, 'R')}${weapons(wr, 'M')}${rules}
    <p class="lv-kw">${esc([...new Set(ok.flatMap(r => r.c.ds.kw))].join(', '))}</p></section>`;
}
function rulesHtml(ctx) {
  const { list, dets, rules } = ctx; const chosen = dets.filter(d => (list.dets || []).includes(d.n));
  return rules.map(([n, t, parts]) => `<section class="lv-r"><h3>${esc(n)}</h3><p>${para(t)}</p>${(parts || []).map(([pn, pd]) => `<p class="lv-ab"><b>${esc(pn)}</b> – ${para(pd)}</p>`).join('')}</section>`).join('') +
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
function teamBlock(t, rows) { return teamCard([t.r, ...t.guests], rows); }
// pieces for the mission tracker's side panels
export function parts(ctx) {
  const rows = ctx.v.rows; const S = SIZES[ctx.list.size] || SIZES.strike;
  return { title: ctx.list.name, sub: `${ctx.fac.name} · ${S.label} · ${ctx.v.pts} ${L('Pkt', 'pts')}`,
    units: teams(rows).map(t => { const all = [t.r, ...t.guests]; return { uid: t.r.u.uid, name: all.map(x => x.c ? x.c.name : '?').join(' + '), pts: all.reduce((a, x) => a + x.pts, 0), size: t.r.u.size, enh: all.map(x => x.enh ? x.enh.n : '').filter(Boolean).join(', '), group: t.r.c ? t.r.c.group : 'Other', warlord: all.some(x => x.u.warlord), html: teamCard(all, rows) }; }),
    rules: rulesHtml(ctx), strats: stratsHtml(ctx) };
}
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

// building blocks for the game mode (pages-play.js)
export { teams, teamCard, statRows, weaponRows, weapons as weaponTable, rulesHtml };
