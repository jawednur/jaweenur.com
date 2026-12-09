/* Scene: serverroom — a cosy home-lab room at night (character "Rackmind" / skin homelab).
 * Compact rack with blinking LEDs, wire shelving, cable bundles along the ceiling, a desk with two
 * dashboard monitors, a mini router, a night window. Green/cyan LED glow against warm darkness.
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

  // ---------- dashboard canvas (two monitors share one 512x160 canvas) ----------
  function drawDash(st) {
    var g = st.dashCtx, W = 512, H = 160, d = st.dash;
    g.fillStyle = '#071014'; g.fillRect(0, 0, W, H);
    for (var m = 0; m < 2; m++) {
      var ox = m * 256;
      g.fillStyle = '#0e1d22'; g.fillRect(ox + 6, 6, 244, 14);
      g.fillStyle = '#4fe39a'; g.fillRect(ox + 10, 10, 6, 6);
      g.fillStyle = '#2b4a52'; g.fillRect(ox + 22, 11, 60, 4); g.fillRect(ox + 200, 11, 40, 4);
    }
    // monitor A: cpu graph tile, memory bars, gauge, disk tiles
    function tile(x, y, w, h) { g.fillStyle = '#0f2128'; g.fillRect(x, y, w, h); }
    tile(6, 26, 150, 70);
    g.strokeStyle = '#47d7ff'; g.lineWidth = 2; g.beginPath();
    for (var i = 0; i < d.cpu.length; i++) { var x = 10 + i * (142 / (d.cpu.length - 1)), y = 90 - d.cpu[i] * 56; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
    g.fillStyle = 'rgba(71,215,255,0.12)'; g.lineTo(152, 92); g.lineTo(10, 92); g.fill();
    tile(162, 26, 88, 70);
    g.strokeStyle = '#1c3a40'; g.lineWidth = 8; g.beginPath(); g.arc(206, 70, 26, Math.PI * 0.8, Math.PI * 2.2); g.stroke();
    g.strokeStyle = d.temp > 0.75 ? '#ffb347' : '#4fe39a'; g.beginPath(); g.arc(206, 70, 26, Math.PI * 0.8, Math.PI * (0.8 + 1.4 * d.temp)); g.stroke();
    tile(6, 102, 244, 52);
    for (var b = 0; b < 4; b++) {
      g.fillStyle = '#1c3a40'; g.fillRect(14, 110 + b * 11, 160, 6);
      g.fillStyle = b === 2 ? '#ffb347' : '#4fe39a'; g.fillRect(14, 110 + b * 11, 160 * d.mem[b], 6);
    }
    for (var s = 0; s < 6; s++) { g.fillStyle = d.disk[s] ? '#4fe39a' : '#244147'; g.fillRect(186 + (s % 3) * 20, 112 + Math.floor(s / 3) * 18, 14, 12); }
    // monitor B: container list + network graph
    var bx = 256;
    tile(bx + 6, 26, 120, 128);
    for (var r = 0; r < 8; r++) {
      var on = d.up[r];
      g.fillStyle = on ? '#4fe39a' : '#ff6b5a'; g.beginPath(); g.arc(bx + 16, 36 + r * 15, 3.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#2f5058'; g.fillRect(bx + 26, 34 + r * 15, 40 + (r * 23 % 40), 4);
      g.fillStyle = '#1f3940'; g.fillRect(bx + 96, 34 + r * 15, 22, 4);
    }
    tile(bx + 132, 26, 118, 128);
    g.fillStyle = 'rgba(79,227,154,0.75)';
    for (var n = 0; n < d.net.length; n++) { var hh = d.net[n] * 100; g.fillRect(bx + 138 + n * 7, 148 - hh, 5, hh); }
    g.fillStyle = '#4fe39a'; g.fillRect(bx + 138, 34, 30, 5);
    g.fillStyle = '#47d7ff'; g.fillRect(bx + 174, 34, 20, 5);
    st.dashTex.needsUpdate = true;
  }
  function stepDash(st, R) {
    var d = st.dash;
    d.cpu.shift(); d.cpu.push(clamp01(d.cpu[d.cpu.length - 1] + (R() - 0.5) * 0.35));
    d.net.shift(); d.net.push(0.15 + R() * 0.8);
    d.temp = clamp01(d.temp + (R() - 0.5) * 0.06);
    for (var i = 0; i < 4; i++) d.mem[i] = clamp01(d.mem[i] + (R() - 0.5) * 0.05);
    if (R() < 0.3) d.disk[Math.floor(R() * 6)] ^= 1;
  }

  // ---------- build ----------
  function build(ctx) {
    var root = ctx.root, low = ctx.quality === 'low';
    var R = rnd(7);
    GLOW_TEX = glowTexture();
    var BOX = new THREE.BoxGeometry(1, 1, 1);
    var st = { P: { k: 1, off: 0, move: 0 }, t: 0, ctx: ctx, low: low };
    st.glowTex = GLOW_TEX;

    function box(parent, m, w, h, d, x, y, z, ry) {
      var me = new THREE.Mesh(BOX, m); me.scale.set(w, h, d); me.position.set(x, y, z);
      if (ry) me.rotation.y = ry; parent.add(me); return me;
    }
    function group(parent, x, y, z, ry) { var g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry || 0; parent.add(g); return g; }

    var M = {
      floor: mat('#19181b', { r: 0.95 }), wall: mat('#1d2125'), wallB: mat('#1a1f24'), trim: mat('#121416'),
      metal: mat('#3b434d', { r: 0.5, m: 0.4 }), rackBody: mat('#14171b', { r: 0.6, m: 0.3 }), unit: mat('#252b33', { r: 0.55, m: 0.25 }),
      unit2: mat('#1c2127', { r: 0.6, m: 0.2 }), bezel: mat('#323a44', { r: 0.5, m: 0.3 }), wire: mat('#7d8692', { r: 0.4, m: 0.6 }),
      card: mat('#6e5238'), card2: mat('#4f3c2b'), plastic: mat('#22262c'), white: mat('#b8b6ae'), blue: mat('#2c4a6c'),
      wood: mat('#3a2a20'), woodD: mat('#2a1f19'), desk: mat('#2f2723'), black: mat('#0d0f12'), mat: mat('#141a1c'),
      lampShade: mat('#3a3f45', { r: 0.4, m: 0.3, e: '#ffb36b', ei: 0.06 }), mug: mat('#7a3b2e'), plant: mat('#2f5a3a'),
      door: mat('#211c1a'), frame: mat('#2a2522'), win: mat('#151a20'), bldg: new THREE.MeshBasicMaterial({ color: lin('#070b12'), fog: false })
    };

    // ---- room shell ----
    var floorG = group(root, 0, 0, 0), shell = group(root, 0, 0, 0);
    st.floorG = floorG; st.shell = shell; st.pops = [];
    function pop(g) { st.pops.push({ g: g, s: g.scale.clone(), d: Math.hypot(g.position.x, g.position.z) }); return g; }
    box(floorG, M.floor, 30, 0.2, 21, 0, -0.12, 0);
    // rug under the robot (its top is the y = 0 surface)
    var rc = document.createElement('canvas'); rc.width = rc.height = 256;
    var rg2 = rc.getContext('2d');
    rg2.fillStyle = '#2b2026'; rg2.fillRect(0, 0, 256, 256);
    rg2.strokeStyle = '#4a3630'; rg2.lineWidth = 10; rg2.strokeRect(14, 14, 228, 228);
    rg2.strokeStyle = '#25403d'; rg2.lineWidth = 4; rg2.strokeRect(30, 30, 196, 196);
    rg2.fillStyle = '#4c2a2a';
    for (var di = 0; di < 5; di++) { rg2.save(); rg2.translate(128, 128); rg2.rotate(Math.PI / 4); var dd = 70 - di * 13; rg2.fillStyle = di % 2 ? '#2b2026' : '#3b2c2c'; rg2.fillRect(-dd / 2, -dd / 2, dd, dd); rg2.restore(); }
    for (var fx = 0; fx < 20; fx++) { rg2.fillStyle = fx % 2 ? '#4a3630' : '#25403d'; rg2.fillRect(44 + fx * 8.4, 40, 4, 8); rg2.fillRect(44 + fx * 8.4, 208, 4, 8); }
    var rugTex = new THREE.CanvasTexture(rc); rugTex.encoding = THREE.sRGBEncoding;
    var rug = new THREE.Mesh(BOX, new THREE.MeshStandardMaterial({ map: rugTex, roughness: 1, flatShading: true }));
    rug.scale.set(5.4, 0.02, 4.2); rug.position.set(0.3, -0.01, 0.3); floorG.add(rug);
    // anti-static mat under rack + desk area
    box(floorG, M.mat, 5.2, 0.01, 3.4, -5.4, -0.017, -6.2, 0.4);
    // back wall with a window cut (x 2.8..7.0, y 2.6..5.4)
    var BZ = -10.15;
    box(shell, M.wallB, 16.8, 7.6, 0.3, -5.6, 3.8, BZ);
    box(shell, M.wallB, 7, 7.6, 0.3, 10.5, 3.8, BZ);
    box(shell, M.wallB, 4.2, 2.6, 0.3, 4.9, 1.3, BZ);
    box(shell, M.wallB, 4.2, 2.2, 0.3, 4.9, 6.5, BZ);
    box(shell, M.trim, 34, 0.18, 0.12, 0, 0.09, -9.95);        // skirting
    // side walls + front wall (seen when the camera orbits behind the robot)
    box(shell, M.wall, 0.3, 7.6, 20.6, -13.15, 3.8, 0);
    box(shell, M.wall, 0.3, 7.6, 20.6, 13.15, 3.8, 0);
    box(shell, M.trim, 0.12, 0.18, 20.6, -12.95, 0.09, 0);
    box(shell, M.trim, 0.12, 0.18, 20.6, 12.95, 0.09, 0);
    box(shell, M.wall, 10, 7.6, 0.3, -8.2, 3.8, 10.15);
    box(shell, M.wall, 15, 7.6, 0.3, 5.7, 3.8, 10.15);
    box(shell, M.wall, 2.4, 3.4, 0.3, -2.0, 5.9, 10.15);
    // doorway in the front wall: warm hallway light
    var hall = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 4.2), basic('#2e1c12'));
    hall.position.set(-2.0, 2.1, 10.5); hall.rotation.y = Math.PI; shell.add(hall);
    var spill = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 4.4), glowMat('#ff9a50', 0.25)); spill.rotation.x = -Math.PI / 2; spill.position.set(-2.0, 0.005, 8.2); floorG.add(spill);
    var hglow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 5), glowMat('#ff9a50', 0.35)); hglow.position.set(-2.0, 2.0, 10.4); hglow.rotation.y = Math.PI; shell.add(hglow);
    // front-wall bench with boxes + a framed print
    var bench = pop(group(root, 5.0, 0, 9.5, Math.PI));
    box(bench, M.woodD, 3.2, 0.7, 0.9, 0, 0.35, 0);
    box(bench, M.card, 0.8, 0.5, 0.6, -0.9, 0.95, 0); box(bench, M.blue, 0.6, 0.35, 0.5, 0.2, 0.87, 0); box(bench, M.plastic, 0.7, 0.25, 0.5, 1.0, 0.82, 0);
    box(shell, M.frame, 2.2, 1.5, 0.06, 5.0, 3.2, 9.98);
    box(shell, mat('#2a4a46'), 1.9, 1.2, 0.02, 5.0, 3.2, 9.94);
    // window frame + mullions + sill
    var wf = group(shell, 4.9, 4.0, -10.0);
    box(wf, M.frame, 4.4, 0.14, 0.24, 0, 1.43, 0); box(wf, M.frame, 4.4, 0.14, 0.24, 0, -1.43, 0);
    box(wf, M.frame, 0.14, 2.9, 0.24, -2.13, 0, 0); box(wf, M.frame, 0.14, 2.9, 0.24, 2.13, 0, 0);
    box(wf, M.frame, 0.08, 2.8, 0.12, 0, 0, 0); box(wf, M.frame, 4.2, 0.08, 0.12, 0, 0.3, 0);
    box(wf, M.frame, 4.7, 0.1, 0.45, 0, -1.5, 0.12);
    // door behind the robot (dark zone)
    var door = group(shell, -0.9, 0, -9.98);
    box(door, M.frame, 2.3, 4.3, 0.1, 0, 2.15, 0);
    box(door, M.door, 2.0, 4.1, 0.12, 0, 2.05, 0.04);
    box(door, M.metal, 0.08, 0.08, 0.14, 0.78, 1.95, 0.1);
    // ---- outside: night skyline through the window ----
    var outside = group(root, 0, 0, 0); st.outside = outside;
    var skyG = new THREE.PlaneGeometry(44, 22, 1, 4), skyC = [], cTop = lin('#0a1426'), cBot = lin('#24466a');
    for (var sv = 0; sv < skyG.attributes.position.count; sv++) { var sy = (skyG.attributes.position.getY(sv) + 11) / 22; var cc = cBot.clone().lerp(cTop, Math.pow(sy, 0.6)); skyC.push(cc.r, cc.g, cc.b); }
    skyG.setAttribute('color', new THREE.Float32BufferAttribute(skyC, 3));
    var sky = new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })); st.skyMat = sky.material;
    sky.position.set(6, 8, -34); outside.add(sky);
    var moonM = glowMat('#cfe0ff', 0.9); moonM.fog = false;
    var moon = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), moonM); moon.position.set(9.5, 8.6, -33); outside.add(moon);
    var moonD = new THREE.Mesh(new THREE.CircleGeometry(0.55, 12), new THREE.MeshBasicMaterial({ color: lin('#e8f0ff'), fog: false })); moonD.position.set(9.5, 8.6, -32.9); outside.add(moonD);
    var bl = [[-2, 5.2, 3.5], [1.8, 6.6, 3.2], [5.0, 5.0, 3.6], [8.2, 7.4, 2.6], [11.0, 5.8, 3.4], [14.2, 6.8, 3.2], [17.4, 5.4, 3.6], [-5.6, 6.2, 3.6], [3.4, 4.2, 2.2], [9.8, 4.6, 2.4]];
    var winPts = [];
    bl.forEach(function (b, i) {
      var z = -26 - (i % 3) * 1.6 - (i > 7 ? -3 : 0);
      box(outside, M.bldg, b[2], b[1], 3, b[0], b[1] / 2 - 1, z);
      if (i % 2 === 0) box(outside, M.bldg, 0.12, 1.6, 0.12, b[0] + 0.6, b[1] - 0.2, z);   // rooftop antenna
      var rows = Math.floor(b[1] / 0.55), cols = Math.floor(b[2] / 0.45);
      for (var r = 1; r < rows; r++) for (var c = 0; c < cols; c++) if (R() < 0.2) winPts.push([b[0] - b[2] / 2 + 0.3 + c * 0.45, r * 0.55 - 0.8, z + 1.52]);
    });
    if (low) winPts = winPts.filter(function (p, i) { return i % 2 === 0; });
    var winMat = basic('#ffffff'); winMat.fog = false;
    var winIM = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.18, 0.24), winMat, winPts.length);
    var tmpM = new THREE.Matrix4(), tmpC = new THREE.Color();
    winPts.forEach(function (p, i) {
      tmpM.makeTranslation(p[0], p[1], p[2]); winIM.setMatrixAt(i, tmpM);
      tmpC.set(R() < 0.3 ? '#9fd8ff' : '#ffcf8a').convertSRGBToLinear().multiplyScalar(0.35 + R() * 0.4); winIM.setColorAt(i, tmpC);
    });
    outside.add(winIM);

    // ---- rack (left) ----
    var rack = pop(group(root, -5.0, 0, -6.4, 0.42));
    st.rack = rack;
    var RW = 1.5, RH = 3.3, RD = 1.2;
    box(rack, M.rackBody, RW, 0.12, RD, 0, 0.1, 0);                      // plinth
    box(rack, M.rackBody, RW, 0.1, RD, 0, RH, 0);                        // top
    box(rack, M.rackBody, 0.08, RH, RD, -RW / 2 + 0.04, RH / 2, 0);       // sides
    box(rack, M.rackBody, 0.08, RH, RD, RW / 2 - 0.04, RH / 2, 0);
    box(rack, M.black, RW - 0.16, RH - 0.2, 0.05, 0, RH / 2, -RD / 2 + 0.03);   // back panel
    [-1, 1].forEach(function (s) { box(rack, M.metal, 0.06, RH - 0.2, 0.05, s * (RW / 2 - 0.13), RH / 2 + 0.02, RD / 2 - 0.06); }); // rails
    // units: [height, kind]
    var kinds = [[0.42, 'ups'], [0.1, 'gap'], [0.38, 'nas'], [0.24, 'srv'], [0.24, 'srv'], [0.06, 'gap'], [0.12, 'sw'], [0.12, 'patch'], [0.12, 'sw'], [0.06, 'gap'], [0.24, 'srv'], [0.2, 'mini'], [0.12, 'patch']];
    var leds = [];   // {p:Vector3 in rack space, c:hex, mode, ph, row}
    var units = [];
    var y = 0.2, row = 0;
    kinds.forEach(function (u) {
      var h = u[0], kind = u[1];
      if (kind === 'gap') { y += h; return; }
      var ug = group(rack, 0, y + h / 2, 0);
      units.push({ g: ug, y0: ug.position.y, row: row });
      var face = RD / 2 - 0.05;
      box(ug, kind === 'patch' ? M.unit2 : M.unit, RW - 0.24, h - 0.02, RD - 0.2, 0, 0, -0.02);
      box(ug, M.bezel, RW - 0.2, h - 0.03, 0.04, 0, 0, face);
      function addLed(x, yy, c, mode) { leds.push({ p: new THREE.Vector3(x, y + h / 2 + yy, face + 0.03), c: c, mode: mode, ph: R() * 10, row: row, rate: 0.6 + R() * 2.4 }); }
      if (kind === 'ups') {
        box(ug, M.black, 0.32, 0.14, 0.02, -0.3, 0.06, face + 0.025);
        addLed(-0.3, 0.06, '#ffb347', 'steady'); addLed(0.4, 0.1, '#4fe39a', 'steady'); addLed(0.48, 0.1, '#4fe39a', 'beat');
        for (var v = 0; v < 6; v++) box(ug, M.black, 0.05, 0.22, 0.02, 0.05 + v * 0.08, -0.04, face + 0.022);
      } else if (kind === 'nas') {
        for (var dbay = 0; dbay < 5; dbay++) {
          var bx = -0.48 + dbay * 0.22;
          box(ug, M.unit2, 0.18, h - 0.08, 0.03, bx, 0, face + 0.02);
          addLed(bx + 0.05, h / 2 - 0.08, '#47d7ff', 'act'); addLed(bx - 0.04, h / 2 - 0.08, '#4fe39a', 'steady');
        }
      } else if (kind === 'srv') {
        for (var dr = 0; dr < 6; dr++) { box(ug, M.unit2, 0.13, 0.08, 0.02, -0.5 + dr * 0.15, -0.03, face + 0.02); addLed(-0.5 + dr * 0.15 + 0.04, -0.03, '#4fe39a', 'act'); }
        addLed(0.42, 0.06, '#47d7ff', 'steady'); addLed(0.5, 0.06, '#4fe39a', 'beat');
        box(ug, M.black, 0.2, 0.05, 0.02, 0.45, -0.04, face + 0.02);
      } else if (kind === 'sw') {
        for (var pt = 0; pt < 12; pt++) {
          var px = -0.52 + pt * 0.075;
          box(ug, M.black, 0.055, 0.05, 0.02, px, -0.015, face + 0.02);
          addLed(px, 0.035, R() < 0.8 ? '#4fe39a' : '#ffb347', R() < 0.7 ? 'act' : 'steady');
        }
      } else if (kind === 'patch') {
        for (var pp = 0; pp < 14; pp++) box(ug, M.black, 0.05, 0.045, 0.02, -0.55 + pp * 0.08, 0, face + 0.02);
      } else if (kind === 'mini') {
        [-0.35, 0, 0.35].forEach(function (mx) { box(ug, M.plastic, 0.3, h - 0.04, 0.05, mx, 0, face + 0.03); addLed(mx + 0.1, 0.05, '#47d7ff', 'beat'); });
      }
      y += h; row++;
    });
    st.units = units; st.rows = row;
    // router on top of the rack
    var router = group(rack, 0.1, RH + 0.05, 0.05, -0.2);
    box(router, M.plastic, 0.8, 0.13, 0.5, 0, 0.065, 0);
    st.antennas = [];
    [-0.34, -0.12, 0.12, 0.34].forEach(function (ax, i) {
      var a = group(router, ax, 0.1, -0.22);
      var rod = box(a, M.black, 0.05, 0.5, 0.05, 0, 0.25, 0);
      a.rotation.z = (i - 1.5) * 0.18; a.rotation.x = -0.12;
      st.antennas.push({ g: a, rz: a.rotation.z, rod: rod });
    });
    for (var ri = 0; ri < 5; ri++) leds.push({ p: new THREE.Vector3(0.1 - 0.3 + ri * 0.12, RH + 0.05 + 0.07, 0.05 + 0.26), c: ri === 0 ? '#47d7ff' : '#4fe39a', mode: ri ? 'act' : 'steady', ph: R() * 10, row: row, rate: 1 + R() * 2, router: true });
    // rack LEDs instanced (in rack space)
    var ledIM = new THREE.InstancedMesh(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), leds.length);
    leds.forEach(function (l, i) {
      tmpM.compose(l.p, new THREE.Quaternion(), new THREE.Vector3(0.035, 0.03, 0.012)); ledIM.setMatrixAt(i, tmpM);
      l.col = lin(l.c); ledIM.setColorAt(i, l.col);
    });
    rack.add(ledIM);
    st.leds = leds; st.ledIM = ledIM;
    // soft green glow in front of the rack + a light
    var rg = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.6), glowMat('#3fe0a8', 0.16)); rg.position.set(0, 1.8, RD / 2 + 0.1); rack.add(rg);
    var fg = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.6), glowMat('#3fe0a8', 0.22)); fg.rotation.x = -Math.PI / 2; fg.position.set(0, 0.01, RD / 2 + 0.9); rack.add(fg);
    st.rackGlow = [rg, fg];
    var rackLight = new THREE.PointLight(lin('#46e6b4'), 2.2, 6.5, 2); rackLight.position.set(0, 1.8, RD / 2 + 0.7);
    rackLight.userData.sceneLight = true; rack.add(rackLight); st.rackLight = rackLight;

    // ---- wire shelving (far left) ----
    var coilG = new THREE.TorusGeometry(0.22, 0.025, 4, 14);
    function makeShelf(px, pz, ry, SW, spark) {
      var shelf = pop(group(root, px, 0, pz, ry));
      var SD = 1.0, levels = [0.25, 1.15, 2.05, 2.95, 3.85];
      var bars = [];
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) { bars.push([c[0] * SW / 2, 2.0, c[1] * SD / 2, 0.05, 4.0, 0.05]); });
      levels.forEach(function (ly) {
        bars.push([0, ly, SD / 2, SW, 0.04, 0.04]); bars.push([0, ly, -SD / 2, SW, 0.04, 0.04]);
        for (var wv = 0; wv < 9; wv++) bars.push([-SW / 2 + 0.1 + wv * (SW - 0.2) / 8, ly, 0, 0.02, 0.02, SD]);
      });
      var barIM = new THREE.InstancedMesh(BOX, M.wire, bars.length);
      bars.forEach(function (b, i) { tmpM.compose(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Quaternion(), new THREE.Vector3(b[3], b[4], b[5])); barIM.setMatrixAt(i, tmpM); });
      shelf.add(barIM);
      // boxes on the shelves (instanced, varied)
      var items = [], palette = ['#6e5238', '#584330', '#22262c', '#2c4a6c', '#b8b6ae', '#2b3a33', '#3b2f45'];
      levels.forEach(function (ly, li) {
        var x = -SW / 2 + 0.15;
        while (x < SW / 2 - 0.4) {
          var w = 0.35 + R() * 0.6, h = 0.25 + R() * (li === 4 ? 0.5 : 0.55), d = 0.5 + R() * 0.4;
          if (x + w > SW / 2 - 0.1) break;
          if (!(low && R() < 0.5)) items.push([x + w / 2, ly + 0.02 + h / 2, (R() - 0.5) * 0.15, w, h, d, palette[Math.floor(R() * palette.length)]]);
          x += w + 0.08 + R() * 0.25;
        }
      });
      var itemIM = new THREE.InstancedMesh(BOX, mat('#ffffff'), items.length);
      items.forEach(function (b, i) {
        tmpM.compose(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (R() - 0.5) * 0.2, 0)), new THREE.Vector3(b[3], b[4], b[5]));
        itemIM.setMatrixAt(i, tmpM); itemIM.setColorAt(i, lin(b[6]));
      });
      shelf.add(itemIM);
      // a mini PC + external drive with LEDs on the shelf (share the rack LED look via small emissive boxes)
      if (spark) [[0.9, 1.29, 0.36], [-0.8, 2.19, 0.36], [0.2, 3.09, 0.36]].forEach(function (p, i) {
        box(shelf, M.plastic, 0.5, 0.16, 0.5, p[0], p[1] - 0.01, p[2] - 0.2);
        var l = box(shelf, basic(i === 1 ? '#47d7ff' : '#4fe39a', { tm: false }), 0.04, 0.03, 0.01, p[0] + 0.15, p[1], p[2] + 0.06);
        spark.push(l);
      });
      return shelf;
    }
    var spark = [];
    var shelf = makeShelf(-9.4, -8.7, 0.12, 3.2, spark);
    st.shelfLeds = spark;
    if (!low) makeShelf(10.6, -8.9, -0.1, 2.4, null);
    // coiled cables hanging on the shelf side
    [['#2c66a8', 1.0], ['#d2b23a', 1.6], ['#2a2e33', 2.3]].forEach(function (c, i) {
      var co = new THREE.Mesh(coilG, mat(c[0])); co.position.set(1.65, 3.3 - i * 0.55, 0.1 + i * 0.05); co.rotation.y = Math.PI / 2; shelf.add(co);
    });

    // ---- desk with two monitors (right) ----
    var desk = pop(group(root, 4.5, 0, -6.6, -0.28));
    var DW = 3.8, DH = 0.95, DD = 1.4;
    box(desk, M.desk, DW, 0.08, DD, 0, DH, 0);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) { box(desk, M.woodD, 0.08, DH, 0.08, c[0] * (DW / 2 - 0.1), DH / 2, c[1] * (DD / 2 - 0.1)); });
    box(desk, M.woodD, DW - 0.3, 0.06, 0.04, 0, 0.3, -DD / 2 + 0.12);
    // monitors
    var dc = document.createElement('canvas'); dc.width = 512; dc.height = 160;
    st.dashCtx = dc.getContext('2d');
    st.dashTex = new THREE.CanvasTexture(dc); st.dashTex.encoding = THREE.sRGBEncoding;
    st.dash = { cpu: [], net: [], mem: [0.55, 0.72, 0.4, 0.62], temp: 0.52, disk: [1, 1, 0, 1, 1, 0], up: [1, 1, 1, 1, 0, 1, 1, 1] };
    for (var q = 0; q < 24; q++) { st.dash.cpu.push(0.3 + R() * 0.4); st.dash.net.push(0.2 + R() * 0.6); }
    drawDash(st);
    st.screens = [];
    var screenMat = new THREE.MeshBasicMaterial({ map: st.dashTex, color: new THREE.Color(0.9, 0.9, 0.9), toneMapped: true });
    [[-0.68, 0.22], [0.68, -0.22]].forEach(function (m, i) {
      var mg = group(desk, m[0], DH + 0.04, -0.25, m[1]);
      box(mg, M.black, 0.36, 0.03, 0.24, 0, 0.015, 0);
      box(mg, M.black, 0.07, 0.5, 0.05, 0, 0.27, -0.03);
      var head = group(mg, 0, 0.72, 0.0);
      box(head, M.black, 1.28, 0.76, 0.05, 0, 0, 0);
      var pg = new THREE.PlaneGeometry(1.2, 0.68), uv = pg.attributes.uv;
      for (var k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * 0.5 + i * 0.5);
      var scr = new THREE.Mesh(pg, screenMat); scr.position.z = 0.027; head.add(scr);
      st.screens.push(scr);
    });
    st.screenMat = screenMat;
    var sg = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.6), glowMat('#47d7ff', 0.12)); sg.position.set(0, DH + 0.8, -0.2); desk.add(sg); st.screenGlow = sg;
    var monLight = new THREE.PointLight(lin('#5fd6ff'), 1.4, 5.5, 2); monLight.position.set(0, DH + 0.9, 0.8);
    monLight.userData.sceneLight = true; desk.add(monLight); st.monLight = monLight;
    // keyboard, mouse, mug, plant, headphones stand
    box(desk, M.plastic, 1.0, 0.04, 0.32, -0.05, DH + 0.06, 0.35);
    box(desk, M.plastic, 0.1, 0.04, 0.16, 0.65, DH + 0.06, 0.38);
    var mug = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.18, 8), M.mug); mug.position.set(-1.45, DH + 0.13, 0.3); desk.add(mug);
    var pot = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.09, 0.18, 7), M.mug); pot.position.set(1.6, DH + 0.13, -0.4); desk.add(pot);
    var leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), M.plant); leaf.position.set(1.6, DH + 0.36, -0.4); leaf.scale.set(1, 1.3, 1); desk.add(leaf);
    // desk lamp (warm)
    var lamp = group(desk, -1.55, DH + 0.04, -0.35, 0.5);
    box(lamp, M.black, 0.26, 0.04, 0.26, 0, 0.02, 0);
    var arm1 = box(lamp, M.metal, 0.04, 0.7, 0.04, 0, 0.36, 0); arm1.rotation.z = 0.25;
    var arm2 = box(lamp, M.metal, 0.04, 0.55, 0.04, 0.22, 0.85, 0); arm2.rotation.z = -1.0;
    var shade = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 8, 1, true), M.lampShade); shade.position.set(0.47, 0.95, 0); shade.rotation.z = 0.5; lamp.add(shade);
    var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 4), basic('#ffd29a', { tm: false })); bulb.position.set(0.5, 0.88, 0); lamp.add(bulb);
    var lampLight = new THREE.PointLight(lin('#ffb46a'), 2.4, 5, 2); lampLight.position.set(0.55, 0.7, 0.1);
    lampLight.userData.sceneLight = true; lamp.add(lampLight); st.lampLight = lampLight;
    var lg = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), glowMat('#ffae5c', 0.3)); lg.rotation.x = -Math.PI / 2; lg.position.set(0.5, 0.012, 0.15); lamp.add(lg);
    st.warmGlow = lg;
    // chair
    var chair = pop(group(root, 6.6, 0, -4.9, -1.9));
    var cyl = new THREE.CylinderGeometry(0.05, 0.05, 0.5, 6);
    var post = new THREE.Mesh(cyl, M.metal); post.position.y = 0.35; chair.add(post);
    for (var ci = 0; ci < 5; ci++) { var leg = box(chair, M.black, 0.5, 0.05, 0.07, 0, 0.08, 0); leg.rotation.y = ci * Math.PI * 2 / 5; leg.position.set(Math.cos(ci * 1.2566) * 0.22, 0.08, -Math.sin(ci * 1.2566) * 0.22); }
    box(chair, M.plastic, 0.85, 0.12, 0.8, 0, 0.64, 0);
    box(chair, M.plastic, 0.8, 0.95, 0.1, 0, 1.2, -0.42).rotation.x = -0.1;

    // ---- cable bundles along the ceiling + drops ----
    var cables = group(shell, 0, 0, 0);
    var hooks = [-12.4, -8.6, -4.8, -1.0, 2.8, 6.6, 10.4];
    var cabCols = ['#2b2f35', '#2c5b8a', '#c9a640', '#2f7a5a'];
    var ncab = low ? 2 : 4;
    for (var cb = 0; cb < ncab; cb++) {
      var pts = [];
      for (var hk = 0; hk < hooks.length - 1; hk++) {
        var a0 = hooks[hk], a1 = hooks[hk + 1];
        for (var sp = 0; sp < 6; sp++) {
          var u = sp / 6, sag = Math.sin(u * Math.PI) * (0.35 + cb * 0.09);
          pts.push(new THREE.Vector3(a0 + (a1 - a0) * u, 5.1 - cb * 0.05 - sag, -9.75 + cb * 0.07));
        }
      }
      pts.push(new THREE.Vector3(hooks[hooks.length - 1], 5.1 - cb * 0.05, -9.75 + cb * 0.07));
      var tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 70, 0.045, 4, false);
      cables.add(new THREE.Mesh(tg, mat(cabCols[cb])));
    }
    hooks.forEach(function (hx) { box(cables, M.metal, 0.08, 0.28, 0.5, hx, 5.18, -9.75); });
    // warm string lights draped along the cable run (cosy)
    var bulbs = [];
    for (var hb = 0; hb < hooks.length - 1; hb++) {
      var nb = low ? 3 : 6;
      for (var bi = 0; bi < nb; bi++) {
        var bu = (bi + 0.5) / nb, bsag = Math.sin(bu * Math.PI) * 0.75;
        bulbs.push(new THREE.Vector3(hooks[hb] + (hooks[hb + 1] - hooks[hb]) * bu, 4.95 - bsag, -9.45));
      }
    }
    var bulbIM = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.06, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), bulbs.length);
    bulbs.forEach(function (b, i) { tmpM.makeTranslation(b.x, b.y, b.z); bulbIM.setMatrixAt(i, tmpM); bulbIM.setColorAt(i, lin('#ffc07a')); });
    cables.add(bulbIM); st.bulbs = bulbIM; st.nBulbs = bulbs.length;
    var wirePts = [];
    bulbs.forEach(function (b) { wirePts.push(b.clone().setY(b.y + 0.04)); });
    cables.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wirePts), 80, 0.012, 3, false), M.black));
    var bulbGlow = new THREE.Mesh(new THREE.PlaneGeometry(24, 2.2), glowMat('#ff9a50', 0.1)); bulbGlow.position.set(-1, 4.5, -9.6); cables.add(bulbGlow);
    st.bulbGlow = bulbGlow;
    // drops from ceiling run down to the rack top and to the desk
    var rackTop = new THREE.Vector3(-5.0, 3.35, -6.4);
    [[-6.0, '#2c5b8a', -0.25], [-4.8, '#2b2f35', 0.0], [-4.0, '#2f7a5a', 0.25]].slice(0, low ? 2 : 3).forEach(function (d) {
      var c = new THREE.CatmullRomCurve3([new THREE.Vector3(d[0], 5.0, -9.7), new THREE.Vector3(d[0] + 0.2, 4.6, -8.6), new THREE.Vector3(rackTop.x + d[2] - 0.2, 4.0, -7.0), new THREE.Vector3(rackTop.x + d[2], 3.42, rackTop.z - 0.3)]);
      cables.add(new THREE.Mesh(new THREE.TubeGeometry(c, 20, 0.04, 4, false), mat(d[1])));
    });
    // floor run from rack to desk along the back wall
    var fr = new THREE.CatmullRomCurve3([new THREE.Vector3(-4.3, 0.04, -7.2), new THREE.Vector3(-2.5, 0.04, -9.4), new THREE.Vector3(2.0, 0.04, -9.6), new THREE.Vector3(4.2, 0.04, -7.0), new THREE.Vector3(4.6, 0.9, -6.6)]);
    cables.add(new THREE.Mesh(new THREE.TubeGeometry(fr, 30, 0.04, 4, false), mat('#2b2f35')));

    // ---- pegboard on the left wall ----
    var peg = group(shell, -12.95, 0, -3.8, Math.PI / 2);
    box(peg, mat('#3a3128'), 3.6, 2.2, 0.05, 0, 2.6, 0);
    [['#c9a640', -1.1, 2.9], ['#2c5b8a', -0.3, 3.0], ['#b14a3a', 0.6, 2.8], ['#2b2f35', 1.3, 2.95]].forEach(function (c) {
      var co = new THREE.Mesh(coilG, mat(c[0])); co.position.set(c[1], c[2], 0.1); co.scale.setScalar(1.2); peg.add(co);
    });
    box(peg, M.plastic, 1.6, 0.12, 0.12, 0.2, 1.9, 0.1);  // power strip
    // ---- foreground props ----
    var fgp = group(root, 0, 0, 0);
    var stack = pop(group(fgp, -6.6, 0, 1.4, 0.35));
    box(stack, M.card, 1.2, 0.8, 0.9, 0, 0.4, 0); box(stack, M.card2, 0.9, 0.6, 0.7, 0.08, 1.1, 0.05).rotation.y = 0.2;
    if (!low) box(stack, M.card, 0.6, 0.35, 0.5, -0.05, 1.58, 0).rotation.y = -0.3;
    var stool = pop(group(fgp, 6.5, 0, 0.9, -0.5));
    var sc = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 10), M.woodD); sc.position.y = 0.95; stool.add(sc);
    [0, 1, 2].forEach(function (li) { var l = box(stool, M.metal, 0.05, 0.95, 0.05, Math.cos(li * 2.09) * 0.3, 0.47, Math.sin(li * 2.09) * 0.3); l.rotation.z = Math.cos(li * 2.09) * -0.12; l.rotation.x = Math.sin(li * 2.09) * 0.12; });
    var lap = group(stool, 0, 1.0, 0, 0.2);
    box(lap, M.metal, 0.62, 0.03, 0.44, 0, 0.0, 0);
    var lid = group(lap, 0, 0.0, -0.21); lid.rotation.x = -0.3;
    box(lid, M.metal, 0.62, 0.42, 0.02, 0, 0.21, 0);
    var term = box(lid, basic('#0f2a22'), 0.56, 0.36, 0.01, 0, 0.21, 0.012);
    st.laptop = term;

    // ---- extra lights: warm low fill so the darkness reads warm ----
    var warmFill = new THREE.PointLight(lin('#ffa462'), 2.3, 11, 1.6); warmFill.position.set(0.8, 5.2, 2.2);
    warmFill.userData.sceneLight = true; root.add(warmFill); st.warmFill = warmFill;

    var hemi = new THREE.HemisphereLight(lin('#4a5f80'), lin('#3a2418'), 0.9);
    hemi.userData.sceneLight = true; root.add(hemi); st.hemi = hemi;
    var moonL = new THREE.DirectionalLight(lin('#7fa6ff'), 0.35); moonL.position.set(5, 6, -12); moonL.target.position.set(0, 0, -2);
    moonL.userData.sceneLight = true; root.add(moonL); root.add(moonL.target);

    st.base = { hemi: hemi.intensity, rack: rackLight.intensity, mon: monLight.intensity, lamp: lampLight.intensity, warm: warmFill.intensity };
    st.R = rnd(99); st.dashAcc = 0;
    st.apply = function () { apply(st); };
    return st;
  }

  // ---------- per-frame state application ----------
  var TMP = new THREE.Color();
  function ledLevel(st, l, i, t) {
    var P = st.P, k = P.k, off = P.off;
    // boot: rows light bottom -> top between k 0.25 .. 0.85, each row flashes amber then settles
    var rowK = st.rows ? l.row / st.rows : 0;
    var b = seg(k, 0.25 + rowK * 0.45, 0.33 + rowK * 0.45);
    var shut = seg(off, (1 - rowK) * 0.5, (1 - rowK) * 0.5 + 0.2);
    var on = b * (1 - shut);
    if (on <= 0) return 0;
    var v = 1;
    if (!st.ctx.reducedMotion) {
      if (l.mode === 'act') { var s = Math.sin(t * l.rate * 7 + l.ph) + Math.sin(t * l.rate * 3.1 + l.ph * 2); v = s > 0.6 ? 0.15 : 1; }
      else if (l.mode === 'beat') { v = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.2 + l.ph), 3); }
    }
    if (P.move > 0) v = v + (1.15 - v) * P.move;
    return on * v;
  }
  function paintLeds(st, t) {
    var leds = st.leds, im = st.ledIM, P = st.P, green = lin('#4fe39a'), amber = lin('#ffb347');
    for (var i = 0; i < leds.length; i++) {
      var l = leds[i], lv = ledLevel(st, l, i, t);
      var rowK = st.rows ? l.row / st.rows : 0, boot = seg(P.k, 0.25 + rowK * 0.45, 0.6 + rowK * 0.4);
      TMP.copy(boot < 1 ? amber : l.col).lerp(l.col, boot);
      if (P.move > 0) TMP.lerp(green, P.move);
      TMP.multiplyScalar(0.04 + lv * 1.05);
      im.setColorAt(i, TMP);
    }
    im.instanceColor.needsUpdate = true;
  }
  function apply(st) {
    var P = st.P, k = P.k, off = P.off, vis = 1 - off;
    // the room assembles: floor rises, walls rise out of the floor, props pop in near -> far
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
    // rack units slide in from the front, bottom -> top
    st.units.forEach(function (u, i) {
      var a = easeOut(seg(k, i * 0.035, i * 0.035 + 0.3));
      u.g.position.z = (1 - a) * 0.9; u.g.position.y = u.y0;
      u.g.scale.setScalar(0.001 + 0.999 * clamp01(a * 3));
    });
    st.antennas.forEach(function (a, i) {
      var s = backOut(seg(k, 0.6 + i * 0.05, 0.82 + i * 0.05));
      a.g.scale.set(1, Math.max(0.001, s * (1 - seg(off, 0, 0.5))), 1);
    });
    // screens power on (CRT-ish), off on exit
    var on = seg(k, 0.55, 0.75), so = seg(off, 0.0, 0.45);
    st.screens.forEach(function (s) { s.scale.set(1 - so * 0.95, Math.max(0.02, Math.min(1, on * 1.3) * (1 - so)), 1); });
    var flash = on > 0 && on < 1 ? 1.5 - on * 0.6 : 0.9;
    st.screenMat.color.setScalar((on > 0 ? flash : 0) * (1 - so));
    st.screenGlow.material.opacity = 0.12 * on * (1 - so) * (1 + P.move * 0.6);
    st.laptop.material.color.copy(lin('#1d5a44')).multiplyScalar(0.5 + 0.5 * on * (1 - so));
    // lights
    var lightK = seg(k, 0.15, 0.7) * vis;
    st.rackLight.intensity = st.base.rack * lightK * (1 + P.move * 0.8);
    st.monLight.intensity = st.base.mon * on * (1 - so);
    st.lampLight.intensity = st.base.lamp * seg(k, 0.0, 0.3) * vis;
    st.hemi.intensity = st.base.hemi * (0.35 + 0.65 * seg(k, 0, 0.3)) * (1 - 0.6 * off);
    st.warmFill.intensity = st.base.warm * seg(k, 0.0, 0.4) * vis;
    st.warmGlow.material.opacity = 0.3 * seg(k, 0.0, 0.3) * vis;
    st.rackGlow[0].material.opacity = 0.16 * lightK * (1 + P.move);
    st.rackGlow[1].material.opacity = 0.22 * lightK * (1 + P.move);
    st.shelfLeds.forEach(function (l, i) { l.visible = k > 0.5 + i * 0.1 && off < 0.6; });
    paintLeds(st, st.t);
    // string lights: switch on left -> right, gentle twinkle
    var warm = lin('#ffc07a'), n = st.nBulbs, tt = st.t, still = st.ctx.reducedMotion;
    for (var i = 0; i < n; i++) {
      var lv = seg(k, 0.05 + i / n * 0.4, 0.12 + i / n * 0.4) * (1 - seg(off, 0, 0.6));
      if (!still) lv *= 0.8 + 0.2 * Math.sin(tt * 1.7 + i * 2.3);
      TMP.copy(warm).multiplyScalar(0.03 + lv * 0.9); st.bulbs.setColorAt(i, TMP);
    }
    st.bulbs.instanceColor.needsUpdate = true;
    st.bulbGlow.material.opacity = 0.1 * seg(k, 0.1, 0.5) * vis;
  }

  HeroStage.registerScene('serverroom', {
    skins: ['homelab'],
    build: build,
    enter: function (ctx, st, done) {
      st.P.off = 0;
      drive(ctx, st, 'k', 0, 1, 1300, done);
    },
    exit: function (ctx, st, done) {
      drive(ctx, st, 'off', 0, 1, 650, done);
    },
    update: function (dt, t, ctx, st) {
      st.t = t;
      if (!ctx.reducedMotion) {
        st.dashAcc += dt;
        if (st.dashAcc > 0.35) { st.dashAcc = 0; stepDash(st, st.R); drawDash(st); }
        // lamp + LED glow breathe very slightly
        var br = 1 + Math.sin(t * 1.3) * 0.04;
        st.rackGlow[0].scale.set(br, br, 1);
      }
      apply(st);
    },
    onMove: function (phase, ctx, st) {
      var to = phase === 'start' ? 1 : 0;
      if (ctx.reducedMotion) { st.P.move = to; st.apply(); return; }
      if (ctx.anime && typeof ctx.anime.animate === 'function') {
        try { ctx.anime.animate(st.P, { move: to, duration: to ? 450 : 900, ease: 'outQuad', onUpdate: st.apply }); return; } catch (e) {}
      }
      if (ctx.tween) ctx.tween(st.P, { move: to }, to ? 450 : 900);
      else st.P.move = to;
    },
    look: {
      background: ['#05070a', '#15110f'],
      fog: { color: '#120f0e', near: 13, far: 46 },
      exposure: 1.0,
      rim: 1.0
    }
  });
})();
