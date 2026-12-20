#!/usr/bin/env node
'use strict';
// Scealta — the start button. Run it, and your book club is online.
process.removeAllListeners('warning');
process.on('warning', (w) => { if (w.name !== 'ExperimentalWarning') console.warn(w); });

const http = require('node:http');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { createApp } = require('./app');
const { defaultDataDir } = require('./db');
const auth = require('./auth');
const version = require('./version');

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) out[k] = v;
      else if (argv[i + 1] && !argv[i + 1].startsWith('--') && ['port', 'data', 'host'].includes(k)) out[k] = argv[++i];
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

const HELP = `
Scealta ${version} — a home for your book club

  scealta                      start Scealta (opens your browser)
  scealta --port 9000          use a different port (default 8080)
  scealta --data ./my-folder   keep data somewhere else
  scealta --host 127.0.0.1     only allow this computer (default: your whole network)
  scealta --no-open            don't open the browser
  scealta reset-password NAME  make a new password for someone
  scealta make-admin NAME      give someone site admin powers

Environment: SCEALTA_PORT, SCEALTA_DATA, SCEALTA_HOST, SCEALTA_NO_OPEN=1
`;

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* no browser; that's fine */ }
}

function listen(server, port, host, tries = 20) {
  return new Promise((resolve, reject) => {
    const attempt = (p, left) => {
      server.once('error', (e) => {
        if (e.code === 'EADDRINUSE' && left > 0) attempt(p + 1, left - 1);
        else reject(e);
      });
      server.listen(p, host, () => resolve(p));
    };
    attempt(port, tries);
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h || args._[0] === 'help') { console.log(HELP); return; }
  if (args.version || args.v) { console.log(version); return; }
  const dataDir = args.data ? require('node:path').resolve(args.data) : defaultDataDir();

  if (args._[0] === 'reset-password' || args._[0] === 'make-admin') {
    const { open } = require('./db');
    const db = open(dataDir);
    const u = db.get('SELECT * FROM users WHERE username = ?', args._[1] || '');
    if (!u) { console.error(`No user called "${args._[1] || ''}". Users: ${db.all('SELECT username FROM users').map((x) => x.username).join(', ') || '(none yet)'}`); process.exit(1); }
    if (args._[0] === 'make-admin') {
      db.run('UPDATE users SET is_admin = 1 WHERE id = ?', u.id);
      console.log(`${u.username} is now a site admin.`);
    } else {
      const pw = auth.friendlyCode(12);
      db.run('UPDATE users SET password_hash = ? WHERE id = ?', auth.hashPassword(pw), u.id);
      db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
      console.log(`New password for ${u.username}: ${pw}\n(They can change it on their profile page.)`);
    }
    db.close();
    return;
  }

  const { handle, app, close } = createApp({ dataDir });
  const server = http.createServer(handle);
  server.keepAliveTimeout = 65000;
  const host = args.host || process.env.SCEALTA_HOST || '0.0.0.0';
  const port = await listen(server, Number(args.port || process.env.SCEALTA_PORT || 8080), host);
  app.port = port;

  const local = `http://localhost:${port}`;
  const lan = [];
  if (host === '0.0.0.0') {
    for (const list of Object.values(os.networkInterfaces())) for (const n of list || []) if (n.family === 'IPv4' && !n.internal) lan.push(`http://${n.address}:${port}`);
  }
  const line = '─'.repeat(58);
  console.log(`\n${line}\n  📚  Scealta ${version} is running!\n${line}`);
  console.log(`  Open this in your browser:   ${local}`);
  if (lan.length) console.log(`  Others on your Wi-Fi can use: ${lan[0]}`);
  console.log(`  Your data lives in:          ${dataDir}`);
  console.log(`\n  Keep this window open. Close it (or press Ctrl+C) to stop.\n${line}\n`);

  if (!args['no-open'] && !process.env.SCEALTA_NO_OPEN && !require('node:fs').existsSync('/.dockerenv')) openBrowser(local);

  const shutdown = () => {
    console.log('\nStopping Scealta… your data is saved. Bye! 👋');
    app.stopTunnel?.();
    server.close();
    for (const c of app.hub.clients) try { c.res.end(); } catch { /* already gone */ }
    close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error('\nScealta could not start:', e.message);
  if (e.code === 'EACCES') console.error('Try a port above 1024, for example: scealta --port 8080');
  if (process.platform === 'win32') setTimeout(() => process.exit(1), 30000); // keep the window open long enough to read
  else process.exit(1);
});
