/* Scene: stockroom — a café back room after close (character "Pantry", skin toastique).
 * Checker tile floor, cream subway-tile walls, chrome wire shelving stacked with labelled bins, jars
 * and bags, a stainless walk-in cooler with a glowing temperature readout, a prep table with bread and
 * avocados, produce crates, and three warm pendant lamps. During the signature move every bin label
 * on the shelves blinks green, row by row ("counted").
 * Plain script for three.js r147; registers with HeroStage.registerScene. */
(function () {
  'use strict';
  if (!window.HeroStage || !window.THREE) return;
  var THREE = window.THREE;

  function lin(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
  function mat(hex, o) {
    o = o || {};
    return new THREE.MeshStandardMaterial({
      color: lin(hex), roughness: o.r != null ? o.r : 0.8, metalness: o.m || 0, flatShading: true,
      emissive: o.e ? lin(o.e) : new THREE.Color(0), emissiveIntensity: o.ei != null ? o.ei : 1,
      map: o.map || null, side: o.ds ? THREE.DoubleSide : THREE.FrontSide
    });
  }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function seg(k, a, b) { return clamp01((k - a) / (b - a)); }
  function backOut(x) { var c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); }
  function rnd(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function canvasTex(w, h, draw, rx, ry) {
    var c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    if (rx) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); }
    return t;
  }

  function build(ctx) {
    var root = ctx.root, low = ctx.quality === 'low', R = rnd(77);
    var BOX = new THREE.BoxGeometry(1, 1, 1), CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
    var st = { k: 0, off: 0, move: 0, moveT: -1, t: 0, pops: [] };
    function box(parent, m, w, h, d, x, y, z, ry) { var me = new THREE.Mesh(BOX, m); me.scale.set(w, h, d); me.position.set(x, y, z); if (ry) me.rotation.y = ry; parent.add(me); return me; }
    function group(parent, x, y, z, ry) { var g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry || 0; parent.add(g); return g; }
    function pop(g) { st.pops.push({ g: g, s: g.scale.clone(), y: g.position.y, d: Math.hypot(g.position.x, g.position.z) }); return g; }

    var M = {
      chrome: mat('#b9bec6', { r: 0.35, m: 0.75 }), steel: mat('#9aa1aa', { r: 0.4, m: 0.6 }), steelD: mat('#6e757e', { r: 0.45, m: 0.6 }),
      maroon: mat('#8e2b23'), cream: mat('#efe2c8'), wood: mat('#9a6a3e'), woodD: mat('#6b4426'), board: mat('#c99a62'),
      bread: mat('#d99a4e'), crust: mat('#a8622a'), avo: mat('#4f7a32'), glassJ: mat('#e8a43c', { r: 0.25, e: '#9a5a10', ei: 0.2 }),
      lid: mat('#2b1813'), bag: mat('#5a3a2a'), bagL: mat('#e8a43c'), bottle: mat('#f3ead6'), crate: mat('#b98a56'),
      lemon: mat('#f2d24a'), orange: mat('#ef8a2a'), berry: mat('#6a2440'), shade: mat('#2b1813', { ds: true }),
      bulb: new THREE.MeshBasicMaterial({ color: lin('#ffe2a8'), toneMapped: false }), rubber: mat('#1d1a1a')
    };

    // ---- floor: cream / terracotta checker ----
    var floorTex = canvasTex(128, 128, function (g, w) {
      for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#8a4230' : '#bdae94'; g.fillRect(i * 32, j * 32, 32, 32); }
      g.fillStyle = 'rgba(40,20,10,0.25)'; for (var k = 0; k <= 4; k++) { g.fillRect(k * 32 - 1, 0, 2, 128); g.fillRect(0, k * 32 - 1, 128, 2); }
    }, 14, 10);
    var floorG = group(root, 0, 0, 0), shell = group(root, 0, 0, 0);
    box(floorG, mat('#ffffff', { map: floorTex, r: 0.55 }), 30, 0.2, 22, 0, -0.1, -6.5);

    // ---- walls: subway tile up to a maroon band, painted plaster above ----
    var tileTex = canvasTex(128, 128, function (g) {
      g.fillStyle = '#8e8574'; g.fillRect(0, 0, 128, 128);
      for (var r = 0; r < 8; r++) for (var c = -1; c < 3; c++) { g.fillStyle = '#c4b9a3'; g.fillRect(c * 64 + (r % 2) * 32 + 2, r * 16 + 2, 60, 12); }
    }, 10, 5);
    var BZ = -9.5;
    box(shell, mat('#ffffff', { map: tileTex, r: 0.5 }), 30, 3.2, 0.3, 0, 1.6, BZ);
    box(shell, M.maroon, 30, 0.22, 0.34, 0, 3.25, BZ + 0.02);
    box(shell, mat('#2e1a17'), 30, 4.6, 0.3, 0, 5.65, BZ);
    var sideTex = tileTex.clone(); sideTex.needsUpdate = true; sideTex.repeat.set(7, 5);
    box(shell, mat('#ffffff', { map: sideTex, r: 0.5 }), 0.3, 3.2, 12, -13.5, 1.6, -3.5);
    box(shell, M.maroon, 0.34, 0.22, 12, -13.48, 3.25, -3.5);
    box(shell, mat('#2e1a17'), 0.3, 4.6, 12, -13.5, 5.65, -3.5);
    // ceiling beams
    for (var b = 0; b < 4; b++) box(shell, mat('#2a1a16'), 30, 0.3, 0.4, 0, 7.6, -8.5 + b * 3);

    // ---- wire shelving units along the back wall (instanced stock) ----
    var shelves = [], labels = [];
    function shelfUnit(x, z, ry, w) {
      var g = pop(group(root, x, 0, z, ry)), H = 3.4, D = 0.75;
      [[-w / 2, -D / 2], [w / 2, -D / 2], [-w / 2, D / 2], [w / 2, D / 2]].forEach(function (p) { box(g, M.chrome, 0.06, H, 0.06, p[0], H / 2, p[1]); });
      for (var l = 0; l < 4; l++) {
        var y = 0.35 + l * 0.95;
        box(g, M.chrome, w, 0.04, D, 0, y, 0);
        box(g, M.steelD, w, 0.05, 0.03, 0, y + 0.03, D / 2);
        shelves.push({ g: g, y: y + 0.03, w: w, D: D, row: l });
      }
      return g;
    }
    shelfUnit(-6.0, BZ + 0.6, 0, 3.4);
    shelfUnit(-2.4, BZ + 0.6, 0, 3.4);
    shelfUnit(-12.9, -5.0, Math.PI / 2, 3.2);
    shelfUnit(-12.9, -1.4, Math.PI / 2, 3.2);
    // stock on the shelves: bins (with a label stub), jars, bags, bottles
    var LABEL_OFF = lin('#efe2c8'), LABEL_ON = lin('#58c27a');
    var binM = new THREE.MeshStandardMaterial({ roughness: 0.75, flatShading: true });
    var nBins = 0, items = [];
    shelves.forEach(function (sh) {
      var x = -sh.w / 2 + 0.25;
      while (x < sh.w / 2 - 0.3) {
        var kind = R(), wdt;
        if (kind < 0.45) { wdt = 0.55; items.push({ k: 'bin', sh: sh, x: x + wdt / 2 }); }
        else if (kind < 0.65) { wdt = 0.26; items.push({ k: 'jar', sh: sh, x: x + wdt / 2 }); }
        else if (kind < 0.85) { wdt = 0.36; items.push({ k: 'bag', sh: sh, x: x + wdt / 2 }); }
        else { wdt = 0.2; items.push({ k: 'bottle', sh: sh, x: x + wdt / 2 }); }
        x += wdt + 0.06;
      }
    });
    if (low) items = items.filter(function (it, i) { return it.k === 'bin' || i % 2 === 0; });
    var BINC = ['#8e2b23', '#3f6f8a', '#e8a43c', '#6f8a4a', '#efe2c8'].map(lin);
    var count = { bin: 0, jar: 0, bag: 0, bottle: 0 };
    items.forEach(function (it) { count[it.k]++; });
    var IM = {
      bin: new THREE.InstancedMesh(BOX, binM, count.bin),
      label: new THREE.InstancedMesh(BOX, new THREE.MeshStandardMaterial({ roughness: 0.6, flatShading: true }), count.bin),
      jar: new THREE.InstancedMesh(CYL, M.glassJ, count.jar), jarLid: new THREE.InstancedMesh(CYL, M.lid, count.jar),
      bag: new THREE.InstancedMesh(BOX, M.bag, count.bag), bagL: new THREE.InstancedMesh(BOX, M.bagL, count.bag),
      bottle: new THREE.InstancedMesh(CYL, M.bottle, count.bottle)
    };
    var dm = new THREE.Object3D(), idx = { bin: 0, jar: 0, bag: 0, bottle: 0 }, labelRows = [];
    function put(im, i, x, y, z, sx, sy, sz, ry) { dm.position.set(x, y, z); dm.rotation.set(0, ry || 0, 0); dm.scale.set(sx, sy, sz); dm.updateMatrix(); im.setMatrixAt(i, dm.matrix); }
    var _v = new THREE.Vector3();
    items.forEach(function (it) {
      var sh = it.sh, g = sh.g; g.updateMatrixWorld(true);
      function W(x, y, z) { return g.localToWorld(_v.set(x, y, z)).clone(); }
      var ry = g.rotation.y, i = idx[it.k]++, p;
      if (it.k === 'bin') {
        var bh = 0.36 + R() * 0.12; p = W(it.x, sh.y + bh / 2, 0);
        put(IM.bin, i, p.x, p.y, p.z, 0.52, bh, 0.62, ry); IM.bin.setColorAt(i, BINC[Math.floor(R() * BINC.length)]);
        var q = W(it.x, sh.y + bh * 0.55, sh.D / 2 - 0.04);
        put(IM.label, i, q.x, q.y, q.z, 0.24, 0.1, 0.03, ry); IM.label.setColorAt(i, LABEL_OFF);
        labelRows.push({ i: i, row: sh.row, x: p.x });
      } else if (it.k === 'jar') {
        var jh = 0.3 + R() * 0.1; p = W(it.x, sh.y + jh / 2, 0.1);
        put(IM.jar, i, p.x, p.y, p.z, 0.11, jh, 0.11, ry); put(IM.jarLid, i, p.x, p.y + jh / 2 + 0.03, p.z, 0.115, 0.06, 0.115, ry);
      } else if (it.k === 'bag') {
        var gh = 0.45 + R() * 0.15; p = W(it.x, sh.y + gh / 2, 0.05);
        put(IM.bag, i, p.x, p.y, p.z, 0.32, gh, 0.2, ry + (R() - 0.5) * 0.2); put(IM.bagL, i, p.x, p.y, p.z, 0.33, 0.12, 0.21, ry);
      } else {
        var oh = 0.5; p = W(it.x, sh.y + oh / 2, 0.15);
        put(IM.bottle, i, p.x, p.y, p.z, 0.08, oh, 0.08, ry);
      }
    });
    Object.keys(IM).forEach(function (k) { IM[k].instanceMatrix.needsUpdate = true; if (IM[k].instanceColor) IM[k].instanceColor.needsUpdate = true; root.add(IM[k]); });
    st.IM = IM; st.labelRows = labelRows; st.LABEL_OFF = LABEL_OFF; st.LABEL_ON = LABEL_ON; st.labelState = -2;

    // ---- walk-in cooler (right): steel box, door with handle, glowing temperature readout ----
    var cool = pop(group(root, 7.6, 0, -6.6, -0.35));
    box(cool, M.steel, 5.2, 4.6, 3.6, 0, 2.3, 0);
    var door = box(cool, M.steelD, 1.9, 3.6, 0.08, -0.6, 1.85, 1.82);
    box(cool, M.rubber, 2.02, 3.72, 0.04, -0.6, 1.85, 1.79);
    box(cool, M.chrome, 0.08, 0.9, 0.12, 0.15, 1.9, 1.9);
    var tc = document.createElement('canvas'); tc.width = 128; tc.height = 48;
    var tg = tc.getContext('2d');
    st.drawTemp = function (on) {
      tg.fillStyle = '#081210'; tg.fillRect(0, 0, 128, 48);
      tg.fillStyle = on ? '#7dffb0' : '#2a5a40'; tg.font = 'bold 30px ui-monospace, Menlo, Consolas, monospace'; tg.textAlign = 'center'; tg.textBaseline = 'middle';
      tg.fillText('36°F', 64, 25); st.tempTex.needsUpdate = true;
    };
    st.tempTex = new THREE.CanvasTexture(tc); st.tempTex.encoding = THREE.sRGBEncoding;
    var tempM = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.3), new THREE.MeshBasicMaterial({ map: st.tempTex, toneMapped: false }));
    tempM.position.set(1.2, 3.1, 1.81); cool.add(tempM); st.drawTemp(true);
    var coldGlow = new THREE.PointLight(lin('#9fd8ff'), 0, 7, 2); coldGlow.position.set(-0.6, 1.4, 2.4); cool.add(coldGlow); st.coldGlow = coldGlow;
    var seam = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 3.5), new THREE.MeshBasicMaterial({ color: lin('#bfe8ff'), toneMapped: false, transparent: true, opacity: 0.7 }));
    seam.position.set(0.37, 1.85, 1.87); cool.add(seam); st.seam = seam;

    // ---- prep table (left-mid): stainless top, cutting board, bread loaves, avocados, juice bottles ----
    var prep = pop(group(root, -4.4, 0, -2.6, 0.25));
    box(prep, M.steel, 3.2, 0.06, 1.2, 0, 1.0, 0);
    box(prep, M.steelD, 3.0, 0.04, 1.0, 0, 0.3, 0);
    [[-1.5, -0.5], [1.5, -0.5], [-1.5, 0.5], [1.5, 0.5]].forEach(function (p) { box(prep, M.chrome, 0.06, 1.0, 0.06, p[0], 0.5, p[1]); });
    box(prep, M.board, 1.1, 0.06, 0.7, -0.6, 1.06, 0.05);
    for (var lf = 0; lf < 3; lf++) {
      var loaf = new THREE.Group(); loaf.position.set(0.5 + lf * 0.42, 1.15, -0.15 + (lf % 2) * 0.3); loaf.rotation.y = lf * 0.4; prep.add(loaf);
      box(loaf, M.bread, 0.34, 0.2, 0.2, 0, 0, 0); box(loaf, M.crust, 0.32, 0.06, 0.18, 0, 0.11, 0);
    }
    var avoG = new THREE.SphereGeometry(0.1, 8, 6);
    for (var av = 0; av < 5; av++) { var a = new THREE.Mesh(avoG, M.avo); a.scale.set(0.85, 1.15, 0.85); a.position.set(-0.9 + av * 0.13, 1.17, -0.05 + (av % 2) * 0.16); prep.add(a); }
    for (var bt = 0; bt < 4; bt++) { var bo = new THREE.Mesh(CYL, bt % 2 ? M.orange : M.berry); bo.scale.set(0.06, 0.32, 0.06); bo.position.set(-0.2 + bt * 0.14, 1.19, 0.38); prep.add(bo); }

    // ---- produce crates stacked (right-front and left) ----
    function crate(x, z, ry, fill) {
      var g = pop(group(root, x, 0, z, ry));
      for (var c2 = 0; c2 < 2; c2++) {
        var y = 0.25 + c2 * 0.52;
        box(g, M.crate, 0.9, 0.06, 0.6, 0, y - 0.22, 0);
        [[0, 0.3], [0, -0.3]].forEach(function (p) { box(g, M.crate, 0.9, 0.44, 0.04, p[0], y, p[1]); });
        [[0.45, 0], [-0.45, 0]].forEach(function (p) { box(g, M.crate, 0.04, 0.44, 0.6, p[0], y, p[1]); });
        var fm = fill[c2];
        for (var f = 0; f < 6; f++) { var fr = new THREE.Mesh(avoG, fm); fr.scale.setScalar(fm === M.lemon ? 1.1 : 1.3); fr.position.set(-0.28 + (f % 3) * 0.28, y + 0.12, -0.12 + Math.floor(f / 3) * 0.24); g.add(fr); }
      }
      return g;
    }
    crate(3.6, -1.6, -0.3, [M.lemon, M.orange]);
    crate(4.5, -2.4, 0.2, [M.avo, M.lemon]);
    crate(-3.8, 0.2, 0.5, [M.orange, M.avo]);

    // ---- par-level chalkboard on the back wall ----
    var cb = canvasTex(256, 160, function (g, w, h) {
      g.fillStyle = '#1f2a24'; g.fillRect(0, 0, w, h); g.strokeStyle = '#9a6a3e'; g.lineWidth = 10; g.strokeRect(0, 0, w, h);
      g.fillStyle = '#efe2c8'; g.font = 'bold 22px "Hanken Grotesk", Arial, sans-serif'; g.fillText('PAR LEVELS', 20, 36);
      g.fillStyle = 'rgba(239,226,200,0.65)';
      for (var r = 0; r < 4; r++) { g.fillRect(22, 56 + r * 24, 90 + (r * 37 % 50), 4); g.fillRect(170, 56 + r * 24, 40, 4); }
    });
    var chalk = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.375), mat('#ffffff', { map: cb, r: 0.9 }));
    chalk.position.set(1.6, 2.3, BZ + 0.17); shell.add(chalk);

    // ---- pendant lamps + lights ----
    st.lamps = [];
    [[-4.2, -2.4], [0.6, -4.6], [4.8, -3.0]].forEach(function (p, i) {
      var g = group(root, p[0], 7.6, p[1]);
      var cord = box(g, M.lid, 0.02, 1.9, 0.02, 0, -0.95, 0);
      var sh = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.4, 14, 1, true), M.shade); sh.position.y = -2.0; g.add(sh);
      var bl = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), M.bulb); bl.position.y = -2.15; g.add(bl);
      st.lamps.push({ g: g, ph: i * 1.7 });
    });
    var hemi = new THREE.HemisphereLight(lin('#ffe1c2'), lin('#3a201c'), 0.42); root.add(hemi);
    var key = new THREE.DirectionalLight(lin('#ffd9a8'), 0.7); key.position.set(-4, 9, 6); root.add(key);
    var warm1 = new THREE.PointLight(lin('#ffc27a'), 1.2, 9, 2); warm1.position.set(-4.2, 5.4, -2.4); root.add(warm1);
    var warm2 = new THREE.PointLight(lin('#ffc27a'), 1.0, 9, 2); warm2.position.set(4.8, 5.4, -3.0); root.add(warm2);
    st.lights = [{ l: hemi, b: 0.42 }, { l: key, b: 0.7 }, { l: warm1, b: 1.2 }, { l: warm2, b: 1.0 }];

    st.pops.forEach(function (p) { p.g.scale.setScalar(0.0001); });
    st.apply = function () { apply(st); };
    return st;
  }

  function apply(st) {
    var k = st.k, off = st.off, vis = 1 - off;
    st.pops.forEach(function (p) {
      var d0 = Math.min(0.55, p.d / 22), e = backOut(seg(k, d0, d0 + 0.45));
      var s = Math.max(0.0001, e * (1 - seg(off, 0, 0.9)));
      p.g.scale.set(p.s.x * s, p.s.y * s, p.s.z * s);
    });
    var on = seg(k, 0.2, 0.7) * vis;
    st.lights.forEach(function (L) { L.l.intensity = L.b * (0.15 + 0.85 * on); });
    Object.keys(st.IM).forEach(function (n) { st.IM[n].visible = k > 0.35 && off < 0.6; });
    st.coldGlow.intensity = 0.9 * on;
    st.seam.material.opacity = 0.7 * on;
  }

  HeroStage.registerScene('stockroom', {
    skins: ['toastique'],
    build: build,
    enter: function (ctx, st, done) {
      st.off = 0;
      if (ctx.reducedMotion) { st.k = 1; apply(st); done(); return; }
      ctx.animate(st, { k: [0, 1] }, { dur: 1.25, ease: 'outQuad', onDone: done });
    },
    exit: function (ctx, st, done) {
      if (ctx.reducedMotion) { st.off = 1; apply(st); done(); return; }
      ctx.animate(st, { off: [0, 1] }, { dur: 0.6, ease: 'inQuad', onDone: done });
    },
    update: function (dt, t, ctx, st) {
      st.t = t;
      var calm = ctx.reducedMotion;
      if (!calm) st.lamps.forEach(function (L) { L.g.rotation.z = Math.sin(t * 0.7 + L.ph) * 0.02; L.g.rotation.x = Math.cos(t * 0.5 + L.ph) * 0.015; });
      // cooler readout: a slow blink of the colon-less digits, steady when calm
      var blink = calm ? true : (t % 4) < 3.7;
      if (blink !== st.tempOn) { st.tempOn = blink; st.drawTemp(blink); }
      // move: shelf labels turn green row by row, top shelf last
      var mk = st.moveT >= 0 ? t - st.moveT : -1, lit = mk < 0 ? -1 : Math.min(4, Math.floor(mk / 0.55));
      if (st.move === 0 && mk > 3.2) lit = -1, st.moveT = -1;
      if (lit !== st.labelState) {
        st.labelState = lit;
        var L = st.IM.label;
        st.labelRows.forEach(function (r) { L.setColorAt(r.i, lit >= 0 && r.row < lit ? st.LABEL_ON : st.LABEL_OFF); });
        L.instanceColor.needsUpdate = true;
      }
      apply(st);
    },
    onMove: function (phase, ctx, st) {
      if (phase === 'start') { st.move = 1; st.moveT = st.t + 0.9; }
      else { st.move = 0; }
    },
    look: {
      background: ['#1c100e', '#3a211b'],
      fog: { color: '#2a1915', near: 12, far: 38 },
      exposure: 0.95,
      rim: 0.8
    }
  });
})();
