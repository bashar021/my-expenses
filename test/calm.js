// Holds a debugger connection to system_server so that its watchdog doesn't restart it on this slow virtual phone.
const { execSync } = require('child_process'), net = require('net'); let cur = '', s;
const sh = c => { try { return execSync('adb ' + c, { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
function tick() { const pid = sh('shell pidof system_server'); if (pid && (pid !== cur || !s || s.destroyed)) { cur = pid; sh(`forward tcp:8700 jdwp:${pid}`); s = net.connect(8700, '127.0.0.1', () => s.write('JDWP-Handshake')); s.on('data', d => { if (String(d).startsWith('JDWP')) { console.log(new Date().toTimeString().slice(0, 8), 'held', pid); const b = Buffer.alloc(11); b.writeUInt32BE(11, 0); b.writeUInt32BE(1, 4); b[9] = 1; b[10] = 1; s.write(b); } }); s.on('error', () => {}); } setTimeout(tick, cur ? 25000 : 3000); }
tick();
