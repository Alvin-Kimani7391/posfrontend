/**
 * cash-flow.js
 * Shared helpers for "where did the cash go" reporting:
 *
 *   CashFlow.PRESETS / rangeFor(key, from, to)   - Today, Yesterday, This week ... Custom
 *   CashFlow.filterBarHtml(id, state)            - the preset chips + custom dates (same look everywhere)
 *   CashFlow.bindFilterBar(root, id, state, fn)  - wires the chips / dates, calls fn() on every change
 *   CashFlow.loadPayouts({ from, to, branchId }) - every supplier payment + expense in the period
 *   CashFlow.payoutsForShift(shift, payouts)     - the cash-drawer payouts that belong to one shift
 *   CashFlow.shiftPayoutsHtml(res, opts)         - purchases paid / expenses paid block (shift detail, notification, close summary)
 *
 * Where the data comes from (all existing backend endpoints, nothing new is needed):
 *   - supplier payments : GET /supplier-finance/payments  (method, paidAt, createdBy, allocations)
 *   - expenses          : GET /expenses                   (paymentMethod, createdAt, createdBy)
 * A CASH payment / expense counts as "paid from the cash drawer" of the shift when the same person
 * who ran the shift recorded it, in the same branch, between the shift opening and closing.
 * The backend's expectedCash does not subtract these, so adjustedFigures() does it here.
 *
 * Money is in major units (KES / TZS), the same as /shifts, /purchases and /expenses return it.
 */
(function (window) {
  'use strict';

  const esc = (s) => window.UI.escapeHtml(s == null ? '' : String(s));
  const fm = (n) => window.UI.formatMoney(n);
  const idOf = (x) => (x && typeof x === 'object' ? x._id || x.id : x) || '';
  const nameOf = (x) => (x && typeof x === 'object' ? x.name || '' : '');

  /* ------------------------------------------------------------------ *
   * Dates and presets
   * ------------------------------------------------------------------ */
  const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const endOfDay = (d) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const startOfWeek = (d) => { const x = startOfDay(d); const dow = (x.getDay() + 6) % 7; return addDays(x, -dow); }; // Monday
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  const monthKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`; };
  const toInput = (d) => (d ? dayKey(d) : '');
  const fromInput = (s, end) => (s ? new Date(`${s}T${end ? '23:59:59.999' : '00:00:00'}`) : null);

  const PRESETS = [
    ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['lastweek', 'Last week'],
    ['7d', 'Last 7 days'], ['month', 'This month'], ['lastmonth', 'Last month'], ['30d', 'Last 30 days'],
    ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom'],
  ];

  /** { from: Date|null, to: Date|null } for a preset key. `custom` uses the given from/to (yyyy-mm-dd strings). */
  function rangeFor(key, customFrom, customTo) {
    const now = new Date();
    const today = startOfDay(now);
    switch (key) {
      case 'today': return { from: today, to: endOfDay(now) };
      case 'yesterday': return { from: addDays(today, -1), to: endOfDay(addDays(today, -1)) };
      case 'week': return { from: startOfWeek(now), to: endOfDay(now) };
      case 'lastweek': { const s = addDays(startOfWeek(now), -7); return { from: s, to: endOfDay(addDays(s, 6)) }; }
      case '7d': return { from: addDays(today, -6), to: endOfDay(now) };
      case 'month': return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: endOfDay(now) };
      case 'lastmonth': return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: endOfDay(new Date(now.getFullYear(), now.getMonth(), 0)) };
      case '30d': return { from: addDays(today, -29), to: endOfDay(now) };
      case 'year': return { from: new Date(now.getFullYear(), 0, 1), to: endOfDay(now) };
      case 'all': return { from: null, to: null };
      default: return { from: fromInput(customFrom, false), to: fromInput(customTo, true) };
    }
  }

  function rangeLabel(r) {
    if (!r.from && !r.to) return 'All time';
    const f = (d) => window.UI.formatDate(d);
    if (r.from && r.to && dayKey(r.from) === dayKey(r.to)) return f(r.from);
    return `${r.from ? f(r.from) : 'Start'} – ${r.to ? f(r.to) : 'now'}`;
  }

  /** Preset chips + two date boxes. `state` = { preset, from, to } (from/to are yyyy-mm-dd, used when preset is custom). */
  function filterBarHtml(id, state) {
    return `
      <div class="cf-bar" id="${id}">
        <div class="cf-chips">
          ${PRESETS.filter(([k]) => k !== 'custom').map(([k, l]) => `<button type="button" class="cf-chip ${state.preset === k ? 'active' : ''}" data-preset="${k}">${l}</button>`).join('')}
        </div>
        <div class="cf-dates">
          <label class="text-xs text-muted">From <input class="input" type="date" data-cf="from" value="${esc(state.from || '')}" /></label>
          <label class="text-xs text-muted">To <input class="input" type="date" data-cf="to" value="${esc(state.to || '')}" /></label>
        </div>
      </div>`;
  }

  function bindFilterBar(root, id, state, onChange) {
    const bar = root.querySelector(`#${id}`);
    if (!bar) return;
    const sync = () => {
      bar.querySelectorAll('.cf-chip').forEach((c) => c.classList.toggle('active', c.dataset.preset === state.preset));
      const r = rangeFor(state.preset, state.from, state.to);
      if (state.preset !== 'custom') {
        bar.querySelector('[data-cf="from"]').value = toInput(r.from);
        bar.querySelector('[data-cf="to"]').value = toInput(r.to);
      }
    };
    bar.querySelectorAll('.cf-chip').forEach((c) => c.addEventListener('click', () => { state.preset = c.dataset.preset; sync(); onChange(); }));
    bar.querySelectorAll('[data-cf]').forEach((inp) => inp.addEventListener('change', () => {
      state.from = bar.querySelector('[data-cf="from"]').value;
      state.to = bar.querySelector('[data-cf="to"]').value;
      state.preset = 'custom';
      sync(); onChange();
    }));
    sync();
  }

  /* ------------------------------------------------------------------ *
   * Loading payments and expenses
   * ------------------------------------------------------------------ */
  const METHOD_LABEL = { CASH: 'Cash', MPESA: 'M-PESA', CARD: 'Card', BANK: 'Bank', CHEQUE: 'Cheque', CREDIT: 'Credit', OTHER: 'Other' };
  const methodLabel = (m) => METHOD_LABEL[String(m || '').toUpperCase()] || (m ? String(m) : 'Not recorded');

  /** Paid out of the till drawer? Cash only (see the note at the top of the file). */
  function isDrawer(rec) {
    return String(rec.method || '').toUpperCase() === 'CASH';
  }

  async function allPages(path, query, maxPages) {
    const out = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const { data } = await window.Api.get(path, { ...query, page, limit: 100 });
      const items = data.items || [];
      out.push(...items);
      if (!data.pages || page >= data.pages || !items.length) break;
    }
    return out;
  }

  /** Every supplier payment made in [from, to] (voided ones are left out). */
  async function loadPurchasePayments({ from, to, branchId }) {
    const list = await allPages('/supplier-finance/payments', {
      status: 'COMPLETED', from: from ? from.toISOString() : undefined, to: to ? to.toISOString() : undefined,
    }, 10);
    return list
      .filter((x) => !branchId || !x.branchId || idOf(x.branchId) === branchId)
      .map((x) => ({
        kind: 'purchase', id: x._id, refId: x._id,
        ref: (x.allocations || []).map((a) => a.purchaseNumber).filter(Boolean).join(', ') || x.paymentNumber,
        who: nameOf(x.supplierId), amount: Number(x.amount) || 0, at: x.paidAt || x.createdAt,
        method: x.method || '', by: idOf(x.createdBy), byName: nameOf(x.createdBy), branchId: idOf(x.branchId),
        paymentNumber: x.paymentNumber, allocations: x.allocations || [],
      }));
  }

  /** Every expense entered in [from, to] (rejected ones are dropped). */
  async function loadExpenses({ from, to, branchId }) {
    // expenseDate is a plain date (midnight), so ask for two extra days each side and judge by the exact time it was entered.
    const list = await allPages('/expenses', {
      branchId: branchId || undefined,
      from: from ? CF_addDays(from, -2).toISOString() : undefined,
      to: to ? CF_addDays(to, 2).toISOString() : undefined,
    }, 10);
    const lo = from ? from.getTime() : -Infinity;
    const hi = to ? to.getTime() : Infinity;
    const out = [];
    list.forEach((e) => {
      if (e.status === 'REJECTED') return;
      const at = e.createdAt || e.expenseDate;
      const t = new Date(at).getTime();
      if (t < lo || t > hi) return;
      out.push({
        kind: 'expense', id: e._id, refId: e._id, ref: e.category, who: e.description || '',
        amount: Number(e.amount) || 0, at, method: e.paymentMethod || '',
        by: idOf(e.createdBy), byName: nameOf(e.createdBy), branchId: idOf(e.branchId), status: e.status,
      });
    });
    return out;
  }
  const CF_addDays = (d, n) => addDays(d, n);

  /** Both lists for the period. Either part can fail (a role may not be allowed to read it) without losing the other. */
  async function loadPayouts({ from, to, branchId }) {
    const [p, e] = await Promise.allSettled([loadPurchasePayments({ from, to, branchId }), loadExpenses({ from, to, branchId })]);
    return {
      purchases: p.status === 'fulfilled' ? p.value : [],
      expenses: e.status === 'fulfilled' ? e.value : [],
      errors: { purchases: p.status === 'rejected' ? p.reason : null, expenses: e.status === 'rejected' ? e.reason : null },
    };
  }

  const sum = (list) => list.reduce((s, r) => s + (Number(r.amount) || 0), 0);

  /** The drawer payouts that belong to one shift, with totals. */
  function payoutsForShift(shift, payouts) {
    const start = new Date(shift.openedAt).getTime();
    const end = shift.closedAt ? new Date(shift.closedAt).getTime() : Date.now();
    const cashier = idOf(shift.cashierId);
    const branch = idOf(shift.branchId);
    const belongs = (r) => {
      if (!isDrawer(r)) return false;
      const t = new Date(r.at).getTime();
      if (t < start || t > end) return false;
      if (branch && r.branchId && r.branchId !== branch) return false;
      return !!cashier && r.by === cashier; // only what the person running this drawer recorded
    };
    const purchases = payouts.purchases.filter(belongs);
    const expenses = payouts.expenses.filter(belongs);
    return { purchases, expenses, purchasesTotal: sum(purchases), expensesTotal: sum(expenses), total: sum(purchases) + sum(expenses) };
  }

  /** Payouts of any kind (drawer or not) inside a period, with the drawer part separated. */
  function totalsFor(list) {
    const drawer = list.filter(isDrawer);
    return { all: sum(list), drawer: sum(drawer), other: sum(list) - sum(drawer), count: list.length, drawerCount: drawer.length };
  }

  /* ------------------------------------------------------------------ *
   * Rendering the "paid out of this shift" block
   * ------------------------------------------------------------------ */
  function listTable(rows, kind) {
    if (!rows.length) return `<p class="text-xs text-muted" style="margin:4px 0 0">No ${kind === 'purchase' ? 'purchases' : 'expenses'} were paid in cash by this cashier during the shift.</p>`;
    return `
      <div class="table-wrap" style="margin-top:6px">
        <table class="table" style="min-width:0">
          <thead><tr><th>${kind === 'purchase' ? 'Purchase' : 'Expense'}</th><th>${kind === 'purchase' ? 'Supplier' : 'Details'}</th><th>Time</th><th class="num">Amount</th></tr></thead>
          <tbody>${rows.map((r) => `
            <tr>
              <td class="cell-primary">${esc(r.ref || '-')}${r.status === 'PENDING' ? ' <span class="badge badge-warning">Pending</span>' : ''}</td>
              <td class="text-sm">${esc(r.who || '-')}</td>
              <td class="text-sm">${window.UI.formatDateTime(r.at)}</td>
              <td class="num">${fm(r.amount)}</td>
            </tr>`).join('')}</tbody>
        </table>
      </div>`;
  }

  /** The backend's expected cash ignores supplier payments / expenses paid from the till. This takes them off. */
  function adjustedFigures(shift, payoutTotal) {
    const expected = (Number(shift.expectedCash) || 0) - (payoutTotal || 0);
    const diff = (Number(shift.actualCash) || 0) - expected;
    return { expected, diff };
  }

  /** res = payoutsForShift(...). Adds the corrected expected cash / over-short when the shift is closed. */
  function shiftPayoutsHtml(res, opts = {}) {
    const s = opts.shift;
    let check = '';
    if (s && s.status === 'CLOSED') {
      const adj = adjustedFigures(s, res.total);
      const tone = Math.abs(adj.diff) < 0.005 ? 'var(--color-success)' : adj.diff > 0 ? 'var(--color-success)' : 'var(--color-danger)';
      check = `
        <div class="notif-detail-box" style="margin-top:var(--space-3)">
          <div class="pos-totals-row"><span>Expected cash (system)</span><span>${fm(s.expectedCash)}</span></div>
          <div class="pos-totals-row"><span>− Paid out of the drawer</span><span>${fm(res.total)}</span></div>
          <div class="pos-totals-row"><span>= Expected after payouts</span><span>${fm(adj.expected)}</span></div>
          <div class="pos-totals-row"><span>Counted</span><span>${fm(s.actualCash)}</span></div>
          <div class="pos-totals-row grand" style="color:${tone}"><span>${Math.abs(adj.diff) < 0.005 ? 'Balanced after payouts' : adj.diff > 0 ? 'Over after payouts' : 'Short after payouts'}</span><span>${fm(Math.abs(adj.diff))}</span></div>
        </div>`;
    }
    return `
      <h4 style="margin-top:var(--space-4)">Paid out of the cash drawer in this shift</h4>
      <div class="notif-detail-box">
        <div class="pos-totals-row"><span>Purchases paid (${res.purchases.length})</span><span>${fm(res.purchasesTotal)}</span></div>
        <div class="pos-totals-row"><span>Expenses paid (${res.expenses.length})</span><span>${fm(res.expensesTotal)}</span></div>
        <div class="pos-totals-row grand"><span>Total paid out</span><span>${fm(res.total)}</span></div>
      </div>
      ${res.purchases.length || !opts.compact ? `<div class="text-xs text-muted" style="margin-top:var(--space-2)">Purchases paid</div>${listTable(res.purchases, 'purchase')}` : ''}
      ${res.expenses.length || !opts.compact ? `<div class="text-xs text-muted" style="margin-top:var(--space-2)">Expenses paid</div>${listTable(res.expenses, 'expense')}` : ''}
      ${check}`;
  }

  /** Loads the payouts for a shift and returns the block's HTML ('' if the user may not read purchases or expenses at all). */
  async function shiftPayoutsBlock(shift, opts = {}) {
    const to = shift.closedAt ? new Date(shift.closedAt) : new Date();
    const payouts = await loadPayouts({ from: new Date(shift.openedAt), to, branchId: idOf(shift.branchId) });
    if (payouts.errors.purchases && payouts.errors.expenses) return '';
    const res = payoutsForShift(shift, payouts);
    return shiftPayoutsHtml(res, { ...opts, shift });
  }

  /* ------------------------------------------------------------------ *
   * Small shared styles (one place so every page looks the same)
   * ------------------------------------------------------------------ */
  function injectStyles() {
    if (document.getElementById('cf-styles')) return;
    const st = document.createElement('style');
    st.id = 'cf-styles';
    st.textContent = `
      .cf-bar{display:flex;flex-wrap:wrap;gap:var(--space-3);align-items:center;justify-content:space-between}
      .cf-chips{display:flex;flex-wrap:wrap;gap:6px}
      .cf-chip{border:1px solid var(--color-border,#d9dde3);background:var(--color-surface,#fff);color:inherit;border-radius:999px;padding:6px 12px;font-size:13px;cursor:pointer;line-height:1.2}
      .cf-chip:hover{border-color:var(--color-primary,#2563eb)}
      .cf-chip.active{background:var(--color-primary,#2563eb);border-color:var(--color-primary,#2563eb);color:#fff}
      .cf-dates{display:flex;gap:var(--space-2);flex-wrap:wrap}
      .cf-dates label{display:flex;align-items:center;gap:6px;white-space:nowrap}
      .cf-dates label .input{flex:none}
      .cf-dates .input{max-width:150px}
      .cf-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:var(--space-3)}
      .cf-tiles .stat-value{font-size:1.2rem;white-space:nowrap}
      .cf-glance{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:var(--space-3)}
      .cf-glance button{text-align:left;cursor:pointer;border:1px solid var(--color-border,#d9dde3);background:var(--color-surface,#fff);border-radius:var(--radius-md,10px);padding:var(--space-3);color:inherit}
      .cf-glance button:hover{border-color:var(--color-primary,#2563eb)}
      .cf-glance small{display:block;color:var(--color-text-muted,#6b7280);font-size:12px}
      .cf-glance b{display:block;font-size:18px;margin-top:2px}
      .cf-glance span{font-size:12px;color:var(--color-text-muted,#6b7280)}
      .cf-over{color:var(--color-success,#16a34a)} .cf-short{color:var(--color-danger,#dc2626)}
      tr.cf-sub td{background:var(--color-bg-subtle,rgba(127,127,127,.06));font-size:13px}
      .cf-toggle{border:none;background:none;cursor:pointer;font-size:14px;padding:0 6px;color:inherit}
    `;
    document.head.appendChild(st);
  }
  injectStyles();

  window.CashFlow = {
    PRESETS, rangeFor, rangeLabel, filterBarHtml, bindFilterBar,
    startOfDay, endOfDay, addDays, startOfWeek, dayKey, monthKey, toInput,
    isDrawer, methodLabel, idOf, nameOf, sum, totalsFor,
    allPages, loadPayouts, loadPurchasePayments, loadExpenses, adjustedFigures, payoutsForShift, shiftPayoutsHtml, shiftPayoutsBlock,
  };
})(window);
