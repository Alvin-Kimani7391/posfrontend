/**
 * sidebar-rail.js
 * Desktop-only sidebar toggle: full width <-> compact icon rail.
 * - Adds a "Collapse / Expand" button at the bottom of the sidebar.
 * - Remembers the choice (localStorage).
 * - On the Sales page the first visit starts compact so the POS gets the
 *   room; afterwards it follows whatever the user last chose.
 * - Mobile is untouched (the slide-in drawer keeps working as before).
 * It does not modify app-shell.js: it waits for the shell to render the
 * sidebar, then decorates it.
 */
(function () {
  const KEY = 'pos.sidebar.rail';

  function readPref() {
    try {
      const v = localStorage.getItem(KEY);
      if (v === '1') return true;
      if (v === '0') return false;
    } catch { /* storage blocked */ }
    return document.body.dataset.page === 'sales'; // default
  }
  function savePref(rail) {
    try { localStorage.setItem(KEY, rail ? '1' : '0'); } catch { /* ignore */ }
  }

  function apply(rail) {
    // Hardware businesses use the hardware menu's own collapse button (same as /hardware/), never this one.
    if (document.body.classList.contains('hw-skin')) rail = false;
    document.body.classList.toggle('sidebar-rail', rail);
    const btn = document.querySelector('.sidebar-rail-toggle');
    if (btn) {
      btn.setAttribute('aria-expanded', String(!rail));
      btn.title = rail ? 'Expand sidebar' : 'Collapse sidebar';
      const label = btn.querySelector('.sidebar-rail-label');
      if (label) label.textContent = rail ? 'Expand' : 'Collapse';
    }
  }

  // Tooltips for icon-only mode
  function decorateLinks(sidebar) {
    sidebar.querySelectorAll('.sidebar-link').forEach((a) => {
      if (!a.title) a.title = a.textContent.replace(/\s+/g, ' ').trim();
    });
  }

  function setup() {
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) return false;

    if (!sidebar.querySelector('.sidebar-rail-toggle')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sidebar-rail-toggle';
      btn.innerHTML =
        '<svg class="sidebar-rail-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"></polyline></svg>' +
        '<span class="sidebar-rail-label">Collapse</span>';
      btn.addEventListener('click', () => {
        const next = !document.body.classList.contains('sidebar-rail');
        savePref(next);
        apply(next);
      });
      const footer = sidebar.querySelector('.sidebar-footer');
      if (footer) footer.insertBefore(btn, footer.firstChild);
      else sidebar.appendChild(btn);
      apply(readPref());
    }
    decorateLinks(sidebar);
    return true;
  }

  function start() {
    if (setup()) {
      // nav can re-render (permission gating) - keep tooltips fresh
      const nav = document.querySelector('.sidebar-nav') || document.querySelector('.sidebar');
      new MutationObserver(() => setup()).observe(nav, { childList: true, subtree: true });
      return;
    }
    const wait = new MutationObserver(() => {
      if (setup()) {
        wait.disconnect();
        const nav = document.querySelector('.sidebar-nav') || document.querySelector('.sidebar');
        new MutationObserver(() => setup()).observe(nav, { childList: true, subtree: true });
      }
    });
    wait.observe(document.body, { childList: true, subtree: true });
  }

  /* Hover to peek: a COLLAPSED sidebar opens while the mouse is over it and closes when it leaves.
   * It floats over the page (negative margin), so nothing behind it moves or re-measures.
   * An expanded sidebar is never touched, and the saved preference never changes. */
  function hoverPeek() {
    const desktop = window.matchMedia('(min-width: 960px) and (hover: hover) and (pointer: fine)');
    const body = document.body;
    let peeked = ''; // the collapsed class we lifted
    let openTimer = null;
    let closeTimer = null;

    const st = document.createElement('style');
    st.textContent = `@media (min-width: 960px) {
      body .app-shell .sidebar { transition: width .18s ease, margin-right .18s ease, box-shadow .18s ease; }
      body.rail-peek .app-shell .sidebar, body.rail-peek-out .app-shell .sidebar { z-index: 200; }
      body.rail-peek .app-shell .sidebar { margin-right: calc(76px - var(--sidebar-width)); box-shadow: 8px 0 28px rgba(0,0,0,.18); }
      body.rail-peek.hw-skin .app-shell .sidebar { margin-right: -176px; }
      body.rail-peek:not(.hw-skin)[data-page^="hx-"] .app-shell .sidebar, body.rail-peek.hx-skin:not(.hw-skin) .app-shell .sidebar { margin-right: -174px; }
    }`;
    document.head.appendChild(st);

    function open() {
      const cls = body.classList.contains('hw-skin') ? 'hw-collapsed' : 'sidebar-rail';
      if (peeked || !body.classList.contains(cls)) return;
      peeked = cls;
      clearTimeout(closeTimer);
      body.classList.remove('rail-peek-out', cls);
      body.classList.add('rail-peek');
    }
    function close() {
      clearTimeout(openTimer);
      if (!peeked) return;
      body.classList.add(peeked, 'rail-peek-out');
      body.classList.remove('rail-peek');
      peeked = '';
      closeTimer = setTimeout(() => body.classList.remove('rail-peek-out'), 200);
    }
    const inSidebar = (el) => !!(el && el.closest && el.closest('.app-shell .sidebar'));

    document.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse' || !desktop.matches || !inSidebar(e.target) || inSidebar(e.relatedTarget)) return;
      clearTimeout(openTimer);
      openTimer = setTimeout(open, 60); // a mouse just passing by does not open it
    });
    document.addEventListener('pointerout', (e) => {
      if (inSidebar(e.target) && !inSidebar(e.relatedTarget)) close();
    });
    window.addEventListener('blur', close);
    // Clicking Collapse / Expand while peeking keeps the sidebar open for good (runs before the button's own handler).
    document.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('.sidebar-rail-toggle, #hw-collapse')) close();
    }, true);
  }
  hoverPeek();

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();