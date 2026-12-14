// Shared building blocks of the apps (look in style.css, "UI kit"): page head, breadcrumbs, mobile action bar.
import { esc } from './core.js?v=202612141223';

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
