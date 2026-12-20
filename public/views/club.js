// A club's home: what we're reading, chat, bookshelf, members and settings.
import { h, clear, get, post, patch, del, busy, field, toast, modal, confirmBox, copy, fmtDate, fmtDateTime, until, plural, toDateInput, fromLocalInput, md } from '../lib.js';
import { S, onLive, isOrganiser } from '../store.js';
import { cover, avatar, bar, stars, pickBook } from '../components.js';
import { postList, composer, replyComposer } from './posts.js';

/** Club header + tabs. Returns the club data. */
export async function clubShell(view, clubId, active) {
  const club = await get(`/api/clubs/${clubId}`);
  const tabs = [
    ['', '📖 Reading'], ['chat', '💬 Chat'], ['meetings', '📅 Meetings'], ['vote', '🗳️ Vote'],
    ['shelf', '📚 Bookshelf'], ['members', '👥 Members'],
  ];
  if (isOrganiser(club)) tabs.push(['settings', '⚙️ Settings']);
  view.append(
    h('div.club-head', { style: { background: `linear-gradient(135deg, ${club.color}, color-mix(in srgb, ${club.color} 70%, #000))` } },
      h('h1', club.name), club.description ? h('p', club.description) : null),
    h('nav.tabs', { 'aria-label': 'Club sections' }, tabs.map(([k, label]) => h(`a${k === active ? '.active' : ''}`, { href: `#/club/${club.id}${k ? '/' + k : ''}`, 'aria-current': k === active ? 'page' : null }, label))));
  return club;
}

// ---------- Choosing a book & schedule ----------
export async function scheduleModal(club, bookId, existing) {
  const book = existing?.book || (await get(`/api/books/${bookId}`)).book;
  return modal(existing ? 'Edit reading plan' : 'Set up the reading plan', (close) => {
    const today = new Date();
    const inMonth = new Date(Date.now() + 28 * 864e5);
    const sectionsBox = h('div.stack-sm');
    let custom = existing ? existing.sections.map((s) => ({ title: s.title, endPct: s.endPct, dueDate: s.dueDate })) : null;
    const renderCustom = () => {
      clear(sectionsBox);
      if (!custom) return;
      custom.forEach((s, i) => sectionsBox.append(h('div.row', { style: { gap: '.4rem' } },
        h('input', { value: s.title, 'aria-label': 'Part name', style: { flex: '2 1 10rem' }, oninput: (e) => { s.title = e.target.value; } }),
        h('input', { type: 'number', min: 0, max: 100, value: s.endPct, 'aria-label': 'Ends at percent', style: { width: '5.5rem' }, oninput: (e) => { s.endPct = Number(e.target.value); } }), h('span.small.muted', '%'),
        h('input', { type: 'date', value: toDateInput(s.dueDate), 'aria-label': 'Finish by', style: { width: '10rem' }, oninput: (e) => { s.dueDate = e.target.value ? fromLocalInput(e.target.value + 'T20:00') : null; } }),
        h('button.btn.ghost.small', { type: 'button', 'aria-label': 'Remove part', onclick: () => { custom.splice(i, 1); renderCustom(); } }, '✕'))));
      sectionsBox.append(h('button.btn.small', { type: 'button', onclick: () => { custom.push({ title: `Part ${custom.length + 1}`, endPct: 100, dueDate: null }); renderCustom(); } }, '＋ Add a part'));
    };
    const form = h('form.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      const payload = {
        status: f.status.value,
        startDate: f.startDate.value ? fromLocalInput(f.startDate.value + 'T09:00') : null,
        endDate: f.endDate.value ? fromLocalInput(f.endDate.value + 'T20:00') : null,
      };
      if (custom) payload.sections = custom;
      else payload.splitInto = Number(f.splitInto.value);
      if (existing) {
        if (!custom) {
          // Re-split evenly using the chosen number of parts.
          const n = Number(f.splitInto.value);
          payload.sections = Array.from({ length: n }, (_, i) => ({ title: n === 1 ? 'The whole book' : `Part ${i + 1}`, endPct: Math.round(((i + 1) / n) * 1000) / 10,
            dueDate: payload.startDate && payload.endDate ? new Date(new Date(payload.startDate).getTime() + ((new Date(payload.endDate) - new Date(payload.startDate)) * (i + 1)) / n).toISOString() : null }));
        }
        await patch(`/api/reads/${existing.id}`, payload);
        toast('Reading plan updated.');
        close(existing.id);
      } else {
        const { id } = await post(`/api/clubs/${club.id}/reads`, { bookId, ...payload });
        toast(payload.status === 'current' ? 'Happy reading! 📖' : 'Added to the list.');
        close(id);
      }
    }) },
    h('div.book-row', cover(book, 'sm'), h('div', h('div.book-title', book.title), h('div.muted', book.authors), book.pages ? h('div.small.muted', `${book.pages} pages`) : null)),
    field('When?', h('select', { name: 'status' },
      h('option', { value: 'current', selected: !existing || existing.status === 'current' }, 'We’re reading it now'),
      h('option', { value: 'upcoming', selected: existing?.status === 'upcoming' }, 'Coming up next'),
      h('option', { value: 'finished', selected: existing?.status === 'finished' }, 'We already read it (for the history)'))),
    h('div.two',
      field('Start', h('input', { type: 'date', name: 'startDate', value: existing ? toDateInput(existing.startDate) : toDateInput(today.toISOString()) })),
      field('Finish by', h('input', { type: 'date', name: 'endDate', value: existing ? toDateInput(existing.endDate) : toDateInput(inMonth.toISOString()) }))),
    field('Break it into parts', h('select', { name: 'splitInto', onchange: () => { custom = null; renderCustom(); } },
      [1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => h('option', { value: n, selected: existing ? existing.sections.length === n : n === 4 }, n === 1 ? 'One part (the whole book)' : `${n} equal parts`))),
    'Each part gets its own spoiler-safe discussion and a due date, spread evenly between start and finish.'),
    h('div', h('button.btn.ghost.small', { type: 'button', onclick: () => { custom = custom || (existing ? existing.sections.map((s) => ({ ...s })) : [{ title: 'Chapters 1–5', endPct: 25, dueDate: null }, { title: 'Chapters 6–10', endPct: 50, dueDate: null }, { title: 'Chapters 11–15', endPct: 75, dueDate: null }, { title: 'To the end', endPct: 100, dueDate: null }]); renderCustom(); } }, '✏️ Name the parts myself (e.g. by chapter)'), sectionsBox),
    h('div.form-actions', h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, existing ? 'Save' : 'Add book')));
    return form;
  });
}

export async function chooseBook(club) {
  const bookId = await pickBook('Which book?');
  if (!bookId) return null;
  return scheduleModal(club, bookId);
}

// ---------- Overview ----------
export async function overview(view, clubId) {
  const club = await clubShell(view, clubId, '');
  const body = h('div');
  view.append(body);
  const render = async () => {
    const c = await get(`/api/clubs/${clubId}`);
    clear(body);
    const org = isOrganiser(c);
    body.append(h('div.section-title', h('h2', 'Reading now'), org ? h('button.btn.small.primary', { onclick: busy(async () => { const id = await chooseBook(c); if (id) location.hash = `#/club/${c.id}/read/${id}`; }) }, '＋ Choose a book') : null));
    if (!c.current.length) {
      body.append(h('div.empty', h('span.big', '📖'), h('p', 'No book chosen yet.'),
        org ? h('div.row', { style: { justifyContent: 'center' } },
          h('button.btn.primary', { onclick: busy(async () => { const id = await chooseBook(c); if (id) location.hash = `#/club/${c.id}/read/${id}`; }) }, 'Pick a book'),
          h('a.btn', { href: `#/club/${c.id}/vote` }, 'Let the club vote'))
          : h('p.small', 'Your organiser will pick one soon — or suggest one in the Vote tab.')));
    }
    for (const rd of c.current) {
      const nextDue = rd.sections.find((s) => s.dueDate && s.endPct > rd.myPct);
      body.append(h('a.card.link', { href: `#/club/${c.id}/read/${rd.id}`, style: { marginBottom: '1rem' } },
        h('div.book-row',
          cover(rd.book, 'md'),
          h('div.grow.stack-sm',
            h('div.book-title', rd.book.title), h('div.muted', rd.book.authors),
            h('div', bar(rd.myPct)),
            h('div.small', rd.myPct >= 100 ? '✅ You finished!' : `You’re ${Math.round(rd.myPct)}% through`, h('span.muted', ` · ${rd.finishedCount} of ${rd.memberCount} finished`)),
            nextDue ? h('div.small', '🎯 Next: ', h('b', nextDue.title), ` by ${fmtDate(nextDue.dueDate)} (${until(nextDue.dueDate)})`) : null,
            h('span.btn.small.primary', { style: { alignSelf: 'flex-start' } }, 'Open discussion →')))));
    }

    if (c.nextMeeting) {
      const m = c.nextMeeting;
      body.append(h('div.section-title', h('h2', 'Next meeting'), h('a.small', { href: `#/club/${c.id}/meetings` }, 'All meetings →')),
        h('a.card.link.row', { href: `#/club/${c.id}/meetings` },
          h('div.grow', h('h3', m.title), h('div', '📅 ', fmtDateTime(m.startsAt), h('span.muted', ` (${until(m.startsAt)})`)), m.location ? h('div', '📍 ', m.location) : null, m.videoUrl ? h('div', '💻 Online link available') : null),
          h('div.center', h('div', { style: { fontSize: '1.6rem', fontWeight: 700 } }, m.going), h('div.tiny.muted', 'going'), m.myRsvp ? h('div.chip', { style: { marginTop: '.3rem' } }, m.myRsvp === 'yes' ? '✓ You’re going' : m.myRsvp) : h('div.chip.warm', { style: { marginTop: '.3rem' } }, 'Reply!'))));
    }

    if (c.upcoming.length) {
      body.append(h('div.section-title', h('h2', 'Coming up')),
        h('div.stack-sm', c.upcoming.map((rd) => h('div.card.flat.row',
          cover(rd.book, 'sm'),
          h('div.grow', h('a', { href: `#/book/${rd.book.id}`, style: { fontWeight: 600 } }, rd.book.title), h('div.small.muted', rd.book.authors), rd.startDate ? h('div.small', `Starts ${fmtDate(rd.startDate)}`) : null),
          org ? h('div.row', { style: { gap: '.3rem' } },
            h('button.btn.small.primary', { onclick: busy(async () => { await patch(`/api/reads/${rd.id}`, { status: 'current' }); toast('Started! 📖'); render(); }) }, 'Start now'),
            h('button.btn.small', { onclick: busy(async () => { if (await scheduleModal(c, rd.book.id, rd)) render(); }) }, 'Plan'),
            h('button.btn.small.ghost', { onclick: busy(async () => { if (await confirmBox('Remove from list?', `Take “${rd.book.title}” off the upcoming list?`, { yes: 'Remove', danger: true })) { await del(`/api/reads/${rd.id}`); render(); } }) }, '✕'))
            : null))));
    }

    if (c.guidelines) body.append(h('div.section-title', h('h2', 'Club guidelines')), h('div.card.flat', { html: md(c.guidelines) }));
  };
  await render();
  onLive((e) => e.clubId === club.id && ['reads', 'meetings', 'club', 'polls'].some((s) => String(e.scope).startsWith(s)), render);
}

// ---------- Chat ----------
export async function chat(view, clubId) {
  const club = await clubShell(view, clubId, 'chat');
  const list = h('div');
  const load = async () => {
    const { posts } = await get(`/api/clubs/${clubId}/posts`);
    clear(list, postList(posts, {
      reload: load, isOrganiser: isOrganiser(club),
      onReply: (parentId, box) => replyComposer(box, async (text) => { await post(`/api/clubs/${clubId}/posts`, { body: text, parentId }); load(); }),
    }));
  };
  await load();
  view.append(h('div.mid',
    h('p.muted.small', 'General chat for anything — not just the book. Talking about the current book? Use its discussion page so spoilers stay hidden.'),
    list,
    composer({ placeholder: `Message ${club.name}…`, onSend: async (text) => { await post(`/api/clubs/${clubId}/posts`, { body: text }); await load(); window.scrollTo(0, document.body.scrollHeight); } })));
  onLive((e) => e.clubId === club.id && e.scope === 'chat', load);
}

// ---------- Bookshelf / history ----------
export async function bookshelf(view, clubId) {
  const club = await clubShell(view, clubId, 'shelf');
  const [c, stats] = await Promise.all([get(`/api/clubs/${clubId}`), get(`/api/clubs/${clubId}/stats`)]);
  const org = isOrganiser(club);
  view.append(
    h('div.grid', { style: { gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' } },
      [['📚', stats.booksRead, 'books read together'], ['📄', stats.pagesRead.toLocaleString(), 'pages'], ['📅', stats.pastMeetings, 'meetings held'], ['👥', c.members.length, 'members']]
        .map(([i, n, l]) => h('div.card.center', h('div', { style: { fontSize: '1.5rem' } }, i), h('div', { style: { fontSize: '1.6rem', fontWeight: 700, fontFamily: 'var(--serif)' } }, n), h('div.small.muted', l)))),
    h('div.section-title', h('h2', 'Books we’ve read'), h('div.row',
      org ? h('button.btn.small', { onclick: busy(async () => { const id = await chooseBook(club); if (id) location.reload(); }) }, '＋ Add a past book') : null,
      h('a.btn.small', { href: `/api/clubs/${clubId}/export`, download: '' }, '⬇ Export club data'))),
    c.finished.length
      ? h('div.grid.books', c.finished.map((rd) => h('a.book-tile', { href: `#/club/${clubId}/read/${rd.id}` }, cover(rd.book), h('div.t', rd.book.title), h('div.a', rd.book.authors), rd.clubRating ? h('div', stars(rd.clubRating), h('span.tiny.muted', ` ${rd.clubRating}`)) : null, rd.endDate ? h('div.tiny.muted', fmtDate(rd.endDate, { month: 'short', year: 'numeric' })) : null)))
      : h('div.empty', h('span.big', '📚'), 'Finished books will collect here, with the club’s ratings.'),
    stats.finished.some((f) => f.rating) ? h('div', h('div.section-title', h('h2', 'Club favourites')),
      h('div.card', [...stats.finished].filter((f) => f.rating).sort((a, b) => b.rating - a.rating).slice(0, 8).map((f, i) => h('div.hbar', { style: { gridTemplateColumns: '1.5rem 1fr auto' } }, h('b', `${i + 1}.`), h('a', { href: `#/book/${f.bookId}` }, f.title), stars(f.rating))))) : null,
    h('div.grid', { style: { marginTop: '1.5rem' } },
      stats.voices.length ? h('div.card', h('h3', 'Most talkative 💬'), stats.voices.map((v) => h('div.hbar', h('span', v.name), bar((v.posts / stats.voices[0].posts) * 100), h('span.small', v.posts)))) : null,
      stats.attendance.length ? h('div.card', h('h3', 'Most meetings attended'), stats.attendance.slice(0, 8).map((a) => h('div.hbar', h('span', a.name), bar((a.yes / Math.max(1, stats.pastMeetings)) * 100, true), h('span.small', a.yes)))) : null,
      stats.moods.length ? h('div.card', h('h3', 'Our reading moods'), h('div.chips', stats.moods.map(([m, n]) => h('span.chip', m, h('span.n', n))))) : null));
}

// ---------- Members & invites ----------
export async function members(view, clubId) {
  const club = await clubShell(view, clubId, 'members');
  const body = h('div');
  view.append(body);
  const render = async () => {
    const c = await get(`/api/clubs/${clubId}`);
    const org = isOrganiser(c);
    clear(body);
    const base = S.state.baseUrl || location.origin;
    if (org) {
      const inv = c.invites[0];
      body.append(h('div.card.stack', { style: { marginBottom: '1.5rem' } },
        h('h2', '✉️ Invite people'),
        h('p', 'Send this link to anyone you want in the club — by text, email, WhatsApp, anything. They’ll make an account and land right in the club.'),
        inv ? h('div.copybox', h('input', { readonly: true, value: `${base}/#/join/${inv.code}`, 'aria-label': 'Invite link', onclick: (e) => e.target.select() }), h('button.btn.primary', { onclick: () => copy(`${base}/#/join/${inv.code}`) }, 'Copy')) : h('p.muted', 'No invite link yet.'),
        /localhost|127\.0\.0\.1/.test(base) ? h('p.notice.warm.small', '⚠️ This link says “localhost”, which only works on this computer. ', S.me.isAdmin ? h('a', { href: '#/admin' }, 'See how to share Scealta with others →') : 'Ask your site admin for the shareable address.') : null,
        h('details', h('summary.small', 'More invite options'), h('div.stack-sm', { style: { marginTop: '.75rem' } },
          c.invites.map((i) => h('div.row.small', h('code.kbd', i.code), h('span.muted.grow', `${plural(i.uses, 'use')}${i.maxUses ? ` of ${i.maxUses}` : ''}${i.expiresAt ? ` · expires ${fmtDate(i.expiresAt)}` : ''}`),
            h('button.btn.small', { onclick: () => copy(`${base}/#/join/${i.code}`) }, 'Copy'),
            h('button.btn.small.ghost', { onclick: busy(async () => { await del(`/api/clubs/${clubId}/invites/${i.code}`); render(); }) }, 'Turn off'))),
          h('form.row', { onsubmit: busy(async (e) => { await post(`/api/clubs/${clubId}/invites`, { maxUses: e.target.maxUses.value, expiresInDays: e.target.days.value }); toast('New invite link made.'); render(); }) },
            h('select', { name: 'maxUses', style: { width: 'auto' }, 'aria-label': 'Uses' }, h('option', { value: 0 }, 'Unlimited uses'), h('option', { value: 1 }, 'One person'), h('option', { value: 5 }, '5 people'), h('option', { value: 20 }, '20 people')),
            h('select', { name: 'days', style: { width: 'auto' }, 'aria-label': 'Expires' }, h('option', { value: 0 }, 'Never expires'), h('option', { value: 1 }, '1 day'), h('option', { value: 7 }, '1 week'), h('option', { value: 30 }, '1 month')),
            h('button.btn.small', { type: 'submit' }, 'Make a new link'))))));
    }
    const rotation = await get(`/api/clubs/${clubId}/host-suggestion`);
    body.append(h('div.section-title', h('h2', `Members (${c.members.length})`)),
      h('ul.list.card', c.members.map((m) => h('li.row',
        avatar(m, 'lg'),
        h('div.grow', h('b', m.displayName), m.role !== 'member' ? h('span.chip', { style: { marginLeft: '.4rem' } }, m.role === 'owner' ? '👑 owner' : '⭐ organiser') : null, h('div.small.muted', `@${m.username} · joined ${fmtDate(m.joinedAt)}`), m.bio ? h('div.small', m.bio) : null),
        org && m.id !== S.me.id ? h('div.row', { style: { gap: '.3rem' } },
          m.role === 'member' ? h('button.btn.small', { onclick: busy(async () => { await patch(`/api/clubs/${clubId}/members/${m.id}`, { role: 'admin' }); render(); }) }, 'Make organiser') : null,
          m.role === 'admin' ? h('button.btn.small', { onclick: busy(async () => { await patch(`/api/clubs/${clubId}/members/${m.id}`, { role: 'member' }); render(); }) }, 'Make member') : null,
          c.myRole === 'owner' && m.role !== 'owner' ? h('button.btn.small.ghost', { onclick: busy(async () => { if (await confirmBox('Hand over the club?', `${m.displayName} will become the owner, and you’ll become an organiser.`, { yes: 'Make owner' })) { await patch(`/api/clubs/${clubId}/members/${m.id}`, { role: 'owner' }); render(); } }) }, 'Make owner') : null,
          m.role !== 'owner' ? h('button.btn.small.danger', { onclick: busy(async () => { if (await confirmBox('Remove member?', `Remove ${m.displayName} from ${c.name}?`, { yes: 'Remove', danger: true })) { await del(`/api/clubs/${clubId}/members/${m.id}`); render(); } }) }, 'Remove') : null) : null))),
      rotation.rotation.length > 1 ? h('div', h('div.section-title', h('h2', 'Hosting turns')),
        h('div.card', h('p.small.muted', 'Who should host next? People who hosted least recently are at the top.'),
          h('ol', rotation.rotation.map((r) => h('li', h('b', r.displayName), h('span.small.muted', r.lastHosted ? ` — last hosted ${fmtDate(r.lastHosted)} (${plural(r.timesHosted, 'time')})` : ' — hasn’t hosted yet')))))) : null,
      c.myRole !== 'owner' ? h('div', { style: { marginTop: '2rem' } }, h('button.btn.danger', { onclick: busy(async () => {
        if (await confirmBox('Leave this club?', `You can rejoin later with an invite link.`, { yes: 'Leave club', danger: true })) { await del(`/api/clubs/${clubId}/members/${S.me.id}`); toast('You left the club.'); location.hash = '#/'; }
      }) }, 'Leave club')) : null);
  };
  await render();
  onLive((e) => e.clubId === club.id && e.scope === 'members', render);
}

// ---------- Settings ----------
export async function settings(view, clubId) {
  const c = await clubShell(view, clubId, 'settings');
  if (!isOrganiser(c)) { view.append(h('p', 'Only organisers can change settings.')); return; }
  view.append(h('div.mid.stack',
    h('form.card.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      await patch(`/api/clubs/${clubId}`, { name: f.name.value, description: f.description.value, color: f.color.value, visibility: f.listed.checked ? 'listed' : 'private', guidelines: f.guidelines.value, defaultLocation: f.defaultLocation.value, defaultVideoUrl: f.defaultVideoUrl.value });
      toast('Saved.');
      location.reload();
    }) },
    h('h2', 'Club details'),
    field('Name', h('input', { name: 'name', value: c.name, required: true })),
    field('Description', h('textarea', { name: 'description', value: c.description })),
    field('Colour', h('input', { name: 'color', type: 'color', value: c.color })),
    h('label.check', h('input', { type: 'checkbox', name: 'listed', checked: c.visibility === 'listed' }), h('span', 'Anyone on this Scealta can find and join', h('span.hint', 'Off = invite link only.'))),
    field('Club guidelines (optional)', h('textarea', { name: 'guidelines', value: c.guidelines, placeholder: 'e.g. Be kind. Mark spoilers. Snacks rotate with hosting.' }), 'Shown on the club’s Reading page.'),
    h('div.two',
      field('Usual meeting place', h('input', { name: 'defaultLocation', value: c.defaultLocation, placeholder: 'e.g. Main St Library, Room 2' })),
      field('Usual video link', h('input', { name: 'defaultVideoUrl', value: c.defaultVideoUrl, placeholder: 'https://meet.jit.si/…' }), 'Any video tool works: Jitsi, Zoom, Meet, Teams…')),
    h('div.form-actions', h('button.btn.primary', { type: 'submit' }, 'Save'))),

    h('form.card.stack', { onsubmit: busy(async (e) => { await patch(`/api/clubs/${clubId}`, { webhookUrl: e.target.webhookUrl.value }); toast('Saved.'); }) },
      h('h2', '🔗 Post club news to Discord, Slack & more'),
      h('p.small', 'Already chat somewhere else? Paste a “webhook” link and Scealta will post new books, meetings, reminders and vote results there too.'),
      field('Webhook link', h('input', { name: 'webhookUrl', value: c.webhookUrl || '', placeholder: 'https://discord.com/api/webhooks/…' }), 'Discord: Server Settings → Integrations → Webhooks → New → Copy URL. Slack: “Incoming Webhooks” app.'),
      h('div.form-actions',
        h('button.btn', { type: 'button', onclick: busy(async () => { await post(`/api/clubs/${clubId}/test-webhook`); toast('Test message sent!'); }) }, 'Send a test'),
        h('button.btn.primary', { type: 'submit' }, 'Save'))),

    h('div.card.stack',
      h('h2', 'Your data'),
      h('p.small', 'Everything your club has made — books, discussions, quotes, meetings, votes — in one file. It’s yours.'),
      h('a.btn', { href: `/api/clubs/${clubId}/export`, download: '' }, '⬇ Download club data')),

    c.myRole === 'owner' ? h('form.card.stack', { style: { borderColor: 'var(--danger)' }, onsubmit: busy(async (e) => {
      if (!(await confirmBox('Delete forever?', `This deletes ${c.name} and all its discussions, meetings and votes. There is no undo.`, { yes: 'Delete club', danger: true }))) return;
      await del(`/api/clubs/${clubId}`, { confirmName: e.target.confirmName.value });
      toast('Club deleted.');
      location.hash = '#/';
    }) },
    h('h2', { style: { color: 'var(--danger)' } }, 'Delete club'),
    field(`Type “${c.name}” to confirm`, h('input', { name: 'confirmName', required: true })),
    h('div.form-actions', h('button.btn.danger', { type: 'submit' }, 'Delete this club'))) : null));
}
