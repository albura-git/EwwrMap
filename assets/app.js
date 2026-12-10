/* EWWR actions map – static front-end (Leaflet + markercluster). Data: data/data.json (built by scripts/build_data.py) */
(() => {
  'use strict';

  /* ------------------------------------------------------------------ configuration */
  const CFG = {
    dataUrl: 'data/data.json',
    /* Base maps (no API key needed). To use a keyed provider such as MapTiler or Stadia, add an entry here. */
    basemaps: {
      'Light': {
        layers: [
          { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', maxNativeZoom: 16 },
          { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', maxNativeZoom: 16 },
        ],
        attr: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
      },
      'Streets': {
        layers: [{ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxNativeZoom: 19 }],
        attr: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
      },
    },
    home: { center: [47.5, 10], zoom: 4 },
    themeOrder: ['Refuse', 'Rethink', 'Reduce', 'Reuse', 'Repair', 'Refurbish', 'Remanufacture', 'Repurpose', 'Recycle', 'Rot', 'Clean up'],
    palette: ['#3E4762', '#418236', '#E08A1E', '#2A9DB8', '#A0446E', '#8C6D3F', '#6C5BA7', '#C0392B'],
    otherColor: '#9AA19A',
    singleColor: '#418236',
    rampDates: ['#3E4762', '#2A9DB8', '#6BAA3F', '#E3B31E', '#D4552B'],
    rampDuration: ['#CFE3A8', '#8DBF5A', '#418236', '#27481F'],
    maxDateChips: 31,
  };
  /* Colour modes offered in "Map settings". Add a new entry here to add a new way of colouring the points. */
  const MODES = {
    entity:   { label: 'Entity type' },
    start:    { label: 'Date (first day of the action)' },
    duration: { label: 'Duration of the action' },
    country:  { label: 'Country' },
    none:     { label: 'Single colour' },
  };
  const FACET_LABEL = { entity: 'Entity type', start: 'First day', duration: 'Duration', country: 'Country' };

  /* ------------------------------------------------------------------ helpers */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const fmtN = n => n.toLocaleString('en-GB');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const pd = iso => new Date(iso + 'T12:00:00Z');
  const dayShort = iso => { const d = pd(iso); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; };
  const dayLong = iso => DOW[pd(iso).getUTCDay()] + ' ' + dayShort(iso);
  const safeUrl = u => (/^https?:\/\//i.test(u || '') ? u : '#');
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
  function ramp(stops, n) {            // n colours along a multi-stop gradient
    if (n <= 1) return [stops[0]];
    return Array.from({ length: n }, (_, i) => {
      const x = (i / (n - 1)) * (stops.length - 1), k = Math.min(Math.floor(x), stops.length - 2);
      return mix(stops[k], stops[k + 1], x - k);
    });
  }
  function fmtDates(ds) {
    if (!ds.length) return 'Date to be confirmed';
    const days = ds.map(pd), groups = [[days[0]]];
    for (let i = 1; i < days.length; i++) (days[i] - days[i - 1] === 864e5 ? groups[groups.length - 1] : groups[groups.push([]) - 1]).push(days[i]);
    const f = d => d.getUTCDate() + ' ' + MON[d.getUTCMonth()];
    const txt = groups.map(g => {
      const a = g[0], b = g[g.length - 1];
      if (g.length === 1) return f(a);
      return a.getUTCMonth() === b.getUTCMonth() ? a.getUTCDate() + '–' + f(b) : f(a) + ' – ' + f(b);
    }).join(', ');
    return txt + ' ' + days[days.length - 1].getUTCFullYear();
  }
  const ICON_PIN = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 21s-6.5-6.1-6.5-11A6.5 6.5 0 0 1 12 3.5 6.5 6.5 0 0 1 18.5 10c0 4.9-6.5 11-6.5 11z" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="10" r="2.3" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>';
  const ICON_CAL = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  const PRECISION_NOTE = {
    street: 'Approximate location (street level).',
    city: 'Approximate location: the point marks the centre of the city or town.',
    region: 'Approximate location: the point marks the centre of the region.',
    country: 'Approximate location: the point marks the centre of the country.',
  };

  /* ------------------------------------------------------------------ state */
  const S = { q: '', e: new Set(), th: new Set(), co: new Set(), rg: new Set(), d: new Set(), df: '', dt: '', cb: 'entity' };
  let ALL = [], VIS = [], META = {}, map, cluster, legendEl, dateMode = 'chips', colorInfo = {}, dateList = [];
  let popup = null;
  const FACETS = {};            // facet id -> {values:[...], opts:{value:{row,n,input,dot}}, get:a=>[...]}

  /* ------------------------------------------------------------------ url <-> state */
  const readHash = () => new URLSearchParams(location.hash.slice(1));
  const setList = (p, k) => (p.get(k) ? new Set(p.get(k).split('|').filter(Boolean)) : new Set());
  function stateFromHash() {
    const p = readHash();
    S.q = p.get('q') || '';
    S.e = setList(p, 'e'); S.th = setList(p, 'th'); S.co = setList(p, 'co'); S.rg = setList(p, 'rg'); S.d = setList(p, 'd');
    S.df = p.get('df') || ''; S.dt = p.get('dt') || '';
    S.cb = MODES[p.get('cb')] ? p.get('cb') : 'entity';
    const v = (p.get('v') || '').split(',').map(Number);
    return v.length === 3 && v.every(Number.isFinite) ? v : null;
  }
  let urlTimer;
  function syncUrl() {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      const p = new URLSearchParams();
      if (S.q) p.set('q', S.q);
      for (const k of ['e', 'th', 'co', 'rg', 'd']) if (S[k].size) p.set(k, [...S[k]].join('|'));
      if (S.df) p.set('df', S.df); if (S.dt) p.set('dt', S.dt);
      if (S.cb !== 'entity') p.set('cb', S.cb);
      if (map) { const c = map.getCenter(); p.set('v', [c.lat.toFixed(3), c.lng.toFixed(3), map.getZoom()].join(',')); }
      const h = p.toString();
      history.replaceState(null, '', location.pathname + location.search + (h ? '#' + h : ''));
    }, 250);
  }

  /* ------------------------------------------------------------------ colour modes */
  function buildColorInfo() {
    const count = (fn) => { const m = new Map(); ALL.forEach(a => { const k = fn(a); m.set(k, (m.get(k) || 0) + 1); }); return m; };
    colorInfo = {};
    // entity type: stable, alphabetical
    const ents = [...new Set(ALL.map(a => a.e))].sort((a, b) => a.localeCompare(b));
    colorInfo.entity = { classes: ents.map((v, i) => ({ key: v, label: v, color: CFG.palette[i % CFG.palette.length] })), of: a => a.e };
    // first day
    const days = [...new Set(ALL.map(a => a.d[0]).filter(Boolean))].sort();
    const dc = ramp(CFG.rampDates, days.length);
    colorInfo.start = { classes: [...days.map((v, i) => ({ key: v, label: dayLong(v), color: dc[i] })), { key: '', label: 'No date', color: CFG.otherColor }], of: a => a.d[0] || '' };
    // duration
    const bins = [['1', '1 day'], ['2', '2–3 days'], ['4', '4–6 days'], ['7', '7+ days']];
    const binOf = a => { const n = a.d.length; return n <= 1 ? '1' : n <= 3 ? '2' : n <= 6 ? '4' : '7'; };
    colorInfo.duration = { classes: bins.map(([k, l], i) => ({ key: k, label: l, color: CFG.rampDuration[i] })), of: binOf };
    // country: top 9 + other
    const top = [...count(a => a.co)].sort((a, b) => b[1] - a[1]).slice(0, CFG.palette.length).map(x => x[0]);
    colorInfo.country = { classes: [...top.map((v, i) => ({ key: v, label: v, color: CFG.palette[i] })), { key: '__other', label: 'Other countries', color: CFG.otherColor }], of: a => (top.includes(a.co) ? a.co : '__other') };
    colorInfo.none = { classes: [{ key: 'all', label: 'Actions', color: CFG.singleColor }], of: () => 'all' };
    for (const m of Object.values(colorInfo)) m.map = new Map(m.classes.map(c => [c.key, c.color]));
  }
  const colorOf = a => { const m = colorInfo[S.cb]; return m.map.get(m.of(a)) || CFG.otherColor; };
  function restyle() {
    ALL.forEach(a => a._m.setStyle({ fillColor: colorOf(a) }));
    updateDots(); updateLegend();
  }

  /* ------------------------------------------------------------------ filtering */
  function match(a, skip) {
    if (skip !== 'q' && S.q && !a._s.includes(S.q)) return false;
    if (skip !== 'e' && S.e.size && !S.e.has(a.e)) return false;
    if (skip !== 'th' && S.th.size && !a.th.some(t => S.th.has(t))) return false;
    if (skip !== 'co' && S.co.size && !S.co.has(a.co)) return false;
    if (skip !== 'rg' && S.rg.size) {
      if (S.rgCountries.has(a.co) && !S.rg.has(a.co + ' - ' + a.rg)) return false;
    }
    if (skip !== 'd') {
      if (dateMode === 'chips') { if (S.d.size && !a.d.some(d => S.d.has(d))) return false; }
      else if ((S.df || S.dt) && !a.d.some(d => (!S.df || d >= S.df) && (!S.dt || d <= S.dt))) return false;
    }
    return true;
  }
  function applyFilters(opts = {}) {
    S.rgCountries = new Set([...S.rg].map(k => k.split(' - ')[0]));
    VIS = ALL.filter(a => match(a));
    cluster.clearLayers();
    cluster.addLayers(VIS.map(a => a._m));
    updateCounts(); updateLegend(); updateRegionVisibility();
    $('#shownCount').textContent = fmtN(VIS.length);
    $('#totalCount').textContent = 'of ' + fmtN(ALL.length) + ' actions shown';
    $('#bandCount').textContent = fmtN(VIS.length) + (VIS.length === ALL.length ? ' actions' : ' of ' + fmtN(ALL.length) + ' actions');
    if (!opts.noUrl) syncUrl();
  }

  /* ------------------------------------------------------------------ sidebar UI */
  function makeOpt(facetId, value, label, extraClass) {
    const row = document.createElement('label');
    row.className = 'opt' + (extraClass ? ' ' + extraClass : '');
    row.innerHTML = '<input type="checkbox"><i class="dot" hidden></i><span class="name" title="' + esc(label) + '">' + esc(label) + '</span><span class="n"></span>';
    const input = $('input', row);
    input.addEventListener('change', () => {
      const set = S[facetId];
      input.checked ? set.add(value) : set.delete(value);
      applyFilters();
    });
    return { row, input, dot: $('.dot', row), n: $('.n', row), value };
  }
  function buildFacet(id, values, getter, labelFn = v => v, parent) {
    const box = parent || $('#f-' + id);
    const F = { values, get: getter, opts: {} };
    values.forEach(v => {
      const o = makeOpt(id, v, labelFn(v));
      F.opts[v] = o; box.appendChild(o.row);
    });
    FACETS[id] = F;
    return F;
  }
  function buildSidebar() {
    // entity
    buildFacet('e', [...new Set(ALL.map(a => a.e))].sort((a, b) => a.localeCompare(b)), a => [a.e]);
    // themes in the site's 10R order
    const ths = [...new Set(ALL.flatMap(a => a.th))];
    ths.sort((a, b) => { const ia = CFG.themeOrder.indexOf(a), ib = CFG.themeOrder.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b); });
    buildFacet('th', ths, a => a.th);
    // countries
    buildFacet('co', [...new Set(ALL.map(a => a.co))].sort((a, b) => a.localeCompare(b)), a => [a.co]);
    // regions, grouped by country (shown only for selected countries)
    const byCountry = new Map();
    ALL.forEach(a => { if (a.rg) { if (!byCountry.has(a.co)) byCountry.set(a.co, new Set()); byCountry.get(a.co).add(a.rg); } });
    const rgBox = $('#f-rg'), F = { values: [], get: a => (a.rg ? [a.co + ' - ' + a.rg] : []), opts: {}, groups: {} };
    [...byCountry.keys()].sort().forEach(c => {
      const g = document.createElement('div'); g.hidden = true; g.innerHTML = '<div class="group-label">' + esc(c) + '</div>';
      [...byCountry.get(c)].sort((a, b) => (a === 'Other regions') - (b === 'Other regions') || a.localeCompare(b)).forEach(r => {
        const key = c + ' - ' + r, o = makeOpt('rg', key, r); F.opts[key] = o; F.values.push(key); g.appendChild(o.row);
      });
      rgBox.appendChild(g); F.groups[c] = g;
    });
    FACETS.rg = F;
    // dates
    buildDates();
    // colour select
    const sel = $('#colorBy');
    Object.entries(MODES).forEach(([k, m]) => sel.add(new Option(m.label, k)));
    sel.addEventListener('change', () => { S.cb = sel.value; restyle(); syncUrl(); });
    // collapsible facets
    $$('.facet-h').forEach(h => h.addEventListener('click', () => h.parentElement.classList.toggle('closed')));
  }
  function buildDates() {
    dateList = [...new Set(ALL.flatMap(a => a.d))].sort();
    const box = $('#f-d');
    if (dateList.length > CFG.maxDateChips) {
      dateMode = 'range';
      box.innerHTML = '<div class="range"><label>From<input type="date" id="dFrom" min="' + dateList[0] + '" max="' + dateList.at(-1) + '"></label><label>To<input type="date" id="dTo" min="' + dateList[0] + '" max="' + dateList.at(-1) + '"></label></div>';
      $('#dFrom').addEventListener('change', e => { S.df = e.target.value; applyFilters(); });
      $('#dTo').addEventListener('change', e => { S.dt = e.target.value; applyFilters(); });
      return;
    }
    dateMode = 'chips';
    const wrap = document.createElement('div'); wrap.className = 'chips';
    FACETS.d = { opts: {} };
    dateList.forEach(d => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.setAttribute('aria-pressed', 'false');
      b.innerHTML = '<small></small><b>' + dayShort(d) + '</b>';
      b.addEventListener('click', () => { S.d.has(d) ? S.d.delete(d) : S.d.add(d); applyFilters(); });
      FACETS.d.opts[d] = { btn: b, small: $('small', b), label: DOW[pd(d).getUTCDay()] };
      wrap.appendChild(b);
    });
    box.appendChild(wrap);
  }
  function syncControls() {
    $('#q').value = S.q;
    $('#colorBy').value = S.cb;
    for (const id of ['e', 'th', 'co', 'rg']) for (const [v, o] of Object.entries(FACETS[id].opts)) o.input.checked = S[id].has(v);
    if (dateMode === 'chips') for (const [d, o] of Object.entries(FACETS.d.opts)) o.btn.setAttribute('aria-pressed', S.d.has(d));
    else { $('#dFrom').value = S.df; $('#dTo').value = S.dt; }
    updateDots();
  }
  function updateCounts() {
    for (const id of ['e', 'th', 'co', 'rg']) {
      const F = FACETS[id], counts = {};
      for (const a of ALL) if (match(a, id)) for (const v of F.get(a)) counts[v] = (counts[v] || 0) + 1;
      for (const [v, o] of Object.entries(F.opts)) { const n = counts[v] || 0; o.n.textContent = fmtN(n); o.row.classList.toggle('zero', !n && !o.input.checked); }
    }
    if (dateMode === 'chips') {
      const counts = {};
      for (const a of ALL) if (match(a, 'd')) for (const d of a.d) counts[d] = (counts[d] || 0) + 1;
      for (const [d, o] of Object.entries(FACETS.d.opts)) { const n = counts[d] || 0; o.small.textContent = o.label + ' · ' + fmtN(n); o.btn.classList.toggle('zero', !n); }
    }
  }
  function updateRegionVisibility() {
    const F = FACETS.rg; let any = false;
    for (const [c, g] of Object.entries(F.groups)) { const on = S.co.has(c); g.hidden = !on; any = any || on; }
    $('#facet-rg').hidden = !any;
  }
  function updateDots() {
    const mode = colorInfo[S.cb];
    const facetFor = { entity: 'e', country: 'co' }[S.cb];
    for (const id of ['e', 'co']) {
      for (const [v, o] of Object.entries(FACETS[id].opts)) {
        const show = facetFor === id; o.dot.hidden = !show;
        if (show) o.dot.style.background = mode.map.get(S.cb === 'country' ? (mode.classes.some(c => c.key === v) ? v : '__other') : v) || CFG.otherColor;
      }
    }
  }

  /* ------------------------------------------------------------------ legend (map control) */
  function initLegend() {
    const Legend = L.Control.extend({
      onAdd() { legendEl = L.DomUtil.create('div', 'legend'); L.DomEvent.disableClickPropagation(legendEl); L.DomEvent.disableScrollPropagation(legendEl); return legendEl; },
    });
    new Legend({ position: 'bottomright' }).addTo(map);
  }
  function updateLegend() {
    if (!legendEl) return;
    const info = colorInfo[S.cb];
    if (S.cb === 'none') { legendEl.style.display = 'none'; return; }
    legendEl.style.display = '';
    const counts = new Map();
    VIS.forEach(a => { const k = info.of(a); counts.set(k, (counts.get(k) || 0) + 1); });
    legendEl.innerHTML = '<h4>' + esc(FACET_LABEL[S.cb] || MODES[S.cb].label) + '</h4>' + info.classes
      .filter(c => counts.get(c.key) || c.key !== '' && c.key !== '__other')
      .map(c => '<div class="row' + (counts.get(c.key) ? '' : ' zero') + '"><i class="dot" style="background:' + c.color + '"></i><span class="name">' + esc(c.label) + '</span><span class="n">' + fmtN(counts.get(c.key) || 0) + '</span></div>').join('');
  }

  /* ------------------------------------------------------------------ popups */
  function detailEl(a, backFn) {
    const el = document.createElement('div'); el.className = 'pop';
    const entColor = colorInfo.entity.map.get(a.e) || CFG.otherColor;
    const loc = [a.ad, [a.rg && a.rg !== 'Other regions' ? a.rg : '', a.co].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
    el.innerHTML =
      (backFn ? '<button type="button" class="pop-back">← Back to the list</button>' : '') +
      '<div class="pop-ent"><i class="dot" style="background:' + entColor + '"></i>' + esc(a.e) + '</div>' +
      '<h3 class="pop-title">' + esc(a.t) + '</h3>' +
      (a.th.length ? '<div class="pop-themes"><b>Action theme:</b> ' + a.th.map(esc).join(', ') + '</div>' : '') +
      '<div class="pop-box">' + ICON_PIN + '<span>' + esc(loc) + '</span></div>' +
      '<div class="pop-box">' + ICON_CAL + '<span>' + esc(fmtDates(a.d)) + '</span></div>' +
      (PRECISION_NOTE[a.pr] ? '<div class="pop-note">' + PRECISION_NOTE[a.pr] + '</div>' : '') +
      '<a class="pop-link" target="_blank" rel="noopener" href="' + esc(safeUrl(a.u)) + '">View the action on ewwr.eu →</a>';
    if (backFn) $('.pop-back', el).addEventListener('click', backFn);
    return el;
  }
  function openDetail(a, latlng) {
    closePopup();
    popup = L.popup({ maxWidth: 360, minWidth: 300, autoPanPadding: [40, 40], offset: [0, -4] }).setLatLng(latlng || [a.la, a.lo]).setContent(detailEl(a)).openOn(map);
  }
  function openList(markers, latlng) {
    closePopup();
    const items = markers.map(m => m._a).sort((x, y) => x.t.localeCompare(y.t));
    const build = () => {
      const el = document.createElement('div'); el.className = 'pop';
      el.innerHTML = '<h3 class="list-h">' + fmtN(items.length) + ' actions at this location</h3><p class="list-sub">Select one to see the details.</p>';
      items.forEach(a => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'list-item';
        b.innerHTML = '<i class="dot" style="background:' + colorOf(a) + '"></i><span class="t">' + esc(a.t) + '</span>';
        b.addEventListener('click', () => popup.setContent(detailEl(a, () => popup.setContent(build()))));
        el.appendChild(b);
      });
      return el;
    };
    popup = L.popup({ maxWidth: 360, minWidth: 300, autoPanPadding: [40, 40] }).setLatLng(latlng).setContent(build()).openOn(map);
  }
  const closePopup = () => { if (popup) { map.closePopup(popup); popup = null; } };

  /* ------------------------------------------------------------------ map */
  function initMap(view) {
    map = L.map('map', { preferCanvas: true, worldCopyJump: true, minZoom: 2, maxZoom: 19, zoomSnap: 0.5, zoomControl: false, attributionControl: true });
    L.control.zoom({ position: 'topright' }).addTo(map);
    const bases = {};
    for (const [name, b] of Object.entries(CFG.basemaps)) {
      bases[name] = L.layerGroup(b.layers.map((l, i) => L.tileLayer(l.url, { maxZoom: 19, maxNativeZoom: l.maxNativeZoom, attribution: i === 0 ? b.attr : '' })));
    }
    bases[Object.keys(bases)[0]].addTo(map);
    L.control.layers(bases, null, { position: 'topright', collapsed: true }).addTo(map);
    if (view) map.setView([view[0], view[1]], view[2]); else map.setView(CFG.home.center, CFG.home.zoom);
    cluster = L.markerClusterGroup({
      chunkedLoading: true, chunkInterval: 120, chunkDelay: 20, showCoverageOnHover: false, maxClusterRadius: 48,
      zoomToBoundsOnClick: false, spiderfyOnMaxZoom: false, removeOutsideVisibleBounds: true,
      iconCreateFunction: c => {
        const n = c.getChildCount(), size = n < 10 ? ['s', 38] : n < 100 ? ['m', 44] : ['l', 54];
        return L.divIcon({ html: '<div>' + (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : n) + '</div>', className: 'cl ' + size[0], iconSize: L.point(size[1], size[1]) });
      },
    });
    cluster.on('clusterclick', e => {
      const ms = e.layer.getAllChildMarkers(), b = e.layer.getBounds();
      const tiny = Math.abs(b.getNorth() - b.getSouth()) < 1e-4 && Math.abs(b.getEast() - b.getWest()) < 1e-4;
      if (tiny || map.getZoom() >= map.getMaxZoom() - 1) openList(ms, e.latlng);
      else e.layer.zoomToBounds({ padding: [50, 50] });
    });
    cluster.on('click', e => openDetail(e.layer._a, e.latlng));
    map.addLayer(cluster);
    initLegend();
    window.__ewwr = { map, cluster };   // handy for debugging / custom embeds
    map.on('moveend', syncUrl);
    new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('#map'));
  }
  function zoomToResults() {
    if (!VIS.length) return;
    map.fitBounds(L.latLngBounds(VIS.map(a => [a.la, a.lo])), { padding: [50, 50], maxZoom: 13 });
  }

  /* ------------------------------------------------------------------ boot */
  async function boot() {
    if (/(^|[?&#])embed=1/.test(location.search + '&' + location.hash)) document.body.classList.add('embed');
    const app = $('#app');
    if (innerWidth <= 760) app.classList.add('collapsed');
    app.classList.remove('collapsed-init');
    $('#toggle').addEventListener('click', () => {
      app.classList.toggle('collapsed');
      $('#toggle').setAttribute('aria-expanded', !app.classList.contains('collapsed'));
    });

    let data;
    try {
      const r = await fetch(CFG.dataUrl, { cache: 'no-cache' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      data = await r.json();
    } catch (err) {
      const box = $('#error'); box.hidden = false; $('#loading').hidden = true;
      box.innerHTML = location.protocol === 'file:'
        ? 'The data file cannot be loaded when the page is opened directly from disk.<br>Open it through a web server (for example GitHub Pages, or <code>python3 -m http.server</code> in this folder).'
        : 'The actions data could not be loaded (' + esc(err.message) + ').';
      return;
    }
    META = data.meta || {};
    ALL = data.actions;
    ALL.forEach(a => { a._s = norm([a.t, a.ci, a.ad, a.co, a.rg].join(' ')); a.d = a.d || []; a.th = a.th || []; });

    const view = stateFromHash();
    initMap(view);
    buildColorInfo();
    ALL.forEach(a => {
      const m = L.circleMarker([a.la, a.lo], { radius: 6.5, weight: 1.4, color: '#fff', opacity: 1, fillColor: colorOf(a), fillOpacity: 0.93 });
      m._a = a; a._m = m;
    });
    buildSidebar();
    syncControls();
    updateRegionVisibility();
    applyFilters({ noUrl: true });
    restyle();
    if (!view) { /* default: Europe-centred world view */ }

    $('#q').addEventListener('input', e => { clearTimeout(boot.t); boot.t = setTimeout(() => { S.q = norm(e.target.value.trim()); applyFilters(); }, 200); });
    $('#zoomResults').addEventListener('click', zoomToResults);
    $('#resetAll').addEventListener('click', () => {
      Object.assign(S, { q: '', df: '', dt: '' }); ['e', 'th', 'co', 'rg', 'd'].forEach(k => S[k].clear());
      syncControls(); applyFilters(); closePopup();
    });
    $('#shareView').addEventListener('click', async e => {
      const b = e.currentTarget, old = b.textContent;
      syncUrl(); await new Promise(r => setTimeout(r, 300));
      try { await navigator.clipboard.writeText(location.href); b.textContent = 'Link copied ✓'; }
      catch { window.prompt('Copy this link:', location.href); }
      setTimeout(() => (b.textContent = old), 1800);
    });
    addEventListener('hashchange', () => {
      const v = stateFromHash(); syncControls(); applyFilters({ noUrl: true }); restyle();
      if (v) map.setView([v[0], v[1]], v[2]);
    });

    // footer: data freshness + transparency about approximate locations
    const pr = META.precision || {}, approx = (pr.city || 0) + (pr.region || 0) + (pr.country || 0), parts = [];
    if (META.generated) parts.push('Data updated ' + esc(META.generated) + '.');
    if (META.pending) parts.push('Preview: the coordinates of ' + fmtN(META.pending) + ' actions are still being calculated and will appear after the next data update.');
    if (META.total_rows && META.total_rows - (META.pending || 0) > ALL.length) parts.push(fmtN(META.total_rows - (META.pending || 0) - ALL.length) + ' registered actions are not on the map because their address could not be located.');
    if (approx) parts.push(fmtN(approx) + ' actions are placed at the centre of their city (or region) because the exact address could not be matched; their popup says so.');
    $('#foot').innerHTML = parts.join(' ');
    $('#loading').hidden = true;
  }
  boot();
})();
