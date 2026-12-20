'use strict';
// Runs once a minute: meeting reminders, closing polls on time, nightly backups, tidying old sessions.

module.exports = (app) => {
  const { db } = app;
  let lastBackupDay = '';

  async function tick() {
    const now = new Date();
    const nowIso = now.toISOString();

    // Reminders ~24 hours before each meeting.
    const soon = new Date(now.getTime() + 24 * 3600e3).toISOString();
    for (const m of db.all('SELECT * FROM meetings WHERE reminder_sent = 0 AND starts_at > ? AND starts_at <= ?', nowIso, soon)) {
      db.run('UPDATE meetings SET reminder_sent = 1 WHERE id = ?', m.id);
      const t = new Date(m.starts_at).toLocaleString('en', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
      app.notify.club({ clubId: m.club_id, email: true, webhook: true, link: `/club/${m.club_id}/meetings`,
        text: `Reminder: ${m.title} is ${t}${m.location ? ` at ${m.location}` : ''}${m.video_url ? ' (online link in Scealta)' : ''}. See you there! 📚` });
    }

    // Close polls whose time is up.
    for (const p of db.all("SELECT * FROM polls WHERE status = 'open' AND closes_at IS NOT NULL AND closes_at <= ?", nowIso)) app.closePoll(p, null);

    // Nightly automatic backup, keep two weeks.
    const day = nowIso.slice(0, 10);
    if (day !== lastBackupDay && db.get('SELECT COUNT(*) n FROM users').n > 0) {
      lastBackupDay = day;
      const already = require('node:fs').readdirSync(require('node:path').join(db.dataDir, 'backups')).some((f) => f.includes(day) && f.endsWith('-auto.db'));
      if (!already) { app.makeBackup('auto'); app.pruneBackups(14); }
    }

    db.run('DELETE FROM sessions WHERE expires_at < ?', nowIso);
    db.run('DELETE FROM reset_tokens WHERE expires_at < ?', nowIso);
  }

  return { tick };
};
