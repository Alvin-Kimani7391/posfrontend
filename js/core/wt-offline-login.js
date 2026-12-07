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

  /** Themed "Set my offline PIN" sheet (water colours). Resolves true when saved. */
  function pinSheet() {
    return new Promise((resolve) => {
      const O = window.Offline; const toast = (m, t) => { try { window.UI.toast[t || 'success'](m); } catch (e) { /* ignore */ } };
      if (!O || !O.auth) { toast('Reload the page and try again.', 'error'); return resolve(false); }
      const ov = document.createElement('div'); ov.className = 'hwp-ov';
      ov.innerHTML = '<form class="hwp-card" autocomplete="off"><div class="hwp-head"><div class="hwp-ico">&#128274;</div><div style="flex:1;min-width:0"><h3>Set my offline PIN</h3><p>Unlocks Six Star Water when there is no internet.</p></div><button type="button" class="hwp-x" data-x aria-label="Close">&times;</button></div>'
        + '<div class="hwp-body"><div class="hwp-fld"><label>Your account password (or login PIN)</label><input name="password" type="password" autocomplete="current-password" required></div>'
        + '<div class="hwp-fld"><label>New offline PIN (6 to 8 digits)</label><input name="pin" type="password" inputmode="numeric" pattern="\\d{6,8}" maxlength="8" required></div>'
        + '<div class="hwp-fld"><label>Repeat PIN</label><input name="pin2" type="password" inputmode="numeric" maxlength="8" required></div><div class="hwp-err" id="wpn-e"></div></div>'
        + '<div class="hwp-foot"><button type="button" class="hwp-btn" data-x>Cancel</button><button type="submit" class="hwp-btn p">Save PIN</button></div></form>';
      document.body.appendChild(ov);
      const f = ov.querySelector('form'); const close = (v) => { ov.remove(); resolve(v); };
      ov.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => close(false); });
      f.password.focus();
      f.onsubmit = async (e) => {
        e.preventDefault(); const err = ov.querySelector('#wpn-e'); err.textContent = '';
        if (!/^\d{6,8}$/.test(f.pin.value)) { err.textContent = 'The PIN must be 6 to 8 digits.'; return; }
        if (f.pin.value !== f.pin2.value) { err.textContent = 'The two PINs do not match.'; return; }
        if (!window.Connectivity.isOnline() || !window.Storage.getAccessToken()) { err.textContent = 'Connect to the internet and sign in to set your PIN.'; return; }
        const btn = f.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
        try {
          await O.init();
          await O.auth.setPin({ password: f.password.value, pin: f.pin.value });
          markWater(idOf(window.Storage.getUser()));
          toast('Offline PIN saved. You can now sign in without internet.'); close(true);
        } catch (ex) { err.textContent = ex.message || 'Could not save the PIN.'; btn.disabled = false; btn.textContent = 'Save PIN'; }
      };
    });
  }
  // start the shared offline core on the water pages (login.html starts it through offline-ui.js)
  if (window.Offline && window.Offline.init && /\/water\//.test(location.pathname)) { try { localStorage.setItem('wt.isWater', '1'); } catch (e) { /* ignore */ } window.Offline.init(); }
  window.WTOfflineLogin = { pinSheet, landingFor, remember, signIn, canOffline, isRemembered, enable, mount };
  document.addEventListener('DOMContentLoaded', () => setTimeout(mount, 400));
})(window);