/* Scene: reno — a half-renovated room at night (character "Surveyor" / skin renoscan).
 * One wall of bare studs around a rough window opening, drywall sheets leaning, a step ladder, paint cans
 * and a roller tray on a drop cloth, swaying plastic sheeting, a tripod work light throwing a hard pool,
 * and faint blue LiDAR measurement lines on the floor and walls.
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
  function build(ctx) {
    var root = ctx.root, low = ctx.quality === 'low';
    var R = rnd(5);
    GLOW_TEX = glowTexture();
    var BOX = new THREE.BoxGeometry(1, 1, 1);
    var tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3();
    var st = { P: { k: 1, off: 0, move: 0, draw: 1, scan: 0, glow: 0 }, t: 0, ctx: ctx, low: low, pops: [] };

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
      drywall: mat('#4b4f58'), drywall2: mat('#575b63'), mud: mat('#6d7077'), stud: mat('#ffffff'), studD: mat('#7a6044'),
      osb: mat('#4a3826'), insul: mat('#7a5656', { r: 1 }), trim: mat('#22232a'), metal: mat('#6b7078', { r: 0.4, m: 0.6 }),
      yellow: mat('#e0a42a', { r: 0.5 }), black: mat('#141519'), can: mat('#9aa0a8', { r: 0.35, m: 0.6 }), sage: mat('#7d9a7a'),
      clay: mat('#c46a4a'), tray: mat('#5a6472', { r: 0.5, m: 0.3 }), roller: mat('#d8d0c0', { r: 1 }), blueTape: mat('#3a7ad0'),
      bucket: mat('#d8d8d0'), red: mat('#b8402a'), house: new THREE.MeshBasicMaterial({ color: lin('#090c14'), fog: false })
    };

    // ---- floor: plywood subfloor (canvas) ----
    var floorG = group(root, 0, 0, 0), shell = group(root, 0, 0, 0);
    st.floorG = floorG; st.shell = shell;
    var pc = document.createElement('canvas'); pc.width = pc.height = 256;
    var g = pc.getContext('2d');
    g.fillStyle = '#5a4734'; g.fillRect(0, 0, 256, 256);
    for (var gr = 0; gr < 70; gr++) { g.fillStyle = 'rgba(' + (R() < 0.5 ? '60,40,22' : '150,120,80') + ',' + (0.12 + R() * 0.18) + ')'; g.fillRect(0, R() * 256, 256, 1 + R() * 3); }
    for (var kn = 0; kn < 5; kn++) { g.fillStyle = 'rgba(60,40,20,0.35)'; g.beginPath(); g.ellipse(R() * 256, R() * 256, 10 + R() * 8, 3 + R() * 2, 0, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(20,12,6,0.85)'; g.fillRect(0, 0, 256, 3); g.fillRect(0, 0, 3, 256); g.fillRect(128, 128, 128, 3);
    g.fillStyle = 'rgba(30,20,10,0.6)';
    for (var sc = 0; sc < 8; sc++) { g.fillRect(10 + sc * 32, 12, 3, 3); g.fillRect(10 + sc * 32, 140, 3, 3); }
    var plyTex = new THREE.CanvasTexture(pc); plyTex.encoding = THREE.sRGBEncoding;
    plyTex.wrapS = plyTex.wrapT = THREE.RepeatWrapping; plyTex.repeat.set(6, 4);
    box(floorG, new THREE.MeshStandardMaterial({ map: plyTex, roughness: 0.9, flatShading: true }), 30, 0.2, 21, 0, -0.1, 0);
    // drop cloth under the paint corner
    var cloth = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 3.4), new THREE.MeshStandardMaterial({ color: lin('#525a64'), roughness: 0.6, flatShading: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    cloth.rotation.x = -Math.PI / 2; cloth.rotation.z = 0.15; cloth.position.set(3.4, 0.004, -2.2); floorG.add(cloth);
    // painter's tape on the floor marking a layout line
    var tapeM = new THREE.MeshStandardMaterial({ color: lin('#3a7ad0'), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    [[-7, 3.2, 6, 0.08], [-4.05, 0.4, 0.08, 5.6]].forEach(function (tp) { var tm = new THREE.Mesh(new THREE.PlaneGeometry(tp[2], tp[3]), tapeM); tm.rotation.x = -Math.PI / 2; tm.position.set(tp[0], 0.005, tp[1]); floorG.add(tm); });

    // ---- walls: drywall on the left of the back wall, bare studs on the right ----
    var BZ = -10.15, SX0 = 2.0, SX1 = 13.0;
    box(shell, M.drywall, 16, 7.4, 0.12, -6.0, 3.7, BZ + 0.08);                 // x -14 .. 2
    // mudded joints + patches + blue tape marks on the drywall
    [[-9.4, 3.7, 0.22, 7.2], [-5.4, 3.7, 0.22, 7.2], [-1.4, 3.7, 0.2, 7.2], [-7.4, 2.4, 4, 0.2]].forEach(function (m) { box(shell, M.mud, m[2], m[3], 0.02, m[0], m[1], BZ + 0.15); });
    box(shell, M.mud, 0.9, 0.6, 0.02, -11.2, 1.3, BZ + 0.155); box(shell, M.mud, 0.5, 0.5, 0.02, -3.6, 4.8, BZ + 0.155);
    [[-11.2, 1.65, 0.3], [-3.6, 5.12, 0.25], [-8.0, 0.8, 0.25]].forEach(function (b) { box(shell, M.blueTape, b[2], 0.05, 0.01, b[0], b[1], BZ + 0.17).rotation.z = 0.5; box(shell, M.blueTape, b[2], 0.05, 0.01, b[0], b[1], BZ + 0.17).rotation.z = -0.5; });
    // exterior sheathing + insulation behind the studs, with the window rough opening (x 5.4..8.6, y 2.0..4.8)
    var WX0 = 5.4, WX1 = 8.6, WY0 = 2.0, WY1 = 4.8, SZ = BZ - 0.32;
    box(shell, M.osb, WX0 - SX0, 7.4, 0.1, (SX0 + WX0) / 2, 3.7, SZ);
    box(shell, M.osb, SX1 + 1 - WX1, 7.4, 0.1, (WX1 + SX1 + 1) / 2, 3.7, SZ);
    box(shell, M.osb, WX1 - WX0, WY0, 0.1, (WX0 + WX1) / 2, WY0 / 2, SZ);
    box(shell, M.osb, WX1 - WX0, 7.4 - WY1, 0.1, (WX0 + WX1) / 2, (7.4 + WY1) / 2, SZ);
    [[2.9, 3.2], [3.5, 5.5], [10.1, 2.4], [11.3, 4.6]].forEach(function (b) { box(shell, M.insul, 0.5, b[1], 0.22, b[0], b[1] / 2 + 0.15, BZ - 0.15); });
    // studs (instanced; they rise one by one in enter)
    var studs = [];
    for (var sx = SX0 + 0.1; sx < SX1; sx += 0.62) {
      if (sx > WX0 + 0.05 && sx < WX1 - 0.05) {   // cripples above and below the opening
        studs.push({ x: sx, y0: 0.1, h: WY0 - 0.15 }); studs.push({ x: sx, y0: WY1 + 0.32, h: 7.2 - WY1 - 0.32 });
      } else studs.push({ x: sx, y0: 0.1, h: 7.1 });
    }
    [WX0 - 0.06, WX1 + 0.06].forEach(function (kx) { studs.push({ x: kx, y0: 0.1, h: 7.1 }); });
    studs.push({ x: (WX0 + WX1) / 2, y0: WY1, h: 0.3, w: WX1 - WX0 + 0.24, d: 0.3 });     // header
    studs.push({ x: (WX0 + WX1) / 2, y0: WY0 - 0.08, h: 0.08, w: WX1 - WX0 + 0.12 });      // sill
    studs.push({ x: (SX0 + SX1) / 2, y0: 0.0, h: 0.1, w: SX1 - SX0 + 0.2 });               // bottom plate
    studs.push({ x: (SX0 + SX1) / 2, y0: 7.2, h: 0.12, w: SX1 - SX0 + 0.2 });              // top plate
    var studIM = new THREE.InstancedMesh(BOX, M.stud, studs.length);
    studs.forEach(function (s2, i) { s2.d0 = (s2.x - SX0) / (SX1 - SX0); studIM.setColorAt(i, lin(R() < 0.3 ? '#9a8060' : '#8c7254').multiplyScalar(0.9 + R() * 0.15)); });
    studIM.position.z = BZ - 0.12;
    root.add(studIM); st.studs = studs; st.studIM = studIM; st.lastStud = -1;
    // side + front walls
    box(shell, M.drywall2, 0.2, 7.4, 20.6, -13.1, 3.7, 0);
    box(shell, M.drywall2, 0.2, 7.4, 20.6, 13.6, 3.7, 0);
    box(shell, M.drywall, 9, 7.4, 0.2, -9.5, 3.7, 10.1);
    box(shell, M.drywall, 13.5, 7.4, 0.2, 7.3, 3.7, 10.1);
    box(shell, M.drywall, 5.5, 2.8, 0.2, -2.25, 6.0, 10.1);
    // floor trim missing: only a chalk line on the walls
    box(shell, M.trim, 0.08, 7.4, 0.08, SX0 - 0.04, 3.7, BZ + 0.15);

    // ---- outside through the rough opening: neighbour roofs, moon, a streetlight ----
    var outside = group(root, 0, 0, 0); st.outside = outside;
    var skyG = new THREE.PlaneGeometry(36, 20, 1, 4), skyC = [], cTop = lin('#0a1020'), cBot = lin('#2a3a58');
    for (var sv = 0; sv < skyG.attributes.position.count; sv++) { var sy = (skyG.attributes.position.getY(sv) + 10) / 20; var cc = cBot.clone().lerp(cTop, Math.pow(sy, 0.6)); skyC.push(cc.r, cc.g, cc.b); }
    skyG.setAttribute('color', new THREE.Float32BufferAttribute(skyC, 3));
    st.skyMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    var sky = new THREE.Mesh(skyG, st.skyMat); sky.position.set(12, 7, -32); outside.add(sky);
    var moonM = glowMat('#dfe8ff', 0.8); moonM.fog = false;
    var moon = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), moonM); moon.position.set(14.5, 9.2, -31); outside.add(moon);
    var moonD = new THREE.Mesh(new THREE.CircleGeometry(0.5, 12), new THREE.MeshBasicMaterial({ color: lin('#eef3ff'), fog: false })); moonD.position.set(14.5, 9.2, -30.9); outside.add(moonD);
    var prism = new THREE.CylinderGeometry(1, 1, 1, 3);
    var winPts = [];
    [[6, 2.6, 4.2], [10.6, 3.2, 4.4], [15.4, 2.8, 4.4], [1.8, 3.0, 4.2], [20, 3.4, 4.6], [24.6, 2.6, 4]].forEach(function (h, i) {
      var z = -22 - (i % 2) * 2.5;
      box(outside, M.house, h[2], h[1], 3.2, h[0], h[1] / 2, z);
      var roof = new THREE.Mesh(prism, M.house); roof.rotation.z = Math.PI / 2; roof.rotation.y = Math.PI / 2;
      roof.scale.set(0.9, 3.2, h[2] * 0.58); roof.position.set(h[0], h[1] + 0.42, z); outside.add(roof);
      if (i % 2 === 0) box(outside, M.house, 0.4, 1.2, 0.4, h[0] + 1.0, h[1] + 1.2, z);
      if (R() < 0.8) winPts.push([h[0] - 0.8, h[1] * 0.6, z + 1.62]);
      if (R() < 0.5) winPts.push([h[0] + 0.9, h[1] * 0.35, z + 1.62]);
    });
    var winIM = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.6, 0.7), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), winPts.length);
    winPts.forEach(function (p, i) { tmpM.makeTranslation(p[0], p[1], p[2]); winIM.setMatrixAt(i, tmpM); winIM.setColorAt(i, lin('#ffcf8a').multiplyScalar(0.45 + R() * 0.3)); });
    outside.add(winIM);
    box(outside, M.house, 0.12, 5, 0.12, 8.8, 2.5, -18);
    var sl = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), glowMat('#ffc070', 0.6)); sl.material.fog = false; sl.position.set(8.4, 5, -17.9); outside.add(sl);

    // ---- drywall sheets leaning against the drywall (they tip back into place in enter) ----
    st.sheets = [];
    [[-6.2, 0.12], [-6.05, 0.1], [-5.9, 0.08], [-9.6, 0.1]].slice(0, low ? 2 : 4).forEach(function (d, i) {
      var sg = group(root, d[0] + (i === 3 ? 0 : i * 0.05), 0, -9.75 + 0.42 + i * 0.07, i === 3 ? 0.08 : 0.04);
      var sh = box(sg, i % 2 ? M.drywall2 : mat('#7c8088'), 1.35, 2.75, 0.06, 0, 1.375, 0);
      if (i === 3) box(sg, M.blueTape, 0.5, 0.05, 0.01, 0.1, 2.0, 0.04);
      st.sheets.push({ g: sg, lean: -d[1], i: i });
      pop(sg);
    });

    // ---- step ladder ----
    var lad = pop(group(root, -4.0, 0, -5.2, 0.7));
    var LH = 2.8, A = 0.32;
    [-1, 1].forEach(function (sx2) {
      var f = box(lad, M.yellow, 0.08, LH, 0.06, sx2 * 0.38, LH / 2 * Math.cos(A), LH / 2 * Math.sin(A)); f.rotation.x = -A;
      var b = box(lad, M.yellow, 0.07, LH, 0.05, sx2 * 0.34, LH / 2 * Math.cos(A), -LH / 2 * Math.sin(A)); b.rotation.x = A;
    });
    for (var stp = 1; stp <= 4; stp++) { var yy = stp * 0.6, zz = (LH * Math.sin(A)) * (1 - yy / (LH * Math.cos(A))); box(lad, M.metal, 0.76, 0.05, 0.16, 0, yy, zz); }
    box(lad, M.black, 0.8, 0.08, 0.5, 0, LH * Math.cos(A) + 0.03, 0);
    cyl(lad, M.can, 0.16, 0.16, 0.24, 10, 0.1, LH * Math.cos(A) + 0.19, 0.05);

    // ---- paint cans, roller tray and roller (on the drop cloth) ----
    var paint = pop(group(root, 3.4, 0, -2.4, 0.2));
    [[0, 0, '#7d9a7a', true], [0.75, 0.25, '#c46a4a', false], [0.35, -0.6, '#d8d0c0', false], [1.2, -0.45, '#7d9a7a', false]].slice(0, low ? 2 : 4).forEach(function (c) {
      cyl(paint, M.can, 0.2, 0.2, 0.34, 12, c[0] * 0.6, 0.17, c[1] * 0.6);
      cyl(paint, mat(c[2]), 0.205, 0.205, 0.15, 12, c[0] * 0.6, 0.16, c[1] * 0.6);       // label band
      if (c[3]) cyl(paint, mat(c[2], { r: 0.3 }), 0.18, 0.18, 0.02, 12, c[0] * 0.6, 0.343, c[1] * 0.6);   // open, paint showing
      else cyl(paint, M.metal, 0.2, 0.2, 0.03, 12, c[0] * 0.6, 0.35, c[1] * 0.6);
    });
    var lid = cyl(paint, M.metal, 0.2, 0.2, 0.02, 12, -0.45, 0.08, 0.3); lid.rotation.x = 1.2;
    var tray = group(paint, -1.1, 0, 0.7, -0.4); tray.scale.setScalar(0.7);
    box(tray, M.tray, 0.7, 0.08, 1.0, 0, 0.04, 0);
    box(tray, M.sage, 0.6, 0.02, 0.4, 0, 0.07, 0.25);
    var roll = group(tray, 0.15, 0.17, -0.15, 0.9);
    cyl(roll, M.roller, 0.1, 0.1, 0.55, 10, 0, 0, 0).rotation.z = Math.PI / 2;
    box(roll, M.metal, 0.03, 0.03, 0.35, 0.3, 0.05, 0.15);
    box(roll, M.black, 0.05, 0.05, 0.5, 0.3, 0.05, 0.55);
    // joint compound bucket + toolbox
    var bucket = pop(group(root, -7.6, 0, -7.6, 0));
    cyl(bucket, M.bucket, 0.36, 0.3, 0.75, 12, 0, 0.375, 0);
    cyl(bucket, M.drywall2, 0.34, 0.34, 0.02, 12, 0, 0.74, 0);
    box(bucket, M.metal, 0.5, 0.02, 0.18, 0.1, 0.78, 0.05).rotation.y = 0.6;
    var tb = pop(group(root, 6.4, 0, 1.6, -0.4));
    box(tb, M.red, 1.0, 0.45, 0.45, 0, 0.225, 0); box(tb, M.black, 0.6, 0.06, 0.06, 0, 0.5, 0);
    // sawhorses + plank near the front wall (back-orbit view)
    var saw = pop(group(root, 4.0, 0, 7.8, 0.1));
    [-1, 1].forEach(function (s3) { box(saw, M.studD, 0.1, 0.1, 1.2, s3 * 1.2, 0.9, 0); box(saw, M.studD, 0.08, 0.95, 0.08, s3 * 1.2, 0.45, 0.4).rotation.x = 0.25; box(saw, M.studD, 0.08, 0.95, 0.08, s3 * 1.2, 0.45, -0.4).rotation.x = -0.25; });
    box(saw, M.stud, 3.2, 0.1, 0.5, 0, 1.0, 0);

    // ---- plastic sheeting (sways) ----
    var plasticMat = new THREE.MeshStandardMaterial({ color: lin('#dfe8f2'), roughness: 0.25, metalness: 0.0, emissive: lin('#3a4656'), transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, flatShading: true });
    st.sheetsP = [];
    [[7.4, -5.4, 3.6, 6.4, -0.25], [-12.95, -2.0, 3.0, 4.6, Math.PI / 2]].forEach(function (p, i) {
      if (low && i) return;
      var geo = new THREE.PlaneGeometry(p[2], p[3], 8, 10);
      var pm = new THREE.Mesh(geo, plasticMat); pm.position.set(p[0], p[3] / 2 + (i ? 0.02 : 0.25), p[1]); pm.rotation.y = p[4];
      pm.renderOrder = 5;
      shell.add(pm);
      st.sheetsP.push({ m: pm, base: Float32Array.from(geo.attributes.position.array), h: p[3], ph: i * 2.1, amp: i ? 0.06 : 0.14 });
    });
    // the front doorway is taped over with plastic too (static)
    var doorMat = plasticMat.clone(); doorMat.opacity = 0.22; doorMat.emissive = lin('#1a2028');
    var door = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 4.6, 1, 1), doorMat); door.position.set(-2.25, 2.3, 10.0); shell.add(door);
    var hallW = new THREE.Mesh(new THREE.PlaneGeometry(6, 5), mat('#1c1612')); hallW.position.set(-2.25, 2.5, 11.4); hallW.rotation.y = Math.PI; shell.add(hallW);
    var hallG = new THREE.Mesh(new THREE.PlaneGeometry(5, 4.4), glowMat('#ffb070', 0.22)); hallG.position.set(-2.4, 2.2, 11.3); hallG.rotation.y = Math.PI; shell.add(hallG);
    box(shell, M.blueTape, 5.5, 0.06, 0.02, -2.25, 4.58, 9.98);
    box(shell, M.metal, 0.06, 0.06, 4.0, 7.4, 6.7, -5.4).rotation.y = -0.25 + Math.PI / 2;   // pole it hangs from

    // ---- work light on a tripod: hard pool across the stud wall + floor ----
    var wl = pop(group(root, -6.0, 0, -1.4, 0));
    [0, 2.09, 4.19].forEach(function (a) { var leg = box(wl, M.black, 0.05, 2.3, 0.05, Math.cos(a) * 0.35, 1.1, Math.sin(a) * 0.35); leg.rotation.z = Math.cos(a) * 0.17; leg.rotation.x = -Math.sin(a) * 0.17; });
    box(wl, M.black, 0.05, 0.7, 0.05, 0, 2.5, 0);
    var head = group(wl, 0, 2.9, 0);
    var aim = new THREE.Vector3(7.6, 0.9, -9.6), whp = new THREE.Vector3(-6.0, 2.9, -1.4);
    head.lookAt(aim);   // local +Z points at the aim (group lookAt points +Z for non-cameras)
    box(head, M.yellow, 0.6, 0.45, 0.32, 0, 0, 0);
    box(head, M.black, 0.66, 0.06, 0.38, 0, 0.26, 0);
    var lens = box(head, new THREE.MeshBasicMaterial({ color: lin('#fff3dc'), toneMapped: false }), 0.52, 0.36, 0.02, 0, 0, 0.17);
    var hglow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), glowMat('#ffe2b0', 0.55)); hglow.position.z = 0.2; head.add(hglow);
    st.lensMat = lens.material; st.headGlow = hglow;
    var spot = new THREE.SpotLight(lin('#ffe6c4'), 7.5, 24, 0.27, 0.1, 1.1);
    spot.position.copy(whp); spot.target.position.copy(aim);
    spot.userData.sceneLight = true; root.add(spot); root.add(spot.target); st.spot = spot;
    // faint visible beam
    var beamLen = whp.distanceTo(aim);
    var beamG = new THREE.ConeGeometry(Math.tan(0.27) * beamLen, beamLen, 18, 1, true); beamG.translate(0, -beamLen / 2, 0); beamG.rotateX(-Math.PI / 2);
    var beam = new THREE.Mesh(beamG, new THREE.MeshBasicMaterial({ color: lin('#ffd9a0'), transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.copy(whp); beam.lookAt(aim); beam.rotateY(Math.PI); root.add(beam); st.beam = beam;
    // extension cord from the work light to the wall
    var cord = new THREE.CatmullRomCurve3([new THREE.Vector3(-6.0, 2.4, -1.35), new THREE.Vector3(-6.1, 0.03, -1.0), new THREE.Vector3(-8.5, 0.03, -2.6), new THREE.Vector3(-11.8, 0.03, -3.4), new THREE.Vector3(-12.95, 0.5, -4.6)]);
    root.add(new THREE.Mesh(new THREE.TubeGeometry(cord, 40, 0.03, 4, false), M.yellow));

    // ---- faint blue LiDAR measurement lines on the floor and walls ----
    var LN = [];
    function line(a, b, w) { LN.push({ a: new THREE.Vector3(a[0], a[1], a[2]), b: new THREE.Vector3(b[0], b[1], b[2]), w: w || 0.04 }); }
    function dim(a, b, tick, n) {   // dimension line with end ticks along 'tick' direction
      line(a, b);
      [a, b].forEach(function (p) { line([p[0] - tick[0], p[1] - tick[1], p[2] - tick[2]], [p[0] + tick[0], p[1] + tick[1], p[2] + tick[2]], 0.02); });
      for (var q = 1; q < (n || 0); q++) { var u = q / n, pp = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]; line([pp[0] - tick[0] * 0.4, pp[1] - tick[1] * 0.4, pp[2] - tick[2] * 0.4], [pp[0] + tick[0] * 0.4, pp[1] + tick[1] * 0.4, pp[2] + tick[2] * 0.4], 0.015); }
    }
    var Y = 0.012, FZ = -9.7;
    // room outline on the floor
    line([-12.6, Y, FZ], [12.6, Y, FZ]); line([-12.6, Y, FZ], [-12.6, Y, 6]); line([12.6, Y, FZ], [12.6, Y, 6]);
    dim([-12.2, Y, -8.9], [-1.8, Y, -8.9], [0, 0, 0.18], 6);
    dim([3.0, Y, -8.9], [12.2, Y, -8.9], [0, 0, 0.18], 5);
    dim([11.8, Y, -8.4], [11.8, Y, 4.5], [0.18, 0, 0], 6);
    dim([-7.5, Y, 3.6], [7.5, Y, 3.6], [0, 0, 0.2], 10);
    dim([-2.9, Y, -8.4], [-2.9, Y, 2.8], [0.18, 0, 0], 8);
    // wall: window opening outline + dims, stud wall height, drywall width
    var WZ = BZ + 0.2;
    line([WX0, WY0, WZ - 0.3], [WX1, WY0, WZ - 0.3]); line([WX0, WY1, WZ - 0.3], [WX1, WY1, WZ - 0.3]);
    line([WX0, WY0, WZ - 0.3], [WX0, WY1, WZ - 0.3]); line([WX1, WY0, WZ - 0.3], [WX1, WY1, WZ - 0.3]);
    dim([WX0, WY1 + 0.6, WZ], [WX1, WY1 + 0.6, WZ], [0, 0.15, 0], 4);
    dim([WX1 + 0.5, WY0, WZ], [WX1 + 0.5, WY1, WZ], [0.15, 0, 0], 3);
    dim([12.4, 0.1, WZ], [12.4, 7.0, WZ], [0.15, 0, 0], 7);
    dim([-12.4, 6.5, WZ], [-4.0, 6.5, WZ], [0, 0.15, 0], 7);
    dim([-12.95 + 0.12, 0.2, -8.6], [-12.95 + 0.12, 0.2, 4.0], [0, 0.15, 0], 8);
    var lineIM = new THREE.InstancedMesh(BOX, new THREE.MeshBasicMaterial({ color: lin('#59c8ff'), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), LN.length);
    lineIM.frustumCulled = false; lineIM.renderOrder = 4;
    root.add(lineIM); st.lines = LN; st.lineIM = lineIM;
    LN.forEach(function (l, i) { l.len = l.a.distanceTo(l.b); l.dir = l.b.clone().sub(l.a).normalize(); l.q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), l.dir); l.d = i / LN.length; });
    // corner scan points
    var pts = [[-12.6, Y, FZ], [12.6, Y, FZ], [WX0, WY0, WZ - 0.3], [WX1, WY0, WZ - 0.3], [WX0, WY1, WZ - 0.3], [WX1, WY1, WZ - 0.3], [-12.6, Y, 6], [12.6, Y, 6], [SX0, 0.05, WZ], [SX0, 7.0, WZ]];
    var dotIM = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.07, 0), new THREE.MeshBasicMaterial({ color: lin('#8fe0ff'), toneMapped: false }), pts.length);
    pts.forEach(function (p, i) { tmpM.makeTranslation(p[0], p[1], p[2]); dotIM.setMatrixAt(i, tmpM); });
    root.add(dotIM); st.dotIM = dotIM;

    // ---- bare construction bulb hanging on its cord (swings gently) ----
    var pend = group(shell, -8.4, 7.4, -7.0);
    box(pend, M.black, 0.025, 2.9, 0.025, 0, -1.45, 0);
    cyl(pend, M.black, 0.07, 0.07, 0.16, 8, 0, -2.95, 0);
    var pb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: lin('#ffd9a0'), toneMapped: false })); pb.position.y = -3.12; pend.add(pb);
    var pgw = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), glowMat('#ffb36b', 0.45)); pgw.position.y = -3.12; pend.add(pgw);
    var pl = new THREE.PointLight(lin('#ffb36b'), 2.6, 6.5, 1.6); pl.position.y = -3.3; pl.userData.sceneLight = true; pend.add(pl);
    st.pend = pend; st.pendLight = pl; st.pendBulb = pb; st.pendGlow = pgw;

    // ---- lights ----
    var hemi = new THREE.HemisphereLight(lin('#5a6a90'), lin('#3a2a1a'), 0.75);
    hemi.userData.sceneLight = true; root.add(hemi); st.hemi = hemi;
    var moonL = new THREE.DirectionalLight(lin('#7f9fff'), 0.25); moonL.position.set(9, 6, -16); moonL.target.position.set(4, 0, -4);
    moonL.userData.sceneLight = true; root.add(moonL); root.add(moonL.target);
    var fill = new THREE.PointLight(lin('#ffb27a'), 0.7, 10, 1.6); fill.position.set(0.5, 4.5, 3.5);
    fill.userData.sceneLight = true; root.add(fill); st.fill = fill;
    st.base = { hemi: hemi.intensity, spot: spot.intensity, fill: fill.intensity, pend: pl.intensity };
    // ---- full-room LiDAR scan: a point cloud of the whole room + an expanding wavefront (signature move) ----
    (function () {
      var R = rnd(4242), N = low ? 2600 : 5200, pos = new Float32Array(N * 3), dist = new Float32Array(N), n = 0;
      function put(x, y, z) { if (n >= N) return; pos[n * 3] = x; pos[n * 3 + 1] = y; pos[n * 3 + 2] = z; dist[n] = Math.sqrt(x * x + (y - 1.2) * (y - 1.2) + z * z); n++; }
      var q = Math.floor(N * 0.26);
      for (var i = 0; i < q; i++) put(-13 + R() * 26, 0.03, BZ + R() * (6 - BZ));             // floor
      for (i = 0; i < q; i++) put(-13 + R() * 26, R() * 7.6, BZ + 0.22);                       // back wall
      for (i = 0; i < q * 0.45; i++) put(-12.85, R() * 7.6, BZ + R() * (6 - BZ));              // left wall
      for (i = 0; i < q * 0.45; i++) put(12.85, R() * 7.6, BZ + R() * (6 - BZ));               // right wall
      for (i = 0; i < q * 0.35; i++) put(-13 + R() * 26, 7.6, BZ + R() * (4 - BZ));            // ceiling
      // props: sample the faces of every prop's bounding box so ladders, cans and sheets get scanned too
      root.updateMatrixWorld(true);
      var inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), bx = new THREE.Box3(), boxes = [];
      st.pops.forEach(function (pp) { bx.setFromObject(pp.g); if (!bx.isEmpty()) { bx.applyMatrix4(inv); boxes.push(bx.clone()); } });
      var bi = 0;
      while (n < N && boxes.length) {
        var b = boxes[bi++ % boxes.length], sx = b.max.x - b.min.x, sy = b.max.y - b.min.y, sz = b.max.z - b.min.z;
        if (sx > 14 || sz > 14) { if (bi > N * 4) break; continue; }
        var f = Math.floor(R() * 5), u = R(), v = R();
        if (f === 0) put(b.min.x + u * sx, b.max.y, b.min.z + v * sz);
        else if (f === 1) put(b.min.x, b.min.y + u * sy, b.min.z + v * sz);
        else if (f === 2) put(b.max.x, b.min.y + u * sy, b.min.z + v * sz);
        else if (f === 3) put(b.min.x + u * sx, b.min.y + v * sy, b.max.z);
        else put(b.min.x + u * sx, b.min.y + v * sy, b.min.z);
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
      g.setDrawRange(0, n);
      var cloud = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.085, sizeAttenuation: true, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      cloud.frustumCulled = false; cloud.renderOrder = 5; cloud.visible = false; root.add(cloud);
      st.cloud = cloud; st.cloudDist = dist; st.cloudN = n;
      // wavefront: a ring sweeping out across the floor and a faint shell around it
      var ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 96), new THREE.MeshBasicMaterial({ color: lin('#9be8ff'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; ring.renderOrder = 6; ring.visible = false; root.add(ring); st.scanRing = ring;
      var shellW = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), new THREE.MeshBasicMaterial({ color: lin('#59c8ff'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, wireframe: true, toneMapped: false }));
      shellW.position.y = 1.2; shellW.renderOrder = 6; shellW.visible = false; root.add(shellW); st.scanShell = shellW;
      var sl = new THREE.PointLight(lin('#59c8ff'), 0, 30, 1.2); sl.position.set(0, 2.2, 0.5); sl.userData.sceneLight = true; root.add(sl); st.scanLight = sl;
    })();
    st.apply = function () { apply(st); };
    return st;
  }

  // ---------- state application ----------
  var M4 = new THREE.Matrix4(), Q0 = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), TC = new THREE.Color();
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
    // studs rise left -> right (rewritten only while the progress changes)
    var sk = k * 10 + off;
    if (st.lastStud !== sk) {
      st.lastStud = sk;
      st.studs.forEach(function (s, i) {
        var a2 = backOut(seg(k, 0.2 + s.d0 * 0.4, 0.42 + s.d0 * 0.4)) * (1 - easeOut(seg(off, 0.1 + (1 - s.d0) * 0.3, 0.4 + (1 - s.d0) * 0.3)));
        var h = Math.max(0.001, s.h * a2);
        M4.compose(V.set(s.x, s.y0 + h / 2, 0), Q0.identity(), S.set(s.w || 0.12, h, s.d || 0.3));
        st.studIM.setMatrixAt(i, M4);
      });
      st.studIM.instanceMatrix.needsUpdate = true;
    }
    // drywall sheets tip back against the wall
    st.sheets.forEach(function (s) {
      var a3 = backOut(seg(k, 0.4 + s.i * 0.07, 0.68 + s.i * 0.07));
      s.g.rotation.x = s.lean + (1 - a3) * 0.85 + seg(off, 0, 0.5) * 0.3;
    });
    // work light: clunks on, flickers a touch
    var on = seg(k, 0.62, 0.66) * (1 - seg(off, 0.05, 0.15));
    if (k > 0.66 && k < 0.78 && Math.sin(k * 140) > 0.5) on *= 0.35;
    var fl = 1;
    if (!still) { var n1 = Math.sin(t * 13.7) * Math.sin(t * 7.31 + 1.3); if (n1 > 0.93) fl = 0.6; else fl = 0.97 + 0.03 * Math.sin(t * 31); }
    st.spot.intensity = st.base.spot * on * fl;
    st.beam.material.opacity = 0.035 * on * fl;
    st.lensMat.color.copy(lin('#fff3dc')).multiplyScalar(0.08 + 0.92 * on * fl);
    st.headGlow.material.opacity = 0.55 * on * fl;
    st.hemi.intensity = st.base.hemi * (0.4 + 0.6 * seg(k, 0, 0.3)) * (1 - 0.6 * off);
    st.fill.intensity = st.base.fill * seg(k, 0, 0.4) * vis;
    var pon = seg(k, 0.3, 0.45) * (1 - seg(off, 0, 0.4));
    st.pendLight.intensity = st.base.pend * pon; st.pendGlow.material.opacity = 0.45 * pon;
    st.pendBulb.material.color.copy(lin('#ffd9a0')).multiplyScalar(0.1 + 0.9 * pon);
    // measurement lines draw in (enter tail, and again on the signature move)
    var draw = seg(k, 0.62, 1.0) * P.draw * (1 - seg(off, 0, 0.25));
    var LN = st.lines, im = st.lineIM;
    for (var i = 0; i < LN.length; i++) {
      var l = LN[i], u = easeOut(seg(draw, l.d * 0.6, l.d * 0.6 + 0.4)), len = Math.max(0.001, l.len * u);
      V.copy(l.a).addScaledVector(l.dir, len / 2);
      M4.compose(V, l.q, S.set(len, l.w, l.w)); im.setMatrixAt(i, M4);
    }
    im.instanceMatrix.needsUpdate = true;
    var pulse = still ? 0 : 0.5 + 0.5 * Math.sin(t * 2.4);
    im.material.opacity = (0.45 + 0.15 * pulse + P.move * 0.45) * Math.min(1, draw * 3);
    // full-room scan: the wavefront leaves the scanner and every surface it passes lights up as points
    var glow = P.glow * (1 - seg(off, 0, 0.2));
    if (st.cloud) {
      var on2 = glow > 0.002; st.cloud.visible = on2; st.scanRing.visible = on2; st.scanShell.visible = on2;
      st.scanLight.intensity = 1.6 * glow * (0.6 + 0.4 * Math.sin(t * 9));
      if (on2) {
        var r = P.scan * 21, col = st.cloud.geometry.attributes.color, D = st.cloudDist, n2 = st.cloudN, edge = seg(P.scan, 0, 0.92) < 1 ? 1 : 0;
        for (var j = 0; j < n2; j++) {
          var dd = r - D[j], bb = 0;
          if (dd > 0) { var fl2 = Math.exp(-dd * dd / 1.4); bb = (0.22 + 0.12 * Math.sin(t * 3 + j)) + fl2 * 1.3; }
          bb *= glow;
          col.setXYZ(j, bb * (0.25 + 0.75 * Math.min(1, bb)), bb * 0.82, bb);
        }
        col.needsUpdate = true;
        st.scanRing.scale.setScalar(Math.max(0.01, r)); st.scanRing.material.opacity = 0.75 * glow * edge * (1 - seg(P.scan, 0.75, 0.95));
        st.scanShell.scale.setScalar(Math.max(0.01, r)); st.scanShell.material.opacity = 0.07 * glow * edge * (1 - seg(P.scan, 0.6, 0.95));
      }
    }
    st.dotIM.material.color.copy(lin('#8fe0ff')).multiplyScalar((0.35 + 0.4 * pulse + P.move * 0.6) * Math.min(1, draw * 2));
  }

  HeroStage.registerScene('reno', {
    skins: ['renoscan'],
    build: build,
    enter: function (ctx, st, done) { st.P.off = 0; st.P.draw = 1; drive(ctx, st, 'k', 0, 1, 1300, done); },
    exit: function (ctx, st, done) { drive(ctx, st, 'off', 0, 1, 650, done); },
    update: function (dt, t, ctx, st) {
      st.t = t;
      if (!ctx.reducedMotion) {
        st.sheetsP.forEach(function (sp) {
          var pos = sp.m.geometry.attributes.position, b = sp.base;
          for (var i = 0; i < pos.count; i++) {
            var x = b[i * 3], y = b[i * 3 + 1], hang = (sp.h / 2 - y) / sp.h;     // 0 at the top, 1 at the bottom
            pos.setZ(i, sp.amp * hang * Math.sin(t * 1.1 + x * 0.9 + sp.ph) + sp.amp * 0.4 * hang * Math.sin(t * 2.3 + x * 2.1 + y * 0.6));
          }
          pos.needsUpdate = true;
          sp.m.geometry.computeVertexNormals();
        });
      }
      if (!ctx.reducedMotion) { st.pend.rotation.z = Math.sin(t * 1.05) * 0.035; st.pend.rotation.x = Math.sin(t * 0.8 + 1) * 0.02; }
      apply(st);
    },
    onMove: function (phase, ctx, st) {
      // the scan: lines are redrawn and glow brighter for the duration of the move
      var P = st.P;
      if (ctx.reducedMotion) { P.move = phase === 'start' ? 1 : 0; P.draw = 1; P.scan = 1; P.glow = phase === 'start' ? 0.7 : 0; st.apply(); return; }
      var A = ctx.anime && typeof ctx.anime.animate === 'function' ? ctx.anime : null;
      if (st.scanAnim && st.scanAnim.pause) { try { st.scanAnim.pause(); } catch (e0) {} }
      st.scanAnim = null;
      if (phase === 'start') {
        P.scan = 0; P.glow = 1;
        if (A) { try { st.scanAnim = A.animate(P, { scan: [0, 1], duration: 3000, delay: 900, ease: 'inOutSine' }); } catch (e1) { P.scan = 1; } }
        else if (ctx.tween) ctx.tween(P, { scan: 1 }, 3600, 'inOutSine'); else P.scan = 1;
      } else {
        if (A) { try { st.scanAnim = A.animate(P, { glow: 0, duration: 1600, ease: 'inQuad' }); } catch (e2) { P.glow = 0; } }
        else if (ctx.tween) ctx.tween(P, { glow: 0 }, 1600, 'inQuad'); else P.glow = 0;
      }
      if (phase === 'start') {
        P.draw = 0;
        if (A) { try { A.animate(P, { draw: [0, 1], duration: 1400, ease: 'outQuad', onUpdate: st.apply }); A.animate(P, { move: 1, duration: 300, ease: 'outQuad' }); return; } catch (e) {} }
        if (ctx.tween) { ctx.tween(P, { draw: 1 }, 1400, 'outQuad'); ctx.tween(P, { move: 1 }, 300, 'outQuad'); } else { P.draw = 1; P.move = 1; }
      } else {
        if (A) { try { A.animate(P, { move: 0, draw: 1, duration: 900, ease: 'outQuad', onUpdate: st.apply }); return; } catch (e) {} }
        if (ctx.tween) ctx.tween(P, { move: 0, draw: 1 }, 900, 'outQuad'); else { P.move = 0; P.draw = 1; }
      }
    },
    look: {
      background: ['#070a12', '#191818'],
      fog: { color: '#121318', near: 13, far: 46 },
      exposure: 1.0,
      rim: 0.9
    }
  });
})();
