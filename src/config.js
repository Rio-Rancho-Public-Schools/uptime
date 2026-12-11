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
