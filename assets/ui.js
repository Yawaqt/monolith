// Shared building blocks of the apps (look in style.css, "UI kit"): page head, breadcrumbs, mobile action bar.
import { esc } from './core.js?v=202612152049';

// "← Apps · List Builder · My list" plus a tag like "Test · admins only"
export function crumbs(items = [], tag = '') {
  return `<p class="eyebrow"><a href="#/apps">← Apps</a>${items.map(([l, h]) => ` · ${h ? `<a href="${esc(h)}">${esc(l)}</a>` : esc(l)}`).join('')}${tag ? ` <span class="tag">${esc(tag)}</span>` : ''}</p>`;
}
// page head of an app: breadcrumbs, title, one-line intro (two lines on phones), actions on the right
export function appHead({ title, intro = '', actions = '', items = [], tag = '' }) {
  return `<header class="ui-head">${crumbs(items, tag)}<div class="ui-head-row"><div><h1>${esc(title)}</h1>${intro ? `<p class="intro">${esc(intro)}</p>` : ''}</div>${actions ? `<div class="ui-head-a">${actions}</div>` : ''}</div></header>`;
}
// bottom action bar on phones (hidden on wide screens, where the same actions sit in the page)
export function abar(html) { document.body.classList.toggle('has-abar', !!html); return html ? `<nav class="ui-abar" aria-label="Actions">${html}</nav>` : ''; }
// horizontal swipe that follows the finger: move(dx) while dragging, end(dx, go) when let go (go = far or fast enough).
// Vertical scrolling stays native; swipes that start in a horizontal scroller, a field or the board are ignored.
export function swipe(target, { enabled = () => true, move, end, threshold = 0.22 }) {
  let sx = 0, sy = 0, st = 0, lock = null, on = false, dx = 0;
  const skip = t => t.closest && t.closest('.scroll, .mh2-presets, .subnav, input, select, textarea, [contenteditable], svg, .no-swipe');
  target.addEventListener('touchstart', e => { if (!enabled() || e.touches.length !== 1 || skip(e.target)) return; on = true; lock = null; dx = 0; sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = performance.now(); }, { passive: true });
  target.addEventListener('touchmove', e => { if (!on) return; const x = e.touches[0].clientX - sx, y = e.touches[0].clientY - sy;
    if (lock === null && Math.hypot(x, y) > 10) lock = Math.abs(x) > Math.abs(y) * 1.3 ? 'x' : 'y';
    if (lock === 'x') { dx = x; if (move) move(dx); } }, { passive: true });
  const fin = () => { if (!on) return; on = false; if (lock !== 'x') return; const v = dx / Math.max(1, performance.now() - st); end(dx, Math.abs(dx) > target.clientWidth * threshold || Math.abs(v) > 0.45); };
  target.addEventListener('touchend', fin, { passive: true }); target.addEventListener('touchcancel', () => { if (on && lock === 'x') end(0, false); on = false; }, { passive: true });
}
