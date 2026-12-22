/* Raw materials catalogue: add any material/size with its units, plus per-material units, totals and stock adjustments. */
(function () {
  const C = window.WT.core, { Api, UI, E, S, sheet, money, toast, list } = C;
  const q = (s, r) => r.querySelector(s), qa = (s, r) => [...r.querySelectorAll(s)];
  const UNITS = ['pcs', 'roll', 'ml', 'l', 'kg', 'm'];
  const PACKS = ['carton', 'box', 'bale', 'pack', 'bag', 'roll', 'drum', 'bottle', 'pallet'];
  const num = (n) => Math.round((+n || 0) * 1000) / 1000;
  /* [name, units (first = default), sizes] */
  const CATALOGUE = [
    ['Bottles and containers', [['PET plastic bottle', 'pcs', ['250 ml', '300 ml', '500 ml', '750 ml', '1 L', '1.5 L', '2 L']], ['Large water container', 'pcs', ['5 L', '10 L', '20 L']], ['Refillable water bottle', 'pcs', ['18.9 L', '20 L']]]],
    ['Bottle closures and sealing materials', ['Bottle caps/tops', 'Tamper-evident cap seals', 'Neck shrink seals', 'Cap liners', 'Bottle plugs/inserts', 'Reusable dispenser bottle caps', 'Cap safety rings'].map((n) => [n, 'pcs'])],
    ['Labels and branding materials', [['Bottle labels', 'pcs'], ['Printed label rolls', 'roll'], ['Label stickers', 'pcs'], ['Front and back labels', 'pcs'], ['Waterproof labels', 'pcs'], ['Batch coding ink', 'ml'], ['Coding ink cartridges', 'pcs'], ['Printing ribbons', 'roll'], ['Label adhesive', 'kg,l']]],
    ['Cartons and secondary packaging', [['Cardboard cartons', 'pcs'], ['Carton boxes', 'pcs'], ['Carton dividers', 'pcs'], ['Shrink-wrap film', 'kg,roll'], ['Stretch film', 'kg,roll'], ['Plastic packaging bags', 'pcs'], ['Bottle carrying handles', 'pcs'], ['Carton sealing tape', 'roll'], ['Carton labels', 'pcs'], ['Packaging straps', 'm,roll']]],
  ];
  const opts = (a, sel) => [...new Set([sel, ...a].filter(Boolean))].map((u) => `<option ${u === sel ? 'selected' : ''}>${E(u)}</option>`).join('');
  const key = () => (Api.newIdempotencyKey ? Api.newIdempotencyKey() : String(Date.now() + Math.random()));
  const categories = async () => list((await Api.get('/water/material-categories')).data.categories || []);

  function openCatalogue(existing, done) {
    const have = new Set(existing.map((m) => m.name.toLowerCase()));
    const rows = [];
    const html = CATALOGUE.map(([cat, items]) => `<h4 class="rp-h">${E(cat)}</h4>` + items.map(([name, units, sizes]) => {
      const u = units.split(',');
      return (sizes || ['']).map((size) => {
        const full = size ? `${name} ${size}` : name, i = rows.push({ cat, name: full }) - 1, added = have.has(full.toLowerCase());
        return `<div data-row="${i}" style="border-bottom:1px solid var(--line);padding:6px 0"><label style="display:flex;gap:10px;align-items:center;margin:0"><input type="checkbox" data-c ${added ? 'disabled' : ''} style="width:20px;height:20px"><span style="flex:1">${E(full)}</span>${added ? '<span class="chip ok">Added</span>' : ''}</label>
          <div class="wt-f" data-d hidden style="margin-top:6px"><div><label>Base unit</label><select data-u>${opts(u, u[0])}</select></div><div><label>Bought in</label><select data-p><option value="">same as base</option>${opts(PACKS)}</select></div><div><label>Base units in 1 purchase unit</label><input data-n inputmode="decimal" placeholder="e.g. 500"></div><div><label>Low-stock alert at</label><input data-m inputmode="decimal"></div></div></div>`;
      }).join('');
    }).join('')).join('');
    const custom = `<h4 class="rp-h">Something else (own name, size or specification)</h4><div class="wt-f"><div><label>Name</label><input id="cn" placeholder="e.g. PET bottle 330 ml blue"></div><div><label>Category</label><select id="cc">${CATALOGUE.map(([c]) => `<option>${E(c)}</option>`).join('')}</select></div><div><label>Base unit</label><select id="cu">${opts(UNITS, 'pcs')}</select></div></div>`;
    sheet('Add from catalogue', `${html}${custom}<button class="wt-btn wt-run" id="save" style="margin-top:12px">Add selected materials</button>`, (d, close) => {
      qa('[data-row]', d).forEach((r) => { q('[data-c]', r).onchange = (e) => { q('[data-d]', r).hidden = !e.target.checked; }; });
      q('#save', d).onclick = async (ev) => {
        const btn = ev.currentTarget, picked = [];
        for (const r of qa('[data-row]', d)) {
          if (!q('[data-c]', r).checked) continue;
          const x = rows[r.dataset.row], unit = q('[data-u]', r).value, pack = q('[data-p]', r).value, n = +q('[data-n]', r).value, min = q('[data-m]', r).value;
          if (pack && !(n > 0)) return toast.err(`${x.name}: enter how many ${unit} are in 1 ${pack}`);
          picked.push({ ...x, row: r, body: { name: x.name, stockUnit: unit, ...(pack && { purchaseUnit: pack, conversionFactor: n }), ...(min !== '' && { minQty: +min }) } });
        }
        const cn = q('#cn', d).value.trim();
        if (cn) picked.push({ cat: q('#cc', d).value, name: cn, body: { name: cn, stockUnit: q('#cu', d).value } });
        if (!picked.length) return toast.err('Tick at least one material');
        btn.disabled = true;
        let ok = 0;
        try {
          const cats = await categories();
          for (const x of picked) {
            let c = cats.find((k) => k.name.toLowerCase() === x.cat.toLowerCase());
            if (!c) { c = (await Api.post('/water/material-categories', { name: x.cat })).data.category; cats.push(c); }
            await Api.post('/water/materials', { branchId: S.branch, categoryId: c.id, ...x.body }, { idempotencyKey: key() });
            ok += 1;
            if (x.row) { const b = q('[data-c]', x.row); b.checked = false; b.disabled = true; q('[data-d]', x.row).hidden = true; }
          }
          close(); toast.ok(`${ok} material(s) added`);
        } catch (e) { toast.err(`${ok} added, then stopped: ${e.message}`); btn.disabled = false; }
        done();
      };
    });
  }

  /* Extra block inside a material's sheet. */
  async function matExtra(d, m, close, done) {
    const box = document.createElement('div');
    q('#hist', d).before(box);
    try {
      const [cats, mv] = await Promise.all([categories(), Api.get(`/water/materials/${m.id}/movements`, { limit: 200 })]);
      const moves = list(mv.data.items || mv.data.movements || mv.data);
      const sum = (...t) => num(moves.filter((x) => t.includes(x.type)).reduce((a, x) => a + x.quantity, 0));
      const u = E(m.stockUnit);
      const totals = [['Purchased', num(sum('PURCHASE_RECEIPT') - sum('PURCHASE_RECEIPT_REVERSAL'))], ['Used in production', num(sum('PRODUCTION_CONSUMPTION') - sum('PRODUCTION_RETURN'))], ['Damaged / expired / wasted', sum('DAMAGE', 'EXPIRED', 'OTHER_ISSUE')], ['Remaining', num(m.currentQty)]];
      box.innerHTML = `<div class="wt-sum" style="margin:12px 0">${totals.map(([k, v]) => `<div class="row"><span>${k}</span><b>${v} ${u}</b></div>`).join('')}<div class="row"><span>Cost per ${u}</span><b>${m.averageCost == null ? '—' : money(m.averageCost)}</b></div>${moves.length >= 200 ? '<small class="mut">Totals cover the latest 200 movements.</small>' : ''}</div>
        <h4 class="rp-h">Units and details</h4><div class="wt-f"><div><label>Category</label><select id="xc">${cats.map((c) => `<option value="${c.id}" ${String(c.id) === String(m.categoryId) ? 'selected' : ''}>${E(c.name)}</option>`).join('')}</select></div><div><label>Bought in</label><select id="xp">${opts([m.stockUnit, ...PACKS], m.purchaseUnit)}</select></div><div><label>${u} in 1 purchase unit</label><input id="xn" inputmode="decimal" value="${E(m.conversionFactor)}"></div><div style="grid-column:1/-1"><label>Size / specification</label><input id="xs" maxlength="400" value="${E(m.notes)}"></div></div><button class="wt-btn sec" id="xsave" style="margin-top:8px">Save units and details</button>
        <h4 class="rp-h">Wastage, damage and adjustments</h4><div class="wt-f"><div><label>Type</label><select id="at"><option value="DAMAGE">Damaged</option><option value="OTHER_ISSUE">Wastage</option><option value="EXPIRED">Expired</option><option value="SUPPLIER_RETURN">Returned to supplier</option><option value="IN">Count correction: add</option><option value="OUT">Count correction: remove</option></select></div><div><label>Quantity (${u})</label><input id="aq" inputmode="decimal"></div><div style="grid-column:1/-1"><label>Reason</label><input id="ar" placeholder="At least 5 characters"></div></div><button class="wt-btn sec" id="asave" style="margin-top:8px">Save adjustment</button>`;
      const act = (id, fn, msg) => { q(id, box).onclick = async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(); close(); toast.ok(msg); done(); } catch (x) { toast.err(x.message); b.disabled = false; } }; };
      act('#xsave', () => { const pu = q('#xp', box).value, n = pu === m.stockUnit ? 1 : +q('#xn', box).value; if (!(n > 0)) throw new Error('Enter the conversion'); return Api.put('/water/materials/' + m.id, { categoryId: q('#xc', box).value, purchaseUnit: pu, conversionFactor: n, notes: q('#xs', box).value.trim() }); }, 'Saved');
      act('#asave', () => { const t = q('#at', box).value, count = t === 'IN' || t === 'OUT', qty = +q('#aq', box).value, reason = q('#ar', box).value.trim(); if (!(qty > 0) || reason.length < 5) throw new Error('Enter a quantity and a reason'); return Api.post(`/water/materials/${m.id}/adjust`, { category: count ? 'COUNT_CORRECTION' : t, quantity: qty, reason, ...(count && { direction: t }) }, { idempotencyKey: key() }); }, 'Stock adjusted');
    } catch (e) { box.innerHTML = `<p class="mut">Units and totals need a connection: ${E(e.message)}</p>`; }
  }

  window.WT.matExtra = matExtra;
  const view = window.WT.materialsView;
  window.WT.materialsView = async function (el, again) {
    await view(el, again);
    const bar = q('.wt-bar2', el);
    if (!bar || q('#cat', bar)) return;
    bar.insertAdjacentHTML('beforeend', '<button class="wt-btn aq" id="cat">Add from catalogue</button>');
    q('#cat', bar).onclick = async () => { try { const items = list((await Api.get('/water/materials', { branchId: S.branch, limit: 200 })).data.items || []); openCatalogue(items, () => (again ? again() : window.WT.materialsView(el))); } catch (e) { toast.err(e.message); } };
  };
})();
