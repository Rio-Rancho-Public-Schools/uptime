/* Sprite loading and pre-scaling. Sprites are big cut-paper renders (~370 px tall); each is drawn once per
 * on-screen size into an offscreen canvas at the device pixel ratio, with matching shadow / grey / white variants. */
(function () {
  'use strict';
  var U = window.UPTIME = window.UPTIME || {};
  // name: [width, height, anchorX, anchorY]  (copied from assets/sprites/manifest.json so file:// works without fetch)
  var MAN = {
    shiv_idle: [189, 372, 0.4929, 0.9566], shiv_walk_0: [216, 373, 0.6441, 0.954], shiv_walk_1: [189, 371, 0.4866, 0.972],
    shiv_walk_2: [218, 372, 0.3507, 0.955], shiv_walk_3: [189, 372, 0.5024, 0.971], shiv_stunned: [257, 375, 0.4949, 0.9569],
    shiv_cheer: [256, 376, 0.5412, 0.9544], adan_boss_idle: [296, 572, 0.4932, 0.961], adan_boss_click: [372, 572, 0.4878, 0.961],
    adan_boss_laugh: [404, 578, 0.5157, 0.9577], adan_boss_hurt: [531, 580, 0.5693, 0.9461], adan_boss_defeated: [318, 575, 0.3867, 0.9493],
    adan_head_m0: [290, 252, 0.4941, 1.0714], shiv_head_m0: [214, 252, 0.4939, 1.0275],
    kris_zombie_walk_0: [368, 375, 0.4773, 0.9565], kris_zombie_walk_1: [367, 378, 0.4289, 0.9618],
    kris_zombie_walk_2: [368, 378, 0.4145, 0.9441], kris_zombie_walk_3: [369, 376, 0.4645, 0.9702],
    kris_zombie_hit: [320, 377, 0.5071, 0.9386], kris_zombie_down: [375, 325, 0.1409, 0.5199], kris_normal_idle: [192, 372, 0.4937, 0.9561],
    tyrus_idle: [180, 372, 0.4946, 0.9579], tyrus_fix: [258, 372, 0.4134, 0.9579], tyrus_walk_0: [234, 374, 0.5142, 0.9558],
    tyrus_walk_1: [179, 372, 0.4942, 0.9701], goatnando_idle: [214, 272, 0.4526, 0.9716], goatnando_trot_0: [212, 275, 0.4711, 0.9688],
    goatnando_trot_1: [217, 270, 0.4503, 0.99], goatnando_trot_2: [215, 272, 0.4344, 0.9684], goatnando_trot_3: [209, 272, 0.4551, 0.9875],
    goatnando_scream: [193, 282, 0.5018, 0.9739], goatnando_spit: [214, 274, 0.4526, 0.9724], goatnando_chew: [214, 272, 0.4526, 0.9716],
    goatnando_head_scream: [179, 252, 0.4914, 0.8175], edit_idle: [214, 372, 0.4149, 0.9684], edit_sip: [202, 373, 0.4396, 0.9672],
    edit_cup_stack: [260, 381, 0.5169, 0.9703], cup_10shots: [126, 212, 0.4895, 0.8645], prop_laptop: [229, 162, 0.4981, 1.0205],
    prop_netswitch: [390, 162, 0.5054, 0.963], prop_patch_tangle: [142, 162, 0.5357, 0.7061], prop_sparks: [232, 162, 0.4398, 0.9743],
    prop_mug: [189, 162, 0.3748, 0.7668],
    // Money Bags (title cameo + HALL PASS); sprite-kit/src/kit/MoneyBags.tsx, tools/post_mb.py
    moneybags_idle: [264, 552, 0.4976, 0.9621],
    moneybags_grab: [381, 556, 0.4069, 0.9599],
    moneybags_throw_wind: [357, 554, 0.4293, 0.9523],
    moneybags_throw: [620, 556, 0.2416, 0.9536],
    moneybags_laugh: [242, 554, 0.5899, 0.9571],
    moneybags_panic: [448, 628, 0.5515, 0.9643],
    moneybags_head_m0: [211, 252, 0.4911, 1.0224],
    moneybags_head_m1: [211, 252, 0.4911, 1.0224],
    moneybags_head_m2: [211, 252, 0.4911, 1.0224],
    moneybags_head_m3: [211, 252, 0.4911, 1.0224],
    prop_moneytree: [297, 432, 0.491, 0.9316],
    prop_bill: [98, 57, 0.5038, 0.8947],
    prop_cashwad: [139, 92, 0.4954, 0.9491],
    prop_ufo: [444, 182, 0.4995, 0.9442],
    prop_gold_po: [127, 162, 0.4942, 0.9459],
    prop_calc: [114, 126, 0.5, 0.9], prop_stapler: [126, 90, 0.5, 0.9], prop_binder: [112, 132, 0.5, 0.9], prop_denied: [118, 120, 0.5, 0.9]
  };
  // HOLIDAY switch: ONE flag. true = Shiv wears the baked Santa hat everywhere (the shiv_*_santa.png files, made by
  // tools/make_santa.py); false = the original sprites. ?holiday=0 / ?holiday=1 overrides it for testing. Turn off in January.
  var HOLIDAY = true;
  (function () { var q = /[?&]holiday=([01])/.exec(location.search); if (q) HOLIDAY = q[1] === '1'; })();
  // [width, height, anchorX, anchorY, original (hatless) height]: the canvas is taller, the 5th number keeps Shiv the same size
  var SANTA = {
    shiv_idle: [214, 453, 0.4353, 0.9644, 372], shiv_walk_0: [250, 455, 0.5565, 0.9623, 373], shiv_walk_1: [218, 453, 0.4219, 0.9771, 371],
    shiv_walk_2: [218, 453, 0.3507, 0.963, 372], shiv_walk_3: [210, 453, 0.4522, 0.9762, 372], shiv_carry: [244, 446, 0.4968, 0.9643, 413],
    shiv_cheer: [256, 458, 0.5412, 0.9626, 376], shiv_stunned: [257, 456, 0.4949, 0.9646, 375], shiv_head_m0: [297, 380, 0.3727, 1.0182, 252]
  };
  var FILE = {};
  if (HOLIDAY) Object.keys(SANTA).forEach(function (k) { if (MAN[k]) { MAN[k] = SANTA[k]; FILE[k] = k + '_santa'; } });
  var imgs = {}, cache = {}, loaded = 0, total = 0, failed = [];
  var A = U.Assets = { HOLIDAY: HOLIDAY, MAN: MAN, imgs: imgs, ready: false, pr: 1, paper: null, paperImg: null, failed: failed };

  A.load = function (done) {
    var names = Object.keys(MAN);
    total = names.length + 1;
    function one() { loaded++; if (loaded >= total) { A.ready = true; if (done) done(); } }
    names.forEach(function (n) {
      var im = new Image();
      im.onload = one;
      im.onerror = function () { failed.push(n); one(); };
      im.src = 'assets/sprites/' + (FILE[n] || n) + '.png';
      imgs[n] = im;
    });
    var p = new Image();
    p.onload = function () { A.paperImg = p; one(); };
    p.onerror = function () { one(); };
    p.src = 'assets/paper.jpg';
  };
  A.progress = function () { return total ? loaded / total : 0; };

  A.setPixelRatio = function (pr) {
    pr = Math.max(0.5, Math.min(2.5, pr));
    if (Math.abs(pr - A.pr) > 0.01) { A.pr = pr; cache = {}; }
  };

  // variant: '' normal, 's' shadow silhouette, 'g' grey (unplugged), 'w' white flash
  A.get = function (name, h, variant) {
    var m = MAN[name], im = imgs[name];
    if (!m || !im || !im.complete || !im.naturalWidth) return null;
    var hh = Math.round(h), key = name + '|' + hh + '|' + (variant || '');
    var c = cache[key];
    if (c) return c;
    var scale = hh / (m[4] || m[1]), w = m[0] * scale, fh = m[1] * scale; // m[4]: hatless height, so the figure keeps its size
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.ceil(w * A.pr)); cv.height = Math.max(1, Math.ceil(fh * A.pr));
    var g = cv.getContext('2d');
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    // two-step downscale for very large reductions keeps the cut edges crisp
    var src = im, sw = im.naturalWidth, sh = im.naturalHeight;
    if (sw > cv.width * 2.5) {
      var mid = document.createElement('canvas');
      mid.width = cv.width * 2; mid.height = cv.height * 2;
      var mg = mid.getContext('2d'); mg.imageSmoothingQuality = 'high';
      mg.drawImage(im, 0, 0, mid.width, mid.height);
      src = mid;
    }
    g.drawImage(src, 0, 0, cv.width, cv.height);
    if (variant === 's' || variant === 'w' || variant === 'g') {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = variant === 's' ? '#000' : (variant === 'w' ? '#fff' : 'rgba(70,72,80,0.62)');
      g.fillRect(0, 0, cv.width, cv.height);
    }
    c = { cv: cv, w: w, h: fh, ax: m[2], ay: m[3] };
    cache[key] = c;
    return c;
  };

  // draw a sprite with its feet at (x, y). opts: {h, flip, alpha, shadow (px), variant, rot, sx, sy}
  A.draw = function (ctx, name, x, y, o) {
    o = o || {};
    var h = o.h || 64;
    var sp = A.get(name, h, o.variant || '');
    if (!sp) return false;
    var sx = (o.sx || 1) * (o.flip ? -1 : 1), sy = o.sy || 1;
    ctx.save();
    ctx.translate(x, y);
    if (o.rot) ctx.rotate(o.rot);
    ctx.scale(sx, sy);
    var dx = -sp.ax * sp.w, dy = -sp.ay * sp.h;
    if (o.shadow !== 0) {
      var sh = A.get(name, h, 's');
      if (sh) {
        ctx.globalAlpha = (o.alpha == null ? 1 : o.alpha) * 0.22;
        var off = o.shadow || 3;
        ctx.drawImage(sh.cv, dx + off * (o.flip ? -1 : 1), dy + off, sp.w, sp.h);
      }
    }
    ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
    ctx.drawImage(sp.cv, dx, dy, sp.w, sp.h);
    if (o.flash) {
      var wv = A.get(name, h, 'w');
      if (wv) { ctx.globalAlpha = o.flash; ctx.drawImage(wv.cv, dx, dy, sp.w, sp.h); }
    }
    ctx.restore();
    return true;
  };
})();
