// Small helpers shared by every screen. No frameworks, nothing to build.

/** Create an element. h('a.btn.primary', { href: '#/' }, 'Home') */
export function h(tag, attrs, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'required' || k === 'autofocus') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export const clear = (el, ...children) => { el.replaceChildren(); append(el, children); return el; };

// ---------- API ----------
export class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export async function api(method, path, body, { raw = false } = {}) {
  const opts = { method, headers: { 'x-scealta': '1' }, credentials: 'same-origin' };
  if (body !== undefined) {
    if (raw) { opts.body = body; opts.headers['Content-Type'] = 'text/plain'; }
    else { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  }
  let res;
  try { res = await fetch(path, opts); } catch { throw new ApiError(0, 'Cannot reach Scealta. Is it still running?'); }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth')) { location.hash = '#/login'; }
    throw new ApiError(res.status, data?.error || 'Something went wrong.');
  }
  return data;
}
export const get = (p) => api('GET', p);
export const post = (p, b = {}) => api('POST', p, b);
export const put = (p, b = {}) => api('PUT', p, b);
export const patch = (p, b = {}) => api('PATCH', p, b);
export const del = (p, b) => api('DELETE', p, b);

// ---------- Feedback ----------
export function toast(msg, kind = '') {
  const t = h(`div.toast${kind ? '.' + kind : ''}`, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3200);
}
export const oops = (e) => toast(e?.message || String(e), 'error');

/** Wrap a click handler: disables the button while working, shows errors nicely. */
export function busy(fn) {
  return async (ev) => {
    const btn = ev?.currentTarget instanceof HTMLElement ? ev.currentTarget : null;
    const submitBtn = ev?.type === 'submit' ? ev.target.querySelector('[type=submit]') : null;
    const target = submitBtn || btn;
    if (ev?.type === 'submit') ev.preventDefault();
    if (target) target.disabled = true;
    try { await fn(ev); } catch (e) { oops(e); } finally { if (target && target.isConnected) target.disabled = false; }
  };
}

export function modal(title, build, { wide = false } = {}) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    let done = false;
    const close = (value) => {
      if (done) return;
      done = true; back.remove(); document.removeEventListener('keydown', onKey); prev?.focus?.(); resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(undefined); };
    const box = h('div.modal', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, style: wide ? { maxWidth: '860px' } : null },
      h('button.btn.ghost.small.close', { onclick: () => close(undefined), 'aria-label': 'Close' }, '✕'),
      h('h2', title));
    const back = h('div.modal-back', { onmousedown: (e) => { if (e.target === back) close(undefined); } }, box);
    const content = build(close);
    if (content) box.append(content);
    document.body.append(back);
    document.addEventListener('keydown', onKey);
    setTimeout(() => (box.querySelector('[autofocus]') || box.querySelector('input, textarea, select, button:not(.close)'))?.focus(), 30);
  });
}

export function confirmBox(title, message, { yes = 'Yes', danger = false } = {}) {
  return modal(title, (close) => h('div',
    h('p', message),
    h('div.form-actions',
      h('button.btn', { onclick: () => close(false) }, 'Cancel'),
      h(`button.btn.${danger ? 'danger' : 'primary'}`, { onclick: () => close(true), autofocus: true }, yes))));
}

// ---------- Forms ----------
export function field(label, input, hint) {
  const id = input.id || `f${Math.random().toString(36).slice(2, 8)}`;
  input.id = id;
  return h('div.field', h('label', { for: id }, label, hint ? h('span.hint', hint) : null), input);
}
export const formData = (form) => Object.fromEntries(new FormData(form).entries());

// ---------- Dates ----------
const LOCALE = navigator.language || 'en';
export const fmtDate = (iso, opts = { month: 'short', day: 'numeric', year: 'numeric' }) => iso ? new Date(iso).toLocaleDateString(LOCALE, opts) : '';
export const fmtDay = (iso) => fmtDate(iso, { weekday: 'short', month: 'short', day: 'numeric' });
export const fmtTime = (iso) => new Date(iso).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' });
export const fmtDateTime = (iso) => `${fmtDate(iso, { weekday: 'long', month: 'long', day: 'numeric' })} at ${fmtTime(iso)}`;
export function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
  const steps = [[60, 'second'], [3600, 'minute', 60], [86400, 'hour', 3600], [604800, 'day', 86400], [2629800, 'week', 604800], [31557600, 'month', 2629800], [Infinity, 'year', 31557600]];
  for (const [limit, unit, div = 1] of steps) if (Math.abs(s) < limit) return rtf.format(-Math.round(s / div), unit);
  return '';
}
export function until(iso) {
  const days = Math.round((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}
/** ISO → value for <input type="datetime-local"> in the viewer's own time zone. */
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const toDateInput = (iso) => (iso ? toLocalInput(iso).slice(0, 10) : '');
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

// ---------- Text ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/**
 * Friendly formatting for messages. Everything is escaped first, then a few marks are allowed:
 * **bold**, *italic*, ||spoiler||, > quote, links, @mentions.
 */
export function md(text) {
  const lines = escapeHtml(text).split('\n');
  const out = [];
  let quote = [];
  const flush = () => { if (quote.length) { out.push(`<blockquote>${quote.join('<br>')}</blockquote>`); quote = []; } };
  for (const line of lines) {
    if (line.startsWith('&gt; ')) { quote.push(line.slice(5)); continue; }
    flush();
    out.push(line);
  }
  flush();
  return out.join('\n')
    .replace(/\|\|(.+?)\|\|/g, '<span class="spoiler" tabindex="0" title="Spoiler — tap to show">$1</span>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s).,!?]|$)/gm, '$1<em>$2</em>')
    .replace(/(^|\s)(https?:\/\/[^\s<]+[^\s<.,!?)])/g, (m, pre, u) => `${pre}<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`)
    .replace(/(^|\s)@([a-zA-Z0-9_.-]{2,32})/g, '$1<b>@$2</b>')
    .replace(/\n(?!<blockquote>)/g, '<br>');
}

export const initials = (name) => String(name || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('');
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function copy(text) {
  (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast('Copied! Now paste it anywhere.'), () => {
    const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: 0 } });
    document.body.append(ta); ta.select();
    try { document.execCommand('copy'); toast('Copied!'); } catch { toast('Select the text and copy it.'); }
    ta.remove();
  });
}

// ---------- Display prefs ----------
export const prefs = {
  get() { try { return JSON.parse(localStorage.getItem('scealta-prefs') || '{}'); } catch { return {}; } },
  set(p) {
    const next = { ...prefs.get(), ...p };
    localStorage.setItem('scealta-prefs', JSON.stringify(next));
    const r = document.documentElement;
    if (next.theme && next.theme !== 'auto') r.dataset.theme = next.theme; else delete r.dataset.theme;
    if (next.size && next.size !== 'normal') r.dataset.size = next.size; else delete r.dataset.size;
    if (next.font && next.font !== 'normal') r.dataset.font = next.font; else delete r.dataset.font;
  },
};
