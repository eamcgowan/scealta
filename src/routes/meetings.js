'use strict';
// Meetings: when, where, who's hosting, who's coming, what they're bringing.
const { fail, readJson, send, str, int, isoDate, url } = require('../http');
const ics = require('../ics');

module.exports = (r, app) => {
  const { db } = app;

  function meetingJson(m, userId) {
    const rsvps = db.all(`SELECT r.user_id userId, r.status, r.bringing, r.attended, u.display_name displayName, u.color
                          FROM rsvps r JOIN users u ON u.id = r.user_id WHERE r.meeting_id = ? ORDER BY r.responded_at`, m.id);
    const host = m.host_id ? db.get('SELECT id, display_name displayName, color FROM users WHERE id = ?', m.host_id) : null;
    const read = m.read_id ? db.get('SELECT rd.id, b.title, b.id bookId FROM reads rd JOIN books b ON b.id = rd.book_id WHERE rd.id = ?', m.read_id) : null;
    return {
      id: m.id, clubId: m.club_id, title: m.title, startsAt: m.starts_at, durationMin: m.duration_min,
      location: m.location, videoUrl: m.video_url, notes: m.notes, capacity: m.capacity,
      host, read, rsvps, myRsvp: rsvps.find((x) => x.userId === userId) || null,
      counts: { yes: rsvps.filter((x) => x.status === 'yes').length, maybe: rsvps.filter((x) => x.status === 'maybe').length, waitlist: rsvps.filter((x) => x.status === 'waitlist').length },
    };
  }

  r.get('/api/clubs/:id/meetings', (ctx) => {
    const clubId = Number(ctx.params.id);
    app.member(ctx, clubId);
    const cutoff = new Date(Date.now() - 6 * 3600e3).toISOString();
    return {
      upcoming: db.all('SELECT * FROM meetings WHERE club_id = ? AND starts_at >= ? ORDER BY starts_at', clubId, cutoff).map((m) => meetingJson(m, ctx.user.id)),
      past: db.all('SELECT * FROM meetings WHERE club_id = ? AND starts_at < ? ORDER BY starts_at DESC LIMIT 50', clubId, cutoff).map((m) => meetingJson(m, ctx.user.id)),
    };
  });

  function fields(b, existing = {}) {
    return {
      title: b.title !== undefined ? str(b.title, 150, { required: true, name: 'meeting title' }) : existing.title,
      startsAt: b.startsAt !== undefined ? isoDate(b.startsAt) : existing.starts_at,
      durationMin: b.durationMin !== undefined ? int(b.durationMin, { min: 10, max: 24 * 60, fallback: 90 }) : existing.duration_min ?? 90,
      location: b.location !== undefined ? str(b.location, 300) : existing.location ?? '',
      videoUrl: b.videoUrl !== undefined ? url(b.videoUrl) : existing.video_url ?? '',
      notes: b.notes !== undefined ? str(b.notes, 5000) : existing.notes ?? '',
      capacity: b.capacity !== undefined ? int(b.capacity, { min: 0, max: 10000, fallback: 0 }) : existing.capacity ?? 0,
      hostId: b.hostId !== undefined ? int(b.hostId) : existing.host_id ?? null,
      readId: b.readId !== undefined ? int(b.readId) : existing.read_id ?? null,
    };
  }

  function checkRefs(clubId, f) {
    if (!f.startsAt) fail(400, 'Pick a date and time.');
    if (f.hostId && !db.get('SELECT 1 FROM club_members WHERE club_id = ? AND user_id = ?', clubId, f.hostId)) fail(400, 'The host must be a club member.');
    if (f.readId && !db.get('SELECT 1 FROM reads WHERE id = ? AND club_id = ?', f.readId, clubId)) fail(400, 'That book is not on this club’s list.');
  }

  const when = (iso) => new Date(iso).toLocaleString('en', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: process.env.TZ || undefined });

  r.post('/api/clubs/:id/meetings', async (ctx) => {
    const clubId = Number(ctx.params.id);
    app.clubAdmin(ctx, clubId);
    const b = await readJson(ctx.req);
    const repeat = int(b.repeatMonthly, { min: 0, max: 12, fallback: 0 });
    const f = fields(b);
    checkRefs(clubId, f);
    const ids = db.tx(() => {
      const out = [];
      for (let i = 0; i <= repeat; i++) {
        const d = new Date(f.startsAt);
        if (i) d.setMonth(d.getMonth() + i);
        out.push(Number(db.run(`INSERT INTO meetings (club_id, read_id, title, starts_at, duration_min, location, video_url, host_id, notes, capacity)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, clubId, i ? null : f.readId, f.title, d.toISOString(), f.durationMin, f.location, f.videoUrl, i ? null : f.hostId, i ? '' : f.notes, f.capacity).lastInsertRowid));
      }
      return out;
    });
    app.notify.club({ clubId, exceptUserId: ctx.user.id, email: true, webhook: true, link: `/club/${clubId}/meetings`,
      text: `New meeting: ${f.title} — ${when(f.startsAt)}${f.location ? ` at ${f.location}` : ''}${repeat ? ` (and ${repeat} more monthly)` : ''}. Are you coming?` });
    app.emitClub(clubId, 'meetings');
    return { id: ids[0], ids };
  });

  function meetingGuard(ctx) {
    const m = db.get('SELECT * FROM meetings WHERE id = ?', Number(ctx.params.id));
    if (!m) fail(404, 'That meeting was cancelled or removed.');
    const membership = app.member(ctx, m.club_id);
    return { m, membership, isOrganiser: ['owner', 'admin'].includes(membership.role) };
  }

  r.patch('/api/meetings/:id', async (ctx) => {
    const { m, isOrganiser } = meetingGuard(ctx);
    if (!isOrganiser && m.host_id !== ctx.user.id) fail(403, 'Only organisers or the host can change the meeting.');
    const b = await readJson(ctx.req);
    const f = fields(b, m);
    checkRefs(m.club_id, f);
    db.run(`UPDATE meetings SET title = ?, starts_at = ?, duration_min = ?, location = ?, video_url = ?, notes = ?, capacity = ?, host_id = ?, read_id = ?,
            reminder_sent = CASE WHEN ? != starts_at THEN 0 ELSE reminder_sent END WHERE id = ?`,
    f.title, f.startsAt, f.durationMin, f.location, f.videoUrl, f.notes, f.capacity, f.hostId, f.readId, f.startsAt, m.id);
    if (f.startsAt !== m.starts_at || f.location !== m.location) {
      app.notify.club({ clubId: m.club_id, exceptUserId: ctx.user.id, email: true, webhook: true, link: `/club/${m.club_id}/meetings`,
        text: `Meeting changed: ${f.title} is now ${when(f.startsAt)}${f.location ? ` at ${f.location}` : ''}.` });
    }
    app.emitClub(m.club_id, 'meetings');
  });

  r.delete('/api/meetings/:id', (ctx) => {
    const { m, isOrganiser } = meetingGuard(ctx);
    if (!isOrganiser) fail(403, 'Only organisers can cancel meetings.');
    db.run('DELETE FROM meetings WHERE id = ?', m.id);
    if (m.starts_at > new Date().toISOString()) {
      app.notify.club({ clubId: m.club_id, exceptUserId: ctx.user.id, email: true, webhook: true, link: `/club/${m.club_id}/meetings`, text: `Cancelled: ${m.title} on ${when(m.starts_at)}.` });
    }
    app.emitClub(m.club_id, 'meetings');
  });

  r.post('/api/meetings/:id/rsvp', async (ctx) => {
    const { m } = meetingGuard(ctx);
    const b = await readJson(ctx.req);
    if (!['yes', 'maybe', 'no'].includes(b.status)) fail(400, 'Pick yes, maybe or no.');
    const bringing = str(b.bringing, 200);
    db.tx(() => {
      const prev = db.get('SELECT * FROM rsvps WHERE meeting_id = ? AND user_id = ?', m.id, ctx.user.id);
      let status = b.status;
      if (status === 'yes' && m.capacity && prev?.status !== 'yes') {
        const yes = db.get("SELECT COUNT(*) n FROM rsvps WHERE meeting_id = ? AND status = 'yes'", m.id).n;
        if (yes >= m.capacity) status = 'waitlist';
      }
      db.run(`INSERT INTO rsvps (meeting_id, user_id, status, bringing) VALUES (?, ?, ?, ?)
              ON CONFLICT(meeting_id, user_id) DO UPDATE SET status = excluded.status, bringing = excluded.bringing,
              responded_at = CASE WHEN rsvps.status != excluded.status THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE rsvps.responded_at END`,
      m.id, ctx.user.id, status, bringing);
      // A seat opened up: move the first person on the waitlist in.
      if (prev?.status === 'yes' && status !== 'yes' && m.capacity) {
        const next = db.get("SELECT user_id FROM rsvps WHERE meeting_id = ? AND status = 'waitlist' ORDER BY responded_at LIMIT 1", m.id);
        if (next) {
          db.run("UPDATE rsvps SET status = 'yes' WHERE meeting_id = ? AND user_id = ?", m.id, next.user_id);
          app.notify.user(next.user_id, `A spot opened up — you're now going to “${m.title}”! 🎉`, `/club/${m.club_id}/meetings`, m.club_id);
        }
      }
    });
    app.emitClub(m.club_id, 'meetings');
    return meetingJson(db.get('SELECT * FROM meetings WHERE id = ?', m.id), ctx.user.id);
  });

  r.post('/api/meetings/:id/attendance', async (ctx) => {
    const { m, isOrganiser } = meetingGuard(ctx);
    if (!isOrganiser && m.host_id !== ctx.user.id) fail(403, 'Only organisers or the host can take attendance.');
    const b = await readJson(ctx.req);
    const present = new Set((b.present || []).map(Number));
    const members = db.all('SELECT user_id FROM club_members WHERE club_id = ?', m.club_id);
    db.tx(() => {
      for (const { user_id: uid } of members) {
        db.run(`INSERT INTO rsvps (meeting_id, user_id, status, attended) VALUES (?, ?, ?, ?)
                ON CONFLICT(meeting_id, user_id) DO UPDATE SET attended = excluded.attended`, m.id, uid, present.has(uid) ? 'yes' : 'no', present.has(uid) ? 1 : 0);
      }
    });
    app.emitClub(m.club_id, 'meetings');
  });

  r.get('/api/meetings/:id/ics', (ctx) => {
    const { m } = meetingGuard(ctx);
    const club = db.get('SELECT name FROM clubs WHERE id = ?', m.club_id);
    const book = m.read_id ? db.get('SELECT b.title FROM reads rd JOIN books b ON b.id = rd.book_id WHERE rd.id = ?', m.read_id) : null;
    send(ctx.res, 200, ics.calendar(club.name, [{ ...m, club_name: club.name, book_title: book?.title }], app.baseUrl(ctx)),
      { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="meeting-${m.id}.ics"` });
  });
};
