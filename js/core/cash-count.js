/**
 * cash-count.js
 * Shared cash-count helpers:
 *   CashCount.openCountModal({...})  - the "count your drawer by note/coin" window used when closing a shift
 *   CashCount.breakdownHtml(list)    - read-only denomination table (shift summary, owner's shift detail)
 *
 * Denominations are whole major-unit values of the business's currency (KES or TZS). Amounts from the API are decimal.
 */
(function (window) {
  // Notes/coins counted at shift close depend on the business currency (same sets as the backend's utils/denominations.js).
  const DENOMS = { KES: [1000, 500, 200, 100, 50, 40, 20, 10, 5, 1], TZS: [10000, 5000, 2000, 1000, 500, 200, 100, 50] };
  const currency = () => (window.UI && window.UI.activeCurrency ? window.UI.activeCurrency() : 'KES');
  const denominations = () => DENOMS[currency()] || DENOMS.KES;
  const esc = (s) => window.UI.escapeHtml(s == null ? '' : String(s));
  const fm = (n) => window.UI.formatMoney(n);
  const label = (d) => `${currency()} ${Number(d).toLocaleString(currency() === 'TZS' ? 'en-TZ' : 'en-KE')}`;

  function totalOf(list) {
    return (list || []).reduce((s, l) => s + (Number(l.denomination) || 0) * (Number(l.count) || 0), 0);
  }

  /** Read-only breakdown table: only lines with a count, highest first, plus a total row. */
  function breakdownHtml(list) {
    const lines = (list || []).filter((l) => l.count > 0).sort((a, b) => b.denomination - a.denomination);
    if (!lines.length) {
      return '<p class="text-xs text-muted" style="margin-top:var(--space-3)">No denomination breakdown was recorded for this shift.</p>';
    }
    const units = lines.reduce((s, l) => s + l.count, 0);
    return `
      <div class="cc-breakdown">
        <div class="cc-breakdown-title">Cash counted by denomination</div>
        <table>
          <thead><tr><th>Note / coin</th><th class="num">Count</th><th class="num">Amount</th></tr></thead>
          <tbody>
            ${lines.map((l) => `<tr><td>${label(l.denomination)}</td><td class="num">${l.count}</td><td class="num">${fm(l.denomination * l.count)}</td></tr>`).join('')}
          </tbody>
          <tfoot><tr><td>Total</td><td class="num">${units}</td><td class="num">${fm(totalOf(lines))}</td></tr></tfoot>
        </table>
      </div>`;
  }

  /**
   * openCountModal({ title, intro, confirmText, confirmClass, onSubmit })
   * onSubmit({ denominations: [{denomination,count} x10], notes }) must return a promise.
   * If it rejects, the error is toasted and the window stays open; on success the CALLER closes it.
   */
  function openCountModal({ title = 'Count the cash', intro = '', confirmText = 'Confirm', confirmClass = 'btn-primary', onSubmit }) {
    const modal = window.UI.openModal({
      title,
      maxWidth: '520px',
      bodyHtml: `
        ${intro ? `<p class="text-sm text-secondary" style="margin-bottom:var(--space-3)">${esc(intro)}</p>` : ''}
        <div class="cc-list" id="cc-list">
          ${denominations().map((d) => `
            <div class="cc-row">
              <label class="cc-label" for="cc-${d}">${label(d)}</label>
              <span class="cc-x" aria-hidden="true">×</span>
              <input class="input cc-input" id="cc-${d}" data-denom="${d}" type="number" inputmode="numeric" min="0" step="1" placeholder="0" />
              <span class="cc-sub" data-sub="${d}">${fm(0)}</span>
            </div>`).join('')}
        </div>
        <div class="cc-total"><span>Total counted <small id="cc-units">0 notes &amp; coins</small></span><strong id="cc-total">${fm(0)}</strong></div>
        <div class="field" style="margin-top:var(--space-3)">
          <label for="cc-notes">Notes <span class="text-muted">(optional)</span></label>
          <textarea class="textarea" id="cc-notes" style="min-height:64px"></textarea>
        </div>
      `,
      footerHtml: `<button class="btn btn-secondary" data-action="cancel">Cancel</button><button class="btn ${confirmClass}" data-action="save" id="cc-save">${esc(confirmText)}</button>`,
    });

    const inputs = [...modal.querySelectorAll('.cc-input')];
    const notesEl = modal.querySelector('#cc-notes');
    const saveBtn = modal.querySelector('#cc-save');

    const countOf = (inp) => Math.max(Math.floor(Number(inp.value)) || 0, 0);

    function update() {
      let total = 0;
      let units = 0;
      inputs.forEach((inp) => {
        const d = Number(inp.dataset.denom);
        const c = countOf(inp);
        total += d * c;
        units += c;
        modal.querySelector(`[data-sub="${d}"]`).textContent = fm(d * c);
      });
      modal.querySelector('#cc-total').textContent = fm(total);
      modal.querySelector('#cc-units').textContent = `${units} note${units === 1 ? '' : 's'} & coins`;
    }

    inputs.forEach((inp, i) => {
      inp.addEventListener('input', () => {
        if (inp.value !== '' && Number(inp.value) < 0) inp.value = '0';
        update();
      });
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        (inputs[i + 1] || notesEl).focus();
      });
    });

    modal.querySelector('[data-action="cancel"]').addEventListener('click', window.UI.closeModal);
    saveBtn.addEventListener('click', async () => {
      const denominations = inputs.map((inp) => ({ denomination: Number(inp.dataset.denom), count: countOf(inp) }));
      window.UI.setButtonLoading(saveBtn, true, 'Saving…');
      try {
        await onSubmit({ denominations, notes: notesEl.value.trim() || undefined });
      } catch (err) {
        window.UI.toast.error(err.message);
      } finally {
        window.UI.setButtonLoading(saveBtn, false);
      }
    });

    setTimeout(() => inputs[0].focus(), 50);
    return modal;
  }

  /**
   * mountFloatField(host, { onSubmit }) - opening float: type the exact amount, or count notes and coins.
   * Returns { value() } - the float as a number, or null (with a toast) when nothing valid was entered.
   */
  function mountFloatField(host, { onSubmit } = {}) {
    if (!document.getElementById('of-css')) {
      const s = document.createElement('style'); s.id = 'of-css';
      s.textContent = `
        .of-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border-radius:12px;background:var(--color-border,#e2e8f0);margin-bottom:12px}
        .of-tabs button{min-height:42px;border:0;border-radius:9px;background:transparent;color:var(--color-text,#0f172a);font-family:inherit;font-size:.9rem;font-weight:600;cursor:pointer}
        .of-tabs button[aria-pressed="true"]{background:var(--color-surface,#fff);box-shadow:0 1px 3px rgba(0,0,0,.18)}
        .of-amount{font-size:1.8rem;font-weight:700;text-align:right;min-height:60px;font-variant-numeric:tabular-nums}
        .of-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:6px}
        .of-row{display:grid;grid-template-columns:1fr 38px 56px 38px;align-items:center;gap:4px;padding:4px 4px 4px 10px;border:1px solid var(--color-border,#e2e8f0);border-radius:10px}
        .of-row.has{border-color:var(--color-primary,#0f766e);box-shadow:inset 3px 0 0 var(--color-primary,#0f766e)}
        .of-row b{font-size:.9rem;line-height:1.2}.of-row small{display:block;font-weight:400;color:var(--color-text-secondary,#475569)}
        .of-row button{height:38px;border:1px solid var(--color-border,#e2e8f0);border-radius:8px;background:transparent;color:inherit;font-size:1.2rem;cursor:pointer}
        .of-row input{height:38px;text-align:center;padding:0 2px;-moz-appearance:textfield}
        .of-row input::-webkit-inner-spin-button{-webkit-appearance:none}
        .of-total{position:sticky;bottom:0;display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:10px;padding:12px 14px;border-radius:12px;background:var(--color-surface,#fff);border:2px solid var(--color-primary,#0f766e)}
        .of-total strong{font-size:1.5rem;font-variant-numeric:tabular-nums}`;
      document.head.appendChild(s);
    }
    host.innerHTML = `
      <div class="of-tabs" role="group" aria-label="How to enter the opening float">
        <button type="button" data-mode="amount">Enter amount</button>
        <button type="button" data-mode="count">Count notes and coins</button>
      </div>
      <div data-pane="amount" class="field">
        <label for="of-amount">Opening float (${currency()})</label>
        <input class="input of-amount" id="of-amount" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0.00" />
        <span class="field-hint">Type 0 if the drawer is empty.</span>
      </div>
      <div data-pane="count">
        <div class="of-grid">${denominations().map((d) => `
          <div class="of-row">
            <b>${label(d)}<small data-sub="${d}">${fm(0)}</small></b>
            <button type="button" data-step="-1" aria-label="One fewer ${label(d)}">−</button>
            <input class="input" data-denom="${d}" type="number" inputmode="numeric" min="0" step="1" placeholder="0" aria-label="Number of ${label(d)}" />
            <button type="button" data-step="1" aria-label="One more ${label(d)}">+</button>
          </div>`).join('')}
        </div>
        <div class="of-total" aria-live="polite"><span>Opening float<br><small data-units></small></span><strong data-total></strong></div>
      </div>`;

    const inputs = [...host.querySelectorAll('[data-denom]')];
    const amount = host.querySelector('#of-amount');
    const countOf = (i) => Math.max(Math.floor(Number(i.value)) || 0, 0);
    const lines = () => inputs.map((i) => ({ denomination: Number(i.dataset.denom), count: countOf(i) }));
    let mode = 'amount';

    function paint() {
      inputs.forEach((i) => {
        const c = countOf(i);
        i.closest('.of-row').classList.toggle('has', c > 0);
        host.querySelector(`[data-sub="${i.dataset.denom}"]`).textContent = fm(c * Number(i.dataset.denom));
      });
      const units = lines().reduce((s, l) => s + l.count, 0);
      host.querySelector('[data-units]').textContent = `${units} note${units === 1 ? '' : 's'} and coins`;
      host.querySelector('[data-total]').textContent = fm(totalOf(lines()));
    }
    function setMode(next, focus) {
      // switching from a finished count keeps its total, so nothing has to be typed twice
      if (next === 'amount' && mode === 'count' && totalOf(lines())) amount.value = totalOf(lines());
      mode = next;
      host.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
      host.querySelectorAll('[data-pane]').forEach((p) => { p.style.display = p.dataset.pane === mode ? '' : 'none'; });
      try { localStorage.setItem('pos.floatMode', mode); } catch { /* storage blocked */ }
      if (focus) (mode === 'amount' ? amount : inputs[0]).focus();
    }

    host.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode, true)));
    host.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
      const i = b.closest('.of-row').querySelector('input');
      i.value = Math.max(0, countOf(i) + Number(b.dataset.step)) || '';
      paint();
    }));
    inputs.forEach((i, n) => {
      i.addEventListener('input', paint);
      i.addEventListener('focus', () => i.select());
      i.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (inputs[n + 1]) inputs[n + 1].focus(); else if (onSubmit) onSubmit();
      });
    });
    amount.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (onSubmit) onSubmit(); } });

    let saved = 'amount';
    try { saved = localStorage.getItem('pos.floatMode') === 'count' ? 'count' : 'amount'; } catch { /* default */ }
    paint(); setMode(saved);
    setTimeout(() => (mode === 'amount' ? amount : inputs[0]).focus(), 60);

    return {
      value() {
        if (mode === 'count') {
          const t = totalOf(lines());
          if (!t) { window.UI.toast.error('Count the cash, or choose "Enter amount" and type 0'); return null; }
          return t;
        }
        const v = Number(amount.value);
        if (amount.value === '' || !Number.isFinite(v) || v < 0) { window.UI.toast.error('Enter the opening float (0 if the drawer is empty)'); amount.focus(); return null; }
        return Math.round(v * 100) / 100;
      },
    };
  }

  window.CashCount = { mountFloatField, get DENOMINATIONS() { return denominations(); }, totalOf, breakdownHtml, openCountModal };
})(window);