'use strict';
// Site admin: settings, people, backups, sharing your Scealta with the world.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const auth = require('../auth');
const { fail, readJson, str, url } = require('../http');

module.exports = (r, app) => {
  const { db } = app;
  const A = { admin: true };
  let tunnel = { proc: null, url: '', error: '' };

  r.get('/api/admin/settings', () => ({
    instanceName: db.setting('instance_name', 'Scealta'),
    registration: db.setting('registration', 'invite'),
    clubCreation: db.setting('club_creation', 'all'),
    baseUrl: db.setting('base_url'),
    smtpHost: db.setting('smtp_host'), smtpPort: db.setting('smtp_port', '587'), smtpUser: db.setting('smtp_user'),
    smtpFrom: db.setting('smtp_from'), smtpPassSet: !!db.setting('smtp_pass'),
    dataDir: db.dataDir,
    version: app.version,
    counts: {
      users: db.get('SELECT COUNT(*) n FROM users').n,
      clubs: db.get('SELECT COUNT(*) n FROM clubs').n,
      books: db.get('SELECT COUNT(*) n FROM books').n,
      posts: db.get('SELECT COUNT(*) n FROM posts').n,
    },
    backups: listBackups(),
  }), A);

  r.patch('/api/admin/settings', async (ctx) => {
    const b = await readJson(ctx.req);
    if (b.instanceName !== undefined) db.setSetting('instance_name', str(b.instanceName, 80) || 'Scealta');
    if (b.registration !== undefined) {
      if (!['invite', 'open', 'closed'].includes(b.registration)) fail(400, 'Unknown sign-up mode.');
      db.setSetting('registration', b.registration);
    }
    if (b.clubCreation !== undefined) {
      if (!['all', 'admins'].includes(b.clubCreation)) fail(400, 'Unknown club creation mode.');
      db.setSetting('club_creation', b.clubCreation);
    }
    if (b.baseUrl !== undefined) db.setSetting('base_url', url(b.baseUrl).replace(/\/$/, ''));
    for (const [k, key] of [['smtpHost', 'smtp_host'], ['smtpPort', 'smtp_port'], ['smtpUser', 'smtp_user'], ['smtpFrom', 'smtp_from']]) {
      if (b[k] !== undefined) db.setSetting(key, str(b[k], 200));
    }
    if (b.smtpPass) db.setSetting('smtp_pass', String(b.smtpPass));
    if (b.smtpPass === null) db.setSetting('smtp_pass', '');
  }, A);

  r.post('/api/admin/test-email', async (ctx) => {
    if (!db.setting('smtp_host')) fail(400, 'Fill in the email server settings first.');
    if (!ctx.user.email) fail(400, 'Add your own email address on your profile first, so we know where to send the test.');
    try {
      await app.notify.sendMail(ctx.user.email, 'Scealta test email', 'It works! Your Scealta can send email. 📚');
    } catch (e) { fail(400, `Sending failed: ${e.message}`); }
    return { ok: true, sentTo: ctx.user.email };
  }, A);

  r.get('/api/admin/users', () => db.all(`SELECT u.id, u.username, u.display_name displayName, u.email, u.is_admin isAdmin, u.created_at createdAt,
      (SELECT GROUP_CONCAT(c.name, ', ') FROM club_members m JOIN clubs c ON c.id = m.club_id WHERE m.user_id = u.id) clubs
      FROM users u ORDER BY u.created_at`), A);

  r.post('/api/admin/users', async (ctx) => {
    const b = await readJson(ctx.req);
    const tempPassword = b.password || auth.friendlyCode(12);
    const id = app.createUser({ ...b, password: tempPassword });
    return { id, tempPassword: b.password ? undefined : tempPassword };
  }, A);

  r.patch('/api/admin/users/:id', async (ctx) => {
    const b = await readJson(ctx.req);
    const id = Number(ctx.params.id);
    if (b.isAdmin === false) {
      const admins = db.get('SELECT COUNT(*) n FROM users WHERE is_admin = 1').n;
      if (admins <= 1) fail(400, 'There must always be at least one site admin.');
    }
    if (b.isAdmin !== undefined) db.run('UPDATE users SET is_admin = ? WHERE id = ?', b.isAdmin ? 1 : 0, id);
  }, A);

  r.post('/api/admin/users/:id/reset-link', (ctx) => {
    const id = Number(ctx.params.id);
    if (!db.get('SELECT 1 FROM users WHERE id = ?', id)) fail(404, 'User not found.');
    const t = auth.token(24);
    db.run('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)', auth.sha256(t), id, new Date(Date.now() + 3 * 864e5).toISOString());
    return { link: `${app.baseUrl(ctx)}/#/reset/${t}`, expiresInDays: 3 };
  }, A);

  r.delete('/api/admin/users/:id', (ctx) => {
    const id = Number(ctx.params.id);
    if (id === ctx.user.id) fail(400, 'You cannot delete yourself here. Use your profile page.');
    db.run('DELETE FROM users WHERE id = ?', id);
  }, A);

  // ---- Backups ----
  function listBackups() {
    const dir = path.join(db.dataDir, 'backups');
    try {
      return fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort().reverse()
        .map((f) => ({ name: f, size: fs.statSync(path.join(dir, f)).size }));
    } catch { return []; }
  }
  function makeBackup(label = 'manual') {
    const name = `scealta-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${label}.db`;
    const file = path.join(db.dataDir, 'backups', name);
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    return { name, file };
  }
  app.makeBackup = makeBackup;
  app.pruneBackups = (keep = 14) => {
    const auto = listBackups().filter((b) => b.name.endsWith('-auto.db'));
    for (const b of auto.slice(keep)) fs.rmSync(path.join(db.dataDir, 'backups', b.name), { force: true });
  };

  r.post('/api/admin/backups', () => ({ name: makeBackup('manual').name, backups: listBackups() }), A);

  r.get('/api/admin/backups/:name', (ctx) => {
    const name = ctx.params.name;
    if (!/^scealta-[\w-]+\.db$/.test(name)) fail(400, 'Bad backup name.');
    const file = path.join(db.dataDir, 'backups', name);
    if (!fs.existsSync(file)) fail(404, 'Backup not found.');
    ctx.res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"` });
    fs.createReadStream(file).pipe(ctx.res);
  }, A);

  // ---- Sharing: how can other people reach this Scealta? ----
  function lanAddresses() {
    const out = [];
    for (const list of Object.values(os.networkInterfaces())) {
      for (const n of list || []) if (n.family === 'IPv4' && !n.internal) out.push(n.address);
    }
    return out;
  }
  const hasCloudflared = () => {
    try { return spawnSync(process.platform === 'win32' ? 'where' : 'which', ['cloudflared']).status === 0; } catch { return false; }
  };

  r.get('/api/admin/network', (ctx) => {
    const port = app.port || ctx.req.socket.localPort;
    return {
      port,
      lan: lanAddresses().map((a) => `http://${a}:${port}`),
      baseUrl: db.setting('base_url'),
      inDocker: fs.existsSync('/.dockerenv'),
      cloudflared: hasCloudflared(),
      tunnel: { running: !!tunnel.proc, url: tunnel.url, error: tunnel.error },
    };
  }, A);

  r.post('/api/admin/tunnel', async (ctx) => {
    const b = await readJson(ctx.req);
    if (b.action === 'stop') {
      if (tunnel.proc) tunnel.proc.kill();
      tunnel = { proc: null, url: '', error: '' };
      return tunnel;
    }
    if (tunnel.proc) return { running: true, url: tunnel.url };
    if (!hasCloudflared()) fail(400, 'The free "cloudflared" helper is not installed on this computer. See the "Share with the world" guide.');
    const port = app.port || ctx.req.socket.localPort;
    const proc = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
    tunnel = { proc, url: '', error: '' };
    const onOut = (d) => {
      const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(d.toString());
      if (m && !tunnel.url) tunnel.url = m[0];
    };
    proc.stdout.on('data', onOut);
    proc.stderr.on('data', onOut);
    proc.on('exit', (code) => { if (tunnel.proc === proc) tunnel = { proc: null, url: '', error: code ? `Tunnel stopped (code ${code}).` : '' }; });
    for (let i = 0; i < 40 && !tunnel.url && tunnel.proc; i++) await new Promise((res) => setTimeout(res, 500));
    return { running: !!tunnel.proc, url: tunnel.url, error: tunnel.error };
  }, A);
  app.stopTunnel = () => { if (tunnel.proc) tunnel.proc.kill(); };
};
