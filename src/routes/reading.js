'use strict';
// Books, club reads, reading schedules, progress, spoiler-safe discussion, quotes and questions.
const { fail, readJson, str, int, num, isoDate } = require('../http');
const books = require('../books');
const bank = require('../questions-bank');

const EMOJI = ['❤️', '😂', '😮', '😢', '🔥', '👏', '🤔', '📚'];
const MOODS = ['adventurous', 'challenging', 'dark', 'emotional', 'funny', 'hopeful', 'informative', 'inspiring', 'lighthearted', 'mysterious', 'reflective', 'relaxing', 'sad', 'tense'];
const PACES = ['slow', 'medium', 'fast'];

module.exports = (r, app) => {
  const { db } = app;

  // ---------- Books ----------
  r.get('/api/books/search', async (ctx) => {
    const q = str(ctx.query.q, 200);
    if (q.length < 2) return { local: [], remote: [] };
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const local = db.all('SELECT * FROM books WHERE title LIKE ? OR authors LIKE ? OR isbn = ? LIMIT 8', like, like, q.replace(/-/g, '')).map(app.bookJson);
    let remote = [];
    let remoteError = null;
    try { remote = await books.searchOpenLibrary(q); } catch (e) { remoteError = 'The online book catalogue is not answering right now — you can still add the book by hand.'; }
    return { local, remote, remoteError };
  });

  r.post('/api/books', async (ctx) => {
    const b = await readJson(ctx.req);
    const book = {
      title: str(b.title, 300, { required: true, name: 'title' }),
      authors: str(b.authors, 300),
      isbn: str(b.isbn, 20).replace(/[^0-9Xx]/g, '') || null,
      olid: /^OL\w+$/.test(b.olid || '') ? b.olid : null,
      coverUrl: /^https:\/\/covers\.openlibrary\.org\//.test(b.coverUrl || '') ? b.coverUrl : null,
      pages: int(b.pages, { min: 1, max: 20000 }),
      year: int(b.year, { min: -3000, max: 3000 }),
      description: str(b.description, 4000),
    };
    if (!book.description && book.olid) book.description = await books.fetchDescription(book.olid);
    return { id: books.upsertBook(db, book) };
  });

  r.patch('/api/books/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    const bk = db.get('SELECT * FROM books WHERE id = ?', id);
    if (!bk) fail(404, 'Book not found.');
    const b = await readJson(ctx.req);
    db.run('UPDATE books SET title = ?, authors = ?, pages = ?, year = ?, description = ? WHERE id = ?',
      b.title !== undefined ? str(b.title, 300, { required: true, name: 'title' }) : bk.title,
      b.authors !== undefined ? str(b.authors, 300) : bk.authors,
      b.pages !== undefined ? int(b.pages, { min: 1, max: 20000 }) : bk.pages,
      b.year !== undefined ? int(b.year, { min: -3000, max: 3000 }) : bk.year,
      b.description !== undefined ? str(b.description, 4000) : bk.description, id);
  });

  r.get('/api/books/:id', (ctx) => {
    const id = Number(ctx.params.id);
    const bk = db.get('SELECT * FROM books WHERE id = ?', id);
    if (!bk) fail(404, 'Book not found.');
    // Reviews from people you share a club with (plus your own). Nothing leaves your Scealta.
    const reviews = db.all(`SELECT rv.*, u.display_name displayName, u.color, u.username FROM reviews rv JOIN users u ON u.id = rv.user_id
      WHERE rv.book_id = ? AND (rv.user_id = ? OR (rv.private = 0 AND rv.user_id IN (
        SELECT m2.user_id FROM club_members m1 JOIN club_members m2 ON m2.club_id = m1.club_id WHERE m1.user_id = ?)))
      ORDER BY rv.created_at DESC`, id, ctx.user.id, ctx.user.id);
    const moods = {}; const paces = {}; const warnings = {};
    let sum = 0; let n = 0;
    for (const rv of reviews) {
      if (rv.rating) { sum += rv.rating; n += 1; }
      for (const m of JSON.parse(rv.moods)) moods[m] = (moods[m] || 0) + 1;
      for (const w of JSON.parse(rv.warnings)) warnings[w] = (warnings[w] || 0) + 1;
      if (rv.pace) paces[rv.pace] = (paces[rv.pace] || 0) + 1;
    }
    const shelf = db.get('SELECT status, started_at startedAt, finished_at finishedAt FROM shelf WHERE user_id = ? AND book_id = ?', ctx.user.id, id);
    const clubReads = db.all(`SELECT rd.id, rd.status, c.id clubId, c.name clubName FROM reads rd JOIN clubs c ON c.id = rd.club_id
      JOIN club_members m ON m.club_id = c.id AND m.user_id = ? WHERE rd.book_id = ?`, ctx.user.id, id);
    return {
      book: app.bookJson(bk),
      rating: n ? Math.round((sum / n) * 100) / 100 : null, ratingCount: n,
      moods: Object.entries(moods).sort((a, b) => b[1] - a[1]),
      paces, warnings: Object.entries(warnings).sort((a, b) => b[1] - a[1]),
      reviews: reviews.map((rv) => ({
        userId: rv.user_id, displayName: rv.displayName, color: rv.color, rating: rv.rating, body: rv.body,
        moods: JSON.parse(rv.moods), pace: rv.pace, warnings: JSON.parse(rv.warnings), private: !!rv.private,
        createdAt: rv.created_at, mine: rv.user_id === ctx.user.id,
      })),
      shelf: shelf || null, clubReads,
      vocab: { moods: MOODS, paces: PACES },
    };
  });

  r.put('/api/books/:id/review', async (ctx) => {
    const id = Number(ctx.params.id);
    if (!db.get('SELECT 1 FROM books WHERE id = ?', id)) fail(404, 'Book not found.');
    const b = await readJson(ctx.req);
    const rating = b.rating == null || b.rating === '' ? null : Math.round(num(b.rating, { min: 0.5, max: 5 }) * 2) / 2;
    const moods = (Array.isArray(b.moods) ? b.moods : []).map((m) => String(m).toLowerCase().trim()).filter(Boolean).slice(0, 8);
    const warnings = (Array.isArray(b.warnings) ? b.warnings : []).map((w) => str(w, 60).toLowerCase()).filter(Boolean).slice(0, 20);
    const pace = PACES.includes(b.pace) ? b.pace : '';
    db.run(`INSERT INTO reviews (user_id, book_id, rating, body, moods, pace, warnings, private) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, book_id) DO UPDATE SET rating = excluded.rating, body = excluded.body, moods = excluded.moods,
            pace = excluded.pace, warnings = excluded.warnings, private = excluded.private, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    ctx.user.id, id, rating, str(b.body, 20000), JSON.stringify(moods), pace, JSON.stringify(warnings), b.private ? 1 : 0);
    for (const rd of db.all('SELECT club_id FROM reads WHERE book_id = ?', id)) app.emitClub(rd.club_id, 'reviews');
  });

  r.delete('/api/books/:id/review', (ctx) => {
    db.run('DELETE FROM reviews WHERE user_id = ? AND book_id = ?', ctx.user.id, Number(ctx.params.id));
  });

  // ---------- Club reads ----------
  function buildSections(b, start, end) {
    if (Array.isArray(b.sections) && b.sections.length) {
      return b.sections.slice(0, 60).map((s, i, all) => ({
        title: str(s.title, 120) || `Part ${i + 1}`,
        endPct: i === all.length - 1 ? 100 : num(s.endPct, { min: 0, max: 100, fallback: Math.round(((i + 1) / all.length) * 100) }),
        dueDate: s.dueDate ? isoDate(s.dueDate) : null,
      })).sort((a, c) => a.endPct - c.endPct);
    }
    const count = int(b.splitInto, { min: 1, max: 52, fallback: 1 });
    const out = [];
    const t0 = start ? new Date(start).getTime() : null;
    const t1 = end ? new Date(end).getTime() : null;
    for (let i = 1; i <= count; i++) {
      const pct = Math.round((i / count) * 1000) / 10;
      const pages = b.pages ? `pages ${Math.round(((i - 1) / count) * b.pages) + 1}–${Math.round((i / count) * b.pages)}` : '';
      out.push({
        title: count === 1 ? 'The whole book' : `Part ${i}${pages ? ` (${pages})` : ''}`,
        endPct: i === count ? 100 : pct,
        dueDate: t0 && t1 ? new Date(t0 + ((t1 - t0) * i) / count).toISOString() : null,
      });
    }
    return out;
  }

  r.post('/api/clubs/:id/reads', async (ctx) => {
    const clubId = Number(ctx.params.id);
    app.clubAdmin(ctx, clubId);
    const b = await readJson(ctx.req);
    const bookRow = db.get('SELECT * FROM books WHERE id = ?', int(b.bookId));
    if (!bookRow) fail(400, 'Pick a book first.');
    const status = ['current', 'upcoming', 'finished'].includes(b.status) ? b.status : 'upcoming';
    const start = isoDate(b.startDate);
    const end = isoDate(b.endDate);
    const readId = db.tx(() => {
      const id = Number(db.run('INSERT INTO reads (club_id, book_id, status, start_date, end_date) VALUES (?, ?, ?, ?, ?)', clubId, bookRow.id, status, start, end).lastInsertRowid);
      buildSections({ ...b, pages: bookRow.pages }, start, end).forEach((s, i) => {
        db.run('INSERT INTO sections (read_id, ord, title, end_pct, due_date) VALUES (?, ?, ?, ?, ?)', id, i, s.title, s.endPct, s.dueDate);
      });
      return id;
    });
    if (status !== 'finished') {
      app.notify.club({
        clubId, exceptUserId: ctx.user.id, email: true, webhook: true, link: `/club/${clubId}/read/${readId}`,
        text: status === 'current' ? `We're now reading “${bookRow.title}”${bookRow.authors ? ` by ${bookRow.authors}` : ''}! 📖` : `Coming up next: “${bookRow.title}”${bookRow.authors ? ` by ${bookRow.authors}` : ''}.`,
      });
    }
    app.emitClub(clubId, 'reads');
    return { id: readId };
  });

  r.patch('/api/reads/:id', async (ctx) => {
    const { read } = app.readFor(ctx, ctx.params.id);
    app.clubAdmin(ctx, read.club_id);
    const b = await readJson(ctx.req);
    const status = ['current', 'upcoming', 'finished'].includes(b.status) ? b.status : read.status;
    db.tx(() => {
      db.run('UPDATE reads SET status = ?, start_date = ?, end_date = ? WHERE id = ?', status,
        b.startDate !== undefined ? isoDate(b.startDate) : read.start_date,
        b.endDate !== undefined ? isoDate(b.endDate) : (status === 'finished' && !read.end_date ? new Date().toISOString() : read.end_date), read.id);
      if (Array.isArray(b.sections)) {
        const existing = db.all('SELECT id FROM sections WHERE read_id = ? ORDER BY ord', read.id);
        const next = buildSections(b, null, null);
        next.forEach((s, i) => {
          if (existing[i]) db.run('UPDATE sections SET ord = ?, title = ?, end_pct = ?, due_date = ? WHERE id = ?', i, s.title, s.endPct, s.dueDate, existing[i].id);
          else db.run('INSERT INTO sections (read_id, ord, title, end_pct, due_date) VALUES (?, ?, ?, ?, ?)', read.id, i, s.title, s.endPct, s.dueDate);
        });
        for (const ex of existing.slice(next.length)) db.run('DELETE FROM sections WHERE id = ?', ex.id);
        // Keep posts' spoiler position in step with their section.
        db.run('UPDATE posts SET at_pct = (SELECT end_pct FROM sections WHERE id = posts.section_id) WHERE read_id = ? AND section_id IS NOT NULL', read.id);
      }
    });
    if (status === 'current' && read.status !== 'current') {
      const bk = db.get('SELECT title FROM books WHERE id = ?', read.book_id);
      app.notify.club({ clubId: read.club_id, exceptUserId: ctx.user.id, email: true, webhook: true, link: `/club/${read.club_id}/read/${read.id}`, text: `We're now reading “${bk.title}”! 📖` });
    }
    app.emitClub(read.club_id, 'reads');
  });

  r.delete('/api/reads/:id', (ctx) => {
    const { read } = app.readFor(ctx, ctx.params.id);
    app.clubAdmin(ctx, read.club_id);
    db.run('DELETE FROM reads WHERE id = ?', read.id);
    app.emitClub(read.club_id, 'reads');
  });

  r.get('/api/reads/:id', (ctx) => {
    const { read, membership } = app.readFor(ctx, ctx.params.id);
    const summary = app.readSummary(read, ctx.user.id);
    const members = db.all(`SELECT u.id, u.display_name displayName, u.color, p.pct, p.page, p.updated_at updatedAt
      FROM club_members m JOIN users u ON u.id = m.user_id LEFT JOIN progress p ON p.read_id = ? AND p.user_id = u.id
      WHERE m.club_id = ? ORDER BY COALESCE(p.pct, 0) DESC, u.display_name`, read.id, read.club_id);
    const club = db.get('SELECT id, name, color FROM clubs WHERE id = ?', read.club_id);
    const counts = db.all('SELECT section_id sid, COUNT(*) n FROM posts WHERE read_id = ? GROUP BY section_id', read.id);
    return {
      ...summary, club, isOrganiser: ['owner', 'admin'].includes(membership.role),
      members: members.map((m) => ({ ...m, pct: m.pct || 0 })),
      postCounts: Object.fromEntries(counts.map((c) => [c.sid ?? 'general', c.n])),
      myReview: db.get('SELECT rating, body FROM reviews WHERE user_id = ? AND book_id = ?', ctx.user.id, read.book_id) || null,
      emoji: EMOJI,
    };
  });

  r.post('/api/reads/:id/progress', async (ctx) => {
    const { read } = app.readFor(ctx, ctx.params.id);
    const b = await readJson(ctx.req);
    const bk = db.get('SELECT pages, title FROM books WHERE id = ?', read.book_id);
    let page = int(b.page, { min: 0, max: 20000 });
    let pct = num(b.pct, { min: 0, max: 100 });
    if (page != null && bk.pages) pct = Math.min(100, Math.round((page / bk.pages) * 1000) / 10);
    if (b.finished) pct = 100;
    if (pct == null) fail(400, 'Tell us how far you are (a page or a percent).');
    if (pct >= 100 && bk.pages) page = bk.pages;
    const before = app.myPct(read.id, ctx.user.id);
    db.run(`INSERT INTO progress (read_id, user_id, pct, page, updated_at) VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
            ON CONFLICT(read_id, user_id) DO UPDATE SET pct = excluded.pct, page = excluded.page, updated_at = excluded.updated_at`,
    read.id, ctx.user.id, pct, page);
    // Keep the personal shelf in step with club reading.
    const today = new Date().toISOString().slice(0, 10);
    if (pct >= 100) {
      db.run(`INSERT INTO shelf (user_id, book_id, status, started_at, finished_at, source) VALUES (?, ?, 'read', ?, ?, 'club')
              ON CONFLICT(user_id, book_id) DO UPDATE SET status = 'read', finished_at = COALESCE(shelf.finished_at, excluded.finished_at)`,
      ctx.user.id, read.book_id, today, today);
    } else if (pct > 0) {
      db.run(`INSERT INTO shelf (user_id, book_id, status, started_at, source) VALUES (?, ?, 'reading', ?, 'club')
              ON CONFLICT(user_id, book_id) DO UPDATE SET status = CASE WHEN shelf.status = 'want' THEN 'reading' ELSE shelf.status END,
              started_at = COALESCE(shelf.started_at, excluded.started_at)`, ctx.user.id, read.book_id, today);
    }
    app.emitClub(read.club_id, `progress:${read.id}`);
    return { pct, page, justFinished: pct >= 100 && before < 100 };
  });

  // ---------- Discussion ----------
  // Spoiler protection is enforced on the server: a post past your place in the book is never sent to you,
  // unless you deliberately ask to see everything.
  function postsFor(ctx, where, params, myPct, reveal) {
    const rows = db.all(`SELECT p.*, u.display_name displayName, u.color, u.username FROM posts p LEFT JOIN users u ON u.id = p.user_id
                         WHERE ${where} ORDER BY p.pinned DESC, p.id`, ...params);
    const ids = rows.map((p) => p.id);
    const reactions = ids.length ? db.all(`SELECT post_id, emoji, user_id FROM reactions WHERE post_id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
    return rows.map((p) => {
      const locked = !reveal && p.user_id !== ctx.user.id && p.at_pct > myPct;
      const rx = {};
      for (const x of reactions) if (x.post_id === p.id) (rx[x.emoji] ||= []).push(x.user_id);
      return {
        id: p.id, parentId: p.parent_id, sectionId: p.section_id, atPct: p.at_pct, pinned: !!p.pinned,
        user: p.user_id ? { id: p.user_id, displayName: p.displayName, color: p.color } : { id: null, displayName: 'Former member', color: '#888' },
        body: locked ? null : p.body, locked,
        createdAt: p.created_at, editedAt: p.edited_at, mine: p.user_id === ctx.user.id,
        reactions: locked ? {} : rx,
      };
    });
  }

  r.get('/api/reads/:id/posts', (ctx) => {
    const { read } = app.readFor(ctx, ctx.params.id);
    const myPct = app.myPct(read.id, ctx.user.id);
    return { myPct, posts: postsFor(ctx, 'p.read_id = ?', [read.id], myPct, ctx.query.reveal === '1') };
  });

  r.get('/api/clubs/:id/posts', (ctx) => {
    const clubId = Number(ctx.params.id);
    app.member(ctx, clubId);
    const rows = postsFor(ctx, 'p.club_id = ? AND p.read_id IS NULL AND p.id IN (SELECT id FROM posts WHERE club_id = ? AND read_id IS NULL ORDER BY id DESC LIMIT 300)',
      [clubId, clubId], 100, true);
    return { posts: rows };
  });

  async function createPost(ctx, { clubId, read }) {
    const b = await readJson(ctx.req, 256 * 1024);
    const body = str(b.body, 20000, { required: true, name: 'message' });
    let sectionId = null;
    let atPct = 0;
    let parentId = null;
    if (b.parentId) {
      const parent = db.get('SELECT * FROM posts WHERE id = ? AND club_id = ?', int(b.parentId), clubId);
      if (!parent) fail(400, 'The message you are replying to was removed.');
      parentId = parent.id; sectionId = parent.section_id; atPct = parent.at_pct;
    } else if (read) {
      if (b.sectionId) {
        const s = db.get('SELECT * FROM sections WHERE id = ? AND read_id = ?', int(b.sectionId), read.id);
        if (!s) fail(400, 'That part of the schedule no longer exists.');
        sectionId = s.id; atPct = s.end_pct;
      }
      if (b.atPage != null && b.atPage !== '') {
        const bk = db.get('SELECT pages FROM books WHERE id = ?', read.book_id);
        if (bk.pages) atPct = Math.max(atPct, Math.min(100, (int(b.atPage, { min: 0 }) / bk.pages) * 100));
      }
      if (b.atPct != null && b.atPct !== '') atPct = Math.max(atPct, num(b.atPct, { min: 0, max: 100, fallback: 0 }));
    }
    const id = Number(db.run('INSERT INTO posts (club_id, read_id, section_id, parent_id, user_id, at_pct, body) VALUES (?, ?, ?, ?, ?, ?, ?)',
      clubId, read ? read.id : null, sectionId, parentId, ctx.user.id, atPct, body).lastInsertRowid);
    if (parentId) {
      const parent = db.get('SELECT user_id FROM posts WHERE id = ?', parentId);
      if (parent.user_id && parent.user_id !== ctx.user.id) {
        app.notify.user(parent.user_id, `${ctx.user.display_name} replied to you`, read ? `/club/${clubId}/read/${read.id}` : `/club/${clubId}/chat`, clubId);
      }
    }
    // @mentions
    for (const m of body.matchAll(/@([a-zA-Z0-9_.-]{2,32})/g)) {
      const u = db.get('SELECT u.id FROM users u JOIN club_members cm ON cm.user_id = u.id AND cm.club_id = ? WHERE u.username = ?', clubId, m[1]);
      if (u && u.id !== ctx.user.id) app.notify.user(u.id, `${ctx.user.display_name} mentioned you`, read ? `/club/${clubId}/read/${read.id}` : `/club/${clubId}/chat`, clubId);
    }
    app.emitClub(clubId, read ? `posts:${read.id}` : 'chat');
    return { id };
  }

  r.post('/api/reads/:id/posts', (ctx) => {
    const { read } = app.readFor(ctx, ctx.params.id);
    return createPost(ctx, { clubId: read.club_id, read });
  });
  r.post('/api/clubs/:id/posts', (ctx) => {
    const clubId = Number(ctx.params.id);
    app.member(ctx, clubId);
    return createPost(ctx, { clubId, read: null });
  });

  function postGuard(ctx) {
    const p = db.get('SELECT * FROM posts WHERE id = ?', Number(ctx.params.id));
    if (!p) fail(404, 'That message was removed.');
    const m = app.member(ctx, p.club_id);
    return { p, isOrganiser: ['owner', 'admin'].includes(m.role) };
  }

  r.patch('/api/posts/:id', async (ctx) => {
    const { p, isOrganiser } = postGuard(ctx);
    const b = await readJson(ctx.req, 256 * 1024);
    if (b.pinned !== undefined) {
      if (!isOrganiser) fail(403, 'Only organisers can pin messages.');
      db.run('UPDATE posts SET pinned = ? WHERE id = ?', b.pinned ? 1 : 0, p.id);
    }
    if (b.body !== undefined) {
      if (p.user_id !== ctx.user.id) fail(403, 'You can only edit your own messages.');
      db.run("UPDATE posts SET body = ?, edited_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", str(b.body, 20000, { required: true, name: 'message' }), p.id);
    }
    app.emitClub(p.club_id, p.read_id ? `posts:${p.read_id}` : 'chat');
  });

  r.delete('/api/posts/:id', (ctx) => {
    const { p, isOrganiser } = postGuard(ctx);
    if (p.user_id !== ctx.user.id && !isOrganiser) fail(403, 'You can only delete your own messages.');
    db.run('DELETE FROM posts WHERE id = ?', p.id);
    app.emitClub(p.club_id, p.read_id ? `posts:${p.read_id}` : 'chat');
  });

  r.post('/api/posts/:id/react', async (ctx) => {
    const { p } = postGuard(ctx);
    const b = await readJson(ctx.req);
    if (!EMOJI.includes(b.emoji)) fail(400, 'Unknown reaction.');
    const has = db.get('SELECT 1 FROM reactions WHERE post_id = ? AND user_id = ? AND emoji = ?', p.id, ctx.user.id, b.emoji);
    if (has) db.run('DELETE FROM reactions WHERE post_id = ? AND user_id = ? AND emoji = ?', p.id, ctx.user.id, b.emoji);
    else db.run('INSERT INTO reactions (post_id, user_id, emoji) VALUES (?, ?, ?)', p.id, ctx.user.id, b.emoji);
    app.emitClub(p.club_id, p.read_id ? `posts:${p.read_id}` : 'chat');
  });

  // ---------- Quotes ----------
  r.get('/api/reads/:id/quotes', (ctx) => {
    const { read } = app.readFor(ctx, ctx.params.id);
    const myPct = app.myPct(read.id, ctx.user.id);
    const reveal = ctx.query.reveal === '1';
    return db.all(`SELECT q.*, u.display_name displayName, u.color FROM quotes q LEFT JOIN users u ON u.id = q.user_id WHERE q.read_id = ? ORDER BY q.at_pct, q.id`, read.id)
      .map((q) => {
        const locked = !reveal && q.user_id !== ctx.user.id && q.at_pct > myPct;
        return { id: q.id, text: locked ? null : q.text, note: locked ? null : q.note, page: q.page, atPct: q.at_pct, locked,
          user: { id: q.user_id, displayName: q.displayName || 'Former member', color: q.color || '#888' }, mine: q.user_id === ctx.user.id, createdAt: q.created_at };
      });
  });

  r.post('/api/reads/:id/quotes', async (ctx) => {
    const { read } = app.readFor(ctx, ctx.params.id);
    const b = await readJson(ctx.req);
    const bk = db.get('SELECT pages FROM books WHERE id = ?', read.book_id);
    const page = int(b.page, { min: 0, max: 20000 });
    const atPct = page != null && bk.pages ? Math.min(100, (page / bk.pages) * 100) : app.myPct(read.id, ctx.user.id);
    db.run('INSERT INTO quotes (read_id, user_id, text, page, at_pct, note) VALUES (?, ?, ?, ?, ?, ?)', read.id, ctx.user.id,
      str(b.text, 5000, { required: true, name: 'quote' }), page, atPct, str(b.note, 2000));
    app.emitClub(read.club_id, `quotes:${read.id}`);
  });

  r.delete('/api/quotes/:id', (ctx) => {
    const q = db.get('SELECT q.*, rd.club_id FROM quotes q JOIN reads rd ON rd.id = q.read_id WHERE q.id = ?', Number(ctx.params.id));
    if (!q) fail(404, 'Quote not found.');
    const m = app.member(ctx, q.club_id);
    if (q.user_id !== ctx.user.id && !['owner', 'admin'].includes(m.role)) fail(403, 'You can only remove your own quotes.');
    db.run('DELETE FROM quotes WHERE id = ?', q.id);
    app.emitClub(q.club_id, `quotes:${q.read_id}`);
  });

  // ---------- Discussion questions (for the meeting) ----------
  r.get('/api/question-bank', () => bank);

  r.get('/api/reads/:id/questions', (ctx) => {
    const { read } = app.readFor(ctx, ctx.params.id);
    return db.all(`SELECT q.id, q.text, q.discussed, q.at_pct atPct, u.display_name displayName, q.user_id userId FROM questions q LEFT JOIN users u ON u.id = q.user_id
                   WHERE q.read_id = ? ORDER BY q.discussed, q.id`, read.id).map((q) => ({ ...q, discussed: !!q.discussed, mine: q.userId === ctx.user.id }));
  });

  r.post('/api/reads/:id/questions', async (ctx) => {
    const { read } = app.readFor(ctx, ctx.params.id);
    const b = await readJson(ctx.req);
    const texts = (Array.isArray(b.texts) ? b.texts : [b.text]).map((t) => str(t, 1000)).filter(Boolean).slice(0, 30);
    if (!texts.length) fail(400, 'Write a question first.');
    for (const t of texts) db.run('INSERT INTO questions (read_id, user_id, text) VALUES (?, ?, ?)', read.id, ctx.user.id, t);
    app.emitClub(read.club_id, `questions:${read.id}`);
  });

  r.patch('/api/questions/:id', async (ctx) => {
    const q = db.get('SELECT q.*, rd.club_id FROM questions q JOIN reads rd ON rd.id = q.read_id WHERE q.id = ?', Number(ctx.params.id));
    if (!q) fail(404, 'Question not found.');
    app.member(ctx, q.club_id);
    const b = await readJson(ctx.req);
    db.run('UPDATE questions SET discussed = ? WHERE id = ?', b.discussed ? 1 : 0, q.id);
    app.emitClub(q.club_id, `questions:${q.read_id}`);
  });

  r.delete('/api/questions/:id', (ctx) => {
    const q = db.get('SELECT q.*, rd.club_id FROM questions q JOIN reads rd ON rd.id = q.read_id WHERE q.id = ?', Number(ctx.params.id));
    if (!q) fail(404, 'Question not found.');
    const m = app.member(ctx, q.club_id);
    if (q.user_id !== ctx.user.id && !['owner', 'admin'].includes(m.role)) fail(403, 'You can only remove your own questions.');
    db.run('DELETE FROM questions WHERE id = ?', q.id);
    app.emitClub(q.club_id, `questions:${q.read_id}`);
  });
};
