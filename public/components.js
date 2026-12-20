// Reusable pieces: covers, avatars, stars, the book finder and the review form.
import { h, clear, get, post, put, busy, modal, field, toast, initials, escapeHtml } from './lib.js';

const FALLBACK_COLORS = ['#2f6f5e', '#8a4f7d', '#b5562b', '#3a6ea5', '#6b7a2a', '#a33b4a', '#5b5f97', '#2b7a8a'];
const colorFor = (s) => FALLBACK_COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % FALLBACK_COLORS.length];

/** Book cover with a typeset fallback when there's no image. */
export function cover(book, size = 'md') {
  const fb = h('div.fallback', { style: { background: colorFor(book?.title || '') } }, book?.title || 'Book', book?.authors ? h('small', book.authors.split(',')[0]) : null);
  const el = h(`div.cover.${size}`, fb);
  const src = book?.cover;
  if (src) {
    const img = h('img', { src, alt: '', loading: 'lazy' });
    img.addEventListener('load', () => fb.remove());
    img.addEventListener('error', () => img.remove());
    el.append(img);
  }
  return el;
}

export const avatar = (u, size = '') => h(`span.avatar${size ? '.' + size : ''}`, { style: { background: u?.color || '#888' }, title: u?.displayName || '' }, initials(u?.displayName));

export function stars(rating) {
  if (rating == null) return h('span.muted.small', 'No rating');
  const pct = (rating / 5) * 100;
  return h('span.stars', {
    role: 'img', 'aria-label': `${rating} out of 5 stars`, title: `${rating} / 5`,
    style: { background: `linear-gradient(90deg, var(--gold) ${pct}%, var(--line-2) ${pct}%)`, webkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' },
  }, '★★★★★');
}

/** Tap a star once for a whole star, tap again for a half. */
export function starInput(initial, onChange) {
  let value = initial || 0;
  const wrap = h('div.star-input', { role: 'radiogroup', 'aria-label': 'Rating' });
  const label = h('span.muted.small', { style: { marginLeft: '.5rem', alignSelf: 'center' } });
  const render = () => {
    clear(wrap);
    for (let i = 1; i <= 5; i++) {
      const cls = value >= i ? 'full' : value >= i - 0.5 ? 'half' : '';
      wrap.append(h(`button${cls ? '.' + cls : ''}`, {
        type: 'button', 'aria-label': `${i} stars`,
        onclick: () => { value = value === i ? i - 0.5 : value === i - 0.5 ? 0 : i; render(); onChange?.(value || null); },
      }, '★'));
    }
    label.textContent = value ? `${value} / 5` : 'Tap to rate';
    wrap.append(label);
  };
  render();
  return wrap;
}

export const bar = (pct, warm) => h(`div.bar${warm ? '.warm' : ''}`, { role: 'progressbar', 'aria-valuenow': Math.round(pct), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span', { style: { width: `${Math.min(100, pct)}%` } }));

export function ring(done, target) {
  const pct = target ? Math.min(100, (done / target) * 100) : 0;
  return h('div.ring', { style: { background: `conic-gradient(var(--accent) ${pct}%, var(--line) 0)` } },
    h('div', target ? h('span', `${done}`, h('br'), h('span.tiny.muted', `of ${target}`)) : h('span', `${done}`, h('br'), h('span.tiny.muted', 'books'))));
}

/**
 * Find a book: searches your library and Open Library. Resolves to a book id (or undefined if cancelled).
 */
export function pickBook(title = 'Find a book') {
  return modal(title, (close) => {
    const results = h('div.stack-sm', h('p.muted.small', 'Type a title, author or ISBN.'));
    const input = h('input', { type: 'search', placeholder: 'e.g. Normal People, or Sally Rooney', autofocus: true, 'aria-label': 'Search for a book' });
    let timer; let seq = 0;
    const choose = busy(async (b) => {
      if (b.id) return close(b.id);
      const { id } = await post('/api/books', b);
      close(id);
    });
    const item = (b, sub) => h('button.result-item', { type: 'button', onclick: () => choose(b) },
      cover(b, 'sm'),
      h('div.grow', h('div', { style: { fontWeight: 600 } }, b.title), h('div.small.muted', [b.authors, b.year].filter(Boolean).join(' · ')), sub ? h('div.tiny.muted', sub) : null));
    const search = async () => {
      const q = input.value.trim();
      if (q.length < 2) return;
      const my = ++seq;
      clear(results, h('div.spinner', { style: { margin: '1rem auto' } }));
      try {
        const data = await get(`/api/books/search?q=${encodeURIComponent(q)}`);
        if (my !== seq) return;
        clear(results);
        if (data.local.length) results.append(h('div.tiny.muted', 'ALREADY IN YOUR SCEALTA'), ...data.local.map((b) => item(b)));
        if (data.remote.length) results.append(h('div.tiny.muted', { style: { marginTop: '.75rem' } }, 'FROM OPEN LIBRARY'), ...data.remote.map((b) => item(b, b.pages ? `${b.pages} pages` : '')));
        if (data.remoteError) results.append(h('p.notice.warm.small', data.remoteError));
        if (!data.local.length && !data.remote.length && !data.remoteError) results.append(h('p.muted', 'Nothing found. Try fewer words — or add it by hand below.'));
      } catch (e) { clear(results, h('p.notice.warm', e.message)); }
    };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 350); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); search(); } });

    const manual = h('form.card.flat.hidden', { onsubmit: busy(async (e) => {
      const f = new FormData(e.target);
      const { id } = await post('/api/books', { title: f.get('title'), authors: f.get('authors'), pages: f.get('pages'), year: f.get('year'), isbn: f.get('isbn') });
      close(id);
    }) },
    field('Title', h('input', { name: 'title', required: true })),
    field('Author(s)', h('input', { name: 'authors' })),
    h('div.two', field('Pages', h('input', { name: 'pages', type: 'number', min: 1 }), 'Helps with page-based progress'), field('Year', h('input', { name: 'year', type: 'number' }))),
    field('ISBN (optional)', h('input', { name: 'isbn' }), 'We use it to find a cover'),
    h('div.form-actions', h('button.btn.primary', { type: 'submit' }, 'Add this book')));

    return h('div.stack',
      input, results,
      h('div', h('button.btn.ghost.small', { type: 'button', onclick: () => { manual.classList.toggle('hidden'); manual.querySelector('input').focus(); } }, '✍️  Can’t find it? Add it by hand'), manual));
  }, { wide: false });
}

const MOODS = ['adventurous', 'challenging', 'dark', 'emotional', 'funny', 'hopeful', 'informative', 'inspiring', 'lighthearted', 'mysterious', 'reflective', 'relaxing', 'sad', 'tense'];
const COMMON_WARNINGS = ['violence', 'death', 'grief', 'abuse', 'self-harm', 'suicide', 'addiction', 'sexual content', 'racism', 'war', 'animal death', 'illness'];

/** Rate & review — stars, moods, pace, content warnings. */
export function reviewModal(bookId, bookTitle, existing = {}) {
  return modal(`Your thoughts on “${bookTitle}”`, (close) => {
    let rating = existing.rating ?? null;
    const moods = new Set(existing.moods || []);
    let pace = existing.pace || '';
    const warnings = new Set(existing.warnings || []);
    const chipSet = (all, set, single) => {
      const wrap = h('div.chips');
      const render = () => clear(wrap, all.map((m) => h(`button.chip${(single ? pace === m : set.has(m)) ? '' : '.off'}`, { type: 'button', 'aria-pressed': String(single ? pace === m : set.has(m)), onclick: () => {
        if (single) pace = pace === m ? '' : m; else if (set.has(m)) set.delete(m); else set.add(m);
        render();
      } }, m)));
      render();
      return wrap;
    };
    const body = h('textarea', { placeholder: 'What did you think? (Optional — mark spoilers like ||this||)', value: existing.body || '' });
    const extraWarn = h('input', { placeholder: 'Other warnings, separated by commas' });
    const priv = h('input', { type: 'checkbox', checked: !!existing.private });
    return h('form.stack', { onsubmit: busy(async (e) => {
      const extra = extraWarn.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      await put(`/api/books/${bookId}/review`, { rating, body: body.value, moods: [...moods], pace, warnings: [...warnings, ...extra], private: priv.checked });
      toast('Saved. Thanks for sharing! 📚');
      close(true);
    }) },
    h('div', h('label', 'Rating'), starInput(rating, (v) => { rating = v; })),
    h('div', h('label', 'Mood', h('span.hint', 'Pick any that fit')), chipSet(MOODS, moods)),
    h('div', h('label', 'Pace'), chipSet(['slow', 'medium', 'fast'], null, true)),
    h('div', h('label', 'Content warnings', h('span.hint', 'Help others choose kindly')), chipSet([...new Set([...COMMON_WARNINGS, ...warnings])], warnings), h('div', { style: { marginTop: '.5rem' } }, extraWarn)),
    field('Review', body),
    h('label.check', priv, h('span', 'Keep my review private', h('span.hint', 'Only you will see it. Your club still sees your rating in averages unless this is on.'))),
    h('div.form-actions', h('button.btn', { type: 'button', onclick: () => close(false) }, 'Not now'), h('button.btn.primary', { type: 'submit' }, 'Save')));
  });
}

export const coverLink = (book, size = 'md') => h('a.book-tile', { href: `#/book/${book.id}` }, cover(book, size));
export const safe = escapeHtml;
