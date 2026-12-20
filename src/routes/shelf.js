'use strict';
// Your own shelf, reading goal and stats — plus bringing your history in and taking it out.
const { fail, readBody, readJson, send, str } = require('../http');
const books = require('../books');
const importers = require('../importers');

module.exports = (r, app) => {
  const { db } = app;

  r.get('/api/shelf', (ctx) => {
    const rows = db.all(`SELECT s.status, s.started_at startedAt, s.finished_at finishedAt, s.added_at addedAt, b.*, rv.rating
      FROM shelf s JOIN books b ON b.id = s.book_id LEFT JOIN reviews rv ON rv.user_id = s.user_id AND rv.book_id = s.book_id
      WHERE s.user_id = ? ORDER BY COALESCE(s.finished_at, s.started_at, s.added_at) DESC`, ctx.user.id);
    return rows.map((x) => ({ ...app.bookJson(x), status: x.status, startedAt: x.startedAt, finishedAt: x.finishedAt, addedAt: x.addedAt, rating: x.rating }));
  });

  r.put('/api/shelf/:bookId', async (ctx) => {
    const bookId = Number(ctx.params.bookId);
    if (!db.get('SELECT 1 FROM books WHERE id = ?', bookId)) fail(404, 'Book not found.');
    const b = await readJson(ctx.req);
    if (!['want', 'reading', 'read', 'dnf'].includes(b.status)) fail(400, 'Unknown shelf.');
    const today = new Date().toISOString().slice(0, 10);
    const day = (v) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
    db.run(`INSERT INTO shelf (user_id, book_id, status, started_at, finished_at) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id, book_id) DO UPDATE SET status = excluded.status,
              started_at = COALESCE(excluded.started_at, shelf.started_at),
              finished_at = CASE WHEN excluded.status = 'read' THEN COALESCE(excluded.finished_at, shelf.finished_at) ELSE excluded.finished_at END`,
    ctx.user.id, bookId, b.status,
    day(b.startedAt) || (b.status === 'reading' ? today : null),
    day(b.finishedAt) || (b.status === 'read' ? today : null));
  });

  r.delete('/api/shelf/:bookId', (ctx) => { db.run('DELETE FROM shelf WHERE user_id = ? AND book_id = ?', ctx.user.id, Number(ctx.params.bookId)); });

  r.get('/api/stats', (ctx) => {
    const uid = ctx.user.id;
    const read = db.all(`SELECT s.finished_at, b.pages, b.authors, rv.rating, rv.moods, rv.pace FROM shelf s JOIN books b ON b.id = s.book_id
      LEFT JOIN reviews rv ON rv.user_id = s.user_id AND rv.book_id = s.book_id WHERE s.user_id = ? AND s.status = 'read'`, uid);
    const byYear = {}; const ratings = {}; const moods = {}; const paces = {}; const authors = {};
    let pagesThisYear = 0;
    const year = String(new Date().getFullYear());
    for (const x of read) {
      const y = x.finished_at ? x.finished_at.slice(0, 4) : 'Undated';
      byYear[y] = (byYear[y] || 0) + 1;
      if (y === year) pagesThisYear += x.pages || 0;
      if (x.rating) ratings[x.rating] = (ratings[x.rating] || 0) + 1;
      for (const m of JSON.parse(x.moods || '[]')) moods[m] = (moods[m] || 0) + 1;
      if (x.pace) paces[x.pace] = (paces[x.pace] || 0) + 1;
      for (const a of String(x.authors || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 1)) authors[a] = (authors[a] || 0) + 1;
    }
    const byMonth = Array(12).fill(0);
    for (const x of read) if (x.finished_at?.startsWith(year)) byMonth[Number(x.finished_at.slice(5, 7)) - 1] += 1;
    const rated = read.filter((x) => x.rating);
    return {
      totalRead: read.length, year: Number(year), readThisYear: byYear[year] || 0, goal: ctx.user.reading_goal, pagesThisYear,
      byYear: Object.entries(byYear).sort(), byMonth,
      ratings, avgRating: rated.length ? Math.round((rated.reduce((s, x) => s + x.rating, 0) / rated.length) * 100) / 100 : null,
      moods: Object.entries(moods).sort((a, b) => b[1] - a[1]).slice(0, 10), paces,
      topAuthors: Object.entries(authors).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 8),
    };
  });

  // Import from Goodreads / StoryGraph / Hardcover / any CSV with a Title column.
  r.post('/api/import', async (ctx) => {
    const text = await readBody(ctx.req, 25 * 1024 * 1024);
    const { format, entries } = importers.normalise(text);
    if (format === 'unknown' || format === 'empty') fail(400, 'We could not read that file. It should be a .csv export from Goodreads, StoryGraph or Hardcover (or any CSV with a "Title" column).');
    let added = 0; let updated = 0; let reviews = 0;
    db.tx(() => {
      for (const e of entries) {
        const bookId = books.upsertBook(db, { title: str(e.title, 300), authors: str(e.authors, 300), isbn: e.isbn, pages: e.pages, year: e.year });
        const exists = db.get('SELECT 1 FROM shelf WHERE user_id = ? AND book_id = ?', ctx.user.id, bookId);
        db.run(`INSERT INTO shelf (user_id, book_id, status, finished_at, added_at, source) VALUES (?, ?, ?, ?, COALESCE(?, strftime('%Y-%m-%dT%H:%M:%fZ','now')), ?)
                ON CONFLICT(user_id, book_id) DO UPDATE SET status = excluded.status, finished_at = COALESCE(excluded.finished_at, shelf.finished_at)`,
        ctx.user.id, bookId, e.status, e.status === 'read' ? e.finishedAt : null, e.addedAt, format);
        if (exists) updated += 1; else added += 1;
        if (e.rating || e.review || e.moods.length || e.warnings.length) {
          db.run(`INSERT INTO reviews (user_id, book_id, rating, body, moods, pace, warnings) VALUES (?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT(user_id, book_id) DO NOTHING`, ctx.user.id, bookId, e.rating, str(e.review, 20000), JSON.stringify(e.moods.slice(0, 8)),
          ['slow', 'medium', 'fast'].includes(e.pace) ? e.pace : '', JSON.stringify(e.warnings.slice(0, 20)));
          reviews += 1;
        }
      }
    });
    return { format, total: entries.length, added, updated, reviews };
  });

  // Leaving is as easy as arriving: everything about you, JSON or Goodreads-style CSV.
  r.get('/api/export', (ctx) => {
    const uid = ctx.user.id;
    const shelf = db.all(`SELECT b.title, b.authors, b.isbn, b.pages, b.year, s.status, s.started_at, s.finished_at, s.added_at,
        rv.rating, rv.body review, rv.moods, rv.pace, rv.warnings
      FROM shelf s JOIN books b ON b.id = s.book_id LEFT JOIN reviews rv ON rv.user_id = s.user_id AND rv.book_id = s.book_id WHERE s.user_id = ?`, uid);
    if (ctx.query.format === 'csv') {
      const statusMap = { want: 'to-read', reading: 'currently-reading', read: 'read', dnf: 'did-not-finish' };
      const csv = importers.toCsv(shelf.map((x) => ({
        Title: x.title, Author: x.authors.split(',')[0] || '', 'Additional Authors': x.authors.split(',').slice(1).join(',').trim(),
        ISBN13: x.isbn || '', 'My Rating': x.rating ? Math.round(x.rating) : 0, 'Number of Pages': x.pages || '', 'Year Published': x.year || '',
        'Date Read': x.finished_at ? x.finished_at.slice(0, 10).replace(/-/g, '/') : '', 'Date Added': x.added_at ? x.added_at.slice(0, 10).replace(/-/g, '/') : '',
        'Exclusive Shelf': statusMap[x.status], 'My Review': x.review || '',
      })));
      return send(ctx.res, 200, csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="scealta-shelf.csv"' });
    }
    const data = {
      exportedAt: new Date().toISOString(), app: 'Scealta', version: app.version,
      profile: db.get('SELECT username, display_name, email, bio, reading_goal, created_at FROM users WHERE id = ?', uid),
      shelf: shelf.map((x) => ({ ...x, moods: JSON.parse(x.moods || '[]'), warnings: JSON.parse(x.warnings || '[]') })),
      posts: db.all('SELECT p.body, p.created_at, c.name club FROM posts p JOIN clubs c ON c.id = p.club_id WHERE p.user_id = ?', uid),
      quotes: db.all('SELECT q.text, q.page, q.note, b.title book FROM quotes q JOIN reads rd ON rd.id = q.read_id JOIN books b ON b.id = rd.book_id WHERE q.user_id = ?', uid),
    };
    send(ctx.res, 200, JSON.stringify(data, null, 2), { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="scealta-my-data.json"' });
  });
};
