// Stands in for the phone side (MainActivity and Store) when the screens are tested in a browser.
module.exports = () => {
  const db = window.db = { items: {}, set: {}, sync: { on: false, wait: 0, last: 0, err: '', busy: false }, sheet: null, full: false, calls: [] };
  const later = (what, data) => setTimeout(() => onPhone({ what, data }), 10);
  const merge = (rows, apply) => { const n = { add: 0, upd: 0, del: 0 }; for (const r of rows) { const o = db.items[r.id]; if (o && o.u >= r.u) continue; const here = o && !o.x; r.x ? here && n.del++ : here ? n.upd++ : n.add++; if (apply) db.items[r.id] = r; } return n; };
  /* the same as Store.fill: monthly entries that are due and not there yet */
  function fill(items, set, put, now = new Date()) {
    const two = n => String(n).padStart(2, '0'), day = d => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()), today = day(now), made = [];
    const old = new Date(now.getFullYear(), now.getMonth() - 24, now.getDate()), oldest = day(old), acc = k => items[k] && items[k].t === 'W' && !items[k].x ? k : '';
    for (const r of set.monthly || []) {
      if (!r || r.off === 1 || !/^[eim]$/.test(r.t) || !(r.day >= 1 && r.day <= 31)) continue;
      const from = r.from > oldest ? r.from : oldest; let [y, m] = from.split('-').map(Number);
      for (; y * 100 + m <= now.getFullYear() * 100 + now.getMonth() + 1; m === 12 ? (y++, m = 1) : m++) {
        const d = y + '-' + two(m) + '-' + two(Math.min(r.day, new Date(y, m, 0).getDate())), id = `m-${r.id}-${y * 100 + m}`;
        if (d < from || d > today || items[id]) continue;
        if (put({ id, t: r.t, a: r.a, c: r.c, n: r.n, d, k: acc(r.k), k2: acc(r.k2), g: '', x: 0, u: Date.parse(d) })) made.push(id);
      }
    }
    return made;
  }
  window.fill = fill;
  window.Phone = {
    load: () => JSON.stringify({ made: fill(db.items, db.set, o => { db.items[o.id] = { ...o, w: 1 }; return true; }), skip: Object.values(db.items).filter(x => x.x && x.id.startsWith('m-')).map(x => x.id), items: Object.values(db.items).filter(x => !x.x), set: db.set, sync: db.sync }),
    save: s => { if (db.full) return false; for (const r of JSON.parse(s)) { db.items[r.id] = { ...r, x: r.x || 0, u: Date.now(), w: 1 }; if (db.sync.on) db.sync.wait++; } return true; },
    settings: s => { if (db.full) return false; db.set = { ...JSON.parse(s), u: Date.now() }; return true; },
    addFromFile: (s, a) => JSON.stringify(merge(JSON.parse(s), a)),
    signIn: e => { const r = e ? db.next || { email: e, made: false } : db.next; if (typeof r !== 'string') { db.sync.on = true; db.sync.err = ''; db.sync.email = r.email; } later('signedIn', r); },
    openSheet: () => db.calls.push('open'),
    connect: c => { if (!c.includes('#')) return later('connected', 'code'); db.sync.on = true; later('connected', ''); },
    plan: l => { db.plan = JSON.parse(l); }, mayNotify: () => !!db.may, askNotify: () => { db.may = db.allow !== false; later('mayNotify', db.may); }, openNotify: () => db.calls.push('notify'), testReminder: () => db.calls.push('test'), opening: () => { const o = db.opening || ''; db.opening = ''; return o; },
    showing() {}, share: (t, x) => db.calls.push(x), driveSeen: () => { db.sync.drive = false; },
    disconnect: () => { db.sync.on = false; db.sync.email = ''; },
    backUpNow: () => { db.sync.wait = 0; db.sync.last = Date.now(); later('backedUp', db.sync.err); },
    restore: a => later(a ? 'restored' : 'found', merge(db.sheet || [], a)),
    saveFile: (n, t) => { db.file = t; later('fileSaved', true); }, openFile: () => later('fileOpened', db.open),
  };
};
