/* Scene: noticeboard — a neighbourhood corner at dusk (character "Neighbor", skin community).
 * Painted-paper palette from the Community Resources app: a big bulletin board of flyers in the four
 * category pigments, a little free pantry on a post, a community fridge, a bench, lamp posts with
 * bunting, planters, and the app's caterpillar mascot arched on the pavement. During the signature
 * move the flyers light up one by one ("found") and the caterpillar rears its head.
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
    var root = ctx.root, low = ctx.quality === 'low', R = rnd(31);
    var BOX = new THREE.BoxGeometry(1, 1, 1), CYL = new THREE.CylinderGeometry(1, 1, 1, 12), SPH = new THREE.SphereGeometry(1, 14, 10);
    var st = { k: 0, off: 0, move: 0, moveT: -1, t: 0, pops: [], flyers: [], flyState: -2, worm: [] };
    function box(parent, m, w, h, d, x, y, z, ry) { var me = new THREE.Mesh(BOX, m); me.scale.set(w, h, d); me.position.set(x, y, z); if (ry) me.rotation.y = ry; parent.add(me); return me; }
    function ball(parent, m, r, x, y, z, sx, sy, sz) { var me = new THREE.Mesh(SPH, m); me.scale.set(r * (sx || 1), r * (sy || 1), r * (sz || 1)); me.position.set(x, y, z); parent.add(me); return me; }
    function group(parent, x, y, z, ry) { var g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry || 0; parent.add(g); return g; }
    function pop(g) { st.pops.push({ g: g, s: g.scale.clone(), y: g.position.y, d: Math.hypot(g.position.x, g.position.z) }); return g; }

    var HUE = ['#b4551f', '#97800f', '#2e6f63', '#5a3a4e'];
    var M = {
      paper: mat('#f1e2c2'), cream: mat('#fbf4e6'), plum: mat('#914e56'), plumD: mat('#71383f'), egg: mat('#4d303f'), ink: mat('#2f2a35'),
      lemon: mat('#e6d389', { e: '#b89a2a', ei: 0.15 }), wood: mat('#9c6a3e'), woodD: mat('#6b4426'), viri: mat('#2e6f63'), viriD: mat('#255b51'),
      steel: mat('#b9bec6', { r: 0.4, m: 0.6 }), stone: mat('#d8c9aa'), curb: mat('#bfae8c'), leaf: mat('#4f7a32'),
      bulb: new THREE.MeshBasicMaterial({ color: lin('#ffe2a8'), toneMapped: false }), glass: mat('#cfe3e6', { r: 0.2, e: '#9fd0d6', ei: 0.1 })
    };

    // ---- pavement: cream paper stock with a faint grid, a painted curb strip ----
    var floorTex = canvasTex(128, 128, function (g, w, h) {
      g.fillStyle = '#e6d8bb'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#dccdac'; g.fillRect(0, 0, 64, 64); g.fillRect(64, 64, 64, 64);
      g.strokeStyle = 'rgba(77,48,63,0.18)'; g.lineWidth = 2; g.strokeRect(1, 1, 126, 126);
    }, 12, 9);
    box(root, mat('#ffffff', { map: floorTex, r: 0.9 }), 34, 0.2, 24, 0, -0.1, -6.5);
    box(root, M.curb, 34, 0.18, 0.7, 0, 0.0, 4.2);

    // ---- facade: eggplant brick wall with lit windows, awning band in the four pigments ----
    var BZ = -9.6;
    var wallTex = canvasTex(128, 128, function (g, w, h) {
      g.fillStyle = '#4d303f'; g.fillRect(0, 0, w, h);
      for (var r = 0; r < 8; r++) for (var c = -1; c < 3; c++) { g.fillStyle = r % 3 ? '#5a3a4a' : '#563647'; g.fillRect(c * 64 + (r % 2) * 32 + 2, r * 16 + 2, 60, 12); }
    }, 9, 4);
    var shell = group(root, 0, 0, 0);
    box(shell, mat('#ffffff', { map: wallTex, r: 0.9 }), 34, 8.2, 0.4, 0, 4.1, BZ);
    box(shell, mat('#ffffff', { map: wallTex, r: 0.9 }), 0.4, 8.2, 14, -14.5, 4.1, -3.2);
    for (var wx = -11; wx <= 11; wx += 5.5) {
      if (Math.abs(wx) < 4.5) continue;
      box(shell, M.curb, 1.7, 2.1, 0.12, wx, 5.9, BZ + 0.24);
      box(shell, mat('#ffcf7a', { e: '#ffb347', ei: 0.7 }), 1.5, 1.9, 0.1, wx, 5.9, BZ + 0.3);
      box(shell, M.egg, 1.5, 0.08, 0.12, wx, 5.9, BZ + 0.36); box(shell, M.egg, 0.08, 1.9, 0.12, wx, 5.9, BZ + 0.36);
    }
    for (var ak = 0; ak < 24; ak++) box(shell, mat(HUE[ak % 4]), 1.0, 0.34, 0.5, -11.5 + ak * 1.0, 3.35, BZ + 0.5);

    // ---- the bulletin board: a big wooden frame, paper ground, flyers in the four pigments ----
    var bb = group(root, 0, 0, 0);
    box(bb, M.woodD, 8.4, 4.4, 0.2, 0, 2.9, BZ + 0.35);
    box(bb, M.paper, 8.0, 4.0, 0.12, 0, 2.9, BZ + 0.46);
    box(bb, M.woodD, 0.3, 2.6, 0.3, -3.4, 1.3, BZ + 0.45); box(bb, M.woodD, 0.3, 2.6, 0.3, 3.4, 1.3, BZ + 0.45);
    var fi = 0;
    for (var row = 0; row < 2; row++) for (var col = 0; col < 6; col++) {
      var fx = -3.15 + col * 1.26 + (R() - 0.5) * 0.12, fy = 3.65 - row * 1.5 + (R() - 0.5) * 0.1, fw = 0.92 + R() * 0.1, fh = 1.05 + R() * 0.15;
      var hue = HUE[(col + row * 2) % 4];
      var fm = mat('#fbf4e6', { e: '#000000', ei: 0 });
      var fg = group(bb, fx, fy, BZ + 0.56, (R() - 0.5) * 0.1);
      box(fg, fm, fw, fh, 0.03, 0, 0, 0);
      var hm = mat(hue, { e: hue, ei: 0 });
      box(fg, hm, fw, 0.28, 0.035, 0, fh / 2 - 0.14, 0.003);
      for (var ln = 0; ln < 3; ln++) box(fg, M.ink, fw * (0.7 - ln * 0.12), 0.05, 0.035, -fw * 0.05, 0.12 - ln * 0.17, 0.004);
      ball(fg, M.plum, 0.06, 0, fh / 2 - 0.06, 0.04);
      st.flyers.push({ fm: fm, hm: hm, hue: lin(hue), i: fi++ });
    }

    // ---- little free pantry: a cabinet on a post with a viridian door ----
    var pantry = pop(group(root, -5.6, 0, -4.2, 0.35));
    box(pantry, M.woodD, 0.22, 1.6, 0.22, 0, 0.8, 0);
    box(pantry, M.viri, 1.5, 1.3, 0.9, 0, 2.2, 0);
    box(pantry, M.plumD, 1.7, 0.18, 1.1, 0, 2.95, 0); 
    box(pantry, M.glass, 1.0, 0.9, 0.06, 0, 2.2, 0.47);
    box(pantry, M.lemon, 0.1, 0.1, 0.08, 0.38, 2.15, 0.52);
    box(pantry, M.cream, 1.1, 0.26, 0.04, 0, 2.95, 0.57);
    [0, 1, 2].forEach(function (i) { box(pantry, mat(HUE[i]), 0.22, 0.3, 0.12, -0.28 + i * 0.28, 2.0, 0.42); });

    // ---- community fridge ----
    var fridge = pop(group(root, 7.4, 0, -5.4, -0.3));
    box(fridge, M.viriD, 1.6, 2.6, 1.2, 0, 1.3, 0);
    box(fridge, M.steel, 1.4, 2.4, 0.06, 0, 1.3, 0.63);
    box(fridge, M.ink, 0.07, 0.8, 0.12, 0.55, 1.4, 0.7);
    box(fridge, M.lemon, 1.0, 0.3, 0.04, -0.1, 2.15, 0.67);
    [0, 1, 2, 3].forEach(function (i) { box(fridge, mat(HUE[i]), 0.16, 0.16, 0.04, -0.5 + i * 0.22, 1.7, 0.67); });

    // ---- bench ----
    var bench = pop(group(root, -2.8, 0, -6.4, 0.08));
    for (var sl = 0; sl < 4; sl++) box(bench, M.wood, 2.4, 0.07, 0.14, 0, 0.62, -0.28 + sl * 0.19);
    box(bench, M.wood, 2.4, 0.5, 0.07, 0, 1.0, -0.38); box(bench, M.plumD, 0.12, 0.62, 0.7, -1.1, 0.31, 0); box(bench, M.plumD, 0.12, 0.62, 0.7, 1.1, 0.31, 0);

    // ---- lamp posts + bunting ----
    st.lamps = [];
    [-8.2, 8.2].forEach(function (lx, i) {
      var g = pop(group(root, lx, 0, -5.4));
      box(g, M.ink, 0.16, 5.6, 0.16, 0, 2.8, 0); box(g, M.ink, 0.5, 0.14, 0.5, 0, 0.07, 0);
      box(g, M.ink, 0.7, 0.1, 0.1, 0, 5.55, 0);
      var gl = ball(g, M.bulb, 0.24, 0, 5.3, 0);
      st.lamps.push({ g: g, ph: i * 1.9 });
    });
    var bunt = pop(group(root, 0, 0, -5.4)), nB = low ? 12 : 18;
    for (var bi = 0; bi < nB; bi++) {
      var u = bi / (nB - 1), bx = -8.2 + u * 16.4, by = 5.55 - Math.sin(u * Math.PI) * 0.9;
      var tri = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.5, 3), mat(HUE[bi % 4])); tri.position.set(bx, by - 0.26, 0); tri.rotation.set(0, 0, Math.PI); bunt.add(tri);
      box(bunt, M.ink, 0.95, 0.025, 0.025, bx, by + 0.01, 0);
    }

    // ---- planters with sunflowers ----
    [[3.4, -8.2], [-8.8, -7.6]].forEach(function (p, pi) {
      var g = pop(group(root, p[0], 0, p[1]));
      box(g, M.wood, 2.0, 0.5, 0.7, 0, 0.25, 0); box(g, mat('#3a2a24'), 1.8, 0.06, 0.5, 0, 0.52, 0);
      for (var f = 0; f < 5; f++) {
        var h = 0.9 + R() * 0.7, fx2 = -0.8 + f * 0.4;
        box(g, M.leaf, 0.04, h, 0.04, fx2, 0.5 + h / 2, 0);
        ball(g, M.lemon, 0.16, fx2, 0.55 + h, 0.02, 1, 1, 0.45); ball(g, M.egg, 0.07, fx2, 0.55 + h, 0.1);
      }
    });

    // ---- the caterpillar: the app's mascot, a row of overlapping pigment capsules ----
    var cat = group(root, 4.9, 0, -2.2, -0.45); cat.scale.setScalar(0.7); pop(cat);
    var segs = [[-1.9, 0.18, 0], [-1.3, 0.5, 1], [-0.65, 0.72, 2], [0.0, 0.72, 3], [0.65, 0.5, 0], [1.2, 0.2, 1]];
    segs.forEach(function (s, i) {
      var b = ball(cat, mat(HUE[s[2]]), 0.42, s[0], s[1] + 0.42, 0, 1.15, 1, 1);
      st.worm.push({ m: b, y: s[1] + 0.42, ph: i * 0.8 });
    });
    var head = ball(cat, M.ink, 0.46, 1.75, 0.62, 0); st.head = head; st.headY = 0.62;
    ball(cat, M.cream, 0.1, 2.12, 0.72, 0.18); ball(cat, M.cream, 0.1, 2.12, 0.72, -0.18);
    [-0.16, 0.16].forEach(function (z) { box(cat, mat('#914e56'), 0.04, 0.5, 0.04, 1.8, 1.1, z); ball(cat, M.plum, 0.09, 1.8, 1.4, z); });

    // ---- lights ----
    var hemi = new THREE.HemisphereLight(lin('#ffdfc4'), lin('#3a2330'), 0.5); root.add(hemi);
    var key = new THREE.DirectionalLight(lin('#ffd9b0'), 0.75); key.position.set(-4, 9, 7); root.add(key);
    var warm1 = new THREE.PointLight(lin('#ffc27a'), 1.3, 11, 2); warm1.position.set(-8.2, 5.2, -4.8); root.add(warm1);
    var warm2 = new THREE.PointLight(lin('#ffc27a'), 1.2, 11, 2); warm2.position.set(8.2, 5.2, -4.8); root.add(warm2);
    var boardL = new THREE.PointLight(lin('#fff0d0'), 0.9, 9, 2); boardL.position.set(0, 4.5, BZ + 3); root.add(boardL);
    st.lights = [{ l: hemi, b: 0.5 }, { l: key, b: 0.75 }, { l: warm1, b: 1.3 }, { l: warm2, b: 1.2 }, { l: boardL, b: 0.9 }];

    st.pops.forEach(function (p) { p.g.scale.setScalar(0.0001); });
    st.apply = function () { apply(st); };
    return st;
  }

  function apply(st) {
    var k = st.k, off = st.off;
    st.pops.forEach(function (p) {
      var d0 = Math.min(0.55, p.d / 22), e = backOut(seg(k, d0, d0 + 0.45));
      var s = Math.max(0.0001, e * (1 - seg(off, 0, 0.9)));
      p.g.scale.set(p.s.x * s, p.s.y * s, p.s.z * s);
    });
    var on = seg(k, 0.2, 0.7) * (1 - off);
    st.lights.forEach(function (L) { L.l.intensity = L.b * (0.15 + 0.85 * on); });
  }

  HeroStage.registerScene('noticeboard', {
    skins: ['community'],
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
      if (!calm) {
        st.lamps.forEach(function (L) { L.g.rotation.z = Math.sin(t * 0.6 + L.ph) * 0.006; });
        st.worm.forEach(function (w) { w.m.position.y = w.y + Math.sin(t * 1.8 - w.ph) * 0.07; });
      }
      // move: the flyers on the board light up in turn ("found"), then the caterpillar rears its head
      var mk = st.moveT >= 0 ? t - st.moveT : -1, lit = mk < 0 ? -1 : Math.min(st.flyers.length, Math.floor(mk / 0.22));
      if (st.move === 0 && mk > 3.4) lit = -1, st.moveT = -1;
      if (lit !== st.flyState) {
        st.flyState = lit;
        st.flyers.forEach(function (f) {
          var on = lit >= 0 && f.i < lit;
          f.hm.emissiveIntensity = on ? 1.1 : 0; f.fm.emissive.copy(on ? f.hue : new THREE.Color(0)); f.fm.emissiveIntensity = on ? 0.22 : 0;
          f.hm.emissive.copy(f.hue);
        });
      }
      st.head.position.y = st.headY + (mk > 0 && mk < 3.4 ? Math.max(0, Math.sin(Math.min(1, (mk - 0.6) / 2.4) * Math.PI)) * 0.55 : 0);
      apply(st);
    },
    onMove: function (phase, ctx, st) {
      if (phase === 'start') { st.move = 1; st.moveT = st.t + 0.9; }
      else { st.move = 0; }
    },
    look: {
      background: ['#2b1d2e', '#6a4558'],
      fog: { color: '#3a2536', near: 13, far: 40 },
      exposure: 0.95,
      rim: 0.8
    }
  });
})();
