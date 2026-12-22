/* Water workspace chrome: collapsible sidebar (all pages) and Full view / Full screen on Sales - same behaviour as the main POS. */
(function () {
  const RAIL = 'water.sidebar.rail', FOCUS = 'water.sales.focus';
  const read = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch (e) { /* storage blocked */ } };
  let rail = read(RAIL, false), focus = read(FOCUS, true), watched = null, ro = null;
  const svg = (p) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const I = {
    chevron: svg('<polyline points="15 18 9 12 15 6"/>'),
    focusOn: svg('<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>'),
    focusOff: svg('<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>'),
    fsOn: svg('<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>'),
    fsOff: svg('<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>'),
  };
  const onSales = () => (location.hash || '').split('/')[1] === 'sell';
  const label = (b, t) => { b.title = t; b.setAttribute('aria-label', t); };

  function paint() {
    const sales = onSales(), full = sales && focus;
    document.body.classList.toggle('wt-railed', rail);
    document.body.classList.toggle('wt-sales', sales);
    document.body.classList.toggle('wt-full', full);
    const r = document.getElementById('wt-railbtn');
    if (r) { label(r, rail ? 'Expand sidebar' : 'Collapse sidebar'); r.setAttribute('aria-expanded', String(!rail)); r.querySelector('span').textContent = rail ? 'Expand' : 'Collapse'; }
    const f = document.getElementById('wt-focusbtn');
    if (f) { f.hidden = !sales; f.classList.toggle('on', full); f.innerHTML = focus ? I.focusOff : I.focusOn; label(f, focus ? 'Show sidebar' : 'Full view - give the sale the whole screen'); }
    const s = document.getElementById('wt-fsbtn');
    if (s) { const on = !!document.fullscreenElement; s.hidden = !document.fullscreenEnabled || (!sales && !on); s.classList.toggle('on', on); s.innerHTML = on ? I.fsOff : I.fsOn; label(s, on ? 'Leave browser full screen' : 'Browser full screen'); }
  }

  /* Sales layout follows the width it REALLY has (sidebar open, collapsed or full view), not the window width. */
  function watch(pg) {
    if (watched === pg || typeof ResizeObserver === 'undefined') return;
    if (ro) ro.disconnect();
    watched = pg;
    ro = new ResizeObserver(() => requestAnimationFrame(() => { const w = pg.clientWidth; pg.classList.toggle('wt-w-sm', w < 760); pg.classList.toggle('wt-w-xl', w >= 1280); }));
    ro.observe(pg);
  }

  function button(id, cls, click) {
    const b = document.createElement('button');
    b.type = 'button'; b.id = id; b.className = cls;
    /* drop focus after a click so a barcode scanner's Enter cannot press the button again */
    b.onclick = () => { click(); b.blur(); };
    return b;
  }

  function mount() {
    const side = document.querySelector('.wt-rail'), top = document.querySelector('.wt-top'), pg = document.getElementById('pg');
    if (!side || !top) return;
    let added = false;
    if (!document.getElementById('wt-railbtn')) {
      const b = button('wt-railbtn', 'wt-railbtn', () => { rail = !rail; save(RAIL, rail); paint(); });
      b.innerHTML = I.chevron + '<span></span>';
      side.insertBefore(b, side.querySelector('.wt-foot'));
      side.querySelectorAll('.wt-nav a').forEach((a) => { a.title = a.querySelector('span').textContent; });
      added = true;
    }
    if (!document.getElementById('wt-focusbtn')) {
      const before = document.getElementById('upd');
      top.insertBefore(button('wt-focusbtn', 'wt-viewbtn', () => { focus = !focus; save(FOCUS, focus); paint(); }), before);
      top.insertBefore(button('wt-fsbtn', 'wt-viewbtn', () => {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(() => window.UI.toast.error('Full screen is not available in this browser'));
      }), before);
      added = true;
    }
    if (pg) watch(pg);
    if (added) paint();
  }

  window.addEventListener('hashchange', paint);
  document.addEventListener('fullscreenchange', paint);
  const start = () => { new MutationObserver(mount).observe(document.getElementById('app'), { childList: true, subtree: true }); mount(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
