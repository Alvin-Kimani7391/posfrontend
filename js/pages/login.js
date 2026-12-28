/**
 * login.js
 * Handles both login modes on login.html: email/phone+password (owner,
 * admin, manager, accountant, or any role really) and employee PIN login
 * (cashiers on a shared till). Talks to the backend only through window.Api.
 *
 * Deep link support (used by the "Copy login link" / WhatsApp message the
 * owner sends to staff):
 *   login.html?tab=pin&businessId=<24-char id>
 * opens the Employee PIN tab with the Business ID already filled in.
 */
(function () {
  const BUSINESS_ID_RE = /^[a-f0-9]{24}$/i; // Mongo ObjectId
  const REMEMBERED_KEY = 'pos.lastBusinessId';

  let showOfflineBox = null;
  document.addEventListener('DOMContentLoaded', init);
  // Back button can restore this page from memory: clear the welcome screen and, if already signed in, go on to the app.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    if (window.WelcomeSplash) window.WelcomeSplash.dismiss();
    if (window.Storage && window.Storage.isAuthenticated()) window.HomeRoute.resolve().then((page) => window.location.replace(page));
  });

  function init() {
    if (new URLSearchParams(window.location.search).get('online')) { try { localStorage.removeItem('pos.offlineSession'); } catch { /* ignore */ } }
    // If already logged in, skip straight to the dashboard.
    if (window.Storage.isAuthenticated()) {
      window.HomeRoute.resolve().then((page) => window.location.replace(page));
      return;
    }

    loadPasswordToggle();
    document.getElementById('logo-mark').innerHTML = window.Icons.get('store');
    document.getElementById('app-name').textContent = window.APP_CONFIG.APP_NAME;

    setupTabs();
    setupPasswordForm();
    setupPinForm();
    applyDeepLink();
    showSessionExpiredNoticeIfAny();
    setupOfflineLogin();
  }


  /** Show/hide eye button on every password / PIN field (file loads itself once, then watches for fields added later). */
  function loadPasswordToggle() {
    if (window.PasswordToggle) { window.PasswordToggle.init(); return; }
    if (document.getElementById('pw-toggle-script')) return;
    const s = document.createElement('script');
    s.id = 'pw-toggle-script';
    s.src = 'js/core/password-toggle.js';
    s.async = true;
    s.onerror = () => console.warn('Password toggle: js/core/password-toggle.js could not be loaded');
    document.head.appendChild(s);
  }

  /** No internet: unlock the till with the offline PIN (no tokens; sales are saved and sync after an online sign-in). */
  async function setupOfflineLogin() {
    if (!window.Offline) return;
    await window.Offline.init();
    let serverUnreachable = false;
    const show = () => {
      const old = document.getElementById('offline-login'); if (old) old.remove();
      if (window.Connectivity.isOnline() && !serverUnreachable) return;
      if (!window.Offline.auth.canOfflineLogin()) {
        // Nobody can unlock offline on this till: say why instead of showing nothing.
        const note = document.createElement('div');
        note.id = 'offline-login';
        note.style.cssText = 'margin-bottom:16px;padding:14px;border:2px solid #b45309;border-radius:12px';
        note.innerHTML = '<strong>You are offline</strong><span class="text-sm" style="display:block;margin-top:4px">Nobody can unlock this till offline yet. Connect to the internet, sign in, tap <b>Offline</b> and set your offline PIN. A manager must also set up this till and issue the cashier roster.</span>';
        const s = document.getElementById('form-alert-slot');
        s.parentNode.insertBefore(note, s);
        return;
      }
      const users = window.Offline.auth.listLoginUsers();
      const box = document.createElement('form');
      box.id = 'offline-login'; box.autocomplete = 'off';
      box.style.cssText = 'display:grid;gap:10px;margin-bottom:16px;padding:14px;border:2px solid #b45309;border-radius:12px';
      box.innerHTML = `<strong>You are offline</strong><span class="text-sm">Unlock this till with your offline PIN. Sales are saved on the till and sent when you sign in online.</span>
        <select class="select" name="u">${users.map((u) => `<option value="${window.UI.escapeHtml(u.userId)}">${window.UI.escapeHtml(u.name)} (${window.UI.escapeHtml(u.role)})</option>`).join('')}</select>
        <input class="input" name="pin" type="password" inputmode="numeric" maxlength="8" placeholder="Offline PIN" />
        <button class="btn btn-primary" type="submit">Unlock till</button>`;
      const slot = document.getElementById('form-alert-slot');
      slot.parentNode.insertBefore(box, slot);
      box.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await window.Offline.auth.offlineLogin(box.u.value, box.pin.value);
          const who = users.find((u) => String(u.userId) === String(box.u.value));
          const target = (window.WTOfflineLogin && window.WTOfflineLogin.landingFor && window.WTOfflineLogin.landingFor(box.u.value)) || 'sales.html'; // water accounts open the plant floor
          const page = window.WelcomeSplash ? await window.WelcomeSplash.play(who, target) : target;
          window.location.replace(page);
        }
        catch (err) { showAlert(err.message); box.pin.value = ''; }
      });
    };
    show();
    window.Connectivity.onChange((on) => { if (on) serverUnreachable = false; show(); });
    // a sign-in that could not reach the server shows the offline PIN box straight away
    showOfflineBox = () => { serverUnreachable = true; show(); };
  }

  /* ---- Tabs: password vs PIN login ---- */
  function activateTab(name) {
    const tabs = document.querySelectorAll('.tab-btn');
    const passwordForm = document.getElementById('password-login-form');
    const pinForm = document.getElementById('pin-login-form');

    tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    clearAlert();

    if (name === 'pin') {
      pinForm.classList.remove('hidden');
      passwordForm.classList.add('hidden');
    } else {
      passwordForm.classList.remove('hidden');
      pinForm.classList.add('hidden');
    }
  }

  function setupTabs() {
    document.querySelectorAll('.tab-btn').forEach((tab) => {
      tab.addEventListener('click', () => activateTab(tab.dataset.tab));
    });
  }

  /* ---- Deep link + remembered business id ---- */
  function readRemembered() {
    try { return localStorage.getItem(REMEMBERED_KEY) || ''; } catch { return ''; }
  }

  function remember(businessId) {
    try { localStorage.setItem(REMEMBERED_KEY, businessId); } catch { /* private mode etc. */ }
  }

  function applyDeepLink() {
    const params = new URLSearchParams(window.location.search);
    const linkedBusinessId = (params.get('businessId') || '').trim();
    const input = document.getElementById('pin-business-id');

    // Link value wins over the value remembered on this device.
    const prefill = linkedBusinessId || readRemembered();
    if (input && prefill) input.value = prefill;

    if (params.get('tab') === 'pin' || linkedBusinessId) {
      activateTab('pin');
      // Business ID is done - put the cursor where the employee has to type.
      const codeInput = document.getElementById('employee-code');
      if (codeInput && input && input.value) codeInput.focus();
    }
  }

  function trimValues(obj) {
    const out = {};
    Object.keys(obj).forEach((k) => {
      out[k] = typeof obj[k] === 'string' ? obj[k].trim() : obj[k];
    });
    return out;
  }

  /* ---- Password login ---- */
  function setupPasswordForm() {
    const form = document.getElementById('password-login-form');
    const btn = document.getElementById('password-login-btn');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearAlert();
      window.UI.applyFormErrors(form, []);

      const payload = window.UI.serializeForm(form);
      // Only trim the identifier - passwords may legitimately contain spaces.
      if (typeof payload.identifier === 'string') payload.identifier = payload.identifier.trim();
      window.UI.setButtonLoading(btn, true, 'Signing in…');

      try {
        const { data } = await window.Api.post('/auth/login', payload);
        onLoginSuccess(data);
      } catch (err) {
        handleLoginError(err, form);
      } finally {
        window.UI.setButtonLoading(btn, false);
      }
    });
  }

  /* ---- Employee PIN login ---- */
  function setupPinForm() {
    const form = document.getElementById('pin-login-form');
    const btn = document.getElementById('pin-login-btn');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearAlert();
      window.UI.applyFormErrors(form, []);

      const payload = trimValues(window.UI.serializeForm(form));

      // Catch typos / partial pastes before hitting the server.
      if (!BUSINESS_ID_RE.test(payload.businessId || '')) {
        showAlert('That Business ID doesn\u2019t look right. It is 24 letters/numbers - ask your manager to copy it from the Employees page.');
        document.getElementById('pin-business-id').focus();
        return;
      }

      window.UI.setButtonLoading(btn, true, 'Signing in…');

      try {
        const { data } = await window.Api.post('/auth/pin-login', payload);
        // Remember the business ID on this device so cashiers don't have to
        // re-type it every shift (it's not a secret - just a lookup key).
        remember(payload.businessId);
        onLoginSuccess(data);
      } catch (err) {
        handleLoginError(err, form);
      } finally {
        window.UI.setButtonLoading(btn, false);
      }
    });
  }

  async function onLoginSuccess(data) {
    window.Storage.setTokens({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    window.Storage.setUser(data.user);
    // whoever signed in online is now the seller (not the last person who unlocked with a PIN)
    try { sessionStorage.removeItem('pos.offline.active'); sessionStorage.removeItem('pos.offline.unlockedAt'); } catch { /* ignore */ }
    if (window.I18n && data.user) window.I18n.adopt(data.user.language, data.country && data.country.language, data.user._id || data.user.id);
    // The login response has no business info, so ask for the business profile (type + switched-on modules)
    // and open the right home: restaurant / accommodation businesses go to their own dashboard.
    // The welcome screen plays WHILE this lookup runs, so it adds almost no extra waiting.
    const lookup = () => window.HomeRoute.resolve().catch(() => 'dashboard.html');
    let page = 'dashboard.html';
    try {
      page = window.WelcomeSplash ? await window.WelcomeSplash.play(data.user, lookup) : await lookup();
    } catch { /* keep the retail dashboard */ }
    if (window.WTOfflineLogin) { try { await window.WTOfflineLogin.remember(data, page); } catch { /* ignore */ } } // water accounts can sign in offline later
    window.location.replace(page); // replace, so Back never returns to the login / welcome screen
  }

  function handleLoginError(err, form) {
    if (err.code === 'NETWORK_ERROR' && showOfflineBox) showOfflineBox();
    if (err.code === 'VALIDATION_ERROR' && err.errors?.length) {
      window.UI.applyFormErrors(form, err.errors);
    }
    showAlert(err.message || 'Something went wrong. Please try again.');
  }

  function showSessionExpiredNoticeIfAny() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('sessionExpired')) {
      showAlert('Your session expired. Please log in again.');
    }
  }

  function showAlert(message) {
    const slot = document.getElementById('form-alert-slot');
    slot.innerHTML = `
      <div class="form-alert form-alert-error">
        ${window.Icons.get('alert')}
        <span>${window.UI.escapeHtml(message)}</span>
      </div>
    `;
  }

  function clearAlert() {
    document.getElementById('form-alert-slot').innerHTML = '';
  }
})();