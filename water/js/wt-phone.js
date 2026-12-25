/* Phone layer: greeting, icon-only sign out, and Sales-history style cards for every list. Styles: css/wt-phone.css */
(function () {
  const phone = matchMedia('(max-width:860px)');
  const $ = (s, r = document) => r.querySelector(s);
  const OUT = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>';
  let queued = false;

  function signOut() {
    const b = $('#wt-so');
    if (!b || $('.so-t', b)) return;
    b.innerHTML = OUT + '<span class="so-t">Sign out</span>';
    b.title = 'Sign out'; b.setAttribute('aria-label', 'Sign out');
  }

  function greeting() {
    const pg = $('#pg'), id = (location.hash || '#/plant').split('/')[1] || 'plant';
    if (!pg || id !== 'plant' || $('.wtp-hi', pg) || !$('#kpi', pg)) return;
    const u = (window.Storage && window.Storage.getUser && window.Storage.getUser()) || {};
    const now = new Date(), h = now.getHours();
    const part = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    const el = document.createElement('header'); el.className = 'wtp-hi';
    const t = document.createElement('h2'), d = document.createElement('p');
    const name = String(u.name || '').trim().split(/\s+/)[0];
    t.textContent = part + (name ? ', ' + name : '') + ' 👋';
    d.textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    el.append(t, d); pg.prepend(el);
  }

  /* turn every list into the same card used by Sales history */
  function cards() {
    const found = document.querySelectorAll('#pg table, .wt-sheet table');
    let fresh = false;
    found.forEach((t) => { if (t.tHead && !t.classList.contains('table')) { t.classList.add('table'); fresh = true; } });
    if (fresh && window.MobileTables) window.MobileTables.scan();
    found.forEach((t) => {
      if (!t.classList.contains('mc') || !t.tHead) return;
      const heads = Array.from(t.tHead.rows[0].cells, (c) => c.textContent.trim());
      const movement = heads.includes('Balance') && heads.includes('By');
      let title = movement ? 1 : heads.indexOf('Receipt');
      if (title < 0) title = heads.indexOf('Batch');
      if (title < 0) return;
      Array.from(t.tBodies).forEach((tb) => Array.from(tb.rows).forEach((tr) => {
        if (tr.dataset.wtp || tr.cells.length < 2) return;
        tr.dataset.wtp = '1';
        Array.from(tr.cells).forEach((c, i) => c.classList.toggle('mc-first', i === title));
        const lead = tr.cells[title];
        if (tr.cells[0] !== lead) tr.cells[0].classList.remove('mc-full');
        heads.forEach((h, i) => { if (/^(Items|Details)$/.test(h) && tr.cells[i]) tr.cells[i].classList.add('mc-full'); });
        if (tr.dataset.i !== undefined) {
          const td = document.createElement('td'); td.className = 'mc-act';
          td.innerHTML = '<button type="button" class="wtp-view">View</button>';
          tr.appendChild(td); /* the row's own click opens the sale */
        }
      }));
    });
  }

  function paint() { queued = false; if (!phone.matches) return; signOut(); greeting(); cards(); }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(paint); } }
  function start() {
    new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
    phone.addEventListener('change', queue);
    queue();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
