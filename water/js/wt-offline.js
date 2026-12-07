/**
 * wt-offline.js - Six Star Water works WITHOUT internet, then syncs (same promise as the hardware till).
 *  Offline you can: sign in (js/core/wt-offline-login.js), receive water, transfer, purify, bottle (whole batch), add bottles to stock, sell (refill + bottled; cash / bank / credit), add expenses.
 *  1. SAVED COPY  every page of data the app reads is kept on this device (IndexedDB) and refreshed while online.
 *  2. OFFLINE WORK each action is checked on the device, shown at once (tank levels, stock, receipts) and put in an ORDERED outbox with its own idempotency key + real time.
 *                 Bottling steps stay linked through temporary ids (tmp_...).
 *  3. SYNC        when the internet is back the outbox is sent in order. The server re-checks everything; anything refused stays under "Needs attention" (Retry / Discard). A sale is never recorded twice.
 *  Offline M-Pesa STK is not possible (use cash, bank, credit, or a till code you already have).   window.WTOffline: status() / sync() / warm() / pending()
 */
(function (window, document) {
  'use strict';
  const Api = window.Api, Storage = window.Storage; if (!Api || window.WTOffline) return;
  const origGet = Api.get, origPost = Api.post, ApiError = Api.ApiError;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const r2 = (n) => Math.round((+n || 0) * 100) / 100, r3 = (n) => Math.round((+n || 0) * 1000) / 1000;
  const clone = (v) => { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } };
  const isOff = () => { try { return navigator.onLine === false || (window.Connectivity ? !window.Connectivity.isOnline() : false); } catch (e) { return false; } }; // the browser saying 'offline' is trusted at once; the server probe covers dead wifi
  const net = (e) => !!e && (e.code === 'NETWORK_ERROR' || (!e.status && e.name !== 'ApiError'));
  const branch = () => (Storage.getActiveBranchId && Storage.getActiveBranchId()) || '';
  const toast = (m, t) => { try { window.UI.toast[t || 'success'](m); } catch (e) { /* ignore */ } };
  const bad = (m) => new ApiError(m, { code: 'OFFLINE_CHECK', status: 400 });

  /* ---------------- tiny IndexedDB key-value store ---------------- */
  let dbp; const db = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('wt-offline', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const kvGet = (k) => db().then((d) => new Promise((res) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); })).catch(() => undefined);
  const kvSet = (k, v) => db().then((d) => new Promise((res) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(true); t.onerror = () => res(false); })).catch(() => false);

  const fresh = () => ({ tank: {}, stock: {}, batches: {}, sales: [], n: 0 });
  let X = { out: [], bad: [], L: fresh(), kind: {}, idmap: {}, offIds: {} };
  const ready = kvGet('state').then((s) => { if (s) X = Object.assign(X, s); }).catch(() => {});
  const persist = () => kvSet('state', X);
  const sig = (path, q) => path + '?' + JSON.stringify(Object.keys(q || {}).sort().map((k) => [k, q[k]]));
  const tmp = (p) => { X.L.n += 1; return 'tmp_' + p + Date.now().toString(36) + X.L.n; };

  /* ---------------- local effects (shown immediately) ---------------- */
  const tankDelta = (id, d) => { X.L.tank[id] = r3((X.L.tank[id] || 0) + d); };
  const stockDelta = (pid, loc, u) => { const s = (X.L.stock[pid] = X.L.stock[pid] || {}); s[loc] = (s[loc] || 0) + u; };
  async function cachedData(path) { const c = await kvGet('p:' + path); return c ? overlay(path, clone(c)) : null; }
  const tanksNow = async () => { const c = await cachedData('/water/tanks'); return (c && c.data && c.data.tanks) || []; };
  const catalogNow = async () => { const c = await cachedData('/water/sales/catalog'); return (c && c.data) || { products: [], refillSizes: [] }; };

  function overlay(path, r) {
    if (r && r.data && X.offIds && Object.keys(X.offIds).length) { const d0 = r.data, arr = /^\/water\/(sales|production)$/.test(path) && (d0.items || d0.sales || d0.batches); if (Array.isArray(arr)) arr.forEach((s) => { const o = X.offIds[s.id]; if (o) { s.offline = true; s.offlineRef = o.ref; } }); const one = d0.sale || d0.batch; if (one && X.offIds[one.id]) { one.offline = true; one.offlineRef = X.offIds[one.id].ref; } }
    if (r && r.data && path === '/water/sales') { const a0 = r.data.items || r.data.sales; if (Array.isArray(a0)) { const ids = new Set(a0.map((x) => x.id)); (X.arch || []).forEach((h) => { if (!ids.has(h.serverId) && !a0.some((x) => x.saleNo === h.serverNo && h.serverNo)) { const c = clone(h.sale); c.offline = true; c.pending = false; c.synced = true; c.id = h.serverId || c.id; if (h.serverNo) c.saleNo = h.serverNo; a0.push(c); } }); a0.sort((x, y) => new Date(y.soldAt) - new Date(x.soldAt)); } }
    if (!r || !r.data || !(X.out.length || Object.keys(X.L.batches).length)) return r; const L = X.L, d = r.data;
    if (path === '/water/tanks' || path === '/water/dashboard') {
      const arr = d.tanks || (d.dashboard && d.dashboard.tanks);
      if (Array.isArray(arr)) arr.forEach((t) => { X.kind[t.id] = t.kind; const x = L.tank[t.id]; if (x) { t.currentLitres = r3((t.currentLitres || 0) + x); if (t.availableLitres != null) t.availableLitres = r3(t.availableLitres + x); if (t.freeLitres != null) t.freeLitres = r3(t.freeLitres - x); } });
    }
    if (path === '/water/sales/catalog') {
      let pl = 0; Object.keys(L.tank).forEach((id) => { if (X.kind[id] === 'PURIFIED') pl += L.tank[id]; });
      if (d.purifiedAvailableLitres != null) d.purifiedAvailableLitres = Math.max(0, r3(d.purifiedAvailableLitres + pl));
      (d.products || []).forEach((p) => { const s = L.stock[p.id]; if (s) p.shopFloorUnits = Math.max(0, (p.shopFloorUnits || 0) + (s.SHOP_FLOOR || 0)); });
    }
    if (path === '/water/sales') { const a = d.items || d.sales; if (Array.isArray(a) && L.sales.length) { const have = new Set(a.map((x) => x.id)); a.unshift.apply(a, clone(L.sales.filter((x) => !have.has(x.id)))); } }
    if (path === '/water/production') { const a = d.items || d.batches; const loc = Object.values(L.batches).filter((b) => /^tmp_/.test(b.id)); if (Array.isArray(a) && loc.length) a.unshift.apply(a, clone(loc)); }
    const m = /^\/water\/production\/([a-f0-9]{24})$/.exec(path); if (m && d.batch && L.batches[m[1]]) Object.assign(d.batch, clone(L.batches[m[1]]));
    return r;
  }
  function localGet(path) {
    let m = /^\/water\/production\/(tmp_\w+)$/.exec(path); if (m && X.L.batches[m[1]]) return { success: true, data: { batch: clone(X.L.batches[m[1]]) } };
    m = /^\/water\/sales\/(tmp_\w+)$/.exec(path); if (m) { const s = X.L.sales.find((x) => x.id === m[1]); if (s) return { success: true, data: { sale: clone(s) } }; }
    return null;
  }

  /* ---------------- reads: always keep a saved copy ---------------- */
  Api.get = async function (path, query, opts) {
    if (!/^\/(water|business|branches)/.test(path)) return origGet(path, query, opts);
    await ready; const lg = localGet(path); if (lg) return lg;
    const key = sig(path, query);
    if (!isOff()) { try { const r = await origGet(path, query, opts); if (r && r.success !== false) { kvSet('g:' + key, r); kvSet('p:' + path, r); } return overlay(path, r); } catch (e) { if (!net(e)) throw e; } }
    const c = (await kvGet('g:' + key)) || (await kvGet('p:' + path));
    if (!c && path === '/water/sales') return overlay(path, { success: true, data: { items: [], sales: [] } });
    if (!c) throw new ApiError('This page was not opened on this device while online yet, so it has no saved copy. Connect once and open it.', { code: 'OFFLINE_NO_COPY' });
    return overlay(path, clone(c));
  };

  /* ---------------- writes: send now, or keep in the outbox ---------------- */
  const EM = [[/^\/water\/receipts$/, 'receipt'], [/^\/water\/transfers$/, 'transfer'], [/^\/water\/purifications$/, 'purify'], [/^\/water\/production$/, 'bnew'], [/^\/water\/production\/([^/]+)\/(approve|start|record|inspect)$/, 'bstep'], [/^\/water\/finished-goods\/(receipts|transfers|adjustments)$/, 'fg'], [/^\/water\/sales$/, 'sale'], [/^\/water\/expenses$/, 'exp'], [/^\/water\/materials\/([^/]+)\/adjust$/, 'gen'], [/^\/water\/material-purchases$/, 'gen'], [/^\/water\/material-purchases\/([^/]+)\/(receive|payments)$/, 'gen'], [/^\/water\/tanks\/([^/]+)\/adjust$/, 'tadj']];
  Api.post = async function (path, body, opts) {
    const m = EM.find((e) => e[0].test(path)); if (!m) return origPost(path, body, opts);
    await ready; const linked = /tmp_/.test(path + JSON.stringify(body || {}));
    if (!X.out.length && !isOff() && !linked) { try { return await origPost(path, body, opts); } catch (e) { if (!net(e)) throw e; } }
    const b = clone(body || {}), key = (opts && opts.idempotencyKey) || Api.newIdempotencyKey(), at = new Date().toISOString();
    const data = await apply(m[1], path, b, at); if (m[1] === 'sale') b.soldAt = at;
    X.out.push({ id: tmp('q'), path, body: b, key, kind: m[1], at, tmpId: m[1] === 'bnew' ? data.batch.id : (data.purchase && data.purchase.id) || undefined, refNo: data.sale ? data.sale.saleNo : data.batch ? data.batch.batchNo : undefined, tot: data.sale ? data.sale.total : undefined, label: describe(m[1], path, b, data) });
    await persist(); ui(); if (!isOff()) setTimeout(sync, 300);
    return { success: true, message: 'Saved on this device. It uploads when the internet is back.', data, offline: true };
  };

  async function product(id) { const c = await cachedData('/water/products'); const a = (c && c.data && (c.data.products || c.data.items)) || []; return a.find((p) => p.id === id) || {}; }
  async function apply(kind, path, b, at) {
    const L = X.L;
    if (kind === 'receipt') { const net = r3((+b.deliveredLitres || 0) - (+b.deliveryLossLitres || 0)); if (!(net > 0)) throw bad('Enter the litres received.'); tankDelta(b.tankId, net); return { receipt: { id: tmp('r'), status: 'POSTED' } }; }
    if (kind === 'transfer' || kind === 'purify') {
      const from = b.fromTankId, to = b.toTankId, out = kind === 'transfer' ? +b.litres : +b.inputLitres, inn = kind === 'transfer' ? +b.litres : +b.actualOutputLitres;
      const ts = await tanksNow(), f = ts.find((t) => t.id === from); if (f && out > (f.availableLitres != null ? f.availableLitres : f.currentLitres) + 0.001) throw bad(f.name + ' holds only ' + r3(f.currentLitres) + ' L (including work not yet uploaded).');
      tankDelta(from, -out); tankDelta(to, inn); return kind === 'transfer' ? { transfer: { id: tmp('t') } } : { purification: { id: tmp('p'), status: 'COMPLETED' } };
    }
    if (kind === 'bnew') { const p = await product(b.productId); const id = tmp('b'); L.batches[id] = { offline: true, pending: true, id, batchNo: 'OFFLINE-' + String(L.n).padStart(3, '0'), status: 'DRAFT', plannedUnits: +b.plannedUnits, tankId: b.tankId, product: { id: b.productId, name: p.name || 'Product', volumeLitres: p.volumeLitres || 0.5 }, awaitingTransferUnits: 0, qualityRequirements: p.qualityRequirements || [], createdAt: at, offline: true }; return { batch: clone(L.batches[id]) }; }
    if (kind === 'bstep') {
      const mm = EM[4][0].exec(path), id = mm[1], step = mm[2]; let bt = L.batches[id];
      if (!bt) { const c = await kvGet('p:/water/production/' + id); bt = Object.assign({ id }, (c && c.data && c.data.batch) || {}); }
      if (step === 'approve') bt.status = 'APPROVED'; else if (step === 'start') bt.status = 'IN_PROGRESS';
      else if (step === 'record') { const u = +b.startedUnits || bt.plannedUnits; bt.status = 'INSPECTION'; bt.consumption = { startedUnits: u }; if (bt.tankId) tankDelta(bt.tankId, -r3(u * ((bt.product && bt.product.volumeLitres) || 0))); }
      else { const a = +b.acceptedUnits || 0; bt.status = 'COMPLETED'; bt.awaitingTransferUnits = a; bt.inspection = { acceptedUnits: a, rejectedUnits: +b.rejectedUnits || 0 }; }
      L.batches[id] = bt; return { batch: clone(bt) };
    }
    if (kind === 'fg') {
      const what = EM[5][0].exec(path)[1];
      if (what === 'receipts') { const bt = L.batches[b.batchId]; let pid = bt && bt.product && bt.product.id; if (!pid) { const c = await kvGet('p:/water/production/' + b.batchId); pid = c && c.data && c.data.batch && c.data.batch.product && c.data.batch.product.id; } if (pid) stockDelta(pid, b.location || 'SHOP_FLOOR', +b.units); if (bt) bt.awaitingTransferUnits = 0; return { receipt: { id: tmp('f') } }; }
      if (what === 'transfers') { const u = (+b.units || 0) + (+b.cartons || 0) * (await cartonSize(b.productId)); stockDelta(b.productId, b.fromLocation, -u); stockDelta(b.productId, b.toLocation, u); return { transfer: { id: tmp('f') } }; }
      const inn = ['FOUND', 'CUSTOMER_RETURN'].includes(b.category); stockDelta(b.productId, b.location, inn ? +b.units : -b.units); return { adjustment: { id: tmp('f') } };
    }
    if (kind === 'gen') return { saved: true, purchase: /material-purchases$/.test(path) ? { id: tmp('m'), status: 'DRAFT' } : undefined };
    if (kind === 'tadj') { tankDelta(path.split('/')[3], +b.deltaLitres || 0); return { saved: true }; }
    if (kind === 'sale') return { sale: await offlineSale(b, at) };
    return { expense: { id: tmp('e'), status: 'POSTED' } };
  }
  async function cartonSize(pid) { const cat = await catalogNow(), p = (cat.products || []).find((x) => x.id === pid) || {}; const c = (p.cartons || p.cartonSizes || [])[0]; return (c && (c.size || c.quantity)) || 1; }
  async function offlineSale(b, at) {
    const cat = await catalogNow(), L = X.L; let wholesale = false;
    if (b.customerId) { const c = await cachedData('/water/customers'); const a = (c && c.data && (c.data.customers || c.data.items)) || []; const cu = a.find((x) => x.id === b.customerId); wholesale = !!(cu && cu.priceLevel === 'WHOLESALE'); }
    const lines = [], dl = []; let litres = 0, short = '';
    for (const l of b.lines) {
      if (l.kind === 'REFILL') { const s = (cat.refillSizes || []).find((x) => x.id === l.refillSizeId) || {}, u = wholesale && s.wholesalePrice > 0 ? s.wholesalePrice : s.price || 0, lt = (s.volumeLitres || 0) * l.quantity; litres += lt; lines.push({ id: tmp('l'), kind: 'REFILL', name: s.label || 'Refill', quantity: l.quantity, litres: lt, unitPrice: u, discount: 0, total: r2(u * l.quantity) }); }
      else { const p = (cat.products || []).find((x) => x.id === l.productId) || {}, cs = l.cartons ? ((p.cartons || p.cartonSizes || []).find((c) => c.id === l.cartonId || c.isDefault) || (p.cartons || p.cartonSizes || [])[0] || {}).size || 1 : 1; const units = (l.units || 0) + (l.cartons || 0) * cs; if (units > (p.shopFloorUnits || 0)) short = (p.name || 'Product') + ': only ' + (p.shopFloorUnits || 0) + ' in the shop (including work not yet uploaded).';
        const pack = l.cartons && !l.units && p.wholesalePrice > 0, u = (wholesale || pack) && p.wholesalePrice > 0 ? p.wholesalePrice : p.price || 0; dl.push([p.id || l.productId, units]); lines.push({ id: tmp('l'), kind: 'BOTTLED', name: p.name || 'Product', quantity: units, cartons: l.cartons || 0, looseUnits: l.units || 0, unitPrice: u, discount: 0, total: r2(u * units) }); }
    }
    if (short) throw bad(short);
    if (litres > (cat.purifiedAvailableLitres || 0) + 0.001) throw bad('Only ' + r3(cat.purifiedAvailableLitres || 0) + ' L of clean water is ready.');
    dl.forEach(([pid, u]) => stockDelta(pid, 'SHOP_FLOOR', -u));
    if (litres > 0) { const ts = (await tanksNow()).filter((t) => t.kind === 'PURIFIED' && t.currentLitres > 0); let need = litres; for (const t of ts) { const x = Math.min(need, t.currentLitres); tankDelta(t.id, -x); need -= x; if (need <= 0) break; } }
    const pays = (b.payments || []).filter((p) => p.amount > 0), total = r2(pays.reduce((s, p) => s + p.amount, 0)), credit = r2(pays.filter((p) => p.method === 'CREDIT').reduce((s, p) => s + p.amount, 0));
    const sale = { offline: true, pending: true, id: tmp('s'), saleNo: 'OFF-' + String(L.n).padStart(4, '0'), status: 'COMPLETED', branchId: b.branchId, customer: null, soldAt: at, note: '', lines, gross: total, discount: 0, total, returns: 0, netTotal: total, payments: pays.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference || '' })), paid: r2(total - credit), onCredit: credit, refillRevenue: 0, bottledRevenue: 0, refillLitres: litres, voided: null, offline: true };
    L.sales.unshift(sale); return clone(sale);
  }
  function describe(kind, path, b, d) {
    if (kind === 'gen' || kind === 'tadj') return 'Saved: ' + path.replace('/water/', '');
    if (kind === 'receipt') return 'Water received: ' + r3((+b.deliveredLitres || 0) - (+b.deliveryLossLitres || 0)) + ' L';
    if (kind === 'transfer') return 'Water moved: ' + b.litres + ' L';
    if (kind === 'purify') return 'Purified ' + b.inputLitres + ' L';
    if (kind === 'bnew') return 'Bottling batch: ' + b.plannedUnits + ' x ' + (d.batch.product.name);
    if (kind === 'bstep') return 'Batch step: ' + /([a-z]+)$/.exec(path)[1];
    if (kind === 'fg') return 'Stock: ' + /([a-z]+)$/.exec(path)[1];
    if (kind === 'sale') return 'Sale ' + d.sale.saleNo + ' · ' + d.sale.total;
    return 'Expense: ' + (b.description || '');
  }

  /* ---------------- sync ---------------- */
  let syncing = false, warned = false;
  const sub = (x) => { let s = typeof x === 'string' ? x : JSON.stringify(x); Object.keys(X.idmap).forEach((k) => { s = s.split(k).join(X.idmap[k]); }); return typeof x === 'string' ? s : JSON.parse(s); };
  async function sync() {
    await ready; if (syncing || isOff() || !X.out.length) { ui(); return; }
    if (!Storage.getAccessToken()) { if (!warned) { warned = true; toast('Sign in online to upload the work saved on this device.', 'warning'); } ui(); return; }
    syncing = true; ui(); let sent = 0; const done = [];
    try {
      for (let pass = 0; pass < 2; pass += 1) {
      if (pass === 1) { if (X.out.length) break; const again = X.bad.filter((i) => !i._auto && !/depends on an earlier/.test(i.error || '')); if (!again.length) break; again.forEach((i) => { i._auto = 1; delete i.error; X.out.push(i); }); X.bad = X.bad.filter((i) => !again.includes(i)); await persist(); } // one automatic second try for anything the server refused
      while (X.out.length) {
        const it = X.out[0], path = sub(it.path), body = sub(it.body);
        if (/tmp_/.test(path + JSON.stringify(body))) { X.out.shift(); X.bad.push({ ...it, error: 'It depends on an earlier step that was not accepted.' }); await persist(); continue; }
        try { const r = await origPost(path, body, { idempotencyKey: it.key }); const rd = (r && r.data) || {}, real = rd.batch || rd.purchase; if (it.tmpId && real) X.idmap[it.tmpId] = real.id; if (it.kind === 'sale' && rd.sale) { X.offIds[rd.sale.id] = { ref: it.refNo }; const li = X.L.sales.findIndex((x) => x.saleNo === it.refNo); if (li >= 0) { const snap = X.L.sales.splice(li, 1)[0]; X.arch = (X.arch || []).filter((h) => h.ref !== it.refNo); X.arch.unshift({ ref: it.refNo, serverId: rd.sale.id, serverNo: rd.sale.saleNo, syncedAt: new Date().toISOString(), sale: snap }); X.arch = X.arch.slice(0, 200); } done.push({ k: 'sale', ref: it.refNo, no: rd.sale.saleNo, total: rd.sale.total != null ? rd.sale.total : it.tot }); } else if (it.kind === 'bnew' && rd.batch) { X.offIds[rd.batch.id] = { ref: it.refNo }; done.push({ k: 'batch', ref: it.refNo, no: rd.batch.batchNo }); } else done.push({ k: 'other', label: it.label }); X.out.shift(); sent += 1; }
        catch (e) { if (net(e) || [401, 408, 425, 429].includes(e && e.status) || (e && e.status >= 500)) break; /* temporary problem: keep it queued, try again later */ X.out.shift(); X.bad.push({ ...it, error: (e && e.message) || 'Rejected by the server' }); }
        await persist(); ui();
      }
      }
    } finally { syncing = false; }
    if (!X.out.length) { X.L = Object.assign(fresh(), { n: X.L.n }); X.idmap = {}; await persist(); warm(); }
    if (sent) summary(done); if (X.bad.length) toast(X.bad.length + ' record(s) need attention. Tap the status at the top.', 'warning');
    ui(); window.dispatchEvent(new CustomEvent('wtoffline:synced', { detail: { sent } }));
  }
  async function warm() {
    if (isOff() || !Storage.getAccessToken()) return; const q = { branchId: branch() };
    for (const [p, x] of [['/business/profile'], ['/water/tanks', q], ['/water/products', { ...q, limit: 200 }], ['/water/materials', { ...q, limit: 200 }], ['/water/sales/catalog', q], ['/water/customers', { ...q, status: 'active', limit: 200 }], ['/water/sales/pay-context', q], ['/water/settings', q], ['/water/dashboard', q], ['/water/purification-lines', { ...q, status: 'active' }], ['/water/production', { ...q, limit: 60 }], ['/water/sales', { ...q, limit: 60 }], ['/water/finished-goods/stock', q]]) { try { await Api.get(p, x, { background: true }); } catch (e) { /* ignore */ } }
    X.warmAt = Date.now(); X.warmN = 13; await persist(); ui();
  }

    /* ---------------- clear alert once everything uploaded ---------------- */
  function summary(done) {
    const old = document.querySelector('.hwp-ov.wt-sum'); if (old) old.remove();
    const sales = done.filter((d) => d.k === 'sale'), bat = done.filter((d) => d.k === 'batch'), oth = done.filter((d) => d.k !== 'sale' && d.k !== 'batch');
    const tot = r2(sales.reduce((a, d) => a + (+d.total || 0), 0)), bad = X.bad.length;
    const ln = (d) => `<div class="wt-ofl-row" style="padding:6px 0"><span style="flex:1">${esc(d.ref || d.label)}</span><b style="flex:none">${d.no ? '&rarr; ' + esc(d.no) : ''}</b></div>`;
    const ov = document.createElement('div'); ov.className = 'hwp-ov wt-sum';
    ov.innerHTML = `<div class="hwp-card" role="dialog" aria-modal="true"><div class="hwp-head"><div class="hwp-ico">&#10003;</div><div style="flex:1;min-width:0"><h3>${bad ? 'Uploaded, with ' + bad + ' to check' : 'All offline work is uploaded'}</h3><p>The internet is back and your saved work reached the server.</p></div></div>
      <div class="hwp-body">${sales.length ? `<b>${sales.length} sale${sales.length > 1 ? 's' : ''} made offline &middot; KES ${tot.toLocaleString()}</b><div style="margin:4px 0 12px">${sales.map(ln).join('')}<div class="mut" style="font-size:12px;margin-top:4px">Provisional receipts are now official sales in Sales history (filter: Offline).</div></div>` : ''}
      ${bat.length ? `<b>${bat.length} bottling batch${bat.length > 1 ? 'es' : ''} made offline</b><div style="margin:4px 0 12px">${bat.map(ln).join('')}</div>` : ''}
      ${oth.length ? `<b>${oth.length} other record${oth.length > 1 ? 's' : ''} (receiving, purification, stock, expenses)</b><div style="margin:4px 0 12px">${oth.map(ln).join('')}</div>` : ''}
      ${bad ? `<div class="hwp-busy on" style="margin-top:6px">${bad} record${bad > 1 ? 's were' : ' was'} refused by the server. Open the Offline centre, then Needs attention.</div>` : ''}</div>
      <div class="hwp-foot"><button type="button" class="hwp-btn p" data-ok>OK</button></div></div>`;
    document.body.appendChild(ov);
    ov.querySelector('[data-ok]').onclick = () => { ov.remove(); window.dispatchEvent(new Event('hashchange')); };
  }

  /* ---------------- status pill + OFFLINE CENTRE (same idea as the hardware "Till offline centre") ---------------- */
  const loginOk = () => { try { return !!(window.Offline && window.Offline.isReady && window.Offline.isReady() && window.Offline.auth.hasPin()) || !!(window.WTOfflineLogin && window.WTOfflineLogin.isRemembered(Storage.getUser())); } catch (e) { return false; } };
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const isReady = () => !!X.warmAt && loginOk();
  function ui() {
    const top = $('.wt-top'); if (!top) return; let p = $('#wt-ofl-pill');
    if (!p) { p = document.createElement('button'); p.id = 'wt-ofl-pill'; p.type = 'button'; p.onclick = panel; const u = $('#upd'); if (u) top.insertBefore(p, u); else top.appendChild(p); }
    const off = isOff(), n = X.out.length, b = X.bad.length;
    p.className = 'wt-ofl-pill' + (b ? ' bad' : off || n || !isReady() ? ' off' : '');
    p.textContent = b ? b + ' need attention' : off ? 'OFFLINE' + (n ? ' · ' + n + ' saved' : '') : n ? (syncing ? 'Syncing ' : '') + n + ' waiting' : !isReady() ? 'Set up offline' : 'Offline-ready';
    p.title = 'Open the offline centre';
  }
  const row = (ok, t, sub, btn) => `<div class="wt-ofl-row"><span style="width:22px;height:22px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:800;background:${ok ? '#1f9d55' : '#f0a41c'}">${ok ? '&#10003;' : '!'}</span><div style="flex:1"><b style="display:block">${t}</b><span style="color:#757a88;font-size:12px">${sub}</span></div>${btn || ''}</div>`;
  /* The pill opens the SAME "Till offline centre" every other business uses (js/core/offline-ui.js); a water block is added under it. */
  function blockHtml() {
    const need = X.out.length && !Storage.getAccessToken() && !isOff(), ver = window.WTPWA && window.WTPWA.version ? window.WTPWA.version() : '';
    const r = (a, b) => `<div class="ofl-row"><span>${a}</span><span>${b}</span></div>`;
    return `<h4 style="margin:16px 0 4px">Water data on this device</h4>
      ${r('Saved water data', X.warmAt ? 'Saved ' + ago(X.warmAt) + ' · ' + (X.warmN || 0) + ' lists' : '<b>Not saved yet</b>')}
      ${r('App version', esc(ver || 'Latest installed'))}
      ${r('Saved work waiting', X.out.length)}
      ${need ? '<p class="ofl-help">Sign in online once to upload the saved work. <a href="../login.html?online=1"><b>Sign in</b></a></p>' : ''}
      ${X.out.map((i) => `<div class="ofl-issue">${esc(i.label)} <span class="text-xs text-muted">${new Date(i.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>`).join('')}
      ${X.bad.length ? `<h4 style="margin:14px 0 0;color:#b42318">Needs attention (${X.bad.length})</h4>${X.bad.map((i, k) => `<div class="ofl-issue"><b>${esc(i.label)}</b><br><span style="color:#b42318">${esc(i.error)}</span><br><button class="btn btn-ghost btn-sm" data-r="${k}">Retry</button><button class="btn btn-ghost btn-sm" data-x="${k}">Discard</button></div>`).join('')}` : ''}
      <div class="ofl-acts"><button class="btn btn-primary btn-sm" data-w="prep" ${isOff() ? 'disabled' : ''}>${X.warmAt ? 'Refresh water data' : 'Prepare this device'}</button><button class="btn btn-secondary btn-sm" data-w="up" ${isOff() || !X.out.length ? 'disabled' : ''}>Upload now</button><button class="btn btn-secondary btn-sm" data-w="upd">Check for update</button></div>`;
  }
  function panel() {
    if (!(window.OfflineUI && window.OfflineUI.openCenter && window.UI && window.UI.openModal)) return oldPanel();
    window.OfflineUI.openCenter();
    const box = $('#ofl-center'); if (!box) return oldPanel();
    const mo = new MutationObserver(inject);
    function inject() {
      const b = $('#ofl-center'); if (!b) { mo.disconnect(); return; } if (b.querySelector('#wt-block')) return;
      mo.disconnect(); const w = document.createElement('div'); w.id = 'wt-block'; w.innerHTML = blockHtml(); b.appendChild(w);
      const again = () => { w.remove(); inject(); };
      w.querySelectorAll('[data-w]').forEach((btn) => { btn.onclick = async () => {
        const a = btn.dataset.w; btn.disabled = true;
        if (a === 'prep') { await warm(); toast('This device is ready for offline work.'); }
        if (a === 'up') await sync();
        if (a === 'upd') { if (window.WTPWA && window.WTPWA.check) { window.WTPWA.check(); toast('Checking for updates...', 'info'); } }
        again();
      }; });
      w.querySelectorAll('[data-r]').forEach((btn) => { btn.onclick = async () => { const it = X.bad.splice(+btn.dataset.r, 1)[0]; delete it.error; X.out.push(it); await persist(); sync(); ui(); again(); }; });
      w.querySelectorAll('[data-x]').forEach((btn) => { btn.onclick = async () => { if (!confirm('Discard this record? It will not be uploaded.')) return; X.bad.splice(+btn.dataset.x, 1); await persist(); ui(); again(); }; });
      mo.observe(b, { childList: true });
    }
    inject();
  }

  function oldPanel() {
    const old = $('.wt-ofl-card'); if (old) old.remove(); const d = document.createElement('div'); d.className = 'wt-ofl-card';
    const ver = window.WTPWA && window.WTPWA.version ? window.WTPWA.version() : '', need = X.out.length && !Storage.getAccessToken() && !isOff();
    d.innerHTML = `<div style="padding:0;overflow:auto"><div class="hwp-head"><div class="hwp-ico">&#9889;</div><div style="flex:1"><h3>Offline centre</h3><p>${isOff() ? 'No internet. This device keeps working.' : isReady() ? 'This device can keep working if the internet drops.' : 'Set up this device to work without internet.'}</p></div><button class="hwp-x" id="wcl" aria-label="Close">&times;</button></div>
      <div style="padding:6px 20px 4px"><b style="font-size:12px;color:#757a88;letter-spacing:.06em">THIS DEVICE</b>
      ${row(!!X.warmAt, 'Water data saved', X.warmAt ? 'Saved ' + ago(X.warmAt) + ' · ' + (X.warmN || 0) + ' lists (tanks, products, materials, customers, prices)' : 'Not saved yet. Tap Prepare this device while online.', `<button class="hwp-btn p" id="wpr" ${isOff() ? 'disabled' : ''}>${X.warmAt ? 'Refresh' : 'Prepare this device'}</button>`)}
      ${row(loginOk(), 'Offline PIN', loginOk() ? 'Your PIN unlocks the plant floor on this device with no internet.' : 'Set a 6 to 8 digit PIN (online) so you can sign in without internet.', '<button class="hwp-btn p" id="wen">' + (loginOk() ? 'Change' : 'Set PIN') + '</button>')}
      <div id="wpw" style="display:none;gap:8px;padding:0 0 10px 32px"><input id="wpi" type="password" placeholder="Your password" autocomplete="current-password" style="flex:1;min-height:40px;border:1px solid #dfe2e6;border-radius:10px;padding:0 12px"><button class="hwp-btn p" id="wpg">Save</button></div><div id="wpe" style="color:#b42318;font-size:12px;padding:0 0 6px 32px"></div>
      ${row(true, 'App version', ver ? 'Running ' + esc(ver) : 'Latest installed', '<button class="hwp-btn" id="wup">Check for update</button>')}
      <b style="font-size:12px;color:#757a88;letter-spacing:.06em;display:block;margin-top:10px">SAVED WORK (${X.out.length} waiting)</b>
      ${need ? '<p style="background:#fff4de;padding:10px;border-radius:10px;font-size:13px">Sign in online once to upload the saved work. <a href="../login.html?online=1"><b>Sign in</b></a></p>' : ''}
      ${X.out.map((i) => `<div class="wt-ofl-row"><b>${esc(i.label)}</b><span>${new Date(i.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>`).join('') || '<div class="wt-ofl-row" style="color:#757a88">Nothing waiting. Everything is uploaded.</div>'}
      ${X.bad.length ? `<b style="font-size:12px;color:#b42318;letter-spacing:.06em;display:block;margin-top:10px">NEEDS ATTENTION (${X.bad.length})</b>${X.bad.map((i, k) => `<div class="wt-ofl-row"><div style="flex:1"><b>${esc(i.label)}</b><div style="color:#b42318;font-size:12px">${esc(i.error)}</div></div><button class="hwp-btn" data-r="${k}">Retry</button><button class="hwp-btn" data-x="${k}">Discard</button></div>`).join('')}` : ''}</div>
      <div class="hwp-foot"><button class="hwp-btn p" id="wsy" ${isOff() || !X.out.length ? 'disabled' : ''}>Upload now</button><button class="hwp-btn" id="wcl2">Close</button></div></div>`;
    document.body.appendChild(d); d.onclick = (e) => { if (e.target === d) d.remove(); }; $('#wcl').onclick = $('#wcl2').onclick = () => d.remove(); $('#wsy').onclick = () => { d.remove(); sync(); };
    $('#wpr').onclick = async (e) => { e.currentTarget.disabled = true; e.currentTarget.innerHTML = '<span class="hwp-spin"></span> Saving...'; await warm(); panel(); toast('This device is ready for offline work.'); };
    $('#wup').onclick = () => { if (window.WTPWA && window.WTPWA.check) { window.WTPWA.check(); toast('Checking for updates...', 'info'); } };
    const en = $('#wen'); if (en) en.onclick = () => { if (isOff()) return toast('Connect to the internet to set your offline PIN.', 'warning'); d.remove(); window.WTOfflineLogin.pinSheet().then(() => ui()); };
    const sv = $('#wpg'); if (sv) sv.onclick = async () => { const u = Storage.getUser() || {}; sv.disabled = true; try { if (!window.WTOfflineLogin) throw new Error('Reload the page and try again.'); await window.WTOfflineLogin.enable(u.email || u.phone || '', $('#wpi').value); toast('Offline sign-in is on for this device.'); panel(); ui(); } catch (e) { $('#wpe').textContent = (e && e.message) || 'Wrong password'; sv.disabled = false; } };
    d.querySelectorAll('[data-r]').forEach((b) => b.onclick = async () => { const it = X.bad.splice(+b.dataset.r, 1)[0]; delete it.error; X.out.push(it); await persist(); d.remove(); sync(); ui(); });
    d.querySelectorAll('[data-x]').forEach((b) => b.onclick = async () => { if (!confirm('Discard this record? It will not be uploaded.')) return; X.bad.splice(+b.dataset.x, 1); await persist(); d.remove(); ui(); });
  }

  window.addEventListener('offline', () => { ui(); toast('No internet. You can keep working: everything is saved on this device.', 'warning'); }); window.addEventListener('online', () => { ui(); if (window.Connectivity) window.Connectivity.check(); setTimeout(sync, 800); }); try { if (window.Connectivity && window.Connectivity.onChange) window.Connectivity.onChange((on) => { if (on !== false) setTimeout(sync, 500); }); } catch (e) { /* ignore */ }
  window.WTOffline = { _summary: summary, status: () => ({ offline: isOff(), waiting: X.out.length, attention: X.bad.length, ready: isReady() }), panel, sync, warm, pending: () => X.out.slice() };
  ready.then(() => { setTimeout(() => { try { const k = 'wt.pinNag'; if (!isOff() && Storage.getAccessToken() && window.Offline && window.Offline.isReady() && !window.Offline.auth.hasPin() && !sessionStorage.getItem(k) && !document.querySelector('.hwp-ov')) { sessionStorage.setItem(k, '1'); window.WTOfflineLogin.pinSheet().then(ui); } } catch (e) { /* never block */ } }, 4000); ui(); setInterval(ui, 1500); setTimeout(() => { warm(); sync(); }, 2500); setInterval(() => { sync(); }, 30000); setInterval(warm, 10 * 60 * 1000); if (window.Connectivity) window.Connectivity.onChange((on) => { ui(); if (on) { if (X.out.length) toast('Internet is back. Uploading ' + X.out.length + ' saved record(s)...', 'info'); setTimeout(sync, 600); setTimeout(warm, 4000); } }); });
})(window, document);