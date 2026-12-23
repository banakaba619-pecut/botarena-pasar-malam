// Round-robin leaderboard (each pair, both seat orders inside every duel)
// and version comparison (X vs Y against the same opponents, same seeds).
import { runDuel } from './duel-engine-sealed-bid.js';

export function roundRobinLeaderboard(bots, seeds) {
  const table = new Map(bots.map((b) => [b.id, {
    botId: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0,
    leaguePoints: 0, scoreSum: 0,
  }]));
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        const duel = runDuel(bots[i], bots[j], seed);
        for (const bot of [bots[i], bots[j]]) {
          const row = table.get(bot.id);
          row.played += 1;
          row.scoreSum += duel.totals[bot.id];
          if (duel.draw) { row.draws += 1; row.leaguePoints += 1; }
          else if (duel.winnerBotId === bot.id) { row.wins += 1; row.leaguePoints += 3; }
          else row.losses += 1;
        }
      }
    }
  }
  return [...table.values()]
    .map((r) => ({ ...r, avgScore: r.played ? r.scoreSum / r.played : 0 }))
    .sort((a, b) => b.leaguePoints - a.leaguePoints || b.avgScore - a.avgScore);
}

export function compareBotVersions(versionX, versionY, opponents, seeds) {
  const runs = [];
  let changedOrders = [];
  let xScore = 0; let yScore = 0; let xWins = 0; let yWins = 0; let draws = 0;
  for (const opp of opponents) {
    for (const seed of seeds) {
      const dx = runDuel(versionX, opp, seed);
      const dy = runDuel(versionY, opp, seed);
      xScore += dx.totals[versionX.id]; yScore += dy.totals[versionY.id];
      if (dx.winnerBotId === versionX.id) xWins += 1;
      if (dy.winnerBotId === versionY.id) yWins += 1;
      if (dx.draw) draws += 1; if (dy.draw) draws += 1;
      const rowsX = dx.playings.flatMap((p) => p.rows);
      const rowsY = dy.playings.flatMap((p) => p.rows);
      rowsX.forEach((rx, k) => {
        const ry = rowsY[k];
        const xTook = rx.winnerBotId === versionX.id;
        const yTook = ry.winnerBotId === versionY.id;
        if (xTook !== yTook || (xTook && rx.profit !== ry.profit)) {
          changedOrders.push({
            opponent: opp.name, seed, playing: rx.playing, order: rx.order,
            size: rx.size, ceiling: rx.ceiling,
            xBid: rx.bids.find((b) => b.botId === versionX.id)?.bid ?? null,
            yBid: ry.bids.find((b) => b.botId === versionY.id)?.bid ?? null,
            xProfit: xTook ? rx.profit : 0, yProfit: yTook ? ry.profit : 0,
          });
        }
      });
      runs.push({ opponent: opp.name, seed, xTotal: dx.totals[versionX.id], yTotal: dy.totals[versionY.id] });
    }
  }
  changedOrders = changedOrders.slice(0, 14);
  return { runs, changedOrders, xScore, yScore, diff: yScore - xScore, xWins, yWins, draws };
}

// Knockout bracket seeded from the leaderboard (7 bots: #1 bye, then
// 2v7 / 3v6 / 4v5, semifinals, final). Every match is a real duel on a fixed
// seed; a draw sends the higher seed through. Fully deterministic.
import { duelLogHash } from './replay-log-hash-export-import.js';

export function knockoutBracket(rankedBots, baseSeed = 3100) {
  if (rankedBots.length !== 7) throw new Error('knockoutBracket expects 7 ranked bots');
  let matchNo = 0;
  const play = (label, aIdx, bIdx) => {
    const a = rankedBots[aIdx]; const b = rankedBots[bIdx];
    const seed = baseSeed + (++matchNo) * 17;
    const duel = runDuel(a, b, seed);
    const winnerIdx = duel.draw ? Math.min(aIdx, bIdx)
      : (duel.winnerBotId === a.id ? aIdx : bIdx);
    return {
      label, seed, hash: duelLogHash(duel),
      aId: a.id, bId: b.id, aName: a.name, bName: b.name,
      aRank: aIdx + 1, bRank: bIdx + 1,
      totalA: duel.totals[a.id], totalB: duel.totals[b.id],
      draw: duel.draw, winnerId: rankedBots[winnerIdx].id, winnerIdx,
      note: duel.draw ? 'draw — higher seed advances' : '',
    };
  };
  const qf = [play('QF1', 1, 6), play('QF2', 2, 5), play('QF3', 3, 4)];
  const sf = [play('SF1', 0, qf[2].winnerIdx), play('SF2', qf[0].winnerIdx, qf[1].winnerIdx)];
  const fin = [play('Final', sf[0].winnerIdx, sf[1].winnerIdx)];
  return {
    byeBotId: rankedBots[0].id, byeName: rankedBots[0].name,
    rounds: [
      { name: 'Quarterfinals', matches: qf },
      { name: 'Semifinals', matches: sf },
      { name: 'Final', matches: fin },
    ],
    championId: fin[0].winnerId,
    championName: rankedBots[fin[0].winnerIdx].name,
  };
}
