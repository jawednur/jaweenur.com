/* Scene: listening — a late-night listening room / record nook (character "Waveform" / skin flipper).
 * Wall of record cubbies, two big speakers, a turntable on a walnut cabinet, a round rug, a floor lamp,
 * and a soft sound-wave glow on the back wall that pulses to a slow beat (84 BPM).
 * Plain script for three.js r147; registers with HeroStage.registerScene. */
(function () {
  'use strict';
  if (!window.HeroStage || !window.THREE) return;
  var THREE = window.THREE;

  // ---------- small helpers ----------
  function lin(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
  function mat(hex, o) {
    o = o || {};
    return new THREE.MeshStandardMaterial({
      color: lin(hex), roughness: o.r != null ? o.r : 0.85, metalness: o.m || 0, flatShading: true,
      emissive: o.e ? lin(o.e) : new THREE.Color(0), emissiveIntensity: o.ei != null ? o.ei : 1,
      transparent: !!o.op, opacity: o.op || 1, side: o.ds ? THREE.DoubleSide : THREE.FrontSide
    });
  }
  function basic(hex, o) {
    o = o || {};
    return new THREE.MeshBasicMaterial({ color: lin(hex), toneMapped: o.tm !== false, transparent: !!o.op, opacity: o.op || 1, side: o.ds ? THREE.DoubleSide : THREE.FrontSide, map: o.map || null });
  }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function seg(k, a, b) { return clamp01((k - a) / (b - a)); }
  function easeOut(x) { return 1 - Math.pow(1 - x, 3); }
  function backOut(x) { var c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); }
  function rnd(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  // run P[key] from -> to over ms (anime.js if present, else ctx.tween, else instant); apply() each tick
  function drive(ctx, st, key, from, to, ms, done) {
    var P = st.P, fin = false;
    if (st.anim && st.anim.pause) { try { st.anim.pause(); } catch (e) {} }
    st.anim = null;
    function finish() { if (fin) return; fin = true; P[key] = to; st.apply(); if (done) done(); }
    if (ctx.reducedMotion) { finish(); return; }
    P[key] = from; st.apply();
    var A = ctx.anime;
    if (A && typeof A.animate === 'function') {
      try {
        var o = {}; o[key] = [from, to];
        o.duration = ms; o.ease = 'linear'; o.onUpdate = st.apply; o.onComplete = finish;
        st.anim = A.animate(P, o); return;
      } catch (e) { /* fall through */ }
    }
    if (ctx.tween) {
      var tw = {}; tw[key] = to;
      try { ctx.tween(P, tw, ms, function (x) { return x; }).then(finish, finish); return; } catch (e2) {}
    }
    finish();
  }

  var GLOW_TEX = null;
  function glowTexture() {
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var g = c.getContext('2d'), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.12)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  function glowMat(hex, op) {
    return new THREE.MeshBasicMaterial({ map: GLOW_TEX, color: lin(hex), transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  }


  // ---------- build ----------
  var BPM = 84, BEAT = 60 / BPM;
  function build(ctx) {
    var root = ctx.root, low = ctx.quality === 'low';
    var R = rnd(21);
    GLOW_TEX = glowTexture();
    var BOX = new THREE.BoxGeometry(1, 1, 1);
    var tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(), tmpE = new THREE.Euler();
    var st = { P: { k: 1, off: 0, move: 0 }, t: 0, ctx: ctx, low: low, pops: [] };

    function box(parent, m, w, h, d, x, y, z, ry) {
      var me = new THREE.Mesh(BOX, m); me.scale.set(w, h, d); me.position.set(x, y, z);
      if (ry) me.rotation.y = ry; parent.add(me); return me;
    }
    function cyl(parent, m, rt, rb, h, seg, x, y, z) {
      var me = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); me.position.set(x, y, z); parent.add(me); return me;
    }
    function group(parent, x, y, z, ry) { var g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry || 0; parent.add(g); return g; }
    function pop(g) { st.pops.push({ g: g, s: g.scale.clone(), d: Math.hypot(g.position.x, g.position.z) }); return g; }

    var M = {
      wall: mat('#1d1a2b'), wallB: mat('#201b30'), trim: mat('#141220'), wood: mat('#5a3d2c'), woodD: mat('#3a2820'),
      walnut: mat('#4a3022'), grille: mat('#121116', { r: 1 }), cone: mat('#1c1b22', { r: 0.6 }), ring: mat('#3b3a44', { r: 0.4, m: 0.5 }),
      black: mat('#0e0d12'), metal: mat('#8a8f9a', { r: 0.35, m: 0.7 }), fabric: mat('#6b3a46'), fabric2: mat('#2f3a5a'),
      brass: mat('#b08a4a', { r: 0.35, m: 0.7 }), shade: mat('#c89a6a', { e: '#ff9a4a', ei: 0.3, ds: true }), plant: mat('#2f5a3a'),
      pot: mat('#7a4a3a'), frame: mat('#2a2234'), curtain: mat('#3a2440', { ds: true }), bldg: new THREE.MeshBasicMaterial({ color: lin('#0a0a18'), fog: false })
    };

    // ---- floor: dark wood planks (canvas) + round rug under the robot ----
    var floorG = group(root, 0, 0, 0), shell = group(root, 0, 0, 0);
    st.floorG = floorG; st.shell = shell;
    var pc = document.createElement('canvas'); pc.width = pc.height = 256;
    var pg = pc.getContext('2d');
    for (var row = 0; row < 8; row++) {
      var off = (row % 2) * 96 + (row * 37 % 64);
      for (var px = -256; px < 512; px += 192) {
        var v = 0.85 + R() * 0.3;
        pg.fillStyle = 'rgb(' + Math.round(70 * v) + ',' + Math.round(48 * v) + ',' + Math.round(36 * v) + ')';
        pg.fillRect(px + off, row * 32, 192, 32);
        pg.fillStyle = 'rgba(0,0,0,0.55)'; pg.fillRect(px + off, row * 32, 2, 32);
      }
      pg.fillStyle = 'rgba(0,0,0,0.6)'; pg.fillRect(0, row * 32, 256, 2);
    }
    var plankTex = new THREE.CanvasTexture(pc); plankTex.encoding = THREE.sRGBEncoding;
    plankTex.wrapS = plankTex.wrapT = THREE.RepeatWrapping; plankTex.repeat.set(10, 7);
    var floor = box(floorG, new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.7, flatShading: true }), 30, 0.2, 21, 0, -0.12, 0);
    var rc = document.createElement('canvas'); rc.width = rc.height = 256;
    var rgx = rc.getContext('2d');
    var rings = ['#2a2440', '#4a2a44', '#2a2440', '#5a3a3a', '#2a3450', '#3a2a48', '#262036'];
    for (var ri = 0; ri < rings.length; ri++) { rgx.fillStyle = rings[ri]; rgx.beginPath(); rgx.arc(128, 128, 128 - ri * 17, 0, Math.PI * 2); rgx.fill(); }
    rgx.strokeStyle = 'rgba(255,200,150,0.18)'; rgx.lineWidth = 2;
    for (var rj = 0; rj < 24; rj++) { var a0 = rj / 24 * Math.PI * 2; rgx.beginPath(); rgx.arc(128, 128, 104, a0, a0 + 0.12); rgx.stroke(); }
    var rugTex = new THREE.CanvasTexture(rc); rugTex.encoding = THREE.sRGBEncoding;
    var rug = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.03, 40), new THREE.MeshStandardMaterial({ map: rugTex, roughness: 1, flatShading: true }));
    // map the top cap: cylinder caps use planar UVs already
    rug.position.set(0.2, -0.015, 0.1); floorG.add(rug);

    // ---- walls ----
    var BZ = -10.15;
    box(shell, M.wallB, 21.0, 7.6, 0.3, -3.5, 3.8, BZ);               // x -14 .. 7
    box(shell, M.wallB, 2.4, 7.6, 0.3, 12.8, 3.8, BZ);                // x 11.6 .. 14
    box(shell, M.wallB, 4.6, 1.3, 0.3, 9.3, 0.65, BZ);                // under window
    box(shell, M.wallB, 4.6, 2.3, 0.3, 9.3, 6.45, BZ);                // over window
    box(shell, M.trim, 28, 0.2, 0.12, 0, 0.1, -9.95);
    box(shell, M.wall, 0.3, 7.6, 20.6, -13.15, 3.8, 0);
    box(shell, M.wall, 0.3, 7.6, 20.6, 13.15, 3.8, 0);
    box(shell, M.wall, 26.6, 7.6, 0.3, 0, 3.8, 10.15);
    // window frame + curtains
    var wf = group(shell, 9.3, 3.3, -10.0);
    box(wf, M.frame, 4.6, 0.14, 0.26, 0, 2.0, 0); box(wf, M.frame, 4.6, 0.14, 0.26, 0, -2.0, 0);
    box(wf, M.frame, 0.14, 4.0, 0.26, -2.25, 0, 0); box(wf, M.frame, 0.14, 4.0, 0.26, 2.25, 0, 0);
    box(wf, M.frame, 0.08, 4.0, 0.12, 0, 0, 0); box(wf, M.frame, 4.4, 0.08, 0.12, 0, 0.7, 0);
    box(wf, M.frame, 4.9, 0.1, 0.5, 0, -2.05, 0.15);
    st.curtains = [];
    [-1, 1].forEach(function (sx) {
      var cg = group(shell, 9.3 + sx * 2.55, 5.6, -9.7);
      for (var f = 0; f < 4; f++) box(cg, M.curtain, 0.32, 5.4, 0.12, sx * (f * 0.2 - 0.3), -2.7, (f % 2) * 0.1);
      st.curtains.push(cg);
    });
    box(shell, M.brass, 6.4, 0.05, 0.05, 9.3, 5.65, -9.7);
    // outside: night skyline (does not move with the walls; fades with them)
    var outside = group(root, 0, 0, 0); st.outside = outside;
    var skyG = new THREE.PlaneGeometry(40, 22, 1, 4), skyC = [], cTop = lin('#0b0a1e'), cBot = lin('#3a2a5a');
    for (var sv = 0; sv < skyG.attributes.position.count; sv++) { var sy = (skyG.attributes.position.getY(sv) + 11) / 22; var cc = cBot.clone().lerp(cTop, Math.pow(sy, 0.55)); skyC.push(cc.r, cc.g, cc.b); }
    skyG.setAttribute('color', new THREE.Float32BufferAttribute(skyC, 3));
    st.skyMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    var sky = new THREE.Mesh(skyG, st.skyMat); sky.position.set(14, 6, -34); outside.add(sky);
    var winPts = [];
    [[7, 4.6, 3], [10.2, 6.4, 2.8], [13.4, 5.2, 3.4], [16.6, 7.6, 3], [19.8, 4.8, 3.2], [4.0, 5.8, 3]].forEach(function (b, i) {
      var z = -25 - (i % 2) * 1.8;
      box(outside, M.bldg, b[2], b[1], 3, b[0], b[1] / 2 - 1, z);
      for (var r = 1; r < Math.floor(b[1] / 0.55); r++) for (var c = 0; c < Math.floor(b[2] / 0.45); c++) if (R() < 0.22) winPts.push([b[0] - b[2] / 2 + 0.3 + c * 0.45, r * 0.55 - 0.8, z + 1.52]);
    });
    if (low) winPts = winPts.filter(function (p, i) { return i % 2 === 0; });
    var winMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    var winIM = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.18, 0.24), winMat, Math.max(1, winPts.length));
    winPts.forEach(function (p, i) {
      tmpM.makeTranslation(p[0], p[1], p[2]); winIM.setMatrixAt(i, tmpM);
      winIM.setColorAt(i, lin(R() < 0.35 ? '#c9a0ff' : '#ffc98a').multiplyScalar(0.3 + R() * 0.4));
    });
    winIM.count = winPts.length;
    outside.add(winIM);

    // ---- record shelving (left): 5 x 4 cubbies of sleeves ----
    var shelf = pop(group(root, -7.6, 0, -9.35, 0));
    var COLS = 5, ROWS = 4, CW = 1.5, CH = 1.0, CD = 0.9, T = 0.08, X0 = -COLS * CW / 2, Y0 = 0.15;
    var frame = [];
    for (var cx = 0; cx <= COLS; cx++) frame.push([X0 + cx * CW, Y0 + ROWS * CH / 2, 0, T, ROWS * CH + T, CD]);
    for (var cy = 0; cy <= ROWS; cy++) frame.push([0, Y0 + cy * CH, 0, COLS * CW + T, T, CD]);
    var frameIM = new THREE.InstancedMesh(BOX, M.wood, frame.length);
    frame.forEach(function (b, i) { tmpM.compose(tmpV.set(b[0], b[1], b[2]), tmpQ.identity(), tmpS.set(b[3], b[4], b[5])); frameIM.setMatrixAt(i, tmpM); });
    shelf.add(frameIM);
    box(shelf, M.woodD, COLS * CW, ROWS * CH, 0.04, 0, Y0 + ROWS * CH / 2, -CD / 2 + 0.02);
    var sleevePal = ['#c8463a', '#e0a83a', '#2f6fa8', '#3f9a7a', '#d9d2c0', '#7a3a8a', '#e86f4a', '#1f2a44', '#9ab0c8', '#b83a6a', '#f0d27a', '#2a2a2e', '#5a7a3a', '#3a5ab8', '#1a1a20', '#26222e', '#e9e2cf', '#1a1a20'];
    var sleeves = [];
    var cubbyN = 0;
    for (var yy = 0; yy < ROWS; yy++) for (var xx = 0; xx < COLS; xx++) {
      var cub = cubbyN++;
      if (low && (xx + yy) % 2) continue;
      var bx = X0 + xx * CW + T / 2 + 0.06, by = Y0 + yy * CH + T / 2;
      var n = 34 + Math.floor(R() * 14), x = bx, gapAt = R() < 0.4 ? Math.floor(R() * n) : -1;
      for (var j = 0; j < n && x < bx + CW - T - 0.12; j++) {
        var th = 0.02 + R() * 0.012, lean = 0;
        if (j === gapAt) { x += 0.22; lean = -0.3; }
        var sz = 0.83 + R() * 0.02;
        sleeves.push({ x: x + th / 2 + Math.sin(-lean) * sz * 0.5, y: by + Math.cos(lean) * sz / 2, z: 0.02 + (R() - 0.5) * 0.04, th: th, s: sz, lean: lean, c: sleevePal[Math.floor(R() * sleevePal.length)], d: cub / 20 + j * 0.0015 });
        x += th + 0.004;
      }
      if (R() < 0.4) { // a face-out record leaning at the front of the cubby
        sleeves.push({ x: bx + CW / 2 - 0.1, y: by + 0.42, z: 0.36, th: 0.02, s: 0.82, lean: 0, rx: -0.12, face: true, c: sleevePal[Math.floor(R() * sleevePal.length)], d: cub / 20 + 0.08 });
      }
    }
    var SG = new THREE.BufferGeometry();
    SG.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5,      // front
      -0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5,      // top
      -0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.5  // left
    ], 3));
    SG.computeVertexNormals();
    var sleeveIM = new THREE.InstancedMesh(SG, mat('#ffffff', { r: 0.7 }), sleeves.length);
    sleeves.forEach(function (sl, i) { sleeveIM.setColorAt(i, lin(sl.c).multiplyScalar(0.8)); });
    shelf.add(sleeveIM);
    st.sleeves = sleeves; st.sleeveIM = sleeveIM; st.lastSlide = -1;
    // face-out sleeves along the top of the unit, two with the vinyl peeking out
    var topY = Y0 + ROWS * CH + T / 2;
    var vinyl = new THREE.CylinderGeometry(0.4, 0.4, 0.015, 24), labelG = new THREE.CylinderGeometry(0.13, 0.13, 0.017, 12);
    [['#e86f4a', 1], ['#2f6fa8', 0], ['#f0d27a', 1], ['#3f9a7a', 0], ['#b83a6a', 0]].forEach(function (f, i) {
      var fg2 = group(shelf, X0 + 0.75 + i * 1.5, topY, -0.18); fg2.rotation.x = -0.1;
      if (f[1]) {
        var vd = new THREE.Mesh(vinyl, M.black); vd.rotation.x = Math.PI / 2; vd.position.set(0.18, 0.62, -0.05); fg2.add(vd);
        var lb = new THREE.Mesh(labelG, basic(i ? '#ff6fd0' : '#f0d27a')); lb.rotation.x = Math.PI / 2; lb.position.set(0.18, 0.62, -0.04); fg2.add(lb);
      }
      box(fg2, mat(f[0], { r: 0.7 }), 0.86, 0.86, 0.03, 0, 0.43, 0);
      var art = new THREE.Mesh(new THREE.CircleGeometry(0.27, 14), mat(i % 2 ? '#f4ead2' : '#1a1622')); art.position.set(-0.04, 0.45, 0.02); fg2.add(art);
      var art2 = new THREE.Mesh(new THREE.CircleGeometry(0.08, 10), mat(f[0])); art2.position.set(-0.04, 0.45, 0.025); fg2.add(art2);
    });

    // ---- media cabinet + turntable + amp (right of the robot) ----
    var cab = pop(group(root, 3.6, 0, -8.7, 0));
    box(cab, M.walnut, 4.4, 1.05, 1.0, 0, 0.62, 0);
    [-1.6, -0.55, 0.55, 1.6].forEach(function (lx) { var l = box(cab, M.black, 0.06, 0.12, 0.06, lx * 1.2 > 2 ? 2 : lx, 0.06, 0.3); l.position.x = lx > 0 ? 2.0 : -2.0; l.position.z = lx > 1 || lx < -1 ? 0.35 : -0.35; });
    for (var dI = 0; dI < 4; dI++) { box(cab, M.woodD, 1.0, 0.85, 0.03, -1.6 + dI * 1.07, 0.62, 0.51); box(cab, M.brass, 0.18, 0.03, 0.03, -1.6 + dI * 1.07, 0.9, 0.54); }
    // records stored inside (glimpse through an open bay)
    var tt = group(cab, -0.8, 1.15, 0.05, 0.08);
    box(tt, M.walnut, 1.15, 0.14, 0.9, 0, 0.07, 0);
    var platter = group(tt, -0.12, 0.17, 0);
    cyl(platter, M.ring, 0.4, 0.4, 0.04, 20, 0, 0, 0);
    cyl(platter, M.black, 0.38, 0.38, 0.02, 20, 0, 0.03, 0);
    var label = cyl(platter, basic('#e86f4a'), 0.12, 0.12, 0.022, 12, 0, 0.035, 0);
    box(platter, basic('#f0d27a'), 0.05, 0.024, 0.02, 0.06, 0.036, 0);   // label mark (shows the spin)
    st.platter = platter;
    var arm = group(tt, 0.42, 0.18, -0.28, -0.55);
    cyl(arm, M.metal, 0.05, 0.05, 0.1, 8, 0, 0, 0);
    box(arm, M.metal, 0.03, 0.03, 0.62, 0, 0.06, 0.3);
    box(arm, M.black, 0.06, 0.04, 0.09, 0, 0.05, 0.62);
    st.arm = arm;
    // amp with VU meters
    var amp = group(cab, 1.0, 1.15, 0.05, -0.05);
    box(amp, M.black, 1.3, 0.34, 0.8, 0, 0.17, 0);
    st.vuMat = new THREE.MeshBasicMaterial({ color: lin('#ffb066'), toneMapped: false });
    st.needles = [];
    [-0.3, 0.12].forEach(function (vx) {
      box(amp, st.vuMat, 0.34, 0.18, 0.01, vx, 0.19, 0.41);
      var nd = group(amp, vx, 0.11, 0.42); box(nd, M.black, 0.01, 0.15, 0.01, 0, 0.075, 0); st.needles.push(nd);
    });
    cyl(amp, M.metal, 0.07, 0.07, 0.05, 10, 0.48, 0.17, 0.42).rotation.x = Math.PI / 2;
    // a small stack of sleeves on the cabinet
    box(cab, mat('#2f6fa8'), 0.85, 0.05, 0.85, 1.8, 1.22, 0.0, 0.2);
    box(cab, mat('#d9d2c0'), 0.85, 0.05, 0.85, 1.8, 1.27, 0.0, -0.1);

    // ---- two big speakers ----
    st.cones = [];
    [0.95, 6.35].forEach(function (sx, i) {
      var sp = pop(group(root, sx, 0, -8.5, i ? -0.12 : 0.12));
      box(sp, M.walnut, 1.2, 2.7, 1.0, 0, 1.45, 0);
      box(sp, M.black, 1.24, 0.1, 1.04, 0, 0.05, 0);
      box(sp, M.grille, 1.04, 2.5, 0.03, 0, 1.45, 0.5);
      [[0.62, 0.36], [1.42, 0.36], [2.3, 0.14]].forEach(function (c, ci) {
        var ring = new THREE.Mesh(new THREE.TorusGeometry(c[1], 0.04, 4, 18), M.ring); ring.position.set(0, c[0], 0.53); sp.add(ring);
        var cone = new THREE.Mesh(new THREE.ConeGeometry(c[1] * 0.96, 0.16, 16, 1, true), M.cone);
        cone.rotation.x = -Math.PI / 2; cone.position.set(0, c[0], 0.47); sp.add(cone);
        var cap = new THREE.Mesh(new THREE.SphereGeometry(c[1] * 0.28, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), M.ring);
        cap.rotation.x = Math.PI / 2; cap.position.set(0, c[0], 0.42); sp.add(cap);
        if (ci < 2) st.cones.push({ m: cone, cap: cap, z: 0.47 });
      });
    });

    // ---- sound-wave glow on the back wall, above head height ----
    var NB = low ? 40 : 72, WX0 = -3.0, WX1 = 6.8, WY = 4.45;
    st.wave = { n: NB, x0: WX0, x1: WX1, y: WY };
    var barIM = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), NB);
    st.barCols = [];
    var cA = lin('#ff6fd0'), cB = lin('#8f7bff'), cC = lin('#5fd9ff');
    for (var b = 0; b < NB; b++) {
      var u = b / (NB - 1), col = u < 0.5 ? cA.clone().lerp(cB, u * 2) : cB.clone().lerp(cC, (u - 0.5) * 2);
      st.barCols.push(col); barIM.setColorAt(b, col);
      tmpM.makeTranslation(0, -100, 0); barIM.setMatrixAt(b, tmpM);
    }
    barIM.position.z = -9.96; barIM.frustumCulled = false;
    shell.add(barIM); st.barIM = barIM;
    var wglow = new THREE.Mesh(new THREE.PlaneGeometry(14, 4.2), glowMat('#9a6bff', 0.32)); wglow.position.set((WX0 + WX1) / 2, WY, -9.97); shell.add(wglow); st.wglow = wglow;
    var wline = box(shell, new THREE.MeshBasicMaterial({ color: lin('#c9a8ff'), toneMapped: false, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }), WX1 - WX0 + 0.4, 0.02, 0.01, (WX0 + WX1) / 2, WY, -9.95);
    st.wline = wline;
    var waveLight = new THREE.PointLight(lin('#a070ff'), 2.6, 10, 2); waveLight.position.set(2.2, 4.6, -8.2);
    waveLight.userData.sceneLight = true; shell.add(waveLight); st.waveLight = waveLight;

    // ---- floor lamp + armchair + side table (left) ----
    var lamp = pop(group(root, -4.3, 0, -5.0, 0));
    cyl(lamp, M.black, 0.3, 0.34, 0.06, 12, 0, 0.03, 0);
    cyl(lamp, M.brass, 0.03, 0.03, 3.2, 6, 0, 1.6, 0);
    var shade = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.5, 0.55, 12, 1, true), M.shade); shade.position.y = 3.25; lamp.add(shade);
    var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), basic('#ffd9a8', { tm: false })); bulb.position.y = 3.1; lamp.add(bulb);
    var lampLight = new THREE.PointLight(lin('#ffae63'), 3.2, 9, 1.7); lampLight.position.set(0, 2.9, 0.2);
    lampLight.userData.sceneLight = true; lamp.add(lampLight); st.lampLight = lampLight;
    var pool = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), glowMat('#ffa050', 0.28)); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.02; lamp.add(pool);
    var halo = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), glowMat('#ffb070', 0.35)); halo.position.set(0, 3.2, 0.1); lamp.add(halo);
    st.lampGlow = [pool, halo]; st.shadeMat = M.shade;
    var chair = pop(group(root, -6.6, 0, -4.4, 0.75));
    box(chair, M.fabric, 1.7, 0.5, 1.5, 0, 0.45, 0);
    box(chair, M.fabric, 1.7, 1.1, 0.35, 0, 1.05, -0.62).rotation.x = -0.12;
    box(chair, M.fabric, 0.3, 0.75, 1.5, -0.85, 0.75, 0); box(chair, M.fabric, 0.3, 0.75, 1.5, 0.85, 0.75, 0);
    box(chair, M.fabric2, 0.7, 0.4, 0.2, 0.35, 0.95, -0.35).rotation.z = 0.2;
    [[-0.7, -0.6], [0.7, -0.6], [-0.7, 0.6], [0.7, 0.6]].forEach(function (p) { box(chair, M.woodD, 0.1, 0.2, 0.1, p[0], 0.1, p[1]); });
    var side = pop(group(root, -8.4, 0, -6.6, 0.3));
    cyl(side, M.woodD, 0.45, 0.45, 0.06, 12, 0, 1.0, 0); cyl(side, M.woodD, 0.05, 0.05, 1.0, 6, 0, 0.5, 0); cyl(side, M.woodD, 0.3, 0.3, 0.04, 12, 0, 0.02, 0);
    var hp = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 5, 14, Math.PI), M.black); hp.position.set(0.05, 1.05, 0.05); hp.rotation.x = -Math.PI / 2; side.add(hp);
    cyl(side, M.pot, 0.08, 0.08, 0.16, 8, -0.2, 1.11, -0.15);

    // ---- foreground: record crate + leaning stack + plant ----
    var crate = pop(group(root, -5.4, 0, 1.7, 0.5));
    box(crate, M.wood, 1.3, 0.08, 0.9, 0, 0.04, 0);
    [-1, 1].forEach(function (s) { box(crate, M.wood, 1.3, 0.7, 0.06, 0, 0.38, s * 0.42); box(crate, M.wood, 0.06, 0.7, 0.9, s * 0.62, 0.38, 0); });
    var cr = [];
    for (var ci2 = 0; ci2 < (low ? 8 : 16); ci2++) cr.push(ci2);
    var crateIM = new THREE.InstancedMesh(BOX, sleeveIM.material, cr.length);
    cr.forEach(function (i) {
      tmpE.set(0, 0, -0.35 + i * 0.03); tmpQ.setFromEuler(tmpE);
      tmpM.compose(tmpV.set(-0.5 + i * 0.065, 0.48, 0), tmpQ, tmpS.set(0.03, 0.8, 0.78)); crateIM.setMatrixAt(i, tmpM);
      crateIM.setColorAt(i, lin(sleevePal[(i * 5) % sleevePal.length]).multiplyScalar(0.8));
    });
    crate.add(crateIM);
    var lean = pop(group(root, 5.6, 0, 1.4, -0.6));
    for (var li = 0; li < (low ? 2 : 4); li++) { var rec = box(lean, mat(sleevePal[(li * 3 + 2) % sleevePal.length]), 0.85, 0.85, 0.03, li * 0.05, 0.43, -li * 0.05); rec.rotation.x = -0.25; }
    var plant = pop(group(root, 9.5, 0, -6.5, 0));
    cyl(plant, M.pot, 0.4, 0.3, 0.7, 10, 0, 0.35, 0);
    for (var lf = 0; lf < 6; lf++) { var leaf = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.6, 4), M.plant); leaf.position.set(Math.cos(lf) * 0.25, 1.3, Math.sin(lf) * 0.25); leaf.rotation.z = Math.cos(lf) * 0.5; leaf.rotation.x = Math.sin(lf) * 0.5; plant.add(leaf); }
    // front wall: sofa + framed print (seen when the camera orbits behind)
    var sofa = pop(group(root, 0, 0, 9.3, Math.PI));
    box(sofa, M.fabric2, 4.2, 0.6, 1.4, 0, 0.5, 0); box(sofa, M.fabric2, 4.2, 1.2, 0.35, 0, 1.0, -0.55);
    box(sofa, M.fabric2, 0.35, 0.9, 1.4, -2.1, 0.75, 0); box(sofa, M.fabric2, 0.35, 0.9, 1.4, 2.1, 0.75, 0);
    box(sofa, M.fabric, 0.7, 0.6, 0.2, -1.2, 1.05, -0.3).rotation.z = 0.15;
    box(shell, M.frame, 3.2, 2.0, 0.06, 0, 3.6, 9.98);
    box(shell, mat('#3a2a5a'), 2.9, 1.7, 0.02, 0, 3.6, 9.94);
    var pr = new THREE.Mesh(new THREE.CircleGeometry(0.6, 16), mat('#e86f4a')); pr.position.set(0.3, 3.6, 9.92); pr.rotation.y = Math.PI; shell.add(pr);

    // ---- lights ----
    var hemi = new THREE.HemisphereLight(lin('#5a4a90'), lin('#3a2418'), 0.85);
    hemi.userData.sceneLight = true; root.add(hemi); st.hemi = hemi;
    var fill = new THREE.PointLight(lin('#ffb08a'), 1.2, 11, 1.6); fill.position.set(1.0, 5.0, 3.0);
    fill.userData.sceneLight = true; root.add(fill); st.fill = fill;
    var moonL = new THREE.DirectionalLight(lin('#8a8aff'), 0.3); moonL.position.set(8, 5, -14); moonL.target.position.set(4, 0, -4);
    moonL.userData.sceneLight = true; root.add(moonL); root.add(moonL.target);
    st.base = { hemi: hemi.intensity, fill: fill.intensity, lamp: lampLight.intensity, wave: waveLight.intensity };
    st.apply = function () { apply(st); };
    return st;
  }

  // ---------- state application ----------
  var M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler();
  function beatEnv(t) { var ph = (t % BEAT) / BEAT; return Math.exp(-ph * 5.5); }
  function apply(st) {
    var P = st.P, k = P.k, off = P.off, vis = 1 - off, t = st.t, still = st.ctx.reducedMotion;
    var fe = easeOut(seg(k, 0, 0.3)) * (1 - Math.pow(seg(off, 0.35, 1), 2));
    st.floorG.position.y = -1.2 * (1 - fe);
    var we = easeOut(seg(k, 0.04, 0.42)) * (1 - Math.pow(seg(off, 0.2, 0.95), 2));
    st.shell.position.y = -8 * (1 - we);
    st.outside.visible = we > 0.85;
    st.skyMat.color.setScalar(seg(we, 0.85, 1));
    st.pops.forEach(function (p) {
      var d0 = 0.12 + Math.min(1, p.d / 12) * 0.3, d1 = Math.min(0.75, 0.05 + p.d / 12 * 0.5);
      var a = backOut(seg(k, d0, d0 + 0.28)) * (1 - easeOut(seg(off, d1 * 0.4, d1 * 0.4 + 0.35)));
      a = Math.max(0.001, a);
      p.g.scale.set(p.s.x * a, p.s.y * a, p.s.z * a);
    });
    // records slide into their cubbies (only rewritten while k changes)
    if (st.lastSlide !== k) {
      st.lastSlide = k;
      var sl = st.sleeves, im = st.sleeveIM;
      for (var i = 0; i < sl.length; i++) {
        var r = sl[i], a2 = easeOut(seg(k, 0.3 + r.d * 0.5, 0.52 + r.d * 0.5));
        E.set(r.rx || 0, 0, r.lean); Q.setFromEuler(E);
        V.set(r.x, r.y + (1 - a2) * 0.05, r.z + (1 - a2) * 1.1);
        if (r.face) S.set(r.s, r.s, r.th); else S.set(r.th, r.s, r.s);
        S.multiplyScalar(Math.max(0.001, Math.min(1, a2 * 4)));
        M4.compose(V, Q, S); im.setMatrixAt(i, M4);
      }
      im.instanceMatrix.needsUpdate = true;
    }
    // sound wave: grows in late in the enter, collapses first on exit, pulses on the beat
    var wk = seg(k, 0.55, 0.95) * (1 - seg(off, 0, 0.35));
    var beat = still ? 0.5 : beatEnv(t), amp = (0.45 + 0.55 * beat) * (1 + P.move * 0.7);
    var W = st.wave, n = W.n, w = (W.x1 - W.x0) / n;
    for (var b = 0; b < n; b++) {
      var u = b / (n - 1), env = Math.pow(Math.sin(u * Math.PI), 0.7);
      var tt = still ? 1.7 : t, nz = 0.5 + 0.5 * Math.sin(tt * 2.1 + b * 0.55) * Math.sin(tt * 1.3 + b * 0.23);
      var h = Math.max(0.02, (0.08 + 1.05 * env * nz * amp) * easeOut(seg(wk, u * 0.4, u * 0.4 + 0.6)));
      M4.compose(V.set(W.x0 + (b + 0.5) * w, W.y, 0), Q.identity(), S.set(w * 0.55, h, 1));
      st.barIM.setMatrixAt(b, M4);
    }
    st.barIM.instanceMatrix.needsUpdate = true;
    st.barIM.material.opacity = 0.8 * Math.min(1, wk * 2) * (0.75 + 0.25 * beat + P.move * 0.2);
    st.wglow.material.opacity = (0.16 + 0.2 * beat + P.move * 0.25) * wk;
    st.wline.material.opacity = 0.35 * wk;
    st.waveLight.intensity = st.base.wave * wk * (0.6 + 0.6 * beat + P.move * 0.8);
    // lamp + room lights
    var lampOn = seg(k, 0.15, 0.3) * (1 - seg(off, 0.1, 0.5));
    if (k < 0.3 && k > 0.15 && Math.sin(k * 90) > 0.3) lampOn *= 0.3;    // a little switch-on stutter
    st.lampLight.intensity = st.base.lamp * lampOn;
    st.lampGlow[0].material.opacity = 0.28 * lampOn; st.lampGlow[1].material.opacity = 0.35 * lampOn;
    st.shadeMat.emissiveIntensity = 0.06 + 0.26 * lampOn;
    st.hemi.intensity = st.base.hemi * (0.4 + 0.6 * seg(k, 0, 0.3)) * (1 - 0.6 * off);
    st.fill.intensity = st.base.fill * seg(k, 0, 0.4) * vis;
    // speaker cones + VU needles thump on the beat
    var thump = still ? 0 : beat * wk;
    st.cones.forEach(function (c, i) { c.m.position.z = c.z + thump * (i % 2 ? 0.02 : 0.045); c.cap.position.z = 0.42 + thump * 0.04; });
    st.needles.forEach(function (nd, i) { nd.rotation.z = 0.9 - (still ? 0.6 : (0.25 + 1.1 * beat * (0.8 + 0.2 * Math.sin(t * 3 + i)))) * wk; });
    st.vuMat.color.copy(lin('#ffb066')).multiplyScalar(0.15 + 0.75 * wk);
  }

  HeroStage.registerScene('listening', {
    skins: ['flipper'],
    build: build,
    enter: function (ctx, st, done) { st.P.off = 0; drive(ctx, st, 'k', 0, 1, 1300, done); },
    exit: function (ctx, st, done) { drive(ctx, st, 'off', 0, 1, 650, done); },
    update: function (dt, t, ctx, st) {
      st.t = t;
      if (!ctx.reducedMotion) {
        var spin = st.P.k * (1 - st.P.off);
        st.platter.rotation.y -= dt * 3.5 * spin;
        st.curtains.forEach(function (c, i) { c.rotation.z = Math.sin(t * 0.6 + i * 1.7) * 0.012; });
      }
      apply(st);
    },
    onMove: function (phase, ctx, st) {
      var to = phase === 'start' ? 1 : 0;
      if (ctx.reducedMotion) { st.P.move = to; st.apply(); return; }
      if (ctx.anime && typeof ctx.anime.animate === 'function') {
        try { ctx.anime.animate(st.P, { move: to, duration: to ? 400 : 900, ease: 'outQuad', onUpdate: st.apply }); return; } catch (e) {}
      }
      if (ctx.tween) ctx.tween(st.P, { move: to }, to ? 400 : 900, 'outQuad');
      else st.P.move = to;
    },
    look: {
      background: ['#07061a', '#1a1222'],
      fog: { color: '#120e1c', near: 13, far: 46 },
      exposure: 1.0,
      rim: 0.9
    }
  });
})();
