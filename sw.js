/**
 * sw.js (merged: original service worker + pharmacy till files) - app shell cache for offline selling.
 * Same-origin: precached + network-first (3 s) with cache fallback. API calls are never touched.
 * Cross-origin: only well-known CDNs (icons/fonts/scanner lib), stale-while-revalidate.
 * Place in the SAME folder as dashboard.html (the site root). Bump VERSION on every deploy.
 */
const VERSION = 'v6.6.5-water-hold-sales';
/** What changed in this release. The page shows these lines in the update prompt and again once, after the update is applied.
 *  Edit this list togethser with VERSION on every deploy. */
const NOTES = [
  'Water: new Hold Sales tab (park, resume, delete) and offline sales now stay visible in Sales history with Pending / Synced labels',
  'Water offline: sales and bottling batches made without internet are labelled Offline, receipts are provisional, and a clear alert lists everything uploaded when the internet is back',
  'Water: Sales history has All / Online / Offline filters; receiving stock, material purchases and tank adjustments also work offline',
  'Water: set an offline PIN (6 to 8 digits) and unlock the plant floor with it when the internet is down',
  'Water: offline is detected instantly; receive, purify, bottle, sell and set prices keep working and upload later',
  'Water: the update window is smaller and scrolls on normal screens',
  'Six Star Water now works offline: sign in, receive water, purify, bottle and sell without internet; everything uploads when the internet is back',
  'Water: new Stock movements page (bottled products, raw materials and water in tanks, in and out with balances)',
  'Water: Reports now has an All sales tab with search, filters, totals and full sale details',
  'Water: archive bottle products you no longer sell (and restore them any time)',
  'Fixed: selling a carton no longer fails with "Payments must equal the sale total"',
  'The installed app now carries your shop name; older installs are asked to reinstall once',
  'Inventory and Products now work offline: view stock, receive and adjust stock, and it uploads when the internet returns',
  'Fixed: the app no longer wrongly says you are offline when your internet is working',
  'Much faster till: products appear the instant you search or scan, and completing a sale is quicker',
  'New Access control page: choose what each employee can do, set groups, and change a whole role at once',
  'Much faster: pages open instantly and stop re-downloading files on every tap',
  'Log out is now instant',
  'Phone app feel: install prompt, smooth taps, and expandable sale cards in Reports > All sales',
  'Pages and content now open much faster: menu pages load instantly from the saved copy',
  'Phone menu: Reports now sits between Products and Inventory; Employees removed from the bottom bar',
  'Phone top bar is cleaner: branch picker and offline set-up button removed',
  'Sales screen redesigned for phones: big cart, clean search list, one Hold button, quick Pay bar and bottom-sheet payment',
  'Add product window on the Sales screen: scan barcode or QR code with the camera, and copy the name into SKU in one tap',



 
];
const META_CACHE = 'kenya-pos-meta';
const CACHE = `kenya-pos-${VERSION}`;
const NETWORK_TIMEOUT_MS = 3000;
const OFFLINE_URL = 'offline.html';
const CDN_HOSTS = /^(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|(.+\.)?fontawesome\.com)$/;





// Missing files are skipped (all
// Settled), so listing a file that does not exist is harmless.
const PRECACHE = [
  'water/', 'water/index.html', 'water/manifest.webmanifest', 'water/css/wt-fix.css', 'water/css/wt-hub.css', 'water/css/wt-offline.css', 'water/css/wt-v2.css', 'water/css/wt.css', 'water/js/wt-app.js', 'water/js/wt-art.js', 'water/js/wt-extra.js', 'water/js/wt-fix.js', 'water/js/wt-hub.js', 'water/js/wt-icons.js', 'water/js/wt-more.js', 'water/js/wt-hold.js', 'water/js/wt-offline.js', 'water/js/wt-ops.js', 'water/js/wt-pages.js', 'water/js/wt-pwa.js', 'water/js/wt-reports.js', 'water/js/wt-sales.js', 'water/js/wt-v2.js', 'js/core/wt-offline-login.js', 'js/core/report-tools.js', 'js/core/receipt-view.js', 'js/core/charts.js', 'login.html',
  'js/pages/hx-settings.js', 'js/pages/wholesale-reports.js', 'js/core/welcome-splash.js', 'js/pages/hx-operations.js', 'js/pages/payables.js', 'js/pages/reports-allsales.js', 'js/pages/wholesale.js', 'js/pages/warehouses.js', 'js/pages/billing.js', 'js/pages/wholesale-sales.js', 'js/pages/crm-compat.js', 'js/pages/crm.js',
  'js/core/barcode-guard.js', 'js/core/unit-conversion-kit.js', 'js/pages/purchase-returns.js', 'js/pages/add-product-guard.js', 'js/pages/sales-stockfix.js', 'js/pages/inventory-offline.js',
  'css/mobile-app.css', 'js/core/mobile-tables.js',
  'hardware/', 'hardware/index.html', 'hardware/css/hw.css', 'hardware/css/hw-pro.css', 'hardware/css/hw-till.css', 'hardware/css/hw-offline.css', 'hardware/css/hw-reports.css', 'hardware/manifest.webmanifest',
  'hardware/js/hw-core.js', 'hardware/js/hw-icons.js', 'hardware/js/hw-fast.js', 'hardware/js/hw-sell.js', 'hardware/js/hw-ops.js', 'hardware/js/hw-back.js', 'hardware/js/hw-products.js', 'hardware/js/hw-dash.js', 'hardware/js/hw-pro.js', 'hardware/js/hw-sales.js', 'hardware/js/hw-reports.js', 'hardware/js/hw-till.js', 'hardware/js/hw-till-more.js', 'hardware/js/hw-pwa.js', 'hardware/js/hw-offline.js',
  'js/core/hx-skin-early.js',
  'js/core/hx-autoprint.js',
  'rider.html', 'track.html', 'hx-live.html', 'css/live.css', 'css/rider-login.css', 'js/core/live-kit.js', 'js/rider/rider-app.js', 'js/track/track-app.js', 'js/pages/hx-live.js', 'manifest-rider.json',
  'hx-cashier.html', 'css/hx-cashier.css', 'js/pages/hx-cashier.js', 'hx-floor.html', 'hx-kitchen.html', 'hx-bills.html', 'hx-reservations.html', 'hx-delivery.html', 'hx-storefront.html', 'js/pages/hx-storefront.js', 'hx-tv.html', 'tv.html', 'js/core/tv-player.js', 'js/pages/hx-tv.js', 'css/tv.css', 'js/core/tv-render.js', 'kiosk.html', 'css/kiosk.css', 'js/pages/kiosk.js', 'hx-selfservice.html', 'js/pages/hx-selfservice.js', 'store.html', 'css/store-auth.css', 'hx-menu.html', 'hx-stock.html', 'hx-guest.html', 'hx-staff.html', 'hx-desk.html', 'hx-rooms.html', 'hx-stays.html', 'hx-housekeeping.html', 'hx-reports.html', 'js/pages/hx-floor.js', 'js/pages/hx-kitchen.js', 'js/pages/hx-bills.js', 'js/pages/hx-reservations.js', 'js/pages/hx-delivery.js', 'js/pages/hx-menu.js', 'js/pages/hx-stock.js', 'js/pages/hx-guest.js', 'js/pages/hx-staff.js', 'js/pages/hx-desk.js', 'js/pages/hx-rooms.js', 'js/pages/hx-stays.js', 'js/pages/hx-housekeeping.js', 'js/pages/hx-reports.js', 'js/core/qr-encoder.js',
  'hx-dashboard.html', 'hx-manager.html', 'js/pages/hx-manager.js', 'hx-restaurant-settings.html', 'js/pages/hx-restaurant-settings.js', 'css/hx-restsettings.css', 'js/core/business-types.js', 'hx-setup.html', 'hx-settings.html', 'hx-operations.html', 'css/hospitality.css', 'css/hx-redesign.css', 'css/hx-pro.css', 'css/hx-fixes.css', 'css/hw-skin.css', 'js/core/hx-art.js', 'js/core/home-route.js', 'js/core/hx-kit.js', 'js/core/hx-history.js', 'js/core/hx-offline.js', 'js/core/hx-offline-tour.js', 'js/core/hx-pay.js', 'js/core/hx-order.js', 'js/core/hx-recipe.js', 'js/pages/hx-dashboard.js', 'js/pages/hx-setup.js', 
  'offline.html', 'shop.html', 'js/pages/shop.js', 'liquor.html', 'js/pages/liquor.js', 'js/core/liquor-till.js', 'css/liquor.css', 'js/core/liquor-product-form.js', 'onboarding.html', 'shelf-labels.html', 'batches.html', 'alerts.html', 'stocktakes.html', 'serials.html', 'warranty.html', 'repairs.html', 'vehicles.html', 'pharmacy.html', 'prescriptions.html', 'medicines.html', 'patients.html', 'pharmacy-compliance.html', 'pharmacy-settings.html', 'job-cards.html', 'manifest.webmanifest', 'index.html', 'login.html', 'forgot-password.html', 'reset-password.html', 'js/pages/forgot-password.js', 'js/pages/reset-password.js', 'register.html', 'dashboard.html', 'sales.html',
  'products.html', 'inventory.html', 'customers.html', 'branches.html', 'employees.html', 'access-control.html', 'css/access-control.css', 'js/pages/access-control.js', 'suppliers.html',
  'purchases.html', 'expenses.html', 'refunds.html', 'reports.html', 'audit-logs.html', 'settings.html',
  'cash-register.html', 'notifications.html', 'offline-review.html', 'billing.html', 'crm.html',

  'wholesale.html', 'wholesale-reports.html', 'wholesale-sales.html', 'warehouses.html', 'payables.html', 'css/wholesale.css', 'js/core/wholesale-kit.js', 'js/core/product-picker.js', 'js/pages/wholesale-dashboard.js', 'js/pages/wholesale-inventory.js', 'js/pages/wholesale-suppliers.js', 'js/pages/wholesale-report.js', 'js/core/invoice-view.js',
  'css/variables.css', 'css/base.css', 'css/components.css', 'css/layout.css', 'css/pos.css', 'css/pos-mobile.css', 'css/split-pay.css', 'css/reports.css',
  'css/tour.css', 'css/announcements.css', 'css/billing.css', 'css/crm.css',

  'js/core/shop-scope.js', 'js/core/config.js', 'js/core/icons.js', 'js/core/storage.js', 'js/core/api.js', 'js/core/fast-search.js', 'js/core/connectivity.js',
  'js/core/offline-db.js', 'js/core/offline-sync.js', 'js/core/offline-shifts.js', 'js/core/offline-auth.js',
  'js/core/offline-sale.js', 'js/core/wholesale.js', 'js/core/password-toggle.js', 'js/core/offline-ui.js', 'js/core/offline-settings.js',
  'js/core/permissions.js', 'js/core/ui.js', 'js/core/ui-polish.js', 'js/core/notification-types.js', 'js/core/notifications.js',
  'js/core/app-shell.js', 'js/core/pharmacy-kit.js', 'js/core/pharmacy-till.js', 'js/core/pharmacy-desk.js', 'js/core/pharmacy-product-form.js', 'js/core/batch-till.js', 'css/pharmacy.css', 'js/pages/pharmacy.js', 'js/pages/medicines.js', 'js/pages/patients.js', 'js/pages/prescriptions.js', 'js/pages/pharmacy-compliance.js', 'js/pages/pharmacy-settings.js', 'js/core/business-types.js', 'js/core/business-setup.js', 'js/core/barcode.js', 'js/core/barcode-labels.js', 'css/barcode-labels.css', 'css/onboarding.css', 'css/shelf-labels.css', 'js/pages/onboarding.js', 'js/pages/shelf-labels.js', 'js/core/module-kit.js', 'js/core/job-workflow.js', 'js/pages/batches.js', 'js/pages/alerts.js', 'js/pages/stocktakes.js', 'js/pages/serials.js', 'js/pages/warranty.js', 'js/pages/repairs.js', 'js/pages/vehicles.js', 'js/pages/job-cards.js', 'js/core/sidebar-rail.js', 'js/core/charts.js', 'js/core/report-tools.js', 'js/core/product-picker.js',
  'js/core/customer-picker.js', 'js/core/receipt-view.js', 'js/core/barcode-scanner.js', 'js/core/cash-count.js',
  'js/core/cash-drawer.js', 'js/core/tour.js', 'js/core/announcements.js', 'js/core/billing-banner.js', 'js/core/premium.js', 'js/core/pwa.js', 'js/core/i18n.js', 'js/core/i18n-sw.js', 'js/core/country-flag.js', 'css/country-flag.css',

  'js/pages/dashboard.js', 'js/pages/login.js', 'js/pages/register.js', 'js/pages/sales.js', 'js/pages/sales-mobile.js', 'js/pages/sales-addproduct.js', 'js/pages/products.js', 'js/core/wholesale-product-form.js', 'js/core/product-import.js',
  'js/pages/inventory.js', 'js/pages/customers.js', 'js/pages/branches.js', 'js/pages/employees.js', 'js/pages/suppliers.js',
  'js/pages/purchases.js', 'js/pages/expenses.js', 'js/pages/refunds.js', 'js/pages/reports.js', 'js/pages/audit-logs.js',
  'js/pages/settings.js', 'js/pages/cash-register.js', 'js/pages/notifications.js', 'js/pages/offline-review.js',

  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
];

/** Send a message to every open page (also pages this worker does not control yet). */
async function tell(msg) {
  try { (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).forEach((c) => c.postMessage(msg)); } catch (e) { /* ignore */ }
}
const versionOf = (key) => key.replace(/^kenya-pos-/, '');
const scopeUrl = (path) => new URL(path, self.registration.scope).toString();

async function cleanResponse(res) {
  if (!res.redirected) return res;
  const body = await res.blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/** Re-check a saved file with the network at most once every few minutes (a new release re-saves everything anyway). Before, EVERY tap re-downloaded ~45 files and slowed the page's own data. */
const lastRefresh = new Map();
const REFRESH_EVERY_MS = 5 * 60 * 1000;
function shouldRefresh(url) {
  const k = url.split('?')[0];
  const t = lastRefresh.get(k) || 0;
  if (Date.now() - t < REFRESH_EVERY_MS) return false;
  lastRefresh.set(k, Date.now());
  return true;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function matchCached(cache, request) {
  const opts = { ignoreSearch: true };
  let hit = await cache.match(request, opts);
  if (hit) return hit;
  const url = new URL(request.url);
  const alts = [];
  if (url.pathname.endsWith('/')) alts.push(`${url.pathname}index.html`);
  else if (url.pathname.endsWith('.html')) alts.push(url.pathname.slice(0, -5));
  else if (!/\.[a-z0-9]+$/i.test(url.pathname)) alts.push(`${url.pathname}.html`);
  for (const p of alts) {
    hit = await cache.match(new URL(p, url.origin).toString(), opts);
    if (hit) return hit;
  }
  return null;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const total = PRECACHE.length; let done = 0;
    await Promise.allSettled(PRECACHE.map(async (path) => {
      try {
        const res = await fetch(new Request(scopeUrl(path), { cache: 'reload' }));
        if (res && res.ok) await cache.put(scopeUrl(path), await cleanResponse(res));
      } finally { done += 1; if (done % 8 === 0 || done === total) tell({ type: 'SW_PROGRESS', version: VERSION, done, total }); }
    }));
    tell({ type: 'SW_READY', version: VERSION, notes: NOTES });
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // Remember which version this one replaced, so the page can say "updated from X to Y".
    const old = keys.filter((k) => k.startsWith('kenya-pos-') && k !== CACHE && k !== META_CACHE).map(versionOf);
    let previous = old.sort().pop() || '';
    try {
      const meta = await caches.open(META_CACHE);
      if (previous) await meta.put('previous', new Response(previous)); else { const m = await meta.match('previous'); previous = m ? await m.text() : ''; }
      await meta.put('current', new Response(VERSION));
    } catch (e) { /* ignore */ }
    await Promise.all(keys.filter((k) => k.startsWith('kenya-pos-') && k !== CACHE && k !== META_CACHE).map((k) => caches.delete(k)));
    if (self.registration.navigationPreload) { try { await self.registration.navigationPreload.disable(); } catch (e) { /* ignore */ } }
    await self.clients.claim();
    tell({ type: 'SW_ACTIVATED', version: VERSION, previous, notes: NOTES });
  })());
});

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') self.skipWaiting();
  if (type === 'GET_VERSION' && event.ports && event.ports[0]) {
    caches.open(CACHE).then((c) => c.keys()).then((k) => k.length, () => 0).then((cached) => event.ports[0].postMessage({ version: VERSION, notes: NOTES, cached, total: PRECACHE.length }));
  }
});

async function shopManifest(rawName, rawShop) {
  const name = String(rawName).replace(/[\u0000-\u001f<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const base = new URL('manifest.webmanifest', self.registration.scope).href;
  let text = null;
  try { const r = await fetch(base, { cache: 'no-cache' }); if (r && r.ok) text = await r.text(); } catch (e) { /* offline */ }
  if (!text) { const hit = await (await caches.open(CACHE)).match(base, { ignoreSearch: true }); if (hit) text = await hit.text(); }
  if (!text) return new Response('{}', { status: 503, headers: { 'Content-Type': 'application/manifest+json' } });
  const m = JSON.parse(text);
  const shop = String(rawShop || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  if (shop) { // one installed app per shop: own app id, opens straight into that shop's scope
    m.id = 'shop-' + shop;
    m.start_url = 'dashboard.html?source=pwa&shop=' + shop;
    (m.shortcuts || []).forEach((sc) => { if (sc.url) sc.url += (sc.url.includes('?') ? '&' : '?') + 'shop=' + shop; });
  }
  if (name) { m.name = name; m.short_name = name.length > 14 ? name.slice(0, 14).trim() : name; }
  return new Response(JSON.stringify(m), { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-store' } });
}

async function networkFirst(event, isNavigation, shell) {
  const request = event.request;
  const cache = await caches.open(CACHE);
  const networkPromise = fetch(request).then((res) => {
    if (res && res.ok && res.type === 'basic') {
      cleanResponse(res.clone()).then((clean) => cache.put(request, clean)).catch(() => {});
    }
    return res;
  });
  event.waitUntil(networkPromise.catch(() => {}));
  try {
    return await withTimeout(networkPromise, NETWORK_TIMEOUT_MS);
  } catch (err) {
    const cached = await matchCached(cache, request);
    if (cached) return cached;
    if (err && err.message === 'timeout') { try { return await networkPromise; } catch (e) { /* fall through */ } }
    if (isNavigation && shell) { const s = await cache.match(scopeUrl(shell)); if (s) return s; }
    if (isNavigation) { const offline = await cache.match(scopeUrl(OFFLINE_URL)); if (offline) return offline; }
    return new Response('Offline', { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/plain' } });
  }
}

async function cacheFirst(event) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(event.request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const res = await fetch(event.request);
    if (res && res.ok && res.type === 'basic') cache.put(event.request, res.clone()).catch(() => {});
    return res;
  } catch (e) { return new Response('', { status: 504, statusText: 'Offline' }); }
}

/** Own pages, scripts and styles: open the saved copy INSTANTLY, refresh it quietly for the next visit. First visit / not saved yet: network. */
async function fastLocal(event, isNavigation, shell) {
  const request = event.request;
  const cache = await caches.open(CACHE);
  const cached = await matchCached(cache, request);
  if (!cached) return networkFirst(event, isNavigation, shell);
  if (!shouldRefresh(request.url)) return cached;
  const refresh = fetch(request).then((res) => {
    if (res && res.ok && res.type === 'basic') { cleanResponse(res.clone()).then((clean) => cache.put(request, clean)).catch(() => {}); }
    return res;
  });
  event.waitUntil(refresh.catch(() => {}));
  return cached;
}

/** CDN files: serve the saved copy at once, refresh it in the background (opaque responses are fine to store). */
async function staleWhileRevalidate(event) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(event.request);
  if (cached && !shouldRefresh(event.request.url)) return cached;
  const refresh = fetch(event.request).then((res) => {
    if (res && (res.ok || res.type === 'opaque')) cache.put(event.request, res.clone()).catch(() => {});
    return res;
  });
  event.waitUntil(refresh.catch(() => {}));
  if (cached) return cached;
  try { return await refresh; } catch (e) { return new Response('', { status: 504, statusText: 'Offline' }); }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    if (CDN_HOSTS.test(url.hostname)) { event.respondWith(staleWhileRevalidate(event)); return; }
    // Live TV pictures (logo, dishes, slides): the TV page stores them in 'tv-media-v1'; serve them from there when the network is gone.
    if (req.destination === 'image') { event.respondWith((async () => { try { return await fetch(req); } catch (e) { const hit = await (await caches.open('tv-media-v1')).match(req.url); return hit || new Response('', { status: 504, statusText: 'Offline' }); } })()); return; }
    return; // the backend API is never cached
  }
  if (url.pathname.startsWith('/api/')) return;
  // Storefront links (/s/TOKEN, /q/b_TOKEN): network first, fall back to the cached store page so the installed app never shows "page not found"
  const SHELL = url.pathname.startsWith('/rider/') ? 'rider.html' : url.pathname.startsWith('/kiosk/') ? 'kiosk.html' : (url.pathname.startsWith('/s/') || /^\/q\/b_/.test(url.pathname)) ? 'store.html' : '';
  if (req.mode === 'navigate' && SHELL) {
    event.respondWith((async () => {
      try { const res = await fetch(req); if (res && res.ok) return res; throw new Error('bad'); }
      catch (e) { const cache = await caches.open(CACHE); const hit = await cache.match(scopeUrl(SHELL)); return hit || (await cache.match(scopeUrl(OFFLINE_URL))) || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } }); }
    })());
    return;
  }
  if (url.pathname.startsWith('/s/') || url.pathname === '/s' || url.pathname.startsWith('/q/') || url.pathname === '/q' || url.pathname === '/q.html') return; // guest QR menu: always straight from the network
  // PWA name: manifest.webmanifest?n=<shop name> is the same manifest under the SHOP's name (so the installed app is "Alvin Supermarket", not "Six Star POS")
  if (url.pathname.endsWith('/manifest.webmanifest') && (url.searchParams.get('n') || url.searchParams.get('s'))) { event.respondWith(shopManifest(url.searchParams.get('n') || '', url.searchParams.get('s') || '')); return; }
  if (url.pathname.endsWith('/sw.js')) return;

  if (req.mode === 'navigate') { event.respondWith(fastLocal(event, true, url.pathname.startsWith('/hardware') ? 'hardware/index.html' : url.pathname.startsWith('/water') ? 'water/index.html' : '')); return; }
  if (/\.(?:png|jpg|jpeg|gif|webp|svg|ico|woff2?|ttf)$/i.test(url.pathname)) { event.respondWith(cacheFirst(event)); return; }
  event.respondWith(fastLocal(event, false));
});

// ---- Web Push: "Your rider is 100 m away" (customer) and "New delivery" (rider). Needs VAPID keys on the server.
self.addEventListener('push', (event) => {
  let d = {}; try { d = event.data ? event.data.json() : {}; } catch (e) { d = { title: 'Six Star POS', body: event.data ? event.data.text() : '' }; }
  const title = d.title || 'Six Star POS';
  event.waitUntil(self.registration.showNotification(title, { body: d.body || d.message || '', icon: '/icons/icon-192.png', badge: '/icons/favicon-32.png', tag: d.tag || 'delivery', renotify: true, vibrate: [160, 80, 160], data: { url: d.url || d.link || '/' } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close(); const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (c.url.includes('/rider.html') || c.url.includes('/track.html')) { try { await c.focus(); return; } catch (e) { /* open new */ } } }
    return clients.openWindow(url);
  })());
});