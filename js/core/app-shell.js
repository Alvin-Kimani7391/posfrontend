/* Keep the browser's install offer safe even if it fires before pwa.js loads */
window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); window.__bip = e; });
/* Mobile app layer: loaded once from here so no HTML page needs editing. */
(function () {
  try {
    if (!document.querySelector('link[href$="css/mobile-app.css"]')) {
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/mobile-app.css'; document.head.appendChild(l);
    }
    if (!document.querySelector('script[src$="js/core/mobile-tables.js"]')) {
      var sc = document.createElement('script'); sc.src = 'js/core/mobile-tables.js'; sc.defer = true; document.head.appendChild(sc);
    }
  } catch (e) { /* cosmetic only */ }
})();
/**
 * app-shell.js (merged: original shell + pharmacy till integration)
 * Every authenticated page (dashboard.html, branches.html, employees.html, ...)
 * has the same <div id="app-shell"></div> placeholder and the same
 * <body data-page="branches"> attribute. This file renders the sidebar,
 * topbar, and mobile bottom nav into that placeholder, wires up navigation
 * and logout - once, in one place - so no page has to duplicate that markup.
 *
 * Usage in a page's own script:
 *   const content = AppShell.mount({ title: 'Branches' });
 *   const user = AppShell.getUser();
 *
 * BRAND: the product name lives in ONE place (APP_NAME below). It is used for
 * the sidebar brand AND the browser tab title (set in mount()), so every page
 * that mounts the shell is consistent automatically.
 *
 * GUIDED TOURS: mount() also loads js/core/tour.js (see loadTour below), so every
 * page gets the first-visit tour and the ? help button without editing any HTML.
 *
 * ANNOUNCEMENTS: mount() also loads js/core/announcements.js (see loadAnnouncements
 * below) - platform notices from the super admin, shown as a pop-up or a scrolling
 * ticker depending on the page. The page is read from <body data-page="...">.
 *
 * CASH DRAWER: for users with sales.view, mount() loads js/core/cash-drawer.js and
 * shows a small drawer status chip in the topbar (click it for drawer settings).
 * Pages that need the drawer (sales.js) call AppShell.whenCashDrawerReady().
 *
 * PHARMACY TILL: for businesses with the pharmacyDispensing feature the till is split into
 * "Dispense prescription" and "Over the counter" (both open sales.html, see pharmacy-desk.js),
 * and the normal Sales link becomes "Sales history" (sales.html?view=history).
 */
(function (window) {
  const APP_NAME = 'Six Star Pos';

  const NAV_ITEMS = [
    { key: 'dashboard',     label: 'Dashboard',          icon: 'dashboard', href: 'dashboard.html' },
    // Setup guide: owner only (it edits business settings). Always reachable so the owner can resume it any time.
    { key: 'onboarding', hxHide: true,    label: 'Setup guide',        icon: 'rocket',    href: 'onboarding.html',    permission: 'settings.update', ownerOnly: true, badge: 'setup' },
    // Pharmacy: the till is split into the two things a pharmacy actually does (both open sales.html; see pharmacy-desk.js).
    { key: 'dispense-rx',  label: 'Dispense prescription', icon: 'pill', href: 'sales.html?desk=rx',  permission: 'sales.create', feature: ['pharmacyDispensing'] },
    { key: 'dispense-otc', label: 'Over the counter',      icon: 'bag',  href: 'sales.html?desk=otc', permission: 'sales.create', feature: ['pharmacyDispensing'] },
    { key: 'sales', hxHide: true,         label: 'Sales',              icon: 'sales',     href: 'sales.html',         permission: 'sales.view', phLabel: 'Sales history', phHref: 'sales.html?view=history' },
    // Anti-fraud: scan a receipt's QR to confirm it is a real sale. Open to every signed-in staff member (no permission).
    { key: 'verify', hxHide: true,        label: 'Verify receipt',     icon: 'shield',    href: 'verify.html' },
    // ---- Restaurant & accommodation (shown only when those modules are switched on; see isHospitality()).
    { key: 'hx-manager',       group: 'Restaurant',    label: 'Manager dashboard',    icon: 'gauge', href: 'hx-manager.html',     roles: ['OWNER', 'ADMIN', 'MANAGER'], permAny: ['restaurant.reports.view', 'accommodation.reports.view'], feature: ['restaurantOrdering', 'accommodation'] },
    { key: 'hx-cashier',       group: 'Restaurant',    label: 'Cashier desk',         icon: 'terminal',   href: 'hx-cashier.html',      permission: 'cashier.view', roles: ['OWNER', 'MANAGER', 'CASHIER'], feature: ['restaurantOrdering', 'accommodation'] },
    { key: 'hx-floor',        group: 'Restaurant',    label: 'Tables & orders',      icon: 'table',    href: 'hx-floor.html',        permission: 'restaurant.orders.view', feature: ['restaurantOrdering'] },
    { key: 'hx-kitchen',      group: 'Restaurant',    label: 'Kitchen & bar',        icon: 'flame',    href: 'hx-kitchen.html',      permission: 'restaurant.kitchen.view', feature: ['restaurantOrdering'] },
    { key: 'hx-bills',        group: 'Restaurant',    label: 'Bills & payments',     icon: 'receipt',  href: 'hx-bills.html',        permission: 'restaurant.bills.view', feature: ['restaurantOrdering'] },
    { key: 'hx-reservations', group: 'Restaurant',    label: 'Reservations',         icon: 'calendar', href: 'hx-reservations.html', permission: 'restaurant.reservations.view', feature: ['reservations'] },
    { key: 'hx-delivery',     group: 'Restaurant',    label: 'Delivery & pickup',    icon: 'bike',     href: 'hx-delivery.html',     permAny: ['restaurant.delivery.view', 'restaurant.delivery.self'], feature: ['restaurantOrdering'] },
    { key: 'hx-selfservice',  group: 'Restaurant',    label: 'Self-service kiosk',   icon: 'kiosk',  href: 'hx-selfservice.html',  permAny: ['restaurant.bills.view', 'restaurant.settings.manage'], feature: ['restaurantOrdering'] },
    { key: 'hx-live',         group: 'Restaurant',    label: 'Live tracking',        icon: 'pin',    href: 'hx-live.html',         permAny: ['restaurant.delivery.view', 'restaurant.delivery.cash', 'restaurant.delivery.qr'], feature: ['restaurantOrdering'] },
    { key: 'hx-storefront',   group: 'Restaurant',    label: 'Online storefront',    icon: 'globe',     href: 'hx-storefront.html',   permission: 'restaurant.guest.qr', feature: ['restaurantOrdering'] },
    { key: 'hx-tv',           group: 'Restaurant',    label: 'Live TV menu',         icon: 'tv',       href: 'hx-tv.html',           permission: 'tv.view', feature: ['restaurantOrdering'] },
    { key: 'hx-menu',         group: 'Restaurant',    label: 'Menu',                 icon: 'utensils', href: 'hx-menu.html',         permission: 'restaurant.menu.manage', feature: ['restaurantOrdering'] },
    { key: 'hx-stock',        group: 'Restaurant',    label: 'Ingredients & recipes',icon: 'box',      href: 'hx-stock.html',        permission: 'restaurant.ingredients.view', feature: ['recipeManagement'] },
    { key: 'hx-guest',        group: 'Restaurant',    label: 'Guest requests & QR',  icon: 'qr',       href: 'hx-guest.html',        permAny: ['restaurant.guest.view', 'restaurant.guest.qr'], feature: ['guestQrOrdering'] },
    { key: 'hx-employees',    page: 'employees', group: 'Restaurant', accGroup: 'Accommodation', label: 'Employees', icon: 'employees', href: 'employees.html', permission: 'employees.view' },
    { key: 'hx-staff',        group: 'Restaurant',    label: 'Shifts & tips',        icon: 'clock',    href: 'hx-staff.html',        permAny: ['restaurant.shifts.self', 'restaurant.shifts.view', 'restaurant.tips.view'], feature: ['restaurantOrdering'] },
    { key: 'hx-desk',         group: 'Accommodation', label: 'Front desk',           icon: 'key',      href: 'hx-desk.html',         permission: 'accommodation.stays.view', feature: ['accommodation'] },
    { key: 'hx-rooms',        group: 'Accommodation', label: 'Room board',           icon: 'bed',      href: 'hx-rooms.html',        permission: 'accommodation.rooms.view', feature: ['accommodation'] },
    { key: 'hx-stays',        group: 'Accommodation', label: 'Bookings',             icon: 'calendarCheck', href: 'hx-stays.html',        permission: 'accommodation.stays.view', feature: ['accommodation'] },
    { key: 'hx-housekeeping', group: 'Accommodation', label: 'Housekeeping',         icon: 'broom',    href: 'hx-housekeeping.html', permission: 'accommodation.housekeeping.view', feature: ['accommodation'] },
    { key: 'hx-reports',      group: 'Reports & setup', label: 'Reports',         icon: 'reports',  href: 'hx-reports.html',      permAny: ['restaurant.reports.view', 'accommodation.reports.view'], feature: ['restaurantOrdering', 'accommodation'] },
    { key: 'hx-expenses',     page: 'expenses',  group: 'Reports & setup', label: 'Expenses', icon: 'wallet', href: 'expenses.html', permission: 'expenses.view' },
    { key: 'hx-setup',        group: 'Reports & setup', label: 'Setup guide',     icon: 'flag',   href: 'hx-setup.html',        permAny: ['restaurant.settings.manage', 'restaurant.tables.manage', 'restaurant.menu.manage', 'accommodation.rooms.manage'], feature: ['restaurantOrdering', 'accommodation'] },
    { key: 'hx-restaurant-settings', group: 'Reports & setup', label: 'Restaurant settings', icon: 'sliders', href: 'hx-restaurant-settings.html', permAny: ['restaurant.settings.view', 'accommodation.settings.view', 'settings.update'], feature: ['restaurantOrdering', 'accommodation'] },
    { key: 'products', hxHide: true,      label: 'Products',           icon: 'tag',       href: 'products.html',      permission: 'products.view' },
    { key: 'inventory', hxHide: true,     label: 'Inventory',          icon: 'inventory', href: 'inventory.html',     permission: 'inventory.view', wsLabel: 'Wholesale inventory' },
    // Wholesale is no longer a separate section. For businesses with warehouses (feature multiWarehouse) the normal pages
    // become hybrids: Dashboard (wholesale desk), Wholesale inventory (warehouses + stock), Suppliers (+ payables) and
    // Reports (Wholesale tab). Selling, retail AND wholesale, is the single Sales screen (Retail | Wholesale switch).
    // Specialised screens: shown only when the business has the matching feature switched on
    // (feature = ANY of the listed flags) AND the user holds the permission.
    { key: 'batches', hxHide: true,       label: 'Batches & expiry',   icon: 'layers',    href: 'batches.html',       permission: 'batches.view',   feature: ['batchTracking', 'expiryTracking'] },
    // Pharmacy module: appears when the business has the Dispensing feature (business type Pharmacy switches it on).
    { key: 'pharmacy',      label: 'Pharmacy desk',      icon: 'pulse',     href: 'pharmacy.html',      permission: 'pharmacy.reports', feature: ['pharmacyDispensing'] },
    { key: 'prescriptions', label: 'Prescriptions',      icon: 'clipboard', href: 'prescriptions.html', permission: 'prescriptions.view', feature: ['pharmacyDispensing'] },
    { key: 'medicines',     label: 'Medicines',          icon: 'pill',      href: 'medicines.html',     permission: 'medicines.view', feature: ['pharmacyDispensing'] },
    { key: 'patients',      label: 'Patients',           icon: 'patient',   href: 'patients.html',      permission: 'patients.view',  feature: ['pharmacyDispensing'] },
    { key: 'pharmacy-compliance', label: 'Recalls & registers', icon: 'shield', href: 'pharmacy-compliance.html', permission: 'pharmacy.reports', feature: ['pharmacyDispensing'] },
    { key: 'pharmacy-settings', label: 'Pharmacy settings', icon: 'sliders', href: 'pharmacy-settings.html', permission: 'pharmacy.settings', feature: ['pharmacyDispensing'] },
    { key: 'liquor', hxHide: true,      label: 'Wines & spirits',    icon: 'shield',    href: 'liquor.html',        permAny: ['liquor.reports', 'liquor.settings', 'liquor.products', 'liquor.empties', 'liquor.tots'], feature: ['liquorCompliance', 'ageVerification', 'emptiesTracking', 'totSales'] },
    { key: 'shop', hxHide: true,        label: 'Shop tools',         icon: 'sliders',   href: 'shop.html',          permAny: ['shop.import', 'shop.prices.manage', 'shop.barcodes.manage', 'shop.promotions.manage', 'shop.reports.view', 'shop.onboarding.manage', 'shop.held.manage'] },
    { key: 'stocktakes', hxHide: true,    label: 'Stocktake',          icon: 'clipboard', href: 'stocktakes.html',    permission: 'stocktake.view' },
    { key: 'serials',       label: 'Serial numbers',     icon: 'hash',      href: 'serials.html',       permission: 'serials.view',   feature: ['serialNumberTracking'] },
    { key: 'warranty',      label: 'Warranty claims',    icon: 'shield',    href: 'warranty.html',      permission: 'warranty.view',  feature: ['warrantyManagement'] },
    { key: 'repairs',       label: 'Repairs',            icon: 'wrench',    href: 'repairs.html',       permission: 'repairs.view',   feature: ['repairManagement'] },
    { key: 'vehicles',      label: 'Vehicles',           icon: 'car',       href: 'vehicles.html',      permission: 'vehicles.view',  feature: ['vehicleManagement'] },
    { key: 'jobcards',      label: 'Job cards',          icon: 'clipboard', href: 'job-cards.html',     permission: 'jobcards.view',  feature: ['jobCards'] },

    { key: 'suppliers', hxHide: true,     label: 'Suppliers',          icon: 'truck',     href: 'suppliers.html',     permission: 'suppliers.view' },
    { key: 'purchases', hxHide: true,     label: 'Purchases',          icon: 'bag',       href: 'purchases.html',     permission: 'purchases.view' },
    { key: 'expenses', hxHide: true,      label: 'Expenses',           icon: 'wallet',    href: 'expenses.html',      permission: 'expenses.view' },
    { key: 'refunds', hxHide: true,       label: 'Refunds',            icon: 'refund',    href: 'refunds.html',       permission: 'refunds.view' },

    { key: 'reports', hxHide: true,       label: 'Reports',            icon: 'reports',   href: 'reports.html',       permission: 'reports.view' },
    { key: 'audit',         label: 'Audit log',          icon: 'audit',     href: 'audit-logs.html',    permission: 'audit.view' },
    { key: 'cash',          label: 'Registers & Shifts', icon: 'cash',      href: 'cash-register.html', permission: 'registers.view' },
    { key: 'offline',                label: 'Offline review',     icon: 'wifiOff',     href: 'offline-review.html', permission: 'offline.review' },

    { key: 'branches',      label: 'Branches',           icon: 'building',     href: 'branches.html',      permission: 'branches.view' },
    { key: 'employees', hxHide: true,     label: 'Employees',          icon: 'employees', href: 'employees.html',     permission: 'employees.view' },
    { key: 'access-control', label: 'Access control',     icon: 'shield',    href: 'access-control.html', permission: 'employees.permissions' },
    { key: 'customers',     label: 'Customers',          icon: 'contact',      href: 'customers.html',     permission: 'customers.view' },
    { key: 'crm',           label: 'CRM',                icon: 'crm', href: 'crm.html',           permission: 'reports.view' },
    { key: 'sms',           label: 'SMS & Alerts',       icon: 'message',    href: 'sms.html',           permission: 'reports.view' },
    { key: 'tickets',       label: 'Tickets',            icon: 'ticket',    href: 'tickets.html',       permission: 'tickets.view' },
    { key: 'notifications', label: 'Notifications',      icon: 'bell',      href: 'notifications.html', permission: 'notifications.view' },
   
    { key: 'billing',       label: 'Billing',            icon: 'card',    href: 'billing.html',       permission: 'billing.view' },
    { key: 'settings',      label: 'Settings',           icon: 'settings',  href: 'settings.html',      permission: 'settings.view' },
  ];

  // Items shown in the mobile bottom nav (kept short - 5 max is the mobile UX norm).
  const BOTTOM_NAV_KEYS = ['dashboard', 'products', 'reports', 'inventory', 'branches'];

  function requireAuthOrRedirect() {
    if (!window.Storage.isAuthenticated()) {
      window.location.href = 'login.html';
      return false;
    }
    return true;
  }

  function getUser() {
    return window.Storage.getUser();
  }

  /* ------------------------------------------------------------------ *
   * Branch switcher - inventory, and later sales/reports, are scoped to
   * a single branch at a time. This loads the business's branches once,
   * renders a dropdown in the topbar, and broadcasts a "branchchange"
   * window event so whichever page is open can refetch its data.
   *
   * IMPORTANT: getActiveBranchId() must be resolvable SYNCHRONOUSLY and
   * WITHOUT any network call, straight from data we already have at login
   * (user.branchIds). Pages like sales.js call this immediately on init,
   * before the branch-list fetch below has any chance to finish, and for
   * roles without branches.view permission (e.g. CASHIER) that fetch never
   * succeeds at all. If resolving the active branch depended on that
   * fetch, those pages would keep sending branchId: null. So this is
   * split into two independent concerns:
   *   1. Knowing which branch id is active - local, synchronous, always
   *      works as long as the user has at least one branchId.
   *   2. Rendering the switcher dropdown with branch names - needs the
   *      /branches list, requires permission, fails gracefully by just
   *      not showing a switcher.
   *
   * getActiveBranchName() follows the same rule: it never makes a request.
   * It answers from the /branches cache when that loaded, or from branch
   * objects already on the logged-in user (if the login response populated
   * them), and returns '' when the name is not known. Pages that show the
   * name listen with onBranchesLoaded() so they can fill it in once the
   * list arrives.
   * ------------------------------------------------------------------ */
  let branchesCache = null;

  function getActiveBranchId() {
    let id = window.Storage.getActiveBranchId();
    if (!id) {
      const user = getUser();
      const first = (user?.branchIds || [])[0];
      id = (first && typeof first === 'object' ? first._id || first.id : first) || null;
      if (id) window.Storage.setActiveBranchId(id);
    }
    return id || null;
  }

  /** Name of the active branch, or '' when it is not known (yet). Never makes a network call. */
  function getActiveBranchName() {
    const id = getActiveBranchId();
    if (!id) return '';

    const cached = branchesCache?.find((b) => b._id === id);
    if (cached?.name) return cached.name;

    // Some login responses already carry populated branch objects.
    const user = getUser();
    const pools = [user?.branches, user?.branchIds, user?.branch];
    for (const pool of pools) {
      const list = Array.isArray(pool) ? pool : pool ? [pool] : [];
      const hit = list.find((b) => b && typeof b === 'object' && (b._id === id || b.id === id));
      if (hit?.name) return hit.name;
    }
    return '';
  }

  const branchesKey = () => { const u = getUser(); return `pos.branches.${(u && (u._id || u.id)) || 'x'}`; };
  function readSavedBranches() {
    try { const v = JSON.parse(sessionStorage.getItem(branchesKey()) || 'null'); return Array.isArray(v) && v.length ? v : null; } catch { return null; }
  }
  function saveBranches(list) { try { sessionStorage.setItem(branchesKey(), JSON.stringify(list || [])); } catch { /* storage blocked */ } }
  function refreshBranchesQuietly() {
    window.Api.get('/branches', { page: 1, limit: 100, status: 'active' }, { background: true }).then(({ data }) => {
      const next = data.items || [];
      if (JSON.stringify(next) === JSON.stringify(branchesCache)) return;
      branchesCache = next; saveBranches(next);
      const wrap = document.getElementById('branch-switcher-wrap');
      const id = getActiveBranchId();
      if (wrap && id && next.length) renderBranchSwitcher(wrap, id);
    }).catch(() => { /* offline: the saved copy stays */ });
  }

  async function loadBranchSwitcher() {
    const wrap = document.getElementById('branch-switcher-wrap');
    if (!wrap) return;

    // Resolve the active id locally first - this must not depend on the
    // /branches fetch below succeeding (see note above).
    const activeId = getActiveBranchId();
    if (!activeId) {
      wrap.innerHTML = '';
      return;
    }

    try {
      if (!branchesCache) {
        const saved = readSavedBranches();
        if (saved) { branchesCache = saved; refreshBranchesQuietly(); } // instant: draw from the saved copy, update in the background
        else {
          const { data } = await window.Api.get('/branches', { page: 1, limit: 100, status: 'active' });
          branchesCache = data.items;
          saveBranches(branchesCache);
        }
      }
    } catch {
      // Likely a role without branches.view (e.g. CASHIER). That's fine -
      // the active branch id is already set above; we just don't have
      // names to render a dropdown with, so skip it silently.
      wrap.innerHTML = '';
      window.dispatchEvent(new CustomEvent('branchesloaded'));
      return;
    }

    if (!branchesCache.length) {
      wrap.innerHTML = '';
      window.dispatchEvent(new CustomEvent('branchesloaded'));
      return;
    }

    // If the previously-stored active id isn't in the fetched list
    // (e.g. stale/inactive branch), fall back to one the user actually
    // has access to.
    let resolvedId = activeId;
    if (!branchesCache.some((b) => b._id === resolvedId)) {
      const user = getUser();
      const ownIds = (user?.branchIds || []).map((b) => (b && typeof b === 'object' ? b._id || b.id : b));
      resolvedId = ownIds.find((id) => branchesCache.some((b) => b._id === id)) || branchesCache[0]._id;
      window.Storage.setActiveBranchId(resolvedId);
    }

    renderBranchSwitcher(wrap, resolvedId);
    window.dispatchEvent(new CustomEvent('branchesloaded'));
  }

  function renderBranchSwitcher(wrap, activeId) {
    const active = branchesCache.find((b) => b._id === activeId);
    wrap.innerHTML = `
      <button class="branch-switcher" id="branch-switcher-btn" type="button">
        ${window.Icons.get('store')}
        <span>${window.UI.escapeHtml(active?.name || 'Select branch')}</span>
        ${branchesCache.length > 1 ? window.Icons.get('chevronDown') : ''}
      </button>
    `;

    if (branchesCache.length <= 1) return; // nothing to switch to

    wrap.querySelector('#branch-switcher-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      wrap.querySelectorAll('.dropdown-menu').forEach((m) => m.remove());

      const menu = document.createElement('div');
      menu.className = 'dropdown-menu';
      menu.innerHTML = branchesCache.map((b) => `
        <button data-branch-id="${b._id}">${b._id === activeId ? window.Icons.get('check') : '<span style="width:18px;display:inline-block"></span>'} ${window.UI.escapeHtml(b.name)}</button>
      `).join('');
      wrap.appendChild(menu);

      menu.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.branchId;
          window.Storage.setActiveBranchId(id);
          renderBranchSwitcher(wrap, id);
          window.dispatchEvent(new CustomEvent('branchchange', { detail: { branchId: id } }));
        });
      });

      const closeOnOutsideClick = (evt) => {
        if (!menu.contains(evt.target)) {
          menu.remove();
          document.removeEventListener('click', closeOnOutsideClick);
        }
      };
      setTimeout(() => document.addEventListener('click', closeOnOutsideClick), 0);
    });
  }

  /** Registers a callback for branch-switch events; returns an unsubscribe function. */
  function onBranchChange(callback) {
    const handler = (e) => callback(e.detail.branchId);
    window.addEventListener('branchchange', handler);
    return () => window.removeEventListener('branchchange', handler);
  }

  /** Registers a callback for when the branch list (and so branch names) finished loading; returns an unsubscribe function. */
  function onBranchesLoaded(callback) {
    const handler = () => callback();
    window.addEventListener('branchesloaded', handler);
    return () => window.removeEventListener('branchesloaded', handler);
  }

  /* ------------------------------------------------------------------ *
   * BUSINESS PROFILE (type + feature flags) - drives menu personalisation.
   * Every role may read GET /business/profile (a cashier cannot read /business).
   * The last answer is cached in localStorage so the menu is right on first paint; a fresh copy is
   * fetched on every page and, if it differs, the menu is redrawn.
   * Until a profile has ever loaded (e.g. first offline start) NO specialised item is hidden by
   * mistake: items without a feature flag always show, feature-gated ones stay hidden.
   * ------------------------------------------------------------------ */
  const PROFILE_KEY = 'pos.businessProfile';
  const SETUP_KEY = 'pos.setupProgress';
  let profile = readCachedProfile();
  let profilePromise = null;

  /* Wines & spirits get their own look (css/liquor.css: claret, brass and charcoal). Applied from the cached profile on first
     paint (works offline) and again whenever a fresh profile arrives. Other business types are left exactly as they were. */
  function applyBizTheme() {
    try {
      const liquor = !!profile && profile.businessType === 'wines_spirits';
      const root = document.documentElement;
      if (liquor) {
        root.setAttribute('data-biz', 'wines_spirits');
        if (!document.getElementById('liquor-theme-css')) {
          const l = document.createElement('link'); l.id = 'liquor-theme-css'; l.rel = 'stylesheet'; l.href = 'css/liquor.css';
          document.head.appendChild(l);
        }
      } else if (root.getAttribute('data-biz') === 'wines_spirits') {
        root.removeAttribute('data-biz');
        const l = document.getElementById('liquor-theme-css'); if (l) l.remove();
      }
    } catch { /* theming must never break a page */ }
  }
  applyBizTheme();

  function readCachedProfile() {
    try {
      const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
      const u = window.Storage.getUser();
      return p && u && String(p.userId) === String(u._id || u.id) ? p : null;
    } catch { return null; }
  }

  function getBusinessProfile() { return profile; }
  function hasFeature(...keys) {
    if (!profile || !profile.featureSettings) return false;
    return keys.some((k) => profile.featureSettings[k] === true);
  }

  function loadBusinessProfile({ force = false } = {}) {
    if (profilePromise && !force) return profilePromise;
    profilePromise = (async () => {
      try {
        const { data } = await window.Api.get('/business/profile');
        const u = window.Storage.getUser();
        const next = { ...data.profile, userId: u && (u._id || u.id) };
        const changed = JSON.stringify(profile && { ...profile, fetchedAt: 0 }) !== JSON.stringify({ ...next, fetchedAt: 0 });
        profile = next;
        applyBizTheme();
        try { localStorage.setItem(PROFILE_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
        setTimeout(loadOpsPlan, 0);
        if (changed) { rebuildSidebarNav(); window.dispatchEvent(new CustomEvent('businessprofilechange', { detail: next })); }
      } catch { /* offline or no access: keep the cached copy */ }
      return profile;
    })();
    return profilePromise;
  }

  function whenProfileReady() { return profile ? Promise.resolve(profile) : loadBusinessProfile(); } // cached copy is used at once; mount() already refreshes it in the background

  /** Re-fetch after the owner changes type/features (settings, picker). */
  function refreshBusinessProfile() { return loadBusinessProfile({ force: true }); }

  function onProfileChange(cb) {
    const h = (e) => cb(e.detail);
    window.addEventListener('businessprofilechange', h);
    return () => window.removeEventListener('businessprofilechange', h);
  }

  /** Sidebar label: pharmacies see "Sales history"; wholesale businesses see the hybrid names (e.g. "Wholesale inventory"). */
  function labelFor(item) {
    if (item.phLabel && hasFeature('pharmacyDispensing')) return item.phLabel;
    return item.wsLabel && hasFeature('multiWarehouse') ? item.wsLabel : item.label;
  }

  /** Which sidebar link is lit. The pharmacy till links share one page (sales.html), so the URL / desk mode decides. */
  function isActiveItem(item, activePage) {
    if (activePage === 'sales' && hasFeature('pharmacyDispensing')) {
      let q = null; try { q = new URLSearchParams(window.location.search); } catch { q = null; }
      const history = !!q && q.get('view') === 'history';
      const desk = (window.PharmacyDesk && window.PharmacyDesk.mode && window.PharmacyDesk.mode()) || (q && q.get('desk')) || 'otc';
      if (item.key === 'sales') return history;
      if (item.key === 'dispense-rx') return !history && desk === 'rx';
      if (item.key === 'dispense-otc') return !history && desk !== 'rx';
      return false;
    }
    return item.key === activePage || item.page === activePage;
  }

  // ---- Restaurant operating plan: once the owner has saved "Devices & printing", pages the restaurant has no device for are hidden.
  //      Never configured = show everything as before. The plan is cached so the menu is right on first paint.
  const OPS_KEY = 'pos.opsPlan';
  const uid = () => { try { const u = window.Storage.getUser(); return u && String(u._id || u.id); } catch { return null; } };
  let opsPlan = (() => { try { const p = JSON.parse(localStorage.getItem(OPS_KEY) || 'null'); return p && p.__u === uid() ? p : null; } catch { return null; } })();
  const OPS_RULES = {
    'hx-kitchen': (p) => p.kitchenScreen === true,                       // kitchen & bar screen
    'hx-cashier': (p) => p.devices && p.devices.cashierStation === true,  // cashier desk
    'hx-selfservice': (p) => p.devices && p.devices.selfServiceKiosk === true,
    'hx-staff': (p) => p.devices && (p.devices.waiterTablet === true || p.devices.cashierStation === true),
  };
  function opsAllows(item) {
    if (!opsPlan || opsPlan.configured !== true || !hasFeature('restaurantOrdering')) return true;
    const rule = OPS_RULES[item.key];
    return rule ? !!rule(opsPlan) : true;
  }
  async function loadOpsPlan() {
    try {
      if (!hasFeature('restaurantOrdering')) return;
      const { data } = await window.Api.get('/restaurant/operations/plan', {}, { background: true });
      const raw = data && (data.plan || data); if (!raw || typeof raw !== 'object') return; const next = { ...raw, __u: uid() };
      const changed = JSON.stringify(next) !== JSON.stringify(opsPlan);
      opsPlan = next; try { localStorage.setItem(OPS_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
      if (changed) rebuildSidebarNav();
    } catch { /* offline / no permission: keep the cached plan */ }
  }

  function itemVisibleForBusiness(item) {
    if (item.feature && !hasFeature(...item.feature)) return false;
    return opsAllows(item);
  }

  function setupBadgeHtml() {
    try {
      const p = JSON.parse(localStorage.getItem(SETUP_KEY) || 'null');
      if (!p || !p.total || p.done >= p.total) return '';
      return `<span class="nav-badge" title="Setup guide progress">${p.done}/${p.total}</span>`;
    } catch { return ''; }
  }

  /** Called by the setup guide / dashboard so the sidebar can show "3/9". */
  function setSetupProgress(done, total) {
    try { localStorage.setItem(SETUP_KEY, JSON.stringify({ done, total })); } catch { /* ignore */ }
    const link = document.querySelector('.sidebar-link[data-nav-key="onboarding"]');
    if (link) { link.querySelector('.nav-badge')?.remove(); link.insertAdjacentHTML('beforeend', setupBadgeHtml()); }
  }

  function rebuildSidebarNav() {
    const nav = document.querySelector('#sidebar .sidebar-nav');
    if (!nav) return;
    const active = document.body.dataset.page || '';
    nav.innerHTML = `${hwShell() ? '' : '<div class="sidebar-section-label">Menu</div>'}${buildSidebarNav(active)}`;
    window.Permissions.applyPermissionGates(nav, getUser());
    const bn = document.querySelector('.bottom-nav');
    if (bn) {
      bn.innerHTML = buildBottomNav(active);
      bn.querySelectorAll('.bottom-nav-item').forEach((btn) => btn.addEventListener('click', () => { if (btn.dataset.href) window.location.href = btn.dataset.href; }));
    }
    nav.querySelectorAll('.sidebar-link').forEach((a) => {
      if (!a.title) a.title = a.textContent.replace(/\s+/g, ' ').trim();
      a.addEventListener('click', () => {
        document.getElementById('sidebar')?.classList.remove('open');
        document.getElementById('sidebar-overlay')?.classList.remove('visible');
      });
    });
  }

  /** Restaurant / accommodation business: the menu is built around the floor, kitchen and front desk. */
  function isHospitality() {
    if (!profile) return false;
    const f = profile.featureSettings || {};
    return profile.businessType === 'restaurant' || f.restaurantOrdering === true || f.accommodation === true;
  }


  /** Restaurant / accommodation businesses: every shared page (Employees, Expenses, Customers, Branches, Settings ...)
   *  gets the same black rail, blue accent, rounded cards and type as the hx-* pages. */
  const SKIN_CSS = ['css/hospitality.css', 'css/hx-redesign.css', 'css/hx-pro.css', 'css/hx-fixes.css'];
  function applyHxSkin() {
    const page = document.body.getAttribute('data-page') || '';
    const on = isHospitality() && !/^hx-/.test(page) && !['login', 'register', 'verify', 'kiosk', 'track', 'rider', 'store', 'offline', 'admin'].includes(page) && !/^admin/.test(page);
    document.body.classList.toggle('hx-skin', !!on);
    if (!on) return;
    SKIN_CSS.forEach((h) => { if (!document.querySelector(`link[data-hx-skin="${h}"]`)) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; l.setAttribute('data-hx-skin', h); document.head.appendChild(l); } });
    if (!document.querySelector('link[data-hx-skin="font"]')) { const f = document.createElement('link'); f.rel = 'stylesheet'; f.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap'; f.setAttribute('data-hx-skin', 'font'); document.head.appendChild(f); }
  }
  window.addEventListener('businessprofilechange', () => { applyHxSkin(); applyHwSkin(); refreshHwBrand(); hwCollapseInit(); });

  /** Hardware & building materials business: navy + lime look on every shared page (css/hw-skin.css). */
  function isHardware() { return !!profile && profile.businessType === 'hardware'; }
  const HW_SKIN_PAGES_OFF = ['login', 'register', 'verify', 'kiosk', 'track', 'rider', 'store', 'offline'];
  function applyHwSkin() {
    const page = document.body.getAttribute('data-page') || '';
    const on = isHardware() && !HW_SKIN_PAGES_OFF.includes(page) && !/^(admin|hx-)/.test(page);
    document.body.classList.toggle('hw-skin', !!on);
    if (!on) { const t = document.querySelector('meta[name="theme-color"]'); if (t && t.content === '#1d1c35' && !isHardware()) t.content = '#0f766e'; return; }
    if (!document.querySelector('link[data-hw-skin="css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/hw-skin.css'; l.setAttribute('data-hw-skin', 'css'); document.head.appendChild(l); }
    if (!document.querySelector('link[data-hx-skin="font"]')) { const f = document.createElement('link'); f.rel = 'stylesheet'; f.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap'; f.setAttribute('data-hx-skin', 'font'); document.head.appendChild(f); }
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = '#1d1c35';
  }


  /** Hardware shared pages: same brand block, caption and footer as the hardware workspace (hardware/index.html). */
  function hwShell() { return isHardware() && !isHospitality(); }
  function hwBrandHtml() {
    return `<div class="sidebar-brand hw-brand"><span class="logo-mark hw-logo"><img src="icons/icon-192.png" alt="" width="42" height="42"></span><span class="nm">${window.UI.escapeHtml(hwBrandName())}<small>HARDWARE &amp; BUILDING MATERIALS</small></span><button class="hw-collapse" id="hw-collapse" type="button" title="Collapse menu" aria-label="Collapse menu">&lsaquo;</button></div>`;
  }
  function hwFooterHtml(user) {
    return `<div class="hw-foot"><div class="fu"><b>${window.UI.escapeHtml(user?.name || '')}</b><small>${window.UI.escapeHtml(hwHuman(user?.role))}</small></div><a id="hw-out" href="#" title="Sign out"><i>${hwIcon('logout', 17, 1.9)}</i><span class="t">Sign out</span></a></div>`;
  }
  /** Same collapse button + remembered state ("hw.rail") as the hardware workspace, so the menu looks and behaves identically on every page. */
  function hwCollapseApply(on, save) {
    document.body.classList.toggle('hw-collapsed', !!on);
    const b = document.getElementById('hw-collapse');
    if (b) { b.title = on ? 'Expand menu' : 'Collapse menu'; b.setAttribute('aria-label', b.title); }
    if (save) { try { localStorage.setItem('hw.rail', on ? '1' : '0'); } catch { /* blocked */ } }
  }
  function hwCollapseInit() {
    if (!hwShell()) return;
    let saved = false; try { saved = localStorage.getItem('hw.rail') === '1'; } catch { /* blocked */ }
    hwCollapseApply(saved, false);
    if (!document.documentElement.dataset.hwCollapseBound) {
      document.documentElement.dataset.hwCollapseBound = '1';
      document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#hw-collapse')) hwCollapseApply(!document.body.classList.contains('hw-collapsed'), true); });
    }
  }
  function refreshHwBrand() {
    const b = document.querySelector('#sidebar .sidebar-brand');
    if (!b || !hwShell()) return;
    b.outerHTML = hwBrandHtml();
    const f = document.querySelector('#sidebar .sidebar-footer');
    if (f && !f.querySelector('.hw-foot')) { f.insertAdjacentHTML('afterbegin', hwFooterHtml(getUser())); document.getElementById('hw-out')?.addEventListener('click', (e) => { e.preventDefault(); handleLogout(); }); }
  }

  function itemAllowed(item, user) {
    if (!itemVisibleForBusiness(item)) return false;
    if (item.ownerOnly && user?.role !== 'OWNER') return false;
    if (item.roles && !item.roles.includes(user?.role)) return false;
    if (item.hxHide && isHospitality()) return false;
    if (item.permAny && !item.permAny.some((p) => window.Permissions.can(user, p))) return false;
    return true;
  }

  function hrefFor(item) {
    if (item.key === 'dashboard' && isHospitality()) return 'hx-dashboard.html';
    if (item.key === 'dashboard' && isHardware()) return 'hardware/index.html';
    if (item.phHref && hasFeature('pharmacyDispensing')) return item.phHref;
    return item.href;
  }

  /* ---- Hardware businesses: shared pages (Inventory, Billing, Settings ...) keep the HARDWARE menu, same as /hardware/ ---- */
  // [id, label, icon, permissions(any) or null, group]  - same order and ids as hardware/js/hw-core.js
  const HW_ICONS = {"home":"<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"1.6\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"1.6\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1.6\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"1.6\"/>","counter":"<circle cx=\"9\" cy=\"20\" r=\"1.2\"/><circle cx=\"18\" cy=\"20\" r=\"1.2\"/><path d=\"M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6\"/>","quotes":"<path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z\"/><path d=\"M14 2v6h6M8 13h8M8 17h8\"/>","projects":"<rect x=\"8\" y=\"2\" width=\"8\" height=\"4\" rx=\"1\"/><path d=\"M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 12h6M9 16h6\"/>","deposits":"<path d=\"M20 12V8H6a2 2 0 0 1 0-4h12v4\"/><path d=\"M4 6v12a2 2 0 0 0 2 2h14v-4\"/><path d=\"M18 12a2 2 0 0 0 0 4h4v-4z\"/>","dispatch":"<path d=\"M22 2 11 13\"/><path d=\"M22 2l-7 20-4-9-9-4z\"/>","fleet":"<path d=\"M1 3h15v13H1z\"/><path d=\"M16 8h4l3 3v5h-7z\"/><circle cx=\"5.5\" cy=\"18.5\" r=\"2.5\"/><circle cx=\"18.5\" cy=\"18.5\" r=\"2.5\"/>","shelves":"<path d=\"M21 8v13H3V8\"/><rect x=\"1\" y=\"3\" width=\"22\" height=\"5\" rx=\"1\"/><path d=\"M10 12h4\"/>","stock":"<path d=\"M21 16V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z\"/><path d=\"M3.3 7 12 12l8.7-5M12 22V12\"/>","pricing":"<path d=\"M19 5 5 19\"/><circle cx=\"6.5\" cy=\"6.5\" r=\"2.5\"/><circle cx=\"17.5\" cy=\"17.5\" r=\"2.5\"/>","suppliers":"<path d=\"m17 1 4 4-4 4\"/><path d=\"M3 11V9a4 4 0 0 1 4-4h14\"/><path d=\"m7 23-4-4 4-4\"/><path d=\"M21 13v2a4 4 0 0 1-4 4H3\"/>","finance":"<rect x=\"2\" y=\"6\" width=\"20\" height=\"12\" rx=\"2\"/><circle cx=\"12\" cy=\"12\" r=\"2.4\"/><path d=\"M6 12h.01M18 12h.01\"/>","reports":"<path d=\"M3 3v18h18\"/><path d=\"M18 17V9M13 17V5M8 17v-3\"/>","settings":"<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z\"/>","rocket":"<path d=\"M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z\"/><path d=\"m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z\"/><path d=\"M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0\"/><path d=\"M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5\"/>","external":"<path d=\"M15 3h6v6\"/><path d=\"M10 14 21 3\"/><path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/>","logout":"<path d=\"M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4\"/><polyline points=\"16 17 21 12 16 7\"/><line x1=\"21\" x2=\"9\" y1=\"12\" y2=\"12\"/>"};
  const hwIcon = (k, size, sw) => `<svg class="hw-svg" width="${size || 18}" height="${size || 18}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw || 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HW_ICONS[k] || ''}</svg>`;
  /** Same name + caption the hardware workspace shows at the top of its menu (never the generic product name). */
  function hwBrandName() { return (profile && (profile.name || profile.businessName)) || 'Hardware'; }
  function hwHuman(r) { return String(r || '').toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()); }
  const HW_NAV = [
    ['home', 'Overview', 'home', null, 'Work'], ['counter', 'Counter till', 'counter', ['sales.create'], 'Work'], ['quotes', 'Quotes & orders', 'quotes', ['hardware.quotes'], 'Work'],
    ['projects', 'Projects & BOQ', 'projects', ['hardware.quotes', 'hardware.boq'], 'Work'], ['deposits', 'Deposits', 'deposits', ['hardware.deposits'], 'Work'],
    ['dispatch', 'Dispatch & deliveries', 'dispatch', ['hardware.deliveries', 'hardware.deliver'], 'Yard & delivery'], ['fleet', 'Fleet & transport', 'fleet', ['hardware.transport'], 'Yard & delivery'],
    ['shelves', 'Shelves & picking', 'shelves', ['hardware.locations', 'hardware.remnants', 'hardware.repack'], 'Yard & delivery'],
    ['stock', 'Products & specs', 'stock', ['hardware.profile', 'hardware.quotes'], 'Stock & prices'], ['pricing', 'Contractor pricing', 'pricing', ['hardware.pricing', 'hardware.quotes'], 'Stock & prices'],
    ['suppliers', 'Suppliers & landed cost', 'suppliers', ['hardware.supplier'], 'Stock & prices'],
    ['finance', 'Finance', 'finance', ['hardware.finance'], 'Money'], ['reports', 'Reports', 'reports', ['hardware.reports', 'hardware.transport'], 'Money'],
    ['settings', 'Settings', 'settings', ['hardware.settings', 'hardware.templates'], 'Setup'],
  ];
  // Shop tools: shared pages. [nav key, label override]
  const HW_SHOP = [['inventory', 'Inventory'], ['purchases', 'Purchases'], ['customers', 'Customers'], ['expenses', 'Expenses'], ['cash-register', 'Cash register'], ['sales', 'Sales history'], ['refunds', 'Returns'], ['employees', 'Staff'], ['access-control', 'Access control'], ['billing', 'Billing'], ['settings', 'Business settings']];
  const HW_GRANTS = {
    CASHIER: ['hardware.quotes', 'hardware.deposits', 'sales.create', 'shifts.open', 'shifts.close', 'sales.view'], SALES_REP: ['hardware.quotes', 'sales.create', 'sales.view', 'hardware.boq', 'hardware.deposits'],
    STOREKEEPER: ['hardware.profile', 'hardware.locations', 'hardware.remnants', 'hardware.deliveries', 'hardware.repack', 'hardware.supplier'], DISPATCHER: ['hardware.deliveries', 'hardware.transport', 'hardware.transport.costs', 'hardware.locations'],
    DRIVER: ['hardware.deliver', 'hardware.transport.costs'], ACCOUNTANT: ['hardware.reports', 'hardware.finance', 'hardware.transport', 'hardware.deposits', 'hardware.supplier'],
  };
  function hwCan(perms) {
    if (!perms || !perms.length) return true;
    const u = getUser() || {};
    if (u.role === 'OWNER') return true;
    if (Array.isArray(u.permissions)) return perms.some((p) => u.permissions.includes(p)); // server-computed
    if (['ADMIN', 'MANAGER'].includes(u.role)) return true;
    return perms.some((p) => (HW_GRANTS[u.role] || []).includes(p) || window.Permissions.can(u, p));
  }
  function buildHardwareNav(activePage) {
    const user = getUser(); let last = ''; let html = '';
    HW_NAV.filter((n) => hwCan(n[3])).forEach((n) => {
      if (n[4] !== last) { html += `<div class="sidebar-section-label sep"><span>${n[4]}</span></div>`; last = n[4]; }
      html += `<a class="sidebar-link" data-nav-key="hw-${n[0]}" href="hardware/index.html#/${n[0]}" title="${n[1]}"><i>${hwIcon(n[2])}</i><span class="t">${n[1]}</span></a>`;
    });
    let shop = '';
    HW_SHOP.forEach(([key, label]) => {
      const item = NAV_ITEMS.find((i) => i.key === key) || (key === 'cash-register' ? { key, icon: 'wallet', href: 'cash-register.html', permission: 'shifts.view' } : null);
      if (!item || (item.ownerOnly && user?.role !== 'OWNER') || (item.roles && !item.roles.includes(user?.role))) return;
      if (item.permission && !window.Permissions.can(user, item.permission) && !['OWNER', 'ADMIN'].includes(user?.role)) return;
      const active = key === activePage || (key === 'cash-register' && activePage === 'cash');
      shop += `<a class="sidebar-link ${active ? 'active on' : ''}" data-nav-key="${key}" href="${item.href}" title="${label}"><i>${hwIcon('external', 16, 1.9)}</i><span class="t">${label}</span></a>`;
    });
    if (shop) html += `<div class="sidebar-section-label sep"><span>Shop tools</span></div>${shop}`;
    html += `<div class="hw-promo"><span class="ic">${hwIcon('rocket', 34, 1.9)}</span><p>Customer at the counter?<br>Start a sale in one tap.</p><a href="hardware/index.html#/counter">New sale!</a></div>`;
    return html;
  }

  function buildSidebarNav(activePage) {
    const user = getUser();
    const hx = isHospitality();
    if (isHardware() && !hx) return buildHardwareNav(activePage);
    let lastGroup = null;
    return NAV_ITEMS.filter((i) => itemAllowed(i, user) && !(hx === false && i.group)).map((item) => {
      const gated = item.permission ? `data-requires-permission="${item.permission}"` : '';
      const activeClass = isActiveItem(item, activePage) ? 'active' : '';
      const disabled = item.disabled;
      let label = '';
      if (hx) {
        const g = item.key === 'dashboard' ? '' : ((item.accGroup && hasFeature('accommodation') && !hasFeature('restaurantOrdering') ? item.accGroup : item.group) || 'Business');
        if (g !== lastGroup) { if (g) label = `<div class="sidebar-section-label" data-group="${g.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}">${g}</div>`; lastGroup = g; }
      }
      return `${label}
        <a class="sidebar-link ${activeClass}" ${gated} data-nav-key="${item.key}"
           href="${disabled ? '#' : hrefFor(item)}"
           title="${disabled ? 'Coming soon' : labelFor(item)}"
           ${disabled ? 'style="opacity:.45;pointer-events:none"' : ''}>
          <span class="icon">${window.Icons.get(item.icon)}</span>
          <span>${labelFor(item)}</span>
          ${item.badge === 'setup' ? setupBadgeHtml() : ''}
        </a>`;
    }).join('');
  }

  function bottomNavKeys() {
    if (!isHospitality()) return BOTTOM_NAV_KEYS;
    const user = getUser();
    const want = ['dashboard', 'hx-manager', 'hx-cashier', 'hx-floor', 'hx-kitchen', 'hx-desk', 'hx-rooms', 'hx-bills', 'hx-stays', 'hx-housekeeping', 'hx-delivery', 'hx-guest'];
    return want.filter((k) => { const it = NAV_ITEMS.find((n) => n.key === k); return it && itemAllowed(it, user) && (!it.permission || window.Permissions.can(user, it.permission)); }).slice(0, 5);
  }

  function buildBottomNav(activePage) {
    if (isHardware() && !isHospitality()) {
      const tabs = [['counter', 'Till', 'terminal', 'hardware/index.html#/counter', ['sales.create']], ['quotes', 'Quotes', 'receipt', 'hardware/index.html#/quotes', ['hardware.quotes']], ['dispatch', 'Dispatch', 'truck', 'hardware/index.html#/dispatch', ['hardware.deliveries', 'hardware.deliver']],
        ['inventory', 'Stock', 'inventory', 'inventory.html', null], ['settings', 'Settings', 'settings', 'settings.html', null]];
      return tabs.filter((t) => hwCan(t[4])).map((t) => `<button class="bottom-nav-item ${t[0] === activePage ? 'active' : ''}" data-href="${t[3]}"><span class="icon">${window.Icons.get(t[2])}</span><span>${t[1]}</span></button>`).join('');
    }
    const keys = bottomNavKeys();
    const navUser = getUser();
    return keys.map((k) => NAV_ITEMS.find((n) => n.key === k)).filter(Boolean)
      .filter((item) => item.key !== 'reports' || !item.permission || window.Permissions.can(navUser, item.permission)).map((item) => `
      <button class="bottom-nav-item ${item.key === activePage ? 'active' : ''}"
              data-href="${item.disabled ? '' : hrefFor(item)}"
              ${item.disabled ? 'style="opacity:.45"' : ''}>
        <span class="icon">${window.Icons.get(item.icon)}</span>
        <span>${labelFor(item)}</span>
      </button>
    `).join('');
  }

  function shellTemplate(user, title, activePage) {
    return `
      <div class="sidebar-overlay" id="sidebar-overlay"></div>
      <aside class="sidebar" id="sidebar">
        ${hwShell() ? hwBrandHtml() : `<div class="sidebar-brand">
          <span class="logo-mark">${window.Icons.get('store')}</span>
          <span>${window.UI.escapeHtml(APP_NAME)}</span>
        </div>`}
        <nav class="sidebar-nav">
          ${hwShell() ? '' : '<div class="sidebar-section-label">Menu</div>'}
          ${buildSidebarNav(activePage)}
        </nav>
        <div class="sidebar-footer">
          ${hwShell() ? hwFooterHtml(user) : ''}
          <div class="sidebar-user">
            <div class="avatar">${window.UI.initials(user?.name)}</div>
            <div class="sidebar-user-info">
              <div class="name">${window.UI.escapeHtml(user?.name || '')}</div>
              <div class="role">${window.UI.escapeHtml(user?.role || '')}</div>
            </div>
          </div>
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar">
          <div class="topbar-left">
            <button class="menu-btn desktop-hidden" id="sidebar-toggle" aria-label="Open menu">${window.Icons.get('menu')}</button>
            <div class="topbar-title">${window.UI.escapeHtml(title)}</div>
          </div>
          <div class="topbar-right">
            <span id="lang-switch-wrap"></span>
            <span id="country-flag"></span>
            <div class="dropdown" id="drawer-chip-wrap"></div>
            <div class="dropdown" id="branch-switcher-wrap"></div>
            <div class="dropdown" id="notif-bell-wrap"></div>
            <button class="btn btn-ghost btn-icon" id="logout-btn" title="Log out">${window.Icons.get('logout')}</button>
          </div>
        </header>
        <main class="page-content" id="page-content"></main>
      </div>

      <nav class="bottom-nav">${buildBottomNav(activePage)}</nav>
    `;
  }

  async function handleLogout() {
    // A cash drawer that is still open must be closed first.
    if (window.CashDrawer?.isLocked()) {
      window.UI.toast.error('Close the cash drawer before logging out.');
      return;
    }
    if (window.Offline && window.Offline.outbox) {
      const p = window.Offline.outbox.cached();
      if (p.count > 0) { window.UI.toast.error(`${p.count} offline item(s) are still waiting to sync. Connect and let them sync before logging out.`); return; }
    }
    const ok = await window.UI.confirmDialog({
      title: 'Log out?',
      message: 'You will need to sign in again to continue.',
      confirmText: 'Log out',
      danger: true,
    });
    if (!ok) return;
    // Instant: show the sign-out screen, tell the server in the background, clear this device and go.
    try {
      const veil = document.createElement('div');
      veil.className = 'signout-veil';
      veil.innerHTML = '<div class="signout-card"><span class="signout-spin"></span><b>Signing out…</b></div>';
      document.body.appendChild(veil);
    } catch { /* cosmetic */ }
    window.Api.logoutFast();
    try {
      // Keep the roster, PINs and offline permissions: a shared till needs them so cashiers can unlock it with no internet.
      // Only the "who is at the till" markers are cleared. A lost or stolen till is stopped with Block on the Tills screen.
      sessionStorage.removeItem('pos.offline.active');
      sessionStorage.removeItem('pos.offline.unlockedAt');
    } catch { /* ignore */ }
    window.Storage.clearSession();
    window.location.replace('login.html');
  }

  /** Tapping a menu item reacts at once: the item lights up, a thin progress bar runs and the page dims slightly until the next one appears. */
  /** Keeps big figures as large as possible: only a number that would be cut off is made just small enough to fit. */
  function installKpiFit() {
    if (window.__kpiFit || !document.body) return;
    window.__kpiFit = true;
    const fit = (el) => {
      el.style.removeProperty('font-size');
      if (!el.clientWidth) return;
      let fs = parseFloat(window.getComputedStyle(el).fontSize) || 24;
      let guard = 0;
      while (el.scrollWidth > el.clientWidth + 1 && fs > 11 && guard < 40) {
        fs -= 0.5; guard += 1;
        el.style.setProperty('font-size', `${fs}px`, 'important');
      }
    };
    let queued = false;
    const run = () => { queued = false; document.querySelectorAll('.kpi-value, .stat-value').forEach(fit); };
    const sched = () => { if (!queued) { queued = true; window.requestAnimationFrame(run); } };
    new MutationObserver(sched).observe(document.body, { childList: true, subtree: true, characterData: true });
    window.addEventListener('resize', sched);
    sched();
  }

  function installNavFeedback() {
    if (window.__navFx || !document.body) return;
    window.__navFx = true;
    const bar = document.createElement('div');
    bar.id = 'nav-progress';
    document.body.appendChild(bar);
    const reset = () => { document.documentElement.classList.remove('nav-leaving'); bar.classList.remove('run'); };
    const go = () => { document.documentElement.classList.add('nav-leaving'); bar.classList.add('run'); setTimeout(reset, 8000); };
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || !e.target.closest) return;
      const b = e.target.closest('.bottom-nav-item[data-href]');
      if (b) {
        document.querySelectorAll('.bottom-nav-item.active').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        go();
        return;
      }
      const a = e.target.closest('a[href]');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const h = a.getAttribute('href');
      if (!h || h[0] === '#' || /^(javascript|mailto|tel|sms):/i.test(h)) return;
      try {
        const u = new URL(a.href, window.location.href);
        if (u.origin !== window.location.origin || (u.pathname === window.location.pathname && u.search === window.location.search)) return;
      } catch { return; }
      go();
    });
    window.addEventListener('pageshow', reset);
  }

  function bindShellEvents() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    const toggle = document.getElementById('sidebar-toggle');

    const openSidebar = () => { sidebar.classList.add('open'); overlay.classList.add('visible'); };
    const closeSidebar = () => { sidebar.classList.remove('open'); overlay.classList.remove('visible'); };

    toggle?.addEventListener('click', openSidebar);
    overlay?.addEventListener('click', closeSidebar);
    sidebar.querySelectorAll('.sidebar-link').forEach((link) => link.addEventListener('click', closeSidebar));

    document.getElementById('logout-btn')?.addEventListener('click', handleLogout);
    document.getElementById('hw-out')?.addEventListener('click', (e) => { e.preventDefault(); handleLogout(); });

    document.querySelectorAll('.bottom-nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const href = btn.dataset.href;
        if (href) window.location.href = href;
      });
    });
  }

  /**
   * Guided tours (first-visit walkthrough + ? help button).
   * Injected once per page, after the shell exists. Wrapped so a missing or
   * broken tour file can never affect the app itself.
   */
  function loadTour() {
    try {
      if (window.Tour || document.getElementById('tour-script')) return;
      const s = document.createElement('script');
      s.id = 'tour-script';
      s.src = 'js/core/tour.js';
      s.async = true;
      s.onerror = () => console.warn('Tour: js/core/tour.js could not be loaded');
      document.head.appendChild(s);
    } catch (err) {
      console.warn('Tour: not loaded', err);
    }
  }

  /**
   * Platform announcements (pop-up / scrolling ticker set by the super admin).
   * Same pattern as loadTour: injected once per page, and wrapped so a missing
   * or broken file can never affect the app. announcements.js starts itself once
   * it loads (AppShell is already defined by then) and fetches only what is
   * targeted at this user's role and this page (<body data-page>).
   */
  function loadAnnouncements() {
    try {
      if (window.Announcements || document.getElementById('announcements-script')) return;
      const s = document.createElement('script');
      s.id = 'announcements-script';
      s.src = 'js/core/announcements.js';
      s.async = true;
      s.onerror = () => console.warn('Announcements: js/core/announcements.js could not be loaded');
      document.head.appendChild(s);
    } catch (err) {
      console.warn('Announcements: not loaded', err);
    }
  }

  /** Country flag badge + one-time "choose your country" window for older accounts (js/core/country-flag.js). */
  function loadCountryFlag(user) {
    try {
      // Language switcher first (every user, including super admin pages that use this shell): the person's own language.
      if (window.I18n) { window.I18n.ready.then(() => window.I18n.mountSwitcher(document.getElementById('lang-switch-wrap'))); }
      if (!document.getElementById('country-flag-css')) { // styles the language switcher too, so load it for everyone
        const l = document.createElement('link');
        l.id = 'country-flag-css'; l.rel = 'stylesheet'; l.href = 'css/country-flag.css';
        document.head.appendChild(l);
      }
      if (user && user.role === 'SUPER_ADMIN') return;
      if (window.PosMoney || document.getElementById('country-flag-script')) return;
      const s = document.createElement('script');
      s.id = 'country-flag-script';
      s.src = 'js/core/country-flag.js';
      s.async = true;
      s.onerror = () => console.warn('Country flag: js/core/country-flag.js could not be loaded');
      document.head.appendChild(s);
    } catch { /* never block the page */ }
  }

  /** Billing banner (locked / overdue / trial). Same pattern as loadTour/loadAnnouncements. */
  function loadBillingBanner() {
    try {
      if (window.BillingBanner || document.getElementById('billing-banner-script')) return;
      const s = document.createElement('script');
      s.id = 'billing-banner-script';
      s.src = 'js/core/billing-banner.js';
      s.async = true;
      s.onerror = () => console.warn('Billing banner: js/core/billing-banner.js could not be loaded');
      document.head.appendChild(s);
    } catch (err) {
      console.warn('Billing banner: not loaded', err);
    }
  }

  /* ------------------------------------------------------------------ *
   * Cash drawer: lazy-loaded once per page (js/core/cash-drawer.js).
   * whenCashDrawerReady() resolves with window.CashDrawer (after it has reconnected to
   * the printer and restored any unfinished "close the drawer" lock) - or null when the
   * file could not be loaded, so the POS keeps working without it.
   * ------------------------------------------------------------------ */
  let cashDrawerPromise = null;

  function loadCashDrawer() {
    if (cashDrawerPromise) return cashDrawerPromise;
    cashDrawerPromise = new Promise((resolve) => {
      const done = () => {
        const cd = window.CashDrawer || null;
        if (!cd) { resolve(null); return; }
        Promise.resolve(cd.ready).then(() => resolve(cd), () => resolve(cd));
      };
      if (window.CashDrawer) { done(); return; }
      try {
        const s = document.createElement('script');
        s.id = 'cash-drawer-script';
        s.src = 'js/core/cash-drawer.js';
        s.async = true;
        s.onload = done;
        s.onerror = () => { console.warn('Cash drawer: js/core/cash-drawer.js could not be loaded'); resolve(null); };
        document.head.appendChild(s);
      } catch (err) {
        console.warn('Cash drawer: not loaded', err);
        resolve(null);
      }
    });
    return cashDrawerPromise;
  }

  function whenCashDrawerReady() { return loadCashDrawer(); }

  /** Small topbar chip: Drawer ready / Drawer open / Drawer: manual. Click -> drawer settings. */
  function mountDrawerChip(drawer) {
    const wrap = document.getElementById('drawer-chip-wrap');
    if (!wrap || !drawer) return;

    const paint = () => {
      const st = drawer.status();
      const locked = drawer.isLocked();
      const bad = st.enabled && !!st.lastError;
      const tone = bad || locked ? 'open' : st.connected ? 'ok' : 'off';
      const label = bad ? 'Drawer error' : locked ? 'Drawer open' : !st.enabled ? 'No drawer' : st.connected ? 'Drawer ready' : 'Drawer: not connected';
      wrap.innerHTML = `
        <button type="button" class="drawer-chip drawer-chip-${tone}" title="${bad ? String(st.lastError).replace(/"/g, '&quot;') : 'Cash drawer settings'}">
          ${window.Icons.get('cash')}<span>${label}</span>
        </button>`;
      wrap.querySelector('button').addEventListener('click', () => drawer.openSetup());
    };
    drawer.on(paint);
    paint();
  }

  /**
   * Pages opened from the Setup guide carry ?action=add (and ?from=onboarding&step=...).
   * runUrlAction('add-product-btn') clicks that page's own "Add" button once, so the owner lands
   * straight in the form. It respects permissions (hidden/disabled buttons are never clicked) and
   * removes the parameter so a refresh does not reopen the form.
   */
  function runUrlAction(buttonId) {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get('action') !== 'add') return false;
      const btn = document.getElementById(buttonId);
      q.delete('action');
      const qs = q.toString();
      window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''));
      if (!btn || btn.disabled || btn.classList.contains('hidden')) return false;
      setTimeout(() => btn.click(), 150);
      return true;
    } catch { return false; }
  }

  /** "Back to setup guide" bar for pages opened from the guide. */
  function mountSetupReturnBar(contentEl) {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get('from') !== 'onboarding' || !contentEl || document.getElementById('setup-return-bar')) return;
      const bar = document.createElement('div');
      bar.id = 'setup-return-bar';
      bar.className = 'setup-return-bar';
      bar.innerHTML = `<span>${window.Icons.get('rocket')} You are following the setup guide.</span><a class="btn btn-secondary btn-sm" href="onboarding.html">Back to setup guide</a>`;
      contentEl.prepend(bar);
    } catch { /* cosmetic only */ }
  }

  /** Owner-only business-type pop-up for existing businesses (js/core/business-setup.js). */
  function loadBusinessSetup(user) {
    try {
      if (document.body.dataset.page === 'onboarding') return; // the guide handles this itself
      if (!window.Permissions.can(user, 'settings.update') || user.role === 'ADMIN') return;
      const run = () => window.BusinessSetup && window.BusinessSetup.maybePromptExisting();
      if (window.BusinessSetup) { run(); return; }
      if (document.getElementById('business-setup-script')) return;
      const s = document.createElement('script');
      s.id = 'business-setup-script';
      s.src = 'js/core/business-setup.js';
      s.async = true;
      s.onload = run;
      s.onerror = () => console.warn('Business setup: js/core/business-setup.js could not be loaded');
      const t = document.createElement('script');
      t.src = 'js/core/business-types.js';
      t.async = false;
      t.onload = () => document.head.appendChild(s);
      t.onerror = () => console.warn('Business types: js/core/business-types.js could not be loaded');
      if (window.BusinessTypes) document.head.appendChild(s); else document.head.appendChild(t);
    } catch (err) { console.warn('Business setup: not loaded', err); }
  }

  /**
   * AppShell.mount({ title })
   * Renders the shell into #app-shell, gates nav items by permission, sets the
   * browser tab title ("<page> · Six Star Pos"), and returns the #page-content
   * element for the page script to render into.
   */
  /** Run non-urgent work after the page has drawn, so it never competes with the page's own data. */
  function whenIdle(fn, ms = 1200) {
    try { if (window.requestIdleCallback) { window.requestIdleCallback(fn, { timeout: ms }); return; } } catch { /* fall through */ }
    setTimeout(fn, 250);
  }

  /** Light placeholder shown the instant the shell appears; each page replaces it with its own content. */
  function shellSkeletonHtml() {
    return '<div class="shell-skel" aria-hidden="true"><div class="skeleton shell-skel-title"></div>'
      + '<div class="shell-skel-row"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>'
      + '<div class="skeleton shell-skel-block"></div><div class="skeleton shell-skel-block"></div></div>';
  }

  /** Tap/hover on a menu link starts loading that page early, so the page opens almost instantly. */
  function warmNavigation() {
    const done = new Set();
    const warm = (e) => {
      const a = e.target && e.target.closest && e.target.closest('.sidebar-link, .bottom-nav-item');
      if (!a) return;
      const href = a.getAttribute('href') || a.dataset.href;
      if (!href || href === '#' || done.has(href) || /^(https?:)?\/\//.test(href)) return;
      done.add(href);
      try { const l = document.createElement('link'); l.rel = 'prefetch'; l.href = href; l.as = 'document'; document.head.appendChild(l); } catch { /* ignore */ }
    };
    document.addEventListener('touchstart', warm, { passive: true });
    document.addEventListener('mouseover', warm, { passive: true });
  }

  function mount({ title = '' } = {}) {
    if (!requireAuthOrRedirect()) return null;

    const user = getUser();
    const activePage = document.body.dataset.page || '';
    const root = document.getElementById('app-shell');
    if (!root) {
      console.error('AppShell.mount: #app-shell element not found on this page');
      return null;
    }

    const docName = hwShell() ? hwBrandName() : APP_NAME;
    document.title = title ? `${title} · ${docName}` : docName;

    applyHxSkin();
    applyHwSkin();
    root.innerHTML = shellTemplate(user, title, activePage);
    bindShellEvents();
    hwCollapseInit();
    window.Permissions.applyPermissionGates(root, user);
    loadBusinessProfile();
    loadBranchSwitcher(); // async, fills in the dropdown once branches load - doesn't block the page. getActiveBranchId() itself does NOT depend on this.
    window.NotificationCenter?.mount(document.getElementById('notif-bell-wrap'), user);
    loadCountryFlag(user);
    const contentEl = document.getElementById('page-content');
    if (contentEl && !contentEl.firstElementChild) contentEl.innerHTML = shellSkeletonHtml();
    mountSetupReturnBar(contentEl);
    warmNavigation();
    installNavFeedback();
    installKpiFit();
    // Everything below is not needed to draw the page: it waits until the browser is idle.
    whenIdle(() => {
      loadTour();
      loadAnnouncements();
      loadBillingBanner();
      loadBusinessSetup(user);
      if (window.Permissions.can(user, 'sales.view')) {
        loadCashDrawer().then((drawer) => { if (drawer) mountDrawerChip(drawer); });
      }
    });
    return contentEl;
  }

  window.AppShell = {
    APP_NAME,
    mount,
    getUser,
    requireAuthOrRedirect,
    getActiveBranchId,
    getActiveBranchName,
    onBranchChange,
    onBranchesLoaded,
    whenCashDrawerReady,
    getBusinessProfile,
    hasFeature,
    isHospitality,
    whenProfileReady,
    refreshBusinessProfile,
    onProfileChange,
    setSetupProgress,
    runUrlAction,
  };
})(window);