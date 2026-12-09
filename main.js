/* jaweenur.com: main script.
 *
 * Part 1, the view layer (about 150 lines, no dependencies).
 * The markup lives in <template id="app-view"> in index.html. It uses:
 *   {{path.to.value}}            text or attribute value from App.renderVals()
 *   onClick="{{handler}}"        event handlers (any on* attribute)
 *   <sc-if value="{{flag}}">     render the children only when flag is truthy
 *   <sc-for list="{{items}}" as="item">   repeat the children for each item
 * Every state change re-renders into a light virtual tree and patches only what changed,
 * so DOM nodes (like the 3D canvas) keep their identity between renders.
 *
 * Part 2, the app (class App below): state, the 3D stage, the roster, drawer and panels.
 */
(function () {
  'use strict';

  var HOLE = /\{\{\s*([\w.$]+)\s*\}\}/g;
  var ONLY_HOLE = /^\s*\{\{\s*([\w.$]+)\s*\}\}\s*$/;

  function lookup(scope, path) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, scope);
  }
  function interp(str, scope) {
    var m = str.match(ONLY_HOLE);
    if (m) return lookup(scope, m[1]);
    return str.replace(HOLE, function (_, p) { var v = lookup(scope, p); return v == null ? '' : String(v); });
  }

  // ---------- template -> virtual tree ----------
  function build(node, scope, out) {
    if (node.nodeType === 3) { out.push({ t: '#text', v: interp(node.nodeValue, scope) }); return; }
    if (node.nodeType !== 1) return;
    var tag = node.localName;
    if (tag === 'sc-for') {
      var list = interp(node.getAttribute('list'), scope) || [], as = node.getAttribute('as');
      list.forEach(function (item) {
        var s = Object.create(scope); s[as] = item;
        node.childNodes.forEach(function (c) { build(c, s, out); });
      });
      return;
    }
    if (tag === 'sc-if') {
      // kept as a display:contents wrapper so sibling positions stay stable between renders
      var kids = [];
      if (interp(node.getAttribute('value'), scope)) node.childNodes.forEach(function (c) { build(c, scope, kids); });
      out.push({ t: 'sc-if', ns: null, attrs: {}, on: {}, kids: kids });
      return;
    }
    var v = { t: tag, ns: node.namespaceURI, attrs: {}, on: {}, kids: [] };
    for (var i = 0; i < node.attributes.length; i++) {
      var a = node.attributes[i];
      if (a.name.indexOf('hint-') === 0) continue;                       // authoring hints, not markup
      if (/^on/i.test(a.name)) {
        var fn = interp(a.value, scope);
        if (typeof fn === 'function') v.on[a.name.slice(2).toLowerCase()] = fn;
        continue;
      }
      var val = a.value.indexOf('{{') >= 0 ? interp(a.value, scope) : a.value;
      if (val === false || val == null) continue;
      v.attrs[a.name] = val === true ? '' : String(val);
    }
    var src = (tag === 'template' && node.content) ? node.content.childNodes : node.childNodes;
    src.forEach(function (c) { build(c, scope, v.kids); });
    out.push(v);
  }

  // ---------- virtual tree -> DOM ----------
  var XHTML = 'http://www.w3.org/1999/xhtml';
  function mount(v) {
    if (v.t === '#text') { v.el = document.createTextNode(v.v); return v.el; }
    var el = v.ns && v.ns !== XHTML ? document.createElementNS(v.ns, v.t) : document.createElement(v.t);
    for (var k in v.attrs) el.setAttribute(k, v.attrs[k]);
    bindEvents(el, v.on);
    v.kids.forEach(function (c) { el.appendChild(mount(c)); });
    v.el = el;
    return el;
  }
  function bindEvents(el, on) {
    if (!el.__bound) el.__bound = {};
    for (var type in on) {
      if (!el.__bound[type]) {
        el.__bound[type] = true;
        (function (t) { el.addEventListener(t, function (e) { var f = el.__h && el.__h[t]; if (f) f(e); }); })(type);
      }
    }
    el.__h = on;
  }
  function patch(o, n) {
    if (o.t !== n.t || o.ns !== n.ns) { var el = mount(n); o.el.parentNode.replaceChild(el, o.el); return; }
    n.el = o.el;
    if (n.t === '#text') { if (o.v !== n.v) n.el.nodeValue = n.v; return; }
    var k;
    for (k in n.attrs) if (o.attrs[k] !== n.attrs[k]) n.el.setAttribute(k, n.attrs[k]);
    for (k in o.attrs) if (!(k in n.attrs)) n.el.removeAttribute(k);
    bindEvents(n.el, n.on);
    var i, m = Math.min(o.kids.length, n.kids.length);
    for (i = 0; i < m; i++) patch(o.kids[i], n.kids[i]);
    for (i = m; i < n.kids.length; i++) n.el.appendChild(mount(n.kids[i]));
    for (i = m; i < o.kids.length; i++) { var x = o.kids[i].el; if (x && x.parentNode) x.parentNode.removeChild(x); }
  }

  // ---------- component base ----------
  class View {
    constructor(props) { this.props = props || {}; this.state = {}; this.__q = []; this.__sched = false; }
    setState(p) {
      this.__q.push(p);
      if (this.__sched) return;
      this.__sched = true;
      Promise.resolve().then(() => this.__flush());
    }
    __flush() {
      this.__sched = false;
      if (this.__dead) return;
      var prev = this.state, next = Object.assign({}, prev), c = this;
      this.__q.splice(0).forEach(function (p) { Object.assign(next, typeof p === 'function' ? p(next, c.props) : p); });
      this.state = next;
      this.__commit();
      if (this.componentDidUpdate) this.componentDidUpdate(this.props, prev);
    }
    __commit() {
      var kids = [], vals = this.renderVals();
      this.__tpl.content.childNodes.forEach(function (n) { build(n, vals, kids); });
      var nv = { t: 'div', ns: XHTML, attrs: {}, on: {}, kids: kids, el: this.__root };
      if (!this.__v) { kids.forEach(function (k) { nv.el.appendChild(mount(k)); }); }
      else {
        var o = this.__v, i, m = Math.min(o.kids.length, kids.length);
        for (i = 0; i < m; i++) patch(o.kids[i], kids[i]);
        for (i = m; i < kids.length; i++) nv.el.appendChild(mount(kids[i]));
        for (i = m; i < o.kids.length; i++) { var x = o.kids[i].el; if (x && x.parentNode) x.parentNode.removeChild(x); }
      }
      this.__v = nv;
    }
    static start(Cls) {
      var go = function () {
        var app = new Cls({});
        app.__tpl = document.getElementById('app-view');
        app.__root = document.getElementById('app');
        app.__commit();
        if (app.componentDidMount) app.componentDidMount();
        window.addEventListener('pagehide', function (e) {
          if (e.persisted) return;                                  // kept for back/forward cache
          app.__dead = true;
          if (app.componentWillUnmount) app.componentWillUnmount();
        });
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
    }
  }
  window.View = View;
})();

/* Scene loading: only the home desert ships with the page. Each project's 3D set loads the
 * first time that project is picked, and the rest are fetched quietly once the page is idle.
 * The stage picks a scene up on its own as soon as its script registers. */
var SCENE_SCRIPTS = {
  'pinkytoe': 'js/scenes/rooftop.js',
  'bulk': 'js/scenes/mailroom.js',
  'clearlyenergy': 'js/scenes/studio.js',
  'qesst': 'js/scenes/solarfield.js',
  'scraper': 'js/scenes/archive.js',
  'homelab': 'js/scenes/serverroom.js',
  'flipper': 'js/scenes/listening.js',
  'renoscan': 'js/scenes/reno.js',
  'toastique': 'js/scenes/stockroom.js',
  'community': 'js/scenes/noticeboard.js'
};
var sceneRequested = {};
function loadSceneFor(skin) {
  var src = SCENE_SCRIPTS[skin];
  if (!src || sceneRequested[src]) return;
  sceneRequested[src] = true;
  var s = document.createElement('script');
  s.src = src; s.async = true;
  document.head.appendChild(s);
}
window.addEventListener('load', function () {
  var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 1500); };
  setTimeout(function () {
    Object.keys(SCENE_SCRIPTS).forEach(function (skin, i) { setTimeout(function () { idle(function () { loadSceneFor(skin); }); }, i * 400); });
  }, 4000);
});

class App extends View {
  componentDidMount() {
    this.tries = 0; this.lastScreen = this.screenOf(); this.bootStage();
    // now playing: the Spotify badge's JSON mode, refreshed every minute while the tab is visible
    this.loadNP = () => {
      if (document.hidden) return;
      fetch('https://spotify-badge-two-rouge.vercel.app/api/spotify?format=json')
        .then(r => r.ok ? r.json() : null)
        .then(d => { if (d && d.track) this.setState({ np: d }); })
        .catch(() => {});
    };
    this.loadNP();
    this.npTimer = setInterval(this.loadNP, 60000);
    document.addEventListener('visibilitychange', this.loadNP);
    // phones: keep the focused chat field in view when the on-screen keyboard opens
    this.onChatFocus = () => {
      const el = document.activeElement;
      if (el && el.classList && el.classList.contains('chat-input')) setTimeout(() => { if (document.activeElement === el) el.scrollIntoView({ block: 'nearest' }); }, 320);
    };
    document.addEventListener('focusin', this.onChatFocus);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', this.onChatFocus);
  }
  componentWillUnmount() {
    this.disposeBot();
    clearInterval(this.npTimer);
    document.removeEventListener('visibilitychange', this.loadNP);
    document.removeEventListener('focusin', this.onChatFocus);
    if (window.visualViewport) window.visualViewport.removeEventListener('resize', this.onChatFocus);
    clearTimeout(this.stageTimer); clearTimeout(this.reframeTimer); clearTimeout(this.copyTimer); this.clearFx && this.clearFx(); this.clearCaptions && this.clearCaptions(); if (this.stage) { try { this.stage.dispose(); } catch (e) {} } }
  componentDidUpdate() {
    // Contact panel: the mini mail bot lives only while the panel is open (mounted after its DOM exists)
    const contactOpen = this.screenOf() === 'home' && !!this.state && this.state.panel === 'contact';
    // the mail bot only appears once the visitor clicks Email me; closing the panel puts it away again
    if (!contactOpen && this.state && this.state.chatOn) this.setState({ chatOn: false });
    const botWanted = contactOpen && !!(this.state && this.state.chatOn);
    if (botWanted && !this.botTried) this.mountBot();
    else if (!botWanted && this.botTried) this.disposeBot();
    if (botWanted) { this.syncFields(); this.pushNotes(); }
    const drawer = !!(this.state && this.state.drawer);
    // the frame rect moves with the screen (home or select), the drawer and the menu panel: re-read it
    const layout = this.layoutKey();
    if (this.stage && this.stage.reframe && layout !== this.lastLayout) {
      this.lastLayout = layout; this.lastDrawer = drawer; clearTimeout(this.reframeTimer);
      requestAnimationFrame(() => this.stage && this.stage.reframe());
      this.reframeTimer = setTimeout(() => this.stage && this.stage.reframe(), 450);
    }
    // Play: entering the select screen plays the equipped character's move, like a hero intro
    const screen = this.screenOf(), entered = screen === 'select' && this.lastScreen !== 'select';
    this.lastScreen = screen;
    const cur = (this.state && this.state.sel) || 'base';
    if (entered && this.stage && this.equippedId === cur && !this.stage.performing) this.stage.perform(cur);
    if (!this.stage || this.equippedId === cur) return;
    this.equippedId = cur;
    this.clearCaptions();
    if (this.state && this.state.caption) this.setState({ caption: '' });
    loadSceneFor(cur); this.stage.equip(cur); this.tint(cur);
  }
  tint(id) { const S = window.HeroStage && window.HeroStage.skins; if (this.stage && S && S[id] && S[id].accent) this.stage.setAccent(S[id].accent, { ring: false }); }
  clearCaptions() { (this.capTimers || []).forEach((t) => clearTimeout(t)); this.capTimers = []; }
  onPerform(phase, id) {
    this.clearCaptions();
    if (phase !== 'start') { this.capTimers.push(setTimeout(() => this.setState({ caption: '' }), 600)); return; }
    const M = window.HeroStage && window.HeroStage.moves, beats = (M && M[id] && M[id].beats) || [];
    beats.forEach((b) => this.capTimers.push(setTimeout(() => this.setState({ caption: b.caption }), Math.round(b.t * 1000))));
  }
  bootStage() {
    if (!window.THREE || !window.THREE.GLTFLoader || !window.HeroStage) { if (this.tries++ < 80) this.stageTimer = setTimeout(() => this.bootStage(), 100); return; }
    const canvas = document.querySelector('[data-hero-stage]'); if (!canvas || this.stage) return;
    const id = (this.state && this.state.sel) || 'base';
    this.stage = window.HeroStage.mount(canvas, 'assets/models/RobotExpressive.glb', {
      skin: id,
      onPerform: (phase, sid) => this.onPerform(phase, sid),
      safeArea: () => this.safeArea(canvas),
      frameRect: () => this.frameRect()
    });
    this.equippedId = id;
    this.lastLayout = this.layoutKey();
    this.tint(id);
    // on the home screen the character idles behind the menu; the move waits for Play
    if (this.stage.ready) this.stage.ready.then(() => { if (this.stage && !this.stage.performing && this.screenOf() === 'select') this.stage.perform(id); }).catch(() => {});
  }
  screenOf() { return this.state && this.state.screen === 'select' ? 'select' : 'home'; }
  layoutKey() { const st = this.state || {}; return this.screenOf() + (st.drawer ? ':drawer' : '') + (st.panel ? ':panel' : ''); }
  // the band the robot is framed in: below the top readouts, above the caption line
  safeArea(canvas) {
    const stage = canvas.closest('.stage'), ro = stage && stage.querySelector('.readout');
    if (!ro) return { top: 0, bottom: 0 };
    const top = ro.offsetTop + ro.offsetHeight + 8;
    return { top: top, bottom: Math.round(top * 0.35) };
  }
  projects() {
    return [
      {
        id: 'base', callsign: 'Jawed', role: 'run', context: 'BU Law Academic Media Services', portrait: 'assets/portraits/base.webp', mono: 'JN', title: 'Jawed, default', year: 'The day job',
        move: 'Mic check',
        outfit: 'Headset mic',
        blurb: 'The everyday kit at BU Law: courses, classrooms and the people who keep them running.',
        builtLabel: 'Runs on', built: 'Blackboard, LTI, lecture capture',
        shot: '', pixel: false, shotAlt: '', pending: '', noShotButton: true,
        abilities: [
          { key: 'Q', name: 'Course builds', text: 'Sets up Blackboard courses and the LTI tools inside them.' },
          { key: 'E', name: 'Lecture capture', text: 'Records and edits lectures for the school.' },
          { key: 'F', name: 'Crew lead', text: 'Runs a student tech team across classrooms and courtrooms.' }
        ]
      },
      {
        id: 'scraper', callsign: 'Crawler', role: 'build', portrait: 'assets/portraits/scraper.webp', mono: 'CS', title: 'Course Scraper', year: '2026',
        move: 'Scan the page',
        outfit: 'Glasses + clipboard',
        blurb: 'Paste a link to a public course listing and get one clean spreadsheet: a small Mac app, polite on purpose.',
        built: 'macOS, CSV, JSON',
        code: 'https://github.com/jawednur/course-scraper',
        shot: 'assets/shots/scraper.jpg', pixel: false,
        shotAlt: 'Course Scraper, the Mac app, with a course listing link pasted in',
        abilities: [
          { key: 'Q', name: 'Paste a link', text: 'Point it at any public course listing.' },
          { key: 'E', name: 'Polite crawl', text: 'Honors robots.txt and sends one request every 2.5 seconds.' },
          { key: 'F', name: 'One spreadsheet', text: 'Every course lands in one clean file, as CSV or JSON.' }
        ]
      },
      {
        id: 'homelab', callsign: 'Rackmind', role: 'build', portrait: 'assets/portraits/homelab.webp', mono: 'HL', title: 'HomeLab app', year: '2026',
        move: 'Boot the rack',
        outfit: 'Headphones + server pack',
        blurb: 'An iPhone app that watches every service on his Linux server over Tailscale.',
        built: 'Xcode, Docker, Tailscale',
        shot: 'assets/shots/homelab.jpg', pixel: false,
        shotAlt: 'HomeLab on iPhone, listing the services running on the home server',
        abilities: [
          { key: 'Q', name: 'Every service', text: 'AdGuard, Uptime Kuma, n8n and the reMarkable cloud in one place.' },
          { key: 'E', name: 'Over Tailscale', text: 'Reaches the server privately, from anywhere.' },
          { key: 'F', name: 'Updates and memory', text: 'Shows what needs updating and how much memory is in use.' }
        ]
      },
      {
        id: 'flipper', callsign: 'Waveform', role: 'build', portrait: 'assets/portraits/flipper.webp', mono: 'FN', title: 'Flipper Now Playing', year: '2026',
        move: 'Drop the track',
        outfit: 'Handheld gadget + antenna',
        blurb: 'Reverse-engineered the Flipper Zero app’s Bluetooth protocol, then built the iPhone and Mac companions that send it the current song.',
        built: 'Swift, Bluetooth LE, Flipper Zero',
        code: 'https://github.com/jawednur/flipper-now-playing-ios',
        shot: 'assets/shots/flipper-screen.png', pixel: true,
        shotAlt: 'The Flipper Zero screen showing the song playing on the phone, in pixel art',
        abilities: [
          { key: 'Q', name: 'Protocol decoded', text: 'Worked out how the Flipper app talks over Bluetooth.' },
          { key: 'E', name: 'Two companions', text: 'One app for iPhone, one for Mac.' },
          { key: 'F', name: 'Now playing', text: 'Sends the current song to the Flipper’s screen.' }
        ]
      },
      {
        id: 'bulk', callsign: 'Registrar', role: 'run', portrait: 'assets/portraits/bulk.webp', mono: 'BC', title: 'Bulk course setup', year: '2026',
        move: 'Sort the semester',
        outfit: 'Staff lanyard + course folders',
        blurb: 'A four-step tool for loading a semester of courses into Blackboard from a spreadsheet.',
        built: 'Google Apps Script, Blackboard',
        shot: 'assets/shots/bulk-editor.jpg', pixel: false,
        shotAlt: 'The bulk course setup tool on its header matching step',
        abilities: [
          { key: '1', name: 'Pick the term', text: 'Choose the semester the courses belong to.' },
          { key: '2', name: 'Match headers', text: 'Line up the spreadsheet columns with Blackboard fields.' },
          { key: '3', name: 'Paste, check, submit', text: 'Paste the rows, review them, then send them in.' }
        ]
      },
      {
        id: 'clearlyenergy', callsign: 'Sketch', role: 'make', portrait: 'assets/portraits/clearlyenergy.webp', mono: 'CE', title: 'ClearlyEnergy website', year: '2024',
        move: 'Sketch the site',
        outfit: 'Stylus + drawing tablet + cap',
        blurb: 'A remote web design internship, designing page mockups for the company’s website.',
        built: 'Figma, Photoshop, Illustrator',
        shot: '', pixel: false, shotAlt: '', pending: 'Mockups coming soon',
        abilities: [
          { key: 'Q', name: 'Page mockups', text: 'Designed pages for the company’s site.' },
          { key: 'E', name: 'Remote', text: 'Worked with the team from a distance, start to finish.' }
        ]
      },
      {
        id: 'qesst', callsign: 'Solstice', role: 'make', portrait: 'assets/portraits/qesst.webp', mono: 'QS', title: 'QESST STEM media', year: '2017 to 2021',
        move: 'Catch the light',
        outfit: 'Camera + solar pack',
        blurb: 'Summers with ASU’s solar research center, mentoring middle schoolers and making the media that brought them in.',
        built: 'Premiere Pro, video',
        shot: '', pixel: false, shotAlt: '', pending: 'Video stills coming soon',
        abilities: [
          { key: 'Q', name: 'Mentoring', text: 'Worked alongside middle schoolers through the summer program.' },
          { key: 'E', name: 'Outreach video', text: 'Made the media that brought new students in.' }
        ]
      },
      {
        id: 'renoscan', callsign: 'Surveyor', role: 'build', portrait: 'assets/portraits/renoscan.webp', mono: 'RS', title: 'RenoScan', year: '2026',
        move: 'Measure the room',
        outfit: 'Hard hat + LiDAR scanner',
        blurb: 'An iPhone app that scans a room with LiDAR and turns it into a dimensioned floor plan, wall and floor areas, and paint and flooring estimates, exported as PDF, CSV or 3D.',
        built: 'Swift, RoomPlan, ARKit, LiDAR',
        shot: 'assets/shots/renoscan-icon.png', shotKind: 'icon', pixel: false,
        shotAlt: 'The RenoScan app icon', shotCaption: 'RenoScan, the app icon',
        abilities: [
          { key: 'Q', name: 'Room scan', text: 'Captures walls, doors and windows as exact geometry.' },
          { key: 'E', name: 'Tape measure', text: 'Measures distance, paths, area and height in AR.' },
          { key: 'F', name: 'Material estimates', text: 'Works out paint, flooring, drywall and baseboard.' }
        ]
      },
      {
        id: 'a11y', callsign: 'Contrast', role: 'run', portrait: 'assets/portraits/a11y.webp', mono: 'AC', title: 'A11y Checker', year: '2026',
        move: 'Fix the deck',
        outfit: 'Contrast lens + checklist',
        blurb: 'A PowerPoint add-in that scans a deck for eight kinds of accessibility problems, like missing alt text, missing titles and low contrast, and offers one-click fixes where it can.',
        built: 'Office Add-ins, JavaScript, WCAG 2.1',
        code: 'https://github.com/jawednur/how-to-tag-a-pdf', codeLabel: 'See my PDF tagging guide on GitHub',
        shot: '', pixel: false, shotAlt: '', pending: 'Screenshots coming soon',
        abilities: [
          { key: 'Q', name: 'Find the issues', text: 'Eight checks, grouped by slide.' },
          { key: 'E', name: 'Jump to it', text: 'Clicking an issue selects its slide and shape.' },
          { key: 'F', name: 'One-click fixes', text: 'Fixes what the API allows; the rest get a how-to.' }
        ]
      },
      {
        id: 'pinkytoe', callsign: 'Courier', role: 'make', portrait: 'assets/portraits/pinkytoe.webp', mono: 'PT', title: 'The Pinky Toe, powered by PISCOC', railTitle: 'The Pinky Toe + PISCOC', year: '',
        move: 'Send the issue',
        outfit: 'Signal dish + pink kicks',
        blurb: 'A feminist humor publication’s website and the CMS behind it. The site is React and Express on Railway, fed from Airtable; PISCOC publishes its articles and runs the team across Discord, Airtable, Instagram and an image host.',
        built: 'React, Express, Airtable, PostgreSQL, Railway',
        site: 'https://www.pinkytoepaper.com', siteLabel: 'Visit The Pinky Toe',
        code: 'https://github.com/pinkytoedev/PinkyToeWebsite', codeLabel: 'Website code on GitHub',
        code2: 'https://github.com/pinkytoedev/PISCOC1', code2Label: 'PISCOC code on GitHub',
        shot: 'assets/shots/pinkytoe-wordmark.png', shotBg: 'assets/shots/pinkytoe-bg.jpg', shotKind: 'mark', pixel: false,
        gallery: [
          { src: 'assets/mockups/PinkyToe_1_Home.jpg', caption: 'The Pinky Toe: the home page, with the hand-drawn brand and story cards' },
          { src: 'assets/mockups/PinkyToe_2_Articles.jpg', caption: 'The Pinky Toe: the searchable article archive' },
          { src: 'assets/mockups/PISCOC_1_Dashboard.jpg', caption: 'PISCOC: the editorial dashboard (private data blurred)' },
          { src: 'assets/mockups/PISCOC_2_Articles.jpg', caption: 'PISCOC: article management, synced with Airtable' },
          { src: 'assets/mockups/PISCOC_3_Planner.jpg', caption: 'PISCOC: the article planner calendar' },
          { src: 'assets/mockups/PISCOC_4_Quotes.jpg', caption: 'PISCOC: carousel quotes that drive the live site' },
          { src: 'assets/mockups/PISCOC_5_Airtable.jpg', caption: 'PISCOC: the Airtable integration (keys blurred)' }
        ],
        shotAlt: 'The Pinky Toe wordmark', shotCaption: 'The Pinky Toe, the wordmark',
        abilities: [
          { key: 'Q', name: 'Write once', text: 'Articles are written in PISCOC and flow to the site.' },
          { key: 'E', name: 'Every channel', text: 'Posts to Discord and Instagram and runs the team, with role-based sign-in.' },
          { key: 'F', name: 'Stays up', text: 'Cached content when Airtable is slow; a health check on every service.' }
        ]
      },
      {
        id: 'bbtour', callsign: 'Guide', role: 'run', portrait: 'assets/portraits/bbtour.webp', mono: 'BT', title: 'Blackboard onboarding', year: '',
        move: 'Give the tour',
        outfit: 'Tour flag + guide cap',
        blurb: 'An interactive guided tour of Blackboard for new faculty, plus a Google Apps Script tool that processes user lists in bulk for the law school.',
        built: 'React, Google Apps Script, Blackboard',
        code: 'https://github.com/jawednur/bulk-user-processor', codeLabel: 'View the bulk user tool on GitHub',
        shot: '', pixel: false, shotAlt: '', pending: 'Screenshots coming soon',
        abilities: [
          { key: 'Q', name: 'Guided tour', text: 'A step-by-step walkthrough of Blackboard.' },
          { key: 'E', name: 'Bulk users', text: 'Processes a whole term’s user list at once.' },
          { key: 'F', name: 'Built for faculty', text: 'Made for faculty who are new to Blackboard.' }
        ]
      },
      {
        id: 'community', callsign: 'Neighbor', role: 'build', portrait: 'assets/portraits/community.webp', mono: 'CR', title: 'Community Resources App', railTitle: 'Community Resources', year: '2026',
        move: 'Find the help',
        outfit: 'Plum beanie + caterpillar bib',
        blurb: 'I helped build this app with Ky Bollinger: a free directory that finds food, housing, health and legal help near you. You pick what you need and get places to go, plus things neighbours are giving away. It runs as a Next.js website and an Expo phone app on one Supabase backend.',
        built: 'Next.js, Expo (React Native), TypeScript, Supabase, PostgreSQL',
        code: 'https://github.com/kybollinger/Community-Resources-App', codeLabel: 'View the code on GitHub',
        shot: '', pixel: false, shotAlt: '',
        gallery: [
          { src: 'assets/mockups/Community_1_Overview.jpg', caption: 'Community Resources: the home feed, the Need sheet and an event page' },
          { src: 'assets/mockups/Community_2_Onboarding.jpg', caption: 'Community Resources: a short, optional setup that needs no account' },
          { src: 'assets/mockups/Community_3_Browse.jpg', caption: 'Community Resources: resources and organizations, sorted by distance' },
          { src: 'assets/mockups/Community_4_Needs.jpg', caption: 'Community Resources: pick a need and get places and neighbour posts' },
          { src: 'assets/mockups/Community_5_Nearby.jpg', caption: 'Community Resources: search by ZIP, then see an organization\u2019s page' },
          { src: 'assets/mockups/Community_6_Detail.jpg', caption: 'Community Resources: what it is, who can come, and how to get it' },
          { src: 'assets/mockups/Community_7_Market.jpg', caption: 'Community Resources: the neighbour market, with free and cheap things nearby' },
          { src: 'assets/mockups/Community_8_Neighbours.jpg', caption: 'Community Resources: neighbour events, the market and the feed side by side' }
        ],
        abilities: [
          { key: 'Q', name: 'Say what you need', text: 'One tap on Food, Housing or Health searches resources and neighbour posts together.' },
          { key: 'E', name: 'Closest first', text: 'Everything sorts by distance from a saved ZIP, and nothing is hidden if it has no map pin.' },
          { key: 'F', name: 'Readable by design', text: 'A painted-paper look with the four category colours, checked for contrast on every screen.' }
        ]
      },
      {
        id: 'toastique', callsign: 'Pantry', role: 'run', bu: false, portrait: 'assets/portraits/toastique.webp', mono: 'TQ', title: 'Toastique inventory concept', railTitle: 'Toastique inventory', year: '2026',
        move: 'Count the stock',
        outfit: 'Café cap + stock scanner',
        blurb: 'An inventory and production planning concept made for Toastique. Staff track stock by storage location, log prep from recipes so ingredients come off automatically, count each room in a stocktake, and see low and expiring stock on one dashboard.',
        built: 'Django, Django REST Framework, React, Tailwind CSS, PostgreSQL, Railway',
        shot: '', pixel: false, shotAlt: '',
        gallery: [
          { src: 'assets/mockups/Toastique_1_Dashboard.jpg', caption: 'Toastique inventory: the dashboard, with low stock, expiring items and recent prep' },
          { src: 'assets/mockups/Toastique_2_Inventory.jpg', caption: 'Toastique inventory: every item by location, quantity and expiry' },
          { src: 'assets/mockups/Toastique_3_Analytics.jpg', caption: 'Toastique inventory: sales trends and popular products' }
        ],
        abilities: [
          { key: 'Q', name: 'Prep from recipes', text: 'Logging a batch takes its ingredients out of stock and adds what was made.' },
          { key: 'E', name: 'Count by room', text: 'Stocktakes go location by location and show the variance at the end.' },
          { key: 'F', name: 'Know what’s low', text: 'The dashboard flags low stock and anything expiring today.' }
        ]
      }
    ];
  }

  // keep the equipped slot inside the scrolling rail (vertical on desktop, sideways on phones)
  // keep the picked character's tile inside the roster when the roster scrolls sideways
  revealSlot() {
    requestAnimationFrame(() => {
      const box = document.querySelector('.roster-scroll');
      const el = box && box.querySelector('.tile[aria-pressed="true"]');
      if (!box || !el || box.scrollWidth <= box.clientWidth) return;
      const b = box.getBoundingClientRect(), r = el.getBoundingClientRect(), pad = 16;
      let dx = 0;
      if (r.left < b.left + pad) dx = r.left - b.left - pad; else if (r.right > b.right - pad) dx = r.right - b.right + pad;
      if (dx) box.scrollBy({ left: dx, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }

  // where the character should stand, relative to the canvas: the 3D stage frames the robot in this box
  frameRect() {
    const f = document.querySelector('[data-frame-rect]'), c = document.querySelector('[data-hero-stage]');
    if (!f || !c) return null;
    const a = f.getBoundingClientRect(), b = c.getBoundingClientRect();
    return { x: Math.round(a.left - b.left), y: Math.round(a.top - b.top), w: Math.round(a.width), h: Math.round(a.height) };
  }

  // drawer focus: the title on open, the View project button on close
  focusLater(sel) { requestAnimationFrame(() => { const el = document.querySelector(sel); if (el) el.focus(); }); }
  openDrawer() { this.setState({ drawer: true }); this.focusLater('#spec-title'); }
  closeDrawer() { this.setState({ drawer: false, shot: false, lb: false }); this.focusLater('#view-project'); }
  closeLightbox() { this.setState({ lb: false }); this.focusLater('#project-shot .shot-zoom'); }

  // home <-> select. The pick is kept both ways: the menu shows whoever the visitor last equipped
  // Play (and every "Play as") runs the impact frame: the screen swaps under the flash, then
  // p2 to p4 are held stills, p5 snaps colour back and punches the HUD in, 6 = done.
  // Reduced motion gets one 150 ms crossfade (7) instead. Clicks while it runs are ignored
  goSelect(id) {
    if (this.fxBusy) return;
    const patch = { screen: 'select', panel: null, drawer: false, shot: false };
    if (id) { patch.sel = id; patch.caption = ''; }
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.clearFx(); this.fxBusy = true;
    patch.impact = reduced ? 7 : 1;
    this.setState(patch);
    this.revealSlot();
    const at = (ms, fn) => this.fxTimers.push(setTimeout(fn, ms));
    const end = () => {
      this.fxBusy = false; this.setState({ impact: 6 });
      if (this.stage && this.stage.reframe) this.stage.reframe();
      this.focusLater('#callsign');
    };
    if (reduced) { at(160, end); return; }
    at(40, () => { this.drawImpact(); this.setState({ impact: 2 }); });
    at(120, () => this.setState({ impact: 3 }));
    at(190, () => this.setState({ impact: 4 }));
    at(260, () => this.setState({ impact: 5 }));
    at(460, end);
  }
  // the art is drawn straight into the overlay (fresh geometry every play), then the phase classes take over
  drawImpact() {
    const box = document.querySelector('[data-fx-art]'); if (!box) return;
    const g = this.impactGeom();
    box.innerHTML = '<svg viewBox="' + g.vb + '" preserveAspectRatio="none" focusable="false"><path class="fx-line" d="' + g.lines + '"></path>' +
      '<path class="fx-slash" d="' + g.slash + '"></path><path class="fx-splat" d="' + g.splats + '"></path></svg>';
  }
  clearFx() { (this.fxTimers || []).forEach((t) => clearTimeout(t)); this.fxTimers = []; this.fxBusy = false; }
  // speed lines, ink and the slash, drawn fresh each play around the robot (the frame rect's chest point)
  impactGeom() {
    const W = Math.max(1, window.innerWidth), H = Math.max(1, document.querySelector('.screen') ? document.querySelector('.screen').clientHeight : window.innerHeight);
    const f = document.querySelector('[data-frame-rect]'), sc = document.querySelector('.screen');
    let cx = W / 2, cy = H / 2, rh = H * 0.5;
    if (f && sc) { const a = f.getBoundingClientRect(), b = sc.getBoundingClientRect(); cx = a.left - b.left + a.width / 2; cy = a.top - b.top + a.height * 0.5; rh = a.height; }
    const R = Math.hypot(W, H) * 1.1, rnd = (a, b) => a + Math.random() * (b - a), n = (v) => Math.round(v * 10) / 10;
    const k = Math.min(W, H) / 900;
    let lines = '';
    const N = 72;
    for (let i = 0; i < N; i++) {
      const t = (i + rnd(-0.35, 0.35)) / N * Math.PI * 2, ux = Math.cos(t), uy = Math.sin(t);
      const r0 = rh * rnd(0.36, 0.62), w = rnd(2, 15) * Math.max(0.6, k);
      lines += 'M' + n(cx + ux * r0) + ' ' + n(cy + uy * r0) + 'L' + n(cx + ux * R - uy * w) + ' ' + n(cy + uy * R + ux * w) + 'L' + n(cx + ux * R + uy * w) + ' ' + n(cy + uy * R - ux * w) + 'Z';
    }
    // ink: ragged blots with a few drops, pushed out to the edges
    let splats = '';
    const spots = [[0.03, 0.08], [0.97, 0.12], [0.04, 0.9], [0.95, 0.88], [rnd(0.3, 0.7), 0.99]];
    spots.forEach((p, j) => {
      const x = p[0] * W, y = p[1] * H, S = rnd(38, 80) * Math.max(0.55, k), m = 16 + (j % 3) * 2;
      let d = '';
      for (let v = 0; v < m; v++) {
        const t = v / m * Math.PI * 2, r = S * (v % 4 === 0 ? rnd(1.2, 1.9) : rnd(0.55, 1));
        d += (v ? 'L' : 'M') + n(x + Math.cos(t) * r) + ' ' + n(y + Math.sin(t) * r);
      }
      splats += d + 'Z';
      const dir = Math.atan2(cy - y, cx - x);
      for (let q = 0; q < 4; q++) {
        const dist = S * rnd(1.7, 3.2), r = S * rnd(0.06, 0.2), t = dir + rnd(-0.6, 0.6);
        const ox = n(x + Math.cos(t) * dist), oy = n(y + Math.sin(t) * dist);
        splats += 'M' + n(ox - r) + ' ' + oy + 'a' + n(r) + ' ' + n(r) + ' 0 1 0 ' + n(2 * r) + ' 0a' + n(r) + ' ' + n(r) + ' 0 1 0 ' + n(-2 * r) + ' 0Z';
      }
    });
    // one thick brush slash across a top corner, ragged on both edges, tapered at both ends
    const left = Math.random() < 0.5, x0 = left ? -0.06 * W : 1.06 * W, y0 = H * rnd(0.3, 0.4), x1 = left ? W * 0.42 : W * 0.58, y1 = -0.06 * H;
    const len = Math.hypot(x1 - x0, y1 - y0), px = -(y1 - y0) / len, py = (x1 - x0) / len, thick = rnd(26, 44) * Math.max(0.6, k);
    const top = [], bot = [], steps = 14;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u, w = thick * Math.sin(Math.PI * Math.min(1, u * 1.15)) + 1;
      top.push(n(x + px * w * rnd(0.8, 1.1)) + ' ' + n(y + py * w * rnd(0.8, 1.1)));
      bot.unshift(n(x - px * w * rnd(0.6, 1)) + ' ' + n(y - py * w * rnd(0.6, 1)));
    }
    return { vb: '0 0 ' + Math.round(W) + ' ' + Math.round(H), lines, splats, slash: 'M' + top.join('L') + 'L' + bot.join('L') + 'Z' };
  }
  goHome() {
    this.clearFx();
    this.clearCaptions();
    this.setState({ screen: 'home', drawer: false, shot: false, caption: '', impact: 0 });
    this.focusLater('#menu-play');
  }
  // menu panels: focus moves to the panel title on open and back to the control that opened it on close
  openPanel(id, from) { this.setState({ panel: id, panelFrom: from || ('menu-' + id), copied: '' }); this.focusLater('#panel-title'); }
  closePanel() {
    const from = (this.state && this.state.panelFrom) || 'menu-play';
    this.setState({ panel: null, copied: '' }); this.focusLater('#' + from);
  }
  copyEmail() {
    const done = (ok) => {
      this.setState({ copied: ok ? 'yes' : 'no' });
      clearTimeout(this.copyTimer); this.copyTimer = setTimeout(() => this.setState({ copied: '' }), 2600);
    };
    try { navigator.clipboard.writeText('nurjawed@gmail.com').then(() => done(true), () => done(false)); } catch (e) { done(false); }
  }
  // ---------- Contact: the mail bot ----------
  // Conversation state lives on this.chat (one source of truth, so quick successive updates never
  // drop a field); setState({ chat }) re-renders. Steps: name > topic > message > review > sending > sent.
  chatDefaults() { return { step: 'name', name: '', topic: '', message: '', error: '', intro: '', greeted: false, bye: false, zap: false, copied: '', n: 0 }; }
  chatTopics() { return ['Job or internship', 'Freelance project', 'Collaboration', 'Just saying hi']; }
  setChat(p) {
    const c = this.chat || this.chatDefaults();
    // the speech bubble re-pops whenever its line changes
    const bump = ['step', 'error', 'intro', 'bye', 'greeted'].some((k) => k in p && p[k] !== c[k]);
    this.chat = Object.assign({}, c, p, { n: c.n + (bump ? 1 : 0) });
    this.setState({ chat: this.chat });
  }
  chatTimer(ms, fn) { const id = setTimeout(() => { this.chatTimers = (this.chatTimers || []).filter((x) => x !== id); fn(); }, ms); (this.chatTimers = this.chatTimers || []).push(id); }
  chatLine(c) {
    const nm = c.name.trim();
    if (c.intro === 'hello') return 'Hello! I’m Jawed’s mail bot.';
    if (c.intro === 'again') return 'Hello again! I kept your notes.';
    if (c.error) return c.error;
    if (c.intro === 'fresh') return 'Fresh page! What should I call you?';
    if (c.step === 'topic') return 'Nice to meet you, ' + nm + '! What’s this about?';
    if (c.step === 'message') return 'Got it. What do you want Jawed to know?';
    if (c.step === 'review') return 'Here’s my note. Send it?';
    if (c.step === 'sending') return 'Rolling it up and beaming it over…';
    if (c.step === 'sent') return c.bye ? 'Thanks, ' + nm + '! Bye for now.' : 'Opening your email app… Hit Send there and it goes straight to Jawed.';
    return 'Hi! What should I call you?';
  }
  mountBot() {
    this.botTried = true;
    if (!this.chat) this.chat = this.chatDefaults();
    const t0 = performance.now(), cv = document.querySelector('[data-contact-bot]');
    // no 3D (or it is slow): the conversation still works, the bubble just appears without the wave
    this.chatTimer(2600, () => this.greet(false));
    if (!cv || !window.ContactBot || !window.THREE || !window.THREE.GLTFLoader) return;
    let bot = null;
    try {
      bot = window.ContactBot.mount(cv, 'assets/models/RobotExpressive.glb', {
        anchorEl: cv.closest('.mail-card').querySelector('.mail-send'),
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches
      });
    } catch (e) { return; }
    this.bot = bot;
    this.pushNotes();
    bot.ready.then(() => {
      if (this.bot !== bot) return;
      // the email button shows first; ~0.6 s after the panel opens the bot peeks out from behind it
      this.chatTimer(Math.max(0, 600 - (performance.now() - t0)), () => {
        if (this.bot === bot) bot.peek().then(() => { if (this.bot === bot) this.greet(true); });
      });
    }, () => { if (this.bot === bot) this.greet(false); });
  }
  greet(wave) {
    if (!this.botTried) return;
    if (wave && this.bot) this.bot.say('hello');
    if (this.chat.greeted) return;
    const resumed = this.chat.step !== 'name' || !!this.chat.name;
    this.setChat({ greeted: true, intro: resumed ? 'again' : 'hello' });
    this.chatTimer(1900, () => { if (this.chat.intro === 'hello' || this.chat.intro === 'again') this.setChat({ intro: '' }); });
  }
  disposeBot() {
    (this.chatTimers || []).forEach((id) => clearTimeout(id)); this.chatTimers = [];
    if (this.chat) {
      // closed mid-send: nothing was opened, so the note waits on the review step
      this.chat = Object.assign({}, this.chat, { greeted: false, intro: '', zap: false, bye: false, step: this.chat.step === 'sending' ? 'review' : this.chat.step });
    }
    const b = this.bot; this.bot = null; this.botTried = false;
    if (b) { try { b.dispose(); } catch (e) {} }
  }
  pushNotes() { const c = this.chat; if (this.bot && c) this.bot.setNotes({ name: c.name, topic: c.topic, message: c.message, stage: c.step }); }
  // fields are uncontrolled (typing never fights a re-render); refill them when a step's field mounts
  syncFields() {
    const c = this.chat; if (!c) return;
    const custom = this.chatTopics().indexOf(c.topic) < 0 ? c.topic : '';
    [['chat-name', c.name], ['chat-topic', custom], ['chat-msg', c.message]].forEach((f) => {
      const el = document.getElementById(f[0]);
      if (el && el !== document.activeElement && el.value !== f[1]) el.value = f[1];
    });
  }
  chatField(step) { return { name: '#chat-name', topic: '.chip', message: '#chat-msg', review: '#chat-send', sent: '#sent-title' }[step]; }
  chatGo(step, p, back) {
    this.setChat(Object.assign({ step: step, error: '', intro: '' }, p || {}));
    if (this.bot) this.bot.say(back ? 'think' : 'tap');
    this.focusLater(this.chatField(step));
  }
  chatError(msg, field) {
    this.setChat({ error: msg, intro: '' });
    if (this.bot) this.bot.say('oops');
    this.focusLater(field);
  }
  chatInput(key, e) {
    const v = e && e.target ? e.target.value : '';
    this.setChat({ [key]: v, error: '' });
  }
  chatSubmit(e) {
    if (e && e.preventDefault) e.preventDefault();
    const c = this.chat || this.chatDefaults();
    const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
    if (c.step === 'name') {
      const v = val('chat-name').trim();
      if (!v) return this.chatError('I need a name for the top of my note. A nickname works!', '#chat-name');
      if (v.length > 60) return this.chatError('That’s a long one! Can you keep it under 60 characters?', '#chat-name');
      return this.chatGo('topic', { name: v });
    }
    if (c.step === 'topic') {
      const v = (val('chat-topic') || c.topic).trim();
      if (!v) return this.chatError('Pick one of the topics, or type your own.', '.chip');
      return this.chatGo('message', { topic: v.slice(0, 60) });
    }
    if (c.step === 'message') {
      const v = val('chat-msg').replace(/\s+$/, '').replace(/^\s+/, '');
      if (!v) return this.chatError('My notes are empty! What do you want Jawed to know?', '#chat-msg');
      if (v.length < 2) return this.chatError('That’s a little short. Tell Jawed a bit more?', '#chat-msg');
      return this.chatGo('review', { message: v.slice(0, 1000) });
    }
    if (c.step === 'review') this.chatSend();
  }
  chatBack() {
    const order = ['name', 'topic', 'message', 'review'], i = order.indexOf(this.chat.step);
    if (i > 0) this.chatGo(order[i - 1], null, true);
  }
  chatRestart() {
    ['chat-name', 'chat-topic', 'chat-msg'].forEach((id) => { const el = document.getElementById(id); if (el) el.value = ''; });
    this.setChat({ step: 'name', name: '', topic: '', message: '', error: '', bye: false, copied: '', intro: 'fresh' });
    if (this.bot) this.bot.say('nod');
    this.focusLater('#chat-name');
  }
  mailtoOf(c) {
    const name = c.name.trim(), topic = c.topic.trim(), msg = c.message.trim().replace(/\r?\n/g, '\r\n');
    const subject = 'Hello from ' + name + ' — ' + topic;
    const body = ['Hi Jawed,', '', 'Name: ' + name, 'Topic: ' + topic, '', 'Message:', msg, '', 'Sent from jaweenur.com'].join('\r\n');
    return 'mailto:nurjawed@gmail.com?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  }
  // mailto from a top-level page navigates in place (the page stays); inside a framed artifact a
  // _blank link is the route sandboxes most often allow. The sent step also shows a real link + Copy.
  openMail(url) {
    let top = false;
    try { top = window.top === window.self; } catch (e) { top = false; }
    if (top) { window.location.href = url; return; }
    const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  }
  chatSend() {
    const c = this.chat; if (!c || c.step !== 'review') return;
    const url = this.mailtoOf(c), bot = this.bot;
    this.setChat({ step: 'sending', error: '' });
    const go = () => {
      if (!this.chat || this.chat.step !== 'sending') return;
      this.openMail(url);
      this.setChat({ step: 'sent', bye: false, zap: true, copied: '' });
      this.focusLater('#sent-title');
      this.chatTimer(700, () => this.setChat({ zap: false }));
      this.chatTimer(2800, () => { if (this.chat.step === 'sent') { this.setChat({ bye: true }); if (this.bot) this.bot.say('bye'); } });
    };
    if (!bot) { go(); return; }
    // happy bounce + thumbs up, then the note rolls up and beams into the email button
    bot.say('cheer');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.chatTimer(reduce ? 150 : 600, () => {
      let done = false; const once = () => { if (!done) { done = true; go(); } };
      bot.send().then(once, once);
      this.chatTimer(2600, once);
    });
  }
  copyMessage() {
    const c = this.chat, text = 'To: nurjawed@gmail.com\nSubject: Hello from ' + c.name.trim() + ' — ' + c.topic.trim() + '\n\nHi Jawed,\n\nName: ' + c.name.trim() + '\nTopic: ' + c.topic.trim() + '\n\nMessage:\n' + c.message.trim() + '\n\nSent from jaweenur.com';
    const done = (ok) => { this.setChat({ copied: ok ? 'yes' : 'no' }); this.chatTimer(2600, () => this.setChat({ copied: '' })); };
    try { navigator.clipboard.writeText(text).then(() => done(true), () => done(false)); } catch (e) { done(false); }
  }
  chatVals() {
    const c = this.chat || this.chatDefaults(), step = c.step, err = (s) => (c.error && step === s ? 'true' : 'false');
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    return {
      line: this.chatLine(c),
      bubbleCls: 'bubble' + (c.greeted ? (c.n % 2 ? ' pop-a' : ' pop-b') : ' is-waiting') + (c.error ? ' is-error' : ''),
      stepLabel: { name: 'Step 1 of 3', topic: 'Step 2 of 3', message: 'Step 3 of 3', review: 'Review', sending: 'Sending', sent: 'Sent' }[step],
      isName: step === 'name', isTopic: step === 'topic', isMessage: step === 'message',
      isReview: step === 'review' || step === 'sending', isSent: step === 'sent',
      sendingAria: step === 'sending' ? 'true' : 'false',
      badName: err('name'), badTopic: err('topic'), badMessage: err('message'),
      name: c.name.trim(), topic: c.topic.trim(), message: c.message.trim(),
      topics: this.chatTopics().map((l) => ({ label: l, pressed: c.topic === l ? 'true' : 'false', pick: () => this.chatGo('message', { topic: l }) })),
      count: c.message.length.toLocaleString('en-US') + ' / 1,000',
      keyHint: coarse ? '' : (mac ? '⌘ + Enter' : 'Ctrl + Enter') + ' to continue',
      mailto: this.mailtoOf(c),
      canBack: step === 'topic' || step === 'message',
      canRestart: step !== 'sending' && (step !== 'name' || !!c.name),
      sendCls: 'view-btn mail-send' + (c.zap ? ' is-zap' : ''),
      copyLabel: c.copied === 'yes' ? 'Copied' : 'Copy message',
      copyNote: c.copied === 'yes' ? 'Message copied to your clipboard.' : c.copied === 'no' ? 'Copy didn’t work here. Select the note above instead.' : '',
      // Enter / buttons drive the steps directly: a sandboxed frame without allow-forms never fires submit
      submit: (e) => { if (e && e.preventDefault) e.preventDefault(); },
      next: () => this.chatSubmit(),
      enterKey: (e) => { if (e && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.chatSubmit(); } },
      onName: (e) => this.chatInput('name', e),
      onTopic: (e) => this.chatInput('topic', e),
      onMessage: (e) => this.chatInput('message', e),
      msgKey: (e) => { if (e && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.chatSubmit(); } },
      back: () => this.chatBack(),
      edit: () => { if (this.chat.step === 'review') this.chatGo('message', null, true); },
      restart: () => this.chatRestart(),
      copyMsg: () => this.copyMessage()
    };
  }
  // arrow keys walk the menu stack (Tab works too)
  menuKey(e) {
    if (!e || ['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(e.key) < 0) return;
    const items = Array.prototype.slice.call(document.querySelectorAll('.menu [data-menu-item]'));
    const i = items.indexOf(document.activeElement), n = items.length;
    if (i < 0 || !n) return;
    e.preventDefault();
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : e.key === 'ArrowDown' ? (i + 1) % n : (i - 1 + n) % n;
    items[j].focus();
  }
  career() {
    return [
      { role: 'Event & Technology Specialist', focus: 'AI Systems and Blackboard Ally', org: 'BU School of Law, Academic Media Services', dates: 'Jun 2026 to now', current: true, hero: 'base',
        line: 'I run the law school’s Blackboard, the AI system built into it, its LTI integrations and Ally accessibility, plus classroom tech and lecture capture.' },
      { role: 'Barista', org: 'Toastique', dates: 'Oct 2025 to May 2026', mono: 'TQ',
        line: 'Made coffee, smoothies and açaí bowls through busy shifts and got to know the regulars.' },
      { role: 'Barista', org: 'Starbucks at Star Market', dates: 'Mar 2023 to Aug 2025', mono: 'SB', line: 'Earned five-star customer reviews and raises.' },
      { role: 'Student Manager', org: 'BU School of Law, Academic Media Services', dates: 'Jan 2023 to Mar 2025', mono: 'BU',
        line: 'Led the student team that supports the school’s classroom and event technology.' },
      { role: 'Web Design Intern', org: 'ClearlyEnergy, remote', dates: 'Sep to Dec 2024', hero: 'clearlyenergy',
        line: 'Designed website mockups in Figma, Photoshop and Illustrator.' },
      { role: 'Academic Services Media Intern', org: 'BU Wheelock College', dates: 'Feb to May 2021', mono: 'WH',
        line: 'Tracked media engagement, wrote the reports, and documented system setups and access needs.' },
      { role: 'Mentor and Researcher', org: 'QESST, ASU’s solar research center', dates: 'Summers 2017, 2019, 2021', hero: 'qesst',
        line: 'Mentored middle schoolers in STEM and produced media for the program.' }
    ];
  }

  renderVals() {
    const st = this.state || {};
    const all = this.projects();
    const sel = all.some(p => p.id === st.sel) ? st.sel : 'base';
    const shotOn = !!st.shot;
    const drawerOpen = !!st.drawer;
    const raw = all.find(p => p.id === sel);
    const gal = Array.isArray(raw.gallery) ? raw.gallery : [];
    const gi = gal.length ? ((st.gi | 0) % gal.length + gal.length) % gal.length : 0;
    const gItem = gal[gi];
    const hasShot = !!raw.shot || !!gal.length;
    const lbOn = !!st.lb && !!gItem;
    const ROLES = {
      make: { label: 'Designer', desc: 'Design and media' },
      run: { label: 'Technologist', desc: 'Systems and ed-tech' },
      build: { label: 'Innovator', desc: 'Apps and hardware' }
    };
    const role = ROLES[raw.role] ? raw.role : 'run';
    const cur = {
      ...raw,
      hasShot,
      roleLabel: ROLES[role].label,
      context: raw.context || ROLES[role].desc,
      glyphRef: '#glyph-' + role,
      isRun: role === 'run' && raw.bu !== false,
      abilities: raw.abilities.map((ab, i) => ({ ...ab, num: String(i + 1).padStart(2, '0') })),
      builtLabel: raw.builtLabel || 'Built with',
      hasYear: !!raw.year,
      shotClass: raw.pixel && !gItem ? 'pixel' : '',
      shotFigClass: gItem ? 'shot shot-board' : raw.shotKind ? 'shot shot-' + raw.shotKind : 'shot',
      shotBg: gItem ? '' : raw.shotBg || '',
      hasShotBg: !gItem && !!raw.shotBg,
      shot: gItem ? gItem.src : raw.shot,
      shotAlt: gItem ? 'Mockup ' + (gi + 1) + ' of ' + gal.length + ': ' + gItem.caption : raw.shotAlt,
      shotCaption: gItem ? gItem.caption : raw.shotCaption || (raw.title + ', the real thing'),
      hasGallery: gal.length > 0,
      code: raw.code || '',
      hasCode: !!raw.code,
      codeLabel: raw.codeLabel || 'View the code on GitHub',
      code2: raw.code2 || '',
      hasCode2: !!raw.code2,
      code2Label: raw.code2Label || 'View the code on GitHub',
      site: raw.site || '',
      hasSite: !!raw.site,
      siteLabel: raw.siteLabel || 'Visit the site',
      galCount: gal.length ? (gi + 1) + ' / ' + gal.length : '',
      zoomLabel: 'Open mockup ' + (gi + 1) + ' full screen',
      pending: raw.pending || ''
    };
    const tile = (p) => ({
      id: p.id,
      callsign: p.callsign,
      mono: p.mono,
      portrait: p.portrait || '',
      hasPortrait: !!p.portrait,
      noPortrait: !p.portrait,
      aria: p.callsign + ': ' + (p.railTitle || p.title),
      pressed: p.id === sel ? 'true' : 'false',
      pick: () => {
        if (p.id === sel) { if (shotOn) this.setState({ shot: false }); if (this.stage && !this.stage.performing) this.stage.perform(p.id); return; }
        this.setState({ sel: p.id, shot: false, caption: '', gi: 0, lb: false }); this.revealSlot();
      }
    });
    const groups = ['make', 'run', 'build'].map((r) => ({
      id: r,
      label: ROLES[r].label,
      aria: ROLES[r].label + ': ' + ROLES[r].desc.toLowerCase(),
      glyphRef: '#glyph-' + r,
      items: all.filter((p) => p.role === r).map(tile)
    }));
    const caption = typeof st.caption === 'string' ? st.caption : '';
    // first render: bring the equipped tile into the roster's view (phones scroll it sideways)
    if (!this.rosterRevealed) { this.rosterRevealed = true; this.revealSlot(); }
    // home screen + menu panels
    const isHome = (st.screen !== 'select');
    const PANES = {
      about: { label: 'About', sub: 'Who I am', kicker: 'Bio', title: 'About' },
      career: { label: 'Career', sub: 'Match history', kicker: 'Match history', title: 'Career' },
      profile: { label: 'Profile', sub: 'Player card', kicker: 'Player card', title: 'Profile' },
      contact: { label: 'Contact', sub: 'Get in touch', kicker: 'Say hello', title: 'Contact' }
    };
    const panelId = isHome && PANES[st.panel] ? st.panel : null;
    const menu = Object.keys(PANES).map((k) => ({
      domId: 'menu-' + k,
      label: PANES[k].label,
      sub: PANES[k].sub,
      expanded: panelId === k ? 'true' : 'false',
      open: () => { if (panelId === k) this.closePanel(); else this.openPanel(k); }
    }));
    const pane = panelId ? {
      kicker: PANES[panelId].kicker, title: PANES[panelId].title, closeLabel: 'Close ' + PANES[panelId].label.toLowerCase(),
      about: panelId === 'about', career: panelId === 'career', profile: panelId === 'profile', contact: panelId === 'contact'
    } : { kicker: '', title: '', closeLabel: 'Close', about: false, career: false, profile: false, contact: false };
    const byId = (id) => all.find((p) => p.id === id);
    const career = this.career().map((c, i) => {
      const h = c.hero ? byId(c.hero) : null;
      return {
        role: c.role, focus: c.focus || '', hasFocus: !!c.focus, org: c.org, dates: c.dates, current: !!c.current,
        line: c.line || '', hasLine: !!c.line,
        cls: c.current ? 'match is-current' : 'match',
        hasFace: !!h, noFace: !h, face: h ? h.portrait : '', mono: c.mono || '',
        hasHero: !!h, hero: h ? h.callsign : '',
        play: () => { if (h) this.goSelect(h.id); }
      };
    });
    const imp = isHome ? 0 : (st.impact || 0);
    const fx = { on: imp >= 1 && imp <= 5 || imp === 7, cls: imp === 7 ? 'fx fx-fade' : 'fx fx-p' + imp };
    const impCls = imp >= 1 && imp <= 5 ? ' impact-p' + imp : imp === 6 ? ' impact-done' : '';
    const copied = st.copied;
    return {
      isHome,
      isSelect: !isHome,
      fx,
      menu,
      playSub: all.filter(p => p.id !== 'base').length + ' projects. Equipped: ' + raw.callsign,
      play: () => this.goSelect(),
      goHome: () => this.goHome(),
      menuKey: (e) => this.menuKey(e),
      baseFace: byId('base').portrait,
      chipExpanded: panelId === 'profile' ? 'true' : 'false',
      openChip: () => { if (panelId === 'profile') this.closePanel(); else this.openPanel('profile', 'player-btn'); },
      np: (() => {
        const t = st.np && st.np.track;
        if (!t || !t.url) return { show: false };
        const playing = !!st.np.playing;
        return {
          show: true, cls: 'news np' + (playing ? ' is-playing' : ''),
          label: playing ? 'Now playing' : 'Last played',
          name: t.name, artist: t.artist, art: t.art || '', url: t.url,
          aria: (playing ? 'Now playing: ' : 'Last played: ') + t.name + ' by ' + t.artist + ', opens in Spotify'
        };
      })(),
      panelOpen: !!panelId,
      pane,
      career,
      split: ['make', 'run', 'build'].map((r) => ({ label: ROLES[r].label, glyphRef: '#glyph-' + r, count: String(all.filter((p) => p.role === r).length) })),
      closePanel: () => this.closePanel(),
      panelKey: (e) => { if (e && e.key === 'Escape') { e.preventDefault(); this.closePanel(); } },
      copyEmail: () => this.copyEmail(),
      chat: this.chatVals(),
      chatOn: !!(this.state && this.state.chatOn),
      chatOnAria: (this.state && this.state.chatOn) ? 'true' : 'false',
      botWrapCls: 'bot-wrap' + ((this.state && this.state.chatOn) ? ' is-on' : ''),
      startChat: () => {
        if (this.state && this.state.chatOn) { const f = document.querySelector('#chat-sec input, #chat-sec textarea'); if (f) f.focus(); return; }
        this.setState({ chatOn: true });
        setTimeout(() => { const f = document.querySelector('#chat-sec input, #chat-sec textarea'); if (f) f.focus({ preventScroll: false }); }, 900);
      },
      copyLabel: copied === 'yes' ? 'Copied' : 'Copy address',
      copyNote: copied === 'yes' ? 'Address copied to your clipboard.' : copied === 'no' ? 'Copy didn’t work here. Select the address above instead.' : '',
      sel,
      cur,
      groups,
      projectCount: String(all.length),
      caption,
      hasCaption: caption.length > 0,
      captionClass: caption.length > 0 ? 'caption is-on' : 'caption',
      replay: () => { if (this.stage && this.stage.perform) this.stage.perform((this.state && this.state.sel) || 'base'); },
      outfit: raw.outfit,
      drawerOpen: drawerOpen && !isHome,
      screenClass: isHome ? (panelId ? 'screen is-home has-panel' : 'screen is-home') : (drawerOpen ? 'screen is-select has-drawer' : 'screen is-select') + impCls,
      drawerExpanded: drawerOpen ? 'true' : 'false',
      viewLabel: drawerOpen ? 'Close project' : 'View project',
      toggleDrawer: () => { if (drawerOpen) this.closeDrawer(); else this.openDrawer(); },
      closeDrawer: () => this.closeDrawer(),
      drawerKey: (e) => { if (e && e.key === 'Escape') { e.preventDefault(); this.closeDrawer(); } },
      // Escape also closes the drawer while focus is on the roster or the View project button
      // Escape closes an open menu panel on the home screen, and the drawer on the select screen
      screenKey: (e) => {
        if (!e || e.key !== 'Escape') return;
        if (panelId) { e.preventDefault(); this.closePanel(); } else if (drawerOpen && !isHome) { e.preventDefault(); this.closeDrawer(); }
      },
      showShotButton: !raw.noShotButton,
      showAbilities: !shotOn,
      showImage: shotOn && hasShot,
      showPending: shotOn && !hasShot,
      shotPressed: shotOn ? 'true' : 'false',
      shotLabel: shotOn ? 'Back to abilities' : gal.length ? 'View the mockups' : 'View the real thing',
      toggleShot: () => this.setState({ shot: !shotOn }),
      lbOn,
      lbLabel: raw.title + ' mockups, full screen',
      galPrev: () => this.setState({ gi: gi - 1 }),
      galNext: () => this.setState({ gi: gi + 1 }),
      openLightbox: () => { this.setState({ lb: true }); this.focusLater('#lb-close'); },
      closeLightbox: () => this.closeLightbox(),
      lbKey: (e) => {
        if (!e) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeLightbox(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); this.setState({ gi: gi - 1 }); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); this.setState({ gi: gi + 1 }); }
      }
    };
  }
}

View.start(App);
