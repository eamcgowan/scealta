'use strict';
// Notifications go to three places: the in-app bell, email (if set up), and a club webhook (Discord/Slack/etc).
const { sendMail } = require('./mailer');

// Live-update hub (Server-Sent Events). Browsers subscribe and refresh when something in their club changes.
class Hub {
  constructor() { this.clients = new Set(); }
  subscribe(res, userId, clubIds) {
    const c = { res, userId, clubIds: new Set(clubIds) };
    this.clients.add(c);
    return () => this.clients.delete(c);
  }
  emit(event) {
    const data = `data: ${JSON.stringify(event)}\n\n`;
    for (const c of this.clients) {
      if (event.userId && c.userId !== event.userId) continue;
      if (event.clubId && !c.clubIds.has(event.clubId)) continue;
      try { c.res.write(data); } catch { this.clients.delete(c); }
    }
  }
  addClub(userId, clubId) { for (const c of this.clients) if (c.userId === userId) c.clubIds.add(clubId); }
}

function createNotifier(db, hub, log = console) {
  const smtp = () => {
    const host = db.setting('smtp_host');
    if (!host) return null;
    return { host, port: db.setting('smtp_port', '587'), user: db.setting('smtp_user'), pass: db.setting('smtp_pass'), from: db.setting('smtp_from') };
  };
  const baseUrl = () => db.setting('base_url').replace(/\/$/, '');

  async function webhook(url, text) {
    if (!url) return;
    try {
      // "content" is understood by Discord, "text" by Slack, Mattermost, Google Chat and ntfy-style relays.
      await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text, text }), signal: AbortSignal.timeout(8000) });
    } catch (e) { log.warn?.(`webhook failed: ${e.message}`); }
  }

  /**
   * Tell members of a club about something.
   * @param {object} o
   * @param {number} o.clubId
   * @param {string} o.text   short sentence
   * @param {string} [o.link] app route like "/club/3/vote"
   * @param {number} [o.exceptUserId] usually the person who did the thing
   * @param {number[]} [o.onlyUserIds]
   * @param {boolean} [o.email] also send email
   * @param {boolean} [o.webhook] also post to club webhook
   */
  async function club(o) {
    const clubRow = db.get('SELECT * FROM clubs WHERE id = ?', o.clubId);
    if (!clubRow) return;
    let members = db.all('SELECT u.* FROM club_members m JOIN users u ON u.id = m.user_id WHERE m.club_id = ?', o.clubId);
    if (o.onlyUserIds) members = members.filter((m) => o.onlyUserIds.includes(m.id));
    if (o.exceptUserId) members = members.filter((m) => m.id !== o.exceptUserId);
    for (const m of members) {
      db.run('INSERT INTO notifications (user_id, club_id, text, link) VALUES (?, ?, ?, ?)', m.id, o.clubId, o.text, o.link || '');
      hub.emit({ type: 'notification', userId: m.id });
    }
    const link = o.link && baseUrl() ? `${baseUrl()}/#${o.link}` : '';
    if (o.email) {
      const cfg = smtp();
      if (cfg) {
        for (const m of members) {
          if (!m.email || !m.email_notify) continue;
          sendMail(cfg, {
            to: m.email,
            subject: `${clubRow.name}: ${o.text}`.slice(0, 150),
            text: `Hi ${m.display_name},\n\n${o.text}\n\n${link ? `Open it here: ${link}\n\n` : ''}— ${clubRow.name}, on Scealta\n\n(You can turn these emails off on your profile page.)`,
          }).catch((e) => log.warn?.(`email to ${m.username} failed: ${e.message}`));
        }
      }
    }
    if (o.webhook) await webhook(clubRow.webhook_url, `📚 **${clubRow.name}** — ${o.text}${link ? `\n${link}` : ''}`);
  }

  function user(userId, text, link = '', clubId = null) {
    db.run('INSERT INTO notifications (user_id, club_id, text, link) VALUES (?, ?, ?, ?)', userId, clubId, text, link);
    hub.emit({ type: 'notification', userId });
  }

  return { club, user, webhook, smtp, sendMail: (to, subject, text) => sendMail(smtp(), { to, subject, text }) };
}

module.exports = { Hub, createNotifier };
