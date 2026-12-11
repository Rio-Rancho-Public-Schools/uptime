/* Game controller: layout + letterboxing, fixed 60 Hz loop with hit-stop, sim events -> sound, captions, juice. */
(function () {
  'use strict';
  var U = window.UPTIME, S = U.Sim, R = U.Render, A = U.Assets, Au = U.Audio, UI = U.UI, I = U.Input;
  var G = U.Game = { state: 'loading', s: null, mode: 'coffee' };
  var canvas, uiEl, gutL, gutR, view = { x: 0, y: 0, w: 1280, h: 720, k: 1 };
  var slowT = 0, acc = 0, last = 0, hitstop = 0, stateT = 0, now = 0, tickAcc = 0, lastBleat = -9, stampTimes = [], lastSpitSfx = 0, lastPlane = 0;
  var touch = U.touch, phone = U.phone; // config.js: the one phone rule
  var params = new URLSearchParams(location.search);
  var OD_DBG = +params.get('od') || 0, JAM_DBG = params.get('jam') != null ? +params.get('jam') : -1, jamDone = false; // build-2d debug
  // shared TOP 10: runs started with debug/cheat params are not ranked (the server also checks every score); forced end screens (?scene=win etc.)
  // only rank when ?lb= points at a test board, with ?endscore= ?endlevel= ?endsec= to shape the fake run
  var CHEAT_PARAMS = ['wave', 'level', 'bot', 't', 'tt', 'freeze', 'lives', 'tw', 'carry', 'od', 'jam', 'clear', 'exit', 'cable', 'mashp', 'boss', 'mb', 'kind', 'scol', 'mbhold', 'catch', 'zip', 'selftest', 'seed'];
  G.unranked = CHEAT_PARAMS.some(function (k) { return params.get(k) != null; });
  G.fakeEnd = false;
  var TT = +params.get('tt') || 0, FREEZE = +params.get('freeze') || 0, SCREAM_AT = +params.get('scream') || 0, screamFired = false;

  // ---------------------------------------------------------------- layout
  function layout() {
    var vw = window.innerWidth, vh = window.innerHeight;
    // portrait: a phone (or any narrow portrait window on a touch-less phone browser) gets the "turn it sideways" card
    var portrait = vh > vw && (touch || (U.phoneParam !== '0' && vw <= 600));
    var gut = touch ? (phone ? 70 : 76) : 0, strip = 0;
    var gutLw = (phone && UI.settings.dpad) ? 152 : gut; // the four-way pad needs three 48 px buttons across the left gutter
    var availW = vw, availH = vh;
    var useGutters = false;
    if (touch) {
      // gutters if the screen is wider than 16:9 by enough; otherwise a strip under the canvas. A phone in landscape always gets
      // gutters (the buttons sit beside the board under the thumbs; a strip would shrink the board too far)
      var hFit = vh, wFit = hFit * 16 / 9;
      if (vw - wFit >= gut + gutLw - 4 || (phone && vw > vh)) { useGutters = true; availW = vw - gut - gutLw; }
      else { strip = 70; availH = vh - strip; }
    }
    var k = Math.min(availW / 1280, availH / 720);
    var w = Math.floor(1280 * k), h = Math.floor(720 * k);
    var x = Math.floor(useGutters ? gutLw + (availW - w) / 2 : (vw - w) / 2), y = Math.floor((availH - h) / 2);
    view = { x: x, y: y, w: w, h: h, k: k };
    canvas.style.left = x + 'px'; canvas.style.top = y + 'px'; canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    uiEl.style.left = x + 'px'; uiEl.style.top = y + 'px'; uiEl.style.transform = 'scale(' + k + ')';
    // phone panels are laid out in real screen pixels and scaled back up by 1/k inside the scaled overlay (css/game.css body.phone)
    uiEl.style.setProperty('--pk', String(1 / k)); uiEl.style.setProperty('--cw', w + 'px'); uiEl.style.setProperty('--ch', h + 'px');
    R.resize(w, h, window.devicePixelRatio || 1);
    var gl = document.getElementById('gl'), vg = document.getElementById('vig');
    [gl, vg].forEach(function (el) { el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.width = w + 'px'; el.style.height = h + 'px'; });
    if (U.R3 && U.R3.ok) U.R3.resize(w, h, window.devicePixelRatio || 1);
    document.body.classList.toggle('touch', touch);
    document.body.classList.toggle('phone', phone);
    document.body.classList.toggle('strip', touch && !useGutters);
    if (touch && useGutters) {
      gutL.style.cssText = 'left:0;top:0;width:' + x + 'px;height:' + vh + 'px';
      gutR.style.cssText = 'left:' + (x + w) + 'px;top:0;width:' + (vw - x - w) + 'px;height:' + vh + 'px';
    } else if (touch) {
      gutL.style.cssText = 'left:0;top:' + (y + h) + 'px;width:' + Math.floor(vw / 2) + 'px;height:' + (vh - y - h) + 'px';
      gutR.style.cssText = 'left:' + Math.floor(vw / 2) + 'px;top:' + (y + h) + 'px;width:' + Math.ceil(vw / 2) + 'px;height:' + (vh - y - h) + 'px';
    }
    UI.rotate(portrait);
    if (portrait && G.state === 'play') G.pause();
  }
  G.relayout = layout;
  G.toLogical = function (cx, cy) {
    var p = { x: (cx - view.x) / view.k, y: (cy - view.y) / view.k };
    // 3D: anything under the HUD + caption band is a point on the board (raycast onto the diorama)
    if (U.R3 && U.R3.ok && p.y > 92) { var b = U.R3.pick(p.x, p.y); if (b) return b; }
    return p;
  };

  // ---------------------------------------------------------------- game flow
  G.menuOpen = function () { return G.state !== 'play'; };
  G.start = function (mode) {
    UI.close(); R.clearFx(); UI.resetCaptions(); if (U.R3 && U.R3.reset) U.R3.reset();
    var tutorial = !UI.lsGet('uptime.tutorialDone', false) && !params.get('wave') && params.get('tutorial') !== '0';
    var seed = params.get('seed') ? +params.get('seed') : (Date.now() & 0x7fffffff);
    G.mode = mode || 'coffee';
    document.body.classList.toggle('hallmode', G.mode === 'hall'); // touch gutters: FIX in HALL PASS, SCREAM / OVERDRIVE / NEXT WAVE in tower defense
    if (G.mode === 'hall') tutorial = false;
    G.s = S.create({ seed: seed, mode: G.mode, relaxed: UI.settings.relaxed, tutorial: tutorial, level: +params.get('level') || 1 });
    var w = +params.get('wave');
    if (w >= 2 && w <= G.s.lastWave) { G.s.tickets = 400 + w * 60; S.startAt(G.s, w); }
    G.bot = (params.get('bot') === '1' && U.Bot) ? new U.Bot(U.Bot.DEFAULT_PLAN, { callEarly: true }) : null;
    // debug: fast-forward the sim (no juice, no sound) so any moment can be captured without input
    var ff = +params.get('t') || 0;
    if (ff > 0) {
      if (w >= 2 && G.bot) { // give the bot the towers it would have by then
        var plan = U.Bot.DEFAULT_PLAN, built = 0;
        for (var pi = 0; pi < plan.length && built < w * 2; pi++) if (plan[pi].item !== 'coffee' && plan[pi].item !== 'shots' && !G.s.towers[plan[pi].pad]) {
          var k = { goat: 'goat', beacon: 'beacon', shredder: 'shredder', tyrus: 'tyrus', lock: 'lock', holdline: 'holdline' }[plan[pi].item];
          if (k && S.debugBuild) { S.debugBuild(G.s, plan[pi].pad, k); built++; }
        }
        G.bot.plan = plan.slice(pi);
      }
      // debug: ?bphase=N starts boss fight 2 at phase N (0 gift, 1 usb, 2 link2, 3 push2, 4 down) with the urge already
      // spent on the earlier phases; ?finale=1 then hands Shiv the REPORT stamp one hop under the ADAN jack
      var bph = params.get('bphase') != null ? +params.get('bphase') : -1, bphDone = false;
      for (var fi = 0; fi < ff * 60 && !G.s.over; fi++) {
        if (G.bot) G.bot.tick(G.s); S.step(G.s);
        var bb = G.s.boss;
        if (bph >= 0 && !bphDone && bb && bb.fight === 2) {
          bphDone = true; bb.phase = bph;
          for (var bi = 0; bi < bph; bi++) bb.urge -= S.BOSS2[bi].urge * S.BOSS2[bi].rounds;
        }
      }
      if (params.get('finale') === '1' && G.s.boss && G.s.boss.stage === 'round' && G.s.boss.cfg.key === 'down') {
        var sh = G.s.shiv; G.bot = null;
        sh.col = S.ADAN_COL; sh.row = 1; sh.hop = null; sh.route = []; sh.stunT = 0; sh.invT = 2;
        sh.carry = { item: 'stamp', paid: 0, shelf: 4, answer: true, roundId: G.s.boss.roundId };
        S.queueHop(G.s, 0, -1);
      }
      G.s.events.length = 0;
    }
    // debug (upgrade-guidance): ?tw=pad:kind:level,... builds towers; ?carry=coffee|shots hands Shiv the item;
    // ?onjack=N stands him on pad N's jack (row 0, prompt up, dwell off so it holds); ?nudge=1 fires the wave-1 tip
    if (params.get('tw')) params.get('tw').split(',').forEach(function (z) { var q = z.split(':'); if (S.debugBuild && S.TOWERS[q[1]]) { S.debugBuild(G.s, +q[0], q[1]); G.s.towers[+q[0]].level = +q[2] || 1; } });
    if (params.get('carry')) G.s.shiv.carry = { item: params.get('carry'), paid: S.ITEM_PRICE[params.get('carry')] || 0, shelf: S.COFFEE_SHELF };
    if (params.get('onjack') != null) { var oj = S.PADS[+params.get('onjack')]; if (oj) { G.bot = null; G.s.shiv.col = oj.col; G.s.shiv.row = 0; G.s.shiv.acted = true; G.s.shiv.dwell = 0; } }
    if (params.get('press') === '1') setTimeout(function () { G.act(); }, 600); // ?press=1: one E press shortly after the start (shows the bonk text)
    if (params.get('nudge') === '1') { G.s.nudge.fired = true; G.s.nudge.on = true; G.s.nudge.t = 20; }
    // debug: ?shivcol=N stands Shiv on closet column N (screenshots of the buy prompt)
    if (params.get('shivrow') != null) { G.s.shiv.row = Math.max(0, Math.min(5, +params.get('shivrow'))); G.s.shiv.acted = true; G.s.shiv.dwell = 0; } // debug: Shiv's row (5 = closet)
    if (params.get('hints') === '0') { UI.settings.hints = false; R.opts.hints = false; } // debug: hints off for this page only (not stored)
    if (params.get('hints') === '1') { UI.settings.hints = true; R.opts.hints = true; }
    if (params.get('shivcol') != null) { G.s.shiv.col = Math.max(0, Math.min(19, +params.get('shivcol'))); G.s.shiv.acted = true; G.s.shiv.dwell = 0; }
    // debug: ?clear=1 finishes the current HALL PASS level at once (the tip card); ?lives=N sets the lives
    // side-scroll: ?exit=1 = every ticket in the wing fixed, NEXT WING doors open, Shiv on the far-side row 8 doors short;
    // ?clear=1 = the same, but Shiv one step from the doors and walking in (the transition to the next wing)
    if (G.mode === 'hall' && (params.get('clear') === '1' || params.get('exit') === '1')) {
      var HH = G.s.hall, sh2 = G.s.shiv, lastC = S.boardCols(G.s) - 1;
      HH.done = HH.need; HH.ticket = null; HH.fixT = 0; HH.phase = 'exit'; HH.exitOpen = true; sh2.row = 0; sh2.hop = null; sh2.route = []; sh2.face = 1;
      sh2.col = params.get('clear') === '1' ? lastC - 1 : lastC - 8;
      if (params.get('clear') === '1') { G.bot = null; S.queueHop(G.s, 1, 0); }
    }
    // debug (hall-mash-hook): ?cable=N sets the charges; ?atdoor=1 stands Shiv on the first ticket door and presses once;
    // ?mashp=P (0..1) starts that fix already P full; ?zip=1 stands him on the near side and fires the hook (hold it with &freeze=)
    if (G.mode === 'hall' && params.get('cable') != null) G.s.hall.cable = +params.get('cable');
    if (G.mode === 'hall' && params.get('tick5') === '1' && G.s.hall.ticket) G.s.hall.ticket.row = 5; // debug: the first ticket on a near-side door
    if (G.mode === 'hall' && (params.get('atdoor') === '1' || params.get('mashp'))) {
      var HD = G.s.hall, shd = G.s.shiv; G.bot = null; shd.col = HD.ticket.col; shd.row = HD.ticket.row; shd.hop = null; shd.invT = 9; shd.acted = true; S.actNow(G.s);
      if (params.get('mashp')) HD.fixT = S.HALL.FIX_TIME * (1 - +params.get('mashp'));
    }
    if (G.mode === 'hall' && params.get('zip') === '1') { var shz = G.s.shiv; G.bot = null; shz.col = 4; shz.row = 5; shz.hop = null; S.actNow(G.s); }
    // debug (hall-boss): ?level=15 starts at the boss wing; ?boss=door stands Shiv on the printer door, ?boss=wind also starts Adan's wind-up
    // at once, ?boss=mash starts stage 1 about two-thirds full, ?boss=win plays all three stages and shows the thank-you card
    if (G.mode === 'hall' && G.s.hall.boss && params.get('boss')) {
      var BQ = params.get('boss'), HB = G.s.hall, shb = G.s.shiv; G.bot = null; HB.boss.entered = true; HB.boss.throwT = 99;
      function bossDoor() { shb.col = HB.ticket.col; shb.row = HB.ticket.row; shb.hop = null; shb.invT = 99; shb.stunT = 0; shb.acted = true; }
      if (BQ === 'win') { for (var bst = 0; bst < HB.need; bst++) { bossDoor(); for (var bq = 0; bq < 900 && HB.done <= bst; bq++) { S.actNow(G.s, 'fix'); S.step(G.s); S.actNow(G.s, 'fix'); S.step(G.s); } } shb.col = HB.boss.col - 1; shb.row = 0; shb.invT = 99; }
      else if (BQ === 'fly') { bossDoor(); shb.col = HB.boss.col - 2; HB.boss.throwT = 0; for (var bf = 0; bf < 900 && !(HB.boss.card && HB.boss.card.t > 0.22); bf++) S.step(G.s); }
      else { bossDoor(); if (BQ === 'mash') { S.actNow(G.s); HB.fixT = HB.fixTotal * 0.35; } if (BQ === 'wind') { HB.boss.throwT = 0; shb.col = HB.boss.col; } }
    }
    if (G.mode === 'hall' && params.get('nobanner') === '1') G.s.hall.levelT0 = -30; // debug: hide the level-start banner (screenshots)
    if (G.mode === 'hall' && params.get('lives')) G.s.hall.lives = Math.max(1, Math.min(3, +params.get('lives')));
    if (G.mode === 'hall' && params.get('mbdrop') === '1' && G.s.hall.mb) G.s.hall.mb.dropT = 0.3; // debug: the UFO comes almost at once (song / voice tests)
    // debug (Money Bags): ?mb=ufo | wind | fly | hit | cash | adan | jar  (level >= 2; Shiv stands on column 11 of the near row; hold the picture with &freeze=)
    if (G.mode === 'hall' && params.get('mb') && G.s.hall.mb && !/^(audit|bump)$/.test(params.get('mb'))) {
      var MQ = params.get('mb'), HM = G.s.hall, MM = HM.mb, shm = G.s.shiv; G.bot = null; HM.chaser = (MQ === 'adan') ? HM.chaser : null; shm.col = 11; shm.row = 5; shm.hop = null; shm.invT = 0; MM.dropT = 0;
      var A0 = function () { return MM.act; }; if (/^(gold|fan|cut|snip)$/.test(MQ)) MM.forceKind = MQ === 'snip' ? 'cut' : MQ; if (params.get('kind')) MM.forceKind = params.get('kind') === 'money' ? 'bill' : params.get('kind'); if (params.get('scol')) shm.col = +params.get('scol'); // &kind=hurt|money|fan|gold|cut, &scol=N
      function upTo(fn, maxT) { for (var q = 0; q < (maxT || 900) && !fn(); q++) S.step(G.s); }
      if (params.get('mbhold')) R.hold = params.get('mbhold');
      if (MQ === 'land') { upTo(function () { return A0() && A0().phase === 'idle'; }); var evL = G.s.events.slice(); setTimeout(function () { handleEvents(evL); }, 900); } // ?mb=land: the frame right after the beam lands him (flash + banner; set &freeze and a short virtual-time budget)
      else if (MQ === 'move') { upTo(function () { return A0() && A0().phase === 'idle'; }); MM.act.left = 9; MM.act.moveT = 0; upTo(function () { return A0() && A0().phase === 'move' && A0().mv.t > 0.45; }); }
      else if (MQ === 'adan') { HM.chaser = { x: S.cellX(30) - 200, row: 5, cool: 0, dash: null, tail: true, waitT: 0, speed: 100, dir: 1, count: 0 }; shm.col = 27; shm.row = 0; MM.dropT = 999; MM.cash.push({ id: 90, col: 30, row: 5, t: 5 }); MM.cash.push({ id: 91, col: 33, row: 5, t: 4 }); upTo(function () { return HM.chaser.count > 0.5; }, 600); }
      else { upTo(function () { return A0() && A0().phase === (MQ === 'ufo' ? 'beam' : 'idle') && (MQ !== 'ufo' || A0().age > 1.0); });
        if (MQ !== 'ufo') { var tFly = 0; upTo(function () { return A0() && A0().phase === 'wind'; }, 900);
          if (MQ === 'snip') { upTo(function () { return MM.stats.cuts > 0; }, 900); for (var qs = 0; qs < 6; qs++) S.step(G.s); }
          if (MQ === 'wind' || MQ === 'gold' || MQ === 'hurt' || MQ === 'money' || MQ === 'fan' || MQ === 'cut') upTo(function () { return A0().wind < S.mbWind(HM.level) - 0.15; });
          if (MQ === 'fly') upTo(function () { return MM.air.length && MM.air[0].t > 0.1; });
          if (MQ === 'hit') upTo(function () { return shm.stunT > 0.3; });
          if (MQ === 'cash' || MQ === 'jar') { S.queueHop(G.s, 1, 0); upTo(function () { return MM.cash.length > 0; }); if (MQ === 'jar') HM.jar = 3; for (var qq = 0; qq < 40; qq++) S.step(G.s); }
        } }
      HM.hintsOnce = true;
    }
    // debug (AUDIT MODE, level 12+): ?mb=audit (chase, red ring winding up) | bump (Adan and Money Bags collide); &scol=N Shiv's column
    if (G.mode === 'hall' && /^(audit|bump)$/.test(params.get('mb') || '') && G.s.hall.mb) {
      var MA = params.get('mb'), HA = G.s.hall, MQa = HA.mb, sha = G.s.shiv; G.bot = null; HA.levelT0 = -30; HA.done = 2; HA.hintsOnce = true; sha.col = +(params.get('scol') || 24); sha.row = 5; sha.hop = null; sha.invT = 0; HA.chaser = MA === 'bump' ? { x: -999, row: 5, cool: 0, dash: null, tail: true, waitT: 0, speed: 100, dir: 1, count: 0 } : null; MQa.dropT = 999;
      for (var qa = 0; qa < 900 && !(MQa.audit && MQa.audit.phase === 'chase'); qa++) S.step(G.s);
      if (MA === 'audit') { for (var qb2 = 0; qb2 < 900 && !(MQa.audit && MQa.audit.wind > 0 && MQa.audit.wind < S.mbWind(HA.level) - 0.15); qb2++) S.step(G.s); }
      else { var Qa = MQa.audit; sha.col = 34; for (var qc = 0; qc < 60 && !(Qa.bump > 0); qc++) { sha.invT = 99; Qa.x = S.cellX(31); Qa.row = 5; Qa.bumpCd = 0; Qa.t = 1; HA.chaser.x = Qa.x + 10; HA.chaser.row = 5; HA.chaser.cool = 0; HA.chaser.count = 0; HA.chaser.dash = null; S.step(G.s); } sha.invT = 99; }
    }
    // debug (BUDGET SEASON, level 8/13/18): ?mb=meet (arena entered, 0/3) | meetwind (first volley winding up) | panic (clock at 0:08) | meetwin
    if (G.mode === 'hall' && G.s.hall.mb && G.s.hall.mb.meet && /^(meet|meetwind|panic|meetwin)$/.test(params.get('mb') || '')) {
      var MQ2 = params.get('mb'), HZ = G.s.hall, MZ = HZ.mb.meet, shz2 = G.s.shiv; G.bot = null; HZ.chaser = null; HZ.levelT0 = -30; HZ.done = HZ.need; HZ.ticket = null; HZ.fixT = 0; MZ.armed = true; shz2.col = 44; shz2.row = 5; shz2.hop = null; shz2.invT = 99; shz2.face = 1;
      for (var q2 = 0; q2 < 10; q2++) S.step(G.s);
      if (MQ2 !== 'meet') { for (var q3 = 0; q3 < 900 && !(MZ.wind > 0 && MZ.wind < 0.6); q3++) { shz2.invT = 99; S.step(G.s); } }
      if (MQ2 === 'panic') { MZ.t = 32; MZ.left = 8; }
      if (MQ2 === 'meetwin') { for (var q4 = 0; q4 < 3; q4++) { MZ.sigs = 2; } shz2.invT = 99; }
    }
    if (G.mode === 'hall' && params.get('catch') === '1') { G.s.hall.card = S.ADAN_ASKS[0]; G.s.hall.cardT = 2.4; G.s.shiv.stunT = 0.9; G.s.shiv.hitKind = 'adan'; }
    G.state = 'play'; stateT = 0; acc = 0; hitstop = 0;
    Au.suspend(false); // a restart from the pause menu must wake the audio up again
    var trk = G.mode === 'hall' ? hallMusic(G.s.hall) : 'gameplay'; Au.want(trk); Au.playMusic(trk);
    if (G.mode !== 'hall') UI.bark('goat_name', { boss: true });
    // who is who, in one line (build-2c: the owner could not tell GoatNando was on our side)
    if (G.mode === 'hall') setTimeout(function () { if (G.state === 'play' && G.s && G.s.mode === 'hall' && G.s.hall.level === 1) UI.showCaption(HALL_INTRO, 6, 2); }, 1400);
    else if (G.s.wave === 1) setTimeout(function () { if (G.state === 'play' && G.s && G.s.wave === 1) UI.showCaption(INTRO1, 6, 2); }, 1800);
    sfx('page_tear');
  };
  G.toTitle = function () {
    G.state = 'title'; stateT = 0; I.release();
    UI.title(); Au.suspend(false); Au.want('moneybags'); Au.playMusic('moneybags'); // menu: 'Money Bags Baker' first, then the anthem, alternating (audio.js MENU_NEXT)
    setTimeout(function () { if (G.state === 'title') UI.bark('goat_name', { boss: true }); }, 1800);
  };
  G.pause = function () { if (G.state !== 'play') return; G.state = 'paused'; I.release(); UI.pause(); Au.suspend(true); };
  G.resume = function () { if (G.state !== 'paused') return; if (touch && window.innerHeight > window.innerWidth) return; UI.close(); G.state = 'play'; Au.suspend(false); last = performance.now(); };
  G.toggleMute = function () { UI.settings.muted = !UI.settings.muted; UI.applySettings(); };
  G.hop = function (dc, dr, repeat) { if (G.state !== 'play' || !G.s) return; if (repeat && (G.s.shiv.queued || G.s.shiv.stunT > 0)) return; S.queueHop(G.s, dc, dr); };
  G.act = function (mode) { if (G.state === 'play' && G.s && S.actNow(G.s, mode)) handleEvents(G.s.events.splice(0)); };
  G.fix = function () { G.act('fix'); }; // HALL PASS: Space / FIX button / tap Shiv = a fix press only
  G.hook = function () { G.act('hook'); }; // HALL PASS: the HOOK button
  G.route = function (c, r) { if (G.state === 'play' && G.s) S.setRoute(G.s, c, r); };
  G.overdrive = function () { if (G.state === 'play' && G.s && S.overdrive(G.s)) handleEvents(G.s.events.splice(0)); }; // build-2d: Space / OVER DRIVE button
  G.scream = function () { if (G.state === 'play' && G.s && S.scream(G.s)) handleEvents(G.s.events.splice(0)); };
  G.next = function () { if (G.state === 'play' && G.s && S.callNext(G.s)) handleEvents(G.s.events.splice(0)); };
  G.uiTap = function () { sfx('ui_tap'); };
  G.onAnyInput = function () { Au.unlock(); };
  var INTRO1 = 'Kris copies are heading for the DATA CENTER. GoatNando and your towers stop them.';
  var HALL_INTRO = 'Hop across the hallway and stand on the lit door to fix the ticket. Tap SPACE or E fast to fix it faster. Carts and buffers cost a coffee cup.';
  function hallMusic(H) { return H.adanLevel ? 'boss' : H.level >= 6 ? 'latewave' : 'gameplay'; }
  var ADAN_VO = ['adan_link', 'adan_push', 'adan_clicked'];
  G.sfx = sfx;
  function sfx(n, o) { Au.sfx(n, o); }

  function endGame() {
    var s = G.s;
    G.state = 'end'; stateT = 0; I.release();
    if (s.mode === 'hall') {
      var best = UI.lsGet('uptime.best', {}), isBest = !best.hall || s.score > best.hall;
      Au.want(null); Au.playMusic(isBest ? 'victory' : 'gameover');
      UI.showCaption('OUT OF COFFEE on level ' + s.hall.level + '.', 3, 2);
      setTimeout(function () { if (G.state === 'end') UI.results(s); }, 1600);
      return;
    }
    if (s.result === 'win') {
      Au.want(null); Au.playMusic('victory');
      UI.bark('goat_name', { boss: true });
      setTimeout(function () { if (G.state === 'end') UI.bark('kris_real', { boss: true }); }, 2600);
      setTimeout(function () { if (G.state === 'end') sfx('goat_scream_echo', { vol: 0.5 }); }, 6500);
      setTimeout(function () { if (G.state === 'end') UI.results(s); }, 1500);
      UI.lsSet('uptime.tutorialDone', true);
    } else {
      Au.stopMusic(0.2); sfx('network_down', { vol: 0.6 });
      setTimeout(function () { if (G.state === 'end') sfx('plug_in'); }, 2900);
      setTimeout(function () { if (G.state === 'end') sfx('lamp_on'); }, 3300);
      setTimeout(function () { if (G.state === 'end') UI.results(s); }, 3800);
    }
  }

  // ---------------------------------------------------------------- sim events -> sound, captions, juice
  function stop(ms) { if (!R.opts.reduced) hitstop = Math.max(hitstop, ms / 1000); }
  function handleEvents(list) {
    var s = G.s;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      R.onEvent(e, s);
      if (U.R3 && U.R3.ok) U.R3.onEvent(e, s);
      switch (e.type) {
        case 'bark': UI.bark(e.key, e); break;
        case 'caption': UI.sound(e.text); if (e.sfx) sfx(e.sfx); break;
        case 'hop': sfx(e.carry ? 'hop_land_carry' : 'hop', { vol: 0.7 }); break;
        case 'buy': sfx('buy'); break;
        case 'refund': sfx('refund'); break;
        case 'bonk': case 'cant': case 'locked': sfx('bonk'); if (e.msg) UI.showCaption(e.msg, 2.5, 2); break; // upgrade-guidance: say why in words
        case 'build': sfx('plug_in'); sfx('tower_popup'); break;
        case 'upgrade': sfx('plug_in'); sfx('tower_popup', { rate: 1.2 }); break;
        case 'plugin': sfx('plug_in', { vol: 0.8 }); break;
        case 'windup': sfx('unplug_windup', { vol: 0.8 }); break;
        case 'unplug': sfx('unplug_yank'); break;
        case 'fire':
          if (e.kind === 'goat') {
            if (now - lastSpitSfx > 0.12) { sfx('goat_spit', { vol: 0.6, rate: e.nando ? 0.95 : 1.1 }); lastSpitSfx = now; }
            if (Math.random() < 1 / 6 && now - lastBleat > 4) { lastBleat = now; sfx('goat_bleat', { vol: 0.8 }); UI.sound('[bleat]'); }
          } else if (e.kind === 'shredder') sfx('shredder_fire', { vol: 0.8 });
          else if (e.kind === 'lock') sfx('lock_fire', { vol: 0.8 });
          break;
        case 'spitHit': sfx('spit_hit', { vol: 0.4 }); break;
        case 'lockHit': stop(40); break;
        case 'splash': sfx('confetti_land', { vol: 0.7 }); break;
        case 'pulse': sfx('beacon_pulse', { vol: 0.5 }); break;
        case 'hold': sfx('phone_dial', { vol: 0.7 }); if (Math.random() < 0.3) sfx('hold_music', { vol: 0.35 }); break;
        case 'bite': case 'eatNote': sfx('goat_chomp'); UI.sound('[chewing]'); break;
        case 'closed':
          stampTimes.push(now); while (stampTimes.length && now - stampTimes[0] > 0.5) stampTimes.shift();
          sfx('stamp_closed', { rate: Math.pow(2, Math.min(6, stampTimes.length - 1) / 12) });
          if (now - lastPlane > 0.3) { sfx('paper_plane', { vol: 0.5 }); lastPlane = now; }
          if (e.big) stop(60);
          break;
        case 'leak': sfx('leak'); break;
        case 'shivHit': sfx('shiv_hit'); stop(90); break;
        case 'shivSoftHit': sfx('bonk', { vol: 0.5 }); if (e.kind === 'card') UI.sound('[phone buzzing]'); break;
        case 'drop': sfx('item_drop'); break;
        case 'slip': sfx('slip'); break;
        case 'odPress': sfx('ticket_tick', { vol: 0.35 }); break;
        case 'jamPress': sfx('page_tear', { vol: 0.3 }); break;
        case 'overheat': sfx('unplug_yank', { vol: 0.6 }); break;
        case 'paperjam': sfx('page_tear'); sfx('windup_tick', { vol: 0.5 }); break;
        case 'unjam': if (e.by === 'shiv' || e.by === 'coffee') sfx('plug_in', { vol: 0.6 }); break;
        case 'pickup': sfx('pickup'); if (e.kind === 'bell') sfx('goat_bell_hooves', { vol: 0.6 }); break;
        case 'streak': if (e.n === 3 || e.n === 6) sfx('streak_up'); break;
        case 'waveStart': {
          if (e.wave === 1) UI.showCaption(INTRO1, 6, 2);
          // 'latewave' from wave 6 (Full Shift), 'boss' in boss waves (bossIn)
          sfx('wave_banner'); var mus = e.wave >= 6 ? 'latewave' : 'gameplay';
          if (!e.boss) Au.want(mus); if (!e.boss && Au.currentMusic() !== mus) Au.playMusic(mus);
          break;
        }
        case 'waveClear': sfx('round_won', { vol: 0.6 }); break;
        case 'bossIn': Au.want('boss'); Au.playMusic('boss'); sfx('boss_roll_in'); break;
        case 'roundStart':
          if (e.like === 'link' || e.key === 'gift') { sfx('inbox_ping'); UI.sound('[inbox ping]'); }
          if (e.like === 'push') { sfx('phone_buzz'); UI.sound('[phone buzzing]'); }
          tickAcc = 0;
          break;
        case 'roundWon': sfx('round_won'); if (e.like === 'link') sfx('report_button', { vol: 0.9 }); if (e.key !== 'down') UI.lesson(e.lesson); if (e.like === 'push') UI.bark('shiv_deny', { boss: true }); if (e.key === 'gift') sfx('phone_dial', { vol: 0.8 }); break;
        case 'giftDrain': sfx('gift_drain', { vol: 0.8 }); break;
        case 'giftBack': sfx('refund'); UI.showCaption('+' + e.amount + ' TICKETS CAME BACK', 1.8, 1); break;
        case 'giftSent': sfx('giant_click'); break;
        case 'usbDrop': sfx('usb_sparkle'); UI.sound('[sparkle]'); break;
        case 'usbCaught': sfx('pickup'); break;
        case 'usbPlugged': sfx('plug_in'); sfx('network_down', { vol: 0.5 }); UI.sound('[tower goes dark]'); break;
        case 'networkDown': sfx('network_down'); UI.sound('[network down]'); break;
        // the finish (6.2): hit-stop on the press, 0.3 s of silence, then the free SCREAM (sim) and the lamps' rising chimes
        case 'reportButton': sfx('report_button'); Au.duck(0.02, 0.5); stop(300); break;
        case 'lampOn': sfx('lamp_on', { rate: 0.9 + e.i * 0.07, vol: 0.8 }); break;
        case 'mistake': sfx('giant_click'); break;
        case 'bossDefeated': sfx('round_won'); break;
        case 'scream': sfx('goat_bell_hooves', { vol: 0.5 }); sfx('goat_scream'); Au.duck(0.2, 0.9); if (R.opts.reduced) stop(120); else slowT = 0.15; break;
        case 'regen': break;
        case 'unlock': UI.showCaption('NEW ON THE SHELF: ' + e.label, 2.5, 1); break;
        // HALL PASS
        case 'levelStart': sfx('wave_banner'); Au.want(hallMusic(s.hall)); if (Au.currentMusic() !== hallMusic(s.hall)) Au.playMusic(hallMusic(s.hall)); if (e.adan) UI.bark('adan_morning', { boss: true }); break;
        case 'fixStart': sfx('ticket_tick', { vol: 0.8 }); break;
        // MONEY BAGS (hall): the sim decides everything; this is sound, captions, floating text, his voice and the first-appearance song
        case 'mbDrop': sfx('tower_popup'); sfx('ufo_swoop', { vol: e.first ? 1 : 0.8 }); setTimeout(function () { sfx('ufo_beam_hum', { vol: 0.7 }); }, 700); break;
        // the first landing IN VIEW in a run starts the song (64-94 s of the file); a later level / boss track switch waits until it ends (audio.js)
        case 'mbLand': sfx('buy', { vol: 0.8 }); if (e.first && e.inView && !(params.get('nosong') === '1')) { if (Au.playSegment && Au.playSegment('moneybags', 64, 30, hallMusic(s.hall))) UI.showCaption('NOW PLAYING: "Money Bags Baker"', 4, 1); } break;
        case 'mbWind': sfx('phone_buzz', { vol: 0.6 }); break;
        case 'mbThrow': sfx('paper_plane'); break;
        case 'mbWait': UI.showCaption("MONEY BAGS: I'll wait. Work order in progress.", 2.2, 0); break;
        case 'cashHit': sfx('bonk'); if (R.float) R.float((e.prop === 'audit' ? 'AUDIT FINE' : 'FINE') + (e.fine > 0 ? ' -' + e.fine : '!'), e.x, e.y - 70, '#d9472b', 24); break;
        case 'hurtMiss': sfx('item_drop', { vol: 0.7 }); break;
        case 'mbAudit': sfx('ufo_swoop', { vol: 0.9 }); UI.showCaption('MONEY BAGS: ' + e.text, 3.5, 1); break; // text only: no new voice recording
        case 'mbMove': sfx(e.mode === 'ufo' ? 'ufo_swoop' : 'item_drop', { vol: e.mode === 'ufo' ? 0.6 : 0.5 }); break;
        case 'mbBump': sfx('bonk'); if (R.float) R.float('BUMP!', e.x, e.y - 90, '#2a6fd6', 26); UI.showCaption(e.text, 2.2, 0); break;
        case 'cashMiss': sfx('item_drop', { vol: 0.7 }); break;
        case 'cashPick': sfx('pickup'); sfx('buy', { vol: 0.6 }); if (e.full) sfx('stamp_closed'); if (R.float) R.float(e.label, e.x, e.y - 60, '#3c9a5f', e.full ? 24 : 22); break;
        case 'adanCash': sfx('ticket_tick', { vol: 0.8 }); if (R.float) R.float('FREE MONEY!', e.x, e.y - 90, '#2a6fd6', 24); break;
        case 'mbSay': UI.mbSay(e.slot); break;
        case 'fixMash': sfx('ticket_tick', { vol: 0.5, rate: 0.9 + 0.5 * e.p }); break;
        case 'zipLand': sfx('plug_in', { vol: 0.7 }); break;
        case 'zip': sfx('paper_plane', { vol: 0.9, rate: 1.3 }); sfx('page_tear', { vol: 0.5 }); break;
        case 'fixDone': sfx('stamp_closed'); sfx('plug_in', { vol: 0.6 }); UI.showCaption('FIXED: ' + e.problem + '. ' + e.fix, 3, 1); if (R.doorPop) R.doorPop(e.fix, e.x, e.y < 400 ? 0 : 5); if (R.float) { R.float('+' + e.pts, e.x, e.y - 50, '#3c9a5f', 24); if (e.fast) R.float('SPEED FIX!', e.x, e.y - 95, '#d9472b', 30, 1.4); } if (e.streak === 6) UI.bark('shiv_streak'); break;
        case 'levelClear': sfx('round_won'); stop(80); break;
        case 'exitOpen': sfx('plug_in'); UI.showCaption('All fixed in this wing! The NEXT WING doors are open: head right.', 3, 1); break;
        case 'lifeLost': UI.sound('[coffee spilled]'); break;
        case 'bossEnter': UI.showCaption(S.SUPER_NAME + ' is waiting. Fix the printer in 3 steps, and dodge the gift cards!', 5, 2); break;
        case 'giftWind': sfx('phone_buzz', { vol: 0.5 }); break;
        case 'giftHit': sfx('bonk'); if (R.float) R.float('GIFT CARD!', e.x, e.y - 70, '#d9472b', 28); break;
        case 'bossWin': sfx('round_won'); sfx('stamp_closed'); if (R.float) R.float('+' + e.bonus, e.x, e.y - 120, '#3c9a5f', 34); break;
        case 'adanCatch': sfx('bonk'); sfx('phone_buzz', { vol: 0.6 }); UI.bark(ADAN_VO[Math.floor(Math.random() * ADAN_VO.length)], { boss: true }); break;
        case 'adanDash': sfx('boss_roll_in', { vol: 0.4 }); UI.sound('[chair wheels]'); break;
        case 'didntClick': sfx('streak_up'); if (R.float) R.float("DIDN'T CLICK IT! +150", e.x, e.y - 60, '#2a6fd6', 22); UI.bark('shiv_no', { boss: true }); break;
      }
    }
  }
  R.onStubLand = function () { sfx('ticket_tick', { vol: 0.5 }); };

  // ---------------------------------------------------------------- loop
  var stCls = '';
  function frame(ts) {
    if (touch && G.state !== stCls) { document.body.classList.remove('st-' + stCls); stCls = G.state; document.body.classList.add('st-' + stCls); } // touch buttons follow the state (css)
    var raw = last ? Math.min(1, Math.max(0, (ts - last) / 1000)) : 0, dt = Math.min(0.1, raw);
    // debug: ?freeze=<s> holds the picture once the scene is that old; ?scream=<s> fires THE SCREAM at that age
    if (FREEZE && stateT >= FREEZE) dt = raw = 0;
    // debug (build-2d): ?od=<heat> holds Shiv on GoatNando's jack (?odpad=N for another pad) at least that hot;
    // ?jam=<pad> paper-jams that tower (held, so it does not clear itself)
    if (OD_DBG && G.state === 'play' && G.s && G.s.mode !== 'hall') {
      var dpad = params.get('odpad') != null ? +params.get('odpad') : S.NANDO_PAD, dtw = G.s.towers[dpad];
      if (dtw) { G.bot = null; var dsh = G.s.shiv; if (!dsh.hop) { dsh.col = S.PADS[dpad].col; dsh.row = 0; dsh.route = []; dsh.carry = null; } dtw.heat = Math.max(dtw.heat, OD_DBG); }
    }
    if (JAM_DBG >= 0 && G.state === 'play' && G.s && G.s.towers[JAM_DBG]) { var jt = G.s.towers[JAM_DBG]; if (!jamDone) { jamDone = true; jt.paper = 6; } if (jt.paper > 0) jt.paperT = 0; }
    if (SCREAM_AT && !screamFired && G.state === 'play' && G.s && stateT >= SCREAM_AT) { screamFired = true; G.s.scream = 100; G.s.screamCd = 0; G.scream(); }
    // menus and end scenes run on wall time (a slow GPU must not strand the title's drop-in mid-air); play keeps the
    // clamped step so the sim never jumps more than 0.1 s
    last = ts; var adv = G.state === 'play' ? dt : raw; now += adv; stateT += adv;
    I.update(dt);
    UI.update(dt);
    var s = G.s;
    if (G.state === 'play' && s) {
      if (hitstop > 0) hitstop -= dt;
      else {
        // THE SCREAM: 0.15 s of anticipation at 30% speed, then the 120 ms hit-stop
        if (slowT > 0) { slowT -= dt; acc += dt * 0.3; if (slowT <= 0) hitstop = 0.12; } else acc += dt;
        var n = 0;
        while (acc >= S.DT && n < 8) {
          if (G.bot) G.bot.tick(s);
          S.step(s); n++;
          if (s.events.length) handleEvents(s.events);
          acc -= S.DT;
          if (s.over) break;
        }
        if (n >= 8) acc = 0;
      }
      // the wind-up tick speeds up as the ring closes
      var b = s.boss;
      if (b && b.active && b.stage === 'round' && b.windMax > 0) {
        tickAcc += dt;
        var iv = 0.12 + 0.75 * (b.windT / b.windMax);
        if (tickAcc >= iv) { tickAcc = 0; sfx('windup_tick', { vol: 0.7 }); }
      }
      // looping beds: the fruitcake carts rolling near Shiv, the floor buffers humming while any is on screen
      var cartV = 0, hum = 0, shx = S.shivX(s);
      for (var hi = 0; hi < s.hazards.length; hi++) { var hz = s.hazards[hi]; if (hz.kind === 'cart') cartV = Math.max(cartV, 1 - Math.min(1, Math.abs(hz.x - shx) / 420)); else if (hz.kind === 'buffer' && hz.x > -40 && hz.x < 1320) hum = 0.22; }
      Au.loop('cart_roll', cartV * 0.35); Au.loop('buffer_hum', hum);
      UI.tutorial(s);
      if (s.tutorial === false && !UI.lsGet('uptime.tutorialDone', false) && s.wave >= 2) UI.lsSet('uptime.tutorialDone', true);
      if (s.over) endGame();
    }
    var R3 = U.R3 && U.R3.ok ? U.R3 : null;
    if (G.state !== 'play') { Au.loop('cart_roll', 0); Au.loop('buffer_hum', 0); }
    if (G.state === 'title' || (G.state === 'loading' && A.ready)) { if (R3) { R3.drawTitle(now, stateT + TT, dt); R.drawTitleOverlay(now, stateT + TT); } else R.drawTitle(now, stateT); }
    else if (G.state === 'end' && s && s.mode === 'hall' && R3) { R3.draw(s, now, 0); R.drawOverlay(s, { caption: UI.caption, captionsLarge: UI.captionsLarge, muted: UI.settings.muted, tutorialText: null }, now, 0); }
    else if (G.state === 'end') R.drawEnd(s, s.result, now, stateT);
    else if (s && R3 && (G.state === 'play' || G.state === 'paused')) { R3.draw(s, now, G.state === 'play' ? dt : 0); R.drawOverlay(s, { caption: UI.caption, captionsLarge: UI.captionsLarge, muted: UI.settings.muted, tutorialText: UI.tutorialText }, now, G.state === 'play' ? dt : 0); }
    else if (s && (G.state === 'play' || G.state === 'paused')) R.draw(s, { caption: UI.caption, captionsLarge: UI.captionsLarge, muted: UI.settings.muted, tutorialText: UI.tutorialText }, now, G.state === 'play' ? dt : 0);
    requestAnimationFrame(frame);
  }

  // debug/test hook: drive n frames by hand (a hidden tab gets no requestAnimationFrame)
  G._advance = function (n, ms) { var t = last; for (var i = 0; i < (n || 1); i++) { t += (ms || 1000 / 60); frame(t); } return G.state; };

  // ---------------------------------------------------------------- touch gutter controls
  function gutterButtons() {
    function b(parent, cls, label, fn) {
      var e = document.createElement('button'); e.className = 'gbtn ' + cls; e.innerHTML = label; e.setAttribute('aria-label', label.replace(/<[^>]+>/g, ''));
      e.addEventListener('pointerdown', function (ev) { ev.preventDefault(); Au.unlock(); fn(); });
      parent.appendChild(e); return e;
    }
    b(gutR, 'goat', '<span>SCREAM</span>', function () { G.scream(); });
    b(gutR, 'od', 'OVER<br>DRIVE', function () { G.overdrive(); });
    b(gutR, 'fix', 'FIX', function () { G.fix(); });
    b(gutR, 'hook', 'HOOK', function () { G.hook(); });
    b(gutR, 'next', 'NEXT<br>WAVE', function () { G.next(); });
    b(gutR, 'pause', 'PAUSE', function () { if (G.state === 'play') G.pause(); else G.resume(); });
    b(gutR, 'mute', 'MUTE', function () { G.toggleMute(); });
    var pad = document.createElement('div'); pad.className = 'dpad'; gutL.appendChild(pad);
    b(pad, 'up', '&#9650;', function () { G.hop(0, -1); });
    b(pad, 'left', '&#9664;', function () { G.hop(-1, 0); });
    b(pad, 'right', '&#9654;', function () { G.hop(1, 0); });
    b(pad, 'down', '&#9660;', function () { G.hop(0, 1); });
  }

  // ---------------------------------------------------------------- debug scenes (?scene=..., see HANDOFF-build-2a.md)
  window.__errors = 0;
  window.addEventListener('error', function () { window.__errors++; });
  window.addEventListener('unhandledrejection', function () { window.__errors++; });
  // headless checks (tools/shoot*.sh --dump-dom): the page error count, readable without a debugger
  setInterval(function () { document.documentElement.setAttribute('data-errors', String(window.__errors)); }, 250);
  function fakeEnd(result) {
    var fm = params.get('mode') === 'shift' ? 'shift' : 'coffee';
    G.start(fm); G.fakeEnd = true; G.unranked = !params.get('lb');
    var s = G.s, last = fm === 'shift' ? 10 : 5;
    s.stats.closed = 141; s.stats.screams = 3; s.stats.hits = 4; s.score = result === 'win' ? 24310 : 8120;
    s.stats.bossWon = result === 'win' ? 3 : 1; s.stats.bossLost = result === 'win' ? 0 : 2;
    s.uptime = result === 'win' ? 82 : 0; s.wave = Math.max(1, Math.min(last, +params.get('endlevel') || last));
    s.t = +params.get('endsec') || s.wave * 45; // a plausible play time (the server checks score against it)
    if (params.get('endscore')) s.score = +params.get('endscore') || 0;
    S.finish(s, result);
    if (params.get('endscore')) s.score = +params.get('endscore') || 0; // finish() adds the uptime / ticket bonus: the forced score is the final one
    endGame();
  }
  function debugScene() {
    var sc = params.get('scene');
    if (params.get('selftest')) {
      setTimeout(function () { G._advance(Math.max(60, +params.get('selftest') > 1 ? +params.get('selftest') : 600)); document.title = 'SELFTEST errors=' + window.__errors + ' state=' + G.state + ' wave=' + (G.s && G.s.wave); }, 50);
    }
    // HALL PASS: ?mode=hall[&level=N] plays it; &scene=end shows its results (a fake run that ended on that level)
    if (params.get('mode') === 'hall' && (!sc || sc === 'play')) { G.start('hall'); return true; }
    if (params.get('mode') === 'hall' && sc === 'end') {
      G.start('hall'); var hs = G.s; hs.score = 18450; hs.hall.fixes = 31; hs.hall.bestStreak = 9; hs.hall.dodges = 4; hs.hall.catches = 6; hs.hall.pickups = 7;
      hs.hall.tips = S.HALL_TIPS.slice(0, Math.max(1, hs.hall.level - 1)); hs.stats.hits = 5; hs.stats.hitsBy = { cart: 2, tuba: 1, kids: 2 }; hs.hall.lives = 0;
      G.fakeEnd = true; G.unranked = !params.get('lb'); // ?endscore= ?endlevel= ?endsec= shape the fake run; it only ranks against a test board (?lb=)
      hs.hall.level = Math.max(1, +params.get('endlevel') || 6); hs.hall.cleared = hs.hall.level - 1; hs.t = +params.get('endsec') || hs.hall.level * 60;
      if (params.get('endscore')) hs.score = +params.get('endscore') || 0;
      S.finish(hs, 'lose'); endGame(); return true;
    }
    if (!sc || sc === 'title') return false;
    if (sc === 'play' || sc === 'boss') { G.start(params.get('mode') === 'shift' ? 'shift' : 'coffee'); }
    else if (sc === 'scream') {
      G.start('coffee');
      setTimeout(function () { G.s.scream = 100; G.s.screamCd = 0; G.scream(); }, +(params.get('at') || 300));
    }
    else if (sc === 'win' || sc === 'lose' || sc === 'recap') fakeEnd(sc === 'lose' ? 'lose' : 'win');
    else if (sc === 'settings') { G.toTitle(); UI.settingsPanel(UI.title); }
    else if (sc === 'howto') { G.toTitle(); UI.howto(UI.title); }
    else if (sc === 'top10') { G.toTitle(); UI.leaderboard(UI.title, params.get('board') || 'hall'); }
    else return false;
    return true;
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    canvas = document.getElementById('game'); uiEl = document.getElementById('ui');
    gutL = document.getElementById('gutL'); gutR = document.getElementById('gutR');
    R.init(canvas); UI.init(); I.init(canvas); Au.init();
    // 3D diorama when WebGL is there; otherwise the flat cut-paper renderer, with a note
    if (params.get('flat') !== '1' && U.R3 && U.R3.init(document.getElementById('gl'))) document.body.classList.add('gl3d');
    else setTimeout(function () { UI.showCaption('3D is not available on this device, so this is the flat version.', 5, 3); }, 2500);
    gutterButtons();
    UI.applySettings();
    layout();
    window.addEventListener('resize', layout);
    window.addEventListener('orientationchange', function () { setTimeout(layout, 200); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) G.pause(); });
    // first click / tap / key anywhere unlocks audio (iOS only accepts touchend / click as a gesture, so listen to all of them)
    var unlock = function () { Au.unlock(); var spe = document.getElementById('soundPrompt'); if (spe && Au.ready) spe.style.display = 'none'; };
    ['pointerdown', 'mousedown', 'touchstart', 'touchend', 'click', 'keydown'].forEach(function (ev) { window.addEventListener(ev, unlock, { passive: true }); });
    // a clear prompt while sound is still locked (the menu song starts the moment anything is clicked, tapped or pressed)
    var sp = document.createElement('div'); sp.id = 'soundPrompt'; sp.textContent = (phone ? '\u266A Tap anywhere for sound \u266A' : '\u266A Click anywhere for sound \u266A');
    sp.setAttribute('role', 'status');
    sp.style.cssText = 'position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:50;padding:10px 22px;border-radius:999px;' +
      'background:#c8102e;color:#fff;font:900 20px "Arial Black",Impact,sans-serif;letter-spacing:.04em;box-shadow:0 4px 0 #7d0a1d;pointer-events:none;animation:spPulse 1.2s ease-in-out infinite';
    if (phone) { sp.style.fontSize = '13px'; sp.style.padding = '6px 14px'; sp.style.bottom = '4px'; }
    document.body.appendChild(sp);
    setInterval(function () { var show = !Au.ready && G.state === 'title'; var want = show ? '' : 'none'; if (sp.style.display !== want) sp.style.display = want; }, 300); // menu only, until sound is on
    // phone keyboard: while a text box has focus the phone layout pins the TOP 10 form to the top of the screen (css body.kbd)
    if (phone) {
      var kb = function () { var a = document.activeElement; document.body.classList.toggle('kbd', !!(a && a.tagName === 'INPUT' && a.type === 'text')); };
      document.addEventListener('focusin', kb); document.addEventListener('focusout', function () { setTimeout(kb, 50); });
    }
    A.load(function () {
      layout();
      document.getElementById('loading').style.display = 'none';
      debugScene() || G.toTitle();
    });
    requestAnimationFrame(function (ts) { last = ts; frame(ts); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
