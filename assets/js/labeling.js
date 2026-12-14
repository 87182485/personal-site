// 3D labeling tool replica: a simulated LiDAR sweep drawn on <canvas>, with orbit camera,
// selectable/editable cuboids, and a 40-frame timeline where boxes follow their tracks.
(function () {
  var canvas = document.getElementById('cloud');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  var $ = function (id) { return document.getElementById(id); };

  var CLS = { Car: { c: '#8EC9FF', l: 4.5, w: 1.9, h: 1.6 }, Truck: { c: '#6FD6C2', l: 8, w: 2.5, h: 3.2 }, Pedestrian: { c: '#FFB454', l: 0.7, w: 0.7, h: 1.75 }, Cyclist: { c: '#D3B3FF', l: 1.8, w: 0.7, h: 1.7 } };
  function obj(id, cls, x, y, yaw, v) { return { id: id, cls: cls, x: x, y: y, yaw: yaw, v: v, l: CLS[cls].l, w: CLS[cls].w, h: CLS[cls].h }; }
  var s = { az: -0.6, el: 0.55, dist: 48, frame: 0, playing: false, sel: 1, nextId: 8,
    objs: [obj(1, 'Car', 9, 3.5, 0, 0.35), obj(2, 'Car', -13, -3.5, Math.PI, 0.3), obj(3, 'Truck', 22, -3.5, Math.PI, 0.22), obj(4, 'Car', -3, 3.5, 0, 0.4), obj(5, 'Pedestrian', 6, 9.2, Math.PI / 2, 0.04), obj(6, 'Cyclist', -9, 7.6, 0, 0.16), obj(7, 'Pedestrian', 15, -9.4, -Math.PI / 2, 0.03)] };
  var timer = null;

  function rnd(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // Static scene: ground rings, lane markings, building walls (generated once).
  var ground = [], marks = [], walls = [];
  (function () {
    var r = rnd(7);
    for (var k = 0, rad = 3; rad < 46; k++, rad *= 1.13)
      for (var i = 0; i < 140; i++) { var a = i / 140 * Math.PI * 2 + k * 0.1, x = Math.cos(a) * rad, y = Math.sin(a) * rad; if (Math.abs(y) < 12.5) ground.push([x, y, (r() - 0.5) * 0.05]); }
    for (var x = -44; x < 44; x += 0.5) { if (Math.floor(x / 3) % 2 === 0) marks.push([x, 0, 0]); marks.push([x, 7, 0.12], [x, -7, 0.12]); }
    for (i = 0; i < 900; i++) { var wx = -44 + r() * 88, side = i % 2 ? 1 : -1; walls.push([wx, side * (13 + r() * 0.4), r() * (3 + 2 * Math.pow(Math.sin(wx * 0.2), 2))]); }
  })();

  var W = 1000, H = 600, F = 1000, CX = 500, CY = 330, P;
  function camera() {
    var ca = Math.cos(s.az), sa = Math.sin(s.az), ce = Math.cos(s.el), se = Math.sin(s.el);
    P = function (x, y, z) { var xr = x * ca - y * sa, yr = x * sa + y * ca, d = yr * ce - z * se + s.dist; if (d < 2) return null; return [CX + F * xr / d, CY - F * (yr * se + z * ce) / d]; };
  }
  function live() { return s.objs.map(function (o) { return Object.assign({}, o, { cx: o.x + Math.cos(o.yaw) * o.v * s.frame, cy: o.y + Math.sin(o.yaw) * o.v * s.frame }); }); }
  function corners(o) {
    var c = Math.cos(o.yaw), sn = Math.sin(o.yaw), pts = [];
    [0, o.h].forEach(function (z) { [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach(function (d) { var lx = d[0] * o.l / 2, ly = d[1] * o.w / 2; pts.push([o.cx + lx * c - ly * sn, o.cy + lx * sn + ly * c, z]); }); });
    return pts;
  }
  function surfacePoints(o) {
    var rr = rnd(o.id * 97 + 3), n = Math.round(40 + o.l * o.h * 14), c = Math.cos(o.yaw), sn = Math.sin(o.yaw), out = [];
    for (var i = 0; i < n; i++) {
      var f = rr(), lx, ly, z = rr() * o.h;
      if (f < 0.35) { lx = (rr() - 0.5) * o.l; ly = o.w / 2; } else if (f < 0.7) { lx = (rr() - 0.5) * o.l; ly = -o.w / 2; } else if (f < 0.85) { lx = o.l / 2 * (rr() < 0.5 ? 1 : -1); ly = (rr() - 0.5) * o.w; } else { lx = (rr() - 0.5) * o.l; ly = (rr() - 0.5) * o.w; z = o.h; }
      out.push([o.cx + lx * c - ly * sn, o.cy + lx * sn + ly * c, z]);
    }
    return out;
  }
  function dots(pts, color, size) {
    ctx.fillStyle = color;
    for (var i = 0; i < pts.length; i++) { var q = P(pts[i][0], pts[i][1], pts[i][2]); if (q && q[0] > -5 && q[0] < W + 5 && q[1] > -5 && q[1] < H + 5) ctx.fillRect(q[0] - size / 2, q[1] - size / 2, size, size); }
  }
  var FACES = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]];
  var EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  var projected = [];

  function draw() {
    camera();
    var dpr = window.devicePixelRatio || 1, cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    ctx.fillStyle = '#080B0E'; ctx.fillRect(0, 0, W, H);
    dots(ground, '#34495E', 2); dots(walls, '#4F6F8F', 2); dots(marks, '#7C8C9C', 2.2);
    var L = live();
    L.forEach(function (o) { dots(surfacePoints(o), '#D4E0EC', 2.4); });
    var ego = [[2.2, 0, 0], [-2.2, 1, 0], [-1.4, 0, 0], [-2.2, -1, 0]].map(function (p) { return P(p[0], p[1], p[2]); });
    if (ego.every(Boolean)) { ctx.fillStyle = 'rgba(232,234,237,.9)'; ctx.beginPath(); ego.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }); ctx.fill(); }

    projected = [];
    L.forEach(function (o) {
      var q = corners(o).map(function (p) { return P(p[0], p[1], p[2]); });
      if (!q.every(Boolean)) return;
      var on = o.id === s.sel, col = CLS[o.cls].c;
      projected.push({ id: o.id, q: q });
      ctx.globalAlpha = on ? 0.22 : 0.07; ctx.fillStyle = col;
      [FACES[0], FACES[1]].forEach(function (f) { ctx.beginPath(); f.forEach(function (i, k) { k ? ctx.lineTo(q[i][0], q[i][1]) : ctx.moveTo(q[i][0], q[i][1]); }); ctx.closePath(); ctx.fill(); });
      ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = on ? 2.5 : 1.4; ctx.lineJoin = 'round';
      ctx.beginPath(); EDGES.forEach(function (e) { ctx.moveTo(q[e[0]][0], q[e[0]][1]); ctx.lineTo(q[e[1]][0], q[e[1]][1]); });
      var mid = P(o.cx + Math.cos(o.yaw) * o.l / 2, o.cy + Math.sin(o.yaw) * o.l / 2, o.h / 2), front = P(o.cx + Math.cos(o.yaw) * (o.l / 2 + 1.2), o.cy + Math.sin(o.yaw) * (o.l / 2 + 1.2), o.h / 2);
      if (mid && front) { ctx.moveTo(mid[0], mid[1]); ctx.lineTo(front[0], front[1]); }
      ctx.stroke();
      if (on) { ctx.fillStyle = col; ctx.font = '12px "JetBrains Mono", monospace'; ctx.fillText(o.cls + ' ' + o.id, q[4][0] + 4, q[4][1] - 6); }
    });
  }

  function inPoly(x, y, pts) { var c = false; for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) { if ((pts[i][1] > y) !== (pts[j][1] > y) && x < (pts[j][0] - pts[i][0]) * (y - pts[i][1]) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c; } return c; }

  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function panel() {
    var L = live(), sel = L.find(function (o) { return o.id === s.sel; });
    $('obj-count').textContent = 'Objects · ' + L.length;
    $('objects').innerHTML = L.map(function (o) {
      return '<button class="list-btn" data-obj="' + o.id + '" aria-current="' + (o.id === s.sel) + '"><span class="sw" style="border-color:' + CLS[o.cls].c + '"></span><span style="flex:1">' + o.cls + ' ' + o.id + '</span><span class="mono faint" style="font-size:11px">' + Math.hypot(o.cx, o.cy).toFixed(1) + ' m</span></button>';
    }).join('');
    $('props').hidden = !sel;
    if (sel) {
      $('sel-name').textContent = sel.cls + ' ' + sel.id;
      $('classes').innerHTML = Object.keys(CLS).map(function (k) {
        var on = sel.cls === k, c = CLS[k].c;
        return '<button class="chip" data-cls="' + k + '" aria-pressed="' + on + '" style="border-color:' + c + ';' + (on ? 'background:' + c + ';color:#0D1014;font-weight:600' : 'color:' + c) + '">' + k + '</button>';
      }).join('');
      var fields = [['x', 'Position x', sel.cx.toFixed(1) + ' m'], ['y', 'Position y', sel.cy.toFixed(1) + ' m'], ['l', 'Length', sel.l.toFixed(1) + ' m'], ['w', 'Width', sel.w.toFixed(1) + ' m'], ['yaw', 'Heading', Math.round(((sel.yaw * 180 / Math.PI) % 360 + 360) % 360) + '°']];
      $('fields').innerHTML = fields.map(function (f) {
        return '<div class="field"><span>' + f[1] + '</span><button class="tb" data-nudge="' + f[0] + ':-1" aria-label="Decrease ' + esc(f[1]) + '">−</button><output>' + f[2] + '</output><button class="tb" data-nudge="' + f[0] + ':1" aria-label="Increase ' + esc(f[1]) + '">+</button></div>';
      }).join('');
    }
    $('frame-label').textContent = 'Frame ' + String(s.frame + 1).padStart(2, '0') + ' / 40';
    $('scrub').value = s.frame;
    $('play').textContent = s.playing ? 'Pause' : 'Play';
    var top = s.el > 1.5;
    $('view-top').setAttribute('aria-pressed', top); $('view-persp').setAttribute('aria-pressed', !top);
  }
  function render() { draw(); panel(); }
  function update(fn) { s.objs = s.objs.map(function (o) { return o.id === s.sel ? fn(Object.assign({}, o)) : o; }); render(); }

  $('legend').innerHTML = Object.keys(CLS).map(function (k) { return '<span><span class="sw" style="border-color:' + CLS[k].c + '"></span>' + k + '</span>'; }).join('');

  // camera: drag to orbit, click to select
  var drag = null, moved = 0;
  canvas.addEventListener('pointerdown', function (e) { drag = [e.clientX, e.clientY]; moved = 0; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var dx = e.clientX - drag[0], dy = e.clientY - drag[1]; drag = [e.clientX, e.clientY]; moved += Math.abs(dx) + Math.abs(dy);
    s.az -= dx * 0.008; s.el = Math.min(1.5705, Math.max(0.12, s.el + dy * 0.006)); draw(); panel();
  });
  canvas.addEventListener('pointerup', function (e) {
    drag = null;
    if (moved > 4) return;
    var r = canvas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
    for (var i = projected.length - 1; i >= 0; i--) {
      var p = projected[i];
      if (FACES.some(function (f) { return inPoly(x, y, f.map(function (k) { return p.q[k]; })); })) { s.sel = p.id; render(); return; }
    }
  });
  canvas.addEventListener('wheel', function (e) { e.preventDefault(); s.dist = Math.min(90, Math.max(18, s.dist + Math.sign(e.deltaY) * 3)); draw(); }, { passive: false });

  function stop() { clearInterval(timer); timer = null; s.playing = false; }
  $('labeler').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var id = b.id;
    if (id === 'add') { s.objs.push(obj(s.nextId, 'Car', 4, -3.5, 0, 0)); s.sel = s.nextId++; render(); }
    else if (id === 'del') { s.objs = s.objs.filter(function (o) { return o.id !== s.sel; }); s.sel = null; render(); }
    else if (id === 'view-top') { s.el = 1.5705; s.az = Math.PI / 2; render(); }
    else if (id === 'view-persp') { s.el = 0.55; s.az = -0.6; render(); }
    else if (id === 'zin') { s.dist = Math.max(18, s.dist - 6); render(); }
    else if (id === 'zout') { s.dist = Math.min(90, s.dist + 6); render(); }
    else if (id === 'prev') { stop(); s.frame = Math.max(0, s.frame - 1); render(); }
    else if (id === 'next') { stop(); s.frame = Math.min(39, s.frame + 1); render(); }
    else if (id === 'play') {
      if (s.playing) stop();
      else { s.playing = true; timer = setInterval(function () { s.frame = (s.frame + 1) % 40; render(); }, 120); }
      render();
    }
    else if (b.dataset.obj) { s.sel = +b.dataset.obj; render(); }
    else if (b.dataset.cls) { var k = b.dataset.cls; update(function (o) { o.cls = k; o.l = CLS[k].l; o.w = CLS[k].w; o.h = CLS[k].h; return o; }); }
    else if (b.dataset.nudge) {
      var p = b.dataset.nudge.split(':'), d = +p[1];
      update(function (o) {
        if (p[0] === 'x') o.x += d * 0.5; else if (p[0] === 'y') o.y += d * 0.5;
        else if (p[0] === 'l') o.l = Math.max(0.3, o.l + d * 0.2); else if (p[0] === 'w') o.w = Math.max(0.3, o.w + d * 0.1);
        else o.yaw += d * Math.PI / 36;
        return o;
      });
    }
  });
  $('scrub').addEventListener('input', function (e) { stop(); s.frame = +e.target.value; render(); });
  window.addEventListener('resize', draw);
  if (document.fonts) document.fonts.ready.then(draw);
  render();
})();
