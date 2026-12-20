'use strict';
// Clubs, members, invites, dashboard and club data export.
const auth = require('../auth');
const { fail, readJson, send, str, int, url } = require('../http');

const COLORS = ['#2f6f5e', '#8a4f7d', '#b5562b', '#3a6ea5', '#6b7a2a', '#a33b4a', '#5b5f97', '#2b7a8a', '#9a6b1f'];

module.exports = (r, app) => {
  const { db } = app;

  const bookJson = (b) => b && ({
    id: b.id, title: b.title, authors: b.authors, pages: b.pages, year: b.year, isbn: b.isbn,
    cover: `/covers/${b.id}.jpg`, description: b.description,
  });
  app.bookJson = bookJson;

  function readSummary(rd, userId) {
    const book = db.get('SELECT * FROM books WHERE id = ?', rd.book_id);
    const members = db.get('SELECT COUNT(*) n FROM club_members WHERE club_id = ?', rd.club_id).n;
    const prog = db.all('SELECT pct FROM progress WHERE read_id = ?', rd.id);
    const avg = db.get(`SELECT AVG(rv.rating) avg, COUNT(rv.rating) n FROM reviews rv JOIN club_members m ON m.user_id = rv.user_id AND m.club_id = ?
                        WHERE rv.book_id = ? AND rv.rating IS NOT NULL AND rv.private = 0`, rd.club_id, rd.book_id);
    const sections = db.all('SELECT id, ord, title, end_pct endPct, due_date dueDate FROM sections WHERE read_id = ? ORDER BY ord', rd.id);
    return {
      id: rd.id, clubId: rd.club_id, status: rd.status, startDate: rd.start_date, endDate: rd.end_date,
      book: bookJson(book), sections,
      myPct: userId ? app.myPct(rd.id, userId) : 0,
      finishedCount: prog.filter((p) => p.pct >= 100).length,
      startedCount: prog.filter((p) => p.pct > 0).length,
      memberCount: members,
      clubRating: avg.n ? Math.round(avg.avg * 10) / 10 : null, ratingCount: avg.n,
    };
  }
  app.readSummary = readSummary;

  function nextMeeting(clubId, userId) {
    const m = db.get(`SELECT * FROM meetings WHERE club_id = ? AND starts_at > ? ORDER BY starts_at LIMIT 1`, clubId, new Date(Date.now() - 3 * 3600e3).toISOString());
    if (!m) return null;
    const mine = db.get('SELECT status FROM rsvps WHERE meeting_id = ? AND user_id = ?', m.id, userId);
    const going = db.get("SELECT COUNT(*) n FROM rsvps WHERE meeting_id = ? AND status = 'yes'", m.id).n;
    return { id: m.id, title: m.title, startsAt: m.starts_at, location: m.location, videoUrl: m.video_url, myRsvp: mine?.status || null, going };
  }

  r.get('/api/dashboard', (ctx) => {
    const uid = ctx.user.id;
    const clubs = db.all(`SELECT c.*, m.role FROM clubs c JOIN club_members m ON m.club_id = c.id AND m.user_id = ? ORDER BY c.name`, uid);
    const out = clubs.map((c) => {
      const current = db.all("SELECT * FROM reads WHERE club_id = ? AND status = 'current' ORDER BY start_date", c.id).map((rd) => readSummary(rd, uid));
      const openPolls = db.all(`SELECT p.id, p.title, (SELECT 1 FROM votes v WHERE v.poll_id = p.id AND v.user_id = ? LIMIT 1) voted
                                FROM polls p WHERE p.club_id = ? AND p.status = 'open'`, uid, c.id);
      return {
        id: c.id, name: c.name, color: c.color, role: c.role,
        memberCount: db.get('SELECT COUNT(*) n FROM club_members WHERE club_id = ?', c.id).n,
        current, nextMeeting: nextMeeting(c.id, uid),
        openPolls: openPolls.map((p) => ({ id: p.id, title: p.title, voted: !!p.voted })),
      };
    });
    const year = new Date().getFullYear();
    const readThisYear = db.get("SELECT COUNT(*) n FROM shelf WHERE user_id = ? AND status = 'read' AND finished_at >= ?", uid, `${year}-01-01`).n;
    const reading = db.all(`SELECT b.* FROM shelf s JOIN books b ON b.id = s.book_id WHERE s.user_id = ? AND s.status = 'reading' ORDER BY s.added_at DESC LIMIT 6`, uid).map(bookJson);
    return { clubs: out, goal: { year, target: ctx.user.reading_goal, done: readThisYear }, reading };
  });

  r.get('/api/clubs', (ctx) => {
    const mine = db.all(`SELECT c.id, c.name, c.color, c.description, m.role FROM clubs c JOIN club_members m ON m.club_id = c.id AND m.user_id = ? ORDER BY c.name`, ctx.user.id);
    const listed = db.all(`SELECT c.id, c.name, c.color, c.description, (SELECT COUNT(*) FROM club_members WHERE club_id = c.id) members
                           FROM clubs c WHERE c.visibility = 'listed' AND c.id NOT IN (SELECT club_id FROM club_members WHERE user_id = ?) ORDER BY c.name`, ctx.user.id);
    return { mine, listed };
  });

  r.post('/api/clubs', async (ctx) => {
    if (db.setting('club_creation', 'all') === 'admins' && !ctx.user.is_admin) fail(403, 'Only the site admin can start new clubs here.');
    const b = await readJson(ctx.req);
    const id = db.tx(() => {
      const cid = Number(db.run('INSERT INTO clubs (name, description, color, visibility, created_by) VALUES (?, ?, ?, ?, ?)',
        str(b.name, 80, { required: true, name: 'club name' }), str(b.description, 2000),
        /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : COLORS[Math.floor(Math.random() * COLORS.length)],
        b.visibility === 'listed' ? 'listed' : 'private', ctx.user.id).lastInsertRowid);
      db.run('INSERT INTO club_members (club_id, user_id, role) VALUES (?, ?, ?)', cid, ctx.user.id, 'owner');
      db.run('INSERT INTO invites (code, club_id, created_by) VALUES (?, ?, ?)', auth.friendlyCode(), cid, ctx.user.id);
      return cid;
    });
    app.hub.addClub(ctx.user.id, id);
    return { id };
  });

  r.get('/api/clubs/:id', (ctx) => {
    const id = Number(ctx.params.id);
    const m = app.member(ctx, id);
    const c = db.get('SELECT * FROM clubs WHERE id = ?', id);
    const isOrganiser = ['owner', 'admin'].includes(m.role);
    const reads = db.all("SELECT * FROM reads WHERE club_id = ? ORDER BY CASE status WHEN 'current' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END, COALESCE(end_date, start_date, created_at) DESC", id)
      .map((rd) => readSummary(rd, ctx.user.id));
    return {
      id: c.id, name: c.name, description: c.description, color: c.color, visibility: c.visibility, guidelines: c.guidelines,
      defaultLocation: c.default_location, defaultVideoUrl: c.default_video_url,
      webhookUrl: isOrganiser ? c.webhook_url : undefined,
      myRole: m.role, isOrganiser,
      members: db.all(`SELECT u.id, u.username, u.display_name displayName, u.color, u.bio, m.role, m.joined_at joinedAt
                       FROM club_members m JOIN users u ON u.id = m.user_id WHERE m.club_id = ?
                       ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.display_name`, id),
      current: reads.filter((x) => x.status === 'current'),
      upcoming: reads.filter((x) => x.status === 'upcoming'),
      finished: reads.filter((x) => x.status === 'finished'),
      nextMeeting: nextMeeting(id, ctx.user.id),
      openPolls: db.get("SELECT COUNT(*) n FROM polls WHERE club_id = ? AND status = 'open'", id).n,
      invites: db.all('SELECT code, uses, max_uses maxUses, expires_at expiresAt FROM invites WHERE club_id = ? ORDER BY created_at DESC', id),
    };
  });

  r.patch('/api/clubs/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    app.clubAdmin(ctx, id);
    const b = await readJson(ctx.req);
    const c = db.get('SELECT * FROM clubs WHERE id = ?', id);
    db.run(`UPDATE clubs SET name = ?, description = ?, color = ?, visibility = ?, webhook_url = ?, default_location = ?, default_video_url = ?, guidelines = ? WHERE id = ?`,
      b.name !== undefined ? str(b.name, 80, { required: true, name: 'club name' }) : c.name,
      b.description !== undefined ? str(b.description, 2000) : c.description,
      /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : c.color,
      b.visibility !== undefined ? (b.visibility === 'listed' ? 'listed' : 'private') : c.visibility,
      b.webhookUrl !== undefined ? url(b.webhookUrl) : c.webhook_url,
      b.defaultLocation !== undefined ? str(b.defaultLocation, 300) : c.default_location,
      b.defaultVideoUrl !== undefined ? url(b.defaultVideoUrl) : c.default_video_url,
      b.guidelines !== undefined ? str(b.guidelines, 4000) : c.guidelines,
      id);
    app.emitClub(id, 'club');
  });

  r.post('/api/clubs/:id/test-webhook', async (ctx) => {
    const id = Number(ctx.params.id);
    app.clubAdmin(ctx, id);
    const c = db.get('SELECT * FROM clubs WHERE id = ?', id);
    if (!c.webhook_url) fail(400, 'Add a webhook link first.');
    await app.notify.webhook(c.webhook_url, `📚 **${c.name}** — Scealta is connected! Club news will appear here.`);
  });

  r.delete('/api/clubs/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    const m = app.member(ctx, id);
    if (m.role !== 'owner') fail(403, 'Only the club owner can delete the club.');
    const b = await readJson(ctx.req);
    const c = db.get('SELECT name FROM clubs WHERE id = ?', id);
    if (String(b.confirmName || '').trim() !== c.name) fail(400, 'Type the club name exactly to confirm.');
    db.run('DELETE FROM clubs WHERE id = ?', id);
  });

  r.post('/api/clubs/:id/join', (ctx) => {
    const id = Number(ctx.params.id);
    const c = db.get("SELECT * FROM clubs WHERE id = ? AND visibility = 'listed'", id);
    if (!c) fail(404, 'That club is not open to join. Ask for an invite link.');
    db.run('INSERT OR IGNORE INTO club_members (club_id, user_id, role) VALUES (?, ?, ?)', id, ctx.user.id, 'member');
    app.hub.addClub(ctx.user.id, id);
    app.notify.club({ clubId: id, text: `${ctx.user.display_name} joined the club 👋`, link: `/club/${id}/members`, exceptUserId: ctx.user.id });
    app.emitClub(id, 'members');
    return { clubId: id };
  });

  r.post('/api/clubs/:id/invites', async (ctx) => {
    const id = Number(ctx.params.id);
    app.clubAdmin(ctx, id);
    const b = await readJson(ctx.req);
    const days = int(b.expiresInDays, { min: 0, max: 365, fallback: 0 });
    const code = auth.friendlyCode();
    db.run('INSERT INTO invites (code, club_id, created_by, max_uses, expires_at) VALUES (?, ?, ?, ?, ?)', code, id, ctx.user.id,
      int(b.maxUses, { min: 0, max: 10000, fallback: 0 }), days ? new Date(Date.now() + days * 864e5).toISOString() : null);
    return { code };
  });

  r.delete('/api/clubs/:id/invites/:code', (ctx) => {
    const id = Number(ctx.params.id);
    app.clubAdmin(ctx, id);
    db.run('DELETE FROM invites WHERE club_id = ? AND code = ?', id, ctx.params.code);
  });

  r.patch('/api/clubs/:id/members/:uid', async (ctx) => {
    const id = Number(ctx.params.id);
    const mine = app.clubAdmin(ctx, id);
    const b = await readJson(ctx.req);
    const uid = Number(ctx.params.uid);
    const target = db.get('SELECT * FROM club_members WHERE club_id = ? AND user_id = ?', id, uid);
    if (!target) fail(404, 'That person is not in this club.');
    if (!['owner', 'admin', 'member'].includes(b.role)) fail(400, 'Unknown role.');
    if ((b.role === 'owner' || target.role === 'owner') && mine.role !== 'owner') fail(403, 'Only the owner can hand over ownership.');
    db.tx(() => {
      if (b.role === 'owner') db.run("UPDATE club_members SET role = 'admin' WHERE club_id = ? AND user_id = ?", id, ctx.user.id);
      db.run('UPDATE club_members SET role = ? WHERE club_id = ? AND user_id = ?', b.role, id, uid);
      if (db.get("SELECT COUNT(*) n FROM club_members WHERE club_id = ? AND role = 'owner'", id).n !== 1) fail(400, 'A club needs exactly one owner.');
    });
    app.emitClub(id, 'members');
  });

  r.delete('/api/clubs/:id/members/:uid', (ctx) => {
    const id = Number(ctx.params.id);
    const uid = Number(ctx.params.uid);
    const mine = app.member(ctx, id);
    if (uid !== ctx.user.id && !['owner', 'admin'].includes(mine.role)) fail(403, 'Only club organisers can remove people.');
    const target = db.get('SELECT * FROM club_members WHERE club_id = ? AND user_id = ?', id, uid);
    if (!target) fail(404, 'That person is not in this club.');
    if (target.role === 'owner') fail(400, 'The owner cannot leave. Hand over ownership first (Members → make owner).');
    db.run('DELETE FROM club_members WHERE club_id = ? AND user_id = ?', id, uid);
    app.emitClub(id, 'members');
  });

  // Hosts take turns: suggest whoever hosted least recently (or never).
  r.get('/api/clubs/:id/host-suggestion', (ctx) => {
    const id = Number(ctx.params.id);
    app.member(ctx, id);
    const rows = db.all(`SELECT u.id, u.display_name displayName,
        (SELECT MAX(starts_at) FROM meetings WHERE club_id = ? AND host_id = u.id) lastHosted,
        (SELECT COUNT(*) FROM meetings WHERE club_id = ? AND host_id = u.id) timesHosted
      FROM club_members m JOIN users u ON u.id = m.user_id WHERE m.club_id = ?
      ORDER BY lastHosted IS NOT NULL, lastHosted, timesHosted, u.display_name`, id, id, id);
    return { suggestion: rows[0] || null, rotation: rows };
  });

  r.get('/api/clubs/:id/stats', (ctx) => {
    const id = Number(ctx.params.id);
    app.member(ctx, id);
    const finished = db.all(`SELECT rd.id, b.title, b.authors, b.pages, rd.end_date endDate, b.id bookId,
        (SELECT AVG(rv.rating) FROM reviews rv JOIN club_members m ON m.user_id = rv.user_id AND m.club_id = rd.club_id WHERE rv.book_id = rd.book_id AND rv.rating IS NOT NULL AND rv.private = 0) rating
      FROM reads rd JOIN books b ON b.id = rd.book_id WHERE rd.club_id = ? AND rd.status = 'finished' ORDER BY rd.end_date`, id);
    const voices = db.all(`SELECT u.display_name name, u.color, COUNT(p.id) posts FROM posts p JOIN users u ON u.id = p.user_id
                           WHERE p.club_id = ? GROUP BY u.id ORDER BY posts DESC LIMIT 10`, id);
    const attendance = db.all(`SELECT u.display_name name, COUNT(*) yes FROM rsvps r JOIN meetings m ON m.id = r.meeting_id JOIN users u ON u.id = r.user_id
                               WHERE m.club_id = ? AND r.status = 'yes' AND m.starts_at < ? GROUP BY u.id ORDER BY yes DESC`, id, new Date().toISOString());
    const pastMeetings = db.get('SELECT COUNT(*) n FROM meetings WHERE club_id = ? AND starts_at < ?', id, new Date().toISOString()).n;
    const moods = {};
    for (const rv of db.all(`SELECT rv.moods FROM reviews rv JOIN reads rd ON rd.book_id = rv.book_id AND rd.club_id = ?
                             JOIN club_members m ON m.user_id = rv.user_id AND m.club_id = ? WHERE rv.private = 0`, id, id)) {
      for (const mo of JSON.parse(rv.moods || '[]')) moods[mo] = (moods[mo] || 0) + 1;
    }
    return {
      booksRead: finished.length,
      pagesRead: finished.reduce((s, b) => s + (b.pages || 0), 0),
      finished: finished.map((f) => ({ ...f, rating: f.rating ? Math.round(f.rating * 10) / 10 : null })),
      voices, attendance, pastMeetings,
      moods: Object.entries(moods).sort((a, b) => b[1] - a[1]).slice(0, 12),
    };
  });

  // Your club's data belongs to your club. One click, everything, as JSON.
  r.get('/api/clubs/:id/export', (ctx) => {
    const id = Number(ctx.params.id);
    app.member(ctx, id);
    const club = db.get('SELECT id, name, description, guidelines, created_at FROM clubs WHERE id = ?', id);
    const data = {
      exportedAt: new Date().toISOString(), app: 'Scealta', version: app.version,
      club,
      members: db.all('SELECT u.username, u.display_name, m.role, m.joined_at FROM club_members m JOIN users u ON u.id = m.user_id WHERE m.club_id = ?', id),
      reads: db.all(`SELECT rd.id, rd.status, rd.start_date, rd.end_date, b.title, b.authors, b.isbn, b.pages FROM reads rd JOIN books b ON b.id = rd.book_id WHERE rd.club_id = ?`, id)
        .map((rd) => ({
          ...rd,
          sections: db.all('SELECT title, end_pct, due_date FROM sections WHERE read_id = ? ORDER BY ord', rd.id),
          quotes: db.all('SELECT q.text, q.page, q.note, u.display_name who, q.created_at FROM quotes q LEFT JOIN users u ON u.id = q.user_id WHERE q.read_id = ?', rd.id),
          questions: db.all('SELECT text, discussed FROM questions WHERE read_id = ?', rd.id),
        })),
      posts: db.all(`SELECT p.id, p.read_id, p.parent_id, p.at_pct, p.body, p.created_at, u.display_name who FROM posts p LEFT JOIN users u ON u.id = p.user_id WHERE p.club_id = ? ORDER BY p.id`, id),
      meetings: db.all('SELECT m.title, m.starts_at, m.location, m.notes, u.display_name host FROM meetings m LEFT JOIN users u ON u.id = m.host_id WHERE m.club_id = ?', id),
      polls: db.all('SELECT id, title, kind, method, status, created_at FROM polls WHERE club_id = ?', id)
        .map((p) => ({ ...p, options: db.all('SELECT label, pitch FROM poll_options WHERE poll_id = ?', p.id) })),
    };
    const fname = `${club.name.replace(/[^\w-]+/g, '-').toLowerCase()}-scealta-export.json`;
    send(ctx.res, 200, JSON.stringify(data, null, 2), { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${fname}"` });
  });
};
