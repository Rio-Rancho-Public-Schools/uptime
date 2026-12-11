/* Happy Winter Break from IT - card logic. Plain JS, no libraries, no eval, no inline handlers.
   Debug params (screenshots only): ?state=open  ?gag=1|2|3  ?still=1 (freeze snow + animations) */
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var body = document.body;
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var still = q.get('still') === '1';
  var calm = still || reduced;              // no animation: static snow, instant open
  if (calm) body.classList.add('still');

  var present = document.getElementById('present');
  var muteBtn = document.getElementById('mute');
  var statusEl = document.getElementById('status');
  var title = document.getElementById('title');
  var gifts = Array.prototype.slice.call(document.querySelectorAll('button.gift'));
  var muted = false, audio = null;

  /* ---------- string lights ---------- */
  var COLORS = ['#ff2b3d', '#ffd400', '#22d36b', '#2f9bff'];
  var lightsEl = document.getElementById('lights');
  function buildLights() {
    Array.prototype.slice.call(lightsEl.querySelectorAll('.bulb')).forEach(function (b) { lightsEl.removeChild(b); });
    var n = Math.max(5, Math.round(window.innerWidth / 115));
    for (var i = 0; i < n; i++) {
      var t = (i + 0.5) / n;
      var b = document.createElement('i');
      b.className = 'bulb';
      b.style.left = (t * 100) + '%';
      b.style.top = (6 + 104 * t * (1 - t) - 1) + 'px';   // sits on the sagging wire
      b.style.setProperty('--b', COLORS[i % 4]);
      b.style.setProperty('--t', (-(i % 5) * 0.37) + 's');
      lightsEl.appendChild(b);
    }
  }
  buildLights();

  /* ---------- open ---------- */
  function playJingle() {
    if (muted) return;
    try {
      audio = new Audio('../assets/music/victory.mp3');
      audio.volume = 0.85;
      var p = audio.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  function openCard(silent) {
    if (body.classList.contains('open')) return;
    body.classList.add('open');
    present.setAttribute('aria-expanded', 'true');
    present.tabIndex = -1;
    if (!silent) playJingle();
    window.setTimeout(function () { try { title.focus({ preventScroll: true }); } catch (e) {} }, calm ? 0 : 900);
  }
  present.addEventListener('click', function () { openCard(false); });

  muteBtn.addEventListener('click', function () {
    muted = !muted;
    muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    muteBtn.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
    muteBtn.setAttribute('aria-label', muted ? 'Sound is off. Press to turn it on.' : 'Sound is on. Press to mute.');
    if (muted && audio) { try { audio.pause(); } catch (e) {} }
  });

  /* ---------- the gag ---------- */
  var cur = -1, lastType = '';
  function setGag(i) {
    if (i === cur) return;
    cur = i;
    gifts.forEach(function (g, k) {
      var on = k === i;
      g.classList.toggle('on', on);
      g.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (i < 0) {
      body.removeAttribute('data-gag');
      statusEl.textContent = '';
    } else {
      body.setAttribute('data-gag', String(i));
      statusEl.textContent = 'Adan lunges for the gift. Shiv says: ADAN, NO!';
    }
  }
  gifts.forEach(function (g, i) {
    g.addEventListener('pointerdown', function (e) { lastType = e.pointerType || ''; });
    g.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') setGag(i); });
    g.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && cur === i) setGag(-1); });
    g.addEventListener('focus', function () {
      var vis = false;
      try { vis = g.matches(':focus-visible'); } catch (e) {}
      if (vis) setGag(i);
    });
    g.addEventListener('blur', function () { if (cur === i) setGag(-1); });
    g.addEventListener('click', function (e) {
      if (lastType === 'mouse' && e.detail > 0) return;          // desktop hover already did it
      if (e.detail === 0) setGag(i);                              // keyboard Enter/Space: lunge and stay
      else setGag(cur === i ? -1 : i);                            // touch: second tap resets
    });
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setGag(-1); });

  /* ---------- snow ---------- */
  var cv = document.getElementById('snow'), ctx = cv.getContext('2d');
  var W = 0, H = 0, flakes = [], swirls = [], last = 0, rafId = 0;
  var seed = 1234567;
  function rnd() {                       // deterministic in still mode so screenshots repeat
    if (still) { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }
    return Math.random();
  }
  function makeFlakes() {
    var n = Math.max(60, Math.min(170, Math.round(W * H / 9000)));
    flakes = [];
    for (var i = 0; i < n; i++) {
      var r = 1 + rnd() * 2.6;
      flakes.push({ x: rnd() * W, y: rnd() * H, r: r, fall: 18 + r * 14 + rnd() * 10, ph: rnd() * 6.28, sw: 8 + rnd() * 14, vx: 0, vy: 0 });
    }
  }
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    makeFlakes();
    buildLights();
    draw(0);
  }
  function draw(now) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      ctx.globalAlpha = 0.55 + Math.min(0.45, f.r / 6);
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (var s = 0; s < swirls.length; s++) {   // expanding ring so the tap is visible
      var w = swirls[s], age = (now - w.t0) / 1400;
      if (age < 0 || age > 1) continue;
      ctx.strokeStyle = 'rgba(200,225,255,' + (0.5 * (1 - age)) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(w.x, w.y, 20 + age * w.R, 0, 6.2832); ctx.stroke();
    }
  }
  function step(now) {
    var dt = Math.min(50, now - last) / 1000; last = now;
    swirls = swirls.filter(function (w) { return now - w.t0 < 1400; });
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      for (var s = 0; s < swirls.length; s++) {
        var w = swirls[s], dx = f.x - w.x, dy = f.y - w.y, d = Math.sqrt(dx * dx + dy * dy) + 0.01;
        if (d < w.R) {
          var k = (1 - d / w.R) * (1 - (now - w.t0) / 1400) * 900;     // px/s^2, tangential + a little inward
          f.vx += (-dy / d * k - dx / d * k * 0.25) * dt;
          f.vy += (dx / d * k - dy / d * k * 0.25) * dt;
        }
      }
      var damp = Math.pow(0.12, dt);   // velocity decays back to normal drift
      f.vx *= damp; f.vy *= damp;
      f.x += (Math.sin(now / 900 + f.ph) * f.sw * 0.4 + f.vx) * dt;
      f.y += (f.fall + f.vy) * dt;
      if (f.y > H + 6) { f.y = -6; f.x = Math.random() * W; }
      if (f.x < -10) f.x = W + 8; else if (f.x > W + 10) f.x = -8;
    }
    draw(now);
    rafId = requestAnimationFrame(step);
  }
  function swirl(x, y) {
    if (calm) return;
    swirls.push({ x: x, y: y, t0: performance.now(), R: Math.min(240, Math.max(130, W * 0.35)) });
  }
  document.addEventListener('pointerdown', function (e) {
    if (e.target.closest && e.target.closest('a,button')) return;
    swirl(e.clientX, e.clientY);
    if (e.pointerType !== 'mouse' && cur >= 0) setGag(-1);          // tap away resets the gag on touch
  });
  window.addEventListener('resize', resize);
  resize();
  if (!calm) { last = performance.now(); rafId = requestAnimationFrame(step); }

  /* ---------- debug entry points ---------- */
  var st = q.get('state'), gag = parseInt(q.get('gag') || '', 10);
  if (st === 'open' || gag >= 1) {
    openCard(true);
    if (gag >= 1 && gag <= 3) setGag(gag - 1);
  }
})();
