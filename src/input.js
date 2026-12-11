/* Input: arrows/WASD (one press = one hop; holding repeats after 0.35 s at 4 hops/s, never sideways inside a hallway lane),
 * E = act now (buy / plug in; on a jack with empty hands = one OVERDRIVE press), Space = OVERDRIVE (FIX in HALL PASS),
 * Q = THE SCREAM, mouse click-to-hop (click Shiv's own square = act), touch swipe (and swipe-hold) or tap.
 * Calls into U.Game; never touches sim state directly. */
(function () {
  'use strict';
  var U = window.UPTIME;
  var I = U.Input = { holdRepeat: true, HOLD_DELAY: 0.35, HOLD_RATE: 4 };
  var held = null, holdT = 0, ptr = null;
  var KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1], A: [-1, 0], D: [1, 0], W: [0, -1], S: [0, 1] };

  I.init = function (canvas) {
    window.addEventListener('keydown', function (e) {
      var G = U.Game;
      if (G.onAnyInput) G.onAnyInput();
      // typing in a text box (the leaderboard name): the game's keys (arrows, E, Space, M, P, Q, Enter, Esc) must not fire
      var tg = e.target, tn = tg && tg.tagName;
      if (tn === 'INPUT' || tn === 'TEXTAREA' || (tg && tg.isContentEditable)) { if (tg.type !== 'range' && tg.type !== 'checkbox') return; }
      if (G.menuOpen()) {
        if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { if (G.state === 'paused') { G.resume(); e.preventDefault(); } }
        if (e.key === 'm' || e.key === 'M') G.toggleMute();
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { U.UI.moveFocus(e.key === 'ArrowDown' ? 1 : -1); e.preventDefault(); }
        return;
      }
      if (G.state !== 'play') return;
      var d = KEYS[e.key];
      if (d) {
        e.preventDefault();
        if (e.repeat) return;
        G.hop(d[0], d[1]);
        held = { key: e.key, d: d }; holdT = I.HOLD_DELAY;
        return;
      }
      if (e.key === 'e' || e.key === 'E') { e.preventDefault(); if (!e.repeat) G.act(); return; }
      // build-2d: Space = OVERDRIVE (one press per key-down, only on a tower's jack; anywhere else it does nothing),
      // FIX in HALL PASS; THE SCREAM moved to Q
      if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); if (e.repeat) return; if (G.mode === 'hall') G.fix(); else G.overdrive(); }
      else if (e.key === 'q' || e.key === 'Q') { e.preventDefault(); G.scream(); }
      else if (e.key === 'Enter') { e.preventDefault(); G.next(); }
      else if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { e.preventDefault(); G.pause(); }
      else if (e.key === 'm' || e.key === 'M') G.toggleMute();
    });
    window.addEventListener('keyup', function (e) { if (held && (held.key === e.key || KEYS[e.key])) held = null; });
    window.addEventListener('blur', function () { held = null; });

    canvas.addEventListener('pointerdown', function (e) {
      var G = U.Game;
      if (G.onAnyInput) G.onAnyInput();
      if (G.state !== 'play') return;
      e.preventDefault();
      var p = G.toLogical(e.clientX, e.clientY);
      ptr = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), swiped: false, touch: e.pointerType !== 'mouse', lx: p.x, ly: p.y };
      try { canvas.setPointerCapture(e.pointerId); } catch (er) {}
      if (!ptr.touch) { tap(p.x, p.y); ptr = null; }
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!ptr || e.pointerId !== ptr.id || ptr.swiped) return;
      var dx = e.clientX - ptr.x0, dy = e.clientY - ptr.y0;
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 26) {
        var d = Math.abs(dx) > Math.abs(dy) ? [dx > 0 ? 1 : -1, 0] : [0, dy > 0 ? 1 : -1];
        ptr.swiped = true;
        U.Game.hop(d[0], d[1]);
        held = { key: 'touch', d: d }; holdT = I.HOLD_DELAY;
      }
    });
    function up(e) {
      if (!ptr || e.pointerId !== ptr.id) return;
      if (!ptr.swiped && performance.now() - ptr.t0 < 500) tap(ptr.lx, ptr.ly);
      if (held && held.key === 'touch') held = null;
      ptr = null;
    }
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', function () { ptr = null; if (held && held.key === 'touch') held = null; });
  };

  function inR(r, x, y) { return r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
  function tap(x, y) {
    var G = U.Game, H = U.Render.HUD;
    if (inR(H.pause, x, y)) return G.pause();
    if (inR(H.mute, x, y)) return G.toggleMute();
    if (inR(H.scream, x, y)) return G.scream();
    if (inR(H.next, x, y)) return G.next();
    if (y < 320) return;
    var col = Math.max(0, Math.min(19, Math.floor(x / 64)));
    var row = y < 380 ? 0 : y >= 640 ? 5 : 1 + Math.floor((y - 380) / 65);
    var sh = G.s && G.s.shiv;
    if (sh && !sh.hop && sh.col === col && sh.row === row) return G.mode === 'hall' ? G.fix() : G.act(); // his own square: buy / plug in now
    G.route(col, row);
  }

  I.update = function (dt) {
    if (!held || !I.holdRepeat) return;
    if (U.Game.state !== 'play') { held = null; return; }
    holdT -= dt;
    if (holdT > 0) return;
    holdT += 1 / I.HOLD_RATE;
    // never auto-repeat sideways inside a hallway lane: one sideways step there is always a deliberate press
    var sh = U.Game.s && U.Game.s.shiv;
    if (held.d[0] !== 0 && sh) { var r = sh.hop ? sh.hop.tr : sh.row; if (r >= 1 && r <= 4) return; }
    U.Game.hop(held.d[0], held.d[1], true);
  };
  I.release = function () { held = null; ptr = null; };
})();
