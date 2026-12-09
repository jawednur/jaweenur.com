/*
 * scenes/rooftop.js - pinkytoe ("Courier": The Pinky Toe, powered by PISCOC).
 * A night city rooftop: tar roof with a parapet, water tower, vents, a strand of warm string
 * lights on posts that sway, a layered skyline with twinkling windows and, across a small gap, a
 * second lower rooftop where a pink twin bot (The Pinky Toe, the website) designs the site on a big
 * holo browser page, wired to the PISCOC bot's backpack dish by a glowing cable (the CMS link).
 * anime.js (via ctx.animate) builds it in: roof rises, far roof slides in, props pop with a stagger,
 * bulbs switch on one by one. Idle: the twin drags blocks (header, hero, article cards) from its
 * stylus into place, rearranges cards, steps back to admire; when the PISCOC bot's idle publishes
 * (ctx.robot.count('publish')) a pulse runs down the cable and a card fills with a fresh headline.
 * Duo beats: wave/thumbs-up, test pulse "Connected" + nods, happy dance when a card fills.
 * Hooks for the signature move ("Send the issue"): state.site = { portHome, centerHome, normalHome,
 * twinHome (WORLD, at rest), cablePoint(u), moveBegin(), packet(k), publish(k), live(k), moveEnd() }.
 */
(function () {
  'use strict';
  if (!window.HeroStage || !window.THREE) return;
  var THREE = window.THREE;
  function lin(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
  function V3(x, y, z) { return new THREE.Vector3(x, y, z); }
  function hash(i, j) { var h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return h - Math.floor(h); }
  function anim(ctx, targets, to, o) {
    if (ctx.animate) return ctx.animate(targets, to, o);
    (Array.isArray(targets) ? targets : [targets]).forEach(function (t, i) {
      setTimeout(function () { ctx.tween(t, to, o.dur * 1000, o.ease).then(i === 0 && o.onDone ? o.onDone : null); }, ((o.delay || 0) + i * (o.stagger || 0)) * 1000);
    });
  }
  function std(hex, o) {
    o = o || {};
    var m = new THREE.MeshStandardMaterial({ color: lin(hex), roughness: o.rough != null ? o.rough : 0.9, metalness: o.metal || 0, flatShading: true });
    if (o.map) m.map = o.map;
    if (o.emissive) { m.emissive = lin(o.emissive); m.emissiveIntensity = o.ei != null ? o.ei : 1; }
    if (o.double) m.side = THREE.DoubleSide;
    return m;
  }
  function basic(hex, o) {
    o = o || {};
    var m = new THREE.MeshBasicMaterial({ color: lin(hex), toneMapped: false });
    if (o.map) m.map = o.map;
    if (o.opacity != null) { m.transparent = true; m.opacity = o.opacity; }
    return m;
  }
  function box(parent, w, h, d, mat, x, y, z, ry) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x || 0, y || 0, z || 0); if (ry) m.rotation.y = ry;
    parent.add(m); return m;
  }
  function canvasTex(w, h, draw) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    t.userData.redraw = function (a) { draw(c.getContext('2d'), w, h, a); t.needsUpdate = true; };
    t.userData.redraw();
    return t;
  }
  function glowTex() {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.3, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }

  // layout (world; robot at the origin, roof top y = 0)
  var GAP_X = 1.05, FAR_X = 1.7, FAR_Y = -0.45;

  function build(ctx) {
    var low = ctx.quality === 'low';
    var st = { rise: 0, far: 0, sky: 0, t: 0, props: [], bulbs: [], spans: [], twk: 0 };
    var root = ctx.root;
    var G = st.glow = glowTex();

    // ---------- lights (scene only) ----------
    var hemi = new THREE.HemisphereLight(lin('#7b78b8'), lin('#2a1830'), 0.75); root.add(hemi);
    var moon = new THREE.DirectionalLight(lin('#b4c0ff'), 0.55); moon.position.set(-4, 8, 5); root.add(moon);
    var warm = new THREE.PointLight(lin('#ffb46b'), 0, 8, 2); warm.position.set(-1.8, 2.0, -2.6); root.add(warm);
    var pinkL = new THREE.PointLight(lin('#ff6fae'), 0, 4.5, 2); pinkL.position.set(3.2, FAR_Y + 1.4, -1.9); root.add(pinkL);
    st.warm = warm; st.pinkL = pinkL;

    // ---------- skyline (static backdrop) ----------
    var sky = new THREE.Group(); root.add(sky); st.skyG = sky;
    var bGeo = new THREE.BoxGeometry(1, 1, 1); bGeo.translate(0, 0.5, 0);
    var layers = [{ z: -13, n: low ? 14 : 22, col: '#1d1a29', h: [3, 9] }, { z: -22, n: low ? 14 : 24, col: '#252038', h: [5, 15] }];
    var winPos = [];
    layers.forEach(function (L, li) {
      var im = new THREE.InstancedMesh(bGeo, std(L.col, { rough: 1 }), L.n), M = new THREE.Matrix4(), x = -24;
      for (var i = 0; i < L.n; i++) {
        var w = 1.6 + hash(i, li) * 2.8, h = L.h[0] + hash(li, i * 3) * (L.h[1] - L.h[0]), d = 2 + hash(i, 9) * 2;
        if (Math.abs(x + w / 2) < 3.5 && li === 0) h *= 0.55;            // keep it low right behind him
        var zz = L.z - hash(i, li + 4) * 3;
        M.compose(V3(x + w / 2, -10, zz), new THREE.Quaternion(), V3(w, h + 10, d)); im.setMatrixAt(i, M);
        var cols = Math.max(1, Math.floor(w / 0.55)), rows = Math.max(1, Math.floor(h / 0.8));
        for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
          if (hash(i * 31 + r, c + li * 7) > (li ? 0.22 : 0.3)) continue;
          winPos.push([x + (c + 0.5) * w / cols, h - 0.5 - r * 0.8, zz + d / 2 + 0.02, li]);
        }
        x += w + 0.15 + hash(i, 2) * 0.6;
      }
      sky.add(im);
    });
    if (low) winPos = winPos.filter(function (p, i) { return i % 2 === 0; });
    var wGeo = new THREE.PlaneGeometry(0.26, 0.36);
    var wins = new THREE.InstancedMesh(wGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), Math.max(1, winPos.length));
    var WC = [lin('#ffcf8a').multiplyScalar(0.75), lin('#ff9fcb').multiplyScalar(0.7), lin('#9fb8ff').multiplyScalar(0.55), lin('#ffe2b0').multiplyScalar(0.65)];
    var Mw = new THREE.Matrix4();
    winPos.forEach(function (p, i) {
      Mw.makeTranslation(p[0], p[1], p[2]); wins.setMatrixAt(i, Mw);
      wins.setColorAt(i, WC[Math.floor(hash(i, 5) * 4)].clone().multiplyScalar(p[3] ? 0.7 : 1));
    });
    sky.add(wins); st.wins = wins; st.winBase = winPos.map(function (p, i) { return WC[Math.floor(hash(i, 5) * 4)].clone().multiplyScalar(p[3] ? 0.7 : 1); });
    var moonM = new THREE.Mesh(new THREE.CircleGeometry(1.1, 24), basic('#fff0e0')); moonM.position.set(-10, 10, -27); moonM.material.fog = false; sky.add(moonM);
    var moonG = new THREE.Sprite(new THREE.SpriteMaterial({ map: G, color: lin('#ffd9c8'), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    moonG.scale.setScalar(6); moonG.position.copy(moonM.position); sky.add(moonG);

    // ---------- main roof ----------
    var main = new THREE.Group(); root.add(main); st.mainG = main;
    var tarTex = canvasTex(128, 128, function (g, w, h) {
      g.fillStyle = '#2b2a33'; g.fillRect(0, 0, w, h);
      for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#2e2c36' : '#28272f'; g.fillRect(i * 32 + 1, j * 32 + 1, 30, 30); }
      g.fillStyle = '#35333e'; for (var k = 0; k < 4; k++) g.fillRect(0, k * 32, w, 2);
    });
    tarTex.wrapS = tarTex.wrapT = THREE.RepeatWrapping; tarTex.repeat.set(5, 4);
    var slab = box(main, 11.05, 8, 7.6, std('#ffffff', { map: tarTex }), -4.475, -4, -0.3);
    var wallM = std('#2c2834'), trimM = std('#4a4554'), parM = std('#36323f');
    box(main, 0.16, 0.12, 7.6, trimM, GAP_X - 0.02, 0.03, -0.3);                           // cornice on the gap edge
    box(main, 11.05, 0.55, 0.22, parM, -4.475, 0.27, -4.0);                               // back parapet
    box(main, 0.22, 0.4, 3.0, parM, GAP_X - 0.1, 0.2, -2.6);                              // gap-side parapet (back part only)
    // a few warm windows down the gap wall
    var gwin = basic('#ffcf8a', {}); gwin.color.multiplyScalar(0.55);
    for (var gw = 0; gw < 6; gw++) { var wm = box(main, 0.02, 0.32, 0.24, gwin, GAP_X + 0.01, -0.9 - (gw % 3) * 1.1, -3 + Math.floor(gw / 3) * 2.2 + hash(gw, 1) * 0.6); }

    // props on the main roof (all >= 1.2 from the robot)
    function pop(obj) { obj.userData.pop = 0; obj.scale.setScalar(0.001); st.props.push(obj); return obj; }
    // water tower
    var wt = pop(new THREE.Group()); wt.position.set(-3.4, 0, -2.7); main.add(wt);
    var wood = std('#6b4c3b'), woodD = std('#4a352b'), steel = std('#3a3844');
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) { box(wt, 0.09, 1.05, 0.09, steel, q[0] * 0.42, 0.52, q[1] * 0.42); });
    box(wt, 1.05, 0.06, 1.05, steel, 0, 1.05, 0);
    var tank = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.6, 0.95, 10), wood); tank.position.y = 1.56; wt.add(tank);
    [1.25, 1.85].forEach(function (y) { var b = new THREE.Mesh(new THREE.CylinderGeometry(0.615, 0.615, 0.05, 10), woodD); b.position.y = y; wt.add(b); });
    var cone = new THREE.Mesh(new THREE.ConeGeometry(0.66, 0.45, 10), woodD); cone.position.y = 2.25; wt.add(cone);
    // vents
    var vent = pop(new THREE.Group()); vent.position.set(-1.9, 0, -1.9); main.add(vent);
    box(vent, 0.55, 0.36, 0.42, steel, 0, 0.18, 0); box(vent, 0.6, 0.05, 0.47, trimM, 0, 0.38, 0);
    var turb = pop(new THREE.Group()); turb.position.set(-2.4, 0, 1.4); main.add(turb);
    var tp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.35, 8), steel); tp.position.y = 0.17; turb.add(tp);
    st.turbHead = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 5), std('#5b5868', { metal: 0.3, rough: 0.6 })); st.turbHead.position.y = 0.42; turb.add(st.turbHead);
    var pipe = pop(new THREE.Group()); pipe.position.set(0.35, 0, -2.6); main.add(pipe);
    var pp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 8), steel); pp.position.y = 0.25; pipe.add(pp);
    var pc = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.06, 0.08, 8), trimM); pc.position.y = 0.52; pipe.add(pc);

    // string lights on posts
    var posts = [V3(-4.3, 0, -0.6), V3(-2.3, 0, -3.5), V3(0.75, 0, -3.4), V3(-4.1, 0, 2.0)], PH = 2.25;
    var postM = std('#2a2732');
    posts.forEach(function (p) {
      var g = pop(new THREE.Group()); g.position.copy(p); main.add(g);
      box(g, 0.07, PH, 0.07, postM, 0, PH / 2, 0); box(g, 0.2, 0.04, 0.04, postM, 0, PH - 0.08, 0);
    });
    var wireM = std('#1c1a20'), bulbGeo = new THREE.SphereGeometry(0.04, 6, 4);
    [[0, 1], [1, 2], [0, 3]].forEach(function (pr, si) {
      var a = posts[pr[0]].clone().setY(PH - 0.08), b = posts[pr[1]].clone().setY(PH - 0.08), len = a.distanceTo(b), sag = 0.18 + len * 0.06;
      var span = new THREE.Group(); span.position.copy(a); main.add(span);
      var pts = [];
      for (var i = 0; i <= 16; i++) { var u = i / 16; pts.push(b.clone().sub(a).multiplyScalar(u).add(V3(0, -sag * 4 * u * (1 - u), 0))); }
      var wire = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.008, 4, false), wireM); span.add(wire);
      var nb = Math.max(3, Math.round(len / 0.32));
      for (var j = 1; j < nb; j++) {
        var u2 = j / nb, bp = b.clone().sub(a).multiplyScalar(u2).add(V3(0, -sag * 4 * u2 * (1 - u2) - 0.05, 0));
        var bm = new THREE.Mesh(bulbGeo, new THREE.MeshBasicMaterial({ color: lin('#3b302a'), toneMapped: false }));
        bm.position.copy(bp); span.add(bm);
        var gs = new THREE.Sprite(new THREE.SpriteMaterial({ map: G, color: lin('#ffb46b'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
        gs.scale.setScalar(0.32); gs.position.copy(bp); span.add(gs);
        st.bulbs.push({ m: bm, g: gs, on: 0, ph: hash(si, j) * 6.28 });
      }
      st.spans.push({ g: span, axis: b.clone().sub(a).normalize(), ph: si * 1.7 });
    });

    // ---------- far roof (across the gap, lower) ----------
    var far = new THREE.Group(); root.add(far); st.farG = far;
    box(far, 8, 8, 9, std('#ffffff', { map: tarTex }), FAR_X + 4, FAR_Y - 4, -5.1);
    box(far, 8, 0.4, 0.2, parM, FAR_X + 4, FAR_Y + 0.2, -9.5);
    box(far, 8, 0.12, 0.14, trimM, FAR_X + 4, FAR_Y + 0.06, -0.62);                    // front rail
    box(far, 0.12, 0.12, 9, trimM, FAR_X + 0.06, FAR_Y + 0.06, -5.1);
    for (var fw = 0; fw < 8; fw++) box(far, 0.32, 0.4, 0.02, gwin, FAR_X + 0.8 + (fw % 4) * 1.6, FAR_Y - 1.0 - Math.floor(fw / 4) * 1.3, -0.6 + 0.01);

    // ---------- the site: a big holo browser window on the far roof (The Pinky Toe, wired to PISCOC) ----------
    st.lay = { s: null, want: 0, key: null, L: null };
    var site = buildSite(ctx, st, far, G);
    st.siteS = site; st.site = site.api;
    // the tractor beam from the twin's stylus to the block it is dragging (thin tube + a grab spark)
    var beam = new THREE.Group(); beam.visible = false; root.add(beam); st.beam = beam;
    beam.core = dynTube(16, 4, 0.007, new THREE.MeshBasicMaterial({ color: lin('#c9fbff'), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    beam.halo = dynTube(16, 5, 0.028, new THREE.MeshBasicMaterial({ color: lin('#5fd8ff'), transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    beam.add(beam.halo); beam.add(beam.core);
    beam.spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: G, color: lin('#a8f6ff'), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    beam.spark.scale.setScalar(0.3); beam.add(beam.spark);
    beam.traverse(function (o) { o.frustumCulled = false; o.renderOrder = 6; });
    beam.pts = []; for (var bi = 0; bi <= 16; bi++) beam.pts.push(V3());

    // ---------- the second bot: a pink twin (The Pinky Toe) designing the site with a holo stylus ----------
    st.twin = null; st.twinQ = [];
    if (ctx.modelUrl && THREE.GLTFLoader) {
      try {
        new THREE.GLTFLoader().load(ctx.modelUrl, function (gltf) {
          if (st.gone) return;
          var m = gltf.scene;
          m.traverse(function (o) {
            if (!o.isMesh) return;
            o.frustumCulled = false;
            (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (mt) {
              if (mt.userData.twinDone) return; mt.userData.twinDone = true;
              var hex = mt.name === 'Main' ? '#ff86bb' : mt.name === 'Grey' ? '#fbf4f1' : '#3a2433';
              mt.color.set(hex).convertSRGBToLinear();
              if (mt.emissive) { mt.emissive.set(hex).convertSRGBToLinear(); mt.emissiveIntensity = mt.name === 'Black' ? 0.05 : 0.32; }
              mt.flatShading = true; mt.needsUpdate = true;
            });
          });
          m.updateMatrixWorld(true);
          var bx = new THREE.Box3().setFromObject(m), sz = bx.getSize(new THREE.Vector3());
          m.scale.multiplyScalar(2 / sz.y); m.updateMatrixWorld(true); bx.setFromObject(m);
          var c = bx.getCenter(new THREE.Vector3());
          m.position.x -= c.x; m.position.z -= c.z; m.position.y -= bx.min.y;
          var holder = new THREE.Group(); holder.add(m);
          var mixer = new THREE.AnimationMixer(m), acts = {};
          gltf.animations.forEach(function (cl) { acts[cl.name] = mixer.clipAction(cl); });
          var tw = { holder: holder, model: m, mixer: mixer, acts: acts, cur: null, bones: {}, base: {}, yaw: null };
          ['Head_1', 'Torso_1', 'UpperArmR', 'LowerArmR', 'Palm2R'].forEach(function (n) { tw.bones[n] = m.getObjectByName(n); });
          tw.play = function (name, ts) {
            var a = acts[name]; if (!a) return;
            var loop = name === 'Idle' || name === 'Dance' || name === 'Walking';
            if (tw.cur === a && loop) { a.timeScale = ts != null ? ts : 1; return; }
            a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1); a.clampWhenFinished = true;
            a.timeScale = ts != null ? ts : 1;
            if (tw.cur && tw.cur !== a) a.crossFadeFrom(tw.cur, 0.3, false);
            a.play(); tw.cur = a; tw.clip = name;
          };
          mixer.addEventListener('finished', function () { tw.play('Idle'); });
          tw.play('Idle'); mixer.update(0); holder.updateMatrixWorld(true);
          // a holo stylus in the right mitten: measured grip slot (Idle frame 0), parented to Palm2R
          try { gripStylus(tw, st); } catch (e) { tw.tip = null; }
          far.add(holder); st.twin = tw;
          placeTwin(st, 0);
        });
      } catch (e) { /* the twin is optional */ }
    }
    st.duo = { next: 9, kind: 0, pending: -1, danceArmed: false, nodAt: 0 };
    st.des = { q: [], n: 0, cur: null, pause: 0, aimW: 0, headW: 0, aim: V3(2.6, 1, -3), head: V3(), back: 0, face: 'page', beamK: 0 };
    // stair hut with a lamp
    var hut = pop(new THREE.Group()); hut.position.set(6.4, FAR_Y, -5.2); far.add(hut);
    box(hut, 1.8, 1.5, 1.6, wallM, 0, 0.75, 0); box(hut, 2.0, 0.1, 1.8, trimM, 0, 1.55, 0);
    box(hut, 0.6, 1.05, 0.04, std('#4b3d52'), -0.3, 0.53, 0.81);
    box(hut, 0.16, 0.1, 0.1, basic('#ffcf8a'), -0.3, 1.2, 0.86);
    var hutG = new THREE.Sprite(new THREE.SpriteMaterial({ map: G, color: lin('#ffb46b'), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    hutG.scale.setScalar(0.9); hutG.position.set(-0.3, 1.2, 0.95); hut.add(hutG);
    var ac = pop(new THREE.Group()); ac.position.set(5.9, FAR_Y, -2.1); far.add(ac);
    box(ac, 0.8, 0.5, 0.6, std('#5b5868'), 0, 0.25, 0);
    var fan = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 10), std('#2a2732')); fan.position.set(0, 0.51, 0); ac.add(fan);
    var ant = pop(new THREE.Group()); ant.position.set(7.6, FAR_Y, -7.6); far.add(ant);
    box(ant, 0.05, 2.4, 0.05, steel, 0, 1.2, 0); box(ant, 0.6, 0.03, 0.03, steel, 0, 2.0, 0); box(ant, 0.4, 0.03, 0.03, steel, 0, 2.3, 0);
    st.antTip = box(ant, 0.07, 0.07, 0.07, basic('#ff3d6e'), 0, 2.42, 0);

    st.apply = function () {
      main.position.y = -1.8 * (1 - st.rise);
      far.position.set(4.5 * (1 - st.far), -1.2 * (1 - st.far), 0);
      sky.position.y = -8 * (1 - st.sky);
      st.props.forEach(function (p) { p.scale.setScalar(Math.max(0.001, p.userData.pop)); });
      var lit = 0;
      st.bulbs.forEach(function (b) {
        var k = b.on; lit += k;
        b.m.material.color.setRGB(0.22 + 0.78 * k, 0.17 + 0.38 * k, 0.15 + 0.04 * k);
        b.g.material.opacity = 0.42 * k * (b.fl || 1);
      });
      warm.intensity = 2.2 * lit / Math.max(1, st.bulbs.length);
      pinkL.intensity = 1.4 * st.far;
    };
    st.apply();
    return st;
  }

  // =====================================================================================
  // The site page. Page-local frame: x right, y up, +z out of the page toward the viewer.
  // Blocks (header, hero, 4 article cards) are planes cut from two CanvasTexture atlases; they
  // are dragged in from the twin's stylus and spring into their slots. A cable (dynamic tube +
  // flowing data bits + pulses) runs from the PISCOC bot's dish (ctx.robot.anchor('dishTip'))
  // over the gap into a port on the page's top-left corner.
  // =====================================================================================
  var PAGE_W = 2.1, PAGE_H = 1.45;
  // [x, y, z, yaw, scale] of the page centre; twin [x, z]. wide = desktop, narrow = tall phones
  var LAY = {
    wide:   { page: [4.4, 1.1, -3.3, -0.32, 1.05], twin: [2.3, -2.85] },
    narrow: { page: [2.4, 2.95, -5.9, -0.2, 0.8], twin: [2.35, -3.95] }
  };
  var SLOT = {
    chrome: [0, 0.645, PAGE_W - 0.08, 0.11],
    header: [0, 0.475, PAGE_W - 0.16, 0.16],
    hero:   [0, 0.13, PAGE_W - 0.16, 0.42],
    card:   function (i) { return [-0.72 + i * 0.48, -0.39, 0.44, 0.5]; }
  };
  // atlas regions (px, 512 x 512 canvases)
  var RA = { chrome: [0, 0, 512, 28], header: [0, 28, 512, 40], hero: [[0, 68, 512, 112], [0, 180, 512, 112]],
             connected: [0, 296, 232, 44], live: [240, 296, 112, 44], ghost: [360, 296, 96, 64] };
  function RC(v) { return [(v % 4) * 128, Math.floor(v / 4) * 160, 128, 160]; }    // card variant v (0..11)
  var CARD_INK = [['#ff7ab4', '#ffd84a'], ['#8fb3ff', '#ff9fcb'], ['#ffb46b', '#7a3a5c'], ['#5fe0b0', '#3a2a5c'],
                  ['#ff5f7a', '#fff1f7'], ['#c58bff', '#ffd6ea'], ['#ffd84a', '#ff5fa2'], ['#7fe3ff', '#ff7ab4']];
  var HEAD = ['Sock it to me', 'Toe-tally fine', 'Small but loud', 'On our feet', 'Hot off the press', 'Read the room', 'Kick it off', 'Step up'];

  function setUV(geo, r) {
    var uv = geo.attributes.uv, u0 = r[0] / 512, u1 = (r[0] + r[2]) / 512, vt = 1 - r[1] / 512, vb = 1 - (r[1] + r[3]) / 512;
    uv.setXY(0, u0, vt); uv.setXY(1, u1, vt); uv.setXY(2, u0, vb); uv.setXY(3, u1, vb); uv.needsUpdate = true;
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function bars(g, x, y, w, n, col, h) { g.fillStyle = col; for (var i = 0; i < n; i++) { rr(g, x, y + i * (h + 5), w * (i === n - 1 ? 0.6 : 1), h, h / 2); g.fill(); } }
  function drawSite(g) {
    g.clearRect(0, 0, 512, 512);
    // chrome: three dots + URL bar
    g.fillStyle = '#2a1430'; g.fillRect(0, 0, 512, 28);
    ['#ff5f7a', '#ffc24b', '#5fe0a0'].forEach(function (c, i) { g.fillStyle = c; g.beginPath(); g.arc(14 + i * 15, 14, 5, 0, 7); g.fill(); });
    g.fillStyle = '#fff1f7'; rr(g, 66, 5, 300, 18, 9); g.fill();
    g.fillStyle = '#ff5fa2'; g.beginPath(); g.arc(78, 14, 3.5, 0, 7); g.fill();
    g.fillStyle = '#3a2433'; g.font = '600 13px sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText('thepinkytoe.com', 88, 15);
    g.fillStyle = '#ff9fcb'; g.fillRect(470, 9, 18, 3); g.fillRect(470, 14, 18, 3); g.fillRect(470, 19, 18, 3);
    // header: wordmark + nav
    g.fillStyle = '#fff1f7'; g.fillRect(0, 28, 512, 40);
    g.fillStyle = '#ff5fa2'; g.beginPath(); g.arc(20, 48, 8, 0, 7); g.fill();
    g.fillStyle = '#3a2433'; g.font = 'italic 900 22px Georgia, serif'; g.fillText('The Pinky Toe', 34, 49);
    g.font = '600 12px sans-serif'; g.fillStyle = '#7a3a5c';
    ['Issues', 'Essays', 'Comics', 'About'].forEach(function (s, i) { g.fillText(s, 268 + i * 58, 49); });
    g.fillStyle = '#ff5fa2'; g.fillRect(268, 58, 38, 2);
    // two hero variants (the current issue / the new one the move publishes)
    [['#ff7ab4', '#ffd84a', '#7a3a5c', 'Issue 41', 'Walk it back'], ['#ffb46b', '#ff5fa2', '#3a2433', 'Issue 42', 'Put your foot down']].forEach(function (h, i) {
      var y = 68 + i * 112;
      g.fillStyle = '#fbe3ee'; g.fillRect(0, y, 512, 112);
      var grd = g.createLinearGradient(8, y + 8, 260, y + 104); grd.addColorStop(0, h[0]); grd.addColorStop(1, h[1]);
      g.fillStyle = grd; rr(g, 8, y + 8, 262, 96, 8); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.arc(90, y + 60, 30, 0, 7); g.fill();
      g.fillStyle = h[2]; g.globalAlpha = 0.55; g.beginPath(); g.ellipse(190, y + 76, 52, 22, -0.3, 0, 7); g.fill(); g.globalAlpha = 1;
      g.fillStyle = '#ff5fa2'; g.font = '800 12px sans-serif'; g.fillText(h[3].toUpperCase(), 284, y + 20);
      g.fillStyle = '#2a1430'; g.font = '900 25px Georgia, serif'; g.fillText(h[4], 284, y + 46);
      bars(g, 284, y + 64, 200, 3, '#c79ab3', 7);
    });
    // badges + ghost block
    g.fillStyle = '#0f2a2a'; rr(g, 2, 298, 228, 40, 20); g.fill(); g.strokeStyle = '#5fe0c8'; g.lineWidth = 3; rr(g, 2, 298, 228, 40, 20); g.stroke();
    g.fillStyle = '#5fe0c8'; g.beginPath(); g.arc(24, 318, 7, 0, 7); g.fill();
    g.font = '800 20px sans-serif'; g.fillText('Connected', 40, 319);
    g.fillStyle = '#ff2f6e'; rr(g, 242, 298, 108, 40, 20); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(262, 318, 6, 0, 7); g.fill(); g.font = '900 20px sans-serif'; g.fillText('LIVE', 274, 319);
  }
  function drawCards(g) {
    g.clearRect(0, 0, 512, 512);
    for (var v = 0; v < 12; v++) {
      var r = RC(v), x = r[0], y = r[1], ink = CARD_INK[v % 8], fresh = v >= 4 && v < 8, issue = v >= 8;
      g.fillStyle = '#fff6fa'; g.fillRect(x + 3, y + 3, 122, 154);
      if (issue) {
        var grd = g.createLinearGradient(x, y, x + 128, y + 90); grd.addColorStop(0, v % 2 ? '#ffb46b' : '#ff7ab4'); grd.addColorStop(1, v % 2 ? '#ff5fa2' : '#ffd84a');
        g.fillStyle = grd;
      } else g.fillStyle = ink[0];
      g.fillRect(x + 9, y + 9, 110, 72);
      g.fillStyle = issue ? 'rgba(255,255,255,0.6)' : ink[1];
      if (v % 3 === 0) { g.beginPath(); g.arc(x + 64, y + 46, 20, 0, 7); g.fill(); }
      else if (v % 3 === 1) { g.beginPath(); g.moveTo(x + 30, y + 72); g.lineTo(x + 64, y + 24); g.lineTo(x + 98, y + 72); g.fill(); }
      else { rr(g, x + 34, y + 30, 60, 34, 10); g.fill(); }
      g.fillStyle = '#2a1430'; g.font = '800 13px Georgia, serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillText(issue ? (v === 8 ? 'Issue 41' : 'Issue 42') : HEAD[v % 8], x + 10, y + 101);
      bars(g, x + 10, y + 110, 104, 3, '#d9b3c6', 6);
      if (fresh) { g.fillStyle = '#ff2f6e'; rr(g, x + 78, y + 13, 38, 16, 8); g.fill(); g.fillStyle = '#fff'; g.font = '900 11px sans-serif'; g.fillText('NEW', x + 84, y + 25); }
    }
  }

  function buildSite(ctx, st, far, G) {
    var THREE_ = THREE, low = ctx.quality === 'low';
    var tA = (function () { var c = document.createElement('canvas'); c.width = c.height = 512; drawSite(c.getContext('2d')); var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; })();
    var tC = (function () { var c = document.createElement('canvas'); c.width = c.height = 512; drawCards(c.getContext('2d')); var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; })();
    var S = { root: new THREE.Group(), blocks: [], cards: [], heroV: 0, fillN: 0, pulses: [], fx: [] };
    var page = S.root; far.add(page);
    var inner = new THREE.Group(); page.add(inner); S.inner = inner;          // scales in on enter / flickers
    function pmat(map, o) {
      o = o || {};
      var m = new THREE.MeshBasicMaterial({ map: map, transparent: true, opacity: o.opacity != null ? o.opacity : 1, depthWrite: false, toneMapped: false,
        blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide });
      if (o.col) m.color.set(o.col).convertSRGBToLinear();
      return m;
    }
    function plane(w, h, mat, x, y, z, parent, region) {
      var g = new THREE.PlaneGeometry(w, h); if (region) setUV(g, region);
      var m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.frustumCulled = false; (parent || inner).add(m); return m;
    }
    // back panel + glowing pink frame
    var back = plane(PAGE_W, PAGE_H, pmat(null, { col: '#160b1c', opacity: 0.78 }), 0, 0, -0.01); back.renderOrder = 1;
    var glowBack = plane(PAGE_W + 0.5, PAGE_H + 0.5, pmat(G, { col: '#ff5fa2', opacity: 0.22, add: true }), 0, 0, -0.03); glowBack.renderOrder = 0;
    var frameM = new THREE.MeshBasicMaterial({ color: lin('#ff7ab4'), toneMapped: false, transparent: true });
    var fr = new THREE.Group(); inner.add(fr);
    [[0, PAGE_H / 2, PAGE_W + 0.04, 0.035], [0, -PAGE_H / 2, PAGE_W + 0.04, 0.035], [-PAGE_W / 2, 0, 0.035, PAGE_H], [PAGE_W / 2, 0, 0.035, PAGE_H]].forEach(function (f) {
      var b = new THREE.Mesh(new THREE.BoxGeometry(f[2], f[3], 0.03), frameM); b.position.set(f[0], f[1], 0); b.frustumCulled = false; fr.add(b);
    });
    S.frameM = frameM;
    var chrome = plane(SLOT.chrome[2], SLOT.chrome[3], pmat(tA), SLOT.chrome[0], SLOT.chrome[1], 0.005, inner, RA.chrome); chrome.renderOrder = 2;
    // ghost slots (dashed outlines) show where the blocks go while the page is being laid out
    var ghostM = new THREE.LineDashedMaterial({ color: lin('#ff9fcb'), dashSize: 0.05, gapSize: 0.035, transparent: true, opacity: 0.0, toneMapped: false, depthWrite: false });
    function ghost(s) {
      var x0 = -s[2] / 2, x1 = s[2] / 2, y0 = -s[3] / 2, y1 = s[3] / 2;
      var g = new THREE.BufferGeometry().setFromPoints([V3(x0, y0, 0), V3(x1, y0, 0), V3(x1, y1, 0), V3(x0, y1, 0), V3(x0, y0, 0)]);
      var l = new THREE.Line(g, ghostM); l.computeLineDistances(); l.position.set(s[0], s[1], 0.003); l.frustumCulled = false; inner.add(l); return l;
    }
    S.ghostM = ghostM;
    // blocks: header, hero, then 4 cards (cards keep their own slot index so they can be rearranged)
    function block(kind, w, h, map, region, slotFn) {
      var mat = pmat(map); mat.opacity = 0;
      var grp = new THREE.Group(); inner.add(grp);
      var m = plane(w, h, mat, 0, 0, 0, grp, region); m.renderOrder = 3;
      var glow = plane(w + 0.12, h + 0.12, pmat(G, { col: '#ffb3d6', opacity: 0, add: true }), 0, 0, -0.004, grp); glow.renderOrder = 2;
      var b = { kind: kind, grp: grp, m: m, mat: mat, glow: glow, w: w, h: h, on: 0, p: V3(), s: 1, a: 0, anim: null, flash: 0, slotFn: slotFn };
      grp.visible = false;
      S.blocks.push(b); return b;
    }
    S.header = block('header', SLOT.header[2], SLOT.header[3], tA, RA.header, function () { return SLOT.header; });
    S.hero = block('hero', SLOT.hero[2], SLOT.hero[3], tA, RA.hero[0], function () { return SLOT.hero; });
    for (var i = 0; i < 4; i++) (function (i) {
      var s0 = SLOT.card(i), b = block('card', s0[2], s0[3], tC, RC(i), null);
      b.slot = i; b.v = i; b.slotFn = function () { return SLOT.card(b.slot); };
      S.cards.push(b);
    })(i);
    ghost(SLOT.header); ghost(SLOT.hero); for (var gi = 0; gi < 4; gi++) ghost(SLOT.card(gi));
    // shimmer: a soft bright band that sweeps across a card when it fills with a fresh headline
    var shim = plane(0.16, 0.6, pmat(G, { col: '#ffffff', opacity: 0, add: true }), 0, 0, 0.012); shim.renderOrder = 5; shim.visible = false; S.shim = shim;
    // badges
    var conn = plane(0.62, 0.118, pmat(tA), 0.55, 0.645, 0.02, inner, RA.connected); conn.renderOrder = 6; conn.visible = false; S.conn = conn;
    var live = plane(0.36, 0.13, pmat(tA), 0.72, 0.29, 0.03, inner, RA.live); live.renderOrder = 6; live.visible = false; S.live = live;
    // port (cable plug) on the top-left corner
    var port = new THREE.Group(); port.position.set(-PAGE_W / 2 - 0.02, PAGE_H / 2 - 0.02, 0.02); page.add(port); S.port = port;
    var pm = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), new THREE.MeshBasicMaterial({ color: lin('#ffe2f0'), toneMapped: false })); port.add(pm);
    var pg = new THREE.Sprite(new THREE.SpriteMaterial({ map: G, color: lin('#ff6fae'), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
    pg.scale.setScalar(0.45); port.add(pg); S.portGlow = pg;
    // sparkles (move) - a few glow sprites
    S.sparks = [];
    for (var k = 0; k < (low ? 8 : 14); k++) {
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: G, color: lin(k % 3 ? '#ffd6ea' : '#ffe9a8'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.visible = false; sp.renderOrder = 7; inner.add(sp);
      var an = k * 2.399, rr2 = 0.55 + (k % 4) * 0.18;
      S.sparks.push({ s: sp, d: V3(Math.cos(an) * rr2, Math.sin(an) * rr2 * 0.55 + 0.15, 0.25 + (k % 3) * 0.12) });
    }

    // ---------- the cable ----------
    var N = 72, RS = 6;
    function tube(rad, mat, colors) {
      var g = new THREE.BufferGeometry(), idx = [];
      for (var i = 0; i < N; i++) for (var j = 0; j < RS; j++) {
        var a = i * RS + j, b = i * RS + (j + 1) % RS, c = a + RS, d = b + RS; idx.push(a, c, b, b, c, d);
      }
      g.setIndex(idx);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * RS * 3), 3).setUsage(THREE.DynamicDrawUsage));
      if (colors) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array((N + 1) * RS * 3), 3).setUsage(THREE.DynamicDrawUsage));
      var m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.userData.r = rad; return m;
    }
    var cab = new THREE.Group(); st.cableG = cab; ctx.root.add(cab);
    var core = tube(0.014, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), true);
    var halo = tube(0.06, new THREE.MeshBasicMaterial({ color: lin('#ff5fa2'), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), false);
    core.renderOrder = 4; halo.renderOrder = 4; cab.add(halo); cab.add(core);
    var nb = low ? 6 : 11;
    var bits = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: lin('#8ff3ff'), transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), nb);
    bits.frustumCulled = false; bits.renderOrder = 5; cab.add(bits);
    var pulseS = [0, 1].map(function () {
      var s = new THREE.Sprite(new THREE.SpriteMaterial({ map: G, color: lin('#ffe2f0'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.visible = false; s.renderOrder = 6; cab.add(s); return s;
    });
    // the packet the signature move publishes: a glowing pink article card riding the cable
    var pk = new THREE.Group(); pk.visible = false; cab.add(pk);
    var pkCard = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.325), pmat(tC)); setUV(pkCard.geometry, RC(9)); pkCard.renderOrder = 7; pkCard.frustumCulled = false; pk.add(pkCard);
    var pkGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: G, color: lin('#ff5fa2'), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    pkGlow.scale.setScalar(0.85); pkGlow.renderOrder = 6; pk.add(pkGlow);
    S.cab = { g: cab, core: core, halo: halo, bits: bits, pulseS: pulseS, pk: pk, pts: [], P0: V3(), P1: V3(), P2: V3(), P3: V3(), ok: false, flow: 0, pkK: -1, side: V3() };
    for (var q = 0; q <= N; q++) S.cab.pts.push(V3());
    S.N = N; S.RS = RS;
    S.tA = tA; S.tC = tC;

    // ---------- API used by the stage's signature move (x.scene.site) ----------
    var api = S.api = {
      // world positions at rest (far roof in place): port, page centre, page normal, page size
      portHome: V3(), centerHome: V3(), normalHome: V3(), size: [PAGE_W, PAGE_H],
      cablePoint: function (u, out) { return bez(S.cab, u, out || V3()); },
      moveBegin: function () { S.moving = true; finishAll(S); },
      packet: function (k) { S.cab.pkK = k; },
      publish: function (k) { publishAt(S, k); },
      live: function (k) { S.liveK = k; },
      moveEnd: function () {
        S.cab.pkK = -1; if (S.pm) publishAt(S, 1); S.pm = null; S.liveK = -1; S.live.visible = false; S.hero.grp.rotation.x = 0;
        S.sparks.forEach(function (p) { p.s.visible = false; });
        S.moving = false;
      }
    };
    return S;
  }
  // dynamic tube along a polyline (n segments, rs sides); fillTube() rewrites the vertices in place
  function dynTube(n, rs, rad, mat) {
    var g = new THREE.BufferGeometry(), idx = [];
    for (var i = 0; i < n; i++) for (var j = 0; j < rs; j++) { var a = i * rs + j, b = i * rs + (j + 1) % rs, c = a + rs, d = b + rs; idx.push(a, c, b, b, c, d); }
    g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n + 1) * rs * 3), 3).setUsage(THREE.DynamicDrawUsage));
    var m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.userData = { n: n, rs: rs, r: rad }; return m;
  }
  var _ft = new THREE.Vector3(), _fn = new THREE.Vector3(), _fs = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _ax = new THREE.Vector3(1, 0, 0);
  function fillTube(m, pts, rk) {
    var n = m.userData.n, rs = m.userData.rs, r = m.userData.r * (rk || 1), arr = m.geometry.attributes.position.array;
    for (var i = 0; i <= n; i++) {
      _ft.subVectors(pts[Math.min(n, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      _fn.crossVectors(_ft, Math.abs(_ft.y) > 0.9 ? _ax : _up).normalize(); _fs.crossVectors(_ft, _fn);
      for (var j = 0; j < rs; j++) {
        var an = j / rs * Math.PI * 2, c = Math.cos(an) * r, sn = Math.sin(an) * r, o = (i * rs + j) * 3, P = pts[i];
        arr[o] = P.x + _fn.x * c + _fs.x * sn; arr[o + 1] = P.y + _fn.y * c + _fs.y * sn; arr[o + 2] = P.z + _fn.z * c + _fs.z * sn;
      }
    }
    m.geometry.attributes.position.needsUpdate = true;
  }
  function bez(C, u, out) {
    var a = 1 - u;
    return out.set(0, 0, 0).addScaledVector(C.P0, a * a * a).addScaledVector(C.P1, 3 * a * a * u).addScaledVector(C.P2, 3 * a * u * u).addScaledVector(C.P3, u * u * u);
  }
  function springE(p) { p = Math.max(0, Math.min(1, p)); return p >= 1 ? 1 : 1 - Math.exp(-5.5 * p) * Math.cos(9 * p); }
  function sm(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
  function bumpK(t, a, b, r) { return Math.min(sm((t - a) / r), sm((b - t) / r)); }

  // ---------- block animation ----------
  // anim: { kind: 'in'|'out'|'swap'|'flip', t: 0, dur, from (page-local), to, onMid }
  function slotPos(b, out) { var s = b.slotFn(); return out.set(s[0], s[1], 0); }
  function startIn(S, b, fromLocal, dur) {
    b.anim = { kind: 'in', t: 0, dur: dur || 0.75, from: fromLocal.clone(), to: slotPos(b, V3()) };
    b.grp.visible = true;
  }
  function startOut(S, b, toLocal, dur) { b.anim = { kind: 'out', t: 0, dur: dur || 0.5, from: b.p.clone(), to: toLocal.clone() }; }
  function startSwap(S, a, b2, dur) {
    var sa = a.slot; a.slot = b2.slot; b2.slot = sa;
    [a, b2].forEach(function (c, i) { c.anim = { kind: 'swap', t: 0, dur: dur || 0.9, from: c.p.clone(), to: slotPos(c, V3()), lift: i ? -1 : 1 }; });
  }
  function startFlip(S, b, onMid, dur) { b.anim = { kind: 'flip', t: 0, dur: dur || 0.6, onMid: onMid, mid: false, from: b.p.clone(), to: b.p.clone() }; }
  function stepBlock(S, b, dt) {
    var A = b.anim;
    if (A) {
      A.t += dt; var p = Math.min(1, A.t / A.dur);
      if (A.kind === 'in') {
        var e = springE(p); b.p.lerpVectors(A.from, A.to, e); b.p.z = 0.25 * (1 - sm(p * 1.6));
        b.s = 0.22 + 0.78 * springE(Math.min(1, p * 1.15)); b.a = Math.min(1, p * 4);
        if (p >= 1) { b.on = 1; b.flash = 1; }
      } else if (A.kind === 'out') {
        var e2 = sm(p); b.p.lerpVectors(A.from, A.to, e2); b.p.z = 0.25 * Math.sin(p * Math.PI);
        b.s = Math.max(0.001, 1 - 0.85 * e2); b.a = 1 - sm((p - 0.5) / 0.5);
        if (p >= 1) { b.on = 0; b.grp.visible = false; }
      } else if (A.kind === 'swap') {
        var e3 = 1 - Math.exp(-6 * p) * Math.cos(7 * p); if (p >= 1) e3 = 1;
        b.p.lerpVectors(A.from, A.to, e3); b.p.z = 0.22 * Math.sin(Math.min(1, p * 1.3) * Math.PI); b.p.y += 0.12 * A.lift * Math.sin(Math.min(1, p * 1.3) * Math.PI);
        b.s = 1 + 0.08 * Math.sin(Math.min(1, p * 1.3) * Math.PI);
        if (p >= 1) b.flash = 0.8;
      } else if (A.kind === 'flip') {
        if (p >= 0.5 && !A.mid) { A.mid = true; if (A.onMid) A.onMid(); }
        b.grp.rotation.x = p < 0.5 ? sm(p * 2) * Math.PI / 2 : -Math.PI / 2 * (1 - springE((p - 0.5) * 2));
        if (p >= 1) { b.grp.rotation.x = 0; b.flash = 1; }
      }
      if (p >= 1) b.anim = null;
    }
    b.flash = Math.max(0, b.flash - dt * 1.8);
    b.grp.position.copy(b.p); b.grp.scale.setScalar(b.s);
    b.mat.opacity = b.a; b.glow.material.opacity = 0.55 * b.flash * b.a;
  }
  function finishAll(S) {
    S.blocks.forEach(function (b) {
      if (b.anim && b.anim.kind === 'flip' && !b.anim.mid && b.anim.onMid) b.anim.onMid();
      b.anim = null; b.grp.rotation.x = 0;
      slotPos(b, b.p); b.s = 1; b.a = 1; b.on = 1; b.grp.visible = true;
    });
  }
  function setCardV(b, v) { b.v = v; setUV(b.m.geometry, RC(v)); }
  // the move: hero flips to the new issue, cards shuffle down one slot, the old hero drops in as a card
  function publishAt(S, k) {
    if (k < 0) return;
    if (!S.pm) {
      finishAll(S);
      var order = S.cards.slice().sort(function (a, b) { return a.slot - b.slot; });
      S.pm = { order: order, flipped: false, dropped: false, oldHero: S.heroV };
    }
    var P = S.pm, hero = S.hero;
    if (P.done) return;
    // hero split-flap flip 0..0.5
    var fk = Math.min(1, k / 0.5);
    if (fk >= 0.5 && !P.flipped) { P.flipped = true; S.heroV = 1 - S.heroV; setUV(hero.m.geometry, RA.hero[S.heroV]); }
    hero.grp.rotation.x = fk < 0.5 ? sm(fk * 2) * Math.PI / 2 : -Math.PI / 2 * (1 - springE((fk - 0.5) * 2));
    if (fk >= 1) hero.grp.rotation.x = 0;
    hero.flash = Math.max(hero.flash, fk > 0.5 ? 1 - (fk - 0.5) : 0);
    // cards slide right 0.15..0.7, the last one slides off; old-hero card pops in at slot 0 from 0.72
    var ck = sm((k - 0.15) / 0.55);
    P.order.forEach(function (c, i) {
      var s0 = SLOT.card(i), s1 = SLOT.card(i + 1);
      if (i < 3) { c.p.set(s0[0] + (s1[0] - s0[0]) * ck, s0[1] - 0.06 * Math.sin(ck * Math.PI), 0.06 * Math.sin(ck * Math.PI)); c.a = 1; c.s = 1; }
      else if (k < 0.72) { c.p.set(s0[0] + 0.5 * ck, s0[1], 0.1 * ck); c.a = 1 - ck; c.s = 1 - 0.3 * ck; }
      else {
        if (!P.dropped) { P.dropped = true; setCardV(c, 8 + P.oldHero); }
        var dk = (k - 0.72) / 0.28, sl = SLOT.card(0);
        c.p.set(sl[0], sl[1] + 0.35 * (1 - springE(dk)), 0.1 * (1 - sm(dk))); c.a = Math.min(1, dk * 3); c.s = 0.6 + 0.4 * springE(dk);
      }
    });
    if (k >= 1 && P.order) {
      P.order.forEach(function (c, i) { c.slot = (i + 1) % 4; slotPos(c, c.p); c.a = 1; c.s = 1; });
      P.order[3].flash = 1;
      if (!P.dropped) { P.dropped = true; setCardV(P.order[3], 8 + P.oldHero); }
      P.order = null; P.done = true;
    }
  }

  // ---------- the twin's stylus: measured grip slot of the right mitten, parented to Palm2R ----------
  function gripStylus(tw, st) {
    var m = tw.model, acc = {}, v = V3();
    m.updateMatrixWorld(true);
    var inv = new THREE.Matrix4().copy(tw.holder.matrixWorld).invert();
    function add(k, p) { if (!acc[k]) acc[k] = [V3(), 0]; acc[k][0].add(p); acc[k][1]++; }
    m.traverse(function (o) {
      if (!o.isSkinnedMesh || !/^HandR/.test(o.name) || !o.boneTransform) return;
      o.skeleton.update();
      var P = o.geometry.attributes.position, SW = o.geometry.attributes.skinWeight, SI = o.geometry.attributes.skinIndex;
      for (var i = 0; i < P.count; i++) {
        var bi = 0, bw = -1;
        for (var k = 0; k < 4; k++) { var w = SW.array[i * 4 + k]; if (w > bw) { bw = w; bi = SI.array[i * 4 + k]; } }
        var bn = o.skeleton.bones[bi].name;
        v.fromBufferAttribute(P, i); o.boneTransform(i, v); v.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        if (/^(Index|Middle|Ring)/.test(bn)) add('fing', v);
        if (/^Index/.test(bn)) add('idx', v);
        if (/^Ring/.test(bn)) add('ring', v);
        if (/^Thumb/.test(bn)) add('thumb', v);
        if (/^Palm/.test(bn)) add('palm', v);
      }
    });
    if (!acc.fing || !acc.thumb || !acc.palm || !acc.idx || !acc.ring) return;
    function c(k) { return acc[k][0].clone().divideScalar(acc[k][1]); }
    var F = c('fing'), T = c('thumb'), Pm = c('palm');
    var f = F.clone().sub(Pm).normalize(), sd = c('idx').sub(c('ring')).normalize();
    var X = f.clone().negate(), Z = new THREE.Vector3().crossVectors(f, sd).normalize();
    if (Z.dot(T.clone().sub(F)) < 0) Z.negate();
    X.sub(Z.clone().multiplyScalar(X.dot(Z))).normalize();
    var Y = new THREE.Vector3().crossVectors(Z, X);
    var q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    var bone = tw.bones.Palm2R; if (!bone) return;
    bone.updateWorldMatrix(true, false);
    var hold = new THREE.Group(); hold.matrixAutoUpdate = false;
    hold.matrix.copy(bone.matrixWorld).invert().multiply(tw.holder.matrixWorld);       // holder space (rest) -> bone local
    var slot = new THREE.Group(); slot.position.copy(F.clone().add(Z.clone().multiplyScalar(0.04))); slot.quaternion.copy(q); hold.add(slot);
    var inner = new THREE.Group(); inner.position.set(-0.06, 0, 0); slot.add(inner);
    // same build as Sketch's stylus (lies in the thumb slot, tip out past the fingertips)
    var pen = new THREE.Group(); pen.position.set(0, 0, 0.025); pen.rotation.set(0, 0, Math.PI / 2); inner.add(pen);
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.4, 8), new THREE.MeshStandardMaterial({ color: lin('#fff1f7'), roughness: 0.5, flatShading: true, emissive: lin('#ff9fcb'), emissiveIntensity: 0.25 }));
    pen.add(body);
    var cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.06, 8), new THREE.MeshStandardMaterial({ color: lin('#ff5fa2'), roughness: 0.5, flatShading: true })); cap.position.y = 0.12; pen.add(cap);
    var tip = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 8), new THREE.MeshBasicMaterial({ color: lin('#8ff3ff'), toneMapped: false })); tip.position.y = -0.235; tip.rotation.x = Math.PI; pen.add(tip);
    var tg = new THREE.Sprite(new THREE.SpriteMaterial({ map: st.glow, color: lin('#8ff3ff'), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
    tg.scale.setScalar(0.22); tg.position.y = -0.28; pen.add(tg);
    hold.traverse(function (o) { o.frustumCulled = false; });
    bone.add(hold);
    tw.tip = tg; tw.tipGlow = tg; tw.pen = pen;
  }

  // ---------- layout (wide <-> narrow) from the home camera ----------
  function layAt(s) {
    var A = LAY.wide, B = LAY.narrow, o = { page: [], twin: [] };
    for (var i = 0; i < 5; i++) o.page[i] = A.page[i] + (B.page[i] - A.page[i]) * s;
    for (var j = 0; j < 2; j++) o.twin[j] = A.twin[j] + (B.twin[j] - A.twin[j]) * s;
    return o;
  }
  function fitLayout(ctx, st) {
    var cam = ctx.camera; if (!cam || !ctx.home) return 0;
    var hv = ctx.home(), hc = st.hcam || (st.hcam = new THREE.PerspectiveCamera());
    hc.copy(cam); hc.position.copy(hv.eye); hc.up.set(0, 1, 0); hc.lookAt(hv.target); hc.updateMatrixWorld(true); hc.updateProjectionMatrix();
    var p = V3();
    for (var s = 0; s <= 1.0001; s += 0.1) {
      var L = layAt(s), ok = true, cy = Math.cos(L.page[3]), sy = Math.sin(L.page[3]), hw = PAGE_W / 2 * L.page[4] + 0.1, hh = PAGE_H / 2 * L.page[4];
      var pts = [[-hw, hh], [hw, hh], [-hw, -hh], [hw, -hh]].map(function (q) { return [L.page[0] + q[0] * cy, L.page[1] + q[1], L.page[2] - q[0] * sy]; });
      pts.push([L.twin[0] - 0.5, FAR_Y + 2.05, L.twin[1]], [L.twin[0] + 0.5, FAR_Y + 2.05, L.twin[1]], [L.twin[0] - 0.5, FAR_Y, L.twin[1]]);
      for (var i = 0; i < pts.length && ok; i++) { p.set(pts[i][0], pts[i][1], pts[i][2]).project(hc); if (Math.abs(p.x) > 0.93 || p.y > 0.97) ok = false; }
      if (ok) return s;
    }
    return 1;
  }
  function applyLayout(st) {
    var S = st.siteS, L = layAt(st.lay.s);
    S.root.position.set(L.page[0], L.page[1], L.page[2]); S.root.rotation.set(0, L.page[3], 0); S.root.scale.setScalar(L.page[4]);
    st.lay.L = L;
    // rest (far roof in place) world anchors for the move's camera
    S.root.updateMatrix();
    var api = S.api;
    api.centerHome.set(L.page[0], L.page[1], L.page[2]);
    api.normalHome.set(Math.sin(L.page[3]), 0, Math.cos(L.page[3]));
    api.portHome.copy(S.port.position).applyMatrix4(S.root.matrix);
    api.scale = L.page[4];
    api.twinHome = V3(L.twin[0], FAR_Y, L.twin[1]);
  }
  // twin placement: home spot + step-back along its facing; yaw eases toward what it attends to
  function placeTwin(st, dt) {
    var tw = st.twin; if (!tw || !st.lay || !st.lay.L) return;
    var L = st.lay.L, des = st.des, S = st.siteS;
    var want;
    var pc = S.root.position;
    if (des.face === 'bot') want = Math.atan2(0 - L.twin[0], 0.3 - L.twin[1]);
    else if (des.face === 'cam') want = Math.atan2(0.9 - L.twin[0], 7 - L.twin[1]) * 0.6 + Math.atan2(pc.x - L.twin[0], pc.z - L.twin[1]) * 0.4;
    else want = Math.atan2(pc.x - 0.25 * S.root.scale.x - L.twin[0], pc.z - L.twin[1]);
    if (tw.yaw == null || !dt) tw.yaw = want;
    var d = want - tw.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    tw.yaw += d * (1 - Math.exp(-3.2 * dt));
    tw.holder.rotation.y = tw.yaw;
    tw.holder.position.set(L.twin[0] - Math.sin(tw.yaw) * des.back, FAR_Y, L.twin[1] - Math.cos(tw.yaw) * des.back);
  }

  // ---------- the twin's design program (the idle loop) ----------
  function program(n) {
    var c = n % 3, q = [];
    if (c === 0) {
      if (n > 0) q.push({ k: 'wipe', dur: 0.9 });
      q.push({ k: 'place', b: 'header', dur: 1.25 }, { k: 'place', b: 'hero', dur: 1.35 });
      for (var i = 0; i < 4; i++) q.push({ k: 'place', b: i, dur: 1.15 });
      q.push({ k: 'admire', dur: 4.2 });
    } else if (c === 1) {
      q.push({ k: 'look', dur: 1.4, at: [0.1, 0.1] }, { k: 'swap', a: 1, b: 2, dur: 1.5 }, { k: 'look', dur: 1.0, at: [-0.5, 0.45] },
             { k: 'tweak', dur: 1.5 }, { k: 'swap', a: 0, b: 3, dur: 1.6 }, { k: 'admire', dur: 4.2 });
    } else {
      q.push({ k: 'lift', b: 3, dur: 0.75 }, { k: 'lift', b: 2, dur: 0.75 }, { k: 'look', dur: 0.9, at: [0.4, -0.4] },
             { k: 'place', b: 2, dur: 1.15 }, { k: 'place', b: 3, dur: 1.15 }, { k: 'swap', a: 1, b: 3, dur: 1.5 }, { k: 'admire', dur: 4.2 });
    }
    return q;
  }
  function cardAtSlot(S, i) { for (var j = 0; j < 4; j++) if (S.cards[j].slot === i) return S.cards[j]; return S.cards[0]; }
  function blockOf(S, b) { return b === 'header' ? S.header : b === 'hero' ? S.hero : cardAtSlot(S, b); }
  function tipLocal(st, out) {
    var S = st.siteS, tw = st.twin;
    if (tw && tw.tip) { tw.tip.getWorldPosition(out); } else out.set(st.lay.L ? st.lay.L.twin[0] : 2.3, 1.1, st.lay.L ? st.lay.L.twin[1] : -2.5);
    S.root.updateMatrixWorld(); S.inner.worldToLocal(out); return out;
  }
  function pageWorld(S, x, y, z, out) { S.inner.updateMatrixWorld(); return S.inner.localToWorld(out.set(x, y, z)); }
  var _v = new THREE.Vector3(), _w = new THREE.Vector3();
  function runDesign(ctx, st, dt) {
    var des = st.des, S = st.siteS, R = ctx.robot;
    if (des.pause > 0) { des.pause -= dt; des.aimW = Math.max(0, des.aimW - dt * 3); des.beamK = 0; return; }
    if (S.moving) { des.aimW = Math.max(0, des.aimW - dt * 3); des.beamK = 0; return; }
    if (!des.cur) {
      if (!des.q.length) { des.q = program(des.n++); }
      // duo beats start between steps
      if (st.duo.pending >= 0) { startBeat(ctx, st, st.duo.pending); st.duo.pending = -1; return; }
      des.cur = des.q.shift(); des.cur.t = 0; des.cur.fired = false;
    }
    var c = des.cur, p; c.t += dt; p = c.t / c.dur;
    des.face = 'page'; des.beamK = 0;
    var aimTo = null, headTo = null;
    if (c.k === 'place') {
      var b = blockOf(S, c.b);
      if (!c.fired && c.t > 0.3) {
        c.fired = true;
        if (b.on && !b.anim) { /* already there: re-snap */ b.on = 0; }
        startIn(S, b, tipLocal(st, _v), Math.min(0.8, c.dur - 0.4));
      }
      aimTo = c.fired ? pageWorld(S, b.p.x, b.p.y, b.p.z, _w) : pageWorld(S, b.slotFn()[0], b.slotFn()[1], 0, _w);
      des.beamK = c.fired && b.anim ? 1 : 0;
      des.aimW = Math.min(1, des.aimW + dt * 3);
      if (p > 0.85) des.aimW = Math.max(0.35, des.aimW - dt * 2);
    } else if (c.k === 'lift') {
      var bl = blockOf(S, c.b);
      if (!c.fired && c.t > 0.2) { c.fired = true; if (bl.on) startOut(S, bl, tipLocal(st, _v), c.dur - 0.25); }
      aimTo = pageWorld(S, bl.p.x, bl.p.y, bl.p.z, _w); des.beamK = c.fired && bl.anim ? 1 : 0;
      des.aimW = Math.min(1, des.aimW + dt * 3);
    } else if (c.k === 'swap') {
      var a = cardAtSlot(S, c.a), b2 = cardAtSlot(S, c.b);
      if (!c.fired && c.t > 0.35) { c.fired = true; if (a.on && b2.on) startSwap(S, a, b2, c.dur - 0.5); }
      var fa = c.fired ? a : a; aimTo = pageWorld(S, fa.p.x, fa.p.y, fa.p.z, _w); des.beamK = c.fired && a.anim ? 1 : 0;
      des.aimW = Math.min(1, des.aimW + dt * 3);
    } else if (c.k === 'tweak') {
      if (!c.fired && c.t > 0.35) { c.fired = true; var h = S.hero; if (h.on) startFlip(S, h, function () { h.tint = !h.tint; h.mat.color.set(h.tint ? '#ffe0ef' : '#ffffff'); }, 0.8); }
      aimTo = pageWorld(S, -0.2, 0.15, 0, _w); des.beamK = c.fired && S.hero.anim ? 1 : 0;
      des.aimW = Math.min(1, des.aimW + dt * 3);
    } else if (c.k === 'look') {
      aimTo = pageWorld(S, c.at[0] + 0.15 * Math.sin(c.t * 2), c.at[1], 0, _w);
      des.aimW = Math.min(0.75, des.aimW + dt * 2);
    } else if (c.k === 'wipe') {
      if (!c.fired) {
        c.fired = true;
        S.blocks.forEach(function (bb, i) { if (bb.on) { bb.anim = { kind: 'out', t: -i * 0.06, dur: 0.45, from: bb.p.clone(), to: V3(bb.p.x * 0.3, bb.p.y * 0.3, 0.1) }; } });
      }
      aimTo = pageWorld(S, 0, 0, 0, _w); des.aimW = Math.min(0.8, des.aimW + dt * 3);
    } else if (c.k === 'admire') {
      des.aimW = Math.max(0, des.aimW - dt * 2.5);
      var back = c.t < 0.3 ? 0 : c.t < 1.1 ? sm((c.t - 0.3) / 0.8) : c.t < c.dur - 1.0 ? 1 : 1 - sm((c.t - (c.dur - 1.0)) / 0.8);
      var was = des.back; des.back = 0.42 * back;
      var tw = st.twin;
      if (tw) {
        var v = (des.back - was) / Math.max(1e-4, dt);                       // ground speed (+ = backwards)
        if (Math.abs(v) > 0.05) tw.play('Walking', -0.38 * v / 0.9 * 1.25);
        else if (tw.clip === 'Walking') tw.play('Idle');
        if (!c.fired && c.t > 1.5) { c.fired = true; tw.play('Yes'); }
      }
      headTo = pageWorld(S, 0, 0.1, 0, _w);
    }
    des.aim.copy(aimTo || headTo || des.aim);
    des.headW = aimTo || headTo ? 1 : 0;
    if (p >= 1) {
      if (c.k === 'admire' && st.twin && st.twin.clip === 'Walking') st.twin.play('Idle');
      if (c.k === 'admire') des.back = 0;
      des.cur = null;
    }
  }
  // duo beats (paired gestures between the two bots)
  function startBeat(ctx, st, kind) {
    var R = ctx.robot, tw = st.twin, des = st.des, duo = st.duo;
    duo.ready = false; duo.kind++;
    if (!tw || !R || R.busy) return;
    if (kind === 0) {               // (1) she finishes a section and waves across; he gives a thumbs-up
      des.face = 'bot'; st.twinQ = [{ at: st.t + 0.5, clip: 'Wave' }]; duo.thumbAt = st.t + 1.5; des.pause = 3.4;
    } else if (kind === 1) {        // (2) he sends a test pulse: the page flickers "Connected", both nod
      sendPulse(st, { col: '#8ff3ff', dur: 1.1, kind: 'ping' }); des.pause = 4.2; des.face = 'page';
    } else {                        // (3) armed: a happy dance the next time a card fills from the CMS
      duo.danceArmed = true;
    }
  }
  function sendPulse(st, o) { st.siteS.pulses.push({ t: 0, dur: o.dur || 1.1, col: lin(o.col || '#ffe2f0'), kind: o.kind }); }
  function arrive(ctx, st, pl) {
    var S = st.siteS, R = ctx.robot, tw = st.twin, duo = st.duo;
    S.portFlash = 1;
    if (pl.kind === 'ping') {
      S.connT = 0;
      st.twinQ = [{ at: st.t + 1.0, clip: 'Yes' }]; duo.nodAt = st.t + 1.0;
    } else if (pl.kind === 'pub') {
      // one article card fills with a fresh headline (flip + shimmer)
      fillCard(st);
    }
  }
  // fill one placed article card with a fresh headline; waits (S.fillWait) if the page is mid-rebuild
  function fillCard(st) {
    var S = st.siteS, R = st.ctxR, tw = st.twin, duo = st.duo;
    {
      var on = S.cards.filter(function (c) { return c.on && !c.anim; });
      if (!on.length) { if (!S.fillWait) S.hero.flash = 1; S.fillWait = true; return; }
      S.fillWait = false;
      on.sort(function (a, b) { return a.slot - b.slot; });
      var c = on[S.fillN % on.length], v = 4 + (S.fillN % 4); S.fillN++;
      startFlip(S, c, function () { setCardV(c, v); S.shimT = 0; S.shimCard = c; }, 0.55);
      if (duo.danceArmed && tw && !(R && R.busy)) {
        duo.danceArmed = false; st.des.pause = Math.max(st.des.pause, 3.6); st.des.face = 'cam';
        st.twinQ = [{ at: st.t + 0.45, clip: 'Dance' }, { at: st.t + 3.4, clip: 'Idle' }]; duo.nodAt = st.t + 1.2;
      }
    }
  }

  // ---------- per-frame: cable + page + twin ----------
  var _a = new THREE.Vector3(), _b = new THREE.Vector3(), _t = new THREE.Vector3(), _n = new THREE.Vector3(), _s = new THREE.Vector3(), _I = new THREE.Quaternion(), _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion();
  function updateCable(ctx, st, dt) {
    var S = st.siteS, C = S.cab, still = ctx.reducedMotion;
    var dish = ctx.robot && ctx.robot.anchor ? ctx.robot.anchor('dishTip', _a) : null;
    C.ok = !!dish && st.far > 0.6;
    C.g.visible = C.ok;
    if (!C.ok) { S.portGlow.material.opacity = 0.3; return; }
    ctx.root.worldToLocal(_a);
    S.port.getWorldPosition(_b); ctx.root.worldToLocal(_b);
    C.P0.copy(_a); C.P3.copy(_b);
    var ch = _t.subVectors(_b, _a), top = Math.max(_a.y, _b.y);
    C.P1.copy(_a).addScaledVector(ch, 0.18); C.P1.y = top + 0.95;
    C.P2.copy(_b).addScaledVector(ch, -0.32); C.P2.y = top + 0.75;
    C.side.set(ch.z, 0, -ch.x).normalize();
    var sway = still ? 0 : 0.05 * Math.sin(st.t * 1.1) + 0.02 * Math.sin(st.t * 2.7);
    var N = S.N, RS = S.RS, pos = C.core.geometry.attributes.position.array, hpos = C.halo.geometry.attributes.position.array, col = C.core.geometry.attributes.color.array;
    for (var i = 0; i <= N; i++) { bez(C, i / N, C.pts[i]); C.pts[i].addScaledVector(C.side, sway * Math.sin(Math.PI * i / N)); }
    C.flow += still ? 0 : dt * 0.22;
    // brightness along the cable: base glow + travelling pulses + the move's packet
    var base = lin('#ff5fa2'), hot = lin('#fff1f7');
    for (var i2 = 0; i2 <= N; i2++) {
      var u = i2 / N, P = C.pts[i2], Pn = C.pts[Math.min(N, i2 + 1)], Pp = C.pts[Math.max(0, i2 - 1)];
      _t.subVectors(Pn, Pp).normalize();
      var ny = _n.crossVectors(C.side, _t).normalize(), sx = _s.crossVectors(_t, ny).normalize();
      var h = 0;
      S.pulses.forEach(function (pl) { var k = pl.t / pl.dur; h = Math.max(h, Math.exp(-Math.pow((u - k) / 0.07, 2))); });
      if (C.pkK >= 0) h = Math.max(h, 1.2 * Math.exp(-Math.pow((u - C.pkK) / 0.09, 2)));
      var dash = still ? 0.5 : 0.5 + 0.5 * Math.sin((u * 14 - C.flow * 14) * Math.PI);
      var rr = 0.55 + 0.25 * dash + h;
      for (var j = 0; j < RS; j++) {
        var an = j / RS * Math.PI * 2, cx = Math.cos(an), sy = Math.sin(an), o = (i2 * RS + j) * 3;
        var r1 = C.core.userData.r * (1 + 0.8 * h), r2 = C.halo.userData.r * (1 + 1.2 * h);
        var ox = sx.x * cx + ny.x * sy, oy = sx.y * cx + ny.y * sy, oz = sx.z * cx + ny.z * sy;
        pos[o] = P.x + ox * r1; pos[o + 1] = P.y + oy * r1; pos[o + 2] = P.z + oz * r1;
        hpos[o] = P.x + ox * r2; hpos[o + 1] = P.y + oy * r2; hpos[o + 2] = P.z + oz * r2;
        var kk = Math.min(1, h);
        col[o] = (base.r * (1 - kk) + hot.r * kk) * rr; col[o + 1] = (base.g * (1 - kk) + hot.g * kk) * rr; col[o + 2] = (base.b * (1 - kk) + hot.b * kk) * rr;
      }
    }
    C.core.geometry.attributes.position.needsUpdate = true; C.core.geometry.attributes.color.needsUpdate = true;
    C.halo.geometry.attributes.position.needsUpdate = true;
    // flowing data bits (dish -> page)
    var nb = C.bits.count;
    for (var k = 0; k < nb; k++) {
      var uk = ((k / nb + C.flow) % 1 + 1) % 1, s = Math.min(1, uk * 8, (1 - uk) * 8);
      bez(C, uk, _a).addScaledVector(C.side, sway * Math.sin(Math.PI * uk));
      _m4.makeScale(s, s, s).setPosition(_a); C.bits.setMatrixAt(k, _m4);
    }
    C.bits.instanceMatrix.needsUpdate = true;
    // pulses
    var arrived = [];
    S.pulses.forEach(function (pl) { pl.t += dt; if (pl.t >= pl.dur) arrived.push(pl); });
    S.pulses = S.pulses.filter(function (pl) { return pl.t < pl.dur; });
    C.pulseS.forEach(function (sp, i) {
      var pl = S.pulses[i];
      sp.visible = !!pl;
      if (pl) { var k2 = pl.t / pl.dur; bez(C, k2, sp.position); sp.material.color.copy(pl.col); sp.material.opacity = Math.min(1, k2 * 8, (1 - k2) * 8 + 0.3); sp.scale.setScalar(0.42 + 0.12 * Math.sin(st.t * 20)); }
    });
    arrived.forEach(function (pl) { arrive(ctx, st, pl); });
    // packet (signature move)
    var pk = C.pk;
    pk.visible = C.pkK >= 0 && C.pkK < 1;
    if (pk.visible) {
      var e = C.pkK; bez(C, e, pk.position);
      if (ctx.camera) pk.quaternion.copy(ctx.camera.quaternion);
      pk.children[0].rotation.z = 0.25 * Math.sin(e * 9); pk.scale.setScalar(Math.min(1, e * 6, (1 - e) * 10 + 0.15) * 1.0);
    }
    S.portFlash = Math.max(0, (S.portFlash || 0) - dt * 2);
    S.portGlow.material.opacity = 0.55 + 0.25 * Math.sin(st.t * 3) * (still ? 0 : 1) + 0.6 * S.portFlash;
    S.portGlow.scale.setScalar(0.45 + 0.35 * S.portFlash);
  }
  function updatePage(ctx, st, dt) {
    var S = st.siteS, still = ctx.reducedMotion;
    S.blocks.forEach(function (b) { stepBlock(S, b, dt); });
    var building = S.blocks.some(function (b) { return !b.on || b.anim; });
    S.ghostA = (S.ghostA || 0) + ((building ? 0.75 : 0) - (S.ghostA || 0)) * (1 - Math.exp(-5 * dt));
    S.ghostM.opacity = S.ghostA;
    // shimmer across a freshly filled card
    if (S.shimT != null && S.shimCard) {
      S.shimT += dt; var k = S.shimT / 0.7, c = S.shimCard;
      S.shim.visible = k < 1;
      S.shim.position.set(c.p.x - 0.28 + 0.56 * sm(k), c.p.y, 0.012); S.shim.material.opacity = 0.75 * Math.sin(Math.min(1, k) * Math.PI);
      if (k >= 1) { S.shimT = null; S.shimCard = null; }
    } else S.shim.visible = false;
    // "Connected" badge (test pulse): flickers in, holds, fades
    if (S.connT != null) {
      S.connT += dt; var t = S.connT;
      S.conn.visible = t < 2.2;
      var fl = t < 0.5 ? ((t * 20 | 0) % 2 ? 1 : 0.25) : 1;
      S.conn.material.opacity = fl * (1 - sm((t - 1.7) / 0.5));
      S.frameM.color.copy(lin(t < 0.5 && (t * 16 | 0) % 2 ? '#8ff3ff' : '#ff7ab4'));
      S.inner.position.x = t < 0.4 ? 0.01 * Math.sin(t * 90) : 0;
      if (t >= 2.2) { S.connT = null; S.frameM.color.copy(lin('#ff7ab4')); S.inner.position.x = 0; }
    }
    // the move: "LIVE" badge pulses, sparkles burst around the hero
    var lk = S.liveK;
    S.live.visible = lk != null && lk >= 0 && lk < 1;
    if (S.live.visible) {
      S.live.material.opacity = Math.min(1, lk * 8, (1 - lk) * 5);
      S.live.scale.setScalar(1 + 0.18 * Math.max(0, Math.sin(lk * Math.PI * 5)));
    }
    S.sparks.forEach(function (p, i) {
      var k2 = lk != null && lk >= 0 ? (lk - (i % 5) * 0.03) / 0.55 : -1;
      p.s.visible = k2 > 0 && k2 < 1;
      if (p.s.visible) { p.s.position.set(SLOT.hero[0] + p.d.x * sm(k2), SLOT.hero[1] + p.d.y * sm(k2), p.d.z); p.s.material.opacity = Math.sin(k2 * Math.PI); p.s.scale.setScalar(0.1 + 0.12 * Math.sin(k2 * Math.PI)); }
    });
    // holo shimmer of the whole page
    if (!still) S.inner.children[0].material.opacity = 0.74 + 0.04 * Math.sin(st.t * 7.3) * Math.sin(st.t * 2.1);
  }
  // procedural twin pose on top of its mixer: arm + stylus aim at the block, head follows
  function aimBone(tw, name, fromV, toV, w) {
    var b = tw.bones[name]; if (!b || w < 1e-3) return;
    _a.copy(fromV).normalize(); _b.copy(toV).normalize();
    if (_a.lengthSq() < 1e-6 || _b.lengthSq() < 1e-6) return;
    _q.setFromUnitVectors(_a, _b); _q.slerp(_I, 1 - w);
    var pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
    b.quaternion.premultiply(pq.clone().invert().multiply(_q).multiply(pq));
    b.updateMatrixWorld(true);
  }
  function poseTwin(ctx, st, dt) {
    var tw = st.twin, des = st.des; if (!tw) return;
    // undo last frame's offsets (bones without tracks would otherwise accumulate)
    for (var n in tw.base) if (tw.base[n]) tw.bones[n].quaternion.copy(tw.base[n]);
    tw.mixer.update(dt);
    for (var n2 in tw.bones) if (tw.bones[n2]) { tw.base[n2] = (tw.base[n2] || new THREE.Quaternion()).copy(tw.bones[n2].quaternion); }
    placeTwin(st, dt);
    tw.holder.updateMatrixWorld(true);
    var gest = tw.clip && tw.clip !== 'Idle' && tw.clip !== 'Walking';
    tw.w = (tw.w || 0) + (((gest ? 0 : des.aimW)) - (tw.w || 0)) * (1 - Math.exp(-8 * dt));
    var w = tw.w, B = tw.bones;
    if (w > 1e-3 && B.UpperArmR && B.Palm2R) {
      var sh = B.UpperArmR.getWorldPosition(V3()), hd = B.Palm2R.getWorldPosition(V3());
      var tgt = ctx.root.localToWorld(des.aim.clone());
      aimBone(tw, 'UpperArmR', hd.clone().sub(sh), tgt.clone().sub(sh), w * 0.95);
      if (tw.tip) {
        var pp = B.Palm2R.getWorldPosition(V3()), tp = tw.tip.getWorldPosition(V3());
        aimBone(tw, 'Palm2R', tp.sub(pp), tgt.clone().sub(pp), w * 0.8);
      }
    }
    var hw = (tw.hw = (tw.hw || 0) + (((gest ? 0 : des.headW)) - (tw.hw || 0)) * (1 - Math.exp(-5 * dt)));
    if (hw > 1e-3 && B.Head_1) {
      var hp = B.Head_1.getWorldPosition(V3()), tg2 = ctx.root.localToWorld(des.aim.clone());
      var fwd = V3(0, 0, 1).applyQuaternion(tw.holder.getWorldQuaternion(new THREE.Quaternion()));
      var dir = tg2.sub(hp).normalize();
      // clamp to a comfortable cone around the body's facing
      var ang = fwd.angleTo(dir); if (ang > 1.0) dir.lerp(fwd, 1 - 1.0 / ang).normalize();
      aimBone(tw, 'Head_1', fwd, dir, hw * 0.7);
    }
    // stylus beam to the block being dragged
    var beam = st.beam;
    beam.visible = !!tw.tip && des.beamK > 0 && w > 0.4;
    if (beam.visible) {
      var a = tw.tip.getWorldPosition(V3()), b2 = ctx.root.localToWorld(des.aim.clone());
      ctx.root.worldToLocal(a); ctx.root.worldToLocal(b2);
      for (var i = 0; i <= 16; i++) { var u = i / 16; beam.pts[i].set(a.x + (b2.x - a.x) * u, a.y + (b2.y - a.y) * u + 0.035 * Math.sin(u * Math.PI) * Math.sin(st.t * 30 + u * 9), a.z + (b2.z - a.z) * u); }
      fillTube(beam.core, beam.pts, 1); fillTube(beam.halo, beam.pts, 1 + 0.25 * Math.sin(st.t * 25));
      beam.spark.position.copy(b2); beam.spark.material.opacity = 0.7 + 0.3 * Math.sin(st.t * 31);
    }
    if (tw.tipGlow) tw.tipGlow.material.opacity = 0.5 + 0.45 * Math.max(des.beamK, w > 0.5 ? 0.4 : 0);
  }

  window.HeroStage.registerScene('rooftop', {
    skins: ['pinkytoe'],
    build: build,
    enter: function (ctx, st, done) {
      var once = false, fin = function () { if (!once) { once = true; done(); } };      // done() exactly once
      var popT = st.props.map(function (p) { return p.userData; });
      if (ctx.reducedMotion) {
        st.rise = st.far = st.sky = 1; popT.forEach(function (u) { u.pop = 1; }); st.bulbs.forEach(function (b) { b.on = 1; }); st.apply(); fin(); return;
      }
      anim(ctx, st, { sky: 1 }, { dur: 1.0, ease: 'outQuad' });
      anim(ctx, st, { rise: 1 }, { dur: 0.9, ease: 'outExpo' });
      anim(ctx, st, { far: 1 }, { dur: 0.85, delay: 0.25, ease: 'outExpo' });
      anim(ctx, popT, { pop: 1 }, { dur: 0.45, delay: 0.35, stagger: 0.05, ease: 'spring' });
      anim(ctx, st.bulbs, { on: 1 }, { dur: 0.18, delay: 0.7, stagger: Math.min(0.03, 0.6 / Math.max(1, st.bulbs.length)), ease: 'outQuad', onDone: fin });
    },
    exit: function (ctx, st, done) {
      st.gone = true; if (st.twin) { try { st.twin.mixer.stopAllAction(); } catch (e) {} st.twinQ = []; }
      if (ctx.reducedMotion) { done(); return; }
      var popT = st.props.map(function (p) { return p.userData; });
      anim(ctx, st.bulbs.slice().reverse(), { on: 0 }, { dur: 0.1, stagger: 0.006, ease: 'inQuad' });
      anim(ctx, popT, { pop: 0 }, { dur: 0.2, stagger: 0.015, ease: 'inQuad' });
      anim(ctx, st, { far: 0 }, { dur: 0.45, delay: 0.1, ease: 'inQuad' });
      anim(ctx, st, { sky: 0 }, { dur: 0.55, ease: 'inQuad' });
      anim(ctx, st, { rise: 0 }, { dur: 0.5, delay: 0.15, ease: 'inQuad', onDone: done });
    },
    onMove: function (phase, ctx, st) {
      // "Send the issue": the page snaps complete, the twin turns to cheer (Jump as the packet lands, then a thumbs-up)
      var des = st.des;
      if (phase === 'start') {
        st.site.moveBegin();
        des.cur = null; des.q = []; des.back = 0; des.pause = 0; des.face = 'bot';
        if (st.twin && st.twin.clip === 'Walking') st.twin.play('Idle');
        st.twinQ = ctx.reducedMotion || !st.twin ? [] : [{ at: st.t + 2.75, clip: 'Jump' }, { at: st.t + 3.75, clip: 'ThumbsUp' }];
        st.duo.next = st.t + 12; st.duo.pending = -1; st.duo.nodAt = 0; st.duo.thumbAt = 0;
      } else if (phase === 'end') {
        st.site.moveEnd(); des.face = 'page'; des.pause = 1.2;
      }
    },
    update: function (dt, t, ctx, st) {
      st.t += dt;
      var R = ctx.robot, still = ctx.reducedMotion, duo = st.duo, S = st.siteS;
      // layout follows the canvas shape (phones pull the far composition in); eased on resize
      var cam = ctx.camera, key = cam ? [cam.aspect.toFixed(3), cam.view && cam.view.enabled ? [cam.view.fullWidth, cam.view.offsetX, cam.view.width, cam.view.height].join(',') : '-'].join('|') : '';
      if (key !== st.lay.key) { st.lay.key = key; st.lay.want = fitLayout(ctx, st); if (st.lay.s == null) st.lay.s = st.lay.want; }
      if (Math.abs(st.lay.s - st.lay.want) > 1e-3) st.lay.s += (st.lay.want - st.lay.s) * (1 - Math.exp(-6 * dt)); else st.lay.s = st.lay.want;
      applyLayout(st);
      S.inner.scale.setScalar(Math.max(0.001, sm((st.far - 0.4) / 0.6)));
      if (still) {
        // reduced motion: the finished page, static cable, no beats
        if (!st.stillDone) { st.stillDone = true; finishAll(S); S.blocks.forEach(function (b) { stepBlock(S, b, 0); }); }
        st.des.aimW = 0; st.des.headW = 0; st.des.beamK = 0;
      } else if (st.rise > 0.98) {
        // the PISCOC bot's idle "Published": a pulse runs down the cable and fills a card
        st.ctxR = R;
        if (S.fillWait && !S.moving) fillCard(st);
        var pc = R && R.count ? R.count('publish') : 0;
        if (st.pubSeen == null) st.pubSeen = pc;
        if (pc !== st.pubSeen) { st.pubSeen = pc; if (!R.busy) sendPulse(st, { col: '#ffe2f0', dur: 1.15, kind: 'pub' }); }
        // duo beat scheduling: due beats start at the next step boundary of the design loop
        var busy = !R || R.busy || st.twinQ.length || st.des.pause > 0 || S.moving;
        if (busy) duo.next = Math.max(duo.next, st.t + 5);
        else if (st.twin && st.t > duo.next && duo.pending < 0) {
          var kind = duo.kind % 3;
          duo.next = st.t + 8 + Math.random() * 3;
          duo.pending = kind; duo.ready = true;
        }
        if (duo.thumbAt && st.t > duo.thumbAt) { duo.thumbAt = 0; if (R && !R.busy) R.gesture('ThumbsUp'); }
        if (duo.nodAt && st.t > duo.nodAt) { duo.nodAt = 0; if (R && !R.busy) R.gesture('Yes'); }
        runDesign(ctx, st, dt);
      }
      if (st.twin) {
        while (st.twinQ.length && st.twinQ[0].at <= st.t) st.twin.play(st.twinQ.shift().clip);
        if (!st.twinQ.length && st.des.pause <= 0 && !S.moving && st.des.face !== 'page' && !st.des.cur) st.des.face = 'page';
        poseTwin(ctx, st, dt);
      }
      updatePage(ctx, st, dt);
      updateCable(ctx, st, dt);
      if (!still) {
        st.spans.forEach(function (s) { s.g.quaternion.setFromAxisAngle(s.axis, 0.06 * Math.sin(st.t * 1.3 + s.ph) + 0.025 * Math.sin(st.t * 3.1 + s.ph)); });
        st.bulbs.forEach(function (b) { b.fl = 0.85 + 0.15 * Math.sin(st.t * 2.3 + b.ph); });
        st.turbHead.rotation.y += dt * 1.8;
        st.antTip.visible = (st.t % 1.6) < 0.8;
        st.twk += dt;
        if (st.twk > 0.18 && st.winBase.length) {                // a couple of windows switch each tick
          st.twk = 0;
          for (var i = 0; i < 2; i++) {
            var n = Math.floor(Math.random() * st.winBase.length), c = st.winBase[n].clone();
            if (Math.random() < 0.45) c.multiplyScalar(0.12);
            st.wins.setColorAt(n, c);
          }
          st.wins.instanceColor.needsUpdate = true;
        }
      }
      st.apply();
    },
    look: { background: ['#0a0c18', '#2c1b34'], fog: { color: '#221a2e', near: 14, far: 44 }, exposure: 1.05, rim: 0.75 }
  });
})();
