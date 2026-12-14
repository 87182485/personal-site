// Agentic reporting replica: a chat turns a request into agent steps, MCP tool calls,
// backend API calls, and finally a self-contained HTML report rendered in a sandboxed iframe.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var DELAY = reduce ? 0 : 560;

  function rnd(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function money(v) { return v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : '$' + Math.round(v / 1e3) + 'K'; }
  function num(v) { return Math.round(v).toLocaleString('en-US'); }
  function sum(a) { return a.reduce(function (s, x) { return s + x; }, 0); }

  // last 8 weeks, Monday-based labels
  var WEEKS = (function () {
    var d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    var out = [];
    for (var i = 7; i >= 0; i--) { var w = new Date(d.getTime() - i * 7 * 864e5); out.push(w.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })); }
    return out;
  })();

  // ---------- HTML artifact building blocks (what the renderer emits) ----------
  var CSS = 'body{margin:0;padding:22px;background:#0f1318;color:#e8eaed;font:14px/1.5 Inter,system-ui,sans-serif}' +
    'h1{margin:0;font-size:20px;font-weight:600}.sub{color:#8a93a0;font-size:12px;margin:2px 0 16px}' +
    '.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-bottom:12px}' +
    '.kpi{background:#18202a;border:1px solid #222831;border-radius:10px;padding:10px 12px}.kpi span{display:block;color:#8a93a0;font-size:11px}' +
    '.kpi b{font-size:20px;font-weight:600}.kpi i{display:block;font-style:normal;font-size:11px}.up{color:#6fd6c2}.down{color:#f4a3b8}' +
    '.card{background:#141920;border:1px solid #222831;border-radius:10px;padding:12px 14px;margin-bottom:12px;min-width:0}' +
    '.card h2{margin:0 0 8px;font-size:13px;font-weight:600;color:#c9cfd6}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}' +
    '.grid .card{margin-bottom:0}.grid{margin-bottom:12px}' +
    '.bar{display:flex;align-items:center;gap:8px;font-size:12px;margin:6px 0}.bar span{width:104px;color:#a9b1bc;flex:none}' +
    '.bar div{height:12px;border-radius:3px;min-width:2px}.bar em{font-style:normal;color:#c9cfd6}' +
    'table{width:100%;border-collapse:collapse;font-size:12px}th,td{text-align:left;padding:6px 4px;border-bottom:1px solid #222831}' +
    'th{color:#8a93a0;font-weight:500}.n{text-align:right}' +
    '.note{border-left:3px solid #d3b3ff;background:#1d1826;padding:8px 12px;border-radius:6px;font-size:13px;margin-bottom:12px}' +
    '.filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px;font-size:12px;color:#8a93a0}' +
    'select{background:#18202a;color:#e8eaed;border:1px solid #2a313b;border-radius:8px;padding:6px 8px;font:inherit;font-size:12px}' +
    'svg text{fill:#8a93a0;font-size:10px}';

  function doc(title, sub, body, script) {
    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>' + esc(title) + '</title>\n<style>' + CSS + '</style>\n</head>\n<body>\n' +
      '<h1>' + esc(title) + '</h1>\n<div class="sub">' + esc(sub) + '</div>\n' + body + (script ? '\n<script>\n' + script + '\n</scr' + 'ipt>' : '') + '\n</body>\n</html>';
  }
  function kpis(list) {
    return '<div class="kpis">' + list.map(function (k) {
      return '<div class="kpi"><span>' + esc(k[0]) + '</span><b>' + esc(k[1]) + '</b>' + (k[2] ? '<i class="' + (k[3] ? 'up' : 'down') + '">' + esc(k[2]) + '</i>' : '') + '</div>';
    }).join('') + '</div>\n';
  }
  function card(title, inner) { return '<div class="card"><h2>' + esc(title) + '</h2>' + inner + '</div>\n'; }
  function line(labels, series, fmt) {
    var W = 600, H = 190, L = 44, R = 10, T = 10, B = 24;
    var all = []; series.forEach(function (s) { all = all.concat(s.v); });
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo) * 0.15 || 1; lo -= pad; hi += pad;
    var x = function (i) { return L + i * (W - L - R) / (labels.length - 1); };
    var y = function (v) { return T + (hi - v) / (hi - lo) * (H - T - B); };
    var g = '';
    for (var k = 0; k <= 3; k++) { var v = lo + (hi - lo) * k / 3; g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" stroke="#222831"/><text x="' + (L - 6) + '" y="' + (y(v) + 3).toFixed(1) + '" text-anchor="end">' + esc(fmt(v)) + '</text>'; }
    labels.forEach(function (l, i) { if (i % 2 === 1 || i === labels.length - 1) g += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(l) + '</text>'; });
    series.forEach(function (s) {
      g += '<path d="' + s.v.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join('') + '" fill="none" stroke="' + s.c + '" stroke-width="2.5"' + (s.dash ? ' stroke-dasharray="5 4"' : '') + '/>';
      s.v.forEach(function (v, i) { g += '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="3" fill="' + s.c + '"/>'; });
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img">' + g + '</svg>';
  }
  function bars(items, color, fmt) {
    var max = Math.max.apply(null, items.map(function (i) { return Math.abs(i[1]); }));
    return items.map(function (i) {
      return '<div class="bar"><span>' + esc(i[0]) + '</span><div style="width:' + (Math.abs(i[1]) / max * 60).toFixed(1) + '%;background:' + (i[2] || color) + '"></div><em>' + esc(fmt(i[1])) + '</em></div>';
    }).join('');
  }
  function table(head, rows) {
    return '<table><tr>' + head.map(function (h, i) { return '<th' + (i ? ' class="n"' : '') + '>' + esc(h) + '</th>'; }).join('') + '</tr>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return '<td' + (i ? ' class="n"' : '') + '>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  }

  // ---------- sample data ----------
  var R = rnd(11);
  var PIPE = WEEKS.map(function (_, i) { return 170e3 + i * 9e3 + R() * 40e3; });
  var DEALS = WEEKS.map(function () { return Math.round(22 + R() * 14); });
  var STAGES = [['Appointment', 0.34], ['Qualified', 0.26], ['Presentation', 0.2], ['Decision', 0.12], ['Contract sent', 0.08]];
  var REPS = ['A. Chen', 'M. Lopez', 'J. Park', 'S. Patel', 'R. Kim'];
  var REPW = [0.27, 0.23, 0.2, 0.17, 0.13];

  var SOURCES = [['Organic search', '#8ec9ff'], ['Paid search', '#ffb454'], ['Email', '#6fd6c2'], ['Social', '#d3b3ff'], ['Referrals', '#f4a3b8']];
  var REGIONS = ['NA', 'EMEA', 'APAC'];
  var DASH = (function () {
    var r = rnd(29), D = { All: { src: [], trend: WEEKS.map(function () { return 0; }) } };
    REGIONS.forEach(function (g, gi) {
      var scale = [1, 0.62, 0.38][gi];
      D[g] = { src: SOURCES.map(function (s, si) { var leads = Math.round((900 - si * 130 + r() * 260) * scale); return { name: s[0], c: s[1], leads: leads, mql: Math.round(leads * (0.14 + r() * 0.16)) }; }),
        trend: WEEKS.map(function (_, i) { return Math.round((420 + i * 18 + r() * 90) * scale); }) };
    });
    D.All.src = SOURCES.map(function (s, si) { var o = { name: s[0], c: s[1], leads: 0, mql: 0 }; REGIONS.forEach(function (g) { o.leads += D[g].src[si].leads; o.mql += D[g].src[si].mql; }); return o; });
    REGIONS.forEach(function (g) { D[g].trend.forEach(function (v, i) { D.All.trend[i] += v; }); });
    return D;
  })();

  var WIN = [31.2, 30.6, 31.8, 30.9, 27.1, 25.4, 24.2, 23.8];
  var WIN_SRC = [['Organic search', 30.4, 29.1], ['Paid search', 33.0, 18.9], ['Email', 28.2, 27.0], ['Referrals', 36.1, 34.4], ['Social', 22.3, 21.2]];

  // ---------- artifacts ----------
  function reportHtml(byRep) {
    var total = sum(PIPE), recent = sum(PIPE.slice(4)), prior = sum(PIPE.slice(0, 4));
    var growth = (recent / prior - 1) * 100;
    var body = kpis([['New deals', num(sum(DEALS)), null], ['Pipeline added', money(total), (growth >= 0 ? '▲ ' : '▼ ') + Math.abs(growth).toFixed(1) + '% last 4 wks', growth >= 0], ['Avg deal size', money(total / sum(DEALS)), null], ['Win rate', '27.4%', '▲ 1.2 pts', true]]);
    body += card('Pipeline added per week', line(WEEKS, [{ v: PIPE, c: '#8ec9ff' }], money));
    if (byRep) {
      body += '<div class="grid">' + card('Pipeline by rep', bars(REPS.map(function (n, i) { return [n, total * REPW[i]]; }), '#d3b3ff', money)) +
        card('Deals by rep', table(['Rep', 'Deals', 'Pipeline'], REPS.map(function (n, i) { return [n, num(sum(DEALS) * REPW[i]), money(total * REPW[i])]; }))) + '</div>\n';
    } else {
      body += card('By stage', table(['Stage', 'Deals', 'Amount'], STAGES.map(function (s) { return [s[0], num(sum(DEALS) * s[1]), money(total * s[1])]; })));
    }
    return doc('Weekly pipeline · East team' + (byRep ? ' · by rep' : ''), 'Deals · last 8 weeks · owner team = East · generated from a conversation', body);
  }

  function dashHtml(withFilter) {
    var body = (withFilter ? '<div class="filters">Region <select id="region"><option>All</option>' + REGIONS.map(function (g) { return '<option>' + g + '</option>'; }).join('') + '</select><span>applies to every chart on this dashboard</span></div>\n' : '') +
      '<div class="kpis" id="k"></div>\n<div class="grid"><div class="card"><h2>Leads by source</h2><div id="b"></div></div><div class="card"><h2>Leads per week</h2><div id="s"></div></div></div>\n<div class="card"><h2>Conversion by source</h2><table id="t"></table></div>';
    var script = 'var D = ' + JSON.stringify(DASH) + ';\nvar W = ' + JSON.stringify(WEEKS) + ';\n' +
      'function f(n){return Math.round(n).toLocaleString("en-US")}\n' +
      'function spark(v){var lo=Math.min.apply(null,v)*0.9,hi=Math.max.apply(null,v)*1.05,p="";v.forEach(function(x,i){p+=(i?"L":"M")+(10+i*80)+" "+(10+(hi-x)/(hi-lo)*120).toFixed(1)});' +
      'return \'<svg viewBox="0 0 580 150" width="100%"><path d="\'+p+\'" fill="none" stroke="#8ec9ff" stroke-width="2.5"/><text x="10" y="146">\'+W[0]+\'</text><text x="570" y="146" text-anchor="end">\'+W[W.length-1]+\'</text></svg>\'}\n' +
      'function render(r){var d=D[r],L=0,M=0;d.src.forEach(function(s){L+=s.leads;M+=s.mql});var max=Math.max.apply(null,d.src.map(function(s){return s.leads}));\n' +
      ' document.getElementById("k").innerHTML=\'<div class="kpi"><span>Leads</span><b>\'+f(L)+\'</b></div><div class="kpi"><span>MQLs</span><b>\'+f(M)+\'</b></div><div class="kpi"><span>Lead to MQL</span><b>\'+(M/L*100).toFixed(1)+\'%</b></div>\';\n' +
      ' document.getElementById("b").innerHTML=d.src.map(function(s){return \'<div class="bar"><span>\'+s.name+\'</span><div style="width:\'+(s.leads/max*60).toFixed(1)+\'%;background:\'+s.c+\'"></div><em>\'+f(s.leads)+\'</em></div>\'}).join("");\n' +
      ' document.getElementById("s").innerHTML=spark(d.trend);\n' +
      ' document.getElementById("t").innerHTML=\'<tr><th>Source</th><th class="n">Leads</th><th class="n">MQLs</th><th class="n">Conv.</th></tr>\'+d.src.map(function(s){return \'<tr><td>\'+s.name+\'</td><td class="n">\'+f(s.leads)+\'</td><td class="n">\'+f(s.mql)+\'</td><td class="n">\'+(s.mql/s.leads*100).toFixed(1)+\'%</td></tr>\'}).join("")}\n' +
      'var sel=document.getElementById("region");if(sel)sel.onchange=function(){render(sel.value)};render("All");';
    return doc('Marketing dashboard', 'Marketing leads · last 8 weeks · ' + (withFilter ? 'dashboard-level region filter' : 'all regions') + ' · generated from a conversation', body, script);
  }

  function whyHtml() {
    var body = '<div class="note">Win rate fell from 31% to 24% over the last 4 weeks. Most of the drop is Paid search (−14 pts); every other source moved by 2 pts or less.</div>\n' +
      kpis([['Win rate, last 4 wks', '25.1%', '▼ 6.0 pts', false], ['Prior 4 wks', '31.1%', null], ['Biggest mover', 'Paid search', '▼ 14.1 pts', false]]) +
      card('Win rate per week', line(WEEKS, [{ v: WIN, c: '#f4a3b8' }], function (v) { return v.toFixed(0) + '%'; })) +
      card('Change by source (prior 4 wks → last 4 wks)', table(['Source', 'Before', 'After', 'Change'], WIN_SRC.map(function (s) { return [s[0], s[1].toFixed(1) + '%', s[2].toFixed(1) + '%', (s[2] - s[1]).toFixed(1) + ' pts']; })));
    return doc('Why did win rate drop?', 'Deals · win rate · last 8 weeks vs. by source · generated from a conversation', body);
  }

  // ---------- scenarios: the steps the agent takes ----------
  function kb(html) { return (new Blob([html]).size / 1024).toFixed(1) + ' KB HTML'; }
  var SCEN = {
    report: {
      prompt: 'Build a weekly pipeline report for the East team',
      follow: 'Break it down by rep', followRe: /\brep|owner|person|people|who\b/,
      run: function () {
        var q = { dataset: 'deals', metrics: ['count', 'sum(amount)'], group_by: ['week', 'stage'], filters: { owner_team: 'East' }, range: 'last_8_weeks' };
        var html = reportHtml(false);
        return [
          { k: 'think', t: 'Plan: find the deals data, pull 8 weeks for the East team, render a report.' },
          { k: 'tool', tool: 'reporting.list_datasets', args: {}, api: ['GET', '/reporting/v1/datasets'], resp: '200 · 3 datasets: deals, contacts, marketing_leads', ms: 38 },
          { k: 'tool', tool: 'reporting.describe_dataset', args: { dataset: 'deals' }, api: ['GET', '/reporting/v1/datasets/deals/schema'], resp: '200 · 14 fields: amount, stage, owner_team, created_at, closed_won…', ms: 44 },
          { k: 'tool', tool: 'reporting.run_query', args: q, api: ['POST', '/reporting/v1/query', q], resp: '200 · 40 rows · scoped to your teams', ms: 126 },
          { k: 'render', tool: 'artifact.render_html', args: { type: 'report', title: 'Weekly pipeline · East team', blocks: ['kpis', 'line', 'table'] }, name: 'weekly-pipeline-east.html', html: html, ms: 18 },
          { k: 'reply', t: 'Here’s the weekly pipeline report for the East team. Pipeline added is trending up over the last 4 weeks. Want it broken down by rep?' }
        ];
      },
      followRun: function () {
        var q = { dataset: 'deals', metrics: ['count', 'sum(amount)'], group_by: ['owner'], filters: { owner_team: 'East' }, range: 'last_8_weeks' };
        return [
          { k: 'think', t: 'Same report, add a breakdown by deal owner. Reuse the weekly query; only the owner split is new.' },
          { k: 'tool', tool: 'reporting.run_query', args: q, api: ['POST', '/reporting/v1/query', q], resp: '200 · 5 rows', ms: 74 },
          { k: 'render', tool: 'artifact.render_html', args: { type: 'report', update: 'weekly-pipeline-east.html', blocks: ['kpis', 'line', 'bars', 'table'] }, name: 'weekly-pipeline-east.html', html: reportHtml(true), ms: 16 },
          { k: 'reply', t: 'Added pipeline and deals by rep. A. Chen leads with 27% of the East team’s pipeline.' }
        ];
      }
    },
    dash: {
      prompt: 'Create a marketing dashboard: leads by source and conversion',
      follow: 'Add a region filter', followRe: /region|filter|country|geo/,
      run: function () {
        var q1 = { dataset: 'marketing_leads', metrics: ['count', 'count(mql)'], group_by: ['source'], range: 'last_8_weeks' };
        var q2 = { dataset: 'marketing_leads', metrics: ['count'], group_by: ['week'], range: 'last_8_weeks' };
        return [
          { k: 'think', t: 'Plan: three views (KPIs, leads by source, weekly trend) on one dashboard. Two queries can run in parallel.' },
          { k: 'tool', tool: 'reporting.describe_dataset', args: { dataset: 'marketing_leads' }, api: ['GET', '/reporting/v1/datasets/marketing_leads/schema'], resp: '200 · 11 fields: source, region, is_mql, created_at…', ms: 41 },
          { k: 'tool', tool: 'reporting.run_query', args: q1, api: ['POST', '/reporting/v1/query', q1], resp: '200 · 5 rows', ms: 98 },
          { k: 'tool', tool: 'reporting.run_query', args: q2, api: ['POST', '/reporting/v1/query', q2], resp: '200 · 8 rows', ms: 91 },
          { k: 'render', tool: 'artifact.render_html', args: { type: 'dashboard', title: 'Marketing dashboard', blocks: ['kpis', 'bars', 'line', 'table'] }, name: 'marketing-dashboard.html', html: dashHtml(false), ms: 21 },
          { k: 'reply', t: 'Your marketing dashboard is ready: leads, MQLs and conversion by source, plus the weekly trend. I can add a dashboard-level filter if you want to slice it.' }
        ];
      },
      followRun: function () {
        var q = { dataset: 'marketing_leads', metrics: ['count', 'count(mql)'], group_by: ['region', 'source', 'week'], range: 'last_8_weeks' };
        return [
          { k: 'think', t: 'Add one region filter at the dashboard level so every chart follows it. Fetch the region split once.' },
          { k: 'tool', tool: 'reporting.run_query', args: q, api: ['POST', '/reporting/v1/query', q], resp: '200 · 120 rows', ms: 142 },
          { k: 'render', tool: 'artifact.render_html', args: { type: 'dashboard', update: 'marketing-dashboard.html', filters: [{ field: 'region', scope: 'dashboard' }] }, name: 'marketing-dashboard.html', html: dashHtml(true), ms: 24 },
          { k: 'reply', t: 'Added a Region filter at the top. It applies to every chart on the dashboard, so try switching it in the preview.' }
        ];
      }
    },
    why: {
      prompt: 'Why did win rate drop last month?',
      follow: 'Save this as a report', followRe: /save|keep|share|pin/,
      run: function () {
        var q1 = { dataset: 'deals', metrics: ['win_rate'], group_by: ['week'], range: 'last_8_weeks' };
        var q2 = { dataset: 'deals', metrics: ['win_rate'], group_by: ['source', 'period'], compare: ['prior_4_weeks', 'last_4_weeks'] };
        return [
          { k: 'think', t: 'Plan: confirm the drop week by week, then split by source to find what changed.' },
          { k: 'tool', tool: 'reporting.run_query', args: q1, api: ['POST', '/reporting/v1/query', q1], resp: '200 · 8 rows · drop starts 4 weeks ago', ms: 88 },
          { k: 'tool', tool: 'reporting.run_query', args: q2, api: ['POST', '/reporting/v1/query', q2], resp: '200 · 10 rows', ms: 117 },
          { k: 'think', t: 'Paid search fell 14 pts; every other source moved 2 pts or less. Lead with that.' },
          { k: 'render', tool: 'artifact.render_html', args: { type: 'report', title: 'Why did win rate drop?', blocks: ['note', 'kpis', 'line', 'table'] }, name: 'win-rate-drop.html', html: whyHtml(), ms: 15 },
          { k: 'reply', t: 'Win rate fell from about 31% to 24% over the last 4 weeks. Nearly all of it is Paid search, down 14 points; other sources barely moved.' }
        ];
      },
      followRun: function () {
        var body = { name: 'Win rate drop: analysis', artifact: 'win-rate-drop.html', share_with: 'team' };
        return [
          { k: 'tool', tool: 'reporting.save_report', args: body, api: ['POST', '/reporting/v1/reports', body], resp: '201 Created · id rpt_4821', ms: 63 },
          { k: 'reply', t: 'Saved as “Win rate drop: analysis” in your reports and shared it with your team.', saved: true }
        ];
      }
    }
  };
  var ORDER = ['report', 'dash', 'why'];
  var TOOLS = [['reporting.list_datasets', 'list data'], ['reporting.describe_dataset', 'schema'], ['reporting.run_query', 'query'], ['reporting.save_report', 'save'], ['artifact.render_html', 'render']];
  var calls = {};

  // ---------- UI ----------
  var thread = $('thread'), steps = $('steps'), suggest = $('suggest'), input = $('ask'), send = $('send');
  var state = { cur: null, followed: false, busy: false };

  function addMsg(cls, text, toolName, ms) {
    var empty = thread.querySelector('.empty'); if (empty) empty.remove();
    var m = document.createElement('div'); m.className = 'msg ' + cls;
    if (toolName) { m.append('⚙ '); var b = document.createElement('b'); b.textContent = toolName; m.append(b, ' · ' + ms + ' ms'); }
    else m.textContent = text;
    thread.appendChild(m); thread.scrollTop = thread.scrollHeight;
  }
  function addStep(icon, text, ms) {
    var d = document.createElement('div'), i = document.createElement('i'), s = document.createElement('span');
    i.textContent = icon; s.textContent = text; d.append(i, s);
    if (ms != null) { var e = document.createElement('em'); e.textContent = ms + ' ms'; d.append(e); }
    steps.appendChild(d); steps.scrollTop = steps.scrollHeight;
  }
  function rail(nodes) { document.querySelectorAll('#rail span').forEach(function (s) { s.classList.toggle('on', nodes.indexOf(s.dataset.node) >= 0); }); }
  function renderTools(active) {
    var box = $('tools'); box.textContent = '';
    TOOLS.forEach(function (t) {
      var d = document.createElement('div'); d.className = t[0] === active ? 'on' : '';
      var n = document.createElement('span'); n.textContent = t[0];
      var c = document.createElement('small'); var cnt = calls[t[0]] || 0; c.textContent = cnt + (cnt === 1 ? ' call' : ' calls');
      d.append(n, c); box.appendChild(d);
    });
  }
  function showCall(st) {
    var txt = 'tools/call ' + st.tool + '\n' + JSON.stringify(st.args, null, 2);
    if (st.api) {
      $('call-label').textContent = 'Backend call · via MCP server';
      txt += '\n\n→ ' + st.api[0] + ' ' + st.api[1] + (st.api[2] ? '\n' + JSON.stringify(st.api[2], null, 2) : '') + '\n← ' + st.resp + ' · ' + st.ms + ' ms';
    } else {
      $('call-label').textContent = 'Artifact render · in browser';
      txt += '\n\n← ' + st.name + ' · ' + kb(st.html) + ' · sandboxed iframe';
    }
    $('call').textContent = txt;
  }
  // Each render becomes an artifact card inside the conversation; earlier versions collapse.
  var versions = {}, lastCard = null;
  function addArtifact(name, html) {
    var empty = thread.querySelector('.empty'); if (empty) empty.remove();
    thread.querySelectorAll('.art-msg .art').forEach(function (a) { a.classList.add('old'); });
    versions[name] = (versions[name] || 0) + 1;
    var wrap = document.createElement('div'); wrap.className = 'msg art-msg';
    var art = document.createElement('div'); art.className = 'art';
    var head = document.createElement('header');
    var title = document.createElement('span'); title.className = 'art-name';
    var label = document.createElement('span'); label.textContent = name; label.className = 'art-label';
    var ver = document.createElement('span'); ver.className = 'ver'; ver.textContent = 'v' + versions[name];
    title.append(label, ver);
    var seg = document.createElement('div'); seg.className = 'seg'; seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Artifact view');
    var bP = document.createElement('button'); bP.type = 'button'; bP.textContent = 'Preview'; bP.setAttribute('aria-pressed', 'true');
    var bS = document.createElement('button'); bS.type = 'button'; bS.textContent = 'HTML'; bS.setAttribute('aria-pressed', 'false');
    seg.append(bP, bS);
    var show = document.createElement('button'); show.type = 'button'; show.className = 'show-old'; show.textContent = 'Show';
    head.append(title, seg, show);
    var frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.title = name; frame.srcdoc = html;
    var pre = document.createElement('pre'); pre.textContent = html; pre.hidden = true;
    art.append(head, frame, pre); wrap.appendChild(art); thread.appendChild(wrap);
    var view = function (src) { frame.hidden = src; pre.hidden = !src; bP.setAttribute('aria-pressed', String(!src)); bS.setAttribute('aria-pressed', String(src)); };
    bP.addEventListener('click', function () { view(false); });
    bS.addEventListener('click', function () { view(true); });
    show.addEventListener('click', function () { art.classList.remove('old'); });
    lastCard = label;
    thread.scrollTop = thread.scrollHeight;
  }
  function renderSuggest() {
    suggest.textContent = '';
    var add = function (text, cls, fn) { var b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (cls) b.className = cls; b.disabled = state.busy; b.addEventListener('click', fn); suggest.appendChild(b); };
    if (state.cur && !state.followed) add('↳ ' + SCEN[state.cur].follow, 'follow', function () { ask(SCEN[state.cur].follow); });
    ORDER.forEach(function (key) { if (key !== state.cur) add(SCEN[key].prompt, '', function () { ask(SCEN[key].prompt); }); });
    input.disabled = send.disabled = state.busy;
  }

  function route(text) {
    var t = text.toLowerCase();
    if (state.cur && !state.followed && SCEN[state.cur].followRe.test(t)) return { key: state.cur, follow: true };
    if (/dashboard|marketing|lead|source|mql/.test(t)) return { key: 'dash' };
    if (/why|drop|fell|declin|down|dip/.test(t)) return { key: 'why' };
    return { key: 'report' };
  }

  function ask(text) {
    if (state.busy || !text.trim()) return;
    var r = route(text);
    addMsg('user', text.trim());
    var list = r.follow ? SCEN[r.key].followRun() : SCEN[r.key].run();
    state.busy = true; state.cur = r.key; state.followed = !!r.follow;
    renderSuggest();
    steps.textContent = '';
    addStep('▸', 'request received');
    rail(['chat', 'agent']);
    var i = 0;
    (function next() {
      if (i >= list.length) { state.busy = false; rail([]); renderTools(null); renderSuggest(); return; }
      var st = list[i++];
      if (st.k === 'think') { addStep('◆', st.t); rail(['agent']); }
      else if (st.k === 'tool' || st.k === 'render') {
        calls[st.tool] = (calls[st.tool] || 0) + 1; renderTools(st.tool); showCall(st);
        addMsg('tool', '', st.tool, st.ms); addStep('→', st.tool, st.ms);
        if (st.k === 'render') { rail(['agent', 'mcp', 'art']); addArtifact(st.name, st.html); }
        else rail(['agent', 'mcp', 'api']);
      } else if (st.k === 'reply') {
        addMsg('bot', st.t); addStep('✓', 'reply sent'); rail(['chat']);
        if (st.saved && lastCard) lastCard.textContent = lastCard.textContent.replace(/( · saved)?$/, ' · saved');
      }
      setTimeout(next, DELAY);
    })();
  }

  $('composer').addEventListener('submit', function (e) { e.preventDefault(); var v = input.value; input.value = ''; ask(v); });
  renderTools(null);
  renderSuggest();
})();
