'use strict';
// Wires everything together: database, routes, static files, live updates and background jobs.
const fs = require('node:fs');
const path = require('node:path');
const { Router, HttpError, fail, parseCookies, send, SECURITY_HEADERS } = require('./http');
const auth = require('./auth');
const dbmod = require('./db');
const { Hub, createNotifier } = require('./notify');
const assets = require('./assets');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ico': 'image/x-icon',
};

function createApp({ dataDir, log = console } = {}) {
  const db = dbmod.open(dataDir || dbmod.defaultDataDir());
  const hub = new Hub();
  const notify = createNotifier(db, hub, log);
  const router = new Router();

  const app = {
    db, hub, notify, router, log,
    version: require('./version'),

    /** Membership row for the current user, or a 404 (we never reveal private clubs exist). */
    member(ctx, clubId) {
      const m = db.get('SELECT * FROM club_members WHERE club_id = ? AND user_id = ?', Number(clubId), ctx.user.id);
      if (!m) fail(404, 'That club was not found, or you are not a member.');
      return m;
    },
    clubAdmin(ctx, clubId) {
      const m = app.member(ctx, clubId);
      if (!['owner', 'admin'].includes(m.role)) fail(403, 'Only club organisers can do that.');
      return m;
    },
    /** A read plus a membership check on its club. */
    readFor(ctx, readId) {
      const read = db.get('SELECT * FROM reads WHERE id = ?', Number(readId));
      if (!read) fail(404, 'That book was not found in this club.');
      const membership = app.member(ctx, read.club_id);
      return { read, membership };
    },
    myPct(readId, userId) {
      const p = db.get('SELECT pct FROM progress WHERE read_id = ? AND user_id = ?', readId, userId);
      return p ? p.pct : 0;
    },
    emitClub(clubId, scope) { hub.emit({ type: 'club', clubId: Number(clubId), scope }); },
    baseUrl(ctx) {
      const configured = db.setting('base_url').replace(/\/$/, '');
      if (configured) return configured;
      const host = ctx?.req.headers.host || 'localhost';
      const proto = ctx?.req.headers['x-forwarded-proto'] || (ctx?.req.socket.encrypted ? 'https' : 'http');
      return `${proto}://${host}`;
    },
  };

  require('./routes/core')(router, app);
  require('./routes/admin')(router, app);
  require('./routes/clubs')(router, app);
  require('./routes/reading')(router, app);
  require('./routes/meetings')(router, app);
  require('./routes/polls')(router, app);
  require('./routes/shelf')(router, app);

  async function handle(req, res) {
    const u = new URL(req.url, 'http://x');
    const pathname = u.pathname;
    try {
      if (pathname.startsWith('/api/') || pathname.startsWith('/covers/') || pathname.startsWith('/cal/')) {
        const match = router.match(req.method, pathname);
        if (!match) fail(404, 'Not found.');
        if (match.notAllowed) fail(405, 'Method not allowed.');
        const { route, params } = match;
        if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-scealta'] !== '1') {
          fail(403, 'Missing request header (CSRF protection).');
        }
        const cookies = parseCookies(req.headers.cookie);
        const ctx = {
          req, res, params, query: Object.fromEntries(u.searchParams), app, db,
          ip: req.socket.remoteAddress,
          user: auth.userFromSession(db, cookies[auth.COOKIE]),
          sessionToken: cookies[auth.COOKIE],
        };
        if (route.opts.auth !== false && !ctx.user) fail(401, 'Please sign in.');
        if (route.opts.admin && !ctx.user.is_admin) fail(403, 'Only the site admin can do that.');
        const result = await route.handler(ctx);
        if (!res.headersSent && !res.writableEnded) send(res, 200, result === undefined ? { ok: true } : result);
        return;
      }
      serveStatic(req, res, pathname);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      log.error?.(e);
      send(res, 500, { error: 'Something went wrong on the server. Check the Scealta window for details.' });
    }
  }

  function serveStatic(req, res, pathname) {
    let name = pathname === '/' ? 'index.html' : pathname.slice(1);
    let file = assets.get(name);
    if (!file) { name = 'index.html'; file = assets.get(name); }
    const ext = path.extname(name);
    const headers = {
      ...SECURITY_HEADERS,
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': name === 'index.html' || name === 'sw.js' ? 'no-cache' : 'public, max-age=3600',
    };
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : file);
  }

  // Background jobs: meeting reminders, closing polls, daily backups.
  const jobs = require('./jobs')(app);
  const timer = setInterval(() => jobs.tick().catch((e) => log.error?.(e)), 60e3);
  timer.unref();
  setTimeout(() => jobs.tick().catch((e) => log.error?.(e)), 2000).unref();

  return { handle, app, db, close: () => { clearInterval(timer); db.close(); } };
}

module.exports = { createApp };
