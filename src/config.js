/* Public settings for the shared TOP 10. Loaded before every other script (no inline script: the public copy runs under a
 * strict Content-Security-Policy). Nothing secret may ever go here: this file is served to every player.
 *
 * LEADERBOARD_URL: the "/exec" address of the Google Apps Script web app (see apps-script/README.md), for example
 *   'https://script.google.com/macros/s/AKfy.../exec'
 * While it is empty the game keeps a TOP 10 on THIS DEVICE only (localStorage) and labels it "This device". */
(function () {
  'use strict';
  window.UPTIME = window.UPTIME || {};
  window.UPTIME.Config = { LEADERBOARD_URL: 'https://script.google.com/macros/s/AKfycbzy2K8VLVaNAYVBm4mfFvjNgVDbAERl8chBsIZEtk1JDl3T1wG6mzVeMq3k-PcdOSDhrA/exec' };
})();

/* Phone detection (one rule for the whole game; read by main.js, ui.js, render3d.js).
 *   UPTIME.touch  = a touch device (coarse pointer or touch events), or ?phone=1 (test aid: forces the touch UI)
 *   UPTIME.phone  = touch AND a small screen (shorter side of the physical screen <= 600 CSS px: phones, not tablets or touch laptops)
 *                   ?phone=1 forces it on, ?phone=0 forces the old behaviour off (test aid / control). */
(function () {
  'use strict';
  var U = window.UPTIME, q = new URLSearchParams(location.search), ph = q.get('phone');
  var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window && navigator.maxTouchPoints > 0);
  var scr = Math.min(window.screen && screen.width || 9999, window.screen && screen.height || 9999);
  U.phoneParam = ph;
  U.touch = ph === '1' || coarse;
  U.phone = ph === '1' || (ph !== '0' && coarse && scr <= 600);
})();
