/*  Lihka Games – visitor analytics → Google Sheet  (v2) */
(function () {
  'use strict';
  var ENDPOINT = 'PASTE_YOUR_WEB_APP_URL_HERE';       // https://script.google.com/macros/s/.../exec
  var TOKEN    = 'SAME_SECRET_AS_APPS_SCRIPT';
  var MAX_EVENTS = 60, count = 0;

  /* --- skip: your own visits, localhost, admin page --- */
  try {
    var qs = new URLSearchParams(location.search);
    if (qs.get('ignore') === '1') localStorage.setItem('lk_ignore', '1');
    if (qs.get('ignore') === '0') localStorage.removeItem('lk_ignore');
    if (localStorage.getItem('lk_ignore') === '1') return;
  } catch (e) {}
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  if (/admin\.html$/i.test(location.pathname)) return;

  /* --- ids --- */
  function uid() {
    var u = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
          var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
    return u.replace(/-/g, '').slice(0, 12);
  }
  function getId(storage, key) {
    try {
      var v = window[storage].getItem(key);
      if (v) return { id: v, isNew: false };
      v = uid(); window[storage].setItem(key, v); return { id: v, isNew: true };
    } catch (e) { return { id: uid(), isNew: true }; }
  }
  var visitor = getId('localStorage', 'lk_vid');
  var session = getId('sessionStorage', 'lk_sid');

  /* --- device info --- */
  var ua = navigator.userAgent;
  var device = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua) ? 'Tablet'
             : /Mobi|iPhone|iPod|Android/i.test(ua) ? 'Mobile' : 'Desktop';
  var os = /Windows/i.test(ua) ? 'Windows' : /Android/i.test(ua) ? 'Android'
         : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Mac OS X/i.test(ua) ? 'macOS'
         : /CrOS/i.test(ua) ? 'ChromeOS' : /Linux/i.test(ua) ? 'Linux' : 'Other';
  var browser = /SamsungBrowser/i.test(ua) ? 'Samsung Internet' : /Edg\//i.test(ua) ? 'Edge'
              : /OPR\/|Opera/i.test(ua) ? 'Opera' : /Firefox|FxiOS/i.test(ua) ? 'Firefox'
              : /Chrome|CriOS/i.test(ua) ? 'Chrome' : /Safari/i.test(ua) ? 'Safari' : 'Other';
  var screenSize = (screen.width || 0) + 'x' + (screen.height || 0);

  var refDomain = 'Direct';
  try {
    if (document.referrer) {
      var h = new URL(document.referrer).hostname.replace(/^www\./, '');
      refDomain = (h === location.hostname.replace(/^www\./, '')) ? 'Internal' : h;
    }
  } catch (e) {}
  var utm = '';
  try { utm = new URLSearchParams(location.search).get('utm_source') || ''; } catch (e) {}

  /* --- approximate location (IP based; the IP itself is NOT stored) --- */
  var tzName = '';
  try { tzName = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  var geo = { country: '', region: '', city: '', tz: tzName }, geoReady = false;

  function getJSON(url, ms) {
    var ctl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 3500);
    return fetch(url, { signal: ctl ? ctl.signal : undefined, cache: 'no-store' })
      .then(function (r) { clearTimeout(t); if (!r.ok) throw 0; return r.json(); });
  }
  function countryName(code) {
    try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code; }
    catch (e) { return code; }
  }
  var providers = [
    { url: 'https://ipwho.is/', map: function (d) {
        if (!d || d.success === false || !d.country) return null;
        return { country: d.country, region: d.region, city: d.city, tz: d.timezone && d.timezone.id }; } },
    { url: 'https://get.geojs.io/v1/ip/geo.json', map: function (d) {
        if (!d || !d.country) return null;
        return { country: d.country, region: d.region, city: d.city, tz: d.timezone }; } },
    { url: 'https://ipapi.co/json/', map: function (d) {
        if (!d || d.error || !d.country_name) return null;
        return { country: d.country_name, region: d.region, city: d.city, tz: d.timezone }; } },
    { url: 'https://api.country.is/', map: function (d) {          // country only
        if (!d || !d.country) return null;
        return { country: countryName(d.country), region: '', city: '', tz: '' }; } }
  ];
  var tzCountry = { 'Asia/Kolkata': 'India', 'Asia/Calcutta': 'India', 'Asia/Dubai': 'United Arab Emirates',
    'Asia/Karachi': 'Pakistan', 'Asia/Dhaka': 'Bangladesh', 'Asia/Kathmandu': 'Nepal',
    'Asia/Colombo': 'Sri Lanka', 'Europe/London': 'United Kingdom', 'America/New_York': 'United States',
    'America/Chicago': 'United States', 'America/Los_Angeles': 'United States', 'Asia/Singapore': 'Singapore' };

  function lookup(i) {
    if (i >= providers.length) return Promise.resolve(null);
    return getJSON(providers[i].url).then(function (d) {
      var g = providers[i].map(d);
      if (!g) throw 0;
      return g;
    }).catch(function () { return lookup(i + 1); });
  }
  var geoPromise = (function () {
    try {
      var c = sessionStorage.getItem('lk_geo');
      if (c) { geo = JSON.parse(c); geoReady = true; return Promise.resolve(); }
    } catch (e) {}
    return Promise.race([
      lookup(0),
      new Promise(function (res) { setTimeout(function () { res(null); }, 7000); })   // never wait more than 7s
    ]).then(function (g) {
      if (g) {
        geo = { country: g.country || '', region: g.region || '', city: g.city || '', tz: g.tz || tzName };
      } else if (tzCountry[tzName]) {
        geo = { country: tzCountry[tzName], region: '', city: '', tz: tzName };     // last-resort fallback
      }
      if (geo.country) { try { sessionStorage.setItem('lk_geo', JSON.stringify(geo)); } catch (e) {} }
    }).catch(function () {}).then(function () { geoReady = true; });
  })();

  /* --- sending --- */
  function build(event, o) {
    o = o || {};
    return {
      t: TOKEN, event: event,
      app: o.app || '', target: o.target || '', detail: o.detail || '',
      value: (o.value == null ? '' : o.value),
      page: location.pathname, title: document.title,
      vid: visitor.id, sid: session.id, nv: visitor.isNew ? 'Yes' : 'No',
      country: geo.country, region: geo.region, city: geo.city, tz: geo.tz,
      device: device, os: os, browser: browser, screen: screenSize,
      lang: navigator.language || '', ref: refDomain, utm: utm
    };
  }
  function post(p, beacon) {
    var body = JSON.stringify(p);
    try {
      if (beacon && navigator.sendBeacon &&
          navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain;charset=UTF-8' }))) return;
    } catch (e) {}
    try {
      fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: body }).catch(function () {});
    } catch (e) {}
  }
  function track(event, o, now) {
    if (count++ >= MAX_EVENTS) return;
    if (now || geoReady) post(build(event, o), true);
    else geoPromise.then(function () { post(build(event, o), false); });
  }
  window.LihkaTrack = function (event, data) { track(event, data); };

  /* --- page view --- */
  var pageApp = '';
  try {
    var q = new URLSearchParams(location.search);
    pageApp = (document.body && document.body.getAttribute('data-app')) ||
              q.get('app') || q.get('name') || q.get('id') || '';
  } catch (e) {}
  track('pageview', { app: pageApp });

  /* --- clicks --- */
  function guessName(el, fallback) {
    var card = el.closest('.app-card,.game-card,.card,article,li,section');
    var hd = card && card.querySelector('h1,h2,h3,h4,.app-title,.title');
    var txt = hd ? hd.textContent : (el.getAttribute('aria-label') || el.title || el.textContent || '');
    txt = (txt || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    return txt || fallback || '';
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('a,button,[data-track]') : null;
    if (!el) return;
    var href = el.href || '';
    var holder = el.closest('[data-app]');
    var app = holder ? holder.getAttribute('data-app') : '';

    if (el.hasAttribute('data-track')) {                      // explicit buttons first
      track('button_click', { app: app, detail: el.getAttribute('data-track') });
      return;
    }
    if (/play\.google\.com\/store\/apps\/details/i.test(href)) {
      var id = ''; try { id = new URL(href).searchParams.get('id') || ''; } catch (x) {}
      track('app_click', { app: app || guessName(el, id), target: href, detail: 'play_store' });
    } else if (/\.apk(\?|$)/i.test(href)) {
      track('app_click', { app: app || guessName(el), target: href, detail: 'apk_download' });
    } else if (/app-detail/i.test(href)) {
      var pa = ''; try { var u = new URL(href); pa = u.searchParams.get('app') || u.searchParams.get('name') || u.searchParams.get('id') || ''; } catch (x) {}
      track('app_click', { app: app || guessName(el, pa), target: href, detail: 'app_page' });
    } else if (/^(mailto|tel):/i.test(href)) {
      track('contact_click', { target: href, detail: href.split(':')[0] });
    } else if (href && /^https?:/i.test(href) && el.hostname !== location.hostname) {
      track('outbound_click', { app: app, target: href, detail: el.hostname });
    }
  }, true);

  document.addEventListener('submit', function (e) {
    var f = e.target || {};
    track('form_submit', { detail: f.id || f.name || 'form' }, true);
  }, true);

  /* --- scroll depth --- */
  var hit = {}, st = null;
  window.addEventListener('scroll', function () {
    if (st) return;
    st = setTimeout(function () {
      st = null;
      var d = document.documentElement, max = d.scrollHeight - d.clientHeight;
      if (max <= 0) return;
      var pct = Math.round((window.pageYOffset / max) * 100);
      [25, 50, 75, 100].forEach(function (m) {
        if (pct >= m && !hit[m]) { hit[m] = 1; track('scroll', { value: m, detail: m + '%' }); }
      });
    }, 300);
  }, { passive: true });

  /* --- time on page (active seconds) --- */
  var active = 0, last = Date.now(), visible = !document.hidden;
  function flush() {
    if (visible) active += Date.now() - last;
    last = Date.now();
    var sec = Math.round(active / 1000);
    if (sec > 0) track('time_on_page', { value: sec }, true);
    active = 0;
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { flush(); visible = false; }
    else { visible = true; last = Date.now(); }
  });
  window.addEventListener('pagehide', function () { if (visible) { flush(); visible = false; } });
})();
