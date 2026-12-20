'use strict';
// Bring your reading history with you: Goodreads, StoryGraph, Hardcover (Goodreads format) and plain CSV.

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let i = 0;
  let quoted = false;
  text = text.replace(/^\uFEFF/, '');
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { quoted = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const nonEmpty = rows.filter((r) => r.some((f) => f.trim() !== ''));
  if (!nonEmpty.length) return [];
  const header = nonEmpty[0].map((h) => h.trim());
  return nonEmpty.slice(1).map((r) => Object.fromEntries(header.map((h, j) => [h, (r[j] ?? '').trim()])));
}

const cleanIsbn = (s) => String(s || '').replace(/[^0-9Xx]/g, '').toUpperCase() || null;
const toDate = (s) => {
  if (!s) return null;
  const first = String(s).split(/[-–]|,| to /)[0].trim();
  const norm = first.replace(/\//g, '-');
  const d = new Date(norm);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};
const splitList = (s) => String(s || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);

const GOODREADS_STATUS = { 'to-read': 'want', 'currently-reading': 'reading', read: 'read', 'did-not-finish': 'dnf', dnf: 'dnf' };

function detectFormat(rows) {
  if (!rows.length) return 'empty';
  const keys = Object.keys(rows[0]);
  if (keys.includes('Exclusive Shelf') || keys.includes('My Rating')) return 'goodreads';
  if (keys.includes('Read Status') && (keys.includes('Star Rating') || keys.includes('Moods'))) return 'storygraph';
  if (keys.some((k) => /^title$/i.test(k))) return 'generic';
  return 'unknown';
}

/** Turn any supported CSV into a list of normalised book entries. */
function normalise(text) {
  const rows = parseCsv(text);
  const format = detectFormat(rows);
  if (format === 'empty') return { format, entries: [] };
  if (format === 'unknown') return { format, entries: [] };

  const entries = rows.map((r) => {
    if (format === 'goodreads') {
      const rating = Number(r['My Rating']) || null;
      return {
        title: r.Title,
        authors: [r.Author, ...splitList(r['Additional Authors'])].filter(Boolean).join(', '),
        isbn: cleanIsbn(r.ISBN13) || cleanIsbn(r.ISBN),
        pages: Number(r['Number of Pages']) || null,
        year: Number(r['Original Publication Year']) || Number(r['Year Published']) || null,
        status: GOODREADS_STATUS[r['Exclusive Shelf']] || 'want',
        rating,
        review: (r['My Review'] || '').replace(/<br\s*\/?>/gi, '\n'),
        finishedAt: toDate(r['Date Read']),
        addedAt: toDate(r['Date Added']),
        moods: [], pace: '', warnings: [],
      };
    }
    if (format === 'storygraph') {
      return {
        title: r.Title,
        authors: r.Authors || '',
        isbn: cleanIsbn(r['ISBN/UID']),
        pages: null,
        year: null,
        status: GOODREADS_STATUS[r['Read Status']] || 'want',
        rating: Number(r['Star Rating']) || null,
        review: r.Review || '',
        finishedAt: toDate(r['Last Date Read'] || r['Dates Read']),
        addedAt: toDate(r['Date Added']),
        moods: splitList(r.Moods),
        pace: (r.Pace || '').toLowerCase(),
        warnings: splitList(r['Content Warnings']),
      };
    }
    const get = (...names) => {
      for (const n of names) {
        const k = Object.keys(r).find((key) => key.toLowerCase() === n);
        if (k && r[k]) return r[k];
      }
      return '';
    };
    return {
      title: get('title'),
      authors: get('author', 'authors'),
      isbn: cleanIsbn(get('isbn13', 'isbn')),
      pages: Number(get('pages', 'number of pages')) || null,
      year: Number(get('year')) || null,
      status: GOODREADS_STATUS[get('status', 'shelf')] || (get('status') === 'want' ? 'want' : get('status')) || 'want',
      rating: Number(get('rating')) || null,
      review: get('review'),
      finishedAt: toDate(get('date read', 'finished')),
      addedAt: toDate(get('date added', 'added')),
      moods: [], pace: '', warnings: [],
    };
  }).filter((e) => e.title);
  for (const e of entries) {
    if (!['want', 'reading', 'read', 'dnf'].includes(e.status)) e.status = 'want';
    if (e.rating != null) e.rating = Math.min(5, Math.max(0.5, Math.round(e.rating * 2) / 2));
  }
  return { format, entries };
}

function toCsv(rows) {
  if (!rows.length) return '';
  const header = Object.keys(rows[0]);
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header.join(','), ...rows.map((r) => header.map((h) => esc(r[h])).join(','))].join('\r\n') + '\r\n';
}

module.exports = { parseCsv, normalise, detectFormat, toCsv };
