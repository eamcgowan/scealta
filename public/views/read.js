// One book in one club: your progress, the reading plan, and spoiler-safe discussion.
import { h, clear, get, post, del, patch, busy, field, toast, modal, confirmBox, fmtDate, until, ago, plural } from '../lib.js';
import { S, onLive } from '../store.js';
import { cover, avatar, bar, stars, reviewModal } from '../components.js';
import { postList, composer, replyComposer } from './posts.js';
import { clubShell, scheduleModal } from './club.js';

export async function view(root, clubId, readId) {
  const club = await clubShell(root, clubId, '');
  const page = h('div');
  root.append(page);
  let rd;
  let tab = 'discuss';
  let filter = 'all';
  let reveal = false;
  let discussComposer = null;
  let sectionSelect = null;

  const head = h('div');
  const progressBox = h('div');
  const tabBody = h('div');

  async function load() {
    rd = await get(`/api/reads/${readId}`);
    renderHead();
    renderProgress();
  }

  function renderHead() {
    const b = rd.book;
    clear(head, h('div.book-row', { style: { marginBottom: '1rem' } },
      h('a', { href: `#/book/${b.id}` }, cover(b, 'lg')),
      h('div.grow.stack-sm',
        h('div.chips', h('span.chip', { current: '📖 Reading now', upcoming: '⏳ Coming up', finished: '✅ Finished' }[rd.status])),
        h('h1', { style: { margin: 0 } }, b.title),
        h('div.muted', b.authors, b.year ? ` · ${b.year}` : '', b.pages ? ` · ${b.pages} pages` : ''),
        rd.startDate || rd.endDate ? h('div.small', '🗓 ', rd.startDate ? fmtDate(rd.startDate) : '…', ' → ', rd.endDate ? fmtDate(rd.endDate) : '…') : null,
        rd.clubRating ? h('div', stars(rd.clubRating), h('span.small.muted', ` ${rd.clubRating} from ${plural(rd.ratingCount, 'club rating')}`)) : null,
        h('div.row', { style: { gap: '.4rem' } },
          h('button.btn.small', { onclick: async () => { const ok = await reviewModal(b.id, b.title, rd.myReview || {}); if (ok) load(); } }, rd.myReview ? '⭐ Edit my review' : '⭐ Rate & review'),
          h('a.btn.small.ghost', { href: `#/book/${b.id}` }, 'Book page'),
          rd.isOrganiser ? h('button.btn.small.ghost', { onclick: busy(async () => { if (await scheduleModal(club, b.id, rd)) load(); }) }, '✏️ Plan') : null,
          rd.isOrganiser && rd.status === 'current' ? h('button.btn.small.ghost', { onclick: busy(async () => { if (await confirmBox('Mark as finished?', 'This moves the book to the club’s bookshelf. Discussions stay.', { yes: 'Finish' })) { await patch(`/api/reads/${rd.id}`, { status: 'finished' }); toast('On the bookshelf it goes! 📚'); load(); } }) }, '✅ Club finished') : null,
          rd.isOrganiser ? h('button.btn.small.ghost', { onclick: busy(async () => { if (await confirmBox('Remove this book?', 'This deletes its discussion, quotes and questions too.', { yes: 'Delete', danger: true })) { await del(`/api/reads/${rd.id}`); location.hash = `#/club/${clubId}`; } }) }, '🗑') : null))));
  }

  function renderProgress() {
    const pages = rd.book.pages;
    const myPage = rd.members.find((m) => m.id === S.me.id)?.page;
    const slider = h('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round(rd.myPct), 'aria-label': 'How far through the book are you (percent)' });
    const pctLabel = h('b', `${Math.round(rd.myPct)}%`);
    const pageInput = pages ? h('input', { type: 'number', min: 0, max: pages, value: myPage ?? Math.round((rd.myPct / 100) * pages), style: { width: '6rem' }, 'aria-label': 'Page number' }) : null;
    slider.addEventListener('input', () => { pctLabel.textContent = `${slider.value}%`; if (pageInput) pageInput.value = Math.round((slider.value / 100) * pages); });
    pageInput?.addEventListener('input', () => { const p = Math.min(100, Math.round((pageInput.value / pages) * 100)); slider.value = p; pctLabel.textContent = `${p}%`; });
    const save = busy(async (finished) => {
      const before = rd.myPct;
      const res = await post(`/api/reads/${rd.id}/progress`, finished === true ? { finished: true } : pageInput ? { page: pageInput.value } : { pct: slider.value });
      if (res.justFinished) {
        toast('You finished! 🎉 Everything is unlocked now.');
        await load();
        reviewModal(rd.book.id, rd.book.title, rd.myReview || {}).then((ok) => ok && load());
      } else {
        const newly = rd.sections.filter((s) => s.endPct > before && s.endPct <= res.pct).length;
        toast(newly ? `Saved! ${plural(newly, 'new discussion')} unlocked 🔓` : 'Progress saved.');
        await load();
      }
      renderTab();
    });

    const race = h('div.race', { 'aria-hidden': 'true' }, h('div.track'),
      rd.sections.slice(0, -1).map((s) => h('div.tick', { style: { left: `${s.endPct}%` } })),
      rd.members.filter((m) => m.pct > 0 || m.id === S.me.id).map((m) => h('div.runner', { style: { left: `${Math.min(100, m.pct)}%`, zIndex: m.id === S.me.id ? 2 : 1 }, title: `${m.displayName}: ${Math.round(m.pct)}%` }, avatar(m, 'sm'))));

    const now = new Date().toISOString();
    clear(progressBox, h('div.grid', { style: { gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', marginBottom: '1.25rem' } },
      h('div.card.stack-sm',
        h('h3', 'Where are you?'),
        h('div.row', slider, pctLabel),
        pageInput ? h('div.row.small', 'or page ', pageInput, ` of ${pages}`) : null,
        h('div.row', { style: { gap: '.4rem' } },
          h('button.btn.primary', { onclick: () => save(false) }, 'Save my place'),
          rd.myPct < 100 ? h('button.btn', { onclick: () => save(true) }, '🎉 I finished!') : null),
        h('p.tiny.muted', 'Discussions past your place stay hidden, so nothing gets spoiled.'),
        h('h3', { style: { marginTop: '1rem' } }, 'Everyone’s progress'),
        race,
        h('div.small.muted', `${rd.finishedCount} finished · ${rd.startedCount} started · ${rd.memberCount} in the club`)),
      h('div.card',
        h('h3', 'Reading plan'),
        h('ul.schedule', rd.sections.map((s, i) => {
          const start = i ? rd.sections[i - 1].endPct : 0;
          const done = rd.myPct >= s.endPct;
          const late = !done && s.dueDate && s.dueDate < now;
          const count = rd.postCounts[s.id] || 0;
          return h('li',
            h(`span.dot${done ? '.done' : late ? '.late' : ''}`, done ? '✓' : String(i + 1)),
            h('div.grow',
              h('div', { style: { fontWeight: 600 } }, s.title),
              h('div.tiny.muted', `${Math.round(start)}–${Math.round(s.endPct)}%`, s.dueDate ? ` · by ${fmtDate(s.dueDate, { weekday: 'short', month: 'short', day: 'numeric' })}` : '', late ? ' · catch up!' : '')),
            h('button.btn.small.ghost', { onclick: () => { tab = 'discuss'; filter = String(s.id); renderTab(); tabBody.scrollIntoView({ behavior: 'smooth' }); } }, done ? `💬 ${count}` : `🔒 ${count}`));
        })))));
  }

  // ---- Tabs ----
  const tabsEl = h('nav.tabs');
  function renderTabs() {
    clear(tabsEl, [['discuss', '💬 Discussion'], ['quotes', '❝ Quotes'], ['questions', '❓ Meeting questions']].map(([k, l]) => h(`button${tab === k ? '.active' : ''}`, { onclick: () => { tab = k; renderTab(); } }, l)));
  }

  async function renderTab() {
    renderTabs();
    if (tab === 'discuss') return renderDiscuss();
    if (tab === 'quotes') return renderQuotes();
    return renderQuestions();
  }

  async function renderDiscuss() {
    const { posts, myPct } = await get(`/api/reads/${readId}/posts${reveal ? '?reveal=1' : ''}`);
    const sectionName = (id) => rd.sections.find((s) => s.id === id)?.title;
    const shown = posts.filter((p) => filter === 'all' || (filter === 'general' ? !p.sectionId : String(p.sectionId) === filter) || p.parentId);
    const topIds = new Set(shown.filter((p) => !p.parentId).map((p) => p.id));
    const visible = shown.filter((p) => !p.parentId || topIds.has(p.parentId));
    const lockedCount = posts.filter((p) => p.locked).length;

    if (!discussComposer) {
      sectionSelect = h('select', { 'aria-label': 'Which part is this about?', style: { width: 'auto', minHeight: '38px', padding: '.3rem .5rem' } },
        h('option', { value: '' }, 'General (no spoilers)'),
        rd.sections.map((s) => h('option', { value: s.id }, `About: ${s.title}`)));
      discussComposer = composer({
        placeholder: 'Share a thought about the book…',
        extra: sectionSelect,
        onSend: async (text) => { await post(`/api/reads/${readId}/posts`, { body: text, sectionId: sectionSelect.value || null }); await renderDiscuss(); },
      });
      // Default the composer to the part you're currently reading.
      const here = rd.sections.find((x) => x.endPct > myPct) || rd.sections[rd.sections.length - 1];
      if (here && myPct > 0) sectionSelect.value = String(here.id);
    }
    if (filter !== 'all' && filter !== 'general') sectionSelect.value = filter;
    if (filter === 'general') sectionSelect.value = '';

    clear(tabBody,
      h('div.chips', { style: { marginBottom: '1rem' } },
        h(`button.chip${filter === 'all' ? '' : '.off'}`, { onclick: () => { filter = 'all'; renderDiscuss(); } }, 'Everything'),
        h(`button.chip${filter === 'general' ? '' : '.off'}`, { onclick: () => { filter = 'general'; renderDiscuss(); } }, 'General', h('span.n', rd.postCounts.general || 0)),
        rd.sections.map((s) => h(`button.chip${filter === String(s.id) ? '' : '.off'}`, { onclick: () => { filter = String(s.id); renderDiscuss(); } }, rd.myPct >= s.endPct ? '' : '🔒 ', s.title, h('span.n', rd.postCounts[s.id] || 0)))),
      lockedCount || reveal ? h('div.notice.small.row', { style: { marginBottom: '1rem' } },
        h('span.grow', reveal ? '⚠️ Showing everything, spoilers included.' : `🔒 ${plural(lockedCount, 'message')} hidden because ${lockedCount === 1 ? 'it’s' : 'they’re'} further along than you.`),
        h('button.btn.small', { onclick: async () => {
          if (!reveal && !(await confirmBox('Show spoilers?', 'You’ll see what people said about parts you haven’t read yet.', { yes: 'Show everything', danger: true }))) return;
          reveal = !reveal; renderDiscuss();
        } }, reveal ? 'Hide spoilers again' : 'Show anyway')) : null,
      postList(visible, {
        reload: renderDiscuss, isOrganiser: rd.isOrganiser,
        label: (p) => (p.sectionId ? sectionName(p.sectionId) : p.atPct > 0 ? `${Math.round(p.atPct)}%` : null),
        onReply: (parentId, box) => replyComposer(box, async (text) => { await post(`/api/reads/${readId}/posts`, { body: text, parentId }); renderDiscuss(); }),
      }),
      discussComposer);
  }

  async function renderQuotes() {
    const quotes = await get(`/api/reads/${readId}/quotes${reveal ? '?reveal=1' : ''}`);
    clear(tabBody,
      h('form.card.stack-sm', { style: { marginBottom: '1rem' }, onsubmit: busy(async (e) => {
        const f = e.target;
        await post(`/api/reads/${readId}/quotes`, { text: f.text.value, page: f.page.value, note: f.note.value });
        f.reset(); toast('Quote saved ❝'); renderQuotes();
      }) },
      h('h3', 'Save a line you loved'),
      h('textarea', { name: 'text', required: true, placeholder: 'Type or paste the passage…', rows: 3, 'aria-label': 'Quote' }),
      h('div.row', h('input', { name: 'page', type: 'number', min: 0, placeholder: 'Page', style: { width: '7rem' }, 'aria-label': 'Page' }), h('input.grow', { name: 'note', placeholder: 'Why it stuck with you (optional)', style: { flex: 1 }, 'aria-label': 'Note' }), h('button.btn.primary', { type: 'submit' }, 'Save'))),
      quotes.length ? h('div.stack-sm', quotes.map((q) => q.locked
        ? h('div.card.flat.muted.small', `🔒 A quote from page ${q.page ?? '?'} (${Math.round(q.atPct)}%) — unlocks when you get there.`)
        : h('div.card.quote-card',
          h('div', `“${q.text}”`),
          q.note ? h('p.small', { style: { fontFamily: 'var(--sans)', marginTop: '.5rem' } }, q.note) : null,
          h('div.row.small.muted', { style: { fontFamily: 'var(--sans)', marginTop: '.4rem' } }, avatar(q.user, 'sm'), q.user.displayName, q.page != null ? ` · p. ${q.page}` : '', ` · ${ago(q.createdAt)}`,
            q.mine || rd.isOrganiser ? h('button.btn.ghost.small', { onclick: busy(async () => { await del(`/api/quotes/${q.id}`); renderQuotes(); }) }, 'Remove') : null))))
        : h('div.empty', h('span.big', '❝'), 'No quotes yet. Found a great line? Save it here.'));
  }

  async function renderQuestions() {
    const qs = await get(`/api/reads/${readId}/questions`);
    const open = qs.filter((q) => !q.discussed);
    const done = qs.filter((q) => q.discussed);
    const item = (q) => h('li.row',
      h('label.check.grow', h('input', { type: 'checkbox', checked: q.discussed, onchange: busy(async (e) => { await patch(`/api/questions/${q.id}`, { discussed: e.target.checked }); renderQuestions(); }) }), h('span', q.text, h('span.hint', `from ${q.displayName || 'a former member'}`))),
      q.mine || rd.isOrganiser ? h('button.btn.ghost.small', { 'aria-label': 'Remove question', onclick: busy(async () => { await del(`/api/questions/${q.id}`); renderQuestions(); }) }, '✕') : null);
    clear(tabBody,
      h('p.muted.small', 'Collect questions for the meeting. Tick them off as you talk about them.'),
      h('form.row', { style: { marginBottom: '1rem' }, onsubmit: busy(async (e) => { await post(`/api/reads/${readId}/questions`, { text: e.target.text.value }); e.target.reset(); renderQuestions(); }) },
        h('input.grow', { name: 'text', required: true, placeholder: 'Add a question for the group…', style: { flex: 1 }, 'aria-label': 'New question' }), h('button.btn.primary', { type: 'submit' }, 'Add')),
      h('button.btn.small', { style: { marginBottom: '1rem' }, onclick: () => starterQuestions() }, '💡 Need ideas? Browse starter questions'),
      open.length ? h('ul.list.card', open.map(item)) : h('div.empty', 'No questions yet.'),
      done.length ? h('details', { style: { marginTop: '1rem' } }, h('summary', `Discussed (${done.length})`), h('ul.list.card', done.map(item))) : null);
  }

  async function starterQuestions() {
    const bank = await get('/api/question-bank');
    await modal('Starter questions', (close) => {
      const picked = new Set();
      return h('div.stack',
        h('p.small.muted', 'Tick any you like and add them to this book’s list.'),
        Object.entries(bank).map(([group, list]) => h('div', h('h3', group), list.map((q) => h('label.check', { style: { marginBottom: '.4rem' } }, h('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? picked.add(q) : picked.delete(q)) }), h('span', { style: { fontWeight: 400 } }, q))))),
        h('div.form-actions', h('button.btn', { onclick: () => close() }, 'Cancel'), h('button.btn.primary', { onclick: busy(async () => {
          if (picked.size) await post(`/api/reads/${readId}/questions`, { texts: [...picked] });
          close(); renderQuestions();
        }) }, 'Add selected')));
    }, { wide: true });
  }

  await load();
  page.append(head, progressBox, tabsEl, tabBody);
  await renderTab();

  // Live updates — but never wipe out something you're in the middle of typing.
  const typing = () => {
    const a = document.activeElement;
    return a && tabBody.contains(a) && a.matches('input, textarea') && !(discussComposer && discussComposer.contains(a)) && a.value;
  };
  onLive((e) => e.clubId === club.id && e.scope === `posts:${readId}` && tab === 'discuss' && !typing(), renderDiscuss);
  onLive((e) => e.clubId === club.id && e.scope === `quotes:${readId}` && tab === 'quotes' && !typing(), renderQuotes);
  onLive((e) => e.clubId === club.id && e.scope === `questions:${readId}` && tab === 'questions' && !typing(), renderQuestions);
  onLive((e) => e.clubId === club.id && (e.scope === `progress:${readId}` || e.scope === 'reads' || e.scope === 'reviews'), load);
}
