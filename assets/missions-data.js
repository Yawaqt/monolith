// Chapter Approved 2026-27 mission deck (11th edition), as listed on Wahapedia: Force Dispositions, which Primary
// Mission each pairing gets, how the Primary Missions score, and the Secondary Mission cards.
// Scoring options: [label DE, label EN, VP, when, per?]
//   when: 'any' every round · 'r1' · 'r1-2' · 'r2+' · 'r2-3' · 'r2-4' · 'r4+' · 'r5' · 'end' (end of battle, not part of the per-round cap)
//   per: true = VP per item (tap once per objective/unit)
export const DISPOSITIONS = [
  ['hold', 'Take and Hold'], ['purge', 'Purge the Foe'], ['disrupt', 'Disruption'], ['recon', 'Reconnaissance'], ['assets', 'Priority Assets'],
];
// MATRIX[mine][opponent] = Primary Mission
export const MATRIX = {
  hold: { hold: 'Battlefield Dominance', purge: 'Immovable Object', disrupt: 'Determined Acquisition', recon: 'Purge and Secure', assets: 'Inescapable Dominion' },
  purge: { hold: 'Unstoppable Force', purge: 'Meatgrinder', disrupt: 'Punishment', recon: 'Consecrate', assets: "Destroyer's Wrath" },
  disrupt: { hold: 'Death Trap', purge: 'Delaying Action', disrupt: 'Outmanoeuvre', recon: 'Smoke and Mirrors', assets: 'Locate and Deny' },
  recon: { hold: 'Reconnaissance Sweep', purge: 'Triangulation', disrupt: 'Surveil the Foe', recon: 'Gather Intel', assets: 'Search and Scour' },
  assets: { hold: 'Secure Asset', purge: 'Vital Link', disrupt: 'Extract Relic', recon: 'Vanguard Operation', assets: 'Sabotage' },
};
const O = 'Objective', NH = 'Nicht-Heim-Objective', NHE = 'non-home objective';
export const PRIMARY = {
  'Battlefield Dominance': [['Mehr Objectives als Gegner (Zugende)', 'More objectives than opponent (end of turn)', 2, 'r1-2'], ['Je kontrolliertes Objective', 'Per objective controlled', 3, 'r2+', true], ['Heim gehalten: +2 je Nicht-Heim-Objective', 'Home held: +2 per non-home objective', 2, 'r2+', true]],
  'Immovable Object': [['Zentrales Objective kontrolliert (Zugende)', 'Central objective controlled (end of turn)', 3, 'any'], ['Je ' + NH, 'Per ' + NHE, 5, 'r2-4', true], ['Je ' + NH + ' (Runde 5, Zugende)', 'Per ' + NHE + ' (round 5, end of turn)', 5, 'r5', true]],
  'Determined Acquisition': [['Je ' + NH + ' diesen Zug erobert', 'Per ' + NHE + ' gained this turn', 2, 'any', true], ['Je kontrolliertes Objective', 'Per objective controlled', 3, 'r2+', true], ['+3 je davon in gegnerischem Gebiet', '+3 per one in enemy territory', 3, 'r2+', true]],
  'Purge and Secure': [['Feind auf/bei Objective vernichtet (1×)', 'Enemy destroyed on/near objective (once)', 3, 'any'], ['Je ' + NH, 'Per ' + NHE, 4, 'r2+', true], [NH + ' diesen Zug erobert', NHE + ' gained this turn', 3, 'r2+']],
  'Inescapable Dominion': [['3+ Objectives kontrolliert (Zugende)', '3+ objectives controlled (end of turn)', 4, 'any'], ['2+ Objectives kontrolliert', '2+ objectives controlled', 5, 'r2+'], ['Mehr Objectives als Gegner', 'More objectives than opponent', 4, 'r2+'], ['Gegnerisches Heim-Objective (Spielende)', "Opponent's home objective (end of battle)", 5, 'end']],
  'Unstoppable Force': [['Feindliche Einheit vernichtet', 'Enemy unit destroyed', 3, 'any'], ['Je ' + NH, 'Per ' + NHE, 4, 'r2+', true], [NH + ' diesen Zug erobert', NHE + ' gained this turn', 3, 'r2+'], ['Zentrales Objective (Spielende)', 'Central objective (end of battle)', 5, 'end']],
  Meatgrinder: [['Feindliche Einheit vernichtet', 'Enemy unit destroyed', 3, 'any'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['Mehr Feinde vernichtet als eigene im Vorzug', 'More enemies destroyed than own lost last turn', 5, 'r2+'], ['Gegnerisches Heim-Objective (Spielende)', "Opponent's home objective (end of battle)", 5, 'end']],
  Punishment: [['Verurteilte Einheit hat das Feld verlassen', 'Condemned unit left the battlefield', 5, 'any'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['Mehr Objectives als Gegner', 'More objectives than opponent', 5, 'r2+'], ['Gegnerisches Heim-Objective (Spielende)', "Opponent's home objective (end of battle)", 8, 'end']],
  Consecrate: [['1–2 Objectives geweiht', '1–2 objectives consecrated', 3, 'any'], ['3+ Objectives geweiht', '3+ objectives consecrated', 6, 'any'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['Mehr Objectives als Gegner', 'More objectives than opponent', 4, 'r2+'], ['Gegnerisches Heim-Objective geweiht (Spielende)', "Opponent's home objective consecrated (end of battle)", 5, 'end']],
  "Destroyer's Wrath": [['Feindliche Einheit vernichtet', 'Enemy unit destroyed', 3, 'any'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['Mehr Objectives als Gegner', 'More objectives than opponent', 6, 'r2+'], ['Mehr Feinde vernichtet als eigene im Vorzug', 'More enemies destroyed than own lost last turn', 4, 'r2+']],
  'Death Trap': [['Je Geländebereich diesen Zug vermint', 'Per terrain area trapped this turn', 2, 'any', true], ['+3 je davon auf einem Objective', '+3 per one that is an objective', 3, 'any', true], ['Feind in vermintem Gelände vernichtet', 'Enemy destroyed in a trapped area', 3, 'any'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+']],
  'Delaying Action': [['Je feindliche Einheit vernichtet', 'Per enemy unit destroyed', 2, 'any', true], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['Zentrales + Expansion-Objective (Zugende)', 'Central + expansion objective (end of turn)', 3, 'r2+']],
  Outmanoeuvre: [['Gegnerisches Heim-Objective (Zugende)', "Opponent's home objective (end of turn)", 10, 'any'], ['Je ' + NH + ' (Runde 1)', 'Per ' + NHE + ' (round 1)', 4, 'r1', true], ['Je ' + NH + ' (Runde 2–3)', 'Per ' + NHE + ' (rounds 2–3)', 5, 'r2-3', true], ['Je ' + NH + ' (ab Runde 4)', 'Per ' + NHE + ' (round 4+)', 6, 'r4+', true]],
  'Smoke and Mirrors': [['Je Objective mit Täuschung', 'Per decoyed objective', 2, 'any', true], ['+2 je davon in gegnerischem Gebiet', '+2 per one in enemy territory', 2, 'any', true], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['4+ Objectives mit Täuschung (Spielende)', '4+ decoyed objectives (end of battle)', 10, 'end']],
  'Locate and Deny': [['Feind auf/bei Objective vernichtet', 'Enemy destroyed on/near objective', 4, 'any'], ['Nur 1 Marker übrig, von uns gehalten', 'Only 1 marker left, held by us', 4, 'any'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['Letzter Marker gehalten (Spielende)', 'Last marker held (end of battle)', 5, 'end']],
  'Reconnaissance Sweep': [['3 Tischviertel', '3 table quarters', 3, 'any'], ['4 Tischviertel', '4 table quarters', 6, 'any'], ['Je feindliche Einheit vernichtet', 'Per enemy unit destroyed', 1, 'any', true], ['1+ ' + NH, '1+ ' + NHE, 3, 'r2+']],
  Triangulation: [['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['1 Objective trianguliert', '1 objective triangulated', 3, 'r2+'], ['2 Objectives trianguliert', '2 objectives triangulated', 6, 'r2+'], ['3+ Objectives trianguliert', '3+ objectives triangulated', 10, 'r2+'], ['4+ Objectives kontrolliert (Spielende)', '4+ objectives controlled (end of battle)', 10, 'end']],
  'Surveil the Foe': [['Feind überwacht', 'Enemy unit surveilled', 4, 'any'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['Mehr Objectives als Gegner', 'More objectives than opponent', 4, 'r2+'], ['Keine gegnerischen Marker mehr', 'No enemy markers left', 5, 'any']],
  'Gather Intel': [['Zentrales Objective (Runde 1)', 'Central objective (round 1)', 6, 'r1'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['Je Einheit mit Extract Intelligence', 'Per unit that extracted intelligence', 7, 'r2+', true], ['3+ eigene Marker (Spielende)', '3+ own markers (end of battle)', 5, 'end'], ['Marker beim gegnerischen Heim (Spielende)', "Marker at opponent's home (end of battle)", 5, 'end']],
  'Search and Scour': [['Zentrales Objective (Zugende)', 'Central objective (end of turn)', 3, 'any'], ['Feind in Gelände vernichtet', 'Enemy destroyed in terrain', 2, 'any'], ['Je ' + NH, 'Per ' + NHE, 4, 'r2+', true], ['Kein Feind in unserem Gebiet (Spielende)', 'No enemy in our territory (end of battle)', 5, 'end']],
  'Secure Asset': [['Asset gesichert', 'Asset secured', 4, 'any'], ['Feind beim zentralen Objective vernichtet', 'Enemy destroyed at central objective', 2, 'any'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['3+ Objectives kontrolliert', '3+ objectives controlled', 4, 'r2+']],
  'Vital Link': [['Zentrales Objective kontrolliert', 'Central objective controlled', 2, 'any'], ['+1 je eigener Marker dort', '+1 per own marker there', 1, 'any', true], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['+4 wenn davon zentral', '+4 if one is central', 4, 'r2+'], ['Gegnerisches Heim-Objective (Spielende)', "Opponent's home objective (end of battle)", 10, 'end']],
  'Extract Relic': [['Sensor Sweep durchgeführt', 'Sensor sweep performed', 4, 'any'], ['Feind auf/bei Objective vernichtet', 'Enemy destroyed on/near objective', 3, 'any'], ['Letzter gegnerischer Marker von uns gehalten', 'Last enemy marker held by us', 4, 'any'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['Letzter Marker gehalten (Spielende)', 'Last marker held (end of battle)', 5, 'end']],
  'Vanguard Operation': [['Vanguard Operation durchgeführt', 'Vanguard operation performed', 4, 'any'], ['Feindliche Einheit vernichtet', 'Enemy unit destroyed', 2, 'any'], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+'], ['Gegnerisches Heim-Objective (Spielende)', "Opponent's home objective (end of battle)", 10, 'end']],
  Sabotage: [['Je Einheit mit Sabotage', 'Per unit that committed sabotage', 3, 'any', true], ['+2 je davon in gegnerischem Gebiet', '+2 per one in enemy territory', 2, 'any', true], ['1+ ' + NH, '1+ ' + NHE, 4, 'r2+']],
};
export const P_ROUND = 15, P_MAX = 45, S_ROUND = 15, S_MAX = 45, FIXED_MAX = 20;
export const allowed = (when, round) => when === 'any' ? round <= 5 : when === 'r1' ? round === 1 : when === 'r1-2' ? round <= 2 : when === 'r2+' ? round >= 2 && round <= 5
  : when === 'r2-3' ? round === 2 || round === 3 : when === 'r2-4' ? round >= 2 && round <= 4 : when === 'r4+' ? round >= 4 && round <= 5 : when === 'r5' ? round === 5 : false;

// Secondary Mission cards. opts: [label DE, label EN, tactical VP, fixed VP (or null), per?]; max = VP cap per scoring
// redraw (free, per the WHEN DRAWN text): 'r1-must' (Defend Stronghold), 'r1-may' and 'plunder'/'cleanse' (the other card is active)
// put the card back into the deck (shuffle back); 'target' (no fitting enemy) discards it.
export const SECONDARIES = [
  { id: 'noprisoners', name: 'No Prisoners', max: 5, opts: [['Je feindliche Einheit vernichtet', 'Per enemy unit destroyed', 2, null, true]] },
  { id: 'overwhelming', name: 'Overwhelming Force', max: 5, opts: [['Je Feind vernichtet, der auf einem Objective begann', 'Per enemy destroyed that started on an objective', 3, null, true]] },
  { id: 'plunder', name: 'Plunder', max: 5, redraw: 'cleanse', opts: [['Geländebereich geplündert', 'Terrain area plundered', 5, null]] },
  { id: 'display', name: 'Display of Might', max: 5, opts: [['Mehr Einheiten im Niemandsland (eigener Zug)', 'More units in No Man\'s Land (your turn)', 2, null], ['Mehr Einheiten im Niemandsland (Zug des Gegners)', 'More units in No Man\'s Land (opponent\'s turn)', 5, null]] },
  { id: 'outflank', name: 'Outflank', max: 5, opts: [['Einheit an einer Kante außerhalb des eigenen Gebiets', 'Unit at an edge outside your territory', 3, null], ['Zwei Einheiten an gegenüberliegenden Kanten', 'Two units at opposite edges', 5, null]] },
  { id: 'beacon', name: 'Beacon', max: 5, note: ['Beim Ziehen eine Beacon-Einheit wählen.', 'When drawn, choose a beacon unit.'], opts: [['Beacon außerhalb der eigenen Aufstellungszone', 'Beacon outside your deployment zone', 3, null], ['Beacon außerhalb des eigenen Gebiets', 'Beacon outside your territory', 5, null]] },
  { id: 'cleanse', name: 'Cleanse', max: 5, redraw: 'plunder', opts: [['1 Objective gereinigt', '1 objective cleansed', 2, null], ['2+ Objectives gereinigt', '2+ objectives cleansed', 5, null]] },
  { id: 'grievous', name: 'A Grievous Blow', max: 5, fixed: true, redraw: 'target', opts: [['Je Einheit mit Startstärke 13+ vernichtet', 'Per unit with starting strength 13+ destroyed', 5, 4, true]] },
  { id: 'defend', name: 'Defend Stronghold', max: 5, redraw: 'r1-must', opts: [['Heim-Objective kontrolliert', 'Home objective controlled', 3, null], ['… und kein Feind in der Aufstellungszone', '… and no enemy in your deployment zone', 5, null]] },
  { id: 'engage', name: 'Engage on All Fronts', max: 5, fixed: true, opts: [['3 Tischviertel', '3 table quarters', 3, 2], ['4 Tischviertel', '4 table quarters', 5, 4]] },
  { id: 'securenml', name: "Secure No Man's Land", max: 5, opts: [['2+ Nicht-Heim-Objectives im Niemandsland', '2+ non-home objectives in No Man\'s Land', 5, null]] },
  { id: 'forward', name: 'Forward Position', max: 5, redraw: 'r1-may', opts: [['Gegnerisches Heim und/oder jedes Expansion-Objective', 'Opponent\'s home and/or each expansion objective', 5, null]] },
  { id: 'centre', name: 'Centre Ground', max: 5, opts: [['In 3" vom Zentrum, kein Feind in 3"', 'Within 3" of centre, no enemy within 3"', 3, null], ['In 3" vom Zentrum, kein Feind in 6"', 'Within 3" of centre, no enemy within 6"', 5, null]] },
  { id: 'assassination', name: 'Assassination', max: 5, fixed: true, opts: [['CHARACTER vernichtet (bzw. alle schon tot)', 'CHARACTER destroyed (or all already dead)', 5, null], ['Je CHARACTER vernichtet', 'Per CHARACTER destroyed', null, 3, true], ['+1 je davon mit W 4+', '+1 per one with W 4+', null, 1, true]] },
  { id: 'tempting', name: 'A Tempting Target', max: 5, note: ['Beim Ziehen wählt der Gegner ein Nicht-Heim-Objective im Niemandsland.', 'When drawn, your opponent picks a non-home objective in No Man\'s Land.'], opts: [['Tempting Target kontrolliert', 'Tempting target controlled', 5, null]] },
  { id: 'behind', name: 'Behind Enemy Lines', max: 5, redraw: 'r1-may', opts: [['Je Einheit ganz in der gegnerischen Aufstellungszone', 'Per unit wholly in the enemy deployment zone', 3, null, true]] },
  { id: 'bringdown', name: 'Bring It Down', max: 5, fixed: true, redraw: 'target', opts: [['Je Modell mit W 10+ vernichtet', 'Per model with W 10+ destroyed', 5, 4, true]] },
  { id: 'burden', name: 'Burden of Trust', max: 5, note: ['Beim Ziehen bzw. zu Zugbeginn je eine Einheit pro Objective als Wache bestimmen.', 'When drawn or at the start of your turn, assign a guard unit to each objective.'], opts: [['Je bewachtes Objective', 'Per guarded objective', 2, null, true]] },
];
export const secById = id => SECONDARIES.find(s => s.id === id);

// Terrain layouts (GDM 2026, layouts by Battlemaster): three per Force Disposition matchup, as images with and without measurements.
// key = both dispositions sorted; value = [image name, number of the portrait layout]
const LAYOUT_GROUPS = {
  'hold|hold': ['take-and-hold-mirror', 2], 'hold|purge': ['take-and-hold-vs-purge-the-foe', 1], 'hold|recon': ['take-and-hold-vs-reconnaissance', 2],
  'assets|hold': ['take-and-hold-vs-priority-assets', 3], 'disrupt|hold': ['take-and-hold-vs-disruption', 1], 'purge|purge': ['purge-the-foe-mirror', 3],
  'purge|recon': ['purge-the-foe-vs-reconnaissance', 2], 'assets|purge': ['purge-the-foe-vs-priority-assets', 1], 'disrupt|purge': ['disruption-vs-purge-the-foe', 3],
  'recon|recon': ['reconnaissance-mirror', 1], 'assets|recon': ['priority-assets-vs-reconnaissance', 3], 'disrupt|recon': ['disruption-vs-reconnaissance', 2],
  'assets|assets': ['priority-assets-mirror', 1], 'assets|disrupt': ['disruption-vs-priority-assets', 1], 'disrupt|disrupt': ['disruption-mirror', 3],
};
export const LAYOUT_SRC = 'https://gdmissions.app/11th/layouts';
// `synced` = the layouts stored by the weekly sync (current image addresses from GDM); the table above is the fallback
export function layouts(d1, d2, synced) {
  if (!d1 || !d2) return [];
  const live = synced && synced.pairs && synced.pairs[[d1, d2].sort().join('|')];
  // addresses from before the Event Companion 1.4 change (no-/with-measurements) are gone on GDM: use the table below instead
  if (live && live.length && !live.some(l => /\/(no|with)-measurements\//.test(l.img || ''))) return live.map(l => ({ n: l.n, portrait: !!l.portrait, img: l.img, meas: l.meas, labels: l.labels, ov: !!l.ov }));
  const g = LAYOUT_GROUPS[[d1, d2].sort().join('|')]; if (!g) return [];
  // Event Companion 1.4 (Dec 2026): layout 3 is the portrait one everywhere; base picture + transparent overlays
  const base = 'https://gdmissions.app/assets/11th/layouts/';
  return [1, 2, 3].map(n => { const f = `${g[0]}-${n}${n === 3 ? '-portrait' : ''}.png`; return { n, portrait: n === 3, img: base + 'base/' + f, meas: base + 'measurements/' + f, labels: base + 'ruin-letters/' + f, ov: true }; });
}
