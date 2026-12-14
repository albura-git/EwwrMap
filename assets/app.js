/* EWWR actions map – static front-end (Leaflet + markercluster, no build step, no API keys).
 *
 * Data: data/data.json, built by scripts/build_data.py. Each action has:
 *   i id · t title · e entity type · th [action themes] · ws [waste streams, optional] · co country · rg region · ci city
 *   ad address line · d [ISO dates] · u link to the action page · la/lo coordinates · pr precision (address|street|city|region|country)
 *
 * Where to change things:
 *   CFG     colours, base maps, start view      MODES   the ways of colouring the points
 *   FILTER_IDS + buildSidebar()  the filters in the left column (a new filter also needs its <section> in index.html)
 */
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
    /* One colour per R, in the order of the waste hierarchy (Refuse = top priority). */
    themeColors: {
      'Refuse': '#C0392B', 'Rethink': '#E0661E', 'Reduce': '#E3B31E', 'Reuse': '#8CBF3F', 'Repair': '#2E8B3E',
      'Refurbish': '#1FA3A3', 'Remanufacture': '#2F7DB8', 'Repurpose': '#3E4762', 'Recycle': '#7A5CB0', 'Rot': '#8C6D3F', 'Clean up': '#C2457F',
    },
    /* Colour of each waste stream (names as in the export). A stream not listed here gets a colour from CFG.palette. */
    wasteColors: {
      'Food waste': '#8CBF3F', 'Garden waste': '#2E8B3E', 'Paper': '#8C6D3F', 'Plastic': '#2F7DB8', 'Packaging waste': '#1FA3A3',
      'Glass': '#7CC8E8', 'Textiles and Footwear': '#7A5CB0', 'Electrical and electronic equipment': '#E0661E', 'Batteries': '#E3B31E',
      'Hazardous waste': '#C0392B', 'Furniture and bulky waste': '#A0446E', 'Toys and Leisure': '#E87AA7',
      'Hygiene & personal care': '#3E4762', 'Construction and demolition waste': '#5E6B73', 'Residual waste': '#2B2B2B',
    },
    /* An action with several waste streams takes the colour of ONE of them: by default the least common one among the
       actions (so minority streams stay visible), "Other" always last. Names listed here win over that rule, in this order. */
    wastePriority: [],
    otherColor: '#9AA19A',
    noDataColor: '#D3D8D3',
    singleColor: '#418236',
    rampDates: ['#3E4762', '#2A9DB8', '#6BAA3F', '#E3B31E', '#D4552B'],
    rampDuration: ['#CFE3A8', '#8DBF5A', '#418236', '#27481F'],
    maxDateChips: 31,
  };
  /* Colour modes offered in "Map settings". Add a new entry here to add a new way of colouring the points. */
  const MODES = {
    entity:   { label: 'Entity type' },
    theme:    { label: 'Action theme (R)' },
    ws:       { label: 'Waste streams' },          // offered only when the data has waste streams
    start:    { label: 'Date (first day of the action)' },
    duration: { label: 'Duration of the action' },
    none:     { label: 'Single colour' },
  };
  const FACET_LABEL = { entity: 'Entity type', theme: 'Action theme (R)', ws: 'Waste streams', start: 'First day', duration: 'Duration' };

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
  /* Facets that work as lists of checkboxes (id -> state key). 'ws' (waste streams) only appears when the data contains it. */
  const FILTER_IDS = ['e', 'th', 'ws', 'co', 'rg'];
  const S = { q: '', e: new Set(), th: new Set(), ws: new Set(), co: new Set(), rg: new Set(), d: new Set(), df: '', dt: '', cb: 'entity', cl: true, rgCountries: new Set() };
  let ALL = [], VIS = [], META = {}, map, cluster, flat, zoomCtl, legendEl, legendOpen = true, dateMode = 'chips', colorInfo = {}, dateList = [];
  let popup = null;
  const FACETS = {};            // facet id -> {values:[...], opts:{value:{row,n,input,dot}}, get:a=>[...]}

  /* ------------------------------------------------------------------ url <-> state */
  const readHash = () => new URLSearchParams(location.hash.slice(1));
  const setList = (p, k) => (p.get(k) ? new Set(p.get(k).split('|').filter(Boolean)) : new Set());
  function stateFromHash() {
    const p = readHash();
    S.q = p.get('q') || '';
    FILTER_IDS.concat('d').forEach(k => { S[k] = setList(p, k); });
    S.df = p.get('df') || ''; S.dt = p.get('dt') || '';
    S.cb = MODES[p.get('cb')] ? p.get('cb') : 'entity';
    S.cl = p.get('cl') !== '0';
    const v = (p.get('v') || '').split(',').map(Number);
    return v.length === 3 && v.every(Number.isFinite) ? v : null;
  }
  let urlTimer;
  function syncUrl() {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      const p = new URLSearchParams();
      if (S.q) p.set('q', S.q);
      for (const k of FILTER_IDS.concat('d')) if (S[k].size) p.set(k, [...S[k]].join('|'));
      if (S.df) p.set('df', S.df); if (S.dt) p.set('dt', S.dt);
      if (S.cb !== 'entity') p.set('cb', S.cb);
      if (!S.cl) p.set('cl', '0');
      if (map) { const c = map.getCenter(); p.set('v', [c.lat.toFixed(3), c.lng.toFixed(3), map.getZoom()].join(',')); }
      const h = p.toString();
      history.replaceState(null, '', location.pathname + location.search + (h ? '#' + h : ''));
    }, 250);
  }

  /* ------------------------------------------------------------------ colour modes */
  function buildColorInfo() {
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
    // action theme: the "main R" of an action = the highest-priority R among its themes (order of CFG.themeOrder)
    const present = new Set(ALL.flatMap(a => a.th));
    const known = CFG.themeOrder.filter(t => present.has(t));
    const extra = [...present].filter(t => !CFG.themeOrder.includes(t)).sort();
    colorInfo.theme = {
      note: 'Actions with several themes take the colour of their highest-priority R, from Refuse down to Clean up.',
      classes: [...known.map(t => ({ key: t, label: t, color: CFG.themeColors[t] || CFG.otherColor })),
                ...extra.map((t, i) => ({ key: t, label: t, color: CFG.palette[i % CFG.palette.length] })),
                { key: '__none', label: 'No theme', color: CFG.otherColor }],
      of: a => { for (const t of CFG.themeOrder) if (a.th.includes(t)) return t; return a.th[0] || '__none'; },
    };
    // waste streams (optional): see CFG.wastePriority. While a waste-stream filter is on, the selected streams win,
    // so "Textiles + Glass" shows which action is which.
    const wsFreq = new Map();
    ALL.forEach(a => a.ws.forEach(w => wsFreq.set(w, (wsFreq.get(w) || 0) + 1)));
    if (wsFreq.size) {
      const names = [...wsFreq.keys()].sort((a, b) => (a === 'Other') - (b === 'Other') || a.localeCompare(b));
      const rank = w => (w === 'Other' ? 1e9 : CFG.wastePriority.includes(w) ? CFG.wastePriority.indexOf(w) - 1e6 : wsFreq.get(w));
      const unknown = names.filter(w => w !== 'Other' && !CFG.wasteColors[w]);
      colorInfo.ws = {
        note: 'Actions with several waste streams take the colour of the least common one (or of the one you select in the filter).',
        classes: [...names.map(w => ({ key: w, label: w, color: w === 'Other' ? CFG.otherColor : CFG.wasteColors[w] || CFG.palette[unknown.indexOf(w) % CFG.palette.length] })),
                  { key: '__none', label: 'Not specified', color: CFG.noDataColor }],
        of: a => {
          if (!a.ws.length) return '__none';
          const picked = S.ws.size ? a.ws.filter(w => S.ws.has(w)) : [];
          return (picked.length ? picked : a.ws).reduce((best, w) => (rank(w) < rank(best) || (rank(w) === rank(best) && w < best) ? w : best));
        },
      };
    }
    colorInfo.none = { classes: [{ key: 'all', label: 'Actions', color: CFG.singleColor }], of: () => 'all' };
    for (const m of Object.values(colorInfo)) m.map = new Map(m.classes.map(c => [c.key, c.color]));
  }
  const curMode = () => colorInfo[S.cb] || colorInfo.entity;     // falls back when a link asks for a mode the data cannot offer
  const colorOf = a => { const m = curMode(); return m.map.get(m.of(a)) || CFG.otherColor; };
  function restyle() {
    if (!colorInfo[S.cb]) S.cb = 'entity';
    ALL.forEach(a => a._m.setStyle({ fillColor: colorOf(a) }));
    if (!S.cl && VIS.length) layoutFlat();
    updateDots(); updateLegend();
  }

  /* ------------------------------------------------------------------ filtering */
  function match(a, skip) {
    if (skip !== 'q' && S.q && !a._s.includes(S.q)) return false;
    if (skip !== 'e' && S.e.size && !S.e.has(a.e)) return false;
    if (skip !== 'th' && S.th.size && !a.th.some(t => S.th.has(t))) return false;
    if (skip !== 'ws' && S.ws.size && !a.ws.some(t => S.ws.has(t))) return false;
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
  const hasFilters = () => !!(S.q || S.df || S.dt || FILTER_IDS.concat('d').some(k => S[k].size));
  function applyFilters(opts = {}) {
    S.rgCountries = new Set([...S.rg].map(k => k.split(' - ')[0]));
    VIS = ALL.filter(a => match(a));
    if (S.cb === 'ws') ALL.forEach(a => a._m.setStyle({ fillColor: colorOf(a) }));   // the colour depends on the selected waste streams
    renderPoints();
    updateCounts(); updateLegend(); updateRegionVisibility();
    $('#bandCount').textContent = fmtN(VIS.length) + (VIS.length === ALL.length ? ' actions' : ' of ' + fmtN(ALL.length) + ' actions');
    if (zoomCtl) zoomCtl.hidden = !hasFilters();
    $('#resetAll').disabled = !hasFilters();
    if (!opts.noUrl) syncUrl();
  }

  /* Draw the visible actions, either clustered or one by one. */
  function renderPoints() {
    if (S.cl) {
      if (map.hasLayer(flat)) map.removeLayer(flat);
      flat.clearLayers();
      VIS.forEach(a => a._m.setLatLng([a.la, a.lo]));
      cluster.clearLayers();
      cluster.addLayers(VIS.map(a => a._m));
      if (!map.hasLayer(cluster)) map.addLayer(cluster);
    } else {
      if (map.hasLayer(cluster)) map.removeLayer(cluster);
      cluster.clearLayers();
      flat.clearLayers();
      layoutFlat();
      VIS.forEach(a => flat.addLayer(a._m));
      if (!map.hasLayer(flat)) map.addLayer(flat);
    }
  }
  /* Without clustering, actions that share the same coordinates would sit exactly on top of each other.
     They are spread on a "sunflower" spiral (fixed pixel spacing, centred on the real position) so every colour stays visible. */
  function layoutFlat() {
    const z = map.getZoom(), groups = new Map();
    VIS.forEach(a => { const k = a.la + ',' + a.lo; (groups.get(k) || groups.set(k, []).get(k)).push(a); });
    const classKey = curMode().of;
    groups.forEach(list => {
      if (list.length === 1) { list[0]._m.setLatLng([list[0].la, list[0].lo]); return; }
      list.sort((x, y) => String(classKey(x)).localeCompare(String(classKey(y))) || x.t.localeCompare(y.t));
      const c = map.project([list[0].la, list[0].lo], z), step = 8.2, golden = 2.399963;
      list.forEach((a, i) => {
        const r = step * Math.sqrt(i + 0.5), th = i * golden;
        a._m.setLatLng(map.unproject(L.point(c.x + r * Math.cos(th), c.y + r * Math.sin(th)), z));
      });
    });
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
    // waste streams (optional column of the export): the facet stays hidden when no action has any
    const wss = [...new Set(ALL.flatMap(a => a.ws))].sort((a, b) => (a === 'Other') - (b === 'Other') || a.localeCompare(b));
    if (wss.length) { buildFacet('ws', wss, a => a.ws); $('#facet-ws').hidden = false; }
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
    Object.entries(MODES).filter(([k]) => colorInfo[k]).forEach(([k, m]) => sel.add(new Option(m.label, k)));
    sel.addEventListener('change', () => { S.cb = sel.value; legendOpen = true; restyle(); syncUrl(); });
    // collapsible facets
    $$('.facet-h').forEach(h => {
      const box = h.parentElement, toggle = () => { box.classList.toggle('closed'); h.setAttribute('aria-expanded', String(!box.classList.contains('closed'))); };
      h.setAttribute('role', 'button'); h.tabIndex = 0; h.setAttribute('aria-expanded', 'true');
      h.addEventListener('click', toggle);
      h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    });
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
    $('#colorBy').value = colorInfo[S.cb] ? S.cb : 'entity';
    $('#clusterToggle').checked = S.cl;
    for (const id of FILTER_IDS) if (FACETS[id]) for (const [v, o] of Object.entries(FACETS[id].opts)) o.input.checked = S[id].has(v);
    if (dateMode === 'chips') for (const [d, o] of Object.entries(FACETS.d.opts)) o.btn.setAttribute('aria-pressed', S.d.has(d));
    else { $('#dFrom').value = S.df; $('#dTo').value = S.dt; }
    updateDots();
  }
  function updateCounts() {
    for (const id of FILTER_IDS) {
      const F = FACETS[id], counts = {};
      if (!F) continue;
      for (const a of ALL) if (match(a, id)) for (const v of F.get(a)) counts[v] = (counts[v] || 0) + 1;
      for (const [v, o] of Object.entries(F.opts)) { const n = counts[v] || 0; o.n.textContent = fmtN(n); o.row.classList.toggle('zero', !n && !o.input.checked); }
    }
    if (dateMode === 'chips') {
      for (const [d, o] of Object.entries(FACETS.d.opts)) o.btn.setAttribute('aria-pressed', S.d.has(d));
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
    const mode = curMode();
    const facetFor = { entity: 'e', theme: 'th', ws: 'ws' }[S.cb];
    for (const id of ['e', 'th', 'ws']) {
      if (!FACETS[id]) continue;
      for (const [v, o] of Object.entries(FACETS[id].opts)) {
        const show = facetFor === id; o.dot.hidden = !show;
        if (show) o.dot.style.background = mode.map.get(v) || CFG.otherColor;
      }
    }
  }

  /* ------------------------------------------------------------------ legend (map control) */
  function initLegend() {
    const Legend = L.Control.extend({
      onAdd() {
        legendEl = L.DomUtil.create('div', 'legend'); L.DomEvent.disableClickPropagation(legendEl); L.DomEvent.disableScrollPropagation(legendEl);
        const toggle = () => { legendOpen = !legendOpen; legendEl.classList.toggle('closed', !legendOpen); const h = legendEl.querySelector('.lg-h'); if (h) h.setAttribute('aria-expanded', String(legendOpen)); };
        legendEl.addEventListener('click', e => { if (e.target.closest('.lg-h')) toggle(); });
        legendEl.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.lg-h')) { e.preventDefault(); toggle(); } });
        return legendEl;
      },
    });
    new Legend({ position: 'bottomright' }).addTo(map);
  }
  function updateLegend() {
    if (!legendEl) return;
    const info = curMode();
    if (S.cb === 'none') { legendEl.style.display = 'none'; return; }
    legendEl.style.display = '';
    const counts = new Map();
    VIS.forEach(a => { const k = info.of(a); counts.set(k, (counts.get(k) || 0) + 1); });
    legendEl.classList.toggle('closed', !legendOpen);
    legendEl.innerHTML = '<div class="lg-h" role="button" tabindex="0" aria-expanded="' + legendOpen + '" title="Show / hide the legend"><h4>' + esc(FACET_LABEL[S.cb] || MODES[S.cb].label) + '</h4><span class="caret"></span></div>'
      + '<div class="lg-b">' + (info.note ? '<p class="sub">' + esc(info.note) + '</p>' : '') + info.classes
      .filter(c => counts.get(c.key) || (c.key !== '' && !c.key.startsWith('__')))
      .map(c => '<div class="row' + (counts.get(c.key) ? '' : ' zero') + '"><i class="dot" style="background:' + c.color + '"></i><span class="name">' + esc(c.label) + '</span><span class="n">' + fmtN(counts.get(c.key) || 0) + '</span></div>').join('') + '</div>';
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
      (a.ws.length ? '<div class="pop-themes"><b>Waste streams:</b> ' + a.ws.map(esc).join(', ') + '</div>' : '') +
      '<div class="pop-box">' + ICON_PIN + '<span>' + esc(loc) + '</span></div>' +
      '<div class="pop-box">' + ICON_CAL + '<span>' + esc(fmtDates(a.d)) + '</span></div>' +
      (PRECISION_NOTE[a.pr] ? '<div class="pop-note">' + PRECISION_NOTE[a.pr] + '</div>' : '') +
      '<a class="pop-link" target="_blank" rel="noopener" href="' + esc(safeUrl(a.u)) + '">View the action on ewwr.eu →</a>';
    if (backFn) $('.pop-back', el).addEventListener('click', ev => { L.DomEvent.stopPropagation(ev); backFn(); });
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
        b.addEventListener('click', ev => {
          // the clicked button is removed from the page by setContent: without stopPropagation the map would
          // treat the click as a click on the map and close the popup straight away
          L.DomEvent.stopPropagation(ev);
          popup.setContent(detailEl(a, () => popup.setContent(build())));
        });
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
    const layersCtl = L.control.layers(bases, null, { position: 'topright', collapsed: true });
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
    flat = L.layerGroup();
    initZoomResults();
    layersCtl.addTo(map);
    initLegend();
    window.__ewwr = { map, cluster, get flat() { return flat; } };   // handy for debugging / custom embeds
    map.on('moveend', syncUrl);
    map.on('zoomend', () => { if (!S.cl && VIS.length) layoutFlat(); });
    new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('#map'));
  }
  function initZoomResults() {
    const Ctl = L.Control.extend({
      onAdd() {
        const box = L.DomUtil.create('div', 'leaflet-bar zr'); box.hidden = true;
        const a = L.DomUtil.create('a', '', box);
        a.href = '#'; a.setAttribute('role', 'button'); a.title = 'Zoom to the filtered results'; a.setAttribute('aria-label', 'Zoom to the filtered results');
        a.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></svg>';
        L.DomEvent.disableClickPropagation(box);
        L.DomEvent.on(a, 'click', e => { L.DomEvent.preventDefault(e); zoomToResults(); });
        zoomCtl = box;
        return box;
      },
    });
    new Ctl({ position: 'topright' }).addTo(map);
  }
  /* Fit the map to the filtered actions. The controls that float over the map (the "Filters" button on the left,
     zoom buttons on the right, the open legend at the bottom) are taken into account, so no point ends up hidden under them. */
  function zoomToResults() {
    if (!VIS.length) return;
    const size = map.getSize(), narrow = size.x < 600;
    const legendH = legendEl && legendEl.style.display !== 'none' && !legendEl.classList.contains('closed') ? legendEl.offsetHeight : 28;
    const cap = (v, max) => Math.max(0, Math.min(v, max));
    map.fitBounds(L.latLngBounds(VIS.map(a => [a.la, a.lo])), {
      paddingTopLeft: L.point(cap(narrow ? 24 : 40, size.x / 4), cap(narrow ? 64 : 40, size.y / 4)),
      paddingBottomRight: L.point(cap(64, size.x / 4), cap((narrow ? legendH : 0) + 36, size.y / 3)),
      maxZoom: 13,
    });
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
      showError(location.protocol === 'file:'
        ? 'The data file cannot be loaded when the page is opened directly from disk.<br>Open it through a web server (for example GitHub Pages, or <code>python3 -m http.server</code> in this folder).'
        : 'The actions data could not be loaded (' + esc(err.message) + ').');
      return;
    }
    try {
      start(data);
    } catch (err) {          // never leave the visitor in front of an endless "Loading …"
      console.error(err);
      showError('Something went wrong while building the map (' + esc(err.message) + '). Please reload the page.');
    }
  }
  function showError(html) {
    const box = $('#error'); box.hidden = false; box.innerHTML = html; $('#loading').hidden = true;
  }

  function start(data) {
    META = data.meta || {};
    // tidy the data once, so the rest of the code can rely on it: valid coordinates, no missing lists, sorted unique dates
    ALL = (data.actions || []).filter(a => Number.isFinite(a.la) && Number.isFinite(a.lo));
    ALL.forEach(a => {
      a.e = a.e || 'Not specified'; a.co = a.co || 'Not specified'; a.t = a.t || '(untitled action)';
      a.th = a.th || []; a.ws = a.ws || []; a.d = [...new Set(a.d || [])].sort();
      a._s = norm([a.t, a.ci, a.ad, a.co, a.rg].join(' '));     // text searched by the search box
    });
    if (!ALL.length) { showError('There are no actions to show yet.'); return; }

    const view = stateFromHash();
    initMap(view);
    buildColorInfo();
    if (!colorInfo[S.cb]) S.cb = 'entity';      // e.g. a shared link asks for waste streams but this export has none
    ALL.forEach(a => {
      const m = L.circleMarker([a.la, a.lo], { radius: 6.5, weight: 1.4, color: '#fff', opacity: 1, fillColor: colorOf(a), fillOpacity: 0.93 });
      m._a = a; a._m = m;
      m.on('click', () => openDetail(a, m.getLatLng()));
      m.bindTooltip(esc(a.t), { direction: 'top', offset: [0, -6], className: 'tip' });
    });
    buildSidebar();
    syncControls();
    updateRegionVisibility();
    applyFilters({ noUrl: true });
    restyle();

    // search box: wait for a pause in typing before filtering
    let searchTimer;
    $('#q').addEventListener('input', e => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { S.q = norm(e.target.value.trim()); applyFilters(); }, 200); });
    // the "Reset filters" bar gets a shadow while the filters scroll underneath it
    const sideScroll = $('.side-scroll');
    sideScroll.addEventListener('scroll', () => $('.reset-bar').classList.toggle('scrolled', sideScroll.scrollTop > 4), { passive: true });
    $('#clusterToggle').addEventListener('change', e => { S.cl = e.target.checked; closePopup(); applyFilters(); });
    $('#resetAll').addEventListener('click', () => {
      Object.assign(S, { q: '', df: '', dt: '' }); FILTER_IDS.concat('d').forEach(k => S[k].clear());
      syncControls(); applyFilters(); closePopup();
    });
    $('#shareView').addEventListener('click', async () => {
      const lbl = $('#shareLbl'), btn = $('#shareView'), old = 'Share this view';
      syncUrl(); await new Promise(r => setTimeout(r, 300));     // let the address bar catch up with the current view
      try { await navigator.clipboard.writeText(location.href); lbl.textContent = 'Link copied ✓'; btn.classList.add('done'); }
      catch { window.prompt('Copy this link:', location.href); }  // clipboard blocked (e.g. inside some iframes)
      setTimeout(() => { lbl.textContent = old; btn.classList.remove('done'); }, 1800);
    });
    // back/forward buttons or a pasted link with a different hash
    addEventListener('hashchange', () => {
      const v = stateFromHash(); syncControls(); applyFilters({ noUrl: true }); restyle();
      if (v) map.setView([v[0], v[1]], v[2]);
    });

    // footer: data freshness + transparency about approximate locations
    const pr = META.precision || {}, approx = (pr.city || 0) + (pr.region || 0) + (pr.country || 0), parts = [];
    if (META.generated) parts.push('Data updated ' + esc(META.generated) + '.');
    if (META.pending) parts.push('Preview: the coordinates of ' + fmtN(META.pending) + ' actions are still being calculated and will appear after the next data update.');
    const notOnMap = (META.total_rows || 0) - (META.pending || 0) - ALL.length;
    if (notOnMap > 0) parts.push(fmtN(notOnMap) + ' registered actions are not on the map because their address could not be located.');
    if (approx) parts.push(fmtN(approx) + ' actions are placed at the centre of their city (or region) because the exact address could not be matched; their popup says so.');
    $('#foot').innerHTML = parts.join(' ');
    $('#loading').hidden = true;
  }
  boot();
})();
