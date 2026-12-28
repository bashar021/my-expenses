/**
 * Backup for the "My expenses" phone app.
 * This script lives inside your own Google Sheet and can only use this sheet.
 * @OnlyCurrentDoc
 */
var HEAD = ['Date', 'Category', 'Note', 'Amount', 'Currency', 'Status', 'ID', 'Data', 'Type', 'Account'];
var PAGE = 1000;

/** Opening the web app link prepares the sheet and the Connect tab. It shows nothing private on the page. */
function doGet() {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var book = SpreadsheetApp.getActiveSpreadsheet();
    expenses_(book);
    var s = tab_(book, 'Connect');
    s.getRange('A1').setValue('1. Paste the web app link in the yellow box below. It ends with /exec.');
    s.getRange('A2').setBackground('#fff2a8');
    s.getRange('A3').setValue('2. Copy the code below and paste it into the My expenses app.');
    s.getRange('A4').setFormula('=IF(A2="","(the code appears here)",TRIM(A2)&"#' + key_() + '")');
    s.getRange('A5').setValue('Keep this code private. Anyone who has it can read and change this backup.');
    s.getRange('A6').setValue('New phone? Install the app and paste the same code to get your expenses back.');
    s.setColumnWidth(1, 720);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return HtmlService.createHtmlOutput('<p style="font:18px sans-serif">Your sheet is ready. Copy the address of this page, go back to your sheet, and open the tab named <b>Connect</b>.</p>');
}

function doPost(e) {
  var out;
  try {
    var q = JSON.parse(e.postData.contents);
    out = q.key === key_() ? answer_(q) : { ok: false, error: 'key' };
  } catch (err) {
    out = { ok: false, error: /lock/i.test(String(err)) ? 'busy' : 'bad', detail: String(err).slice(0, 200) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function answer_(q) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var book = SpreadsheetApp.getActiveSpreadsheet(), s = expenses_(book);
    if (q.op === 'hello') return { ok: true, count: read_(s).filter(function (r) { return r.data && !r.data.x; }).length };
    if (q.op === 'push') return push_(book, s, q);
    if (q.op === 'index') {
      var ids = {};
      read_(s).forEach(function (r) { if (r.data) ids[r.data.id] = r.data.u; });
      return { ok: true, ids: ids };
    }
    if (q.op === 'pull') {
      var rows = read_(s), from = q.from || 0, to = from + PAGE;
      return {
        ok: true, next: to < rows.length ? to : 0, settings: settings_(book),
        rows: rows.slice(from, to).filter(function (r) { return r.data; }).map(function (r) { return r.data; })
      };
    }
    return { ok: false, error: 'bad' };
  } finally {
    lock.releaseLock();
  }
}

function push_(book, s, q) {
  var at = {}, saved = [], add = [], addAt = {}, cur = q.cur || '';
  read_(s).forEach(function (r) { if (r.id) at[r.id] = r; });
  (q.rows || []).forEach(function (x) {
    var old = at[x.id];
    if (old) {
      // The newer version wins. A row whose hidden data was damaged is written again.
      if (!old.data || old.data.u <= x.u) s.getRange(old.row, 1, 1, HEAD.length).setValues([cells_(x, cur)]);
    } else if (addAt[x.id] !== undefined) {
      add[addAt[x.id]] = cells_(x, cur);
    } else {
      addAt[x.id] = add.length;
      add.push(cells_(x, cur));
    }
    saved.push(x.id);
  });
  if (add.length) {
    var first = s.getLastRow() + 1, short = first + add.length - 1 - s.getMaxRows();
    if (short > 0) s.insertRowsAfter(s.getMaxRows(), short);
    s.getRange(first, 1, add.length, HEAD.length).setValues(add);
  }
  if (q.settings) {
    var now = settings_(book);
    if (!now || (now.u || 0) <= (q.settings.u || 0)) {
      var t = tab_(book, 'Settings');
      t.getRange(1, 1, 1, 2).setValues([['App settings (used when restoring)', JSON.stringify(q.settings)]]);
      t.hideSheet();
    }
  }
  SpreadsheetApp.flush(); // everything is really in the sheet before the phone is told so
  return { ok: true, saved: saved };
}

/** Text goes in with a leading ' so Sheets keeps it exactly as typed (no formulas, no dates). */
function cells_(x, cur) {
  var text = function (v) { return v ? "'" + v : ''; };
  var words = x.s || ['Expense', ''];
  delete x.s;
  return [x.d, text(x.c), text(x.n), x.x ? '' : x.a / 1000, cur, x.x ? 'Deleted (was ' + x.a / 1000 + ')' : '', text(x.id), JSON.stringify(x), text(words[0]), text(words[1])];
}

function read_(s) {
  var n = s.getLastRow() - 1;
  if (n < 1) return [];
  return s.getRange(2, 7, n, 2).getValues().map(function (v, i) {
    var data = null;
    try { data = JSON.parse(v[1]); } catch (err) { /* damaged by hand */ }
    if (!data || !data.id) data = null;
    return { row: i + 2, id: data ? data.id : String(v[0]), data: data };
  });
}

function expenses_(book) {
  var s = tab_(book, 'Expenses');
  if (s.getRange(1, 7).getValue() !== 'ID') {
    if (s.getLastRow() > 0) s.insertRowBefore(1); // the heading row was removed by hand
    s.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
    s.setFrozenRows(1);
    s.getRange('A2:A').setNumberFormat('yyyy-mm-dd');
    s.getRange('D2:D').setNumberFormat('#,##0.00');
    s.hideColumns(7, 2);
  }
  if (s.getRange(1, 9).getValue() !== 'Type') s.getRange(1, 9, 1, 2).setValues([['Type', 'Account']]).setFontWeight('bold'); // made by the first version
  return s;
}

function settings_(book) {
  var t = book.getSheetByName('Settings');
  if (!t) return null;
  try { return JSON.parse(t.getRange(1, 2).getValue()); } catch (err) { return null; }
}

function tab_(book, name) {
  return book.getSheetByName(name) || book.insertSheet(name);
}

function key_() {
  var p = PropertiesService.getScriptProperties(), k = p.getProperty('key');
  if (!k) {
    k = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
    p.setProperty('key', k);
  }
  return k;
}
