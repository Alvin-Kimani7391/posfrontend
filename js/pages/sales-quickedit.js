/**
 * sales-quickedit.js - 3-dots menu on every product line of the Sales screen (search list AND cart).
 *
 *   Edit product            -> the SAME Edit product window as Products (window.ProductEditor, from products.js), opened on the till
 *   View & adjust stock     -> the till's own receive / adjust window (StockFix, manual mode), online and offline
 *
 * OFFLINE: both windows open from the copy on this till. A product edit made with no internet is applied on the till at once
 * and kept in a queue on this device; it uploads by itself when the internet is back. Stock changes use the till's own outbox.
 * Loaded after sales.js (which provides window.SalesQE and draws the dots button).
 */
(function () {
  'use strict';
  if (!document.body || document.body.dataset.page !== 'sales') return;

  const esc = (v) => window.UI.escapeHtml(v == null ? '' : String(v));
  const offline = () => { try { return !!window.Connectivity && !window.Connectivity.isOnline(); } catch { return false; } };
  const can = (perm) => { try { return !!window.Permissions.can(window.AppShell.getUser(), perm); } catch { return true; } };

  /* ------------------------------------------------------------------ styles */
  const st = document.createElement('style');
  st.textContent = `
  .qe-dots{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;margin:0 6px 0 0;padding:0;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--color-text-secondary,#64748b);cursor:pointer;vertical-align:middle;flex:none;-webkit-tap-highlight-color:transparent}
  .qe-dots:hover,.qe-dots[aria-expanded="true"]{background:var(--color-primary-50,#eef2ff);border-color:var(--color-border,#e5e7eb);color:var(--color-primary,#4f46e5)}
  .qe-main{font-style:normal;font-size:10.5px;font-weight:700;padding:1px 7px;margin-left:4px;border-radius:999px;background:#e0e7ff;color:#3730a3;vertical-align:middle}
  .qe-choice{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:12px 14px;border:1.5px solid var(--color-border,#d1d5db);border-radius:12px;background:var(--color-surface,#fff);color:inherit;font:inherit;text-align:left;cursor:pointer}
  .qe-choice:hover,.qe-choice:focus-visible{border-color:var(--color-primary,#2563eb);background:rgba(37,99,235,.06);outline:none}
  .qe-choice small{display:block;font-size:12px;color:var(--color-text-secondary,#64748b);margin-top:2px}
  .qe-choice-price{font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap}
  .qe-menu{position:fixed;z-index:2500;min-width:220px;max-width:min(300px,calc(100vw - 16px));background:var(--color-surface,#fff);border:1px solid var(--color-border,#e5e7eb);border-radius:14px;box-shadow:0 18px 48px rgba(16,24,40,.22);padding:6px}
  .qe-menu .qe-h{padding:8px 12px 6px;border-bottom:1px solid var(--color-border,#e5e7eb);margin-bottom:6px;font-weight:700;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .qe-menu .qe-i{display:flex;align-items:center;gap:10px;width:100%;min-height:42px;padding:0 12px;border:0;border-radius:9px;background:transparent;font:inherit;font-size:14px;font-weight:500;color:var(--color-text,#111827);text-align:left;cursor:pointer}
  .qe-menu .qe-i:hover,.qe-menu .qe-i:focus-visible{background:var(--color-primary-50,#eef2ff);outline:none}
  .qe-menu .qe-i i{width:18px;text-align:center;color:var(--color-text-secondary,#5b6475)}
  .qe-back{position:fixed;inset:0;z-index:2499;background:rgba(15,23,42,.4)}
  @media(max-width:560px){.qe-menu{left:0!important;right:0;top:auto!important;bottom:0;max-width:none;border-radius:18px 18px 0 0;padding:8px 8px calc(10px + env(safe-area-inset-bottom))}.qe-menu .qe-i{min-height:50px;font-size:15px}.qe-dots{width:30px;height:30px}}`;
  document.head.appendChild(st);

  // SPEED: the product / stock windows scroll smoothly on slow tills: no blur behind them, no entry animation on the card, scrolling kept inside the window.
  const sp = document.createElement('style');
  sp.textContent = `
  .modal-backdrop,.sf-ov{-webkit-backdrop-filter:none!important;backdrop-filter:none!important;animation-duration:.08s!important}
  .modal-backdrop .modal{animation:none!important;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;contain:layout style;transform:translateZ(0)}
  .sf-card{animation:none!important}
  .sf-body{overscroll-behavior:contain;-webkit-overflow-scrolling:touch}`;
  document.head.appendChild(sp);
  setTimeout(() => { try { if (window.ProductEditor && window.ProductEditor.warm) window.ProductEditor.warm(); } catch { /* ignore */ } }, 2500);

  /* ------------------------------------------------------------------ offline queue of product edits */
  const QKEY = 'pos.qe.queue.v1';
  const readQ = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch { return []; } };
  const writeQ = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch { /* ignore */ } };
  const NUMERIC = new Set(['costPrice', 'sellingPrice', 'defaultDiscount', 'taxRate', 'lowStockThreshold', 'unitValue', 'moq', 'wholesalePrice']);
  function applyLocal(id, body) {
    const reg = window.SalesQE && window.SalesQE.registry.get(String(id));
    const patch = {};
    Object.keys(body || {}).forEach((k) => { if (body[k] !== undefined) patch[k] = NUMERIC.has(k) && body[k] !== '' && body[k] !== null && !Number.isNaN(Number(body[k])) ? Number(body[k]) : body[k]; });
    if (reg) Object.assign(reg, patch);
    return patch;
  }
  const isNet = (e) => !e || !e.status || e.status === 0 || e.status >= 500 || e.code === 'NETWORK_ERROR' || e.code === 'OFFLINE';
  const putSeen = new Set(); // products whose save answer already refreshed the till
  const origPut = window.Api.put.bind(window.Api);
  window.Api.put = function (path, body, opts) {
    const m = /^\/products\/([^/?#]+)$/.exec(String(path));
    if (!m) return origPut(path, body, opts);
    const id = decodeURIComponent(m[1]);
    const queue = () => {
      const q = readQ().filter((x) => x.id !== id); q.push({ id, body, at: Date.now() }); writeQ(q);
      const patch = applyLocal(id, body);
      window.UI.toast.warning('Saved on this till. The product update uploads when the internet is back.');
      return { data: { queued: true, product: patch } };
    };
    const done = (prod) => { try { window.SalesQE.refresh(id, prod || null); putSeen.add(id); } catch { /* ignore */ } };
    if (offline()) { const r = queue(); done(r.data.product); return Promise.resolve(r); }
    return origPut(path, body, opts).then((r) => { done(r && r.data && r.data.product); return r; }, (e) => { if (isNet(e)) { const r = queue(); done(r.data.product); return r; } throw e; });
  };
  let flushing = false;
  async function flush() {
    if (flushing || offline()) return;
    const q = readQ(); if (!q.length) return;
    flushing = true;
    try {
      let rest = q.slice();
      for (const it of q) {
        try { await origPut(`/products/${encodeURIComponent(it.id)}`, it.body); rest = rest.filter((x) => x !== it && !(x.id === it.id && x.at === it.at)); writeQ(rest); if (window.SalesQE) window.SalesQE.refresh(it.id); }
        catch (e) {
          if (isNet(e)) break;
          rest = rest.filter((x) => !(x.id === it.id && x.at === it.at)); writeQ(rest);
          window.UI.toast.error(`A product change made offline could not be saved: ${e.message}`);
        }
      }
      if (!rest.length) window.UI.toast.success('Product changes made offline are uploaded');
    } finally { flushing = false; }
  }
  try { window.Connectivity.onChange((on) => { if (on) setTimeout(flush, 800); }); } catch { /* ignore */ }
  setTimeout(flush, 4000); setInterval(flush, 60000);

  /* ------------------------------------------------------------------ actions */
  function productOf(pid) { return window.SalesQE.registry.get(String(pid)) || null; }

  async function editProduct(pid) {
    if (!window.ProductEditor) { window.UI.toast.error('The product editor is still loading, try again in a moment'); return; }
    const hint = productOf(pid);
    try {
      await window.ProductEditor.edit(pid, {
        product: hint,
        onDone: async () => {
          if (putSeen.has(String(pid))) { putSeen.delete(String(pid)); return; } // already refreshed from the save answer, instantly
          let fresh = null;
          if (!offline()) { try { fresh = (await window.Api.get(`/products/${pid}`, undefined, { fresh: true })).data.product; } catch { /* use what we have */ } }
          window.SalesQE.refresh(pid, fresh || null);
        },
      });
    } catch (err) { window.UI.toast.error(err.message || 'Could not open the product'); }
  }

  async function manageVariants(pid) {
    if (!window.ProductEditor) { window.UI.toast.error('The product editor is still loading, try again in a moment'); return; }
    if (offline()) { window.UI.toast.info('Variants can be added or changed when the till is online'); return; }
    try { await window.ProductEditor.variants(pid, { onDone: () => window.SalesQE.refresh(pid) }); } catch (err) { window.UI.toast.error(err.message || 'Could not open the variants'); }
  }

  async function stockNow(product, variant) {
    const S = window.Offline && window.Offline.stock;
    const vid = variant ? String(variant._id) : null;
    if (offline()) return S ? (Number(S.available(product._id, vid)) || 0) : 0;
    try {
      // The backend's stock-levels figure adds the variants into the product, so the exact row is read from /inventory
      // (the main product row has no variantId; each variant has its own row). The search matches the PRODUCT's name / SKU / barcode.
      const branchId = window.AppShell.getActiveBranchId() || undefined;
      let page = 1, pages = 1;
      do {
        const { data } = await window.Api.get('/inventory', { branchId, page, limit: 100, search: product.sku || product.name }, { fresh: true });
        const hit = (data.items || []).find((r) => String((r.productId && r.productId._id) || r.productId) === String(product._id) && String((r.variantId && r.variantId._id) || r.variantId || '') === (vid || ''));
        if (hit) return Number(hit.quantity) || 0;
        pages = data.pages || 1; page += 1;
      } while (page <= pages && page <= 10);
      return 0;
    } catch { return S ? (Number(S.available(product._id, vid)) || 0) : 0; }
  }

  async function adjustStock(pid, vid) {
    const product = productOf(pid);
    if (!product) { window.UI.toast.error('Product not found on this till'); return; }
    if (!window.StockFix) { window.UI.toast.error('Stock window not loaded, refresh the page'); return; }
    const variant = vid ? (product.variants || []).find((v) => String(v._id) === String(vid)) || null : null;
    const off = offline();
    // The window opens at once; the current figure fills in a moment later.
    await window.StockFix.open({ product, variant, needed: 0, available: stockNow(product, variant), offline: off, manual: true });
  }

  /* ------------------------------------------------------------------ the menu */
  let openBtn = null;
  function closeMenu() {
    document.querySelectorAll('.qe-menu,.qe-back').forEach((n) => n.remove());
    if (openBtn) { openBtn.setAttribute('aria-expanded', 'false'); openBtn = null; }
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', closeMenu);
  }
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); } }

  function openMenu(btn) {
    if (openBtn === btn) { closeMenu(); return; }
    closeMenu();
    const pid = btn.dataset.pid; const vid = btn.dataset.vid;
    const product = productOf(pid);
    const items = [];
    if (can('products.update') || !product) items.push(['edit', 'fa-pen-to-square', 'Edit product']);
    items.push(['stock', 'fa-boxes-stacked', 'View & adjust stock']);
    if (can('products.update') && (!vid || true)) items.push(['variants', 'fa-layer-group', 'Variants: add / edit']);
    const m = document.createElement('div');
    m.className = 'qe-menu'; m.setAttribute('role', 'menu');
    const label = product ? `${product.name}${vid ? ' (variant)' : ''}` : 'Product';
    m.innerHTML = `<div class="qe-h">${esc(label)}</div>` + items.map((it) => `<button type="button" role="menuitem" class="qe-i" data-act="${it[0]}"><i class="fa-solid ${it[1]}" aria-hidden="true"></i><span>${it[2]}</span></button>`).join('');
    const narrow = window.matchMedia('(max-width: 560px)').matches;
    if (narrow) { const back = document.createElement('div'); back.className = 'qe-back'; back.addEventListener('click', (e) => { e.stopPropagation(); closeMenu(); }); document.body.appendChild(back); }
    document.body.appendChild(m);
    btn.setAttribute('aria-expanded', 'true'); openBtn = btn;
    if (!narrow) {
      const r = btn.getBoundingClientRect(); const w = m.offsetWidth; const h = m.offsetHeight;
      let left = r.left; if (left + w > window.innerWidth - 8) left = Math.max(8, window.innerWidth - w - 8);
      let top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
      m.style.left = `${left}px`; m.style.top = `${top}px`;
    }
    const f = m.querySelector('.qe-i'); if (f) f.focus({ preventScroll: true });
    m.addEventListener('click', (e) => {
      e.stopPropagation();
      const it = e.target.closest('.qe-i'); if (!it) return;
      closeMenu();
      if (it.dataset.act === 'edit') editProduct(pid); else if (it.dataset.act === 'variants') manageVariants(pid); else adjustStock(pid, vid);
    });
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', closeMenu);
  }

  // Capture phase: the dots never trigger the row underneath (adding to the cart) and never close the search list.
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-qe]');
    if (b) { e.preventDefault(); e.stopPropagation(); openMenu(b); return; }
    if (openBtn && !(e.target.closest && e.target.closest('.qe-menu'))) closeMenu();
  }, true);
  document.addEventListener('mousedown', (e) => { if (e.target.closest && e.target.closest('[data-qe],.qe-menu')) e.preventDefault(); }, true); // keep the search box focused / list open
})();
