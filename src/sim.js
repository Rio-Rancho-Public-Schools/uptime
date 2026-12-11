/* DON'T BE ADAN: UPTIME - pure game logic (no DOM, no canvas, no audio).
 * Fixed 60 Hz step, seeded RNG, all state in one plain object.
 * Loaded as a classic <script> in the browser (window.UPTIME.Sim) and by require() in Node (tools/sim.js).
 * Design: game/design/CONCEPT.md. Section numbers in comments refer to it. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) { root.UPTIME = root.UPTIME || {}; root.UPTIME.Sim = api; }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  var DT = 1 / 60;
  var W = 1280, H = 720, CELL = 64, COLS = 20;
  // Shiv rows: 0 Patch Aisle, 1 lane 4, 2 lane 3, 3 lane 2, 4 lane 1, 5 Supply Closet (3.2)
  var ROW_Y = [350, 412, 477, 542, 607, 680];
  var ROW_LANE = [0, 4, 3, 2, 1, 0];
  var LANE_ROW = { 1: 4, 2: 3, 3: 2, 4: 1 };
  var PATH = [[-40, 120], [300, 120], [300, 245], [620, 245], [620, 120], [940, 120], [940, 245], [1180, 245], [1180, 165]];
  var CORE = { x: 1215, y: 165 };
  // pad 8 nudged from y 175 to 192 (within the 32 px allowance) so Adan's desk clears it
  var PADS = [
    { col: 2, x: 160, y: 185 }, { col: 6, x: 416, y: 180 }, { col: 8, x: 544, y: 180 },
    { col: 5, x: 352, y: 290 }, { col: 9, x: 608, y: 290 }, { col: 11, x: 736, y: 185 },
    { col: 13, x: 864, y: 185 }, { col: 16, x: 1056, y: 192 }, { col: 17, x: 1120, y: 292 }
  ];
  var NANDO_PAD = 1;
  var ADAN_COL = 18;
  var DESK = { x: 1092, y: 112 };

  var TOWERS = {
    goat: { name: 'HERD GOAT', price: 40, proj: 520, lv: [
      { range: 170, rate: 0.55, dmg: 12 }, { range: 185, rate: 0.48, dmg: 17 }, { range: 200, rate: 0.42, dmg: 22 }] },
    beacon: { name: 'SLOW-FI BEACON', price: 60, lv: [
      { range: 150, rate: 1.2, dmg: 5, slow: 0.35, slowT: 1.5 }, { range: 165, rate: 1.1, dmg: 7, slow: 0.45, slowT: 1.8 },
      { range: 180, rate: 1.0, dmg: 9, slow: 0.5, slowT: 2.0 }] },
    shredder: { name: 'SHREDDER', price: 75, proj: 430, lv: [
      { range: 150, rate: 1.10, dmg: 26, splash: 80 }, { range: 160, rate: 1.0, dmg: 36, splash: 90 },
      { range: 170, rate: 0.9, dmg: 46, splash: 105 }] },
    lock: { name: 'TWO-STEP LOCK', price: 90, proj: 700, lv: [
      { range: 320, rate: 1.4, dmg: 52 }, { range: 345, rate: 1.25, dmg: 74 }, { range: 370, rate: 1.1, dmg: 96 }] },
    holdline: { name: 'HOLD LINE', price: 65, lv: [
      { range: 190, rate: 3.2, hold: 1.6, dmg: 8, n: 1 }, { range: 210, rate: 2.8, hold: 2.0, dmg: 12, n: 1 },
      { range: 230, rate: 2.8, hold: 2.0, dmg: 12, n: 2 }] },
    tyrus: { name: 'TYRUS', price: 70, lv: [
      { range: 260, replug: 1.5, boost: 0.10, regen: 0 }, { range: 300, replug: 1.0, boost: 0.15, regen: 12 },
      { range: 99999, replug: 0.5, boost: 0.20, regen: 8 }] }
  };

  // 3.2 Supply Closet shelves, two columns each
  var SHELVES = [
    { item: 'goat', price: 40, unlock: 1, label: 'GOAT CHOW' },
    { item: 'beacon', price: 60, unlock: 2, label: 'SLOW-FI BEACON' },
    { item: 'shredder', price: 75, unlock: 3, label: 'SHREDDER' },
    { item: 'lock', price: 90, unlock: 4, label: 'TWO-STEP LOCK' },
    { item: 'answer', side: 0, price: 0, unlock: 99, label: 'ANSWER SHELF' },
    { item: 'answer', side: 1, price: 0, unlock: 99, label: 'ANSWER SHELF' },
    { item: 'holdline', price: 65, unlock: 4, label: 'HOLD LINE' },
    { item: 'tyrus', price: 70, unlock: 3, label: "TYRUS'S TOOLBOX" },
    { item: 'coffee', price: 40, unlock: 1, label: 'COFFEE', note: 'TOWER TO LV 2' },
    { item: 'shots', price: 80, unlock: 4, label: '10 SHOTS', note: 'TOWER TO LV 3' }
  ];
  var NUDGE_OFF = false, NUDGE_SECS = 20; // tools/sim.js guard flips NUDGE_OFF
  var COFFEE_SHELF = 8;
  var ITEM_PRICE = { goat: 40, beacon: 60, shredder: 75, lock: 90, holdline: 65, tyrus: 70, coffee: 40, shots: 80 };

  var ENEMIES = {
    copy: { hp: 36, speed: 66, reward: 8, leak: 6 },
    chair: { hp: 24, speed: 122, reward: 8, leak: 5 },
    unplug: { hp: 110, speed: 44, reward: 18, leak: 12 },
    forty: { hp: 260, speed: 34, reward: 30, leak: 20 },
    spoof: { hp: 48, speed: 80, reward: 14, leak: 10 },
    replyall: { hp: 90, speed: 56, reward: 12, leak: 8 },
    mini: { hp: 14, speed: 100, reward: 2, leak: 2 },
    phish: { hp: 14, speed: 140, reward: 3, leak: 3 }
  };

  // 8. Wave table. 'school' = a school of 6 Phish counted as one spawn.
  var WAVES = [null,
    { name: '"And to be safe."', mix: { copy: 8 }, gap: 1.4, bonus: 25 },
    { name: 'Rolling Start', mix: { copy: 8, chair: 5 }, gap: 1.2, bonus: 30 },
    { name: 'Who Unplugged That?', mix: { copy: 8, chair: 4, unplug: 2, school: 1 }, gap: 1.1, bonus: 35 },
    { name: 'Totally the Boss', mix: { copy: 6, chair: 6, spoof: 3, replyall: 1, forty: 1 }, gap: 1.0, bonus: 40 },
    { name: 'BOSS: ADAN CHECKS HIS EMAIL', boss: 1, gap: 2.2, bonus: 100 },
    { name: 'Reply All', mix: { chair: 12, school: 2, unplug: 3, replyall: 2 }, gap: 0.9, bonus: 50 },
    { name: 'Forty Letters', mix: { copy: 10, spoof: 5, forty: 3, replyall: 2 }, gap: 0.9, bonus: 55 },
    { name: 'Phish Fry', mix: { school: 3, spoof: 6, unplug: 4, replyall: 3, forty: 2 }, gap: 0.8, bonus: 60 },
    { name: 'All Hands', mix: { copy: 12, chair: 8, spoof: 6, unplug: 4, replyall: 3, forty: 4, school: 2 }, gap: 0.7, bonus: 65 },
    { name: 'BOSS: ADAN BRINGS DOWN THE NETWORK', boss: 2, gap: 1.6, bonus: 0 }
  ];

  // 7.1 lanes
  var LANES = {
    1: { y: 607, kind: 'cart', w: 128, speed: 140, dir: 1, every: 3.0 },
    2: { y: 542, kind: 'chain', w: 192, speed: 185, dir: -1, every: 3.4 },
    3: { y: 477, kind: 'buffer', w: 96, speed: 105, dir: 1, every: 5.0 },
    4: { y: 412, kind: 'question', w: 64, speed: 95, dir: -1, every: 1.7 }
  };

  // ---------- HALL PASS (mode 'hall'): the school hallway on its own, level after level ----------
  // Every hazard in a lane moves at that lane's speed (nothing overtakes). The level multiplies speed and spawn rate up to
  // CAP_SPEED / CAP_DENS; tools/sim.js proves a crossing window still exists at every level up to 15.
  var HALL = {
    CAP_SPEED: 1.4, SPEED_STEP: 0.04, CAP_DENS: 1.4, DENS_STEP: 0.04, TELEGRAPH: 0.8, FIX_TIME: 1.0, FIX_PRESS: 0.25, SPEED_FIX: 0.5, SPEED_BONUS: 50, ZIP_TIME: 0.35, CABLE_START: 1, CABLE_MAX: 2, LIVES: 3, CLEAR_T: 4.5, DASH_ROW: 0.4,
    LANE: { 1: { speed: 140, every: 3.0, dir: 1 }, 2: { speed: 165, every: 3.6, dir: -1 }, 3: { speed: 110, every: 4.0, dir: 1 }, 4: { speed: 100, every: 3.0, dir: -1 } },
    // w = the sim hitbox length + 2 * HAZ_INSET (models3d.js HAZ_LEN is the drawn length = w - 24)
    KINDS: [
      { kind: 'cart', lane: 1, w: 128, at: 1, name: 'Chromebook carts' },
      { kind: 'kids', lane: 4, w: 120, at: 2, soft: true, name: 'passing period' },
      { kind: 'buffer', lane: 3, w: 96, at: 3, name: "the custodian's floor buffer" },
      { kind: 'lunch', lane: 2, w: 136, at: 4, name: 'the lunch cart' },
      { kind: 'ball', lane: 4, w: 56, at: 5, soft: true, name: 'a stray basketball' },
      { kind: 'vacuum', lane: 3, w: 64, at: 6, name: 'a runaway robot vacuum' },
      { kind: 'tuba', lane: 2, w: 152, at: 7, name: 'the marching-band tuba line' },
      { kind: 'hover', lane: 4, w: 80, at: 8, name: 'a teacher on a hoverboard' },
      { kind: 'volcano', lane: 1, w: 112, at: 9, name: 'the science-fair volcano' },
      { kind: 'mascot', lane: 1, w: 88, at: 10, soft: true, name: 'the school mascot' }
    ],
    SOFT: { kids: ['Excuse me!', 'Is it lunch yet?', 'Sorry!', 'Can I go to the nurse?'], ball: ['Heads up!'], mascot: ['GO TEAM!'] }
  };
  // ---- THE VIP WING (hall-boss): HALL level BOSS_LEVEL is the Superintendent's office. SUPER_NAME is the ONE display name for him
  // (title card, thank-you card, banner); change it here and nowhere else. He is only ever seen from behind.
  var SUPER_NAME = 'THE SUPERINTENDENT', SUPER_WING = "SUPERINTENDENT'S OFFICE";
  HALL.BOSS_LEVEL = 15;      // change this one number to move the boss
  HALL.BOSS_COL = 42;        // the printer's door column (the wing is 52 columns long); his chair is at BOSS_COL + 2.4
  HALL.BOSS_FIX_TIME = 3.0;  // seconds a stage fills on its own (mash faster)
  HALL.BOSS_PRESS = 0.10;    // each press adds this fraction of a stage
  HALL.BOSS_WIND = 0.6;      // Adan's telegraphed wind-up before he lobs a gift card
  HALL.BOSS_FLIGHT = 0.45;   // flight time of the card
  HALL.BOSS_EVERY = 3.2;     // seconds between throws (while Shiv is in the office zone)
  HALL.BOSS_FIRST = 2.4;     // first throw this long after Shiv walks into the zone
  HALL.BOSS_STUN = 0.8;      // a hit stuns Shiv this long...
  HALL.BOSS_KNOCK = 0.5;     // ...and keeps this fraction of the stage progress (cancels it halfway)
  HALL.BOSS_BONUS = 2000;
  HALL.BOSS_STAGES = [
    ['Printer: PAPER JAM', 'Pulled out the crumpled page.'],
    ['Printer: out of TONER', 'Swapped in a fresh toner.'],
    ['Printer says: OFFLINE', 'Plugged the network cable back in.']
  ];
  HALL.BOSS_THANKS = 'Thank you, Shiv.';
  HALL.BOSS_GIVE = ['Gift card, sir?', 'A little gift card?', 'Free gift card!', 'Have a gift card!'];
  function isBossLevel(lv) { return lv === HALL.BOSS_LEVEL; }
  // ---- MONEY BAGS (phase 1; design: CONCEPT-moneybags.md). All starting values live here. MB_NAME is the one display name.
  HALL.MB_NAME = 'Money Bags'; HALL.MB_FROM = 2;             // first level he can appear on (never 5/10/20.. or the boss wing)
  HALL.MB_TREES = [7, 16, 25, 34, 43];                       // money-tree columns (far wall, never a door column)
  HALL.MB_DROP_MIN = 4; HALL.MB_DROP_MAX = 15;               // the UFO's first fly-by: a random 4-15 s into the wing (per-seed rng)
  HALL.MB_GAP_MIN = 7; HALL.MB_GAP_MAX = 14;                 // between a beam-up and the next fly-by in the same wing
  HALL.MB_NEAR_MIN = 3; HALL.MB_NEAR_MAX = 14;               // the landing tree is 3..14 columns from Shiv
  HALL.MB_BEAM = 1.8; HALL.MB_LEAVE_ANIM = 1.6;              // UFO arrives and beams him down / beams him back up
  HALL.MB_SETTLE = 1.2; HALL.MB_SETTLE_MIN = 0.5;            // first wind-up this long after he lands (never under MB_SETTLE_MIN)
  HALL.MB_WIND = 0.80; HALL.MB_WIND_STEP = 0.02; HALL.MB_WIND_MIN = 0.60; HALL.MB_FLIGHT = 0.5;
  HALL.MB_EVERY = 3.6; HALL.MB_EVERY_STEP = 0.1; HALL.MB_EVERY_MIN = 2.6;
  HALL.MB_STUN = 0.8; HALL.MB_KNOCK = 0.5;                   // a hit: soft stun (0.6 relaxed), never a cup
  HALL.MB_CASH_LIFE = 5.0; HALL.MB_CASH_PTS = 100; HALL.MB_JAR = 5; HALL.MB_JAR_PTS = 250;
  HALL.MB_LEAVE = 9; HALL.MB_LEAVE_T = 1.5;                  // he leaves when Shiv is > 9 columns away for 1.5 s
  HALL.MB_ADAN_PULL = 320; HALL.MB_ADAN_COUNT = 2.0;         // Adan rolls to floor cash within 320 px and counts it for 2 s
  HALL.MB_GOLD_FROM = 4; HALL.MB_GOLD_ODDS = 1 / 6; HALL.MB_GOLD_AHEAD_FROM = 9; HALL.MB_PO_PTS = 500; HALL.MB_PO_LATE = 150; // golden PO (phase 2)
  HALL.MB_FAN_FROM = 6; HALL.MB_FAN_EXTRA = 0.2;             // cash fan: 3 rings, Shiv's column and 2 to each side
  HALL.MB_CUT_FROM = 9; HALL.MB_CUT_WIND = 1.2; HALL.MB_CUT_SPAN = 8; // budget cut: clears 8 columns each side of Shiv in the lane next to his row
  HALL.MB_MEET_COL = 46; HALL.MB_MEET_ZONE = [38, 51]; HALL.MB_MEET_EVERY = 3.4; HALL.MB_MEET_FIRST = 2.0; HALL.MB_MEET_WIND = 1.0; HALL.MB_MEET_FLIGHT = 0.6; // BUDGET SEASON (levels 8, 13, 18..)
  HALL.MB_MEET_SIGS = 3; HALL.MB_MEET_PITY = 2; HALL.MB_MEET_MAX = 40; HALL.MB_MEET_BONUS = 1000; HALL.MB_MEET_CATCH = 300; HALL.MB_MEET_LATE = 100; HALL.MB_MEET_CLEAN = 500; HALL.MB_TREE_PTS = 50;
  // phase 3: two throw types, moving between trees, AUDIT MODE
  HALL.MB_FINE = 50; HALL.MB_PROPS = ['calc', 'stapler', 'binder', 'denied']; // HURT throws: office stuff, red ring + "!", a hit = soft stun + a small fine, nothing left behind
  HALL.MB_HURT_FAN_ODDS = 0.35; HALL.MB_CUT_ODDS = 0.12; HALL.MB_MONEY_OFF = 2; // money throws land 2 columns ahead of Shiv (never on a hurt ring)
  HALL.MB_MOVE_MIN = 8; HALL.MB_MOVE_MAX = 12; HALL.MB_MOVE_NEAR = 6; HALL.MB_SHUFFLE = 1.4; HALL.MB_HOP = 1.6; HALL.MB_MOVE_SETTLE = 1.0; // relocation: <= 6 columns = comic shuffle, else a UFO hop
  HALL.MB_AUDIT_FROM = 12; HALL.MB_AUDIT_AFTER = 2; HALL.MB_AUDIT_MAX = 20; HALL.MB_AUDIT_BEAM = 1.4; HALL.MB_AUDIT_EVERY_MIN = 2.5; HALL.MB_AUDIT_EVERY_MAX = 3.0;
  HALL.MB_AUDIT_FIRST = 2.2; HALL.MB_AUDIT_COOL = 2.5; HALL.MB_AUDIT_SPEED = 0.8; HALL.MB_BUMP = 1.0; HALL.MB_BUMP_CD = 10;
  HALL.MB_VOICE_GAP = 7;                                     // at most one spoken line per 7 s
  var HALL_DOORS = [3, 5, 8, 11, 14, 16]; // not the edge columns: traffic enters there
  // side-scroll (phase hallpass-scroll): each level is one WING of the school, WING_COLS columns long (52 = 2.6 screens of
  // the old 20-column board). The camera follows Shiv; tickets are spread along the wing left to right; after the last fix
  // the NEXT WING doors at the far right open (the exit lock) and walking into the last column on a safe row goes on.
  HALL.WING_COLS = 52;
  var HALL_WINGS = ['MAIN HALL', 'SCIENCE WING', 'BAND & ARTS HALL', 'GYM CORRIDOR', 'CAFETERIA HALL', 'LIBRARY & FRONT OFFICE'];
  var HALL_FLOORS = ['', '2ND FLOOR', '3RD FLOOR', '4TH FLOOR'];
  function hallWing(lv) {
    if (isBossLevel(lv)) return { theme: 5, cycle: 0, name: SUPER_WING, boss: true };
    var i = (lv - 1) % HALL_WINGS.length, cyc = Math.floor((lv - 1) / HALL_WINGS.length);
    return { theme: i, cycle: cyc, name: HALL_WINGS[i] + (cyc ? ' - ' + (HALL_FLOORS[cyc] || 'FLOOR ' + (cyc + 1)) : '') };
  }
  function hallDoors(cols) { var o = []; for (var c = 3; c <= cols - 5; c += 3) o.push(c); return o; }
  function bc(s) { return s.cols || COLS; }
  function bw(s) { return (s.cols || COLS) * CELL; }
  var HALL_FIXES = [
    ['Projector is upside down', 'Flipped it.'], ['Smartboard frozen', 'Turned it off and on again.'],
    ['Printer jammed (again)', 'Removed one (1) gummy bear.'], ['Teacher muted on the video call', 'Unmuted.'],
    ["Chromebook won't charge", 'Plugged it in.'], ["Wi-Fi is 'down'", 'Airplane mode was on.'],
    ['Mouse not working', 'Took the sticky note off the sensor.'], ['Speakers silent', 'Volume was at 0.'],
    ['Document camera blurry', 'Took the lens cap off.'], ["Laptop 'broken'", 'It was asleep.'],
    ['Keyboard typing numbers', 'Num Lock. Fixed.'], ['Screen is sideways', 'Rotated it back.'],
    ['Projector says NO SIGNAL', 'Picked the right input.'], ["Headphones don't work", 'Moved them out of the mic jack.'],
    ['Printer prints blank pages', 'Pulled the tape off the new toner.'], ['Everything is in Spanish', 'Changed the language back. Gracias.'],
    ['Touchscreen ignores touches', 'Peeled off the plastic film.'], ["Can't find the file", 'It was on the desktop. Named "asdf".'],
    ['Laptop is hot and loud', 'Closed 47 browser tabs.'], ['Bell schedule TV frozen', 'Unplugged it. Counted to ten.'],
    ['Webcam shows nothing', 'Slid the privacy cover open.'],
    // district school-tech life
    ['Fixing NWEA testing', 'Kids were on the wrong tab. Fixed.'], ['NWEA testing starts in 5 minutes', 'Logged 28 kids in. Four times.'],
    ["Chromebook cart won't charge", 'Plugged the cart into the wall.'], ['Smartboard is off by two inches', 'Recalibrated. Tapped the dots.'],
    ['Doc camera sees only the ceiling', 'Turned its neck. Hello, desk.'], ['Gradebook is down on grade day', 'Waited. Everyone was in at once.'],
    ["'Internet down' (Wi-Fi was off)", 'Flipped the Wi-Fi switch back on.'], ['Printer printing 400 lunch menus', 'Pressed cancel. Eleven times.'],
    ['Teacher muted the whole meeting', 'Clicked the mic. Everyone cheered.'], ['Every hall clock says a new time', 'Synced them. Lunch is lunch again.'],
    ['Projector bulb is "warming up"', 'Waited 90 seconds. Seriously.'], ["Sub can't log in to anything", 'Gave the sub a guest login.'],
    ['Student "lost" the whole project', 'It was in the Recycle Bin.'], ['Lab computers say Update Pending', 'Restarted. 412 days of updates ran.'],
    ['Paper cup tower is tipping', 'Took the top 20 cups. Phew.'], ['A goat is chewing the cable', 'Gave the goat a snack. Re-plugged.'],
    // callbacks to the cartoon episodes
    ['Help desk asks for my text code', 'Never share it. Called the wall number.'], ['Page says "prove you are human"', 'Closed it. Real sites never paste.'],
    ['Laptop sent NO HOMEWORK EVER', 'Locked it: Windows key + L.'], ['Email from "Dave" with a button', 'Called the real Dave. He sent nothing.'],
    ['Voicemail wants the staff list', 'Called back on the number we know.'], ['Free PDF reader! Install now!', 'Asked the help desk. Nope.'],
    ['One password for donuts + work', 'Made a new one. Not BISCUIT2.'], ['Poster: FREE PIZZA, SCAN ME', 'Covered the code. No pizza. Sorry.'],
    ['Student work forwarded to Gmail', 'Deleted it. Work stays at work.'], ['Grades sent to every Pat', 'Sent to the right Pat. Just one.'],
    ['Doc open to anyone with the link', 'Set it to RESTRICTED. The llama left.'], ['Video says send $40, get $80', 'Closed it. The math was wrong too.'],
    ['Password on a sticky note', 'Peeled it off. GoatNando ate it.'], ['Forty copies left in the tray', 'Picked them up. Face down this time.'],
    ['Clicked LATER for 412 days', 'Clicked NOW. The patch landed.'], ['Email says: buy gift cards', 'Walked to his door. Not him.'],
    ['Robot wrote its own password', 'Locked it. One espresso. Just one.'], ['Kris locked every screen in 3 s', 'Tyrus turned the dial back.'],
    ['The V key is missing!', 'Tyrus put a V back. Very nice.'], ['Password under the keyboard', 'Moved it somewhere only you know.']

  ];
  var HALL_TIPS = [
    'Hover before you click: check where a link really goes.', "Never approve a sign-in you didn't start.",
    'Found a USB stick? Hand it to IT.', 'Nobody from IT will ask for your password.',
    'Urgent and unexpected? Slow down. Rushing you is the trick.', 'Gift-card request from the boss? Call them on a number you already know.',
    'Walking away? Lock your screen: Windows key + L.', 'Report it, even if you already clicked. Fast reports help.',
    'Check the sender address, not just the name.', 'Use a different password for every account.',
    'Updates fix security holes. Restart when it asks.', 'When in doubt, call the help desk: 505-962-4663.'
  ];
  var ADAN_ASKS = ['Can you just click this for me?', 'Quick, approve this!', 'It says I won a prize!',
    'It needs my password. It says it is from IT!', 'Is this link real? I already clicked it.'];
  function hallSpeed(lv) { return Math.min(HALL.CAP_SPEED, 1 + HALL.SPEED_STEP * (lv - 1)); }
  function hallDens(lv) { return Math.min(HALL.CAP_DENS, 1 + HALL.DENS_STEP * (lv - 1)); }
  function hallRush(lv) { return Math.min(180, 130 + 5 * lv); }
  function isBudgetLevel(lv) { return lv >= 8 && lv % 5 === 3; } // 8, 13, 18, 23..: never a chair-rush level (5, 10, 20) or the boss (15)
  function hallNeed(lv) { if (isBossLevel(lv)) return HALL.BOSS_STAGES.length; return Math.min(5, 3 + Math.floor((lv - 1) / 3)) - (isBudgetLevel(lv) ? 1 : 0); }
  function hallKinds(lv, lane) { var o = []; for (var i = 0; i < HALL.KINDS.length; i++) { var K = HALL.KINDS[i]; if (K.lane === lane && K.at <= lv) o.push(K); } return o; }
  // the edge telegraph (render draws a "!" chevron): which lanes have a spawn due within HALL.TELEGRAPH s, and from which side
  function hallIncoming(s) { var o = []; if (!s.hall) return o; for (var ln = 1; ln <= 4; ln++) { if (s.laneT[ln] <= HALL.TELEGRAPH && hallLaneKinds(s, ln).length) o.push({ lane: ln, dir: HALL.LANE[ln].dir }); } if (s.hall.adanLevel && s.hall.rushT <= HALL.TELEGRAPH) o.push({ lane: 3, dir: s.hall.rushN % 2 === 0 ? 1 : -1, adan: true }); return o; }
  function hallLaneKinds(s, lane) { return (s.hall.adanLevel && lane === 3) ? [] : hallKinds(s.hall.level, lane); }
  function hallParams(lv) {
    var lanes = 0, perMin = 0, spd = 0;
    for (var ln = 1; ln <= 4; ln++) if (hallKinds(lv, ln).length && !(lv % 5 === 0 && !isBossLevel(lv) && ln === 3)) { lanes++; perMin += 60 / (HALL.LANE[ln].every / hallDens(lv)); spd += HALL.LANE[ln].speed * hallSpeed(lv); }
    return { speed: hallSpeed(lv), density: hallDens(lv), lanes: lanes, spawnsPerMin: perMin, meanSpeed: lanes ? spd / lanes : 0, need: hallNeed(lv), adan: lv % 5 === 0 && !isBossLevel(lv), boss: isBossLevel(lv) };
  }
  function hallSpawn(s, dt) {
    var H = s.hall, dens = hallDens(H.level);
    for (var lane = 1; lane <= 4; lane++) {
      var ks = hallLaneKinds(s, lane);
      if (!ks.length) { s.laneT[lane] = 99; continue; }
      s.laneT[lane] -= dt;
      if (s.laneT[lane] > 0) continue;
      var L = HALL.LANE[lane], K = ks[rint(s, ks.length)], sx = L.dir > 0 ? -K.w / 2 - 10 : bw(s) + K.w / 2 + 10, blocked = false;
      for (var i = 0; i < s.hazards.length; i++) { var h = s.hazards[i]; if (h.lane === lane && Math.abs(h.x - sx) < (h.w + K.w) / 2 + 24) blocked = true; }
      if (blocked) { s.laneT[lane] = 0.15; continue; }
      var hz = spawnHazard(s, lane, K.kind, L.dir, L.speed, K.w);
      if (K.soft) { hz.soft = true; var tx = HALL.SOFT[K.kind]; hz.text = tx[rint(s, tx.length)]; }
      s.laneT[lane] = L.every / dens * (0.85 + 0.3 * rand(s));
    }
    if (H.adanLevel) {
      H.rushT -= dt;
      if (H.rushT <= 0) {
        var fromLeft = (H.rushN++ % 2) === 0, a = spawnHazard(s, 3, 'adan', fromLeft ? 1 : -1, hallRush(H.level), 64);
        a.x = fromLeft ? -60 : bw(s) + 60; a.goal = fromLeft ? bw(s) + 400 : -400; a.rush = 1;
        H.rushT = 4.4 / dens * (0.9 + 0.2 * rand(s));
      }
    }
  }
  function hallInit(s, lv) {
    s.hall = { level: 1, need: 3, done: 0, lives: HALL.LIVES, fixT: 0, phase: 'run', clearT: 0, ticket: null, used: [], streak: 0,
      bestStreak: 0, fixes: 0, cleared: 0, cleanLevels: 0, levelHits: 0, catches: 0, dodges: 0, lost: 0, tips: [], tip: null, card: null, cardT: 0,
      adanLevel: false, rushT: 0, rushN: 0, chaser: null, levelT0: 0, pickups: 0, levelLog: [],
      fixAge: 0, fixPresses: 0, speedFixes: 0, cable: HALL.CABLE_START, zips: 0, hookUsed: false, hookTipT: 0, hookBuf: 0, lastFixTime: 0, jar: 0, mbSeen: false, mbWinds: 0, mbGolds: 0, mbPocketTot: 0, mb: null };
    hallStartLevel(s, Math.max(1, lv || 1));
  }
  function hallStartLevel(s, lv) {
    var H = s.hall, sh = s.shiv;
    H.level = lv; H.need = hallNeed(lv); H.done = 0; H.fixT = 0; H.cable = HALL.CABLE_START; H.hookBuf = 0; H.phase = 'run'; H.levelHits = 0; H.adanLevel = lv % 5 === 0 && !isBossLevel(lv); H.fixTotal = HALL.FIX_TIME; H.fixStep = HALL.FIX_PRESS; H.boss = null; H.vip = null; H.vipT = 0;
    H.rushT = 2.5; H.used = []; H.ticket = null; H.levelT0 = s.t; H.levelLost = H.lost; H.levelCatches = H.catches; H.levelHits0 = s.stats.hits;
    sh.col = 1; sh.row = 5; sh.hop = null; sh.queued = null; sh.route = []; sh.carry = null; sh.stunT = 0; sh.invT = 1.0; sh.acted = true;
    sh.crossFrom = 5; sh.crossClean = true; sh.bubble = null; sh.face = 1;
    H.exitOpen = false; H.wing = hallWing(lv); s.pickups = [];
    if (isBossLevel(lv)) {
      var pcol = HALL.BOSS_COL, sx0 = cellX(pcol);
      H.fixTotal = HALL.BOSS_FIX_TIME; H.fixStep = HALL.BOSS_PRESS;
      H.boss = { col: pcol, printerX: sx0, superX: cellX(pcol) + 2.4 * CELL, stage: 0, throwT: HALL.BOSS_FIRST, entered: false, hits: 0, throws: 0, printed: false, printT: 0,
        adan: { x: cellX(pcol) + 2.4 * CELL + 40, dir: -1, mode: 'give', modeT: 3.0, wind: 0, tgt: null, say: null, sayT: 0, moving: false }, card: null, wins: 0 };
    }
    H.mb = mbNew(s, lv);
    hallPrefill(s);
    H.chaser = (lv >= 2 && !H.adanLevel && !H.boss) ? { x: -60, row: 5, cool: 3.0, dash: null, tail: false, waitT: 0, speed: Math.min(150, 70 + 8 * (lv - 2)), dir: 1, count: 0 } : null;
    hallNewTicket(s);
    var fresh = null; for (var i = 0; i < HALL.KINDS.length; i++) if (HALL.KINDS[i].at === lv) fresh = HALL.KINDS[i].name;
    ev(s, 'levelStart', { level: lv, need: H.need, fresh: fresh, adan: H.adanLevel, chase: !!H.chaser, wing: H.wing.name, budget: isBudgetLevel(lv) });
  }
  // a new wing starts with its traffic already spread along every active lane (the same spacing the spawner keeps)
  function hallPrefill(s) {
    var H = s.hall, dens = hallDens(H.level), mult = hallMult(s), ww = bw(s);
    s.hazards = [];
    for (var lane = 1; lane <= 4; lane++) {
      var ks = hallLaneKinds(s, lane);
      if (!ks.length) { s.laneT[lane] = 99; continue; }
      var L = HALL.LANE[lane], gap = L.every / dens * L.speed * mult;
      for (var d = gap * (0.3 + 0.6 * rand(s)); d < ww - 60; d += gap * (0.85 + 0.3 * rand(s))) {
        var K = ks[rint(s, ks.length)], hz = spawnHazard(s, lane, K.kind, L.dir, L.speed, K.w);
        hz.x = L.dir > 0 ? ww - d : d;
        if (K.soft) { hz.soft = true; var tx = HALL.SOFT[K.kind]; hz.text = tx[rint(s, tx.length)]; }
      }
      s.laneT[lane] = L.every / dens * (0.2 + 0.6 * rand(s));
    }
  }
  // tickets are spread along the wing: the wing's doors are cut into `need` stretches, ticket k is on a door in stretch k
  function hallNewTicket(s) {
    var H = s.hall, row = H.done % 2 === 0 ? 0 : 5, col, pi, guard = 0;
    if (H.boss) { // the VIP wing: three stages at the one printer door
      var st = HALL.BOSS_STAGES[Math.min(H.done, HALL.BOSS_STAGES.length - 1)];
      H.boss.stage = H.done;
      H.ticket = { col: H.boss.col, row: 0, p: -1 - H.done, id: s.nextId++, problem: st[0], fix: st[1], boss: true };
      ev(s, 'ticket', { x: cellX(H.boss.col), y: ROW_Y[0], problem: H.ticket.problem });
      return;
    }
    var D = hallDoors(bc(s)), n = H.need;
    if (H.mb && H.mb.budget) { var D2 = D.filter(function (c) { return c <= 36; }); if (D2.length >= n) D = D2; }
    var _u = 0, k = Math.min(H.done, n - 1), a = Math.floor(k * D.length / n), b = Math.max(a + 1, Math.floor((k + 1) * D.length / n));
    col = D[Math.min(D.length - 1, a + rint(s, b - a))];
    do { pi = rint(s, HALL_FIXES.length); } while (H.used.indexOf(pi) >= 0 && guard++ < 60);
    H.used.push(pi);
    H.ticket = { col: col, row: row, p: pi, id: s.nextId++, problem: HALL_FIXES[pi][0], fix: HALL_FIXES[pi][1] };
    ev(s, 'ticket', { x: cellX(col), y: ROW_Y[row], problem: H.ticket.problem });
  }
  // E / Space / the touch FIX button in HALL PASS (explicit presses only; standing still never starts a fix):
  //  - on the lit ticket door: the fix starts by itself when he stands there; every press while fixing is a MASH press
  //  - anywhere else: the CABLE HOOK (hallHook)
  function hallAct(s, mode) { // mode: undefined = E (press or hook), 'fix' = Space / FIX button / tap Shiv (press only), 'hook' = HOOK button (hook only)
    var H = s.hall, sh = s.shiv, T = H.ticket;
    if (H.phase === 'clear') { if (H.clearT < HALL.CLEAR_T - 1) H.clearT = 0; return true; }
    if (sh.stunT > 0 || s.over) return false;
    var onDoor = !sh.hop && T && sh.col === T.col && sh.row === T.row;
    if (mode === 'hook' && onDoor) return false;
    if (!onDoor) return mode === 'fix' ? false : hallHook(s);
    if (H.fixT <= 0) {
      H.fixT = H.fixTotal; H.fixAge = 0; H.fixPresses = 0;
      ev(s, 'fixStart', { x: cellX(T.col), y: ROW_Y[T.row], problem: T.problem });
    }
    H.fixPresses++; H.fixT -= H.fixStep * H.fixTotal;
    ev(s, 'fixMash', { x: cellX(T.col), y: ROW_Y[T.row], p: 1 - Math.max(0, H.fixT) / H.fixTotal });
    if (H.fixT <= 0) H.fixT = 1e-6; // the bar is full: the next step finishes it (so the 'fixDone' event comes out of step like every other event)
    return true;
  }
  // the patch-cable zip: across all four lanes to the other safe side in HALL.ZIP_TIME, untouchable on the way
  function hallZipRow(s) {
    var H = s.hall, sh = s.shiv, T = H.ticket, r = sh.row, safe = r === 0 || r === 5;
    if (T) return safe ? (r === T.row ? 5 - T.row : T.row) : T.row;
    return safe ? 5 - r : 5 - sh.crossFrom;
  }
  function hallHook(s) {
    var H = s.hall, sh = s.shiv;
    if (sh.stunT > 0 || s.over) return false;
    if (sh.hop) { H.hookBuf = 0.3; return true; } // pressed mid-hop: fires the moment he lands
    if (H.cable <= 0) { bonk(s, 'cable', 'No cable! Grab a spool'); return true; }
    var tr = hallZipRow(s);
    H.cable--; H.zips++; H.hookUsed = true; H.fixT = 0; H.hookBuf = 0;
    sh.queued = null; sh.route = []; sh.acted = true; sh.dwell = 0;
    sh.invT = Math.max(sh.invT, HALL.ZIP_TIME + 0.1);
    sh.hop = { fc: sh.col, fr: sh.row, tc: sh.col, tr: tr, t: 0, dur: HALL.ZIP_TIME, slide: false, vertical: true, zip: true };
    ev(s, 'zip', { x: cellX(sh.col), y0: ROW_Y[sh.row], y1: ROW_Y[tr], from: sh.row, to: tr, left: H.cable });
    return true;
  }
  function hallFixed(s) {
    var H = s.hall, T = H.ticket;
    H.fixT = 0; H.done++; H.fixes++; H.streak++; H.bestStreak = Math.max(H.bestStreak, H.streak);
    var pts = 100 + 25 * Math.min(H.streak, 20), fast = H.fixAge < HALL.SPEED_FIX;
    if (fast) { pts += HALL.SPEED_BONUS; H.speedFixes++; }
    H.lastFixTime = H.fixAge;
    addScore(s, pts); s.stats.deliveries++;
    ev(s, 'fixDone', { x: cellX(T.col), y: ROW_Y[T.row], problem: T.problem, fix: T.fix, pts: pts, streak: H.streak, fast: fast, time: H.fixAge });
    if (H.done >= H.need && H.mb && H.mb.meet) { H.ticket = null; mbEnter(s); }
    else if (H.done >= H.need) {
      // the last ticket opens the exit; Adan keeps coming until Shiv is through the doors
      H.phase = 'exit'; H.exitOpen = true; H.ticket = null;
      if (H.boss) { // the printer prints; he says thank you; the wing's doors open
        H.boss.printed = true; H.boss.printT = 0; H.boss.card = null; H.vip = { from: SUPER_NAME, text: HALL.BOSS_THANKS }; H.vipT = 4.2;
        addScore(s, HALL.BOSS_BONUS); s.stats.deliveries++;
        ev(s, 'bossWin', { from: SUPER_NAME, text: HALL.BOSS_THANKS, bonus: HALL.BOSS_BONUS, x: cellX(H.boss.col), y: ROW_Y[0], hits: H.boss.hits });
      }
      ev(s, 'exitOpen', { x: cellX(bc(s) - 1), done: H.done, need: H.need });
      if (H.mb && H.mb.appeared) mbSay(s, 'exit');
    } else hallNewTicket(s);
  }
  // Shiv walked into the NEXT WING doors (last column, a safe row): level clear, the side-scroll transition, the next wing
  function hallWingExit(s) {
    var H = s.hall;
    var clean = H.levelHits === 0, bonus = 250 * H.level + (clean ? 150 * H.level : 0);
    addScore(s, bonus); H.cleared = H.level; if (clean) H.cleanLevels++;
    H.phase = 'clear'; H.clearT = HALL.CLEAR_T; H.exitOpen = false; H.ticket = null; H.tip = HALL_TIPS[(H.level - 1) % HALL_TIPS.length]; H.tips.push(H.tip);
    H.next = hallWing(H.level + 1); H.fixT = 0;
    if (H.chaser) H.chaser.cool = 99;
    H.levelLog.push({ level: H.level, time: s.t - H.levelT0, hits: s.stats.hits - H.levelHits0, livesLost: H.lost - H.levelLost, catches: H.catches - H.levelCatches });
    if (H.mb && H.mb.appeared) mbSay(s, 'next');
    mbClear(s);
    ev(s, 'wingExit', { level: H.level, done: H.done, need: H.need, col: s.shiv.col });
    ev(s, 'levelClear', { level: H.level, bonus: bonus, clean: clean, tip: H.tip, wing: H.next.name });
  }
  function hallOnHit(s, soft) {
    var H = s.hall;
    H.streak = 0; H.levelHits++; H.fixT = 0;
    if (soft) return;
    H.lives--; H.lost++;
    ev(s, 'lifeLost', { lives: H.lives });
    if (H.lives <= 0) { H.levelLog.push({ level: H.level, time: s.t - H.levelT0, hits: s.stats.hits - H.levelHits0, livesLost: H.lost - H.levelLost, catches: H.catches - H.levelCatches, died: true }); finish(s, 'lose'); }
  }
  // Adan's chase (from level 2, not on chair-rush levels): he rolls along the safe row Shiv is on (or last left), a bit
  // slower than a hopping Shiv. To follow him across he must DASH over all four lanes, and he only starts a dash when all
  // four are clear at his x for the whole dash, so crossing the traffic is how you shake him. A catch is a soft hit.
  function dashClear(s, x, from) {
    for (var i = 0; i < 4; i++) { var row = from === 5 ? 4 - i : 1 + i; if (!rowSafe(s, row, x, i * HALL.DASH_ROW, (i + 1) * HALL.DASH_ROW + 0.15)) return false; }
    return true;
  }
  function chaserY(C) {
    if (!C.dash) return ROW_Y[C.row];
    var f = Math.min(1, C.dash.t / (4 * HALL.DASH_ROW));
    return ROW_Y[C.dash.from] + (ROW_Y[C.dash.to] - ROW_Y[C.dash.from]) * f;
  }
  function updateChaser(s, dt) {
    var H = s.hall, C = H.chaser, sh = s.shiv; if (!C) return;
    var sx = shivX(s), sr = shivRowNow(s), safe = sr === 0 || sr === 5;
    function roll(toward, v) { var dx = toward - C.x; if (Math.abs(dx) > 1) C.dir = dx > 0 ? 1 : -1; C.x += Math.max(-v * dt, Math.min(v * dt, dx)); }
    if (C.dash) { C.dash.t += dt; if (C.dash.t >= 4 * HALL.DASH_ROW) { C.row = C.dash.to; C.dash = null; } return; }
    if (C.bump > 0) { C.bump -= dt; return; } // bumped into Money Bags (AUDIT MODE gag)
    if (C.count > 0) { C.count -= dt; if (C.count <= 0) { C.count = 0; C.cool = 1.5; } return; } // counting free money: he does not chase or catch
    if (C.cool <= 0 && H.mb && H.mb.cash.length) { // FREE MONEY: floor cash on his row within MB_ADAN_PULL px beats chasing Shiv
      var pick = null, pd = 1e9, ci;
      for (ci = 0; ci < H.mb.cash.length; ci++) { var cc = H.mb.cash[ci], dd = Math.abs(cellX(cc.col) - C.x); if (cc.row === C.row && cc.t > 0.8 && dd <= HALL.MB_ADAN_PULL && dd < pd) { pick = cc; pd = dd; } }
      if (pick) {
        roll(cellX(pick.col), C.speed);
        if (Math.abs(cellX(pick.col) - C.x) <= 10) {
          H.mb.cash.splice(H.mb.cash.indexOf(pick), 1); C.count = HALL.MB_ADAN_COUNT; H.mb.stats.adanBait++; H.mb.panicT = 1.6;
          ev(s, 'adanCash', { x: cellX(pick.col), y: ROW_Y[pick.row], col: pick.col }); mbSay(s, 'adan');
        }
        return;
      }
    }
    if (C.cool > 0) { C.cool -= dt; roll(C.x < sx ? -80 : bw(s) + 80, 70); return; }
    var side = safe ? sr : sh.crossFrom;
    if (C.row !== side) {
      roll(sx, C.speed);
      C.waitT -= dt;
      if (C.waitT <= 0) { C.waitT = 0.1; if (C.x > 0 && C.x < bw(s) && dashClear(s, C.x, C.row)) { C.dash = { from: C.row, to: side, t: 0 }; ev(s, 'adanDash', {}); } }
      return;
    }
    roll(sx, C.speed);
    if (safe && sr === C.row) {
      C.tail = Math.abs(C.x - sx) < 260;
      if (Math.abs(C.x - sx) < 20 + SHIV_HALF && sh.invT <= 0 && sh.stunT <= 0) {
        var c = sh.hop ? (sh.hop.t / sh.hop.dur < 0.5 ? sh.hop.fc : sh.hop.tc) : sh.col;
        sh.hop = null; sh.queued = null; sh.route = []; sh.col = c; sh.row = sr;
        var line = ADAN_ASKS[rint(s, ADAN_ASKS.length)];
        sh.stunT = 0.9; sh.invT = 1.7; sh.soft = true; sh.hitKind = 'adan'; sh.bubble = line; sh.crossClean = false;
        H.streak = 0; H.fixT = 0; H.catches++; H.card = line; H.cardT = 2.4; C.cool = 2.5; C.tail = false;
        ev(s, 'adanCatch', { text: line, x: cellX(c), y: ROW_Y[sr] });
      }
    }
  }
  function hallCrossed(s, r) {
    var C = s.hall.chaser;
    if (C && C.tail && !C.dash && C.row !== r && C.cool <= 0) {
      C.tail = false; s.hall.dodges++; addScore(s, 150);
      ev(s, 'didntClick', { x: cellX(s.shiv.col), y: ROW_Y[r] });
    }
  }

  // ---- the VIP wing. Adan on his office chair patrols between the Superintendent's chair ("giving" him gift cards) and Shiv;
  // every HALL.BOSS_EVERY s he stops, winds up for HALL.BOSS_WIND s (a ring is drawn where the card will land), and lobs a card
  // that lands HALL.BOSS_FLIGHT s later. Shiv is hit only if he is still on that square when it lands (a hop away dodges it).
  function bossShivSquare(s) {
    var sh = s.shiv, hp = sh.hop;
    if (!hp) return { col: sh.col, row: sh.row, zip: false };
    var late = hp.t / hp.dur >= 0.5;
    return { col: late ? hp.tc : hp.fc, row: late ? hp.tr : hp.fr, zip: !!hp.zip };
  }
  function bossGiftHit(s) {
    var H = s.hall, B = H.boss, sh = s.shiv, sq = bossShivSquare(s);
    sh.hop = null; sh.queued = null; sh.route = []; sh.col = sq.col; sh.row = sq.row;
    sh.stunT = HALL.BOSS_STUN; sh.invT = HALL.BOSS_STUN + 0.5; sh.soft = true; sh.hitKind = 'gift'; sh.crossClean = false;
    sh.bubble = ['A gift card!', 'Ow. Rewards.', 'Not a gift card...'][B.hits % 3];
    var before = H.fixT > 0 ? 1 - H.fixT / H.fixTotal : 0;
    if (H.fixT > 0) H.fixT = H.fixTotal * (1 - before * HALL.BOSS_KNOCK); // cancel the progress halfway
    H.streak = 0; B.hits++; H.levelHits++;
    ev(s, 'giftHit', { x: cellX(sq.col), y: ROW_Y[sq.row], before: before, after: H.fixT > 0 ? 1 - H.fixT / H.fixTotal : 0 });
  }
  function updateHallBoss(s, dt) {
    var H = s.hall, B = H.boss, sh = s.shiv, A = B.adan; if (!B) return;
    var sx = shivX(s), inZone = sx > B.printerX - 680 && H.phase === 'run';
    if (H.phase === 'exit' || B.printed) { A.wind = 0; A.tgt = null; B.card = null; } // he is done: no more cards once the printer has printed
    if (B.printed) B.printT += dt;
    if (!B.entered && inZone) { B.entered = true; B.throwT = HALL.BOSS_FIRST; ev(s, 'bossEnter', { from: SUPER_NAME }); }
    // Adan's patrol
    if (A.sayT > 0) A.sayT -= dt;
    if (A.wind > 0) {
      A.wind -= dt; A.moving = false;
      if (A.wind <= 0) { B.card = { t: 0, dur: HALL.BOSS_FLIGHT, fx: A.x, tcol: A.tgt.col, trow: A.tgt.row }; B.throws++; ev(s, 'giftThrow', { x: A.x, tx: cellX(A.tgt.col), trow: A.tgt.row }); A.tgt = null; }
    } else {
      A.modeT -= dt;
      if (A.modeT <= 0) { A.mode = A.mode === 'give' ? 'chase' : 'give'; A.modeT = A.mode === 'give' ? 2.4 : 3.2; if (A.mode === 'give') { A.say = HALL.BOSS_GIVE[rint(s, HALL.BOSS_GIVE.length)]; A.sayT = 2.0; } }
      var goal = A.mode === 'give' ? B.superX - 52 : Math.max(B.printerX - 520, Math.min(bw(s) - 140, sx + (A.x < sx ? -300 : 300)));
      var dx = goal - A.x; A.moving = Math.abs(dx) > 4;
      if (A.moving) { A.dir = dx > 0 ? 1 : -1; A.x += Math.max(-130 * dt, Math.min(130 * dt, dx)); }
    }
    // the throw timer runs only while Shiv is in the office zone, a card is not already in the air and the printer is not done
    if (inZone && !B.printed && !B.card && A.wind <= 0 && sh.stunT <= 0) {
      B.throwT -= dt;
      if (B.throwT <= 0) {
        var sq = bossShivSquare(s);
        A.wind = HALL.BOSS_WIND; A.tgt = { col: sq.col, row: sq.row }; A.sayT = 0;
        B.throwT = HALL.BOSS_EVERY * (0.9 + 0.2 * rand(s)) * (s.relaxed ? 1.3 : 1);
        ev(s, 'giftWind', { x: A.x, tx: cellX(sq.col), trow: sq.row });
      }
    }
    if (B.card) {
      B.card.t += dt;
      if (B.card.t >= B.card.dur) {
        var c = B.card, sq2 = bossShivSquare(s), hit = !B.printed && !sq2.zip && sq2.col === c.tcol && sq2.row === c.trow && sh.invT <= 0 && sh.stunT <= 0;
        B.card = null;
        if (hit) bossGiftHit(s); else ev(s, 'giftMiss', { x: cellX(c.tcol), y: ROW_Y[c.trow] });
      }
    }
  }
  // ---- MONEY BAGS (phase 1). A UFO flies by at a random moment in a wing (never on level 1, the chair-rush levels 5/10/20.. or the
  // boss wing), beams him down beside a money tree near Shiv, and he lobs cash at the square Shiv stands on: the same locked-target
  // rule as the gift card. A red ring marks the square for MB_WIND + MB_FLIGHT s (>= 1.1 s); a hop away dodges. A hit is a soft stun
  // (never a cup). A dodged bill stays as floor cash: Shiv pockets it (+100, petty-cash jar) or Adan stops to count it.
  // He has his OWN rng (H.mb.rng) so the rest of the sim's seeded sequence is untouched. TODO phase 2: golden PO, cash fan, budget cut,
  // briefcase, BUDGET SEASON set-piece, expense-report strip (hooks: M.plan, M.stats, A.kind).
  function mbEligible(lv) { return lv >= HALL.MB_FROM && lv % 5 !== 0 && !isBossLevel(lv) && !isBudgetLevel(lv); }
  function mbWind(lv) { return Math.max(HALL.MB_WIND_MIN, HALL.MB_WIND - HALL.MB_WIND_STEP * (lv - 2)); }
  function mbEvery(lv) { return Math.max(HALL.MB_EVERY_MIN, HALL.MB_EVERY - HALL.MB_EVERY_STEP * (lv - 2)); }
  function mbPlan(lv) { return lv <= 4 ? { apps: 2, throws: 3 } : lv <= 9 ? { apps: 3, throws: 4 } : { apps: 4, throws: 4 }; }
  // share of HURT throws among the non-golden, non-cut throws: 50 % on levels 2-5, then 55 / 60 / 65 / 70 % (the rest is money)
  function mbHurtP(lv) { return lv <= 5 ? 0.5 : lv <= 8 ? 0.55 : lv <= 11 ? 0.6 : lv <= 14 ? 0.65 : 0.7; }
  function auditOK(lv) { return lv >= HALL.MB_AUDIT_FROM && mbEligible(lv); } // never levels < 12, 5/10/15/20.., the boss wing, BUDGET SEASON
  function mbProp(s, M) { return HALL.MB_PROPS[Math.floor(mbRand(M) * HALL.MB_PROPS.length)]; }
  function meetWind(lv) { return Math.max(0.8, HALL.MB_MEET_WIND - 0.02 * (lv - 8)); }
  function mbRand(M) {
    var t = (M.rng = (M.rng + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  // What the HALL camera shows (render3d: centre = Shiv + 90 px look-ahead in his facing direction, clamped to the wing, 860 px wide).
  // Money Bags only ever drops, throws and talks inside this window (operator: "I hear Baker talking but don't see him").
  function mbView(s) { var c = Math.max(430, Math.min(bw(s) - 430, shivX(s) + (s.shiv.face || 1) * 90)); return { lo: c - 430, hi: c + 430, c: c }; }
  function mbInView(s, x, m) { var v = mbView(s); return x >= v.lo + m && x <= v.hi - m; }
  function mbNew(s, lv) {
    if (isBossLevel(lv)) return null;
    var el = mbEligible(lv), bud = isBudgetLevel(lv), M = { eligible: el, meeting: lv % 5 === 0, budget: bud, trees: HALL.MB_TREES.slice(), plan: el ? mbPlan(lv) : { apps: 0, throws: 0 },
      laughT: 0, panicT: 0, rng: ((s.seed * 2654435761 + lv * 1013904223) >>> 0) || 1, apps: 0, dropT: 0, act: null, air: [], marks: [], cash: [], nid: 1, voiceT: 0, pend: null, appeared: false, lastCol: -1,
      goldThrown: false, cut: null, audit: null, auditDone: false, auditPend: false, auditN: 0, stats: { throws: 0, hits: 0, dodges: 0, pocketed: 0, adanBait: 0, golds: 0, cuts: 0, money: 0, hurt: 0, fines: 0, moves: 0, bumps: 0 },
      meet: bud ? { armed: false, entered: false, won: false, t: 0, nextT: HALL.MB_MEET_FIRST, wind: 0, spec: null, sigs: 0, missRun: 0, onFly: 0, hits: 0, said19: false, left: HALL.MB_MEET_MAX } : null };
    M.dropT = HALL.MB_DROP_MIN + (HALL.MB_DROP_MAX - HALL.MB_DROP_MIN) * mbRand(M);
    return M;
  }
  // is he on screen right now (landed, not beaming away), or is the set-piece tree in view? Voice lines need it.
  function mbVisibleNow(s) {
    var M = s.hall.mb, A = M && M.act;
    if (M && M.audit) return M.audit.phase === 'chase' && mbInView(s, M.audit.x, 0);
    if (A) return A.phase !== 'beam' && A.phase !== 'leave' && mbInView(s, cellX(A.col), 0);
    if (M && M.meet) return mbInView(s, cellX(HALL.MB_MEET_COL), 0);
    return false;
  }
  function mbSay(s, slot) { // one spoken line per HALL.MB_VOICE_GAP s, only while he is on screen; the client picks the file for the slot
    var M = s.hall.mb; if (!M) return false;
    var Z = M.meet, setp = slot === 'arena' || slot === 'clock' || slot === 'win';
    if (Z && Z.entered && !setp) return false;
    if (!mbVisibleNow(s)) return false;
    if (M.voiceT > 0) return false;
    M.voiceT = HALL.MB_VOICE_GAP; ev(s, 'mbSay', { slot: slot }); return true;
  }
  function mbPend(s, slot, t) { var M = s.hall.mb; if (M && !M.pend) M.pend = { slot: slot, t: t }; }
  function mbClear(s) { var M = s.hall.mb; if (!M) return; if (M.act) ev(s, 'mbLeave', { col: M.act.col, x: cellX(M.act.col), instant: true }); if (M.audit) ev(s, 'mbLeave', { col: -1, x: M.audit.x, instant: true });
    M.act = null; M.audit = null; M.auditPend = false; M.air = []; M.marks = []; M.cash = []; M.cut = null; }
  function mbHit(s, b) {
    var H = s.hall, M = H.mb, sh = s.shiv, sq = bossShivSquare(s);
    sh.hop = null; sh.queued = null; sh.route = []; sh.col = sq.col; sh.row = sq.row;
    var st = s.relaxed ? 0.6 : HALL.MB_STUN;
    sh.stunT = st; sh.invT = st + 0.5; sh.soft = true; sh.hitKind = 'cash'; sh.crossClean = false;
    var fine = Math.min(HALL.MB_FINE, s.score), pr = b && b.prop;
    sh.bubble = pr === 'audit' ? 'AUDITED!' : pr === 'calc' ? 'Ow. Math.' : pr === 'stapler' ? 'Stapled.' : pr === 'binder' ? 'Budget binder!' : pr === 'denied' ? 'DENIED. Ow.' : 'Ow. Funded.';
    if (fine > 0) addScore(s, -fine); M.stats.fines++;
    var before = H.fixT > 0 ? 1 - H.fixT / H.fixTotal : 0;
    if (H.fixT > 0) H.fixT = H.fixTotal * (1 - before * HALL.MB_KNOCK);
    H.streak = 0; H.levelHits++; M.stats.hits++; if (M.meet) M.meet.hits++;
    M.laughT = 1.4;
    ev(s, 'cashHit', { x: cellX(sq.col), y: ROW_Y[sq.row], col: sq.col, row: sq.row, stun: st, fine: fine, prop: pr || null });
    mbSay(s, 'hit');
  }
  function mbCollect(s, c) {
    var H = s.hall, M = H.mb, pts = HALL.MB_CASH_PTS, label = '+$' + pts, full = false;
    addScore(s, pts); H.jar++; H.mbPocketTot++; M.stats.pocketed++;
    if (H.jar >= HALL.MB_JAR) {
      H.jar = 0; full = true;
      if (H.cable < HALL.CABLE_MAX) { H.cable++; label += '  PO APPROVED: +1 CABLE'; } else { addScore(s, HALL.MB_JAR_PTS); pts += HALL.MB_JAR_PTS; label += '  PO APPROVED +' + HALL.MB_JAR_PTS; }
    }
    ev(s, 'cashPick', { x: cellX(c.col), y: ROW_Y[c.row], col: c.col, row: c.row, pts: pts, jar: H.jar, full: full, label: label, cable: H.cable });
  }
  // a golden PO caught (on the fly = standing still on the star at landing) or picked up late. In BUDGET SEASON it is a signature instead.
  function mbCatch(s, c, onFly) {
    var H = s.hall, M = H.mb, Z = M.meet, x = cellX(c.col), y = ROW_Y[c.row], pts = 0, cup = false;
    if (Z) {
      Z.sigs++; Z.missRun = 0; pts = onFly ? HALL.MB_MEET_CATCH : HALL.MB_MEET_LATE; if (onFly) Z.onFly++; addScore(s, pts);
      ev(s, 'mbSig', { n: Z.sigs, onFly: onFly, x: x, y: y, col: c.col, row: c.row, pts: pts, label: onFly ? '+' + pts + ' SIGNED' : '+' + pts + ' LATE SIGNATURE' });
      if (Z.sigs >= HALL.MB_MEET_SIGS) mbMeetWin(s, false);
      return;
    }
    M.stats.golds++;
    if (onFly) { if (H.lives < HALL.LIVES) { H.lives++; cup = true; } else { pts = HALL.MB_PO_PTS; addScore(s, pts); } } else { pts = HALL.MB_PO_LATE; addScore(s, pts); }
    ev(s, onFly ? 'poCatch' : 'poLate', { x: x, y: y, col: c.col, row: c.row, cup: cup, pts: pts, lives: H.lives, label: onFly ? (cup ? 'COFFEE BUDGET APPROVED' : 'PO APPROVED +' + pts) : 'Late paperwork. Partial funding. +' + pts });
  }
  function mbKindName(k) { for (var i = 0; i < HALL.KINDS.length; i++) if (HALL.KINDS[i].kind === k) return HALL.KINDS[i].name; return k; }
  function mbSnip(s) { // the budget cut lands: every hazard centred in the marked stretch of the marked lane is removed (never a hit)
    var M = s.hall.mb, C = M.cut, x0 = cellX(C.c0) - CELL / 2, x1 = cellX(C.c1) + CELL / 2, names = [], soft = 0, n = 0, i, h;
    M.cut = null;
    for (i = s.hazards.length - 1; i >= 0; i--) {
      h = s.hazards[i];
      if (h.lane === C.lane && h.kind !== 'adan' && h.x >= x0 && h.x <= x1) { s.hazards.splice(i, 1); n++; if (h.soft) soft++; var nm = mbKindName(h.kind); if (!h.soft && names.indexOf(nm) < 0) names.push(nm); else if (h.soft && names.indexOf('~' + nm) < 0) names.push('~' + nm); }
    }
    var real = names.filter(function (q) { return q[0] !== '~'; }), sf = names.filter(function (q) { return q[0] === '~'; });
    var text = real.length ? 'Line item cut: ' + real[0] : sf.length ? 'Rescheduled: ' + sf[0].slice(1) : 'Line item cut: an empty lane. Efficient.';
    M.stats.cuts++;
    ev(s, 'mbCut', { lane: C.lane, row: C.row, c0: C.c0, c1: C.c1, x0: x0, x1: x1, removed: n, soft: soft, names: names, text: text });
  }
  function mbLandAir(s, b) { // the hit test happens ONCE, at landing, on the squares that were marked (a hop more than half done counts as its destination)
    var H = s.hall, M = H.mb, sh = s.shiv, Z = M.meet, sq = bossShivSquare(s), k, hitI = -1;
    if (!b.sqs) b.sqs = [{ col: b.col, row: b.row }];
    if (b.kind === 'gold') {
      if (mbShivStill(s, b.col, b.row)) { mbCatch(s, b, true); return; }
      M.cash.push({ id: b.id, col: b.col, row: b.row, kind: 'po', t: HALL.MB_CASH_LIFE });
      if (Z) Z.missRun++;
      ev(s, 'poMiss', { x: cellX(b.col), y: ROW_Y[b.row], col: b.col, row: b.row });
      return;
    }
    if (b.kind === 'bill') { // MONEY: never hurts. It lands as floor cash on the ringed square (standing on it pockets it)
      for (k = 0; k < b.sqs.length; k++) { var q0 = b.sqs[k]; M.cash.push({ id: b.id + '.' + k, col: q0.col, row: q0.row, t: HALL.MB_CASH_LIFE }); ev(s, 'cashMiss', { x: cellX(q0.col), y: ROW_Y[q0.row], col: q0.col, row: q0.row }); }
      M.stats.money++; return;
    }
    // HURT (office stuff): a hit = soft stun + fine, leaves nothing behind; a hop away dodges
    for (k = 0; k < b.sqs.length; k++) if (!sq.zip && sq.col === b.sqs[k].col && sq.row === b.sqs[k].row && sh.invT <= 0 && sh.stunT <= 0) hitI = k;
    M.stats.hurt++;
    if (hitI >= 0) mbHit(s, b);
    else { M.stats.dodges++; for (k = 0; k < b.sqs.length; k++) ev(s, 'hurtMiss', { x: cellX(b.sqs[k].col), y: ROW_Y[b.sqs[k].row], col: b.sqs[k].col, row: b.sqs[k].row, prop: b.prop }); mbSay(s, 'miss'); }
  }
  function mbPickTree(s, M) { // a tree INSIDE the camera view, 3..8 columns from Shiv, ahead of him when possible; none there -> plant one (col % 3 === 1)
    var sh = s.shiv, v = mbView(s), k, col, d, cand = [], ahead;
    function ok(c) { var x = cellX(c); return c >= 1 && c <= 50 && x >= v.lo + 120 && x <= v.hi - 120; }
    for (k = 0; k < M.trees.length; k++) { col = M.trees[k]; d = Math.abs(col - sh.col); if (d >= 3 && d <= 8 && ok(col) && col !== M.lastCol) cand.push(col); }
    if (!cand.length) {
      for (col = 1; col <= 49; col += 3) { d = Math.abs(col - sh.col); if (d >= 3 && d <= 8 && ok(col) && M.trees.indexOf(col) < 0 && col !== M.lastCol) cand.push(col); }
      if (!cand.length) return -1;
      ahead = cand.filter(function (c) { return c > sh.col; }); if (ahead.length) cand = ahead;
      col = cand[Math.floor(mbRand(M) * cand.length)]; M.trees.push(col); return col;
    }
    ahead = cand.filter(function (c) { return c > sh.col; }); if (ahead.length) cand = ahead;
    return cand[Math.floor(mbRand(M) * cand.length)];
  }
  function mbPickKind(s, A) {
    var H = s.hall, M = H.mb, lv = H.level;
    if (M.forceKind) return M.forceKind; // debug (?mb=gold|fan|cut)
    if (lv >= HALL.MB_GOLD_FROM && !A.usedGold) {
      var force = !M.goldThrown && M.apps >= Math.min(1, M.plan.apps - 1);
      if (force || mbRand(M) < HALL.MB_GOLD_ODDS) { A.usedGold = true; M.goldThrown = true; return 'gold'; }
    }
    if (H.mbWinds === 0) return 'bill'; // the very first throw of a run is money: the player learns to grab before he learns to dodge
    if (lv >= HALL.MB_CUT_FROM && !A.usedCut && mbRand(M) < HALL.MB_CUT_ODDS) { A.usedCut = true; return 'cut'; }
    if (mbRand(M) < mbHurtP(lv)) return lv >= HALL.MB_FAN_FROM && mbRand(M) < HALL.MB_HURT_FAN_ODDS ? 'fan' : 'hurt';
    return 'bill';
  }
  function mbStartCut(s, t0, dur) { // the lane next to Shiv's row gets the cut marker; at t0 + dur the hazards in the stretch are removed
    var M = s.hall.mb, sh = s.shiv, row = sh.row === 0 ? 1 : 4, c0 = Math.max(1, sh.col - HALL.MB_CUT_SPAN), c1 = Math.min(bc(s) - 2, sh.col + HALL.MB_CUT_SPAN);
    M.cut = { lane: ROW_LANE[row], row: row, c0: c0, c1: c1, t0: t0, dur: dur };
    ev(s, 'mbCutWarn', { lane: M.cut.lane, row: row, c0: c0, c1: c1, wind: dur });
    return M.cut;
  }
  // the one-time Money Bags hints for the HALL guide (drawn bottom-left above the bar; Show hints setting respected by the renderer)
  function hallHint(s) {
    var H = s && s.hall; if (!H || !H.mb || s.over || H.phase !== 'run') return null;
    var gold = H.mb.marks.some(function (m) { return m.kind === 'gold'; });
    if (H.mb.audit && H.mb.audit.phase === 'chase' && H.mb.auditN <= 2) return { id: 'mb-audit', text: 'AUDIT! Keep moving. Cross the lanes to shake him.' };
    if (gold && H.mbGolds <= 3) return { id: 'mb-gold', text: 'Gold star: stand still ON it to catch the PO!' };
    if (H.mb.marks.length && H.mbWinds <= 2) return { id: 'mb-ring', text: 'Red ring: dodge it!  Green $: grab it!' };
    if (H.mb.cash.length && H.mbPocketTot === 0) return { id: 'mb-cash', text: 'Grab the dropped cash!' };
    return null;
  }
  function mbShivStill(s, col, row) { var sh = s.shiv; return !sh.hop && sh.col === col && sh.row === row && sh.stunT <= 0; }
  // ---- BUDGET SEASON (levels 8, 13, 18..): the exit stays shut until 3 purchase orders are signed in the arena (columns 38..51)
  function mbEnter(s) { var Z = s.hall.mb.meet; Z.armed = true; ev(s, 'mbEnter', { x: cellX(HALL.MB_MEET_COL) }); }
  function mbMeetWin(s, clockOut) {
    var H = s.hall, M = H.mb, Z = M.meet; if (Z.won) return;
    Z.won = true; Z.winT = s.t; Z.sigs = HALL.MB_MEET_SIGS;
    var clean = !clockOut && Z.hits === 0, bonus = HALL.MB_MEET_BONUS + (clean ? HALL.MB_MEET_CLEAN : 0);
    addScore(s, bonus); s.stats.deliveries++;
    M.air = []; M.marks = []; M.cut = null; M.panicT = 0; M.laughT = 3;
    var P = [[42, 0], [44, 5], [46, 0], [47, 5], [49, 0], [50, 5]];
    P.forEach(function (p, i) { M.cash.push({ id: 'tree' + i, col: p[0], row: p[1], kind: 'tree', pts: HALL.MB_TREE_PTS, t: 14 }); });
    H.phase = 'exit'; H.exitOpen = true; H.ticket = null;
    ev(s, 'mbWin', { bonus: bonus, clean: clean, clockOut: clockOut, onFly: Z.onFly, x: cellX(HALL.MB_MEET_COL) });
    ev(s, 'exitOpen', { x: cellX(bc(s) - 1), done: H.done, need: H.need });
    mbSay(s, 'win');
  }
  function mbStartVolley(s) {
    var H = s.hall, M = H.mb, Z = M.meet, sh = s.shiv, lv = H.level, k = Z.sigs, Z0 = HALL.MB_MEET_ZONE[0], spec = [], cut = false;
    var dir = sh.col < 44 ? 1 : -1, dist = k === 0 ? 2 : 3, gc = sh.col + dir * dist;
    if (gc > 50 || gc < Z0) { dir = -dir; gc = sh.col + dir * dist; }
    gc = Math.max(Z0, Math.min(50, gc));
    if (Z.missRun >= HALL.MB_MEET_PITY) spec.push({ kind: 'gold', col: sh.col, row: sh.row }); // pity: handed to him, no red rings at all
    else {
      spec.push({ kind: 'gold', col: gc, row: sh.row });
      if (gc !== sh.col) spec.push({ kind: 'hurt', col: sh.col, row: sh.row });
      if (k === 1 || lv >= 18) { var rc = Math.max(1, Math.min(50, sh.col - dir * 2)); if (rc !== gc && rc !== sh.col) spec.push({ kind: 'hurt', col: rc, row: sh.row }); }
      if (k >= 2 && lv >= 13) cut = true;
    }
    Z.wind = meetWind(lv); Z.spec = spec; Z.nextT = HALL.MB_MEET_EVERY * (s.relaxed ? 1.3 : 1);
    spec.forEach(function (q) { q.id = M.nid++; q.prop = mbProp(s, M); M.marks.push({ id: q.id, col: q.col, row: q.row, kind: q.kind, prop: q.prop, t0: s.t, dur: Z.wind + HALL.MB_MEET_FLIGHT }); if (q.kind === 'gold') H.mbGolds++; });
    if (cut) mbStartCut(s, s.t, 1.2);
    H.mbWinds++;
    ev(s, 'mbWind', { kind: 'meet', x: cellX(HALL.MB_MEET_COL), tx: cellX(spec[0].col), row: spec[0].row, col: spec[0].col, wind: Z.wind, flight: HALL.MB_MEET_FLIGHT, sqs: spec.map(function (q) { return { col: q.col, row: q.row, kind: q.kind }; }) });
  }
  function updateMeet(s, dt) {
    var H = s.hall, M = H.mb, Z = M.meet, sh = s.shiv, inZone = sh.col >= HALL.MB_MEET_ZONE[0];
    if (!Z.armed || Z.won || H.phase !== 'run') return;
    if (!Z.entered) { if (inZone) { Z.entered = true; Z.t = 0; ev(s, 'mbMeetStart', { x: cellX(HALL.MB_MEET_COL) }); mbPend(s, 'arena', 8); } return; }
    Z.t += dt; Z.left = HALL.MB_MEET_MAX - Z.t;
    if (Z.left <= 10 && !Z.said19) { Z.said19 = true; M.panicT = 99; ev(s, 'mbPanic', {}); M.pend = { slot: 'clock', t: 8 }; }
    if (Z.left <= 0) { mbMeetWin(s, true); return; }
    Z.nextT -= dt;
    if (Z.wind > 0) {
      Z.wind -= dt;
      if (Z.wind <= 0) { Z.wind = 0; Z.spec.forEach(function (q) { M.air.push({ id: q.id, t: 0, dur: HALL.MB_MEET_FLIGHT, kind: q.kind, prop: q.prop, sqs: [{ col: q.col, row: q.row }], col: q.col, row: q.row, from: HALL.MB_MEET_COL }); }); ev(s, 'mbThrow', { x: cellX(HALL.MB_MEET_COL), kind: 'meet', dur: HALL.MB_MEET_FLIGHT }); }
      return;
    }
    if (Z.nextT <= 0 && !M.air.length && !sh.hop && (sh.row === 0 || sh.row === 5) && sh.stunT <= 0 && sh.invT <= 0 && inZone) mbStartVolley(s);
  }
  // ---- AUDIT MODE (level 12+, never on rush / boss / BUDGET SEASON wings): after Shiv fixes 2 tickets he chases Shiv on foot along the safe rows
  // like Adan's chair (same dash rule: he only crosses when all four lanes are clear, so crossing the traffic or the cable hook shakes him), throwing
  // only HURT items (red rings, every 2.5-3 s). A catch or hit = a fine + the soft stun, never a cup. He gives up after MB_AUDIT_MAX s and is beamed out.
  function auditTry(s) {
    var H = s.hall, M = H.mb, sh = s.shiv, sr = shivRowNow(s), safe = sr === 0 || sr === 5;
    if (H.phase !== 'run') { M.auditPend = false; M.auditDone = true; return; }
    if (H.fixT > 0 || sh.stunT > 0 || sh.hop || !safe) return;
    var dir = -(sh.face || 1), col = sh.col + dir * 6, k;
    for (k = 0; k < 2 && !(col >= 1 && col <= bc(s) - 2 && mbInView(s, cellX(col), 60)); k++) { dir = -dir; col = sh.col + dir * 6; }
    if (!(col >= 1 && col <= bc(s) - 2 && mbInView(s, cellX(col), 60))) return;
    M.auditPend = false; M.auditN++;
    M.audit = { phase: 'beam', age: 0, leaveT: 0, x: cellX(col), row: sr, dir: -dir, dash: null, waitT: 0, cool: 0, bump: 0, bumpCd: 2, t: 0, throwT: HALL.MB_AUDIT_FIRST, wind: 0, tgt: null, prop: null, speed: Math.min(130, (70 + 8 * (H.level - 2)) * HALL.MB_AUDIT_SPEED + 20), throws: 0, catches: 0 };
    M.appeared = true; H.mbSeen = true;
    ev(s, 'mbAudit', { x: M.audit.x, col: col, row: sr, level: H.level, dur: HALL.MB_AUDIT_BEAM, text: "You've spent too much fixing tickets! AUDIT!" });
  }
  function updateAudit(s, dt) {
    var H = s.hall, M = H.mb, Q = M.audit, sh = s.shiv, sx = shivX(s), sr = shivRowNow(s), safe = sr === 0 || sr === 5, C = H.chaser;
    function roll(toward, v) { var dx = toward - Q.x; if (Math.abs(dx) > 1) Q.dir = dx > 0 ? 1 : -1; Q.x += Math.max(-v * dt, Math.min(v * dt, dx)); }
    function leave() { Q.phase = 'leave'; Q.leaveT = 0; Q.dash = null; Q.wind = 0; M.marks = M.marks.filter(function (m) { return M.air.some(function (a) { return a.id === m.id; }); }); ev(s, 'mbLeave', { col: -1, x: Q.x, audit: true }); }
    if (Q.phase === 'beam') { Q.age += dt; if (Q.age >= HALL.MB_AUDIT_BEAM) { Q.phase = 'chase'; Q.t = 0; ev(s, 'mbLand', { col: -1, x: Q.x, first: false, audit: true, level: H.level, inView: true }); } return; }
    if (Q.phase === 'leave') { Q.leaveT += dt; if (Q.leaveT >= HALL.MB_LEAVE_ANIM) { M.audit = null; M.auditDone = true; M.auditPend = false; } return; }
    Q.t += dt;
    if (Q.t >= HALL.MB_AUDIT_MAX || H.phase !== 'run' && H.phase !== 'exit') { leave(); return; }
    if (Q.cool > 0) Q.cool -= dt; if (Q.bumpCd > 0) Q.bumpCd -= dt;
    if (Q.dash) { Q.dash.t += dt; if (Q.dash.t >= 4 * HALL.DASH_ROW) { Q.row = Q.dash.to; Q.dash = null; } return; }
    if (Q.bump > 0) { Q.bump -= dt; return; }
    if (Q.wind > 0) { // he stops to throw: the ring is already on the floor
      Q.wind -= dt;
      if (Q.wind <= 0) {
        Q.wind = 0; Q.throws++; M.stats.throws++;
        var b = { id: Q.tgtId, t: 0, dur: HALL.MB_FLIGHT, kind: 'hurt', prop: Q.prop, sqs: [Q.tgt], col: Q.tgt.col, row: Q.tgt.row, from: -1, fx: Q.x, fy: ROW_Y[Q.row] };
        M.air.push(b); Q.tgt = null; Q.throwT = (HALL.MB_AUDIT_EVERY_MIN + (HALL.MB_AUDIT_EVERY_MAX - HALL.MB_AUDIT_EVERY_MIN) * mbRand(M)) * (s.relaxed ? 1.3 : 1);
        ev(s, 'mbThrow', { x: Q.x, tx: cellX(b.col), row: b.row, col: b.col, dur: b.dur, kind: 'hurt', audit: true, prop: b.prop });
      }
      return;
    }
    // the gag: Adan and he collide on the same row (rolled once per meeting; both are stunned 1 s)
    if (C && Q.bumpCd <= 0 && !C.dash && C.count <= 0 && C.cool <= 0 && !(C.bump > 0) && C.row === Q.row && Math.abs(C.x - Q.x) < 46) {
      if (mbRand(M) < 0.4) { Q.bump = C.bump = HALL.MB_BUMP; M.stats.bumps++; ev(s, 'mbBump', { x: (C.x + Q.x) / 2, y: ROW_Y[Q.row], text: 'BUMP! Wrong department.' }); }
      Q.bumpCd = HALL.MB_BUMP_CD; if (Q.bump > 0) return;
    }
    var side = safe ? sr : sh.crossFrom;
    if (Q.row !== side) { // Shiv is across the traffic: he can only follow when all four lanes are clear at his x
      roll(sx, Q.speed); Q.waitT -= dt;
      if (Q.waitT <= 0) { Q.waitT = 0.1; if (Q.x > 0 && Q.x < bw(s) && dashClear(s, Q.x, Q.row)) { Q.dash = { from: Q.row, to: side, t: 0 }; ev(s, 'mbAuditDash', {}); } }
      return;
    }
    roll(sx, Q.speed);
    if (safe && sr === Q.row && Math.abs(Q.x - sx) < 20 + SHIV_HALF && sh.invT <= 0 && sh.stunT <= 0 && Q.cool <= 0 && !sh.hop) { Q.cool = HALL.MB_AUDIT_COOL; Q.catches++; mbHit(s, { prop: 'audit' }); return; }
    Q.throwT -= dt;
    if (Q.throwT <= 0 && safe && sr === Q.row && !sh.hop && sh.stunT <= 0 && sh.invT <= 0 && H.fixT <= 0 && !M.air.length && Q.cool <= 0) {
      var sq = bossShivSquare(s), wind = mbWind(H.level);
      Q.prop = mbProp(s, M); Q.tgt = { col: sq.col, row: sq.row }; Q.tgtId = M.nid++; Q.wind = wind; H.mbWinds++;
      M.marks.push({ id: Q.tgtId, col: sq.col, row: sq.row, kind: 'hurt', prop: Q.prop, t0: s.t, dur: wind + HALL.MB_FLIGHT });
      ev(s, 'mbWind', { x: Q.x, tx: cellX(sq.col), row: sq.row, col: sq.col, wind: wind, flight: HALL.MB_FLIGHT, kind: 'hurt', audit: true, prop: Q.prop, sqs: [{ col: sq.col, row: sq.row }] });
    }
  }
  function updateMoneyBags(s, dt) {
    var H = s.hall, M = H.mb, sh = s.shiv, A, i;
    if (!M || s.over) return;
    if (M.voiceT > 0) M.voiceT -= dt;
    if (M.laughT > 0) M.laughT -= dt;
    if (M.panicT > 0) M.panicT -= dt;
    if (M.pend) { M.pend.t -= dt; if (mbSay(s, M.pend.slot) || M.pend.t <= 0) M.pend = null; }
    if (M.cut && s.t - M.cut.t0 >= M.cut.dur) mbSnip(s);
    for (i = M.air.length - 1; i >= 0; i--) {
      var b = M.air[i]; b.t += dt;
      if (b.t < b.dur) continue;
      M.air.splice(i, 1);
      M.marks = M.marks.filter(function (m) { return m.id !== b.id; });
      mbLandAir(s, b);
    }
    // floor cash: pays when Shiv stands on it; expires; Adan may take it first (updateChaser)
    for (i = M.cash.length - 1; i >= 0; i--) {
      var c = M.cash[i]; c.t -= dt;
      if (mbShivStill(s, c.col, c.row) && c.t > 0) {
        M.cash.splice(i, 1);
        if (c.kind === 'po') mbCatch(s, c, false);
        else if (c.pts) { addScore(s, c.pts); ev(s, 'cashPick', { x: cellX(c.col), y: ROW_Y[c.row], col: c.col, row: c.row, pts: c.pts, jar: H.jar, full: false, label: '+$' + c.pts, cable: H.cable }); }
        else mbCollect(s, c);
      }
      else if (c.t <= 0) { M.cash.splice(i, 1); ev(s, 'cashGone', { x: cellX(c.col), y: ROW_Y[c.row] }); }
    }
    if (M.meet) updateMeet(s, dt);
    if (!M.audit && !M.auditDone && !M.auditPend && auditOK(H.level) && H.phase === 'run' && H.done >= HALL.MB_AUDIT_AFTER && H.done < H.need) M.auditPend = true;
    A = M.act;
    if (M.audit) { updateAudit(s, dt); return; }
    if (!A) {
      if (M.auditPend) { auditTry(s); return; }
      if (!M.eligible || M.apps >= M.plan.apps || H.phase !== 'run') return;
      M.dropT -= dt; if (M.dropT > 0) return;
      if (H.fixT > 0 || sh.stunT > 0) return;
      var col = mbPickTree(s, M); if (col < 0) return; // only ever at a tree inside the camera view
      var first = !H.mbSeen, v = mbView(s);
      M.act = { col: col, phase: 'beam', age: 0, left: M.plan.throws, throwT: 0, landT: -1, wind: 0, tgt: null, leaveT: 0, waitSaid: false, offT: 0, thrown: 0, kind: 'bill', prop: null, mv: null, moveT: 99, sqs: [], usedGold: false, usedCut: false, first: first };
      M.lastCol = col; H.mbSeen = true; M.appeared = true;
      ev(s, 'mbDrop', { col: col, x: cellX(col), first: first, level: H.level, dur: HALL.MB_BEAM, view: [v.lo, v.hi] });
      return;
    }
    A.age += dt;
    var safeRow = !sh.hop && (sh.row === 0 || sh.row === 5);
    if (A.phase === 'beam') {
      if (A.age >= HALL.MB_BEAM) {
        A.phase = 'idle'; A.landT = s.t; A.throwT = HALL.MB_SETTLE; A.moveT = HALL.MB_MOVE_MIN + (HALL.MB_MOVE_MAX - HALL.MB_MOVE_MIN) * mbRand(M);
        ev(s, 'mbLand', { col: A.col, x: cellX(A.col), first: !!A.first, level: H.level, inView: mbInView(s, cellX(A.col), 0) });
        if (A.first || mbRand(M) < 0.5) mbPend(s, 'appear', 3.0); // not on every appearance
      }
      return;
    }
    if (A.phase === 'leave') {
      A.leaveT += dt;
      if (A.leaveT >= HALL.MB_LEAVE_ANIM) { M.act = null; if (A.thrown > 0) M.apps++; M.dropT = HALL.MB_GAP_MIN + (HALL.MB_GAP_MAX - HALL.MB_GAP_MIN) * mbRand(M); }
      return;
    }
    var leave = function () { A.phase = 'leave'; A.leaveT = 0; A.tgt = null; A.wind = 0; ev(s, 'mbLeave', { col: A.col, x: cellX(A.col) }); };
    // Shiv walked away and the camera moved on: the UFO takes him (he never stands or attacks off screen); he drops again later, in view
    if (mbInView(s, cellX(A.col), 10)) A.offT = 0; else A.offT += dt;
    if (A.offT >= 0.4) {
      M.marks = M.marks.filter(function (m) { return M.air.some(function (q) { return q.id === m.id; }); }); M.cut = null; M.pend = null;
      leave(); return;
    }
    if (A.phase === 'move') { // relocating between trees: no throw, no wind-up, he cannot be hit by anything and throws nothing
      if (H.phase !== 'run') { A.mv = null; if (!M.air.length) leave(); return; }
      A.mv.t += dt;
      if (A.mv.t >= A.mv.dur) { A.phase = 'idle'; ev(s, 'mbMoved', { col: A.col, x: cellX(A.col), mode: A.mv.mode }); A.mv = null; A.throwT = Math.max(A.throwT, HALL.MB_MOVE_SETTLE); A.landT = s.t; A.moveT = HALL.MB_MOVE_MIN + (HALL.MB_MOVE_MAX - HALL.MB_MOVE_MIN) * mbRand(M); }
      return;
    }
    if (A.phase === 'wind') {
      if (H.phase === 'clear') { M.marks = []; leave(); return; }
      A.wind -= dt;
      if (A.wind <= 0) {
        A.left--; M.stats.throws++; A.phase = 'idle';
        A.throwT = mbEvery(H.level) * (0.9 + 0.2 * mbRand(M)) * (s.relaxed ? 1.3 : 1);
        if (A.kind === 'cut') { ev(s, 'mbThrow', { x: cellX(A.col), kind: 'cut' }); A.tgt = null; return; }
        var bill = { id: M.nid++, t: 0, dur: HALL.MB_FLIGHT, kind: A.kind === 'gold' ? 'gold' : A.kind === 'bill' ? 'bill' : 'hurt', prop: A.kind === 'bill' || A.kind === 'gold' ? null : A.prop, sqs: A.sqs, col: A.sqs[0].col, row: A.sqs[0].row, from: A.col };
        M.air.push(bill); A.tgt = null;
        ev(s, 'mbThrow', { x: cellX(A.col), tx: cellX(bill.col), row: bill.row, col: bill.col, dur: bill.dur, kind: A.kind });
        if (mbRand(M) < 0.35) mbSay(s, 'throw');
      }
      return;
    }
    // idle: wait for a legal moment
    if (H.phase !== 'run') { if (!M.air.length) leave(); return; }
    A.throwT -= dt; if (A.throwT < 0) A.throwT = 0;
    if (A.left <= 0 || M.auditPend) { if (!M.air.length) leave(); return; }
    A.moveT -= dt;
    if (A.moveT <= 0 && !M.air.length) { // every 8-12 s: to another tree inside the camera view near Shiv (a shuffle for near trees, a UFO hop for far ones)
      var nc = mbPickTree(s, M);
      if (nc < 0) A.moveT = 1; else {
        var dcol = Math.abs(nc - A.col), mode = dcol <= HALL.MB_MOVE_NEAR ? 'shuffle' : 'ufo', dur = mode === 'shuffle' ? HALL.MB_SHUFFLE : HALL.MB_HOP;
        A.mv = { from: A.col, to: nc, t: 0, dur: dur, mode: mode }; A.phase = 'move'; M.stats.moves++;
        ev(s, 'mbMove', { from: A.col, to: nc, fx: cellX(A.col), tx: cellX(nc), mode: mode, dur: dur }); A.col = nc; M.lastCol = nc; A.offT = 0;
        return;
      }
    }
    if (H.fixT > 0) { if (!A.waitSaid) { A.waitSaid = true; ev(s, 'mbWait', { x: cellX(A.col) }); } } else A.waitSaid = false;
    if (A.throwT <= 0 && !M.air.length && safeRow && sh.stunT <= 0 && sh.invT <= 0 && H.fixT <= 0 && s.t - A.landT >= HALL.MB_SETTLE_MIN) {
      var sq0 = bossShivSquare(s), kind = mbPickKind(s, A), wind = mbWind(H.level), sqs = [{ col: sq0.col, row: sq0.row }], j;
      A.thrown++; H.mbWinds++; A.phase = 'wind'; A.kind = kind;
      if (kind === 'gold') {
        H.mbGolds++;
        if (H.level >= HALL.MB_GOLD_AHEAD_FROM) { var gcol = sq0.col + 2 <= 50 ? sq0.col + 2 : sq0.col - 2; sqs = [{ col: gcol, row: sq0.row }]; }
        mbPend(s, 'gold', 3.0);
      } else if (kind === 'bill') { // money lands MB_MONEY_OFF columns ahead of Shiv: walk onto it to pocket it
        var mc = sq0.col + (sh.face || 1) * HALL.MB_MONEY_OFF; if (mc < 1 || mc > bc(s) - 2) mc = sq0.col - (sh.face || 1) * HALL.MB_MONEY_OFF; sqs = [{ col: Math.max(1, Math.min(bc(s) - 2, mc)), row: sq0.row }];
      } else if (kind === 'fan') {
        A.prop = mbProp(s, M); wind += HALL.MB_FAN_EXTRA; var base = Math.max(3, Math.min(48, sq0.col));
        sqs = [{ col: base - 2, row: sq0.row }, { col: base, row: sq0.row }, { col: base + 2, row: sq0.row }];
      } else if (kind === 'hurt') { A.prop = mbProp(s, M);
      } else if (kind === 'cut') { wind = HALL.MB_CUT_WIND; sqs = []; mbStartCut(s, s.t, wind); }
      A.wind = wind; A.sqs = sqs; A.tgt = sqs[0] || null;
      for (j = 0; j < sqs.length; j++) M.marks.push({ id: M.nid, col: sqs[j].col, row: sqs[j].row, kind: kind === 'gold' ? 'gold' : kind === 'bill' ? 'bill' : 'hurt', prop: kind === 'hurt' || kind === 'fan' ? A.prop : null, t0: s.t, dur: wind + HALL.MB_FLIGHT });
      ev(s, 'mbWind', { x: cellX(A.col), tx: cellX(sqs.length ? sqs[0].col : sq0.col), row: sq0.row, col: sqs.length ? sqs[0].col : sq0.col, prop: A.prop || null, wind: wind, flight: HALL.MB_FLIGHT, kind: kind, sqs: sqs.length ? sqs : [{ col: sq0.col, row: sq0.row }], lane: M.cut ? M.cut.lane : 0 });
      if (kind !== 'gold' && mbRand(M) < 0.35) mbSay(s, 'wind');
    }
  }
  function updateHall(s, dt) {
    var H = s.hall, sh = s.shiv;
    if (H.cardT > 0) H.cardT -= dt;
    if (H.vipT > 0) H.vipT -= dt;
    if (H.phase === 'clear') {
      sh.invT = Math.max(sh.invT, 0.5);
      H.clearT -= dt; if (H.clearT <= 0) hallStartLevel(s, H.level + 1);
      return;
    }
    // a catch / bump that lands him on the last column mid-hop skips the arrival: the open doors still take him once he can move
    if (H.phase === 'exit' && H.exitOpen && !sh.hop && sh.stunT <= 0 && sh.col === bc(s) - 1 && (sh.row === 0 || sh.row === 5)) { hallWingExit(s); return; }
    if (H.level === 1 && !H.hookUsed) H.hookTipT += dt;
    if (H.hookBuf > 0) { H.hookBuf -= dt; if (!sh.hop && sh.stunT <= 0 && !sh.queued) { H.hookBuf = 0; hallHook(s); } }
    // standing on the lit door starts the fix by itself at the normal speed; Space/E taps only make it faster
    var Ta = H.ticket;
    if (H.fixT <= 0 && H.phase === 'run' && Ta && !sh.hop && sh.stunT <= 0 && !s.over && sh.col === Ta.col && sh.row === Ta.row) {
      H.fixT = H.fixTotal; H.fixAge = 0; H.fixPresses = 0;
      ev(s, 'fixStart', { x: cellX(Ta.col), y: ROW_Y[Ta.row], problem: Ta.problem, auto: true });
    }
    if (H.fixT > 0) {
      var T = H.ticket;
      var giftStun = sh.stunT > 0 && (sh.hitKind === 'gift' || sh.hitKind === 'cash') && !sh.hop; // a gift-card hit only knocks the progress back, it does not cancel the fix
      if (giftStun && T && sh.col === T.col && sh.row === T.row) { /* paused while stunned */ }
      else if (sh.hop || sh.stunT > 0 || !T || sh.col !== T.col || sh.row !== T.row) { H.fixT = 0; ev(s, 'fixCancel', {}); }
      else { H.fixAge += dt; H.fixT -= dt; if (H.fixT <= 0) hallFixed(s); }
    }
    updateChaser(s, dt);
    updateMoneyBags(s, dt);
    if (H.boss) updateHallBoss(s, dt);
  }
  var QUESTIONS = ['Hey, quick question...', 'Is the Wi-Fi down?', "Printer's jammed again.", 'My board is frozen!',
    'Did you get my email?', 'It was like this when I got here.'];

  // 6.1 boss fight 1
  var BOSS1 = [
    { key: 'link', title: 'THE LINK', wind: 12, rest: 6, rounds: 3, urge: 17, right: 'stamp', wrong: 'click',
      lesson: "Urgent and unexpected? Don't click. Report it." },
    { key: 'push', title: 'THE PUSH', wind: 13, rest: 6, rounds: 2, urge: 17, right: 'deny', wrong: 'approve',
      lesson: "Didn't try to sign in? Deny it, then report it." },
    { key: 'sticky', title: 'THE STICKY NOTE', wind: 12, rest: 6, rounds: 1, urge: 15, right: null, wrong: null,
      lesson: 'Nobody gets your password. Not even IT.' }
  ];
  // 6.2 boss fight 2. Urge: 2 x 12 + 5 x 6 + 10 + 10 + 26 = 100. The Double-Click is two one-round phases (link2, push2)
  // that share one lesson. Wind-ups are set by T6 (>= 2 s spare for the bot from a standing start in the closet at
  // wave-10 hallway speed), not by the concept's first guesses; tools/sim.js measures every one.
  var BOSS2 = [
    { key: 'gift', title: 'THE GIFT CARDS', wind: 11, rest: 5, rounds: 2, urge: 12, right: 'phone', wrong: 'giftcard',
      lesson: 'Urgent gift-card request? Call them on a number you already know.' },
    { key: 'usb', title: 'THE USB', wind: 10, rest: 3, rounds: 5, urge: 6, right: null, wrong: null,
      lesson: "Found a USB stick? Don't plug it in. Hand it to IT." },
    { key: 'link2', like: 'link', title: 'THE DOUBLE-CLICK', wind: 11, rest: 3, rounds: 1, urge: 10, right: 'stamp', wrong: 'reply',
      lesson: 'A message asking for a click or a code is a reason to stop.' },
    { key: 'push2', like: 'push', title: 'THE DOUBLE-CLICK', wind: 12, rest: 3, rounds: 1, urge: 10, right: 'deny', wrong: 'approve1',
      lesson: 'A message asking for a click or a code is a reason to stop.' },
    { key: 'down', title: 'NETWORK DOWN', wind: 0, rest: 0, rounds: 1, urge: 26, right: 'stamp', wrong: null,
      lesson: 'When in doubt, report it. Help desk: 505-962-4663.' }
  ];
  var ANSWER_ITEMS = {
    stamp: { label: 'REPORT', shape: 'stamp' }, click: { label: 'CLICK HERE', shape: 'starburst' },
    deny: { label: 'DENY', shape: 'hand' }, approve: { label: 'APPROVE', shape: 'thumb' },
    phone: { label: 'DESK PHONE', shape: 'phone', tag: 'call the number you know' }, giftcard: { label: 'GIFT CARDS', shape: 'card' },
    reply: { label: 'REPLY: is it real?', shape: 'starburst' }, approve1: { label: 'APPROVE just once', shape: 'thumb' }
  };
  function bossTable(b) { return b && b.fight === 2 ? BOSS2 : BOSS1; }
  function likeKey(cfg) { return cfg.like || cfg.key; }
  var TRICKLE2 = ['copy', 'chair', 'copy', 'spoof', 'copy', 'unplug'];

  // DWELL: a sideways arrival on a shelf/jack acts after standing still this long (render3d draws it as a fill ring).
  // 0.4 s was tried in build-2c and failed T6 on two seeds (push/push2 wind-ups ran out), so it stays 0.3 s; the E key acts at once.
  var HOP_TIME = 0.11, DWELL = 0.3;
  // Hitboxes (build-2c). A hazard hits Shiv when their FOOTPRINTS overlap along x on the same lane row:
  //   |h.x - x| < (h.w / 2 - HAZ_INSET) + SHIV_HALF
  // render3d.js draws each hazard model and its footprint at exactly 2 * (h.w / 2 - HAZ_INSET) long and Shiv's card and
  // footprint at 2 * SHIV_HALF wide; tools/hitbox_test.js measures the drawn geometry against this. The sum (h.w/2 + 16) is
  // unchanged from build-2b (was h.w/2 - 4 + 20), so hallway difficulty in x is the same.
  var SHIV_HALF = 28, HAZ_INSET = 12;
  // Row exposure during a vertical hop (fraction f = t / dur): the row he leaves can hit him while f <= HOP_OUT, the row he
  // enters only once the hop has run HOP_GRACE seconds (a short grace at the start of a hop into a lane).
  var HOP_GRACE = 0.1, HOP_OUT = 0.7;
  function hazHalf(h) { return h.w / 2 - HAZ_INSET; }
  var SLIP_ON = false; // buffer-lane shiny slide (CONCEPT 7.1): off after the owner's playtest

  // ---------- path ----------
  var SEG = [], PATH_LEN = 0;
  for (var i = 0; i < PATH.length - 1; i++) {
    var a = PATH[i], b = PATH[i + 1];
    var len = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    SEG.push({ a: a, b: b, d0: PATH_LEN, len: len });
    PATH_LEN += len;
  }
  var INSIDE_D = SEG[4].d0; // fifth path point (620,120)
  function posAt(d) {
    if (d <= 0) return { x: PATH[0][0] + d, y: PATH[0][1], seg: 0 };
    for (var i = 0; i < SEG.length; i++) {
      var s = SEG[i];
      if (d <= s.d0 + s.len || i === SEG.length - 1) {
        var f = Math.min(1, (d - s.d0) / s.len);
        return { x: s.a[0] + (s.b[0] - s.a[0]) * f, y: s.a[1] + (s.b[1] - s.a[1]) * f, seg: i };
      }
    }
  }

  // ---------- rng ----------
  function rand(s) {
    var t = (s.rngState = (s.rngState + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rint(s, n) { return Math.floor(rand(s) * n); }

  function ev(s, type, data) { var e = data || {}; e.type = type; e.t = s.t; s.events.push(e); return e; }

  // ---------- create ----------
  function create(opts) {
    opts = opts || {};
    var s = {
      version: 1, mode: opts.mode === 'shift' ? 'shift' : (opts.mode === 'hall' ? 'hall' : 'coffee'), seed: opts.seed >>> 0 || 1,
      cols: opts.mode === 'hall' ? HALL.WING_COLS : COLS,
      rngState: (opts.seed >>> 0) || 1, relaxed: !!opts.relaxed, tutorial: !!opts.tutorial, tutStep: 0,
      t: 0, tick: 0, lastWave: opts.mode === 'shift' ? 10 : 5,
      wave: 1, phase: 'prewave', calmT: opts.calm != null ? opts.calm : 10, waveT: 0, waveLeaks: 0,
      tickets: 100, uptime: 100, score: 0, scream: 0, screamCd: 0, screamBoostT: 0, freezeT: 0, stickyBoostT: 0,
      nudge: { fired: false, on: false, t: 0 }, // upgrade-guidance: the one-time "grab COFFEE" tip (wave 1 end, once per run)
      freeBuy: false, treatT: 0, paperClock: OD.PAPER_FIRST, odClock: OD.PICK_FIRST, // build-2d OVERDRIVE
      enemies: [], projectiles: [], hazards: [], drifts: [], drops: [], pickups: [], spawnQueue: [],
      towers: [null, null, null, null, null, null, null, null, null],
      shiny: [], laneT: { 1: 0, 2: 1.2, 3: 2.1, 4: 0.4 }, cardT: [0, 0, 0, 0, 0],
      pickupT: { stub: 6, pizza: 45, bell: 30 },
      shiv: { col: 9, row: 5, hop: null, queued: null, route: [], carry: null, stunT: 0, invT: 0, soft: false,
        dwell: 0, acted: true, lastVertical: false, crossFrom: 5, crossClean: true, streak: 0, face: 1,
        bonkT: 0, hitKind: null, bubble: null, lowBark: false },
      boss: null, backman: null, nextId: 1, result: null, over: false, overT: 0, events: [], lastTowerHint: 0,
      stats: { odPresses: 0, overheats: 0, paperJams: 0, jamsCleared: 0, closed: 0, crossings: 0, longestStreak: 0, hits: 0, hitsBy: {}, coffees: 0, replugs: 0, deliveries: 0,
        leaksBy: {}, stunTime: 0, unpluggedTime: 0, revealedByHold: 0, backman: 0, screams: 0, wavesNoLeak: 0,
        bossRounds: {}, bossLost: 0, calledEarly: 0, waveLog: [] }
    };
    for (var c = 0; c < bc(s); c++) s.shiny[c] = 0;
    if (s.mode === 'hall') { s.tutorial = false; s.pickupT = { stub: 4, pizza: 18, bell: 30, spool: 14 }; hallInit(s, opts.level); }
    else { s.towers[NANDO_PAD] = newTower(s, 'goat', 0); s.towers[NANDO_PAD].nando = true; }
    // pre-populate the hallway so it is busy from frame one
    for (var k = 0; k < 600; k++) updateLanes(s, 1 / 30, true);
    s.events = [];
    return s;
  }

  function newTower(s, kind, spent) {
    return { id: s.nextId++, kind: kind, level: 1, spent: spent, cd: 0.3, unplugged: false, replugT: 0, fixT: 0,
      shots: 0, popT: 0, fireT: 9, aim: 0, nando: false, unplugTime: 0, heat: 0, jamT: 0, paper: 0, paperT: 0 };
  }

  // ---------- helpers ----------
  function hallMult(s) {
    if (s.mode === 'hall') return hallSpeed(s.hall.level) * (s.relaxed ? 0.75 : 1);
    var m = Math.min(1.4, 1 + 0.04 * (s.wave - 1));
    if (s.boss && s.boss.active) m += (s.boss.stage === 'round' && s.boss.cfg && s.boss.cfg.key === 'down') ? 0.4 : 0.2;
    if (s.relaxed) m *= 0.75;
    return m;
  }
  function hpMult(w) { return 1 + 0.16 * (w - 1); }
  function streakMult(s) { var k = s.shiv.streak; return k >= 6 ? 3 : (k >= 3 ? 2 : 1); }
  function cellX(col) { return col * CELL + 32; }
  function shivX(s) {
    var sh = s.shiv;
    if (sh.hop) return cellX(sh.hop.fc) + (cellX(sh.hop.tc) - cellX(sh.hop.fc)) * Math.min(1, sh.hop.t / sh.hop.dur);
    return cellX(sh.col);
  }
  function shivRowNow(s) {
    var sh = s.shiv;
    if (sh.hop) return sh.hop.t / sh.hop.dur < 0.5 ? sh.hop.fr : sh.hop.tr;
    return sh.row;
  }
  function padByCol(col) { for (var i = 0; i < PADS.length; i++) if (PADS[i].col === col) return i; return -1; }
  function tyrusPad(s) { for (var i = 0; i < 9; i++) if (s.towers[i] && s.towers[i].kind === 'tyrus') return i; return -1; }
  function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
  function addScream(s, n) { s.scream = Math.min(100, s.scream + n); }
  function addScore(s, n) { s.score = Math.max(0, s.score + n); }
  function bossOn(s) { return !!(s.boss && s.boss.active); }
  function targetable(e) { return e.alive && (e.type !== 'spoof' || e.revealed) && e.d > -10; }

  // ---------- enemies ----------
  function spawnEnemy(s, type, d, opts) {
    var b = ENEMIES[type];
    var hp = b.hp * hpMult(s.wave);
    var e = { id: s.nextId++, type: type, hp: hp, maxHp: hp, speed: b.speed, reward: b.reward, leak: b.leak,
      d: d != null ? d : -30, alive: true, slow: 0, slowT: 0, buffer: false, stunT: 0, holdT: 0, holdCd: 0,
      revealed: type !== 'spoof', shield: type === 'forty', shieldHits: 0, unplugCd: 7, windT: 0, windPad: -1,
      inside: !!(opts && opts.inside), flash: 0, lean: 0, x: 0, y: 0, born: s.t, lastD: 0, stillT: 0,
      wob: rand(s) * 6.28, pitch: rint(s, 3) };
    var p = posAt(e.d); e.x = p.x; e.y = p.y;
    s.enemies.push(e);
    ev(s, 'spawn', { id: e.id, kind: type, x: e.x, y: e.y, inside: e.inside });
    return e;
  }

  function countAlive(s, type) { var n = 0; for (var i = 0; i < s.enemies.length; i++) if (s.enemies[i].alive && s.enemies[i].type === type) n++; return n; }

  function damage(s, e, amt, src) {
    if (!e.alive) return;
    if (e.buffer) amt *= 1.15;
    e.hp -= amt; e.flash = 2 / 60 * 2; e.lean = 0.1;
    if (e.hp <= 0) closeEnemy(s, e, src);
  }

  function closeEnemy(s, e, src) {
    if (!e.alive) return;
    e.alive = false;
    s.tickets += e.reward; addScore(s, e.reward * 10); s.stats.closed++; addScream(s, 2);
    ev(s, 'closed', { id: e.id, kind: e.type, x: e.x, y: e.y, reward: e.reward, big: e.reward >= 18, src: src || '' });
    if (e.type === 'replyall') {
      ev(s, 'bark', { key: 'kris_replyall' });
      for (var k = 0; k < 3; k++) spawnEnemy(s, 'mini', e.d + 12 + k * 16);
    } else if (rand(s) < 0.2 && e.type !== 'phish' && e.type !== 'mini') ev(s, 'bark', { key: 'kris_closed' });
  }

  function stunEnemy(e, t) {
    e.stunT = Math.max(e.stunT, t);
    if (e.windT > 0) { e.windT = 0; e.windPad = -1; e.unplugCd = 7; }
  }

  function updateEnemies(s, dt) {
    var tp = tyrusPad(s), tyr = tp >= 0 ? s.towers[tp] : null;
    for (var i = 0; i < s.enemies.length; i++) {
      var e = s.enemies[i];
      if (!e.alive) continue;
      if (e.flash > 0) e.flash -= dt;
      if (e.lean > 0) e.lean -= dt;
      if (e.holdCd > 0) e.holdCd -= dt;
      if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) { e.slow = 0; e.buffer = false; } }
      var moving = true;
      if (e.stunT > 0) { e.stunT -= dt; moving = false; }
      if (e.holdT > 0) { e.holdT -= dt; moving = false; }
      if (moving) {
        var sp = e.speed * (1 - e.slow);
        if (s.stickyBoostT > 0) sp *= 1.5;
        e.d += sp * dt;
      }
      var p = posAt(e.d); e.x = p.x; e.y = p.y; e.seg = p.seg;
      if (e.type === 'spoof' && !e.revealed && dist(e.x, e.y, CORE.x, CORE.y) < 90) reveal(s, e, 'core');
      // Unplugger (5)
      if (e.type === 'unplug' && e.d > 0) {
        if (e.windT > 0) {
          e.windT -= dt;
          var tw = s.towers[e.windPad];
          if (!tw || tw.unplugged) { e.windT = 0; e.windPad = -1; e.unplugCd = 7; }
          else if (e.windT <= 0) {
            tw.unplugged = true; tw.fixT = 0; tw.replugT = 0;
            s.stats.unplugs = (s.stats.unplugs || 0) + 1;
            ev(s, 'unplug', { pad: e.windPad, x: PADS[e.windPad].x, y: PADS[e.windPad].y });
            ev(s, 'bark', { key: 'kris_unplug' });
            e.windPad = -1; e.unplugCd = 7;
          }
        } else if (moving) {
          e.unplugCd -= dt;
          if (e.unplugCd <= 0) {
            var best = -1, bd = 150;
            for (var k = 0; k < 9; k++) {
              var t2 = s.towers[k];
              if (!t2 || t2.unplugged || t2.kind === 'tyrus') continue;
              var dd = dist(e.x, e.y, PADS[k].x, PADS[k].y);
              if (dd <= bd) { bd = dd; best = k; }
            }
            if (best >= 0) { e.windT = 2; e.windPad = best; ev(s, 'windup', { pad: best, x: PADS[best].x, y: PADS[best].y }); }
            else e.unplugCd = 1;
          }
        }
      }
      // leak
      if (e.d >= PATH_LEN) {
        if (tyr && tyr.level >= 3 && !tyr.unplugged && !s.turnUsed) {
          s.turnUsed = true; e.d = 0; ev(s, 'turnaround', { x: e.x, y: e.y });
          ev(s, 'caption', { text: '[tape press]' });
          continue;
        }
        e.alive = false;
        s.uptime = Math.max(0, s.uptime - e.leak); s.waveLeaks++;
        s.stats.leaksBy[e.type] = (s.stats.leaksBy[e.type] || 0) + e.leak;
        ev(s, 'leak', { kind: e.type, amount: e.leak, uptime: s.uptime });
        if (s.uptime < 30 && !s.shiv.lowBark) { s.shiv.lowBark = true; ev(s, 'bark', { key: 'shiv_losing' }); }
      }
      // stuck detector bookkeeping (used by tools/sim.js)
      if (Math.abs(e.d - e.lastD) > 0.01) { e.lastD = e.d; e.stillT = 0; } else e.stillT += dt;
    }
    // compact
    var out = [];
    for (var j = 0; j < s.enemies.length; j++) if (s.enemies[j].alive) out.push(s.enemies[j]);
    s.enemies = out;
  }

  function reveal(s, e, by) {
    if (e.type !== 'spoof' || e.revealed) return;
    e.revealed = true;
    if (by === 'hold') s.stats.revealedByHold++;
    ev(s, 'reveal', { id: e.id, x: e.x, y: e.y, by: by });
  }

  // ---------- towers ----------
  // ---------- OVERDRIVE (build-2d) ----------
  // Stand on a tower's jack (row 0) and mash Space / E / tap Shiv: each press adds heat; while heat > 0 the tower fires
  // up to MULT x faster (full at heat FULL). Past MAX it JAMS for JAM_T s (Tyrus's bench nearby clears it 3x faster, an
  // aisle coffee clears it at once). Paper jams: every PAPER_MIN-MAX s of a wave (from wave 2) one random tower jams on
  // its own and fires nothing until PAPER_PRESSES presses on its jack clear it (or PAPER_AUTO s pass).
  var OD = { PER: 9, DECAY: 30, MAX: 100, FULL: 50, MULT: 3, JAM_T: 4, PAPER_PRESSES: 8, PAPER_FIRST: 30, PAPER_MIN: 22,
    PAPER_MAX: 36, PAPER_AUTO: 15, PICK_FIRST: 12, PICK_EVERY: 14, PICK_LIFE: 10, TREAT_T: 8, PICKS: ['brew', 'stack', 'treat'] };
  var OD_OFF = false; // tools/sim.js guard: OVERDRIVE presses do nothing when true
  function canOverdrive(t) { return !!t && t.kind !== 'tyrus' && !t.unplugged && !(t.darkT > 0); }
  function onJack(s) {
    var sh = s.shiv;
    if (s.mode === 'hall' || sh.hop || sh.row !== 0) return -1;
    var pi = padByCol(sh.col);
    return pi >= 0 && canOverdrive(s.towers[pi]) ? pi : -1;
  }
  function overdrive(s) {
    var sh = s.shiv;
    if (s.over || sh.stunT > 0) return false;
    var pi = onJack(s); if (pi < 0) return false;
    var t = s.towers[pi], P = PADS[pi];
    s.stats.odPresses++;
    if (t.paper > 0) {
      t.paper--;
      if (t.paper <= 0) { t.paper = 0; t.paperT = 0; s.stats.jamsCleared++; addScore(s, 50); ev(s, 'unjam', { pad: pi, x: P.x, y: P.y, by: 'shiv' }); }
      else ev(s, 'jamPress', { pad: pi, x: P.x, y: P.y, left: t.paper });
      return true;
    }
    if (t.jamT > 0) { ev(s, 'jamPress', { pad: pi, x: P.x, y: P.y, left: -1 }); return true; }
    if (OD_OFF) return true;
    t.heat += OD.PER;
    if (t.heat > OD.MAX) { t.heat = 0; t.jamT = OD.JAM_T; s.stats.overheats++; ev(s, 'overheat', { pad: pi, x: P.x, y: P.y }); }
    else ev(s, 'odPress', { pad: pi, x: P.x, y: P.y, heat: t.heat });
    return true;
  }
  function tyrusNear(s, i) {
    var tp = tyrusPad(s); if (tp < 0 || tp === i || s.towers[tp].unplugged) return false;
    return dist(PADS[i].x, PADS[i].y, PADS[tp].x, PADS[tp].y) <= TOWERS.tyrus.lv[s.towers[tp].level - 1].range;
  }
  function paperJams(s, dt) {
    if (s.phase === 'prewave' || s.wave < 2 || bossOn(s)) return;
    s.paperClock -= dt;
    if (s.paperClock > 0) return;
    s.paperClock = OD.PAPER_MIN + rand(s) * (OD.PAPER_MAX - OD.PAPER_MIN);
    var cand = [];
    for (var k = 0; k < 9; k++) { var tk = s.towers[k]; if (canOverdrive(tk) && !(tk.jamT > 0) && !(tk.paper > 0)) cand.push(k); }
    if (cand.length < 2) return;
    var pj = cand[rint(s, cand.length)];
    s.towers[pj].paper = OD.PAPER_PRESSES; s.towers[pj].paperT = 0; s.towers[pj].heat = 0; s.stats.paperJams++;
    ev(s, 'paperjam', { pad: pj, x: PADS[pj].x, y: PADS[pj].y });
    ev(s, 'caption', { text: 'PAPER JAM! Run to its jack and mash to clear it.' });
  }
  function placeAisle(s, kind) {
    var col = 1 + rint(s, COLS - 2);
    for (var i = 0; i < s.pickups.length; i++) if (s.pickups[i].row === 0) return;
    if (s.shiv.row === 0 && s.shiv.col === col) return;
    s.pickups.push({ kind: kind, col: col, row: 0, t: OD.PICK_LIFE });
    ev(s, 'pickupSpawn', { kind: kind, x: cellX(col), y: ROW_Y[0] });
  }
  function aisleCollect(s, pk) {
    var label;
    if (pk.kind === 'brew') {
      s.freeBuy = true; label = 'COFFEE: NEXT BUY FREE';
      for (var k = 0; k < 9; k++) if (s.towers[k] && s.towers[k].jamT > 0) { s.towers[k].jamT = 0; ev(s, 'unjam', { pad: k, x: PADS[k].x, y: PADS[k].y, by: 'coffee' }); }
    } else if (pk.kind === 'stack') { s.tickets += 20; label = '+20 TICKETS'; }
    else { s.treatT = OD.TREAT_T; label = 'GOAT TREAT: GOATNANDO x2'; }
    ev(s, 'pickup', { kind: pk.kind, x: cellX(pk.col), y: ROW_Y[pk.row], label: label });
  }

  function towerRateMult(s, i) {
    var m = 1, tw = s.towers[i];
    if (tw && tw.heat > 0) m *= 1 + (OD.MULT - 1) * Math.min(1, tw.heat / OD.FULL);
    if (tw && tw.nando && s.treatT > 0) m *= 2;
    var tp = tyrusPad(s);
    if (tp >= 0 && tp !== i && !s.towers[tp].unplugged) {
      var ty = s.towers[tp], L = TOWERS.tyrus.lv[ty.level - 1];
      if (dist(PADS[i].x, PADS[i].y, PADS[tp].x, PADS[tp].y) <= 130 || ty.level >= 3) m += L.boost;
    }
    if (s.screamBoostT > 0) m *= 2;
    if (s.boss && s.boss.active && s.boss.stage === 'round' && s.boss.cfg.key === 'down') m *= 0.7;
    return m;
  }

  function pickTarget(s, x, y, range, filter) {
    var best = null;
    for (var i = 0; i < s.enemies.length; i++) {
      var e = s.enemies[i];
      if (!targetable(e) || e.d < 0) continue;
      if (filter && !filter(e)) continue;
      if (dist(x, y, e.x, e.y - 24) > range) continue;
      if (!best || e.d > best.d) best = e;
    }
    return best;
  }

  function updateTowers(s, dt) {
    paperJams(s, dt);
    var tp = tyrusPad(s);
    for (var i = 0; i < 9; i++) {
      var t = s.towers[i];
      if (!t) continue;
      if (t.popT < 1) t.popT += dt;
      t.fireT += dt;
      if (t.heat > 0) t.heat = Math.max(0, t.heat - OD.DECAY * dt);
      var P = PADS[i];
      if (t.darkT > 0) { t.darkT -= dt; if (t.darkT <= 0) { t.darkT = 0; ev(s, 'plugin', { pad: i, x: P.x, y: P.y, undark: true }); } continue; }
      if (t.unplugged) {
        s.stats.unpluggedTime += dt; t.unplugTime += dt;
        if (t.replugT > 0) {
          t.replugT -= dt;
          if (t.replugT <= 0) { t.unplugged = false; t.replugT = 0; ev(s, 'plugin', { pad: i, x: P.x, y: P.y, replug: true }); }
        } else if (tp >= 0 && !s.towers[tp].unplugged) {
          var ty = s.towers[tp], TL = TOWERS.tyrus.lv[ty.level - 1];
          if (dist(P.x, P.y, PADS[tp].x, PADS[tp].y) <= TL.range) {
            t.fixT += dt;
            if (t.fixT >= TL.replug) {
              t.unplugged = false; t.fixT = 0; s.stats.replugs++;
              ev(s, 'plugin', { pad: i, x: P.x, y: P.y, tyrus: true, from: tp });
              ev(s, 'caption', { text: '[tape press]', sfx: 'tyrus_tape' });
            }
          }
        }
        continue;
      }
      if (t.jamT > 0) { // overheated: smoking for JAM_T s
        t.jamT -= dt * (tyrusNear(s, i) ? 3 : 1);
        if (t.jamT <= 0) { t.jamT = 0; ev(s, 'unjam', { pad: i, x: P.x, y: P.y, by: 'cool' }); }
        continue;
      }
      if (t.paper > 0) { // paper jam: fires nothing until cleared
        t.paperT += dt;
        if (t.paperT >= OD.PAPER_AUTO) { t.paper = 0; t.paperT = 0; ev(s, 'unjam', { pad: i, x: P.x, y: P.y, by: 'auto' }); }
        continue;
      }
      var L = TOWERS[t.kind].lv[t.level - 1];
      if (t.kind === 'tyrus') {
        if (L.regen > 0) {
          t.regenT = (t.regenT || 0) + dt;
          if (t.regenT >= L.regen) { t.regenT = 0; if (s.uptime < 100 && s.uptime > 0) { s.uptime = Math.min(100, s.uptime + 1); ev(s, 'regen', {}); } }
        }
        continue;
      }
      if (t.kind === 'holdline') {
        for (var r = 0; r < s.enemies.length; r++) {
          var re = s.enemies[r];
          if (re.alive && re.type === 'spoof' && !re.revealed && dist(P.x, P.y, re.x, re.y - 24) <= L.range) reveal(s, re, 'hold');
        }
      }
      t.cd -= dt * towerRateMult(s, i);
      if (t.cd > 0) continue;
      if (t.kind === 'goat') {
        var tg = pickTarget(s, P.x, P.y - 20, L.range);
        if (!tg) { t.cd = 0; continue; }
        t.cd = L.rate; t.shots++; t.fireT = 0; t.aim = tg.x < P.x ? -1 : 1;
        if (t.level >= 3 && t.shots % 6 === 0) {
          // bite (4.1 level 3)
          var dmg = L.dmg * 2;
          if (tg.shield) { tg.shield = false; ev(s, 'shieldOff', { id: tg.id, x: tg.x, y: tg.y }); }
          if (tg.windT > 0) { tg.windT = 0; tg.windPad = -1; tg.unplugCd = 7; }
          ev(s, 'bite', { pad: i, x: tg.x, y: tg.y, nando: t.nando });
          damage(s, tg, dmg, 'bite');
        } else {
          s.projectiles.push({ kind: 'spit', x: P.x + t.aim * 18, y: P.y - 40, tid: tg.id, tx: tg.x, ty: tg.y - 30,
            speed: TOWERS.goat.proj, dmg: L.dmg, level: t.level, pad: i, age: 0 });
          ev(s, 'fire', { kind: 'goat', pad: i, nando: t.nando });
        }
      } else if (t.kind === 'beacon') {
        var any = false;
        for (var b = 0; b < s.enemies.length; b++) {
          var be = s.enemies[b];
          if (!targetable(be) || be.d < 0) continue;
          if (dist(P.x, P.y, be.x, be.y - 24) > L.range) continue;
          any = true;
          var sl = be.type === 'chair' ? L.slow / 2 : L.slow;
          if (sl >= be.slow || be.slowT <= 0) { be.slow = sl; be.slowT = L.slowT; be.buffer = t.level >= 3; }
          damage(s, be, be.shield ? L.dmg / 2 : L.dmg, 'beacon');
        }
        if (!any) { t.cd = 0; continue; }
        t.cd = L.rate; t.fireT = 0;
        ev(s, 'pulse', { pad: i, x: P.x, y: P.y - 50, r: L.range });
      } else if (t.kind === 'shredder') {
        var ts = pickTarget(s, P.x, P.y - 20, L.range);
        if (!ts) { t.cd = 0; continue; }
        t.cd = L.rate; t.fireT = 0;
        s.projectiles.push({ kind: 'confetti', x: P.x, y: P.y - 46, sx: P.x, sy: P.y - 46, tid: ts.id, tx: ts.x, ty: ts.y - 20,
          speed: TOWERS.shredder.proj, dmg: L.dmg, splash: L.splash, level: t.level, pad: i, age: 0 });
        ev(s, 'fire', { kind: 'shredder', pad: i });
      } else if (t.kind === 'lock') {
        var tl = pickTarget(s, P.x, P.y - 20, L.range);
        if (!tl) { t.cd = 0; continue; }
        t.cd = L.rate; t.fireT = 0;
        s.projectiles.push({ kind: 'code', x: P.x, y: P.y - 60, tid: tl.id, tx: tl.x, ty: tl.y - 30,
          speed: TOWERS.lock.proj, dmg: L.dmg, level: t.level, pad: i, age: 0 });
        ev(s, 'fire', { kind: 'lock', pad: i });
      } else if (t.kind === 'holdline') {
        var cands = [];
        for (var h = 0; h < s.enemies.length; h++) {
          var he = s.enemies[h];
          if (!targetable(he) || he.d < 0 || he.holdCd > 0 || he.holdT > 0) continue;
          if (dist(P.x, P.y, he.x, he.y - 24) <= L.range) cands.push(he);
        }
        if (!cands.length) { t.cd = 0; continue; }
        cands.sort(function (a, b2) { return b2.hp - a.hp || b2.d - a.d; });
        for (var n = 0; n < Math.min(L.n, cands.length); n++) {
          var ce = cands[n];
          ce.holdT = L.hold; ce.holdCd = L.hold + 4; stunEnemy(ce, 0);
          ev(s, 'hold', { pad: i, id: ce.id, x: ce.x, y: ce.y });
          damage(s, ce, L.dmg, 'hold');
        }
        if (rand(s) < 1 / 3) ev(s, 'bark', { key: 'hold_please' });
        t.cd = L.rate; t.fireT = 0;
      }
    }
  }

  function findEnemy(s, id) { for (var i = 0; i < s.enemies.length; i++) if (s.enemies[i].id === id) return s.enemies[i]; return null; }

  function updateProjectiles(s, dt) {
    var out = [];
    for (var i = 0; i < s.projectiles.length; i++) {
      var p = s.projectiles[i];
      p.age += dt;
      var tg = findEnemy(s, p.tid);
      if (tg && tg.alive) { p.tx = tg.x; p.ty = tg.y - 26; }
      var dx = p.tx - p.x, dy = p.ty - p.y, d = Math.sqrt(dx * dx + dy * dy), step = p.speed * dt;
      if (d <= step + 4 || p.age > 3) {
        impact(s, p, tg && tg.alive ? tg : null);
        continue;
      }
      p.x += dx / d * step; p.y += dy / d * step;
      out.push(p);
    }
    s.projectiles = out;
  }

  function impact(s, p, tg) {
    if (p.kind === 'spit') {
      if (tg) damage(s, tg, tg.shield ? p.dmg / 2 : p.dmg, 'spit');
      ev(s, 'spitHit', { x: p.tx, y: p.ty });
    } else if (p.kind === 'code') {
      if (tg) {
        var m = (p.level >= 3 && (tg.inside || (tg.type === 'spoof' && tg.revealed))) ? 2 : 1;
        damage(s, tg, p.dmg * m, 'lock');
      }
      ev(s, 'lockHit', { x: p.tx, y: p.ty });
    } else if (p.kind === 'confetti') {
      for (var i = 0; i < s.enemies.length; i++) {
        var e = s.enemies[i];
        if (!e.alive || e.d < 0) continue;
        if (dist(p.tx, p.ty, e.x, e.y - 26) > p.splash) continue;
        if (e.type === 'spoof' && !e.revealed) reveal(s, e, 'splash');
        if (e.shield) { e.shieldHits++; if (e.shieldHits >= 3) { e.shield = false; ev(s, 'shieldOff', { id: e.id, x: e.x, y: e.y }); } }
        damage(s, e, p.dmg, 'shredder');
      }
      if (p.level >= 3) s.drifts.push({ x: p.tx, y: p.ty + 20, r: 40, t: 2 });
      ev(s, 'splash', { x: p.tx, y: p.ty, r: p.splash });
    }
  }

  function updateDrifts(s, dt) {
    var out = [];
    for (var i = 0; i < s.drifts.length; i++) {
      var d = s.drifts[i]; d.t -= dt;
      for (var k = 0; k < s.enemies.length; k++) {
        var e = s.enemies[k];
        if (e.alive && e.d >= 0 && dist(d.x, d.y, e.x, e.y) <= d.r + 10) damage(s, e, 8 * dt, 'drift');
      }
      if (d.t > 0) out.push(d);
    }
    s.drifts = out;
  }

  // ---------- hallway ----------
  function spawnHazard(s, lane, kind, dir, speed, w) {
    var L = LANES[lane];
    var x = dir > 0 ? -w / 2 - 10 : bw(s) + w / 2 + 10; // HALL PASS: the far end of the wing
    var hz = { id: s.nextId++, lane: lane, kind: kind, x: x, y: L.y, w: w, dir: dir, speed: speed,
      variant: rint(s, 3), text: kind === 'question' ? QUESTIONS[rint(s, QUESTIONS.length)] : null, age: 0 };
    s.hazards.push(hz);
    return hz;
  }

  function updateLanes(s, dt, quiet) {
    var frozen = s.freezeT > 0;
    var mult = hallMult(s);
    if (!frozen && s.mode === 'hall') hallSpawn(s, dt);
    else if (!frozen) {
      for (var lane = 1; lane <= 4; lane++) {
        s.laneT[lane] -= dt;
        if (s.laneT[lane] <= 0) {
          var L = LANES[lane];
          spawnHazard(s, lane, L.kind, L.dir, L.speed, L.w);
          s.laneT[lane] = L.every * (0.9 + 0.2 * rand(s));
        }
      }
      // boss notification cards (7.2): one per lane every 2 s, alternating direction by lane
      var b = s.boss;
      if (b && b.active && b.stage === 'round' && (likeKey(b.cfg) === 'push' || b.cfg.key === 'down')) {
        for (var ln = 1; ln <= 4; ln++) {
          s.cardT[ln] -= dt;
          if (s.cardT[ln] <= 0) { spawnHazard(s, ln, 'card', ln % 2 ? 1 : -1, 230, 64); s.cardT[ln] = 2; }
        }
      }
    }
    var out = [];
    for (var i = 0; i < s.hazards.length; i++) {
      var h = s.hazards[i];
      h.age += dt;
      if (h.kind === 'adan') {
        if (!frozen) {
          var gx = h.goal != null ? h.goal : W - 96, dx = gx - h.x;
          h.dir = dx > 0 ? 1 : -1;
          h.x += Math.max(-Math.abs(dx), Math.min(Math.abs(dx), h.dir * h.speed * dt * (h.goal != null ? h.rush || 1 : 1)));
        }
      } else if (!frozen) h.x += h.dir * h.speed * mult * dt;
      if (h.kind === 'buffer') {
        var c = Math.floor(h.x / CELL);
        if (c >= 0 && c < bc(s)) s.shiny[c] = 3;
      }
      if (h.x > -260 && h.x < bw(s) + 260 && !h.dead) out.push(h);
    }
    s.hazards = out;
    for (var k = 0; k < COLS; k++) if (s.shiny[k] > 0) s.shiny[k] -= dt;
    if (frozen) s.freezeT -= dt;
  }

  // Would a Shiv standing at x in this row be hit at any time in [t0, t1]? (bot helper; linear prediction)
  // visibleOnly (HALL PASS "human" bot): no knowledge of spawn timers beyond the HALL.TELEGRAPH chevron at the board edge
  function rowSafe(s, row, x, t0, t1, visibleOnly) {
    var lane = ROW_LANE[row];
    if (!lane) return true;
    var mult = hallMult(s);
    for (var i = 0; i < s.hazards.length; i++) {
      var h = s.hazards[i];
      if (h.lane !== lane) continue;
      var v = h.dir * h.speed * mult;
      for (var t = t0; t <= t1 + 1e-6; t += 0.04) {
        var tt = Math.max(0, t - Math.max(0, s.freezeT));
        var hx = h.x + v * tt;
        if (h.kind === 'adan') { var ag = h.goal != null ? h.goal : W - 96, ad = ag - h.x, am = h.speed * (h.rush || 1) * tt; hx = h.x + Math.max(-am, Math.min(am, ad)); }
        if (Math.abs(hx - x) < hazHalf(h) + SHIV_HALF + 6) return false;
      }
    }
    // incoming spawns from the edge
    var L = LANES[lane];
    // a person sees the edge telegraph (render: the "!" chevron) for HALL.TELEGRAPH s before a spawn, nothing earlier
    if (visibleOnly && (s.mode !== 'hall' || (s.laneT[lane] > HALL.TELEGRAPH && !(s.hall.adanLevel && lane === 3 && s.hall.rushT <= HALL.TELEGRAPH)))) return true;
    if (s.mode === 'hall') {
      var ks = hallLaneKinds(s, lane), HL = HALL.LANE[lane]; L = null;
      if (ks.length) { L = { dir: HL.dir, speed: HL.speed, w: 0 }; for (var q = 0; q < ks.length; q++) L.w = Math.max(L.w, ks[q].w); }
      var H = s.hall;
      if (H.adanLevel && lane === 3 && H.rushT < t1) {
        var fl = H.rushN % 2 === 0, ax0 = fl ? -60 : bw(s) + 60, av = (fl ? 1 : -1) * hallRush(H.level);
        for (var t3 = Math.max(t0, H.rushT); t3 <= t1 + 1e-6; t3 += 0.04) if (Math.abs(ax0 + av * (t3 - H.rushT) - x) < 20 + SHIV_HALF + 6) return false;
      }
    }
    if (L && s.laneT[lane] < t1) {
      var sx = L.dir > 0 ? -L.w / 2 - 10 : bw(s) + L.w / 2 + 10, vv = L.dir * L.speed * mult;
      for (var t2 = Math.max(t0, s.laneT[lane]); t2 <= t1 + 1e-6; t2 += 0.04) {
        if (Math.abs(sx + vv * (t2 - s.laneT[lane]) - x) < L.w / 2 + 22) return false;
      }
    }
    return true;
  }

  function hitShiv(s, h, at) {
    var sh = s.shiv;
    var soft = h.kind === 'question' || h.kind === 'card' || !!h.soft;
    var c = at ? at.col : (sh.hop ? (sh.hop.t / sh.hop.dur < 0.5 ? sh.hop.fc : sh.hop.tc) : sh.col);
    var r = at ? at.row : shivRowNow(s);
    sh.hop = null; sh.queued = null; sh.route = [];
    sh.col = c; sh.row = r;
    s.stats.hits++; s.stats.hitsBy[h.kind] = (s.stats.hitsBy[h.kind] || 0) + 1;
    sh.crossClean = false;
    if (sh.streak > 0) ev(s, 'streakLost', {});
    sh.streak = 0;
    if (soft) {
      var st = h.kind === 'card' ? 0.6 : (s.relaxed ? 0.8 : 1.2);
      sh.stunT = st; sh.invT = st + 0.6; sh.soft = true; sh.hitKind = h.kind;
      sh.bubble = h.text || 'Approve sign-in?';
      s.stats.stunTime += st;
      if (s.mode === 'hall') { sh.stunT = sh.invT - 0.6 > 0.9 ? 0.9 : sh.stunT; hallOnHit(s, true); }
      ev(s, 'shivSoftHit', { kind: h.kind, x: cellX(c), y: ROW_Y[r], text: sh.bubble });
      if (h.kind === 'question') ev(s, 'bark', { key: 'shiv_question' });
      return;
    }
    var stn = s.relaxed ? 0.6 : 0.9;
    sh.stunT = stn; sh.invT = stn + 1.0; sh.soft = false; sh.hitKind = h.kind; sh.bubble = null;
    s.stats.stunTime += stn;
    if (sh.carry) {
      s.drops.push({ carry: sh.carry, col: c, row: r, t: 6 });
      ev(s, 'drop', { x: cellX(c), y: ROW_Y[r], item: sh.carry.item });
      sh.carry = null;
    }
    ev(s, 'shivHit', { kind: h.kind, x: cellX(c), y: ROW_Y[r] });
    ev(s, 'bark', { key: h.kind === 'adan' ? 'adan_sorry' : 'shiv_hit' });
    sh.row = Math.min(5, r + 1);
    sh.knockFrom = r;
    if (s.mode === 'hall') hallOnHit(s, false);
  }

  function checkCollisions(s) {
    var sh = s.shiv;
    if (sh.invT > 0 || sh.stunT > 0) return;
    var x = shivX(s), rows = exposedRows(s);
    for (var k = 0; k < rows.length; k++) {
      var lane = ROW_LANE[rows[k].row];
      if (!lane) continue;
      for (var i = 0; i < s.hazards.length; i++) {
        var h = s.hazards[i];
        if (h.lane !== lane) continue;
        if (Math.abs(h.x - x) < hazHalf(h) + SHIV_HALF) { hitShiv(s, h, rows[k]); return; }
      }
    }
  }
  // the rows (with the column he counts as standing in) where a hazard can hit Shiv right now
  function exposedRows(s) {
    var sh = s.shiv, hp = sh.hop;
    if (!hp) return [{ row: sh.row, col: sh.col }];
    if (hp.zip) return []; // the cable zip: nothing on the lanes can touch him
    if (hp.fr === hp.tr) return [{ row: hp.tr, col: hp.t / hp.dur < 0.5 ? hp.fc : hp.tc }];
    var out = [];
    if (hp.t / hp.dur <= HOP_OUT) out.push({ row: hp.fr, col: hp.fc });
    if (hp.t >= HOP_GRACE) out.push({ row: hp.tr, col: hp.tc });
    return out;
  }
  // E / Enter-free action key, or a click/tap on Shiv's own square: buy, put back or plug in now (no dwell)
  function actNow(s, mode) {
    var sh = s.shiv;
    if (s.mode === 'hall') return !s.over && hallAct(s, mode) !== false;
    if (s.over || sh.hop || sh.stunT > 0 || (sh.row !== 0 && sh.row !== 5)) return false;
    sh.acted = true; sh.dwell = DWELL;
    act(s, false, true); // a put-back for a refund still needs a hop down onto the shelf, so a double press never refunds
    return true;
  }

  // ---------- Shiv movement & actions ----------
  function queueHop(s, dc, dr) {
    var sh = s.shiv;
    if (s.over) return;
    sh.route = [];
    if (sh.hop || sh.stunT > 0) { sh.queued = [dc, dr]; return; }
    startHop(s, dc, dr);
  }

  function setRoute(s, col, row) {
    var sh = s.shiv;
    if (s.over) return;
    col = Math.max(0, Math.min(bc(s) - 1, col)); row = Math.max(0, Math.min(5, row));
    var c = sh.hop ? sh.hop.tc : sh.col, r = sh.hop ? sh.hop.tr : sh.row;
    var steps = [];
    var safe = (r === 0 || r === 5);
    function lat() { while (c !== col) { var d = col > c ? 1 : -1; steps.push([d, 0]); c += d; } }
    function vert() { while (r !== row) { var d = row > r ? 1 : -1; steps.push([0, d]); r += d; } }
    if (safe) { lat(); vert(); } else { vert(); lat(); }
    sh.route = steps; sh.queued = null;
    if (!sh.hop && sh.stunT <= 0 && steps.length) { var st = sh.route.shift(); startHop(s, st[0], st[1]); }
  }

  function startHop(s, dc, dr, slide) {
    var sh = s.shiv;
    var tc = sh.col + dc, tr = sh.row + dr;
    if (tc < 0 || tc >= bc(s) || tr < 0 || tr > 5) { ev(s, 'edge', {}); return false; }
    if (dc) sh.face = dc;
    sh.hop = { fc: sh.col, fr: sh.row, tc: tc, tr: tr, t: 0, dur: slide ? 0.2 : HOP_TIME, slide: !!slide, vertical: dr !== 0 };
    if (!slide) ev(s, 'hop', { carry: !!sh.carry, x: cellX(sh.col), y: ROW_Y[sh.row] });
    return true;
  }

  function updateShiv(s, dt) {
    var sh = s.shiv;
    if (sh.bonkT > 0) sh.bonkT -= dt;
    if (sh.invT > 0) sh.invT -= dt;
    if (sh.stunT > 0) { sh.stunT -= dt; if (sh.stunT <= 0) { sh.bubble = null; sh.knockFrom = null; } return; }
    if (sh.hop) {
      sh.hop.t += dt;
      if (sh.hop.t >= sh.hop.dur) {
        var hop = sh.hop;
        sh.col = hop.tc; sh.row = hop.tr; sh.hop = null;
        if (hop.zip) ev(s, 'zipLand', { x: cellX(sh.col), y: ROW_Y[sh.row] });
        arrive(s, hop.vertical, hop.slide);
      }
      return;
    }
    if (sh.queued) { var q = sh.queued; sh.queued = null; startHop(s, q[0], q[1]); return; }
    if (sh.route.length) { var st = sh.route.shift(); startHop(s, st[0], st[1]); return; }
    // dwell: lateral arrivals act after standing still 0.3 s
    if (!sh.acted && (sh.row === 0 || sh.row === 5)) {
      sh.dwell += dt;
      if (sh.dwell >= DWELL) { sh.acted = true; act(s, false); }
    }
  }

  function arrive(s, vertical, slid) {
    var sh = s.shiv;
    sh.dwell = 0; sh.acted = false;
    var c = sh.col, r = sh.row;
    ev(s, 'land', { x: cellX(c), y: ROW_Y[r], carry: !!sh.carry });
    // dropped items
    for (var i = 0; i < s.drops.length; i++) {
      var d = s.drops[i];
      if (d.col === c && d.row === r && !sh.carry) {
        sh.carry = d.carry; s.drops.splice(i, 1); ev(s, 'regrab', { x: cellX(c), y: ROW_Y[r] }); break;
      }
    }
    // pickups
    for (var p = 0; p < s.pickups.length; p++) {
      var pk = s.pickups[p];
      if (pk.col === c && pk.row === r) { collectPickup(s, pk); s.pickups.splice(p, 1); break; }
    }
    // HALL PASS: the NEXT WING doors (exit lock: open only after the wing's last ticket)
    if (s.mode === 'hall' && s.hall.exitOpen && c === bc(s) - 1 && (r === 0 || r === 5)) hallWingExit(s);
    // sticky note
    var b = s.boss;
    if (b && b.note && !b.note.caught && b.note.row === r && Math.abs(b.note.x - cellX(c)) < 46 && !sh.carry) catchNote(s);
    if (b && b.usb && b.usb.row === r && b.usb.col === c && !sh.carry) catchUsb(s);
    // crossing streak (7.3)
    if (r === 0 || r === 5) {
      if (sh.crossFrom !== r) {
        if (s.mode === 'hall') hallCrossed(s, r);
        if (sh.crossClean) {
          sh.streak++; s.stats.crossings++;
          s.stats.longestStreak = Math.max(s.stats.longestStreak, sh.streak);
          ev(s, 'streak', { n: sh.streak, x: cellX(c), y: ROW_Y[r] });
          if (sh.streak === 6) ev(s, 'bark', { key: 'shiv_streak' });
        } else s.stats.crossings++;
      }
      sh.crossFrom = r; sh.crossClean = true;
    }
    // shiny strip (7.1 lane 3)
    // Owner playtest 2026-12-10: the slide read as a bug ("moves to the right ... randomly moves in the wrong
    // direction and I die", "seems to be on the buff lane"). Disabled; the buffer is plain traffic now.
    if (SLIP_ON && r === LANE_ROW[3] && !slid && s.shiny[c] > 0) {
      var nc = Math.max(0, Math.min(COLS - 1, c + 2 * LANES[3].dir));
      if (nc !== c) { ev(s, 'slip', { x: cellX(c), y: ROW_Y[r] }); startHop(s, nc - c, 0, true); sh.acted = true; return; }
    }
    if (r === 0) {
      // re-plug happens on any arrival (3.3)
      var pi = padByCol(c);
      if (pi >= 0 && s.towers[pi] && s.towers[pi].unplugged && s.towers[pi].replugT <= 0) {
        s.towers[pi].replugT = 0.4; s.stats.replugs++;
        delivered(s, false);
        ev(s, 'bark', { key: 'shiv_replug' });
        ev(s, 'replugStart', { pad: pi });
      }
    }
    if (vertical) { sh.acted = true; act(s, true); }
    else if (r !== 0 && r !== 5) sh.acted = true;
  }

  function act(s, vertical, explicit) {
    if (s.mode === 'hall') { if (explicit) hallAct(s); return; }
    var sh = s.shiv, c = sh.col, r = sh.row;
    if (r === 5) {
      var si = Math.floor(c / 2), shelf = SHELVES[si];
      if (!sh.carry) buy(s, si);
      else if (sh.carry.item === 'usb') { if (shelf.item === 'answer' && bossOn(s)) { sh.carry = null; delivered(s); bossWin(s, 'adan_goodcatch'); } }
      else if (vertical && sh.carry.shelf === si) {
        s.tickets += sh.carry.paid;
        ev(s, 'refund', { x: cellX(c), y: ROW_Y[r], amount: sh.carry.paid, item: sh.carry.item });
        sh.carry = null;
      }
    } else if (r === 0 && sh.carry) {
      if (c === ADAN_COL && bossOn(s)) deliverToAdan(s);
      else { var pi = padByCol(c); if (pi >= 0) deliverToPad(s, pi); }
    } else if (r === 0 && explicit) overdrive(s); // E / tap Shiv on a jack = one OVERDRIVE press (never the dwell)
  }

  function buy(s, si) {
    var sh = s.shiv, shelf = SHELVES[si];
    if (shelf.item === 'answer') {
      var b = s.boss;
      if (!b || !b.active || b.stage !== 'round' || !b.items || !b.items[shelf.side]) return;
      var it = b.items[shelf.side];
      sh.carry = { item: it, paid: 0, shelf: si, answer: true, roundId: b.roundId };
      b.items[shelf.side] = null;
      ev(s, 'buy', { item: it, x: cellX(sh.col), y: ROW_Y[5], price: 0 });
      if (it === 'stamp') ev(s, 'bark', { key: 'shiv_report' });
      return;
    }
    var unlocked = s.wave >= shelf.unlock;
    if (!unlocked) { ev(s, 'locked', { x: cellX(sh.col), y: ROW_Y[5], wave: shelf.unlock }); return; }
    if (shelf.item === 'tyrus' && (tyrusPad(s) >= 0 || tyrusInPlay(s))) { ev(s, 'cant', { reason: 'one', x: cellX(sh.col), y: ROW_Y[5] }); return; }
    if (!s.freeBuy && s.tickets < shelf.price) { ev(s, 'cant', { reason: 'tickets', x: cellX(sh.col), y: ROW_Y[5], need: shelf.price }); return; }
    var price = shelf.price;
    if (s.freeBuy) { price = 0; s.freeBuy = false; ev(s, 'freeBuy', { x: cellX(sh.col), y: ROW_Y[5] }); }
    s.tickets -= price;
    sh.carry = { item: shelf.item, paid: price, shelf: si };
    if (shelf.item === 'coffee') s.nudge.on = false;
    ev(s, 'buy', { item: shelf.item, x: cellX(sh.col), y: ROW_Y[5], price: price });
    if (s.tutorial && s.tutStep === 0) s.tutStep = 1;
    ev(s, 'bark', { key: 'shiv_buy', low: true });
  }
  function tyrusInPlay(s) {
    if (s.shiv.carry && s.shiv.carry.item === 'tyrus') return true;
    for (var i = 0; i < s.drops.length; i++) if (s.drops[i].carry.item === 'tyrus') return true;
    return false;
  }

  function bonk(s, why, msg) {
    s.shiv.bonkT = 0.45;
    ev(s, 'bonk', { why: why || '', msg: msg || '', x: cellX(s.shiv.col), y: ROW_Y[s.shiv.row] });
  }
  // upgrade-guidance: what an upgrade item needs, in words (the bonk text)
  function upgradeBonkMsg(item, t) {
    var nm = item === 'coffee' ? 'Coffee' : '10 SHOTS';
    if (!t) return nm + ' needs a tower first';
    if (t.level >= 3) return 'Max level';
    if (item === 'coffee') return t.level === 2 ? 'Already LV 2: needs 10 SHOTS' : 'Already LV ' + t.level;
    return 'Needs LV 2 first: use COFFEE';
  }
  // the pad-side facts the prompt, rings and tags all read: which level this carried item would raise a tower to (0 = nothing)
  function upgradeTarget(s, pi) {
    var c = s.shiv.carry, t = s.towers[pi];
    if (!c || (c.item !== 'coffee' && c.item !== 'shots') || !t) return 0;
    return t.level === (c.item === 'coffee' ? 1 : 2) ? t.level + 1 : 0;
  }


  // ---------------------------------------------------------------- in-game guide (read-only: never changes state)
  // The ONE next thing a first-time player should do in Coffee Break / Full Shift, derived purely from sim state.
  // Returns { id, text, key, target } or null. target = { type: 'shelf', idx } | { type: 'jack', pad }. key = the key chip
  // ('ARROWS' | 'E' | 'SPACE' | 'ENTER' | null). opt.touch swaps key words for taps. The renderer, the first-run
  // tutorial line and the node check (tools/guide_check.js) all read this one function.
  function objective(s, opt) {
    if (!s || s.over || s.mode === 'hall') return null;
    var touch = !!(opt && opt.touch), E = touch ? 'tap Shiv' : 'press E', sh = s.shiv, carry = sh.carry ? sh.carry.item : null;
    var onShelf = sh.row === 5 ? Math.floor(sh.col / 2) : -1, onJack = sh.row === 0 ? padByCol(sh.col) : -1;
    var i, t, built = 0, free = -1, fd = 99, jam = -1, unp = -1;
    for (i = 0; i < PADS.length; i++) {
      t = s.towers[i];
      if (t && !t.nando) built++;
      if (!t) { var d = Math.abs(PADS[i].col - sh.col); if (d < fd) { fd = d; free = i; } }
      if (t && t.paper > 0 && (jam < 0 || i === onJack)) jam = i;
      if (t && t.unplugged && t.kind !== 'tyrus' && unp < 0) unp = i;
    }
    function O(id, text, key, target) { return { id: id, text: text, key: key, target: target || null }; }
    function up(item) { // the jack of the nearest tower this carried item can raise
      var best = -1, bd = 99;
      for (var k = 0; k < PADS.length; k++) if (upgradeTarget(s, k)) { var dd = Math.abs(PADS[k].col - sh.col); if (dd < bd) { bd = dd; best = k; } }
      return best;
    }
    // 1. boss phases
    if (s.boss && s.boss.active) {
      if (carry === 'usb') return O('boss-usb', 'BOSS: carry the USB down to an ANSWER SHELF and ' + E, 'E');
      if (carry) return O('boss-carry', 'BOSS: run it up to ADAN (far right) and ' + E, 'E', { type: 'jack', pad: PADS.length - 1 });
      if (s.boss.stage === 'round') return O('boss-grab', 'BOSS: grab the answer Adan asks for from an ANSWER SHELF', 'E');
      return O('boss-wait', 'BOSS: keep dodging, keep your towers plugged in', 'ARROWS');
    }
    // 2. urgent: a paper jam, then an unplugged tower
    if (jam >= 0) {
      if (onJack === jam) return O('jam-here', 'Paper jam! Mash ' + (touch ? 'tap Shiv' : 'SPACE') + ' to clear it (x' + s.towers[jam].paper + ')', touch ? 'E' : 'SPACE', { type: 'jack', pad: jam });
      return O('jam', 'Paper jam! Hop to its glowing jack and mash ' + (touch ? 'tap Shiv' : 'SPACE'), 'ARROWS', { type: 'jack', pad: jam });
    }
    if (unp >= 0) return O('unplug', 'Kris unplugged a tower: hop to its jack', 'ARROWS', { type: 'jack', pad: unp });
    // 3. carrying something
    if (carry) {
      var name = TOWERS[carry] ? TOWERS[carry].name : '';
      var nn = built === 0 ? '3. ' : '', n4 = built === 0 ? '4. ' : '';
      if (TOWERS[carry]) {
        if (sh.row !== 0) return O('carry', nn + 'Carry it up across the hallway (watch the carts!)', 'ARROWS', free >= 0 ? { type: 'jack', pad: free } : null);
        if (free < 0) return O('nofree', 'Every jack is busy: ' + E + ' on a tower to swap it', 'E');
        if (onJack === free || (onJack >= 0 && !s.towers[onJack])) return O('plug-here', n4 + 'Tower ready to place: ' + E + ' to plug it in here', 'E', { type: 'jack', pad: onJack });
        return O('plug', n4 + 'Stand on a glowing jack and ' + E + ' to plug in', 'E', { type: 'jack', pad: free });
      }
      if (carry === 'coffee' || carry === 'shots') {
        var lv = carry === 'coffee' ? 1 : 2, tgt = up(carry), nm = carry === 'coffee' ? 'COFFEE' : '10 SHOTS';
        if (tgt < 0) return O('noup', nm + ' needs a LV ' + lv + ' tower: build one first', null);
        if (onJack === tgt) return O('upgrade-here', E.charAt(0).toUpperCase() + E.slice(1) + ' to upgrade this tower to LV ' + (lv + 1), 'E', { type: 'jack', pad: tgt });
        return O('upgrade', 'Plug ' + nm + ' into a LV ' + lv + ' tower to upgrade it', 'ARROWS', { type: 'jack', pad: tgt });
      }
      if (carry === 'sticky') return O('sticky', 'Feed it to GOATNANDO on his glowing jack', 'ARROWS', { type: 'jack', pad: NANDO_PAD });
      return null;
    }
    // 4. hands empty
    var coffeeNow = s.nudge && s.nudge.on;
    if (s.tickets < ITEM_PRICE.goat) return O('earn', 'Earn tickets by stopping zombies (cheapest tower: 40)', null);
    if (built === 0) {
      if (onShelf < 0 && sh.row !== 5) return O('closet', '1. Hop down to the SUPPLY CLOSET', 'ARROWS', { type: 'shelf', idx: 0 });
      return O('buy-goat', '2. Stand on GOAT CHOW and ' + E + ' to buy (40 tickets)', 'E', { type: 'shelf', idx: 0 });
    }
    if (built === 1 && s.wave === 1 && s.phase === 'prewave' && !coffeeNow) return O('ready', 'Tower ready! Kris zombies are coming: they walk the red path to the DATA CENTER', 'ENTER');
    var canUp = false; for (i = 0; i < PADS.length; i++) if (s.towers[i] && s.towers[i].kind !== 'tyrus' && s.towers[i].level === 1) canUp = true;
    if ((coffeeNow || (canUp && built >= 3)) && s.tickets >= ITEM_PRICE.coffee && s.wave >= SHELVES[COFFEE_SHELF].unlock) {
      if (sh.row !== 5) return O('closet-coffee', 'Hop down to the closet: COFFEE (40) upgrades a tower', 'ARROWS', { type: 'shelf', idx: COFFEE_SHELF });
      return O('buy-coffee', 'Stand on COFFEE and ' + E + ' to buy it (40 tickets)', 'E', { type: 'shelf', idx: COFFEE_SHELF });
    }
    if (free >= 0) {
      if (sh.row !== 5) return O('closet-more', 'Add another tower: hop down to GOAT CHOW (40) in the closet', 'ARROWS', { type: 'shelf', idx: 0 });
      return O('buy-more', 'Stand on GOAT CHOW and ' + E + ' to buy another tower (40)', 'E', { type: 'shelf', idx: 0 });
    }
    if (s.phase === 'prewave') return O('between', 'Next wave soon: ENTER sends it early for +15 tickets', 'ENTER');
    return O('wave', 'Zombies on the red path! Stand on a jack and tap ' + (touch ? 'Shiv' : 'SPACE') + ' to overdrive its tower', touch ? 'E' : 'SPACE');
  }

  function delivered(s, real) {
    addScream(s, 10);
    addScore(s, 50 * streakMult(s));
    if (real !== false) s.stats.deliveries++;
  }

  function deliverToPad(s, pi) {
    var sh = s.shiv, c = sh.carry, t = s.towers[pi], P = PADS[pi];
    var item = c.item;
    if (TOWERS[item]) {
      if (!t) {
        s.towers[pi] = newTower(s, item, c.paid);
        s.towers[pi].popT = 0;
        sh.carry = null; delivered(s);
        ev(s, 'build', { pad: pi, kind: item, x: P.x, y: P.y });
        if (!s.firstInstall) { s.firstInstall = true; ev(s, 'bark', { key: 'shiv_plugged' }); }
        if (s.tutorial && item === 'goat') { s.tutorial = false; s.tutStep = 3; s.calmT = Math.min(s.calmT, 3); }
        return;
      }
      if (t.kind !== item && !t.nando) {
        var refund = Math.round(t.spent * 0.6);
        s.tickets += refund;
        s.towers[pi] = newTower(s, item, c.paid); s.towers[pi].popT = 0;
        sh.carry = null; delivered(s);
        ev(s, 'build', { pad: pi, kind: item, x: P.x, y: P.y, swap: true, refund: refund });
        return;
      }
      return bonk(s, t.nando ? 'nando' : 'full');
    }
    if (item === 'coffee' || item === 'shots') {
      var need = item === 'coffee' ? 1 : 2;
      if (t && t.level === need) {
        t.level++; t.spent += c.paid; t.popT = 0.5; s.nudge.on = false;
        sh.carry = null; delivered(s); s.stats.coffees++;
        ev(s, 'upgrade', { pad: pi, level: t.level, x: P.x, y: P.y, kind: t.kind });
        ev(s, 'bark', { key: 'shiv_coffee' });
        return;
      }
      return bonk(s, !t ? 'empty' : 'level', upgradeBonkMsg(item, t));
    }
    if (item === 'usb') {
      if (!t) return bonk(s, 'usb');
      // the trap (6.2): any jack plugs it in, that tower goes dark for 10 s and the round is lost
      t.darkT = 10; sh.carry = null;
      ev(s, 'usbPlugged', { pad: pi, x: P.x, y: P.y });
      ev(s, 'bark', { key: 'shiv_usb', boss: true });
      if (s.boss && s.boss.active) bossLand(s, false, true);
      return;
    }
    if (item === 'sticky') {
      if (pi === NANDO_PAD && t && t.nando) { sh.carry = null; delivered(s); bossNoteEaten(s); return; }
      return bonk(s, 'sticky');
    }
    return bonk(s, 'answer');
  }

  function collectPickup(s, pk) {
    if (s.mode === 'hall') {
      var H = s.hall;
      if (pk.kind === 'spool') {
        var had = H.cable; H.cable = Math.min(HALL.CABLE_MAX, H.cable + 1); H.pickups++;
        ev(s, 'pickup', { kind: 'spool', x: cellX(pk.col), y: ROW_Y[pk.row], label: H.cable > had ? '+1 CABLE' : 'CABLE FULL', cable: H.cable });
        return;
      }
      var pts = pk.kind === 'stub' ? 50 : pk.kind === 'pizza' ? 200 : (H.lives < HALL.LIVES ? 0 : 300);
      if (pk.kind === 'coffee' && H.lives < HALL.LIVES) H.lives++;
      addScore(s, pts); H.pickups++;
      ev(s, 'pickup', { kind: pk.kind, x: cellX(pk.col), y: ROW_Y[pk.row], label: pts ? '+' + pts : '+1 LIFE' });
      return;
    }
    if (pk.kind === 'brew' || pk.kind === 'stack' || pk.kind === 'treat') { aisleCollect(s, pk); return; }
    if (pk.kind === 'stub') s.tickets += 5;
    else if (pk.kind === 'pizza') s.tickets += 25;
    else if (pk.kind === 'bell') addScream(s, 20);
    ev(s, 'pickup', { kind: pk.kind, x: cellX(pk.col), y: ROW_Y[pk.row] });
  }

  function updateFloor(s, dt) {
    var sh = s.shiv;
    var keep = [];
    for (var i = 0; i < s.drops.length; i++) {
      var d = s.drops[i]; d.t -= dt;
      if (d.t <= 0) {
        if (d.carry.item === 'sticky' || d.carry.item === 'usb') { if (s.boss && s.boss.active) bossLand(s, false); }
        else if (!d.carry.answer) { var r = Math.floor(d.carry.paid / 2); s.tickets += r; ev(s, 'dropExpire', { refund: r, x: cellX(d.col), y: ROW_Y[d.row] }); }
        continue;
      }
      keep.push(d);
    }
    s.drops = keep;
    var kp = [];
    for (var p = 0; p < s.pickups.length; p++) { s.pickups[p].t -= dt; if (s.pickups[p].t > 0) kp.push(s.pickups[p]); }
    s.pickups = kp;
    if (s.over) return;
    var pt = s.pickupT;
    pt.stub -= dt; pt.pizza -= dt; pt.bell -= dt;
    if (s.mode !== 'hall' && pt.stub <= 0) { pt.stub = 6; placePickup(s, 'stub', 1 + rint(s, 4)); }
    if (s.mode !== 'hall' && pt.pizza <= 0) { pt.pizza = 45; placePickup(s, 'pizza', 2 + rint(s, 2)); }
    if (s.mode === 'hall') {
      if (pt.stub <= 0) { pt.stub = 5; placePickup(s, 'stub', 1 + rint(s, 4)); }
      if (pt.pizza <= 0) { pt.pizza = 22; placePickup(s, 'pizza', 2 + rint(s, 2)); }
      if (pt.bell <= 0) { pt.bell = 35; placePickup(s, 'coffee', 1 + rint(s, 4)); }
      pt.spool -= dt;
      if (pt.spool <= 0) { pt.spool = s.hall.cable >= HALL.CABLE_MAX ? 6 : 26; if (s.hall.cable < HALL.CABLE_MAX) placePickup(s, 'spool', 1 + rint(s, 4)); }
      return;
    }
    if (pt.bell <= 0) { pt.bell = 30; placePickup(s, 'bell', 4); }
    // build-2d aisle pickups (row 0): coffee / ticket stack / goat treat
    if (s.phase !== 'prewave' && !bossOn(s)) { s.odClock -= dt; if (s.odClock <= 0) { s.odClock = OD.PICK_EVERY; placeAisle(s, OD.PICKS[rint(s, 3)]); } }
  }
  function placePickup(s, kind, lane) {
    if (s.pickups.length >= 3) return;
    var row = LANE_ROW[lane], col = 1 + rint(s, COLS - 2);
    if (s.mode === 'hall') col = Math.max(1, Math.min(bc(s) - 2, s.shiv.col - 3 + rint(s, 12))); // near Shiv, mostly ahead
    // side-scroll: the coffee refill waits on Shiv's own safe row a few doors AHEAD (a reason to keep moving, never a detour)
    if (s.mode === 'hall' && kind === 'coffee') { var sr0 = s.shiv.row; row = (sr0 === 0 || sr0 === 5) ? sr0 : s.shiv.crossFrom; col = Math.max(1, Math.min(bc(s) - 2, s.shiv.col + (s.shiv.face || 1) * (2 + rint(s, 5)))); }
    for (var i = 0; i < s.pickups.length; i++) if (s.pickups[i].row === row && s.pickups[i].col === col) return;
    if (s.shiv.row === row && s.shiv.col === col) return;
    s.pickups.push({ kind: kind, col: col, row: row, t: 8 });
    ev(s, 'pickupSpawn', { kind: kind, x: cellX(col), y: ROW_Y[row] });
  }

  // ---------- THE SCREAM (4.1) ----------
  function canScream(s) { return s.scream >= 100 && s.screamCd <= 0 && !s.over; }
  function scream(s, free) {
    if (!free && !canScream(s)) return false;
    if (!free) s.scream = 0;
    s.screamCd = 45; s.stats.screams++;
    for (var i = 0; i < s.enemies.length; i++) {
      var e = s.enemies[i];
      if (!e.alive) continue;
      stunEnemy(e, 2.5); damage(s, e, 30, 'scream');
    }
    s.freezeT = 4; s.screamBoostT = 5;
    for (var k = 0; k < 9; k++) if (s.towers[k] && s.towers[k].unplugged) { s.towers[k].unplugged = false; s.towers[k].replugT = 0; ev(s, 'plugin', { pad: k, x: PADS[k].x, y: PADS[k].y, scream: true }); }
    ev(s, 'scream', { x: PADS[NANDO_PAD].x, y: PADS[NANDO_PAD].y });
    ev(s, 'caption', { text: '[GOAT SCREAM]' });
    return true;
  }

  // ---------- waves ----------
  function buildSpawnQueue(s, w) {
    var mix = WAVES[w].mix, list = [];
    for (var k in mix) for (var n = 0; n < mix[k]; n++) list.push(k);
    // shuffle (seeded), but keep the first spawn a Copy-Kris where there is one (readable openings)
    for (var i = list.length - 1; i > 0; i--) { var j = rint(s, i + 1); var tmp = list[i]; list[i] = list[j]; list[j] = tmp; }
    var ci = list.indexOf('copy'); if (ci > 0) { list[ci] = list[0]; list[0] = 'copy'; }
    var q = [], t = 0.5;
    for (var m = 0; m < list.length; m++) {
      if (list[m] === 'school') { for (var f = 0; f < 6; f++) q.push({ type: 'phish', at: t + f * 0.25 }); }
      else q.push({ type: list[m], at: t });
      t += WAVES[w].gap;
    }
    return q;
  }

  function startWave(s) {
    var w = s.wave;
    s.phase = WAVES[w].boss ? 'boss' : 'wave';
    s.waveT = 0; s.waveLeaks = 0; s.turnUsed = false; s.waveStartScore = s.score;
    ev(s, 'waveStart', { wave: w, name: WAVES[w].name, boss: !!WAVES[w].boss });
    if (w === 1 || rand(s) < 0.5) ev(s, 'bark', { key: 'kris_safe' });
    if (WAVES[w].boss) { startBoss(s, WAVES[w].boss); return; }
    s.spawnQueue = buildSpawnQueue(s, w);
    s.backman = { at: 4 + rand(s) * 14, x: -40, active: false, variant: rint(s, 3) };
  }

  function callNext(s) {
    if (s.mode === 'hall') { var H = s.hall; if (H.phase === 'clear' && H.clearT < HALL.CLEAR_T - 1) { H.clearT = 0; return true; } return false; }
    if (s.phase !== 'prewave' || s.over || s.tutorial) return false;
    s.tickets += 15; addScore(s, 100); s.stats.calledEarly++;
    ev(s, 'calledEarly', {});
    startWave(s);
    return true;
  }

  function updateWave(s, dt) {
    if (s.phase === 'prewave') {
      if (!s.tutorial) s.calmT -= dt;
      if (s.calmT <= 0) startWave(s);
      return;
    }
    s.waveT += dt;
    if (s.phase === 'wave') {
      while (s.spawnQueue.length && s.spawnQueue[0].at <= s.waveT) {
        var sp = s.spawnQueue[0];
        if (sp.type === 'unplug' && countAlive(s, 'unplug') >= (s.wave >= 8 ? 3 : 2)) { sp.at = s.waveT + 1; break; }
        s.spawnQueue.shift();
        spawnEnemy(s, sp.type);
        if (sp.type === 'spoof' && rand(s) < 0.4) ev(s, 'bark', { key: 'kris_spoof' });
        else if (rand(s) < 0.08) ev(s, 'bark', { key: rand(s) < 0.5 ? 'kris_fix' : 'kris_onemore', low: true });
      }
      if (!s.spawnQueue.length && !s.enemies.length) waveCleared(s);
      // the man in the back (4.7): cosmetic, counted
      var bm = s.backman;
      if (bm) {
        if (!bm.active && !bm.done && s.waveT >= bm.at) bm.active = true;
        if (bm.active) { bm.x += 46 * dt; if (bm.x > W + 40) { bm.active = false; bm.done = true; s.stats.backman++; } }
      }
    } else if (s.phase === 'boss') updateBoss(s, dt);
  }

  // upgrade-guidance: once per run, after wave 1, if Shiv can afford COFFEE, a level-1 tower exists and nothing was upgraded yet
  function maybeNudge(s) {
    var n = s.nudge;
    if (n.fired || s.mode === 'hall' || s.stats.coffees > 0 || s.tickets < ITEM_PRICE.coffee || (s.shiv.carry && s.shiv.carry.item === 'coffee')) return;
    var has = false;
    for (var i = 0; i < 9; i++) if (s.towers[i] && s.towers[i].level === 1) has = true;
    if (!has) return;
    n.fired = true; n.on = true; n.t = NUDGE_SECS;
    ev(s, 'nudge', { shelf: COFFEE_SHELF });
  }

  function waveCleared(s) {
    var w = s.wave, bonus = WAVES[w].bonus;
    s.tickets += bonus;
    if (s.waveLeaks === 0) { addScore(s, 250); s.stats.wavesNoLeak++; }
    s.stats.waveLog.push({ wave: w, leaks: s.waveLeaks, time: s.waveT, tickets: s.tickets, uptime: s.uptime, hits: s.stats.hits });
    ev(s, 'waveClear', { wave: w, bonus: bonus, leaks: s.waveLeaks });
    if (w >= s.lastWave) { finish(s, 'win'); return; }
    if (w === 1 && !NUDGE_OFF) maybeNudge(s);
    s.wave++; s.phase = 'prewave'; s.calmT = 6;
    for (var i = 0; i < SHELVES.length; i++) if (SHELVES[i].unlock === s.wave) ev(s, 'unlock', { shelf: i, label: SHELVES[i].label });
  }

  // ---------- boss fight 1 (6.1) ----------
  function startBoss(s, n) {
    var T = n === 2 ? BOSS2 : BOSS1;
    s.boss = { active: true, fight: n, stage: 'intro', t: 0, phase: 0, roundsWon: 0, urge: 100, windT: 0, windMax: 0,
      fails: 0, items: null, roundId: 0, note: null, usb: null, adan: null, trickleT: 2.2, trickleN: 0, cfg: T[0], rest: 0,
      lastMistake: null, pose: 'roll', poseT: 0, results: [], roundT: 0, drainT: 0, drained: 0, upBefore: 0, finT: 0, lamps: 0 };
    for (var i = 0; i < T.length; i++) s.stats.bossRounds[T[i].key] = { won: 0, lost: 0, wrong: 0, faced: 0 };
    ev(s, 'bossIn', { fight: n });
    ev(s, 'bark', { key: 'adan_morning', boss: true });
  }

  function bossWind(s, b) {
    if (!b.cfg.wind) return 0;
    var w = b.cfg.wind + (b.fails >= 2 ? 3 : 0);
    if (s.relaxed) w *= 1.3;
    return w;
  }

  function startRound(s) {
    var b = s.boss;
    b.cfg = bossTable(b)[b.phase];
    b.stage = 'round'; b.roundId++; b.roundT = 0;
    b.windMax = bossWind(s, b); b.windT = b.windMax;
    s.stats.bossRounds[b.cfg.key].faced++;
    for (var ln = 1; ln <= 4; ln++) s.cardT[ln] = (ln - 1) * 0.5;
    if (b.cfg.right && !b.cfg.wrong) b.items = [b.cfg.right, b.cfg.right]; // Network Down: no decoy, he knows now
    else if (b.cfg.right) {
      var left = rand(s) < 0.5;
      b.items = left ? [b.cfg.right, b.cfg.wrong] : [b.cfg.wrong, b.cfg.right];
    } else b.items = null;
    if (b.cfg.key === 'gift') { b.drainT = 2; b.drained = 0; ev(s, 'bark', { key: 'adan_gift', boss: true }); }
    if (b.cfg.key === 'usb') {
      // a stick lands in a random lane, never on Shiv's cell; Adan rolls out on his chair (lane 3) to fetch it
      var urow = 1 + rint(s, 4), ucol = 1 + rint(s, COLS - 2);
      if (ucol === s.shiv.col) ucol = (ucol + 5) % (COLS - 2) + 1;
      b.usb = { col: ucol, row: urow, x: cellX(ucol), tag: rand(s) < 0.5 ? 'PAYROLL' : 'FREE MOVIES' };
      if (!b.adan || b.adan.dead) {
        b.adan = spawnHazard(s, 3, 'adan', -1, 90, 64); b.adan.x = W - 96;
        ev(s, 'bark', { key: 'adan_usb', boss: true });
      }
      b.adan.goal = null;
      ev(s, 'usbDrop', { x: b.usb.x, y: ROW_Y[urow], tag: b.usb.tag });
    }
    if (b.cfg.key === 'down') {
      b.upBefore = s.uptime; b.lamps = 10;
      ev(s, 'networkDown', {});
    }
    if (b.cfg.key === 'sticky') {
      b.note = { col: 4 + rint(s, 12), row: 1, baseCol: 0, t: 0, caught: false, x: 0 };
      b.note.baseCol = b.note.col; b.note.x = cellX(b.note.col);
      ev(s, 'bark', { key: 'adan_sticky', boss: true });
    } else if (likeKey(b.cfg) === 'link') ev(s, 'bark', { key: 'adan_link', boss: true });
    else if (likeKey(b.cfg) === 'push') ev(s, 'bark', { key: 'adan_push', boss: true });
    if (b.roundId === 1 || rand(s) < 0.3) ev(s, 'bark', { key: 'shiv_adan_no' });
    ev(s, 'roundStart', { phase: b.phase, key: b.cfg.key, like: likeKey(b.cfg), fight: b.fight, items: b.items ? b.items.slice() : null, wind: b.windMax, hint: b.fails >= 2 });
  }

  function endRoundCleanup(s) {
    var b = s.boss, sh = s.shiv;
    b.items = null;
    if (sh.carry && (sh.carry.answer || sh.carry.item === 'sticky' || sh.carry.item === 'usb')) { ev(s, 'poof', { x: shivX(s), y: ROW_Y[sh.row] }); sh.carry = null; }
    s.drops = s.drops.filter(function (d) { return !(d.carry.answer || d.carry.item === 'sticky' || d.carry.item === 'usb'); });
    for (var i = 0; i < s.hazards.length; i++) if (s.hazards[i].kind === 'card') s.hazards[i].dead = true;
    b.note = null; b.usb = null;
    if (b.adan) b.adan.goal = null;
  }

  function deliverToAdan(s) {
    var b = s.boss, sh = s.shiv, c = sh.carry;
    if (!b || b.stage !== 'round' || !c.answer || !b.cfg.right) return bonk(s, 'adan');
    if (c.item === b.cfg.right) { sh.carry = null; delivered(s); bossWin(s); }
    else if (c.item === b.cfg.wrong) { sh.carry = null; s.stats.bossRounds[b.cfg.key].wrong++; ev(s, 'bark', { key: 'shiv_no', boss: true }); bossLand(s, true); }
    else bonk(s, 'adan');
  }

  function bossNoteEaten(s) {
    ev(s, 'eatNote', { x: PADS[NANDO_PAD].x, y: PADS[NANDO_PAD].y });
    ev(s, 'caption', { text: '[chewing]', sfx: 'goat_chomp' });
    bossWin(s, 'adan_change');
  }

  function catchNote(s) {
    var b = s.boss;
    b.note.caught = true;
    s.shiv.carry = { item: 'sticky', paid: 0, shelf: -1, answer: false };
    b.windT = Math.max(b.windT, 0); b.noteCaughtAt = b.windMax - b.windT;
    ev(s, 'noteCaught', { x: cellX(s.shiv.col), y: ROW_Y[s.shiv.row], spare: b.windT });
    b.note = null; b.stage = 'carryNote';
  }

  function catchUsb(s) {
    var b = s.boss;
    s.shiv.carry = { item: 'usb', paid: 0, shelf: -1, answer: false };
    ev(s, 'usbCaught', { x: cellX(s.shiv.col), y: ROW_Y[s.shiv.row], spare: b.windT, key: 'usb' });
    b.usb = null; b.stage = 'carryUsb';
    if (b.adan) b.adan.goal = null;
  }

  function bossWin(s, bark) {
    var b = s.boss;
    var spare = b.windT;
    if (b.cfg.key === 'gift') {
      var back = Math.floor(b.drained / 2);
      if (back > 0) { s.tickets += back; ev(s, 'giftBack', { amount: back }); }
      bark = 'adan_aftercall';
    }
    b.urge = Math.max(0, b.urge - b.cfg.urge);
    b.roundsWon++;
    s.stats.bossRounds[b.cfg.key].won++;
    addScore(s, 500 * streakMult(s));
    b.results.push({ key: b.cfg.key, won: true, spare: spare, roundId: b.roundId });
    ev(s, 'roundWon', { key: b.cfg.key, like: likeKey(b.cfg), fight: b.fight, lesson: b.cfg.lesson, urge: b.urge, spare: spare, took: b.roundT });
    if (b.cfg.key !== 'down') ev(s, 'bark', { key: bark || 'adan_goodcatch', boss: true });
    endRoundCleanup(s);
    var phaseWins = s.stats.bossRounds[b.cfg.key].won;
    if (b.urge <= 0.001) { bossDefeated(s); return; }
    if (phaseWins >= b.cfg.rounds) {
      if (b.cfg.key === 'usb' && b.adan) { b.adan.dead = true; b.adan = null; ev(s, 'adanBack', {}); }
      b.phase++; b.fails = 0;
    }
    b.stage = 'rest'; b.rest = b.cfg.rest; b.pose = 'happy'; b.poseT = 1.5;
  }

  function bossLand(s, wrong, jack) {
    var b = s.boss, k = wrong ? 2 : 1, key = likeKey(b.cfg);
    b.fails++; s.stats.bossLost++;
    if (!wrong) s.stats.bossRounds[b.cfg.key].lost++;
    addScore(s, -200);
    b.results.push({ key: b.cfg.key, won: false, spare: 0, roundId: b.roundId });
    if (key === 'link') {
      for (var i = 0; i < 8 * k; i++) s.spawnQueue.push({ type: 'phish', at: s.waveT + 0.3 + i * 0.2, inside: true });
      for (var j = 0; j < 2 * k; j++) s.spawnQueue.push({ type: 'copy', at: s.waveT + 0.5 + j * 0.6, inside: true });
      ev(s, 'bark', { key: 'adan_clicked', boss: true });
    } else if (key === 'push') {
      for (var m = 0; m < 4 * k; m++) s.spawnQueue.push({ type: 'spoof', at: s.waveT + 0.3 + m * 0.5, inside: true });
    } else if (key === 'sticky') {
      s.stickyBoostT = 8 * k;
    } else if (key === 'gift') {
      var lose = Math.min(s.tickets, 60 * k); s.tickets -= lose;
      for (var g = 0; g < k; g++) s.spawnQueue.push({ type: 'forty', at: s.waveT + 0.4 + g * 1.2, inside: false });
      ev(s, 'giftSent', { amount: lose });
    } else if (key === 'usb' && !jack) {
      s.spawnQueue.push({ type: 'forty', at: s.waveT + 0.4, inside: true });
    }
    ev(s, 'mistake', { key: b.cfg.key, like: key, wrong: !!wrong, jack: !!jack, at: b.usb ? [b.usb.col, b.usb.row] : null });
    endRoundCleanup(s);
    b.stage = 'rest'; b.rest = b.cfg.rest; b.pose = 'click'; b.poseT = 1.5;
  }

  function bossDefeated(s) {
    var b = s.boss;
    if (b.fight === 2) {
      // 6.2 the finish, 2.5 s, cannot be skipped: he presses REPORT himself, hit-stop, 0.3 s of silence, then THE SCREAM
      // fires free, every enemy is stamped in a ripple from right to left, the ten lamps come back one at a time
      b.stage = 'finale'; b.finT = 0; b.lamps = 0; b.pose = 'report'; b.screamed = false; b.said = 0;
      ev(s, 'reportButton', { x: DESK.x, y: DESK.y });
      s.spawnQueue = [];
      addScore(s, 3000);
      return;
    }
    b.stage = 'outro'; b.t = 0; b.pose = 'defeated';
    ev(s, 'bark', { key: 'adan_thatwasme', boss: true });
    ev(s, 'bossDefeated', { fight: b.fight });
    for (var i = 0; i < s.enemies.length; i++) closeEnemy(s, s.enemies[i], 'finale');
    s.spawnQueue = [];
    addScore(s, 2000);
  }

  function updateBoss(s, dt) {
    var b = s.boss;
    b.t += dt;
    if (b.poseT > 0) { b.poseT -= dt; if (b.poseT <= 0) b.pose = 'idle'; }
    // spawn queue (penalty spawns are "already inside")
    while (s.spawnQueue.length && s.spawnQueue[0].at <= s.waveT) {
      var sp = s.spawnQueue.shift();
      spawnEnemy(s, sp.type, sp.inside ? INSIDE_D : null, { inside: sp.inside });
    }
    if (b.stage === 'intro') {
      if (b.t >= 4) { b.pose = 'idle'; b.stage = 'rest'; b.rest = 1.5; }
      return;
    }
    if (b.stage === 'finale') {
      b.finT += dt;
      var ft = b.finT;
      if (ft >= 0.3 && !b.screamed) { b.screamed = true; s.screamCd = 0; scream(s, true); }
      var edge = W + 40 - Math.max(0, (ft - 0.35) / 1.3) * (W + 120);
      for (var fe = 0; fe < s.enemies.length; fe++) if (s.enemies[fe].alive && s.enemies[fe].x >= edge) closeEnemy(s, s.enemies[fe], 'finale');
      s.enemies = s.enemies.filter(function (e) { return e.alive; });
      var want = Math.max(0, Math.min(10, Math.floor((ft - 0.6) / 0.15) + 1));
      while (b.lamps < want) { b.lamps++; s.uptime = Math.min(100, Math.max(s.uptime, b.upBefore * b.lamps / 10)); ev(s, 'lampOn', { i: b.lamps }); }
      if (ft >= 0.5 && b.said === 0) { b.said = 1; ev(s, 'bark', { key: 'adan_reported', boss: true }); ev(s, 'bossDefeated', { fight: 2 }); }
      if (ft >= 1.9 && b.said === 1) { b.said = 2; ev(s, 'bark', { key: 'shiv_final', boss: true }); }
      if (ft >= 2.5) { for (var fz = 0; fz < s.enemies.length; fz++) closeEnemy(s, s.enemies[fz], 'finale'); s.enemies = []; b.active = false; s.spawnQueue = []; waveCleared(s); }
      return;
    }
    if (b.stage === 'outro') {
      for (var i = 0; i < s.enemies.length; i++) closeEnemy(s, s.enemies[i], 'finale');
      s.enemies = [];
      if (b.t >= 3.5) { b.active = false; s.spawnQueue = []; waveCleared(s); }
      return;
    }
    // background trickle (6.1)
    b.trickleT -= dt;
    if (b.trickleT <= 0) {
      b.trickleT = WAVES[s.wave].gap; b.trickleN++;
      spawnEnemy(s, b.fight === 2 ? TRICKLE2[b.trickleN % TRICKLE2.length] : (b.trickleN % 5 === 0 ? 'chair' : 'copy'));
    }
    if (b.stage === 'rest') {
      b.rest -= dt;
      if (b.rest <= 0) startRound(s);
      return;
    }
    if (b.stage === 'round' || b.stage === 'carryNote' || b.stage === 'carryUsb') {
      b.roundT += dt;
      if (b.stage === 'round') {
        if (b.cfg.key !== 'down') b.windT -= dt;
        if (b.cfg.key === 'gift') {
          b.drainT -= dt;
          if (b.drainT <= 0) { b.drainT = 2; var dn = Math.min(8, s.tickets); s.tickets -= dn; b.drained += dn; ev(s, 'giftDrain', { amount: dn }); }
        }
        if (b.cfg.key === 'down') {
          s.uptime = Math.max(0, s.uptime - dt);
          b.lamps = Math.max(0, Math.ceil(s.uptime / 10));
        }
        var u = b.usb;
        if (u && b.adan) {
          // he keeps the distance he could still cover before the wind-up ends (90 px/s, 1 s early), so he reaches the
          // stick at the deadline and does not park on its column (lane 3) while the player is still crossing
          var side = b.adan.x >= u.x ? 1 : -1;
          b.adan.goal = Math.max(32, Math.min(W - 32, u.x + side * Math.min(4 * CELL, 90 * Math.max(0, b.windT - 1))));
          b.adan.rush = 1.6;
        }
        if (u) { var sh2 = s.shiv; if (!sh2.carry && sh2.stunT <= 0 && shivRowNow(s) === u.row && Math.abs(shivX(s) - u.x) < 40) catchUsb(s); }
        var n = b.note;
        if (n) {
          // falls one lane every 3 s, swaying like a leaf; caught by overlap, mid-hop included
          n.t += dt;
          n.row = Math.min(4, 1 + Math.floor(n.t / 3));
          n.x = Math.max(32, Math.min(W - 32, cellX(n.baseCol) + 80 * Math.sin(n.t * 0.9)));
          n.col = Math.max(0, Math.min(COLS - 1, Math.floor(n.x / CELL)));
          var sh = s.shiv;
          if (!sh.carry && sh.stunT <= 0 && shivRowNow(s) === n.row && Math.abs(shivX(s) - n.x) < 46) catchNote(s);
        }
        if (b.stage === 'round' && b.windMax > 0 && b.windT <= 0) { b.windT = 0; bossLand(s, false); }
      }
    }
  }

  // ---------- finish ----------
  function finish(s, result) {
    if (s.over) return;
    s.over = true; s.result = result; s.overT = 0;
    if (s.mode === 'hall') {
      s.finalBreakdown = { base: s.score }; s.rank = rankFor(s);
      ev(s, 'lose', { score: s.score, rank: s.rank, level: s.hall.level });
      return;
    }
    var bonus = { uptime: Math.round(s.uptime) * 100, tickets: s.tickets * 2 };
    s.finalBreakdown = { base: s.score, uptime: bonus.uptime, tickets: bonus.tickets };
    addScore(s, bonus.uptime + bonus.tickets);
    s.rank = rankFor(s);
    ev(s, result === 'win' ? 'win' : 'lose', { score: s.score, rank: s.rank });
  }
  function rankFor(s) {
    if (s.mode === 'hall') { var lv = s.hall.level; return lv >= 15 ? 'THE GOAT' : lv >= 10 ? 'UPTIME KEEPER' : lv >= 7 ? 'HELP DESK HERO' : lv >= 4 ? 'HALL MONITOR' : 'NEW HIRE'; }
    // Coffee Break retuned in build-2a against the bot's spread (20 seeds: 10,962-30,002, median ~25,200; the bot is a
    // near-perfect crosser, so a person should land one or two ranks under it). A lost run tops out at HELP DESK HERO.
    var T = s.mode === 'coffee' ? [29000, 26000, 19000, 10000] : [36000, 26000, 16000, 8000], sc = s.score;
    var won = s.result === 'win';
    if (won && sc >= T[0] && s.stats.bossLost === 0) return 'THE GOAT';
    if (won && sc >= T[1]) return 'UPTIME KEEPER';
    if (sc >= T[2]) return 'HELP DESK HERO';
    if (sc >= T[3]) return 'HALL MONITOR';
    return 'NEW HIRE';
  }

  // ---------- step ----------
  function step(s) {
    var dt = DT;
    s.events.length = 0;
    if (s.over) { s.overT += dt; return; }
    s.t += dt; s.tick++;
    if (s.screamCd > 0) s.screamCd -= dt;
    if (s.screamBoostT > 0) s.screamBoostT -= dt;
    if (s.stickyBoostT > 0) s.stickyBoostT -= dt;
    if (s.treatT > 0) s.treatT -= dt;
    if (s.nudge.on) { s.nudge.t -= dt; if (s.nudge.t <= 0) s.nudge.on = false; }
    if (s.mode === 'hall') {
      updateLanes(s, dt, false); updateShiv(s, dt);
      if (s.hall.phase !== 'clear') checkCollisions(s);
      if (!s.over) { updateFloor(s, dt); updateHall(s, dt); }
      return;
    }
    updateLanes(s, dt, false);
    updateShiv(s, dt);
    checkCollisions(s);
    updateFloor(s, dt);
    updateWave(s, dt);
    if (s.over) return;
    if (!(s.boss && s.boss.stage === 'finale')) updateEnemies(s, dt);
    updateTowers(s, dt);
    updateProjectiles(s, dt);
    updateDrifts(s, dt);
    if (s.uptime <= 0) finish(s, 'lose');
  }

  // fast-forward helper for tests and the dev menu: jump to the start of wave w with a given loadout
  function startAt(s, w) {
    s.wave = w; s.phase = 'prewave'; s.calmT = 0.01; s.tutorial = false;
  }

  return {
    DT: DT, W: W, H: H, CELL: CELL, COLS: COLS, ROW_Y: ROW_Y, ROW_LANE: ROW_LANE, LANE_ROW: LANE_ROW, PATH: PATH, CORE: CORE,
    PADS: PADS, NANDO_PAD: NANDO_PAD, ADAN_COL: ADAN_COL, DESK: DESK, TOWERS: TOWERS, SHELVES: SHELVES, ENEMIES: ENEMIES,
    WAVES: WAVES, LANES: LANES, BOSS1: BOSS1, BOSS2: BOSS2, ANSWER_ITEMS: ANSWER_ITEMS, ITEM_PRICE: ITEM_PRICE, PATH_LEN: PATH_LEN, INSIDE_D: INSIDE_D,
    create: create, step: step, overdrive: overdrive, objective: objective, onJack: onJack, upgradeTarget: upgradeTarget, COFFEE_SHELF: COFFEE_SHELF, setNudgeOff: function (v) { NUDGE_OFF = !!v; }, OD: OD, setOverdriveOff: function (v) { OD_OFF = !!v; }, queueHop: queueHop, setRoute: setRoute, scream: scream, canScream: canScream,
    callNext: callNext, actNow: actNow, checkCollisions: checkCollisions, exposedRows: exposedRows, hazHalf: hazHalf,
    SHIV_HALF: SHIV_HALF, HAZ_INSET: HAZ_INSET, HOP_TIME: HOP_TIME, HOP_GRACE: HOP_GRACE, HOP_OUT: HOP_OUT, DWELL: DWELL, posAt: posAt, rowSafe: rowSafe, shivX: shivX, shivRowNow: shivRowNow, cellX: cellX,
    padByCol: padByCol, spawnEnemy: spawnEnemy, debugBuild: function (st, pad, kind) { st.towers[pad] = newTower(st, kind, 0); }, hallMult: hallMult, streakMult: streakMult, startAt: startAt, finish: finish, rankFor: rankFor,
    HALL: HALL, SUPER_NAME: SUPER_NAME, isBossLevel: isBossLevel, HALL_DOORS: HALL_DOORS, HALL_FIXES: HALL_FIXES, HALL_TIPS: HALL_TIPS, ADAN_ASKS: ADAN_ASKS, hallParams: hallParams, hallSpeed: hallSpeed,
    hallHint: hallHint, mbHurtP: mbHurtP, auditOK: auditOK, isBudgetLevel: isBudgetLevel, mbView: mbView, mbWind: mbWind, mbEvery: mbEvery, mbEligible: mbEligible, mbPlan: mbPlan, hallDens: hallDens, hallIncoming: hallIncoming, hallStartLevel: hallStartLevel, chaserY: chaserY,
    HALL_WINGS: HALL_WINGS, hallWing: hallWing, hallDoors: hallDoors, boardCols: bc, boardW: bw
  };
});
