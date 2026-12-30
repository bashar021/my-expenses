// Uses Insights, goal dates and the suggestions in Chromium on a fixed day: node test/insights.js [folder for pictures]
const { chromium } = require('playwright'), assert = require('node:assert/strict'), shots = process.argv[2];
(async () => {
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, timezoneId: 'Asia/Kolkata', locale: 'en-IN', reducedMotion: 'reduce' });
  const p = await c.newPage(), errs = []; p.on('pageerror', e => { errs.push(String(e)); console.error(e.stack.slice(0, 400)); }); p.on('console', m => m.type() === 'error' && errs.push(m.text())); p.setDefaultTimeout(8000);
  await p.clock.setFixedTime(new Date('2026-07-18T06:00:00Z')); await p.addInitScript(require('./bridge')); await p.goto('file://' + require('path').resolve(__dirname, '../app/assets/index.html'));
  const T = async s => (await p.locator(s).innerText()).replace(/\s+/g, ' '), snap = n => shots && p.screenshot({ path: `${shots}/${n}.png`, fullPage: true }), tab = v => p.click(`#tabs [data-v=${v}]`), save = () => p.click('#form [type=submit]'), set = () => p.evaluate(() => db.set);
  await tab('ins'); assert.match(await T('#ins'), /come from your entries/); assert.equal(await p.isVisible('#addthing'), false);
  await p.evaluate(() => {
    let n = 0; const put = (d, t, a, c, note = '', more) => { const id = 'p' + ++n; db.items[id] = { id, t, a: a * 1000, c, n: note, d, k: '', k2: '', g: '', u: n, x: 0, ...more }; };
    for (let i = 0; i < 6; i++) { const m = '2026-0' + (i + 1); put(m + '-01', 'i', 50000, 'Income', 'Salary'); if (i !== 4) put(m + '-05', 'e', i > 3 ? 11000 : 10000, 'Bills', 'Room rent'); put(m + '-10', 'e', 6000, 'Food'); put(m + '-25', 'e', 6000, 'Food'); put(m + '-20', 'e', i % 2 ? 11000 : 5000, 'Other', i % 2 ? 'petrol' : '<b>jeans</b>'); for (const d of ['-02', '-08', '-22']) put(m + d, 'e', 20, 'Food', 'Tea'); put(m + '-12', 'e', 50 + i * 70, 'Other', 'metro card'); put(m + '-13', 'e', 100, 'Other'); }
    put('2026-07-01', 'i', 50000, 'Income', 'Salary'); put('2026-07-12', 'e', 20000, 'Food', 'Party'); db.set = { cur: 'INR' }; onPhone({ what: 'changed' });
  });
  assert.match(await T('#lab'), /Safe to spend/); assert.equal(await T('#total'), '₹1,357 a day'); // (50,000 - 20,000 - 11,000) / 14
  assert.match(await T('#ins .sums >> nth=0'), /Bills still to come Room rent ₹11,000. Expected from earlier months. −₹11,000 Left ₹19,000/);
  const looks = await T('#looks'); assert.match(looks, /No Room rent in May 2026/); assert.match(looks, /No Room rent in July 2026/); assert.match(looks, /Food is higher than usual/); await snap('i1');
  // add the missing bill: the form is filled in, the date is that month, and the notice goes
  await p.click('.al:has-text("May 2026") [data-do=add]'); assert.equal(await p.inputValue('#amt'), '11,000'); assert.equal(await p.inputValue('#memo'), 'Room rent'); assert.match(await T('#kday'), /5 May/); assert.equal(await p.locator('#cats :checked').getAttribute('value'), 'Bills'); await save(); assert.doesNotMatch(await T('#looks'), /May 2026/);
  await p.click('.al:has-text("July 2026") [data-do=fine]'); assert.doesNotMatch(await T('#looks'), /July 2026/); assert.equal((await set()).fine.length, 1); await p.click('#undo'); assert.match(await T('#looks'), /July 2026/);
  await p.click('.al:has-text("Food is higher") [data-do=cat]'); assert.match(await T('#lh'), /Food this month/); assert.match(await T('#safe'), /Safe to spend ₹19,000 for 14 days ₹1,357 a day/); assert.ok(await p.isVisible('#heed')); await snap('i2');
  await p.click('#prev'); assert.ok(!await p.isVisible('#safe'), 'only for the month that is running'); await p.click('#next'); await p.click('#safe'); assert.equal(await T('#title'), 'Insights');
  // summary
  assert.match(await T('#sum'), /July 2026 You kept ₹30,000 of the ₹50,000/); await p.click('[data-turn="-1"]'); assert.match(await T('#sum'), /June 2026/); assert.match(await T('#sum'), /Biggest expenses Room rent/); assert.equal(await p.locator('#sum script, #sum b b').count(), 0);
  // what if, without and with a goal
  assert.match(await T('#w-out'), /Enter an amount/); await p.fill('#w-t', '1,00,000'); assert.match(await T('#w-out'), /You would reach ₹1,00,000 in/); await p.fill('#w-range', '6000000'); assert.match(await T('#w-out'), /₹72,000 in a year/); assert.equal(await p.inputValue('#w-t'), '1,00,000');
  await tab('save'); await p.click('#addthing'); await p.fill('#tn', '<i>Bike</i>'); await p.selectOption('#td', '2026-12'); await p.click('#thing [type=submit]'); assert.match(await T('#terr'), /how much you need/); await p.fill('#ta', '60000'); await p.click('#thing [type=submit]');
  assert.match(await T('.coach'), /Put aside ₹12,000 a month to have it by Dec 2026, starting in Aug 2026/); assert.match(await T('.coach'), /this fits/); assert.deepEqual(Object.values((await set()).by), ['2026-12']); await snap('i3');
  await p.click('.coach button'); assert.equal(await T('#w-g :checked + span'), '<i>Bike</i>'); assert.match(await T('#w-out'), /You would reach <i>Bike<\/i> in/); await p.click('#w-g label:has-text("Another")'); assert.ok(await p.isVisible('#w-t')); await snap('i4');
  // clearer categories: chosen ones move, and undo brings them back
  const cnt = c => p.evaluate(c => Object.values(db.items).filter(x => x.c === c).length, c); assert.match(await T('#mix'), /9 from Other to Transport/); const all = await cnt('Other');
  await p.click('#mix summary:has-text("Transport")'); await p.locator('#mix details[open] input').first().uncheck(); await p.click('#mix details[open] [data-mv=yes]'); const moved = await cnt('Transport'); assert.ok(moved === 8); assert.equal(await cnt('Other'), all - moved); await p.click('#undo'); assert.equal(await cnt('Other'), all);
  await p.click('#mix summary:has-text("Transport")'); await p.click('#mix details[open] [data-mv=no]'); assert.doesNotMatch(await T('#ins'), /Other to Transport/);
  // suggestions while adding
  await tab('spend'); await p.click('#add'); assert.match(await T('#often'), /Room rent ₹11,000/); await p.click('#often button:has-text("Tea")'); assert.equal(await p.inputValue('#amt'), '20'); assert.equal(await p.inputValue('#memo'), 'Tea'); assert.ok(!await p.isVisible('#hint')); await p.keyboard.press('Escape');
  await p.click('#add'); await p.fill('#memo', 'tea'); await p.click('#cats label:has-text("Health")'); assert.match(await T('#hint'), /Food/); await p.click('#hint'); assert.equal(await p.locator('#cats :checked').getAttribute('value'), 'Food');
  await p.fill('#memo', 'doctor'); assert.equal(await T('#hint'), 'Better fit: Health'); await p.focus('#memo'); await snap('i5'); await p.click('#hint'); assert.ok(!await p.isVisible('#hint')); await p.fill('#amt', '500'); await save(); assert.equal(await p.evaluate(() => Object.values(db.items).find(x => x.n === 'doctor').c), 'Health');
  await p.click('#list .item:has-text("doctor")'); assert.ok(!await p.isVisible('#hint') && !await p.isVisible('#often'), 'editing stays quiet'); await p.keyboard.press('Escape');
  // the goal's date and what was dismissed are in the backup file
  const was = await set(); await p.click('#open-more'); await p.click('#bk'); await p.waitForTimeout(50); await p.evaluate(() => { db.open = db.file; db.set = {}; db.items = {}; onPhone({ what: 'changed' }); }); await p.click('#pick'); await p.click('#yes'); await p.waitForSelector('text=Done.'); await p.click('#more [data-close]'); assert.deepEqual((await set()).by, was.by); assert.deepEqual((await set()).fine, was.fine);
  await p.setViewportSize({ width: 320, height: 640 }); for (const v of ['spend', 'acc', 'save', 'chart', 'ins']) { await tab(v); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scroll in ' + v); assert.ok(await p.evaluate(() => [...document.querySelectorAll('#tabs button')].every(b => b.scrollWidth <= b.clientWidth + 1)), 'words fit in the bar'); } await snap('i6');
  assert.equal(await p.evaluate(() => goBack()), true); assert.equal(await p.evaluate(() => goBack()), false);
  assert.deepEqual(errs, []); console.log('insights test passed'); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
