/*! Lihka Games – Simple Visitor Tracker (Visitor + Device + City) */
(function () {
  'use strict';

  var ENDPOINT = 'PASTE_NEW_WEB_APP_URL_HERE'; // https://script.google.com/macros/s/XXXX/exec
  var TOKEN    = 'CHANGE_THIS_TO_YOUR_SECRET'; // must match TOKEN in Code.gs

  if (window.__lihkaSimpleTracker) return;
  window.__lihkaSimpleTracker = true;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  if (!ENDPOINT || ENDPOINT.indexOf('http') !== 0 || /PASTE_NEW_WEB_APP_URL_HERE/.test(ENDPOINT)) return;
  if (!TOKEN || TOKEN === 'CHANGE_THIS_TO_YOUR_SECRET') return;
  if (lsGet('lihka_consent') !== 'yes') return;
  if (lsGet('lk_ignore') === '1') return;

  var host = location.hostname;
  if (!host || host === 'localhost' || host === '127.0.0.1' || location.protocol === 'file:') return;

  var vid = lsGet('lk_vid');
  if (!vid) {
    vid = 'v_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    lsSet('lk_vid', vid);
  }

  var ua = navigator.userAgent || '';
  var device = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)
    ? 'Tablet'
    : (/Mobi|iPhone|iPod|Android/i.test(ua) ? 'Mobile' : 'Desktop');

  function getCity(cb) {
    try {
      var cached = JSON.parse(lsGet('lk_city_cache') || 'null');
      if (cached && cached.city && cached.exp > Date.now()) {
        cb(cached.city);
        return;
      }
    } catch (e) {}

    var done = false;
    function finish(city) {
      if (done) return;
      done = true;
      var cleanCity = String(city || 'Unknown').trim().slice(0, 60) || 'Unknown';
      lsSet('lk_city_cache', JSON.stringify({ city: cleanCity, exp: Date.now() + 6 * 3600 * 1000 }));
      cb(cleanCity);
    }

    var timer = setTimeout(function () { finish('Unknown'); }, 2000);

    fetch('https://ipwho.is/', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        clearTimeout(timer);
        if (d && d.success !== false && d.city) {
          finish(d.city);
        } else {
          return fetch('https://get.geojs.io/v1/ip/geo.json', { cache: 'no-store' })
            .then(function (r2) { return r2.json(); })
            .then(function (d2) { finish(d2 && d2.city ? d2.city : 'Unknown'); });
        }
      })
      .catch(function () {
        clearTimeout(timer);
        finish('Unknown');
      });
  }

  getCity(function (city) {
    var payload = JSON.stringify({
      t: TOKEN,
      vid: vid,
      device: device,
      city: city
    });

    try {
      fetch(ENDPOINT, {
        method: 'POST',
        mode: 'no-cors',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: payload
      });
    } catch (e) {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(ENDPOINT, new Blob([payload], { type: 'text/plain;charset=utf-8' }));
      }
    }
  });
})();
