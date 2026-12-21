/**
 * inventory.js
 * Branch-scoped: reads the active branch from AppShell (the topbar branch
 * switcher) and refetches whenever it changes. Four tabs share one page:
 * Stock levels, Low stock, Movements, and Transfers (which is the only
 * cross-branch view, since a transfer touches two branches at once).
 *
 * WAREHOUSE / RETAIL (business feature "multiWarehouse", on by default for wholesale businesses):
 * every branch keeps two stock pools - RETAIL (the shop floor, the only pool the till sells from) and
 * WAREHOUSE (the wholesale store). When the feature is on this page adds:
 *   - "All stock" tab: one row per product with retail + warehouse + total, value totals, and a books check
 *   - "Warehouse" tab: warehouse stock of the branch ("Stock levels" is renamed "Retail stock")
 *   - "Warehouse moves" tab: history of warehouse <-> retail moves, with batches and serial numbers
 *   - "Move stock" button: move stock between the two pools (serial-tracked products need their serials)
 *   - a location choice on Receive stock / Adjust, and a location filter + column on Movements
 * Without the feature nothing changes.
 *
 * WHOLESALE HUB: for businesses with warehouses this page hands over to js/pages/wholesale-inventory.js ("Wholesale
 * inventory": warehouses -> receive -> stock -> move -> adjust -> history). That page re-uses the tools below through
 * window.InventoryTools (receive / adjust / branch transfer / the stock + ledger views), so nothing is duplicated.
 * warehouses.html now redirects to inventory.html?step=warehouses.
 */
(function () {
  let handoffAction = '';
  const state = { view: 'stock', page: 1, limit: 10, search: '', location: '', productId: '', productName: '', mv: { search: '', categoryId: '', type: '', from: '', to: '' }, sus: { days: 90, threshold: (() => { try { const v = Number(localStorage.getItem('pos.inv.suspectThreshold')); return v >= 1 ? v : 10000; } catch { return 10000; } })() } };
  // opened from Products > "View stock":  inventory.html?productId=...&search=...
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get('action') === 'receive' || q.get('action') === 'adjust') handoffAction = q.get('action');
    if (q.get('productId')) { state.productId = q.get('productId'); state.productName = q.get('search') || ''; state.search = q.get('search') || ''; }
  } catch { /* ignore */ }
  const wh = () => !!(window.AppShell.hasFeature && window.AppShell.hasFeature('multiWarehouse'));
  const esc = (v) => window.UI.escapeHtml(v == null ? '' : String(v));
  const locLabel = (l) => (l === 'WAREHOUSE' ? 'Warehouse' : 'Retail');
  const locBadge = (l) => `<span class="badge ${l === 'WAREHOUSE' ? 'badge-info' : 'badge-neutral'}">${locLabel(l)}</span>`;
  const kes = (cents) => window.UI.formatMoney((Number(cents) || 0) / 100); // overview values are in cents
  const variantText = (v) => (v ? Object.values(v.attributes || {}).join(', ') : '');
  const splitList = (txt) => String(txt || '').split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
  const productNames = {}; // productId -> name, so the books check can show names
  let contentEl;
  let branchesCache = null;
  let unsubscribeBranchChange = null;
  const hooks = { onChanged: null }; // set by the wholesale hub so it can refresh after a receive / adjust
  const afterChange = () => { if (hooks.onChanged) hooks.onChanged(); else renderActiveView(); };

  /* ---- OFFLINE (js/pages/inventory-offline.js): stock list, low stock, receive and adjust work from the till's saved copy ---- */
  const IO = () => window.InvOffline;
  const ioActive = () => !!(IO() && IO().active());
  /** Same call as the server list; offline (or when the server cannot be reached) the till's saved copy answers. */
  async function fetchStockData(endpoint, params) {
    if (ioActive()) {
      if (endpoint !== '/inventory') throw new Error('Warehouse stock needs an internet connection.');
      return { data: await IO().stockPage(params), offline: true };
    }
    try {
      const res = await window.Api.get(endpoint, params);
      if (endpoint === '/inventory' && IO() && res && res.data) IO().remember(res.data.items);
      return res;
    }
    catch (e) { if (endpoint === '/inventory' && IO() && IO().noteFailure(e)) return { data: await IO().stockPage(params), offline: true }; throw e; }
  }
  /** Online: POST. Offline: queue the same change on this till (it uploads when the internet is back). */
  async function postOrQueue(path, body, queueFn) {
    if (ioActive()) return queueFn();
    return window.Api.post(path, body);
  }
  const pickProduct = (opts) => (ioActive() ? IO().pickProduct(opts) : window.ProductPicker.open(opts));

  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    contentEl = window.AppShell.mount({ title: window.AppShell.hasFeature && window.AppShell.hasFeature('multiWarehouse') && window.WholesaleInventory ? 'Wholesale inventory' : 'Inventory' });
    if (!contentEl) return;

    // the warehouse tabs depend on the business features, so wait for the profile before drawing the page
    try { await window.AppShell.whenProfileReady?.(); } catch { /* the cached profile is used */ }
    await getBranches();

    // Wholesale businesses get the guided "Wholesale inventory" page; it borrows the tools below.
    if (wh() && window.WholesaleInventory) {
      window.InventoryTools = {
        receive: openReceiveModal,
        adjust: openAdjustModal,
        branchTransfer: openTransferModal,
        returnPurchase: openReturnPurchase,
        breakDown: openBreakDown,
        /** Draw one of the classic views (overview | stock | lowstock | movements | transfers | locmoves) into #view-toolbar / #view-body / #pagination. */
        showView(view) { state.view = view; state.page = 1; return renderActiveView(); },
        setSearch(v) { state.search = v || ''; },
        onChanged(fn) { hooks.onChanged = fn; },
      };
      document.title = `Wholesale inventory · ${window.AppShell.APP_NAME}`;
      window.WholesaleInventory.mount(contentEl, window.InventoryTools);
      if (state.productId) { try { window.InventoryTools.setSearch(state.productName); window.InventoryTools.showView('stock'); } catch { /* hub keeps its own view */ } }
      return;
    }

    contentEl.innerHTML = pageSkeleton();
    bindHeaderActions();
    bindTabs();
    await renderActiveView();
    runHandoff();

    unsubscribeBranchChange = window.AppShell.onBranchChange(() => {
      state.page = 1;
      renderActiveView();
    });
    window.addEventListener('beforeunload', () => unsubscribeBranchChange?.());
  }

  async function getBranches() {
    if (branchesCache) return branchesCache;
    try {
      const { data } = await window.Api.get('/branches', { page: 1, limit: 100 });
      branchesCache = data.items;
    } catch {
      branchesCache = [];
    }
    return branchesCache;
  }

  function pageSkeleton() {
    return `
      <div class="page-header">
        <div>
          <h1>Inventory</h1>
          <p>${wh() ? 'Retail and warehouse stock, movement history, and transfers.' : 'Stock levels, movement history, and inter-branch transfers.'}</p>
        </div>
        <div class="flex gap-2" style="flex-wrap:wrap">
          <button class="btn btn-secondary" id="refresh-inv-btn" title="Reload the stock figures">&#x21bb; Refresh</button>
          <button class="btn btn-secondary" id="adjust-stock-btn" data-requires-permission="inventory.adjust">${window.Icons.get('edit')} Adjust</button>
          <button class="btn btn-secondary" id="receive-stock-btn" data-requires-permission="inventory.receive">${window.Icons.get('plus')} Receive stock</button>
          ${window.UnitKit ? `<button class="btn btn-secondary" id="break-stock-btn" data-requires-permission="inventory.adjust" title="Break a bag into sellable sizes">${window.Icons.get('inventory')} Break down</button>` : ''}
          <button class="btn btn-secondary" id="return-purchase-btn" data-requires-permission="purchases.return">${window.Icons.get('bag')} Return purchase</button>
          ${wh() ? `<button class="btn btn-secondary" id="move-stock-btn" data-requires-permission="inventory.transfer">${window.Icons.get('truck')} Move stock</button>` : ''}
          <button class="btn btn-secondary" id="stock-report-btn" title="Print or download the low stock / out of stock list">${window.Icons.get('printer')} Print / Download</button>
          <button class="btn btn-secondary" id="low-sms-btn" data-requires-permission="settings.update">${window.Icons.get('bell')} Low stock SMS</button>
          <button class="btn btn-primary" id="new-transfer-btn" data-requires-permission="inventory.transfer">${window.Icons.get('branches')} New transfer</button>
        </div>
      </div>

      <div id="stock-value-strip"></div>

      <div class="card">
        <div class="tabs" style="padding: 0 var(--space-6)">
          ${wh() ? '<button class="tab-btn" data-view="overview">All stock</button>' : ''}
          <button class="tab-btn active" data-view="stock">${wh() ? 'Retail stock' : 'Stock levels'}</button>
          ${wh() ? '<button class="tab-btn" data-view="warehouse">Warehouse</button>' : ''}
          <button class="tab-btn" data-view="lowstock">Low stock</button>
          <button class="tab-btn" data-view="movements">Movements</button>
          <button class="tab-btn" data-view="suspect">Suspected stock</button>
          <button class="tab-btn" data-view="transfers">${wh() ? 'Branch transfers' : 'Transfers'}</button>
          ${wh() ? '<button class="tab-btn" data-view="locmoves">Warehouse moves</button>' : ''}
          <button class="tab-btn" data-view="preturns" data-requires-permission="purchases.view">Purchase returns</button>
        </div>
        <div class="toolbar" id="view-toolbar"></div>
        <div id="view-body"></div>
        <div class="pagination" id="pagination"></div>
      </div>
    `;
  }

  function bindHeaderActions() {
    document.getElementById('refresh-inv-btn').addEventListener('click', async (e) => {
      const b = e.currentTarget; if (b.disabled) return;
      b.disabled = true; const t = b.innerHTML; b.innerHTML = '&#x21bb; Refreshing...';
      try { await renderActiveView(); window.UI.toast.success('Refreshed'); }
      catch { window.UI.toast.error('Could not refresh'); }
      finally { b.disabled = false; b.innerHTML = t; }
    });
    document.getElementById('adjust-stock-btn').addEventListener('click', openAdjustModal);
    document.getElementById('receive-stock-btn').addEventListener('click', openReceiveModal);
    window.AppShell.runUrlAction?.('receive-stock-btn'); // opened from the setup guide
    document.getElementById('new-transfer-btn').addEventListener('click', openTransferModal);
    document.getElementById('break-stock-btn')?.addEventListener('click', openBreakDown);
    document.getElementById('return-purchase-btn')?.addEventListener('click', openReturnPurchase);
    document.getElementById('move-stock-btn')?.addEventListener('click', openMoveModal);
    document.getElementById('low-sms-btn')?.addEventListener('click', openLowStockSmsModal);
    document.getElementById('stock-report-btn')?.addEventListener('click', () => openStockReportModal());
  }

  function bindTabs() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.view = btn.dataset.view;
        state.page = 1;
        renderActiveView();
      });
    });
  }

  /** Stock value for the active branch (same calculation as the dashboard). Values arrive in cents. */
  async function loadStockValue() {
    const el = document.getElementById('stock-value-strip');
    if (!el) return;
    const branchId = window.AppShell.getActiveBranchId();
    if (!branchId) { el.innerHTML = ''; return; }
    try {
      const { data } = await window.Api.get('/inventory/valuation', { branchId });
      const t = data.totals || {};
      const tile = (label, val, sub) => `<div class="card" style="flex:1;min-width:170px;padding:var(--space-4)"><div class="text-sm text-secondary">${label}</div><div style="font-size:1.4rem;font-weight:700">${kes(val)}</div>${sub ? `<div class="text-sm text-muted">${sub}</div>` : ''}</div>`;
      el.innerHTML = `<div style="display:flex;gap:var(--space-3);flex-wrap:wrap;margin-bottom:var(--space-4)">
        ${tile('Stock value (at cost)', t.cost, `${Number(t.units || 0).toLocaleString()} units on hand`)}
        ${tile('Shop floor', t.retailCost)}
        ${wh() || t.warehouseCost ? tile('Warehouse', t.warehouseCost) : ''}
        ${tile('Selling value', t.retail, `Potential profit ${kes((t.retail || 0) - (t.retailCost || 0))}`)}
        ${t.expiredCost ? tile('Expired (not counted)', t.expiredCost) : ''}
      </div>
      ${t.zeroCostItems ? `<div class="card" style="margin-bottom:var(--space-4);border-left:4px solid var(--color-warning, #d97706);padding:var(--space-3) var(--space-4)"><span class="text-sm"><strong>${t.zeroCostItems}</strong> product${t.zeroCostItems === 1 ? '' : 's'} in stock ha${t.zeroCostItems === 1 ? 's' : 've'} no cost price, so ${t.zeroCostItems === 1 ? 'it is' : 'they are'} valued at 0 (e.g. ${(data.zeroCostList || []).slice(0, 3).map((z) => esc(z.name)).join(', ')}). Set the cost price or receive them through a purchase to correct the stock value.</span></div>` : ''}`;
    } catch { el.innerHTML = ''; }
  }

  async function renderActiveView() {
    window.Permissions.applyPermissionGates(contentEl, window.AppShell.getUser());
    loadStockValue();
    renderToolbar();
    if (ioActive() && !['stock', 'lowstock'].includes(state.view)) {
      document.getElementById('pagination').innerHTML = '';
      document.getElementById('view-body').innerHTML = window.UI.emptyStateHtml({ icon: 'alert', title: 'This tab needs internet', message: 'Offline you can view stock, see low / out of stock items, and receive or adjust stock from the "Stock levels" and "Low stock" tabs.' });
      return;
    }
    if (state.view === 'overview') return renderOverview();
    if (state.view === 'stock') return renderStockLevels();
    if (state.view === 'warehouse') return renderWarehouseStock();
    if (state.view === 'lowstock') return renderLowStock();
    if (state.view === 'movements') return renderMovements();
    if (state.view === 'suspect') return renderSuspected();
    if (state.view === 'transfers') return renderTransfers();
    if (state.view === 'locmoves') return renderLocationMoves();
    if (state.view === 'preturns') return renderPurchaseReturns();
  }

  /* ------------------------------------------------------------------ *
   * Purchase returns: send goods from a RECEIVED purchase back to the supplier (stock out + supplier balance down).
   * The wizard and the list live in js/pages/purchase-returns.js.
   * ------------------------------------------------------------------ */
  let returnsList = null;
  function renderPurchaseReturns() {
    document.getElementById('pagination').innerHTML = '';
    const body = document.getElementById('view-body');
    if (!window.PurchaseReturns) { body.innerHTML = window.UI.emptyStateHtml({ icon: 'alert', title: 'Purchase returns did not load', message: 'Refresh the page and try again.' }); return; }
    returnsList = window.PurchaseReturns.renderList(body);
  }
  function openReturnPurchase() {
    if (!window.PurchaseReturns) return window.UI.toast.error('Purchase returns did not load. Refresh the page.');
    window.PurchaseReturns.openWizard({
      onDone: () => { if (state.view === 'preturns' && returnsList) returnsList.reload(); else renderActiveView(); },
    });
  }

  /** "x" inside a search bar: shows while there is something to clear, one click resets the box (and any filters via onClear). */
  function attachSearchClear(input, opts) {
    opts = opts || {};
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
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); input.value = ''; opts.onClear && opts.onClear(); sync(); input.focus(); });
    setTimeout(sync, 0); // after the camera icon is attached
  }

  function renderToolbar() {
    const toolbar = document.getElementById('view-toolbar');
    const searchable = ['stock', 'warehouse', 'overview'].includes(state.view);
    if (searchable) {
      toolbar.innerHTML = `
        <div class="toolbar-search input-group">
          <span class="input-group-icon">${window.Icons.get('search')}</span>
          <input class="input" id="search-input" type="text" placeholder="Search by product name, SKU or barcode" value="${esc(state.search)}" />
        </div>
        ${state.view === 'overview' ? `<span style="flex:1"></span><button class="btn btn-secondary btn-sm" id="reconcile-btn" type="button">${window.Icons.get('check')} Check books</button>` : ''}
      `;
      const runSearch = () => {
        if (state.view === 'stock') renderStockLevels();
        else if (state.view === 'warehouse') renderWarehouseStock();
        else renderOverview();
      };
      const searchInput = document.getElementById('search-input');
      const resetAll = () => {
        state.search = ''; state.productId = ''; state.productName = ''; state.location = ''; state.page = 1;
        try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ }
        runSearch();
      };
      searchInput.addEventListener('input', window.UI.debounce((e) => {
        state.search = e.target.value.trim();
        state.page = 1;
        runSearch();
      }));
      // Camera icon INSIDE the search bar (same scanner as the Add product window): scan a barcode, the stock list filters to it.
      if (window.BarcodeGuard) {
        window.BarcodeGuard.attachSearchScan(searchInput, {
          title: 'Scan product barcode',
          onCode: (code) => {
            searchInput.value = code; state.search = code; state.page = 1; if (searchInput._syncClear) searchInput._syncClear();
            runSearch();
            window.BarcodeGuard.check(code).then((r) => {
              if (r.unknown) return;
              if (r.exists) window.UI.toast.success(`Barcode ${code}: ${r.name || 'product found'}`);
              else window.UI.toast.info(`No product has barcode ${code}. Add it on the Products or Sales page.`);
            }).catch(() => {});
          },
        });
      }
      attachSearchClear(searchInput, { active: () => !!(state.search || state.productId), onClear: resetAll });
      document.getElementById('reconcile-btn')?.addEventListener('click', openReconcileModal);
    } else if (state.view === 'movements') {
      const mv = state.mv;
      const types = ['SALE', 'PURCHASE', 'RETURN', 'REFUND', 'PURCHASE_RETURN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'TRANSFER_IN', 'TRANSFER_OUT', 'DAMAGE', 'EXPIRED', 'LOST', 'OPENING_STOCK'];
      toolbar.innerHTML = `
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;width:100%">
          <div class="toolbar-search input-group" style="min-width:210px;flex:1 1 210px">
            <span class="input-group-icon">${window.Icons.get('search')}</span>
            <input class="input" id="mv-search" type="text" placeholder="Product name, SKU or barcode" value="${esc(mv.search)}" />
          </div>
          <select class="select" id="mv-category" style="max-width:190px"><option value="">All categories</option></select>
          <select class="select" id="mv-type" style="max-width:170px">
            <option value="">All movement types</option>
            ${types.map((t) => `<option value="${t}" ${mv.type === t ? 'selected' : ''}>${t.replace(/_/g, ' ')}</option>`).join('')}
          </select>
          ${wh() ? `<select class="select" id="loc-filter" style="max-width:170px">
            <option value="">Retail + warehouse</option>
            <option value="RETAIL" ${state.location === 'RETAIL' ? 'selected' : ''}>Retail only</option>
            <option value="WAREHOUSE" ${state.location === 'WAREHOUSE' ? 'selected' : ''}>Warehouse only</option>
          </select>` : ''}
          <label class="text-sm text-secondary" style="display:flex;flex-direction:column;gap:2px">From<input class="input" type="date" id="mv-from" value="${esc(mv.from)}" /></label>
          <label class="text-sm text-secondary" style="display:flex;flex-direction:column;gap:2px">To<input class="input" type="date" id="mv-to" value="${esc(mv.to)}" /></label>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn btn-secondary btn-sm" data-mv-range="0">Today</button>
            <button type="button" class="btn btn-secondary btn-sm" data-mv-range="7">7 days</button>
            <button type="button" class="btn btn-secondary btn-sm" data-mv-range="30">30 days</button>
            <button type="button" class="btn btn-secondary btn-sm" id="mv-clear">Clear filters</button>
          </div>
        </div>
        ${state.productId ? `<div style="margin-top:8px;display:inline-flex;gap:8px;align-items:center;padding:4px 10px;background:#e8f1ff;border:1px solid #9ec1ff;border-radius:999px;color:#0b3d91;font-size:13px">Product: <strong>${esc(state.productName || 'selected product')}</strong><button type="button" id="mv-clear-product" class="btn btn-secondary btn-sm" style="padding:0 8px">×</button></div>` : ''}`;

      // categories (loaded once, then cached)
      loadMovementCategories().then((cats) => {
        const sel = document.getElementById('mv-category');
        if (!sel) return;
        sel.innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option value="${esc(c._id)}" ${mv.categoryId === c._id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
      });

      const reload = () => { state.page = 1; renderMovements(); const i = document.getElementById('mv-search'); if (i && i._syncClear) i._syncClear(); };
      const clearAllMv = () => {
        state.mv = { search: '', categoryId: '', type: '', from: '', to: '' }; state.location = ''; state.productId = ''; state.productName = '';
        try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ }
        renderToolbar(); state.page = 1; renderMovements();
      };
      attachSearchClear(document.getElementById('mv-search'), {
        active: () => !!(mv.categoryId || mv.type || mv.from || mv.to || state.location || state.productId),
        onClear: clearAllMv,
      });
      document.getElementById('mv-search').addEventListener('input', window.UI.debounce((e) => { mv.search = e.target.value.trim(); reload(); }));
      document.getElementById('mv-category').addEventListener('change', (e) => { mv.categoryId = e.target.value; reload(); });
      document.getElementById('mv-type').addEventListener('change', (e) => { mv.type = e.target.value; reload(); });
      document.getElementById('loc-filter')?.addEventListener('change', (e) => { state.location = e.target.value; reload(); });
      document.getElementById('mv-from').addEventListener('change', (e) => { mv.from = e.target.value; reload(); });
      document.getElementById('mv-to').addEventListener('change', (e) => { mv.to = e.target.value; reload(); });
      const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      toolbar.querySelectorAll('[data-mv-range]').forEach((btn) => btn.addEventListener('click', () => {
        const days = Number(btn.dataset.mvRange);
        const start = new Date(); start.setDate(start.getDate() - days);
        mv.from = ymd(start); mv.to = ymd(new Date());
        document.getElementById('mv-from').value = mv.from; document.getElementById('mv-to').value = mv.to;
        reload();
      }));
      document.getElementById('mv-clear').addEventListener('click', () => {
        state.mv = { search: '', categoryId: '', type: '', from: '', to: '' }; state.location = ''; state.productId = ''; state.productName = '';
        try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ }
        renderToolbar(); state.page = 1; renderMovements();
      });
      document.getElementById('mv-clear-product')?.addEventListener('click', () => {
        state.productId = ''; state.productName = '';
        try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ }
        renderToolbar(); state.page = 1; renderMovements();
      });
    } else if (state.view === 'suspect') {
      const sus = state.sus;
      toolbar.innerHTML = `
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;width:100%">
          <label class="text-sm text-secondary" style="display:flex;flex-direction:column;gap:2px">Flag quantities above<input class="input" id="sus-threshold" type="number" min="1" step="1" inputmode="numeric" value="${esc(sus.threshold)}" style="width:150px" /></label>
          <label class="text-sm text-secondary" style="display:flex;flex-direction:column;gap:2px">Received in<select class="select" id="sus-days" style="min-width:150px">
            ${[[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [180, 'Last 6 months'], [365, 'Last year']].map(([d, l]) => `<option value="${d}" ${Number(sus.days) === d ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <button type="button" class="btn btn-primary btn-sm" id="sus-scan">Scan again</button>
        </div>`;
      document.getElementById('sus-threshold').addEventListener('change', (e) => {
        const v = Math.floor(Number(e.target.value));
        sus.threshold = v >= 1 ? v : 10000; e.target.value = sus.threshold;
        try { localStorage.setItem('pos.inv.suspectThreshold', String(sus.threshold)); } catch { /* ignore */ }
        renderSuspected();
      });
      document.getElementById('sus-days').addEventListener('change', (e) => { sus.days = Number(e.target.value) || 90; renderSuspected(); });
      document.getElementById('sus-scan').addEventListener('click', () => { sus.force = true; renderSuspected(); });
    } else {
      toolbar.innerHTML = '';
    }
  }

  /* ------------------------------------------------------------------ *
   * Stock levels
   * ------------------------------------------------------------------ */
  function renderStockLevels() { return renderStockTable('/inventory', 'No stock recorded yet', 'Receive stock to start tracking inventory for this branch.'); }

  /** Warehouse stock of the active branch (same columns as the retail list). */
  function renderWarehouseStock() {
    return renderStockTable('/warehouse', 'No warehouse stock yet', 'Receive stock into the warehouse (Receive stock or a purchase), or move it over from retail.');
  }

  async function renderStockTable(endpoint, emptyTitle, emptyMessage) {
    const body = document.getElementById('view-body');
    body.innerHTML = tableShell(['Product', 'SKU', 'On hand', 'Reserved', 'Available', 'Status', 'Actions'], 7, 4);

    const branchId = window.AppShell.getActiveBranchId() || (ioActive() ? 'offline' : '');
    if (!branchId) {
      body.innerHTML = window.UI.emptyStateHtml({ icon: 'branches', title: 'No branch selected' });
      return;
    }

    try {
      const focused = !!state.productId;
      const params = { branchId, page: focused ? 1 : state.page, limit: focused ? 100 : state.limit, search: state.search };
      const ckey = `pos.inv.page.v1:${endpoint}|${branchId}|${params.page}|${params.limit}|${params.search}`;
      const paint = (data, servedOffline) => {
      if (servedOffline) body.insertAdjacentHTML('afterbegin', IO().bannerHtml());
      const location = endpoint === '/warehouse' ? 'WAREHOUSE' : 'RETAIL';
      if (focused) data.items = data.items.filter((r) => String((r.productId && r.productId._id) || r.productId) === String(state.productId));
      const tbody = body.querySelector('tbody');
      if (focused) {
        body.insertAdjacentHTML('afterbegin', `<div style="padding:10px var(--space-6) 0"><span style="display:inline-flex;gap:8px;align-items:center;max-width:100%;padding:4px 6px 4px 12px;background:#e8f1ff;border:1px solid #9ec1ff;border-radius:999px;color:#0b3d91;font-size:13px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Stock for: <strong>${esc(state.productName || 'this product')}</strong></span>
          <button type="button" id="stock-show-all" title="Remove product filter" aria-label="Remove product filter" style="flex:none;width:22px;height:22px;padding:0;border:0;border-radius:50%;background:#cfe0ff;color:#0b3d91;font-size:16px;line-height:1;cursor:pointer">&times;</button></span></div>`);
        document.getElementById('stock-show-all').addEventListener('click', () => {
          state.productId = ''; state.productName = ''; state.search = ''; state.page = 1;
          try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ }
          renderToolbar(); renderStockTable(endpoint, emptyTitle, emptyMessage);
        });
        document.getElementById('pagination').innerHTML = '';
      }
      if (!data.items.length && focused) {
        tbody.innerHTML = `<tr><td colspan="7"><div style="padding:24px;text-align:center">
          <p class="text-secondary" style="margin-bottom:12px">No ${location === 'WAREHOUSE' ? 'warehouse' : 'shop'} stock is recorded for this product in this branch yet.</p>
          <button type="button" class="btn btn-primary btn-sm" data-stock-action="receive" data-pid="${esc(state.productId)}" data-vid="" data-loc="${location}" data-requires-permission="inventory.receive">${window.Icons.get('plus')} Receive stock</button></div></td></tr>`;
      } else if (!data.items.length) {
        tbody.innerHTML = `<tr><td colspan="7">${window.UI.emptyStateHtml({ icon: 'inventory', title: emptyTitle, message: emptyMessage })}</td></tr>`;
      } else {
        tbody.innerHTML = data.items.map((row) => {
          const available = row.availableQuantity != null ? row.availableQuantity : row.quantity - row.reservedQuantity;
          const low = row.quantity - row.reservedQuantity <= (row.lowStockThreshold ?? 5);
          return `
            <tr>
              <td class="cell-primary">${window.UI.escapeHtml(row.productId?.name || 'Unknown product')}</td>
              <td class="text-sm">${window.UI.escapeHtml(row.productId?.sku || '—')}</td>
              <td>${row.quantity}</td>
              <td class="text-muted">${row.reservedQuantity}</td>
              <td>${available}</td>
              <td>${row.quantity <= 0 ? '<span class="badge badge-danger">Out of stock</span>' : low ? '<span class="badge badge-warning">Low</span>' : '<span class="badge badge-success">OK</span>'}</td>
              <td class="actions" style="white-space:nowrap">
                <button type="button" class="btn btn-secondary btn-sm" data-stock-action="receive" data-pid="${esc((row.productId && row.productId._id) || row.productId)}" data-vid="${esc((row.variantId && row.variantId._id) || row.variantId || '')}" data-loc="${location}" data-requires-permission="inventory.receive">Receive</button>
                <button type="button" class="btn btn-secondary btn-sm" data-stock-action="adjust" data-pid="${esc((row.productId && row.productId._id) || row.productId)}" data-vid="${esc((row.variantId && row.variantId._id) || row.variantId || '')}" data-loc="${location}" data-requires-permission="inventory.adjust">Adjust</button>
                <button type="button" class="btn btn-secondary btn-sm" data-stock-action="batches" data-pid="${esc((row.productId && row.productId._id) || row.productId)}" data-vid="${esc((row.variantId && row.variantId._id) || row.variantId || '')}" data-loc="${location}" data-requires-permission="batches.view">Batches</button>
              </td>
            </tr>
          `;
        }).join('');
      }
      if (!focused) window.UI.renderPagination(document.getElementById('pagination'), data, (p) => { state.page = p; renderStockTable(endpoint, emptyTitle, emptyMessage); });
      window.Permissions.applyPermissionGates(body, window.AppShell.getUser());
      body.querySelectorAll('[data-stock-action]').forEach((btn) => btn.addEventListener('click', () => openStockAction(btn)));
      };
      // Show the last list seen on this device at once, then swap in the fresh one (no waiting on the server).
      let painted = false;
      if (!focused && !ioActive()) {
        try { const c = JSON.parse(localStorage.getItem(ckey) || 'null'); if (c && c.data && Array.isArray(c.data.items) && c.data.items.length && Date.now() - (Number(c.at) || 0) < 120000) { paint(c.data, false); painted = true; } } catch { /* no saved copy */ } // only a list seen in the last 2 minutes is shown first: an older one can show 'Out of stock' for stock received since
      }
      const { data, offline: servedOffline } = await fetchStockData(endpoint, params);
      if (!focused && !servedOffline) { try { localStorage.setItem(ckey, JSON.stringify({ at: Date.now(), data })); } catch { /* storage full */ } }
      paint(data, servedOffline);
    } catch (err) {
      body.innerHTML = window.UI.emptyStateHtml({ icon: 'alert', title: 'Could not load inventory', message: err.message });
    }
  }

  /* ------------------------------------------------------------------ *
   * All stock (warehouse + retail "books" view)
   * ------------------------------------------------------------------ */
  async function renderOverview() {
    const body = document.getElementById('view-body');
    body.innerHTML = tableShell(['Product', 'SKU', 'Retail', 'Warehouse', 'Total'], 5, 4);
    const branchId = window.AppShell.getActiveBranchId();
    if (!branchId) { body.innerHTML = window.UI.emptyStateHtml({ icon: 'branches', title: 'No branch selected' }); return; }
    try {
      const { data } = await window.Api.get('/warehouse/overview', { branchId, page: state.page, limit: state.limit, search: state.search });
      data.items.forEach((r) => { if (r.name) productNames[r.productId] = r.name; });
      const t = data.totals || {};
      const tiles = `
        <div class="mk-kv" style="padding: var(--space-4) var(--space-6) 0">
          <div><dt>Retail units</dt><dd>${t.retailUnits ?? 0}</dd></div>
          <div><dt>Warehouse units</dt><dd>${t.warehouseUnits ?? 0}</dd></div>
          <div><dt>Retail value (at cost)</dt><dd>${kes(t.retailCostValue)}</dd></div>
          <div><dt>Warehouse value (at cost)</dt><dd>${kes(t.warehouseCostValue)}</dd></div>
        </div>`;
      const rows = data.items.length ? data.items.map((r) => `
        <tr>
          <td class="cell-primary">${esc(r.name || 'Unknown product')}${r.variantId ? ' <span class="badge badge-neutral">variant</span>' : ''}</td>
          <td class="text-sm">${esc(r.sku || '—')}</td>
          <td>${r.retailQuantity}</td>
          <td>${r.warehouseQuantity}</td>
          <td><strong>${r.totalQuantity}</strong></td>
        </tr>`).join('')
        : `<tr><td colspan="5">${window.UI.emptyStateHtml({ icon: 'inventory', title: 'No stock recorded yet', message: 'Receive stock into the warehouse or retail to see it here.' })}</td></tr>`;
      body.innerHTML = `${tiles}
        <div class="table-wrap" style="border:none; border-radius:0">
          <table class="table"><thead><tr><th>Product</th><th>SKU</th><th>Retail</th><th>Warehouse</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
        </div>`;
      window.UI.renderPagination(document.getElementById('pagination'), data, (p) => { state.page = p; renderOverview(); });
    } catch (err) {
      body.innerHTML = window.UI.emptyStateHtml({ icon: 'alert', title: 'Could not load stock overview', message: err.message });
    }
  }

  /** Does the movement history agree with the stock rows? */
  async function openReconcileModal() {
    const branchId = window.AppShell.getActiveBranchId();
    if (!branchId) return window.UI.toast.error('Select a branch first');
    const modal = window.UI.openModal({ title: 'Check books', maxWidth: '640px', bodyHtml: `<div id="rc-body">${window.UI.skeletonRows(1, 3)}</div>`, footerHtml: '<button class="btn btn-secondary" data-action="close">Close</button>' });
    modal.querySelector('[data-action="close"]').addEventListener('click', window.UI.closeModal);
    try {
      const { data } = await window.Api.get('/warehouse/reconcile', { branchId });
      if (!data.ok) {
        try {
          const ov = await window.Api.get('/warehouse/overview', { branchId, page: 1, limit: 100 });
          ov.data.items.forEach((r) => { if (r.name) productNames[r.productId] = r.name; });
        } catch { /* ids are shown instead */ }
      }
      modal.querySelector('#rc-body').innerHTML = data.ok
        ? window.UI.emptyStateHtml({ icon: 'check', title: 'Books agree', message: 'The movement history matches the stock on hand, in the shop and in the warehouse.' })
        : `<p class="text-sm text-secondary" style="margin-bottom:var(--space-3)">${data.differences.length} difference${data.differences.length === 1 ? '' : 's'} found. Stock that was entered before movement history existed shows up here.</p>
           <div class="table-wrap"><table class="table"><thead><tr><th>Product</th><th>Where</th><th>History says</th><th>Stock says</th><th>Difference</th></tr></thead><tbody>
           ${data.differences.map((d) => `<tr><td class="text-sm">${esc(productNames[d.productId] || String(d.productId).slice(-6))}</td><td>${locBadge(d.location)}</td><td>${d.ledger}</td><td>${d.stock}</td><td style="color:${d.difference > 0 ? 'var(--color-success)' : 'var(--color-danger)'}">${d.difference > 0 ? '+' : ''}${d.difference}</td></tr>`).join('')}
           </tbody></table></div>`;
    } catch (err) {
      modal.querySelector('#rc-body').innerHTML = window.UI.emptyStateHtml({ icon: 'alert', title: 'Could not run the check', message: err.message });
    }
  }

  /* ------------------------------------------------------------------ *
   * Low stock
   * ------------------------------------------------------------------ */
  async function renderLowStock() {
    const body = document.getElementById('view-body');
    body.innerHTML = `<div style="padding: var(--space-6)">${window.UI.skeletonRows(1, 3)}</div>`;
    document.getElementById('pagination').innerHTML = '';

    const branchId = window.AppShell.getActiveBranchId();
    try {
      let lowOffline = ioActive();
      let data;
      if (lowOffline) data = await IO().lowStock();
      else {
        try { ({ data } = await window.Api.get('/inventory/low-stock', { branchId })); }
        catch (e) { if (IO() && IO().noteFailure(e)) { lowOffline = true; data = await IO().lowStock(); } else throw e; }
      }
      if (!data.lowStock.length && !data.outOfStock.length) {
        body.innerHTML = window.UI.emptyStateHtml({ icon: 'check', title: 'All stocked up', message: 'Nothing is low or out of stock right now.' });
        return;
      }
      body.innerHTML = `
        ${lowOffline ? IO().bannerHtml() : ''}
        <div style="padding: var(--space-4) var(--space-6) 0;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
          <button class="btn btn-secondary btn-sm" data-sr="out">Print / download out of stock</button>
          <button class="btn btn-secondary btn-sm" data-sr="low">Low stock</button>
          <button class="btn btn-primary btn-sm" data-sr="both">Both</button>
        </div>
        ${sectionTable('Out of stock', data.outOfStock, 'badge-danger')}
        ${sectionTable('Low stock', data.lowStock, 'badge-warning')}
      `;
      body.querySelectorAll('[data-sr]').forEach((b) => b.addEventListener('click', () => openStockReportModal(b.dataset.sr)));
    } catch (err) {
      body.innerHTML = window.UI.emptyStateHtml({ icon: 'alert', title: 'Could not load low stock alerts', message: err.message });
    }
  }

  /* ------------------------------------------------------------------ *
   * Print / download the low stock + out of stock list (works for either one, or both)
   * ------------------------------------------------------------------ */
  function openStockReportModal(initial) {
    const branchId = window.AppShell.getActiveBranchId();
    if (!branchId) return window.UI.toast.error('Select a branch first');
    const modal = window.UI.openModal({
      title: 'Print or download stock list',
      bodyHtml: `
        <div class="field"><label>What do you want in the list?</label>
          <div style="display:grid;gap:8px">
            ${[['both', 'Out of stock and low stock', 'Everything that needs restocking'], ['out', 'Out of stock only', 'Items with zero stock'], ['low', 'Low stock only', 'Items at or below their minimum level']].map(([v, t, d]) => `
              <label style="display:flex;gap:10px;align-items:flex-start;border:1.5px solid var(--color-border,#d1d5db);border-radius:10px;padding:10px 12px;cursor:pointer">
                <input type="radio" name="sr-what" value="${v}" ${v === (initial || 'both') ? 'checked' : ''} style="margin-top:3px"><span><strong>${t}</strong><br><span class="text-sm text-muted">${d}</span></span></label>`).join('')}
          </div></div>
        <p class="text-sm text-muted" id="sr-hint">The list is for the branch you are working in.</p>`,
      footerHtml: `
        <button class="btn btn-secondary" data-action="cancel">Cancel</button>
        <button class="btn btn-secondary" data-action="csv">Download (Excel)</button>
        <button class="btn btn-primary" data-action="print">${window.Icons.get('printer')} Print / Save PDF</button>`,
    });
    modal.querySelector('[data-action="cancel"]').addEventListener('click', window.UI.closeModal);
    const load = async (btn, fn) => {
      const what = modal.querySelector('[name="sr-what"]:checked').value;
      window.UI.setButtonLoading(btn, true, 'Preparing…');
      try {
        const data = ioActive() ? await IO().lowStock() : (await window.Api.get('/inventory/low-stock', { branchId })).data;
        const mk = (r, status) => ({
          name: r.productId?.name || 'Unknown product', sku: r.productId?.sku || '', branch: r.branchId?.name || '',
          qty: Number(r.quantity) || 0, reserved: Number(r.reservedQuantity) || 0, min: r.lowStockThreshold ?? 5, status,
        });
        const out = (data.outOfStock || []).map((r) => mk(r, 'Out of stock'));
        const low = (data.lowStock || []).map((r) => mk(r, 'Low stock'));
        const rows = what === 'out' ? out : what === 'low' ? low : [...out, ...low];
        if (!rows.length) { window.UI.toast.success(what === 'out' ? 'Nothing is out of stock right now.' : what === 'low' ? 'Nothing is low on stock right now.' : 'Nothing is low or out of stock right now.'); return; }
        rows.sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'Out of stock' ? -1 : 1));
        fn(rows, what);
      } catch (err) { window.UI.toast.error(err.message); } finally { window.UI.setButtonLoading(btn, false); }
    };
    const titleOf = (what) => (what === 'out' ? 'Out of stock list' : what === 'low' ? 'Low stock list' : 'Low stock and out of stock list');
    const meta = () => {
      const prof = (window.AppShell.getBusinessProfile && window.AppShell.getBusinessProfile()) || {};
      const user = window.AppShell.getUser && window.AppShell.getUser();
      return { biz: prof.name || prof.businessName || (user && user.businessName) || '', when: new Date().toLocaleString() };
    };
    modal.querySelector('[data-action="csv"]').addEventListener('click', (e) => load(e.currentTarget, (rows, what) => {
      const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const m = meta();
      const lines = [[titleOf(what)], [m.biz], [`Printed ${m.when}`], [], ['Product', 'SKU', 'Branch', 'In stock', 'Reserved', 'Minimum level', 'Status', 'Suggested reorder']]
        .map((r) => r.map(q).join(','));
      rows.forEach((r) => lines.push([r.name, r.sku, r.branch, r.qty, r.reserved, r.min, r.status, Math.max(0, r.min * 2 - r.qty)].map(q).join(',')));
      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `${what === 'out' ? 'out-of-stock' : what === 'low' ? 'low-stock' : 'low-and-out-of-stock'}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      window.UI.toast.success('List downloaded');
    }));
    modal.querySelector('[data-action="print"]').addEventListener('click', (e) => load(e.currentTarget, (rows, what) => {
      const m = meta(); const nOut = rows.filter((r) => r.status === 'Out of stock').length; const nLow = rows.length - nOut;
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(titleOf(what))}</title><style>
        body{font-family:Segoe UI,Arial,sans-serif;color:#0f172a;margin:24px}h1{font-size:20px;margin:0}p{margin:4px 0;color:#475569;font-size:12px}
        .chips{margin:10px 0 14px;font-size:12px}.chips b{padding:3px 10px;border-radius:999px;margin-right:6px}.o{background:#fee2e2;color:#b91c1c}.l{background:#fef3c7;color:#92400e}
        table{width:100%;border-collapse:collapse;font-size:12.5px}th{text-align:left;background:#f1f5f9;padding:8px;border-bottom:2px solid #cbd5e1;font-size:11px;text-transform:uppercase;letter-spacing:.04em}
        td{padding:7px 8px;border-bottom:1px solid #e2e8f0}td.n,th.n{text-align:right}tr{page-break-inside:avoid}.s-o{color:#b91c1c;font-weight:700}.s-l{color:#b45309;font-weight:700}
        @media print{body{margin:10mm}}</style></head><body>
        <h1>${esc(titleOf(what))}</h1><p>${esc(m.biz)} &middot; Printed ${esc(m.when)}</p>
        <div class="chips">${what !== 'low' ? `<b class="o">${nOut} out of stock</b>` : ''}${what !== 'out' ? `<b class="l">${nLow} low stock</b>` : ''}</div>
        <table><thead><tr><th>#</th><th>Product</th><th>SKU</th><th>Branch</th><th class="n">In stock</th><th class="n">Min. level</th><th class="n">Suggested reorder</th><th>Status</th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(r.sku)}</td><td>${esc(r.branch)}</td><td class="n">${r.qty}</td><td class="n">${r.min}</td><td class="n">${Math.max(0, r.min * 2 - r.qty)}</td><td class="${r.status === 'Out of stock' ? 's-o' : 's-l'}">${r.status}</td></tr>`).join('')}
        </tbody></table></body></html>`;
      const fr = document.createElement('iframe');
      fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
      document.body.appendChild(fr);
      fr.contentDocument.open(); fr.contentDocument.write(html); fr.contentDocument.close();
      setTimeout(() => { fr.contentWindow.focus(); fr.contentWindow.print(); setTimeout(() => fr.remove(), 60000); }, 300);
    }));
  }

  function sectionTable(title, rows, badgeClass) {
    if (!rows.length) return '';
    return `
      <div style="padding: var(--space-4) var(--space-6) 0">
        <h3 class="text-sm font-semibold" style="margin-bottom: var(--space-2)">${title} <span class="badge ${badgeClass}">${rows.length}</span></h3>
      </div>
      <div class="table-wrap" style="border:none; border-radius:0">
        <table class="table">
          <tbody>
            ${rows.map((r) => `
              <tr>
                <td class="cell-primary">${window.UI.escapeHtml(r.productId?.name || 'Unknown product')}</td>
                <td class="text-sm text-muted">${window.UI.escapeHtml(r.branchId?.name || '')}</td>
                <td>${r.quantity} in stock</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ *
   * Movements
   * ------------------------------------------------------------------ */
  let movementCategories = null;
  async function loadMovementCategories() {
    if (movementCategories) return movementCategories;
    try { const { data } = await window.Api.get('/categories'); movementCategories = data.categories || []; } catch { movementCategories = []; }
    return movementCategories;
  }

  /** Filters of the Movements tab as API parameters. The date range covers whole days in the user's own time zone. */
  function movementParams(branchId) {
    const mv = state.mv;
    const p = { branchId, page: state.page, limit: state.limit };
    if (wh() && state.location) p.location = state.location;
    if (state.productId) p.productId = state.productId;
    if (mv.search) p.search = mv.search;
    if (mv.categoryId) p.categoryId = mv.categoryId;
    if (mv.type) p.type = mv.type;
    if (mv.from) p.from = new Date(`${mv.from}T00:00:00`).toISOString();
    if (mv.to) p.to = new Date(`${mv.to}T23:59:59.999`).toISOString();
    return p;
  }

  async function renderMovements() {
    const body = document.getElementById('view-body');
    const showLoc = wh();
    const cols = showLoc ? 9 : 8;
    body.innerHTML = tableShell(showLoc ? ['Date', 'Product', 'Where', 'Type', 'Qty', 'Batch', 'Balance', 'Details', 'By'] : ['Date', 'Product', 'Type', 'Qty', 'Batch', 'Balance', 'Details', 'By'], cols, 6);

    const branchId = window.AppShell.getActiveBranchId();
    const ticket = (renderMovements.ticket = (renderMovements.ticket || 0) + 1); // a slower, older answer must never overwrite a newer filter
    try {
      const { data } = await window.Api.get('/inventory/movements', movementParams(branchId));
      if (ticket !== renderMovements.ticket) return;
      const tbody = body.querySelector('tbody');
      const sm = data.summary || { count: data.total, unitsIn: 0, unitsOut: 0, net: 0 };
      const fmt = (n) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString();
      body.insertAdjacentHTML('afterbegin', `
        <div class="mk-kv" style="padding: var(--space-4) var(--space-6) 0">
          <div><dt>Movements found</dt><dd>${fmt(sm.count)}</dd></div>
          <div><dt>Units in</dt><dd style="color:var(--color-success)">+${fmt(sm.unitsIn)}</dd></div>
          <div><dt>Units out</dt><dd style="color:var(--color-danger)">−${fmt(sm.unitsOut)}</dd></div>
          <div><dt>Net change</dt><dd>${sm.net > 0 ? '+' : ''}${fmt(sm.net)}</dd></div>
        </div>`);
      if (!data.items.length) {
        tbody.innerHTML = `<tr><td colspan="${cols}">${window.UI.emptyStateHtml({ icon: 'inventory', title: 'No movements found', message: 'Try a different product, category or date range.' })}</td></tr>`;
      } else {
        tbody.innerHTML = data.items.map((m) => `
          <tr${isAbnormalMove(m) ? ' style="background:rgba(220,38,38,.07)"' : ''}>
            <td class="text-sm">${window.UI.formatDateTime(m.createdAt)}</td>
            <td class="text-sm">${m.productId && m.productId._id ? `<button type="button" class="mv-pick" data-pid="${esc(m.productId._id)}" data-pname="${esc(m.productId.name || '')}" title="Show movements for this product only" style="all:unset;cursor:pointer;color:var(--color-primary,#ff6600);font-weight:500;text-decoration:underline dotted;text-underline-offset:3px">${window.UI.escapeHtml(m.productId.name || '—')}</button>` : window.UI.escapeHtml(m.productId?.name || '—')}</td>
            ${showLoc ? `<td>${locBadge(m.location)}${m.location === 'WAREHOUSE' && m.warehouseId?.name ? `<div class="text-sm text-muted">${esc(m.warehouseId.name)}</div>` : ''}</td>` : ''}
            <td><span class="badge badge-neutral">${esc(String(m.type).replace(/_/g, ' '))}</span></td>
            <td class="text-sm" style="color: ${m.quantity > 0 ? 'var(--color-success)' : 'var(--color-danger)'}">${m.quantity > 0 ? '+' : ''}${Number(m.quantity).toLocaleString()}${isAbnormalMove(m) ? ' <span class="badge badge-danger" title="Unusually large quantity. See the Suspected stock tab.">&#9888; abnormal</span>' : ''}</td>
            <td class="text-sm" data-mv-batch="${esc(m._id)}">${batchOfMove(m) ? `<span class="badge badge-neutral">${esc(batchOfMove(m))}</span>` : '<span class="text-muted">—</span>'}</td>
            <td class="text-sm">${Number(m.newStock).toLocaleString()}</td>
            <td class="text-sm text-muted" style="max-width:260px">${esc(m.reason || '—')}</td>
            <td class="text-sm text-muted">${window.UI.escapeHtml(m.performedBy?.name || 'System')}</td>
          </tr>
        `).join('');
      }
      fillBatchCells(tbody, data.items, ticket);
      tbody.querySelectorAll('.mv-pick').forEach((b) => b.addEventListener('click', () => {
        state.productId = b.dataset.pid; state.productName = b.dataset.pname || '';
        renderToolbar(); state.page = 1; renderMovements();
        try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* ignore */ }
      }));
      window.UI.renderPagination(document.getElementById('pagination'), data, (p) => { state.page = p; renderMovements(); });
    } catch (err) {
      if (ticket !== renderMovements.ticket) return;
      body.innerHTML = window.UI.emptyStateHtml({ icon: 'alert', title: 'Could not load movements', message: err.message });
    }
  }

  /* ------------------------------------------------------------------ *
   * Abnormal quantities + batches (Movements and the Suspected stock tab)
   * A stock movement has a quantity and (for stock that came in through a batch) a batch. The batch is read from the movement note
   * ("Batch: LOT-1") or, when the product tracks batches, from the batch record created at the same moment.
   * ------------------------------------------------------------------ */
  const BIG_QTY = 10000;
  const HARD_QTY = 1000000;
  const IN_TYPES = ['PURCHASE', 'ADJUSTMENT_IN', 'OPENING_STOCK', 'TRANSFER_IN'];
  const isAbnormalMove = (m) => Number(m.quantity) > BIG_QTY;
  function batchFromReason(reason) {
    const m = /Batch:?\s+([^·\[\]]+?)\s*(?:·|\[|$)/i.exec(String(reason || ''));
    return m ? m[1].trim() : '';
  }
  const batchOfMove = (m) => (m && m._batch) || batchFromReason(m && m.reason);
  const batchCache = new Map(); // `${branchId}|${productId}` -> Promise<batches[]>
  /** The newest batch number of a product: from its batch records, else from the newest stock-in note ("Batch: X"). null = could not look it up, '' = none yet. */
  async function latestBatchOf(product, variant, branchId) {
    const pid = product && product._id; if (!pid) return null;
    let reached = false;
    try {
      const { data } = await window.Api.get('/batches', { branchId, productId: pid, limit: 100 }, { fresh: true });
      reached = true;
      const items = (data.items || []).filter((b) => !variant || !b.variantId || String(b.variantId) === String(variant._id));
      items.sort((a, b) => new Date(b.receivedAt || b.createdAt) - new Date(a.receivedAt || a.createdAt));
      if (items.length && items[0].batchNumber) return String(items[0].batchNumber);
    } catch { /* no permission / offline: try the movement notes */ }
    try {
      const { data } = await window.Api.get('/inventory/movements', { branchId, productId: pid, limit: 50 }, { fresh: true });
      reached = true;
      for (const m of data.items || []) {
        if (!(Number(m.quantity) > 0)) continue;
        const r = /Batch:?\s+([^·\[\]]+?)\s*(?:·|\[|$)/i.exec(String(m.reason || ''));
        if (r && r[1].trim()) return r[1].trim();
      }
    } catch { /* ignore */ }
    return reached ? '' : null;
  }

  function batchesOf(branchId, productId) {
    const k = `${branchId}|${productId}`;
    if (!batchCache.has(k)) batchCache.set(k, window.Api.get('/batches', { branchId, productId, limit: 100 }, { fresh: true }).then((r) => r.data.items || []).catch(() => []));
    return batchCache.get(k);
  }
  /** The batch record created when this stock came in (same product, same pool, within 10 minutes). '' when there is none. */
  async function batchRecordFor(m, branchId) {
    const pid = m.productId && (m.productId._id || m.productId);
    if (!pid) return '';
    const list = await batchesOf(branchId || m.branchId, pid);
    const at = new Date(m.createdAt).getTime();
    let best = null; let bestGap = 10 * 60 * 1000;
    list.forEach((b) => {
      if ((b.location || 'RETAIL') !== (m.location || 'RETAIL')) return;
      if (m.variantId && b.variantId && String(b.variantId) !== String(m.variantId && m.variantId._id || m.variantId)) return;
      const gap = Math.abs(new Date(b.receivedAt || b.createdAt).getTime() - at);
      if (gap <= bestGap) { best = b; bestGap = gap; }
    });
    return best ? best.batchNumber : '';
  }
  /** Fills the Batch cells of stock-in rows whose note has no batch (looks them up in the batch records, a few products at a time). */
  async function fillBatchCells(root, items, ticket) {
    const branchId = window.AppShell.getActiveBranchId();
    const todo = (items || []).filter((m) => m.quantity > 0 && IN_TYPES.includes(m.type) && !batchOfMove(m)).slice(0, 40);
    for (const m of todo) {
      if (ticket !== undefined && ticket !== renderMovements.ticket) return;
      try {
        const b = await batchRecordFor(m, branchId);
        if (!b) continue;
        m._batch = b;
        const cell = root.querySelector(`[data-mv-batch="${CSS && CSS.escape ? CSS.escape(String(m._id)) : m._id}"]`);
        if (cell) cell.innerHTML = `<span class="badge badge-neutral">${esc(b)}</span>`;
      } catch { /* no batch record: the cell stays empty */ }
    }
  }

  /* ------------------------------------------------------------------ *
   * Suspected stock: stock that came in with an abnormal quantity (above the limit, 10,000 by default), with the quantity,
   * the batch, the exact time, the branch / location and who received it. Also lists products whose stock on hand is above the limit.
   * ------------------------------------------------------------------ */
  async function pagedAll(path, params, maxPages, alive) {
    const first = (await window.Api.get(path, { ...params, page: 1, limit: 100 }, { fresh: true })).data;
    const items = [...(first.items || [])];
    const pages = Math.min(first.pages || 1, maxPages);
    for (let p = 2; p <= pages; p += 6) {
      if (!alive()) return { items, capped: false, aborted: true };
      const chunk = [];
      for (let k = p; k < p + 6 && k <= pages; k += 1) chunk.push(window.Api.get(path, { ...params, page: k, limit: 100 }, { fresh: true }).then((r) => r.data.items || []));
      (await Promise.all(chunk)).forEach((a) => items.push(...a));
    }
    return { items, capped: (first.pages || 1) > maxPages };
  }

  async function renderSuspected() {
    document.getElementById('pagination').innerHTML = '';
    const body = document.getElementById('view-body');
    const sus = state.sus; const T = sus.threshold;
    const branchId = window.AppShell.getActiveBranchId();
    const ticket = (renderSuspected.ticket = (renderSuspected.ticket || 0) + 1);
    const alive = () => ticket === renderSuspected.ticket && state.view === 'suspect';
    if (!branchId) { body.innerHTML = window.UI.emptyStateHtml({ icon: 'inventory', title: 'Select a branch', message: 'Pick a branch to look for abnormal stock.' }); return; }
    const fmt = (n) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString();
    body.innerHTML = `<div style="padding:var(--space-6)" class="text-sm text-secondary" id="sus-progress">Scanning stock received in the last ${esc(sus.days)} days for quantities above ${fmt(T)}…</div>`;
    try {
      const from = new Date(Date.now() - sus.days * 86400000).toISOString();
      const branches = await getBranches();
      const branchName = (id) => { const b = (branches || []).find((x) => String(x._id) === String(id)); return b ? b.name : ''; };
      // Fast path: the same scan seen in the last 5 minutes is shown at once ("Scan again" always fetches fresh data).
      const ckey = `pos.inv.susScan:${branchId}:${sus.days}:${T}`;
      let moves; let high; let neg; let capped; let failed; let fromCache = false;
      if (!sus.force) {
        try { const c = JSON.parse(sessionStorage.getItem(ckey) || 'null'); if (c && Date.now() - c.at < 300000) { ({ moves, high, neg, capped, failed } = c.d); fromCache = true; } } catch { /* no saved scan */ }
      }
      sus.force = false;
      if (!fromCache) {
        const prog = document.getElementById('sus-progress');
        if (prog) prog.textContent = `Scanning the latest stock records for quantities above ${fmt(T)}… (first scan can take a few seconds, the next one is instant)`;
        // limited page counts: the newest records are scanned first, so the view stays fast on big shops
        const [moveRes, stockRes] = await Promise.all([
          Promise.all(IN_TYPES.map((type) => pagedAll('/inventory/movements', { branchId, type, from }, 6, alive).catch(() => ({ items: [], failed: true })))),
          pagedAll('/inventory', { branchId }, 30, alive).catch(() => ({ items: [], failed: true })),
        ]);
        if (!alive()) return;
        moves = moveRes.flatMap((r) => r.items).filter((m) => Number(m.quantity) >= T).sort((a, b) => Number(b.quantity) - Number(a.quantity) || new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 300)
          .map((m) => ({ _id: m._id, productId: m.productId && typeof m.productId === 'object' ? { _id: m.productId._id, name: m.productId.name, sku: m.productId.sku } : m.productId, variantId: m.variantId && typeof m.variantId === 'object' ? { _id: m.variantId._id } : m.variantId, quantity: m.quantity, type: m.type, reason: m.reason, createdAt: m.createdAt, branchId: m.branchId, location: m.location, warehouseId: m.warehouseId && m.warehouseId.name ? { name: m.warehouseId.name } : undefined, performedBy: m.performedBy && m.performedBy.name ? { name: m.performedBy.name } : undefined, newStock: m.newStock }));
        const slim = (r) => ({ productId: r.productId && typeof r.productId === 'object' ? { _id: r.productId._id, name: r.productId.name, sku: r.productId.sku } : r.productId, variantId: r.variantId && typeof r.variantId === 'object' ? { _id: r.variantId._id } : r.variantId, quantity: r.quantity, updatedAt: r.updatedAt });
        high = stockRes.items.filter((r) => Number(r.quantity) >= T).sort((a, b) => Number(b.quantity) - Number(a.quantity)).slice(0, 300).map(slim);
        neg = stockRes.items.filter((r) => Number(r.quantity) < 0).sort((a, b) => Number(a.quantity) - Number(b.quantity)).slice(0, 300).map(slim);
        capped = moveRes.some((r) => r.capped) || !!stockRes.capped;
        failed = moveRes.some((r) => r.failed) || !!stockRes.failed;
        if (!failed) { try { sessionStorage.setItem(ckey, JSON.stringify({ at: Date.now(), d: { moves, high, neg, capped, failed } })); } catch { /* storage full: fine */ } }
      }
      const products = new Set([...neg.map((r) => String(r.productId && r.productId._id || r.productId)), ...moves.map((m) => String(m.productId && m.productId._id || m.productId)), ...high.map((r) => String(r.productId && r.productId._id || r.productId))]);
      const why = (m) => {
        const q = Number(m.quantity); const out = [];
        if (q >= HARD_QTY) out.push('<span class="badge badge-danger">Looks like a barcode typed as quantity</span>');
        else out.push(`<span class="badge badge-warning">Above ${fmt(T)}</span>`);
        if (/HIGH-QTY CONFIRMED/i.test(m.reason || '')) out.push('<span class="badge badge-neutral">Cashier confirmed it</span>');
        return out.join(' ');
      };
      const tile = (label, val, sub) => `<div class="card" style="flex:1;min-width:150px;padding:var(--space-3) var(--space-4)"><div class="text-sm text-secondary">${label}</div><div style="font-size:1.4rem;font-weight:700">${val}</div>${sub ? `<div class="text-sm text-muted">${sub}</div>` : ''}</div>`;
      const showLoc = wh();
      body.innerHTML = `
        <div style="padding:var(--space-4) var(--space-6) 0">
          <div style="display:flex;gap:var(--space-3);flex-wrap:wrap;margin-bottom:var(--space-4)">
            ${tile('Suspicious stock-in entries', fmt(moves.length), `quantity above ${fmt(T)}`)}
            ${tile('Products affected', fmt(products.size))}
            ${tile('Largest quantity', moves.length ? fmt(moves[0].quantity) : '0', moves.length ? esc(moves[0].productId?.name || '') : '')}
            ${tile('Products with NEGATIVE stock', `<span style="color:var(--color-danger)">${fmt(neg.length)}</span>`, 'sold or removed more than was recorded')}
            ${tile('Products with stock on hand above the limit', fmt(high.length))}
          </div>
          ${failed ? '<div class="card" style="border-left:4px solid var(--color-warning,#d97706);padding:var(--space-3) var(--space-4);margin-bottom:var(--space-3)"><span class="text-sm">Some stock records could not be loaded, so this list may be incomplete. Press <strong>Scan again</strong>.</span></div>' : ''}
          ${capped ? '<div class="card" style="border-left:4px solid var(--color-warning,#d97706);padding:var(--space-3) var(--space-4);margin-bottom:var(--space-3)"><span class="text-sm">The scan stopped at the most recent records. Choose a shorter period to be sure nothing is missed.</span></div>' : ''}
          <h4 style="margin:var(--space-2) 0">Products with negative stock</h4>
          <p class="text-sm text-secondary" style="margin:0 0 var(--space-3)">Stock below zero means more was sold or removed than was ever recorded as received. Check the movements, then correct it.</p>
          <div class="table-wrap" style="border:none;border-radius:0;margin-bottom:var(--space-4)"><table class="table"><thead><tr><th>Product</th><th>Stock now</th><th>Last changed</th><th></th></tr></thead>
            <tbody>${neg.length ? neg.map((r) => `<tr style="background:rgba(220,38,38,.06)">
              <td class="text-sm">${esc(r.productId?.name || '—')}${r.variantId ? ' <span class="text-muted">(variant)</span>' : ''}${r.productId?.sku ? `<div class="text-sm text-muted">${esc(r.productId.sku)}</div>` : ''}</td>
              <td class="text-sm" style="color:var(--color-danger);font-weight:700">${fmt(r.quantity)}</td>
              <td class="text-sm text-muted">${r.updatedAt ? window.UI.formatDateTime(r.updatedAt) : '—'}</td>
              <td style="white-space:nowrap"><button type="button" class="btn btn-secondary btn-sm mv-pick" data-pid="${esc(r.productId?._id || '')}" data-pname="${esc(r.productId?.name || '')}">See movements</button>
                <button type="button" class="btn btn-secondary btn-sm sus-fix" data-pid="${esc(r.productId?._id || '')}" data-vid="${esc(r.variantId?._id || r.variantId || '')}" data-loc="RETAIL">Correct stock</button></td>
            </tr>`).join('') : `<tr><td colspan="4"><span class="text-sm text-muted" style="padding:var(--space-3);display:block">No product has negative stock.</span></td></tr>`}</tbody></table></div>
          <h4 style="margin:var(--space-2) 0">Stock received with an abnormal quantity</h4>
          <p class="text-sm text-secondary" style="margin:0 0 var(--space-3)">Quantity, batch, exact time and place it was received. A quantity that looks like a barcode usually means a barcode was scanned or typed as the stock quantity: correct it with <strong>Correct stock</strong>.</p>
        </div>
        <div class="table-wrap" style="border:none;border-radius:0"><table class="table"><thead><tr>
          <th>Product</th><th>Quantity received</th><th>Type</th><th>Batch</th><th>Received on</th><th>${showLoc ? 'Branch / location' : 'Branch'}</th><th>Received by</th><th>Stock after</th><th>Why flagged</th><th></th></tr></thead>
          <tbody>${moves.length ? moves.map((m) => `<tr style="background:rgba(220,38,38,.06)">
            <td class="text-sm">${m.productId && m.productId._id ? `<button type="button" class="mv-pick" data-pid="${esc(m.productId._id)}" data-pname="${esc(m.productId.name || '')}" title="Show all movements of this product" style="all:unset;cursor:pointer;color:var(--color-primary,#ff6600);font-weight:500;text-decoration:underline dotted;text-underline-offset:3px">${esc(m.productId.name || '—')}</button>` : '—'}${m.productId && m.productId.sku ? `<div class="text-sm text-muted">${esc(m.productId.sku)}</div>` : ''}</td>
            <td class="text-sm" style="color:var(--color-danger);font-weight:700">+${fmt(m.quantity)}</td>
            <td><span class="badge badge-neutral">${esc(String(m.type).replace(/_/g, ' '))}</span></td>
            <td class="text-sm" data-mv-batch="${esc(m._id)}">${batchOfMove(m) ? `<span class="badge badge-neutral">${esc(batchOfMove(m))}</span>` : '<span class="text-muted">—</span>'}</td>
            <td class="text-sm">${window.UI.formatDateTime(m.createdAt)}</td>
            <td class="text-sm">${esc(branchName(m.branchId) || 'This branch')}<div>${locBadge(m.location)}${m.location === 'WAREHOUSE' && m.warehouseId?.name ? ` <span class="text-muted">${esc(m.warehouseId.name)}</span>` : ''}</div></td>
            <td class="text-sm text-muted">${esc(m.performedBy?.name || 'System')}</td>
            <td class="text-sm">${fmt(m.newStock)}</td>
            <td class="text-sm">${why(m)}<div class="text-muted" style="max-width:240px;margin-top:2px">${esc(m.reason || '')}</div></td>
            <td><button type="button" class="btn btn-secondary btn-sm sus-fix" data-pid="${esc(m.productId && m.productId._id || '')}" data-vid="${esc(m.variantId && m.variantId._id || m.variantId || '')}" data-loc="${esc(m.location || 'RETAIL')}">Correct stock</button></td>
          </tr>`).join('') : `<tr><td colspan="10">${window.UI.emptyStateHtml({ icon: 'check', title: 'No abnormal stock-in found', message: `Nothing above ${fmt(T)} was received in the last ${sus.days} days.` })}</td></tr>`}</tbody></table></div>
        <div style="padding:var(--space-4) var(--space-6) 0"><h4 style="margin:var(--space-2) 0">Products whose stock on hand is above ${fmt(T)}</h4></div>
        <div class="table-wrap" style="border:none;border-radius:0"><table class="table"><thead><tr><th>Product</th><th>Stock now</th><th>Last changed</th><th></th></tr></thead>
          <tbody>${high.length ? high.map((r) => `<tr>
            <td class="text-sm">${esc(r.productId?.name || '—')}${r.productId?.sku ? `<div class="text-sm text-muted">${esc(r.productId.sku)}</div>` : ''}</td>
            <td class="text-sm" style="color:var(--color-danger);font-weight:700">${fmt(r.quantity)}</td>
            <td class="text-sm text-muted">${r.updatedAt ? window.UI.formatDateTime(r.updatedAt) : '—'}</td>
            <td><button type="button" class="btn btn-secondary btn-sm mv-pick" data-pid="${esc(r.productId?._id || '')}" data-pname="${esc(r.productId?.name || '')}">See how it got there</button></td>
          </tr>`).join('') : `<tr><td colspan="4"><span class="text-sm text-muted" style="padding:var(--space-3);display:block">No product has more than ${fmt(T)} on hand.</span></td></tr>`}</tbody></table></div>`;

      body.querySelectorAll('.mv-pick').forEach((b) => b.addEventListener('click', () => {
        if (!b.dataset.pid) return;
        state.productId = b.dataset.pid; state.productName = b.dataset.pname || '';
        document.querySelectorAll('.tab-btn').forEach((x) => x.classList.toggle('active', x.dataset.view === 'movements'));
        state.view = 'movements'; state.page = 1; renderActiveView();
      }));
      body.querySelectorAll('.sus-fix').forEach((b) => b.addEventListener('click', async () => {
        if (!b.dataset.pid) return;
        window.UI.setButtonLoading(b, true, 'Opening…');
        try {
          const { data } = await window.Api.get(`/products/${b.dataset.pid}`, undefined, { fresh: true });
          const product = data.product;
          const variant = b.dataset.vid ? ((product.variants || []).find((v) => String(v._id) === String(b.dataset.vid)) || null) : null;
          openAdjustModal({ product, variant, location: b.dataset.loc });
        } catch (err) { window.UI.toast.error(err.message || 'Could not open the product'); }
        finally { window.UI.setButtonLoading(b, false); }
      }));
      // batch numbers that are not in the movement note come from the batch records
      (async () => {
        for (const m of moves.slice(0, 15)) {
          if (!alive()) return;
          if (batchOfMove(m)) continue;
          try {
            const bn = await batchRecordFor(m, branchId); if (!bn) continue; m._batch = bn;
            const cell = body.querySelector(`[data-mv-batch="${CSS && CSS.escape ? CSS.escape(String(m._id)) : m._id}"]`);
            if (cell) cell.innerHTML = `<span class="badge badge-neutral">${esc(bn)}</span>`;
          } catch { /* ignore */ }
        }
      })();
    } catch (err) {
      if (!alive()) return;
      body.innerHTML = window.UI.emptyStateHtml({ icon: 'alert', title: 'Could not scan the stock', message: err.message });
    }
  }

  /* ------------------------------------------------------------------ *
   * Transfers
   * ------------------------------------------------------------------ */
  const TRANSFER_BADGE = { REQUESTED: 'badge-warning', APPROVED: 'badge-info', IN_TRANSIT: 'badge-info', RECEIVED: 'badge-success', CANCELLED: 'badge-neutral' };
  const NEXT_ACTION = {
    REQUESTED: { label: 'Approve', endpoint: 'approve' },
    APPROVED: { label: 'Dispatch', endpoint: 'dispatch' },
    IN_TRANSIT: { label: 'Mark received', endpoint: 'receive' },
  };

  async function renderTransfers() {
    document.getElementById('pagination').innerHTML = '';
    const body = document.getElementById('view-body');
    body.innerHTML = tableShell(['Transfer', 'From', 'To', 'Items', 'Status', ''], 6, 4);

    try {
      const { data } = await window.Api.get('/transfers', { page: state.page, limit: state.limit });
      const tbody = body.querySelector('tbody');
      if (!data.items.length) {
        tbody.innerHTML = `<tr><td colspan="6">${window.UI.emptyStateHtml({ icon: 'branches', title: 'No transfers yet' })}</td></tr>`;
      } else {
        tbody.innerHTML = data.items.map((t) => {
          const next = NEXT_ACTION[t.status];
          return `
            <tr data-id="${t._id}">
              <td class="cell-primary">${t.transferNumber}</td>
              <td class="text-sm">${window.UI.escapeHtml(t.fromBranchId?.name || '')}</td>
              <td class="text-sm">${window.UI.escapeHtml(t.toBranchId?.name || '')}</td>
              <td class="text-sm">${t.items.length} item${t.items.length === 1 ? '' : 's'}</td>
              <td><span class="badge ${TRANSFER_BADGE[t.status]}">${t.status.replace('_', ' ')}</span></td>
              <td class="actions">
                ${next ? `<button class="btn btn-secondary btn-sm" data-action="${next.endpoint}" data-requires-permission="inventory.transfer">${next.label}</button>` : ''}
                ${['REQUESTED', 'APPROVED'].includes(t.status) ? `<button class="btn btn-ghost btn-sm btn-icon" data-action="cancel" data-requires-permission="inventory.transfer" title="Cancel">${window.Icons.get('close')}</button>` : ''}
              </td>
            </tr>
          `;
        }).join('');
      }
      window.UI.renderPagination(document.getElementById('pagination'), data, (p) => { state.page = p; renderTransfers(); });
      window.Permissions.applyPermissionGates(body, window.AppShell.getUser());

      body.querySelectorAll('[data-action]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.closest('tr').dataset.id;
          const action = btn.dataset.action;
          if (action === 'cancel') {
            const ok = await window.UI.confirmDialog({ title: 'Cancel transfer?', confirmText: 'Cancel transfer', danger: true });
            if (!ok) return;
          }
          try {
            await window.Api.post(`/transfers/${id}/${action}`);
            window.UI.toast.success('Transfer updated');
            renderTransfers();
          } catch (err) {
            window.UI.toast.error(err.message);
          }
        });
      });
    } catch (err) {
      body.innerHTML = window.UI.emptyStateHtml({ icon: 'alert', title: 'Could not load transfers', message: err.message });
    }
  }

  /* ------------------------------------------------------------------ *
   * Warehouse <-> retail moves (history)
   * ------------------------------------------------------------------ */
  async function renderLocationMoves() {
    const body = document.getElementById('view-body');
    document.getElementById('pagination').innerHTML = '';
    body.innerHTML = tableShell(['Move', 'Date', 'Direction', 'Items', 'By', ''], 6, 4);
    const branchId = window.AppShell.getActiveBranchId();
    if (!branchId) { body.innerHTML = window.UI.emptyStateHtml({ icon: 'branches', title: 'No branch selected' }); return; }
    try {
      const { data } = await window.Api.get('/warehouse/transfers', { branchId, page: state.page, limit: state.limit });
      const tbody = body.querySelector('tbody');
      if (!data.items.length) {
        tbody.innerHTML = `<tr><td colspan="6">${window.UI.emptyStateHtml({ icon: 'truck', title: 'No warehouse moves yet', message: 'Use "Move stock" to move goods between the warehouse and the shop floor.' })}</td></tr>`;
      } else {
        tbody.innerHTML = data.items.map((t) => `
          <tr data-id="${t._id}">
            <td class="cell-primary">${esc(t.transferNumber)}</td>
            <td class="text-sm">${window.UI.formatDateTime(t.createdAt)}</td>
            <td class="text-sm">${locBadge(t.fromLocation)} &rarr; ${locBadge(t.toLocation)}</td>
            <td class="text-sm">${t.items.length} item${t.items.length === 1 ? '' : 's'}</td>
            <td class="text-sm text-muted">${esc(t.performedBy?.name || 'System')}</td>
            <td class="actions"><button class="btn btn-secondary btn-sm" data-action="view">Details</button></td>
          </tr>`).join('');
        tbody.querySelectorAll('[data-action="view"]').forEach((btn) => btn.addEventListener('click', () => openLocationMoveDetail(btn.closest('tr').dataset.id)));
      }
      window.UI.renderPagination(document.getElementById('pagination'), data, (p) => { state.page = p; renderLocationMoves(); });
    } catch (err) {
      body.innerHTML = window.UI.emptyStateHtml({ icon: 'alert', title: 'Could not load warehouse moves', message: err.message });
    }
  }

  async function openLocationMoveDetail(id) {
    let t;
    try { ({ data: { transfer: t } } = await window.Api.get(`/warehouse/transfers/${id}`)); } catch (err) { return window.UI.toast.error(err.message); }
    const lines = t.items.map((i) => `
      <tr>
        <td class="text-sm">${esc(i.nameSnapshot || i.productId?.name || '—')}</td>
        <td>${i.quantity}</td>
        <td class="text-xs text-muted">${(i.batchAllocations || []).map((b) => `${esc(b.batchNumber)} × ${b.quantity}`).join('<br>') || '—'}</td>
        <td class="text-xs text-muted">${(i.serialNumbers || []).map(esc).join(', ') || '—'}</td>
      </tr>`).join('');
    const modal = window.UI.openModal({
      title: `Move ${t.transferNumber}`, maxWidth: '680px',
      bodyHtml: `
        <div class="text-sm text-secondary" style="margin-bottom:var(--space-3)">${locBadge(t.fromLocation)} &rarr; ${locBadge(t.toLocation)} &middot; ${esc(t.branchId?.name || '')} &middot; ${window.UI.formatDateTime(t.createdAt)} &middot; by ${esc(t.performedBy?.name || 'System')}</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Item</th><th>Qty</th><th>Batches</th><th>Serial numbers</th></tr></thead><tbody>${lines}</tbody></table></div>
        ${t.notes ? `<p class="text-sm" style="margin-top:var(--space-3)">Notes: ${esc(t.notes)}</p>` : ''}`,
      footerHtml: '<button class="btn btn-secondary" data-action="close">Close</button>',
    });
    modal.querySelector('[data-action="close"]').addEventListener('click', window.UI.closeModal);
  }

  /** Products > 3 dots > Receive / Adjust stock: open that product's modal straight away (works offline too). */
  async function runHandoff() {
    const act = handoffAction; handoffAction = '';
    if (!act || !state.productId) return;
    try {
      if (!ioActive() && IO() && IO().available() && !(window.Connectivity ? window.Connectivity.isOnline() : navigator.onLine)) await IO().ready();
      let product;
      if (ioActive()) { await IO().ready(); product = IO().product(state.productId, state.productName); }
      else {
        try { const { data } = await window.Api.get(`/products/${state.productId}`); product = data.product || data; }
        catch (e) { if (IO() && IO().noteFailure(e)) product = IO().product(state.productId, state.productName); else throw e; }
      }
      if (!product) throw new Error('Product not found');
      (act === 'receive' ? openReceiveModal : openAdjustModal)({ product, variant: null, location: 'RETAIL' });
    } catch (err) { window.UI.toast.error(err.message || 'Could not open the product'); }
  }

  /** Batch-level view of one product: only batches with stock left, remaining qty, expiry, status; totals reconcile with the aggregate. */
  async function openBatchesModal({ pid, vid, loc }) {
    const branchId = window.AppShell.getActiveBranchId();
    const modal = window.UI.openModal({ title: 'Batches', maxWidth: '760px', bodyHtml: `<div id="bt-body">${window.UI.skeletonRows(1, 3)}</div>`, footerHtml: '<button class="btn btn-secondary" data-action="close">Close</button>' });
    modal.querySelector('[data-action="close"]').addEventListener('click', window.UI.closeModal);
    const body = modal.querySelector('#bt-body');
    try {
      const params = { branchId, productId: pid, location: loc || 'RETAIL' };
      if (vid) params.variantId = vid;
      const { data } = await window.Api.get('/batches/product', params, { fresh: true }); // fresh: an older saved answer has no received date
      const t = data.totals;
      // The received date: from the batch itself, else (older server / saved answer) from the batch list, else the date the record was created.
      if (data.batches.some((b) => !b.receivedAt)) {
        try {
          const lp = { branchId, productId: pid, limit: 100 };
          const list = (await window.Api.get('/batches', lp, { fresh: true })).data.items || [];
          const when = new Map(list.map((x) => [String(x._id), x.receivedAt || x.createdAt || null]));
          data.batches.forEach((b) => { if (!b.receivedAt) b.receivedAt = when.get(String(b._id)) || b.createdAt || b.updatedAt || null; });
        } catch { /* the date stays empty */ }
      }
      const dt = (d) => (d ? new Date(d).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
      const dtl = (d) => (d ? new Date(d).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'); // a real timestamp: show it in the user's own day
      const badge = (b) => `<span class="badge ${b.needsReconciliation || b.expired ? 'badge-danger' : b.status === 'active' ? 'badge-success' : 'badge-warning'}">${esc(b.statusLabel)}</span>`;
      const rows = data.batches.length ? data.batches.map((b) => `<tr><td>${esc(b.batchNumber)}</td><td>${dtl(b.receivedAt)}</td><td style="text-align:right">${b.receivedQuantity == null ? '—' : b.receivedQuantity}</td><td style="text-align:right"><strong>${b.quantity}</strong></td><td>${dt(b.expiryDate)}${b.daysLeft != null && !b.expired ? ` <span class="text-muted text-sm">(${b.daysLeft}d)</span>` : ''}</td><td>${badge(b)}${b.reconciliationNote ? `<div class="text-sm text-muted">${esc(b.reconciliationNote)}</div>` : ''}</td></tr>`).join('')
        : '<tr><td colspan="6" class="text-muted">No batch has stock left.</td></tr>';
      body.innerHTML = `
        ${t.mismatch ? `<div class="alert alert-danger" style="margin-bottom:12px"><strong>Stock does not reconcile.</strong> Batches hold ${t.batched} but stock shows ${t.onHand} (${t.discrepancy}). Needs a physical count; nothing was changed automatically.</div>` : ''}
        <div class="table-wrap"><table class="table"><thead><tr><th>Batch</th><th>Date received</th><th style="text-align:right">Qty received</th><th style="text-align:right">Remaining</th><th>Expiry</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="text-sm" style="margin-top:12px">In batches: <strong>${t.batched}</strong> &nbsp;·&nbsp; Stock on hand: <strong>${t.onHand}</strong>${t.unbatched > 0 ? ` &nbsp;·&nbsp; Without a batch: <strong>${t.unbatched}</strong>` : ''}</p>`;
    } catch (err) {
      body.innerHTML = `<p class="text-danger">${esc(err.message || 'Could not load batches')}</p>`;
    }
  }

  /** Receive / Adjust straight from a stock row: the product (and variant) is already chosen. */
  async function openStockAction(btn) {
    const { stockAction, pid, vid, loc } = btn.dataset;
    if (btn.disabled) return;
    if (stockAction === 'batches') return openBatchesModal({ pid, vid, loc });
    btn.disabled = true;
    try {
      if (ioActive()) {
        const lp = IO().product(pid, btn.dataset.name);
        if (!lp) throw new Error('This product is not saved on this till.');
        return (stockAction === 'receive' ? openReceiveModal : openAdjustModal)({ product: lp, variant: null, location: loc });
      }
      const { data } = await window.Api.get(`/products/${pid}`);
      const product = data.product || data;
      const variant = vid ? ((product.variants || []).find((v) => String(v._id) === String(vid)) || null) : null;
      (stockAction === 'receive' ? openReceiveModal : openAdjustModal)({ product, variant, location: loc });
    } catch (err) {
      window.UI.toast.error(err.message || 'Could not open the product');
    } finally {
      btn.disabled = false;
    }
  }

  /** Current on-hand stock of one product / variant in the active branch (RETAIL or WAREHOUSE pool). */
  async function fetchCurrentStock(product, variant, location) {
    if (ioActive() && location !== 'WAREHOUSE') return IO().current(product);
    const branchId = window.AppShell.getActiveBranchId();
    const endpoint = location === 'WAREHOUSE' ? '/warehouse' : '/inventory';
    const wantVid = variant ? String(variant._id) : '';
    let page = 1, pages = 1;
    do {
      const { data } = await window.Api.get(endpoint, { branchId, page, limit: 100, search: product.sku || product.name });
      const hit = (data.items || []).find((r) => String((r.productId && r.productId._id) || r.productId) === String(product._id)
        && String((r.variantId && r.variantId._id) || r.variantId || '') === wantVid);
      if (hit) return { quantity: Number(hit.quantity) || 0, reserved: Number(hit.reservedQuantity) || 0 };
      pages = data.pages || 1; page += 1;
    } while (page <= pages && page <= 5);
    return { quantity: 0, reserved: 0 }; // no stock row yet = nothing on hand
  }

  function tableShell(headers, colCount, skeletonRowCount) {
    return `
      <div class="table-wrap" style="border:none; border-radius:0">
        <table class="table">
          <thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
          <tbody>${window.UI.skeletonRows(colCount, skeletonRowCount)}</tbody>
        </table>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ *
   * Receive stock modal
   * ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------ *
   * Low stock SMS (opt-in, paid from SMS credits): text the owner which products are running low
   * ------------------------------------------------------------------ */
  async function openLowStockSmsModal() {
    const esc = window.UI.escapeHtml;
    let s;
    try { s = (await window.Api.get('/sms-alerts/settings')).data; }
    catch (e) { return window.UI.toast.error(e.code === 'COUNTRY_NOT_SUPPORTED' || e.status === 403 ? 'Low stock texts are not available for this account.' : e.message); }
    const d = s.settings.lowStockDigest;

    const modal = window.UI.openModal({
      title: 'Low stock SMS',
      maxWidth: '560px',
      bodyHtml: `
        <p class="text-sm text-secondary" style="margin-bottom:var(--space-3)">
          Get a text on your phone when products are running low or out of stock. <strong>This is optional and paid:</strong>
          each text uses SMS credits from your balance (${esc(String(s.credits))} credit${s.credits === 1 ? '' : 's'} now; a short text is 1 credit per owner).
          ${s.ready ? '' : '<br><span style="color:var(--color-warning)">Texts will not send until you have an approved Sender ID and SMS credits (SMS page).</span>'}
        </p>
        <form id="lsms-form">
          <div class="field"><label class="checkbox-row"><input type="checkbox" name="enabled" ${d.enabled ? 'checked' : ''} /> <span class="text-sm">Text the owner about low stock</span></label></div>
          <div class="field"><label>How often</label>
            <select class="select" name="frequency">
              <option value="weekly" ${d.frequency === 'weekly' ? 'selected' : ''}>Weekly summary (cheapest)</option>
              <option value="daily" ${d.frequency === 'daily' ? 'selected' : ''}>Every day something is low</option>
            </select></div>
          <div class="field"><label class="checkbox-row"><input type="checkbox" name="includeOutOfStock" ${d.includeOutOfStock ? 'checked' : ''} /> <span class="text-sm">Include products that are out of stock</span></label></div>
          <div class="field"><label>Message <span class="text-muted">(leave empty for the default)</span></label>
            <textarea class="textarea" name="template" rows="3" placeholder="${esc(s.defaults.lowStockDigest)}">${esc(d.template || '')}</textarea>
            <div class="field-hint">You can use {shop} {low} {out} {items}. Plain characters only. Preview: <span id="lsms-prev" class="text-muted">...</span></div></div>
        </form>`,
      footerHtml: `
        <button class="btn btn-secondary" data-action="cancel">Cancel</button>
        <button class="btn btn-secondary" data-action="send">Save &amp; send now</button>
        <button class="btn btn-primary" data-action="save">Save</button>`,
    });
    const form = modal.querySelector('#lsms-form');
    const read = () => ({
      enabled: form.elements.enabled.checked, frequency: form.elements.frequency.value,
      includeOutOfStock: form.elements.includeOutOfStock.checked, template: form.elements.template.value.trim(),
    });

    const prev = modal.querySelector('#lsms-prev');
    const refreshPreview = window.UI.debounce(async () => {
      try {
        const r = (await window.Api.post('/sms-alerts/preview', { kind: 'lowStockDigest', template: form.elements.template.value.trim() || undefined })).data;
        prev.textContent = `"${r.text}" (${r.characters} characters, ${r.credits} credit${r.credits === 1 ? '' : 's'} per text)`;
      } catch (e) { prev.textContent = e.message; }
    }, 300);
    form.elements.template.addEventListener('input', refreshPreview);
    refreshPreview();

    modal.querySelector('[data-action="cancel"]').addEventListener('click', window.UI.closeModal);
    const save = async () => { await window.Api.put('/sms-alerts/settings', { lowStockDigest: read() }); };

    modal.querySelector('[data-action="save"]').addEventListener('click', async (e) => {
      window.UI.setButtonLoading(e.currentTarget, true, 'Saving…');
      try { await save(); window.UI.toast.success(read().enabled ? 'Low stock texts are on' : 'Low stock texts are off'); window.UI.closeModal(); }
      catch (err) { window.UI.toast.error(err.message); window.UI.setButtonLoading(e.currentTarget, false); }
    });

    modal.querySelector('[data-action="send"]').addEventListener('click', async (e) => {
      if (!read().enabled) return window.UI.toast.error('Switch the texts on first');
      window.UI.setButtonLoading(e.currentTarget, true, 'Sending…');
      try {
        await save();
        const r = (await window.Api.post('/sms-alerts/low-stock/send-now', {})).data;
        const { low, out } = r.summary || {};
        if (r.sms && r.sms.queued) window.UI.toast.success(`Text queued: ${low} low, ${out} out of stock.`);
        else if (r.sms && r.sms.reason === 'NOTHING') window.UI.toast.success('Nothing is low or out of stock right now.');
        else if (r.sms && r.sms.reason === 'NO_CREDITS') window.UI.toast.error('Not enough SMS credits. Top up on the SMS page.');
        else if (r.sms && r.sms.reason === 'NO_SENDER_ID') window.UI.toast.error('No approved Sender ID yet. Set one up on the SMS page.');
        else window.UI.toast.warning('No text was sent (already sent this hour, or the owner phone is invalid).');
        window.UI.closeModal();
      } catch (err) { window.UI.toast.error(err.message); window.UI.setButtonLoading(e.currentTarget, false); }
    });
  }

  /** Break a bag into sellable sizes (js/core/unit-conversion-kit.js). */
  function openBreakDown() {
    if (!window.UnitKit) return window.UI.toast.error('Unit conversion is not available on this page');
    window.UnitKit.openBreakModal({ onDone: afterChange });
  }

  function openReceiveModal(arg) {
    const preset = arg && arg.product ? arg : null; // (a click event is not a preset)
    const branchId = window.AppShell.getActiveBranchId();
    if (!branchId) return window.UI.toast.error('Select a branch first');

    let selected = null;

    const modal = window.UI.openModal({
      title: 'Receive stock',
      bodyHtml: `
        <form id="receive-form">
          <div class="field">
            <label>Product</label>
            <button type="button" class="btn btn-secondary btn-block" id="pick-product-btn" style="justify-content:flex-start">${window.Icons.get('search')} Select a product</button>
            <div id="selected-product" class="text-sm" style="margin-top: var(--space-2)"></div>
          </div>
          <div class="form-row">
            <div class="field"><label>Quantity received</label><input class="input" name="quantity" type="number" min="1" step="any" inputmode="decimal" required /></div>
            <div class="field"><label>Cost price (KES, optional)</label><input class="input" name="costPrice" type="number" step="0.01" min="0" /></div>
          </div>
          <div class="form-row">
            <div class="field"><label>Batch number <span class="text-muted" id="rcv-batch-opt">(optional)</span></label><div id="rcv-lastbatch" style="color:#2563eb;font-size:12.5px;font-weight:700;margin:0 0 4px;display:none"></div><input class="input" name="batchNumber" /></div>
            <div class="field"><label>Expiry date <span class="text-muted" id="rcv-exp-opt">(optional)</span></label><input class="input" name="expiryDate" type="date" /></div>
          </div>
          <div class="field-hint" id="rcv-expiry-hint" style="display:none; margin-top:calc(var(--space-2) * -1); margin-bottom:var(--space-3)"></div>
          ${wh() ? `<div class="field"><label>Receive into</label>
            <select class="select" name="location"><option value="RETAIL">Retail (shop floor, ready to sell)</option><option value="WAREHOUSE">Warehouse (wholesale store)</option></select>
            <span class="field-hint">Warehouse stock cannot be sold at the till until you move it to retail.</span></div>` : ''}
          <div class="field" id="serials-field" style="display:none"><label>Serial numbers / IMEIs <span class="text-muted">(one per line, one for each unit received)</span></label><textarea class="textarea" name="serials" rows="4"></textarea></div>
          <div class="field"><label>Reason <span class="text-muted">(optional)</span></label><input class="input" name="reason" placeholder="e.g. Initial stock, supplier delivery" /></div>
        </form>
      `,
      footerHtml: `
        <button class="btn btn-secondary" data-action="cancel">Cancel</button>
        <button class="btn btn-primary" data-action="save" id="receive-save-btn">Receive stock</button>
      `,
    });

    modal.querySelector('[data-action="cancel"]').addEventListener('click', window.UI.closeModal);
    // Receive in any size (a 25 kg bag, a 1/4 bag, kg...): the unit picker converts to the base unit and updates the average cost.
    const uk = window.UnitKit ? window.UnitKit.attachQtyUnit({ modal, qtyInput: modal.querySelector('[name="quantity"]'), costInput: modal.querySelector('[name="costPrice"]'), mode: 'receive' }) : null;
    let lastBatchSeq = 0;
    const showLatestBatch = (product, variant) => { // blue "Latest batch" line above the batch box
      const el = modal.querySelector('#rcv-lastbatch'); if (!el) return;
      const seq = ++lastBatchSeq;
      if (ioActive()) { el.style.display = 'none'; return; }
      el.style.display = ''; el.textContent = 'Latest batch: checking…';
      latestBatchOf(product, variant, branchId).then((v) => {
        if (seq !== lastBatchSeq || !el.isConnected) return;
        if (v === null) el.style.display = 'none';
        else el.textContent = v ? `Latest batch: ${v}` : 'Latest batch: none recorded yet';
      });
    };
    const applySel = ({ product, variant }) => {
          selected = { product, variant };
          showLatestBatch(product, variant);
          if (uk) uk.setProduct(product);
          const sf = modal.querySelector('#serials-field');
          if (sf) sf.style.display = product.trackSerialNumber ? '' : 'none';
          // Expiry-tracked products must be given an expiry date: it is what feeds the expiry watch.
          const expInput = modal.querySelector('[name="expiryDate"]');
          const expOpt = modal.querySelector('#rcv-exp-opt');
          const hint = modal.querySelector('#rcv-expiry-hint');
          if (expInput) expInput.required = !!product.trackExpiry;
          if (expOpt) expOpt.textContent = product.trackExpiry ? '(required)' : '(optional)';
          if (hint) {
            hint.style.display = product.trackExpiry ? '' : 'none';
            hint.textContent = product.trackExpiry ? 'This product tracks expiry. Leave the batch number empty to use one based on the expiry date.' : '';
          }
          modal.querySelector('#selected-product').innerHTML = `
            <span class="badge badge-info">${window.UI.escapeHtml(variant ? `${product.name} (${Object.values(variant.attributes || {}).join(', ')})` : product.name)}</span>
          `;
    };
    modal.querySelector('#pick-product-btn').addEventListener('click', () => {
      pickProduct({ title: 'Select a product to receive', onSelect: applySel });
    });
    if (preset) {
      applySel({ product: preset.product, variant: preset.variant });
      const locSel = modal.querySelector('[name="location"]');
      if (locSel && preset.location) locSel.value = preset.location;
      setTimeout(() => { const q = modal.querySelector('[name="quantity"]'); if (q) q.focus(); }, 50);
    }

    modal.querySelector('[data-action="save"]').addEventListener('click', async () => {
      if (!selected) return window.UI.toast.error('Select a product first');
      const form = modal.querySelector('#receive-form');
      if (!form.reportValidity()) return;

      const raw = window.UI.serializeForm(form);
      if (selected.product.trackExpiry && !raw.expiryDate) return window.UI.toast.error('Enter the expiry date for this product');
      const serials = selected.product.trackSerialNumber ? splitList(raw.serials) : [];
      if (selected.product.trackSerialNumber) {
        if (!serials.length) return window.UI.toast.error('Enter the serial number / IMEI of each unit');
        if (serials.length !== Number(raw.quantity)) return window.UI.toast.error(`You entered ${serials.length} serial number(s) but the quantity is ${raw.quantity}`);
      }
      // ---- abnormal quantity guard (a barcode typed as the quantity ruined stock figures) ----
      const rcvBase = uk ? uk.base(raw.quantity) : Number(raw.quantity);
      const rcvDigits = String(raw.quantity).replace(/\D/g, '');
      const rcvCodes = [selected.product.barcode, selected.variant && selected.variant.barcode, selected.product.sku].filter(Boolean).map((v) => String(v).replace(/\D/g, ''));
      if (rcvDigits.length >= 6 && rcvCodes.includes(rcvDigits)) return window.UI.toast.error('That number is the barcode / SKU of this product, not a quantity. Type how many units were received.');
      if (rcvBase >= HARD_QTY) return window.UI.toast.error(`A quantity of ${rcvBase.toLocaleString()} is not possible. It looks like a barcode. Type the real quantity.`);
      let rcvBigTag = '';
      if (rcvBase > BIG_QTY) {
        const okBig = await window.UI.confirmDialog({ title: 'Abnormal quantity', message: `You are receiving ${rcvBase.toLocaleString()} units of ${selected.product.name}. That is more than ${BIG_QTY.toLocaleString()}. A barcode typed as the quantity gives numbers like this. Is ${rcvBase.toLocaleString()} really correct?`, confirmText: 'Yes, it is correct', danger: true });
        if (!okBig) return;
        rcvBigTag = ' [HIGH-QTY CONFIRMED]';
      }
      const rcvReason = (`${[raw.reason, raw.batchNumber ? `Batch: ${raw.batchNumber}` : ''].filter(Boolean).join(' · ')}${rcvBigTag}`).trim() || undefined;
      const btn = document.getElementById('receive-save-btn');
      window.UI.setButtonLoading(btn, true, 'Saving…');
      try {
        await postOrQueue('/inventory/receive', {
          branchId,
          productId: selected.product._id,
          variantId: selected.variant?._id,
          quantity: raw.quantity,
          unitId: uk ? uk.unitId() : undefined,
          updateCost: uk && raw.costPrice ? uk.updateCost() : undefined,
          costPrice: raw.costPrice || undefined,
          batchNumber: raw.batchNumber || undefined,
          expiryDate: raw.expiryDate || undefined,
          reason: rcvReason,
          location: wh() ? (raw.location || 'RETAIL') : undefined,
          serials: selected.product.trackSerialNumber ? serials : undefined,
        }, () => {
          if (selected.variant) throw new Error('Variants can only be received when the till is online.');
          if (wh() && raw.location === 'WAREHOUSE') throw new Error('Warehouse stock can only be received when the till is online.');
          const f = uk ? uk.factor() : 1;
          return IO().receive({ product: selected.product, payload: {
            productId: selected.product._id,
            quantity: uk ? uk.base(raw.quantity) : Number(raw.quantity),
            costPriceCents: raw.costPrice ? Math.round((Number(raw.costPrice) / (f || 1)) * 100) : undefined,
            batchNumber: raw.batchNumber || undefined, expiryDate: raw.expiryDate || undefined, reason: rcvReason,
          } });
        });
        window.UI.toast.success(ioActive() ? 'Saved on this till. It uploads when the internet is back.' : wh() && raw.location === 'WAREHOUSE' ? 'Stock received into the warehouse' : (uk && uk.factor() !== 1 ? `Stock received: ${uk.base(raw.quantity)} ${selected.product.unit || ''}` : 'Stock received'));
        window.UI.closeModal();
        afterChange();
      } catch (err) {
        window.UI.toast.error(err.message);
      } finally {
        window.UI.setButtonLoading(btn, false);
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Adjust stock modal
   * ------------------------------------------------------------------ */
  function openAdjustModal(arg) {
    const preset = arg && arg.product ? arg : null; // (a click event is not a preset)
    const branchId = window.AppShell.getActiveBranchId();
    if (!branchId) return window.UI.toast.error('Select a branch first');

    let selected = null;
    let current = null;        // { quantity, reserved } of the chosen product in the chosen pool, null = not known yet
    let loadSeq = 0;

    const modal = window.UI.openModal({
      title: 'Adjust stock',
      bodyHtml: `
        <form id="adjust-form" novalidate>
          <div class="field">
            <label>Product</label>
            <button type="button" class="btn btn-secondary btn-block" id="pick-product-btn" style="justify-content:flex-start">${window.Icons.get('search')} Select a product</button>
            <div id="selected-product" class="text-sm" style="margin-top: var(--space-2)"></div>
          </div>
          ${wh() ? `<div class="field"><label>Adjust stock in</label><select class="select" name="location"><option value="RETAIL">Retail (shop floor)</option><option value="WAREHOUSE">Warehouse</option></select></div>` : ''}
          <div class="field">
            <label>Current stock</label>
            <div id="adj-current" style="font-size:22px;font-weight:700;padding:8px 12px;border-radius:8px;background:var(--color-surface-2,#f3f4f6)">—</div>
            <span class="field-hint" id="adj-current-hint">Select a product to see its current stock.</span>
          </div>
          <div class="field">
            <label>How do you want to adjust?</label>
            <div id="adj-mode" style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn btn-primary btn-sm" data-mode="delta">Add / remove units</button>
              <button type="button" class="btn btn-secondary btn-sm" data-mode="count">Enter counted stock</button>
            </div>
            <span class="field-hint" id="adj-mode-hint">Say how many to add or remove.</span>
          </div>
          <div class="field" id="adj-type-field">
            <label id="adj-type-label">What happened? (current condition)</label>
            <select class="select" name="type" required>
              <option value="ADJUSTMENT_IN">Add stock (found / counted more / correction)</option>
              <option value="ADJUSTMENT_OUT">Remove stock (counted less / correction)</option>
              <option value="DAMAGE">Damaged</option>
              <option value="EXPIRED">Expired</option>
              <option value="LOST">Lost / stolen</option>
            </select>
          </div>
          <div class="field" id="adj-batch-field" style="display:none">
            <label id="adj-batch-label">Batch</label>
            <select class="select" name="batchId"></select>
            <div id="adj-newbatch" style="display:none;margin-top:var(--space-2)">
              <div class="form-row">
                <div class="field"><label>New batch number</label><input class="input" name="newBatchNumber" maxlength="64" autocomplete="off" /></div>
                <div class="field"><label id="adj-exp-label">Expiry date</label><input class="input" name="newExpiryDate" type="date" /></div>
              </div>
              <div class="field"><label>Manufacturing date (optional)</label><input class="input" name="newMfgDate" type="date" /></div>
            </div>
            <span class="field-hint" id="adj-batch-hint"></span>
          </div>
          <div class="form-row">
            <div class="field"><label id="adj-qty-label">Quantity to add</label><input class="input" name="quantity" type="number" min="1" step="1" inputmode="numeric" autocomplete="off" required /></div>
            <div class="field"><label id="adj-new-label">New stock (calculated)</label><input class="input" id="adj-new" type="text" readonly tabindex="-1" placeholder="—" style="font-weight:700" /></div>
          </div>
          <div id="adj-msg" role="alert" style="display:none;margin:0 0 var(--space-3);padding:8px 10px;border-radius:6px;font-weight:600;font-size:13px"></div>
          <div class="field"><label>Reason</label><input class="input" name="reason" required placeholder="e.g. Physical count correction" /></div>
        </form>
      `,
      footerHtml: `
        <button class="btn btn-secondary" data-action="cancel">Cancel</button>
        <button class="btn btn-primary" data-action="save" id="adjust-save-btn">Save adjustment</button>
      `,
    });

    const form = modal.querySelector('#adjust-form');
    const typeEl = form.querySelector('[name="type"]');
    const qtyEl = form.querySelector('[name="quantity"]');
    const locEl = form.querySelector('[name="location"]');
    const newEl = modal.querySelector('#adj-new');
    const msgEl = modal.querySelector('#adj-msg');
    const curEl = modal.querySelector('#adj-current');
    const curHint = modal.querySelector('#adj-current-hint');
    const saveBtn = modal.querySelector('#adjust-save-btn');
    let adjMode = 'delta'; // 'delta' = add / remove units,  'count' = type what is really on the shelf; the system works out the difference
    const typeField = modal.querySelector('#adj-type-field');
    const reasonEl = form.querySelector('[name="reason"]');

    /* ---- batch-tracked products: every adjustment names ONE batch; the server moves that batch and the total together ---- */
    const OUT_TYPES = ['ADJUSTMENT_OUT', 'DAMAGE', 'EXPIRED', 'LOST'];
    const batchWrap = modal.querySelector('#adj-batch-field');
    const batchSel = form.querySelector('[name="batchId"]');
    const newBatchBox = modal.querySelector('#adj-newbatch');
    const batchHint = modal.querySelector('#adj-batch-hint');
    let batches = []; let batchState = ''; let batchSeq = 0; let batchKey = '';
    const isTracked = () => !!(selected && (selected.product.trackBatch || selected.product.trackExpiry));
    const isExpiredBatch = (b) => !!b.expiryDate && new Date(b.expiryDate) < new Date(new Date().toISOString().slice(0, 10));
    const batchLabel = (b) => `${b.batchNumber} · ${b.quantity} in stock${b.expiryDate ? ` · expires ${String(b.expiryDate).slice(0, 10)}` : ''}${isExpiredBatch(b) ? ' · EXPIRED' : ''}`;
    const selectedBatch = () => batches.find((b) => b._id === batchSel.value) || null;

    function syncBatchUI(force) {
      if (!isTracked()) { batchWrap.style.display = 'none'; return; }
      batchWrap.style.display = '';
      const out = OUT_TYPES.includes(recalc().type);
      const key = `${out}|${batches.length}|${batchState}`;
      if (!force && key === batchKey) { newBatchBox.style.display = (!out && batchSel.value === '__new') ? '' : 'none'; return; }
      batchKey = key;
      const prev = batchSel.value;
      const esc = window.UI.escapeHtml;
      const list = out ? batches.filter((b) => b.quantity > 0) : batches.filter((b) => !isExpiredBatch(b));
      batchSel.innerHTML = `<option value="">Select a batch…</option>${list.map((b) => `<option value="${esc(b._id)}">${esc(batchLabel(b))}</option>`).join('')}`
        + (out ? '<option value="__none">No batch (older stock that was never put in a batch)</option>' : '<option value="__new">New batch…</option>');
      if ([...batchSel.options].some((o) => o.value === prev)) batchSel.value = prev;
      modal.querySelector('#adj-batch-label').textContent = out ? 'Remove from which batch?' : 'Add to which batch?';
      modal.querySelector('#adj-exp-label').textContent = selected.product.trackExpiry ? 'Expiry date (required)' : 'Expiry date (optional)';
      newBatchBox.style.display = (!out && batchSel.value === '__new') ? '' : 'none';
      batchHint.style.color = '';
      if (batchState === 'error') { batchHint.style.color = '#b3140a'; batchHint.textContent = 'Could not load the batches for this product. Check your connection and re-select the product.'; }
      else if (batchState === 'cached') batchHint.textContent = 'Offline: this is the batch list saved on this till. The server re-checks the batch when the adjustment uploads, and rejects it (never moves it to another batch) if it cannot be applied.';
      else batchHint.textContent = out ? 'Stock is taken only from the batch you choose, never from another one.' : 'Choose the batch the stock belongs to, or create a new one.';
    }

    const cacheKey = () => `adjBatches:${branchId}:${selected.product._id}:${selected.variant ? selected.variant._id : ''}:${pool()}`;
    async function loadBatches() {
      batches = []; batchState = ''; batchKey = '';
      if (!isTracked()) { syncBatchUI(true); return; }
      const my = ++batchSeq;
      const vid = selected.variant ? String(selected.variant._id) : '';
      if (!ioActive()) {
        try {
          const { data } = await window.Api.get('/batches', { branchId, productId: selected.product._id, status: 'active', location: pool(), limit: 100 }, { fresh: true });
          if (my !== batchSeq) return;
          batches = (data.items || []).filter((b) => String(b.variantId || '') === vid);
          batchState = 'ok';
          try { localStorage.setItem(cacheKey(), JSON.stringify(batches)); } catch { /* cache is optional */ }
        } catch { if (my !== batchSeq) return; batchState = 'error'; }
      }
      if (batchState !== 'ok') { // offline (or the request failed): the list this till saved the last time it was online
        try { const c = JSON.parse(localStorage.getItem(cacheKey()) || 'null'); if (Array.isArray(c)) { batches = c; batchState = 'cached'; } } catch { /* none */ }
        if (!batchState) batchState = 'error';
      }
      syncBatchUI(true);
    }

    /** The batch part of the request, or { error }. Checked here for fast feedback; the server enforces the same rules. */
    function batchFields(type, qty) {
      if (!isTracked()) return {};
      if (batchState !== 'ok' && batchState !== 'cached') return { error: ioActive() ? 'No batch list is saved on this till for this product. Open this product once while online to adjust it offline.' : 'The batches have not loaded. Re-select the product and try again.' };
      const v = batchSel.value;
      if (OUT_TYPES.includes(type)) {
        if (!v) return { error: 'Select the batch to remove the stock from' };
        if (v === '__none') return { fields: { unbatched: true }, note: 'Stock without a batch.' };
        const b = selectedBatch();
        if (!b) return { error: 'That batch is not available. Select another.' };
        if (qty > b.quantity) return { error: `Batch ${b.batchNumber} only has ${b.quantity} unit(s). You cannot remove ${qty} from it.` };
        return { fields: { batchId: b._id }, note: `Batch ${b.batchNumber}: ${b.quantity} → ${Math.round((b.quantity - qty) * 1000) / 1000}.` };
      }
      if (!v) return { error: 'Select the batch to add the stock to, or choose "New batch…"' };
      if (v === '__new') {
        const num = String(form.querySelector('[name="newBatchNumber"]').value || '').trim();
        const exp = form.querySelector('[name="newExpiryDate"]').value;
        const mfg = form.querySelector('[name="newMfgDate"]').value;
        if (!num) return { error: 'Enter the batch number for the new batch' };
        if (selected.product.trackExpiry && !exp) return { error: 'Enter the expiry date for the new batch' };
        return { fields: { batchNumber: num, ...(exp ? { expiryDate: exp } : {}), ...(mfg ? { manufacturingDate: mfg } : {}) }, note: `New batch ${num}: 0 → ${qty}.` };
      }
      const b = selectedBatch();
      if (!b) return { error: 'That batch is not available. Select another.' };
      return { fields: { batchId: b._id }, note: `Batch ${b.batchNumber}: ${b.quantity} → ${Math.round((b.quantity + qty) * 1000) / 1000}.` };
    }
    batchSel.addEventListener('change', () => syncBatchUI(true));
    const LABELS = { ADJUSTMENT_IN: 'Quantity to add', ADJUSTMENT_OUT: 'Quantity to remove', DAMAGE: 'Quantity damaged', EXPIRED: 'Quantity expired', LOST: 'Quantity lost / stolen' };
    const pool = () => (wh() && locEl ? locEl.value : 'RETAIL');
    // Adjust in any size / with decimals (12.5 kg, 1/4 bag): the picker converts to the base unit.
    const uk = window.UnitKit ? window.UnitKit.attachQtyUnit({ modal, qtyInput: qtyEl, mode: 'adjust', onChange: () => recalc() }) : null;
    const fracOk = () => !!(uk && uk.fractional());

    const showMsg = (kind, text) => {
      if (!text) { msgEl.style.display = 'none'; msgEl.textContent = ''; return; }
      const red = kind === 'error';
      msgEl.style.cssText = `display:block;margin:0 0 var(--space-3);padding:8px 10px;border-radius:6px;font-weight:600;font-size:13px;background:${red ? '#fdecea' : '#fff7e0'};border:1px solid ${red ? '#d93025' : '#f0b429'};color:${red ? '#b3140a' : '#7a5200'}`;
      msgEl.textContent = text;
    };

    /** Works out the change and checks the entered value. Returns { ok, qty, newStock, type, warn, noChange }. qty is always the amount to add / remove. */
    function recalc() {
      qtyEl.style.borderColor = ''; qtyEl.style.boxShadow = ''; newEl.style.color = '';
      const count = adjMode === 'count';
      const result = { ok: false, qty: NaN, newStock: NaN, type: typeEl.value, warn: '' };
      modal.querySelector('#adj-qty-label').textContent = count ? 'Counted stock (what is on the shelf now)' : (LABELS[typeEl.value] || 'Quantity');
      modal.querySelector('#adj-new-label').textContent = count ? 'Difference (calculated)' : 'New stock (calculated)';
      modal.querySelector('#adj-type-label').textContent = count ? 'Why is there less stock?' : 'What happened? (current condition)';
      const addOpt = typeEl.querySelector('option[value="ADJUSTMENT_IN"]'); if (addOpt) addOpt.disabled = count;
      typeField.style.display = count ? 'none' : ''; // in count mode it only appears when stock turns out to be LOWER
      if (!selected || !current) { newEl.value = ''; showMsg('', ''); return result; }
      const raw = String(qtyEl.value).trim();
      if (raw === '') { newEl.value = ''; showMsg('', ''); return result; }
      const entered = Number(raw);
      const qty = uk ? uk.base(entered) : entered;
      const bad = (text) => {
        qtyEl.style.borderColor = '#d93025'; qtyEl.style.boxShadow = '0 0 0 3px rgba(217,48,37,.25)';
        newEl.value = ''; showMsg('error', text); return result;
      };
      if (!Number.isFinite(qty)) return bad('Enter a valid number.');
      if (qty > 1000000) return bad('That quantity is too large. Check the number you typed.');

      if (count) {
        if (qty < 0) return bad('The counted stock cannot be below 0.');
        if (qty !== 0 && (uk ? !uk.validBase(qty) : !Number.isInteger(qty))) return bad(fracOk() ? 'That makes a part of a single item. Enter a whole number of items.' : 'Enter a whole number (no decimals).');
        const diff = Math.round((qty - current.quantity) * 1000) / 1000;
        if (diff === 0) { newEl.value = '0  (no difference)'; showMsg('warn', `Your count matches the system (${current.quantity}). Nothing to adjust.`); return { ...result, newStock: qty, noChange: true }; }
        const up = diff > 0; const amount = Math.abs(diff);
        if (!up && !['ADJUSTMENT_OUT', 'DAMAGE', 'EXPIRED', 'LOST'].includes(typeEl.value)) typeEl.value = 'ADJUSTMENT_OUT';
        typeField.style.display = up ? 'none' : ''; // stock is lower: let them say why (counted less / damaged / expired / lost)
        newEl.value = `${up ? '+' : '−'}${amount}  (${amount} ${up ? 'extra' : 'missing'})`;
        let warn = '';
        if (up && amount >= 1000 && amount > current.quantity * 10) warn = `Large increase: stock goes from ${current.quantity} to ${qty}. Make sure ${qty} is right.`;
        else if (!up && qty < current.reserved) warn = `${current.reserved} unit(s) are reserved for orders - the counted stock ${qty} is below that.`;
        else if (qty === 0) warn = 'This will leave the product out of stock.';
        showMsg(warn ? 'warn' : '', warn);
        return { ok: true, qty: amount, newStock: qty, type: up ? 'ADJUSTMENT_IN' : typeEl.value, warn, diff };
      }

      if (qty <= 0) return bad('Quantity must be more than 0. Choose "Remove stock" to reduce stock.');
      if (uk ? !uk.validBase(qty) : !Number.isInteger(qty)) return bad(fracOk() ? 'That makes a part of a single item. Enter a whole number of items.' : 'Enter a whole number (no decimals).');
      const add = typeEl.value === 'ADJUSTMENT_IN';
      if (!add && qty > current.quantity) return bad(`You cannot remove ${qty}: only ${current.quantity} in stock. New stock cannot go below 0.`);
      const newStock = add ? current.quantity + qty : current.quantity - qty;
      newEl.value = `${Math.round(newStock * 1000) / 1000}  (${add ? '+' : '−'}${qty})`;
      let warn = '';
      if (add && qty >= 1000 && qty > current.quantity * 10) warn = `Large increase: stock goes from ${current.quantity} to ${newStock}. Make sure ${qty} is right.`;
      else if (!add && newStock < current.reserved) warn = `${current.reserved} unit(s) are reserved for orders - new stock ${newStock} is below that.`;
      else if (!add && newStock === 0) warn = 'This will leave the product out of stock.';
      showMsg(warn ? 'warn' : '', warn);
      return { ok: true, qty, newStock, type: typeEl.value, warn };
    }

    function setMode(mode) {
      adjMode = mode;
      modal.querySelectorAll('#adj-mode [data-mode]').forEach((b) => { const on = b.dataset.mode === mode; b.classList.toggle('btn-primary', on); b.classList.toggle('btn-secondary', !on); });
      modal.querySelector('#adj-mode-hint').textContent = mode === 'count'
        ? 'Type the stock you actually counted. The system works out how many are extra or missing and corrects the stock.'
        : 'Say how many to add or remove.';
      if (mode === 'count' && !reasonEl.value.trim()) reasonEl.value = 'Physical stock count';
      if (mode === 'delta' && reasonEl.value === 'Physical stock count') reasonEl.value = '';
      qtyEl.value = ''; recalc(); syncBatchUI();
      setTimeout(() => qtyEl.focus(), 30);
    }
    modal.querySelector('#adj-mode').addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b && b.dataset.mode !== adjMode) setMode(b.dataset.mode); });

    async function loadCurrent() {
      const my = ++loadSeq;
      current = null;
      curEl.textContent = '…'; curHint.textContent = 'Loading current stock…';
      recalc();
      if (!selected) { curEl.textContent = '—'; curHint.textContent = 'Select a product to see its current stock.'; return; }
      try {
        const c = await fetchCurrentStock(selected.product, selected.variant, pool());
        if (my !== loadSeq) return;
        current = c;
        curEl.textContent = String(c.quantity);
        curHint.textContent = `${pool() === 'WAREHOUSE' ? 'Warehouse' : 'Shop'} stock in this branch${c.reserved ? ` · ${c.reserved} reserved` : ''}.`;
      } catch (err) {
        if (my !== loadSeq) return;
        curEl.textContent = '?';
        curHint.innerHTML = '<span style="color:#b3140a;font-weight:600">Could not load current stock.</span> <a href="#" id="adj-retry">Try again</a>';
        const r = modal.querySelector('#adj-retry'); if (r) r.addEventListener('click', (e) => { e.preventDefault(); loadCurrent(); });
      }
      recalc();
    }

    const select = ({ product, variant }) => {
      selected = { product, variant: variant || null };
      if (uk) uk.setProduct(product);
      modal.querySelector('#selected-product').innerHTML = `<span class="badge badge-info">${window.UI.escapeHtml(variant ? `${product.name} (${Object.values(variant.attributes || {}).join(', ')})` : product.name)}</span>`;
      loadCurrent();
      loadBatches();
      setTimeout(() => qtyEl.focus(), 50);
    };

    modal.querySelector('[data-action="cancel"]').addEventListener('click', window.UI.closeModal);
    modal.querySelector('#pick-product-btn').addEventListener('click', () => {
      pickProduct({ title: 'Select a product to adjust', onSelect: select });
    });
    typeEl.addEventListener('change', () => { recalc(); syncBatchUI(); });
    qtyEl.addEventListener('input', () => { recalc(); syncBatchUI(); });
    setMode('delta'); // paints labels and the active switch
    if (locEl) locEl.addEventListener('change', () => { loadCurrent(); loadBatches(); });
    // block characters that make no sense in a whole-number quantity (e, +, -, .)
    qtyEl.addEventListener('keydown', (e) => { if ((fracOk() ? ['e', 'E', '+', '-'] : ['e', 'E', '+', '-', '.', ',']).includes(e.key)) e.preventDefault(); });
    qtyEl.addEventListener('wheel', () => qtyEl.blur(), { passive: true });

    if (preset) {
      if (locEl && preset.location) locEl.value = preset.location;
      select({ product: preset.product, variant: preset.variant });
    }

    let saving = false;
    const requestId = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : `adj-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    saveBtn.addEventListener('click', async () => {
      if (saving) return; // a second tap while it is working does nothing
      saving = true;
      window.UI.setButtonLoading(saveBtn, true, 'Saving…'); // react the instant it is tapped; the checks below happen while it spins
      try {
        if (!selected) return window.UI.toast.error('Select a product first');
        if (!current) return window.UI.toast.error('Current stock is not loaded yet - wait a moment or try again');
        let r = recalc();
        if (!String(qtyEl.value).trim()) { window.UI.toast.error(adjMode === 'count' ? 'Enter the counted stock' : 'Enter the quantity'); qtyEl.focus(); return; }
        if (r.noChange) { window.UI.toast.error('Your count matches the stock already recorded - nothing to adjust'); return; }
        if (!r.ok) { window.UI.toast.error(msgEl.textContent || 'Check the quantity'); qtyEl.focus(); return; }
        if (adjMode === 'count' && !reasonEl.value.trim()) reasonEl.value = 'Physical stock count';
        if (!reasonEl.value.trim()) { window.UI.toast.error('Enter the reason'); reasonEl.focus(); return; }

        // the stock may have changed (a sale) while the window was open: re-read it and re-check BEFORE asking to confirm
        try {
          const fresh = await fetchCurrentStock(selected.product, selected.variant, pool());
          if (fresh.quantity !== current.quantity) {
            current = fresh; curEl.textContent = String(fresh.quantity); recalc();
            window.UI.toast.error(`Stock changed to ${fresh.quantity} while you were working. Check the new value and save again.`);
            return;
          }
        } catch { /* the server still validates */ }

        const bf = batchFields(r.type, r.qty);
        if (bf.error) { window.UI.toast.error(bf.error); batchSel.focus(); return; }
        const up = r.type === 'ADJUSTMENT_IN';
        const name = selected.variant ? `${selected.product.name} (${Object.values(selected.variant.attributes || {}).join(', ')})` : selected.product.name;
        const message = adjMode === 'count'
          ? `${name}: you counted ${r.newStock}, the system had ${current.quantity}. ${r.qty} ${up ? 'extra will be added' : 'missing will be removed'} so the stock becomes ${r.newStock}.${r.warn ? ` ${r.warn}` : ''}`
          : `${name}: ${up ? 'add' : 'remove'} ${r.qty}. Stock changes from ${current.quantity} to ${r.newStock}.${r.warn ? ` ${r.warn}` : ''}`;
        const batchNote = bf.note ? ` ${bf.note}` : '';
        const adjBig = up && (Number(r.qty) > BIG_QTY || (Number(r.newStock) > BIG_QTY && Number(current.quantity) <= BIG_QTY));
        if (up && (Number(r.qty) >= HARD_QTY || Number(r.newStock) >= HARD_QTY)) { window.UI.toast.error(`A stock of ${Number(r.newStock).toLocaleString()} is not possible. It looks like a barcode. Type the real quantity.`); qtyEl.focus(); return; }
        const ok = await window.UI.confirmDialog({ title: adjBig ? 'Abnormal quantity: check before saving' : 'Confirm stock change', message: (adjBig ? `WARNING: this makes the stock more than ${BIG_QTY.toLocaleString()}. A barcode typed as the quantity gives numbers like this. ${message}` : message) + batchNote, confirmText: adjBig ? 'Yes, it is correct' : 'Yes, save', danger: !up || adjBig });
        if (!ok) return;

        const values = window.UI.serializeForm(form);
        const adjReason = `${values.reason || reasonEl.value.trim()}${adjBig ? ' [HIGH-QTY CONFIRMED]' : ''}`;
        await postOrQueue('/inventory/adjust', {
          branchId, productId: selected.product._id, variantId: selected.variant?._id,
          type: r.type,
          // counted stock is sent as the exact difference in the base unit; add/remove keeps the unit the user chose
          quantity: adjMode === 'count' ? r.qty : (uk ? uk.entered() : r.qty),
          unitId: adjMode === 'count' ? undefined : (uk ? uk.unitId() : undefined),
          reason: adjReason,
          location: wh() ? (values.location || 'RETAIL') : undefined,
          clientRequestId: requestId, // the server applies one request id once, so a double tap or retry cannot adjust twice
          ...(bf.fields || {}),
        }, () => {
          if (selected.variant) throw new Error('Variants can only be adjusted when the till is online.');
          if (pool() === 'WAREHOUSE') throw new Error('Warehouse stock can only be adjusted when the till is online.');
          return IO().adjust({ product: selected.product, payload: { productId: selected.product._id, quantity: r.qty, adjustType: r.type, reason: adjReason, ...(bf.fields || {}) } });
        });
        if (ioActive()) window.UI.toast.info('Saved on this till. It uploads when the internet is back.');
        window.UI.toast.success(adjMode === 'count' ? `Stock corrected: ${current.quantity} → ${r.newStock} (${up ? '+' : '−'}${r.qty})` : `Stock adjusted: ${current.quantity} → ${r.newStock}`);
        window.UI.closeModal();
        afterChange();
      } catch (err) {
        window.UI.toast.error(err.message);
      } finally {
        saving = false;
        window.UI.setButtonLoading(saveBtn, false);
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * New transfer modal
   * ------------------------------------------------------------------ */
  function openTransferModal() {
    const items = []; // { product, variant, quantity }

    const modal = window.UI.openModal({
      title: 'New stock transfer',
      maxWidth: '600px',
      bodyHtml: `
        <form id="transfer-form">
          <div class="form-row">
            <div class="field">
              <label>From branch</label>
              <select class="select" name="fromBranchId" required>${branchesCache.map((b) => `<option value="${b._id}">${window.UI.escapeHtml(b.name)}</option>`).join('')}</select>
            </div>
            <div class="field">
              <label>To branch</label>
              <select class="select" name="toBranchId" required>${branchesCache.map((b) => `<option value="${b._id}">${window.UI.escapeHtml(b.name)}</option>`).join('')}</select>
            </div>
          </div>
          <div class="field">
            <label>Items</label>
            <div id="transfer-items"></div>
            <button type="button" class="btn btn-secondary btn-sm" id="add-item-btn">${window.Icons.get('plus')} Add item</button>
          </div>
          <div class="field"><label>Notes <span class="text-muted">(optional)</span></label><textarea class="textarea" name="notes"></textarea></div>
        </form>
      `,
      footerHtml: `
        <button class="btn btn-secondary" data-action="cancel">Cancel</button>
        <button class="btn btn-primary" data-action="save" id="transfer-save-btn">Request transfer</button>
      `,
    });

    function renderItems() {
      const el = modal.querySelector('#transfer-items');
      if (!items.length) {
        el.innerHTML = '<p class="text-sm text-muted">No items added yet.</p>';
        return;
      }
      el.innerHTML = items.map((it, i) => `
        <div class="flex items-center gap-2" style="margin-bottom: var(--space-2)">
          <span class="text-sm" style="flex:1">${window.UI.escapeHtml(it.product.name)}${it.variant ? ` <span class="text-muted">(${Object.values(it.variant.attributes || {}).join(', ')})</span>` : ''}</span>
          <input class="input" type="number" min="1" value="${it.quantity}" data-item-qty="${i}" style="width:80px; height:36px" />
          <button type="button" class="btn btn-ghost btn-sm btn-icon" data-remove-item="${i}">${window.Icons.get('trash')}</button>
        </div>
      `).join('');

      el.querySelectorAll('[data-item-qty]').forEach((input) => {
        input.addEventListener('change', () => { items[Number(input.dataset.itemQty)].quantity = Number(input.value); });
      });
      el.querySelectorAll('[data-remove-item]').forEach((btn) => {
        btn.addEventListener('click', () => { items.splice(Number(btn.dataset.removeItem), 1); renderItems(); });
      });
    }
    renderItems();

    modal.querySelector('#add-item-btn').addEventListener('click', () => {
      window.ProductPicker.open({
        onSelect: ({ product, variant }) => {
          items.push({ product, variant, quantity: 1 });
          renderItems();
        },
      });
    });

    modal.querySelector('[data-action="cancel"]').addEventListener('click', window.UI.closeModal);
    modal.querySelector('[data-action="save"]').addEventListener('click', async () => {
      const form = modal.querySelector('#transfer-form');
      if (!form.reportValidity()) return;
      if (!items.length) return window.UI.toast.error('Add at least one item');

      const raw = window.UI.serializeForm(form);
      if (raw.fromBranchId === raw.toBranchId) return window.UI.toast.error('Source and destination must be different branches');

      const btn = document.getElementById('transfer-save-btn');
      window.UI.setButtonLoading(btn, true, 'Requesting…');
      try {
        await window.Api.post('/transfers', {
          fromBranchId: raw.fromBranchId,
          toBranchId: raw.toBranchId,
          notes: raw.notes,
          items: items.map((it) => ({ productId: it.product._id, variantId: it.variant?._id, quantity: it.quantity })),
        });
        window.UI.toast.success('Transfer requested');
        window.UI.closeModal();
        const tabBtn = document.querySelector('[data-view="transfers"]'); if (tabBtn) tabBtn.click(); else afterChange();
      } catch (err) {
        window.UI.toast.error(err.message);
      } finally {
        window.UI.setButtonLoading(btn, false);
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Move stock between warehouse and retail (same branch)
   * ------------------------------------------------------------------ */
  function openMoveModal() {
    const branchId = window.AppShell.getActiveBranchId();
    if (!branchId) return window.UI.toast.error('Select a branch first');
    const items = []; // { product, variant, quantity, serialsText }

    const modal = window.UI.openModal({
      title: `Move stock · ${window.AppShell.getActiveBranchName?.() || 'this branch'}`,
      maxWidth: '640px',
      bodyHtml: `
        <form id="move-form">
          <div class="field">
            <label>Direction</label>
            <select class="select" name="direction">
              <option value="WAREHOUSE>RETAIL">Warehouse &rarr; Retail (restock the shop floor)</option>
              <option value="RETAIL>WAREHOUSE">Retail &rarr; Warehouse (return to the store)</option>
            </select>
          </div>
          <div class="field">
            <label>Items</label>
            <div id="move-items"></div>
            <button type="button" class="btn btn-secondary btn-sm" id="move-add-btn">${window.Icons.get('plus')} Add item</button>
          </div>
          <div class="field"><label>Notes <span class="text-muted">(optional)</span></label><textarea class="textarea" name="notes" maxlength="500"></textarea></div>
        </form>`,
      footerHtml: `
        <button class="btn btn-secondary" data-action="cancel">Cancel</button>
        <button class="btn btn-primary" data-action="save" id="move-save-btn">Move stock</button>`,
    });

    function renderItems() {
      const el = modal.querySelector('#move-items');
      if (!items.length) { el.innerHTML = '<p class="text-sm text-muted">No items added yet.</p>'; return; }
      el.innerHTML = items.map((it, i) => `
        <div style="margin-bottom:var(--space-3); padding-bottom:var(--space-3); border-bottom:1px solid var(--color-border)">
          <div class="flex items-center gap-2">
            <span class="text-sm" style="flex:1">${esc(it.product.name)}${it.variant ? ` <span class="text-muted">(${esc(variantText(it.variant))})</span>` : ''}${it.product.trackSerialNumber ? ' <span class="badge badge-info">serials</span>' : ''}</span>
            <input class="input" type="number" min="0" step="any" value="${esc(it.quantity)}" data-qty="${i}" style="width:90px; height:36px" />
            <button type="button" class="btn btn-ghost btn-sm btn-icon" data-remove="${i}">${window.Icons.get('trash')}</button>
          </div>
          ${it.product.trackSerialNumber ? `<textarea class="textarea" data-serials="${i}" rows="2" placeholder="Serial numbers / IMEIs to move, one per line" style="margin-top:var(--space-2)">${esc(it.serialsText)}</textarea>` : ''}
        </div>`).join('');
      el.querySelectorAll('[data-qty]').forEach((x) => x.addEventListener('input', () => { items[Number(x.dataset.qty)].quantity = x.value; }));
      el.querySelectorAll('[data-serials]').forEach((x) => x.addEventListener('input', () => { items[Number(x.dataset.serials)].serialsText = x.value; }));
      el.querySelectorAll('[data-remove]').forEach((x) => x.addEventListener('click', () => { items.splice(Number(x.dataset.remove), 1); renderItems(); }));
    }
    renderItems();

    modal.querySelector('#move-add-btn').addEventListener('click', () => {
      window.ProductPicker.open({
        title: 'Select a product to move',
        onSelect: ({ product, variant }) => { items.push({ product, variant, quantity: 1, serialsText: '' }); renderItems(); },
      });
    });
    modal.querySelector('[data-action="cancel"]').addEventListener('click', window.UI.closeModal);

    modal.querySelector('[data-action="save"]').addEventListener('click', async () => {
      if (!items.length) return window.UI.toast.error('Add at least one item');
      const raw = window.UI.serializeForm(modal.querySelector('#move-form'));
      const [fromLocation, toLocation] = String(raw.direction || 'WAREHOUSE>RETAIL').split('>');
      const lines = [];
      for (const it of items) {
        const qty = Number(it.quantity);
        if (!(qty > 0)) return window.UI.toast.error(`Enter a quantity for ${it.product.name}`);
        const line = { productId: it.product._id, variantId: it.variant?._id, quantity: qty };
        if (it.product.trackSerialNumber) {
          const serials = splitList(it.serialsText);
          if (!Number.isInteger(qty)) return window.UI.toast.error(`${it.product.name}: serial-tracked units must be whole numbers`);
          if (serials.length !== qty) return window.UI.toast.error(`${it.product.name}: enter ${qty} serial number(s) - you entered ${serials.length}`);
          line.serialNumbers = serials;
        }
        lines.push(line);
      }
      const btn = document.getElementById('move-save-btn');
      window.UI.setButtonLoading(btn, true, 'Moving…');
      try {
        await window.Api.post('/warehouse/transfers', { branchId, fromLocation, toLocation, items: lines, notes: raw.notes || undefined });
        window.UI.toast.success(`Stock moved to ${locLabel(toLocation).toLowerCase()}`);
        window.UI.closeModal();
        state.page = 1;
        document.querySelector('[data-view="locmoves"]')?.click();
      } catch (err) {
        window.UI.toast.error(err.message);
      } finally {
        window.UI.setButtonLoading(btn, false);
      }
    });
  }
})();