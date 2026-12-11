/* Debug/demo bot for ?bot=1 (browser only). A copy of the headless bot in tools/sim.js, which stays the test's own
   independent copy: this one only fills the field for screenshots and the attract mode. */
(function () {
  'use strict';
  var U = window.UPTIME, S = U.Sim;
var DEFAULT_PLAN = [
  { item: 'goat', pad: 2 }, { item: 'goat', pad: 0 }, { item: 'coffee', pad: 1 }, { item: 'beacon', pad: 4 },
  { item: 'coffee', pad: 2 }, { item: 'shredder', pad: 5 }, { item: 'tyrus', pad: 3 }, { item: 'lock', pad: 7 },
  { item: 'holdline', pad: 6 }, { item: 'shots', pad: 1 }, { item: 'coffee', pad: 5 }, { item: 'goat', pad: 8 },
  { item: 'coffee', pad: 7 }, { item: 'coffee', pad: 4 }, { item: 'coffee', pad: 0 }, { item: 'shots', pad: 2 },
  { item: 'coffee', pad: 6 }, { item: 'shots', pad: 5 }, { item: 'coffee', pad: 8 }
];
function Bot(plan, opts) {
  this.plan = (plan || []).map(function (p) { return { item: p.item, pad: p.pad }; });
  this.opts = opts || {};
  this.hopCd = 0; this.job = null; this.idleAt = 0; this.stuckOn = 0;
}
Bot.prototype.hop = function (s, dc, dr) { S.queueHop(s, dc, dr); this.hopCd = 1 / 6; };

Bot.prototype.validPlanItem = function (s, p) {
  var t = s.towers[p.pad];
  if (p.item === 'coffee') return t && t.level === 1;
  if (p.item === 'shots') return t && t.level === 2;
  if (p.item === 'tyrus' && t) return false;
  return !t;
};
Bot.prototype.shelfOf = function (item) {
  for (var i = 0; i < S.SHELVES.length; i++) if (S.SHELVES[i].item === item) return i;
  return -1;
};

Bot.prototype.chooseTarget = function (s) {
  var sh = s.shiv, b = s.boss;
  // HALL PASS: go to the lit ticket door and fix it (E); between levels, stand still
  if (s.mode === 'hall') { var HT = s.hall.ticket; if (HT) return { col: HT.col, row: HT.row, why: 'fix' }; if (s.hall.exitOpen) return { col: S.boardCols(s) - 1, row: (sh.row === 0 || sh.row === 5) ? sh.row : sh.crossFrom, why: 'exit' }; return { col: sh.col, row: sh.row, why: 'wait' }; }
  // boss rounds first
  if (b && b.active && (b.stage === 'round' || b.stage === 'carryNote' || b.stage === 'carryUsb')) {
    // fight 2 USB: grab the stick, hand it to the IT DROP BOX (the answer shelves, cols 8-11); never a jack
    if (sh.carry && sh.carry.item === 'usb') return { col: sh.col <= 9 ? 9 : 10, row: 5, why: 'dropbox' };
    if (b.usb && !sh.carry) return { col: b.usb.col, row: b.usb.row, why: 'usb', chase: true };
    if (sh.carry && sh.carry.item === 'sticky') return { col: S.PADS[S.NANDO_PAD].col, row: 0, why: 'note->goat' };
    if (b.note && !sh.carry) {
      // intercept: wait one lane below where it is falling to, under its sway centre
      var ir = Math.min(4, b.note.row + (b.note.t % 3 > 1.6 ? 1 : 0));
      if (sh.row === b.note.row) return { col: b.note.col, row: b.note.row, why: 'note', chase: true };
      return { col: Math.round((S.cellX(b.note.baseCol) - 32) / 64), row: Math.max(ir, b.note.row), why: 'note', chase: true };
    }
    if (sh.carry && !sh.carry.answer && b.note) return { col: Math.floor(this.shelfOf(sh.carry.item) * 2), row: 5, why: 'putback' };
    if (b.items || (sh.carry && sh.carry.answer)) {
      if (sh.carry && sh.carry.item === b.cfg.right) return { col: S.ADAN_COL, row: 0, why: 'answer->adan' };
      if (sh.carry && !sh.carry.answer) { /* deliver what we hold first */ }
      else if (b.items) {
        var side = b.items[0] === b.cfg.right ? 0 : (b.items[1] === b.cfg.right ? 1 : -1);
        if (side >= 0 && !sh.carry) return { col: 8 + side * 2 + (sh.col >= 10 ? 1 : 0) - (side === 0 && sh.col >= 10 ? 1 : 0), row: 5, why: 'answer', shelf: 4 + side };
      }
    }
  }
  // re-plug
  for (var i = 0; i < 9; i++) {
    var t = s.towers[i];
    if (t && t.unplugged && t.replugT <= 0) return { col: S.PADS[i].col, row: 0, why: 'replug' };
  }
  // deliver carried item
  if (sh.carry && !sh.carry.answer && sh.carry.item !== 'sticky' && sh.carry.item !== 'usb') {
    if (!this.job || this.job.item !== sh.carry.item || !this.validPlanItem(s, this.job)) {
      // find any valid pad for it
      this.job = null;
      for (var k = 0; k < this.plan.length; k++) if (this.plan[k].item === sh.carry.item && this.validPlanItem(s, this.plan[k])) { this.job = this.plan[k]; break; }
      if (!this.job) {
        for (var p = 0; p < 9; p++) { var cand = { item: sh.carry.item, pad: p }; if (this.validPlanItem(s, cand)) { this.job = cand; break; } }
      }
    }
    if (this.job) return { col: S.PADS[this.job.pad].col, row: 0, why: 'deliver' };
    return { col: Math.floor(this.shelfOf(sh.carry.item) * 2), row: 5, why: 'putback' };
  }
  // next plan item
  if (!(b && b.active)) {
    while (this.plan.length && !this.validPlanItem(s, this.plan[0])) this.plan.shift();
    if (this.plan.length) {
      var nx = this.plan[0], si = this.shelfOf(nx.item), sh0 = S.SHELVES[si];
      if (s.wave >= sh0.unlock && s.tickets >= sh0.price) {
        this.job = nx;
        return { col: si * 2 + (Math.abs(si * 2 + 1 - sh.col) < Math.abs(si * 2 - sh.col) ? 1 : 0), row: 5, why: 'buy', shelf: si };
      }
      return { col: si * 2, row: 5, why: 'wait' };
    }
  }
  return { col: 9, row: 5, why: 'home' };
};

Bot.prototype.tick = function (s) {
  var sh = s.shiv;
  this.hopCd -= S.DT;
  if (this.opts.scream !== false && S.canScream(s) && s.enemies.length >= 4) S.scream(s);
  if (s.phase === 'prewave' && this.opts.callEarly && s.calmT < 5 && !this.plan.length) S.callNext(s);
  if (sh.hop || sh.stunT > 0 || sh.queued || this.hopCd > 0) return;
  var tg = this.chooseTarget(s);
  this.target = tg;
  var c = sh.col, r = sh.row, x = S.cellX(c);
  if (c === tg.col && r === tg.row) {
    if (tg.why === 'fix') { if (s.hall.fixT <= 0) { S.actNow(s, 'fix'); this.fixCd = 1 / 6; } else { this.fixCd = (this.fixCd || 0) - S.DT; if (this.fixCd <= 0) { S.actNow(s, 'fix'); this.fixCd += 1 / 6; } } return; } // mashes at 6 presses/s
    // standing on the target but nothing happened (no arrival): step off and come back
    if (tg.why === 'buy' || tg.why === 'answer' || tg.why === 'deliver' || tg.why === 'answer->adan' || tg.why === 'note->goat' || tg.why === 'putback' || tg.why === 'dropbox') {
      if (!sh.acted) return; // dwell still running
      this.stuckOn += S.DT;
      if (this.stuckOn > 0.1) {
        this.stuckOn = 0;
        // a put-back needs a vertical arrival: step up into lane 1 when it is clear, then back down
        if (tg.why === 'putback' || tg.why === 'deliver') {
          var up = r === 5 ? -1 : 1;
          if (S.rowSafe(s, r + up, x, 0.04, 0.5)) this.hop(s, 0, up);
        } else this.hop(s, c > 0 ? -1 : 1, 0);
      }
    }
    return;
  }
  this.stuckOn = 0;
  var safeRow = (r === 0 || r === 5);
  if (safeRow && r === tg.row) { this.hop(s, tg.col > c ? 1 : -1, 0); return; }
  if (safeRow && c !== tg.col && !tg.chase) { this.hop(s, tg.col > c ? 1 : -1, 0); return; }
  if (tg.chase && safeRow && c !== tg.col) { this.hop(s, tg.col > c ? 1 : -1, 0); return; }
  // in or entering the hallway
  if (r === tg.row && c !== tg.col) {
    var dc = tg.col > c ? 1 : -1;
    if (S.rowSafe(s, r, S.cellX(c + dc), 0.0, 0.4)) { this.hop(s, dc, 0); return; }
  }
  var dr = tg.row > r ? 1 : (tg.row < r ? -1 : 0);
  if (dr === 0) dr = 0;
  if (dr !== 0 && S.rowSafe(s, r + dr, x, 0.04, 0.42)) { this.hop(s, 0, dr); return; }
  // can't advance: is staying safe?
  if (r !== 0 && r !== 5 && !S.rowSafe(s, r, x, 0, 0.3)) {
    if (dr !== 0 && S.rowSafe(s, r - dr, x, 0.04, 0.35)) { this.hop(s, 0, -dr); return; }
    for (var side = -1; side <= 1; side += 2) {
      var nc = c + side;
      if (nc >= 0 && nc < S.COLS && S.rowSafe(s, r, S.cellX(nc), 0.0, 0.35)) { this.hop(s, side, 0); return; }
    }
  }
};


  U.Bot = Bot; U.Bot.DEFAULT_PLAN = DEFAULT_PLAN;
})();
