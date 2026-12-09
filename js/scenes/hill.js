/*
 * scenes/hill.js - base skin ("Jawed"): a flat red-rock desert at sunset, Sedona-like.
 * (scene id stays `hill` - the stage's base walk keys off it.)
 *
 * Layout (camera looks down -Z, sun low on the LEFT):
 *  - flat red-dirt floor (one polar mesh, y = 0) to a straight horizon at ~85 u; faces in the buttes'
 *    long evening shadows are tinted purple
 *  - a treadmill patch under his feet (group turned to the robot's yaw): dirt + cracked-earth texture,
 *    a dashed dirt path, pebbles, scrub, rocks, agave and small junipers; UVs / props scroll at the
 *    ground speed the stage writes into state.drive.speed, so planted feet never slide. Edges fade
 *    into the static floor, so the patch never reads as a cut-out on wide screens.
 *  - layered sandstone buttes: stacked tapered rings with banded strata colours, baked toon light
 *    (warm orange on the sun side, cool purple in shadow) and distance haze (far = bluer, paler)
 *  - juniper / pinyon, low agave and red boulders (instanced), sky dome + low sun disc + glow,
 *    pink high clouds, a far hawk, dust motes and heat shimmer (all ambient motion off when reduced)
 * Enter: the floor spreads out from his feet, the sun rises, buttes grow out of the ground near -> far,
 * props pop in. Exit: reverse, fast. anime.js through ctx.animate when present, ctx.tween otherwise.
 */
(function () {
  'use strict';
  if (!window.HeroStage || !window.THREE) return;
  var THREE = window.THREE;
  function lin(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
  function V3(x, y, z) { return new THREE.Vector3(x, y, z); }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function smooth01(x) { x = clamp01(x); return x * x * (3 - 2 * x); }
  function hash(i, j) { var h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return h - Math.floor(h); }
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  // stage-clock tween (anime.js easing when present), falls back to ctx.tween
  function anim(ctx, targets, to, o) {
    if (ctx.animate) return ctx.animate(targets, to, o);
    (Array.isArray(targets) ? targets : [targets]).forEach(function (t, i) {
      setTimeout(function () { ctx.tween(t, to, o.dur * 1000, o.ease).then(i === 0 && o.onDone ? o.onDone : null); }, ((o.delay || 0) + i * (o.stagger || 0)) * 1000);
    });
  }
  function canvasTex(w, h, draw) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
    return t;
  }
  function basic(o) {
    var m = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    if (o) Object.keys(o).forEach(function (k) { m[k] = o[k]; });
    return m;
  }

  // ---------------------------------------------------------------- palette + baked light
  var SUN_R = 82, SUN_EL = 0.05;                               // sun distance + elevation (rad, ~2 deg)
  var LB = V3(-0.78, 0.42, 0.46).normalize();                    // baked key: low sun from the left
  var WARM = lin('#ffbf8c'), COOL = lin('#5c4a8e'), HAZE = lin('#9c8ab6'), HAZE_FAR = lin('#b49ab6');
  var STRATA = { D: '#6a2418', R: '#a63f1f', O: '#d0662f', C: '#e3a674', P: '#bf6d3b', T: '#8c3d22', W: '#d8ab84' };
  Object.keys(STRATA).forEach(function (k) { STRATA[k] = lin(STRATA[k]); });
  var _c = new THREE.Color(), _l = new THREE.Color(), _s = new THREE.Color();
  // toon-shade a base colour for a face normal: 4-step ramp from cool purple shadow to warm sunlit
  function shadeInto(out, base, nx, ny, nz, hazeK, lit, soft) {
    var d = Math.max(0, nx * LB.x + ny * LB.y + nz * LB.z);
    var k = Math.round(Math.min(1, d * 1.3) * 3) / 3;
    if (ny > 0.75) k = Math.max(k, 0.6);                         // flat tops catch the sky
    if (soft) k = soft + (1 - soft) * k;
    _s.copy(base).multiply(COOL).multiplyScalar(1.3);
    _l.copy(base).multiply(WARM).multiplyScalar(lit || 1.7);
    out.copy(_s).lerp(_l, k);
    if (hazeK > 0) out.lerp(hazeK > 0.5 ? HAZE_FAR : HAZE, Math.min(0.85, hazeK));
    return out;
  }
  // bake toon shading into a non-indexed geometry (one colour per face, optional per-face base colours)
  function bakeFaces(g, colOf, hazeK, lit, soft) {
    g = g.index ? g.toNonIndexed() : g;
    var P = g.attributes.position.array, C = new Float32Array(P.length), u = V3(), w = V3(), n = V3();
    for (var i = 0; i < P.length; i += 9) {
      u.set(P[i + 3] - P[i], P[i + 4] - P[i + 1], P[i + 5] - P[i + 2]); w.set(P[i + 6] - P[i], P[i + 7] - P[i + 1], P[i + 8] - P[i + 2]);
      n.crossVectors(u, w).normalize();
      var cy = (P[i + 1] + P[i + 4] + P[i + 7]) / 3;
      shadeInto(_c, colOf(cy, i / 9), n.x, n.y, n.z, hazeK, lit, soft);
      for (var j = 0; j < 9; j += 3) { C[i + j] = _c.r; C[i + j + 1] = _c.g; C[i + j + 2] = _c.b; }
    }
    g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    return g;
  }

  // ---------------------------------------------------------------- butte builder
  // tiers: [height, rBottom, rTop, strataKey] stacked from y = 0. Each tier is split into ~0.8 u bands
  // that alternate between its colour and a slightly shifted one (horizontal strata); a step-in between
  // tiers makes a flat ledge. Rings are jittered per column so the rock is not a perfect lathe.
  var ALT = { R: 'O', O: 'R', D: 'R', C: 'P', P: 'C', T: 'D', W: 'C' };
  function butteGeo(tiers, o) {
    o = o || {};
    var seg = o.seg || 9, R = rng(o.seed || 1), sx = o.sx || 1, sz = o.sz || 1;
    var colJ = []; for (var j = 0; j < seg; j++) colJ.push(0.82 + R() * 0.36);
    var rings = [], y = 0;
    tiers.forEach(function (t, ti) {
      var n = Math.max(1, Math.round(t[0] / (o.band || 0.8))), wts = [0], sum = 0;
      for (var q = 0; q < n; q++) { sum += 0.45 + R(); wts.push(sum); }
      for (var b = 0; b <= n; b++) {
        if (b === 0 && ti > 0 && Math.abs(rings[rings.length - 1].r - t[1]) < 1e-3) continue;
        var f = wts[b] / sum, key = (b % 2) ? ALT[t[3]] : t[3];
        if (t[3] !== 'C' && t[3] !== 'T' && R() < 0.14) key = 'C';
        rings.push({ y: y + t[0] * f, r: t[1] + (t[2] - t[1]) * f, key: key, wob: 0.05 * (R() - 0.5) });
      }
      y += t[0];
    });
    var P = [], keys = [];
    function rv(ri, j) {
      var rg = rings[ri], a = (j % seg) / seg * Math.PI * 2 + (o.rot || 0), rr = rg.r * (colJ[j % seg] + rg.wob);
      if (rg.r < 0.05) rr = 0;
      return [Math.cos(a) * rr * sx, rg.y, Math.sin(a) * rr * sz];
    }
    for (var i = 0; i < rings.length - 1; i++) {
      var key = rings[i].key || 'R';
      if (rings[i + 1].y - rings[i].y < 1e-4) key = 'C';               // ledge tops read lighter
      for (var j2 = 0; j2 < seg; j2++) {
        var a = rv(i, j2), b = rv(i, j2 + 1), c = rv(i + 1, j2), d = rv(i + 1, j2 + 1);
        P.push.apply(P, a.concat(c, b)); keys.push(key);
        if (rings[i + 1].r >= 0.05) { P.push.apply(P, b.concat(c, d)); keys.push(key); }
      }
    }
    var top = rings[rings.length - 1];
    if (top.r >= 0.05) {                                                // flat caprock
      for (var j3 = 0; j3 < seg; j3++) {
        var e = rv(rings.length - 1, j3), f2 = rv(rings.length - 1, j3 + 1);
        P.push.apply(P, [0, top.y, 0].concat(f2, e)); keys.push(o.cap || 'W');
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    return { g: g, keys: keys, h: y };
  }

  // ---------------------------------------------------------------- textures (4 x CanvasTexture)
  function wrapDraw(ctx2, w, h, fn) { for (var ox = -1; ox <= 1; ox++) for (var oy = -1; oy <= 1; oy++) { ctx2.save(); ctx2.translate(ox * w, oy * h); fn(); ctx2.restore(); } }
  function dirtTexture() {
    return canvasTex(512, 512, function (c, w, h) {
      var R = rng(7);
      c.fillStyle = '#a9553a'; c.fillRect(0, 0, w, h);
      // low-poly mottling: soft triangles in neighbouring dirt tones
      var tones = ['#a04e35', '#b05c3f', '#9a4a33', '#b4623f', '#a75439'];
      for (var i = 0; i < 160; i++) {
        var x = R() * w, y = R() * h, s = 30 + R() * 70, col = tones[Math.floor(R() * tones.length)], a = R() * 6.28;
        wrapDraw(c, w, h, function () {
          c.globalAlpha = 0.55; c.fillStyle = col; c.beginPath();
          for (var k = 0; k < 3; k++) c.lineTo(x + Math.cos(a + k * 2.1) * s, y + Math.sin(a + k * 2.1) * s);
          c.fill();
        });
      }
      // cracked-earth patches: polygon plates with dark seams
      for (var p = 0; p < 4; p++) {
        var cx = R() * w, cy = R() * h, pr = 48 + R() * 30, cells = [];
        // jittered grid of plate centres; each plate = a small polygon with a dark seam
        for (var gy2 = -3; gy2 <= 3; gy2++) for (var gx2 = -3; gx2 <= 3; gx2++) {
          var px = cx + gx2 * 15 + (R() - 0.5) * 13, py = cy + gy2 * 13 + (R() - 0.5) * 12, dd = Math.hypot((px - cx) / pr, (py - cy) / (pr * 0.7));
          if (dd < 1) cells.push([px, py, 1 - dd]);
        }
        wrapDraw(c, w, h, function () {
          cells.forEach(function (q2, qi) {
            c.globalAlpha = 0.42 * Math.min(1, q2[2] * 2.2);
            c.fillStyle = qi % 3 ? '#b8603f' : '#c46c48'; c.strokeStyle = '#6a2a1d'; c.lineWidth = 1.3;
            c.beginPath();
            var ns = 4 + Math.floor(hash(qi, p) * 3), sc = 0.8 + hash(p, qi) * 0.6;
            for (var k2 = 0; k2 < ns; k2++) { var an = (k2 + hash(qi, k2) * 0.6) / ns * 6.283 + qi; c.lineTo(q2[0] + Math.cos(an) * (6 + hash(qi, k2) * 4) * sc, q2[1] + Math.sin(an) * (5 + hash(k2, qi) * 4) * sc); }
            c.closePath(); c.fill(); c.stroke();
          });
        });
      }
      // grains
      for (var g2 = 0; g2 < 900; g2++) {
        var gx = R() * w, gy = R() * h, l = R();
        c.globalAlpha = 0.35 + R() * 0.35; c.fillStyle = l < 0.5 ? '#d08a62' : l < 0.8 ? '#7d3a27' : '#e0a47a';
        c.fillRect(gx, gy, 1.5 + R() * 1.5, 1.5 + R() * 1.5);
      }
      c.globalAlpha = 1;
    });
  }
  function pathTexture() {
    var t = canvasTex(128, 512, function (c, w, h) {
      var R = rng(21);
      var g = c.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, 'rgba(216,150,108,0)'); g.addColorStop(0.22, 'rgba(216,150,108,0.5)');
      g.addColorStop(0.5, 'rgba(226,162,118,0.62)'); g.addColorStop(0.78, 'rgba(216,150,108,0.5)'); g.addColorStop(1, 'rgba(216,150,108,0)');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      // twin worn ruts
      [0.33, 0.67].forEach(function (u) { c.fillStyle = 'rgba(120,52,34,0.28)'; c.fillRect(u * w - 4, 0, 8, h); });
      // the dashes: worn, pale scuffs and flat stones scattered along the tread (irregular, earthy)
      for (var y = 0; y < h; y += 42) {
        var cx = w * (0.38 + R() * 0.24), cy = y + R() * 20, rw = 6 + R() * 9, rh = 10 + R() * 14;
        c.fillStyle = 'rgba(236,178,128,' + (0.45 + R() * 0.3).toFixed(2) + ')';
        c.beginPath(); c.moveTo(cx - rw, cy); c.lineTo(cx - rw * 0.3, cy - rh * 0.5); c.lineTo(cx + rw, cy - rh * 0.2); c.lineTo(cx + rw * 0.6, cy + rh * 0.5); c.lineTo(cx - rw * 0.5, cy + rh * 0.45); c.fill();
      }
      for (var i = 0; i < 160; i++) {
        c.fillStyle = R() < 0.5 ? 'rgba(110,46,30,0.45)' : 'rgba(240,186,140,0.5)';
        c.fillRect(w * (0.2 + R() * 0.6), R() * h, 2 + R() * 2, 2 + R() * 2);
      }
    });
    t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  function cloudTexture() {
    return canvasTex(256, 64, function (c, w, h) {
      var R = rng(5);
      for (var i = 0; i < 26; i++) {
        var x = 40 + R() * (w - 80), y = h * (0.42 + R() * 0.2), rx = 16 + R() * 30, ry = 7 + R() * 10;
        var g = c.createRadialGradient(x, y, 0, x, y, rx);
        g.addColorStop(0, 'rgba(255,255,255,0.3)'); g.addColorStop(0.6, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g; c.save(); c.translate(x, y); c.scale(1, ry / rx); c.translate(-x, -y);
        c.beginPath(); c.arc(x, y, rx, 0, 6.29); c.fill(); c.restore();
      }
    });
  }
  function glowTexture() {
    return canvasTex(128, 128, function (c, w, h) {
      var g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.5)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    });
  }

  // ---------------------------------------------------------------- build
  var HZ = 4.6, LEN = 2 * HZ, TILE = 4;                         // treadmill half-length, prop wrap, texture tile (u)
  function build(ctx) {
    var low = ctx.quality === 'low';
    var st = { rise: 0, sky: 0, s: 0, t: 0, drive: { speed: 0, yaw: -0.72 }, sunAz: -0.5, lastRise: -1, pops: [], buttes: [] };
    var root = ctx.root;
    var texDirt = dirtTexture(), texPath = pathTexture(), texCloud = cloudTexture(), texGlow = glowTexture();
    texDirt.wrapS = texDirt.wrapT = THREE.RepeatWrapping;

    // ---- sky (rotates with the sun azimuth chosen for the canvas shape) ----
    var skyG = new THREE.Group(); skyG.name = 'sky'; root.add(skyG); st.skyG = skyG;
    (function () {
      // built with the sun straight down -Z; skyG.rotation.y swings it into place
      var g = new THREE.SphereGeometry(88, 32, 18), p = g.attributes.position, col = new Float32Array(p.count * 4), v = V3(), c = new THREE.Color(), c2 = new THREE.Color();
      var stops = [[-1, '#c47e6c'], [-0.01, '#c98470'], [0.0, '#ffb57e'], [0.035, '#f7a078'], [0.09, '#e48a7c'], [0.18, '#bb7690'],
                   [0.32, '#86689e'], [0.52, '#56558f'], [0.75, '#353c72'], [1, '#262a58']].map(function (s) { return [s[0], lin(s[1])]; });
      var warm = lin('#ffd38e'), rose = lin('#ff9a74');
      for (var i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).normalize();
        var e = v.y, j = 0;
        while (j < stops.length - 2 && e > stops[j + 1][0]) j++;
        var A = stops[j], B = stops[j + 1];
        c.copy(A[1]).lerp(B[1], clamp01((e - A[0]) / (B[0] - A[0])));
        var az = Math.max(0, -v.z) / Math.max(1e-3, Math.hypot(v.x, v.z));       // cos of angle to the sun azimuth
        var near = Math.pow(az, 10) * Math.max(0, 1 - Math.abs(e - 0.03) * 4.5);
        var wide = Math.pow(az, 3) * Math.max(0, 1 - Math.abs(e) * 2.2) * 0.45;
        c2.copy(c).lerp(rose, clamp01(wide)).lerp(warm, clamp01(near * 1.1));
        col[i * 4] = c2.r; col[i * 4 + 1] = c2.g; col[i * 4 + 2] = c2.b; col[i * 4 + 3] = 1;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 4));
      var m = new THREE.Mesh(g, basic({ vertexColors: true, fog: false, side: THREE.BackSide, transparent: true, depthWrite: false, opacity: 0 }));
      m.renderOrder = -10; m.frustumCulled = false; skyG.add(m); st.dome = m;
    })();
    var sunY = Math.sin(SUN_EL) * SUN_R, sunZ = -Math.cos(SUN_EL) * SUN_R;
    var sun = new THREE.Mesh(new THREE.CircleGeometry(2.6, 32), basic({ color: lin('#fff0c4'), fog: false, transparent: true, depthWrite: false }));
    sun.position.set(0, sunY, sunZ); sun.renderOrder = -8; skyG.add(sun); st.sun = sun;
    function halo(size, hex, op) {
      var h = new THREE.Mesh(new THREE.PlaneGeometry(size, size), basic({ map: texGlow, color: lin(hex), fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: op }));
      h.position.set(0, sunY, sunZ + 1); h.renderOrder = -9; h.userData.op = op; skyG.add(h); return h;
    }
    st.halos = [halo(46, '#ff9a5c', 0.42), halo(16, '#ffd59a', 0.75)];
    // a sun streak along the horizon
    var streak = new THREE.Mesh(new THREE.PlaneGeometry(70, 4), basic({ map: texGlow, color: lin('#ffb27a'), fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 }));
    streak.position.set(0, 0.6, sunZ + 2); streak.renderOrder = -9; streak.userData.op = 0.35; skyG.add(streak); st.halos.push(streak);
    // high pink clouds (soft streaks), slow drift
    st.clouds = [];
    var cloudDefs = [[-26, 18, -62, 30, 6], [10, 24, -70, 40, 7.5], [34, 15, -58, 26, 5.2], [-50, 25, -46, 34, 6.5], [54, 27, -40, 30, 6], [-6, 31, -64, 44, 8]];
    cloudDefs.forEach(function (d, i) {
      if (low && i > 3) return;
      var near = Math.max(0, 1 - Math.hypot(d[0], d[2] + 70) / 70);
      var m = new THREE.Mesh(new THREE.PlaneGeometry(d[3], d[4]), basic({ map: texCloud, color: lin(i % 2 ? '#ffb2a6' : '#f2a0b4').lerp(lin('#ffd2a0'), near * 0.5), fog: false, transparent: true, depthWrite: false, opacity: 0 }));
      m.position.set(d[0], d[1], d[2]); m.lookAt(0, d[1] * 0.4, 6); m.renderOrder = -9;
      m.userData = { x0: d[0], op: 0.75 - i * 0.05, sp: 0.18 + (i % 3) * 0.07 };
      skyG.add(m); st.clouds.push(m);
    });

    // ---- static floor: flat polar mesh to the horizon; purple evening shadows of the buttes ----
    var BUTTES = [
      // x, z, tiers, opts  (sizes: robot = 2 u tall)
      { x: 10.5, z: -21, seed: 3, tiers: [[1.0, 6.4, 5.3, 'T'], [2.4, 4.8, 4.6, 'R'], [0.3, 4.6, 4.55, 'C'], [1.9, 4.1, 3.85, 'O'], [1.3, 3.55, 3.0, 'R'], [0.9, 2.8, 2.0, 'O'], [0.6, 1.8, 1.05, 'R'], [0.45, 0.95, 0.0, 'C']], o: { seg: 11, sz: 0.85 } },   // bell butte
      { x: -21, z: -19, seed: 8, tiers: [[1.4, 6.5, 5.4, 'T'], [2.2, 5.0, 4.6, 'R'], [0.4, 4.6, 4.55, 'C'], [1.6, 4.0, 3.7, 'O'], [1.2, 3.4, 3.2, 'R'], [0.6, 3.2, 3.1, 'P']], o: { seg: 9, sx: 1.6, cap: 'W' } },  // layered butte
      { x: -44, z: -38, seed: 11, tiers: [[1.8, 7, 6, 'T'], [3.0, 5.6, 5.1, 'R'], [0.5, 5.1, 5.0, 'C'], [2.4, 4.6, 4.3, 'O'], [0.7, 4.3, 4.2, 'P']], o: { seg: 10, sx: 2.6, sz: 1.2, cap: 'W' } },       // long mesa
      { x: 25, z: -45, seed: 14, tiers: [[1.6, 7, 6, 'T'], [2.6, 5.6, 5.2, 'R'], [0.5, 5.2, 5.1, 'C'], [2.0, 4.8, 4.5, 'O'], [0.6, 4.5, 4.4, 'P']], o: { seg: 10, sx: 2.2, cap: 'W' } },              // far mesa (right)
      { x: 8, z: -54, seed: 17, tiers: [[1.2, 8, 7, 'T'], [2.0, 6.6, 6.2, 'R'], [0.4, 6.2, 6.1, 'C'], [1.4, 5.8, 5.6, 'O']], o: { seg: 9, sx: 2.4, sz: 1.1, cap: 'P' } },                                 // low mesa behind him
      { x: -40, z: -18, seed: 19, tiers: [[1.6, 6, 5, 'T'], [2.8, 4.6, 4.0, 'R'], [0.5, 4.0, 3.9, 'C'], [2.2, 3.5, 2.6, 'O'], [1.3, 2.4, 1.2, 'R'], [0.8, 1.1, 0.2, 'O']], o: { seg: 9 } },             // far-left butte (wide screens)
      { x: 44, z: -26, seed: 23, tiers: [[1.6, 6, 5, 'T'], [2.4, 4.7, 4.2, 'R'], [0.5, 4.2, 4.1, 'C'], [2.0, 3.8, 3.4, 'O'], [0.6, 3.4, 3.3, 'P']], o: { seg: 9, sx: 1.8, cap: 'W' } },                // far-right mesa (21:9)
      // behind the camera, for orbit moves
      { x: 30, z: 38, seed: 29, tiers: [[1.6, 7, 6, 'T'], [2.6, 5.6, 5.2, 'R'], [0.5, 5.2, 5.1, 'C'], [1.8, 4.8, 4.5, 'O']], o: { seg: 9, sx: 2.4, cap: 'W' } },
      { x: -34, z: 30, seed: 31, tiers: [[1.4, 6, 5, 'T'], [2.4, 4.6, 4.1, 'R'], [0.4, 4.1, 4.0, 'C'], [1.8, 3.6, 2.8, 'O'], [1.0, 2.6, 1.4, 'R'], [0.6, 1.4, 0.3, 'O']], o: { seg: 9 } },
      { x: 2, z: 46, seed: 37, tiers: [[1.2, 8, 7, 'T'], [2.0, 6.6, 6.2, 'R'], [0.4, 6.2, 6.1, 'C'], [1.2, 5.8, 5.6, 'O']], o: { seg: 9, sx: 3, cap: 'P' } }
    ];
    // cathedral-like spire cluster (right, mid-distance): a stepped base with five spires on top
    var CATH = { x: 21, z: -29, base: [[1.5, 7.2, 6.2, 'T'], [2.2, 5.6, 5.0, 'R'], [0.4, 5.0, 4.9, 'C'], [1.2, 4.6, 4.2, 'O']],
      spires: [[-2.5, 0.5, 7.0, 1.7], [-0.7, -0.8, 10.0, 1.9], [1.3, 0.3, 8.2, 1.7], [3.0, -0.4, 5.8, 1.5], [0.3, 1.7, 5.0, 1.4]] };
    var FAR = [[-62, -64, 3.6, 9], [-28, -76, 2.2, 12], [10, -80, 3.2, 10], [38, -72, 5.0, 12], [62, -58, 3.8, 10], [-74, -34, 3.4, 9], [76, -28, 3.6, 9]];   // horizon mesas

    var shadowCasters = [];
    BUTTES.forEach(function (b) { shadowCasters.push([b.x, b.z, (b.o.sx || 1) * 4.5, 7]); });
    shadowCasters.push([CATH.x, CATH.z, 5.5, 10]);
    st.shadowCasters = shadowCasters;
    var floorG, floorMat; st.sunAz0 = -0.5;
    (function () {
      var RINGS = [], r = 0.8; RINGS.push(0);
      while (r < 86) { RINGS.push(r); r = r * 1.16 + 0.5; }
      RINGS[RINGS.length - 1] = 86;
      var SEG = 72, P = [], C = [], U = [], R = rng(41), base = lin('#ffffff');
      for (var i = 0; i < RINGS.length - 1; i++) for (var j = 0; j < SEG; j++) {
        var a0 = (j + (i % 2) * 0.5) / SEG * Math.PI * 2, a1 = (j + 1 + (i % 2) * 0.5) / SEG * Math.PI * 2, r0 = RINGS[i], r1 = RINGS[i + 1];
        var q = [[Math.cos(a0) * r0, Math.sin(a0) * r0], [Math.cos(a1) * r0, Math.sin(a1) * r0], [Math.cos(a0) * r1, Math.sin(a0) * r1], [Math.cos(a1) * r1, Math.sin(a1) * r1]];
        [[0, 1, 2], [1, 3, 2]].forEach(function (t) {
          if (r0 === 0 && t[1] === 1) return;
          var cx = 0, cz = 0;
          t.forEach(function (k) { cx += q[k][0] / 3; cz += q[k][1] / 3; });
          var d = Math.hypot(cx, cz);
          // per-face tone: subtle low-poly mottling, warmer far out (grazing sunset light), butte shadows
          var v = 0.94 + R() * 0.1 * smooth01((d - 4) / 6);
          var col = base.clone().multiplyScalar(v);
          var sh = 0, ldx = -Math.sin(st.sunAz0), ldz = Math.cos(st.sunAz0);        // shadow direction (away from the sun)
          shadowCasters.forEach(function (s) {
            var dx = cx - s[0], dz = cz - s[1], along = dx * ldx + dz * ldz, across = Math.abs(dx * ldz - dz * ldx);
            if (along > -s[2] * 0.5) sh = Math.max(sh, (1 - smooth01((across - s[2] * 0.55) / (s[2] * 0.6))) * (1 - smooth01((along - s[3] * 2.6) / (s[3] * 1.6))));
          });
          sh *= smooth01((d - 7) / 5);
          col.lerp(lin('#8a6a9a'), sh * 0.42);
          t.forEach(function (k) {
            P.push(q[k][0], 0, q[k][1]); C.push(col.r, col.g, col.b, 1); U.push(q[k][0] / TILE, q[k][1] / TILE);
          });
        });
      }
      floorG = new THREE.BufferGeometry();
      floorG.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      floorG.setAttribute('color', new THREE.Float32BufferAttribute(C, 4));
      floorG.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      var texFloor = texDirt.clone(); texFloor.needsUpdate = true; texFloor.matrixAutoUpdate = false; st.texFloor = texFloor;
      floorMat = basic({ map: texFloor, vertexColors: true, transparent: true });
      var floor = new THREE.Mesh(floorG, floorMat); floor.renderOrder = -3; floor.frustumCulled = false; floor.name = 'floor';
      root.add(floor); st.floor = floor;
    })();
    // floor reveal (enter / exit): alpha spreads out from his feet
    function revealFloor() {
      var P = floorG.attributes.position.array, C = floorG.attributes.color.array, R0 = st.rise * 95;
      for (var i = 0, k = 0; i < P.length; i += 3, k += 4) C[k + 3] = 1 - smooth01((Math.hypot(P[i], P[i + 2]) - R0 + 6) / 6);
      floorG.attributes.color.needsUpdate = true;
    }

    // ---- buttes ----
    var butteMat = basic({ vertexColors: true }), _g = new THREE.Color(), BASE_DUSK = lin('#7a4a6a');
    function addButte(geoInfo, x, z, extra) {
      var dist = Math.hypot(x, z - 3), hk = clamp01((dist - 20) / 52) * 0.9;
      var PY = geoInfo.g.attributes.position.array, top = 0;
      for (var i = 1; i < PY.length; i += 3) top = Math.max(top, PY[i]);
      // evening light: the bases already sit in the dusk shadow, the upper walls glow
      var g = bakeFaces(geoInfo.g, function (cy, fi) {
        var hf = smooth01(cy / top * 1.15);
        return _g.copy(STRATA[geoInfo.keys[fi]]).lerp(BASE_DUSK, 0.38 * (1 - hf)).multiplyScalar(0.72 + 0.28 * hf);
      }, hk);
      var m = new THREE.Mesh(g, butteMat); m.position.set(x, 0, z); m.frustumCulled = false;
      var holder = new THREE.Group(); holder.add(m); root.add(holder);
      var it = { h: holder, k: 0, d: dist };
      st.buttes.push(it); if (extra) extra.forEach(function (e) { holder.add(e); });
      return it;
    }
    BUTTES.forEach(function (b) {
      var gi = butteGeo(b.tiers, Object.assign({ seed: b.seed, band: 0.9 }, b.o));
      addButte(gi, b.x, b.z);
    });
    (function () {   // cathedral cluster: base + spires merged into one mesh
      var parts = [butteGeo(CATH.base, { seed: 51, seg: 10, sx: 1.4 })], y0 = 0;
      CATH.base.forEach(function (t) { y0 += t[0]; });
      CATH.spires.forEach(function (s, i) {
        var h = s[2], r = s[3], tiers = [[h * 0.34, r, r * 0.92, 'R'], [0.25, r * 0.92, r * 0.95, 'C'], [h * 0.3, r * 0.8, r * 0.7, 'O'], [h * 0.2, r * 0.62, r * 0.45, 'R'], [h * 0.14, r * 0.4, r * 0.14, 'O']];
        var gi = butteGeo(tiers, { seed: 60 + i, seg: 7, band: 0.65 });
        gi.g.translate(s[0] * 1.4, y0 - 0.2, s[1]);
        parts.push(gi);
      });
      var P = [], keys = [];
      parts.forEach(function (gi) { P.push.apply(P, Array.prototype.slice.call(gi.g.attributes.position.array)); keys = keys.concat(gi.keys); gi.g.dispose(); });
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      addButte({ g: g, keys: keys }, CATH.x, CATH.z);
    })();
    // horizon mesas: low, pale and blue with distance (one merged mesh)
    (function () {
      var P = [], C = [];
      FAR.forEach(function (f, i) {
        var gi = butteGeo([[f[2] * 0.3, f[3] * 1.15, f[3], 'R'], [f[2] * 0.7, f[3] * 0.92, f[3] * 0.85, 'O']], { seed: 80 + i, seg: 8, sx: 1.8, sz: 0.6, band: 1.2, cap: 'P' });
        var g = bakeFaces(gi.g, function (cy, fi) { return STRATA[gi.keys[fi]]; }, 0.92, 1.3);
        g.translate(f[0], 0, f[1]);
        P.push.apply(P, Array.prototype.slice.call(g.attributes.position.array)); C.push.apply(C, Array.prototype.slice.call(g.attributes.color.array));
        g.dispose();
      });
      var g2 = new THREE.BufferGeometry();
      g2.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g2.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      var m = new THREE.Mesh(g2, butteMat); m.frustumCulled = false;
      var holder = new THREE.Group(); holder.add(m); root.add(holder);
      st.buttes.push({ h: holder, k: 0, d: 70 });
    })();
    st.buttes.sort(function (a, b) { return a.d - b.d; });

    // ---- vegetation + rocks (instanced, static) ----
    function juniperGeo() {
      var parts = [[0, 0.36, 0, 0.38, 0.34], [0.21, 0.22, 0.08, 0.27, 0.24], [-0.16, 0.24, -0.07, 0.26, 0.26]], P = [];
      parts.forEach(function (q, i) {
        var g = new THREE.IcosahedronGeometry(q[3], 0); g.scale(1, q[4] / q[3], 1); g.rotateY(i * 0.9); g.translate(q[0], q[1], q[2]);
        P.push.apply(P, Array.prototype.slice.call((g.index ? g.toNonIndexed() : g).attributes.position.array)); g.dispose();
      });
      var trunk = new THREE.CylinderGeometry(0.03, 0.05, 0.2, 3, 1, true); trunk.translate(0, 0.1, 0);
      P.push.apply(P, Array.prototype.slice.call((trunk.index ? trunk.toNonIndexed() : trunk).attributes.position.array)); trunk.dispose();
      var g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      return bakeFaces(g2, function (cy) { return cy < 0.08 ? lin('#5a3a2a') : lin('#ffffff'); }, 0, 1.25, 0.35);
    }
    function agaveGeo() {
      var P = [];
      for (var i = 0; i < 9; i++) {
        var g = new THREE.ConeGeometry(0.035, 0.42, 3, 1, true); g.translate(0, 0.21, 0);
        g.rotateZ(0.45 + (i % 3) * 0.25); g.rotateY(i / 9 * Math.PI * 2 + (i % 2) * 0.3);
        P.push.apply(P, Array.prototype.slice.call((g.index ? g.toNonIndexed() : g).attributes.position.array)); g.dispose();
      }
      var g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      return bakeFaces(g2, function (cy) { return lin('#ffffff'); }, 0, 1.25, 0.4);
    }
    function rockGeo(seed) {
      var g = new THREE.DodecahedronGeometry(0.5, 0), p = g.attributes.position, R = rng(seed);
      for (var i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.85 + R() * 0.3), p.getY(i) * (0.85 + R() * 0.3), p.getZ(i) * (0.85 + R() * 0.3));
      g.translate(0, 0.32, 0);
      return bakeFaces(g, function () { return lin('#ffffff'); }, 0, 1.3, 0.25);
    }
    var vegMat = basic({ vertexColors: true });
    function instanced(geo, n, name) {
      var m = new THREE.InstancedMesh(geo, vegMat, n); m.name = name; m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      return m;
    }
    var GJ = juniperGeo(), GA = agaveGeo(), GR = rockGeo(3), GP = new THREE.OctahedronGeometry(1, 0);
    GP = bakeFaces(GP, function () { return lin('#ffffff'); }, 0, 1.4); GP.translate(0, 0.3, 0);
    var JUN = ['#6f8a62', '#5f7a58', '#7d9068', '#5a7352', '#8a9a72'].map(lin);
    // static set: a ring of scatter around the walk area (keeps clear of the camera and the robot)
    var statics = [];
    (function () {
      var R = rng(99), nJ = low ? 36 : 72, nA = low ? 8 : 16, nR = low ? 14 : 28;
      function spot(minR, maxR) {
        for (var tries = 0; tries < 40; tries++) {
          var a = R() * Math.PI * 2, r = minR + Math.pow(R(), 0.8) * (maxR - minR), x = Math.cos(a) * r, z = Math.sin(a) * r;
          if (Math.hypot(x, z - 7) < 5.2) continue;                       // camera corridor
          if (z > 2 && r < 12) continue;                                   // orbit radius in front of him
          var bad = false;
          shadowCasters.forEach(function (s) { if (Math.hypot((x - s[0]) / 1.4, z - s[1]) < s[2] * 1.25) bad = true; });
          if (!bad) return [x, z];
        }
        return [x, z];
      }
      for (var i = 0; i < nJ; i++) { var p = spot(5.6, 46); statics.push({ m: 'J', x: p[0], z: p[1], s: 0.7 + R() * 1.0 + Math.hypot(p[0], p[1]) * 0.015, ry: R() * 6.28, c: JUN[Math.floor(R() * JUN.length)] }); }
      for (i = 0; i < nA; i++) { p = spot(5.2, 22); statics.push({ m: 'A', x: p[0], z: p[1], s: 0.8 + R() * 0.6, ry: R() * 6.28, c: lin(R() < 0.5 ? '#7f9670' : '#8fa07a') }); }
      for (i = 0; i < nR; i++) { p = spot(5.4, 36); statics.push({ m: 'R', x: p[0], z: p[1], s: 0.25 + R() * 0.7, ry: R() * 6.28, c: lin(R() < 0.5 ? '#a4472c' : '#8e3c27'), sq: 0.6 + R() * 0.3 }); }
    })();
    statics.forEach(function (o) { o.d = Math.hypot(o.x, o.z); o.pop = 0; o.hk = clamp01((o.d - 10) / 40) * 0.8; });
    // the whole floor slides when he walks, so the scatter slides with it: store each prop in the
    // treadmill's frame (yaw at build time), push it out of his lane, wrap it along the walk axis
    var sg = new THREE.Group(); sg.name = 'scatter'; root.add(sg); st.scatterG = sg;
    var Y0 = st.drive.yaw, cy0 = Math.cos(Y0), sy0 = Math.sin(Y0);
    statics.forEach(function (o) {
      var lx = cy0 * o.x - sy0 * o.z, lz = sy0 * o.x + cy0 * o.z;
      if (Math.abs(lx) < 4.4) lx = (lx < 0 ? -1 : 1) * (4.4 + Math.abs(lx) * 0.6);
      o.lx = lx; o.lz = lz;
    });
    var IM = {};
    ['J', 'A', 'R'].forEach(function (k) {
      var list = statics.filter(function (o) { return o.m === k; });
      if (!list.length) return;
      var im = instanced({ J: GJ, A: GA, R: GR }[k], list.length, 'static' + k);
      list.forEach(function (o, i) {
        o.i = i; o.im = im;
        _c.copy(o.c).lerp(HAZE, o.hk); im.setColorAt(i, _c);
      });
      sg.add(im); IM[k] = im;
    });
    var dm = new THREE.Object3D(), SW = 48, _cw = V3();
    function placeStatics() {
      for (var i = 0; i < statics.length; i++) {
        var o = statics[i], z = ((o.lz - st.s + SW) % (2 * SW) + 2 * SW) % (2 * SW) - SW;
        // fade out at the wrap ends and as one slides past the camera, so nothing pops or fills the lens
        var cxw = Math.cos(st.drive.yaw) * o.lx + Math.sin(st.drive.yaw) * z, czw = -Math.sin(st.drive.yaw) * o.lx + Math.cos(st.drive.yaw) * z;
        var camD = Math.hypot(cxw - _cw.x, czw - _cw.z);
        var s = Math.max(1e-4, o.pop * smooth01((SW - Math.abs(z)) / 6) * smooth01((camD - 2.2) / 2.4)) * o.s;
        dm.position.set(o.lx, 0, z); dm.rotation.set(0, o.ry, 0);
        dm.scale.set(s, s * (o.sq || 1), s); dm.updateMatrix();
        o.im.setMatrixAt(o.i, dm.matrix);
      }
      Object.keys(IM).forEach(function (k) { IM[k].instanceMatrix.needsUpdate = true; });
    }

    // ---- treadmill (turns with his yaw; scrolls with drive.speed) ----
    var tread = new THREE.Group(); tread.name = 'tread'; root.add(tread); st.tread = tread;
    var PN = 24, patchG = new THREE.PlaneGeometry(2 * HZ, 2 * HZ, PN, PN); patchG.rotateX(-Math.PI / 2);
    var patchCol = new Float32Array(patchG.attributes.position.count * 4);
    patchG.setAttribute('color', new THREE.BufferAttribute(patchCol, 4));
    patchG.attributes.uv.setUsage(THREE.DynamicDrawUsage);
    var patch = new THREE.Mesh(patchG, basic({ map: texDirt, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    patch.renderOrder = -2; patch.position.y = 0.002; patch.frustumCulled = false; tread.add(patch);
    var pathG = new THREE.PlaneGeometry(0.95, 2 * HZ, 1, 24); pathG.rotateX(-Math.PI / 2);
    var pathCol = new Float32Array(pathG.attributes.position.count * 4);
    pathG.setAttribute('color', new THREE.BufferAttribute(pathCol, 4));
    var path = new THREE.Mesh(pathG, basic({ map: texPath, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    path.renderOrder = -1; path.position.y = 0.004; path.frustumCulled = false; tread.add(path);
    function fadeR(r) { return 1 - smooth01((r - 2.6) / 1.9); }
    function treadUV() {
      var P = patchG.attributes.position.array, U = patchG.attributes.uv.array, rv = st.rise;
      for (var i = 0, k = 0, c = 0; i < P.length; i += 3, k += 2, c += 4) {
        var x = P[i], z = P[i + 2], r = Math.hypot(x, z);
        U[k] = x / TILE + 0.37; U[k + 1] = (z + st.s) / TILE;
        var a = fadeR(r) * clamp01((rv * 95 - r) / 3);
        patchCol[c] = patchCol[c + 1] = patchCol[c + 2] = 1 - 0.18 * Math.exp(-Math.pow(r / 0.55, 2)); patchCol[c + 3] = a;
      }
      patchG.attributes.uv.needsUpdate = true; patchG.attributes.color.needsUpdate = true;
      var Q = pathG.attributes.position.array, V = pathG.attributes.uv.array;
      for (i = 0, k = 0, c = 0; i < Q.length; i += 3, k += 2, c += 4) {
        var zz = Q[i + 2];
        V[k + 1] = (zz + st.s) / 3;
        pathCol[c] = pathCol[c + 1] = pathCol[c + 2] = 1; pathCol[c + 3] = (1 - smooth01((Math.abs(zz) - 1.6) / 2.6)) * clamp01((rv * 95 - Math.abs(zz)) / 3);
      }
      pathG.attributes.uv.needsUpdate = true; pathG.attributes.color.needsUpdate = true;
    }
    // scrolling props: x (across), g (along, wraps), kind, scale
    var tprops = [];
    (function () {
      var R = rng(5150), nPeb = low ? 18 : 34, nScr = low ? 9 : 16;
      function side(min, max) { return (R() < 0.5 ? -1 : 1) * (min + R() * (max - min)); }
      for (var i = 0; i < nPeb; i++) tprops.push({ k: 'P', x: side(0.32, 3.6), g: R() * LEN, s: 0.022 + R() * 0.03, ry: R() * 6.28, c: lin(R() < 0.6 ? '#9a4630' : '#c07a55') });
      for (i = 0; i < nScr; i++) tprops.push({ k: 'J', x: side(0.7, 3.6), g: R() * LEN, s: 0.22 + R() * 0.2, ry: R() * 6.28, c: JUN[Math.floor(R() * JUN.length)], sq: 0.55, sway: 1 });
      [[-1.6, 1.0, 0.22], [2.3, 4.2, 0.3], [-2.9, 6.6, 0.26], [1.3, 8.0, 0.16]].forEach(function (q) { tprops.push({ k: 'R', x: q[0], g: q[1], s: q[2], ry: q[1], c: lin('#a04a2e'), sq: 0.62 }); });
      [[1.5, 2.4, 0.6], [-2.2, 5.6, 0.55], [2.9, 7.4, 0.5]].forEach(function (q) { tprops.push({ k: 'A', x: q[0], g: q[1], s: q[2], ry: q[1] * 2, c: lin('#86a074'), sway: 0.4 }); });
      [[-2.6, 3.0, 0.62], [3.2, 0.4, 0.75]].forEach(function (q) { tprops.push({ k: 'J', x: q[0], g: q[1], s: q[2], ry: q[1], c: JUN[1] }); });
    })();
    tprops.forEach(function (o, i) { o.pop = 0; o.ph = hash(i, 9) * 6.28; });
    var TIM = {};
    ['P', 'J', 'R', 'A'].forEach(function (k) {
      var list = tprops.filter(function (o) { return o.k === k; });
      var im = instanced({ P: GP, J: GJ, R: GR, A: GA }[k], list.length, 'tread' + k);
      list.forEach(function (o, i) { o.i = i; o.im = im; im.setColorAt(i, o.c); });
      tread.add(im); TIM[k] = im;
    });
    function placeTread() {
      var calm = ctx.reducedMotion;
      for (var i = 0; i < tprops.length; i++) {
        var o = tprops[i], z = ((o.g - st.s) % LEN + LEN) % LEN - HZ, r = Math.hypot(o.x, z);
        var s = Math.max(1e-4, o.pop * fadeR(r) * clamp01((st.rise * 95 - r) / 3)) * o.s;
        dm.position.set(o.x, 0, z);
        dm.rotation.set(0, o.ry, o.sway && !calm ? o.sway * (0.06 * Math.sin(st.t * 1.7 + o.ph) + 0.02 * Math.sin(st.t * 4.3 + o.ph)) : 0);
        dm.scale.set(s, s * (o.sq || 1), s); dm.updateMatrix();
        o.im.setMatrixAt(o.i, dm.matrix);
      }
      Object.keys(TIM).forEach(function (k) { TIM[k].instanceMatrix.needsUpdate = true; });
    }

    // ---- his long evening shadow (soft, static; points away from the sun) ----
    (function () {
      var g = new THREE.CircleGeometry(1, 28), p = g.attributes.position, col = new Float32Array(p.count * 4);
      for (var i = 0; i < p.count; i++) { var r = Math.hypot(p.getX(i), p.getY(i)); col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = 1; col[i * 4 + 3] = 0.26 * (1 - r) * (1 - r); }
      g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.rotateX(-Math.PI / 2);
      g.translate(0, 0, 1);  // starts at the feet, stretches along +z (then turned)
      var m = new THREE.Mesh(g, basic({ color: lin('#3a2340'), vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
      m.scale.set(0.34, 1, 1.7); m.position.y = 0.006; m.renderOrder = 0; m.frustumCulled = false;
      root.add(m); st.longShadow = m;
    })();

    // ---- ambient life: dust motes, a far hawk, heat shimmer ----
    (function () {
      var n = low ? 26 : 52, R = rng(77), P = new Float32Array(n * 3); st.dust = [];
      for (var i = 0; i < n; i++) { st.dust.push([-8 + R() * 16, 0.1 + Math.pow(R(), 1.6) * 2.6, -7 + R() * 9, R() * 6.28]); }
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage));
      st.dustPts = new THREE.Points(g, new THREE.PointsMaterial({ color: lin('#ffd9a8'), size: 2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
      st.dustPts.frustumCulled = false; root.add(st.dustPts);
    })();
    (function () {
      var g = new THREE.BufferGeometry();
      // body + two wing panels (each wing = inner + outer tri so it can bend)
      var P = [0, 0, 0.16, 0.03, 0, -0.14, -0.03, 0, -0.14,
               0, 0, 0.06, 0, 0, -0.06, 0.26, 0, 0.0,   0.26, 0, 0.0, 0, 0, -0.06, 0.5, 0, -0.1,
               0, 0, 0.06, -0.26, 0, 0.0, 0, 0, -0.06,  -0.26, 0, 0.0, -0.5, 0, -0.1, 0, 0, -0.06];
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage));
      var m = new THREE.Mesh(g, basic({ color: lin('#3a2a3a'), side: THREE.DoubleSide, fog: false }));
      m.frustumCulled = false; m.scale.setScalar(1.15); root.add(m); st.hawk = m; st.hawkP = P.slice();
    })();
    (function () {
      var N = 64, P = [], C = [], idx = [];
      for (var i = 0; i <= N; i++) {
        var a = -1.2 + 2.4 * i / N, x = Math.sin(a) * 58, z = -Math.cos(a) * 58;
        P.push(x, 0, z, x, 1.1, z); C.push(1, 1, 1, 0.22, 1, 1, 1, 0);
        if (i) { var b = (i - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4)); g.setIndex(idx);
      var m = new THREE.Mesh(g, basic({ color: lin('#ffc49a'), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0, side: THREE.DoubleSide }));
      m.frustumCulled = false; m.renderOrder = -1; root.add(m); st.shimmer = m;
    })();

    // ---- sun azimuth follows the canvas shape: low on the left, in view, clear of the robot ----
    var hc = new THREE.PerspectiveCamera(), sp = V3();
    function fitSun() {
      var cam = ctx.camera; if (!cam || !ctx.home) return -0.5;
      var hv = ctx.home();
      hc.copy(cam); hc.position.copy(hv.eye); hc.up.set(0, 1, 0); hc.lookAt(hv.target); hc.updateMatrixWorld(true); hc.updateProjectionMatrix();
      // aim for the sun's centre at ~15% across the screen; clamp to a believable left-of-view arc
      var best = -0.5, bestE = 1e9;
      for (var a = -0.12; a >= -0.5; a -= 0.01) {
        sp.set(Math.sin(a) * SUN_R, sunY, -Math.cos(a) * SUN_R).project(hc);
        var e = Math.abs(sp.x + 0.62);
        if (sp.z < 1 && e < bestE) { bestE = e; best = a; }
      }
      return best;
    }
    function applySunAz(a) {
      st.sunAz = a; skyG.rotation.y = -a;
      // long shadow points away from the sun
      st.longShadow.rotation.y = -a;
    }

    // ---- per-frame ----
    st.apply = function () {
      var sk = st.sky;
      st.dome.material.opacity = sk;
      var sunUp = sunY * (0.3 + 0.7 * sk) - (1 - sk) * 3;
      st.sun.position.y = sunUp; st.sun.material.opacity = sk;
      st.halos.forEach(function (h, i) { if (i < 2) h.position.y = sunUp; h.material.opacity = h.userData.op * sk; });
      st.longShadow.material.opacity = st.rise;
      for (var i = 0; i < st.buttes.length; i++) {
        var b = st.buttes[i], k = Math.max(1e-3, b.k);
        b.h.scale.set(1, k, 1); b.h.visible = b.k > 0.002;
      }
    };
    st.statics = statics; st.tprops = tprops;
    st.update = function (dt) {
      var calm = ctx.reducedMotion;
      if (!calm) st.t += dt;
      // composition follows the canvas (resize / phone)
      var cam = ctx.camera, key = cam ? [cam.aspect.toFixed(3), cam.view && cam.view.enabled ? [cam.view.fullWidth, cam.view.offsetX, cam.view.width, cam.view.height].join(',') : '-'].join('|') : '';
      if (key !== st.camKey) { st.camKey = key; applySunAz(fitSun()); }
      tread.rotation.y = st.drive.yaw; sg.rotation.y = st.drive.yaw;
      if (ctx.camera) { _cw.copy(ctx.camera.position); root.worldToLocal(_cw); }
      st.s += (st.drive.speed || 0) * dt;
      if (st.s > 2760) st.s -= 2760;                                    // keep precision: 2760 = 690 tiles = 920 dash repeats = 300 prop wraps
      treadUV(); placeTread();
      var fy = st.drive.yaw, fc = Math.cos(fy), fs = Math.sin(fy);      // floor uv = the patch's uv at the same spot: no seam
      st.texFloor.matrix.set(fc, -fs, 0.37, fs, fc, st.s / TILE, 0, 0, 1);
      if (st.rise !== st.lastRise) { revealFloor(); st.lastRise = st.rise; }
      placeStatics(); st.placed = true;
      st.apply();
      var tt = st.t, sk = st.sky;
      // ambient: cloud drift, dust, hawk, shimmer (frozen under reduced motion)
      st.clouds.forEach(function (m, i) {
        var u = m.userData; m.position.x = u.x0 + (calm ? 0 : ((tt * u.sp + 40) % 80) - 40) * 0.6;
        m.material.opacity = u.op * sk * (1 - smooth01((Math.abs(m.position.x) - 50) / 12));
      });
      var pa = st.dustPts.geometry.attributes.position;
      for (var j = 0; j < st.dust.length; j++) {
        var d = st.dust[j], x = d[0] + (calm ? 0 : ((tt * 0.22 + d[3] * 2.5) % 16));
        if (x > 8) x -= 16;
        pa.setXYZ(j, x, d[1] + (calm ? 0 : Math.sin(tt * 0.6 + d[3]) * 0.25), d[2] + (calm ? 0 : Math.cos(tt * 0.4 + d[3]) * 0.25));
      }
      pa.needsUpdate = true;
      st.dustPts.material.opacity = 0.4 * sk;
      var hk = st.hawk, ha = calm ? 1.2 : tt * 0.26, flap = calm ? 0 : Math.max(0, Math.sin(tt * 0.5)) > 0.8 ? Math.sin(tt * 9) : 0.08;
      hk.position.set(-7 + Math.cos(ha) * 4.5, 10.5 + Math.sin(ha * 0.5) * 0.5, -27 + Math.sin(ha) * 2.2);
      hk.rotation.set(0, -ha + Math.PI, Math.PI * 0.12 * Math.cos(ha));
      var HP = hk.geometry.attributes.position.array, P0 = st.hawkP;
      for (var q = 9; q < P0.length; q += 3) HP[q + 1] = P0[q + 1] + Math.abs(P0[q]) * (flap * 0.45);
      hk.geometry.attributes.position.needsUpdate = true;
      hk.visible = sk > 0.3;
      var sh = st.shimmer, SP = sh.geometry.attributes.position.array;
      if (!calm) for (var w = 4; w < SP.length; w += 6) SP[w] = 1.1 + 0.35 * Math.sin(tt * 2.1 + w * 0.37) * Math.sin(tt * 0.7 + w * 0.11);
      sh.geometry.attributes.position.needsUpdate = !calm;
      sh.material.opacity = sk * (calm ? 0.7 : 0.6 + 0.25 * Math.sin(tt * 1.3));
    };
    return st;
  }

  function setAllPops(st, v) { st.statics.forEach(function (p) { p.pop = v; }); st.tprops.forEach(function (p) { p.pop = v; }); st.buttes.forEach(function (b) { b.k = v; }); }
  function byDist(list) { return list.slice().sort(function (a, b) { return a.d - b.d; }); }

  window.HeroStage.registerScene('hill', {
    followOrbit: true,                                              // the desert turns with the drag-orbit
    skins: ['base'],
    build: build,
    enter: function (ctx, st, done) {
      if (ctx.reducedMotion) { st.rise = 1; st.sky = 1; setAllPops(st, 1); st.popping = true; st.update(0); st.popping = false; done(); return; }
      st.popping = true;
      st.tprops.forEach(function (p) { p.d = Math.hypot(p.x, ((p.g - st.s) % LEN + LEN) % LEN - HZ); });
      anim(ctx, st, { sky: 1 }, { dur: 1.1, ease: 'outQuad' });
      anim(ctx, st, { rise: 1 }, { dur: 1.3, delay: 0.02, ease: 'outExpo', onDone: function () { st.popping = false; st.update(0); done(); } });
      anim(ctx, st.buttes, { k: 1 }, { dur: 0.6, delay: 0.15, stagger: 0.045, ease: 'outBack' });
      anim(ctx, byDist(st.tprops), { pop: 1 }, { dur: 0.45, delay: 0.12, stagger: 0.006, ease: 'spring' });
      anim(ctx, byDist(st.statics), { pop: 1 }, { dur: 0.45, delay: 0.25, stagger: 0.004, ease: 'outBack' });
    },
    exit: function (ctx, st, done) {
      if (ctx.reducedMotion) { done(); return; }
      st.popping = true;
      anim(ctx, byDist(st.statics).reverse(), { pop: 0 }, { dur: 0.18, stagger: 0.0015, ease: 'inQuad' });
      anim(ctx, byDist(st.tprops).reverse(), { pop: 0 }, { dur: 0.18, stagger: 0.002, ease: 'inQuad' });
      anim(ctx, st.buttes.slice().reverse(), { k: 0 }, { dur: 0.3, stagger: 0.02, ease: 'inQuad' });
      anim(ctx, st, { sky: 0 }, { dur: 0.55, ease: 'inQuad' });
      anim(ctx, st, { rise: 0 }, { dur: 0.6, delay: 0.05, ease: 'inQuad', onDone: done });
    },
    update: function (dt, t, ctx, st) { st.update(dt); },
    look: { background: ['#2c3068', '#e89878'], fog: { color: '#c47e6c', near: 24, far: 140 }, exposure: 1.0, rim: 0.9, shadow: true }
  });
})();
