// Developer SDK: defineBot + validateBot. Write one pure function,
// bid(state) -> integer | null, and validateBot proves the contract before
// your bot joins the arena: shape, return type on probe states, capacity
// respect, determinism (same state twice, same bid), no state mutation,
// and a full smoke duel against a reference bot whose 16-hex hash
// reproduces. The Developer screen runs this live over all twelve bots.

import { runDuel, visibleStateForBot, ordersFromSeed } from './duel-engine-sealed-bid.js';
import { duelLogHash } from './replay-log-hash-export-import.js';

// defineBot({id, name, tagline, bid}) -> frozen bot object, or throws with
// every shape problem listed. Ids are lowercase slugs; they key the logs.
export function defineBot(spec) {
  const problems = [];
  if (!spec || typeof spec !== 'object') problems.push('spec must be an object');
  else {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(spec.id || '')) problems.push('id must be a lowercase slug');
    if (!spec.name || typeof spec.name !== 'string') problems.push('name must be a non-empty string');
    if (typeof spec.bid !== 'function') problems.push('bid(state) must be a function');
  }
  if (problems.length) throw new Error(`defineBot: ${problems.join('; ')}`);
  return Object.freeze({
    id: spec.id, name: spec.name,
    tagline: spec.tagline || 'custom bot',
    bid: spec.bid,
  });
}

// Probe states spanning the rule edges: rich/thin margin, no capacity,
// last order, both seats, with and without revealed history.
export function probeStatesForBot() {
  const history = [
    { order: 1, size: 2, ceiling: 20, cost: 6, ownBid: 12, oppBid: 14, ownWon: true, oppWon: false, profit: 6 },
    { order: 2, size: 1, ceiling: 27, cost: 3, ownBid: 18, oppBid: 16, ownWon: false, oppWon: true, profit: 13 },
    { order: 3, size: 5, ceiling: 12, cost: 15, ownBid: null, oppBid: null, ownWon: false, oppWon: false, profit: 0 },
  ];
  const mk = (size, ceiling, capacityLeft, ordersLeft, seat, hist = []) =>
    visibleStateForBot({ index: 31 - ordersLeft, size, ceiling, cost: size * 3 },
      capacityLeft, ordersLeft, seat, 486, hist, { own: 40, opp: 44 });
  return [
    mk(1, 27, 24, 30, 'A'), mk(5, 28, 24, 30, 'B'), mk(3, 10, 24, 20, 'A'),
    mk(2, 8, 24, 15, 'B'), mk(4, 25, 3, 10, 'A'), mk(1, 12, 0, 5, 'B'),
    mk(2, 22, 10, 1, 'A', history), mk(1, 27, 10, 26, 'B', history),
    mk(5, 16, 24, 12, 'A', history), mk(3, 28, 6, 3, 'B', history),
  ];
}

// validateBot(bot, smokeOpponent) -> {ok, checks:[{rule, ok, detail}]}.
// Never throws on a bad bot: every failure is a named, fixable check.
export function validateBot(bot, smokeOpponent = null) {
  const checks = [];
  const add = (rule, ok, detail) => checks.push({ rule, ok: !!ok, detail });
  add('shape: id slug + name + bid function',
    bot && /^[a-z0-9][a-z0-9-]*$/.test(bot.id || '') && !!bot.name && typeof bot.bid === 'function',
    bot ? `id=${bot.id} name=${bot.name}` : 'no bot');
  if (!checks[0].ok) return { ok: false, checks };
  const probes = probeStatesForBot();
  let typeOk = true; let rangeOk = true; let capacityOk = true;
  let deterministic = true; let pure = true; let detail = '';
  for (const state of probes) {
    const snapshot = JSON.stringify(state);
    let first; let second;
    try { first = bot.bid(state); second = bot.bid(state); }
    catch (e) { typeOk = false; detail = `threw: ${e.message}`; break; }
    if (JSON.stringify(state) !== snapshot) pure = false;
    if (first !== second) deterministic = false;
    if (first !== null && first !== undefined) {
      if (!Number.isInteger(first)) { typeOk = false; detail = `returned ${first}`; }
      else if (first <= state.cost || first > state.ceiling) {
        rangeOk = false; detail = `bid ${first} outside ${state.cost + 1}–${state.ceiling}`;
      }
      if (state.capacityLeft < state.size) capacityOk = false;
    }
  }
  add('return type: integer bid or null pass', typeOk, detail || `${probes.length} probe states`);
  add('bid range: above cost, at most ceiling', rangeOk, detail || 'all probe bids in range');
  add('capacity: passes when capacity < size', capacityOk, capacityOk ? 'respects capacity' : 'bid without capacity');
  add('determinism: same state, same bid', deterministic, deterministic ? 'double-call identical' : 'bid changed between calls — Date/Math.random?');
  add('purity: does not mutate state', pure, pure ? 'state untouched' : 'state mutated');
  if (smokeOpponent) {
    try {
      const d1 = runDuel(bot, smokeOpponent, 486);
      const d2 = runDuel(bot, smokeOpponent, 486);
      const orders = ordersFromSeed(486).length;
      add(`smoke duel vs ${smokeOpponent.name}: 60 orders, 16-hex hash reproduces`,
        d1.playings.flatMap((p) => p.rows).length === 60 && orders === 30
          && duelLogHash(d1) === duelLogHash(d2) && /^[0-9a-f]{16}$/.test(duelLogHash(d1)),
        `hash #${duelLogHash(d1)} · totals ${d1.totals[bot.id]}–${d1.totals[smokeOpponent.id]}`);
    } catch (e) {
      add(`smoke duel vs ${smokeOpponent.name}`, false, `threw: ${e.message}`);
    }
  }
  return { ok: checks.every((c) => c.ok), checks };
}

// The example bot from the Developer screen, defined through the SDK so the
// code developers copy is the code that is validated and tested.
export const sdkExampleBot = defineBot({
  id: 'my-bot', name: 'My Bot', tagline: 'SDK example: half the margin',
  bid(state) {
    if (state.capacityLeft < state.size) return null;
    const bid = state.cost + Math.ceil((state.ceiling - state.cost) / 2);
    return bid > state.cost && bid <= state.ceiling ? bid : null;
  },
});
