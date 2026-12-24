// Engine tests — run: node tests/engine.test.mjs  (exit 1 on any failure)
import assert from 'node:assert';
import { runDuel, bidIsValid, checkBid, ordersFromSeed } from '../game/src/duel-engine-sealed-bid.js';
import { referenceBots, botById, taktikVersionX, taktikVersionY } from '../game/src/bots-reference-strategies.js';
import { duelLogHash, exportDuelLogJson, importDuelLogJson, duelStats, leaderboardCsv, duelLogCsv } from '../game/src/replay-log-hash-export-import.js';
import { seasonTournament, seasonLeague, eloUpdate, coachGrade, compareBotVersions, knockoutBracket, headToHeadMatrix } from '../game/src/leaderboard-and-version-diff.js';
import { counterfactualForOrder, forkDuel, suggestedFork, turningPoints, regretAudit, regretHeatmapCells, bidDistribution, capacityRace, eventLog, paceForecast, solverAdvisorBid } from '../game/src/counterfactual-replay-analytics.js';
import { defineBot, validateBot, sdkExampleBot } from '../game/src/developer-bot-sdk-validation.js';

let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok -', name); };
const LEAGUE_SEEDS = [42, 7, 99, 1234, 2026, 555];

ok('orders: 30, size 1-5, ceiling 8-28, cost 3x size', () => {
  const o = ordersFromSeed(42); assert.equal(o.length, 30);
  for (const x of o) { assert.ok(x.size >= 1 && x.size <= 5); assert.ok(x.ceiling >= 8 && x.ceiling <= 28); assert.equal(x.cost, 3 * x.size); }
});
ok('bidIsValid: cost+1 valid; =cost, >ceiling, capacity short invalid', () => {
  const order = { size: 3, ceiling: 20, cost: 9 };
  assert.equal(bidIsValid(10, order, 24), true);
  assert.equal(bidIsValid(9, order, 24), false);
  assert.equal(bidIsValid(21, order, 24), false);
  assert.equal(bidIsValid(12, order, 2), false);
  assert.equal(bidIsValid(12.5, order, 24), false);
});
ok('checkBid explains every rule', () => {
  const good = checkBid(15, 1, 27, 24);
  assert.equal(good.valid, true); assert.equal(good.profitIfWins, 12); assert.equal(good.minValid, 4);
  assert.match(checkBid(3, 1, 27, 24).verdict, /above cost/);
  assert.match(checkBid(12, 3, 20, 2).verdict, /capacity enough/);
});
ok('hash16: deterministic 16-hex, old 8-hex prefix preserved', () => {
  for (const [a, b, seed] of [['mirror', 'planner', 486], ['oracle', 'regret', 42], ['regret', 'mirror', 7], ['oracle', 'counter', 99]]) {
    const h1 = duelLogHash(runDuel(botById(a), botById(b), seed));
    const h2 = duelLogHash(runDuel(botById(a), botById(b), seed));
    assert.equal(h1, h2, `${a} vs ${b} seed ${seed}`);
    assert.match(h1, /^[0-9a-f]{16}$/);
  }
  assert.equal(duelLogHash(runDuel(botById('mirror'), botById('planner'), 486)), '16f7c7b7803be76a');
});
ok('seat swap: playing 2 seats reversed, capacity resets, 60 rows', () => {
  const d = runDuel(botById('mirror'), botById('planner'), 486);
  assert.equal(d.playings[0].seats[0].botId, 'mirror');
  assert.equal(d.playings[1].seats[0].botId, 'planner');
  assert.equal(d.playings.flatMap((p) => p.rows).length, 60);
  assert.deepEqual(d.totals, { mirror: 143, planner: 147 });
});
ok('fork lab: one bid 17->16 re-simulates 60 orders, final flips 143-147 to 151-140', () => {
  const d = runDuel(botById('mirror'), botById('planner'), 486);
  const fork = suggestedFork(d, 32);
  assert.deepEqual(fork, { index: 32, playing: 2, order: 2, seat: 'B', bid: 16 });
  const f = forkDuel(botById('mirror'), botById('planner'), 486, fork);
  assert.deepEqual(f.original.totals, { mirror: 143, planner: 147 });
  assert.deepEqual(f.forked.totals, { mirror: 151, planner: 140 });
  assert.equal(f.originalHash, '16f7c7b7803be76a');
  assert.equal(f.forkHash, 'f16714ea0f487260');
  assert.notEqual(f.forkHash, f.originalHash);
  assert.deepEqual(f.delta, { mirror: 8, planner: -7 });
  assert.equal(f.winnerFlipped, true);
  assert.equal(f.swing, 15);
  assert.deepEqual(f.changed.map((c) => c.index), [32, 35, 37, 48, 50, 54, 57]);
  // Orders before the fork are untouched; the forked order itself changed.
  assert.ok(f.changed.every((c) => c.index >= 32));
  const first = f.changed[0];
  assert.equal(first.before.winnerBotId, 'planner');
  assert.equal(first.after.winnerBotId, 'mirror');
  assert.equal(first.after.bids.find((b) => b.seat === 'B').bid, 16);
  // Deterministic: same fork, same fork hash and changed set.
  const again = forkDuel(botById('mirror'), botById('planner'), 486, fork);
  assert.equal(again.forkHash, f.forkHash);
  assert.deepEqual(again.changed.map((c) => c.index), f.changed.map((c) => c.index));
});
ok('fork lab: identity fork replays identically, pass fork diverges', () => {
  const same = forkDuel(botById('mirror'), botById('planner'), 486,
    { playing: 2, order: 2, seat: 'B', bid: 17 });
  assert.equal(same.changedCount, 0);
  assert.equal(same.forkHash, same.originalHash);
  assert.deepEqual(same.forked.totals, same.original.totals);
  const pass = forkDuel(botById('mirror'), botById('planner'), 486,
    { playing: 2, order: 2, seat: 'B', bid: null });
  assert.ok(pass.changedCount >= 1);
  assert.notEqual(pass.forkHash, pass.originalHash);
  assert.equal(pass.forked.playings[1].rows[1].bids[1].bid, null);
});
ok('counterfactual: tie 16-16 zero regret, loser steal at 15 for +12', () => {
  const d = runDuel(botById('mirror'), botById('planner'), 486);
  const row = d.playings.flatMap((p) => p.rows)[34];
  assert.equal(row.bids[0].bid, 16); assert.equal(row.bids[1].bid, 16);
  const cf = counterfactualForOrder(row);
  assert.equal(cf.regret, 0); assert.equal(cf.stealBid, 15); assert.equal(cf.missedProfit, 12);
  assert.match(cf.text, /zero regret/);
});
ok('turning points + regret audit + forecast are consistent with the log', () => {
  const d = runDuel(botById('mirror'), botById('planner'), 486);
  const tp = turningPoints(d);
  assert.equal(tp.finalDiff, d.totals.mirror - d.totals.planner);
  assert.ok(tp.biggest && Math.abs(tp.biggest.delta) >= 10);
  const audit = regretAudit(d);
  assert.equal(audit.mirror.leftOnTable, 36); assert.equal(audit.planner.leftOnTable, 35);
  const fc = paceForecast(d, 35);
  assert.equal(fc.currentA, 94); assert.equal(fc.currentB, 94); assert.equal(fc.ordersLeft, 25);
});
ok('capacity race + event log match the cover moment (order 35)', () => {
  const d = runDuel(botById('mirror'), botById('planner'), 486);
  const race = capacityRace(d, 35);
  assert.equal(race.playing, 2); assert.equal(race.ordersLeft, 25);
  assert.deepEqual(race.sides.map((s) => [s.botId, s.capacityLeft, s.spent]),
    [['planner', 22, 2], ['mirror', 16, 8]]);
  const events = eventLog(d, 35, 4);
  assert.deepEqual(events.map((e) => e.index), [32, 33, 34, 35]);
  assert.deepEqual(events.map((e) => e.tie), [true, false, false, true]);
  assert.deepEqual(events.map((e) => e.winnerBotId), ['planner', 'mirror', null, 'planner']);
});
ok('regret heatmap: 60 cells sum back to the regret audit', () => {
  const d = runDuel(botById('mirror'), botById('planner'), 486);
  const heat = regretHeatmapCells(d);
  const audit = regretAudit(d);
  assert.equal(heat.cells.length, 60);
  const expected = audit.mirror.leftOnTable + audit.mirror.missedSteals
    + audit.planner.leftOnTable + audit.planner.missedSteals;
  assert.equal(heat.totalAtStake, expected);
  assert.equal(heat.totalAtStake, 340); assert.equal(heat.maxAtStake, 17);
});
ok('bid distribution: buckets + passes account for every order', () => {
  const d = runDuel(botById('mirror'), botById('planner'), 486);
  const profile = bidDistribution(d);
  for (const id of ['mirror', 'planner']) {
    const p = profile[id];
    assert.equal(p.buckets.reduce((a, b) => a + b, 0), p.bids);
    assert.equal(p.bids + p.passes, 60);
    assert.ok(p.avgShare > 0 && p.avgShare < 1);
  }
  assert.equal(profile.mirror.bids, 33); assert.equal(profile.mirror.passes, 27);
});
ok('solver advisor: deterministic, recommended bid valid or pass', () => {
  const order = { size: 1, ceiling: 27, cost: 3 };
  const hist = [{ oppBid: 16, ceiling: 27, cost: 3 }, { oppBid: 20, ceiling: 25, cost: 6 }];
  const a1 = solverAdvisorBid(order, 24, 26, hist);
  const a2 = solverAdvisorBid(order, 24, 26, hist);
  assert.deepEqual(a1, a2);
  assert.ok(a1.recommendedBid === null || (a1.recommendedBid > 3 && a1.recommendedBid <= 27));
  assert.equal(solverAdvisorBid(order, 0, 26, hist).recommendedBid, null);
});
ok('log export/import round-trip reproduces 16-hex hash', () => {
  const d = runDuel(botById('oracle'), botById('density'), 99);
  const log = importDuelLogJson(exportDuelLogJson(d));
  assert.match(log.hash, /^[0-9a-f]{16}$/);
  assert.equal(log.hash, duelLogHash(runDuel(botById(log.botA), botById(log.botB), log.seed)));
});
ok('elo: zero-sum, favourite gains less, draw moves ratings together', () => {
  const [a1, b1] = eloUpdate(1500, 1500, 1);
  assert.equal(a1, 1512); assert.equal(b1, 1488);
  const [a2, b2] = eloUpdate(1800, 1400, 1);
  assert.ok(a2 - 1800 < 12 && Math.abs((a2 - 1800) + (b2 - 1400)) < 1e-9);
  const [a3] = eloUpdate(1800, 1400, 0.5);
  assert.ok(a3 < 1800);
});
ok('coach grade: A-D from captured %, regret/order, Elo — Oracle A, Zufall-fix D', () => {
  const league = seasonLeague(referenceBots, LEAGUE_SEEDS);
  const byName = Object.fromEntries(league.table.map((r) => [r.name, r]));
  assert.equal(byName.Oracle.grade, 'A');
  assert.equal(byName.Oracle.capturedPct.toFixed(1), '53.4');
  assert.equal(byName.Oracle.leftOnTable, 4083);
  assert.equal(byName.Oracle.coachScore.toFixed(1), '81.9');
  assert.equal(byName.Mirror.grade, 'B');
  assert.equal(byName.Marge.grade, 'C');
  assert.equal(byName['Zufall-fix'].grade, 'D');
  assert.equal(byName['Zufall-fix'].capturedPct.toFixed(1), '26.6');
  const counts = {};
  for (const r of league.table) {
    assert.match(r.grade, /^[ABCD]$/);
    assert.ok(r.capturedPct > 0 && r.capturedPct < 100);
    assert.equal(r.leftOnTable, r.regret);
    assert.ok(Math.abs(r.regretPerOrder - r.regret / 3960) < 1e-9);
    // Captured % definition: score / (score + left + missed steals).
    const expect = r.scoreSum / (r.scoreSum + r.regret + r.missedSteals) * 100;
    assert.ok(Math.abs(r.capturedPct - expect) < 1e-9);
    counts[r.grade] = (counts[r.grade] || 0) + 1;
  }
  assert.deepEqual(counts, { A: 1, B: 5, C: 4, D: 2 });
  // Pure function: same row in, same grade out; thresholds honoured.
  assert.deepEqual(coachGrade(byName.Oracle).grade, 'A');
  assert.equal(coachGrade({ played: 66, scoreSum: 0, regret: 9000, missedSteals: 9000, elo: 1100 }).grade, 'D');
});
ok('season: 12 bots, 396 league + 7 bracket + 5 playoff = 408 duels, 24,480 orders', () => {
  const s = seasonTournament(referenceBots, LEAGUE_SEEDS);
  assert.equal(referenceBots.length, 12);
  assert.equal(s.league.duelCount, 396);
  assert.equal(s.bracket.matchCount, 7);
  assert.equal(s.playoff.matchCount, 5);
  assert.equal(s.duelCount, 408); assert.equal(s.orderCount, 24480);
  for (const r of s.league.table) assert.equal(r.played, 66);
  assert.equal(s.league.table[0].name, 'Oracle');
  assert.equal(s.league.table[0].leaguePoints, 180);
  assert.equal(Math.round(s.league.table[0].elo), 1816);
  assert.equal(s.championName, 'Oracle');
  assert.equal(s.playoff.challengerName, 'Mirror');
  assert.equal(s.playoff.championPoints, 3); assert.equal(s.playoff.challengerPoints, 12);
  assert.equal(s.titleHolderName, 'Mirror');
  for (const m of s.bracket.rounds.flatMap((r) => r.matches)) assert.match(m.hash, /^[0-9a-f]{16}$/);
  for (const m of s.playoff.matches) assert.match(m.hash, /^[0-9a-f]{16}$/);
});
ok('season league: Elo is zero-sum across 12 bots, matrix consistent', () => {
  const league = seasonLeague(referenceBots, LEAGUE_SEEDS);
  const eloSum = league.table.reduce((n, r) => n + r.elo, 0);
  assert.ok(Math.abs(eloSum - 12 * 1500) < 1e-6, `elo sum ${eloSum}`);
  const m = headToHeadMatrix(league.table.map((r) => botById(r.botId)), LEAGUE_SEEDS);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
    if (i !== j) assert.ok(m.wins[i][j] + m.wins[j][i] <= LEAGUE_SEEDS.length);
    assert.equal(m.played[i][j], i === j ? 0 : LEAGUE_SEEDS.length);
  }
  const oracle = league.bidProfile.oracle;
  assert.equal(oracle.bids + oracle.passes, 66 * 60);
});
ok('version lab: Taktik v3 beats v1 over 64 duels each, changed orders counted', () => {
  const opp = ['sprint', 'marge', 'zufall-fix', 'density', 'sniper', 'reserve', 'oracle', 'regret'].map(botById);
  const cmp = compareBotVersions(taktikVersionX, taktikVersionY, opp, [42, 7, 99, 1234, 2026, 555, 31, 777]);
  assert.equal(cmp.runs.length, 64);
  assert.equal(cmp.xScore, 5264); assert.equal(cmp.yScore, 7758); assert.equal(cmp.diff, 2494);
  assert.equal(cmp.xWins, 15); assert.equal(cmp.yWins, 54);
  assert.equal(cmp.changedCount, 1696);
});
ok('knockout bracket: top 8, 7 matches, champion deterministic', () => {
  const league = seasonLeague(referenceBots, LEAGUE_SEEDS);
  const ranked = league.table.map((r) => botById(r.botId));
  const b1 = knockoutBracket(ranked); const b2 = knockoutBracket(ranked);
  assert.equal(b1.rounds.flatMap((r) => r.matches).length, 7);
  assert.equal(b1.championName, 'Oracle');
  assert.equal(JSON.stringify(b1), JSON.stringify(b2));
});
ok('developer SDK: defineBot + validateBot pass all 12 bots + example', () => {
  for (const bot of referenceBots) {
    const v = validateBot(bot, bot.id === 'sprint' ? botById('mirror') : botById('sprint'));
    assert.equal(v.ok, true, `${bot.id}: ${JSON.stringify(v.checks.filter((c) => !c.ok))}`);
  }
  assert.equal(validateBot(sdkExampleBot, botById('mirror')).ok, true);
  assert.throws(() => defineBot({ id: 'Bad Id', name: 'X', bid: () => 5 }), /slug/);
  const cheating = { id: 'cheat', name: 'Cheat', bid: (s) => s.ceiling + 5 };
  assert.equal(validateBot(cheating).ok, false);
  let flip = false;
  const flaky = { id: 'flaky', name: 'Flaky', bid: (s) => { flip = !flip; return flip ? s.cost + 1 : s.cost + 2; } };
  const fv = validateBot(flaky);
  assert.equal(fv.ok, false);
  assert.ok(fv.checks.some((c) => !c.ok && /determinism/.test(c.rule)));
});
ok('duel stats sum to totals', () => {
  const d = runDuel(botById('mirror'), botById('planner'), 486);
  const s = duelStats(d);
  assert.equal(s.mirror.total, 143); assert.equal(s.planner.total, 147);
  assert.ok(s.mirror.ordersWon + s.planner.ordersWon <= 60);
});
ok('CSV: season 13 lines with Elo + coach grade, duel log 61 lines, headers present', () => {
  const league = seasonLeague(referenceBots, LEAGUE_SEEDS);
  const board = leaderboardCsv(league.table);
  const log = duelLogCsv(runDuel(botById('mirror'), botById('planner'), 486));
  assert.equal(board.trim().split('\n').length, 13);
  assert.equal(log.trim().split('\n').length, 61);
  assert.match(board, /^rank,bot,played/); assert.match(board, /elo/);
  assert.match(board, /coach_grade/); assert.match(board, /captured_pct/);
  assert.match(board, /Oracle.*1816,A,81\.9,53\.4,4083/);
  assert.match(log, /^seed,hash,playing,order/);
  assert.match(log, /16f7c7b7803be76a/);
});
console.log(`\n${n} tests passed`);
