/**
 * shelf-labels.js - print the full shelf price list (name, price, barcode) and cut-apart shelf labels.
 * Reads GET /products (all active products + variants). Barcode = product barcode, or the SKU when
 * a product has none (flagged in the table so the owner can add real barcodes).
 *
 * PAPER: "Sheet" prints the cut-apart grid (A4 / normal printer). "Receipt roll" (80 mm or 58 mm) prints ONE landscape
 * label per row down a continuous strip for a thermal receipt printer: name + price on the left, barcode on the
 * right, a dashed cut line between labels. The page is sized to the roll width (@page size Nmm auto, no margins).
 *
 * SHOP NAME: the "Show shop name" tick adds / removes the shop name on every label (sheet and receipt roll) and in the live
 * preview. Every block of a label has an explicit height worked out from the real text width, so nothing can overlap.
 *
 * DISCOUNTS: a product's standing per-unit discount (defaultDiscount, set on the Products page) is
 * shown here as Was / Now / Save. The owner can print ALL products (discounted ones are marked
 * with the struck-through old price) or ONLY the discounted products.
 */
(function () {
  document.addEventListener('DOMContentLoaded', init);

  const SIZES = {
    small:  { label: 'Small (50 × 30 mm)',  w: 50, h: 30 },
    medium: { label: 'Medium (63 × 38 mm)', w: 63, h: 38 },
    large:  { label: 'Large (90 × 50 mm)',  w: 90, h: 50 },
  };
  // Receipt rolls: paper width, printable width, label height (mm).
  const ROLLS = {
    roll80: { label: 'Receipt roll 80 mm (long strip)', paper: 80, w: 72, h: 28 },
    roll58: { label: 'Receipt roll 58 mm (long strip)', paper: 58, w: 48, h: 24 },
  };
  const esc = (v) => window.UI.escapeHtml(v == null ? '' : v);
  /* Built-in barcode drawing (same code as js/core/barcode.js): the preview and printing no longer depend on that file being loaded / cached. */
  const __bcHost = {};
(function (window) {
  const PATTERNS = [
    '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213','221312','231212','112232','122132','122231','113222','123122','123221','223211','221132','221231','213212','223112','312131','311222','321122','321221','312212','322112','322211','212123','212321','232121','111323','131123','131321','112313','132113','132311','211313','231113','231311','112133','112331','132131','113123','113321','133121','313121','211331','231131','213113','213311','213131','311123','311321','331121','312113','312311','332111','314111','221411','431111','111224','111422','121124','121421','141122','141221','112214','112412','122114','122411','142112','142211','241211','221114','413111','241112','134111','111242','121142','121241','114212','124112','124211','411212','421112','421211','212141','214121','412121','111143','111341','131141','114113','114311','411113','411311','113141','114131','311141','411131','211412','211214','211232','2331112',
  ];
  const START_B = 104, START_C = 105, CODE_B = 100, CODE_C = 99, STOP = 106;

  function sanitize(text) {
    return String(text == null ? '' : text).replace(/[^\x20-\x7E]/g, '?');
  }

  function encodeValues(text) {
    const t = sanitize(text);
    const out = [];
    let set = null; // 'B' | 'C'
    let i = 0;
    const digitRun = (from) => { let n = 0; while (/\d/.test(t[from + n] || '')) n++; return n; };
    while (i < t.length) {
      const run = digitRun(i);
      const atStart = set === null;
      // Use C for 4+ digits (or 2+ when the whole string is digits and even length at the start).
      const wantC = run >= 4 || (atStart && run === t.length && run >= 2 && run % 2 === 0);
      if (wantC) {
        const pairs = Math.floor(run / 2) * 2;
        if (set !== 'C') { out.push(atStart ? START_C : CODE_C); set = 'C'; }
        for (let k = 0; k < pairs; k += 2) out.push(parseInt(t.substr(i + k, 2), 10));
        i += pairs;
      } else {
        if (set !== 'B') { out.push(atStart ? START_B : CODE_B); set = 'B'; }
        out.push(t.charCodeAt(i) - 32);
        i += 1;
      }
    }
    if (!out.length) out.push(START_B);
    let sum = out[0];
    for (let k = 1; k < out.length; k++) sum += out[k] * k;
    out.push(sum % 103, STOP);
    return out;
  }

  function modules(text) {
    return encodeValues(text).map((v) => PATTERNS[v]).join('');
  }

  /** Widths -> [x, width] bar rectangles in module units. */
  function bars(text) {
    const pat = modules(text);
    const rects = []; let x = 0;
    for (let i = 0; i < pat.length; i++) {
      const w = Number(pat[i]);
      if (i % 2 === 0) rects.push([x, w]);
      x += w;
    }
    return { rects, width: x };
  }

  function svg(text, opts = {}) {
    const module = opts.module || 2, height = opts.height || 40, quiet = opts.quiet == null ? 10 : opts.quiet;
    const { rects, width } = bars(text);
    const totalW = (width + quiet * 2) * module;
    const path = rects.map(([x, w]) => `M${(x + quiet) * module} 0h${w * module}v${height}h${-w * module}z`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" class="${opts.className || 'barcode-svg'}" viewBox="0 0 ${totalW} ${height}" width="${opts.fluid ? '100%' : totalW}" height="${opts.fluid ? '100%' : height}" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Barcode ${sanitize(text).replace(/"/g, '')}"><rect width="${totalW}" height="${height}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  }


  /* ---------------- EAN-13 (store-generated product codes) ---------------- */
  const EAN_L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  const EAN_G = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
  const EAN_R = ['1110010','1100110','1101100','1000010','1011100','1001110','1010000','1000100','1001000','1110100'];
  const EAN_PARITY = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];

  /** Check digit for the first 12 digits of an EAN-13. */
  function ean13CheckDigit(body12) {
    const d = String(body12).split('').map(Number);
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += d[i] * (i % 2 === 0 ? 1 : 3);
    return (10 - (sum % 10)) % 10;
  }
  function isEan13(code) {
    const t = String(code == null ? '' : code).trim();
    return /^\d{13}$/.test(t) && ean13CheckDigit(t.slice(0, 12)) === Number(t[12]);
  }
  /** 95-module bit string ('1' = bar) for a valid EAN-13. */
  function ean13Bits(code) {
    const t = String(code).trim();
    const first = Number(t[0]);
    let bits = '101';
    for (let i = 1; i <= 6; i++) {
      const n = Number(t[i]);
      bits += EAN_PARITY[first][i - 1] === 'L' ? EAN_L[n] : EAN_G[n];
    }
    bits += '01010';
    for (let i = 7; i <= 12; i++) bits += EAN_R[Number(t[i])];
    return bits + '101';
  }
  function ean13Svg(code, opts = {}) {
    const module = opts.module || 2, height = opts.height || 40;
    const ql = opts.quietLeft == null ? 11 : opts.quietLeft, qr = opts.quietRight == null ? 7 : opts.quietRight;
    const bits = ean13Bits(code);
    const totalModules = bits.length + ql + qr;
    const totalW = totalModules * module;
    let path = '';
    for (let i = 0; i < bits.length;) {
      if (bits[i] === '1') {
        let j = i; while (j < bits.length && bits[j] === '1') j++;
        path += `M${(i + ql) * module} 0h${(j - i) * module}v${height}h${-(j - i) * module}z`;
        i = j;
      } else i++;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" class="${opts.className || 'barcode-svg'}" viewBox="0 0 ${totalW} ${height}" width="${opts.fluid ? '100%' : totalW}" height="${opts.fluid ? '100%' : height}" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Barcode ${sanitize(code).replace(/"/g, '')}"><rect width="${totalW}" height="${height}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  }
  /** EAN-13 when the code is a valid EAN-13 (any scanner reads it), otherwise Code 128. */
  function smartSvg(text, opts = {}) {
    return isEan13(text) ? ean13Svg(text, opts) : svg(text, opts);
  }

  window.Barcode = { svg, encodeValues, modules, sanitize, ean13CheckDigit, isEan13, ean13Svg, smartSvg };
  
})(__bcHost);
  const BC = __bcHost.Barcode;

  let contentEl;
  const state = { rows: [], selected: new Set(), search: '', categoryId: '', size: 'medium', media: 'sheet', copies: 1, showSku: true, showShop: prefShop(), mode: 'all', categories: [], businessName: '' };
  function prefShop() { try { return window.Storage.getPref('shelfShowShop', true) !== false; } catch { return true; } }

  const CACHE_KEY = 'sl_rows_v2';
  const CACHE_MS = 10 * 60 * 1000;
  const SHOW_STEP = 150;           // rows drawn on screen at a time (printing still uses every selected product)
  let shown = SHOW_STEP;
  let loading = true;
  let touched = false;             // the user changed the selection by hand: never overwrite it with fresh data

  async function init() {
    contentEl = window.AppShell.mount({ title: 'Shelf labels' });
    if (!contentEl) return;
    // The page is drawn at ONCE; products stream in behind it.
    render();
    window.AppShell.whenProfileReady().then((prof) => { state.businessName = prof?.name || window.AppShell.getUser()?.businessName || ''; renderPreview(); }).catch(() => {});
    loadCategories().then((cats) => {
      state.categories = cats;
      const sel = document.getElementById('sl-cat');
      if (sel) sel.innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option value="${c._id}">${esc(c.name)}</option>`).join('');
    });

    // 1) saved copy from a moment ago: show it instantly (never one older than the last product change: that was the "new product is missing" problem)
    const cached = readCache();
    if (cached) { setRows(cached, true); }
    else if (recentProducts().length) { setRows([], true); } // products added / edited a moment ago are shown at once, before any download
    startLive();
    // 2) fresh copy: first page at once, the other pages in parallel
    try {
      const fresh = await loadAllProducts((partial) => { if (!cached) setRows(partial, false); });
      setRows(fresh, false);
      writeCache(fresh);
      lastSync = Date.now();
    } catch (err) {
      if (!state.rows.length) { loading = false; contentEl.innerHTML = `<div class="card"><div class="card-body">${esc(err.message || 'Could not load products')}</div></div>`; return; }
    }
    loading = false;
    renderBody();
  }

  /* ---------------- live catalog: a product added / edited anywhere shows here at once ---------------- */
  const REV_KEY = 'pos.catalog.rev'; const RECENT_KEY = 'pos.catalog.recent';
  let lastSync = 0;
  const readRev = () => { try { return Number(localStorage.getItem(REV_KEY)) || 0; } catch { return 0; } };
  function recentProducts() {
    try { const t = Date.now() - 10 * 60 * 1000; return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((x) => x && x.t > t && x.product && x.product._id).map((x) => x.product); }
    catch { return []; }
  }
  /** The newest copy of every product changed in the last minutes goes in front of the (possibly older) downloaded list. */
  function applyRecent(rows) {
    const rec = recentProducts(); if (!rec.length) return rows;
    const ids = new Set(rec.map((p) => String(p._id)));
    const kept = rows.filter((r) => !ids.has(String(r.id).split(':')[0]));
    const add = []; rec.forEach((p) => { if (p.status && p.status !== 'active') return; add.push(...flatten([p])); });
    return add.concat(kept);
  }
  let refreshing = false; let again = false;
  async function refresh(manual) {
    if (refreshing) { again = true; return; }
    refreshing = true;
    const btn = document.getElementById('sl-refresh');
    if (btn) { btn.disabled = true; btn.classList.add('sl-spin'); }
    if (manual) { loading = !state.rows.length; renderBody(); }
    try {
      const [fresh, cats] = await Promise.all([loadAllProducts(), manual ? loadCategories() : Promise.resolve(null)]);
      if (cats) { state.categories = cats; const sel = document.getElementById('sl-cat'); if (sel) { const cur = sel.value; sel.innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option value="${c._id}">${esc(c.name)}</option>`).join(''); sel.value = cur; } }
      loading = false; setRows(fresh, false); writeCache(fresh); lastSync = Date.now();
      if (manual) window.UI.toast.success(`Products refreshed (${state.rows.length})`);
    } catch (err) {
      loading = false; renderBody();
      if (manual) window.UI.toast.error(err.message || 'Could not refresh. Check the internet and try again.');
    } finally {
      refreshing = false;
      if (btn) { btn.disabled = false; btn.classList.remove('sl-spin'); }
      if (again) { again = false; refresh(false); }
    }
  }
  function onCatalogChanged() {
    setRows(state.rows, false);   // the changed product is on screen immediately...
    refresh(false);               // ...and the full list is reconciled in the background
  }
  function startLive() {
    try { if (window.BroadcastChannel) { const bc = new BroadcastChannel('pos-catalog'); bc.onmessage = onCatalogChanged; } } catch { /* ignore */ }
    window.addEventListener('storage', (e) => { if (e.key === REV_KEY) onCatalogChanged(); });
    window.addEventListener('pos:catalog-changed', onCatalogChanged);
    const check = () => { if (!document.hidden && readRev() > lastSync) onCatalogChanged(); };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    setInterval(() => { if (!document.hidden && Date.now() - lastSync > 90 * 1000) refresh(false); }, 30 * 1000); // keeps the list live even without an event
  }

  function setRows(rows, fromCache) {
    rows = applyRecent(rows);
    const prevIds = new Set(state.rows.map((r) => r.id));
    state.rows = rows;
    if (!touched) state.selected = new Set(rows.map((r) => r.id));
    else {
      const ids = new Set(rows.map((r) => r.id)); state.selected.forEach((id) => { if (!ids.has(id)) state.selected.delete(id); });
      if (prevIds.size) rows.forEach((r) => { if (!prevIds.has(r.id)) state.selected.add(r.id); }); // a brand-new product is selected for printing
    }
    if (fromCache) loading = false; // a saved copy is complete enough to print from while the fresh one loads
    renderBody();
  }

  function readCache() {
    try {
      const o = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
      if (o && Date.now() - o.t < CACHE_MS && o.t >= readRev() && Array.isArray(o.rows) && o.rows.length) return o.rows;
    } catch { /* no saved copy */ }
    return null;
  }
  function writeCache(rows) { try { if (readRev() > Date.now()) return; sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), rows })); } catch { /* too big / blocked: fine */ } }

  async function loadCategories() {
    try { const { data } = await window.Api.get('/categories'); return data.categories || []; }
    catch { return []; }
  }

  function flatten(items) {
    const out = [];
    items.forEach((p) => {
      const variants = p.variants || [];
      if (p.hasVariants && variants.length) {
        variants.forEach((v) => {
          const attrs = v.attributes && typeof v.attributes === 'object' ? Object.values(v.attributes).join(' / ') : '';
          out.push(row(p, v.sellingPrice, v.barcode, v.sku, attrs ? `${p.name} (${attrs})` : p.name, v._id, v.defaultDiscount));
        });
      } else out.push(row(p, p.sellingPrice, p.barcode, p.sku, p.name, p._id));
    });
    return out;
  }

  /** Page 1 first (so something shows immediately), then every remaining page at the same time (6 at once). */
  async function loadAllProducts(onPartial) {
    const LIMIT = 100;
    const first = (await window.Api.get('/products', { page: 1, limit: LIMIT, status: 'active' })).data;
    const pages = first.pages || 1;
    const chunks = new Array(pages);
    chunks[0] = flatten(first.items || []);
    const merged = () => [].concat(...chunks.filter(Boolean));
    if (onPartial) onPartial(merged());
    let next = 2;
    await Promise.all(Array.from({ length: Math.min(6, Math.max(0, pages - 1)) }, async () => {
      while (next <= pages) {
        const pg = next++;
        const { data } = await window.Api.get('/products', { page: pg, limit: LIMIT, status: 'active' });
        chunks[pg - 1] = flatten(data.items || []);
        if (onPartial && pg % 3 === 0) onPartial(merged());
      }
    }));
    return merged();
  }

  function row(p, price, barcode, sku, name, id, variantDiscount) {
    const hasBarcode = !!(barcode && String(barcode).trim());
    const was = Number(price) || 0;
    // Variant-level discount wins if the backend ever supplies one; otherwise the product's per-unit discount applies.
    const rawDisc = variantDiscount != null && variantDiscount !== '' ? Number(variantDiscount) : Number(p.defaultDiscount);
    const discount = Number.isFinite(rawDisc) && rawDisc > 0 && rawDisc <= was ? rawDisc : 0;
    return { id: `${p._id}:${id}`, name, price: was, discount, now: Math.max(0, was - discount), hasDiscount: discount > 0, sku: sku || '', barcode: hasBarcode ? String(barcode).trim() : (sku || ''), fromSku: !hasBarcode, categoryId: String(p.categoryId?._id || p.categoryId || '') };
  }

  const visible = () => state.rows.filter((r) =>
    (!state.search || r.name.toLowerCase().includes(state.search) || r.sku.toLowerCase().includes(state.search) || r.barcode.toLowerCase().includes(state.search)) &&
    (!state.categoryId || r.categoryId === state.categoryId) &&
    (state.mode !== 'discount' || r.hasDiscount));

  /* Price cell used on screen and in the A4 list: was (struck) / now / save when discounted. */
  const priceCellHtml = (r) => r.hasDiscount
    ? `<span class="sl-was">${window.UI.formatMoney(r.price)}</span> <strong>${window.UI.formatMoney(r.now)}</strong> <span class="badge badge-success">Save ${window.UI.formatMoney(r.discount)}</span>`
    : window.UI.formatMoney(r.price);

  function render() {
    contentEl.innerHTML = `
      <div class="card" style="margin-bottom:var(--space-4)"><div class="card-body">
        <div class="sl-controls">
          <div class="sl-searchbox"><input class="input" id="sl-search" placeholder="Scan or search name, SKU or barcode" autocomplete="off" /><button type="button" class="sl-x" id="sl-clear" aria-label="Clear search" title="Clear" hidden>&times;</button></div>
          <button type="button" class="btn btn-secondary" id="sl-refresh" title="Load the newest products now"><svg class="sl-rf" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/></svg> Refresh</button>
          <select class="select" id="sl-cat"><option value="">All categories</option>${state.categories.map((c) => `<option value="${c._id}">${esc(c.name)}</option>`).join('')}</select>
          <select class="select" id="sl-media" title="Paper to print on">
            <option value="sheet" ${state.media === 'sheet' ? 'selected' : ''}>Sheet / A4 (grid of labels)</option>
            ${Object.entries(ROLLS).map(([k, v]) => `<option value="${k}" ${k === state.media ? 'selected' : ''}>${v.label}</option>`).join('')}
          </select>
          <select class="select" id="sl-size" ${state.media === 'sheet' ? '' : 'disabled'}>${Object.entries(SIZES).map(([k, v]) => `<option value="${k}" ${k === state.size ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
          <label class="sl-inline">Print
            <select class="select" id="sl-mode" style="min-width:0">
              <option value="all" ${state.mode === 'all' ? 'selected' : ''}>All products (discounts marked)</option>
              <option value="discount" ${state.mode === 'discount' ? 'selected' : ''}>Discounted products only</option>
            </select></label>
          <label class="sl-inline">Copies <input class="input" id="sl-copies" type="number" min="1" max="20" value="${state.copies}" style="width:70px" /></label>
          <label class="sl-inline"><input type="checkbox" id="sl-sku" ${state.showSku ? 'checked' : ''} /> Show SKU</label>
          <label class="sl-inline"><input type="checkbox" id="sl-shop" ${state.showShop ? 'checked' : ''} /> Show shop name</label>
        </div>
        <div class="sl-pv" style="margin-top:var(--space-3)"><div class="sl-pv-box" id="sl-pv"></div><div class="sl-pv-note" id="sl-pv-note"></div></div>
        <div class="sl-actions">
          <span class="text-sm text-secondary" id="sl-count"></span>
          <span style="flex:1"></span>
          <button class="btn btn-secondary" id="sl-print-list">${window.Icons.get('printer')} Print price list (A4)</button>
          <button class="btn btn-primary" id="sl-print-labels">${window.Icons.get('printer')} Print shelf labels</button>
        </div>
        <div class="text-xs text-muted" style="margin-top:var(--space-2)">Labels print as a grid with dashed cut lines: print, cut along the lines, and stick one on each shelf edge. For a receipt printer choose <b>Receipt roll</b>: one wide label per row on a long strip (in the print window pick your receipt printer, margins None, scale 100%). Discounted products show the old price crossed out, the new price and the amount saved. Products with no barcode use their SKU (marked <span class="badge badge-warning">SKU</span>).</div>
      </div></div>
      <div class="card"><div class="table-wrap"><table class="table">
        <thead><tr><th style="width:36px"><input type="checkbox" id="sl-all" /></th><th>Product</th><th>Barcode</th><th style="text-align:right">Price</th></tr></thead>
        <tbody id="sl-body"></tbody></table></div><div id="sl-more" style="padding:var(--space-3);text-align:center"></div></div>`;
    bind(); renderBody();
  }

  function renderBody() {
    const body = document.getElementById('sl-body');
    if (!body) return;
    const rows = visible();
    const draw = rows.slice(0, shown);
    if (!rows.length) {
      body.innerHTML = loading
        ? `<tr><td colspan="4" class="text-muted" style="padding:var(--space-4)">Loading products…</td></tr>`
        : (state.rows.length
          ? `<tr><td colspan="4" class="text-muted" style="padding:var(--space-4)">${state.mode === 'discount' ? 'No discounted products found. Set a "Discount per unit" on a product to see it here.' : 'No matching products.'}</td></tr>`
          : `<tr><td colspan="4" style="padding:var(--space-4)"><b>No products yet</b><br><span class="text-secondary">Add your products first, then come back to print the shelf list and labels.</span><br><a class="btn btn-primary btn-sm" style="margin-top:8px" href="products.html?action=add&from=onboarding&step=products">Add a product</a></td></tr>`);
    } else {
      body.innerHTML = draw.map((r) => `
      <tr><td><input type="checkbox" data-id="${esc(r.id)}" ${state.selected.has(r.id) ? 'checked' : ''} /></td>
      <td>${esc(r.name)}</td><td>${esc(r.barcode)} ${r.fromSku ? '<span class="badge badge-warning">SKU</span>' : ''}</td>
      <td style="text-align:right">${priceCellHtml(r)}</td></tr>`).join('');
    }
    const more = document.getElementById('sl-more');
    if (more) {
      const left = rows.length - draw.length;
      more.innerHTML = left > 0 ? `<button class="btn btn-secondary btn-sm" id="sl-show-more">Show ${Math.min(SHOW_STEP, left)} more <span class="text-muted">(${left} hidden - all selected products still print)</span></button>` : (loading && state.rows.length ? '<span class="text-muted text-sm">Loading more products…</span>' : '');
    }
    const all = document.getElementById('sl-all');
    if (all) all.checked = rows.length > 0 && rows.every((r) => state.selected.has(r.id));
    updateCount();
    renderPreview();
  }

  // O(n): the old version re-filtered the whole list once per product.
  function chosen() {
    const vis = new Set(visible());
    return state.rows.filter((r) => state.selected.has(r.id) && vis.has(r));
  }
  function updateCount() { const n = chosen().length; const el = document.getElementById('sl-count');
    if (!el) return;
    const total = state.mode === 'discount' ? state.rows.filter((r) => r.hasDiscount).length : state.rows.length;
    el.textContent = loading && !total ? 'Loading products…' : `${n} of ${total} ${state.mode === 'discount' ? 'discounted ' : ''}products selected${loading ? ' (still loading…)' : ''}`; }

  function bind() {
    bindSearch();
    document.getElementById('sl-refresh').addEventListener('click', () => refresh(true));
    document.getElementById('sl-cat').addEventListener('change', (e) => { state.categoryId = e.target.value; shown = SHOW_STEP; renderBody(); });
    document.getElementById('sl-mode').addEventListener('change', (e) => { state.mode = e.target.value; shown = SHOW_STEP; renderBody(); });
    document.getElementById('sl-size').addEventListener('change', (e) => { state.size = e.target.value; renderPreview(); });
    document.getElementById('sl-media').addEventListener('change', (e) => {
      state.media = e.target.value;
      document.getElementById('sl-size').disabled = state.media !== 'sheet'; // roll labels have a fixed size
      renderPreview();
    });
    document.getElementById('sl-copies').addEventListener('change', (e) => { state.copies = Math.min(20, Math.max(1, parseInt(e.target.value, 10) || 1)); e.target.value = state.copies; });
    document.getElementById('sl-sku').addEventListener('change', (e) => { state.showSku = e.target.checked; renderPreview(); });
    document.getElementById('sl-shop').addEventListener('change', (e) => {
      state.showShop = e.target.checked;
      try { window.Storage.setPref('shelfShowShop', state.showShop); } catch { /* optional */ }
      if (state.showShop && !shopName()) window.UI.toast.info('No shop name is set yet. Add it in Settings → Business profile.');
      renderPreview();
    });
    document.getElementById('sl-all').addEventListener('change', (e) => { touched = true; setTimeout(renderPreview, 0); visible().forEach((r) => (e.target.checked ? state.selected.add(r.id) : state.selected.delete(r.id))); renderBody(); });
    const body = document.getElementById('sl-body');
    body.addEventListener('change', (e) => {
      const cb = e.target.closest('input[data-id]'); if (!cb) return;
      touched = true;
      cb.checked ? state.selected.add(cb.dataset.id) : state.selected.delete(cb.dataset.id);
      updateCount(); renderPreview();
    });
    document.getElementById('sl-more').addEventListener('click', (e) => { if (e.target.closest('#sl-show-more')) { shown += SHOW_STEP; renderBody(); } });
    const safePrint = (m) => print(m).catch((err) => { console.error(err); window.UI.toast.error(`Could not print: ${err && err.message ? err.message : 'unknown error'}`); });
    document.getElementById('sl-print-list').addEventListener('click', () => safePrint('list'));
    document.getElementById('sl-print-labels').addEventListener('click', () => safePrint('labels'));
  }


  /* ---------------- search box: a new scan REPLACES the old code, and an x clears it ---------------- */
  function bindSearch() {
    const input = document.getElementById('sl-search'); const x = document.getElementById('sl-clear');
    const apply = () => { state.search = input.value.trim().toLowerCase(); shown = SHOW_STEP; x.hidden = !input.value; renderBody(); };
    const applyLater = window.UI.debounce(apply, 100);
    let lastKey = 0; let burstBase = ''; let burstN = 0; let fast = 0;
    input.addEventListener('keydown', (e) => {
      const now = performance.now();
      if (e.key === 'Enter') { e.preventDefault(); apply(); input.select(); return; } // after a scan, the next scan starts on a selected (so replaced) text
      if (e.key === 'Escape') { input.value = ''; apply(); return; }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      if (now - lastKey > 120) { burstBase = input.value; burstN = 0; fast = 0; } // a new burst of keys begins
      else if (now - lastKey < 45) fast += 1;
      lastKey = now;
    });
    input.addEventListener('input', (e) => {
      // A scanner types very fast. When such a burst starts on top of an old code, keep only the new code.
      const typed = e.data || '';
      if (e.inputType === 'insertText' && typed.length === 1) {
        burstN += 1;
        if (burstN === 4 && fast >= 3 && burstBase && input.value.startsWith(burstBase)) { input.value = input.value.slice(burstBase.length); burstBase = ''; }
      } else if ((e.inputType === 'insertFromPaste' || typed.length >= 6) && input.value.length > typed.length && typed) { input.value = typed; } // pasted / chunked scan: replace, never append
      x.hidden = !input.value;
      applyLater();
    });
    input.addEventListener('focus', () => { if (input.value) input.select(); });
    x.addEventListener('click', () => { input.value = ''; apply(); input.focus(); });
  }

  /* Print ALL: asked in a window so nobody prints every label by mistake. */
  function confirmPrintAll(count, copies, what) {
    return new Promise((resolve) => {
      let done = false;
      const total = count * copies;
      const modal = window.UI.openModal({
        title: `Print all ${what}?`,
        maxWidth: '460px',
        bodyHtml: `<p style="margin:0 0 8px">You are about to print <b>ALL ${count} products</b>${copies > 1 ? ` x ${copies} copies = <b>${total}</b> ${what}` : ''}.</p>
          <p class="text-sm text-muted" style="margin:0">This can use a lot of paper and take long. To print only some, choose Cancel, then tick the products you want or search for them.</p>`,
        footerHtml: '<button class="btn btn-secondary" data-pa="no">Cancel</button><button class="btn btn-primary" data-pa="yes">Yes, print all</button>',
      });
      const fin = (v) => { if (done) return; done = true; try { window.UI.closeModal(); } catch { /* ignore */ } resolve(v); };
      modal.querySelector('[data-pa="no"]').addEventListener('click', () => fin(false));
      modal.querySelector('[data-pa="yes"]').addEventListener('click', () => fin(true));
      setTimeout(() => { const b = modal.querySelector('[data-pa="no"]'); if (b) b.focus(); }, 30);
      const obs = new MutationObserver(() => { if (!document.body.contains(modal)) { obs.disconnect(); fin(false); } });
      obs.observe(document.body, { childList: true, subtree: true });
    });
  }

  /* ---------------- label layout engine (no overlap) ---------------- */
  const LH = 1.15;
  const cl = (v, a, b) => Math.max(a, Math.min(b, v));
  let ctx2d = null; const emMem = new Map();
  function em(word) {
    let v = emMem.get(word);
    if (v === undefined) {
      try { if (!ctx2d) { ctx2d = document.createElement('canvas').getContext('2d'); ctx2d.font = 'bold 100px Arial, Helvetica, sans-serif'; } v = ctx2d.measureText(word).width / 100; }
      catch { v = word.length * 0.58; }
      v *= 1.05; emMem.set(word, v);
    }
    return v;
  }
  function wrapLines(text, f, boxW) {
    const maxEm = boxW / f; const sp = em(' '); let lines = 1; let cur = 0;
    for (const w of String(text).split(/\s+/).filter(Boolean)) {
      const ww = em(w);
      if (ww > maxEm) { const parts = Math.ceil(ww / maxEm); if (cur > 0) lines++; lines += parts - 1; cur = ww - (parts - 1) * maxEm; continue; }
      if (cur === 0) cur = ww; else if (cur + sp + ww <= maxEm) cur += sp + ww; else { lines++; cur = ww; }
    }
    return lines;
  }
  const fitMem = new Map();
  function fitFont(text, boxW, boxH, fMax, fMin) {
    const key = `${text}|${boxW.toFixed(1)}|${boxH.toFixed(1)}|${fMax.toFixed(1)}|${fMin.toFixed(1)}`;
    let r = fitMem.get(key); if (r) return r;
    r = { f: fMin, ok: false };
    for (let f = fMax; f >= fMin - 1e-6; f -= 0.05) { if (wrapLines(text, f, boxW) * f * LH <= boxH + 1e-6) { r = { f, ok: true }; break; } }
    if (fitMem.size > 20000) fitMem.clear();
    fitMem.set(key, r); return r;
  }
  const shopName = () => (state.showShop ? String(state.businessName || '').trim() : '');
  const fmt = (n) => window.UI.formatMoney(n);
  const uniq = (rows) => Array.from(new Set(rows.map((r) => String(r.name || '')))).sort((a, b) => b.length - a.length).slice(0, 40);

  function pickNameBox(names, iw, nameMax, prefFn, minFn) {
    for (let n = 1; n <= 4; n++) {
      const box = Math.min(nameMax, n * prefFn * LH);
      if (names.every((t) => fitFont(t, iw, box, prefFn, minFn).f >= prefFn * 0.82)) return box;
      if (box >= nameMax - 1e-6) break;
    }
    return nameMax;
  }
  function sheetPlan(sz, rows, shop) {
    const px = 2.5; const py = 2; const bd = 0.6; const iw = sz.w - 2 * px - bd; const ih = sz.h - 2 * py - bd; const g = 0.5;
    const names = uniq(rows); const anyDisc = rows.some((r) => r.hasDiscount);
    const maxLen = rows.slice(0, 2000).reduce((m, r) => Math.max(m, fmt(r.hasDiscount ? r.now : r.price).length, r.hasDiscount ? fmt(r.price).length + 4 : 0), 6);
    const prefFn = cl(sz.h * 0.085, 2.3, 4.8); const minFn = 1.7;
    const scales = [1, 0.88, 0.78, 0.68, 0.6]; let out = null;
    for (let si = 0; si < scales.length; si++) {
      const sc = scales[si]; const last = si === scales.length - 1;
      let fs = shop ? cl(sz.h * 0.065 * sc, 1.5, 2.8) : 0; if (fs) fs = Math.min(fs, iw / (em(shop.toUpperCase()) * 1.06)); const shopH = fs ? fs * 1.25 : 0;
      const fc = cl(sz.h * 0.06 * sc, 1.5, 2.6); const codeH = fc * 1.25;
      const fp = Math.min(cl(sz.h * 0.16 * sc, 3, 10), iw / (maxLen * 0.64));
      const fw = Math.min(fp * 0.5, (iw * 0.55) / ((maxLen + 4) * 0.56)); const fv = fw * 0.85;
      const pH = anyDisc ? fw * 1.3 + 0.4 + fp * 0.85 * 1.15 + 0.4 : fp * 1.15;
      const fixed = [shopH, codeH, pH].filter(Boolean);
      const avail = ih - fixed.reduce((a, b) => a + b, 0) - (fixed.length + 1) * g;
      const bcMin = Math.min(Math.max(6, sz.h * 0.2), Math.max(1, avail * 0.55));
      let nameMax = avail - bcMin;
      if (nameMax < minFn * LH && !last) continue;
      nameMax = Math.max(minFn * LH, nameMax);
      const nameH = pickNameBox(names, iw, nameMax, prefFn, minFn);
      if (!last && !names.every((t) => fitFont(t, iw, nameH, prefFn, minFn).ok)) continue;
      out = { px, py, g, iw, prefFn, minFn, fs, shopH, fc, codeH, fp, fw, fv, pH, nameH, bcMax: iw * 0.5 };
      break;
    }
    return out;
  }
  function sheetLabels(cells, sz, rows) {
    const shop = shopName(); const p = sheetPlan(sz, rows, shop);
    const vars = `--lb-w:${sz.w}mm;--lb-h:${sz.h}mm;--lb-px:${p.px}mm;--lb-py:${p.py}mm;--lb-g:${p.g}mm;--lb-nameH:${p.nameH.toFixed(2)}mm;--lb-pH:${p.pH.toFixed(2)}mm;--lb-fp:${p.fp.toFixed(2)}mm;--lb-fw:${p.fw.toFixed(2)}mm;--lb-fv:${p.fv.toFixed(2)}mm;--lb-fc:${p.fc.toFixed(2)}mm;--lb-codeH:${p.codeH.toFixed(2)}mm;--lb-fs:${p.fs.toFixed(2)}mm;--lb-shopH:${p.shopH.toFixed(2)}mm;--lb-bcMax:${p.bcMax.toFixed(1)}mm`;
    const svgs = new Map();
    const bc = (code) => { if (!svgs.has(code)) svgs.set(code, BC.svg(code, { fluid: true, height: 40, module: 2, quiet: 8 })); return svgs.get(code); };
    const html = `<div class="lb-grid" style="${vars}">${cells.map((r) => {
      const fit = fitFont(String(r.name || ''), p.iw, p.nameH, p.prefFn, p.minFn); const f = fit.f;
      const cn = fit.ok ? 0 : Math.max(1, Math.floor((p.nameH + 0.01) / (f * LH)));
      return `<div class="lb${r.hasDiscount ? ' lb-disc' : ''}">
        <div class="lb-name"><span style="font-size:${f.toFixed(2)}mm${cn ? `;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${cn};overflow:hidden` : ''}">${esc(r.name)}</span></div>
        <div class="lb-pblock">${r.hasDiscount
          ? `<div class="lb-offer"><div class="lb-was-row"><span class="lb-was">Was ${fmt(r.price)}</span><span class="lb-save">SAVE ${fmt(r.discount)}</span></div><div class="lb-price"><span class="lb-now">NOW</span> ${fmt(r.now)}</div></div>`
          : `<div class="lb-price">${fmt(r.price)}</div>`}</div>
        <div class="lb-bc">${bc(r.barcode)}</div>
        <div class="lb-code">${esc(r.barcode)}${state.showSku && r.fromSku === false && r.sku ? ` · ${esc(r.sku)}` : ''}</div>
        ${p.shopH ? `<div class="lb-shop">${esc(shop)}</div>` : ''}
      </div>`;
    }).join('')}</div>`;
    return { html, plan: p };
  }
  function rollPlan(roll, rows, shop) {
    const narrow = roll.paper <= 58; const px = 1; const py = 1.5; const bd = 0.3; const g = 0.6;
    const iw = roll.w - 2 * px; const ih = roll.h - 2 * py - bd;
    const infoW = iw * (narrow ? 0.46 : 0.44); const names = uniq(rows); const anyDisc = rows.some((r) => r.hasDiscount);
    const maxLen = rows.slice(0, 2000).reduce((m, r) => Math.max(m, fmt(r.hasDiscount ? r.now : r.price).length + (r.hasDiscount ? 4 : 0), r.hasDiscount ? fmt(r.price).length + 4 : 0), 6);
    const scales = [1, 0.88, 0.78, 0.68, 0.6]; let out = null;
    for (let si = 0; si < scales.length; si++) {
      const sc = scales[si]; const last = si === scales.length - 1;
      let fs = shop ? cl(roll.h * 0.075 * sc, 1.5, 2.6) : 0; if (fs) fs = Math.min(fs, iw / (em(shop.toUpperCase()) * 1.06)); const shopH = fs ? fs * 1.25 : 0;
      const mainH = ih - shopH - (shopH ? g : 0);
      const fp = Math.min(cl(mainH * 0.22 * sc, 3, 8), infoW / (maxLen * 0.64));
      const fw = Math.min(fp * 0.5, infoW * 0.5 / ((maxLen + 4) * 0.56)); const fv = fw * 0.85;
      const pH = anyDisc ? fw * 1.3 + 0.4 + fp * 0.85 * 1.15 : fp * 1.15;
      const prefFn = cl(mainH * 0.12, 2.2, 3.8); const minFn = 1.6;
      let nameMax = mainH - pH - g; if (nameMax < minFn * LH && !last) continue;
      nameMax = Math.max(minFn * LH, nameMax);
      const nameH = pickNameBox(names, infoW, nameMax, prefFn, minFn);
      if (!last && !names.every((t) => fitFont(t, infoW, nameH, prefFn, minFn).ok)) continue;
      const fc = cl(mainH * 0.1 * sc, 1.5, 2.4);
      out = { px, py, g, iw, infoW, prefFn, minFn, fs, shopH, fp, fw, fv, pH, nameH, fc, codeH: fc * 1.25 };
      break;
    }
    return out;
  }
  function rollLabels(cells, roll, rows) {
    const shop = shopName(); const p = rollPlan(roll, rows, shop);
    const vars = `--rl-w:${roll.w}mm;--rl-h:${roll.h}mm;--rl-px:${p.px}mm;--rl-py:${p.py}mm;--rl-g:${p.g}mm;--rl-infoW:${p.infoW.toFixed(2)}mm;--rl-nameH:${p.nameH.toFixed(2)}mm;--rl-pH:${p.pH.toFixed(2)}mm;--rl-fp:${p.fp.toFixed(2)}mm;--rl-fw:${p.fw.toFixed(2)}mm;--rl-fv:${p.fv.toFixed(2)}mm;--rl-fc:${p.fc.toFixed(2)}mm;--rl-codeH:${p.codeH.toFixed(2)}mm;--rl-fs:${p.fs.toFixed(2)}mm;--rl-shopH:${p.shopH.toFixed(2)}mm`;
    const svgs = new Map();
    const bc = (code) => { if (!svgs.has(code)) svgs.set(code, BC.svg(code, { fluid: true, height: 40, module: 2, quiet: 8 })); return svgs.get(code); };
    const html = `<div class="rl-roll" style="${vars}">${cells.map((r) => {
      const fit = fitFont(String(r.name || ''), p.infoW, p.nameH, p.prefFn, p.minFn); const f = fit.f;
      const cn = fit.ok ? 0 : Math.max(1, Math.floor((p.nameH + 0.01) / (f * LH)));
      return `<div class="rl${r.hasDiscount ? ' rl-disc' : ''}">
        ${p.shopH ? `<div class="rl-shop">${esc(shop)}</div>` : ''}
        <div class="rl-main">
          <div class="rl-info">
            <div class="rl-name"><span style="font-size:${f.toFixed(2)}mm${cn ? `;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${cn};overflow:hidden` : ''}">${esc(r.name)}</span></div>
            <div class="rl-pblock">${r.hasDiscount
              ? `<div class="rl-was-row"><span class="rl-was">Was ${fmt(r.price)}</span><span class="rl-save">SAVE ${fmt(r.discount)}</span></div><div class="rl-price"><span class="rl-now">NOW</span> ${fmt(r.now)}</div>`
              : `<div class="rl-price">${fmt(r.price)}</div>`}</div>
          </div>
          <div class="rl-barcode">
            <div class="rl-bc">${bc(r.barcode)}</div>
            <div class="rl-code">${esc(r.barcode)}${state.showSku && r.fromSku === false && r.sku ? ` · ${esc(r.sku)}` : ''}</div>
          </div>
        </div></div>`;
    }).join('')}</div>`;
    return { html, plan: p };
  }
  function renderPreview() {
    const box = document.getElementById('sl-pv'); const note = document.getElementById('sl-pv-note');
    if (!box) return;
    try { renderPreviewNow(box, note); }
    catch (err) { console.error(err); box.innerHTML = `<div class="text-sm" style="padding:12px;color:#b91c1c">Preview problem: ${esc(err && err.message ? err.message : 'unknown')}</div>`; }
  }
  function renderPreviewNow(box, note) {
    const rows = state.rows.length ? chosen() : [];
    if (!rows.length) { box.innerHTML = '<div class="text-muted text-sm" style="padding:12px">Select a product to see the label.</div>'; if (note) note.textContent = ''; return; }
    const sample = rows.slice(0, 400);
    const pick = sample.reduce((a, r) => (r.hasDiscount && !a.hasDiscount) || (r.hasDiscount === a.hasDiscount && r.name.length > a.name.length) ? r : a, sample[0]);
    box.innerHTML = ROLLS[state.media] ? rollLabels([pick], ROLLS[state.media], sample).html : sheetLabels([pick], SIZES[state.size], sample).html;
    if (note) note.textContent = `Preview of “${pick.name}” as it will print.${state.showShop && !state.businessName ? ' No shop name is set yet (Settings → Business profile).' : ''}`;
  }

  /* ---------------- printing ---------------- */
  async function print(mode) {
    const rows = chosen();
    if (loading && !rows.length) { window.UI.toast.info('Products are still loading - try again in a moment'); return; }
    if (!rows.length) { window.UI.toast.error(state.mode === 'discount' ? 'No discounted products selected' : 'Select at least one product'); return; }
    // Everything selected, no search / category narrowing it: ask first (a mis-click must not print the whole shop).
    const allOfShop = rows.length > 1 && rows.length === state.rows.length;
    if (allOfShop && !(await confirmPrintAll(rows.length, mode === 'list' ? 1 : state.copies, mode === 'list' ? 'price list rows' : 'shelf labels'))) return;
    let pageStyle = null;
    let area = document.getElementById('print-area');
    if (!area) { area = document.createElement('div'); area.id = 'print-area'; document.body.appendChild(area); }
    const date = new Date().toLocaleDateString();
    if (mode === 'list') {
      area.innerHTML = `
        <h2 class="pl-title">${esc(state.businessName)} - ${state.mode === 'discount' ? 'Special offers' : 'Shelf price list'}</h2>
        <div class="pl-sub">${esc(date)} · ${rows.length} ${state.mode === 'discount' ? 'discounted ' : ''}products</div>
        <table class="pl-table"><thead><tr><th>#</th><th>Product</th><th>Barcode</th><th class="pl-r">Price</th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}${state.showSku && r.sku ? `<div class="pl-sku">${esc(r.sku)}</div>` : ''}</td><td class="pl-bc">${BC.svg(r.barcode, { height: 34, module: 1.6, quiet: 6 })}<div class="pl-code">${esc(r.barcode)}</div></td><td class="pl-r">${r.hasDiscount ? `<span class="pl-was">${window.UI.formatMoney(r.price)}</span><br>${window.UI.formatMoney(r.now)}<div class="pl-save">SAVE ${window.UI.formatMoney(r.discount)}</div>` : window.UI.formatMoney(r.price)}</td></tr>`).join('')}
        </tbody></table>`;
      document.body.dataset.printMode = 'list';
    } else if (ROLLS[state.media]) {
      const roll = ROLLS[state.media];
      const cells = [];
      rows.forEach((r) => { for (let i = 0; i < state.copies; i++) cells.push(r); });
      area.innerHTML = rollLabels(cells, roll, rows).html;
      document.body.dataset.printMode = 'labels';
      pageStyle = document.createElement('style');
      pageStyle.id = 'sl-page-style';
      pageStyle.textContent = `@page { size: ${roll.paper}mm auto; margin: 0; } @media print { body[data-print-mode] { margin: 0 !important; } }`;
      document.head.appendChild(pageStyle);
    } else {
      const sz = SIZES[state.size];
      const cells = [];
      rows.forEach((r) => { for (let i = 0; i < state.copies; i++) cells.push(r); });
      area.innerHTML = sheetLabels(cells, sz, rows).html;
      document.body.dataset.printMode = 'labels';
    }
    const done = () => { window.removeEventListener('afterprint', done); document.body.removeAttribute('data-print-mode'); area.innerHTML = ''; if (pageStyle) pageStyle.remove(); window.BusinessSetup?.markStepDone('labels'); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 100);
  }
})();