// Profile, display settings, notifications, site admin and help.
import { h, clear, get, post, patch, del, busy, field, toast, modal, confirmBox, copy, ago, prefs, fmtDate } from '../lib.js';
import { S } from '../store.js';
import { avatar } from '../components.js';
import { signOut, refreshUnread } from '../app.js';

export async function profile(root) {
  const me = await get('/api/me');
  const p = prefs.get();
  const calUrl = `${location.origin}${me.calendarUrl}`;
  const seg = (name, options, current) => h('div.seg', { role: 'group', 'aria-label': name }, options.map(([v, l]) => h(`button${(current || options[0][0]) === v ? '.on' : ''}`, { onclick: (e) => { prefs.set({ [name]: v }); [...e.target.parentNode.children].forEach((b) => b.classList.toggle('on', b === e.target)); } }, l)));
  root.append(h('div.mid.stack',
    h('div.row', avatar({ displayName: me.displayName, color: me.color }, 'lg'), h('div.grow', h('h1', { style: { margin: 0 } }, me.displayName), h('div.muted', `@${me.username}`)), h('button.btn', { onclick: busy(signOut) }, 'Sign out')),

    h('form.card.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      await patch('/api/me', { displayName: f.displayName.value, bio: f.bio.value, email: f.email.value, color: f.color.value, emailNotify: f.emailNotify.checked });
      toast('Saved.');
    }) },
    h('h2', 'About you'),
    field('Name', h('input', { name: 'displayName', value: me.displayName, required: true })),
    field('A line about you (optional)', h('input', { name: 'bio', value: me.bio, placeholder: 'e.g. Mystery lover, slow reader, snack provider' })),
    field('Your colour', h('input', { name: 'color', type: 'color', value: me.color })),
    field('Email (optional)', h('input', { name: 'email', type: 'email', value: me.email }), S.state.emailEnabled ? 'For meeting reminders and club news.' : 'Email isn’t switched on for this Scealta yet, but you can add it for later.'),
    h('label.check', h('input', { type: 'checkbox', name: 'emailNotify', checked: me.emailNotify }), 'Send me email about new books, meetings, reminders and votes'),
    h('div.form-actions', h('button.btn.primary', { type: 'submit' }, 'Save'))),

    h('div.card.stack',
      h('h2', '👀 Display'),
      h('div', h('label', 'Theme'), seg('theme', [['auto', 'Match my device'], ['light', '☀️ Light'], ['dark', '🌙 Dark']], p.theme)),
      h('div', h('label', 'Text size'), seg('size', [['normal', 'Normal'], ['large', 'Large'], ['xlarge', 'Extra large']], p.size)),
      h('div', h('label', 'Font'), seg('font', [['normal', 'Standard'], ['readable', 'Extra readable']], p.font))),

    h('div.card.stack',
      h('h2', '📅 Meetings in your calendar'),
      h('p.small', 'Copy this link into Google Calendar (“Other calendars → From URL”), Apple Calendar (“File → New Calendar Subscription”) or Outlook (“Add calendar → Subscribe from web”). Every meeting from all your clubs will appear and stay up to date.'),
      h('div.copybox', h('input', { readonly: true, value: calUrl, onclick: (e) => e.target.select(), 'aria-label': 'Calendar link' }), h('button.btn.primary', { onclick: () => copy(calUrl) }, 'Copy')),
      h('p.tiny.muted', 'Keep this link private — it shows your meetings. ', h('a', { href: '#', onclick: busy(async (e) => { e.preventDefault(); await post('/api/me/calendar-token'); toast('New link made. The old one stops working.'); location.reload(); }) }, 'Make a new link'))),

    h('div.card.stack',
      h('h2', '📦 Your data'),
      h('p.small', 'Download everything about you. Leaving should be as easy as arriving.'),
      h('div.row', h('a.btn', { href: '/api/export', download: '' }, '⬇ Everything (JSON)'), h('a.btn', { href: '/api/export?format=csv', download: '' }, '⬇ My shelf (Goodreads-style CSV)'), h('a.btn.ghost', { href: '#/shelf' }, '⬆ Import books'))),

    h('form.card.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      if (f.newPassword.value !== f.newPassword2.value) throw new Error('The two new passwords are different.');
      await patch('/api/me', { currentPassword: f.currentPassword.value, newPassword: f.newPassword.value });
      f.reset(); toast('Password changed. Other devices were signed out.');
    }) },
    h('h2', '🔑 Change password'),
    field('Current password', h('input', { name: 'currentPassword', type: 'password', required: true, autocomplete: 'current-password' })),
    h('div.two', field('New password', h('input', { name: 'newPassword', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })), field('Type it again', h('input', { name: 'newPassword2', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }))),
    h('div.form-actions', h('button.btn', { type: 'submit' }, 'Change password'))),

    h('details.card', h('summary', h('b', 'Delete my account')), h('form.stack', { style: { marginTop: '1rem' }, onsubmit: busy(async (e) => {
      if (!(await confirmBox('Delete your account?', 'Your shelf, reviews and quotes will be deleted. Your club messages will show as “Former member”. This cannot be undone.', { yes: 'Delete my account', danger: true }))) return;
      await del('/api/me', { password: e.target.password.value });
      location.hash = '#/login'; location.reload();
    }) }, field('Type your password to confirm', h('input', { name: 'password', type: 'password', required: true })), h('button.btn.danger', { type: 'submit' }, 'Delete my account')))));
}

export async function notifications(root) {
  const data = await get('/api/notifications');
  root.append(h('div.mid',
    h('div.row.between', h('h1', 'News'), data.unread ? h('button.btn.small', { onclick: busy(async () => { await post('/api/notifications/read'); await refreshUnread(); location.reload(); }) }, 'Mark all as read') : null),
    data.items.length ? h('div', data.items.map((n) => h(`a.notif${n.readAt ? '' : '.unread'}`, { href: n.link ? `#${n.link}` : '#/' },
      h('span.pill-dot', { style: { background: n.clubColor || 'var(--accent)' } }),
      h('div.grow', h('div', n.text), h('div.tiny.muted', [n.clubName, ago(n.createdAt)].filter(Boolean).join(' · '))))))
      : h('div.empty', h('span.big', '🔔'), 'Nothing yet. Club news will show up here.')));
  if (data.unread) { await post('/api/notifications/read'); S.unread = 0; setTimeout(refreshUnread, 500); }
}

// ---------- Site admin ----------
export async function admin(root) {
  if (!S.me.isAdmin) { root.append(h('p', 'Only the site admin can see this page.')); return; }
  const [s, users, net] = await Promise.all([get('/api/admin/settings'), get('/api/admin/users'), get('/api/admin/network')]);
  const tunnelBox = h('div');
  const renderTunnel = (t) => clear(tunnelBox,
    t.running && t.url ? h('div.stack-sm', h('div.notice', '🌍 Your Scealta is reachable from anywhere at:'), h('div.copybox', h('input', { readonly: true, value: t.url }), h('button.btn.primary', { onclick: () => copy(t.url) }, 'Copy')),
      h('p.tiny.muted', 'This address is temporary — it changes each time. For a permanent address, see the guide.'),
      h('button.btn.small', { onclick: busy(async () => { renderTunnel(await post('/api/admin/tunnel', { action: 'stop' })); }) }, 'Stop sharing'))
      : h('div.stack-sm', t.error ? h('p.notice.warm.small', t.error) : null,
        h('button.btn', { disabled: !net.cloudflared, onclick: busy(async () => { const r = await post('/api/admin/tunnel', { action: 'start' }); renderTunnel(r); if (r.url) { await patch('/api/admin/settings', { baseUrl: r.url }); toast('Shared! Invite links now use this address.'); } }) }, '🌍 Share over the internet (quick)'),
        !net.cloudflared ? h('p.tiny.muted', 'Needs the free “cloudflared” helper installed. See ', h('a', { href: '#/help' }, 'Help → Sharing'), '.') : null));
  renderTunnel(net.tunnel);

  root.append(h('div.mid.stack',
    h('h1', 'Site admin'),
    h('div.grid', { style: { gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))' } },
      Object.entries(s.counts).map(([k, n]) => h('div.card.center', h('div', { style: { fontSize: '1.6rem', fontWeight: 700 } }, n), h('div.small.muted', k)))),

    h('div.card.stack',
      h('h2', '🌐 Let others reach your Scealta'),
      h('p', h('b', 'Same Wi-Fi? '), 'People in your home or library can use:'),
      net.lan.length ? net.lan.map((u) => h('div.copybox', h('input', { readonly: true, value: u }), h('button.btn', { onclick: () => copy(u) }, 'Copy'))) : h('p.muted.small', 'No network found.'),
      h('p', { style: { marginTop: '1rem' } }, h('b', 'Anywhere in the world? '), 'Use the quick share button, or set up a permanent address (see Help).'),
      tunnelBox,
      h('form.stack-sm', { onsubmit: busy(async (e) => { await patch('/api/admin/settings', { baseUrl: e.target.baseUrl.value }); toast('Saved. Invite links and emails will use this address.'); }) },
        field('Public address (optional)', h('input', { name: 'baseUrl', value: s.baseUrl, placeholder: 'https://books.example.com' }), 'If you’ve set up a permanent address, put it here so invite links and emails use it.'),
        h('button.btn.small', { type: 'submit' }, 'Save address'))),

    h('form.card.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      await patch('/api/admin/settings', { instanceName: f.instanceName.value, registration: f.registration.value, clubCreation: f.clubCreation.value });
      toast('Saved.'); location.reload();
    }) },
    h('h2', '⚙️ General'),
    field('Name of this Scealta', h('input', { name: 'instanceName', value: s.instanceName })),
    field('Who can make an account?', h('select', { name: 'registration' },
      h('option', { value: 'invite', selected: s.registration === 'invite' }, 'Only people with a club invite link (recommended)'),
      h('option', { value: 'open', selected: s.registration === 'open' }, 'Anyone who finds the site'),
      h('option', { value: 'closed', selected: s.registration === 'closed' }, 'Nobody new (only you can add people)'))),
    field('Who can start clubs?', h('select', { name: 'clubCreation' },
      h('option', { value: 'all', selected: s.clubCreation === 'all' }, 'Everyone'),
      h('option', { value: 'admins', selected: s.clubCreation === 'admins' }, 'Only site admins'))),
    h('div.form-actions', h('button.btn.primary', { type: 'submit' }, 'Save'))),

    h('form.card.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      await patch('/api/admin/settings', { smtpHost: f.smtpHost.value, smtpPort: f.smtpPort.value, smtpUser: f.smtpUser.value, smtpFrom: f.smtpFrom.value, ...(f.smtpPass.value ? { smtpPass: f.smtpPass.value } : {}) });
      toast('Saved.');
    }) },
    h('h2', '✉️ Email (optional)'),
    h('p.small', 'Scealta works without email — news shows in the app and can go to Discord/Slack. Add email to send reminders. Most email providers give you these settings (look for “SMTP”). Gmail users: make an “App password” in your Google account. ', h('a', { href: '#/help' }, 'Step-by-step guide → Help, “Turning on reminder emails”'), '.'),
    h('div.two', field('Server', h('input', { name: 'smtpHost', value: s.smtpHost, placeholder: 'smtp.gmail.com' })), field('Port', h('input', { name: 'smtpPort', value: s.smtpPort, placeholder: '587' }), '587 or 465')),
    h('div.two', field('Username', h('input', { name: 'smtpUser', value: s.smtpUser, autocomplete: 'off' })), field('Password', h('input', { name: 'smtpPass', type: 'password', placeholder: s.smtpPassSet ? '•••••• (saved)' : '', autocomplete: 'new-password' }))),
    field('Send as', h('input', { name: 'smtpFrom', value: s.smtpFrom, placeholder: 'Book Club <you@gmail.com>' })),
    h('div.form-actions', h('button.btn', { type: 'button', onclick: busy(async () => { const r = await post('/api/admin/test-email'); toast(`Test sent to ${r.sentTo}`); }) }, 'Send me a test'), h('button.btn.primary', { type: 'submit' }, 'Save'))),

    h('div.card.stack',
      h('h2', `👥 People (${users.length})`),
      h('ul.list', users.map((u) => h('li.row',
        h('div.grow', h('b', u.displayName), u.isAdmin ? h('span.chip', { style: { marginLeft: '.4rem' } }, 'site admin') : null, h('div.small.muted', `@${u.username}${u.email ? ` · ${u.email}` : ''} · joined ${fmtDate(u.createdAt)}`), u.clubs ? h('div.tiny.muted', u.clubs) : null),
        h('div.row', { style: { gap: '.3rem' } },
          h('button.btn.small', { onclick: busy(async () => { const r = await post(`/api/admin/users/${u.id}/reset-link`); alertBox(`Reset link for ${u.displayName}`, `${r.link}\n\nSend this to ${u.displayName}. It works for 3 days.`); }) }, 'Password reset link'),
          u.id !== S.me.id ? h('button.btn.small.ghost', { onclick: busy(async () => { await patch(`/api/admin/users/${u.id}`, { isAdmin: !u.isAdmin }); location.reload(); }) }, u.isAdmin ? 'Remove admin' : 'Make admin') : null,
          u.id !== S.me.id ? h('button.btn.small.danger', { onclick: busy(async () => { if (await confirmBox(`Delete ${u.displayName}?`, 'Their account, shelf and reviews will be deleted. Messages stay as “Former member”.', { yes: 'Delete', danger: true })) { await del(`/api/admin/users/${u.id}`); location.reload(); } }) }, 'Delete') : null)))),
      h('details', h('summary.small', 'Add someone by hand'), h('form.stack-sm', { style: { marginTop: '.75rem' }, onsubmit: busy(async (e) => {
        const f = e.target;
        const r = await post('/api/admin/users', { displayName: f.displayName.value, username: f.username.value });
        alertBox(`Account made for ${f.displayName.value}`, `Username: ${f.username.value}\nTemporary password: ${r.tempPassword}\n\nThey can change it on their profile page.`);
      }) }, h('div.two', field('Name', h('input', { name: 'displayName', required: true })), field('Username', h('input', { name: 'username', required: true }))), h('button.btn.small', { type: 'submit' }, 'Create account')))),

    h('div.card.stack',
      h('h2', '💾 Backups'),
      h('p.small', `Scealta makes a backup every night and keeps two weeks of them. Everything lives in one folder: `, h('code.kbd', s.dataDir)),
      h('button.btn', { onclick: busy(async () => { const r = await post('/api/admin/backups'); toast(`Backup made: ${r.name}`); location.reload(); }) }, 'Make a backup now'),
      s.backups.length ? h('ul.list.small', s.backups.slice(0, 10).map((b) => h('li.row', h('span.grow', b.name), h('span.muted', `${Math.round(b.size / 1024)} KB`), h('a.btn.small', { href: `/api/admin/backups/${encodeURIComponent(b.name)}`, download: '' }, 'Download')))) : null,
      h('p.tiny.muted', 'To restore: stop Scealta, replace scealta.db in the data folder with a backup file (rename it to scealta.db), start Scealta again.')),

    h('p.center.tiny.muted', `Scealta ${s.version}`)));
}

function alertBox(title, text) {
  return modal(title, (close) => h('div.stack', h('pre', { style: { whiteSpace: 'pre-wrap', fontFamily: 'ui-monospace, monospace', background: 'var(--card)', padding: '1rem', borderRadius: '10px' } }, text), h('div.form-actions', h('button.btn', { onclick: () => copy(text) }, 'Copy'), h('button.btn.primary', { onclick: () => close() }, 'Done'))));
}

// ---------- Help ----------
export async function help(root) {
  const q = (title, ...body) => h('details.card.flat', { style: { marginBottom: '.6rem' } }, h('summary', h('b', title)), h('div.stack-sm', { style: { marginTop: '.6rem' } }, ...body));
  root.append(h('div.mid',
    h('h1', 'Help'),
    h('p.muted', 'Short answers to common questions.'),
    h('h2', { style: { marginTop: '1.5rem' } }, 'Using Scealta'),
    q('How do spoiler-safe discussions work?', h('p', 'Every book is split into parts. When you post, choose which part you’re talking about. People who haven’t reached that part yet won’t see your message — not even a peek — until they move their progress slider past it.'), h('p', 'For a quick hidden word inside a message, wrap it in double bars: ', h('code.kbd', '||Snape did it||'), '.')),
    q('How do I update how far I am?', h('p', 'Open the book from your club’s Reading tab. Move the slider (or type your page number) and press “Save my place”. When you finish, press “I finished!”.')),
    q('How does ranked voting work?', h('p', 'Tap books in the order you like them. If no book gets more than half the first-choice votes, the least popular one is dropped and its voters’ next choices are counted instead. This repeats until one book has more than half. It means you can vote for a long-shot favourite without “wasting” your vote.')),
    q('Can I get meetings in my phone’s calendar?', h('p', 'Yes. Go to ', h('a', { href: '#/me' }, 'Me'), ' and copy your calendar link into your calendar app. Or tap “Add to my calendar” on any single meeting.')),
    q('Can I use Scealta like an app on my phone?', h('p', 'Yes. Open Scealta in your phone’s browser, then: iPhone — tap Share → “Add to Home Screen”. Android — tap ⋮ → “Install app” or “Add to Home screen”.')),
    q('I’m coming from Goodreads / StoryGraph / Hardcover.', h('p', 'Export your library from there (it gives you a .csv file), then go to ', h('a', { href: '#/shelf' }, 'My shelf'), ' → Import. Your shelves, ratings and reviews come along.')),
    q('How do I get reminder emails?',
      h('p', 'Go to ', h('a', { href: '#/me' }, 'Me'), ', type your email address (Gmail, Outlook, Yahoo, iCloud, work — any address works) and make sure “Send me email about new books, meetings, reminders and votes” is ticked. Press Save.'),
      h('p', 'You’ll get an email when a new book is chosen, when a meeting is planned, changed or cancelled, about a day before each meeting, and when a vote starts or ends. Replies and chat stay in the app’s 🔔 News, so your inbox stays calm.'),
      h('p', 'Nothing arriving? Check your spam folder and mark the first email “Not spam”. If there’s still nothing, ask your site admin whether email is switched on.')),
    q('Does Scealta use AI or track me?', h('p', 'No. No ads, no tracking, no AI summaries of you. Book covers are fetched once by your Scealta server and kept locally, so your browser never talks to other companies. Your data stays on the computer running Scealta.')),
    h('h2', { style: { marginTop: '1.5rem' } }, 'Running Scealta'),
    q('Sharing with people on the same Wi-Fi', h('p', 'Go to ', h('a', { href: '#/admin' }, 'Admin'), '. Under “Let others reach your Scealta” you’ll see an address like ', h('code.kbd', 'http://192.168.1.20:8080'), '. Anyone on your Wi-Fi can open it. The computer running Scealta needs to stay on.')),
    q('Sharing over the internet (quick way)', h('p', 'Install the free “cloudflared” helper (search “install cloudflared” — it’s one download). Then in Admin press “Share over the internet”. You get a link that works anywhere. It changes each time you restart.')),
    q('Sharing over the internet (permanent)', h('p', 'Options, from easiest:'), h('ul',
      h('li', h('b', 'Tailscale'), ' — free; install on your computer and your members’ devices. Private and simple.'),
      h('li', h('b', 'A small cloud server'), ' — any $5/month server with Docker: run the one-line Docker command from the README and point a domain at it.'),
      h('li', h('b', 'Cloudflare Tunnel with your own domain'), ' — free, permanent address, no router changes.')),
    h('p', 'Then put your address in Admin → “Public address”.')),
    q('Turning on reminder emails (site admin)',
      h('p', 'Scealta sends every member’s emails from ', h('b', 'one'), ' email account that you connect once. Members don’t set anything up — they just add their own address on their Me page.'),
      h('p', h('b', 'Using a Gmail account (easiest):')),
      h('ol',
        h('li', 'In your Google Account, turn on ', h('b', '2-Step Verification'), ' (Security → 2-Step Verification).'),
        h('li', 'Search your Google Account settings for ', h('b', '“App passwords”'), '. Make one called “Scealta” and copy the 16-letter code it shows you.'),
        h('li', 'In Scealta, go to ', h('a', { href: '#/admin' }, 'Admin'), ' → ', h('b', 'Email'), ' and fill in:',
          h('ul',
            h('li', 'Server: ', h('code.kbd', 'smtp.gmail.com')),
            h('li', 'Port: ', h('code.kbd', '587')),
            h('li', 'Username: your full Gmail address'),
            h('li', 'Password: the 16-letter app password (not your normal Gmail password)'),
            h('li', 'Send as: something like ', h('code.kbd', 'Tuesday Readers <you@gmail.com>')))),
        h('li', 'Press ', h('b', 'Save'), '.'),
        h('li', 'Put your own email address on your ', h('a', { href: '#/me' }, 'Me'), ' page, then go back to Admin → Email and press ', h('b', 'Send me a test'), '. If it arrives, you’re done!')),
      h('p', h('b', 'Other email accounts that work:')),
      h('ul',
        h('li', h('b', 'iCloud Mail'), ' — server ', h('code.kbd', 'smtp.mail.me.com'), ', port ', h('code.kbd', '587'), ', with an app-specific password from your Apple Account.'),
        h('li', h('b', 'Yahoo Mail'), ' — server ', h('code.kbd', 'smtp.mail.yahoo.com'), ', port ', h('code.kbd', '465'), ', with a Yahoo app password.'),
        h('li', h('b', 'Fastmail, Proton (paid plans) and most other providers'), ' — look for “SMTP settings” and “app password” in their help pages.'),
        h('li', h('b', 'Outlook / Hotmail'), ' — Microsoft is phasing out this kind of sign-in for personal accounts, so it may not work. Gmail is the safer choice.'),
        h('li', h('b', 'Brevo, Mailgun, Resend and similar'), ' — services made for sending app email, with free plans. Good if your Scealta hosts lots of clubs.')),
      h('p', h('b', 'Good to know:')),
      h('ul',
        h('li', 'Gmail allows about 500 emails a day — far more than a book club needs.'),
        h('li', 'Emails from a personal account sometimes land in spam at first. Ask members to mark the first one “Not spam”.'),
        h('li', 'Meeting times in emails use the time zone of the computer running Scealta. (Docker users: set ', h('code.kbd', 'TZ'), ' in docker-compose.yml.)'),
        h('li', 'If the test fails, the reason is shown on screen. The most common fix is a typo in the app password, or using your normal password instead.'),
        h('li', 'Email is optional. Without it, news still appears in the app’s 🔔 News, in members’ calendars, and in Discord/Slack if the club has a webhook.'))),
    q('Backups', h('p', 'Automatic every night (two weeks kept). In Admin you can make one any time and download it. Everything is in one folder — copy it to a USB stick and you have it all.')),
    q('Someone forgot their password', h('p', 'In Admin → People, press “Password reset link” next to their name and send them the link.')),
    q('Something’s broken', h('p', 'Look at the Scealta window (the black box with text) — errors show there. Restarting Scealta fixes most things and never loses data.')),
    S.me ? null : h('p', { style: { marginTop: '1.5rem' } }, h('a.btn', { href: '#/login' }, '← Back to sign in'))));
}
