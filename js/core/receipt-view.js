/**
 * receipt-view.js
 * Renders a Receipt document (from GET /sales/:id/receipt, already decimal
 * KES thanks to the backend's transform) as an on-screen + printable
 * receipt. One shared renderer so the immediate post-checkout view and a
 * later reprint from Sales History look identical.
 *
 * Every visual toggle here (header/footer messages, custom lines, paper
 * width, which fields show) comes from receipt.receiptData.business, which
 * is a SNAPSHOT of Business.receiptSettings as they were at sale time - this
 * file never fetches live business settings, so a reprint always matches
 * exactly what was originally printed even if the owner changes settings later.
 *
 * DESIGN: same family as the printed purchase order (clean sans-serif, black title
 * band, solid TOTAL bar, boxed balance). Discounts are shown clearly: the line's
 * gross amount is struck through, the discount (with %) sits under the name and
 * the net amount is the bold figure; a "You saved" line sums them at the bottom.
 *
 * ITEMS TABLE: three columns, like a supermarket till slip.
 *
 *   Item                    QTY      Amount
 *   Sugar 2kg                  2   KES 500.00
 *   @ KES 250.00
 *
 *   - Item   : product name, and under it the price of ONE unit
 *              (plus a discount line when the item was discounted)
 *   - QTY    : units of that product
 *   - Amount : the total for that product (unit price x qty - discount)
 *
 *   Under the table a small line gives the number of different products and
 *   the total units sold ("Items: 3   Units: 7").
 *
 *   Each line is normalised by lineNumbers() so the table still reads
 *   correctly if a receipt was saved with slightly different field names
 *   (price / sellingPrice / nameSnapshot) or without a stored unit price:
 *   the unit price is then worked out as (amount + discount) / quantity.
 *
 * STYLES: every rule for the receipt lives in RECEIPT_CSS below and is emitted
 * with the receipt itself. The print job runs in its own blank document that
 * has none of the app's stylesheets (and no CSS variables), so the receipt must
 * carry everything it needs - that also guarantees the on-screen receipt and
 * the printed one match. No app CSS file needs to change for the receipt.
 *
 * BARCODE VERIFICATION: every receipt prints a Code 128 barcode of its receipt number, right under the
 * receipt details and BEFORE the items. Scanning it on verify.html (camera, or a USB scanner into the box)
 * makes staff sign in and see the sale straight from the server - a barcode that matches no sale means a FAKE
 * receipt. It is drawn locally (js/core/barcode.js, no network), so a till that is OFFLINE still prints it.
 *
 * PRINTING: printReceipt() prints through a hidden iframe (no pop-up window, so
 * pop-up blockers can't stop it and it can run automatically after a sale).
 * showReceiptModal(receipt, { autoPrint: true }) opens the receipt and prints it
 * straight away; the Print button prints it again (reprint). Thermal printers
 * print grey text faintly, so the print document forces all receipt text to
 * solid black.
 */
(function (window) {
  // The receipt barcode needs js/core/barcode.js. Pages that don't include it get it loaded from the same folder.
  try {
    if (!window.Barcode && document.currentScript && document.currentScript.src) {
      const sc = document.createElement('script');
      sc.src = document.currentScript.src.replace(/receipt-view\.js(\?.*)?$/, 'barcode.js');
      document.head.appendChild(sc);
    }
  } catch { /* barcode simply won't show */ }

  function money(n) {
    return window.UI.formatMoney(n);
  }

  /** Amount without the currency word (the slip states KES once) - 1450 -> "1,450.00" */
  function num(n) {
    const v = Number(n) || 0;
    return v.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  const PAY_LABEL = { CASH: 'Cash', MPESA: 'M-PESA', MOBILE_MONEY: 'Mobile money', CARD: 'Card', BANK: 'Bank', TRADE_IN: 'Trade-in', OTHER: 'Other' };
  function esc(s) {
    return window.UI.escapeHtml(s == null ? '' : String(s));
  }

  /** 2 -> "2", 1.5 -> "1.5", 0.30000000000000004 -> "0.3" */
  function qty(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return esc(n);
    return String(Number.isInteger(v) ? v : Number(v.toFixed(3)));
  }

  /* ------------------------------------------------------------------ *
   * Receipt styles (self-contained - see header note)
   * ------------------------------------------------------------------ */
  const RECEIPT_CSS = `
    #receipt-print-area { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; font-size: 12.5px; line-height: 1.35; color: #111; background: #fff; margin: 0 auto; padding: 16px 14px 18px; border: 1px solid #e3e3e3; border-radius: 10px; box-sizing: border-box; font-variant-numeric: tabular-nums; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    #receipt-print-area.rcpt-58 { font-size: 11.5px; padding: 12px 10px 14px; }
    #receipt-print-area * { box-sizing: border-box; }
    #receipt-print-area .rcpt-hr { border: 0; border-top: 1px dashed #111; margin: 8px 0; }
    #receipt-print-area .rcpt-hr.solid { border-top: 1.5px solid #111; }

    /* --- header: who sold it --- */
    #receipt-print-area .rcpt-header-msg { text-align: center; margin-bottom: 6px; font-weight: 600; font-size: 11px; }
    #receipt-print-area .rcpt-biz { text-align: center; }
    #receipt-print-area .rcpt-biz img { display: block; max-height: 50px; max-width: 70%; margin: 0 auto 5px; }
    #receipt-print-area .rcpt-biz-name { font-weight: 800; font-size: 18px; letter-spacing: .01em; text-transform: uppercase; line-height: 1.15; word-break: break-word; }
    #receipt-print-area.rcpt-58 .rcpt-biz-name { font-size: 15px; }
    #receipt-print-area .rcpt-biz-line { font-size: 11px; margin-top: 1px; }
    #receipt-print-area .rcpt-doc { text-align: center; font-weight: 800; font-size: 12px; letter-spacing: .2em; text-transform: uppercase; }

    /* --- receipt facts --- */
    #receipt-print-area .rcpt-kv { display: flex; justify-content: space-between; gap: 10px; padding: 1px 0; font-size: 12px; }
    #receipt-print-area .rcpt-kv > span:first-child { flex: none; color: #555; }
    #receipt-print-area .rcpt-kv > span:last-child { text-align: right; font-weight: 700; min-width: 0; word-break: break-word; }

    /* --- items: name on top, "qty x price" and the line amount underneath --- */
    #receipt-print-area .rcpt-head { display: flex; justify-content: space-between; font-size: 10px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
    #receipt-print-area .rcpt-line { padding: 5px 0 4px; }
    #receipt-print-area .rcpt-line + .rcpt-line { border-top: 1px dotted #aaa; }
    #receipt-print-area .rcpt-name { font-weight: 700; font-size: 13px; line-height: 1.25; word-break: break-word; overflow-wrap: anywhere; text-transform: uppercase; }
    #receipt-print-area .rcpt-calc { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-top: 1px; }
    #receipt-print-area .rcpt-qp { color: #444; font-size: 12px; }
    #receipt-print-area .rcpt-amt { font-weight: 800; font-size: 13px; white-space: nowrap; }
    #receipt-print-area .rcpt-dline { display: flex; justify-content: space-between; gap: 8px; font-size: 11.5px; font-style: italic; }
    #receipt-print-area .rcpt-tag { font-size: 9px; font-weight: 700; letter-spacing: .05em; border: 1px solid #111; border-radius: 3px; padding: 0 3px; margin-left: 4px; vertical-align: 1px; }
    #receipt-print-area .rcpt-count { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; font-weight: 600; color: #444; margin-bottom: 6px; }

    /* --- totals: the number the customer cares about is the biggest thing on the slip --- */
    #receipt-print-area .rcpt-row { display: flex; justify-content: space-between; gap: 8px; padding: 1px 0; }
    #receipt-print-area .rcpt-grand { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-weight: 800; font-size: 20px; line-height: 1.2; padding: 6px 0; margin: 6px 0 2px; border-top: 1.5px solid #111; border-bottom: 1.5px solid #111; }
    #receipt-print-area.rcpt-58 .rcpt-grand { font-size: 17px; }
    #receipt-print-area .rcpt-grand small { font-size: 11px; font-weight: 700; letter-spacing: .06em; margin-right: 4px; }
    #receipt-print-area .rcpt-saved { font-weight: 700; }
    #receipt-print-area .rcpt-pay { margin-top: 2px; }
    #receipt-print-area .rcpt-split { font-weight: 700; font-size: 10px; letter-spacing: .1em; text-transform: uppercase; margin-top: 6px; }
    #receipt-print-area .rcpt-muted { color: #555; font-size: 11px; }
    #receipt-print-area .rcpt-change { font-weight: 800; font-size: 14px; }
    #receipt-print-area .rcpt-owed { display: flex; justify-content: space-between; gap: 8px; border: 2px solid #b91c1c; color: #b91c1c; font-weight: 800; padding: 5px 8px; margin-top: 6px; }

    /* --- footer --- */
    #receipt-print-area .rcpt-sys { text-align: center; font-size: 10.5px; line-height: 1.4; color: #333; }
    #receipt-print-area .rcpt-served { text-align: center; font-size: 11.5px; margin-top: 2px; }
    #receipt-print-area .rcpt-custom { text-align: center; margin-top: 3px; color: #444; font-size: 11px; }
    #receipt-print-area .rcpt-footer-msg { text-align: center; margin-top: 8px; font-weight: 700; font-size: 12px; }
    #receipt-print-area .rcpt-thanks { text-align: center; margin-top: 8px; font-weight: 800; font-size: 12px; }
    #receipt-print-area .rcpt-bc { text-align: center; margin: 2px 0 6px; }
    #receipt-print-area .rcpt-bc svg { display: block; width: 100%; height: 50px; margin: 0 auto; }
    #receipt-print-area .rcpt-prov { text-align: center; font-weight: 800; border: 2px solid #111; padding: 5px 6px; margin-bottom: 8px; }
    #receipt-print-area .rcpt-prov span { font-weight: 500; font-size: 11px; }
  `;

  /* ------------------------------------------------------------------ *
   * Item lines
   * ------------------------------------------------------------------ */

  /**
   * Normalises one receipt line into { name, quantity, discount, unit, total }.
   *   total : what the customer pays for this product (after its discount)
   *   unit  : price of ONE unit before the discount
   */
  function lineNumbers(item) {
    const quantity = Number(item.quantity) || 0;
    const discount = Number(item.discount) || 0;
    const storedUnit = item.unitPrice ?? item.price ?? item.sellingPrice;

    let total;
    if (item.total != null) total = Number(item.total);
    else if (storedUnit != null) total = Number(storedUnit) * quantity - discount;
    else total = 0;

    const unit = storedUnit != null
      ? Number(storedUnit)
      : (quantity ? (total + discount) / quantity : 0);

    return {
      name: item.name || item.nameSnapshot || '',
      priceType: item.priceType || 'RETAIL',
      quantity: item.quantity,
      units: quantity,
      discount,
      unit,
      total,
    };
  }

  function renderItemsTable(items) {
    const lines = (items || []).map(lineNumbers);
    const units = lines.reduce((sum, l) => sum + l.units, 0);

    return `
      <div class="rcpt-head"><span>Item</span><span>Amount (KES)</span></div>
      <hr class="rcpt-hr solid" style="margin:3px 0 2px">
      ${lines.map((l) => `
        <div class="rcpt-line">
          <div class="rcpt-name">${esc(l.name)}${l.priceType === 'WHOLESALE' ? '<span class="rcpt-tag">WHSL</span>' : ''}</div>
          <div class="rcpt-calc">
            <span class="rcpt-qp">${qty(l.quantity)} x ${num(l.unit)}</span>
            <span class="rcpt-amt">${num(l.discount ? l.total + l.discount : l.total)}</span>
          </div>
          ${l.discount ? `<div class="rcpt-dline"><span>Discount</span><span>-${num(l.discount)}</span></div>` : ''}
        </div>
      `).join('')}
      ${lines.length ? `<hr class="rcpt-hr"><div class="rcpt-count"><span>Items: ${lines.length}</span><span>Units: ${qty(units)}</span></div>` : ''}
    `;
  }

  /** The register (till) the sale was rung on. The receipt's own data wins; otherwise the register of the shift open on this till (only for sales made since that shift opened). */
  let currentRegister = { name: '', since: 0 };
  function setRegister(name, since) {
    currentRegister = { name: String(name || ''), since: since ? new Date(since).getTime() : 0 };
    try { localStorage.setItem('pos.currentRegister', JSON.stringify(currentRegister)); } catch { /* ignore */ }
  }
  function knownRegister() {
    if (currentRegister.name) return currentRegister;
    try { const o = window.Offline?.shifts?.current?.(); const n = o && (o.registerId?.name || o.registerName); if (n) return { name: String(n), since: o.openedAt ? new Date(o.openedAt).getTime() : 0 }; } catch { /* ignore */ }
    try { const r = JSON.parse(localStorage.getItem('pos.currentRegister') || 'null'); if (r && r.name) return r; } catch { /* ignore */ }
    return { name: '', since: 0 };
  }
  function registerName(receipt) {
    const d = receipt.receiptData || {};
    const own = d.register?.name || d.till?.name || d.registerName || d.tillName || d.shift?.registerId?.name || d.shift?.registerName
      || receipt.register?.name || receipt.registerName || receipt.till?.name || receipt.tillName || '';
    if (own) return String(own);
    const sold = new Date(receipt.createdAt).getTime();
    const cur = knownRegister();
    return cur.name && (!cur.since || !Number.isFinite(sold) || sold >= cur.since) ? cur.name : '';
  }

  /** Code 128 barcode of the receipt number (what verify.html looks up). Empty if there is no number or barcode.js is missing. */
  function barcodeBlock(receipt) {
    const no = String(receipt.receiptNumber || '').trim();
    if (!no || !window.Barcode) return '';
    try {
      return `<div class="rcpt-bc">${window.Barcode.svg(no, { fluid: true, height: 50, module: 2, quiet: 10, className: 'rcpt-bc-svg' })}</div>`;
    } catch { return ''; }
  }

  function renderReceiptHtml(receipt) {
    const d = receipt.receiptData;
    const b = d.business || {};
    const is58 = b.paperWidth === '58mm';
    const width = is58 ? 240 : 320;
    const kv = (k, v) => `<div class="rcpt-kv"><span>${k}</span><span>${v}</span></div>`;
    const saved = (Number(d.itemDiscount) || 0) + (Number(d.cartDiscount) || 0);
    const pays = d.payments || [];
    const isSplit = pays.filter((p) => p.method !== 'TRADE_IN').length > 1 || (pays.length >= 1 && d.balance > 0);

    return `
      <style>${RECEIPT_CSS}</style>
      <div id="receipt-print-area" class="${is58 ? 'rcpt-58' : 'rcpt-80'}" style="max-width: ${width}px">
        ${receipt.offline && receipt.status !== 'synced' ? '<div class="rcpt-prov">PROVISIONAL RECEIPT<br><span>Fiscal tax invoice follows after sync</span></div>' : ''}
        ${b.headerMessage ? `<div class="rcpt-header-msg">${esc(b.headerMessage)}</div>` : ''}
        <div class="rcpt-biz">
          ${b.logo ? `<img src="${b.logo}" alt="" />` : ''}
          <div class="rcpt-biz-name">${esc(b.name || '')}</div>
          ${d.branch?.name ? `<div class="rcpt-biz-line"><b>${esc(d.branch.name)}</b></div>` : ''}
          ${b.address ? `<div class="rcpt-biz-line">${esc(b.address)}</div>` : ''}
          ${b.phone ? `<div class="rcpt-biz-line">Tel: ${esc(b.phone)}</div>` : ''}
          ${b.showKraPin !== false && b.kraPin ? `<div class="rcpt-biz-line">PIN: ${esc(b.kraPin)}</div>` : ''}
        </div>
        <hr class="rcpt-hr">
        <div class="rcpt-doc">${d.balance > 0 ? 'Credit Sale' : 'Sales Receipt'}</div>
        <hr class="rcpt-hr">
        ${kv('Receipt No', esc(receipt.receiptNumber))}
        ${receipt.invoiceNumber ? kv('Invoice No', esc(receipt.invoiceNumber)) : ''}
        ${kv('Date', window.UI.formatDateTime(receipt.createdAt))}
        ${(() => { const cn = b.showCashierName !== false && d.cashier?.name ? esc(d.cashier.name) : ''; const rn = registerName(receipt); return cn || rn ? kv('Served by', `${cn}${cn && rn ? ' &middot; ' : ''}${esc(rn)}`) : ''; })()}
        <hr class="rcpt-hr">
        ${barcodeBlock(receipt)}
        <hr class="rcpt-hr">

        ${renderItemsTable(d.items)}

        <div class="rcpt-row"><span>Subtotal</span><span>${num(d.subtotal)}</span></div>
        ${d.itemDiscount ? `<div class="rcpt-row"><span>Item discounts</span><span>-${num(d.itemDiscount)}</span></div>` : ''}
        ${d.cartDiscount ? `<div class="rcpt-row"><span>Cart discount</span><span>-${num(d.cartDiscount)}</span></div>` : ''}
        <div class="rcpt-row"><span>VAT / Tax</span><span>${num(d.tax)}</span></div>
        <div class="rcpt-grand"><span>TOTAL</span><span><small>KES</small>${num(d.total)}</span></div>
        ${saved > 0 ? `<div class="rcpt-row rcpt-saved"><span>You saved</span><span>${num(saved)}</span></div>` : ''}

        <div class="rcpt-pay">
          ${isSplit ? '<div class="rcpt-split">Split payment</div>' : ''}
          ${pays.map((p) => `
            <div class="rcpt-row">
              <span>${esc(PAY_LABEL[p.method] || p.method)}${p.method === 'MPESA' && b.showMpesaReceiptCode !== false && p.externalTransactionId ? ` <span class="rcpt-muted">${esc(p.externalTransactionId)}</span>` : p.reference ? ` <span class="rcpt-muted">${esc(p.reference)}</span>` : ''}</span>
              <span>${num(p.amount)}</span>
            </div>
            ${p.method === 'CASH' && Number(p.amountTendered) > Number(p.amount) ? `<div class="rcpt-row rcpt-muted"><span>Cash tendered</span><span>${num(p.amountTendered)}</span></div>` : ''}
          `).join('')}
          ${d.changeGiven ? `<div class="rcpt-row rcpt-change"><span>CHANGE</span><span>${num(d.changeGiven)}</span></div>` : ''}
          ${d.balance > 0 ? `<div class="rcpt-owed"><span>BALANCE OWED</span><span>KES ${num(d.balance)}</span></div>` : ''}
        </div>

        <hr class="rcpt-hr">
        ${(b.customLines || []).map((line) => `<div class="rcpt-custom">${esc(line)}</div>`).join('')}
        ${b.footerMessage ? `<div class="rcpt-footer-msg">${esc(b.footerMessage)}</div>` : '<div class="rcpt-thanks">Thank you for shopping with us!</div>'}
        <hr class="rcpt-hr">
        <div class="rcpt-sys">System designed &amp; maintained by<br><b>Six Star Technologies</b><br>Call 0 111 976 842</div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ *
   * Printing (hidden iframe - no pop-up, works for auto-print too)
   * ------------------------------------------------------------------ */
  function renderPrintDocument(receipt) {
    const paper = receipt.receiptData?.business?.paperWidth === '58mm' ? '58mm' : '80mm';
    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(receipt.receiptNumber)}</title>
  <style>
    @page { size: ${paper} auto; margin: 3mm; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    #receipt-print-area { max-width: 100% !important; padding: 0 !important; border: 0 !important; border-radius: 0 !important; }
    /* Thermal printers wash out grey text - print everything solid black. */
    #receipt-print-area, #receipt-print-area * { color: #000 !important; }
  </style>
</head>
<body>${renderReceiptHtml(receipt)}</body>
</html>`;
  }

  /** Counts the print server-side (non-fatal), then prints the receipt through a hidden iframe. */
  async function printReceipt(receipt) {
    if (receipt.saleId && !receipt.offline && window.Connectivity?.isOnline() !== false) {
      try { await window.Api.post(`/sales/${receipt.saleId}/receipt/print`); } catch { /* non-fatal - printing locally still works even if the print-count update fails */ }
    }

    return new Promise((resolve) => {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.tabIndex = -1;
      iframe.style.cssText = 'position:fixed;left:-9999px;top:0;width:400px;height:800px;border:0;';

      iframe.onload = () => {
        try {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
        } catch {
          window.UI.toast.error('Could not open the print dialog. Use your browser\u2019s print option.');
        }
        // Give the print dialog time to read the document before the frame is removed.
        setTimeout(() => iframe.remove(), 60000);
        resolve();
      };

      iframe.srcdoc = renderPrintDocument(receipt);
      document.body.appendChild(iframe);
    });
  }

  /**
   * Opens the receipt in a modal with Print + Close actions.
   * Options: onClose - called when the modal is closed with the Close button
   *          autoPrint - print straight away (used right after a sale)
   */
  function showReceiptModal(receipt, { onClose, autoPrint = false } = {}) {
    const modal = window.UI.openModal({
      title: 'Receipt',
      maxWidth: '400px',
      bodyHtml: renderReceiptHtml(receipt),
      footerHtml: `
        <button class="btn btn-secondary" data-action="close">Close</button>
        <button class="btn btn-primary" data-action="print">${window.Icons.get('box')} Print</button>
      `,
    });

    modal.querySelector('[data-action="close"]').addEventListener('click', () => { window.UI.closeModal(); onClose?.(); });

    const printBtn = modal.querySelector('[data-action="print"]');
    printBtn.addEventListener('click', async () => {
      printBtn.disabled = true;
      try {
        await printReceipt(receipt);
      } finally {
        printBtn.disabled = false;
      }
    });

    if (autoPrint) {
      // Let the modal paint first so the cashier sees the receipt behind the print dialog.
      setTimeout(() => printBtn.click(), 250);
    }
  }

  window.ReceiptView = { renderReceiptHtml, showReceiptModal, printReceipt, setRegister };
})(window);