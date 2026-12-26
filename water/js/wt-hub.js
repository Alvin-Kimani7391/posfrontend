/* Six Star Water: hybrid Products + Materials + Recipes page, one-tap Bottling with live animation,
   Sales (new sale + history in one page), mini notification bell. Loaded after wt-extra.js. */
(function () {
  if (window.WT._hub) return; window.WT._hub = true;
  const IC = window.WT.ic, C = window.WT.core, O = window.WT.ops, { S, V, A, Api, E, fmt, L, money, list, toast, sheet, bind, val } = C, { run, dt, num, KEY, qs, imgOf, empty, pill } = O;
  const $ = (s, r = document) => r.querySelector(s);
  const ru = (n) => Math.round((+n || 0) * 100) / 100;
  const nice = (x) => String(x || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  const PK = { BOTTLE: 'Bottle', JERRYCAN: 'Jerrycan', CONTAINER_20L: '20 L container', POUCH: 'Pouch', OTHER: 'Other' };
  const SIZES = [['500 ml', 0.5, 'BOTTLE', 24], ['1 L', 1, 'BOTTLE', 12], ['1.5 L', 1.5, 'BOTTLE', 12], ['5 L', 5, 'JERRYCAN', 4], ['20 L', 20, 'CONTAINER_20L', 1]];
  const origMat = V.materials, origProd = V.production, origSell = V.sell, origSales = V.sales;
  const getProducts = async () => list((await Api.get('/water/products', { ...qs(), limit: 200 })).data.products || []);
  const getMats = async () => list((await Api.get('/water/materials', { ...qs(), limit: 200 })).data.materials || []);
  const avgCost = (m) => (m.avgCost != null ? m.avgCost : m.unitCost != null ? m.unitCost : m.currentQty > 0 ? m.stockValue / m.currentQty : 0);
  const cartonPriceOf = (p) => (p.defaultCartonSize ? ru((p.wholesalePrice > 0 ? p.wholesalePrice : p.sellingPrice) * p.defaultCartonSize) : 0);
  const setHash = (h) => { try { history.replaceState(null, '', h); } catch (e) { location.hash = h; } };

  /* ---------- old links (#/products, #/materials, #/recipes, #/sales) open the combined pages ---------- */
  const ALIAS = { products: 'catalog/products', materials: 'catalog/materials', recipes: 'catalog/recipes', sales: 'sell/history' };
  const fixHash = () => { const a = ALIAS[(location.hash || '').split('/')[1]]; if (a) setHash('#/' + a); };
  fixHash(); window.addEventListener('hashchange', fixHash);

  const tabsBar = (items, cur) => `<div class="wt-hubtabs">${items.map(([k, t, s, n]) => `<button data-t="${k}" class="${k === cur ? 'on' : ''}"><i>${n}</i><span><b>${t}</b><small>${s || ''}</small></span></button>`).join('')}</div>`;

  /* ============================ PRODUCTS + MATERIALS + RECIPES ============================ */
  const H = { tab: 'products', q: '' };
  V.catalog = async (pg) => {
    const sub = location.hash.split('/')[2]; if (['products', 'materials', 'recipes'].includes(sub)) H.tab = sub;
    let [ps, ms] = await Promise.all([getProducts(), getMats()]);
    const noRec = ps.filter((p) => !p.hasActiveRecipe && p.status !== 'discontinued').length, low = ms.filter((m) => m.stockState && m.stockState !== 'OK').length;
    let tip;
    if (!ms.length) tip = ['Start here: add the things you use to make one bottle (empty bottles, caps, labels).', 'materials', 'Add materials'];
    else if (!ps.length) tip = ['Now add your first product and set its prices.', 'products', 'Add a product'];
    else if (noRec) tip = [`${noRec} product${noRec > 1 ? 's' : ''} cannot be bottled yet. Set the recipe.`, 'recipes', 'Set recipes'];
    else tip = ['Everything is set. You are ready to bottle.', null, 'Start bottling'];
    pg.innerHTML = `${tabsBar([['products', 'Products', `${ps.length} product${ps.length === 1 ? '' : 's'} · prices`, 1], ['materials', 'Materials', `${ms.length} item${ms.length === 1 ? '' : 's'}${low ? ' · ' + low + ' low' : ''}`, 2], ['recipes', 'Recipes', noRec ? noRec + ' to set up' : 'all set', 3]], H.tab)}
      <div class="wt-tip ${noRec || !ms.length || !ps.length ? '' : 'ok'}"><span>${IC(noRec || !ms.length || !ps.length ? 'info' : 'checkc', 20)}</span><b>${tip[0]}</b><button class="wt-btn sec" id="tipgo">${tip[2]}</button></div><div id="hb"></div>`;
    const show = (t) => { H.tab = t; setHash('#/catalog/' + t); pg.querySelectorAll('.wt-hubtabs [data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t)); body(); };
    pg.querySelectorAll('.wt-hubtabs [data-t]').forEach((b) => b.onclick = () => show(b.dataset.t));
    $('#tipgo', pg).onclick = () => { if (tip[1]) show(tip[1]); else location.hash = '#/production'; };
    const again = () => V.catalog(pg);
    async function body() {
      const hb = $('#hb', pg);
      if (H.tab === 'materials') { hb.innerHTML = ''; hb.dataset.inner = '1'; if (window.WT.materialsView) await window.WT.materialsView(hb, again); else await origMat(hb); hb.insertAdjacentHTML('beforeend', `<div class="wt-next"><button class="wt-btn aq" id="tr">${IC('flask', 18)} Next: set recipes &rarr;</button></div>`); $('#tr', hb).onclick = () => show('recipes'); return; }
      if (H.tab === 'recipes') return recipesTab(hb, ps, again);
      if (H.arch) { try { ps = list((await Api.get('/water/products', { ...qs(), status: 'archived', limit: 200 })).data.products || []); } catch (e) { ps = []; } }
      productsTab(hb, ps, again);
    }
    await body();
  };

  function productsTab(hb, ps, again) {
    const card = (p) => { const cp = cartonPriceOf(p); return `<div class="pr hp" data-id="${p.id}"><div class="im">${A.productImg(p)}</div><div class="bd"><div class="hpt"><b>${E(p.name)}</b><span class="chip ${p.status === 'active' ? 'ok' : ''}">${E(p.status)}</span></div><div class="mut sm">${PK[p.packagingType] || p.packagingType} · ${fmt(p.volumeLitres, 3)} L${p.sku ? ' · ' + E(p.sku) : ''}</div>
      <div class="hpz"><div><small>1 bottle</small><span class="pz">${p.sellingPrice ? money(p.sellingPrice) : 'not set'}</span></div>${p.defaultCartonSize ? `<div><small>Carton of ${p.defaultCartonSize}</small><span class="pz">${cp ? money(cp) : 'not set'}</span></div>` : ''}</div>
      ${p.sellingPrice ? '' : '<span class="chip warn">Set a price</span> '}${p.hasActiveRecipe ? '' : '<span class="chip warn">No recipe yet</span>'}
      <div class="hbtns"><button class="wt-btn ${p.hasActiveRecipe ? 'sec' : ''}" data-r>${IC('flask', 16)} ${p.hasActiveRecipe ? 'Recipe' : 'Set recipe'}</button><button class="wt-btn sec" data-e>${IC('sliders', 16)} Edit</button></div>
      <div class="hbtns" style="margin-top:6px"><button class="wt-btn sec" data-mv>${IC('swap', 16)} Stock movements</button>${p.status === 'archived' ? `<button class="wt-btn" data-ar="active">${IC('checkc', 16)} Restore</button>` : `<button class="wt-btn sec" data-ar="archived">${IC('box', 16)} Archive</button>`}</div></div></div>`; };
    hb.innerHTML = `<div class="wt-hbar"><input id="hq" placeholder="Search product..." value="${E(H.q)}"><button class="wt-btn sec" id="sa">${H.arch ? 'Show active products' : 'Show archived'}</button><button class="wt-btn aq" id="np">${IC('plus', 18, 2.4)} New product</button></div><div class="wt-grid" id="hg" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))"></div>`;
    const draw = () => { const sh = ps.filter((p) => !H.q || (p.name + ' ' + (p.sku || '')).toLowerCase().includes(H.q)); $('#hg', hb).innerHTML = sh.length ? sh.map(card).join('') : empty('bottle', 'No products yet', 'Tap New product. Set the price of one bottle and the price of a carton in the same window.');
      hb.querySelectorAll('.hp').forEach((c) => { const p = ps.find((x) => x.id === c.dataset.id); c.onclick = () => productSheet(p, null, again);
        $('[data-mv]', c).onclick = (e) => { e.stopPropagation(); if (window.WT.stockSheet) window.WT.stockSheet({ kind: 'products', id: p.id, name: p.name }); };
        $('[data-ar]', c).onclick = (e) => { e.stopPropagation(); const to = e.currentTarget.dataset.ar; if (to === 'archived' && !confirm('Archive ' + p.name + '?\n\nIt disappears from Sales, Bottling and this list. Stock history and past sales are kept. Restore it any time from "Show archived".')) return; run(e.currentTarget, async () => { await Api.put('/water/products/' + p.id, { status: to }); toast.ok(p.name + (to === 'archived' ? ' archived' : ' restored')); again(); }); };
        $('[data-r]', c).onclick = (e) => { e.stopPropagation(); productSheet(p, 'recipe', again); }; $('[data-e]', c).onclick = (e) => { e.stopPropagation(); productSheet(p, null, again); }; }); };
    $('#sa', hb).onclick = () => { H.arch = !H.arch; again(); }; $('#hq', hb).oninput = (e) => { H.q = e.target.value.toLowerCase(); draw(); }; $('#np', hb).onclick = () => productSheet(null, null, again); draw();
  }

  async function recipesTab(hb, ps, again) {
    hb.innerHTML = '<div class="wt-grid"><div class="skel"></div><div class="skel"></div></div>';
    const mats = await getMats(), byId = {}; mats.forEach((m) => { byId[m.id] = m; });
    const det = await Promise.all(ps.map(async (p) => { if (!p.hasActiveRecipe) return null; try { const d = (await Api.get('/water/products/' + p.id)).data; const rs = d.recipes || []; return rs.find((r) => r.id === p.currentRecipeId) || rs[0] || null; } catch (e) { return null; } }));
    const order = ps.map((p, i) => ({ p, r: det[i] })).sort((a, b) => (a.p.hasActiveRecipe ? 1 : 0) - (b.p.hasActiveRecipe ? 1 : 0));
    hb.innerHTML = order.length ? `<p class="mut" style="margin:0 0 12px">A recipe says what ONE bottle uses. You need it before you can bottle a product.</p><div class="wt-grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${order.map(({ p, r }) => { const cost = r ? r.lines.reduce((a, l) => a + l.quantityPerUnit * avgCost(byId[l.materialId] || {}), 0) : 0; const profit = p.sellingPrice - cost;
      return `<div class="wt-card hrc" data-id="${p.id}"><div class="hrt"><div class="pbimg">${imgOf(p)}</div><div style="flex:1;min-width:0"><b>${E(p.name)}</b><div class="mut sm">${r ? 'Version ' + r.version : 'No recipe yet'}</div></div>${p.hasActiveRecipe ? pill('ready', 'ok') : pill('set up', 'warn')}</div>
      ${r ? `<div class="hrl"><div><span>Clean water</span><b>${fmt(r.waterPerUnitLitres, 3)} L</b></div>${r.lines.map((l) => `<div><span>${E((byId[l.materialId] || {}).name || 'Material')}</span><b>${fmt(l.quantityPerUnit, 4)} ${E((byId[l.materialId] || {}).stockUnit || '')}</b></div>`).join('')}</div>${cost > 0 ? `<div class="hrs"><span>Cost per bottle <b>${money(ru(cost))}</b></span><span>${p.sellingPrice ? 'Profit <b class="' + (profit >= 0 ? 'g' : 'r') + '">' + money(ru(profit)) + '</b>' : ''}</span></div>` : ''}` : '<p class="mut sm" style="margin:10px 0">Choose the bottle, cap, label and water for one unit.</p>'}
      <button class="wt-btn ${p.hasActiveRecipe ? 'sec' : ''}" style="width:100%;margin-top:10px">${IC('flask', 18)} ${p.hasActiveRecipe ? 'Change recipe' : 'Set recipe'}</button></div>`; }).join('')}</div>` : empty('bottle', 'No products', 'Add a product first on the Products tab.');
    hb.querySelectorAll('.hrc').forEach((c) => c.onclick = () => productSheet(ps.find((x) => x.id === c.dataset.id), 'recipe', again));
  }

  /* ---------- the one window for product + prices + recipe ---------- */
  async function productSheet(p, focus, onSaved) {
    const mats = await getMats(); let cur = null;
    if (p && p.hasActiveRecipe) { try { const d = (await Api.get('/water/products/' + p.id)).data; const rs = d.recipes || []; cur = rs.find((r) => r.id === p.currentRecipeId) || rs[0] || null; } catch (e) { /* no recipe */ } }
    const cp0 = p && p.wholesalePrice > 0 && p.defaultCartonSize ? ru(p.wholesalePrice * p.defaultCartonSize) : '';
    const f = p ? { name: p.name, sku: p.sku || '', vol: p.volumeLitres, pk: p.packagingType, carton: p.defaultCartonSize || '', price: p.sellingPrice || '', cprice: cp0, reorder: p.reorderLevel || 0, status: p.status || 'active', water: cur ? cur.waterPerUnitLitres : p.volumeLitres, waste: cur ? cur.wastagePercent : 0 }
      : { name: '', sku: '', vol: 0.5, pk: 'BOTTLE', carton: 24, price: '', cprice: '', reorder: 0, status: 'active', water: 0.5, waste: 0 };
    f.smode = (p && window.WT.smode && window.WT.smode.get(p.id)) || 'UNIT';
    const DK = 'wt.draft.product', saveDraft = () => { if (!p) { try { localStorage.setItem(DK, JSON.stringify({ t: Date.now(), f: { ...f } })); } catch (x) { /* quota */ } } }; let restored = false;
    if (!p) { try { const dr = JSON.parse(localStorage.getItem(DK) || 'null'); if (dr && dr.f && Date.now() - dr.t < 7 * 864e5 && String(dr.f.name || '').trim()) { Object.assign(f, dr.f); restored = true; } } catch (x) { /* ignore */ } }
    let lines = cur ? cur.lines.map((l) => ({ m: l.materialId, q: l.quantityPerUnit })) : [];
    let cTouched = cp0 !== '' || String(f.cprice) !== '', wTouched = !!cur || (restored && +f.water !== +f.vol), lTouched = !!cur, photo = null; const orig = JSON.stringify({ w: +f.water, x: +f.waste, l: lines.map((l) => [l.m, +l.q]).sort() });
    const byId = () => { const o = {}; mats.forEach((m) => { o[m.id] = m; }); return o; };
    const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
    /* autofill: pick the bottle of this size, a cap, a label and shrink wrap from your materials */
    const suggest = () => {
      const v = +f.vol, toks = v < 1 ? [Math.round(v * 1000) + 'ml'] : [v + 'l', v + 'litre', v + 'ltr'];
      const find = (kws, sized) => { const c = mats.filter((m) => kws.some((k) => norm(m.name).includes(k))); if (!c.length) return null; const hit = c.find((m) => toks.some((t) => norm(m.name).includes(t))); return hit || (sized ? (c.length === 1 ? c[0] : null) : c[0]); };
      const out = [], add = (m, q) => { if (m && !out.find((o) => o.m === m.id)) out.push({ m: m.id, q }); };
      add(find(['bottle', 'jerrycan', 'container', 'pouch'], true), 1); add(find(['cap', 'lid'], true), 1); add(find(['label', 'sticker'], false), 1);
      const n = +f.carton; add(find(['shrink', 'wrap', 'film'], false), n > 0 ? Math.round(10000 / n) / 10000 : 0);
      return out.filter((o) => o.q > 0);
    };
    if (!cur) { lines = suggest(); }
    const sec = (n, t, s) => `<div class="wt-sec"><i>${n}</i><div><b>${t}</b><small>${s}</small></div></div>`;
    const sh = sheet(p ? 'Edit product' : 'New product', `<div class="pf2">
      <div class="pfimg"><div class="pr" style="cursor:default"><div class="im" id="pv" style="height:170px"></div></div><label class="wt-btn sec" style="display:block;text-align:center;margin-top:8px;cursor:pointer;font-size:13px">${IC('camera', 16)} Add photo<input type="file" accept="image/*" id="ph" hidden></label>${p ? '<button class="wt-btn bad" id="rp" style="width:100%;margin-top:6px;font-size:12px">Remove photo</button>' : ''}</div>
      <div>${sec(1, 'Product', 'Pick a size to fill most things automatically')}
      <div class="wt-chips" style="margin:0 0 10px">${SIZES.map((x, i) => `<button type="button" data-z="${i}">${x[0]}</button>`).join('')}</div>
      <div class="wt-f"><div style="grid-column:1/-1"><label>Name</label><input data-k="name" value="${E(f.name)}" placeholder="e.g. Six Star 500 ml"></div><div><label>Litres per bottle</label><input data-k="vol" inputmode="decimal" value="${f.vol}"></div><div><label>Pack type</label><select data-k="pk">${Object.entries(PK).map(([k, l]) => `<option value="${k}" ${k === f.pk ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div><label>Code (optional)</label><input data-k="sku" value="${E(f.sku)}"></div><div><label>Warn me when stock is below</label><input data-k="reorder" inputmode="numeric" value="${f.reorder}"></div></div></div></div>
      <div id="s2">${sec(2, 'Prices: single bottle and wholesale pack', 'On the Sales page the cashier taps the bottle, then picks Single bottle or Wholesale pack in the cart')}
      <div class="wt-price"><div><label>SINGLE bottle price (retail)</label><input data-k="price" class="wt-big" inputmode="decimal" value="${f.price}" placeholder="0"></div><div><label>Bottles in a WHOLESALE pack</label><input data-k="carton" class="wt-big" inputmode="numeric" value="${f.carton}"></div><div><label>WHOLESALE pack price</label><input data-k="cprice" class="wt-big" inputmode="decimal" value="${f.cprice}" placeholder="0"></div></div><div class="mut sm" id="cph" style="margin:6px 0 0"></div>
      <div style="margin-top:12px"><label>On the Sales page, sell this product by default as</label><div class="wt-pick wt-smode" data-pick="smode"><button type="button" data-id="UNIT" class="${f.smode === 'UNIT' ? 'on' : ''}"><b>Single bottle</b><small>1 bottle at the bottle price</small></button><button type="button" data-id="PACK" class="${f.smode === 'PACK' ? 'on' : ''}"><b>Carton / wholesale pack</b><small>A full carton at the carton price</small></button></div><div class="mut sm" style="margin-top:4px">The cashier can still choose the other one with one tap.</div></div></div>
      <div id="s3">${sec(3, 'Recipe', 'What ONE bottle uses. Needed before you can bottle this product')}
      <div class="wt-f"><div><label>Clean water per bottle (litres)</label><input data-k="water" inputmode="decimal" value="${f.water}"></div><div><label>Allowed waste %</label><input data-k="waste" inputmode="decimal" value="${f.waste}"></div></div>
      <div id="rl" style="margin-top:10px"></div>
      <div class="wt-rbtn"><button class="wt-btn sec" id="ad">${IC('plus', 16)} Add material</button><button class="wt-btn sec" id="nm">${IC('box', 16)} New material</button><button class="wt-btn sec" id="af">${IC('flask', 16)} Autofill</button><select id="cf"><option value="">Copy recipe from...</option>${''}</select></div>
      <div id="nmf" class="wt-nmf" hidden><div class="wt-f" style="grid-template-columns:2fr 1fr auto;align-items:end"><div><label>Material name</label><input id="nmn" placeholder="e.g. 500 ml empty bottle"></div><div><label>Counted in</label><select id="nmu">${['piece', 'litre', 'kg', 'g', 'ml', 'set'].map((u) => `<option>${u}</option>`).join('')}</select></div><button class="wt-btn" id="nmg" style="min-height:44px">Add</button></div><p class="mut sm" style="margin:6px 0 0">Add stock for it later on the Materials tab (Buy stock).</p></div>
      <div class="wt-sum" id="sm" style="margin-top:12px"></div></div>
      <div class="wt-savebar"><button class="wt-btn aq wt-run" id="sv">${IC('checkc', 20)} ${p ? 'Save changes' : 'Create product'}</button></div>`, (d, close) => {
      const box = d.firstElementChild; box.classList.add('wt-wide');
      const prev = () => { $('#pv', d).innerHTML = (p && localStorage.getItem(A.imgKey(p.id))) ? A.productImg(p) : (photo ? `<img src="${photo}">` : A.bottle({ name: f.name || 'Product', volumeLitres: val(f.vol), packagingType: f.pk }, 'pv')); };
      const setIn = (k) => { const i = $(`[data-k="${k}"]`, d); if (i) i.value = f[k]; };
      const autoCarton = () => { if (!cTouched) { f.cprice = val(f.price) > 0 && val(f.carton) > 0 ? ru(val(f.price) * val(f.carton)) : ''; setIn('cprice'); } };
      const calc = () => { const m = byId(), cost = lines.reduce((a, l) => a + val(l.q) * avgCost(m[l.m] || {}), 0), price = val(f.price), n = Math.round(val(f.carton)), cpr = val(f.cprice);
        $('#cph', d).innerHTML = n > 0 && cpr > 0 ? `That is ${money(ru(cpr / n))} per bottle${price > 0 && price * n > cpr ? ` · customers save ${money(ru(price * n - cpr))} per carton` : ''}` : '';
        const prof = price - cost;
        $('#sm', d).innerHTML = lines.length ? `<h4>What it costs and earns</h4><div class="row"><span>Materials per bottle</span><b>${money(ru(cost))}</b></div>${price > 0 ? `<div class="row"><span>Profit per bottle</span><b style="color:${prof >= 0 ? '#20b04a' : '#ef4444'}">${money(ru(prof))}${cost > 0 ? ' (' + Math.round(prof / price * 100) + '%)' : ''}</b></div>` : ''}${n > 1 && cpr > 0 ? `<div class="row"><span>Profit per carton of ${n}</span><b style="color:${cpr - cost * n >= 0 ? '#20b04a' : '#ef4444'}">${money(ru(cpr - cost * n))}</b></div>` : ''}<div class="mut sm" style="margin-top:4px">Water is not counted here. Material cost uses your average buying price.</div>` : '<div class="mut">Add the bottle, cap and label above to see your profit.</div>'; };
      const drawLines = () => { const m = byId(); $('#rl', d).innerHTML = lines.length ? lines.map((l, i) => `<div class="wt-rline"><select data-i="${i}" data-f="m">${mats.map((x) => `<option value="${x.id}" ${x.id === l.m ? 'selected' : ''}>${E(x.name)}</option>`).join('')}</select><input data-i="${i}" data-f="q" inputmode="decimal" value="${l.q}"><span class="u">${E((m[l.m] || {}).stockUnit || '')}</span><span class="c">${money(ru(val(l.q) * avgCost(m[l.m] || {})))}</span><button class="wt-btn sec" data-x="${i}" aria-label="Remove">${IC('x', 16)}</button></div>`).join('') : `<div class="mut sm" style="padding:10px;background:#f6f8fb;border-radius:12px">${mats.length ? 'No materials yet. Tap Autofill or Add material.' : 'You have no materials yet. Tap New material to add your first one (empty bottle).'}</div>`;
        d.querySelectorAll('#rl [data-i]').forEach((x) => x.onchange = x.oninput = () => { lines[+x.dataset.i][x.dataset.f] = x.value; lTouched = true; if (x.dataset.f === 'm') drawLines(); else calc(); });
        d.querySelectorAll('#rl [data-x]').forEach((x) => x.onclick = () => { lines.splice(+x.dataset.x, 1); lTouched = true; drawLines(); }); calc(); };
      bind(d, f, (k) => { if (k === 'vol' && !wTouched) { f.water = f.vol; setIn('water'); } if (k === 'price' || k === 'carton') autoCarton(); if (k === 'cprice') cTouched = String(f.cprice) !== ''; if (k === 'water' || k === 'waste') wTouched = true; if (k === 'name' || k === 'vol' || k === 'pk') prev(); calc(); saveDraft(); });
      d.querySelectorAll('[data-z]').forEach((b) => b.onclick = () => { const z = SIZES[b.dataset.z]; f.vol = z[1]; f.pk = z[2]; f.carton = z[3]; if (!p && (!f.name || /^Water /.test(f.name))) f.name = 'Water ' + z[0]; if (!wTouched) f.water = f.vol; ['vol', 'pk', 'carton', 'name', 'water'].forEach(setIn); autoCarton(); if (!lTouched) lines = suggest(); prev(); drawLines(); });
      $('#ph', d).onchange = async (e) => { const fl = e.target.files[0]; if (!fl) return; try { photo = await A.savePhoto(p ? p.id : '_new', fl); prev(); } catch (x) { toast.err('Could not use that photo'); } };
      const rp = $('#rp', d); if (rp) rp.onclick = () => { localStorage.removeItem(A.imgKey(p.id)); photo = null; prev(); };
      $('#ad', d).onclick = () => { if (!mats.length) { toast.warn('Add a material first (New material)'); return; } lines.push({ m: mats[0].id, q: 1 }); lTouched = true; drawLines(); };
      $('#af', d).onclick = () => { const s = suggest(); if (!s.length) { toast.warn('Could not match your materials. Add the bottle, cap and label with Add material.'); return; } lines = s; lTouched = true; drawLines(); toast.ok('Filled from your materials. Check the amounts.'); };
      $('#nm', d).onclick = () => { $('#nmf', d).hidden = !$('#nmf', d).hidden; };
      $('#nmg', d).onclick = (e) => run(e.currentTarget, async () => { const name = $('#nmn', d).value.trim(); if (!name) throw new Error('Enter the material name');
        let cats = list((await Api.get('/water/material-categories', { status: 'active' })).data.categories || []); let cid = cats[0] && cats[0].id; if (!cid) cid = (await Api.post('/water/material-categories', { name: 'Packaging' })).data.category.id;
        const r = await Api.post('/water/materials', { branchId: S.branch, name, categoryId: cid, stockUnit: $('#nmu', d).value, openingQty: 0, openingCost: 0 }, { idempotencyKey: KEY() }); let nm = (r.data && (r.data.material || r.data)) || {};
        const fresh = await getMats(); const hit = fresh.find((x) => x.id === nm.id) || fresh.find((x) => x.name === name); mats.length = 0; fresh.forEach((x) => mats.push(x)); if (hit) { lines.push({ m: hit.id, q: 1 }); lTouched = true; } $('#nmn', d).value = ''; $('#nmf', d).hidden = true; drawLines(); toast.ok('Material added to this recipe'); });
      (async () => { const ps = (await getProducts()).filter((x) => x.hasActiveRecipe && (!p || x.id !== p.id)); const cf = $('#cf', d); ps.forEach((x) => cf.insertAdjacentHTML('beforeend', `<option value="${x.id}">${E(x.name)}</option>`)); if (!ps.length) cf.style.display = 'none';
        cf.onchange = async () => { if (!cf.value) return; const dd = (await Api.get('/water/products/' + cf.value)).data, src = ps.find((x) => x.id === cf.value), rs = dd.recipes || [], r = rs.find((q) => q.id === src.currentRecipeId) || rs[0]; if (r) { lines = r.lines.map((l) => ({ m: l.materialId, q: l.quantityPerUnit })); f.water = r.waterPerUnitLitres; f.waste = r.wastagePercent; ['water', 'waste'].forEach(setIn); wTouched = lTouched = true; drawLines(); toast.ok('Copied. Change what is different.'); } cf.value = ''; }; })();
      if (restored) toast.warn('Your unsaved product was restored. Press Create product to save it.');
      prev(); drawLines(); autoCarton(); calc(); if (focus === 'recipe') setTimeout(() => { const e = $('#s3', d); if (e) e.scrollIntoView && e.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120);
      $('#sv', d).onclick = (e) => run(e.currentTarget, async () => {
        if (!f.name.trim()) throw new Error('Enter a product name'); if (!(val(f.price) > 0)) throw new Error('Enter the price of 1 bottle'); if (!(val(f.vol) > 0)) throw new Error('Enter the litres per bottle');
        const n = Math.round(val(f.carton)), cpr = val(f.cprice), wh = n > 0 && cpr > 0 ? ru(cpr / n) : 0;
        const body = { name: f.name.trim(), volumeLitres: val(f.vol), packagingType: f.pk, sellingPrice: val(f.price), wholesalePrice: wh, reorderLevel: Math.round(val(f.reorder)), status: f.status, ...(f.sku.trim() && { sku: f.sku.trim() }), ...(n > 0 && { cartons: [{ name: 'Carton of ' + n, quantity: n, isDefault: true }] }) };
        const ls = lines.filter((l) => val(l.q) > 0).map((l) => ({ materialId: l.m, quantity: val(l.q) })); if (new Set(ls.map((l) => l.materialId)).size !== ls.length) throw new Error('List each material only once in the recipe');
        let created = false, wasNew = !p, id = p && p.id, reused = false;
        try {
          /* STEP 1: save the product on its own. It is kept even if the recipe step fails, and a retry updates it instead of making a second one. */
          if (!p) { const have = (await getProducts()).find((x) => String(x.name).trim().toLowerCase() === body.name.toLowerCase()); if (have) { p = have; id = have.id; reused = true; } }
          if (p) { await Api.put('/water/products/' + p.id, body); p = { ...p, ...body, id: p.id }; } else { const r = await Api.post('/water/products', { branchId: S.branch, ...body }); const np = (r.data && (r.data.product || r.data)) || {}; id = np.id || np._id; p = { ...np, ...body, id }; }
          created = true; try { localStorage.removeItem(DK); } catch (x) { /* ignore */ }
          try { if (id && window.WT.smode) window.WT.smode.set(id, f.smode); } catch (x) { /* ignore */ }
          if (photo && wasNew && id) { try { localStorage.setItem(A.imgKey(id), photo); localStorage.removeItem(A.imgKey('_new')); } catch (x) { /* quota */ } }
          /* STEP 2: the recipe. A failure here never loses the product. */
          let recErr = null;
          try { const now = JSON.stringify({ w: +val(f.water), x: +val(f.waste), l: ls.map((l) => [l.materialId, l.quantity]).sort() });
            if (ls.length && (now !== orig || reused)) { const r = (await Api.post(`/water/products/${id}/recipes`, { waterPerUnitLitres: val(f.water), wastagePercent: val(f.waste), lines: ls })).data.recipe; const rid = (r && r.id) || ((await Api.get('/water/products/' + id)).data.recipes || [])[0].id; await Api.post(`/water/products/${id}/recipes/${rid}/activate`, {}); } } catch (x) { recErr = x; }
          close();
          if (recErr) toast.warn('Product "' + body.name + '" is saved. The recipe was not: ' + ((recErr.errors && recErr.errors.length ? recErr.errors.map((q) => q.message || q).join(', ') : recErr.message) || 'unknown problem') + '. Open the product and tap Recipe.');
          else toast.ok(reused ? '"' + body.name + '" already existed, so it was updated.' : ls.length ? 'Saved. Product, prices and recipe are ready.' : 'Product saved. Set its recipe before bottling.');
          if (n > 0 && cpr > 0 && Math.abs(wh * n - cpr) > 0.01) toast.warn('Prices are kept per bottle, so this carton will sell at ' + money(ru(wh * n)));
        } finally { if (created && onSaved) onSaved(); }
      });
    });
    return sh;
  }

  /* ============================ BOTTLING: one tap + live animation ============================ */
  const PR = { tab: 'bottle' };
  const getBatch = async (id) => (await Api.get('/water/production/' + id)).data.batch;
  const tanksP = async () => list((await Api.get('/water/tanks', qs())).data.tanks || []);
  const label = () => String((S.profile && S.profile.name) || 'Six Star').slice(0, 14).toUpperCase();
  function sceneSvg() {
    const nm = label(), nm2 = nm.length > 12 ? nm.slice(0, 12) : nm, BODY = 'M-23,0 V-60 Q-23,-72 -13,-82 Q-9,-88 -9,-96 V-112 H9 V-96 Q9,-88 13,-82 Q23,-72 23,-60 V0 Q0,5 -23,0 Z';
    const bottle = (i) => `<g class="rbx" style="--d:${-i * 2}s"><g transform="translate(0,232)">
      <g class="rbs"><rect x="-2.4" y="-128" width="4.8" height="122" rx="2" fill="url(#rbwg)" opacity=".9"/><circle cx="0" cy="-8" r="6" fill="#bfe6ff" opacity=".7"/></g>
      <path d="${BODY}" fill="rgba(210,235,255,.28)"/><g clip-path="url(#rbclip)"><g class="rbw"><rect x="-24" y="-100" width="48" height="104" fill="url(#rbwg)"/><rect x="-24" y="-100" width="48" height="3" fill="#fff" opacity=".55"/><circle class="rbb1" cx="-8" cy="-10" r="1.6" fill="#fff" opacity=".7"/><circle class="rbb2" cx="7" cy="-6" r="1.2" fill="#fff" opacity=".7"/><circle class="rbb3" cx="1" cy="-4" r="1" fill="#fff" opacity=".7"/></g></g>
      <path d="${BODY}" fill="url(#rbglass)" stroke="#bcdcf7" stroke-width="1.2"/><path d="M-16,-62 Q-17,-70 -10,-78" stroke="#fff" stroke-width="2" fill="none" opacity=".5" stroke-linecap="round"/>
      <g class="rbc"><rect x="-10.5" y="-122" width="21" height="11" rx="2.5" fill="url(#rbcap)"/><g stroke="#0b4fb3" stroke-width=".8" opacity=".7"><path d="M-7,-121V-112M-3.5,-121V-112M0,-121V-112M3.5,-121V-112M7,-121V-112"/></g><rect x="-11.5" y="-112" width="23" height="2.2" rx="1" fill="#e2e8f0"/></g>
      <g class="rbl"><rect x="-23" y="-58" width="46" height="34" fill="url(#rblab)"/><path d="M-23,-58 H23 V-52 Q11,-47 0,-52 T-23,-52 Z" fill="#0b63ce"/><path d="M-23,-27 Q-11,-32 0,-27 T23,-27 V-24 H-23 Z" fill="#0b63ce"/><path d="M-17,-47 q3,-6 6,0 a3.4,3.4 0 1 1 -6,0z" fill="#1d8bf1"/><text x="3" y="-41" font-size="6.2" font-weight="900" fill="#0b2a52" text-anchor="middle" textLength="30" lengthAdjust="spacingAndGlyphs">${E(nm2)}</text><text x="0" y="-33" font-size="3.4" font-weight="700" fill="#0b63ce" text-anchor="middle" letter-spacing=".4">PURE DRINKING WATER</text></g>
      <rect x="-21" y="-66" width="5" height="64" rx="2.5" fill="#fff" opacity=".28"/><rect x="16" y="-60" width="4" height="58" rx="2" fill="#0b2a52" opacity=".12"/></g></g>`;
    return `<svg class="wbscene" viewBox="0 0 900 300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>
      <clipPath id="rbclip"><path d="${BODY}"/></clipPath>
      <linearGradient id="rbwg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a5e3ff"/><stop offset=".55" stop-color="#3fb0f5"/><stop offset="1" stop-color="#0f6fd0"/></linearGradient>
      <linearGradient id="rbglass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".25" stop-color="#fff" stop-opacity=".05"/><stop offset=".8" stop-color="#6bb4f0" stop-opacity=".08"/><stop offset="1" stop-color="#0b2a52" stop-opacity=".25"/></linearGradient>
      <linearGradient id="rbcap" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3b8cf5"/><stop offset=".45" stop-color="#1570ef"/><stop offset="1" stop-color="#0a4aa8"/></linearGradient>
      <linearGradient id="rblab" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e3f1ff"/></linearGradient>
      <linearGradient id="rbwall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9f2fb"/><stop offset="1" stop-color="#c7dcf0"/></linearGradient>
      <linearGradient id="rbsteel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a97a8"/><stop offset=".3" stop-color="#f1f5f9"/><stop offset=".6" stop-color="#cbd5e1"/><stop offset="1" stop-color="#7b8798"/></linearGradient>
      <linearGradient id="rbbelt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b5563"/><stop offset="1" stop-color="#1f2937"/></linearGradient>
      <linearGradient id="rbbox" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9a86b"/><stop offset="1" stop-color="#b9854a"/></linearGradient>
      <linearGradient id="rbfloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fb4c9"/><stop offset="1" stop-color="#6f879f"/></linearGradient></defs>
      <rect width="900" height="300" fill="url(#rbwall)"/><rect y="240" width="900" height="60" fill="url(#rbfloor)"/>
      <g opacity=".5" stroke="#fff"><path d="M0 70H900M0 130H900M0 190H900"/></g>
      <g><rect x="250" y="10" width="400" height="34" rx="8" fill="#0b2a52"/><text x="450" y="33" font-size="17" font-weight="900" text-anchor="middle" fill="#fff" letter-spacing="2">${E(nm)} · PURE WATER</text></g>
      <rect x="196" y="40" width="104" height="50" rx="10" fill="url(#rbsteel)" stroke="#94a3b8"/><rect x="206" y="48" width="64" height="18" rx="5" fill="#0b63ce"/><text x="238" y="61" font-size="10" font-weight="800" text-anchor="middle" fill="#fff">FILLER</text><circle cx="282" cy="58" r="7" fill="#e2e8f0" stroke="#64748b"/><circle cx="282" cy="58" r="2.5" fill="#22c55e"/><rect x="236" y="90" width="8" height="6" fill="#94a3b8"/><path d="M228 96h24l-4 8h-16z" fill="#cbd5e1" stroke="#64748b"/>
      <rect x="395" y="40" width="110" height="46" rx="10" fill="url(#rbsteel)" stroke="#94a3b8"/><text x="450" y="68" font-size="11" font-weight="800" text-anchor="middle" fill="#0b2a52">CAPPER</text><g class="rbhead"><rect x="443" y="86" width="14" height="14" fill="#475569"/><rect x="435" y="96" width="30" height="9" rx="2" fill="#94a3b8"/></g><path d="M400 64 L372 64 V92" stroke="#94a3b8" stroke-width="7" fill="none" stroke-linecap="round"/><g fill="#1570ef"><rect x="364" y="92" width="16" height="9" rx="2"/><rect x="364" y="102" width="16" height="9" rx="2" opacity=".8"/></g>
      <rect x="596" y="128" width="40" height="104" rx="8" fill="url(#rbsteel)" stroke="#94a3b8"/><rect x="664" y="150" width="40" height="82" rx="8" fill="url(#rbsteel)" stroke="#94a3b8"/><text x="616" y="122" font-size="10" font-weight="800" text-anchor="middle" fill="#0b2a52">LABELLER</text><g class="rbreel"><circle cx="616" cy="152" r="14" fill="#fff" stroke="#94a3b8" stroke-width="3"/><circle cx="616" cy="152" r="4" fill="#64748b"/><path d="M616 138V166M602 152H630" stroke="#cbd5e1" stroke-width="2.5"/></g><rect x="672" y="176" width="26" height="30" rx="3" fill="#0b63ce"/><rect x="676" y="182" width="18" height="3" fill="#fff" opacity=".8"/>
      <rect x="0" y="232" width="900" height="16" fill="url(#rbbelt)"/><line x1="0" y1="239" x2="900" y2="239" stroke="#9ca3af" stroke-width="3" stroke-dasharray="16 14" class="wbelt"/><rect x="0" y="248" width="900" height="5" fill="#0f172a" opacity=".25"/><g fill="#6b7280"><rect x="40" y="248" width="8" height="36"/><rect x="300" y="248" width="8" height="36"/><rect x="560" y="248" width="8" height="36"/><rect x="820" y="248" width="8" height="36"/></g>
      ${[0, 1, 2, 3].map(bottle).join('')}
      <g><path d="M768 182 L778 160 H872 L882 182 V266 H768 Z" fill="url(#rbbox)" stroke="#8b5e2b" stroke-width="2"/><path d="M768 182 H882" stroke="#8b5e2b" stroke-width="2"/><rect x="788" y="196" width="74" height="26" rx="4" fill="#fff" opacity=".92"/><text x="825" y="210" font-size="9" font-weight="900" text-anchor="middle" fill="#0b2a52" textLength="62" lengthAdjust="spacingAndGlyphs">${E(nm)}</text><text x="825" y="219" font-size="5.5" font-weight="700" text-anchor="middle" fill="#0b63ce" letter-spacing=".5">DRINKING WATER</text><g class="rbtops" fill="#1570ef"><circle cx="792" cy="170" r="5"/><circle cx="806" cy="170" r="5"/><circle cx="820" cy="170" r="5"/><circle cx="834" cy="170" r="5"/><circle cx="848" cy="170" r="5"/><circle cx="862" cy="170" r="5"/></g></g>
      <text x="825" y="155" font-size="10" font-weight="800" text-anchor="middle" fill="#0b2a52">PACKING</text></svg>`;
  }
  V.production = async (pg) => {
    if (location.hash.split('/')[2]) PR.tab = 'all';
    pg.innerHTML = `<div class="wt-hubtabs two"><button data-t="bottle" class="${PR.tab === 'bottle' ? 'on' : ''}"><i>${IC('factory', 18)}</i><span><b>Bottling</b><small>start a batch in one tap</small></span></button><button data-t="all" class="${PR.tab === 'all' ? 'on' : ''}"><i>${IC('layers', 18)}</i><span><b>All batches</b><small>every step, advanced</small></span></button></div><div id="pbx"></div>`;
    const box = $('#pbx', pg), again = () => V.production(pg);
    pg.querySelectorAll('.wt-hubtabs [data-t]').forEach((b) => b.onclick = () => { PR.tab = b.dataset.t; setHash('#/production'); again(); });
    if (PR.tab === 'all') { box.dataset.inner = '1'; return origProd(box); }
    const { data } = await Api.get('/water/production', { ...qs(), limit: 40 }); const items = list(data.batches || data);
    const waiting = items.filter((b) => ['DRAFT', 'APPROVED', 'IN_PROGRESS', 'INSPECTION'].includes(b.status) || (b.status === 'COMPLETED' && b.awaitingTransferUnits > 0)), recent = items.filter((b) => b.status === 'COMPLETED' && !(b.awaitingTransferUnits > 0)).slice(0, 6);
    const drafts = window.WT.drafts ? await window.WT.drafts.list() : [];
    const act = (b) => (b.status === 'INSPECTION' ? 'Count bottles' : b.status === 'COMPLETED' ? 'Add to stock' : 'Continue bottling');
    box.innerHTML = `<div class="wt-card wt-hero"><div class="hl"><h2>Bottle a new batch</h2><p>Choose the product and how many. Watch it fill, cap and label. Then add the bottles to stock.</p><button class="wt-btn aq big" id="bgo">${IC('factory', 22)} Start bottling</button></div><div class="hr">${sceneSvg()}</div></div>
      ${drafts.length ? `<h3 class="wt-h2">Drafts <span class="chip warn">${drafts.length}</span></h3><div class="wt-grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${drafts.map((x) => `<div class="wt-card hrc"><div class="hrt"><div style="flex:1;min-width:0"><b>${E(x.productName || 'Draft batch')}</b><div class="mut sm">${fmt(x.units)} bottles · saved ${dt(x.savedAt)}</div></div>${pill('Draft', 'warn')}</div><div style="display:flex;gap:8px;margin-top:10px"><button class="wt-btn" data-dr="${x.id}" style="flex:1">${IC('factory', 18)} Edit / Complete</button><button class="wt-btn bad" data-dd="${x.id}">Delete</button></div></div>`).join('')}</div>` : ''}
      ${waiting.length ? `<h3 class="wt-h2">Waiting for you</h3><div class="wt-grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${waiting.map((b) => `<div class="wt-card hrc"><div class="hrt"><div class="pbimg">${imgOf({ id: b.product.id, name: b.product.name, volumeLitres: b.product.volumeLitres })}</div><div style="flex:1;min-width:0"><b>${E(b.batchNo)}</b><div class="mut sm">${E(b.product.name)} · ${fmt(b.plannedUnits)} bottles</div></div>${pill(nice(b.status), 'warn')}</div><button class="wt-btn" data-b="${b.id}" style="width:100%;margin-top:10px">${IC('factory', 18)} ${act(b)}</button></div>`).join('')}</div>` : ''}
      ${recent.length ? `<h3 class="wt-h2">Recently finished</h3><div class="wt-card">${recent.map((b) => `<div class="wt-row"><div class="pbimg sm">${imgOf({ id: b.product.id, name: b.product.name, volumeLitres: b.product.volumeLitres })}</div><div style="flex:1;min-width:0"><b>${E(b.product.name)}</b> <span class="mut sm">${E(b.batchNo)}</span><div class="mut sm">${dt(b.createdAt)}</div></div><div style="text-align:right"><b>${fmt(b.inspection ? b.inspection.acceptedUnits : b.plannedUnits)}</b><div class="mut sm">${b.result ? money(b.result.costPerAcceptedUnit) + ' each' : 'bottles'}</div></div></div>`).join('')}</div>` : ''}`;
    $('#bgo', box).onclick = () => wizard(again);
    box.querySelectorAll('[data-dr]').forEach((b) => b.onclick = () => wizard(again, drafts.find((x) => x.id === b.dataset.dr)));
    box.querySelectorAll('[data-dd]').forEach((b) => b.onclick = async () => { if (!confirm('Delete this draft?')) return; await window.WT.drafts.remove(b.dataset.dd); toast.ok('Draft deleted'); again(); });
    box.querySelectorAll('[data-b]').forEach((b) => b.onclick = () => runBatch({ batchId: b.dataset.b }, again));
  };

  async function wizard(done, pre) {
    const [prods, tanks] = await Promise.all([getProducts(), tanksP()]); const act = prods.filter((p) => !p.status || p.status === 'active');
    if (!act.length) { toast.warn('Add a product first.'); location.hash = '#/catalog/products'; return; }
    const pur = tanks.filter((t) => t.kind === 'PURIFIED').sort((a, b) => (b.availableLitres != null ? b.availableLitres : b.currentLitres) - (a.availableLitres != null ? a.availableLitres : a.currentLitres));
    const f = { productId: (pre && act.find((p) => p.id === pre.productId) ? pre.productId : (act.find((p) => p.hasActiveRecipe) || act[0]).id), units: pre ? String(pre.units || '') : '', tankId: (pre && pur.find((t) => t.id === pre.tankId) ? pre.tankId : (pur[0] || {}).id) || '' }; let ok = false;
    sheet(pre ? 'Edit draft' : 'Start bottling', `<div id="wz"><label class="wt-lab">1. What are you bottling?</label><div class="wt-pick" data-pick="productId">${act.map((p) => `<button data-id="${p.id}" class="${p.id === f.productId ? 'on' : ''}" style="min-width:150px"><div style="height:74px;display:grid;place-items:center">${imgOf(p).replace('<svg', '<svg style="height:70px;width:44px"')}</div><b>${E(p.name)}</b><small>${fmt(p.volumeLitres, 3)} L${p.hasActiveRecipe ? '' : ' · no recipe'}</small></button>`).join('')}</div>
      <label class="wt-lab">2. How many bottles?</label><input data-k="units" class="wt-big" inputmode="numeric" placeholder="0" value="${E(f.units)}"><div class="wt-chips" id="uc" style="margin:8px 0 0"></div>
      ${pur.length > 1 ? `<label class="wt-lab">Take clean water from</label><select data-k="tankId">${pur.map((t) => `<option value="${t.id}" ${t.id === f.tankId ? 'selected' : ''}>${E(t.name)} · ${L(t.availableLitres != null ? t.availableLitres : t.currentLitres)} L ready</option>`).join('')}</select>` : ''}
      <div id="avl" class="wt-sum" style="margin-top:14px"></div></div><button class="wt-btn aq big wt-run" id="go" disabled>${IC('factory', 22)} Start bottling</button><button class="wt-btn sec" id="sd" style="width:100%;margin-top:8px">${IC('layers', 18)} Save as draft</button>`, (d, close) => {
      const prod = () => act.find((p) => p.id === f.productId);
      const chips = () => { const p = prod(), n = p.defaultCartonSize > 1 ? p.defaultCartonSize : 0, opts = n ? [[n, '1 carton'], [n * 5, '5 cartons'], [n * 10, '10 cartons'], [n * 20, '20 cartons']] : [[50, '50'], [100, '100'], [250, '250'], [500, '500']]; $('#uc', d).innerHTML = opts.map(([u, t]) => `<button type="button" data-u="${u}">${t}${n ? ' · ' + u : ''}</button>`).join(''); d.querySelectorAll('[data-u]').forEach((b) => b.onclick = () => { f.units = b.dataset.u; $('[data-k="units"]', d).value = f.units; chk(); }); };
      const RI = {}; let seq = 0, tm = null;
      const recInfo = async (p) => { if (RI[p.id]) return RI[p.id]; let r = { w: +p.volumeLitres || 0, x: 0 }; try { const dd = (await Api.get('/water/products/' + p.id)).data, rs = dd.recipes || [], c = rs.find((q) => q.id === p.currentRecipeId) || rs[0]; if (c) r = { w: +c.waterPerUnitLitres || r.w, x: 0 }; } catch (e) { /* estimate only */ } return (RI[p.id] = r); };
      const tankAvail = () => { const t = pur.find((x) => x.id === f.tankId) || pur[0]; return t ? (t.availableLitres != null ? t.availableLitres : t.currentLitres) : null; };
      const waterRows = (w, exact) => { const av = tankAvail(), left = av == null ? null : ru(av - w); return `<h4>This batch uses</h4><div class="row"><span>Clean water${exact ? '' : ' (estimate)'}</span><b>${L(w)} L</b></div>${av == null ? '' : `<div class="row"><span>In the clean tank now</span><b>${L(av)} L</b></div><div class="row"><span>Left in the clean tank after</span><b style="color:${left < 0 ? '#ff8a8a' : '#7dffb0'}">${L(left)} L</b></div>${left < 0 ? `<div class="warn" style="margin-top:6px">Not enough clean water. Short by ${L(-left)} L</div>` : ''}`}`; };
      const chk = async () => { const el = $('#avl', d), go = $('#go', d), p = prod(), u = Math.round(val(f.units)), my = ++seq; ok = false; go.disabled = true; clearTimeout(tm);
        if (!p.hasActiveRecipe) { el.innerHTML = `<div class="warn">This product has no recipe yet, so we do not know what it uses.</div><button class="wt-btn" id="sr" style="margin-top:8px">${IC('flask', 16)} Set recipe now</button>`; $('#sr', d).onclick = () => { close(); productSheet(p, 'recipe', () => wizard(done)); }; return; }
        if (!u) { const av = tankAvail(); el.innerHTML = '<div class="mut">Enter how many bottles to make, or tap a quick amount.</div>' + (av != null ? `<div class="row" style="margin-top:6px"><span>In the clean tank now</span><b>${L(av)} L</b></div>` : ''); return; }
        const ri = await recInfo(p); if (my !== seq) return; const est = ru(u * ri.w), left0 = tankAvail() == null ? 0 : tankAvail() - est;
        el.innerHTML = waterRows(est, false) + '<div class="mut" style="margin-top:6px">Checking materials...</div>'; if (left0 < 0) return;
        tm = setTimeout(async () => {
          try { const { data } = await Api.get(`/water/products/${f.productId}/requirements`, { units: u, ...(f.tankId && { tankId: f.tankId }) }); if (my !== seq) return; const r = data.requirements || data, mats = list(r.materials || []), sh = r.shortages || [], w = r.waterLitres != null ? r.waterLitres : r.water != null ? r.water : est, left = tankAvail() == null ? 0 : tankAvail() - w;
            el.innerHTML = `${waterRows(w, true)}${mats.map((m) => `<div class="row"><span>${E(m.name)}</span><b>${num(m.quantity || m.required, 3)} ${E(m.stockUnit || m.unit || '')}</b></div>`).join('')}${sh.length ? `<div class="warn" style="margin-top:8px">Not enough: ${sh.map((x) => E(x.name || x.message || x)).join(', ')}</div><button class="wt-btn" id="bs" style="margin-top:8px">${IC('truck', 16)} Buy stock</button>` : left < 0 ? '' : '<div class="ok" style="margin-top:8px">Everything needed is in stock</div>'}`;
            const bs = $('#bs', d); if (bs) bs.onclick = () => { close(); location.hash = '#/catalog/materials'; }; ok = !sh.length && left >= 0; go.disabled = !ok; } catch (e) { if (my === seq) el.innerHTML = `<div class="warn">${E(e.message)}</div>`; } }, 220); };
      bind(d, f, (k) => { if (k === 'productId') chips(); if (['productId', 'units', 'tankId'].includes(k)) chk(); }); chips(); chk();
      $('#sd', d).onclick = async () => { const u = Math.round(val(f.units)); if (!u || u < 1) { toast.warn('Enter how many bottles first.'); return; } await window.WT.drafts.save({ id: pre && pre.id, productId: f.productId, productName: prod().name, units: u, tankId: f.tankId }); close(); toast.ok('Draft saved. Find it under Drafts.'); if (done) done(); };
      $('#go', d).onclick = () => { if (!ok) return; close(); runBatch({ productId: f.productId, units: Math.round(val(f.units)), tankId: f.tankId, product: prod(), draftId: pre && pre.id }, done); };
    });
  }

  async function runBatch(ctx, done) {
    const ov = document.createElement('div'); ov.className = 'wt-bot'; document.body.appendChild(ov);
    ov.innerHTML = `<div class="bx"><div class="hd"><div class="pimg" id="pimg"></div><div style="flex:1;min-width:0"><h2 id="bt">Getting ready...</h2><p id="bs">Checking the recipe and your stock</p></div></div><div class="scn">${sceneSvg()}</div><div class="prog"><i id="bp"></i></div><div class="cnt"><b id="bc">0</b><span> of <em id="bu">${ctx.units || '...'}</em> bottles</span></div><div id="fin"></div></div>`;
    const msg = (t, s) => { $('#bt', ov).textContent = t; if (s != null) $('#bs', ov).textContent = s; }, pct = (p) => { $('#bp', ov).style.width = p + '%'; };
    const fin = (h) => { $('#fin', ov).innerHTML = h; }, close = () => { ov.remove(); if (done) done(); };
    try {
      let b; pct(6);
      const animate = (u, dur, from, to, until) => new Promise((res) => { const t0 = performance.now(); let doneAt = null, base = 0; const step = (t) => { if (ov.classList.contains('err') || !ov.isConnected) return res(); let k = Math.min(1, (t - t0) / dur);
        if (until) { if (doneAt == null && until.settled) { doneAt = t; base = Math.min(k, 0.92); } if (doneAt == null) k = Math.min(k, 0.92); else k = Math.min(1, base + (1 - base) * Math.min(1, (t - doneAt) / 600)); }
        pct(from + (to - from) * k); $('#bc', ov).textContent = fmt(k >= 1 ? u : Math.floor(u * k)); msg(b.batchNo, k < 0.55 ? 'Filling bottles with clean water' : k < 0.8 ? 'Fitting the caps' : k < 1 ? 'Labelling and packing' : 'Done'); if (k < 1) requestAnimationFrame(step); else res(); }; requestAnimationFrame(step); });
      if (ctx.batchId) b = await getBatch(ctx.batchId); else { b = (await Api.post('/water/production', { productId: ctx.productId, plannedUnits: ctx.units, tankId: ctx.tankId }, { idempotencyKey: ctx.draftId ? 'draft-' + ctx.draftId : KEY() })).data.batch; if (ctx.draftId && window.WT.drafts) await window.WT.drafts.remove(ctx.draftId); b = await getBatch(b.id); }
      $('#pimg', ov).innerHTML = imgOf({ id: b.product.id, name: b.product.name, volumeLitres: b.product.volumeLitres }); $('#bu', ov).textContent = fmt(b.plannedUnits); msg(b.batchNo, b.product.name); pct(12);
      const first = b.status;
      if (b.status === 'DRAFT') { msg(b.batchNo, 'Approving the batch'); await Api.post(`/water/production/${b.id}/approve`, {}, { idempotencyKey: 'appr-' + b.id }); b = await getBatch(b.id); if (b.status === 'DRAFT') throw new Error('A manager must approve this batch first. It is saved. Come back and tap Continue bottling.'); }
      pct(18);
      if (b.status === 'APPROVED') { msg(b.batchNo, 'Starting the line'); await Api.post(`/water/production/${b.id}/start`, {}, { idempotencyKey: 'start-' + b.id }); b = await getBatch(b.id); }
      pct(24);
      let units = b.plannedUnits;
      if (b.status === 'IN_PROGRESS') {
        /* the line starts moving NOW and keeps going while the stock is taken, so the client always sees the bottling */
        msg(b.batchNo, 'Bottling ' + fmt(units) + ' bottles');
        const dur = Math.min(12000, Math.max(6500, units * 40));
        const gate = { settled: false }; const rec = Api.post(`/water/production/${b.id}/record`, { startedUnits: b.plannedUnits }, { idempotencyKey: 'rec-' + b.id }).then(async () => { b = await getBatch(b.id); gate.settled = true; }, (e) => { gate.settled = true; throw e; });
        await Promise.all([rec, animate(units, dur, 24, 100, gate)]);
      } else if (b.status === 'INSPECTION' || b.status === 'COMPLETED') {
        units = (b.consumption || {}).startedUnits || b.plannedUnits; msg(b.batchNo, 'This batch was bottled earlier. Loading the count'); await animate(units, 2800, 60, 100);
      } else pct(100);
      units = (b.consumption || {}).startedUnits || b.plannedUnits;
      $('#bc', ov).textContent = fmt(units); pct(100); ov.classList.add('done');
      if (b.status === 'INSPECTION') {
        const reqs = b.qualityRequirements || [];
        msg('Batch finished bottling', b.batchNo + ' · ' + b.product.name);
        fin(`<div class="wt-done"><div class="chk">${IC('checkc', 54)}</div><h2>Batch ${E(b.batchNo)} finished bottling</h2><p>${fmt(units)} × ${E(b.product.name)} filled, capped and labelled.</p>
          <div class="wt-f" style="text-align:left"><div><label>Damaged or leaking bottles</label><input id="rj" class="wt-big" inputmode="numeric" value="0"></div><div><label>Put the good bottles in</label><select id="loc"><option value="SHOP_FLOOR">Shop floor</option><option value="WAREHOUSE">Warehouse</option><option value="HOLDING">Holding</option></select></div><div id="rjw" style="grid-column:1/-1" hidden><label>What was wrong?</label><input id="why" placeholder="e.g. leaking caps"></div></div>
          ${reqs.length ? `<details class="wt-qc"><summary>${reqs.length} quality checks (all passed)</summary>${reqs.map((r, i) => `<label class="wt-row" style="cursor:pointer"><input type="checkbox" data-c="${i}" checked style="width:20px;height:20px"><span style="flex:1">${E(r.item || r.name || r)}</span></label>`).join('')}</details>` : ''}
          <button class="wt-btn aq big" id="stk">${IC('box', 22)} Add <span id="acc">${fmt(units)}</span> bottles to stock</button></div>`);
        const upd = () => { const r = Math.max(0, Math.min(units, Math.round(val($('#rj', ov).value)))); $('#acc', ov).textContent = fmt(units - r); $('#rjw', ov).hidden = r <= 0; };
        $('#rj', ov).oninput = upd;
        $('#stk', ov).onclick = (e) => run(e.currentTarget, async () => { const r = Math.round(val($('#rj', ov).value)); if (r < 0 || r > units) throw new Error('Damaged bottles must be between 0 and ' + units); if (r > 0 && ($('#why', ov).value || '').trim().length < 2) throw new Error('Say what was wrong with the damaged bottles');
          const checklist = reqs.map((q, i) => ({ item: String(q.item || q.name || q), passed: !!($(`[data-c="${i}"]`, ov) || {}).checked }));
          await Api.post(`/water/production/${b.id}/inspect`, { acceptedUnits: units - r, rejectedUnits: r, ...(r > 0 && { rejectReasons: [{ reason: $('#why', ov).value.trim(), units: r }] }), ...(checklist.length && { checklist }) }, { idempotencyKey: 'insp-' + b.id });
          await toStock(b, $('#loc', ov).value); });
      } else if (b.status === 'COMPLETED' && b.awaitingTransferUnits > 0) {
        msg('Ready for stock', b.batchNo + ' · ' + b.product.name);
        fin(`<div class="wt-done"><div class="chk">${IC('checkc', 54)}</div><h2>${fmt(b.awaitingTransferUnits)} bottles are ready</h2><p>${E(b.product.name)} · ${E(b.batchNo)}</p><div class="wt-f" style="text-align:left"><div><label>Put them in</label><select id="loc"><option value="SHOP_FLOOR">Shop floor</option><option value="WAREHOUSE">Warehouse</option><option value="HOLDING">Holding</option></select></div></div><button class="wt-btn aq big" id="stk">${IC('box', 22)} Add ${fmt(b.awaitingTransferUnits)} bottles to stock</button></div>`);
        $('#stk', ov).onclick = (e) => run(e.currentTarget, () => toStock(b, $('#loc', ov).value));
      } else throw new Error('This batch is "' + nice(b.status) + '". Open All batches to continue it.');
      async function toStock(bb, loc) { const cur = await getBatch(bb.id); const n = cur.awaitingTransferUnits != null ? cur.awaitingTransferUnits : units; if (n > 0) await Api.post('/water/finished-goods/receipts', { batchId: bb.id, units: n, location: loc }, { idempotencyKey: 'fg-' + bb.id }); const last = await getBatch(bb.id).catch(() => cur);
        msg('Added to stock', ''); fin(`<div class="wt-done"><div class="chk ok">${IC('checkc', 54)}</div><h2>${fmt(n)} bottles added to stock</h2><p>${E(bb.product.name)}${last.result ? ' · cost ' + money(last.result.costPerAcceptedUnit) + ' per bottle' : ''}</p><div class="wt-dbtn"><button class="wt-btn aq" id="sl">${IC('pos', 18)} Sell now</button><button class="wt-btn sec" id="ag">${IC('factory', 18)} Bottle another batch</button><button class="wt-btn sec" id="cl">Close</button></div></div>`);
        $('#sl', ov).onclick = () => { ov.remove(); location.hash = '#/sell'; }; $('#ag', ov).onclick = () => { ov.remove(); if (done) done(); wizard(done); }; $('#cl', ov).onclick = close; toast.ok(fmt(n) + ' bottles added to stock'); }
    } catch (e) {
      msg('Could not finish', ''); ov.classList.add('err');
      fin(`<div class="wt-done"><div class="chk bad">${IC('warn', 54)}</div><h2>Something stopped the batch</h2><p>${E((e.errors && e.errors.length ? e.errors.map((x) => x.message || x).join(', ') : e.message) || 'Please try again')}</p><div class="wt-dbtn"><button class="wt-btn sec" id="cl">Close</button><button class="wt-btn" id="ab">Open all batches</button></div></div>`);
      $('#cl', ov).onclick = close; $('#ab', ov).onclick = () => { PR.tab = 'all'; ov.remove(); if (done) done(); };
    }
  }

  /* ============================ SALES: new sale + history in one page ============================ */
  const SL = { tab: 'new' };
  V.sell = async (pg) => {
    if (pg.dataset.inner) return origSell(pg);
    { const h2 = location.hash.split('/')[2]; SL.tab = h2 === 'history' ? 'history' : h2 === 'hold' ? 'hold' : 'new'; }
    pg.innerHTML = `<div class="wt-hubtabs"><button data-t="new" class="${SL.tab === 'new' ? 'on' : ''}"><i>${IC('pos', 18)}</i><span><b>Sale</b><small>refill, bottles, cartons</small></span></button><button data-t="hold" class="${SL.tab === 'hold' ? 'on' : ''}"><i>${IC('clock', 18)}</i><span><b>Hold Sales <em class="hcnt chip warn" hidden></em></b><small>parked sales</small></span></button><button data-t="history" class="${SL.tab === 'history' ? 'on' : ''}"><i>${IC('receipt', 18)}</i><span><b>Sales history</b><small>receipts, returns, voids</small></span></button></div><div id="sbx"></div>`;
    const box = $('#sbx', pg); box.dataset.inner = '1';
    pg.querySelectorAll('.wt-hubtabs [data-t]').forEach((b) => b.onclick = () => { SL.tab = b.dataset.t; setHash('#/sell/' + SL.tab); V.sell(pg); });
    if (window.WT.hold) window.WT.hold.badge();
    if (SL.tab === 'hold') { if (window.WT.hold) return window.WT.hold.view(box); }
    if (SL.tab === 'new') return origSell(box);
    try { const { data } = await Api.get('/water/sales', { ...qs(), limit: 60 }); const items = list(data.sales || data), t0 = new Date(); t0.setHours(0, 0, 0, 0); const td = items.filter((s) => s.status !== 'VOIDED' && new Date(s.soldAt) >= t0);
      box.innerHTML = `<div class="wt-kpi" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">${O.kpi('Sales today', fmt(td.length), 'completed', '#1570ef')}${O.kpi('Money today', money(td.reduce((a, s) => a + (s.total || 0), 0)), 'all payment types', '#2fc255')}${O.kpi('On account today', money(td.reduce((a, s) => a + (s.onCredit || 0), 0)), 'still to collect', '#ffb21f')}</div><div id="hist"></div>`; } catch (e) { box.innerHTML = '<div id="hist"></div>'; }
    const h = $('#hist', box); h.dataset.inner = '1'; await origSales(h);
  };

  /* ============================ MINI NOTIFICATIONS (bell in the top bar) ============================ */
  const N = { items: [], unread: 0, seen: new Set(), first: true, off: false };
  const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : s < 86400 ? Math.floor(s / 3600) + ' h ago' : Math.floor(s / 86400) + ' d ago'; };
  const BELL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>';
  function mini(n) { document.querySelectorAll('.wt-mini').forEach((x) => x.remove()); const m = document.createElement('div'); m.className = 'wt-mini'; m.innerHTML = `<span class="d ${E(n.severity || 'info')}"></span><div><b>${E(n.title || 'Notification')}</b><small>${E(n.message || '')}</small></div>`; m.onclick = () => { m.remove(); location.hash = '#/x_notify'; }; document.body.appendChild(m); setTimeout(() => m.classList.add('in'), 20); setTimeout(() => { m.classList.remove('in'); setTimeout(() => m.remove(), 300); }, 7000); }
  /* Same look and behaviour as the main POS bell (js/core/notifications.js). */
  const SOUND = 'pos.notifSound';
  const soundOn = () => { try { return localStorage.getItem(SOUND) !== 'off'; } catch (e) { return true; } };
  let actx = null;
  const unlock = () => { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; try { actx = actx || new AC(); if (actx.state === 'suspended') actx.resume().catch(() => {}); } catch (e) { /* no audio */ } };
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, unlock, true));
  function ping() { if (!soundOn() || !actx || actx.state !== 'running') return; const t = actx.currentTime; [[880, 0], [1318.5, 0.14]].forEach(([f, d]) => { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.35, t + d + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.26); o.connect(g).connect(actx.destination); o.start(t + d); o.stop(t + d + 0.3); }); }
  function drawBell() { const w = $('#wt-bell'); if (!w) return; const b = $('.notif-badge', w); b.hidden = !N.unread; b.textContent = N.unread > 9 ? '9+' : N.unread; if (!$('.notif-dropdown', w).hidden) drawPanel(); }
  function drawPanel() {
    const pn = $('#wt-bell .notif-dropdown');
    pn.innerHTML = `<div class="notif-dropdown-head"><span>Notifications</span><span><button class="btn-link" type="button" id="ns">Sound: ${soundOn() ? 'on' : 'off'}</button>${N.unread ? ' <button class="btn-link" type="button" id="mr">Mark all read</button>' : ''}</span></div>
      <div class="notif-dropdown-list">${N.items.length ? N.items.map((n) => `<button type="button" class="notif-item ${n.readAt ? '' : 'unread'}" data-id="${E(n._id)}"><span class="notif-dot notif-dot-${E(n.severity || 'info')}"></span><span class="notif-item-body"><span class="notif-item-title">${E(n.title)}</span><span class="notif-item-message">${E(n.message || '')}</span><span class="notif-item-time">${ago(n.createdAt)}</span></span></button>`).join('') : '<div class="notif-empty">You\'re all caught up.</div>'}</div>
      <a class="notif-dropdown-foot" href="#/x_notify">View all notifications</a>`;
    pn.querySelectorAll('.notif-item').forEach((r) => r.onclick = async () => { pn.hidden = true; try { await Api.post(`/notifications/${r.dataset.id}/read`); } catch (e) { /* non-fatal */ } location.hash = '#/x_notify'; pull(); });
    $('#ns', pn).onclick = () => { try { localStorage.setItem(SOUND, soundOn() ? 'off' : 'on'); } catch (e) { /* ignore */ } unlock(); drawPanel(); ping(); };
    const mr = $('#mr', pn); if (mr) mr.onclick = async () => { try { await Api.post('/notifications/mark-all-read'); } catch (x) { toast.err(x.message); } pull(); };
    $('.notif-dropdown-foot', pn).onclick = () => { pn.hidden = true; };
  }
  async function pull() { if (N.off) return; try { const { data } = await Api.get('/notifications', { limit: 8, page: 1 }); N.items = data.items || []; N.unread = data.unreadCount || 0; const fresh = N.items.filter((n) => !N.seen.has(n._id)); N.items.forEach((n) => N.seen.add(n._id)); if (!N.first) { const u = fresh.find((n) => !n.readAt); if (u) { mini(u); ping(); } } N.first = false; drawBell(); } catch (e) { if (e && (e.status === 403 || e.status === 401)) { N.off = true; const w = $('#wt-bell'); if (w) w.remove(); } } }
  function mountBell() {
    const top = $('.wt-top'); if (!top || N.off || $('#wt-bell')) return;
    const w = document.createElement('div'); w.id = 'wt-bell'; w.className = 'wt-bellw';
    w.innerHTML = `<button type="button" class="btn btn-ghost btn-icon notif-bell-btn" title="Notifications" aria-label="Notifications">${BELL}<span class="notif-badge" hidden></span></button><div class="dropdown-menu notif-dropdown" hidden></div>`;
    top.insertBefore(w, $('#upd'));
    /* clicks inside stay inside, so redrawing the list never closes it */
    w.onclick = (e) => e.stopPropagation();
    $('.notif-bell-btn', w).onclick = () => { const pn = $('.notif-dropdown', w); pn.hidden = !pn.hidden; if (!pn.hidden) { drawPanel(); pull(); } };
    document.addEventListener('click', () => { $('.notif-dropdown', w).hidden = true; }); pull();
  }
  setInterval(() => { mountBell(); }, 1000); setInterval(() => { if (!document.hidden) pull(); }, 15000);
  window.WT.hub = { productSheet, runBatch, refreshProduction: () => { const pg = $('#pg'); if (pg) V.production(pg); } };
})();
