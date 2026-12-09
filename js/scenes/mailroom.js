/* Scene: mailroom — a law-school course office at night (character "Registrar", skin bulk).
 * Walls of wooden pigeonholes with paper slips, stacked course folders, a big sorting table,
 * a rolling mail cart, warm desk lamps pooling light, a tall window with a cool night outside.
 * Plain script; registers with HeroStage (see /home/claude/3d/SCENE_API.md). three.js r147. */
(function () {
  'use strict';
  var HS = window.HeroStage;
  if (!HS || typeof HS.registerScene !== 'function') return;

  // ---------------------------------------------------------------- shared helpers
  function lin(h) { return new THREE.Color(h).convertSRGBToLinear(); }
  function rng(seed) {
    var a = seed >>> 0;
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function seg(t, a, d) { return clamp01((t - a) / d); }
  function eo(x) { return 1 - Math.pow(1 - x, 3); }
  function ei(x) { return x * x * x; }
  function eback(x) { var c1 = 1.7, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
  function smooth(x) { x = clamp01(x); return x * x * (3 - 2 * x); }

  // Batches boxes / small geometries into one vertex-coloured mesh per material.
  function Kit() {
    this.b = {};
    this.M = new THREE.Matrix4();          // current frame (set with at())
    this.box1 = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler();
    this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._v = new THREE.Vector3(); this._n3 = new THREE.Matrix3();
    this.cc = {};
  }
  Kit.prototype.col = function (h) { return this.cc[h] || (this.cc[h] = lin(h)); };
  Kit.prototype.at = function (x, y, z, ry) {
    this._e.set(0, ry || 0, 0); this._q.setFromEuler(this._e);
    this.M.compose(this._p.set(x || 0, y || 0, z || 0), this._q, this._s.set(1, 1, 1)); return this;
  };
  Kit.prototype.add = function (name, geo, m, col, jit) {
    var b = this.b[name] || (this.b[name] = { p: [], n: [], c: [] });
    var g = geo.index ? geo.toNonIndexed() : geo, pos = g.attributes.position, nor = g.attributes.normal;
    var mm = this._m.multiplyMatrices(this.M, m), nm = this._n3.getNormalMatrix(mm), v = this._v;
    var c = typeof col === 'string' ? this.col(col) : col, k = 1 + (jit || 0);
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mm); b.p.push(v.x, v.y, v.z);
      if (nor) { v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); b.n.push(v.x, v.y, v.z); } else b.n.push(0, 1, 0);
      b.c.push(c.r * k, c.g * k, c.b * k);
    }
    if (g !== geo) g.dispose();
  };
  // box: size w,h,d; position = centre-bottom (y is the bottom face); rotations in radians
  Kit.prototype.box = function (name, w, h, d, x, y, z, col, ry, rx, rz, jit) {
    this._e.set(rx || 0, ry || 0, rz || 0); this._q.setFromEuler(this._e);
    var m = new THREE.Matrix4().compose(this._p.set(x, y + h / 2, z), this._q, this._s.set(w, h, d));
    this.add(name, this.box1, m, col, jit);
  };
  Kit.prototype.geo = function (name, geo, x, y, z, col, ry, rx, rz, sx, sy, sz) {
    this._e.set(rx || 0, ry || 0, rz || 0); this._q.setFromEuler(this._e);
    var m = new THREE.Matrix4().compose(this._p.set(x, y, z), this._q, this._s.set(sx || 1, sy || sx || 1, sz || sx || 1));
    this.add(name, geo, m, col);
  };
  Kit.prototype.flush = function (name, mat, parent) {
    var b = this.b[name]; if (!b) return null;
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
    g.computeBoundingSphere();
    var mesh = new THREE.Mesh(g, mat); mesh.name = name; parent.add(mesh); delete this.b[name]; return mesh;
  };
  Kit.prototype.done = function () { this.box1.dispose(); };

  function addAt(parent, o, x, y, z) { o.position.set(x, y, z); parent.add(o); return o; }
  function canvasTex(w, h, draw) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 2; return t;
  }

  // ------------------------------------------------------------------- build
  var W_BACK = -10;           // back wall plane (inner face)
  var CELL_W = 0.46, CELL_H = 0.42, CELL_D = 0.5;

  function build(ctx) {
    var root = ctx.root, low = ctx.quality === 'low', R = rng(20261204);
    var S = { mats: [], lights: [], lamps: [], slips: [], drops: [], motes: null, t: 0, k: 0, vis: 0, out: 0, boost: 0, boostT: 0, entering: false };
    var K = new Kit();

    function track(m, kind) { m.userData.c0 = m.color.clone(); m.userData.kind = kind || 'solid'; m.userData.k = 1; S.mats.push(m); return m; }
    var matWood = track(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0 }));

    // ---------- floor: planks running toward the viewer + a rug under the robot (rug top = y 0)
    var FY = -0.012;
    var plank = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).toNonIndexed();
    for (var px = -17; px < 17; px += 0.56) {
      var z0 = -10.3 + R() * -0.5;
      while (z0 < 13) {
        var len = 2.2 + R() * 3.2, z1 = Math.min(13, z0 + len);
        var j = (R() - 0.5) * 0.22;
        K.geo('wood', plank, px + 0.28, FY, (z0 + z1) / 2, '#3a271b', 0, 0, 0, 0.54, 1, z1 - z0 - 0.02);
        K.b.wood.c.splice(-18, 18); // recolour last quad with jitter
        var cj = K.col('#3a271b'); for (var q = 0; q < 6; q++) K.b.wood.c.push(cj.r * (1 + j), cj.g * (1 + j), cj.b * (1 + j));
        z0 = z1;
      }
    }
    plank.dispose();
    // rug: deep oxblood with a muted gold border, top face exactly at y = 0
    K.box('wood', 3.6, 0.012, 2.7, 0, -0.012, 0.25, '#5a4128');
    K.box('wood', 3.3, 0.0121, 2.4, 0, -0.0121, 0.25, '#3b1518');

    // ---------- walls
    var WALL = '#202a2e', WAIN = '#3a2618', TRIM = '#4a3220';
    function wallRun(x0, x1, zf, dir, holes) {
      // dir = +1 wall faces +z (back wall), -1 faces -z (front wall); holes [{x0,x1,y0,y1}]
      var zc = zf - dir * 0.15;
      var xs = [x0]; holes.forEach(function (h) { xs.push(h.x0, h.x1); }); xs.push(x1);
      for (var i = 0; i < xs.length; i += 2) if (xs[i + 1] > xs[i]) K.box('wood', xs[i + 1] - xs[i], 9, 0.3, (xs[i] + xs[i + 1]) / 2, 0, zc, WALL);
      holes.forEach(function (h) {
        if (h.y0 > 0) K.box('wood', h.x1 - h.x0, h.y0, 0.3, (h.x0 + h.x1) / 2, 0, zc, WALL);
        K.box('wood', h.x1 - h.x0, 9 - h.y1, 0.3, (h.x0 + h.x1) / 2, h.y1, zc, WALL);
      });
      // wainscot + chair rail + skirting, broken by door holes (y0 == 0)
      var wx = [x0]; holes.forEach(function (h) { if (h.y0 < 1.2) wx.push(h.x0 - 0.12, h.x1 + 0.12); }); wx.push(x1);
      for (i = 0; i < wx.length; i += 2) {
        var a = wx[i], b = wx[i + 1]; if (b <= a) continue;
        K.box('wood', b - a, 1.15, 0.06, (a + b) / 2, 0, zf + dir * 0.03, WAIN);
        K.box('wood', b - a, 0.07, 0.1, (a + b) / 2, 1.13, zf + dir * 0.05, TRIM);
        K.box('wood', b - a, 0.14, 0.09, (a + b) / 2, 0, zf + dir * 0.045, '#24170f');
        for (var px2 = a + 0.25; px2 + 0.9 < b; px2 += 1.15) K.box('wood', 0.9, 0.7, 0.03, px2 + 0.45, 0.25, zf + dir * 0.075, '#432c1c');
      }
      K.box('wood', x1 - x0, 0.22, 0.2, (x0 + x1) / 2, 8.8, zf + dir * 0.02, TRIM);   // crown
    }
    var WIN = { x0: -11.6, x1: -7.6, y0: 1.5, y1: 6.1 };
    var DOOR = { x0: -2.35, x1: -0.05, y0: 0, y1: 3.2 };
    wallRun(-17, 17, W_BACK, 1, [WIN, DOOR]);
    wallRun(-17, 17, 12, -1, [{ x0: 2, x1: 4.3, y0: 0, y1: 3.2 }]);
    // side walls (rotated runs, built straight then turned)
    K.at(-17, 0, 1, Math.PI / 2); wallRun(-12, 12, 0, 1, []); K.at(17, 0, 1, -Math.PI / 2); wallRun(-12, 12, 0, 1, []); K.at(0, 0, 0, 0);

    // ---------- back door (dark double door: the calm zone right behind the robot)
    (function () {
      var cx = (DOOR.x0 + DOOR.x1) / 2, w = DOOR.x1 - DOOR.x0, z = W_BACK - 0.06;
      K.box('wood', w + 0.36, 3.42, 0.12, cx, 0, W_BACK + 0.02, TRIM);
      K.box('wood', w, 3.2, 0.06, cx, 0, z, '#1d130d');
      [-1, 1].forEach(function (s) {
        var lx = cx + s * w / 4;
        K.box('wood', w / 2 - 0.12, 1.1, 0.05, lx, 0.35, z + 0.04, '#26190f');
        K.box('wood', w / 2 - 0.12, 1.3, 0.05, lx, 1.7, z + 0.04, '#26190f');
        K.box('wood', 0.05, 0.05, 0.08, cx + s * 0.1, 1.45, z + 0.07, '#8a6a3a');
      });
    })();

    // ---------- window with the night outside
    var nightTex = canvasTex(512, 512, function (g, w, h) {
      var gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#08122a'); gr.addColorStop(0.55, '#16305a'); gr.addColorStop(1, '#2b4a74');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      var r2 = rng(7); g.fillStyle = 'rgba(220,230,255,0.8)';
      for (var i = 0; i < 70; i++) { var sx = r2() * w, sy = r2() * h * 0.5, ss = r2() < 0.15 ? 2 : 1; g.fillRect(sx, sy, ss, ss); }
      var mg = g.createRadialGradient(370, 120, 0, 370, 120, 90); mg.addColorStop(0, 'rgba(210,225,255,0.55)'); mg.addColorStop(1, 'rgba(210,225,255,0)');
      g.fillStyle = mg; g.fillRect(250, 20, 240, 220);
      g.fillStyle = '#dfe8ff'; g.beginPath(); g.arc(370, 120, 26, 0, Math.PI * 2); g.fill();
      // far campus silhouettes
      g.fillStyle = '#132644';
      [[0, 300, 130], [120, 330, 90], [190, 270, 120], [300, 310, 100], [390, 280, 140]].forEach(function (b) { g.fillRect(b[0], b[1], b[2], h); });
      g.fillStyle = '#0b1830';
      [[-10, 360, 170], [150, 340, 60], [200, 380, 160], [350, 350, 70], [420, 330, 110]].forEach(function (b) { g.fillRect(b[0], b[1], b[2], h); });
      g.beginPath(); g.moveTo(215, 380); g.lineTo(285, 315); g.lineTo(355, 380); g.fill();          // gable
      g.fillRect(275, 250, 20, 70); g.beginPath(); g.moveTo(270, 252); g.lineTo(285, 215); g.lineTo(300, 252); g.fill(); // spire
      for (i = 0; i < 46; i++) {
        var lx = r2() * w, ly = 350 + r2() * 140; if (r2() < 0.55) continue;
        g.fillStyle = r2() < 0.8 ? 'rgba(255,196,110,0.85)' : 'rgba(170,210,255,0.8)'; g.fillRect(lx, ly, 6, 9);
      }
      // trees
      g.fillStyle = '#060d1c';
      for (i = 0; i < 9; i++) { var tx = i * 62 + r2() * 30, tr = 34 + r2() * 26; g.beginPath(); g.arc(tx, 470 - r2() * 20, tr, 0, Math.PI * 2); g.fill(); }
      g.fillRect(0, 470, w, h);
    });
    var night = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 5.2), track(new THREE.MeshBasicMaterial({ map: nightTex, fog: false }), 'glow'));
    night.position.set((WIN.x0 + WIN.x1) / 2, (WIN.y0 + WIN.y1) / 2, W_BACK - 0.45); root.add(night);
    (function () {
      var cx = (WIN.x0 + WIN.x1) / 2, w = WIN.x1 - WIN.x0, hgt = WIN.y1 - WIN.y0, z = W_BACK - 0.2;
      // reveal + frame + sill + mullions (2 x 3 panes)
      K.box('wood', 0.14, hgt, 0.32, WIN.x0 + 0.07, WIN.y0, W_BACK - 0.16, '#2a1c13');
      K.box('wood', 0.14, hgt, 0.32, WIN.x1 - 0.07, WIN.y0, W_BACK - 0.16, '#2a1c13');
      K.box('wood', w, 0.14, 0.32, cx, WIN.y1 - 0.14, W_BACK - 0.16, '#2a1c13');
      K.box('wood', w + 0.4, 0.1, 0.42, cx, WIN.y0 - 0.06, W_BACK + 0.06, TRIM);
      K.box('wood', 0.09, hgt, 0.08, cx, WIN.y0, z, '#2a1c13');
      for (var r = 1; r < 3; r++) K.box('wood', w, 0.08, 0.08, cx, WIN.y0 + hgt * r / 3, z, '#2a1c13');
      K.box('wood', w + 0.3, 0.16, 0.12, cx, WIN.y1, W_BACK + 0.03, TRIM);
    })();
    // moonlight: a soft shaft from the window and a pane pattern on the floor (vertex-colour fade, additive)
    var moonCol = lin('#6d8fd0');
    function quadFade(pts, cols) {
      var g = new THREE.BufferGeometry(), p = [], c = [];
      [[0, 1, 2], [0, 2, 3]].forEach(function (t) { t.forEach(function (i) { p.push(pts[i][0], pts[i][1], pts[i][2]); c.push(cols[i] * moonCol.r, cols[i] * moonCol.g, cols[i] * moonCol.b); }); });
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      return g;
    }
    var addMat = function (op) { return track(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true }), 'fx'); };
    var shaftMat = addMat(0.32), patchMat = addMat(0.55);
    var shaft = new THREE.Group(); root.add(shaft);
    var dx = 2.6, dz = 6.4;   // moon direction: falls to +x, +z
    [[WIN.y0 + 0.1, WIN.y1 - 0.1]].forEach(function () {
      var x0 = WIN.x0 + 0.2, x1 = WIN.x1 - 0.2, zt = W_BACK + 0.1;
      // two slanted sheets (top edge / bottom edge) + floor patch
      shaft.add(new THREE.Mesh(quadFade([[x0, WIN.y1, zt], [x1, WIN.y1, zt], [x1 + dx, 0.02, zt + dz], [x0 + dx, 0.02, zt + dz]], [1, 1, 0.15, 0.15]), shaftMat));
      shaft.add(new THREE.Mesh(quadFade([[x0, WIN.y0, zt], [x1, WIN.y0, zt], [x1 + dx * 0.4, 0.02, zt + dz * 0.25], [x0 + dx * 0.4, 0.02, zt + dz * 0.25]], [0.8, 0.8, 0.3, 0.3]), shaftMat));
      var fx0 = x0 + dx * 0.4, fz0 = zt + dz * 0.25, fx1 = x0 + dx, fz1 = zt + dz, wpx = x1 - x0;
      // 2 x 2 bright panes on the floor (mullion gaps between)
      for (var a = 0; a < 2; a++) for (var b2 = 0; b2 < 2; b2++) {
        var u0 = a / 2 + 0.03, u1 = (a + 1) / 2 - 0.03, v0 = b2 / 2 + 0.04, v1 = (b2 + 1) / 2 - 0.04;
        var P = function (u, v) { return [fx0 + (fx1 - fx0) * v + wpx * u, 0.004, fz0 + (fz1 - fz0) * v]; };
        shaft.add(new THREE.Mesh(quadFade([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], [0.9 - v0 * 0.6, 0.9 - v0 * 0.6, 0.9 - v1 * 0.6, 0.9 - v1 * 0.6]), patchMat));
      }
    });

    // ---------- pigeonhole walls
    var SLIP_COLS = ['#d9d0bb', '#e0d6bf', '#d6c98f', '#a9bfd2', '#d1a7a0', '#a9c4a4', '#cfc6ae'];
    var slipList = [];
    function pigeon(cx, cols, rows, order0) {
      var W = cols * CELL_W, H0 = 1.05, H = rows * CELL_H, zb = W_BACK, zf = W_BACK + CELL_D, x0 = cx - W / 2;
      // base cabinet with drawers
      K.box('wood', W + 0.1, 1.0, 0.78, cx, 0, zb + 0.39, '#3d281a');
      K.box('wood', W + 0.26, 0.06, 0.88, cx, 1.0, zb + 0.44, '#5a3b24');
      var nd = Math.round(cols / 2);
      for (var d = 0; d < nd; d++) {
        var dw = W / nd, dxc = x0 + dw * (d + 0.5);
        K.box('wood', dw - 0.08, 0.36, 0.04, dxc, 0.52, zb + 0.79, '#4a3120', 0, 0, 0, (R() - 0.5) * 0.1);
        K.box('wood', dw - 0.08, 0.36, 0.04, dxc, 0.1, zb + 0.79, '#4a3120', 0, 0, 0, (R() - 0.5) * 0.1);
        K.box('wood', 0.16, 0.04, 0.04, dxc, 0.76, zb + 0.82, '#9c7a45');
        K.box('wood', 0.16, 0.04, 0.04, dxc, 0.34, zb + 0.82, '#9c7a45');
      }
      // cells
      K.box('wood', W, H, 0.04, cx, H0, zb + 0.02, '#20140c');
      for (var r = 0; r <= rows; r++) K.box('wood', W + 0.04, 0.035, CELL_D, cx, H0 + r * CELL_H - 0.0175, zb + CELL_D / 2, '#5b3c25', 0, 0, 0, (R() - 0.5) * 0.12);
      for (var c = 0; c <= cols; c++) K.box('wood', (c === 0 || c === cols) ? 0.08 : 0.035, H, CELL_D, x0 + c * CELL_W, H0, zb + CELL_D / 2, '#4e3320', 0, 0, 0, (R() - 0.5) * 0.12);
      K.box('wood', W + 0.3, 0.16, CELL_D + 0.14, cx, H0 + H, zb + CELL_D / 2 + 0.04, '#5a3b24');
      K.box('wood', W + 0.4, 0.06, CELL_D + 0.2, cx, H0 + H + 0.16, zb + CELL_D / 2 + 0.06, '#6a4529');
      // card holders under each cell + slips inside
      for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) {
        var ccx = x0 + (c + 0.5) * CELL_W, cy = H0 + r * CELL_H;
        K.box('wood', 0.15, 0.045, 0.012, ccx, cy + 0.005, zf + 0.004, '#b8a77e');
        if (R() < 0.22) continue;
        var n = R() < 0.35 ? 2 : 1;
        for (var s = 0; s < n; s++) {
          var flat = R() < 0.3;
          slipList.push({
            x: ccx + (R() - 0.5) * 0.08, y: cy + 0.02, z: zf - 0.16 + s * 0.05 + R() * 0.04,
            flat: flat, rx: flat ? 0 : -0.12 - R() * 0.25, ry: (R() - 0.5) * 0.2, rz: (R() - 0.5) * 0.12, sy: flat ? 0.02 + s * 0.02 : 0,
            col: SLIP_COLS[(R() * SLIP_COLS.length) | 0], order: order0 + (c + R() * 2.5) / cols, ph: R() * 6.28
          });
        }
      }
    }
    pigeon(-4.75, 9, 8, 0.0);
    pigeon(3.3, 9, 8, 0.25);
    pigeon(7.9, 9, 8, 0.45);
    // brass-plate sign above the middle unit
    var signTex = canvasTex(512, 96, function (g, w, h) {
      g.fillStyle = '#6e5329'; g.fillRect(0, 0, w, h); g.fillStyle = '#8f6f37'; g.fillRect(6, 6, w - 12, h - 12);
      g.fillStyle = '#2a1c0e'; g.font = 'bold 52px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('COURSE OFFICE', w / 2, h / 2 + 3);
    });
    var sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.41), track(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.5, metalness: 0.3 })));
    sign.position.set(5.6, 5.3, W_BACK + 0.62); root.add(sign);

    // slips: one instanced mesh, slide into their cells on enter
    if (low) slipList = slipList.filter(function (s, i) { return i % 2 === 0; });
    var slipGeo = new THREE.BoxGeometry(0.33, 0.25, 0.012); slipGeo.translate(0, 0.125, 0);
    var slipMat = track(new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9, metalness: 0 }));
    var slips = new THREE.InstancedMesh(slipGeo, slipMat, slipList.length);
    slipList.forEach(function (s, i) { slips.setColorAt(i, lin(s.col)); });
    slips.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(slips); S.slips = slipList; S.slipMesh = slips;

    // ---------- shelving at the far right: binders + archive boxes
    (function () {
      var x0 = 10.7, x1 = 14.9, cx = (x0 + x1) / 2, w = x1 - x0;
      K.box('wood', 0.08, 5.0, 0.6, x0, 0, W_BACK + 0.3, '#3d281a'); K.box('wood', 0.08, 5.0, 0.6, x1, 0, W_BACK + 0.3, '#3d281a');
      var BIND = ['#3d5a80', '#7a3b34', '#4b6b4a', '#8a7344', '#2f3f57', '#5d4a6e'];
      for (var r = 0; r < 5; r++) {
        var y = 0.1 + r * 1.0; K.box('wood', w, 0.05, 0.6, cx, y - 0.05, W_BACK + 0.3, '#4d3321');
        var x = x0 + 0.1;
        while (x < x1 - 0.3) {
          if (r % 2 === 1 && R() < 0.5) { K.box('wood', 0.62, 0.42, 0.5, x + 0.31, y, W_BACK + 0.3, '#a38a63', 0, 0, 0, 0.03); K.box('wood', 0.64, 0.05, 0.52, x + 0.31, y + 0.42, W_BACK + 0.3, '#b49b70'); x += 0.68; continue; }
          var bw = 0.09 + R() * 0.05, bh = 0.62 + R() * 0.2, lean = R() < 0.08 ? 0.25 : 0;
          K.box('wood', bw, bh, 0.42, x + bw / 2, y, W_BACK + 0.32, BIND[(R() * BIND.length) | 0], 0, 0, -lean, (R() - 0.5) * 0.3);
          x += bw + 0.012 + lean * 0.4;
        }
      }
      K.box('wood', w + 0.1, 0.08, 0.64, cx, 5.0, W_BACK + 0.3, '#5a3b24');
    })();
    // tall bookcase left of the window
    (function () {
      var x0 = -16.6, x1 = -12.4, cx = (x0 + x1) / 2, w = x1 - x0;
      K.box('wood', w, 4.2, 0.55, cx, 0, W_BACK + 0.28, '#30201a');
      for (var r = 0; r < 4; r++) {
        var y = 0.2 + r * 1.0, x = x0 + 0.15;
        while (x < x1 - 0.7) { K.box('wood', 0.6, 0.38, 0.45, x + 0.3, y, W_BACK + 0.36, '#9a8260', 0, 0, 0, 0.05); K.box('wood', 0.2, 0.08, 0.01, x + 0.3, y + 0.2, W_BACK + 0.59, '#e0d8c4'); x += 0.66; }
      }
    })();

    // ---------- folders (instanced: stacks on the table, the floor and the cart)
    var FCOL = ['#c9a66b', '#c9a66b', '#d1b07a', '#3d5a80', '#9b3d36', '#5a7d5a', '#c9a66b', '#b89a62'];
    var folderList = [];
    function stack(x, y, z, n, ry, w, d, drop) {
      for (var i = 0; i < n; i++) folderList.push({ x: x + (R() - 0.5) * 0.05, y: y + i * 0.038, z: z + (R() - 0.5) * 0.05, ry: ry + (R() - 0.5) * 0.18, w: w || 0.52, d: d || 0.38, col: FCOL[(R() * FCOL.length) | 0], drop: drop });
    }

    // ---------- sorting table (midground right)
    var TX = 3.5, TZ = -4.7, TRY = -0.07;
    K.at(TX, 0, TZ, TRY);
    K.box('wood', 4.6, 0.09, 2.0, 0, 0.9, 0, '#5c3d26');
    K.box('wood', 4.4, 0.16, 1.8, 0, 0.74, 0, '#3f2a1b');
    [[-2.1, -0.85], [2.1, -0.85], [-2.1, 0.85], [2.1, 0.85]].forEach(function (p) { K.box('wood', 0.12, 0.76, 0.12, p[0], 0, p[1], '#3a2618'); });
    K.box('wood', 4.2, 0.05, 1.6, 0, 0.22, 0, '#3f2a1b');
    // mail trays on the table
    [[-0.9, 0.15, 0.2], [-0.2, 0.25, -0.1], [0.55, -0.35, 0.05]].forEach(function (p) {
      K.box('wood', 0.62, 0.02, 0.46, p[0], 0.99, p[1], '#2e3338', p[2]);
      K.box('wood', 0.62, 0.12, 0.02, p[0], 0.99, p[1] - 0.22, '#3a4047', p[2]); K.box('wood', 0.62, 0.12, 0.02, p[0], 0.99, p[1] + 0.22, '#3a4047', p[2]);
      K.box('wood', 0.02, 0.12, 0.46, p[0] - 0.3, 0.99, p[1], '#3a4047', p[2]); K.box('wood', 0.02, 0.12, 0.46, p[0] + 0.3, 0.99, p[1], '#3a4047', p[2]);
      K.box('wood', 0.5, 0.06, 0.36, p[0], 1.01, p[1], '#d6cdb6', p[2] + 0.05);
    });
    // loose sheets
    for (var ls = 0; ls < 6; ls++) K.box('wood', 0.3, 0.006, 0.4, 1.0 + R() * 1.0, 0.99, -0.6 + R() * 1.0, '#d9d0bb', R() * 3);
    K.at(0, 0, 0, 0);
    var tm = new THREE.Matrix4().makeRotationY(TRY).setPosition(TX, 0, TZ), tv = new THREE.Vector3();
    function onTable(x, z) { return tv.set(x, 0, z).applyMatrix4(tm); }
    [[-1.7, -0.45, 9], [-1.65, 0.4, 13], [1.25, 0.55, 7], [1.95, -0.45, 11], [-1.0, 0.65, 5]].forEach(function (p, i) {
      var w = onTable(p[0], p[1]); stack(w.x, 0.995, w.z, low ? Math.ceil(p[2] / 2) : p[2], TRY + (i % 2) * 0.3, 0.52, 0.38, true);
    });
    // stool
    (function () {
      var x = 6.2, z = -3.4;
      K.geo('wood', new THREE.CylinderGeometry(0.3, 0.3, 0.07, 10), x, 0.74, z, '#5c3d26');
      for (var a = 0; a < 3; a++) { var an = a * 2.094; K.box('wood', 0.05, 0.74, 0.05, x + Math.cos(an) * 0.2, 0, z + Math.sin(an) * 0.2, '#3a2618', 0, Math.sin(an) * 0.12, -Math.cos(an) * 0.12); }
    })();

    // ---------- left desk with a monitor and a lamp
    var DX = -5.4, DZ = -3.6, DRY = 0.3;
    K.at(DX, 0, DZ, DRY);
    K.box('wood', 2.3, 0.07, 1.05, 0, 0.8, 0, '#55392a');
    K.box('wood', 0.7, 0.8, 0.95, -0.75, 0, 0, '#3d281a'); K.box('wood', 0.7, 0.8, 0.95, 0.75, 0, 0, '#3d281a');
    for (var dd = 0; dd < 3; dd++) { K.box('wood', 0.6, 0.22, 0.03, -0.75, 0.06 + dd * 0.25, 0.48, '#4a3120'); K.box('wood', 0.12, 0.03, 0.03, -0.75, 0.2 + dd * 0.25, 0.5, '#9c7a45'); }
    K.box('wood', 0.25, 0.04, 0.2, 0.25, 0.87, -0.2, '#26292d');
    K.box('wood', 0.06, 0.32, 0.05, 0.25, 0.87, -0.22, '#26292d');
    K.box('wood', 0.86, 0.54, 0.05, 0.25, 1.1, -0.2, '#1e2124');
    K.box('wood', 0.62, 0.04, 0.2, 0.15, 0.87, 0.2, '#2a2d31');
    K.box('wood', 0.3, 0.006, 0.4, -0.55, 0.87, 0.1, '#d9d0bb', 0.3);
    K.box('wood', 0.3, 0.006, 0.4, -0.5, 0.876, 0.05, '#cfc6ae', -0.2);
    K.geo('wood', new THREE.CylinderGeometry(0.06, 0.05, 0.13, 8), 0.75, 0.935, 0.25, '#9b3d36');
    K.at(0, 0, 0, 0);
    var dmat = new THREE.Matrix4().makeRotationY(DRY).setPosition(DX, 0, DZ);
    // monitor screen (dim cool glow)
    var screenMat = track(new THREE.MeshBasicMaterial({ color: lin('#3c6fa8') }), 'glow');
    var scr = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.46), screenMat);
    scr.position.set(0.25, 1.37, -0.17).applyMatrix4(dmat); scr.rotation.y = DRY; root.add(scr);
    stack(new THREE.Vector3(-0.55, 0, -0.25).applyMatrix4(dmat).x, 0.875, new THREE.Vector3(-0.55, 0, -0.25).applyMatrix4(dmat).z, low ? 3 : 6, DRY, 0.5, 0.36, true);
    // chair
    (function () {
      var c = new THREE.Vector3(0.1, 0, 0.95).applyMatrix4(dmat);
      K.at(c.x, 0, c.z, DRY + 0.4);
      K.box('wood', 0.62, 0.08, 0.58, 0, 0.5, 0, '#2b2f36'); K.box('wood', 0.6, 0.66, 0.08, 0, 0.6, 0.28, '#2b2f36', 0, -0.1);
      K.box('wood', 0.06, 0.45, 0.06, 0, 0.05, 0, '#1a1c20');
      for (var a = 0; a < 5; a++) { var an = a * 1.2566; K.box('wood', 0.36, 0.04, 0.05, Math.cos(an) * 0.18, 0.04, Math.sin(an) * 0.18, '#1a1c20', -an); }
      K.at(0, 0, 0, 0);
    })();

    // ---------- rolling mail cart (foreground left)
    (function () {
      var cx = -2.75, cz = -0.75, ry = 0.42;
      K.at(cx, 0, cz, ry);
      var MET = '#5b636b', MD = '#3b4148';
      [[-0.55, -0.32], [0.55, -0.32], [-0.55, 0.32], [0.55, 0.32]].forEach(function (p) {
        K.box('wood', 0.04, 0.92, 0.04, p[0], 0.12, p[1], MET);
        K.geo('wood', new THREE.CylinderGeometry(0.07, 0.07, 0.04, 8), p[0], 0.07, p[1], '#1c1d20', 0, 0, Math.PI / 2);
      });
      K.box('wood', 1.18, 0.03, 0.7, 0, 0.2, 0, MD); K.box('wood', 1.18, 0.03, 0.7, 0, 0.98, 0, MD);
      K.box('wood', 0.04, 0.04, 0.7, -0.62, 1.06, 0, MET); K.box('wood', 0.06, 0.2, 0.04, -0.66, 0.96, -0.3, MET); K.box('wood', 0.06, 0.2, 0.04, -0.66, 0.96, 0.3, MET);
      // two mail bins with standing folders
      [-0.28, 0.28].forEach(function (bx, bi) {
        K.box('wood', 0.5, 0.02, 0.6, bx, 1.01, 0, '#6b4a2e');
        K.box('wood', 0.5, 0.26, 0.02, bx, 1.01, -0.3, '#7a5535'); K.box('wood', 0.5, 0.26, 0.02, bx, 1.01, 0.3, '#7a5535');
        K.box('wood', 0.02, 0.26, 0.6, bx - 0.25, 1.01, 0, '#7a5535'); K.box('wood', 0.02, 0.26, 0.6, bx + 0.25, 1.01, 0, '#7a5535');
        for (var f = 0; f < 7; f++) K.box('wood', 0.44, 0.3 + R() * 0.06, 0.018, bx, 1.03, -0.24 + f * 0.075, FCOL[(R() * FCOL.length) | 0], 0, -0.1 + R() * 0.2, 0, (R() - 0.5) * 0.2);
      });
      K.box('wood', 0.6, 0.36, 0.45, -0.25, 0.235, 0, '#a38a63', 0.1); K.box('wood', 0.62, 0.05, 0.47, -0.25, 0.595, 0, '#b49b70', 0.1);
      K.box('wood', 0.42, 0.28, 0.4, 0.33, 0.235, 0, '#9a8260', -0.2);
      K.at(0, 0, 0, 0);
    })();

    // ---------- floor stacks of archive boxes + folder piles
    function bankBox(x, z, ry, lvl) {
      K.box('wood', 0.62, 0.4, 0.46, x, lvl * 0.42, z, '#9a8260', ry, 0, 0, (R() - 0.5) * 0.15);
      K.box('wood', 0.64, 0.06, 0.48, x, lvl * 0.42 + 0.36, z, '#ad946c', ry);
      K.box('wood', 0.2, 0.08, 0.005, x + Math.sin(ry) * 0.235, lvl * 0.42 + 0.18, z + Math.cos(ry) * 0.235, '#e0d8c4', ry);
    }
    [[0.75, -9.1, 0.1, 2], [1.45, -8.95, -0.15, 1], [-7.2, -8.7, 0.2, 2], [-6.9, -7.9, -0.3, 1], [9.6, -7.6, 0.4, 3], [10.3, -6.9, -0.2, 1], [-9.6, -5.2, 0.6, 1], [12.4, -4.2, 0.3, 2]].forEach(function (b) {
      for (var l = 0; l < b[3]; l++) bankBox(b[0] + (R() - 0.5) * 0.06, b[1] + (R() - 0.5) * 0.06, b[2] + (R() - 0.5) * 0.2, l);
    });
    stack(6.6, 0.0, -6.4, low ? 5 : 10, 0.4, 0.52, 0.38, false);
    stack(7.2, 0.0, -6.0, low ? 3 : 7, -0.3, 0.52, 0.38, false);
    stack(-1.4, 0.0, -2.6, low ? 4 : 8, 0.6, 0.52, 0.38, false);

    var folderGeo = new THREE.BoxGeometry(1, 0.034, 1); folderGeo.translate(0, 0.017, 0);
    var folderMat = track(new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9, metalness: 0 }));
    var folders = new THREE.InstancedMesh(folderGeo, folderMat, folderList.length);
    folderList.forEach(function (f, i) { folders.setColorAt(i, lin(f.col)); f.ord = R(); });
    folders.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(folders); S.folders = folderList; S.folderMesh = folders;

    // ---------- front wall props (seen from orbits): door with warm hallway glow, cork board
    (function () {
      var z = 12;
      K.box('wood', 2.6, 3.42, 0.12, 3.15, 0, z - 0.02, TRIM);
      K.box('wood', 2.3, 3.2, 0.06, 3.15, 0, z - 0.06, '#24170f');
      K.box('wood', 0.06, 0.05, 0.1, 2.3, 1.45, z - 0.11, '#8a6a3a');
      K.box('wood', 3.2, 2.0, 0.06, -4.5, 1.6, z - 0.04, '#6b4a2e');
      K.box('wood', 3.0, 1.8, 0.05, -4.5, 1.7, z - 0.07, '#8a6a44');
      var NOTE = ['#d9d0bb', '#d6c98f', '#a9bfd2', '#d1a7a0', '#a9c4a4'];
      for (var n = 0; n < 14; n++) K.box('wood', 0.32 + R() * 0.15, 0.4 + R() * 0.12, 0.01, -5.8 + R() * 2.6, 1.85 + R() * 1.1, z - 0.1, NOTE[n % 5], 0, 0, (R() - 0.5) * 0.25);
      // filing cabinets along the right wall
      for (var f = 0; f < 4; f++) {
        var fz = -6 + f * 0.95;
        K.box('wood', 0.75, 1.4, 0.9, 16.4, 0, fz, '#3f474f');
        for (var dr = 0; dr < 3; dr++) { K.box('wood', 0.04, 0.4, 0.8, 16.0, 0.08 + dr * 0.44, fz, '#4b545d'); K.box('wood', 0.04, 0.04, 0.2, 15.97, 0.38 + dr * 0.44, fz, '#9aa3ab'); }
      }
    })();
    var hallGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.0), track(new THREE.MeshBasicMaterial({ color: lin('#ffc47a') }), 'glow'));
    hallGlow.position.set(3.15, 2.2, 12 - 0.1); hallGlow.rotation.y = Math.PI; root.add(hallGlow);

    // ---------- clock above the door
    var clock = new THREE.Group(); clock.position.set(-1.2, 4.3, W_BACK + 0.06); root.add(clock);
    K.geo('wood', new THREE.CylinderGeometry(0.42, 0.42, 0.08, 20), -1.2, 4.3, W_BACK + 0.06, '#5a3b24', 0, Math.PI / 2);
    K.geo('wood', new THREE.CylinderGeometry(0.36, 0.36, 0.02, 20), -1.2, 4.3, W_BACK + 0.1, '#bdb39a', 0, Math.PI / 2);
    for (var tk = 0; tk < 12; tk++) { var ta = tk / 12 * Math.PI * 2; K.box('wood', 0.03, 0.07, 0.01, -1.2 + Math.sin(ta) * 0.3, 4.3 + Math.cos(ta) * 0.3 - 0.035, W_BACK + 0.115, '#2a1c13', 0, 0, -ta); }
    var handMat = track(new THREE.MeshStandardMaterial({ color: lin('#1a120c'), flatShading: true }));
    var hHand = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.2, 0.01).translate(0, 0.09, 0), handMat);
    var mHand = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.29, 0.01).translate(0, 0.13, 0), handMat);
    hHand.position.z = 0.07; mHand.position.z = 0.075; clock.add(hHand, mHand);
    hHand.rotation.z = -2.9; mHand.rotation.z = -0.6;
    S.mHand = mHand; S.hHand = hHand;

    // ---------- lamps (scene lights: 3 warm + 1 cool)
    var shadeOn = lin('#ffd08a'), greenShade = lin('#2f6b4f');
    function lamp(o) {
      var g = new THREE.Group(); g.position.set(o.x, o.y, o.z); g.rotation.y = o.ry || 0; root.add(g);
      var glowM = track(new THREE.MeshBasicMaterial({ color: shadeOn.clone() }), 'lamp');
      var shadeM = track(new THREE.MeshStandardMaterial({ color: o.shade, emissive: o.shade.clone(), emissiveIntensity: 0, flatShading: true, roughness: 0.5, side: THREE.DoubleSide }), 'shade');
      var light = new THREE.PointLight(lin(o.col || '#ffbe73'), 0, o.dist, 1.6); light.userData.sceneLight = true;
      light.position.set(o.lx || 0, o.ly || -0.12, o.lz || 0); g.add(light);
      var L = { g: g, light: light, base: o.i, glow: glowM, shade: shadeM, on: 0, at: o.at, ph: R() * 10, fl: o.flicker || 0.04 };
      S.lamps.push(L); S.lights.push(light);
      return L;
    }
    // pendant over the sorting table
    var pend = lamp({ x: TX - 0.3, y: 3.6, z: TZ + 0.1, i: 2.6, dist: 9, shade: lin('#2b4a3a'), at: 0.3 });
    pend.g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.6, 0.42, 14, 1, true), pend.shade));
    var bulb1 = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 6), pend.glow); bulb1.position.y = -0.16; pend.g.add(bulb1);
    var cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 6, 4), handMat); cord.position.y = 3.2; pend.g.add(cord);
    addAt(pend.g, new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.13, 0.1, 10), pend.shade), 0, 0.25, 0);
    pend.swing = true;
    // banker's lamp on the table (green glass shade)
    var bw = onTable(1.55, -0.2);
    var bank = lamp({ x: bw.x, y: 0.995, z: bw.z, ry: TRY, i: 1.5, dist: 4.5, shade: greenShade, at: 0.62, ly: 0.36, lz: 0.12 });
    addAt(bank.g, new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.2), handMat), 0, 0.02, 0);
    var brass = track(new THREE.MeshStandardMaterial({ color: lin('#8a6a3a'), metalness: 0.5, roughness: 0.45, flatShading: true }));
    addAt(bank.g, new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.4, 5), brass), 0, 0.22, 0);
    var bshade = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 10, 1, false, 0, Math.PI), bank.shade);
    bshade.rotation.z = Math.PI / 2; bshade.rotation.y = 0; bshade.position.set(0, 0.42, 0.03); bshade.scale.set(1, 1, 0.6); bank.g.add(bshade);
    var bglow = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.015, 0.16), bank.glow); bglow.position.set(0, 0.4, 0.06); bank.g.add(bglow);
    // brass desk lamp on the left desk
    var dl = new THREE.Vector3(-0.8, 0.87, -0.15).applyMatrix4(dmat);
    var desk = lamp({ x: dl.x, y: dl.y, z: dl.z, ry: DRY + 0.6, i: 1.4, dist: 4.5, shade: lin('#7a5a2c'), at: 0.48, ly: 0.5, lz: 0.25 });
    addAt(desk.g, new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.04, 10), brass), 0, 0.02, 0);
    var arm = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.55, 5), brass); arm.position.set(0, 0.3, 0.08); arm.rotation.x = 0.35; desk.g.add(arm);
    var dsh = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.24, 10, 1, true), desk.shade); dsh.position.set(0, 0.6, 0.24); dsh.rotation.x = 0.5; desk.g.add(dsh);
    var dbulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 5), desk.glow); dbulb.position.set(0, 0.55, 0.27); desk.g.add(dbulb);
    // cool moonlight fill just inside the window
    var moon = new THREE.PointLight(lin('#7fa3e6'), 0, 11, 1.3); moon.position.set(-8.6, 3.6, -7.6); moon.userData.sceneLight = true; root.add(moon);
    S.moon = moon; S.lights.push(moon);

    // ---------- dust motes (lamp pools + moon shaft)
    var dotTex = canvasTex(32, 32, function (g) { var gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); });
    var nM = low ? 40 : 90, mp = new Float32Array(nM * 3), mcol = new Float32Array(nM * 3), seeds = [];
    var warm = lin('#ffcf8a'), cool = lin('#9fbaf0');
    for (var i = 0; i < nM; i++) {
      var inMoon = i % 3 === 0, sd = { inMoon: inMoon, x: 0, y: 0, z: 0, ph: R() * 10, sp: 0.04 + R() * 0.07 };
      if (inMoon) { var u = R(); sd.x = -10.6 + R() * 3 + u * 2.4; sd.z = -9.6 + u * 6; sd.y = 0.3 + (1 - u) * 5 * R(); }
      else { sd.x = TX - 1.5 + R() * 3; sd.z = TZ - 0.6 + R() * 1.6; sd.y = 1.1 + R() * 2.6; }
      seeds.push(sd); var c = inMoon ? cool : warm; mcol.set([c.r, c.g, c.b], i * 3);
    }
    var mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(mp, 3)); mg.setAttribute('color', new THREE.BufferAttribute(mcol, 3));
    var moteMat = track(new THREE.PointsMaterial({ size: 0.06, map: dotTex, vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }), 'fx');
    var motes = new THREE.Points(mg, moteMat); motes.frustumCulled = false; root.add(motes);
    S.motes = { mesh: motes, seeds: seeds, pos: mp };

    // ---------- drifting paper slips (2-3 falling slowly in front of the pigeonholes)
    var driftGeo = new THREE.PlaneGeometry(0.3, 0.22);
    var driftMat = track(new THREE.MeshStandardMaterial({ color: lin('#d9d0bb'), side: THREE.DoubleSide, flatShading: true, roughness: 0.9 }));
    S.drift = [];
    for (i = 0; i < (low ? 1 : 3); i++) {
      var dm = new THREE.Mesh(driftGeo, driftMat); root.add(dm);
      S.drift.push({ m: dm, x0: [-5.6, 2.4, 8.4][i], z0: W_BACK + 1.1 + i * 0.3, ph: i * 3.3, per: 11 + i * 2.5 });
    }

    // ---------- flush batches
    K.flush('wood', matWood, root);
    K.done();

    S.matWood = matWood; S.shaftMat = shaftMat; S.patchMat = patchMat; S.moteMat = moteMat;
    S.slipMat = slipMat;
    S.night = night;
    S._dummy = new THREE.Object3D();
    applySlips(S, 1, 0); applyFolders(S, 1); applyMaterials(S); updateLamps(S, 0);
    return S;
  }

  // --------------------------------------------------------------- appliers
  var tmpObj = null;
  function applySlips(S, k, t) {
    // k: 0..1 enter progress for slips (staggered by s.order); wiggle during the signature move
    var d = S._dummy, mesh = S.slipMesh;
    for (var i = 0; i < S.slips.length; i++) {
      var s = S.slips[i], p = eback(seg(k, s.order * 0.7, 0.3));
      var w = S.boost * 0.12 * Math.sin(t * 13 + s.ph);
      d.position.set(s.x, s.y + s.sy, s.z + (1 - p) * 0.55);
      d.rotation.set(s.flat ? -Math.PI / 2 + 0.03 : s.rx + w, s.ry, s.rz + w * 0.5);
      var sc = Math.max(0.001, p); d.scale.set(sc, sc, sc);
      d.updateMatrix(); mesh.setMatrixAt(i, d.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  function applyFolders(S, k) {
    var d = S._dummy, mesh = S.folderMesh;
    for (var i = 0; i < S.folders.length; i++) {
      var f = S.folders[i], p = f.drop ? eo(seg(k, 0.35 + f.ord * 0.45, 0.25)) : 1;
      d.position.set(f.x, f.y + (1 - p) * 0.9, f.z); d.rotation.set(0, f.ry + (1 - p) * 0.6, 0);
      d.scale.set(f.w, p < 0.02 ? 0.001 : 1, f.d); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  function applyMaterials(S) {
    var v = S.vis;
    for (var i = 0; i < S.mats.length; i++) {
      var m = S.mats[i], kind = m.userData.kind;
      if (kind === 'lamp' || kind === 'shade') continue;     // driven by their lamp
      if (kind === 'fx') { if (m.userData.op0 == null) m.userData.op0 = m.opacity; m.opacity = m.userData.op0 * v * m.userData.k; continue; }
      m.color.copy(m.userData.c0).multiplyScalar(v * m.userData.k);
    }
  }
  function updateLamps(S, t) {
    var v = S.vis, still = S.reduced;
    S.lamps.forEach(function (L) {
      var f = 1;
      if (!still && L.on > 0.99) f = 1 - L.fl * (0.5 + 0.5 * Math.sin(t * 7.3 + L.ph) * Math.sin(t * 2.9 + L.ph * 2)) - (Math.sin(t * 31 + L.ph) > 0.985 ? 0.08 : 0);
      var on = L.on * f * v, b = 1 + S.boost * 0.45;
      L.light.intensity = L.base * on * b;
      L.glow.color.copy(L.glow.userData.c0).multiplyScalar(0.06 + 0.94 * on * Math.min(b, 1.2));
      L.shade.color.copy(L.shade.userData.c0).multiplyScalar(v);
      L.shade.emissiveIntensity = 0.55 * on * b;
    });
    S.moon.intensity = 1.25 * v;
  }
  // lamp switch-on with a quick double blink
  function lampOn(x) { if (x <= 0) return 0; if (x >= 1) return 1; return x < 0.25 ? 1 : x < 0.45 ? 0.15 : x < 0.6 ? 1 : x < 0.7 ? 0.5 : 1; }

  // apply the whole scene state for enter progress k (0..1 over 1.3 s) and exit progress out (0..1)
  function applyAll(S, t) {
    var T = S.k * 1.3;
    var vin = smooth(T / 0.35), vout = 1 - ei(S.out);
    S.vis = Math.max(0.001, vin * vout);
    S.lamps.forEach(function (L, i) {
      var on = lampOn(seg(T, L.at, 0.22));
      var off = S.out > 0 ? (S.out > 0.1 + i * 0.18 ? 0 : 1) : 1;
      L.on = on * off;
    });
    if (S.k < 1 || S.out > 0 || S.boost > 0.001) { applySlips(S, S.k, t); applyFolders(S, S.k); }
    applyMaterials(S); updateLamps(S, t);
  }

  // --------------------------------------------------------------- lifecycle
  function drive(ctx, S, key, ms, done) {
    var obj = S.drv = { v: 0 }, finished = false;
    function fin() { if (finished) return; finished = true; S[key] = 1; S._anim = null; S.driving = null; applyAll(S, S.t); done && done(); }
    S.driving = { key: key, obj: obj, ms: ms, el: 0, fin: fin };
    var A = ctx.anime;
    if (A && typeof A.animate === 'function') {
      try {
        S._anim = A.animate(obj, { v: [0, 1], duration: ms, ease: 'linear', onUpdate: function () { S[key] = obj.v; applyAll(S, S.t); }, onComplete: fin });
        S.driving.mode = 'anime'; return;
      } catch (e) { S._anim = null; }
    }
    if (typeof ctx.tween === 'function') {
      S.driving.mode = 'tween';
      try { var p = ctx.tween(obj, { v: 1 }, ms, 'l'); if (p && p.then) { p.then(fin, fin); return; } } catch (e2) {}
    }
    S.driving.mode = 'self';   // advanced from update()
  }

  function enter(ctx, S, done) {
    S.reduced = !!ctx.reducedMotion; S.out = 0;
    if (S.reduced) { S.k = 1; applyAll(S, S.t); applySlips(S, 1, 0); applyFolders(S, 1); done && done(); return; }
    S.k = 0; applyAll(S, 0);
    drive(ctx, S, 'k', 1300, done);
  }
  function exit(ctx, S, done) {
    if (S.driving) S.driving.fin();
    S.k = 1;
    if (ctx.reducedMotion) { S.out = 1; applyAll(S, S.t); done && done(); return; }
    S.out = 0;
    drive(ctx, S, 'out', 600, done);
  }

  function update(dt, t, ctx, S) {
    S.t = t;
    var D = S.driving;
    if (D) {
      if (D.mode === 'self') { D.el += dt * 1000; D.obj.v = Math.min(1, D.el / D.ms); if (D.obj.v >= 1) { D.fin(); } }
      else { D.el += dt * 1000; if (D.el > D.ms + 1500) D.fin(); }       // safety net
      if (S.driving) S[D.key] = D.obj.v;
    }
    var reduced = !!ctx.reducedMotion; S.reduced = reduced;
    // move boost eases toward its target
    var bt = S.boostT;
    S.boost += (bt - S.boost) * Math.min(1, dt * (bt > S.boost ? 6 : 2.5));
    if (S.boost < 0.001 && bt === 0) S.boost = 0;
    if (reduced) S.boost = Math.min(S.boost, bt * 0.5);
    applyAll(S, t);
    if (reduced) return;
    // ambient life
    S.lamps.forEach(function (L) { if (L.swing) { L.g.rotation.z = Math.sin(t * 0.7) * 0.025; L.g.rotation.x = Math.sin(t * 0.53 + 1) * 0.02; } });
    S.shaftMat.opacity *= 0.88 + 0.12 * Math.sin(t * 0.6) * Math.sin(t * 0.23 + 1);
    var M = S.motes, P = M.pos;
    for (var i = 0; i < M.seeds.length; i++) {
      var s = M.seeds[i], ph = s.ph + t * s.sp;
      P[i * 3] = s.x + Math.sin(ph * 1.7) * 0.25; P[i * 3 + 1] = s.y + ((t * s.sp * 0.6 + s.ph) % 1.6) - 0.8 + Math.sin(ph * 2.3) * 0.1; P[i * 3 + 2] = s.z + Math.cos(ph * 1.3) * 0.2;
    }
    M.mesh.geometry.attributes.position.needsUpdate = true;
    S.drift.forEach(function (d) {
      var u = ((t + d.ph) % d.per) / d.per, y = 4.6 - u * 4.7;
      d.m.position.set(d.x0 + Math.sin(u * 9 + d.ph) * 0.35, Math.max(0.02, y), d.z0 + u * 1.6);
      d.m.rotation.set(-Math.PI / 2 + Math.sin(u * 11 + d.ph) * 0.6 * (y > 0.05 ? 1 : 0), u * 3, Math.cos(u * 8) * 0.4 * (y > 0.05 ? 1 : 0));
      d.m.visible = u < 0.92;
    });
    S.mHand.rotation.z = -0.6 - t * 0.05; S.hHand.rotation.z = -2.9 - t * 0.004;
  }

  function onMove(phase, ctx, S) {
    S.boostT = phase === 'start' ? 1 : 0;
  }

  HS.registerScene('mailroom', {
    skins: ['bulk'],
    build: build, enter: enter, exit: exit, update: update, onMove: onMove,
    look: {
      background: ['#06090f', '#1b1512'],
      fog: { color: '#120f10', near: 11, far: 36 },
      exposure: 1.05,
      rim: 0.85
    }
  });
})();
