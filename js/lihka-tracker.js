/*! Lihka Games – visitor tracker v5
 *  lihka.in  ->  Google Apps Script Web App (/exec)  ->  Google Sheet
 *
 *  - Runs only after the visitor accepted the consent banner (localStorage lihka_consent = yes)
 *  - Does NOT send or store the IP address (only city / state / country)
 *  - Never sends text typed into forms
 *
 *  Debug:  open any page with ?lkdebug=1   (turn off with ?lkdebug=0)
 *  Ignore your own device:  ?ignore=1      (undo with ?ignore=0)
 */
(function () {
  'use strict';

  /* ========= 1. SETTINGS – EDIT THESE TWO LINES ========= */
  var ENDPOINT = 'PASTE_YOUR_WEB_APP_URL_HERE';   // https://script.google.com/macros/s/XXXX/exec
  var TOKEN    = 'SAME_SECRET_AS_APPS_SCRIPT';    // must be identical to TOKEN in Apps Script
  /* ====================================================== */

  var GEO_WAIT_MS = 2500;   // max wait for location before sending the page view
  var MAX_EVENTS  = 60;     // safety limit per page load

  if (window.__lihkaTrackerLoaded) return;
  window.__lihkaTrackerLoaded = true;

  /* ---------- safe storage ---------- */
  var ls = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  var ss = {
    get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  };

  /* ---------- URL switches ---------- */
  var qs;
  try { qs = new URLSearchParams(location.search); } catch (e) { qs = { get: function () { return null; } }; }

  if (qs.get('lkdebug') === '1') ls.set('lk_debug', '1');
  if (qs.get('lkdebug') === '0') ls.del('lk_debug');
  var DEBUG = ls.get('lk_debug') === '1';

  if (qs.get('ignore') === '1') ls.set('lk_ignore', '1');
  if (qs.get('ignore') === '0') ls.del('lk_ignore');

  function log() {
    if (!DEBUG || !window.console) return;
    var a = ['[Lihka tracker]'];
    for (var i = 0; i < arguments.length; i++) a.push(arguments[i]);
    console.log.apply(console, a);
  }

  /* ---------- guards ---------- */
  if (!ENDPOINT || ENDPOINT.indexOf('http') !== 0 || /PASTE_YOUR/.test(ENDPOINT)) {
    if (window.console) console.warn('[Lihka tracker] ENDPOINT is not set in js/lihka-tracker.js – nothing will be recorded.');
    return;
  }
  if (!TOKEN || /SAME_SECRET/.test(TOKEN)) {
    if (window.console) console.warn('[Lihka tracker] TOKEN is not set in js/lihka-tracker.js – nothing will be recorded.');
    return;
  }
  if (ls.get('lk_ignore') === '1') {
    log('stopped: this device is ignored (lk_ignore=1). Use ?ignore=0 to undo');
    return;
  }
  var host = location.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || location.protocol === 'file:') {
    log('stopped: local test');
    return;
  }
  if (/\/admin\.html$/i.test(location.pathname)) {
    log('stopped: admin page');
    return;
  }

  function hasConsent() {
    return ls.get('lihka_consent') === 'yes';
  }

  if (!hasConsent()) {
    log('waiting: visitor has not accepted analytics (localStorage lihka_consent !== "yes")');
  }

  /* ---------- helpers ---------- */
  function clean(t, n) {
    return String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, n || 120);
  }
  function rid(p) {
    return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ---------- visitor / session ids ---------- */
  var vid = ls.get('lk_vid'), isNew = false;
  if (!vid) { vid = rid('v_'); ls.set('lk_vid', vid); isNew = true; }
  var sid = ss.get('lk_sid');
  if (!sid) { sid = rid('s_'); ss.set('lk_sid', sid); }

  /* ---------- device info ---------- */
  var ua = navigator.userAgent || '';
  var device = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua) ? 'Tablet'
             : /Mobi|iPhone|iPod|Android/i.test(ua) ? 'Mobile' : 'Desktop';

  var os = 'Other', m;
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) { m = ua.match(/Android\s([\d.]+)/); os = 'Android' + (m ? ' ' + m[1].split('.')[0] : ''); }
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  var browser = 'Other';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Firefox|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Chrome|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Safari/i.test(ua)) browser = 'Safari';

  var tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  var screenSize = (window.screen ? screen.width + 'x' + screen.height : '');
  var lang = navigator.language || '';

  /* ---------- referrer / utm ---------- */
  var referrer = 'Direct';
  try {
    if (document.referrer) {
      var ru = new URL(document.referrer);
      referrer = (ru.hostname === location.hostname) ? 'Internal' : ru.hostname.replace(/^www\./, '');
    }
  } catch (e) {}
  var utm = clean(qs.get('utm_source') || '', 60);

  /* ---------- location ---------- */
  var tzCountry = {
    'Asia/Kolkata': 'India', 'Asia/Calcutta': 'India',
    'America/New_York': 'United States', 'America/Chicago': 'United States', 'America/Denver': 'United States',
    'America/Los_Angeles': 'United States', 'America/Phoenix': 'United States', 'America/Anchorage': 'United States',
    'America/Toronto': 'Canada', 'America/Vancouver': 'Canada',
    'Europe/London': 'United Kingdom', 'Europe/Berlin': 'Germany', 'Europe/Paris': 'France',
    'Europe/Madrid': 'Spain', 'Europe/Rome': 'Italy', 'Europe/Amsterdam': 'Netherlands', 'Europe/Moscow': 'Russia',
    'Asia/Dubai': 'United Arab Emirates', 'Asia/Karachi': 'Pakistan', 'Asia/Dhaka': 'Bangladesh',
    'Asia/Kathmandu': 'Nepal', 'Asia/Colombo': 'Sri Lanka', 'Asia/Singapore': 'Singapore',
    'Asia/Jakarta': 'Indonesia', 'Asia/Manila': 'Philippines', 'Asia/Bangkok': 'Thailand',
    'Asia/Tokyo': 'Japan', 'Asia/Seoul': 'South Korea', 'Asia/Shanghai': 'China', 'Asia/Riyadh': 'Saudi Arabia',
    'Australia/Sydney': 'Australia', 'Australia/Melbourne': 'Australia',
    'Africa/Lagos': 'Nigeria', 'Africa/Johannesburg': 'South Africa', 'Africa/Cairo': 'Egypt',
    'America/Sao_Paulo': 'Brazil', 'America/Mexico_City': 'Mexico'
  };

  function codeToCountry(c) {
    try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch (e) { return c; }
  }

  var providers = [
    { url: 'https://ipwho.is/', map: function (j) {
        if (j.success === false) throw new Error('ipwho.is failed');
        return { country: j.country, state: j.region, city: j.city };
    } },
    { url: 'https://get.geojs.io/v1/ip/geo.json', map: function (j) {
        return { country: j.country, state: j.region, city: j.city };
    } },
    { url: 'https://ipapi.co/json/', map: function (j) {
        if (j.error) throw new Error('ipapi failed');
        return { country: j.country_name, state: j.region, city: j.city };
    } },
    { url: 'https://api.country.is/', map: function (j) {
        return { country: j.country ? codeToCountry(j.country) : '', state: '', city: '' };
    } }
  ];

  function fetchJSON(url) {
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, 3000);
    return fetch(url, { cache: 'no-store', credentials: 'omit', signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        clearTimeout(to);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }, function (e) { clearTimeout(to); throw e; });
  }

  function readGeoCache() {
    try {
      var g = JSON.parse(ls.get('lk_geo') || 'null');
      if (g && g.country && g.t && (Date.now() - g.t) < 6 * 3600 * 1000) return g;
    } catch (e) {}
    return null;
  }

  var geo = readGeoCache();
  var geoFromCache = !!geo;
  if (!geo) geo = { country: tzCountry[tz] || 'Unknown', state: '', city: '', src: 'timezone' };

  function loadGeo() {
    var i = 0;
    function next() {
      if (i >= providers.length) return Promise.reject(new Error('all location providers failed'));
      var p = providers[i++];
      return fetchJSON(p.url).then(function (j) {
        var r = p.map(j) || {};
        if (!r.country) throw new Error('no country from ' + p.url);
        geo = { country: clean(r.country, 60), state: clean(r.state, 60), city: clean(r.city, 60), src: p.url, t: Date.now() };
        ls.set('lk_geo', JSON.stringify(geo));
        log('location from', p.url, '→', geo.city + ', ' + geo.state + ', ' + geo.country);
        return geo;
      }).catch(function (e) {
        log('location provider failed:', p.url, e && e.message);
        return next();
      });
    }
    return next();
  }

  var geoReady = geoFromCache
    ? Promise.resolve(geo)
    : Promise.race([loadGeo().catch(function (e) { log(e.message); }), delay(GEO_WAIT_MS)]);

  if (geoFromCache) log('location from cache →', geo.city + ', ' + geo.state + ', ' + geo.country);

  /* ---------- sending (keys match Apps Script buildRow) ---------- */
  var sentCount = 0;

  function buildPayload(event, d) {
    d = d || {};
    return {
      t: TOKEN,
      event: event,
      app: clean(d.app, 80),
      target: clean(d.target, 300),
      page: location.pathname,
      title: clean(document.title, 120),
      vid: vid,
      sid: sid,
      nv: (event === 'pageview' && isNew) ? 'Yes' : 'No',
      country: geo.country || '',
      region: geo.state || '',
      city: geo.city || '',
      tz: tz,
      device: device,
      os: os,
      browser: browser,
      screen: screenSize,
      lang: lang,
      ref: referrer,
      utm: utm,
      value: (d.value === undefined || d.value === null) ? '' : d.value,
      detail: clean(d.detail, 100)
    };
  }

  function send(event, d) {
    if (!hasConsent()) { log('skipped (no consent):', event); return; }
    if (sentCount >= MAX_EVENTS) { log('limit reached, skipped', event); return; }
    sentCount++;
    var body = JSON.stringify(buildPayload(event, d));
    log('sending →', event, '|', (geo.city ? geo.city + ', ' : '') + geo.country, d && d.app ? '| app: ' + d.app : '');

    function beacon() {
      try {
        if (navigator.sendBeacon) {
          var ok = navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain;charset=utf-8' }));
          log('beacon fallback', ok ? 'queued' : 'refused', '→', event);
        }
      } catch (e) { log('beacon error', e && e.message); }
    }

    try {
      fetch(ENDPOINT, {
        method: 'POST',
        mode: 'no-cors',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: body
      }).then(function () {
        log('sent OK →', event, '(check Live_Feed in the Sheet)');
      }, function (err) {
        log('fetch failed →', event, err && err.message);
        beacon();
      });
    } catch (e) {
      log('fetch error →', e && e.message);
      beacon();
    }
  }

  /* ---------- page view (sent once, never lost) ---------- */
  var pvSent = false;
  function sendPageview() {
    if (!hasConsent() || pvSent) return;
    pvSent = true;
    send('pageview');
  }

  geoReady.then(function () {
    if (hasConsent()) {
      log('started on', location.pathname);
      sendPageview();
    }
  });

  /* Support consent granted dynamically on the current page */
  window.addEventListener('storage', function (e) {
    if (e && e.key === 'lihka_consent' && e.newValue === 'yes') sendPageview();
  });
  document.addEventListener('lihka:consent-accepted', function () {
    sendPageview();
  });

  /* ---------- time on page (active time, sent once) ---------- */
  var activeMs = 0;
  var lastTick = (document.visibilityState === 'hidden') ? 0 : Date.now();
  var timeSent = false;

  function pauseClock()  { if (lastTick) { activeMs += Date.now() - lastTick; lastTick = 0; } }
  function resumeClock() { if (!lastTick) lastTick = Date.now(); }
  function flushTime() {
    sendPageview();
    if (!hasConsent() || timeSent) return;
    pauseClock();
    var secs = Math.round(activeMs / 1000);
    if (secs < 1) return;
    timeSent = true;
    send('time_on_page', { value: Math.min(secs, 1800) });
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flushTime(); else resumeClock();
  });
  window.addEventListener('pagehide', flushTime);

  /* ---------- scroll depth ---------- */
  var marks = { 25: 0, 50: 0, 75: 0, 100: 0 }, ticking = false;
  function checkScroll() {
    ticking = false;
    var de = document.documentElement, b = document.body;
    var total = Math.max(de.scrollHeight, b ? b.scrollHeight : 0) - de.clientHeight;
    if (total < 50) return;
    var pct = ((window.pageYOffset || de.scrollTop || 0) / total) * 100;
    [25, 50, 75, 100].forEach(function (mk) {
      var need = mk === 100 ? 98 : mk;
      if (pct >= need && !marks[mk]) { marks[mk] = 1; send('scroll', { value: mk }); }
    });
  }
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    (window.requestAnimationFrame || function (f) { setTimeout(f, 100); })(checkScroll);
  }, { passive: true });

  /* ---------- clicks ---------- */
  function appNameFrom(el) {
    if (!el || !el.closest) return '';
    var h = el.closest('[data-app]');
    if (h) return clean(h.getAttribute('data-app'), 80);
    var card = el.closest('.app-card, .card, article, li, section');
    if (card) {
      var hd = card.querySelector('h1, h2, h3, h4');
      if (hd) return clean(hd.textContent, 80);
    }
    return '';
  }

  var lastKey = '', lastAt = 0;
  function duplicate(key) {
    var now = Date.now();
    if (key === lastKey && now - lastAt < 600) return true;
    lastKey = key; lastAt = now;
    return false;
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var tracked = t.closest('[data-track]');
    var a = t.closest('a[href]');
    var href = a ? (a.getAttribute('href') || '') : '';
    var url = null;

    if (a && href && !/^(#|javascript:)/i.test(href)) {
      try { url = new URL(a.href, location.href); } catch (err) { url = null; }
    }

    /* 1) app links (Play Store, APK, app-detail page) */
    if (url) {
      var isPlay   = /(^|\.)play\.google\.com$/i.test(url.hostname) || /^market:/i.test(href);
      var isApk    = /\.apk$/i.test(url.pathname);
      var isDetail = url.hostname === location.hostname && /app-detail\.html$/i.test(url.pathname);
      if (isPlay || isApk || isDetail) {
        var app = appNameFrom(a);
        if (!app && isPlay) app = clean(url.searchParams.get('id') || '', 80);
        if (!duplicate('app|' + url.href)) {
          send('app_click', {
            app: app,
            target: url.href,
            detail: tracked ? tracked.getAttribute('data-track') : (isPlay ? 'Play Store' : isApk ? 'APK' : 'Details page')
          });
        }
        return;
      }
    }

    /* 2) any element with data-track */
    if (tracked) {
      var label = clean(tracked.getAttribute('data-track'), 80) || clean(tracked.textContent, 80);
      if (!duplicate('btn|' + label)) {
        send('button_click', { app: appNameFrom(tracked), target: url ? url.href : '', detail: label });
      }
      return;
    }

    /* 3) mailto / tel */
    if (a && /^(mailto:|tel:)/i.test(href)) {
      if (!duplicate('contact|' + href)) {
        send('contact_click', { target: href.split('?')[0], detail: /^tel:/i.test(href) ? 'Phone' : 'Email' });
      }
      return;
    }

    /* 4) links to other websites */
    if (url && /^https?:$/i.test(url.protocol) && url.hostname !== location.hostname) {
      if (!duplicate('out|' + url.href)) {
        send('outbound_click', { app: appNameFrom(a), target: url.href, detail: url.hostname.replace(/^www\./, '') });
      }
    }
  }, true);

  /* ---------- form submit (field values are never sent) ---------- */
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f || !f.getAttribute) return;
    var name = f.id || f.getAttribute('name') || f.getAttribute('action') || 'form';
    send('form_submit', { detail: name });
  }, true);

  /* ---------- manual test: LihkaTrack('my_test', {detail:'hello'}) ---------- */
  window.LihkaTrack = function (event, data) {
    send(clean(event, 40) || 'custom', data || {});
  };
})();
