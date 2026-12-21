/**
 * wholesale.js - the till's copy of the server rule (backend src/utils/wholesale.js). PREVIEW ONLY online:
 * the server recomputes the price on "Complete sale". Offline, this is what the till charges, and the server
 * re-checks it on sync.
 *
 * RULE: a line is WHOLESALE when the business has the wholesalePricing feature, the product is wholesaleEnabled with
 * moq > 0, and the TOTAL quantity of that product in the cart (all variants / repeated lines) is >= moq. The wholesale
 * price is the variant's own wholesalePrice, else the product's, and only counts when it is LOWER than retail.
 * Money here is decimal KES (as the API returns it).
 */
(function (window) {
  'use strict';
  const pos = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;

  function featureOn() {
    try {
      const shell = window.AppShell;
      if (shell && shell.hasFeature && shell.hasFeature('wholesalePricing')) return true;
      const ctx = window.Offline && window.Offline.context && window.Offline.context.get && window.Offline.context.get();
      return !!(ctx && ctx.business && ctx.business.wholesalePricing);
    } catch { return false; }
  }

  function qtyByProduct(cart) {
    const m = new Map();
    (cart || []).forEach((i) => {
      const k = String(i.product._id);
      m.set(k, (m.get(k) || 0) + (Number(i.quantity) || 0));
    });
    return m;
  }

  /** Wholesale unit price for this product/variant, or null when none is usable. */
  function priceOf(product, variant) {
    const retail = variant ? variant.sellingPrice : product.sellingPrice;
    const wp = variant && pos(Number(variant.wholesalePrice)) ? Number(variant.wholesalePrice)
      : pos(Number(product.wholesalePrice)) ? Number(product.wholesalePrice) : null;
    return wp !== null && wp < retail ? wp : null;
  }

  const money = (n) => (window.UI && window.UI.formatMoney ? window.UI.formatMoney(n) : 'KES ' + (Math.round(n * 100) / 100).toLocaleString('en-KE', { maximumFractionDigits: 2 }));
  const qtyTxt = (n) => String(Math.round(n * 1000) / 1000);
  /** "KES 400 for 10 · KES 70 each above" for a product with MOQ bundle pricing, else null. */
  function bundleText(product, variant) {
    if (!product || !product.wholesaleEnabled || !pos(Number(product.moq)) || !pos(Number(product.moqTotal)) || (variant && pos(Number(variant.wholesalePrice)))) return null;
    const am = Number(product.afterMoqPrice);
    return `${money(Number(product.moqTotal))} for ${qtyTxt(Number(product.moq))}` + (pos(am) ? ` · ${money(am)} each above` : '');
  }

  /** @returns {{unit:number, priceType:'RETAIL'|'WHOLESALE', retail:number, wholesale:number|null, moq:number|null}} */
  function resolve(product, variant, productQty) {
    const retail = variant ? variant.sellingPrice : product.sellingPrice;
    const out = { unit: retail, priceType: 'RETAIL', retail, wholesale: null, moq: null };
    if (!featureOn() || !product.wholesaleEnabled || !pos(Number(product.moq))) return out;
    const wp = priceOf(product, variant);
    if (wp === null) return out;
    out.wholesale = wp;
    out.moq = Number(product.moq);
    out.bundleText = bundleText(product, variant);
    const qty = Number(productQty) || 0;
    if (qty >= out.moq) {
      // MOQ bundle pricing (same rule as the server, utils/wholesale.js): floor(qty/moq) x MOQ price + the rest at the after-MOQ price
      // (or MOQ price / moq). unit = exact average, so unit x qty is the exact total; unitInt = rounded-up cent price for offline lines.
      const mt = Number(product.moqTotal);
      if (pos(mt) && !(variant && pos(Number(variant.wholesalePrice)))) {
        const am = Number(product.afterMoqPrice); const extra = pos(am) ? am : mt / out.moq;
        const n = Math.floor(qty / out.moq + 1e-9); const rem = Math.max(0, Math.round((qty - n * out.moq) * 1000) / 1000);
        const totalC = Math.round((n * mt + rem * extra) * 100); const eff = totalC / 100 / qty;
        const parts = []; if (n > 0) parts.push(`${n} × ${money(mt)}`); if (rem > 0) parts.push(`${qtyTxt(rem)} × ${money(extra)}`);
        out.breakdown = parts.join(' + ');
        if (eff < retail) { out.unit = eff; out.unitInt = Math.ceil(eff * 100 - 1e-9) / 100; out.bundle = true; out.priceType = 'WHOLESALE'; }
        return out;
      }
      out.unit = wp; out.priceType = 'WHOLESALE';
    }
    return out;
  }

  /** Price info for a cart item (ignores any override; the caller applies that). */
  function forItem(cart, item) {
    return resolve(item.product, item.variant, qtyByProduct(cart).get(String(item.product._id)));
  }

  window.Wholesale = { featureOn, qtyByProduct, priceOf, resolve, forItem, bundleText };
})(window);