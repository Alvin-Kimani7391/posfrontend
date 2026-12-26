/* Every unit dropdown gets "Other (type it)" so a unit that is not listed can be entered. */
(function () {
  const SEL = 'select[data-k="stockUnit"],select[data-k="purchaseUnit"],select[data-u],select[data-p],#cu,#xp';
  function add(root) {
    root.querySelectorAll(SEL).forEach((s) => {
      if (s.querySelector('[data-other]')) return;
      const o = new Option('Other (type it)…', '__other'); o.dataset.other = '1'; s.add(o);
    });
  }
  /* capture phase: clear the placeholder value before the form reads it */
  document.addEventListener('change', (e) => {
    const s = e.target; if (!s.matches || !s.matches(SEL)) return;
    const o = s.querySelector('[data-other]'); if (!o) return;
    let box = s.parentElement.querySelector('.wt-unit-own');
    if (!o.selected) { if (box) box.remove(); return; }
    if (box) return;
    o.value = '';
    box = document.createElement('input');
    box.className = 'wt-unit-own'; box.maxLength = 20; box.placeholder = 'Type the unit, e.g. gallon'; box.setAttribute('aria-label', 'Your unit');
    box.oninput = () => { o.value = box.value.trim().toLowerCase(); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); };
    s.after(box); box.focus();
  }, true);
  new MutationObserver(() => add(document.body)).observe(document.body, { childList: true, subtree: true });
})();
