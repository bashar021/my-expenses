// The plan of coming reminders, with made-up numbers and fixed dates: node --test test/remind.js
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const page = fs.readFileSync(path.resolve(__dirname, '../app/assets/index.html'), 'utf8'), Smart = new Function(/<script id="smart">([^]*?)<\/script>/.exec(page)[1] + ';return Smart')();
let n = 0; const K = 1000, x = (d, t, a, c, note = '') => ({ id: 'x' + ++n, d, t, a: a * K, c, n: note, k: '', k2: '', g: '', u: n });
const ALL = { bill: 1, over: 1, quiet: 3 };
const plan = (now, entries, o = {}, on = ALL, told = [], last = '') => { const d = { entries, today: now.slice(0, 10), goals: [], rules: [], budget: 0, cash: null, ...o }, r = Smart.think(d); r.alerts = Smart.notice(r, d, o.fine || []); return Smart.remind(r, d, { on, now, last, told }); };
const rent = { id: 'rent', t: 'e', a: 9500 * K, c: 'Bills', n: 'Rent', name: 'Rent', next: '2026-07-05', dues: ['2026-07-05', '2026-08-05', '2026-09-05'] };
const at = l => l.map(o => o.at);

test('a bill is announced at 9 the day before, for the next 60 days', () => {
  const l = plan('2026-07-02T10:00', [], { rules: [rent] }); assert.deepEqual(at(l), ['2026-07-04T09:00', '2026-08-04T09:00']);
  assert.equal(l[0].items[0].name, 'Rent'); assert.equal(l[0].items[0].a, 9500 * K); assert.deepEqual(l[0].keys, ['bill-rent-2026-07-05']);
});
test('a time that has passed is never planned; the first of a month is announced in the month before', () => {
  assert.deepEqual(at(plan('2026-07-04T09:00', [], { rules: [rent] })), ['2026-08-04T09:00']);
  assert.deepEqual(at(plan('2026-07-20T10:00', [], { rules: [{ ...rent, dues: ['2026-08-01'] }] })), ['2026-07-31T09:00']);
  assert.deepEqual(at(plan('2026-12-20T10:00', [], { rules: [{ ...rent, dues: ['2027-01-01'] }] })), ['2026-12-31T09:00']);
});
test('income and paused entries are not bills', () => assert.deepEqual(plan('2026-07-02T10:00', [], { rules: [{ ...rent, t: 'i' }] }), []));
test('bills seen in the history count too, but never money for family, and not when this month is already paid', () => {
  const past = c => [1, 2, 3, 4, 5, 6].map(m => x(`2026-0${m}-10`, 'e', 3000, c));
  let l = plan('2026-07-02T10:00', past('Internet')); assert.deepEqual(at(l), ['2026-07-09T09:00', '2026-08-09T09:00']); assert.equal(l[0].items[0].guess, true);
  assert.deepEqual(at(plan('2026-07-02T10:00', [...past('Internet'), x('2026-07-01', 'e', 3000, 'Internet')], {}, { bill: 1 })), ['2026-08-09T09:00']);
  assert.deepEqual(plan('2026-07-02T10:00', past('Mom')), []);
});
test('overspending comes at the next 9 in the morning, once for each warning, and not after "It’s fine"', () => {
  const e = [x('2026-07-08', 'e', 8500, 'Food')], o = { budget: 10000 * K };
  let l = plan('2026-07-10T21:00', e, o); assert.deepEqual(at(l), ['2026-07-11T09:00']); assert.equal(l[0].items[0].what, 'over'); assert.equal(l[0].items[0].alert.what, 'budget');
  assert.deepEqual(at(plan('2026-07-10T07:00', e, o)), ['2026-07-10T09:00']);
  assert.deepEqual(plan('2026-07-10T21:00', e, o, ALL, ['budget-2026-07']), []);
  assert.deepEqual(plan('2026-07-10T21:00', e, { ...o, fine: ['budget-2026-07'] }), []);
  assert.deepEqual(plan('2026-07-31T21:00', [x('2026-07-08', 'e', 12000, 'Food')], o), [], 'last month’s warning is no use on the 1st');
});
test('nothing added: at 8 in the evening after so many quiet days, three times at most', () => {
  assert.deepEqual(at(plan('2026-07-10T21:00', [], {}, ALL, [], '2026-07-10')), ['2026-07-13T20:00', '2026-07-16T20:00', '2026-07-19T20:00']);
  assert.deepEqual(at(plan('2026-07-20T21:00', [], {}, { quiet: 3 }, [], '2026-07-10'))[0], '2026-07-22T20:00');
  assert.deepEqual(at(plan('2026-07-10T21:00', [], {}, { quiet: 1 }, [], '2026-07-10'))[0], '2026-07-11T20:00');
  assert.deepEqual(plan('2026-07-10T21:00', [], {}, ALL, [], ''), [], 'an app that was never used stays silent');
});
test('things due at the same time come as one, in time order, and what is off stays silent', () => {
  const two = [rent, { ...rent, id: 'emi', name: 'EMI' }], l = plan('2026-07-02T10:00', [], { rules: two }, ALL, [], '2026-07-02'); assert.equal(l[0].items.length, 2); assert.equal(l[0].keys.length, 2); assert.deepEqual(at(l), [...at(l)].sort());
  assert.deepEqual(plan('2026-07-02T10:00', [], { rules: two }, {}, [], '2026-07-02'), []);
});
