/* HTML overlay screens (title, how to play, settings, pause, results), barks + captions, settings storage. */
(function () {
  'use strict';
  var U = window.UPTIME;
  var UI = U.UI = { caption: null, captionsLarge: false, tutorialText: null };
  var LS = window.localStorage;
  function lsGet(k, d) { try { var v = LS.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { LS.setItem(k, JSON.stringify(v)); } catch (e) {} }
  UI.lsGet = lsGet; UI.lsSet = lsSet;

  // ---------------------------------------------------------------- settings
  var isDec = new Date().getMonth() === 11;
  var defaults = { music: 0.6, sfx: 0.8, vo: 1.0, muted: false, captionsLarge: false, reduced: false, winter: isDec,
    holdRepeat: true, relaxed: false, contrast: false, dpad: false, hq: true, hints: true };
  var reducedQuery = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  UI.settings = Object.assign({}, defaults, { reduced: !!(reducedQuery && reducedQuery.matches) }, lsGet('uptime.settings', {}));
  // phones start on the light settings (Low quality 3D, the four-way pad), once; after that the player's own choices stick (phoneV marks it)
  if (U.phone && UI.settings.phoneV !== 1) { UI.settings.hq = false; UI.settings.phoneV = 1; }
  UI.applySettings = function () {
    var s = UI.settings;
    U.Audio.vol.music = s.music; U.Audio.vol.sfx = s.sfx; U.Audio.vol.vo = s.vo; U.Audio.muted = s.muted; U.Audio.applyVolumes();
    UI.captionsLarge = s.captionsLarge;
    var ro = U.Render.opts, rebake = ro.contrast !== s.contrast;
    ro.reduced = s.reduced; ro.winter = s.winter; ro.contrast = s.contrast; ro.hints = s.hints !== false;
    U.Input.holdRepeat = s.holdRepeat;
    document.body.classList.toggle('dpad-on', !!s.dpad);
    if (rebake && U.Game && U.Game.relayout) U.Game.relayout();
    lsSet('uptime.settings', s);
  };

  // ---------------------------------------------------------------- barks (11.2) and captions (13)
  var BARKS = {
    shiv_plugged: ['SHIV', 'Plugged in.'], shiv_buy: ['SHIV', 'On it.'], shiv_coffee: ['SHIV', "Coffee's up."],
    shiv_replug: ['SHIV', 'Who unplugged this.'], shiv_hit: ['SHIV', 'Ow. Fine.'], shiv_question: ['SHIV', '...Sure. Go ahead.'],
    shiv_streak: ['SHIV', 'Clear hall.'], shiv_adan_no: ['SHIV', 'Adan. No.'], shiv_report: ['SHIV', 'Report it.'],
    shiv_deny: ['SHIV', 'Deny it.'], shiv_no: ['SHIV', '...No.'], shiv_usb: ['SHIV', 'Not in there.'],
    shiv_losing: ['SHIV', 'We are losing the network.'], shiv_final: ['SHIV', '...Yes. You did.'],
    adan_morning: ['ADAN', 'Morning! Just checking my email.'], adan_link: ['ADAN', 'Ooh. It says urgent.'],
    adan_clicked: ['ADAN', 'I clicked it!'], adan_push: ['ADAN', 'Approve... approve... make it stop.'],
    adan_sticky: ['ADAN', 'He asked nicely!'], adan_change: ['ADAN', 'Changing it. Now.'], adan_sorry: ['ADAN', 'Sorry! Sorry.'],
    adan_goodcatch: ['ADAN', 'Oh. Good catch.'], adan_thatwasme: ['ADAN', 'Ohhh. That was me.'], adan_reported: ['ADAN', 'I reported it!'],
    kris_safe: ['KRIS COPY', 'And to be safe.'], kris_fix: ['KRIS COPY', 'I can fix that.'], kris_onemore: ['KRIS COPY', 'Just one more change.'],
    kris_unplug: ['KRIS COPY', 'Unplugging it. To be safe.'], kris_spoof: ['KRIS COPY', 'Totally the boss.'],
    kris_replyall: ['KRIS COPY', 'Replying to all.'], kris_closed: ['KRIS COPY', 'Ticket closed. Nice.'], kris_real: ['KRIS', 'Who used the copier?'],
    hold_please: ['PHONE', '...please hold.'], goat_name: ['GOATNANDO', 'Goat Nando.'],
    adan_gift: ['ADAN', 'He says hurry!'], adan_aftercall: ['ADAN', "Huh. It wasn't him."], adan_usb: ['ADAN', 'I found these in the parking lot!'],
    shiv_final: ['SHIV', '...Yes. You did.']
  };
  UI.BARKS = BARKS;
  var capQ = null, capT = 0, barkFree = 0, lastAny = -9, clock = 0;
  function showCaption(textS, secs, prio) {
    if (capQ && capT > 0 && (capQ.prio || 0) > (prio || 0)) return false;
    capQ = { text: textS, prio: prio || 0 };
    capT = Math.max(1.5, textS.length * 0.06, secs || 0);
    UI.caption = textS;
    return true;
  }
  UI.showCaption = showCaption;
  UI.bark = function (key, o) {
    o = o || {};
    var b = BARKS[key]; if (!b) return;
    var boss = !!o.boss;
    if (!boss && clock < barkFree) return;
    if (o.low && clock - lastAny < 4) return;
    barkFree = clock + 2.5; lastAny = clock;
    var entry = U.Audio.findVO(key, b[1]);
    var rate = key.indexOf('kris_') === 0 && key !== 'kris_real' ? [0.94, 1, 1.06][Math.floor(Math.random() * 3)] : 1;
    var dur = U.Audio.voice(entry, rate);
    if (showCaption(b[0] + ': ' + ((key !== 'goat_name' && entry && entry.text) || b[1]), dur + 0.4, boss ? 2 : 1) && key.indexOf('adan_') === 0) UI.adanTalkT = dur || Math.max(1.2, b[1].length * 0.06);
  };
  // Money Bags' spoken lines (assets/vo/vo.json ids; the files may be re-recorded under the same names). The sim decides WHEN
  // (event mbSay, at most one per 7 s) and which slot; this picks the next line in the slot (no repeats until all were used),
  // plays it through the VO bus with the music ducked, and shows it as a caption. Never talks over itself.
  var MB_SLOTS = { appear: ['mb_v1_laptop_cash', 'mb_v2_spend_budget', 'mb_v3_found_budget'], wind: ['mb_v5_no_po', 'mb_v6_approved'], throw: ['mb_v7_toner', 'mb_v8_cyber_dollar'],
    hit: ['mb_v9_funded', 'mb_v10_waste_properly'], miss: ['mb_v11_dodged', 'mb_v12_receipt'], adan: ['mb_v14_not_gift_card', 'mb_v15_funding_adan'], exit: ['mb_v16_under_budget'], next: ['mb_v17_next_wing'], gold: ['mb_v13_signed_po'], arena: ['mb_v18_arena'], clock: ['mb_v19_fiscal_year'], win: ['mb_v20_po_approved'] };
  var mbUsed = {}, mbBusyUntil = 0;
  UI.MB_SLOTS = MB_SLOTS;
  UI.mbSay = function (slot, force) {
    var ids = MB_SLOTS[slot]; if (!ids) return null;
    if (slot === 'appear' && UI.settings.winter) ids = ids.concat(['mb_v4_winter_break']);
    if (clock < mbBusyUntil && !force) return null;
    var used = mbUsed[slot] = mbUsed[slot] || [], fresh = ids.filter(function (i) { return used.indexOf(i) < 0; });
    if (!fresh.length) { used.length = 0; fresh = ids; }
    var id = fresh[Math.floor(Math.random() * fresh.length)]; used.push(id);
    var entry = U.Audio.findVO(id, ''), dur = entry ? U.Audio.voice(entry) : 0, txt = entry && entry.text;
    if (!txt) return null;
    mbBusyUntil = clock + Math.max(dur, 2.5) + 0.3; UI.mbTalkT = Math.max(dur, 2.5);
    showCaption('MONEY BAGS: ' + txt, dur + 0.6, 2);
    return id;
  };
  UI.sound = function (label) { lastAny = clock; showCaption(label, 1.5, 0); };
  UI.lesson = function (line) { showCaption('LESSON: ' + line, 3.5, 3); };

  UI.update = function (dt) {
    clock += dt;
    if (UI.adanTalkT > 0) UI.adanTalkT -= dt;
    if (UI.mbTalkT > 0) UI.mbTalkT -= dt;
    if (capT > 0) { capT -= dt; if (capT <= 0) { capQ = null; UI.caption = null; } }
  };
  UI.resetCaptions = function () { mbBusyUntil = 0; capQ = null; capT = 0; UI.caption = null; barkFree = 0; };

  UI.tutorial = function (s) {
    // HALL PASS level 1: the one-time cable-hook tip on the same tip line (after the level banner, until he uses the hook or ~12 s pass)
    if (s.mode === 'hall') {
      var H = s.hall, show = H.level === 1 && !H.hookUsed && H.hookTipT > 3.2 && H.hookTipT < 15.5 && !lsGet('uptime.hookTipDone', false);
      if (H.level === 1 && (H.hookUsed || H.hookTipT >= 15.5) && !lsGet('uptime.hookTipDone', false)) lsSet('uptime.hookTipDone', true);
      UI.tutorialText = show ? 'Stuck in traffic? Press E to zip across with your cable hook (1 per wing)' : null; return;
    }
    // ONE source of truth for "what do I do now": Sim.objective(s) (the next-step panel in render.js draws it, with a pointer).
    // Hints ON: the first-run tutorial line keeps only the how-to-hop help, the step line is the panel's, and the old
    // one-time coffee tip text is the panel's too (the same objective). Hints OFF: the old tutorial / tip lines come back
    // (the step line worded by the same objective, so the two never disagree).
    var hintsOn = UI.settings.hints !== false, ob = U.Sim && U.Sim.objective ? U.Sim.objective(s, { touch: 'ontouchstart' in window }) : null;
    if (!s.tutorial) { UI.tutorialText = !hintsOn && s.nudge && s.nudge.on ? 'Tip: grab COFFEE from the closet and plug it into a tower to upgrade it' : null; return; }
    var hopLine = 'HOP: one press of an arrow key (or WASD) = one hop. Or click a square.';
    if (hintsOn) { UI.tutorialText = hopLine; return; }
    UI.tutorialText = ob ? hopLine + '\n' + ob.text : hopLine; // first-run tutorial still works with hints off
  };

  // ---------------------------------------------------------------- DOM screens
  var root, panel;
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function btn(label, fn, cls) { var b = el('button', 'pbtn ' + (cls || ''), label); b.addEventListener('click', function () { U.Audio.unlock(); U.Game.uiTap(); fn(); }); return b; }
  UI.init = function () { root = document.getElementById('ui'); };
  UI.close = function () { root.innerHTML = ''; root.className = ''; panel = null; };
  function open(cls) { UI.close(); root.className = 'show ' + (cls || ''); panel = el('div', 'panel ' + (cls || '')); root.appendChild(panel); return panel; }
  UI.moveFocus = function (dir) {
    if (!panel) return;
    var list = Array.prototype.slice.call(panel.querySelectorAll('button:not([disabled]),input'));
    if (!list.length) return;
    var i = list.indexOf(document.activeElement);
    list[(i + dir + list.length) % list.length].focus();
  };
  function focusFirst() { setTimeout(function () { var b = panel && panel.querySelector('button:not([disabled])'); if (b) b.focus(); }, 30); }

  UI.title = function () {
    var p = open('title');
    var best = lsGet('uptime.best', {});
    var col = el('div', 'titlebtns');
    // HALL PASS is the main mode (owner, 2026-12-10: "I think the frogger mode as the main mode will be more fun")
    col.appendChild(btn('HALL PASS <small>fix-it tickets, level after level. A VIP awaits at level ' + ((U.Sim || U.S || {}).HALL ? (U.Sim || U.S).HALL.BOSS_LEVEL : 15) + '.' + (best.hall ? ' &middot; best ' + best.hall.toLocaleString() + (best.hallLevel ? ' (level ' + best.hallLevel + ')' : '') : '') + '</small>', function () { U.Game.start('hall'); }, 'big hero'));
    var sec = el('div', 'secrow');
    sec.appendChild(btn('COFFEE BREAK <small>tower defense, 4 min' + (best.coffee ? ' &middot; best ' + best.coffee.toLocaleString() : '') + '</small>', function () { U.Game.start('coffee'); }, 'sec'));
    sec.appendChild(btn('FULL SHIFT <small>tower defense, 10 min' + (best.shift ? ' &middot; best ' + best.shift.toLocaleString() : '') + '</small>', function () { U.Game.start('shift'); }, 'sec'));
    col.appendChild(sec);
    col.appendChild(btn('TOP 10 <small>the staff leaderboard</small>', function () { UI.leaderboard(UI.title, 'hall'); }));
    col.appendChild(btn('HOW TO PLAY', function () { UI.howto(UI.title); }));
    col.appendChild(btn('SETTINGS', function () { UI.settingsPanel(UI.title); }));
    p.appendChild(col);
    if (U.Assets && U.Assets.HOLIDAY) root.appendChild(el('div', 'holiday-banner', '<span class="hb1">Happy Winter Break</span> <span class="hb2">from IT</span>'));
    if (UI.settings.relaxed) p.appendChild(el('div', 'note', 'Relaxed mode is on (Settings).'));
    focusFirst();
  };

  UI.howto = function (back) {
    var p = open('howto');
    p.appendChild(el('h2', '', 'HOW TO PLAY'));
    p.appendChild(el('div', 'hallhow',
      '<h3>HALL PASS (the main mode)</h3><p>You are Shiv, the IT guy. A <b>fix-it ticket</b> lights up at a classroom door. <b>Hop</b> across the hallway (one arrow press = one hop), stand on the lit door and the fix starts by itself (about 1 second). <b>Tap Space or E fast</b> to fix it faster: under half a second is a SPEED FIX bonus. The next ticket lights up on the other side. Fix them all to clear the level and get a security tip.</p>' +
      '<p><b>Cable hook:</b> stuck in traffic? When you are not on a ticket door, press <b>E</b> to fire a patch cable and zip across all four lanes to the other side, safe from everything on the way. You get 1 per wing; grab a <b>cable spool</b> in the hall for another (max 2).</p>' +
      '<p>Carts, buffers, the lunch cart, the tuba line and friends cost a <b>coffee cup</b> (3 cups, then you are out). Kids, the ball and the mascot only bump you. The strip under each thing is exactly what hits you. An orange <b>!</b> at the edge means something is about to roll in. From level 2 <b>Adan chases you</b> on his chair waving phishing links: he cannot cross the traffic until it clears, so cross to shake him. Every 5th level he rushes the hallway himself. Grab stubs, pizza and coffee (a coffee refills a cup).</p>' +
      '<p><b>Money Bags</b> beams in from level 2 and moves between his money trees. A <b>green $ ring</b> is free cash: walk onto it (+100). A <b>red ring with a !</b> is office stuff coming at you: hop away or take a small fine and a short stun (never a coffee cup). From level 12 he may chase you for an <b>AUDIT</b>: keep moving and cross the lanes to shake him.</p><p><b>A VIP is waiting at the end of the line.</b> Around level 15 someone important needs a printer fixed in three steps while Adan rolls around "helping" and lobbing gift cards at you. Watch his wind-up, hop out of the ring, then finish the job.</p>'));
    p.appendChild(el('div', 'cols',
      '<div><h3>Your job</h3><p>Copy-Krises (red rings) march along the arrows to the <b>DATA CENTER</b>. If they reach it, Uptime drops. At 0%, the network is down. GoatNando, your towers and Tyrus (blue rings) stop them.</p>' +
      '<p><b>Hop:</b> one press of an arrow key (or WASD) = one hop. Click or tap a square to walk there.</p>' +
      '<p><b>Buy:</b> stand on a shelf in the Supply Closet and press <b>E</b> (or click Shiv). Waiting also works: the ring fills, he buys.</p>' +
      '<p>Then <b>cross</b> the hallway carrying it. <b>Plug it in</b> at a jack in the Patch Aisle, under a pad. <b>Upgrade</b> a tower: carry <b>COFFEE</b> (40) to a level 1 tower\'s jack for level 2, then <b>10 SHOTS</b> (80, from wave 4) for level 3, and press <b>E</b>. A dark tower with a bouncing jack was unplugged: hop to its jack.</p>' +
      '<p>Hop straight up or down onto a shelf or jack to use it at once. Hop down onto the same shelf to put an item back for a refund. In the hallway, the coloured strip under a cart, buffer or walker is exactly what hits you.</p></div>' +
      '<div><h3>Controls</h3><p><b>Keys:</b> arrows or WASD hop. <b>E</b> = buy / plug in. <b>Space</b> = OVERDRIVE (on a jack). <b>Q</b> = THE SCREAM. Enter = next wave early. P = pause. M = mute. In HALL PASS, Space or E fixes a ticket (mash it) and E also fires the cable hook.</p>' +
      '<p><b>OVERDRIVE:</b> stand on a tower\'s jack (the Patch Aisle, top row) and mash <b>Space</b> (or tap Shiv again and again): the tower fires up to 3x faster while its heat gauge is up. Too hot and it <b>jams</b> for 4 s (Tyrus\'s bench cools it faster, an aisle coffee at once). A <b>PAPER JAM!</b> stops a tower until you mash 8 times on its jack. Grab aisle pickups: coffee = next buy free, ticket stack = +20 tickets, goat treat = GoatNando fires twice as fast for 8 s.</p>' +
      '<p><b>Mouse:</b> click a cell and Shiv hops there by the straight route (he does not dodge for you). Click Shiv to buy / plug in (on a jack: OVERDRIVE). Click the goat meter to scream.</p>' +
      '<p><b>Touch:</b> swipe anywhere to hop, or tap a cell. Tap Shiv to buy / plug in; on a jack, tap him again and again for OVERDRIVE. SCREAM, OVER DRIVE, pause and mute are at the side (FIX in HALL PASS).</p>' +
      '<h3>Boss: Adan</h3><p>Adan is about to make a mistake. Fetch the <b>right action</b> from the Answer Shelf (centre of the closet) and carry it to the <b>ADAN</b> jack before his countdown ends. Read the words: one item is a trap.</p></div>'));
    p.appendChild(btn('BACK', back || UI.title));
    focusFirst();
  };

  UI.settingsPanel = function (back) {
    var p = open('settings'), s = UI.settings;
    p.appendChild(el('h2', '', 'SETTINGS'));
    var grid = el('div', 'sgrid');
    function slider(label, key) {
      var row = el('label', 'srow', '<span>' + label + '</span>');
      var inp = el('input'); inp.type = 'range'; inp.min = 0; inp.max = 1; inp.step = 0.05; inp.value = s[key];
      inp.addEventListener('input', function () { s[key] = +inp.value; UI.applySettings(); });
      row.appendChild(inp); grid.appendChild(row);
    }
    function check(label, key, after) {
      var row = el('label', 'srow chk', '<span>' + label + '</span>');
      var inp = el('input'); inp.type = 'checkbox'; inp.checked = !!s[key];
      inp.addEventListener('change', function () { s[key] = inp.checked; UI.applySettings(); if (after) after(); });
      row.appendChild(inp); grid.appendChild(row);
    }
    slider('Music', 'music'); slider('Sound effects', 'sfx'); slider('Voices', 'vo');
    check('Mute everything', 'muted'); check('Large captions', 'captionsLarge'); check('Reduced motion', 'reduced');
    check('Winter skin', 'winter'); check('Hold to repeat hops', 'holdRepeat');
    check('Relaxed mode (slower hallway, longer boss timers; next run)', 'relaxed'); check('High contrast', 'contrast');
    check('Show a four-way pad (touch)', 'dpad', function () { if (U.Game.relayout) U.Game.relayout(); });
    check('Show hints (guide line, next-step panel, key strip)', 'hints'); check('High quality 3D (shadows, glow)', 'hq', function () { if (U.R3 && U.R3.ok) U.R3.setQuality(UI.settings.hq); });
    p.appendChild(grid);
    p.appendChild(btn('BACK', back || UI.title));
    focusFirst();
  };

  UI.pause = function () {
    var p = open('pause');
    p.appendChild(el('h2', '', 'PAUSED'));
    p.appendChild(btn('RESUME', function () { U.Game.resume(); }, 'big'));
    p.appendChild(btn('SETTINGS', function () { UI.settingsPanel(UI.pause); }));
    p.appendChild(btn('HOW TO PLAY', function () { UI.howto(UI.pause); }));
    p.appendChild(btn('QUIT TO TITLE', function () { U.Game.toTitle(); }));
    focusFirst();
  };

  UI.rotate = function (on) { document.getElementById('rotate').classList.toggle('show', !!on); };

  // ---------------------------------------------------------------- results (12)
  var LESSONS = [
    "Urgent and unexpected? Don't click. Report it.", "Didn't try to sign in? Deny it, then report it.",
    'Nobody gets your password. Not even IT.', 'Urgent gift-card request? Call them on a number you already know.',
    "Found a USB stick? Don't plug it in. Hand it to IT.", 'Check who it is really from. Verify another way.',
    'When in doubt, report it. Help desk: 505-962-4663.'
  ];
  var HAZ = { cart: 'Chromebook carts', chain: 'Reply-All chains', buffer: 'floor buffers', question: 'quick questions', card: 'sign-in cards', adan: 'Adan on his chair' };

  function recapRows(s) {
    var rows = [], br = s.stats.bossRounds || {};
    function row(name, result, ok, rule) { rows.push({ name: name, result: result, ok: ok, rule: rule }); }
    // boss fight 2 (Full Shift): one row per phase, each with its one-line lesson (6.2)
    var B2 = U.Sim.BOSS2;
    if (br.gift && br.gift.faced) row('Boss gift-card request', 'Called back ' + br.gift.won + ' of ' + br.gift.faced, br.gift.won >= br.gift.faced, B2[0].lesson);
    if (br.usb && br.usb.faced) row('Parking-lot USB sticks', 'Handed in ' + br.usb.won + ' of ' + br.usb.faced, br.usb.won >= br.usb.faced, B2[1].lesson);
    var dc = (br.link2 ? br.link2.faced : 0) + (br.push2 ? br.push2.faced : 0), dw = (br.link2 ? br.link2.won : 0) + (br.push2 ? br.push2.won : 0);
    if (dc) row('The double-click', 'Stopped ' + dw + ' of ' + dc, dw >= dc, B2[2].lesson);
    if (br.down && br.down.faced) row('Network down', br.down.won ? 'Adan reported it himself' : 'The network went down', !!br.down.won, B2[4].lesson);
    if (br.link && br.link.faced) row('Phishing link', 'Reported ' + br.link.won + ' of ' + br.link.faced, br.link.won >= br.link.faced, LESSONS[0]);
    if (br.push && br.push.faced) row('Sign-in approval spam', 'Denied ' + br.push.won + ' of ' + br.push.faced, br.push.won >= br.push.faced, LESSONS[1]);
    if (br.sticky && br.sticky.faced) row('Password sharing', br.sticky.won ? 'Note caught' : 'The note got away', !!br.sticky.won, LESSONS[2]);
    if (rows.length < 3 && s.wave >= 4) row('Fake sender (Spoof Kris)', s.stats.revealedByHold + ' revealed by the Hold Line', s.stats.revealedByHold > 0, LESSONS[5]);
    if (!rows.length) row('The last one', 'Keep going: Adan is on wave 5', false, LESSONS[6]);
    return rows.slice(0, s.mode === 'shift' ? 4 : 3);
  }
  function worstHazard(s) {
    var best = null, n = 0;
    for (var k in s.stats.hitsBy) if (s.stats.hitsBy[k] > n) { n = s.stats.hitsBy[k]; best = k; }
    return best ? { key: best, name: (best === 'cart' && U.Render.opts.winter ? 'fruitcake carts' : HAZ[best] || best), n: n } : null;
  }
  function loseTip(s) {
    var spoofLeak = s.stats.leaksBy.spoof || 0, totalLeak = 0;
    for (var k in s.stats.leaksBy) totalLeak += s.stats.leaksBy[k];
    var cand = [
      { v: totalLeak ? spoofLeak / totalLeak : 0, t: 'The Hold Line sees through a fake name tag.' },
      { v: s.stats.stunTime / 25, t: 'Lane 4 is slow. Wait for the gap.' },
      { v: s.stats.unpluggedTime / 40, t: 'A dark tower has a bouncing jack. Hop to it.' }
    ];
    cand.sort(function (a, b) { return b.v - a.v; });
    return cand[0].v > 0 ? cand[0].t : 'Build early: a second goat on pad 3 covers the first pocket.';
  }
  UI.scoreText = function (s) {
    var br = s.stats.bossRounds || {}, won = 0, faced = 0;
    for (var k in br) { won += br[k].won; faced += br[k].faced; }
    var wh = worstHazard(s), n = lsGet('uptime.lessonIdx', 0);
    lsSet('uptime.lessonIdx', (n + 1) % LESSONS.length);
    return "Don't Be Adan: UPTIME. Coffee Break" + (s.relaxed ? ' (Relaxed)' : '') + ', rank ' + s.rank + ', ' + s.score.toLocaleString() + ' points. Uptime ' +
      Math.round(s.uptime) + '%, ' + s.stats.closed + ' tickets closed, ' + won + ' of ' + faced + ' scams stopped' +
      (wh ? ', hit by ' + wh.n + ' ' + wh.name : '') + '. Remember: ' + LESSONS[n % LESSONS.length] + ' Beat that.';
  };

  UI.results = function (s) {
    if (s.mode === 'hall') return hallResults(s);
    var win = s.result === 'win';
    var p = open('results ' + (win ? 'win' : 'lose'));
    p.appendChild(el('h2', '', win ? 'NETWORK: UP' : 'NETWORK: DOWN'));
    if (!win) p.appendChild(el('p', 'helpdesk', 'It happens. That is what the help desk is for. <b>505-962-4663</b>'));
    var best = lsGet('uptime.best', {}), isBest = !best[s.mode] || s.score > best[s.mode];
    if (isBest) { best[s.mode] = s.score; lsSet('uptime.best', best); }
    var sc = el('div', 'score', '<span class="num">0</span><span class="lbl">POINTS' + (s.relaxed ? ' (RELAXED)' : '') + (isBest ? ' &middot; NEW BEST' : '') + '</span>');
    p.appendChild(sc);
    var stamp = el('div', 'rank', s.rank); p.appendChild(stamp);
    var wh = worstHazard(s);
    var st = s.stats;
    p.appendChild(el('div', 'stats',
      '<div>Uptime <b>' + Math.round(s.uptime) + '%</b></div><div>Tickets closed <b>' + st.closed + '</b></div>' +
      '<div>Crossings <b>' + st.crossings + '</b></div><div>Longest streak <b>' + st.longestStreak + '</b></div>' +
      '<div>Times hit <b>' + st.hits + '</b>' + (wh ? ' (mostly ' + wh.name + ')' : '') + '</div><div>Coffees delivered <b>' + st.coffees + '</b></div>' +
      '<div>Towers re-plugged <b>' + st.replugs + '</b></div><div>Coffees carried past in the background: <b>' + st.backman + '</b></div>'));
    var rec = el('div', 'recap', '<h3>WHAT YOU DEFENDED AGAINST</h3>');
    recapRows(s).forEach(function (r) {
      rec.appendChild(el('div', 'rrow', '<span class="box">' + (r.ok ? '&#10003;' : '&nbsp;') + '</span><span class="rn">' + r.name + '</span><span class="rr">' + r.result + '</span><span class="rule">' + r.rule + '</span>'));
    });
    p.appendChild(rec);
    if (!win) p.appendChild(el('p', 'tip', 'Tip: ' + loseTip(s)));
    var losses = lsGet('uptime.lossStreak', 0);
    losses = win ? 0 : losses + 1; lsSet('uptime.lossStreak', losses);
    var row = el('div', 'btnrow');
    row.appendChild(btn(win ? 'PLAY AGAIN' : 'TRY AGAIN', function () { U.Game.start(s.mode); }, 'big'));
    var copied = el('span', 'copied', '');
    row.appendChild(btn('COPY SCORE', function () { copyText(UI.scoreText(s), function (ok) { copied.textContent = ok ? 'Copied. Paste it in a chat or an email.' : 'Could not reach the clipboard.'; }); }));
    row.appendChild(btn('TITLE', function () { U.Game.toTitle(); }));
    if (!win && losses >= 2 && !UI.settings.relaxed) row.appendChild(btn('TRY RELAXED MODE', function () { UI.settings.relaxed = true; UI.applySettings(); U.Game.start(s.mode); }));
    p.appendChild(row); p.appendChild(copied);
    // score counts up, then the rank stamp thumps down
    var num = sc.querySelector('.num'), t0 = performance.now(), dur = 1400;
    (function tick() {
      var f = Math.min(1, (performance.now() - t0) / dur);
      num.textContent = Math.round(s.score * (1 - Math.pow(1 - f, 3))).toLocaleString();
      if (f < 1 && root.contains(num)) requestAnimationFrame(tick);
      else { stamp.classList.add('down'); U.Game.sfx('stamp_closed'); }
    })();
    endBoard(runInfo(s, s.mode, s.wave, s.wave));
    focusFirst();
  };
  function hallResults(s) {
    var H = s.hall, p = open('results lose hall');
    p.appendChild(el('h2', '', 'HALL PASS: LEVEL ' + H.level));
    var best = lsGet('uptime.best', {}), isBest = !best.hall || s.score > best.hall;
    if (isBest) { best.hall = s.score; best.hallLevel = H.level; lsSet('uptime.best', best); }
    var sc = el('div', 'score', '<span class="num">0</span><span class="lbl">POINTS' + (s.relaxed ? ' (RELAXED)' : '') + (isBest ? ' &middot; NEW BEST' : '') + '</span>');
    p.appendChild(sc);
    var stamp = el('div', 'rank', s.rank); p.appendChild(stamp);
    var wh = worstHazard(s), HN = {}; U.Sim.HALL.KINDS.forEach(function (K) { HN[K.kind] = K.name; });
    p.appendChild(el('div', 'stats',
      '<div>Reached level <b>' + H.level + '</b></div><div>Tickets fixed <b>' + H.fixes + '</b></div>' +
      '<div>Longest no-hit streak <b>' + H.bestStreak + '</b></div><div>Clean levels <b>' + H.cleanLevels + '</b></div>' +
      '<div>Times hit <b>' + s.stats.hits + '</b>' + (wh ? ' (mostly ' + (HN[wh.key] || wh.name) + ')' : '') + '</div><div>Adan caught you <b>' + H.catches + '</b></div>' +
      "<div>Didn't click it <b>" + H.dodges + '</b></div><div>Pickups <b>' + H.pickups + '</b></div>'));
    var rec = el('div', 'recap', '<h3>SECURITY TIPS YOU EARNED</h3>');
    var tips = H.tips.length ? H.tips.slice(-3) : ['When in doubt, call the help desk: 505-962-4663.'];
    tips.forEach(function (t) { rec.appendChild(el('div', 'rrow', '<span class="box">&#10003;</span><span class="rule">' + t + '</span>')); });
    p.appendChild(rec);
    var row = el('div', 'btnrow');
    row.appendChild(btn('TRY AGAIN', function () { U.Game.start('hall'); }, 'big'));
    var copied = el('span', 'copied', '');
    row.appendChild(btn('COPY SCORE', function () { copyText("Don't Be Adan: HALL PASS. Level " + H.level + ', ' + s.score.toLocaleString() + ' points, ' + H.fixes + " tickets fixed, didn't click it " + H.dodges + ' times. Remember: ' + tips[tips.length - 1] + ' Beat that.', function (ok) { copied.textContent = ok ? 'Copied. Paste it in a chat or an email.' : 'Could not reach the clipboard.'; }); }));
    row.appendChild(btn('TITLE', function () { U.Game.toTitle(); }));
    p.appendChild(row); p.appendChild(copied);
    var num = sc.querySelector('.num'), t0 = performance.now(), dur = 1200;
    (function tick() {
      var f = Math.min(1, (performance.now() - t0) / dur);
      num.textContent = Math.round(s.score * (1 - Math.pow(1 - f, 3))).toLocaleString();
      if (f < 1 && root.contains(num)) requestAnimationFrame(tick);
      else { stamp.classList.add('down'); U.Game.sfx('stamp_closed'); }
    })();
    endBoard(runInfo(s, 'hall', H.level, H.cleared | 0));
    focusFirst();
  }
  // ---------------------------------------------------------------- shared TOP 10 (Google Apps Script web app, or this device)
  // The board lives in a Google Sheet behind an Apps Script web app whose "/exec" address is in src/config.js. Every rule that
  // matters is enforced there; this code only asks and shows. While the address is empty, or whenever the web app cannot be reached
  // within 5 s, a TOP 10 kept in localStorage on THIS DEVICE is used instead and labelled that way.
  var LB_NAMES = { hall: 'HALL PASS', coffee: 'COFFEE BREAK', shift: 'FULL SHIFT' }, LB_TIMEOUT = 5000;
  var LB = UI.LB = {};
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  LB.url = function () {
    var q = new URLSearchParams(location.search).get('lb'); // debug: ?lb=http://localhost:PORT (the mock) or a deployed /exec address
    if (q && (/^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}\/?$/.test(q) || /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(q))) return q.replace(/\/$/, '');
    var c = (U.Config && U.Config.LEADERBOARD_URL) || '';
    return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(c) ? c : '';
  };
  LB.cid = function () {
    var c = lsGet('uptime.cid', '');
    if (typeof c === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(c)) return c;
    var a = new Uint8Array(18), s = '';
    try { window.crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); }
    for (var j = 0; j < a.length; j++) s += 'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(a[j] % 36);
    lsSet('uptime.cid', s); return s;
  };
  function localKey(mode) { return 'uptime.lb.local.' + mode; }
  function localTop(mode) { var t = lsGet(localKey(mode), []); return Array.isArray(t) ? t.slice(0, 10).map(function (e, i) { return { rank: i + 1, name: String(e.name), score: +e.score, level: +e.level, date: String(e.date || '') }; }) : []; }
  function nameKey(n) { return String(n).replace(/\s+/g, ' ').replace(/^ | $/g, '').toLowerCase(); } // same person = same name ignoring case and extra spaces
  function localAdd(mode, e) { // one entry per name (its best); a tie keeps the earlier entry
    var t = lsGet(localKey(mode), []); t = Array.isArray(t) ? t.slice(0, 10) : [];
    var key = nameKey(e.name), mine = null, improved = true, entry = { name: e.name, score: e.score, level: e.level, date: new Date().toISOString().slice(0, 10) };
    for (var q = 0; q < t.length; q++) if (nameKey(t[q].name) === key) { mine = t[q]; break; }
    if (mine) { if (e.score > +mine.score) t[t.indexOf(mine)] = entry; else { improved = false; entry = mine; } } else t.push(entry);
    var order = t.map(function (x, i) { return { x: x, i: i }; }).sort(function (a, b) { return (b.x.score - a.x.score) || (a.i - b.i); });
    var top = order.slice(0, 10).map(function (o) { return o.x; });
    lsSet(localKey(mode), top);
    var idx = top.indexOf(entry);
    return { rank: idx >= 0 ? idx + 1 : null, improved: improved, best: +entry.score, top: localTop(mode) };
  }
  function fetchJson(url, init, ms) {
    var ctl = window.AbortController ? new AbortController() : null, done = false;
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { if (!done) { done = true; if (ctl) ctl.abort(); reject(new Error('timeout')); } }, ms);
      init = init || {}; if (ctl) init.signal = ctl.signal; init.cache = 'no-store'; init.credentials = 'omit'; init.referrerPolicy = 'no-referrer';
      fetch(url, init).then(function (r) { return r.json(); }).then(function (j) { if (!done) { done = true; clearTimeout(timer); resolve(j); } },
        function (e) { if (!done) { done = true; clearTimeout(timer); reject(e); } });
    });
  }
  // cb({source:'remote'|'local', offline:bool, top:[...]})
  LB.top = function (mode, cb) {
    var base = LB.url();
    if (!base) return cb({ source: 'local', offline: false, top: localTop(mode) });
    fetchJson(base + '?action=top&mode=' + encodeURIComponent(mode), {}, LB_TIMEOUT).then(function (j) {
      if (!j || !j.ok || !Array.isArray(j.top)) throw new Error('bad answer');
      cb({ source: 'remote', offline: false, top: j.top });
    }).catch(function () { cb({ source: 'local', offline: true, top: localTop(mode) }); });
  };
  // cb({ok, rank, top, source, offline, error, message})
  LB.submit = function (source, entry, cb) {
    if (source !== 'remote') { var r = localAdd(entry.mode, entry); return cb({ ok: true, rank: r.rank, improved: r.improved, best: r.best, top: r.top, source: 'local', offline: LB.url() !== '' }); }
    var base = LB.url(), body = JSON.stringify({ mode: entry.mode, name: entry.name, score: entry.score, level: entry.level, wave: entry.wave, runMs: entry.runMs, cid: LB.cid() });
    fetchJson(base, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body }, LB_TIMEOUT).then(function (j) {
      if (j && j.ok) return cb({ ok: true, rank: j.rank == null ? null : j.rank, improved: j.improved, best: j.best, top: j.top || [], source: 'remote' });
      cb({ ok: false, error: (j && j.error) || 'server', message: (j && j.message) || 'The leaderboard said no.' });
    }).catch(function () {
      // the answer never arrived: maybe the score landed anyway. Look at the board once; if our name and score are there, count it.
      fetchJson(base + '?action=top&mode=' + encodeURIComponent(entry.mode) + '&_=' + Date.now(), {}, LB_TIMEOUT).then(function (j) {
        var hit = -1; (j.top || []).forEach(function (e, i) { if (hit < 0 && nameKey(e.name) === nameKey(entry.name) && e.score === entry.score) hit = i; });
        if (hit >= 0) return cb({ ok: true, rank: hit + 1, improved: true, best: entry.score, top: j.top, source: 'remote' });
        throw new Error('not there');
      }).catch(function () { var r2 = localAdd(entry.mode, entry); cb({ ok: true, rank: r2.rank, improved: r2.improved, best: r2.best, top: r2.top, source: 'local', offline: true }); });
    });
  };
  // The board holds each name once. The client only knows the remembered last name, so use that: if it is already on the board,
  // a new score only counts when it beats that entry; otherwise it must beat #10 (or the board has room).
  function mineIn(top, name) { var k = nameKey(name || ''); if (!k) return -1; for (var i = 0; i < top.length; i++) if (nameKey(top[i].name) === k) return i; return -1; }
  function qualifies(top, score, name) {
    if (!(score > 0)) return false;
    var m = mineIn(top, name);
    if (m >= 0) return score > top[m].score;
    return top.length < 10 || score > top[top.length - 1].score;
  }
  function wouldBe(top, score, name) { var n = 1, m = mineIn(top, name); for (var i = 0; i < top.length; i++) if (i !== m && top[i].score >= score) n++; return n; }
  function lvlText(mode, e) { return (mode === 'hall' ? 'L' : 'W') + e.level; }
  function tableHtml(mode, top, hi) {
    var h = '<table class="lbt"><thead><tr><th class="r">#</th><th>NAME</th><th class="n">SCORE</th><th class="n">' + (mode === 'hall' ? 'LEVEL' : 'WAVE') + '</th></tr></thead><tbody>';
    for (var i = 0; i < 10; i++) {
      var e = top[i];
      if (e) h += '<tr' + (hi === i + 1 ? ' class="me"' : '') + '><td class="r">' + (i + 1) + '</td><td class="nm">' + esc(e.name) + '</td><td class="n">' + (+e.score).toLocaleString() + '</td><td class="n">' + lvlText(mode, e) + '</td></tr>';
      else h += '<tr class="empty"><td class="r">' + (i + 1) + '</td><td class="nm">-</td><td class="n"></td><td class="n"></td></tr>';
    }
    return h + '</tbody></table>';
  }
  // After a submit: improved === false means the score did not beat this name's own best (the board is unchanged).
  function resultText(a) {
    var best = (+a.best || 0).toLocaleString();
    if (a.improved === false) return a.rank ? 'Your best is still #' + a.rank + ' (' + best + ')' : 'Your best (' + best + ') is still not in the TOP 10';
    if (!a.rank) return 'Saved, but not in the TOP 10 this time.';
    return (a.improved === true ? 'New best! ' : '') + "You're #" + a.rank + '!';
  }
  var NAME_OK = /^[A-Za-z0-9][A-Za-z0-9 .'-]{0,15}$/;
  // The board for the end of a run: info = {mode, score, level, wave, runMs, ranked:bool, why:string}
  function endBoard(info) {
    var box = el('div', 'panel lb'); root.appendChild(box);
    var mode = info.mode, state = { done: false };
    box.innerHTML = '<h2>TOP 10</h2><div class="src">' + LB_NAMES[mode] + '</div><div class="stat" role="status" aria-live="polite">Loading the leaderboard...</div>';
    LB.top(mode, function (r) {
      if (!root.contains(box)) return;
      draw(r);
    });
    function srcLabel(r) { return r.source === 'remote' ? 'Everyone at RRPS' : 'This device'; }
    function head(r, hi, statusText, statusCls) {
      box.innerHTML = '<h2>TOP 10</h2><div class="src">' + LB_NAMES[mode] + ' &middot; ' + srcLabel(r) + '</div>' + tableHtml(mode, r.top, hi) +
        '<div class="stat ' + (statusCls || '') + '" role="status" aria-live="polite">' + (statusText || '') + '</div><div class="lbform"></div>';
      return box.querySelector('.lbform');
    }
    function draw(r) {
      var lastName = String(lsGet('uptime.lbName', '') || '').slice(0, 16), needs = info.ranked && qualifies(r.top, info.score, lastName), mi = mineIn(r.top, lastName);
      var status = r.offline ? 'Leaderboard offline: showing this device' : '';
      if (!info.ranked) status = info.why || '';
      else if (!needs && mi >= 0 && info.score > 0) status = (status ? status + '. ' : '') + 'Your best is still #' + (mi + 1) + ' (' + (+r.top[mi].score).toLocaleString() + ')';
      else if (!needs) status = (status ? status + '. ' : '') + (info.score > 0 ? (r.top.length < 10 ? '' : (r.top[9].score - info.score + 1).toLocaleString() + ' points to reach #10') : 'Score some points to join the board');
      var form = head(r, 0, esc(status), r.offline ? 'warn' : '');
      if (!needs) return;
      var place = wouldBe(r.top, info.score, lastName);
      form.innerHTML = '<div class="lbq">' + (place <= 3 ? 'WOW. That is #' + place + '!' : 'You made the TOP 10 (#' + place + ')!') + ' Type your name:</div>' +
        '<div class="namebox"><input type="text" maxlength="16" autocomplete="off" autocapitalize="words" spellcheck="false" aria-label="Your name for the leaderboard" placeholder="Your name"></div>' +
        '<div class="lbbtns"></div><div class="lbmsg" role="alert"></div><div class="lbhint">Up to 16 letters or numbers. Esc skips.</div>';
      var inp = form.querySelector('input'), msg = form.querySelector('.lbmsg'), btns = form.querySelector('.lbbtns'), busy = false;
      inp.value = String(lsGet('uptime.lbName', '') || '').slice(0, 16);
      var go = btn('SUBMIT', submit, 'big'), skip = btn('SKIP', skipIt);
      btns.appendChild(go); btns.appendChild(skip);
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
        else if (e.key === 'Escape') { e.preventDefault(); skipIt(); }
        e.stopPropagation(); // never the game's keys while typing
      });
      setTimeout(function () { if (root.contains(inp)) { inp.focus(); inp.select(); } }, 90);
      var auto = new URLSearchParams(location.search); if (auto.get('lb') && auto.get('endname')) setTimeout(function () { if (root.contains(inp)) { inp.value = auto.get('endname').slice(0, 16); submit(); } }, 400); // test aid: ?lb=...&endname=NAME types and submits for a headless shot
      function skipIt() { if (busy) return; state.done = true; head(r, 0, esc(status || 'Skipped.')); setTimeout(function () { var b = panel && panel.querySelector('button:not([disabled])'); if (b) b.focus(); }, 30); }
      function submit() {
        if (busy) return;
        var nm = inp.value.replace(/\s+/g, ' ').replace(/^ | $/g, '');
        if (!nm) { msg.textContent = 'Type a name first (or press Skip).'; inp.focus(); return; }
        if (!NAME_OK.test(nm)) { msg.textContent = "Use letters, numbers, spaces and . - ' only (16 max)."; inp.focus(); return; }
        busy = true; go.disabled = true; skip.disabled = true; inp.disabled = true; msg.textContent = 'Saving...';
        LB.submit(r.source, { mode: mode, name: nm, score: info.score, level: info.level, wave: info.wave, runMs: info.runMs }, function (a) {
          if (!root.contains(box)) return;
          if (!a.ok) {
            busy = false; go.disabled = false; skip.disabled = false; inp.disabled = false;
            if (a.error === 'rate_limited') msg.textContent = a.message || 'Slow down a moment, then press Submit again.';
            else if (a.error === 'bad_name' || a.error === 'bad_word') { msg.textContent = a.message || 'Please pick a different name.'; inp.focus(); inp.select(); }
            else { msg.textContent = (a.message || 'That did not work.') + ' Your score was not saved.'; go.disabled = true; inp.disabled = true; }
            return;
          }
          lsSet('uptime.lbName', nm); state.done = true;
          var label = a.source === 'remote' ? 'Everyone at RRPS' : 'This device';
          box.innerHTML = '<h2>TOP 10</h2><div class="src">' + LB_NAMES[mode] + ' &middot; ' + label + '</div>' + tableHtml(mode, a.top, a.rank || 0) +
            '<div class="stat ' + (a.rank ? 'youare' : '') + '" role="status" aria-live="polite">' + resultText(a) + (a.offline ? '<small>Leaderboard offline: saved on this device</small>' : '') + '</div>';
          U.Game.sfx('stamp_closed');
          setTimeout(function () { var b = panel && panel.querySelector('button:not([disabled])'); if (b) b.focus(); }, 30);
        });
      }
    }
  }
  // End-of-run info shared by the three results screens. ranked=false (with a reason) for relaxed mode and debug-forced runs.
  function runInfo(s, mode, level, wave) {
    var G = U.Game, ranked = !s.relaxed && !(G.unranked), why = s.relaxed ? 'Relaxed runs are not ranked. This is the board to beat.' : (G.unranked ? 'Debug run: not ranked.' : '');
    return { mode: mode, score: s.score, level: level, wave: wave, runMs: Math.round((s.t || 0) * 1000), ranked: ranked, why: why };
  }
  // The TOP 10 button on the title screen: one board per mode, tabs to switch.
  UI.leaderboard = function (back, mode) {
    mode = mode || 'hall';
    var p = open('lbfull'); p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'TOP 10');
    p.appendChild(el('h2', '', 'TOP 10'));
    var tabs = el('div', 'lbtabs'), body = el('div', 'lbbody');
    ['hall', 'coffee', 'shift'].forEach(function (m) { var b = btn(LB_NAMES[m], function () { UI.leaderboard(back, m); }, m === mode ? 'big' : ''); b.setAttribute('aria-pressed', m === mode ? 'true' : 'false'); tabs.appendChild(b); });
    p.appendChild(tabs); p.appendChild(body);
    body.innerHTML = '<div class="stat" role="status" aria-live="polite">Loading the leaderboard...</div>';
    LB.top(mode, function (r) {
      if (!root.contains(body)) return;
      body.innerHTML = '<div class="src">' + (r.source === 'remote' ? 'Everyone at RRPS' : 'This device') + '</div>' + tableHtml(mode, r.top, 0) +
        '<div class="stat ' + (r.offline ? 'warn' : '') + '" role="status" aria-live="polite">' + (r.offline ? 'Leaderboard offline: showing this device' : (r.source === 'local' ? 'Scores on this device. The shared board is not switched on yet.' : '')) + '</div>';
    });
    p.appendChild(btn('BACK', back || UI.title));
    var first = tabs.querySelector('button[aria-pressed="true"]'); setTimeout(function () { if (first) first.focus(); }, 30);
  };

  function copyText(t, cb) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { cb(true); }, function () { cb(fallback()); });
    else cb(fallback());
    function fallback() {
      try { var ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); var ok = document.execCommand('copy'); document.body.removeChild(ta); return ok; } catch (e) { return false; }
    }
  }
})();
