const { test } = require('node:test'), assert = require('node:assert/strict'), google = require('./fake-google');
const ex = (id, o = {}) => ({ id, a: 250500, c: 'Food', n: 'lunch', d: '2026-12-28', u: 100, x: 0, ...o });
const start = () => { const g = google(); g.get(); return g; };
const rows = g => g.tabs.Expenses.cells.slice(1).filter(r => r?.length);

test('opening the link prepares the sheet and does not show the key', () => {
  const g = google(), page = g.get();
  assert.ok(g.props.key.length === 40 && !page.includes(g.props.key));
  assert.ok(g.tabs.Connect.cells[3][0].formula.includes(g.props.key));
  g.tabs.Connect.getRange('A2').setValue('https://x/exec'); g.get();
  assert.equal(g.tabs.Connect.cells[1][0], 'https://x/exec');
});
test('wrong or missing key is refused, junk is refused', () => {
  const g = start();
  assert.equal(g.post({ key: 'no', op: 'pull' }).error, 'key');
  assert.equal(JSON.parse(g.raw('{"op":"pull"}')).error, 'key');
  assert.equal(JSON.parse(g.raw('not json')).error, 'bad');
});
test('a row is readable and sending it twice makes no duplicate', () => {
  const g = start();
  for (let i = 0; i < 2; i++) assert.deepEqual(g.post({ op: 'push', cur: 'INR', rows: [ex('e1'), ex('e2')] }).saved, ['e1', 'e2']);
  assert.equal(rows(g).length, 2);
  assert.deepEqual(rows(g)[0].slice(1, 6), ['Food', 'lunch', 250.5, 'INR', '']);
});
test('same id twice in one request keeps one row', () => {
  const g = start(); g.post({ op: 'push', rows: [ex('e1'), ex('e1', { u: 101, n: 'new' })] });
  assert.equal(rows(g).length, 1); assert.equal(rows(g)[0][2], 'new');
});
test('an edit updates the row, an older version does not', () => {
  const g = start(); g.post({ op: 'push', rows: [ex('e1', { u: 200, a: 5000 })] });
  assert.deepEqual(g.post({ op: 'push', rows: [ex('e1', { u: 100 })] }).saved, ['e1']);
  assert.equal(rows(g)[0][3], 5);
});
test('a delete is marked, leaves the amount empty and comes back in a pull', () => {
  const g = start(); g.post({ op: 'push', rows: [ex('e1')] }); g.post({ op: 'push', rows: [ex('e1', { u: 101, x: 1 })] });
  assert.equal(rows(g)[0][3], ''); assert.equal(rows(g)[0][5], 'Deleted (was 250.5)');
  assert.equal(g.post({ op: 'pull' }).rows[0].x, 1); assert.equal(g.post({ op: 'hello' }).count, 0);
});
test('odd notes and ids stay exactly as typed', () => {
  const g = start(), notes = ['=1+1', '007', '3/4', "'quoted", '+91 98', '2026-01-01', 'चाय ☕', '"x"\nline'];
  g.post({ op: 'push', rows: notes.map((n, i) => ex('1e' + i, { n })) });
  assert.deepEqual(rows(g).map(r => r[2]), notes);
  assert.deepEqual(g.post({ op: 'pull' }).rows.map(r => r.n), notes);
  g.post({ op: 'push', rows: [ex('1e0', { u: 101 })] }); assert.equal(rows(g).length, notes.length);
});
test('sorting the sheet or removing the heading does no harm', () => {
  const g = start(); g.post({ op: 'push', rows: [ex('e1'), ex('e2')] });
  const c = g.tabs.Expenses.cells; [c[1], c[2]] = [c[2], c[1]];
  g.post({ op: 'push', rows: [ex('e1', { u: 101, n: 'edited' })] });
  assert.equal(rows(g).find(r => r[6] === 'e1')[2], 'edited'); assert.equal(rows(g).find(r => r[6] === 'e2')[2], 'lunch');
  c.splice(0, 1); assert.equal(g.post({ op: 'pull' }).rows.length, 2);
});
test('damaged hidden data is repaired by the next send and skipped in a pull', () => {
  const g = start(); g.post({ op: 'push', rows: [ex('e1')] }); rows(g)[0][7] = 'oops';
  assert.deepEqual(g.post({ op: 'index' }).ids, {}); assert.equal(g.post({ op: 'pull' }).rows.length, 0);
  g.post({ op: 'push', rows: [ex('e1')] }); assert.equal(rows(g).length, 1); assert.deepEqual(g.post({ op: 'index' }).ids, { e1: 100 });
});
test('many expenses: grows the sheet and pulls in pages', () => {
  const g = start();
  for (let k = 0; k < 12; k++) g.post({ op: 'push', rows: Array.from({ length: 200 }, (_, i) => ex('e' + (k * 200 + i))) });
  let from = 0, got = []; do { const r = g.post({ op: 'pull', from }); got.push(...r.rows); from = r.next; } while (from);
  assert.equal(new Set(got.map(r => r.id)).size, 2400);
});
test('settings: newer wins and they come back', () => {
  const g = start(); g.post({ op: 'push', settings: { u: 5, cur: 'INR' } }); g.post({ op: 'push', settings: { u: 4, cur: 'USD' } });
  assert.equal(g.post({ op: 'pull' }).settings.cur, 'INR');
});
test('busy sheet says so', () => { const g = start(); g.lockBusy = true; assert.equal(g.post({ op: 'push', rows: [ex('e1')] }).error, 'busy'); });
test('accounts and savings: readable type and account, exact data back, zero and negative amounts', () => {
  const g = start(), rowsIn = [ex('w1', { t: 'W', a: 0, n: 'HDFC', c: 'Account', s: ['Account', 'HDFC'] }), ex('w2', { t: 'W', a: -5000, n: '=Card', s: ['Account', '=Card'] }), ex('m1', { t: 'm', k: 'w1', k2: 'w2', s: ['Move to =Card', 'HDFC'] })];
  g.post({ op: 'push', rows: rowsIn });
  assert.deepEqual(rows(g)[2].slice(8), ['Move to =Card', 'HDFC']); assert.equal(rows(g)[1][3], -5); assert.equal(rows(g)[1][9], '=Card');
  assert.deepEqual(g.post({ op: 'pull' }).rows, rowsIn.map(({ s, ...x }) => x));
});
test('a sheet made by the first version gets the new headings and keeps its rows', () => {
  const g = start(); g.post({ op: 'push', rows: [ex('e1')] }); g.tabs.Expenses.cells.forEach(r => r.splice(8));
  g.post({ op: 'push', rows: [ex('e2')] }); assert.deepEqual(g.tabs.Expenses.cells[0].slice(8), ['Type', 'Account']); assert.equal(rows(g).length, 2); assert.equal(g.post({ op: 'pull' }).rows.length, 2);
});
