(function (window) {
  const TYPE_META = {
    LOW_STOCK: { label: 'Low stock', icon: 'inventory', severity: 'warning' },
    OUT_OF_STOCK: { label: 'Out of stock', icon: 'inventory', severity: 'critical' },
    PAYMENT_FAILED: { label: 'Payment failed', icon: 'alert', severity: 'critical' },
    REFUND_REQUEST: { label: 'Refund requested', icon: 'sales', severity: 'warning' },
    REFUND_COMPLETED: { label: 'Refund completed', icon: 'check', severity: 'info' },
    CASH_SHORTAGE: { label: 'Cash shortage', icon: 'alert', severity: 'critical' },
    CASH_OVER: { label: 'Cash over', icon: 'alert', severity: 'warning' },
    SHIFT_OPENED: { label: 'Shift opened', icon: 'check', severity: 'info' },
    SHIFT_CLOSED: { label: 'Shift closed', icon: 'check', severity: 'info' },
    SHORTAGE_PAYMENT: { label: 'Shortage payment', icon: 'check', severity: 'info' },
    SHORTAGE_CLEARED: { label: 'Shortage cleared', icon: 'check', severity: 'info' },
    SALE_CANCELLED: { label: 'Sale cancelled', icon: 'sales', severity: 'warning' },
    PRICE_OVERRIDE: { label: 'Price changed', icon: 'tag', severity: 'warning' },
    CASH_PURCHASE_PAYMENT: { label: 'Cash paid for purchase', icon: 'wallet', severity: 'warning' },
    COST_ABOVE_PRICE: { label: 'Cost above selling price', icon: 'alert', severity: 'critical' },
    SUSPICIOUS_STOCK: { label: 'Suspicious stock', icon: 'inventory', severity: 'critical' },
    ABNORMAL_PRICE: { label: 'Abnormal prices', icon: 'tag', severity: 'warning' },
    TRANSFER_REQUESTED: { label: 'Transfer requested', icon: 'branches', severity: 'info' },
    ETIMS_FAILED: { label: 'eTIMS failed', icon: 'alert', severity: 'critical' },
    CREDIT_DUE: { label: 'Credit due', icon: 'employees', severity: 'warning' },
    CREDIT_SALE: { label: 'Credit sale', icon: 'sales', severity: 'info' },
    CUSTOMER_PAYMENT: { label: 'Payment received', icon: 'check', severity: 'info' },
    SYSTEM_ALERT: { label: 'System alert', icon: 'alert', severity: 'warning' },
    EMPLOYEE_ALERT: { label: 'Staff alert', icon: 'alert', severity: 'warning' },
    TICKET_CREATED: { label: 'Ticket raised', icon: 'alert', severity: 'info' },
    TICKET_REPLY: { label: 'Support replied', icon: 'bell', severity: 'info' },
    TICKET_UPDATED: { label: 'Ticket updated', icon: 'check', severity: 'info' },
    TICKET_RESOLVED: { label: 'Ticket resolved', icon: 'check', severity: 'info' },
    TICKET_CLOSED: { label: 'Ticket closed', icon: 'check', severity: 'info' },


    BILLING_INVOICE: { label: 'New invoice', icon: 'wallet', severity: 'info' },
BILLING_DUE: { label: 'Payment due', icon: 'alert', severity: 'warning' },
BILLING_PAYMENT: { label: 'Billing payment', icon: 'check', severity: 'info' },
BILLING_LOCKED: { label: 'Account locked', icon: 'alert', severity: 'critical' },
BILLING_RESTORED: { label: 'Account restored', icon: 'check', severity: 'info' },
BILLING_TRIAL: { label: 'Free trial', icon: 'bell', severity: 'warning' },
BILLING_NOTICE: { label: 'Billing notice', icon: 'bell', severity: 'warning' },
  BILLING_ADDON: { label: 'Premium feature', icon: 'bell', severity: 'info' },

FAKE_RECEIPT: { label: 'Fake receipt', icon: 'alert', severity: 'critical' },
OFFLINE_REVIEW: { label: 'Offline review', icon: 'alert', severity: 'warning' },
    EXPIRY_ALERT: { label: 'Expiry alert', icon: 'alert', severity: 'warning' },
  };

  // Same subset the backend's POST /notifications/alert accepts.
  const EMPLOYEE_RAISABLE_TYPES = ['LOW_STOCK', 'OUT_OF_STOCK', 'PAYMENT_FAILED', 'REFUND_REQUEST', 'CASH_SHORTAGE', 'CREDIT_DUE', 'SYSTEM_ALERT'];

  const QUICK_FILTERS = [
    ['', 'All'], ['CASH_SHORTAGE', 'Cash shortage'], ['SHIFT_CLOSED', 'Shifts'],
    ['SHORTAGE_PAYMENT', 'Shortage payments'], ['SHORTAGE_CLEARED', 'Shortages cleared'],
    ['LOW_STOCK', 'Stock'], ['EXPIRY_ALERT', 'Expiry'], ['SALE_CANCELLED', 'Sales'], ['PRICE_OVERRIDE', 'Price changes'], ['CASH_PURCHASE_PAYMENT', 'Cash purchases'], ['COST_ABOVE_PRICE', 'Cost above price'], ['SUSPICIOUS_STOCK', 'Suspicious stock'], ['ABNORMAL_PRICE', 'Abnormal prices'], ['FAKE_RECEIPT', 'Fake receipts'], ['REFUND_REQUEST', 'Refunds'],
    ['TRANSFER_REQUESTED', 'Transfers'], ['PAYMENT_FAILED', 'Payments'],
    ['CREDIT_DUE', 'Credit due'], ['CREDIT_SALE', 'Credit sales'], ['CUSTOMER_PAYMENT', 'Payments received'],
    ['BILLING_DUE', 'Billing due'], ['BILLING_PAYMENT', 'Billing payments'],
  ];

  function meta(type) {
    return TYPE_META[type] || { label: type, icon: 'alert', severity: 'info' };
  }

  window.NotificationTypes = { TYPE_META, EMPLOYEE_RAISABLE_TYPES, QUICK_FILTERS, meta };
})(window);