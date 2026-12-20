// Shared app state and live-update subscriptions.
export const S = { state: null, me: null, unread: 0 };

/** True while someone is typing in a form that a refresh would wipe (composers are safe: they persist). */
function typingSomewhere() {
  const a = document.activeElement;
  return !!(a && a.matches?.('input, textarea') && a.value && !a.closest('.composer') && a.type !== 'range');
}

let listeners = [];
/**
 * Re-run fn when the server says something changed.
 * @param {(e:{type:string, clubId?:number, scope?:string}) => boolean} match
 * @param {() => void} fn
 */
export function onLive(match, fn) {
  let t;
  const run = () => { if (typingSomewhere()) t = setTimeout(run, 2000); else fn(); };
  listeners.push({ match, fn: () => { clearTimeout(t); t = setTimeout(run, 250); } });
}
export const clearLive = () => { listeners = []; };
export function dispatchLive(e) { for (const l of listeners) if (l.match(e)) l.fn(); }

export const isOrganiser = (club) => club && ['owner', 'admin'].includes(club.myRole);
