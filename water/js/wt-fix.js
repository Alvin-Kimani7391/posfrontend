/* Six Star Water: list fix. LOAD RIGHT AFTER ../js/core/api.js and BEFORE wt-app.js.
   The backend returns every list as { items, total, page, limit, pages }.
   Several water pages read data.products / data.materials and fall back to [] when that key is missing,
   so a product or material you just saved was in the database but the screen showed an empty list ("it disappears").
   This shim adds the key the page expects (products, materials, sales, expenses, customers ...) pointing at the same items array. */
(function () {
  const A = window.Api; if (!A || A._wtListFix) return; A._wtListFix = true;
  const KEY = { products: 'products', materials: 'materials', sales: 'sales', expenses: 'expenses', customers: 'customers', 'material-purchases': 'purchases', 'material-categories': 'categories', tanks: 'tanks', 'refill-sizes': 'sizes', suppliers: 'suppliers' };
  const get = A.get;
  A.get = function (path, query, opts) {
    return get.call(A, path, query, opts).then((r) => {
      try {
        const d = r && r.data, m = /^\/(?:water\/)?([a-z-]+)\/?$/.exec(String(path).split('?')[0]);
        if (d && !Array.isArray(d) && Array.isArray(d.items) && m && KEY[m[1]] && d[KEY[m[1]]] === undefined) d[KEY[m[1]]] = d.items;
      } catch (e) { /* never break a request */ }
      return r;
    });
  };
})();

/* Big red banner when the clean (purified) tank is at or below 50 L */
(function () {
  const LIMIT = 50; let bar = null, snooze = 0;
  const fmtL = (n) => (Math.round(n * 10) / 10).toLocaleString();
  async function check() {
    try {
      if (!window.Storage || !window.Storage.isAuthenticated() || Date.now() < snooze) return;
      const br = window.Storage.getActiveBranchId && window.Storage.getActiveBranchId();
      const r = await window.Api.get('/water/tanks', br ? { branchId: br } : {}), d = r.data, ts = Array.isArray(d) ? d : (d.tanks || d.items || []);
      const pur = ts.filter((t) => t.kind === 'PURIFIED' && (!t.status || t.status === 'active'));
      if (!pur.length) { hide(); return; }
      const left = pur.reduce((a, t) => a + (t.availableLitres != null ? +t.availableLitres : +t.currentLitres || 0), 0);
      if (left <= LIMIT) show(left); else hide();
    } catch (e) { /* ignore */ }
  }
  function show(left) {
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'wt-lowbar';
      bar.innerHTML = '<div class="lb-t"><b>PURIFY WATER NOW</b><span id="lb-s"></span></div><a class="lb-go" href="#/plant">Go to plant floor</a><button type="button" class="lb-x" aria-label="Close this alert">&times;</button>';
      document.body.appendChild(bar); bar.querySelector('.lb-x').onclick = () => { snooze = Date.now() + 10 * 60000; hide(); };
    }
    bar.querySelector('#lb-s').textContent = left <= 0 ? 'The clean tank is EMPTY. Purify water before selling or bottling.' : 'Only ' + fmtL(left) + ' L left in the clean tank (50 L or less). Purify water now.';
    bar.style.display = 'flex'; document.body.classList.add('wt-low');
    document.body.style.setProperty('--lowh', bar.offsetHeight + 'px'); /* page moves down by the real alert height */
  }
  function hide() { if (bar) bar.style.display = 'none'; document.body.classList.remove('wt-low'); }
  window.addEventListener('load', () => { setTimeout(check, 2500); setInterval(check, 20000); });
  window.addEventListener('hashchange', () => setTimeout(check, 800));
})();
