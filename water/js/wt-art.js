/* Water plant artwork + animation engine. Pure SVG + CSS, no libraries. Everything it draws comes from API numbers. */
(function (w) {
  const WT = (w.WT = w.WT || {});
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d });
  const clamp = (n, a = 0, b = 100) => Math.max(a, Math.min(b, n));
  const TOP = 18, H = 162; // water column inside a tank viewBox (120 x 200)
  const levelY = (pct) => TOP + H * (1 - clamp(pct) / 100);
  const WAVE = 'M0,6 Q15,0 30,6 T60,6 T90,6 T120,6 T150,6 T180,6 T210,6 T240,6 T270,6 T300,6 T330,6 T360,6 V220 H0Z';

  /** Animated number that eases to its target; remembers where it was so level changes count smoothly. */
  function countTo(el, to, ms, f) {
    if (!el) return; f = f || ((n) => fmt(n));
    let from = el._v; if (from == null) { from = parseFloat(String(el.textContent).replace(/,/g, '')); if (isNaN(from)) from = to; } el._v = to;
    if (from === to || !ms) { el.textContent = f(to); return; }
    cancelAnimationFrame(el._raf); const t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = f(from + (to - from) * e); if (k < 1) el._raf = requestAnimationFrame(step); };
    el._raf = requestAnimationFrame(step);
  }

  function drop(size) {
    return `<svg class="wt-drop" viewBox="0 0 30 38" ${size ? `width="${size}"` : ''}><defs><linearGradient id="dg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7dd3fc"/><stop offset="1" stop-color="#4f9bff"/></linearGradient></defs><path d="M15 2 C15 2 3 17 3 25 a12 12 0 0 0 24 0 C27 17 15 2 15 2z" fill="url(#dg)"/><path d="M9 25 a6 6 0 0 0 6 6" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" opacity=".8"/></svg>`;
  }

  /* ---------------- one tank (nested <svg>, 120x200 viewBox) ---------------- */
  function tankSvg(t, x, y, th) {
    const tw = th * 0.6, id = String(t.id), pct = clamp(t.percentFull || 0), held = t.capacityLitres ? clamp((t.heldLitres / t.capacityLitres) * 100) : 0;
    const grad = t.kind === 'RAW' ? 'gRAW' : t.kind === 'HOLDING' ? 'gHOLD' : 'gPUR';
    const bubbles = [30, 52, 74, 92].map((bx, i) => `<circle class="bub" cx="${bx}" cy="${170 - i * 6}" r="${2.2 + (i % 2)}" fill="#fff" opacity="0"/>`).join('');
    const extras = t.kind === 'RAW'
      ? [24, 48, 70, 96].map((px, i) => `<circle cx="${px}" cy="${40 + i * 30}" r="1.6" fill="#7a6a4f" opacity=".5"><animate attributeName="cy" values="${40 + i * 30};${60 + i * 30};${40 + i * 30}" dur="${5 + i}s" repeatCount="indefinite"/></circle>`).join('')
      : [28, 60, 88].map((px, i) => `<path class="spark" d="M${px} 60 l2 4 4 2 -4 2 -2 4 -2 -4 -4 -2 4 -2z" fill="#fff" style="animation-delay:${i * .8}s"/>`).join('');
    return `<svg class="tk ${t.state} ${t.kind}" data-id="${esc(id)}" x="${x}" y="${y}" width="${tw}" height="${th}" viewBox="0 0 120 200" overflow="visible">
      <defs><clipPath id="c-${esc(id)}"><rect x="14" y="${TOP}" width="92" height="${H}" rx="12"/></clipPath></defs>
      <rect x="8" y="${TOP - 8}" width="104" height="${H + 14}" rx="18" fill="#000" opacity=".06" transform="translate(4 6)"/>
      <g clip-path="url(#c-${esc(id)})"><rect x="14" y="${TOP}" width="92" height="${H}" fill="#fff" opacity=".6"/>
        <g class="lvl" style="transform:translateY(${levelY(pct)}px)"><path class="wave2" d="${WAVE}" fill="url(#${grad})" opacity=".45" transform="translate(-40 -3)"/><path class="wave1" d="${WAVE}" fill="url(#${grad})"/><rect x="0" y="8" width="360" height="220" fill="url(#${grad})"/>${bubbles}${extras}</g>
        <rect class="held" x="14" y="${TOP}" width="92" height="${H}" fill="url(#hatch)" opacity=".85" style="transform-box:fill-box;transform-origin:50% 100%;transform:scaleY(${held / 100});transition:transform var(--dur,1.4s)"/></g>
      <rect class="body" x="14" y="${TOP}" width="92" height="${H}" rx="12" fill="none"/>
      <g stroke="#1570ef" stroke-width="2" opacity=".5">${[25, 50, 75].map((p) => `<line x1="100" x2="110" y1="${levelY(p)}" y2="${levelY(p)}"/>`).join('')}</g>
      <g class="steel">${[0.28, 0.56, 0.84].map((f) => `<rect x="12" y="${TOP + H * f - 3}" width="96" height="6" rx="3" fill="url(#gMETAL)" opacity=".85"/>`).join('')}
        <rect x="10" y="${TOP - 5}" width="100" height="10" rx="5" fill="url(#gMETAL)"/><rect x="10" y="${TOP + H - 5}" width="100" height="10" rx="5" fill="url(#gMETAL)"/></g>
      <path d="M26 ${TOP + 8} q-3 70 -1 ${H - 24}" stroke="#fff" stroke-width="5" opacity=".5" fill="none" stroke-linecap="round"/><path d="M96 ${TOP + 14} q2 50 1 90" stroke="#fff" stroke-width="2.5" opacity=".28" fill="none" stroke-linecap="round"/>
      <rect x="40" y="5" width="40" height="13" rx="5" fill="url(#gMETAL)" stroke="#8b92a0" stroke-width="1.2"/><rect x="54" y="0" width="12" height="7" rx="2.5" fill="#8b92a0"/><circle cx="60" cy="11.5" r="2" fill="#1570ef"/>
      <path d="M22 ${TOP + H + 5} l-4 22 h14 l-2 -22z M98 ${TOP + H + 5} l4 22 h-14 l2 -22z" fill="url(#gMETAL)" stroke="#8b92a0" stroke-width="1"/>
      <rect x="108" y="${TOP + 6}" width="6" height="${H - 12}" rx="3" fill="#fff" stroke="#b6bcc7" stroke-width="1.2"/><rect class="gauge" x="109.6" y="${levelY(pct)}" width="2.8" height="${TOP + H - levelY(pct) - 6}" rx="1.4" fill="url(#${grad})" style="transition:all var(--dur,1.4s)"/>
      <text class="pct" x="60" y="104" text-anchor="middle" font-size="27" font-weight="800" fill="#0a0a0b" stroke="#fff" stroke-width="4" paint-order="stroke">${fmt(pct)}%</text>
      <text class="ltr" x="60" y="126" text-anchor="middle" font-size="14" font-weight="700" fill="#0a0a0b" stroke="#fff" stroke-width="3" paint-order="stroke">${fmt(t.currentLitres)} L</text></svg>`;
  }

  /** Move a drawn tank to new numbers; the CSS transition makes the water rise or fall for `ms`. */
  function updateTank(root, t, ms) {
    const g = root.querySelector(`.tk[data-id="${CSS.escape(String(t.id))}"]`); if (!g) return;
    const pct = clamp(t.percentFull || 0), held = t.capacityLitres ? clamp((t.heldLitres / t.capacityLitres) * 100) : 0;
    g.style.setProperty('--dur', (ms == null ? 1400 : ms) / 1000 + 's');
    g.querySelector('.lvl').style.transform = `translateY(${levelY(pct)}px)`;
    g.querySelector('.held').style.transform = `scaleY(${held / 100})`;
    const gg = g.querySelector('.gauge'); if (gg) { gg.setAttribute('y', levelY(pct)); gg.setAttribute('height', Math.max(0, TOP + H - levelY(pct) - 6)); }
    g.setAttribute('class', `tk ${t.state} ${t.kind}${g.classList.contains('sel') ? ' sel' : ''}`);
    countTo(g.querySelector('.pct'), pct, ms == null ? 1400 : ms, (n) => fmt(n) + '%');
    countTo(g.querySelector('.ltr'), t.currentLitres, ms == null ? 1400 : ms, (n) => fmt(n) + ' L');
  }

  /* ---------------- the whole plant ---------------- */
  function scene(tanks) {
    const raw = tanks.filter((t) => t.kind === 'RAW'), pur = tanks.filter((t) => t.kind !== 'RAW');
    const rows = Math.max(Math.ceil(raw.length / 3), Math.ceil(pur.length / 3), 1) > 1 ? 2 : 1;
    const th = rows === 1 ? 176 : 122, tw = th * 0.6, Wd = 1190, Ht = rows === 1 ? 430 : 540, yBus = Ht - 72;
    const purH = 244, purY = yBus - 36 - purH, purX = 512, purInY = purY + 122;
    const L = { W: Wd, H: Ht, yBus, purX, purY, purH, purInY, tank: {}, order: [] };
    const place = (list, x0, x1) => list.slice(0, 6).forEach((t, i) => {
      const row = Math.floor(i / 3), inRow = Math.min(3, list.length - row * 3), span = 112, start = x0 + ((x1 - x0) - inRow * span) / 2;
      const cx = start + (i % 3) * span + span / 2, top = (rows === 1 ? 52 : 34) + row * (th + 52);
      L.tank[t.id] = { cx, top, bottom: top + th * 0.95, x: cx - tw / 2, th, t };
    });
    place(raw, 150, 482); place(pur, 692, 1022);
    const p = (d, cls) => `<path class="${cls || 'pipe'}" d="${d}"/>`;
    const rawIds = raw.slice(0, 6).map((t) => L.tank[t.id]), purIds = pur.slice(0, 6).map((t) => L.tank[t.id]);
    let pipes = '';
    const rawBus = `M100,${yBus} H485 V${purInY} H${purX}`, purBus = `M${purX + 150},${purInY} H676 V${yBus} H1040 V${yBus - 112} H1054`;
    pipes += p(rawBus) + p(purBus);
    rawIds.concat(purIds).forEach((k) => { pipes += p(`M${k.cx},${k.bottom} V${yBus}`); });
    pipes += p(rawBus, 'pipe-in') + p(purBus, 'pipe-in');
    rawIds.concat(purIds).forEach((k) => { pipes += p(`M${k.cx},${k.bottom} V${yBus}`, 'pipe-in'); });
    const tanksSvg = Object.values(L.tank).map((k) => {
      L.order.push(k.t.id);
      return tankSvg(k.t, k.x, k.top, k.th) + `<text class="cap" x="${k.cx}" y="${k.top + k.th + 16}" text-anchor="middle">${esc(k.t.name)}</text><text class="cap2" x="${k.cx}" y="${k.top + k.th + 29}" text-anchor="middle">${fmt(k.t.capacityLitres)} L · ${k.t.kind === 'RAW' ? 'untreated' : k.t.kind === 'HOLDING' ? 'holding' : 'clean'}</text>`;
    }).join('');
    const stages = [['Sand', '#cbd5e1'], ['Carbon', '#94a3b8'], ['RO', '#7dd3fc'], ['UV', '#c4b5fd']];
    const pur_ = `<g class="pur" id="wt-pur"><rect class="shell" x="${purX}" y="${purY}" width="150" height="${purH}" rx="20"/><rect x="${purX}" y="${purY}" width="150" height="38" rx="20" fill="#1570ef"/><rect x="${purX}" y="${purY + 20}" width="150" height="18" fill="#1570ef"/>
      <text x="${purX + 16}" y="${purY + 25}" font-size="13" font-weight="800" fill="#fff">PURIFIER</text><circle class="lamp" cx="${purX + 128}" cy="${purY + 19}" r="6"/>
      ${stages.map((s, i) => `<g class="stg${i + 1}"><rect class="stg" x="${purX + 14 + i * 33}" y="${purY + 54}" width="24" height="124" rx="12"/><rect class="stgw" x="${purX + 17 + i * 33}" y="${purY + 70}" width="18" height="104" rx="9" fill="${s[1]}"/><text x="${purX + 26 + i * 33}" y="${purY + 192}" font-size="9" font-weight="700" fill="#0e1116" text-anchor="middle">${s[0]}</text></g>`).join('')}
      <rect x="${purX + 14}" y="${purY + 210}" width="122" height="10" rx="5" fill="#e8ebf0"/><rect class="prog" id="wt-prog" x="${purX + 14}" y="${purY + 210}" width="0" height="10" rx="5"/>
      <text id="wt-ptxt" x="${purX + 75}" y="${purY + 236}" font-size="11" font-weight="700" fill="#6b7280" text-anchor="middle">Ready</text></g>
      <g class="pump" id="wt-pump"><circle cx="485" cy="${yBus - 80}" r="18" fill="#fff" stroke="#1570ef" stroke-width="3"/><g class="gear"><path d="M485 ${yBus - 94} v28 M471 ${yBus - 80} h28 M475 ${yBus - 90} l20 20 M495 ${yBus - 90} l-20 20" stroke="#1570ef" stroke-width="3"/></g></g>`;
    const truck = `<g transform="translate(6 ${yBus - 84})"><g class="truck in" id="wt-truck"><rect x="6" y="12" width="74" height="42" rx="18" fill="#e0f2fe" stroke="#0369a1" stroke-width="3"/><rect x="10" y="26" width="66" height="14" fill="#38bdf8" opacity=".6"/><path d="M80 24 h18 l10 14 v16 h-28z" fill="#1570ef"/><rect x="88" y="30" width="12" height="9" fill="#bae6fd"/><rect x="0" y="54" width="110" height="8" rx="3" fill="#334155"/>
      <g class="wheel"><circle cx="24" cy="66" r="10" fill="#1e293b"/><circle cx="24" cy="66" r="4" fill="#94a3b8"/></g><g class="wheel"><circle cx="92" cy="66" r="10" fill="#1e293b"/><circle cx="92" cy="66" r="4" fill="#94a3b8"/></g><text x="43" y="38" font-size="9" font-weight="800" fill="#075985" text-anchor="middle">WATER</text></g></g>`;
    const bx = 1040, by = yBus;
    const bottling = `<g id="wt-bot"><rect x="${bx + 10}" y="${by - 172}" width="124" height="108" rx="14" fill="#fff" stroke="#1570ef" stroke-width="3"/><text x="${bx + 72}" y="${by - 146}" font-size="12" font-weight="800" fill="#1570ef" text-anchor="middle">BOTTLING</text>
      <rect x="${bx + 66}" y="${by - 64}" width="12" height="18" fill="#94a3b8"/><circle class="noz" cx="${bx + 72}" cy="${by - 38}" r="3" fill="#38bdf8"/><rect x="${bx - 4}" y="${by + 22}" width="150" height="8" rx="4" fill="#94a3b8"/>
      ${[0, 1, 2].map((i) => `<g class="bot" style="transform:translateX(${i * 0}px)"><g transform="translate(${bx + 12 - i * 0} ${by - 30})"><rect x="0" y="6" width="22" height="46" rx="6" fill="#e0f7ff" stroke="#0369a1" stroke-width="2"/><rect x="6" y="0" width="10" height="8" rx="2" fill="#0ea5e9"/><rect class="f" x="2" y="8" width="18" height="42" rx="4" fill="#38bdf8" style="transform-box:fill-box;transform-origin:50% 100%"/></g></g>`).join('')}</g>`;
    const defs = `<defs><linearGradient id="gMETAL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8aa8a2"/><stop offset=".35" stop-color="#e8f1ef"/><stop offset=".6" stop-color="#b9cdc9"/><stop offset="1" stop-color="#7a9993"/></linearGradient><linearGradient id="gRAW" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8db3c3"/><stop offset="1" stop-color="#3f7389"/></linearGradient><linearGradient id="gPUR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7dd3fc"/><stop offset="1" stop-color="#0ea5e9"/></linearGradient><linearGradient id="gHOLD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#67e8f9"/><stop offset="1" stop-color="#1570ef"/></linearGradient>
      <pattern id="hatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="10" fill="#fde68a" opacity=".55"/><rect width="5" height="10" fill="#f59e0b" opacity=".7"/></pattern></defs>`;
    return { L, html: `<svg class="plant" id="wt-plant" viewBox="0 0 ${Wd} ${Ht}" xmlns="http://www.w3.org/2000/svg">${defs}${pipes}<g id="wt-flowL"></g>${truck}${pur_}${bottling}${tanksSvg}<text class="cap2" x="60" y="${yBus + 34}" text-anchor="middle">Delivery</text><text class="cap2" x="${purX + 75}" y="${yBus + 34}" text-anchor="middle">Purification</text><text class="cap2" x="${bx + 72}" y="${yBus + 52}" text-anchor="middle">Bottling line</text></svg>` };
  }

  /* ---------------- flowing water through pipes ---------------- */
  function flow(L, d, raw) {
    const g = document.getElementById('wt-flowL'); if (!g) return;
    const dots = [0, 1, 2, 3, 4, 5].map((i) => `<circle class="drop" r="5"><animateMotion dur="2.2s" begin="${(i * 0.36).toFixed(2)}s" repeatCount="indefinite"><mpath href="#wt-flow"/></animateMotion></circle>`).join('');
    g.innerHTML = `<path id="wt-flow" class="flow ${raw ? 'raw' : ''}" d="${d}"/>${dots}`;
  }
  const stopFlow = () => { const g = document.getElementById('wt-flowL'); if (g) g.innerHTML = ''; };
  const P = {
    transfer: (L, a, b) => { const A = L.tank[a], B = L.tank[b]; return A && B ? `M${A.cx},${A.bottom} V${L.yBus} H${B.cx} V${B.bottom}` : null; },
    receive: (L, id) => { const k = L.tank[id]; return k ? `M100,${L.yBus} H${k.cx} V${k.bottom}` : null; },
    purify: (L, a, b) => { const A = L.tank[a], B = L.tank[b]; return A && B ? `M${A.cx},${A.bottom} V${L.yBus} H485 V${L.purInY} H${L.purX} H${L.purX + 150} H676 V${L.yBus} H${B.cx} V${B.bottom}` : null; },
  };
  const purifier = (on, pct, txt) => {
    const e = document.getElementById('wt-pur'); if (!e) return; e.classList.toggle('run', !!on);
    const bar = document.getElementById('wt-prog'); if (bar) bar.setAttribute('width', 122 * clamp(pct || 0, 0, 100) / 100);
    const t = document.getElementById('wt-ptxt'); if (t) t.textContent = txt || (on ? 'Purifying…' : 'Ready');
    const pump = document.getElementById('wt-pump'); if (pump) pump.classList.toggle('run', !!on);
  };
  const truck = (state) => { const e = document.getElementById('wt-truck'); if (!e) return; e.classList.toggle('in', state !== 'out'); e.classList.toggle('drive', state === 'driving'); };

  /* ---------------- product art: realistic default image for every bottle size ---------------- */
  const CAPS = { 0.5: ['#22d3ee', '#0891b2'], 1: ['#4f9bff', '#1570ef'], 1.5: ['#22c55e', '#15803d'], 5: ['#b04cf0', '#8f2fd0'], 20: ['#2563eb', '#1e3a8a'] };
  const sizeKey = (v, pk) => (pk === 'CONTAINER_20L' || v >= 10) ? 20 : (pk === 'JERRYCAN' || (v >= 3 && v < 10 && pk !== 'POUCH')) ? 5 : v <= 0.75 ? 0.5 : v <= 1.25 ? 1 : 1.5;
  const sizeLabel = (v) => (v < 1 ? fmt(v * 1000) + ' ml' : fmt(v, 1) + ' L');
  function bottle(p, uid) {
    const v = Number(p.volumeLitres) || 1, pk = p.packagingType, k = sizeKey(v, pk), id = 'b' + String(uid || p.id || Math.random().toString(36).slice(2, 7)).replace(/[^a-z0-9]/gi, ''), [c1, c2] = CAPS[k];
    let shape, extra = '', lab, shine;
    if (pk === 'POUCH') {
      shape = 'M26 40 Q22 40 22 48 L26 172 Q26 182 36 182 H84 Q94 182 94 172 L98 48 Q98 40 94 40 Z'; lab = [64, 66, 70]; shine = 'M36 56 q-3 50 -2 110';
      extra = `<path d="M26 40 H94" stroke="#94a3b8" stroke-width="3" stroke-dasharray="3 2"/><path d="M26 176 H94" stroke="#94a3b8" stroke-width="3" stroke-dasharray="3 2"/>`;
    } else if (k === 20) { /* 20 L cooler jug */
      shape = 'M44 52 C26 58 22 72 22 92 V170 Q22 186 38 186 H82 Q98 186 98 170 V92 C98 72 94 58 76 52 V46 H44 Z'; lab = [100, 66, 52]; shine = 'M32 96 q-2 40 0 70';
      extra = `<rect x="42" y="30" width="36" height="18" rx="5" fill="${c1}"/><rect x="40" y="42" width="40" height="8" rx="3" fill="${c2}"/><g stroke="${c2}" stroke-width="1.4" opacity=".7">${[46, 50, 54, 58, 62, 66, 70, 74].map((x) => `<path d="M${x} 32 v10"/>`).join('')}</g>
        <path d="M22 100 q-9 4 -9 14 v18 q0 10 9 14" fill="none" stroke="#7dd3fc" stroke-width="3" opacity=".8"/><path d="M98 100 q9 4 9 14 v18 q0 10 -9 14" fill="none" stroke="#7dd3fc" stroke-width="3" opacity=".8"/>
        <path d="M22 78 H98 M22 168 H98" stroke="#0369a1" stroke-width="1.4" opacity=".35"/>`;
    } else if (k === 5) { /* 5 L jerrycan with handle */
      shape = 'M26 62 H88 Q96 62 96 72 V176 Q96 186 86 186 H34 Q24 186 24 176 V72 Q24 62 26 62 Z'; lab = [96, 58, 58]; shine = 'M32 82 q-2 40 0 82';
      extra = `<path d="M30 62 V46 Q30 38 38 38 H58 Q66 38 66 46 V62" fill="none" stroke="${c2}" stroke-width="7" stroke-linecap="round"/><path d="M30 62 V46 Q30 38 38 38 H58 Q66 38 66 46 V62" fill="none" stroke="#fff" stroke-width="2" opacity=".35" transform="translate(0 -1)"/>
        <rect x="74" y="44" width="16" height="20" rx="3" fill="${c1}"/><rect x="72" y="56" width="20" height="7" rx="2" fill="${c2}"/><path d="M24 80 H96 M24 172 H96" stroke="#0369a1" stroke-width="1.4" opacity=".35"/>`;
    } else if (k === 0.5) { /* slim 500 ml */
      shape = 'M52 32 H68 V44 C68 52 82 56 82 72 V170 Q82 184 70 185 H50 Q38 184 38 170 V72 C38 56 52 52 52 44 Z'; lab = [92, 44, 46]; shine = 'M45 74 q-3 40 -2 90';
      extra = `<rect x="49" y="17" width="22" height="16" rx="4" fill="${c1}"/><rect x="48" y="27" width="24" height="6" rx="2" fill="${c2}"/><g stroke="${c2}" stroke-width="1.2" opacity=".6">${[52, 55, 58, 61, 64, 67].map((x) => `<path d="M${x} 18 v8"/>`).join('')}</g><path d="M38 150 H82 M38 156 H82" stroke="#0369a1" stroke-width="1.2" opacity=".4"/><path d="M42 178 q18 6 36 0" fill="none" stroke="#0369a1" stroke-width="1.2" opacity=".4"/>`;
    } else if (k === 1) { /* 1 L */
      shape = 'M51 22 H69 V34 C69 44 86 48 86 68 V172 Q86 186 72 187 H48 Q34 186 34 172 V68 C34 48 51 44 51 34 Z'; lab = [88, 52, 50]; shine = 'M42 70 q-3 46 -2 96';
      extra = `<rect x="48" y="7" width="24" height="17" rx="4" fill="${c1}"/><rect x="47" y="18" width="26" height="6" rx="2" fill="${c2}"/><g stroke="${c2}" stroke-width="1.2" opacity=".6">${[51, 54, 57, 60, 63, 66, 69].map((x) => `<path d="M${x} 8 v8"/>`).join('')}</g><path d="M34 150 H86 M34 157 H86" stroke="#0369a1" stroke-width="1.2" opacity=".4"/><path d="M38 180 q22 7 44 0" fill="none" stroke="#0369a1" stroke-width="1.2" opacity=".4"/>`;
    } else { /* 1.5 L */
      shape = 'M50 14 H70 V28 C70 38 92 42 92 64 V172 Q92 188 76 189 H44 Q28 188 28 172 V64 C28 42 50 38 50 28 Z'; lab = [84, 64, 56]; shine = 'M38 66 q-4 50 -2 104';
      extra = `<rect x="47" y="0" width="26" height="17" rx="4" fill="${c1}"/><rect x="46" y="11" width="28" height="6" rx="2" fill="${c2}"/><g stroke="${c2}" stroke-width="1.2" opacity=".6">${[50, 53, 56, 59, 62, 65, 68, 71].map((x) => `<path d="M${x} 1 v8"/>`).join('')}</g><path d="M28 152 H92 M28 159 H92" stroke="#0369a1" stroke-width="1.2" opacity=".4"/><path d="M33 182 q27 8 54 0" fill="none" stroke="#0369a1" stroke-width="1.2" opacity=".4"/>`;
    }
    const nm = esc(p.name || '').slice(0, 14), [ly, lw, lh] = lab, lx = 60 - lw / 2, top = pk === 'POUCH' ? 40 : k === 20 ? 56 : k === 5 ? 62 : k === 0.5 ? 40 : 30;
    const body = `<defs><clipPath id="cl-${id}"><path d="${shape}"/></clipPath>
      <linearGradient id="wg-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7dd3fc"/><stop offset=".55" stop-color="#0ea5e9"/><stop offset="1" stop-color="#0369a1"/></linearGradient>
      <linearGradient id="pl-${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0c4a6e" stop-opacity=".28"/><stop offset=".18" stop-color="#fff" stop-opacity=".0"/><stop offset=".82" stop-color="#fff" stop-opacity=".0"/><stop offset="1" stop-color="#0c4a6e" stop-opacity=".3"/></linearGradient>
      <linearGradient id="lb-${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e2e8f0"/><stop offset=".25" stop-color="#fff"/><stop offset=".75" stop-color="#fff"/><stop offset="1" stop-color="#cbd5e1"/></linearGradient></defs>
      <ellipse cx="60" cy="193" rx="${k === 20 ? 38 : k === 5 ? 36 : 28}" ry="4.5" fill="#0c4a6e" opacity=".18"/>
      <path d="${shape}" fill="#e0f2fe" fill-opacity=".55" stroke="#0369a1" stroke-width="2.2" stroke-linejoin="round"/>
      <g clip-path="url(#cl-${id})"><g transform="translate(0 ${top + 6})"><path class="wv2" d="${WAVE}" fill="#38bdf8" opacity=".55" transform="translate(-30 -4)"/><path class="wv" d="${WAVE}" fill="url(#wg-${id})"/><rect y="8" width="360" height="220" fill="url(#wg-${id})"/>
        <circle class="wbub" cx="${44}" cy="150" r="2.2" fill="#fff" opacity=".7"/><circle class="wbub b2" cx="${70}" cy="160" r="1.7" fill="#fff" opacity=".7"/><circle class="wbub b3" cx="${56}" cy="140" r="1.4" fill="#fff" opacity=".7"/></g>
        <rect x="${lx}" y="${ly}" width="${lw}" height="${lh}" fill="url(#lb-${id})"/><path d="M${lx} ${ly + lh - 9} q${lw / 4} -9 ${lw / 2} 0 t${lw / 2} 0 V${ly + lh} H${lx}Z" fill="${c1}"/><path d="M${lx} ${ly + lh - 5} q${lw / 4} -9 ${lw / 2} 0 t${lw / 2} 0 V${ly + lh} H${lx}Z" fill="${c2}" opacity=".85"/>
        <path d="M60 ${ly + 5} c0 0 -6.5 8.5 -6.5 13 a6.5 6.5 0 0 0 13 0 c0 -4.5 -6.5 -13 -6.5 -13z" fill="${c1}"/><path d="M57 ${ly + 19} a3.6 3.6 0 0 0 3 2.4" stroke="#fff" stroke-width="1.4" fill="none" stroke-linecap="round" opacity=".9"/>
        <text x="60" y="${ly + lh - 14}" font-size="${lw < 50 ? 5.6 : lw < 58 ? 6.4 : 7.4}" font-weight="800" fill="#0c4a6e" text-anchor="middle" font-family="Inter,system-ui,sans-serif">${nm}</text>
        <text x="60" y="${ly + lh - 5.5 - (lh > 50 ? 0 : 0)}" font-size="6.6" font-weight="700" fill="#fff" text-anchor="middle" font-family="Inter,system-ui,sans-serif" style="display:none">${sizeLabel(v)}</text>
        <rect x="0" y="0" width="120" height="200" fill="url(#pl-${id})"/>
        <path d="${shine}" stroke="#fff" stroke-width="5" opacity=".6" fill="none" stroke-linecap="round"/><path d="${shine.replace(/^M(\d+)/, (m, x) => 'M' + (120 - x))}" stroke="#fff" stroke-width="2" opacity=".28" fill="none" stroke-linecap="round" transform="translate(-6 0)"/></g>
      <path d="${shape}" fill="none" stroke="#0369a1" stroke-width="2.2" stroke-linejoin="round"/>${extra}
      <g><rect x="${112 - (sizeLabel(v).length * 5.6 + 10)}" y="4" width="${sizeLabel(v).length * 5.6 + 10}" height="15" rx="7.5" fill="#0a0a0b"/><text x="${112 - (sizeLabel(v).length * 5.6 + 10) / 2}" y="14.6" font-size="8" font-weight="800" fill="#fff" text-anchor="middle" font-family="Inter,system-ui,sans-serif">${sizeLabel(v)}</text></g>`;
    return wrapBottle(id, body);
  }
  const wrapBottle = (id, inner) => `<svg viewBox="0 -8 120 208" xmlns="http://www.w3.org/2000/svg" role="img">${inner}</svg>`;
  const imgKey = (id) => 'wt.img.' + id;
  const productImg = (p) => { let u = null; try { u = localStorage.getItem(imgKey(p.id)); } catch (e) { /* blocked */ } return u ? `<img src="${u}" alt="${esc(p.name)}">` : bottle(p); };
  function savePhoto(id, file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onerror = rej; r.onload = () => { const im = new Image(); im.onload = () => { const s = 480 / Math.max(im.width, im.height, 480), c = document.createElement('canvas'); c.width = im.width * s; c.height = im.height * s; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); const u = c.toDataURL('image/jpeg', .82); try { localStorage.setItem(imgKey(id), u); } catch (e) { rej(e); return; } res(u); }; im.onerror = rej; im.src = r.result; }; r.readAsDataURL(file); });
  }

  WT.art = { esc, fmt, clamp, countTo, drop, scene, updateTank, flow, stopFlow, path: P, purifier, truck, bottle, sizeKey, sizeLabel, productImg, savePhoto, imgKey };
})(window);
