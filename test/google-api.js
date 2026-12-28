// A small stand-in for the parts of Google Drive and Google Sheets that Google.java uses. As with the real drive.file permission,
// a person's files are found by email, from any phone. Every request must fit Google's published schema when SCHEMAS names the folder that holds
// sheets.json (https://sheets.googleapis.com/$discovery/rest?version=v4).
const fs = require('fs');
const schemas = process.env.SCHEMAS ? JSON.parse(fs.readFileSync(process.env.SCHEMAS + '/sheets.json', 'utf8')).schemas : null;
function fits(v, s, at) {
  if (!schemas || !s) return;
  if (s.$ref) { const t = schemas[s.$ref]; if (typeof v !== 'object') throw new Error(at + ' is not ' + s.$ref); for (const k in v) { if (!t.properties?.[k]) throw new Error(`${at}.${k} is not in ${s.$ref}`); fits(v[k], t.properties[k], at + '.' + k); } return; }
  if (s.type === 'array') { if (!Array.isArray(v)) throw new Error(at + ' is not a list'); return v.forEach((x, i) => fits(x, s.items, `${at}[${i}]`)); }
  if (s.enum && !s.enum.includes(v)) throw new Error(`${at}: ${v} is not allowed`);
  const js = { string: 'string', integer: 'number', number: 'number', boolean: 'boolean' }[s.type];
  if (js && typeof v !== js) throw new Error(`${at} is not ${s.type}`);
}
module.exports = () => {
  const files = [], passes = {}; let n = 0, k = 0;
  const g = { files, mode: 'ok', who: 'me@example.com', posts: 0, made: 0 };
  const no = (code, reason) => { throw Object.assign(new Error(reason), { code, reason }); };
  g.token = (email, old) => { if (g.mode === 'signin') return '!signin'; if (old) delete passes[old]; const t = `pass${++k}`; passes[t] = email; return t; };
  g.expire = () => { for (const t in passes) delete passes[t]; };
  const tab = p => ({ id: p.sheetId, title: p.title, hidden: !!p.hidden, hide: [], rows: [] });
  const put = (t, row, col, cells) => { const r = t.rows[row] ||= []; cells.forEach((c, i) => { const v = c.userEnteredValue || {}; r[col + i] = v.stringValue ?? v.numberValue ?? ''; }); };
  const sheet = f => i => f.tabs.find(t => t.id === i) || no(400, 'No grid with id: ' + i);
  const last = t => { let i = t.rows.length; while (i && !(t.rows[i - 1] || []).some(v => v !== '')) i--; return i; };
  const change = (f, r) => {
    const [what] = Object.keys(r), q = r[what], at = sheet(f);
    if (what === 'addSheet') { const p = q.properties; if (f.tabs.some(t => t.id === p.sheetId || t.title.toLowerCase() === p.title.toLowerCase())) no(400, 'exists'); f.tabs.push(tab(p)); }
    else if (what === 'updateCells') q.rows.forEach((x, i) => put(at(q.start.sheetId), q.start.rowIndex + i, q.start.columnIndex, x.values));
    else if (what === 'appendCells') { const t = at(q.sheetId), from = last(t); q.rows.forEach((x, i) => put(t, from + i, 0, x.values)); }
    else if (what === 'updateDimensionProperties') at(q.range.sheetId).hide = [q.range.startIndex, q.range.endIndex];
    else no(400, 'unknown ' + what);
  };
  g.answer = (method, u, pass, body) => { // returns {status, out}
    try {
      const email = passes[pass]; if (!email) no(401, 'expired');
      if (g.mode === 'down') no(503, 'down'); if (g.mode === 'off') no(403, 'SERVICE_DISABLED'); if (g.mode === 'full' && method === 'POST' && !u.pathname.includes('values:')) no(403, 'storageQuotaExceeded');
      const p = decodeURIComponent(u.pathname), mine = id => files.find(f => f.id === id && f.email === email) || no(404, 'notFound'); let m;
      const ok = out => ({ status: 200, out });
      if (method === 'GET' && p === '/drive/v3/files') {
        const q = u.searchParams.get('q'), t = /^mimeType='application\/vnd\.google-apps\.spreadsheet' and trashed=(true|false) and 'me' in owners$/.exec(q) || no(400, q);
        return ok({ files: files.filter(f => f.email === email && f.trashed === (t[1] === 'true')).map(f => ({ id: f.id })) });
      }
      if (method === 'GET' && (m = /^\/drive\/v3\/files\/(\w+)$/.exec(p))) return ok({ trashed: mine(m[1]).trashed });
      if (method === 'POST' && p === '/v4/spreadsheets') {
        fits(body, { $ref: 'Spreadsheet' }, 'body'); g.posts++; g.made++;
        const f = { id: 'file' + ++n, email, trashed: false, name: body.properties.title, tabs: body.sheets.map(s => { const t = tab(s.properties); (s.data || []).forEach(d => d.rowData.forEach((r, i) => put(t, i, 0, r.values))); return t; }) };
        files.push(f); return ok({ spreadsheetId: f.id });
      }
      if (method === 'GET' && (m = /^\/v4\/spreadsheets\/(\w+)$/.exec(p))) return ok({ sheets: mine(m[1]).tabs.map(t => ({ properties: { sheetId: t.id, title: t.title } })) });
      if (method === 'POST' && (m = /^\/v4\/spreadsheets\/(\w+)\/values:batchGetByDataFilter$/.exec(p))) {
        fits(body, { $ref: 'BatchGetValuesByDataFilterRequest' }, 'body'); const f = mine(m[1]);
        return ok({ valueRanges: body.dataFilters.map(d => {
          const r = d.gridRange, rows = sheet(f)(r.sheetId).rows.map(x => { const c = (x || []).slice(r.startColumnIndex, r.endColumnIndex).map(v => v ?? ''); while (c.length && c[c.length - 1] === '') c.pop(); return c; });
          while (rows.length && !rows[rows.length - 1].length) rows.pop();
          return { valueRange: rows.length ? { values: rows } : {}, dataFilters: [d] };
        }) });
      }
      if (method === 'POST' && (m = /^\/v4\/spreadsheets\/(\w+):batchUpdate$/.exec(p))) {
        fits(body, { $ref: 'BatchUpdateSpreadsheetRequest' }, 'body'); g.posts++; const f = mine(m[1]), copy = JSON.stringify(f.tabs);
        try { body.requests.forEach(r => change(f, r)); } catch (e) { f.tabs = JSON.parse(copy); throw e; } // all or nothing
        return ok({ spreadsheetId: f.id });
      }
      no(404, 'path ' + p);
    } catch (e) { if (!e.code || e.code === 400) { console.log('REFUSED', e.message); g.refused = e.message; } return { status: e.code || 400, out: { error: { code: e.code, message: e.message, errors: [{ reason: e.reason }] } } }; }
  };
  return g;
};
