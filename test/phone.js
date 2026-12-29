// Runs the test build (TEST=1 ./build.sh) on a connected Android device or emulator, with test/server.js running on this computer.
// "file" also needs the practice Drive: test/cloud/build.sh, adb root, and adb shell pm install --force-queryable FILE (its file screen hides new apps otherwise).
// Usage: node test/phone.js [part ...]   parts: basics trouble closed restore google file both bothclosed bothnew filenew filelost fileclosed restarted.
// On their own: upgrade <old test.apk> <new test.apk>; oldfile <version 7 test.apk>, then upgradefile <new test.apk>.
const { execSync } = require('child_process'), assert = require('node:assert/strict');
const sh = c => execSync('adb shell ' + JSON.stringify(c), { encoding: 'utf8' }).trim();
const sleep = ms => new Promise(r => setTimeout(r, ms)), srv = async p => (await fetch('http://127.0.0.1:8099' + p)).text();
const state = async () => JSON.parse(await srv('/state')), mode = m => srv('/ctl?mode=' + m);
const CODE = 'http://10.0.2.2:8099/macros/s/test/exec#' + 'a'.repeat(40);
let ws, id = 0, wait = {};
async function until(what, f, ms = 120000) { const end = Date.now() + ms; for (;;) { try { const v = await f(); if (v) return v; } catch (e) { if (Date.now() > end) throw e; } if (Date.now() > end) throw new Error('timed out: ' + what); await sleep(700); } }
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
    const k = ++id, t = setTimeout(() => n(new Error('no answer: ' + expression)), 60000); ws.send(JSON.stringify({ id: k, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    wait[k] = d => { clearTimeout(t); d.result?.exceptionDetails ? n(new Error(JSON.stringify(d.result.exceptionDetails.exception?.description))) : y(d.result.result.value); };
  });
}
const el = i => `document.getElementById('${i}')`;
const add = (a, n) => js(`${el('add')}.click();${el('amt')}.value='${a}';${el('memo')}.value=${JSON.stringify(n)};document.querySelector('#form [type=submit]').click();${el('form')}.open`).then(o => assert.equal(o, false));
const phone = async () => JSON.parse(await js('Phone.load()'));
const net = on => sh('cmd connectivity airplane-mode ' + (on ? 'disable' : 'enable'));
const settled = (w = 'sheet') => until('backed up', async () => { const y = (await phone()).sync, s = y[w] || y; // version 7 and older had one
   return s.on && !s.wait && !s.busy && !s.err; });
const connect = () => js(`${el('open-more')}.click();${el('code')}.value=${JSON.stringify(' ' + CODE + '\n')};${el('connect')}.click()`);
function practiceDrive() {
  let picking = false;
  const D = 'run-as app.practicedrive ', dir = 'files/drive/', NAME = 'My expenses backup.json', q = n => `'${dir}${n}'`;
  const drive = m => sh(`${D}sh -c "echo ${m} > files/mode"`), raw = (n = NAME) => sh(D + 'cat ' + q(n)), book = () => JSON.parse(raw());
  const click = i => js(`${el(i)}.click()`), items = async () => (await phone()).items.map(({ w, ...x }) => x).sort((a, b) => a.id < b.id ? -1 : 1);
  const msg = re => until('message ' + re, async () => { const t = await js(`${el('msg')}.textContent`); return re.test(t) && t; }, 90000), now = async re => { await until('not busy', () => js(`${el('fnow')}.disabled ? false : (${el('msg')}.textContent = '', ${el('fnow')}.click(), true)`)); return msg(re); }; // the button is off while the phone backs up by itself
  const find = re => { let x = ''; try { x = execSync('adb exec-out uiautomator dump /dev/tty', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
    const n = (x.match(/<node [^>]*>/g) || []).filter(n => / enabled="true"/.test(n)).find(n => [/ text="([^"]*)"/, / content-desc="([^"]*)"/].some(k => re.test(n.match(k)?.[1] || ''))); const b = n?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); return b && [(+b[1] + +b[3]) / 2, (+b[2] + +b[4]) / 2]; };
  const tap = async re => { const [x, y] = await until('on screen ' + re, () => find(re), 90000); sh(`input tap ${x} ${y}`); await sleep(1500); };
  const place = async re => { await tap(/^Show roots$/); await tap(re); }, make = async () => { await click('fnew'); await saveIn(); }, saveIn = () => until('saved', async () => { if (find(/^Close settings$/)) return true; const at = find(/^Save to$/) ? find(/^Practice Drive$/) : find(/^Practice Drive$/) ? find(/^SAVE$/i) : find(/^Show roots$/); if (at) { sh(`input tap ${at[0]} ${at[1]}`); await sleep(2500); } return false; }, 300000), 
    /* the list of files ignores "input tap", so this is a real touch from the emulator */ choose = n => (picking = false, until('picked ' + n, async () => { if (find(/^Close settings$/)) return picking; const at = find(n) || find(/^Practice Drive$/) || find(/^Show roots$/); if (at) { picking = true; for (const on of [1, 0]) { execSync(`adb emu event mouse ${at[0]} ${at[1]} 0 ${on}`); await sleep(150); } await sleep(2500); } return false; }, 300000));
  return { D, NAME, q, drive, raw, book, click, items, msg, now, find, tap, place, make, saveIn, choose };
}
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
    await until('phone knows it is not confirmed', async () => (await phone()).sync.sheet.err === 'net'); assert.ok((await phone()).sync.sheet.wait >= 1);
    await mode('ok'); await js("Phone.backUpNow('sheet')"); await settled(); assert.equal((await state()).rows.filter(r => r[1] === 'reply lost').length, 1);
    await mode('slow'); await add('8', 'first text'); const x = await until('saved', async () => (await phone()).items.find(i => i.n === 'first text'));
    await until('being sent', async () => (await state()).rows.some(r => r[1] === 'first text'));
    await js(`Phone.save(${JSON.stringify(JSON.stringify([{ ...x, n: 'second text' }]))})`); await mode('ok');
    await until('edit arrives', async () => (await state()).rows.some(r => r[1] === 'second text')); await settled(); assert.ok(!(await state()).rows.some(r => r[1] === 'first text'));
    await srv('/edit?drop=' + x.id); assert.ok(!(await state()).rows.some(r => r[1] === 'second text')); await js("Phone.backUpNow('sheet')"); await until('put back', async () => (await state()).rows.some(r => r[1] === 'second text')); await settled();
    await mode('html'); await add('9', 'while signed out'); await until('link problem shown', async () => (await phone()).sync.sheet.err === 'link'); assert.ok(await js(`!${el('note')}.hidden`)); assert.equal((await phone()).sync.sheet.wait, 1);
    await mode('down'); await js("Phone.backUpNow('sheet')"); await until('google problem', async () => (await phone()).sync.sheet.err === 'google'); await mode('ok'); await js("Phone.backUpNow('sheet')"); await settled();
  },
  async closed() {
    net(false); await until('offline', () => js('!navigator.onLine')); const before = (await state()).rows.length;
    for (let i = 0; i < 5; i++) await add(String(20 + i), 'offline ' + i);
    assert.equal((await phone()).sync.sheet.wait, 5); assert.match(await js(`${el('back')}.textContent`), /5 changes waiting for internet/); assert.equal((await state()).rows.length, before);
    sh('input keyevent HOME'); await sleep(8000); const pid = sh('pidof app.myexpenses'); sh('kill -9 ' + pid); await sleep(3000); let now = ''; try { now = sh('pidof app.myexpenses'); } catch { /* not running */ } assert.notEqual(now, pid);
    console.log('  app closed, turning internet on'); const t = Date.now(); net(true);
    await until('sent while closed', async () => (await state()).rows.length === before + 5, 280000); console.log('  sent', Math.round((Date.now() - t) / 1000), 's after internet returned');
    assert.ok(!/ResumedActivity.*myexpenses/.test(sh('dumpsys activity activities'))); assert.match(sh('dumpsys jobscheduler app.myexpenses'), /PERIODIC/);
    await open(); await settled();
  },
  async restore() {
    const old = (await phone()).items.map(({ w, ...x }) => x).sort((a, b) => a.id < b.id ? -1 : 1); assert.ok(old.length > 5);
    sh('pm clear app.myexpenses'); await open(); assert.equal((await phone()).items.length, 0);
    await connect(); await until('offer', () => js(`!${el('plan')}.hidden`)); console.log('  ' + await js(`${el('plan')}.querySelector('p').textContent`));
    await js(`${el('yes')}.click()`); await until('restored', async () => (await phone()).items.length === old.length); await settled();
    assert.deepEqual((await phone()).items.sort((a, b) => a.id < b.id ? -1 : 1), old);
  },
  async google() {
    const G = async () => JSON.parse(await srv('/gstate')), ctl = q => srv('/gctl?' + q), one = async () => { const s = await G(); assert.equal(s.files.length, 1); assert.ok(!s.refused || /^No grid/.test(s.refused), s.refused); return s.files[0]; };
    const cells = async () => (await one()).tabs.find(t => t.id === 1001).rows.slice(1), msg = re => until('message ' + re, async () => { const t = await js(`${el('msg')}.textContent`); return re.test(t) && t; }, 240000);
    const click = i => js(`${el(i)}.click()`), now = async re => { await click('snow'); return msg(re); }, items = async () => (await phone()).items.map(({ w, ...x }) => x).sort((a, b) => a.id < b.id ? -1 : 1);
    await srv('/reset'); await ctl('mode=ok&who=me@example.com&wipe=1'); net(true); sh('pm clear app.myexpenses'); await open();
    await add('250.50', 'Lunch'); await add('1200', '=1+1'); await add('5', '007'); await click('open-more');
    await ctl('who=!cancel'); await click('google'); await msg(/No email was chosen/); await ctl('who=me@example.com&mode=off'); await click('google'); await msg(/does not know this app/); assert.equal((await phone()).sync.sheet.on, false);
    await ctl('mode=lose'); await click('google'); await msg(/did not answer/); await ctl('mode=ok'); await click('google'); await msg(/Everything is backed up|Found your backup/); await settled(); // the answer about the new sheet was lost: no second sheet
    let f = await one(), r = await cells(); assert.equal(f.name, 'My expenses backup'); assert.deepEqual(f.tabs[0].hide, [6, 8]); assert.equal(f.tabs[1].hidden, true); assert.deepEqual(f.tabs[0].rows[0].slice(0, 4), ['Date', 'Category', 'Note', 'Amount']);
    assert.deepEqual(r.map(c => [c[2], c[3], c[5], c[8]]), [['Lunch', 250.5, '', 'Expense'], ['=1+1', 1200, '', 'Expense'], ['007', 5, '', 'Expense']]); const d = JSON.parse(r[0][7]).d; assert.equal(new Date((r[0][0] - 25569) * 864e5).toISOString().slice(0, 10), d);
    await js('goBack()'); await ctl('expire=1'); await add('99', 'automatic'); await until('job sent it', async () => (await cells()).length === 4); await settled();
    const x = (await phone()).items.find(i => i.n === '007'); await js(`Phone.save(${JSON.stringify(JSON.stringify([{ ...x, x: 1 }]))})`); await until('delete marked', async () => (await cells()).find(c => c[2] === '007')[5] === 'Deleted (was 5)'); await settled();
    await ctl('mode=lose'); await add('7', 'reply lost'); await until('sheet has it', async () => (await cells()).some(c => c[2] === 'reply lost')); await until('not confirmed', async () => (await phone()).sync.sheet.err === 'net'); await ctl('mode=ok'); await js("Phone.backUpNow('sheet')"); await settled(); assert.equal((await cells()).filter(c => c[2] === 'reply lost').length, 1); console.log('  sheet made once, automatic backup, new pass after the old one ran out, nothing sent twice');
    net(false); await until('offline', () => js('!navigator.onLine')); await add('31', 'closed app'); sh('input keyevent HOME'); await sleep(8000); sh('kill -9 ' + sh('pidof app.myexpenses')); await ctl('expire=1'); net(true); await until('sent while closed', async () => (await cells()).some(c => c[2] === 'closed app'), 280000); await open(); await settled(); console.log('  sent while the app was closed');
    await click('open-more'); await ctl('drop=' + (await cells())[0][6]); await now(/Everything is backed up/); assert.ok((await cells()).some(c => c[2] === 'Lunch')); await ctl('droptab=1001'); await now(/Everything is backed up/); assert.equal((await one()).tabs.find(t => t.id === 1001).rows.length, 6); // 5 entries and the heading
    await js(`Phone.settings(JSON.stringify({ cur: 'INR', budget: 5000000, cats: ['Rent'] }))`); await now(/Everything is backed up/);
    await ctl('mode=signin&expire=1'); sh('am force-stop app.myexpenses'); await open(); await click('open-more'); await now(/sign in again/); assert.ok(await js(`!${el('sagain')}.hidden && !${el('note')}.hidden`)); await ctl('mode=ok'); await click('sagain'); await msg(/Everything is backed up/); await settled();
    const old = await items(); assert.equal(old.length, 5);
    await ctl('trash=1'); await now(/bin of your Google Drive/); sh('pm clear app.myexpenses'); await open(); await click('welcome'); await click('google'); await msg(/bin of your Google Drive/); await one(); await ctl('trash=0'); assert.equal((await phone()).sync.sheet.on, false);
    await click('google'); console.log('  new phone: ' + await msg(/Welcome back/)); assert.deepEqual(await items(), old); await one(); assert.equal((await phone()).set.budget, 5000000); assert.equal((await phone()).sync.sheet.wait, 0);
    await js(`Phone.save(JSON.stringify(Array.from({ length: 2300 }, (_, i) => ({ id: 'many' + i, a: 1000 + i, c: 'Food', n: 'n' + i, d: '2026-01-1' + i % 9, t: 'e' }))))`); let t = Date.now(); await now(/Everything is backed up/); await settled(); assert.equal(new Set((await cells()).map(c => c[6])).size, (await cells()).length); assert.equal((await cells()).filter(c => c[6].startsWith('many')).length, 2300); console.log('  2,300 entries sent in', Math.round((Date.now() - t) / 1000), 's');
    await ctl('who=other@example.com'); await click('sleave'); await click('yes'); await click('google'); await msg(/made a sheet named/); await settled(); assert.equal((await G()).files.length, 2); // another email never touches the first one's sheet
    await ctl('who=me@example.com'); sh('pm clear app.myexpenses'); await open(); await click('welcome'); await click('google'); await msg(/Welcome back/); assert.equal((await items()).length, 2305); await js('goBack()');
  },
  /* One file in the practice Drive (test/cloud, installed beside the app), picked in Android's own file screen. */
  async file() {
    const { D, NAME, q, drive, raw, book, click, items, msg, now, find, tap, place, make } = practiceDrive();
    net(true); sh(D + 'mkdir -p files/drive'); sh(D + 'sh -c "rm -f files/drive/* files/mode"'); sh('content query --uri content://app.practicedrive.files/root'); /* the first call wakes a newly installed app */ sh('pm clear app.myexpenses'); await open(); await add('250.50', 'Lunch'); await add('5', '007'); await click('open-more');
    await click('fnew'); await until('file screen', () => find(/^Show roots$/)); sh('input keyevent BACK'); await sleep(1000); if (find(/^Show roots$/)) sh('input keyevent BACK'); await msg(/No file was chosen/);
    await click('fnew'); await place(/^Downloads$/); await tap(/^SAVE$/i); await msg(/only on this phone/); assert.equal((await phone()).sync.file.on, false); assert.ok(!sh('ls /sdcard/Download').includes('expenses')); console.log('  a place on the phone itself is refused, and nothing is left there');
    await make(); await msg(/file is made.*Everything is backed up/); assert.deepEqual([book().count, book().total, book().items.map(x => x.n)], [2, 255500, ['Lunch', '007']]);
    await js('goBack()'); await add('99', 'automatic'); await until('job wrote it', () => book().count === 3); await settled('file'); console.log('  file made, first backup, automatic backup');
    const x = (await phone()).items.find(i => i.n === '007'); await js(`Phone.save(${JSON.stringify(JSON.stringify([{ ...x, x: 1 }]))})`); await until('delete kept apart', () => book().gone.length === 1 && book().count === 2); await settled('file'); await click('open-more');
    for (const [m, n] of [['half', 1], ['empty', 2], ['lost', 3]]) { drive(m); await add(String(n), 'during ' + m); await now(/Not backed up/); assert.ok((await phone()).sync.file.wait >= 1); drive('ok'); await now(/Everything is backed up/); assert.equal(book().count, 2 + n); } console.log('  a write that was cut short, came out empty or got lost is noticed and put right');
    drive('late'); await add('4', 'slow drive'); await now(/Everything is backed up|Not backed up/); await until('arrived', () => book().count === 6); drive('ok'); await now(/Everything is backed up/); await settled('file');
    const file = raw(); sh(D + `cp ${q(NAME)} files/keep.json`); // an older phone's contents appear in the file: they must survive the next write
    const o = JSON.parse(file); o.items.push({ id: 'other1', a: 7000, c: 'Food', n: 'other phone', d: '2026-12-01', u: Date.now(), t: 'e', x: 0 }); o.count++; o.total += 7000; require('fs').writeFileSync('/tmp/other.json', JSON.stringify(o)); execSync('adb push /tmp/other.json /data/local/tmp/other.json'); sh('chmod 644 /data/local/tmp/other.json'); sh(D + `sh -c "cat /data/local/tmp/other.json > ${q(NAME)}"`);
    await add('6', 'after the other phone'); await now(/Everything is backed up/); assert.ok(book().items.some(i => i.id === 'other1')); assert.equal(book().count, 8);
  },
  /* After "file": the sheet is connected as well. Each gets every change, one that fails neither holds up the other nor looks finished. */
  async both() {
    const { drive, book, click, items, msg, now } = practiceDrive(), S = async () => (await phone()).sync, rows = async () => (await state()).rows, n = (await items()).length; await srv('/reset'); await mode('ok'); drive('ok'); await settled('file');
    await connect(); await msg(/Google Sheet: .*Everything is backed up/); await settled(); assert.equal((await rows()).length, n); assert.equal(book().count, n); let s = await S(); assert.ok(s.file.on && s.sheet.on); assert.deepEqual(await js(`[${el('ftag')}.textContent, ${el('stag')}.textContent]`), ['On', 'On']);
    await js('goBack()'); await add('61', 'to both'); await until('both have it', async () => book().count === n + 1 && (await rows()).length === n + 1); await settled(); await settled('file'); console.log('  one entry reached the file and the sheet by itself');
    await mode('html'); const last = (await S()).sheet.last; await add('62', 'sheet stopped'); await until('file has it', () => book().count === n + 2); await settled('file'); await until('sheet says why', async () => (await S()).sheet.err === 'link'); s = await S(); assert.deepEqual([s.sheet.wait, s.file.wait, s.file.err, s.sheet.last], [1, 0, '', last]); assert.match(await js(`${el('note')}.textContent`), /Google Sheet backup has stopped. The other backup is not affected/); assert.match(await js(`${el('back')}.textContent`), /1 change waiting for Google Sheet/);
    await mode('ok'); await js(`Phone.backUpNow('sheet')`); await settled(); assert.equal((await rows()).length, n + 2); console.log('  sheet stopped: the file went on, the sheet showed one change waiting, and caught up later');
    drive('lost'); await add('63', 'file stopped'); await until('sheet has it', async () => (await rows()).length === n + 3); await settled(); await until('file knows', async () => { s = await S(); return s.file.err === 'net' && s.file.wait === 1; }); assert.equal(book().count, n + 2); drive('ok'); await js(`Phone.backUpNow('file')`); await settled('file'); assert.equal(book().count, n + 3); console.log('  file failing: the sheet went on, and the file caught up later');
    await mode('slow'); await add('64', 'slow sheet'); let t = Date.now(); await until('file done while the sheet is slow', () => book().count === n + 4); console.log('  slow sheet: the file was done after', Math.round((Date.now() - t) / 1000), 's'); await mode('ok'); await settled();
    await click('open-more'); await click('sleave'); await click('yes'); s = await S(); assert.ok(!s.sheet.on && s.file.on); await js('goBack()'); await add('65', 'file only'); await until('file has it', () => book().count === n + 5); await settled('file'); assert.equal((await rows()).length, n + 4); await connect(); await settled(); assert.equal((await rows()).length, n + 5); console.log('  sheet disconnected and connected again: the file never stopped');
    await srv('/edit?drop=' + (await phone()).items[0].id); await js(`Phone.backUpNow('sheet')`); await until('put back', async () => (await rows()).length === n + 5); await settled(); assert.equal(book().count, n + 5);
  },
  /* After "both": offline and closed, then a new phone that gets everything from the file and fills an empty sheet. */
  async bothclosed() {
    const { book, items } = practiceDrive(), n = (await items()).length; net(false); await until('offline', () => js('!navigator.onLine')); await js('goBack()'); await add('71', 'closed app'); assert.match(await js(`${el('back')}.textContent`), /1 change waiting for internet/); sh('input keyevent HOME'); await sleep(8000); sh('kill -9 ' + sh('pidof app.myexpenses')); await sleep(2000); net(true);
    await until('both while closed', async () => book().count === n + 1 && (await state()).rows.length === n + 1, 280000); await open(); await settled(); await settled('file'); console.log('  both saved while the app was closed');
  },
  async bothnew() {
    const { book, items, click, choose, msg } = practiceDrive(), old = await items(); await srv('/reset'); sh('pm clear app.myexpenses'); await open(); await connect(); await settled(); await click('fold'); await choose(/^My expenses backup/); await msg(/Welcome back/); assert.deepEqual(await items(), old); await settled('file'); await until('sheet filled', async () => (await state()).rows.length === old.length); await settled(); assert.equal(book().count, old.length); console.log('  new phone: everything came back from the file and went on to the sheet');
  },
  /* After "file": new phones, another file, a deleted file, a closed app. */
  async filenew() {
    const { D, NAME, q, raw, book, click, items, msg, now, tap, place, choose } = practiceDrive(), old = book().items.map(i => i.id).sort(); assert.equal(old.length, 8);
    sh('pm clear app.myexpenses'); await open(); assert.equal((await items()).length, 0); await click('welcome'); await click('fold'); await choose(/^My expenses backup/); console.log('  new phone: ' + await msg(/Welcome back/)); assert.deepEqual((await items()).map(i => i.id).sort(), old); assert.deepEqual(book().items.map(i => i.id).sort(), old); await settled('file');
    sh('pm clear app.myexpenses'); await open(); await add('8', 'typed before restoring'); await click('open-more'); await click('fold'); await choose(/^My expenses backup/); await until('offer', () => js(`!${el('plan')}.hidden`)); await until('added without losing any', () => book().count === 9); await click('yes'); await msg(/Restored from your backup file/); assert.equal((await items()).length, 9); await settled('file');
    sh(D + `sh -c "echo hello > files/drive/notes.json"`); await click('fleave'); await click('yes'); await click('fold'); await choose(/^notes/); await msg(/not a backup from this app/); assert.equal(raw('notes.json'), 'hello'); assert.equal((await phone()).sync.file.on, false); console.log('  another file is refused and left alone'); await click('fold'); await choose(/^My expenses backup/); await settled('file');
  },
  /* After "filenew": the file is deleted, a new one is made, and the app is closed while offline. */
  async filelost() {
    const { D, NAME, q, book, click, items, msg, now, saveIn } = practiceDrive(), n = (await items()).length; await click('open-more');
    sh(D + `rm -f ${q(NAME)}`); await now(/can.t be found/); assert.ok(await js(`!${el('fagain')}.hidden && !${el('note')}.hidden`)); await click('fagain'); await saveIn(); await msg(/Everything is backed up/); assert.equal(book().count, n); console.log('  deleted file: said so, new one made with everything');
  },
  async fileclosed() {
    const { book, items } = practiceDrive(), n = (await items()).length; assert.equal(book().count, n);
    net(false); await until('offline', () => js('!navigator.onLine')); await js('goBack()'); await add('31', 'closed app'); sh('input keyevent HOME'); await sleep(8000); sh('kill -9 ' + sh('pidof app.myexpenses')); await sleep(2000); assert.equal(book().count, n); net(true); await until('saved while closed', () => book().count === n + 1, 280000); await open(); await settled('file'); console.log('  saved while the app was closed');
  },
  /* After "file" and a restart of the phone (adb reboot), before opening the app: a waiting change must arrive, so access and job both survive. */
  async restarted() {
    const book = () => JSON.parse(sh(`run-as app.practicedrive cat 'files/drive/My expenses backup.json'`)), n = book().count; await open(); await add('41', 'after restart'); await until('job wrote it', () => book().count === n + 1, 200000); await settled('file');
    execSync('adb uninstall app.practicedrive'); await js(`${el('open-more')}.click();${el('fnow')}.click()`); console.log('  no Drive app: ' + await until('message', async () => { const t = await js(`${el('msg')}.textContent`); return /missing|may no longer/.test(t) && t; }));
  },
};
/* Version 7 with a backup file and a change that is waiting, then version 8: the file stays connected, in its own place. */
async function upgradefile(newApk) { // the old version is installed and connected to the file: see "oldfile"
  const { book, items, msg, now } = practiceDrive(), old = await items(), n = book().count, last = (await phone()).sync.last; assert.equal((await phone()).sync.wait, 1); assert.equal(old.length, n + 1);
  execSync('adb install -r --no-incremental ' + newApk); await open(); let s = (await phone()).sync; assert.ok(s.file.on && !s.sheet.on); assert.deepEqual([s.file.wait, s.file.last, s.file.name], [1, last, 'My expenses backup.json']); assert.deepEqual(await items(), old);
  net(true); await until('waiting change arrives', () => book().count === n + 1); await settled('file'); await srv('/reset'); await connect(); await settled(); assert.equal((await state()).rows.length, n + 1); console.log('  the file, its last time and the waiting change survived; the sheet was then added beside it');
}
/* Version 7 only: makes the file, backs up, goes offline and adds one entry. */
async function oldfile(oldApk) {
  try { sh('pm uninstall app.myexpenses'); } catch { /* not there */ } net(true); execSync('adb install --no-incremental ' + oldApk); const { D, book, click, make, saveIn } = practiceDrive();
  sh(D + 'mkdir -p files/drive'); sh(D + 'sh -c "rm -f files/drive/* files/mode"'); sh('content query --uri content://app.practicedrive.files/root'); await open(); await add('250.50', 'before update'); await add('5', '007'); await click('open-more'); await make(); await until('saved', () => book().count === 2); await until('confirmed', async () => { const s = (await phone()).sync; return !s.wait && !s.busy && s.last; });
  await js('goBack()'); net(false); await until('offline', () => js('!navigator.onLine')); await add('12', 'waiting during update');
}
async function upgrade(oldApk, newApk) {
  await mode('ok'); net(true); try { sh('pm uninstall app.myexpenses'); } catch { /* not there */ }
  execSync('adb install --no-incremental ' + oldApk); await srv('/reset'); await open();
  await add('250.50', 'before update'); await add('5', '007'); await connect(); await settled(); await js('goBack()');
  net(false); await until('offline', () => js('!navigator.onLine')); await add('12', 'waiting during update');
  const old = await phone(), key = l => l.map(x => [x.id, x.a, x.c, x.n, x.d, x.u].join()).sort();
  execSync('adb install -r --no-incremental ' + newApk); await open();
  const p = await phone(); assert.deepEqual(key(p.items), key(old.items)); assert.equal(p.sync.sheet.wait, 1); assert.ok(p.sync.sheet.on); console.log('  expenses, link and the waiting change survived the update');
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
  net(true); await until('all in the sheet', async () => (await state()).rows.length === 11); await settled(); console.log('  sheet, columns after Data:', JSON.stringify((await state()).rows.slice(-3).map(r => r.slice(7))));
  const all = (await phone()).items.map(({ w, ...x }) => x).sort((a, b) => a.id < b.id ? -1 : 1);
  sh('pm clear app.myexpenses'); await open(); await connect(); await until('offer', () => js(`!${el('plan')}.hidden`)); await js(`${el('yes')}.click()`); await until('restored', async () => (await phone()).items.length === 11); await settled();
  assert.deepEqual((await phone()).items.sort((a, b) => a.id < b.id ? -1 : 1), all); await js('goBack()'); await sleep(500); assert.deepEqual([await tab('acc', 'accs'), await tab('save', 'goals')], seen);
}
(async () => {
  sh('settings put global captive_portal_mode 0'); // the practice phone has no real internet for Android to check
  if (process.argv[2] === 'oldfile') { await oldfile(process.argv[3]); console.log('ok oldfile'); process.exit(0); }
  if (process.argv[2] === 'upgradefile') { sh('true'); await open(); await upgradefile(process.argv[3]); console.log('ok upgradefile'); process.exit(0); }
  if (process.argv[2] === 'upgrade') { await upgrade(process.argv[3], process.argv[4]); console.log('ok upgrade'); process.exit(0); }
  const todo = process.argv.slice(2); if (todo[0] && todo[0] !== 'basics') await open();
  for (const k of todo.length ? todo : Object.keys(parts).filter(k => k !== 'restarted')) { const t = Date.now(); await parts[k](); console.log('ok', k, Math.round((Date.now() - t) / 1000) + 's'); }
  process.exit(0);
})().catch(e => { console.error('FAILED', e); process.exit(1); });
