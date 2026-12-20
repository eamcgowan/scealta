// Home: everything happening across your clubs at a glance.
import { h, clear, get, post, busy, field, toast, fmtDateTime, until, plural } from '../lib.js';
import { S, onLive } from '../store.js';
import { cover, bar, ring } from '../components.js';

function greeting() {
  const hr = new Date().getHours();
  return hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
}

export async function home(view) {
  const body = h('div');
  const render = async () => {
    const [d, clubs] = await Promise.all([get('/api/dashboard'), get('/api/clubs')]);
    clear(body);
    body.append(h('div.row.between.top',
      h('div', h('h1', `${greeting()}, ${S.me.displayName.split(' ')[0]}`), h('p.muted', d.clubs.length ? 'Here’s what’s happening in your book clubs.' : 'Let’s get you into a book club.')),
      h('a.card.flat.link.row', { href: '#/shelf', style: { padding: '.6rem 1rem' } },
        ring(d.goal.done, d.goal.target),
        h('div', h('b', `${d.goal.year} reading`), h('div.small.muted', d.goal.target ? `${d.goal.done} of ${d.goal.target} books` : 'Set a goal on My shelf')))));

    // Things that need you
    const todo = [];
    for (const c of d.clubs) {
      for (const p of c.openPolls) if (!p.voted) todo.push(h('a.notice.row', { href: `#/club/${c.id}/vote`, style: { textDecoration: 'none', color: 'inherit' } }, '🗳️', h('span.grow', h('b', c.name), ` — vote on “${p.title}”`), h('span.btn.small.primary', 'Vote')));
      if (c.nextMeeting && !c.nextMeeting.myRsvp) todo.push(h('a.notice.warm.row', { href: `#/club/${c.id}/meetings`, style: { textDecoration: 'none', color: 'inherit' } }, '📅', h('span.grow', h('b', c.name), ` — are you coming to “${c.nextMeeting.title}” ${until(c.nextMeeting.startsAt)}?`), h('span.btn.small', 'Reply')));
    }
    if (todo.length) body.append(h('div.stack-sm', { style: { margin: '1rem 0' } }, todo));

    body.append(h('div.section-title', h('h2', 'Your clubs'), h('a.btn.small', { href: '#/clubs/new' }, '＋ Start a club')));
    if (!d.clubs.length) {
      body.append(h('div.empty', h('span.big', '📖'), h('p', 'You’re not in a club yet.'), h('p.small', 'Got an invite link? Just open it. Or start your own club and invite friends.'), h('a.btn.primary', { href: '#/clubs/new' }, 'Start a club')));
    }
    body.append(h('div.grid', d.clubs.map((c) => h('a.card.link', { href: `#/club/${c.id}` },
      h('div.card-band', { style: { background: c.color } }),
      h('div.row.between', h('h3', { style: { margin: 0 } }, c.name), h('span.small.muted', plural(c.memberCount, 'member'))),
      c.current.length ? c.current.map((rd) => h('div.book-row', { style: { marginTop: '.8rem' } },
        cover(rd.book, 'sm'),
        h('div.grow',
          h('div', { style: { fontWeight: 600 } }, rd.book.title),
          h('div.small.muted', rd.book.authors),
          h('div', { style: { marginTop: '.4rem' } }, bar(rd.myPct)),
          h('div.tiny.muted', rd.myPct >= 100 ? 'You finished! 🎉' : `You: ${Math.round(rd.myPct)}% · ${rd.finishedCount}/${rd.memberCount} finished`))))
        : h('p.small.muted', { style: { marginTop: '.8rem' } }, 'No book chosen yet.'),
      c.nextMeeting ? h('div.small', { style: { marginTop: '.8rem' } }, '📅 ', h('b', fmtDateTime(c.nextMeeting.startsAt)), ` (${until(c.nextMeeting.startsAt)})`) : null))));

    if (d.reading.length) {
      body.append(h('div.section-title', h('h2', 'Also on your nightstand'), h('a.small', { href: '#/shelf' }, 'My shelf →')),
        h('div.grid.books', d.reading.map((b) => h('a.book-tile', { href: `#/book/${b.id}` }, cover(b), h('div.t', b.title), h('div.a', b.authors)))));
    }

    if (clubs.listed.length) {
      body.append(h('div.section-title', h('h2', 'Clubs you can join')),
        h('div.grid', clubs.listed.map((c) => h('div.card',
          h('div.card-band', { style: { background: c.color } }),
          h('h3', c.name), h('p.small.muted', c.description || ' '), h('div.row.between', h('span.small.muted', plural(c.members, 'member')),
            h('button.btn.small.primary', { onclick: busy(async () => { await post(`/api/clubs/${c.id}/join`); toast(`Welcome to ${c.name}!`); location.hash = `#/club/${c.id}`; }) }, 'Join'))))));
    }
  };
  await render();
  onLive((e) => e.type === 'club', render);
  view.append(body);
}

export async function newClub(view) {
  if (S.state.clubCreation === 'admins' && !S.me.isAdmin) {
    view.append(h('div.narrow.card.center', h('h2', 'Ask your site admin'), h('p', 'On this Scealta, only the site admin can start new clubs.'), h('a.btn', { href: '#/' }, 'Back home')));
    return;
  }
  view.append(h('div.narrow',
    h('h1', 'Start a club'),
    h('form.card.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      const { id } = await post('/api/clubs', { name: f.name.value, description: f.description.value, color: f.color.value, visibility: f.listed.checked ? 'listed' : 'private' });
      toast('Club created! Now invite your friends 🎉');
      location.hash = `#/club/${id}/members`;
    }) },
    field('Club name', h('input', { name: 'name', required: true, autofocus: true, placeholder: 'e.g. Sci-Fi Sundays' })),
    field('Description (optional)', h('textarea', { name: 'description', placeholder: 'What you read, how often you meet, where…' })),
    field('Club colour', h('input', { name: 'color', type: 'color', value: '#2f6f5e' })),
    h('label.check', h('input', { type: 'checkbox', name: 'listed' }), h('span', 'Let anyone on this Scealta find and join', h('span.hint', 'Leave off for a private, invite-only club.'))),
    h('div.form-actions', h('a.btn', { href: '#/' }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, 'Create club')))));
}
