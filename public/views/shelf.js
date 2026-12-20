// Your shelf, reading stats, imports — and the page for any single book.
import { h, clear, get, put, del, patch, busy, field, toast, modal, confirmBox, fmtDate, plural, api, md } from '../lib.js';
import { S } from '../store.js';
import { cover, avatar, stars, bar, ring, pickBook, reviewModal } from '../components.js';

const SHELVES = [['reading', '📖 Reading'], ['want', '🔖 Want to read'], ['read', '✅ Read'], ['dnf', '⏸ Didn’t finish']];

export async function view(root) {
  let tab = 'reading';
  const body = h('div');
  const render = async () => {
    const [items, stats] = await Promise.all([get('/api/shelf'), get('/api/stats')]);
    const shown = items.filter((b) => b.status === tab);
    clear(body,
      h('div.row.between', h('h1', 'My shelf'), h('div.row', { style: { gap: '.4rem' } },
        h('button.btn.primary', { onclick: busy(async () => { const id = await pickBook('Add a book to your shelf'); if (id) { await put(`/api/shelf/${id}`, { status: tab === 'read' ? 'read' : tab }); toast('Added!'); render(); } }) }, '＋ Add a book'),
        h('button.btn', { onclick: () => importModal(render) }, '⬆ Import'),
        h('a.btn', { href: '/api/export?format=csv', download: '' }, '⬇ Export'))),
      stats.totalRead || stats.goal ? statsPanel(stats) : null,
      h('nav.tabs', { style: { marginTop: '1.5rem' } }, SHELVES.map(([k, l]) => h(`button${tab === k ? '.active' : ''}`, { onclick: () => { tab = k; render(); } }, l, h('span.muted.small', ` ${items.filter((b) => b.status === k).length}`)))),
      shown.length ? h('div.grid.books', shown.map((b) => h('a.book-tile', { href: `#/book/${b.id}` }, cover(b), h('div.t', b.title), h('div.a', b.authors), b.rating ? stars(b.rating) : null, b.finishedAt && tab === 'read' ? h('div.tiny.muted', fmtDate(b.finishedAt)) : null)))
        : h('div.empty', h('span.big', '📚'), tab === 'reading' ? 'Nothing on the go. Club books appear here automatically when you start them.' : 'Nothing here yet.',
          items.length === 0 ? h('p.small', 'Coming from Goodreads or StoryGraph? ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); importModal(render); } }, 'Bring your books with you →')) : null));
  };
  await render();
  root.append(body);
}

function statsPanel(s) {
  const months = 'JFMAMJJASOND'.split('');
  const maxM = Math.max(1, ...s.byMonth);
  return h('div.grid', { style: { gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', marginTop: '1rem' } },
    h('div.card.row', ring(s.readThisYear, s.goal),
      h('div.grow', h('h3', `${s.year} goal`),
        s.goal ? h('p.small', s.readThisYear >= s.goal ? '🎉 Goal smashed!' : `${s.goal - s.readThisYear} to go`) : h('p.small.muted', 'No goal set.'),
        h('button.btn.small', { onclick: () => goalModal(s.goal) }, s.goal ? 'Change goal' : 'Set a goal'))),
    h('div.card', h('h3', 'This year'), h('div.bars', s.byMonth.map((n, i) => h('div', { style: { height: `${(n / maxM) * 100}%`, opacity: n ? 1 : 0.25 }, title: `${n} in ${months[i]}` }))), h('div.bars-labels', months.map((m) => h('span', m))),
      h('p.small.muted', { style: { marginTop: '.5rem' } }, `${plural(s.readThisYear, 'book')} · ${s.pagesThisYear.toLocaleString()} pages`)),
    h('div.card', h('h3', 'All time'), h('div', { style: { fontSize: '1.8rem', fontWeight: 700, fontFamily: 'var(--serif)' } }, s.totalRead, h('span.small.muted', ' books')),
      s.avgRating ? h('div.small', 'Average rating ', stars(s.avgRating), ` ${s.avgRating}`) : null,
      s.moods.length ? h('div.chips', { style: { marginTop: '.5rem' } }, s.moods.slice(0, 6).map(([m, n]) => h('span.chip', m, h('span.n', n)))) : null,
      s.topAuthors.length ? h('div.small', { style: { marginTop: '.5rem' } }, 'Favourite authors: ', s.topAuthors.slice(0, 3).map(([a]) => a).join(', ')) : null));
}

async function goalModal(current) {
  const ok = await modal('Reading goal', (close) => h('form.stack', { onsubmit: busy(async (e) => { await patch('/api/me', { readingGoal: e.target.goal.value }); close(true); }) },
    field(`How many books in ${new Date().getFullYear()}?`, h('input', { name: 'goal', type: 'number', min: 0, max: 1000, value: current || 12, autofocus: true }), 'Any number is a good number. 0 turns it off.'),
    h('div.form-actions', h('button.btn.primary', { type: 'submit' }, 'Save'))));
  if (ok) { toast('Goal saved. Happy reading!'); location.reload(); }
}

function importModal(done) {
  return modal('Bring your books with you', (close) => {
    const status = h('div');
    const fileInput = h('input', { type: 'file', accept: '.csv,text/csv', 'aria-label': 'CSV file' });
    return h('div.stack',
      h('p', 'Scealta can read the export file from:'),
      h('ul.small',
        h('li', h('b', 'Goodreads'), ' — My Books → Import and export (left side) → Export Library. Download the file it makes.'),
        h('li', h('b', 'StoryGraph'), ' — Profile → Manage account → Export StoryGraph library.'),
        h('li', h('b', 'Hardcover'), ' — Settings → Export, then choose the Goodreads-style CSV.'),
        h('li', h('b', 'Anything else'), ' — a spreadsheet saved as CSV with a “Title” column (and optionally Author, Rating, Status).')),
      field('Choose your .csv file', fileInput),
      status,
      h('p.tiny.muted', 'Your ratings, reviews, shelves and dates come along. Moods, pace and content warnings too, from StoryGraph. Running it twice is safe — nothing gets doubled.'),
      h('div.form-actions', h('button.btn', { onclick: () => close() }, 'Close'), h('button.btn.primary', { onclick: busy(async () => {
        const file = fileInput.files[0];
        if (!file) throw new Error('Pick a file first.');
        clear(status, h('div.spinner', { style: { margin: '1rem auto' } }));
        const text = await file.text();
        const r = await api('POST', '/api/import', text, { raw: true });
        clear(status, h('div.notice', `🎉 Done! Read your ${r.format === 'goodreads' ? 'Goodreads' : r.format === 'storygraph' ? 'StoryGraph' : ''} file: ${plural(r.added, 'new book')}, ${plural(r.updated, 'updated book')}, ${plural(r.reviews, 'rating/review', 'ratings/reviews')}.`));
        done();
      }) }, 'Import')));
  });
}

// ---------- Book page ----------
export async function book(root, bookId) {
  const body = h('div');
  root.append(body);
  const render = async () => {
    const d = await get(`/api/books/${bookId}`);
    const b = d.book;
    const mine = d.reviews.find((r) => r.mine);
    const shelfBtns = h('div.seg', { role: 'group', 'aria-label': 'My shelf' }, SHELVES.map(([k, l]) => h(`button${d.shelf?.status === k ? '.on' : ''}`, {
      onclick: busy(async () => {
        if (d.shelf?.status === k) await del(`/api/shelf/${b.id}`); else await put(`/api/shelf/${b.id}`, { status: k });
        if (k === 'read' && d.shelf?.status !== 'read' && !mine) { const ok = await reviewModal(b.id, b.title, {}); if (ok) toast('Thanks!'); }
        render();
      }),
    }, l)));
    const totalPace = Object.values(d.paces).reduce((a, c) => a + c, 0);
    const warn = h('div.chips.hidden', d.warnings.map(([w, n]) => h('span.chip.warm', w, h('span.n', n))));
    clear(body,
      h('div.book-row', { style: { gap: '1.5rem', flexWrap: 'wrap' } },
        cover(b, 'lg'),
        h('div.grow.stack-sm', { style: { minWidth: '260px' } },
          h('h1', { style: { margin: 0 } }, b.title),
          h('div.muted', b.authors, b.year ? ` · ${b.year}` : '', b.pages ? ` · ${b.pages} pages` : ''),
          d.rating ? h('div', stars(d.rating), h('span.small.muted', ` ${d.rating} · ${plural(d.ratingCount, 'rating')} from your clubs`)) : null,
          h('div', { style: { overflowX: 'auto' } }, shelfBtns),
          h('div.row', { style: { gap: '.4rem' } },
            h('button.btn.small', { onclick: async () => { if (await reviewModal(b.id, b.title, mine || {})) render(); } }, mine ? '⭐ Edit my review' : '⭐ Rate & review'),
            h('button.btn.small.ghost', { onclick: () => editBook(b, render) }, '✏️ Fix details')),
          d.clubReads.length ? h('div.small', '📚 ', d.clubReads.map((r, i) => [i ? ', ' : '', h('a', { href: `#/club/${r.clubId}/read/${r.id}` }, r.clubName)])) : null)),
      b.description ? h('div.card.flat', { style: { marginTop: '1.25rem' } }, h('div', { html: md(b.description) })) : null,
      d.moods.length || totalPace || d.warnings.length ? h('div.grid', { style: { marginTop: '1.25rem' } },
        d.moods.length ? h('div.card', h('h3', 'How it feels'), h('div.chips', d.moods.map(([m, n]) => h('span.chip', m, h('span.n', n))))) : null,
        totalPace ? h('div.card', h('h3', 'Pace'), ['slow', 'medium', 'fast'].map((p) => h('div.hbar', h('span', p), bar(((d.paces[p] || 0) / totalPace) * 100), h('span.small', d.paces[p] || 0)))) : null,
        d.warnings.length ? h('div.card', h('h3', 'Content warnings'), h('button.btn.small', { onclick: (e) => { warn.classList.toggle('hidden'); e.target.textContent = warn.classList.contains('hidden') ? 'Show warnings' : 'Hide warnings'; } }, 'Show warnings'), h('div', { style: { marginTop: '.5rem' } }, warn)) : null) : null,
      h('div.section-title', h('h2', 'Reviews from your clubs')),
      d.reviews.length ? h('div.stack-sm', d.reviews.map((r) => h('div.card.flat',
        h('div.row', avatar(r), h('b', r.displayName), r.rating ? stars(r.rating) : null, r.private ? h('span.chip.off', '🔒 private') : null, h('span.small.muted', fmtDate(r.createdAt))),
        r.body ? h('div', { style: { marginTop: '.5rem' }, html: md(r.body) }) : null,
        r.moods.length || r.pace ? h('div.chips', { style: { marginTop: '.5rem' } }, r.moods.map((m) => h('span.chip.off', m)), r.pace ? h('span.chip.off', `${r.pace} pace`) : null) : null)))
        : h('div.empty', 'No reviews yet. Be the first!'));
  };
  await render();
}

function editBook(b, done) {
  return modal('Fix book details', (close) => h('form.stack', { onsubmit: busy(async (e) => {
    const f = e.target;
    await patch(`/api/books/${b.id}`, { title: f.title.value, authors: f.authors.value, pages: f.pages.value, year: f.year.value, description: f.description.value });
    toast('Saved.'); close(); done();
  }) },
  field('Title', h('input', { name: 'title', value: b.title, required: true })),
  field('Author(s)', h('input', { name: 'authors', value: b.authors })),
  h('div.two', field('Pages', h('input', { name: 'pages', type: 'number', value: b.pages || '' }), 'Use your edition’s page count'), field('Year', h('input', { name: 'year', type: 'number', value: b.year || '' }))),
  field('Description', h('textarea', { name: 'description', value: b.description })),
  h('p.tiny.muted', 'Books are shared by everyone on this Scealta, so fixes help all clubs.'),
  h('div.form-actions', h('button.btn.primary', { type: 'submit' }, 'Save'))));
}
