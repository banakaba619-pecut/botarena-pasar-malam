// Season tournament + coach grades + version comparison. A season is three
// deterministic stages over the same bots: (1) round-robin league — every
// pair, several seeds, both seat orders inside every duel — with league
// points, Elo ratings updated duel by duel, and a coach grade per bot from
// captured profit %, regret per order and Elo; (2) a top-8 knockout bracket
// seeded from the league table; (3) a 5-seed title playoff between the
// bracket champion and the league winner (runner-up if they are the same).
// Version comparison runs X vs Y against the same opponents, same seeds.
import { runDuel } from './duel-engine-sealed-bid.js';
import { duelLogHash } from './replay-log-hash-export-import.js';
import { bidDistribution, regretAudit } from './counterfactual-replay-analytics.js';

export const ELO_START = 1500;
export const ELO_K = 24;

// One Elo update: expected score from the rating gap, K points at stake,
// draw = half. Returns [newA, newB]; the pair is zero-sum by construction.
export function eloUpdate(ratingA, ratingB, scoreA) {
  const expectedA = 1 / (1 + 10 ** ((ratingB - ratingA) / 400));
  const delta = ELO_K * (scoreA - expectedA);
  return [ratingA + delta, ratingB - delta];
}

// Coach grade A-D for one league row. Captured profit % is the share of all
// counterfactual profit the bot actually banked:
//   captured = score / (score + left on table + missed steals)
// The coach score (0-100) blends captured % (40%), Elo (35%) and regret per
// order (25%, lower is better); A >= 75, B >= 60, C >= 45, else D. Every
// input is counted from the league duels, so the letter replays exactly.
export function coachGrade(row) {
  const ordersSeen = Math.max(1, (row.played || 0) * 60);
  const leftOnTable = row.regret || 0;
  const missedSteals = row.missedSteals || 0;
  const capturedPct = (row.scoreSum + leftOnTable + missedSteals) > 0
    ? row.scoreSum / (row.scoreSum + leftOnTable + missedSteals) * 100 : 0;
  const regretPerOrder = leftOnTable / ordersSeen;
  const clamp100 = (v) => Math.max(0, Math.min(100, v));
  const capturedScore = clamp100(capturedPct * 1.9);
  const eloScore = clamp100(((row.elo ?? ELO_START) - 1150) / 7.5);
  const regretScore = clamp100(100 - regretPerOrder * 55);
  const coachScore = 0.4 * capturedScore + 0.35 * eloScore + 0.25 * regretScore;
  const grade = coachScore >= 75 ? 'A' : coachScore >= 60 ? 'B' : coachScore >= 45 ? 'C' : 'D';
  return { grade, coachScore, capturedPct, leftOnTable, missedSteals,
    regretPerOrder, ordersSeen, capturedScore, eloScore, regretScore };
}

export function roundRobinLeaderboard(bots, seeds) {
  return seasonLeague(bots, seeds).table;
}

// League stage only: table (with coach grades), Elo, head-to-head matrix,
// season-wide bid distribution and regret totals — all from one pass over
// the duels, so the screens can never disagree with each other.
export function seasonLeague(bots, seeds) {
  const table = new Map(bots.map((b) => [b.id, {
    botId: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0,
    leaguePoints: 0, scoreSum: 0, elo: ELO_START, regret: 0, missedSteals: 0,
  }]));
  const wins = bots.map(() => bots.map(() => 0));
  const played = bots.map(() => bots.map(() => 0));
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        const duel = runDuel(bots[i], bots[j], seed);
        duels.push(duel);
        played[i][j] += 1; played[j][i] += 1;
        if (duel.winnerBotId === bots[i].id) wins[i][j] += 1;
        else if (duel.winnerBotId === bots[j].id) wins[j][i] += 1;
        const a = table.get(bots[i].id); const b = table.get(bots[j].id);
        const scoreA = duel.draw ? 0.5 : duel.winnerBotId === bots[i].id ? 1 : 0;
        [a.elo, b.elo] = eloUpdate(a.elo, b.elo, scoreA);
        const audit = regretAudit(duel);
        for (const bot of [bots[i], bots[j]]) {
          const row = table.get(bot.id);
          row.played += 1;
          row.scoreSum += duel.totals[bot.id];
          row.regret += audit[bot.id].leftOnTable;
          row.missedSteals += audit[bot.id].missedSteals;
          if (duel.draw) { row.draws += 1; row.leaguePoints += 1; }
          else if (duel.winnerBotId === bot.id) { row.wins += 1; row.leaguePoints += 3; }
          else row.losses += 1;
        }
      }
    }
  }
  const ranked = [...table.values()]
    .map((r) => ({ ...r, avgScore: r.played ? r.scoreSum / r.played : 0,
      eloDelta: r.elo - ELO_START, ...coachGrade(r) }))
    .sort((x, y) => y.leaguePoints - x.leaguePoints || y.elo - x.elo || y.avgScore - x.avgScore);
  const order = ranked.map((r) => bots.findIndex((b) => b.id === r.botId));
  const matrix = {
    bots: ranked.map((r) => ({ id: r.botId, name: r.name })),
    wins: order.map((i) => order.map((j) => wins[i][j])),
    played: order.map((i) => order.map((j) => played[i][j])),
  };
  return {
    table: ranked, matrix, duels,
    duelCount: duels.length, orderCount: duels.length * 60,
    bidProfile: bidDistribution(duels),
  };
}

export function headToHeadMatrix(bots, seeds) {
  return seasonLeague(bots, seeds).matrix;
}

// Knockout bracket seeded from the leaderboard top 8 (1v8 / 2v7 / 3v6 / 4v5,
// semifinals, final). Every match is a real duel on a fixed seed; a draw
// sends the higher seed through. Fully deterministic.
export function knockoutBracket(rankedBots, baseSeed = 3100) {
  if (rankedBots.length < 8) throw new Error('knockoutBracket expects at least 8 ranked bots');
  const top = rankedBots.slice(0, 8);
  let matchNo = 0;
  const play = (label, aIdx, bIdx) => {
    const a = top[aIdx]; const b = top[bIdx];
    const seed = baseSeed + (++matchNo) * 17;
    const duel = runDuel(a, b, seed);
    const winnerIdx = duel.draw ? Math.min(aIdx, bIdx)
      : (duel.winnerBotId === a.id ? aIdx : bIdx);
    return {
      label, seed, hash: duelLogHash(duel),
      aId: a.id, bId: b.id, aName: a.name, bName: b.name,
      aRank: aIdx + 1, bRank: bIdx + 1,
      totalA: duel.totals[a.id], totalB: duel.totals[b.id],
      draw: duel.draw, winnerId: top[winnerIdx].id, winnerIdx,
      note: duel.draw ? 'draw — higher seed advances' : '',
    };
  };
  const qf = [play('QF1', 0, 7), play('QF2', 1, 6), play('QF3', 2, 5), play('QF4', 3, 4)];
  const sf = [play('SF1', qf[0].winnerIdx, qf[3].winnerIdx), play('SF2', qf[1].winnerIdx, qf[2].winnerIdx)];
  const fin = [play('Final', sf[0].winnerIdx, sf[1].winnerIdx)];
  return {
    rounds: [
      { name: 'Quarterfinals', matches: qf },
      { name: 'Semifinals', matches: sf },
      { name: 'Final', matches: fin },
    ],
    matchCount: 7,
    championId: fin[0].winnerId,
    championName: top[fin[0].winnerIdx].name,
  };
}

// Title playoff: bracket champion vs league winner over five fresh seeds.
// Series points 3/1/0 like the league; total score breaks a points tie,
// then the league winner keeps the title (champion must take it outright).
export function titlePlayoff(champion, leagueWinner, runnerUp, seeds = [9001, 9002, 9003, 9004, 9005]) {
  const challenger = champion.id === leagueWinner.id ? runnerUp : leagueWinner;
  const matches = seeds.map((seed) => {
    const duel = runDuel(champion, challenger, seed);
    return {
      seed, hash: duelLogHash(duel),
      championTotal: duel.totals[champion.id],
      challengerTotal: duel.totals[challenger.id],
      winnerId: duel.winnerBotId, draw: duel.draw,
    };
  });
  const points = (id) => matches.reduce((n, m) => n + (m.draw ? 1 : m.winnerId === id ? 3 : 0), 0);
  const scoreSum = (key) => matches.reduce((n, m) => n + m[key], 0);
  const championPoints = points(champion.id);
  const challengerPoints = points(challenger.id);
  const championScore = scoreSum('championTotal');
  const challengerScore = scoreSum('challengerTotal');
  const titleHolderId = championPoints !== challengerPoints
    ? (championPoints > challengerPoints ? champion.id : challenger.id)
    : championScore !== challengerScore
      ? (championScore > challengerScore ? champion.id : challenger.id)
      : leagueWinner.id;
  return {
    championId: champion.id, championName: champion.name,
    challengerId: challenger.id, challengerName: challenger.name,
    matches, matchCount: matches.length,
    championPoints, challengerPoints, championScore, challengerScore,
    titleHolderId,
    titleHolderName: titleHolderId === champion.id ? champion.name : challenger.name,
  };
}

// Full season: league + bracket + playoff, with honest totals the title
// and screens quote (duelCount and orderCount are counted, not assumed).
export function seasonTournament(bots, seeds) {
  const league = seasonLeague(bots, seeds);
  const rankedBots = league.table.map((r) => bots.find((b) => b.id === r.botId));
  const bracket = knockoutBracket(rankedBots);
  const champion = bots.find((b) => b.id === bracket.championId);
  const playoff = titlePlayoff(champion, rankedBots[0], rankedBots[1]);
  const duelCount = league.duelCount + bracket.matchCount + playoff.matchCount;
  return {
    league, bracket, playoff, rankedBots,
    duelCount, orderCount: duelCount * 60,
    leagueWinnerName: rankedBots[0].name,
    championName: bracket.championName,
    titleHolderName: playoff.titleHolderName,
  };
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
  const changedCount = changedOrders.length;
  changedOrders = changedOrders.slice(0, 14);
  return { runs, changedOrders, changedCount, xScore, yScore, diff: yScore - xScore, xWins, yWins, draws };
}
