/* ContactBot: the mini mail bot of the Contact panel (plain script, no modules).
 * Requires three.js r147 (global THREE) + THREE.GLTFLoader; anime.js is not needed.
 *
 *   var bot = ContactBot.mount(canvas, '/_blob/<RobotExpressive.glb>', { anchorEl: emailButton, reducedMotion: false });
 *   bot.ready.then(function () { return bot.peek(); }).then(function () { bot.say('hello'); });
 *   bot.typing(true);                                  // call on every input event: hands type, keys light up
 *   bot.setNotes({ name, topic, message, stage });     // holo screen mirrors the notes (typewriter)
 *   bot.say('nod' | 'think' | 'oops' | 'cheer' | 'bye' | 'hello' | 'send');
 *   bot.send().then(...)                               // note rolls up, beams into the anchor button
 *   bot.dispose();
 *
 * Layout: the canvas is transparent and sits BEHIND the anchor button (the page puts the button on a
 * higher z-index). World units are CSS pixels on the z = 0 plane (x right, y = -px down), so the bot
 * can stand exactly behind the button: its legs are hidden by the button, and everything below the
 * button's bottom edge is clipped, so it can hide completely before it peeks out.
 * Stage: bot over the button on the left, holo notes screen to its right, holo keyboard at its waist.
 */
(function () {
  'use strict';
  var HOLO = { cyan: '#5ff3ff', orange: '#ff8a2a', white: '#eafcff', label: '#ffb26b', dim: '#0d2f38', faint: '#2f8c9a' };
  var PALETTE = { Main: '#d6d0c2', Grey: '#5a6474', Black: '#3a4250' };      // the site's default skin, darks lifted to read on the dark card
  var HOLD = {                                                                // hands on a chest-high hand-held screen
    UpperArmL: [0.1, -0.4, 0], LowerArmL: [-0.8, -0.32, 0], Palm2L: [0.1, 0, -1.0],
    UpperArmR: [0.2, 0.4, 0], LowerArmR: [-1.0, 0.32, 0], Palm2R: [0.1, 0, 1.0]
  };
  var POSE_BONES = ['Torso_1', 'Neck', 'Head_1', 'UpperArmL', 'LowerArmL', 'Palm2L', 'UpperArmR', 'LowerArmR', 'Palm2R'];
  var TAB = { x: 0.02, y: 0.43, z: 0.4, w: 0.5, h: 0.31, tilt: -0.12 };   // the hand-held screen, character space
  var TAPK = { ua: [-0.55, 0.2, 0], la: [-0.45, 0, 0], pa: [0.3, 0, 0] };   // right-hand tap offsets at full press
  var FEET_K = 0.2;            // how much of the bot (from the feet up) stays hidden behind the button when standing
  var HEAD_TOP = 0.95;         // top of the head (Idle pose) in model heights; the antenna adds ~0.08
  var FACING = 0.12;           // turned a touch toward the visitor; the screen is held in front

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sat(v) { return clamp(v, 0, 1); }
  function easeOut(k) { k = sat(k); return 1 - Math.pow(1 - k, 3); }
  function easeIn(k) { k = sat(k); return k * k * k; }
  function easeBack(k) { k = sat(k); var c = 1.9; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); }
  function damp(cur, to, rate, dt) { return cur + (to - cur) * (1 - Math.exp(-rate * dt)); }
  function lin(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
  function canvasTex(w, h) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.userData.c = c; return t;
  }
  function glowTex(inner, mid, outer, wide) {                // round glow, or a stretched one for the streak
    var t = canvasTex(wide ? 256 : 128, wide ? 64 : 128), c = t.userData.c, g = c.getContext('2d'), r = wide ? 32 : 64;
    if (wide) g.setTransform(4, 0, 0, 1, 0, 0);
    var grd = g.createRadialGradient(r, r, 0, r, r, r);
    grd.addColorStop(0, inner); grd.addColorStop(0.35, mid); grd.addColorStop(1, outer);
    g.fillStyle = grd; g.fillRect(0, 0, 2 * r, 2 * r);
    return t;
  }
  function addMat(map, opacity) {
    return new THREE.MeshBasicMaterial({ map: map, transparent: true, opacity: opacity == null ? 1 : opacity, blending: THREE.AdditiveBlending,
      premultipliedAlpha: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  }
  // wrap text to lines that fit maxW (canvas 2d context with its font set)
  function wrap(g, text, maxW) {
    var out = [];
    String(text).split('\n').forEach(function (para) {
      var line = '';
      para.split(/(\s+)/).forEach(function (word) {
        if (!word) return;
        var test = line + word;
        if (g.measureText(test).width <= maxW || !line) {
          while (g.measureText(test).width > maxW && test.length > 1) {        // one very long word: hard-break it
            var cut = test.length - 1; while (cut > 1 && g.measureText(test.slice(0, cut)).width > maxW) cut--;
            out.push(test.slice(0, cut)); test = test.slice(cut);
          }
          line = test;
        } else { out.push(line.replace(/\s+$/, '')); line = word.replace(/^\s+/, ''); }
      });
      out.push(line);
    });
    return out;
  }

  // ---------- holo notes screen (drawn on black: the plane is additive, so black is see-through) ----------
  var STATUS = { name: 'listening', topic: 'listening', message: 'listening', review: 'ready to send', sending: 'transmitting', sent: 'sent' };
  function drawNotes(g, w, h, n, t) {
    g.clearRect(0, 0, w, h); g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.85; g.fillStyle = HOLO.dim; g.fillRect(3, 3, w - 6, h - 6); g.globalAlpha = 1;
    g.strokeStyle = HOLO.cyan; g.lineWidth = 1.5; g.strokeRect(3, 3, w - 6, h - 6);
    g.strokeStyle = HOLO.orange; g.lineWidth = 3; g.beginPath();                                  // orange corner brackets
    [[3, 15, 3, 3, 15, 3], [w - 15, 3, w - 3, 3, w - 3, 15], [3, h - 15, 3, h - 3, 15, h - 3], [w - 15, h - 3, w - 3, h - 3, w - 3, h - 15]]
      .forEach(function (p) { g.moveTo(p[0], p[1]); g.lineTo(p[2], p[3]); g.lineTo(p[4], p[5]); });
    g.stroke();
    g.fillStyle = HOLO.cyan; g.fillRect(3, 3, w - 6, 20);                                           // title bar
    g.fillStyle = '#000'; g.font = '700 11px ui-monospace, Menlo, Consolas, monospace'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillText('NOTES // FOR JAWED', 10, 13.5);
    var live = n.typingK > 0.05 && (t * 3) % 1 < 0.5;
    g.beginPath(); g.arc(w - 13, 13, 4, 0, 7); g.fill();
    if (live || n.stage === 'sending') { g.fillStyle = HOLO.orange; g.beginPath(); g.arc(w - 13, 13, 3, 0, 7); g.fill(); }

    var x = 11, y = 32, maxW = w - 22, rows = [['NAME', n.dName, 'name'], ['TOPIC', n.dTopic, 'topic'], ['MESSAGE', n.dMessage, 'message']];
    var caretOn = (t * 2) % 1 < 0.55 && ['name', 'topic', 'message'].indexOf(n.stage) >= 0;
    var big = w > 230 ? 14 : 12.5, lh = Math.round(big * 1.3), foot = h - 22;
    rows.forEach(function (r, i) {
      if (y > foot - lh) return;
      g.fillStyle = r[2] === n.stage ? HOLO.orange : HOLO.label; g.font = '700 9.5px ui-monospace, Menlo, Consolas, monospace'; g.textBaseline = 'top';
      g.fillText(r[0] + ':', x, y); y += 13;
      g.font = '600 ' + big + 'px "Hanken Grotesk", "Helvetica Neue", Arial, sans-serif';
      var txt = r[1] || '', lines = txt ? wrap(g, txt, maxW - 8) : [''];
      var room = i < 2 ? 1 : Math.max(1, Math.floor((foot - y - 2) / lh));
      if (i < 2 && lines.length > 1) lines = [lines[0].slice(0, -1) + '…'];
      if (lines.length > room) lines = ['…' + lines[lines.length - room].replace(/^\s+/, '')].concat(lines.slice(lines.length - room + 1));
      lines.forEach(function (ln, j) {
        g.fillStyle = txt ? HOLO.white : HOLO.faint;
        g.fillText(txt ? ln : (r[2] === n.stage ? '' : '...'), x, y);
        if (caretOn && r[2] === n.stage && j === lines.length - 1) { g.fillStyle = HOLO.cyan; g.fillRect(x + g.measureText(ln).width + 2, y + 1, 2, big); }
        y += lh;
      });
      y += i < 2 ? 5 : 0;
      if (i < 2) { g.fillStyle = 'rgba(95,243,255,0.22)'; g.fillRect(x, y - 4, maxW, 1); }
    });
    g.fillStyle = HOLO.faint; g.fillRect(x, foot, maxW, 1);                                         // footer: status
    g.font = '700 9.5px ui-monospace, Menlo, Consolas, monospace'; g.textBaseline = 'middle';
    var st = n.typingK > 0.05 && STATUS[n.stage] === 'listening' ? 'writing it down' : (STATUS[n.stage] || 'standby');
    g.fillStyle = n.stage === 'sent' ? '#7dffb0' : HOLO.cyan; g.fillText('> ' + st.toUpperCase() + (n.stage === 'sending' ? '...'.slice(0, 1 + Math.floor(t * 4) % 3) : ''), x, foot + 10);
    g.textAlign = 'right'; g.fillStyle = HOLO.label; g.fillText((n.message || '').length + ' CH', w - 11, foot + 10); g.textAlign = 'left';
    g.fillStyle = 'rgba(0,0,0,0.4)'; for (var sy = 24; sy < h - 4; sy += 3) g.fillRect(3, sy, w - 6, 1);   // scanlines
    if (n.motion) { var bar = 24 + ((t * 36) % (h - 30)); g.fillStyle = 'rgba(120,240,255,0.08)'; g.fillRect(3, bar, w - 6, 7); }
  }
  // ---------- the hand-held screen: a soft glow, three step pips, a checkmark on each tap ----------
  function drawTablet(g, w, h, n) {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(6,26,31,0.74)'; g.fillRect(4, 4, w - 8, h - 8);
    var grd = g.createRadialGradient(w / 2, h * 0.45, 4, w / 2, h * 0.45, w * 0.6);
    grd.addColorStop(0, 'rgba(95,243,255,' + (0.16 + 0.4 * n.flash).toFixed(3) + ')'); grd.addColorStop(1, 'rgba(95,243,255,0.03)');
    g.fillStyle = grd; g.fillRect(4, 4, w - 8, h - 8);
    g.strokeStyle = HOLO.cyan; g.lineWidth = 3; g.strokeRect(4, 4, w - 8, h - 8);
    g.strokeStyle = HOLO.orange; g.lineWidth = 5; g.beginPath();
    [[4, 24, 4, 4, 24, 4], [w - 24, 4, w - 4, 4, w - 4, 24], [4, h - 24, 4, h - 4, 24, h - 4], [w - 24, h - 4, w - 4, h - 4, w - 4, h - 24]]
      .forEach(function (q) { g.moveTo(q[0], q[1]); g.lineTo(q[2], q[3]); g.lineTo(q[4], q[5]); });
    g.stroke();
    if (n.flash > 0.01) {                                                           // fingertip ripple where he taps
      var rr = 10 + 46 * (1 - n.flash);
      g.strokeStyle = 'rgba(234,252,255,' + (0.9 * n.flash).toFixed(3) + ')'; g.lineWidth = 4;
      g.beginPath(); g.arc(w * 0.64, h * 0.5, rr, 0, 7); g.stroke();
    }
    if (n.check > 0.01) {                                                           // the check draws itself in, then fades
      var k = Math.min(1, n.check * 1.6), cx = w / 2, cy = h * 0.42, r = h * 0.24;
      var pts = [[cx - r, cy], [cx - r * 0.3, cy + r * 0.7], [cx + r, cy - r * 0.65]];
      var l1 = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), l2 = Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]), d = k * (l1 + l2);
      g.globalAlpha = Math.min(1, n.checkA); g.strokeStyle = HOLO.orange; g.lineWidth = 16; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      if (d <= l1) g.lineTo(pts[0][0] + (pts[1][0] - pts[0][0]) * d / l1, pts[0][1] + (pts[1][1] - pts[0][1]) * d / l1);
      else { g.lineTo(pts[1][0], pts[1][1]); var e = (d - l1) / l2; g.lineTo(pts[1][0] + (pts[2][0] - pts[1][0]) * e, pts[1][1] + (pts[2][1] - pts[1][1]) * e); }
      g.stroke(); g.globalAlpha = 1; g.lineCap = 'butt';
    }
    var pw = w * 0.16, gap = w * 0.06, px = w / 2 - (3 * pw + 2 * gap) / 2, py = h - 30;   // step pips
    for (var i = 0; i < 3; i++) {
      g.fillStyle = i < n.pips ? HOLO.orange : 'rgba(95,243,255,0.3)';
      g.fillRect(px + i * (pw + gap), py, pw, 10);
    }
    g.fillStyle = 'rgba(0,0,0,0.25)'; for (var sy = 6; sy < h - 6; sy += 4) g.fillRect(4, sy, w - 8, 1);   // scanlines
  }

  // =====================================================================
  function mount(canvas, glbUrl, opts) {
    if (!window.THREE || !THREE.GLTFLoader) throw new Error('ContactBot: load three.min.js and GLTFLoader.js first');
    opts = opts || {};
    if (canvas.__contactBot) { try { canvas.__contactBot.dispose(); } catch (e) {} }        // never two renderers on one canvas
    var reduced = opts.reducedMotion != null ? !!opts.reducedMotion
      : !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var anchorEl = opts.anchorEl || null;

    var renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true });
    renderer.setClearColor(0x000000, 0);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    var clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e5);             // keeps y >= button bottom
    renderer.clippingPlanes = [clipPlane];

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(24, 1, 1, 5000);
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1420, 0.6));
    var key = new THREE.DirectionalLight(0xffffff, 1.35); key.position.set(0.6, 1, 0.9); scene.add(key);
    var fill = new THREE.DirectionalLight(0x9fdfff, 0.5); fill.position.set(1, 0.2, 0.6); scene.add(fill);   // cyan bounce from the holo side
    var rim = new THREE.DirectionalLight(lin('#ff7a1a'), 4.0); rim.position.set(-1, 0.8, -1); scene.add(rim);
    var top = new THREE.DirectionalLight(lin('#7ce3cf'), 2.2); top.position.set(0.4, 1.4, -0.8); scene.add(top);   // sea-glass rim on the head's cap

    // ---------- groups: botRoot (px position + scale) > pivot (facing) > model ----------
    var botRoot = new THREE.Group(), pivot = new THREE.Group();
    pivot.rotation.y = FACING; botRoot.add(pivot); scene.add(botRoot); botRoot.visible = false;

    // holo screen (world px) + keyboard (character space)
    var notesTex = canvasTex(4, 4), notesMat = addMat(notesTex, 0);
    var screen = new THREE.Group(), screenFold = new THREE.Group();
    var screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), notesMat); screenMesh.renderOrder = 3;
    screenFold.add(screenMesh); screen.add(screenFold); screen.rotation.y = -0.1; screen.visible = false; scene.add(screen);   // old live notes panel: off
    var keysTex = canvasTex(256, 168), keysMat = new THREE.MeshBasicMaterial({ map: keysTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });   // normal blend: reads over the white body
    var kb = new THREE.Group(); kb.position.set(TAB.x, TAB.y, TAB.z); kb.rotation.x = TAB.tilt;
    var kbMesh = new THREE.Mesh(new THREE.PlaneGeometry(TAB.w, TAB.h), keysMat); kbMesh.renderOrder = 3; kb.add(kbMesh); pivot.add(kb);
    var tab = { pips: 0, want: 0, flash: 0, check: 0, checkA: 0 };
    drawTablet(keysTex.userData.c.getContext('2d'), 256, 168, tab); keysTex.needsUpdate = true;
    // beam: orb + velocity streak (sprites, so the streak can rotate in screen space)
    var orbTex = glowTex('rgba(255,240,224,1)', 'rgba(255,150,60,0.6)', 'rgba(255,122,26,0)'), streakTex = glowTex('rgba(255,224,190,0.9)', 'rgba(255,138,42,0.45)', 'rgba(255,122,26,0)', true);
    function sprite(map) { var s = new THREE.Sprite(new THREE.SpriteMaterial({ map: map, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, toneMapped: false })); s.visible = false; s.renderOrder = 5; scene.add(s); return s; }
    var orb = sprite(orbTex), streak = sprite(streakTex), trail = [sprite(orbTex), sprite(orbTex), sprite(orbTex)];

    // ---------- state ----------
    var L = { w: 1, h: 1, cx: 60, top: 100, bottom: 140, botH: 120, ok: false };
    var notes = { name: '', topic: '', message: '', stage: 'name', dName: '', dTopic: '', dMessage: '', typingK: 0, motion: !reduced };
    var S = { t: 0, mode: 'hidden', peekT: 0, off: 0, hop: -1, typingUntil: -1, typW: 0, oneW: 0, unfold: reduced ? 1 : 0,
      gaze: null, gazeUntil: 0, nextIdle: 3, idleKind: null, idleUntil: 0, blink: 0, nextBlink: 2.5, sendT: -1, notesDirty: true, lastDraw: -1, holdW: 0, tapT: -9, tabDirty: true };
    var head = { y: 0, x: 0, z: 0 }, pointer = { x: 0, y: 0, last: -1e9 };
    var mixer = null, actions = {}, current = null, bones = {}, headC = new THREE.Vector3(0, 0.82, 0), antennaTip = null;
    var disposed = false, raf = 0, hiddenTab = document.hidden, onScreen = true, lastT = performance.now();
    var peekResolve = null, sendResolve = null, timers = [];

    // ---------- layout: read the canvas + anchor button, place everything in px ----------
    function layout() {
      var r = canvas.getBoundingClientRect(), w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
      var a = anchorEl && anchorEl.getBoundingClientRect();
      var ax0 = a ? a.left - r.left : 16, ax1 = a ? a.right - r.left : 160, ay0 = a ? a.top - r.top : h - 60, ay1 = a ? a.bottom - r.top : h - 16;
      var key2 = [w, h, ax0, ax1, ay0, ay1].map(Math.round).join(',');
      if (key2 === L.key) return; L.key = key2;
      renderer.setSize(w, h, false);
      camera.aspect = w / h; var D = (h / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      camera.position.set(w / 2, -h / 2, D); camera.near = D * 0.3; camera.far = D * 3; camera.updateProjectionMatrix();
      // bot: centred on the button, head ~10px under the canvas top, the lowest FEET_K of it behind the button
      var botH = Math.min((ay0 - 12) / (HEAD_TOP - FEET_K + 0.08), (ax1 - ax0) * 1.45);
      L = { key: key2, w: w, h: h, cx: (ax0 + ax1) / 2, top: ay0, bottom: ay1, x1: ax1, botH: Math.max(40, botH), ok: true };
      L.feet = ay0 + FEET_K * L.botH; L.hide = L.botH * (HEAD_TOP - FEET_K + 0.1) + 8;
      botRoot.scale.setScalar(L.botH);
      clipPlane.constant = ay1;                                                    // y = -px: keep px <= button bottom
      // holo screen: right of the bot, from near the top down to just above the buttons
      var sx0 = Math.max(ax1 - 0.06 * L.botH, L.cx + 0.36 * L.botH) + 10, sx1 = w - 6, sy0 = 8, sy1 = ay0 - 12;
      var sw = Math.max(60, sx1 - sx0), sh = Math.max(50, Math.min(sy1 - sy0, sw * (sw < 200 ? 1.6 : 0.95)));   // narrow (phone): a taller screen
      L.screen = { x: sx0 + sw / 2, y: sy1 - sh / 2, w: sw, h: sh };
      screen.position.set(L.screen.x, -L.screen.y, 0); screenMesh.scale.set(sw, sh, 1);
      var dpr = Math.min(window.devicePixelRatio || 1, 2), c = notesTex.userData.c;
      var tw = Math.min(1024, Math.round(sw * dpr)), th = Math.min(1024, Math.round(sh * dpr));
      if (c.width !== tw || c.height !== th) { c.width = tw; c.height = th; notesTex.dispose(); }
      S.notesDirty = true;
    }

    // ---------- loading ----------
    var resolveReady, rejectReady;
    var ready = new Promise(function (res, rej) { resolveReady = res; rejectReady = rej; });
    new THREE.GLTFLoader().load(glbUrl, function (gltf) {
      if (disposed) return;
      var model = gltf.scene;
      model.traverse(function (o) {
        if (o.isMesh) {
          o.frustumCulled = false;
          (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
            if (m.map) m.map.encoding = THREE.sRGBEncoding;
            if (PALETTE[m.name]) m.color.copy(lin(PALETTE[m.name]));
          });
        }
      });
      model.updateMatrixWorld(true);
      var box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), s = 1 / size.y;
      model.scale.multiplyScalar(s); model.updateMatrixWorld(true); box.setFromObject(model);
      var c = box.getCenter(new THREE.Vector3());
      model.position.x -= c.x; model.position.z -= c.z; model.position.y -= box.min.y;
      pivot.add(model);
      mixer = new THREE.AnimationMixer(model);
      gltf.animations.forEach(function (clip) {
        var a = mixer.clipAction(clip);
        if (clip.name !== 'Idle') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        actions[clip.name] = a;
      });
      mixer.addEventListener('finished', function (e) { if (e.action === current) play('Idle'); });
      if (actions.Idle) { actions.Idle.play(); current = actions.Idle; }
      // measure the rig at rest in character (pivot) space, then add the antenna on the head bone
      var keep = pivot.rotation.y; pivot.rotation.y = 0; mixer.update(0); botRoot.updateMatrixWorld(true);
      var pinv = new THREE.Matrix4().copy(pivot.matrixWorld).invert(), hb = new THREE.Box3(), v = new THREE.Vector3();
      model.traverse(function (o) { if (o.isBone) bones[o.name] = o; });
      var hbone = bones.Head_1 || bones.Head;
      if (hbone) {
        hbone.children.forEach(function (o) { if (!o.isBone) hb.union(new THREE.Box3().setFromObject(o, true)); });   // precise: vertex box
        hb.applyMatrix4(pinv);
        if (hb.isEmpty()) hb.setFromCenterAndSize(v.setFromMatrixPosition(hbone.matrixWorld).applyMatrix4(pinv), new THREE.Vector3(0.3, 0.3, 0.3));
        hb.getCenter(headC);
        var holder = new THREE.Group();                                         // maps character space into the head bone
        holder.matrixAutoUpdate = false; holder.matrix.copy(new THREE.Matrix4().multiplyMatrices(pinv, hbone.matrixWorld).invert());
        var grey = new THREE.MeshStandardMaterial({ color: lin(PALETTE.Grey), roughness: 0.6 });
        var stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.075, 8), grey);
        stalk.position.set(headC.x, hb.max.y + 0.03, headC.z);
        antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 10),
          new THREE.MeshStandardMaterial({ color: lin(HOLO.cyan), emissive: lin(HOLO.cyan), emissiveIntensity: 1.2, roughness: 0.3 }));
        antennaTip.position.set(headC.x, hb.max.y + 0.075, headC.z);
        holder.add(stalk); holder.add(antennaTip); hbone.add(holder);
      }
      pivot.rotation.y = keep;
      layout();
      resolveReady({ clips: Object.keys(actions) });
    }, undefined, function (err) { rejectReady(err); });

    // ---------- clips ----------
    function play(name, fade) {
      var a = actions[name]; if (!a || !mixer) return;
      fade = fade == null ? 0.25 : fade;
      if (a === current && name === 'Idle') return;
      a.reset(); a.setEffectiveTimeScale(1); a.setEffectiveWeight(1); a.fadeIn(fade); a.play();
      if (current && current !== a) current.fadeOut(fade);
      current = a;
    }
    function busy() { return current && current !== actions.Idle; }

    // ---------- gaze helpers (character-space yaw / pitch toward a world point) ----------
    var _v = new THREE.Vector3(), _ray = new THREE.Raycaster(), _ndc = new THREE.Vector2(), _plane = new THREE.Plane();
    function aim(world) {                                      // -> [pitch (down +), yaw]
      pivot.worldToLocal(_v.copy(world)).sub(headC);
      return [clamp(-Math.atan2(_v.y, Math.hypot(_v.x, _v.z)), -0.45, 0.6), clamp(Math.atan2(_v.x, _v.z), -0.9, 0.9)];
    }
    function pointerAim() {
      var r = canvas.getBoundingClientRect();
      _ndc.set((pointer.x - r.left) / Math.max(1, r.width) * 2 - 1, -((pointer.y - r.top) / Math.max(1, r.height)) * 2 + 1);
      _ray.setFromCamera(_ndc, camera);
      _plane.set(new THREE.Vector3(0, 0, 1), -Math.min(L.botH * 1.6, camera.position.z * 0.5));                     // a plane well in front of the bot: the visitor
      return _ray.ray.intersectPlane(_plane, _v) ? aim(_v.clone()) : [0, 0];
    }
    function notesAim() { return [0.4, 0, 0.06]; }                                // a glance down at the hand-held screen   // a glance, never the back of the head
    function screenWorld() { return new THREE.Vector3(L.screen ? L.screen.x : 0, L.screen ? -L.screen.y : 0, 0); }

    // ---------- procedural pose offsets, layered on the mixer in character space ----------
    var _pq = new THREE.Quaternion(), _pw = new THREE.Quaternion(), _pr = new THREE.Quaternion(), _pe = new THREE.Euler(0, 0, 0, 'YXZ');
    var poseBase = {};
    function unpose() { for (var n in poseBase) { bones[n].quaternion.copy(poseBase[n]); } poseBase = {}; }
    function pose(n, x, y, z) {
      var b = bones[n]; if (!b || Math.abs(x) + Math.abs(y) + Math.abs(z) < 1e-4) return;
      poseBase[n] = b.quaternion.clone();
      b.updateWorldMatrix(true, false); b.getWorldQuaternion(_pw);
      _pw.premultiply(_pq);                                                       // bone orientation in character space
      _pr.setFromEuler(_pe.set(x, y, z, 'YXZ'));
      b.quaternion.multiply(_pw.clone().invert().multiply(_pr).multiply(_pw));
    }

    // ---------- per-frame ----------
    var acc = { name: 0, topic: 0, message: 0 };
    function typewrite(dt) {                                       // displayed text chases the typed text
      var changed = false;
      ['name', 'topic', 'message'].forEach(function (k) {
        var dk = 'd' + k.charAt(0).toUpperCase() + k.slice(1), d = notes[dk], tgt = notes[k] || '';
        if (d === tgt) return;
        changed = true;
        if (reduced) { notes[dk] = tgt; return; }
        if (tgt.indexOf(d) !== 0) {                                // edited / deleted: back up to the common prefix
          var i = 0; while (i < d.length && i < tgt.length && d.charAt(i) === tgt.charAt(i)) i++;
          notes[dk] = d.slice(0, Math.max(i, d.length - Math.ceil(dt * 120))); return;
        }
        acc[k] += Math.max(40, (tgt.length - d.length) * 6) * dt;  // ~40 chars/s, faster when far behind
        var n = Math.floor(acc[k]); if (n < 1) return;
        acc[k] -= n; notes[dk] = tgt.slice(0, d.length + n);
      });
      return changed;
    }
    function frame(now) {
      raf = 0;
      if (disposed) return;
      var raw = Math.max(0, (now - lastT) / 1000), dt = Math.min(0.1, raw); lastT = now;
      S.t += Math.min(raw, 0.5); var t = S.t;                          // timelines keep wall-clock time on slow devices
      layout();
      if (mixer && L.ok) {
        // vertical offset: hidden -> peek -> standing (+ cheer hops)
        var off = 0;
        if (S.mode === 'hidden') off = L.hide;
        else if (S.mode === 'peek') {
          var p = t - S.peekT, peekOff = L.hide - 0.4 * L.botH;
          off = p < 0.5 ? L.hide + (peekOff - L.hide) * easeOut(p / 0.5) : p < 0.95 ? peekOff : peekOff * (1 - easeBack((p - 0.95) / 0.55));
          if (p > 1.2 && peekResolve) { var r0 = peekResolve; peekResolve = null; r0(); }
          if (p > 1.5) S.mode = 'live';
        }
        if (S.hop >= 0) { var hp = t - S.hop; off -= hp < 0.64 ? Math.abs(Math.sin(hp / 0.32 * Math.PI)) * 0.07 * L.botH * (hp < 0.32 ? 1 : 0.6) : 0; if (hp >= 0.64) S.hop = -1; }
        botRoot.position.set(L.cx, -(L.feet + off), 0);
        botRoot.visible = true;

        // holo screen + keyboard unfold once the bot is up
        var up = S.mode === 'hidden' ? 0 : S.mode === 'peek' ? sat((t - S.peekT - 1.0) / 0.5) : 1;
        S.unfold = reduced ? (S.mode === 'hidden' ? 0 : 1) : damp(S.unfold, up, 10, dt);
        var u = reduced ? S.unfold : easeBack(S.unfold);
        var sendK = sendScale(t);
        screenFold.scale.set(Math.max(1e-3, u * sendK[0]), Math.max(1e-3, u * (0.3 + 0.7 * u) * sendK[1]), 1);
        var flick = reduced ? 1 : 0.94 + 0.06 * Math.sin(t * 29) * Math.sin(t * 3.3);
        notesMat.opacity = Math.min(1, S.unfold) * flick * sendK[2];
        kb.scale.set(Math.max(1e-3, u * sendK[0]), Math.max(1e-3, u * sendK[1]), 1);
        S.typW = 0; notes.typingK = 0;
        keysMat.opacity = Math.min(1, S.unfold) * flick * sendK[2];
        S.holdW = damp(S.holdW, S.mode === 'live' ? 1 : 0, 6, dt);
        // tap: reach 0-0.2s, press lands at 0.2 (check + pip), release by 0.6
        var tk = t - S.tapT, tp = reduced ? 0 : tk < 0 ? 0 : tk < 0.2 ? easeOut(tk / 0.2) : tk < 0.6 ? 1 - easeIn((tk - 0.2) / 0.4) : 0;
        if (tk >= 0.2 && tab.pips !== tab.want) { tab.pips = tab.want; S.tabDirty = true; }
        var fl = tk >= 0.2 ? Math.max(0, 1 - (tk - 0.2) / 0.5) : 0, ck = tk >= 0.2 ? sat((tk - 0.2) / 0.35) : 0, ca = tk < 0.2 ? 0 : tk < 1.4 ? 1 : Math.max(0, 1 - (tk - 1.4) / 0.4);
        if (reduced) { fl = 0; ck = tk >= 0 && tk < 1.2 ? 1 : 0; ca = ck; }
        if (fl !== tab.flash || ck !== tab.check || ca !== tab.checkA) { tab.flash = fl; tab.check = ck; tab.checkA = ca; S.tabDirty = true; }

        // mixer, then pose offsets on top
        unpose();
        mixer.update(dt);
        botRoot.updateMatrixWorld(true);
        pivot.getWorldQuaternion(_pq).invert();
        S.oneW = damp(S.oneW, busy() ? 1 : 0, 8, dt);
        var tw = S.holdW * (1 - S.oneW), f = 3.2 * 2 * Math.PI; tp *= (1 - S.oneW);
        var tL = reduced ? 0 : tw * Math.pow(Math.max(0, Math.sin(f * t)), 4), tR = reduced ? 0 : tw * Math.pow(Math.max(0, Math.sin(f * t + Math.PI + 0.6 * Math.sin(t * 1.7))), 4);
        tL = 0; tR = 0;
        var tap = { UpperArmR: [TAPK.ua[0] * tp, TAPK.ua[1] * tp, TAPK.ua[2] * tp], LowerArmR: [TAPK.la[0] * tp, TAPK.la[1] * tp, TAPK.la[2] * tp], Palm2R: [TAPK.pa[0] * tp, TAPK.pa[1] * tp, TAPK.pa[2] * tp] };

        // head: forced gaze > typing (keys) > pointer > idle wander; antenna blinks
        var g = [0, 0, 0], gk = 1;
        if (S.gaze && t < S.gazeUntil) g = S.gaze === 'notes' ? notesAim() : S.gaze === 'orb' ? aim(orb.position).concat(0) : S.gaze.slice();
        else if (S.mode === 'peek') { var pp = t - S.peekT; g = [-0.1, pp > 0.5 && pp < 0.95 ? 0.35 * Math.sin((pp - 0.5) * 9) : 0, pp < 1.0 ? 0.28 : 0]; }
        else if (tk >= 0 && tk < 0.8) { g = [0.45, 0.05, 0]; }
        else if (S.typW > 0.3) { var pa = pointerAim(); g = [0.5, 0.12 * Math.sin(t * 1.3) + (performance.now() - pointer.last < 2500 ? 0.25 * pa[1] : 0), 0.04 * Math.sin(t * 0.8)]; }
        else {
          if (t > S.nextIdle) {                                                      // little idle beats every few seconds
            var r = Math.random(); S.idleKind = r < 0.4 ? 'tilt' : r < 0.75 ? 'notes' : 'down';
            S.idleSide = Math.random() < 0.5 ? -1 : 1; S.idleUntil = t + 1.4; S.nextIdle = t + 3 + Math.random() * 3.5;
          }
          var idle = t < S.idleUntil ? S.idleKind : null, pr = performance.now() - pointer.last < 3000;
          if (idle === 'notes') g = notesAim();
          else if (pr) g = pointerAim().concat(idle === 'tilt' ? 0.22 * S.idleSide : 0.05 * Math.sin(t * 0.7));
          else g = [idle === 'down' ? 0.25 : -0.05, 0.15 * Math.sin(t * 0.35), idle === 'tilt' ? 0.24 * S.idleSide : 0.05 * Math.sin(t * 0.7)];
        }
        if (reduced) { g[0] *= 0.6; g[1] *= 0.6; g[2] *= 0.5; }
        gk = 1 - 0.65 * S.oneW;
        var hr = reduced ? 4 : 9;
        head.x = damp(head.x, g[0] * gk, hr, dt); head.y = damp(head.y, g[1] * gk, hr, dt); head.z = damp(head.z, g[2] * gk, hr * 0.7, dt);
        var bob = reduced ? 0 : 0.03 * Math.sin(t * 1.9);
        pose('Torso_1', 0.05 * tw + bob * 0.3, head.y * 0.15, 0);
        pose('Neck', head.x * 0.25, head.y * 0.25, 0);
        pose('Head_1', head.x * 0.75, head.y * 0.75, head.z);
        for (var bn in HOLD) { var hp2 = HOLD[bn], ex = tap[bn] || [0, 0, 0]; pose(bn, hp2[0] * tw + ex[0], hp2[1] * tw + ex[1], hp2[2] * tw + ex[2]); }

        if (antennaTip) {
          if (t > S.nextBlink) { S.blink = t; S.nextBlink = t + 2.2 + Math.random() * 3; }
          var bk = t - S.blink, flash = bk < 0.12 || (bk > 0.22 && bk < 0.32) ? 1 : 0;
          antennaTip.material.emissiveIntensity = reduced ? 1.2 : 0.7 + 2.6 * flash + 1.4 * S.typW * (Math.sin(t * 22) > 0 ? 1 : 0);
        }
        if (S.tabDirty) { drawTablet(keysTex.userData.c.getContext('2d'), 256, 168, tab); keysTex.needsUpdate = true; S.tabDirty = false; }
        stepBeam(t);
      }
      // holo notes: typewriter + redraw (throttled to ~24 fps; scan bar / caret animate)
      if (typewrite(dt)) S.notesDirty = true;
      if (false && L.screen && mixer && (S.notesDirty || (t - S.lastDraw > (reduced ? 0.5 : 0.042)))) {
        var c = notesTex.userData.c, gx = c.getContext('2d'), sc = c.width / L.screen.w;
        gx.setTransform(sc, 0, 0, sc, 0, 0);
        drawNotes(gx, L.screen.w, L.screen.h, notes, t);
        notesTex.needsUpdate = true; S.notesDirty = false; S.lastDraw = t;
      }
      renderer.render(scene, camera);
      schedule();
    }
    function schedule() { if (!raf && !disposed && !hiddenTab && onScreen) raf = requestAnimationFrame(frame); }

    // ---------- the send beam ----------
    // 0-0.35 the note rolls up into a bar, 0.35-0.55 the bar pinches to a glowing packet,
    // 0.55-1.05 the packet streaks into the email button (behind it, so it vanishes into it),
    // 1.2-1.6 the screen unrolls again showing SENT. Reduced motion: a short dim + resolve.
    function sendScale(t) {
      if (S.sendT < 0) return [1, 1, 1];
      var s = t - S.sendT;
      if (reduced) return [1, 1, s < 0.5 ? 0.35 : 1];
      if (s < 0.35) return [1, 1 - 0.95 * easeIn(s / 0.35), 1 + 0.4 * s];
      if (s < 0.55) return [1 - 0.92 * easeOut((s - 0.35) / 0.2), 0.05, 1.2];
      if (s < 1.2) return [0.001, 0.001, 0];
      return [easeOut((s - 1.2) / 0.4), easeOut((s - 1.2) / 0.4), 1];
    }
    var beamFrom = new THREE.Vector3(), beamTo = new THREE.Vector3(), beamCtl = new THREE.Vector3(), _bp = new THREE.Vector3(), hist = [];
    function bez(k, out) { var a = 1 - k; return out.set(a * a * beamFrom.x + 2 * a * k * beamCtl.x + k * k * beamTo.x, a * a * beamFrom.y + 2 * a * k * beamCtl.y + k * k * beamTo.y, 30); }
    function stepBeam(t) {
      if (S.sendT < 0) return;
      var s = t - S.sendT;
      if (reduced) { if (s > 0.45 && sendResolve) { var r1 = sendResolve; sendResolve = null; r1(); } if (s > 0.6) { S.sendT = -1; S.gaze = null; } return; }
      var on = s > 0.4 && s < 1.08;
      orb.visible = on; streak.visible = on && s > 0.55;
      if (on) {
        var k = easeIn(sat((s - 0.55) / 0.5) * 0.85 + 0.15 * sat((s - 0.55) / 0.5));
        bez(s < 0.55 ? 0 : k, orb.position);
        var sz = s < 0.55 ? 0.35 + 0.65 * easeOut((s - 0.4) / 0.15) : 1 - 0.5 * k;
        orb.scale.setScalar(34 * sz); orb.material.opacity = 1;
        bez(Math.min(1, k + 0.02), _bp); var vx = _bp.x - orb.position.x, vy = _bp.y - orb.position.y, len = Math.hypot(vx, vy);
        hist.unshift(orb.position.clone()); hist.length = Math.min(hist.length, 12);
        var tail = hist[Math.min(hist.length - 1, 6)];
        var dl = Math.max(20, tail.distanceTo(orb.position) * 1.6);
        streak.position.copy(orb.position).lerp(tail, 0.45); streak.position.z = 29;
        streak.scale.set(dl + 30, 16 * sz, 1); streak.material.rotation = len > 0.01 ? Math.atan2(vy, vx) : 0;
        trail.forEach(function (tp, i) { var hpos = hist[Math.min(hist.length - 1, 3 + i * 3)]; tp.visible = s > 0.6; tp.position.copy(hpos); tp.scale.setScalar(18 * sz * (1 - i * 0.25)); tp.material.opacity = 0.5 - i * 0.14; });
      } else { trail.forEach(function (tp) { tp.visible = false; }); }
      if (s >= 1.05 && sendResolve) { var r2 = sendResolve; sendResolve = null; r2(); }
      if (s > 1.7) { S.sendT = -1; S.gaze = null; hist = []; }
    }

    // ---------- events ----------
    function onPointer(e) { pointer.x = e.clientX; pointer.y = e.clientY; pointer.last = performance.now(); }
    function onVis() { hiddenTab = document.hidden; lastT = performance.now(); schedule(); }
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('pointerdown', onPointer, { passive: true });
    document.addEventListener('visibilitychange', onVis);
    var ro = window.ResizeObserver ? new ResizeObserver(function () { L.key = ''; }) : null;
    if (ro) ro.observe(canvas);
    var io = window.IntersectionObserver ? new IntersectionObserver(function (en) { onScreen = en[en.length - 1].isIntersecting; lastT = performance.now(); schedule(); }) : null;
    if (io) io.observe(canvas);
    schedule();

    // ---------- API ----------
    function later(ms, fn) { var id = setTimeout(function () { timers.splice(timers.indexOf(id), 1); if (!disposed) fn(); }, ms); timers.push(id); }
    var api = {
      ready: ready,
      // rise from behind the anchor button: eyes over the edge, a look round, then pop up (overshoot)
      peek: function () {
        return ready.then(function () {
          if (disposed) return;
          if (reduced || S.mode !== 'hidden') { S.mode = 'live'; return; }
          return new Promise(function (res) { peekResolve = res; S.mode = 'peek'; S.peekT = S.t; });
        });
      },
      say: function (kind) {
        if (!mixer || disposed) return;
        if (kind === 'send') { api.send(); return; }
        if (kind === 'tap') { api.tap(); return; }
        S.typingUntil = -1;
        var CLIP = { hello: 'Wave', bye: 'Wave', nod: 'Yes', oops: 'No', cheer: 'ThumbsUp' };
        if (CLIP[kind]) play(CLIP[kind]);
        if (kind === 'cheer' && !reduced) S.hop = S.t;
        if (kind === 'think') { S.gaze = 'notes'; S.gazeUntil = S.t + 1.8; }
        if (kind === 'nod') { S.gaze = 'notes'; S.gazeUntil = S.t + 0.5; }
      },
      typing: function () {},                                       // no live typing: the bot taps on Next instead
      tap: function () { if (!mixer || disposed) return; if (busy()) play('Idle'); S.tapT = S.t; S.gaze = null; },
      setNotes: function (n) {
        n = n || {};
        ['name', 'topic', 'message', 'stage'].forEach(function (k) { if (n[k] != null && notes[k] !== String(n[k])) { notes[k] = String(n[k]); S.notesDirty = true; } });
        var want = { name: 0, topic: 1, message: 2, review: 3, sending: 3, sent: 3 }[notes.stage] || 0;
        if (want !== tab.want) { tab.want = want; if (want < tab.pips || S.t - S.tapT > 0.2) { tab.pips = want; S.tabDirty = true; } }
      },
      send: function () {
        return ready.then(function () {
          if (disposed) return;
          var a = anchorEl && anchorEl.getBoundingClientRect(), r = canvas.getBoundingClientRect();
          kbMesh.getWorldPosition(beamFrom); beamFrom.z = 30;
          beamTo.set(a ? (a.left + a.right) / 2 - r.left : L.cx, -(a ? (a.top + a.bottom) / 2 - r.top + 6 : L.bottom), 30);
          beamCtl.set((beamFrom.x + beamTo.x) / 2 + 20, Math.max(beamFrom.y, beamTo.y) + 60, 30);
          orb.position.copy(beamFrom); S.sendT = S.t; S.typingUntil = -1; S.gaze = 'orb'; S.gazeUntil = S.t + 1.4; hist = [];
          return new Promise(function (res) { sendResolve = res; later(3000, function () { if (sendResolve) { sendResolve(); sendResolve = null; } }); });
        });
      },
      dispose: function () {
        if (disposed) return;
        disposed = true;
        if (raf) cancelAnimationFrame(raf); raf = 0;
        timers.forEach(clearTimeout); timers = [];
        if (peekResolve) peekResolve(); if (sendResolve) sendResolve();
        window.removeEventListener('pointermove', onPointer); window.removeEventListener('pointerdown', onPointer);
        document.removeEventListener('visibilitychange', onVis);
        if (ro) ro.disconnect(); if (io) io.disconnect();
        if (mixer) { mixer.stopAllAction(); mixer.uncacheRoot(mixer.getRoot()); }
        scene.traverse(function (o) {
          if (o.geometry) o.geometry.dispose();
          if (o.isSkinnedMesh && o.skeleton && o.skeleton.dispose) o.skeleton.dispose();
          if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
            for (var p in m) if (m[p] && m[p].isTexture) m[p].dispose();
            m.dispose();
          });
        });
        [notesTex, keysTex, orbTex, streakTex].forEach(function (x) { x.dispose(); });
        renderer.dispose(); renderer.forceContextLoss();
        canvas.__contactBot = null;
      },
      _three: function () { return { scene: scene, camera: camera, renderer: renderer, pivot: pivot, bones: bones, antenna: antennaTip, headC: headC }; },
      _debug: function () { return { tab: { pips: tab.pips, want: tab.want, check: +tab.check.toFixed(2) }, mode: S.mode, clip: current ? current.getClip().name : null, typW: +S.typW.toFixed(2), notes: { name: notes.dName, topic: notes.dTopic, message: notes.dMessage, stage: notes.stage }, layout: L, sending: S.sendT >= 0, reduced: reduced, raf: !!raf, disposed: disposed }; }
    };
    canvas.__contactBot = api;
    return api;
  }

  window.ContactBot = { mount: mount };
})();
