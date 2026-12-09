/*
 * hero-stage.js - plain-script "hero select" 3D stage (no modules, no import maps).
 * Requires (loaded first via <script src>): three.min.js (r147), GLTFLoader.js (r147 examples/js).
 *
 *   var stage = HeroStage.mount(canvas, 'model/RobotExpressive.glb', { skin: 'base' });
 *   stage.ready.then(function (info) { ... });      // info.clips, info.skins, info.bones ...
 *   stage.play('Wave');                              // raw clip (one-shots return to Idle)
 *   stage.equip('homelab');                          // recolour + accessories, then perform('homelab')
 *   stage.perform().then(function (r) { ... });      // signature move of the current skin
 *   stage.setAccent('#8fb3ff');                      // rim lights + ground ring
 *   stage.setAccent('#8fb3ff', { ring: false });     // rim lights only (ring stays as is)
 *   stage.dispose();
 *
 * opts (all optional):
 *   accent        css color for rim lights + ground ring     (default '#ff7a1a', HUD signal orange)
 *   skin          skin id equipped on load (no move played)
 *   idleClip      clip to loop / return to                   (default 'Idle')
 *   loopClips     clip names that loop                       (default Idle, Dance, Running, Walking)
 *   fade          crossfade seconds                          (default 0.35)
 *   height        world height the model is normalized to    (default 2)
 *   fov           camera vertical fov in degrees             (default 30)
 *   margin        framing margin multiplier (>1 = looser)    (default 1.5)
 *   parallaxDeg   pointer parallax amplitude in degrees      (default 4)
 *   facing        model yaw in radians                       (default -0.35, a 3/4 heroic turn)
 *   onLoad(info) / onError(err)
 *   onPerform(phase, id)   phase 'start' | 'end'  (for captions; HeroStage.moves[id].beats has timings)
 *   idleMotion    per-skin idle motion (HeroStage.idles[id]); default true. Base walks in place on a
 *                 rolling low-poly hill (anime.js raises / sinks it); every other skin has its own loop.
 *                 Under prefers-reduced-motion: plain Idle in place, hill shown instantly, no scroll.
 *                 (idles marked reducedOK show a static variant instead, e.g. Courier's holo screens).
 *   lookAtPointer head (+ a little neck / upper torso) follows the pointer anywhere on the page while
 *                 idling (default true; smaller limits and slower under reduced motion)
 *   walkFacing    yaw of the hill walk                        (default -0.72)
 *   safeArea      { top, bottom } css px (or function (w, h) returning it) kept clear of the robot for page
 *                 HUD such as readouts and captions; the robot is framed in the band between (default none)
 *   safeMargin    vertical framing margin used inside a safe area (default 1.3)
 *
 * Optional: window.anime (anime.js v4/v5 UMD) loaded before this file drives the hill rise / sink, prop
 * stagger and walk<->jog speed changes; without it the same motions run on built-in easing.
 *   stage.setLookAt(false)                           // pointer look-at on/off at runtime
 *
 * Full-bleed character select (v8):
 *   frameRect     function (canvasW, canvasH) -> { x, y, w, h } css px (or a fixed object): where the
 *                 character is composed (~74% of the rect height, feet ~6% above its bottom). The scene
 *                 fills the whole canvas. Re-read on resize and on stage.reframe(). Overrides safeArea.
 *   rectFill      robot height / rect height target (default 0.69 => ~0.74 measured incl. perspective)
 *   quality       'high' | 'low' passed to scenes (default: 'low' when the viewport's short side < 600)
 *   stage.scene             current scene id (or null = neutral fallback: dark gradient + floor ring)
 *   stage.reframe()         re-read frameRect / sizes (call when the HUD layout changes)
 *   stage.setLookAt(on)     pointer look-at on/off
 * Scenes: HeroStage.registerScene(id, def) - see SCENE_API.md. The canvas is opaque now (scene
 * gradient background); stage lights light only the character, scene lights only the scene.
 * Retired ids alias: equip('piscoc') -> 'pinkytoe' (HeroStage.aliases).
 *
 * Globals: window.HeroStage = { mount, skins, moves, idles, characters, registerScene, scenes, sceneOf, aliases }
 */
(function () {
  'use strict';

  var DEG = Math.PI / 180;
  var SCENES = {}, SKIN_SCENE = {}, LIVE = [];
  var ALIASES = { piscoc: 'pinkytoe' };        // retired ids keep working
  function lin(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
  var V3 = function (x, y, z) { return new THREE.Vector3(x, y, z); };

  // ---------------------------------------------------------------------------
  // Easing + tiny timeline (no deps)
  // ---------------------------------------------------------------------------
  var EASE = {
    l: function (x) { return x; },
    i: function (x) { return x * x * x; },
    o: function (x) { return 1 - Math.pow(1 - x, 3); },
    io: function (x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; },
    sine: function (x) { return -(Math.cos(Math.PI * x) - 1) / 2; },
    back: function (x) { var c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
  };

  // Timeline: items are started when the playhead passes their start time and always
  // receive a final call with k = 1, so end states are exact even with large frame steps.
  function Timeline() { this.t = 0; this.items = []; this.end = 0; }
  Timeline.prototype._push = function (it) { this.items.push(it); this.end = Math.max(this.end, it.s + (it.d || 0)); return this; };
  // generic: fn(easedK, rawK, localTime)
  Timeline.prototype.tween = function (start, dur, fn, ease) {
    return this._push({ s: start, d: Math.max(dur, 1e-4), fn: fn, e: typeof ease === 'function' ? ease : EASE[ease || 'io'] });
  };
  Timeline.prototype.at = function (time, fn) { return this._push({ s: time, d: 0, call: fn }); };
  // per-frame callback over a window: fn(localTime, rawK)
  Timeline.prototype.every = function (start, dur, fn) {
    return this.tween(start, dur, function (k, raw, lt) { fn(lt, raw); }, 'l');
  };
  // tween a number property, Vector3, Color, Euler-like {x,y,z} or Quaternion toward `to`.
  // `from` is captured when the tween starts, so tweens chain naturally.
  Timeline.prototype.to = function (start, dur, target, key, to, ease) {
    var from = null;
    return this.tween(start, dur, function (k) {
      if (key != null) {                                       // numeric property
        if (from === null) from = target[key];
        target[key] = from + (to - from) * k;
      } else if (target.isQuaternion) {
        if (!from) from = target.clone();
        target.copy(from).slerp(to, k);
      } else if (target.isColor) {
        if (!from) from = target.clone();
        target.copy(from).lerp(to, k);
      } else {                                                 // Vector3 / Euler
        if (!from) from = { x: target.x, y: target.y, z: target.z };
        target.x = from.x + (to.x - from.x) * k;
        target.y = from.y + (to.y - from.y) * k;
        target.z = from.z + (to.z - from.z) * k;
        if (target.isEuler) target._onChangeCallback();
      }
    }, ease);
  };
  Timeline.prototype.update = function (dt) {
    this.t += dt;
    var t = this.t;
    for (var i = 0; i < this.items.length; i++) {
      var it = this.items[i];
      if (it.done || t < it.s) continue;
      if (it.call) { it.done = true; it.call(); continue; }
      var raw = Math.min(1, (t - it.s) / it.d);
      it.fn(it.e(raw), raw, Math.min(t - it.s, it.d));
      if (raw >= 1) it.done = true;
    }
    return t >= this.end;
  };

  // ---------------------------------------------------------------------------
  // Motions: property tweens on plain JS objects, run by anime.js (window.anime, v4/v5 API:
  // animate / stagger / spring) when the page loaded it, else by built-in easing. Either way the
  // stage clock drives them (autoplay:false + seek), so they pause with the render loop, follow
  // test stepping and cancel cleanly. Times in seconds.
  //   M.to(targets, { key: to | [from, to] }, { dur, delay, stagger, ease, onDone }) -> handle
  //   ease: linear | outExpo | inExpo | inOutSine | outQuad | inQuad | inOutQuad | outBack | spring
  // A newer motion on the same target + key replaces the older one (anime's 'replace' semantics).
  // ---------------------------------------------------------------------------
  var FB_EASE = {
    linear: EASE.l,
    outExpo: function (x) { return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); },
    inExpo: function (x) { return x <= 0 ? 0 : Math.pow(2, 10 * x - 10); },
    inOutSine: EASE.sine,
    outQuad: function (x) { return 1 - (1 - x) * (1 - x); },
    inQuad: function (x) { return x * x; },
    inOutQuad: function (x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; },
    outBack: EASE.back,
    spring: function (x) { return x >= 1 ? 1 : 1 - Math.exp(-6.5 * x) * Math.cos(8.5 * x); }
  };
  function animeLib() { var A = window.anime; return A && typeof A.animate === 'function' ? A : null; }
  function animeEase(A, name, dur) {
    if (name === 'spring') {
      var sp = A.spring || A.createSpring;
      if (sp) try { return sp({ bounce: 0.28, duration: Math.round(dur * 1000) }); } catch (e) {}
      return 'outBack';
    }
    if (typeof name === 'function') return name;
    return FB_EASE[name] ? name : 'outQuad';
  }
  function Motions() { this.list = []; }
  Motions.prototype.to = function (targets, props, o) {
    o = o || {};
    targets = Array.isArray(targets) ? targets : [targets];
    var keys = Object.keys(props), self = this;
    this.kill(targets, keys);
    var dur = Math.max(o.dur != null ? o.dur : 0.5, 1e-3), st = o.stagger || 0, A = animeLib();
    var h = { targets: targets, keys: keys, t: -(o.delay || 0), onDone: o.onDone, anime: !!A };
    if (A) {
      var p = {};
      keys.forEach(function (k) { p[k] = Array.isArray(props[k]) ? props[k].slice() : props[k]; });
      p.duration = dur * 1000; p.autoplay = false; p.composition = 'none';
      p.ease = animeEase(A, o.ease, dur);
      if (st && targets.length > 1) p.delay = A.stagger(st * 1000);
      h.anim = A.animate(targets.length === 1 ? targets[0] : targets, p);
      h.total = h.anim.duration / 1000;
    } else {
      var e = typeof o.ease === 'function' ? o.ease : FB_EASE[o.ease] || FB_EASE.outQuad, d = o.ease === 'spring' ? dur * 1.6 : dur;
      h.items = targets.map(function (tg, i) {
        var it = { tg: tg, s: i * st, from: {}, to: {} };
        keys.forEach(function (k) {
          var v = props[k];
          it.from[k] = Array.isArray(v) ? v[0] : tg[k]; it.to[k] = Array.isArray(v) ? v[1] : v;
        });
        return it;
      });
      h.ease = e; h.dur = d; h.total = (targets.length - 1) * st + d;
    }
    this.list.push(h);
    return h;
  };
  Motions.prototype.kill = function (targets, keys) {
    for (var i = this.list.length - 1; i >= 0; i--) {
      var h = this.list[i];
      if (h.targets.some(function (t) { return targets.indexOf(t) !== -1; }) &&
          h.keys.some(function (k) { return keys.indexOf(k) !== -1; })) {
        if (h.anim && h.anim.pause) try { h.anim.pause(); } catch (e) {}
        this.list.splice(i, 1);
      }
    }
  };
  Motions.prototype.update = function (dt) {
    var done = [];
    for (var i = 0; i < this.list.length; i++) {
      var h = this.list[i];
      h.t = Math.min(h.t + dt, h.total);
      if (h.t < 0) continue;
      if (h.anim) h.anim.seek(h.t * 1000);
      else h.items.forEach(function (it) {
        var raw = Math.max(0, Math.min(1, (h.t - it.s) / h.dur)), k = raw >= 1 ? 1 : h.ease(raw);
        if (raw <= 0 && !it.started) return;
        it.started = true;
        h.keys.forEach(function (key) { it.tg[key] = it.from[key] + (it.to[key] - it.from[key]) * k; });
      });
      if (h.t >= h.total) done.push(h);
    }
    for (var j = 0; j < done.length; j++) {
      var ix = this.list.indexOf(done[j]); if (ix !== -1) this.list.splice(ix, 1);
      if (done[j].onDone) done[j].onDone();
    }
  };
  Motions.prototype.clear = function () { this.kill([].concat.apply([], this.list.map(function (h) { return h.targets; })), [].concat.apply([], this.list.map(function (h) { return h.keys; }))); };

  // ---------------------------------------------------------------------------
  // Accessory builder helpers
  // ---------------------------------------------------------------------------
  function Builder(R) { this.R = R; this.refs = {}; }
  Builder.prototype.mat = function (hex, o) {
    o = o || {};
    var m = new THREE.MeshStandardMaterial({
      color: lin(hex), roughness: o.rough != null ? o.rough : 0.55, metalness: o.metal || 0.05,
      flatShading: o.flat !== false
    });
    if (o.emissive) { m.emissive = lin(o.emissive); m.emissiveIntensity = o.ei != null ? o.ei : 1; }
    if (o.map) { m.map = o.map; if (o.emissive) m.emissiveMap = o.map; }
    if (o.opacity != null) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
    if (o.double) m.side = THREE.DoubleSide;
    return m;
  };
  Builder.prototype.glow = function (hex, opacity) {
    return new THREE.MeshBasicMaterial({ color: lin(hex), transparent: true, opacity: opacity != null ? opacity : 1,
      blending: THREE.AdditiveBlending, premultipliedAlpha: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  };
  Builder.prototype.mesh = function (parent, geo, mat, pos, rot, scl) {
    var m = new THREE.Mesh(geo, mat);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    if (scl) m.scale.set(scl[0], scl[1], scl[2]);
    if (parent) parent.add(m);
    return m;
  };
  // item held in a hand's grip frame (see measureGrips): obj is authored with its back face on
  // z = 0, front (+Z) facing out of the grip, +Y = the item's 'up'. o.inward / o.along / o.lift
  // slide it across the fingers (toward the body), along the finger stack, and off the plate.
  Builder.prototype.grip = function (side, obj, o, name) {
    o = o || {};
    var G = this.R.grip && this.R.grip[side];
    var w = new THREE.Group(), inner = new THREE.Group();
    inner.add(obj); w.add(inner);
    if (!G) return { name: name, slot: 'hand' + side, at: this.R['hand' + side].clone(), obj: w };
    w.quaternion.copy(G.q);
    inner.position.set((side === 'R' ? -1 : 1) * (o.inward || 0), o.along || 0, o.lift || 0);
    if (o.rot) inner.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
    return { name: name, slot: 'hand' + side, at: G.o.clone(), obj: w, grip: true };
  };
  Builder.prototype.group = function (pos, rot) {
    var g = new THREE.Group();
    if (pos) g.position.set(pos[0], pos[1], pos[2]);
    if (rot) g.rotation.set(rot[0], rot[1], rot[2]);
    return g;
  };
  // rounded-rect slab (w x h in XY, depth d along Z), centered
  Builder.prototype.slab = function (w, h, d, r) {
    var sh = new THREE.Shape(), x = -w / 2, y = -h / 2;
    sh.moveTo(x + r, y); sh.lineTo(x + w - r, y); sh.quadraticCurveTo(x + w, y, x + w, y + r);
    sh.lineTo(x + w, y + h - r); sh.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    sh.lineTo(x + r, y + h); sh.quadraticCurveTo(x, y + h, x, y + h - r);
    sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y);
    var g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false, curveSegments: 3 });
    g.translate(0, 0, -d / 2);
    return g;
  };
  // box spanning two points (straps, arms)
  Builder.prototype.strap = function (parent, a, b, w, t, mat) {
    var A = V3(a[0], a[1], a[2]), Bv = V3(b[0], b[1], b[2]);
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, A.distanceTo(Bv), t), mat);
    m.position.copy(A).add(Bv).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(V3(0, 1, 0), Bv.clone().sub(A).normalize());
    parent.add(m); return m;
  };
  // canvas texture with a redraw(arg) hook: tex.userData.redraw(arg)
  Builder.prototype.tex = function (w, h, draw) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = c.getContext('2d');
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
    t.userData.redraw = function (arg, arg2) { draw(g, w, h, arg, arg2); t.needsUpdate = true; };
    draw(g, w, h);
    return t;
  };
  Builder.prototype.screen = function (parent, w, h, tex, pos, glow) {
    var m = this.mat('#ffffff', { map: tex, emissive: '#ffffff', ei: glow != null ? glow : 0.85, rough: 0.3 });
    return this.mesh(parent, new THREE.PlaneGeometry(w, h), m, pos);
  };

  // shared drawing helpers ------------------------------------------------------
  function polyLen(pts) { var L = 0; for (var i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
  // stroke the first `f` (0..1) of a polyline; map(x,y) -> canvas coords
  function strokePartial(g, pts, f, map) {
    var L = polyLen(pts) * f, p = map(pts[0][0], pts[0][1]);
    g.beginPath(); g.moveTo(p[0], p[1]);
    for (var i = 1; i < pts.length && L > 0; i++) {
      var a = pts[i - 1], b = pts[i], s = Math.hypot(b[0] - a[0], b[1] - a[1]), u = Math.min(1, L / s);
      p = map(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u); g.lineTo(p[0], p[1]); L -= s;
    }
    g.stroke();
  }
  function rectPts(x, y, w, h) { return [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]; }
  // the "webpage wireframe" sketched by clearlyenergy (units: plane-local, ~0.8 x 0.6)
  var WIREFRAME = [rectPts(-0.4, -0.29, 0.8, 0.58), rectPts(-0.34, 0.14, 0.68, 0.1),
                   rectPts(-0.34, -0.22, 0.31, 0.29), rectPts(0.03, -0.22, 0.31, 0.29)];
  var WIRE_DUR = [0.9, 0.5, 0.45, 0.45];

  function radialSprite(inner, outer) {
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var g = c.getContext('2d'), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, inner); grd.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.55)')); grd.addColorStop(1, outer);
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  // Camera-facing additive glow quad. A Mesh + MeshBasicMaterial (not THREE.Sprite) because the
  // basic shader premultiplies AFTER sRGB encoding, which keeps the transparent canvas's output
  // valid premultiplied colour (rgb <= alpha); sprites would composite with bright fringes.
  var _bq = new THREE.Quaternion();
  function glowSprite(tex, opacity) {
    var m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true,
      opacity: opacity != null ? opacity : 1, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
      depthWrite: false, toneMapped: false }));
    m.onBeforeRender = function (r, sc, cam) {
      m.parent.getWorldQuaternion(_bq).invert();
      m.quaternion.copy(_bq.multiply(cam.quaternion));
      m.updateMatrix(); m.updateMatrixWorld();          // modelViewMatrix is computed after this hook
    };
    return m;
  }

  // ---------------------------------------------------------------------------
  // Skin table. Coordinates are character space (model 2 units tall, feet y=0,
  // facing +Z, +X = character's LEFT), measured from the rig in Idle frame 0.
  // palette keys are the model's material names: Main (body), Grey (trim), Black (eyes/brows).
  // accent = suggested rim-light colour on the gunmetal HUD (#121417 / #1b1f24).
  // items(B) returns [{ name, slot: head|torso|handL|handR, at: Vector3, obj }]; B.refs holds
  // handles the signature moves animate.
  // ---------------------------------------------------------------------------
  var SKINS = {
    base: {
      label: 'Base', accent: '#ff7a1a',
      palette: { Main: '#d6d0c2', Grey: '#4f5866', Black: '#1b1e24' },
      items: function (B) {
        var h = B.R.head, dark = B.mat('#2b3038'), acc = B.mat('#ff7a1a');
        var g = B.group();
        B.mesh(g, new THREE.CylinderGeometry(0.17, 0.17, 0.1, 16), dark, [-0.03, 0, 0], [0, 0, Math.PI / 2]);
        B.mesh(g, new THREE.CylinderGeometry(0.1, 0.1, 0.03, 12), acc, [-0.09, 0, 0], [0, 0, Math.PI / 2]);
        var curve = new THREE.CatmullRomCurve3([V3(-0.07, -0.05, 0.08), V3(-0.04, -0.2, 0.34), V3(0.12, -0.3, 0.6), V3(0.3, -0.31, 0.66)]);
        B.mesh(g, new THREE.TubeGeometry(curve, 20, 0.022, 6, false), dark);
        var tipMat = B.mat('#ff7a1a', { emissive: '#ff7a1a', ei: 0.15 });
        B.refs.micTip = B.mesh(g, new THREE.CapsuleGeometry(0.045, 0.07, 3, 8), tipMat, [0.32, -0.31, 0.66], [0, 0, Math.PI / 2]);
        B.refs.mic = g;
        return [{ name: 'headset', slot: 'head', at: V3(h.min.x, h.c.y - 0.02, h.c.z + 0.05), obj: g }];
      }
    },
    scraper: {
      label: 'Scraper', accent: '#ffb347',
      palette: { Main: '#3d7fd6', Grey: '#e9e3d6', Black: '#16202e' },
      items: function (B) {
        var R = B.R, h = R.head, frame = B.mat('#1c2330');
        // wrap-around visor in front of the eyes; side arms end inside the head shell
        var rv = Math.max(h.s.x, h.s.z) / 2 + 0.16, th = 1.15;
        var v = B.group();
        B.refs.visorGlass = B.mesh(v, new THREE.CylinderGeometry(rv, rv, 0.17, 28, 1, true, -th, th * 2),
          B.mat('#ffb347', { emissive: '#ff9a1f', ei: 0.45, opacity: 0.62, double: true, rough: 0.2 }));
        B.mesh(v, new THREE.CylinderGeometry(rv + 0.005, rv + 0.005, 0.03, 28, 1, true, -th, th * 2), B.mat('#1c2330', { double: true }), [0, 0.1, 0]);
        B.mesh(v, new THREE.CylinderGeometry(rv + 0.005, rv + 0.005, 0.03, 28, 1, true, -th, th * 2), B.mat('#1c2330', { double: true }), [0, -0.1, 0]);
        [-1, 1].forEach(function (sx) {
          var ex = sx * rv * Math.sin(th), ez = rv * Math.cos(th);
          B.strap(v, [ex, 0, ez], [sx * (h.s.x / 2 - 0.06), 0, 0.12], 0.05, 0.04, frame);
        });
        B.refs.visor = v;
        // tablet with a data grid, left hand
        var t = B.group();
        B.mesh(t, B.slab(0.36, 0.48, 0.04, 0.05), B.mat('#1c2330'), [0, 0, 0.02]);
        var grid = B.tex(128, 160, drawGrid);
        B.refs.gridTex = grid;
        B.screen(t, 0.3, 0.41, grid, [0, 0, 0.042], 0.9);
        B.refs.tablet = t;
        return [
          { name: 'visor', slot: 'head', at: V3(h.c.x, h.c.y - 0.01, h.c.z), obj: v },
          B.grip('L', t, { inward: 0.1, along: 0.1 }, 'tablet')
        ];
      }
    },
    homelab: {
      label: 'Homelab', accent: '#4fd1a5',
      palette: { Main: '#2e9a78', Grey: '#2b3138', Black: '#0f1417' },
      items: function (B) {
        var R = B.R, h = R.head, t = R.torso;
        var dark = B.mat('#252a31'), mid = B.mat('#3a424c');
        function led(hex, glow) { return B.mat(hex, { emissive: glow, ei: 1.2 }); }
        // over-ear headphones
        var rB = h.s.x / 2 + 0.07;
        var hp = B.group();
        B.mesh(hp, new THREE.TorusGeometry(rB, 0.045, 6, 32, Math.PI), dark, null, null, [1, 0.95, 1]);
        B.mesh(hp, new THREE.TorusGeometry(rB + 0.01, 0.06, 6, 12, Math.PI * 0.4), mid, null, [0, 0, Math.PI * 0.3]);
        B.refs.rings = [];
        [-1, 1].forEach(function (sx) {
          B.mesh(hp, new THREE.CylinderGeometry(0.21, 0.21, 0.14, 18), dark, [sx * rB, 0, 0], [0, 0, Math.PI / 2]);
          B.refs.rings.push(B.mesh(hp, new THREE.TorusGeometry(0.15, 0.018, 6, 24), led('#7cf0b0', '#4fe39a'), [sx * (rB + 0.072), 0, 0], [0, Math.PI / 2, 0]));
        });
        // rack-unit backpack
        var bp = B.group();
        var W = t.s.x + 0.16, Hh = 0.5, D = 0.22;
        B.mesh(bp, new THREE.BoxGeometry(W, Hh, D), dark);
        B.refs.strips = []; B.refs.leds = []; B.refs.bars = [];
        [0.15, 0, -0.15].forEach(function (y, i) {
          B.mesh(bp, new THREE.BoxGeometry(W - 0.12, 0.1, 0.02), mid, [0, y, -D / 2 - 0.01]);
          B.refs.strips.push(B.mesh(bp, new THREE.BoxGeometry(W * 0.45, 0.022, 0.01), led('#7cf0b0', '#4fe39a'), [-W * 0.12, y, -D / 2 - 0.022]));
          B.refs.leds.push(B.mesh(bp, new THREE.BoxGeometry(0.035, 0.035, 0.01), i === 1 ? led('#ffb347', '#ff9a1f') : led('#7cf0b0', '#4fe39a'), [W / 2 - 0.12, y, -D / 2 - 0.022]));
        });
        [-1, 1].forEach(function (sx) {
          var bar = B.mesh(bp, new THREE.BoxGeometry(0.012, Hh * 0.7, 0.04), led('#7cf0b0', '#4fe39a'), [sx * (W / 2 + 0.006), 0, 0]);
          bar.userData.h = Hh * 0.7; B.refs.bars.push(bar);
        });
        B.strap(bp, [-0.12, Hh / 2, 0], [0.12, Hh / 2, 0], 0.04, 0.04, mid);
        return [
          { name: 'headphones', slot: 'head', at: V3(h.c.x, h.c.y - 0.12, h.c.z - 0.02), obj: hp },
          { name: 'rack', slot: 'torso', at: V3(0, t.min.y + 0.3, t.min.z - D / 2 - 0.03), obj: bp }
        ];
      }
    },
    flipper: {
      label: 'Flipper', accent: '#8fb3ff', rim: 0.8,
      palette: { Main: '#ef8a2e', Grey: '#3a3f48', Black: '#16181c' },
      items: function (B) {
        var R = B.R, h = R.head;
        var body = B.mat('#2a2e35'), grey = B.mat('#5b636e'), mint = B.mat('#9be7c4', { emissive: '#6fd6a8', ei: 1.1 });
        // handheld gadget, right hand
        // authored for the grip frame: back on z = 0 (rests on the fingers), screen on +Z
        var gd = B.group();
        B.mesh(gd, B.slab(0.26, 0.4, 0.07, 0.06), body, [0, 0, 0.035]);
        var scr = B.tex(96, 64, drawGadget);
        B.refs.screenTex = scr;
        B.refs.screen = B.screen(gd, 0.2, 0.14, scr, [0, 0.08, 0.072], 0.7);
        B.mesh(gd, new THREE.CylinderGeometry(0.055, 0.055, 0.02, 12), grey, [0, -0.09, 0.075], [Math.PI / 2, 0, 0]);
        B.mesh(gd, new THREE.CylinderGeometry(0.022, 0.022, 0.03, 8), mint, [0, -0.09, 0.08], [Math.PI / 2, 0, 0]);
        B.mesh(gd, new THREE.CylinderGeometry(0.014, 0.014, 0.12, 6), grey, [0.09, 0.25, 0.035]);
        B.refs.gadget = gd;
        // antenna + earpiece on head
        var an = B.group(null, [0, 0, -0.25]);
        B.mesh(an, new THREE.CylinderGeometry(0.065, 0.08, 0.1, 10), body, [0, 0, 0]);
        B.mesh(an, new THREE.CylinderGeometry(0.014, 0.014, 0.36, 6), grey, [0, 0.22, 0]);
        B.refs.antTip = B.mesh(an, new THREE.IcosahedronGeometry(0.045, 0), B.mat('#9be7c4', { emissive: '#6fd6a8', ei: 1.1 }), [0, 0.42, 0]);
        B.refs.antenna = an;
        var ep = B.group();
        B.mesh(ep, new THREE.CylinderGeometry(0.12, 0.12, 0.08, 14), body, [0.02, 0, 0], [0, 0, Math.PI / 2]);
        B.mesh(ep, new THREE.CylinderGeometry(0.05, 0.05, 0.02, 10), mint, [0.065, 0, 0], [0, 0, Math.PI / 2]);
        return [
          B.grip('R', gd, { inward: 0.08, along: 0.13 }, 'gadget'),   // thumb on the right bezel, below the screen, clear of the jog wheel
          { name: 'antenna', slot: 'head', at: V3(h.c.x + h.s.x * 0.3, h.max.y - 0.16, h.c.z - 0.15), obj: an },
          { name: 'earpiece', slot: 'head', at: V3(h.max.x, h.c.y - 0.04, h.c.z + 0.05), obj: ep }
        ];
      }
    },
    bulk: {
      label: 'Bulk', accent: '#ffc857', rim: 0.8,
      palette: { Main: '#c0463b', Grey: '#efe5d3', Black: '#2a1c1a' },
      items: function (B) {
        var R = B.R, t = R.torso;
        var strapM = B.mat('#f2c14e'), card = B.mat('#f7f3ea'), navy = B.mat('#2c3e66'), grey = B.mat('#8b93a1');
        // lanyard + badge
        var ly = B.group();
        [-1, 1].forEach(function (sx) { B.strap(ly, [sx * 0.17, 0.42, -0.14], [sx * 0.035, 0.13, 0], 0.05, 0.012, strapM); });
        B.mesh(ly, new THREE.BoxGeometry(0.05, 0.05, 0.03), grey, [0, 0.13, 0]);
        var badge = B.group(null, [0, 0, 0]);
        B.mesh(badge, B.slab(0.21, 0.27, 0.02, 0.03), card);
        B.mesh(badge, new THREE.BoxGeometry(0.21, 0.06, 0.024), navy, [0, 0.105, 0]);
        B.mesh(badge, new THREE.BoxGeometry(0.075, 0.09, 0.024), grey, [-0.05, -0.005, 0]);
        B.mesh(badge, new THREE.BoxGeometry(0.08, 0.016, 0.024), navy, [0.045, 0.02, 0]);
        B.mesh(badge, new THREE.BoxGeometry(0.08, 0.016, 0.024), grey, [0.045, -0.015, 0]);
        B.mesh(badge, new THREE.BoxGeometry(0.17, 0.02, 0.024), B.mat('#c0463b'), [0, -0.095, 0]);
        ly.add(badge);
        B.refs.badge = badge;
        // folder stack, left hand
        var fs = B.group();
        B.refs.folders = [];
        ['#f2c14e', '#3f6fb5', '#efe5d3'].forEach(function (col, i) {
          var g = new THREE.BoxGeometry(0.34, 0.42, 0.04); g.translate(0.17, 0, 0);   // pivot on the spine (x = 0)
          B.refs.folders.push(B.mesh(fs, g, B.mat(col), [-0.02, i * 0.012, 0.022 + i * 0.045], [0, 0, (i - 1) * 0.03]));
        });
        var pg = new THREE.BoxGeometry(0.3, 0.4, 0.03); pg.translate(0.15, 0, 0);
        B.refs.folders.push(B.mesh(fs, pg, B.mat('#ffffff'), [0.0, 0.015, 0.045]));
        return [
          { name: 'lanyard', slot: 'torso', at: V3(0, t.min.y + 0.2, t.max.z + 0.04), obj: ly },
          B.grip('L', fs, { inward: -0.04, along: 0.06 }, 'folders')
        ];
      }
    },
    clearlyenergy: {
      label: 'Clearly Energy', accent: '#ff8a5c', rim: 0.45,
      palette: { Main: '#8a5cd0', Grey: '#f2c84b', Black: '#1d1630' },
      items: function (B) {
        var R = B.R, h = R.head;
        var knit = B.mat('#ff7a5c'), cuff = B.mat('#d9573c'), pom = B.mat('#fff1e0');
        // beanie
        var rx = h.s.x / 2 - 0.02, rz = h.s.z / 2 - 0.02;
        var bn = B.group(null, [-0.22, 0, 0]);
        B.mesh(bn, new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), knit, [0, 0, 0], null, [rx, 0.52, rz]);
        B.mesh(bn, new THREE.CylinderGeometry(1, 1.02, 0.14, 20, 1), cuff, [0, 0.03, 0], null, [rx + 0.02, 1, rz + 0.02]);
        for (var i = 0; i < 6; i++) B.mesh(bn, new THREE.BoxGeometry(0.025, 0.12, 0.02), cuff, [Math.sin(i * 0.35 - 0.87) * (rx + 0.03), 0.03, Math.cos(i * 0.35 - 0.87) * (rz + 0.03)], [0, i * 0.35 - 0.87, 0]);
        B.mesh(bn, new THREE.IcosahedronGeometry(0.1, 1), pom, [0, 0.56, 0]);
        // drawing tablet (left hand) + stylus (right hand)
        var tb = B.group();
        B.mesh(tb, B.slab(0.46, 0.32, 0.035, 0.04), B.mat('#231b38'), [0, 0, 0.0175]);
        var art = B.tex(128, 88, drawArt);
        B.refs.artTex = art;
        B.screen(tb, 0.38, 0.25, art, [0, 0, 0.037], 0.8);
        // stylus lies in the slot between thumb and fingers, tip out past the fingertips, pitched
        // down out of the hand (grip rot) so the tip meets the tablet while the fist hovers above it
        var st = B.group();
        var pen = B.group([0, 0, 0.025], [0, 0, Math.PI / 2]);
        B.mesh(pen, new THREE.CylinderGeometry(0.022, 0.022, 0.4, 8), B.mat('#f2c84b'));
        B.refs.stylusTip = B.mesh(pen, new THREE.ConeGeometry(0.022, 0.07, 8), B.mat('#231b38', { emissive: '#ff7a5c', ei: 0 }), [0, -0.235, 0], [Math.PI, 0, 0]);
        B.mesh(pen, new THREE.CylinderGeometry(0.026, 0.026, 0.05, 8), knit, [0, 0.12, 0]);
        st.add(pen);
        B.refs.stylus = st;
        return [
          { name: 'beanie', slot: 'head', at: V3(h.c.x, h.max.y - 0.42, h.c.z - 0.04), obj: bn },
          B.grip('L', tb, { inward: 0.15, along: 0.02 }, 'drawtab'),
          B.grip('R', st, { inward: 0.06, along: 0.0, rot: [0, -1.0, 0] }, 'stylus')
        ];
      }
    },
    qesst: {
      label: 'QESST', accent: '#6fa8ff', rim: 0.6,
      palette: { Main: '#f0b429', Grey: '#2c4f8c', Black: '#121a2b' },
      items: function (B) {
        var R = B.R, t = R.torso;
        var body = B.mat('#2a2d33'), blk = B.mat('#101215');
        // camera, right hand
        // authored for the grip: body back on z = 0 side faces the photographer (+Z), lens points -Z
        var cam = B.group();
        B.mesh(cam, B.slab(0.3, 0.2, 0.15, 0.03), body, [0, 0, 0.075]);
        B.mesh(cam, new THREE.CylinderGeometry(0.075, 0.08, 0.1, 16), blk, [0, -0.01, -0.045], [Math.PI / 2, 0, 0]);
        B.refs.lens = B.mesh(cam, new THREE.CylinderGeometry(0.055, 0.055, 0.01, 16), B.mat('#5aa9ff', { emissive: '#2f6fd0', ei: 0.6, rough: 0.15 }), [0, -0.01, -0.098], [Math.PI / 2, 0, 0]);
        B.mesh(cam, new THREE.BoxGeometry(0.1, 0.05, 0.08), body, [0.06, 0.12, 0.09]);
        B.mesh(cam, new THREE.CylinderGeometry(0.02, 0.02, 0.02, 8), B.mat('#e0483b'), [-0.09, 0.11, 0.06]);
        B.mesh(cam, new THREE.BoxGeometry(0.12, 0.08, 0.01), B.mat('#2b4a6e', { emissive: '#3d6a9e', ei: 0.4 }), [0.02, 0.01, 0.152]);
        B.refs.camera = cam;
        // solar backpack: panel hangs from a hinge on the pack's top edge
        var sp = B.group();
        B.mesh(sp, new THREE.BoxGeometry(0.5, 0.44, 0.18), B.mat('#3a4150'));
        var cells = B.tex(160, 96, function (c, w, hh, sheen) {    // sheen: 0..1 position of a glint band
          c.fillStyle = '#c9d6e8'; c.fillRect(0, 0, w, hh);
          for (var r = 0; r < 4; r++) for (var k = 0; k < 7; k++) { c.fillStyle = (r + k) % 2 ? '#1d3a78' : '#22468e'; c.fillRect(3 + k * 22.4, 3 + r * 23, 20, 21); }
          if (sheen != null) {
            var x0 = -60 + sheen * (w + 120), g = c.createLinearGradient(x0 - 30, 0, x0 + 30, hh * 0.4);
            g.addColorStop(0, 'rgba(190,220,255,0)'); g.addColorStop(0.5, 'rgba(190,220,255,0.55)'); g.addColorStop(1, 'rgba(190,220,255,0)');
            c.fillStyle = g; c.fillRect(0, 0, w, hh);
          }
        });
        B.refs.cellTex = cells;
        var pm = B.mat('#ffffff', { map: cells, emissive: '#7fb6ff', ei: 0, rough: 0.25, metal: 0.3 });
        B.refs.cellMat = pm;
        var hinge = B.group([0, 0.26, -0.12], [0.22, 0, 0]);
        var panel = B.group([0, -0.25, -0.02]);
        B.mesh(panel, new THREE.BoxGeometry(0.98, 0.5, 0.03), B.mat('#c9d6e8'));
        B.mesh(panel, new THREE.PlaneGeometry(0.95, 0.47), pm, [0, 0, -0.017], [0, Math.PI, 0]);
        B.mesh(panel, new THREE.PlaneGeometry(0.95, 0.47), pm, [0, 0, 0.017]);
        hinge.add(panel); sp.add(hinge);
        B.mesh(sp, new THREE.CylinderGeometry(0.025, 0.025, 0.9, 8), B.mat('#6b7380'), [0, 0.26, -0.12], [0, 0, Math.PI / 2]);
        B.refs.hinge = hinge;
        return [
          B.grip('R', cam, { inward: 0.17, along: 0.02 }, 'camera'),
          { name: 'solar', slot: 'torso', at: V3(0, t.min.y + 0.28, t.min.z - 0.12), obj: sp }
        ];
      }
    },
    renoscan: {
      label: 'RenoScan', accent: '#ffa94d', rim: 0.85,
      palette: { Main: '#c9b28a', Grey: '#3a3f47', Black: '#17191c' },
      items: function (B) {
        var R = B.R, h = R.head, yel = B.mat('#f5b83a', { rough: 0.4 }), dark = B.mat('#22262c'), grey = B.mat('#5b636e');
        // hard hat: dome + ridge + wide brim (longer at the front)
        var rx = h.s.x / 2 + 0.01, rz = h.s.z / 2 + 0.01;
        var hat = B.group();
        B.mesh(hat, new THREE.SphereGeometry(1, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), yel, null, null, [rx, 0.46, rz]);
        B.mesh(hat, new THREE.CylinderGeometry(1, 1, 0.035, 28), yel, [0, 0.01, 0.06], null, [rx + 0.05, 1, rz + 0.12]);
        B.mesh(hat, new THREE.BoxGeometry(0.11, 0.08, 2), yel, [0, 0.43, 0], null, [1, 1, rz * 0.82]);
        B.mesh(hat, new THREE.CylinderGeometry(1, 1, 0.06, 28, 1, true), B.mat('#2b2f36', { double: true }), [0, 0.05, 0], null, [rx + 0.005, 1, rz + 0.005]);
        B.refs.hat = hat;
        // LiDAR scanner (phone-style), right hand: plan screen in front, lens cluster on the back
        var sc = B.group();
        B.mesh(sc, B.slab(0.24, 0.42, 0.045, 0.05), dark, [0, 0, 0.0225]);
        var tex = B.tex(64, 112, drawPlan);
        B.refs.scanTex = tex;
        B.refs.scanScreen = B.screen(sc, 0.2, 0.36, tex, [0, 0, 0.047], 0.85);
        var lens = B.group([0.05, 0.12, -0.003]);
        [[-0.03, 0.03], [0.03, 0.03], [-0.03, -0.03]].forEach(function (p) {
          B.mesh(lens, new THREE.CylinderGeometry(0.026, 0.026, 0.02, 14), grey, [p[0], p[1], -0.008], [Math.PI / 2, 0, 0]);
          B.mesh(lens, new THREE.CylinderGeometry(0.016, 0.016, 0.022, 12), B.mat('#0b0d10', { rough: 0.15 }), [p[0], p[1], -0.01], [Math.PI / 2, 0, 0]);
        });
        B.refs.lidar = B.mat('#ff6a3d', { emissive: '#ff5a2a', ei: 0.4 });
        B.refs.lidarDot = B.mesh(lens, new THREE.SphereGeometry(0.013, 8, 6), B.refs.lidar, [0.03, -0.03, -0.012]);
        sc.add(lens);
        B.refs.scanner = sc;
        // tape measure (shown by the idle gesture, spans both palms)
        var tape = B.group();
        B.refs.tapeBar = B.mesh(tape, new THREE.BoxGeometry(1, 0.012, 0.035), B.mat('#f5d042', { emissive: '#c89a10', ei: 0.15 }));
        tape.visible = false;
        B.refs.tape = tape;
        return [
          { name: 'hardhat', slot: 'head', at: V3(h.c.x, h.max.y - 0.36, h.c.z), obj: hat },
          B.grip('R', sc, { inward: 0.11, along: 0.08 }, 'scanner'),   // thumb on the right bezel, not over the plan
          { name: 'tape', slot: 'root', at: V3(0, 0, 0), obj: tape }
        ];
      }
    },
    toastique: {
      label: 'Toastique', accent: '#e8a43c', rim: 0.75,
      palette: { Main: '#efe2c8', Grey: '#8e2b23', Black: '#2b1813' },
      items: function (B) {
        var R = B.R, h = R.head, t = R.torso;
        var maroon = B.mat('#8e2b23'), cream = B.mat('#f7efe1'), gold = B.mat('#e8a43c', { rough: 0.4 }), dark = B.mat('#2b1813');
        // café cap: crown seated over the head like the hard hat, gold band, short front brim
        var rx = h.s.x / 2 + 0.01, rz = h.s.z / 2 + 0.01;
        var cap = B.group(), capM = B.mat('#8e2b23', { double: true });
        B.mesh(cap, new THREE.SphereGeometry(1, 22, 9, 0, Math.PI * 2, 0, Math.PI / 2), capM, null, null, [rx, 0.44, rz]);
        B.mesh(cap, new THREE.CylinderGeometry(1, 1, 0.08, 26, 1, true), B.mat('#e8a43c', { double: true }), [0, 0.04, 0], null, [rx + 0.006, 1, rz + 0.006]);
        B.mesh(cap, new THREE.CylinderGeometry(1, 1, 0.04, 20, 1, false, -0.85, 1.7), capM, [0, 0.015, 0.06], null, [rx * 0.82, 1, rz + 0.18]);
        B.mesh(cap, new THREE.IcosahedronGeometry(0.05, 0), gold, [0, 0.44, 0]);
        B.refs.cap = cap;
        // apron: bib + pocket + gold tie loop, worn on the torso front
        var ap = B.group();
        B.mesh(ap, B.slab(0.56, 0.62, 0.025, 0.05), maroon, [0, 0, 0]);
        B.mesh(ap, B.slab(0.3, 0.13, 0.03, 0.02), B.mat('#6f2019'), [0, -0.12, 0.004]);
        B.mesh(ap, new THREE.BoxGeometry(0.16, 0.035, 0.03), gold, [0, 0.21, 0.006]);
        [-1, 1].forEach(function (sx) { B.strap(ap, [sx * 0.22, 0.3, -0.01], [sx * 0.12, 0.52, -0.12], 0.04, 0.012, maroon); });
        B.refs.apron = ap;
        // stock tablet, left hand
        var tb = B.group();
        B.mesh(tb, B.slab(0.36, 0.48, 0.04, 0.05), dark, [0, 0, 0.02]);
        var st = B.tex(112, 150, drawStock);
        B.refs.stockTex = st;
        B.screen(tb, 0.3, 0.41, st, [0, 0, 0.042], 0.85);
        B.refs.tablet = tb;
        // handheld stock scanner, right hand: small screen in front, red read window on the back
        var sc = B.group();
        B.mesh(sc, B.slab(0.2, 0.36, 0.05, 0.05), B.mat('#3a2a24'), [0, 0, 0.025]);
        B.mesh(sc, B.slab(0.21, 0.12, 0.055, 0.03), gold, [0, 0.13, 0.026]);
        var sct = B.tex(32, 48, function (c, w, hh, on) { c.fillStyle = on ? '#3f8f5a' : '#1d2a22'; c.fillRect(0, 0, w, hh); c.fillStyle = '#d8f5df'; for (var i = 0; i < 7; i++) c.fillRect(5 + i * 3.2, 14, i % 3 ? 1.5 : 2.5, 20); });
        B.refs.scanTex = sct;
        B.screen(sc, 0.14, 0.18, sct, [0, -0.04, 0.052], 0.8);
        B.refs.laser = B.mat('#ff3b2f', { emissive: '#ff2a1a', ei: 0.3 });
        B.refs.laserDot = B.mesh(sc, new THREE.BoxGeometry(0.12, 0.03, 0.01), B.refs.laser, [0, 0.13, -0.003]);
        B.refs.scanner = sc;
        return [
          { name: 'cap', slot: 'head', at: V3(h.c.x, h.max.y - 0.36, h.c.z), obj: cap },
          { name: 'apron', slot: 'torso', at: V3(0, t.min.y + 0.3, t.max.z + 0.015), obj: ap },
          B.grip('L', tb, { inward: 0.1, along: 0.1 }, 'tablet'),
          B.grip('R', sc, { inward: 0.1, along: 0.06 }, 'scanner')
        ];
      }
    },
    community: {
      label: 'Community', outfit: 'Plum beanie + caterpillar bib', accent: '#e6d389', rim: 0.75,
      palette: { Main: '#f8e8cc', Grey: '#914e56', Black: '#2f2a35' },
      items: function (B) {
        var R = B.R, h = R.head, t = R.torso;
        var maroon = B.mat('#914e56'), cream = B.mat('#fbf4e6'), gold = B.mat('#e6d389', { rough: 0.4 }), dark = B.mat('#2f2a35');
        // café cap: crown seated over the head like the hard hat, gold band, short front brim
        var rx = h.s.x / 2 + 0.01, rz = h.s.z / 2 + 0.01;
        var cap = B.group(), capM = B.mat('#914e56', { double: true });
        B.mesh(cap, new THREE.SphereGeometry(1, 22, 9, 0, Math.PI * 2, 0, Math.PI / 2), capM, null, null, [rx, 0.44, rz]);
        B.mesh(cap, new THREE.CylinderGeometry(1, 1, 0.08, 26, 1, true), B.mat('#e6d389', { double: true }), [0, 0.04, 0], null, [rx + 0.006, 1, rz + 0.006]);
                B.mesh(cap, new THREE.IcosahedronGeometry(0.085, 1), gold, [0, 0.5, 0]);
        B.refs.cap = cap;
        // apron: bib + pocket + gold tie loop, worn on the torso front
        var ap = B.group();
        B.mesh(ap, B.slab(0.56, 0.62, 0.025, 0.05), cream, [0, 0, 0]);
        [['#b4551f', -0.18], ['#97800f', -0.06], ['#2e6f63', 0.06], ['#5a3a4e', 0.18]].forEach(function (sg) { B.mesh(ap, B.slab(0.115, 0.07, 0.034, 0.03), B.mat(sg[0]), [sg[1], -0.12, 0.004]); });
        B.mesh(ap, new THREE.SphereGeometry(0.045, 10, 8), B.mat('#2f2a35'), [0.27, -0.12, 0.02]);
        B.mesh(ap, new THREE.BoxGeometry(0.16, 0.035, 0.03), gold, [0, 0.21, 0.006]);
        [-1, 1].forEach(function (sx) { B.strap(ap, [sx * 0.22, 0.3, -0.01], [sx * 0.12, 0.52, -0.12], 0.04, 0.012, dark); });
        B.refs.apron = ap;
        // stock tablet, left hand
        var tb = B.group();
        B.mesh(tb, B.slab(0.36, 0.48, 0.04, 0.05), dark, [0, 0, 0.02]);
        var st = B.tex(112, 150, drawFeed);
        B.refs.stockTex = st;
        B.screen(tb, 0.3, 0.41, st, [0, 0, 0.042], 0.85);
        B.refs.tablet = tb;
        // handheld stock scanner, right hand: small screen in front, red read window on the back
        var sc = B.group();
        B.mesh(sc, B.slab(0.2, 0.36, 0.05, 0.05), B.mat('#4d303f'), [0, 0, 0.025]);
        B.mesh(sc, B.slab(0.21, 0.12, 0.055, 0.03), gold, [0, 0.13, 0.026]);
        var sct = B.tex(32, 48, function (c, w, hh, on) { c.fillStyle = '#fbf4e6'; c.fillRect(0, 0, w, hh); c.fillStyle = on ? '#e6d389' : '#dfd0ae'; c.fillRect(0, 0, w, 11); c.fillStyle = '#2f2a35'; c.fillRect(4, 16, 20, 3); c.fillStyle = on ? '#914e56' : '#b9a9a0'; for (var i = 0; i < 4; i++) c.fillRect(4, 24 + i * 5, 24 - i * 3, 2); c.fillStyle = on ? '#2e6f63' : '#c9bfb5'; c.fillRect(4, 42, 10, 3); });
        B.refs.scanTex = sct;
        B.screen(sc, 0.14, 0.18, sct, [0, -0.04, 0.052], 0.8);
        B.refs.laser = B.mat('#e6d389', { emissive: '#e6d389', ei: 0.3 });
        B.refs.laserDot = B.mesh(sc, new THREE.BoxGeometry(0.12, 0.03, 0.01), B.refs.laser, [0, 0.13, -0.003]);
        B.refs.scanner = sc;
        return [
          { name: 'cap', slot: 'head', at: V3(h.c.x, h.max.y - 0.36, h.c.z), obj: cap },
          { name: 'apron', slot: 'torso', at: V3(0, t.min.y + 0.3, t.max.z + 0.015), obj: ap },
          B.grip('L', tb, { inward: 0.1, along: 0.1 }, 'tablet'),
          B.grip('R', sc, { inward: 0.1, along: 0.06 }, 'scanner')
        ];
      }
    },
    a11y: {
      label: 'A11y', accent: '#ffe14d', rim: 0.75,
      palette: { Main: '#e6e4de', Grey: '#17191d', Black: '#111317' },
      items: function (B) {
        var R = B.R, h = R.head, brass = B.mat('#e0b84a', { metal: 0.5, rough: 0.35 });
        // contrast lens (monocle) over the right eye, with a chain to the side of the head
        var mono = B.group();
        B.mesh(mono, new THREE.TorusGeometry(0.17, 0.024, 8, 28), brass);
        B.refs.lensGlass = B.mesh(mono, new THREE.CircleGeometry(0.16, 28), B.mat('#ffe14d', { emissive: '#ffd21a', ei: 0.25, opacity: 0.38, double: true, rough: 0.1 }), [0, 0, 0.005]);
        var chain = new THREE.CatmullRomCurve3([V3(-0.15, -0.08, 0), V3(-0.25, -0.3, -0.12), V3(-0.3, -0.25, -0.4)]);
        B.mesh(mono, new THREE.TubeGeometry(chain, 12, 0.008, 4, false), brass);
        B.refs.mono = mono;
        // checklist clipboard, left hand
        var cb = B.group();
        B.mesh(cb, B.slab(0.36, 0.48, 0.03, 0.03), B.mat('#8a5a35'), [0, 0, 0.015]);
        var ck = B.tex(96, 128, drawChecklist);
        B.refs.checkTex = ck;
        B.screen(cb, 0.31, 0.41, ck, [0, -0.015, 0.032], 0.55);
        B.mesh(cb, new THREE.BoxGeometry(0.14, 0.05, 0.03), B.mat('#9aa3ad', { metal: 0.6 }), [0, 0.22, 0.035]);
        B.refs.clipboard = cb;
        return [
          { name: 'monocle', slot: 'head', at: V3(-0.24, h.c.y - 0.03, h.max.z + 0.03), obj: mono },
          B.grip('L', cb, { inward: 0.1, along: 0.1 }, 'clipboard')
        ];
      }
    },
    // The Pinky Toe, powered by PISCOC (the CMS behind the site): signal dish pack + cable belt
    // from the CMS, pink kicks from the magazine, a wrist pad to write the issue on.
    pinkytoe: {
      label: 'Pinky Toe', outfit: 'Signal dish + pink kicks', accent: '#ff6fae', rim: 0.7,
      palette: { Main: '#3b3a46', Grey: '#ff5fa2', Black: '#15131a' },
      items: function (B) {
        var R = B.R, F = R.foot, t = R.torso;
        var pink = B.mat('#ff4f9a'), white = B.mat('#f7f3ee'), hot = B.mat('#ff8fc2');
        var char = B.mat('#2b2a31'), mid = B.mat('#45424d'), glowPink = B.mat('#ff8fc4', { emissive: '#ff5fa2', ei: 0.9 });
        function kick(sx) {
          var g = B.group(), cz = F.c.z;
          B.mesh(g, new THREE.BoxGeometry(F.s.x + 0.07, 0.05, F.s.z + 0.08), white, [0, 0.02, cz - R.footL.z + 0.01]);
          B.mesh(g, B.slab(F.s.x + 0.04, F.s.z + 0.02, 0.12, 0.08), pink, [0, 0.1, cz - R.footL.z - 0.01], [Math.PI / 2, 0, 0]);
          B.mesh(g, new THREE.BoxGeometry(F.s.x + 0.04, 0.07, 0.12), hot, [0, 0.18, cz - R.footL.z - 0.16]);
          for (var i = 0; i < 3; i++) B.mesh(g, new THREE.BoxGeometry(F.s.x * 0.7, 0.012, 0.025), white, [0, 0.165, cz - R.footL.z + 0.02 + i * 0.055]);
          B.mesh(g, new THREE.BoxGeometry(0.012, 0.05, 0.16), white, [sx * (F.s.x / 2 + 0.021), 0.09, cz - R.footL.z]);   // side stripe
          return g;
        }
        // utility belt with coiled cables + a plug
        var belt = B.group();
        var rx = t.s.x / 2 + 0.05, rz = t.s.z / 2 + 0.05;
        B.mesh(belt, new THREE.CylinderGeometry(1, 1, 0.09, 24, 1, true), B.mat('#2b2a31', { double: true }), null, null, [rx, 1, rz]);
        B.mesh(belt, new THREE.BoxGeometry(0.12, 0.1, 0.03), B.mat('#f4d7e3', { metal: 0.4 }), [0, 0, rz + 0.01]);
        var cols = ['#ff5fa2', '#f7f3ee', '#ffb3d1'];
        [-1, 1].forEach(function (sx, j) {
          for (var i = 0; i < 3; i++) B.mesh(belt, new THREE.TorusGeometry(0.075, 0.016, 6, 18), B.mat(cols[(i + j) % 3]), [sx * (rx + 0.03), -0.02, 0.02 - i * 0.035], [0, Math.PI / 2, 0]);
        });
        // backpack with the signal dish on a mast
        var bp = B.group();
        B.mesh(bp, new THREE.BoxGeometry(0.46, 0.4, 0.18), char);
        B.refs.packGlow = B.mesh(bp, new THREE.BoxGeometry(0.3, 0.06, 0.02), glowPink, [0, 0.08, -0.1]);
        // tall mast: the dish peeks over his head, so it reads from the front too
        var mast = B.group([0.2, 0.2, -0.02]);
        B.mesh(mast, new THREE.CylinderGeometry(0.022, 0.022, 1.0, 8), mid, [0, 0.5, 0]);
        B.mesh(mast, new THREE.CylinderGeometry(0.035, 0.035, 0.05, 8), pink, [0, 0.62, 0]);
        var dish = B.group([0, 1.02, 0]);
        var dh = B.group(null, [-0.35, 0, 0]);
        B.mesh(dh, new THREE.SphereGeometry(0.2, 18, 8, 0, Math.PI * 2, 0, 0.9), B.mat('#f4eef2', { double: true, rough: 0.35 }), [0, 0, 0], [Math.PI / 2, 0, 0]);
        B.mesh(dh, new THREE.TorusGeometry(0.155, 0.012, 6, 24), pink, [0, 0, 0.068]);
        B.mesh(dh, new THREE.CylinderGeometry(0.008, 0.008, 0.2, 6), mid, [0, 0, 0.09], [Math.PI / 2, 0, 0]);
        B.refs.dishTip = B.mesh(dh, new THREE.SphereGeometry(0.024, 8, 6), B.mat('#ff8fc4', { emissive: '#ff5fa2', ei: 0.8 }), [0, 0, 0.19]);
        dish.add(dh); mast.add(dish); bp.add(mast);
        B.refs.dish = dish; B.refs.dishHead = dh;
        // wrist pad on the left forearm (screen faces up/out along the forearm)
        var pad = B.group();
        B.mesh(pad, B.slab(0.2, 0.13, 0.03, 0.025), char, [0, 0, 0.015]);
        var pt = B.tex(96, 64, drawPad);
        B.refs.padTex = pt;
        B.refs.padScreen = B.screen(pad, 0.17, 0.1, pt, [0, 0, 0.031], 0.8);
        B.refs.pad = pad;
        var A = R.armL;
        return [
          { name: 'kickL', slot: 'footL', at: V3(R.footL.x, R.footL.y - 0.02, R.footL.z), obj: kick(1) },
          { name: 'kickR', slot: 'footR', at: V3(R.footR.x, R.footR.y - 0.02, R.footR.z), obj: kick(-1) },
          { name: 'belt', slot: 'torso', at: V3(0, t.min.y + 0.04, t.c.z), obj: belt },
          { name: 'dishpack', slot: 'torso', at: V3(0, t.min.y + 0.3, t.min.z - 0.1), obj: bp },
          A ? { name: 'wristpad', slot: 'armL', at: A.at, obj: (function () { var w = new THREE.Group(); w.quaternion.copy(A.q); w.add(pad); return w; })() }
            : { name: 'wristpad', slot: 'handL', at: R.handL.clone(), obj: pad }
        ];
      }
    },
    bbtour: {
      label: 'BB Tour', accent: '#9d8cff', rim: 0.8,
      palette: { Main: '#4fb0c6', Grey: '#f5efe4', Black: '#14232b' },
      items: function (B) {
        var R = B.R, h = R.head, cap = B.mat('#9d8cff'), capD = B.mat('#6f5fe0');
        // guide cap: crown + forward peak + button
        var c = B.group();
        var rx = h.s.x / 2 - 0.01, rz = h.s.z / 2 - 0.01;
        B.mesh(c, new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), cap, null, null, [rx, 0.4, rz]);
        B.mesh(c, new THREE.CylinderGeometry(0.42, 0.42, 0.03, 20, 1, false, -Math.PI / 2, Math.PI), capD, [0, 0.01, rz - 0.05], null, [1.1, 1, 1]);
        B.mesh(c, new THREE.SphereGeometry(0.05, 10, 6), capD, [0, 0.4, 0]);
        // tour flag: pole + rippling pennant (left hand)
        // pole lies in the slot between thumb and fingers (fist closes around it)
        var f = B.group([0, 0, 0.026]);
        B.mesh(f, new THREE.CylinderGeometry(0.02, 0.02, 1.15, 8), B.mat('#c9ced6', { metal: 0.5 }), [0, 0.42, 0]);
        B.mesh(f, new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8), B.mat('#3a3550'), [0, 0, 0]);         // grip sleeve
        B.mesh(f, new THREE.SphereGeometry(0.035, 10, 6), B.mat('#ffe14d'), [0, 1.0, 0]);
        var fg = new THREE.PlaneGeometry(0.42, 0.28, 10, 4); fg.translate(0.21, 0, 0);
        var ftex = B.tex(96, 64, function (g, w, hh) {
          g.fillStyle = '#9d8cff'; g.fillRect(0, 0, w, hh);
          g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(22, 14); g.lineTo(46, 32); g.lineTo(22, 50); g.closePath(); g.fill();
          g.fillRect(52, 26, 30, 12);
        });
        B.refs.flagCloth = B.mesh(f, fg, B.mat('#ffffff', { map: ftex, double: true, flat: false }), [-0.01, 0.84, 0], [0, Math.PI, 0]);
        B.refs.flagCloth.userData.rest = fg.attributes.position.array.slice();
        B.refs.flag = f;
        return [
          { name: 'cap', slot: 'head', at: V3(h.c.x, h.max.y - 0.36, h.c.z), obj: c },
          B.grip('L', f, { inward: 0.0, along: 0.0 }, 'flag')
        ];
      }
    }

  };

  // canvas painters (arg undefined = resting look) -------------------------------
  // rows: number of rows filled by a scan (undefined = all, resting); scroll (idle reading): rows
  // scroll up by `scroll` row-heights, with a soft cursor row
  function drawGrid(c, w, hh, rows, scroll) {
    c.fillStyle = '#0e1622'; c.fillRect(0, 0, w, hh);
    c.fillStyle = '#ffb347'; c.fillRect(8, 8, w - 16, 18);
    if (scroll != null) {
      c.save(); c.beginPath(); c.rect(0, 32, w, hh - 34); c.clip();
      var base = Math.floor(scroll), fr = scroll - base;
      for (var rr = 0; rr < 9; rr++) for (var kk = 0; kk < 4; kk++) {
        var ri = rr + base, y = 34 + (rr - fr) * 17;
        var cl = (ri * 7 + kk * 3) % 11 === 0 ? '#ffb347' : (ri % 2 ? '#2d4a6e' : '#3d6a9e');
        if (rr === 3) cl = kk === 0 ? '#ffe2a8' : '#5a86bd';
        c.fillStyle = cl; c.fillRect(8 + kk * 29, y, (ri * 13 + kk * 5) % 4 === 0 ? 14 : 26, 14);
      }
      c.restore();
      return;
    }
    for (var r = 0; r < 7; r++) for (var k = 0; k < 4; k++) {
      var col = (r + k) % 5 === 0 ? '#ffb347' : (r % 2 ? '#2d4a6e' : '#3d6a9e');
      if (rows != null) col = r < rows ? (r === rows - 1 ? '#ffe2a8' : col) : '#172434';
      c.fillStyle = col; c.fillRect(8 + k * 29, 34 + r * 17, 26, 14);
    }
  }
  function drawGadget(c, w, hh, phase) {
    phase = phase || 0;
    c.fillStyle = '#9be7c4'; c.fillRect(0, 0, w, hh);
    c.strokeStyle = '#173a2c'; c.lineWidth = 3; c.beginPath();
    var amp = phase ? 1 + 0.6 * Math.abs(Math.sin(phase * 9)) : 1;
    for (var x = 4; x < w - 4; x += 2) {
      var xx = x + phase * 60;
      c.lineTo(x, 40 + Math.sin(xx * 0.18) * 11 * amp * Math.sin(xx * 0.045 + 1));
    }
    c.stroke();
    c.fillStyle = '#173a2c';
    if (phase) {                                 // scrolling marquee
      c.font = 'bold 11px monospace';
      var txt = 'TRACK 07 > PLAYING > ', tw = c.measureText(txt).width, off = -((phase * 40) % tw);
      c.fillText(txt + txt + txt, off + 4, 14);
    } else c.fillRect(6, 6, 22, 8);
  }
  // prog undefined = brush strokes; 0..4 = wireframe progress; {doodle: f, seed} = idle doodle
  function drawArt(c, w, hh, prog) {
    c.fillStyle = '#2f2550'; c.fillRect(0, 0, w, hh);
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (prog != null && typeof prog === 'object') {
      var sd = prog.seed || 0, pts = [];
      for (var i = 0; i < 14; i++) {
        var a = i / 13 * Math.PI * 2.4 + sd;
        pts.push([w / 2 + Math.cos(a * 1.3 + sd) * (30 + 12 * Math.sin(a * 2.1 + sd * 3)) * (0.5 + i / 26),
                  hh / 2 + Math.sin(a * 1.7) * (20 + 8 * Math.cos(a * 1.4 + sd)) * (0.5 + i / 26)]);
      }
      c.lineWidth = 4; c.strokeStyle = sd % 2 < 1 ? '#ff7a5c' : '#f2c84b';
      strokePartial(c, pts, Math.max(0, Math.min(1, prog.doodle)), function (x, y) { return [x, y]; });
      return;
    }
    if (prog == null) {
      c.lineWidth = 7; c.strokeStyle = '#ff7a5c';
      c.beginPath(); c.moveTo(14, 64); c.bezierCurveTo(40, 6, 70, 90, 112, 22); c.stroke();
      c.lineWidth = 4; c.strokeStyle = '#f2c84b';
      c.beginPath(); c.moveTo(18, 30); c.bezierCurveTo(50, 50, 80, 10, 110, 60); c.stroke();
      return;
    }
    c.lineWidth = 3; c.strokeStyle = '#ff9a7a';
    var map = function (x, y) { return [w / 2 + x * 140, hh / 2 - y * 130]; };
    for (var i = 0; i < WIREFRAME.length; i++) {
      var f = Math.max(0, Math.min(1, prog - i));
      if (f > 0) strokePartial(c, WIREFRAME[i], f, map);
    }
  }

  // scanner screen: floor plan; prog 0..1 = scan sweep in progress, undefined = resting plan
  function drawPlan(c, w, hh, prog) {
    c.fillStyle = '#0f1b24'; c.fillRect(0, 0, w, hh);
    var f = prog == null ? 1 : prog, id = function (x, y) { return [x, y]; };
    c.lineCap = 'round'; c.strokeStyle = '#ffa94d'; c.lineWidth = 3;
    strokePartial(c, [[9, 16], [w - 9, 16], [w - 9, hh - 12], [9, hh - 12], [9, 16]], Math.min(1, f * 1.4), id);
    c.lineWidth = 2;
    if (f > 0.6) strokePartial(c, [[9, hh * 0.55], [w * 0.55, hh * 0.55], [w * 0.55, hh - 12]], (f - 0.6) / 0.4, id);
    c.fillStyle = '#5ad1ff'; if (f > 0.85) { c.fillRect(w - 11, 34, 4, 22); c.fillRect(24, hh - 14, 18, 4); }
    c.fillStyle = '#ffa94d'; c.fillRect(6, 4, 26, 6);
    if (prog != null && prog < 1) {                    // sweep line
      var y = 16 + (hh - 28) * ((prog * 3) % 1);
      c.fillStyle = 'rgba(255,169,77,0.35)'; c.fillRect(6, y - 2, w - 12, 4);
    }
  }
  // checklist on the clipboard: n rows ticked (undefined = 2)
  function drawChecklist(c, w, hh, n) {
    if (n == null) n = 2;
    c.fillStyle = '#f4f1ea'; c.fillRect(0, 0, w, hh);
    c.fillStyle = '#17191d'; c.fillRect(8, 10, w - 16, 10);
    for (var i = 0; i < 5; i++) {
      var y = 32 + i * 18;
      c.strokeStyle = '#17191d'; c.lineWidth = 2; c.strokeRect(10, y, 11, 11);
      c.fillStyle = '#9aa3ad'; c.fillRect(28, y + 3, w - 40 - (i % 2) * 14, 5);
      if (i < n) { c.strokeStyle = '#1f9d55'; c.lineWidth = 3; c.beginPath(); c.moveTo(11, y + 6); c.lineTo(15, y + 10); c.lineTo(23, y - 1); c.stroke(); }
    }
  }
  // generic slide for the a11y move (no app chrome, just layout blocks)
  function drawSlide(c, w, hh, v) {
    c.fillStyle = '#eef1f5'; c.fillRect(0, 0, w, hh);
    c.fillStyle = ['#3d6a9e', '#7a4fb0', '#2e8a6a'][v % 3]; c.fillRect(0, 0, w, 18);
    c.fillStyle = '#17191d'; c.fillRect(10, 26, w * 0.55, 8);
    c.fillStyle = '#9aa3ad'; for (var i = 0; i < 3; i++) c.fillRect(10, 42 + i * 9, w * 0.42, 4);
    c.fillStyle = '#c9d6e8'; c.fillRect(w * 0.58, 40, w * 0.34, hh - 52);
  }
  // issue marker: red "!" or green check
  function drawMark(c, w, hh, ok) {
    c.clearRect(0, 0, w, hh);
    c.fillStyle = ok ? '#1fbf6a' : '#e5483b'; c.beginPath(); c.arc(w / 2, hh / 2, w / 2 - 2, 0, 7); c.fill();
    c.strokeStyle = '#ffffff'; c.fillStyle = '#ffffff'; c.lineWidth = w * 0.12; c.lineCap = 'round';
    if (ok) { c.beginPath(); c.moveTo(w * 0.28, hh * 0.52); c.lineTo(w * 0.44, hh * 0.68); c.lineTo(w * 0.72, hh * 0.34); c.stroke(); }
    else { c.fillRect(w * 0.45, hh * 0.22, w * 0.1, hh * 0.36); c.fillRect(w * 0.45, hh * 0.66, w * 0.1, hh * 0.1); }
  }
  // newsprint page: masthead, headline, columns; stamped = red PUBLISHED stamp
  // wrist pad UI: prog undefined = resting; 0..1 = typing the issue; 1 = sent
  function drawPad(c, w, hh, prog) {
    c.fillStyle = '#1d1622'; c.fillRect(0, 0, w, hh);
    c.fillStyle = '#ff5fa2'; c.fillRect(0, 0, w, 11);
    c.fillStyle = '#fff1f7'; c.fillRect(5, 3, 18, 5);
    var f = prog == null ? 0.45 : prog, L = [0.8, 0.62, 0.74, 0.5];
    for (var i = 0; i < 4; i++) {
      var k = Math.max(0, Math.min(1, f * 4 - i));
      c.fillStyle = '#6b5a72'; c.fillRect(6, 17 + i * 9, (w - 12) * L[i], 4);
      if (k > 0) { c.fillStyle = '#ffd6ea'; c.fillRect(6, 17 + i * 9, (w - 12) * L[i] * k, 4); }
    }
    var done = prog != null && prog >= 1;
    c.fillStyle = done ? '#ff5fa2' : '#4a3a52'; c.fillRect(w - 34, hh - 15, 28, 11);
    c.fillStyle = '#fff1f7'; c.beginPath(); c.moveTo(w - 26, hh - 13); c.lineTo(w - 12, hh - 9.5); c.lineTo(w - 26, hh - 6); c.closePath(); c.fill();
  }
  // holo screens for the Courier (PISCOC back end) idle. Drawn on black: the panels are additive,
  // so black is see-through and the bright frame / text glow. (t = idle clock, pub = 0..1 "Published")
  var HOLO = { cyan: '#5ff3ff', pink: '#ff6fae', white: '#eafcff', dim: '#123a46', dimP: '#4a1733' };
  function holoFrame(c, w, hh, col, dim, title) {
    c.fillStyle = '#000000'; c.fillRect(0, 0, w, hh);
    c.fillStyle = dim; c.fillRect(4, 4, w - 8, hh - 8);
    c.globalAlpha = 0.55; c.fillStyle = '#000000'; c.fillRect(6, 24, w - 12, hh - 30); c.globalAlpha = 1;
    c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(4, 4, w - 8, hh - 8);
    c.lineWidth = 4; c.beginPath();
    [[4, 18, 4, 4, 18, 4], [w - 18, 4, w - 4, 4, w - 4, 18], [4, hh - 18, 4, hh - 4, 18, hh - 4], [w - 18, hh - 4, w - 4, hh - 4, w - 4, hh - 18]].forEach(function (p) { c.moveTo(p[0], p[1]); c.lineTo(p[2], p[3]); c.lineTo(p[4], p[5]); });
    c.stroke();
    c.fillStyle = col; c.fillRect(4, 4, w - 8, 18);
    c.fillStyle = '#000000'; c.font = 'bold 12px monospace'; c.textBaseline = 'middle'; c.textAlign = 'left';
    c.fillText(title, 10, 13.5);
  }
  function holoScan(c, w, hh, t) {                       // scanlines + a slow scan bar
    c.fillStyle = 'rgba(0,0,0,0.38)';
    for (var y = 24; y < hh - 4; y += 3) c.fillRect(4, y, w - 8, 1);
    if (t != null) { var sy = 24 + ((t * 40) % (hh - 28)); c.fillStyle = 'rgba(120,240,255,0.10)'; c.fillRect(4, sy, w - 8, 6); }
  }
  function holoTick(c, x, y, s, col) { c.strokeStyle = col; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x, y); c.lineTo(x + s * 0.35, y + s * 0.4); c.lineTo(x + s, y - s * 0.45); c.stroke(); }
  function holoPublished(c, w, hh, k) {
    if (!k) return;
    c.globalAlpha = Math.min(1, k * 1.4);
    c.fillStyle = '#000000'; c.fillRect(24, 50, w - 48, 64);
    c.fillStyle = HOLO.dimP; c.fillRect(24, 50, w - 48, 64);
    c.strokeStyle = HOLO.pink; c.lineWidth = 3; c.strokeRect(24, 50, w - 48, 64);
    c.fillStyle = '#ffd6ea'; c.font = 'bold 26px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('Published', w / 2 + 12, 82);
    holoTick(c, 40, 82, 22, '#ffd6ea');
    c.globalAlpha = 1; c.textAlign = 'left';
  }
  var HOLO_REQ = [['POST', '/articles', 201], ['GET', '/issues/42', 200], ['PUT', '/media/cover', 204], ['POST', '/sync', 202],
                  ['GET', '/authors', 200], ['PATCH', '/articles/7', 200], ['POST', '/newsletter', 201], ['GET', '/health', 200],
                  ['DELETE', '/drafts/3', 204], ['GET', '/issues', 200], ['POST', '/webhooks', 202], ['GET', '/tags', 304]];
  function drawHoloLog(c, w, hh, t, pub) {
    t = t || 0;
    holoFrame(c, w, hh, HOLO.cyan, HOLO.dim, 'PISCOC / api log');
    var sc = t * 1.6, base = Math.floor(sc), fr = sc - base;
    c.save(); c.beginPath(); c.rect(6, 26, w - 12, hh - 32); c.clip();
    c.font = 'bold 12px monospace'; c.textBaseline = 'alphabetic';
    for (var k = 0; k < 9; k++) {
      var i = base + k, R = HOLO_REQ[(i * 7) % HOLO_REQ.length], y = 40 + (k - fr) * 14.5;
      var s = 31 + i * 3, tm = '12:' + ('0' + ((4 + Math.floor(s / 60)) % 60)).slice(-2) + ':' + ('0' + (s % 60)).slice(-2);
      c.fillStyle = '#3f8f9c'; c.fillText(tm, 10, y);
      c.fillStyle = HOLO.pink; c.fillText(R[0], 76, y);
      c.fillStyle = HOLO.white; c.fillText(R[1], 76 + c.measureText(R[0] + ' ').width, y);
      c.fillStyle = R[2] < 300 ? '#7dffb0' : HOLO.cyan; c.fillText(String(R[2]), w - 38, y);
    }
    c.restore();
    c.fillStyle = HOLO.cyan; if ((t * 2) % 1 < 0.5) c.fillRect(10, hh - 12, 8, 3);
    holoScan(c, w, hh, t);
    holoPublished(c, w, hh, pub);
  }
  function drawHoloSync(c, w, hh, t, pub) {
    t = t || 0;
    holoFrame(c, w, hh, HOLO.pink, HOLO.dimP, 'SYNC QUEUE');
    var names = ['Discord', 'Instagram', 'Airtable', 'Newsletter'], p = (t * 0.55) % 5.5;
    c.font = 'bold 13px monospace'; c.textBaseline = 'middle';
    names.forEach(function (n, k) {
      var y = 42 + k * 27, done = p > k + 1, run = !done && p > k;
      c.fillStyle = done ? HOLO.white : run ? HOLO.cyan : '#6a5a66'; c.fillText(n, 14, y);
      if (done) holoTick(c, w - 40, y, 16, '#7dffb0');
      else if (run) {
        c.strokeStyle = HOLO.cyan; c.lineWidth = 1.5; c.strokeRect(w - 106, y - 5, 84, 10);
        c.fillStyle = HOLO.cyan; c.fillRect(w - 104, y - 3, 80 * (p - k), 6);
      } else { c.fillStyle = '#6a5a66'; c.fillRect(w - 40, y - 1, 3, 3); c.fillRect(w - 32, y - 1, 3, 3); c.fillRect(w - 24, y - 1, 3, 3); }
    });
    holoScan(c, w, hh, t + 1.3);
    holoPublished(c, w, hh, pub);
  }
  function drawHoloHealth(c, w, hh, t, pub) {
    t = t || 0;
    holoFrame(c, w, hh, HOLO.cyan, HOLO.dim, 'HEALTH');
    var ph = Math.floor(t * 4), x0 = 14, bw = 10;
    for (var i = 0; i < 18; i++) {
      var j = ph + i, v = 0.3 + 0.55 * Math.abs(Math.sin(j * 1.37) * Math.sin(j * 0.53 + 1)), hgt = v * 62;
      c.fillStyle = i === 17 ? HOLO.white : (v > 0.75 ? HOLO.pink : HOLO.cyan);
      c.fillRect(x0 + i * (bw + 3), 100 - hgt, bw, hgt);
    }
    c.fillStyle = '#2a6a76'; c.fillRect(10, 101, w - 20, 1);
    c.font = 'bold 12px monospace'; c.textBaseline = 'middle';
    c.fillStyle = '#7dffb0'; c.fillText('200 OK', 14, 118);
    c.fillStyle = HOLO.white; c.fillText('p95 ' + (36 + (ph * 7) % 9) + 'ms', 82, 118);
    c.fillStyle = HOLO.cyan; c.fillText('up 99.98%', 164, 118);
    c.strokeStyle = HOLO.pink; c.lineWidth = 2; c.beginPath();
    for (var x = 12; x < w - 12; x += 3) { var q = (x + t * 90) % 70, yy = 140 - (q > 30 && q < 36 ? (q - 30) * 4 : q >= 36 && q < 42 ? (42 - q) * 4 - 6 : 0); if (x === 12) c.moveTo(x, yy); else c.lineTo(x, yy); }
    c.stroke();
    holoScan(c, w, hh, t + 0.6);
    holoPublished(c, w, hh, pub);
  }
  // holo keyboard: 4 x 12 key grid (+ space bar on the typist's side); lit = Float32Array(49) glow per key
  function drawHoloKeys(c, w, hh, lit) {
    c.fillStyle = '#000000'; c.fillRect(0, 0, w, hh);
    c.strokeStyle = HOLO.cyan; c.lineWidth = 2; c.strokeRect(2, 2, w - 4, hh - 4);
    var kw = (w - 16) / 12, kh = (hh - 26) / 4;
    for (var r = 0; r < 4; r++) for (var k = 0; k < 12; k++) {
      var x = 8 + k * kw, y = 22 + r * kh, l = lit ? lit[r * 12 + k] : 0;
      c.fillStyle = l > 0 ? 'rgba(255,111,174,' + (0.25 + 0.75 * l).toFixed(3) + ')' : '#0c2a31';
      c.fillRect(x + 1.5, y + 1.5, kw - 3, kh - 3);
      c.strokeStyle = l > 0.3 ? '#ffd6ea' : '#2f8c9a'; c.lineWidth = 1; c.strokeRect(x + 1.5, y + 1.5, kw - 3, kh - 3);
    }
    c.fillStyle = '#0c2a31'; c.fillRect(w * 0.3, 6, w * 0.4, 12); c.strokeStyle = '#2f8c9a'; c.strokeRect(w * 0.3, 6, w * 0.4, 12);
  }
  function drawNumber(c, w, hh, n, lit) {
    c.clearRect(0, 0, w, hh);
    c.fillStyle = lit ? '#9d8cff' : '#3a3550'; c.beginPath(); c.arc(w / 2, hh / 2, w / 2 - 3, 0, 7); c.fill();
    c.strokeStyle = '#ffffff'; c.lineWidth = 4; c.stroke();
    c.fillStyle = '#ffffff'; c.font = 'bold ' + Math.round(w * 0.55) + 'px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(n), w / 2, hh / 2 + 3);
  }
  // toastique (Pantry): the stock tablet. o = { rows: 0..5 counted rows lit, done: 0..1 "all stocked", hi: row flash }
  var STOCK = [['Bread', 0.82], ['Avocado', 0.46], ['Oat milk', 0.64], ['Honey', 0.9], ['Coffee', 0.38]];
  function drawStock(c, w, hh, o) {
    o = o || {}; var rows = o.rows == null ? 5 : o.rows, done = o.done || 0;
    c.fillStyle = '#f7efe1'; c.fillRect(0, 0, w, hh);
    c.fillStyle = '#8e2b23'; c.fillRect(0, 0, w, 18);
    c.fillStyle = '#f7efe1'; c.fillRect(6, 7, 26, 4); c.fillRect(w - 22, 6, 16, 6);
    var y0 = 26, rh = (hh - y0 - 22) / STOCK.length;
    STOCK.forEach(function (it, i) {
      var y = y0 + i * rh, on = i < rows, lv = on ? Math.min(1, it[1] + done * (1 - it[1])) : it[1];
      c.fillStyle = '#d9c9ad'; c.fillRect(8, y + rh * 0.25, 22, rh * 0.5);                       // the label stub
      c.fillStyle = '#eadfca'; c.fillRect(36, y + rh * 0.22, w - 46, rh * 0.56);
      c.fillStyle = lv < 0.5 ? '#d9573c' : '#e8a43c'; if (on) c.fillStyle = '#3f8f5a';
      c.fillRect(36, y + rh * 0.22, (w - 46) * lv, rh * 0.56);
      if (o.hi === i) { c.fillStyle = 'rgba(255,255,255,0.55)'; c.fillRect(4, y + 1, w - 8, rh - 2); }
    });
    c.fillStyle = done > 0.5 ? '#3f8f5a' : '#8e2b23'; c.fillRect(8, hh - 16, w - 16, 10);
    if (done > 0.5) { c.strokeStyle = '#f7efe1'; c.lineWidth = 3; c.beginPath(); c.moveTo(w / 2 - 8, hh - 11); c.lineTo(w / 2 - 2, hh - 7); c.lineTo(w / 2 + 9, hh - 15); c.stroke(); }
  }
  // community (Neighbor): the Community Resources phone. o = { rows: 0..5 found rows lit, done: 0..1, hi: row flash }
  var FEED_HUE = ['#b4551f', '#97800f', '#2e6f63', '#5a3a4e', '#b4551f'];
  function drawFeed(c, w, hh, o) {
    o = o || {}; var rows = o.rows == null ? 5 : o.rows, done = o.done || 0;
    c.fillStyle = '#fbf4e6'; c.fillRect(0, 0, w, hh);
    c.fillStyle = '#2f2a35'; c.fillRect(8, 8, 52, 7);                                     // "Help nearby"
    c.fillStyle = '#9b8f9e'; c.fillRect(8, 18, 34, 3);
    var segs = [0.26, 0.24, 0.26, 0.24], x = 8, bw = w - 26;                              // the caterpillar band
    segs.forEach(function (f, i) { c.fillStyle = FEED_HUE[i]; c.fillRect(x, 27, bw * f, 6); x += bw * f; });
    c.fillStyle = '#2f2a35'; c.beginPath(); c.arc(w - 10, 30, 5, 0, 7); c.fill();
    var y0 = 40, rh = (hh - y0 - 24) / 5;
    for (var i = 0; i < 5; i++) {
      var y = y0 + i * rh, on = i < rows;
      c.fillStyle = on ? '#f6eab8' : '#f6eed9'; c.fillRect(6, y + 1, w - 12, rh - 3);
      if (o.hi === i) { c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillRect(6, y + 1, w - 12, rh - 3); }
      c.fillStyle = FEED_HUE[i]; c.fillRect(8, y + 3, 3, rh - 7);
      c.fillStyle = '#2f2a35'; c.fillRect(16, y + rh * 0.2, 40 + (i * 13 % 24), 3);
      c.fillStyle = on ? '#2e6f63' : '#a99fa9'; c.fillRect(16, y + rh * 0.55, 28 + (i * 9 % 16), 2.5);
    }
    c.fillStyle = '#914e56'; c.fillRect(8, hh - 18, w - 16, 11);
    if (done > 0.5) { c.strokeStyle = '#f8e8cc'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(w / 2 - 7, hh - 12); c.lineTo(w / 2 - 2, hh - 8); c.lineTo(w / 2 + 8, hh - 16); c.stroke(); }
  }
  function drawLabel(c, w, hh, txt) {
    c.clearRect(0, 0, w, hh);
    c.fillStyle = 'rgba(15,27,36,0.85)'; c.fillRect(0, 0, w, hh);
    c.fillStyle = '#ffa94d'; c.font = 'bold ' + Math.round(hh * 0.62) + 'px monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(txt, w / 2, hh / 2 + 1);
  }

  // ---------------------------------------------------------------------------
  // Signature moves. Public metadata (names + caption beats) lives in MOVES;
  // choreography lives in MOVE_FN[id](x) where x is the per-run context built by
  // perform(): x.tl timeline, x.refs skin handles, x.cam(keys), x.play/hold clips,
  // x.save/onRestore (undone on end or cancel), x.fx(obj) temporary objects,
  // x.pos(obj) character-space position, x.lights[0..1] point lights, x.flash(t).
  //
  // Camera keys: { t, az, y, d, lx, ly, lz, roll, e }   (missing fields carry over)
  //   az   degrees around the character, 0 = straight-on front, +90 = character's left side
  //   y    camera height (character is 2 units tall)       d  distance as multiple of home distance
  //   lx/ly/lz  look target in character space            roll  Dutch tilt in degrees
  //   e    easing into this key: io (default, eased lerp) | i | o | l (Catmull-Rom flow)
  //   { t, home: true } returns to the home framing.
  // ---------------------------------------------------------------------------
  var MOVES = {
    base:          { name: 'Mic check',          beats: [{ t: 0, caption: 'Mic check…' }, { t: 1.0, caption: 'One, two. Is this on?' }, { t: 2.3, caption: 'Loud and clear.' }] },
    scraper:       { name: 'Scan the page',      beats: [{ t: 0, caption: 'Visor down.' }, { t: 1.1, caption: 'Scanning the page…' }, { t: 2.9, caption: 'Data extracted.' }] },
    homelab:       { name: 'Boot the rack',      beats: [{ t: 0, caption: 'Power on.' }, { t: 0.9, caption: 'Booting the rack…' }, { t: 2.2, caption: 'All systems green.' }] },
    flipper:       { name: 'Drop the track',     beats: [{ t: 0, caption: 'Track loaded.' }, { t: 0.9, caption: 'Signal up.' }, { t: 2.0, caption: 'Drop it.' }] },
    bulk:          { name: 'Sort the semester',  beats: [{ t: 0, caption: 'Sorting the semester…' }, { t: 1.3, caption: 'Every course in its place.' }, { t: 3.2, caption: 'Filed.' }] },
    clearlyenergy: { name: 'Sketch the site',    beats: [{ t: 0, caption: 'Sketching the site…' }, { t: 1.6, caption: 'Header, hero, two columns.' }, { t: 3.4, caption: 'Ship it.' }] },
    qesst:         { name: 'Catch the light',    beats: [{ t: 0, caption: 'Catching the light…' }, { t: 1.3, caption: 'Charging.' }, { t: 2.9, caption: 'Say cheese!' }] },
    community:     { name: 'Find the help',      beats: [{ t: 0, caption: 'Who needs what?' }, { t: 1.2, caption: 'Food, a coat, a lease, a clinic…' }, { t: 3.4, caption: 'Help, found.' }] },
    toastique:     { name: 'Count the stock',    beats: [{ t: 0, caption: 'Stocktake…' }, { t: 1.2, caption: 'Bread, avocado, oat milk…' }, { t: 3.4, caption: 'All stocked.' }] },
    renoscan:      { name: 'Measure the room',   beats: [{ t: 0, caption: 'Scanning the room…' }, { t: 1.6, caption: 'Walls, door, window.' }, { t: 3.1, caption: 'Floor plan ready.' }] },
    a11y:          { name: 'Fix the deck',       beats: [{ t: 0, caption: 'Checking the deck…' }, { t: 1.3, caption: 'Contrast, alt text, reading order.' }, { t: 3.4, caption: 'Every slide passes.' }] },
    pinkytoe:      { name: 'Send the issue',     beats: [{ t: 0, caption: 'Writing the issue…' }, { t: 1.4, caption: 'Publishing to the site.' }, { t: 3.2, caption: 'New issue is live.' }] },
    bbtour:        { name: 'Give the tour',      beats: [{ t: 0, caption: 'Welcome aboard.' }, { t: 1.2, caption: 'Stop one, stop two…' }, { t: 3.2, caption: '…and three. Tour complete.' }] }
  };

  function ringMesh(B, hex, r, tube) {
    return new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 32), B.glow(hex, 0.9));
  }
  // expanding, fading ring pulse
  function pulseRing(x, parent, pos, rot, hex, t0, dur, r0, grow) {
    var m = ringMesh(x.B, hex, r0, r0 * 0.12);
    m.position.copy(pos); if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    m.visible = false; x.fx(m, parent);
    x.tl.tween(t0, dur, function (k) {
      m.visible = k < 1; m.scale.setScalar(1 + grow * k); m.material.opacity = 0.9 * (1 - k);
    }, 'o');
  }
  function glowPulse(x, mat, t0, peak, rest, up, down) {
    x.tl.to(t0, up || 0.08, mat, 'emissiveIntensity', peak, 'o');
    x.tl.to(t0 + (up || 0.08), down || 0.25, mat, 'emissiveIntensity', rest, 'i');
  }

  // glowing stroke along Vector3 points (thin core tube + soft halo), drawn progressively:
  // returns { grp, set(k 0..1), tip(k) }. parent null = caller adds grp (e.g. via x.fx).
  function glowStroke(parent, pts, core, halo, r) {
    var path = new THREE.CurvePath();
    for (var i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
    var segs = Math.max(6, Math.round(path.getLength() * 30));
    var g1 = new THREE.TubeGeometry(path, segs, r, 4, false), g2 = new THREE.TubeGeometry(path, segs, r * 3, 6, false);
    g1.setDrawRange(0, 0); g2.setDrawRange(0, 0);
    var grp = new THREE.Group(); grp.add(new THREE.Mesh(g1, core)); grp.add(new THREE.Mesh(g2, halo));
    grp.traverse(function (o) { o.frustumCulled = false; });
    if (parent) parent.add(grp);
    return {
      grp: grp, path: path,
      set: function (k) { var n = Math.floor(Math.min(1, k) * segs); g1.setDrawRange(0, n * 4 * 6); g2.setDrawRange(0, n * 6 * 6); },
      tip: function (k) { return path.getPointAt(Math.max(0, Math.min(k, 0.999))); }
    };
  }

  var MOVE_FN = {
    // 1 -------------------------------------------------------------------------
    base: function (x) {
      var r = x.refs, tip = r.micTip, tipPos = tip.position.clone();
      x.save(tip.material, ['emissiveIntensity']);
      x.play(0.05, 'Wave');                                        // hand comes up beside the headset
      [0.6, 0.95, 1.3, 2.35, 2.7].forEach(function (t, i) {
        glowPulse(x, tip.material, t, 3.2, i === 4 ? 0.15 : 0.6);
        pulseRing(x, r.mic, tipPos, null, '#ffb37a', t + 0.02, 0.75, 0.07, 5);
      });
      x.play(2.15, 'Yes');                                         // "check, check"
      x.tl.at(4.2, function () {});
      x.cam([
        { t: 1.4, az: 6, y: 1.45, fit: 2.05, lx: -0.05, ly: 1.45, lz: 0.1 },   // arc to straight-on, push in: whole head + mic
        { t: 2.9, az: 0, y: 1.5, fit: 1.9, ly: 1.48 },
        { t: 4.2, home: true }
      ]);
    },

    // 2 -------------------------------------------------------------------------
    scraper: function (x) {
      var r = x.refs, B = x.B;
      x.save(r.visor.position, ['y']);
      x.onRestore(function () { r.gridTex.userData.redraw(); });
      x.holdPose(0.0, 0.45, [['tabL', 1]]);
      x.pose(0.9, 0.4, 'Head_1', [0.25, 0.15, 0]);
      x.release(3.6, 0.5, ['UpperArmL', 'LowerArmL', 'Palm2L', 'Head_1']);
      // visor lifts then slides down over the eyes
      x.tl.to(0.0, 0.3, r.visor.position, 'y', 0.2, 'o');
      x.tl.to(0.5, 0.35, r.visor.position, 'y', 0, 'back');
      x.tl.at(0.85, function () { r.gridTex.userData.redraw(0); });
      // holographic grid panel floating in front, tilted back toward the visor
      var holoTex = B.tex(128, 160, drawGrid);
      var holo = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.6), new THREE.MeshBasicMaterial({
        map: holoTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, premultipliedAlpha: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      holo.position.set(0, 0.95, 0.95); holo.rotation.x = -0.45; holo.scale.setScalar(0.01);
      x.fx(holo);
      holoTex.userData.redraw(0);
      x.tl.tween(0.8, 0.35, function (k) { holo.scale.setScalar(Math.max(0.01, k)); holo.material.opacity = 0.95 * k; }, 'back');
      // scan beam: bright line + a faint light-sheet from the visor down to the line
      var beam = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.022), B.glow('#ffd08a', 1));
      beam.rotation.x = -0.45; beam.visible = false; x.fx(beam);
      var sheetGeo = new THREE.BufferGeometry();
      sheetGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
      sheetGeo.setIndex([0, 2, 1, 1, 2, 3]);
      var sheet = new THREE.Mesh(sheetGeo, B.glow('#ffb347', 0.16)); sheet.visible = false; x.fx(sheet);
      var top = V3(0, 0.95 + 0.3 * Math.cos(0.45), 0.95 - 0.3 * Math.sin(0.45));
      var bot = V3(0, 0.95 - 0.3 * Math.cos(0.45), 0.95 + 0.3 * Math.sin(0.45));
      var eye = V3(0, x.R.head.c.y, x.R.head.max.z - 0.02);
      x.tl.every(1.1, 1.6, function (lt, k) {
        var p = top.clone().lerp(bot, k);
        beam.visible = sheet.visible = true;
        beam.position.copy(p);
        var a = sheetGeo.attributes.position.array;
        a.set([eye.x - 0.12, eye.y, eye.z, eye.x + 0.12, eye.y, eye.z, p.x - 0.45, p.y, p.z, p.x + 0.45, p.y, p.z]);
        sheetGeo.attributes.position.needsUpdate = true;
        var rows = Math.min(7, Math.floor(k * 7.999) + 1);
        if (rows !== beam.userData.rows) { beam.userData.rows = rows; holoTex.userData.redraw(rows); r.gridTex.userData.redraw(rows); }
      });
      x.tl.at(2.75, function () { beam.visible = sheet.visible = false; holoTex.userData.redraw(7); r.gridTex.userData.redraw(7); });
      x.play(2.8, 'Yes');
      x.tl.tween(3.5, 0.45, function (k) { holo.material.opacity = 0.95 * (1 - k); holo.scale.setScalar(1 - 0.3 * k); }, 'i');
      x.tl.at(4.0, function () { r.gridTex.userData.redraw(); });
      x.cam([
        { t: 0.9, az: 0, y: 1.6, fit: 1.95, lx: 0, ly: 1.45, lz: 0.1 },    // push in: visor + face, whole head in frame
        { t: 1.6, az: 4 },
        { t: 2.6, az: 22, y: 1.15, fit: 2.3, lx: 0.15, ly: 1.1, lz: 0.5 }, // rack down to tablet + holo
        { t: 3.5, az: 14, y: 0.8, d: 1.1, lx: 0, ly: 1.0, lz: 0 },         // pull back out
        { t: 4.6, home: true }
      ]);
    },

    // 3 -------------------------------------------------------------------------
    homelab: function (x) {
      var r = x.refs;
      var all = r.strips.concat(r.leds, r.bars, r.rings);
      all.forEach(function (m) { x.save(m.material, ['emissiveIntensity']); });
      r.bars.forEach(function (b) { x.save(b.scale, ['y']); x.save(b.position, ['y']); });
      r.rings.forEach(function (m) { x.save(m.scale, ['x', 'y', 'z']); });
      // power down instantly, then boot
      x.tl.at(0, function () {
        all.forEach(function (m) { m.material.emissiveIntensity = 0.02; });
        r.bars.forEach(function (b) { b.scale.y = 0.01; b.position.y = -b.userData.h / 2; });
      });
      r.strips.forEach(function (m, i) {
        var t = 0.9 + i * 0.28;
        x.tl.to(t, 0.06, m.material, 'emissiveIntensity', 2.4, 'l');
        x.tl.to(t + 0.06, 0.06, m.material, 'emissiveIntensity', 0.2, 'l');
        x.tl.to(t + 0.12, 0.25, m.material, 'emissiveIntensity', 1.4, 'o');
      });
      r.leds.forEach(function (m, i) {
        for (var b = 0; b < 4; b++) {
          var t = 1.0 + i * 0.2 + b * 0.22;
          x.tl.to(t, 0.04, m.material, 'emissiveIntensity', 2.2, 'l');
          x.tl.to(t + 0.1, 0.06, m.material, 'emissiveIntensity', b === 3 ? 1.4 : 0.1, 'l');
        }
      });
      r.bars.forEach(function (bar, i) {
        x.tl.tween(1.8 + i * 0.12, 0.55, function (k) {
          bar.scale.y = Math.max(0.01, k); bar.position.y = -(1 - k) * bar.userData.h / 2;
          bar.material.emissiveIntensity = 0.3 + 2.0 * (1 - Math.abs(k - 0.85) * 1.2);
        }, 'o');
      });
      // headphone rings pulse to the beat
      x.tl.every(1.9, 2.4, function (lt) {
        var beat = Math.pow(Math.max(0, Math.cos(2 * Math.PI * lt / 0.46)), 6);
        r.rings.forEach(function (m) { m.material.emissiveIntensity = 0.5 + 2.2 * beat; m.scale.setScalar(1 + 0.12 * beat); });
      });
      x.tl.at(4.3, function () { r.rings.forEach(function (m) { m.material.emissiveIntensity = 1.2; m.scale.setScalar(1); }); });
      x.play(0.15, 'Yes');
      x.play(1.9, 'Dance');
      x.play(3.95, 'Idle');
      x.cam([
        { t: 0.9, az: 75, y: 1.0, d: 0.95, ly: 1.0, e: 'i' },             // orbit round to the back
        { t: 1.8, az: 150, y: 1.25, d: 0.95, ly: 1.05, e: 'o' },
        { t: 2.9, az: 160 },
        { t: 3.7, az: 85, y: 0.9, d: 0.95, ly: 1.0, e: 'i' },
        { t: 4.6, home: true, e: 'o' }
      ]);
    },

    // 4 -------------------------------------------------------------------------
    flipper: function (x) {
      var r = x.refs, gd = r.gadget;
      x.save(gd.rotation, ['x', 'y', 'z']); x.save(gd.position, ['x', 'y', 'z']);
      x.save(r.screen.material, ['emissiveIntensity']); x.save(r.antTip.material, ['emissiveIntensity']);
      x.onRestore(function () { r.screenTex.userData.redraw(); });
      // queue the track on the device (screen to his eyes, other hand taps the jog wheel), then turn
      // the screen out to the viewer as a deliberate 'look at this' and groove with it. The left hand
      // goes on and off the deck via deckA (round the device's edge, never through it); it is held
      // where the idle left it first, so the pre-roll's pose reset can't drag it through the device
      ['UpperArmL', 'LowerArmL', 'Palm2L', 'UpperArmR', 'LowerArmR', 'Palm2R'].forEach(function (n) { var p = x.poseOf(n); p.tx = p.cx; p.ty = p.cy; p.tz = p.cz; p.rate = 18; });
      x.holdPose(0.0, 0.35, [['phoneR', 1]], { Palm2R: [0.25, 0, 0] });
      x.holdPose(0.0, 0.2, [['deckA', 1]]);
      x.holdPose(0.2, 0.2, [['deckL', 1]]);
      x.pose(0.0, 0.35, 'Head_1', [0.4, -0.2, 0]);
      x.tl.every(0.42, 0.33, function (lt) {
        var k = Math.pow(Math.max(0, Math.sin(lt * 20)), 2), D = HOLD.deckL, P = DECK_TAP;
        ['UpperArmL', 'LowerArmL'].forEach(function (n, j) {
          var p = x.poseOf(n); p.tx = D[n][0] + P[3 * j] * k; p.ty = D[n][1] + P[3 * j + 1] * k; p.tz = D[n][2] + P[3 * j + 2] * k;
        });
      });
      x.holdPose(0.75, 0.15, [['deckA', 1]]);
      x.release(0.9, 0.3, ['UpperArmL', 'LowerArmL', 'Palm2L']);
      x.holdPose(0.9, 0.45, [['showR', 1]]);
      x.pose(0.9, 0.45, 'Head_1', [0.05, 0.1, 0]);
      x.tl.to(0.3, 0.4, r.screen.material, 'emissiveIntensity', 1.3, 'o');
      x.tl.every(0.4, 3.8, function (lt) { r.screenTex.userData.redraw(0.01 + lt); });
      // antenna rings
      var tipPos = r.antTip.position.clone();
      for (var t = 0.8; t < 3.7; t += 0.36) {
        pulseRing(x, r.antenna, tipPos, [1.0, 0, 0], '#9be7c4', t, 0.7, 0.06, 5.5);
        glowPulse(x, r.antTip.material, t, 3, 1.1, 0.05, 0.25);
      }
      // drop: bob to the beat (upper body + head), the shown device rides along
      x.tl.every(1.9, 1.9, function (lt) {
        var b = Math.pow(Math.max(0, Math.cos(2 * Math.PI * lt / 0.46)), 3), h = Math.sin(Math.PI * lt / 0.46);
        var tp = x.poseOf('Torso_1'), hp = x.poseOf('Head_1');
        tp.tx = 0.05 * b; tp.ty = 0.08 * h; tp.tz = 0.06 * h; tp.rate = 18;
        hp.tx = 0.05 + 0.12 * b; hp.ty = 0.1; hp.rate = 18;
      });
      x.release(3.85, 0.5);
      x.tl.at(4.6, function () {});
      x.cam([
        { t: 1.0, az: -55, y: 0.3, d: 0.8, ly: 1.15, roll: -7 },          // low, Dutch left
        { t: 2.6, az: 38, y: 0.35, d: 0.82, ly: 1.1, roll: 7 },           // swing across, Dutch right
        { t: 3.5, az: 22, y: 0.5, d: 0.9, ly: 1.05, roll: 0 },            // level out
        { t: 4.6, home: true }
      ]);
    },

    // 5 -------------------------------------------------------------------------
    bulk: function (x) {
      var r = x.refs, pivot = x.pivot;
      x.save(r.badge.rotation, ['y']);
      var faceQ = new THREE.Quaternion();                         // face the viewer
      var spinAxis = V3(0, 0, 1);                                 // local Z = the folder's broad-face normal
      var center = V3(0, 1.15, 0.85), rad = 1.1, angs = [160, 118, 62, 20];   // arc in front of the head (head box z <= 0.6)
      r.folders.forEach(function (m, i) {
        var parent = m.parent, lp = m.position.clone(), lq = m.quaternion.clone(), ls = m.scale.clone();
        var ghost = new THREE.Object3D(); ghost.position.copy(lp); ghost.quaternion.copy(lq); parent.add(ghost);
        x.onRestore(function () {                                // put the folder back in the hand, exactly
          parent.remove(ghost);
          if (m.parent !== parent) parent.add(m);
          m.position.copy(lp); m.quaternion.copy(lq); m.scale.copy(ls);
        });
        var a = angs[i] * DEG, slot = V3(center.x + Math.cos(a) * rad, center.y + Math.sin(a) * rad * 0.8, center.z - Math.sin(a) * 0.12);
        var tOut = 0.45 + i * 0.1, tSpin = 1.35 + i * 0.12, tBack = 2.65 + i * 0.12, gp = V3(), gq = new THREE.Quaternion(), gs = V3(), tmp = new THREE.Matrix4();
        var flying = false;
        function place(kOut, spin, bob) {
          ghost.updateWorldMatrix(true, false);
          tmp.copy(pivot.matrixWorld).invert().multiply(ghost.matrixWorld).decompose(gp, gq, gs);
          if (!flying) { pivot.attach(m); flying = true; }
          m.position.copy(gp).lerp(slot, kOut); m.position.y += bob;
          var q = faceQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(spinAxis, spin));
          m.quaternion.copy(gq).slerp(q, Math.min(1, kOut));
          m.scale.copy(gs);
        }
        x.tl.tween(tOut, 0.55, function (k) { place(k, 0, 0); }, 'back');
        x.tl.every(tOut + 0.55, tSpin - tOut - 0.55, function (lt) { place(1, 0, Math.sin(lt * 5 + i) * 0.03); });
        x.tl.tween(tSpin, 0.65, function (k, raw) { place(1, k * Math.PI * 2, Math.sin(raw * 3 + i) * 0.03); }, 'io');
        x.tl.every(tSpin + 0.65, tBack - tSpin - 0.65, function (lt) { place(1, 0, Math.sin(lt * 5 + i) * 0.03); });
        x.tl.tween(tBack, 0.5, function (k) { place(1 - k, 0, 0); }, 'io');
        x.tl.at(tBack + 0.5, function () { parent.add(m); m.position.copy(lp); m.quaternion.copy(lq); m.scale.copy(ls); flying = false; });
      });
      // badge flips around and back
      x.tl.to(0.6, 0.45, r.badge.rotation, 'y', Math.PI, 'io');
      x.tl.to(1.2, 0.45, r.badge.rotation, 'y', 2 * Math.PI, 'io');
      x.tl.at(1.65, function () { r.badge.rotation.y = 0; });
      x.tl.to(3.5, 0.35, r.badge.rotation, 'y', Math.PI, 'io');
      x.tl.to(4.0, 0.35, r.badge.rotation, 'y', 0, 'io');
      x.play(0.2, 'Jump');
      x.play(3.1, 'Yes');                                         // 1.67 s clip: lands exactly on the end
      x.tl.at(4.8, function () {});
      x.cam([
        { t: 1.3, az: 28, y: 3.3, d: 0.95, ly: 1.15 },                   // crane up, high 3/4, looking down
        { t: 2.8, az: 22 },
        { t: 4.8, home: true }
      ]);
    },

    // 6 -------------------------------------------------------------------------
    clearlyenergy: function (x) {
      var r = x.refs, B = x.B;
      x.save(r.stylusTip.material, ['emissiveIntensity']);
      x.onRestore(function () { r.artTex.userData.redraw(); });
      var board = new THREE.Group();
      board.position.set(-0.65, 1.2, 1.5); board.rotation.y = -0.55;
      x.fx(board);
      var core = B.glow('#ffb39a', 1), halo = B.glow('#ff7a5c', 0.28);
      var strokes = WIREFRAME.map(function (pts) {
        var path = new THREE.CurvePath();
        for (var i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(V3(pts[i - 1][0], pts[i - 1][1], 0), V3(pts[i][0], pts[i][1], 0)));
        var segs = 96;
        var g1 = new THREE.TubeGeometry(path, segs, 0.011, 5, false), g2 = new THREE.TubeGeometry(path, segs, 0.03, 6, false);
        var m1 = new THREE.Mesh(g1, core), m2 = new THREE.Mesh(g2, halo);
        g1.setDrawRange(0, 0); g2.setDrawRange(0, 0);
        board.add(m1); board.add(m2);
        return { path: path, segs: segs, g: [g1, g2], rs: [5, 6] };
      });
      var spark = glowSprite(radialSprite('rgba(255,220,200,1)', 'rgba(255,122,92,0)'));
      spark.scale.setScalar(0.18); spark.visible = false; board.add(spark);
      x.holdPose(0.0, 0.4, [['tabL', 1]]);
      x.release(3.4, 0.5, ['UpperArmL', 'LowerArmL', 'Palm2L']);
      // procedural reach from Idle: arm rises forward-right toward the board (no jab), head follows
      x.pose(0.25, 0.5, 'UpperArmR', [-1.05, -0.3, 0]);
      x.pose(0.25, 0.5, 'LowerArmR', [-0.35, -0.15, 0]);
      x.pose(0.25, 0.6, 'Head_1', [-0.05, -0.35, 0]);
      x.tl.every(0.75, 2.3, function (lt) {                            // hand follows the strokes a little
        var p = x.poseOf('UpperArmR'); p.tx = -1.05 + 0.08 * Math.sin(lt * 5.3); p.ty = -0.3 + 0.07 * Math.sin(lt * 3.7);
      });
      x.pose(3.05, 0.45, 'UpperArmR', [0, 0, 0]);
      x.pose(3.05, 0.45, 'LowerArmR', [0, 0, 0]);
      x.pose(3.1, 0.5, 'Head_1', [0, 0, 0]);
      x.tl.to(0.6, 0.2, r.stylusTip.material, 'emissiveIntensity', 2, 'o');
      var t = 0.7;
      strokes.forEach(function (s, i) {
        x.tl.tween(t, WIRE_DUR[i], function (k) {
          var n = Math.floor(k * s.segs);
          s.g.forEach(function (g, j) { g.setDrawRange(0, n * s.rs[j] * 6); });
          spark.visible = k < 1; spark.position.copy(s.path.getPointAt(Math.min(k, 0.999)));
          r.artTex.userData.redraw(i + k);
        }, 'sine');
        t += WIRE_DUR[i];
      });
      x.play(3.2, 'Yes');
      x.tl.to(3.1, 0.3, r.stylusTip.material, 'emissiveIntensity', 0, 'i');
      x.tl.tween(3.6, 0.6, function (k) { core.opacity = 1 - k; halo.opacity = 0.28 * (1 - k); board.position.y = 1.2 + 0.08 * k; }, 'i');   // board clear of the head from az -62
      x.tl.at(4.5, function () { r.artTex.userData.redraw(); });
      x.cam([
        { t: 1.1, az: -58, y: 1.3, fit: 2.75, lx: -0.4, ly: 1.25, lz: 0.75 }, // dolly round: face + board side by side
        { t: 3.3, az: -64 },
        { t: 4.9, home: true }
      ]);
    },

    // 7 -------------------------------------------------------------------------
    qesst: function (x) {
      var r = x.refs, B = x.B, L = x.lights;
      x.save(r.hinge.rotation, ['x']); x.save(r.cellMat, ['emissiveIntensity']); x.save(r.lens.material, ['emissiveIntensity']);
      // panel unfolds to face the sky
      x.tl.to(0.4, 0.8, r.hinge.rotation, 'x', 1.45, 'back');
      // a light sweeps overhead
      var sun = glowSprite(radialSprite('rgba(255,236,190,1)', 'rgba(255,170,60,0)'), 0);
      sun.scale.setScalar(0.5); x.fx(sun);
      var path = new THREE.CatmullRomCurve3([V3(-1.4, 2.2, 0.9), V3(-0.45, 2.55, 0.15), V3(0.5, 2.55, -0.45), V3(1.4, 2.2, -1.0)]);
      x.tl.tween(0.5, 2.3, function (k, raw) {
        var p = path.getPointAt(k); sun.position.copy(p); L[0].position.copy(x.toWorld(p));
        var fade = Math.min(1, raw * 5, (1 - raw) * 5);
        sun.material.opacity = 0.55 * fade; L[0].intensity = 0.8 * fade; L[0].color.set('#ffd9a0');
      }, 'sine');
      // cells charge while the light passes
      x.tl.every(1.0, 1.8, function (lt, k) { r.cellMat.emissiveIntensity = 1.1 * k * (0.85 + 0.15 * Math.sin(lt * 30)); });
      x.tl.to(2.8, 0.3, r.cellMat, 'emissiveIntensity', 0.6, 'o');
      // raise the camera, flash, polaroid
      // procedural raise: camera comes up to eye level (no jab)
      x.holdPose(2.5, 0.5, [['shoot', 1]]);
      x.release(3.9, 0.5, ['UpperArmR', 'LowerArmR', 'Palm2R', 'UpperArmL', 'LowerArmL']);
      x.tl.at(3.3, function () {
        var lp = x.pos(r.lens);
        L[1].position.copy(x.toWorld(lp)); L[1].color.set('#ffffff');
      });
      if (!x.reduced) {
        x.tl.to(3.3, 0.02, L[1], 'intensity', 9, 'l');
        x.tl.to(3.32, 0.35, L[1], 'intensity', 0, 'o');
        x.flash(3.3);
      }
      glowPulse(x, r.lens.material, 3.3, 4, 0.6, 0.03, 0.4);
      var card = new THREE.Group();
      B.mesh(card, new THREE.BoxGeometry(0.2, 0.24, 0.01), B.mat('#f6f3ec'));
      var pic = B.tex(64, 56, function (c, w, hh) {
        var g = c.createLinearGradient(0, 0, 0, hh); g.addColorStop(0, '#6fa8ff'); g.addColorStop(1, '#ffcf7a');
        c.fillStyle = g; c.fillRect(0, 0, w, hh); c.fillStyle = '#fff4d0'; c.beginPath(); c.arc(44, 18, 9, 0, 7); c.fill();
        c.fillStyle = '#2c4f8c'; c.fillRect(0, 40, w, 16);
      });
      B.mesh(card, new THREE.PlaneGeometry(0.17, 0.15), new THREE.MeshBasicMaterial({ map: pic, toneMapped: false }), [0, 0.025, 0.006]);
      card.visible = false; x.fx(card);
      var c0 = V3();
      x.tl.at(3.4, function () { x.pos(r.camera, c0); c0.y += 0.08; card.visible = true; card.position.copy(c0); card.scale.setScalar(0.01); });
      x.tl.tween(3.4, 0.3, function (k) { card.scale.setScalar(Math.max(0.01, k)); card.position.y = c0.y + 0.18 * k; }, 'back');
      x.tl.tween(3.7, 1.3, function (k, raw) {
        card.position.set(c0.x + Math.sin(raw * 5) * 0.12, c0.y + 0.18 - (c0.y + 0.18 - 0.03) * k, c0.z + 0.25 * k);
        card.rotation.set(-1.45 * k, 0, Math.sin(raw * 5) * 0.4 * (1 - k));
      }, 'io');
      // fold the panel back
      x.tl.to(4.2, 0.6, r.hinge.rotation, 'x', 0.22, 'io');
      x.tl.to(4.2, 0.6, r.cellMat, 'emissiveIntensity', 0, 'io');
      x.tl.at(5.0, function () {});
      x.cam([
        { t: 1.5, az: 150, y: 1.9, fit: 3.4, ly: 1.55 },                  // behind: panel + light overhead, both in frame
        { t: 2.3, az: 138 },
        { t: 3.05, az: 0, y: 0.95, fit: 2.9, ly: 1.1 },                   // swing round for the photo
        { t: 3.28, az: 0 },
        { t: 3.4, fit: 2.4, e: 'o' },                                      // shutter snap
        { t: 3.75, fit: 2.45 },
        { t: 5.0, home: true }
      ]);
    },

    // 8 -------------------------------------------------------------------------
    toastique: function (x) {
      var r = x.refs, B = x.B;
      x.save(r.laser, ['emissiveIntensity']);
      x.onRestore(function () { r.stockTex.userData.redraw(); r.scanTex.userData.redraw(); });
      // five pantry items rise in an arc in front of him, each is scanned in turn, then they drop into the tablet
      var shelf = new THREE.Group(); x.fx(shelf);
      var ITEMS = [
        function (g) { B.mesh(g, B.slab(0.36, 0.22, 0.2, 0.08), B.mat('#d99a4e'), [0, 0, 0]); B.mesh(g, B.slab(0.34, 0.06, 0.18, 0.03), B.mat('#a8622a'), [0, 0.1, 0]); },   // loaf
        function (g) { B.mesh(g, new THREE.SphereGeometry(0.15, 10, 8), B.mat('#4f7a32'), [0, 0, 0], null, [0.85, 1.15, 0.85]); B.mesh(g, new THREE.SphereGeometry(0.06, 8, 6), B.mat('#8a5a2a'), [0, -0.02, 0.1]); },   // avocado
        function (g) { B.mesh(g, new THREE.CylinderGeometry(0.08, 0.09, 0.34, 10), B.mat('#f3ead6'), [0, 0, 0]); B.mesh(g, new THREE.CylinderGeometry(0.04, 0.05, 0.08, 8), B.mat('#8e2b23'), [0, 0.2, 0]); },   // oat milk
        function (g) { B.mesh(g, new THREE.CylinderGeometry(0.12, 0.12, 0.2, 10), B.mat('#e8a43c', { emissive: '#b86a10', ei: 0.25, rough: 0.25 }), [0, 0, 0]); B.mesh(g, new THREE.CylinderGeometry(0.125, 0.125, 0.05, 10), B.mat('#2b1813'), [0, 0.12, 0]); },   // honey
        function (g) { B.mesh(g, new THREE.BoxGeometry(0.22, 0.3, 0.12), B.mat('#3a2a24'), [0, 0, 0]); B.mesh(g, new THREE.BoxGeometry(0.23, 0.08, 0.13), B.mat('#e8a43c'), [0, 0.02, 0]); }   // coffee
      ];
      var rad = 1.55, angs = [84, 71, 58, 45, 32], pops = [];        // an arc out to his right-front, clear of the body
      var ring = radialSprite('rgba(170,255,190,1)', 'rgba(63,143,90,0)');
      ITEMS.forEach(function (mk, i) {
        var g = new THREE.Group(); mk(g); shelf.add(g);
        var a = angs[i] * DEG, home = V3(-Math.sin(a) * rad, i % 2 ? 1.28 : 0.98, Math.cos(a) * rad);
        var glow = glowSprite(ring, 0); glow.scale.setScalar(0.62); g.add(glow);
        g.position.set(home.x, -0.4, home.z); g.scale.setScalar(0.01);
        pops.push({ g: g, home: home, glow: glow });
        x.tl.tween(0.25 + i * 0.09, 0.5, function (k) { g.position.y = -0.4 + (home.y + 0.4) * k; g.scale.setScalar(Math.max(0.01, k) * 1.3); }, 'back');
        x.tl.every(0.75 + i * 0.09, 2.6, function (lt) { g.position.y = home.y + Math.sin(lt * 3 + i) * 0.03; g.rotation.y = lt * 0.8 + i; });
      });
      // scanner up; a red beam from its read window to each item in turn
      x.holdPose(0.15, 0.4, [['tabL', 1], ['scanR', 1]]);
      x.release(3.3, 0.45, ['UpperArmR', 'LowerArmR', 'Palm2R']);
      x.pose(0.3, 0.4, 'Head_1', [0.15, 0, 0]);
      var beamGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 5, 1, true); beamGeo.translate(0, 0.5, 0); beamGeo.rotateX(Math.PI / 2);
      var beam = new THREE.Mesh(beamGeo, B.glow('#ff4a3a', 0.9)); beam.visible = false; beam.frustumCulled = false; shelf.add(beam);
      // the beam is aimed at render time, after the arm poses land (the timeline runs before them)
      var src = V3(), aim = { p: null, k: 0 };
      beam.onBeforeRender = function () {
        if (!aim.p) return;
        r.laserDot.getWorldPosition(src); shelf.worldToLocal(src);
        var dv = aim.p.g.position.clone().sub(src), len = dv.length();
        beam.position.copy(src); beam.quaternion.setFromUnitVectors(V3(0, 0, 1), dv.normalize());
        beam.scale.set(1, 1, Math.max(0.01, len * Math.min(1, aim.k * 3)));
        beam.updateMatrix(); beam.updateMatrixWorld();
      };
      pops.forEach(function (p, i) {
        var t0 = 0.95 + i * 0.42;
        x.tl.tween(t0, 0.3, function (k) {
          aim.p = p; aim.k = k; beam.visible = k < 1;
          r.laser.emissiveIntensity = 2.5;
          var hd = x.poseOf('Head_1'); hd.tx = 0.1; hd.ty = p.home.x * 0.3; hd.rate = 14;
        }, 'l');
        x.tl.at(t0 + 0.3, function () { r.laser.emissiveIntensity = 0.3; r.scanTex.userData.redraw(true); r.stockTex.userData.redraw({ rows: i + 1, hi: i }); });
        x.tl.tween(t0 + 0.3, 0.5, function (k) { p.glow.material.opacity = Math.sin(k * Math.PI) * 0.9; p.g.scale.setScalar(1.3 * (1 + 0.18 * Math.sin(k * Math.PI))); }, 'l');
      });
      x.tl.at(3.1, function () { beam.visible = false; r.scanTex.userData.redraw(false); });
      x.pose(3.1, 0.4, 'Head_1', [0.3, 0.1, 0]);
      x.pose(4.0, 0.5, 'Head_1', [0, 0, 0]);
      // everything drops into the tablet, which fills up and shows the check
      var tabP = V3();
      pops.forEach(function (p, i) {
        var from = null;
        x.tl.tween(3.25 + i * 0.07, 0.45, function (k) {
          if (!from) { from = p.g.position.clone(); x.pos(r.tablet, tabP); }
          p.g.position.copy(from).lerp(tabP, k); p.g.position.y += Math.sin(k * Math.PI) * 0.25;
          p.g.scale.setScalar(Math.max(0.01, 1.3 * (1 - k)));
        }, 'i');
      });
      x.tl.tween(3.7, 0.5, function (k) { r.stockTex.userData.redraw({ rows: 5, done: k }); }, 'o');
      x.play(0.1, 'Yes');
      x.play(4.0, 'ThumbsUp');
      x.tl.at(5.3, function () {});
      x.cam([
        { t: 1.0, az: 18, y: 1.05, d: 1.1, lx: -0.7, ly: 1.1, e: 'i' },   // pull back to see him and the items together
        { t: 2.9, az: -6, y: 1.2, d: 1.02, lx: -0.6, ly: 1.1 },           // drift along the row as each one is scanned
        { t: 4.1, az: 14, y: 1.5, d: 0.85, lx: 0, ly: 1.1 },              // back onto him and the full tablet
        { t: 5.3, home: true, e: 'o' }
      ]);
    },

    community: function (x) {
      var r = x.refs, B = x.B;
      x.save(r.laser, ['emissiveIntensity']);
      x.onRestore(function () { r.stockTex.userData.redraw(); r.scanTex.userData.redraw(); });
      // five pantry items rise in an arc in front of him, each is scanned in turn, then they drop into the tablet
      var shelf = new THREE.Group(); x.fx(shelf);
      var ITEMS = [
        function (g) { B.mesh(g, B.slab(0.3, 0.24, 0.05, 0.04), B.mat('#b4551f'), [0, 0, 0]); B.mesh(g, B.slab(0.3, 0.06, 0.055, 0.02), B.mat('#fbf4e6'), [0, 0.1, 0.004]); },   // event flyer
        function (g) { B.mesh(g, B.slab(0.26, 0.2, 0.2, 0.05), B.mat('#97800f'), [0, 0, 0]); B.mesh(g, B.slab(0.28, 0.05, 0.22, 0.02), B.mat('#e6d389'), [0, 0.1, 0]); },   // free box
        function (g) { B.mesh(g, new THREE.CylinderGeometry(0.14, 0.14, 0.05, 14), B.mat('#2e6f63'), [0, 0, 0], [Math.PI / 2, 0, 0]); B.mesh(g, new THREE.BoxGeometry(0.02, 0.1, 0.06), B.mat('#fbf4e6'), [0, 0.03, 0.03]); },   // always-on clock
        function (g) { B.mesh(g, B.slab(0.22, 0.3, 0.04, 0.03), B.mat('#5a3a4e'), [0, 0, 0]); for (var q = 0; q < 3; q++) B.mesh(g, new THREE.BoxGeometry(0.14, 0.02, 0.045), B.mat('#fbf4e6'), [0, 0.07 - q * 0.06, 0.012]); },   // form
        function (g) { B.mesh(g, new THREE.CylinderGeometry(0.14, 0.15, 0.08, 16), B.mat('#914e56', { emissive: '#71383f', ei: 0.2 }), [0, 0, 0], [Math.PI / 2, 0, 0]); B.mesh(g, new THREE.BoxGeometry(0.16, 0.04, 0.09), B.mat('#f8e8cc'), [0, 0, 0.01]); B.mesh(g, new THREE.BoxGeometry(0.04, 0.16, 0.09), B.mat('#f8e8cc'), [0, 0, 0.01]); }   // the Need key
      ];
      var rad = 1.55, angs = [84, 71, 58, 45, 32], pops = [];        // an arc out to his right-front, clear of the body
      var ring = radialSprite('rgba(246,234,184,1)', 'rgba(230,211,137,0)');
      ITEMS.forEach(function (mk, i) {
        var g = new THREE.Group(); mk(g); shelf.add(g);
        var a = angs[i] * DEG, home = V3(-Math.sin(a) * rad, i % 2 ? 1.28 : 0.98, Math.cos(a) * rad);
        var glow = glowSprite(ring, 0); glow.scale.setScalar(0.62); g.add(glow);
        g.position.set(home.x, -0.4, home.z); g.scale.setScalar(0.01);
        pops.push({ g: g, home: home, glow: glow });
        x.tl.tween(0.25 + i * 0.09, 0.5, function (k) { g.position.y = -0.4 + (home.y + 0.4) * k; g.scale.setScalar(Math.max(0.01, k) * 1.3); }, 'back');
        x.tl.every(0.75 + i * 0.09, 2.6, function (lt) { g.position.y = home.y + Math.sin(lt * 3 + i) * 0.03; g.rotation.y = lt * 0.8 + i; });
      });
      // scanner up; a red beam from its read window to each item in turn
      x.holdPose(0.15, 0.4, [['tabL', 1], ['scanR', 1]]);
      x.release(3.3, 0.45, ['UpperArmR', 'LowerArmR', 'Palm2R']);
      x.pose(0.3, 0.4, 'Head_1', [0.15, 0, 0]);
      var beamGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 5, 1, true); beamGeo.translate(0, 0.5, 0); beamGeo.rotateX(Math.PI / 2);
      var beam = new THREE.Mesh(beamGeo, B.glow('#e6d389', 0.9)); beam.visible = false; beam.frustumCulled = false; shelf.add(beam);
      // the beam is aimed at render time, after the arm poses land (the timeline runs before them)
      var src = V3(), aim = { p: null, k: 0 };
      beam.onBeforeRender = function () {
        if (!aim.p) return;
        r.laserDot.getWorldPosition(src); shelf.worldToLocal(src);
        var dv = aim.p.g.position.clone().sub(src), len = dv.length();
        beam.position.copy(src); beam.quaternion.setFromUnitVectors(V3(0, 0, 1), dv.normalize());
        beam.scale.set(1, 1, Math.max(0.01, len * Math.min(1, aim.k * 3)));
        beam.updateMatrix(); beam.updateMatrixWorld();
      };
      pops.forEach(function (p, i) {
        var t0 = 0.95 + i * 0.42;
        x.tl.tween(t0, 0.3, function (k) {
          aim.p = p; aim.k = k; beam.visible = k < 1;
          r.laser.emissiveIntensity = 2.5;
          var hd = x.poseOf('Head_1'); hd.tx = 0.1; hd.ty = p.home.x * 0.3; hd.rate = 14;
        }, 'l');
        x.tl.at(t0 + 0.3, function () { r.laser.emissiveIntensity = 0.3; r.scanTex.userData.redraw(true); r.stockTex.userData.redraw({ rows: i + 1, hi: i }); });
        x.tl.tween(t0 + 0.3, 0.5, function (k) { p.glow.material.opacity = Math.sin(k * Math.PI) * 0.9; p.g.scale.setScalar(1.3 * (1 + 0.18 * Math.sin(k * Math.PI))); }, 'l');
      });
      x.tl.at(3.1, function () { beam.visible = false; r.scanTex.userData.redraw(false); });
      x.pose(3.1, 0.4, 'Head_1', [0.3, 0.1, 0]);
      x.pose(4.0, 0.5, 'Head_1', [0, 0, 0]);
      // everything drops into the tablet, which fills up and shows the check
      var tabP = V3();
      pops.forEach(function (p, i) {
        var from = null;
        x.tl.tween(3.25 + i * 0.07, 0.45, function (k) {
          if (!from) { from = p.g.position.clone(); x.pos(r.tablet, tabP); }
          p.g.position.copy(from).lerp(tabP, k); p.g.position.y += Math.sin(k * Math.PI) * 0.25;
          p.g.scale.setScalar(Math.max(0.01, 1.3 * (1 - k)));
        }, 'i');
      });
      x.tl.tween(3.7, 0.5, function (k) { r.stockTex.userData.redraw({ rows: 5, done: k }); }, 'o');
      x.play(0.1, 'Yes');
      x.play(4.0, 'ThumbsUp');
      x.tl.at(5.3, function () {});
      x.cam([
        { t: 1.0, az: 18, y: 1.05, d: 1.1, lx: -0.7, ly: 1.1, e: 'i' },   // pull back to see him and the items together
        { t: 2.9, az: -6, y: 1.2, d: 1.02, lx: -0.6, ly: 1.1 },           // drift along the row as each one is scanned
        { t: 4.1, az: 14, y: 1.5, d: 0.85, lx: 0, ly: 1.1 },              // back onto him and the full tablet
        { t: 5.3, home: true, e: 'o' }
      ]);
    },

    renoscan: function (x) {
      var r = x.refs, B = x.B;
      x.save(r.lidar, ['emissiveIntensity']);
      x.onRestore(function () { r.scanTex.userData.redraw(); });
      // scanner up, then the upper body sweeps it across the room
      x.holdPose(0.05, 0.45, [['scanR', 1]]);
      x.pose(0.05, 0.45, 'Head_1', [0.05, 0, 0]);
      x.tl.every(0.55, 2.4, function (lt, k) {
        var a = Math.sin(k * Math.PI * 2) * 0.55, p = x.poseOf('Torso_1'), hd = x.poseOf('Head_1');
        p.ty = a; p.rate = 18; hd.ty = a * 0.6; hd.rate = 18;
      });
      x.pose(2.95, 0.4, 'Torso_1', [0, 0, 0]); x.pose(2.95, 0.4, 'Head_1', [0, 0, 0]);
      x.release(3.5, 0.5, ['UpperArmR', 'LowerArmR', 'Palm2R']);
      x.tl.to(0.5, 0.1, r.lidar, 'emissiveIntensity', 3, 'o');
      x.tl.to(2.9, 0.3, r.lidar, 'emissiveIntensity', 0.4, 'i');
      x.tl.every(0.55, 2.4, function (lt, k) { r.scanTex.userData.redraw(k); });
      x.tl.at(2.96, function () { r.scanTex.userData.redraw(); });
      // the room, painted by the laser: floor, corners, ceiling, a door and a window
      var room = new THREE.Group(); x.fx(room);
      var core = B.glow('#ffd3a8', 1), halo = B.glow('#ffa94d', 0.25);
      // traced along the real room of the reno scene (world-aligned, whatever way the robot faces)
      var X = 12.6, Zb = -9.75, Zf = 5.2, Y = 7.4;
      function alignRoom() { if (!room.parent) return; var pq = new THREE.Quaternion(), ps = V3(), pp = V3(); room.parent.updateWorldMatrix(true, false); room.parent.matrixWorld.decompose(pp, pq, ps); room.quaternion.copy(pq).invert(); room.scale.set(1 / ps.x, 1 / ps.y, 1 / ps.z); room.position.copy(room.parent.worldToLocal(V3(0, 0, 0))); }
      alignRoom(); x.tl.at(0.02, alignRoom); x.tl.at(0.55, alignRoom);
      var S = [
        [[-X, 0, Zf], [-X, 0, Zb], [X, 0, Zb], [X, 0, Zf], [-X, 0, Zf]],
        [[-X, 0, Zb], [-X, Y, Zb]], [[X, 0, Zb], [X, Y, Zb]], [[-X, 0, Zf], [-X, Y, Zf]], [[X, 0, Zf], [X, Y, Zf]],
        [[-X, Y, Zf], [-X, Y, Zb], [X, Y, Zb], [X, Y, Zf]],
        [[-9.6, 0, Zb], [-9.6, 4.6, Zb], [-7.2, 4.6, Zb], [-7.2, 0, Zb]],                   // door
        [[5.4, 2.0, Zb], [5.4, 4.8, Zb], [8.6, 4.8, Zb], [8.6, 2.0, Zb], [5.4, 2.0, Zb]]    // the real window
      ].map(function (pts) { return glowStroke(room, pts.map(function (p) { return V3(p[0], p[1], p[2]); }), core, halo, 0.035); });
      var beamGeo = new THREE.CylinderGeometry(0.02, 0.02, 1, 5, 1, true); beamGeo.translate(0, 0.5, 0); beamGeo.rotateX(Math.PI / 2);
      var beam = new THREE.Mesh(beamGeo, B.glow('#ff8a4d', 0.85)); beam.visible = false; room.add(beam);
      var dots = [];
      for (var i = 0; i < 18; i++) { var d = glowSprite(radialSprite('rgba(255,200,150,1)', 'rgba(255,120,40,0)'), 0); d.scale.setScalar(0.45); room.add(d); dots.push(d); }
      var src = V3(), tip = V3(), di = 0, t0 = 0.6, slots = [0.7, 0.3, 0.3, 0.3, 0.3, 0.55, 0.35, 0.35];
      S.forEach(function (st, i) {
        var t = t0, dur = slots[i]; t0 += dur * 0.92;
        x.tl.tween(t, dur, function (k) {
          st.set(k); tip.copy(st.tip(k));
          x.pos(r.lidarDot, src);
          beam.visible = k < 1; beam.position.copy(src); beam.lookAt(room.localToWorld(tip.clone()));
          beam.scale.set(1, 1, src.distanceTo(tip));
          var dd = dots[(di++) % dots.length]; dd.position.copy(tip); dd.material.opacity = 1;
        }, 'sine');
      });
      x.tl.every(0.6, 3.2, function () { dots.forEach(function (d) { d.material.opacity *= 0.9; }); });
      x.tl.at(3.2, function () { beam.visible = false; dots.forEach(function (d) { d.visible = false; }); });
      // dimension lines with ticks + labels, laid on the floor (they read in the top-down shot)
      function dim(a, b, off, txt, t) {
        var g = new THREE.Group(); room.add(g);
        var A = V3(a[0], 0.01, a[1]).add(off), Bv = V3(b[0], 0.01, b[1]).add(off), dir = Bv.clone().sub(A).normalize(), n = V3(-dir.z, 0, dir.x).multiplyScalar(0.35);
        var line = glowStroke(g, [A, Bv], B.glow('#ffffff', 0.9), B.glow('#5ad1ff', 0.25), 0.03);
        var t1 = glowStroke(g, [A.clone().add(n), A.clone().sub(n)], B.glow('#ffffff', 0.9), B.glow('#5ad1ff', 0.25), 0.03);
        var t2 = glowStroke(g, [Bv.clone().add(n), Bv.clone().sub(n)], B.glow('#ffffff', 0.9), B.glow('#5ad1ff', 0.25), 0.03);
        var lt = B.tex(128, 40, function (c, w, hh) { drawLabel(c, w, hh, txt); });
        var lab = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.81), new THREE.MeshBasicMaterial({ map: lt, transparent: true, toneMapped: false, depthWrite: false }));
        lab.rotation.x = -Math.PI / 2; lab.rotation.z = -Math.atan2(dir.z, dir.x); lab.position.copy(A).lerp(Bv, 0.5).add(n.clone().multiplyScalar(2.2)); lab.position.y = 0.02;
        lab.scale.setScalar(0.01); g.add(lab);
        x.tl.tween(t, 0.4, function (k) { line.set(k); }, 'o');
        x.tl.tween(t + 0.25, 0.15, function (k) { t1.set(k); t2.set(k); }, 'o');
        x.tl.tween(t + 0.3, 0.35, function (k) { lab.scale.setScalar(Math.max(0.01, k)); }, 'back');
      }
      // along the back wall and the left wall: the two sides the final crane shot looks across
      dim([-X, Zb], [X, Zb], V3(0, 0, 1.2), '7.6 m', 3.0);
      dim([-X, Zf], [-X, Zb], V3(1.2, 0, 0), '4.5 m', 3.2);
      x.play(3.55, 'ThumbsUp');
      x.tl.tween(4.4, 0.7, function (k) {
        room.traverse(function (o) { if (o.material) { if (o.userData.op == null) o.userData.op = o.material.opacity; o.material.opacity = o.userData.op * (1 - k); } });
      }, 'i');
      x.tl.at(5.2, function () {});
      x.cam([
        { t: 1.1, az: -24, y: 3.0, fit: 6.0, ly: 1.6 },                    // wide: the room being drawn
        { t: 2.6, az: 14, e: 'l' },
        { t: 3.7, az: -14, y: 12.5, d: 1.35, lx: -4.2, ly: 0, lz: -3.2 },    // crane up: high over the floor plan + both dimension lines
        { t: 4.35, az: -8 },
        { t: 5.2, home: true }
      ]);
    },

    // 9 -------------------------------------------------------------------------
    a11y: function (x) {
      var r = x.refs, B = x.B;
      x.save(r.lensGlass.material, ['emissiveIntensity']);
      x.onRestore(function () { r.checkTex.userData.redraw(); });
      var P = [[-1.15, 1.45, 0.8, 0.6], [0.0, 2.35, 0.95, 0], [1.15, 1.45, 0.8, -0.6]];
      var slides = P.map(function (p, i) {
        var g = new THREE.Group(); g.position.set(p[0], p[1], p[2]); g.rotation.y = p[3]; g.scale.setScalar(0.01);
        B.mesh(g, B.slab(0.66, 0.42, 0.03, 0.03), B.mat('#23272e'));
        var st = B.tex(128, 80, function (c, w, hh) { drawSlide(c, w, hh, i); });
        B.screen(g, 0.6, 0.36, st, [0, 0, 0.017], 0.75);
        var mt = B.tex(64, 64, function (c, w, hh, ok) { drawMark(c, w, hh, ok); });
        var mk = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshBasicMaterial({ map: mt, transparent: true, toneMapped: false, depthWrite: false }));
        mk.position.set(0.27, 0.17, 0.03); g.add(mk);
        x.fx(g);
        x.tl.tween(0.25 + i * 0.15, 0.45, function (k) { g.scale.setScalar(Math.max(0.01, k)); }, 'back');
        return { g: g, mt: mt, mk: mk };
      });
      x.holdPose(0.0, 0.4, [['tabL', 1]]);
      x.release(4.2, 0.5, ['UpperArmL', 'LowerArmL', 'Palm2L']);
      var aims = [[-1.1, -0.55, -0.5], [-1.75, 0.1, 0], [-1.0, 0.75, 0.5]];   // UpperArmR x, y ; head yaw
      slides.forEach(function (s, i) {
        var t = 1.0 + i * 0.85;
        x.pose(t, 0.35, 'UpperArmR', [aims[i][0], aims[i][1], 0]);
        x.pose(t, 0.35, 'LowerArmR', [-0.15, aims[i][1] * 0.4, 0]);
        x.pose(t - 0.1, 0.35, 'Head_1', [i === 1 ? -0.35 : -0.05, aims[i][2], 0]);
        x.tl.at(t + 0.35, function () { s.mt.userData.redraw(true); r.checkTex.userData.redraw(i + 2); });
        pulseRing(x, s.g, s.mk.position, null, '#7cf5a0', t + 0.35, 0.6, 0.06, 3.5);
        x.tl.tween(t + 0.35, 0.3, function (k) { s.mk.scale.setScalar(1 + 0.5 * Math.sin(k * Math.PI)); }, 'o');
      });
      x.pose(3.65, 0.45, 'UpperArmR', [0, 0, 0]); x.pose(3.65, 0.45, 'LowerArmR', [0, 0, 0]); x.pose(3.65, 0.45, 'Head_1', [0, 0, 0]);
      glowPulse(x, r.lensGlass.material, 3.6, 2.5, 0.25, 0.1, 0.5);
      x.play(3.6, 'Yes');
      x.tl.tween(4.3, 0.5, function (k) { slides.forEach(function (s) { s.g.scale.setScalar(Math.max(0.01, 1 - k)); }); }, 'i');
      x.tl.at(5.3, function () {});
      x.cam([
        { t: 1.0, az: -28, y: 1.55, fit: 2.9, lx: -0.45, ly: 1.5, lz: 0.5 },   // pan across the deck, slide by slide
        { t: 1.85, az: -18, lx: -0.4 },
        { t: 2.7, az: 2, lx: 0, ly: 1.85 },
        { t: 3.55, az: 24, lx: 0.45, ly: 1.5 },
        { t: 5.3, home: true }
      ]);
    },

    // 10 ------------------------------------------------------------------------
    // The Pinky Toe, powered by PISCOC: he writes the issue on the wrist pad, the dish spins up and
    // a glowing article packet rides the cable over the gap into the holo site; the hero flips to
    // the new issue, the cards shuffle down, "LIVE" pulses, sparkles; the pink twin cheers.
    // Scene hooks: x.scene.site (rooftop) - packet(k), publish(k), live(k), moveEnd().
    pinkytoe: function (x) {
      var r = x.refs, B = x.B, sc = x.scene, site = sc && sc.site;
      x.save(r.dish.rotation, ['x', 'y', 'z']); x.save(r.dishTip.material, ['emissiveIntensity']); x.save(r.packGlow.material, ['emissiveIntensity']);
      x.onRestore(function () { r.padTex.userData.redraw(); });
      if (site) x.onRestore(function () { site.moveEnd(); });
      // 1) type on the wrist pad, dish spins up
      x.holdPose(0.0, 0.4, [['typeL', 1], ['typeR', 1]]);
      x.pose(0.0, 0.4, 'Head_1', [0.42, 0.25, 0]);
      x.tl.every(0.4, 0.95, function (lt, k) {
        var tap = Math.pow(Math.max(0, Math.sin(lt * 26)), 2), p = x.poseOf('LowerArmR');
        p.tx = HOLD.typeR.LowerArmR[0] - 0.1 * tap; p.rate = 30;
        r.padTex.userData.redraw(Math.min(1, k * 1.1));
      });
      x.tl.at(1.35, function () { r.padTex.userData.redraw(1); });
      x.release(1.3, 0.4, ['UpperArmL', 'LowerArmL', 'Palm2L', 'UpperArmR', 'LowerArmR', 'Palm2R']);
      x.tl.tween(0.6, 0.8, function (k) { r.dishTip.material.emissiveIntensity = 0.8 + 3 * k; r.packGlow.material.emissiveIntensity = 0.9 + 1.5 * k; }, 'i');
      var spin = { v: 0 };
      x.tl.every(0.6, 2.2, function (lt, k) {
        var w = Math.sin(Math.PI * Math.min(1, k * 1.1));
        spin.v += w * 0.16; r.dish.rotation.y = spin.v;
      });
      x.tl.tween(2.8, 0.5, function (k) { r.dish.rotation.y = spin.v * (1 - k); }, 'io');
      x.tl.tween(2.8, 0.6, function (k) { r.dishTip.material.emissiveIntensity = 3.8 - 3 * k; r.packGlow.material.emissiveIntensity = 2.4 - 1.5 * k; }, 'o');
      // 2) the packet launches from the dish (flash) and rides the cable over the gap: 1.4 -> 2.65
      var T0 = 1.4, FLY = 1.25, LAND = T0 + FLY;
      var dishP = x.pos(r.dishTip);
      pulseRing(x, null, dishP, [Math.PI / 2, 0, 0], '#ff9fcb', T0 - 0.05, 0.5, 0.12, 2.2);
      glowPulse(x, r.dishTip.material, T0 - 0.05, 6, 3.8, 0.06, 0.3);
      var port = site ? x.fromWorld(site.portHome) : V3(2.4, 1.6, -2.4), ctr = site ? x.fromWorld(site.centerHome) : V3(3, 1, -3);
      var nrm = site ? x.fromWorld(site.normalHome) : V3(-0.3, 0, 1).normalize();
      var apexW = site ? site.cablePoint(0.5, V3()) : null, apex = apexW ? x.fromWorld(apexW) : dishP.clone().lerp(port, 0.5).add(V3(0, 1.0, 0));
      if (site) {
        x.tl.tween(T0, FLY, function (k) { site.packet(k < 1 ? k : -1); }, 'io');
        x.tl.at(LAND, function () { site.packet(-1); });
        // 3) the site takes the article: hero flips, cards shuffle down, LIVE + sparkles
        x.tl.tween(LAND, 1.15, function (k) { site.publish(k); }, 'l');
        x.tl.tween(LAND + 0.45, 2.0, function (k) { site.live(k < 1 ? k : -1); }, 'l');
      } else {
        // no rooftop (fallback): a glow streaks off toward where the site would be
        var spr = glowSprite(radialSprite('rgba(255,225,240,1)', 'rgba(255,95,162,0)'), 0);
        spr.scale.setScalar(0.4); spr.visible = false; x.fx(spr);
        x.tl.tween(T0, FLY, function (k) { spr.visible = k < 1; spr.material.opacity = 1 - k * 0.6; spr.position.copy(dishP).lerp(port, k); spr.position.y += Math.sin(k * Math.PI) * 1.0; }, 'io');
      }
      // he watches it go, then a happy nod
      var yawTo = function (p) { return Math.atan2(p.x, p.z); };
      x.pose(1.4, 0.5, 'Head_1', [-0.3, yawTo(apex) * 0.35, 0]);
      x.pose(1.4, 0.5, 'Torso_1', [0, yawTo(apex) * 0.15, 0]);
      x.pose(2.2, 0.5, 'Head_1', [-0.05, yawTo(ctr) * 0.4, 0]);
      x.release(3.9, 0.5, ['Head_1', 'Torso_1']);
      x.play(3.7, 'Yes');
      x.tl.at(5.6, function () {});
      // camera: push in on the typing, ride along the cable over the gap, hold on the site (twin cheering), home
      var twW = site && site.twinHome ? site.twinHome : V3(2.3, -0.45, -2.5), twin = x.fromWorld(twW).add(V3(0, 1.1, 0));
      var sc0 = site && site.scale ? site.scale : 1;
      // site shots: framed square-on to the page from well back, a touch to its right, so the twin
      // (left of the page) stands in frame cheering without blocking the page
      var right = V3(nrm.z, 0, -nrm.x);
      var siteLook = ctr.clone().lerp(twin, 0.3).add(V3(0, 0.05, 0));
      var siteEye = siteLook.clone().add(nrm.clone().multiplyScalar(4.9 * sc0 + 0.7)).add(right.clone().multiplyScalar(0.6)).add(V3(0, 0.55, 0));
      var rideLook = apex.clone().lerp(port, 0.35);
      var rideEye = V3(0.4, 2.9, 5.0).lerp(siteEye, 0.3);
      x.cam([
        { t: 1.1, az: 8, y: 1.45, fit: 2.5, lx: 0.1, ly: 1.15, lz: 0.2 },
        x.camAt(2.05, rideEye, rideLook),
        x.camAt(2.95, siteEye.clone().lerp(siteLook, 0.12), siteLook),
        x.camAt(4.35, siteEye, siteLook.clone().add(V3(0, 0.05, 0))),
        { t: 5.6, home: true }
      ]);
    },

    // 12 ------------------------------------------------------------------------
    bbtour: function (x) {
      var r = x.refs, B = x.B;
      var P = [V3(-1.15, 1.05, 0.95), V3(0.1, 1.95, 1.25), V3(1.15, 1.2, 0.75)];
      var spots = P.map(function (p, i) {
        var g = new THREE.Group(); g.position.copy(p); g.scale.setScalar(0.01);
        var halo = glowSprite(radialSprite('rgba(200,190,255,1)', 'rgba(157,140,255,0)'), 0.35); halo.scale.setScalar(0.55); g.add(halo);
        var nt = B.tex(64, 64, function (c, w, hh, lit) { drawNumber(c, w, hh, i + 1, lit); });
        var num = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), new THREE.MeshBasicMaterial({ map: nt, transparent: true, toneMapped: false, depthWrite: false }));
        num.onBeforeRender = halo.onBeforeRender;                       // face the camera
        g.add(num); x.fx(g);
        x.tl.tween(0.2 + i * 0.12, 0.45, function (k) { g.scale.setScalar(Math.max(0.01, k)); }, 'back');
        return { g: g, nt: nt, halo: halo };
      });
      var torsoS = 0.4;
      spots.forEach(function (s, i) {
        var t = 0.85 + i * 1.0, p = P[i], yaw = Math.atan2(p.x, p.z);
        // turn the upper body toward the stop (feet stay planted - no slide), point at it
        x.pose(t, 0.4, 'Torso_1', [0, yaw * torsoS, 0]);
        x.pose(t, 0.4, 'Head_1', [-0.12 * (i === 1 ? 2 : 1), yaw * 0.45, 0]);
        var left = i === 2, side = left ? 1 : -1, sh = V3(side * 0.27, 0.98, 0), d = p.clone().sub(sh);
        var ay = Math.atan2(d.x, d.z) - yaw * torsoS, ax = -(Math.PI / 2 + Math.atan2(d.y, Math.hypot(d.x, d.z)));
        x.pose(t, 0.4, left ? 'UpperArmL' : 'UpperArmR', [ax, ay, 0]);
        x.pose(t, 0.4, left ? 'LowerArmL' : 'LowerArmR', [0.25, 0, 0]);
        if (i > 0) { x.pose(t, 0.35, 'UpperArmR', i === 2 ? [0, 0, 0] : [ax, ay, 0]); }
        x.tl.at(t + 0.35, function () { s.nt.userData.redraw(true); });
        x.tl.tween(t + 0.35, 0.4, function (k) { s.halo.material.opacity = 0.35 + 0.65 * Math.sin(k * Math.PI * 0.5); s.g.scale.setScalar(1 + 0.25 * Math.sin(k * Math.PI)); }, 'o');
        pulseRing(x, s.g, V3(0, 0, 0), null, '#c8beff', t + 0.35, 0.6, 0.13, 2.5);
      });
      x.pose(3.6, 0.45, 'Torso_1', [0, 0, 0]); x.pose(3.6, 0.45, 'Head_1', [0, 0, 0]);
      x.pose(3.6, 0.45, 'UpperArmL', [0, 0, 0]); x.pose(3.6, 0.45, 'LowerArmL', [0, 0, 0]);
      x.pose(3.6, 0.45, 'UpperArmR', [0, 0, 0]); x.pose(3.6, 0.45, 'LowerArmR', [0, 0, 0]);
      x.play(3.55, 'Yes');
      x.tl.tween(4.4, 0.5, function (k) { spots.forEach(function (s) { s.g.scale.setScalar(Math.max(0.01, 1 - k)); }); }, 'i');
      x.tl.at(5.25, function () {});
      x.cam([
        { t: 0.85, az: -32, y: 1.4, fit: 3.3, lx: -0.45, ly: 1.2, lz: 0.5 },   // follow the tour stop by stop
        { t: 1.9, az: -5, y: 1.55, lx: 0, ly: 1.5, lz: 0.6 },
        { t: 2.9, az: 32, y: 1.4, lx: 0.45, ly: 1.25, lz: 0.4 },
        { t: 3.8, az: 22, fit: 3.6, lx: 0, ly: 1.15, lz: 0 },
        { t: 5.25, home: true }
      ]);
    }
  };

  // ---------------------------------------------------------------------------
  // Idle motions. IDLES maps skin -> idle name; IDLE_FN holds the behaviours.
  // Each entry: enter(w, st) when it takes over, update(w, st, dt) every frame, optional exit(w, st).
  // The world handle w gives: play(clip), face(yaw, dt, rate), pose(bone, x, y, z, rate) - an
  // additive rotation in CHARACTER space (x = nod/raise forward(-), y = turn to the character's
  // left(+), z = roll) applied on top of the mixer and reset to 0 every frame unless re-set;
  // layer(key, clip, weight, {additive, mask, ts}) - an extra clip blended on top;
  // save(obj, keys) / onRestore(fn) - undone when the idle ends; refs (skin handles); camDir()
  // (camera direction in character space); tread / motion (anime-driven); rand() (seeded).
  // ---------------------------------------------------------------------------
  function shortAngle(from, to) { var d = (to - from) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; }
  function smooth01(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
  // 0 -> 1 -> 0 window over [a, b] with `r` seconds of smooth ramp at each end
  function bump(t, a, b, r) { return Math.min(smooth01((t - a) / r), smooth01((b - t) / r)); }
  var IDLES = { base: 'hillWalk', scraper: 'readTablet', homelab: 'groove', flipper: 'tinker',
                bulk: 'fileCheck', clearlyenergy: 'doodle', qesst: 'scout',
                renoscan: 'scanCheck', a11y: 'inspect', pinkytoe: 'holoType', bbtour: 'flagWave', toastique: 'stockTake', community: 'stockTake' };
  // Item-use arm poses (character-space offsets, see w.pose). Measured against the grip frames so
  // held items sit in the hand with the fingers behind them and the screen toward the eyes.
  var HOLD = {
    phoneR: { UpperArmR: [-0.15, 0.25, 0], LowerArmR: [-0.65, 0.35, 0], Palm2R: [0.45, 0, 0] },     // device at the chest, screen to the eyes
    showR:  { UpperArmR: [-0.35, 0.2, 0], LowerArmR: [-0.75, 0.2, 0], Palm2R: [0.2, 2.8, 0] },      // turn the screen out to the viewer
    scanR:  { UpperArmR: [-1.0, 0.3, 0], LowerArmR: [-0.5, 0.3, 0], Palm2R: [0.2, 0, 0] },          // device up in front of the face, lens out
    tapL:   { UpperArmL: [-0.25, -0.45, 0], LowerArmL: [-0.6, -0.55, 0] },                          // other hand reaches the device
    tabL:   { UpperArmL: [-0.05, -0.2, 0], LowerArmL: [-0.55, -0.3, 0], Palm2L: [0.9, 0, 0] },      // tablet / clipboard cradled, face up
    workR:  { UpperArmR: [-0.5, 0.55, 0],  LowerArmR: [-0.7, 0.5, 0], Palm2R: [0.4, 0, 0] },        // right hand ~2 cm over a tabL tablet / clipboard (swipe / tick), never into it
    shoot:  { UpperArmR: [-1.1, 0.3, 0], LowerArmR: [-0.5, 0.3, 0], Palm2R: [0, 0, 0],               // camera up to the face, both hands
              UpperArmL: [-1.0, -0.6, 0], LowerArmL: [-0.6, -0.55, 0] },                                  // support hand cups the body's side, not through it
    typeL:  { UpperArmL: [-0.6, -0.3, 0], LowerArmL: [-1.0, -0.6, 0] },                             // wrist pad up in front of the chest
    typeR:  { UpperArmR: [-0.55, 0.45, 0], LowerArmR: [-0.75, 0.5, 0] },                            // other hand types on it
    catchR: { UpperArmR: [-1.2, -0.35, -0.4], LowerArmR: [-0.5, 0, 0], Palm2R: [0.3, 0, 0] },        // hand up and out to catch / hold up to look at
    tossR:  { UpperArmR: [-1.55, 0.15, -0.15], LowerArmR: [-0.15, 0.05, 0], Palm2R: [-0.2, 0, 0] },  // follow-through of a gentle toss
    flagL:  { Palm2L: [-0.5, 0, -0.35] },                                                            // flag pole upright at the side
    holoL:  { UpperArmL: [0.1, -0.4, 0], LowerArmL: [-0.8, -0.32, 0], Palm2L: [0.1, 0, -1.0] },     // both hands over the waist-high holo keyboard,
    holoR:  { UpperArmR: [0.2, 0.4, 0], LowerArmR: [-1.0, 0.32, 0], Palm2R: [0.1, 0, 1.0] },        // finger plates rolled flat (palm down)
    swipeR: { UpperArmR: [-1.05, 0.45, 0], LowerArmR: [-0.35, 0.2, 0], Palm2R: [0, 0, 0.6] },       // reach to the centre screen's near edge
    swipeL: { UpperArmL: [-1.0, -0.5, 0], LowerArmL: [-0.35, -0.2, 0], Palm2L: [0, 0, -0.6] },
    showL:  { UpperArmL: [-0.5, -0.3, 0], LowerArmL: [-0.8, -0.3, 0], Palm2L: [0.2, -2.8, 0] },      // turn the tablet round to the viewer                                                             // flag pole upright at the side
    // left finger plate hovering ~3 cm over the jog wheel of a phoneR-held device (with Palm2R +0.25),
    // reaching in from its inner edge below the screen; solved against the flipper gadget's grip
    deckL:  { UpperArmL: [0.386, 0.015, 0.227], LowerArmL: [-1.24, -0.858, -0.221], Palm2L: [-1.518, -0.042, 0.77] },
    // clearlyenergy: stylus tip on the middle of the tabL-cradled tablet, fist ~4 cm clear above it
    drawR:  { UpperArmR: [0.12, 0.909, -0.447], LowerArmR: [-0.811, 0.544, 0.509], Palm2R: [-0.793, 0.298, 0.702] },
    workA:  { UpperArmR: [-0.8, 0.5, 0], LowerArmR: [-1.5, 0, 0], Palm2R: [0.4, 0, 0] },                 // workR's via point (hand raised clear)
    drawA:  { UpperArmR: [-0.4, 0, -0.447], LowerArmR: [-1.5, 0, 0.509], Palm2R: [-0.793, 0.298, 0.702] },     // its via point
    deckA:  { UpperArmL: [-0.5, 0, 0.4], LowerArmL: [-1.5, -0.4, -0.221], Palm2L: [-1.518, -0.042, 0.77] },  // via point: hand raised beside the device, screen side
    // left hand hovering ~3 cm over the lower half of the renoscan scanner's plan (phoneR, Palm2R
    // +0); LowerArmL x +0.065 = a tap that just meets the glass. scanA = its via point (as deckA)
    scanL:  { UpperArmL: [0.419, -0.672, -0.34], LowerArmL: [-1.383, -0.739, 0.368], Palm2L: [0.19, -0.515, -0.172] },
    scanA:  { UpperArmL: [-0.5, 0, 0.4], LowerArmL: [-1.5, -0.9, 0.368], Palm2L: [0.19, -0.515, -0.172] }
  };
  // weights to bring the left hand onto a held device (k 0..1) along rest -> via (a) -> on (b), so it
  // comes round the device's inner edge on the screen side instead of cutting through it
  function viaIn(k, a, b) { return [[a, k < 0.5 ? 2 * k : 2 - 2 * k], [b, k < 0.5 ? 0 : 2 * k - 1]]; }
  function deckIn(k) { return viaIn(k, 'deckA', 'deckL'); }
  // deckL deltas (UpperArmL xyz, LowerArmL xyz): per unit scratch, the hand slides ~3.5 cm across
  // the wheel parallel to the screen; per unit tap, the fingertips dip ~2.5 cm toward the wheel
  var DECK_SCR = [-0.211, -0.059, -0.154, 0.089, 0.034, 0.028];
  var DECK_TAP = [-0.014, 0.005, -0.013, 0.037, 0.022, 0.017];
  // sum weighted presets (+ extra {bone: [x,y,z]}) and set them as this frame's pose targets
  function holdPose(w, list, rate, extra) {
    var acc = {};
    list.forEach(function (it) {
      var P = HOLD[it[0]], k = it[1]; if (!P || !k) return;
      for (var b in P) { var a = acc[b] || (acc[b] = [0, 0, 0]); a[0] += P[b][0] * k; a[1] += P[b][1] * k; a[2] += P[b][2] * k; }
    });
    if (extra) for (var e in extra) { var a2 = acc[e] || (acc[e] = [0, 0, 0]); a2[0] += extra[e][0]; a2[1] += extra[e][1]; a2[2] += extra[e][2]; }
    for (var bn in acc) w.pose(bn, acc[bn][0], acc[bn][1], acc[bn][2], rate || 6);
  }

  var IDLE_FN = {
    // stand in place (Idle clip), facing the default 3/4 angle (reduced motion, unknown skins)
    idle: {
      enter: function (w) { w.play('Idle'); },
      update: function (w, st, dt) { w.face(w.FACING, dt, 6); }
    },

    // base: walk in place on the crest of the rolling hill; the hill scrolls under his feet at the
    // measured stride speed (clip time-scale is slaved to the tread speed, so feet never skate).
    // Now and then a short, subtle jog: anime eases the tread speed up and back down.
    hillWalk: {
      enter: function (w, st) {
        st.t = 0; st.mode = 'walk'; st.next = 8 + w.rand() * 5;
        w.play('Walking');
        w.motion.to(w.tread, { v: w.walk.speed }, { dur: 0.9, ease: 'inOutSine' });
      },
      update: function (w, st, dt) {
        st.t += dt;
        w.face(w.WALK_YAW, dt, 2.5);                         // the hill turns with him (no slip)
        if (st.mode === 'walk' && st.t > st.next && w.run.measured) {
          st.mode = 'run'; st.end = st.t + 2.4 + w.rand();
          w.play('Running');
          w.motion.to(w.tread, { v: w.run.speed }, { dur: 0.6, ease: 'inOutQuad' });
        } else if (st.mode === 'run' && st.t > st.end) {
          st.mode = 'walk'; st.next = st.t + 10 + w.rand() * 6;
          w.play('Walking');
          w.motion.to(w.tread, { v: w.walk.speed }, { dur: 0.8, ease: 'inOutQuad' });
        }
        // a glance toward the viewer every so often while walking
        var cd = w.camDir(), g = st.mode === 'walk' ? bump(st.t % 11, 4, 6.2, 0.6) : 0;
        w.pose('Head_1', -0.04 * g, THREE.MathUtils.clamp(cd.yaw, -0.9, 0.9) * 0.55 * g, 0, 6);
      },
      exit: function (w) { w.motion.to(w.tread, { v: 0 }, { dur: 0.35, ease: 'outQuad' }); }
    },

    // scraper (Crawler): reads the tablet (rows tick by, a swipe now and then); then visor down for a
    // slow crawl-scan of the shelves - the head sweeps side to side behind an amber scan fan while the
    // tablet grid fills row by row; visor up and a glance at the viewer
    readTablet: {
      CYCLE: 9,
      enter: function (w, st) {
        var r = w.refs; st.t = 0; st.q = -1;
        w.play('Idle');
        w.save(r.visor.position, ['y']); w.save(r.visorGlass.material, ['emissiveIntensity']);
        w.onRestore(function () { r.gridTex.userData.redraw(); });
        // scan fan from the visor front (visor space = head space in character axes)
        var g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.02, 0.74, -1.15, -0.55, 2.5, 1.15, -0.55, 2.5], 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute([1, 0.72, 0.32, 0.25, 0.12, 0.02, 0.25, 0.12, 0.02], 3));
        var m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
          depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
        var fan = new THREE.Mesh(g, m); fan.frustumCulled = false; fan.visible = false; r.visor.add(fan); st.fan = fan;
        w.onRestore(function () { if (fan.parent) fan.parent.remove(fan); g.dispose(); m.dispose(); });
      },
      update: function (w, st, dt) {
        var r = w.refs, t = (st.t += dt), c = t % this.CYCLE, cd = w.camDir();
        var scan = bump(c, 3.4, 6.3, 0.45), gk = bump(c, 6.6, 8.3, 0.35), read = 1 - Math.max(scan, gk);
        var sw = bump(t % 3.6, 0.9, 2.3, 0.4) * read, swk = Math.pow(sw, 4);
        var rows = Math.min(7, Math.floor(smooth01((c - 3.7) / 2.3) * 7.999) + 1);
        var q = scan > 0.3 ? 1000 + rows : Math.floor(t * 12);
        if (q !== st.q) { st.q = q; if (scan > 0.3) r.gridTex.userData.redraw(rows); else r.gridTex.userData.redraw(undefined, t * 0.9 + (sw > 0.5 ? 2 : 0)); }
        r.visor.position.y = 0.19 * smooth01(gk * 1.6);
        r.visorGlass.material.emissiveIntensity = 0.45 + 1.3 * scan * (0.75 + 0.25 * Math.sin(t * 23));
        st.fan.visible = scan > 0.02;
        st.fan.material.opacity = 0.28 * scan * (0.85 + 0.15 * Math.sin(t * 31));
        var sweep = Math.sin(smooth01((c - 3.5) / 2.7) * Math.PI * 2) * 0.62;
        w.lookK(0.25 + 0.75 * gk);
        var swx = Math.sin((t % 3.6 - 1.3) * 7);
        holdPose(w, [['tabL', 1]].concat(viaIn(sw, 'workA', 'workR')), 12, { UpperArmR: [0, 0.12 * swk * swx, 0] });   // on/off via workA
        w.pose('Head_1', 0.4 * read - 0.08 * scan - 0.06 * gk,
               0.18 * read + sweep * scan + THREE.MathUtils.clamp(cd.yaw, -0.8, 0.8) * 0.7 * gk, 0.05 * read, 7);
        w.pose('Torso_1', 0, 0.3 * sweep * scan, 0, 5);
      }
    },

    // homelab (Rackmind): nods to the beat in the headphones, upper-body groove, LEDs pulse in time;
    // now and then a hand goes up to the ear cup ("this part!") and the cups flare; a thumbs-up.
    groove: {
      BEAT: 0.56,
      enter: function (w, st) {
        var r = w.refs; st.t = 0; st.thumb = 0;
        w.play('Idle');
        r.strips.concat(r.leds, r.bars, r.rings).forEach(function (m) { w.save(m.material, ['emissiveIntensity']); });
        r.bars.forEach(function (b) { w.save(b.scale, ['y']); w.save(b.position, ['y']); });
        r.rings.forEach(function (m) { w.save(m.scale, ['x', 'y', 'z']); });
      },
      update: function (w, st, dt) {
        var r = w.refs, t = (st.t += dt), B = this.BEAT, ph = t / B;
        var beat = Math.pow(Math.max(0, Math.cos(2 * Math.PI * ph)), 4), half = Math.sin(Math.PI * ph);
        var busy = w.current() !== 'Idle';
        if (!busy && t - st.thumb > 9.5 && t > 6) { st.thumb = t; w.play('ThumbsUp'); }
        var k = busy ? 0.35 : 1, ear = busy ? 0 : bump(t % 9.5, 1.6, 4.4, 0.35);
        w.pose('Head_1', (0.03 + 0.14 * beat) * k + 0.08 * ear, 0.06 * half * k - 0.12 * ear, -0.05 * half * k - 0.22 * ear, 20);
        w.pose('Torso_1', 0.02 * beat * k, 0.05 * half * k, 0.06 * half * k - 0.05 * ear, 10);
        w.pose('Abdomen', 0, 0, -0.03 * half * k, 10);
        holdPose(w, [], 7, { UpperArmR: [-0.2 * ear, 0.3 * ear, -1.2 * ear], LowerArmR: [-1.4 * ear, 0.6 * ear, 0] });
        w.layer('groove', 'Dance', busy ? 0 : 0.3 * (1 - ear), { additive: true, mask: /^(Abdomen|Torso|Shoulder|UpperArm|LowerArm)/, ts: 0.45 });
        r.rings.forEach(function (m) { m.material.emissiveIntensity = 0.6 + 1.8 * beat + 1.6 * ear; m.scale.setScalar(1 + 0.07 * beat + 0.12 * ear * beat); });
        var bi = Math.floor(ph);
        r.strips.forEach(function (m, i) { m.material.emissiveIntensity = 0.7 + 0.9 * (bi % 3 === i ? beat : 0.15); });
        r.leds.forEach(function (m, i) { m.material.emissiveIntensity = ((bi + i) % 2) ? 1.6 : 0.25; });
        r.bars.forEach(function (b, i) {
          var s = 0.45 + 0.55 * Math.pow(Math.max(0, Math.cos(2 * Math.PI * (ph + i * 0.5))), 2);
          b.scale.y = s; b.position.y = -(1 - s) * b.userData.h / 2; b.material.emissiveIntensity = 0.6 + 1.2 * s;
        });
      }
    },

    // flipper (Waveform): DJ on the gadget - held at the chest in the right hand's grip (fingers on
    // its back, thumb on the bezel, screen tilted up to his eyes); the left hand hovers over its jog
    // wheel (deckL, measured clear of the device) and scratches it in rhythmic bursts, head nodding
    // on the beat, antenna flicking; then a look at the screen with taps on the wheel, and a shuffle
    tinker: {
      BEAT: 0.46,
      enter: function (w, st) {
        var r = w.refs; st.t = 0; st.q = -1;
        w.play('Idle');
        w.save(r.antenna.rotation, ['x', 'z']); w.save(r.antTip.material, ['emissiveIntensity']);
        w.save(r.screen.material, ['emissiveIntensity']); w.save(r.gadget.rotation, ['x', 'y', 'z']);
        w.onRestore(function () { r.screenTex.userData.redraw(); });
        r.screen.material.emissiveIntensity = 1.0;
      },
      update: function (w, st, dt) {
        var r = w.refs, t = (st.t += dt), c = t % 8.5, ph = t / this.BEAT;
        var q = Math.floor(t * 15);
        if (q !== st.q) { st.q = q; r.screenTex.userData.redraw(0.01 + t * 0.6); }
        var shuf = bump(c, 6.4, 7.7, 0.25), look = bump(c, 4.0, 6.0, 0.3), dj = bump(c, 0.2, 3.8, 0.3);
        var beat = Math.pow(Math.max(0, Math.cos(2 * Math.PI * ph)), 4);
        // scratch: "wicka-wicka" across the wheel, one stroke per beat in 2-beat bursts. The left hand
        // stays on the deck from the first scratch through the look (deck), so it never swings in
        // and out through the device; scr / tap move it parallel to / toward the face (DECK_SCR/TAP)
        var deck = bump(c, 0.05, 6.15, 0.5), on = Math.pow(deck, 4);
        var burst = bump(ph % 2, 0.1, 1.3, 0.12), scr = Math.sin(2 * Math.PI * ph) * burst * dj * on;
        var tapping = bump(t % 2.6, 0.3, 1.5, 0.15) * look * on;
        var tap = tapping * Math.pow(Math.max(0, Math.sin(t * 2 * Math.PI * 3.2)), 2);
        var cd = w.camDir(), glance = bump(c, 4.9, 5.9, 0.25);
        w.lookK(0.2 + 0.8 * Math.max(glance, shuf));
        var S = DECK_SCR, P = DECK_TAP;
        holdPose(w, [['phoneR', 1]].concat(deckIn(deck)), 14, {
          UpperArmL: [S[0] * scr + P[0] * tap, S[1] * scr + P[1] * tap, S[2] * scr + P[2] * tap],
          LowerArmL: [S[3] * scr + P[3] * tap, S[4] * scr + P[4] * tap, S[5] * scr + P[5] * tap], Palm2R: [0.25, 0, 0] });
        var u = 1 - shuf;
        w.pose('Head_1', (0.3 * dj * (0.4 + 0.9 * beat) + 0.42 * look * (1 - glance)) * u,
               (-0.2 * look * (1 - glance) + 0.1 * dj + THREE.MathUtils.clamp(cd.yaw, -0.8, 0.8) * 0.6 * glance) * u, 0.04 + 0.08 * dj * Math.sin(Math.PI * ph), 16);
        w.pose('Torso_1', 0.06 * beat * dj, 0.05 * Math.sin(Math.PI * ph) * dj, 0, 12);
        w.layer('shuffle', 'Dance', 0.4 * shuf, { additive: true, mask: /^(Body|Hips|UpperLeg|LowerLeg|Foot|Abdomen)/, ts: 1.1 });
        r.antenna.rotation.z = 0.2 * dj * Math.sin(Math.PI * ph * 2) * beat + 0.16 * shuf * Math.sin(t * 13);
        r.antenna.rotation.x = 0.06 * Math.sin(t * 1.7);
        r.antTip.material.emissiveIntensity = 0.7 + 2.4 * (dj ? beat : Math.pow(Math.max(0, Math.cos(t * Math.PI / 0.6)), 12));
      }
    },

    // bulk (Registrar): thumbs through the folders one by one, checks the badge, then squares the
    // stack with two sharp knocks and a satisfied nod; a little foot tap and a glance at the viewer
    fileCheck: {
      CYCLE: 10,
      enter: function (w, st) {
        var r = w.refs; st.t = 0;
        w.play('Idle');
        r.folders.forEach(function (m) { w.save(m.rotation, ['x', 'y', 'z']); w.save(m.position, ['y']); });
        w.save(r.badge.rotation, ['x', 'y']);
      },
      update: function (w, st, dt) {
        var r = w.refs, t = (st.t += dt), c = t % this.CYCLE, cd = w.camDir();
        var flip = bump(c, 0.3, 4.2, 0.3), badge = bump(c, 4.4, 5.9, 0.3), sq = bump(c, 6.0, 8.2, 0.3), tapW = bump(c, 8.2, 9.9, 0.2);
        var n = r.folders.length - 1;
        r.folders.forEach(function (m, i) {
          if (i > n - 1) return;
          var f = Math.max(0, Math.sin(Math.PI * Math.max(0, Math.min(1, (c - 0.5 - i * 0.9) / 0.8)))) * flip;
          m.rotation.y = m.userData.ry0 - 0.6 * f; m.position.y = m.userData.py0 + 0.03 * f;
        });
        r.badge.rotation.x = -0.55 * badge;
        var kn = 0; [6.75, 7.2].forEach(function (k0) { var x = (c - k0) / 0.24; if (x > 0 && x < 1) kn = Math.max(kn, Math.sin(Math.PI * x)); });
        var nod = bump(c, 7.55, 8.15, 0.1) * Math.sin(Math.max(0, c - 7.55) * Math.PI * 2 / 0.3);
        holdPose(w, [['tabL', sq], ['workR', sq]], 9, {
          UpperArmL: [-0.3 * flip + 0.3 * kn, -0.12 * flip, 0], LowerArmL: [-0.45 * flip - 0.2 * sq, -0.1 * flip, 0], Palm2L: [-0.9 * sq, 0, 0],
          UpperArmR: [0.3 * kn, 0, 0], LowerArmR: [-0.2 * sq, 0, 0] });
        var glance = tapW;
        w.pose('Head_1', 0.3 * flip + 0.5 * badge + 0.4 * sq + 0.14 * nod - 0.04 * glance,
               0.3 * flip - 0.05 * badge + THREE.MathUtils.clamp(cd.yaw, -0.8, 0.8) * 0.6 * glance, 0.06 * glance, 10);
        w.lookK(1 - 0.7 * Math.max(flip, sq));
        var tap = Math.pow(Math.max(0, Math.sin(t * 2 * Math.PI * 2.4)), 2) * tapW;
        w.pose('FootR', -0.32 * tap, 0, 0, 25);
        w.pose('Torso_1', 0.06 * kn, 0, 0.03 * tapW, 12);
      },
      init: function (r) { r.folders.forEach(function (m) { m.userData.ry0 = m.rotation.y; m.userData.py0 = m.position.y; }); }
    },

    // clearlyenergy (Sketch): doodles on the tablet (the stroke appears on its screen), turns it round
    // to show the viewer with a proud little bounce, twirls the stylus, starts a new doodle
    doodle: {
      CYCLE: 8,
      enter: function (w, st) {
        var r = w.refs; st.t = 0; st.q = -1;
        w.play('Idle');
        w.save(r.stylus.rotation, ['x', 'y', 'z']); w.save(r.stylusTip.material, ['emissiveIntensity']);
        w.onRestore(function () { r.artTex.userData.redraw(); });
      },
      update: function (w, st, dt) {
        var r = w.refs, t = (st.t += dt), cy = this.CYCLE, c = t % cy, seed = Math.floor(t / cy) * 1.7 + 0.4, cd = w.camDir();
        var draw = bump(c, 0.1, 3.8, 0.6), show = bump(c, 3.9, 6.0, 0.4), twirl = smooth01((c - 6.1) / 0.8) * (c < 7.0 ? 1 : 0);
        var prog = Math.max(0, Math.min(1, (c - 0.4) / 3.1));
        var q = Math.floor(prog * 40) + Math.floor(seed * 10) * 100;
        if (q !== st.q) { st.q = q; r.artTex.userData.redraw({ doodle: prog, seed: seed }); }
        var on = Math.pow(draw, 4), sx = Math.sin(t * 7.3) * 0.06 * draw, sy = Math.cos(t * 5.1) * 0.05 * draw;
        var bounce = show * Math.max(0, Math.sin((c - 4.3) * Math.PI * 2 / 0.6)) * (c > 4.3 && c < 5.5 ? 1 : 0);
        w.lookK(0.25 + 0.75 * (1 - draw));
        // the drawing hand comes onto the tablet via drawA (round its edge, never up through it)
        holdPose(w, [['tabL', 1 - show], ['showL', show]].concat(viaIn(draw, 'drawA', 'drawR')), 14, { UpperArmR: [0.3 * sy * on, sx * on, 0] });
        w.pose('Head_1', 0.4 * draw - 0.06 * show, 0.15 * draw + THREE.MathUtils.clamp(cd.yaw, -0.8, 0.8) * 0.55 * show, 0.22 * show, 7);
        w.pose('Torso_1', -0.05 * bounce, 0, 0.05 * bounce, 14);
        r.stylus.rotation.z = r.stylus.userData.rz0 + twirl * Math.PI * 2;
        r.stylusTip.material.emissiveIntensity = 0.9 * draw;
      },
      init: function (r) { r.stylus.userData.rz0 = r.stylus.rotation.z; }
    },

    // qesst: looks up toward the light, the panel tilts to it and its cells glint; every ~7 s he
    // raises the camera to frame a shot (no flash)
    scout: {
      enter: function (w, st) {
        var r = w.refs; st.t = 0; st.q = -1;
        w.play('Idle');
        w.save(r.hinge.rotation, ['x']); w.save(r.cellMat, ['emissiveIntensity']); w.save(r.lens.material, ['emissiveIntensity']);
        w.onRestore(function () { r.cellTex.userData.redraw(); });
      },
      update: function (w, st, dt) {
        var r = w.refs, t = (st.t += dt), c = t % 7.5;
        var shot = bump(c, 4.2, 6.3, 0.45), look = 1 - shot;
        var sh = (t % 3.2) / 1.4, q = sh < 1 ? Math.floor(sh * 24) : -2;
        if (q !== st.q) { st.q = q; r.cellTex.userData.redraw(sh < 1 ? sh : undefined); }
        r.cellMat.emissiveIntensity = 0.12 + 0.1 * Math.sin(t * 2.1) * Math.sin(t * 3.3);
        r.hinge.rotation.x = 0.22 + 0.3 * smooth01(look * Math.min(1, t / 1.5));
        r.lens.material.emissiveIntensity = 0.6 + 0.5 * shot;
        w.pose('Head_1', -0.32 * look + 0.06 * shot, 0.22 * Math.sin(t * 0.45) * look - 0.08 * shot, 0, 4);
        w.pose('Torso_1', -0.05 * look, 0, 0, 3);
        // support hand gets there first (and leaves last): weight shot^0.3, so the camera rises into it
        // instead of the hand sweeping across through the body
        var lag = Math.pow(shot, 0.3) - shot, SL = HOLD.shoot.UpperArmL, SF = HOLD.shoot.LowerArmL;
        holdPose(w, [['shoot', shot]], 6, { UpperArmL: [SL[0] * lag, SL[1] * lag, SL[2] * lag], LowerArmL: [SF[0] * lag, SF[1] * lag, SF[2] * lag] });
        w.lookK(1 - shot);
      }
    }    ,
    // renoscan: checks the scanner, taps it; every ~7 s a quick tape-measure between the hands
    // toastique (Pantry): reads the stock tablet, raises the scanner and beeps an item (a row turns
    // green), checks the count, then turns the tablet round to the viewer: everything stocked
    stockTake: {
      CYCLE: 10,
      enter: function (w, st) {
        var r = w.refs; st.t = 0; st.q = -1;
        w.play('Idle');
        w.save(r.laser, ['emissiveIntensity']);
        w.onRestore(function () { r.stockTex.userData.redraw(); r.scanTex.userData.redraw(); });
      },
      update: function (w, st, dt) {
        var r = w.refs, t = (st.t += dt), c = t % this.CYCLE, n = Math.floor(t / this.CYCLE), cd = w.camDir();
        var read = bump(c, 0.2, 3.6, 0.5), scan = bump(c, 3.8, 5.9, 0.4), show = bump(c, 6.6, 8.9, 0.45);
        var beep = c > 4.6 && c < 4.85;
        var row = n % 5, rows = c > 4.7 ? row + 1 : row;
        var q = rows * 10 + (beep ? 1 : 0) + (show > 0.5 ? 100 : 0);
        if (q !== st.q) { st.q = q; r.stockTex.userData.redraw({ rows: rows, hi: beep ? row : -1, done: show > 0.5 && row === 4 ? 1 : 0 }); r.scanTex.userData.redraw(beep); }
        r.laser.emissiveIntensity = 0.3 + (beep ? 2.6 : scan * 0.5 * (0.6 + 0.4 * Math.sin(t * 20)));
        var bounce = show * Math.max(0, Math.sin((c - 7.0) * Math.PI * 2 / 0.6)) * (c > 7.0 && c < 8.2 ? 1 : 0);
        w.lookK(0.25 + 0.75 * show);
        holdPose(w, [['tabL', 1 - show], ['showL', show], ['scanR', scan]], 10, { UpperArmR: [0, 0.18 * Math.sin(t * 0.9) * scan, 0] });
        w.pose('Head_1', 0.38 * read + 0.05 * scan - 0.05 * show, -0.15 * read + 0.25 * scan + THREE.MathUtils.clamp(cd.yaw, -0.8, 0.8) * 0.55 * show, 0.15 * show, 7);
        w.pose('Torso_1', -0.05 * bounce, 0.08 * scan, 0.04 * bounce, 12);
      }
    },

    scanCheck: {
      enter: function (w, st) {
        var r = w.refs; st.t = 0; st.q = -1; st.a = V3(); st.b = V3();
        w.play('Idle');
        w.save(r.tape, ['visible']); w.save(r.lidar, ['emissiveIntensity']);
        w.onRestore(function () { r.scanTex.userData.redraw(); });
      },
      update: function (w, st, dt) {
        var r = w.refs, t = (st.t += dt), c = t % 7.4;
        var tape = bump(c, 4.6, 6.4, 0.35), u = 1 - tape;
        var q = Math.floor(t * 10);
        if (q !== st.q) { st.q = q; r.scanTex.userData.redraw(((t * 0.25) % 1.15)); }
        // left hand: on over the plan (via scanA, round the edge) until the tape, tapping the glass
        var on = bump(c, 0.15, 4.4, 0.7);
        var tap = bump(t % 2.4, 0.4, 1.3, 0.15) * Math.pow(on, 4) * Math.pow(Math.max(0, Math.sin(t * 2 * Math.PI * 3)), 2);
        w.lookK(0.2 + 0.8 * tape);
        holdPose(w, [['phoneR', u]].concat(viaIn(on, 'scanA', 'scanL')), 14, {
          UpperArmR: [-0.75 * tape, 0.15 * tape, -0.35 * tape], LowerArmR: [-0.25 * tape, 0, 0],
          UpperArmL: [-0.75 * tape, -0.15 * tape, 0.35 * tape], LowerArmL: [0.065 * tap - 0.25 * tape, 0, 0] });
        w.pose('Head_1', 0.42 * u + 0.3 * tape, -0.2 * u, 0, 6);
        r.lidar.emissiveIntensity = 0.4 + 1.2 * Math.pow(Math.max(0, Math.cos(t * 3)), 10);
        st.tape = tape;
      },
      late: function (w, st) {                       // after pose offsets: tape spans the two palms
        var r = w.refs, tape = st.tape || 0;
        r.tape.visible = tape > 0.08;
        if (r.tape.visible) {
          w.bonePos('Palm2L', st.a); w.bonePos('Palm2R', st.b);
          var len = st.a.distanceTo(st.b) * smooth01((tape - 0.08) * 2);
          r.tape.position.copy(st.a).lerp(st.b, 0.5);
          r.tape.quaternion.setFromUnitVectors(V3(1, 0, 0), st.a.clone().sub(st.b).normalize());
          r.tapeBar.scale.x = Math.max(0.01, len);
        }
      }
    },

    // a11y (Contrast): ticks the checklist row by row; leans in and peers at the viewer through the
    // contrast lens (it zooms + glints); then signs off with a big glowing check mark drawn in the air
    inspect: {
      CYCLE: 9,
      enter: function (w, st) {
        var r = w.refs, B = new Builder(w.R); st.t = 0; st.n = -1; st.sh = V3(-0.28, 0.97, 0); st.d = V3();
        w.play('Idle');
        w.save(r.lensGlass.material, ['emissiveIntensity']); w.save(r.mono.scale, ['x', 'y', 'z']);
        w.onRestore(function () { r.checkTex.userData.redraw(); });
        var core = B.glow('#fff6c2', 1), halo = B.glow('#ffd21a', 0.3);
        st.ck = glowStroke(null, [V3(-0.95, 1.3, 0.8), V3(-0.78, 1.1, 0.84), V3(-0.4, 1.64, 0.8)], core, halo, 0.016);
        st.ck.core = core; st.ck.halo = halo;
        w.prop(st.ck.grp);
      },
      update: function (w, st, dt) {
        var r = w.refs, t = (st.t += dt), c = t % this.CYCLE, cd = w.camDir();
        var peer = bump(c, 4.5, 6.4, 0.4), sign = bump(c, 6.5, 8.3, 0.3), u = 1 - Math.max(peer, sign);
        var n = Math.min(5, Math.floor(c / 0.85)); if (c > 4.4) n = 5;
        if (n !== st.n) { st.n = n; r.checkTex.userData.redraw(n); }
        var wk = bump(c, 0.05, 4.45, 0.45) * u;
        var tick = Math.max(0, Math.sin((c % 0.85) / 0.85 * Math.PI)) * Math.pow(wk, 4);
        // the check mark: drawn 6.75-7.25, held, faded by 8.3
        var dk = smooth01((c - 6.75) / 0.5), fade = 1 - smooth01((c - 7.6) / 0.6);
        st.ck.set(c > 6.7 ? dk : 0); st.ck.grp.visible = c > 6.7 && c < 8.3;
        st.ck.core.opacity = fade; st.ck.halo.opacity = 0.3 * fade;
        var tip = st.ck.tip(c < 6.75 ? 0 : dk), d = st.d.copy(tip).sub(st.sh);
        var ax = -(Math.PI / 2 + Math.atan2(d.y, Math.hypot(d.x, d.z))), ay = Math.atan2(d.x, d.z);
        w.lookK(0.25 + 0.75 * peer);
        holdPose(w, [['tabL', 1 - 0.3 * peer]].concat(viaIn(wk, 'workA', 'workR')), 12, {   // ticking hand on/off via workA
          LowerArmR: [-0.12 * tick - 0.15 * sign, 0, 0], UpperArmR: [ax * sign, ay * sign, 0] });
        var hy = Math.atan2(tip.x, tip.z) * 0.5;
        w.pose('Head_1', 0.4 * u - 0.12 * peer - 0.1 * sign, 0.18 * u + THREE.MathUtils.clamp(cd.yaw, -0.8, 0.8) * 0.75 * peer + hy * sign, 0.1 * peer, 6);
        w.pose('Torso_1', 0.2 * peer, 0.12 * peer, 0, 4);
        var z = 1 + 0.4 * peer;
        r.mono.scale.setScalar(z);
        r.lensGlass.material.emissiveIntensity = 0.25 + 1.2 * peer + 1.5 * peer * Math.pow(Math.max(0, Math.sin((c - 5.0) * 4)), 8);
      }
    },

    // pinkytoe (Courier: PISCOC, the CMS back end): types on a waist-high holo keyboard under three
    // floating holo screens in an arc (live request log / sync queue / health graph). Every ~7 s a
    // hand swipes the centre screen aside and the screens rotate one slot round the arc; every other
    // cycle the centre screen flashes "Published" and a pulse of light runs up into the dish.
    // Screens + keyboard are idle props (w.prop): they unfold on enter and fold away whenever the idle
    // ends (move start, equip, cancel, play). keepOnGesture: rooftop duo beats (ctx.robot.gesture)
    // play over the idle - typing pauses, the screens dim and part, the head turns to the twin.
    // Reduced motion: screens + keyboard shown static, hands resting on the keys, no cycle.
    holoType: {
      keepOnGesture: true, reducedOK: true, CYCLE: 7.2,
      HEAD: V3(0, 1.57, 0),
      enter: function (w, st) {
        var r = w.refs, B = new Builder(w.R);
        st.t = 0; st.age = 0; st.g = 0; st.n = 0; st.base = 0; st.off = 0; st.q = {}; st.tap = [0, 0]; st.lit = new Float32Array(49);
        st.p = V3(); st.k = V3(); st.dish = V3(); st.pulse = -1; st.pubN = -1;
        w.play('Idle');
        w.save(r.dish.rotation, ['x', 'y', 'z']); w.save(r.dishTip.material, ['emissiveIntensity']); w.save(r.packGlow.material, ['emissiveIntensity']);
        var kinds = [drawHoloLog, drawHoloSync, drawHoloHealth];
        st.screens = kinds.map(function (draw, i) {
          var tex = B.tex(256, 160, draw); tex.anisotropy = 4;
          var mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
            depthWrite: false, toneMapped: false });
          var g = new THREE.Group(), fold = new THREE.Group(), geo = new THREE.PlaneGeometry(0.8, 0.5);
          var front = new THREE.Mesh(geo, mat), back = new THREE.Mesh(geo, mat);   // readable from both sides
          back.rotation.y = Math.PI;
          front.renderOrder = back.renderOrder = 3;
          fold.add(front); fold.add(back); g.add(fold); fold.scale.setScalar(1e-3);
          w.prop(g);
          return { g: g, fold: fold, mat: mat, tex: tex, draw: draw, u0: i };
        });
        // keyboard: flat holo plane at waist height, tilted a little toward the viewer so it reads
        var kt = B.tex(256, 96, drawHoloKeys);
        var km = new THREE.MeshBasicMaterial({ map: kt, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
          depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
        var kb = new THREE.Group(); kb.position.set(0, 0.6, 0.56); kb.rotation.x = -Math.PI / 2 + 0.35;
        var kf = new THREE.Group(); kf.add(new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.32), km)); kf.scale.setScalar(1e-3);
        kf.children[0].renderOrder = 3;
        kb.add(kf); w.prop(kb);
        st.kb = { g: kb, fold: kf, mat: km, tex: kt };
        // light pulse that runs from the centre screen up into the dish
        var ps = glowSprite(radialSprite('rgba(255,225,240,1)', 'rgba(255,95,162,0)'), 0);
        ps.scale.setScalar(0.26); ps.visible = false; ps.renderOrder = 4; w.prop(ps); st.ps = ps;
        st.reduced = null;
        this.place(w, st, 0);
      },
      // where screen i sits on the arc for carousel position u (0 left, 1 centre, 2 right; it enters
      // past the left at -0.5 and leaves past the right at 2.5 with alpha 0, so the wrap is invisible)
      slot: function (u, part) {
        u = ((u + 0.5) % 3 + 3) % 3 - 0.5;
        var az, a = 1, d2 = Math.min(1, (u - 1) * (u - 1));
        if (u < 0) { az = 68 + 47 * (-u / 0.5); a = 1 + u / 0.5; }
        else if (u > 2) { az = -68 - 47 * ((u - 2) / 0.5); a = 1 - (u - 2) / 0.5; }
        else az = 68 - 68 * u;
        return { az: az * DEG, y: 1.05 + 0.47 * d2, r: 0.94 + 0.18 * d2 + (part || 0) * (0.2 + 0.1 * d2), a: Math.max(0, Math.min(1, a)) };
      },
      place: function (w, st, dt) {
        var self = this, H = this.HEAD, red = w.reduced;
        st.age += dt;
        st.screens.forEach(function (s, i) {
          var sl = self.slot(s.u0 + st.off, st.g);
          s.g.position.set(Math.sin(sl.az) * sl.r, sl.y, Math.cos(sl.az) * sl.r);
          // front faces him (tilted up toward his eyes), turned part-way toward the viewer so the
          // side screens never go edge-on from the home camera; the back plane reads from outside
          s.g.rotation.set(-Math.atan2(H.y - sl.y, sl.r), sl.az * 0.45 + Math.PI, 0, 'YXZ');
          var un = red ? 1 : EASE.back(Math.min(1, Math.max(0, (st.age - 0.05 - i * 0.09) / 0.45)));
          s.fold.scale.set(Math.max(1e-3, un), Math.max(1e-3, un * (0.4 + 0.6 * un)), 1);
          s.fold.scale.multiplyScalar(0.55 + 0.45 * sl.a);
          var fl = red ? 1 : 0.93 + 0.07 * Math.sin(st.t * 31 + i * 2.1) * Math.sin(st.t * 3.7 + i);
          s.mat.opacity = Math.min(1, un) * sl.a * fl * (1 - 0.6 * st.g) * (1 + 0.5 * (s.flash || 0));
          s.u = ((s.u0 + st.off + 0.5) % 3 + 3) % 3 - 0.5;
        });
        var uk = red ? 1 : EASE.back(Math.min(1, Math.max(0, (st.age - 0.02) / 0.4)));
        st.kb.fold.scale.set(Math.max(1e-3, uk), Math.max(1e-3, uk), 1);
        st.kb.mat.opacity = Math.min(1, uk) * (1 - 0.6 * st.g);
      },
      update: function (w, st, dt) {
        var r = w.refs, red = w.reduced, cy = this.CYCLE;
        var gest = w.current() !== 'Idle';
        st.g += ((gest ? 1 : 0) - st.g) * (1 - Math.exp(-6 * dt));
        var g = st.g, u = 1 - g;
        if (red) {                                                      // static: screens up, hands on the keys
          if (st.reduced !== true) { st.reduced = true; st.screens.forEach(function (s) { s.tex.userData.redraw(0.5); }); st.kb.tex.userData.redraw(null); }
          this.place(w, st, dt);
          holdPose(w, [['holoL', u], ['holoR', u]], 6);
          w.pose('Head_1', 0.3 * u, 0, 0, 4);
          return;
        }
        st.reduced = false;
        var t = (st.t += dt * (1 - 0.85 * g)), c = t % cy, n = Math.floor(t / cy);
        while (st.n < n) { st.base += this.dir(st.n); st.n++; }
        var dir = this.dir(n), side = dir > 0 ? 'R' : 'L';
        // carousel: the swipe in cycle n moves every screen one slot in `dir`
        st.off = st.base + dir * smooth01((c - 5.0) / 0.9);
        var sw = bump(c, 4.55, 6.05, 0.3);                               // swipe arm weight
        var sweep = smooth01((c - 4.95) / 0.55);                          // 0 = at the centre screen, 1 = flung aside
        var pub = n % 2 === 1, pubW = pub ? bump(c, 1.0, 2.7, 0.15) : 0;
        // typing: alternating taps, bursts with short pauses to read
        var typing = (1 - Math.max(bump(c, 2.35, 2.95, 0.15), sw, bump(c, 6.05, 6.3, 0.1) * 0)) * u;
        var f = 3.1 * 2 * Math.PI;
        var tL = typing * Math.pow(Math.max(0, Math.sin(f * t)), 4);
        var tR = typing * Math.pow(Math.max(0, Math.sin(f * t + Math.PI + 0.6 * Math.sin(t * 1.7))), 4);
        st.tap[0] = tL; st.tap[1] = tR;
        var dL = 0.07 * Math.sin(t * 1.3), dR = 0.07 * Math.sin(t * 1.1 + 1.2);   // hands drift along the keys
        var swL = side === 'L' ? sw : 0, swR = side === 'R' ? sw : 0;
        holdPose(w, [['holoL', u * (1 - swL)], ['holoR', u * (1 - swR)], ['swipeL', swL * u], ['swipeR', swR * u]], 9, {
          UpperArmL: [0, (dL + (side === 'L' ? 1.05 * sweep : 0)) * u * (side === 'L' ? sw : 1), 0],
          UpperArmR: [0, (dR - (side === 'R' ? 1.0 * sweep : 0)) * u * (side === 'R' ? sw : 1), 0],
          LowerArmL: [0.13 * tL, 0, 0], LowerArmR: [0.13 * tR, 0, 0],
          Palm2L: [0.3 * tL, 0, 0], Palm2R: [0.3 * tR, 0, 0] });
        // head: keys most of the time, glances along the screens, follows the swipe, looks up at the dish
        var H = this.HEAD, look = null;
        function at(slotU) { var best = null; st.screens.forEach(function (s) { var d = Math.abs(s.u - slotU); if (!best || d < best[0]) best = [d, s]; }); return best[1].g.position; }
        if (c > 0.8 && c < 1.6) look = at(0);
        else if (c > 2.35 && c < 3.0) look = at(1);
        else if (c > 3.5 && c < 4.2) look = at(2);
        else if (sw > 0.2) look = at(dir > 0 ? 1 + sweep : 1 - sweep);
        var hx = 0.42, hy = 0.08 * Math.sin(t * 0.9);
        if (look) { hx = Math.atan2(H.y - look.y, Math.hypot(look.x, look.z)) * 0.85; hy = Math.atan2(look.x, look.z) * 0.6; }
        var up = pub ? bump(c, 2.05, 2.9, 0.2) : 0;                        // watches the pulse go up into the dish
        hx = hx * (1 - up) - 0.35 * up; hy = hy * (1 - up) + 0.3 * up;
        var tw = w.twinPos(st.k), ty = tw ? THREE.MathUtils.clamp(Math.atan2(tw.x, tw.z), -1.1, 1.1) * 0.6 : 0.5;
        w.pose('Head_1', hx * u - 0.05 * g, hy * u + ty * g, 0.04 * Math.sin(t * 0.7) * u, 7);
        w.pose('Torso_1', 0.04 * typing, 0.03 * Math.sin(t * 0.9) * u, 0, 4);
        w.lookK(0.35 + 0.65 * g);
        // dish idles gently; brightens when a pulse lands
        r.dish.rotation.y = 0.35 * Math.sin(t * 0.4);
        st.pulse = pub ? (c - 1.35) / 0.8 : -1;
        var land = pub ? bump(c, 2.15, 2.9, 0.08) : 0;
        if (pub && c >= 2.15 && st.pubN !== n) { st.pubN = n; w.emit('publish'); }   // rooftop: pulse down the cable to the site
        r.dishTip.material.emissiveIntensity = 0.8 + 3.0 * land;
        r.packGlow.material.emissiveIntensity = 0.9 + 1.4 * land;
        // screens
        var self = this;
        st.screens.forEach(function (s, i) {
          var centre = Math.abs(s.u - 1) < 0.35;
          s.flash = centre ? pubW * (0.6 + 0.4 * Math.sin(c * 20)) : 0;
          var hz = i === 2 ? 5 : 10, q = Math.floor(t * hz);
          var key = q + (centre && pubW > 0.05 ? 'p' + Math.round(pubW * 4) : '');
          if (st.q[i] !== key) { st.q[i] = key; s.tex.userData.redraw(t, centre ? pubW : 0); }
        });
        this.place(w, st, dt);
        // keys: decay
        var any = false;
        for (var k = 0; k < st.lit.length; k++) if (st.lit[k] > 0) { st.lit[k] = Math.max(0, st.lit[k] - dt / 0.35); any = true; }
        var kq = Math.floor(t * 15);
        if (any && st.kq !== kq) { st.kq = kq; st.kb.tex.userData.redraw(st.lit); }
      },
      dir: function (n) { return n % 3 === 2 ? -1 : 1; },
      // after the pose offsets: tapped key under each palm lights up; pulse sprite follows its path
      late: function (w, st) {
        if (w.reduced) { st.ps.visible = false; return; }
        var self = this;
        ['L', 'R'].forEach(function (sd, i) {
          var tp = st.tap[i], was = st['was' + sd] || 0; st['was' + sd] = tp;
          if (tp > 0.6 && was <= 0.6) {
            w.bonePos('Palm2' + sd, st.p);
            st.kb.g.worldToLocal(w.pivot.localToWorld(st.p));
            var col = Math.floor((st.p.x + 0.42) / 0.84 * 12), row = Math.floor((0.16 - st.p.y) / 0.32 * 4);
            col = Math.max(0, Math.min(11, col + (i ? 0 : 0))); row = Math.max(0, Math.min(3, row + ((st.tick = (st.tick || 0) + 1) % 3 === 0 ? -1 : 0)));
            st.lit[row * 12 + col] = 1;
            st.kq = -1;
          }
        });
        var k = st.pulse, ps = st.ps;
        ps.visible = k >= 0 && k <= 1;
        if (ps.visible) {
          var from = null; st.screens.forEach(function (s) { if (Math.abs(s.u - 1) < 0.35) from = s.g.position; });
          if (!from) { ps.visible = false; return; }
          w.objPos(w.refs.dishTip, st.dish);
          var e = smooth01(k), mid = from.clone().lerp(st.dish, 0.5); mid.y += 0.45; mid.z += 0.25;
          var a = from.clone().lerp(mid, e), b = mid.clone().lerp(st.dish, e);
          ps.position.copy(a.lerp(b, e));
          ps.material.opacity = Math.min(1, k * 6, (1 - k) * 6 + 0.4);
          ps.scale.setScalar(0.3 + 0.16 * Math.sin(k * Math.PI));
        }
      }
    },

    // bbtour (Guide): holds the flag up and waves it gently; every ~8 s rallies the group - flag hoisted
    // high and swung in big arcs - then a "this way!" beckon with the free hand, looking at the viewer
    flagWave: {
      CYCLE: 8,
      enter: function (w, st) {
        var r = w.refs; st.t = 0;
        w.play('Idle');
        var pa = r.flagCloth.geometry.attributes.position;
        w.onRestore(function () { pa.array.set(r.flagCloth.userData.rest); pa.needsUpdate = true; });
      },
      update: function (w, st, dt) {
        var r = w.refs, t = (st.t += dt), c = t % this.CYCLE, cd = w.camDir();
        var rally = bump(c, 3.6, 6.0, 0.4), beck = bump(c, 5.9, 7.8, 0.3), calm = 1 - rally;
        var g = Math.max(bump(c, 1.6, 3.2, 0.4), beck);
        var sw = Math.sin((c - 3.9) * 2 * Math.PI / 0.8) * bump(c, 4.0, 5.8, 0.25);
        var curl = Math.max(0, Math.sin((c - 6.2) * 2 * Math.PI / 0.55)) * bump(c, 6.2, 7.6, 0.15);
        holdPose(w, [['flagL', calm]], 7, {
          UpperArmL: [-2.3 * rally, -0.2 * rally + 0.15 * sw, 0.3 * rally + 0.4 * sw],
          LowerArmL: [(-0.15 + 0.08 * Math.sin(t * 1.7 + 0.6)) * calm - 0.3 * rally, 0, 0.1 * Math.sin(t * 1.7) * calm],
          Palm2L: [1.2 * rally, 0, 0.1 * Math.sin(t * 1.7 - 0.4) * calm],
          UpperArmR: [-0.9 * beck, -0.35 * beck, 0], LowerArmR: [(-0.4 - 0.6 * curl) * beck, 0, 0] });
        var hx = -0.05 * g + 0.1 * (1 - g) - 0.3 * rally, hy = THREE.MathUtils.clamp(cd.yaw, -0.8, 0.8) * 0.7 * g + 0.25 * (1 - g) * calm + 0.25 * rally;
        w.pose('Head_1', hx, hy, 0.08 * sw, 6);
        w.pose('Torso_1', -0.04 * rally, 0.06 * sw - 0.1 * beck, 0, 6);
        w.lookK(1 - 0.6 * rally);
        var flap = 4.2 + 5 * rally, amp = 0.045 + 0.03 * rally;
        var pa = r.flagCloth.geometry.attributes.position, a = pa.array, rest = r.flagCloth.userData.rest;
        for (var i = 0; i < a.length; i += 3) {
          var uu = rest[i] / 0.42;
          a[i + 2] = rest[i + 2] + Math.sin(t * flap - rest[i] * 9) * amp * uu;
          a[i + 1] = rest[i + 1] - 0.02 * uu * uu * calm;
        }
        pa.needsUpdate = true;
      }
    }

  };

  // ===========================================================================
  // mount
  // ===========================================================================
  function mount(canvas, glbUrl, opts) {
    if (!window.THREE || !THREE.GLTFLoader) throw new Error('HeroStage: load three.min.js and GLTFLoader.js first');
    opts = opts || {};
    if (canvas.__heroStage) { try { canvas.__heroStage.dispose(); } catch (e) {} }   // never two renderers on one canvas
    var IDLE = opts.idleClip || 'Idle';
    var LOOPS = opts.loopClips || ['Idle', 'Dance', 'Running', 'Walking'];
    var FADE = opts.fade != null ? opts.fade : 0.35;
    var H = opts.height || 2;
    var FOV = opts.fov || 30;
    var MARGIN = opts.margin || 1.5;
    var PARALLAX = THREE.MathUtils.degToRad(opts.parallaxDeg != null ? opts.parallaxDeg : 4);
    var FACING = opts.facing != null ? opts.facing : -0.35;

    // ---------- renderer ----------
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    canvas.style.touchAction = 'pan-y';          // vertical page scroll still works on touch
    canvas.style.cursor = 'grab';

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 100);
    scene.add(camera);                           // so the flash overlay (camera child) renders

    // ---------- lights ----------
    var accent = lin(opts.accent || '#ff7a1a');                // hex is sRGB; lights/materials work in linear
    var ringColor = accent.clone();
    var hemi = new THREE.HemisphereLight(0xdfe8ff, 0x1a1420, 0.55);
    scene.add(hemi);
    var key = new THREE.DirectionalLight(0xffffff, 1.35);
    key.position.set(2.2, 3.2, 3.0);
    scene.add(key);
    var fill = new THREE.DirectionalLight(0x9fb4ff, 0.35);
    fill.position.set(-3, 1.2, 2);
    scene.add(fill);
    var rim = new THREE.DirectionalLight(accent, 6.0);      // strong colored rim from behind
    rim.position.set(-2.4, 2.0, -2.6);
    scene.add(rim);
    var rim2 = new THREE.DirectionalLight(accent, 4.0);     // second rim, other side
    rim2.position.set(2.6, 1.2, -2.2);
    scene.add(rim2);
    // two effect lights, always present (intensity 0) so moves never trigger shader recompiles
    var fxLights = [new THREE.PointLight(0xffffff, 0, 5, 1.5), new THREE.PointLight(0xffffff, 0, 4, 1.5)];
    fxLights.forEach(function (l) { scene.add(l); });
    // flash overlay in front of the lens
    var flashPlane = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
    flashPlane.position.z = -0.2; flashPlane.renderOrder = 999; flashPlane.visible = false;
    camera.add(flashPlane);

    // ---------- ground: contact shadow + accent ring ----------
    function radialTexture(stops) {
      var c = document.createElement('canvas'); c.width = c.height = 256;
      var g = c.getContext('2d'), grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      for (var i = 0; i < stops.length; i++) grd.addColorStop(stops[i][0], stops[i][1]);
      g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
      var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
    }
    var ground = new THREE.Group();
    var floor = { k: 1 };                        // ring / glow / contact shadow visibility (0 while the hill is up)
    scene.add(ground);
    var shadowTex = radialTexture([[0, 'rgba(0,0,0,0.75)'], [0.45, 'rgba(0,0,0,0.35)'], [1, 'rgba(0,0,0,0)']]);
    var shadow = new THREE.Mesh(new THREE.CircleGeometry(H * 0.42, 48),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, toneMapped: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.002; shadow.renderOrder = 1;
    ground.add(shadow);
    var glowTex = radialTexture([[0, 'rgba(255,255,255,0)'], [0.55, 'rgba(255,255,255,0.05)'], [0.82, 'rgba(255,255,255,0.35)'], [0.9, 'rgba(255,255,255,0.08)'], [1, 'rgba(255,255,255,0)']]);
    var disc = new THREE.Mesh(new THREE.CircleGeometry(H * 0.62, 64),
      new THREE.MeshBasicMaterial({ map: glowTex, color: ringColor, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true, toneMapped: false }));
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.001; disc.renderOrder = 0;
    ground.add(disc);
    var ring = new THREE.Mesh(new THREE.RingGeometry(H * 0.5, H * 0.52, 96),
      new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.004; ring.renderOrder = 2;
    ground.add(ring);
    var ringOuter = new THREE.Mesh(new THREE.RingGeometry(H * 0.56, H * 0.565, 96),
      new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    ringOuter.rotation.x = -Math.PI / 2; ringOuter.position.y = 0.004;
    ground.add(ringOuter);

    // ---------- character pivot (drag rotates this) ----------
    // orbit: user drag-rotation (spins the whole floor path). pivot: character position + facing.
    var orbit = new THREE.Group();
    scene.add(orbit);
    var pivot = new THREE.Group();
    pivot.rotation.y = FACING;
    orbit.add(pivot);

    // ---------- camera framing (heroic, slightly low) ----------
    // look target at 50% of the height; camera eye at 30% => looking slightly up (heroic).
    var canvasAspect = 1, safeOn = false, SAFE_MARGIN = opts.safeMargin || 1.3;
    var target = new THREE.Vector3(0, H * 0.47, 0);     // a touch below centre: robot sits higher, clear of HUD captions
    var camBase = new THREE.Vector3();
    var rectOn = false, RECT_FILL = opts.rectFill || 0.69;
    function frame() {
      var aspect = camera.aspect;
      var vfov = THREE.MathUtils.degToRad(camera.fov);
      if (rectOn) {
        // full-bleed: compose the robot inside frameRect (camera.aspect = rect aspect via the view
        // offset), ~76% of the rect height, feet ~6% above its bottom edge
        var tv = Math.tan(vfov / 2);
        var dR = Math.max(H / RECT_FILL / 2 / tv, H * 0.78 / 2 / (tv * aspect));
        target.set(0, 0.83 * dR * tv, 0);
        camBase.set(0, H * 0.42, dR);
        return;
      }
      target.set(0, H * 0.47, 0);
      // inside a safe band the HUD already has its own room, so the vertical margin can be tighter
      var needH = H * (safeOn ? SAFE_MARGIN : MARGIN);           // vertical extent to fit
      // ground ring (1.04H wide) + flung arms; narrow (phone) canvases get a tighter fit so the
      // robot isn't tiny there
      var needW = H * (canvasAspect < 0.8 ? 0.76 : 0.84) * MARGIN;
      var dist = Math.max(needH / 2 / Math.tan(vfov / 2),
                          needW / 2 / (Math.tan(vfov / 2) * aspect));
      camBase.set(0, H * 0.3, dist);
    }

    // ---------- state ----------
    var mixer = null, actions = {}, current = null, clipNames = [];
    var pending = null, disposed = false, visible = true, rafId = 0;
    var clock = new THREE.Clock();
    var reduceMQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var reduced = !!(reduceMQ && reduceMQ.matches);
    var par = { x: 0, y: 0, tx: 0, ty: 0 };                     // parallax (yaw, pitch) current/target
    var drag = { active: false, lastX: 0, vel: 0, id: null };    // rotation velocity in rad/s

    // ---------- loading ----------
    var resolveReady, rejectReady;
    var ready = new Promise(function (res, rej) { resolveReady = res; rejectReady = rej; });
    new THREE.GLTFLoader().load(glbUrl, function (gltf) {
      if (disposed) return;
      var model = gltf.scene;
      model.traverse(function (o) {
        if (o.isMesh) {
          o.frustumCulled = false;                               // skinned bounds are unreliable while animating
          var mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach(function (m) { if (m.map) m.map.encoding = THREE.sRGBEncoding; });
        }
      });
      // normalize: height H, feet on y=0, centered on x/z
      model.updateMatrixWorld(true);
      var box = new THREE.Box3().setFromObject(model);
      var size = box.getSize(new THREE.Vector3());
      var s = H / size.y;
      model.scale.multiplyScalar(s);
      model.updateMatrixWorld(true);
      box.setFromObject(model);
      var c = box.getCenter(new THREE.Vector3());
      model.position.x -= c.x; model.position.z -= c.z; model.position.y -= box.min.y;
      pivot.add(model);

      mixer = new THREE.AnimationMixer(model);
      gltf.animations.forEach(function (clip) {
        var a = mixer.clipAction(clip);
        if (LOOPS.indexOf(clip.name) === -1) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        actions[clip.name] = a;
        clipNames.push(clip.name);
      });
      mixer.addEventListener('finished', function (e) {
        if (current === e.action && actions[IDLE]) { play(IDLE); idleSuspended = false; }
      });
      if (actions[IDLE]) { actions[IDLE].play(); current = actions[IDLE]; }
      measureRig(model);
      measureWalk();
      var startSkin = pendingSkin || opts.skin;
      pendingSkin = null;
      if (startSkin) equip(startSkin, { silent: !pendingSkinLoud });
      if (pending) { var p = pending; pending = null; play(p); }
      var info = { clips: clipNames.slice(), loops: clipNames.filter(isLoop), oneShots: clipNames.filter(function (n) { return !isLoop(n); }),
                   scale: s, sourceSize: size.toArray(), skins: Object.keys(SKINS), bones: rig.boneNames.slice(), attachBones: rig.used };
      if (opts.onLoad) opts.onLoad(info);
      resolveReady(info);
      requestRender();
    }, undefined, function (err) {
      if (opts.onError) opts.onError(err);
      rejectReady(err);
    });

    function isLoop(n) { return LOOPS.indexOf(n) !== -1; }

    // =====================================================================
    // Skins: recolour + bone-parented procedural accessories
    // =====================================================================
    var rig = { bones: {}, boneNames: [], restInv: {}, mats: {}, used: {} };
    var skinId = null, pendingSkin = null, pendingSkinLoud = false;
    var S = null;                          // current skin state { id, refs, items }
    var colorTween = null;                 // {t, dur, from:{name:Color}, to:{name:Color}}
    var accs = [];                         // {holder, pop, obj, t, delay, mode:'in'|'done'|'out', stab}

    // Pose the rig in Idle frame 0 facing +Z, then record, for every bone, the matrix that maps
    // "character space" (pivot space: model 2 units tall, feet at y=0, facing +Z, +X = character's left)
    // into that bone's local space. Accessories are authored in character space and then
    // parented to the bone through that matrix, so the 100x armature scale / -90deg X rotation
    // never leaks into accessory code.
    function measureRig(model) {
      var keepYaw = pivot.rotation.y;
      pivot.rotation.y = 0;
      mixer.update(0);
      pivot.updateMatrixWorld(true);
      var pivotInv = new THREE.Matrix4().copy(pivot.matrixWorld).invert();
      model.traverse(function (o) {
        if (o.isBone) {
          rig.bones[o.name] = o; rig.boneNames.push(o.name);
          rig.restInv[o.name] = new THREE.Matrix4().multiplyMatrices(pivotInv, o.matrixWorld).invert();
        }
        if (o.isMesh) {
          (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
            if (!rig.mats[m.name]) rig.mats[m.name] = { list: [], orig: m.color.clone() };
            if (rig.mats[m.name].list.indexOf(m) === -1) rig.mats[m.name].list.push(m);
          });
        }
      });
      function findBone(names) {
        for (var i = 0; i < names.length; i++) {
          var re = new RegExp('^' + names[i] + '(_\\d+)?$', 'i');
          for (var n in rig.bones) if (re.test(n)) return n;
        }
        return null;
      }
      rig.slot = {
        head: findBone(['Head', 'Neck']),
        torso: findBone(['Torso', 'Chest', 'Spine', 'Body']),
        handL: findBone(['Palm2L', 'HandL', 'LowerArmL']),
        handR: findBone(['Palm2R', 'HandR', 'LowerArmR']),
        footL: findBone(['FootL', 'LowerLegL']),
        footR: findBone(['FootR', 'LowerLegR']),
        armL: findBone(['LowerArmL'])
      };
      // rigid (non-skinned) meshes whose nearest bone ancestor is the given bone -> character-space box
      function boxFor(boneName) {
        var b = new THREE.Box3();
        model.traverse(function (o) {
          if (!o.isMesh || o.isSkinnedMesh) return;
          var q = o.parent; while (q && !q.isBone) q = q.parent;
          if (q && q.name === boneName) b.expandByObject(o);
        });
        return b;
      }
      function bonePos(n) { return n ? new THREE.Vector3().setFromMatrixPosition(rig.bones[n].matrixWorld).applyMatrix4(pivotInv) : new THREE.Vector3(); }
      var hb = boxFor(rig.slot.head), tb = boxFor(rig.slot.torso);
      if (hb.isEmpty()) hb.setFromCenterAndSize(new THREE.Vector3(0, H * 0.78, 0), new THREE.Vector3(H * 0.55, H * 0.4, H * 0.55));
      if (tb.isEmpty()) tb.setFromCenterAndSize(new THREE.Vector3(0, H * 0.44, 0), new THREE.Vector3(H * 0.3, H * 0.32, H * 0.28));
      rig.head = { min: hb.min, max: hb.max, c: hb.getCenter(new THREE.Vector3()), s: hb.getSize(new THREE.Vector3()) };
      rig.torso = { min: tb.min, max: tb.max, c: tb.getCenter(new THREE.Vector3()), s: tb.getSize(new THREE.Vector3()) };
      rig.handL = bonePos(rig.slot.handL);
      rig.handR = bonePos(rig.slot.handR);
      rig.footL = bonePos(rig.slot.footL);
      rig.footR = bonePos(rig.slot.footR);
      var fb = boxFor(rig.slot.footL);
      rig.foot = fb.isEmpty() ? { s: V3(0.28, 0.12, 0.42), c: rig.footL.clone() } : { s: fb.getSize(V3()), c: fb.getCenter(V3()), min: fb.min, max: fb.max };
      for (var k in rig.slot) if (rig.slot[k]) rig.used[k] = rig.slot[k];
      measureGrips(model, pivotInv);
      pivot.rotation.y = keepYaw;
      pivot.updateMatrixWorld(true);
    }

    // Grip frames, measured from the skinned hand meshes in Idle frame 0 (character space).
    // The mitten hand has a thumb and a plate of three fingers with a slot between them. Per hand:
    //   o  a point on the thumb side of the finger plate (where an item's back rests)
    //   q  basis: Z = finger-plate normal toward the thumb (item front / screen faces +Z),
    //      X = toward the character's right (-X), Y = Z x X (up-forward in Idle)
    // Items built with Builder.grip() sit on the fingers with their back against them and the
    // thumb over the front edge, and follow the palm rigidly (no upright stabilisation).
    function measureGrips(model, pivotInv) {
      rig.grip = {};
      ['R', 'L'].forEach(function (sd) {
        var acc = {}, re = new RegExp('^Hand' + sd);
        function add(k, v) { if (!acc[k]) acc[k] = [V3(), 0]; acc[k][0].add(v); acc[k][1]++; }
        model.traverse(function (o) {
          if (!o.isSkinnedMesh || !re.test(o.name) || !o.boneTransform) return;
          o.skeleton.update();
          var P = o.geometry.attributes.position, SI = o.geometry.attributes.skinIndex, SW = o.geometry.attributes.skinWeight, v = V3();
          for (var i = 0; i < P.count; i++) {
            var bi = 0, bw = -1;
            for (var k = 0; k < 4; k++) { var w = SW.array[i * 4 + k]; if (w > bw) { bw = w; bi = SI.array[i * 4 + k]; } }
            var bn = o.skeleton.bones[bi].name;
            v.fromBufferAttribute(P, i); o.boneTransform(i, v); v.applyMatrix4(o.matrixWorld).applyMatrix4(pivotInv);
            if (/^(Index|Middle|Ring)/.test(bn)) add('fing', v);
            if (/^Index/.test(bn)) add('idx', v);
            if (/^Ring/.test(bn)) add('ring', v);
            if (/^Thumb/.test(bn)) add('thumb', v);
            if (/^Palm/.test(bn)) add('palm', v);
            if (/^LowerArm/.test(bn)) { add('fore', v); (acc.foreV || (acc.foreV = [])).push(v.clone()); }
          }
        });
        if (!acc.fing || !acc.thumb || !acc.palm || !acc.idx || !acc.ring) return;
        function c(k) { return acc[k][0].clone().divideScalar(acc[k][1]); }
        var F = c('fing'), T = c('thumb'), Pm = c('palm');
        var f = F.clone().sub(Pm).normalize(), st = c('idx').sub(c('ring')).normalize();
        var X = sd === 'R' ? f.clone().negate() : f.clone();
        var Z = new THREE.Vector3().crossVectors(f, st).normalize();
        if (Z.dot(T.clone().sub(F)) < 0) Z.negate();
        X.sub(Z.clone().multiplyScalar(X.dot(Z))).normalize();
        var Y = new THREE.Vector3().crossVectors(Z, X);
        var m = new THREE.Matrix4().makeBasis(X, Y, Z);
        if (sd === 'L' && acc.fore) {
          // forearm frame for the wrist pad: X along the forearm (toward the hand), Z out of its
          // outer/top surface, origin on that surface just behind the wrist
          var Cf = c('fore'), Ax = Pm.clone().sub(Cf).normalize();
          var Nn = V3(1, 0.7, 0.2); Nn.sub(Ax.clone().multiplyScalar(Nn.dot(Ax))).normalize();
          var dmax = 0; acc.foreV.forEach(function (q) { dmax = Math.max(dmax, q.clone().sub(Cf).dot(Nn)); });
          var Yf = new THREE.Vector3().crossVectors(Nn, Ax);
          rig.armL = { at: Cf.clone().add(Ax.clone().multiplyScalar(0.06)).add(Nn.clone().multiplyScalar(dmax + 0.003)),
                       q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(Ax, Yf, Nn)) };
        }
        rig.grip[sd] = { o: F.clone().add(Z.clone().multiplyScalar(0.04)), q: new THREE.Quaternion().setFromRotationMatrix(m),
                         f: F, t: T, p: Pm, X: X, Y: Y, Z: Z };
      });
    }

    function attach(slot, anchor, obj, grip) {
      var boneName = rig.slot[slot];
      var holder = new THREE.Group();
      holder.matrixAutoUpdate = false;
      var parent = boneName ? rig.bones[boneName] : pivot;
      if (boneName) holder.matrix.copy(rig.restInv[boneName]);
      holder.matrixWorldNeedsUpdate = true;
      var pop = new THREE.Group();
      pop.position.copy(anchor);
      pop.scale.setScalar(1e-4);
      obj.traverse(function (o) { if (o.isMesh) { o.frustumCulled = false; } });
      pop.add(obj);
      holder.add(pop);
      parent.add(holder);
      return { holder: holder, pop: pop, obj: obj, stab: /^hand/.test(slot) && !!boneName && !grip };
    }

    function disposeObj(root) {
      root.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.isSkinnedMesh && o.skeleton && o.skeleton.dispose) o.skeleton.dispose();   // bone texture (scene-loaded rigs, e.g. the rooftop twin)
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
          for (var p in m) if (m[p] && m[p].isTexture) m[p].dispose();
          m.dispose();
        });
      });
    }

    function equip(id, o) {
      o = o || {};
      if (disposed) return false;
      id = ALIASES[id] || id;
      var def = SKINS[id];
      if (!def) { console.warn('HeroStage: unknown skin "' + id + '"'); return false; }
      if (!mixer) { pendingSkin = id; pendingSkinLoud = !o.silent; return true; }
      if (id === skinId && S && !o.silent) { perform(id); return true; }   // same slot again: replay only
      cancelPerform();                     // restore the old skin's items before they leave
      leaveIdle();                         // idle state + idle props belong to the old outfit
      if (idleSuspended) { idleSuspended = false; if (current && !isLoop(current.getClip().name)) play(IDLE); }
      skinId = id;
      // 1) recolour (tween ~0.3s; instant when silent)
      var from = {}, to = {};
      ['Main', 'Grey', 'Black'].forEach(function (n) {
        var e = rig.mats[n]; if (!e) return;
        from[n] = e.list[0].color.clone();
        to[n] = def.palette[n] ? lin(def.palette[n]) : e.orig.clone();
      });
      colorTween = { t: o.silent ? 1 : 0, dur: 0.3, from: from, to: to };
      applyColors(o.silent ? 1 : 0);
      // 2) scale-out old accessories, build new ones
      accs.forEach(function (a) { if (a.mode !== 'out') { a.mode = 'out'; a.t = 0; a.delay = 0; a.from = a.pop.scale.x; } });
      var B = new Builder(rig);
      S = { id: id, refs: B.refs, items: {} };
      def.items(B).forEach(function (it, i) {
        var a = attach(it.slot, it.at, it.obj, it.grip);
        a.mode = 'in'; a.t = 0; a.delay = 0.08 + i * 0.07;
        accs.push(a);
        S.items[it.name] = a;
      });
      // 3) signature move once the pop-in has landed
      if (!o.silent) perform(id, { lead: 0.55 });
      requestRender();
      return true;
    }

    function applyColors(k) {
      if (!colorTween) return;
      for (var n in colorTween.to) {
        var e = rig.mats[n];
        e.list.forEach(function (m) { m.color.copy(colorTween.from[n]).lerp(colorTween.to[n], k); });
      }
    }

    // Held items: position follows the palm bone rigidly, orientation is mostly kept
    // upright in character space so items read as "held" whatever the wrist does.
    var STAB = 0.8;
    var _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
    function updateSkinFx(dt) {
      if (colorTween && colorTween.t < 1) {
        colorTween.t = Math.min(1, colorTween.t + dt / colorTween.dur);
        var k = colorTween.t; applyColors(k * k * (3 - 2 * k));
      }
      var needStab = false;
      for (var i = accs.length - 1; i >= 0; i--) {
        var a = accs[i];
        a.t += dt;
        if (a.mode === 'in') {
          var x = Math.min(1, Math.max(0, (a.t - a.delay) / 0.4));
          a.pop.scale.setScalar(Math.max(1e-4, reduced ? x : EASE.back(x)));
          if (x >= 1) a.mode = 'done';
        } else if (a.mode === 'out') {
          var y = Math.min(1, a.t / 0.15);
          a.pop.scale.setScalar(Math.max(1e-4, a.from * (1 - y)));
          if (y >= 1) { a.holder.parent.remove(a.holder); disposeObj(a.holder); accs.splice(i, 1); continue; }
        }
        if (a.stab) needStab = true;
      }
      if (!needStab) return;
      scene.updateMatrixWorld();
      pivot.getWorldQuaternion(_q3);
      accs.forEach(function (a) {
        if (!a.stab) return;
        a.holder.getWorldQuaternion(_q1);              // rigid (bone-following) frame
        _q2.copy(_q1).slerp(_q3, STAB);                // blend toward character-upright
        a.pop.quaternion.copy(_q1).invert().multiply(_q2);
      });
    }

    // =====================================================================
    // Idle motion (what the robot does when not performing), per skin: HeroStage.idles[id]
    // Each IDLE_FN entry: enter(w, st) once when it takes over, update(w, st, dt) every frame,
    // optional exit(w, st). Everything an idle touches goes through w.save / w.onRestore, w.pose
    // (re-set every frame, otherwise it eases back to 0) and w.layer, so switching skins, starting
    // a move or calling play() leaves no offsets, item transforms or screen states behind.
    // =====================================================================
    var walk = { speed: 0.9, ts: 0.38, maxTurn: 1.8, measured: false };   // ground speed matched to the Walking clip; maxTurn rad/s
    var run = { speed: 1.6, ts: 0.5, measured: false };                   // same for the Running clip (base hill jog)
    var idleState = { name: null, st: {} }, idleSuspended = false, robotEvents = {};
    var idleCtx = { saves: [], restores: [], props: [] };
    // idle props (w.prop): objects an idle owns in character space. When the idle ends they fold away
    // (scale + fade, 0.3 s; instant under reduced motion) and are then removed and disposed.
    var idleFolds = [];
    function foldOut(o) {
      if (reduced || disposed) { if (o.parent) o.parent.remove(o); disposeObj(o); return; }
      var mats = [];
      o.traverse(function (q) { if (q.material) (Array.isArray(q.material) ? q.material : [q.material]).forEach(function (m) { if (mats.indexOf(m) === -1) mats.push(m); }); });
      idleFolds.push({ o: o, t: 0, s0: o.scale.clone(), mats: mats.map(function (m) { return [m, m.opacity]; }) });
    }
    function updateFolds(dt) {
      for (var i = idleFolds.length - 1; i >= 0; i--) {
        var f = idleFolds[i]; f.t += dt;
        var k = Math.min(1, f.t / 0.3), e = k * k;
        f.o.scale.copy(f.s0).multiplyScalar(Math.max(1e-3, 1 - e));
        f.mats.forEach(function (m) { m[0].opacity = m[1] * (1 - k); });
        if (k >= 1) { if (f.o.parent) f.o.parent.remove(f.o); disposeObj(f.o); idleFolds.splice(i, 1); }
      }
    }
    var seed = 12345;
    function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

    // ---- procedural pose offsets: character-space rotations on top of the mixer ----
    var POSE_ORDER = ['Body', 'Hips', 'Abdomen', 'Torso_1', 'Neck', 'Head_1', 'ShoulderL', 'UpperArmL', 'LowerArmL', 'Palm2L',
                      'ShoulderR', 'UpperArmR', 'LowerArmR', 'Palm2R', 'UpperLegL', 'UpperLegR', 'FootL', 'FootR'];
    var poseB = {};
    function poseEntry(n) {
      return poseB[n] || (poseB[n] = { cx: 0, cy: 0, cz: 0, tx: 0, ty: 0, tz: 0, rate: 8, base: new THREE.Quaternion(), applied: false });
    }
    function poseSet(n, x, y, z, rate) {
      if (!rig.bones[n]) return;
      var p = poseEntry(n); p.tx = x || 0; p.ty = y || 0; p.tz = z || 0; p.rate = rate || 8;
    }
    function poseReset(rate) { for (var n in poseB) { var p = poseB[n]; p.tx = p.ty = p.tz = 0; p.rate = rate || 8; } }
    function poseActive() {
      for (var n in poseB) { var p = poseB[n]; if (Math.abs(p.cx) + Math.abs(p.cy) + Math.abs(p.cz) > 0.01) return true; }
      return false;
    }
    function poseUnapply() {                       // before mixer.update: never accumulate offsets
      for (var n in poseB) { var p = poseB[n]; if (p.applied) { rig.bones[n].quaternion.copy(p.base); p.applied = false; } }
    }
    var _pq = new THREE.Quaternion(), _pw = new THREE.Quaternion(), _pc = new THREE.Quaternion(), _pr = new THREE.Quaternion(), _pe = new THREE.Euler(0, 0, 0, 'YXZ');
    // ---- pointer look-at: the head (and a little neck / upper torso) follows the pointer anywhere
    // on the page while idling. Target = camera ray through the pointer, hit on a plane facing the
    // camera at the robot's head; yaw/pitch measured in character space (so drag-rotate and facing
    // are accounted for), clamped, critically damped, faded out for moves / equip pop-ins.
    var look = {
      on: opts.lookAtPointer !== false, w: 0, idleK: 1, yaw: 0, pitch: 0, vy: 0, vp: 0, ty: 0, tp: 0,
      x: 0, y: 0, last: -1e9, touch: false, inside: false,
      share: { Head_1: 0.7, Neck: 0.12, Torso_1: 0.18 }
    };
    var _lr = new THREE.Raycaster(), _ln = new THREE.Vector2(), _lpl = new THREE.Plane(), _lh = new THREE.Vector3(), _lv = new THREE.Vector3();
    function onWinPointer(e) {
      look.x = e.clientX; look.y = e.clientY; look.last = performance.now(); look.inside = true; look.touch = e.pointerType === 'touch';
    }
    // touch / pen fire pointerout (relatedTarget null) right after every lift: that is not "left the
    // page", so keep the tap target; the touch quiet window (1.5 s) ends the glance instead
    function onWinLeave(e) { if (!e.relatedTarget && e.pointerType !== 'touch' && e.pointerType !== 'pen') look.inside = false; }
    function crit(cur, vel, to, dt, omega) {                          // critically damped spring step
      var x = cur - to, e = Math.exp(-omega * dt), v2 = (vel + omega * x) * dt;
      return [to + (x + v2) * e, (vel - omega * v2) * e];
    }
    function updateLook(dt, idling) {
      var now = performance.now(), quiet = (now - look.last) / 1000, wantW = 0;
      var settled = !accs.some(function (a) { return a.mode === 'in'; });
      var active = look.on && idling && settled && look.inside && quiet < (look.touch ? 1.5 : 3);
      var idleK = look.idleK; look.idleK = 1;
      var lim = reduced ? [0.5, 0.25] : [60 * DEG, 30 * DEG];
      if (active && mixer) {
        var r = canvas.getBoundingClientRect();
        _ln.set((look.x - r.left) / Math.max(1, r.width) * 2 - 1, -((look.y - r.top) / Math.max(1, r.height)) * 2 + 1);
        _lr.setFromCamera(_ln, camera);
        pivot.localToWorld(_lh.copy(_headC));
        camera.getWorldDirection(_lv);
        // plane a quarter of the way toward the viewer: page corners give a clear turn (clamped),
        // the pointer over the robot gives a small, natural glance
        _lpl.setFromNormalAndCoplanarPoint(_lv, _lh.clone().addScaledVector(_lv, -0.25 * camera.position.distanceTo(_lh)));
        if (_lr.ray.intersectPlane(_lpl, _lv)) {
          pivot.worldToLocal(_lv).sub(_headC);
          look.ty = THREE.MathUtils.clamp(Math.atan2(_lv.x, _lv.z), -lim[0], lim[0]);
          look.tp = THREE.MathUtils.clamp(Math.atan2(_lv.y, Math.hypot(_lv.x, _lv.z)), -lim[1] * 0.75, lim[1]);
          wantW = idleK;
        }
      }
      if (!wantW) { look.ty = 0; look.tp = 0; }
      var om = reduced ? 4 : 9, a = crit(look.yaw, look.vy, look.ty, dt, om), b = crit(look.pitch, look.vp, look.tp, dt, om);
      look.yaw = a[0]; look.vy = a[1]; look.pitch = b[0]; look.vp = b[1];
      look.w += THREE.MathUtils.clamp(wantW - look.w, -dt / 0.3, dt / 0.3);       // ~0.3 s fade in/out
      if (look.w > 1e-3) ['Head_1', 'Neck', 'Torso_1'].forEach(function (n) { if (rig.bones[n]) poseEntry(n); });
    }
    window.addEventListener('pointermove', onWinPointer, { passive: true });
    window.addEventListener('pointerdown', onWinPointer, { passive: true });
    document.addEventListener('pointerout', onWinLeave);

    function poseApply(dt) {
      var any = false;
      pivot.updateWorldMatrix(true, false);
      pivot.getWorldQuaternion(_pq).invert();
      for (var i = 0; i < POSE_ORDER.length; i++) {
        var n = POSE_ORDER[i], p = poseB[n]; if (!p) continue;
        var k = 1 - Math.exp(-p.rate * dt);
        p.cx += (p.tx - p.cx) * k; p.cy += (p.ty - p.cy) * k; p.cz += (p.tz - p.cz) * k;
        if (Math.abs(p.cx) + Math.abs(p.cy) + Math.abs(p.cz) < 1e-4) p.cx = p.cy = p.cz = 0;
        var lk = look.share[n], ex = p.cx, ey = p.cy;
        if (n === 'Head_1' && look.w > 1e-3) { ex *= 1 - 0.65 * look.w; ey *= 1 - 0.65 * look.w; }   // looks up from his task
        if (lk && look.w > 1e-3) { ex += -look.pitch * look.w * lk; ey += look.yaw * look.w * lk; }   // pointer look-at, layered on top
        if (Math.abs(ex) + Math.abs(ey) + Math.abs(p.cz) < 1e-4) continue;
        var b = rig.bones[n];
        p.base.copy(b.quaternion); p.applied = true; any = true;
        b.updateWorldMatrix(true, false);
        b.getWorldQuaternion(_pw);
        _pc.copy(_pq).multiply(_pw);                                       // bone orientation in character space
        _pr.setFromEuler(_pe.set(ex, ey, p.cz, 'YXZ'));
        b.quaternion.multiply(_pw.copy(_pc).invert().multiply(_pr).multiply(_pc));   // q * Qc^-1 R Qc
      }
      return any;
    }

    // ---- clip layers: extra (optionally masked / additive) copies of clips blended on top ----
    var layers = {};
    function layerSet(key, clipName, w, o) {
      o = o || {};
      var L = layers[key];
      if (!L) {
        if (!w || !actions[clipName]) return;
        var c = actions[clipName].getClip().clone();
        c.name = clipName + '#' + key;
        if (o.mask) c.tracks = c.tracks.filter(function (tr) { return o.mask.test(tr.name.split('.')[0]); });
        if (o.additive) THREE.AnimationUtils.makeClipAdditive(c);
        var a = mixer.clipAction(c);
        if (o.additive) a.blendMode = THREE.AdditiveAnimationBlendMode;
        a.setLoop(THREE.LoopRepeat, Infinity);
        L = layers[key] = { a: a, w: 0, tw: 0, on: false };
      }
      L.tw = w; if (o.ts != null) L.a.timeScale = o.ts;
    }
    function layerReset() { for (var k in layers) layers[k].tw = 0; }
    function layerActive() { for (var k in layers) if (layers[k].on) return true; return false; }
    function layerUpdate(dt) {
      for (var k in layers) {
        var L = layers[k];
        if (L.tw > 0 && !L.on) { L.a.reset(); L.a.play(); L.on = true; }
        if (!L.on) continue;
        L.w += (L.tw - L.w) * (1 - Math.exp(-6 * dt));
        if (L.tw === 0 && L.w < 0.003) { L.w = 0; L.a.stop(); L.on = false; continue; }
        L.a.setEffectiveWeight(L.w);
      }
    }

    // ---- motions (anime.js when present) + base hill treadmill ----
    var motion = new Motions();
    var tread = { v: 0 };                          // ground speed under the feet (units/s), anime-driven
    var WALK_YAW = opts.walkFacing != null ? opts.walkFacing : -0.72;

    var W = {
      pivot: pivot, H: H, FACING: FACING, WALK_YAW: WALK_YAW, walk: walk, run: run, tread: tread, motion: motion, rand: rand,
      play: function (n) { if (actions[n]) play(n); },
      current: function () { return current ? current.getClip().name : null; },
      get refs() { return S ? S.refs : {}; },
      face: function (yaw, dt, rate) { pivot.rotation.y += shortAngle(pivot.rotation.y, yaw) * (1 - Math.exp(-(rate || 8) * dt)); },
      pose: poseSet,
      lookK: function (k) { look.idleK = Math.min(look.idleK, k); },   // idle asks the pointer look-at to back off
      layer: function (key, clip, w, o) { layerSet(key, clip, w, o); },
      save: function (target, keys) {
        keys.forEach(function (k) { var v = target[k]; idleCtx.saves.push({ o: target, k: k, v: (v && v.clone) ? v.clone() : v }); });
      },
      onRestore: function (fn) { idleCtx.restores.push(fn); },
      R: rig,
      get reduced() { return reduced; },
      // idle-owned object in character space (pivot child); folded away + disposed when the idle ends
      prop: function (obj) { obj.traverse(function (q) { q.frustumCulled = false; }); pivot.add(obj); idleCtx.props.push(obj); return obj; },
      objPos: function (obj, out) { out = out || new THREE.Vector3(); obj.updateWorldMatrix(true, false); return pivot.worldToLocal(obj.getWorldPosition(out)); },
      // rooftop twin's feet in character space (null when there is no twin)
      twinPos: function (out) {
        var s = sceneState('rooftop'); if (!s || !s.twin) return null;
        out = out || new THREE.Vector3(); s.twin.holder.updateWorldMatrix(true, false);
        return pivot.worldToLocal(s.twin.holder.getWorldPosition(out));
      },
      emit: function (name) { robotEvents[name] = (robotEvents[name] || 0) + 1; },          // scenes read ctx.robot.count(name)
      fromWorld: function (v) { var c = Math.cos(FACING), s = Math.sin(FACING); return V3(v.x * c - v.z * s, v.y, v.x * s + v.z * c); },
      bonePos: function (n, out) {                 // bone position in character space
        out = out || new THREE.Vector3();
        var b = rig.bones[n]; if (!b) return out.set(0, 0, 0);
        b.updateWorldMatrix(true, false);
        return pivot.worldToLocal(out.setFromMatrixPosition(b.matrixWorld));
      },
      camDir: function () {
        var v = pivot.worldToLocal(camera.position.clone()).sub(_headC);
        return { yaw: Math.atan2(v.x, v.z), pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)) };
      },
      // walk toward (tx, tz) along the current facing; v in 0..1 scales ground speed AND clip speed
      steer: function (tx, tz, v, dt) {
        var p = pivot.position, want = Math.atan2(tx - p.x, tz - p.z), mt = walk.maxTurn * dt;
        pivot.rotation.y += THREE.MathUtils.clamp(shortAngle(pivot.rotation.y, want), -mt, mt);
        var sp = walk.speed * v * dt;
        p.x += Math.sin(pivot.rotation.y) * sp; p.z += Math.cos(pivot.rotation.y) * sp;
        if (actions.Walking) actions.Walking.timeScale = walk.ts * Math.max(0.05, v);
      }
    };
    var _headC = new THREE.Vector3(0, H * 0.78, 0);
    function desiredIdle() {
      if (opts.idleMotion === false) return 'idle';
      var n = IDLES[skinId];
      if (reduced) return IDLE_FN[n] && IDLE_FN[n].reducedOK && S ? n : 'idle';   // static variant (e.g. holo screens)
      if (n === 'hillWalk' && (!actions.Walking || !driveScene())) return 'idle';
      return IDLE_FN[n] ? n : 'idle';
    }
    // leave the running idle: exit hook, undo saved item state, let poses/layers ease out
    function leaveIdle() {
      var fn = idleState.name && IDLE_FN[idleState.name];
      if (fn && fn.exit) try { fn.exit(W, idleState.st); } catch (e) { console.error(e); }
      for (var i = idleCtx.saves.length - 1; i >= 0; i--) {
        var s = idleCtx.saves[i], cur = s.o[s.k];
        if (cur && cur.copy && s.v && s.v.copy) cur.copy(s.v); else s.o[s.k] = s.v;
      }
      idleCtx.restores.forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
      idleCtx.props.forEach(foldOut);
      idleCtx.saves = []; idleCtx.restores = []; idleCtx.props = [];
      idleState.name = null; idleState.st = {};
      poseReset(10); layerReset();
    }
    function updateIdle(dt) {
      if (!mixer || idleSuspended) return;
      var want = desiredIdle();
      if (idleState.name !== want) {
        if (idleState.name) leaveIdle();
        if (Math.hypot(pivot.position.x, pivot.position.z) > 0.01) { returnStep(dt); return; }
        var fn = IDLE_FN[want];
        if (want !== 'idle' && want !== 'hillWalk' && !S) want = 'idle', fn = IDLE_FN.idle;
        idleState.name = want; idleState.st = {}; seed = 12345;
        if (fn.init && S) fn.init(S.refs);
        fn.enter(W, idleState.st);
      }
      IDLE_FN[want].update(W, idleState.st, dt);
    }
    // =====================================================================
    // Scenes (environments): plugins registered with HeroStage.registerScene(id, def), one per
    // character (def.skins). See SCENE_API.md. The stage owns the lifecycle: build + enter when a
    // skin whose scene differs is equipped (the old scene exits in parallel, then is disposed),
    // cross-fades the look (background gradient, fog, exposure, rim) over ~0.6 s, calls update()
    // every frame and onMove() around signature moves. Every callback is guarded: a scene that
    // throws is logged once and replaced by the neutral fallback (dark gradient + floor ring).
    // Stage lights light only the character; scene lights (anything under ctx.root) only the scene.
    // Walk surfaces: a scene state with a `drive` object gets drive.speed (ground speed under the
    // feet, units/s) and drive.yaw (robot world yaw) written before each update() - the base hill
    // walk uses this as its treadmill.
    // =====================================================================
    var NEUTRAL_LOOK = { background: ['#1b1f24', '#121417'], fog: { color: '#121417', near: 60, far: 220 }, exposure: 1.1, rim: 1, shadow: true };
    var sceneSys = { cur: null, live: [], failed: {}, logged: {}, look: null, from: null, to: null, k: { v: 1 } };
    var bgCanvas = document.createElement('canvas'); bgCanvas.width = 4; bgCanvas.height = 256;
    var bgTex = new THREE.CanvasTexture(bgCanvas); bgTex.encoding = THREE.sRGBEncoding;
    scene.background = bgTex;
    scene.fog = new THREE.Fog(0x121417, 60, 220);
    var quality = opts.quality || (Math.min(window.innerWidth || 1e4, window.innerHeight || 1e4) < 600 ? 'low' : 'high');
    function normLook(l) {
      l = l || {};
      var f = l.fog || {};
      return { bg0: new THREE.Color((l.background || NEUTRAL_LOOK.background)[0]), bg1: new THREE.Color((l.background || NEUTRAL_LOOK.background)[1]),
               fog: new THREE.Color(f.color || NEUTRAL_LOOK.fog.color), near: f.near != null ? f.near : NEUTRAL_LOOK.fog.near,
               far: f.far != null ? f.far : NEUTRAL_LOOK.fog.far, exposure: l.exposure != null ? l.exposure : NEUTRAL_LOOK.exposure,
               rim: l.rim != null ? THREE.MathUtils.clamp(l.rim, 0, 1.5) : 1, shadow: l.shadow !== false };
    }
    function mixLook(a, b, k) {
      return { bg0: a.bg0.clone().lerp(b.bg0, k), bg1: a.bg1.clone().lerp(b.bg1, k), fog: a.fog.clone().lerp(b.fog, k),
               near: a.near + (b.near - a.near) * k, far: a.far + (b.far - a.far) * k, exposure: a.exposure + (b.exposure - a.exposure) * k,
               rim: a.rim + (b.rim - a.rim) * k, shadow: k < 0.5 ? a.shadow : b.shadow };
    }
    function applyLook(L) {
      var g = bgCanvas.getContext('2d'), grd = g.createLinearGradient(0, 0, 0, 256);
      grd.addColorStop(0, '#' + L.bg0.getHexString()); grd.addColorStop(1, '#' + L.bg1.getHexString());
      g.fillStyle = grd; g.fillRect(0, 0, 4, 256); bgTex.needsUpdate = true;
      scene.fog.color.copy(L.fog).convertSRGBToLinear(); scene.fog.near = L.near; scene.fog.far = L.far;
      renderer.toneMappingExposure = L.exposure;
      sceneSys.look = L;
    }
    applyLook(normLook(NEUTRAL_LOOK));
    function lookTo(l, instant) {
      sceneSys.from = sceneSys.look; sceneSys.to = normLook(l);
      if (instant) { sceneSys.k.v = 1; applyLook(sceneSys.to); return; }
      sceneSys.k.v = 0;
      motion.to(sceneSys.k, { v: 1 }, { dur: 0.6, ease: 'inOutSine' });
    }
    function sceneLog(id, where, e) {
      if (sceneSys.logged[id + where]) return;
      sceneSys.logged[id + where] = true;
      console.error('HeroStage: scene "' + id + '" failed in ' + where + ' - falling back', e);
    }
    function skinPalette(id) {
      var d = SKINS[id] || {}, p = d.palette || {};
      return { body: p.Main || '#d6d0c2', trim: p.Grey || '#4f5866', eyes: p.Black || '#1b1e24', accent: d.accent || '#ff7a1a' };
    }
    function sceneFor(id) {
      var sid = SKIN_SCENE[id];
      return sid && SCENES[sid] && !sceneSys.failed[sid] ? sid : null;
    }
    function makeCtx(id, root) {
      return {
        THREE: THREE, root: root, anime: animeLib(), reducedMotion: reduced, quality: quality, palette: skinPalette(skinId), sceneId: id, modelUrl: glbUrl, camera: camera,
        // a one-shot clip on the robot (rooftop duo beats). Idles with keepOnGesture stay up and
        // react (typing pauses, screens dim); others are left and resume when the clip finishes.
        robot: { gesture: function (name) {
          if (perf || disposed || !mixer || !actions[name]) return false;
          var fn = idleState.name && IDLE_FN[idleState.name];
          if (fn && fn.keepOnGesture && !idleSuspended) return play(name);
          leaveIdle(); idleSuspended = name !== IDLE && name !== 'Walking'; return play(name);
        }, get busy() { return !!perf; },
          // WORLD position of a named outfit part of the current character (e.g. 'dishTip'), or null
          anchor: function (name, out) {
            var o = S && S.refs ? S.refs[name] : null; if (!o || disposed) return null;
            o.updateWorldMatrix(true, false); return o.getWorldPosition(out || new THREE.Vector3());
          },
          // how many times the character's idle has emitted an event (e.g. 'publish': Courier's holo flash)
          count: function (name) { return robotEvents[name] || 0; } },
        // the home camera (WORLD eye + look target) for layout decisions; projection = ctx.camera's
        home: function () { return { eye: camBase.clone(), target: target.clone() }; },
        tween: function (target, to, ms, ease) {
          return new Promise(function (res) { motion.to(target, to, { dur: (ms || 0) / 1000, ease: ease, onDone: res }); });
        },
        // stage-clock tween with anime.js easing/stagger when present (same as tween, plus stagger)
        animate: function (targets, to, o) { o = o || {}; return motion.to(targets, to, { dur: o.dur != null ? o.dur : (o.ms || 500) / 1000, delay: o.delay || 0, stagger: o.stagger || 0, ease: o.ease, onDone: o.onDone }); }
      };
    }
    function killInst(inst) {
      if (inst.gone) return;
      inst.gone = true;
      var ix = sceneSys.live.indexOf(inst); if (ix !== -1) sceneSys.live.splice(ix, 1);
      if (inst.root.parent) inst.root.parent.remove(inst.root);
      try { disposeObj(inst.root); } catch (e) {}
      inst.state = null;
    }
    function failInst(inst, where, e) {
      sceneLog(inst.id, where, e);
      sceneSys.failed[inst.id] = true;
      killInst(inst);
      if (sceneSys.cur === inst) { sceneSys.cur = null; lookTo(NEUTRAL_LOOK); motion.to(floor, { k: 1 }, { dur: 0.4, ease: 'outQuad' }); }
    }
    function exitInst(inst) {
      if (inst.phase === 'out' || inst.gone) return;
      inst.phase = 'out'; inst.t0 = 0;
      var fin = function () { killInst(inst); };
      inst.outTimer = 1.6;                                     // safety: dispose even if done() never comes
      inst.fin = fin;
      if (reduced) { fin(); return; }
      try { if (inst.def.exit) inst.def.exit(inst.ctx, inst.state, fin); else fin(); } catch (e) { sceneLog(inst.id, 'exit', e); fin(); }
    }
    function setScene(id) {
      var cur = sceneSys.cur;
      if ((cur && cur.id) === id) return;
      if (cur) exitInst(cur);
      sceneSys.cur = null;
      if (!id) {
        lookTo(NEUTRAL_LOOK, reduced);
        motion.to(floor, { k: 1 }, { dur: 0.4, delay: reduced ? 0 : 0.35, ease: 'outQuad' });
        return;
      }
      var def = SCENES[id], root = new THREE.Group(); root.name = 'scene:' + id;
      var inst = { id: id, def: def, root: root, phase: 'in', t: 0, inTimer: 3 };
      inst.ctx = makeCtx(id, root);
      scene.add(root);
      sceneSys.live.push(inst); sceneSys.cur = inst;
      try { inst.state = def.build ? def.build(inst.ctx) || {} : {}; }
      catch (e) { failInst(inst, 'build', e); return; }
      root.traverse(function (o) { if (o.isLight) o.userData.sceneLight = true; });
      lookTo(def.look, reduced);
      motion.to(floor, { k: 0 }, { dur: reduced ? 0.001 : 0.3, ease: 'outQuad' });
      try {
        if (def.enter) def.enter(inst.ctx, inst.state, function () { if (inst.phase === 'in') inst.phase = 'up'; });
        else inst.phase = 'up';
      } catch (e) { failInst(inst, 'enter', e); }
    }
    function sceneOnMove(phase) {
      var c = sceneSys.cur;
      if (!c || !c.def.onMove || c.gone) return;
      try { c.def.onMove(phase, c.ctx, c.state); } catch (e) { failInst(c, 'onMove', e); }
    }
    function updateScenes(dt) {
      var want = skinId ? sceneFor(skinId) : null;
      if (want !== (sceneSys.cur && sceneSys.cur.id)) setScene(want);
      if (sceneSys.from && sceneSys.k.v < 1) applyLook(mixLook(sceneSys.from, sceneSys.to, sceneSys.k.v));
      else if (sceneSys.to && sceneSys.look !== sceneSys.to && sceneSys.k.v >= 1) applyLook(sceneSys.to);
      sceneSys.live.slice().forEach(function (inst) {
        if (inst.gone) return;
        inst.t += dt;
        inst.ctx.reducedMotion = reduced;
        if (inst.phase === 'in' && (inst.inTimer -= dt) <= 0) inst.phase = 'up';
        if (inst.phase === 'out' && (inst.outTimer -= dt) <= 0) { inst.fin(); return; }
        var st = inst.state;
        // followOrbit scenes turn with the drag-orbit, so the set spins with him (reads as the camera circling);
        // their walk surface then only needs his yaw inside the set
        if (inst.def.followOrbit) inst.root.rotation.y = orbit.rotation.y;
        if (st && st.drive) { st.drive.speed = tread.v; st.drive.yaw = pivot.rotation.y + (inst.def.followOrbit ? 0 : orbit.rotation.y); }
        if (inst.def.update) {
          try { inst.def.update(dt, inst.t, inst.ctx, st); } catch (e) { failInst(inst, 'update', e); }
        }
      });
    }
    // the current scene's state when it offers a walk surface (base hill), else null
    function driveScene() {
      var c = sceneSys.cur;
      return c && !c.gone && c.state && c.state.drive ? c.state : null;
    }
    function sceneState(id) { var c = sceneSys.cur; return c && !c.gone && c.id === id ? c.state : null; }
    function disposeScenes() { sceneSys.live.slice().forEach(killInst); sceneSys.cur = null; }
    // clip speed slaved to the tread speed while on the hill, so planted feet never skate
    function syncTread() {
      if (!driveScene() && tread.v < 1e-3) return;
      var loco = current === actions.Walking || current === actions.Running;
      if (!loco && tread.v < 1e-3) return;
      if (actions.Walking) actions.Walking.timeScale = walk.ts * tread.v / walk.speed;
      if (actions.Running) actions.Running.timeScale = run.ts * tread.v / run.speed;
    }
    function applyFloor() {
      var k = floor.k, sk = sceneSys.look && sceneSys.look.shadow === false ? k : 1;
      ring.material.opacity = 0.9 * k; ringOuter.material.opacity = 0.35 * k;
      disc.material.opacity = k; shadow.material.opacity = 0.85 * sk;
      ring.visible = ringOuter.visible = disc.visible = k > 0.002;
      shadow.visible = sk > 0.002;
    }

    function returnStep(dt) {                     // steer back to the centre, slow down, stop
      var p = pivot.position, d = Math.hypot(p.x, p.z);
      if (d > 0.12) {
        if (current !== actions.Walking) play('Walking');
        W.steer(0, 0, THREE.MathUtils.clamp(d / 0.4, 0.35, 1), dt);
      } else {                                    // last few cm: settle into Idle (crossfade hides it)
        if (current === actions.Walking) play(IDLE);
        p.multiplyScalar(Math.exp(-10 * dt));
        if (d < 0.005) p.set(0, 0, 0);
      }
    }
    // stride measurement: backward speed of the planted foot (median over stance frames) at the
    // clip's playback time-scale, so ground speed matches the feet and nothing slides
    function measureStride(name, ts) {
      var a = actions[name]; if (!a) return 0;
      var fl = rig.bones.FootL || rig.bones[Object.keys(rig.bones).filter(function (n) { return /^foot.?l/i.test(n); })[0]];
      var fr = rig.bones.FootR || rig.bones[Object.keys(rig.bones).filter(function (n) { return /^foot.?r/i.test(n); })[0]];
      if (!fl || !fr) return 0;
      var keepYaw = pivot.rotation.y; pivot.rotation.y = 0;
      mixer.stopAllAction(); a.reset().play();
      var dur = a.getClip().duration, N = 96, inv = new THREE.Matrix4(), v = new THREE.Vector3(), S = [];
      for (var i = 0; i <= N; i++) {
        a.time = dur * i / N; mixer.update(0); pivot.updateMatrixWorld(true);
        inv.copy(pivot.matrixWorld).invert();
        S.push([v.setFromMatrixPosition(fl.matrixWorld).applyMatrix4(inv).clone(), v.setFromMatrixPosition(fr.matrixWorld).applyMatrix4(inv).clone()]);
      }
      var ymin = Infinity; S.forEach(function (p) { ymin = Math.min(ymin, p[0].y, p[1].y); });
      var vel = [];
      for (var j = 1; j <= N; j++) for (var f = 0; f < 2; f++) {
        if (S[j][f].y < ymin + 0.012 && S[j - 1][f].y < ymin + 0.012) vel.push((S[j - 1][f].z - S[j][f].z) / (dur / N));
      }
      vel.sort(function (p, q) { return p - q; });
      var dist = vel.length ? vel[vel.length >> 1] * dur : 0;      // stance speed x duration
      a.stop(); mixer.stopAllAction();
      if (actions[IDLE]) { actions[IDLE].reset().play(); current = actions[IDLE]; }
      mixer.update(0);
      pivot.rotation.y = keepYaw; pivot.updateMatrixWorld(true);
      return dist > 0.05 ? dist / dur * ts : 0;
    }
    function measureWalk() {
      var v = measureStride('Walking', walk.ts); if (v) { walk.speed = v; walk.measured = true; }
      v = measureStride('Running', run.ts); if (v) { run.speed = v; run.measured = true; }
    }

    // =====================================================================
    // Signature moves
    // =====================================================================
    var perf = null;
    var CAMP = ['az', 'y', 'd', 'lx', 'ly', 'lz', 'roll'];
    function homeKey() { return { az: -FACING / DEG, y: camBase.y, d: 1, lx: 0, ly: target.y, lz: 0, roll: 0 }; }
    function cr(p0, p1, p2, p3, u) {
      return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
    }
    function toWorld(v) { return pivot.localToWorld(v.clone()); }
    // character-space vector in the FACING frame -> world (used while performing; pivot is at FACING)
    function facingToWorld(x, y, z, out) {
      var c = Math.cos(FACING), s = Math.sin(FACING);
      return out.set(x * c + z * s, y, -x * s + z * c);
    }
    function camFromCurrent() {
      var p = camera.position, k = homeKey();
      k.az = Math.atan2(p.x, p.z) / DEG - FACING / DEG;
      k.y = p.y; k.d = Math.hypot(p.x, p.z) / camBase.z;
      return k;
    }
    // 'fit' keys: distance that frames a region `fit` units tall (and ~0.75 fit wide) around the
    // look target, whatever the canvas aspect - close-ups stay intentional on portrait phones too
    function fitD(f) {
      var t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      return Math.max(f / 2 / t, f * 0.85 / 2 / (t * camera.aspect)) / camBase.z;
    }
    // rim lights: per-skin strength, tamed further in close and profile/back shots so accent
    // rims never wash out body colours
    var rimK = 1;
    function shotRim(k) {
      var close = smooth01((0.95 - k.d) / 0.4), side = smooth01((Math.abs(k.az) - 35) / 45);
      return (1 - 0.55 * close) * (1 - 0.45 * side);
    }
    function updateRim(dt) {
      var want = (SKINS[skinId] && SKINS[skinId].rim) || 1;
      if (perf && camLive) want *= shotRim(camNow);
      if (sceneSys.look) want *= sceneSys.look.rim;
      rimK += (want - rimK) * (1 - Math.exp(-8 * dt));
      rim.intensity = 6 * rimK; rim2.intensity = 4 * rimK;
    }
    function buildKeys(start, keys, lead) {
      var out = [Object.assign({ t: -(lead || 0) }, start)];
      if (lead) out.push(Object.assign({ t: 0, e: 'io' }, homeKey()));    // pre-roll: glide home first
      var prev = out[out.length - 1];
      (keys || []).forEach(function (k) {
        var n = { t: k.t, e: k.e || 'io' }, src = k.home ? homeKey() : k;
        CAMP.forEach(function (p) { n[p] = src[p] != null ? src[p] : prev[p]; });
        if (src.fit) n.d = fitD(src.fit);
        out.push(n); prev = n;
      });
      return out;
    }
    function evalKeys(keys, t, out) {
      var n = keys.length;
      if (t <= keys[0].t) { CAMP.forEach(function (p) { out[p] = keys[0][p]; }); return out; }
      if (t >= keys[n - 1].t) { CAMP.forEach(function (p) { out[p] = keys[n - 1][p]; }); return out; }
      var i = 0; while (i < n - 2 && t >= keys[i + 1].t) i++;
      var k1 = keys[i], k2 = keys[i + 1], k0 = keys[i - 1] || k1, k3 = keys[i + 2] || k2;
      var u = (t - k1.t) / Math.max(1e-4, k2.t - k1.t);
      var e = k2.e || 'io', ue = EASE[e](u);
      CAMP.forEach(function (p) {
        out[p] = (e === 'io' || k1[p] === k2[p]) ? k1[p] + (k2[p] - k1[p]) * ue : cr(k0[p], k1[p], k2[p], k3[p], ue);
      });
      return out;
    }
    var _look = new THREE.Vector3(), camNow = {}, camLive = false;
    function applyCam(k) {
      var a = FACING + k.az * DEG, D = camBase.z * k.d;
      camera.position.set(Math.sin(a) * D, k.y, Math.cos(a) * D);
      facingToWorld(k.lx, k.ly, k.lz, _look);
      camera.up.set(0, 1, 0);
      camera.lookAt(_look);
      if (k.roll) camera.rotateZ(k.roll * DEG);
    }

    function perform(id, o) {
      o = o || {};
      id = ALIASES[id] || id || skinId;
      if (disposed) return Promise.resolve({ id: id, cancelled: true });
      if (mixer && id && SKINS[id] && id !== skinId) equip(id, { silent: true });
      if (!mixer || !S || !MOVE_FN[id]) return Promise.resolve({ id: id, cancelled: true, reason: 'not ready' });
      var startCam = camLive ? Object.assign({}, camNow) : null;
      cancelPerform();
      var resolveP, promise = new Promise(function (r) { resolveP = r; });
      var B = new Builder(rig);
      var x = {
        id: id, R: rig, refs: S.refs, items: S.items, B: B, pivot: pivot, lights: fxLights,
        reduced: reduced, tl: new Timeline(), keys: null,
        saves: [], restores: [], fxs: [], toWorld: toWorld,
        save: function (target, keys) {
          keys.forEach(function (k) { var v = target[k]; x.saves.push({ o: target, k: k, v: (v && v.clone) ? v.clone() : v }); });
        },
        onRestore: function (fn) { x.restores.push(fn); },
        fx: function (obj, parent) {
          obj.traverse(function (q) { q.frustumCulled = false; });
          (parent || pivot).add(obj); x.fxs.push(obj); return obj;
        },
        play: function (t, name) { x.tl.at(t, function () { play(name); }); },
        hold: function (t, name, at, dur) {
          x.tl.at(t, function () { play(name); });
          x.tl.at(t + at, function () { var a = actions[name]; if (a && current === a) a.paused = true; });
          x.tl.at(t + at + dur, function () { var a = actions[name]; if (a) a.paused = false; });
        },
        cam: function (keys) { x.keys = keys; },
        poseOf: poseEntry,
        scene: sceneSys.cur && !sceneSys.cur.gone ? sceneSys.cur.state : null,
        // world -> character space as it will be during the move (pivot at FACING, orbit home)
        fromWorld: function (v) { var c = Math.cos(FACING), s = Math.sin(FACING); return V3(v.x * c - v.z * s, v.y, v.x * s + v.z * c); },
        // camera key from a character-space eye position + look target
        camAt: function (t, eye, at) {
          return { t: t, az: Math.atan2(eye.x, eye.z) / DEG, y: eye.y, d: Math.hypot(eye.x, eye.z) / camBase.z, lx: at.x, ly: at.y, lz: at.z };
        },
        // ease the arms into a sum of HOLD presets over [t, t+dur]; release(t, dur, bones) eases back to 0
        holdPose: function (t, dur, list, extra, ease) {
          var acc = {};
          list.forEach(function (it) { var P = HOLD[it[0]]; for (var b in P) { var a = acc[b] || (acc[b] = [0, 0, 0]); for (var j = 0; j < 3; j++) a[j] += P[b][j] * it[1]; } });
          if (extra) for (var e in extra) { var a2 = acc[e] || (acc[e] = [0, 0, 0]); for (var j2 = 0; j2 < 3; j2++) a2[j2] += extra[e][j2]; }
          for (var bn in acc) x.pose(t, dur, bn, acc[bn], ease);
        },
        release: function (t, dur, bones) {
          (bones || ['UpperArmR', 'LowerArmR', 'Palm2R', 'UpperArmL', 'LowerArmL', 'Palm2L', 'Head_1', 'Torso_1']).forEach(function (b) { x.pose(t, dur, b, [0, 0, 0]); });
        },
        // procedural pose: ease bone n's character-space offset to [x, y, z] (radians) over [t, t+dur]
        pose: function (t, dur, n, to, ease) {
          if (!rig.bones[n]) return;
          var p = poseEntry(n), from = null;
          x.tl.tween(t, dur, function (k) {
            if (!from) from = [p.tx, p.ty, p.tz];
            p.tx = from[0] + (to[0] - from[0]) * k; p.ty = from[1] + (to[1] - from[1]) * k; p.tz = from[2] + (to[2] - from[2]) * k;
            p.rate = 18;
          }, ease || 'io');
        },
        pos: function (obj, out) {
          out = out || new THREE.Vector3();
          scene.updateMatrixWorld();
          obj.getWorldPosition(out); return pivot.worldToLocal(out);
        },
        flash: function (t) {
          x.tl.at(t, function () { flashPlane.visible = true; flashPlane.material.opacity = 0.85; });
          x.tl.to(t + 0.04, 0.3, flashPlane.material, 'opacity', 0, 'o');
          x.tl.at(t + 0.36, function () { flashPlane.visible = false; });
        }
      };
      // Pre-roll (negative timeline time): walk back to the centre if the idle wandered off,
      // turn to the choreographed facing, and glide the camera home. Moves always start at t=0
      // from the same pose + framing, whatever state the previous move or idle left behind.
      drag.vel = 0; drag.active = false;
      leaveIdle(); idleSuspended = false;                     // restores idle item state; poses/layers ease out
      var lead = o.lead || 0;
      // on the hill: ease the treadmill to a stop (anime) while he turns to the move's facing
      var onHill = !!driveScene() && (tread.v > 0.02 || current === actions.Walking || current === actions.Running);
      var stopT = onHill ? Math.max(0.3, Math.min(0.6, tread.v / walk.speed * 0.55)) : 0;
      if (stopT) motion.to(tread, { v: 0 }, { dur: stopT, ease: 'outQuad' });
      var p0 = pivot.position.clone(), dist = Math.hypot(p0.x, p0.z);
      var walkT = dist > 0.02 ? THREE.MathUtils.clamp(dist / walk.speed, 0.35, 2.4) : 0;
      var yaw0 = pivot.rotation.y, yawT = FACING + Math.round((yaw0 - FACING) / (2 * Math.PI)) * 2 * Math.PI;
      var orbT = Math.round(orbit.rotation.y / (2 * Math.PI)) * 2 * Math.PI;
      var needTurn = Math.abs(yawT - yaw0) > 0.01 || Math.abs(orbT - orbit.rotation.y) > 0.01;
      var start = startCam || camFromCurrent(), hk = homeKey();
      var camOff = CAMP.some(function (p) { return Math.abs(start[p] - hk[p]) > (p === 'd' ? 0.01 : 0.02); });
      var turnT = needTurn || walkT ? 0.45 : 0;
      lead = Math.max(lead, walkT + turnT, camOff && !reduced ? 0.6 : 0, stopT ? stopT + 0.15 : 0,
                      poseActive() || layerActive() || look.w > 0.05 ? 0.35 : 0);
      if (stopT) x.tl.at(-lead + stopT * 0.55, function () { play(IDLE); });
      if (walkT) {
        var faceIn = Math.atan2(-p0.x, -p0.z);
        x.tl.at(-lead, function () { play('Walking'); });
        x.tl.tween(-lead, walkT, function (k) {
          pivot.position.copy(p0).multiplyScalar(1 - k);
          pivot.rotation.y = yaw0 + shortAngle(yaw0, faceIn) * Math.min(1, k * 4);
        }, 'l');
        x.tl.at(-lead + walkT, function () { play(IDLE); });
      }
      if (turnT) {
        var y1 = walkT ? yaw0 + shortAngle(yaw0, faceIn) : yaw0, dy = shortAngle(y1, FACING), orb0 = orbit.rotation.y;
        x.tl.tween(-lead + walkT, Math.max(0.2, lead - walkT), function (k) {
          pivot.rotation.y = y1 + dy * k;
          orbit.rotation.y = orb0 + (orbT - orb0) * k;
        }, 'io');
        x.tl.at(0, function () { pivot.rotation.y = FACING; orbit.rotation.y = 0; pivot.position.set(0, 0, 0); });
      }
      MOVE_FN[id](x);
      x.camKeys = reduced ? null : buildKeys(start, x.keys, lead);
      if (reduced) applyCam(homeKey());
      x.duration = Math.max(x.tl.end, x.camKeys ? x.camKeys[x.camKeys.length - 1].t : 0);
      x.rate = reduced ? 1.4 : 1;
      x.tl.t = -lead;
      x.started = false;
      x.resolve = resolveP;
      par.tx = par.ty = par.x = par.y = 0;
      perf = x;
      canvas.style.cursor = 'default';
      requestRender();
      return promise;
    }

    function restorePerf(x) {
      for (var i = x.saves.length - 1; i >= 0; i--) {
        var s = x.saves[i], cur = s.o[s.k];
        if (cur && cur.copy && s.v && s.v.copy) cur.copy(s.v); else s.o[s.k] = s.v;
      }
      x.restores.forEach(function (fn) { fn(); });
      x.fxs.forEach(function (obj) { if (obj.parent) obj.parent.remove(obj); disposeObj(obj); });
      fxLights.forEach(function (l) { l.intensity = 0; });
      poseReset(10);
      flashPlane.visible = false; flashPlane.material.opacity = 0;
      Object.keys(actions).forEach(function (n) { actions[n].paused = false; });
    }
    function finishPerf(cancelled) {
      var x = perf; if (!x) return;
      perf = null;
      if (!cancelled) camLive = false;
      restorePerf(x);
      if (cancelled && current && current !== actions[IDLE]) play(IDLE);
      if (!cancelled || x.started) { if (opts.onPerform) try { opts.onPerform('end', x.id); } catch (e) { console.error(e); } }
      if (x.started) sceneOnMove('end');
      canvas.style.cursor = 'grab';
      x.resolve({ id: x.id, cancelled: !!cancelled });
    }
    function cancelPerform() { if (perf) finishPerf(true); }

    function updatePerf(dt) {
      var x = perf; if (!x) return false;
      var done = x.tl.update(dt * x.rate);
      if (!x.started && x.tl.t >= 0) {
        x.started = true;
        if (opts.onPerform) try { opts.onPerform('start', x.id); } catch (e) { console.error(e); }
        sceneOnMove('start');
      }
      if (x.camKeys) { evalKeys(x.camKeys, x.tl.t, camNow); applyCam(camNow); camLive = true; }
      else applyCam(homeKey());
      if (done && x.tl.t >= x.duration) { finishPerf(false); }
      return true;
    }

    function play(name) {
      if (disposed) return false;
      if (!mixer) { pending = name; return true; }
      var next = actions[name];
      if (!next) { console.warn('HeroStage: no clip "' + name + '"'); return false; }
      if (next === current && isLoop(name)) return true;
      next.reset();
      next.setEffectiveTimeScale(name === 'Walking' ? walk.ts : 1);
      next.setEffectiveWeight(1);
      next.enabled = true;
      next.play();
      if (current && current !== next) current.crossFadeTo(next, FADE, false);
      else if (!current) next.fadeIn(FADE);
      current = next;
      requestRender();
      return true;
    }

    function setAccent(css, o) {
      accent.set(css).convertSRGBToLinear();
      rim.color.copy(accent); rim2.color.copy(accent);
      if (!o || o.ring !== false) {
        ringColor.copy(accent);
        ring.material.color.copy(ringColor); ringOuter.material.color.copy(ringColor); disc.material.color.copy(ringColor);
      }
      requestRender();
    }

    // ---------- pet: touch the bot while it idles -> it hops and a heart floats up ----------
    var tap = { x: 0, y: 0, t: 0, id: -1 };
    var hop = { t: -1, dur: 0.55 }, hearts = [];
    var heartGeo = null;
    function makeHeartGeo() {
      var sh = new THREE.Shape();
      sh.moveTo(0, -0.5);
      sh.bezierCurveTo(-0.15, -0.35, -0.55, -0.1, -0.55, 0.18);
      sh.bezierCurveTo(-0.55, 0.45, -0.18, 0.55, 0, 0.3);
      sh.bezierCurveTo(0.18, 0.55, 0.55, 0.45, 0.55, 0.18);
      sh.bezierCurveTo(0.55, -0.1, 0.15, -0.35, 0, -0.5);
      return new THREE.ShapeGeometry(sh, 12);
    }
    function tryPet(cx, cy) {
      if (perf || disposed || hop.t >= 0 || !mixer) return;
      var r = canvas.getBoundingClientRect();
      var feet = pivot.localToWorld(V3(0, 0, 0)).project(camera);
      var head = pivot.localToWorld(V3(0, H, 0)).project(camera);
      var fx = (feet.x * 0.5 + 0.5) * r.width + r.left, fy = (-feet.y * 0.5 + 0.5) * r.height + r.top;
      var hx = (head.x * 0.5 + 0.5) * r.width + r.left, hy = (-head.y * 0.5 + 0.5) * r.height + r.top;
      var hgt = Math.abs(fy - hy), halfW = Math.max(hgt * 0.32, 24);
      var mx = (fx + hx) / 2;
      if (cy < Math.min(fy, hy) - hgt * 0.05 || cy > Math.max(fy, hy) + hgt * 0.05 || Math.abs(cx - mx) > halfW) return;
      hop.t = 0;
      if (!heartGeo) heartGeo = makeHeartGeo();
      var m = new THREE.Mesh(heartGeo, new THREE.MeshBasicMaterial({ color: accent.clone(), transparent: true, opacity: 0, depthTest: false, toneMapped: false, side: THREE.DoubleSide }));
      m.renderOrder = 50; m.frustumCulled = false; m.scale.setScalar(0.0001);
      scene.add(m);
      hearts.push({ m: m, t: 0, x: (Math.random() - 0.5) * 0.12 });
      requestRender();
    }
    function updatePet(dt) {
      if (hop.t >= 0) {
        if (perf) { hop.t = -1; pivot.position.y = 0; }
        else {
          hop.t += dt;
          var u = Math.min(hop.t / hop.dur, 1);
          pivot.position.y = Math.sin(u * Math.PI) * H * 0.2;
          if (u >= 1) { hop.t = -1; pivot.position.y = 0; }
        }
      }
      for (var i = hearts.length - 1; i >= 0; i--) {
        var h = hearts[i]; h.t += dt;
        var u2 = h.t / 1.5;
        if (u2 >= 1) { scene.remove(h.m); h.m.material.dispose(); hearts.splice(i, 1); continue; }
        var base = pivot.localToWorld(V3(0, H * 1.08, 0));
        var pop = u2 < 0.18 ? THREE.MathUtils.smoothstep(u2 / 0.18, 0, 1) * 1.25 : 1.25 - 0.25 * Math.min((u2 - 0.18) / 0.15, 1);
        h.m.position.set(base.x, base.y + u2 * H * 0.35, base.z);
        h.m.position.x += h.x * Math.sin(u2 * 6);
        h.m.quaternion.copy(camera.quaternion);
        h.m.scale.setScalar(Math.max(pop, 0.0001) * H * 0.17);
        h.m.material.opacity = u2 < 0.7 ? 1 : 1 - (u2 - 0.7) / 0.3;
      }
    }

    // ---------- input ----------
    function onPointerMove(e) {
      var r = canvas.getBoundingClientRect();
      if (!reduced && !perf) {
        par.tx = ((e.clientX - r.left) / r.width * 2 - 1) * PARALLAX;
        par.ty = ((e.clientY - r.top) / r.height * 2 - 1) * PARALLAX;
      }
      if (drag.active && e.pointerId === drag.id) {
        var dx = e.clientX - drag.lastX; drag.lastX = e.clientX;
        var dRot = dx / Math.max(r.width, 1) * Math.PI * 1.6;  // a full canvas width ~ 290 deg
        orbit.rotation.y += dRot;
        var now = performance.now(), dt = Math.max((now - drag.t) / 1000, 1 / 240); drag.t = now;
        drag.vel = THREE.MathUtils.lerp(drag.vel, dRot / dt, 0.5);
      }
    }
    function onPointerDown(e) {
      tap.x = e.clientX; tap.y = e.clientY; tap.t = performance.now(); tap.id = e.pointerId;
      if (perf) return;                                         // no drag-rotate while performing
      if (e.button !== undefined && e.button !== 0) return;
      drag.active = true; drag.id = e.pointerId; drag.lastX = e.clientX; drag.vel = 0; drag.t = performance.now();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      canvas.style.cursor = 'grabbing';
    }
    function onPointerUp(e) {
      if (e.type === 'pointerup' && e.pointerId === tap.id && !perf && performance.now() - tap.t < 450 &&
          Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10) tryPet(e.clientX, e.clientY);
      tap.id = -1;
      if (!drag.active || e.pointerId !== drag.id) return;
      drag.active = false;
      if (performance.now() - drag.t > 80) drag.vel = 0;       // held still before release: no fling
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
      canvas.style.cursor = perf ? 'default' : 'grab';
    }
    function onPointerLeave() { par.tx = 0; par.ty = 0; }
    function onReduceChange(e) { reduced = e.matches; if (reduced) { par.tx = par.ty = par.x = par.y = 0; } }
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    if (reduceMQ) { reduceMQ.addEventListener ? reduceMQ.addEventListener('change', onReduceChange) : reduceMQ.addListener(onReduceChange); }

    // ---------- sizing / visibility ----------
    var container = canvas.parentElement || canvas;
    // safe area: css px kept clear at the top / bottom of the canvas for page HUD (readouts, captions).
    // The camera frames the robot inside the band between them (projection view offset), so every
    // shot, close-ups included, keeps the same clearance; the canvas still draws edge to edge.
    function safeBand(w, h) {
      var sa = opts.safeArea, t = 0, b = 0;
      if (typeof sa === 'function') { try { sa = sa(w, h); } catch (e) { sa = null; } }
      if (sa) { t = Math.max(0, +sa.top || 0); b = Math.max(0, +sa.bottom || 0); }
      if (t + b > h * 0.4) { var s = h * 0.4 / (t + b); t *= s; b *= s; }   // never squeeze the robot to nothing
      return { t: t, b: b };
    }
    function resize() {
      var w = Math.max(container.clientWidth, 1), h = Math.max(container.clientHeight, 1);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, true);
      var sb = safeBand(w, h), he = h - sb.t - sb.b;
      safeOn = sb.t + sb.b > 0;
      canvasAspect = w / h;                // "narrow" is about the canvas shape, not the framing band
      var fr = null;
      if (opts.frameRect) { try { fr = typeof opts.frameRect === 'function' ? opts.frameRect(w, h) : opts.frameRect; } catch (e) { fr = null; } }
      if (fr && fr.w > 8 && fr.h > 8) {
        // full-bleed: the virtual viewport is the frame rect; the canvas is a window around it
        rectOn = true;
        camera.aspect = fr.w / fr.h;
        camera.setViewOffset(fr.w, fr.h, -(fr.x || 0), -(fr.y || 0), w, h);
      } else {
        rectOn = false;
        camera.aspect = w / he;
        if (sb.t || sb.b) camera.setViewOffset(w, he, 0, -sb.t, w, h); else camera.clearViewOffset();
      }
      camera.updateProjectionMatrix();
      frame();
      requestRender();
    }
    var ro = window.ResizeObserver ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(container); else window.addEventListener('resize', resize);
    var io = window.IntersectionObserver ? new IntersectionObserver(function (entries) {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) requestRender();
    }, { threshold: 0 }) : null;
    if (io) io.observe(canvas);
    function onVis() { if (!document.hidden) requestRender(); }
    document.addEventListener('visibilitychange', onVis);
    resize();

    // ---------- loop ----------
    var sph = new THREE.Spherical(), off = new THREE.Vector3();
    function tick() {
      rafId = 0;
      if (disposed || !visible || document.hidden || frozen) { clock.getDelta(); return; }  // paused; resumes via requestRender
      advance(Math.min(clock.getDelta(), 1 / 20));
      requestRender();
    }
    var camOverride = null;                // test hook: [px,py,pz, lx,ly,lz] in character space
    var poseHold = {};                     // test hook: bone -> [x, y, z] held offsets
    var frozen = false;                    // test hook: freeze the RAF loop and step time manually
    function advance(dt, noRender) {
      if (!perf) camLive = false;
      if (mixer) { poseUnapply(); layerUpdate(dt); mixer.update(dt); }
      motion.update(dt);
      updateFolds(dt);
      var performing = updatePerf(dt);
      updatePet(dt);
      if (!performing) { poseReset(); layerReset(); updateIdle(dt); }
      for (var hn in poseHold) poseSet(hn, poseHold[hn][0], poseHold[hn][1], poseHold[hn][2], 30);   // test hook
      syncTread();
      updateLook(dt, !performing && !idleSuspended);
      if (mixer) poseApply(dt);
      if (!performing && idleState.name && IDLE_FN[idleState.name].late) IDLE_FN[idleState.name].late(W, idleState.st);
      updateScenes(dt);
      applyFloor();
      updateSkinFx(dt);
      updateRim(dt);

      if (!performing) {
        // drag inertia with damping
        if (!drag.active && Math.abs(drag.vel) > 1e-3) {
          orbit.rotation.y += drag.vel * dt;
          drag.vel *= Math.exp(-4.5 * dt);
        }
        // parallax: orbit camera a few degrees around the look target, damped
        var k = 1 - Math.exp(-6 * dt);
        par.x += (par.tx - par.x) * k; par.y += (par.ty - par.y) * k;
        off.copy(camBase).sub(target);
        sph.setFromVector3(off);
        sph.theta -= par.x;
        sph.phi = THREE.MathUtils.clamp(sph.phi - par.y, 0.2, Math.PI - 0.2);
        camera.position.copy(target).add(off.setFromSpherical(sph));
        camera.up.set(0, 1, 0);
        camera.lookAt(target);
      }

      if (camOverride) {                                           // test hook: fixed camera (character space)
        camera.position.copy(pivot.localToWorld(V3(camOverride[0], camOverride[1], camOverride[2])));
        camera.up.set(0, 1, 0); camera.lookAt(pivot.localToWorld(V3(camOverride[3], camOverride[4], camOverride[5])));
      }
      if (!noRender) renderFrame();
    }
    // two passes: the environment (stage lights off), then the character + floor ring + effects
    // (scene roots hidden, so scene lights never touch the robot and stage rims never wash the set)
    var CHAR_LIGHTS = null;
    function renderFrame() {
      if (!CHAR_LIGHTS) CHAR_LIGHTS = [hemi, key, fill, rim, rim2].concat(fxLights);
      var roots = sceneSys.live.map(function (i) { return i.root; });
      if (!roots.length) { renderer.autoClear = true; renderer.render(scene, camera); return; }
      var keep = CHAR_LIGHTS.map(function (l) { return l.intensity; }), fv = flashPlane.visible, bg = scene.background;
      renderer.autoClear = false;
      renderer.clear(true, true, true);
      orbit.visible = false; ground.visible = false; flashPlane.visible = false;
      CHAR_LIGHTS.forEach(function (l) { l.intensity = 0; });
      renderer.render(scene, camera);
      orbit.visible = true; ground.visible = true; flashPlane.visible = fv;
      CHAR_LIGHTS.forEach(function (l, i) { l.intensity = keep[i]; });
      roots.forEach(function (r) { r.userData.vis = r.visible; r.visible = false; });
      scene.background = null;
      renderer.render(scene, camera);
      scene.background = bg;
      roots.forEach(function (r) { r.visible = r.userData.vis; });
      renderer.autoClear = true;
    }
    function requestRender() { if (!rafId && !disposed) rafId = requestAnimationFrame(tick); }

    function dispose() {
      if (disposed) return;
      if (canvas.__heroStage === api) canvas.__heroStage = null;
      cancelPerform();
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointermove', onWinPointer);
      window.removeEventListener('pointerdown', onWinPointer);
      document.removeEventListener('pointerout', onWinLeave);
      if (reduceMQ) { reduceMQ.removeEventListener ? reduceMQ.removeEventListener('change', onReduceChange) : reduceMQ.removeListener(onReduceChange); }
      if (mixer) { mixer.stopAllAction(); mixer.uncacheRoot(mixer.getRoot()); }
      disposeScenes();
      var li = LIVE.indexOf(api); if (li !== -1) LIVE.splice(li, 1);
      disposeObj(scene);
      bgTex.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    }

    // roster portrait: head-and-shoulders, 3/4 view, current outfit, transparent background
    function portrait(o) {
      o = o || {};
      var size = o.size || 512, keepSize = renderer.getSize(new THREE.Vector2()), keepPR = renderer.getPixelRatio();
      var keepAsp = camera.aspect, keepView = camera.view ? Object.assign({}, camera.view) : null, keepFov = camera.fov;
      var keepPos = camera.position.clone(), keepQ = camera.quaternion.clone(), bg = scene.background, fogOn = scene.fog;
      var rootsVis = sceneSys.live.map(function (i) { var v = i.root.visible; i.root.visible = false; return v; });
      var gv = ground.visible;
      ground.visible = false; scene.background = null; scene.fog = null;
      renderer.setPixelRatio(1); renderer.setSize(size, size, false);
      camera.clearViewOffset(); camera.aspect = 1; camera.fov = o.fov || 22; camera.updateProjectionMatrix();
      var az = (o.az != null ? o.az : 32) * DEG, el = o.el != null ? o.el : 1.75, dist = o.dist || 4.9, look = V3(0, o.lookY || 1.42, 0);
      var cp = V3(Math.sin(az) * dist, el, Math.cos(az) * dist);
      camera.position.copy(pivot.localToWorld(cp)); camera.up.set(0, 1, 0); camera.lookAt(pivot.localToWorld(look));
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = true;
      renderer.render(scene, camera);
      var url = canvas.toDataURL('image/png');
      scene.background = bg; scene.fog = fogOn; ground.visible = gv;
      sceneSys.live.forEach(function (i, k) { i.root.visible = rootsVis[k]; });
      camera.position.copy(keepPos); camera.quaternion.copy(keepQ); camera.fov = keepFov;
      renderer.setPixelRatio(keepPR); renderer.setSize(keepSize.x, keepSize.y, false);
      camera.aspect = keepAsp; if (keepView && keepView.enabled) camera.setViewOffset(keepView.fullWidth, keepView.fullHeight, keepView.offsetX, keepView.offsetY, keepView.width, keepView.height);
      camera.updateProjectionMatrix();
      return url;
    }

    var api = {
      ready: ready,
      play: function (name) { cancelPerform(); leaveIdle(); idleSuspended = name !== IDLE && name !== 'Walking'; return play(name); },
      setAccent: setAccent,
      setLookAt: function (on) { look.on = !!on; requestRender(); },
      equip: equip,
      perform: function (id) { return perform(id); },
      get performing() { return !!perf; },
      get skin() { return skinId; },
      get scene() { return sceneSys.cur ? sceneSys.cur.id : null; },
      reframe: function () { resize(); },
      dispose: dispose,
      get clips() { return clipNames.slice(); },
      get current() { return current ? current.getClip().name : null; },
      // exposed for debugging / tests
      _three: { renderer: renderer, scene: scene, camera: camera, pivot: pivot, get mixer() { return mixer; }, actions: actions, rig: rig,
                get perf() { return perf; }, get camBase() { return camBase; },
                freeze: function (on) { frozen = !!on; if (!on) { clock.getDelta(); requestRender(); } },
                step: function (dt, n, fast) { for (var i = 0; i < (n || 1); i++) advance(dt, fast === 'all' || (fast && i < (n || 1) - 1)); },
                orbit: orbit, walk: walk, run: run, tread: tread, floor: floor, scenes: sceneSys, portrait: portrait, poses: poseB, poseHold: poseHold, layers: layers, motion: motion,
                look: look, set camOverride(v) { camOverride = v; }, get idle() { return idleState.name; } }
    };
    canvas.__heroStage = api;
    LIVE.push(api);
    return api;
  }

  // ---------------------------------------------------------------------------
  // Scene registry (see SCENE_API.md) + roster table
  // ---------------------------------------------------------------------------
  function registerScene(id, def) {
    if (!id || !def) return;
    SCENES[id] = def;
    for (var k in SKIN_SCENE) if (SKIN_SCENE[k] === id) delete SKIN_SCENE[k];
    (def.skins || []).forEach(function (sk) { SKIN_SCENE[ALIASES[sk] || sk] = id; });
  }
  var CHARACTERS = {
    base:          { callsign: 'Jawed',     role: 'RUN',   project: 'Day job at BU Law Academic Media Services' },
    bulk:          { callsign: 'Registrar', role: 'RUN',   project: 'Blackboard bulk course setup' },
    bbtour:        { callsign: 'Guide',     role: 'RUN',   project: 'Blackboard onboarding (tour + bulk users)' },
    a11y:          { callsign: 'Contrast',  role: 'RUN',   project: 'PowerPoint accessibility checker' },
    toastique:     { callsign: 'Pantry',    role: 'RUN',   project: 'Toastique inventory concept' },
    community:     { callsign: 'Neighbor',  role: 'BUILD', project: 'Community Resources App' },
    clearlyenergy: { callsign: 'Sketch',    role: 'MAKE',  project: 'ClearlyEnergy web mockups' },
    qesst:         { callsign: 'Solstice',  role: 'MAKE',  project: 'QESST youth STEM media' },
    pinkytoe:      { callsign: 'Courier',   role: 'MAKE',  project: 'The Pinky Toe, powered by PISCOC' },
    scraper:       { callsign: 'Crawler',   role: 'BUILD', project: 'Course Scraper' },
    homelab:       { callsign: 'Rackmind',  role: 'BUILD', project: 'HomeLab app + home server' },
    flipper:       { callsign: 'Waveform',  role: 'BUILD', project: 'Flipper Now Playing' },
    renoscan:      { callsign: 'Surveyor',  role: 'BUILD', project: 'RenoScan (LiDAR room scanner)' }
  };
  window.HeroStage = { mount: mount, skins: SKINS, moves: MOVES, idles: IDLES, characters: CHARACTERS, aliases: ALIASES,
                       scenes: SCENES, sceneOf: SKIN_SCENE, registerScene: registerScene };
})();
