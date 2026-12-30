// Runs the test build (TEST=1 ./build.sh) on a connected Android device or emulator, with test/server.js running on this computer.
// Usage: node test/phone.js [part ...]   parts: basics trouble closed restore google, and on their own: upgrade <old test.apk> <new test.apk>, upgradedrive <version 7 test.apk> <new test.apk>, upgradedrive <version 8 test.apk> <new test.apk> both
const { execSync } = require('child_process'), assert = require('node:assert/strict');
const sh = c => execSync('adb shell ' + JSON.stringify(c), { encoding: 'utf8' }).trim();
const sleep = ms => new Promise(r => setTimeout(r, ms)), srv = async p => (await fetch('http://127.0.0.1:8099' + p)).text();
const state = async () => JSON.parse(await srv('/state')), mode = m => srv('/ctl?mode=' + m);
const CODE = 'http://10.0.2.2:8099/macros/s/test/exec#' + 'a'.repeat(40);
let ws, id = 0, wait = {};
async function until(what, f, ms = 120000 * (process.env.SLOW || 1)) { const end = Date.now() + ms; for (;;) { try { const v = await f(); if (v) return v; } catch (e) { if (Date.now() > end) throw e; } if (Date.now() > end) throw new Error('timed out: ' + what); await sleep(700); } }
async function open() {
  sh('am start -n app.myexpenses/.MainActivity');
  await until('page', async () => {
    const pid = sh('pidof app.myexpenses'); execSync(`adb forward tcp:9333 localabstract:webview_devtools_remote_${pid}`);
    const [t] = await (await fetch('http://127.0.0.1:9333/json')).json(); if (!t) return false;
    ws = new WebSocket(t.webSocketDebuggerUrl); wait = {};
    await new Promise((y, n) => { ws.onopen = y; ws.onerror = n; });
    ws.onmessage = m => { const d = JSON.parse(m.data); wait[d.id]?.(d); };
    return js('!!window.goBack');
  });
}
function js(expression) {
  return new Promise((y, n) => {
    const k = ++id, t = setTimeout(() => n(new Error('no answer: ' + expression)), 60000 * (process.env.SLOW || 1)); ws.send(JSON.stringify({ id: k, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    wait[k] = d => { clearTimeout(t); d.result?.exceptionDetails ? n(new Error(JSON.stringify(d.result.exceptionDetails.exception?.description))) : y(d.result.result.value); };
  });
}
const el = i => `document.getElementById('${i}')`;
const add = (a, n) => js(`${el('add')}.click();${el('amt')}.value='${a}';${el('memo')}.value=${JSON.stringify(n)};document.querySelector('#form [type=submit]').click();${el('form')}.open`).then(o => assert.equal(o, false));
const phone = async () => JSON.parse(await js('Phone.load()'));
const net = on => sh('cmd connectivity airplane-mode ' + (on ? 'disable' : 'enable'));
const settled = () => until('backed up', async () => { const s = (await phone()).sync; return s.on && !s.wait && !s.busy && !s.err; });
const connect = () => js(`${el('open-more')}.click();${el('code')}.value=${JSON.stringify(' ' + CODE + '\n')};${el('connect')}.click()`);
const parts = {
  async basics() {
    await mode('ok'); net(true); sh('pm clear app.myexpenses'); await srv('/reset'); await open();
    await add('250.50', 'Lunch'); await add('1200', '=1+1'); await add('5', '007');
    await connect(); await settled(); let s = await state(); assert.ok(/^[A-Z]{3}$/.test(s.rows[0][3]));
    assert.deepEqual(s.rows.map(r => [r[1], r[2]]), [['Lunch', 250.5], ['=1+1', 1200], ['007', 5]]);
    await js('goBack()'); await add('99', 'automatic'); // no button pressed: the scheduled job must do it
    await until('job sent it', async () => (await state()).rows.length === 4); await settled();
    const p = await phone(), x = p.items.find(i => i.n === '007'); await js(`Phone.save(${JSON.stringify(JSON.stringify([{ ...x, x: 1 }]))})`);
    await until('delete marked', async () => (await state()).rows.find(r => r[1] === '007')[4] === 'Deleted (was 5)'); await settled();
    sh('am force-stop app.myexpenses'); await open(); assert.equal((await phone()).items.length, 3);
  },
  async trouble() {
    await mode('lose'); await add('7', 'reply lost'); await until('sheet has it', async () => (await state()).rows.some(r => r[1] === 'reply lost'));
    await until('phone knows it is not confirmed', async () => (await phone()).sync.err === 'net'); assert.ok((await phone()).sync.wait >= 1);
    await mode('ok'); await js('Phone.backUpNow()'); await settled(); assert.equal((await state()).rows.filter(r => r[1] === 'reply lost').length, 1);
    await mode('slow'); await add('8', 'first text'); const x = await until('saved', async () => (await phone()).items.find(i => i.n === 'first text'));
    await until('being sent', async () => (await state()).rows.some(r => r[1] === 'first text'));
    await js(`Phone.save(${JSON.stringify(JSON.stringify([{ ...x, n: 'second text' }]))})`); await mode('ok');
    await until('edit arrives', async () => (await state()).rows.some(r => r[1] === 'second text')); await settled(); assert.ok(!(await state()).rows.some(r => r[1] === 'first text'));
    await srv('/edit?drop=' + x.id); assert.ok(!(await state()).rows.some(r => r[1] === 'second text')); await js('Phone.backUpNow()'); await until('put back', async () => (await state()).rows.some(r => r[1] === 'second text')); await settled();
    await mode('html'); await add('9', 'while signed out'); await until('link problem shown', async () => (await phone()).sync.err === 'link'); assert.ok(await js(`!${el('note')}.hidden`)); assert.equal((await phone()).sync.wait, 1);
    await mode('down'); await js('Phone.backUpNow()'); await until('google problem', async () => (await phone()).sync.err === 'google'); await mode('ok'); await js('Phone.backUpNow()'); await settled();
  },
  async closed() {
    net(false); await until('offline', () => js('!navigator.onLine')); const before = (await state()).rows.length;
    for (let i = 0; i < 5; i++) await add(String(20 + i), 'offline ' + i);
    assert.equal((await phone()).sync.wait, 5); assert.match(await js(`${el('back')}.textContent`), /5 changes waiting for internet/); assert.equal((await state()).rows.length, before);
    sh('input keyevent HOME'); await sleep(8000); const pid = sh('pidof app.myexpenses'); sh('kill -9 ' + pid); await sleep(3000); let now = ''; try { now = sh('pidof app.myexpenses'); } catch { /* not running */ } assert.notEqual(now, pid);
    console.log('  app closed, turning internet on'); const t = Date.now(); net(true);
    await until('sent while closed', async () => (await state()).rows.length === before + 5, 280000); console.log('  sent', Math.round((Date.now() - t) / 1000), 's after internet returned');
    assert.ok(!/ResumedActivity.*myexpenses/.test(sh('dumpsys activity activities'))); assert.match(sh('dumpsys jobscheduler app.myexpenses'), /PERIODIC/);
    await open(); await settled();
  },
  async restore() {
    const old = (await phone()).items.map(({ w, ...x }) => x).sort((a, b) => a.id < b.id ? -1 : 1); assert.ok(old.length > 5);
    sh('pm clear app.myexpenses'); await open(); assert.equal((await phone()).items.length, 0);
    await connect(); /* an empty phone takes its entries back without asking */ await until('restored', async () => (await phone()).items.length === old.length); await settled();
    assert.deepEqual((await phone()).items.sort((a, b) => a.id < b.id ? -1 : 1), old);
  },
  async google() {
    const G = async () => JSON.parse(await srv('/gstate')), ctl = q => srv('/gctl?' + q), one = async () => { const s = await G(); assert.equal(s.files.length, 1); assert.ok(!s.refused || /^No grid/.test(s.refused), s.refused); return s.files[0]; };
    const cells = async () => (await one()).tabs.find(t => t.id === 1001).rows.slice(1), msg = re => until('message ' + re, async () => { const t = await js(`${el('msg')}.textContent`); return re.test(t) && t; }, 240000 * (process.env.SLOW || 1));
    const click = i => js(`${el(i)}.click()`), now = async re => { await click('now'); return msg(re); }, items = async () => (await phone()).items.map(({ w, ...x }) => x).sort((a, b) => a.id < b.id ? -1 : 1);
    await srv('/reset'); await ctl('mode=ok&who=me@example.com&wipe=1'); net(true); sh('pm clear app.myexpenses'); await open();
    await add('250.50', 'Lunch'); await add('1200', '=1+1'); await add('5', '007'); await click('open-more');
    await ctl('who=!cancel'); await click('google'); await msg(/No email was chosen/); await ctl('who=me@example.com&mode=off'); await click('google'); await msg(/does not know this app/); assert.equal((await phone()).sync.on, false);
    await ctl('mode=lose'); await click('google'); await msg(/did not answer/); await ctl('mode=ok'); await click('google'); await msg(/Everything is in the sheet|Found your sheet/); await settled(); // the answer about the new sheet was lost: no second sheet
    let f = await one(), r = await cells(); assert.equal(f.name, 'My expenses backup'); assert.deepEqual(f.tabs[0].hide, [6, 8]); assert.equal(f.tabs[1].hidden, true); assert.deepEqual(f.tabs[0].rows[0].slice(0, 4), ['Date', 'Category', 'Note', 'Amount']);
    assert.deepEqual(r.map(c => [c[2], c[3], c[5], c[8]]), [['Lunch', 250.5, '', 'Expense'], ['=1+1', 1200, '', 'Expense'], ['007', 5, '', 'Expense']]); const d = JSON.parse(r[0][7]).d; assert.equal(new Date((r[0][0] - 25569) * 864e5).toISOString().slice(0, 10), d);
    await js('goBack()'); await ctl('expire=1'); await add('99', 'automatic'); await until('job sent it', async () => (await cells()).length === 4); await settled();
    const x = (await phone()).items.find(i => i.n === '007'); await js(`Phone.save(${JSON.stringify(JSON.stringify([{ ...x, x: 1 }]))})`); await until('delete marked', async () => (await cells()).find(c => c[2] === '007')[5] === 'Deleted (was 5)'); await settled();
    await ctl('mode=lose'); await add('7', 'reply lost'); await until('sheet has it', async () => (await cells()).some(c => c[2] === 'reply lost')); await until('not confirmed', async () => (await phone()).sync.err === 'net'); await ctl('mode=ok'); await js('Phone.backUpNow()'); await settled(); assert.equal((await cells()).filter(c => c[2] === 'reply lost').length, 1); console.log('  sheet made once, automatic backup, new pass after the old one ran out, nothing sent twice');
    net(false); await until('offline', () => js('!navigator.onLine')); await add('31', 'closed app'); sh('input keyevent HOME'); await sleep(8000); sh('kill -9 ' + sh('pidof app.myexpenses')); await ctl('expire=1'); net(true); await until('sent while closed', async () => (await cells()).some(c => c[2] === 'closed app'), 280000); await open(); await settled(); console.log('  sent while the app was closed');
    await click('open-more'); await ctl('drop=' + (await cells())[0][6]); await now(/Everything is in the sheet/); assert.ok((await cells()).some(c => c[2] === 'Lunch')); await ctl('droptab=1001'); await now(/Everything is in the sheet/); assert.equal((await one()).tabs.find(t => t.id === 1001).rows.length, 6); // 5 entries and the heading
    await js(`Phone.settings(JSON.stringify({ cur: 'INR', budget: 5000000, cats: ['Rent'] }))`); await now(/Everything is in the sheet/);
    await ctl('mode=signin&expire=1'); sh('am force-stop app.myexpenses'); await open(); await click('open-more'); await now(/sign in again/); assert.ok(await js(`!${el('again')}.hidden && !${el('note')}.hidden`)); await ctl('mode=ok'); await click('again'); await msg(/Everything is in the sheet/); await settled();
    const old = await items(); assert.equal(old.length, 5);
    await ctl('trash=1'); await now(/bin of your Google Drive/); sh('pm clear app.myexpenses'); await open(); await click('open-more'); await click('google'); await msg(/bin of your Google Drive/); await one(); await ctl('trash=0'); assert.equal((await phone()).sync.on, false);
    await click('google'); console.log('  new phone: ' + await msg(/Welcome back/)); assert.deepEqual(await items(), old); await one(); assert.equal((await phone()).set.budget, 5000000); assert.equal((await phone()).sync.wait, 0);
    await js(`Phone.save(JSON.stringify(Array.from({ length: 2300 }, (_, i) => ({ id: 'many' + i, a: 1000 + i, c: 'Food', n: 'n' + i, d: '2026-01-1' + i % 9, t: 'e' }))))`); let t = Date.now(); await now(/Everything is in the sheet/); await settled(); assert.equal(new Set((await cells()).map(c => c[6])).size, (await cells()).length); assert.equal((await cells()).filter(c => c[6].startsWith('many')).length, 2300); console.log('  2,300 entries sent in', Math.round((Date.now() - t) / 1000), 's');
    await ctl('who=other@example.com'); await click('leave'); await click('yes'); await click('google'); await msg(/made a sheet named/); await settled(); assert.equal((await G()).files.length, 2); // another email never touches the first one's sheet
    await ctl('who=me@example.com'); sh('pm clear app.myexpenses'); await open(); await click('open-more'); await click('google'); await msg(/Welcome back/); assert.equal((await items()).length, 2305); await js('goBack()');
  },
};
/* Version 7 whose only backup was a file in Google Drive, or version 8 with that file and a sheet. The file's details are written straight into the phone's database. */
async function upgradedrive(oldApk, newApk, both) {
  await mode('ok'); net(true); try { sh('pm uninstall app.myexpenses'); } catch { /* not there */ } execSync('adb install --no-incremental ' + oldApk); await srv('/reset'); await open(); await add('250.50', 'before update'); await add('5', '007');
  const items = async () => (await phone()).items.map(({ w, ...x }) => x).sort((a, b) => a.id < b.id ? -1 : 1), old = await items(); assert.equal(old.length, 2); if (both) { await connect(); await until('in the sheet', async () => (await state()).rows.length === 2); await sleep(3000); }
  sh('am force-stop app.myexpenses'); const k = both ? 'fileLink' : 'link', t = both ? 'fileLast' : 'last';
  require('fs').writeFileSync('/tmp/drive.sql', `INSERT OR REPLACE INTO meta VALUES('${k}','file:content://com.google.android.apps.docs.storage/document/x'),('fileName','My expenses backup.json'),('${t}','5');\n` + (both ? 'UPDATE item SET filed=ver;' : 'UPDATE item SET acked=ver;') + '\n');
  execSync('adb push /tmp/drive.sql /data/local/tmp/drive.sql'); sh('sqlite3 /data/data/app.myexpenses/databases/expenses.db < /data/local/tmp/drive.sql'); await open(); assert.ok(both ? (await phone()).sync.file.on : (await phone()).sync.file); assert.deepEqual(await items(), old);
  execSync('adb install -r --no-incremental ' + newApk); await open(); assert.deepEqual(await items(), old); let y = (await phone()).sync; assert.equal(y.drive, true); assert.equal(y.on, both); assert.ok(await js(`!${el('ended')}.hidden`)); assert.ok(!/content:/.test(sh('sqlite3 /data/data/app.myexpenses/databases/expenses.db "select v from meta"')));
  await js(`${el('ended-ok')}.click()`); y = (await phone()).sync; assert.equal(y.drive, false); if (!both) { await connect(); await until('everything goes to the new sheet', async () => (await state()).rows.length === 2); } await settled(); await js('goBack()');
  await add('12', 'after update'); await until('automatic', async () => (await state()).rows.length === 3); await settled(); console.log(both ? '  the sheet stayed connected and goes on by itself' : '  entries kept, Drive said to have ended, everything went to a new sheet');
}
/* Monthly entries made by the phone itself: right days, sent to the sheet, never twice, also not after deleting one, a restart, or on a new phone. */
async function monthly() {
  const pad = n => String(n).padStart(2, '0'), [Y, M, D] = sh('date +%Y-%m-%d').split('-').map(Number), today = `${Y}-${pad(M)}-${pad(D)}`, want = [];
  for (let i = -5; i <= 0; i++) { const f = new Date(Date.UTC(Y, M - 1 + i, 1)), y = f.getUTCFullYear(), m = f.getUTCMonth() + 1, d = `${y}-${pad(m)}-${pad(Math.min(31, new Date(Date.UTC(y, m, 0)).getUTCDate()))}`; if (d <= today) want.push([`m-salary1-${y}${pad(m)}`, d, 62000000, 'i', 'w1']); }
  const from = want[0][1].slice(0, 8) + '01', mine = async () => (await phone()).items.filter(x => x.id.startsWith('m-')).map(x => [x.id, x.d, x.a, x.t, x.k]).sort(), before = (await state()).rows.length, set = (await phone()).set;
  set.monthly = [{ id: 'salary1', t: 'i', a: 62000000, c: 'Income', n: 'Salary', k: 'w1', k2: '', day: 31, from, off: 0 }, { id: 'paused1', t: 'e', a: 5000, c: 'Bills', n: 'Off', k: 'w1', k2: '', day: 1, from, off: 1 }];
  await js(`Phone.settings(${JSON.stringify(JSON.stringify(set))})`); assert.deepEqual(await mine(), want); await settled(); assert.equal((await state()).rows.length, before + want.length);
  const [gone] = want.splice(1, 1), x = (await phone()).items.find(i => i.id === gone[0]); await js(`Phone.save(${JSON.stringify(JSON.stringify([{ ...x, x: 1 }]))})`); await settled();
  sh('am force-stop app.myexpenses'); await open(); assert.deepEqual(await mine(), want); assert.deepEqual((await phone()).skip, [gone[0]]);
  sh('pm clear app.myexpenses'); await open(); await connect(); await until('restored', async () => (await mine()).length === want.length); await settled(); await sleep(1500); assert.deepEqual(await mine(), want); assert.equal((await phone()).set.monthly.length, 2); assert.equal((await state()).rows.length, before + want.length + 1);
  console.log(`  monthly: ${want.length + 1} salaries, on the last day of each month: ${want.map(w => w[1]).join(', ')}; none twice, the deleted one stays deleted, also on a new phone`);
}
/* The app is closed and a monthly entry becomes due: the daily background job adds it and sends it, without opening the app. Needs adb root. */
async function due() {
  await settled(); const today = sh('date +%Y-%m-%d'), s = (await phone()).set, n = (await state()).rows.length, id = 'rent' + Date.now() % 1e6;
  s.monthly = [...s.monthly || [], { id, t: 'e', a: 14500000, c: 'Bills', n: 'Rent', k: 'w1', k2: '', day: +today.slice(8), from: today, off: 0 }];
  sh('input keyevent HOME'); await sleep(8000); sh('kill -9 ' + sh('pidof app.myexpenses')); await sleep(2000);
  require('fs').writeFileSync('/tmp/rule.sql', `UPDATE meta SET v='${JSON.stringify(s).replace(/'/g, "''")}' WHERE k='set';\n`); execSync('adb push /tmp/rule.sql /data/local/tmp/rule.sql'); sh('sqlite3 /data/data/app.myexpenses/databases/expenses.db < /data/local/tmp/rule.sql');
  const daily = sh('dumpsys jobscheduler app.myexpenses').split(/\n(?=  JOB )/).find(j => /PERIODIC/.test(j)).match(/JOB #u0a\d+\/(\d+)/)[1]; sh('cmd jobscheduler run -f app.myexpenses ' + daily);
  await until('rent in the sheet', async () => (await state()).rows.length === n + 1); assert.ok(!/ResumedActivity.*myexpenses/.test(sh('dumpsys activity activities'))); console.log('  rent was added and sent while the app was closed');
  await open(); await settled(); assert.deepEqual((await phone()).items.filter(x => x.id.startsWith('m-' + id)).map(x => [x.d, x.a, x.n]), [[today, 14500000, 'Rent']]);
}
async function upgrade(oldApk, newApk) {
  await mode('ok'); net(true); try { sh('pm uninstall app.myexpenses'); } catch { /* not there */ }
  execSync('adb install --no-incremental ' + oldApk); await srv('/reset'); await open();
  await add('250.50', 'before update'); await add('5', '007'); await connect(); await settled(); await js('goBack()');
  net(false); await until('offline', () => js('!navigator.onLine')); await add('12', 'waiting during update'); await js(`Phone.settings(JSON.stringify({ cur: 'INR', budget: 5000000, cats: ['Rent'] }))`);
  const old = await phone(), key = l => l.map(x => [x.id, x.a, x.c, x.n, x.d, x.u].join()).sort();
  execSync('adb install -r --no-incremental ' + newApk); await open();
  const p = await phone(); assert.deepEqual(key(p.items), key(old.items)); assert.equal(p.sync.wait, 1); assert.ok(p.sync.on); assert.deepEqual([p.set.budget, p.set.cats], [5000000, ['Rent']]); console.log('  expenses, link, settings and the waiting change survived the update');
  // the new keys and a new category, on the real phone screen
  const press = s => js(`document.querySelector(${JSON.stringify(s)}).click()`), read = i => js(`${el(i)}.innerText.trim()`);
  await press('#add'); await press('#kday'); await press('#quick [data-ago="1"]'); assert.equal(await read('kday'), 'Yesterday'); await press('#catnew'); await js(`${el('cn')}.value='Bijli bill';${el('cn')}.dispatchEvent(new Event('input'))`); await press('#csave'); await press('#pad [data-d="7"]'); await press('#form [type=submit]');
  const cat = (await phone()).items.find(x => x.c === 'Bijli bill'); assert.equal(cat.a, 7000); const look = (await phone()).set; assert.deepEqual([look.cats, look.look['Bijli bill']], [['Rent', 'Bijli bill'], ['zap', 48]]); await js(`Phone.save(${JSON.stringify('[]')})`); await press('#undo'); assert.equal((await phone()).items.length, old.items.length);
  const row = o => ({ c: '', n: '', d: '2026-12-28', k: '', k2: '', g: '', ...o });
  const rows = [row({ id: 'w1', t: 'W', a: 50000000, n: 'HDFC' }), row({ id: 'w2', t: 'W', a: 0, n: 'Cash' }), row({ id: 'g1', t: 'G', a: 20000000, n: 'Trip', k: 'w1' }), row({ id: 'i1', t: 'i', a: 1000000, k: 'w1' }),
    row({ id: 'm1', t: 'm', a: 2000000, k: 'w1', k2: 'w2' }), row({ id: 's1', t: 's', a: 9000000, g: 'g1', k: 'w1' }), row({ id: 'u1', t: 'e', a: 4000000, g: 'g1', k: 'w1', c: 'Fun', n: 'Hotel' })];
  const save = l => js(`Phone.save(${JSON.stringify(JSON.stringify(l))})`);
  assert.equal(await save(rows), true); assert.equal(await save([row({ id: 'bad', t: 'm', a: 5, k: 'w1', k2: 'w1' })]), false);
  const tab = async (v, box) => (await js(`document.querySelector('#tabs [data-v=${v}]').click();${el(box)}.innerText`)).replace(/\s+/g, ' ');
  await sleep(1500); const seen = [await tab('acc', 'accs'), await tab('save', 'goals')];
  assert.match(seen[0], /HDFC .45,000 .40,000 free · .5,000 set aside/); assert.match(seen[0], /Cash .2,000/); assert.match(seen[1], /.9,000 of .20,000 saved .4,000 used · .11,000 to go/);
  assert.equal(await save([row({ id: 'i2', t: 'i', a: 3000000, n: 'Gift', c: 'Income' })]), true); await sleep(1500); // income without an account changes no balance
  assert.equal(await tab('acc', 'accs'), seen[0]); const c = await tab('chart', 'charts'); assert.match(c, /Income .4,000 Expenses .4,267\.50/); assert.match(c, /Fun 94%/); console.log('  charts:', c.slice(0, 120));
  // Insights, with a date for the goal: worked out on the phone, and kept in the sheet with the settings
  await press('#tabs [data-v=save]'); await press('#goals [data-open=g1]'); const due = new Date().getFullYear() + 1 + '-12'; await js(`${el('td')}.value='${due}'`); await press('#thing [type=submit]'); assert.deepEqual((await phone()).set.by, { g1: due });
  seen[1] = await tab('save', 'goals'); assert.match(seen[1], /Put aside .[\d,.]+ a month to have it by Dec/); const ins = await tab('ins', 'ins'); assert.match(ins, /How this is worked out Income so far .4,000/); assert.match(ins, /What if I spend less/); assert.match(await read('total'), /a day|₹0/); console.log('  insights:', ins.slice(0, 160));
  net(true); await until('all in the sheet', async () => (await state()).rows.length === 12); await settled(); console.log('  sheet, columns after Data:', JSON.stringify((await state()).rows.slice(-3).map(r => r.slice(7))));
  const all = (await phone()).items.map(({ w, ...x }) => x).sort((a, b) => a.id < b.id ? -1 : 1);
  sh('pm clear app.myexpenses'); await open(); await connect(); await until('restored', async () => (await phone()).items.length === 11); await settled(); { const s = (await phone()).set; assert.deepEqual([s.cats, s.look, s.budget], [look.cats, look.look, 5000000]); assert.deepEqual(s.by, { g1: due }); console.log('  a new phone gets the categories and their pictures from the sheet'); }
  assert.deepEqual((await phone()).items.sort((a, b) => a.id < b.id ? -1 : 1), all); await js('goBack()'); await sleep(500); assert.deepEqual([await tab('acc', 'accs'), await tab('save', 'goals')], seen);
  await monthly();
}
const shown = () => sh('dumpsys notification --noredact').split(/NotificationRecord\(/).slice(1).filter(s => /^\S+ pkg=app\.myexpenses|pkg=app\.myexpenses/.test(s.slice(0, 200)) && /android\.title=/.test(s)).map(s => /android\.title=\S+ \((.*)\)/.exec(s)?.[1] || '');
/* Reminders, on their own: needs an emulator with `adb root`, because it sets the clock. */
async function remind() {
  execSync('adb root'); await sleep(3000); execSync('adb wait-for-device'); sh('settings put global auto_time 0'); sh('settings put global auto_time_zone 0');
  const clock = s => sh('date ' + s); // MMDDhhmmYYYY.ss
  sh('pm clear app.myexpenses'); sh('am force-stop app.myexpenses'); clock('070310002027.00'); await sleep(2000); await open();
  const rule = { id: 'rent1', t: 'e', a: 9500000, c: 'Bills', n: 'Rent', k: '', k2: '', day: 5, from: '2027-07-05', off: 0 };
  await js(`Phone.settings(${JSON.stringify(JSON.stringify({ cur: 'INR', monthly: [rule], remind: { bill: 1, over: 1, quiet: 3 } }))});onPhone({what:'changed'})`); await sleep(500);
  assert.equal(await js('Phone.mayNotify()'), true); assert.match(sh('dumpsys alarm'), /\*walarm\*:app\.myexpenses\/\.Remind/); assert.equal(shown().length, 0);
  // closed, then the clock reaches 9 on the day before
  sh('input keyevent HOME'); await sleep(1500); sh('am kill app.myexpenses'); await sleep(1000); let gone = ''; try { gone = sh('pidof app.myexpenses'); } catch { /* not running */ } assert.equal(gone, '', 'the app is really closed');
  clock('070408592027.50'); await until('the reminder', () => shown().includes('Rent is tomorrow'), 90000 * (process.env.SLOW || 1)); console.log('  shown while the app was closed');
  // pressed: opens the right screen, and it does not come again
  sh('cmd statusbar expand-notifications'); await sleep(2500); execSync('adb exec-out screencap -p > /tmp/remind-1.png');
  await open(); assert.deepEqual(await js('JSON.parse(Phone.load()).told'), ['bill-rent1-2027-07-05']); sh('cmd statusbar collapse'); sh('service call notification 1'); await sleep(2000); assert.equal(shown().length, 0);
  clock('070408582027.00'); await sleep(1500); await js(`onPhone({what:'changed'})`); clock('070408592027.55'); await sleep(12000); assert.equal(shown().length, 0, 'never twice');
  sh('am start -n app.myexpenses/.MainActivity --es open month'); await until('monthly entries open', () => js(`${el('monp')}.open`)); await js('goBack()');
  sh('am force-stop app.myexpenses'); sh('am start -n app.myexpenses/.MainActivity --es open add'); await sleep(1000); await open(); await until('the form opens from a closed app', () => js(`${el('form')}.open`)); await js('goBack()');
  // overspending: said the next morning
  clock('071220002027.00'); await sleep(1500); await js(`Phone.settings(${JSON.stringify(JSON.stringify({ cur: 'INR', budget: 10000000, monthly: [rule], remind: { bill: 1, over: 1, quiet: 3 } }))});onPhone({what:'changed'})`); await js(`Phone.save(JSON.stringify([{id:'big1',t:'e',a:9000000,c:'Food',n:'Party',d:'2027-07-12'}]));onPhone({what:'changed'})`); await sleep(500);
  sh('input keyevent HOME'); await sleep(1000); sh('am kill app.myexpenses'); clock('071308592027.50'); await until('the warning', () => shown().some(t => /more than you have|budget/.test(t)), 90000 * (process.env.SLOW || 1)); console.log('  ' + shown().join(' | '));
}

/** A restart. Runs after `remind`, or alone. */
async function remindboot(alone) {
  const clock = s => sh('date ' + s), root = () => until('root', () => { try { execSync('adb root', { stdio: 'pipe', timeout: 90000 }); } catch { /* slow phone: asks again */ } return sh('id -u') === '0'; });
  await root();
  if (alone) {
    sh('settings put global auto_time 0'); sh('settings put global auto_time_zone 0'); sh('pm clear app.myexpenses'); clock('071220002027.00'); await sleep(2000); await open();
    await js(`Phone.settings(${JSON.stringify(JSON.stringify({ cur: 'INR', remind: { bill: 1, over: 1, quiet: 3 } }))});Phone.save(JSON.stringify([{id:'big1',t:'e',a:9000000,c:'Food',n:'Party',d:'2027-07-12'}]));onPhone({what:'changed'})`); await sleep(1500); sh('input keyevent HOME');
  }
  // three quiet days, at 8 in the evening; the phone was restarted in between
  sh('service call notification 1'); sh('sync'); execSync('adb reboot'); await sleep(5000); execSync('adb wait-for-device'); await until('restarted', () => sh('getprop sys.boot_completed') === '1', 600000); await sleep(20000);
  await root(); sh('settings put global auto_time 0'); clock('071519592027.40'); await until('the quiet reminder after a restart', () => shown().includes('Anything to add?'), 180000 * (process.env.SLOW || 1)); console.log('  shown after a restart, without opening the app');
}

/** Notifications switched off for this app, as in the phone's settings. Needs test/Switch.java as /data/local/tmp/switch.jar (javac, then D8). */
async function remindblocked() {
  const clock = s => sh('date ' + s), flip = on => sh(`CLASSPATH=/data/local/tmp/switch.jar app_process / Switch app.myexpenses ${sh('stat -c %u /data/data/app.myexpenses')} ${on}`);
  const rule = { id: 'rent1', t: 'e', a: 9500000, c: 'Bills', n: 'Rent', k: '', k2: '', day: 5, from: '2027-07-05', off: 0 };
  sh('settings put global auto_time 0'); sh('settings put global auto_time_zone 0'); sh('pm clear app.myexpenses'); clock('070310002027.00'); await sleep(2000); flip(false); await open();
  await js(`Phone.settings(${JSON.stringify(JSON.stringify({ cur: 'INR', monthly: [rule], remind: { bill: 1, over: 1, quiet: 3 } }))});onPhone({what:'changed'})`); await sleep(500);
  assert.equal(await js('Phone.mayNotify()'), false); assert.match(await js(`${el('rems')}.textContent`), /Blocked/);
  clock('070408592027.50'); await sleep(40000); assert.equal(shown().length, 0);
  flip(true); assert.equal(await js('Phone.mayNotify()'), true); await js(`onPhone({what:'changed'})`); assert.doesNotMatch(await js(`${el('rems')}.textContent`), /Blocked/);
  await js('Phone.testReminder()'); await until('the test reminder', () => shown().includes('Reminders work'));
}

(async () => {
  sh('settings put global captive_portal_mode 0'); // the practice phone has no real internet for Android to check
  if (process.argv[2] === 'upgradedrive') { await upgradedrive(process.argv[3], process.argv[4], process.argv[5] === 'both'); console.log('ok upgradedrive'); process.exit(0); }
  if (process.argv[2] === 'upgrade') { await upgrade(process.argv[3], process.argv[4]); console.log('ok upgrade'); process.exit(0); }
  if (process.argv[2] === 'remind') { await remind(); await remindboot(); await remindblocked(); console.log('ok remind'); process.exit(0); }
  if (process.argv[2] === 'remindblocked') { await remindblocked(); console.log('ok remindblocked'); process.exit(0); }
  if (process.argv[2] === 'remindboot') { await remindboot(true); console.log('ok remindboot'); process.exit(0); }
  if (process.argv[2] === 'due') { await open(); await due(); console.log('ok due'); process.exit(0); } // after upgrade
  const todo = process.argv.slice(2); if (todo[0] && todo[0] !== 'basics') await open();
  for (const k of todo.length ? todo : Object.keys(parts)) { const t = Date.now(); await parts[k](); console.log('ok', k, Math.round((Date.now() - t) / 1000) + 's'); }
  process.exit(0);
})().catch(e => { console.error('FAILED', e); process.exit(1); });
