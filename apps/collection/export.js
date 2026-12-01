// Paint scheme export: draws one scheme (photo + parts with their steps) on an A4 page in a canvas,
// and turns it into PNG, JPEG or a one-page PDF – made for posting, so people see the whole scheme at a glance.
(function () {
  'use strict';
  const W = 1654, H = 2339; // A4 at 200 dpi
  const THEMES = {
    dark: { bg: '#0e1012', panel: '#181b1e', ink: '#ffffff', mute: '#9aa0a5', line: '#2a2e32', accent: '#1d9e75', chip: '#24282c', chipInk: '#d7dadc', logo: '../../assets/logo-mark-light.svg' },
    light: { bg: '#f6f5f1', panel: '#ffffff', ink: '#111315', mute: '#6b7075', line: '#e2e0d9', accent: '#14805e', chip: '#ecebe6', chipInk: '#3a3f44', logo: '../../assets/logo-mark.svg' },
  };
  const FONT = 'Archivo, Inter, system-ui, sans-serif';
  const imgCache = new Map();
  function loadImg(src) {
    if (!src) return Promise.resolve(null);
    if (imgCache.has(src)) return imgCache.get(src);
    const p = new Promise(res => { const i = new Image(); if (/^https?:/.test(src)) i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
    imgCache.set(src, p); return p;
  }
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  // word wrap; returns lines
  function wrap(ctx, text, max) {
    const words = String(text || '').split(/\s+/).filter(Boolean); const out = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width <= max || !cur) cur = t; else { out.push(cur); cur = w; } }
    if (cur) out.push(cur);
    return out.map(l => { if (ctx.measureText(l).width <= max) return l; let s = l; while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1); return s + '…'; });
  }
  // layout of one part block at scale k: returns height (and draws when draw = true)
  function partBlock(ctx, part, x, y, w, k, th, techLabel, draw) {
    let cy = y; const pad = 30 * k;
    const headF = `700 ${Math.round(44 * k)}px ${FONT}`, paintF = `600 ${Math.round(32 * k)}px ${FONT}`, subF = `400 ${Math.round(24 * k)}px ${FONT}`, numF = `700 ${Math.round(22 * k)}px ${FONT}`;
    const inner = w - pad * 2;
    // measure first
    ctx.font = headF; const head = wrap(ctx, part.name, inner - 16 * k);
    const rows = part.steps.map(s => {
      ctx.font = paintF; const paint = wrap(ctx, s.paint || s.note || '–', inner - 60 * k);
      ctx.font = subF; const sub = [s.brand, techLabel(s.tech), s.paint ? s.note : ''].filter(Boolean).join('  ·  '); const subL = sub ? wrap(ctx, sub, inner - 60 * k) : [];
      return { paint, subL, h: paint.length * 40 * k + subL.length * 32 * k + 18 * k };
    });
    const hHead = head.length * 54 * k + 18 * k;
    const total = pad + hHead + rows.reduce((a, r) => a + r.h, 0) + pad - 8 * k;
    if (!draw) return total;
    ctx.fillStyle = th.panel; rr(ctx, x, y, w, total, 26 * k); ctx.fill();
    ctx.fillStyle = th.accent; rr(ctx, x + pad, y + pad + 6 * k, 8 * k, 40 * k, 4 * k); ctx.fill();
    ctx.fillStyle = th.ink; ctx.font = headF; ctx.textBaseline = 'top';
    cy = y + pad; head.forEach(l => { ctx.fillText(l, x + pad + 24 * k, cy); cy += 54 * k; }); cy += 18 * k;
    part.steps.forEach((s, i) => { const r = rows[i];
      const cx = x + pad + 20 * k, cyy = cy + 20 * k; ctx.fillStyle = th.chip; ctx.beginPath(); ctx.arc(cx, cyy, 20 * k, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = th.chipInk; ctx.font = numF; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), cx, cyy + 1); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      let ly = cy; ctx.fillStyle = th.ink; ctx.font = paintF; r.paint.forEach(l => { ctx.fillText(l, x + pad + 60 * k, ly); ly += 40 * k; });
      ctx.fillStyle = th.mute; ctx.font = subF; r.subL.forEach(l => { ctx.fillText(l, x + pad + 60 * k, ly + 2 * k); ly += 32 * k; });
      cy += r.h; });
    return total;
  }
  // columns: balance parts into 1 or 2 columns
  function layout(ctx, parts, colW, k, th, techLabel, cols) {
    const hs = parts.map(p => partBlock(ctx, p, 0, 0, colW, k, th, techLabel, false)); const gap = 28 * k;
    if (cols === 1) return { cols: [parts.map((p, i) => i)], height: hs.reduce((a, h) => a + h + gap, -gap) };
    // keep the chosen order: parts run down the left column, then the right one; split where both columns are most even
    let best = null;
    for (let cut = 1; cut < parts.length; cut++) { const a = hs.slice(0, cut).reduce((x, h) => x + h + gap, -gap), b = hs.slice(cut).reduce((x, h) => x + h + gap, -gap);
      if (!best || Math.max(a, b) < best.h) best = { cut, h: Math.max(a, b) }; }
    return { cols: [parts.map((p, i) => i).slice(0, best.cut), parts.map((p, i) => i).slice(best.cut)], height: best.h, hs };
  }
  async function render(canvas, o) {
    const th = THEMES[o.theme] || THEMES.dark; const ctx = canvas.getContext('2d');
    canvas.width = W; canvas.height = H;
    try { await document.fonts.load(`700 40px Archivo`); await document.fonts.load(`400 20px Archivo`); } catch (e) {}
    const [photo, logo] = await Promise.all([loadImg(o.photo), loadImg(th.logo)]);
    ctx.fillStyle = th.bg; ctx.fillRect(0, 0, W, H);
    const M = 96; let y = 92;
    // header
    ctx.textBaseline = 'top'; ctx.fillStyle = th.accent; ctx.font = `700 30px ${FONT}`;
    const eyebrow = (o.labels.scheme + '  ·  ' + o.faction).toUpperCase(); ctx.letterSpacing = '6px'; ctx.fillText(eyebrow, M, y); ctx.letterSpacing = '0px'; y += 54;
    ctx.fillStyle = th.ink; let tf = 96; ctx.font = `800 ${tf}px ${FONT}`; while (ctx.measureText(o.title).width > W - 2 * M && tf > 54) { tf -= 4; ctx.font = `800 ${tf}px ${FONT}`; }
    const tl = wrap(ctx, o.title, W - 2 * M).slice(0, 2); tl.forEach(l => { ctx.fillText(l, M, y); y += tf * 1.08; }); y += 30;
    // photo
    const footH = 150; let photoH = 0;
    if (photo) {
      photoH = o.parts.length ? 980 : H - y - footH - 60;
      const pw = W - 2 * M; const r = Math.max(pw / photo.width, photoH / photo.height); const sw = pw / r, sh = photoH / r;
      const sx = (photo.width - sw) / 2, sy = (photo.height - sh) * (o.focus != null ? o.focus : 0.4);
      ctx.save(); rr(ctx, M, y, pw, photoH, 34); ctx.clip(); ctx.drawImage(photo, sx, Math.max(0, Math.min(photo.height - sh, sy)), sw, sh, M, y, pw, photoH); ctx.restore();
      y += photoH + 44;
    }
    // parts: find the biggest scale that fits (two columns when there are several parts)
    const avail = H - y - footH - 30; const cols = o.parts.length > 1 ? 2 : 1; const gapX = 28;
    const colW = (W - 2 * M - (cols - 1) * gapX) / cols; let k = 1, lay;
    for (k = photo ? 1 : 1.25; k > 0.45; k -= 0.04) { lay = layout(ctx, o.parts, colW, k, th, o.techLabel, cols); if (lay.height <= avail) break; }
    lay.cols.forEach((idxs, ci) => { let cy = y; const x = M + ci * (colW + gapX); idxs.forEach(i => { cy += partBlock(ctx, o.parts[i], x, cy, colW, k, th, o.techLabel, true) + 28 * k; }); });
    // footer
    const fy = H - footH + 30; ctx.strokeStyle = th.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(M, fy - 24); ctx.lineTo(W - M, fy - 24); ctx.stroke();
    if (logo) { const lh = 64, lw = lh * (logo.width / logo.height || 0.52); ctx.drawImage(logo, M, fy, lw, lh); }
    ctx.fillStyle = th.ink; ctx.font = `800 34px ${FONT}`; ctx.letterSpacing = '9px'; ctx.textBaseline = 'middle'; ctx.fillText('MONOLITH', M + 56, fy + 33); ctx.letterSpacing = '0px';
    ctx.fillStyle = th.mute; ctx.font = `500 28px ${FONT}`; ctx.textAlign = 'right'; ctx.fillText(o.labels.site, W - M, fy + 33); ctx.textAlign = 'left';
    if (o.author) { ctx.font = `400 24px ${FONT}`; ctx.fillText(o.author, M + 380, fy + 33); }
    return canvas;
  }
  const toBlob = (canvas, type, q) => new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('export')), type, q));
  // one-page PDF (A4) with the page as a JPEG image
  async function toPdf(canvas) {
    const jpg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.92)).arrayBuffer());
    const pw = 595.28, ph = 841.89; const enc = new TextEncoder(); const parts = []; const offs = []; let len = 0;
    const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { offs[n] = len; add(`${n} 0 obj\n`); body(); add('\nendobj\n'); };
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
    obj(3, () => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
    obj(4, () => { add(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); add(jpg); add('\nendstream'); });
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(5, () => add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    const xref = len; add(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map(n => String(offs[n]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }
  window.SchemeExport = { render, toBlob, toPdf, W, H };
})();
