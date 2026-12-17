/* Water workspace, phases 7-9: production batches, finished goods, sales terminal (refill + bottled), sales history + report, customers, refill prices. */
(function () {
  const IC = window.WT.ic, C = window.WT.core, { S, V, A, Api, E, fmt, L, money, list, toast, sheet, bind, val } = C, $ = (s, r = document) => r.querySelector(s);
  const qs = () => (S.branch ? { branchId: S.branch } : {});
  const KEY = () => Api.newIdempotencyKey();
  const dt = (d) => (d ? new Date(d).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '-');
  const num = (n, d = 2) => fmt(n, d);
  const loading = (pg) => { pg.innerHTML = '<div class="wt-grid"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>'; };
  const empty = (ic, t, s) => `<div class="wt-card" style="grid-column:1/-1;text-align:center;padding:30px"><div class="wt-empty">${IC(ic, 54, 1.3)}</div><h3>${t}</h3><p class="mut">${s || ''}</p></div>`;
  const pill = (txt, cls) => `<span class="chip ${cls || ''}">${E(txt)}</span>`;
  const can = (p) => { const u = S.user || {}; const perms = u.permissions || u.perms; if (!Array.isArray(perms)) return true; return perms.includes(p) || perms.includes('*') || ['owner', 'admin'].includes(String(u.role || '').toLowerCase()); };
  const tabs = (items, cur) => `<div class="wt-tabs" data-tabs>${items.map(([k, l]) => `<button data-t="${k}" class="${k === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const kpi = (l, v, sub, c) => `<div class="wt-card" style="--c:${c}"><span>${l}</span><b>${v}</b><small>${sub || ''}</small></div>`;
  const imgOf = (p) => A.productImg(p);
  async function products() { const { data } = await Api.get('/water/products', { ...qs(), limit: 200 }); return list(data.products || data); }
  async function tanksList() { const { data } = await Api.get('/water/tanks', qs()); return list(data.tanks || data); }
  const run = async (btn, fn) => { try { if (btn) btn.disabled = true; await fn(); } catch (e) { toast.err((e.errors && e.errors.length ? e.errors.map((x) => x.message || x).join(', ') : e.message) || 'Something went wrong'); } finally { if (btn) btn.disabled = false; } };

  /* ============================ PRODUCTION (phase 7) ============================ */
  const BST = { DRAFT: ['Draft', ''], APPROVED: ['Approved', 'aq'], IN_PROGRESS: ['In progress', 'aq'], INSPECTION: ['Needs inspection', 'warn'], COMPLETED: ['Completed', 'ok'], CANCELLED: ['Cancelled', 'bad'], REVERSED: ['Reversed', 'bad'] };
  V.production = async (pg) => {
    let status = '';
    const draw = async () => {
      const { data } = await Api.get('/water/production', { ...qs(), limit: 60, ...(status && { status }) }); const q = (($('#bq', pg) || {}).value || '').trim().toLowerCase(); const items = list(data.batches || data).filter((b) => !q || JSON.stringify([b.batchNo, b.product && b.product.name, b.line, b.notes]).toLowerCase().includes(q));
      const open = items.filter((b) => ['DRAFT', 'APPROVED', 'IN_PROGRESS', 'INSPECTION'].includes(b.status)).length;
      $('#pb', pg).innerHTML = items.length ? items.map((b) => { const s = BST[b.status] || [b.status, '']; const c = b.consumption; const i = b.inspection;
        return `<div class="wt-card pb" data-id="${b.id}" style="cursor:pointer"><div style="display:flex;gap:12px;align-items:center"><div class="pbimg">${imgOf({ id: b.product.id, name: b.product.name, volumeLitres: b.product.volumeLitres })}</div><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:6px"><b>${E(b.batchNo)}</b><span>${b.offline ? pill(b.pending ? 'offline · not synced' : 'offline', 'warn') + ' ' : ''}${pill(s[0], s[1])}</span></div><div class="mut sm">${E(b.product.name)} · ${fmt(b.plannedUnits)} planned</div><div class="mut sm">${E(b.tank.name)} · ${dt(b.createdAt)}</div></div></div>
          <div class="pbstats"><span><b>${i ? fmt(i.acceptedUnits) : c ? fmt(c.startedUnits) : fmt(b.plannedUnits)}</b>${i ? 'accepted' : c ? 'started' : 'planned'}</span><span><b>${i ? fmt(i.rejectedUnits) : '-'}</b>rejected</span><span><b>${b.awaitingTransferUnits ? fmt(b.awaitingTransferUnits) : '-'}</b>to stock</span>${b.result ? `<span><b>${money(b.result.costPerAcceptedUnit)}</b>per unit</span>` : ''}</div></div>`; }).join('') : empty('factory', 'No production batches', 'Start a batch to turn clean water and packaging into bottled products.');
      pg.querySelectorAll('.pb').forEach((c) => c.onclick = () => detail(c.dataset.id));
      $('#po', pg).textContent = open;
    };
    pg.innerHTML = `<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px">${tabs([['', 'All'], ['DRAFT', 'Draft'], ['APPROVED', 'Approved'], ['IN_PROGRESS', 'In progress'], ['INSPECTION', 'Inspection'], ['COMPLETED', 'Completed']], status)}<input id="bq" type="search" placeholder="Search batch or product" style="max-width:220px"><span class="mut sm" style="flex:1"><b id="po">0</b> open batches</span><button class="wt-btn" id="nb">${IC('plus', 18, 2.4)} New batch</button></div><div class="wt-grid pbgrid" id="pb"></div>`;
    pg.querySelectorAll('[data-tabs] button').forEach((b) => b.onclick = () => { status = b.dataset.t; pg.querySelectorAll('[data-tabs] button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    $('#nb', pg).onclick = () => newBatch(draw); $('#bq', pg).oninput = () => draw(); await draw();
    const hash = location.hash.split('/')[2]; if (hash) detail(hash);
  };
  async function newBatch(done) {
    const [prods, tanks] = await Promise.all([products(), tanksList()]); const pur = tanks.filter((t) => t.kind === 'PURIFIED');
    if (!prods.length) return toast.warn('Add a product and recipe first (Products page).');
    const f = { productId: prods[0].id, units: 100, tankId: (pur[0] || {}).id || '', line: '', notes: '' }; let av = null;
    sheet('New production batch', `<div class="wt-f"><div style="grid-column:1/-1"><label>Product</label><div class="wt-pick" data-pick="productId">${prods.map((p, i) => `<button data-id="${p.id}" class="${i === 0 ? 'on' : ''}" style="min-width:150px"><div style="height:74px;display:grid;place-items:center">${imgOf(p).replace('<svg', '<svg style="height:70px;width:44px"')}</div><b>${E(p.name)}</b><small>${fmt(p.volumeLitres, 3)} L${p.hasActiveRecipe ? '' : ' · no recipe'}</small></button>`).join('')}</div></div>
      <div><label>Units to make</label><input data-k="units" inputmode="numeric" class="wt-big" value="100"></div><div><label>Take clean water from</label><select data-k="tankId">${pur.map((t) => `<option value="${t.id}">${E(t.name)} · ${L(t.availableLitres != null ? t.availableLitres : t.currentLitres)} L ready</option>`).join('')}</select></div>
      <div><label>Line / machine (optional)</label><input data-k="line" value=""></div><div><label>Notes (optional)</label><input data-k="notes" value=""></div></div><div id="avl" class="wt-sum" style="margin-top:12px"></div><button class="wt-btn wt-run" id="go">${IC('factory', 20)} Create batch</button>`, (d, close) => {
      const chk = async () => { const u = Math.round(val(f.units)); const el = $('#avl', d); if (!u || !f.productId) { el.innerHTML = '<div class="mut">Enter how many units.</div>'; return; }
        try { const { data } = await Api.get(`/water/products/${f.productId}/requirements`, { units: u, ...(f.tankId && { tankId: f.tankId }) }); const r = data.requirements || data; av = r;
          const mats = list(r.materials || []); const sh = r.shortages || []; const w = r.waterLitres != null ? r.waterLitres : r.water;
          el.innerHTML = `<h4>This batch needs</h4><div class="row"><span>Clean water</span><b>${L(w || 0)} L</b></div>${mats.map((m) => `<div class="row"><span>${E(m.name)}</span><b>${num(m.quantity || m.required, 3)} ${E(m.stockUnit || m.unit || '')}</b></div>`).join('')}${sh.length ? `<div class="warn">Short: ${sh.map((s) => E(s.name || s.message || s)).join(', ')}</div>` : '<div class="ok">Everything needed is in stock</div>'}`;
        } catch (e) { el.innerHTML = `<div class="warn">${E(e.message)}</div>`; } };
      bind(d, f, (k) => { if (['productId', 'units', 'tankId'].includes(k)) chk(); }); chk();
      $('#go', d).onclick = (e) => run(e.currentTarget, async () => { const r = await Api.post('/water/production', { productId: f.productId, plannedUnits: Math.round(val(f.units)), tankId: f.tankId, ...(f.line && { line: f.line }), ...(f.notes && { notes: f.notes }) }, { idempotencyKey: KEY() }); close(); toast.ok('Batch created'); done(); const b = (r.data.batch || {}); if (b.id) detail(b.id); });
    });
  }
  async function detail(id) {
    const { data } = await Api.get(`/water/production/${id}`); const b = data.batch; const s = BST[b.status] || [b.status, '']; const cost = b.result || (b.consumption && b.consumption.totalCost != null);
    const act = [];
    if (b.status === 'DRAFT') act.push(['approve', 'Approve', 'checkc'], ['cancel', 'Cancel', 'ban', 'bad']);
    if (b.status === 'APPROVED') act.push(['start', 'Start production', 'factory'], ['cancel', 'Cancel', 'ban', 'bad']);
    if (b.status === 'IN_PROGRESS') act.push(['record', 'Record what was used', 'flask'], ['cancel', 'Cancel', 'ban', 'bad']);
    if (b.status === 'INSPECTION') act.push(['inspect', 'Inspect and accept', 'shield'], ['reverse', 'Reverse', 'undo', 'bad']);
    if (b.status === 'COMPLETED') { if (b.awaitingTransferUnits > 0) act.push(['receive', `Move ${fmt(b.awaitingTransferUnits)} to stock`, 'box']); act.push(['reverse', 'Reverse', 'undo', 'bad']); }
    const sh = sheet(b.batchNo, `<div style="display:flex;gap:14px;align-items:center;margin-bottom:10px"><div style="width:84px;height:130px">${imgOf({ id: b.product.id, name: b.product.name, volumeLitres: b.product.volumeLitres })}</div><div style="flex:1"><h3 style="margin:0">${E(b.product.name)}</h3><div class="mut sm">${fmt(b.plannedUnits)} units · ${E(b.tank.name)}${b.line ? ' · ' + E(b.line) : ''}</div><div style="margin-top:6px">${pill(s[0], s[1])}</div></div></div>
      <div class="wt-sum" style="margin-bottom:10px"><h4>Planned</h4><div class="row"><span>Clean water</span><b>${L(b.planned.waterLitres)} L</b></div>${b.planned.materials.map((m) => `<div class="row"><span>${E(m.name)}</span><b>${num(m.quantity, 3)} ${E(m.stockUnit || '')}</b></div>`).join('')}${b.planned.estimatedCost != null ? `<div class="row"><span>Estimated cost</span><b>${money(b.planned.estimatedCost)}</b></div>` : ''}</div>
      ${b.consumption ? `<div class="wt-card" style="margin-bottom:10px"><h3 class="wt-h">${IC('flask', 18)} Used</h3><div class="row2"><span>Started</span><b>${fmt(b.consumption.startedUnits)} units</b></div><div class="row2"><span>Water</span><b>${L(b.consumption.waterLitres)} L</b></div>${b.consumption.materials.map((m) => `<div class="row2"><span>${E(m.name)}${m.unplanned ? ' (extra)' : ''}</span><b>${num(m.net, 3)} ${E(m.stockUnit || '')}</b></div>`).join('')}${b.consumption.totalCost != null ? `<div class="row2"><span>Total cost</span><b>${money(b.consumption.totalCost)}</b></div>` : ''}</div>` : ''}
      ${b.inspection ? `<div class="wt-card" style="margin-bottom:10px"><h3 class="wt-h">${IC('shield', 18)} Inspection</h3><div class="row2"><span>Accepted</span><b style="color:#20b04a">${fmt(b.inspection.acceptedUnits)}</b></div><div class="row2"><span>Rejected</span><b style="color:#ef4444">${fmt(b.inspection.rejectedUnits)} (${num(b.inspection.rejectRatePercent, 1)}%)</b></div>${b.inspection.abnormalRejectUnits ? `<div class="row2"><span>Above normal waste</span><b>${fmt(b.inspection.abnormalRejectUnits)}</b></div>` : ''}${b.result ? `<div class="row2"><span>Cost per accepted unit</span><b>${money(b.result.costPerAcceptedUnit)}</b></div>${b.result.abnormalLoss ? `<div class="row2"><span>Abnormal loss</span><b>${money(b.result.abnormalLoss)}</b></div>` : ''}` : ''}</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap" id="acts">${act.map(([k, l, ic, cl]) => `<button class="wt-btn ${cl || ''}" data-a="${k}">${IC(ic, 18)} ${l}</button>`).join('')}</div>`, (d, close) => {
      const reload = () => { close(); detail(id); if (V._pg) V.production(V._pg); };
      d.querySelectorAll('[data-a]').forEach((btn) => btn.onclick = () => run(btn, async () => {
        const a = btn.dataset.a;
        if (window.WT.hub && (a === 'approve' || a === 'start' || a === 'record')) { close(); window.WT.hub.runBatch({ batchId: id }, () => window.WT.hub.refreshProduction()); }
        else if (a === 'approve' || a === 'start') { await Api.post(`/water/production/${id}/${a}`, {}); toast.ok(a === 'approve' ? 'Approved' : 'Production started'); reload(); }
        else if (a === 'cancel' || a === 'reverse') { const why = prompt(a === 'cancel' ? 'Why is this batch cancelled?' : 'Why is this batch reversed? Water and materials go back to stock.'); if (!why || why.trim().length < 5) return; await Api.post(`/water/production/${id}/${a}`, { reason: why.trim() }); toast.ok('Done'); reload(); }
        else if (a === 'record') recordSheet(b, reload);
        else if (a === 'inspect') inspectSheet(b, reload);
        else if (a === 'receive') receiveSheet(b, reload);
      }));
    });
    return sh;
  }
  function recordSheet(b, done) {
    const f = { units: b.plannedUnits, water: '', notes: '', cost: '', costName: 'Labour' };
    sheet('Record what was used', `<p class="mut sm">Leave quantities empty to use the recipe amounts for the units you started. Only type a number when the real amount was different.</p><div class="wt-f"><div><label>Units started</label><input data-k="units" inputmode="numeric" class="wt-big" value="${f.units}"></div><div><label>Clean water used (L) - optional</label><input data-k="water" inputmode="decimal" placeholder="${L(b.planned.waterLitres)}"></div></div>
      <h4 style="margin:12px 0 6px">Materials used (optional)</h4><div class="wt-f">${b.planned.materials.map((m) => `<div><label>${E(m.name)} (${E(m.stockUnit || '')})</label><input data-m="${m.materialId}" inputmode="decimal" placeholder="${num(m.quantity, 3)}"></div>`).join('')}</div>
      <div class="wt-f" style="margin-top:8px"><div><label>Extra cost name</label><input data-k="costName" value="Labour"></div><div><label>Extra cost amount</label><input data-k="cost" inputmode="decimal" placeholder="0"></div><div style="grid-column:1/-1"><label>Notes</label><input data-k="notes"></div></div><button class="wt-btn wt-run" id="go">${IC('flask', 20)} Take water and materials from stock</button>`, (d, close) => {
      bind(d, f, () => {});
      $('#go', d).onclick = (e) => run(e.currentTarget, async () => { const mats = []; d.querySelectorAll('[data-m]').forEach((i) => { if (i.value !== '') mats.push({ materialId: i.dataset.m, used: val(i.value) }); });
        const body = { startedUnits: Math.round(val(f.units)), ...(f.water !== '' && { waterUsedLitres: val(f.water) }), ...(mats.length && { materials: mats }), ...(val(f.cost) > 0 && { directCosts: [{ name: f.costName || 'Direct cost', amount: val(f.cost) }] }), ...(f.notes && { notes: f.notes }) };
        await Api.post(`/water/production/${b.id}/record`, body, { idempotencyKey: KEY() }); close(); toast.ok('Recorded. Stock updated.'); done(); });
    });
  }
  function inspectSheet(b, done) {
    const started = (b.consumption || {}).startedUnits || b.plannedUnits; const f = { acc: started, rej: 0, why: '' }; const reqs = b.qualityRequirements || [];
    sheet('Inspect the batch', `<div class="wt-f"><div><label>Accepted units</label><input data-k="acc" inputmode="numeric" class="wt-big" value="${started}"></div><div><label>Rejected units</label><input data-k="rej" inputmode="numeric" class="wt-big" value="0"></div><div style="grid-column:1/-1" id="whyw" hidden><label>Reason for rejects</label><input data-k="why" placeholder="e.g. leaking caps"></div></div>
      ${reqs.length ? `<h4 style="margin:12px 0 6px">Quality checks</h4>${reqs.map((r, i) => `<label class="wt-row" style="cursor:pointer"><input type="checkbox" data-c="${i}" checked style="width:20px;height:20px"> <span style="flex:1">${E(r.item || r.name || r)}</span></label>`).join('')}` : ''}
      <div class="wt-sum" style="margin-top:12px"><div class="row"><span>Started</span><b>${fmt(started)}</b></div><div class="row"><span>Accepted + rejected</span><b id="tot">${fmt(started)}</b></div><div id="im"></div></div><button class="wt-btn wt-run" id="go">${IC('shield', 20)} Save inspection</button>`, (d, close) => {
      const calc = () => { const a = Math.round(val(f.acc)), r = Math.round(val(f.rej)); $('#tot', d).textContent = fmt(a + r); $('#whyw', d).hidden = r <= 0; $('#im', d).innerHTML = a + r === started ? '<div class="ok">Counts match</div>' : `<div class="warn">Accepted + rejected must equal ${fmt(started)}</div>`; }; bind(d, f, calc); calc();
      $('#go', d).onclick = (e) => run(e.currentTarget, async () => { const a = Math.round(val(f.acc)), r = Math.round(val(f.rej)); if (a + r !== started) throw new Error(`Accepted + rejected must equal ${started}`); if (r > 0 && (f.why || '').trim().length < 2) throw new Error('Say why units were rejected');
        const checklist = reqs.map((q, i) => ({ item: String(q.item || q.name || q), passed: !!($(`[data-c="${i}"]`, d) || {}).checked }));
        await Api.post(`/water/production/${b.id}/inspect`, { acceptedUnits: a, rejectedUnits: r, ...(r > 0 && { rejectReasons: [{ reason: f.why.trim(), units: r }] }), ...(checklist.length && { checklist }) }, { idempotencyKey: KEY() }); close(); toast.ok('Inspection saved'); done(); });
    });
  }
  function receiveSheet(b, done) {
    const f = { units: b.awaitingTransferUnits, location: 'SHOP_FLOOR', expiry: '' };
    sheet('Move to stock', `<p class="mut sm">${E(b.product.name)} · ${fmt(b.awaitingTransferUnits)} accepted units are waiting.</p><div class="wt-f"><div><label>Units</label><input data-k="units" inputmode="numeric" class="wt-big" value="${f.units}"></div><div><label>Put them in</label><select data-k="location"><option value="SHOP_FLOOR">Shop floor</option><option value="WAREHOUSE">Warehouse</option><option value="HOLDING">Holding</option></select></div><div><label>Best before (optional)</label><input type="date" data-k="expiry"></div></div><button class="wt-btn wt-run" id="go">${IC('box', 20)} Move to stock</button>`, (d, close) => {
      bind(d, f, () => {}); $('#go', d).onclick = (e) => run(e.currentTarget, async () => { await Api.post('/water/finished-goods/receipts', { batchId: b.id, units: Math.round(val(f.units)), location: f.location, ...(f.expiry && { expiryDate: f.expiry }) }, { idempotencyKey: KEY() }); close(); toast.ok('Units are now in stock'); done(); });
    });
  }

  /* ============================ FINISHED GOODS (phase 8) ============================ */
  const LOC = { SHOP_FLOOR: 'Shop floor', WAREHOUSE: 'Warehouse', HOLDING: 'Holding' };
  V.finished = async (pg) => {
    let view = 'stock';
    const [{ data }, prods] = await Promise.all([Api.get('/water/finished-goods/stock', qs()), products()]); const rows = list(data.products); const t = data.totals || {}; const pm = Object.fromEntries(prods.map((p) => [String(p.id), p]));
    const draw = () => {
      if (view === 'moves') return moves();
      $('#fb', pg).innerHTML = rows.length ? rows.map((r) => { const p = { ...(pm[String(r.product.id)] || {}), id: r.product.id, name: r.product.name, volumeLitres: r.product.volumeLitres }; const c = (r.cartons || []).find((x) => x.isDefault) || (r.cartons || [])[0];
        return `<div class="pr fg" data-id="${r.product.id}"><div class="im" style="height:150px">${imgOf(p)}${r.outOfStock ? '<span class="fgtag bad">Out of stock</span>' : r.lowStock ? '<span class="fgtag warn">Low</span>' : ''}</div><div class="bd"><b>${E(r.product.name)}</b><div class="fgnum"><span class="pz">${fmt(r.totalUnits)}</span><span class="mut sm">units${c ? ` · ${fmt(c.cartons)} ${E(c.name)}${c.loose ? ' + ' + c.loose : ''}` : ''}</span></div>
          <div class="fgloc">${Object.entries(LOC).map(([k, l]) => `<span class="${r.byLocation[k] ? '' : 'z'}"><i>${l}</i><b>${fmt(r.byLocation[k] || 0)}</b></span>`).join('')}</div>${r.expiredUnits ? `<div class="chip bad" style="margin-top:6px">${fmt(r.expiredUnits)} expired</div>` : r.expiringSoonUnits ? `<div class="chip warn" style="margin-top:6px">${fmt(r.expiringSoonUnits)} expiring soon</div>` : ''}${r.value != null ? `<div class="mut sm" style="margin-top:4px">Value ${money(r.value)}</div>` : ''}</div></div>`; }).join('') : empty('box', 'No finished stock yet', 'Complete a production batch, then move the accepted units to stock.');
      pg.querySelectorAll('.fg').forEach((c) => c.onclick = () => stockSheet(c.dataset.id, pm, draw));
    };
    pg.innerHTML = `<div class="wt-kpi">${kpi('Units in stock', fmt(t.units || 0), 'all locations', '#2f86ff')}${kpi('Low stock products', fmt(t.lowStockProducts || 0), 'at or below reorder level', '#ffb21f')}${kpi('Expiring soon', fmt(t.expiringSoonUnits || 0), 'within 30 days', '#e8590c')}${kpi('Expired', fmt(t.expiredUnits || 0), 'not sellable', '#f55a5a')}${t.value != null ? kpi('Stock value', money(t.value), 'at batch cost', '#2fc255') : ''}</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px">${tabs([['stock', 'Stock'], ['moves', 'Movements']], view)}<span style="flex:1"></span><button class="wt-btn sec" id="wait">${IC('factory', 18)} Waiting from production</button><button class="wt-btn" id="tr">${IC('swap', 18)} Move stock</button></div><div class="wt-grid" id="fb" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))"></div>`;
    pg.querySelectorAll('[data-tabs] button').forEach((b) => b.onclick = () => { view = b.dataset.t; pg.querySelectorAll('[data-tabs] button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    $('#tr', pg).onclick = () => transferSheet(rows, () => V.finished(pg)); $('#wait', pg).onclick = () => waiting(() => V.finished(pg)); draw();
    async function moves() { const { data: m } = await Api.get('/water/finished-goods/movements', { ...qs(), limit: 60 }); const items = list(m.movements || m);
      $('#fb', pg).style.display = 'block'; $('#fb', pg).innerHTML = items.length ? `<div class="wt-card">${items.map((x) => { const inn = (x.direction || (x.units > 0 ? 'IN' : 'OUT')) === 'IN' || x.units > 0 && !x.direction; return `<div class="wt-row"><span class="wt-mvic ${inn ? 'in' : 'out'}">${IC(inn ? 'box' : 'truck', 20)}</span><div style="flex:1"><b>${E(x.productName || (x.product && x.product.name) || 'Product')}</b> ${pill(String(x.type || '').replace(/_/g, ' ').toLowerCase(), inn ? 'ok' : 'warn')}<div class="mut sm">${E(LOC[x.location] || x.location || '')}${x.batchNo ? ' · ' + E(x.batchNo) : ''} · ${dt(x.occurredAt || x.createdAt)}</div></div><b style="color:${inn ? '#20b04a' : '#ef4444'}">${inn ? '+' : '-'}${fmt(Math.abs(x.units || x.qtyUnits || 0))}</b></div>`; }).join('')}</div>` : '<p class="mut">No movements yet.</p>'; }
  };
  async function waiting(done) {
    const { data } = await Api.get('/water/production', { ...qs(), status: 'COMPLETED', limit: 50 }); const items = list(data.batches || data).filter((b) => b.awaitingTransferUnits > 0);
    sheet('Waiting from production', items.length ? items.map((b) => `<div class="wt-row"><div style="flex:1"><b>${E(b.batchNo)}</b><div class="mut sm">${E(b.product.name)}</div></div><b>${fmt(b.awaitingTransferUnits)}</b><button class="wt-btn sec" data-b="${b.id}">Move</button></div>`).join('') : '<p class="mut">Nothing is waiting. All accepted units are in stock.</p>', (d, close) => d.querySelectorAll('[data-b]').forEach((x) => x.onclick = () => { const b = items.find((i) => i.id === x.dataset.b); close(); receiveSheet(b, done); }));
  }
  function transferSheet(rows, done, pre) {
    const f = { productId: pre || (rows[0] && rows[0].product.id), from: 'WAREHOUSE', to: 'SHOP_FLOOR', units: '', cartons: '' };
    sheet('Move stock between places', `<div class="wt-f"><div style="grid-column:1/-1"><label>Product</label><select data-k="productId">${rows.map((r) => `<option value="${r.product.id}" ${r.product.id === f.productId ? 'selected' : ''}>${E(r.product.name)}</option>`).join('')}</select></div><div><label>From</label><select data-k="from">${Object.entries(LOC).map(([k, l]) => `<option value="${k}" ${k === f.from ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div><label>To</label><select data-k="to">${Object.entries(LOC).map(([k, l]) => `<option value="${k}" ${k === f.to ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div><label>Cartons</label><input data-k="cartons" inputmode="numeric"></div><div><label>Single units</label><input data-k="units" inputmode="numeric"></div></div><button class="wt-btn wt-run" id="go">${IC('swap', 20)} Move</button>`, (d, close) => {
      bind(d, f, () => {}); $('#go', d).onclick = (e) => run(e.currentTarget, async () => { const u = Math.round(val(f.units)), c = Math.round(val(f.cartons)); if (!u && !c) throw new Error('Enter cartons or units'); if (f.from === f.to) throw new Error('Choose two different places');
        await Api.post('/water/finished-goods/transfers', { productId: f.productId, fromLocation: f.from, toLocation: f.to, ...(u && { units: u }), ...(c && { cartons: c }) }, { idempotencyKey: KEY() }); close(); toast.ok('Stock moved'); done(); });
    });
  }
  async function stockSheet(pid, pm, done) {
    const { data } = await Api.get(`/water/finished-goods/stock/${pid}`); const lots = data.lots || []; const p = pm[String(pid)] || { id: pid, name: data.product.name };
    sheet(data.product.name, `<div style="display:flex;gap:14px;align-items:center"><div style="width:90px;height:140px">${imgOf(p)}</div><div><div class="pz" style="font-size:32px;font-weight:800">${fmt(data.totalUnits)}</div><div class="mut">units in stock</div></div></div><h4 style="margin:12px 0 4px">Batches (oldest first)</h4>${lots.length ? lots.map((l) => `<div class="wt-row"><div style="flex:1"><b>${E(l.batchNo)}</b><div class="mut sm">${E(LOC[l.location] || l.location)} · made ${dt(l.producedAt)}${l.expiryDate ? ' · best before ' + new Date(l.expiryDate).toLocaleDateString() : ''}</div></div>${l.expired ? pill('expired', 'bad') : ''}<b>${fmt(l.units)}</b></div>`).join('') : '<p class="mut">No units.</p>'}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="wt-btn sec" data-a="adj">${IC('scale', 18)} Damage / return / adjust</button><button class="wt-btn sec" data-a="cnt">${IC('ruler', 18)} Count stock</button></div>`, (d, close) => {
      d.querySelector('[data-a="adj"]').onclick = () => { close(); adjSheet(pid, data.product.name, done); }; d.querySelector('[data-a="cnt"]').onclick = () => { close(); countSheet(pid, data.product.name, done); };
    });
  }
  function adjSheet(pid, name, done) {
    const f = { location: 'SHOP_FLOOR', category: 'DAMAGE', units: '', reason: '' };
    sheet('Adjust stock: ' + name, `<div class="wt-f"><div><label>Where</label><select data-k="location">${Object.entries(LOC).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div><div><label>Reason type</label><select data-k="category"><option value="DAMAGE">Damaged</option><option value="EXPIRED">Expired</option><option value="OTHER_ISSUE">Other loss</option><option value="CUSTOMER_RETURN">Customer return</option><option value="FOUND">Found extra</option></select></div><div><label>Units</label><input data-k="units" inputmode="numeric" class="wt-big"></div><div style="grid-column:1/-1"><label>Explain (min 5 letters)</label><input data-k="reason"></div></div><button class="wt-btn wt-run" id="go">${IC('scale', 20)} Save adjustment</button>`, (d, close) => {
      bind(d, f, () => {}); $('#go', d).onclick = (e) => run(e.currentTarget, async () => { await Api.post('/water/finished-goods/adjustments', { productId: pid, location: f.location, category: f.category, units: Math.round(val(f.units)), reason: f.reason.trim() }, { idempotencyKey: KEY() }); close(); toast.ok('Adjustment saved'); done(); });
    });
  }
  function countSheet(pid, name, done) {
    const f = { location: 'SHOP_FLOOR', counted: '', note: '' };
    sheet('Count stock: ' + name, `<p class="mut sm">Count what is really on the shelf. The system never changes stock by itself; a manager decides what to do with any difference.</p><div class="wt-f"><div><label>Where</label><select data-k="location">${Object.entries(LOC).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div><div><label>Units counted</label><input data-k="counted" inputmode="numeric" class="wt-big"></div></div><button class="wt-btn wt-run" id="go">${IC('ruler', 20)} Save count</button>`, (d, close) => {
      bind(d, f, () => {}); $('#go', d).onclick = (e) => run(e.currentTarget, async () => { const { data } = await Api.post('/water/finished-goods/counts', { productId: pid, location: f.location, countedUnits: Math.round(val(f.counted)) }); close(); const c = data.count || data.doc || {}; toast.ok(c.status === 'MATCHED' ? 'Count matches the system' : 'Difference found. A manager can resolve it.'); done(); });
    });
  }

  window.WT.ops = { tabs, kpi, pill, empty, run, dt, num, KEY, qs, products, imgOf, loading };
})();