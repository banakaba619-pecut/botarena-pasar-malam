// Counterfactual replay analytics: what-if bids, the Fork Lab (change one
// bid, re-simulate all 60 orders), turning points, regret audit + heatmap,
// bid distribution, score race, capacity race, event log, pace forecast and
// a solver advisor — all pure functions of the real duel log, so every
// number replays from the seed. Nothing here is hard-coded or sampled.
import { runDuel } from './duel-engine-sealed-bid.js';
import { duelLogHash } from './replay-log-hash-export-import.js';

export function counterfactualForOrder(row) {
  const winner = row.winnerSeat ? row.bids.find((x) => x.seat === row.winnerSeat) : null;
  const loser = winner ? row.bids.find((x) => x.seat !== row.winnerSeat) : null;
  if (!winner) {
    const cheapest = row.cost + 1;
    return {
      text: cheapest <= row.ceiling
        ? `What-if: a bid of ${cheapest} would have taken it uncontested for +${cheapest - row.cost}.`
        : `What-if: no bid can win — ceiling ${row.ceiling} is not above cost ${row.cost}.`,
      regret: 0, missedProfit: 0,
    };
  }
  // Highest bid that still wins: tie goes to Seat A, so a Seat A winner may
  // match the rival bid, a Seat B winner must stay one under it. A rival who
  // passed or bid invalid leaves the whole ceiling open.
  const rivalCap = loser.valid ? (winner.seat === 'A' ? loser.bid : loser.bid - 1) : row.ceiling;
  const maxWinningBid = Math.min(row.ceiling, rivalCap);
  const regret = Math.max(0, maxWinningBid - winner.bid);
  // Cheapest bid the loser could have won with (Seat A loser may tie).
  const stealBid = loser.seat === 'A' ? winner.bid : winner.bid - 1;
  const missedProfit = stealBid > row.cost && stealBid <= row.ceiling ? stealBid - row.cost : 0;
  const parts = [];
  if (regret > 0) parts.push(`winner could have bid ${maxWinningBid} and still won (+${regret} left on the table)`);
  else parts.push('winner bid the exact maximum that still wins — zero regret');
  if (missedProfit > 0) parts.push(`loser at ${stealBid} would have stolen it for +${missedProfit}`);
  return { text: `What-if: ${parts.join('; ')}.`, regret, missedProfit, maxWinningBid, stealBid };
}

// Fork Lab: force ONE bid ({playing, order, seat, bid}; bid null = pass)
// and re-simulate the whole 60-order duel. The rival's forked-order bid is
// re-decided blind from the identical history (so it matches the original),
// but every later order is re-decided from the forked history — adaptive
// bots react, capacity and scores diverge, and the fork earns its own
// 16-hex log hash. Returns both finals, both hashes, per-bot deltas and
// every order whose bids, winner or profit changed.
export function forkDuel(botA, botB, seed, fork) {
  const original = runDuel(botA, botB, seed);
  const forked = runDuel(botA, botB, seed, fork);
  const rowsOf = (d) => d.playings.flatMap((p) => p.rows);
  const before = rowsOf(original);
  const after = rowsOf(forked);
  const summary = (r) => ({
    bids: r.bids.map((b) => ({ seat: b.seat, botId: b.botId, bid: b.bid, valid: b.valid })),
    winnerBotId: r.winnerBotId, winnerSeat: r.winnerSeat, profit: r.profit,
    capacityAfter: r.capacityAfter, scoreAfter: r.scoreAfter,
  });
  const changed = [];
  after.forEach((r, i) => {
    const o = before[i];
    if (r.winnerBotId !== o.winnerBotId || r.profit !== o.profit
      || r.bids.some((b, j) => b.bid !== o.bids[j].bid || b.valid !== o.bids[j].valid)) {
      changed.push({ index: i + 1, playing: r.playing, order: r.order,
        size: r.size, ceiling: r.ceiling, cost: r.cost,
        before: summary(o), after: summary(r) });
    }
  });
  const delta = {
    [botA.id]: forked.totals[botA.id] - original.totals[botA.id],
    [botB.id]: forked.totals[botB.id] - original.totals[botB.id],
  };
  return {
    fork, original, forked, changed, changedCount: changed.length, delta,
    originalHash: duelLogHash(original), forkHash: duelLogHash(forked),
    winnerFlipped: original.winnerBotId !== forked.winnerBotId,
    swing: (forked.totals[botA.id] - forked.totals[botB.id])
      - (original.totals[botA.id] - original.totals[botB.id]),
  };
}

// The suggested fork for an order: the loser steals it one point under the
// winning bid (Seat A may tie), or the cheapest valid bid if nobody won.
// On the cover duel (Mirror vs Planner, seed 486, order 32 = P2 #2, tie
// 17-17 to Seat A) this is Mirror 17 -> 16, which flips the final.
export function suggestedFork(duel, index = 32) {
  const rows = duel.playings.flatMap((p) => p.rows);
  const row = rows[Math.max(0, Math.min(rows.length - 1, index - 1))];
  if (!row.winnerSeat) {
    return { index, playing: row.playing, order: row.order, seat: 'B',
      bid: Math.min(row.ceiling, row.cost + 1) };
  }
  const loser = row.bids.find((b) => b.seat !== row.winnerSeat);
  const winner = row.bids.find((b) => b.seat === row.winnerSeat);
  const steal = loser.seat === 'A' ? winner.bid : winner.bid - 1;
  return { index, playing: row.playing, order: row.order, seat: loser.seat,
    bid: Math.max(row.cost + 1, Math.min(row.ceiling, steal)) };
}

export function turningPoints(duel) {
  const rows = duel.playings.flatMap((p) => p.rows);
  let diff = 0; let prevSign = 0; let leadChanges = 0;
  const swings = [];
  rows.forEach((r, i) => {
    const delta = r.winnerBotId === duel.botA ? r.profit : r.winnerBotId === duel.botB ? -r.profit : 0;
    diff += delta;
    const sign = Math.sign(diff);
    if (sign !== 0 && prevSign !== 0 && sign !== prevSign) leadChanges += 1;
    if (sign !== 0) prevSign = sign;
    swings.push({ index: i + 1, playing: r.playing, order: r.order, delta, diffAfter: diff, row: r });
  });
  const biggest = [...swings].sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))[0];
  return { swings, biggest, leadChanges, finalDiff: diff };
}

export function regretAudit(duel) {
  const rows = duel.playings.flatMap((p) => p.rows);
  const audit = { [duel.botA]: { leftOnTable: 0, missedSteals: 0, worst: null },
    [duel.botB]: { leftOnTable: 0, missedSteals: 0, worst: null } };
  for (const r of rows) {
    const cf = counterfactualForOrder(r);
    if (r.winnerBotId) {
      const a = audit[r.winnerBotId];
      a.leftOnTable += cf.regret;
      if (!a.worst || cf.regret > a.worst.regret) {
        a.worst = { regret: cf.regret, playing: r.playing, order: r.order, bid: r.bids.find((x) => x.botId === r.winnerBotId).bid, maxWinningBid: cf.maxWinningBid };
      }
      const loserId = r.winnerBotId === duel.botA ? duel.botB : duel.botA;
      audit[loserId].missedSteals += cf.missedProfit;
    }
  }
  return audit;
}

// Regret heatmap: one cell per order (60), intensity = counterfactual profit
// at stake on that order (winner regret + loser missed steal), split by who
// left it. The Replay screen renders two rows of 30; tests sum the cells
// back to the regret audit, so the picture can never drift from the numbers.
export function regretHeatmapCells(duel) {
  const rows = duel.playings.flatMap((p) => p.rows);
  const cells = rows.map((r, i) => {
    const cf = counterfactualForOrder(r);
    const loserId = r.winnerBotId ? (r.winnerBotId === duel.botA ? duel.botB : duel.botA) : null;
    return {
      index: i + 1, playing: r.playing, order: r.order, size: r.size,
      winnerBotId: r.winnerBotId, regret: cf.regret, missedProfit: cf.missedProfit,
      atStake: cf.regret + cf.missedProfit,
      regretBy: r.winnerBotId, missedBy: loserId,
    };
  });
  const maxAtStake = Math.max(1, ...cells.map((c) => c.atStake));
  return { cells, maxAtStake, totalAtStake: cells.reduce((n, c) => n + c.atStake, 0) };
}

// Bid distribution: where each bot's bids sit inside the margin
// (share = (bid - cost) / (ceiling - cost)), in five buckets, plus pass and
// invalid rates. Accepts one duel or a list of duels (season-wide profile).
export function bidDistribution(duels) {
  const list = Array.isArray(duels) ? duels : [duels];
  const profile = {};
  const ensure = (id) => profile[id] || (profile[id] = {
    botId: id, bids: 0, passes: 0, invalid: 0, wins: 0,
    buckets: [0, 0, 0, 0, 0], shareSum: 0, profitSum: 0,
  });
  for (const duel of list) {
    for (const r of duel.playings.flatMap((p) => p.rows)) {
      for (const b of r.bids) {
        const p = ensure(b.botId);
        if (b.bid === null) { p.passes += 1; continue; }
        p.bids += 1;
        if (!b.valid) p.invalid += 1;
        const margin = Math.max(1, r.ceiling - r.cost);
        const share = Math.max(0, Math.min(0.999, (b.bid - r.cost) / margin));
        p.buckets[Math.floor(share * 5)] += 1;
        p.shareSum += share;
        if (r.winnerBotId === b.botId) { p.wins += 1; p.profitSum += r.profit; }
      }
    }
  }
  for (const p of Object.values(profile)) {
    const seen = p.bids + p.passes;
    p.passRate = seen ? p.passes / seen : 0;
    p.avgShare = p.bids ? p.shareSum / p.bids : 0;
    p.winRate = p.bids ? p.wins / p.bids : 0;
  }
  return profile;
}

export function scoreRaceSeries(duel, upto = 60) {
  const rows = duel.playings.flatMap((p) => p.rows).slice(0, upto);
  const cum = { [duel.botA]: 0, [duel.botB]: 0 };
  const series = [{ i: 0, a: 0, b: 0 }];
  rows.forEach((r, i) => {
    if (r.winnerBotId) cum[r.winnerBotId] += r.profit;
    series.push({ i: i + 1, a: cum[duel.botA], b: cum[duel.botB] });
  });
  return series;
}

// Capacity race for the cover: in the current playing, how much of the 24
// capacity each bot still holds, has spent, and the pace it implies for the
// orders remaining (capacity left per order left — the shadow-price input).
export function capacityRace(duel, upto) {
  const rows = duel.playings.flatMap((p) => p.rows).slice(0, Math.max(0, upto));
  const row = rows[rows.length - 1];
  const playing = row ? row.playing : 1;
  const seatBot = playing === 1 ? { A: duel.botA, B: duel.botB } : { A: duel.botB, B: duel.botA };
  const cap = row ? row.capacityAfter : { A: 24, B: 24 };
  const ordersLeft = row ? 30 - row.order : 30;
  const side = (seat) => ({
    seat, botId: seatBot[seat], capacityLeft: cap[seat],
    spent: 24 - cap[seat], ordersLeft,
    pace: ordersLeft ? cap[seat] / ordersLeft : cap[seat],
    won: rows.filter((r) => r.playing === playing && r.winnerSeat === seat).length,
  });
  return { playing, ordersLeft, sides: [side('A'), side('B')] };
}

// Compact event log for the cover: the last revealed orders, newest last,
// each with both bids and the outcome — the duel as a readable feed.
export function eventLog(duel, upto, count = 4) {
  const rows = duel.playings.flatMap((p) => p.rows).slice(0, Math.max(0, upto));
  return rows.slice(-count).map((r, i) => ({
    index: rows.length - Math.min(count, rows.length) + i + 1,
    playing: r.playing, order: r.order, size: r.size, ceiling: r.ceiling,
    bids: r.bids.map((b) => ({ seat: b.seat, botId: b.botId, bid: b.bid, valid: b.valid })),
    winnerBotId: r.winnerBotId, winnerSeat: r.winnerSeat, profit: r.profit,
    tie: r.bids[0].valid && r.bids[1].valid && r.bids[0].bid === r.bids[1].bid,
  }));
}

// Pace projection: current score plus the scoring rate so far applied to the
// orders remaining. Labelled a projection, never the (known) final.
export function paceForecast(duel, upto) {
  const rows = duel.playings.flatMap((p) => p.rows);
  const shown = Math.max(1, Math.min(rows.length, upto));
  const cum = { [duel.botA]: 0, [duel.botB]: 0 };
  rows.slice(0, shown).forEach((r) => { if (r.winnerBotId) cum[r.winnerBotId] += r.profit; });
  const left = rows.length - shown;
  const proj = (id) => Math.round(cum[id] + (cum[id] / shown) * left);
  return { currentA: cum[duel.botA], currentB: cum[duel.botB],
    projectedA: proj(duel.botA), projectedB: proj(duel.botB), ordersLeft: left };
}

// Solver advisor for one order: expected value of every valid bid against the
// rival's revealed margin-share distribution in this playing (empirical CDF,
// neutral prior before any reveal), minus the shadow price of the capacity
// the order would spend. Recommends the EV-maximising bid, or pass. This is
// the same maths the Oracle bot plays with.
export function solverAdvisorBid(order, capacityLeft, ordersLeft, rivalHistory = []) {
  const margin = order.ceiling - order.cost;
  const pace = capacityLeft / Math.max(1, ordersLeft);
  const shadowPrice = pace < 0.6 ? 3.4 : pace < 1 ? 2.8 : pace < 1.5 ? 2.2 : 1.6;
  const shares = rivalHistory.filter((h) => h.oppBid !== null && h.ceiling > h.cost)
    .map((h) => (h.oppBid - h.cost) / (h.ceiling - h.cost));
  const table = [];
  for (let bid = order.cost + 1; bid <= order.ceiling; bid++) {
    const share = margin > 0 ? (bid - order.cost) / margin : 1;
    const pWin = shares.length
      ? shares.filter((s) => s > share).length / shares.length
        + 0.5 * shares.filter((s) => Math.abs(s - share) < 1e-9).length / shares.length
      : Math.max(0, Math.min(1, 1 - share));
    const ev = pWin * (bid - order.cost) - shadowPrice * order.size * pWin;
    table.push({ bid, pWin, ev });
  }
  const best = table.reduce((m, r) => (r.ev > (m?.ev ?? -Infinity) ? r : m), null);
  return {
    shadowPrice, table,
    recommendedBid: best && best.ev > 0 && capacityLeft >= order.size ? best.bid : null,
    bestEv: best ? best.ev : 0, bestPWin: best ? best.pWin : 0,
    samples: shares.length,
  };
}
