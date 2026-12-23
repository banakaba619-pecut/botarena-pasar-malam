# BotArena Pasar Malam — 30 Orders ×2, 7 Bots, Seed + Hash Replay

[![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/banakaba619-pecut/botarena-pasar-malam/reward.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/banakaba619-pecut/botarena-pasar-malam/rank.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable sealed-bid duel arena for autonomous bots, dressed as an Indonesian
night market (pasar malam). Static files, no build step, no network requests.

## Open it

```sh
node serve.ts          # then open http://localhost:8080
# or serve game/ with any static HTTP server
```

## The duel rules (exactly as briefed)

- 30 delivery orders; each needs 1–5 capacity units, pays at most 8–28 points.
- Each bot starts each playing with 24 capacity units.
- Both bots see order size, price ceiling and their own remaining capacity,
  then submit one hidden integer bid, or pass.
- A bid is valid only above cost (3 points per capacity unit), at most the
  ceiling, with enough capacity left.
- Lowest valid bid wins; equal bids go to **Seat A** (fixed priority, shown).
- Winner spends capacity and earns bid − cost. No valid bid = nobody.
- The same 30 orders are played twice with seats swapped; higher total wins,
  equal totals draw.

## Screens

1. **Arena** — pick two bots (the big names are the pickers) and a seed;
   play/pause/step or scrub the timeline through all 60 orders with bids,
   winner, capacity and running score visible. A live **bid checker** shows
   exactly which rule any bid passes or fails.
2. **Replay** — reopen any duel from its seed, scrub order by order, see why
   each order was won or lost, plus per-bot bid statistics (orders won, tie
   wins, passes, average bid/profit, capacity used); seed and log hash in
   large type.
3. **Leaderboard + Bracket** — round-robin of all 7 bots (105 duels, 6,300
   orders over 5 seeds), W/D/L, league points (3/1/0) and average score,
   then a knockout bracket seeded from the table (#1 bye, 2v7 / 3v6 / 4v5,
   semifinals, final — every match a real duel on a fixed seed).
4. **Version Lab** — Taktik X vs Taktik Y against the same three opponents on
   the same seeds, with the score difference and changed orders listed.
5. **Developer** — the bot interface, JSON export/import of a full duel log
   with hash verification, CSV export of the duel log and the leaderboard,
   and a dark/light theme toggle (masthead).

Seven deterministic reference bots: Sprint, Marge, Taktik, Zufall-fix
(seeded pseudo-random), Pasar, Sniper and **Cermin** — the adaptive bot. It
reads the revealed history of the current playing (the rival's past bids and
wins), undercuts the rival's typical winning margin, and adjusts for capacity
and score pressure. It is a pure function of the visible state: no
`Math.random`, no `Date`, so its duels replay bit-for-bit. On the leaderboard
seeds it finishes first (81 points, 27–0–3); the bracket still produces an
upset — Pasar beats it in the semifinal and takes the title.

## Bot interface

A bot is a JavaScript function receiving the visible state and returning an
integer bid or `null` to pass:

```js
export const myBot = {
  id: 'my-bot', name: 'My Bot',
  bid(state) {
    // state: { orderIndex, size, ceiling, cost, capacityLeft, ordersLeft,
    //          seat, seed, ownScore, oppScore,
    //          history: [{ order, size, ceiling, cost, ownBid, oppBid, ownWon, oppWon }] }
    if (state.capacityLeft < state.size) return null;
    const bid = state.cost + Math.ceil((state.ceiling - state.cost) / 2);
    return bid > state.cost && bid <= state.ceiling ? bid : null;
  },
};
```

Add it to `referenceBots` in `game/src/bots-reference-strategies.js` and it
joins every screen. Determinism: never use `Date` or `Math.random`; derive
randomness from `state.seed` (see Zufall-fix) and adaptation from
`state.history` (see Cermin).

## Tests

```sh
node tests/engine.test.mjs   # rules, bid checker, determinism, bracket, CSV
```

## Determinism

Same seed + same two bots ⇒ identical duel log and identical short hash
(FNV-1a over the canonical JSON log), shown on Arena and Replay and verified
on log import.

MIT licensed. No libraries, no external fonts, no tracking, no network.
