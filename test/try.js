// Uses the try-out page (try/, built into build/try) the way a person would.
const { chromium } = require('playwright'), assert = require('node:assert/strict'), http = require('http'), fs = require('fs'), path = require('path');
const shots = process.argv[2], dir = path.resolve(__dirname, '../build/try');
const types = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(dir, path.basename(q.url) || 'index.html'); if (!fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': types[path.extname(f)] }).end(fs.readFileSync(f)); });
(async () => {
  await new Promise(r => srv.listen(8123, '127.0.0.1', r));
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 1200, height: 800 }, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
  await c.addInitScript(() => { if (window === top) window.claude = { use: async n => n === 'downloads' ? { save: async f => { window.saved = f; } } : null }; });
  const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && !/favicon|404/.test(m.text()) && errs.push(m.text()));
  await p.goto('http://127.0.0.1:8123/'); const f = p.frameLocator('#app');
  const T = s => f.locator(s).innerText(), snap = n => shots && p.screenshot({ path: `${shots}/try-${n}.png` });
  const st = re => p.waitForFunction(s => new RegExp(s).test(document.getElementById('st').textContent), re.source);
  const total = v => f.locator('#total').filter({ hasText: v }).waitFor();
  const add = async (a, n) => { await f.locator('#add').click(); await f.locator('#amt').fill(a); await f.locator('#memo').fill(n); await f.locator('#form [type=submit]').click(); };
  p.setDefaultTimeout(8000); const shut = async () => { if (await f.locator('#mback').isVisible()) await f.locator('#mback').click(); await f.locator('#more [data-close]').click(); };
  await st(/Not connected/); await snap('1');
  await f.locator('[data-v=acc]').click(); assert.equal(await T('#total'), '₹86,740'); // 24000+18500+3000+45000-1850-1240-90-460-120
  await f.locator('[data-v=save]').click(); assert.match(await T('#goals'), /Ready to use/); assert.match(await T('#goals'), /₹8,000 to go/); await snap('2-savings');
  await p.click('#back'); await f.locator('#mon').waitFor();
  // Insights has something to say about the samples
  await f.locator('[data-v=ins]').click(); assert.match(await T('#total'), /a day/); assert.match(await T('#looks'), /Home internet/); assert.match(await T('#mix'), /from Other to Transport/); await snap('2-insights'); await f.locator('[data-v=save]').click(); assert.match(await T('#goals'), /Put aside ₹[\d,]+ a month/); await f.locator('[data-v=spend]').click();
  // connect, back up, go offline, add, come back
  await p.click('#link'); await st(/Everything on the phone/); assert.equal(await p.locator('#rows tr').count(), 43); assert.match(await T('#back'), /Synced today/);
  await p.click('#net'); await add('77', 'Offline tea'); await st(/1 change waiting for internet/); assert.match(await T('#back'), /1 change waiting for internet/);
  assert.equal(await p.locator('#rows tr').count(), 43); await snap('3-offline');
  await p.click('#net'); await st(/Everything on the phone/); assert.match(await p.locator('#rows tr').first().innerText(), /Offline tea/); await snap('4-synced');
  // use savings: counted once, the goal goes to Done
  await f.locator('[data-v=save]').click(); await f.locator('#goals .card:has-text("headphones") [data-new=e]').click(); await f.locator('#amt').fill('6000'); await f.locator('#form [type=submit]').click(); assert.match(await T('#goals .card:has-text("headphones")'), /Done/);
  // delete goes to the sheet as crossed out
  await p.click('#back'); await f.locator('#mon').waitFor(); await f.locator('.item:has-text("Offline tea")').click(); await f.locator('#del').click(); await st(/Everything on the phone/); assert.equal(await p.locator('#rows tr.gone').count(), 1);
  // kept after closing the page
  const was = await T('#total'); await p.reload(); await f.locator('#total').waitFor(); assert.equal(await T('#total'), was); await st(/Everything on the phone/);
  // a real code is refused with a reason, and is not kept
  await p.click('#link'); await f.locator('#open-more').click(); await f.locator('#go-sheet').click(); await f.locator('#code').fill('https://script.google.com/macros/s/abc/exec#secret'); await f.locator('#connect').click(); await st(/Real sheet addresses do not work/);
  assert.ok(!(await p.evaluate(() => JSON.stringify(localStorage))).includes('secret'));
  // file out and in
  await f.locator('#mback').click(); await f.locator('#bk').click(); await f.locator('text=Backup file saved').waitFor(); const saved = await p.evaluate(() => window.saved); fs.writeFileSync('/tmp/try-backup.json', saved.data);
  await shut(); await p.click('#empty'); await total(/^₹0$/); await p.click('#undo'); await total(was);
  await p.click('#empty'); await total(/^₹0$/); await f.locator('#open-more').click(); const [ch] = await Promise.all([p.waitForEvent('filechooser'), f.locator('#pick').click()]); await ch.setFiles('/tmp/try-backup.json'); await f.locator('#yes').click(); await f.locator('text=Done. Everything').waitFor(); await shut(); assert.equal(await T('#total'), was);
  // like a real phone: read the steps, send them, paste the code, and on a new phone the same code brings everything back
  await p.click('#samples'); await f.locator('#open-more').click(); await f.locator('#go-sheet').click(); assert.equal(await f.locator('#steps li').count(), 8); await f.locator('#send').click(); await p.locator('#mail').waitFor(); const sent = await p.locator('#msg').innerText(); assert.match(sent, /raw\.githubusercontent\.com.*Code\.gs/); assert.match(sent, /1\. Open sheets\.new[^]*8\. Go back to the sheet/); assert.ok(!sent.includes('<b>')); await snap('6-sent');
  const paste = async () => { await f.locator('#code').fill(await p.locator('#code').innerText()); await f.locator('#connect').click(); };
  await paste(); await f.locator('text=Synced. Everything is in the sheet.').waitFor(); assert.equal(await T('#tag'), 'On'); assert.match(await T('#binfo'), /Last sync: today/); await snap('6-on'); await shut(); const mine = await T('#total');
  await p.click('#phone'); await total(/^₹0$/); await st(/still holds the entries/); await snap('7-new-phone'); await f.locator('#welcome').click(); await paste(); await f.locator('text=Welcome back').waitFor(); await snap('8-back'); await shut(); await total(mine); assert.equal(await p.locator('#rows tr').count(), 43);
  // a browser that used version 7 or 8 with a file in Drive: entries stay, the sheet is off, and it is said once
  await p.evaluate(() => { const k = 'my-expenses-try-1', d = JSON.parse(localStorage.getItem(k)); for (const x of ['link', 'mail', 'last', 'err']) delete d[x]; d.on = { file: { link: 'My expenses backup.json', last: 5, err: '' }, sheet: { link: '', last: 0, err: '' } }; localStorage.setItem(k, JSON.stringify(d)); }); await p.reload(); await f.locator('text=Google Drive backup has ended').waitFor(); await total(mine); await st(/connected/); await f.locator('#ended-ok').click(); await f.locator('#ended').waitFor({ state: 'hidden' }); await p.reload(); await total(mine); assert.ok(!await f.locator('#ended').isVisible());
  await p.click('#samples'); await st(/Not connected/); await p.locator('#tab').waitFor({ state: 'hidden' });
  for (const w of [360, 720]) { await p.setViewportSize({ width: w, height: 760 }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways at ' + w); await snap('w' + w); }
  await p.setViewportSize({ width: 1200, height: 800 }); await p.emulateMedia({ colorScheme: 'dark' }); await p.click('#link'); await st(/Everything on/); await snap('5-dark');
  assert.deepEqual(errs, []); console.log('try-out page test passed'); await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
