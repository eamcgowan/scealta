'use strict';
// Setup wizard, accounts, sessions, notifications, live updates, calendar feed, covers.
const fs = require('node:fs');
const auth = require('../auth');
const { fail, readJson, send, str, int } = require('../http');
const ics = require('../ics');
const books = require('../books');

const COLORS = ['#2f6f5e', '#8a4f7d', '#b5562b', '#3a6ea5', '#6b7a2a', '#a33b4a', '#5b5f97', '#2b7a8a', '#9a6b1f'];
const pickColor = () => COLORS[Math.floor(Math.random() * COLORS.length)];

module.exports = (r, app) => {
  const { db } = app;
  const secure = (ctx) => ctx.req.headers['x-forwarded-proto'] === 'https' || !!ctx.req.socket.encrypted;

  const me = (u) => ({
    id: u.id, username: u.username, displayName: u.display_name, email: u.email || '', bio: u.bio, color: u.color,
    readingGoal: u.reading_goal, emailNotify: !!u.email_notify, isAdmin: !!u.is_admin,
    calendarUrl: `/cal/${u.cal_token}.ics`,
  });

  function createUser({ username, displayName, password, email, isAdmin = false }) {
    const uname = auth.validateUsername(username);
    auth.validatePassword(password);
    const name = str(displayName || uname, 60, { name: 'name' });
    if (db.get('SELECT 1 FROM users WHERE username = ?', uname)) fail(409, 'That username is taken. Try another one.');
    const res = db.run(
      'INSERT INTO users (username, display_name, email, password_hash, is_admin, color, cal_token) VALUES (?, ?, ?, ?, ?, ?, ?)',
      uname, name, str(email, 200) || null, auth.hashPassword(password), isAdmin ? 1 : 0, pickColor(), auth.token(18));
    return Number(res.lastInsertRowid);
  }
  app.createUser = createUser;

  function login(ctx, userId) {
    const t = auth.createSession(db, userId);
    ctx.res.setHeader('Set-Cookie', auth.sessionCookie(t, secure(ctx)));
  }

  function joinWithInvite(userId, code) {
    const inv = db.get('SELECT * FROM invites WHERE code = ?', String(code || '').trim().toLowerCase());
    if (!inv) fail(404, 'That invite code does not work. Ask your club for a new one.');
    if (inv.expires_at && inv.expires_at < new Date().toISOString()) fail(410, 'That invite has expired. Ask your club for a new one.');
    if (inv.max_uses && inv.uses >= inv.max_uses) fail(410, 'That invite has been used up. Ask your club for a new one.');
    const already = db.get('SELECT 1 FROM club_members WHERE club_id = ? AND user_id = ?', inv.club_id, userId);
    if (!already) {
      db.run('INSERT INTO club_members (club_id, user_id, role) VALUES (?, ?, ?)', inv.club_id, userId, 'member');
      db.run('UPDATE invites SET uses = uses + 1 WHERE code = ?', inv.code);
      const u = db.get('SELECT display_name FROM users WHERE id = ?', userId);
      app.notify.club({ clubId: inv.club_id, text: `${u.display_name} joined the club 👋`, link: `/club/${inv.club_id}/members`, exceptUserId: userId });
      app.hub.addClub(userId, inv.club_id);
      app.emitClub(inv.club_id, 'members');
    }
    return inv.club_id;
  }
  app.joinWithInvite = joinWithInvite;

  r.get('/api/state', (ctx) => {
    const users = db.get('SELECT COUNT(*) n FROM users').n;
    return {
      setupNeeded: users === 0,
      instanceName: db.setting('instance_name', 'Scealta'),
      registration: db.setting('registration', 'invite'),
      clubCreation: db.setting('club_creation', 'all'),
      emailEnabled: !!db.setting('smtp_host'),
      baseUrl: db.setting('base_url'),
      version: app.version,
      user: ctx.user ? me(ctx.user) : null,
    };
  }, { auth: false });

  r.post('/api/setup', async (ctx) => {
    const b = await readJson(ctx.req);
    if (db.get('SELECT COUNT(*) n FROM users').n > 0) fail(409, 'Scealta is already set up.');
    const result = db.tx(() => {
      db.setSetting('instance_name', str(b.instanceName, 80) || 'Scealta');
      db.setSetting('registration', 'invite');
      const uid = createUser({ username: b.username, displayName: b.displayName, password: b.password, email: b.email, isAdmin: true });
      let clubId = null;
      const clubName = str(b.clubName, 80);
      if (clubName) {
        clubId = Number(db.run('INSERT INTO clubs (name, description, created_by, color) VALUES (?, ?, ?, ?)', clubName, str(b.clubDescription, 2000), uid, pickColor()).lastInsertRowid);
        db.run('INSERT INTO club_members (club_id, user_id, role) VALUES (?, ?, ?)', clubId, uid, 'owner');
        db.run('INSERT INTO invites (code, club_id, created_by) VALUES (?, ?, ?)', auth.friendlyCode(), clubId, uid);
      }
      return { uid, clubId };
    });
    login(ctx, result.uid);
    return { ok: true, clubId: result.clubId };
  }, { auth: false });

  r.post('/api/auth/login', async (ctx) => {
    const b = await readJson(ctx.req);
    const key = `${ctx.ip}|${String(b.username || '').toLowerCase()}`;
    auth.checkRateLimit(key);
    const u = db.get('SELECT * FROM users WHERE username = ?', String(b.username || '').trim());
    if (!u || !auth.verifyPassword(String(b.password || ''), u.password_hash)) {
      auth.noteFailure(key);
      fail(401, 'That username and password do not match.');
    }
    auth.clearFailures(key);
    login(ctx, u.id);
    return { ok: true };
  }, { auth: false });

  r.post('/api/auth/logout', (ctx) => {
    if (ctx.sessionToken) db.run('DELETE FROM sessions WHERE token_hash = ?', auth.sha256(ctx.sessionToken));
    ctx.res.setHeader('Set-Cookie', auth.clearCookie());
  }, { auth: false });

  r.get('/api/invites/:code', (ctx) => {
    const inv = db.get(`SELECT i.*, c.name, c.description, c.color, (SELECT COUNT(*) FROM club_members WHERE club_id = c.id) members
                        FROM invites i JOIN clubs c ON c.id = i.club_id WHERE i.code = ?`, ctx.params.code.toLowerCase());
    if (!inv) fail(404, 'That invite code does not work. Ask your club for a new one.');
    const expired = (inv.expires_at && inv.expires_at < new Date().toISOString()) || (inv.max_uses && inv.uses >= inv.max_uses);
    return { clubId: inv.club_id, name: inv.name, description: inv.description, color: inv.color, members: inv.members, expired: !!expired };
  }, { auth: false });

  r.post('/api/auth/register', async (ctx) => {
    const b = await readJson(ctx.req);
    const mode = db.setting('registration', 'invite');
    if (!b.invite && mode !== 'open') fail(403, 'You need an invite link from a club to join this Scealta.');
    if (b.invite) {
      const inv = db.get('SELECT * FROM invites WHERE code = ?', String(b.invite).toLowerCase());
      if (!inv) fail(404, 'That invite code does not work. Ask your club for a new one.');
    }
    const { uid, clubId } = db.tx(() => {
      const id = createUser(b);
      const c = b.invite ? joinWithInvite(id, b.invite) : null;
      return { uid: id, clubId: c };
    });
    login(ctx, uid);
    return { ok: true, clubId };
  }, { auth: false });

  r.post('/api/join/:code', (ctx) => ({ clubId: joinWithInvite(ctx.user.id, ctx.params.code) }));

  r.post('/api/auth/reset', async (ctx) => {
    const b = await readJson(ctx.req);
    const row = db.get('SELECT * FROM reset_tokens WHERE token_hash = ? AND expires_at > ?', auth.sha256(String(b.token || '')), new Date().toISOString());
    if (!row) fail(400, 'That reset link has expired or was already used. Ask your site admin for a new one.');
    auth.validatePassword(b.password);
    db.tx(() => {
      db.run('UPDATE users SET password_hash = ? WHERE id = ?', auth.hashPassword(b.password), row.user_id);
      db.run('DELETE FROM reset_tokens WHERE user_id = ?', row.user_id);
      db.run('DELETE FROM sessions WHERE user_id = ?', row.user_id);
    });
    login(ctx, row.user_id);
  }, { auth: false });

  r.get('/api/me', (ctx) => me(ctx.user));

  r.patch('/api/me', async (ctx) => {
    const b = await readJson(ctx.req);
    const u = ctx.user;
    if (b.newPassword) {
      if (!auth.verifyPassword(String(b.currentPassword || ''), u.password_hash)) fail(400, 'Your current password is not right.');
      auth.validatePassword(b.newPassword);
      db.run('UPDATE users SET password_hash = ? WHERE id = ?', auth.hashPassword(b.newPassword), u.id);
      db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', u.id, auth.sha256(ctx.sessionToken));
    }
    const email = b.email !== undefined ? str(b.email, 200) : u.email;
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'That email address does not look right.');
    db.run('UPDATE users SET display_name = ?, email = ?, bio = ?, color = ?, reading_goal = ?, email_notify = ? WHERE id = ?',
      b.displayName !== undefined ? str(b.displayName, 60, { required: true, name: 'name' }) : u.display_name,
      email || null,
      b.bio !== undefined ? str(b.bio, 1000) : u.bio,
      /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : u.color,
      b.readingGoal !== undefined ? int(b.readingGoal, { min: 0, max: 1000, fallback: 0 }) : u.reading_goal,
      b.emailNotify !== undefined ? (b.emailNotify ? 1 : 0) : u.email_notify,
      u.id);
    return me(db.get('SELECT * FROM users WHERE id = ?', u.id));
  });

  r.post('/api/me/calendar-token', (ctx) => {
    db.run('UPDATE users SET cal_token = ? WHERE id = ?', auth.token(18), ctx.user.id);
    return me(db.get('SELECT * FROM users WHERE id = ?', ctx.user.id));
  });

  r.delete('/api/me', async (ctx) => {
    const b = await readJson(ctx.req);
    if (!auth.verifyPassword(String(b.password || ''), ctx.user.password_hash)) fail(400, 'Your password is not right.');
    const admins = db.get('SELECT COUNT(*) n FROM users WHERE is_admin = 1').n;
    if (ctx.user.is_admin && admins <= 1) fail(400, 'You are the only site admin. Make someone else an admin first.');
    db.run('DELETE FROM users WHERE id = ?', ctx.user.id);
    ctx.res.setHeader('Set-Cookie', auth.clearCookie());
  });

  r.get('/api/notifications', (ctx) => ({
    unread: db.get('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL', ctx.user.id).n,
    items: db.all(`SELECT n.id, n.text, n.link, n.read_at readAt, n.created_at createdAt, c.name clubName, c.color clubColor
                   FROM notifications n LEFT JOIN clubs c ON c.id = n.club_id WHERE n.user_id = ? ORDER BY n.id DESC LIMIT 50`, ctx.user.id),
  }));

  r.post('/api/notifications/read', (ctx) => {
    db.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', new Date().toISOString(), ctx.user.id);
  });

  // Live updates. The browser keeps this open and refreshes what it shows when told something changed.
  r.get('/api/events', (ctx) => {
    const clubs = db.all('SELECT club_id FROM club_members WHERE user_id = ?', ctx.user.id).map((c) => c.club_id);
    ctx.res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    ctx.res.write('retry: 5000\n\n');
    const off = app.hub.subscribe(ctx.res, ctx.user.id, clubs);
    const ping = setInterval(() => ctx.res.write(': ping\n\n'), 25000);
    ctx.req.on('close', () => { clearInterval(ping); off(); });
  });

  // Personal calendar feed: subscribe once in your calendar app, every meeting shows up.
  r.get('/cal/:file', (ctx) => {
    const tokenPart = ctx.params.file.replace(/\.ics$/, '');
    const u = db.get('SELECT * FROM users WHERE cal_token = ?', tokenPart);
    if (!u) fail(404, 'Calendar not found.');
    const since = new Date(Date.now() - 90 * 864e5).toISOString();
    const meetings = db.all(`SELECT m.*, c.name club_name, b.title book_title FROM meetings m
      JOIN clubs c ON c.id = m.club_id JOIN club_members cm ON cm.club_id = m.club_id AND cm.user_id = ?
      LEFT JOIN reads rd ON rd.id = m.read_id LEFT JOIN books b ON b.id = rd.book_id
      WHERE m.starts_at > ? ORDER BY m.starts_at`, u.id, since);
    send(ctx.res, 200, ics.calendar(`${db.setting('instance_name', 'Scealta')} book club`, meetings, app.baseUrl(ctx)),
      { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="scealta.ics"' });
  }, { auth: false });

  r.get('/covers/ol/:id', async (ctx) => {
    if (!ctx.user) fail(401, 'Please sign in.');
    const id = int(ctx.params.id.replace(/\.jpg$/, ''), { min: 1 });
    const file = id ? await books.olCoverPath(db.dataDir, id) : null;
    if (!file) { ctx.res.writeHead(404); return ctx.res.end(); }
    ctx.res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=604800' });
    fs.createReadStream(file).pipe(ctx.res);
  }, { auth: false });

  r.get('/covers/:id', async (ctx) => {
    const id = int(ctx.params.id.replace(/\.jpg$/, ''), { min: 1 });
    const file = id ? await books.coverPath(db, id) : null;
    if (!file) {
      ctx.res.writeHead(404, { 'Cache-Control': 'public, max-age=3600' });
      return ctx.res.end();
    }
    ctx.res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=604800' });
    fs.createReadStream(file).pipe(ctx.res);
  }, { auth: false });
};
