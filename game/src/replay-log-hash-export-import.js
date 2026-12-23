// Deterministic duel log: canonical JSON, short FNV-1a hash, export/import.
// Same seed + same two bots always produce the identical log and hash.

export function canonicalDuelLog(duel) {
  return {
    schema: 'botarena-duel-log/v1',
    seed: duel.seed, botA: duel.botA, botB: duel.botB,
    totals: duel.totals, winnerBotId: duel.winnerBotId,
    rows: duel.playings.flatMap((p) => p.rows.map((r) => ({
      playing: r.playing, order: r.order, size: r.size, ceiling: r.ceiling,
      cost: r.cost,
      bids: r.bids.map((b) => ({ seat: b.seat, botId: b.botId, bid: b.bid, valid: b.valid })),
      winnerSeat: r.winnerSeat, profit: r.profit,
      capacityAfter: r.capacityAfter, scoreAfter: r.scoreAfter,
    }))),
  };
}

export function duelLogHash(duel) {
  const text = JSON.stringify(canonicalDuelLog(duel));
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function exportDuelLogJson(duel) {
  return JSON.stringify({ ...canonicalDuelLog(duel), hash: duelLogHash(duel) }, null, 2);
}

export function importDuelLogJson(text) {
  const log = JSON.parse(text);
  if (log.schema !== 'botarena-duel-log/v1' || !Array.isArray(log.rows)) {
    throw new Error('not a botarena-duel-log/v1 document');
  }
  return log;
}

export function replayRowsWithReasons(duel) {
  return duel.playings.flatMap((p) => p.rows);
}

// Per-bot bid statistics for one duel (Replay screen + tests).
export function duelStats(duel) {
  const rows = duel.playings.flatMap((p) => p.rows);
  const stats = {};
  for (const botId of [duel.botA, duel.botB]) {
    const mine = rows.map((r) => ({ row: r, bid: r.bids.find((b) => b.botId === botId) }));
    const placed = mine.filter((m) => m.bid.bid !== null);
    const wins = mine.filter((m) => m.row.winnerBotId === botId);
    stats[botId] = {
      total: duel.totals[botId],
      ordersWon: wins.length,
      tieWins: wins.filter((m) => m.row.bids[0].bid !== null
        && m.row.bids[0].bid === m.row.bids[1].bid).length,
      passes: mine.length - placed.length,
      invalid: placed.filter((m) => !m.bid.valid).length,
      avgBid: placed.length ? placed.reduce((n, m) => n + m.bid.bid, 0) / placed.length : 0,
      avgProfitPerWin: wins.length ? wins.reduce((n, m) => n + m.row.profit, 0) / wins.length : 0,
      capacityUsed: wins.reduce((n, m) => n + m.row.size, 0),
    };
  }
  return stats;
}

// CSV export (Developer screen): leaderboard table and full duel log.
const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const csvLines = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

export function leaderboardCsv(table) {
  return csvLines([
    ['rank', 'bot', 'played', 'wins', 'draws', 'losses', 'league_points', 'avg_score'],
    ...table.map((r, i) => [i + 1, r.name, r.played, r.wins, r.draws, r.losses,
      r.leaguePoints, r.avgScore.toFixed(2)]),
  ]);
}

export function duelLogCsv(duel) {
  const rows = duel.playings.flatMap((p) => p.rows);
  return csvLines([
    ['seed', 'hash', 'playing', 'order', 'size', 'ceiling', 'cost',
      'seat_a_bot', 'seat_a_bid', 'seat_a_valid', 'seat_b_bot', 'seat_b_bid',
      'seat_b_valid', 'winner_seat', 'winner_bot', 'profit',
      'capacity_a_after', 'capacity_b_after', 'score_a_after', 'score_b_after'],
    ...rows.map((r) => [duel.seed, duelLogHash(duel), r.playing, r.order, r.size,
      r.ceiling, r.cost, r.bids[0].botId, r.bids[0].bid ?? 'pass', r.bids[0].valid,
      r.bids[1].botId, r.bids[1].bid ?? 'pass', r.bids[1].valid,
      r.winnerSeat ?? 'nobody', r.winnerBotId ?? 'nobody', r.profit,
      r.capacityAfter.A, r.capacityAfter.B, r.scoreAfter.A, r.scoreAfter.B]),
  ]);
}
