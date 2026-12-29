// Drives the app's screen in Chromium at phone size with a stand-in for the phone side.
const { chromium } = require('playwright'), assert = require('node:assert/strict');
const shots = process.argv[2];
const bridge = () => {
  const db = window.db = { items: {}, set: {}, sync: { on: false, wait: 0, last: 0, err: '', busy: false }, sheet: null, full: false, calls: [] };
  const later = (what, data) => setTimeout(() => onPhone({ what, data }), 10);
  const merge = (rows, apply) => { const n = { add: 0, upd: 0, del: 0 }; for (const r of rows) { const o = db.items[r.id]; if (o && o.u >= r.u) continue; const here = o && !o.x; r.x ? here && n.del++ : here ? n.upd++ : n.add++; if (apply) db.items[r.id] = r; } return n; };
  window.Phone = {
    load: () => JSON.stringify({ items: Object.values(db.items).filter(x => !x.x), set: db.set, sync: db.sync }),
    save: s => { if (db.full) return false; for (const r of JSON.parse(s)) { db.items[r.id] = { ...r, x: r.x || 0, u: Date.now(), w: 1 }; if (db.sync.on) db.sync.wait++; } return true; },
    settings: s => { if (db.full) return false; db.set = { ...JSON.parse(s), u: Date.now() }; return true; },
    addFromFile: (s, a) => JSON.stringify(merge(JSON.parse(s), a)),
    signIn: e => { const r = e ? db.next || { email: e, made: false } : db.next; if (typeof r !== 'string') { db.sync.on = true; db.sync.err = ''; db.sync.email = r.email; } later('signedIn', r); },
    openSheet: () => db.calls.push('open'),
    connect: c => { if (!c.includes('#')) return later('connected', 'code'); db.sync.on = true; later('connected', ''); },
    showing() {}, share: (t, x) => db.calls.push(x), driveSeen: () => { db.sync.drive = false; },
    disconnect: () => { db.sync.on = false; db.sync.email = ''; },
    backUpNow: () => { db.sync.wait = 0; db.sync.last = Date.now(); later('backedUp', db.sync.err); },
    restore: a => later(a ? 'restored' : 'found', merge(db.sheet || [], a)),
    saveFile: (n, t) => { db.file = t; later('fileSaved', true); }, openFile: () => later('fileOpened', db.open),
  };
};
(async () => {
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
  const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.addInitScript(bridge); await p.goto('file://' + require('path').resolve(__dirname, '../app/assets/index.html'));
  const snap = async n => shots && p.screenshot({ path: `${shots}/${n}.png` });
  const T = s => p.locator(s).innerText();
  const add = async (a, n, cat) => { await p.click('#add'); await p.fill('#amt', a); if (cat) await p.click(`#cats label:has-text("${cat}")`); await p.fill('#memo', n); await p.click('#form [type=submit]'); };
  await snap('1-empty');
  await p.click('#add'); assert.ok(await p.isVisible('#kindf')); assert.equal(await T('#kacc'), 'Add account'); assert.equal(await T('#kday'), 'Today'); await p.click('#form [type=submit]'); assert.match(await T('#ferr'), /number/); await snap('2-add'); await p.keyboard.press('Escape');
  await add('250.50', 'Lunch with team', 'Food'); await add('1,200', '<b>=1+1</b>', 'Bills'); await add('80', 'Auto', 'Transport');
  assert.equal(await T('#total'), '₹1,530.50'); assert.ok((await T('#list')).includes('<b>=1+1</b>'));
  assert.ok(await p.isVisible('#remind')); await snap('3-list');
  // phone storage full: the form stays open with what was typed
  await p.evaluate(() => { db.full = true; }); await add('5', 'x'); assert.match(await T('#ferr'), /Not saved/); await p.evaluate(() => { db.full = false; });
  assert.equal(await p.evaluate(() => goBack()), true); assert.equal(await p.evaluate(() => goBack()), false);
  // delete and undo
  await p.click('.item:has-text("Auto")'); await p.click('#del'); assert.equal(await T('#total'), '₹1,450.50'); await p.click('#undo'); assert.equal(await T('#total'), '₹1,530.50');
  // the number pad, the day buttons, and undo right after adding
  await p.click('#add'); for (const d of ['1', '2', '3', '4', '5', '6', '<', '.', '5', '.', '0', '9']) await p.click(`#pad [data-d="${d}"]`); assert.equal(await p.inputValue('#amt'), '12,345.50'); assert.equal(await p.evaluate(() => document.activeElement.id), 'amt');
  await p.keyboard.press('Backspace'); await p.click('#kday'); await snap('2-date'); await p.click('#quick [data-ago="1"]'); assert.equal(await T('#kday'), 'Yesterday'); await p.click('#form [type=submit]'); assert.equal(await T('#total'), '₹13,876'); assert.match(await T('#toast'), /₹12,345.50 saved/); await p.click('#undo'); assert.equal(await T('#total'), '₹1,530.50');
  // Google sign-in: cancelled, not set up, a new sheet, open it, sign in again after a problem, disconnect
  const google = async (next, re) => { await p.evaluate(n => { db.next = n; }, next); await p.evaluate(() => document.getElementById('google').click()); await p.waitForFunction(s => new RegExp(s).test(document.getElementById('msg').textContent), re.source); };
  await p.click('#remind-go');
  // the steps, sent to a computer
  assert.equal(await p.locator('#steps li').count(), 8); await snap('4-steps'); await p.click('#send'); assert.match(await p.evaluate(() => db.calls.pop()), /Code\.gs[^]*3\. Open the script link above[^]*Keep the code private/);
  await google('cancel', /No email was chosen/); await google('setup', /does not know this app/); await google('refused 8', /did not let this app in.*Google’s number: 8/); await google('closed', /closed before the sign-in was finished/); await google('setup 10', /number: 10/); assert.ok(await p.isEnabled('#google')); assert.ok(await p.isVisible('#code')); await snap('4-google');
  await google({ email: 'me@example.com', made: true }, /made a sheet named.*Everything is in the sheet/); assert.match(await T('#who'), /me@example\.com/); await p.click('#see'); assert.deepEqual(await p.evaluate(() => db.calls), ['open']); await snap('4-google-on');
  await p.evaluate(() => { db.sync.err = 'gone'; onPhone({ what: 'changed' }); }); assert.match(await T('#binfo'), /no longer in your Google Drive/); await p.evaluate(() => { db.next = null; }); await p.click('#again'); await p.waitForSelector('#again', { state: 'hidden' });
  await p.click('#leave'); await p.click('#yes'); assert.ok(await p.isVisible('#connect')); await p.click('#more [data-close]');
  // someone who had the file in Google Drive is told once
  await p.evaluate(() => { db.sync.drive = true; onPhone({ what: 'changed' }); }); assert.match(await T('#ended'), /Drive backup has ended.*still on this phone/s); assert.ok(!await p.isVisible('#remind')); await snap('4-ended'); await p.click('#ended-ok'); assert.ok(!await p.isVisible('#ended') && await p.isVisible('#remind'));
  // the same email on a new phone: entries come back by themselves
  await p.evaluate(() => { window.mine = db.items; db.items = {}; db.sheet = [{ id: 'far1', a: 7000, c: 'Food', n: 'old phone', d: new Date().toLocaleDateString('en-CA'), u: 5, x: 0 }]; db.next = { email: 'me@example.com', made: false }; onPhone({ what: 'changed' }); });
  await p.click('#welcome'); await p.evaluate(() => document.getElementById('google').click()); await p.waitForSelector('text=Welcome back. 1 entry is on this phone.'); await snap('4-welcome'); assert.equal(await p.textContent('#total'), '₹7');
  await p.evaluate(() => { db.items = mine; db.sheet = []; db.next = null; Phone.disconnect(); onPhone({ what: 'changed' }); }); await p.click('#more [data-close]');
  // connect: wrong code, then right one with something to restore
  await p.click('#open-more'); await snap('4-setup'); await p.fill('#code', 'nope'); await p.click('#connect'); await p.waitForSelector('text=not a complete connection code');
  await p.evaluate(() => { db.sheet = [{ id: 'old1', a: 5000, c: 'Food', n: 'from sheet', d: '2026-11-02', u: 5, x: 0 }]; });
  await p.fill('#code', 'https://x#k'); await p.click('#connect'); await p.waitForSelector('text=1 entry will be added'); await p.waitForTimeout(100); await snap('5-restore');
  await p.click('#yes'); await p.waitForSelector('text=Restored from your sheet'); assert.ok(await p.evaluate(() => !!db.items.old1));
  // the same file format as the web version goes out and in
  await p.click('#bk'); await p.waitForSelector('text=Backup file saved'); const f = JSON.parse(await p.evaluate(() => db.file)); assert.equal(f.count, 4); assert.equal(f.items[0].w, undefined);
  await p.evaluate(() => { db.open = db.file; db.items = {}; }); await p.click('#pick'); await p.click('#yes'); await p.waitForSelector('text=Done.'); assert.equal(await p.evaluate(() => Object.keys(db.items).length), 4);
  await p.evaluate(() => { const f = JSON.parse(db.file); f.version = 1; for (const x of f.items) for (const k of ['t', 'k', 'k2', 'g']) delete x[k]; db.open = JSON.stringify(f); db.items = {}; }); await p.click('#pick'); await p.click('#yes'); await p.waitForSelector('text=Done.'); assert.equal(await p.evaluate(() => Object.keys(db.items).length), 4); // a file from the web version or version 1
  await p.evaluate(() => { db.open = db.file.slice(0, 300); }); await p.click('#pick'); await p.waitForSelector('text=can’t be read');
  await snap('6-backup'); await p.click('#more [data-close]');
  assert.match(await T('#back'), /Synced today/); await add('10', 'offline one'); await c.setOffline(true); await p.waitForTimeout(100); assert.match(await T('#back'), /1 change waiting for internet/); await snap('7-offline');
  await p.evaluate(() => { db.sync.err = 'key'; onPhone({ what: 'changed' }); }); assert.match(await T('#note'), /Syncing has stopped/);
  await p.click('#prev'); assert.match(await T('#mname'), /November/); assert.equal(await T('#total'), '₹5');
  for (const w of [320, 800, 1280]) { await p.setViewportSize({ width: w, height: 740 }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scroll at ' + w); }
  await p.setViewportSize({ width: 360, height: 740 }); await p.waitForTimeout(200); await p.focus('#q'); await p.setViewportSize({ width: 360, height: 440 }); await p.waitForSelector('#dock', { state: 'hidden' }); await p.setViewportSize({ width: 360, height: 740 }); await p.waitForSelector('#dock'); // keyboard open, then closed
  await p.setViewportSize({ width: 360, height: 740 }); await p.emulateMedia({ colorScheme: 'dark' }); await p.click('#next'); await snap('8-dark');
  await p.emulateMedia({ colorScheme: 'light' });
  // accounts and savings
  const act = async (n, t) => { await p.click(`#accs [data-open]:has-text("${n}")`); await p.click(`#tacts [data-new=${t}]`); }, close = async () => { await p.click('#thing [data-close]'); };
  const was = await T('#total'), save = () => p.click('#form [type=submit]'), ok = () => p.click('#thing [type=submit]'), pick = (b, n) => p.click(`#${b} label:has-text("${n}")`), tab = v => p.click(`#tabs [data-v=${v}]`), from = async (n, key = '#kacc') => { await p.click(key); await p.click(`#acc .pickrow:has-text("${n}")`); };
  const acc = async n => (await T(`#accs .card:has-text("${n}")`)).replace(/\s+/g, ' '), pot = async n => (await T(`#goals .card:has-text("${n}")`)).replace(/\s+/g, ' ');
  await tab('acc'); await snap('9-acc-empty');
  for (const [n, a] of [['HDFC', '50,000'], ['Cash', ''], ['Card', '-2000']]) { await p.click('#addthing'); await p.fill('#tn', n); await p.fill('#ta', a); await ok(); }
  await p.click('#addthing'); await p.fill('#tn', 'hdfc'); await ok(); assert.match(await T('#terr'), /already have/); await p.keyboard.press('Escape');
  assert.equal(await T('#total'), '₹48,000'); assert.match(await acc('Card'), /-₹2,000/);
  await act('HDFC', 'i'); await p.fill('#amt', '10000'); await p.fill('#memo', 'Salary'); await save(); assert.match(await acc('HDFC'), /₹60,000/);
  await act('HDFC', 'm'); await from('HDFC', '.side[data-at=k2]'); assert.ok(!/HDFC[^]*→ HDFC/.test(await T('#kacc')), 'never the same account twice'); await from('HDFC'); await from('Cash', '.side[data-at=k2]'); await p.fill('#amt', '1500'); await p.click('#swap'); assert.match(await T('#kacc'), /Cash\s+→ HDFC/); await p.click('#swap'); assert.match(await T('#sides'), /From[^]*HDFC[^]*₹58,500[^]*To[^]*Cash[^]*₹1,500/); await snap('10-move'); await save();
  assert.match(await acc('HDFC'), /₹58,500/); assert.match(await acc('Cash'), /₹1,500/); assert.equal(await T('#total'), '₹58,000');
  await tab('spend'); assert.equal(await T('#total'), was, 'money in and moves are not spending');
  await p.click('#add'); await from('Cash'); await p.fill('#amt', '200'); await pick('cats', 'Food'); await save(); await tab('acc'); assert.match(await acc('Cash'), /₹1,300/);
  await p.click('#accs [data-open]:has-text("Cash")'); assert.ok(!await p.isVisible('#ta')); await p.click('#tsum'); await p.fill('#ta', '1000'); await ok(); assert.match(await acc('Cash'), /₹1,000/); // corrected by hand
  await tab('save'); await snap('11-save-empty'); await p.click('#addthing'); await p.fill('#tn', 'Goa trip'); await p.fill('#ta', '20000'); await pick('tk', 'HDFC'); await ok();
  await p.click('#goals [data-new=s]'); await p.fill('#amt', '12000'); await save(); assert.match(await pot('Goa'), /₹12,000 of ₹20,000 saved ₹8,000 to go/);
  await tab('acc'); assert.match(await acc('HDFC'), /₹58,500 ₹46,500 free · ₹12,000 set aside/); await snap('12-acc');
  await tab('save'); await p.click('#goals [data-new=s]'); await p.fill('#amt', '8000'); await save(); assert.match(await pot('Goa'), /Ready to use/); assert.match(await T('#toast'), /fully saved/); await snap('13-ready');
  await tab('spend'); const before = await p.evaluate(() => document.getElementById('total').textContent);
  await tab('save'); await p.click('#goals [data-new=e]'); await p.fill('#amt', '20001'); await save(); assert.match(await T('#ferr'), /Only ₹20,000 is saved/); await snap('14-use'); await p.fill('#amt', '15000'); await p.fill('#memo', 'Flights'); await save();
  assert.match(await pot('Goa'), /₹5,000 .*₹15,000 used/); await tab('acc'); assert.match(await acc('HDFC'), /₹43,500 ₹38,500 free · ₹5,000 set aside/);
  await tab('spend'); const n = s => Number(s.replace(/[^\d.]/g, '')); assert.equal(n(await T('#total')) - n(before), 15000, 'counted once'); assert.match(await T('#sub'), /₹15,000 was from savings/); await snap('15-list');
  await p.click('.item:has-text("₹12,000")'); await p.click('#del'); assert.match(await T('#ferr'), /already used/); await p.keyboard.press('Escape');
  await tab('acc'); await p.click('#accs [data-open]:has-text("HDFC")'); await snap('16-account'); await p.click('#tsum'); await p.click('#tdel'); assert.match(await T('#terr'), /holds savings/); await p.keyboard.press('Escape');
  await tab('save'); await p.click('#goals [data-open]'); await p.click('#tacts [data-new=r]'); await p.fill('#amt', '1000'); await save(); assert.match(await pot('Goa'), /₹4,000/);
  await p.click('#goals [data-open]'); await p.click('#tsum'); await p.click('#tdel'); assert.match(await T('#toast'), /₹4,000 is free/); await tab('acc'); assert.match(await acc('HDFC'), /₹43,500/); assert.ok(!(await acc('HDFC')).includes('set aside')); await p.click('#undo'); assert.match(await acc('HDFC'), /₹4,000 set aside/);
  assert.equal(await p.evaluate(() => goBack()), true); assert.equal(await p.evaluate(() => goBack()), false);
  await p.click('#open-more'); await p.click('#bk'); await p.waitForTimeout(50); const keep = await p.evaluate(() => Phone.load());
  await p.evaluate(() => { db.open = db.file; db.items = {}; }); await p.click('#pick'); await p.click('#yes'); await p.waitForSelector('text=Done.'); await p.click('#more [data-close]'); await tab('acc'); assert.match(await acc('HDFC'), /₹43,500 ₹39,500 free · ₹4,000 set aside/); assert.equal(await p.evaluate(() => JSON.parse(Phone.load()).items.length), JSON.parse(keep).items.length);
  await p.setViewportSize({ width: 320, height: 740 }); for (const v of ['acc', 'save', 'spend']) { await tab(v); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scroll in ' + v); } await p.setViewportSize({ width: 360, height: 740 });
  // income from the main screen, with and without accounts
  const acc0 = async () => p.evaluate(() => { let b = 0; for (const x of Object.values(db.items)) if (!x.x) { if (x.n === 'Cash' && x.t === 'W' || x.t === 'i' && db.items[x.k]?.n === 'Cash' || db.items[x.k2]?.n === 'Cash') b += x.a; else if (db.items[x.k]?.n === 'Cash' && 'em'.includes(x.t)) b -= x.a; } return b / 1000; }), inc0 = await acc0();
  await p.click('#addi'); assert.equal(await T('#ft'), 'Add income'); assert.ok(!await p.isVisible('#catf')); await from('Cash'); assert.match(await T('#kacc'), /Cash/); await p.fill('#amt', '7000'); await p.fill('#memo', 'Freelance'); const spentWas = await T('#total'); await save();
  assert.equal(await T('#total'), spentWas, 'income is not spending'); assert.match(await T('#list .item:has-text("Freelance")'), /Income · Cash[^]*\+₹7,000/); await snap('17-income'); assert.equal(await acc0(), inc0 + 7000);
  await p.click('#list .item:has-text("Freelance")'); assert.equal(await T('#ft'), 'Edit income'); await p.fill('#amt', '6000'); await save(); assert.equal(await acc0(), inc0 + 6000);
  await p.evaluate(() => { window.kept = db.items; db.items = {}; onPhone({ what: 'changed' }); }); await p.click('#addi'); assert.equal(await T('#kacc'), 'Add account'); assert.ok(!await p.isVisible('#sides')); await p.fill('#amt', '30000'); await save(); assert.match(await T('#inc'), /Income\s+₹30,000\s+Left\s+₹30,000/); assert.match(await T('#list .item'), /Income/);
  await add('40000', 'Laptop', 'Shopping'); assert.match(await T('#inc'), /Spent beyond income\s+₹10,000/);
  // categories: made and changed where they are picked, kept in the backup file, and never lose an entry
  const cset = () => p.evaluate(() => db.set), cnt = c => p.evaluate(c => Object.values(db.items).filter(x => !x.x && x.c === c).length, c), all0 = await T('#total');
  await p.click('#add'); await p.click('#catnew'); await p.click('#csave'); assert.match(await T('#cerr'), /name/); await p.fill('#cn', 'shopping'); await p.click('#csave'); assert.match(await T('#cerr'), /already have Shopping/);
  await p.fill('#cn', 'Bijli bill'); await snap('17-new-category'); await p.click('#csave'); assert.equal(await p.locator('#cats :checked').getAttribute('value'), 'Bijli bill'); assert.deepEqual((await cset()).look['Bijli bill'], ['zap', 48]); await p.fill('#amt', '10'); await save(); assert.equal(await cnt('Bijli bill'), 1);
  await p.click('#add'); await p.click('#catall'); await snap('17-categories'); await p.click('#catl [data-c="Bijli bill"]'); await p.fill('#cn', '<b>Light</b>'); await p.click('#csave'); assert.equal(await cnt('<b>Light</b>'), 1); assert.equal(await cnt('Bijli bill'), 0); assert.ok((await T('#catl')).includes('<b>Light</b>'));
  await p.click('#catl [data-c="<b>Light</b>"]'); await p.fill('#cn', 'Bills'); await p.click('#csave'); assert.match(await T('#cask'), /already have Bills/); await p.click('#cyes'); assert.equal(await cnt('Bills'), 1); assert.ok(!(await cset()).cats.includes('<b>Light</b>'));
  await p.click('#catl [data-c="Shopping"]'); await p.click('#cdel'); await p.click('#cyes'); assert.equal(await cnt('Shopping'), 1); assert.ok((await cset()).hide.includes('Shopping')); await p.keyboard.press('Escape'); assert.ok(await p.isVisible('#form')); assert.ok(!(await T('#cats')).includes('Shopping'));
  await p.click('#catnew'); await p.fill('#cn', 'Rent'); await p.click('#arts label:has([value=sofa])'); await p.click('#hues label:has([value="325"])'); await p.click('#csave'); assert.deepEqual((await cset()).look.Rent, ['sofa', 325]); await p.keyboard.press('Escape');
  const looks = await cset(); await p.click('#open-more'); await p.click('#bk'); await p.waitForTimeout(50); await p.evaluate(() => { db.open = db.file; db.set = {}; db.items = {}; onPhone({ what: 'changed' }); }); await p.click('#pick'); await p.click('#yes'); await p.waitForSelector('text=Done.'); await p.click('#more [data-close]'); for (const k of ['cats', 'look', 'hide']) assert.deepEqual((await cset())[k], looks[k], k);
  await p.click('#list .item:has-text("Shopping")'); assert.equal(await p.locator('#cats :checked').getAttribute('value'), 'Shopping', 'an old entry keeps its removed category'); await p.keyboard.press('Escape');
  await p.click('#list .item:has-text("₹10")'); await p.click('#del'); assert.equal((await T('#total')), all0);
  // the calendar: another month, and the entry goes there; the next entry starts at today again
  await p.click('#add'); await p.click('#kday'); await p.click('#calt'); await p.click('#calp'); await p.click('#cal [data-m$="-03"]'); await p.click('#cal [data-v$="-05"]'); assert.match(await T('#kday'), /5 Mar 20/); await p.fill('#amt', '3'); await p.fill('#memo', 'long ago'); await save(); assert.match(await T('#toast'), /5 Mar/); assert.match(await p.evaluate(() => Object.values(db.items).find(x => x.n === 'long ago').d), /-03-05$/); await p.click('#undo'); await p.click('#add'); assert.equal(await T('#kday'), 'Today'); await p.keyboard.press('Escape'); while (!await p.isDisabled('#next')) await p.click('#next');
  // charts: only income and expenses count
  await tab('chart'); assert.match(await T('.pair'), /Income\s+₹30,000\s+Expenses\s+₹40,000/);
  await p.evaluate(() => { const d = new Date(), k = n => { const e = new Date(d.getFullYear(), d.getMonth() - n, 3); return e.getFullYear() + '-' + String(e.getMonth() + 1).padStart(2, '0') + '-03'; };
    const r = [['w', 'W', 9e8, 0], ['w2', 'W', 5e6, 0], ['g', 'G', 9e8, 0], ['i1', 'i', 5e7, 1], ['e1', 'e', 2e7, 1, 'Food'], ['e2', 'e', 1e7, 2, '<i>Own</i>'], ['m', 'm', 7e8, 1], ['s', 's', 8e8, 1], ['r', 'r', 1e8, 1], ['far', 'e', 5e6, 8, 'Food']];
    for (const [id, t, a, n, c] of r) db.items[id] = { id, t, a, d: k(n), c: c || 'x', n: '', u: 9, x: 0, k: 'w', k2: t === 'm' ? 'w2' : '', g: 'sr'.includes(t) ? 'g' : '' }; onPhone({ what: 'changed' }); });
  await snap('18-chart-month'); await p.click('#range [data-n="6"]'); assert.equal(await T('#total'), '₹70,000'); assert.match(await T('#inc'), /Income\s+₹80,000\s+Left\s+₹10,000/); assert.equal(await p.locator('.col').count(), 6); assert.match(await T('#read'), /income ₹30,000, expenses ₹40,000/);
  await p.focus('#plot'); await p.keyboard.press('ArrowLeft'); assert.match(await T('#read'), /income ₹50,000, expenses ₹20,000/); await p.locator('.col').nth(3).click(); assert.match(await T('#read'), /income ₹0, expenses ₹10,000/);
  const cats = await T('#charts'); assert.ok(cats.includes('<i>Own</i> 14%') && /Shopping 57%/.test(cats) && /Food 29%/.test(cats)); await snap('19-chart-6');
  await p.click('#charts summary'); assert.equal(await p.locator('#charts tbody tr').count(), 3);
  await p.click('#range [data-n="12"]'); assert.equal(await T('#total'), '₹75,000'); await p.setViewportSize({ width: 320, height: 740 }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scroll in charts'); await snap('20-chart-12-narrow'); await p.setViewportSize({ width: 360, height: 740 });
  await p.click('#prev'); assert.equal(await T('#total'), '₹35,000'); await p.click('#next'); await p.emulateMedia({ colorScheme: 'dark' }); await snap('21-chart-dark'); await p.emulateMedia({ colorScheme: 'light' });
  await p.evaluate(() => { db.items = {}; onPhone({ what: 'changed' }); }); assert.match(await T('#charts'), /Nothing to show/); assert.equal(await p.evaluate(() => goBack()), true);
  await p.evaluate(() => { db.items = kept; onPhone({ what: 'changed' }); });
  // speed with many expenses
  const ms = await p.evaluate(() => { for (let i = 0; i < 10000; i++) db.items['b' + i] = { id: 'b' + i, a: 1000 + i, c: 'Food', n: 'n' + i, d: '2025-0' + (1 + i % 9) + '-1' + i % 9, u: i, x: 0 }; const t = performance.now(); onPhone({ what: 'changed' }); return performance.now() - t; });
  await tab('chart'); await p.click('#range [data-n="12"]'); const cms = await p.evaluate(() => { const t = performance.now(); onPhone({ what: 'changed' }); return performance.now() - t; }); console.log('charts:', Math.round(cms), 'ms');
  console.log('10,000 expenses redraw:', Math.round(ms), 'ms');
  assert.deepEqual(errs, []); console.log('screen test passed'); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
