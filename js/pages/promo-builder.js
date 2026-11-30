/**
 * promo-builder.js - the deal builder used by Shop tools > Promotions.
 *
 *   PromoBuilder.open(promoOrNull, { onSaved(savedCount, { printLabels }) })
 *
 * One screen, plain language, live summary. Every deal is expressed with what the till engine already understands
 * (PERCENT, AMOUNT_OFF, FIXED_PRICE, MULTI_BUY + min quantity + days of week + scope), so any deal the shop can describe
 * maps onto it:  % off · amount off · special price · buy X pay for Y (BOGOF...) · "any N for price" bundles ·
 * "buy more, save more" quantity tiers (one offer per tier) · weekend / weekday / happy-day deals · whole shop / categories / chosen products.
 * Products can be added one by one, by category, or straight from short-dated stock / slow movers.
 */
(function (window) {
  'use strict';
  const esc = (v) => window.UI.escapeHtml(v == null ? '' : v);
  const A = () => window.Api;
  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const money = (v) => { try { return window.UI.formatMoney(v); } catch { return String(v); } };
  const branch = () => { try { return window.ModuleKit.branchId() || undefined; } catch { return undefined; } };

  const NAMES = ['Weekend Special', 'Flash Sale', 'Hot Deal', 'Buy More Save More', 'Fresh Deals', 'Clearance', 'Month-end Offer', 'Customer Favourite'];
  const DEALS = [
    { id: 'PERCENT', icon: '％', title: 'Percent off', sub: 'e.g. 20% off' },
    { id: 'AMOUNT_OFF', icon: '➖', title: 'Amount off', sub: 'e.g. KES 50 off each' },
    { id: 'FIXED_PRICE', icon: '🏷️', title: 'Special price', sub: 'e.g. now only KES 99' },
    { id: 'MULTI_BUY', icon: '🎁', title: 'Buy X, pay for Y', sub: 'e.g. buy 2 get 1 free' },
    { id: 'BUNDLE', icon: '📦', title: 'Any N for a price', sub: 'e.g. 3 for KES 100' },
    { id: 'TIERS', icon: '📈', title: 'Buy more, save more', sub: 'e.g. 3+ = 10%, 6+ = 20%' },
  ];
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const CSS = `
.pb{display:flex;flex-direction:column;gap:18px}
.pb .sec{border:1px solid var(--color-border);border-radius:14px;padding:16px}
.pb .sh{display:flex;gap:10px;align-items:center;margin-bottom:12px}.pb .sh b{flex:none;width:26px;height:26px;border-radius:50%;background:var(--color-primary,#ff6600);color:#fff;display:flex;align-items:center;justify-content:center;font-size:12px}
.pb .sh h4{margin:0;font-size:15px}.pb .sh p{margin:0;font-size:12px;color:var(--color-text-muted,#64748b)}
.pb .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.pb .tile{border:1.5px solid var(--color-border);background:var(--color-surface,#fff);border-radius:12px;padding:10px 12px;text-align:left;cursor:pointer;color:inherit;transition:.15s}
.pb .tile:hover{border-color:var(--color-primary,#ff6600)}
.pb .tile.on{border-color:var(--color-primary,#ff6600);background:color-mix(in srgb,var(--color-primary,#ff6600) 8%,transparent);box-shadow:0 0 0 3px color-mix(in srgb,var(--color-primary,#ff6600) 16%,transparent)}
.pb .tile span{font-size:20px;display:block}.pb .tile strong{display:block;font-size:13px}.pb .tile small{display:block;font-size:11.5px;color:var(--color-text-muted,#64748b)}
.pb .chips{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}
.pb .chips button{border:1px solid var(--color-border);background:transparent;padding:6px 12px;border-radius:999px;font-size:12px;cursor:pointer;color:inherit}
.pb .chips button.on{background:var(--color-primary,#ff6600);border-color:var(--color-primary,#ff6600);color:#fff}
.pb .g{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.pb .field{margin:0}.pb .field label{font-size:12px;font-weight:600;display:block;margin-bottom:4px}
.pb .hint{font-size:12px;color:var(--color-text-muted,#64748b)}
.pb .sum{position:sticky;bottom:0;background:var(--color-surface,#fff);border:2px solid var(--color-primary,#ff6600);border-radius:14px;padding:12px 14px;font-size:14px;z-index:3}
.pb .sum b{color:var(--color-primary,#ff6600)}
.pb .tier{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:end;margin-bottom:8px}
.pb .chosen{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;max-height:130px;overflow:auto}
.pb .chosen span{background:rgba(127,127,127,.14);border-radius:999px;padding:4px 10px;font-size:12px;display:inline-flex;gap:6px;align-items:center}
.pb .chosen a{cursor:pointer;opacity:.7;text-decoration:none}
.pb .res a{display:block;padding:7px 10px;border-radius:8px;cursor:pointer;font-size:13px;text-decoration:none;color:inherit}.pb .res a:hover{background:rgba(127,127,127,.12)}
.pb .hidden{display:none!important}
@media(max-width:560px){.pb .tier{grid-template-columns:1fr 1fr auto}}`;

  function open(p, opts) {
    opts = opts || {};
    if (!document.getElementById('pb-style')) { const st = document.createElement('style'); st.id = 'pb-style'; st.textContent = CSS; document.head.appendChild(st); }
    const edit = !!p;
    const iso = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const now = new Date(); const plus = (n) => new Date(now.getTime() + n * 864e5);
    const st = {
      name: p?.name || '', deal: p ? p.type : 'PERCENT', value: p?.value ?? 10, buy: p?.buyQty ?? 2, pay: p?.payQty ?? 1,
      bunN: 3, bunP: '', minQty: p?.minQty ?? 0, tiers: [{ q: 3, v: 10 }, { q: 6, v: 20 }],
      scope: p?.scope || 'PRODUCTS', cats: new Set((p?.categoryIds || []).map(String)), prods: new Map(),
      start: iso(p?.startsAt ? new Date(p.startsAt) : now), end: iso(p?.endsAt ? new Date(p.endsAt) : plus(7)), dow: new Set(p?.daysOfWeek || []),
    };
    (p?.productIds || []).forEach((id) => st.prods.set(String(id?._id || id), null));
    let cats = [];

    const m = window.UI.openModal({ title: edit ? 'Edit deal' : 'Create a deal', maxWidth: '780px',
      bodyHtml: '<div class="pb" id="pb"></div>',
      footerHtml: `<button class="btn btn-secondary" data-x="c">Cancel</button>${edit ? '' : '<button class="btn btn-secondary" data-x="sp">Save &amp; print labels</button>'}<button class="btn btn-primary" data-x="s">${edit ? 'Save changes' : 'Create deal'}</button>` });
    const root = m.querySelector('#pb'); const $ = (s) => root.querySelector(s);

    const dealSentence = () => {
      const d = st.deal;
      if (d === 'PERCENT') return `<b>${num(st.value)}% off</b>`;
      if (d === 'AMOUNT_OFF') return `<b>${money(num(st.value))} off</b> each`;
      if (d === 'FIXED_PRICE') return `<b>Special price ${money(num(st.value))}</b>`;
      if (d === 'MULTI_BUY') return num(st.buy) - num(st.pay) === 1 && num(st.pay) === 1 ? '<b>Buy 1 get 1 free</b>' : `<b>Buy ${num(st.buy)}, pay for ${num(st.pay)}</b>`;
      if (d === 'BUNDLE') return `<b>Any ${num(st.bunN)} for ${money(num(st.bunP))}</b>`;
      return `<b>Buy more, save more</b> (${st.tiers.map((t) => `${num(t.q)}+ = ${num(t.v)}% off`).join(', ')})`;
    };
    const scopeSentence = () => st.scope === 'ALL' ? 'on everything in the shop' : st.scope === 'CATEGORIES' ? `on ${st.cats.size} categor${st.cats.size === 1 ? 'y' : 'ies'}` : `on ${st.prods.size} product${st.prods.size === 1 ? '' : 's'}`;
    const whenSentence = () => {
      const f = (v) => new Date(v).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const days = st.dow.size && st.dow.size < 7 ? ` · only ${[...st.dow].sort().map((i) => DAY[i]).join(', ')}` : '';
      return `${f(st.start)} → ${f(st.end)}${days}`;
    };
    const example = () => {
      const price = 100; const d = st.deal; let txt = '';
      if (d === 'PERCENT') txt = `A ${money(price)} item sells at ${money(price * (1 - num(st.value) / 100))}`;
      else if (d === 'AMOUNT_OFF') txt = `A ${money(price)} item sells at ${money(Math.max(0, price - num(st.value)))}`;
      else if (d === 'FIXED_PRICE') txt = `Every item sells at ${money(num(st.value))}`;
      else if (d === 'MULTI_BUY') txt = `Customer takes ${num(st.buy)} and pays for ${num(st.pay)} - a ${Math.round((1 - num(st.pay) / Math.max(1, num(st.buy))) * 100)}% saving`;
      else if (d === 'BUNDLE') txt = `${num(st.bunN)} items cost ${money(num(st.bunP))} (${money(num(st.bunP) / Math.max(1, num(st.bunN)))} each)`;
      else txt = st.tiers.map((t) => `${num(t.q)}+ items: ${money(price * (1 - num(t.v) / 100))} each`).join(' · ');
      return txt;
    };
    const refreshSummary = () => {
      const s = $('#pb-sum'); if (!s) return;
      s.innerHTML = `<div><strong>${esc(st.name || 'Your deal')}</strong> - ${dealSentence()} ${scopeSentence()}</div><div class="hint" style="margin-top:2px">${esc(whenSentence())} · ${esc(example())}${st.minQty > 0 && ['PERCENT', 'AMOUNT_OFF', 'FIXED_PRICE'].includes(st.deal) ? ` · when buying ${st.minQty}+` : ''}</div>`;
    };

    function draw() {
      root.innerHTML = `
      <div class="sec"><div class="sh"><b>1</b><div><h4>Name your deal</h4><p>Customers can see this on labels and receipts.</p></div></div>
        <div class="field"><input class="input" id="pb-name" maxlength="80" placeholder="e.g. Weekend Special" value="${esc(st.name)}" /></div>
        <div class="chips" id="pb-names">${NAMES.map((n) => `<button type="button" data-n="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>

      <div class="sec"><div class="sh"><b>2</b><div><h4>What is the deal?</h4><p>Pick the kind of offer, then fill in the numbers.</p></div></div>
        <div class="tiles" id="pb-deals">${DEALS.filter((x) => !(edit && x.id === 'TIERS') && !(edit && x.id === 'BUNDLE' && st.deal !== 'FIXED_PRICE' && false)).map((x) => `<button type="button" class="tile ${st.deal === x.id || (edit && x.id === 'BUNDLE' && false) ? 'on' : ''}" data-d="${x.id}"><span>${x.icon}</span><strong>${x.title}</strong><small>${x.sub}</small></button>`).join('')}</div>
        <div style="margin-top:14px" id="pb-fields"></div></div>

      <div class="sec"><div class="sh"><b>3</b><div><h4>Which products?</h4><p>Add them one by one, by category, or straight from stock that needs moving.</p></div></div>
        <div class="tiles" id="pb-scope">${[['PRODUCTS', '🛒', 'Chosen products', 'Pick exactly what is on offer'], ['CATEGORIES', '🗂️', 'Whole categories', 'Everything in a category'], ['ALL', '🏪', 'Everything', 'The whole shop']].map(([k, i, t, sub]) => `<button type="button" class="tile ${st.scope === k ? 'on' : ''}" data-s="${k}"><span>${i}</span><strong>${t}</strong><small>${sub}</small></button>`).join('')}</div>
        <div id="pb-scopebody" style="margin-top:14px"></div></div>

      <div class="sec"><div class="sh"><b>4</b><div><h4>When does it run?</h4><p>Start and finish, and the days it applies.</p></div></div>
        <div class="chips" id="pb-dur">${[['Today', 0], ['Next 3 days', 3], ['This week', 7], ['2 weeks', 14], ['30 days', 30]].map(([l, n]) => `<button type="button" data-n="${n}">${l}</button>`).join('')}<button type="button" data-n="we">This weekend</button></div>
        <div class="g"><div class="field"><label>Starts</label><input class="input" type="datetime-local" id="pb-start" value="${esc(st.start)}" /></div>
          <div class="field"><label>Ends</label><input class="input" type="datetime-local" id="pb-end" value="${esc(st.end)}" /></div></div>
        <div class="field" style="margin-top:12px"><label>Days of the week</label><div class="chips" id="pb-dow"><button type="button" data-p="all">Every day</button><button type="button" data-p="wk">Weekdays</button><button type="button" data-p="we">Weekend (Sat-Sun)</button>${DAY.map((d, i) => `<button type="button" data-i="${i}" class="${st.dow.has(i) ? 'on' : ''}">${d}</button>`).join('')}</div></div></div>
      <div class="sum" id="pb-sum"></div>`;
      bindAll(); drawFields(); drawScope(); refreshSummary(); markChips();
    }
    function markChips() {
      const dow = [...st.dow].sort().join(',');
      root.querySelectorAll('#pb-dow [data-p]').forEach((b) => b.classList.toggle('on', (b.dataset.p === 'all' && st.dow.size === 0) || (b.dataset.p === 'wk' && dow === '1,2,3,4,5') || (b.dataset.p === 'we' && dow === '0,6')));
      root.querySelectorAll('#pb-dow [data-i]').forEach((b) => b.classList.toggle('on', st.dow.has(Number(b.dataset.i))));
      root.querySelectorAll('#pb-names [data-n]').forEach((b) => b.classList.toggle('on', b.dataset.n === st.name));
    }
    function drawFields() {
      const f = $('#pb-fields'); const d = st.deal;
      const mq = `<div class="field"><label>Minimum quantity (optional)</label><input class="input" type="number" min="0" id="pb-minq" value="${st.minQty}" /><div class="hint">Customer must buy at least this many. 0 = no minimum.</div></div>`;
      if (d === 'PERCENT') f.innerHTML = `<div class="g"><div class="field"><label>Percent off</label><input class="input" type="number" min="0" max="100" step="0.5" id="pb-v" value="${st.value}" /></div>${mq}</div><div class="chips" id="pb-q">${[5, 10, 15, 20, 25, 30, 40, 50].map((n) => `<button type="button" data-v="${n}">${n}%</button>`).join('')}</div>`;
      else if (d === 'AMOUNT_OFF') f.innerHTML = `<div class="g"><div class="field"><label>Amount off each item</label><input class="input" type="number" min="0" step="0.01" id="pb-v" value="${st.value}" /></div>${mq}</div>`;
      else if (d === 'FIXED_PRICE') f.innerHTML = `<div class="g"><div class="field"><label>Special price each</label><input class="input" type="number" min="0" step="0.01" id="pb-v" value="${st.value}" /></div>${mq}</div>`;
      else if (d === 'MULTI_BUY') f.innerHTML = `<div class="chips" id="pb-q">${[['Buy 1 get 1 free', 2, 1], ['Buy 2 get 1 free', 3, 2], ['Buy 3 pay for 2', 3, 2], ['Buy 4 pay for 3', 4, 3], ['Buy 5 pay for 4', 5, 4]].map(([l, b, y]) => `<button type="button" data-b="${b}" data-y="${y}">${l}</button>`).join('')}</div>
        <div class="g"><div class="field"><label>Customer takes</label><input class="input" type="number" min="2" id="pb-buy" value="${st.buy}" /></div><div class="field"><label>Customer pays for</label><input class="input" type="number" min="1" id="pb-pay" value="${st.pay}" /></div></div>`;
      else if (d === 'BUNDLE') f.innerHTML = `<div class="g"><div class="field"><label>Number of items</label><input class="input" type="number" min="2" id="pb-bn" value="${st.bunN}" /></div><div class="field"><label>Total price for the bundle</label><input class="input" type="number" min="0" step="0.01" id="pb-bp" value="${st.bunP}" /></div></div><div class="hint" style="margin-top:6px">Works as a price per item (price ÷ items) once the customer buys that many.</div>`;
      else f.innerHTML = `<div id="pb-tiers"></div><button type="button" class="btn btn-secondary btn-sm" id="pb-addtier">+ Add a level</button><div class="hint" style="margin-top:6px">Each level becomes its own offer; the best one that applies wins at the till.</div>`;
      bindFields();
    }
    function drawTiers() {
      const t = $('#pb-tiers'); if (!t) return;
      t.innerHTML = st.tiers.map((x, i) => `<div class="tier"><div class="field"><label>Buy at least</label><input class="input" type="number" min="2" data-tq="${i}" value="${x.q}" /></div><div class="field"><label>% off each</label><input class="input" type="number" min="1" max="100" data-tv="${i}" value="${x.v}" /></div>${st.tiers.length > 1 ? `<button type="button" class="btn btn-secondary btn-sm" data-trm="${i}">✕</button>` : '<span></span>'}</div>`).join('');
      t.querySelectorAll('[data-tq]').forEach((e) => e.addEventListener('input', () => { st.tiers[Number(e.dataset.tq)].q = num(e.value); refreshSummary(); }));
      t.querySelectorAll('[data-tv]').forEach((e) => e.addEventListener('input', () => { st.tiers[Number(e.dataset.tv)].v = num(e.value); refreshSummary(); }));
      t.querySelectorAll('[data-trm]').forEach((e) => e.addEventListener('click', () => { st.tiers.splice(Number(e.dataset.trm), 1); drawTiers(); refreshSummary(); }));
    }
    function bindFields() {
      const g = (id) => $(id);
      g('#pb-v')?.addEventListener('input', () => { st.value = num(g('#pb-v').value); refreshSummary(); });
      g('#pb-minq')?.addEventListener('input', () => { st.minQty = Math.max(0, num(g('#pb-minq').value)); refreshSummary(); });
      g('#pb-buy')?.addEventListener('input', () => { st.buy = num(g('#pb-buy').value); refreshSummary(); });
      g('#pb-pay')?.addEventListener('input', () => { st.pay = num(g('#pb-pay').value); refreshSummary(); });
      g('#pb-bn')?.addEventListener('input', () => { st.bunN = num(g('#pb-bn').value); refreshSummary(); });
      g('#pb-bp')?.addEventListener('input', () => { st.bunP = g('#pb-bp').value; refreshSummary(); });
      root.querySelectorAll('#pb-q [data-v]').forEach((b) => b.addEventListener('click', () => { st.value = Number(b.dataset.v); g('#pb-v').value = st.value; refreshSummary(); }));
      root.querySelectorAll('#pb-q [data-b]').forEach((b) => b.addEventListener('click', () => { st.buy = Number(b.dataset.b); st.pay = Number(b.dataset.y); g('#pb-buy').value = st.buy; g('#pb-pay').value = st.pay; refreshSummary(); }));
      g('#pb-addtier')?.addEventListener('click', () => { const last = st.tiers[st.tiers.length - 1] || { q: 2, v: 5 }; st.tiers.push({ q: last.q + 3, v: Math.min(90, last.v + 10) }); drawTiers(); refreshSummary(); });
      drawTiers();
    }
    function bindAll() {
      $('#pb-name').addEventListener('input', () => { st.name = $('#pb-name').value; markChips(); refreshSummary(); });
      root.querySelectorAll('#pb-names [data-n]').forEach((b) => b.addEventListener('click', () => { st.name = b.dataset.n; $('#pb-name').value = st.name; markChips(); refreshSummary(); }));
      root.querySelectorAll('#pb-deals [data-d]').forEach((b) => b.addEventListener('click', () => { st.deal = b.dataset.d; root.querySelectorAll('#pb-deals .tile').forEach((x) => x.classList.toggle('on', x === b)); drawFields(); refreshSummary(); }));
      root.querySelectorAll('#pb-scope [data-s]').forEach((b) => b.addEventListener('click', () => { st.scope = b.dataset.s; root.querySelectorAll('#pb-scope .tile').forEach((x) => x.classList.toggle('on', x === b)); drawScope(); refreshSummary(); }));
      const dur = (n) => { const a = new Date(); let e; if (n === 'we') { const d = a.getDay(); const toFri = (5 - d + 7) % 7; a.setDate(a.getDate() + toFri); a.setHours(8, 0, 0, 0); e = new Date(a); e.setDate(e.getDate() + 2); e.setHours(21, 0, 0, 0); st.dow = new Set(); } else { n = Number(n); a.setSeconds(0, 0); e = new Date(a); if (n === 0) e.setHours(23, 59, 0, 0); else e.setDate(e.getDate() + n); } st.start = iso(a); st.end = iso(e); $('#pb-start').value = st.start; $('#pb-end').value = st.end; refreshSummary(); markChips(); };
      root.querySelectorAll('#pb-dur [data-n]').forEach((b) => b.addEventListener('click', () => dur(b.dataset.n)));
      $('#pb-start').addEventListener('input', () => { st.start = $('#pb-start').value; refreshSummary(); });
      $('#pb-end').addEventListener('input', () => { st.end = $('#pb-end').value; refreshSummary(); });
      root.querySelectorAll('#pb-dow [data-p]').forEach((b) => b.addEventListener('click', () => { st.dow = new Set(b.dataset.p === 'wk' ? [1, 2, 3, 4, 5] : b.dataset.p === 'we' ? [0, 6] : []); markChips(); refreshSummary(); }));
      root.querySelectorAll('#pb-dow [data-i]').forEach((b) => b.addEventListener('click', () => { const i = Number(b.dataset.i); st.dow.has(i) ? st.dow.delete(i) : st.dow.add(i); markChips(); refreshSummary(); }));
    }

    /* ---- products / categories ---- */
    function chosenHtml() {
      const arr = [...st.prods.entries()];
      return arr.length ? arr.map(([id, n]) => `<span>${esc(n || '…')} <a data-rm="${esc(id)}" title="Remove">✕</a></span>`).join('') : '<span class="hint" style="background:none">No products yet</span>';
    }
    function drawChosen() {
      const c = $('#pb-chosen'); if (!c) return; c.innerHTML = chosenHtml();
      c.querySelectorAll('[data-rm]').forEach((a) => a.addEventListener('click', () => { st.prods.delete(a.dataset.rm); drawChosen(); refreshSummary(); }));
      const cnt = $('#pb-cnt'); if (cnt) cnt.textContent = `${st.prods.size} chosen`;
    }
    async function nameMissing() {
      const miss = [...st.prods.entries()].filter(([, n]) => !n).map(([id]) => id).slice(0, 60);
      await Promise.all(miss.map(async (id) => { try { const { data } = await A().get(`/products/${id}`); const pr = data.product || data; st.prods.set(id, pr.name || id.slice(-6)); } catch { st.prods.set(id, id.slice(-6)); } }));
      drawChosen();
    }
    function drawScope() {
      const b = $('#pb-scopebody');
      if (st.scope === 'ALL') { b.innerHTML = '<div class="hint">The deal applies to every product in the shop.</div>'; return; }
      if (st.scope === 'CATEGORIES') {
        b.innerHTML = `<div class="chips" id="pb-cats">${cats.map((c) => `<button type="button" data-c="${esc(c._id)}" class="${st.cats.has(String(c._id)) ? 'on' : ''}">${esc(c.name)}</button>`).join('') || '<span class="hint">Loading categories…</span>'}</div>`;
        b.querySelectorAll('[data-c]').forEach((x) => x.addEventListener('click', () => { const id = x.dataset.c; st.cats.has(id) ? st.cats.delete(id) : st.cats.add(id); x.classList.toggle('on'); refreshSummary(); }));
        return;
      }
      b.innerHTML = `<div class="field"><input class="input" id="pb-q2" placeholder="🔎 Search a product to add" /></div><div class="res" id="pb-res"></div>
        <div class="hint" style="margin:10px 0 4px">Quick add</div>
        <div class="chips" id="pb-quick"><button type="button" data-q="exp7">Expiring in 7 days</button><button type="button" data-q="exp14">Expiring in 14 days</button><button type="button" data-q="exp30">Expiring in 30 days</button><button type="button" data-q="dead60">Not selling for 60 days</button><button type="button" data-q="dead90">Not selling for 90 days</button></div>
        <div class="field" style="max-width:260px"><select class="select" id="pb-addcat"><option value="">Add a whole category…</option>${cats.map((c) => `<option value="${esc(c._id)}">${esc(c.name)}</option>`).join('')}</select></div>
        <div class="hint" style="margin-top:10px"><span id="pb-cnt"></span> <a href="#" id="pb-clear" style="margin-left:8px">Clear all</a></div><div class="chosen" id="pb-chosen"></div>`;
      drawChosen();
      $('#pb-clear').addEventListener('click', (e) => { e.preventDefault(); st.prods.clear(); drawChosen(); refreshSummary(); });
      const deb = window.UI.debounce || ((f) => f);
      $('#pb-q2').addEventListener('input', deb(async (e) => {
        const t = e.target.value.trim(); const res = $('#pb-res'); if (t.length < 2) { res.innerHTML = ''; return; }
        try { const { data } = await A().get('/products', { search: t, limit: 8, status: 'active' }); const items = data.items || [];
          res.innerHTML = items.map((x) => `<a data-add="${esc(x._id)}" data-n="${esc(x.name)}">+ ${esc(x.name)} <span class="hint">${esc(x.sku || '')}</span></a>`).join('') || '<span class="hint">No match</span>';
          res.querySelectorAll('[data-add]').forEach((a) => a.addEventListener('click', () => { st.prods.set(a.dataset.add, a.dataset.n); drawChosen(); refreshSummary(); }));
        } catch { /* ignore */ }
      }, 250));
      $('#pb-addcat').addEventListener('change', async (e) => {
        const id = e.target.value; if (!id) return; e.target.value = '';
        try { let page = 1; let added = 0; for (;;) { const { data } = await A().get('/products', { categoryId: id, page, limit: 100, status: 'active' }); (data.items || []).forEach((x) => { st.prods.set(String(x._id), x.name); added++; }); if (page >= (data.pages || 1)) break; page++; }
          drawChosen(); refreshSummary(); window.UI.toast.success(`${added} products added`);
        } catch (er) { window.UI.toast.error(er.message || 'Could not add the category'); }
      });
      $('#pb-quick').querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', async () => {
        const k = b.dataset.q; const days = Number(k.replace(/\D/g, '')); b.disabled = true;
        try {
          let added = 0;
          if (k.startsWith('exp')) {
            const { data } = await A().get('/batches/expiring', { branchId: branch(), days });
            [...(data.expired || []), ...(data.expiring || [])].forEach((x) => { if (num(x.quantity) > 0 && x.productId?._id) { st.prods.set(String(x.productId._id), x.productId.name || null); added++; } });
          } else {
            const { data } = await A().get('/shop/reports/dead-stock', { days, branchId: branch() });
            (data.items || []).forEach((x) => { const id = x.productId || x._id || x.id; if (id) { st.prods.set(String(id), x.name || null); added++; } });
          }
          drawChosen(); refreshSummary(); nameMissing();
          window.UI.toast[added ? 'success' : 'error'](added ? `${added} product(s) added` : 'Nothing found for that filter');
        } catch (er) { window.UI.toast.error(er.message || 'Could not load products'); } finally { b.disabled = false; }
      }));
    }

    /* ---- save ---- */
    async function save(andPrint, btn) {
      const name = st.name.trim(); if (!name) return window.UI.toast.error('Give the deal a name');
      if (!st.start || !st.end || new Date(st.end) <= new Date(st.start)) return window.UI.toast.error('The end must be after the start');
      if (st.scope === 'PRODUCTS' && !st.prods.size) return window.UI.toast.error('Add at least one product');
      if (st.scope === 'CATEGORIES' && !st.cats.size) return window.UI.toast.error('Choose at least one category');
      const base = { name, scope: st.scope, startsAt: new Date(st.start).toISOString(), endsAt: new Date(st.end).toISOString(), daysOfWeek: [...st.dow].sort(),
        categoryIds: st.scope === 'CATEGORIES' ? [...st.cats] : [], productIds: st.scope === 'PRODUCTS' ? [...st.prods.keys()] : [] };
      const list = []; const d = st.deal;
      if (d === 'PERCENT') { if (!(st.value > 0 && st.value <= 100)) return window.UI.toast.error('Percent must be between 1 and 100'); list.push({ ...base, type: 'PERCENT', value: st.value, minQty: st.minQty }); }
      else if (d === 'AMOUNT_OFF') { if (!(st.value > 0)) return window.UI.toast.error('Enter the amount off'); list.push({ ...base, type: 'AMOUNT_OFF', value: st.value, minQty: st.minQty }); }
      else if (d === 'FIXED_PRICE') { if (!(st.value >= 0)) return window.UI.toast.error('Enter the special price'); list.push({ ...base, type: 'FIXED_PRICE', value: st.value, minQty: st.minQty }); }
      else if (d === 'MULTI_BUY') { if (!(st.buy >= 2 && st.pay >= 1 && st.pay < st.buy)) return window.UI.toast.error('"Pay for" must be less than "customer takes"'); list.push({ ...base, type: 'MULTI_BUY', buyQty: st.buy, payQty: st.pay, minQty: 0 }); }
      else if (d === 'BUNDLE') { const n = num(st.bunN); const t = num(st.bunP); if (!(n >= 2 && t > 0)) return window.UI.toast.error('Enter the number of items and the bundle price'); list.push({ ...base, type: 'FIXED_PRICE', value: Math.round((t / n) * 100) / 100, minQty: n }); }
      else {
        const ts = st.tiers.filter((x) => x.q >= 2 && x.v > 0 && x.v <= 100).sort((a, b2) => a.q - b2.q);
        if (!ts.length) return window.UI.toast.error('Add at least one level');
        ts.forEach((x) => list.push({ ...base, name: `${name} (${x.q}+)`, type: 'PERCENT', value: x.v, minQty: x.q }));
      }
      window.UI.setButtonLoading(btn, true, 'Saving…');
      try {
        if (edit) await A().put(`/shop/promotions/${p._id}`, list[0]); else for (const x of list) await A().post('/shop/promotions', x);
        window.UI.closeModal(); window.UI.toast.success(list.length > 1 ? `${list.length} offers created` : 'Deal saved');
        if (opts.onSaved) opts.onSaved(list.length, { printLabels: !!andPrint });
      } catch (e) { window.UI.toast.error(e.message || 'Could not save'); window.UI.setButtonLoading(btn, false); }
    }
    m.querySelector('[data-x="c"]').addEventListener('click', () => window.UI.closeModal());
    m.querySelector('[data-x="s"]').addEventListener('click', (e) => save(false, e.currentTarget));
    m.querySelector('[data-x="sp"]')?.addEventListener('click', (e) => save(true, e.currentTarget));

    draw();
    if (edit && p.type === 'FIXED_PRICE' && p.minQty >= 2) { /* shown as "Special price" with its minimum quantity */ }
    A().get('/categories').then(({ data }) => { cats = data.categories || []; if (st.scope !== 'ALL') drawScope(); }).catch(() => {});
    if (st.prods.size) nameMissing();
  }
  window.PromoBuilder = { open };
})(window);