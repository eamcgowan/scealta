// Scealta front end: routing, the app frame, and live updates.
import { h, clear, get, post, toast, oops } from './lib.js';
import { S, clearLive, dispatchLive } from './store.js';
import * as auth from './views/auth.js';
import * as home from './views/home.js';
import * as club from './views/club.js';
import * as read from './views/read.js';
import * as meetings from './views/meetings.js';
import * as vote from './views/vote.js';
import * as shelf from './views/shelf.js';
import * as account from './views/account.js';

const main = document.getElementById('main');

const routes = [
  [/^\/setup$/, auth.setup, { public: true }],
  [/^\/login$/, auth.login, { public: true }],
  [/^\/register$/, auth.register, { public: true }],
  [/^\/join\/([\w-]+)$/, auth.join, { public: true }],
  [/^\/reset\/([\w-]+)$/, auth.reset, { public: true }],
  [/^\/help$/, account.help, { public: true }],
  [/^\/?$/, home.home],
  [/^\/clubs\/new$/, home.newClub],
  [/^\/club\/(\d+)$/, club.overview],
  [/^\/club\/(\d+)\/chat$/, club.chat],
  [/^\/club\/(\d+)\/meetings$/, meetings.view],
  [/^\/club\/(\d+)\/vote$/, vote.view],
  [/^\/club\/(\d+)\/shelf$/, club.bookshelf],
  [/^\/club\/(\d+)\/members$/, club.members],
  [/^\/club\/(\d+)\/settings$/, club.settings],
  [/^\/club\/(\d+)\/read\/(\d+)$/, read.view],
  [/^\/book\/(\d+)$/, shelf.book],
  [/^\/shelf$/, shelf.view],
  [/^\/me$/, account.profile],
  [/^\/notifications$/, account.notifications],
  [/^\/admin$/, account.admin],
];

async function loadState() {
  S.state = await get('/api/state');
  S.me = S.state.user;
  document.title = S.state.instanceName === 'Scealta' ? 'Scealta' : `${S.state.instanceName} · Scealta`;
}

function frame() {
  const top = document.getElementById('topbar');
  const bottom = document.getElementById('bottomnav');
  if (!S.me) { top.classList.add('hidden'); bottom.classList.add('hidden'); return; }
  top.classList.remove('hidden'); bottom.classList.remove('hidden');
  const badge = () => (S.unread ? h('span.badge', S.unread > 9 ? '9+' : String(S.unread)) : null);
  const links = [
    ['#/', '🏠', 'Home'],
    ['#/shelf', '📚', 'My shelf'],
    ['#/notifications', '🔔', 'News', true],
    ['#/me', '🙂', 'Me'],
  ];
  if (S.me.isAdmin) links.push(['#/admin', '⚙️', 'Admin']);
  clear(top, h('div.topbar-inner',
    h('a.brand', { href: '#/' }, h('img', { src: '/icon.svg', alt: '' }), S.state.instanceName),
    h('nav.nav', { 'aria-label': 'Main' }, links.map(([href, ico, label, b]) => h('a', { href, 'data-nav': href }, h('span', { 'aria-hidden': 'true' }, ico + ' '), h('span.label', label), b ? badge() : null)))));
  clear(bottom, links.slice(0, 4).concat([['#/help', '❓', 'Help']]).map(([href, ico, label, b]) => h('a', { href, 'data-nav': href }, h('span.ico', { 'aria-hidden': 'true' }, ico), label, b ? badge() : null)));
  markActive();
}
function markActive() {
  const hash = location.hash || '#/';
  for (const a of document.querySelectorAll('[data-nav]')) {
    const href = a.getAttribute('data-nav');
    a.classList.toggle('active', href === '#/' ? hash === '#/' || hash === '' || hash.startsWith('#/club') : hash.startsWith(href));
  }
}

export async function refreshUnread() {
  if (!S.me) return;
  try {
    const n = await get('/api/notifications');
    if (n.unread !== S.unread) { S.unread = n.unread; frame(); }
  } catch { /* offline */ }
}

let es = null;
function connectLive() {
  if (es || !S.me || !window.EventSource) return;
  es = new EventSource('/api/events');
  es.onmessage = (m) => {
    let e; try { e = JSON.parse(m.data); } catch { return; }
    if (e.type === 'notification') refreshUnread();
    dispatchLive(e);
  };
  es.onerror = () => { /* the browser reconnects by itself */ };
}
export function disconnectLive() { es?.close(); es = null; }

let navSeq = 0;
async function route() {
  const seq = ++navSeq;
  const path = (location.hash || '#/').slice(1) || '/';
  clearLive();
  if (!S.state) {
    try { await loadState(); } catch (e) { clear(main, h('div.empty', h('span.big', '📡'), e.message)); return; }
  }
  if (S.state.setupNeeded && !path.startsWith('/setup')) { location.replace('#/setup'); return; }
  const match = routes.map(([re, fn, opts]) => [re.exec(path), fn, opts || {}]).find(([m]) => m);
  if (!match) { clear(main, h('div.empty', h('span.big', '🧭'), 'That page does not exist. ', h('a', { href: '#/' }, 'Go home'))); return; }
  const [m, fn, opts] = match;
  if (!opts.public && !S.me) { sessionStorage.setItem('scealta-after-login', location.hash); location.replace('#/login'); return; }
  frame();
  clear(main, h('div.spinner', { 'aria-label': 'Loading' }));
  try {
    const view = h('div');
    await fn(view, ...m.slice(1));
    if (seq !== navSeq) return;
    clear(main, view);
    main.focus({ preventScroll: true });
    if (!location.hash.includes('#post-')) window.scrollTo(0, 0);
  } catch (e) {
    if (seq !== navSeq) return;
    if (e.status === 401) return;
    clear(main, h('div.empty', h('span.big', '😕'), e.message, h('p', h('a', { href: '#/' }, 'Go home'))));
  }
}

/** After sign-in / sign-up / setup. */
export async function signedIn(target) {
  await loadState();
  connectLive();
  refreshUnread();
  const after = sessionStorage.getItem('scealta-after-login');
  sessionStorage.removeItem('scealta-after-login');
  location.hash = target || after || '#/';
  if ((target || after || '#/') === location.hash) route();
}
export async function signOut() {
  await post('/api/auth/logout');
  disconnectLive();
  S.state = null; S.me = null;
  location.hash = '#/login';
}
export const reload = route;

// Spoiler tags inside messages: tap to reveal.
document.addEventListener('click', (e) => {
  const sp = e.target.closest?.('.spoiler');
  if (sp) sp.classList.toggle('shown');
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.classList?.contains('spoiler')) e.target.classList.toggle('shown');
});

window.addEventListener('hashchange', () => { markActive(); route(); });
window.addEventListener('unhandledrejection', (e) => { if (e.reason?.message) oops(e.reason); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshUnread(); });

if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
  navigator.serviceWorker?.register('/sw.js').catch(() => {});
}

(async () => {
  try { await loadState(); } catch (e) { clear(main, h('div.empty', h('span.big', '📡'), e.message)); return; }
  if (S.me) { connectLive(); refreshUnread(); }
  route();
})();

export { toast };
