/** Batches & expiry: stock by batch, expiry watch, stock with no expiry recorded, quarantine / release / write-off, recall by batch number. */
(function () {
  const K = window.ModuleKit;
  let contentEl, view = 'batches', list = null, days = 30;
  let thr = { criticalDays: 30, warningDays: 90 };

  document.addEventListener('DOMContentLoaded', () => {
    contentEl = window.AppShell.mount({ title: 'Batches & expiry' });
    if (!contentEl) return;
    contentEl.innerHTML = `
      <div class="page-header"><div><h1>Batches &amp; expiry</h1><p>Stock by batch, what is about to expire, and recalls.</p></div>
        <div class="flex gap-2" style="flex-wrap:wrap"><button class="btn btn-secondary" id="check-btn" data-requires-permission="batches.manage">Check now</button><button class="btn btn-secondary" id="alerts-btn" data-requires-permission="batches.manage">Alert settings</button><button class="btn btn-secondary" id="recall-btn" data-requires-permission="batches.manage">Recall a batch</button></div></div>
      <div id="exp-banner"></div>
      <div class="tabs" style="margin-bottom:var(--space-4);overflow-x:auto;white-space:nowrap"><button class="tab-btn active" data-v="batches">All batches</button><button class="tab-btn" data-v="expiry">Expiry watch</button><button class="tab-btn" data-v="unbatched">No expiry recorded <span class="badge badge-warning" id="unb-count" style="display:none"></span></button></div>
      <div id="mk-root"></div>`;
    contentEl.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => setView(b.dataset.v)));
    document.getElementById('recall-btn').addEventListener('click', recall);
    document.getElementById('alerts-btn').addEventListener('click', alertSettings);
    document.getElementById('check-btn').addEventListener('click', checkNow);
    window.Api.get('/batches/alert-settings').then(({ data }) => { thr = { criticalDays: data.criticalDays, warningDays: data.warningDays }; show(); }).catch(() => {});
    window.AppShell.onBranchChange?.(() => { show(); loadBanner(); });
    window.Permissions.applyPermissionGates(contentEl, window.AppShell.getUser());
    show();
    loadBanner();
  });

  function setView(v) {
    view = v;
    if (v !== 'expiry' && stopScan) { stopScan(); stopScan = null; }
    contentEl.querySelectorAll('.tab-btn').forEach((x) => x.classList.toggle('active', x.dataset.v === v));
    show();
  }

  const wh = () => !!(window.AppShell.hasFeature && window.AppShell.hasFeature('multiWarehouse'));
  const loc = (b) => (b.location === 'WAREHOUSE' ? '<span class="badge badge-info">Warehouse</span>' : '<span class="badge badge-neutral">Retail</span>');
  const name = (b) => K.esc(b.productId?.name || '-');
  // Expiry dates are calendar days stored at UTC midnight: show them in UTC so the day never shifts with the viewer's time zone.
  const expDate = (v) => (v ? new Date(v).toLocaleDateString(undefined, { timeZone: 'UTC' }) : '-');
  const todayUtc = () => { const n = new Date(); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()); };
  const daysLeft = (v) => Math.round((new Date(v).getTime() - todayUtc()) / 86400000);
  function dueBadge(v) {
    if (!v) return '';
    const d = daysLeft(v);
    if (d < 0) return `<span class="badge badge-danger">Expired ${-d} day${d === -1 ? '' : 's'} ago</span>`;
    if (d === 0) return '<span class="badge badge-danger">Expires today</span>';
    return `<span class="badge ${d <= thr.criticalDays ? 'badge-danger' : d <= thr.warningDays ? 'badge-warning' : 'badge-neutral'}">${d} day${d === 1 ? '' : 's'} left</span>`;
  }
  const actions = (b) => (K.can('batches.manage') ? [
    b.status === 'active' ? K.btn('quarantine', 'Quarantine') : '',
    b.status === 'quarantined' ? K.btn('release', 'Release') : '',
    ['active', 'quarantined', 'expired'].includes(b.status) && b.quantity > 0 ? K.btn('dispose', 'Write off') : '',
  ].join(' ') : '');

  /** Top strip: what needs attention right now, whichever tab is open. */
  async function loadBanner() {
    const el = document.getElementById('exp-banner');
    const badge = document.getElementById('unb-count');
    if (!el) return;
    const branchId = K.branchId();
    if (!branchId) { el.innerHTML = ''; return; }
    const [exp, unb] = await Promise.all([
      window.Api.get('/batches/expiring', { branchId, days: 30 }).then((r) => r.data).catch(() => null),
      window.Api.get('/batches/unbatched', { branchId }).then((r) => r.data).catch(() => null),
    ]);
    const parts = [];
    if (exp?.expired?.length) parts.push(`<strong>${exp.expired.length}</strong> batch${exp.expired.length === 1 ? '' : 'es'} already expired and still in stock`);
    if (exp?.expiring?.length) parts.push(`<strong>${exp.expiring.length}</strong> expiring within 30 days`);
    if (unb?.items?.length) parts.push(`<strong>${unb.items.length}</strong> product${unb.items.length === 1 ? '' : 's'} with stock that has no expiry date recorded`);
    if (badge) { badge.textContent = unb?.items?.length || ''; badge.style.display = unb?.items?.length ? '' : 'none'; }
    el.innerHTML = parts.length
      ? `<div class="card" style="margin-bottom:var(--space-4);border-left:4px solid var(--color-warning, #d97706)"><div class="card-body text-sm" style="display:flex;gap:var(--space-3);flex-wrap:wrap;align-items:center;justify-content:space-between"><span>${parts.join(' &middot; ')}</span><span style="display:flex;gap:var(--space-2);flex-wrap:wrap"><button class="btn btn-secondary btn-sm" data-go="expiry">Open expiry watch</button>${unb?.items?.length ? '<button class="btn btn-secondary btn-sm" data-go="unbatched">Add missing expiry dates</button>' : ''}</span></div></div>`
      : '';
    el.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.go)));
  }

  function show() {
    const root = document.getElementById('mk-root');
    if (view === 'batches') {
      list = K.listPage({
        container: root, endpoint: '/batches', search: true, searchPlaceholder: 'Search batch number',
        query: () => ({ branchId: K.branchId() }),
        filters: [{ key: 'status', label: 'All statuses', options: ['active', 'quarantined', 'recalled', 'expired', 'depleted'] },
          ...(wh() ? [{ key: 'location', label: 'Retail + warehouse', options: [['RETAIL', 'Retail only'], ['WAREHOUSE', 'Warehouse only']] }] : [])],
        columns: [
          { label: 'Product', render: name }, { label: 'Batch', render: (b) => K.esc(b.batchNumber) },
          ...(wh() ? [{ label: 'Where', render: loc }] : []),
          { label: 'Qty left', align: 'right', render: (b) => b.quantity },
          { label: 'Expiry', render: (b) => (b.expiryDate ? `${expDate(b.expiryDate)} ${b.status === 'active' && b.quantity > 0 ? dueBadge(b.expiryDate) : ''}` : '-') },
          { label: 'Status', render: (b) => K.badge(b.status) },
        ],
        rowActions: actions, onAction: act,
        emptyText: 'No batches yet', emptyMessage: 'Batches appear when you receive stock for products that track batches or expiry.',
      });
    } else if (view === 'expiry') renderExpiry(root);
    else renderUnbatched(root);
  }


  /* ---- Print / Save as PDF (expiry watch + no-expiry lists) ---- */
  let lastExpiry = null, lastUnbatched = null;
  const plainDue = (v) => { if (!v) return ''; const d = daysLeft(v); return d < 0 ? `Expired ${-d} day${d === -1 ? '' : 's'} ago` : d === 0 ? 'Expires today' : `${d} day${d === 1 ? '' : 's'} left`; };
  const printBtns = () => '<span class="flex gap-2" style="margin-left:auto"><button class="btn btn-secondary btn-sm" data-print="print">Print</button><button class="btn btn-secondary btn-sm" data-print="pdf">Download PDF</button></span>';
  function bindPrint(root, build) {
    root.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.print === 'pdf') window.UI.toast.info?.('In the print window choose “Save as PDF” as the destination.');
      printDoc(build());
    }));
  }
  function printDoc({ title, subtitle, sections }) {
    const esc = K.esc;
    const table = (head, rows) => `<table><thead><tr>${head.map((h, i) => `<th${h.r ? ' class="r"' : ''}>${esc(h.t)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${head[i].r ? ' class="r"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const body = sections.map((sec) => `<h2>${esc(sec.heading)}</h2>${sec.rows.length ? table(sec.head, sec.rows) : `<p class="muted">${esc(sec.empty)}</p>`}`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
      @page{size:A4;margin:14mm} body{font:12px/1.4 Arial,Helvetica,sans-serif;color:#111}
      h1{font-size:18px;margin:0 0 2px} h2{font-size:13px;margin:18px 0 6px} .muted{color:#666;margin:2px 0}
      table{width:100%;border-collapse:collapse} th,td{border:1px solid #ccc;padding:5px 7px;text-align:left} th{background:#f1f1f1} .r{text-align:right}
      tr{page-break-inside:avoid}</style></head><body><h1>${esc(title)}</h1><p class="muted">${esc(subtitle)}</p>${body}</body></html>`;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
    let done = false;
    const go = () => { if (done) return; done = true; try { f.contentWindow.focus(); f.contentWindow.print(); } catch { /* blocked */ } setTimeout(() => f.remove(), 4000); };
    f.onload = go;
    setTimeout(go, 400);
  }
  const stamp = () => `Printed ${new Date().toLocaleString()}`;

  /* ---- Expiry watch: search bar (type or scan) + filters. The list is already loaded, so everything filters instantly in the browser. ---- */
  const ex = { q: '', urgency: '', bstatus: '', loc: '', cat: '', sort: 'soonest' };
  let exData = null;            // { expired, expiring, expiredCostValue, expiringCostValue } for the selected number of days
  let stopScan = null;          // stops the always-on hardware scanner listener when the Expiry watch tab is left
  const codeCache = new Map();  // scanned / typed code -> product id ('' when no product has that code)
  let codeSeq = 0;

  const pidOf = (b) => String((b.productId && (b.productId._id || b.productId)) || '');
  const catOf = (b) => { const c = b.productId && (b.productId.categoryId || b.productId.category); return c && typeof c === 'object' ? String(c.name || '') : ''; };
  const bucket = (b) => { if (!b.expiryDate) return 'later'; const d = daysLeft(b.expiryDate); return d < 0 ? 'expired' : d <= thr.criticalDays ? 'critical' : d <= thr.warningDays ? 'warning' : 'later'; };
  const hayOf = (b) => [b.productId && b.productId.name, b.productId && b.productId.sku, b.productId && b.productId.barcode, b.productId && b.productId.brand, b.batchNumber].filter(Boolean).join(' ').toLowerCase();
  const looksLikeCode = (q) => /^[0-9A-Za-z._-]{6,}$/.test(q) && /\d/.test(q);
  const exFiltersOn = () => !!(ex.q || ex.urgency || ex.bstatus || ex.loc || ex.cat);

  function exPass(b) {
    if (ex.urgency && bucket(b) !== ex.urgency) return false;
    if (ex.bstatus && b.status !== ex.bstatus) return false;
    if (ex.loc && (b.location || 'RETAIL') !== ex.loc) return false;
    if (ex.cat && catOf(b) !== ex.cat) return false;
    if (ex.q) {
      const hay = hayOf(b);
      const terms = ex.q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.every((t) => hay.includes(t))) {
        const id = codeCache.get(ex.q.trim());          // a barcode of the product (or of one of its packs) found on the server
        if (!id || id !== pidOf(b)) return false;
      }
    }
    return true;
  }
  const exSort = (list) => {
    const t = (b) => (b.expiryDate ? new Date(b.expiryDate).getTime() : Infinity);
    const nm = (b) => String((b.productId && b.productId.name) || '').toLowerCase();
    const by = { soonest: (a, b) => t(a) - t(b), latest: (a, b) => t(b) - t(a), name: (a, b) => nm(a).localeCompare(nm(b)), qty: (a, b) => (b.quantity || 0) - (a.quantity || 0) };
    return list.slice().sort(by[ex.sort] || by.soonest);
  };
  const exFilterText = () => {
    const parts = [];
    if (ex.q) parts.push(`search “${ex.q}”`);
    if (ex.urgency) parts.push({ expired: 'already expired', critical: `within ${thr.criticalDays} days`, warning: `${thr.criticalDays + 1}–${thr.warningDays} days`, later: `later than ${thr.warningDays} days` }[ex.urgency]);
    if (ex.bstatus) parts.push(`batch ${ex.bstatus}`);
    if (ex.loc) parts.push(ex.loc === 'WAREHOUSE' ? 'warehouse' : 'retail');
    if (ex.cat) parts.push(`category ${ex.cat}`);
    return parts.join(' · ');
  };
  const exView = () => {
    const d = exData || { expired: [], expiring: [] };
    return { expired: exSort(d.expired.filter(exPass)), expiring: exSort(d.expiring.filter(exPass)), total: d.expired.length + d.expiring.length };
  };

  /** "x" inside the search bar: shows while there is a search or filter to clear; one tap resets everything. */
  function attachSearchClear(input, opts) {
    const host = input && input.closest('.input-group');
    if (!host || input._clearX) return;
    if (!document.getElementById('sx-clear-style')) {
      const st = document.createElement('style'); st.id = 'sx-clear-style';
      st.textContent = '.sx-clear{position:absolute;top:50%;transform:translateY(-50%);width:28px;height:28px;padding:0;border:0;border-radius:50%;background:var(--color-bg,#f1f3f5);color:var(--color-text-muted,#667085);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;font-size:18px;line-height:1;z-index:2}.sx-clear:hover{background:var(--color-border,#e4e7ec);color:var(--color-text,#101828)}.sx-clear[hidden]{display:none}';
      document.head.appendChild(st);
    }
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'sx-clear'; btn.hidden = true;
    btn.title = 'Clear search and filters'; btn.setAttribute('aria-label', 'Clear search and filters'); btn.innerHTML = '&times;';
    host.appendChild(btn);
    const sync = () => {
      const on = !!input.value || !!(opts.active && opts.active());
      btn.hidden = !on;
      const hasCam = !!host.querySelector('.bg-search-scan');
      btn.style.right = hasCam ? '44px' : '8px';
      input.style.paddingRight = on ? (hasCam ? '78px' : '40px') : '';
    };
    input._clearX = btn; input._syncClear = sync;
    input.addEventListener('input', sync);
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); input.value = ''; if (opts.onClear) opts.onClear(); sync(); input.focus(); });
    setTimeout(sync, 0); // after the camera icon is attached
  }

  async function renderExpiry(root) {
    const sel = (id, label, opts, cur) => `<select class="select" id="${id}" aria-label="${K.esc(label)}" style="max-width:190px"><option value="">${K.esc(label)}</option>${opts.map(([v, l]) => `<option value="${K.esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${K.esc(l)}</option>`).join('')}</select>`;
    root.innerHTML = `<div class="card">
      <div class="toolbar" style="gap:var(--space-2);flex-wrap:wrap">
        <div class="toolbar-search input-group">
          <span class="input-group-icon">${window.Icons.get('search')}</span>
          <input class="input" id="exp-search" type="text" autocomplete="off" placeholder="Scan a barcode or search product, SKU or batch number" value="${K.esc(ex.q)}" />
        </div>
        <select class="select" id="exp-days" aria-label="Expiring within" style="max-width:150px">${[7, 14, 30, 60, 90].map((d) => `<option value="${d}" ${d === days ? 'selected' : ''}>Next ${d} days</option>`).join('')}</select>
        ${sel('exp-urgency', 'All urgency', [['expired', 'Already expired'], ['critical', `Red: ${thr.criticalDays} days or less`], ['warning', `Orange: up to ${thr.warningDays} days`], ['later', `Later than ${thr.warningDays} days`]], ex.urgency)}
        <span id="exp-dyn" style="display:contents"></span>
        <select class="select" id="exp-sort" aria-label="Sort by" style="max-width:190px">${[['soonest', 'Soonest expiry first'], ['latest', 'Latest expiry first'], ['name', 'Product A to Z'], ['qty', 'Most quantity first']].map(([v, l]) => `<option value="${v}" ${v === ex.sort ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn btn-ghost btn-sm" id="exp-reset" type="button" hidden>Clear filters</button>
        ${printBtns()}
      </div>
      <div class="card-body"><div class="text-sm text-secondary" id="exp-count" style="margin-bottom:var(--space-3)"></div><div id="exp-body">Loading…</div></div></div>`;

    const input = root.querySelector('#exp-search');
    const apply = () => { syncUi(); paint(); lookupCode(); };

    /** Fills the filters that depend on the loaded data (batch status, location, category) and shows / hides "Clear filters". */
    function syncUi() {
      const d = exData || { expired: [], expiring: [] };
      const all = [...d.expired, ...d.expiring];
      const statuses = [...new Set(all.map((b) => b.status).filter(Boolean))];
      const cats = [...new Set(all.map(catOf).filter(Boolean))].sort();
      const dyn = root.querySelector('#exp-dyn');
      const mk = (id, label, opts, cur) => (opts.length > 1 || cur ? sel(id, label, opts, cur) : '');
      const html = mk('exp-bstatus', 'All batch statuses', statuses.map((s) => [s, s.replace(/_/g, ' ')]), ex.bstatus)
        + (wh() ? sel('exp-loc', 'Retail + warehouse', [['RETAIL', 'Retail only'], ['WAREHOUSE', 'Warehouse only']], ex.loc) : '')
        + mk('exp-cat', 'All categories', cats.map((c) => [c, c]), ex.cat);
      if (dyn.dataset.sig !== html) { dyn.innerHTML = html; dyn.dataset.sig = html; }
      root.querySelector('#exp-reset').hidden = !exFiltersOn();
      if (input._syncClear) input._syncClear();
    }

    /** A scanned / typed code that matches no product text: ask the server which product owns that barcode (also pack barcodes). */
    async function lookupCode() {
      const q = ex.q.trim();
      if (!q || !looksLikeCode(q) || codeCache.has(q)) return;
      const cur = exView();
      if (cur.expired.length + cur.expiring.length) return;           // the text already matched something
      const my = ++codeSeq;
      let id = '';
      try { const { data } = await window.Api.get(`/products/barcode/${encodeURIComponent(q)}`); const p = (data && (data.product || data)) || {}; id = String(p._id || p.productId || ''); } catch { id = ''; }
      codeCache.set(q, id);
      if (my === codeSeq && q === ex.q.trim()) paint();
    }

    function paint() {
      const body = root.querySelector('#exp-body');
      if (!exData) return;
      const v = exView(); const shown = v.expired.length + v.expiring.length; const on = exFiltersOn();
      root.querySelector('#exp-count').innerHTML = on ? `Showing <strong>${shown}</strong> of ${v.total} batch${v.total === 1 ? '' : 'es'}${exFilterText() ? ` &middot; ${K.esc(exFilterText())}` : ''}` : `${v.total} batch${v.total === 1 ? '' : 'es'} expired or expiring in the next ${days} days`;
      const table = (rows, emptyMsg) => rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Product</th><th>Batch</th>${wh() ? '<th>Where</th>' : ''}<th style="text-align:right">Qty</th><th>Expiry</th><th></th><th></th></tr></thead><tbody>${rows.map((b) => `<tr data-id="${b._id}"><td>${name(b)}</td><td>${K.esc(b.batchNumber)}</td>${wh() ? `<td>${loc(b)}</td>` : ''}<td style="text-align:right">${b.quantity}</td><td>${expDate(b.expiryDate)}</td><td>${dueBadge(b.expiryDate)}</td><td style="text-align:right">${K.can('batches.manage') ? K.btn('dispose', 'Write off') : ''}</td></tr>`).join('')}</tbody></table></div>` : `<p class="text-muted">${emptyMsg}</p>`;
      if (on && !shown && v.total) {
        body.innerHTML = `<div style="text-align:center;padding:var(--space-6) var(--space-3)"><p class="text-muted" style="margin-bottom:var(--space-3)">No batch matches ${K.esc(exFilterText() || 'these filters')}.</p><button class="btn btn-secondary btn-sm" id="exp-reset2" type="button">Clear search and filters</button></div>`;
        body.querySelector('#exp-reset2').addEventListener('click', resetAll);
        return;
      }
      const cv = (c) => (on ? '' : ` · cost value ${K.money((c || 0) / 100)}`);
      body.innerHTML = `
        <div class="mk-section">Already expired (${v.expired.length})${cv(exData.expiredCostValue)}</div>${table(v.expired, 'Nothing expired is still in stock.')}
        <div class="mk-section">Expiring in ${days} days (${v.expiring.length})${cv(exData.expiringCostValue)}</div>${table(v.expiring, `Nothing expires in the next ${days} days. Stock received without an expiry date is listed under “No expiry recorded”.`)}`;
      const all = [...exData.expired, ...exData.expiring];
      body.querySelectorAll('[data-act="dispose"]').forEach((b) => b.addEventListener('click', () => act('dispose', all.find((x) => x._id === b.closest('tr').dataset.id), () => { load(); loadBanner(); })));
    }

    function resetAll() {
      ex.q = ''; ex.urgency = ''; ex.bstatus = ''; ex.loc = ''; ex.cat = '';
      input.value = '';
      ['#exp-urgency', '#exp-bstatus', '#exp-loc', '#exp-cat'].forEach((q) => { const e = root.querySelector(q); if (e) e.value = ''; });
      apply(); input.focus();
    }

    async function load() {
      const body = root.querySelector('#exp-body');
      const branchId = K.branchId();
      if (!branchId) { body.innerHTML = '<p class="text-muted">Select a branch first.</p>'; return; }
      try {
        const { data } = await window.Api.get('/batches/expiring', { branchId, days });
        exData = data; lastExpiry = data;
        syncUi(); paint(); lookupCode();
      } catch (err) { body.innerHTML = K.esc(err.message); }
    }

    // ---- search bar: type, scan with a scanner gun, or tap the camera inside the box ----
    const setQuery = (code) => { input.value = code; ex.q = code.trim(); apply(); };
    const onCode = (code) => { setQuery(code); input.select(); };
    if (stopScan) { stopScan(); stopScan = null; }
    if (window.BarcodeScanner) {
      stopScan = window.BarcodeScanner.listenHardwareScanner((code) => { if (view !== 'expiry' || document.querySelector('.modal-backdrop') || !document.body.contains(input)) return; onCode(code); }, { minLength: 4 });
    }
    if (window.BarcodeGuard) window.BarcodeGuard.attachSearchScan(input, { title: 'Scan product barcode', hint: 'Point the camera at the product barcode to find its batches', onCode });
    attachSearchClear(input, { active: exFiltersOn, onClear: resetAll });
    input.addEventListener('input', window.UI.debounce(() => { ex.q = input.value.trim(); apply(); }, 180));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ex.q = input.value.trim(); apply(); } });

    // ---- filters ----
    root.addEventListener('change', (e) => {
      const id = e.target.id;
      if (id === 'exp-days') { days = Number(e.target.value); load(); return; }
      const key = { 'exp-urgency': 'urgency', 'exp-bstatus': 'bstatus', 'exp-loc': 'loc', 'exp-cat': 'cat', 'exp-sort': 'sort' }[id];
      if (!key) return;
      ex[key] = e.target.value; apply();
    });
    root.querySelector('#exp-reset').addEventListener('click', resetAll);

    // Print / Save as PDF: what is on screen (search + filters applied)
    bindPrint(root, () => {
      const v = exView();
      const head = [{ t: 'Product' }, { t: 'Batch' }, ...(wh() ? [{ t: 'Where' }] : []), { t: 'Qty', r: 1 }, { t: 'Expiry' }, { t: 'Status' }];
      const row = (b) => [b.productId?.name || '-', b.batchNumber || '', ...(wh() ? [b.location === 'WAREHOUSE' ? 'Warehouse' : 'Retail'] : []), String(b.quantity), expDate(b.expiryDate), plainDue(b.expiryDate)];
      const on = exFiltersOn(); const d = exData || {};
      return { title: 'Expiry watch', subtitle: `${stamp()} · expiring within ${days} days${on ? ` · filtered: ${exFilterText()}` : ''}`, sections: [
        { heading: `Already expired (${v.expired.length})${on ? '' : ` · cost value ${K.money((d.expiredCostValue || 0) / 100)}`}`, head, rows: v.expired.map(row), empty: on ? 'Nothing expired matches the filters.' : 'Nothing expired is still in stock.' },
        { heading: `Expiring in ${days} days (${v.expiring.length})${on ? '' : ` · cost value ${K.money((d.expiringCostValue || 0) / 100)}`}`, head, rows: v.expiring.map(row), empty: on ? 'Nothing expiring matches the filters.' : `Nothing expires in the next ${days} days.` },
      ] };
    });

    syncUi();
    if (exData) paint();
    await load();
  }

  /** Stock already on the shelf that has no batch / expiry date: lets the shop add it so it shows up in the expiry watch. */
  async function renderUnbatched(root) {
    root.innerHTML = `<div class="card"><div class="toolbar">${printBtns()}</div><div class="card-body" id="unb-body">Loading…</div></div>`;
    bindPrint(root, () => ({ title: 'Stock with no expiry date recorded', subtitle: stamp(), sections: [{
      heading: `Products (${(lastUnbatched || []).length})`, head: [{ t: 'Product' }, { t: 'Units without expiry', r: 1 }],
      rows: (lastUnbatched || []).map((it) => [it.name + (it.variantLabel ? ` (${it.variantLabel})` : ''), String(it.quantityUnbatched)]), empty: 'Every unit has an expiry date recorded.' }] }));
    const body = document.getElementById('unb-body');
    const branchId = K.branchId();
    if (!branchId) { body.innerHTML = '<p class="text-muted">Select a branch first.</p>'; return; }
    try {
      const { data } = await window.Api.get('/batches/unbatched', { branchId });
      const items = data.items || [];
      lastUnbatched = items;
      if (!items.length) { body.innerHTML = '<p class="text-muted">Every unit of your batch / expiry-tracked products has an expiry date recorded.</p>'; return; }
      body.innerHTML = `<p class="text-sm text-secondary" style="margin-bottom:var(--space-3)">These products have stock on hand that was never given a batch and expiry date, so it cannot appear in the expiry watch. Add the details printed on the pack. Your stock quantity does not change.</p>
        <div class="table-wrap"><table class="table"><thead><tr><th>Product</th><th style="text-align:right">Units without expiry</th><th></th></tr></thead><tbody>${items.map((it, i) => `<tr data-i="${i}"><td>${K.esc(it.name)}${it.variantLabel ? ` <span class="text-muted">(${K.esc(it.variantLabel)})</span>` : ''}</td><td style="text-align:right">${it.quantityUnbatched}</td><td style="text-align:right">${K.can('batches.manage') ? K.btn('backfill', 'Add expiry') : ''}</td></tr>`).join('')}</tbody></table></div>`;
      body.querySelectorAll('[data-act="backfill"]').forEach((b) => b.addEventListener('click', () => backfill(items[Number(b.closest('tr').dataset.i)], () => { renderUnbatched(root); loadBanner(); })));
    } catch (err) { body.innerHTML = K.esc(err.message); }
  }

  function backfill(it, reload) {
    const label = it.name + (it.variantLabel ? ` (${it.variantLabel})` : '');
    K.formModal({
      title: `Add expiry: ${label}`, submitLabel: 'Save',
      intro: `${it.quantityUnbatched} unit(s) are on hand without an expiry date. Enter the batch for some or all of them. If the stock has several expiry dates, repeat this for each one.`,
      values: { quantity: it.quantityUnbatched },
      fields: [
        { name: 'batchNumber', label: 'Batch / lot number', required: true, hint: 'Printed on the pack. No number? Use any reference, e.g. EXP-2026-11.' },
        { name: 'expiryDate', label: 'Expiry date', type: 'date', required: !!it.trackExpiry },
        { name: 'quantity', label: 'Units in this batch', type: 'number', step: 'any', min: 0, required: true },
      ],
      onSubmit: async (d) => {
        await window.Api.post('/batches/backfill', { ...d, branchId: K.branchId(), productId: it.productId, variantId: it.variantId || undefined });
        window.UI.toast.success('Expiry recorded');
        reload();
      },
    });
  }

  function act(a, b, reload) {
    const done = (msg) => { window.UI.toast.success(msg); (reload || (() => show()))(); loadBanner(); };
    if (a === 'dispose') {
      K.formModal({ title: `Write off batch ${b.batchNumber}`, intro: `This removes the remaining ${b.quantity} from stock.`, submitLabel: 'Write off',
        fields: [{ name: 'type', label: 'Reason type', type: 'select', options: [['EXPIRED', 'Expired'], ['DAMAGE', 'Damaged'], ['LOST', 'Lost']] }, { name: 'reason', label: 'Reason', required: true }],
        onSubmit: async (d) => { await window.Api.post(`/batches/${b._id}/dispose`, d); done('Batch written off'); } });
    } else {
      const verb = a === 'quarantine' ? 'Quarantine' : 'Release';
      K.formModal({ title: `${verb} batch ${b.batchNumber}`, submitLabel: verb, intro: a === 'quarantine' ? 'Quarantined stock cannot be sold.' : '',
        fields: [{ name: 'reason', label: 'Reason', required: true }],
        onSubmit: async (d) => { await window.Api.post(`/batches/${b._id}/${a}`, d); done(`Batch ${a === 'quarantine' ? 'quarantined' : 'released'}`); } });
    }
  }

  /** Thresholds, the daily in-app notification, and (Kenya) the optional SMS to the owner. */
  async function alertSettings() {
    let cur; let sms = null;
    try { cur = (await window.Api.get('/batches/alert-settings')).data; } catch (e) { window.UI.toast.error(e.message); return; }
    try { sms = (await window.Api.get('/sms-alerts/settings')).data; } catch { /* no permission / not Kenya: in-app alerts only */ }
    const dg = sms && sms.settings && sms.settings.expiryDigest;
    const fields = [
      { name: 'criticalDays', label: 'Red alert: expires within (days)', type: 'number', min: 1, required: true },
      { name: 'warningDays', label: 'Orange alert: expires within (days)', type: 'number', min: 1, required: true },
      { name: 'notifyEnabled', label: 'Send a notification every morning when stock is expired or about to expire', type: 'checkbox' },
    ];
    if (dg) {
      fields.push(
        { name: 'smsEnabled', label: 'Also text the shop owner (uses SMS credits)', type: 'checkbox' },
        { name: 'smsFrequency', label: 'How often to text', type: 'select', options: [['weekly', 'Weekly summary'], ['daily', 'Every day there is something to report']] },
        { name: 'smsDays', label: 'Text about stock expiring within (days)', type: 'number', min: 1 },
        { name: 'smsTemplate', label: 'Message (empty = default)', type: 'textarea', hint: 'You can use {shop} {expired} {expiring} {days} {items}. Plain characters only.' },
      );
    }
    const smsNote = dg
      ? `<br>Texts need an approved Sender ID and SMS credits${sms.ready ? ` (you have ${K.esc(String(sms.credits))}).` : ' &mdash; set these up on the SMS page first.'}`
      : '';
    K.formModal({
      title: 'Expiry alert settings', submitLabel: 'Save',
      intro: `Management gets an in-app notification each morning (6:00) listing expired and expiring stock. Nothing is written off automatically.${smsNote}`,
      values: {
        criticalDays: cur.criticalDays, warningDays: cur.warningDays, notifyEnabled: cur.notifyEnabled,
        ...(dg ? { smsEnabled: dg.enabled, smsFrequency: dg.frequency, smsDays: dg.daysBefore, smsTemplate: dg.template } : {}),
      },
      fields,
      onSubmit: async (d) => {
        const saved = (await window.Api.put('/batches/alert-settings', { criticalDays: Number(d.criticalDays), warningDays: Number(d.warningDays), notifyEnabled: !!d.notifyEnabled })).data;
        if (dg) {
          try {
            await window.Api.put('/sms-alerts/settings', { expiryDigest: { enabled: !!d.smsEnabled, frequency: d.smsFrequency || 'weekly', daysBefore: Number(d.smsDays) || 30, template: d.smsTemplate || '' } });
          } catch (e) { window.UI.toast.warning(`Alert settings saved, but the SMS part was not: ${e.message}`); }
        }
        thr = { criticalDays: saved.criticalDays, warningDays: saved.warningDays };
        window.UI.toast.success('Expiry alert settings saved');
        show(); loadBanner();
      },
    });
  }

  /** Run the daily check right now (also sends today's notification). */
  async function checkNow() {
    const btn = document.getElementById('check-btn');
    window.UI.setButtonLoading(btn, true, 'Checking…');
    try {
      const { data } = await window.Api.post('/batches/alerts/run', {});
      const s = data.summary || {};
      const total = (s.expired || 0) + (s.critical || 0) + (s.warning || 0);
      window.UI.toast.success(total ? `${s.expired || 0} expired, ${s.critical || 0} expiring soon, ${s.warning || 0} later. Management was notified.` : 'Nothing is expired or about to expire.');
    } catch (e) { window.UI.toast.error(e.message); } finally { window.UI.setButtonLoading(btn, false); }
  }

  function recall() {
    K.formModal({ title: 'Recall a batch', submitLabel: 'Recall', intro: 'Marks every batch with this number as recalled so it cannot be sold.',
      fields: [{ name: 'batchNumber', label: 'Batch number', required: true }, { name: 'reason', label: 'Reason', required: true }],
      onSubmit: async (d) => { const { data } = await window.Api.post('/batches/recall', d); window.UI.toast.success(data.message || 'Batch recalled'); show(); loadBanner(); } });
  }
})();