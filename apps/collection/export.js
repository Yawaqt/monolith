// Paint scheme export: draws one scheme (photo + parts with their steps) on an A4 page in a canvas,
// and turns it into PNG, JPEG or a one-page PDF – made for posting, so people see the whole scheme at a glance.
(function () {
  'use strict';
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
  // page formats: A4 for print/PDF, square and story for Instagram
  const FORMATS = { a4: { w: 1654, h: 2339, u: 1 }, square: { w: 1620, h: 1620, u: 0.92 }, story: { w: 1350, h: 2400, u: 1 } };
  // draw the photo into a rounded box; zoom ≥ 1, fx/fy = which part of the photo is visible (0 … 1)
  function drawPhoto(ctx, photo, x, y, w, h, rad, o) {
    const z = Math.max(1, Math.min(4, o.zoom || 1)); const r = Math.max(w / photo.width, h / photo.height) * z; const sw = w / r, sh = h / r;
    const fx = o.fx != null ? o.fx : 0.5, fy = o.fy != null ? o.fy : 0.4;
    const sx = (photo.width - sw) * Math.max(0, Math.min(1, fx)), sy = (photo.height - sh) * Math.max(0, Math.min(1, fy));
    ctx.save(); rr(ctx, x, y, w, h, rad); ctx.clip(); ctx.drawImage(photo, sx, sy, sw, sh, x, y, w, h); ctx.restore();
    return { x, y, w, h, iw: photo.width, ih: photo.height, sw, sh };
  }
  async function render(target, o) {
    const th = THEMES[o.theme] || THEMES.dark;
    const F = FORMATS[o.format] || FORMATS.a4; const W = F.w, H = F.h, u = F.u;
    try { await document.fonts.load(`700 40px Archivo`); await document.fonts.load(`400 20px Archivo`); } catch (e) {}
    const [photo, logo] = await Promise.all([loadImg(o.photo), loadImg(th.logo)]);
    // draw off-screen first, then copy in one go – no flicker while dragging the photo
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; const ctx = canvas.getContext('2d');
    ctx.fillStyle = th.bg; ctx.fillRect(0, 0, W, H);
    const M = 96 * u; let y = (o.format === 'story' ? 290 : 92) * u; /* story: keep clear of Instagram's top and bottom bars */ const meta = { W, H, photo: null };
    // header
    ctx.textBaseline = 'top'; ctx.fillStyle = th.accent; ctx.font = `700 ${Math.round(30 * u)}px ${FONT}`;
    const eyebrow = (o.labels.scheme + '  ·  ' + o.faction).toUpperCase(); ctx.letterSpacing = Math.round(6 * u) + 'px'; ctx.fillText(wrap(ctx, eyebrow, W - 2 * M)[0], M, y); ctx.letterSpacing = '0px'; y += 54 * u;
    ctx.fillStyle = th.ink; let tf = 96 * u; ctx.font = `800 ${Math.round(tf)}px ${FONT}`; while (ctx.measureText(o.title).width > W - 2 * M && tf > 54 * u) { tf -= 4; ctx.font = `800 ${Math.round(tf)}px ${FONT}`; }
    const tl = wrap(ctx, o.title, W - 2 * M).slice(0, 2); tl.forEach(l => { ctx.fillText(l, M, y); y += tf * 1.08; }); y += 30 * u;
    const footH = (o.format === 'story' ? 470 : 150) * u, bottom = H - footH - 30 * u, gapX = 28 * u;
    const fit = (x, top, width, height, cols, kMax) => { const colW = (width - (cols - 1) * gapX) / cols; let k, lay;
      for (k = kMax; k > 0.4; k -= 0.03) { lay = layout(ctx, o.parts, colW, k, th, o.techLabel, cols); if (lay.height <= height) break; }
      lay.cols.forEach((idxs, ci) => { let cy = top; const cx = x + ci * (colW + gapX); idxs.forEach(i => { cy += partBlock(ctx, o.parts[i], cx, cy, colW, k, th, o.techLabel, true) + 28 * k; }); }); };
    const n = o.parts.length;
    if (o.format === 'square' && photo && n) {
      // photo on the left, parts on the right
      const pw = (W - 2 * M) * 0.5, ph = bottom - y;
      meta.photo = drawPhoto(ctx, photo, M, y, pw, ph, 30 * u, o);
      fit(M + pw + 36 * u, y, W - 2 * M - pw - 36 * u, ph, 1, 0.95 * u);
    } else {
      // photo height: as tall as possible while the steps stay readable (text scale ≥ 0.8), but not taller than the format's maximum
      let ph = 0;
      if (photo) { const max = n ? (o.format === 'story' ? H * 0.38 : o.format === 'square' ? (bottom - y) * 0.5 : 980 * u) : bottom - y - 20 * u; ph = max;
        if (n) { const cols = n > 1 ? 2 : 1, colW = (W - 2 * M - (cols - 1) * gapX) / cols, need = layout(ctx, o.parts, colW, 0.8 * u, th, o.techLabel, cols).height;
          ph = Math.max(Math.min(max, 420 * u), Math.min(max, bottom - y - 44 * u - need)); }
        meta.photo = drawPhoto(ctx, photo, M, y, W - 2 * M, ph, 34 * u, o); y += ph + 44 * u; }
      if (n) fit(M, y, W - 2 * M, bottom - y, n > 1 ? 2 : 1, (photo ? 1 : 1.25) * u);
    }
    // footer
    const fy = H - footH + (o.format === 'story' ? 50 : 30) * u; ctx.strokeStyle = th.line; ctx.lineWidth = 2 * u; ctx.beginPath(); ctx.moveTo(M, fy - 24 * u); ctx.lineTo(W - M, fy - 24 * u); ctx.stroke();
    if (logo) { const lh = 64 * u, lw = lh * (logo.width / logo.height || 0.52); ctx.drawImage(logo, M, fy, lw, lh); }
    ctx.fillStyle = th.ink; ctx.font = `800 ${Math.round(34 * u)}px ${FONT}`; ctx.letterSpacing = Math.round(9 * u) + 'px'; ctx.textBaseline = 'middle'; ctx.fillText('MONOLITH', M + 56 * u, fy + 33 * u); ctx.letterSpacing = '0px';
    ctx.fillStyle = th.mute; ctx.font = `500 ${Math.round(28 * u)}px ${FONT}`; ctx.textAlign = 'right'; ctx.fillText(o.labels.site, W - M, fy + 33 * u); ctx.textAlign = 'left';
    if (target.width !== W || target.height !== H) { target.width = W; target.height = H; }
    target.getContext('2d').drawImage(canvas, 0, 0);
    return meta;
  }
  const toBlob = (canvas, type, q) => new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('export')), type, q));
  // one-page PDF (A4) with the page as a JPEG image
  async function toPdf(canvas) {
    const jpg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.92)).arrayBuffer());
    const pw = 595.28, ph = Math.round(595.28 * canvas.height / canvas.width * 100) / 100; const enc = new TextEncoder(); const parts = []; const offs = []; let len = 0;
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
  window.SchemeExport = { render, toBlob, toPdf, FORMATS };
})();
