// Builds one static page per published news article (news/<id>-<slug>/index.html) plus news/index.html and sitemap.xml,
// so articles show up on Google and shared links get a proper preview (title, text, picture). Run by .github/workflows/news-pages.yml.
// Started right away by the database when an article is published or changed (news_pages_kick), otherwise every 30 minutes.
// Reads only what the public website shows (published articles, via the public key in assets/config.js).
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, existsSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url); const SITE = 'https://monolith40k.at';
const cfg = readFileSync(new URL('assets/config.js', ROOT), 'utf8');
const URL_ = cfg.match(/SUPABASE_URL:\s*'([^']+)'/)[1], KEY = cfg.match(/SUPABASE_ANON_KEY:\s*'([^']+)'/)[1];
const r = process.env.NEWS_FILE ? { ok: true, json: async () => JSON.parse(readFileSync(process.env.NEWS_FILE, 'utf8')) } : await fetch(`${URL_}/rest/v1/news?published=eq.true&select=id,title,body,cover_url,images,category,created_at,publish_at,published_at,updated_at&order=created_at.desc`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
if (!r.ok) { console.error('news', r.status, await r.text()); process.exit(1); }
const now = new Date();
const news = (await r.json()).filter(n => !n.publish_at || new Date(n.publish_at) <= now);

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeImg = u => /^https:\/\/[^\s"'<>]+$/.test(String(u || '')) ? u : '';
const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'news';
const path = n => `news/${n.id}-${slug(n.title)}/`;
const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>')
  .replace(/\[([^\]]+)\]\((https:\/\/[^\s)"<>]+)\)/g, (m, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`);
function md(src) {
  const out = []; let para = [], list = [];
  const fp = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
  const fl = () => { if (list.length) out.push(`<ul>${list.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`); list = []; };
  for (const raw of esc(src || '').replace(/\r/g, '').split('\n')) { const l = raw.trimEnd();
    const img = l.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/); if (img) { fp(); fl(); const u = safeImg(img[2].replace(/&amp;/g, '&')); if (u) out.push(`<figure><img src="${esc(u)}" alt="${img[1]}" loading="lazy"></figure>`); continue; }
    if (/^## /.test(l)) { fp(); fl(); out.push(`<h3>${inline(l.slice(3))}</h3>`); continue; }
    if (/^# /.test(l)) { fp(); fl(); out.push(`<h2>${inline(l.slice(2))}</h2>`); continue; }
    if (/^[-*] /.test(l)) { fp(); list.push(l.slice(2)); continue; }
    if (!l.trim()) { fp(); fl(); continue; } fl(); para.push(l); }
  fp(); fl(); return out.join('');
}
const plain = s => (s || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^\s*(#{1,6}|[-*])\s+/gm, '').replace(/\*\*?([^*]+)\*\*?/g, '$1').replace(/\s+/g, ' ').trim();
const excerpt = s => { const p = plain(s); return p.length > 160 ? p.slice(0, 157).replace(/\s\S*$/, '') + ' …' : p; };
const date = n => (n.publish_at && (!n.published_at || n.publish_at > n.published_at)) ? n.publish_at : (n.published_at || n.created_at);
const longDate = iso => new Date(iso).toLocaleDateString('de-AT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Vienna' });

const CSS = `*{box-sizing:border-box}body{margin:0;font:17px/1.65 Inter,system-ui,-apple-system,Segoe UI,sans-serif;color:#111315;background:#fff}a{color:#147a5a}
header,footer,main{max-width:760px;margin:0 auto;padding:0 20px}header{display:flex;justify-content:space-between;align-items:center;padding:18px 20px;border-bottom:1px solid #eceeed}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:#111315;font:700 15px/1 Arial,sans-serif;letter-spacing:.3em}.brand img{height:30px}.btn{display:inline-block;border:1px solid #d6d9d8;border-radius:999px;padding:8px 16px;text-decoration:none;color:#111315;font-weight:600;font-size:14px}
.btn.p{background:#111315;color:#fff;border-color:#111315}main{padding-top:28px;padding-bottom:40px}.kick{color:#6b7176;font-size:14px;margin:0 0 6px}h1{font:800 clamp(28px,5vw,40px)/1.12 Archivo,Inter,sans-serif;margin:0 0 18px;letter-spacing:-.01em}
.cover{width:100%;border-radius:16px;margin:0 0 22px;display:block}figure{margin:20px 0}figure img,.gal img{width:100%;border-radius:12px;display:block}.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin:24px 0}
.cta{margin:30px 0 0;display:flex;gap:10px;flex-wrap:wrap}footer{border-top:1px solid #eceeed;padding:22px 20px 40px;color:#6b7176;font-size:13px}.list a.item{display:block;padding:16px 0;border-bottom:1px solid #eceeed;text-decoration:none;color:#111315}.list .item b{display:block;font-size:19px}.list .item small{color:#6b7176}`;
const page = ({ title, desc, url, img, body, type = 'website', ld }) => `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}">
<meta property="og:type" content="${type}"><meta property="og:site_name" content="Monolith 40k"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${esc(img)}"><meta property="og:locale" content="de_AT">
<meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/assets/icon-192.png"><link rel="stylesheet" href="/assets/fonts/fonts.css">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}<style>${CSS}</style></head><body>
<header><a class="brand" href="/"><img src="/assets/logo-mark.svg" alt="" onerror="this.src='/assets/icon-192.png'">MONOLITH</a><a class="btn" href="/#/news">Alle News</a></header>
<main>${body}</main><footer>© ${now.getFullYear()} Monolith 40k · Wien · <a href="/">monolith40k.at</a> · Warhammer 40.000 ist eine Marke von Games Workshop. Fanprojekt, nicht mit Games Workshop verbunden.</footer></body></html>`;

// rebuild news/ from scratch (removed or unpublished articles disappear)
const NEWS = new URL('news/', ROOT); if (existsSync(NEWS)) rmSync(NEWS, { recursive: true, force: true }); mkdirSync(NEWS, { recursive: true });
for (const n of news) {
  const url = `${SITE}/${path(n)}`; const img = safeImg(n.cover_url) || (n.images || []).map(safeImg).find(Boolean) || `${SITE}/assets/og.png`;
  const gal = (n.images || []).map(safeImg).filter(Boolean);
  const body = `<p class="kick">${esc(n.category || 'News')} · ${esc(longDate(date(n)))}</p><h1>${esc(n.title)}</h1>
    ${safeImg(n.cover_url) ? `<img class="cover" src="${esc(n.cover_url)}" alt="">` : ''}${md(n.body)}
    ${gal.length ? `<div class="gal">${gal.map(u => `<img src="${esc(u)}" alt="" loading="lazy">`).join('')}</div>` : ''}
    <div class="cta"><a class="btn p" href="/#/news/${n.id}">Auf der Website ansehen</a><a class="btn" href="/">Zur Startseite</a></div>`;
  const ld = { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: n.title, description: excerpt(n.body), image: [img], datePublished: date(n), dateModified: n.updated_at || date(n), url,
    author: { '@type': 'Organization', name: 'Monolith 40k', url: SITE }, publisher: { '@type': 'Organization', name: 'Monolith 40k', logo: { '@type': 'ImageObject', url: `${SITE}/assets/icon-512.png` } } };
  mkdirSync(new URL(path(n), ROOT), { recursive: true });
  writeFileSync(new URL(path(n) + 'index.html', ROOT), page({ title: `${n.title} – Monolith 40k`, desc: excerpt(n.body), url, img, body, type: 'article', ld }));
}
writeFileSync(new URL('news/index.html', ROOT), page({ title: 'News – Monolith 40k', desc: 'Neuigkeiten, Turnierberichte und Ergebnisse von Monolith 40k, dem Warhammer-40k-Team aus Wien.', url: `${SITE}/news/`, img: `${SITE}/assets/og.png`,
  body: `<h1>News</h1><div class="list">${news.map(n => `<a class="item" href="/${path(n)}"><b>${esc(n.title)}</b><small>${esc(n.category || 'News')} · ${esc(longDate(date(n)))}</small></a>`).join('')}</div>` }));
// index of slugs for the website (share links) and the sitemap
writeFileSync(new URL('news/links.json', ROOT), JSON.stringify(Object.fromEntries(news.map(n => [n.id, '/' + path(n)]))));
const d = s => String(s).slice(0, 10);
writeFileSync(new URL('sitemap.xml', ROOT), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>
  <url><loc>${SITE}/news/</loc>${news[0] ? `<lastmod>${d(date(news[0]))}</lastmod>` : ''}<changefreq>weekly</changefreq><priority>0.8</priority></url>
${news.map(n => `  <url><loc>${SITE}/${path(n)}</loc><lastmod>${d(n.updated_at || date(n))}</lastmod><priority>0.7</priority></url>`).join('\n')}
  <url><loc>${SITE}/apps/collection/</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>
</urlset>
`);
console.log(`${news.length} news pages`);
