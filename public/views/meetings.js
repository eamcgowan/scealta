// Meetings: plan them, RSVP, see who's bringing what, add them to your calendar.
import { h, clear, get, post, patch, del, busy, field, toast, modal, confirmBox, fmtDateTime, fmtTime, until, toLocalInput, fromLocalInput, md, plural } from '../lib.js';
import { S, onLive, isOrganiser } from '../store.js';
import { avatar } from '../components.js';
import { clubShell } from './club.js';

function dateBlock(iso) {
  const d = new Date(iso);
  return h('div.date-block', { 'aria-hidden': 'true' },
    h('div.m', d.toLocaleDateString(undefined, { month: 'short' })),
    h('div.d', d.getDate()),
    h('div.w', d.toLocaleDateString(undefined, { weekday: 'short' })));
}

async function meetingForm(club, existing) {
  const [suggestion, c] = await Promise.all([get(`/api/clubs/${club.id}/host-suggestion`), get(`/api/clubs/${club.id}`)]);
  const reads = [...c.current, ...c.upcoming];
  return modal(existing ? 'Edit meeting' : 'Plan a meeting', (close) => {
    const defaultStart = (() => { const d = new Date(Date.now() + 14 * 864e5); d.setHours(19, 0, 0, 0); return d.toISOString(); })();
    const m = existing || {};
    return h('form.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      const payload = {
        title: f.title.value, startsAt: fromLocalInput(f.startsAt.value), durationMin: f.durationMin.value,
        location: f.location.value, videoUrl: f.videoUrl.value, notes: f.notes.value,
        hostId: f.hostId.value || null, readId: f.readId.value || null, capacity: f.capacity.value || 0,
      };
      if (existing) { await patch(`/api/meetings/${existing.id}`, payload); toast('Meeting updated. Everyone’s been told.'); }
      else { await post(`/api/clubs/${club.id}/meetings`, { ...payload, repeatMonthly: f.repeat.value }); toast('Meeting planned! Everyone’s been invited 📅'); }
      close(true);
    }) },
    field('What is it?', h('input', { name: 'title', required: true, value: m.title || (reads[0] ? `Discussing “${reads[0].book.title}”` : 'Book club meeting') })),
    h('div.two',
      field('When', h('input', { name: 'startsAt', type: 'datetime-local', required: true, value: toLocalInput(m.startsAt || defaultStart) })),
      field('How long', h('select', { name: 'durationMin' }, [[60, '1 hour'], [90, '1½ hours'], [120, '2 hours'], [180, '3 hours']].map(([v, l]) => h('option', { value: v, selected: (m.durationMin || 90) === v }, l))))),
    h('div.two',
      field('Where (optional)', h('input', { name: 'location', value: m.location ?? c.defaultLocation, placeholder: 'e.g. Aoife’s house' })),
      field('Video link (optional)', h('input', { name: 'videoUrl', value: m.videoUrl ?? c.defaultVideoUrl, placeholder: 'https://…' }), 'For people joining online')),
    h('div.two',
      field('Host', h('select', { name: 'hostId' }, h('option', { value: '' }, 'No host'),
        c.members.map((u) => h('option', { value: u.id, selected: existing ? m.host?.id === u.id : suggestion.suggestion?.id === u.id }, u.displayName + (suggestion.suggestion?.id === u.id ? ' (their turn!)' : ''))))),
      field('Which book?', h('select', { name: 'readId' }, h('option', { value: '' }, 'Not about one book'),
        [...reads, ...c.finished.slice(0, 5)].map((r) => h('option', { value: r.id, selected: existing ? m.read?.id === r.id : reads[0]?.id === r.id }, r.book.title))))),
    field('Notes (optional)', h('textarea', { name: 'notes', value: m.notes || '', placeholder: 'Parking, snacks, what to read by then…' })),
    h('div.two',
      field('Space limit', h('input', { name: 'capacity', type: 'number', min: 0, value: m.capacity || '', placeholder: 'No limit' }), 'Extra people go on a waitlist'),
      existing ? h('div') : field('Repeat', h('select', { name: 'repeat' }, h('option', { value: 0 }, 'Just once'), [2, 3, 5, 11].map((n) => h('option', { value: n }, `Every month, ${n} more times`))))),
    h('div.form-actions', h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, existing ? 'Save' : 'Plan it')));
  });
}

function meetingCard(m, club, reload, past) {
  const org = isOrganiser(club);
  const canEdit = org || m.host?.id === S.me.id;
  const mine = m.myRsvp?.status;
  const bringing = h('input', { value: m.myRsvp?.bringing || '', placeholder: 'Bringing anything? (snacks, wine…)', 'aria-label': 'What you are bringing' });
  const rsvp = busy(async (status) => {
    const r = await post(`/api/meetings/${m.id}/rsvp`, { status, bringing: bringing.value });
    toast(r.myRsvp.status === 'waitlist' ? 'It’s full — you’re on the waitlist. We’ll tell you if a spot opens.' : status === 'yes' ? 'See you there! 🎉' : 'Thanks for letting us know.');
    reload();
  });
  const group = (st) => m.rsvps.filter((r) => r.status === st);
  return h('div.card.stack-sm',
    h('div.row.top',
      dateBlock(m.startsAt),
      h('div.grow.stack-sm',
        h('h3', { style: { margin: 0 } }, m.title),
        h('div', fmtDateTime(m.startsAt), h('span.muted', past ? '' : ` · ${until(m.startsAt)}`)),
        m.location ? h('div', '📍 ', h('a', { href: `https://www.openstreetmap.org/search?query=${encodeURIComponent(m.location)}`, target: '_blank', rel: 'noopener' }, m.location)) : null,
        m.videoUrl ? h('div', '💻 ', h('a', { href: m.videoUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Join online')) : null,
        m.host ? h('div', '🏠 Hosted by ', h('b', m.host.displayName)) : null,
        m.read ? h('div', '📖 ', h('a', { href: `#/club/${club.id}/read/${m.read.id}` }, m.read.title)) : null,
        m.notes ? h('div.small', { html: md(m.notes) }) : null)),
    !past ? h('div.stack-sm', { style: { marginTop: '.5rem' } },
      h('div.row',
        h('b', 'Are you coming?'),
        h('div.seg', { role: 'group', 'aria-label': 'RSVP' }, [['yes', '👍 Yes'], ['maybe', '🤔 Maybe'], ['no', '👎 No']].map(([s, l]) => h(`button${mine === s || (s === 'yes' && mine === 'waitlist') ? '.on' : ''}`, { onclick: () => rsvp(s), 'aria-pressed': String(mine === s) }, l))),
        mine === 'waitlist' ? h('span.chip.warm', 'On the waitlist') : null),
      mine === 'yes' || mine === 'waitlist' ? h('div.row', bringing, h('button.btn.small', { onclick: () => rsvp(mine === 'waitlist' ? 'yes' : mine) }, 'Save')) : null) : null,
    h('div.small', { style: { marginTop: '.4rem' } },
      h('div.row', h('b', `${m.counts.yes} going`), m.capacity ? h('span.muted', `of ${m.capacity} spots`) : null, m.counts.maybe ? h('span.muted', `· ${m.counts.maybe} maybe`) : null, m.counts.waitlist ? h('span.muted', `· ${m.counts.waitlist} waiting`) : null),
      group('yes').length ? h('div.row', { style: { gap: '.35rem', marginTop: '.4rem' } }, group('yes').map((r) => h('span.chip', avatar(r, 'sm'), r.displayName, r.bringing ? h('span.n', `· ${r.bringing}`) : null))) : null,
      group('maybe').length ? h('div.muted', { style: { marginTop: '.3rem' } }, 'Maybe: ', group('maybe').map((r) => r.displayName).join(', ')) : null),
    h('div.row', { style: { gap: '.3rem', marginTop: '.4rem' } },
      h('a.btn.small', { href: `/api/meetings/${m.id}/ics`, download: '' }, '📅 Add to my calendar'),
      canEdit ? h('button.btn.small.ghost', { onclick: busy(async () => { if (await meetingForm(club, m)) reload(); }) }, 'Edit') : null,
      past && canEdit ? h('button.btn.small.ghost', { onclick: () => attendance(m, club, reload) }, 'Who came?') : null,
      org && !past ? h('button.btn.small.ghost', { onclick: busy(async () => { if (await confirmBox('Cancel this meeting?', 'Everyone will be told it’s cancelled.', { yes: 'Cancel meeting', danger: true })) { await del(`/api/meetings/${m.id}`); reload(); } }) }, 'Cancel meeting') : null));
}

async function attendance(m, club, reload) {
  const c = await get(`/api/clubs/${club.id}`);
  await modal('Who came?', (close) => {
    const present = new Set(m.rsvps.filter((r) => r.attended === 1 || (r.attended == null && r.status === 'yes')).map((r) => r.userId));
    return h('div.stack',
      c.members.map((u) => h('label.check', h('input', { type: 'checkbox', checked: present.has(u.id), onchange: (e) => (e.target.checked ? present.add(u.id) : present.delete(u.id)) }), u.displayName)),
      h('div.form-actions', h('button.btn.primary', { onclick: busy(async () => { await post(`/api/meetings/${m.id}/attendance`, { present: [...present] }); close(); reload(); }) }, 'Save')));
  });
}

export async function view(root, clubId) {
  const club = await clubShell(root, clubId, 'meetings');
  const body = h('div');
  root.append(body);
  const render = async () => {
    const data = await get(`/api/clubs/${clubId}/meetings`);
    clear(body,
      h('div.row.between', { style: { marginBottom: '1rem' } },
        h('a.small', { href: `#/me`, title: 'Subscribe once and every meeting shows up in your calendar app' }, '🔗 Get all meetings in my calendar automatically'),
        isOrganiser(club) ? h('button.btn.primary', { onclick: busy(async () => { if (await meetingForm(club)) render(); }) }, '＋ Plan a meeting') : null),
      data.upcoming.length ? h('div.stack', data.upcoming.map((m) => meetingCard(m, club, render, false)))
        : h('div.empty', h('span.big', '📅'), 'No meetings planned yet.', isOrganiser(club) ? h('p', h('button.btn.primary', { onclick: busy(async () => { if (await meetingForm(club)) render(); }) }, 'Plan the first one')) : null),
      data.past.length ? h('details', { style: { marginTop: '2rem' } }, h('summary', h('b', `Past meetings (${data.past.length})`)), h('div.stack', { style: { marginTop: '1rem' } }, data.past.map((m) => meetingCard(m, club, render, true)))) : null);
  };
  await render();
  onLive((e) => e.clubId === club.id && e.scope === 'meetings', render);
}
