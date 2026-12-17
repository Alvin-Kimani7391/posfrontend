/* Six Star Water: HOLD SALES (park / resume / delete). Same behaviour as the shop till (js/pages/sales.js):
 * park an unfinished cart, serve someone else, resume later with every detail. Works online and offline:
 * parked sales live on THIS device in the same IndexedDB the offline layer uses ('wt-offline' > kv > 'hold'),
 * so they survive refreshes and restarts. Resuming keeps the parked copy until the sale is completed, and the sale
 * is sent with the key 'hold-<id>', so finishing a resumed sale can never create two transactions. */
(function () {
  if (!window.WT || !window.WT.core || window.WT.hold) return;
  const C = window.WT.core, O = window.WT.ops, { S, E, money, toast } = C, IC = window.WT.ic, $ = (s, r = document) => r.querySelector(s);
  const KEYN = 'hold', LS = 'wt.hold.v1';
  const clone = (v) => JSON.parse(JSON.stringify(v));
  let dbp; const db = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('wt-offline', 1); r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  async function load() {
    try { const d = await db(); const v = await new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(KEYN); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); if (Array.isArray(v)) return v; } catch (e) { /* fall back */ }
    try { return JSON.parse(localStorage.getItem(LS) || '[]'); } catch (e) { return []; }
  }
  async function save(list) {
    try { localStorage.setItem(LS, JSON.stringify(list)); } catch (e) { /* ignore */ }
    try { const d = await db(); await new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(list, KEYN); t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); return true; }
    catch (e) { return (() => { try { localStorage.getItem(LS); return true; } catch (x) { return false; } })(); }
  }
  const uid = () => 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const mine = (l) => l.filter((h) => !h.branch || !S.branch || h.branch === S.branch);
  const lineQty = (l) => l.kind === 'REFILL' ? l.qty : (l.units || 0) + (l.cartons || 0);
  const lineAmt = (l, wh) => { const p = wh && l.wh > 0 ? l.wh : l.price; if (l.kind === 'REFILL') return p * l.qty; const cp = l.wh > 0 && l.cartonSize ? l.wh * l.cartonSize : p * (l.cartonSize || 0); return p * (l.units || 0) + (l.cartons || 0) * cp; };

  async function count() { return mine(await load()).length; }
  async function remove(id) { const l = (await load()).filter((h) => h.id !== id); await save(l); badge(); }

  /** Park the sale on screen (T = the sale state of wt-sales.js). */
  async function park(T, after) {
    if (!T.cart.length) { toast.warn('Add something to the sale first.'); return; }
    const cu = T.custs.find((c) => c.id === T.cust), wh = !!(cu && cu.priceLevel === 'WHOLESALE');
    const total = Math.round(T.cart.reduce((s, l) => s + lineAmt(l, wh), 0) * 100) / 100;
    const label = (prompt('Name for this held sale (optional):', cu ? cu.name : '') || '').trim();
    const list = await load(), exist = T.heldId && list.find((h) => h.id === T.heldId);
    const rec = { id: exist ? exist.id : uid(), label: label || (cu ? cu.name : 'Held sale'), at: new Date().toISOString(), branch: S.branch, madeOffline: !!(window.WTOffline && window.WTOffline.status().offline), cart: clone(T.cart), cust: T.cust, custName: cu ? cu.name : '', pay: T.pay, ref: T.ref, phone: T.phone, paying: T.paying, ch: T.ch, mode: T.mode, total };
    const next = exist ? list.map((h) => (h.id === rec.id ? rec : h)) : [rec, ...list];
    if (!(await save(next))) { toast.err('Could not save on this device (storage full). The sale was NOT parked.'); return; }
    T.cart = []; T.cust = null; T.ref = ''; T.paying = ''; T.phone = ''; T.mref = null; T.heldId = null;
    toast.ok('Sale held. Find it under Hold Sales.'); badge(); if (after) after();
  }

  async function resume(id) {
    const T = window.WT.sellState, h = (await load()).find((x) => x.id === id); if (!h || !T) return;
    if (T.cart.length && !confirm('Replace the sale on screen with this held sale? Use "Hold sale" on the Sale tab first if you want to keep the current one.')) return;
    T.cart = clone(h.cart); T.cust = h.cust || null; T.pay = h.pay || 'CASH'; T.ref = h.ref || ''; T.phone = h.phone || ''; T.paying = h.paying || ''; T.ch = h.ch || T.ch; T.mode = h.mode || T.mode; T.mref = null; T.heldId = h.id;
    toast.ok('Held sale resumed'); location.hash = '#/sell/new'; if (!/sell\/new$/.test(location.hash)) window.dispatchEvent(new HashChangeEvent('hashchange'));
  }

  function badge() { count().then((n) => { document.querySelectorAll('[data-t="hold"] .hcnt').forEach((b) => { b.hidden = !n; b.textContent = n; }); }); }

  async function view(box) {
    const list = mine(await load()), T = window.WT.sellState || {}, dt = O.dt || ((d) => new Date(d).toLocaleString());
    box.innerHTML = list.length ? `<div class="wt-card">${list.map((h) => { const n = h.cart.reduce((a, l) => a + lineQty(l), 0);
      return `<div class="wt-row" data-id="${h.id}" style="align-items:flex-start;gap:10px"><div style="flex:1;min-width:0"><b>${E(h.label)}</b> ${h.madeOffline ? '<span class="chip warn">held offline</span>' : ''} ${T.heldId === h.id ? '<span class="chip">on screen</span>' : ''}
        <div class="mut sm">${E(h.custName || 'Walk-in')} · ${dt(h.at)} · ${n} item${n === 1 ? '' : 's'}</div>
        <div class="mut sm" style="margin-top:4px">${h.cart.map((l) => E(l.name) + ' × ' + (l.kind === 'REFILL' ? l.qty : [l.cartons ? l.cartons + ' carton' + (l.cartons > 1 ? 's' : '') : '', l.units ? l.units : ''].filter(Boolean).join(' + '))).join(' · ')}</div></div>
        <div style="text-align:right"><b>${money(h.total)}</b><div style="display:flex;gap:6px;margin-top:6px"><button class="wt-btn" data-a="res" style="padding:6px 12px">Resume</button><button class="wt-btn bad" data-a="del" style="padding:6px 12px">Delete</button></div></div></div>`; }).join('')}</div>`
      : `<div class="wt-card" style="text-align:center;padding:28px"><h3>No held sales</h3><p class="mut">Use <b>Hold sale</b> on the Sale tab to put the current sale aside and serve the next customer.</p></div>`;
    box.querySelectorAll('[data-id]').forEach((r) => {
      r.querySelector('[data-a="res"]').onclick = () => resume(r.dataset.id);
      r.querySelector('[data-a="del"]').onclick = async () => { if (!confirm('Delete this held sale? This cannot be undone.')) return; const T2 = window.WT.sellState; if (T2 && T2.heldId === r.dataset.id) T2.heldId = null; await remove(r.dataset.id); toast.ok('Held sale deleted'); view(box); };
    });
  }

  /* ---- production DRAFTS (unfinished bottling batches): saved on this device, editable, completed later online or offline ---- */
  const DK = 'pdrafts';
  async function dLoad() {
    try { const d = await db(); const v = await new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(DK); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); if (Array.isArray(v)) return v; } catch (e) { /* fall back */ }
    try { return JSON.parse(localStorage.getItem('wt.pdrafts.v1') || '[]'); } catch (e) { return []; }
  }
  async function dSave(list) {
    try { localStorage.setItem('wt.pdrafts.v1', JSON.stringify(list)); } catch (e) { /* ignore */ }
    try { const d = await db(); await new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(list, DK); t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); return true; } catch (e) { return true; }
  }
  window.WT.drafts = {
    list: async () => (await dLoad()).filter((x) => !x.branch || !S.branch || x.branch === S.branch),
    /** create (no id) or update (id) a draft; returns the saved draft */
    async save(d) { const all = await dLoad(), cur = d.id && all.find((x) => x.id === d.id), rec = { ...(cur || {}), ...d, id: (cur && cur.id) || uid(), branch: S.branch, savedAt: new Date().toISOString(), createdAt: (cur && cur.createdAt) || new Date().toISOString() }; await dSave(cur ? all.map((x) => (x.id === rec.id ? rec : x)) : [rec, ...all]); return rec; },
    async remove(id) { await dSave((await dLoad()).filter((x) => x.id !== id)); },
  };

  window.WT.hold = { park, resume, remove, view, count, badge, list: load };
  setInterval(badge, 4000); setTimeout(badge, 1500);
})();
