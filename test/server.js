// Runs the real Code.gs behind an address that behaves like Google's: POST runs the script, then redirects to a one-time address.
// Paths of Google Drive and Sheets go to google-api.js; /gctl?mode=ok|signin|down|off|full|lose, ?who=EMAIL (or !problem), ?expire=1; /gstate shows the files.
// GET /ctl?mode=ok|lose|slow|html|down sets how it misbehaves; GET /state shows the sheet; GET /edit?drop=ID removes a row by hand.
const http = require('http'), g = require('./fake-google')(), api = require('./google-api')();
g.props.key = 'a'.repeat(40); g.get();
let mode = 'ok', n = 0, posts = 0; const once = {};
http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), rows = () => g.tabs.Expenses.cells.slice(1).filter(c => c && c.length);
  const send = (s, b, h) => { r.writeHead(s, h); r.end(b); };
  if (u.pathname === '/ctl') { mode = u.searchParams.get('mode'); return send(200, mode); }
  if (u.pathname === '/state') return send(200, JSON.stringify({ posts, mode, rows: rows().map(c => c.slice(1)), settings: g.tabs.Settings?.cells[0][1] }));
  if (u.pathname === '/reset') { g.tabs.Expenses.cells.splice(1); delete g.tabs.Settings; return send(200, 'ok'); }
  if (u.pathname === '/edit') { const c = g.tabs.Expenses.cells; c.splice(c.findIndex(x => x && x[6] === u.searchParams.get('drop')), 1); return send(200, 'ok'); }
  if (u.pathname === '/once') { const b = once[u.searchParams.get('n')]; return q.method === 'GET' && b ? send(200, b, { 'Content-Type': 'application/json' }) : send(405, 'no'); }
  if (u.pathname === '/gctl') { const v = u.searchParams; if (v.get('mode')) api.mode = v.get('mode'); if (v.get('who')) api.who = v.get('who'); if (v.get('expire')) api.expire(); if (v.get('trash')) api.files.forEach(f => { f.trashed = v.get('trash') === '1'; }); if (v.get('wipe')) api.files.length = 0; if (v.get('droptab')) api.files.forEach(f => { f.tabs = f.tabs.filter(t => t.id !== +v.get('droptab')); }); if (v.get('drop')) api.files.forEach(f => { const r = f.tabs[0].rows; r.splice(r.findIndex(c => c && c[6] === v.get('drop')), 1); }); return send(200, 'ok'); }
  if (u.pathname === '/gstate') return send(200, JSON.stringify({ files: api.files, posts: api.posts, made: api.made, refused: api.refused }));
  if (u.pathname === '/who') return send(200, api.who);
  if (u.pathname === '/token') return send(200, api.token(u.searchParams.get('email'), u.searchParams.get('old')));
  if (/^\/(drive|v4)\//.test(u.pathname)) {
    let b = []; q.on('data', d => b.push(d)).on('end', () => {
      const a = api.answer(q.method, u, (q.headers.authorization || '').replace('Bearer ', ''), b.length ? JSON.parse(Buffer.concat(b).toString('utf8')) : null);
      if (api.mode === 'lose' && /batchUpdate$|spreadsheets$/.test(u.pathname)) return q.socket.destroy(); // Google did it, the phone never hears
      send(a.status, JSON.stringify(a.out), { 'Content-Type': 'application/json' });
    }); return;
  }
  if (q.method !== 'POST' || !u.pathname.endsWith('/exec')) return send(404, '<html>');
  let b = []; q.on('data', d => b.push(d)).on('end', () => {
    posts++;
    if (mode === 'down') return send(503, 'x');
    if (mode === 'html') return send(200, '<!DOCTYPE html><html>Sign in</html>');
    const out = g.raw(Buffer.concat(b).toString('utf8'));
    if (mode === 'lose') return q.socket.destroy(); // the sheet has it, the phone never hears
    const reply = () => { once[++n] = out; send(302, '', { Location: `http://10.0.2.2:8099/once?n=${n}` }); };
    setTimeout(reply, mode === 'slow' ? 8000 : 0); // slow: time to edit the expense while it is being sent
  });
}).listen(8099, () => console.log('ready'));
