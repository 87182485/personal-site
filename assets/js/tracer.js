// Full-stack request tracer: steps a request through client → API → service → cache → database,
// fills a timing waterfall and a log, and shows the code that runs at each layer.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  if (!$('tracer')) return;

  var SC = {
    filter: { label: 'Apply a dashboard filter', path: 'GET /api/reports/42/data?owner=east', q: 'SUM(amount) GROUP BY day' },
    label: { label: 'Save a 3D label', path: 'PUT /api/frames/1187/cuboids/7', q: 'UPSERT cuboid + track' },
    load: { label: 'Open a dashboard', path: 'GET /api/dashboards/9', q: 'SELECT reports, layout' }
  };
  var s = { sc: 'filter', warm: false, batched: true, step: -1, running: false, focus: 'client' };
  var timer = null;

  function layersFor(write) {
    return [
      ['client', 'Client', 'TypeScript · React · SVG/WebGL', '#8EC9FF'],
      ['api', 'API', write ? 'Python · auth · validation' : 'Java · auth · scopes', '#6FD6C2'],
      ['service', 'Service', write ? 'Python · transactions · events' : 'Java · aggregation · caching', '#D3B3FF'],
      ['cache', 'Cache', 'Redis · keyed by query hash', '#FFB454'],
      ['db', 'Database', 'MySQL · indexed queries', '#F4A3B8']
    ];
  }
  function spansFor() {
    var sc = SC[s.sc], write = s.sc === 'label', hit = s.warm && !write, sp = [];
    sp.push(['client', write ? 'validate + optimistic update' : 'debounce + build query', write ? 3 : 4]);
    sp.push(['api', sc.path.split('?')[0], 6]);
    sp.push(['service', write ? 'cuboids.save()' : 'ReportService.resolve()', 9]);
    sp.push(['cache', hit ? 'GET → HIT' : write ? 'DEL (invalidate)' : 'GET → MISS', 2]);
    if (!hit) {
      if (s.batched) sp.push(['db', write ? 'one transaction, 2 statements' : '1 batched query', write ? 14 : 34]);
      else { for (var i = 0; i < 5; i++) sp.push(['db', 'query ' + (i + 1) + ' of 30 (N+1)', 16]); sp.push(['db', '… 25 more round trips', 400]); }
      if (!write) sp.push(['cache', 'SET EX 60', 2]);
    }
    sp.push(['service', write ? 'emit track-updated event' : 'aggregate + serialize', write ? 4 : 8]);
    sp.push(['client', write ? 'reconcile + repaint' : 'render chart', write ? 6 : 14]);
    return { sp: sp, hit: hit, write: write };
  }
  function codeFor(layer, write, hit) {
    var C = {
      client: write
        ? ['LabelEditor.tsx', 'const save = useMutation(api.saveCuboid, {\n  onMutate: (box) => scene.upsert(box), // optimistic\n  onError: (_e, box) => scene.rollback(box.id),\n});', 'Labelers never wait on the network: the box updates instantly and rolls back if the save fails.']
        : ['ReportChart.tsx', "const { data } = useQuery(\n  ['report', id, filters],\n  () => api.get(`/reports/${id}/data`, { params: filters }),\n  { keepPreviousData: true },\n);\nreturn <LineChart series={data?.series} />;", 'The UI stays responsive: previous data stays on screen while the new query is in flight.'],
      api: write
        ? ['api/cuboids.py', '@router.put("/frames/{frame_id}/cuboids/{cuboid_id}")\nasync def save_cuboid(frame_id: int, cuboid_id: int,\n                      box: CuboidIn,\n                      user: User = Depends(auth)):\n    return await cuboids.save(frame_id, cuboid_id, box, user)', 'AV labeling backend (Python): typed request models validate every box before it reaches the service.']
        : ['ReportResource.java', '@GET\n@Path("/reports/{id}/data")\n@RequiresScope("reports-read")\npublic ReportData getData(@PathParam("id") long id,\n                          @BeanParam ReportFilters filters,\n                          @Auth User user) {\n  return reports.resolve(id, filters, user);\n}', 'Reporting backend (Java): thin resources, with auth and scopes at the edge and logic in services.'],
      service: write
        ? ['services/cuboids.py', 'async def save(frame_id, cuboid_id, box, user):\n    async with db.transaction():\n        await repo.upsert_cuboid(frame_id, cuboid_id, box)\n        await repo.extend_track(box.track_id, frame_id)\n    await cache.delete_pattern(f"frame:{frame_id}:*")\n    await events.publish("track-updated", box.track_id)', 'One transaction for the box and its track, then the cache is cleared and other labelers are notified.']
        : ['ReportService.java', 'public ReportData resolve(long id, ReportFilters f, User user) {\n  String key = CacheKeys.report(id, f, user.scope());\n  return cache.get(key, Duration.ofSeconds(60),\n      () -> query(id, f, user));\n}', 'Cache keys include the user’s permission scope, so a cached answer never leaks across teams.'],
      cache: ['cache', hit ? 'GET report:42:9f3c   → HIT (1.8ms)\n# served without touching the database' : write ? 'DEL frame:1187:*\n# readers get fresh boxes on their next fetch' : 'GET report:42:9f3c   → MISS\n... query database ...\nSET report:42:9f3c <json> EX 60', 'Flip “Cache” to warm and send again: the database drops out of the trace.'],
      db: s.batched
        ? ['queries/report.sql', "SELECT DATE(closed_at) AS day,\n       SUM(amount)\nFROM deals\nWHERE owner_team = ?\n  AND closed_at > NOW() - INTERVAL 30 DAY\nGROUP BY day ORDER BY day;", 'One indexed, grouped query instead of thirty round trips.']
        : ['ReportRepository.java', '// one round trip per day (the N+1 bug)\nfor (LocalDate day : days) {\n  totals.add(jdbc.queryForObject(\n    "SELECT SUM(amount) FROM deals WHERE day = ?",\n    BigDecimal.class, day));\n}', 'Switch “Queries” to batched to see the fix in the trace.']
    };
    return C[layer];
  }

  function render() {
    var r = spansFor(), sp = r.sp, write = r.write, hit = r.hit, LAYERS = layersFor(write);
    var COL = {}; LAYERS.forEach(function (l) { COL[l[0]] = l[3]; });
    var total = sp.reduce(function (a, x) { return a + x[2]; }, 0);
    var finished = s.step >= sp.length, cur = s.step >= 0 && !finished ? sp[s.step][0] : null;
    var done = function (i) { return s.step > i || finished; };
    var t = 0, starts = sp.map(function (x) { var st = t; t += x[2]; return st; });

    $('scenarios').innerHTML = Object.keys(SC).map(function (k) { return '<button data-sc="' + k + '" aria-pressed="' + (k === s.sc) + '">' + SC[k].label + '</button>'; }).join('');
    $('sw-cache').setAttribute('aria-pressed', s.warm); $('sw-cache').querySelector('b').textContent = s.warm ? 'warm' : 'cold'; $('sw-cache').querySelector('b').style.color = s.warm ? '#FFB454' : '';
    $('sw-query').setAttribute('aria-pressed', s.batched); $('sw-query').querySelector('b').textContent = s.batched ? 'batched' : 'N+1'; $('sw-query').querySelector('b').style.color = s.batched ? '#6FD6C2' : '#FFB454';
    $('run').disabled = s.running;
    $('run').querySelector('span').textContent = s.running ? 'Tracing…' : finished ? 'Send again' : 'Send request';

    $('layers').innerHTML = LAYERS.map(function (l, i) {
      var k = l[0], c = l[3];
      var own = sp.map(function (x, j) { return [x, j]; }).filter(function (p) { return p[0][0] === k; });
      var ms = own.filter(function (p) { return done(p[1]); }).reduce(function (a, p) { return a + p[0][2]; }, 0);
      var skipped = own.length === 0, active = cur === k, sel = s.focus === k;
      var status = skipped ? 'skipped' : active ? 'running' : ms ? ms + ' ms' : 'idle';
      var stStyle = active ? 'background:' + c + ';color:#0D1014;border-color:' + c : ms ? 'color:' + c + ';border-color:' + c : '';
      var style = 'border-color:' + (sel || active ? c : '') + ';' + (active ? 'background:#1C2531;box-shadow:0 0 0 3px ' + c + '33' : '');
      return '<button class="layer' + (skipped ? ' skipped' : '') + '" data-layer="' + k + '" aria-pressed="' + sel + '" style="' + style + '"><span class="top"><span class="num">0' + (i + 1) + '</span><span class="status" style="' + stStyle + '">' + status + '</span></span><span class="name">' + l[1] + '</span><span class="tech">' + l[2] + '</span><span class="meter"><i style="background:' + c + ';width:' + (skipped ? 0 : Math.min(100, ms / Math.max(total, 1) * 220)) + '%"></i></span></button>';
    }).join('');

    $('spans').innerHTML = sp.map(function (x, i) {
      return '<div class="span-row' + (done(i) ? ' done' : s.step === i ? ' now' : '') + '"><span class="lbl">' + x[1] + '</span><span class="bar"><i style="left:' + (starts[i] / t * 100) + '%;width:' + Math.max(0.8, x[2] / t * 100) + '%;background:' + COL[x[0]] + (s.step === i ? ';box-shadow:0 0 10px ' + COL[x[0]] : '') + '"></i></span><span class="ms">' + (done(i) ? x[2] + 'ms' : '') + '</span></div>';
    }).join('');
    $('total').textContent = finished ? total + ' ms' : s.step < 0 ? '— ms' : '…';

    var sc = SC[s.sc], logs = [];
    if (s.step < 0) logs.push(['$ ready — press Send request', '']);
    else {
      logs.push(['→ ' + sc.path, '#C9CFD6']);
      if (s.step > 3) logs.push([hit ? '  cache HIT  key=report:42:9f3c' : write ? '  cache DEL  key=frame:1187:*' : '  cache MISS key=report:42:9f3c', '#FFB454']);
      if (!hit && s.step > 4) logs.push([s.batched ? '  db  1 query  · ' + sc.q : '  db  30 queries · N+1 detected ⚠', s.batched ? '#F4A3B8' : '#FFB454']);
      if (finished) logs.push(['← 200 OK  ' + total + 'ms', '#6FD6C2']);
    }
    $('log').innerHTML = logs.map(function (l) { return '<div style="color:' + (l[1] || 'inherit') + '">' + l[0] + '</div>'; }).join('');

    var code = codeFor(s.focus, write, hit), lc = LAYERS.find(function (l) { return l[0] === s.focus; });
    $('code-file').textContent = code[0];
    $('code').textContent = code[1];
    $('code-note').textContent = code[2];
    $('code-layer').textContent = lc[1] + ' layer';
    $('code-dot').style.background = lc[3];
  }

  function reset(patch) { clearInterval(timer); Object.assign(s, patch, { step: -1, running: false }); render(); }
  function run() {
    clearInterval(timer);
    var sp = spansFor().sp;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { Object.assign(s, { step: sp.length, running: false }); render(); return; }
    Object.assign(s, { step: 0, running: true, focus: 'client' }); render();
    timer = setInterval(function () {
      var nx = s.step + 1;
      if (nx > sp.length) { clearInterval(timer); s.running = false; render(); return; }
      s.step = nx; if (nx < sp.length) s.focus = sp[nx][0];
      render();
    }, 420);
  }

  $('tracer').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sc) reset({ sc: b.dataset.sc });
    else if (b.id === 'sw-cache') reset({ warm: !s.warm });
    else if (b.id === 'sw-query') reset({ batched: !s.batched });
    else if (b.id === 'run') run();
    else if (b.dataset.layer) { s.focus = b.dataset.layer; render(); }
  });
  render();
})();
