// BotArena — sealed-bid duel engine, rules exactly as briefed.
// 30 orders, size 1-5, ceiling 8-28, capacity 24 per playing, cost 3/unit,
// valid bid: integer, above cost, at most ceiling, capacity enough.
// Lowest valid bid wins; equal bids -> Seat A priority (fixed, shown in UI).
// Winner spends capacity, earns bid - cost. Sequence played twice, seats
// swapped, capacity reset each playing. Higher total wins, equal = draw.
// No valid bid -> order goes to nobody. Pure and deterministic throughout:
// no Date, no Math.random anywhere in the engine or the reference bots.
// Fork Lab: runDuel accepts one bid override {playing, order, seat, bid};
// that single bid is forced, every other bid is re-decided by the bots from
// the new revealed history, so all 60 orders genuinely re-simulate.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = 'A';

export function seededRandom(seed) {
  let a = (seed >>> 0) || 1;
  return function nextRandom() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function ordersFromSeed(seed) {
  const rand = seededRandom(seed * 2654435761);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    const size = 1 + Math.floor(rand() * 5);
    const ceiling = 8 + Math.floor(rand() * 21);
    orders.push({ index: i + 1, size, ceiling, cost: size * COST_PER_UNIT });
  }
  return orders;
}

export function bidIsValid(bid, order, capacityLeft) {
  return Number.isInteger(bid) && bid > order.cost && bid <= order.ceiling
    && capacityLeft >= order.size;
}

// Live bid checker (Arena panel + tests): explains every rule, not just yes/no.
export function checkBid(bid, size, ceiling, capacityLeft) {
  const cost = size * COST_PER_UNIT;
  const checks = [
    { rule: 'integer bid', ok: Number.isInteger(bid), detail: `bid ${bid}` },
    { rule: 'above cost', ok: bid > cost, detail: `${bid} > cost ${COST_PER_UNIT}×${size} = ${cost}` },
    { rule: 'at most ceiling', ok: bid <= ceiling, detail: `${bid} ≤ ceiling ${ceiling}` },
    { rule: 'capacity enough', ok: capacityLeft >= size, detail: `capacity ${capacityLeft} ≥ size ${size}` },
  ];
  const valid = checks.every((c) => c.ok);
  return {
    valid, cost, checks,
    minValid: cost + 1, maxValid: ceiling,
    profitIfWins: valid ? bid - cost : 0,
    verdict: valid
      ? `VALID — profit ${bid - cost} if it wins (lowest valid bid wins; ties go to Seat A)`
      : `INVALID — fails: ${checks.filter((c) => !c.ok).map((c) => c.rule).join(', ')}`,
  };
}

// Visible state: the order, own capacity, and the already-revealed history of
// this playing (past bids are public once revealed) — adaptive bots read it.
// Still pure: history is a deterministic function of seed + both bots.
export function visibleStateForBot(order, capacityLeft, ordersLeft, seat, seed, history = [], scores = { own: 0, opp: 0 }) {
  return {
    orderIndex: order.index, size: order.size, ceiling: order.ceiling,
    cost: order.cost, capacityLeft, ordersLeft, seat, seed,
    startCapacity: START_CAPACITY, costPerUnit: COST_PER_UNIT,
    history, ownScore: scores.own, oppScore: scores.opp,
  };
}

// One playing: botSeatA and botSeatB are {id, name, bid(state)->int|null}.
// override (Fork Lab) forces one seat's bid on one order; the rival still
// bids blind from the same history, and both bots re-decide every later
// order from the forked history — capacity, scores and adaptation included.
export function playSequence(orders, botSeatA, botSeatB, seed, playing, override = null) {
  const seats = [
    { seat: 'A', bot: botSeatA, capacity: START_CAPACITY, score: 0, won: 0 },
    { seat: 'B', bot: botSeatB, capacity: START_CAPACITY, score: 0, won: 0 },
  ];
  const rows = [];
  for (const order of orders) {
    const bids = seats.map((s, si) => {
      const history = rows.map((r) => ({
        order: r.order, size: r.size, ceiling: r.ceiling, cost: r.cost,
        ownBid: r.bids[si].bid, oppBid: r.bids[1 - si].bid,
        ownWon: r.winnerSeat === s.seat,
        oppWon: r.winnerSeat !== null && r.winnerSeat !== s.seat,
        profit: r.profit,
      }));
      const forced = override && override.playing === playing
        && override.order === order.index && override.seat === s.seat;
      const raw = forced ? override.bid : s.bot.bid(visibleStateForBot(
        order, s.capacity, ORDERS_PER_DUEL - order.index + 1, s.seat, seed,
        history, { own: s.score, opp: seats[1 - si].score }));
      const bid = raw === null || raw === undefined ? null : Math.trunc(raw);
      return { seat: s.seat, botId: s.bot.id, bid, valid: bidIsValid(bid, order, s.capacity),
        forked: !!forced };
    });
    const valid = bids.filter((b) => b.valid);
    let winner = null;
    let why = 'no valid bid — order goes to nobody';
    if (valid.length === 1) {
      winner = valid[0];
      why = `only valid bid (${winner.bid} > cost ${order.cost}, ≤ ceiling ${order.ceiling})`;
    } else if (valid.length === 2) {
      if (valid[0].bid === valid[1].bid) {
        winner = valid.find((b) => b.seat === TIE_PRIORITY_SEAT);
        why = `equal bids ${winner.bid} — Seat ${TIE_PRIORITY_SEAT} priority decides`;
      } else {
        winner = valid[0].bid < valid[1].bid ? valid[0] : valid[1];
        why = `lowest valid bid ${winner.bid} beats ${valid.find((b) => b !== winner).bid}`;
      }
    }
    let profit = 0;
    if (winner) {
      const s = seats.find((x) => x.seat === winner.seat);
      s.capacity -= order.size;
      profit = winner.bid - order.cost;
      s.score += profit;
      s.won += 1;
    }
    rows.push({
      playing, order: order.index, size: order.size, ceiling: order.ceiling,
      cost: order.cost, bids, winnerSeat: winner ? winner.seat : null,
      winnerBotId: winner ? winner.botId : null, profit, why,
      capacityAfter: { A: seats[0].capacity, B: seats[1].capacity },
      scoreAfter: { A: seats[0].score, B: seats[1].score },
    });
  }
  return { playing, rows, seats: seats.map((s) => ({ seat: s.seat, botId: s.bot.id, score: s.score, won: s.won, capacityLeft: s.capacity })) };
}

// Full duel: same 30 orders twice, seats swapped, totals decide. With a
// Fork Lab override the whole 60-order duel re-simulates around the one
// forced bid; without one it is the original replayable duel.
export function runDuel(botX, botY, seed, override = null) {
  const orders = ordersFromSeed(seed);
  const first = playSequence(orders, botX, botY, seed, 1, override);
  const second = playSequence(orders, botY, botX, seed, 2, override);
  const totalOf = (bot) => first.seats.concat(second.seats)
    .filter((s) => s.botId === bot.id).reduce((n, s) => n + s.score, 0);
  const wonOf = (bot) => first.seats.concat(second.seats)
    .filter((s) => s.botId === bot.id).reduce((n, s) => n + s.won, 0);
  const totals = { [botX.id]: totalOf(botX), [botY.id]: totalOf(botY) };
  const winnerBotId = totals[botX.id] === totals[botY.id] ? null
    : (totals[botX.id] > totals[botY.id] ? botX.id : botY.id);
  return {
    seed, botA: botX.id, botB: botY.id, orders, fork: override,
    playings: [first, second], totals,
    ordersWon: { [botX.id]: wonOf(botX), [botY.id]: wonOf(botY) },
    winnerBotId, draw: winnerBotId === null,
  };
}
