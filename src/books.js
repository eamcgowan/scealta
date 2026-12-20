'use strict';
// Book lookup via Open Library (free, no account, no tracking) plus a local cover cache
// so members' browsers never talk to a third party.
const fs = require('node:fs');
const path = require('node:path');

const UA = 'Scealta/1.0 (self-hosted book club software)';

async function searchOpenLibrary(q) {
  const isIsbn = /^[0-9Xx-]{10,17}$/.test(q.trim());
  const params = new URLSearchParams({
    [isIsbn ? 'isbn' : 'q']: isIsbn ? q.replace(/-/g, '') : q,
    limit: '12',
    fields: 'key,title,author_name,first_publish_year,cover_i,isbn,number_of_pages_median',
  });
  const res = await fetch(`https://openlibrary.org/search.json?${params}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
  const data = await res.json();
  return (data.docs || []).map((d) => ({
    olid: d.key ? d.key.replace('/works/', '') : null,
    title: d.title,
    authors: (d.author_name || []).slice(0, 4).join(', '),
    year: d.first_publish_year || null,
    pages: d.number_of_pages_median || null,
    isbn: (d.isbn || []).find((i) => i.length === 13) || (d.isbn || [])[0] || null,
    coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
    cover: d.cover_i ? `/covers/ol/${d.cover_i}.jpg` : null,
  }));
}

async function fetchDescription(olid) {
  if (!olid || !/^OL\w+$/.test(olid)) return '';
  try {
    const res = await fetch(`https://openlibrary.org/works/${olid}.json`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return '';
    const w = await res.json();
    const d = typeof w.description === 'string' ? w.description : w.description?.value || '';
    return d.replace(/\(\[source\]\[\d+\]\)[\s\S]*$/, '').replace(/-{5,}[\s\S]*$/, '').trim().slice(0, 4000);
  } catch { return ''; }
}

/** Find a book already in the library, or add it. */
function upsertBook(db, b) {
  let existing = null;
  if (b.olid) existing = db.get('SELECT * FROM books WHERE olid = ?', b.olid);
  if (!existing && b.isbn) existing = db.get('SELECT * FROM books WHERE isbn = ?', b.isbn);
  if (!existing) existing = db.get('SELECT * FROM books WHERE lower(title) = lower(?) AND lower(authors) = lower(?)', b.title, b.authors || '');
  if (existing) {
    // Fill in any blanks we now know.
    db.run(`UPDATE books SET isbn = COALESCE(isbn, ?), olid = COALESCE(olid, ?), cover_url = COALESCE(cover_url, ?),
            pages = COALESCE(pages, ?), year = COALESCE(year, ?), description = CASE WHEN description = '' THEN ? ELSE description END WHERE id = ?`,
      b.isbn || null, b.olid || null, b.coverUrl || null, b.pages || null, b.year || null, b.description || '', existing.id);
    return existing.id;
  }
  const r = db.run('INSERT INTO books (title, authors, isbn, olid, cover_url, pages, year, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    b.title, b.authors || '', b.isbn || null, b.olid || null, b.coverUrl || null, b.pages || null, b.year || null, b.description || '');
  return Number(r.lastInsertRowid);
}

const inflight = new Map();
/** Serve a cover from the local cache, downloading it once if needed. Returns a file path or null. */
async function coverPath(db, bookId) {
  const file = path.join(db.dataDir, 'covers', `${bookId}.jpg`);
  if (fs.existsSync(file)) return file;
  const missing = file + '.missing';
  if (fs.existsSync(missing) && Date.now() - fs.statSync(missing).mtimeMs < 7 * 864e5) return null;
  const book = db.get('SELECT cover_url, isbn FROM books WHERE id = ?', bookId);
  if (!book) return null;
  const src = book.cover_url || (book.isbn ? `https://covers.openlibrary.org/b/isbn/${book.isbn}-L.jpg?default=false` : null);
  if (!src || !/^https:\/\//.test(src)) return null;
  if (!inflight.has(bookId)) {
    inflight.set(bookId, (async () => {
      try {
        const res = await fetch(src, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
        const type = res.headers.get('content-type') || '';
        if (!res.ok || !type.startsWith('image/')) throw new Error('no image');
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1000) throw new Error('placeholder image');
        fs.writeFileSync(file, buf);
        return file;
      } catch {
        fs.writeFileSync(missing, '');
        return null;
      } finally { inflight.delete(bookId); }
    })());
  }
  return inflight.get(bookId);
}

/** Search-result thumbnails, proxied + cached so browsers never contact Open Library directly. */
async function olCoverPath(dataDir, coverId) {
  const file = path.join(dataDir, 'covers', `ol-${coverId}.jpg`);
  if (fs.existsSync(file)) return file;
  try {
    const res = await fetch(`https://covers.openlibrary.org/b/id/${coverId}-M.jpg`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    if (!res.ok || !(res.headers.get('content-type') || '').startsWith('image/')) return null;
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    return file;
  } catch { return null; }
}

module.exports = { olCoverPath, searchOpenLibrary, fetchDescription, upsertBook, coverPath };
