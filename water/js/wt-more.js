/* Six Star Water: STOCK MOVEMENTS (products, raw materials, water) + Reports > ALL SALES. Loaded last. Read-only pages. */
(function () {
  const WT = window.WT; if (!WT || !WT.core || WT._more) return; WT._more = true;
  const IC = WT.ic, C = WT.core, O = WT.ops, { S, V, Api, E, fmt, L, money, list, toast, sheet } = C, { kpi, empty, dt, qs } = O;
  const $ = (s, r = document) => r.querySelector(s);
  const nice = (x) => String(x || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const PRE = [['today', 'Today'], ['7d', '7 days'], ['30d', '30 days'], ['month', 'This month'], ['all', 'All time']];
  const range = (k) => { const t = new Date(); t.setHours(0, 0, 0, 0); const end = new Date(+t + 864e5); let f = null;
    if (k === 'today') f = t; else if (k === '7d') f = new Date(+t - 6 * 864e5); else if (k === '30d') f = new Date(+t - 29 * 864e5); else if (k === 'month') f = new Date(t.getFullYear(), t.getMonth(), 1);
    return f ? { from: f.toISOString(), to: end.toISOString() } : {}; };
  const chips = (items, cur, id) => `<div class="rp-chips" id="${id}">${items.map(([k, l]) => `<button data-k="${k}" class="${k === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const wire = (root, id, fn) => root.querySelectorAll('#' + id + ' button').forEach((b) => b.onclick = () => { root.querySelectorAll('#' + id + ' button').forEach((x) => x.classList.toggle('on', x === b)); fn(b.dataset.k); });
  const pager = (page, pages) => pages > 1 ? `<div class="wt-pager" style="display:flex;gap:10px;justify-content:center;align-items:center;margin:12px 0"><button class="wt-btn sec" data-pg="-1" ${page <= 1 ? 'disabled' : ''}>&lsaquo; Prev</button><span class="mut">Page ${page} of ${pages}</span><button class="wt-btn sec" data-pg="1" ${page >= pages ? 'disabled' : ''}>Next &rsaquo;</button></div>` : '';
  const csv = (rows) => rows.map((r) => r.map((c) => { const s = String(c == null ? '' : c); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n');
  const save = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); };

  /* ------------------------------ STOCK MOVEMENTS ------------------------------ */
  const TYPES = {
    products: ['PRODUCTION_RECEIPT', 'PRODUCTION_RECEIPT_REVERSAL', 'TRANSFER_IN', 'TRANSFER_OUT', 'SALE_ISSUE', 'SALE_RETURN', 'CUSTOMER_RETURN', 'DAMAGE', 'EXPIRED', 'OTHER_ISSUE', 'ADJUSTMENT_IN', 'COUNT_CORRECTION_IN', 'COUNT_CORRECTION_OUT'],
    materials: ['OPENING', 'PURCHASE_RECEIPT', 'PURCHASE_RECEIPT_REVERSAL', 'RETURN_IN', 'SUPPLIER_RETURN', 'PRODUCTION_CONSUMPTION', 'PRODUCTION_RETURN', 'DAMAGE', 'EXPIRED', 'OTHER_ISSUE', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT'],
    water: ['OPENING', 'RECEIPT', 'RECEIPT_REVERSAL', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'PURIFICATION_OUT', 'PURIFICATION_IN', 'REFILL_ISSUE', 'PRODUCTION_ISSUE'],
  };
  const LBL = { PRODUCTION_RECEIPT: 'Bottled (in)', PRODUCTION_RECEIPT_REVERSAL: 'Bottling undone', SALE_ISSUE: 'Sold', SALE_RETURN: 'Sale returned', PURCHASE_RECEIPT: 'Bought (in)', PRODUCTION_CONSUMPTION: 'Used in bottling', PRODUCTION_RETURN: 'Returned from bottling', RECEIPT: 'Water delivered', PURIFICATION_OUT: 'Sent to purifier', PURIFICATION_IN: 'Purified (in)', REFILL_ISSUE: 'Refill sold', PRODUCTION_ISSUE: 'Used in bottling' };
  const lbl = (t) => LBL[t] || nice(t);
  const URL_OF = { products: '/water/finished-goods/movements', materials: '/water/materials/movements', water: '/water/movements' };
  const UNIT = { products: 'units', materials: 'units', water: 'L' };
  /** normalise the three ledgers to one row shape */
  const norm = (kind, m) => kind === 'products'
    ? { at: m.occurredAt, item: m.productName || 'Product', type: m.type, dir: m.direction, qty: m.units, bal: m.balanceAfter, note: [m.location && nice(m.location), m.batchNo, m.reason].filter(Boolean).join(' · '), by: m.byName || '' }
    : kind === 'materials'
      ? { at: m.occurredAt, item: m.materialName || 'Material', type: m.type, dir: m.direction, qty: m.quantity, bal: m.balanceAfter, note: [m.source && m.source.ref, m.reason].filter(Boolean).join(' · '), by: m.byName || '' }
      : { at: m.occurredAt, item: m.tankName || 'Tank', type: m.type, dir: m.direction, qty: m.litres, bal: m.balanceAfterLitres, note: [m.source && m.source.ref, m.reason].filter(Boolean).join(' · '), by: m.byName || '' };
  const M = { kind: 'products', pre: '30d', type: '', q: '', page: 1, id: '' };

  async function movementView(host, opt) {
    const o = opt || M; let token = 0;
    host.innerHTML = `${o.fixed ? '' : `<div class="wt-tabs" data-tabs>${[['products', 'Bottled products'], ['materials', 'Raw materials'], ['water', 'Water in tanks']].map(([k, l]) => `<button data-t="${k}" class="${k === o.kind ? 'on' : ''}">${l}</button>`).join('')}</div>`}
      <div class="rp-filters wt-card"><div class="rp-frow"><div class="rp-lab">Period</div>${chips(PRE, o.pre, 'mp')}</div>
      <div class="rp-frow"><div class="rp-lab">Type</div><select id="mt"><option value="">All movement types</option>${TYPES[o.kind].map((t) => `<option value="${t}" ${o.type === t ? 'selected' : ''}>${E(lbl(t))}</option>`).join('')}</select>${o.id ? '' : `<input id="mq" placeholder="Search item name" value="${E(o.q)}" style="margin-left:8px">`}<span style="flex:1"></span><button class="wt-btn sec" id="mx">${IC('download', 16)} CSV</button></div></div>
      <div class="wt-grid" id="mk"></div><div class="wt-card" style="overflow:auto"><div id="mb"></div></div><div id="mg"></div>`;
    host.querySelectorAll('[data-tabs] [data-t]').forEach((b) => b.onclick = () => { o.kind = b.dataset.t; o.type = ''; o.page = 1; movementView(host, o); });
    wire(host, 'mp', (k) => { o.pre = k; o.page = 1; load(); });
    $('#mt', host).onchange = (e) => { o.type = e.target.value; o.page = 1; load(); };
    const mq = $('#mq', host); if (mq) { let t; mq.oninput = () => { o.q = mq.value; clearTimeout(t); t = setTimeout(draw, 200); }; }
    let rows = [], total = 0, pages = 1, sum = { i: 0, o: 0 };
    const draw = () => {
      const q = (o.q || '').toLowerCase(), sh = rows.filter((r) => !q || r.item.toLowerCase().includes(q)), u = UNIT[o.kind];
      $('#mk', host).innerHTML = kpi('Movements', fmt(total, 0), 'in this period', '#1570ef') + kpi('In (this page)', '+' + fmt(sum.i, 2), u, '#12b76a') + kpi('Out (this page)', '-' + fmt(sum.o, 2), u, '#f04438') + kpi('Net (this page)', (sum.i - sum.o >= 0 ? '+' : '') + fmt(sum.i - sum.o, 2), u, '#0e7c86');
      $('#mb', host).innerHTML = sh.length ? `<table class="wt-tbl" style="width:100%;border-collapse:collapse"><thead><tr style="text-align:left"><th>Date</th><th>${o.kind === 'water' ? 'Tank' : 'Item'}</th><th>Type</th><th style="text-align:right">Qty</th><th style="text-align:right">Balance</th><th>Details</th><th>By</th></tr></thead><tbody>${sh.map((r) => `<tr style="border-top:1px solid var(--line,#eee)"><td>${dt(r.at)}</td><td><b>${E(r.item)}</b></td><td><span class="chip ${r.dir === 'IN' ? 'ok' : 'warn'}">${E(lbl(r.type))}</span></td><td style="text-align:right;font-weight:700;color:${r.dir === 'IN' ? '#12b76a' : '#f04438'}">${r.dir === 'IN' ? '+' : '-'}${fmt(Math.abs(r.qty), 2)}</td><td style="text-align:right">${fmt(r.bal, 2)}</td><td class="mut sm">${E(r.note)}</td><td class="mut sm">${E(r.by)}</td></tr>`).join('')}</tbody></table>` : empty('swap', 'No movements', 'Nothing moved in this period.');
      $('#mg', host).innerHTML = pager(o.page, pages); host.querySelectorAll('[data-pg]').forEach((b) => b.onclick = () => { o.page += +b.dataset.pg; load(); });
    };
    async function load() {
      const my = ++token; $('#mb', host).innerHTML = '<div class="skel"></div>';
      try {
        const p = { ...(o.id ? {} : qs()), ...range(o.pre), page: o.page, limit: 50 }; if (o.type) p.type = o.type; if (o.id) p[o.kind === 'products' ? 'productId' : 'materialId'] = o.id;
        const { data } = await Api.get(URL_OF[o.kind], p); if (my !== token) return;
        const items = data.items || data.movements || list(data); total = data.total != null ? data.total : items.length; pages = data.pages || 1;
        rows = items.map((m) => norm(o.kind, m)); sum = { i: 0, o: 0 }; rows.forEach((r) => { if (r.dir === 'IN') sum.i += Math.abs(r.qty); else sum.o += Math.abs(r.qty); }); draw();
      } catch (e) { if (my === token) $('#mb', host).innerHTML = empty('alert', 'Could not load movements', E(e.message || '')); }
    }
    $('#mx', host).onclick = () => save('stock-movements-' + o.kind + '.csv', csv([['Date', 'Item', 'Type', 'Direction', 'Qty', 'Balance', 'Details', 'By']].concat(rows.map((r) => [new Date(r.at).toISOString(), r.item, lbl(r.type), r.dir, r.qty, r.bal, r.note, r.by]))));
    load();
  }
  V.stock = (pg) => movementView(pg, M);
  /** one product / material opens its own history */
  WT.stockSheet = ({ kind, id, name }) => sheet('Stock movements: ' + name, '<div id="sm"></div>', (d) => { const w = d.firstElementChild; w.style.maxWidth = '980px'; w.style.width = '96vw'; movementView($('#sm', d), { kind, id, pre: 'all', type: '', q: '', page: 1, fixed: true }); });

  /* ------------------------------ ALL SALES ------------------------------ */
  const A = { pre: 'today', q: '', status: '', pay: '', kind: '', page: 1, size: 25 };
  const APRE = [['today', 'Today'], ['yesterday', 'Yesterday'], ...PRE.slice(1)];
  async function allSales(pg) {
    let token = 0;
    A.pre = 'today'; A.page = 1;
    pg.innerHTML = `<div class="rp-filters wt-card"><div class="rp-frow"><div class="rp-lab">Period</div>${chips(APRE, A.pre, 'ap')}</div>
      <div class="rp-frow"><input id="aq" placeholder="Search receipt no, customer, product" value="${E(A.q)}" style="flex:1;min-width:200px">
      <select id="as"><option value="">All sales</option><option value="COMPLETED">Completed</option><option value="VOIDED">Voided</option></select>
      <select id="ay"><option value="">Any payment</option><option value="PAID">Paid in full</option><option value="CREDIT">On credit</option></select>
      <select id="ak"><option value="">Refill + bottled</option><option value="REFILL">Refill only</option><option value="BOTTLED">Bottled only</option></select>
      <select id="an" aria-label="Entries per page">${[25, 50, 75].map((n) => `<option value="${n}" ${n === A.size ? 'selected' : ''}>${n} per page</option>`).join('')}</select>
      <button class="wt-btn sec" id="ax">${IC('download', 16)} CSV</button></div></div><div class="wt-grid" id="ak2"></div><div class="wt-card" style="overflow:auto" id="ab"></div><div id="ag"></div>`;
    $('#as', pg).value = A.status; $('#ay', pg).value = A.pay; $('#ak', pg).value = A.kind;
    wire(pg, 'ap', (k) => { A.pre = k; A.page = 1; load(); });
    let t; $('#aq', pg).oninput = (e) => { A.q = e.target.value; A.page = 1; clearTimeout(t); t = setTimeout(load, 350); };
    [['as', 'status'], ['ay', 'pay'], ['ak', 'kind']].forEach(([id, k]) => { $('#' + id, pg).onchange = (e) => { A[k] = e.target.value; A.page = 1; load(); }; });
    $('#an', pg).onchange = (e) => { A.size = +e.target.value; A.page = 1; draw(); };
    let items = [], all = [];
    /* The server's date filter can leave out today's sales, so the period is applied here (newest sales come first). */
    const bounds = () => { const t = new Date(); t.setHours(0, 0, 0, 0); const y = new Date(t); y.setDate(y.getDate() - 1); const e = new Date(t); e.setDate(e.getDate() + 1);
      if (A.pre === 'yesterday') return [y, t]; const r = range(A.pre); return r.from ? [new Date(r.from), e] : [new Date(0), e]; };
    async function fetchAll() {
      const [from, to] = bounds(), out = [], p = { ...qs(), limit: 200, ...(A.q && { search: A.q }), ...(A.status && { status: A.status }), ...(A.pay && { paymentStatus: A.pay }), ...(A.kind && { kind: A.kind }) };
      let sig = '';
      for (let page = 1; page <= 60; page++) {
        const { data } = await Api.get('/water/sales', { ...p, page }), it = data.items || list(data); if (!it.length) break;
        const s = it.map((x) => x.id).join(); if (s === sig) break; sig = s; out.push(...it);
        if (it.length < 200 || it.every((x) => new Date(x.soldAt) < from)) break;
      }
      return out.filter((x) => { const d = new Date(x.soldAt); return d >= from && d < to; }).sort((a, b) => new Date(b.soldAt) - new Date(a.soldAt));
    }
    const kinds = (s) => [...new Set(s.lines.map((l) => l.kind))].map(nice).join(' + ');
    async function load() {
      const my = ++token;
      try {
        const rows = await fetchAll(); if (my !== token) return; all = rows; draw();
      } catch (e) { if (my === token) $('#ab', pg).innerHTML = empty('alert', 'Could not load sales', E(e.message || '')); }
    }
    function draw() {
        const ok = all.filter((s) => s.status !== 'VOIDED'), add = (f) => ok.reduce((a, s) => a + (+f(s) || 0), 0), net = (s) => (s.netTotal != null ? s.netTotal : s.total);
        const known = ok.every((s) => s.grossProfit != null || s.cost != null), profit = Math.round(add((s) => (s.grossProfit != null ? s.grossProfit : net(s) - s.cost)) * 100) / 100;
        const pages = Math.max(1, Math.ceil(all.length / A.size)); A.page = Math.min(A.page, pages); items = all.slice((A.page - 1) * A.size, A.page * A.size);
        $('#ak2', pg).innerHTML = kpi('Sales', fmt(ok.length, 0), 'completed', '#1570ef') + kpi('Total', money(add(net)), 'sold', '#7c3aed') + kpi('Paid', money(add((s) => s.paid)), 'received', '#0e7c86') + kpi('On credit', money(add((s) => s.onCredit)), 'owed', '#f79009')
          + kpi(known && profit < 0 ? 'Loss' : 'Profit', known ? `<span class="${profit < 0 ? 'wt-down' : 'wt-up'}">${money(profit)}</span>` : '-', known ? 'sales less cost' : 'not available for your role', !known ? '#94a3b8' : profit < 0 ? '#dc2626' : '#16a34a');
        $('#ab', pg).innerHTML = items.length ? `<table class="wt-tbl" style="width:100%;border-collapse:collapse"><thead><tr style="text-align:left"><th>Date</th><th>Receipt</th><th>Customer</th><th>Items</th><th>Payment</th><th style="text-align:right">Total</th><th>Status</th></tr></thead><tbody>${items.map((s, i) => `<tr data-i="${i}" style="border-top:1px solid var(--line,#eee);cursor:pointer"><td>${dt(s.soldAt)}</td><td><b>${E(s.saleNo)}</b></td><td>${E(s.customer ? s.customer.name : 'Walk-in')}</td><td class="mut sm">${E(kinds(s))} · ${s.lines.length} line${s.lines.length === 1 ? '' : 's'}</td><td class="sm">${s.payments.map((p) => nice(p.method)).join(', ') || '-'}${s.onCredit > 0 ? ' <span class="chip warn">credit ' + money(s.onCredit) + '</span>' : ''}</td><td style="text-align:right"><b>${money(s.total)}</b></td><td><span class="chip ${s.status === 'VOIDED' ? 'bad' : 'ok'}">${nice(s.status)}</span></td></tr>`).join('')}</tbody></table>` : empty('receipt', 'No sales found', 'Try another period or clear the search.');
        $('#ag', pg).innerHTML = pager(A.page, pages); pg.querySelectorAll('[data-pg]').forEach((b) => b.onclick = () => { A.page += +b.dataset.pg; draw(); });
        pg.querySelectorAll('#ab tr[data-i]').forEach((r) => r.onclick = () => detail(items[+r.dataset.i]));
    }
    $('#ax', pg).onclick = async () => { try { const r = await fetchAll(); save('water-all-sales.csv', csv([['Date', 'Receipt', 'Customer', 'Type', 'Total', 'Paid', 'On credit', 'Payments', 'Status']].concat(r.map((s) => [new Date(s.soldAt).toISOString(), s.saleNo, s.customer ? s.customer.name : 'Walk-in', kinds(s), s.total, s.paid, s.onCredit, s.payments.map((p) => p.method + ' ' + p.amount).join('; '), s.status])))); } catch (e) { toast.err(e.message || 'Export failed'); } };
    load();
  }
  function detail(s) {
    sheet('Sale ' + s.saleNo, `<p class="mut">${dt(s.soldAt)} · ${E(s.customer ? s.customer.name : 'Walk-in')} · <span class="chip ${s.status === 'VOIDED' ? 'bad' : 'ok'}">${nice(s.status)}</span></p>
      <table style="width:100%;border-collapse:collapse"><thead><tr style="text-align:left"><th>Item</th><th style="text-align:right">Qty</th><th style="text-align:right">Price</th><th style="text-align:right">Total</th></tr></thead><tbody>${s.lines.map((l) => `<tr style="border-top:1px solid var(--line,#eee)"><td><b>${E(l.name)}</b><div class="mut sm">${nice(l.kind)}${l.kind === 'REFILL' ? ' · ' + L(l.litres) + ' L' : l.cartons ? ' · ' + l.cartons + ' carton' + (l.cartons > 1 ? 's' : '') + (l.looseUnits ? ' + ' + l.looseUnits : '') : ''}</div></td><td style="text-align:right">${fmt(l.quantity, 0)}</td><td style="text-align:right">${money(l.unitPrice)}</td><td style="text-align:right">${money(l.total)}</td></tr>`).join('')}</tbody></table>
      <div class="wt-sum" style="margin-top:12px"><div class="row"><span>Total</span><b>${money(s.total)}</b></div>${s.discount > 0 ? `<div class="row"><span>Discount</span><b>-${money(s.discount)}</b></div>` : ''}${s.payments.map((p) => `<div class="row"><span>${nice(p.method)}${p.reference ? ' · ' + E(p.reference) : ''}</span><b>${money(p.amount)}</b></div>`).join('')}${s.onCredit > 0 ? `<div class="row"><span>On credit</span><b>${money(s.onCredit)}</b></div>` : ''}${s.cost != null ? `<div class="row"><span>Cost</span><b>${money(s.cost)}</b></div><div class="row"><span>Profit</span><b class="${s.grossProfit < 0 ? 'wt-down' : 'wt-up'}">${money(s.grossProfit)}</b></div>` : ''}</div>${s.voided ? `<p class="mut">Voided: ${E(s.voided.reason || '')}</p>` : ''}${s.note ? `<p class="mut">Note: ${E(s.note)}</p>` : ''}`);
  }

  /* ------------------------------ Reports: add the "All sales" tab ------------------------------ */
  const baseReports = V.reports;
  V.reports = async (pg) => {
    const sub = (location.hash.split('/')[2] || '').split('?')[0], cur = sub === 'allsales' ? 'allsales' : 'summary';
    pg.innerHTML = `<div class="wt-tabs" data-tabs><button data-t="summary" class="${cur === 'summary' ? 'on' : ''}">Reports</button><button data-t="allsales" class="${cur === 'allsales' ? 'on' : ''}">All sales</button></div><div id="rbody"></div>`;
    pg.querySelectorAll('[data-tabs] [data-t]').forEach((b) => b.onclick = () => { try { history.replaceState(null, '', '#/reports' + (b.dataset.t === 'allsales' ? '/allsales' : '')); } catch (e) { /* ignore */ } V.reports(pg); });
    const body = $('#rbody', pg); if (cur === 'allsales') return allSales(body); return baseReports ? baseReports(body) : undefined;
  };
})();
