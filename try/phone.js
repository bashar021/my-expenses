/* The "phone side" for the try-out page. Mirrors Store.java and Sync.java closely enough to use the app,
   but nothing leaves the browser: the Google emails and their sheets are practice ones. Talks to index.html around it by postMessage. */
{
const KEY = 'my-expenses-try-1', BACKUP_AFTER = 2500, TAKES = 1200, MAILS = ['you@example.com', 'someone.else@example.com'], ADDRESS = 'sheet address', FILE = 'My expenses backup.json';
const WAYS = ['file', 'sheet'], COL = { file: 'filed', sheet: 'acked' }, off = () => ({ link: '', last: 0, err: '' }); // link: the email or file in use
const fresh = () => ({ items: {}, set: {}, online: true, on: { file: off(), sheet: off() }, drive: {}, sheetCur: '' }); // drive: email or file name -> what it holds {rows, set}; on: the two backups
let db, busy = {}, timer = {}, kept = true, before = null;
const pad = n => String(n).padStart(2, '0');
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
function samples() {
  const o = fresh(); let u = Date.now() - 1e6;
  const add = (id, t, a, n, day, more) => { o.items[id] = { id, t, a: a * 1000, c: 'Other', n, d: daysAgo(day), u: u += 1000, x: 0, k: '', k2: '', g: '', ver: 1, acked: 0, filed: 0, ...more }; };
  add('w1bank', 'W', 24000, 'Main bank', 9, { c: 'Account' });
  add('w2second', 'W', 18500, 'Second bank', 9, { c: 'Account' });
  add('w3cash', 'W', 3000, 'Cash', 9, { c: 'Account' });
  add('g1trip', 'G', 20000, 'Family trip', 9, { c: 'Savings goal', k: 'w2second' });
  add('g2phone', 'G', 6000, 'New headphones', 9, { c: 'Savings goal', k: 'w2second' });
  add('e01', 'i', 45000, 'Salary', 8, { c: 'Income', k: 'w1bank' });
  add('e02', 'm', 10000, '', 7, { c: 'Move', k: 'w1bank', k2: 'w2second' });
  add('e03', 's', 12000, '', 7, { c: 'Savings', k: 'w2second', g: 'g1trip' });
  add('e04', 's', 6000, '', 6, { c: 'Savings', k: 'w2second', g: 'g2phone' });
  add('e05', 'e', 1850, 'Electricity', 5, { c: 'Bills', k: 'w1bank' });
  add('e06', 'e', 1240, 'Weekly shop', 4, { c: 'Groceries', k: 'w1bank' });
  add('e07', 'e', 90, 'Auto', 3, { c: 'Transport', k: 'w3cash' });
  add('e08', 'e', 460, 'Dinner', 1, { c: 'Food', k: 'w1bank' });
  add('e09', 'e', 120, 'Tea and snacks', 0, { c: 'Food', k: 'w3cash' });
  [[42000, 9800, 2100, 3400], [42000, 8200, 1900, 6100], [45000, 11400, 2300, 2600], [45000, 9100, 2700, 12500], [45000, 10300, 2200, 4800]].forEach(([got, food, bills, shop], i) => { // earlier months, for the charts
    const d = new Date(), day = n => { const e = new Date(d.getFullYear(), d.getMonth() - 5 + i, n); return { d: e.getFullYear() + '-' + pad(e.getMonth() + 1) + '-' + pad(e.getDate()) }; };
    add('p' + i + 'i', 'i', got, 'Salary', 0, { c: 'Income', ...day(1) }); add('p' + i + 'f', 'e', food, 'Food for the month', 0, { c: 'Food', ...day(27) });
    add('p' + i + 'b', 'e', bills, 'Bills', 0, { c: 'Bills', ...day(5) }); add('p' + i + 's', 'e', shop, 'Shopping', 0, { c: 'Shopping', ...day(18) });
  });
  return o;
}
try { db = JSON.parse(localStorage.getItem(KEY)); } catch { kept = false; }
if (db?.sheet && !db.drive) { db.mail = MAILS[0]; db.drive = Object.keys(db.sheet).length || db.link ? { [db.mail]: { rows: db.sheet, set: {} } } : {}; delete db.sheet; } // kept from before email sign-in
if (db?.drive && !db.on) { // kept from when only one backup could be connected
  const w = db.mail === FILE ? 'file' : 'sheet', { link, last, err, mail, ...rest } = db; db = { ...rest, on: { file: off(), sheet: off() } }; if (link) db.on[w] = { link: mail, last, err };
  for (const x of Object.values(db.items)) { x.filed = 0; if (w === 'file') { x.filed = x.acked; x.acked = 0; } }
}
if (!db?.items || !db.drive) db = samples();
const none = { rows: {}, set: {} }, held = w => db.drive[db.on[w].link] || none, shown = () => db.on.sheet.link || MAILS.find(m => db.drive[m]) || ADDRESS;
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); kept = true; } catch { kept = false; } };
const all = () => Object.values(db.items);
const waiting = w => db.on[w].link ? all().filter(x => x.ver !== x[COL[w]]).length : 0;

/* ---------- the same checks as Store.clean ---------- */
const ID = /^[A-Za-z0-9][\w-]{0,39}$/, MOST = 1e12;
const ref = v => typeof v === 'string' && ID.test(v) ? v : '';
function clean(o) {
  if (!o || typeof o !== 'object') return null;
  const t = o.t || 'e', k = ref(o.k), k2 = ref(o.k2), g = ref(o.g), least = t === 'W' ? -MOST : t === 'G' ? 0 : 1;
  const whole = /^[eimsrWG]$/.test(t) && !(/^[sr]$/.test(t) && !g) && !(t === 'm' && (!k || !k2 || k === k2));
  if (!whole || !ref(o.id) || !Number.isSafeInteger(o.a) || o.a < least || o.a > MOST || !/^(19|20)\d\d-\d\d-\d\d$/.test(o.d)) return null;
  const [y, m, d] = o.d.split('-').map(Number), real = new Date(y, m - 1, d); if (real.getMonth() !== m - 1 || real.getDate() !== d) return null;
  return { id: o.id, a: o.a, c: String(o.c ?? 'Other').slice(0, 30), n: String(o.n ?? '').slice(0, 200), d: o.d, u: Math.max(0, Number(o.u) || 0), x: o.x === 1 ? 1 : 0, t, k, k2, g };
}
function merge(rows, from, apply) {
  const n = { add: 0, upd: 0, del: 0 };
  for (const r of rows) {
    const o = clean(r), old = o && db.items[o.id]; if (!o || old && old.u >= o.u) continue;
    const here = old && !old.x; if (o.x) { if (here) n.del++; } else here ? n.upd++ : n.add++;
    const ver = old ? old.ver + 1 : 1; if (apply) db.items[o.id] = { ...o, ver, acked: old?.acked || 0, filed: old?.filed || 0, ...(from && { [COL[from]]: ver }) };
  }
  if (apply) { store(); soon(); }
  return n;
}

/* ---------- the practice sheet ---------- */
const nameOf = id => db.items[id]?.n || '';
function words(o) {
  const g = nameOf(o.g);
  return { i: 'Income', m: 'Move to ' + nameOf(o.k2), s: 'Set aside for ' + g, r: 'Taken back from ' + g, W: 'Account', G: 'Savings goal' }[o.t] || (g ? 'Expense from savings: ' + g : 'Expense');
}
const hear = (what, data, way) => window.onPhone?.({ what, data, way });
const one = w => { const { link, last, err } = db.on[w]; return { on: !!link, wait: waiting(w), last, err, busy: !!busy[w], ...(w === 'file' ? { name: FILE, drive: true } : { email: link === ADDRESS ? '' : link }) }; };
const status = () => ({ file: one('file'), sheet: one('sheet') });
function tell() {
  const rows = Object.values((db.drive[shown()] || none).rows).map(r => ({ d: r.d, n: r.n, a: r.a, type: r.type, acc: r.acc, x: r.x, at: r.at })).sort((p, q) => q.at - p.at);
  parent.postMessage({ from: 'try-phone', online: db.online, kept, filed: db.drive[FILE] ? Object.values(db.drive[FILE].rows).filter(r => !r.x).length : -1, canUndo: !!before, sync: status(), cur: db.sheetCur, count: rows.length, rows: rows.slice(0, 40) }, '*');
}
const changed = () => { hear('changed'); tell(); };
function soon() { tell(); for (const w of WAYS) { clearTimeout(timer[w]); if (db.online && waiting(w)) timer[w] = setTimeout(() => backUp(w), BACKUP_AFTER); } }
function backUp(w, done) {
  const s = db.on[w]; if (!s.link || busy[w]) return done?.(busy[w] ? 'busy' : 'net');
  if (!db.online) { s.err = 'net'; store(); changed(); return done?.('net'); }
  busy[w] = true; const now = db; changed();
  setTimeout(() => {
    busy[w] = false; if (now !== db || !s.link) return;
    if (!db.online) s.err = 'net';
    else {
      let at = Date.now(); const c = COL[w];
      for (const x of all()) if (x.ver !== x[c]) { const { ver, acked, filed, ...row } = x; held(w).rows[x.id] = { ...row, type: words(x), acc: x.t === 'W' ? x.n : nameOf(x.k), at: at++ }; x[c] = x.ver; }
      if (db.set.u) held(w).set = { ...db.set };
      s.last = Date.now(); s.err = '';
    }
    store(); changed(); done?.(s.err); if (!s.err) soon();
  }, TAKES);
}
function connect(w, link) { // returns true when this email had no sheet yet
  const made = !db.drive[link], s = db.on[w]; if (made) db.drive[link] = { rows: {}, set: {} };
  if (s.link !== link) { for (const x of all()) x[COL[w]] = 0; s.last = 0; }
  s.link = link; s.err = ''; before = null; store(); return made;
}
function signIn(mail) {
  setTimeout(() => { if (!db.online) return hear('signedIn', 'net'); const made = connect('sheet', mail); hear('signedIn', { email: mail, made }); tell(); }, 700);
}
function pick() { // stands in for Google's own list of the emails on the phone
  const d = document.createElement('dialog'), h = document.createElement('h2'), p = document.createElement('p'); let mail = '';
  d.style.cssText = 'margin:auto;max-width:320px;border:0;border-radius:20px;padding:20px;background:#fff;color:#1b1b1f'; h.textContent = 'Choose an email'; p.textContent = 'These are pretend emails. On a real phone, Google shows your own here.'; p.style.margin = '8px 0 12px'; d.append(h, p);
  for (const m of [...MAILS, 'Cancel']) { const b = document.createElement('button'); b.type = 'button'; b.textContent = m; b.style.cssText = 'display:block;width:100%;min-height:48px;margin-top:8px;padding:8px 14px;border:1px solid #767680;border-radius:12px;background:#fff;color:#1b1b1f;text-align:start;font:inherit'; b.addEventListener('click', () => { mail = m === 'Cancel' ? '' : m; d.close(); }); d.append(b); }
  d.addEventListener('close', () => { d.remove(); mail ? signIn(mail) : hear('signedIn', 'cancel'); }); document.body.append(d); d.showModal();
}
const CODE = 'https://practice-sheet#try';

window.Phone = {
  load: () => JSON.stringify({ items: all().filter(x => !x.x).map(({ ver, acked, filed, x, ...o }) => db.on.sheet.link && ver !== acked || db.on.file.link && ver !== filed ? { ...o, w: 1 } : o), set: db.set, sync: status() }),
  save(s) {
    const rows = JSON.parse(s).map(clean); if (rows.some(r => !r)) return false;
    for (const o of rows) { const old = db.items[o.id]; db.items[o.id] = { ...o, u: Math.max(Date.now(), old ? old.u + 1 : 0), ver: old ? old.ver + 1 : 1, acked: old?.acked || 0, filed: old?.filed || 0 }; }
    before = null; store(); soon(); return true;
  },
  settings(s) { db.set = { ...JSON.parse(s), u: Date.now() }; store(); return true; },
  showing(c) { if (db.sheetCur !== c) { db.sheetCur = c; store(); tell(); } },
  addFromFile: (s, apply) => { const n = merge(JSON.parse(s), '', apply); return JSON.stringify(n); },
  connect(code) {
    if (code.trim() !== CODE) { parent.postMessage({ from: 'try-phone', wrongCode: true }, '*'); return setTimeout(hear, 300, 'connected', 'code'); }
    if (!db.online) return setTimeout(hear, 600, 'connected', 'net');
    setTimeout(() => { connect('sheet', ADDRESS); hear('connected', ''); }, 600);
  },
  signIn(mail) { db.online ? mail ? signIn(mail) : pick() : setTimeout(hear, 600, 'signedIn', 'net'); },
  keepFile(make) { // stands in for Android's file screen: the practice Drive holds one backup file
    if (!make && !db.drive[FILE]) return setTimeout(hear, 400, 'kept', 'nofile');
    setTimeout(() => { if (make) { delete db.drive[FILE]; db.on.file = off(); } connect('file', FILE); hear('kept', { made: make }); tell(); }, 700);
  },
  openSheet() { parent.postMessage({ from: 'try-phone', see: true }, '*'); },
  disconnect(w) { db.on[w] = off(); clearTimeout(timer[w]); store(); tell(); },
  backUpNow: w => backUp(w, e => hear('backedUp', e, w)),
  restore(w, apply) { setTimeout(() => { const b = held(w); if (apply && db.online && !db.set.u && b.set.u) db.set = { ...b.set }; hear(apply ? 'restored' : 'found', db.online ? merge(Object.values(b.rows), w, apply) : 'net', w); }, 500); },
  saveFile(name, text) { parent.postMessage({ from: 'try-phone', file: { name, text } }, '*'); },
  openFile() {
    const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json';
    f.addEventListener('change', async () => { let t = ''; try { t = await f.files[0].text(); } catch {} hear('fileOpened', t); }); f.click();
  },
};
Object.defineProperty(navigator, 'onLine', { get: () => db.online, configurable: true });

addEventListener('message', e => {
  if (e.source !== parent || e.data?.to !== 'try-phone') return;
  const { say, value } = e.data;
  if (say === 'online') { db.online = !!value; if (db.online) for (const w of WAYS) if (db.on[w].err === 'net') db.on[w].err = ''; store(); dispatchEvent(new Event(db.online ? 'online' : 'offline')); changed(); soon(); }
  if (say === 'connect') signIn(MAILS.includes(shown()) ? shown() : MAILS[0]);
  if (say === 'drive') window.Phone.keepFile(!db.drive[FILE]);
  if (say === 'disconnect') { window.Phone.disconnect(value); changed(); }
  if (say === 'back') window.goBack?.();
  if (say === 'fileSaved') hear('fileSaved', !!value);
  if (say === 'samples' || say === 'empty' || say === 'phone' || say === 'undo') {
    for (const w of WAYS) { clearTimeout(timer[w]); busy[w] = false; }
    if (say === 'undo') { if (before) db = before; before = null; } else { before = structuredClone(db); const { online, drive } = db; db = say === 'samples' ? samples() : fresh(); db.online = online; if (say === 'phone') db.drive = drive; }
    store(); for (const d of document.querySelectorAll('dialog[open]')) d.close(); changed(); soon();
  }
  if (say === 'hello') tell();
});
}
