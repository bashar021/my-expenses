// A small stand-in for the parts of Google Sheets that Code.gs uses, including how Sheets changes typed values.
const fs = require('fs'), vm = require('vm'), path = require('path'), crypto = require('crypto');
const DAY = /^\d{4}-\d\d-\d\d$/;
function enter(v) { // what a cell really holds after setValues
  if (typeof v !== 'string') return v;
  if (v[0] === "'") return v.slice(1);
  if (v[0] === '=') return '#EVALUATED!';
  if (DAY.test(v)) return new Date(v + 'T00:00:00');
  if (/^[\d.]+(e\d+)?$/i.test(v)) return Number(v);
  if (/^\d+\/\d+$/.test(v)) return new Date(2026, 0, 1);
  return v;
}
class Sheet {
  constructor(name) { this.name = name; this.cells = []; this.max = 1000; this.writes = 0; }
  getLastRow() { for (let i = this.cells.length; i > 0; i--) if ((this.cells[i - 1] || []).some(v => v !== '' && v !== undefined)) return i; return 0; }
  getMaxRows() { return this.max; }
  insertRowsAfter(_, n) { this.max += n; }
  insertRowBefore(r) { this.cells.splice(r - 1, 0, []); this.max++; }
  setFrozenRows() {} hideColumns() {} hideSheet() { this.hidden = true; } setColumnWidth() {}
  getRange(r, c, h = 1, w = 1) {
    const s = this;
    if (typeof r === 'string') { const m = /^([A-Z])(\d+)/.exec(r); c = m[1].charCodeAt() - 64; r = +m[2]; }
    const rg = {
      setValues(v) {
        if (v.length !== h || v.some(x => x.length !== w)) throw new Error('size mismatch');
        if (r + h - 1 > s.max) throw new Error('out of bounds');
        s.writes++;
        v.forEach((row, i) => { const k = r - 1 + i; s.cells[k] ||= []; row.forEach((x, j) => { s.cells[k][c - 1 + j] = enter(x); }); });
        return rg;
      },
      getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => s.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
      setValue: v => rg.setValues([[v]]), getValue: () => rg.getValues()[0][0],
      setFormula(f) { s.cells[r - 1] ||= []; s.cells[r - 1][c - 1] = { formula: f }; return rg; },
      setFontWeight: () => rg, setNumberFormat: () => rg, setBackground: () => rg,
    };
    return rg;
  }
}
module.exports = function google() {
  const tabs = {}, props = {};
  const g = {
    tabs, props, lockBusy: false,
    book: { getSheetByName: n => tabs[n] || null, insertSheet: n => (tabs[n] = new Sheet(n)) },
  };
  const ctx = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => g.book, flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() { if (g.lockBusy) throw new Error('Lock timeout: another process was holding the lock for too long.'); }, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: { getUuid: () => crypto.randomUUID() },
    HtmlService: { createHtmlOutput: s => s },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType: () => s }) },
  });
  vm.runInContext(fs.readFileSync(process.env.SCRIPT || path.join(__dirname, '../sheet/Code.gs'), 'utf8'), ctx);
  g.get = () => ctx.doGet();
  g.raw = body => ctx.doPost({ postData: { contents: body } });
  g.post = o => JSON.parse(g.raw(JSON.stringify({ key: props.key, ...o })));
  return g;
};
