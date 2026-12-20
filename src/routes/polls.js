'use strict';
// Picking the next book (or a date, or anything): nominations, pitches, and fair voting.
const { fail, readJson, str, int, isoDate } = require('../http');
const { tally } = require('../voting');

module.exports = (r, app) => {
  const { db } = app;

  function pollJson(p, ctx, isOrganiser) {
    const options = db.all(`SELECT o.*, u.display_name nominatedByName FROM poll_options o LEFT JOIN users u ON u.id = o.nominated_by WHERE o.poll_id = ? ORDER BY o.id`, p.id);
    const votes = db.all('SELECT user_id, option_id, rank FROM votes WHERE poll_id = ?', p.id);
    const result = tally(p.method, options.map((o) => o.id), votes);
    const showResults = p.status === 'closed' || !p.hide_results;
    const voters = db.all(`SELECT DISTINCT u.id, u.display_name displayName, u.color FROM votes v JOIN users u ON u.id = v.user_id WHERE v.poll_id = ?`, p.id);
    const myVotes = votes.filter((v) => v.user_id === ctx.user.id).sort((a, b) => a.rank - b.rank).map((v) => v.option_id);
    return {
      id: p.id, clubId: p.club_id, title: p.title, kind: p.kind, method: p.method, status: p.status,
      allowNominations: !!p.allow_nominations, hideResults: !!p.hide_results, anonymous: !!p.anonymous,
      closesAt: p.closes_at, createdAt: p.created_at, canManage: isOrganiser || p.created_by === ctx.user.id,
      options: options.map((o) => ({
        id: o.id, label: o.label, pitch: o.pitch, nominatedBy: o.nominatedByName, mine: o.nominated_by === ctx.user.id,
        book: o.book_id ? app.bookJson(db.get('SELECT * FROM books WHERE id = ?', o.book_id)) : null,
        votes: showResults ? result.counts[o.id] : null,
        voters: showResults && !p.anonymous ? votes.filter((v) => v.option_id === o.id).map((v) => voters.find((x) => x.id === v.user_id)?.displayName) : null,
      })),
      voters, myVotes, showResults,
      winners: showResults ? result.winners : [],
      rounds: showResults && p.method === 'ranked' ? result.rounds : [],
      memberCount: db.get('SELECT COUNT(*) n FROM club_members WHERE club_id = ?', p.club_id).n,
    };
  }

  function guard(ctx) {
    const p = db.get('SELECT * FROM polls WHERE id = ?', Number(ctx.params.id));
    if (!p) fail(404, 'That vote was removed.');
    const m = app.member(ctx, p.club_id);
    return { p, isOrganiser: ['owner', 'admin'].includes(m.role) };
  }

  r.get('/api/clubs/:id/polls', (ctx) => {
    const clubId = Number(ctx.params.id);
    const m = app.member(ctx, clubId);
    const isOrganiser = ['owner', 'admin'].includes(m.role);
    return db.all("SELECT * FROM polls WHERE club_id = ? ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 40", clubId)
      .map((p) => pollJson(p, ctx, isOrganiser));
  });

  function addOption(pollId, o, userId) {
    const bookId = o.bookId ? int(o.bookId) : null;
    let label = str(o.label, 200);
    if (bookId) {
      const bk = db.get('SELECT title, authors FROM books WHERE id = ?', bookId);
      if (!bk) fail(400, 'That book is not in the library.');
      label = bk.authors ? `${bk.title} — ${bk.authors}` : bk.title;
      if (db.get('SELECT 1 FROM poll_options WHERE poll_id = ? AND book_id = ?', pollId, bookId)) fail(409, 'That book is already on the ballot.');
    }
    if (!label) fail(400, 'Each choice needs a name.');
    return Number(db.run('INSERT INTO poll_options (poll_id, label, book_id, pitch, nominated_by) VALUES (?, ?, ?, ?, ?)', pollId, label, bookId, str(o.pitch, 1000), userId).lastInsertRowid);
  }

  r.post('/api/clubs/:id/polls', async (ctx) => {
    const clubId = Number(ctx.params.id);
    app.member(ctx, clubId);
    const b = await readJson(ctx.req);
    const kind = ['book', 'date', 'general'].includes(b.kind) ? b.kind : 'book';
    const method = ['ranked', 'approval', 'single'].includes(b.method) ? b.method : 'ranked';
    const id = db.tx(() => {
      const pid = Number(db.run(`INSERT INTO polls (club_id, title, kind, method, allow_nominations, hide_results, anonymous, closes_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, clubId, str(b.title, 150, { required: true, name: 'question' }), kind, method,
      b.allowNominations === false ? 0 : 1, b.hideResults === false ? 0 : 1, b.anonymous === false ? 0 : 1, isoDate(b.closesAt), ctx.user.id).lastInsertRowid);
      for (const o of (b.options || []).slice(0, 40)) addOption(pid, o, ctx.user.id);
      return pid;
    });
    app.notify.club({ clubId, exceptUserId: ctx.user.id, email: true, webhook: true, link: `/club/${clubId}/vote`,
      text: `New vote: “${str(b.title, 150)}”${b.allowNominations === false ? '' : ' — add your picks and vote'} 🗳️` });
    app.emitClub(clubId, 'polls');
    return { id };
  });

  r.post('/api/polls/:id/options', async (ctx) => {
    const { p, isOrganiser } = guard(ctx);
    if (p.status !== 'open') fail(400, 'This vote is closed.');
    if (!p.allow_nominations && !isOrganiser) fail(403, 'This vote is not taking new suggestions.');
    const b = await readJson(ctx.req);
    const id = addOption(p.id, b, ctx.user.id);
    app.emitClub(p.club_id, 'polls');
    return { id };
  });

  r.delete('/api/polls/:pid/options/:oid', (ctx) => {
    ctx.params.id = ctx.params.pid;
    const { p, isOrganiser } = guard(ctx);
    const o = db.get('SELECT * FROM poll_options WHERE id = ? AND poll_id = ?', Number(ctx.params.oid), p.id);
    if (!o) fail(404, 'That choice was removed.');
    if (o.nominated_by !== ctx.user.id && !isOrganiser) fail(403, 'You can only remove your own suggestions.');
    db.run('DELETE FROM poll_options WHERE id = ?', o.id);
    app.emitClub(p.club_id, 'polls');
  });

  r.post('/api/polls/:id/vote', async (ctx) => {
    const { p } = guard(ctx);
    if (p.status !== 'open') fail(400, 'This vote is closed.');
    const b = await readJson(ctx.req);
    const valid = new Set(db.all('SELECT id FROM poll_options WHERE poll_id = ?', p.id).map((o) => o.id));
    const ids = [...new Set((b.optionIds || []).map(Number))].filter((id) => valid.has(id));
    if (p.method === 'single' && ids.length > 1) fail(400, 'Pick just one.');
    db.tx(() => {
      db.run('DELETE FROM votes WHERE poll_id = ? AND user_id = ?', p.id, ctx.user.id);
      ids.forEach((oid, i) => db.run('INSERT INTO votes (poll_id, user_id, option_id, rank) VALUES (?, ?, ?, ?)', p.id, ctx.user.id, oid, i + 1));
    });
    app.emitClub(p.club_id, 'polls');
  });

  function closePoll(p, byUserId) {
    db.run("UPDATE polls SET status = 'closed' WHERE id = ?", p.id);
    const options = db.all('SELECT id, label FROM poll_options WHERE poll_id = ?', p.id);
    const result = tally(p.method, options.map((o) => o.id), db.all('SELECT user_id, option_id, rank FROM votes WHERE poll_id = ?', p.id));
    const names = result.winners.map((id) => options.find((o) => o.id === id)?.label).filter(Boolean);
    const text = names.length === 1 ? `The vote “${p.title}” is in: ${names[0]} wins! 🎉`
      : names.length > 1 ? `The vote “${p.title}” ended in a tie between ${names.join(' and ')}.` : `The vote “${p.title}” closed with no votes.`;
    app.notify.club({ clubId: p.club_id, exceptUserId: byUserId, email: true, webhook: true, link: `/club/${p.club_id}/vote`, text });
    app.emitClub(p.club_id, 'polls');
  }
  app.closePoll = closePoll;

  r.post('/api/polls/:id/close', (ctx) => {
    const { p, isOrganiser } = guard(ctx);
    if (!isOrganiser && p.created_by !== ctx.user.id) fail(403, 'Only organisers or whoever started the vote can close it.');
    if (p.status !== 'open') fail(400, 'Already closed.');
    closePoll(p, null);
  });

  r.post('/api/polls/:id/reopen', (ctx) => {
    const { p, isOrganiser } = guard(ctx);
    if (!isOrganiser && p.created_by !== ctx.user.id) fail(403, 'Only organisers or whoever started the vote can reopen it.');
    db.run("UPDATE polls SET status = 'open', closes_at = NULL WHERE id = ?", p.id);
    app.emitClub(p.club_id, 'polls');
  });

  r.delete('/api/polls/:id', (ctx) => {
    const { p, isOrganiser } = guard(ctx);
    if (!isOrganiser && p.created_by !== ctx.user.id) fail(403, 'Only organisers or whoever started the vote can delete it.');
    db.run('DELETE FROM polls WHERE id = ?', p.id);
    app.emitClub(p.club_id, 'polls');
  });
};
