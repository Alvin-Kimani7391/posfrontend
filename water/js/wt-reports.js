/* Six Star Water: Reports, built exactly like reports.html / js/pages/reports.js
   (page header, filter bar, tabs, KPI grid, insights, chart cards, tables) using the same ReportTools + Charts libraries.
   Loaded after wt-v2.js, replaces V.reports. All numbers are worked out from the real sales, expenses, customers and materials lists. */
(function () {
  const WT = window.WT; if (!WT || !WT.core || WT._rep2) return; WT._rep2 = true;
  const RT = window.ReportTools, CH = window.Charts; if (!RT || !CH) return;
  const C = WT.core, O = WT.ops, { V, Api, E, fmt, L, money, list, toast } = C, { qs } = O;
  const ru = (n) => Math.round((+n || 0) * 100) / 100;
  const nice = (x) => RT.prettify(String(x || '').replace(/_/g, ' ').toUpperCase());
  const PRE = ['today', 'yesterday', '7d', '30d', 'month', 'lastmonth', 'year', 'custom'];
  const LAB = { today: 'Today', yesterday: 'Yesterday', '7d': 'Last 7 days', '30d': 'Last 30 days', month: 'This month', lastmonth: 'Last month', year: 'This year', custom: 'Custom' };
  const SRV = { today: 'today', yesterday: 'yesterday', month: 'month' };
  const TABS = [['sales', 'Sales'], ['activity', 'Bottling, refills & tanks'], ['profit', 'Profit & loss'], ['payments', 'Payments'], ['expenses', 'Expenses'], ['stock', 'Materials'], ['customers', 'Customers owing']];
  const ST = { preset: 'month', tab: 'sales', cf: '', ct: '', metric: 'sales' };
  const ymd = (d) => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const sizeLabel = (v) => (!v ? 'Other size' : v < 1 ? Math.round(v * 1000) + ' ml' : (+(+v).toFixed(2)) + ' L');
  const volOfName = (n) => { const m = /(\d+(\.\d+)?)\s*(ml|l)\b/i.exec(n || ''); return m ? (/ml/i.test(m[3]) ? +m[1] / 1000 : +m[1]) : 0; };
  const voided = (s) => String(s.status || '').toUpperCase() === 'VOIDED';
  const csv = (rows) => rows.map((r) => r.map((c) => { const s = String(c == null ? '' : c); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n');

  function rangeOf() {
    if (ST.preset === 'custom') { const f = ST.cf ? RT.parseDateInput(ST.cf) : RT.startOfDay(new Date()), t = ST.ct ? RT.endOfDay(RT.parseDateInput(ST.ct)) : RT.endOfDay(new Date()); return { from: f, to: t }; }
    return RT.rangeFor(ST.preset);
  }
  /* newest first, stops as soon as a whole page is older than the start of the period. No server date filter: it leaves out today's sales. */
  async function pagedAll(path, params, stop) {
    const out = []; let sig = '';
    for (let page = 1; page <= 60; page++) {
      const r = await Api.get(path, { ...params, limit: 200, page }), items = list(r.data.items || r.data);
      if (!items.length) break; const s = items.map((x) => x.id).join(','); if (s === sig) break; sig = s; out.push(...items); if (items.length < 200) break;
      if (items.every((x) => new Date(x.soldAt || x.incurredAt || x.createdAt) < stop)) break;
    }
    return out;
  }
  const bDate = (b) => b.completedAt || b.finishedAt || b.startedAt || b.approvedAt || b.createdAt;
  async function movesAll(bp, stop) { const out = []; for (let page = 1; page <= 25; page++) { const r = await Api.get('/water/movements', { ...bp, limit: 200, page }), it = list(r.data.items || r.data); if (!it.length) break; out.push(...it); if (it.length < 200 || it.every((x) => new Date(x.occurredAt) < stop)) break; } return out; }
  function toLines(sales, prods) {
    const byId = new Map(), byName = new Map(); prods.forEach((p) => { byId.set(String(p.id), p); byName.set(String(p.name).toLowerCase(), p); }); const out = [];
    sales.forEach((s) => (s.lines || []).forEach((l) => {
      const qty = +l.quantity || 0, ret = +l.returnedUnits || 0, k = qty > 0 ? Math.max(0, qty - ret) / qty : 1, refill = l.kind === 'REFILL'; let size = volOfName(l.name);
      if (!size) { if (refill) size = qty > 0 ? (+l.litres || 0) / qty : 0; else { const p = byId.get(String(l.productId)) || byName.get(String(l.name || '').toLowerCase()); size = (p && p.volumeLitres) || 0; } }
      const rev = ru((+l.total || 0) * k), cost = ru((+l.cost || 0) * k);
      out.push({ date: new Date(s.soldAt), kind: l.kind, name: l.name, size, units: ru(qty * k), cartons: refill ? 0 : (+l.cartons || 0), litres: refill ? ru(size * qty * k) : 0, rev, cost });
    }));
    return out;
  }
  function trendOf(sales, lines, from, to) {
    const days = Math.max(1, Math.round((RT.endOfDay(to) - RT.startOfDay(from)) / 864e5)), mode = days <= 1 ? 'hour' : days <= 92 ? 'day' : 'month', m = new Map();
    const kf = (d) => (mode === 'hour' ? String(d.getHours()) : mode === 'day' ? ymd(d) : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
    const mk = (k, label) => ({ k, label, sales: 0, profit: 0, litres: 0, bottles: 0 });
    if (mode === 'hour') for (let h = 6; h <= 21; h++) m.set(String(h), mk(String(h), (h % 12 || 12) + (h < 12 ? 'am' : 'pm')));
    else if (mode === 'day') for (let d = RT.startOfDay(from); d <= to; d = new Date(+d + 864e5)) m.set(ymd(d), mk(ymd(d), RT.trendLabel(ymd(d), days)));
    const slot = (d) => { const k = kf(d); let x = m.get(k); if (!x) { x = mk(k, mode === 'month' ? d.toLocaleDateString([], { month: 'short', year: '2-digit' }) : k); m.set(k, x); } return x; };
    sales.forEach((s) => { const x = slot(new Date(s.soldAt)); const net = s.netTotal != null ? +s.netTotal : +s.total || 0; x.sales += net; x.profit += s.grossProfit != null ? +s.grossProfit : net - (+s.cost || 0); });
    lines.forEach((l) => { const x = slot(l.date); x.litres += l.litres; x.bottles += l.kind === 'REFILL' ? 0 : l.units; });
    return [...m.values()].sort((a, b) => (mode === 'hour' ? +a.k - +b.k : a.k < b.k ? -1 : 1));
  }

  V.reports = async (pg) => {
    let token = 0, D = null, exportRows = null;
    Object.assign(ST, { preset: 'today', cf: '', ct: '' });
    pg.innerHTML = `<div class="rp2">
      <div class="page-header"><div><h1>Reports</h1><p>See what is selling, what it earns and where the money is sitting.</p></div>
        <div class="page-actions"><button class="btn btn-secondary" id="rx" disabled>Export CSV</button><button class="btn btn-secondary" id="rp">Print</button></div></div>
      <div id="filters"><div class="filter-bar card"><div class="filter-main"><div class="chip-row" role="group" aria-label="Date range">${PRE.map((k) => `<button type="button" class="chip ${k === ST.preset ? 'active' : ''}" data-preset="${k}">${LAB[k]}</button>`).join('')}</div>
        <div class="filter-custom" id="fc" ${ST.preset === 'custom' ? '' : 'hidden'}><input class="input" type="date" id="cf" value="${E(ST.cf)}" aria-label="From date"><span class="text-muted text-sm">to</span><input class="input" type="date" id="ct" value="${E(ST.ct)}" aria-label="To date"></div></div></div></div>
      <div class="tabs" style="margin-bottom:var(--space-4)" role="tablist">${TABS.map(([k, l]) => `<button class="tab-btn ${k === ST.tab ? 'active' : ''}" role="tab" data-tab="${k}">${l}</button>`).join('')}</div>
      <p class="report-meta" id="rmeta"></p><div id="report-body"></div></div>`;
    const body = pg.querySelector('#report-body');
    pg.querySelectorAll('[data-preset]').forEach((b) => b.onclick = () => { ST.preset = b.dataset.preset; pg.querySelectorAll('[data-preset]').forEach((x) => x.classList.toggle('active', x === b)); pg.querySelector('#fc').hidden = ST.preset !== 'custom'; if (ST.preset !== 'custom') load(); });
    const cd = () => { ST.cf = pg.querySelector('#cf').value; ST.ct = pg.querySelector('#ct').value; if (ST.cf) load(); };
    pg.querySelector('#cf').onchange = cd; pg.querySelector('#ct').onchange = cd;
    pg.querySelectorAll('.tab-btn').forEach((b) => b.onclick = () => { ST.tab = b.dataset.tab; pg.querySelectorAll('.tab-btn').forEach((x) => x.classList.toggle('active', x === b));
      if (ST.preset === 'today') { draw(); return; }
      Object.assign(ST, { preset: 'today', cf: '', ct: '' }); pg.querySelectorAll('[data-preset]').forEach((x) => x.classList.toggle('active', x.dataset.preset === 'today')); pg.querySelector('#fc').hidden = true; load(); });
    pg.querySelector('#rp').onclick = () => window.print();
    pg.querySelector('#rx').onclick = () => { if (!exportRows) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv(exportRows)], { type: 'text/csv' })); a.download = 'water-' + ST.tab + '-' + ymd(new Date()) + '.csv'; a.click(); toast.ok('Report exported'); };

    const loading = () => { body.innerHTML = `<div class="kpi-grid">${'<div class="kpi"><div class="skeleton" style="height:12px;width:50%"></div><div class="skeleton" style="height:28px;width:70%;margin-top:14px"></div></div>'.repeat(4)}</div><div class="chart-grid g-2-1">${'<div class="card chart-card"><div class="skeleton" style="height:340px;margin:20px"></div></div>'.repeat(2)}</div>`; };

    async function load() {
      const my = ++token, { from, to } = rangeOf(); pg.querySelector('#rmeta').textContent = RT.describeRange(from, to); loading();
      const bp = { ...qs() }, srv = SRV[ST.preset];
      try {
        const [prods, sales, exps, custs, mats, pl, ma, ds, batches, tanks, moves] = await Promise.all([
          Api.get('/water/products', { ...bp, limit: 200 }).then((r) => list(r.data.items || r.data)).catch(() => []),
          pagedAll('/water/sales', bp, from),
          pagedAll('/water/expenses', bp, from).catch(() => []),
          Api.get('/water/customers', { ...bp, limit: 200 }).then((r) => list(r.data.items || r.data)).catch(() => []),
          Api.get('/water/materials', { ...bp, limit: 200 }).then((r) => ({ items: list(r.data.items || r.data), value: r.data.totalStockValue })).catch(() => ({ items: [], value: 0 })),
          srv ? Api.get('/water/finance/profit-and-loss', { ...bp, period: srv }).then((r) => r.data.report).catch(() => null) : null,
          Api.get('/water/reports/master', { ...bp, period: srv || 'month' }).then((r) => r.data.report).catch(() => null),
          srv ? Api.get('/water/dashboard', { ...bp, period: srv }).then((r) => r.data).catch(() => null) : null,
          pagedAll('/water/production', bp, from).catch(() => []),
          Api.get('/water/tanks', { ...bp, status: 'all' }).then((r) => list(r.data.tanks || r.data.items || r.data)).catch(() => []),
          movesAll(bp, from).catch(() => []),
        ]);
        if (my !== token) return;
        const inR = (d) => { const x = new Date(d); return x >= from && x <= to; };
        const all = sales.filter((s) => inR(s.soldAt)), ok = all.filter((s) => !voided(s));
        D = { from, to, days: Math.max(1, Math.round((RT.endOfDay(to) - RT.startOfDay(from)) / 864e5)), prods, ok, voidedN: all.length - ok.length, exps: exps.filter((x) => inR(x.incurredAt || x.createdAt)), custs, mats, pl, ma, ds, srv };
        D.batches = batches.filter((b) => inR(bDate(b))); D.tanks = tanks; D.moves = moves; D.lines = toLines(ok, prods); draw();
      } catch (e) { if (my !== token) return; body.innerHTML = `<div class="card">${window.UI.emptyStateHtml({ icon: 'alert', title: 'Could not load this report', message: e.message || 'Check your connection.', actionHtml: '<button class="btn btn-secondary" id="rt">Try again</button>' })}</div>`; const r = body.querySelector('#rt'); if (r) r.onclick = load; }
    }

    const empty = (t, m) => `<div class="card">${window.UI.emptyStateHtml({ icon: 'reports', title: t, message: m })}</div>`;
    const callout = (tone, ic, h) => `<div class="callout callout-${tone}"><span class="callout-icon">${window.Icons.get(ic)}</span><div class="callout-body">${h}</div></div>`;
    const net = (s) => (s.netTotal != null ? +s.netTotal : +s.total || 0);
    const gpOf = (s) => (s.grossProfit != null ? +s.grossProfit : net(s) - (+s.cost || 0));
    const pad = (n) => RT.fmtNum(n);

    function draw() {
      if (!D) return; const el = body; exportRows = null; pg.querySelector('#rx').disabled = true;
      ({ activity: tAct, sales: tSales, profit: tProfit, payments: tPay, expenses: tExp, stock: tStock, customers: tCust })[ST.tab](el);
      pg.querySelector('#rx').disabled = !exportRows;
      paintProfit(el);
    }


    /* green when money was made, red when it was lost */
    function paintProfit(el) {
      el.querySelectorAll('.kpi').forEach((k) => { const l = k.querySelector('.kpi-label'), v = k.querySelector('.kpi-value'); if (!l || !v || !/profit/i.test(l.textContent)) return; const t = v.textContent; if (!/[1-9]/.test(t)) return; k.classList.add(/-|\u2212|\(/.test(t) ? 'wt-loss' : 'wt-gain'); });
      el.querySelectorAll('tbody tr').forEach((r) => { const a = r.cells[0], v = r.cells[1]; if (!a || !v || !/profit/i.test(a.textContent) || !/[1-9]/.test(v.textContent)) return; v.classList.add(/-|\u2212|\(/.test(v.textContent) ? 'wt-down' : 'wt-up'); });
    }

    /* ---------------------------------------------------------------- BOTTLING, REFILLS & TANKS */
    function tAct(el) {
      const bt = D.batches.filter((b) => !['DRAFT', 'CANCELLED', 'REJECTED'].includes(b.status)), U = (b) => +((b.consumption || {}).startedUnits || b.plannedUnits) || 0, vol = (b) => +(b.product && b.product.volumeLitres) || 0;
      const bottled = bt.reduce((a, b) => a + U(b), 0), bottledL = ru(bt.reduce((a, b) => a + U(b) * vol(b), 0));
      const refillLines = []; D.ok.forEach((s) => (s.lines || []).forEach((l) => { if (l.kind === 'REFILL') refillLines.push({ s, l }); }));
      const refillL = ru(refillLines.reduce((a, x) => a + (+x.l.litres || 0), 0)), refillN = refillLines.reduce((a, x) => a + (+x.l.quantity || 0), 0);
      const sold = D.lines.filter((l) => l.kind !== 'REFILL'), soldU = sold.reduce((a, l) => a + l.units, 0), soldC = sold.reduce((a, l) => a + l.cartons, 0), soldL = ru(sold.reduce((a, l) => a + l.units * l.size, 0));
      const mv = D.moves.map((m) => ({ ...m, t: +new Date(m.occurredAt) })).sort((a, b) => b.t - a.t);
      const closeAt = (tank, t) => { const m = mv.find((x) => x.tankId === tank.id && x.t <= t); return m ? m.balanceAfterLitres : (tank.currentLitres != null && !mv.some((x) => x.tankId === tank.id && x.t > t) ? tank.currentLitres : null); };
      const kindSum = (kind, t) => { const ts = D.tanks.filter((x) => x.kind === kind); let tot = 0, any = false; ts.forEach((k) => { const v = closeAt(k, t); if (v != null) { tot += v; any = true; } }); return any ? ru(tot) : null; };
      const endT = +RT.endOfDay(D.to), raw = kindSum('RAW', endT), pur = kindSum('PURIFIED', endT), nowRaw = ru(D.tanks.filter((x) => x.kind === 'RAW').reduce((a, x) => a + (+x.currentLitres || 0), 0)), nowPur = ru(D.tanks.filter((x) => x.kind === 'PURIFIED').reduce((a, x) => a + (+x.currentLitres || 0), 0));
      const days = []; if (D.days <= 62) for (let d = RT.startOfDay(D.from); d <= D.to; d = new Date(+d + 864e5)) days.push(d);
      const dk = (d) => ymd(d), perDay = days.map((d) => { const k = dk(d), e = +RT.endOfDay(d); const b = bt.filter((x) => dk(bDate(x)) === k), r = refillLines.filter((x) => dk(x.s.soldAt) === k), sl = D.ok.filter((s) => dk(s.soldAt) === k), sb = D.lines.filter((l) => l.kind !== 'REFILL' && dk(l.date) === k);
        return { d, bottled: b.reduce((a, x) => a + U(x), 0), refill: ru(r.reduce((a, x) => a + (+x.l.litres || 0), 0)), sold: sb.reduce((a, l) => a + l.units, 0), sales: ru(sl.reduce((a, s) => a + net(s), 0)), n: sl.length, raw: kindSum('RAW', e), pur: kindSum('PURIFIED', e) }; }).reverse();
      const f1 = (v) => (v == null ? '-' : L(v) + ' L');
      el.innerHTML = `<div class="kpi-grid">
        ${RT.kpi({ label: 'Bottles bottled', value: pad(bottled), icon: 'inventory', tone: 'primary', sub: pad(bt.length) + ' batches · ' + L(bottledL) + ' L of water' })}
        ${RT.kpi({ label: 'Water refilled', value: L(refillL) + ' L', icon: 'reports', tone: 'info', sub: pad(refillN) + ' containers filled' })}
        ${RT.kpi({ label: 'Bottled water sold', value: pad(soldU), icon: 'sales', tone: 'success', sub: (soldC ? pad(soldC) + ' cartons · ' : '') + L(soldL) + ' L' })}
        ${RT.kpi({ label: 'Dirty water tank', value: f1(raw), icon: 'inventory', tone: 'warning', sub: 'At the end of ' + RT.describeRange(D.to, D.to) + ' · now ' + L(nowRaw) + ' L' })}
        ${RT.kpi({ label: 'Clean (purified) tank', value: f1(pur), icon: 'inventory', tone: 'info', sub: 'At the end of ' + RT.describeRange(D.to, D.to) + ' · now ' + L(nowPur) + ' L' })}</div>
      ${D.tanks.length ? `<div class="card"><div class="table-toolbar"><h3>Tanks at the end of the period</h3><span class="text-xs text-muted">${E(RT.describeRange(D.to, D.to))}</span></div><div class="table-wrap flat"><table class="table"><thead><tr><th>Tank</th><th>Type</th><th class="num">At end of period</th><th class="num">Now</th><th class="num">Capacity</th></tr></thead><tbody>${D.tanks.map((k) => { const v = closeAt(k, endT); return `<tr><td class="cell-primary">${E(k.name)}</td><td>${k.kind === 'RAW' ? 'Dirty / untreated' : k.kind === 'PURIFIED' ? 'Clean' : nice(k.kind)}</td><td class="num">${v == null ? '-' : L(v) + ' L'}</td><td class="num">${L(k.currentLitres)} L</td><td class="num">${L(k.capacityLitres)} L</td></tr>`; }).join('')}</tbody></table></div></div>` : ''}
      ${perDay.length ? `<div class="card"><div class="table-toolbar"><h3>Day by day</h3><span class="text-xs text-muted">Water left in the tanks at the end of each day</span></div><div class="table-wrap flat"><table class="table"><thead><tr><th>Day</th><th class="num">Bottled</th><th class="num">Refilled</th><th class="num">Bottles sold</th><th class="num">Sales</th><th class="num">Dirty tank</th><th class="num">Clean tank</th></tr></thead><tbody>${perDay.map((r) => `<tr><td class="cell-primary">${E(RT.dayLabel(r.d))}</td><td class="num">${r.bottled ? pad(r.bottled) : '-'}</td><td class="num">${r.refill ? L(r.refill) + ' L' : '-'}</td><td class="num">${r.sold ? pad(r.sold) : '-'}</td><td class="num">${r.n ? money(r.sales) : '-'}</td><td class="num">${f1(r.raw)}</td><td class="num">${f1(r.pur)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      <div class="card"><div class="table-toolbar"><h3>Every record in this period</h3><div id="lv"></div></div><div class="table-wrap flat" id="lb"></div></div>`;
      const tbl = (head, rows, none) => `<table class="table"><thead><tr>${head.map((h, i) => `<th class="${i > 1 && /^(Bottles|Litres|Containers|Total|Paid|Units|Good|Water)/.test(h) ? 'num' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${head.length}" class="text-muted">${none}</td></tr>`}</tbody></table>`;
      const dtm = (d) => (d ? new Date(d).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
      const views = {
        bottling: () => tbl(['When', 'Batch', 'Product', 'Bottles', 'Good', 'Water', 'Status'], [...bt].sort((a, b) => new Date(bDate(b)) - new Date(bDate(a))).map((b) => `<tr><td>${dtm(bDate(b))}</td><td class="cell-primary">${E(b.batchNo)}</td><td>${E(b.product ? b.product.name : '')}</td><td class="num">${pad(U(b))}</td><td class="num">${b.result && b.result.acceptedUnits != null ? pad(b.result.acceptedUnits) : '-'}</td><td class="num">${L(U(b) * vol(b))} L</td><td>${E(nice(b.status))}</td></tr>`), 'No bottling in this period.'),
        refills: () => tbl(['When', 'Receipt', 'Customer', 'Containers', 'Litres', 'Total'], refillLines.sort((a, b) => new Date(b.s.soldAt) - new Date(a.s.soldAt)).map((x) => `<tr><td>${dtm(x.s.soldAt)}</td><td class="cell-primary">${E(x.s.saleNo)}</td><td>${E(x.s.customer ? x.s.customer.name : 'Walk-in')}</td><td class="num">${pad(x.l.quantity)} × ${E(x.l.name)}</td><td class="num">${L(x.l.litres)} L</td><td class="num">${money(x.l.total)}</td></tr>`), 'No refills in this period.'),
        sales: () => tbl(['When', 'Receipt', 'Customer', 'Items', 'Paid', 'Total'], [...D.ok].sort((a, b) => new Date(b.soldAt) - new Date(a.soldAt)).map((s) => `<tr><td>${dtm(s.soldAt)}</td><td class="cell-primary">${E(s.saleNo)}</td><td>${E(s.customer ? s.customer.name : 'Walk-in')}</td><td class="num" style="text-align:left">${E((s.lines || []).map((l) => (l.kind === 'REFILL' ? l.quantity + ' × ' + l.name : (l.cartons ? l.cartons + ' carton' + (l.cartons > 1 ? 's' : '') + ' ' : '') + (l.looseUnits || (!l.cartons ? l.quantity : 0) ? (l.looseUnits || l.quantity) + ' × ' : '') + l.name)).join(', '))}</td><td class="num">${money(s.paid)}</td><td class="num">${money(net(s))}</td></tr>`), 'No sales in this period.'),
      };
      const showV = (k) => { el.querySelector('#lb').innerHTML = views[k](); }; RT.segmented(el.querySelector('#lv'), [{ key: 'bottling', label: 'Bottling (' + bt.length + ')' }, { key: 'refills', label: 'Refills (' + refillLines.length + ')' }, { key: 'sales', label: 'Sales (' + D.ok.length + ')' }], 'bottling', showV); showV('bottling');
      exportRows = [['Day', 'Bottled', 'Refilled L', 'Bottles sold', 'Sales', 'Dirty tank L', 'Clean tank L'], ...perDay.map((r) => [ymd(r.d), r.bottled, r.refill, r.sold, r.sales, r.raw, r.pur])];
    }

    /* ---------------------------------------------------------------- SALES */
    function tSales(el) {
      const { ok, lines } = D; if (!ok.length) { el.innerHTML = empty('No sales in this period', 'Try a wider date range. ' + (D.voidedN ? D.voidedN + ' voided sale(s) are not counted.' : '')); return; }
      const netSales = ru(ok.reduce((a, s) => a + net(s), 0)), gross = ru(ok.reduce((a, s) => a + (+s.gross || net(s)), 0)), disc = ru(ok.reduce((a, s) => a + (+s.discount || 0), 0)), ret = ru(ok.reduce((a, s) => a + (+s.returns || 0), 0));
      const gp = ru(ok.reduce((a, s) => a + gpOf(s), 0)), tx = ok.length, avg = netSales / tx, margin = RT.pct(gp, netSales);
      const litres = ru(lines.reduce((a, l) => a + l.litres, 0)), cont = lines.filter((l) => l.kind === 'REFILL').reduce((a, l) => a + l.units, 0), bottles = lines.filter((l) => l.kind !== 'REFILL').reduce((a, l) => a + l.units, 0), cartons = lines.reduce((a, l) => a + l.cartons, 0);
      const pr = new Map(); lines.filter((l) => l.kind !== 'REFILL').forEach((l) => { const x = pr.get(l.name) || { name: l.name, size: l.size, quantity: 0, cartons: 0, revenue: 0 }; x.quantity += l.units; x.cartons += l.cartons; x.revenue += l.rev; pr.set(l.name, x); });
      const products = [...pr.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10), topRev = products.reduce((a, p) => a + p.revenue, 0);
      const rs = new Map(); lines.filter((l) => l.kind === 'REFILL').forEach((l) => { const x = rs.get(l.size) || { size: l.size, units: 0, litres: 0, rev: 0 }; x.units += l.units; x.litres += l.litres; x.rev += l.rev; rs.set(l.size, x); }); const refill = [...rs.values()].sort((a, b) => a.size - b.size);
      const pay = new Map(); ok.forEach((s) => (s.payments || []).forEach((p) => { if (p.method) pay.set(p.method, (pay.get(p.method) || 0) + (+p.amount || 0)); })); const payTotal = [...pay.values()].reduce((a, b) => a + b, 0), topPay = [...pay.entries()].sort((a, b) => b[1] - a[1])[0];
      const trend = trendOf(ok, lines, D.from, D.to), best = [...trend].sort((a, b) => b.sales - a.sales)[0];
      const ins = []; if (products[0]) ins.push({ tone: 'info', text: `<strong>${E(products[0].name)}</strong> is the best seller: ${money(products[0].revenue)}, ${RT.fmtPct(RT.pct(products[0].revenue, topRev))} of the bottled water revenue.` });
      if (refill.length) { const b = [...refill].sort((a, c) => c.litres - a.litres)[0]; ins.push({ tone: 'info', text: `Most refilled size: <strong>${E(sizeLabel(b.size))}</strong> with ${pad(b.units)} containers (${L(b.litres)} L).` }); }
      if (topPay) ins.push({ tone: 'success', text: `<strong>${E(RT.methodMeta(topPay[0]).label)}</strong> brought in ${RT.fmtPct(RT.pct(topPay[1], payTotal))} of the money collected.` });
      if (best && best.sales > 0 && trend.length > 1) ins.push({ tone: 'success', text: `Best ${D.days > 92 ? 'month' : D.days <= 1 ? 'hour' : 'day'}: <strong>${E(best.label)}</strong> with ${money(best.sales)} in sales.` });
      if (disc > 0) ins.push({ tone: RT.pct(disc, gross) > 10 ? 'warning' : 'info', text: `Discounts given away: <strong>${money(disc)}</strong> (${RT.fmtPct(RT.pct(disc, gross))} of gross sales).` });
      if (ret > 0) ins.push({ tone: 'warning', text: `Returns: <strong>${money(ret)}</strong> was handed back to customers.` });
      if (margin < 25 && gp !== 0) ins.push({ tone: 'warning', text: `Gross margin is only <strong>${RT.fmtPct(margin)}</strong>. Check material costs and prices.` });
      el.innerHTML = `<div class="kpi-grid">
        ${RT.kpi({ label: 'Net sales', value: money(netSales), icon: 'sales', tone: 'primary', sub: 'Total charged to customers' })}
        ${RT.kpi({ label: 'Gross profit', value: money(gp), icon: 'reports', tone: gp >= 0 ? 'success' : 'danger', sub: RT.fmtPct(margin) + ' margin' })}
        ${RT.kpi({ label: 'Transactions', value: pad(tx), icon: 'sales', tone: 'neutral', sub: 'Completed sales' })}
        ${RT.kpi({ label: 'Average sale', value: money(avg), icon: 'reports', tone: 'info', sub: 'Net sales per transaction' })}
        ${RT.kpi({ label: 'Refilled water', value: L(litres) + ' L', icon: 'reports', tone: 'info', sub: pad(cont) + ' containers' })}
        ${RT.kpi({ label: 'Bottles sold', value: pad(bottles), icon: 'sales', tone: 'primary', sub: cartons ? pad(cartons) + ' cartons included' : 'Single bottles' })}
        ${RT.kpi({ label: 'Discounts', value: money(disc), tone: 'warning', sub: RT.fmtPct(RT.pct(disc, gross)) + ' of gross' })}
        ${RT.kpi({ label: 'Returns', value: money(ret), tone: ret > 0 ? 'danger' : 'neutral', sub: D.voidedN ? D.voidedN + ' voided sale(s) not counted' : 'Money handed back' })}</div>
      ${ins.length ? `<div class="insights">${ins.map((i) => `<div class="insight insight-${i.tone}">${i.text}</div>`).join('')}</div>` : ''}
      <div class="chart-grid trend-chart-card">${RT.chartCard({ id: 'ch-trend', title: 'Sales trend', subtitle: D.days <= 1 ? 'By hour for the selected day' : D.days > 92 ? 'By month for the selected period' : 'By day for the selected period', actions: '<div id="mt"></div>' })}</div>
      <div class="chart-grid g-2-1">${RT.chartCard({ id: 'ch-products', title: 'Top bottled products', subtitle: 'Best sellers in this period', actions: '<div id="prod-toggle"></div>' })}${RT.chartCard({ id: 'ch-pay', title: 'Payment mix', subtitle: 'How customers paid' })}</div>
      <div class="chart-grid g-1-1">${RT.chartCard({ id: 'ch-refill', title: 'Refilled water by size', subtitle: 'Litres sold per container size' })}</div>
      <div class="card"><div class="table-toolbar"><h3>Top 10 bottled products</h3><span class="text-xs text-muted">Ranked by revenue</span></div><div class="table-wrap flat"><table class="table"><thead><tr><th>#</th><th>Product</th><th>Size</th><th class="num">Bottles</th><th class="num">Cartons</th><th class="num">Revenue</th><th>Share of top 10</th></tr></thead><tbody>
        ${products.length ? products.map((p, i) => `<tr><td>${RT.rankBadge ? RT.rankBadge(i) : i + 1}</td><td class="cell-primary">${E(p.name)}</td><td>${E(sizeLabel(p.size))}</td><td class="num">${pad(p.quantity)}</td><td class="num">${p.cartons ? pad(p.cartons) : '-'}</td><td class="num">${money(p.revenue)}</td><td><span class="mini-bar"><span style="width:${RT.pct(p.revenue, topRev)}%"></span></span> <span class="text-xs text-muted">${RT.fmtPct(RT.pct(p.revenue, topRev), 0)}</span></td></tr>`).join('') : '<tr><td colspan="7" class="text-muted">No bottled water sold in this period.</td></tr>'}</tbody></table></div></div>
      <div class="card" style="margin-top:var(--space-4)"><div class="table-toolbar"><h3>Refilled water by size</h3></div><div class="table-wrap flat"><table class="table"><thead><tr><th>Size</th><th class="num">Containers</th><th class="num">Litres</th><th class="num">Revenue</th></tr></thead><tbody>
        ${refill.length ? refill.map((x) => `<tr><td class="cell-primary">${E(sizeLabel(x.size))}</td><td class="num">${pad(x.units)}</td><td class="num">${L(x.litres)} L</td><td class="num">${money(x.rev)}</td></tr>`).join('') : '<tr><td colspan="4" class="text-muted">No refill sales in this period.</td></tr>'}</tbody></table></div></div>`;
      const MF = { sales: money, profit: money, litres: (n) => L(n) + ' L', bottles: pad };
      const drawTrend = (k) => { ST.metric = k; CH.bar(el.querySelector('#ch-trend'), { labels: trend.map((t) => t.label), series: [{ name: { sales: 'Net sales', profit: 'Gross profit', litres: 'Litres refilled', bottles: 'Bottles sold' }[k], values: trend.map((t) => ru(t[k])), color: 'var(--color-primary)' }], format: k === 'sales' || k === 'profit' ? CH.compact : (n) => CH.compact(n), tipFormat: MF[k], height: matchMedia('(max-width:860px)').matches ? 230 : 420, ariaLabel: 'Trend', emptyText: 'Nothing to chart in this period.' }); };
      RT.segmented(el.querySelector('#mt'), [{ key: 'sales', label: 'Sales' }, { key: 'profit', label: 'Profit' }, { key: 'litres', label: 'Litres' }, { key: 'bottles', label: 'Bottles' }], ST.metric, drawTrend); drawTrend(ST.metric);
      const dp = (m) => CH.hbar(el.querySelector('#ch-products'), { data: products.map((p) => ({ label: p.name, value: m === 'units' ? p.quantity : p.revenue, sub: m === 'units' ? money(p.revenue) : pad(p.quantity) + ' bottles' })), format: m === 'units' ? (n) => pad(n) + ' bottles' : RT.money0, valueLabel: m === 'units' ? 'Bottles' : 'Revenue', ranked: true, emptyText: 'No bottled water sold in this period.' });
      RT.segmented(el.querySelector('#prod-toggle'), [{ key: 'revenue', label: 'Revenue' }, { key: 'units', label: 'Bottles' }], 'revenue', dp); dp('revenue');
      CH.donut(el.querySelector('#ch-pay'), { data: [...pay.entries()].map(([m, v]) => ({ label: RT.methodMeta(m).label, value: v, color: RT.methodMeta(m).color })), format: RT.money0, tipFormat: money, centerLabel: 'Collected', ariaLabel: 'Payment methods', emptyText: 'No payments recorded.' });
      CH.hbar(el.querySelector('#ch-refill'), { data: refill.map((x) => ({ label: sizeLabel(x.size), value: x.litres, sub: pad(x.units) + ' containers · ' + money(x.rev) })), format: (n) => L(n) + ' L', valueLabel: 'Litres', emptyText: 'No refill sales in this period.' });
      exportRows = [['Six Star Water: sales report'], ['Period', ymd(D.from) + ' to ' + ymd(D.to)], [], ['Net sales', netSales], ['Gross profit', gp], ['Transactions', tx], ['Refilled litres', litres], ['Bottles sold', bottles], ['Cartons sold', cartons], [], ['Product', 'Size', 'Bottles', 'Cartons', 'Revenue'], ...products.map((p) => [p.name, sizeLabel(p.size), p.quantity, p.cartons, ru(p.revenue)]), [], ['Refill size', 'Containers', 'Litres', 'Revenue'], ...refill.map((x) => [sizeLabel(x.size), x.units, x.litres, ru(x.rev)])];
    }

    /* ---------------------------------------------------------------- PROFIT & LOSS */
    function expSplit() { const ex = D.exps.filter((x) => String(x.status || '').toUpperCase() === 'APPROVED'), op = ex.filter((x) => !x.treatment || x.treatment === 'OPERATING'), pend = D.exps.filter((x) => String(x.status || '').toUpperCase() === 'PENDING'); return { ex, op, total: ru(op.reduce((a, x) => a + (+x.amount || 0), 0)), pend: ru(pend.reduce((a, x) => a + (+x.amount || 0), 0)) }; }
    function tProfit(el) {
      const P = D.pl, X = expSplit(), nsales = ru(D.ok.reduce((a, s) => a + net(s), 0)), gpL = ru(D.ok.reduce((a, s) => a + gpOf(s), 0));
      const s = P ? { rev: P.netSales, cogs: P.costOfSales, gp: P.grossProfit, opex: P.operatingExpenses, op: P.operatingProfit, fin: P.financeCosts || 0, dep: P.depreciation || 0, np: P.netProfit } : { rev: nsales, cogs: ru(nsales - gpL), gp: gpL, opex: X.total, op: ru(gpL - X.total), fin: 0, dep: 0, np: ru(gpL - X.total) };
      if (!s.rev && !s.opex) { el.innerHTML = empty('No sales or expenses in this period', 'Try a wider date range.'); return; }
      const prof = s.np >= 0, gm = RT.pct(s.gp, s.rev), nm = RT.pct(s.np, s.rev);
      const lines = [['Net sales', s.rev, ''], ['Cost of sales', -s.cogs, ''], ['Gross profit', s.gp, 'row-total'], ['Operating expenses', -s.opex, ''], ['Operating profit', s.op, 'row-total'], ...(s.fin ? [['Finance costs', -s.fin, '']] : []), ...(s.dep ? [['Depreciation', -s.dep, '']] : []), ['Net profit', s.np, 'row-total']];
      el.innerHTML = `${prof ? callout('success', 'check', `<strong>The business made a profit.</strong> Out of every KES 100 of sales, about KES ${fmt(nm, 1)} is left after stock cost and running costs.`) : callout('danger', 'alert', `<strong>The business made a loss of ${money(Math.abs(s.np))}.</strong> ${s.gp >= 0 ? 'Running costs are bigger than gross profit.' : 'The cost of sales is bigger than the sales.'}`)}
      <div class="kpi-grid">${RT.kpi({ label: 'Net sales', value: money(s.rev), icon: 'sales', tone: 'primary', sub: pad(D.ok.length) + ' sales' })}${RT.kpi({ label: 'Cost of sales', value: money(s.cogs), icon: 'reports', tone: 'warning', sub: 'Materials and water used' })}${RT.kpi({ label: 'Gross profit', value: money(s.gp), icon: 'reports', tone: 'success', sub: RT.fmtPct(gm) + ' margin' })}${RT.kpi({ label: 'Expenses', value: money(s.opex), icon: 'reports', tone: 'warning', sub: X.pend > 0 ? money(X.pend) + ' waiting for approval' : 'Approved running costs' })}${RT.kpi({ label: 'Net profit', value: `<span class="${prof ? 'text-pos' : 'text-neg'}">${money(s.np)}</span>`, icon: 'check', tone: prof ? 'success' : 'danger', sub: RT.fmtPct(nm) + ' net margin' })}</div>
      <div class="chart-grid g-2-1">${RT.chartCard({ id: 'ch-pl', title: 'From sales to profit', subtitle: 'Where the money goes' })}${RT.chartCard({ id: 'ch-hundred', title: 'Where each KES 100 goes', subtitle: 'Stock cost, running costs, what is left' })}</div>
      <div class="card"><div class="table-toolbar"><h3>Profit and loss statement</h3><span class="text-xs text-muted">${P ? 'Official statement from your ledger' : 'Calculated from sales and approved expenses'}</span></div><div class="table-wrap flat"><table class="table"><thead><tr><th>Line</th><th class="num">Amount</th><th class="num">% of revenue</th></tr></thead><tbody>
        ${lines.map(([l, v, c]) => `<tr class="${c}"><td>${l}</td><td class="num ${l === 'Net profit' ? (prof ? 'text-pos' : 'text-neg') : ''}">${money(v)}</td><td class="num">${RT.fmtPct(RT.pct(Math.abs(v), s.rev))}</td></tr>`).join('')}</tbody></table></div></div>
      ${D.ds && D.ds.stats ? `<div class="card" style="margin-top:var(--space-4)"><div class="table-toolbar"><h3>Water plant</h3><span class="text-xs text-muted">Same period</span></div><div class="table-wrap flat"><table class="table"><tbody>${[['Water received', L(D.ds.stats.receivedLitres) + ' L'], ['Clean water made', L(D.ds.stats.purifiedLitres) + ' L'], ['Purification yield', fmt(D.ds.stats.purificationYieldPercent, 1) + '%'], ['Water lost', L(D.ds.stats.waterLossLitres) + ' L'], ['Cost per clean litre', money(D.ds.stats.purifiedCostPerLitre)]].map(([a, b]) => `<tr><td>${a}</td><td class="num">${b}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      <p class="footnote">Cost of sales uses the cost recorded on each sale at the moment it was sold, so later price changes do not rewrite past profit. Only approved expenses are counted.${P ? '' : ' Plant figures and the official statement show for Today, Yesterday and This month.'}</p>`;
      CH.hbar(el.querySelector('#ch-pl'), { data: [{ label: 'Net sales', value: s.rev, color: '#2563eb' }, { label: 'Cost of sales', value: s.cogs, color: '#f59e0b' }, { label: 'Gross profit', value: Math.max(s.gp, 0), color: '#10b981' }, { label: 'Expenses', value: s.opex, color: '#ef4444' }, { label: 'Net profit', value: Math.max(s.np, 0), color: '#0b3c5d' }], format: RT.money0, valueLabel: 'Amount', emptyText: 'Nothing to show.' });
      CH.donut(el.querySelector('#ch-hundred'), { data: [{ label: 'Stock cost', value: s.cogs, color: '#f59e0b' }, { label: 'Running costs', value: s.opex, color: '#ef4444' }, { label: 'Left for you', value: Math.max(s.np, 0), color: '#10b981' }], format: RT.money0, tipFormat: money, centerLabel: 'Sales', centerFormat: RT.money0, ariaLabel: 'Where sales go', emptyText: prof ? 'Nothing to show.' : 'No profit to split in this period.' });
      exportRows = [['Six Star Water: profit and loss'], ['Period', ymd(D.from) + ' to ' + ymd(D.to)], [], ['Line', 'Amount'], ...lines.map(([l, v]) => [l, ru(v)])];
    }

    /* ---------------------------------------------------------------- PAYMENTS */
    function tPay(el) {
      const pay = new Map(); let credit = 0, n = 0; D.ok.forEach((s) => { credit += +s.onCredit || 0; (s.payments || []).forEach((p) => { if (!p.method) return; if (p.method === 'CREDIT') return; const x = pay.get(p.method) || { m: p.method, count: 0, total: 0 }; x.count++; x.total += +p.amount || 0; pay.set(p.method, x); n++; }); });
      const rows = [...pay.values()].sort((a, b) => b.total - a.total), total = ru(rows.reduce((a, r) => a + r.total, 0)); if (!rows.length && !credit) { el.innerHTML = empty('No payments in this period', 'Try a wider date range.'); return; }
      el.innerHTML = `<div class="kpi-grid">${RT.kpi({ label: 'Money collected', value: money(total), icon: 'sales', tone: 'success', sub: pad(n) + ' payments' })}${RT.kpi({ label: 'Sold on account', value: money(ru(credit)), tone: credit > 0 ? 'warning' : 'neutral', sub: 'Not yet paid by customers' })}${rows.slice(0, 3).map((r) => RT.kpi({ label: RT.methodMeta(r.m).label, value: money(ru(r.total)), tone: 'info', sub: pad(r.count) + ' payments' })).join('')}</div>
      <div class="chart-grid g-1-2">${RT.chartCard({ id: 'ch-methods', title: 'Payment methods', subtitle: 'Share of money collected' })}${RT.chartCard({ id: 'ch-mbar', title: 'By method', subtitle: 'Total collected per method' })}</div>
      <div class="card"><div class="table-toolbar"><h3>All payments</h3></div><div class="table-wrap flat"><table class="table"><thead><tr><th>Method</th><th class="num">Payments</th><th class="num">Total</th><th>Share</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="cell-primary">${E(RT.methodMeta(r.m).label)}</td><td class="num">${pad(r.count)}</td><td class="num">${money(ru(r.total))}</td><td><span class="mini-bar"><span style="width:${RT.pct(r.total, total)}%"></span></span> <span class="text-xs text-muted">${RT.fmtPct(RT.pct(r.total, total), 0)}</span></td></tr>`).join('')}</tbody></table></div></div>`;
      CH.donut(el.querySelector('#ch-methods'), { data: rows.map((r) => ({ label: RT.methodMeta(r.m).label, value: r.total, color: RT.methodMeta(r.m).color })), format: RT.money0, tipFormat: money, centerLabel: 'Collected', ariaLabel: 'Payment methods' });
      CH.hbar(el.querySelector('#ch-mbar'), { data: rows.map((r) => ({ label: RT.methodMeta(r.m).label, value: r.total, color: RT.methodMeta(r.m).color, sub: pad(r.count) + ' payments' })), format: RT.money0, valueLabel: 'Collected' });
      exportRows = [['Method', 'Payments', 'Total'], ...rows.map((r) => [RT.methodMeta(r.m).label, r.count, ru(r.total)]), ['On account', '', ru(credit)]];
    }

    /* ---------------------------------------------------------------- EXPENSES */
    function tExp(el) {
      if (!D.exps.length) { el.innerHTML = empty('No expenses in this period', 'Expenses you add on the Expenses page show here.'); return; }
      const X = expSplit(), cat = new Map(); X.op.forEach((x) => cat.set(x.category, (cat.get(x.category) || 0) + (+x.amount || 0))); const cs = [...cat.entries()].sort((a, b) => b[1] - a[1]);
      const by = new Map(); D.exps.forEach((x) => { const k = x.category + '|' + String(x.status || '').toUpperCase(); const r = by.get(k) || { c: x.category, s: String(x.status || '').toUpperCase(), n: 0, t: 0 }; r.n++; r.t += +x.amount || 0; by.set(k, r); }); const rows = [...by.values()].sort((a, b) => b.t - a.t);
      el.innerHTML = `<p class="text-xs text-muted" style="margin-bottom:var(--space-3)">Only approved expenses reduce profit.</p><div class="kpi-grid">${RT.kpi({ label: 'Approved expenses', value: money(X.total), icon: 'reports', tone: 'warning', sub: pad(X.op.length) + ' entries' })}${RT.kpi({ label: 'Waiting for approval', value: money(X.pend), tone: X.pend > 0 ? 'danger' : 'neutral', sub: 'Not counted in profit yet' })}${RT.kpi({ label: 'Biggest cost', value: cs[0] ? E(nice(cs[0][0])) : '-', tone: 'info', sub: cs[0] ? money(ru(cs[0][1])) : '' })}</div>
      <div class="chart-grid g-1-1">${RT.chartCard({ id: 'ch-exp-pie', title: 'Where the money went', subtitle: 'Approved expenses by category' })}${RT.chartCard({ id: 'ch-exp-bar', title: 'Biggest categories', subtitle: 'Ranked by amount' })}</div>
      <div class="card"><div class="table-toolbar"><h3>Breakdown</h3></div><div class="table-wrap flat"><table class="table"><thead><tr><th>Category</th><th>Status</th><th class="num">Entries</th><th class="num">Total</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="cell-primary">${E(nice(r.c))}</td><td>${RT.statusBadge(r.s)}</td><td class="num">${pad(r.n)}</td><td class="num">${money(ru(r.t))}</td></tr>`).join('')}</tbody></table></div></div>`;
      CH.donut(el.querySelector('#ch-exp-pie'), { data: cs.map(([c, v]) => ({ label: nice(c), value: v })), format: RT.money0, tipFormat: money, centerLabel: 'Expenses', ariaLabel: 'Expenses by category', emptyText: 'No approved expenses.' });
      CH.hbar(el.querySelector('#ch-exp-bar'), { data: cs.map(([c, v]) => ({ label: nice(c), value: v })), format: RT.money0, valueLabel: 'Amount', ranked: true, emptyText: 'No approved expenses.' });
      exportRows = [['Category', 'Status', 'Entries', 'Total'], ...rows.map((r) => [nice(r.c), r.s, r.n, ru(r.t)])];
    }

    /* ---------------------------------------------------------------- MATERIALS */
    function tStock(el) {
      const m = D.mats.items; if (!m.length) { el.innerHTML = empty('No materials yet', 'Add materials on the Products and materials page.'); return; }
      const low = m.filter((x) => x.stockState && x.stockState !== 'OK'), val = D.mats.value != null ? D.mats.value : m.reduce((a, x) => a + (+x.stockValue || 0), 0), top = [...m].sort((a, b) => (+b.stockValue || 0) - (+a.stockValue || 0)).slice(0, 10);
      el.innerHTML = `<div class="kpi-grid">${RT.kpi({ label: 'Materials', value: pad(m.length), icon: 'inventory', tone: 'primary', sub: 'Items you stock' })}${RT.kpi({ label: 'Stock value', value: money(ru(val)), icon: 'reports', tone: 'success', sub: 'At average cost' })}${RT.kpi({ label: 'Running low or out', value: pad(low.length), tone: low.length ? 'danger' : 'neutral', sub: low.length ? 'Needs buying' : 'All stocked' })}</div>
      <div class="chart-grid g-1-2">${RT.chartCard({ id: 'ch-mv', title: 'Where your stock money sits', subtitle: 'Top 10 materials by value' })}<section class="card chart-card"><header class="chart-card-head"><div><h3>What needs attention</h3><p>Share of your materials</p></div></header><div class="chart-card-body"><div class="meter"><div class="meter-top"><span>Running low or out</span><b>${pad(low.length)} of ${pad(m.length)}</b></div><div class="hbar-track"><div class="hbar-fill" style="width:${RT.pct(low.length, m.length)}%;background:var(--color-warning)"></div></div></div><a class="btn btn-secondary btn-sm" href="#/catalog/materials">Open materials</a></div></section></div>
      <div class="card"><div class="table-toolbar"><h3>All materials</h3></div><div class="table-wrap flat"><table class="table"><thead><tr><th>Material</th><th class="num">In stock</th><th>Status</th><th class="num">Value</th></tr></thead><tbody>${[...m].sort((a, b) => String(a.name).localeCompare(b.name)).map((x) => `<tr><td class="cell-primary">${E(x.name)}</td><td class="num">${fmt(x.currentQty, 2)} ${E(x.stockUnit || x.unit || '')}</td><td>${x.stockState && x.stockState !== 'OK' ? `<span class="badge badge-warning">${E(nice(x.stockState))}</span>` : '<span class="badge badge-success">OK</span>'}</td><td class="num">${money(ru(x.stockValue || 0))}</td></tr>`).join('')}</tbody></table></div></div>`;
      CH.hbar(el.querySelector('#ch-mv'), { data: top.map((x) => ({ label: x.name, value: +x.stockValue || 0, sub: fmt(x.currentQty, 2) + ' ' + (x.stockUnit || x.unit || '') })), format: RT.money0, valueLabel: 'Value', ranked: true, emptyText: 'No stock value yet.' });
      exportRows = [['Material', 'In stock', 'Unit', 'Status', 'Value'], ...m.map((x) => [x.name, x.currentQty, x.stockUnit || x.unit || '', x.stockState || '', ru(x.stockValue || 0)])];
    }

    /* ---------------------------------------------------------------- CUSTOMERS OWING */
    function tCust(el) {
      const c = D.custs.filter((x) => +x.balance > 0).sort((a, b) => b.balance - a.balance), tot = ru(c.reduce((a, x) => a + x.balance, 0)); if (!c.length) { el.innerHTML = empty('Nobody owes you', 'Customers with an unpaid balance show here.'); return; }
      const top3 = c.slice(0, 3).reduce((a, x) => a + x.balance, 0);
      el.innerHTML = `<div class="kpi-grid">${RT.kpi({ label: 'Total owed to you', value: money(tot), icon: 'sales', tone: 'danger', sub: pad(c.length) + ' customers' })}${RT.kpi({ label: 'Biggest balance', value: money(c[0].balance), tone: 'warning', sub: E(c[0].name) })}</div>
      <div class="insights"><div class="insight ${RT.pct(top3, tot) > 60 ? 'insight-warning' : 'insight-info'}">Your top 3 debtors hold <strong>${RT.fmtPct(RT.pct(top3, tot), 0)}</strong> of everything owed.</div></div>
      <div class="chart-grid">${RT.chartCard({ id: 'ch-debtors', title: 'Biggest balances', subtitle: 'Top 10 customers by amount owed' })}</div>
      <div class="card"><div class="table-toolbar"><h3>Customers who owe you</h3></div><div class="table-wrap flat"><table class="table"><thead><tr><th>#</th><th>Customer</th><th>Phone</th><th class="num">Owes</th><th>Share</th></tr></thead><tbody>${c.map((x, i) => `<tr><td>${i + 1}</td><td class="cell-primary">${E(x.name)}</td><td>${E(x.phone || '-')}</td><td class="num text-neg">${money(x.balance)}</td><td><span class="mini-bar"><span style="width:${RT.pct(x.balance, tot)}%"></span></span> <span class="text-xs text-muted">${RT.fmtPct(RT.pct(x.balance, tot), 0)}</span></td></tr>`).join('')}</tbody></table></div></div>`;
      CH.hbar(el.querySelector('#ch-debtors'), { data: c.slice(0, 10).map((x) => ({ label: x.name, value: x.balance })), format: RT.money0, valueLabel: 'Owes', ranked: true });
      exportRows = [['Customer', 'Phone', 'Owes'], ...c.map((x) => [x.name, x.phone || '', x.balance])];
    }
    await load();
  };
  V.finance = V.insights = () => { location.hash = '#/reports'; };
})();
