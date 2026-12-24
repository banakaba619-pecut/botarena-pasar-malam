# BotArena: 12 bots, 408-duel season, 24,480 orders — fork lab, Elo league, regret heatmap, seed+hash replay

[![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/banakaba619-pecut/botarena-pasar-malam/reward.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/banakaba619-pecut/botarena-pasar-malam/rank.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable sealed-bid duel arena for autonomous bots: watch a hero duel
order by order, **fork it** — change one bid and re-simulate all 60
orders — replay a loss with counterfactual what-if bids and a regret
heatmap, run a full 12-bot season (Elo league with coach grades, knockout
bracket, title playoff), and compare two versions of a bot on identical
tasks. Static files, no build step, no network requests.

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

1. **Arena** — pick two bots (the giant names are the pickers) and a seed;
   play/pause/step or scrub all 60 orders with bids, winner, capacity pips
   and giant running scores, under a giant `seed 486 · #16f7c7b7803be76a`
   banner (16-hex duel-log hash). Every revealed order shows *why* it was
   won and the **counterfactual**: the highest bid that would still have
   won (regret left on the table) and the bid that would have stolen it.
   The analytics HUD adds a score-race chart, KPIs (ties, nobody won,
   biggest profit, momentum, pace forecast, regret so far), a **solver
   advisor** (EV-maximising bid against the rival's revealed margin-share
   distribution, minus the shadow price of capacity), a **capacity race**
   (capacity left of 24, spent, pace per order), a compact **event log**
   of the last revealed orders, a one-line **fork strip** (the Fork Lab
   result, computed live), the 60-order strip and a live **bid checker**.
2. **🍴 Fork Lab** — the signature mechanic. Click any of the 60 orders,
   pick a seat, and change **one bid** with the slider, stepper, number
   input or pass button. The whole duel re-simulates: the rival's forked
   bid is re-decided blind from the identical history, and both bots
   re-decide every later order from the forked history, so capacity,
   adaptation and the final all move. Original and fork finals sit side
   by side in giant type with both 16-hex hashes, per-bot deltas, a
   winner-flip badge, and every changed order marked ✱ on the strip and
   listed before/after. On the cover duel, Mirror 17→16 on P2 #2 flips
   the final **143–147 → 151–140**, changes 7 orders, and moves the hash
   `#16f7c7b7803be76a → #f16714ea0f487260`. Same fork, same hash, always.
3. **Replay** — reopen any duel from its seed (seed + 16-hex hash in giant
   type), giant final score, turning point, lead changes, a **regret
   heatmap** (60 cells: counterfactual profit at stake per order, summing
   back to the regret audit), bid distribution, scrub with why + what-if
   per order, and bid statistics.
4. **Season** — three deterministic stages over all 12 bots: a round-robin
   **league** (**396 duels, 23,760 orders** over 6 seeds; points 3/1/0,
   **Elo ratings** K=24 from 1500 updated duel by duel, **coach grades
   A–D** — captured profit % = score ÷ (score + left on table + missed
   steals), blended 40% captured / 35% Elo / 25% regret-per-order, with
   captured % and left-on-table shown per bot — average score,
   head-to-head matrix), a top-8 **knockout bracket** seeded from the
   table (7 duels, each with its seed + 16-hex hash), and a 5-seed
   **title playoff**. Season total: **408 duels, 24,480 orders**. Oracle
   (coach **A**, 53.4% captured) wins the league (180 points, Elo 1816)
   and the bracket, but Mirror (coach B) takes the title playoff 12–3 —
   every number is recomputed from the engine on load, nothing hard-coded.
5. **Version Lab** — Taktik v1 (capacity pacing) vs Taktik v3 (regret-aware
   adaptive rewrite) against the same eight opponents (including Oracle
   and Regret) on the same eight seeds: **64 duels each, v1 5,264 vs
   v3 7,758 (+2,494, +47%), duel wins 15–54, 1,696 of 3,840 orders
   changed**, with per-opponent bars and the changed orders listed.
6. **Developer SDK** — `defineBot` + `validateBot`: write one pure
   function and validation proves the contract (shape, return type, bid
   range, capacity respect, determinism, no state mutation, 60-order
   smoke duel with reproducing 16-hex hash), run live over all 12
   reference bots plus the SDK example. Also the bid checker, JSON
   export/import of a full duel log with hash verification, CSV export
   (duel log; season table with points, Elo, coach grade, captured %),
   and a dark/light theme toggle.

Twelve deterministic reference bots: Sprint, Marge, Taktik, Zufall-fix
(seeded pseudo-random), Density, Sniper, **Mirror** (adaptive: undercuts
the rival's revealed winning margin), **Reserve** (density gate),
**Planner** (shadow-price solver), **Counter** (opponent model),
**Oracle** (exact expected-value solver over the rival's revealed
bid distribution — the solver advisor, playing for itself) and **Regret**
(regret-matching: totals its own counterfactual regret from revealed
history and shifts its margin share toward the side costing it more).
All are pure functions of the visible state — no `Math.random`, no
`Date` — so every duel, and every fork, replays bit-for-bit.

Cover duel: Mirror vs Planner, seed 486, order 35/60 — tie 16–16 at
94–94, Seat A priority, hash `#16f7c7b7803be76a`, final Mirror 143–147
Planner. Fork it at P2 #2 (Mirror 17→16) and Mirror wins 151–140.

## Bot interface (Developer SDK)

```js
import { defineBot, validateBot } from './developer-bot-sdk-validation.js';

export const myBot = defineBot({
  id: 'my-bot', name: 'My Bot', tagline: 'half the margin',
  bid(state) {
    // state: { orderIndex, size, ceiling, cost, capacityLeft, ordersLeft,
    //          seat, seed, ownScore, oppScore,
    //          history: [{ order, size, ceiling, cost, ownBid, oppBid, ownWon, oppWon }] }
    if (state.capacityLeft < state.size) return null;      // pass
    const bid = state.cost + Math.ceil((state.ceiling - state.cost) / 2);
    return bid > state.cost && bid <= state.ceiling ? bid : null;
  },
});
validateBot(myBot, sprintBot); // -> { ok: true, checks: [...] }
```

Add it to `referenceBots` in `game/src/bots-reference-strategies.js` and
it joins every screen, fork lab and coach grades included. Determinism:
never use `Date` or `Math.random`; derive randomness from `state.seed`
(see Zufall-fix) and adaptation from `state.history` (see Mirror,
Counter, Oracle and Regret).

## Tests

```sh
node tests/engine.test.mjs   # rules, fork lab, hash16, coach grades, heatmap, Elo, season, SDK, CSV
```

## Determinism

Same seed + same two bots ⇒ identical duel log and identical 16-hex hash
(two FNV lanes over the canonical JSON log; the first 8 hex are the
classic FNV-1a), shown on Arena, Fork Lab and Replay and verified on log
import. A fork is one forced bid plus a full deterministic re-simulation,
so it carries its own hash next to the original's.

MIT licensed. No libraries, no external fonts, no tracking, no network.
