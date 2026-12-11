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
    hit: ['mb_v9_funded', 'mb_v10_waste_properly'], miss: ['mb_v11_dodged', 'mb_v12_receipt'], adan: ['mb_v14_not_gift_card', 'mb_v15_funding_adan'], exit: ['mb_v16_under_budget'], next: ['mb_v17_next_wing'] };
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
      '<p><b>A VIP is waiting at the end of the line.</b> Around level 15 someone important needs a printer fixed in three steps while Adan rolls around "helping" and lobbing gift cards at you. Watch his wind-up, hop out of the ring, then finish the job.</p>'));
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
    focusFirst();
  }
  function copyText(t, cb) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { cb(true); }, function () { cb(fallback()); });
    else cb(fallback());
    function fallback() {
      try { var ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); var ok = document.execCommand('copy'); document.body.removeChild(ta); return ok; } catch (e) { return false; }
    }
  }
})();
