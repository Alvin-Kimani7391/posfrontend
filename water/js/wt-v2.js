/* Six Star Water v2 (loaded last):
   1. Materials: tap a material card -> modal to edit it or buy stock; the supplier is remembered per material.
   2. Suppliers: ONE connected page. Supplier list -> supplier modal (materials supplied, every supply, payment status, record payment).
      Suppliers are saved automatically the first time you buy from them, and can be added / edited any time.
   3. Reports: ONE hybrid report (sales, refilled water, bottled water by size, profit and loss, expenses, water plant, balances)
      with dynamic period filters and bottle-size filters. Replaces the old Profit and loss / Insights / Reports pages. */
(function () {
  if (window.WT._v2) return; window.WT._v2 = true;
  const IC = window.WT.ic, C = window.WT.core, O = window.WT.ops, { S, V, A, Api, E, fmt, L, money, list, toast, sheet, bind, val } = C, { pill, empty, run, dt, KEY, qs, imgOf } = O, $ = (s, r = document) => r.querySelector(s);
  const ru = (n) => Math.round((+n || 0) * 100) / 100;
  const nice = (x) => String(x || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* quota */ } } };
  const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const dshort = (d) => (d ? new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
  const errMsg = (e) => (e && e.errors && e.errors.length ? e.errors.map((x) => x.message || x).join(', ') : e && e.message) || 'Something went wrong';
  const kpi = (l, v, sub, c) => `<div class="wt-card" style="--c:${c}"><span>${l}</span><b>${v}</b><small>${sub || ''}</small></div>`;

  /* ================================================================== SUPPLIER DIRECTORY ================================================================== */
  const SUP = {
    list: null,
    local() { return ls.get('wt.suppliers', []); },
    async all(force) {
      if (this.list && !force) return this.list; let remote = [];
      try { const r = await Api.get('/suppliers', { page: 1, limit: 200 }); remote = (r.data.items || []).map((x) => ({ id: x._id || x.id, name: x.name, phone: x.phone || '', email: x.email || '', contactPerson: x.contactPerson || '', paymentTerms: x.paymentTerms || '', address: x.address || '', remote: true })); } catch (e) { /* use the local list */ }
      const loc = this.local().filter((l) => !remote.some((r) => r.name.toLowerCase() === l.name.toLowerCase()));
      this.list = [...remote, ...loc]; window.WT._supNames = this.list.map((x) => x.name); fillDatalist(); return this.list;
    },
    async save(s) {
      const payload = {}; ['name', 'phone', 'email', 'contactPerson', 'paymentTerms', 'address'].forEach((k) => { if (s[k] != null && String(s[k]).trim() !== '') payload[k] = String(s[k]).trim(); });
      if (!payload.name) throw new Error('Enter the supplier name');
      if (s.remote) await Api.put('/suppliers/' + s.id, payload);
      else { let ok = false; try { await Api.post('/suppliers', payload, { idempotencyKey: 'sup-' + payload.name.toLowerCase() }); ok = true; } catch (e) { /* keep it on this device instead */ }
        const arr = this.local().filter((x) => x.id !== s.id && x.name.toLowerCase() !== payload.name.toLowerCase()); if (ok) ls.set('wt.suppliers', arr); else ls.set('wt.suppliers', [...arr, { ...payload, id: s.id || 'L' + Date.now() }]); }
      this.list = null; await this.all(true);
    },
    async ensure(name, extra) { name = String(name || '').trim(); if (!name) return; const all = await this.all(); if (all.some((x) => x.name.toLowerCase() === name.toLowerCase())) return; try { await this.save({ name, ...(extra || {}) }); } catch (e) { /* never block the purchase */ } },
  };
  window.WT.supEnsure = (n) => SUP.ensure(n);
  function fillDatalist() { let d = document.getElementById('wt-suplist'); if (!d) { d = document.createElement('datalist'); d.id = 'wt-suplist'; document.body.appendChild(d); } d.innerHTML = (window.WT._supNames || []).map((n) => `<option value="${E(n)}">`).join(''); }
  SUP.all().catch(() => {});

  /* ================================================================== PURCHASES / BILLS ================================================================== */
  const normPurchase = (p, matById) => {
    const lines = (p.lines || []).map((l) => { const mid = (l.materialId && (l.materialId._id || l.materialId.id)) || l.materialId; const m = matById[mid] || {}; return { materialId: mid, name: l.materialName || l.name || (l.material && l.material.name) || m.name || 'Material', unit: l.stockUnit || l.unit || m.stockUnit || '', qty: +l.quantity || 0, cost: +l.unitCost || 0, outstanding: l.outstandingQty }; });
    const sum = lines.reduce((a, l) => a + l.qty * l.cost, 0), payments = p.payments || [];
    const total = +(p.total ?? p.grandTotal ?? p.totalCost ?? p.totalAmount ?? (sum + (+p.transportCost || 0))), paid = +(p.paidAmount ?? p.amountPaid ?? p.paid ?? payments.reduce((a, x) => a + (+x.amount || 0), 0));
    const balance = +(p.balance ?? p.outstanding ?? p.amountDue ?? Math.max(0, total - paid));
    return { kind: 'MATERIAL', id: p.id || p._id, no: p.purchaseNo || p.number || '', invoice: p.invoiceNo || '', supplier: String(p.supplierName || (p.supplier && p.supplier.name) || '').trim(), date: p.purchasedAt || p.orderedAt || p.createdAt, status: p.status, lines, total, paid, balance: Math.max(0, balance), payments: payments.map((x) => ({ amount: +x.amount, method: x.method, date: x.paidAt || x.createdAt, no: x.paymentNo, reference: x.reference })) };
  };
  const normWater = (r) => ({ kind: 'WATER', id: r.id, no: r.receiptNo, invoice: r.invoiceNo || '', supplier: String(r.supplier || '').trim(), date: r.deliveredAt, status: 'RECEIVED', lines: [{ name: 'Water delivery', unit: 'L', qty: +r.litres || 0, cost: 0 }], total: +r.total || 0, paid: +r.paid || 0, balance: Math.max(0, +r.owing || 0), payments: (r.payments || []).map((x) => ({ amount: +x.amount, method: x.method, date: x.paidAt, no: x.paymentNo, reference: x.reference })) });
  async function loadBills() {
    const mats = list((await Api.get('/water/materials', { ...qs(), limit: 200 })).data.materials || []), matById = {}; mats.forEach((m) => { matById[m.id] = m; });
    let mp = null, wp = [];
    try { const r = await Api.get('/water/material-purchases', { ...qs(), limit: 200 }); mp = list(r.data.purchases || r.data.items || r.data).filter((p) => !['CANCELLED', 'REJECTED', 'VOIDED'].includes(String(p.status || '').toUpperCase())).map((p) => normPurchase(p, matById)); } catch (e) { mp = null; }
    try { const r = await Api.get('/water/water-payables', { ...qs(), limit: 200 }); wp = list(r.data.items || r.data.payables || r.data).map(normWater); } catch (e) { wp = []; }
    return { mats, matById, bills: [...(mp || []), ...wp], materialsOk: mp !== null };
  }
  const payState = (b) => (b.total > 0 && b.balance <= 0.005 ? ['Paid', 'ok'] : b.paid > 0 ? ['Part paid', 'warn'] : ['Unpaid', 'bad']);
  const key = (n) => String(n || '').trim().toLowerCase();
  function groupBySupplier(dir, bills) {
    const m = new Map();
    dir.forEach((s) => m.set(key(s.name), { ...s, saved: true, bills: [] }));
    bills.forEach((b) => { const k = key(b.supplier) || '(no name)'; if (!m.has(k)) m.set(k, { id: null, name: b.supplier || 'Unnamed supplier', saved: false, phone: '', bills: [] }); m.get(k).bills.push(b); });
    return [...m.values()].map((s) => { const t = s.bills.reduce((a, b) => a + b.total, 0), p = s.bills.reduce((a, b) => a + b.paid, 0), ow = s.bills.reduce((a, b) => a + b.balance, 0); const last = s.bills.map((b) => +new Date(b.date)).filter(Boolean).sort((a, b) => b - a)[0];
      return { ...s, total: t, paid: p, owing: ow, last, water: s.bills.some((b) => b.kind === 'WATER'), mats: s.bills.some((b) => b.kind === 'MATERIAL') }; }).sort((a, b) => b.owing - a.owing || a.name.localeCompare(b.name));
  }

  /* ---------- record a payment (one bill, or the whole supplier: oldest bill first) ---------- */
  function paySheet({ title, bills, done }) {
    const open = bills.filter((b) => b.balance > 0.005).sort((a, b) => new Date(a.date) - new Date(b.date)), owing = ru(open.reduce((a, b) => a + b.balance, 0));
    if (!open.length) { toast.ok('Nothing is owed here.'); return; }
    const f = { amount: owing, method: 'CASH', ref: '' };
    sheet(title, `<div class="wt-kpi" style="grid-template-columns:1fr 1fr;margin-bottom:10px">${kpi('Owing now', money(owing), open.length + ' unpaid bill' + (open.length === 1 ? '' : 's'), '#f55a5a')}${kpi('Still owing after', '<span id="aft">' + money(0) + '</span>', '', '#2fc255')}</div>
      <div class="wt-f"><div><label>Amount paying now</label><input class="wt-big" data-k="amount" inputmode="decimal" value="${owing}"></div><div><label>Paid by</label><select data-k="method"><option value="CASH">Cash</option><option value="MPESA">M-Pesa</option><option value="BANK">Bank</option></select></div><div style="grid-column:1/-1"><label>Reference (M-Pesa code, cheque no...)</label><input data-k="ref"></div></div>
      ${open.length > 1 ? '<div class="wt-sum" id="alc" style="margin-top:10px"></div>' : ''}<button class="wt-btn aq wt-run" id="go" style="margin-top:12px">${IC('checkc', 20)} Record payment</button>`, (d, close) => {
      const calc = () => { let rem = val(f.amount); const parts = open.map((b) => { const x = Math.min(rem, b.balance); rem -= x; return [b, x]; }).filter(([, x]) => x > 0); $('#aft', d).textContent = money(Math.max(0, ru(owing - val(f.amount)))); const a = $('#alc', d); if (a) a.innerHTML = '<h4>Goes to the oldest bills first</h4>' + parts.map(([b, x]) => `<div class="row"><span>${E(b.no || b.invoice || dshort(b.date))} · ${E(dshort(b.date))}</span><b>${money(ru(x))}</b></div>`).join(''); $('#go', d).disabled = !(val(f.amount) > 0 && val(f.amount) <= owing + 0.005); }; bind(d, f, calc); calc();
      $('#go', d).onclick = (e) => run(e.currentTarget, async () => { let rem = val(f.amount); if (!(rem > 0)) throw new Error('Enter the amount'); if (rem > owing + 0.005) throw new Error('You cannot pay more than ' + money(owing));
        for (const b of open) { if (rem <= 0.004) break; const x = ru(Math.min(rem, b.balance)); rem -= x; const body = { method: f.method, amount: x, ...(f.ref.trim() && { reference: f.ref.trim() }) };
          await Api.post(b.kind === 'WATER' ? `/water/receipts/${b.id}/payments` : `/water/material-purchases/${b.id}/payments`, body, { idempotencyKey: KEY() }); }
        close(); toast.ok('Payment recorded'); if (done) done(); });
    });
  }

  /* ---------- supplier form (add / edit) ---------- */
  function supplierForm(s, done) {
    const f = { name: (s && s.name) || '', phone: (s && s.phone) || '', email: (s && s.email) || '', contactPerson: (s && s.contactPerson) || '', paymentTerms: (s && s.paymentTerms) || '', address: (s && s.address) || '' };
    sheet(s && s.saved ? 'Edit supplier' : 'Save supplier', `<div class="wt-f"><div style="grid-column:1/-1"><label>Supplier name</label><input data-k="name" value="${E(f.name)}" placeholder="e.g. Kiambu Packaging Ltd"></div><div><label>Phone</label><input data-k="phone" inputmode="tel" value="${E(f.phone)}"></div><div><label>Email</label><input data-k="email" value="${E(f.email)}"></div><div><label>Contact person</label><input data-k="contactPerson" value="${E(f.contactPerson)}"></div><div><label>Payment terms</label><input data-k="paymentTerms" value="${E(f.paymentTerms)}" placeholder="e.g. 30 days"></div><div style="grid-column:1/-1"><label>Address</label><input data-k="address" value="${E(f.address)}"></div></div><button class="wt-btn aq wt-run" id="go" style="margin-top:12px">${IC('checkc', 20)} Save supplier</button>`, (d, close) => {
      bind(d, f, () => {}); $('#go', d).onclick = (e) => run(e.currentTarget, async () => { await SUP.save({ ...(s || {}), ...f, remote: !!(s && s.remote) }); close(); toast.ok('Supplier saved. It will be suggested the next time you buy.'); if (done) done(); });
    });
  }

  const supOpts = (dir, cur) => (dir.length ? '' : '<option value="">No suppliers yet - tap + New Supplier</option>') + dir.map((x) => `<option value="${E(x.name)}" ${x.name === cur ? 'selected' : ''}>${E(x.name)}${x.pending || x.offline ? ' (not synced)' : ''}</option>`).join('');
  /** Register a supplier without leaving the purchase screen. Works offline: it is queued and uploaded later (one record, never two). */
  function supplierModal(dir, onSaved) {
    const f = { name: '', phone: '', email: '', contactPerson: '', paymentTerms: '', address: '' };
    sheet('New supplier', `<div class="wt-f"><div style="grid-column:1/-1"><label>Supplier name *</label><input data-k="name" placeholder="e.g. Bottle World Ltd" autocomplete="off"></div><div><label>Phone</label><input data-k="phone" inputmode="tel" placeholder="07XX XXX XXX"></div><div><label>Email</label><input data-k="email" inputmode="email" placeholder="optional"></div><div><label>Contact person</label><input data-k="contactPerson"></div><div><label>Payment terms</label><input data-k="paymentTerms" placeholder="e.g. 30 days"></div><div style="grid-column:1/-1"><label>Address</label><input data-k="address"></div></div><div id="se" class="warn" hidden style="margin-top:8px"></div><button class="wt-btn aq wt-run" id="go">${IC('checkc', 20)} Save supplier</button>`, (d, close) => {
      bind(d, f, () => { $('#se', d).hidden = true; }); setTimeout(() => { const i = $('[data-k="name"]', d); if (i) i.focus(); }, 50);
      const fail = (m) => { const e = $('#se', d); e.textContent = m; e.hidden = false; throw new Error(m); };
      $('#go', d).onclick = (e) => run(e.currentTarget, async () => {
        const nm = f.name.trim().replace(/\s+/g, ' '); if (nm.length < 2) fail('Enter the supplier name (at least 2 letters).');
        if (f.phone.trim() && !/^\+?[0-9 ()-]{9,16}$/.test(f.phone.trim())) fail('That phone number does not look right.');
        if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) fail('That email address does not look right.');
        const ex = dir.find((x) => x.name.toLowerCase() === nm.toLowerCase()); if (ex) { close(); toast.ok(ex.name + ' already exists. It is selected.'); onSaved(ex); return; }
        await SUP.save({ ...f, name: nm }); const saved = (SUP.list || []).find((x) => x.name.toLowerCase() === nm.toLowerCase()) || { name: nm, phone: f.phone.trim() };
        close(); toast.ok('Supplier saved and selected' + (window.WTOffline && window.WTOffline.status().offline ? ' (uploads when the internet is back)' : '')); onSaved(saved); });
    });
  }
  /* ---------- buy stock (supplier remembered per material, new supplier saved automatically) ---------- */
  async function buyStock({ done, supplier, materialId } = {}) {
    const [mats, dir] = await Promise.all([list((await Api.get('/water/materials', { ...qs(), limit: 200 })).data.materials || []), SUP.all()]);
    if (!mats.length) { toast.err('Add a material first'); return; }
    const first = mats.find((m) => m.id === materialId) || mats[0], usual = supplier || ls.get('wt.matsup.' + first.id, '');
    const cost0 = (m) => ru((m.averageCost != null ? m.averageCost : m.currentQty > 0 ? m.stockValue / m.currentQty : 0) * (m.conversionFactor || 1)) || ''; /* price per PURCHASE unit */
    const f = { supplier: (dir.some((s) => s.name === usual) ? usual : '') || (dir[0] && dir[0].name) || '', newName: '', newPhone: '', invoice: '', transport: '', method: 'CASH', paid: '', receive: true }; const rows = [{ m: first.id, q: '', c: cost0(first) }];
    sheet('Buy stock', `<div class="wt-f"><div><label>Supplier</label><div style="display:flex;gap:6px"><select data-k="supplier" id="supsel" style="flex:1;min-width:0">${supOpts(dir, f.supplier)}</select><button type="button" class="wt-btn sec" id="nsup" style="white-space:nowrap">${IC('plus', 16)} New Supplier</button></div></div><div><label>Invoice no (optional)</label><input data-k="invoice"></div></div>
      <h4 class="rp-h">Items bought</h4><div id="rw"></div><button class="wt-btn sec" id="ad" style="margin:6px 0">${IC('plus', 16)} Add another item</button>
      <div class="wt-f"><div><label>Transport cost</label><input data-k="transport" inputmode="decimal"></div><div><label>Paid now</label><input data-k="paid" inputmode="decimal" placeholder="0 = on credit"></div><div><label>Paid by</label><select data-k="method"><option value="CASH">Cash</option><option value="MPESA">M-Pesa</option><option value="BANK">Bank</option></select></div></div>
      <label class="wt-row" style="cursor:pointer"><input type="checkbox" data-k="receive" checked style="width:20px;height:20px"><span style="flex:1">Goods arrived. Add to stock now.</span></label>
      <div class="wt-sum" style="margin:8px 0"><div class="row"><span>Items total</span><b id="tt">0</b></div><div class="row"><span>Still to pay</span><b id="due">0</b></div></div><button class="wt-btn aq wt-run" id="go">${IC('checkc', 20)} Save purchase</button>`, (d, close) => {
      const tot = () => rows.reduce((a, r) => a + val(r.q) * val(r.c), 0) + val(f.transport), upd = () => { $('#tt', d).textContent = money(ru(tot())); $('#due', d).textContent = money(Math.max(0, ru(tot() - val(f.paid)))); };
      bind(d, f, upd);
      $('#nsup', d).onclick = () => supplierModal(dir, (sp) => { if (!dir.some((x) => x.name.toLowerCase() === sp.name.toLowerCase())) dir.push(sp); const real = dir.find((x) => x.name.toLowerCase() === sp.name.toLowerCase()); f.supplier = real.name; $('#supsel', d).innerHTML = supOpts(dir, f.supplier); $('#supsel', d).value = f.supplier; upd(); });
      const draw = () => { $('#rw', d).innerHTML = rows.map((r, i) => `<div class="wt-f" style="grid-template-columns:2fr 1fr 1fr auto;margin-bottom:6px"><select data-r="${i}" data-f="m">${mats.map((m) => `<option value="${m.id}" ${m.id === r.m ? 'selected' : ''}>${E(m.name)} (${E(m.purchaseUnit || m.stockUnit)})</option>`).join('')}</select><input data-r="${i}" data-f="q" inputmode="decimal" placeholder="Qty" value="${r.q}"><input data-r="${i}" data-f="c" inputmode="decimal" placeholder="Unit cost" value="${r.c}">${rows.length > 1 ? `<button class="wt-btn sec" data-x="${i}" style="min-height:44px">${IC('x', 16)}</button>` : '<span></span>'}</div>`).join('');
        d.querySelectorAll('[data-r]').forEach((x) => { x.oninput = x.onchange = () => { const r = rows[+x.dataset.r]; r[x.dataset.f] = x.value; if (x.dataset.f === 'm') { const m = mats.find((q) => q.id === x.value); r.c = cost0(m); const u = ls.get('wt.matsup.' + x.value, ''); if (u && f.supplier !== u && dir.some((s) => s.name === u) && rows.length === 1) { f.supplier = u; $('[data-k="supplier"]', d).value = u; } draw(); } upd(); }; });
        d.querySelectorAll('[data-x]').forEach((x) => x.onclick = () => { rows.splice(+x.dataset.x, 1); draw(); upd(); }); upd(); };
      draw(); $('#ad', d).onclick = () => { rows.push({ m: mats[0].id, q: '', c: cost0(mats[0]) }); draw(); };
      $('#go', d).onclick = (e) => run(e.currentTarget, async () => {
        const name = String(f.supplier || '').trim(); if (!name) throw new Error('Choose a supplier, or tap + New Supplier to add one');
        const lines = rows.filter((r) => val(r.q) > 0).map((r) => ({ materialId: r.m, quantity: val(r.q), unitCost: val(r.c) })); if (!lines.length) throw new Error('Enter a quantity');
        const paid = val(f.paid); let p = (await Api.post('/water/material-purchases', { branchId: S.branch, supplierName: name, ...(f.invoice && { invoiceNo: f.invoice.trim() }), lines, transportCost: val(f.transport), ...(paid > 0 && { payment: { amount: paid, method: f.method } }) }, { idempotencyKey: KEY() })).data.purchase;
        await SUP.ensure(name, { phone: f.newPhone }); lines.forEach((l) => ls.set('wt.matsup.' + l.materialId, name));
        if (f.receive) { if (p.status === 'PENDING_APPROVAL') { try { p = (await Api.post(`/water/material-purchases/${p.id}/approve`, { approve: true })).data.purchase; } catch (x) { toast.err('Saved. Waiting for approval before stock is added.'); close(); if (done) done(); return; } }
          await Api.post(`/water/material-purchases/${p.id}/receive`, { lines: p.lines.map((l) => ({ lineId: l.id, quantity: l.outstandingQty })).filter((l) => l.quantity > 0) }, { idempotencyKey: KEY() }); }
        close(); toast.ok(f.receive ? 'Stock added. ' + name + ' is saved in your suppliers.' : 'Purchase saved'); if (done) done(); });
    });
  }
  window.WT.buyStock = buyStock;

  /* ================================================================== MATERIALS: clickable grid + modal ================================================================== */
  async function addMaterial(done) {
    const cats = list((await Api.get('/water/material-categories', { status: 'active' })).data.categories || []);
    const f = { name: '', categoryId: cats[0] ? cats[0].id : '__new', newCat: 'Packaging', stockUnit: 'piece', openingQty: '', openingCost: '', minQty: '', reorderQty: '' };
    sheet('Add material', `<div class="wt-f"><div style="grid-column:1/-1"><label>Name</label><input data-k="name" placeholder="e.g. 500 ml empty bottle"></div><div><label>Group</label><select data-k="categoryId">${cats.map((c) => `<option value="${c.id}">${E(c.name)}</option>`).join('')}<option value="__new">+ New group...</option></select></div><div id="nc" ${f.categoryId === '__new' ? '' : 'hidden'}><label>New group name</label><input data-k="newCat" value="Packaging"></div><div><label>Counted in</label><select data-k="stockUnit">${['piece', 'litre', 'kg', 'g', 'ml', 'set'].map((u) => `<option>${u}</option>`).join('')}</select></div><div><label>Stock you have now</label><input data-k="openingQty" inputmode="decimal"></div><div><label>Total value of that stock</label><input data-k="openingCost" inputmode="decimal"></div><div><label>Warn me below</label><input data-k="minQty" inputmode="decimal"></div><div><label>Usual reorder amount</label><input data-k="reorderQty" inputmode="decimal"></div></div><button class="wt-btn aq wt-run" id="go">${IC('checkc', 20)} Save material</button>`, (d, close) => {
      bind(d, f, () => { $('#nc', d).hidden = f.categoryId !== '__new'; });
      $('#go', d).onclick = (e) => run(e.currentTarget, async () => { if (!f.name.trim()) throw new Error('Enter a name'); let cid = f.categoryId; if (cid === '__new') { if (!f.newCat.trim()) throw new Error('Enter the group name'); cid = (await Api.post('/water/material-categories', { name: f.newCat.trim() })).data.category.id; }
        await Api.post('/water/materials', { branchId: S.branch, name: f.name.trim(), categoryId: cid, stockUnit: f.stockUnit, openingQty: val(f.openingQty), openingCost: val(f.openingCost), ...(f.minQty !== '' && { minQty: val(f.minQty) }), ...(f.reorderQty !== '' && { reorderQty: val(f.reorderQty) }) }, { idempotencyKey: KEY() }); close(); toast.ok('Material added'); done(); });
    });
  }
  async function materialSheet(m, done) {
    const dir = await SUP.all(), f = { name: m.name, minQty: m.minQty ?? '', reorderQty: m.reorderQty ?? '', usual: ls.get('wt.matsup.' + m.id, '') };
    const avg = m.currentQty > 0 ? m.stockValue / m.currentQty : 0, st = m.stockState || 'OK';
    sheet(m.name, `<div class="wt-kpi" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin-bottom:12px">${kpi('In stock', fmt(m.currentQty, 2) + ' ' + E(m.stockUnit), `<span class="chip ${st === 'OK' ? 'ok' : st === 'LOW' ? 'warn' : 'bad'}">${nice(st)}</span>`, '#2f86ff')}${kpi('Stock value', money(m.stockValue), E(m.categoryName || ''), '#2fc255')}${kpi('Average cost', money(ru(avg)), 'per ' + E(m.stockUnit), '#ffb21f')}</div>
      <div class="rp-actions"><button class="wt-btn aq" id="by">${IC('truck', 18)} Buy stock</button></div>
      <h4 class="rp-h">Edit material</h4><div class="wt-f"><div style="grid-column:1/-1"><label>Name</label><input data-k="name" value="${E(f.name)}"></div><div><label>Warn me below</label><input data-k="minQty" inputmode="decimal" value="${E(f.minQty)}"></div><div><label>Usual reorder amount</label><input data-k="reorderQty" inputmode="decimal" value="${E(f.reorderQty)}"></div>
      <div style="grid-column:1/-1"><label>Usual supplier (filled in automatically when you buy)</label><select data-k="usual"><option value="">Not set</option>${dir.map((s) => `<option value="${E(s.name)}" ${s.name === f.usual ? 'selected' : ''}>${E(s.name)}</option>`).join('')}</select></div></div>
      <button class="wt-btn wt-run" id="sv" style="margin-top:10px">${IC('checkc', 20)} Save changes</button><div id="hist"></div>`, (d, close) => {
      bind(d, f, () => {});
      $('#by', d).onclick = () => { close(); buyStock({ materialId: m.id, supplier: f.usual, done }); };
      $('#sv', d).onclick = (e) => run(e.currentTarget, async () => { if (!f.name.trim()) throw new Error('Enter a name'); ls.set('wt.matsup.' + m.id, f.usual);
        await Api.put('/water/materials/' + m.id, { name: f.name.trim(), ...(f.minQty !== '' && { minQty: val(f.minQty) }), ...(f.reorderQty !== '' && { reorderQty: val(f.reorderQty) }) }); close(); toast.ok('Material saved'); done(); });
      if (window.WT.matExtra) window.WT.matExtra(d, m, close, done);
      loadBills().then(({ bills }) => { const rows = bills.filter((b) => b.kind === 'MATERIAL').flatMap((b) => b.lines.filter((l) => String(l.materialId) === String(m.id)).map((l) => ({ b, l }))).sort((a, b) => new Date(b.b.date) - new Date(a.b.date)).slice(0, 6); const h = $('#hist', d); if (h && rows.length) h.innerHTML = `<h4 class="rp-h">Recent supplies</h4>${rows.map(({ b, l }) => `<div class="wt-row"><div style="flex:1"><b>${E(b.supplier)}</b><div class="mut sm">${dshort(b.date)} · ${fmt(l.qty, 2)} ${E(l.unit)} @ ${money(l.cost)}</div></div><b>${money(ru(l.qty * l.cost))}</b></div>`).join('')}`; }).catch(() => {});
    });
  }
  window.WT.materialsView = async function (el, again) {
    const refresh = () => (again ? again() : window.WT.materialsView(el));
    const items = list((await Api.get('/water/materials', { ...qs(), limit: 200 })).data.materials || []); const low = items.filter((x) => x.stockState && x.stockState !== 'OK');
    el.innerHTML = `<div class="wt-bar2"><p class="mut" style="margin:0;flex:1">Tap any material to edit it or buy more stock.</p><button class="wt-btn sec" id="bs">${IC('truck', 18)} Buy stock</button><button class="wt-btn" id="am">${IC('plus', 18, 2.4)} Add material</button></div>
      ${low.length ? `<div class="wt-card rp-alert">${IC('warn', 18)} <div><b>${low.length} material${low.length === 1 ? '' : 's'} need reordering</b><div class="mut sm">${low.map((x) => E(x.name)).join(', ')}</div></div></div>` : ''}
      <div class="wt-grid mt-grid">${items.map((x) => { const max = Math.max((x.minQty || 0) * 3, x.currentQty, 1), p = Math.min(100, x.currentQty / max * 100), st = x.stockState || 'OK', u = ls.get('wt.matsup.' + x.id, '');
        return `<button class="wt-card mt" data-id="${x.id}"><div class="mt-top"><b>${E(x.name)}</b><span class="chip ${st === 'OK' ? 'ok' : st === 'LOW' ? 'warn' : 'bad'}">${nice(st)}</span></div><div class="mut sm">${E(x.categoryName || '')}</div><div class="mt-qty">${fmt(x.currentQty, 2)} <small>${E(x.stockUnit)}</small></div><div class="bar ${st === 'LOW' ? 'low' : st === 'OUT_OF_STOCK' ? 'out' : ''}"><i style="width:${p}%"></i></div><div class="mt-foot"><span>Reorder at ${fmt(x.minQty || 0, 2)}</span><span>${money(x.stockValue)}</span></div>${u ? `<div class="mt-sup">${IC('truck', 13)} ${E(u)}</div>` : ''}<div class="mt-go">Tap to edit or buy stock</div></button>`; }).join('') || ''}</div>`;
    if (!items.length) el.insertAdjacentHTML('beforeend', empty('box', 'No materials yet', 'Tap Add material to add bottles, caps, labels and so on.'));
    $('#am', el).onclick = () => addMaterial(refresh); $('#bs', el).onclick = () => buyStock({ done: refresh });
    el.querySelectorAll('.mt').forEach((c) => c.onclick = () => materialSheet(items.find((x) => x.id === c.dataset.id), refresh));
  };
  V.materials = async (pg) => { await window.WT.materialsView(pg); };

  /* ================================================================== SUPPLIERS HUB ================================================================== */
  V.payables = async (pg) => {
    const st = { q: '', f: 'all' }; let data, groups;
    const load = async () => { const [dir, d] = await Promise.all([SUP.all(true), loadBills()]); data = d; groups = groupBySupplier(dir, d.bills); };
    const redraw = async () => { await load(); head(); body(); };
    function head() {
      const owing = groups.reduce((a, g) => a + g.owing, 0), unpaid = groups.reduce((a, g) => a + g.bills.filter((b) => b.balance > 0.005).length, 0), month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
      const paidM = groups.reduce((a, g) => a + g.bills.reduce((x, b) => x + b.payments.filter((p) => new Date(p.date) >= month).reduce((y, p) => y + p.amount, 0), 0), 0);
      $('#sh', pg).innerHTML = `<div class="wt-kpi">${kpi('You owe suppliers', money(owing), unpaid + ' unpaid bill' + (unpaid === 1 ? '' : 's'), '#f55a5a')}${kpi('Suppliers', fmt(groups.length), groups.filter((g) => g.owing > 0.005).length + ' with a balance', '#2f86ff')}${kpi('Paid this month', money(paidM), 'to all suppliers', '#2fc255')}${kpi('Supplies recorded', fmt(groups.reduce((a, g) => a + g.bills.length, 0)), 'materials and water', '#b04cf0')}</div>`;
    }
    function body() {
      const q = st.q.toLowerCase(), shown = groups.filter((g) => (!q || (g.name + ' ' + (g.phone || '')).toLowerCase().includes(q)) && (st.f === 'all' || (st.f === 'owing' ? g.owing > 0.005 : g.owing <= 0.005)));
      $('#sg', pg).innerHTML = shown.length ? shown.map((g) => { const pct = g.total > 0 ? Math.min(100, g.paid / g.total * 100) : 100; return `<button class="wt-card sp" data-n="${E(g.name)}"><div class="sp-top"><span class="sp-av">${E(initials(g.name))}</span><div style="flex:1;min-width:0"><b>${E(g.name)}</b><div class="mut sm">${E(g.phone || (g.saved ? 'No phone saved' : 'Not saved yet'))}</div></div>${g.owing > 0.005 ? `<span class="sp-owe">${money(g.owing)}<small>owing</small></span>` : '<span class="chip ok">Settled</span>'}</div>
        <div class="sp-tags">${g.mats ? '<span class="chip aq">Materials</span>' : ''}${g.water ? '<span class="chip aq">Water</span>' : ''}${!g.saved ? '<span class="chip warn">Not saved</span>' : ''}</div><div class="bar ${g.owing > 0.005 ? 'low' : ''}"><i style="width:${pct}%"></i></div><div class="mt-foot"><span>${g.bills.length} supplies · ${money(g.total)}</span><span>${g.last ? 'Last ' + dshort(g.last) : ''}</span></div></button>`; }).join('') : empty('truck', st.q || st.f !== 'all' ? 'No supplier matches' : 'No suppliers yet', 'Add a supplier or buy stock. Suppliers you buy from are saved automatically.');
      pg.querySelectorAll('.sp').forEach((c) => c.onclick = () => supplierModal(groups.find((g) => g.name === c.dataset.n)));
    }
    pg.innerHTML = `<div class="wt-bar2"><p class="mut" style="margin:0;flex:1">Every supplier, what they supplied, what you paid and what you still owe, in one place.</p><button class="wt-btn sec" id="bs">${IC('truck', 18)} Buy stock</button><button class="wt-btn" id="ns">${IC('plus', 18, 2.4)} Add supplier</button></div><div id="sh"></div>
      <div class="wt-hbar"><input id="sq" placeholder="Search supplier or phone..."><div class="wt-seg2 sp-f" id="sf">${[['all', 'All'], ['owing', 'Owing'], ['settled', 'Settled']].map(([k, l]) => `<button data-f="${k}" class="${k === 'all' ? 'on' : ''}">${l}</button>`).join('')}</div></div><div class="wt-grid sp-grid" id="sg"><div class="skel"></div><div class="skel"></div></div><div id="nb"></div>`;
    $('#ns', pg).onclick = () => supplierForm(null, redraw); $('#bs', pg).onclick = () => buyStock({ done: redraw });
    $('#sq', pg).oninput = (e) => { st.q = e.target.value; body(); }; pg.querySelectorAll('#sf button').forEach((b) => b.onclick = () => { st.f = b.dataset.f; pg.querySelectorAll('#sf button').forEach((x) => x.classList.toggle('on', x === b)); body(); });
    await load(); head(); body();
    if (!data.materialsOk) $('#nb', pg).innerHTML = '<p class="mut sm" style="margin-top:12px">Material supplies could not be loaded from the server, so only water deliveries and saved suppliers are shown.</p>';

    /* ----- one supplier: materials supplied, each supply, payment status, record payment ----- */
    function supplierModal(g0) {
      let g = g0, tab = 'supplies';
      const sh = sheet(g.name, '<div id="sm"></div>', (d, close) => {
        const refresh = async () => { await load(); head(); body(); g = groups.find((x) => key(x.name) === key(g0.name)) || g; paint(); };
        const paint = () => {
          const open = g.bills.filter((b) => b.balance > 0.005), pct = g.total > 0 ? g.paid / g.total * 100 : 100;
          $('#sm', d).innerHTML = `<div class="sm-head"><span class="sp-av lg">${E(initials(g.name))}</span><div style="flex:1;min-width:0"><div class="mut sm">${E([g.phone, g.email, g.contactPerson].filter(Boolean).join(' · ') || (g.saved ? 'No contact details yet' : 'This supplier is not saved yet'))}</div><div class="sp-tags">${g.mats ? '<span class="chip aq">Materials</span>' : ''}${g.water ? '<span class="chip aq">Water</span>' : ''}${g.paymentTerms ? `<span class="chip">${E(g.paymentTerms)}</span>` : ''}</div></div></div>
            <div class="wt-kpi" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr));margin:10px 0">${kpi('Total supplied', money(g.total), g.bills.length + ' supplies', '#2f86ff')}${kpi('Paid', money(g.paid), fmt(pct, 0) + '% of total', '#2fc255')}${kpi('Still owing', money(g.owing), open.length + ' unpaid', g.owing > 0.005 ? '#f55a5a' : '#2fc255')}</div>
            <div class="rp-actions">${g.owing > 0.005 ? `<button class="wt-btn aq" id="pay">${IC('pos', 18)} Record payment</button>` : ''}<button class="wt-btn sec" id="buy">${IC('truck', 18)} Buy stock from ${E(g.name.split(' ')[0])}</button><button class="wt-btn sec" id="edt">${IC('sliders', 18)} ${g.saved ? 'Edit supplier' : 'Save supplier'}</button></div>
            <div class="wt-tabs" id="tb" style="margin-top:12px">${[['supplies', 'Supplies'], ['materials', 'Materials supplied'], ['payments', 'Payments']].map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div id="tc"></div>`;
          $('#tc', d).innerHTML = tabBody();
          d.querySelectorAll('#tb button').forEach((b) => b.onclick = () => { tab = b.dataset.t; paint(); });
          const p = $('#pay', d); if (p) p.onclick = () => paySheet({ title: 'Pay ' + g.name, bills: g.bills, done: refresh });
          $('#buy', d).onclick = () => { close(); buyStock({ supplier: g.name, done: redraw }); };
          $('#edt', d).onclick = () => supplierForm(g, async () => { await refresh(); });
          d.querySelectorAll('[data-pb]').forEach((b) => b.onclick = () => { const bill = g.bills.find((x) => String(x.id) === b.dataset.pb); paySheet({ title: 'Pay ' + (bill.no || bill.invoice || 'bill'), bills: [bill], done: refresh }); });
        };
        const tabBody = () => {
          if (tab === 'supplies') return g.bills.length ? [...g.bills].sort((a, b) => new Date(b.date) - new Date(a.date)).map((b) => { const [pl, pc] = payState(b); const items = b.lines.slice(0, 3).map((l) => `${E(l.name)}${l.qty > 0 ? ' ' + fmt(l.qty, 2) + (l.unit ? ' ' + E(l.unit) : '') : ''}`).join(', ') + (b.lines.length > 3 ? ` +${b.lines.length - 3} more` : '');
            return `<div class="sp-bill"><div class="sb-main"><div class="sb-t"><b>${b.kind === 'WATER' ? 'Water delivery' : 'Stock purchase'}</b> <span class="chip ${pc}">${pl}</span></div><div class="mut sm">${dshort(b.date)}${b.no ? ' · ' + E(b.no) : ''}${b.invoice ? ' · inv ' + E(b.invoice) : ''}</div><div class="sm">${items}</div></div><div class="sb-n"><b>${money(b.total)}</b><div class="mut sm">paid ${money(b.paid)}</div>${b.balance > 0.005 ? `<div class="sb-owe">owes ${money(b.balance)}</div><button class="wt-btn" data-pb="${b.id}" style="min-height:36px;padding:6px 12px;margin-top:6px">Pay</button>` : ''}</div></div>`; }).join('') : '<p class="mut" style="padding:14px 0">No supplies recorded for this supplier yet.</p>';
          if (tab === 'materials') { const mm = new Map(); g.bills.forEach((b) => b.lines.forEach((l) => { const k = (b.kind === 'WATER' ? 'Water' : l.name); const x = mm.get(k) || { name: k, unit: l.unit, qty: 0, spent: 0, n: 0, last: 0, lastCost: 0 }; x.qty += l.qty; x.spent += b.kind === 'WATER' ? b.total : l.qty * l.cost; x.n++; const t = +new Date(b.date); if (t >= x.last) { x.last = t; x.lastCost = l.cost; } mm.set(k, x); }));
            const rows = [...mm.values()].sort((a, b) => b.spent - a.spent); return rows.length ? `<div class="table-wrap"><table class="rp-tbl"><thead><tr><th>Material</th><th class="num">Quantity</th><th class="num">Spent</th><th class="num">Last price</th><th>Last supply</th></tr></thead><tbody>${rows.map((x) => `<tr><td><b>${E(x.name)}</b></td><td class="num">${fmt(x.qty, 2)} ${E(x.unit || '')}</td><td class="num">${money(ru(x.spent))}</td><td class="num">${x.lastCost ? money(x.lastCost) : '-'}</td><td>${dshort(x.last)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut" style="padding:14px 0">Nothing supplied yet.</p>'; }
          const pays = g.bills.flatMap((b) => b.payments.map((p) => ({ ...p, bill: b }))).sort((a, b) => new Date(b.date) - new Date(a.date));
          return pays.length ? pays.map((p) => `<div class="wt-row"><span class="wt-mvic in">${IC('checkc', 20)}</span><div style="flex:1"><b>${money(p.amount)}</b> <span class="chip aq">${nice(p.method)}</span><div class="mut sm">${dshort(p.date)}${p.no ? ' · ' + E(p.no) : ''}${p.reference ? ' · ref ' + E(p.reference) : ''} · for ${E(p.bill.no || p.bill.invoice || (p.bill.kind === 'WATER' ? 'water delivery' : 'stock purchase'))}</div></div></div>`).join('') : '<p class="mut" style="padding:14px 0">No payments yet.</p>';
        };
        paint();
      });
      sh.el.firstElementChild.classList.add('wt-wide');
    }
  };

  /* ================================================================== HYBRID REPORT ================================================================== */
  const PRE = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['7d', 'Last 7 days'], ['month', 'This month'], ['lastmonth', 'Last month'], ['30d', 'Last 30 days'], ['year', 'This year'], ['custom', 'Custom']];
  const SRV = { today: 'today', yesterday: 'yesterday', week: 'week', month: 'month' };
  const R = { preset: 'month', cf: '', ct: '', type: 'ALL', size: 'ALL', metric: 'sales' };
  const ymd = (d) => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  function rangeOf() {
    const n = new Date(), sod = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }, eod = (d) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; }, t = sod(n); let f = t, to = eod(n);
    switch (R.preset) {
      case 'yesterday': f = new Date(+t - 864e5); to = eod(f); break;
      case 'week': f = new Date(+t - ((t.getDay() + 6) % 7) * 864e5); break;
      case '7d': f = new Date(+t - 6 * 864e5); break;
      case 'month': f = new Date(t.getFullYear(), t.getMonth(), 1); break;
      case 'lastmonth': f = new Date(t.getFullYear(), t.getMonth() - 1, 1); to = eod(new Date(t.getFullYear(), t.getMonth(), 0)); break;
      case '30d': f = new Date(+t - 29 * 864e5); break;
      case 'year': f = new Date(t.getFullYear(), 0, 1); break;
      case 'custom': f = R.cf ? sod(R.cf) : t; to = R.ct ? eod(R.ct) : eod(n); break;
      default: break;
    }
    return { f, to };
  }
  async function pagedAll(path, k, params, stopBefore) {
    const out = []; let sig = '';
    for (let page = 1; page <= 40; page++) { const r = await Api.get(path, { ...params, limit: 200, page }); const items = list(r.data[k] || r.data); if (!items.length) break; const s = items.map((x) => x.id).join(','); if (s === sig) break; sig = s; out.push(...items); if (items.length < 200) break;
      if (stopBefore && items.every((x) => new Date(x.soldAt || x.incurredAt || x.createdAt) < stopBefore)) break; }
    return out;
  }
  const volOfName = (n) => { const m = /(\d+(\.\d+)?)\s*(ml|l)\b/i.exec(n || ''); return m ? (/ml/i.test(m[3]) ? +m[1] / 1000 : +m[1]) : 0; };
  const sizeLabel = (v) => (!v ? 'Other size' : v < 1 ? Math.round(v * 1000) + ' ml' : (+(+v).toFixed(2)) + ' L');
  function toLines(sales, prods) {
    const byId = new Map(), byName = new Map(); prods.forEach((p) => { byId.set(String(p.id), p); byName.set(String(p.name).toLowerCase(), p); }); const out = [];
    sales.forEach((s) => { if (String(s.status || '').toUpperCase() === 'VOIDED') return; (s.lines || []).forEach((l) => {
      const qty = +l.quantity || 0, ret = +l.returnedUnits || 0, k = qty > 0 ? Math.max(0, qty - ret) / qty : 1, refill = l.kind === 'REFILL'; let size = volOfName(l.name);
      if (!size) { if (refill) size = qty > 0 ? (+l.litres || 0) / qty : 0; else { const p = byId.get(String(l.productId)) || byName.get(String(l.name || '').toLowerCase()); size = (p && p.volumeLitres) || 0; } }
      const rev = ru((+l.total || 0) * k), cost = ru((+l.cost || 0) * k); out.push({ saleId: s.id, date: new Date(s.soldAt), kind: l.kind, name: l.name, size, units: ru(qty * k), cartons: refill ? 0 : (+l.cartons || 0), litres: refill ? ru(size * qty * k) : 0, rev, cost, profit: ru(rev - cost), cust: s.customer && s.customer.name });
    }); });
    return out;
  }
  function agg(lines) {
    const t = { rev: 0, cost: 0, litres: 0, containers: 0, bottles: 0, cartons: 0, tx: new Set() }, rs = new Map(), bs = new Map(), pr = new Map();
    lines.forEach((l) => { t.rev += l.rev; t.cost += l.cost; t.tx.add(l.saleId);
      if (l.kind === 'REFILL') { t.litres += l.litres; t.containers += l.units; const x = rs.get(l.size) || { size: l.size, units: 0, litres: 0, rev: 0, profit: 0 }; x.units += l.units; x.litres += l.litres; x.rev += l.rev; x.profit += l.profit; rs.set(l.size, x); }
      else { t.bottles += l.units; t.cartons += l.cartons; const x = bs.get(l.size) || { size: l.size, units: 0, cartons: 0, rev: 0, profit: 0 }; x.units += l.units; x.cartons += l.cartons; x.rev += l.rev; x.profit += l.profit; bs.set(l.size, x);
        const q = pr.get(l.name) || { name: l.name, size: l.size, units: 0, cartons: 0, rev: 0, cost: 0, profit: 0 }; q.units += l.units; q.cartons += l.cartons; q.rev += l.rev; q.cost += l.cost; q.profit += l.profit; pr.set(l.name, q); } });
    return { t, refill: [...rs.values()].sort((a, b) => a.size - b.size), bottled: [...bs.values()].sort((a, b) => a.size - b.size), products: [...pr.values()].sort((a, b) => b.rev - a.rev) };
  }
  function trendOf(lines, f, to) {
    const days = Math.round((to - f) / 864e5), mode = days <= 1 ? 'hour' : days <= 92 ? 'day' : 'month', m = new Map();
    const kf = (d) => (mode === 'hour' ? String(d.getHours()) : mode === 'day' ? ymd(d) : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
    if (mode === 'hour') for (let h = 6; h <= 21; h++) m.set(String(h), { k: String(h), label: (h % 12 || 12) + (h < 12 ? 'am' : 'pm'), sales: 0, profit: 0, litres: 0, bottles: 0 });
    else if (mode === 'day') for (let d = new Date(f); d <= to; d = new Date(+d + 864e5)) m.set(ymd(d), { k: ymd(d), label: days <= 7 ? d.toLocaleDateString([], { weekday: 'short' }) : d.getDate() + ' ' + d.toLocaleDateString([], { month: 'short' }), sales: 0, profit: 0, litres: 0, bottles: 0 });
    lines.forEach((l) => { const k = kf(l.date); let x = m.get(k); if (!x) { x = { k, label: mode === 'month' ? l.date.toLocaleDateString([], { month: 'short', year: '2-digit' }) : k, sales: 0, profit: 0, litres: 0, bottles: 0 }; m.set(k, x); } x.sales += l.rev; x.profit += l.profit; x.litres += l.litres; x.bottles += l.kind === 'REFILL' ? 0 : l.units; });
    return [...m.values()].sort((a, b) => (mode === 'hour' ? +a.k - +b.k : a.k < b.k ? -1 : 1));
  }
  const bars = (items, fm) => { const mx = Math.max(...items.map((i) => Math.abs(i.v)), 1); return `<div class="rp-bars" style="--n:${items.length}">${items.map((i) => `<div class="rp-b" title="${E(i.label)}: ${E(fm(i.v))}"><span class="v">${i.v ? E(fm(i.v)) : ''}</span><i style="height:${Math.max(i.v ? 3 : 0, Math.abs(i.v) / mx * 100)}%;${i.v < 0 ? 'background:var(--bad)' : ''}"></i><em>${E(i.label)}</em></div>`).join('')}</div>`; };
  const hrow = (label, sub, v, max, right, col) => `<div class="rp-h-row"><div class="rp-h-l"><b>${E(label)}</b><small>${sub || ''}</small></div><div class="rp-h-t"><i style="width:${max ? Math.max(2, v / max * 100) : 0}%;${col ? 'background:' + col : ''}"></i></div><div class="rp-h-r">${right}</div></div>`;
  const csv = (rows) => rows.map((r) => r.map((c) => { const s = String(c == null ? '' : c); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n');

  V.reports = async (pg) => {
    let token = 0, cur = null;
    pg.innerHTML = `<div class="rp-filters wt-card"><div class="rp-frow"><div class="rp-lab">Period</div><div class="rp-chips" id="pp">${PRE.map(([k, l]) => `<button data-k="${k}" class="${R.preset === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="rp-frow" id="cr" ${R.preset === 'custom' ? '' : 'hidden'}><div class="rp-lab">Dates</div><div class="rp-dates"><input type="date" id="cf" value="${E(R.cf)}"><span>to</span><input type="date" id="ct" value="${E(R.ct)}"><button class="wt-btn" id="cg">Apply</button></div></div>
      <div class="rp-frow"><div class="rp-lab">Water type</div><div class="rp-chips" id="ty">${[['ALL', 'All water'], ['REFILL', 'Refilled water'], ['BOTTLED', 'Bottled water']].map(([k, l]) => `<button data-k="${k}" class="${R.type === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="rp-frow"><div class="rp-lab">Bottle / container size</div><div class="rp-chips" id="sz"></div></div>
      <div class="rp-frow rp-end"><span class="rp-range" id="rg"></span><span style="flex:1"></span><button class="wt-btn sec" id="ex">${IC('download', 18)} Export CSV</button><button class="wt-btn sec" id="pr">Print</button></div></div><div id="rb"></div>`;
    const sizesChips = (sizes) => { $('#sz', pg).innerHTML = `<button data-k="ALL" class="${R.size === 'ALL' ? 'on' : ''}">All sizes</button>` + sizes.map((z) => `<button data-k="${z}" class="${String(R.size) === String(z) ? 'on' : ''}">${E(sizeLabel(z))}</button>`).join(''); $('#sz', pg).querySelectorAll('button').forEach((b) => b.onclick = () => { R.size = b.dataset.k; draw(); }); };
    pg.querySelectorAll('#pp button').forEach((b) => b.onclick = () => { R.preset = b.dataset.k; pg.querySelectorAll('#pp button').forEach((x) => x.classList.toggle('on', x === b)); $('#cr', pg).hidden = R.preset !== 'custom'; if (R.preset !== 'custom') load(); });
    $('#cg', pg).onclick = () => { R.cf = $('#cf', pg).value; R.ct = $('#ct', pg).value; if (!R.cf) { toast.warn('Pick the start date'); return; } load(); };
    pg.querySelectorAll('#ty button').forEach((b) => b.onclick = () => { R.type = b.dataset.k; R.size = 'ALL'; pg.querySelectorAll('#ty button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    $('#pr', pg).onclick = () => window.print();
    $('#ex', pg).onclick = () => { if (!cur || !cur.csv) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([cur.csv], { type: 'text/csv' })); a.download = 'water-report-' + ymd(new Date()) + '.csv'; a.click(); toast.ok('Report exported'); };

    async function load() {
      const my = ++token, { f, to } = rangeOf(); $('#rg', pg).textContent = dshort(f) + (ymd(f) === ymd(to) ? '' : ' to ' + dshort(to)); $('#rb', pg).innerHTML = '<div class="wt-kpi"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div><div class="skel" style="height:260px;margin-top:12px"></div>';
      const srv = SRV[R.preset], bp = { ...qs() };
      try {
        const prodsP = Api.get('/water/products', { ...qs(), limit: 200 }).then((r) => list(r.data.products || [])).catch(() => []);
        const salesP = pagedAll('/water/sales', 'sales', { ...bp, from: ymd(f), to: ymd(to) }, f).catch(() => pagedAll('/water/sales', 'sales', bp, f));
        const expP = pagedAll('/water/expenses', 'expenses', { ...bp, from: ymd(f), to: ymd(to) }, f).catch(() => pagedAll('/water/expenses', 'expenses', bp, f)).catch(() => []);
        const plP = srv ? Api.get('/water/finance/profit-and-loss', { ...bp, period: srv }).then((r) => r.data.report).catch(() => null) : Promise.resolve(null);
        const maP = Api.get('/water/reports/master', { ...bp, period: srv || 'month' }).then((r) => r.data.report).catch(() => null);
        const dsP = srv ? Api.get('/water/dashboard', { ...bp, period: srv, compare: true }).then((r) => r.data).catch(() => null) : Promise.resolve(null);
        const [prods, sales, exps, pl, ma, ds] = await Promise.all([prodsP, salesP, expP, plP, maP, dsP]); if (my !== token) return;
        const inR = (d) => { const x = new Date(d); return x >= f && x <= to; };
        cur = { f, to, prods, sales: sales.filter((s) => inR(s.soldAt)), exps: exps.filter((x) => inR(x.incurredAt || x.createdAt)), pl, ma, ds, srv }; cur.lines = toLines(cur.sales, prods); draw();
      } catch (e) { if (my !== token) return; $('#rb', pg).innerHTML = `<div class="wt-card"><h3>Could not load the report</h3><p class="mut">${E(errMsg(e))}</p><button class="wt-btn" id="rt">Try again</button></div>`; $('#rt', pg).onclick = load; }
    }

    function draw() {
      if (!cur) return; const { f, to } = cur, all = cur.lines;
      const typeLines = all.filter((l) => R.type === 'ALL' || l.kind === R.type), sizes = [...new Set(typeLines.map((l) => l.size))].sort((a, b) => a - b); if (R.size !== 'ALL' && !sizes.some((z) => String(z) === String(R.size))) R.size = 'ALL'; sizesChips(sizes);
      const lines = typeLines.filter((l) => R.size === 'ALL' || String(l.size) === String(R.size)), whole = R.type === 'ALL' && R.size === 'ALL', G = agg(lines), t = G.t;
      const disc = whole ? cur.sales.filter((s) => String(s.status || '').toUpperCase() !== 'VOIDED').reduce((a, s) => a + (+s.discount || 0), 0) : 0, net = ru(t.rev - disc);
      const ex = cur.exps.filter((x) => String(x.status || '').toUpperCase() === 'APPROVED'), opEx = ex.filter((x) => !x.treatment || x.treatment === 'OPERATING'), expTotal = ru(opEx.reduce((a, x) => a + (+x.amount || 0), 0)), pend = ru(cur.exps.filter((x) => String(x.status || '').toUpperCase() === 'PENDING').reduce((a, x) => a + (+x.amount || 0), 0));
      const P = cur.pl, st = P && whole ? { net: P.netSales, cogs: P.costOfSales, gross: P.grossProfit, opex: P.operatingExpenses, op: P.operatingProfit, fin: P.financeCosts || 0, dep: P.depreciation || 0, np: P.netProfit, off: true } : { net, cogs: t.cost, gross: ru(net - t.cost), opex: expTotal, op: ru(net - t.cost - expTotal), fin: 0, dep: 0, np: ru(net - t.cost - expTotal), off: false };
      const gp = whole ? st.gross : ru(t.rev - t.cost), margin = (whole ? st.net : t.rev) > 0 ? gp / (whole ? st.net : t.rev) * 100 : null, trend = trendOf(lines, f, to), avgSale = t.tx.size ? ru((whole ? st.net : t.rev) / t.tx.size) : 0;
      const top = G.products[0], bestDay = [...trend].sort((a, b) => b.sales - a.sales)[0], ins = [];
      if (top) ins.push(['info', `<b>${E(top.name)}</b> is the best selling bottled product: ${fmt(top.units)} bottles, ${money(top.rev)}.`]);
      if (G.refill.length) { const b = [...G.refill].sort((a, c) => c.litres - a.litres)[0]; ins.push(['info', `Most refilled size: <b>${E(sizeLabel(b.size))}</b> with ${fmt(b.units)} containers (${L(b.litres)} L).`]); }
      if (bestDay && bestDay.sales > 0 && trend.length > 1) ins.push(['ok', `Best ${trend.length > 24 && R.preset !== 'year' ? 'day' : 'period'}: <b>${E(bestDay.label)}</b> with ${money(bestDay.sales)} in sales.`]);
      if (margin != null && margin < 25 && t.rev > 0) ins.push(['warn', `Gross margin is only <b>${fmt(margin, 1)}%</b>. Check material costs and prices.`]);
      if (whole && st.np < 0) ins.push(['bad', `The business made a <b>loss of ${money(Math.abs(st.np))}</b> in this period. Expenses are bigger than gross profit.`]);
      if (pend > 0) ins.push(['warn', `${money(pend)} of expenses are waiting for approval and are not counted yet.`]);
      ((cur.ma && cur.ma.observations) || []).slice(0, 4).forEach((o) => ins.push(['warn', E(o)]));

      const mfmt = { sales: money, profit: money, litres: (n) => L(n) + ' L', bottles: (n) => fmt(n) }, mlabel = { sales: 'Sales', profit: 'Gross profit', litres: 'Litres refilled', bottles: 'Bottles sold' };
      const ec = new Map(); opEx.forEach((x) => ec.set(x.category, (ec.get(x.category) || 0) + (+x.amount || 0))); const ecs = [...ec.entries()].sort((a, b) => b[1] - a[1]), emax = ecs[0] ? ecs[0][1] : 0;
      const rmax = Math.max(...G.refill.map((x) => x.litres), 1), bmax = Math.max(...G.bottled.map((x) => x.units), 1), d = cur.ds && cur.ds.stats, bal = cur.ma && cur.ma.balances;
      const methods = new Map(); if (whole) cur.sales.filter((s) => String(s.status || '').toUpperCase() !== 'VOIDED').forEach((s) => (s.payments || []).forEach((p) => { if (p.method) methods.set(p.method, (methods.get(p.method) || 0) + (+p.amount || 0)); })); const mm = [...methods.entries()].sort((a, b) => b[1] - a[1]), mmax = mm[0] ? mm[0][1] : 0;
      const row2 = (l, v, strong, c) => `<div class="row2" ${strong ? 'style="font-weight:800;border-top:1px solid var(--px-line);padding-top:8px"' : ''}><span>${l}</span><b ${c ? `style="color:${c}"` : ''}>${v}</b></div>`;
      const scope = whole ? '' : `<div class="rp-note">${IC('info', 16)} Showing ${R.type === 'REFILL' ? 'refilled water' : R.type === 'BOTTLED' ? 'bottled water' : 'all water'}${R.size !== 'ALL' ? ', size ' + E(sizeLabel(+R.size)) : ''} only. Expenses and net profit belong to the whole business, so they appear when you choose All water and All sizes.</div>`;

      $('#rb', pg).innerHTML = `${scope}<div class="wt-kpi rp-kpi">${kpi('Sales', money(whole ? st.net : t.rev), fmt(t.tx.size) + ' sales · avg ' + money(avgSale), '#2f86ff')}${kpi('Gross profit', money(gp), margin != null ? fmt(margin, 1) + '% margin' : '', '#2fc255')}${whole ? kpi('Expenses', money(st.opex), pend > 0 ? money(pend) + ' pending' : 'approved running costs', '#ffb21f') + kpi('Net profit', `<span style="color:${st.np >= 0 ? '#20b04a' : '#ef4444'}">${money(st.np)}</span>`, st.off ? 'official statement' : 'sales - cost - expenses', st.np >= 0 ? '#b04cf0' : '#f55a5a') : ''}${R.type !== 'BOTTLED' ? kpi('Refilled water', L(t.litres) + ' L', fmt(t.containers) + ' containers', '#0ea5e9') : ''}${R.type !== 'REFILL' ? kpi('Bottles sold', fmt(t.bottles), t.cartons ? fmt(t.cartons) + ' cartons' : 'single and cartons', '#7b8aa0') : ''}</div>
        ${ins.length ? `<div class="rp-ins">${ins.map(([c, h]) => `<div class="rp-in ${c}">${IC(c === 'ok' ? 'checkc' : c === 'info' ? 'info' : 'alert', 18)}<span>${h}</span></div>`).join('')}</div>` : ''}
        <section class="wt-card rp-sec"><div class="rp-sh"><div><h3>Sales trend</h3><p>${dshort(f)} to ${dshort(to)}</p></div><div class="wt-seg2 rp-met" id="mt">${Object.entries(mlabel).filter(([k]) => (k !== 'litres' || R.type !== 'BOTTLED') && (k !== 'bottles' || R.type !== 'REFILL')).map(([k, l]) => `<button data-k="${k}" class="${(R.metric === k ? 'on' : '')}">${l}</button>`).join('')}</div></div><div class="table-wrap">${bars(trend.map((x) => ({ label: x.label, v: x[R.metric] || 0 })), mfmt[R.metric] || money)}</div></section>
        <div class="rp-cols">${R.type !== 'BOTTLED' ? `<section class="wt-card rp-sec"><div class="rp-sh"><div><h3>Refilled water by size</h3><p>Containers filled and litres sold</p></div><span class="rp-big">${L(t.litres)} L</span></div>${G.refill.length ? G.refill.map((x) => hrow(sizeLabel(x.size), fmt(x.units) + ' containers · ' + L(x.litres) + ' L', x.litres, rmax, money(x.rev) + '<small>profit ' + money(x.profit) + '</small>', '#0ea5e9')).join('') : '<p class="mut">No refill sales in this period.</p>'}</section>` : ''}
        ${R.type !== 'REFILL' ? `<section class="wt-card rp-sec"><div class="rp-sh"><div><h3>Bottled water by size</h3><p>Bottles and cartons sold</p></div><span class="rp-big">${fmt(t.bottles)}</span></div>${G.bottled.length ? G.bottled.map((x) => hrow(sizeLabel(x.size), fmt(x.units) + ' bottles' + (x.cartons ? ' · ' + fmt(x.cartons) + ' cartons' : ''), x.units, bmax, money(x.rev) + '<small>profit ' + money(x.profit) + '</small>', '#1570ef')).join('') : '<p class="mut">No bottled sales in this period.</p>'}</section>` : ''}</div>
        ${R.type !== 'REFILL' && G.products.length ? `<section class="wt-card rp-sec"><div class="rp-sh"><div><h3>Bottled water by product</h3><p>Every product that sold</p></div></div><div class="table-wrap"><table class="rp-tbl"><thead><tr><th>Product</th><th>Size</th><th class="num">Bottles</th><th class="num">Cartons</th><th class="num">Sales</th><th class="num">Profit</th><th class="num">Margin</th></tr></thead><tbody>${G.products.map((x) => `<tr><td><b>${E(x.name)}</b></td><td>${E(sizeLabel(x.size))}</td><td class="num">${fmt(x.units)}</td><td class="num">${x.cartons ? fmt(x.cartons) : '-'}</td><td class="num">${money(x.rev)}</td><td class="num">${money(x.profit)}</td><td class="num">${x.rev > 0 ? fmt(x.profit / x.rev * 100, 1) + '%' : '-'}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
        ${whole ? `<div class="rp-cols"><section class="wt-card rp-sec"><div class="rp-sh"><div><h3>Profit and loss</h3><p>${st.off ? 'Official statement from your ledger' : 'Calculated from sales and approved expenses'}</p></div></div>${row2('Net sales', money(st.net))}${row2('Cost of sales', '-' + money(st.cogs))}${row2('Gross profit', money(st.gross), 1, '#20b04a')}${row2('Operating expenses', '-' + money(st.opex))}${row2('Operating profit', money(st.op), 1)}${st.fin ? row2('Finance costs', '-' + money(st.fin)) : ''}${st.dep ? row2('Depreciation', '-' + money(st.dep)) : ''}${row2('Net profit', money(st.np), 1, st.np >= 0 ? '#20b04a' : '#ef4444')}</section>
        <section class="wt-card rp-sec"><div class="rp-sh"><div><h3>Expenses</h3><p>Approved running costs</p></div><span class="rp-big">${money(expTotal)}</span></div>${ecs.length ? ecs.map(([c, v]) => hrow(nice(c), '', v, emax, money(ru(v)), '#f59e0b')).join('') : '<p class="mut">No approved expenses in this period.</p>'}<a class="rp-link" href="#/expenses">Open expenses ${IC('arrow', 14, 2.4)}</a></section></div>
        <div class="rp-cols"><section class="wt-card rp-sec"><div class="rp-sh"><div><h3>How customers paid</h3><p>Money received on these sales</p></div></div>${mm.length ? mm.map(([k, v]) => hrow(nice(k), '', v, mmax, money(ru(v)), '#2fc255')).join('') : '<p class="mut">Payment details are not part of the sales list for this period.</p>'}</section>
        <section class="wt-card rp-sec"><div class="rp-sh"><div><h3>Water plant</h3><p>${cur.srv ? 'Same period' : 'Plant figures show for Today, Yesterday, This week and This month'}</p></div></div>${d ? row2('Water received', L(d.receivedLitres) + ' L') + row2('Clean water made', L(d.purifiedLitres) + ' L') + row2('Purification yield', fmt(d.purificationYieldPercent, 1) + '%') + row2('Water lost', L(d.waterLossLitres) + ' L', 0, d.waterLossLitres > 0 ? '#ef4444' : '') + row2('Cost per clean litre', money(d.purifiedCostPerLitre)) + row2('On quality hold', L(d.qcHeldLitres) + ' L') : '<p class="mut">Choose one of those periods to see how much water was received and purified.</p>'}<a class="rp-link" href="#/plant">Open plant floor ${IC('arrow', 14, 2.4)}</a></section></div>
        <section class="wt-card rp-sec"><div class="rp-sh"><div><h3>Who owes what</h3><p>Current balances</p></div></div><div class="rp-bal"><a href="#/customers"><span>Customers owe you</span><b>${bal && bal.receivables ? money(bal.receivables.total) : '-'}</b></a><a href="#/payables"><span>You owe suppliers</span><b>${bal && bal.payables ? money(bal.payables.total) : '-'}</b></a><a href="#/finished"><span>Finished goods</span><b>Open stock</b></a></div></section>` : ''}`;
      $('#mt', pg).querySelectorAll('button').forEach((b) => b.onclick = () => { R.metric = b.dataset.k; draw(); });
      const rows = [['Six Star Water report'], ['Period', ymd(f) + ' to ' + ymd(to)], ['Water type', R.type], ['Size', R.size === 'ALL' ? 'All' : sizeLabel(+R.size)], [], ['Summary'], ['Sales', whole ? st.net : t.rev], ['Cost of sales', whole ? st.cogs : t.cost], ['Gross profit', gp], ...(whole ? [['Expenses', st.opex], ['Net profit', st.np]] : []), ['Refilled litres', t.litres], ['Refill containers', t.containers], ['Bottles sold', t.bottles], ['Cartons sold', t.cartons], [], ['Refill by size', 'Containers', 'Litres', 'Sales', 'Profit'], ...G.refill.map((x) => [sizeLabel(x.size), x.units, x.litres, x.rev, x.profit]), [], ['Bottled by size', 'Bottles', 'Cartons', 'Sales', 'Profit'], ...G.bottled.map((x) => [sizeLabel(x.size), x.units, x.cartons, x.rev, x.profit]), [], ['Product', 'Size', 'Bottles', 'Cartons', 'Sales', 'Profit'], ...G.products.map((x) => [x.name, sizeLabel(x.size), x.units, x.cartons, x.rev, x.profit]), [], ['Trend', 'Sales', 'Profit', 'Litres', 'Bottles'], ...trend.map((x) => [x.label, x.sales, x.profit, x.litres, x.bottles])];
      cur.csv = csv(rows);
    }
    await load();
  };
  V.finance = V.insights = (pg) => { location.hash = '#/reports'; };
  fillDatalist();
})();
