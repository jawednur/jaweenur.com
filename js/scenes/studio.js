/* Scene: studio — a design studio at dusk (skin: clearlyenergy / "Sketch").
 * Drafting table + lamp, a cork wall of pinned website mockups, a big loft window onto a rooftop
 * solar array under a dusky sky, plants, a stool. Plain script for three.js r147 (global THREE). */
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
  Merge.prototype.add = function (g, col, pos, rot, scl) {
    var gg = g.index ? g.toNonIndexed() : g.clone();
    gg.applyMatrix4(mtx(pos, rot, scl));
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
  function mockupAtlas() {
    // 4 x 3 website mockups (128 x 170 each) on a 512 x 512 sheet; paper white, ink, a few accents
    var ACC = ['#ff7a5c', '#2fa88f', '#f2b134', '#6d7cff'];
    return tex(512, 512, function (c, W, Hh) {
      c.fillStyle = '#efe9df'; c.fillRect(0, 0, W, Hh);
      var R = rng(7);
      for (var r = 0; r < 3; r++) for (var k = 0; k < 4; k++) {
        var x0 = k * 128 + 8, y0 = r * 170 + 8, w = 112, h = 154, a = ACC[(r * 4 + k) % 4], ink = '#3a3f4a';
        c.fillStyle = '#f7f3ec'; c.fillRect(x0 - 4, y0 - 4, w + 8, h + 8);
        c.strokeStyle = ink; c.lineWidth = 2; c.strokeRect(x0, y0, w, h);
        // nav bar
        c.fillStyle = ink; c.fillRect(x0 + 6, y0 + 7, 18, 6);
        for (var n = 0; n < 3; n++) c.fillRect(x0 + 58 + n * 15, y0 + 9, 10, 3);
        var kind = (r * 4 + k) % 4, y = y0 + 22;
        if (kind === 0) {           // hero with image cross + headline + button
          c.strokeRect(x0 + 6, y, w - 12, 46); c.beginPath(); c.moveTo(x0 + 6, y); c.lineTo(x0 + w - 6, y + 46); c.moveTo(x0 + w - 6, y); c.lineTo(x0 + 6, y + 46); c.stroke();
          y += 54; c.fillRect(x0 + 6, y, 70, 6); c.fillRect(x0 + 6, y + 10, 50, 4);
          c.fillStyle = a; c.fillRect(x0 + 6, y + 20, 30, 10);
          y += 40; c.fillStyle = ink; for (var j = 0; j < 3; j++) c.strokeRect(x0 + 6 + j * 34, y, 30, 28);
        } else if (kind === 1) {    // sun icon + savings chart
          c.fillStyle = a; c.beginPath(); c.arc(x0 + 26, y + 18, 11, 0, 6.3); c.fill();
          c.strokeStyle = a; for (var s = 0; s < 8; s++) { var an = s * 0.785; c.beginPath(); c.moveTo(x0 + 26 + Math.cos(an) * 14, y + 18 + Math.sin(an) * 14); c.lineTo(x0 + 26 + Math.cos(an) * 19, y + 18 + Math.sin(an) * 19); c.stroke(); }
          c.fillStyle = ink; c.fillRect(x0 + 52, y + 10, 50, 6); c.fillRect(x0 + 52, y + 20, 36, 4);
          y += 46; c.strokeStyle = ink; c.strokeRect(x0 + 6, y, w - 12, 56);
          for (var b = 0; b < 7; b++) { var bh = 10 + R() * 38; c.fillStyle = b % 2 ? a : '#9aa3b0'; c.fillRect(x0 + 12 + b * 13, y + 52 - bh, 9, bh); }
          y += 64; c.fillStyle = ink; c.fillRect(x0 + 6, y, w - 40, 4); c.fillRect(x0 + 6, y + 8, w - 26, 4);
        } else if (kind === 2) {    // two columns of cards
          c.fillStyle = ink; c.fillRect(x0 + 6, y, 60, 7); y += 14;
          for (var q = 0; q < 2; q++) for (var p2 = 0; p2 < 2; p2++) {
            var cx = x0 + 6 + q * 52, cy = y + p2 * 54;
            c.strokeStyle = ink; c.strokeRect(cx, cy, 46, 48);
            c.fillStyle = (q + p2) % 2 ? a : '#c9ced6'; c.fillRect(cx + 3, cy + 3, 40, 22);
            c.fillStyle = ink; c.fillRect(cx + 4, cy + 30, 30, 3); c.fillRect(cx + 4, cy + 37, 22, 3);
          }
        } else {                    // form + map pin
          c.strokeStyle = ink; c.strokeRect(x0 + 6, y, w - 12, 40);
          c.fillStyle = a; c.beginPath(); c.arc(x0 + 56, y + 16, 7, 0, 6.3); c.fill(); c.beginPath(); c.moveTo(x0 + 50, y + 19); c.lineTo(x0 + 56, y + 30); c.lineTo(x0 + 62, y + 19); c.fill();
          y += 50; c.fillStyle = ink;
          for (var f = 0; f < 4; f++) { c.fillRect(x0 + 6, y + f * 18, 26, 3); c.strokeRect(x0 + 6, y + f * 18 + 5, w - 12, 9); }
          c.fillStyle = a; c.fillRect(x0 + w - 40, y + 76, 34, 11);
        }
        // pencil scribbles
        c.strokeStyle = 'rgba(80,80,110,0.5)'; c.lineWidth = 1; c.beginPath();
        c.moveTo(x0 + 8 + R() * 30, y0 + h - 10); c.bezierCurveTo(x0 + 40, y0 + h - 20, x0 + 70, y0 + h, x0 + w - 10, y0 + h - 12); c.stroke();
      }
    });
  }
  function plankTex() {
    return tex(256, 256, function (c, W, Hh) {
      var R = rng(3);
      for (var i = 0; i < 8; i++) {
        var v = 40 + Math.floor(R() * 12);
        c.fillStyle = 'rgb(' + (v + 8) + ',' + (v + 2) + ',' + (v + 4) + ')';
        c.fillRect(0, i * 32, W, 32);
        c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(0, i * 32, W, 2);
        var cut = Math.floor(R() * W); c.fillRect(cut, i * 32, 2, 32);
        c.fillStyle = 'rgba(255,220,200,0.04)';
        for (var g = 0; g < 4; g++) c.fillRect(0, i * 32 + 6 + R() * 22, W, 1);
      }
    });
  }
  function cellTex() {
    return tex(128, 64, function (c, W, Hh) {
      c.fillStyle = '#9aa6b8'; c.fillRect(0, 0, W, Hh);
      for (var r = 0; r < 4; r++) for (var k = 0; k < 8; k++) {
        c.fillStyle = (r + k) % 2 ? '#1b2d55' : '#20366a'; c.fillRect(2 + k * 15.7, 2 + r * 15.4, 14.4, 14);
      }
    });
  }
  function atlasUV(g, i) {   // map a PlaneGeometry onto atlas cell i (4 x 3 grid of 128 x 170 on 512)
    var col = i % 4, row = Math.floor(i / 4) % 3, uv = g.attributes.uv;
    var u0 = col * 0.25, u1 = u0 + 0.25, v1 = 1 - row * (170 / 512), v0 = v1 - 170 / 512;
    for (var k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) ? u1 : u0, uv.getY(k) ? v1 : v0);
    return g;
  }

  // ---------------------------------------------------------------- build
  function build(ctx) {
    T = ctx.THREE;
    var root = ctx.root, low = ctx.quality === 'low';
    var st = { pop: [], sheets: [], lights: [], t: 0, flutter: 0, run: null, sky: 1, k: { shell: 1 } };
    var atlas = mockupAtlas(), glow = glowTex(), planks = plankTex(), cells = cellTex();
    planks.wrapS = planks.wrapT = T.RepeatWrapping; planks.repeat.set(7, 6);
    st.tex = [atlas, glow, planks, cells];

    // --- lights (scene's own) ---
    var win = new T.DirectionalLight(lin('#ff9f80'), 0.6); win.position.set(9, 6, -18); win.userData.sceneLight = true; root.add(win);
    var lamp = new T.PointLight(lin('#ffb46e'), 2.6, 7.5, 2); lamp.userData.sceneLight = true;
    var pend = new T.PointLight(lin('#ffcf9a'), 1.5, 9, 2); pend.position.set(-7.2, 5.4, -6.4); pend.userData.sceneLight = true; root.add(pend);
    st.lights = [[win, 0.6], [lamp, 2.6], [pend, 1.5]];

    // --- sky outside (dusk: sun just set to the right) ---
    var sunDir = new T.Vector3(0.5, 0, -1).normalize();
    var sky = skyDome(85, [[-1, '#191428'], [-0.02, '#3a2a44'], [0.0, '#ff9a64'], [0.06, '#e8707a'], [0.18, '#8a4d86'], [0.4, '#3a3170'], [1, '#121638']], sunDir, '#ffb070', 0.9);
    root.add(sky); st.skyMesh = sky;
    var sun = sprite(glow, '#ff9a5a', 70, 0.55, false); sun.position.set(38, 3, -72); root.add(sun); st.sun = sun;
    var R = rng(11);
    // stars
    var sp = [], nStar = low ? 30 : 60;
    for (var i = 0; i < nStar; i++) {
      var a = R() * Math.PI * 2, e = 0.35 + R() * 0.6, rr = 80;
      sp.push(Math.cos(a) * Math.cos(e) * rr, Math.sin(e) * rr, Math.sin(a) * Math.cos(e) * rr - 10);
    }
    var sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute(sp, 3));
    var stars = new T.Points(sg, new T.PointsMaterial({ color: lin('#cfd6ff'), size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.7, depthWrite: false }));
    stars.renderOrder = -9; root.add(stars); st.stars = stars;

    // --- outside: neighbouring roof, solar array, skyline ---
    var out = new Merge();
    out.add(box(110, 0.4, 60), '#221c2c', [10, -0.2, -40]);                // rooftop
    out.add(box(110, 0.6, 0.6), '#2a2333', [10, 0.3, -10.4]);              // parapet line
    // skyline silhouettes
    for (var b = 0; b < 22; b++) {
      var bx = -30 + b * 4.6 + R() * 2, bz = -52 - R() * 20, bh = 2 + R() * 6 + (b % 5 === 2 ? 5 : 0), bw = 3 + R() * 4;
      out.add(box(bw, bh, 3 + R() * 4), b % 3 ? '#251f39' : '#2b2440', [bx, bh / 2, bz]);
    }
    // water tower on the neighbour roof
    out.add(cyl(1.3, 1.3, 2.2, 10), '#2d2433', [19, 4.6, -36]); out.add(new T.ConeGeometry(1.45, 0.9, 10), '#2d2433', [19, 6.15, -36]);
    [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]].forEach(function (l) { out.add(box(0.12, 3.5, 0.12), '#241d2b', [19 + l[0], 1.75, -36 + l[1]]); });
    var outside = out.mesh(); root.add(outside);
    // lit windows in the skyline (instanced quads, twinkle)
    var nWin = low ? 30 : 64, wq = new T.InstancedMesh(new T.PlaneGeometry(0.5, 0.7), basic('#ffffff'), nWin), dm = new T.Object3D();
    var winCols = [];
    for (i = 0; i < nWin; i++) {
      dm.position.set(-20 + R() * 70, 1.2 + R() * 5, -50 + R() * 0.2); dm.updateMatrix(); wq.setMatrixAt(i, dm.matrix);
      var wc = lin(R() < 0.7 ? '#ffc46e' : '#9fd0ff'); winCols.push(wc); wq.setColorAt(i, wc.clone().multiplyScalar(0.6 + R() * 0.5));
    }
    root.add(wq); st.winQuads = wq; st.winCols = winCols;
    // rooftop solar array behind the window (rows tilt to the sky; glints sweep row by row)
    var rows = low ? 3 : 6, perRow = 11, panelGeo = box(1.9, 0.06, 1.1), legGeo = box(0.08, 1.4, 0.08), legMat = std('#1c1a24');
    var legs = new T.InstancedMesh(legGeo, legMat, rows * perRow), n = 0;
    st.panelMats = [];
    for (var r = 0; r < rows; r++) {
      var pm = std('#c8d2f0', { map: cells, e: '#ffb08a', ei: 0 }), prow = new T.InstancedMesh(panelGeo, pm, perRow);
      for (var k = 0; k < perRow; k++) {
        var px = 1.2 + k * 2.15 + r * 0.6, pz = -12.4 - r * 3.1;
        dm.position.set(px, 1.55, pz); dm.rotation.set(0.55, 0, 0); dm.scale.set(1, 1, 1); dm.updateMatrix(); prow.setMatrixAt(k, dm.matrix);
        dm.position.set(px, 0.7, pz - 0.2); dm.rotation.set(0, 0, 0); dm.updateMatrix(); legs.setMatrixAt(n++, dm.matrix);
      }
      root.add(prow); st.panelMats.push(pm);
    }
    root.add(legs);

    // --- room shell ---
    var shell = new Merge(), WALL = '#283041', WALL2 = '#232a39';
    shell.add(box(16.6, 8.5, 0.4), WALL, [-6.7, 4.25, -9.2]);
    shell.add(box(3.5, 8.5, 0.4), WALL, [13.25, 4.25, -9.2]);
    shell.add(box(9.9, 0.55, 0.4), WALL, [6.55, 0.275, -9.2]);
    shell.add(box(9.9, 1.5, 0.4), WALL, [6.55, 7.75, -9.2]);
    shell.add(box(0.4, 8.5, 24), WALL2, [-15.2, 4.25, 2.6]);
    shell.add(box(0.4, 8.5, 24), WALL2, [15.2, 4.25, 2.6]);
    shell.add(box(30.8, 8.5, 0.4), WALL2, [0, 4.25, 14.6]);
    shell.add(box(30, 0.22, 0.08), '#1a1f2a', [0, 0.11, -8.96]);                     // baseboards
    shell.add(box(0.08, 0.22, 23.5), '#1a1f2a', [-14.96, 0.11, 2.6]);
    shell.add(box(0.08, 0.22, 23.5), '#1a1f2a', [14.96, 0.11, 2.6]);
    shell.add(box(10.3, 0.1, 0.8), '#3a4052', [6.55, 0.55, -8.95]);                  // sill
    [1.6, 4.075, 6.55, 9.025, 11.5].forEach(function (x, i) {                        // mullions
      shell.add(box(i === 0 || i === 4 ? 0.26 : 0.14, 6.45, 0.22), '#11141b', [x, 3.775, -9.1]);
    });
    shell.add(box(10.1, 0.1, 0.2), '#11141b', [6.55, 3.0, -9.1]);
    shell.add(box(10.1, 0.1, 0.2), '#11141b', [6.55, 5.1, -9.1]);
    shell.add(box(10.1, 0.26, 0.22), '#11141b', [6.55, 7.0, -9.1]);
    shell.add(cyl(0.22, 0.22, 30, 8), '#1d2330', [0, 7.9, -8.6], [0, 0, Math.PI / 2]);   // duct along the back wall
    // tall bookcase in shadow behind the robot (keeps that zone dark and calm)
    shell.add(box(3.8, 6.2, 0.7), '#171b25', [-0.75, 3.1, -8.65]);
    for (var lv = 0; lv < 5; lv++) shell.add(box(3.6, 0.08, 0.62), '#222836', [-0.75, 0.6 + lv * 1.2, -8.6]);
    for (lv = 0; lv < 5; lv++) {
      var bx0 = -2.5;
      while (bx0 < 0.8) {
        var bw2 = 0.09 + R() * 0.1, bh2 = 0.6 + R() * 0.4, tone = ['#2a2f45', '#3a2f3f', '#2d3b3f', '#40353a', '#2f2a3a'][Math.floor(R() * 5)];
        if (R() < 0.85) shell.add(box(bw2, bh2, 0.5), tone, [bx0 + bw2 / 2, 0.64 + lv * 1.2 + bh2 / 2, -8.55]);
        bx0 += bw2 + 0.015 + (R() < 0.1 ? 0.3 : 0);
      }
    }
    // cork board + frame (left of the robot)
    shell.add(box(8.4, 4.1, 0.1), '#2e241f', [-7.1, 3.15, -8.97]);
    shell.add(box(8.2, 3.9, 0.06), '#4f3e33', [-7.1, 3.15, -8.92]);
    // left wall: a flat file + rolled drawings
    shell.add(box(0.9, 1.2, 3.2), '#2c3446', [-14.4, 0.6, -2]);
    shell.add(box(0.95, 0.06, 3.3), '#3a4357', [-14.4, 1.22, -2]);
    for (i = 0; i < 5; i++) shell.add(cyl(0.07, 0.07, 1.3, 6), ['#d9d2c4', '#bcc6d4', '#e0b9a0'][i % 3], [-14.4 + (i % 2) * 0.12, 1.3 + i * 0.06, -3.1 + i * 0.5], [0, 0, Math.PI / 2 + 0.2]);
    // front wall (seen on orbits): door, shelf with binders, framed print
    shell.add(box(2.2, 4.4, 0.1), '#1b2030', [-6, 2.2, 14.38]);
    shell.add(box(1.9, 4.1, 0.08), '#2f3446', [-6, 2.05, 14.32]);
    shell.add(cyl(0.06, 0.06, 0.2, 6), '#c8a050', [-5.3, 2.0, 14.22], [Math.PI / 2, 0, 0]);
    shell.add(box(5, 0.1, 0.9), '#20252f', [3, 3.0, 14.0]);
    for (i = 0; i < 14; i++) shell.add(box(0.28, 0.9 + (i % 3) * 0.1, 0.7), ['#2f4f6a', '#6a3f3a', '#3f5a48', '#5a4a6a'][i % 4], [0.9 + i * 0.32, 3.5 + (i % 3) * 0.05, 14.0]);
    shell.add(box(3.2, 2.2, 0.08), '#14171f', [3, 5.5, 14.36]);
    shell.add(box(2.9, 1.9, 0.06), '#3a5a6a', [3, 5.5, 14.3]);
    shell.add(new T.CircleGeometry(0.6, 10), '#ff9a62', [3.4, 5.8, 14.26], [0, Math.PI, 0]);
    var shellMesh = shell.mesh(); root.add(shellMesh);
    // café string lights: a sagging strand along the back wall and one across to the left wall
    var bulbs = [], strands = [[[-14.6, 4.7, -2.5], [1.45, 4.9, -8.85], 0.55], [[-14.6, 6.6, 6], [-9, 6.2, -8.6], 0.9], [[11.6, 6.6, -8.6], [14.6, 6.4, 4], 0.8]];
    var cord = new Merge();
    strands.forEach(function (sd) {
      var a = V(sd[0]), b = V(sd[1]), nb = Math.round(a.distanceTo(b) / 0.75), prev = null;
      for (var q = 0; q <= nb; q++) {
        var f = q / nb, pt = a.clone().lerp(b, f); pt.y -= Math.sin(Math.PI * f) * sd[2];
        if (prev) { var mid = prev.clone().add(pt).multiplyScalar(0.5), len = prev.distanceTo(pt);
          var cg = box(0.02, 0.02, len); cg.lookAt(pt.clone().sub(prev)); cord.add(cg, '#0d0f14', [mid.x, mid.y, mid.z]); }
        if (q > 0 && q < nb) bulbs.push(pt.x, pt.y - 0.08, pt.z);
        prev = pt;
      }
    });
    root.add(cord.mesh());
    var bg2 = new T.BufferGeometry(); bg2.setAttribute('position', new T.Float32BufferAttribute(bulbs, 3));
    var bulbPts = new T.Points(bg2, new T.PointsMaterial({ map: glow, color: lin('#ffb86a'), size: 1.3, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    var bulbCore = new T.Points(bg2, new T.PointsMaterial({ color: lin('#fff0c8'), size: 0.09, depthWrite: true }));
    root.add(bulbPts, bulbCore); st.bulbPts = bulbPts; st.bulbCore = bulbCore;
    // glass + floor
    var glass = new T.Mesh(new T.PlaneGeometry(9.9, 6.45), basic('#a8b8ff', { op: 0.05 }));
    glass.position.set(6.55, 3.775, -9.25); root.add(glass);
    var floor = new T.Mesh(new T.PlaneGeometry(30, 24), std('#c0aab8', { map: planks }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 2.6); root.add(floor);
    // round rug under the robot
    var rug = new T.Mesh(new T.CircleGeometry(2.1, 28), std('#18222c', { r: 1 }));
    rug.rotation.x = -Math.PI / 2; rug.position.y = 0.003; root.add(rug);
    var rugRing = new T.Mesh(new T.RingGeometry(1.75, 1.85, 28), std('#2a3c46', { r: 1 }));
    rugRing.rotation.x = -Math.PI / 2; rugRing.position.y = 0.005; root.add(rugRing);

    // warm light pools on the floor (lamp, pendant)
    st.pools = [];
    [[-4.0, -1.9, 4.2, '#ffa860', 0.32], [8.0, -2.8, 3.6, '#ffb070', 0.18], [-7.2, -6.6, 4.5, '#ffb070', 0.2]].forEach(function (pp) {
      var pm2 = new T.Mesh(new T.PlaneGeometry(pp[2], pp[2]), basic(pp[3], { map: glow, add: true, op: pp[4] }));
      pm2.rotation.x = -Math.PI / 2; pm2.position.set(pp[0], 0.015, pp[1]); pm2.userData.op = pp[4]; root.add(pm2); st.pools.push(pm2);
    });
    // window light: shafts + floor pool + dust
    var shafts = new T.Group(); root.add(shafts); st.shafts = shafts;
    var dx = -2.6, dz = 6.2;
    [[1.8, 3.9], [4.3, 6.4], [6.8, 8.9], [9.2, 11.3]].forEach(function (s, i) {
      shafts.add(alphaQuad([[s[0], 6.8, -9.1], [s[1], 6.8, -9.1], [s[1] + dx, 0.02, -9.1 + dz], [s[0] + dx, 0.02, -9.1 + dz]],
        [0.10, 0.10, 0.0, 0.0], i % 2 ? '#ff9c7a' : '#ffb58a'));
    });
    shafts.add(alphaQuad([[1.7, 0.012, -8.8], [11.4, 0.012, -8.8], [11.4 + dx * 0.55, 0.012, -8.8 + dz * 0.55], [1.7 + dx * 0.55, 0.012, -8.8 + dz * 0.55]],
      [0.34, 0.34, 0.0, 0.0], '#ff9a72'));
    var nDust = low ? 30 : 64, dp = new Float32Array(nDust * 3);
    st.dust = [];
    for (i = 0; i < nDust; i++) { st.dust.push([R() * 10 - 1, 0.4 + R() * 5.5, -8.6 + R() * 5.5, R() * 6.3]); }
    var dg = new T.BufferGeometry(); dg.setAttribute('position', new T.BufferAttribute(dp, 3));
    var dust = new T.Points(dg, new T.PointsMaterial({ map: glow, color: lin('#ffc8a0'), size: 0.09, transparent: true, opacity: 0.7, blending: T.AdditiveBlending, depthWrite: false }));
    root.add(dust); st.dustPts = dust;

    // --- mockup sheets pinned to the cork board ---
    var sheetMat = std('#e6e0d6', { map: atlas, r: 0.95, e: '#2a2420', ei: 0.25 });
    st.sheetMat = sheetMat;
    st.sheetMap = atlas;
    var nCols = low ? 3 : 6, pinGeo = new T.SphereGeometry(0.05, 6, 4), pins = new T.InstancedMesh(pinGeo, std('#ffffff', { r: 0.4 }), nCols * 2);
    var pinCols = ['#ff6b4a', '#f2c84b', '#3fc1a5'];
    for (r = 0; r < 2; r++) for (k = 0; k < nCols; k++) {
      var idx = r * nCols + k, gx = low ? -10.0 + k * 2.6 : -10.45 + k * 1.33;
      var g = atlasUV(new T.PlaneGeometry(1.02, 1.36), (idx * 5 + 3) % 12);
      g.translate(0, -0.66, 0);
      var piv = new T.Group(), m = new T.Mesh(g, sheetMat);
      piv.add(m);
      piv.position.set(gx + (R() - 0.5) * 0.12, r ? 3.1 : 4.9, -8.86 + idx * 0.001);
      piv.userData.rz = (R() - 0.5) * 0.09; piv.rotation.z = piv.userData.rz; piv.userData.ph = R() * 6.3;
      root.add(piv); st.sheets.push(piv);
      dm.position.set(piv.position.x, piv.position.y - 0.05, -8.8); dm.rotation.set(0, 0, 0); dm.updateMatrix(); pins.setMatrixAt(idx, dm.matrix);
      pins.setColorAt(idx, lin(pinCols[idx % 3]));
    }
    root.add(pins); st.pins = pins;
    // sticky notes
    var notes = new Merge();
    [[-3.6, 4.3, '#f2c84b'], [-3.8, 2.1, '#ff8a6a'], [-11.0, 1.9, '#8fd3c1'], [-7.2, 1.55, '#f2c84b']].slice(0, low ? 2 : 4).forEach(function (s, i) {
      notes.add(box(0.42, 0.42, 0.01), s[2], [s[0], s[1], -8.86], [0, 0, (i - 1.5) * 0.08]);
    });
    var notesMesh = notes.mesh({ e: '#201a10', ei: 0.3 }); root.add(notesMesh); st.notes = notesMesh;

    // --- furniture helper: pivot group that pops in with a squash ---
    function prop(obj, x, y, z, ry, delay, kind) {
      var gp = new T.Group(); gp.position.set(x, y, z); gp.rotation.y = ry || 0; gp.add(obj); root.add(gp);
      st.pop.push({ g: gp, y: y, d: delay, kind: kind || 'pop' });
      return gp;
    }

    // drafting table (pivot on the floor), lamp on its back-left corner
    var dt = new Merge(), WOOD = '#6b4a36', STEEL = '#20252f';
    [-1.0, 1.0].forEach(function (x) {
      dt.add(box(0.09, 1.75, 0.09), STEEL, [x, 0.85, -0.45], [0.28, 0, 0]);
      dt.add(box(0.09, 1.75, 0.09), STEEL, [x, 0.85, 0.45], [-0.28, 0, 0]);
      dt.add(box(0.1, 0.05, 1.3), STEEL, [x, 0.03, 0]);
    });
    dt.add(box(2.0, 0.07, 0.07), STEEL, [0, 0.6, 0]);
    dt.add(box(2.4, 0.08, 1.55), WOOD, [0, 1.62, 0], [0.42, 0, 0]);
    dt.add(box(2.4, 0.06, 0.08), '#2b2f3a', [0, 1.33, 0.72], [0.42, 0, 0]);      // pencil ledge
    dt.add(cyl(0.025, 0.025, 0.6, 5), '#f2c84b', [0.3, 1.39, 0.74], [0, 0, Math.PI / 2]);
    // lamp: clamp, two arms, head
    dt.add(box(0.12, 0.2, 0.12), STEEL, [-1.05, 1.92, -0.62]);
    dt.add(box(0.05, 0.9, 0.05), '#2b4f55', [-1.0, 2.38, -0.55], [0.25, 0, -0.15]);
    dt.add(box(0.05, 0.85, 0.05), '#2b4f55', [-0.72, 2.75, -0.3], [0.9, 0, -0.9]);
    dt.add(cyl(0.06, 0.24, 0.32, 10, true), '#2b6d6a', [-0.4, 2.62, -0.05], [0.3, 0, 0.5]);
    var tableMesh = dt.mesh({ ds: true });
    var paper = new T.Mesh(atlasUV(new T.PlaneGeometry(1.15, 0.86), 1), std('#f0eadf', { map: atlas, r: 0.95, e: '#3a2a20', ei: 0.35 }));
    paper.position.set(0.15, 1.67, 0.02); paper.rotation.set(-Math.PI / 2 + 0.42, 0, Math.PI / 2 + 0.05);
    var bulb = new T.Mesh(new T.SphereGeometry(0.09, 8, 6), basic('#ffe2b0'));
    bulb.position.set(-0.38, 2.5, -0.02);
    var tbl = new T.Group(); tbl.add(tableMesh, paper, bulb);
    lamp.position.set(-0.36, 2.35, 0.05); tbl.add(lamp);
    var lampGlow = sprite(glow, '#ffb46e', 1.6, 0.55); lampGlow.position.set(-0.38, 2.45, 0.0); tbl.add(lampGlow);
    st.lampGlow = lampGlow; st.bulb = bulb;
    prop(tbl, -4.1, 0, -2.4, 0.55, 0.0);

    // stool
    var stool = new Merge();
    stool.add(cyl(0.36, 0.34, 0.09, 12), '#c8643a', [0, 1.2, 0]);
    for (i = 0; i < 3; i++) { var ang = i * 2.094; stool.add(box(0.06, 1.2, 0.06), STEEL, [Math.cos(ang) * 0.24, 0.58, Math.sin(ang) * 0.24], [Math.sin(ang) * 0.12, 0, -Math.cos(ang) * 0.12]); }
    stool.add(new T.TorusGeometry(0.26, 0.025, 4, 12), STEEL, [0, 0.45, 0], [Math.PI / 2, 0, 0]);
    prop(stool.mesh(), -2.45, 0, -0.6, 0, 0.1);

    // big leafy plant (right of the robot, in front of the window)
    function leafyPlant(seed, nLeaves, hgt, potCol) {
      var pl = new Merge(), RR = rng(seed);
      pl.add(cyl(0.42, 0.32, 0.75, 10), potCol, [0, 0.375, 0]);
      pl.add(cyl(0.39, 0.39, 0.04, 10), '#2a1f1a', [0, 0.72, 0]);
      for (var l = 0; l < nLeaves; l++) {
        var a2 = l * 2.4 + RR() * 0.5, h2 = 0.9 + (l / nLeaves) * hgt, rr2 = 0.25 + RR() * 0.45, tilt = 0.5 + RR() * 0.5;
        var lx = Math.cos(a2) * rr2, lz = Math.sin(a2) * rr2;
        pl.add(cyl(0.02, 0.025, h2 - 0.7, 4), '#2c4a32', [lx * 0.5, 0.7 + (h2 - 0.7) / 2, lz * 0.5], [lz * 0.4, 0, -lx * 0.4]);
        var lg = new T.CircleGeometry(0.38 + RR() * 0.12, 6); lg.scale(1, 1.6, 1);
        pl.add(lg, l % 3 ? '#1f4d38' : '#2a6044', [lx, h2, lz], [-Math.PI / 2 + tilt, a2 + Math.PI / 2, 0]);
      }
      return pl.mesh({ ds: true });
    }
    prop(leafyPlant(5, low ? 8 : 13, 1.9, '#9c5a3e'), 3.5, 0, -3.3, 0, 0.18);
    // snake plant front-left
    var sn = new Merge(), RS = rng(21);
    sn.add(cyl(0.3, 0.24, 0.6, 8), '#d8cfc0', [0, 0.3, 0]);
    for (i = 0; i < (low ? 5 : 9); i++) {
      var sa = i * 2.4, sr = 0.12 * RS();
      sn.add(new T.ConeGeometry(0.09, 1.2 + RS() * 0.9, 4), i % 2 ? '#3d7a4a' : '#5a8f3e', [Math.cos(sa) * sr, 1.1 + RS() * 0.2, Math.sin(sa) * sr], [Math.sin(sa) * 0.18, sa, Math.cos(sa) * 0.18], [1, 1, 0.35]);
    }
    prop(sn.mesh(), -6.4, 0, 1.9, 0, 0.26);

    // desk + monitor under the window
    var dk = new Merge();
    dk.add(box(5.6, 0.1, 1.4), '#3a3140', [0, 1.45, 0]);
    [[-2.7, -0.6], [2.7, -0.6], [-2.7, 0.6], [2.7, 0.6]].forEach(function (l) { dk.add(box(0.08, 1.45, 0.08), STEEL, [l[0], 0.72, l[1]]); });
    dk.add(box(0.12, 0.6, 0.12), STEEL, [-1.2, 1.8, -0.3]);
    dk.add(box(0.5, 0.04, 0.35), STEEL, [-1.2, 1.52, -0.3]);
    dk.add(box(1.6, 1.0, 0.08), '#151820', [-1.2, 2.3, -0.32]);
    dk.add(box(0.9, 0.03, 0.3), '#2a2e38', [-1.1, 1.52, 0.3]);
    dk.add(cyl(0.12, 0.1, 0.25, 8), '#c8643a', [1.5, 1.62, 0.2]);            // mug
    var deskMesh = dk.mesh();
    var screen = new T.Mesh(atlasUV(new T.PlaneGeometry(1.48, 0.88), 4), basic('#bfe6ff', { map: atlas }));
    screen.position.set(-1.2, 2.3, -0.275);
    var dkG = new T.Group(); dkG.add(deskMesh, screen); st.screen = screen;
    prop(dkG, 6.0, 0, -7.4, 0, 0.3);

    // sill plants (grow up)
    var sill = new Merge(), RP = rng(31);
    [2.4, 3.3, 9.6, 10.7].forEach(function (x, i) {
      sill.add(cyl(0.2, 0.15, 0.32, 8), ['#b66a48', '#d8cfc0', '#6a7a8a', '#b66a48'][i], [x, 0.16, 0]);
      sill.add(new T.IcosahedronGeometry(0.32 + RP() * 0.1, 0), i % 2 ? '#3c7a52' : '#4f8a46', [x, 0.5, 0], [RP(), RP(), 0], [1, 0.9 + RP() * 0.5, 1]);
    });
    var sillG = new T.Group(); sillG.add(sill.mesh()); sillG.position.set(0, 0.6, -8.85); root.add(sillG);
    st.pop.push({ g: sillG, y: 0.6, d: 0.35, kind: 'grow' });

    // pendant lamps (drop in on their cords)
    function pendant(x, y, z, col) {
      var pg = new Merge();
      pg.add(box(0.025, 9.5 - y, 0.025), '#0f1116', [0, (9.5 - y) / 2 + 0.3, 0]);
      pg.add(cyl(0.12, 0.55, 0.42, 12, true), col, [0, 0.1, 0]);
      var mm = pg.mesh({ ds: true });
      var bl = new T.Mesh(new T.SphereGeometry(0.11, 8, 6), basic('#ffe6bf')); bl.position.y = -0.04;
      var gl = sprite(glow, '#ffc890', 2.2, 0.5); gl.position.y = -0.15;
      var gg = new T.Group(); gg.add(mm, bl, gl); gg.position.set(x, y, z); root.add(gg);
      st.pop.push({ g: gg, y: y, d: 0.05, kind: 'drop' });
      return gg;
    }
    st.pendA = pendant(-7.2, 6.0, -6.4, '#2b6d6a');
    st.pendB = pendant(8.0, 6.6, -2.8, '#c8643a');

    // trash bin with crumpled sketches (front right foreground)
    var bin = new Merge();
    bin.add(cyl(0.38, 0.3, 0.8, 10, true), '#2b3346', [0, 0.4, 0]);
    bin.add(cyl(0.3, 0.3, 0.02, 10), '#2b3346', [0, 0.01, 0]);
    bin.add(new T.IcosahedronGeometry(0.17, 0), '#e8e2d6', [0.05, 0.78, 0.02]);
    bin.add(new T.IcosahedronGeometry(0.14, 0), '#e8e2d6', [-0.15, 0.76, -0.08]);
    bin.add(new T.IcosahedronGeometry(0.15, 0), '#e8e2d6', [0.55, 0.15, 0.25]);
    prop(bin.mesh({ ds: true }), 4.6, 0, 1.4, 0, 0.34);

    apply(st, 'idle', 1);
    return st;
  }

  // ---------------------------------------------------------------- choreography
  function apply(st, mode, p) {
    st.mode = mode; st.p = p;
    var enter = mode === 'enter', exit = mode === 'exit';
    // furniture
    st.pop.forEach(function (it) {
      var k = enter ? seg(p, it.d, 0.5) : exit ? 1 - seg(p, 0.08 + it.d * 0.5, 0.42) : 1;
      var e = enter ? outBack(k) : exit ? (k >= 1 ? 1 : 1 - inBack(1 - k)) : 1;
      var g = it.g;
      g.visible = k > 0.001;
      if (it.kind === 'drop') { g.position.y = it.y + (1 - e) * 4; g.scale.setScalar(1); }
      else if (it.kind === 'grow') { g.scale.set(1, Math.max(0.001, e), 1); }
      else { var sq = Math.max(0.001, e); g.scale.set(sq, Math.max(0.001, e * (1 + (1 - k) * 0.2)), sq); }
    });
    // sheets pin on in a stagger (fly in from the room, slap onto the board)
    var n = st.sheets.length;
    st.sheets.forEach(function (s, i) {
      var k, e;
      if (enter) { k = seg(p, 0.3 + i * (0.6 / Math.max(1, n - 1)), 0.36); e = outBack(k); }
      else if (exit) { k = 1 - seg(p, i * (0.25 / Math.max(1, n)), 0.35); e = k; }
      else { k = 1; e = 1; }
      s.visible = k > 0.001;
      s.position.z = -8.86 + (1 - e) * (exit ? 0.4 : 1.4);
      s.rotation.z = s.userData.rz + (1 - e) * (i % 2 ? 0.7 : -0.7);
      s.rotation.y = (1 - e) * 0.5;
      var sc = Math.max(0.001, exit ? e : 0.35 + 0.65 * e); s.scale.setScalar(sc);
      if (exit) s.position.y = s.userData.y0 - (1 - e) * 1.2;
      else if (s.userData.y0 != null) s.position.y = s.userData.y0;
    });
    var pinK = enter ? seg(p, 0.55, 0.6) : exit ? 1 - seg(p, 0, 0.3) : 1;
    st.pins.visible = pinK > 0.05; st.notes.visible = pinK > 0.05;
    st.notes.scale.set(1, 1, 1);
    // light: lamp clicks on with a flicker, the sky warms up
    var lk = enter ? seg(p, 0.62, 0.3) : exit ? 1 - seg(p, 0.1, 0.5) : 1;
    var flick = enter && lk > 0 && lk < 1 ? (Math.sin(p * 90) > 0.2 ? 1 : 0.3) : 1;
    st.lights.forEach(function (L, i) { L[0].intensity = L[1] * (i === 1 ? lk * flick : (enter ? 0.3 + 0.7 * seg(p, 0, 0.7) : exit ? 1 - seg(p, 0, 0.6) : 1)); });
    st.lampGlow.material.opacity = 0.55 * lk * flick; st.bulb.visible = lk > 0.05;
    var bk = enter ? seg(p, 0.15, 0.5) : exit ? 1 - seg(p, 0, 0.45) : 1;
    st.bulbPts.material.opacity = bk; st.bulbCore.visible = bk > 0.2;
    st.pools.forEach(function (m, i) { m.material.opacity = m.userData.op * (i === 0 ? lk * flick : bk); });
    var sk = enter ? 0.25 + 0.75 * outCubic(seg(p, 0, 0.8)) : exit ? 1 - 0.75 * seg(p, 0, 0.7) : 1;
    st.sky = sk;
    st.skyMesh.material.color.setScalar(sk);
    st.sun.material.opacity = 0.55 * sk;
    st.shafts.visible = sk > 0.3;
    st.shafts.children.forEach(function (m) { m.material.opacity = clamp01((sk - 0.3) / 0.7); });
    st.dustPts.material.opacity = 0.7 * clamp01((sk - 0.3) / 0.7);
    // outside panels catch a glint wave as the room appears
    st.panelBoost = enter && p > 0.2 && p < 1 ? seg(p, 0.2, 0.7) * 1.2 : 0;
  }

  var SCENE = {
    skins: ['clearlyenergy'],
    build: function (ctx) {
      var st = build(ctx);
      st.sheets.forEach(function (s) { s.userData.y0 = s.position.y; });
      return st;
    },
    enter: function (ctx, st, done) { drive(ctx, st, 1300, function (p) { apply(st, 'enter', p); }, function () { apply(st, 'idle', 1); if (done) done(); }); },
    exit: function (ctx, st, done) { drive(ctx, st, 650, function (p) { apply(st, 'exit', p); }, done); },
    update: function (dt, t, ctx, st) {
      tickRun(st, dt);
      var calm = ctx.reducedMotion;
      st.t += calm ? 0 : dt;
      var tt = st.t;
      st.flutter = Math.max(0, st.flutter - dt * 0.8);
      // sheets: breathing flutter in the draught from the window
      if (!calm) st.sheets.forEach(function (s, i) {
        var a = 0.025 + st.flutter * 0.12;
        s.rotation.x = -Math.abs(Math.sin(tt * (1.1 + (i % 3) * 0.3) + s.userData.ph)) * a * (i % 4 === 1 ? 2 : 1);
      });
      // dust in the window light
      var pa = st.dustPts.geometry.attributes.position;
      for (var i = 0; i < st.dust.length; i++) {
        var d = st.dust[i], y = d[1] + (calm ? 0 : tt * 0.12 * (0.5 + (i % 5) * 0.15));
        y = 0.4 + ((y - 0.4) % 5.6 + 5.6) % 5.6;
        pa.setXYZ(i, d[0] + Math.sin(tt * 0.3 + d[3]) * 0.25 + (y - 0.4) * -0.38, y, d[2] + Math.cos(tt * 0.25 + d[3]) * 0.2);
      }
      pa.needsUpdate = true;
      // lamp halo breathing, pendant B sway, monitor glow
      if (!calm) {
        if (st.mode !== 'enter' && st.mode !== 'exit') {
          st.lampGlow.material.opacity = 0.5 + 0.05 * Math.sin(tt * 2.1) + st.flutter * 0.4;
          st.lights[1][0].intensity = 2.6 * (1 + st.flutter * 0.6);
        }
        st.pendB.rotation.z = Math.sin(tt * 0.7) * 0.025; st.pendA.rotation.x = Math.sin(tt * 0.55 + 1) * 0.02;
        st.screen.material.color.setScalar(0.8 + 0.06 * Math.sin(tt * 0.9) + st.flutter * 0.5);
        st.sun.scale.setScalar(70 * (1 + 0.03 * Math.sin(tt * 0.6)));
      }
      // glints sweeping across the rooftop array
      st.panelMats.forEach(function (m, r) {
        var g = calm ? 0 : Math.pow(Math.max(0, Math.sin(tt * 0.6 - r * 0.35)), 30) * 0.45;
        var b = st.panelBoost ? Math.max(0, 1 - Math.abs(st.panelBoost - r / st.panelMats.length) * 4) : 0;
        m.emissiveIntensity = Math.min(1, g + b * 0.5 + st.flutter * 0.2);
      });
      // skyline windows twinkle
      if (!calm && Math.floor(tt * 2) !== st.tw) {
        st.tw = Math.floor(tt * 2);
        var j = (st.tw * 7919) % st.winCols.length, c = st.winCols[j].clone().multiplyScalar(((st.tw * 31) % 7) / 7 > 0.3 ? 1 : 0.15);
        st.winQuads.setColorAt(j, c); st.winQuads.instanceColor.needsUpdate = true;
      }
    },
    onMove: function (phase, ctx, st) { if (phase === 'start' && !ctx.reducedMotion) st.flutter = 1; },
    look: {
      background: ['#141530', '#2c2238'],
      fog: { color: '#1c1a30', near: 11, far: 52 },
      exposure: 1.0,
      rim: 0.55
    }
  };
  if (window.HeroStage && window.HeroStage.registerScene) window.HeroStage.registerScene('studio', SCENE);
})();
