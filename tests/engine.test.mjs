// Engine tests — run: node tests/engine.test.mjs  (exit 1 on any failure)
import assert from 'node:assert';
import { runDuel, bidIsValid, checkBid, ordersFromSeed } from '../game/src/duel-engine-sealed-bid.js';
import { referenceBots, botById } from '../game/src/bots-reference-strategies.js';
import { duelLogHash, exportDuelLogJson, importDuelLogJson, duelStats, leaderboardCsv, duelLogCsv } from '../game/src/replay-log-hash-export-import.js';
import { roundRobinLeaderboard, knockoutBracket } from '../game/src/leaderboard-and-version-diff.js';

let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok -', name); };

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
  const good = checkBid(12, 3, 20, 24);
  assert.equal(good.valid, true); assert.equal(good.profitIfWins, 3); assert.equal(good.minValid, 10);
  const bad = checkBid(9, 3, 20, 24);
  assert.equal(bad.valid, false); assert.match(bad.verdict, /above cost/);
  assert.match(checkBid(12, 3, 20, 2).verdict, /capacity enough/);
});
ok('determinism: same seed+bots, identical hash twice (incl. adaptive Cermin)', () => {
  for (const [a, b, seed] of [['pasar', 'taktik', 42], ['cermin', 'sniper', 42], ['cermin', 'marge', 7]]) {
    const h1 = duelLogHash(runDuel(botById(a), botById(b), seed));
    const h2 = duelLogHash(runDuel(botById(a), botById(b), seed));
    assert.equal(h1, h2, `${a} vs ${b} seed ${seed}`);
  }
  assert.equal(duelLogHash(runDuel(botById('pasar'), botById('taktik'), 42)), '79e9de9a');
});
ok('seat swap: playing 2 seats reversed, capacity resets', () => {
  const d = runDuel(botById('pasar'), botById('taktik'), 42);
  assert.equal(d.playings[0].seats[0].botId, 'pasar');
  assert.equal(d.playings[1].seats[0].botId, 'taktik');
  assert.equal(d.playings.flatMap((p) => p.rows).length, 60);
});
ok('log export/import round-trip reproduces hash', () => {
  const d = runDuel(botById('cermin'), botById('pasar'), 99);
  const log = importDuelLogJson(exportDuelLogJson(d));
  assert.equal(log.hash, duelLogHash(runDuel(botById(log.botA), botById(log.botB), log.seed)));
});
ok('leaderboard: 7 bots, 105 duels, 30 played each', () => {
  const t = roundRobinLeaderboard(referenceBots, [42, 7, 99, 1234, 2026]);
  assert.equal(t.length, 7);
  assert.equal(t.reduce((s, r) => s + r.played, 0) / 2, 105);
  for (const r of t) assert.equal(r.played, 30);
  assert.ok(t[0].leaguePoints >= t[6].leaguePoints);
});
ok('knockout bracket: 6 matches, champion from the 7, deterministic', () => {
  const t = roundRobinLeaderboard(referenceBots, [42, 7, 99, 1234, 2026]);
  const ranked = t.map((r) => botById(r.botId));
  const b1 = knockoutBracket(ranked); const b2 = knockoutBracket(ranked);
  assert.equal(b1.rounds.flatMap((r) => r.matches).length, 6);
  assert.equal(b1.byeBotId, ranked[0].id);
  assert.ok(ranked.some((b) => b.id === b1.championId));
  assert.equal(JSON.stringify(b1), JSON.stringify(b2));
});
ok('duel stats sum to totals', () => {
  const d = runDuel(botById('pasar'), botById('taktik'), 42);
  const s = duelStats(d);
  assert.equal(s.pasar.total, d.totals.pasar); assert.equal(s.taktik.total, d.totals.taktik);
  assert.ok(s.pasar.ordersWon + s.taktik.ordersWon <= 60);
});
ok('CSV: leaderboard 8 lines, duel log 61 lines, headers present', () => {
  const t = roundRobinLeaderboard(referenceBots, [42, 7, 99, 1234, 2026]);
  const board = leaderboardCsv(t); const log = duelLogCsv(runDuel(botById('pasar'), botById('taktik'), 42));
  assert.equal(board.trim().split('\n').length, 8);
  assert.equal(log.trim().split('\n').length, 61);
  assert.match(board, /^rank,bot,played/); assert.match(log, /^seed,hash,playing,order/);
});
console.log(`\n${n} tests passed`);
