// Public live tracker for a BCP event: chosen players, their opponent and result per round. Refreshes every 5 minutes.
import { esc, $, state, role } from './core.js?v=202612091129';
import { CONFIG } from './config.js?v=202612091129';
import { db } from './db.js?v=202612091129';
import { getLang } from './i18n.js?v=202612091129';
const L = (de, en) => getLang() === 'en' ? en : de;
let timer = null, tick = null;
const ago = iso => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 1 ? L('gerade eben', 'just now') : L(`vor ${m} Min.`, `${m} min ago`); };
const res = g => g.bye ? ['bye', L('Freilos', 'Bye')] : !g.done ? ['open', L('läuft', 'playing')] : g.result === 2 ? ['w', L('Sieg', 'Win')] : g.result === 0 ? ['l', L('Niederlage', 'Loss')] : g.result === 1 ? ['d', L('Remis', 'Draw')] : ['open', L('fertig', 'done')];
const LIST = id => id ? `https://www.bestcoastpairings.com/list/${encodeURIComponent(id)}` : '';
const lk = (id, txt) => id ? ` <a class="bl-list" href="${LIST(id)}" target="_blank" rel="noopener">${esc(txt || L('Liste', 'List'))}</a>` : '';
const gr = n => n ? `<span class="bl-gr" title="${esc(L('Platz im Global Ranking', 'Global ranking position'))}">GR #${n}</span>` : '';
const score = g => g.score != null && g.oppScore != null && (g.done || g.score || g.oppScore) ? `${g.score} : ${g.oppScore}` : '';
export async function bcpLive(el, id) {
  clearInterval(timer); clearInterval(tick);
  el.innerHTML = `<div class="bl"><p class="mute">${esc(L('Lade Daten von Best Coast Pairings …', 'Loading from Best Coast Pairings …'))}</p></div>`;
  let round = null, data = null, lastPlayed = 0;
  const load = async (fresh = false) => {
    try { const r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/bcp-live?event=${encodeURIComponent(id)}${fresh ? '&fresh=1' : ''}`, { cache: 'no-store', headers: state.session?.access_token ? { Authorization: `Bearer ${state.session.access_token}` } : {} }); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); data = j; }
    catch (e) { if (!data) { el.innerHTML = `<div class="notice">${esc(L('Für dieses Event gibt es keinen Live-Tracker oder BCP ist gerade nicht erreichbar.', 'No live tracker for this event, or BCP is not reachable right now.'))}</div>`; return; } }
    draw();
  };
  const draw = () => {
    if (!data || !location.hash.startsWith('#/bcp/')) return;
    const rounds = Math.max(data.event.rounds || 0, ...data.tracked.flatMap(p => (p.games || []).map(g => g.round || 0)));
    const played = Math.max(0, ...data.tracked.flatMap(p => (p.games || []).map(g => g.round || 0)));
    if (round == null || round > played || played > lastPlayed) round = played || 1; lastPlayed = played;
    const list = data.tracked.slice().sort((a, b) => (a.missing - b.missing) || ((a.rank ?? 1e9) - (b.rank ?? 1e9)) || a.name.localeCompare(b.name));
    const anyRank = list.some(p => p.rank != null);
    document.title = `Live · ${data.title || data.event.name || 'BCP'}`;
    el.innerHTML = `<div class="bl">
      <div class="page-head"><p class="kicker">${esc(data.friends ? L('Live-Tracker · Freunde des Teams', 'Live tracker · friends of the team') : L('Live-Tracker · Team Monolith', 'Live tracker · Team Monolith'))}</p><h1>${esc(data.title || data.event.name || 'BCP Event')}</h1>
        <p class="mute small"><span class="bl-dot" aria-hidden="true"></span>${esc(L('Stand', 'Updated'))}: <span data-ago>${esc(ago(data.fetchedAt))}</span> · ${esc(L('aktualisiert sich alle 5 Minuten', 'refreshes every 5 minutes'))} · <button type="button" class="linkbtn" data-reload>${esc(L('jetzt aktualisieren', 'refresh now'))}</button></p></div>
      <section class="card bl-stand"><h2>${esc(L('Aktueller Stand', 'Standings'))}</h2>
        <table class="bl-t"><thead><tr>${anyRank ? `<th class="num">#</th>` : ''}<th>${esc(L('Spieler', 'Player'))}</th><th class="num">${esc(L('S-U-N', 'W-D-L'))}</th><th class="num hide-s">${esc(L('Punkte', 'Points'))}</th></tr></thead><tbody>
        ${list.map(p => p.missing ? `<tr><td${anyRank ? ' colspan="2"' : ''}>${esc(p.name)} <small class="mute">${esc(L('nicht im Event gefunden', 'not found in the event'))}</small></td><td></td><td class="hide-s"></td></tr>`
          : `<tr>${anyRank ? `<td class="num">${p.rank ?? '–'}</td>` : ''}<td><b>${esc(p.name)}</b> ${gr(p.grank)}<small class="mute">${esc(p.faction || '')}${lk(p.list)}</small></td><td class="num"><b>${p.w}-${p.d}-${p.l}</b></td><td class="num hide-s">${p.pts}</td></tr>`).join('')}
        </tbody></table>${anyRank ? `<p class="mute small">${esc(L(`# = berechnete Platzierung unter ${data.total} Spielern (nach Siegen, dann Punkten). BCP blendet die offizielle Platzierung bei diesem Event aus.`, `# = calculated placing among ${data.total} players (by wins, then points). BCP hides the official placings for this event.`))}</p>` : ''}</section>
      <div class="seg bl-rounds" role="tablist">${Array.from({ length: rounds || 1 }, (_, i) => i + 1).map(n => `<button type="button" data-rd="${n}" aria-pressed="${n === round}"${n > played ? ' disabled' : ''}><span class="hide-s">${esc(L('Runde', 'Round'))} </span><span class="show-s">R</span>${n}</button>`).join('')}</div>
      <section class="bl-games">${list.filter(p => !p.missing).map(p => { const g = (p.games || []).find(x => x.round === round); if (!g) return `<div class="bl-g"><div class="bl-n"><b>${esc(p.name)}</b></div><div class="mute small">${esc(L('noch keine Paarung', 'not paired yet'))}</div></div>`;
          const [k, lbl] = res(g); return `<div class="bl-g bl-${k}"><div class="bl-n"><b>${esc(p.name)}</b> ${gr(p.grank)}<small>${esc(p.faction || '')}${lk(p.list)}</small></div>
          <div class="bl-vs"><span class="bl-res">${esc(lbl)}</span>${score(g) ? `<span class="bl-sc">${esc(score(g))}</span>` : ''}</div>
          <div class="bl-o">${g.bye ? '' : `${gr(g.oppRank)} <b>${esc(g.opp || '?')}</b><small>${esc(g.oppFaction || '')}${g.table ? ` · ${esc(L('Tisch', 'Table'))} ${g.table}` : ''}${lk(g.oppList)}</small>`}</div></div>`; }).join('')}</section>
      ${data.rankName ? `<p class="mute small">${esc(L(`GR = Platz im ${data.rankName} (weltweit).`, `GR = position in the ${data.rankName} (worldwide).`))} <a href="https://www.bestcoastpairings.com/leaderboards/players?league=BYaaUfKum7z0" target="_blank" rel="noopener">${esc(L('Rangliste öffnen', 'Open leaderboard'))}</a></p>` : ''}<p class="mute small">${esc(L('Daten: Best Coast Pairings', 'Data: Best Coast Pairings'))} · <a href="https://www.bestcoastpairings.com/event/${esc(id)}" target="_blank" rel="noopener">${esc(L('Event auf BCP öffnen', 'Open event on BCP'))}</a></p></div>`;
  };
  el.onclick = e => { const b = e.target.closest('[data-rd]'); if (b) { round = +b.dataset.rd; draw(); } const rb = e.target.closest('[data-reload]'); if (rb) { rb.disabled = true; rb.textContent = L('lädt …', 'loading …'); load(true); } };
  await load();
  timer = setInterval(() => { if (!location.hash.startsWith('#/bcp/')) { clearInterval(timer); clearInterval(tick); return; } if (!document.hidden) load(); }, 5 * 60e3);
  tick = setInterval(() => { const a = $('[data-ago]'); if (a && data) a.textContent = ago(data.fetchedAt); }, 30e3);
}

// running BCP live trackers (public): a banner on the home and tournaments page
export async function liveTrackers(box) {
  if (!box) return; let list = []; try { list = await db.rpc('public_bcp_trackers'); } catch (_) { return; }
  if (!list.length || !box.isConnected) return;
  box.innerHTML = list.map(x => `<a class="bl-banner" href="#/bcp/${esc(x.event_id)}"><span class="bl-dot" aria-hidden="true"></span><span><b>${esc(getLang() === 'en' ? 'Live now' : 'Jetzt live')}: ${esc(x.title || x.name || 'BCP Event')}</b><small>${esc(x.friends ? (getLang() === 'en' ? 'Our friends: opponents and results per round' : 'Unsere Freunde: Gegner und Ergebnisse pro Runde') : (getLang() === 'en' ? 'Our players, opponents and results per round' : 'Unsere Spieler, Gegner und Ergebnisse pro Runde'))}</small></span><span class="bl-go" aria-hidden="true">→</span></a>`).join('');
}
