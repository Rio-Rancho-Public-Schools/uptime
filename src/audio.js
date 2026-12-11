/* Web Audio: three buses (music, sfx, voice), unlocked on first input. Every file is optional: a missing
 * manifest or file is silent, never an error. Over file:// (no fetch) music falls back to <audio> elements. */
(function () {
  'use strict';
  var U = window.UPTIME = window.UPTIME || {};
  var Au = U.Audio = { ready: false, muted: false, vol: { music: 0.6, sfx: 0.8, vo: 1.0 }, vo: {}, voByText: {}, sfxList: {}, music: {} };
  var ac = null, master, bus = {}, buffers = {}, cur = null, curKey = null, duckT = 0, htmlMusic = null, unlocked = false;
  var canFetch = location.protocol !== 'file:';

  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

  Au.init = function () {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ac = new AC();
      master = ac.createGain(); master.connect(ac.destination);
      ['music', 'sfx', 'vo'].forEach(function (k) { bus[k] = ac.createGain(); bus[k].connect(master); });
      // music goes through a ducker
      bus.duck = ac.createGain(); bus.duck.connect(bus.music);
      Au.applyVolumes();
    } catch (e) { ac = null; }
    if (canFetch) loadManifests();
    // start sound right away when the browser allows it (returning visitors / sites the browser already trusts);
    // otherwise the first click/tap/key unlocks it (browsers block sound before any interaction on a first visit)
    if (ac) { if (ac.state === 'running') Au.unlock(); else { try { var pr = ac.resume(); if (pr && pr.then) pr.then(function () { if (ac.state === 'running') Au.unlock(); }, function () {}); } catch (e2) {} } }
  };

  Au.unlock = function () {
    // phones: a suspended context may need a second gesture (iOS accepts only touchend / click), so keep trying until it runs
    if (ac && ac.state === 'suspended' && !held) { try { ac.resume(); } catch (e) {} }
    if (unlocked) return;
    unlocked = true;
    if (ac && ac.state === 'suspended') ac.resume();
    Au.ready = true;
    if (Au.pendingMusic) { var p = Au.pendingMusic; Au.pendingMusic = null; Au.playMusic(p); }
  };

  Au.applyVolumes = function () {
    if (!ac) { if (htmlMusic) htmlMusic.volume = Au.muted ? 0 : Au.vol.music * 0.8; return; }
    var t = ac.currentTime;
    master.gain.setTargetAtTime(Au.muted ? 0 : 1, t, 0.02);
    bus.music.gain.setTargetAtTime(Au.vol.music * 0.7, t, 0.05);
    bus.sfx.gain.setTargetAtTime(Au.vol.sfx * 0.85, t, 0.02);
    bus.vo.gain.setTargetAtTime(Au.vol.vo, t, 0.02);
    if (htmlMusic) htmlMusic.volume = Au.muted ? 0 : Au.vol.music * 0.7;
  };

  function getJSON(url, cb) {
    fetch(url, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j) cb(j); }).catch(function () {});
  }
  function getBuf(url, cb) {
    if (!ac || !canFetch) return;
    if (buffers[url]) { cb(buffers[url]); return; }
    fetch(url).then(function (r) { if (!r.ok) throw 0; return r.arrayBuffer(); })
      .then(function (ab) { return new Promise(function (res, rej) { ac.decodeAudioData(ab, res, rej); }); })
      .then(function (b) { buffers[url] = b; cb(b); }).catch(function () { if (loadingKey) { var k = loadingKey; loadingKey = null; if (curKey === k) curKey = null; } });
  }

  function loadManifests() {
    getJSON('assets/music/music.json', function (m) {
      Object.keys(m).forEach(function (k) { if (k[0] !== '_' && m[k] && m[k].file) Au.music[k] = m[k]; });
      // decode the title track first, then the rest
      ['anthem', 'gameplay', 'boss', 'victory', 'gameover', 'latewave', 'title', 'moneybags'].forEach(function (k) { if (Au.music[k]) getBuf('assets/music/' + Au.music[k].file, function () {}); });
    });
    // sfx.json: accepts {name:{file}}, {name:"file"}, [{name,file}] or {sfx:[...]}
    getJSON('assets/sfx/sfx.json', function (m) {
      var list = Array.isArray(m) ? m : (Array.isArray(m.sfx) ? m.sfx : null);
      if (list) list.forEach(function (e) { if (e && (e.name || e.id)) Au.sfxList[e.name || e.id] = e.file || (e.name || e.id) + '.mp3'; });
      else Object.keys(m).forEach(function (k) { if (k[0] === '_') return; var v = m[k]; Au.sfxList[k] = typeof v === 'string' ? v : (v && v.file) || k + '.mp3'; });
      Object.keys(Au.sfxList).forEach(function (k) { getBuf('assets/sfx/' + Au.sfxList[k], function () {}); });
    });
    // vo.json: [{id, speaker, text, file, dur, when}] or {lines:[...]} or {id:{...}}
    getJSON('assets/vo/vo.json', function (m) {
      var list = Array.isArray(m) ? m : (Array.isArray(m.lines) ? m.lines : Object.keys(m).filter(function (k) { return k[0] !== '_'; }).map(function (k) { var v = m[k]; if (v && !v.id) v.id = k; return v; }));
      list.forEach(function (e) {
        if (!e || !e.id) return;
        Au.vo[e.id] = e;
        if (e.text) Au.voByText[norm(e.text)] = e;
        if (e.file) getBuf('assets/vo/' + e.file, function () {});
      });
    });
  }

  Au.hasVO = function (id, textLine) { return !!(Au.vo[id] || Au.voByText[norm(textLine)]); };
  Au.findVO = function (id, textLine) { return Au.vo[id] || Au.voByText[norm(textLine)] || null; };

  // looping beds (cart_roll, buffer_hum): one source each, kept running, volume follows the game
  var loops = {};
  Au.loop = function (name, vol) {
    var L = loops[name];
    if (!ac || !Au.ready) return;
    vol = Au.muted ? 0 : Math.max(0, vol || 0);
    if (!L) {
      if (vol <= 0.001) return;
      var f = Au.sfxList[name], b = f && buffers['assets/sfx/' + f]; if (!b) return;
      var src = ac.createBufferSource(); src.buffer = b; src.loop = true;
      src.loopStart = Math.min(0.06, b.duration / 4); src.loopEnd = Math.max(src.loopStart + 0.1, b.duration - 0.06);
      var g = ac.createGain(); g.gain.value = 0; src.connect(g); g.connect(bus.sfx); src.start();
      L = loops[name] = { src: src, g: g };
    }
    L.g.gain.setTargetAtTime(vol, ac.currentTime, 0.12);
  };
  Au.sfx = function (name, o) {
    if (!ac || !Au.ready || Au.muted) return;
    var f = Au.sfxList[name]; if (!f) return;
    var b = buffers['assets/sfx/' + f]; if (!b) return;
    o = o || {};
    var src = ac.createBufferSource(); src.buffer = b;
    if (o.rate) src.playbackRate.value = o.rate;
    var g = ac.createGain(); g.gain.value = o.vol == null ? 1 : o.vol;
    src.connect(g); g.connect(bus.sfx); src.start();
    return src;
  };

  Au.voice = function (entry, rate) {
    if (!ac || !Au.ready || Au.muted || !entry || !entry.file) return 0;
    var b = buffers['assets/vo/' + entry.file]; if (!b) return 0;
    var src = ac.createBufferSource(); src.buffer = b;
    if (rate) src.playbackRate.value = rate;
    src.connect(bus.vo); src.start();
    // duck music under the line
    Au.duck(0.45, b.duration / (rate || 1));
    return b.duration;
  };

  Au.duck = function (level, secs) {
    if (!ac) return;
    var t = ac.currentTime;
    bus.duck.gain.cancelScheduledValues(t);
    bus.duck.gain.setTargetAtTime(level, t, 0.03);
    bus.duck.gain.setTargetAtTime(1, t + secs, 0.12);
  };

  // the title menu plays 'Money Bags Baker', then the anthem, then Baker again, and so on
  var MENU_NEXT = { anthem: 'moneybags', moneybags: 'moneybags' }; // operator: Money Bags Baker is THE menu song (loops); the anthem plays only if something asks for it, then hands back to Baker
  function menuNext(key) { if (curKey === key && MENU_NEXT[key]) { curKey = null; Au.playMusic(MENU_NEXT[key]); } }
  var loadingKey = null; // the track whose file is being fetched/decoded right now
  Au.playMusic = function (key) {
    if (unlocked && ac && ac.state === 'suspended' && !held) wake(); // a stale suspend (pause -> restart / title) never leaves the game silent
    if (curKey === key && (cur || htmlMusic || loadingKey === key)) return; // already playing (or about to): nothing to do
    if (segActive && key !== segActive && key !== 'gameover' && key !== 'victory' && key !== 'title') { segBack = key; return; } // the 30 s song is never cut off by a level / boss track switch: the newest request plays when it ends
    if (!unlocked) { Au.pendingMusic = key; return; }
    Au.stopMusic(0.5);
    curKey = key;
    var m = Au.music[key];
    if (!m && !canFetch) m = { file: key + '.mp3', loop: (key === 'victory' || key === 'gameover') ? null : [0, 0] };
    if (!m) return;
    var url = 'assets/music/' + m.file;
    if (ac && canFetch) {
      loadingKey = key;
      getBuf(url, function (b) {
        if (loadingKey === key) loadingKey = null;
        if (curKey !== key) return;
        var src = ac.createBufferSource(); src.buffer = b;
        if (m.loop) { src.loop = true; src.loopStart = m.loop[0]; src.loopEnd = Math.min(b.duration, m.loop[1]); }
        else if (key === 'title') src.loop = true;
        else if (MENU_NEXT[key]) src.onended = function () { if (cur && cur.src === src) menuNext(key); };
        else src.onended = function () { if (cur && cur.src === src) { cur = null; if (curKey === key) curKey = null; } }; // stings (victory / game over) end quietly; the watchdog must not replay them
        var g = ac.createGain(); g.gain.value = 0;
        src.connect(g); g.connect(bus.duck);
        g.gain.setTargetAtTime(1, ac.currentTime, 0.15);
        src.start();
        cur = { src: src, g: g };
      });
    } else {
      try {
        htmlMusic = new Audio(url);
        htmlMusic.loop = !!m.loop;
        if (MENU_NEXT[key]) { var hm = htmlMusic; hm.addEventListener('ended', function () { if (htmlMusic === hm) menuNext(key); }); }
        htmlMusic.volume = Au.muted ? 0 : Au.vol.music * 0.7;
        var pr = htmlMusic.play(); if (pr && pr.catch) pr.catch(function () {});
      } catch (e) { htmlMusic = null; }
    }
  };
  // Money Bags' song: play key's file from `start` for `dur` seconds (fade in/out), then go back to the track that was playing.
  // Reports as currentMusic() === key while it plays. The WebAudio path uses start(when, offset, duration) so the end is exact; the
  // HTML-audio fallback seeks and stops on timeupdate. onDone (optional) is called when it returns to the level track.
  Au.playSegment = function (key, start, dur, back, onDone) {
    if (!unlocked) return false;
    var m = Au.music[key]; if (!m && canFetch) return false;
    var file = m ? m.file : key + '.mp3', url = 'assets/music/' + file;
    Au.stopMusic(0.5);
    curKey = key; var token = ++segToken; segActive = key; segBack = null; var tReq = ac ? ac.currentTime : 0;
    function finish() { if (segToken !== token || curKey !== key) return; curKey = null; cur = null; segActive = null; var nb = segBack || back; segBack = null; if (onDone) onDone(); if (nb) Au.playMusic(nb); }
    if (ac && canFetch) {
      getBuf(url, function (b) {
        if (segToken !== token || curKey !== key) return;
        if (ac.currentTime - tReq > 6) { finish(); return; } // the 3 MB file took too long to decode: skip the song rather than start it late
        var src = ac.createBufferSource(); src.buffer = b;
        var g = ac.createGain(), t0 = ac.currentTime, d = Math.min(dur, Math.max(1, b.duration - start));
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + 0.4); g.gain.setValueAtTime(1, t0 + Math.max(0.5, d - 1.2)); g.gain.linearRampToValueAtTime(0, t0 + d);
        src.connect(g); g.connect(bus.duck);
        src.onended = finish;
        src.start(0, start, d);
        cur = { src: src, g: g };
      });
    } else {
      try {
        var hm = htmlMusic = new Audio(url); hm.volume = Au.muted ? 0 : Au.vol.music * 0.7;
        hm.addEventListener('loadedmetadata', function () { try { hm.currentTime = start; } catch (e) {} });
        hm.addEventListener('timeupdate', function () { if (htmlMusic === hm && hm.currentTime >= start + dur) { hm.pause(); htmlMusic = null; finish(); } });
        hm.addEventListener('ended', function () { if (htmlMusic === hm) { htmlMusic = null; finish(); } });
        var pr = hm.play(); if (pr && pr.catch) pr.catch(function () {});
      } catch (e) { htmlMusic = null; }
    }
    return true;
  };
  var segToken = 0, segActive = null, segBack = null;
  Au.stopMusic = function (fade) {
    segToken++; segActive = null;
    curKey = null;
    if (cur && ac) {
      var c = cur; cur = null;
      try { c.g.gain.setTargetAtTime(0, ac.currentTime, (fade || 0.3) / 3); c.src.stop(ac.currentTime + (fade || 0.3) + 0.1); } catch (e) {}
    }
    if (htmlMusic) { try { htmlMusic.pause(); } catch (e) {} htmlMusic = null; }
  };
  Au.currentMusic = function () { return curKey; };
  Au.state = function () { return { ctx: ac ? ac.state : 'none', unlocked: unlocked, held: held, key: curKey, playing: !!(cur || htmlMusic), loading: loadingKey, want: wantKey }; }; // debug / tests
  var held = false; // true while the game is paused (do not let a tap resume the context)
  // music watchdog (every 1.5 s): if the context fell asleep (tab switch, phone lock, a pause that never resumed) wake it,
  // and if a track should be playing but nothing is (a decode that failed, a source the browser dropped) start it again.
  var wantKey = null;
  setInterval(function () {
    if (!unlocked || held || !ac || document.hidden) return;
    if (ac.state === 'suspended') { wake(); return; }
    if (segActive) return;
    if (curKey && !cur && !htmlMusic && loadingKey !== curKey) { var k = curKey; curKey = null; Au.playMusic(k); }
    else if (!curKey && wantKey && !cur && !htmlMusic && !loadingKey) { Au.playMusic(wantKey); }
  }, 1500);
  Au.want = function (key) { wantKey = key; }; // the track the current screen should have (main.js sets it on title / level start)
  var suspending = null; // the pending ac.suspend() promise: a resume() issued before it settles is lost, so resume after it
  function wake() {
    if (!ac || held) return;
    var r = function () { if (!held && ac.state === 'suspended') { try { ac.resume(); } catch (e) {} } };
    r(); setTimeout(r, 300); // now, and again in case a pending suspend swallowed it
    if (suspending) suspending.then(r, r); // and once more after the suspend settles
  }
  Au.suspend = function (on) {
    held = !!on; if (!ac) return;
    if (on) { var pr = null; try { pr = ac.suspend(); } catch (e) {} if (pr && pr.then) { suspending = pr.then(function () { suspending = null; }, function () { suspending = null; }); } }
    else if (unlocked) wake();
    if (htmlMusic) { if (on) htmlMusic.pause(); else { var p = htmlMusic.play(); if (p && p.catch) p.catch(function () {}); } }
  };
})();
