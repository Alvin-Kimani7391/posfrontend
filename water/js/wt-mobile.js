/* Six Star Water: phone tab bar, More menu, live tank cards and the sale shortcut. Styles: css/wt-mobile.css */
(function () {
  const phone = matchMedia('(max-width:860px)');
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const num = (n) => (Math.round((+n || 0) * 10) / 10).toLocaleString();
  const TABS = [['plant', 'Home'], ['sell', 'Sales'], ['production', 'Bottling'], ['stock', 'Stock']];
  const route = () => (location.hash || '#/plant').split('/')[1] || 'plant';
  let tanks = [], tabs, more, bar, queued = false;

  /* live tank levels: read the dashboard answer the plant floor already loads (no extra requests) */
  const A = window.Api;
  if (A) {
    const get = A.get;
    A.get = function (path, ...rest) {
      return get.call(A, path, ...rest).then((r) => {
        if (path === '/water/dashboard' && r && r.data) { tanks = r.data.tanks || []; queue(); }
        return r;
      });
    };
  }

  const icon = (id) => { const s = $(`.wt-nav a[data-id="${id}"] svg`); return s ? s.outerHTML : ''; };
  const dots = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';

  function mount() {
    if (tabs || !$('.wt-nav')) return;
    tabs = document.createElement('nav'); tabs.className = 'wtm-tabs'; tabs.setAttribute('aria-label', 'Main');
    tabs.innerHTML = TABS.filter(([id]) => $(`.wt-nav a[data-id="${id}"]`)).map(([id, l]) => `<a href="#/${id}" data-t="${id}">${icon(id)}<span>${l}</span></a>`).join('') + `<button type="button" data-t="more">${dots}<span>More</span></button>`;
    more = document.createElement('div'); more.className = 'wtm-more';
    bar = document.createElement('button'); bar.type = 'button'; bar.className = 'wtm-cartbar';
    bar.onclick = () => { const c = $('.wt-cart'); if (c) c.scrollIntoView({ behavior: 'smooth' }); };
    document.body.append(tabs, more, bar);
    $('[data-t="more"]', tabs).onclick = () => (more.classList.contains('on') ? close() : open());
    more.onclick = (e) => { if (e.target === more || e.target.closest('a')) close(); };
  }
  const close = () => { more.classList.remove('on'); paintTabs(); };

  /* More menu is built from the sidebar, so it always lists the same pages */
  function open() {
    let html = '', items = '', title = '';
    const flush = () => { if (items) html += `<h4>${esc(title)}</h4><div class="wtm-g">${items}</div>`; items = ''; };
    Array.from($('.wt-nav').children).forEach((el) => {
      if (el.classList.contains('sep')) { flush(); title = el.textContent; return; }
      if (el.hidden || el.style.display === 'none') return;
      const svg = $('svg', el), label = $('span', el);
      items += `<a href="${esc(el.getAttribute('href'))}" class="${el.dataset.id === route() ? 'on' : ''}">${svg ? svg.outerHTML : ''}<span>${esc(label ? label.textContent : el.textContent)}</span></a>`;
    });
    flush();
    html += '<h4>Account</h4><div class="wtm-g"><a href="../dashboard.html">Main POS</a><a data-out>Sign out</a></div>';
    more.innerHTML = `<div>${html}</div>`;
    $('[data-out]', more).onclick = () => { const o = $('#out'); if (o) o.click(); };
    more.classList.add('on'); paintTabs();
  }

  function paintTabs() {
    if (!tabs) return;
    const open = more.classList.contains('on'), main = TABS.some(([id]) => id === route()), qb = $('#qb');
    tabs.querySelectorAll('[data-t]').forEach((t) => t.classList.toggle('on', t.dataset.t === 'more' ? open || !main : !open && t.dataset.t === route()));
    $('[data-t="more"]', tabs).classList.toggle('dot', !!qb && !qb.hidden);
  }

  function paintTanks() {
    const pg = $('#pg'), scene = $('#scene');
    if (!pg) return;
    if (!scene || !tanks.length) { pg.classList.remove('wtm-has-tanks', 'wtm-show'); return; }
    let box = $('.wtm-tanks', pg);
    if (!box) {
      box = document.createElement('div'); box.className = 'wtm-tanks';
      const flow = document.createElement('button'); flow.type = 'button'; flow.className = 'wtm-flow'; flow.textContent = 'Show flow diagram';
      flow.onclick = () => { flow.textContent = pg.classList.toggle('wtm-show') ? 'Hide flow diagram' : 'Show flow diagram'; };
      scene.before(box, flow);
      pg.classList.remove('wtm-show');
    }
    const html = tanks.map((t) => {
      const cap = +t.capacityLitres || 0, cur = +t.currentLitres || 0, pct = cap ? Math.max(0, Math.min(100, Math.round(cur / cap * 100))) : 0;
      const raw = t.kind === 'RAW', low = pct <= 20;
      return `<button type="button" class="wtm-tank${raw ? ' raw' : ''}${low ? ' low' : ''}" data-id="${esc(t.id)}"><span class="wtm-v"><i style="height:${pct}%"></i></span><span><b>${esc(t.name)}</b><small>${raw ? 'Untreated' : 'Clean'} water${low ? ', running low' : ''}</small><strong>${num(cur)} L</strong><small>of ${num(cap)} L${+t.heldLitres > 0 ? `, ${num(t.heldLitres)} L on hold` : ''}</small></span><em>${pct}%</em></button>`;
    }).join('');
    if (box._html !== html) {
      box._html = html; box.innerHTML = html;
      box.querySelectorAll('.wtm-tank').forEach((b) => b.onclick = () => {
        const g = $(`.tk[data-id="${CSS.escape(b.dataset.id)}"]`, $('#scene'));
        if (g) g.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        setTimeout(() => { const p = $('#panel'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 150);
      });
    }
    pg.classList.add('wtm-has-tanks');
  }

  function paintCart() {
    const cart = $('#pg .wt-cart'), pay = cart && $('#pay', cart);
    let show = false;
    if (pay && !pay.disabled && route() === 'sell' && !$('.wt-sheet')) {
      const row = Array.from(cart.querySelectorAll('.row')).find((r) => /^\s*total/i.test(r.textContent));
      const total = row && $('b', row);
      if (total && /[1-9]/.test(total.textContent) && cart.getBoundingClientRect().top > innerHeight - 140) {
        const text = `<span>View sale</span><span>${esc(total.textContent)}</span>`;
        if (bar._html !== text) { bar._html = text; bar.innerHTML = text; }
        show = true;
      }
    }
    bar.classList.toggle('on', show);
  }

  function paint() { queued = false; mount(); if (!tabs || !phone.matches) return; paintTabs(); paintTanks(); paintCart(); }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(paint); } }
  function start() {
    new MutationObserver((list) => { if (list.some((m) => !(tabs && (tabs.contains(m.target) || m.target === bar)))) queue(); }).observe(document.body, { childList: true, subtree: true });
    addEventListener('hashchange', () => { if (more) close(); scrollTo(0, 0); queue(); });
    addEventListener('scroll', queue, { passive: true });
    phone.addEventListener('change', queue);
    queue();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
