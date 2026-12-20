'use strict';
// End-to-end: a real server on a random port with a throwaway data folder.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scealta-test-'));
const quiet = { warn() {}, error(e) { console.error(e); } };
const { handle, close } = createApp({ dataDir, log: quiet });
const server = http.createServer(handle);
let base;

test.before(() => new Promise((res) => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; res(); })));
test.after(() => { server.closeAllConnections(); server.close(); close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, p, body, { raw } = {}) => {
    const headers = { 'x-scealta': '1' };
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = raw ? 'text/plain' : 'application/json';
    const res = await fetch(base + p, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
  return {
    get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), patch: (p, b = {}) => call('PATCH', p, b),
    put: (p, b = {}) => call('PUT', p, b), del: (p, b) => call('DELETE', p, b), raw: (p, t) => call('POST', p, t, { raw: true }),
  };
}

const alice = client();
const bob = client();
const carol = client();
const ctx = {};

test('first run: setup wizard creates admin and club', async () => {
  let r = await alice.get('/api/state');
  assert.equal(r.data.setupNeeded, true);
  r = await alice.post('/api/setup', { instanceName: 'Test Books', displayName: 'Alice', username: 'alice', password: 'password123', clubName: 'Tuesday Readers' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  ctx.clubId = r.data.clubId;
  r = await alice.get('/api/state');
  assert.equal(r.data.setupNeeded, false);
  assert.equal(r.data.user.isAdmin, true);
  r = await alice.post('/api/setup', { displayName: 'X', username: 'x', password: 'password123' });
  assert.equal(r.status, 409, 'setup cannot run twice');
});

test('CSRF header is required for writes', async () => {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
});

test('invite flow: bob joins with the invite link', async () => {
  const club = await alice.get(`/api/clubs/${ctx.clubId}`);
  const code = club.data.invites[0].code;
  let r = await bob.get(`/api/invites/${code}`);
  assert.equal(r.data.name, 'Tuesday Readers');
  r = await bob.post('/api/auth/register', { displayName: 'Bob', username: 'bob', password: 'password123' });
  assert.equal(r.status, 403, 'needs an invite');
  r = await bob.post('/api/auth/register', { displayName: 'Bob', username: 'bob', password: 'password123', invite: code });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.clubId, ctx.clubId);
  r = await carol.post('/api/auth/register', { displayName: 'Carol', username: 'carol', password: 'password123', invite: code });
  assert.equal(r.status, 200);
  r = await alice.get('/api/notifications');
  assert.ok(r.data.items.some((n) => n.text.includes('Bob joined')));
});

test('privacy: non-members cannot see a club', async () => {
  const dave = client();
  await alice.patch('/api/admin/settings', { registration: 'open' });
  await dave.post('/api/auth/register', { displayName: 'Dave', username: 'dave', password: 'password123' });
  const r = await dave.get(`/api/clubs/${ctx.clubId}`);
  assert.equal(r.status, 404);
  await alice.patch('/api/admin/settings', { registration: 'invite' });
});

test('login rejects wrong password and members cannot do organiser things', async () => {
  const eve = client();
  let r = await eve.post('/api/auth/login', { username: 'alice', password: 'nope' });
  assert.equal(r.status, 401);
  r = await bob.patch(`/api/clubs/${ctx.clubId}`, { name: 'Hacked' });
  assert.equal(r.status, 403);
});

test('organiser adds a book with a 4-part plan', async () => {
  let r = await alice.post('/api/books', { title: 'Test Book', authors: 'A. Writer', pages: 400 });
  ctx.bookId = r.data.id;
  r = await alice.post('/api/books', { title: 'test book', authors: 'a. writer' });
  assert.equal(r.data.id, ctx.bookId, 'books de-duplicate');
  r = await alice.post(`/api/clubs/${ctx.clubId}/reads`, { bookId: ctx.bookId, status: 'current', startDate: '2026-01-01', endDate: '2026-01-29', splitInto: 4 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  ctx.readId = r.data.id;
  r = await bob.get(`/api/reads/${ctx.readId}`);
  assert.equal(r.data.sections.length, 4);
  assert.deepEqual(r.data.sections.map((s) => s.endPct), [25, 50, 75, 100]);
  ctx.sections = r.data.sections;
});

test('spoiler protection is enforced by the server', async () => {
  // Alice is at 60%, posts about part 3 (ends at 75%).
  await alice.post(`/api/reads/${ctx.readId}/progress`, { page: 240 });
  let r = await alice.post(`/api/reads/${ctx.readId}/posts`, { body: 'The twist in part 3!!', sectionId: ctx.sections[2].id });
  assert.equal(r.status, 200);
  await alice.post(`/api/reads/${ctx.readId}/posts`, { body: 'General hello', sectionId: null });

  // Bob is at 10%: the part-3 post must not be sent to him.
  await bob.post(`/api/reads/${ctx.readId}/progress`, { pct: 10 });
  r = await bob.get(`/api/reads/${ctx.readId}/posts`);
  const twist = r.data.posts.find((p) => p.sectionId === ctx.sections[2].id);
  assert.equal(twist.locked, true);
  assert.equal(twist.body, null);
  assert.ok(!JSON.stringify(r.data).includes('twist'), 'spoiler text never leaves the server');
  assert.equal(r.data.posts.find((p) => !p.sectionId).body, 'General hello');

  // Asking explicitly reveals.
  r = await bob.get(`/api/reads/${ctx.readId}/posts?reveal=1`);
  assert.ok(JSON.stringify(r.data).includes('twist'));

  // Replies inherit the parent's spoiler position.
  r = await alice.post(`/api/reads/${ctx.readId}/posts`, { body: 'reply spoiler', parentId: twist.id });
  r = await bob.get(`/api/reads/${ctx.readId}/posts`);
  assert.ok(!JSON.stringify(r.data).includes('reply spoiler'));

  // Bob reads on and the post unlocks.
  r = await bob.post(`/api/reads/${ctx.readId}/progress`, { pct: 80 });
  r = await bob.get(`/api/reads/${ctx.readId}/posts`);
  assert.ok(JSON.stringify(r.data).includes('twist'));
});

test('finishing a book puts it on your shelf and reviews aggregate', async () => {
  let r = await carol.post(`/api/reads/${ctx.readId}/progress`, { finished: true });
  assert.equal(r.data.justFinished, true);
  r = await carol.get('/api/shelf');
  assert.equal(r.data[0].status, 'read');
  await carol.put(`/api/books/${ctx.bookId}/review`, { rating: 4.5, moods: ['tense', 'dark'], pace: 'fast', warnings: ['violence'], body: 'Great' });
  await bob.put(`/api/books/${ctx.bookId}/review`, { rating: 3.5, moods: ['tense'] });
  r = await alice.get(`/api/books/${ctx.bookId}`);
  assert.equal(r.data.rating, 4);
  assert.deepEqual(r.data.moods[0], ['tense', 2]);
  assert.equal(r.data.paces.fast, 1);
});

test('quotes are spoiler-gated by page', async () => {
  const d = client();
  await alice.post(`/api/reads/${ctx.readId}/quotes`, { text: 'A late line', page: 390 });
  await bob.post(`/api/reads/${ctx.readId}/progress`, { pct: 50 });
  let r = await bob.get(`/api/reads/${ctx.readId}/quotes`);
  assert.equal(r.data[0].locked, true);
  assert.equal(r.data[0].text, null);
  r = await d.get(`/api/reads/${ctx.readId}/quotes`);
  assert.equal(r.status, 401);
});

test('meetings: RSVP with capacity and waitlist promotion', async () => {
  let r = await alice.post(`/api/clubs/${ctx.clubId}/meetings`, { title: 'Chat', startsAt: new Date(Date.now() + 3 * 864e5).toISOString(), capacity: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const mid = r.data.id;
  r = await bob.post(`/api/meetings/${mid}/rsvp`, { status: 'yes', bringing: 'scones' });
  assert.equal(r.data.myRsvp.status, 'yes');
  r = await carol.post(`/api/meetings/${mid}/rsvp`, { status: 'yes' });
  assert.equal(r.data.myRsvp.status, 'waitlist');
  r = await bob.post(`/api/meetings/${mid}/rsvp`, { status: 'no' });
  r = await carol.get(`/api/clubs/${ctx.clubId}/meetings`);
  assert.equal(r.data.upcoming[0].myRsvp.status, 'yes', 'carol promoted off the waitlist');
  r = await carol.get(`/api/meetings/${mid}/ics`);
  assert.match(r.data, /BEGIN:VEVENT/);
  const me = await carol.get('/api/me');
  r = await client().get(me.data.calendarUrl);
  assert.match(r.data, /SUMMARY:Tuesday Readers: Chat/);
});

test('host rotation suggests who has not hosted', async () => {
  await alice.post(`/api/clubs/${ctx.clubId}/meetings`, { title: 'Past', startsAt: new Date(Date.now() - 864e5).toISOString(), hostId: (await alice.get('/api/me')).data.id });
  const r = await alice.get(`/api/clubs/${ctx.clubId}/host-suggestion`);
  assert.notEqual(r.data.suggestion.displayName, 'Alice');
});

test('polls: nominations, ranked voting, hidden results, closing', async () => {
  const b1 = (await alice.post('/api/books', { title: 'Option One' })).data.id;
  const b2 = (await alice.post('/api/books', { title: 'Option Two' })).data.id;
  const b3 = (await alice.post('/api/books', { title: 'Option Three' })).data.id;
  let r = await bob.post(`/api/clubs/${ctx.clubId}/polls`, { title: 'Next?', options: [{ bookId: b1 }, { bookId: b2 }] });
  const pid = r.data.id;
  r = await carol.post(`/api/polls/${pid}/options`, { bookId: b3, pitch: 'It is great' });
  assert.equal(r.status, 200);
  r = await carol.post(`/api/polls/${pid}/options`, { bookId: b3 });
  assert.equal(r.status, 409, 'no duplicate nominations');
  let poll = (await alice.get(`/api/clubs/${ctx.clubId}/polls`)).data[0];
  const id = (t) => poll.options.find((o) => o.book.title === t).id;
  await alice.post(`/api/polls/${pid}/vote`, { optionIds: [id('Option One'), id('Option Two')] });
  await bob.post(`/api/polls/${pid}/vote`, { optionIds: [id('Option Two')] });
  await carol.post(`/api/polls/${pid}/vote`, { optionIds: [id('Option Three'), id('Option Two')] });
  poll = (await alice.get(`/api/clubs/${ctx.clubId}/polls`)).data[0];
  assert.equal(poll.showResults, false);
  assert.equal(poll.options[0].votes, null, 'results hidden while open');
  r = await carol.post(`/api/polls/${pid}/close`);
  assert.equal(r.status, 403, 'only organiser or creator may close');
  await bob.post(`/api/polls/${pid}/close`);
  poll = (await alice.get(`/api/clubs/${ctx.clubId}/polls`)).data[0];
  assert.equal(poll.status, 'closed');
  assert.deepEqual(poll.winners, [id('Option Two')]);
});

test('import from Goodreads then export', async () => {
  const csv = 'Title,Author,ISBN13,My Rating,Exclusive Shelf,Date Read\nDune,Frank Herbert,="9780441013593",5,read,2020/05/01\nEmma,Jane Austen,,0,to-read,\n';
  let r = await bob.raw('/api/import', csv);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.format, 'goodreads');
  assert.equal(r.data.added, 2);
  r = await bob.raw('/api/import', csv);
  assert.equal(r.data.added, 0, 'importing twice does not duplicate');
  r = await bob.get('/api/stats');
  assert.ok(r.data.totalRead >= 1);
  r = await bob.get('/api/export?format=csv');
  assert.match(r.data, /Dune,Frank Herbert/);
  r = await bob.get('/api/export');
  assert.ok(r.data.shelf.length >= 3);
});

test('club export, chat, reactions, mentions', async () => {
  let r = await bob.post(`/api/clubs/${ctx.clubId}/posts`, { body: 'hi @alice' });
  const postId = r.data.id;
  r = await alice.post(`/api/posts/${postId}/react`, { emoji: '❤️' });
  r = await alice.get(`/api/clubs/${ctx.clubId}/posts`);
  assert.deepEqual(r.data.posts.at(-1).reactions['❤️'].length, 1);
  r = await alice.get('/api/notifications');
  assert.ok(r.data.items.some((n) => n.text.includes('mentioned you')));
  r = await carol.del(`/api/posts/${postId}`);
  assert.equal(r.status, 403);
  r = await alice.get(`/api/clubs/${ctx.clubId}/export`);
  assert.equal(r.data.club.name, 'Tuesday Readers');
  assert.ok(r.data.posts.length > 0);
});

test('admin: reset link, backup', async () => {
  const users = (await alice.get('/api/admin/users')).data;
  const bobId = users.find((u) => u.username === 'bob').id;
  let r = await alice.post(`/api/admin/users/${bobId}/reset-link`);
  const t = r.data.link.split('/reset/')[1];
  const anon = client();
  r = await anon.post('/api/auth/reset', { token: t, password: 'newpassword1' });
  assert.equal(r.status, 200);
  r = await anon.post('/api/auth/reset', { token: t, password: 'again12345' });
  assert.equal(r.status, 400, 'reset links work once');
  r = await bob.get('/api/me');
  assert.equal(r.status, 401, 'old sessions signed out');
  r = await bob.post('/api/auth/login', { username: 'bob', password: 'newpassword1' });
  assert.equal(r.status, 200);
  r = await bob.get('/api/admin/settings');
  assert.equal(r.status, 403);
  r = await alice.post('/api/admin/backups');
  assert.match(r.data.name, /^scealta-.*-manual\.db$/);
  r = await alice.get(`/api/admin/backups/${r.data.name}`);
  assert.equal(r.status, 200);
  r = await alice.get('/api/admin/backups/..%2F..%2Fetc%2Fpasswd');
  assert.notEqual(r.status, 200);
});

test('static app shell is served with security headers', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(await res.text(), /<title>Scealta<\/title>/);
});
