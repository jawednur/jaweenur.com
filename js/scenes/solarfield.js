/* Scene: solarfield — an Arizona desert solar field at golden hour (skin: qesst / "Solstice").
 * Rows of single-axis trackers receding to the mesas, saguaro silhouettes against a big low sun, warm haze,
 * a weather mast and a little STEM-outreach table with a model solar car. Plain script, three.js r147. */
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
  function cellTex() {
    // two panels per module, 3 x 8 cells each, with a faint sunset reflection band across them
    return tex(256, 128, function (c, W, H) {
      c.fillStyle = '#7d8699'; c.fillRect(0, 0, W, H);
      for (var p = 0; p < 2; p++) for (var r = 0; r < 4; r++) for (var k = 0; k < 8; k++) {
        c.fillStyle = (r + k) % 2 ? '#18224a' : '#1d2a5a';
        c.fillRect(p * 128 + 4 + k * 15.2, 4 + r * 30, 14, 28.5);
      }
      var g = c.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, 'rgba(255,150,120,0.0)'); g.addColorStop(0.35, 'rgba(255,170,130,0.22)');
      g.addColorStop(0.5, 'rgba(255,200,150,0.05)'); g.addColorStop(1, 'rgba(120,140,255,0.12)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    });
  }
  function sheenTex() {
    // emissive map for glints: bright on the cells' diagonal band, dark frames
    return tex(128, 64, function (c, W, H) {
      c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
      var g = c.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#000'); g.addColorStop(0.3, '#4a2a20'); g.addColorStop(0.45, '#ffd0a0'); g.addColorStop(0.6, '#4a2a20'); g.addColorStop(1, '#000');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.fillStyle = '#000';
      for (var k = 0; k <= 16; k++) c.fillRect(k * 8 - 1, 0, 2, H);
      for (var r = 0; r <= 4; r++) c.fillRect(0, r * 16 - 1, W, 2);
    });
  }

  function sandTex() {
    return tex(256, 256, function (c, W, H) {
      var R = rng(9);
      c.fillStyle = '#b8a8a0'; c.fillRect(0, 0, W, H);
      for (var i = 0; i < 26; i++) {           // wind ripples
        var y = R() * H; c.strokeStyle = 'rgba(70,40,50,0.18)'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, y);
        for (var x = 0; x <= W; x += 32) c.lineTo(x, y + Math.sin(x * 0.05 + i) * 4);
        c.stroke();
      }
      for (i = 0; i < 900; i++) { var v = R(); c.fillStyle = v < 0.5 ? 'rgba(60,35,45,0.35)' : 'rgba(255,230,200,0.25)'; c.fillRect(R() * W, R() * H, 1 + R() * 2, 1 + R() * 2); }
    });
  }
  // ---------------------------------------------------------------- build
  var TILT = 0.5, STOW = -0.55, PIV = 0.62;
  // the field rises gently toward the mesas so the receding rows stack up like seats in a stand
  function gy(z) { var t = -9 - z; if (t <= 0) return 0; return Math.min(2.8, 0.07 * (t < 6 ? t * t / 12 : t - 3)); }
  function strip(m, w, x0, z0, z1, col, yo) {
    var g = new T.PlaneGeometry(w, z0 - z1, 1, 24); g.rotateX(-Math.PI / 2); g.translate(x0, 0, (z0 + z1) / 2);
    var pp = g.attributes.position; for (var i = 0; i < pp.count; i++) pp.setY(i, gy(pp.getZ(i)) + yo);
    m.add(g, col);
  }
  function build(ctx) {
    T = ctx.THREE;
    var root = ctx.root, low = ctx.quality === 'low', R = rng(42);
    var st = { t: 0, run: null, flutter: 0, rows: [], grow: [], weeds: [], mode: 'idle' };
    var glow = glowTex(), cells = cellTex(), sheen = sheenTex(), sand = sandTex();
    sand.wrapS = sand.wrapT = T.RepeatWrapping; sand.repeat.set(40, 40);
    var dm = new T.Object3D();

    // --- light: the low sun (scene's own) ---
    var sunPos = new T.Vector3(34, 5, -80);
    var sunL = new T.DirectionalLight(lin('#ffb27a'), 1.1); sunL.position.copy(sunPos); sunL.userData.sceneLight = true; root.add(sunL);
    var sky2 = new T.HemisphereLight(lin('#6a5a9a'), lin('#4a2a2a'), 0.25); sky2.userData.sceneLight = true; root.add(sky2);
    st.lights = [[sunL, 1.1], [sky2, 0.25]];

    // --- sky, sun, haze ---
    var sunDir = sunPos.clone().setY(0).normalize();
    var sky = skyDome(88, [[-1, '#3a2236'], [-0.02, '#7a4048'], [0.0, '#ffc07a'], [0.05, '#f39066'], [0.13, '#c0607a'], [0.3, '#5c4688'], [0.6, '#2a2f6a'], [1, '#141a40']], sunDir, '#ffd08a', 1.0);
    root.add(sky); st.sky = sky;
    var sun = new T.Mesh(new T.CircleGeometry(5.2, 32), basic('#fff0c0', { fog: false }));
    sun.material.toneMapped = false; sun.position.copy(sunPos); sun.lookAt(0, 1, 6); sun.renderOrder = -8; root.add(sun); st.sun = sun;
    var halo1 = sprite(glow, '#ffb060', 34, 0.8, false), halo2 = sprite(glow, '#ff8050', 90, 0.45, false);
    halo1.position.copy(sunPos).multiplyScalar(0.98); halo2.position.copy(sunPos).multiplyScalar(0.97);
    halo1.renderOrder = halo2.renderOrder = -7; root.add(halo1, halo2); st.halos = [halo1, halo2];
    // heat-haze bands near the horizon (stretched glow sprites as planes)
    st.haze = [];
    [[-55, 1.2, 140, 5, '#ffb080', 0.28], [-40, 0.6, 110, 3, '#ff9a70', 0.18], [-68, 2.4, 160, 7, '#ffc890', 0.22]].forEach(function (h, i) {
      var m = new T.Mesh(new T.PlaneGeometry(h[2], h[3]), basic(h[4], { map: glow, add: true, op: h[5], fog: false }));
      m.position.set(10, h[1], h[0]); m.userData.op = h[5]; m.userData.y = h[1]; m.renderOrder = 3; root.add(m); st.haze.push(m);
    });

    // --- ground: flat field near, gentle dunes far (ring so it stays inside the camera far plane) ---
    var gg = new T.RingGeometry(0, 92, 48, 16);
    gg.rotateX(-Math.PI / 2);
    var gp = gg.attributes.position, gcol = new Float32Array(gp.count * 3), cNear = lin('#4a2a30'), cFar = lin('#8a4a44'), cc = new T.Color();
    for (var i = 0; i < gp.count; i++) {
      var x = gp.getX(i), z = gp.getZ(i), rr = Math.hypot(x, z);
      var hy = rr > 62 ? (Math.sin(x * 0.11) * Math.cos(z * 0.13) + 0.7) * Math.min(1, (rr - 62) / 25) * (z < -40 ? 0.5 : 1.6) : 0;
      gp.setY(i, hy + (z < -8 ? gy(z) - 0.25 : 0));
      cc.copy(cNear).lerp(cFar, clamp01((rr - 10) / 70)).multiplyScalar(0.9 + R() * 0.2);
      gcol[i * 3] = cc.r; gcol[i * 3 + 1] = cc.g; gcol[i * 3 + 2] = cc.b;
    }
    gg.setAttribute('color', new T.BufferAttribute(gcol, 3)); gg.computeVertexNormals();
    var ground = new T.Mesh(gg, std('#ffffff', { vc: true, map: sand })); root.add(ground);
    // service road the robot stands on, receding toward the mesa, plus a cross track
    // the terrace the field sits on follows gy() exactly (the coarse ring underneath sits a little lower)
    var terr = new T.PlaneGeometry(184, 64, 1, 32); terr.rotateX(-Math.PI / 2); terr.translate(0, 0, -40);
    var tp = terr.attributes.position, tcol = new Float32Array(tp.count * 3);
    for (i = 0; i < tp.count; i++) {
      tp.setY(i, gy(tp.getZ(i)));
      cc.copy(cNear).lerp(cFar, clamp01((-tp.getZ(i) - 10) / 70));
      tcol[i * 3] = cc.r; tcol[i * 3 + 1] = cc.g; tcol[i * 3 + 2] = cc.b;
    }
    terr.setAttribute('color', new T.BufferAttribute(tcol, 3)); terr.computeVertexNormals();
    var tuv = terr.attributes.uv; for (i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getX(i) * 184 / 4.6 / 40, tuv.getY(i) * 64 / 4.6 / 40);
    root.add(new T.Mesh(terr, ground.material));
    var roadG = new T.PlaneGeometry(4.4, 59, 1, 32); roadG.rotateX(-Math.PI / 2); roadG.translate(0, 0, -26.5);
    var rp = roadG.attributes.position; for (i = 0; i < rp.count; i++) rp.setY(i, gy(rp.getZ(i)) + 0.03);
    roadG.computeVertexNormals();
    var ruv = roadG.attributes.uv; for (i = 0; i < ruv.count; i++) ruv.setXY(i, ruv.getX(i) * 4.4 / 4.6 / 40, ruv.getY(i) * 59 / 4.6 / 40);
    root.add(new T.Mesh(roadG, std('#6c5058', { map: sand })));
    var road = new T.Group(), tracks = new Merge();
    strip(tracks, 0.32, -1.1, 3, -56, '#3a2430', 0.045);
    strip(tracks, 0.32, 1.1, 3, -56, '#3a2430', 0.045);
    root.add(tracks.mesh());
    // pebbles scattered around the yard
    var nPeb = low ? 30 : 70, peb = new T.InstancedMesh(new T.TetrahedronGeometry(0.1, 0), std('#4a3236'), nPeb);
    for (i = 0; i < nPeb; i++) {
      var pa2 = R() * 6.283, pd = 1.4 + R() * 6;
      dm.position.set(Math.cos(pa2) * pd, 0.03, Math.sin(pa2) * pd - 1); dm.rotation.set(R() * 3, R() * 3, R() * 3); dm.scale.setScalar(0.5 + R() * 0.9); dm.updateMatrix();
      peb.setMatrixAt(i, dm.matrix);
    }
    root.add(peb);

    // --- mesas on the horizon (extruded stepped profiles) ---
    function mesa(pts, depth, col) {
      var sh = new T.Shape(); sh.moveTo(pts[0][0], pts[0][1]);
      for (var q = 1; q < pts.length; q++) sh.lineTo(pts[q][0], pts[q][1]);
      var g = new T.ExtrudeGeometry(sh, { depth: depth, bevelEnabled: false });
      var m = new T.Mesh(g, std(col)); return m;
    }
    var mesas = new T.Group(); root.add(mesas); st.mesas = mesas;
    var m1 = mesa([[-34, -1], [-30, 4], [-27, 5], [-25, 10.5], [-8, 11], [-6, 8.5], [-2, 8], [1, 3.5], [6, 2], [10, -1]], 10, '#4a2a44');
    m1.position.set(-6, 2.6, -84); mesas.add(m1);
    var m2 = mesa([[-14, -1], [-10, 3], [-8, 6.5], [6, 6.8], [8, 4], [12, 3.2], [15, -1]], 8, '#5a3048');
    m2.position.set(-50, 2.6, -76); m2.rotation.y = 0.5; mesas.add(m2);
    var m3 = mesa([[-10, -1], [-7, 2.5], [-5, 4.4], [5, 4.6], [8, 2], [12, -1]], 8, '#683a4e');
    m3.position.set(58, 2.2, -66); m3.rotation.y = -0.6; mesas.add(m3);
    var m4 = mesa([[-6, -1], [-4, 3], [3, 3.3], [6, -1]], 6, '#3e2440');
    m4.position.set(16, 2.6, -88); mesas.add(m4);
    var m5 = mesa([[-9, -1], [-6, 2.2], [-3, 3.6], [4, 3.8], [6, 2.5], [9, -1]], 6, '#5a3048');
    m5.position.set(-66, 0, 30); m5.rotation.y = 1.4; mesas.add(m5);
    var m6 = mesa([[-12, -1], [-8, 4], [6, 4.4], [12, -1]], 6, '#5a3048');
    m6.position.set(40, 0, 60); m6.rotation.y = 2.6; mesas.add(m6);

    // --- the solar field: rows of single-axis trackers, one InstancedMesh per row ---
    var panelGeo = box(4.0, 0.07, 1.8), postGeo = box(0.12, PIV, 0.12), postMat = std('#2a2430');
    var rowsZ = [];
    var nBack = low ? 6 : 12, dz = low ? 6.6 : 3.3;
    for (var r = 0; r < nBack; r++) rowsZ.push(-9.6 - r * dz);
    rowsZ.unshift(-6.3, 3.2); if (!low) rowsZ.unshift(6.5, 11.5, 14.8);
    var allPosts = [];
    rowsZ.forEach(function (z, ri) {
      var xs = [], front = z > 0;
      for (var x = -36; x <= 26; x += 4.15) {
        if (Math.abs(x) < 4.5) continue;                       // the service road
        if (Math.hypot(Math.abs(x) - 2, z) < 10.5) continue;    // clearing around the robot (orbit cameras pass here)
        xs.push(x);
      }
      var pm = std('#8088a0', { map: cells, e: '#ffb27a', ei: 0 }); pm.emissiveMap = sheen;
      var im = new T.InstancedMesh(panelGeo, pm, xs.length);
      im.userData = { xs: xs, z: z, mat: pm, idx: rowsZ.length - 1 - ri };
      st.rows.push(im); root.add(im);
      xs.forEach(function (x) { allPosts.push([x, z]); });
      // torque tube along the row (segments either side of the road)
      var tube = new Merge();
      var xl = xs.filter(function (x) { return x < 0; }), xr = xs.filter(function (x) { return x > 0; });
      [xl, xr].forEach(function (a) { if (a.length) tube.add(box(a[a.length - 1] - a[0] + 3.6, 0.1, 0.1), '#22202a', [(a[0] + a[a.length - 1]) / 2, gy(z) + PIV - 0.05, z]); });
      root.add(tube.mesh());
    });
    // order rows back-to-front for the enter wave
    st.rows.sort(function (a, b) { return a.userData.z - b.userData.z; });
    var posts = new T.InstancedMesh(postGeo, postMat, allPosts.length);
    allPosts.forEach(function (p, i) { dm.position.set(p[0], gy(p[1]) + PIV / 2, p[1]); dm.rotation.set(0, 0, 0); dm.scale.set(1, 1, 1); dm.updateMatrix(); posts.setMatrixAt(i, dm.matrix); });
    root.add(posts);
    // inverter cabinets at a few row ends
    var cab = new Merge();
    [[-38.5, -3.4], [-38.5, -13.3], [28, -6.7], [28, -19.9], [-38.5, -26.5]].forEach(function (p) {
      cab.add(box(1.2, 1.4, 0.8), '#5a5f6c', [p[0], gy(p[1]) + 0.7, p[1]]); cab.add(box(1.4, 0.08, 1.0), '#4a4f5c', [p[0], gy(p[1]) + 1.44, p[1]]);
    });
    root.add(cab.mesh());

    // --- saguaros (one merged unit cactus, instanced) ---
    var sg = new Merge(), SC = '#26302a';
    sg.add(cyl(0.3, 0.36, 4, 7), SC, [0, 2, 0]);
    sg.add(new T.SphereGeometry(0.3, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), SC, [0, 4, 0]);
    // right arm
    sg.add(cyl(0.2, 0.2, 0.8, 6), SC, [0.45, 1.8, 0], [0, 0, Math.PI / 2]);
    sg.add(cyl(0.2, 0.22, 1.5, 6), SC, [0.82, 2.5, 0]);
    sg.add(new T.SphereGeometry(0.2, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), SC, [0.82, 3.25, 0]);
    // left arm (higher)
    sg.add(cyl(0.18, 0.18, 0.6, 6), SC, [-0.38, 2.5, 0], [0, 0, Math.PI / 2]);
    sg.add(cyl(0.18, 0.2, 1.1, 6), SC, [-0.66, 3.0, 0]);
    sg.add(new T.SphereGeometry(0.18, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), SC, [-0.66, 3.55, 0]);
    var cactusGeo = sg.geo();
    var cact = [[-7.2, 2.6, 1.05, 0.4], [23.2, -50, 1.9, 1.2], [-13, -6, 1.2, 2.2], [11.5, 2.2, 0.95, -0.6], [-24, -34, 1.6, 0.3],
                [34, -30, 1.5, 2.6], [-44, -12, 1.7, 1.0], [6, -62, 1.6, -1.2], [-18, 12, 1.1, 0.8], [18, 14, 1.3, 2.0], [40, 4, 1.5, 0.2], [-36, 26, 1.4, 1.5]];
    if (low) cact = cact.filter(function (c, i) { return i % 2 === 0 || i === 1; });
    var cacti = new T.InstancedMesh(cactusGeo, std('#ffffff', { vc: true }), cact.length);
    st.cact = cact; st.cacti = cacti; root.add(cacti);

    // --- rocks + tumbleweeds ---
    var nRock = low ? 18 : 36, rocks = new T.InstancedMesh(new T.DodecahedronGeometry(1, 0), std('#5a3a3a'), nRock);
    for (i = 0; i < nRock; i++) {
      var a = R() * Math.PI * 2, rd = 3.2 + R() * 30, rx = Math.cos(a) * rd, rz = Math.sin(a) * rd * 0.8 - 6;
      if (Math.abs(rx) < 2.6 && rz < 3) rx += rx < 0 ? -3 : 3;
      var s = 0.12 + R() * R() * 0.6;
      dm.position.set(rx, gy(rz) + s * 0.3, rz); dm.rotation.set(R() * 3, R() * 3, R() * 3); dm.scale.set(s * (1 + R() * 0.6), s * 0.7, s); dm.updateMatrix();
      rocks.setMatrixAt(i, dm.matrix);
    }
    root.add(rocks);
    // creosote / brittlebush clumps
    var nBush = low ? 26 : 56, bushes = new T.InstancedMesh(new T.IcosahedronGeometry(0.5, 0), std('#ffffff'), nBush);
    var bushCols = ['#2a3426', '#34392a', '#3e3c2c', '#283024'];
    for (i = 0; i < nBush; i++) {
      var ba = R() * Math.PI * 2, bd = 2.4 + Math.pow(R(), 0.7) * 26, bx = Math.cos(ba) * bd, bz = Math.sin(ba) * bd * 0.9 - 2;
      if (Math.abs(bx) < 1.6 && bz > -2 && bz < 6) bx += bx < 0 ? -2 : 2;
      var bs = 0.3 + R() * 0.45;
      dm.position.set(bx, gy(bz) + bs * 0.2, bz); dm.rotation.set(0, R() * 3, 0); dm.scale.set(bs * (1 + R() * 0.5), bs * 0.6, bs); dm.updateMatrix();
      bushes.setMatrixAt(i, dm.matrix); bushes.setColorAt(i, lin(bushCols[i % 4]));
    }
    root.add(bushes);
    var weedGeo = new T.IcosahedronGeometry(0.42, 1), weedMat = std('#8a6040');
    weedMat.wireframe = true;
    var weedCore = std('#5a3c2c');
    [[-3.6, 3.2, 1.0], [5.2, -1.2, 0.8], [-9, -2, 0.9]].slice(0, low ? 2 : 3).forEach(function (w, wi) {
      var g = new T.Group(), shell = new T.Mesh(weedGeo, weedMat), core = new T.Mesh(new T.IcosahedronGeometry(0.28, 0), weedCore);
      g.add(shell, core); g.scale.setScalar(w[2]); g.position.set(w[0], 0.42 * w[2], w[1]);
      g.userData = { x0: w[0], z0: w[1], s: w[2], ph: wi * 7.3 };
      root.add(g); st.weeds.push(g);
    });

    // --- weather mast (left of the robot): lattice pole, anemometer, vane, beacon ---
    var mast = new T.Group(); mast.position.set(-3.5, 0, -2.6); root.add(mast); st.mast = mast;
    var mm = new Merge(), MC = '#9aa0ae';
    [[-0.12, -0.12], [0.12, -0.12], [0, 0.12]].forEach(function (l) { mm.add(box(0.04, 5.2, 0.04), MC, [l[0], 2.6, l[1]]); });
    for (i = 0; i < 9; i++) mm.add(box(0.28, 0.03, 0.03), MC, [0, 0.4 + i * 0.55, -0.12], [0, 0, i % 2 ? 0.6 : -0.6]);
    mm.add(box(1.4, 0.05, 0.05), MC, [0, 4.6, 0]);
    mm.add(box(0.6, 0.04, 0.4), '#2a3a6a', [0.55, 3.4, 0.15], [0.5, 0, 0]);          // tiny solar panel
    mm.add(box(0.3, 0.4, 0.2), '#c8c8d0', [0, 2.3, 0.15]);                            // logger box
    mm.add(cyl(0.02, 0.02, 0.4, 5), MC, [-0.65, 4.8, 0]);
    mm.add(cyl(0.02, 0.02, 0.4, 5), MC, [0.65, 4.8, 0]);
    mast.add(mm.mesh());
    var cups = new T.Group(), cm = new Merge();
    for (i = 0; i < 3; i++) { var ca = i * 2.094; cm.add(box(0.34, 0.02, 0.02), MC, [Math.cos(ca) * 0.17, 0, Math.sin(ca) * 0.17], [0, -ca, 0]); cm.add(new T.SphereGeometry(0.07, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), '#e8e8f0', [Math.cos(ca) * 0.34, 0, Math.sin(ca) * 0.34], [0, 0, Math.PI / 2]); }
    cups.add(cm.mesh({ ds: true })); cups.position.set(-0.65, 5.0, 0); mast.add(cups); st.cups = cups;
    var vane = new T.Group(), vm = new Merge();
    vm.add(box(0.55, 0.02, 0.02), MC, [0, 0, 0]); vm.add(box(0.02, 0.18, 0.2), MC, [-0.28, 0, 0]); vm.add(new T.ConeGeometry(0.04, 0.12, 5), MC, [0.3, 0, 0], [0, 0, -Math.PI / 2]);
    vane.add(vm.mesh()); vane.position.set(0.65, 5.0, 0); mast.add(vane); st.vane = vane;
    var beacon = new T.Mesh(new T.SphereGeometry(0.07, 6, 4), basic('#ff4a3a')); beacon.position.set(0, 5.28, 0); mast.add(beacon);
    var beaconGlow = sprite(glow, '#ff4a3a', 0.9, 0.7); beaconGlow.position.copy(beacon.position); mast.add(beaconGlow);
    st.beacon = beacon; st.beaconGlow = beaconGlow;
    st.grow.push({ g: mast, d: 0.0 });

    // --- STEM outreach corner: folding table with a model solar car + a little demo panel ---
    var demo = new T.Group(); demo.position.set(4.3, 0, 0.9); demo.rotation.y = -0.5; root.add(demo);
    var dmm = new Merge();
    dmm.add(box(1.8, 0.05, 0.9), '#7a6a66', [0, 0.95, 0]);
    [[-0.8, -0.38], [0.8, -0.38], [-0.8, 0.38], [0.8, 0.38]].forEach(function (l) { dmm.add(box(0.04, 0.95, 0.04), '#6a6e78', [l[0], 0.475, l[1]]); });
    dmm.add(box(0.5, 0.06, 0.28), '#f0b429', [-0.35, 1.03, 0.05]);                     // toy car body
    [[-0.5, -0.15], [-0.2, -0.15], [-0.5, 0.25], [-0.2, 0.25]].forEach(function (w) { dmm.add(cyl(0.06, 0.06, 0.04, 8), '#222', [w[0], 1.0, w[1]], [Math.PI / 2, 0, 0]); });
    dmm.add(box(0.36, 0.02, 0.22), '#24346a', [-0.35, 1.08, 0.05], [0.15, 0, 0]);       // its little panel
    dmm.add(box(0.05, 0.4, 0.05), '#6a6e78', [0.45, 1.17, -0.1]);
    dmm.add(box(0.6, 0.03, 0.42), '#24346a', [0.45, 1.4, -0.1], [0.6, 0, 0]);          // demo panel on a stand
    dmm.add(box(0.12, 0.1, 0.12), '#e0483b', [0.1, 1.02, 0.25]);                        // multimeter
    demo.add(dmm.mesh());
    st.grow.push({ g: demo, d: 0.12 });

    // --- floating dust / pollen motes in the low sun ---
    var nDust = low ? 30 : 70; st.dust = [];
    for (i = 0; i < nDust; i++) st.dust.push([R() * 30 - 12, 0.3 + R() * 4, -R() * 22 + 2, R() * 6.3]);
    var dg = new T.BufferGeometry(); dg.setAttribute('position', new T.BufferAttribute(new Float32Array(nDust * 3), 3));
    var dust = new T.Points(dg, new T.PointsMaterial({ map: glow, color: lin('#ffc890'), size: 0.12, transparent: true, opacity: 0.6, blending: T.AdditiveBlending, depthWrite: false }));
    root.add(dust); st.dustPts = dust;

    st.sunPos = sunPos;
    apply(st, 'idle', 1);
    return st;
  }

  // ---------------------------------------------------------------- choreography
  function setRow(im, tilt, lift) {
    var dm = setRow.dm || (setRow.dm = new T.Object3D()), xs = im.userData.xs;
    for (var i = 0; i < xs.length; i++) {
      dm.position.set(xs[i], gy(im.userData.z) + PIV + (lift || 0), im.userData.z); dm.rotation.set(tilt, 0, 0); dm.scale.set(1, 1, 1); dm.updateMatrix();
      im.setMatrixAt(i, dm.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    im.userData.tilt = tilt;
  }
  function apply(st, mode, p) {
    st.mode = mode; st.p = p;
    var enter = mode === 'enter', exit = mode === 'exit', n = st.rows.length;
    // rows tilt up to the light, back to front (enter) / fold flat to stow front to back (exit)
    st.rows.forEach(function (im, i) {
      var k, tilt;
      if (enter) { k = seg(p, 0.08 + i * (0.62 / n), 0.45); tilt = STOW + (TILT - STOW) * outBack(k); im.userData.flash = k > 0 && k < 1 ? Math.sin(Math.PI * k) : 0; }
      else if (exit) { k = seg(p, (n - 1 - i) * (0.3 / n), 0.4); tilt = TILT + (STOW - TILT) * outCubic(k); im.userData.flash = 0; }
      else { tilt = TILT; im.userData.flash = 0; }
      if (im.userData.tilt !== tilt) setRow(im, tilt, 0);
    });
    // saguaros + props grow out of the sand
    var dm = apply.dm || (apply.dm = new T.Object3D());
    st.cact.forEach(function (c, i) {
      var k = enter ? seg(p, 0.1 + (i % 6) * 0.07, 0.5) : exit ? 1 - seg(p, (i % 6) * 0.04, 0.35) : 1;
      var e = enter ? outBack(k) : exit ? outCubic(k) : 1;
      dm.position.set(c[0], gy(c[1]), c[1]); dm.rotation.set(0, c[3], 0); dm.scale.set(c[2], Math.max(0.001, c[2] * e), c[2]); dm.updateMatrix();
      st.cacti.setMatrixAt(i, dm.matrix);
    });
    st.cacti.instanceMatrix.needsUpdate = true;
    st.grow.forEach(function (it) {
      var k = enter ? seg(p, it.d, 0.5) : exit ? 1 - seg(p, 0.1 + it.d, 0.4) : 1;
      var e = enter ? outBack(k) : exit ? outCubic(k) : 1;
      it.g.visible = k > 0.001; it.g.scale.set(1, Math.max(0.001, e), 1);
    });
    // the sun rises into place and the sky warms; on exit it sinks behind the mesas
    var sk = enter ? outCubic(seg(p, 0, 0.9)) : exit ? 1 - seg(p, 0, 0.8) : 1;
    st.sunK = sk;
    var sy = enter ? -2 + 7 * sk : exit ? 5 - 9 * (1 - sk) : 5;
    st.sun.position.y = sy; st.halos[0].position.y = sy * 0.98; st.halos[1].position.y = sy * 0.97;
    st.sky.material.color.setScalar(0.35 + 0.65 * sk);
    st.halos[0].material.opacity = 0.8 * sk; st.halos[1].material.opacity = 0.45 * sk;
    st.haze.forEach(function (m) { m.material.opacity = m.userData.op * sk; });
    st.lights.forEach(function (L) { L[0].intensity = L[1] * (0.25 + 0.75 * sk); });
    st.dustPts.material.opacity = 0.6 * sk;
  }

  var SCENE = {
    skins: ['qesst'],
    build: function (ctx) { return build(ctx); },
    enter: function (ctx, st, done) { drive(ctx, st, 1350, function (p) { apply(st, 'enter', p); }, function () { apply(st, 'idle', 1); if (done) done(); }); },
    exit: function (ctx, st, done) { drive(ctx, st, 650, function (p) { apply(st, 'exit', p); }, done); },
    update: function (dt, t, ctx, st) {
      tickRun(st, dt);
      var calm = ctx.reducedMotion;
      if (!calm) st.t += dt;
      var tt = st.t;
      st.flutter = Math.max(0, st.flutter - dt * 0.7);
      // glints sweep across the rows (and flash as each row lands during enter)
      var n = st.rows.length;
      st.rows.forEach(function (im, i) {
        var g = calm ? 0 : Math.pow(Math.max(0, Math.sin(tt * 0.5 - i * 0.28)), 40) * 0.8;
        im.userData.mat.emissiveIntensity = Math.min(1.6, g + (im.userData.flash || 0) * 1.2 + st.flutter * (0.4 + 0.6 * Math.sin(tt * 9 + i)));
      });
      if (calm) return;
      // sun shimmer + heat haze breathing
      var sk = st.sunK != null ? st.sunK : 1;
      st.sun.scale.set(1 + 0.012 * Math.sin(tt * 3.1), 1 + 0.02 * Math.sin(tt * 2.3 + 1), 1);
      st.halos[0].material.opacity = (0.75 + 0.06 * Math.sin(tt * 1.7)) * sk;
      st.haze.forEach(function (m, i) {
        m.position.y = m.userData.y + Math.sin(tt * (0.6 + i * 0.25) + i) * 0.18;
        m.scale.y = 1 + 0.25 * Math.sin(tt * (1.1 + i * 0.4) + i * 2);
        m.material.opacity = m.userData.op * sk * (0.8 + 0.2 * Math.sin(tt * 1.9 + i));
      });
      // anemometer spins, vane wobbles, beacon blinks
      st.cups.rotation.y -= dt * (5 + st.flutter * 12);
      st.vane.rotation.y = 0.4 + Math.sin(tt * 0.7) * 0.25 + Math.sin(tt * 2.3) * 0.06;
      var on = (tt % 2.2) < 0.18;
      st.beacon.material.color.setScalar(on ? 1 : 0.25); st.beaconGlow.material.opacity = on ? 0.9 : 0.05;
      // tumbleweeds: drift and roll across in slow loops
      st.weeds.forEach(function (w, i) {
        var u = w.userData, cyc = 16 + i * 5, ph = ((tt + u.ph) % cyc) / cyc, rollX = (ph - 0.5) * 7;
        w.position.x = u.x0 + rollX; w.position.z = u.z0 + Math.sin(ph * 6.28) * 0.3;
        w.position.y = 0.42 * u.s + Math.abs(Math.sin(tt * 3 + i)) * 0.12 * u.s;
        w.rotation.z = -rollX / (0.42 * u.s);
        var fade = Math.min(1, Math.min(ph, 1 - ph) * 10); w.scale.setScalar(u.s * Math.max(0.001, fade));
      });
      // dust motes drifting on the evening breeze
      var pa = st.dustPts.geometry.attributes.position;
      for (var i = 0; i < st.dust.length; i++) {
        var d = st.dust[i], x = d[0] + ((tt * 0.35 + d[3] * 3) % 30);
        if (x > 18) x -= 30;
        pa.setXYZ(i, x, d[1] + Math.sin(tt * 0.8 + d[3]) * 0.3, d[2] + Math.cos(tt * 0.5 + d[3]) * 0.3);
      }
      pa.needsUpdate = true;
    },
    onMove: function (phase, ctx, st) { if (phase === 'start' && !ctx.reducedMotion) st.flutter = 1; },
    look: {
      background: ['#141a40', '#e08a5a'],
      fog: { color: '#7a4a5e', near: 16, far: 125 },
      exposure: 1.0,
      rim: 0.5
    }
  };
  if (window.HeroStage && window.HeroStage.registerScene) window.HeroStage.registerScene('solarfield', SCENE);
})();
