// The sums behind Insights, with made-up numbers and fixed dates: node --test test/smart.js
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const page = fs.readFileSync(path.resolve(__dirname, '../app/assets/index.html'), 'utf8'), Smart = new Function(/<script id="smart">([^]*?)<\/script>/.exec(page)[1] + ';return Smart')();
let n = 0; const K = 1000, x = (d, t, a, c, note = '', more) => ({ id: 'x' + ++n, d, t, a: a * K, c, n: note, k: '', k2: '', g: '', u: n, ...more });
// six whole months: 50,000 in; rent 10,000 on the 5th; food 12,000 in two parts; shopping 5,000 or 11,000. So 30,000 spent and 20,000 left.
const base = (last = 6) => Array.from({ length: last }, (_, i) => '2026-0' + (i + 1)).flatMap((m, i) => [x(m + '-01', 'i', 50000, 'Income', 'Salary'), x(m + '-05', 'e', 10000, 'Rent'), x(m + '-10', 'e', 6000, 'Food'), x(m + '-25', 'e', 6000, 'Food'), x(m + '-20', 'e', i % 2 ? 11000 : 5000, 'Shopping')]);
const D = (today, entries, o) => ({ entries, today, goals: [], rules: [], budget: 0, cash: null, ...o }), run = d => { const r = Smart.think(d); return [r, Smart.notice(r, d, [])]; };
const kinds = l => l.map(o => o.what).sort().join();

test('safe to spend: income, minus spent, minus bills to come, shared over the days left', () => {
  let [r] = run(D('2026-07-02', [...base(), x('2026-07-01', 'i', 50000, 'Income'), x('2026-07-02', 'e', 1000, 'Food')]));
  assert.equal(r.usual, 30000 * K); assert.deepEqual(r.regular.map(b => b.name), ['Rent']);
  assert.equal(r.safe.left, 39000 * K); assert.equal(r.safe.days, 30); assert.equal(r.safe.each, 1300 * K);
  [r] = run(D('2026-07-06', [...base(), x('2026-07-01', 'i', 50000, 'Income'), x('2026-07-05', 'e', 10000, 'Rent')])); assert.equal(r.safe.due, 0); assert.equal(r.safe.left, 40000 * K);
  [r] = run(D('2026-07-31', [...base(), x('2026-07-01', 'i', 50000, 'Income')])); assert.equal(r.safe.days, 1);
});
test('income that has not come yet is expected, and a monthly entry is never counted twice', () => {
  let [r] = run(D('2026-07-01', base())); assert.equal(r.safe.soon, 50000 * K); assert.equal(r.safe.left, 40000 * K);
  const rules = [{ t: 'i', a: 50000 * K, c: 'Income', n: 'Salary', name: 'Salary', next: '2026-07-10' }, { t: 'e', a: 10000 * K, c: 'Rent', n: '', name: 'Rent', next: '2026-07-05' }];
  [r] = run(D('2026-07-01', base(), { rules })); assert.equal(r.safe.soon, 50000 * K); assert.equal(r.safe.due, 10000 * K, 'rent once, not from the rule and from the past'); assert.equal(r.safe.left, 40000 * K);
  rules[0].next = rules[1].next = '2026-08-01'; [r] = run(D('2026-07-31', [...base(), x('2026-07-10', 'i', 50000, 'Income')], { rules })); assert.equal(r.safe.due, 0); assert.equal(r.safe.soon, 0);
});
test('the lowest of income, budget and accounts counts; savings are kept apart', () => {
  const e = [...base(), x('2026-07-01', 'i', 50000, 'Income'), x('2026-07-05', 'e', 10000, 'Rent')];
  let [r] = run(D('2026-07-10', e, { budget: 25000 * K })); assert.equal(r.safe.by, 'budget'); assert.equal(r.safe.left, 15000 * K);
  [r] = run(D('2026-07-10', e, { cash: 4400 * K })); assert.equal(r.safe.by, 'cash'); assert.equal(r.safe.each, 200 * K);
  [r] = run(D('2026-07-10', [...e, x('2026-07-06', 's', 5000, 'Savings', '', { g: 'g' }), x('2026-07-07', 'e', 3000, 'Fun', '', { g: 'g' })])); assert.equal(r.safe.left, 35000 * K, 'what savings paid for is not counted again');
  const [q, l] = run(D('2026-07-10', [...e, x('2026-07-09', 'e', 45000, 'Fun')])); assert.equal(q.safe.each, 0); assert.equal(q.safe.left, -5000 * K); assert.ok(kinds(l).includes('over'));
  assert.equal(run(D('2026-07-10', []))[0].safe, null); assert.equal(run(D('2026-07-10', [x('2026-07-09', 'e', 5, 'Food')]))[0].safe, null);
});
test('goal: the monthly amount, behind, done, late, and what would make it fit', () => {
  const g = (o, today = '2026-07-10', more = []) => run(D(today, [...base(), ...more], { goals: [{ id: 'g', n: 'Bike', target: 60000 * K, put: 0, start: '2026-07-01', due: '2026-12', ...o }] }))[0];
  let r = g({}); assert.equal(r.goals[0].each, 10000 * K); assert.equal(r.goals[0].still, 10000 * K); assert.equal(r.goals[0].n, 'Bike'); assert.equal(r.room, 20000 * K); assert.ok(r.lack <= 0);
  r = g({ put: 10000 * K }, '2026-07-10', [x('2026-07-03', 's', 10000, 'Savings', '', { g: 'g' })]); assert.equal(r.goals[0].state, 'done'); assert.equal(r.goals[0].still, 0);
  r = g({}, '2026-09-10'); assert.equal(r.goals[0].state, 'behind'); assert.equal(r.goals[0].short, 20000 * K); assert.equal(r.goals[0].each, 15000 * K);
  assert.equal(g({}, '2027-01-01').goals[0].state, 'late'); assert.equal(g({ put: 60000 * K }).goals[0].state, 'full');
  r = g({ due: '2026-08', target: 46000 * K }); assert.equal(r.lack, 3000 * K); assert.deepEqual(r.cut.c, 'Food', 'never rent, which is fixed');
  r = g({ start: '2026-07-28' }, '2026-07-28'); assert.equal(r.goals[0].still, 0); assert.equal(r.goals[0].each, 12000 * K); assert.notEqual(g({ start: '2026-07-28' }, '2026-08-02').goals[0].state, 'behind', 'made late in July, so it starts in August');
  assert.equal(g({ start: '2026-07-28', put: 10000 * K }, '2026-07-29', [x('2026-07-29', 's', 10000, 'Savings', '', { g: 'g' })]).goals[0].each, 10000 * K, 'what is already there counts');
  assert.equal(Smart.finish(60000, 10000, '2026-07'), '2026-12'); assert.equal(Smart.finish(1, 0, '2026-07'), null);
});
test('warnings come early, and only when it is more than usual for the day', () => {
  assert.equal(kinds(run(D('2026-07-18', [...base(), x('2026-07-01', 'i', 50000, 'Income'), x('2026-07-05', 'e', 10000, 'Rent'), x('2026-07-12', 'e', 19000, 'Food')]))[1]), 'cat'.concat(',pace'));
  assert.equal(kinds(run(D('2026-07-18', [...base(), x('2026-07-01', 'i', 50000, 'Income'), x('2026-07-05', 'e', 10000, 'Rent'), x('2026-07-12', 'e', 6000, 'Food')]))[1]), '');
  assert.ok(kinds(run(D('2026-07-18', [...base(), x('2026-07-05', 'e', 10000, 'Rent'), x('2026-07-12', 'e', 6000, 'Food')], { budget: 20000 * K }))[1]).includes('budget'));
});
test('mistakes: missing, twice, a new amount, an extra zero', () => {
  const pay = x('2026-07-01', 'i', 50000, 'Income'), no = base().filter(e => !(e.c === 'Rent' && e.d.startsWith('2026-05')));
  let l = run(D('2026-07-08', [...no, pay, x('2026-07-05', 'e', 10000, 'Rent')]))[1]; assert.equal(kinds(l), 'missing'); assert.equal(l[0].m, '2026-05');
  l = run(D('2026-07-12', [...base(), pay]))[1]; assert.equal(l.find(o => o.what === 'missing').m, '2026-07'); assert.ok(!kinds(run(D('2026-07-08', [...base(), pay]))[1]).includes('missing'), 'not at once');
  l = run(D('2026-07-08', [...base(), pay, x('2026-07-04', 'e', 10000, 'Rent'), x('2026-07-05', 'e', 10000, 'Rent')]))[1]; assert.equal(kinds(l), 'twice', 'told once');
  l = run(D('2026-07-08', [...base(), pay, x('2026-07-05', 'e', 11000, 'Rent')]))[1]; assert.equal(kinds(l), 'change'); assert.equal(l[0].was, 10000 * K);
  l = run(D('2026-07-08', [...base(), pay, x('2026-07-05', 'e', 10000, 'Rent'), x('2026-07-06', 'e', 60000, 'Food')]))[1]; assert.ok(kinds(l).includes('big'));
  const d = D('2026-07-08', [...base(), pay, x('2026-07-05', 'e', 11000, 'Rent')]), r = Smart.think(d); assert.deepEqual(Smart.notice(r, d, [l = Smart.notice(r, d, [])[0].key]), [], 'dismissed stays away');
  assert.equal(kinds(run(D('2026-07-08', [...base(), pay, x('2026-07-05', 'e', 10000, 'Rent'), x('2026-07-06', 'e', 15, 'Food', 'tea'), x('2026-07-06', 'e', 15, 'Food', 'tea')]))[1]), '', 'two teas are no mistake');
  assert.equal(run(D('2026-07-01', base()))[1].at(-1).what, 'month');
});
test('month summary, and little history gives no guesses', () => {
  const r = run(D('2026-07-10', [...base(), x('2026-07-02', 'e', 20000, 'Fun'), x('2026-07-03', 'e', 8000, 'Food')]))[0], m = Smart.month(r, '2026-07');
  assert.deepEqual([m.up[0].c, m.up[0].by, m.down[0].c, m.down[0].by], ['Fun', 20000 * K, 'Rent', -10000 * K]); assert.equal(m.big[0].c, 'Fun'); assert.equal(Smart.month(r, '2025-01').n, 0);
  const [s, l] = run(D('2026-02-10', base(1))); assert.equal(s.usual, 0); assert.equal(s.regular.length, 0); assert.deepEqual(kinds(l), '');
});
test('suggestions while adding', () => {
  const e = [...base(), ...['2026-07-01', '2026-07-03', '2026-07-04'].map(d => x(d, 'e', 20, 'Food', 'Tea')), x('2026-07-02', 'e', 299, 'Bills', 'Recharge'), x('2026-06-02', 'e', 299, 'Bills', 'recharge')], d = D('2026-07-04', e), r = Smart.think(d);
  assert.deepEqual(Smart.recall(e, ' RECH'), { c: 'Bills', n: 'Recharge', a: 299 * K }); assert.equal(Smart.recall(e, 'zz'), null); assert.equal(Smart.recall(e, 're'), null);
  assert.deepEqual(Smart.often(e, r, d).slice(0, 2).map(o => [o.c, o.n, o.a]), [['Rent', '', 10000 * K], ['Food', 'Tea', 20 * K]]);
});
test('a small extra is not the bill, and amounts that always differ are no news', () => {
  const pay = x('2026-07-01', 'i', 50000, 'Income'), one = [9800, 8200, 11400, 9100, 10300, 9900].map((a, i) => x('2026-0' + (i + 1) + '-27', 'e', a, 'Food', 'Month'));
  const [r, l] = run(D('2026-07-08', [...base().filter(e => e.c !== 'Food'), ...one, pay, x('2026-07-05', 'e', 10000, 'Rent'), x('2026-07-06', 'e', 460, 'Food'), x('2026-07-07', 'e', 120, 'Food')])); assert.deepEqual(r.safe.coming.map(b => b.name), ['Month']); assert.equal(kinds(l), '');
});
test('the screens can be read by the older browser engine (Chrome 83) on Android phones that are not up to date', () => {
  assert.deepEqual(page.match(/\|\|=|\?\?=|&&=|\.at\(|\.replaceAll\(|\.findLast|structuredClone|Object\.hasOwn|\.toSorted\(/g), null);
});
