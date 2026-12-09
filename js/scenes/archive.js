/* Scene: archive — a registrar's archive (skin: scraper / "Crawler").
 * Towering aisles of labelled catalogue boxes receding into cool gloom, a rolling ladder, a reading table
 * under a green banker's lamp, and loose pages drifting up beside little spreadsheet-cell motes.
 * Plain script, three.js r147. */
(function () {
  'use strict';
  var T;

  // ---------------------------------------------------------------- helpers
  function lin(h) { return new T.Color(h).convertSRGBToLinear(); }
  function std(h, o) {
    o = o || {};
    // matte Lambert by default: no specular sheen from the stage's strong back rims on floors/walls
    var m = o.pbr ? new T.MeshStandardMaterial({ color: lin(h), flatShading: !o.smooth, roughness: o.r != null ? o.r : 0.88, metalness: o.m || 0 })
      : new T.MeshLambertMaterial({ color: lin(h), flatShading: !o.smooth });
    if (o.e) { m.emissive = lin(o.e); m.emissiveIntensity = o.ei != null ? o.ei : 1; }
    if (o.map) m.map = o.map;
    if (o.vc) m.vertexColors = true;
    if (o.op != null) { m.transparent = true; m.opacity = o.op; m.depthWrite = false; }
    if (o.ds) m.side = T.DoubleSide;
    return m;
  }
  function basic(h, o) {
    o = o || {};
    var m = new T.MeshBasicMaterial({ color: lin(h) });
    if (o.map) m.map = o.map;
    if (o.vc) m.vertexColors = true;
    if (o.fog === false) m.fog = false;
    if (o.op != null || o.add) { m.transparent = true; m.opacity = o.op != null ? o.op : 1; m.depthWrite = false; }
    if (o.add) m.blending = T.AdditiveBlending;
    if (o.ds) m.side = T.DoubleSide;
    if (o.back) m.side = T.BackSide;
    return m;
  }
  function tex(w, h, draw) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4;
    return t;
  }
  function V(a) { return new T.Vector3(a[0], a[1], a[2]); }
  function mtx(pos, rot, scl) {
    return new T.Matrix4().compose(V(pos || [0, 0, 0]), new T.Quaternion().setFromEuler(new T.Euler(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0)), V(scl || [1, 1, 1]));
  }
  // merge many coloured primitives into one non-indexed, vertex-coloured geometry (one draw call)
  function Merge() { this.p = []; }
  Merge.prototype.add = function (g, col, pos, rot, scl, uvs) {
    var gg = g.index ? g.toNonIndexed() : g.clone();
    gg.applyMatrix4(mtx(pos, rot, scl));
    if (uvs && gg.attributes.uv) { var u = gg.attributes.uv; for (var i = 0; i < u.count; i++) u.setXY(i, uvs[2] + u.getX(i) * uvs[0], uvs[3] + u.getY(i) * uvs[1]); }
    this.p.push([gg, lin(col)]); g.dispose();
    return this;
  };
  Merge.prototype.geo = function () {
    var n = 0; this.p.forEach(function (x) { n += x[0].attributes.position.count; });
    var pos = new Float32Array(n * 3), col = new Float32Array(n * 3), o = 0;
    this.p.forEach(function (x) {
      var a = x[0].attributes.position.array, c = x[1];
      pos.set(a, o * 3);
      for (var i = 0; i < a.length / 3; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
      o += a.length / 3; x[0].dispose();
    });
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    if (this.p.length && this.p.every(function (x) { return x[0].attributes.uv; })) {
      var uv = new Float32Array(n * 2), q = 0;
      this.p.forEach(function (x) { uv.set(x[0].attributes.uv.array, q * 2); q += x[0].attributes.position.count; });
      g.setAttribute('uv', new T.BufferAttribute(uv, 2));
    }
    g.computeVertexNormals();
    return g;
  };
  Merge.prototype.mesh = function (o) { o = o || {}; o.vc = true; return new T.Mesh(this.geo(), std('#ffffff', o)); };
  function box(w, h, d) { return new T.BoxGeometry(w, h, d); }
  function cyl(rt, rb, h, s, open) { return new T.CylinderGeometry(rt, rb, h, s || 8, 1, !!open); }
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function seg(p, a, d) { return clamp01((p - a) / d); }
  function outBack(x) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
  function outCubic(x) { return 1 - Math.pow(1 - x, 3); }
  function inBack(x) { var c1 = 1.70158; return (c1 + 1) * x * x * x - c1 * x * x; }
  function inCubic(x) { return x * x * x; }
  // enter/exit driver: anime.js when present (else ctx.tween, else self-driven from update)
  function drive(ctx, st, ms, apply, done) {
    if (st.run) { var prev = st.run; st.run = null; if (prev.anim && prev.anim.pause) try { prev.anim.pause(); } catch (e) {} prev.end(true); }
    var o = { p: 0 }, fin = false, run = { o: o, ms: ms, el: 0, self: false, apply: apply };
    function end() {
      if (fin) return; fin = true; o.p = 1; apply(1);
      if (st.run === run) st.run = null;
      if (done) done();
    }
    run.end = end; st.run = run;
    if (ctx.reducedMotion || ms <= 0) { end(); return; }
    apply(0);
    var A = ctx.anime;
    try {
      if (A && typeof A.animate === 'function') {
        run.anim = A.animate(o, { p: [0, 1], duration: ms, ease: 'linear', onUpdate: function () { if (!fin) apply(o.p); }, onComplete: end });
        return;
      }
      if (ctx.tween) { var pr = ctx.tween(o, { p: 1 }, ms, 'linear'); if (pr && pr.then) { pr.then(end, end); return; } }
    } catch (e) { /* fall through to self-driving */ }
    run.self = true;
  }
  function tickRun(st, dt) {
    var r = st.run; if (!r) return;
    r.el += dt * 1000;
    if (r.self) r.o.p = Math.min(1, r.el / r.ms);
    r.apply(r.o.p);
    if ((r.self && r.o.p >= 1) || r.el > r.ms + 450) r.end();
  }
  // sky dome: vertex colours by elevation, warmed toward the sun's azimuth
  function skyDome(radius, stops, sunDir, warm, warmK) {
    var g = new T.SphereGeometry(radius, 32, 16);
    var p = g.attributes.position, col = new Float32Array(p.count * 3), v = new T.Vector3(), c = new T.Color(), c2 = new T.Color();
    var cs = stops.map(function (s) { return [s[0], lin(s[1])]; }), wc = lin(warm);
    for (var i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      var e = v.y, j = 0;
      while (j < cs.length - 2 && e > cs[j + 1][0]) j++;
      var a = cs[j], b = cs[j + 1], k = clamp01((e - a[0]) / (b[0] - a[0]));
      c.copy(a[1]).lerp(b[1], k);
      var az = Math.max(0, v.x * sunDir.x + v.z * sunDir.z) / Math.max(1e-3, Math.hypot(v.x, v.z));
      var wk = Math.pow(az, 6) * Math.max(0, 1 - Math.abs(e) * 3.2) * warmK;
      c2.copy(c).lerp(wc, clamp01(wk));
      col[i * 3] = c2.r; col[i * 3 + 1] = c2.g; col[i * 3 + 2] = c2.b;
    }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    var m = new T.Mesh(g, basic('#ffffff', { vc: true, fog: false, back: true }));
    m.material.depthWrite = false; m.renderOrder = -10; m.frustumCulled = false;
    return m;
  }
  function glowTex() {
    return tex(128, 128, function (c, w, h) {
      var g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.45)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.08)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    });
  }
  function sprite(map, col, size, op, fog) {
    var s = new T.Sprite(new T.SpriteMaterial({ map: map, color: lin(col), transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false, fog: fog !== false }));
    s.scale.set(size, size, 1); return s;
  }
  // a quad with per-vertex alpha (light shafts, floor light pools)
  function alphaQuad(pts, alphas, colHex) {
    var c = lin(colHex), pos = [], col = [];
    [[0, 1, 2], [0, 2, 3]].forEach(function (tri) { tri.forEach(function (i) { pos.push(pts[i][0], pts[i][1], pts[i][2]); col.push(c.r, c.g, c.b, alphas[i]); }); });
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 4));
    var m = new T.Mesh(g, basic('#ffffff', { vc: true, add: true, ds: true }));
    m.renderOrder = 5;
    return m;
  }

  // ---------------------------------------------------------------- textures
  var BOXCOL = ['#8a7050', '#4a5870', '#5a3436', '#46503a', '#9a927e', '#36425a'];
  function stripTex() {
    // one shelf level of catalogue boxes, tiles along the shelf
    return tex(512, 128, function (c, W, H) {
      var R = rng(5), x = 0;
      c.fillStyle = '#0d0b0c'; c.fillRect(0, 0, W, H);
      while (x < W) {
        var w = 26 + Math.floor(R() * 30), h = 78 + Math.floor(R() * 38), col = BOXCOL[Math.floor(R() * BOXCOL.length)];
        if (x + w > W) w = W - x;
        if (R() < 0.08) { x += w; continue; }                       // a gap where a box was pulled
        c.fillStyle = col; c.fillRect(x + 1, H - h, w - 2, h);
        c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x + w - 4, H - h, 3, h);
        if (w > 18) {
          c.fillStyle = '#b8b2a4'; c.fillRect(x + 5, H - h + 12, w - 11, 20);
          c.fillStyle = '#5a5048'; c.fillRect(x + 8, H - h + 17, w - 18, 2); c.fillRect(x + 8, H - h + 23, (w - 18) * 0.6, 2);
          c.fillStyle = 'rgba(0,0,0,0.45)'; c.beginPath(); c.ellipse(x + w / 2, H - h + 48, Math.min(7, w / 4), 3, 0, 0, 6.3); c.fill();
        }
        x += w;
      }
      var g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(0.4, 'rgba(0,0,0,0.15)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    });
  }
  function labelTex() {
    return tex(64, 64, function (c, W, H) {
      c.fillStyle = '#d8d0c4'; c.fillRect(0, 0, W, H);
      c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(0, 0, W, 3); c.fillRect(0, H - 3, W, 3);
      c.fillStyle = '#fbf6ea'; c.fillRect(12, 10, 40, 18);
      c.fillStyle = '#5a5048'; c.fillRect(16, 15, 30, 2); c.fillRect(16, 21, 20, 2);
      c.fillStyle = 'rgba(20,10,10,0.55)'; c.beginPath(); c.ellipse(32, 42, 9, 4, 0, 0, 6.3); c.fill();
    });
  }
  function paperTex() {
    // left half: a course web page; right half: the same data as a spreadsheet
    return tex(256, 128, function (c, W, H) {
      c.fillStyle = '#f2ede2'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#7a2a2a'; c.fillRect(6, 6, 116, 14);
      c.fillStyle = '#f2ede2'; c.fillRect(10, 11, 30, 4);
      c.fillStyle = '#3a3a44';
      for (var i = 0; i < 9; i++) c.fillRect(10, 28 + i * 10, 40 + ((i * 37) % 60), 3);
      c.fillStyle = '#3a6ad0'; c.fillRect(10, 118, 30, 3);
      var x0 = 134, y0 = 6, cw = 22, ch = 12;
      c.fillStyle = '#ffb347'; c.fillRect(x0, y0, 5 * cw, ch);
      c.strokeStyle = '#7a8090'; c.lineWidth = 1;
      for (var r = 0; r <= 9; r++) { c.beginPath(); c.moveTo(x0, y0 + r * ch + 0.5); c.lineTo(x0 + 5 * cw, y0 + r * ch + 0.5); c.stroke(); }
      for (var k = 0; k <= 5; k++) { c.beginPath(); c.moveTo(x0 + k * cw + 0.5, y0); c.lineTo(x0 + k * cw + 0.5, y0 + 9 * ch); c.stroke(); }
      c.fillStyle = '#3a3a44';
      for (r = 1; r < 9; r++) for (k = 0; k < 5; k++) c.fillRect(x0 + k * cw + 3, y0 + r * ch + 5, 6 + ((r * 7 + k * 5) % 12), 2);
    });
  }

  // ---------------------------------------------------------------- build
  var SH_H = 8.2, LV = 8, LV_H = SH_H / (LV + 0.6), DEPTH = 1.2, CLEAR = 8.9;
  function build(ctx) {
    T = ctx.THREE;
    var root = ctx.root, low = ctx.quality === 'low', R = rng(77);
    var st = { t: 0, run: null, flutter: 0, rows: [], pop: [], papers: [], mode: 'idle' };
    var strip = stripTex(), label = labelTex(), glow = glowTex(), paper = paperTex();
    strip.wrapS = T.RepeatWrapping;
    var dm = new T.Object3D();

    // --- lights ---
    var moon = new T.DirectionalLight(lin('#7ea6ff'), 0.55); moon.position.set(-6, 12, -3); moon.userData.sceneLight = true; root.add(moon);
    var deep = new T.PointLight(lin('#5f8cff'), 2.4, 18, 2); deep.position.set(0, 5.5, -15); deep.userData.sceneLight = true; root.add(deep);
    var lamp = new T.PointLight(lin('#ffb25e'), 2.6, 8, 2); lamp.userData.sceneLight = true;
    st.lights = [[moon, 0.55], [deep, 2.4], [lamp, 2.6]];

    // --- floor + rug ---
    var fl = new Merge();
    fl.add(new T.PlaneGeometry(44, 52), '#221e24', [0, 0, -10], [-Math.PI / 2, 0, 0]);
    for (var i = -10; i <= 10; i++) fl.add(box(0.04, 0.004, 52), '#201a1c', [i * 2.0, 0.002, -10]);      // board seams
    fl.add(new T.CircleGeometry(2.6, 32), '#1e1a24', [0, 0.006, 0], [-Math.PI / 2, 0, 0]);
    fl.add(new T.RingGeometry(2.3, 2.38, 32), '#4a3a2c', [0, 0.008, 0], [-Math.PI / 2, 0, 0]);
    fl.add(new T.PlaneGeometry(2.4, 24), '#2a1c24', [0, 0.005, -21], [-Math.PI / 2, 0, 0]);             // aisle runner
    root.add(fl.mesh());

    // --- shelf rows: run along z, central aisle behind the robot; a clearing of radius CLEAR around it ---
    var rowXs = [2.6, 6.2, 9.8, 13.4];
    var nBoxRow = low ? 14 : 26;
    rowXs.forEach(function (ax, ri) {
      [-1, 1].forEach(function (side) {
        var x = ax * side, outer = Math.abs(x) + DEPTH / 2;
        var z0 = outer >= CLEAR ? 2.5 : -Math.sqrt(CLEAR * CLEAR - outer * outer);
        z0 = Math.min(z0, 2.5);
        var z1 = -33, L = z0 - z1, zc = (z0 + z1) / 2;
        var row = new T.Group(); row.position.x = x; root.add(row);
        var sm = new Merge(), WOOD = '#2c1f1c', WOOD2 = '#3a2a24';
        sm.add(box(0.06, SH_H, L), '#1a1414', [0, SH_H / 2, zc]);                                         // centre divider
        for (var lv = 0; lv <= LV; lv++) sm.add(box(DEPTH, 0.07, L), WOOD2, [0, 0.12 + lv * LV_H, zc]);
        for (var u = z0; u >= z1 - 0.01; u -= 2.6) sm.add(box(DEPTH + 0.06, SH_H, 0.1), WOOD, [0, SH_H / 2, u]);
        sm.add(box(DEPTH + 0.2, 0.25, L + 0.2), WOOD, [0, SH_H + 0.1, zc]);                             // cornice
        sm.add(box(DEPTH + 0.1, 0.14, L), '#140f0f', [0, 0.07, zc]);                                     // kick plate
        // end panel facing the robot, with a brass plate
        sm.add(box(DEPTH + 0.1, SH_H, 0.08), WOOD2, [0, SH_H / 2, z0 + 0.04]);
        sm.add(box(0.5, 0.32, 0.03), '#b08a48', [0, 4.6, z0 + 0.095]);
        sm.add(box(0.36, 0.05, 0.035), '#3a2a18', [0, 4.63, z0 + 0.1]);
        row.add(sm.mesh());
        // box faces on both sides of every level (texture strips)
        var bf = new Merge();
        for (lv = 0; lv < LV; lv++) {
          var y = 0.12 + lv * LV_H + LV_H / 2 + 0.02;
          [-1, 1].forEach(function (f) {
            var pl = new T.PlaneGeometry(L - 0.1, LV_H - 0.08);
            var off = (lv * 0.37 + (f > 0 ? 0.5 : 0) + ri * 0.21) % 1;
            bf.add(pl, '#ffffff', [f * (DEPTH / 2 - 0.12), y, zc], [0, f * Math.PI / 2, 0], null, [L / 3.2, 1, off, 0]);
          });
        }
        var faces = new T.Mesh(bf.geo(), std('#ffffff', { vc: true, map: strip }));
        row.add(faces);
        row.userData = { x: x, z0: z0, inner: ri === 0 };
        st.rows.push(row);
        // inner rows: real boxes on the aisle-facing side near the front (pop into place on enter)
        if (ri === 0) {
          var face = -side, cnt = 0, list = [];
          for (lv = 0; lv < 6; lv++) {
            var zz = z0 - 0.4;
            while (zz > z0 - 0.4 - nBoxRow * 0.47 && zz > z1 + 1) {
              var bw = 0.36 + R() * 0.12;
              if (R() > 0.1) list.push({ y: 0.12 + lv * LV_H + 0.035, z: zz - bw / 2, w: bw, h: 0.5 + R() * 0.25, out: R() * R() * 0.25, tilt: R() < 0.06 ? (R() - 0.5) * 0.5 : 0, c: BOXCOL[Math.floor(R() * BOXCOL.length)], lv: lv });
              zz -= bw + 0.03;
            }
          }
          var bm = new T.InstancedMesh(box(1, 1, 1), std('#ffffff', { map: label }), list.length);
          list.forEach(function (b, k) { bm.setColorAt(k, lin(b.c)); });
          bm.userData = { list: list, face: face };
          row.add(bm); row.userData.boxes = bm;
          placeBoxes(bm, 1, null);
        }
      });
    });

    // --- rolling ladder on the right inner row ---
    var lad = new Merge(), LW = '#5a3a26';
    var lr = new T.Group(); lr.position.set(2.6 - DEPTH / 2 - 0.05, 0, -11.5); root.add(lr); st.ladder = lr;
    var lean = Math.atan2(1.3, 7.9);
    [-0.32, 0.32].forEach(function (zz) { lad.add(box(0.07, 8.0, 0.08), LW, [-0.65, 3.95, zz], [0, 0, -lean]); });
    for (i = 0; i < 18; i++) { var yy = 0.35 + i * 0.42; lad.add(box(0.07, 0.04, 0.66), '#7a5a3a', [-1.3 + (yy / 7.9) * 1.3, yy, 0]); }
    [-0.32, 0.32].forEach(function (zz) { lad.add(cyl(0.08, 0.08, 0.05, 8), '#1a1a1a', [-1.3, 0.08, zz], [Math.PI / 2, 0, 0]); lad.add(box(0.12, 0.1, 0.05), '#b08a48', [0.0, 7.85, zz]); });
    lr.add(lad.mesh());
    var rail = new Merge();
    rail.add(cyl(0.035, 0.035, 26, 6), '#b08a48', [2.6 - DEPTH / 2 - 0.02, 7.85, -21], [Math.PI / 2, 0, 0]);
    var railM = rail.mesh(); root.add(railM);
    st.rows.forEach(function (rw) { if (rw.userData.x > 0 && rw.userData.inner) rw.attach(railM); });
    st.pop.push({ g: lr, d: 0.45, kind: 'roll', z: -11.5 });

    // --- reading table with a green banker's lamp (front left) ---
    var tb = new Merge(), TW = '#3e2a22';
    tb.add(box(2.6, 0.1, 1.3), TW, [0, 1.05, 0]);
    [[-1.15, -0.5], [1.15, -0.5], [-1.15, 0.5], [1.15, 0.5]].forEach(function (l) { tb.add(box(0.1, 1.0, 0.1), TW, [l[0], 0.5, l[1]]); });
    tb.add(box(2.3, 0.12, 0.08), TW, [0, 0.92, 0.55]);
    tb.add(box(0.7, 0.04, 0.5), '#e8e0cc', [0.25, 1.12, 0.05], [0, 0.2, 0]);          // open ledger
    tb.add(box(0.05, 0.05, 0.5), '#6a3a30', [0.25, 1.13, 0.05], [0, 0.2, 0]);
    tb.add(box(0.5, 0.18, 0.36), '#56667c', [-0.6, 1.19, -0.25], [0, -0.3, 0]);       // stacked books
    tb.add(box(0.46, 0.14, 0.33), '#6e3a36', [-0.58, 1.35, -0.25], [0, -0.1, 0]);
    // lamp: brass base, stem, green shade
    tb.add(cyl(0.16, 0.18, 0.05, 10), '#b08a48', [0.85, 1.13, -0.3]);
    tb.add(cyl(0.025, 0.025, 0.42, 6), '#b08a48', [0.85, 1.35, -0.3]);
    tb.add(cyl(0.08, 0.3, 0.2, 10, true), '#1f5a3e', [0.85, 1.6, -0.3], [0, 0, 0], [1, 1, 0.6]);
    var table = new T.Group(); table.add(tb.mesh({ ds: true }));
    var tbulb = new T.Mesh(new T.SphereGeometry(0.07, 8, 6), basic('#ffe0a8')); tbulb.position.set(0.85, 1.5, -0.3); table.add(tbulb);
    lamp.position.set(0.85, 1.45, -0.3); table.add(lamp);
    var lglow = sprite(glow, '#ffb25e', 1.6, 0.6); lglow.position.set(0.85, 1.45, -0.3); table.add(lglow);
    var lpool = new T.Mesh(new T.PlaneGeometry(4.5, 4.5), basic('#ffa850', { map: glow, add: true, op: 0.3 }));
    lpool.rotation.x = -Math.PI / 2; lpool.position.set(0.6, 0.02, -0.2); table.add(lpool);
    st.lampGlow = lglow; st.lampBulb = tbulb; st.lampPool = lpool;
    // chair
    var ch = new Merge();
    ch.add(box(0.6, 0.07, 0.6), TW, [0, 0.62, 0]); ch.add(box(0.6, 0.8, 0.07), TW, [0, 1.05, 0.28]);
    [[-0.26, -0.26], [0.26, -0.26], [-0.26, 0.26], [0.26, 0.26]].forEach(function (l) { ch.add(box(0.06, 0.62, 0.06), TW, [l[0], 0.31, l[1]]); });
    var chair = ch.mesh(); chair.position.set(0.3, 0, 0.95); chair.rotation.y = 0.3; table.add(chair);
    table.position.set(-4.2, 0, 0.4); table.rotation.y = 0.35; root.add(table);
    st.pop.push({ g: table, d: 0.0, kind: 'pop' });

    // --- card catalogue cabinet (front right) ---
    var cc = new Merge(), CW = '#4a3226';
    cc.add(box(1.7, 1.5, 0.9), CW, [0, 0.95, 0]);
    cc.add(box(1.8, 0.1, 1.0), '#3a261e', [0, 1.75, 0]);
    [[-0.75, -0.35], [0.75, -0.35], [-0.75, 0.35], [0.75, 0.35]].forEach(function (l) { cc.add(box(0.08, 0.2, 0.08), CW, [l[0], 0.1, l[1]]); });
    for (var r2 = 0; r2 < 5; r2++) for (var k2 = 0; k2 < 4; k2++) {
      var dx = -0.6 + k2 * 0.4, dy = 0.36 + r2 * 0.27;
      cc.add(box(0.36, 0.23, 0.03), '#5a3e2e', [dx, dy, 0.46]);
      cc.add(box(0.12, 0.05, 0.03), '#c8a050', [dx, dy + 0.02, 0.48]);
    }
    cc.add(box(0.36, 0.23, 0.5), '#5a3e2e', [-0.2, 0.36 + 2 * 0.27, 0.62]);              // a drawer pulled out
    for (i = 0; i < 6; i++) cc.add(box(0.3, 0.2, 0.012), '#e8dfca', [-0.2, 0.43 + 2 * 0.27, 0.45 + i * 0.07]);
    var cab = cc.mesh(); var cabG = new T.Group(); cabG.add(cab); cabG.position.set(3.7, 0, -1.0); cabG.rotation.y = -0.45; root.add(cabG);
    st.pop.push({ g: cabG, d: 0.08, kind: 'pop' });

    // --- book trolley with boxes (right, mid) ---
    var tr = new Merge();
    tr.add(box(1.4, 0.06, 0.6), '#4a4e58', [0, 0.35, 0]); tr.add(box(1.4, 0.06, 0.6), '#4a4e58', [0, 0.95, 0]);
    [[-0.66, -0.26], [0.66, -0.26], [-0.66, 0.26], [0.66, 0.26]].forEach(function (l) { tr.add(box(0.04, 1.0, 0.04), '#4a4e58', [l[0], 0.55, l[1]]); tr.add(cyl(0.06, 0.06, 0.04, 8), '#111', [l[0], 0.06, l[1]], [Math.PI / 2, 0, 0]); });
    tr.add(box(0.42, 0.5, 0.5), BOXCOL[0], [-0.4, 1.23, 0]); tr.add(box(0.42, 0.45, 0.5), BOXCOL[1], [0.08, 1.2, 0]);
    tr.add(box(0.4, 0.3, 0.5), BOXCOL[4], [0.5, 0.53, 0]); tr.add(box(0.42, 0.5, 0.5), BOXCOL[2], [0.0, 0.63, 0]);
    var trolley = tr.mesh(); var trG = new T.Group(); trG.add(trolley); trG.position.set(5.6, 0, -4.4); trG.rotation.y = 0.9; root.add(trG);
    st.pop.push({ g: trG, d: 0.16, kind: 'pop' });
    // floor stacks of boxes (left, mid)
    var fs = new Merge();
    fs.add(box(0.5, 0.5, 0.7), BOXCOL[0], [0, 0.25, 0]); fs.add(box(0.5, 0.5, 0.7), BOXCOL[3], [0.05, 0.75, 0.02], [0, 0.1, 0]);
    fs.add(box(0.5, 0.45, 0.7), BOXCOL[4], [0.6, 0.225, 0.1], [0, -0.2, 0]);
    var fsG = new T.Group(); fsG.add(fs.mesh()); fsG.position.set(-5.6, 0, -4.6); root.add(fsG);
    st.pop.push({ g: fsG, d: 0.22, kind: 'pop' });

    // --- pendant lamps receding down the aisle ---
    var pl2 = new Merge(), lampZs = [-14, -20, -26, -32];
    lampZs.forEach(function (z) {
      pl2.add(box(0.02, 4, 0.02), '#0b0b0d', [0, 8.2, z]);
      pl2.add(cyl(0.08, 0.42, 0.3, 10, true), '#1f4a38', [0, 6.1, z]);
    });
    root.add(pl2.mesh({ ds: true }));
    var lbp = []; lampZs.forEach(function (z) { lbp.push(0, 5.98, z); });
    var lbg = new T.BufferGeometry(); lbg.setAttribute('position', new T.Float32BufferAttribute(lbp, 3));
    st.aisleGlow = new T.Points(lbg, new T.PointsMaterial({ map: glow, color: lin('#ffb870'), size: 1.6, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    root.add(st.aisleGlow);

    // --- cool light shafts from skylights down the aisles ---
    st.shafts = new T.Group(); root.add(st.shafts);
    [[0, -12, 1.6], [0, -23, 1.6], [-4.4, -16, 1.2], [4.4, -9, 1.2], [-8, -12, 1.1], [8, -20, 1.1]].slice(0, low ? 3 : 6).forEach(function (s, k) {
      var x = s[0], z = s[1], w = s[2];
      st.shafts.add(alphaQuad([[x - w / 2 - 1.2, 11, z - 1.6], [x + w / 2 - 1.2, 11, z - 1.6], [x + w / 2 + 0.8, 0.02, z + 1.4], [x - w / 2 + 0.8, 0.02, z + 1.4]],
        [0.2, 0.2, 0.05, 0.05], k % 2 ? '#6f98ff' : '#8aa8ff'));
    });

    // --- the front wall (seen on orbits): tall arched windows with night light ---
    var fw = new Merge();
    fw.add(box(36, 11, 0.4), '#1c1c24', [0, 5.5, 13]);
    [-9, -3, 3, 9].forEach(function (x) {
      fw.add(box(2.6, 6, 0.1), '#3a5a8c', [x, 4.6, 12.75]);
      fw.add(new T.CircleGeometry(1.3, 12, 0, Math.PI), '#3a5a8c', [x, 7.6, 12.74], [0, Math.PI, 0]);
      fw.add(box(0.1, 7.3, 0.14), '#141418', [x, 5.2, 12.7]); fw.add(box(2.6, 0.1, 0.14), '#141418', [x, 4.6, 12.7]);
    });
    root.add(fw.mesh({ e: '#1a2c58', ei: 0.9 }));

    // --- floating paper sheets (half web pages, half spreadsheet rows) ---
    var nP = low ? 9 : 18, pmat = std('#e8e2d6', { map: paper, ds: true, e: '#3a3020', ei: 0.35 });
    for (i = 0; i < nP; i++) {
      var g = new T.PlaneGeometry(0.42, 0.55);
      var uv = g.attributes.uv, half = i % 2;
      for (k2 = 0; k2 < uv.count; k2++) uv.setXY(k2, uv.getX(k2) * 0.5 + half * 0.5, uv.getY(k2));
      var m = new T.Mesh(g, pmat);
      var a = R() * 6.283, rd = 1.8 + R() * 5;
      m.userData = { x: Math.cos(a) * rd, z: Math.sin(a) * rd * 0.8 - 3.5, y0: R() * 7, sp: 0.18 + R() * 0.2, ph: R() * 6.3, rx: R() * 3, ry: R() * 3 };
      root.add(m); st.papers.push(m);
    }
    // data-grid motes (little squares rising)
    var nM = low ? 50 : 110, mp = new Float32Array(nM * 3), mc = new Float32Array(nM * 3);
    st.motes = [];
    for (i = 0; i < nM; i++) {
      st.motes.push([(R() - 0.5) * 9, R() * 8, -R() * 16 + 3, 0.15 + R() * 0.35, R() * 6.3]);
      var col = lin(R() < 0.55 ? '#ffb347' : '#7fd0ff'); mc[i * 3] = col.r; mc[i * 3 + 1] = col.g; mc[i * 3 + 2] = col.b;
    }
    var mg = new T.BufferGeometry(); mg.setAttribute('position', new T.BufferAttribute(mp, 3)); mg.setAttribute('color', new T.BufferAttribute(mc, 3));
    st.moteMat = new T.PointsMaterial({ size: 0.06, vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false, blending: T.AdditiveBlending });
    st.motePts = new T.Points(mg, st.moteMat); root.add(st.motePts);

    apply(st, 'idle', 1);
    return st;
  }

  // place (and scale) the real boxes of an inner row; k(b, i) -> 0..1 per box (null = all 1)
  function placeBoxes(bm, all, kf) {
    var dm = placeBoxes.dm || (placeBoxes.dm = new T.Object3D()), list = bm.userData.list, face = bm.userData.face;
    for (var i = 0; i < list.length; i++) {
      var b = list[i], k = kf ? kf(b, i) : all;
      var e = Math.max(0.001, k);
      dm.position.set(face * (DEPTH / 2 - 0.45 + 0.02 + b.out + (1 - Math.min(1, k)) * 0.6), b.y + b.h * e / 2, b.z);
      dm.rotation.set(b.tilt, face > 0 ? 0 : Math.PI, 0);
      dm.scale.set(0.9, b.h * e, b.w * e);
      dm.updateMatrix(); bm.setMatrixAt(i, dm.matrix);
    }
    bm.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- choreography
  function apply(st, mode, p) {
    st.mode = mode; st.p = p;
    var enter = mode === 'enter', exit = mode === 'exit';
    // shelf rows slide in from the sides (outer first), inner rows last
    st.rows.forEach(function (row, i) {
      var ud = row.userData, ring = Math.floor(i / 2), sgn = ud.x > 0 ? 1 : -1, k, e;
      if (enter) { k = seg(p, (3 - ring) * 0.07, 0.5); e = outCubic(k); }
      else if (exit) { k = 1 - seg(p, 0.15 + ring * 0.05, 0.4); e = k <= 0 ? 0 : 1 - inCubic(1 - k); }
      else { k = 1; e = 1; }
      row.position.x = ud.x + sgn * (1 - e) * 7;
      row.position.y = -(1 - e) * 1.5;
      if (ud.boxes) {
        placeBoxes(ud.boxes, 1, function (b, bi) {
          var ord = (ud.z0 - b.z) / 12 + b.lv * 0.05;
          if (enter) return outBack(seg(p, 0.42 + ord * 0.55, 0.3));
          if (exit) return 1 - seg(p, ord * 0.2, 0.18);
          return 1;
        });
      }
    });
    st.pop.forEach(function (it) {
      var k = enter ? seg(p, it.d, 0.45) : exit ? 1 - seg(p, it.d * 0.5, 0.35) : 1;
      var e = enter ? outBack(k) : exit ? outCubic(k) : 1;
      if (it.kind === 'roll') { it.g.position.z = it.z - (1 - (enter ? outCubic(k) : e)) * 9; it.g.visible = k > 0.001; return; }
      it.g.visible = k > 0.001; it.g.scale.set(Math.max(0.001, e), Math.max(0.001, e), Math.max(0.001, e));
    });
    // lights come up (the reading lamp clicks on with a flicker)
    var lk = enter ? seg(p, 0.55, 0.3) : exit ? 1 - seg(p, 0.05, 0.4) : 1;
    var flick = enter && lk > 0 && lk < 1 ? (Math.sin(p * 80) > 0.1 ? 1 : 0.25) : 1;
    var ak = enter ? seg(p, 0.1, 0.8) : exit ? 1 - seg(p, 0.1, 0.5) : 1;
    st.lights[0][0].intensity = st.lights[0][1] * (0.3 + 0.7 * ak);
    st.lights[1][0].intensity = st.lights[1][1] * ak;
    st.lights[2][0].intensity = st.lights[2][1] * lk * flick;
    st.lampGlow.material.opacity = 0.6 * lk * flick; st.lampBulb.visible = lk > 0.05; st.lampPool.material.opacity = 0.3 * lk * flick;
    st.aisleGlow.material.opacity = ak;
    st.shafts.children.forEach(function (m) { m.material.opacity = ak; });
    st.paperK = enter ? seg(p, 0.6, 0.4) : exit ? 1 - seg(p, 0, 0.5) : 1;
    st.papers.forEach(function (m) { m.visible = st.paperK > 0.01; m.scale.setScalar(Math.max(0.001, st.paperK)); });
    st.moteMat.opacity = 0.75 * (enter ? seg(p, 0.5, 0.5) : exit ? 1 - seg(p, 0, 0.4) : 1);
  }

  var SCENE = {
    skins: ['scraper'],
    build: function (ctx) { var st = build(ctx); SCENE.update(0, 0, ctx, st); return st; },
    enter: function (ctx, st, done) { drive(ctx, st, 1350, function (p) { apply(st, 'enter', p); }, function () { apply(st, 'idle', 1); if (done) done(); }); },
    exit: function (ctx, st, done) { drive(ctx, st, 650, function (p) { apply(st, 'exit', p); }, done); },
    update: function (dt, t, ctx, st) {
      tickRun(st, dt);
      var calm = ctx.reducedMotion;
      if (!calm) st.t += dt;
      var tt = st.t;
      st.flutter = Math.max(0, st.flutter - dt * 0.6);
      var boost = 1 + st.flutter * 3;
      // paper sheets drift up in slow spirals, turning; wrap at the top
      st.papers.forEach(function (m, i) {
        var u = m.userData, y = (u.y0 + tt * u.sp * boost) % 8.5;
        var sw = st.flutter * 1.5;
        m.position.set(u.x + Math.sin(tt * 0.4 + u.ph) * (0.5 + sw), 0.3 + y, u.z + Math.cos(tt * 0.33 + u.ph) * (0.4 + sw));
        m.rotation.set(u.rx + tt * 0.3, u.ry + tt * 0.25 * (i % 2 ? 1 : -1), Math.sin(tt * 0.7 + u.ph) * 0.4);
        var edge = Math.min(1, y / 0.8, (8.5 - y) / 1.2);
        m.scale.setScalar(Math.max(0.001, edge * (st.paperK != null ? st.paperK : 1)));
      });
      // motes rise like little spreadsheet cells
      var pa = st.motePts.geometry.attributes.position;
      for (var i = 0; i < st.motes.length; i++) {
        var d = st.motes[i], y = (d[1] + tt * d[3] * boost) % 8;
        pa.setXYZ(i, d[0] + Math.sin(tt * 0.5 + d[4]) * 0.2, y, d[2]);
      }
      pa.needsUpdate = true;
      if (calm) return;
      if (st.mode !== 'enter' && st.mode !== 'exit') {
        var fl = 1 + 0.04 * Math.sin(tt * 7.3) * Math.sin(tt * 2.1);
        st.lights[2][0].intensity = st.lights[2][1] * fl * (1 + st.flutter * 0.4);
        st.lampGlow.material.opacity = 0.58 * fl;
        st.moteMat.opacity = 0.7 + st.flutter * 0.3;
        st.shafts.children.forEach(function (m, k) { m.material.opacity = 0.8 + 0.2 * Math.sin(tt * 0.4 + k * 1.7); });
      }
    },
    onMove: function (phase, ctx, st) { if (phase === 'start' && !ctx.reducedMotion) st.flutter = 1; },
    look: {
      background: ['#0a0f18', '#1a2432'],
      fog: { color: '#141c28', near: 9, far: 40 },
      exposure: 1.05,
      rim: 0.5
    }
  };
  if (window.HeroStage && window.HeroStage.registerScene) window.HeroStage.registerScene('archive', SCENE);
})();
