/* Water workspace add-ons: speed layer, loading feedback, materials (add + buy stock), recipes, bottling, supplier bills with paid history, embedded business pages. */
(function () {
  if (window.WT._extra) return; window.WT._extra = true;
  const IC = window.WT.ic, C = window.WT.core, O = window.WT.ops, { S, V, A, Api, E, fmt, L, money, list, toast, sheet, bind, val } = C, { tabs, kpi, pill, empty, run, dt, num, KEY, qs, imgOf } = O, $ = (s, r = document) => r.querySelector(s);
  const nice = (x) => String(x || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

  /* ---------- SPEED: cache GETs for a few seconds, share in-flight requests, clear on any write ---------- */
  const cache = new Map(); const TTL = 12000; let pending = 0;
  const bar = document.createElement('div'); bar.className = 'wt-bar'; document.body.appendChild(bar);
  let barT; const busy = (d) => { pending += d; clearTimeout(barT); if (pending > 0) bar.classList.add('on'); else barT = setTimeout(() => { bar.classList.remove('on'); document.querySelectorAll('.wt-clk').forEach((e) => e.classList.remove('wt-clk')); }, 260); };
  const rawGet = Api.get.bind(Api), rawPost = Api.post.bind(Api), rawPut = Api.put.bind(Api), rawDel = Api.delete ? Api.delete.bind(Api) : null;
  const skip = (p) => /mpesa|\/dashboard|pay-context|integrity/.test(p);
  Api.get = (path, q, o) => { const k = path + '?' + JSON.stringify(q || {}); const hit = cache.get(k); if (!skip(path) && hit && Date.now() - hit.t < TTL) return hit.p.then((r) => r); busy(1); const p = rawGet(path, q, o); if (!skip(path)) cache.set(k, { t: Date.now(), p }); p.then(() => busy(-1), () => { busy(-1); cache.delete(k); }); return p; };
  const wrap = (fn) => (...a) => { busy(1); cache.clear(); const p = fn(...a); p.then(() => { cache.clear(); busy(-1); }, () => busy(-1)); return p; };
  Api.post = wrap(rawPost); Api.put = wrap(rawPut); if (rawDel) Api.delete = wrap(rawDel);
  window.WT.core.busy = busy;
  /* every click shows feedback straight away: button spinner + top bar until the work finishes */
  document.addEventListener('click', (e) => { const t = e.target.closest('button,.wt-tile,.wt-nav a,.pr,.cu,.rf,.sl,.ex,.cl,.pb,.fg,.wt-act,[data-id]'); if (!t || t.disabled) return; t.classList.add('wt-clk'); busy(1); setTimeout(() => busy(-1), 450); }, true);

  /* ---------- MATERIALS: add material + buy stock ---------- */
  const UNITS = ['piece', 'litre', 'kg', 'g', 'ml', 'set', 'other'];
  const origMat = V.materials;
  V.materials = async (pg) => {
    await origMat(pg);
    pg.insertAdjacentHTML('afterbegin', `<div class="wt-bar2"><p class="mut" style="margin:0;flex:1">Bottles, caps, labels, shrink wrap and everything else you use to make a product.</p><button class="wt-btn sec" id="bs">${IC('truck', 18)} Buy stock</button><button class="wt-btn" id="am">${IC('plus', 18, 2.4)} Add material</button></div>`);
    $('#am', pg).onclick = () => addMaterial(() => V.materials(pg)); $('#bs', pg).onclick = () => buyStock(() => V.materials(pg));
    if (!pg.querySelector('.wt-grid .wt-card')) pg.insertAdjacentHTML('beforeend', empty('box', 'No materials yet', 'Tap "Add material" to add bottles, caps, labels and so on.'));
  };
  async function categories() { const { data } = await Api.get('/water/material-categories', { status: 'active' }); return list(data.categories || data); }
  async function addMaterial(done) {
    let cats = await categories();
    const f = { name: '', categoryId: cats[0] ? cats[0].id : '', newCat: '', stockUnit: 'piece', purchaseUnit: '', conv: '', openingQty: '', openingCost: '', minQty: '', reorderQty: '' };
    sheet('Add material', `<div class="wt-f"><div style="grid-column:1/-1"><label>Name</label><input data-k="name" placeholder="e.g. 1 L empty bottle"></div>
      <div><label>Group</label><select data-k="categoryId">${cats.map((c) => `<option value="${c.id}">${E(c.name)}</option>`).join('')}<option value="__new">+ New group...</option></select></div><div id="nc" hidden><label>New group name</label><input data-k="newCat"></div>
      <div><label>Counted in</label><select data-k="stockUnit">${UNITS.map((u) => `<option>${u}</option>`).join('')}</select></div>
      <div><label>Bought in (optional)</label><select data-k="purchaseUnit"><option value="">same as above</option>${UNITS.map((u) => `<option>${u}</option>`).join('')}</select></div><div id="cv" hidden><label>How many in one purchase unit</label><input data-k="conv" inputmode="decimal" placeholder="e.g. 1000"></div>
      <div><label>Stock you have now</label><input data-k="openingQty" inputmode="decimal"></div><div><label>Total value of that stock</label><input data-k="openingCost" inputmode="decimal"></div>
      <div><label>Warn me below</label><input data-k="minQty" inputmode="decimal"></div><div><label>Usual reorder amount</label><input data-k="reorderQty" inputmode="decimal"></div></div><button class="wt-btn wt-run" id="go">${IC('checkc', 20)} Save material</button>`, (d, close) => {
      bind(d, f, () => { $('#nc', d).hidden = f.categoryId !== '__new'; $('#cv', d).hidden = !f.purchaseUnit; });
      $('#go', d).onclick = (e) => run(e.currentTarget, async () => { if (!f.name.trim()) throw new Error('Enter a name'); let cid = f.categoryId;
        if (cid === '__new') { if (!f.newCat.trim()) throw new Error('Enter the new group name'); cid = (await Api.post('/water/material-categories', { name: f.newCat.trim() })).data.category.id; }
        if (!cid) throw new Error('Choose a group');
        const body = { branchId: S.branch, name: f.name.trim(), categoryId: cid, stockUnit: f.stockUnit, ...(f.purchaseUnit && { purchaseUnit: f.purchaseUnit, conversionFactor: val(f.conv) || 1 }), openingQty: val(f.openingQty), openingCost: val(f.openingCost), ...(f.minQty !== '' && { minQty: val(f.minQty) }), ...(f.reorderQty !== '' && { reorderQty: val(f.reorderQty) }) };
        await Api.post('/water/materials', body, { idempotencyKey: KEY() }); close(); toast.ok('Material added'); done(); });
    });
  }
  async function buyStock(done) {
    const { data } = await Api.get('/water/materials', { ...qs(), limit: 200 }); const mats = list(data.materials || data);
    if (!mats.length) { toast.err('Add a material first'); return; }
    const f = { supplier: '', invoice: '', transport: '', method: 'CASH', paid: '', receive: true }; const rows = [{ m: mats[0].id, q: '', c: '' }];
    sheet('Buy stock', `<div class="wt-f"><div><label>Supplier</label><input data-k="supplier"></div><div><label>Invoice no (optional)</label><input data-k="invoice"></div></div><div id="rw"></div><button class="wt-btn sec" id="ad" style="margin:6px 0">${IC('plus', 16)} Add another item</button>
      <div class="wt-f"><div><label>Transport cost</label><input data-k="transport" inputmode="decimal"></div><div><label>Paid now</label><input data-k="paid" inputmode="decimal" placeholder="0 = on credit"></div><div><label>Paid by</label><select data-k="method"><option value="CASH">Cash</option><option value="MPESA">M-Pesa</option><option value="BANK">Bank</option></select></div></div>
      <label class="wt-row" style="cursor:pointer"><input type="checkbox" data-k="receive" checked style="width:20px;height:20px"><span style="flex:1">Goods arrived. Add to stock now.</span></label><div class="wt-sum" style="margin:8px 0"><div class="row"><span>Items total</span><b id="tt">0</b></div></div><button class="wt-btn wt-run" id="go">${IC('checkc', 20)} Save purchase</button>`, (d, close) => {
      bind(d, f, () => {}); const draw = () => { $('#rw', d).innerHTML = rows.map((r, i) => `<div class="wt-f" style="grid-template-columns:2fr 1fr 1fr;margin-bottom:6px"><select data-r="${i}" data-f="m">${mats.map((m) => `<option value="${m.id}" ${m.id === r.m ? 'selected' : ''}>${E(m.name)} (${E(m.purchaseUnit || m.stockUnit)})</option>`).join('')}</select><input data-r="${i}" data-f="q" inputmode="decimal" placeholder="Qty" value="${r.q}"><input data-r="${i}" data-f="c" inputmode="decimal" placeholder="Unit cost" value="${r.c}"></div>`).join(''); d.querySelectorAll('[data-r]').forEach((x) => x.oninput = x.onchange = () => { rows[+x.dataset.r][x.dataset.f] = x.value; $('#tt', d).textContent = money(rows.reduce((a, r) => a + val(r.q) * val(r.c), 0)); }); }; draw(); $('#ad', d).onclick = () => { rows.push({ m: mats[0].id, q: '', c: '' }); draw(); };
      $('#go', d).onclick = (e) => run(e.currentTarget, async () => { const lines = rows.filter((r) => val(r.q) > 0).map((r) => ({ materialId: r.m, quantity: val(r.q), unitCost: val(r.c) })); if (!lines.length) throw new Error('Enter a quantity'); if (!f.supplier.trim()) throw new Error('Enter the supplier');
        const paid = val(f.paid); let p = (await Api.post('/water/material-purchases', { branchId: S.branch, supplierName: f.supplier.trim(), ...(f.invoice && { invoiceNo: f.invoice.trim() }), lines, transportCost: val(f.transport), ...(paid > 0 && { payment: { amount: paid, method: f.method } }) }, { idempotencyKey: KEY() })).data.purchase;
        if (f.receive) { if (p.status === 'PENDING_APPROVAL') { try { p = (await Api.post(`/water/material-purchases/${p.id}/approve`, { approve: true })).data.purchase; } catch (x) { toast.err('Saved. Waiting for approval before stock is added.'); close(); done(); return; } }
          await Api.post(`/water/material-purchases/${p.id}/receive`, { lines: p.lines.map((l) => ({ lineId: l.id, quantity: l.outstandingQty })).filter((l) => l.quantity > 0) }, { idempotencyKey: KEY() }); }
        close(); toast.ok(f.receive ? 'Stock added' : 'Purchase saved'); done(); });
    });
  }

  /* ---------- RECIPES: what goes into one bottle ---------- */
  V.recipes = async (pg) => {
    const [pr, mt] = await Promise.all([Api.get('/water/products', { ...qs(), limit: 200 }), Api.get('/water/materials', { ...qs(), limit: 200 })]); const ps = list(pr.data.products || pr.data), mats = list(mt.data.materials || mt.data);
    pg.innerHTML = `<p class="mut" style="margin:0 0 12px">A recipe says what one bottle uses: the water, the empty bottle, cap, label and so on. You need an active recipe before you can bottle a product.</p><div class="wt-grid" id="rg">${ps.length ? ps.map((p) => `<div class="wt-card rcp" data-id="${p.id}" style="cursor:pointer"><div style="display:flex;gap:12px;align-items:center"><div class="pbimg">${imgOf(p)}</div><div style="flex:1"><b>${E(p.name)}</b><div class="mut sm">${p.hasActiveRecipe ? 'Recipe is active' : 'No recipe yet'}</div></div>${p.hasActiveRecipe ? pill('ready', 'ok') : pill('set up', 'warn')}</div><button class="wt-btn ${p.hasActiveRecipe ? 'sec' : ''}" style="width:100%;margin-top:10px">${IC('flask', 18)} ${p.hasActiveRecipe ? 'View / change recipe' : 'Set recipe'}</button></div>`).join('') : empty('bottle', 'No products', 'Add a product first under Products.')}</div>`;
    pg.querySelectorAll('.rcp').forEach((c) => c.onclick = () => recipeSheet(ps.find((p) => p.id === c.dataset.id), mats, () => V.recipes(pg)));
  };
  async function recipeSheet(p, mats, done) {
    const { data } = await Api.get(`/water/products/${p.id}`); const rs = data.recipes || []; const cur = rs.find((r) => r.id === p.currentRecipeId) || rs[0];
    const f = { water: cur ? cur.waterPerUnitLitres : p.volumeLitres || 1, waste: cur ? cur.wastagePercent : 0 }; const lines = cur ? cur.lines.map((l) => ({ m: l.materialId, q: l.quantityPerUnit })) : [{ m: mats[0] && mats[0].id, q: 1 }];
    if (!mats.length) { toast.err('Add materials first (bottles, caps...)'); return; }
    sheet('Recipe: ' + p.name, `<p class="mut sm">Amounts for ONE bottle. ${cur ? `Current: version ${cur.version} (${nice(cur.status)}).` : ''} Saving makes a new version and switches to it.</p><div class="wt-f"><div><label>Clean water per bottle (litres)</label><input data-k="water" inputmode="decimal" value="${f.water}"></div><div><label>Allowed waste %</label><input data-k="waste" inputmode="decimal" value="${f.waste}"></div></div><h4 style="margin:10px 0 4px">Materials per bottle</h4><div id="rl"></div><button class="wt-btn sec" id="ad" style="margin:6px 0">${IC('plus', 16)} Add material</button><button class="wt-btn wt-run" id="go">${IC('checkc', 20)} Save and use this recipe</button>`, (d, close) => {
      bind(d, f, () => {}); const draw = () => { $('#rl', d).innerHTML = lines.map((l, i) => `<div class="wt-f" style="grid-template-columns:2fr 1fr auto;margin-bottom:6px"><select data-i="${i}" data-f="m">${mats.map((m) => `<option value="${m.id}" ${m.id === l.m ? 'selected' : ''}>${E(m.name)} (${E(m.stockUnit)})</option>`).join('')}</select><input data-i="${i}" data-f="q" inputmode="decimal" value="${l.q}"><button class="wt-btn sec" data-x="${i}" style="min-height:44px">${IC('x', 16)}</button></div>`).join(''); d.querySelectorAll('[data-i]').forEach((x) => x.oninput = x.onchange = () => { lines[+x.dataset.i][x.dataset.f] = x.value; }); d.querySelectorAll('[data-x]').forEach((x) => x.onclick = () => { lines.splice(+x.dataset.x, 1); draw(); }); }; draw();
      $('#ad', d).onclick = () => { lines.push({ m: mats[0].id, q: 1 }); draw(); };
      $('#go', d).onclick = (e) => run(e.currentTarget, async () => { const ls = lines.filter((l) => val(l.q) > 0).map((l) => ({ materialId: l.m, quantity: val(l.q) })); if (!ls.length) throw new Error('Add at least one material'); const dup = new Set(ls.map((l) => l.materialId)); if (dup.size !== ls.length) throw new Error('List each material once');
        const r = (await Api.post(`/water/products/${p.id}/recipes`, { waterPerUnitLitres: val(f.water), wastagePercent: val(f.waste), lines: ls })).data.recipe; const id = (r && r.id) || ((await Api.get(`/water/products/${p.id}`)).data.recipes || [])[0].id;
        await Api.post(`/water/products/${p.id}/recipes/${id}/activate`, {}); close(); toast.ok('Recipe saved and active'); done(); });
    });
  }

  /* ---------- SUPPLIER BILLS: owing + paid history ---------- */
  V.payables = async (pg) => {
    let view = 'owing', method = '';
    const draw = async () => { const { data } = await Api.get('/water/water-payables', { ...qs(), outstandingOnly: view === 'owing', limit: 100 }); const items = list(data.items || data.payables || data); const t = data.totals || {};
      let body;
      if (view === 'owing') body = items.length ? `<div class="wt-card">${items.map((r) => `<div class="wt-row"><span class="wt-mvic out">${IC('truck', 20)}</span><div style="flex:1"><b>${E(r.supplier)}</b> <span class="mut sm">${E(r.receiptNo)}${r.invoiceNo ? ' · inv ' + E(r.invoiceNo) : ''}</span><div class="mut sm">${dt(r.deliveredAt)} · total ${money(r.total)} · paid ${money(r.paid)}</div></div><b style="color:#ef4444">${money(r.owing)}</b><button class="wt-btn" data-id="${r.id}" data-o="${r.owing}">Pay</button></div>`).join('')}</div>` : empty('checkc', 'No unpaid water deliveries', 'Everything delivered has been paid for.');
      else { const pays = items.flatMap((r) => (r.payments || []).map((p) => ({ ...p, supplier: r.supplier, receiptNo: r.receiptNo }))).filter((p) => !method || p.method === method).sort((a, b) => new Date(b.paidAt) - new Date(a.paidAt)); const sum = pays.reduce((a, p) => a + p.amount, 0);
        body = `<div class="wt-kpi" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">${kpi('Total paid', money(sum), pays.length + ' payments', '#2fc255')}</div><div class="wt-seg2" style="grid-template-columns:repeat(4,1fr);max-width:520px">${[['', 'All'], ['CASH', 'Cash'], ['MPESA', 'M-Pesa'], ['BANK', 'Bank']].map(([k, l]) => `<button data-m="${k}" class="${method === k ? 'on' : ''}">${l}</button>`).join('')}</div>${pays.length ? `<div class="wt-card">${pays.map((p) => `<div class="wt-row"><span class="wt-mvic in">${IC('checkc', 20)}</span><div style="flex:1"><b>${E(p.supplier)}</b> ${pill(nice(p.method), 'aq')}<div class="mut sm">${dt(p.paidAt)} · ${E(p.paymentNo)} · delivery ${E(p.receiptNo)}${p.reference ? ' · ref ' + E(p.reference) : ''}</div></div><b>${money(p.amount)}</b></div>`).join('')}</div>` : empty('receipt', 'No payments found', 'Payments to water suppliers appear here.')}`; }
      $('#pb', pg).innerHTML = (view === 'owing' ? `<div class="wt-kpi" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">${kpi('Still owed to water suppliers', money(t.outstanding || 0), 'unpaid deliveries', '#f55a5a')}${kpi('Total delivered cost', money(t.cost || 0), '', '#2f86ff')}</div>` : '') + body;
      pg.querySelectorAll('#pb [data-o]').forEach((b) => b.onclick = () => payForm(b.dataset.id, +b.dataset.o, draw)); pg.querySelectorAll('#pb [data-m]').forEach((b) => b.onclick = () => { method = b.dataset.m; draw(); }); };
    function payForm(id, owing, done) { const f = { amount: owing, method: 'CASH', ref: '' };
      sheet('Pay water supplier', `<div class="wt-f"><div><label>Amount</label><input data-k="amount" class="wt-big" inputmode="decimal" value="${owing}"></div><div><label>Method</label><select data-k="method"><option value="CASH">Cash</option><option value="MPESA">M-Pesa</option><option value="BANK">Bank</option></select></div><div style="grid-column:1/-1"><label>Reference</label><input data-k="ref"></div></div><p class="mut sm">Still owed: ${money(owing)}. You cannot pay more than this.</p><button class="wt-btn wt-run" id="go">${IC('checkc', 20)} Record payment</button>`, (d, close) => { bind(d, f, () => {}); $('#go', d).onclick = (e) => run(e.currentTarget, async () => { await Api.post(`/water/receipts/${id}/payments`, { method: f.method, amount: val(f.amount), ...(f.ref && { reference: f.ref.trim() }) }, { idempotencyKey: KEY() }); close(); toast.ok('Payment recorded'); done(); }); }); }
    pg.innerHTML = `${tabs([['owing', 'Still owing'], ['paid', 'Paid history']], view)}<div id="pb"></div>`;
    pg.querySelectorAll('[data-tabs] [data-t]').forEach((b) => b.onclick = () => { view = b.dataset.t; pg.querySelectorAll('[data-tabs] [data-t]').forEach((x) => x.classList.toggle('on', x === b)); draw(); }); await draw();
  };


  /* ---------- Recipe button inside every product card ---------- */
  const origProd = V.products;
  V.products = async (pg) => {
    await origProd(pg);
    const items = list((await Api.get('/water/products', { ...qs(), limit: 200 })).data.products || []); let mats = null;
    const inject = () => pg.querySelectorAll('.pr[data-id]').forEach((c) => { if (c.querySelector('.rbtn')) return; const p = items.find((x) => x.id === c.dataset.id); if (!p) return; const bd = c.querySelector('.bd'); if (!bd) return;
      bd.insertAdjacentHTML('beforeend', `<button class="wt-btn ${p.hasActiveRecipe ? 'sec' : ''} rbtn" style="width:100%;margin-top:8px">${IC('flask', 16)} ${p.hasActiveRecipe ? 'Recipe (active)' : 'Set recipe'}</button>`);
      c.querySelector('.rbtn').onclick = async (ev) => { ev.stopPropagation(); if (!mats) mats = list((await Api.get('/water/materials', { ...qs(), limit: 200 })).data.materials || []); recipeSheet(p, mats, () => V.products(pg)); }; });
    new MutationObserver(inject).observe($('#pgrid', pg), { childList: true }); inject();
  };

  /* ---------- real-time clock + sign out in the top bar ---------- */
  const tick = () => { const u = $('#upd'); if (u) { const n = new Date(); u.innerHTML = n.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + n.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
    const top = $('.wt-top'); if (top && !$('#wt-so')) top.insertAdjacentHTML('beforeend', `<button class="wt-btn sec" id="wt-so" style="min-height:36px;padding:6px 12px">${IC('lock', 16)} Sign out</button>`), $('#wt-so').onclick = () => { try { window.Storage.clearSession(); } catch (x) {} location.href = '../login.html'; }; };
  setInterval(tick, 1000); tick();

  /* ---------- BUSINESS PAGES inside the water workspace (same login, water theme) ---------- */
  const EXT = { staff: ['employees.html', 'Staff'], access: ['access-control.html', 'Access control'], billing: ['billing.html', 'Billing'], notify: ['notifications.html', 'Notifications'], sms: ['sms.html', 'SMS and alerts'], tickets: ['tickets.html', 'Support tickets'], bset: ['settings.html', 'Business settings'] };
  const CSS = `:root{--color-primary:#1570ef;--color-primary-dark:#0f5bd0;--color-primary-light:#e8f1fe;--color-primary-50:#f1f6fe;--color-bg:#f4f5f8}html,body{background:#f4f5f8!important;font-family:'Plus Jakarta Sans','Inter',system-ui,sans-serif!important}.sidebar,.sidebar-overlay,.topbar,.bottom-nav,.setup-return-bar,.billing-banner,.menu-btn{display:none!important}.app-shell{display:block!important}.main-area{margin:0!important;padding:0!important;width:100%!important;max-width:none!important}.page-content{padding:16px!important}.btn-primary,.btn.btn-primary,button.primary{background:#1570ef!important;border-color:#1570ef!important;color:#fff!important;border-radius:12px!important}.card,.panel{border-radius:16px!important;border:1px solid #e8ebf0!important;box-shadow:none!important}.page-header h1,h1,h2{color:#0e1116!important;letter-spacing:-.01em}a{color:#1570ef}input,select,textarea{border-radius:12px!important}`;
  Object.keys(EXT).forEach((k) => { V['x_' + k] = async (pg) => {
    const [file] = EXT[k]; pg.innerHTML = `<div class="wt-extbar"><span>${E(EXT[k][1])}</span><a href="../${file}" target="_blank" rel="noopener">Open in full page</a></div><div class="wt-ext"><div class="wt-extload"><span class="wt-spin"></span> Opening ${E(EXT[k][1])}...</div><iframe src="../${file}?embed=1" title="${E(EXT[k][1])}"></iframe></div>`;
    const fr = $('iframe', pg); fr.onload = () => { try { const d = fr.contentDocument; const s = d.createElement('style'); s.textContent = CSS; d.head.appendChild(s); d.querySelectorAll('a[href]').forEach((a) => { if (/dashboard\.html|index\.html$/.test(a.getAttribute('href'))) a.removeAttribute('href'); }); } catch (e) { /* cross-origin: leave as is */ } const l = $('.wt-extload', pg); if (l) l.remove(); fr.style.opacity = 1; };
  }; });
  window.WT.EXT = EXT;
})();
