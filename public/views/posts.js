// Message list + composer, used by club chat and spoiler-safe book discussions.
import { h, clear, post, patch, del, busy, md, ago, confirmBox } from '../lib.js';
import { S } from '../store.js';
import { avatar } from '../components.js';

const EMOJI = ['❤️', '😂', '😮', '😢', '🔥', '👏', '🤔', '📚'];

/**
 * @param {object[]} posts
 * @param {object} o
 * @param {() => void} o.reload
 * @param {boolean} o.isOrganiser
 * @param {(post) => string} [o.label]  small tag shown on a post (e.g. which part of the book)
 * @param {(parentId, el) => void} [o.onReply]
 */
export function postList(posts, o) {
  const byParent = new Map();
  for (const p of posts) {
    const k = p.parentId || 0;
    if (!byParent.has(k)) byParent.set(k, []);
    byParent.get(k).push(p);
  }
  const one = (p, depth) => {
    const replies = depth === 0 ? (byParent.get(p.id) || []) : [];
    if (p.locked) {
      return h('div.post.locked', { id: `post-${p.id}` }, avatar(p.user),
        h('div.bubble', h('div.meta', h('b', p.user.displayName), h('span', ago(p.createdAt))),
          h('div.body', `🔒 Spoiler-safe: this unlocks when you reach ${Math.round(p.atPct)}%.`),
          replies.length ? h('div.tiny', `${replies.length} repl${replies.length === 1 ? 'y' : 'ies'} hidden too`) : null));
    }
    const bodyEl = h('div.body', { html: md(p.body) });
    const actions = h('div.actions');
    for (const [emoji, users] of Object.entries(p.reactions || {})) {
      actions.append(h(`button.react${users.includes(S.me.id) ? '.mine' : ''}`, { onclick: busy(async () => { await post(`/api/posts/${p.id}/react`, { emoji }); o.reload(); }), 'aria-label': `${emoji} ${users.length}` }, `${emoji} ${users.length}`));
    }
    const picker = h('span.hidden', EMOJI.map((emoji) => h('button.react', { onclick: busy(async () => { await post(`/api/posts/${p.id}/react`, { emoji }); o.reload(); }) }, emoji)));
    actions.append(
      h('button.btn.ghost.small', { onclick: () => picker.classList.toggle('hidden'), 'aria-label': 'React' }, '☺︎＋'), picker,
      depth === 0 && o.onReply ? h('button.btn.ghost.small', { onclick: () => o.onReply(p.id, replyBox) }, 'Reply') : null,
      p.mine ? h('button.btn.ghost.small', { onclick: () => editPost(p, bodyEl, o.reload) }, 'Edit') : null,
      o.isOrganiser && depth === 0 ? h('button.btn.ghost.small', { onclick: busy(async () => { await patch(`/api/posts/${p.id}`, { pinned: !p.pinned }); o.reload(); }) }, p.pinned ? 'Unpin' : 'Pin') : null,
      p.mine || o.isOrganiser ? h('button.btn.ghost.small', { onclick: busy(async () => { if (await confirmBox('Delete message?', 'This cannot be undone.', { yes: 'Delete', danger: true })) { await del(`/api/posts/${p.id}`); o.reload(); } }) }, 'Delete') : null,
    );
    const replyBox = h('div');
    const tag = o.label?.(p);
    return h(`div.post${p.pinned ? '.pinned' : ''}`, { id: `post-${p.id}` }, avatar(p.user),
      h('div.bubble',
        h('div.meta', h('b', p.user.displayName), h('span', ago(p.createdAt)), p.editedAt ? h('span', '(edited)') : null, p.pinned ? h('span', '📌 pinned') : null, tag ? h('span.chip.off', { style: { padding: '0 .5rem' } }, tag) : null),
        bodyEl, actions,
        replies.length ? h('div.replies', replies.map((r) => one(r, 1))) : null,
        replyBox));
  };
  const top = byParent.get(0) || [];
  if (!top.length) return h('div.empty', h('span.big', '💬'), 'No messages yet. Say hello!');
  return h('div.posts', top.map((p) => one(p, 0)));
}

function editPost(p, bodyEl, reload) {
  const ta = h('textarea', { value: p.body });
  const form = h('form.stack-sm', { onsubmit: busy(async () => { await patch(`/api/posts/${p.id}`, { body: ta.value }); reload(); }) },
    ta, h('div.row', h('button.btn.small.primary', { type: 'submit' }, 'Save'), h('button.btn.small', { type: 'button', onclick: () => form.replaceWith(bodyEl) }, 'Cancel')));
  bodyEl.replaceWith(form);
  ta.focus();
}

/** Composer. `extra` lets callers add controls (like "which part of the book"). */
export function composer({ placeholder, onSend, extra }) {
  const ta = h('textarea', { placeholder, 'aria-label': placeholder, rows: 3 });
  const form = h('form.composer.stack-sm', { onsubmit: busy(async () => {
    if (!ta.value.trim()) return;
    await onSend(ta.value);
    ta.value = '';
  }) },
  ta,
  h('div.row.between', h('div.row', extra || null, h('span.tiny.muted', '**bold**  *italic*  ||spoiler||  > quote  @name')), h('button.btn.primary', { type: 'submit' }, 'Send')));
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.requestSubmit(); });
  return form;
}

export function replyComposer(container, onSend) {
  clear(container, h('form.stack-sm', { style: { marginTop: '.6rem' }, onsubmit: busy(async (e) => {
    const ta = e.target.querySelector('textarea');
    if (!ta.value.trim()) return;
    await onSend(ta.value);
    clear(container);
  }) }, h('textarea', { placeholder: 'Write a reply…', rows: 2, autofocus: true }), h('div.row', h('button.btn.small.primary', { type: 'submit' }, 'Reply'), h('button.btn.small', { type: 'button', onclick: () => clear(container) }, 'Cancel'))));
  container.querySelector('textarea').focus();
}
