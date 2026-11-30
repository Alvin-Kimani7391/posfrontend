/**
 * offer-labels.js - printable shelf OFFER labels / posters (Shop tools > Offer labels).
 *
 *   OfferLabels.mount(hostEl)
 *
 * WHICH PRODUCTS: expiring soon (any window, e.g. 7 / 14 / 30 days, or "between X and Y days"), dead stock (no sales for N days),
 * running promotions, or any products picked by hand. Every source has its own filters (category, stock, search, value...).
 * THE OFFER: % off, amount off, fixed price or "just show the price"; round the result; override the price of any single product.
 * PAPER: A4 sheet (presets from a full-page poster to 40 stickers, or a CUSTOM label size that fills the page) or a label / receipt
 * printer roll (any width x height, 1-4 across). Sizes are in mm and every font is worked out from the real label size.
 * Live preview = exactly what prints (same HTML, same mm units).
 *
 * Data: GET /products, /categories, /batches/expiring, /shop/reports/dead-stock, /shop/promotions.
 */
(function (window) {
  'use strict';
  const esc = (v) => window.UI.escapeHtml(v == null ? '' : v);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const A = () => window.Api;
  const K = () => window.ModuleKit;

  const PRESETS = [
    { id: 'p1', label: 'Poster - 1 per page (full A4)', cols: 1, rows: 1 },
    { id: 'p2', label: 'A5 - 2 per page', cols: 1, rows: 2 },
    { id: 'p4', label: 'A6 - 4 per page (2 × 2)', cols: 2, rows: 2 },
    { id: 'p6', label: '6 per page (2 × 3)', cols: 2, rows: 3 },
    { id: 'p8', label: '8 per page (2 × 4)', cols: 2, rows: 4 },
    { id: 'p12', label: '12 per page (3 × 4)', cols: 3, rows: 4 },
    { id: 'p21', label: '21 per page (3 × 7)', cols: 3, rows: 7 },
    { id: 'p24', label: '24 per page (3 × 8)', cols: 3, rows: 8 },
    { id: 'p40', label: '40 per page (4 × 10)', cols: 4, rows: 10 },
    { id: 'custom', label: 'Custom size (type width × height)…' },
  ];
  const ROLL_SIZES = [[30, 20], [40, 30], [50, 30], [50, 40], [58, 40], [60, 40], [70, 50], [80, 40], [100, 50], [100, 70], [100, 150]];
  const THEMES = {
    bold:  { label: 'Bold sale',   accent: '#e11d48' },
    clean: { label: 'Clean',       accent: '#0f766e' },
    burst: { label: 'Colour block', accent: '#f97316' },
    dark:  { label: 'Dark premium', accent: '#fbbf24' },
  };
  const PREF = 'offerLabelsPrefs.v2';
  const loadPref = () => { try { return window.Storage.getPref(PREF, null) || {}; } catch { return {}; } };
  const savePref = (o) => { try { window.Storage.setPref(PREF, o); } catch { /* ignore */ } };

  /* ============================================================ state */
  const S = {
    host: null, products: null, categories: [], shop: '', loading: false,
    source: 'expiry',
    f: { search: '', cat: '', expFrom: 0, expTo: 14, incExpired: true, minQty: 1, idleDays: 60, minStock: 1, minValue: 0, sort: 'urgent' },
    pool: [],            // candidate rows for the current source
    sel: new Set(),
    over: new Map(),     // row id -> overridden offer price
    offer: { type: 'PERCENT', value: 20, round: 'NONE' },
    d: { theme: 'bold', accent: THEMES.bold.accent, headline: '', showWas: true, showSave: true, showExpiry: false, showSku: false, showShop: true, validUntil: '', footnote: '', copies: 1 },
    p: { media: 'a4', preset: 'p6', orient: 'portrait', cw: 90, ch: 60, margin: 8, gap: 3, rollPaper: 80, rollSize: '50x30', across: 1, rw: 50, rh: 30 },
  };
  Object.assign(S.d, loadPref().d || {}); Object.assign(S.p, loadPref().p || {});
  S.d.validUntil = ''; // never reuse an old date

  /* ============================================================ data */
  async function loadProducts(force) {
    if (S.products && !force) return S.products;
    const LIMIT = 100;
    const first = (await A().get('/products', { page: 1, limit: LIMIT, status: 'active' })).data;
    const pages = first.pages || 1; const chunks = new Array(pages); chunks[0] = first.items || [];
    let next = 2;
    await Promise.all(Array.from({ length: Math.min(6, Math.max(0, pages - 1)) }, async () => {
      while (next <= pages) { const pg = next++; chunks[pg - 1] = (await A().get('/products', { page: pg, limit: LIMIT, status: 'active' })).data.items || []; }
    }));
    const rows = [];
    [].concat(...chunks).forEach((p) => {
      const base = { pid: String(p._id), cat: String(p.categoryId?._id || p.categoryId || ''), sku: p.sku || '', barcode: p.barcode || '', stock: num(p.stockQuantity ?? p.quantity ?? p.stock, NaN), cost: num(p.costPrice), unit: p.unit || '' };
      if (p.hasVariants && (p.variants || []).length) {
        p.variants.forEach((v) => {
          const attrs = v.attributes && typeof v.attributes === 'object' ? Object.values(v.attributes).join(' / ') : '';
          rows.push({ ...base, id: `${p._id}:${v._id}`, vid: String(v._id), name: attrs ? `${p.name} (${attrs})` : p.name, price: num(v.sellingPrice), sku: v.sku || base.sku });
        });
      } else rows.push({ ...base, id: `${p._id}:`, vid: '', name: p.name, price: num(p.sellingPrice) });
    });
    S.products = rows; return rows;
  }
  const byPid = () => { const m = new Map(); (S.products || []).forEach((r) => { if (!m.has(r.pid)) m.set(r.pid, []); m.get(r.pid).push(r); }); return m; };
  const todayUtc = () => { const n = new Date(); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()); };
  const daysLeft = (v) => Math.round((new Date(v).getTime() - todayUtc()) / 86400000);
  const branch = () => { try { return K().branchId() || undefined; } catch { return undefined; } };

  async function buildPool() {
    const prods = await loadProducts();
    const groups = byPid(); const out = [];
    if (S.source === 'manual') return prods.map((r) => ({ ...r, why: '' }));
    if (S.source === 'expiry') {
      const to = clamp(num(S.f.expTo, 14), 0, 730);
      const { data } = await A().get('/batches/expiring', { branchId: branch(), days: Math.max(to, 1) });
      const batches = [...(S.f.incExpired ? data.expired || [] : []), ...(data.expiring || [])];
      const agg = new Map();
      batches.forEach((b) => {
        if (!(num(b.quantity) > 0) || !b.expiryDate) return;
        const d = daysLeft(b.expiryDate);
        if (d >= 0 && (d < num(S.f.expFrom) || d > to)) return;
        const pid = String(b.productId?._id || b.productId || ''); if (!pid) return;
        const key = `${pid}:${b.variantId || ''}`;
        const cur = agg.get(key) || { pid, vid: String(b.variantId || ''), qty: 0, soon: null, batches: 0 };
        cur.qty += num(b.quantity); cur.batches += 1; if (cur.soon == null || d < cur.soon.d) cur.soon = { d, date: b.expiryDate };
        agg.set(key, cur);
      });
      agg.forEach((a) => {
        let rows = groups.get(a.pid) || [];
        if (a.vid) rows = rows.filter((r) => r.vid === a.vid).length ? rows.filter((r) => r.vid === a.vid) : rows;
        rows.forEach((r) => out.push({ ...r, qtyAtRisk: a.qty, days: a.soon.d, expiry: a.soon.date, why: a.soon.d < 0 ? `Expired ${-a.soon.d}d ago · ${a.qty} left` : a.soon.d === 0 ? `Expires today · ${a.qty} left` : `Expires in ${a.soon.d}d · ${a.qty} left` }));
      });
      return out.filter((r) => r.qtyAtRisk >= num(S.f.minQty, 1));
    }
    if (S.source === 'dead') {
      const { data } = await A().get('/shop/reports/dead-stock', { days: clamp(num(S.f.idleDays, 60), 1, 730), branchId: branch() });
      const bySku = new Map(); const byName = new Map();
      prods.forEach((r) => { if (r.sku) bySku.set(r.sku, r); byName.set(r.name, r); });
      (data.items || []).forEach((x) => {
        const id = String(x.productId || x._id || x.id || '');
        let rows = id ? (groups.get(id) || []) : [];
        if (!rows.length) { const r = (x.sku && bySku.get(x.sku)) || byName.get(x.name); if (r) rows = [r]; }
        rows.forEach((r) => out.push({ ...r, onHand: num(x.onHand), costValue: num(x.costValue), retailValue: num(x.retailValue), why: `No sales ${S.f.idleDays}d · ${num(x.onHand)} on hand` }));
      });
      return out.filter((r) => r.onHand >= num(S.f.minStock, 1) && r.costValue >= num(S.f.minValue));
    }
    if (S.source === 'promos') {
      const { data } = await A().get('/shop/promotions', { state: 'active' });
      (data.promotions || []).forEach((p) => {
        let rows = [];
        if (p.scope === 'ALL') rows = prods;
        else if (p.scope === 'CATEGORIES') rows = prods.filter((r) => (p.categoryIds || []).map(String).includes(r.cat));
        else (p.productIds || []).forEach((id) => { rows = rows.concat(groups.get(String(id?._id || id)) || []); });
        rows.forEach((r) => out.push({ ...r, promo: p, why: p.name }));
      });
      return out;
    }
    return out;
  }

  /* ============================================================ offer maths */
  function roundTo(v, mode) {
    if (mode === 'NEAREST_1') return Math.round(v);
    if (mode === 'NEAREST_5') return Math.round(v / 5) * 5;
    if (mode === 'NEAREST_10') return Math.round(v / 10) * 10;
    if (mode === 'END_99') return Math.max(0, Math.ceil(v) - 0.01);
    return Math.round(v * 100) / 100;
  }
  function offerOf(r) {
    const was = r.price; let now = was; let tag = '';
    const ov = S.over.get(r.id);
    if (ov != null && ov !== '' && Number.isFinite(Number(ov))) now = Number(ov);
    else {
      let t = S.offer.type; let v = num(S.offer.value);
      if (r.promo) { t = r.promo.type; v = num(r.promo.value); }
      if (t === 'PERCENT') now = was * (1 - clamp(v, 0, 100) / 100);
      else if (t === 'AMOUNT_OFF') now = was - v;
      else if (t === 'FIXED_PRICE') now = v;
      else if (t === 'MULTI_BUY') { tag = `Buy ${r.promo.buyQty}, pay ${r.promo.payQty}`; now = was; }
      if (t !== 'NONE' && t !== 'MULTI_BUY') now = roundTo(Math.max(0, now), r.promo ? 'NONE' : S.offer.round);
    }
    now = Math.max(0, now);
    const save = Math.max(0, was - now); const pct = was > 0 ? Math.round((save / was) * 100) : 0;
    return { was, now, save, pct, tag, has: save > 0.004 };
  }
  const fmt = (n) => { const v = Math.round((Number(n) || 0) * 100) / 100; return v.toLocaleString('en-KE', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }); };
  const cur = () => { try { return (window.UI.formatMoney(0).replace(/[\d.,\s]/g, '') || 'KES'); } catch { return 'KES'; } };
  const defaultHeadline = () => 'SPECIAL OFFER'; // never reveals why the product is on offer

  /* ============================================================ label rendering (all sizes in mm) */
  const fitFont = (text, boxW, boxH, fMax, fMin, lines) => {
    // estimate with an average glyph width of .56em for bold sans text
    for (let f = fMax; f >= fMin; f -= 0.1) {
      const perLine = Math.max(1, Math.floor(boxW / (f * 0.63)));
      const need = Math.ceil(String(text).length / perLine);
      if (need <= lines && need * f * 1.15 <= boxH + 0.01) return f;
    }
    return fMin;
  };
  function themeVars(theme, accent) {
    if (theme === 'dark') return { bg: '#111827', fg: '#ffffff', sub: '#cbd5e1', acc: accent, band: accent, bandFg: '#111827', priceFg: accent, border: accent };
    if (theme === 'burst') return { bg: accent, fg: '#ffffff', sub: 'rgba(255,255,255,.88)', acc: accent, band: '#ffffff', bandFg: accent, priceFg: accent, border: accent, priceBox: '#ffffff' };
    if (theme === 'clean') return { bg: '#ffffff', fg: '#111827', sub: '#64748b', acc: accent, band: 'transparent', bandFg: accent, priceFg: '#111827', border: '#d1d5db' };
    return { bg: '#ffffff', fg: '#111827', sub: '#475569', acc: accent, band: accent, bandFg: '#ffffff', priceFg: accent, border: accent };
  }
  function labelHtml(r, W, H) {
    const o = offerOf(r); const d = S.d; const t = themeVars(d.theme, d.accent);
    const u = Math.min(W, H * 1.6);                 // reference size: short-side-biased
    const pad = clamp(Math.min(W, H) * 0.06, 1, 6);
    const innerW = W - pad * 2; const innerH = H - pad * 2;
    const wide = W / H >= 2.1 || H < 20;            // compact horizontal layout for strips / small stickers
    const head = (d.headline || defaultHeadline()).toUpperCase();
    const shop = d.showShop && S.shop ? S.shop : '';
    const cc = cur();
    const exp = d.showExpiry && r.expiry ? `Best before ${new Date(r.expiry).toLocaleDateString('en-GB', { timeZone: 'UTC' })}` : '';
    const until = d.validUntil ? `Offer ends ${new Date(d.validUntil + 'T00:00:00').toLocaleDateString('en-GB')}` : '';
    const foot = [exp, until, d.showSku && r.sku ? `SKU ${r.sku}` : '', d.footnote].filter(Boolean).join(' · ');
    const box = `width:${W}mm;height:${H}mm;box-sizing:border-box;overflow:hidden;position:relative;background:${t.bg};color:${t.fg};font-family:Arial,Helvetica,sans-serif;border:${d.theme === 'burst' ? 0 : 0.3}mm solid ${t.border};border-radius:${clamp(Math.min(W, H) * 0.04, 0, 3)}mm;`;
    const badge = (size) => (d.showSave && o.has ? `<div style="position:absolute;right:${pad}mm;top:${pad}mm;width:${size}mm;height:${size}mm;border-radius:50%;background:${d.theme === 'burst' ? '#fff' : t.acc};color:${d.theme === 'burst' ? t.acc : d.theme === 'dark' ? '#111827' : '#fff'};display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:800;line-height:1;transform:rotate(8deg);font-size:${size * 0.27}mm;z-index:2">${o.pct}%<span style="font-size:${size * 0.19}mm;font-weight:700;margin-top:.2mm">OFF</span></div>` : '');

    if (wide) {
      const priceW = innerW * 0.42; const nameW = innerW - priceW - pad;
      const nf = fitFont(r.name, nameW, innerH * (foot ? 0.62 : 0.8), innerH * 0.34, 1.6, 2);
      const priceStr = fmt(o.now); const pf = clamp(Math.min(priceW / (priceStr.length * 0.62 + 1.2), innerH * 0.62), 2.2, 40);
      const hf = clamp(innerH * 0.17, 1.4, 5); const ff = clamp(innerH * 0.13, 1.2, 3);
      return `<div style="${box}display:flex;align-items:center;gap:${pad}mm;padding:${pad}mm">
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;height:100%">
          <div style="font-size:${hf}mm;font-weight:800;letter-spacing:.06em;color:${t.acc}">${esc(head)}</div>
          <div style="font-size:${nf}mm;font-weight:800;line-height:1.1;margin-top:.4mm;overflow:hidden">${esc(r.name)}</div>
          ${foot ? `<div style="font-size:${ff}mm;color:${t.sub};margin-top:.5mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(foot)}</div>` : ''}
        </div>
        <div style="width:${priceW}mm;text-align:right;display:flex;flex-direction:column;align-items:flex-end;justify-content:center">
          ${d.showWas && o.has ? `<div style="font-size:${pf * 0.34}mm;color:${t.sub};text-decoration:line-through">${cc} ${fmt(o.was)}</div>` : ''}
          <div style="font-size:${pf}mm;font-weight:900;line-height:1;color:${t.priceFg};white-space:nowrap"><span style="font-size:${pf * 0.34}mm;font-weight:800">${esc(cc)}</span> ${priceStr}</div>
          ${o.tag ? `<div style="font-size:${pf * 0.3}mm;font-weight:800;color:${t.acc}">${esc(o.tag)}</div>` : (d.showSave && o.has ? `<div style="font-size:${pf * 0.3}mm;font-weight:800;color:${t.acc}">SAVE ${fmt(o.save)}</div>` : '')}
        </div></div>`;
    }

    const bandH = d.theme === 'clean' ? clamp(H * 0.1, 3, 14) : clamp(H * 0.15, 4, 28);
    const hf = clamp(bandH * 0.55, 1.6, 14);
    const footH = foot ? clamp(H * 0.075, 2.2, 8) : 0;
    const shopH = shop ? clamp(H * 0.06, 2, 7) : 0;
    const bodyH = H - bandH - footH - shopH - pad * 2;
    const nameBoxH = bodyH * 0.3;
    const bubble = clamp(Math.min(W, H) * 0.22, 7, 30);
    const hasBadge = d.showSave && o.has;
    const nameSide = hasBadge ? bubble + pad * 0.8 : 0;
    const nf = fitFont(r.name, innerW - nameSide * 2, nameBoxH, clamp(H * 0.085, 2, 20), 1.6, 3);
    const priceStr = fmt(o.now);
    const priceBoxH = bodyH * 0.58;
    const hasLines = (d.showWas && o.has ? 1 : 0) + ((o.tag || (d.showSave && o.has)) ? 1 : 0);
    const pf = clamp(Math.min(innerW / (priceStr.length * 0.6 + 2.4), priceBoxH / (1 + hasLines * 0.38)), 3, 60);
    const wasF = clamp(pf * 0.28, 1.6, 16);
    return `<div style="${box}display:flex;flex-direction:column">
      <div style="height:${bandH}mm;flex:none;display:flex;align-items:center;justify-content:center;background:${t.band};color:${t.bandFg};font-weight:900;letter-spacing:.12em;font-size:${hf}mm">${esc(head)}</div>
      ${d.theme === 'clean' ? `<div style="height:.6mm;background:${t.acc}"></div>` : ''}
      <div style="flex:1;min-height:0;padding:${pad}mm;display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;text-align:center">
        <div style="height:${nameBoxH}mm;flex:none;width:100%;box-sizing:border-box;padding:0 ${nameSide}mm;display:flex;align-items:center;justify-content:center;overflow:hidden"><div style="font-size:${nf}mm;font-weight:800;line-height:1.12;max-height:100%;overflow:hidden;word-break:break-word">${esc(r.name)}</div></div>
        <div style="flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;${d.theme === 'burst' ? `background:${t.priceBox};border-radius:${clamp(pf * 0.2, 1, 6)}mm;padding:${pf * 0.1}mm ${pf * 0.35}mm;` : ''}">
          ${d.showWas && o.has ? `<div style="font-size:${wasF}mm;color:${d.theme === 'burst' ? '#64748b' : t.sub};text-decoration:line-through;line-height:1.1">${esc(cc)} ${fmt(o.was)}</div>` : ''}
          <div style="font-size:${pf}mm;font-weight:900;line-height:1;color:${t.priceFg};white-space:nowrap"><span style="font-size:${pf * 0.3}mm;font-weight:800;vertical-align:top;position:relative;top:${pf * 0.08}mm">${esc(cc)}</span>${priceStr}</div>
          ${o.tag ? `<div style="font-size:${wasF * 1.2}mm;font-weight:800;color:${d.theme === 'burst' ? t.acc : t.acc};margin-top:.8mm">${esc(o.tag)}</div>` : (d.showSave && o.has ? `<div style="font-size:${wasF * 1.1}mm;font-weight:800;color:${d.theme === 'burst' ? t.acc : t.acc};margin-top:.8mm">YOU SAVE ${esc(cc)} ${fmt(o.save)}</div>` : '')}
        </div>
      </div>
      ${foot ? `<div style="height:${footH}mm;flex:none;display:flex;align-items:center;justify-content:center;font-size:${clamp(footH * 0.52, 1.3, 5)}mm;color:${t.sub};padding:0 ${pad}mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(foot)}</div>` : ''}
      ${shop ? `<div style="height:${shopH}mm;flex:none;display:flex;align-items:center;justify-content:center;font-size:${clamp(shopH * 0.55, 1.3, 5)}mm;font-weight:700;letter-spacing:.04em;color:${t.sub};border-top:.2mm solid ${d.theme === 'burst' ? 'rgba(255,255,255,.4)' : '#e5e7eb'}">${esc(shop)}</div>` : ''}
      ${(() => { const b = badge(bubble); return b ? b.replace(`top:${pad}mm`, `top:${bandH + pad * 0.5}mm`).replace('transform:rotate(8deg)', `transform:rotate(8deg);box-shadow:0 0 0 ${Math.max(0.5, bubble * 0.05)}mm ${d.theme === 'burst' ? t.acc : t.bg}`) : ''; })()}
    </div>`;
  }

  /* ============================================================ pages */
  function layout() {
    const p = S.p;
    if (p.media === 'roll') {
      const [w, h] = p.rollSize === 'custom' ? [clamp(num(p.rw, 50), 15, 200), clamp(num(p.rh, 30), 10, 300)] : p.rollSize.split('x').map(Number);
      const across = clamp(num(p.across, 1), 1, 4); const gap = 1.5;
      const paper = Math.max(num(p.rollPaper, 80), across * w + (across - 1) * gap);
      return { media: 'roll', w, h, across, gap, paper };
    }
    const land = p.orient === 'landscape'; const PW = land ? 297 : 210; const PH = land ? 210 : 297;
    const m = clamp(num(p.margin, 8), 0, 30); const gap = clamp(num(p.gap, 3), 0, 20);
    let cols; let rows; let w; let h;
    if (p.preset === 'custom') {
      w = clamp(num(p.cw, 90), 15, PW - m * 2); h = clamp(num(p.ch, 60), 10, PH - m * 2);
      cols = Math.max(1, Math.floor((PW - m * 2 + gap) / (w + gap))); rows = Math.max(1, Math.floor((PH - m * 2 + gap) / (h + gap)));
    } else {
      const pr = PRESETS.find((x) => x.id === p.preset) || PRESETS[3]; cols = land && pr.cols < pr.rows ? pr.rows : pr.cols; rows = land && pr.cols < pr.rows ? pr.cols : pr.rows;
      if (land && pr.cols >= pr.rows) { /* keep */ }
      w = +((PW - m * 2 - gap * (cols - 1)) / cols).toFixed(2); h = +((PH - m * 2 - gap * (rows - 1)) / rows).toFixed(2);
    }
    return { media: 'a4', PW, PH, m, gap, cols, rows, w, h, per: cols * rows };
  }
  const chosenRows = () => S.pool.filter((r) => S.sel.has(r.id));
  function expand() { const out = []; const c = clamp(num(S.d.copies, 1), 1, 50); chosenRows().forEach((r) => { for (let i = 0; i < c; i++) out.push(r); }); return out.slice(0, 3000); }

  function pagesHtml(L, list) {
    if (L.media === 'roll') {
      const rowsOf = []; for (let i = 0; i < list.length; i += L.across) rowsOf.push(list.slice(i, i + L.across));
      return rowsOf.map((rw) => `<div class="ol-rollrow" style="width:${L.paper}mm;height:${L.h + L.gap}mm;display:flex;justify-content:center;gap:${L.gap}mm;padding-top:${L.gap / 2}mm;box-sizing:border-box;border-bottom:.2mm dashed #9ca3af">${rw.map((r) => labelHtml(r, L.w, L.h)).join('')}</div>`).join('');
    }
    const pages = []; for (let i = 0; i < list.length; i += L.per) pages.push(list.slice(i, i + L.per));
    return pages.map((pg) => `<div class="ol-page" style="width:${L.PW}mm;height:${L.PH}mm;padding:${L.m}mm;box-sizing:border-box;display:grid;grid-template-columns:repeat(${L.cols},${L.w}mm);grid-auto-rows:${L.h}mm;gap:${L.gap}mm;justify-content:start;align-content:start;background:#fff;page-break-after:always;break-after:page;overflow:hidden">${pg.map((r) => labelHtml(r, L.w, L.h)).join('')}</div>`).join('');
  }
  function printDoc() {
    const L = layout(); const list = expand();
    if (!list.length) return window.UI.toast.error('Select at least one product');
    const page = L.media === 'roll' ? `@page{size:${L.paper}mm auto;margin:0}` : `@page{size:A4 ${S.p.orient};margin:0}`;
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Offer labels</title><style>${page}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{margin:0;padding:0;background:#fff}.ol-page:last-child{page-break-after:auto;break-after:auto}</style></head><body>${pagesHtml(L, list)}</body></html>`;
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.appendChild(f);
    f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
    setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { window.UI.toast.error('Could not open the print window'); } setTimeout(() => f.remove(), 60000); }, 350);
    savePref({ d: { ...S.d, validUntil: '' }, p: S.p });
  }

  /* ============================================================ UI */
  const CSS = `
.ol{--ol-p:var(--color-primary,#ff6600);display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:20px;align-items:start}
@media(max-width:1100px){.ol{grid-template-columns:1fr}}
.ol .oc{padding:20px;margin:0 0 16px;border-radius:16px;border:1px solid var(--color-border);box-shadow:0 1px 2px rgba(16,24,40,.04)}
.ol .sh{display:flex;gap:12px;align-items:flex-start;margin-bottom:14px}
.ol .sh b{flex:none;width:28px;height:28px;border-radius:50%;background:var(--ol-p);color:#fff;display:flex;align-items:center;justify-content:center;font-size:13px}
.ol .sh h3{margin:0;font-size:16px;line-height:1.25}.ol .sh p{margin:2px 0 0;font-size:12.5px;color:var(--color-text-muted,#64748b)}
.ol .row{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}
.ol .field{margin:0}.ol .field label{font-size:12px;font-weight:600;margin-bottom:4px;display:block}
.ol .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.ol .tile{border:1.5px solid var(--color-border);background:var(--color-surface,#fff);border-radius:14px;padding:12px;text-align:left;cursor:pointer;color:inherit;transition:.15s}
.ol .tile:hover{border-color:var(--ol-p);transform:translateY(-1px)}
.ol .tile.on{border-color:var(--ol-p);background:color-mix(in srgb,var(--ol-p) 8%,transparent);box-shadow:0 0 0 3px color-mix(in srgb,var(--ol-p) 18%,transparent)}
.ol .tile span{display:block;font-size:22px;margin-bottom:4px}.ol .tile strong{display:block;font-size:13.5px}.ol .tile small{display:block;font-size:11.5px;color:var(--color-text-muted,#64748b);margin-top:2px}
.ol .seg{display:flex;gap:6px;flex-wrap:wrap}
.ol .seg button{border:1px solid var(--color-border);background:var(--color-surface,#fff);padding:8px 14px;border-radius:999px;font-size:13px;cursor:pointer;color:inherit}
.ol .seg button.on{background:var(--ol-p);border-color:var(--ol-p);color:#fff}
.ol .chips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
.ol .chips button{border:1px solid var(--color-border);background:transparent;padding:6px 12px;border-radius:999px;font-size:12px;cursor:pointer;color:inherit}
.ol .chips button.on{background:var(--ol-p);border-color:var(--ol-p);color:#fff}
.ol .plist{max-height:440px;overflow:auto;border:1px solid var(--color-border);border-radius:12px}
.ol .pi{display:grid;grid-template-columns:auto minmax(0,1fr) auto 96px;gap:10px;align-items:center;padding:10px 12px;border-bottom:1px solid var(--color-border);font-size:13px}
.ol .pi:hover{background:rgba(127,127,127,.06)}
.ol .pi:last-child{border-bottom:0}.ol .pi .nm{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ol .pi small{display:block;color:var(--color-text-muted,#64748b);font-weight:400}
.ol .pi input.po{width:96px;padding:5px 8px;font-size:12px}
.ol .themes{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.ol .th{border:2px solid var(--color-border);border-radius:12px;padding:8px;cursor:pointer;text-align:center;font-size:12px;background:var(--color-surface,#fff)}
.ol .th.on{border-color:var(--ol-p);box-shadow:0 0 0 3px color-mix(in srgb,var(--ol-p) 18%,transparent)}
.ol .th i{display:block;height:36px;border-radius:8px;margin-bottom:6px}
.ol .pv{position:sticky;top:12px}
.ol .pvbox{background:repeating-conic-gradient(#e5e7eb 0 25%,#eef0f3 0 50%) 50%/20px 20px;border-radius:12px;padding:14px;max-height:76vh;overflow:auto}
.ol .pvwrap{margin:0 auto 14px}
.ol .bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-top:8px}
.ol .hint{font-size:12px;color:var(--color-text-muted,#64748b)}
.ol .printbtn{padding:10px 18px;border-radius:12px;font-weight:700}
.ol .pill{display:inline-block;padding:2px 10px;border-radius:999px;background:rgba(127,127,127,.14);font-size:11.5px;font-weight:600;margin-left:6px}
@media(max-width:600px){.ol .pi{grid-template-columns:auto minmax(0,1fr) 80px}.ol .pi .pr{display:none}.ol .themes{grid-template-columns:repeat(2,1fr)}.ol .pv{position:static}}
`;
  function mount(host, o) {
    S.host = host; S.sel = new Set(); if (o && o.source) S.source = o.source;
    if (!document.getElementById('ol-style')) { const st = document.createElement('style'); st.id = 'ol-style'; st.textContent = CSS; document.head.appendChild(st); }
    S.d.headline = S.d.headline || '';
    try { window.AppShell.whenProfileReady().then((pr) => { S.shop = pr?.name || window.AppShell.getUser()?.businessName || ''; drawPreview(); }).catch(() => {}); } catch { /* ignore */ }
    A().get('/categories').then(({ data }) => { S.categories = data.categories || []; drawFilters(); }).catch(() => {});
    host.innerHTML = `<div class="ol">
      <div>
        <div class="card oc"><div class="sh"><b>1</b><div><h3>Choose the products</h3><p>Pick a smart list to start from, then fine-tune with the filters.</p></div></div>
          <div class="tiles" id="ol-src">
            <button type="button" class="tile" data-s="expiry"><span>⏳</span><strong>Short-dated stock</strong><small>Moves soon-to-expire items first</small></button>
            <button type="button" class="tile" data-s="dead"><span>💤</span><strong>Slow movers</strong><small>Items not selling for a while</small></button>
            <button type="button" class="tile" data-s="promos"><span>🏷️</span><strong>Running promotions</strong><small>Labels for your live deals</small></button>
            <button type="button" class="tile" data-s="manual"><span>✋</span><strong>Pick myself</strong><small>Tick any products you like</small></button></div>
          <div id="ol-filters" style="margin-top:16px"></div></div>
        <div class="card oc"><div class="sh"><b>2</b><div><h3>Products on your labels <span class="pill" id="ol-count"></span></h3><p>Untick what you do not want. Type a price in the box to override one product.</p></div></div>
          <div class="bar" style="margin:0 0 10px"><span class="seg"><button type="button" id="ol-all">Select all</button><button type="button" id="ol-none">Clear</button></span><span class="hint" id="ol-sel"></span></div>
          <div class="plist" id="ol-list"></div></div>
        <div class="card oc"><div class="sh"><b>3</b><div><h3>The deal</h3><p>What customers see on the label.</p></div></div><div id="ol-offer"></div></div>
        <div class="card oc"><div class="sh"><b>4</b><div><h3>Look &amp; wording</h3><p>Name your deal and pick a style. Labels never say why an item is on offer.</p></div></div><div id="ol-design"></div></div>
        <div class="card oc"><div class="sh"><b>5</b><div><h3>Paper &amp; size</h3><p>A4 sheets or a label printer, any size.</p></div></div><div id="ol-paper"></div></div>
      </div>
      <div class="pv"><div class="card oc"><div class="bar" style="margin:0 0 8px"><h3 style="margin:0;font-size:16px">Live preview</h3><button class="btn btn-primary printbtn" id="ol-print">🖨️ Print / save PDF</button></div>
        <div class="hint" id="ol-info" style="margin-bottom:10px"></div><div class="pvbox" id="ol-pv"></div></div></div></div>`;
    host.querySelectorAll('#ol-src [data-s]').forEach((b) => b.addEventListener('click', () => { S.source = b.dataset.s; S.sel = new Set(); refresh(true); }));
    host.querySelector('#ol-all').addEventListener('click', () => { filtered().forEach((r) => S.sel.add(r.id)); drawList(); drawPreview(); });
    host.querySelector('#ol-none').addEventListener('click', () => { S.sel.clear(); drawList(); drawPreview(); });
    host.querySelector('#ol-print').addEventListener('click', printDoc);
    drawOffer(); drawDesign(); drawPaper();
    refresh(true);
  }
  const $ = (s) => S.host.querySelector(s);
  const val = (s) => $(s)?.value;

  function filtered() {
    const f = S.f; const q = f.search.trim().toLowerCase();
    let rows = S.pool.filter((r) => (!f.cat || r.cat === f.cat) && (!q || r.name.toLowerCase().includes(q) || (r.sku || '').toLowerCase().includes(q) || (r.barcode || '').toLowerCase().includes(q)));
    const s = f.sort;
    rows = rows.slice().sort((a, b) => s === 'urgent' ? (a.days ?? 1e9) - (b.days ?? 1e9) : s === 'value' ? (b.costValue ?? b.qtyAtRisk ?? 0) - (a.costValue ?? a.qtyAtRisk ?? 0) : s === 'price' ? b.price - a.price : a.name.localeCompare(b.name));
    return rows;
  }
  function chip(label, on, attr) { return `<button class="${on ? 'on' : ''}" ${attr}>${label}</button>`; }
  function drawFilters() {
    if (!S.host) return;
    $('#ol-src').querySelectorAll('[data-s]').forEach((b) => b.classList.toggle('on', b.dataset.s === S.source));
    const f = S.f; const el = $('#ol-filters');
    const catSel = `<div class="field"><label>Category</label><select class="select" id="f-cat"><option value="">All categories</option>${S.categories.map((c) => `<option value="${esc(c._id)}" ${f.cat === c._id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>`;
    const search = `<div class="field"><label>Search</label><input class="input" id="f-q" placeholder="Name, SKU or barcode" value="${esc(f.search)}" /></div>`;
    const sort = (opts) => `<div class="field"><label>Sort by</label><select class="select" id="f-sort">${opts.map(([k, l]) => `<option value="${k}" ${f.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
    if (S.source === 'expiry') {
      const presets = [['Expired', -1, 0], ['This week (≤7d)', 0, 7], ['≤14 days', 0, 14], ['≤30 days', 0, 30], ['≤60 days', 0, 60], ['≤90 days', 0, 90]];
      const isP = (p) => (p[1] === -1 ? f.incExpired && f.expTo === 0 : f.expFrom === p[1] && f.expTo === p[2]);
      el.innerHTML = `<div class="chips">${presets.map((p, i) => chip(p[0], isP(p), `data-p="${i}"`)).join('')}</div>
        <div class="row"><div class="field"><label>Expires from (days)</label><input class="input" type="number" min="0" id="f-from" value="${f.expFrom}" /></div>
        <div class="field"><label>Up to (days)</label><input class="input" type="number" min="0" max="730" id="f-to" value="${f.expTo}" /></div>
        <div class="field"><label>Min. qty at risk</label><input class="input" type="number" min="0" id="f-minq" value="${f.minQty}" /></div>
        ${catSel}${search}${sort([['urgent', 'Soonest expiry'], ['value', 'Most stock'], ['name', 'Name A-Z'], ['price', 'Highest price']])}</div>
        <label class="checkbox-row" style="margin-top:8px"><input type="checkbox" id="f-exp" ${f.incExpired ? 'checked' : ''} /> <span class="text-sm">Include already expired stock</span></label>`;
      el.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => { const p = presets[Number(b.dataset.p)]; if (p[1] === -1) { f.incExpired = true; f.expFrom = 0; f.expTo = 0; } else { f.expFrom = p[1]; f.expTo = p[2]; } S.sel = new Set(); refresh(true); }));
      ['f-from', 'f-to', 'f-minq'].forEach((id) => $('#' + id).addEventListener('change', () => { f.expFrom = Math.max(0, num(val('#f-from'))); f.expTo = Math.max(f.expFrom, num(val('#f-to'))); f.minQty = Math.max(0, num(val('#f-minq'))); refresh(true); }));
      $('#f-exp').addEventListener('change', () => { f.incExpired = $('#f-exp').checked; refresh(true); });
    } else if (S.source === 'dead') {
      const presets = [30, 60, 90, 180, 365];
      el.innerHTML = `<div class="chips">${presets.map((d) => chip(`No sales ${d}d`, f.idleDays === d, `data-d="${d}"`)).join('')}</div>
        <div class="row"><div class="field"><label>No sales for (days)</label><input class="input" type="number" min="1" max="730" id="f-idle" value="${f.idleDays}" /></div>
        <div class="field"><label>Min. on hand</label><input class="input" type="number" min="0" id="f-mins" value="${f.minStock}" /></div>
        <div class="field"><label>Min. cost tied up</label><input class="input" type="number" min="0" id="f-minv" value="${f.minValue}" /></div>
        ${catSel}${search}${sort([['value', 'Most money tied up'], ['name', 'Name A-Z'], ['price', 'Highest price']])}</div>`;
      el.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => { f.idleDays = Number(b.dataset.d); S.sel = new Set(); refresh(true); }));
      ['f-idle', 'f-mins', 'f-minv'].forEach((id) => $('#' + id).addEventListener('change', () => { f.idleDays = clamp(num(val('#f-idle'), 60), 1, 730); f.minStock = Math.max(0, num(val('#f-mins'))); f.minValue = Math.max(0, num(val('#f-minv'))); refresh(true); }));
    } else {
      el.innerHTML = `<div class="row">${catSel}${search}${sort([['name', 'Name A-Z'], ['price', 'Highest price']])}</div>
        <div class="hint" style="margin-top:6px">${S.source === 'promos' ? 'Shows products covered by offers running right now. Each label uses the price rule of its own promotion.' : 'Tick any products you want to make labels for.'}</div>`;
    }
    $('#f-cat').addEventListener('change', () => { f.cat = val('#f-cat'); drawList(); drawPreview(); });
    $('#f-q').addEventListener('input', window.UI.debounce ? window.UI.debounce(() => { f.search = val('#f-q'); drawList(); }, 200) : () => { f.search = val('#f-q'); drawList(); });
    $('#f-sort').addEventListener('change', () => { f.sort = val('#f-sort'); drawList(); });
    if (S.source === 'manual' || S.source === 'promos') { if (!['name', 'price'].includes(f.sort)) f.sort = 'name'; }
    else if (S.source === 'expiry' && !['urgent', 'value', 'name', 'price'].includes(f.sort)) f.sort = 'urgent';
    else if (S.source === 'dead' && !['value', 'name', 'price'].includes(f.sort)) f.sort = 'value';
  }
  async function refresh(reload) {
    if (!S.host) return;
    if (S.source === 'expiry' && !['urgent', 'value', 'name', 'price'].includes(S.f.sort)) S.f.sort = 'urgent';
    if (S.source === 'dead' && !['value', 'name', 'price'].includes(S.f.sort)) S.f.sort = 'value';
    if ((S.source === 'manual' || S.source === 'promos') && !['name', 'price'].includes(S.f.sort)) S.f.sort = 'name';
    drawFilters();
    if (reload) {
      const my = (refresh.t = (refresh.t || 0) + 1);
      $('#ol-list').innerHTML = '<div style="padding:16px" class="text-muted">Loading products…</div>';
      try { const pool = await buildPool(); if (my !== refresh.t) return; S.pool = pool; }
      catch (e) { if (my !== refresh.t) return; S.pool = []; $('#ol-list').innerHTML = `<div style="padding:16px;color:#b91c1c">${esc(e.message || 'Could not load products')}</div>`; drawPreview(); return; }
      // keep what is ticked only if it is still in the list; new sources start with everything ticked
      const ids = new Set(S.pool.map((r) => r.id));
      if (!S.sel.size && S.source !== 'manual') S.pool.forEach((r) => S.sel.add(r.id));
      S.sel = new Set([...S.sel].filter((id) => ids.has(id)));
    }
    drawList(); drawPreview();
  }
  function drawList() {
    const rows = filtered(); const box = $('#ol-list');
    $('#ol-count').textContent = `${rows.length} found`;
    $('#ol-sel').textContent = `${S.sel.size} selected`;
    if (!rows.length) { box.innerHTML = `<div style="padding:18px" class="text-muted">${S.source === 'expiry' ? 'No products expire in this window. Widen the days, or check the product has batch / expiry tracking.' : S.source === 'dead' ? 'No dead stock for these filters.' : S.source === 'promos' ? 'No promotions are running right now.' : 'No products match.'}</div>`; return; }
    const show = rows.slice(0, 300);
    box.innerHTML = show.map((r) => { const o = offerOf(r); const ov = S.over.get(r.id);
      return `<div class="pi"><input type="checkbox" data-id="${esc(r.id)}" ${S.sel.has(r.id) ? 'checked' : ''} />
      <div style="min-width:0"><div class="nm">${esc(r.name)}</div><small>${esc(r.why || r.sku || '')}</small></div>
      <div class="pr" style="text-align:right;white-space:nowrap">${o.has ? `<s style="color:#94a3b8">${fmt(o.was)}</s> ` : ''}<strong>${fmt(o.now)}</strong></div>
      <input class="input po" type="number" min="0" step="0.01" placeholder="Offer price" title="Override the offer price for this product" data-ov="${esc(r.id)}" value="${ov != null ? esc(ov) : ''}" /></div>`; }).join('')
      + (rows.length > show.length ? `<div class="hint" style="padding:10px">Showing the first ${show.length}. Use the filters to narrow the list (Select all still picks all ${rows.length}).</div>` : '');
    box.querySelectorAll('input[data-id]').forEach((c) => c.addEventListener('change', () => { c.checked ? S.sel.add(c.dataset.id) : S.sel.delete(c.dataset.id); $('#ol-sel').textContent = `${S.sel.size} selected`; drawPreview(); }));
    box.querySelectorAll('input[data-ov]').forEach((c) => c.addEventListener('change', () => { c.value === '' ? S.over.delete(c.dataset.ov) : S.over.set(c.dataset.ov, c.value); if (c.value !== '') S.sel.add(c.dataset.ov); drawList(); drawPreview(); }));
  }
  function drawOffer() {
    const o = S.offer;
    $('#ol-offer').innerHTML = `<div class="row">
      <div class="field"><label>Offer type</label><select class="select" id="o-type"><option value="PERCENT">% off</option><option value="AMOUNT_OFF">Amount off</option><option value="FIXED_PRICE">One fixed price</option><option value="NONE">Just show the normal price</option></select></div>
      <div class="field" id="o-vwrap"><label id="o-vl">Value</label><input class="input" type="number" min="0" step="0.01" id="o-val" value="${o.value}" /></div>
      <div class="field"><label>Round price</label><select class="select" id="o-round">${[['NONE', 'No rounding'], ['NEAREST_1', 'Nearest 1'], ['NEAREST_5', 'Nearest 5'], ['NEAREST_10', 'Nearest 10'], ['END_99', 'End in .99']].map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div></div>
      <div class="hint" style="margin-top:6px">Type a price in the “Offer price” box of any product to override it. Running-promotion labels use each promotion’s own rule. This only prints labels - it does not change selling prices at the till.</div>`;
    $('#o-type').value = o.type; $('#o-round').value = o.round;
    const sync = () => { $('#o-vwrap').style.display = o.type === 'NONE' ? 'none' : ''; $('#o-vl').textContent = o.type === 'PERCENT' ? 'Percent off' : o.type === 'AMOUNT_OFF' ? 'Amount off' : 'Offer price'; };
    sync();
    $('#o-type').addEventListener('change', () => { o.type = val('#o-type'); sync(); drawList(); drawPreview(); });
    $('#o-val').addEventListener('input', () => { o.value = num(val('#o-val')); drawList(); drawPreview(); });
    $('#o-round').addEventListener('change', () => { o.round = val('#o-round'); drawList(); drawPreview(); });
  }
  function drawDesign() {
    const d = S.d;
    $('#ol-design').innerHTML = `<div class="themes">${Object.entries(THEMES).map(([k, t]) => `<div class="th ${d.theme === k ? 'on' : ''}" data-t="${k}"><i style="background:${k === 'dark' ? '#111827' : k === 'burst' ? t.accent : '#fff'};border:2px solid ${k === 'dark' ? t.accent : t.accent}"></i>${t.label}</div>`).join('')}</div>
      <div class="chips" id="d-names" style="margin-top:var(--space-3)">${['SPECIAL OFFER', 'HOT DEAL', 'FLASH SALE', 'WEEKEND DEAL', 'BIG SAVINGS', 'CLEARANCE', 'NEW LOW PRICE', 'BUY MORE SAVE MORE', 'BUY 1 GET 1', 'TODAY ONLY'].map((n) => `<button type="button" class="${(d.headline || defaultHeadline()) === n ? 'on' : ''}" data-n="${n}">${n}</button>`).join('')}</div>
      <div class="row" style="margin-top:var(--space-2)">
        <div class="field"><label>Deal name</label><input class="input" id="d-head" maxlength="28" placeholder="${esc(defaultHeadline())}" value="${esc(d.headline)}" /></div>
        <div class="field"><label>Accent colour</label><input class="input" type="color" id="d-acc" value="${esc(d.accent)}" style="height:38px;padding:2px" /></div>
        <div class="field"><label>Offer ends (optional)</label><input class="input" type="date" id="d-until" value="${esc(d.validUntil)}" /></div>
        <div class="field"><label>Copies per product</label><input class="input" type="number" min="1" max="50" id="d-copies" value="${d.copies}" /></div></div>
      <div class="field" style="margin-top:var(--space-2)"><label>Small print (optional)</label><input class="input" id="d-foot" maxlength="60" placeholder="e.g. While stocks last" value="${esc(d.footnote)}" /></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:4px;margin-top:8px">
        ${[['showWas', 'Show old price (struck)'], ['showSave', 'Show % off badge / savings'], ['showExpiry', 'Show best-before date (customers will see it)'], ['showShop', 'Show shop name'], ['showSku', 'Show SKU']].map(([k, l]) => `<label class="checkbox-row"><input type="checkbox" data-k="${k}" ${d[k] ? 'checked' : ''} /> <span class="text-sm">${l}</span></label>`).join('')}</div>`;
    $('#ol-design').querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => { d.theme = b.dataset.t; d.accent = THEMES[d.theme].accent; drawDesign(); drawPreview(); }));
    $('#ol-design').querySelectorAll('#d-names [data-n]').forEach((b) => b.addEventListener('click', () => { d.headline = b.dataset.n; drawDesign(); drawPreview(); }));
    const bind = (id, fn) => $(id).addEventListener('input', () => { fn(); drawPreview(); });
    bind('#d-head', () => { d.headline = val('#d-head'); }); bind('#d-acc', () => { d.accent = val('#d-acc'); }); bind('#d-until', () => { d.validUntil = val('#d-until'); });
    bind('#d-copies', () => { d.copies = clamp(num(val('#d-copies'), 1), 1, 50); }); bind('#d-foot', () => { d.footnote = val('#d-foot'); });
    $('#ol-design').querySelectorAll('[data-k]').forEach((c) => c.addEventListener('change', () => { d[c.dataset.k] = c.checked; drawPreview(); }));
  }
  function drawPaper() {
    const p = S.p;
    $('#ol-paper').innerHTML = `<div class="seg" id="p-media"><button data-m="a4" class="${p.media === 'a4' ? 'on' : ''}">📄 A4 sheet</button><button data-m="roll" class="${p.media === 'roll' ? 'on' : ''}">🏷️ Label / receipt printer</button></div>
      <div style="margin-top:var(--space-3)" id="p-body"></div>`;
    $('#p-media').querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { p.media = b.dataset.m; drawPaper(); drawPreview(); }));
    const body = $('#p-body');
    if (p.media === 'a4') {
      body.innerHTML = `<div class="row"><div class="field"><label>Labels per page / size</label><select class="select" id="p-pre">${PRESETS.map((x) => `<option value="${x.id}" ${p.preset === x.id ? 'selected' : ''}>${x.label}</option>`).join('')}</select></div>
        <div class="field"><label>Page</label><select class="select" id="p-or"><option value="portrait" ${p.orient === 'portrait' ? 'selected' : ''}>Portrait</option><option value="landscape" ${p.orient === 'landscape' ? 'selected' : ''}>Landscape</option></select></div>
        <div class="field"><label>Page margin (mm)</label><input class="input" type="number" min="0" max="30" id="p-m" value="${p.margin}" /></div>
        <div class="field"><label>Gap between (mm)</label><input class="input" type="number" min="0" max="20" id="p-g" value="${p.gap}" /></div>
        ${p.preset === 'custom' ? `<div class="field"><label>Label width (mm)</label><input class="input" type="number" min="15" id="p-cw" value="${p.cw}" /></div><div class="field"><label>Label height (mm)</label><input class="input" type="number" min="10" id="p-ch" value="${p.ch}" /></div>` : ''}</div>`;
      ['p-pre', 'p-or', 'p-m', 'p-g', 'p-cw', 'p-ch'].forEach((id) => { const e = body.querySelector('#' + id); if (!e) return; e.addEventListener('input', () => {
        p.preset = val('#p-pre'); p.orient = val('#p-or'); p.margin = num(val('#p-m'), 8); p.gap = num(val('#p-g'), 3);
        if (body.querySelector('#p-cw')) { p.cw = num(val('#p-cw'), 90); p.ch = num(val('#p-ch'), 60); }
        if (id === 'p-pre') drawPaper(); drawPreview(); }); });
    } else {
      body.innerHTML = `<div class="row"><div class="field"><label>Paper width (mm)</label><select class="select" id="r-paper">${[[58, '58 mm roll'], [80, '80 mm roll'], [100, '100 mm label roll'], [110, '110 mm label roll']].map(([v, l]) => `<option value="${v}" ${p.rollPaper === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label>Label size</label><select class="select" id="r-size">${ROLL_SIZES.map(([w, h]) => `<option value="${w}x${h}" ${p.rollSize === `${w}x${h}` ? 'selected' : ''}>${w} × ${h} mm</option>`).join('')}<option value="custom" ${p.rollSize === 'custom' ? 'selected' : ''}>Custom…</option></select></div>
        <div class="field"><label>Labels across</label><select class="select" id="r-across">${[1, 2, 3, 4].map((n) => `<option value="${n}" ${p.across === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        ${p.rollSize === 'custom' ? `<div class="field"><label>Width (mm)</label><input class="input" type="number" min="15" max="200" id="r-w" value="${p.rw}" /></div><div class="field"><label>Height (mm)</label><input class="input" type="number" min="10" max="300" id="r-h" value="${p.rh}" /></div>` : ''}</div>
        <div class="hint" style="margin-top:6px">Prints one row of labels per cut, down a continuous strip. In the print dialog choose your label printer and turn headers/footers off.</div>`;
      ['r-paper', 'r-size', 'r-across', 'r-w', 'r-h'].forEach((id) => { const e = body.querySelector('#' + id); if (!e) return; e.addEventListener('input', () => {
        p.rollPaper = num(val('#r-paper'), 80); p.rollSize = val('#r-size'); p.across = num(val('#r-across'), 1);
        if (body.querySelector('#r-w')) { p.rw = num(val('#r-w'), 50); p.rh = num(val('#r-h'), 30); }
        if (id === 'r-size') drawPaper(); drawPreview(); }); });
    }
  }
  function drawPreview() {
    if (!S.host) return;
    const box = $('#ol-pv'); const L = layout(); const all = expand();
    const labels = chosenRows().length; const total = all.length;
    let info;
    if (L.media === 'roll') info = `${labels} product(s) · ${total} label(s) · ${L.w} × ${L.h} mm, ${L.across} across on ${L.paper} mm paper · ${Math.ceil(total / L.across)} strip row(s)`;
    else info = `${labels} product(s) · ${total} label(s) · ${L.w} × ${L.h} mm each · ${L.cols} × ${L.rows} = ${L.per} per A4 page · ${Math.max(1, Math.ceil(total / L.per))} page(s)`;
    $('#ol-info').textContent = info;
    if (!total) { box.innerHTML = '<div class="hint" style="padding:30px;text-align:center">Tick some products to see their labels here.</div>'; return; }
    const avail = Math.max(200, box.clientWidth - 28);
    const MM = 96 / 25.4;
    const pw = L.media === 'roll' ? L.paper : L.PW;
    const scale = Math.min(1.6, avail / (pw * MM));
    const maxPrev = L.media === 'roll' ? L.across * 12 : L.per * 2;     // first two pages / first 12 strip rows only
    const sample = all.slice(0, maxPrev);
    const inner = pagesHtml(L, sample);
    const pages = L.media === 'roll' ? 1 : Math.min(2, Math.ceil(total / L.per));
    const rowsN = L.media === 'roll' ? Math.ceil(sample.length / L.across) : 0;
    const h = L.media === 'roll' ? rowsN * (L.h + L.gap) : pages * L.PH;
    box.innerHTML = `<div class="pvwrap" style="width:${pw * MM * scale}px;height:${h * MM * scale}px;overflow:hidden"><div style="width:${pw}mm;transform:scale(${scale});transform-origin:top left">${inner}</div></div>
      ${(L.media === 'roll' ? all.length > sample.length : total > sample.length) ? `<div class="hint" style="text-align:center">Preview shows the first ${L.media === 'roll' ? 'rows' : 'two pages'}; printing includes everything.</div>` : ''}`;
    box.querySelectorAll('.ol-page').forEach((e) => { e.style.boxShadow = '0 0 0 1px #d1d5db'; });
  }

  window.addEventListener('resize', () => { if (S.host && S.host.isConnected) drawPreview(); });
  window.OfferLabels = { mount };
})(window);