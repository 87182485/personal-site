// Reporting dashboard replica: dashboard-level filters, KPI tiles, an SVG chart with hover, and drill-down.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  if (!$('dashboard')) return;

  var DS = {
    sales: { name: 'Sales overview', metric: 'Revenue', unit: '$', base: 2300, seed: 1, bTitle: 'Revenue by deal source',
      kpis: [['Deals created', 42, 'n', 'sum'], ['Win rate', 27.4, '%', 'avg'], ['Revenue', 2300, '$', 'sum'], ['Avg. deal size', 5400, '$', 'avg']],
      breakdown: [['Organic search', 34], ['Referrals', 22], ['Email', 18], ['Paid social', 15], ['Direct', 11]] },
    marketing: { name: 'Marketing performance', metric: 'Sessions', unit: 'n', base: 4200, seed: 2, bTitle: 'Sessions by channel',
      kpis: [['Sessions', 4200, 'n', 'sum'], ['New contacts', 160, 'n', 'sum'], ['Conversion rate', 3.8, '%', 'avg'], ['MQLs', 38, 'n', 'sum']],
      breakdown: [['Organic search', 41], ['Social', 21], ['Email', 16], ['Paid search', 13], ['Referrals', 9]] },
    service: { name: 'Service desk', metric: 'Tickets closed', unit: 'n', base: 120, seed: 3, bTitle: 'Tickets by channel',
      kpis: [['Tickets opened', 128, 'n', 'sum'], ['Tickets closed', 120, 'n', 'sum'], ['First response', 2.4, 'h', 'avg'], ['CSAT', 91.2, '%', 'avg']],
      breakdown: [['Email', 38], ['Chat', 29], ['Phone', 18], ['Forms', 15]] }
  };
  var FILTERS = [
    ['owner', 'Owner', [['All owners', 1], ['East team', 0.38], ['West team', 0.34], ['Enterprise', 0.28]]],
    ['pipeline', 'Pipeline', [['All pipelines', 1], ['New business', 0.62], ['Renewals', 0.26], ['Partner', 0.12]]],
    ['region', 'Region', [['All regions', 1], ['North America', 0.55], ['EMEA', 0.3], ['APAC', 0.15]]],
    ['compare', 'Compare to', [['Previous period', 1], ['Same period last year', 1], ['No comparison', 1]]]
  ];
  var s = { board: 'sales', range: 30, kind: 'line', source: null, hover: null, f: { owner: 0, pipeline: 0, region: 0, compare: 0 }, open: null };

  function fmt(v, u) {
    if (u === '$') return v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + Math.round(v);
    if (u === '%') return v.toFixed(1) + '%';
    if (u === 'h') return v.toFixed(1) + ' h';
    return Math.round(v).toLocaleString('en-US');
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function set(patch) { Object.assign(s, patch); render(); }

  var model;
  function compute() {
    var d = DS[s.board], days = s.range;
    var src = d.breakdown.find(function (b) { return b[0] === s.source; });
    var factor = src ? src[1] / 100 : 1, shape = 0;
    FILTERS.slice(0, 3).forEach(function (F) { factor *= F[2][s.f[F[0]]][1]; shape += s.f[F[0]] * 0.9; });
    var seed = d.seed + shape, cmp = s.f.compare, showPrev = cmp !== 2, prevScale = cmp === 1 ? 0.72 : 0.88;
    var wig = function (i, k) { return Math.sin(i * 1.7 + k * 3.1 + seed) * 0.5 + Math.sin(i * 0.37 + seed * 2) * 0.5; };
    var n = Math.min(days, 30), per = days / n, cur = [], prev = [];
    for (var i = 0; i < n; i++) {
      var t = i / (n - 1);
      cur.push(d.base * per * factor * (1 + 0.16 * Math.sin(i * 0.8 + seed) + 0.09 * wig(i, days) + 0.25 * t));
      prev.push(d.base * per * factor * prevScale * (1 + 0.12 * Math.sin(i * 0.55 + seed + 1) + 0.08 * wig(i + 7, days) + 0.12 * t));
    }
    return { d: d, days: days, src: src, factor: factor, shape: shape, seed: seed, cmp: cmp, showPrev: showPrev, n: n, per: per, cur: cur, prev: prev };
  }

  var W = 800, L = 56, R = 792, T = 12, B = 252;
  function geom(m) {
    var max = Math.max.apply(null, m.cur.concat(m.showPrev ? m.prev : [0])) * 1.12;
    var step = (R - L) / m.n;
    return { max: max, step: step, X: function (i) { return L + step * (i + 0.5); }, Y: function (v) { return B - (v / max) * (B - T); } };
  }
  function dateOf(m, i) {
    var end = new Date();
    var dt = new Date(end); dt.setDate(end.getDate() - Math.round((m.n - 1 - i) * m.per));
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  function renderChart() {
    var m = model, g = geom(m), d = m.d, out = '';
    for (var k = 0; k <= 3; k++) {
      var v = g.max * k / 3, y = g.Y(v);
      out += '<line x1="56" x2="792" y1="' + y + '" y2="' + y + '" stroke="#262E38"/>';
      out += '<text x="48" y="' + (y + 4) + '" fill="#8A93A0" font-size="11" text-anchor="end" font-family="Inter, sans-serif">' + fmt(v, d.unit) + '</text>';
    }
    var every = Math.max(1, Math.ceil(m.n / 6));
    for (var i = 0; i < m.n; i += every) out += '<text x="' + g.X(i) + '" y="272" fill="#8A93A0" font-size="11" text-anchor="middle" font-family="Inter, sans-serif">' + dateOf(m, i) + '</text>';
    var line = function (arr) { return arr.map(function (v, i) { return (i ? 'L' : 'M') + g.X(i).toFixed(1) + ' ' + g.Y(v).toFixed(1); }).join(' '); };
    if (s.kind === 'bar') {
      var bw = Math.max(3, g.step * 0.62);
      m.cur.forEach(function (v, i) { out += '<rect x="' + (g.X(i) - bw / 2) + '" y="' + g.Y(v) + '" width="' + bw + '" height="' + (B - g.Y(v)) + '" rx="2" fill="' + (s.hover === i ? '#B8DDFF' : '#8EC9FF') + '"/>'; });
    }
    if (m.showPrev) out += '<path d="' + line(m.prev) + '" fill="none" stroke="#FFB454" stroke-width="2" stroke-dasharray="5 5"/>';
    if (s.kind === 'line') {
      var cp = line(m.cur);
      out += '<path d="' + cp + ' L' + g.X(m.n - 1).toFixed(1) + ' ' + B + ' L' + g.X(0).toFixed(1) + ' ' + B + ' Z" fill="#8EC9FF" fill-opacity="0.08"/>';
      out += '<path d="' + cp + '" fill="none" stroke="#8EC9FF" stroke-width="2.5" stroke-linejoin="round"/>';
    }
    var h = s.hover;
    if (h != null && h < m.n) {
      out += '<line x1="' + g.X(h) + '" x2="' + g.X(h) + '" y1="12" y2="252" stroke="#5A6674"/>';
      out += '<circle cx="' + g.X(h) + '" cy="' + g.Y(m.cur[h]) + '" r="5" fill="#0D1014" stroke="#8EC9FF" stroke-width="2.5"/>';
    }
    for (i = 0; i < m.n; i++) out += '<rect data-i="' + i + '" x="' + (L + g.step * i) + '" y="12" width="' + g.step + '" height="240" fill="transparent"/>';
    $('chart').innerHTML = out;

    var tip = $('tip');
    if (h != null && h < m.n) {
      tip.hidden = false;
      tip.style.left = (g.X(h) / W * 100) + '%';
      tip.style.transform = 'translateX(' + (h > m.n / 2 ? '-110%' : '10%') + ')';
      tip.innerHTML = '<small>' + dateOf(m, h) + '</small><b>' + fmt(m.cur[h], d.unit) + '</b>' + (m.showPrev ? '<em>' + (m.cmp === 1 ? 'last year ' : 'prev ') + fmt(m.prev[h], d.unit) + '</em>' : '');
    } else tip.hidden = true;
  }

  function render() {
    model = compute();
    var m = model, d = m.d, days = m.days;
    var active = FILTERS.slice(0, 3).filter(function (F) { return s.f[F[0]] !== 0; }).map(function (F) { return F[2][s.f[F[0]]][0]; });
    var parts = active.concat(m.src ? [m.src[0]] : []);
    $('dash-title').textContent = d.name + (m.src ? ' · ' + m.src[0] : '');
    $('dash-sub').textContent = 'Last ' + days + ' days · ' + (parts.length ? parts.join(' · ') : 'All data') + ' · Sample data';
    $('chart-title').textContent = d.metric + ' over time';
    $('break-title').textContent = d.bTitle;
    $('prev-legend').hidden = !m.showPrev;
    $('prev-label').textContent = m.cmp === 1 ? 'Last year' : 'Previous';

    $('boards').innerHTML = Object.keys(DS).map(function (k) { return '<button class="list-btn" data-board="' + k + '" aria-current="' + (k === s.board) + '">' + DS[k].name + '</button>'; }).join('');
    $('ranges').innerHTML = [7, 30, 90].map(function (r) { return '<button data-range="' + r + '" aria-pressed="' + (r === days) + '">' + r + 'D</button>'; }).join('');
    $('kinds').innerHTML = [['line', 'Line'], ['bar', 'Bar']].map(function (k) { return '<button data-kind="' + k[0] + '" aria-pressed="' + (k[0] === s.kind) + '">' + k[1] + '</button>'; }).join('');
    $('filters').innerHTML = FILTERS.map(function (F) {
      var key = F[0], open = s.open === key, val = F[2][s.f[key]][0];
      var html = '<div class="dd"><button data-dd="' + key + '" aria-expanded="' + open + '" aria-haspopup="listbox" class="' + (s.f[key] && key !== 'compare' ? 'on' : '') + '"><span>' + F[1] + ':</span> ' + esc(val) + ' <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 4l3 3 3-3"/></svg></button>';
      if (open) html += '<ul role="listbox" aria-label="' + F[1] + '">' + F[2].map(function (o, i) { return '<li><button role="option" data-opt="' + key + ':' + i + '" aria-selected="' + (i === s.f[key]) + '">' + esc(o[0]) + '</button></li>'; }).join('') + '</ul>';
      return html + '</div>';
    }).join('');
    $('reset').hidden = !(active.length || m.cmp);

    $('kpis').innerHTML = d.kpis.map(function (k, j) {
      var val = k[3] === 'sum' ? k[1] * days * m.factor : k[1] * (1 + 0.04 * Math.sin(days + j + m.shape));
      var ch = Math.round((Math.sin(days * 0.3 + j * 2.2 + m.seed) * 9 + (m.cmp === 1 ? 14 : 4)) * 10) / 10;
      var good = k[0] === 'First response' ? ch < 0 : ch >= 0;
      var delta = m.showPrev ? (ch >= 0 ? '▲ ' : '▼ ') + Math.abs(ch).toFixed(1) + (m.cmp === 1 ? '% vs last year' : '% vs prev.') : '—';
      return '<div class="tile kpi"><div class="k">' + k[0] + '</div><div class="v">' + fmt(val, k[2]) + '</div><div class="d ' + (!m.showPrev ? 'faint' : good ? 'up' : 'down') + '">' + delta + '</div></div>';
    }).join('');

    $('breakdown').innerHTML = d.breakdown.map(function (b) {
      var on = s.source === b[0], dim = m.src && !on;
      return '<button class="bar-btn" data-source="' + esc(b[0]) + '" aria-pressed="' + on + '"><span class="row"><span>' + esc(b[0]) + '</span><span>' + b[1] + '%</span></span><span class="track"><span class="fill" style="display:block;width:' + (b[1] / d.breakdown[0][1] * 100) + '%;' + (dim ? 'background:#3A4452' : '') + '"></span></span></button>';
    }).join('');
    $('clear-source').hidden = !m.src;
    renderChart();
  }

  var root = $('dashboard');
  root.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.dataset.board) set({ board: b.dataset.board, source: null, hover: null });
    else if (b.dataset.range) set({ range: +b.dataset.range, hover: null });
    else if (b.dataset.kind) set({ kind: b.dataset.kind });
    else if (b.dataset.dd) set({ open: s.open === b.dataset.dd ? null : b.dataset.dd });
    else if (b.dataset.opt) { var p = b.dataset.opt.split(':'), f = Object.assign({}, s.f); f[p[0]] = +p[1]; set({ f: f, open: null, hover: null }); }
    else if (b.dataset.source) set({ source: s.source === b.dataset.source ? null : b.dataset.source, hover: null });
    else if (b.id === 'reset') set({ f: { owner: 0, pipeline: 0, region: 0, compare: 0 }, open: null });
    else if (b.id === 'clear-source') set({ source: null });
  });
  document.addEventListener('click', function (e) { if (s.open && !e.target.closest('.dd')) set({ open: null }); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && s.open) set({ open: null }); });
  $('chart').addEventListener('mousemove', function (e) {
    var r = e.target.closest('rect[data-i]');
    if (r && +r.dataset.i !== s.hover) { s.hover = +r.dataset.i; renderChart(); }
  });
  $('chart').addEventListener('mouseleave', function () { s.hover = null; renderChart(); });
  render();
})();
