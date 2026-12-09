// Run in the console of https://40k-rules.warhammer-community.com/en – see README.md. TOKEN: lb_settings 'mfm_token'.
const TOKEN = 'PUT-TOKEN-HERE';
window.__mfm = { done: {}, err: {}, running: true };
(async () => {
  const idx = await fetch('/en').then(r => r.text());
  const all = [...new Set([...idx.matchAll(/href="\/en\/([a-z0-9-]+)"/g)].map(m => m[1]))].filter(s => !['core-rules', 'update-log'].includes(s));
  const one = slug => new Promise(res => {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;left:-3000px;top:0;width:1200px;height:900px'; f.src = '/en/' + slug;
    let tries = 0, last = '', stable = 0;
    const tick = async () => {
      tries++;
      try { const m = f.contentDocument && f.contentDocument.querySelector('main'); const t = m ? m.innerText : '';
        if (t.includes('UNITS') && /\d pts/.test(t)) { if (t === last) stable++; else { stable = 0; last = t; } }
        if (stable >= 2) {
          const r = await fetch('https://xzovnbxwykzjibiqoueb.supabase.co/functions/v1/mfm-ingest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: TOKEN, slug, text: t }) });
          const j = await r.json(); (r.ok ? window.__mfm.done : window.__mfm.err)[slug] = r.ok ? `${j.units}u/${j.detachments}d` : JSON.stringify(j).slice(0, 300);
          f.remove(); return res();
        }
      } catch (e) { window.__mfm.err[slug] = String(e); f.remove(); return res(); }
      if (tries > 50) { window.__mfm.err[slug] = 'timeout'; f.remove(); return res(); }
      setTimeout(tick, 500);
    };
    f.onload = () => setTimeout(tick, 600); document.body.appendChild(f);
  });
  for (let i = 0; i < all.length; i += 4) await Promise.all(all.slice(i, i + 4).map(one));
  window.__mfm.running = false; console.log(window.__mfm);
})();
