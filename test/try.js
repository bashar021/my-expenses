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
  const dst = re => p.waitForFunction(s => new RegExp(s).test(document.getElementById('dst').textContent), re.source);
  const total = v => f.locator('#total').filter({ hasText: v }).waitFor();
  const add = async (a, n) => { await f.locator('#add').click(); await f.locator('#amt').fill(a); await f.locator('#memo').fill(n); await f.locator('#form [type=submit]').click(); };
  await st(/Not signed in/); await snap('1');
  await f.locator('[data-v=acc]').click(); assert.equal(await T('#total'), '₹86,740'); // 24000+18500+3000+45000-1850-1240-90-460-120
  await f.locator('[data-v=save]').click(); assert.match(await T('#goals'), /Ready to use/); assert.match(await T('#goals'), /₹8,000 to go/); await snap('2-savings');
  await p.click('#back'); await f.locator('#mon').waitFor();
  // connect, back up, go offline, add, come back
  await p.click('#link'); await st(/Everything on the phone/); assert.equal(await p.locator('#rows tr').count(), 34); assert.match(await T('#back'), /Backed up today/);
  await p.click('#net'); await add('77', 'Offline tea'); await st(/1 change waiting for internet/); assert.match(await T('#back'), /1 change waiting for internet/);
  assert.equal(await p.locator('#rows tr').count(), 34); await snap('3-offline');
  await p.click('#net'); await st(/Everything on the phone/); assert.match(await p.locator('#rows tr').first().innerText(), /Offline tea/); await snap('4-synced');
  // use savings: counted once, the goal goes to Done
  await f.locator('[data-v=save]').click(); await f.locator('#goals .card:has-text("headphones") [data-new=e]').click(); await f.locator('#amt').fill('6000'); await f.locator('#form [type=submit]').click(); assert.match(await T('#goals .card:has-text("headphones")'), /Done/);
  // delete goes to the sheet as crossed out
  await p.click('#back'); await f.locator('#mon').waitFor(); await f.locator('.item:has-text("Offline tea")').click(); await f.locator('#del').click(); await st(/Everything on the phone/); assert.equal(await p.locator('#rows tr.gone').count(), 1);
  // kept after closing the page
  const was = await T('#total'); await p.reload(); await f.locator('#total').waitFor(); assert.equal(await T('#total'), was); await st(/Everything on the phone/);
  // a real code is refused with a reason, and is not kept
  await p.click('#link'); await f.locator('#open-more').click(); await f.locator('#sheet details summary').click(); await f.locator('#code').fill('https://script.google.com/macros/s/abc/exec#secret'); await f.locator('#connect').click(); await st(/Real sheet addresses do not work/);
  assert.ok(!(await p.evaluate(() => JSON.stringify(localStorage))).includes('secret'));
  // file out and in
  await f.locator('#bk').click(); await f.locator('text=Backup file saved').waitFor(); const saved = await p.evaluate(() => window.saved); fs.writeFileSync('/tmp/try-backup.json', saved.data);
  await f.locator('#more [data-close]').click(); await p.click('#empty'); await total(/^₹0$/); await p.click('#undo'); await total(was);
  await p.click('#empty'); await total(/^₹0$/); await f.locator('#open-more').click(); const [ch] = await Promise.all([p.waitForEvent('filechooser'), f.locator('#pick').click()]); await ch.setFiles('/tmp/try-backup.json'); await f.locator('#yes').click(); await f.locator('text=Done. Everything').waitFor(); await f.locator('#more [data-close]').click(); assert.equal(await T('#total'), was);
  // new phone: sign in with the same email and everything is back; another email starts its own sheet
  await p.click('#samples'); await f.locator('#open-more').click(); await f.locator('#google').click(); await f.locator('text=Cancel').click(); await f.locator('text=No email was chosen').waitFor();
  await f.locator('#google').click(); await snap('6-pick'); await f.locator('text=you@example.com').click(); await f.locator('text=Everything is backed up').waitFor(); assert.match(await T('#swho'), /you@example\.com/); await st(/of you@example\.com/); await f.locator('#more [data-close]').click(); const mine = await T('#total');
  await p.click('#phone'); await total(/^₹0$/); await st(/still holds the backup/); await snap('7-new-phone'); await f.locator('#welcome').click(); await f.locator('#google').click(); await f.locator('button:text-is("you@example.com")').click(); await f.locator('text=Welcome back').waitFor(); await snap('8-back'); await f.locator('#more [data-close]').click(); await total(mine); assert.equal(await p.locator('#rows tr').count(), 34);
  await p.click('#phone'); await f.locator('#welcome').click(); await f.locator('#google').click(); await f.locator('text=someone.else').click(); await f.locator('text=No earlier backup was found for someone.else').waitFor(); await f.locator('#see').click(); await f.locator('#more [data-close]').click();
  await p.click('#samples'); await f.locator('#open-more').click(); await f.locator('#fold').click(); await f.locator('text=No file was chosen').waitFor(); await f.locator('#fnew').click(); await f.locator('text=Your backup file is made').waitFor(); await f.locator('text=Everything is backed up').waitFor(); await f.locator('#more [data-close]').click(); await p.click('#phone'); await f.locator('#welcome').click(); await f.locator('#fold').click(); await f.locator('text=Welcome back').waitFor(); await f.locator('#more [data-close]').click();
  // both at once: the same change reaches both, and one can be switched off without the other
  await p.click('#samples'); await p.click('#dlink'); await dst(/up to date with 34 entries/); await st(/Not signed in/); await p.click('#link'); await st(/Everything on the phone/); await f.locator('#more[open]').waitFor({ state: 'hidden' }); await add('55', 'To both'); await dst(/up to date with 35 entries/); await st(/Everything on the phone/); assert.match(await p.locator('#rows tr').first().innerText(), /To both/); await snap('9-both');
  await p.click('#link'); await add('56', 'Drive only'); await dst(/up to date with 36 entries/); assert.ok(!(await p.locator('#rows').innerText()).includes('Drive only'));
  await p.click('#samples'); await st(/Not signed in/); await p.locator('#tab').waitFor({ state: 'hidden' });
  for (const w of [360, 720]) { await p.setViewportSize({ width: w, height: 760 }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways at ' + w); await snap('w' + w); }
  await p.setViewportSize({ width: 1200, height: 800 }); await p.emulateMedia({ colorScheme: 'dark' }); await p.click('#link'); await st(/Everything on/); await snap('5-dark');
  assert.deepEqual(errs, []); console.log('try-out page test passed'); await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
