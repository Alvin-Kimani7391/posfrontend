/* Water bottling & refilling workspace: shell, routing, live plant floor and the receive / transfer / purify / quality workflows. */
(function () {
  const { Api, UI, Storage } = window, A = (window.WT = window.WT || {}).art, IC = (window.WT.ic || ((n) => '')), E = A.esc, fmt = A.fmt, $ = (s, r = document) => r.querySelector(s);
  const S = { user: Storage.getUser(), branch: null, profile: null, settings: null, dash: null, lines: [], timer: null };
  const L = (n) => fmt(n, Math.abs(n) < 100 && n % 1 ? 1 : 0);
  const money = (n) => (UI.formatMoney ? UI.formatMoney(n || 0) : fmt(n || 0, 2));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const list = (d) => Array.isArray(d) ? d : (d && (d.items || Object.values(d).find(Array.isArray))) || [];
  const toast = { ok: (m) => UI.toast.success(m), err: (m) => UI.toast.error(m), warn: (m) => UI.toast.warning(m) };
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const V = {}, NAV = [['sep', '', 'Operations'], ['plant', 'tank', 'Plant floor'], ['quality', 'shield', 'Quality release'], ['sep', '', 'Production'], ['catalog', 'bottle', 'Products & recipes'], ['production', 'factory', 'Bottling'], ['finished', 'box', 'Finished goods'], ['stock', 'swap', 'Stock movements'], ['sep', '', 'Sales'], ['sell', 'pos', 'Sales'], ['customers', 'users', 'Customers'], ['refills', 'faucet', 'Refill prices'], ['sep', '', 'Money'], ['reports', 'trendup', 'Reports'], ['expenses', 'tag', 'Expenses'], ['payables', 'truck', 'Suppliers'], ['closing', 'flag', 'Daily closing'], ['sep', '', 'Business'], ['x_staff', 'users', 'Staff'], ['x_access', 'lock', 'Access control'], ['x_billing', 'receipt', 'Billing'], ['x_notify', 'alert', 'Notifications'], ['x_sms', 'tag', 'SMS and alerts'], ['x_tickets', 'flag', 'Support tickets'], ['x_bset', 'cog', 'Business settings'], ['sep', '', 'Manage'], ['activity', 'history', 'Activity'], ['settings', 'sliders', 'Settings']];

  /** Small modal sheet used by pages (products, settings...). */
  function sheet(title, html, onMount) {
    const d = document.createElement('div'); d.className = 'wt-sheet'; d.innerHTML = `<div><h3>${E(title)}<button aria-label="Close">${IC('x', 16, 2.2)}</button></h3>${html}</div>`;
    const close = () => d.remove(); d.onclick = (e) => { if (e.target === d) close(); }; $('button', d).onclick = close; document.body.appendChild(d); if (onMount) onMount(d, close); return { el: d, close };
  }
  /** Reads every [data-k] input inside `el` into an object; `pick` buttons/chips write into it too. */
  function bind(el, f, on) {
    el.querySelectorAll('[data-k]').forEach((i) => { const h = () => { f[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value; on(i.dataset.k); }; i.addEventListener('input', h); i.addEventListener('change', h); });
    el.querySelectorAll('[data-pick] button').forEach((b) => b.onclick = () => { const k = b.parentElement.dataset.pick; f[k] = b.dataset.id; b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); on(k, true); });
    el.querySelectorAll('[data-set]').forEach((b) => b.onclick = () => { const i = el.querySelector(`[data-k="${b.dataset.set}"]`); i.value = b.dataset.val; f[b.dataset.set] = b.dataset.val; on(b.dataset.set); });
  }
  const val = (n) => (n === '' || n == null ? 0 : +n || 0);

  /* ======================= boot + shell ======================= */
  async function boot() {
    if (!Storage.isAuthenticated()) { location.href = '../login.html'; return; }
    try { const { data } = await Api.get('/business/profile'); S.profile = data.profile; } catch (e) { /* keep */ }
    S.branch = Storage.getActiveBranchId() || (S.user && (S.user.branchId || (S.user.branchIds || [])[0]));
    if (!S.branch) { try { const { data } = await Api.get('/branches'); const b = list(data.branches || data)[0]; S.branch = b && b._id; Storage.setActiveBranchId(S.branch); } catch (e) { /* ignore */ } }
    /* make sure every page module is loaded even if index.html is an older copy (no stale-cache problems) */
    for (const [f, ok] of [['js/wt-ops.js', () => window.WT.ops], ['js/wt-sales.js', () => V.sell], ['js/wt-extra.js', () => V.recipes], ['js/wt-hub.js', () => V.catalog], ['js/wt-v2.js', () => window.WT._v2], ['js/wt-reports.js', () => window.WT._rep2], ['js/wt-more.js', () => V.stock], ['js/wt-pwa.js', () => window.WTPWA], ['js/wt-hold.js', () => window.WT.hold], ['js/wt-offline.js', () => window.WTOffline]]) {
      if (ok()) continue; await new Promise((res) => { const s = document.createElement('script'); s.src = f + '?v=' + Date.now(); s.onload = s.onerror = res; document.head.appendChild(s); });
    }
    shell(); window.addEventListener('hashchange', route);
    try { const { data } = await Api.get('/water/settings'); S.settings = data.settings; } catch (e) { /* no permission yet */ }
    try { const { data } = await Api.get('/water/setup/status'); S.setup = data; if (!data.completed && !data.tanks.raw && !data.tanks.purified && location.hash !== '#/setup') { location.hash = '#/setup'; return; } } catch (e) { /* ignore */ }
    route();
  }
  function shell() {
    $('#app').innerHTML = `<aside class="wt-rail"><div class="wt-brand">${A.drop()}<div>${E((S.profile && S.profile.name) || 'Water plant')}<small>Bottling & refilling</small></div></div>
      <nav class="wt-nav">${NAV.map(([id, ic, l]) => id === 'sep' ? `<div class="sep">${l}</div>` : `<a href="#/${id}" data-id="${id}"><i>${IC(ic, 20)}</i><span>${l}</span>${id === 'quality' ? '<em class="bdg" id="qb" hidden></em>' : ''}</a>`).join('')}</nav>
      <div class="wt-foot"><b>${E(S.user && S.user.name || '')}</b><br><small>${E(S.user && S.user.role || '')}</small><br><a href="../dashboard.html">POS</a><a id="out">Sign out</a></div></aside>
      <main class="wt-main"><div class="wt-top"><h1 id="ttl"></h1><span class="wt-live" id="upd">Live</span></div><div class="wt-pg" id="pg"></div></main>`;
    $('#out').onclick = () => { Storage.clearSession(); location.href = '../login.html'; };
  }
  function route() {
    clearInterval(S.timer); const AL = { finance: 'reports', insights: 'reports' }; let id = (location.hash || '#/plant').split('/')[1] || 'plant'; if (AL[id]) { id = AL[id]; try { history.replaceState(null, '', '#/' + id); } catch (e) { /* ignore */ } } const fn = V[id] || V.plant, pg = $('#pg');
    document.querySelectorAll('.wt-nav a').forEach((a) => a.classList.toggle('on', a.dataset.id === id));
    $('#ttl').textContent = (NAV.find((n) => n[0] === id) || [, , id === 'setup' ? 'Set up your plant' : 'Plant floor'])[2];
    pg.innerHTML = '<div class="wt-grid"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>';
    Promise.resolve(fn(pg)).catch((e) => { pg.innerHTML = `<div class="wt-card"><h3>Could not load</h3><p class="mut">${E(e.message || e)}</p><button class="wt-btn" onclick="location.reload()">Try again</button></div>`; });
  }
  const setBadge = (n) => { const b = $('#qb'); if (b) { b.hidden = !n; b.textContent = n; } };

  /* ======================= plant floor ======================= */
  const P = { tanks: [], sel: null, mode: null, busy: false, sig: '', L: null, box: null, done: null };
  const tankById = (id) => P.tanks.find((t) => String(t.id) === String(id));
  async function loadDash() {
    const { data } = await Api.get('/water/dashboard', { period: 'today', ...(S.branch ? { branchId: S.branch } : {}) });
    S.dash = data; P.tanks = data.tanks || []; setBadge((data.stats || {}).qcPendingBatches || 0); return data;
  }
  const kpiHtml = (d) => { const t = d.totals || {}, s = d.stats || {}; const c = (l, id, v, sub, col) => `<div class="wt-card" style="--c:${col}"><span>${l}</span><b id="k-${id}" data-v="${v}">${L(v)}</b><small>${sub}</small></div>`;
    return c('Untreated water (L)', 'raw', t.rawLitres || 0, `of ${L(t.rawCapacityLitres || 0)} L capacity`, '#7b8aa0') + c('Clean water ready (L)', 'pur', t.purifiedAvailableLitres || 0, `of ${L(t.purifiedCapacityLitres || 0)} L capacity`, '#2f86ff')
      + c('On quality hold (L)', 'held', t.purifiedHeldLitres || 0, `${s.qcPendingBatches || 0} batch(es) waiting`, '#ffb21f') + c('Purified today (L)', 'today', s.purifiedLitres || 0, `${s.purificationBatches || 0} batches · yield ${fmt(s.purificationYieldPercent || 0, 1)}%`, '#2fc255') + c('Water lost today (L)', 'loss', s.waterLossLitres || 0, 'delivery + purification', '#ef4444'); };
  const alertsHtml = (d) => (d.alerts || []).slice(0, 4).map((a) => `<span class="chip ${a.severity === 'critical' ? 'bad' : a.severity === 'warning' ? 'warn' : 'aq'}">${E(a.message)}</span>`).join(' ');

  V.plant = async (pg) => {
    const d = await loadDash();
    if (!P.tanks.length) { pg.innerHTML = `<div class="wt-card"><h3>No tanks yet</h3><p class="mut">Set up your tanks to see the live plant.</p><a class="wt-btn" href="#/setup">Set up plant</a></div>`; return; }
    pg.innerHTML = `<button type="button" class="wt-btn sec wt-statbtn" id="stb" hidden></button><div class="wt-kpi" id="kpi">${kpiHtml(d)}</div><div id="alr" style="margin-bottom:10px;display:flex;gap:6px;flex-wrap:wrap">${alertsHtml(d)}</div>
      <div class="wt-scene" id="scene"></div>
      <div class="wt-dock">${[['receive', 'truck', 'Receive water', 'Tanker delivery in'], ['transfer', 'swap', 'Transfer', 'Move between tanks'], ['purify', 'flask', 'Purify', 'Raw to clean water'], ['quality', 'shield', 'Quality release', 'Test & release batches']].map(([id, ic, t, s]) => `<button class="wt-act" data-m="${id}"><span class="ic">${IC(ic, 24, 1.7)}</span><span><b>${t}</b><small>${s}</small></span>${id === 'quality' && (d.stats || {}).qcPendingBatches ? `<em class="bdg">${d.stats.qcPendingBatches}</em>` : ''}</button>`).join('')}</div><div id="panel"></div>`;
    $('#stb').onclick = () => { P.stats = !P.stats; showStats(); };
    P.box = $('#scene'); P.sig = ''; drawScene(true);
    pg.querySelectorAll('.wt-act').forEach((b) => b.onclick = () => openPanel(P.mode === b.dataset.m ? null : b.dataset.m));
    openPanel(P.mode);
    S.timer = setInterval(() => { if (!document.hidden && !P.busy) refresh(); }, 8000);
  };
  function drawScene(force) {
    const sig = P.tanks.map((t) => t.id + t.kind + t.capacityLitres).join('|');
    if (force || sig !== P.sig) {
      P.sig = sig; const s = A.scene(P.tanks); P.L = s.L; P.box.innerHTML = `<div class="wt-legend"><span>Untreated</span><span>${IC('arrow', 13, 2.4)} Purifier ${IC('arrow', 13, 2.4)}</span><span>Clean</span></div><div class="wt-scene-in">${s.html}</div>`;
      P.box.querySelectorAll('.tk').forEach((g) => g.onclick = () => { P.sel = g.dataset.id; markSel(); openPanel('tank'); });
      P.box.classList.toggle('sceneoff', !P.tanks.some((t) => t.kind !== 'RAW' && t.currentLitres > 0)); markSel();
    } else P.tanks.forEach((t) => A.updateTank(P.box, t, 1400));
  }
  function markSel(ids) { const set = new Set((ids || [P.sel]).filter(Boolean).map(String)); P.box.querySelectorAll('.tk').forEach((g) => g.classList.toggle('sel', set.has(g.dataset.id))); }
  async function refresh(quick) {
    try { const d = await loadDash(); const k = $('#kpi'); if (k) { const old = {}; k.querySelectorAll('b').forEach((b) => old[b.id] = b); k.innerHTML = kpiHtml(d); k.querySelectorAll('b').forEach((b) => { const o = old[b.id]; b._v = +(o && o.dataset.v || 0); b.textContent = L(b._v); A.countTo(b, +b.dataset.v, 900, L); }); }
      const a = $('#alr'); if (a) a.innerHTML = alertsHtml(d); drawScene(); const u = $('#upd'); if (u) u.textContent = 'Live · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { if (!quick) { const u = $('#upd'); if (u) u.textContent = 'Reconnecting…'; } }
  }
  /** Shows what a tank WOULD hold: used for live previews while typing and for the running animation. */
  const proj = (t, delta, heldDelta) => { const cur = Math.max(0, Math.min(t.capacityLitres, t.currentLitres + delta)); return { ...t, currentLitres: cur, percentFull: t.capacityLitres ? cur / t.capacityLitres * 100 : 0, heldLitres: Math.max(0, (t.heldLitres || 0) + (heldDelta || 0)) }; };
  const ghost = (pairs, ms) => P.tanks.forEach((t) => { const p = pairs.find((x) => String(x[0]) === String(t.id)); A.updateTank(P.box, p ? proj(t, p[1], p[2]) : t, ms == null ? 500 : ms); });
  const unghost = () => P.tanks.forEach((t) => A.updateTank(P.box, t, 700));
  /** Phone: the figures always stay. Laptop: they fold away while a tank or task is open, with a button to bring them back. */
  const wide = matchMedia('(min-width:861px)');
  function showStats() {
    const k = $('#kpi'), al = $('#alr'), b = $('#stb'), busyPanel = !!P.mode && wide.matches, show = !busyPanel || !!P.stats;
    if (k) k.style.display = show ? '' : 'none'; if (al) al.style.display = show ? 'flex' : 'none';
    if (b) { b.hidden = !busyPanel; b.textContent = P.stats ? 'Hide stats' : 'Show stats'; }
  }
  wide.addEventListener('change', showStats);
  function openPanel(mode) {
    P.mode = mode; document.querySelectorAll('.wt-act').forEach((b) => b.classList.toggle('on', b.dataset.m === mode)); const el = $('#panel'); if (!el) return; A.stopFlow(); unghost();
    const compact = !!mode; P.box.classList.toggle('compact', compact); showStats();
    if (!mode) { el.innerHTML = ''; markSel(); return; }
    ({ receive, transfer, purify, quality: (e) => renderQuality(e, true), tank: tankPanel })[mode](el); window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  const pick = (name, items, sel) => `<div class="wt-pick" data-pick="${name}">${items.map((t) => `<button type="button" data-id="${t.id}" class="${String(t.id) === String(sel) ? 'on' : ''}"><b>${E(t.name)}</b><small>${L(t.currentLitres)} L · ${fmt(t.percentFull)}%</small></button>`).join('')}</div>`;
  const sumRows = (rows) => rows.map(([k, v]) => `<div class="row"><span>${k}</span><b>${v}</b></div>`).join('');
  const doneBanner = () => { const m = P.done; P.done = null; return m ? `<div class="wt-done" style="margin-bottom:12px"><span class="wt-doneic">${IC('checkc', 26, 2)}</span><div>${m}</div></div>` : ''; };
  const noTank = (m) => `<div class="wt-card"><p>${m}</p><a class="wt-btn" href="#/settings">Open settings</a></div>`;

  /** Status banner pinned on top of the plant scene: shows what is happening, a progress bar, then "Done". */
  function runBar() { let b = $('#wt-run', P.box); if (!b) { P.box.insertAdjacentHTML('afterbegin', '<div class="wt-runbar" id="wt-run" hidden><span class="ico"></span><div class="tx"><b></b><small></small></div><div class="pg"><i></i></div></div>'); b = $('#wt-run', P.box); } return b; }
  function setRun(state, title, sub, pct) { const b = runBar(); clearTimeout(b._t); b.hidden = false; b.className = 'wt-runbar ' + state; $('b', b).textContent = title; $('small', b).textContent = sub || ''; $('.pg i', b).style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
    $('.ico', b).innerHTML = state === 'done' ? IC('checkc', 30, 2.2) : state === 'err' ? IC('x', 28, 2.4) : '<span class="wt-spin"></span>'; if (state !== 'run') b._t = setTimeout(() => { b.hidden = true; }, state === 'done' ? 6000 : 7000); }
  const toScene = () => { try { P.box.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { window.scrollTo({ top: 0, behavior: 'smooth' }); } };

  /** Plays the water movement on the real plant: page scrolls up to the plant, pipes flow, tanks change level, purifier works, then "Done". Resolves when the POST AND the animation are both done. */
  async function play({ path, raw, ms, levels, purify, truck, post, title, doneText }) {
    P.busy = true; const btn = $('.wt-run'); if (btn) btn.disabled = true; toScene();
    setRun('run', title || 'Working...', 'Starting...', 2);
    A.flow(P.L, path, raw); if (truck) A.truck('driving'); if (purify) A.purifier(true, 0, 'Starting...');
    ghost(levels, ms);
    const stages = purify ? ['Sediment filter', 'Carbon filter', 'Reverse osmosis', 'UV sterilising'] : truck ? ['Truck arriving', 'Connecting the hose', 'Pumping water in', 'Finishing up'] : ['Opening the valve', 'Moving the water', 'Moving the water', 'Finishing up']; const t0 = performance.now();
    const anim = new Promise((res) => { const step = (t) => { const k = Math.min(1, (t - t0) / ms), st = stages[Math.min(3, Math.floor(k * 4))]; if (purify) A.purifier(true, k * 100, st); setRun('run', title || 'Working...', st + '...', k * 96); k < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
    const [r] = await Promise.allSettled([post(), anim]); A.stopFlow(); if (truck) A.truck('in'); if (purify) A.purifier(false, r.status === 'fulfilled' ? 100 : 0, r.status === 'fulfilled' ? 'Done' : 'Stopped');
    P.busy = false; if (r.status === 'rejected') { setRun('err', 'Stopped', r.reason.message || 'Could not complete', 0); unghost(); await refresh(true); toast.err(r.reason.message || 'Could not complete'); return null; }
    setRun('done', 'Done', doneText || 'Saved', 100); await refresh(true); setTimeout(() => A.purifier(false, 0, 'Ready'), 2500); return r.value;
  }
  const runMs = (l) => Math.max(2400, Math.min(6000, 1800 + l / 6));

  /* ---------- receive ---------- */
  function receive(el) {
    const raws = P.tanks.filter((t) => t.kind === 'RAW'); if (!raws.length) { el.innerHTML = noTank('Add a raw (untreated) water tank first.'); return; }
    const f = { tank: raws.find((t) => t.id === P.sel) ? P.sel : raws[0].id, del: '', loss: '', reason: '', sup: '', inv: '', cost: '', tr: '', notes: '' };
    const dl = (S.settings && S.settings.deliveryLoss) || {};
    el.innerHTML = `${doneBanner()}<div class="wt-steps"><span class="on">1 · Which tank</span><span class="on">2 · How much arrived</span><span>3 · Pump in</span></div><div class="wt-wf"><div class="wt-card"><div class="wt-f" style="grid-template-columns:1fr">
      <div><label>Pump into tank</label>${pick('tank', raws, f.tank)}</div>
      <div class="wt-f"><div><label>Litres delivered</label><input class="wt-big" data-k="del" inputmode="decimal" placeholder="0"><div class="wt-chips">${[1000, 5000, 10000].map((n) => `<button type="button" data-set="del" data-val="${n}">${fmt(n)}</button>`).join('')}</div></div>
      <div><label>Lost on the way (L)</label><input class="wt-big" data-k="loss" inputmode="decimal" placeholder="0"></div></div>
      <div class="wt-f"><div><label>Supplier</label><input data-k="sup" list="wt-suplist" autocomplete="off" placeholder="Pick a saved supplier or type a new one"></div><div><label>Invoice no.</label><input data-k="inv"></div><div><label>Water cost</label><input data-k="cost" inputmode="decimal" placeholder="0"></div><div><label>Transport cost</label><input data-k="tr" inputmode="decimal" placeholder="0"></div></div>
      <div id="lr" hidden><label>Reason for the loss</label><input data-k="reason" placeholder="Spillage, leaking hose, short delivery…"></div></div></div>
      <div class="wt-sum"><h4>Delivery summary</h4><div id="sm"></div><button class="wt-btn aq wt-run" id="go">${IC('truck', 20)} Receive & pump in</button></div></div>`;
    const calc = () => { const t = tankById(f.tank), d = val(f.del), l = val(f.loss), acc = Math.max(0, d - l), after = t.currentLitres + acc, cost = val(f.cost) + val(f.tr); const allowed = dl.enforced && dl.perDeliveryLitres ? d * dl.allowanceLitres / dl.perDeliveryLitres : null;
      let w = ''; if (l > d) w += `<div class="warn">Loss is more than the delivered litres.</div>`; if (acc > t.freeLitres + 0.001) w += `<div class="warn">${E(t.name)} has only ${L(t.freeLitres)} L free.</div>`; if (allowed != null && l > allowed + 0.001) w += `<div class="warn">Loss is above the allowed ${L(allowed)} L — a reason is needed.</div>`;
      el.querySelector('#lr').hidden = !(l > 0); $('#sm', el).innerHTML = sumRows([['Usable water', L(acc) + ' L'], [E(t.name) + ' after', L(Math.min(after, t.capacityLitres)) + ' L (' + fmt(Math.min(100, after / t.capacityLitres * 100)) + '%)'], ['Cost per usable litre', acc ? money(cost / acc) : '—']]) + w;
      $('#go', el).disabled = !(d > 0 && acc > 0 && l <= d && acc <= t.freeLitres + 0.001); ghost([[t.id, acc]]); markSel([t.id]); const pth = A.path.receive(P.L, t.id); if (acc > 0 && pth) A.flow(P.L, pth, true); else A.stopFlow(); };
    bind(el, f, calc); calc();
    $('#go', el).onclick = async () => { const t = tankById(f.tank), d = val(f.del), l = val(f.loss), acc = d - l; const body = { tankId: t.id, deliveredLitres: d, deliveryLossLitres: l, purchaseCost: val(f.cost), transportCost: val(f.tr), ...(f.sup && { supplierName: f.sup }), ...(f.inv && { invoiceNo: f.inv }), ...(f.reason && { lossReason: f.reason }), ...(f.notes && { notes: f.notes }) };
      const r = await play({ path: A.path.receive(P.L, t.id), raw: true, ms: runMs(acc), levels: [[t.id, acc]], truck: true, title: 'Receiving water', doneText: L(acc) + ' L pumped into ' + t.name, post: () => Api.post('/water/receipts', body, { idempotencyKey: Api.newIdempotencyKey() }) });
      if (r && f.sup && window.WT.supEnsure) window.WT.supEnsure(f.sup); if (r) { P.done = `<b>${L(acc)} L received</b> into ${E(t.name)}.`; receive(el); } else calc(); };
  }

  /* ---------- transfer ---------- */
  function transfer(el) {
    const first = tankById(P.sel) || P.tanks.find((t) => t.currentLitres > 0) || P.tanks[0]; const f = { from: first.id, to: '', lit: '' };
    const sameKind = () => P.tanks.filter((t) => t.kind === tankById(f.from).kind && t.id !== f.from);
    f.to = (sameKind()[0] || {}).id || '';
    const render = () => { el.innerHTML = `${doneBanner()}<div class="wt-steps"><span class="on">1 · From</span><span class="on">2 · To</span><span class="on">3 · How much</span></div><div class="wt-wf"><div class="wt-card"><div class="wt-f" style="grid-template-columns:1fr">
      <div><label>Take water from</label>${pick('from', P.tanks.filter((t) => t.availableLitres > 0 || t.id === f.from), f.from)}</div>
      <div><label>Put it into (same type of tank)</label>${sameKind().length ? pick('to', sameKind(), f.to) : '<p class="mut">No other tank of this type. Add one in Settings.</p>'}</div>
      <div><label>Litres to move</label><input class="wt-big" data-k="lit" inputmode="decimal" placeholder="0" value="${E(f.lit)}"><input type="range" id="rg" min="0" max="100" value="0" style="margin-top:8px"><div class="wt-chips">${[25, 50, 75, 100].map((p) => `<button type="button" data-p="${p}">${p}%</button>`).join('')}</div></div>
      <div><label>Note (optional)</label><input data-k="note" placeholder="Why are you moving this water?"></div></div></div>
      <div class="wt-sum"><h4>Transfer summary</h4><div id="sm"></div><button class="wt-btn aq wt-run" id="go">${IC('swap', 20)} Start transfer</button></div></div>`;
      bind(el, f, (k, re) => { if (k === 'from' && re) { f.to = (sameKind()[0] || {}).id || ''; f.lit = ''; render(); return; } calc(); });
      const max = () => { const a = tankById(f.from), b = tankById(f.to); return Math.max(0, Math.min(a.availableLitres, b ? b.freeLitres : 0)); };
      el.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => { const v = Math.floor(max() * (+b.dataset.p) / 100 * 1000) / 1000; $('[data-k="lit"]', el).value = v; f.lit = v; calc(); });
      $('#rg', el).oninput = (e) => { const v = Math.floor(max() * e.target.value / 100 * 10) / 10; $('[data-k="lit"]', el).value = v; f.lit = v; calc(true); }; calc(); $('#go', el).onclick = () => run(); };
    const calc = (fromSlider) => { const a = tankById(f.from), b = tankById(f.to), n = val(f.lit); if (!b) { $('#sm', el).innerHTML = ''; $('#go', el).disabled = true; return; }
      const mx = Math.max(0, Math.min(a.availableLitres, b.freeLitres)); if (!fromSlider) $('#rg', el).value = mx ? Math.min(100, n / mx * 100) : 0;
      let w = ''; if (n > a.availableLitres + 0.001) w += `<div class="warn">${E(a.name)} only has ${L(a.availableLitres)} L available${a.heldLitres ? ' (' + L(a.heldLitres) + ' L is on quality hold)' : ''}.</div>`; if (n > b.freeLitres + 0.001) w += `<div class="warn">${E(b.name)} has only ${L(b.freeLitres)} L free.</div>`;
      $('#sm', el).innerHTML = sumRows([[E(a.name) + ' after', L(Math.max(0, a.currentLitres - n)) + ' L'], [E(b.name) + ' after', L(Math.min(b.capacityLitres, b.currentLitres + n)) + ' L']]) + w;
      $('#go', el).disabled = !(n > 0 && n <= a.availableLitres + 0.001 && n <= b.freeLitres + 0.001); ghost([[a.id, -n], [b.id, n]]); markSel([a.id, b.id]); const p = A.path.transfer(P.L, a.id, b.id); if (n > 0 && p) A.flow(P.L, p, a.kind === 'RAW'); else A.stopFlow(); };
    const run = async () => { const a = tankById(f.from), b = tankById(f.to), n = val(f.lit);
      const r = await play({ path: A.path.transfer(P.L, a.id, b.id), raw: a.kind === 'RAW', ms: runMs(n), levels: [[a.id, -n], [b.id, n]], title: 'Transferring water', doneText: L(n) + ' L moved from ' + a.name + ' to ' + b.name, post: () => Api.post('/water/transfers', { fromTankId: a.id, toTankId: b.id, litres: n, ...(f.note && { note: f.note }) }, { idempotencyKey: Api.newIdempotencyKey() }) });
      if (r) { P.done = `<b>${L(n)} L moved</b> from ${E(a.name)} to ${E(b.name)}.`; f.lit = ''; render(); } };
    render();
  }

  /* ---------- purify ---------- */
  async function purify(el) {
    const raws = P.tanks.filter((t) => t.kind === 'RAW'), purs = P.tanks.filter((t) => t.kind === 'PURIFIED'); if (!raws.length || !purs.length) { el.innerHTML = noTank('You need a raw tank and a purified tank to purify water.'); return; }
    if (!S.lines.length) { try { const { data } = await Api.get('/water/purification-lines', { ...(S.branch ? { branchId: S.branch } : {}), status: 'active' }); S.lines = list(data.lines || data); } catch (e) { /* none */ } }
    const y = (S.settings && S.settings.purification) || { inputLitres: 3, outputLitres: 2, yieldPercent: 66.67 };
    const f = { from: (tankById(P.sel) && tankById(P.sel).kind === 'RAW') ? P.sel : (raws.find((t) => t.currentLitres > 0) || raws[0]).id, to: purs[0].id, lit: '', out: '', line: (S.lines[0] || {}).id || '', why: '', elec: '' }; let pv = null, outEdited = false;
    const qc = !!(S.settings && S.settings.qualityControl && S.settings.qualityControl.required);
    el.innerHTML = `${doneBanner()}<div class="wt-steps"><span class="on">1 · Untreated water</span><span class="on">2 · Clean tank${S.lines.length ? ' & machine' : ''}</span><span class="on">3 · Run & measure</span></div><div class="wt-wf"><div class="wt-card"><div class="wt-f" style="grid-template-columns:1fr">
      <div><label>Take untreated water from</label>${pick('from', raws, f.from)}</div>
      <div><label>Litres to purify</label><input class="wt-big" data-k="lit" inputmode="decimal" placeholder="0"><input type="range" id="rg" min="0" max="100" value="0" style="margin-top:8px"><div class="wt-chips">${[25, 50, 75, 100].map((p) => `<button type="button" data-p="${p}">${p}% of tank</button>`).join('')}<button type="button" data-set="lit" data-val="${y.inputLitres}">1 batch (${L(y.inputLitres)} L)</button></div></div>
      <div><label>Send clean water to</label>${pick('to', purs, f.to)}</div>
      ${S.lines.length ? `<div><label>Purification machine</label><select data-k="line">${S.lines.map((l) => `<option value="${l.id}">${E(l.name)}</option>`).join('')}</select></div>` : ''}
      <div class="wt-f"><div><label>Clean litres that came out</label><input class="wt-big" data-k="out" inputmode="decimal" placeholder="auto"></div><div><label>Electricity cost (optional)</label><input data-k="elec" inputmode="decimal" placeholder="0"></div></div>
      <div id="vr" hidden><label>Why is the output different from expected?</label><input data-k="why" placeholder="e.g. filter was clogged, membrane flush"></div></div></div>
      <div class="wt-sum"><h4>Purification summary</h4><div id="sm"></div><button class="wt-btn aq wt-run" id="go">${IC('flask', 20)} Start purification</button></div></div>`;
    const getPreview = debounce(async () => { const n = val(f.lit); if (n <= 0) { pv = null; calc(); return; } try { const { data } = await Api.get('/water/purifications/preview', { fromTankId: f.from, toTankId: f.to, inputLitres: n, ...(f.line && { lineId: f.line }) }); pv = data.preview; if (!outEdited) { f.out = pv.expectedOutputLitres; $('[data-k="out"]', el).value = f.out; } } catch (e) { pv = null; } calc(); }, 350);
    const calc = () => { const a = tankById(f.from), b = tankById(f.to), n = val(f.lit), o = val(f.out); if (!outEdited && !pv) { const exp = y.inputLitres ? Math.round(n * y.outputLitres / y.inputLitres * 1000) / 1000 : 0; f.out = exp || ''; $('[data-k="out"]', el).value = f.out; }
      const out = val(f.out), exp = pv ? pv.expectedOutputLitres : (y.inputLitres ? n * y.outputLitres / y.inputLitres : 0), tol = pv ? pv.acceptableOutputLitres : null, off = tol ? (out < tol.min - 0.0005 || out > tol.max + 0.0005) : false; $('#vr', el).hidden = !off;
      let w = ''; (pv ? pv.warnings || [] : []).forEach((x) => w += `<div class="warn">${E(x.message)}</div>`); if (n > a.currentLitres + 0.001) w += `<div class="warn">${E(a.name)} holds only ${L(a.currentLitres)} L.</div>`; if (out > n) w += `<div class="warn">Clean output cannot be more than the water put in.</div>`; if (off) w += `<div class="warn">Outside the allowed range (${L(tol.min)}–${L(tol.max)} L). Give a reason.</div>`;
      if (qc && n > 0) w += `<div class="ok">${IC('lock', 15)} Clean water stays on quality hold until a test passes and it is released.</div>`;
      $('#sm', el).innerHTML = sumRows([['Expected clean water', L(exp) + ' L'], ['Allowed range', tol ? L(tol.min) + '–' + L(tol.max) + ' L' : '—'], ['Lost in process', L(Math.max(0, n - out)) + ' L'], [E(a.name) + ' after', L(Math.max(0, a.currentLitres - n)) + ' L'], [E(b.name) + ' after', L(Math.min(b.capacityLitres, b.currentLitres + out)) + ' L'], ['Cost per clean litre', pv && pv.estimatedCostPerPurifiedLitre != null ? money(pv.estimatedCostPerPurifiedLitre) : '—']]) + w;
      const rg = $('#rg', el); if (rg) rg.value = a.currentLitres ? Math.min(100, n / a.currentLitres * 100) : 0; const bad = pv && pv.canRun === false; $('#go', el).disabled = !(n > 0 && out > 0 && out <= n && n <= a.currentLitres + 0.001 && !bad && !(off && !f.why.trim()) && out <= b.freeLitres + 0.001);
      ghost([[a.id, -n], [b.id, out, qc ? out : 0]]); markSel([a.id, b.id]); const p = A.path.purify(P.L, a.id, b.id); if (n > 0 && p) A.flow(P.L, p, true); else A.stopFlow(); };
    bind(el, f, (k, re) => { if (k === 'out') outEdited = true; if (k === 'lit') outEdited = false; if (k === 'from' || k === 'to' || k === 'line' || k === 'lit') getPreview(); calc(); });
    const max = () => tankById(f.from).currentLitres;
    el.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => { const v = Math.floor(max() * (+b.dataset.p) / 100 * 10) / 10; $('[data-k="lit"]', el).value = v; f.lit = v; outEdited = false; getPreview(); calc(); });
    $('#rg', el).oninput = (e) => { const v = Math.floor(max() * e.target.value / 100 * 10) / 10; $('[data-k="lit"]', el).value = v; f.lit = v; outEdited = false; getPreview(); calc(); }; calc();
    $('#go', el).onclick = async () => { const a = tankById(f.from), b = tankById(f.to), n = val(f.lit), out = val(f.out);
      const body = { fromTankId: a.id, toTankId: b.id, inputLitres: n, actualOutputLitres: out, ...(f.line && { lineId: f.line }), ...(f.elec !== '' && { electricityCost: val(f.elec) }), ...(f.why && { varianceReason: f.why }) };
      const r = await play({ path: A.path.purify(P.L, a.id, b.id), raw: false, ms: runMs(n) + 1500, levels: [[a.id, -n], [b.id, out, qc ? out : 0]], purify: true, title: 'Purifying water', doneText: L(out) + ' L of clean water made from ' + L(n) + ' L', post: () => Api.post('/water/purifications', body, { idempotencyKey: Api.newIdempotencyKey() }) });
      if (r) { const b2 = r.batch || {}; const held = b2.quality && b2.quality.approvalStatus === 'PENDING'; P.done = `<b>${L(out)} L of clean water</b> made from ${L(n)} L (${b2.batchNo || 'batch saved'}).${held ? ` <a href="#/quality" style="color:#1570ef;font-weight:700">Test & release it ${IC('arrow', 14, 2.2)}</a>` : ''}`; purify(el); } };
  }

  /* ---------- quality release (panel on plant floor + its own page) ---------- */
  async function renderQuality(el, inPanel) {
    el.innerHTML = '<div class="skel"></div>';
    const { data } = await Api.get('/water/purifications', { quality: 'PENDING', limit: 30, ...(S.branch ? { branchId: S.branch } : {}) }); const items = list(data.batches || data); setBadge(items.length);
    const card = (b) => { const q = b.quality || {}; return `<div class="wt-card" data-b="${b.id}"><div class="wt-row" style="border:0;padding:0"><div style="flex:1"><b>${E(b.batchNo)}</b> <span class="chip warn">${IC('lock', 12, 2.2)} on hold</span><div class="mut sm">${L(q.heldLitres || b.actualOutputLitres)} L into ${E(b.toTankName || 'clean tank')} · ${new Date(b.purifiedAt).toLocaleString()}</div></div><span class="chip ${q.testStatus === 'PASSED' ? 'ok' : q.testStatus === 'FAILED' ? 'bad' : ''}">${q.testStatus === 'NOT_TESTED' ? 'Not tested' : E(q.testStatus || '')}</span></div>
      <div class="wt-f" style="margin-top:10px"><div><label>Test reference</label><input data-t="ref" placeholder="Lab / meter reading ref"></div><div><label>Result</label><select data-t="res"><option value="PASSED">Passed</option><option value="FAILED">Failed</option></select></div><div style="display:flex;gap:8px;align-items:end"><button class="wt-btn sec" data-a="test">Save test</button></div></div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="wt-btn" data-a="release" ${q.canRelease ? '' : 'disabled'}>${IC('checkc', 18)} Release to sell</button><button class="wt-btn bad" data-a="reject">Reject & write off</button></div></div>`; };
    el.innerHTML = `${doneBanner()}${items.length ? `<div class="wt-grid" style="grid-template-columns:repeat(auto-fill,minmax(340px,1fr))">${items.map(card).join('')}</div>` : `<div class="wt-card" style="text-align:center;padding:28px"><div class="wt-empty">${IC('shield', 54, 1.3)}</div><h3>Nothing waiting for release</h3><p class="mut">Batches that need a quality test show up here.</p></div>`}`;
    el.querySelectorAll('[data-b]').forEach((c) => { const id = c.dataset.b; c.querySelectorAll('[data-a]').forEach((b) => b.onclick = async () => { const a = b.dataset.a; try { b.disabled = true;
      if (a === 'test') { const ref = $('[data-t="ref"]', c).value.trim(); if (ref.length < 2) { toast.warn('Enter the test reference'); b.disabled = false; return; } await Api.post(`/water/purifications/${id}/quality-test`, { ref, result: $('[data-t="res"]', c).value }); toast.ok('Test saved'); }
      if (a === 'release') { await Api.post(`/water/purifications/${id}/release`, {}); P.done = '<b>Batch released.</b> The clean water can now be sold or used.'; if (inPanel) { await refresh(true); } toast.ok('Released'); }
      if (a === 'reject') { const why = prompt('Why is this batch rejected?'); if (!why || why.trim().length < 5) { b.disabled = false; return; } await Api.post(`/water/purifications/${id}/reject`, { reason: why.trim() }); toast.warn('Batch rejected'); if (inPanel) await refresh(true); }
      renderQuality(el, inPanel); } catch (e) { toast.err(e.message); b.disabled = false; } }); });
  }
  V.quality = (pg) => renderQuality(pg, false);

  /* ---------- tank detail: dip reading + adjust ---------- */
  function tankPanel(el) {
    const t = tankById(P.sel); if (!t) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="wt-wf"><div class="wt-card"><h3>${E(t.name)} <span class="chip ${t.state === 'OK' || t.state === 'FULL' ? 'ok' : t.state === 'NEAR_FULL' ? 'aq' : 'bad'}">${t.state.replace('_', ' ')}</span></h3>
      <div class="wt-kpi" style="margin:0 0 12px">${[['In tank', L(t.currentLitres) + ' L'], ['Free space', L(t.freeLitres) + ' L'], ['Usable now', L(t.availableLitres) + ' L'], ['Stock value', money(t.stockValue)]].map(([k, v]) => `<div class="wt-card"><span>${k}</span><b style="font-size:20px">${v}</b></div>`).join('')}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${t.kind === 'RAW' ? `<button class="wt-btn sec" data-g="receive">${IC('truck', 18)} Receive water</button><button class="wt-btn sec" data-g="purify">${IC('flask', 18)} Purify from here</button>` : ''}<button class="wt-btn sec" data-g="transfer">${IC('swap', 18)} Transfer from here</button><button class="wt-btn sec" data-g="dip">${IC('ruler', 18)} Dip reading</button><button class="wt-btn sec" data-g="adj">${IC('scale', 18)} Adjust</button></div></div>
      <div class="wt-card" id="tx"><p class="mut">Tap a tank any time to see it here. A <b>dip reading</b> compares what you measure with what the system thinks is in the tank.</p></div></div>`;
    el.querySelectorAll('[data-g]').forEach((b) => b.onclick = () => { const g = b.dataset.g; if (g === 'dip' || g === 'adj') return mini(g, t); openPanel(g); });
    function mini(g, t) { const tx = $('#tx', el); tx.innerHTML = g === 'dip' ? `<h3>Dip reading</h3><div class="wt-f" style="grid-template-columns:1fr"><div><label>Litres you measured</label><input class="wt-big" id="m1" inputmode="decimal"></div><div><label>Note</label><input id="m2"></div><button class="wt-btn" id="mg">Save reading</button></div>`
      : `<h3>Adjust ${E(t.name)}</h3><div class="wt-f" style="grid-template-columns:1fr"><div><label>Litres (+ add, − remove)</label><input class="wt-big" id="m1" inputmode="decimal" placeholder="-25"></div><div><label>Category</label><select id="m3">${['SPILLAGE', 'LEAK', 'EVAPORATION', 'THEFT', 'METER_ERROR', 'CORRECTION', 'OTHER'].map((c) => `<option>${c}</option>`).join('')}</select></div><div><label>Reason (min 5 characters)</label><input id="m2"></div><button class="wt-btn" id="mg">Save adjustment</button></div>`;
      $('#mg', tx).onclick = async () => { try { const v = +$('#m1', tx).value; if (g === 'dip') { await Api.post(`/water/tanks/${t.id}/readings`, { measuredLitres: v, note: $('#m2', tx).value || undefined }); toast.ok('Reading saved'); } else { await Api.post(`/water/tanks/${t.id}/adjust`, { deltaLitres: v, category: $('#m3', tx).value, reason: $('#m2', tx).value }); toast.ok('Tank adjusted'); } await refresh(true); tankPanel(el); } catch (e) { toast.err(e.message); } }; }
  }

  /* ======================= first-time setup ======================= */
  V.setup = async (pg) => {
    const rows = [{ name: 'Raw tank 1', kind: 'RAW', cap: 10000, open: 0 }, { name: 'Clean tank 1', kind: 'PURIFIED', cap: 8000, open: 0 }];
    const draw = () => { pg.innerHTML = `<div class="wt-card" style="max-width:760px;margin:auto"><h3 style="display:flex;gap:8px;align-items:center">${IC('drop', 22)} Set up your water plant</h3><p class="mut">Add your tanks and how much clean water you normally get. You can change everything later.</p>
      <div id="rows">${rows.map((r, i) => `<div class="wt-f" style="grid-template-columns:2fr 1.3fr 1fr 1fr auto;margin-bottom:8px;align-items:end"><div><label>Tank name</label><input data-r="${i}" data-c="name" value="${E(r.name)}"></div><div><label>Type</label><select data-r="${i}" data-c="kind">${[['RAW', 'Untreated'], ['PURIFIED', 'Clean'], ['HOLDING', 'Holding']].map(([v, l]) => `<option value="${v}" ${r.kind === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div><label>Capacity (L)</label><input data-r="${i}" data-c="cap" inputmode="decimal" value="${r.cap}"></div><div><label>Now in tank (L)</label><input data-r="${i}" data-c="open" inputmode="decimal" value="${r.open}"></div><button class="wt-btn bad" data-x="${i}" style="min-height:46px">${IC('x', 16, 2.2)}</button></div>`).join('')}</div>
      <button class="wt-btn sec" id="add">${IC('plus', 18, 2.4)} Add tank</button><hr style="border:0;border-top:1px solid var(--line);margin:16px 0"><div class="wt-f"><div><label>Untreated litres in</label><input id="yi" inputmode="decimal" value="3"></div><div><label>Clean litres out</label><input id="yo" inputmode="decimal" value="2"></div><div><label>Allowed difference %</label><input id="yv" inputmode="decimal" value="5"></div></div>
      <label style="display:flex;gap:10px;align-items:center;margin:14px 0"><input type="checkbox" id="qc" style="width:22px;height:22px"> Hold clean water until a quality test passes</label><button class="wt-btn aq wt-run" id="fin">Create my plant</button></div>`;
      pg.querySelectorAll('[data-r]').forEach((i) => i.oninput = () => { const r = rows[i.dataset.r], c = i.dataset.c; r[c] = ['cap', 'open'].includes(c) ? val(i.value) : i.value; }); pg.querySelectorAll('[data-x]').forEach((b) => b.onclick = () => { rows.splice(+b.dataset.x, 1); draw(); });
      $('#add', pg).onclick = () => { rows.push({ name: 'Tank ' + (rows.length + 1), kind: 'RAW', cap: 5000, open: 0 }); draw(); };
      $('#fin', pg).onclick = async () => { try { if (!rows.some((r) => r.kind === 'RAW') || !rows.some((r) => r.kind === 'PURIFIED')) throw new Error('Add at least one untreated and one clean tank'); $('#fin', pg).disabled = true;
        await Api.post('/water/setup', { branchId: S.branch, settings: { purification: { inputLitres: val($('#yi', pg).value), outputLitres: val($('#yo', pg).value), maxVariancePercent: val($('#yv', pg).value) }, qualityControl: { required: $('#qc', pg).checked } }, tanks: rows.map((r) => ({ name: r.name, kind: r.kind, capacityLitres: r.cap, openingLitres: Math.min(r.open, r.cap) })) });
        toast.ok('Your plant is ready'); try { const { data } = await Api.get('/water/settings'); S.settings = data.settings; } catch (e) { /* ignore */ } location.hash = '#/plant'; } catch (e) { toast.err(e.message); $('#fin', pg).disabled = false; } }; };
    draw();
  };

  window.WT.core = { S, V, A, Api, UI, E, fmt, L, money, list, toast, sheet, bind, val, debounce, sleep, refreshDash: loadDash, setBadge };
  document.addEventListener('DOMContentLoaded', boot);
})();
