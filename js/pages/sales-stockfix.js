/**
 * sales-stockfix.js  -  "Fix stock" window on the Sales screen.  Loaded before sales.js.
 *
 * When the cashier picks a product that is out of stock (or short), sales.js opens this window instead of silently
 * dropping the product from the cart. The cashier can:
 *   - Receive stock  (quantity, cost, batch number, expiry date)        -> same data as Inventory > Receive stock
 *   - Adjust stock   (count the shelf / add / remove / damaged ...)      -> same data as Inventory > Adjust stock
 *   - Cancel         (the product is taken out of the cart, as before)
 * ONLINE  : calls /inventory/receive and /inventory/adjust straight away.
 * OFFLINE : writes STOCK_RECEIVE / STOCK_ADJUST into the till's ordered outbox (Offline.stock); they upload with the
 *           sales when the internet is back, stock first, then the sale that needed it.
 *
 *   StockFix.open({ product, needed, available, offline }) -> Promise<{ action: 'received'|'adjusted'|'cancel', quantity? }>
 *   quantities returned are in the product's base unit (stock is always kept in the base unit).
 *   PACK / SINGLE: when the product is sold as a single unit AND as a wholesale pack (carton, bale, packet), a
 *   "Received as" picker (same as Inventory > Receive / Adjust stock) appears. SINGLE UNIT is always the default.
 */
(function (window) {
  'use strict';

  const CSS = `
  .sf-ov{position:fixed;inset:0;z-index:2600;background:rgba(15,23,42,.55);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px;animation:sfFade .15s ease-out}
  @keyframes sfFade{from{opacity:0}to{opacity:1}}
  @keyframes sfRise{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}
  .sf-card{width:100%;max-width:540px;max-height:calc(100vh - 32px);display:flex;flex-direction:column;background:var(--color-surface,#fff);color:var(--color-text,#0f172a);border-radius:18px;box-shadow:0 24px 70px rgba(2,6,23,.35),0 0 0 1px rgba(148,163,184,.25);overflow:hidden;animation:sfRise .2s ease-out;font-family:inherit}
  .sf-head{display:flex;gap:14px;align-items:flex-start;padding:18px 20px 14px;background:linear-gradient(135deg,#fff7ed 0%,#fff 70%);border-bottom:1px solid var(--color-border,#e5e7eb)}
  .sf-ico{flex:0 0 44px;height:44px;border-radius:12px;display:grid;place-items:center;font-size:20px;background:#fee2e2;color:#b91c1c}
  .sf-ico.warn{background:#fef3c7;color:#b45309}
  .sf-ttl{min-width:0;flex:1}
  .sf-ttl h3{margin:0;font-size:17px;font-weight:700;line-height:1.25;overflow-wrap:anywhere}
  .sf-ttl p{margin:3px 0 0;font-size:12.5px;color:var(--color-text-secondary,#64748b)}
  .sf-x{flex:0 0 auto;border:0;background:transparent;color:var(--color-text-secondary,#64748b);width:32px;height:32px;border-radius:8px;font-size:18px;cursor:pointer}
  .sf-x:hover{background:rgba(100,116,139,.12)}
  .sf-body{padding:16px 20px;overflow:auto;-webkit-overflow-scrolling:touch}
  .sf-net{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:600;padding:3px 9px;border-radius:999px;margin-bottom:12px}
  .sf-net.on{background:#dcfce7;color:#166534}.sf-net.off{background:#fef3c7;color:#92400e}
  .sf-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px}
  .sf-stat{border:1px solid var(--color-border,#e5e7eb);border-radius:12px;padding:10px 12px;background:var(--color-bg,#f8fafc)}
  .sf-stat small{display:block;font-size:11px;letter-spacing:.03em;text-transform:uppercase;color:var(--color-text-secondary,#64748b);font-weight:600}
  .sf-stat b{display:block;font-size:21px;line-height:1.2;margin-top:2px;font-variant-numeric:tabular-nums}
  .sf-stat.bad b{color:#b91c1c}.sf-stat.ok b{color:#15803d}
  .sf-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border-radius:12px;background:var(--color-bg,#f1f5f9);margin-bottom:14px}
  .sf-tab{border:0;background:transparent;padding:10px 8px;border-radius:9px;font-weight:600;font-size:14px;color:var(--color-text-secondary,#475569);cursor:pointer;display:flex;align-items:center;justify-content:center;gap:7px}
  .sf-tab.on{background:var(--color-surface,#fff);color:var(--color-primary,#2563eb);box-shadow:0 1px 4px rgba(15,23,42,.14)}
  .sf-tab[disabled]{opacity:.45;cursor:not-allowed}
  .sf-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .sf-f{margin-bottom:12px;min-width:0}
  .sf-f label{display:block;font-size:12.5px;font-weight:600;margin-bottom:5px;color:var(--color-text,#1e293b)}
  .sf-f label i{font-style:normal;font-weight:500;color:var(--color-text-secondary,#64748b)}
  .sf-f label em{font-style:normal;color:#dc2626;margin-left:2px}
  .sf-in{width:100%;box-sizing:border-box;height:42px;padding:0 12px;border:1.5px solid var(--color-border,#d1d5db);border-radius:10px;font-size:15px;background:var(--color-surface,#fff);color:inherit;font-family:inherit;transition:border-color .12s,box-shadow .12s}
  .sf-in:focus{outline:0;border-color:var(--color-primary,#2563eb);box-shadow:0 0 0 3px rgba(37,99,235,.18)}
  .sf-in.bad{border-color:#dc2626;box-shadow:0 0 0 3px rgba(220,38,38,.14)}
  .sf-in.big{height:50px;font-size:22px;font-weight:700;font-variant-numeric:tabular-nums}
  .sf-pre{position:relative}.sf-pre span{position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:13px;color:var(--color-text-secondary,#64748b);pointer-events:none}.sf-pre .sf-in{padding-left:46px}
  .sf-seg{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
  .sf-chip{border:1.5px solid var(--color-border,#d1d5db);background:var(--color-surface,#fff);color:inherit;padding:7px 12px;border-radius:999px;font-size:13px;font-weight:600;cursor:pointer}
  .sf-chip.on{border-color:var(--color-primary,#2563eb);background:rgba(37,99,235,.09);color:var(--color-primary,#2563eb)}
  .sf-chip.sm{padding:4px 10px;font-size:12px;font-weight:500}
  .sf-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px}
  .sf-after{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 14px;border-radius:12px;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-size:13.5px;margin-bottom:12px}
  .sf-after b{font-size:18px;font-variant-numeric:tabular-nums}
  .sf-after.bad{background:#fef2f2;border-color:#fecaca;color:#991b1b}
  .sf-after.warn{background:#fffbeb;border-color:#fde68a;color:#92400e}
  .sf-note{font-size:12.5px;line-height:1.45;color:var(--color-text-secondary,#64748b);margin:-4px 0 12px}
  .sf-lock{padding:14px;border-radius:12px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:14px;line-height:1.5}
  .sf-foot{display:flex;gap:10px;padding:14px 20px;border-top:1px solid var(--color-border,#e5e7eb);background:var(--color-bg,#f8fafc)}
  .sf-btn{flex:1;height:46px;border-radius:11px;border:1.5px solid transparent;font-weight:700;font-size:14.5px;cursor:pointer;font-family:inherit;display:flex;align-items:center;justify-content:center;gap:8px}
  .sf-btn.go{flex:1.6;background:var(--color-primary,#2563eb);color:#fff}
  .sf-btn.go:hover{filter:brightness(1.07)}
  .sf-btn.no{background:var(--color-surface,#fff);border-color:var(--color-border,#d1d5db);color:#b91c1c}
  .sf-btn.no:hover{background:#fef2f2;border-color:#fca5a5}
  .sf-btn[disabled]{opacity:.6;cursor:wait}
  @media(max-width:560px){
    .sf-ov{align-items:flex-end;padding:0}
    .sf-card{max-width:none;max-height:94vh;border-radius:20px 20px 0 0}
    .sf-row{grid-template-columns:1fr}
    .sf-row.keep{grid-template-columns:1fr 1fr}
    .sf-stat b{font-size:18px}
    .sf-foot{flex-direction:column-reverse}
  }
  @media(prefers-color-scheme:dark){
    :root:not([data-theme="light"]) .sf-head{background:linear-gradient(135deg,rgba(251,146,60,.12),transparent 70%)}
  }`;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => { const x = Math.round((Number(n) || 0) * 1000) / 1000; return x.toLocaleString(undefined, { maximumFractionDigits: 3 }); };
  const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

  function injectStyle() {
    if (document.getElementById('sf-style')) return;
    const st = document.createElement('style'); st.id = 'sf-style'; st.textContent = CSS; document.head.appendChild(st);
  }

  /** What the signed-in cashier may do. Offline the till's stored permission is used; online the normal permission map. */
  function abilities(offline) {
    const user = window.AppShell && window.AppShell.getUser && window.AppShell.getUser();
    const can = (perm) => { try { return !!window.Permissions.can(user, perm); } catch { return true; } };
    if (offline && window.Offline && window.Offline.stock) {
      const c = window.Offline.stock.caps();
      return { receive: c.canReceiveStock !== undefined ? !!c.canReceiveStock : can('inventory.receive'), adjust: c.canAdjustStock !== undefined ? !!c.canAdjustStock : can('inventory.adjust') };
    }
    return { receive: can('inventory.receive'), adjust: can('inventory.adjust') };
  }

  /* ------------------------------------------------------------------ *
   * SAFETY GUARDS (shared by the Sales screen)
   *  1. watchScans : a barcode scanner types like a very fast keyboard. While a stock / price window is open the scanner must
   *                  never fill its boxes (it used to put the next product's barcode in as the stock quantity). A burst of fast
   *                  keystrokes is thrown away, the box goes back to what it held, and the cashier is told.
   *  2. confirmBig : any stock quantity above BIG_QTY (10,000) must be re-typed to be accepted; BIG_QTY and above HARD_QTY is refused.
   * ------------------------------------------------------------------ */
  const BIG_QTY = 10000;       // above this a quantity is "abnormal" and has to be confirmed
  const HARD_QTY = 1000000;    // this much (or more) at a till is never real: it is a barcode / typing slip
  const SCAN_GAP_MS = 35;      // keys closer together than this are a scanner, not a person
  const SCAN_MIN_CHARS = 4;    // this many fast keys in a row = a scan
  const SCAN_LOCK_MS = 200;    // the rest of the burst (and its Enter) is swallowed for this long

  function watchScans(root, opts) {
    opts = opts || {};
    const include = opts.include || (() => true);
    let last = 0, run = 0, lockUntil = 0, lastToast = 0;
    const subject = (t) => !!t && ((root.contains(t) && include(t)) || (!!opts.includeBody && (t === document.body || t === document.documentElement)));
    const tell = () => {
      const n = Date.now();
      if (n - lastToast < 1500) return; lastToast = n;
      try { window.UI.toast.error(opts.message || 'Scanner input ignored. Finish or close this window first, then scan the next product.'); } catch { /* ignore */ }
      if (typeof opts.onScan === 'function') { try { opts.onScan(); } catch { /* ignore */ } }
    };
    let remove = null;
    const onKey = (e) => {
      if (!root.isConnected) { if (remove) remove(); return; } // its window is gone: stop listening
      const t = e.target;
      if (!subject(t) || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = String(e.key || '');
      const now = performance.now();
      if (now < lockUntil) { // still inside a scan: nothing of it may reach the boxes or press a button
        if (key.length === 1 || key === 'Enter' || key === 'Tab') { e.preventDefault(); e.stopPropagation(); }
        lockUntil = now + SCAN_LOCK_MS; last = now; return;
      }
      if (key.length !== 1) return;
      const gap = now - last; last = now;
      if (gap > SCAN_GAP_MS) { run = 1; if (t.tagName === 'INPUT') t._sfBase = t.value; return; } // a person typing: remember what the box held
      run += 1;
      if (run >= SCAN_MIN_CHARS) {
        run = 0; lockUntil = now + SCAN_LOCK_MS;
        e.preventDefault(); e.stopPropagation();
        if (t.tagName === 'INPUT' && typeof t._sfBase === 'string' && t.value !== t._sfBase) { t.value = t._sfBase; t.dispatchEvent(new Event('input', { bubbles: true })); }
        tell();
      }
    };
    // Soft keyboards / wedge scanners that do not send real key events: a number box that suddenly gains 6+ characters is not typing.
    const onInput = (e) => {
      const t = e.target;
      if (!subject(t) || t.tagName !== 'INPUT' || t.type !== 'number') return;
      const prev = typeof t._sfPrev === 'string' ? t._sfPrev : '';
      if (e.isTrusted && t.value.length - prev.length >= 6) { t.value = prev; t.dispatchEvent(new Event('input', { bubbles: true })); tell(); e.stopImmediatePropagation(); return; }
      t._sfPrev = t.value;
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('input', onInput, true);
    remove = () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('input', onInput, true); };
    return remove;
  }

  /** Does the typed quantity look like a product code (barcode / SKU of this product)? */
  function isCodeQty(raw, product, variant) {
    const digits = String(raw == null ? '' : raw).replace(/\D/g, '');
    if (digits.length < 6) return false;
    return [product && product.barcode, variant && variant.barcode, product && product.sku, variant && variant.sku]
      .filter(Boolean).map((v) => String(v).replace(/\D/g, '')).some((v) => v && v === digits);
  }

  /** "That is a lot of stock": the cashier must type the quantity again. Resolves true only on an exact re-type. */
  function confirmBig({ quantity, name, unit, title }) {
    return new Promise((resolve) => {
      injectStyle();
      const q = r3(quantity);
      const ov = document.createElement('div');
      ov.className = 'sf-ov'; ov.style.zIndex = '2700';
      ov.innerHTML = `
        <div class="sf-card" role="alertdialog" aria-modal="true" style="max-width:460px">
          <div class="sf-head"><div class="sf-ico"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i></div>
            <div class="sf-ttl"><h3>${esc(title || 'Abnormal stock quantity')}</h3><p>${esc(name || '')}</p></div></div>
          <div class="sf-body">
            <div class="sf-after bad" style="display:block"><b style="display:block;font-size:24px">${num(q)}${unit ? ' ' + esc(unit) : ''}</b>
              <span>is more than ${num(BIG_QTY)}. This is very likely a mistake (for example a barcode typed or scanned as the quantity).</span></div>
            <div class="sf-f"><label for="sf-big-in">To really save it, type <b>${num(q)}</b> again</label>
              <input id="sf-big-in" class="sf-in big" type="number" step="any" inputmode="decimal" autocomplete="off"></div>
          </div>
          <div class="sf-foot"><button type="button" class="sf-btn no" data-no>No, go back and correct it</button>
            <button type="button" class="sf-btn go" data-yes disabled>Yes, save ${num(q)}</button></div>
        </div>`;
      document.body.appendChild(ov);
      const inp = ov.querySelector('#sf-big-in'); const yes = ov.querySelector('[data-yes]');
      const stop = watchScans(ov, { message: 'Scanner input ignored. Type the quantity with the keyboard.' });
      const done = (v) => { stop(); document.removeEventListener('keydown', onKey, true); ov.remove(); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } };
      document.addEventListener('keydown', onKey, true);
      inp.addEventListener('input', () => { yes.disabled = !(Math.abs(Number(inp.value) - q) < 1e-9 && inp.value !== ''); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!yes.disabled) done(true); } });
      yes.addEventListener('click', () => { if (!yes.disabled) done(true); });
      ov.querySelector('[data-no]').addEventListener('click', () => done(false));
      setTimeout(() => inp.focus(), 40);
    });
  }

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

  const open = ({ product, needed, available, offline, manual, variant }) => new Promise((resolve) => {
    injectStyle();
    const ab = abilities(offline);
    const unit = product.unit && product.unit !== 'piece' ? product.unit : '';
    const availPromise = available && typeof available.then === 'function' ? available : null; // the window opens at once; the figure arrives a moment later
    let loadingAvail = !!availPromise;
    let avail = availPromise ? 0 : Math.max(0, Number(available) || 0);
    const need = Number(needed) || 0;
    let short = Math.max(0, r3(need - avail));
    const serial = !!product.trackSerialNumber;
    // Tracking flags: from the product, else from the copy this till remembered while online (the offline catalog can lack them).
    const trkKey = `pos.sf.trk:${product._id}`;
    let savedTrk = null; try { savedTrk = JSON.parse(localStorage.getItem(trkKey) || 'null'); } catch { /* none saved */ }
    const trackExp = !!product.trackExpiry || !!(savedTrk && savedTrk.e);
    const trackBatch = !!product.trackBatch || trackExp || !!(savedTrk && savedTrk.b);
    if (product.trackBatch || product.trackExpiry) { try { localStorage.setItem(trkKey, JSON.stringify({ b: !!(product.trackBatch || product.trackExpiry), e: !!product.trackExpiry })); } catch { /* optional */ } }
    const businessBatch = true; // a batch-tracked product always needs its batch number, online or offline
    let tab = ab.receive ? 'receive' : (ab.adjust ? 'adjust' : 'none');
    let mode = 'count'; // adjust: count | add | remove
    let removeType = 'ADJUSTMENT_OUT';
    let busy = false;
    let uk = null; // unit picker (Single / pack) - same kit as Inventory receive & adjust

    /* ---- batch-tracked products: an adjustment names ONE batch; the server moves that batch and the total together ---- */
    const OUT_TYPES = ['ADJUSTMENT_OUT', 'DAMAGE', 'EXPIRED', 'LOST'];
    const adjRequestId = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : `sf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let adjBatches = []; let adjBatchState = ''; let adjBatchKey = ''; // state: '' loading | ok | cached | error
    const adjCacheKey = (branchId) => `adjBatches:${branchId}:${product._id}:${variant ? variant._id : ''}:RETAIL`; // same cache as Inventory > Adjust stock
    const isExpiredB = (b) => !!b.expiryDate && new Date(b.expiryDate) < new Date(new Date().toISOString().slice(0, 10));
    const adjBatchLabel = (b) => `${b.batchNumber} · ${b.quantity} in stock${b.expiryDate ? ` · expires ${String(b.expiryDate).slice(0, 10)}` : ''}${isExpiredB(b) ? ' · EXPIRED' : ''}`;
    const pickedAdjBatch = () => { const el = $('#sf-adjbatch'); return el ? (adjBatches.find((b) => b._id === el.value) || null) : null; };
    async function loadAdjBatches() {
      if (!trackBatch || serial || !ab.adjust) return;
      const branchId = window.AppShell && window.AppShell.getActiveBranchId && window.AppShell.getActiveBranchId();
      const vid = variant ? String(variant._id) : '';
      if (!offline) {
        try {
          const { data } = await window.Api.get('/batches', { branchId, productId: product._id, status: 'active', location: 'RETAIL', limit: 100 }, { fresh: true });
          adjBatches = (data.items || []).filter((b) => String(b.variantId || '') === vid);
          adjBatchState = 'ok';
          try { localStorage.setItem(adjCacheKey(branchId), JSON.stringify(adjBatches)); } catch { /* cache is optional */ }
        } catch { /* fall back to the saved list below */ }
      }
      if (adjBatchState !== 'ok') {
        try { const c = JSON.parse(localStorage.getItem(adjCacheKey(branchId)) || 'null'); if (Array.isArray(c)) { adjBatches = c; adjBatchState = 'cached'; } } catch { /* none saved */ }
        if (!adjBatchState) adjBatchState = 'error';
      }
      fillAdjBatch(true);
    }
    /** The batch part of an adjustment, or { error }. Checked here for quick feedback; the server enforces the same rules. */
    function adjBatchFields(type, qty) {
      if (!trackBatch) return {};
      if (adjBatchState !== 'ok' && adjBatchState !== 'cached') return { error: adjBatchState === 'error' ? (offline ? 'No batch list is saved on this till for this product. Open it once while online to adjust it offline.' : 'The batches could not be loaded. Close this window and try again.') : 'Loading the batches, one moment…' };
      const v = ($('#sf-adjbatch') || {}).value;
      if (OUT_TYPES.includes(type)) {
        if (!v) return { error: 'Select the batch to remove the stock from' };
        if (v === '__none') return { fields: { unbatched: true } };
        const b = pickedAdjBatch(); if (!b) return { error: 'That batch is not available. Select another.' };
        if (qty > b.quantity) return { error: `Batch ${b.batchNumber} only has ${b.quantity} unit(s). You cannot remove ${qty} from it.` };
        return { fields: { batchId: b._id } };
      }
      if (!v) return { error: 'Select the batch to add the stock to, or choose "New batch…"' };
      if (v === '__new') {
        const num = String(($('#sf-nb-num') || {}).value || '').trim(); const exp = ($('#sf-nb-exp') || {}).value;
        if (!num) return { error: 'Enter the batch number for the new batch' };
        if (trackExp && !exp) return { error: 'Enter the expiry date for the new batch' };
        return { fields: { batchNumber: num, ...(exp ? { expiryDate: exp } : {}) } };
      }
      const b = pickedAdjBatch(); if (!b) return { error: 'That batch is not available. Select another.' };
      return { fields: { batchId: b._id } };
    }

    const ov = document.createElement('div');
    ov.className = 'sf-ov';
    ov.innerHTML = `
      <div class="sf-card" role="dialog" aria-modal="true" aria-labelledby="sf-title">
        <div class="sf-head">
          <div class="sf-ico ${manual ? '' : (avail > 0 ? 'warn' : '')}" ${manual ? 'style="background:#dbeafe;color:#1d4ed8"' : ''}><i class="fa-solid ${manual ? 'fa-boxes-stacked' : (avail > 0 ? 'fa-triangle-exclamation' : 'fa-box-open')}" aria-hidden="true"></i></div>
          <div class="sf-ttl">
            <h3 id="sf-title">${esc(product.name)}${variant ? ` (${esc(Object.values(variant.attributes || {}).join(', '))})` : ''}${manual ? '' : (avail > 0 ? ' is running low' : ' is out of stock')}</h3>
            <p>${esc((variant ? variant.sku : product.sku) ? `SKU ${variant ? variant.sku : product.sku} · ` : '')}${manual ? 'View, receive or adjust the stock without leaving the till.' : 'Fix the stock here and carry on with the sale.'}</p>
          </div>
          <button type="button" class="sf-x" data-x aria-label="Cancel and remove from cart">&times;</button>
        </div>
        <div class="sf-body">
          <span class="sf-net ${offline ? 'off' : 'on'}"><i class="fa-solid ${offline ? 'fa-cloud-slash' : 'fa-cloud-check'}" aria-hidden="true"></i>${offline ? 'Offline: saved on this till, uploads when internet returns' : 'Online: stock updates immediately'}</span>
          <div class="sf-stats" ${manual ? 'style="grid-template-columns:1fr"' : ''}>
            <div class="sf-stat ${avail > 0 ? 'ok' : 'bad'}" id="sf-stat-avail"><small>In stock now</small><b>${loadingAvail ? '…' : num(avail)}</b></div>
            ${manual ? '' : `<div class="sf-stat"><small>In cart</small><b>${num(need)}</b></div>
            <div class="sf-stat bad"><small>Short by</small><b>${num(short)}</b></div>`}
          </div>
          <div id="sf-main"></div>
        </div>
        <div class="sf-foot">
          <button type="button" class="sf-btn no" data-cancel><i class="fa-solid ${manual ? 'fa-xmark' : 'fa-trash-can'}" aria-hidden="true"></i><span>${manual ? 'Close' : (avail > 0 ? `Keep ${num(avail)} only` : 'Remove from cart')}</span></button>
          <button type="button" class="sf-btn go" data-go><i class="fa-solid fa-check" aria-hidden="true"></i><span></span></button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    // A scanner must NEVER fill this window (it used to type the next product's barcode in as the stock quantity).
    const stopScan = watchScans(ov, { include: (el) => el.id !== 'sf-batch' && el.id !== 'sf-nb-num', includeBody: true, message: 'Scanner input ignored. Finish or cancel this stock window first, then scan the next product.' });
    const $ = (s) => ov.querySelector(s);
    const main = $('#sf-main'); const goBtn = $('[data-go]');

    const finish = (res) => { stopScan(); document.removeEventListener('keydown', onKey, true); ov.remove(); resolve(res); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (!busy) finish({ action: 'cancel' }); } };
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov && !busy) finish({ action: 'cancel' }); });
    $('[data-x]').addEventListener('click', () => { if (!busy) finish({ action: 'cancel' }); });
    $('[data-cancel]').addEventListener('click', () => { if (!busy) finish({ action: 'cancel' }); });

    const tabsHtml = () => `<div class="sf-tabs" role="tablist">
      <button type="button" class="sf-tab ${tab === 'receive' ? 'on' : ''}" data-tab="receive" ${ab.receive ? '' : 'disabled'}><i class="fa-solid fa-truck-ramp-box" aria-hidden="true"></i>Receive stock</button>
      <button type="button" class="sf-tab ${tab === 'adjust' ? 'on' : ''}" data-tab="adjust" ${ab.adjust ? '' : 'disabled'}><i class="fa-solid fa-sliders" aria-hidden="true"></i>Adjust stock</button></div>`;

    const receiveHtml = () => `
      <div class="sf-row">
        <div class="sf-f"><label for="sf-qty">Quantity received${unit ? ` <i>(${esc(unit)})</i>` : ''}<em>*</em></label><input id="sf-qty" class="sf-in big" type="number" min="0" step="any" inputmode="decimal" value="${short || ''}" autocomplete="off"></div>
        <div class="sf-f"><label for="sf-cost">Cost price <i>per ${esc(unit || 'unit')}, optional</i></label><div class="sf-pre"><span>${esc((window.UI && window.UI.currencySymbol && window.UI.currencySymbol()) || 'KES')}</span><input id="sf-cost" class="sf-in" type="number" min="0" step="0.01" inputmode="decimal" autocomplete="off"></div></div>
      </div>
      <div class="sf-row">
        <div class="sf-f"><label for="sf-batch">Batch number ${trackBatch && businessBatch ? '<em>*</em>' : '<i>(optional)</i>'}</label><div id="sf-lastbatch" style="color:#2563eb;font-size:12.5px;font-weight:700;margin:0 0 4px"></div><input id="sf-batch" class="sf-in" maxlength="60" autocomplete="off" placeholder="e.g. LOT-2411"></div>
        <div class="sf-f"><label for="sf-exp">Expiry date ${trackExp ? '<em>*</em>' : '<i>(optional)</i>'}</label><input id="sf-exp" class="sf-in" type="date"></div>
      </div>
      ${trackExp ? '<p class="sf-note">This product tracks expiry. Leave the batch number empty to use one based on the expiry date.</p>' : ''}
      <div class="sf-f"><label for="sf-reason">Reason <i>(optional)</i></label><input id="sf-reason" class="sf-in" maxlength="200" value="Received at till" autocomplete="off"></div>
      <div class="sf-after" id="sf-after"></div>`;

    const adjustHtml = () => `
      <div class="sf-seg" role="tablist">
        <button type="button" class="sf-chip ${mode === 'count' ? 'on' : ''}" data-mode="count">Set counted stock</button>
        <button type="button" class="sf-chip ${mode === 'add' ? 'on' : ''}" data-mode="add">Add units</button>
        <button type="button" class="sf-chip ${mode === 'remove' ? 'on' : ''}" data-mode="remove">Remove units</button>
      </div>
      ${mode === 'remove' ? `<div class="sf-f"><label for="sf-type">What happened?</label><select id="sf-type" class="sf-in">
        <option value="ADJUSTMENT_OUT" ${removeType === 'ADJUSTMENT_OUT' ? 'selected' : ''}>Correction (counted less)</option><option value="DAMAGE" ${removeType === 'DAMAGE' ? 'selected' : ''}>Damaged</option>
        <option value="EXPIRED" ${removeType === 'EXPIRED' ? 'selected' : ''}>Expired</option><option value="LOST" ${removeType === 'LOST' ? 'selected' : ''}>Lost / stolen</option></select></div>` : ''}
      <div class="sf-f"><label for="sf-qty">${mode === 'count' ? 'Counted on the shelf now' : (mode === 'add' ? 'Quantity to add' : 'Quantity to remove')}${unit ? ` <i>(${esc(unit)})</i>` : ''}<em>*</em></label>
        <input id="sf-qty" class="sf-in big" type="number" min="0" step="any" inputmode="decimal" value="${mode === 'count' ? Math.max(need, 1) : (mode === 'add' ? (short || '') : '')}" autocomplete="off"></div>
      ${trackBatch ? `<div class="sf-f" id="sf-adjbatch-wrap"><label for="sf-adjbatch" id="sf-adjbatch-lbl">Batch <em>*</em></label><select id="sf-adjbatch" class="sf-in"></select>
        <div id="sf-newbatch" style="display:none;margin-top:8px"><div class="sf-f"><label for="sf-nb-num">New batch number <em>*</em></label><input id="sf-nb-num" class="sf-in" maxlength="64" autocomplete="off"></div>
        <div class="sf-f"><label for="sf-nb-exp">Expiry date ${trackExp ? '<em>*</em>' : '<i>(optional)</i>'}</label><input id="sf-nb-exp" class="sf-in" type="date"></div></div>
        <small id="sf-adjbatch-hint" class="sf-note"></small></div>` : ''}
      <div class="sf-f"><label for="sf-reason">Reason <em>*</em></label><input id="sf-reason" class="sf-in" maxlength="200" autocomplete="off" placeholder="e.g. Stock count correction">
        <div class="sf-chips">${['Stock count correction', 'Found stock on shelf', 'Not recorded earlier', 'Damaged', 'Expired'].map((t) => `<button type="button" class="sf-chip sm" data-reason="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>
      <div class="sf-after" id="sf-after"></div>`;

    const lockedHtml = () => `<div class="sf-lock"><b>You do not have permission to change stock.</b><br>Ask a manager to receive or adjust it, or remove the product from the cart.</div>`;
    const serialHtml = () => `<div class="sf-lock" style="background:#fffbeb;border-color:#fde68a;color:#92400e"><b>This product is serial / IMEI tracked.</b><br>Its stock needs the serial numbers, so receive it from Inventory. You can remove it from the cart for now.</div>`;

    function qtyEl() { return $('#sf-qty'); }
    function delta() { // signed change to stock from what is typed
      const q = Number(qtyEl() && qtyEl().value);
      if (!(q >= 0) || qtyEl().value === '') return NaN;
      if (mode === 'count' && tab !== 'receive') return r3(q - avail); // counted on the shelf: always single units
      const b = uk ? uk.base(q) : q; // typed in packs -> single units
      if (tab === 'receive') return b;
      return mode === 'add' ? b : -b;
    }
    function refreshAfter() {
      const box = $('#sf-after'); if (!box) return;
      const d = delta();
      if (Number.isNaN(d)) { box.className = 'sf-after warn'; box.innerHTML = '<span>Enter the quantity</span><b>—</b>'; goBtn.disabled = false; return; }
      const after = r3(avail + d);
      let cls = ''; let msg = `Stock after saving`;
      if (tab === 'adjust' && mode === 'count' && d === 0) { cls = 'warn'; msg = 'Same as the system figure, nothing to change'; }
      else if (after < 0) { cls = 'bad'; msg = 'Stock cannot go below zero'; }
      else if (after < need) { cls = 'warn'; msg = `Still ${num(need - after)} short for this cart`; }
      box.className = `sf-after ${cls}`; box.innerHTML = `<span>${esc(msg)}</span><b>${num(after)}</b>`;
    }
    function label() { goBtn.querySelector('span').textContent = tab === 'receive' ? (manual ? 'Receive stock' : 'Receive & continue sale') : tab === 'adjust' ? (manual ? 'Save adjustment' : 'Save adjustment & continue') : 'Close'; }

    /** Detects products sold as single unit AND wholesale pack and shows the "Received as" picker. Single unit is the default. */
    function attachUnits() {
      uk = null;
      const q = qtyEl();
      if (!q || serial || !window.UnitKit || !window.UnitKit.attachQtyUnit) return;
      if (tab === 'adjust' && mode === 'count') return; // a shelf count is always in single units
      try {
        uk = window.UnitKit.attachQtyUnit({ qtyInput: q, costInput: tab === 'receive' ? $('#sf-cost') : null, mode: tab === 'receive' ? 'receive' : 'adjust', onChange: () => refreshAfter() });
        uk.setProduct(product);
        const sel = main.querySelector('[data-uk-unit]');
        if (sel) { sel.value = ''; sel.dispatchEvent(new Event('change')); } // SINGLE UNIT FIRST, whatever the kit's default
      } catch { uk = null; }
    }

    let lastBatchP = null;
    function fillLastBatch() { // blue "Latest batch" line above the batch box
      const el = $('#sf-lastbatch'); if (!el) return;
      if (offline) { el.style.display = 'none'; return; }
      if (!lastBatchP) lastBatchP = latestBatchOf(product, variant, window.AppShell && window.AppShell.getActiveBranchId && window.AppShell.getActiveBranchId());
      el.textContent = 'Latest batch: checking…';
      lastBatchP.then((v) => {
        if (!el.isConnected) return;
        if (v === null) el.style.display = 'none';
        else el.textContent = v ? `Latest batch: ${v}` : 'Latest batch: none recorded yet';
      });
    }

    function fillAdjBatch(force) {
      const sel = $('#sf-adjbatch'); if (!sel) return;
      const d = delta();
      const out = mode === 'add' ? false : mode === 'remove' ? true : !(d > 0);
      const key = `${out}|${adjBatches.length}|${adjBatchState}`;
      const nb = $('#sf-newbatch');
      if (!force && key === adjBatchKey) { if (nb) nb.style.display = (!out && sel.value === '__new') ? '' : 'none'; return; }
      adjBatchKey = key;
      const prev = sel.value;
      const list = out ? adjBatches.filter((b) => b.quantity > 0) : adjBatches.filter((b) => !isExpiredB(b));
      sel.innerHTML = `<option value="">Select a batch…</option>${list.map((b) => `<option value="${esc(b._id)}">${esc(adjBatchLabel(b))}</option>`).join('')}`
        + (out ? '<option value="__none">No batch (older stock never put in a batch)</option>' : '<option value="__new">New batch…</option>');
      if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
      $('#sf-adjbatch-lbl').innerHTML = `${out ? 'Remove from which batch?' : 'Add to which batch?'} <em>*</em>`;
      if (nb) nb.style.display = (!out && sel.value === '__new') ? '' : 'none';
      const hint = $('#sf-adjbatch-hint');
      if (hint) hint.textContent = adjBatchState === 'error' ? 'The batches could not be loaded.' : adjBatchState === 'cached' ? 'Offline: batch list saved on this till. The server re-checks it when the change uploads.' : (adjBatchState === '' ? 'Loading batches…' : (out ? 'Stock is taken only from the batch you choose.' : 'Choose the batch the stock belongs to, or create a new one.'));
    }

    function paint() {
      if (serial || tab === 'none') { main.innerHTML = serial ? serialHtml() : lockedHtml(); goBtn.style.display = 'none'; return; }
      main.innerHTML = tabsHtml() + (tab === 'receive' ? receiveHtml() : adjustHtml());
      attachUnits();
      label(); refreshAfter();
      fillLastBatch();
      if (tab === 'adjust') fillAdjBatch(true);
      main.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { if (b.disabled || tab === b.dataset.tab) return; tab = b.dataset.tab; paint(); }));
      main.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.mode; paint(); }));
      main.querySelectorAll('[data-reason]').forEach((b) => b.addEventListener('click', () => { const r = $('#sf-reason'); r.value = b.dataset.reason; r.classList.remove('bad'); }));
      const t = $('#sf-type'); if (t) t.addEventListener('change', () => { removeType = t.value; });
      setTimeout(() => { const q = qtyEl(); if (q) { q.focus(); q.select(); } }, 40);
    }
    main.addEventListener('input', () => { refreshAfter(); if (tab === 'adjust') fillAdjBatch(); });
    main.addEventListener('change', (e) => { if (e.target && e.target.id === 'sf-adjbatch') fillAdjBatch(true); });
    if (availPromise) {
      availPromise.then((v) => { avail = Math.max(0, Number(v) || 0); }, () => { avail = 0; }).then(() => {
        loadingAvail = false; short = Math.max(0, r3(need - avail));
        const st = $('#sf-stat-avail'); if (st) { st.className = `sf-stat ${avail > 0 ? 'ok' : 'bad'}`; st.querySelector('b').textContent = num(avail); }
        refreshAfter();
      });
    }

    const bad = (el, msg) => { if (el) { el.classList.add('bad'); el.focus(); } window.UI.toast.error(msg); return false; };

    async function save() {
      if (busy) return;
      if (loadingAvail) { window.UI.toast.info('Loading the current stock, one moment…'); return; }
      ov.querySelectorAll('.bad').forEach((e) => e.classList.remove('bad'));
      const qEl = qtyEl(); const d = delta();
      if (Number.isNaN(d)) return bad(qEl, 'Enter the quantity');
      const branchId = window.AppShell && window.AppShell.getActiveBranchId && window.AppShell.getActiveBranchId();
      // ---- abnormal quantity checks (barcode typed as stock, slips like 5000000) ----
      const typedRaw = qEl.value;
      const afterQty = r3(avail + d);
      const label0 = variant ? `${product.name} (${Object.values(variant.attributes || {}).join(', ')})` : product.name;
      if (tab !== 'adjust' || mode !== 'remove') {
        if (isCodeQty(typedRaw, product, variant)) return bad(qEl, 'That number is this product\'s barcode / SKU, not a quantity. Type how many units there are.');
        if (Math.max(Math.abs(d), Math.abs(Number(typedRaw) || 0)) >= HARD_QTY || afterQty >= HARD_QTY) return bad(qEl, `A quantity of ${num(Math.max(Math.abs(d), afterQty))} is not possible. It looks like a barcode. Type the real quantity.`);
      }
      let bigConfirmed = false;
      if (d > 0 && (d > BIG_QTY || (afterQty > BIG_QTY && avail <= BIG_QTY))) {
        busy = true; goBtn.disabled = true;
        const okBig = await confirmBig({ quantity: d > BIG_QTY ? d : afterQty, name: label0, unit });
        busy = false; goBtn.disabled = false;
        if (!okBig) { qEl.focus(); qEl.select(); return; }
        bigConfirmed = true;
      }
      const bigTag = bigConfirmed ? ' [HIGH-QTY CONFIRMED]' : '';
      busy = true; goBtn.disabled = true; goBtn.querySelector('span').textContent = 'Saving…';
      try {
        let action;
        if (tab === 'receive') {
          if (!(d > 0)) { busy = false; goBtn.disabled = false; label(); return bad(qEl, 'Quantity received must be more than zero'); }
          if (uk && !uk.validBase(d)) { busy = false; goBtn.disabled = false; label(); return bad(qEl, 'That makes a part of a single unit. Enter a whole number.'); }
          const exp = $('#sf-exp').value; const batch = $('#sf-batch').value.trim(); const cost = Number($('#sf-cost').value); const reasonTyped = $('#sf-reason').value.trim();
          // the batch is written into the movement note too, so Inventory > Movements can always show quantity + batch
          const reason = (`${reasonTyped || 'Received at till'}${batch ? ` · Batch: ${batch}` : ''}${bigTag}`).slice(0, offline ? 150 : 400);
          if (trackExp && !exp) { busy = false; goBtn.disabled = false; label(); return bad($('#sf-exp'), 'Enter the expiry date for this stock'); }
          if (trackBatch && !batch && !exp) { busy = false; goBtn.disabled = false; label(); return bad($('#sf-batch'), 'Enter the batch number'); }
          if (offline) {
            await window.Offline.stock.receive({ productId: product._id, variantId: variant ? variant._id : undefined, quantity: d, // batchNumber / expiryDate below are saved in the outbox and uploaded with the stock
               costPriceCents: cost > 0 ? Math.round((cost / ((uk && uk.factor()) || 1)) * 100) : undefined, batchNumber: batch || undefined, expiryDate: exp || undefined, reason: reason || undefined });
          } else {
            await window.Api.post('/inventory/receive', { branchId, productId: product._id, variantId: variant ? variant._id : undefined, quantity: uk && uk.unitId() ? uk.entered() : d, unitId: uk ? uk.unitId() : undefined, updateCost: uk && cost > 0 ? uk.updateCost() : undefined, costPrice: cost > 0 ? cost : undefined, batchNumber: batch || undefined, expiryDate: exp || undefined, reason });
          }
          action = 'received';
        } else {
          const reasonEl = $('#sf-reason'); const reasonRaw = reasonEl.value.trim(); const reason = `${reasonRaw}${bigTag}`;
          if (d === 0) { busy = false; goBtn.disabled = false; label(); return bad(qEl, 'That is the same as the current stock. Enter a different count.'); }
          if (uk && !uk.validBase(Math.abs(d))) { busy = false; goBtn.disabled = false; label(); return bad(qEl, 'That makes a part of a single unit. Enter a whole number.'); }
          if (avail + d < 0) { busy = false; goBtn.disabled = false; label(); return bad(qEl, 'You cannot remove more than the stock on hand'); }
          if (!reasonRaw) { busy = false; goBtn.disabled = false; label(); return bad(reasonEl, 'Give a reason for the adjustment'); }
          const adjustType = d > 0 ? 'ADJUSTMENT_IN' : (mode === 'remove' ? removeType : 'ADJUSTMENT_OUT');
          const bf = adjBatchFields(adjustType, Math.abs(d));
          if (bf.error) { busy = false; goBtn.disabled = false; label(); return bad($('#sf-adjbatch'), bf.error); }
          if (offline) await window.Offline.stock.adjust({ productId: product._id, variantId: variant ? variant._id : undefined, quantity: Math.abs(d), adjustType, reason, ...(bf.fields || {}) });
          else await window.Api.post('/inventory/adjust', { branchId, productId: product._id, variantId: variant ? variant._id : undefined, type: adjustType, quantity: Math.abs(d), reason, clientRequestId: adjRequestId, ...(bf.fields || {}) });
          action = 'adjusted';
        }
        window.UI.toast.success(offline ? 'Saved on this till. It uploads when the internet is back.' : (action === 'received' ? 'Stock received' : 'Stock adjusted'));
        finish({ action, quantity: d });
      } catch (err) {
        busy = false; goBtn.disabled = false; label();
        window.UI.toast.error(err && err.message ? err.message : 'Could not save the stock change');
      }
    }
    goBtn.addEventListener('click', save);
    ov.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !busy) { e.preventDefault(); save(); } });

    loadAdjBatches();
    paint();
  });

  /**
   * PRICE FIX: shown by the Sales screen when a product's COST price is higher than its SELLING price.
   * The cashier (with permission) corrects both prices right here; the product is saved at once (queued when offline).
   *   priceFix({ product, variant, name, price, cost, editable }) -> Promise<{ action: 'saved'|'keep'|'remove'|'editor', sellingPrice?, costPrice? }>
   *   editable:false (a variant or a pack line) -> the dialog offers the full product editor instead of two boxes.
   */
  function priceFix({ product, variant, name, price, cost, editable }) {
    return new Promise((resolve) => {
      injectStyle();
      let can = true;
      try { can = !!window.Permissions.can(window.AppShell.getUser(), 'products.update'); } catch { can = true; }
      const money = (n) => { try { return window.UI.formatMoney(Number(n) || 0); } catch { return String(r3(n)); } };
      const sym = (window.UI && window.UI.currencySymbol && window.UI.currencySymbol()) || 'KES';
      const boxes = editable && can;
      const ov = document.createElement('div');
      ov.className = 'sf-ov'; ov.style.zIndex = '2650';
      ov.innerHTML = `
        <div class="sf-card" role="alertdialog" aria-modal="true" style="max-width:500px">
          <div class="sf-head"><div class="sf-ico"><i class="fa-solid fa-tags" aria-hidden="true"></i></div>
            <div class="sf-ttl"><h3>Cost price is higher than the selling price</h3><p>${esc(name || product.name)}: selling at this price makes a loss.</p></div>
            <button type="button" class="sf-x" data-keep aria-label="Close">&times;</button></div>
          <div class="sf-body">
            <div class="sf-stats">
              <div class="sf-stat bad"><small>Cost price</small><b id="pf-s-cost">${esc(money(cost))}</b></div>
              <div class="sf-stat"><small>Selling price</small><b id="pf-s-price">${esc(money(price))}</b></div>
              <div class="sf-stat bad"><small>Loss per unit</small><b id="pf-s-loss">${esc(money(Math.max(0, cost - price)))}</b></div>
            </div>
            ${boxes ? `<div class="sf-row">
              <div class="sf-f"><label for="pf-price">Selling price <i>(${esc(sym)})</i><em>*</em></label><input id="pf-price" class="sf-in big" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(r3(price))}" autocomplete="off"></div>
              <div class="sf-f"><label for="pf-cost">Cost price <i>(${esc(sym)})</i></label><input id="pf-cost" class="sf-in big" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(r3(cost))}" autocomplete="off"></div>
            </div>
            <div class="sf-after bad" id="pf-after"></div>`
            : (editable ? '<div class="sf-lock" style="background:#fffbeb;border-color:#fde68a;color:#92400e">You do not have permission to change product prices. Ask a manager to correct the cost / selling price, or remove the item from the cart.</div>'
              : '<div class="sf-lock" style="background:#fffbeb;border-color:#fde68a;color:#92400e">This line is a variant or a pack, so its prices are changed in the product editor.</div>')}
          </div>
          <div class="sf-foot">
            <button type="button" class="sf-btn no" data-remove><i class="fa-solid fa-trash-can" aria-hidden="true"></i><span>Remove from cart</span></button>
            <button type="button" class="sf-btn" data-keep style="background:var(--color-surface,#fff);border-color:var(--color-border,#d1d5db);color:inherit"><span>Sell anyway</span></button>
            ${boxes ? '<button type="button" class="sf-btn go" data-save><i class="fa-solid fa-check" aria-hidden="true"></i><span>Save prices</span></button>'
              : (editable ? '' : '<button type="button" class="sf-btn go" data-editor><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i><span>Edit product</span></button>')}
          </div>
        </div>`;
      document.body.appendChild(ov);
      const stop = watchScans(ov, { include: () => true, includeBody: true, message: 'Scanner input ignored. Fix or close this price window first, then scan the next product.' });
      let busy = false;
      const done = (v) => { stop(); document.removeEventListener('keydown', onKey, true); ov.remove(); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (!busy) done({ action: 'keep' }); } };
      document.addEventListener('keydown', onKey, true);
      const $ = (q) => ov.querySelector(q);
      ov.querySelectorAll('[data-keep]').forEach((b) => b.addEventListener('click', () => { if (!busy) done({ action: 'keep' }); }));
      $('[data-remove]').addEventListener('click', () => { if (!busy) done({ action: 'remove' }); });
      const ed = $('[data-editor]'); if (ed) ed.addEventListener('click', () => { if (!busy) done({ action: 'editor' }); });
      if (!boxes) return;
      const pEl = $('#pf-price'); const cEl = $('#pf-cost'); const after = $('#pf-after'); const save = $('[data-save]');
      const refresh = () => {
        const sp = Number(pEl.value); const cp = Number(cEl.value);
        if (pEl.value === '' || !(sp >= 0)) { after.className = 'sf-after warn'; after.innerHTML = '<span>Enter the selling price</span><b>-</b>'; return; }
        const diff = r3(sp - (cp || 0));
        if (diff < 0) { after.className = 'sf-after bad'; after.innerHTML = `<span>Still below cost: loss per unit</span><b>${esc(money(-diff))}</b>`; }
        else { after.className = 'sf-after'; after.innerHTML = `<span>Profit per unit</span><b>${esc(money(diff))}</b>`; }
      };
      pEl.addEventListener('input', refresh); cEl.addEventListener('input', refresh); refresh();
      const run = async () => {
        if (busy) return;
        const sp = Number(pEl.value); const cp = Number(cEl.value) || 0;
        if (pEl.value === '' || !(sp >= 0)) { pEl.classList.add('bad'); pEl.focus(); window.UI.toast.error('Enter the selling price'); return; }
        if (cp > sp + 1e-9) { pEl.classList.add('bad'); pEl.focus(); window.UI.toast.error('The cost is still higher than the selling price. Raise the selling price, lower the cost, or choose Sell anyway.'); return; }
        if (Math.max(sp, cp) >= HARD_QTY * 10) { pEl.classList.add('bad'); window.UI.toast.error('That price looks like a barcode. Type the real price.'); return; }
        busy = true; save.disabled = true; save.querySelector('span').textContent = 'Saving…';
        try {
          await window.Api.put(`/products/${product._id}`, { costPrice: cp, sellingPrice: sp });
          window.UI.toast.success('Prices updated');
          done({ action: 'saved', sellingPrice: sp, costPrice: cp });
        } catch (err) {
          busy = false; save.disabled = false; save.querySelector('span').textContent = 'Save prices';
          window.UI.toast.error(err && err.message ? err.message : 'Could not save the prices');
        }
      };
      save.addEventListener('click', run);
      ov.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); run(); } });
      setTimeout(() => { pEl.focus(); pEl.select(); }, 40);
    });
  }

  window.StockFix = { open, priceFix, confirmBig, watchScans, isCodeQty, BIG_QTY, HARD_QTY };
})(window);