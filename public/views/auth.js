// First-run setup, sign in, sign up, invites and password resets.
import { h, clear, get, post, busy, field, toast } from '../lib.js';
import { S } from '../store.js';
import { signedIn } from '../app.js';

const logo = () => h('img.hero-logo', { src: '/icon.svg', alt: '' });

export async function setup(view) {
  if (!S.state.setupNeeded) { location.hash = '#/'; return; }
  const data = { instanceName: '', displayName: '', username: '', password: '', clubName: '', clubDescription: '' };
  let step = 0;
  const box = h('div.card');
  const steps = () => h('div.wizard-steps', [0, 1, 2].map((i) => h(`span${i <= step ? '.on' : ''}`)));

  const screens = [
    () => h('form.stack', { onsubmit: (e) => { e.preventDefault(); data.instanceName = e.target.instanceName.value.trim(); step = 1; render(); } },
      steps(),
      h('h1.center', 'Fáilte! Welcome to Scealta'),
      h('p.center.muted', 'Scealta (say “SKAYL-tah”) means “stories” in Irish. Let’s set up your book club’s new home. It takes about a minute.'),
      field('What should we call this place?', h('input', { name: 'instanceName', value: data.instanceName, placeholder: 'e.g. The Smith Family Bookshelf', autofocus: true }), 'You can change this later. Leave it empty to just call it “Scealta”.'),
      h('button.btn.primary.big.block', { type: 'submit' }, 'Next →')),

    () => h('form.stack', { onsubmit: (e) => {
      e.preventDefault();
      const f = e.target;
      if (f.password.value !== f.password2.value) { toast('The two passwords are different. Try again.', 'error'); return; }
      Object.assign(data, { displayName: f.displayName.value.trim(), username: f.username.value.trim(), password: f.password.value, email: f.email.value.trim() });
      step = 2; render();
    } },
    steps(),
    h('h1.center', 'Make your account'),
    h('p.center.muted', 'You’ll be the boss of this Scealta (the “site admin”).'),
    field('Your name', h('input', { name: 'displayName', value: data.displayName, required: true, autofocus: true, placeholder: 'e.g. Aoife', autocomplete: 'name' }), 'This is what your club sees.'),
    field('Username', h('input', { name: 'username', value: data.username, required: true, pattern: '[a-zA-Z0-9_.\\-]{2,32}', placeholder: 'e.g. aoife', autocomplete: 'username', autocapitalize: 'none' }), 'For signing in. Letters and numbers, no spaces.'),
    field('Email (optional)', h('input', { name: 'email', type: 'email', value: data.email || '', autocomplete: 'email' }), 'Only used for reminders, if you turn email on later.'),
    h('div.two',
      field('Password', h('input', { name: 'password', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }), 'At least 8 characters'),
      field('Type it again', h('input', { name: 'password2', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }))),
    h('div.row.between', h('button.btn', { type: 'button', onclick: () => { step = 0; render(); } }, '← Back'), h('button.btn.primary.big', { type: 'submit' }, 'Next →'))),

    () => h('form.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      data.clubName = f.clubName.value.trim();
      data.clubDescription = f.clubDescription.value.trim();
      const res = await post('/api/setup', data);
      toast('All set! Welcome to Scealta 🎉');
      await signedIn(res.clubId ? `#/club/${res.clubId}/members` : '#/');
    }) },
    steps(),
    h('h1.center', 'Start your first club'),
    h('p.center.muted', 'You can make more clubs later — one Scealta can hold lots of them.'),
    field('Club name', h('input', { name: 'clubName', required: true, autofocus: true, placeholder: 'e.g. Tuesday Night Readers' })),
    field('What’s it about? (optional)', h('textarea', { name: 'clubDescription', placeholder: 'e.g. We read one novel a month and meet at the library.' })),
    h('div.row.between', h('button.btn', { type: 'button', onclick: () => { step = 1; render(); } }, '← Back'), h('button.btn.primary.big', { type: 'submit' }, 'Finish ✓'))),
  ];
  const render = () => clear(box, screens[step]());
  render();
  view.append(h('div.narrow', logo(), box));
}

export async function login(view) {
  if (S.me) { location.hash = '#/'; return; }
  const form = h('form.card.stack', { onsubmit: busy(async (e) => {
    await post('/api/auth/login', { username: e.target.username.value.trim(), password: e.target.password.value });
    await signedIn();
  }) },
  field('Username', h('input', { name: 'username', required: true, autofocus: true, autocomplete: 'username', autocapitalize: 'none' })),
  field('Password', h('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })),
  h('button.btn.primary.big.block', { type: 'submit' }, 'Sign in'));
  view.append(h('div.narrow',
    logo(),
    h('h1.center', S.state.instanceName),
    h('p.center.muted', 'Sign in to your book club.'),
    form,
    h('div.stack-sm.center.small', { style: { marginTop: '1.25rem' } },
      S.state.registration === 'open' ? h('p', 'New here? ', h('a', { href: '#/register' }, 'Make an account')) : h('p.muted', 'New here? Ask your club for an invite link.'),
      h('p.muted', 'Forgot your password? Ask whoever runs this Scealta to send you a reset link.'))));
}

function registerForm(invite, after) {
  return h('form.card.stack', { onsubmit: busy(async (e) => {
    const f = e.target;
    if (f.password.value !== f.password2.value) throw new Error('The two passwords are different.');
    const res = await post('/api/auth/register', { displayName: f.displayName.value, username: f.username.value, password: f.password.value, email: f.email.value, invite });
    toast('Welcome! 🎉');
    await signedIn(after || (res.clubId ? `#/club/${res.clubId}` : '#/'));
  }) },
  field('Your name', h('input', { name: 'displayName', required: true, autofocus: true, autocomplete: 'name', placeholder: 'e.g. Seán' }), 'What your club will see'),
  field('Pick a username', h('input', { name: 'username', required: true, pattern: '[a-zA-Z0-9_.\\-]{2,32}', autocomplete: 'username', autocapitalize: 'none' }), 'For signing in. Letters and numbers, no spaces.'),
  field('Email (optional)', h('input', { name: 'email', type: 'email', autocomplete: 'email' }), 'For meeting reminders. Never shared.'),
  h('div.two',
    field('Password', h('input', { name: 'password', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }), 'At least 8 characters'),
    field('Type it again', h('input', { name: 'password2', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }))),
  h('button.btn.primary.big.block', { type: 'submit' }, 'Join'));
}

export async function register(view) {
  if (S.state.registration !== 'open') {
    view.append(h('div.narrow', logo(), h('div.card.center', h('h2', 'Invite needed'), h('p', 'To join this Scealta you need an invite link from a club. Ask a club organiser to send you one.'), h('a.btn', { href: '#/login' }, 'Back to sign in'))));
    return;
  }
  view.append(h('div.narrow', logo(), h('h1.center', 'Join ' + S.state.instanceName), registerForm(null), h('p.center.small', { style: { marginTop: '1rem' } }, 'Already have an account? ', h('a', { href: '#/login' }, 'Sign in'))));
}

export async function join(view, code) {
  const inv = await get(`/api/invites/${code}`);
  const head = h('div.club-head', { style: { background: inv.color } }, h('p', 'You’re invited to join'), h('h1', inv.name), inv.description ? h('p', inv.description) : null, h('p.small', `${inv.members} member${inv.members === 1 ? '' : 's'}`));
  if (inv.expired) {
    view.append(h('div.narrow', head, h('div.card.center', h('p', 'This invite link has expired or been used up. Ask the club for a fresh one.'))));
    return;
  }
  if (S.me) {
    view.append(h('div.narrow', head, h('div.card.center.stack',
      h('p', `Signed in as ${S.me.displayName}.`),
      h('button.btn.primary.big', { onclick: busy(async () => { const r = await post(`/api/join/${code}`); toast(`Welcome to ${inv.name}! 🎉`); await signedIn(`#/club/${r.clubId}`); }) }, `Join ${inv.name}`))));
    return;
  }
  const loginBox = h('form.card.stack.hidden', { onsubmit: busy(async (e) => {
    await post('/api/auth/login', { username: e.target.username.value.trim(), password: e.target.password.value });
    const r = await post(`/api/join/${code}`);
    await signedIn(`#/club/${r.clubId}`);
  }) },
  field('Username', h('input', { name: 'username', required: true, autocomplete: 'username' })),
  field('Password', h('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })),
  h('button.btn.primary.block', { type: 'submit' }, 'Sign in and join'));
  const reg = registerForm(code);
  view.append(h('div.narrow', head,
    h('h2', 'Make your account'),
    reg,
    h('p.center.small', { style: { marginTop: '1rem' } }, 'Already have an account here? ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); loginBox.classList.remove('hidden'); reg.classList.add('hidden'); } }, 'Sign in instead')),
    loginBox));
}

export async function reset(view, token) {
  view.append(h('div.narrow', logo(), h('h1.center', 'Choose a new password'),
    h('form.card.stack', { onsubmit: busy(async (e) => {
      const f = e.target;
      if (f.password.value !== f.password2.value) throw new Error('The two passwords are different.');
      await post('/api/auth/reset', { token, password: f.password.value });
      toast('Password changed. You’re signed in!');
      await signedIn('#/');
    }) },
    field('New password', h('input', { name: 'password', type: 'password', required: true, minlength: 8, autofocus: true, autocomplete: 'new-password' }), 'At least 8 characters'),
    field('Type it again', h('input', { name: 'password2', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })),
    h('button.btn.primary.big.block', { type: 'submit' }, 'Save password'))));
}
