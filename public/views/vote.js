// Votes: suggest books, pitch them, and pick fairly (ranked choice by default).
import { h, clear, get, post, del, busy, field, toast, modal, confirmBox, fmtDateTime, until, plural, fromLocalInput, toLocalInput } from '../lib.js';
import { S, onLive, isOrganiser } from '../store.js';
import { cover, avatar, pickBook } from '../components.js';
import { clubShell, scheduleModal } from './club.js';

const METHOD_HELP = {
  ranked: 'Tap your choices in order: 1st favourite, 2nd, and so on. If nobody gets more than half, the least popular choice drops out and those votes move to people’s next pick — until there’s a winner.',
  approval: 'Tick every choice you’d be happy with. Most ticks wins.',
  single: 'Pick just one.',
};

async function newPoll(club) {
  return modal('Start a vote', (close) => {
    const options = [];
    const list = h('div.stack-sm');
    let kind = 'book';
    const renderOptions = () => clear(list, options.map((o, i) => h('div.row.card.flat', { style: { padding: '.5rem' } },
      o.book ? cover(o.book, 'sm') : null, h('span.grow', o.label || o.book?.title), h('button.btn.ghost.small', { type: 'button', onclick: () => { options.splice(i, 1); renderOptions(); } }, '✕'))));
    const labelInput = h('input', { placeholder: 'Type a choice and press Add', 'aria-label': 'New choice' });
    const addLabel = () => { if (labelInput.value.trim()) { options.push({ label: labelInput.value.trim() }); labelInput.value = ''; renderOptions(); } };
    labelInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addLabel(); } });
    const dateInput = h('input', { type: 'datetime-local', 'aria-label': 'Date option' });
    const addBox = h('div');
    const renderAdd = () => clear(addBox,
      kind === 'book' ? h('button.btn', { type: 'button', onclick: async () => { const id = await pickBook('Add a book to the ballot'); if (id) { const { book } = await get(`/api/books/${id}`); options.push({ bookId: id, book }); renderOptions(); } } }, '＋ Add a book')
        : kind === 'date' ? h('div.row', dateInput, h('button.btn', { type: 'button', onclick: () => { if (dateInput.value) { options.push({ label: fmtDateTime(fromLocalInput(dateInput.value)) }); renderOptions(); } } }, 'Add date'))
          : h('div.row', labelInput, h('button.btn', { type: 'button', onclick: addLabel }, 'Add')));
    renderAdd();
    return h('form.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      const { id } = await post(`/api/clubs/${club.id}/polls`, {
        title: f.title.value, kind, method: f.method.value, allowNominations: f.nominations.checked, hideResults: f.hide.checked, anonymous: f.anon.checked,
        closesAt: f.closesAt.value ? fromLocalInput(f.closesAt.value) : null,
        options: options.map((o) => (o.bookId ? { bookId: o.bookId } : { label: o.label })),
      });
      toast('Vote started! Everyone’s been told 🗳️');
      close(id);
    }) },
    field('What are we deciding?', h('select', { onchange: (e) => { kind = e.target.value; const t = e.target.form.title; if (!t.dataset.touched) t.value = { book: 'What should we read next?', date: 'When should we meet?', general: '' }[kind]; renderAdd(); } },
      h('option', { value: 'book' }, '📚 Our next book'), h('option', { value: 'date' }, '📅 A meeting date'), h('option', { value: 'general' }, '💬 Something else'))),
    field('Question', h('input', { name: 'title', required: true, value: 'What should we read next?', oninput: (e) => { e.target.dataset.touched = '1'; } })),
    h('div', h('label', 'Choices'), list, h('div', { style: { marginTop: '.5rem' } }, addBox)),
    h('label.check', h('input', { type: 'checkbox', name: 'nominations', checked: true }), h('span', 'Members can add their own suggestions')),
    field('How do people vote?', h('select', { name: 'method' },
      h('option', { value: 'ranked' }, 'Rank favourites (fairest — recommended)'), h('option', { value: 'approval' }, 'Tick all you like'), h('option', { value: 'single' }, 'Pick one'))),
    h('label.check', h('input', { type: 'checkbox', name: 'hide', checked: true }), h('span', 'Hide results until the vote closes', h('span.hint', 'So nobody just follows the crowd'))),
    h('label.check', h('input', { type: 'checkbox', name: 'anon', checked: true }), h('span', 'Secret ballot', h('span.hint', 'Nobody sees who voted for what'))),
    field('Close automatically (optional)', h('input', { name: 'closesAt', type: 'datetime-local', value: toLocalInput(new Date(Date.now() + 7 * 864e5).toISOString()) }), 'Leave empty to close it yourself'),
    h('div.form-actions', h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, 'Start vote')));
  });
}

function pollCard(p, club, reload) {
  const picks = [...p.myVotes];
  const open = p.status === 'open';
  const optionsBox = h('div.stack-sm');
  const submit = h('button.btn.primary', { onclick: busy(async () => { await post(`/api/polls/${p.id}/vote`, { optionIds: picks }); toast(picks.length ? 'Vote saved! You can change it until it closes.' : 'Vote cleared.'); reload(); }) }, p.myVotes.length ? 'Update my vote' : 'Cast my vote');
  const maxVotes = Math.max(1, ...p.options.map((o) => o.votes || 0));

  const renderOptions = () => clear(optionsBox, p.options.map((o) => {
    const idx = picks.indexOf(o.id);
    const isWinner = p.winners.includes(o.id);
    const tap = () => {
      if (!open) return;
      if (p.method === 'single') { picks.splice(0, picks.length, ...(idx >= 0 ? [] : [o.id])); }
      else if (idx >= 0) picks.splice(idx, 1); else picks.push(o.id);
      renderOptions();
    };
    return h('div', h(`button.option${idx >= 0 ? '.picked' : ''}${isWinner ? '.winner' : ''}`, { onclick: tap, disabled: !open, 'aria-pressed': String(idx >= 0) },
      open ? h('span.rank', p.method === 'ranked' ? (idx >= 0 ? String(idx + 1) : '') : idx >= 0 ? '✓' : '') : isWinner ? h('span', { style: { fontSize: '1.5rem' } }, '🏆') : null,
      o.book ? cover(o.book, 'sm') : null,
      h('div.grow',
        h('div', { style: { fontWeight: 600 } }, o.book ? o.book.title : o.label),
        o.book?.authors ? h('div.small.muted', o.book.authors) : null,
        o.pitch ? h('div.small', { style: { marginTop: '.2rem' } }, `“${o.pitch}”`) : null,
        o.nominatedBy ? h('div.tiny.muted', `suggested by ${o.nominatedBy}`) : null,
        p.showResults ? h('div', h('div.result-bar', h('span', { style: { width: `${((o.votes || 0) / maxVotes) * 100}%` } })), h('div.tiny.muted', `${plural(o.votes || 0, p.method === 'ranked' ? 'first-choice vote' : 'vote')}${o.voters?.length ? ` — ${o.voters.join(', ')}` : ''}`)) : null)),
    h('div.row', { style: { gap: '.3rem', marginTop: '.2rem', justifyContent: 'flex-end' } },
      o.book ? h('a.btn.ghost.small', { href: `#/book/${o.book.id}` }, 'About this book') : null,
      open && (o.mine || p.canManage) ? h('button.btn.ghost.small', { onclick: busy(async () => { await del(`/api/polls/${p.id}/options/${o.id}`); reload(); }) }, 'Remove') : null));
  }));
  renderOptions();

  const winnerOpt = p.options.find((o) => p.winners.length === 1 && o.id === p.winners[0]);
  return h('div.card.stack',
    h('div.row.between.top',
      h('div', h('h3', { style: { margin: 0 } }, p.title), h('div.small.muted', open ? (p.closesAt ? `Closes ${fmtDateTime(p.closesAt)} (${until(p.closesAt)})` : 'Open') : 'Closed', ` · ${plural(p.voters.length, 'person', 'people')} voted of ${p.memberCount}`)),
      h('span.chip', open ? '🟢 Open' : '🏁 Closed')),
    open ? h('p.small.muted', METHOD_HELP[p.method]) : null,
    open && p.hideResults ? h('p.tiny.muted', '🙈 Results stay hidden until the vote closes.') : null,
    p.options.length ? optionsBox : h('div.empty', 'No choices yet — add one!'),
    p.showResults && p.rounds.length > 1 ? h('details', h('summary.small', 'How the ranked count worked'), h('ol.small', p.rounds.map((r, i) => h('li', `Round ${i + 1}: `, Object.entries(r.counts).map(([id, n]) => `${p.options.find((o) => o.id === Number(id))?.book?.title || p.options.find((o) => o.id === Number(id))?.label}: ${n}`).join(' · '), r.eliminated.length ? h('span.muted', ` → dropped ${r.eliminated.map((id) => p.options.find((o) => o.id === id)?.book?.title || p.options.find((o) => o.id === id)?.label).join(', ')}`) : null)))) : null,
    p.voters.length ? h('div.row.small', h('span.muted', 'Voted:'), h('div.avatars', p.voters.slice(0, 12).map((v) => avatar(v, 'sm')))) : null,
    h('div.row', { style: { gap: '.4rem' } },
      open && p.options.length ? submit : null,
      open && p.myVotes.length ? h('button.btn.ghost.small', { onclick: () => { picks.length = 0; renderOptions(); } }, 'Clear my picks') : null,
      open && (p.allowNominations || p.canManage) ? h('button.btn', { onclick: () => nominate(p, reload) }, p.kind === 'book' ? '＋ Suggest a book' : '＋ Add a choice') : null,
      open && p.canManage ? h('button.btn.ghost.small', { onclick: busy(async () => { if (await confirmBox('Close the vote now?', 'Results will be shown to everyone.', { yes: 'Close vote' })) { await post(`/api/polls/${p.id}/close`); reload(); } }) }, 'Close now') : null,
      !open && p.canManage ? h('button.btn.ghost.small', { onclick: busy(async () => { await post(`/api/polls/${p.id}/reopen`); reload(); }) }, 'Reopen') : null,
      !open && winnerOpt?.book && isOrganiser(club) ? h('button.btn.primary', { onclick: busy(async () => { const id = await scheduleModal(club, winnerOpt.book.id); if (id) location.hash = `#/club/${club.id}/read/${id}`; }) }, `📖 Make “${winnerOpt.book.title}” our next read`) : null,
      p.canManage ? h('button.btn.ghost.small', { onclick: busy(async () => { if (await confirmBox('Delete this vote?', 'All its votes will be lost.', { yes: 'Delete', danger: true })) { await del(`/api/polls/${p.id}`); reload(); } }) }, '🗑') : null));
}

async function nominate(p, reload) {
  if (p.kind === 'book') {
    const bookId = await pickBook('Suggest a book');
    if (!bookId) return;
    const pitch = await modal('Sell it to us! (optional)', (close) => h('form.stack', { onsubmit: (e) => { e.preventDefault(); close(e.target.pitch.value); } },
      field('Why should we read it?', h('textarea', { name: 'pitch', placeholder: 'One or two sentences…', rows: 3 })),
      h('div.form-actions', h('button.btn', { type: 'button', onclick: () => close('') }, 'Skip'), h('button.btn.primary', { type: 'submit' }, 'Add it'))));
    try { await post(`/api/polls/${p.id}/options`, { bookId, pitch: pitch || '' }); toast('Added to the ballot!'); } catch (e) { toast(e.message, 'error'); }
  } else {
    const label = await modal('Add a choice', (close) => h('form.stack', { onsubmit: (e) => { e.preventDefault(); close(e.target.label.value); } },
      field('Choice', h('input', { name: 'label', required: true, autofocus: true })),
      h('div.form-actions', h('button.btn.primary', { type: 'submit' }, 'Add'))));
    if (!label) return;
    await post(`/api/polls/${p.id}/options`, { label });
  }
  reload();
}

export async function view(root, clubId) {
  const club = await clubShell(root, clubId, 'vote');
  const body = h('div.mid');
  root.append(body);
  const render = async () => {
    const polls = await get(`/api/clubs/${clubId}/polls`);
    const open = polls.filter((p) => p.status === 'open');
    const closed = polls.filter((p) => p.status === 'closed');
    clear(body,
      h('div.row.between', { style: { marginBottom: '1rem' } }, h('p.muted.small.grow', 'Pick books together, fairly. Anyone can start a vote.'), h('button.btn.primary', { onclick: busy(async () => { if (await newPoll(club)) render(); }) }, '＋ Start a vote')),
      open.length ? h('div.stack', open.map((p) => pollCard(p, club, render))) : h('div.empty', h('span.big', '🗳️'), 'No open votes right now.'),
      closed.length ? h('div', h('div.section-title', h('h2', 'Past votes')), h('div.stack', closed.map((p) => pollCard(p, club, render)))) : null);
  };
  await render();
  onLive((e) => e.clubId === club.id && e.scope === 'polls', render);
}
