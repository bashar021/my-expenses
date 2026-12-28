/* The "phone side" for the try-out page. Mirrors Store.java and Sync.java closely enough to use the app,
   but nothing leaves the browser: the sheet is a practice one. Talks to index.html around it by postMessage. */
{
const KEY = 'my-expenses-try-1', BACKUP_AFTER = 2500, TAKES = 1200;
const fresh = () => ({ items: {}, set: {}, link: false, last: 0, err: '', online: true, sheet: {}, sheetCur: '' });
let db, busy = false, timer, kept = true, before = null;
const pad = n => String(n).padStart(2, '0');
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
function samples() {
  const o = fresh(); let u = Date.now() - 1e6;
  const add = (id, t, a, n, day, more) => { o.items[id] = { id, t, a: a * 1000, c: 'Other', n, d: daysAgo(day), u: u += 1000, x: 0, k: '', k2: '', g: '', ver: 1, acked: 0, ...more }; };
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
if (!db?.items || !db.sheet) db = samples();
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); kept = true; } catch { kept = false; } };
const all = () => Object.values(db.items);
const waiting = () => all().filter(x => x.ver !== x.acked).length;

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
function merge(rows, fromSheet, apply) {
  const n = { add: 0, upd: 0, del: 0 };
  for (const r of rows) {
    const o = clean(r), old = o && db.items[o.id]; if (!o || old && old.u >= o.u) continue;
    const here = old && !old.x; if (o.x) { if (here) n.del++; } else here ? n.upd++ : n.add++;
    const ver = old ? old.ver + 1 : 1; if (apply) db.items[o.id] = { ...o, ver, acked: fromSheet ? ver : 0 };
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
const hear = (what, data) => window.onPhone?.({ what, data });
const status = () => ({ on: db.link, wait: waiting(), last: db.last, err: db.err, busy });
function tell() {
  const rows = Object.values(db.sheet).map(r => ({ d: r.d, n: r.n, a: r.a, type: r.type, acc: r.acc, x: r.x, at: r.at })).sort((p, q) => q.at - p.at);
  parent.postMessage({ from: 'try-phone', online: db.online, kept, canUndo: !!before, sync: status(), cur: db.sheetCur, count: rows.length, rows: rows.slice(0, 40) }, '*');
}
const changed = () => { hear('changed'); tell(); };
function soon() { tell(); clearTimeout(timer); if (db.link && db.online && waiting()) timer = setTimeout(() => backUp(), BACKUP_AFTER); }
function backUp(done) {
  if (!db.link || busy) return done?.(busy ? 'busy' : 'net');
  if (!db.online) { db.err = 'net'; store(); changed(); return done?.('net'); }
  busy = true; const now = db; changed();
  setTimeout(() => {
    busy = false; if (now !== db) return;
    if (!db.online) db.err = 'net';
    else {
      let at = Date.now();
      for (const x of all()) if (x.ver !== x.acked) { const { ver, acked, ...row } = x; db.sheet[x.id] = { ...row, type: words(x), acc: x.t === 'W' ? x.n : nameOf(x.k), at: at++ }; x.acked = x.ver; }
      db.last = Date.now(); db.err = '';
    }
    store(); changed(); done?.(db.err); if (!db.err) soon();
  }, TAKES);
}
function connect() { if (!db.link) { for (const x of all()) x.acked = 0; db.last = 0; } db.link = true; db.err = ''; store(); }
const CODE = 'https://practice-sheet#try';

window.Phone = {
  load: () => JSON.stringify({ items: all().filter(x => !x.x).map(({ ver, acked, x, ...o }) => ver === acked ? o : { ...o, w: 1 }), set: db.set, sync: status() }),
  save(s) {
    const rows = JSON.parse(s).map(clean); if (rows.some(r => !r)) return false;
    for (const o of rows) { const old = db.items[o.id]; db.items[o.id] = { ...o, u: Math.max(Date.now(), old ? old.u + 1 : 0), ver: old ? old.ver + 1 : 1, acked: old ? old.acked : 0 }; }
    before = null; store(); soon(); return true;
  },
  settings(s) { db.set = { ...JSON.parse(s), u: Date.now() }; store(); return true; },
  showing(c) { if (db.sheetCur !== c) { db.sheetCur = c; store(); tell(); } },
  addFromFile: (s, apply) => { const n = merge(JSON.parse(s), false, apply); return JSON.stringify(n); },
  connect(code) {
    if (code.trim() !== CODE) { parent.postMessage({ from: 'try-phone', wrongCode: true }, '*'); return setTimeout(hear, 300, 'connected', 'code'); }
    if (!db.online) return setTimeout(hear, 600, 'connected', 'net');
    setTimeout(() => { connect(); hear('connected', ''); }, 600);
  },
  disconnect() { db.link = false; clearTimeout(timer); store(); tell(); },
  backUpNow: () => backUp(e => hear('backedUp', e)),
  restore(apply) { setTimeout(() => hear(apply ? 'restored' : 'found', db.online ? merge(Object.values(db.sheet), true, apply) : 'net'), 500); },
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
  if (say === 'online') { db.online = !!value; if (db.online && db.err === 'net') db.err = ''; store(); dispatchEvent(new Event(db.online ? 'online' : 'offline')); changed(); soon(); }
  if (say === 'connect') { connect(); changed(); backUp(); }
  if (say === 'disconnect') { window.Phone.disconnect(); changed(); }
  if (say === 'back') window.goBack?.();
  if (say === 'fileSaved') hear('fileSaved', !!value);
  if (say === 'samples' || say === 'empty' || say === 'undo') {
    clearTimeout(timer); busy = false;
    if (say === 'undo') { if (before) db = before; before = null; } else { before = db; const on = db.online; db = say === 'empty' ? fresh() : samples(); db.online = on; }
    store(); document.querySelector('dialog[open]')?.close(); changed(); soon();
  }
  if (say === 'hello') tell();
});
}
