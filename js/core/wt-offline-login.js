/**
 * wt-offline-login.js - Six Star Water: sign in WITHOUT internet.
 *  After a normal online password sign-in of a WATER account, a salted PBKDF2 check of the password is kept on this device (never the password, never tokens).
 *  With no internet the login page shows "Sign in offline" (same email / phone + password). The right password opens the water workspace
 *  with an OFFLINE session (no tokens). Work is saved on the device and uploads after the next ONLINE sign-in. 5 wrong tries lock it for 2 minutes.
 */
(function (window) {
  'use strict';
  const KEY = 'wt.offcred.v1', te = new TextEncoder(), ITER = 150000;
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } };
  const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v.slice(0, 8))); } catch (e) { /* blocked */ } };
  const b64 = (u) => btoa(String.fromCharCode.apply(null, new Uint8Array(u))), unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const norm = (s) => String(s || '').trim().toLowerCase();
  const idOf = (u) => String((u && (u._id || u.id)) || '');
  async function derive(pw, salt, it) { const k = await crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveBits']); return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(salt), iterations: it, hash: 'SHA-256' }, k, 256)); }

  let pending = null; // identifier + password typed on the login form (kept in memory only until the sign-in succeeds)
  document.addEventListener('submit', (e) => { const f = e.target; if (f && f.id === 'password-login-form') pending = { id: norm(f.elements.identifier && f.elements.identifier.value), pw: f.elements.password ? f.elements.password.value : '' }; }, true);

  /** login.js calls this after a successful sign-in, with the page it is about to open */
  async function remember(data, page) {
    try {
      if (!pending || !pending.pw || !window.crypto || !crypto.subtle || !data || !data.user || String(page || '').indexOf('water/') < 0) return;
      const uid = idOf(data.user), salt = b64(crypto.getRandomValues(new Uint8Array(16))), hash = await derive(pending.pw, salt, ITER);
      const rest = read().filter((r) => r.uid !== uid);
      rest.unshift({ uid, id: pending.id, salt, it: ITER, hash, user: data.user, branchId: String((data.user.branchIds || [])[0] || data.user.branchId || ''), tries: 0, lockUntil: 0 });
      write(rest); pending = null;
    } catch (e) { /* never block a sign-in */ }
  }
  const canOffline = () => read().length > 0;
  const isRemembered = (user) => read().some((r) => r.uid === idOf(user));
  /** from the water Offline centre (online): confirm the password with the server, then keep the salted check on this device */
  async function enable(identifier, password) {
    const { data } = await window.Api.post('/auth/login', { identifier: String(identifier).trim(), password });
    pending = { id: norm(identifier), pw: password }; await remember(data, 'water/index.html'); return isRemembered(data.user);
  }
  async function signIn(identifier, password) {
    const all = read(), rec = all.find((r) => r.id === norm(identifier) || norm(r.user && r.user.email) === norm(identifier) || norm(r.user && r.user.phone) === norm(identifier));
    if (!rec) throw new Error('This account was not signed in on this device while online. Connect once and sign in.');
    if (rec.lockUntil > Date.now()) throw new Error('Too many wrong passwords. Try again in ' + Math.ceil((rec.lockUntil - Date.now()) / 60000) + ' min.');
    if ((await derive(password, rec.salt, rec.it)) !== rec.hash) { rec.tries = (rec.tries || 0) + 1; if (rec.tries >= 5) { rec.tries = 0; rec.lockUntil = Date.now() + 120000; } write(all); throw new Error('Wrong password.'); }
    rec.tries = 0; write(all);
    window.Storage.setOfflineSession({ userId: rec.uid, at: Date.now(), water: true }); window.Storage.setUser(rec.user);
    if (rec.branchId) window.Storage.setActiveBranchId(rec.branchId);
    return rec.user;
  }
  /** shows the offline sign-in box on login.html while there is no internet */
  function mount() {
    const slot = document.getElementById('form-alert-slot'); if (!slot || !window.Connectivity) return;
    const show = () => {
      const old = document.getElementById('wt-offline-login'); if (old) old.remove();
      if (window.Connectivity.isOnline() || !canOffline() || (window.Offline && window.Offline.auth && window.Offline.auth.canOfflineLogin && window.Offline.auth.canOfflineLogin())) return;
      const f = document.createElement('form'); f.id = 'wt-offline-login'; f.style.cssText = 'display:grid;gap:10px;margin-bottom:16px;padding:14px;border:2px solid #1570ef;border-radius:12px';
      f.innerHTML = '<strong>You are offline</strong><span class="text-sm">Sign in to Six Star Water on this device. Your work is saved here and uploads when the internet is back.</span><input class="input" name="i" placeholder="Email or phone" autocomplete="username"><input class="input" name="p" type="password" placeholder="Password" autocomplete="current-password"><button class="btn btn-primary" type="submit">Sign in offline</button><span class="text-sm" id="wt-off-err" style="color:#b42318"></span>';
      slot.parentNode.insertBefore(f, slot);
      f.onsubmit = async (e) => { e.preventDefault(); try { await signIn(f.i.value, f.p.value); window.location.replace('water/index.html'); } catch (err) { document.getElementById('wt-off-err').textContent = err.message; f.p.value = ''; } };
    };
    show(); window.Connectivity.onChange(show);
  }

  /* ---------------- OFFLINE PIN (shared core: js/core/offline-auth.js) ----------------
   * Water tills do not use device grants, so the PIN works without "enrolling" the till: setting a PIN is enough. */
  const PIN_USERS = 'wt.pinUsers';
  const pinUsers = () => { try { return JSON.parse(localStorage.getItem(PIN_USERS) || '[]'); } catch (e) { return []; } };
  const markWater = (uid) => { try { const a = pinUsers().filter((x) => x !== uid); a.unshift(uid); localStorage.setItem(PIN_USERS, JSON.stringify(a.slice(0, 20))); localStorage.setItem('wt.isWater', '1'); } catch (e) { /* ignore */ } };
  if (window.Offline && window.Offline.auth) { window.Offline.auth.canOfflineLogin = () => window.Offline.auth.listLoginUsers().length > 0; }

  /** Page to open after an offline PIN unlock: water accounts open the plant floor. */
  function landingFor(userId) {
    try {
      if (pinUsers().indexOf(String(userId)) >= 0) return 'water/index.html';
      const p = JSON.parse(localStorage.getItem('pos.businessProfile') || 'null');
      if (p && (p.businessType === 'water_bottling' || (p.featureSettings || {}).waterManagement === true)) return 'water/index.html';
    } catch (e) { /* ignore */ }
    return null;
  }

  /** Same "Set my offline PIN" window as every other business (core offline-ui). Resolves true when saved. */
  function pinSheet() {
    return new Promise((resolve) => {
      const O = window.Offline, U = window.UI; if (!O || !O.auth || !U) { return resolve(false); }
      let saved = false;
      const m = U.openModal({
        title: 'Set my offline PIN',
        bodyHtml: `<form id="p-f" autocomplete="off"><p class="text-sm text-secondary">The offline PIN is 6 to 8 digits. It unlocks this till when there is no internet. It is separate from your normal login PIN.</p>
          <div class="field"><label>Your current login PIN or account password</label><input class="input" name="password" type="password" autocomplete="current-password" required />
            <small class="text-sm text-secondary">Cashiers: type the PIN you use to sign in. Managers/owners: your account password.</small></div>
          <div class="field"><label>New PIN</label><input class="input" name="pin" type="password" inputmode="numeric" pattern="\\d{6,8}" maxlength="8" required /></div>
          <div class="field"><label>Repeat PIN</label><input class="input" name="pin2" type="password" inputmode="numeric" maxlength="8" required /></div></form>`,
        footerHtml: '<button class="btn btn-secondary" data-c>Cancel</button><button class="btn btn-primary" data-s>Save PIN</button>',
      });
      if (window.PasswordToggle) window.PasswordToggle.enhance(m);
      const done = () => { U.closeModal(); resolve(saved); };
      m.querySelector('[data-c]').addEventListener('click', done);
      m.querySelector('[data-s]').addEventListener('click', async (e) => {
        const f = m.querySelector('#p-f'); if (!f.reportValidity()) return;
        if (f.pin.value !== f.pin2.value) return U.toast.error('The two PINs do not match');
        U.setButtonLoading(e.currentTarget, true, 'Saving…');
        try { await O.init(); await O.auth.setPin({ password: f.password.value, pin: f.pin.value }); saved = true; U.toast.success('Offline PIN saved'); done(); }
        catch (err) { U.toast.error(err.message); U.setButtonLoading(e.currentTarget, false); }
      });
    });
  }
  // the centre's own "Set my offline PIN" button also counts: remember this account is a water account
  if (window.Offline && window.Offline.auth && !window.Offline.auth._wtWrapped) {
    const sp = window.Offline.auth.setPin; window.Offline.auth._wtWrapped = true;
    window.Offline.auth.setPin = async (o) => { const r = await sp.call(window.Offline.auth, o); if (/\/water\//.test(location.pathname)) markWater(idOf(window.Storage.getUser())); return r; };
  }
  // start the shared offline core on the water pages (login.html starts it through offline-ui.js)
  if (window.Offline && window.Offline.init && /\/water\//.test(location.pathname)) { try { localStorage.setItem('wt.isWater', '1'); } catch (e) { /* ignore */ } window.Offline.init(); }
  window.WTOfflineLogin = { pinSheet, landingFor, remember, signIn, canOffline, isRemembered, enable, mount };
  document.addEventListener('DOMContentLoaded', () => setTimeout(mount, 400));
})(window);