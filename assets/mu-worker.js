// Matchup: the dice simulation off the main thread, so the page stays responsive while pairings are recalculated.
import { simulateUnit } from './mh-core.js?v=202612152049';
self.onmessage = e => { const { key, profiles, pool, runs } = e.data; let r = null; try { r = simulateUnit(profiles, pool, runs); } catch (_) {} self.postMessage({ key, r }); };
