/*****************************************************************
 *  LIHKA GAMES ANALYTICS – Google Apps Script (complete, v3)
 *  Website (lihka-tracker.js) → this Web App → Google Sheet
 *****************************************************************/

var TOKEN    = 'CHANGE_THIS_TO_YOUR_SECRET';   // must be EXACTLY the same as TOKEN in js/lihka-tracker.js
var TIMEZONE = 'Asia/Kolkata';                 // all times in the Sheet use this time zone
var RAW      = 'Raw_Data';
var TS_FMT   = 'dd mmm yyyy, hh:mm:ss AM/PM';

var HEADERS = ['Timestamp','Date','Hour','Event','App','Target URL','Page','Page Title',
  'Visitor ID','Session ID','New Visitor','Country','State','City','Timezone',
  'Device','OS','Browser','Screen','Language','Referrer','UTM Source','Value','Detail'];

/* ================================================================
 *  1. RECEIVE DATA FROM THE WEBSITE
 * ================================================================ */
function doPost(e) {
  if (!e || !e.postData) {                       // happens if you click Run on doPost in the editor
    Logger.log('Run testWrite instead. doPost only works when called by the website.');
    return out('no data');
  }
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    var d = JSON.parse(e.postData.contents);
    if (d.t !== TOKEN) return out('forbidden');
    lock.waitLock(15000);
    locked = true;

    var ss = SpreadsheetApp.getActive();
    var sh = ss.getSheetByName(RAW) || setupRaw(ss);
    sh.appendRow(buildRow(d, new Date(), ss.getSpreadsheetTimeZone()));
    return out('ok');
  } catch (err) {
    Logger.log('doPost error: ' + err);
    return out('error');
  } finally {
    if (locked) { try { lock.releaseLock(); } catch (x) {} }
  }
}

function doGet() { return out('Lihka analytics is running'); }
function out(t)  { return ContentService.createTextOutput(t); }

function buildRow(d, when, tz) {
  var day  = Utilities.parseDate(Utilities.formatDate(when, tz, 'yyyy-MM-dd'), tz, 'yyyy-MM-dd');
  var hour = Utilities.formatDate(when, tz, 'HH') + ':00';
  var val  = (d.value === '' || d.value == null) ? '' : (Number(d.value) || 0);
  return [
    when, day, hour,
    s(d.event, 40), s(d.app, 80), s(d.target, 300), s(d.page, 150), s(d.title, 120),
    s(d.vid, 30), s(d.sid, 30), s(d.nv, 5),
    s(d.country, 60), s(d.region, 60), s(d.city, 60), s(d.tz, 50),
    s(d.device, 20), s(d.os, 30), s(d.browser, 30), s(d.screen, 20), s(d.lang, 20),
    s(d.ref, 100), s(d.utm, 60), val, s(d.detail, 100)
  ];
}

function s(v, n) {                       // trim + block formula injection
  v = String(v == null ? '' : v).slice(0, n || 200);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

/* ================================================================
 *  2. MENU
 * ================================================================ */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('📊 Lihka Analytics')
    .addItem('Rebuild dashboard + location sheets', 'setupDashboard')
    .addItem('Rebuild Locations & Live_Feed only', 'setupLocationSheets')
    .addSeparator()
    .addItem('Add fake test data', 'addTestData')
    .addItem('Remove fake test data', 'removeTestData')
    .addToUi();
}

/* ================================================================
 *  3. RAW DATA SHEET
 * ================================================================ */
function setupRaw(ss) {
  ss = ss || SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(RAW) || ss.insertSheet(RAW);
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS])
    .setBackground('#1a73e8').setFontColor('#ffffff').setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.getRange('A2:A').setNumberFormat(TS_FMT);       // full date + time
  sh.getRange('B2:B').setNumberFormat('yyyy-mm-dd');
  sh.getRange('C2:C').setNumberFormat('@');          // keep "14:00" as text
  sh.setColumnWidths(1, HEADERS.length, 120);
  sh.setColumnWidth(1, 190);
  return sh;
}

/* ================================================================
 *  4. DASHBOARD (KPIs + 12 charts + latest activity)
 * ================================================================ */
function setupDashboard() {
  var ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TIMEZONE);
  setupRaw(ss);

  var s1 = ss.getSheetByName('Sheet1');                       // remove empty default sheet
  if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s1);

  var calc = ss.getSheetByName('Calc') || ss.insertSheet('Calc');
  calc.showSheet();
  calc.clear();
  var dash = ss.getSheetByName('Dashboard') || ss.insertSheet('Dashboard', 0);
  dash.getCharts().forEach(function (c) { dash.removeChart(c); });
  dash.getRange(1, 1, dash.getMaxRows(), dash.getMaxColumns()).breakApart();
  dash.clear();
  dash.setHiddenGridlines(true);
  dash.setColumnWidths(1, 15, 98);

  var R = 'Raw_Data!A:X';
  function Q(q) { return '=IFERROR(QUERY(' + R + ',"' + q + '",1),{"No data yet",0})'; }

  /* ---- calc: last 30 days ---- */
  calc.getRange('A1:C1').setValues([['Date', 'Page Views', 'Unique Visitors']]);
  for (var i = 0; i < 30; i++) {
    var r = i + 2;
    calc.getRange(r, 1).setFormula('=TODAY()-' + (29 - i)).setNumberFormat('dd mmm');
    calc.getRange(r, 2).setFormula('=COUNTIFS(Raw_Data!D:D,"pageview",Raw_Data!B:B,A' + r + ')');
    calc.getRange(r, 3).setFormula('=IFERROR(COUNTA(UNIQUE(FILTER(Raw_Data!I:I,Raw_Data!B:B=A' + r + ',Raw_Data!D:D="pageview"))),0)');
  }

  /* ---- calc: summary tables ---- */
  var T = {
    countries: ['E1',  "select L, count(D) where D='pageview' and L<>'' group by L order by count(D) desc limit 10 label L 'Country', count(D) 'Visits'"],
    cities:    ['H1',  "select N, count(D) where D='pageview' and N<>'' group by N order by count(D) desc limit 10 label N 'City', count(D) 'Visits'"],
    apps:      ['K1',  "select E, count(D) where D='app_click' and E<>'' group by E order by count(D) desc limit 10 label E 'App', count(D) 'Clicks'"],
    device:    ['N1',  "select P, count(D) where D='pageview' and P<>'' group by P order by count(D) desc label P 'Device', count(D) 'Visits'"],
    browser:   ['Q1',  "select R, count(D) where D='pageview' and R<>'' group by R order by count(D) desc label R 'Browser', count(D) 'Visits'"],
    os:        ['T1',  "select Q, count(D) where D='pageview' and Q<>'' group by Q order by count(D) desc label Q 'OS', count(D) 'Visits'"],
    source:    ['W1',  "select U, count(D) where D='pageview' and U<>'' and U<>'Internal' group by U order by count(D) desc limit 8 label U 'Source', count(D) 'Visits'"],
    hours:     ['Z1',  "select C, count(D) where D='pageview' and C<>'' group by C order by C label C 'Hour', count(D) 'Visits'"],
    pages:     ['AC1', "select G, count(D) where D='pageview' and G<>'' group by G order by count(D) desc limit 10 label G 'Page', count(D) 'Views'"],
    events:    ['AF1', "select D, count(D) where D<>'' group by D order by count(D) desc label D 'Event', count(D) 'Count'"]
  };
  Object.keys(T).forEach(function (k) { calc.getRange(T[k][0]).setFormula(Q(T[k][1])); });

  /* ---- title ---- */
  dash.getRange('A1:O1').merge().setValue('🎮  LIHKA GAMES — Website Analytics')
      .setBackground('#1a73e8').setFontColor('#ffffff').setFontSize(20).setFontWeight('bold')
      .setVerticalAlignment('middle').setHorizontalAlignment('center');
  dash.setRowHeight(1, 50);
  dash.getRange('A2:O2').merge()
      .setFormula('="Live data from lihka.in  •  Last activity: "&IFERROR(TEXT(MAX(Raw_Data!A2:A),"dd mmm yyyy, hh:mm AM/PM"),"none yet")&" (India time)"')
      .setFontColor('#5f6368').setFontStyle('italic').setHorizontalAlignment('center');

  /* ---- KPI cards ---- */
  var kpis = [
    ['TOTAL PAGE VIEWS',  '=COUNTIF(Raw_Data!D:D,"pageview")'],
    ['UNIQUE VISITORS',   '=IFERROR(COUNTA(UNIQUE(FILTER(Raw_Data!I2:I,Raw_Data!D2:D="pageview"))),0)'],
    ['VISITS TODAY',      '=COUNTIFS(Raw_Data!D:D,"pageview",Raw_Data!B:B,TODAY())'],
    ['TOTAL APP CLICKS',  '=COUNTIF(Raw_Data!D:D,"app_click")'],
    ['AVG TIME PER PAGE', '=IFERROR(ROUND(SUMIF(Raw_Data!D:D,"time_on_page",Raw_Data!W:W)/COUNTIF(Raw_Data!D:D,"pageview"),0)&" sec","0 sec")'],
    ['APP CLICKS TODAY',  '=COUNTIFS(Raw_Data!D:D,"app_click",Raw_Data!B:B,TODAY())'],
    ['COUNTRIES REACHED', '=IFERROR(COUNTA(UNIQUE(FILTER(Raw_Data!L2:L,Raw_Data!L2:L<>""))),0)'],
    ['TOP APP',           '=IFERROR(Calc!K2,"-")'],
    ['TOP COUNTRY',       '=IFERROR(Calc!E2,"-")'],
    ['MOBILE VISITORS',   '=IFERROR(TEXT(COUNTIFS(Raw_Data!D:D,"pageview",Raw_Data!P:P,"Mobile")/COUNTIF(Raw_Data!D:D,"pageview"),"0%"),"0%")']
  ];
  var colors = ['#e8f0fe', '#e6f4ea', '#fef7e0', '#fce8e6', '#f3e8fd'];
  kpis.forEach(function (k, i) {
    var r = 3 + Math.floor(i / 5) * 3, c = 1 + (i % 5) * 3, bg = colors[i % 5];
    dash.getRange(r, c, 1, 3).merge().setValue(k[0]).setFontSize(9).setFontWeight('bold')
        .setFontColor('#5f6368').setHorizontalAlignment('center').setBackground(bg);
    dash.getRange(r + 1, c, 1, 3).merge().setFormula(k[1]).setFontSize(22).setFontWeight('bold')
        .setFontColor('#202124').setHorizontalAlignment('center').setVerticalAlignment('middle').setBackground(bg);
    dash.getRange(r, c, 2, 3).setBorder(true, true, true, true, false, false, '#ffffff', SpreadsheetApp.BorderStyle.SOLID_THICK);
    dash.setRowHeight(r + 1, 44);
  });

  /* ---- charts ---- */
  var CT = Charts.ChartType;
  var palette = ['#1a73e8', '#34a853', '#fbbc04', '#ea4335', '#a142f4', '#00acc1', '#ff7043', '#9e9d24'];
  var list = [
    [CT.LINE,   'A1:C31',   '📈 Visitors – Last 30 Days'],
    [CT.COLUMN, 'E1:F11',   '🌍 Top Countries'],
    [CT.COLUMN, 'K1:L11',   '🎮 Most Clicked Apps'],
    [CT.BAR,    'H1:I11',   '📍 Top Cities'],
    [CT.PIE,    'N1:O5',    '📱 Device Type'],
    [CT.PIE,    'Q1:R8',    '🌐 Browsers'],
    [CT.PIE,    'T1:U8',    '💻 Operating Systems'],
    [CT.COLUMN, 'W1:X9',    '🔗 Traffic Sources'],
    [CT.COLUMN, 'Z1:AA25',  '🕒 Visits by Hour of Day'],
    [CT.BAR,    'AC1:AD11', '📄 Top Pages'],
    [CT.COLUMN, 'AF1:AG10', '⚡ Events Tracked'],
    [CT.GEO,    'E1:F11',   '🗺️ Visitor Map']
  ];
  list.forEach(function (c, i) {
    try {
      var row = 10 + 15 * Math.floor(i / 3), col = 1 + 5 * (i % 3);
      var b = dash.newChart().setChartType(c[0]).addRange(calc.getRange(c[1])).setNumHeaders(1)
        .setPosition(row, col, 5, 5)
        .setOption('title', c[2]).setOption('width', 480).setOption('height', 290)
        .setOption('colors', palette)
        .setOption('titleTextStyle', { fontSize: 14, bold: true });
      if (c[0] === CT.PIE) b.setOption('pieHole', 0.45).setOption('legend', { position: 'right' });
      else if (c[0] === CT.LINE) b.setOption('curveType', 'function').setOption('legend', { position: 'bottom' }).setOption('pointSize', 4);
      else if (c[0] !== CT.GEO) b.setOption('legend', { position: 'none' });
      dash.insertChart(b.build());
    } catch (e) { Logger.log('chart skipped: ' + c[2] + ' ' + e); }
  });

  /* ---- latest 25 activities (with State) ---- */
  dash.getRange('A71:O71').merge().setValue('🕵️ Latest 25 Activities (full list in the Live_Feed sheet)')
      .setFontWeight('bold').setFontSize(14).setBackground('#f1f3f4');
  var latest = "select A,D,E,G,L,M,N,P,R order by A desc limit 25 " +
               "label A 'Time', D 'Event', E 'App', G 'Page', L 'Country', M 'State', N 'City', P 'Device', R 'Browser'";
  dash.getRange('A72').setFormula('=IFERROR(QUERY(' + R + ',"' + latest + '",1),"No data yet")');
  dash.getRange('A72:I72').setBackground('#1a73e8').setFontColor('#ffffff').setFontWeight('bold');
  dash.getRange('A73:A97').setNumberFormat('dd mmm, HH:mm');

  calc.hideSheet();
  setupLocationSheets();
  dash.activate();
}

/* ================================================================
 *  5. LOCATIONS + LIVE FEED SHEETS  (time, country, state, city)
 * ================================================================ */
function setupLocationSheets() {
  var ss = SpreadsheetApp.getActive();
  var R  = 'Raw_Data!A:X';
  function QF(q) { return '=IFERROR(QUERY(' + R + ',"' + q + '",1),"No data yet")'; }

  /* ---------- Locations ---------- */
  var loc = ss.getSheetByName('Locations') || ss.insertSheet('Locations');
  loc.getRange(1, 1, loc.getMaxRows(), loc.getMaxColumns()).breakApart();
  loc.clear();
  loc.setHiddenGridlines(true);
  loc.getRange('A1:K1').merge().setValue('📍 Visitors by Location  (Country → State → City)')
     .setBackground('#1a73e8').setFontColor('#ffffff').setFontSize(16).setFontWeight('bold')
     .setHorizontalAlignment('center').setVerticalAlignment('middle');
  loc.setRowHeight(1, 40);

  loc.getRange('A2').setValue('Page views per location').setFontWeight('bold');
  loc.getRange('G2').setValue('Which app was clicked from which location').setFontWeight('bold');

  loc.getRange('A3').setFormula(QF(
    "select L, M, N, count(D), max(A) where D='pageview' and L<>'' group by L, M, N order by count(D) desc " +
    "label L 'Country', M 'State', N 'City', count(D) 'Visits', max(A) 'Last Visit'"));
  loc.getRange('G3').setFormula(QF(
    "select E, L, M, N, count(D) where D='app_click' and E<>'' group by E, L, M, N order by count(D) desc " +
    "label E 'App', L 'Country', M 'State', N 'City', count(D) 'Clicks'"));

  loc.getRange('A3:E3').setBackground('#e8f0fe').setFontWeight('bold');
  loc.getRange('G3:K3').setBackground('#fef7e0').setFontWeight('bold');
  loc.getRange('E4:E').setNumberFormat(TS_FMT);
  loc.setColumnWidths(1, 3, 150);
  loc.setColumnWidth(4, 70);
  loc.setColumnWidth(5, 190);
  loc.setColumnWidth(6, 30);
  loc.setColumnWidth(7, 190);
  loc.setColumnWidths(8, 3, 140);
  loc.setColumnWidth(11, 70);
  loc.setFrozenRows(3);

  /* ---------- Live feed ---------- */
  var lf = ss.getSheetByName('Live_Feed') || ss.insertSheet('Live_Feed');
  lf.getRange(1, 1, lf.getMaxRows(), lf.getMaxColumns()).breakApart();
  lf.clear();
  lf.setHiddenGridlines(true);
  lf.getRange('A1:J1').merge().setValue('🕵️ Live Feed – latest 300 activities (newest first, India time)')
    .setBackground('#34a853').setFontColor('#ffffff').setFontSize(16).setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  lf.setRowHeight(1, 40);
  lf.getRange('A3').setFormula(QF(
    "select A, D, E, L, M, N, P, Q, R, U where D<>'' order by A desc limit 300 " +
    "label A 'Time', D 'Event', E 'App', L 'Country', M 'State', N 'City', " +
    "P 'Device', Q 'OS', R 'Browser', U 'Came From'"));
  lf.getRange('A3:J3').setBackground('#e6f4ea').setFontWeight('bold');
  lf.getRange('A4:A').setNumberFormat(TS_FMT);
  lf.setColumnWidth(1, 190);
  lf.setColumnWidths(2, 9, 125);
  lf.setFrozenRows(3);
}

/* ================================================================
 *  6. TEST & DIAGNOSTIC TOOLS  (select one in the dropdown, click Run)
 * ================================================================ */

/* Quick health check – run this first */
function checkSetup() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(RAW);
  Logger.log('TOKEN changed from placeholder: ' + (TOKEN !== 'CHANGE_THIS_TO_YOUR_SECRET'));
  Logger.log('Raw_Data sheet exists: ' + !!sh);
  Logger.log('Data rows in Raw_Data: ' + (sh ? Math.max(sh.getLastRow() - 1, 0) : 0));
  Logger.log('Sheet time zone: ' + ss.getSpreadsheetTimeZone());
  Logger.log('Sheets: ' + ss.getSheets().map(function (x) { return x.getName(); }).join(', '));
}

/* Writes ONE row through doPost – checks the Sheet side works.
   Expected log:  RESULT: ok   (forbidden = TOKEN mismatch, error = see log) */
function testWrite() {
  if (TOKEN === 'CHANGE_THIS_TO_YOUR_SECRET') Logger.log('WARNING: you have not changed TOKEN yet.');
  var r = doPost({ postData: { contents: JSON.stringify({
    t: TOKEN, event: 'pageview', vid: 'test_manual', sid: 'test_manual', nv: 'Yes',
    page: '/manual-test', title: 'Manual test',
    country: 'India', region: 'Maharashtra', city: 'Nagpur', tz: 'Asia/Kolkata',
    device: 'Desktop', os: 'Windows', browser: 'Chrome', ref: 'Direct'
  }) } });
  Logger.log('RESULT: ' + r.getContent());
}

/* Adds ~150 fake rows spread over the last 14 days so you can preview the dashboard */
function addTestData() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(RAW) || setupRaw(ss);
  var tz = ss.getSpreadsheetTimeZone();
  var places = [['India','Maharashtra','Nagpur'], ['India','Maharashtra','Mumbai'], ['India','Delhi','New Delhi'],
                ['India','Karnataka','Bengaluru'], ['United States','California','San Francisco'],
                ['United Kingdom','England','London'], ['Germany','Berlin','Berlin']];
  var apps = ['Serpent Surge','Toon Crosser','Lihka Scan Quick PDF Scanner','Quick Voice Calculator',
              'Glass Velocity','Roll Master Quest','Stationery Wala'];
  var devs = [['Mobile','Android','Chrome'], ['Mobile','iOS','Safari'], ['Desktop','Windows','Chrome'], ['Desktop','macOS','Safari']];
  var refs = ['Direct','google.com','facebook.com','youtube.com'];
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

  var rows = [], now = Date.now();
  for (var i = 0; i < 60; i++) {
    var p = pick(places), dv = pick(devs), t0 = now - Math.random() * 14 * 86400000;
    var base = { t: TOKEN, vid: 'test' + (i % 25), sid: 'test' + i, nv: 'Yes',
      country: p[0], region: p[1], city: p[2], tz: 'Asia/Kolkata',
      device: dv[0], os: dv[1], browser: dv[2], screen: '1080x2400', lang: 'en-IN',
      ref: pick(refs), utm: '', page: '/index.html', title: 'Lihka Games' };
    var add = function (offsetSec, extra) {
      var d = {}; for (var k in base) d[k] = base[k]; for (var k2 in extra) d[k2] = extra[k2];
      rows.push(buildRow(d, new Date(t0 + offsetSec * 1000), tz));
    };
    add(0,  { event: 'pageview' });
    add(8,  { event: 'scroll', value: 50, detail: '50%' });
    if (Math.random() < 0.6) add(15, { event: 'app_click', app: pick(apps), detail: 'play_store' });
    add(40, { event: 'time_on_page', value: 10 + Math.floor(Math.random() * 120) });
  }
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEADERS.length).setValues(rows);
  Logger.log('Added ' + rows.length + ' fake rows');
}

/* Deletes ONLY fake rows (visitor ID starts with "test") */
function removeTestData() {
  var sh = SpreadsheetApp.getActive().getSheetByName(RAW);
  if (!sh) return;
  var v = sh.getDataRange().getValues();
  for (var r = v.length - 1; r >= 1; r--) {
    if (String(v[r][8]).indexOf('test') === 0) sh.deleteRow(r + 1);
  }
}
