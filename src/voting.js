'use strict';
// Vote counting. Ranked-choice uses instant runoff so nobody "wastes" a vote on a long-shot pick.

/**
 * @param {'ranked'|'approval'|'single'} method
 * @param {number[]} optionIds
 * @param {{user_id:number, option_id:number, rank:number}[]} votes
 */
function tally(method, optionIds, votes) {
  const voters = new Set(votes.map((v) => v.user_id));
  if (method !== 'ranked') {
    const counts = Object.fromEntries(optionIds.map((id) => [id, 0]));
    for (const v of votes) if (v.option_id in counts) counts[v.option_id] += 1;
    const max = Math.max(0, ...Object.values(counts));
    const winners = max > 0 ? optionIds.filter((id) => counts[id] === max) : [];
    return { voters: voters.size, counts, winners, rounds: [] };
  }

  // Build ballots: each voter's choices in rank order.
  const byUser = new Map();
  for (const v of votes) {
    if (!byUser.has(v.user_id)) byUser.set(v.user_id, []);
    byUser.get(v.user_id).push(v);
  }
  const ballots = [...byUser.values()].map((b) => b.sort((a, c) => a.rank - c.rank).map((v) => v.option_id));

  let remaining = new Set(optionIds);
  const rounds = [];
  const firstChoice = Object.fromEntries(optionIds.map((id) => [id, 0]));
  for (const b of ballots) if (b[0] in firstChoice) firstChoice[b[0]] += 1;

  while (remaining.size > 0) {
    const counts = Object.fromEntries([...remaining].map((id) => [id, 0]));
    let active = 0;
    for (const b of ballots) {
      const top = b.find((id) => remaining.has(id));
      if (top !== undefined) { counts[top] += 1; active += 1; }
    }
    const round = { counts, eliminated: [] };
    rounds.push(round);
    if (active === 0) return { voters: voters.size, counts: firstChoice, winners: [], rounds };

    const values = Object.values(counts);
    const max = Math.max(...values);
    if (max * 2 > active) {
      const winners = [...remaining].filter((id) => counts[id] === max);
      return { voters: voters.size, counts: firstChoice, winners, rounds };
    }
    const min = Math.min(...values);
    let lowest = [...remaining].filter((id) => counts[id] === min);
    if (lowest.length > 1) {
      // Tie for last place: drop whichever is ranked lower overall (Borda score across all ballots).
      const n = remaining.size;
      const borda = Object.fromEntries(lowest.map((id) => [id, 0]));
      for (const b of ballots) {
        b.filter((id) => remaining.has(id)).forEach((id, i) => { if (id in borda) borda[id] += n - i; });
      }
      const minB = Math.min(...Object.values(borda));
      lowest = lowest.filter((id) => borda[id] === minB);
    }
    if (lowest.length === remaining.size) {
      // Everyone left is tied — it's a genuine tie.
      return { voters: voters.size, counts: firstChoice, winners: [...remaining], rounds };
    }
    round.eliminated = lowest;
    remaining = new Set([...remaining].filter((id) => !lowest.includes(id)));
  }
  return { voters: voters.size, counts: firstChoice, winners: [], rounds };
}

module.exports = { tally };
