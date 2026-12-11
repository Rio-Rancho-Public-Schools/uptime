/* Canvas renderer: cut-paper look drawn in code + pre-scaled cast sprites. Reads sim state, never writes it. */
(function () {
  'use strict';
  var U = window.UPTIME, S = U.Sim, A = U.Assets;
  var R = U.Render = {};
  var W = 1280, H = 720;
  var FD = '"Arial Black","Segoe UI Black",Impact,"Helvetica Neue",sans-serif';
  var FB = 'system-ui,"Segoe UI",Roboto,Arial,sans-serif';
  var C = {
    ink: '#2a2622', cream: '#fbf3dc', paper: '#fffaf0', wall: '#2f6f73', wallDk: '#22575a', floorSR: '#3d7d78',
    path: '#e6d6ae', pathEdge: '#b39b6a', aisle: '#9a9ca3', hall: '#efe3c4', seam: '#cdbb90', closet: '#6e4f35',
    shelf: '#b48a5a', blue: '#2a6fd6', orange: '#ee8a24', yellow: '#f5c842', red: '#d9472b', grey: '#7f838c', green: '#3c9a5f',
    teal: '#3aa6a0', kraft: '#c9a46a'
  };
  var canvas, ctx, bg, racks, k = 1, pr = 1;
  var fx = [], parts = [], floats = [], stamps = [], planes = [], stubs = [], rings = [], tyrusTrips = [];
  var mbFlash = null, shake = 0, shakeT = 0, banner = null, burst = 0, clickDrop = 0, hudPop = 0, landT = 0, lastLand = 0;
  var opts = { reduced: false, winter: true, contrast: false, compact: false };
  R.opts = opts;
  R.HUD = {};

  // ---------------------------------------------------------------- utils
  function hash(n) { n = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return n - Math.floor(n); }
  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    function f(c) { return Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt))); }
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  }
  function poly(pts) { ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (var i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.closePath(); }
  function rpts(x, y, w, h, seed) {
    var j = 1.4, s = seed || (x * 7 + y * 13);
    return [x + (hash(s) - .5) * j, y + (hash(s + 1) - .5) * j, x + w + (hash(s + 2) - .5) * j, y + (hash(s + 3) - .5) * j,
      x + w + (hash(s + 4) - .5) * j, y + h + (hash(s + 5) - .5) * j, x + (hash(s + 6) - .5) * j, y + h + (hash(s + 7) - .5) * j];
  }
  // a piece of cut paper: shadow, fill, darker cut edge
  function paper(pts, fill, o) {
    o = o || {};
    var sh = o.shadow == null ? 3 : o.shadow;
    if (sh) { ctx.save(); ctx.translate(sh, sh); poly(pts); ctx.fillStyle = 'rgba(0,0,0,' + (o.sa || 0.2) + ')'; ctx.fill(); ctx.restore(); }
    poly(pts); ctx.fillStyle = fill; ctx.fill();
    if (o.edge !== false) { ctx.lineWidth = opts.contrast ? 4 : (o.lw || 2); ctx.strokeStyle = o.edge || shade(fill.charAt(0) === '#' ? fill : '#888888', -0.3); ctx.stroke(); }
  }
  function box(x, y, w, h, fill, o) { paper(rpts(x, y, w, h, o && o.seed), fill, o); }
  function circ(x, y, r, fill, edge, sh) {
    if (sh) { ctx.beginPath(); ctx.arc(x + sh, y + sh, r, 0, 6.283); ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.fill(); }
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fillStyle = fill; ctx.fill();
    if (edge) { ctx.lineWidth = opts.contrast ? 3 : 1.5; ctx.strokeStyle = edge; ctx.stroke(); }
  }
  function text(s, x, y, size, color, align, font, outline) {
    ctx.font = (font === 'b' ? '700 ' + size + 'px ' + FB : size + 'px ' + FD);
    ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    if (outline) { ctx.lineJoin = 'round'; ctx.lineWidth = outline === true ? 5 : outline; ctx.strokeStyle = typeof color === 'string' && color === C.ink ? C.cream : C.ink; ctx.strokeText(s, x, y); }
    ctx.fillStyle = color; ctx.fillText(s, x, y);
  }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeBack(t) { var c = 1.7; t = t - 1; return 1 + (c + 1) * t * t * t + c * t * t; }
  R.hash = hash;
  // 3D mode: logical board point -> logical screen point (set by render3d.js); identity in the 2D renderer
  var PJ = null;
  function pj(x, y, h) { return PJ ? PJ(x, y, h) : { x: x, y: y }; }
  R.setProjector = function (fn) { PJ = fn; };

  // ---------------------------------------------------------------- setup
  R.init = function (cv) { canvas = cv; ctx = cv.getContext('2d'); };
  R.resize = function (cssW, cssH, dpr) {
    var px = Math.min(U.phone ? 1.5 : 2, dpr || 1); // phones: a 3x screen does not need a 3x overlay canvas
    canvas.width = Math.max(320, Math.round(cssW * px)); canvas.height = Math.max(180, Math.round(cssH * px));
    k = canvas.width / W; pr = k;
    A.setPixelRatio(pr);
    opts.compact = cssH < 480;
    bakeBackground();
  };
  R.ctx = function () { return ctx; };

  function offscreen(w, h) { var c = document.createElement('canvas'); c.width = Math.ceil(w * pr); c.height = Math.ceil(h * pr); var g = c.getContext('2d'); g.setTransform(pr, 0, 0, pr, 0, 0); return { c: c, g: g }; }

  function bakeBackground() {
    var o = offscreen(W, H), keep = ctx; ctx = o.g;
    // server row
    var gr = ctx.createLinearGradient(0, 66, 0, 320);
    gr.addColorStop(0, C.wallDk); gr.addColorStop(0.2, C.wall); gr.addColorStop(1, C.floorSR);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, 320);
    // back-wall windows (snow falls behind them in the winter skin)
    [[180, 72], [470, 72], [780, 72]].forEach(function (w) { box(w[0], w[1], 70, 34, '#9cc7d8', { seed: w[0] }); });
    // floor tiles (faint)
    ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.lineWidth = 1;
    for (var x = 0; x < W; x += 64) { ctx.beginPath(); ctx.moveTo(x, 130); ctx.lineTo(x, 320); ctx.stroke(); }
    for (var y = 130; y < 320; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    // doorway with the photocopier just visible (lid up, light on)
    box(0, 70, 44, 104, '#1c2a2c', { seed: 3 });
    box(4, 128, 34, 30, '#c9cdd3', { seed: 4, shadow: 0 });
    box(6, 118, 30, 6, '#fff7a8', { seed: 5, shadow: 0, edge: false });
    // the path: a lighter paper strip with a taped edge
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    function pathStroke(wd, col, off) {
      ctx.beginPath(); ctx.moveTo(S.PATH[0][0] + off, S.PATH[0][1] + off);
      for (var i = 1; i < S.PATH.length; i++) ctx.lineTo(S.PATH[i][0] + off, S.PATH[i][1] + off);
      ctx.lineTo(S.CORE.x - 20 + off, S.CORE.y + off);
      ctx.strokeStyle = col; ctx.lineWidth = wd; ctx.stroke();
    }
    pathStroke(60, 'rgba(0,0,0,.22)', 4); pathStroke(60, C.pathEdge, 0); pathStroke(52, C.path, 0);
    ctx.setLineDash([10, 14]); pathStroke(3, 'rgba(120,96,50,.35)', 0); ctx.setLineDash([]);
    for (var i = 1; i < S.PATH.length - 1; i++) { var p = S.PATH[i]; ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(hash(i) - .5); box(-12, -5, 24, 10, 'rgba(240,225,170,.85)', { shadow: 0, edge: false }); ctx.restore(); }
    // patch aisle
    ctx.fillStyle = C.aisle; ctx.fillRect(0, 320, W, 60);
    box(-4, 318, W + 8, 22, '#5e6168', { seed: 9, shadow: 2 });
    ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(0, 342, W, 2);
    // hallway floor
    ctx.fillStyle = C.hall; ctx.fillRect(0, 380, W, 260);
    ctx.strokeStyle = 'rgba(160,135,90,.18)'; ctx.lineWidth = 1;
    for (x = 0; x <= W; x += 64) { ctx.beginPath(); ctx.moveTo(x, 380); ctx.lineTo(x, 640); ctx.stroke(); }
    for (y = 380; y <= 640; y += 32.5) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(0, 380, W, 4);
    [445, 510, 575].forEach(function (yy) { ctx.setLineDash([22, 12]); ctx.strokeStyle = C.seam; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke(); ctx.setLineDash([]); });
    // floor arrows, one direction per lane (accessibility: direction is printed, not only implied)
    [1, 2, 3, 4].forEach(function (ln) {
      var L = S.LANES[ln];
      for (var ax = 96; ax < W; ax += 320) {
        ctx.save(); ctx.translate(ax + (ln * 70) % 160, L.y); ctx.scale(L.dir, 1);
        poly([-14, -6, 4, -6, 4, -13, 18, 0, 4, 13, 4, 6, -14, 6]); ctx.fillStyle = 'rgba(150,120,70,.20)'; ctx.fill();
        ctx.restore();
      }
    });
    // WET FLOOR sign at the edge of lane 3
    paper([1250, 492, 1262, 458, 1274, 492], C.yellow, { lw: 1.5 });
    // closet
    ctx.fillStyle = C.closet; ctx.fillRect(0, 640, W, 80);
    ctx.fillStyle = 'rgba(0,0,0,.25)'; for (x = 10; x < W; x += 16) for (y = 650; y < 716; y += 16) { ctx.beginPath(); ctx.arc(x, y, 1.4, 0, 6.28); ctx.fill(); }
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(0, 640, W, 5);
    for (var s = 0; s < 10; s++) box(s * 128 + 6, 700, 116, 12, C.shelf, { seed: 40 + s, shadow: 2 });
    // paper grain over everything (multiply)
    if (A.paperImg) {
      ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = opts.contrast ? 0.15 : 0.55;
      var pat = ctx.createPattern(A.paperImg, 'repeat'); ctx.fillStyle = pat; ctx.fillRect(0, 0, W, H); ctx.restore();
    }
    bg = o.c;
    // rack layer (parallax)
    var rk = offscreen(W + 40, 120); ctx = rk.g;
    for (var r = 0; r < 14; r++) {
      var rx = r * 96 + 8;
      if ((rx > 165 && rx < 255) || (rx > 455 && rx < 545) || (rx > 765 && rx < 855)) continue;
      box(rx, 8, 52, 58, '#1e3e41', { seed: 70 + r, shadow: 3 });
      for (var l = 0; l < 5; l++) { ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(rx + 6, 14 + l * 10, 40, 5); }
    }
    racks = rk.c;
    ctx = keep;
  }

  // ---------------------------------------------------------------- effects from sim events
  function part(x, y, n, kind, col) {
    var cap = opts.reduced ? 37 : 150;
    if (opts.reduced) n = Math.ceil(n / 4);
    for (var i = 0; i < n && parts.length < cap; i++) {
      var a = Math.random() * 6.283, sp = 40 + Math.random() * 140;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: 0, max: 0.5 + Math.random() * 0.5, kind: kind,
        col: col || '#fff', rot: Math.random() * 6, vr: (Math.random() - .5) * 12, sz: 3 + Math.random() * 3 });
    }
  }
  function float(textS, x, y, col, size, dur) { floats.push({ s: textS, x: x, y: y, c: col || C.ink, size: size || 22, t: 0, d: dur || 1.1 }); }
  R.addShake = function (px) { if (opts.reduced) return; shake = Math.max(shake, px); shakeT = 0.35; };
  var CONF = ['#e8862a', '#2a6fd6', '#f5c842', '#3aa6a0', '#d9472b'];

  R.onEvent = function (e, s) {
    switch (e.type) {
      case 'closed':
        stamps.push({ x: e.x, y: e.y - 30, t: 0 });
        planes.push({ x: e.x, y: e.y - 30, kind: e.kind, t: 0, vx: 60 + Math.random() * 80, vy: -160 - Math.random() * 80 });
        part(e.x, e.y - 30, 6, 'ink', '#a13a22');
        for (var i = 0; i < Math.min(3, Math.max(1, Math.round(e.reward / 8))); i++) stubs.push({ x: e.x, y: e.y - 30, t: -i * 0.08, d: 0.7 });
        break;
      case 'spitHit': part(e.x, e.y, 3, 'fleck', '#fff'); break;
      case 'splash': for (var c = 0; c < 14; c++) part(e.x, e.y, 1, 'conf', CONF[c % 5]); R.addShake(2); rings.push({ x: e.x, y: e.y, r: e.r, t: 0, d: 0.3, col: 'rgba(255,255,255,.6)' }); break;
      case 'lockHit': float('######', e.x, e.y - 10, C.blue, 14, 0.4); break;
      case 'pulse': rings.push({ x: e.x, y: e.y, r: e.r, t: 0, d: 0.6, col: 'rgba(120,200,255,.55)', grow: true }); break;
      case 'build': part(S.cellX(S.PADS[e.pad].col), 336, 5, 'spark', C.yellow); if (e.swap) float('SWAPPED +' + e.refund, e.x, e.y - 70, C.blue, 18); break;
      case 'upgrade': part(e.x, e.y - 40, 10, 'spark', C.yellow); float('LEVEL ' + e.level, e.x, e.y - 80, C.blue, 22); break;
      case 'plugin': part(S.cellX(S.PADS[e.pad].col), 336, 5, 'spark', C.yellow); if (e.tyrus) tyrusTrips.push({ from: e.from, to: e.pad, t: 0 }); break;
      case 'unplug': part(S.cellX(S.PADS[e.pad].col), 336, 3, 'spark', '#9aa0a8'); float('UNPLUGGED', e.x, e.y - 80, C.orange, 18); break;
      case 'leak': part(S.CORE.x, S.CORE.y, 10, 'toner', '#555'); R.addShake(4); break;
      case 'shivHit': R.addShake(5); part(e.x, e.y, 4, 'spark', '#fff'); break;
      case 'scream': burst = 1.0; R.addShake(8); for (var q = 0; q < 24; q++) part(100 + Math.random() * 1080, 80, 1, 'conf', '#ffffff'); break;
      case 'mbLand': if (e.first && e.inView) banner = { text: 'MONEY BAGS HAS LANDED!', t: 0 }; if (e.inView && !opts.reduced) mbFlash = { t: 0, first: !!e.first }; break; // beam-landing flash (white/green), off with reduced motion
      case 'waveStart': banner = { text: e.boss ? e.name : 'WAVE ' + e.wave + ': ' + e.name, t: 0, boss: e.boss }; break;
      case 'waveClear': float('WAVE CLEAR  +' + e.bonus + ' TICKETS', 640, 200, C.blue, 30, 2); break;
      case 'roundWon': if (e.key !== 'down') float('GOOD CATCH', 1000, 170, C.blue, 34, 1.6); part(1060, 120, 12, 'conf', C.yellow); break;
      case 'mistake': clickDrop = 1.2; R.addShake(10); break;
      case 'bossDefeated': for (var z = 0; z < 40; z++) part(Math.random() * 1280, 100 + Math.random() * 150, 1, 'conf', CONF[z % 5]); break;
      case 'paperjam': float('PAPER JAM!', e.x, e.y - 60, C.red, 26, 1.6); R.addShake(3); break;
      case 'overheat': float('OVERHEAT! JAMMED', e.x, e.y - 60, C.red, 22, 1.4); R.addShake(4); break;
      case 'unjam': if (e.by === 'shiv') float('CLEARED! +50', e.x, e.y - 60, C.green, 22); else if (e.by === 'coffee') float('COOLED DOWN', e.x, e.y - 60, C.blue, 20); break;
      case 'freeBuy': float('FREE!', e.x, e.y - 40, C.green, 24); break;
      case 'pickup': float(e.label ? e.label : e.kind === 'stub' ? '+5' : e.kind === 'pizza' ? '+25 PIZZA' : '+20% SCREAM', e.x, e.y - 40, C.blue, 22); part(e.x, e.y, 6, 'spark', C.yellow); break;
      case 'reveal': fx.push({ kind: 'tag', x: e.x, y: e.y - 40, t: 0 }); break;
      case 'bite': float('CHOMP', e.x, e.y - 60, C.ink, 20, 0.8); part(e.x, e.y - 30, 5, 'fleck', '#fff'); break;
      case 'buy': if (e.price) float('-' + e.price, e.x, e.y - 90, C.ink, 22); break;
      case 'refund': float('+' + e.amount + ' REFUND', e.x, e.y - 90, C.blue, 20); break;
      case 'cant': float(e.reason === 'one' ? 'ONLY ONE TYRUS' : 'NEED ' + e.need, e.x, e.y - 90, C.orange, 20); break;
      case 'locked': float('WAVE ' + e.wave, e.x, e.y - 90, C.orange, 20); break;
      case 'bonk': float('?', e.x + 18, e.y - 100, C.orange, 30, 0.6); break;
      case 'zipLand': part(e.x, e.y + 24, 10, 'dust', 'rgba(150,130,100,.8)'); part(e.x, e.y + 20, 4, 'spark', '#4aa3ff'); break;
      case 'streak': if (e.n >= 3) float(e.n >= 6 ? 'x3 STREAK' : 'x2 STREAK', e.x, e.y - 110, C.blue, 18); break;
      case 'land': lastLand = performance.now(); if (!opts.reduced) part(e.x, e.y + 24, 2, 'dust', 'rgba(120,100,80,.6)'); break;
      case 'drop': float('DROPPED', e.x, e.y - 60, C.orange, 18); break;
      case 'poof': part(e.x, e.y - 70, 6, 'dust', '#ccc'); break;
      case 'eatNote': float('NOM', e.x, e.y - 90, C.ink, 26); break;
      case 'turnaround': float('ALREADY FIXED IT', S.CORE.x - 80, S.CORE.y - 40, C.blue, 18, 1.5); break;
      case 'calledEarly': float('+15 EARLY', 1050, 60, C.blue, 20); break;
    }
  };

  // ---------------------------------------------------------------- item icons
  function drawItem(item, x, y, sc) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sc || 1, sc || 1);
    switch (item) {
      case 'goat': paper([-12, -14, 12, -14, 14, 16, -14, 16], C.kraft); text('CHOW', 0, 4, 8, C.ink, 'center', 'b'); circ(0, -6, 4, '#fff', '#999'); break;
      case 'beacon': box(-13, -12, 26, 26, C.kraft); circ(0, 0, 8, '#f2f2f2', '#888'); circ(0, 0, 2.5, C.blue); break;
      case 'shredder': box(-13, -12, 26, 26, C.kraft); box(-9, -6, 18, 5, '#333'); for (var i = 0; i < 4; i++) { ctx.fillStyle = CONF[i]; ctx.fillRect(-8 + i * 4, 2, 3, 5); } break;
      case 'lock': box(-13, -12, 26, 26, C.kraft); drawPadlock(0, 4, 0.5, false); break;
      case 'holdline': box(-13, -12, 26, 26, C.kraft); box(-8, -2, 16, 9, '#444'); paper([-9, -6, 9, -6, 7, -2, -7, -2], '#222'); break;
      case 'tyrus': box(-14, -6, 28, 18, C.red); paper([-6, -6, -6, -12, 6, -12, 6, -6], '#555', { shadow: 0 }); break;
      case 'coffee': drawCup(0, 14, 1); break;
      case 'shots': A.draw(ctx, 'cup_10shots', 0, 16, { h: 34, shadow: 2 }); break;
      case 'stamp': circ(0, 9, 13, C.red, '#7a2414', 2); box(-4, -14, 8, 18, '#6b4a2b'); circ(0, -15, 6, '#6b4a2b'); break;
      case 'click': drawStar(0, 0, 16, 9, 10, C.yellow); text('CLICK', 0, 0, 7, C.ink, 'center', 'b'); break;
      case 'deny': drawHand(0, 2, false); break;
      case 'approve': drawHand(0, 2, true); break;
      case 'phone': box(-14, 2, 28, 12, '#3a3f48', { lw: 1.5 }); paper([-15, -4, -9, -10, 9, -10, 15, -4, 11, 0, -11, 0], '#2b2f36'); circ(-11, -5, 4, '#2b2f36'); circ(11, -5, 4, '#2b2f36'); for (var pb = 0; pb < 3; pb++) box(-8 + pb * 6, 5, 4, 3, '#cfd6e0', { shadow: 0, lw: 0.5 }); break;
      case 'giftcard': for (var gc = 2; gc >= 0; gc--) { ctx.save(); ctx.rotate(-0.2 + gc * 0.2); box(-12, -16, 24, 16, ['#e94b3c', '#2fa36b', '#f5c842'][gc], { lw: 1.2, shadow: 1 }); box(-12, -11, 24, 3, '#fff', { shadow: 0, lw: 0 }); ctx.restore(); } text('$', 0, 6, 10, C.ink, 'center', 'd'); break;
      case 'reply': drawStar(0, 0, 16, 9, 10, '#bfe0ff'); text('REPLY', 0, 0, 7, C.ink, 'center', 'b'); break;
      case 'approve1': drawHand(0, 2, true); break;
      case 'usb': ctx.rotate(-0.4); box(-6, -16, 12, 24, '#3d6fd6', { lw: 1.5 }); box(-4, -22, 8, 7, '#d9dde3', { lw: 1 }); box(-5, 8, 10, 4, '#e9e9e4', { shadow: 0, lw: 0.8 }); ctx.rotate(0.4);
        ctx.fillStyle = '#fff8c8'; for (var sp = 0; sp < 3; sp++) { var sa = sp * 2.1 + 0.4; ctx.beginPath(); ctx.arc(Math.cos(sa) * 15, Math.sin(sa) * 15, 1.8, 0, 6.3); ctx.fill(); } break;
      case 'sticky': box(-13, -13, 26, 26, '#ffe066'); ctx.fillStyle = C.ink; for (var d = 0; d < 6; d++) { ctx.beginPath(); ctx.arc(-8 + d * 3.2, 0, 1.3, 0, 6.3); ctx.fill(); } break;
    }
    ctx.restore();
  }
  R.drawItem = function (c, item, x, y, sc) { var keep = ctx; ctx = c; drawItem(item, x, y, sc); ctx = keep; };
  function drawCup(x, y, sc) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
    paper([-8, -24, 8, -24, 6, 0, -6, 0], '#fbfbf6', { lw: 1.5 });
    paper([-7.5, -16, 7.5, -16, 6.6, -8, -6.6, -8], '#8a5a34', { shadow: 0, lw: 1 });
    paper([-9, -27, 9, -27, 9, -23, -9, -23], '#e9e9e4', { shadow: 0, lw: 1 });
    ctx.restore();
  }
  function drawStar(x, y, r1, r2, n, col) {
    var pts = []; for (var i = 0; i < n * 2; i++) { var r = i % 2 ? r2 : r1, a = i / (n * 2) * 6.283 - 1.57; pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r); }
    paper(pts, col);
  }
  function drawHand(x, y, thumb) {
    if (thumb) {
      paper([x - 10, y - 2, x + 6, y - 2, x + 8, y + 12, x - 10, y + 12], '#e8b38a');
      paper([x - 4, y - 2, x - 6, y - 16, x, y - 17, x + 2, y - 2], '#e8b38a');
    } else {
      paper([x - 10, y - 4, x + 10, y - 4, x + 9, y + 12, x - 9, y + 12], '#e8b38a');
      for (var f = 0; f < 4; f++) paper([x - 9 + f * 5, y - 4, x - 9 + f * 5, y - 16 + Math.abs(f - 1.5) * 2, x - 5 + f * 5, y - 16 + Math.abs(f - 1.5) * 2, x - 5 + f * 5, y - 4], '#e8b38a', { shadow: 0, lw: 1 });
      paper([x + 10, y + 2, x + 16, y - 6, x + 18, y - 4, x + 11, y + 8], '#e8b38a', { shadow: 0, lw: 1 });
    }
  }
  function drawPadlock(x, y, sc, open) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
    ctx.lineWidth = 7; ctx.strokeStyle = '#8f949c';
    ctx.beginPath(); ctx.arc(0, -16 - (open ? 8 : 0), 13, Math.PI, 0); ctx.stroke();
    box(-19, -16, 38, 30, '#e0b23c', { lw: 2 });
    ctx.fillStyle = C.ink; ctx.font = '700 9px ' + FB; ctx.textAlign = 'center'; ctx.fillText('2-STEP', 0, 2);
    circ(0, 7, 3, '#5a4a1a');
    ctx.restore();
  }

  // ---------------------------------------------------------------- towers
  function cableFor(kind) {
    return { goat: [], beacon: [10, 6], shredder: [2, 5], lock: 'zig', holdline: 'double', tyrus: 'chain' }[kind];
  }
  function drawCable(x, y0, y1, kind, live, now) {
    var pat = cableFor(kind), col = live ? '#2a2f3a' : '#6e7078';
    ctx.save(); ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x + 2, y0 + 2); ctx.lineTo(x + 2, y1 + 2); ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = 3;
    if (pat === 'zig') { ctx.beginPath(); ctx.moveTo(x, y0); for (var y = y0; y < y1; y += 8) ctx.lineTo(x + ((y - y0) / 8 % 2 ? 4 : -4), y); ctx.lineTo(x, y1); ctx.stroke(); }
    else if (pat === 'double') { ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 3, y0); ctx.lineTo(x - 3, y1); ctx.moveTo(x + 3, y0); ctx.lineTo(x + 3, y1); ctx.stroke(); }
    else if (pat === 'chain') { ctx.lineWidth = 2; for (var c = y0; c < y1; c += 9) { ctx.beginPath(); ctx.ellipse(x, c + 4, 3, 5, 0, 0, 6.3); ctx.stroke(); } }
    else { if (pat && pat.length) ctx.setLineDash(pat); ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke(); }
    ctx.restore();
  }

  function drawHerdGoat(x, y, t, now, grey, flip) {
    var chew = Math.sin(now * 6 + x) > 0.3 ? 1.5 : 0;
    var spit = t && t.fireT < 0.15;
    var body = grey ? '#a9abb0' : '#f7f5ee', edge = grey ? '#6a6c72' : '#8e8a80';
    ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1);
    if (grey) { // asleep: lying down, legs folded
      paper([-22, -16, 18, -18, 22, -2, -22, -2], body, { edge: edge });
      paper([14, -28, 30, -30, 32, -16, 16, -12], body, { edge: edge });
      text('z', 34, -40, 14, '#ddd', 'center'); text('z', 42, -52, 10, '#ddd', 'center');
      ctx.restore(); return;
    }
    for (var l = 0; l < 4; l++) box(-18 + l * 11, -14, 5, 14, '#d9d5c8', { shadow: 1, edge: edge, lw: 1 });
    paper([-24, -38, 18, -40, 22, -16, -22, -14], body, { edge: edge });
    paper([-14, -36, 10, -38, 12, -20, -12, -18], '#2b2b2f', { shadow: 0, lw: 1 }); // tiny shirt
    ctx.fillStyle = '#f5c842'; ctx.font = '700 7px ' + FB; ctx.textAlign = 'center'; ctx.fillText('TRAINEE', -1, -26);
    var hx = spit ? 24 : 18, hy = spit ? -44 : -48;
    paper([hx - 6, hy - 10, hx + 12, hy - 12, hx + 16, hy + 4 + chew, hx - 2, hy + 8], body, { edge: edge });
    paper([hx - 4, hy - 10, hx - 8, hy - 22, hx, hy - 12], '#cfc8b4', { shadow: 0, lw: 1 });
    paper([hx + 4, hy - 11, hx + 4, hy - 24, hx + 9, hy - 12], '#cfc8b4', { shadow: 0, lw: 1 });
    circ(hx + 7, hy - 3, 1.6, C.ink);
    if (spit) circ(hx + 17, hy + 1, 3, '#fff', '#aaa');
    ctx.restore();
  }

  function drawTowerBody(t, i, now) {
    var P = S.PADS[i], x = P.x, y = P.y + 22, grey = t.unplugged;
    var sy = 1;
    if (t.popT < 0.18) sy = opts.reduced ? 1 : Math.max(0.05, easeBack(t.popT / 0.18));
    ctx.save(); ctx.translate(x, y); ctx.scale(1, sy); ctx.translate(-x, -y);
    if (opts.reduced && t.popT < 0.1) ctx.globalAlpha = t.popT / 0.1;
    var L = t.kind;
    if (L === 'goat') {
      if (t.nando) {
        var name = 'goatnando_idle';
        if (R.screamT > 0) name = 'goatnando_scream';
        else if (t.fireT < 0.15) name = 'goatnando_spit';
        else if (Math.sin(now * 3.1) > 0.2) name = 'goatnando_chew';
        if (grey) A.draw(ctx, 'goatnando_idle', x, y, { h: 80, variant: 'g', sy: 0.72, flip: false });
        else A.draw(ctx, name, x, y, { h: 82 });
      } else drawHerdGoat(x, y, t, now, grey);
    } else if (L === 'beacon') {
      var lamp = !grey && (now % 1 < 0.5 || t.fireT < 0.2);
      box(x - 3, y - 70, 6, 70, grey ? '#777' : '#ddd', { shadow: 2 });
      box(x - 14, y - 6, 28, 6, '#888', { shadow: 2 });
      ctx.save(); if (grey) { ctx.translate(x, y - 70); ctx.rotate(0.5); ctx.translate(-x, -(y - 70)); }
      paper([x - 22, y - 76, x + 22, y - 76, x + 18, y - 64, x - 18, y - 64], grey ? '#999' : '#f4f4f0');
      circ(x, y - 70, 3.5, lamp ? '#5ab7ff' : '#4a4e55');
      ctx.restore();
    } else if (L === 'shredder') {
      var kick = t.fireT < 0.12 && !grey;
      box(x - 26, y - 50, 52, 50, grey ? '#7a7d84' : '#545a66');
      box(x - 28, y - 58 - (kick ? 8 : 0), 56, 10, grey ? '#8a8d93' : '#6b7280');
      box(x - 16, y - 32, 32, 4, '#1c1c1c', { shadow: 0 });
      if (grey) paper([x - 10, y - 62, x + 8, y - 62, x + 10, y - 48, x - 12, y - 48], '#fff', { shadow: 0, lw: 1 });
      else for (var c = 0; c < 4; c++) { ctx.fillStyle = CONF[c]; ctx.fillRect(x - 14 + c * 8, y - 24, 4, 7); }
    } else if (L === 'lock') {
      ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, y - 40); ctx.lineTo(x - 18, y); ctx.moveTo(x, y - 40); ctx.lineTo(x + 18, y); ctx.moveTo(x, y - 40); ctx.lineTo(x, y); ctx.stroke();
      if (grey) ctx.globalAlpha *= 0.7;
      drawPadlock(x, y - 46, 1, grey || t.fireT < 0.12);
    } else if (L === 'holdline') {
      box(x - 4, y - 34, 8, 34, '#8b8f96', { shadow: 2 });
      paper([x - 24, y - 36, x + 24, y - 36, x + 20, y - 52, x - 20, y - 52], grey ? '#666' : '#33363d');
      var lift = !grey && t.fireT < 1.0 ? 14 : 0;
      paper([x - 24, y - 56 - lift, x + 24, y - 56 - lift, x + 20, y - 50 - lift, x - 20, y - 50 - lift], grey ? '#555' : '#22252b');
      if (grey) { ctx.strokeStyle = '#444'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 22, y - 50); ctx.quadraticCurveTo(x + 34, y - 30, x + 28, y - 10); ctx.stroke(); }
      box(x - 16, y - 30, 32, 10, '#fff3b0', { shadow: 1, lw: 1 });
      ctx.fillStyle = C.ink; ctx.font = '700 6.5px ' + FB; ctx.textAlign = 'center'; ctx.fillText('KNOWN NUMBERS', x, y - 24.5);
      circ(x + 15, y - 44, 2.5, !grey && t.fireT < 1 ? '#5ab7ff' : '#444');
    } else if (L === 'tyrus') {
      // folding bench + Tyrus (he slides off to fix things; drawn by the trip effect while away)
      box(x - 30, y - 30, 60, 6, '#b48a5a'); box(x - 26, y - 24, 4, 24, '#7a5b3e', { shadow: 1 }); box(x + 22, y - 24, 4, 24, '#7a5b3e', { shadow: 1 });
      circ(x - 14, y - 34, 6, '#c8c0a8', '#7a7058'); circ(x - 14, y - 34, 2.5, '#7a5b3e');
      var away = false; for (var q = 0; q < tyrusTrips.length; q++) if (tyrusTrips[q].from === i) away = true;
      if (!away) A.draw(ctx, now % 6 < 1.2 ? 'tyrus_fix' : 'tyrus_idle', x + 6, y, { h: 84 });
    }
    ctx.restore();
    // level cups beside the tower
    if (t.level === 2) drawCup(x + 30, y, 0.8);
    if (t.level === 3) A.draw(ctx, 'cup_10shots', x + 32, y + 4, { h: 32, shadow: 2 });
    if (grey) {
      // UNPLUGGED: grey tint AND dangling cable AND the word AND a bouncing jack (13: never colour alone)
      ctx.save(); ctx.translate(x - 45, y - 96 + Math.sin(now * 3) * 2); ctx.rotate(-0.05);
      box(0, 0, 90, 22, '#2b2b2b', { lw: 1 });
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, 90, 22); ctx.clip(); ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 5;
      for (var st = -20; st < 110; st += 12) { ctx.beginPath(); ctx.moveTo(st, 22); ctx.lineTo(st + 22, 0); ctx.stroke(); } ctx.restore();
      text('UNPLUGGED', 45, 11.5, 12, '#fff', 'center');
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------- enemies
  var KRIS_H = { copy: 64, chair: 54, unplug: 70, forty: 72, spoof: 66, replyall: 66, mini: 36 };
  function drawEnemy(e, now) {
    var x = e.x, y = e.y + 22;
    var moving = e.stunT <= 0 && e.holdT <= 0;
    var fr = moving ? Math.floor((now * (e.type === 'mini' ? 10 : 6) + e.wob) % 4) : 0;
    var lean = e.lean > 0 ? -0.1 : 0;
    var flash = e.flash > 0 ? 0.85 : 0;
    if (e.type === 'phish') {
      var wob = Math.sin(now * 14 + e.wob) * 4;
      ctx.save(); ctx.translate(x, y - 18 + wob); ctx.rotate(Math.sin(now * 9 + e.wob) * 0.15);
      paper([-14, -9, 10, -9, 16, 0, 10, 9, -14, 9], flash ? '#fff' : '#f1f4fb', { edge: '#6a7894' });
      ctx.strokeStyle = '#6a7894'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-14, -9); ctx.lineTo(-2, 1); ctx.lineTo(10, -9); ctx.stroke();
      paper([-14, 0, -24, -8, -22, 0, -24, 8], '#c7d0e2', { shadow: 0, lw: 1 });
      ctx.strokeStyle = '#8a8f9a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(-26, 4, 4, -1.5, 2.6); ctx.stroke();
      circ(8, -2, 1.6, C.ink);
      ctx.restore();
    } else {
      var h = KRIS_H[e.type] || 64, name = 'kris_zombie_walk_' + fr, bob = 0;
      if (e.type === 'spoof' && !e.revealed) { name = 'kris_zombie_hit'; bob = Math.abs(Math.sin(now * 7 + e.wob)) * -3; }
      if (e.type === 'chair') {
        // rolling chair (drawn in code), delighted copy riding it
        box(x - 18, y - 52, 36, 26, '#4a4f5c', { seed: e.id });
        A.draw(ctx, 'kris_zombie_hit', x, y - 10, { h: 50, flash: flash, rot: lean });
        box(x - 20, y - 22, 40, 8, '#3a3e48', { seed: e.id + 1 });
        box(x - 2, y - 14, 4, 8, '#333', { shadow: 0 });
        ctx.strokeStyle = '#333'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 14, y - 4); ctx.lineTo(x + 14, y - 4); ctx.stroke();
        circ(x - 14, y - 2, 3, '#222'); circ(x + 14, y - 2, 3, '#222'); circ(x, y - 2, 3, '#222');
      } else {
        A.draw(ctx, name, x, y + bob, { h: h, flash: flash, rot: lean, shadow: 3 });
      }
      if (e.type === 'unplug') {
        ctx.strokeStyle = '#2a6fd6'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(x - 12, y - h * 0.62, 9, 6, 0.4, 0, 6.3); ctx.stroke();
        ctx.strokeStyle = '#f5c842'; ctx.beginPath(); ctx.ellipse(x - 10, y - h * 0.6, 7, 4, 0.4, 0, 6.3); ctx.stroke();
      } else if (e.type === 'forty' && e.shield) {
        var dots = e.shieldHits === 0 ? 40 : e.shieldHits === 1 ? 26 : 13;
        ctx.save(); ctx.translate(x + 10, y - h * 0.5); ctx.rotate(-0.08);
        box(-32, -11, 64, 22, '#fffdf4', { lw: 1.5 });
        ctx.fillStyle = C.ink;
        for (var d = 0; d < dots; d++) { ctx.beginPath(); ctx.arc(-29 + (d % 20) * 3, -4 + Math.floor(d / 20) * 8, 1.1, 0, 6.3); ctx.fill(); }
        ctx.restore();
      } else if (e.type === 'spoof' && !e.revealed) {
        ctx.save(); ctx.setLineDash([3, 4]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, y - h / 2, 26, h / 2 + 6, 0, 0, 6.3); ctx.stroke(); ctx.restore();
        ctx.save(); ctx.translate(x + 4, y - h * 0.55 + bob); ctx.rotate(0.06);
        box(-18, -10, 36, 20, '#fff', { lw: 1.5 });
        ctx.fillStyle = C.red; ctx.fillRect(-18, -10, 36, 5);
        ctx.fillStyle = C.ink; ctx.font = '700 5.5px ' + FB; ctx.textAlign = 'center'; ctx.fillText('TOTALLY', 0, 1); ctx.fillText('THE BOSS', 0, 7);
        ctx.restore();
      } else if (e.type === 'replyall') {
        for (var n = 0; n < 5; n++) {
          ctx.save(); ctx.translate(x + 6 + Math.sin(now * 3 + n) * 1.5, y - h - 2 - n * 8); ctx.rotate((n % 2 ? 0.08 : -0.06));
          box(-12, -4, 24, 9, '#fbfbf6', { shadow: 1, lw: 1 });
          ctx.fillStyle = C.red; ctx.font = '700 6px ' + FB; ctx.textAlign = 'center'; ctx.fillText('RE:', 0, 3);
          ctx.restore();
        }
      }
    }
    // status cues
    if (e.holdT > 0) { ctx.save(); ctx.translate(x + 16, y - 78); box(-15, -10, 30, 18, '#fff', { lw: 1 }); text('...', -3, -2, 12, C.ink); text('♪', 9, -2, 10, C.blue, 'center', 'b'); ctx.restore(); }
    if (e.stunT > 0) { for (var st = 0; st < 3; st++) { var a = now * 5 + st * 2.1; drawStar(x + Math.cos(a) * 14, y - 70 + Math.sin(a) * 4, 5, 2.4, 5, C.yellow); } }
    if (e.buffer && e.slowT > 0) { ctx.save(); ctx.strokeStyle = '#5ab7ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y - 70, 7, now * 8, now * 8 + 4.5); ctx.stroke(); ctx.restore(); }
    if (e.hp < e.maxHp && (e.type !== 'spoof' || e.revealed)) {
      var f = Math.max(0, e.hp / e.maxHp), bw = e.type === 'phish' ? 22 : 32, by = e.type === 'phish' ? y - 34 : y - (KRIS_H[e.type] || 64) - 10;
      ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(x - bw / 2 - 1, by - 1, bw + 2, 6);
      ctx.fillStyle = '#fbf3dc'; ctx.fillRect(x - bw / 2, by, bw * f, 4);
    }
  }

  function drawWindups(s, now) {
    for (var i = 0; i < s.enemies.length; i++) {
      var e = s.enemies[i];
      if (e.windT > 0 && e.windPad >= 0) {
        var P = S.PADS[e.windPad];
        ctx.save(); ctx.setLineDash([6, 6]); ctx.lineDashOffset = -now * 30; ctx.strokeStyle = C.orange; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(e.x, e.y - 30); ctx.lineTo(P.x, P.y - 20); ctx.stroke(); ctx.restore();
        ctx.save(); ctx.translate(P.x - 24, P.y - 86 + Math.sin(now * 12) * 2);
        paper([0, 0, 22, 0, 22, 22, 0, 22], C.orange, { lw: 1.5 }); text('!', 11, 12, 18, '#fff');
        ctx.restore();
      }
    }
  }

  // ---------------------------------------------------------------- hallway
  function walker(x, y, variant, dir, now, fingerUp, frozen) {
    var shirts = ['#c0504d', '#4f81bd', '#9bbb59'], step = frozen ? 0 : Math.sin(now * 9 + x * 0.05) * 3;
    ctx.save(); ctx.translate(x, y + 23); if (dir < 0) ctx.scale(-1, 1);
    box(-7, -18, 5, 18 + step * 0.3, '#3a3a40', { shadow: 1, lw: 1 }); box(2, -18, 5, 18 - step * 0.3, '#3a3a40', { shadow: 1, lw: 1 });
    paper([-11, -44, 11, -44, 12, -16, -12, -16], shirts[variant % 3]);
    circ(0, -52, 10, '#e2c3a0', '#a07f5e', 2);
    if (frozen) { circ(-3, -53, 2.5, '#fff', C.ink); circ(4, -53, 2.5, '#fff', C.ink); }
    if (fingerUp) { box(10, -58, 4, 16, '#e2c3a0', { shadow: 1, lw: 1 }); }
    ctx.restore();
  }
  function drawHazard(h, now, frozen) {
    var x = h.x, y = h.y;
    if (h.kind === 'cart') {
      ctx.save(); ctx.translate(x, y);
      var pushX = -h.dir * 72;
      walker(pushX + x - x, 0 - 23 + 23, h.variant + 1, h.dir, now, false, frozen);
      box(-62, -2, 124, 10, '#7d8590');
      if (R.opts.winter) {
        paper([-50, -2, 50, -2, 46, -24, -46, -24], '#7b4a2a'); for (var c = 0; c < 6; c++) circ(-40 + c * 16, -14, 3, c % 2 ? C.red : C.green);
        paper([-50, -26, 50, -26, 44, -30, -44, -30], '#f4efe2', { shadow: 0, lw: 1 });
      } else for (var l = 0; l < 3; l++) box(-52 + l * 4, -12 - l * 9, 96, 8, ['#555b66', '#636a76', '#4d535d'][l], { seed: h.id + l, shadow: 1, lw: 1 });
      var wob = frozen ? 0 : Math.sin(now * 20) * 1.5;
      circ(-48, 14, 6, '#222'); circ(48, 14 + wob, 6, '#222'); circ(0, 14, 5, '#222');
      ctx.restore();
    } else if (h.kind === 'chain') {
      for (var i = 0; i < 3; i++) {
        var ex = x - 64 + i * 64;
        if (i < 2) { ctx.strokeStyle = '#777'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ex + 26, y); ctx.lineTo(ex + 38, y); ctx.stroke(); }
        ctx.save(); ctx.translate(ex, y + (frozen ? 0 : Math.sin(now * 8 + i) * 2));
        paper([-28, -20, 28, -20, 28, 20, -28, 20], '#fbfbf6', { edge: '#6a6a70' });
        ctx.strokeStyle = '#9a9aa2'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-28, -20); ctx.lineTo(0, 4); ctx.lineTo(28, -20); ctx.stroke();
        text('RE:', 0, 10, 14, C.red);
        ctx.restore();
      }
    } else if (h.kind === 'buffer') {
      ctx.save(); ctx.translate(x + (frozen ? 0 : Math.sin(now * 40) * 0.8), y);
      ctx.strokeStyle = '#555'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-h.dir * 10, 0); ctx.lineTo(-h.dir * 40, -34); ctx.stroke();
      box(-h.dir * 48 - 8, -40, 16, 6, '#333', { shadow: 1 });
      paper([-40, 4, 40, 4, 34, -14, -34, -14], '#c8473a');
      paper([-44, 6, 44, 6, 44, 16, -44, 16], '#555b66');
      text('BUFF', 0, -5, 9, '#fff');
      ctx.restore();
    } else if (h.kind === 'question') {
      walker(x, y, h.variant, h.dir, now, true, frozen);
    } else if (h.kind === 'adan') {
      ctx.save(); ctx.translate(x, y);
      ctx.strokeStyle = '#333'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-18, 20); ctx.lineTo(18, 20); ctx.moveTo(0, 8); ctx.lineTo(0, 20); ctx.stroke();
      circ(-18, 21, 3.5, '#222'); circ(18, 21, 3.5, '#222'); circ(0, 22, 3.5, '#222');
      A.draw(ctx, 'adan_boss_idle', 0, 14, { h: 96, flip: h.dir > 0 });
      ctx.restore();
    } else if (h.kind === 'card') {
      ctx.save(); ctx.translate(x + (frozen ? 0 : Math.sin(now * 50) * 1.2), y);
      box(-30, -18, 60, 36, '#fff', { edge: '#2a6fd6', lw: 2 });
      ctx.fillStyle = C.ink; ctx.font = '700 9px ' + FB; ctx.textAlign = 'center'; ctx.fillText('Approve', 0, -4); ctx.fillText('sign-in?', 0, 8);
      ctx.restore();
    }
  }

  function drawPickup(p, now) {
    var x = S.cellX(p.col), y = S.ROW_Y[p.row], bob = Math.sin(now * 4 + p.col) * 2;
    if (p.t < 2 && Math.floor(p.t * 3) % 2 === 0) ctx.globalAlpha = 0.4;
    ctx.save(); ctx.translate(x, y + bob);
    if (p.kind === 'stub') { paper([-14, -9, 14, -9, 12, -3, 14, 3, 14, 9, -14, 9], '#ffd28a'); ctx.setLineDash([2, 2]); ctx.strokeStyle = '#a2723a'; ctx.beginPath(); ctx.moveTo(6, -9); ctx.lineTo(6, 9); ctx.stroke(); ctx.setLineDash([]); text('5', -3, 0, 12, C.ink); }
    else if (p.kind === 'pizza') { box(-16, -12, 32, 24, '#fbfbf6'); ctx.strokeStyle = '#bbb'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-6, -16); ctx.quadraticCurveTo(-2, -24, -8, -30); ctx.stroke(); text('PIZZA', 0, 1, 8, C.red, 'center', 'b'); }
    else if (p.kind === 'spool') { circ(0, 0, 15, '#4aa3ff', '#2a2622'); circ(0, 0, 8, '#fffaf0', '#2a2622'); circ(0, 0, 3, '#2a2622'); ctx.strokeStyle = '#2a2622'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(13, 6); ctx.quadraticCurveTo(24, 12, 20, -2); ctx.stroke(); text('CABLE', 0, 24, 9, C.blue, 'center', 'b'); }
    else if (p.kind === 'bell') { paper([-10, 8, -7, -8, 0, -13, 7, -8, 10, 8], '#d4a73a'); circ(0, 10, 3, '#8a6a1c'); }
    ctx.restore(); ctx.globalAlpha = 1;
    if (Math.floor(now * 2 + p.col) % 3 === 0) drawStar(x + 14, y - 12 + bob, 4, 1.6, 4, '#fff');
  }

  // ---------------------------------------------------------------- Shiv
  function drawShiv(s, now) {
    var sh = s.shiv, x = S.shivX(s), feet, sx = 1, sy = 1, rot = 0, name = 'shiv_idle', alpha = 1;
    var hopF = sh.hop ? Math.min(1, sh.hop.t / sh.hop.dur) : 0;
    if (sh.hop) {
      feet = lerp(S.ROW_Y[sh.hop.fr], S.ROW_Y[sh.hop.tr], hopF) + 26 - (sh.hop.slide ? 0 : Math.sin(hopF * Math.PI) * 10);
      name = 'shiv_walk_' + (Math.floor(hopF * 3.99) % 4);
      if (!opts.reduced) { if (hopF < 0.15) { sy = 0.85; sx = 1.1; } else { sy = 1.1; sx = 0.94; } }
      if (sh.hop.slide) rot = 0.25 * sh.face;
    } else {
      feet = S.ROW_Y[sh.row] + 26;
      var since = (performance.now() - lastLand) / 1000;
      if (since < 0.08 && !opts.reduced) { sy = 0.8; sx = 1.15; }
    }
    if (sh.stunT > 0) {
      if (sh.soft) name = 'shiv_stunned';
      else {
        var tot = s.relaxed ? 0.6 : 0.9, f = 1 - sh.stunT / tot;
        if (sh.knockFrom != null && f < 0.35) feet = lerp(S.ROW_Y[sh.knockFrom], S.ROW_Y[sh.row], f / 0.35) + 26;
        if (f < 0.35) rot = (opts.reduced ? 0 : f / 0.35 * 6.283);
        else if (f < 0.8) { sy = 0.3; sx = 1.2; }
        else { sy = 0.3 + (f - 0.8) / 0.2 * 0.7; }
        name = 'shiv_stunned';
        if (f >= 0.35 && f < 0.8) drawStar(x + 18, feet - 30, 7, 3, 5, C.yellow);
      }
    }
    if (sh.invT > 0 && sh.stunT <= 0 && Math.floor(now * 6) % 2 === 0) alpha = 0.45; // 3 flashes a second, no more
    var shake = sh.bonkT > 0 ? Math.sin(sh.bonkT * 40) * 4 : 0;
    if (sh.streak >= 6 && sh.hop && !opts.reduced) A.draw(ctx, name, x - sh.face * 14, feet, { h: 76, alpha: 0.25, shadow: 0 });
    A.draw(ctx, name, x + shake, feet, { h: 76, sx: sx * (sh.face < 0 && name.indexOf('walk') >= 0 ? -1 : 1), sy: sy, rot: rot, alpha: alpha, shadow: sh.hop ? 8 : 3 });
    // carried item on a paper tab above his head
    if (sh.carry && (sh.stunT <= 0 || sh.soft)) {
      var cy = feet - 100 + Math.sin(now * 5) * 2;
      box(x - 20, cy - 20, 40, 40, '#fffaf0', { lw: 1.5 });
      drawItem(sh.carry.item, x, cy, 1);
    }
    // streak stars
    var st = Math.min(3, sh.streak);
    for (var i = 0; i < st; i++) drawStar(x - 14 + i * 14, feet - 86 - (sh.carry ? 44 : 0), 5, 2.2, 5, '#fff');
    if (sh.streak >= 3) text(sh.streak >= 6 ? 'x3' : 'x2', x + 30, feet - 86 - (sh.carry ? 44 : 0), 14, C.blue, 'center', 'd', 3);
    // speech bubble on a soft hit
    if (sh.bubble && sh.stunT > 0) {
      ctx.font = '700 15px ' + FB; var tw = ctx.measureText(sh.bubble).width + 20, bx = Math.max(4, Math.min(W - tw - 4, x - tw / 2)), by = feet - 120;
      box(bx, by, tw, 28, '#fff', { lw: 1.5 });
      paper([x - 6, by + 28, x + 6, by + 28, x, by + 38], '#fff', { shadow: 0, lw: 1.5 });
      text(sh.bubble, bx + tw / 2, by + 14, 15, C.ink, 'center', 'b');
    }
    // shelf name when standing in the closet
    if (sh.row === 5 && !sh.hop) {
      var sl = S.SHELVES[Math.floor(sh.col / 2)];
      var lab = sl.item === 'answer' ? (s.boss && s.boss.items ? 'ANSWER SHELF' : 'ANSWER SHELF (BOSS ONLY)') : sl.label + (s.wave >= sl.unlock ? '  ' + sl.price + (sl.note ? ' - ' + sl.note : '') : '  LOCKED');
      ctx.font = '22px ' + FD; var lw = ctx.measureText(lab).width + 24, lx = Math.max(4, Math.min(W - lw - 4, x - lw / 2));
      var ly = sh.carry ? 540 : 600;
      box(lx, ly, lw, 32, '#fffaf0', { lw: 1.5 });
      text(lab, lx + lw / 2, ly + 17, 22, C.ink);
    }
    // the hint after two failed rounds: Shiv glances at the right item
    var b = s.boss;
    if (b && b.items && b.fails >= 2 && sh.row === 5 && b.cfg.right) {
      var side = b.items[0] === b.cfg.right ? 0 : 1, tx = 8 * 64 + side * 128 + 64;
      if (Math.abs(tx - x) > 20) { ctx.save(); ctx.translate(x, feet - 64); ctx.scale(tx > x ? 1 : -1, 1); paper([8, -4, 20, -4, 20, -9, 30, 0, 20, 9, 20, 4, 8, 4], C.blue, { lw: 1 }); ctx.restore(); }
    }
  }

  // ---------------------------------------------------------------- closet shelves
  function drawShelves(s, now) {
    var carrying = !!s.shiv.carry;
    for (var i = 0; i < 10; i++) {
      var sl = S.SHELVES[i], x = i * 128 + 64, y = 690;
      if (sl.item === 'answer') {
        var b = s.boss, it = b && b.items ? b.items[sl.side] : null;
        if (it) {
          var pulse = 1 + Math.sin(now * 5) * 0.05;
          box(x - 56, 648, 112, 52, '#fffaf0', { lw: 2, seed: i * 3 + (b.roundId || 0) });
          drawItem(it, x - 30, 672, 1.3 * pulse);
          text(S.ANSWER_ITEMS[it].label, x + 18, 674, it === 'click' || it === 'approve' ? 13 : 16, C.ink, 'center', 'd');
          text('FREE', x + 18, 692, 11, C.blue, 'center', 'b');
        } else if (i === 4) {
          text(b && b.active ? 'ANSWER SHELF' : '', 8 * 64 + 128, 672, 14, 'rgba(255,255,255,.5)');
        }
        continue;
      }
      if (s.wave < sl.unlock) {
        // taped-up cardboard box with the wave number on it
        box(x - 34, 652, 68, 46, C.kraft, { seed: i * 11 });
        paper([x - 34, 670, x + 34, 666, x + 34, 676, x - 34, 680], '#e9d9a8', { shadow: 0, lw: 1 });
        text('WAVE ' + sl.unlock, x, 690, 12, C.ink);
        continue;
      }
      var afford = s.tickets >= sl.price && !(sl.item === 'tyrus' && hasTyrus(s));
      drawItem(sl.item, x - 22, 676, 1.35);
      box(x + 2, 658, 52, 26, afford ? '#fffaf0' : '#cfc7b4', { lw: 1.5, seed: i });
      text(String(sl.price), x + 28, 672, 20, afford ? C.ink : '#6a6458');
      if (sl.item === 'tyrus' && hasTyrus(s)) text('PLACED', x + 28, 694, 10, '#fff', 'center', 'b');
    }
    void carrying;
  }
  function hasTyrus(s) { for (var i = 0; i < 9; i++) if (s.towers[i] && s.towers[i].kind === 'tyrus') return true; return false; }

  function jackValid(s, i, item) {
    var t = s.towers[i];
    if (S.TOWERS[item]) return !t || (t.kind !== item && !t.nando);
    if (item === 'coffee') return t && t.level === 1;
    if (item === 'shots') return t && t.level === 2;
    if (item === 'sticky') return i === S.NANDO_PAD;
    return false;
  }

  function drawAisle(s, now) {
    var carry = s.shiv.carry ? s.shiv.carry.item : null;
    for (var i = 0; i < 9; i++) {
      var P = S.PADS[i], x = S.cellX(P.col), t = s.towers[i], y = 330;
      var bounce = t && t.unplugged ? Math.abs(Math.sin(now * 6)) * -5 : 0;
      box(x - 15, y - 12 + bounce, 30, 26, '#e9e6de', { lw: 1.5, seed: i * 5 });
      ctx.fillStyle = '#2a2a2a'; ctx.fillRect(x - 6, y - 5 + bounce, 12, 9);
      if (t && !t.unplugged) { circ(x + 10, y - 7 + bounce, 3.5, '#4aa3ff', '#1d4f8f'); }
      if (t && t.unplugged) {
        if (Math.floor(now * 3) % 2 === 0) A.draw(ctx, 'prop_sparks', x, y + 4 + bounce, { h: 20, shadow: 0 });
        drawStar(x + 12, y - 16 + bounce, 8, 3.5, 4, C.orange);
      }
      if (carry && jackValid(s, i, carry)) {
        var a = 0.5 + 0.5 * Math.sin(now * 6);
        ctx.strokeStyle = 'rgba(42,111,214,' + (0.35 + 0.5 * a) + ')'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 20 + a * 4, 0, 6.3); ctx.stroke();
        // tick mark: good is blue with a tick (13)
        ctx.strokeStyle = C.blue; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x - 5, y - 26); ctx.lineTo(x - 1, y - 22); ctx.lineTo(x + 6, y - 31); ctx.stroke();
      }
    }
    if (s.boss && s.boss.active) {
      var ax = S.cellX(S.ADAN_COL);
      box(ax - 22, 318, 44, 26, '#fffaf0', { lw: 1.5 });
      text('ADAN', ax, 331, 12, C.ink);
      var need = carry && s.boss.cfg && carry === s.boss.cfg.right;
      if (need) { var a2 = 0.5 + 0.5 * Math.sin(now * 6); ctx.strokeStyle = 'rgba(42,111,214,' + (0.4 + 0.5 * a2) + ')'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(ax, 331, 24 + a2 * 4, 0, 6.3); ctx.stroke(); }
      ctx.strokeStyle = '#2a2f3a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ax, 318); ctx.lineTo(ax, 190); ctx.stroke();
    }
  }

  // ---------------------------------------------------------------- core switch + boss desk
  function drawCore(s, now) {
    var x = S.CORE.x, y = S.CORE.y;
    box(x - 26, y - 82, 58, 160, '#2b3036', { seed: 77, shadow: 4 });
    text('CORE', x + 3, y - 70, 11, '#cfd4da');
    var lit = Math.ceil(s.uptime / 10);
    for (var i = 0; i < 10; i++) {
      var on = i < lit;
      circ(x - 10, y + 66 - i * 13, 4.5, on ? '#5ab7ff' : '#3d4249', on ? '#bfe3ff' : '#222');
      box(x - 2, y + 62 - i * 13, 26, 7, '#1c2025', { shadow: 0, lw: 1 });
      if (on && Math.floor(now * 7 + i * 3) % 5 === 0) circ(x + 18, y + 65 - i * 13, 1.6, '#9fe38a');
    }
    if (s.uptime < 30) {
      // danger: dark with stripes, pulsing (not colour alone)
      var a = 0.3 + 0.3 * Math.sin(now * 6.28);
      ctx.save(); ctx.globalAlpha = a; ctx.strokeStyle = '#111'; ctx.lineWidth = 6;
      for (var st = 0; st < W; st += 24) { ctx.beginPath(); ctx.moveTo(st, 66); ctx.lineTo(st + 10, 60); ctx.stroke(); ctx.beginPath(); ctx.moveTo(st, 320); ctx.lineTo(st + 10, 314); ctx.stroke(); }
      ctx.restore();
    }
  }

  function drawBoss(s, now) {
    var b = s.boss; if (!b) return;
    var dx = S.DESK.x, dy = S.DESK.y + 52;
    var rollIn = b.stage === 'intro' ? Math.max(0, 1 - b.t / 2.2) : 0;
    var rollOut = b.stage === 'outro' ? Math.min(1, Math.max(0, (b.t - 1.6) / 1.6)) : 0;
    if (!b.active && b.stage !== 'outro') return;
    var ox = (rollIn - rollOut) * 260 + (rollOut ? 0 : 0);
    if (rollOut >= 1) return;
    ctx.save(); ctx.translate(ox, 0);
    var pose = b.pose === 'click' ? 'adan_boss_click' : b.pose === 'happy' ? 'adan_boss_laugh' : b.pose === 'defeated' ? 'adan_boss_defeated' : 'adan_boss_idle';
    if (b.stage === 'round' && b.windT / b.windMax < 0.3 && b.cfg.key !== 'sticky') pose = 'adan_boss_click';
    A.draw(ctx, pose, dx + 18, dy + 6 + Math.sin(now * 2) * 1.5, { h: 104 });
    // desk with monitor and a mouse the size of a loaf of bread
    box(dx - 72, dy - 30, 120, 10, '#a77d4f', { seed: 501 });
    box(dx - 66, dy - 20, 108, 26, '#8d6640', { seed: 502 });
    box(dx - 64, dy - 66, 50, 36, '#2b2f36', { seed: 503 }); box(dx - 60, dy - 62, 42, 26, b.stage === 'round' ? '#bfe0ff' : '#7fa4c4', { shadow: 0, seed: 504 });
    box(dx - 44, dy - 30, 10, 4, '#2b2f36', { shadow: 0 });
    paper([dx - 4, dy - 30, dx + 22, dy - 30, dx + 24, dy - 40, dx + 9, dy - 46, dx - 6, dy - 40], '#e5e5e0');
    circ(dx - 30, dy - 24 + 4, 0, '#000');
    // chair castors
    circ(dx - 50, dy + 10, 4, '#222'); circ(dx + 30, dy + 10, 4, '#222');
    // phase props
    if (b.stage === 'round' && b.cfg.key === 'link') {
      var ex = 960, ey = 96, open = b.windT / b.windMax < 0.6;
      ctx.save(); ctx.translate(ex, ey); ctx.rotate(-0.05);
      paper([-56, -32, 56, -32, 56, 32, -56, 32], '#fbfbf6', { edge: '#6a7894' });
      ctx.strokeStyle = '#6a7894'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-56, -32); ctx.lineTo(0, open ? -50 : 4); ctx.lineTo(56, -32); ctx.stroke();
      text('URGENT', 0, -8, 16, C.red);
      ctx.fillStyle = C.ink; ctx.font = '600 7.5px ' + FB; ctx.textAlign = 'center'; ctx.fillText('it-support@district-helpdesk.example', 0, 8);
      ctx.fillText('Your account will be CLOSED.', 0, 18);
      ctx.strokeStyle = '#8a8f9a'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(34, 22, 5, -1.5, 2.8); ctx.stroke();
      ctx.restore();
      drawCursor(ex + 34, ey + 22, b, now);
    } else if (b.stage === 'round' && b.cfg.key === 'push') {
      var px = dx - 20, py = dy - 74, buzz = Math.sin(now * 60) * 1.5;
      box(px - 12 + buzz, py - 22, 24, 40, '#22252b', { seed: 520 });
      box(px - 9 + buzz, py - 18, 18, 30, '#e8f1ff', { shadow: 0, seed: 521 });
      for (var c = 0; c < 4; c++) { ctx.save(); ctx.translate(px - 70 - c * 22, py - 20 + c * 6); ctx.rotate(-0.2 + c * 0.1); box(-16, -10, 32, 20, '#fff', { edge: C.blue, lw: 1 }); ctx.restore(); }
      drawCursor(px + buzz, py + 6, b, now);
    } else if (b.stage === 'round' && b.cfg.key === 'sticky') {
      box(dx - 2, dy - 96, 34, 34, '#ffe066', { seed: 530 });
    }
    if (b.stage === 'carryNote') text('...', dx, dy - 80, 18, C.ink);
    ctx.restore();
    // urge bar: mouse icons that pop off one at a time
    if (b.active) {
      var n = Math.ceil(b.urge / 10 - 0.001);
      box(668, 70, 270, 36, 'rgba(255,250,240,.92)', { lw: 1.5, seed: 540 });
      text("ADAN'S URGE TO CLICK", 742, 88, 10, C.ink, 'center', 'b');
      for (var m = 0; m < 10; m++) {
        var mx = 818 + m * 11.5;
        if (m < n) { paper([mx - 4, 80, mx + 4, 80, mx + 5, 96, mx - 5, 96], '#e5e5e0', { shadow: 1, lw: 1 }); ctx.fillStyle = '#999'; ctx.fillRect(mx - 0.5, 80, 1, 6); }
        else { ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.setLineDash([2, 2]); ctx.strokeRect(mx - 4, 80, 8, 16); ctx.setLineDash([]); }
      }
    }
    // giant paper CLICK when a mistake lands
    if (clickDrop > 0) {
      var f = Math.min(1, (1.2 - clickDrop) / 0.2);
      ctx.save(); ctx.translate(1010, -60 + f * 190); ctx.rotate(-0.08);
      box(-110, -45, 220, 90, '#fff', { lw: 3 }); text('CLICK', 20, 0, 46, C.red);
      drawHand(-72, 0, true);
      ctx.restore();
    }
  }
  // 6.2 props drawn over the diorama: the gift-card email + cards fluttering out of the ticket counter, the USB stick's
  // closing ring, NETWORK DOWN, and the REPORT PHISH button that has sat on his desk the whole fight
  function drawBoss2Overlay(s, b, now) {
    var key = b.cfg && b.cfg.key, dq = { x: 1186, y: 124 };
    if (b.stage === 'round' && key === 'gift') {
      ctx.save(); ctx.translate(dq.x - 14, dq.y); ctx.rotate(-0.04);
      paper([-76, -40, 70, -40, 70, 40, -76, 40], '#fbfbf6', { edge: '#6a7894', shadow: 6 });
      text('FROM: THE BOSS', -3, -24, 13, C.red); text('In a meeting. Buy 10', -3, -4, 12, C.ink, 'center', 'b');
      text('gift cards. Send codes.', -3, 12, 12, C.ink, 'center', 'b'); text('HURRY.', -3, 29, 14, C.red);
      ctx.restore();
      drawCursor(dq.x + 20, dq.y + 10, b, now);
      // the ticket drain: three paper gift cards leave the HUD ticket counter after each -8
      var since = 2 - b.drainT;
      if (since < 1.2) for (var g = 0; g < 3; g++) {
        var gf = Math.min(1, since / 1.2), gx = 560 + g * 18 + gf * (140 + g * 60), gy = 30 + gf * (60 + g * 30) - Math.sin(gf * 3.1) * 30;
        ctx.save(); ctx.globalAlpha = 1 - gf * 0.7; ctx.translate(gx, gy); ctx.rotate(gf * (4 + g));
        box(-11, -7, 22, 14, ['#e94b3c', '#2fa36b', '#f5c842'][g], { lw: 1, shadow: 2 }); ctx.restore();
        if (g === 0 && gf < 0.6) text('-8', 590, 62 + gf * 20, 22, C.red, 'center', 'd', 4);
      }
    }
    if (b.stage === 'round' && key === 'usb' && b.usb) {
      var u = pj(b.usb.x, S.ROW_Y[b.usb.row] - 10, 0.25), f = b.windT / b.windMax, r = 22 + f * 22;
      ctx.save(); ctx.strokeStyle = C.yellow; ctx.lineWidth = 4; ctx.setLineDash([6, 5]); ctx.lineDashOffset = now * 20;
      ctx.beginPath(); ctx.arc(u.x, u.y, r, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = C.orange; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(u.x, u.y, r + 7, -1.57, -1.57 + 6.283 * f); ctx.stroke(); ctx.restore();
      box(u.x - 44, u.y - r - 34, 88, 20, '#fffaf0', { lw: 1.2, shadow: 2 }); text(b.usb.tag, u.x, u.y - r - 24, 12, C.ink, 'center', 'b');
      text(Math.ceil(b.windT) + '', u.x + r + 16, u.y, 20, C.ink, 'center', 'd', 4);
    }
    var down = b.stage === 'round' && key === 'down', fin = b.stage === 'finale';
    if (down || fin) {
      // the REPORT PHISH button on his desk, his hand hovering (pressed in the finale)
      var bq = pj(S.DESK.x - 40, S.DESK.y + 36, 0.5), press = fin && b.finT < 0.4 ? 4 : 0;
      ctx.save(); ctx.translate(bq.x, bq.y);
      box(-58, 6, 116, 22, '#3a3f48', { lw: 2, shadow: 4 });
      paper([-46, 8 + press, -46, -8 + press, 46, -8 + press, 46, 8 + press], fin ? '#f05a3c' : C.red, { lw: 2.5, shadow: 2 });
      text('REPORT PHISH', 0, press, 15, '#fff');
      if (!fin) drawHand(30 + Math.sin(now * 3) * 4, -30 + Math.sin(now * 2) * 3, false);
      ctx.restore();
      if (down) {
        var pulse = 0.75 + 0.25 * Math.sin(now * 6);
        ctx.save(); ctx.globalAlpha = pulse; ctx.translate(640, 102); ctx.rotate(-0.02);
        paper([-170, -22, 170, -26, 172, 22, -168, 24], '#1d1f24', { shadow: 6, lw: 2, edge: C.red });
        text('NETWORK DOWN', 0, -2, 30, C.red); ctx.restore();
        text('uptime draining  -1% / s', 640, 136, 15, '#fffaf0', 'center', 'b', 4);
      }
      if (fin) {
        var sf = Math.min(1, b.finT / 0.25);
        ctx.save(); ctx.translate(bq.x - 10, bq.y - 70); ctx.rotate(-0.12); ctx.scale(2 - sf, 2 - sf); ctx.globalAlpha = sf;
        box(-92, -26, 184, 52, 'rgba(255,250,240,.9)', { edge: C.red, lw: 4, shadow: 6 }); text('REPORTED', 0, 1, 34, C.red);
        ctx.restore();
      }
    }
  }
  function drawCursor(x, y, b, now) {
    var f = b.windT / b.windMax, r = 12 + f * 38;
    ctx.save();
    ctx.strokeStyle = C.orange; ctx.lineWidth = 4; ctx.setLineDash([8, 6]); ctx.lineDashOffset = now * 20;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
    ctx.lineWidth = 6; ctx.strokeStyle = C.orange; ctx.beginPath(); ctx.arc(x, y, r + 8, -1.57, -1.57 + 6.283 * f); ctx.stroke();
    text(Math.ceil(b.windT) + '', Math.min(1262, x + r + 18), y + r + 20, 20, C.ink, 'center', 'd', 4);
    var cx = x + r * 0.7 * Math.cos(now * 2), cy = y + r * 0.7 * Math.sin(now * 2);
    for (var i = 1; i < 5; i++) circ(cx + i * 6, cy + i * 8, 1.6, 'rgba(0,0,0,.4)');
    paper([cx, cy, cx, cy + 34, cx + 9, cy + 26, cx + 16, cy + 40, cx + 22, cy + 37, cx + 15, cy + 23, cx + 26, cy + 22], '#fff', { edge: C.ink, lw: 2 });
    ctx.restore();
  }

  function drawNote(s, now) {
    var b = s.boss; if (!b || !b.note) return;
    var n = b.note, x = n.x, y = S.ROW_Y[n.row];
    ctx.save(); ctx.translate(x, y + Math.sin(now * 3) * 4); ctx.rotate(Math.sin(now * 2.2) * 0.4);
    box(-18, -18, 36, 36, '#ffe066', { lw: 2, shadow: 6 });
    ctx.fillStyle = C.ink; for (var d = 0; d < 8; d++) { ctx.beginPath(); ctx.arc(-12 + d * 3.4, 0, 1.4, 0, 6.3); ctx.fill(); }
    ctx.restore();
    text('CATCH IT', x, y - 34, 14, C.blue, 'center', 'd', 3);
  }

  // ---------------------------------------------------------------- man in the back
  function drawBackman(s, now) {
    var bm = s.backman; if (!bm || !bm.active) return;
    var name = bm.variant === 1 ? 'edit_cup_stack' : (Math.floor(now) % 4 === 0 ? 'edit_sip' : 'edit_idle');
    A.draw(ctx, name, bm.x, 124 + Math.abs(Math.sin(now * 5)) * -1.5, { h: 46, alpha: 0.95, shadow: 2 });
    if (bm.variant === 2) A.draw(ctx, 'cup_10shots', bm.x + 10, 108, { h: 12, shadow: 0 });
  }

  // ---------------------------------------------------------------- HUD + captions
  function drawHUD(s, ui, now) {
    box(-4, -4, W + 8, 42, '#fffaf0', { seed: 900, shadow: 4, lw: 1.5 });
    var H2 = R.HUD, u = Math.max(0, s.uptime), my = 19;
    // uptime
    text('UPTIME', 46, my, 14, C.ink);
    var bx = 84, bw = 132;
    box(bx, 7, bw, 24, '#e3dccb', { shadow: 0, lw: 1.5 });
    ctx.fillStyle = u < 30 ? '#2b2b2b' : C.blue; ctx.fillRect(bx + 2, 9, (bw - 4) * u / 100, 20);
    if (u < 30) { ctx.save(); ctx.beginPath(); ctx.rect(bx + 2, 9, (bw - 4) * u / 100, 20); ctx.clip(); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 4; for (var st = bx; st < bx + bw; st += 10) { ctx.beginPath(); ctx.moveTo(st, 31); ctx.lineTo(st + 12, 7); ctx.stroke(); } ctx.restore(); }
    text(Math.round(u) + '%', bx + bw + 8, my + 1, 26, C.ink, 'left');
    // wave
    if (s.phase === 'boss') text('BOSS', 384, my + 1, 26, C.red, 'left');
    else { text('WAVE', 360, my, 14, C.ink); text(s.wave + '/' + s.lastWave, 386, my + 1, 26, C.ink, 'left'); }
    // tickets
    var tp = 1 + hudPop * 0.25;
    ctx.save(); ctx.translate(512, my); ctx.scale(tp, tp);
    paper([-16, -10, 16, -10, 14, -3, 16, 3, 16, 10, -16, 10], '#ffd28a', { shadow: 1, lw: 1 }); ctx.restore();
    text(String(s.tickets), 536, my + 1, 26, C.ink, 'left');
    H2.tickets = { x: 512, y: my };
    // carrying
    text('CARRYING', 680, my, 13, C.ink);
    box(722, 2, 34, 34, '#fffaf0', { shadow: 0, lw: 1.2 });
    if (s.shiv.carry) { drawItem(s.shiv.carry.item, 739, my, 0.9); text(itemName(s.shiv.carry.item), 764, my, 15, C.ink, 'left', 'd'); }
    // scream meter (click to scream)
    var sx = 930, ready = S.canScream(s);
    box(sx, 6, 160, 26, '#e3dccb', { shadow: 0, lw: 1.5 });
    ctx.fillStyle = ready ? C.orange : '#9aa0a8'; ctx.fillRect(sx + 2, 8, 156 * s.scream / 100, 22);
    if (s.screamCd > 0 && s.scream >= 100) { ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(sx + 2, 8, 156 * Math.min(1, s.screamCd / 45), 22); }
    text(ready ? 'SCREAM! [Q]' : 'SCREAM ' + Math.floor(s.scream) + '%', sx + 80, my, 15, ready ? '#fff' : C.ink, 'center', 'd', ready ? 3 : 0);
    if (ready) { var pulse = 1 + 0.1 * Math.sin(now * 8); ctx.save(); ctx.translate(sx - 16, my); ctx.scale(pulse, pulse); A.draw(ctx, 'goatnando_head_scream', 0, 13, { h: 32, shadow: 0 }); ctx.restore(); }
    else A.draw(ctx, 'goatnando_head_scream', sx - 16, 32, { h: 28, shadow: 0, alpha: 0.6 });
    H2.scream = { x: sx - 34, y: 0, w: 196, h: 38 };
    // pause + mute
    box(1176, 4, 40, 30, '#fffaf0', { shadow: 0, lw: 1.2 }); ctx.fillStyle = C.ink; ctx.fillRect(1188, 11, 5, 16); ctx.fillRect(1199, 11, 5, 16);
    box(1226, 4, 44, 30, '#fffaf0', { shadow: 0, lw: 1.2 });
    paper([1234, 15, 1240, 15, 1248, 9, 1248, 29, 1240, 23, 1234, 23], C.ink, { shadow: 0, lw: 1 });
    if (ui.muted) { ctx.strokeStyle = C.red; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(1253, 11); ctx.lineTo(1265, 27); ctx.moveTo(1265, 11); ctx.lineTo(1253, 27); ctx.stroke(); }
    else { ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(1250, 19, 7, -0.8, 0.8); ctx.stroke(); ctx.beginPath(); ctx.arc(1250, 19, 12, -0.8, 0.8); ctx.stroke(); }
    H2.pause = { x: 1172, y: 0, w: 48, h: 38 }; H2.mute = { x: 1222, y: 0, w: 58, h: 38 };
    // NEXT WAVE tab hanging under the HUD (between waves)
    H2.next = null;
    if (s.phase === 'prewave' && !s.tutorial) {
      var nx = 978, ny = 40, nw = 292, nh = 50;
      box(nx, ny, nw, nh, C.blue, { lw: 2, seed: 901, shadow: 4 });
      text('NEXT WAVE IN', nx + 12, ny + 17, 16, '#fff', 'left');
      text(Math.ceil(s.calmT) + 's', nx + 150, ny + 18, 26, C.yellow, 'left');
      text('SEND EARLY +15  [ENTER]', nx + nw / 2, ny + 39, 14, '#fff', 'center', 'b');
      H2.next = { x: nx, y: ny, w: nw, h: nh };
    }
  }
  function itemName(it) {
    return { goat: 'GOAT CHOW', beacon: 'BEACON', shredder: 'SHREDDER', lock: '2-STEP LOCK', holdline: 'HOLD LINE', tyrus: 'TYRUS', coffee: 'COFFEE',
      shots: '10 SHOTS', stamp: 'REPORT', click: 'CLICK HERE', deny: 'DENY', approve: 'APPROVE', sticky: 'STICKY NOTE', phone: 'DESK PHONE', giftcard: 'GIFT CARDS', reply: 'REPLY', approve1: 'APPROVE', usb: 'USB STICK' }[it] || it;
  }
  R.itemName = itemName;

  // captions live in the caption band (y 38-70) as a dark ribbon: never over pads, towers or the path
  function drawCaption(ui) {
    var cap = ui.caption;
    if (!cap) return;
    var large = ui.captionsLarge, size = large ? 26 : 21, right = R.HUD.next ? 970 : 1272, left = 8;
    var m = /^([A-Z][A-Z .']{1,20}): (.*)$/.exec(cap), who = m ? m[1] + ':  ' : '', line = m ? m[2] : cap;
    ctx.font = '700 ' + size + 'px ' + FB;
    var fullW = ctx.measureText(who + line).width, maxW = right - left - 40;
    if (fullW > maxW) { size = Math.max(14, Math.floor(size * maxW / fullW)); ctx.font = '700 ' + size + 'px ' + FB; fullW = ctx.measureText(who + line).width; }
    var cx = (left + right) / 2, y0 = 38, hh = large ? 36 : 32;
    paper([left, y0, right, y0 + 1, right - 3, y0 + hh, left + 2, y0 + hh - 1], 'rgba(34,30,27,.94)', { shadow: 3, lw: 1, edge: '#000' });
    var x0 = cx - fullW / 2;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    if (who) { ctx.fillStyle = '#ffb35c'; ctx.fillText(who, x0, y0 + hh / 2 + 1); x0 += ctx.measureText(who).width; }
    ctx.fillStyle = '#fbf3dc'; ctx.fillText(line, x0, y0 + hh / 2 + 1);
  }
  function wrap(s, n) {
    if (s.length <= n) return [s];
    var words = s.split(' '), out = [], cur = '';
    for (var i = 0; i < words.length; i++) { if ((cur + ' ' + words[i]).trim().length > n) { out.push(cur.trim()); cur = words[i]; } else cur += ' ' + words[i]; }
    if (cur.trim()) out.push(cur.trim());
    return out.slice(0, 2);
  }

  // ---------------------------------------------------------------- main draw
  R.screamT = 0;
  R.draw = function (s, ui, now, dt) {
    if (!ctx || !bg) return;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    // shake
    var ox = 0, oy = 0;
    if (shakeT > 0) { shakeT -= dt; var a = shake * Math.max(0, shakeT / 0.35); ox = (Math.random() - .5) * 2 * a; oy = (Math.random() - .5) * 2 * a; if (shakeT <= 0) shake = 0; }
    if (hudPop > 0) hudPop -= dt * 4;
    R.screamT = burst > 0.2 ? 1 : 0;
    ctx.save(); ctx.translate(ox, oy);
    ctx.drawImage(bg, 0, 0, W, H);
    var par = opts.reduced ? 0 : (S.shivX(s) - 640) * -0.015;
    ctx.drawImage(racks, 0, 0, racks.width, racks.height, -20 + par, 66, W + 40, 120);
    // winter: snow behind the windows, string lights along the racks
    if (opts.winter) {
      [[180, 72], [470, 72], [780, 72]].forEach(function (w) {
        ctx.save(); ctx.beginPath(); ctx.rect(w[0], w[1], 70, 34); ctx.clip();
        ctx.fillStyle = '#fff';
        for (var f = 0; f < 9; f++) { var fy = w[1] + ((now * (opts.reduced ? 0 : 14) + f * 13 + w[0]) % 40) - 3, fx = w[0] + (f * 23 + w[0]) % 70 + Math.sin(now + f) * 2; ctx.fillRect(fx, fy, 2.5, 2.5); }
        ctx.restore();
        ctx.strokeStyle = '#e8e2d0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w[0] + 35, w[1]); ctx.lineTo(w[0] + 35, w[1] + 34); ctx.stroke();
        drawStar(w[0] + 12, w[1] + 9, 5, 2, 6, '#fff');
      });
      ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 1.2; ctx.beginPath();
      for (var lx = 0; lx <= W; lx += 20) ctx.lineTo(lx + par, 70 + Math.sin(lx * 0.08) * 3);
      ctx.stroke();
      var LC = ['#ff5a4a', '#ffd34a', '#4ad1ff', '#7dff6a', '#ff8ad8'];
      for (var li = 0; li < 64; li++) {
        var on = Math.floor(now * 2 + li * 0.7) % 3 !== 0 || opts.reduced;
        circ(li * 20 + par, 72 + Math.sin(li * 20 * 0.08) * 3, 2.6, on ? LC[li % 5] : '#555');
      }
    }
    drawBackman(s, now);
    // pads + cables
    for (var i = 0; i < 9; i++) {
      var P = S.PADS[i], t = s.towers[i];
      drawCable(S.cellX(P.col), P.y + 22, 320, t ? t.kind : null, t && !t.unplugged, now);
      if (!t) { ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(P.x, P.y + 18, 30, 11, 0, 0, 6.3); ctx.stroke(); ctx.restore(); text(String(i + 1), P.x, P.y + 18, 11, 'rgba(255,255,255,.6)', 'center', 'b'); }
      else { ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(P.x + 3, P.y + 22, 30, 9, 0, 0, 6.3); ctx.fill(); }
    }
    drawCore(s, now);
    drawBoss(s, now);
    // depth-sorted towers and enemies
    var list = [];
    for (i = 0; i < 9; i++) if (s.towers[i]) list.push({ y: S.PADS[i].y + 22, t: s.towers[i], i: i });
    for (i = 0; i < s.enemies.length; i++) if (s.enemies[i].d > -60) list.push({ y: s.enemies[i].y + 22, e: s.enemies[i] });
    list.sort(function (a2, b2) { return a2.y - b2.y; });
    ctx.save(); ctx.beginPath(); ctx.rect(0, 40, W, 282); ctx.clip();
    for (i = 0; i < list.length; i++) { if (list[i].t) drawTowerBody(list[i].t, list[i].i, now); else drawEnemy(list[i].e, now); }
    ctx.restore();
    drawWindups(s, now);
    // Tyrus sliding to a tower and back
    for (i = tyrusTrips.length - 1; i >= 0; i--) {
      var tr = tyrusTrips[i]; tr.t += dt;
      var Pa = S.PADS[tr.from], Pb = S.PADS[tr.to], f2 = tr.t < 0.4 ? tr.t / 0.4 : tr.t < 0.7 ? 1 : 1 - (tr.t - 0.7) / 0.4;
      A.draw(ctx, tr.t >= 0.4 && tr.t < 0.7 ? 'tyrus_fix' : 'tyrus_walk_' + (Math.floor(tr.t * 8) % 2), lerp(Pa.x + 6, Pb.x - 20, f2), lerp(Pa.y + 22, Pb.y + 22, f2), { h: 84, flip: Pb.x < Pa.x });
      if (tr.t >= 1.1) tyrusTrips.splice(i, 1);
    }
    // projectiles
    for (i = 0; i < s.projectiles.length; i++) {
      var p = s.projectiles[i];
      if (p.kind === 'spit') { circ(p.x + 2, p.y + 3, 5, 'rgba(0,0,0,.2)'); circ(p.x, p.y, 5, '#fff', '#888'); ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(p.x - 8, p.y - 2); ctx.lineTo(p.x - 14, p.y - 2); ctx.moveTo(p.x - 8, p.y + 3); ctx.lineTo(p.x - 13, p.y + 3); ctx.stroke(); }
      else if (p.kind === 'code') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.ty - p.y, p.tx - p.x)); box(-20, -6, 40, 12, '#fff', { shadow: 6, lw: 1 }); ctx.fillStyle = C.ink; ctx.font = '700 9px ' + FB; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('482 913', 0, 0.5); ctx.restore(); }
      else if (p.kind === 'confetti') { var arc = Math.sin(Math.min(1, p.age / 0.4) * Math.PI) * 30; for (var cc = 0; cc < 5; cc++) { ctx.fillStyle = CONF[cc]; ctx.fillRect(p.x + Math.cos(cc * 1.3 + p.age * 9) * 7, p.y - arc + Math.sin(cc * 2 + p.age * 9) * 7, 4, 4); } }
    }
    for (i = 0; i < s.drifts.length; i++) { var dr = s.drifts[i]; ctx.globalAlpha = Math.min(1, dr.t); for (var dd = 0; dd < 8; dd++) { ctx.fillStyle = CONF[dd % 5]; ctx.fillRect(dr.x - 30 + hash(dd + dr.x) * 60, dr.y - 6 + hash(dd * 3 + dr.y) * 12, 4, 3); } ctx.globalAlpha = 1; }
    // effects in the server row
    updateFx(dt, now);
    // patch aisle + hallway + closet, row by row so overlaps read correctly
    drawAisle(s, now);
    var shRow = S.shivRowNow(s);
    var frozen = s.freezeT > 0;
    for (var r = 0; r <= 5; r++) {
      var lane = S.ROW_LANE[r];
      if (lane === 3) for (var c = 0; c < S.COLS; c++) if (s.shiny[c] > 0) { ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.42, s.shiny[c] * 0.2) + ')'; ctx.fillRect(c * 64 + 2, 452, 60, 50); ctx.strokeStyle = 'rgba(120,190,255,.5)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(c * 64 + 10, 492); ctx.lineTo(c * 64 + 30, 462); ctx.stroke(); }
      for (i = 0; i < s.pickups.length; i++) if (s.pickups[i].row === r) drawPickup(s.pickups[i], now);
      for (i = 0; i < s.drops.length; i++) if (s.drops[i].row === r) { var dp = s.drops[i]; if (dp.t > 2 || Math.floor(dp.t * 3) % 2) { box(S.cellX(dp.col) - 18, S.ROW_Y[r] - 14, 36, 34, '#fffaf0', { lw: 1 }); drawItem(dp.carry.item, S.cellX(dp.col), S.ROW_Y[r] + 2, 0.9); } }
      if (r === 5) drawShelves(s, now);
      if (lane) {
        for (i = 0; i < s.hazards.length; i++) if (s.hazards[i].lane === lane) drawHazard(s.hazards[i], now, frozen);
        if (s.boss && s.boss.note && s.boss.note.row === r) drawNote(s, now);
      }
      if (r === shRow) drawShiv(s, now);
    }
    // frozen hallway: everyone stops and looks
    if (frozen) { ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(0, 380, W, 260); }
    drawFloats(dt);
    // wave banner: masking tape across the server row
    drawBanner(dt);
    // THE SCREAM burst
    if (burst > 0) {
      burst -= dt;
      var bf = opts.reduced ? 1 : Math.min(1, (1 - burst) / 0.12);
      ctx.save(); ctx.translate(S.PADS[1].x, 120); ctx.scale(bf, bf); ctx.globalAlpha = Math.min(1, burst * 2);
      var pts = []; for (var q = 0; q < 28; q++) { var rr = q % 2 ? 160 : 520 + hash(q) * 160, aa = q / 28 * 6.283; pts.push(Math.cos(aa) * rr, Math.sin(aa) * rr * 0.32); }
      paper(pts, '#ffffff', { shadow: 6, edge: '#ddd' });
      text('[GOAT SCREAM]', 0, 0, 30, C.ink);
      ctx.restore(); ctx.globalAlpha = 1;
    }
    if (clickDrop > 0) clickDrop -= dt;
    ctx.restore();
    // HUD and captions never shake
    drawHUD(s, ui, now);
    drawCaption(ui);
    drawGuideTD(s, now); drawControlsStrip(s);
    if (ui.tutorialText) drawTutorial(ui.tutorialText, 250);
  };

  function drawBanner(dt) {
    if (mbFlash) { // short white/green flash when the UFO beam lands him (0.35 s)
      mbFlash.t += dt; if (R.hold === 'flash') mbFlash.t = 0.06; /* R.hold: screenshots only, ?mbhold=flash|banner */ var fa = Math.max(0, 1 - mbFlash.t / 0.35) * (mbFlash.first ? 0.5 : 0.3);
      if (mbFlash.t >= 0.35 || opts.reduced) mbFlash = null; else { ctx.save(); ctx.globalAlpha = fa; ctx.fillStyle = mbFlash.t < 0.12 ? '#ffffff' : '#9dffb4'; ctx.fillRect(0, 0, 1280, 720); ctx.restore(); }
    }
    if (!banner) return;
    banner.t += dt; if (R.hold === 'banner') banner.t = 0.5;
    var bt = banner.t, inF = Math.min(1, bt / 0.1), out = bt > 1.3 ? Math.min(1, (bt - 1.3) / 0.3) : 0;
    if (bt > 1.6) { banner = null; return; }
    var sc = opts.reduced ? 1 : (inF < 1 ? 1.35 - 0.35 * inF : 1 + Math.max(0, 0.04 - (bt - 0.1)) * 2);
    ctx.save(); ctx.translate(640 + out * 120, 190 - out * 60); ctx.rotate(-0.03 - out * 0.12); ctx.scale(sc, sc * (1 - out * 0.85));
    ctx.globalAlpha = Math.min(1, inF * 2) * (1 - out * 0.6);
    ctx.font = '40px ' + FD; var bw2 = Math.min(1180, ctx.measureText(banner.text).width + 90);
    paper([-bw2 / 2, -36, bw2 / 2, -31, bw2 / 2 - 6, 34, -bw2 / 2 + 4, 38], banner.boss ? '#f2d8a0' : '#efe2b8', { shadow: 6, lw: 1.5 });
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(-bw2 / 2, -30, bw2, 6);
    text(banner.text, 0, 2, Math.min(40, 40 * 1100 / bw2), banner.boss ? C.red : C.ink);
    ctx.restore(); ctx.globalAlpha = 1;
  }

  function updateFx(dt, now) {
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i]; p.life += dt;
      if (p.life >= p.max) { parts.splice(i, 1); continue; }
      p.vy += (p.kind === 'conf' ? 160 : 300) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      if (p.kind === 'conf') p.vx *= 0.97;
      ctx.globalAlpha = 1 - p.life / p.max;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.col;
      if (p.kind === 'spark') drawStar(0, 0, p.sz + 1, p.sz * 0.4, 4, p.col); else ctx.fillRect(-p.sz / 2, -p.sz / 2, p.sz, p.sz * (p.kind === 'conf' ? 0.6 : 1));
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    for (i = rings.length - 1; i >= 0; i--) {
      var r = rings[i]; r.t += dt; if (r.t >= r.d) { rings.splice(i, 1); continue; }
      var f = r.t / r.d; ctx.strokeStyle = r.col; ctx.globalAlpha = 1 - f; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(r.x, r.y, (r.grow ? f : 0.5 + f * 0.5) * r.r, (r.grow ? f : 0.5 + f * 0.5) * r.r * 0.55, 0, 0, 6.3); ctx.stroke(); ctx.globalAlpha = 1;
    }
    // TICKET CLOSED stamps: thump at 130% and settle in 4 frames
    for (i = stamps.length - 1; i >= 0; i--) {
      var st = stamps[i]; st.t += dt; if (st.t > 0.55) { stamps.splice(i, 1); continue; }
      var sc = st.t < 0.066 ? 1.3 - st.t / 0.066 * 0.3 : 1;
      var sq = pj(st.x, st.y + 30, 0.55); if (PJ) sc *= 1.6;
      ctx.save(); ctx.translate(sq.x, sq.y); ctx.rotate(-0.2); ctx.scale(sc, sc); ctx.globalAlpha = st.t > 0.4 ? 1 - (st.t - 0.4) / 0.15 : 1;
      ctx.strokeStyle = '#d4552a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 22, 0, 6.3); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, 17, 0, 6.3); ctx.stroke();
      ctx.fillStyle = '#d4552a'; ctx.font = '8px ' + FD; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('TICKET', 0, -4); ctx.fillText('CLOSED', 0, 5);
      ctx.restore(); ctx.globalAlpha = 1;
    }
    // the copy folds into a paper aeroplane and sails off, pleased
    for (i = planes.length - 1; i >= 0; i--) {
      var pl = planes[i]; pl.t += dt;
      if (pl.x0 == null) { pl.x0 = pl.x; pl.y0 = pl.y; }
      if (pl.t < 0.3) {
        if (pl.kind !== 'phish' && !PJ) A.draw(ctx, 'kris_zombie_hit', pl.x, pl.y + 34, { h: 56, sx: Math.max(0.05, 1 - pl.t / 0.3), sy: 1 - pl.t / 0.6, shadow: 0 });
        continue;
      }
      pl.x += pl.vx * dt; pl.y += pl.vy * dt; pl.vy += 20 * dt;
      if (pl.y < -40 || pl.t > 3) { planes.splice(i, 1); continue; }
      var pq = PJ ? pj(pl.x0 + (pl.x - pl.x0) * 0.5, pl.y0, 0.6 + (pl.y0 - pl.y) * 0.012) : pl;
      ctx.save(); ctx.translate(pq.x, pq.y); ctx.rotate(Math.atan2(pl.vy, pl.vx)); if (PJ) ctx.scale(1.5, 1.5);
      paper([14, 0, -12, -8, -6, 0, -12, 8], '#f4f4ef', { shadow: 4, lw: 1 });
      ctx.restore();
    }
    // ticket stubs fly in an arc to the counter
    for (i = stubs.length - 1; i >= 0; i--) {
      var sb = stubs[i]; sb.t += dt; if (sb.t < 0) continue;
      var g = Math.min(1, sb.t / sb.d), hx = R.HUD.tickets ? R.HUD.tickets.x : 480;
      if (sb.sx == null) { var sq0 = pj(sb.x, sb.y + 30, 0.5); sb.sx = sq0.x; sb.sy = sq0.y; }
      var x = lerp(sb.sx, hx, g), y = lerp(sb.sy, 18, g) - Math.sin(g * Math.PI) * 80;
      ctx.save(); ctx.translate(x, y); ctx.rotate(g * 6); paper([-7, -4, 7, -4, 7, 4, -7, 4], '#ffd28a', { shadow: 2, lw: 1 }); ctx.restore();
      if (g >= 1) { stubs.splice(i, 1); hudPop = 1; if (R.onStubLand) R.onStubLand(); }
    }
    for (i = fx.length - 1; i >= 0; i--) {
      var e = fx[i]; e.t += dt; if (e.t > 1.2) { fx.splice(i, 1); continue; }
      if (e.kind === 'tag') { var tq = pj(e.x, e.y + 40, 0.9); ctx.save(); ctx.translate(tq.x + e.t * 30, tq.y + e.t * e.t * 120); ctx.rotate(e.t * 5); box(-14, -9, 28, 18, '#fff', { lw: 1 }); ctx.fillStyle = C.red; ctx.fillRect(-14, -9, 28, 4); ctx.restore(); }
    }
  }
  function drawFloats(dt) {
    for (var i = floats.length - 1; i >= 0; i--) {
      var f = floats[i]; f.t += dt; if (f.t > f.d) { floats.splice(i, 1); continue; }
      ctx.globalAlpha = f.t > f.d - 0.3 ? (f.d - f.t) / 0.3 : 1;
      var fq = PJ ? pj(f.x, f.y + 60, 0.7) : f;
      text(f.s, fq.x, fq.y - f.t * 30, f.size, f.c, 'center', 'd', 4);
      ctx.globalAlpha = 1;
    }
  }
  R.clearFx = function () { fx = []; parts = []; floats = []; stamps = []; planes = []; stubs = []; rings = []; tyrusTrips = []; banner = null; mbFlash = null; burst = 0; clickDrop = 0; };

  // ---------------------------------------------------------------- title, win and lose scenes
  // ================================================================ 3D support (render3d.js)
  // The 2D cut-paper art is painted once into "cards" that the 3D renderer stands up on the diorama.
  var paintCache = {};
  function paintCard(key, cw, ch, ox, oy, fn) {
    var hit = paintCache[key]; if (hit) return hit;
    var sc = 2, cv = document.createElement('canvas'); cv.width = cw * sc; cv.height = ch * sc;
    var g = cv.getContext('2d'); g.setTransform(sc, 0, 0, sc, 0, 0); g.translate(ox, oy);
    var keep = ctx; ctx = g;
    try { fn(); } finally { ctx = keep; }
    return (paintCache[key] = { key: key, canvas: cv, w: cw, h: ch, ax: ox / cw, ay: oy / ch });
  }
  R.paintTower = function (t, i) {
    var P = S.PADS[i], key = 'tw|' + t.kind + '|' + t.level + '|' + (t.unplugged ? 1 : 0) + '|' + (t.nando ? 1 : 0);
    return paintCard(key, 150, 150, 75, 132, function () { ctx.translate(-P.x, -(P.y + 22)); drawTowerBody(Object.assign({}, t, { popT: 1, fireT: 9 }), i, 0.5); });
  };
  R.paintEnemy = function (e, fr) {
    var key = 'en|' + e.type + '|' + fr + '|' + (e.revealed ? 1 : 0) + '|' + (e.shield ? e.shieldHits : 'x');
    return paintCard(key, 140, 150, 70, 136, function () {
      drawEnemy(Object.assign({}, e, { x: 0, y: -22, wob: fr, stunT: 0, holdT: 0, lean: 0, flash: 0, hp: e.maxHp, slowT: 0 }), 0);
    });
  };
  R.paintHazard = function (h) {
    var cw = Math.max(150, (h.w || 64) + 180), key = 'hz|' + h.kind + '|' + h.variant + '|' + h.dir + '|' + h.w + '|' + (R.opts.winter ? 1 : 0);
    return paintCard(key, cw, 120, cw / 2, 116, function () { ctx.translate(0, -22); drawHazard(Object.assign({}, h, { x: 0, y: 0 }), 0, true); });
  };
  R.paintItem = function (item) {
    return paintCard('it|' + item, 56, 56, 28, 50, function () { drawItem(item, 0, -20, 1.2); });
  };
  // build-2d aisle pickup: a paper goat treat (a carrot)
  R.paintTreat = function () {
    return paintCard('pk|treat', 64, 64, 32, 54, function () {
      paper([-9, -40, 9, -40, 1, -2, -1, -2], '#ee8a24', { lw: 2 });
      paper([-8, -40, -15, -53, -2, -42], '#3c9a5f', { lw: 1.5 }); paper([-2, -40, 0, -56, 4, -41], '#3c9a5f', { lw: 1.5 }); paper([4, -40, 15, -52, 8, -39], '#3c9a5f', { lw: 1.5 });
    });
  };
  R.paintPickup = function (kind) {
    return paintCard('pk|' + kind, 64, 64, 32, 54, function () { ctx.translate(-S.cellX(0), -S.ROW_Y[1] - 12); drawPickup({ kind: kind, col: 0, row: 1, t: 9 }, 0.6); });
  };
  // a shelf label card (256x128); the caller re-paints only when shelfSig changes
  R.shelfSig = function (i, s) {
    var sl = S.SHELVES[i];
    if (sl.item === 'answer') {
      var b = s.boss, it = b && b.items ? b.items[sl.side] : null;
      if (b && b.active && b.cfg && b.cfg.key === 'usb' && (b.stage === 'round' || b.stage === 'carryUsb')) return 'D|' + sl.side;
      return it ? 'A|' + it : (b && b.active ? 'A|-' : '');
    }
    if (s.wave < sl.unlock) return 'L|' + sl.unlock;
    return 'S|' + (s.tickets >= sl.price && !(sl.item === 'tyrus' && hasTyrus(s)) ? 1 : 0) + '|' + (sl.item === 'tyrus' && hasTyrus(s) ? 1 : 0);
  };
  R.paintShelf = function (i, s, g) {
    var keep = ctx; ctx = g; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 256, 128);
    var sl = S.SHELVES[i], sig = R.shelfSig(i, s);
    try {
      if (sig.charAt(0) === 'D') {
        // IT DROP BOX (6.2): both halves of the answer shelf become one slot for found USB sticks
        paper([6, 10, 250, 6, 248, 122, 8, 124], '#2f3a4a', { shadow: 4, lw: 3, edge: '#f5c842' });
        box(40, 22, 176, 18, '#11161d', { shadow: 0, lw: 1 });
        text('IT DROP BOX', 128, 72, 30, '#f5c842');
        text('found a USB? hand it in', 128, 104, 15, '#e9eef5', 'center', 'b');
      } else if (sig.charAt(0) === 'A') {
        var it = sig.slice(2);
        if (it === '-') { paper([10, 30, 246, 26, 244, 100, 12, 104], 'rgba(255,250,240,.35)', { shadow: 0, lw: 1 }); text('ANSWER SHELF', 128, 66, 24, 'rgba(40,30,20,.6)'); }
        else {
          paper([6, 8, 250, 4, 248, 122, 8, 124], '#fffaf0', { shadow: 4, lw: 3, edge: C.blue });
          drawItem(it, 128, 44, 1.6);
          var lab = S.ANSWER_ITEMS[it].label; ctx.font = '30px ' + FD;
          text(lab, 128, 98, Math.min(30, Math.floor(30 * 230 / ctx.measureText(lab).width)), C.ink);
          text('FREE', 220, 20, 14, C.blue, 'center', 'd');
          if (S.ANSWER_ITEMS[it].tag) text(S.ANSWER_ITEMS[it].tag, 128, 76, 13, C.blue, 'center', 'b');
        }
      } else if (sig.charAt(0) === 'L') {
        box(40, 22, 176, 96, C.kraft, { seed: i * 11 });
        paper([40, 58, 216, 52, 216, 72, 40, 78], '#e9d9a8', { shadow: 0, lw: 1 });
        text('WAVE ' + sl.unlock, 128, 98, 26, C.ink);
      } else {
        var afford = sig.charAt(2) === '1';
        paper([6, 8, 250, 4, 248, 122, 8, 124], afford ? '#fffaf0' : '#d8d0bc', { shadow: 4, lw: 2 });
        drawItem(sl.item, 62, 62, 2.3);
        box(124, 18, 118, 60, afford ? '#fff3c2' : '#c9c1ad', { lw: 2, seed: i });
        text(String(sl.price), 183, 49, 44, afford ? C.ink : '#6a6458');
        ctx.font = '17px ' + FD; var nm = sl.label, ny = sl.note ? 92 : 102;
        text(sig.charAt(4) === '1' ? 'PLACED' : nm, 183, ny, Math.min(17, Math.floor(17 * 120 / ctx.measureText(nm).width)), afford ? C.ink : '#6a6458');
        if (sl.note) { ctx.font = '16px ' + FD; text(sl.note, 183, 114, Math.min(16, Math.floor(16 * 120 / ctx.measureText(sl.note).width)), afford ? '#2a6fd6' : '#6a6458'); } // what the item does
      }
    } finally { ctx = keep; }
    return sig;
  };

  // overlay pass in 3D mode: HUD, captions, banner, stamps/floats projected onto the diorama, boss props
  R.drawOverlay = function (s, ui, now, dt) {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (s.mode === 'hall') { drawHallOverlay(s, ui, now, dt); return; }
    if (hudPop > 0) hudPop -= dt * 4;
    parts.length = 0; rings.length = 0; // the 3D renderer owns particles and rings
    for (var i = 0; i < s.enemies.length; i++) {
      var e = s.enemies[i];
      // build-2c: every enemy on the board shows a small red health bar (not only once hurt), so foes read as foes
      if (e.alive && e.d > -10 && (e.type !== 'spoof' || e.revealed)) {
        var q = pj(e.x, e.y + 22, (KRIS_H[e.type] || 40) * 0.0125 + 0.12), f = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(q.x - 19, q.y - 1, 38, 7); ctx.fillStyle = '#ff4a3a'; ctx.fillRect(q.x - 18, q.y, 36 * f, 5);
      }
      if (e.windT > 0 && e.windPad >= 0) {
        var P = S.PADS[e.windPad], qa = pj(e.x, e.y + 22, 0.5), qb = pj(P.x, P.y + 22, 0.5), qc = pj(P.x, P.y + 22, 1.25);
        ctx.save(); ctx.setLineDash([6, 6]); ctx.lineDashOffset = -now * 30; ctx.strokeStyle = C.orange; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(qa.x, qa.y); ctx.lineTo(qb.x, qb.y); ctx.stroke(); ctx.restore();
        ctx.save(); ctx.translate(qc.x, qc.y + Math.sin(now * 12) * 2); paper([-14, -14, 14, -14, 14, 14, -14, 14], C.orange, { lw: 1.5 }); text('!', 0, 1, 22, '#fff'); ctx.restore();
      }
    }
    updateFx(dt, now);
    drawFloats(dt);
    drawBossOverlay(s, now);
    if (s.boss && s.boss.note) { var nq = pj(s.boss.note.x, S.ROW_Y[s.boss.note.row] + 20, 0.9); text('CATCH IT', nq.x, nq.y - 10, 18, C.blue, 'center', 'd', 4); }
    drawBanner(dt);
    if (burst > 0) { burst -= dt; ctx.globalAlpha = Math.min(1, burst * 2); var bq = pj(S.PADS[1].x, S.PADS[1].y, 1.6); text('[GOAT SCREAM]', bq.x, bq.y, 34, C.ink, 'center', 'd', 6); ctx.globalAlpha = 1; }
    drawOverdrive(s, now);
    drawUpgradeGuide(s, now);
    drawActPrompt(s, now);
    drawHUD(s, ui, now);
    drawCaption(ui);
    drawGuideTD(s, now); drawControlsStrip(s);
    if (ui.tutorialText) drawTutorial(ui.tutorialText, 628); // under the board, clear of the path and the DATA CENTER sign
  };
  // ---------------------------------------------------------------- TOWER DEFENSE guide (Coffee Break / Full Shift)
  // The next-step panel (paper card, top left), the pulsing pointer at its target and the key strip along the bottom.
  // The words come from Sim.objective (one source of truth, shared with the first-run tutorial line); drawing only.
  var KEYCHIP = { ARROWS: 'ARROWS', E: 'E', SPACE: 'SPACE', ENTER: 'ENTER' }, KEYCHIP_T = { ARROWS: 'HOP', E: 'TAP', SPACE: 'TAP', ENTER: 'NEXT' };
  function drawGuideTD(s, now) {
    if (s.mode === 'hall' || opts.hints === false || s.over || !S.objective) return;
    var touch = ACTKEY === 'tap Shiv', ob = S.objective(s, { touch: touch }); if (!ob) return;
    var tg = ob.target, bob = Math.abs(Math.sin(now * 5)) * 14, pulse = 0.5 + 0.5 * Math.sin(now * 6), urgent = ob.id === 'jam' || ob.id === 'jam-here' || ob.id === 'unplug';
    var sh0 = s.shiv, here = tg && ((tg.type === 'shelf' && sh0.row === 5 && Math.floor(sh0.col / 2) === tg.idx) || ob.id === 'plug-here' || ob.id === 'jam-here'); // standing on it: the action prompt over Shiv says it, so the ring only
    if (tg && ob.id !== 'upgrade' && ob.id !== 'upgrade-here') { // pointer: a gold ring on the target, a bouncing red arrow and a short tag
      var q, rx, label, jx;
      if (tg.type === 'shelf') {
        var sx = (S.cellX(tg.idx * 2) + S.cellX(tg.idx * 2 + 1)) / 2, c0 = pj2(sx, S.ROW_Y[5], 0), ca = pj2(sx - 64, S.ROW_Y[5], 0), cb = pj2(sx + 64, S.ROW_Y[5], 0);
        rx = Math.max(24, Math.abs(cb.x - ca.x) / 2) * (1 + 0.1 * pulse); q = pj2(sx, S.ROW_Y[5], 1.5);
        label = ob.id === 'closet' ? 'GO HERE' : 'BUY HERE';
        ringAt(c0, rx, pulse); if (here) q = null;
      } else {
        jx = S.cellX(S.PADS[tg.pad].col); var j0 = pj2(jx, 334, 0), ja = pj2(jx - 30, 334, 0), jb = pj2(jx + 30, 334, 0);
        rx = Math.max(16, Math.abs(jb.x - ja.x) / 2) * (1 + 0.12 * pulse); q = pj2(jx, 334, 0);
        label = ob.id === 'jam' || ob.id === 'jam-here' ? 'PAPER JAM!' : ob.id === 'unplug' ? 'UNPLUGGED' : ob.id === 'sticky' ? 'GOATNANDO' : ob.id === 'plug-here' ? 'PLUG IN HERE' : 'PLUG IN';
        ringAt(j0, rx, pulse);
        if (here) q = null; else q = { x: q.x, y: q.y + 40 }; // below the jack: the tower stands above it
        if (q) {
          ctx.font = '19px ' + FD; var lw = ctx.measureText(label).width + 24;
          paper([q.x - 14, q.y + 2 + bob, q.x + 14, q.y + 2 + bob, q.x, q.y - 18 + bob], '#e04a2f', { lw: 2.5, shadow: 3 });
          box(q.x - lw / 2, q.y + 4 + bob, lw, 30, urgent ? '#ffd6cc' : '#fff3c2', { lw: 2.5, shadow: 5, edge: urgent ? '#d9472b' : '#c8860a', seed: 391 });
          text(label, q.x, q.y + 19 + bob, 19, urgent ? C.red : C.ink);
        }
        q = null;
      }
      if (q) { // shelf: tag above, arrow pointing down
        ctx.font = '22px ' + FD; var nw = ctx.measureText(label).width + 28;
        box(q.x - nw / 2, q.y - 74 - bob, nw, 32, '#fff3c2', { lw: 2.5, shadow: 5, edge: '#c8860a', seed: 392 });
        text(label, q.x, q.y - 58 - bob, 22, C.ink);
        paper([q.x - 16, q.y - 38 - bob, q.x + 16, q.y - 38 - bob, q.x, q.y - 12 - bob], '#e04a2f', { lw: 2.5, shadow: 3 });
      }
    }
    // the card
    var keyName = (touch ? KEYCHIP_T : KEYCHIP)[ob.key] || 'TIP', lines = wrap(ob.text, 262, 18, 'b'); if (lines.length > 4) lines = lines.slice(0, 4);
    var h = Math.max(62, 20 + lines.length * 22), x0 = 10, y0 = 76, w = 352, edge = urgent ? (pulse > 0.5 ? '#d9472b' : '#ff9a7a') : '#2a6fd6';
    box(x0, y0, w, h, '#fffaf0', { lw: 3, shadow: 5, edge: edge, seed: 61 });
    text('NEXT', x0 + 40, y0 + 12, 11, '#3a4a66', 'center', 'b');
    box(x0 + 10, y0 + 20, 60, 34, '#2a2622', { lw: 2, shadow: 2, seed: 62 }); text(keyName, x0 + 40, y0 + 37, keyName.length > 4 ? 13 : 18, '#fff', 'center', 'b');
    for (var i = 0; i < lines.length; i++) text(lines[i], x0 + 82, y0 + 20 + i * 22, 18, C.ink, 'left', 'b');
  }
  function ringAt(c0, rx, pulse) {
    ctx.save(); ctx.translate(c0.x, c0.y); ctx.scale(1, 0.45);
    ctx.lineWidth = 11; ctx.strokeStyle = 'rgba(0,0,0,.30)'; ctx.beginPath(); ctx.arc(0, 0, rx, 0, 6.3); ctx.stroke();
    ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(255,' + Math.round(190 + 45 * pulse) + ',40,' + (0.65 + 0.35 * pulse) + ')'; ctx.beginPath(); ctx.arc(0, 0, rx, 0, 6.3); ctx.stroke();
    ctx.restore();
  }
  // the compact always-visible controls strip along the bottom edge (hidden on very small screens)
  function drawControlsStrip(s) {
    if (s.mode === 'hall' || opts.hints === false || (typeof window !== 'undefined' && window.innerWidth < 640)) return;
    var items = ACTKEY === 'tap Shiv' ? [['Tap a square', 'hop'], ['Tap Shiv', 'buy / plug in / overdrive'], ['SCREAM', 'button'], ['II', 'pause']] : [['Arrows', 'hop'], ['E', 'buy / plug in'], ['SPACE', 'overdrive'], ['Q', 'scream'], ['P', 'pause']];
    var sz = 15, gap = 26, ws = [], tot = 0, i; ctx.font = '700 ' + sz + 'px ' + FB;
    for (i = 0; i < items.length; i++) { var a = ctx.measureText(items[i][0] + ':').width, b = ctx.measureText(items[i][1]).width; ws.push([a, b]); tot += a + 6 + b + (i ? gap : 0); }
    var x = 640 - tot / 2, y = 698;
    box(x - 18, y - 13, tot + 36, 26, '#fffaf0', { lw: 2, shadow: 3, seed: 63 });
    for (i = 0; i < items.length; i++) {
      text(items[i][0] + ':', x, y, sz, C.blue, 'left', 'b'); text(items[i][1], x + ws[i][0] + 6, y, sz, C.ink, 'left', 'b'); x += ws[i][0] + 6 + ws[i][1] + gap;
    }
  }
  // upgrade-guidance: LV badge on every tower, gold rings + "UPGRADE -> LV n" tags while Shiv carries COFFEE / 10 SHOTS,
  // and the one-time bouncing arrow over the coffee shelf (sim s.nudge). Pure drawing: every fact comes from the sim.
  function pj2(x, y, h) { return PJ ? PJ(x, y, h) : { x: x, y: y - h * 40 }; } // the flat renderer has no height
  function drawUpgradeGuide(s, now) {
    if (s.mode === 'hall') return;
    var i, P, t;
    for (i = 0; i < 9; i++) { // 1. level badge: tag + three pips, on the pedestal front
      t = s.towers[i]; if (!t) continue; P = S.PADS[i];
      var q = pj2(P.x, P.y + 24, 0.02), lv = t.level || 1, bx = q.x - 28, by = q.y + 2;
      box(bx, by, 56, 30, lv === 1 ? '#fffaf0' : lv === 2 ? '#ffe27a' : '#ffb347', { lw: 2, shadow: 3, seed: 300 + i });
      text('LV ' + lv, q.x, by + 11, 17, C.ink);
      for (var pp = 0; pp < 3; pp++) circ(q.x - 10 + pp * 10, by + 24, 3, pp < lv ? '#c8860a' : 'rgba(0,0,0,.18)');
    }
    var carry = s.shiv.carry ? s.shiv.carry.item : null, pulse = 0.5 + 0.5 * Math.sin(now * 6);
    if (carry === 'coffee' || carry === 'shots') { // 2. every tower this item can raise
      var here = s.shiv.row === 0 && !s.shiv.hop ? S.padByCol(s.shiv.col) : -1;
      for (i = 0; i < 9; i++) {
        var to = S.upgradeTarget(s, i); if (!to) continue;
        P = S.PADS[i]; var jx = S.cellX(P.col), c0 = pj2(jx, 334, 0), ca = pj2(jx - 30, 334, 0), cb = pj2(jx + 30, 334, 0);
        var rx = Math.max(16, Math.abs(cb.x - ca.x) / 2) * (1 + 0.12 * pulse), ry = rx * 0.45;
        ctx.save(); ctx.translate(c0.x, c0.y); ctx.scale(1, 0.45);
        ctx.lineWidth = 11; ctx.strokeStyle = 'rgba(0,0,0,.30)'; ctx.beginPath(); ctx.arc(0, 0, rx, 0, 6.3); ctx.stroke();
        ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(255,' + Math.round(190 + 45 * pulse) + ',40,' + (0.65 + 0.35 * pulse) + ')'; ctx.beginPath(); ctx.arc(0, 0, rx, 0, 6.3); ctx.stroke();
        ctx.restore(); void ry;
        if (i === here) continue; // standing on it: the action prompt says it
        var tg = c0, ty = tg.y + 36 + Math.sin(now * 4 + i) * 3, label = 'UPGRADE -> LV ' + to;
        ctx.font = '19px ' + FD; var tw = ctx.measureText(label).width + 26;
        box(tg.x - tw / 2, ty - 15, tw, 30, '#ffe27a', { lw: 2.5, shadow: 4, edge: '#c8860a', seed: 340 + i });
        text(label, tg.x, ty, 19, C.ink);
        paper([tg.x - 8, ty - 15, tg.x + 8, ty - 15, tg.x, ty - 25], '#ffe27a', { lw: 1.5, shadow: 0, edge: '#c8860a' });
      }
    }
    var ob2 = opts.hints !== false && S.objective ? S.objective(s) : null, nudgeDup = !!(ob2 && ob2.target && ob2.target.type === 'shelf' && ob2.target.idx === S.COFFEE_SHELF); // the guide's pointer says it
    if (s.nudge && s.nudge.on && !nudgeDup) { // 6. bouncing arrow over the coffee shelf
      var sx = (S.cellX(S.COFFEE_SHELF * 2) + S.cellX(S.COFFEE_SHELF * 2 + 1)) / 2, aq = pj2(sx, S.ROW_Y[5], 1.5), ab = Math.abs(Math.sin(now * 5)) * 16;
      ctx.font = '22px ' + FD; var nw = ctx.measureText('COFFEE HERE').width + 28;
      box(aq.x - nw / 2, aq.y - 74 - ab, nw, 32, '#fff3c2', { lw: 2.5, shadow: 5, edge: '#c8860a', seed: 381 });
      text('COFFEE HERE', aq.x, aq.y - 58 - ab, 22, C.ink);
      paper([aq.x - 16, aq.y - 38 - ab, aq.x + 16, aq.y - 38 - ab, aq.x, aq.y - 12 - ab], '#e04a2f', { lw: 2.5, shadow: 3 });
    }
  }
  // build-2d OVERDRIVE: a heat gauge on each tower being mashed, jams (smoke, or a PAPER JAM bubble with paper bits),
  // and the mash prompt over Shiv when he stands on a jack
  function drawOverdrive(s, now) {
    var OD = S.OD; if (!OD) return;
    for (var i = 0; i < 9; i++) {
      var t = s.towers[i]; if (!t || t.kind === 'tyrus') continue;
      var P = S.PADS[i], q = pj(P.x, P.y + 18, 1.55);
      if (t.paper > 0) {
        var bob = Math.sin(now * 6 + i) * 3;
        for (var b = 0; b < 6; b++) {
          var a = (now * 1.3 + b / 6) % 1, bx = q.x + Math.sin(b * 2.1 + now * 3) * 30 * a, by = q.y + 30 - a * 40;
          ctx.save(); ctx.globalAlpha = 1 - a; ctx.translate(bx, by); ctx.rotate(now * 4 + b); ctx.fillStyle = '#fffaf0'; ctx.fillRect(-6, -4, 12, 8);
          ctx.strokeStyle = '#8a8a8a'; ctx.lineWidth = 1; ctx.strokeRect(-6, -4, 12, 8); ctx.restore();
        }
        box(q.x - 66, q.y - 54 + bob, 132, 46, '#ffffff', { lw: 2.5, shadow: 5, edge: '#d9472b', seed: 140 + i });
        text('PAPER JAM!', q.x, q.y - 40 + bob, 18, C.red);
        text('MASH x' + t.paper + ' TO CLEAR', q.x, q.y - 20 + bob, 13, C.ink, 'center', 'b');
        continue;
      }
      if (t.jamT > 0) {
        for (var p = 0; p < 6; p++) { var a2 = (now * 0.9 + p / 6) % 1; ctx.globalAlpha = 0.55 * (1 - a2); circ(q.x + Math.sin(p * 1.9 + now) * 14 * a2, q.y + 10 - a2 * 52, 7 + a2 * 13, '#6a6a70'); }
        ctx.globalAlpha = 1;
        box(q.x - 52, q.y + 8, 104, 22, '#2a2622', { lw: 1.5, shadow: 3, seed: 150 + i }); text('JAMMED ' + t.jamT.toFixed(1) + 's', q.x, q.y + 19, 13, '#ffb08a', 'center', 'b');
        continue;
      }
      if (t.heat > 0) {
        var h = Math.min(1, t.heat / OD.MAX), mult = 1 + (OD.MULT - 1) * Math.min(1, t.heat / OD.FULL), gx = q.x - 50, gy = q.y + 8;
        box(gx - 4, gy - 4, 108, 22, '#2a2622', { lw: 1.5, shadow: 3, seed: 160 + i });
        ctx.fillStyle = h > 0.8 ? '#ff3a2a' : h > 0.5 ? '#ff8a2a' : '#f5c842'; ctx.fillRect(gx, gy, 100 * h, 14);
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(gx + 100 * OD.FULL / OD.MAX - 1, gy - 3, 2, 20); // full speed from here
        text('HEAT  x' + mult.toFixed(1), q.x, gy - 13, 16, h > 0.8 ? C.red : C.orange, 'center', 'd', 3);
        if (h > 0.8) text('TOO HOT!', q.x, gy + 31, 14, C.red, 'center', 'd', 3);
      }
    }
    var pi = S.onJack ? S.onJack(s) : -1;
    if (pi >= 0 && !s.shiv.carry && !s.shiv.hop) {
      var sq = pj(S.shivX(s), S.ROW_Y[0] + 12, 0), t2 = s.towers[pi], key = ACTKEY === 'tap Shiv' ? 'TAP SHIV' : 'SPACE';
      var msg = t2.paper > 0 ? 'MASH ' + key + ' TO CLEAR' : t2.jamT > 0 ? 'JAMMED - COOLING' : 'MASH ' + key + ': OVERDRIVE';
      box(sq.x - 104, sq.y + 10, 208, 26, t2.jamT > 0 ? '#6a6a70' : C.orange, { lw: 1.5, shadow: 3, seed: 93 }); text(msg, sq.x, sq.y + 23, 14, '#fff', 'center', 'b'); // under his feet, clear of the tower
    }
  }
  // ---------------------------------------------------------------- HALL PASS overlay (HUD, ticket, cards)
  R.float = float;
  function wrap(str, maxW, size, font) {
    ctx.font = font === 'b' ? '700 ' + size + 'px ' + FB : size + 'px ' + FD;
    var words = str.split(' '), lines = [], cur = '';
    for (var i = 0; i < words.length; i++) { var t = cur ? cur + ' ' + words[i] : words[i]; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = words[i]; } else cur = t; }
    if (cur) lines.push(cur);
    return lines;
  }
  function cup(x, y, full) {
    paper([x - 13, y - 14, x + 13, y - 14, x + 10, y + 14, x - 10, y + 14], full ? '#fffaf0' : 'rgba(255,250,240,.25)', { lw: 2, shadow: full ? 3 : 0, edge: full ? '#2a2622' : 'rgba(42,38,34,.5)' });
    if (full) { box(x - 12, y - 4, 24, 8, '#8a5a2c', { lw: 1, shadow: 0, edge: false, seed: 5 }); }
    ctx.lineWidth = 3; ctx.strokeStyle = full ? '#2a2622' : 'rgba(42,38,34,.5)'; ctx.beginPath(); ctx.arc(x + 15, y - 2, 6, -1.4, 1.4); ctx.stroke();
  }
  var doorPops = [];
  R.doorPop = function (txt, x, row) { doorPops.push({ text: txt, x: x, row: row, age: 0 }); };
  R.clearDoorPops = function () { doorPops.length = 0; };
  function shortProblem(p) { // for the off-screen arrow: the first few words
    var q = p.replace(/^Printer: ?/, 'Printer ').replace(/^Printer says: /, 'Printer ');
    if (q.length <= 24) return q;
    var cut = q.slice(0, 22), sp = cut.lastIndexOf(' '); return (sp > 10 ? cut.slice(0, sp) : cut) + '...';
  }
  // HALL PASS guide: a dotted line on the floor from Shiv to the ticket door (straight runs along the grid) and the top-centre
  // objective pill. Pure drawing from sim state. The line shows whenever he is not standing on the door; from level 4 on it is fainter.
  function drawHallGuide(s, T, on, room, now) {
    var H = s.hall, sh = s.shiv, S2 = S, touch = ACTKEY === 'tap Shiv';
    if (!on && !sh.hop && H.fixT <= 0 && !s.over) {
      var sx = S2.shivX(s), tx = S2.cellX(T.col), pts = [], r0 = sh.row, rt = T.row;
      if (r0 === 0 || r0 === 5) { pts.push([sx, r0]); pts.push([tx, r0]); if (rt !== r0) pts.push([tx, rt]); }
      else { pts.push([sx, r0]); pts.push([sx, rt]); pts.push([tx, rt]); }
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha = H.level <= 3 ? 0.9 : 0.5;
      for (var pass = 0; pass < 2; pass++) {
        ctx.setLineDash(pass ? [1, 16] : [1, 16]); ctx.lineDashOffset = -now * 22; ctx.lineWidth = pass ? 6 : 10;
        ctx.strokeStyle = pass ? '#fff176' : 'rgba(42,38,34,.55)';
        ctx.beginPath();
        for (var pi = 0; pi < pts.length; pi++) { var q = pj(pts[pi][0], S2.ROW_Y[pts[pi][1]] + 12, 0.03); if (pi) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }
        ctx.stroke();
      }
      ctx.restore();
    }
    // the objective pill, top centre (above the caption bar)
    var dx = T.col - sh.col, D = S2.hallDoors(S2.boardCols(s)), n = 0, k;
    for (k = 0; k < D.length; k++) if (dx > 0 ? (D[k] > sh.col && D[k] <= T.col) : (D[k] < sh.col && D[k] >= T.col)) n++;
    var head, tail, dir, green = false;
    if (on) { head = 'STAND STILL TO FIX'; tail = '(tap ' + (touch ? 'FIX' : 'SPACE') + ' to go faster)'; dir = 0; green = true; }
    else if (T.exit) { head = 'GO TO THE NEXT WING DOORS'; tail = 'stand on a green square'; dir = dx > 0 ? 1 : dx < 0 ? 2 : (T.row === 0 ? 3 : 4); green = true; }
    else {
      head = T.boss ? 'GO TO THE PRINTER' : 'GO TO ROOM ' + room;
      tail = (dx !== 0 ? (n <= 1 ? 'next door ' : n + ' doors ') + (dx > 0 ? 'right' : 'left') + ', ' : '') + (T.row === 0 ? 'far side' : 'near side');
      dir = dx !== 0 ? (dx > 0 ? 1 : 2) : (T.row === 0 ? 3 : 4); // 1 right, 2 left, 3 up, 4 down
    }
    ctx.font = '700 22px ' + FB; var w1 = ctx.measureText(head).width; ctx.font = '700 15px ' + FB; var w2 = ctx.measureText(tail).width;
    var pw = Math.min(820, 70 + w1 + 22 + w2), px0 = 640 - pw / 2, py0 = 4, bob = on ? 0 : Math.sin(now * 5) * 2;
    box(px0, py0, pw, 36, green ? '#eaffef' : '#fff3c2', { lw: 3, shadow: 4, edge: green ? '#3c9a5f' : '#b0262a', seed: 29 });
    if (dir) {
      var ax = px0 + 28 + (dir === 1 ? bob : dir === 2 ? -bob : 0), ay = py0 + 18 + (dir === 3 ? -bob : dir === 4 ? bob : 0), vx = dir === 1 ? 1 : dir === 2 ? -1 : 0, vy = dir === 3 ? -1 : dir === 4 ? 1 : 0;
      paper([ax + vx * 14, ay + vy * 14, ax - vx * 8 - vy * 12, ay - vy * 8 + vx * 12, ax - vx * 8 + vy * 12, ay - vy * 8 - vx * 12], '#ff3b30', { lw: 2, shadow: 1, edge: '#7a1a10' });
    } else circ(px0 + 28, py0 + 18, 9, '#3c9a5f', '#1c5a35');
    text(head, px0 + 54 + w1 / 2, py0 + 19, 22, green ? C.green : C.red, 'center', 'b');
    text(tail, px0 + 54 + w1 + 22 + w2 / 2, py0 + 19, 15, C.ink, 'center', 'b');
    // Money Bags: the one-time hints (Sim.hallHint), a second pill under the objective; drawHallGuide only runs with Show hints on
    var mh = S2.hallHint ? S2.hallHint(s) : null;
    if (mh) {
      ctx.font = '800 20px ' + FB; var mw = Math.min(700, 40 + ctx.measureText(mh.text).width), mx = 12, my = 604;
      box(mx, my, mw, 34, mh.id === 'mb-ring' ? '#ffe4e0' : '#eaffef', { lw: 3, shadow: 4, edge: mh.id === 'mb-ring' ? '#b0262a' : '#3c9a5f', seed: 31 });
      text(mh.text, mx + mw / 2, my + 18, 20, mh.id === 'mb-ring' ? C.red : C.green, 'center', 'b');
    }
  }
  function drawHallOverlay(s, ui, now, dt) {
    var H = s.hall, sh = s.shiv, S2 = S;
    parts.length = 0; rings.length = 0;
    updateFx(dt, now);
    drawFloats(dt);
    // edge telegraph: a "!" chevron where traffic is about to come in (sim HALL.TELEGRAPH; the human bot sees exactly this)
    var inc = S2.hallIncoming(s);
    for (var i = 0; i < inc.length; i++) {
      var I = inc[i], y = S2.ROW_Y[S2.LANE_ROW[I.lane]], ex = I.dir > 0 ? 18 : S2.boardW(s) - 18, q = pj(ex, y + 12, 0.35), d = I.dir > 0 ? 1 : -1, bob = Math.sin(now * 14) * 3 * d;
      if (q.x < -260 || q.x > 1540) continue; // side-scroll: that end of the wing is far off screen, the warning would lie
      q = { x: Math.max(26, Math.min(1254, q.x)), y: q.y }; // the panning hallway camera: keep the warning on screen
      paper([q.x - 14 * d + bob, q.y - 16, q.x + 12 * d + bob, q.y, q.x - 14 * d + bob, q.y + 16], I.adan ? '#2a6fd6' : C.orange, { lw: 2, shadow: 2 });
      text('!', q.x - 4 * d + bob, q.y + 1, 18, '#fff');
    }
    // the ticket (build-2d): a small paper ticket pinned to its door (never a card over the lanes); its text is in the
    // bottom HUD. The hallway camera pans with Shiv, so an off-screen door gets an arrow at the screen edge.
    var T = H.ticket;
    // fix punchlines popping at the door that was just fixed (~2 s)
    for (var dp = doorPops.length - 1; dp >= 0; dp--) {
      var P0 = doorPops[dp]; P0.age += dt;
      if (P0.age > 2.1) { doorPops.splice(dp, 1); continue; }
      var pb = P0.row === 0, pq = pb ? pj(P0.x, 318, 1.22) : pj(P0.x, 724, 0.42), pa = Math.min(1, P0.age * 6, (2.1 - P0.age) * 4), rise = Math.min(1, P0.age * 5) * 12;
      var pl = wrap(P0.text, 290, 18, 'b'); if (pl.length > 3) pl = pl.slice(0, 3);
      var pw = 326, ph = 40 + pl.length * 23, px0 = Math.max(10, Math.min(1270 - pw, pq.x - pw / 2)), py0 = pb ? Math.max(84, pq.y + 18 - ph - rise) : Math.min(pq.y - 14 + (1 - Math.min(1, P0.age * 5)) * 10, 648 - ph);
      ctx.globalAlpha = Math.max(0, pa);
      box(px0, py0, pw, ph, '#eaffef', { lw: 3, shadow: 5, edge: '#3c9a5f', seed: 81 });
      text('FIXED!', px0 + pw / 2, py0 + 17, 18, C.green);
      for (var pk = 0; pk < pl.length; pk++) text(pl[pk], px0 + pw / 2, py0 + 40 + pk * 23, 18, C.ink, 'center', 'b');
      ctx.globalAlpha = 1;
    }
    if (T) {
      var back = T.row === 0, room = (back ? 100 : 101) + T.col * 2, bt = Math.sin(now * 3) * 2;
      var tq = back ? pj(S2.cellX(T.col), 318, 1.22) : pj(S2.cellX(T.col), 724, 0.42); // above the door (clear of Shiv's head) / on the low near wall
      if (tq.x < 30 || tq.x > 1250) {
        // off screen: a BIG arrow at the edge, labelled with the room number and a SHORT version of the problem
        var ed = tq.x < 30 ? -1 : 1, tip = (ed < 0 ? 8 : 1272) + Math.sin(now * 6) * 5 * ed, base = tip - ed * 54, ay = Math.max(150, Math.min(560, tq.y)) + bt, sw = 214, short = shortProblem(T.problem);
        box(ed < 0 ? base - 2 : base - sw + 2, ay - 26, sw, 52, '#fff3c2', { lw: 3, shadow: 4, edge: '#b0262a', seed: 33 });
        paper([tip, ay, base, ay - 40, base, ay + 40], '#ff3b30', { lw: 3, shadow: 4, edge: '#7a1a10' });
        var lx0 = ed < 0 ? base + sw / 2 - 2 : base - sw / 2 + 2;
        text(T.boss ? 'THE PRINTER' : 'ROOM ' + room, lx0, ay - 10, 21, C.red, 'center', 'b');
        text(short, lx0, ay + 13, short.length > 22 ? 12 : 14, C.ink, 'center', 'b');
      } else {
        // the ticket's problem on a big sticky-note sign on its door: readable from across the hall
        var sl = wrap(T.problem, 206, 19, 'b'), sf = 19; if (sl.length > 2) { sf = 16; sl = wrap(T.problem, 206, 16, 'b'); }
        var sw2 = 232, sh3 = 30 + sl.length * (sf + 5) + 6, sx0 = tq.x - sw2 / 2, sy0 = (back ? tq.y + 18 - sh3 : Math.min(tq.y - 14, 650 - sh3)) + bt; // far side: above the door; near side: on the low wall below Shiv's feet
        box(sx0, sy0, sw2, sh3, '#fff176', { lw: 3, shadow: 5, edge: '#b0262a', seed: 31 });
        circ(tq.x, sy0 + 2, 6, '#d9472b', '#7a1a10');
        text(T.boss ? 'STAGE ' + (H.done + 1) + ' OF ' + H.need + '  -  PRINTER' : 'FIX ROOM ' + room, tq.x, sy0 + 17, 12, C.red, 'center', 'b');
        for (var sq0 = 0; sq0 < sl.length; sq0++) text(sl[sq0], tq.x, sy0 + 38 + sq0 * (sf + 5), sf, C.ink, 'center', 'b');
      }
      var on = !sh.hop && sh.col === T.col && sh.row === T.row && sh.stunT <= 0, hq0 = pj(S2.shivX(s), S2.ROW_Y[sh.row] + 12, 1.3);
      if (opts.hints !== false) { drawHallGuide(s, T, on, room, now); }
      if (on) {
        // MASH TO FIX: the bar fills on its own, every Space / E press (or tap of FIX) pushes it on
        var mf = H.fixT > 0 ? 1 - H.fixT / (H.fixTotal || S2.HALL.FIX_TIME) : 0, pulse = 1 + Math.sin(now * 18) * 0.04, mk = ACTKEY === 'tap Shiv' ? 'MASH FIX!' : 'MASH SPACE!';
        var bx = hq0.x - 96, by = sh.row === 0 ? pj(S2.shivX(s), S2.ROW_Y[0] + 12, 0).y + 12 : hq0.y - 74; // far-side door: below his feet (his head is at the top of the screen)
        box(bx, by, 192, 66, '#2a6fd6', { lw: 2, shadow: 4, seed: 92 });
        text(mk, hq0.x, by + 19 * pulse - 2, Math.round(26 * pulse), '#fff', 'center', 'b');
        text(ACTKEY === 'tap Shiv' ? 'tap FIX as fast as you can' : 'or tap E', hq0.x, by + 38, 12, '#dbe8ff', 'center', 'b');
        box(bx + 10, by + 46, 172, 14, '#2a2622', { lw: 1, shadow: 0, seed: 4 });
        if (mf > 0.01) box(bx + 11, by + 47, 170 * mf, 12, mf > 0.75 ? '#7bd36a' : '#3c9a5f', { lw: 0, shadow: 0, edge: false, seed: 6 });
        if (H.fixT > 0) text('tap fast to fix faster', hq0.x, sh.row === 0 ? by + 80 : by - 10, 12, C.ink, 'center', 'b');
      }
    }
    // CABLE HOOK: the patch cable from Shiv's hand to the hook on the wall, drawn while he zips across the lanes
    if (sh.hop && sh.hop.zip) {
      var zh = sh.hop, zf = Math.min(1, zh.t / zh.dur), zy = S2.ROW_Y[zh.fr] + (S2.ROW_Y[zh.tr] - S2.ROW_Y[zh.fr]) * zf, zx = S2.cellX(zh.tc);
      var zh0 = pj(zx, zy + 12, 0.75), zk = zh.tr === 0 ? pj(zx, 318, 1.22) : pj(zx, 700, 0.55), zr = Math.min(1, zf * 5);
      var ex = zh0.x + (zk.x - zh0.x) * zr, ey = zh0.y + (zk.y - zh0.y) * zr, sag = 26 * (1 - zf);
      ctx.save(); ctx.lineCap = 'round';
      ctx.strokeStyle = '#2a2622'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(zh0.x, zh0.y); ctx.quadraticCurveTo((zh0.x + ex) / 2 + 10, (zh0.y + ey) / 2 + sag, ex, ey); ctx.stroke();
      ctx.strokeStyle = '#4aa3ff'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(zh0.x, zh0.y); ctx.quadraticCurveTo((zh0.x + ex) / 2 + 10, (zh0.y + ey) / 2 + sag, ex, ey); ctx.stroke();
      ctx.restore();
      box(ex - 11, ey - 9, 22, 18, '#d9d4c4', { lw: 2, shadow: 2, seed: 77 }); box(ex - 5, ey - 5, 10, 10, '#2a6fd6', { lw: 1, shadow: 0, seed: 78 });
      text('ZIP!', zh0.x + 52, zh0.y - 24, 16, '#2a6fd6', 'center', 'b');
    }
    // a bump: what the kid / ball / mascot / Adan said, over Shiv
    if (sh.stunT > 0 && sh.bubble && !(H.cardT > 0 && sh.hitKind === 'adan')) { var sq = pj(S2.shivX(s), S2.ROW_Y[sh.row] + 12, 1.5); box(sq.x - 90, sq.y - 34, 180, 30, '#fffaf0', { lw: 2, shadow: 3, seed: 12 }); text(sh.bubble, sq.x, sq.y - 19, 16, C.ink, 'center', 'b'); }
    if (ui.tutorialText) drawTutorial(ui.tutorialText, 592); // low on the near wall: clear of the door tickets and the lanes
    // HUD strip
    box(10, 654, 1260, 58, '#fffaf0', { lw: 2.5, shadow: 5, seed: 3 });
    text('LEVEL ' + H.level, 24, 683, 26, C.ink, 'left');
    // the ticket's words live here, never over the lanes (build-2d)
    if (T) {
      text('FIX-IT TICKET  -  ROOM ' + ((T.row === 0 ? 100 : 101) + T.col * 2) + (T.row === 0 ? '  (far side)' : '  (near side)'), 166, 667, 13, C.red, 'left');
      var tl1 = wrap(T.problem, 430, 17, 'b');
      if (tl1.length > 1) { tl1 = wrap(T.problem, 430, 14, 'b'); for (var q1 = 0; q1 < Math.min(2, tl1.length); q1++) text(tl1[q1], 166, 684 + q1 * 16, 14, C.ink, 'left', 'b'); }
      else text(tl1[0] || '', 166, 690, 17, C.ink, 'left', 'b');
    } else if (H.phase === 'exit') {
      text('ALL FIXED IN THIS WING', 166, 667, 13, C.green, 'left');
      text('Head right: NEXT WING doors >>', 166, 690, 17, C.ink, 'left', 'b');
    } else text(H.phase === 'clear' ? 'All fixed!' : 'Next ticket coming...', 166, 683, 17, C.ink, 'left', 'b');
    // side-scroll: the open exit, marked at the right screen edge while it is off screen, over the doors when it is on
    if (H.phase === 'exit') {
      // where to stand to go through: the two exit squares (last column, both safe rows) glow green with STAND HERE, and the
      // dotted guide line + top pill lead there (pill/line follow Show hints; the squares always show)
      var bcx = S2.boardCols(s) - 1, shx = s.shiv, ep = 0.55 + 0.45 * Math.sin(now * 6);
      if (opts.hints !== false) drawHallGuide(s, { col: bcx, row: shx.row <= 2 ? 0 : 5, exit: true }, false, '', now);
      [0, 5].forEach(function (er) {
        var ec = pj(S2.cellX(bcx), S2.ROW_Y[er] + 12, 0.02), eh = pj(S2.cellX(bcx) + S2.CELL * 0.5, S2.ROW_Y[er] + 12, 0.02), rx = Math.max(18, Math.abs(eh.x - ec.x));
        if (ec.x < -60 || ec.x > 1340) return;
        ctx.save(); ctx.globalAlpha = 0.35 + 0.35 * ep; ctx.fillStyle = '#3cdc6a'; ctx.beginPath(); ctx.ellipse(ec.x, ec.y, rx * 1.15, rx * 0.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1; ctx.lineWidth = 4; ctx.strokeStyle = '#1c7a3a'; ctx.setLineDash([10, 7]); ctx.lineDashOffset = -now * 30; ctx.stroke(); ctx.restore();
        var ab = Math.abs(Math.sin(now * 5)) * 10, ay = ec.y - rx * 0.5 - 34 - ab;
        paper([ec.x, ay + 26, ec.x - 16, ay + 6, ec.x + 16, ay + 6], '#3cdc6a', { lw: 2.5, shadow: 2, edge: '#1c5a35' });
        var lx = Math.max(64, Math.min(1280 - 64, ec.x)); // keep the label on screen even when the square is at the edge
        box(lx - 58, ay - 26, 116, 28, '#eaffef', { lw: 2, shadow: 3, edge: '#3c9a5f', seed: 37 + er });
        text('STAND HERE', lx, ay - 12, 15, C.green, 'center', 'b');
      });
      var xq = pj(S2.cellX(S2.boardCols(s) - 1), 520, 1.6), xb = Math.sin(now * 5) * 4;
      if (xq.x > 1230) {
        paper([1262 + xb, 330, 1232 + xb, 304, 1232 + xb, 356], '#3c9a5f', { lw: 2.5, shadow: 3 });
        box(1112 + xb, 316, 118, 28, '#eaffef', { lw: 2, shadow: 2, edge: '#3c9a5f', seed: 35 });
        text('NEXT WING', 1171 + xb, 330, 14, C.green);
      } else {
        box(xq.x - 70, xq.y - 18 + xb, 140, 32, '#3c9a5f', { lw: 2, shadow: 4, seed: 36 });
        text('NEXT WING >>', xq.x, xq.y - 2 + xb, 16, '#fff', 'center', 'b');
      }
    }
    var fx0 = 612; text('FIXED', fx0, 683, 16, C.ink, 'left');
    for (var t = 0; t < H.need; t++) box(fx0 + 58 + t * 26, 671, 21, 24, t < H.done ? '#3c9a5f' : '#e6dcc4', { lw: 1.5, shadow: 1, seed: 40 + t });
    text(H.done + '/' + H.need, fx0 + 64 + H.need * 26, 683, 18, C.ink, 'left');
    text('STREAK ' + H.streak, 862, 683, 18, H.streak >= 3 ? C.blue : C.ink, 'left');
    text(s.score.toLocaleString(), 1062, 683, 24, C.ink, 'right');
    for (var lv = 0; lv < S2.HALL.LIVES; lv++) cup(1092 + lv * 60, 682, lv < H.lives);
    // the cable-hook chip (charges left; greyed at 0): E fires it when he is not on a ticket door
    var hk = H.cable > 0, hkey = ACTKEY === 'tap Shiv' ? 'HOOK' : 'E';
    box(12, 6, 214, 30, hk ? '#2a6fd6' : '#8d8f96', { lw: 2, shadow: hk ? 4 : 1, seed: 95 });
    text(hkey + ': CABLE HOOK x' + H.cable, 119, 21, 16, hk ? '#fff' : '#dcdde0', 'center', 'b');
    // the petty-cash jar (Money Bags): every 5 pocketed bills = a signed PO = +1 cable charge. Shown from level 2 on (never on the boss wing).
    if (H.mb && H.level >= 2) { box(12, 40, 214, 26, '#2e7d4f', { lw: 2, shadow: 2, seed: 96 }); text('PETTY CASH ' + H.jar + '/' + S2.HALL.MB_JAR, 119, 53, 15, '#fff', 'center', 'b'); }
    // BUDGET SEASON chips: purchase orders signed, and the fiscal-year clock once Shiv is in the arena
    if (H.mb && H.mb.meet && H.mb.meet.armed) { var Zm = H.mb.meet; box(12, 70, 214, 26, '#8a6a10', { lw: 2, shadow: 2, seed: 97 }); text('PURCHASE ORDERS ' + Math.min(3, Zm.sigs) + '/3', 119, 83, 15, '#fff', 'center', 'b');
      if (Zm.entered && !Zm.won) { var lf = Math.max(0, Math.ceil(Zm.left)); box(12, 100, 214, 26, lf <= 10 ? '#b0262a' : '#2e4a7a', { lw: 2, shadow: 2, seed: 98 }); text('FISCAL YEAR ENDS IN 0:' + (lf < 10 ? '0' : '') + lf, 119, 113, 15, '#fff', 'center', 'b'); } }
    // level start banner
    var age = s.t - H.levelT0;
    if (H.phase === 'run' && age > 0.55 && age < 3.1) { age -= 0.5;
      var a = Math.min(1, age * 4, (2.6 - age) * 3); ctx.globalAlpha = a;
      box(370, 92, 540, H.adanLevel || H.chaser || (H.mb && H.mb.budget) ? 92 : 70, '#fffaf0', { lw: 3, shadow: 6, seed: 50 + H.level });
      var wn = (H.wing && H.wing.name) || S2.hallWing(H.level).name;
      text('LEVEL ' + H.level + ':  ' + wn, 640, 120, wn.length > 22 ? 22 : 30, C.ink);
      var sub = H.boss ? S2.SUPER_NAME + ' needs his printer fixed. Adan is "helping".' : H.adanLevel ? "ADAN'S CHAIR RUSH: he rolls with the traffic" : H.chaser && H.level === 2 ? 'Adan is coming from behind. Keep moving; cross to shake him.' : H.mb && H.mb.budget ? 'BUDGET SEASON: catch 3 golden POs' : null;
      var fresh = null; for (var kk = 0; kk < S2.HALL.KINDS.length; kk++) if (S2.HALL.KINDS[kk].at === H.level) fresh = S2.HALL.KINDS[kk].name;
      text(H.boss ? 'Walk to the far end: fix the printer in 3 steps (mash it). Dodge the gift cards.' : fresh ? 'NEW: ' + fresh : H.level === S2.HALL.BOSS_LEVEL + 1 ? 'BACK TO THE HALLS: ' + 'Fix ' + H.need + ' tickets along the wing, then out the far end' : 'Fix ' + H.need + ' tickets along the wing, then out the far end', 640, 152, 18, C.blue, 'center', 'b');
      if (sub) text(sub, 640, 174, 16, C.red, 'center', 'b');
      ctx.globalAlpha = 1;
    }
    // Adan caught you: his "request" as a big phishing card
    if (H.cardT > 0 && H.card) {
      var ca = Math.min(1, H.cardT * 3, (2.4 - H.cardT) * 6); ctx.globalAlpha = Math.max(0, ca);
      box(410, 230, 460, 170, '#ffffff', { lw: 3, shadow: 10, edge: '#b0262a', seed: 61 });
      box(410, 230, 460, 40, '#d9472b', { lw: 0, shadow: 0, edge: false, seed: 62 });
      text('NEW MESSAGE FROM ADAN', 640, 251, 18, '#fff');
      var cl = wrap('"' + H.card + '"', 420, 24, 'b'); for (var c2 = 0; c2 < cl.length; c2++) text(cl[c2], 640, 300 + c2 * 30, 24, C.ink, 'center', 'b');
      text("Looks like phishing. Don't click it.", 640, 378, 17, C.red, 'center', 'b');
      ctx.globalAlpha = 1;
    }
    // the Superintendent's thank-you note (he is never shown; only his words on paper)
    if (H.vipT > 0 && H.vip) {
      var va = Math.max(0, Math.min(1, H.vipT * 2.5, (4.2 - H.vipT) * 5)); ctx.globalAlpha = va;
      box(380, 190, 520, 210, '#fffaf0', { lw: 4, shadow: 10, edge: '#1f2f55', seed: 91 });
      box(380, 190, 520, 44, '#1f2f55', { lw: 0, shadow: 0, edge: false, seed: 92 });
      text('A NOTE FROM ' + H.vip.from, 640, 213, 19, '#f5c842');
      text(H.vip.text, 640, 292, 50, C.ink, 'center', 'b');
      text('+' + S2.HALL.BOSS_BONUS.toLocaleString() + ' points. The printer prints.', 640, 346, 20, C.green, 'center', 'b');
      text('Now head for the doors on the right.', 640, 374, 15, C.ink, 'center', 'b');
      ctx.globalAlpha = 1;
    }
    // Adan's boss-wing patter: what he says while he "helps", and the wind-up flag
    if (H.boss && H.phase === 'run') {
      var BA = H.boss.adan, aq = pj(BA.x, S2.ROW_Y[5] + 12, 0.95);
      if (aq.x > 40 && aq.x < 1240) {
        if (BA.wind > 0) { text('!', aq.x, aq.y - 44 - Math.abs(Math.sin(now * 20)) * 6, 44, '#d9472b'); }
        else if (BA.sayT > 0 && BA.say) { box(aq.x - 100, aq.y - 40, 200, 30, '#fffaf0', { lw: 2, shadow: 3, seed: 14 }); text(BA.say, aq.x, aq.y - 25, 16, C.ink, 'center', 'b'); }
      }
    }
    // side-scroll: level complete. The camera glides on right through the doors (render3d) while the WING CARD slides in
    // from the right and covers the screen (the next wing's name + the security tip); when the next level starts it slides
    // on out to the left, so the whole change reads as one scroll to the right.
    if (H.phase === 'clear') {
      var ct = S2.HALL.CLEAR_T - H.clearT, ein = Math.min(1, Math.max(0, (ct - 0.35) / 0.6));
      wingCard(H, H.level, S2.hallWing(H.level + 1).name, 1280 * (1 - ein * ein * (3 - 2 * ein)), true);
    } else if (H.phase === 'run' && H.level > 1 && H.tip && s.t - H.levelT0 < 0.55) {
      var eout = Math.min(1, (s.t - H.levelT0) / 0.55);
      wingCard(H, H.level - 1, (H.wing && H.wing.name) || S2.hallWing(H.level).name, -1280 * eout * eout * (3 - 2 * eout), false);
    }
    drawCaption(ui); drawBanner(dt); // the MONEY BAGS HAS LANDED! banner and the beam-landing flash (hall overlay never called drawBanner before)
  }
  function wingCard(H, lvDone, wingName, ox, skip) {
    ctx.save(); ctx.translate(ox, 0);
    ctx.fillStyle = '#1f3a66'; ctx.fillRect(-40, 0, 1360, 720);
    ctx.fillStyle = '#2f5a99'; ctx.fillRect(-40, 250, 1360, 16); ctx.fillStyle = '#f5c842'; ctx.fillRect(-40, 268, 1360, 6);
    for (var dx = -40; dx < 1320; dx += 160) { ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fillRect(dx, 0, 70, 250); } // lockers
    text('LEVEL ' + lvDone + ' CLEAR   +' + (250 * lvDone + (H.levelHits === 0 ? 150 * lvDone : 0)).toLocaleString() + (H.levelHits === 0 ? '  CLEAN' : ''), 640, 92, 24, '#a8e0a0', 'center', 'b');
    text(lvDone === S.HALL.BOSS_LEVEL ? 'BACK TO THE HALLS:' : 'NEXT:', 640, 150, 22, lvDone === S.HALL.BOSS_LEVEL ? '#ffd23f' : '#fffaf0', 'center', 'b');
    text(wingName + '  >>', 640, 205, wingName.length > 24 ? 40 : 54, '#ffd23f');
    box(330, 318, 620, 180, '#fff3c2', { lw: 2.5, shadow: 6, edge: '#2a6fd6', seed: 71 });
    text('SECURITY TIP', 640, 344, 18, C.blue);
    var tl = wrap(H.tip || '', 560, 26, 'b'); for (var t2 = 0; t2 < tl.length; t2++) text(tl[t2], 640, 388 + t2 * 32, 26, C.ink, 'center', 'b');
    if (skip) text('Level ' + (lvDone + 1) + ' starts in a moment  (' + (ACTKEY === 'tap Shiv' ? 'tap' : 'E or Enter') + ' to skip)', 640, 540, 16, '#d8e2f0', 'center', 'b');
    ctx.restore();
  }
  // build-2c: what standing here does, in words, over Shiv's head, plus the dwell ring at his feet
  var ACTKEY = (typeof window !== 'undefined' && 'ontouchstart' in window) ? 'tap Shiv' : 'press E';
  function actInfo(s) {
    var sh = s.shiv; if (sh.hop || sh.stunT > 0 || s.over) return null;
    var c = sh.col, r = sh.row, b = s.boss;
    if (r === 5) {
      var si = Math.floor(c / 2), sl = S.SHELVES[si];
      if (sh.carry) {
        if (sh.carry.item === 'usb' && sl.item === 'answer' && b && b.active) return { t: 'HAND IN THE USB', k: ACTKEY, ok: true };
        return null;
      }
      if (sl.item === 'answer') { var it = b && b.items ? b.items[sl.side] : null; return it ? { t: 'TAKE: ' + S.ANSWER_ITEMS[it].label, k: ACTKEY, ok: true } : null; }
      if (s.wave < sl.unlock) return { t: sl.label, k: 'opens on wave ' + sl.unlock, ok: false };
      if (sl.item === 'tyrus' && hasTyrus(s)) return { t: 'TYRUS IS ALREADY OUT', k: 'one at a time', ok: false };
      if (s.tickets < sl.price) return { t: sl.label + '  ' + sl.price + (sl.note ? ' - ' + sl.note : ''), k: 'need ' + sl.price + ' tickets', ok: false };
      return { t: sl.label + '  ' + sl.price + (sl.note ? ' - ' + sl.note : ''), k: ACTKEY + ' to buy', ok: true };
    }
    if (r === 0 && sh.carry) {
      var item = sh.carry.item;
      if (c === S.ADAN_COL && b && b.active) return { t: 'GIVE IT TO ADAN', k: ACTKEY, ok: true };
      var pi = S.padByCol(c); if (pi < 0) return null;
      var t = s.towers[pi];
      if (S.TOWERS[item]) {
        if (!t) return { t: 'PLUG IN ' + S.TOWERS[item].name, k: ACTKEY, ok: true };
        if (t.nando) return { t: "GOATNANDO'S PAD", k: 'try another jack', ok: false };
        if (t.kind !== item) return { t: 'SWAP IN ' + S.TOWERS[item].name, k: ACTKEY, ok: true };
        return { t: 'PAD IN USE', k: 'try another jack', ok: false };
      }
      if (item === 'coffee' || item === 'shots') {
        var need = item === 'coffee' ? 1 : 2;
        return t && t.level === need ? { t: S.TOWERS[t.kind].name + '  LV ' + t.level, k: ACTKEY + ': upgrade to LV ' + (t.level + 1), ok: true } : { t: !t ? 'EMPTY PAD' : t.level >= 3 ? 'MAX LEVEL' : 'NEEDS A LEVEL ' + need + ' TOWER', k: 'try another jack', ok: false };
      }
      if (item === 'sticky' && pi === S.NANDO_PAD) return { t: 'FEED IT TO GOATNANDO', k: ACTKEY, ok: true };
    }
    return null;
  }
  R.actInfo = actInfo;
  function drawActPrompt(s, now) {
    var sh = s.shiv;
    // first-run pointer: where the goat chow is, until Shiv carries something
    if (s.tutorial && !sh.carry && !(sh.row === 5 && sh.col <= 1) && opts.hints === false) { // (hints on: the guide's pointer does this)
      var bq = pj(64, 690, 1.15), bob = Math.sin(now * 5) * 5;
      box(bq.x - 112, bq.y - 64 + bob, 224, 40, '#fff3c2', { lw: 2.5, shadow: 5, seed: 77 });
      text('BUY GOAT CHOW HERE', bq.x, bq.y - 44 + bob, 20, C.ink);
      paper([bq.x - 14, bq.y - 22 + bob, bq.x + 14, bq.y - 22 + bob, bq.x, bq.y - 4 + bob], '#e04a2f', { lw: 2, shadow: 2 });
    }
    var A2 = actInfo(s); if (!A2) return;
    var x = S.cellX(sh.col), y = S.ROW_Y[sh.row];
    var hq = pj(x, y + 12, 1.75), fq = pj(x, y + 12, 0.02);
    // the dwell ring: fills in S.DWELL seconds after a sideways arrival, then he acts (E skips the wait)
    if (A2.ok && !sh.acted) {
      var f = Math.min(1, sh.dwell / S.DWELL);
      ctx.save(); ctx.translate(fq.x, fq.y); ctx.scale(1, 0.45);
      ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.arc(0, 0, 38, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(0, 0, 38, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    ctx.font = '26px ' + FD; var w = Math.max(ctx.measureText(A2.t).width, 120) + 36, kw0 = 0; if (A2.ok) { ctx.font = '700 15px ' + FB; kw0 = ctx.measureText(A2.k.toUpperCase()).width + 36; ctx.font = '26px ' + FD; } w = Math.max(w, kw0); var py = hq.y - 34 + Math.sin(now * 4) * 2;
    hq = { x: Math.max(w / 2 + 8, Math.min(1272 - w / 2, hq.x)), y: hq.y }; // keep the whole prompt on screen
    box(hq.x - w / 2, py - 30, w, 62, A2.ok ? '#fffaf0' : '#d8d0bc', { lw: 3, shadow: 6, edge: A2.ok ? '#2a6fd6' : '#6a6458', seed: 91 });
    text(A2.t, hq.x, py - 9, 26, A2.ok ? C.ink : '#4a453c');
    if (A2.ok) { ctx.font = '700 15px ' + FB; var bw3 = Math.max(140, ctx.measureText(A2.k.toUpperCase()).width + 24); box(hq.x - bw3 / 2, py + 8, bw3, 22, '#2a6fd6', { lw: 1.5, shadow: 0, seed: 92 }); text(A2.k.toUpperCase(), hq.x, py + 19, 15, '#ffffff', 'center', 'b'); }
    else text(A2.k, hq.x, py + 19, 15, '#4a453c', 'center', 'b');
  }
  // the tutorial card: one line per '\n', the first (how to hop) smaller, the second (what to do now) bigger
  function drawTutorial(t, y0) {
    var L = t.split('\n'), sz = L.map(function (l, i) { return L.length > 1 && i === 0 ? 18 : 24; }), w = 0;
    for (var i = 0; i < L.length; i++) { ctx.font = sz[i] + 'px ' + FD; w = Math.max(w, ctx.measureText(L[i]).width); }
    var k2 = Math.min(1, 1180 / (w + 40)), hgt = 14;
    for (i = 0; i < L.length; i++) hgt += sz[i] * k2 + 8;
    box(640 - (w * k2 + 40) / 2, y0, w * k2 + 40, hgt, '#fffaf0', { lw: 2, shadow: 5 });
    var y = y0 + 10;
    for (i = 0; i < L.length; i++) { y += sz[i] * k2 / 2 + 4; text(L[i], 640, y, Math.floor(sz[i] * k2), i === 0 && L.length > 1 ? '#3a4a66' : C.ink); y += sz[i] * k2 / 2 + 4; }
  }
  function drawBossOverlay(s, now) {
    var b = s.boss; if (!b) return;
    if (b.active) {
      var n = Math.ceil(b.urge / 10 - 0.001), ux = 12, uy = 76;
      box(ux, uy, 312, 40, 'rgba(255,250,240,.95)', { lw: 1.5, seed: 540, shadow: 4 });
      text("ADAN'S URGE", ux + 62, uy + 13, 14, C.ink); text('TO CLICK', ux + 62, uy + 29, 14, C.ink);
      for (var m = 0; m < 10; m++) {
        var mx = ux + 132 + m * 17;
        if (m < n) { paper([mx - 6, uy + 8, mx + 6, uy + 8, mx + 7, uy + 32, mx - 7, uy + 32], '#e5e5e0', { shadow: 1, lw: 1.2 }); ctx.fillStyle = '#888'; ctx.fillRect(mx - 0.5, uy + 8, 1, 9); }
        else { ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.setLineDash([2, 2]); ctx.strokeRect(mx - 6, uy + 8, 12, 24); ctx.setLineDash([]); }
      }
    }
    if (b.fight === 2) drawBoss2Overlay(s, b, now);
    if (b.stage === 'round' && b.cfg && (b.cfg.like === 'link' || b.cfg.like === 'push')) b = Object.assign({}, b, { cfg: Object.assign({}, b.cfg, { key: b.cfg.like }) });
    if (b.stage === 'round' && b.cfg) {
      // a fixed spot in the top-right corner, right of Adan and above the Core lamps: no tower, pad or lane sits under it
      var dq = { x: 1186, y: 124 };
      if (b.cfg.key === 'link') {
        var open = b.windT / b.windMax < 0.6;
        ctx.save(); ctx.translate(dq.x, dq.y); ctx.rotate(-0.05);
        paper([-62, -36, 62, -36, 62, 36, -62, 36], '#fbfbf6', { edge: '#6a7894', shadow: 6 });
        ctx.strokeStyle = '#6a7894'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-62, -36); ctx.lineTo(0, open ? -56 : 4); ctx.lineTo(62, -36); ctx.stroke();
        text('URGENT', 0, -10, 22, C.red);
        text('Your account will', 0, 12, 12, C.ink, 'center', 'b'); text('be CLOSED.', 0, 26, 12, C.ink, 'center', 'b');
        ctx.restore();
        drawCursor(dq.x + 20, dq.y + 10, b, now);
      } else if (b.cfg.key === 'push') {
        var buzz = Math.sin(now * 60) * 1.5;
        box(dq.x - 16 + buzz, dq.y - 28, 32, 52, '#22252b', { seed: 520, shadow: 5 });
        box(dq.x - 12 + buzz, dq.y - 23, 24, 40, '#e8f1ff', { shadow: 0, seed: 521 });
        for (var c = 0; c < 4; c++) { ctx.save(); ctx.translate(dq.x - 70 - c * 26, dq.y - 20 + c * 8); ctx.rotate(-0.2 + c * 0.1); box(-20, -12, 40, 24, '#fff', { edge: C.blue, lw: 1.5 }); ctx.restore(); }
        drawCursor(dq.x + buzz, dq.y + 6, b, now);
      } else if (b.cfg.key === 'sticky') {
        box(dq.x - 18, dq.y - 18, 36, 36, '#ffe066', { seed: 530, shadow: 4 });
      }
    }
    if (clickDrop > 0) {
      var f = Math.min(1, (1.2 - clickDrop) / 0.2), cq = pj(S.DESK.x - 60, S.DESK.y + 40, 1.0);
      ctx.save(); ctx.translate(cq.x, -60 + f * (cq.y + 60)); ctx.rotate(-0.08);
      box(-120, -48, 240, 96, '#fff', { lw: 3, shadow: 8 }); text('CLICK', 24, 0, 50, C.red);
      drawHand(-78, 0, true);
      ctx.restore();
      clickDrop -= 1 / 60;
    }
  }

  // title overlay in 3D mode: the cut-paper logo and the trial label (the cast is in the 3D scene)
  // HOLIDAY snow on the title: paper flakes drifting down (static when Reduced motion is on). Deterministic per flake, no state.
  function drawSnow(now) {
    if (!A.HOLIDAY) return;
    ctx.save();
    for (var i = 0; i < 90; i++) {
      var sz = 2 + (i * 7 % 4), spd = 22 + (i * 13 % 5) * 9, tt = opts.reduced ? 0 : now;
      var x = (i * 137.5 + Math.sin(tt * 0.6 + i) * 16) % 1280, y = ((i * 83.3 + tt * spd) % 760) - 20;
      ctx.globalAlpha = 0.55 + (i % 4) * 0.12; ctx.fillStyle = '#fffdf6';
      ctx.beginPath(); ctx.arc(x < 0 ? x + 1280 : x, y, sz, 0, 6.2832); ctx.fill();
    }
    ctx.restore();
  }

  R.drawTitleOverlay = function (now, t) {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    var red = opts.reduced;
    // line 1: white letters on a strip of blue tape
    var l1 = "DON'T BE ADAN:", l2 = 'UPTIME';
    // drop-in: every piece is settled by t = 1.2 s; the clock is wall time (main.js), so a slow GPU cannot strand it mid-drop
    var drop = function (d) { return red ? 1 : easeBack(Math.max(0, Math.min(1, (t - d) / 0.4))); };
    var LX = 384, Y1 = 62, Y2 = 172;
    var f0 = drop(0.1);
    ctx.save(); ctx.translate(LX, Y1 - (1 - f0) * 160); ctx.rotate(-0.03);
    paper([-292, -32, 292, -37, 298, 34, -288, 37], C.blue, { shadow: 8, lw: 2, edge: '#173f80' });
    ctx.font = '48px ' + FD; var w1 = ctx.measureText(l1).width, sc1 = Math.min(1, 540 / w1), cx = -w1 * sc1 / 2;
    for (var i = 0; i < l1.length; i++) { var ch = l1[i], cw = ctx.measureText(ch).width * sc1; text(ch, cx + cw / 2, 2 + Math.sin(now * 3 + i) * (red ? 0 : 1.2), 48 * sc1, '#fffaf0', 'center', 'd'); ctx.font = '48px ' + FD; cx += cw; }
    ctx.restore();
    // line 2: big layered paper letters, each its own cut-out with a white border and a cast shadow; spaced by measured width + 18 px
    // so the borders never touch, and scaled down if the word would pass 600 px (it must stay left of the menu cards at x 840)
    var FS = 124; ctx.font = FS + 'px ' + FD;
    var gap = 18, w2 = 0, cws = [];
    for (i = 0; i < l2.length; i++) { cws.push(ctx.measureText(l2[i]).width); w2 += cws[i]; }
    w2 += (l2.length - 1) * gap;
    var sc2 = Math.min(1, 600 / w2); FS = Math.round(FS * sc2); gap *= sc2; w2 *= sc2;
    cx = LX - w2 / 2;
    var cols = [C.orange, '#f5c842', C.orange, '#f5c842', C.orange, '#f5c842'];
    for (i = 0; i < l2.length; i++) {
      ch = l2[i]; cw = cws[i] * sc2;
      var fi = drop(0.3 + i * 0.08), wob = red ? 0 : Math.sin(now * 2.2 + i * 1.3) * 0.025;
      ctx.save(); ctx.translate(cx + cw / 2, Y2 - (1 - fi) * 240); ctx.rotate(wob + (i % 2 ? 0.025 : -0.025));
      ctx.font = FS + 'px ' + FD; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.fillStyle = 'rgba(0,0,0,.38)'; ctx.fillText(ch, 7, 10);
      ctx.strokeStyle = '#fffaf0'; ctx.lineWidth = 16; ctx.strokeText(ch, 0, 0);
      ctx.strokeStyle = '#3a2a1c'; ctx.lineWidth = 4; ctx.strokeText(ch, 0, 0);
      ctx.fillStyle = cols[i]; ctx.fillText(ch, 0, 0);
      ctx.save(); ctx.beginPath(); ctx.rect(-cw / 2 - 10, -FS * 0.55, cw + 20, FS * 0.42); ctx.clip(); ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillText(ch, 0, 0); ctx.restore();
      ctx.restore();
      cx += cw + gap;
    }
    // tagline ribbon: under the diorama, clear of every head on the board
    if (t > 1.0 || red) {
      var ta = red ? 1 : Math.min(1, (t - 1.0) / 0.25);
      ctx.save(); ctx.globalAlpha = ta; ctx.translate(LX, 628); ctx.rotate(0.01);
      paper([-322, -17, 322, -15, 318, 17, -320, 18], 'rgba(34,30,27,.92)', { shadow: 4, lw: 1 });
      text('Run the hallway. Plug in the goat. Keep the network up.', 0, 1, 19, '#fbf3dc', 'center', 'b');
      ctx.restore();
    }
    // the label (hard rule): small, in a corner, always visible
    ctx.save(); ctx.translate(14, 702);
    box(0, -14, 238, 24, 'rgba(255,250,240,.92)', { shadow: 2, lw: 1 });
    text('CARICATURE - INTERNAL TRIAL', 119, -2, 13, '#b8321c', 'center', 'd');
    ctx.restore();
    drawSnow(now);
  };

  R.drawTitle = function (now, t) {
    if (!ctx || !bg) return;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    // pop-up book page opening
    var open = opts.reduced ? 1 : Math.min(1, t / 0.6);
    ctx.fillStyle = '#3b2a1e'; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(640, 360); ctx.scale(1, easeBack(open) * 0.98 + 0.02); ctx.translate(-640, -360);
    ctx.drawImage(bg, 0, 0, W, H);
    ctx.fillStyle = 'rgba(30,20,10,.35)'; ctx.fillRect(0, 0, W, H);
    ctx.restore();
    if (open < 1) return;
    var tt = t - 0.6;
    // Copy-Krises peeking round the door
    A.draw(ctx, 'kris_zombie_walk_1', 40 + Math.sin(now * 1.5) * 6, 250, { h: 110 });
    A.draw(ctx, 'kris_zombie_walk_3', 10 + Math.sin(now * 1.3 + 1) * 6, 262, { h: 100, alpha: 0.9 });
    // the man in the back, tiny, sipping in a far doorway
    box(600, 120, 40, 80, '#1c2a2c', { seed: 3 });
    A.draw(ctx, Math.floor(now) % 3 === 0 ? 'edit_sip' : 'edit_idle', 620, 196, { h: 52, shadow: 0 });
    // Shiv with a patch cable, left
    A.draw(ctx, 'shiv_idle', 230, 640, { h: 250 });
    A.draw(ctx, 'prop_patch_tangle', 300, 520, { h: 80 });
    // Adan at his desk, about to click, right
    A.draw(ctx, Math.floor(now * 1.2) % 4 === 0 ? 'adan_boss_click' : 'adan_boss_idle', 1150, 640, { h: 270 });
    box(1050, 560, 220, 22, '#a77d4f', { seed: 601 }); box(1060, 582, 200, 60, '#8d6640', { seed: 602 });
    // GoatNando trots in from the right; the letters jump as each hoof lands
    var gx = Math.max(880, 1400 - tt * 420), trot = gx > 880;
    var fr = trot ? 'goatnando_trot_' + (Math.floor(now * 8) % 4) : (Math.sin(now * 3) > 0.3 ? 'goatnando_chew' : 'goatnando_idle');
    A.draw(ctx, fr, gx, 650, { h: 220, flip: false });
    var hoof = trot ? Math.abs(Math.sin(now * 8 * Math.PI / 2)) : 0;
    // title letters
    var title1 = "DON'T BE ADAN:", title2 = 'UPTIME';
    ctx.save(); ctx.translate(640, 120); ctx.rotate(-0.02);
    paper([-420, -70, 420, -76, 430, 90, -430, 96], '#fff5dc', { shadow: 8 });
    var x0 = -ctx.measureText ? 0 : 0;
    ctx.font = '54px ' + FD; var w1 = ctx.measureText(title1).width, cx = -w1 / 2;
    for (var i = 0; i < title1.length; i++) { var ch = title1[i], cw = ctx.measureText(ch).width; text(ch, cx + cw / 2, -26 - (hoof * ((i % 3) === Math.floor(now * 8) % 3 ? 10 : 0)), 54, C.ink); cx += cw; }
    ctx.font = '92px ' + FD; var w2 = ctx.measureText(title2).width; cx = -w2 / 2;
    for (i = 0; i < title2.length; i++) { ch = title2[i]; cw = ctx.measureText(ch).width; text(ch, cx + cw / 2, 46 - (hoof * ((i % 2) === Math.floor(now * 8) % 2 ? 12 : 0)), 92, i % 2 ? C.blue : C.orange, 'center', 'd', 6); cx += cw; }
    void x0;
    ctx.restore();
    text('Run the hallway, plug in the goat, and keep the network up while Adan clicks on everything.', 640, 232, 18, '#fff', 'center', 'b', 4);
    // label (hard rule)
    ctx.save(); ctx.translate(1262, 24); ctx.rotate(0.03); text('CARICATURE - INTERNAL TRIAL', 0, 0, 16, '#ff6a50', 'right', 'd', 4); ctx.restore();
    drawSnow(now);
  };

  R.drawEnd = function (s, result, now, t) {
    if (!ctx || !bg) return;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.drawImage(bg, 0, 0, W, H);
    var win = result === 'win';
    // the core switch: every lamp lit, or dark with one lamp coming back
    var keepU = s.uptime;
    if (!win) s.uptime = t > 3.2 ? 10 : 0;
    drawCore(s, now);
    s.uptime = keepU;
    if (!win) {
      ctx.fillStyle = 'rgba(5,8,16,' + (t > 3.2 ? 0.62 : 0.72) + ')'; ctx.fillRect(0, 0, W, H);
      var em = 0.5 + 0.5 * Math.sin(now * 3);
      circ(60, 90, 10, 'rgba(255,80,40,' + em + ')');
      A.draw(ctx, 'prop_patch_tangle', 420, 560, { h: 90, variant: t > 3.2 ? '' : 'g' });
      // Tyrus walks in after 1.5 s, kneels, plugs in one cable. He does not look at the lens.
      if (t > 1.5) {
        var tx = Math.min(470, 1300 - (t - 1.5) * 500);
        A.draw(ctx, tx > 470 ? 'tyrus_walk_' + (Math.floor(now * 6) % 2) : 'tyrus_fix', tx, 640, { h: 200, flip: true });
      }
      text('NETWORK: DOWN', 640, 120, 64, '#e9e1cc', 'center', 'd', 6);
      return;
    }
    for (var c = 0; c < 30; c++) { ctx.fillStyle = CONF[c % 5]; ctx.fillRect((c * 97 + 13) % 1280, 300 + (c * 53) % 60 + Math.sin(now + c) * 2, 6, 4); }
    ctx.save(); ctx.translate(640, 120); ctx.rotate(-0.02);
    paper([-330, -50, 330, -46, 320, 50, -334, 46], '#efe2b8', { shadow: 6 });
    text('NETWORK: UP', 0, 2, 62, C.blue);
    ctx.restore();
    var gx = ((t * 260) % 1700) - 200;
    A.draw(ctx, 'goatnando_trot_' + (Math.floor(now * 8) % 4), gx, 700, { h: 170 });
    A.draw(ctx, Math.floor(now * 2) % 2 ? 'shiv_cheer' : 'shiv_idle', 170, 620, { h: 210 });
    A.draw(ctx, 'adan_boss_laugh', 400, 620, { h: 220 });
    ctx.save(); ctx.translate(400, 470); ctx.rotate(0.08); box(-70, -16, 140, 32, '#fff', { lw: 2 }); text('I REPORTED IT', 0, 1, 16, C.blue); ctx.restore();
    drawHerdGoat(580, 610, null, now, false);
    A.draw(ctx, 'tyrus_fix', 720, 620, { h: 200 });
    A.draw(ctx, 'kris_normal_idle', 880, 620, { h: 205 });
    ctx.save(); ctx.translate(920, 520); ctx.rotate(-0.1); box(-24, -30, 48, 60, '#fffdf6', { lw: 1.5 }); ctx.restore();
  };
})();
