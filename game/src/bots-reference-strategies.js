// Twelve deterministic reference bots. A bot is a function: bid(visibleState)
// returns an integer bid, or null to pass. Visible state carries only what
// the rules allow: order size, ceiling, cost, own capacity, orders left,
// seat, scores, and the revealed history of this playing. Every bot is a
// pure function of that state — no Date, no Math.random — so every duel
// replays bit-for-bit from its seed, and a Fork Lab re-simulation re-decides
// every later order from the forked history. New bots: see the Developer
// SDK (developer-bot-sdk-validation.js) for defineBot + validateBot.
import { seededRandom } from './duel-engine-sealed-bid.js';

function clampBid(state, wanted) {
  if (state.capacityLeft < state.size) return null;
  const bid = Math.max(state.cost + 1, Math.min(state.ceiling, Math.round(wanted)));
  return bid > state.cost && bid <= state.ceiling ? bid : null;
}

export const sprintBot = {
  id: 'sprint', name: 'Sprint', tagline: 'low share of margin, volume hunter',
  bid: (s) => clampBid(s, s.cost + Math.max(2, (s.ceiling - s.cost) * 0.35)),
};

export const margeBot = {
  id: 'marge', name: 'Marge', tagline: 'margin first, ceiling −4',
  bid: (s) => (s.ceiling - s.cost >= 8 ? clampBid(s, s.ceiling - 4) : null),
};

export const taktikBot = {
  id: 'taktik', name: 'Taktik', tagline: 'capacity-aware pacing',
  bid: (s) => {
    const pace = s.capacityLeft / Math.max(1, s.ordersLeft);
    const share = pace < 0.8 ? 0.4 : pace < 1.4 ? 0.55 : 0.7;
    return clampBid(s, s.cost + Math.max(2, (s.ceiling - s.cost) * share));
  },
};

export const zufallFixBot = {
  id: 'zufall-fix', name: 'Zufall-fix', tagline: 'seeded pseudo-random',
  bid: (s) => {
    const rand = seededRandom(s.seed * 97 + s.orderIndex * 131 + (s.seat === 'A' ? 7 : 13));
    if (rand() < 0.18) return null;
    const span = Math.max(1, s.ceiling - s.cost);
    return clampBid(s, s.cost + 1 + Math.floor(rand() * span));
  },
};

export const densityBot = {
  id: 'density', name: 'Density', tagline: 'profit-per-unit pricing by order size',
  bid: (s) => {
    const perUnit = s.size <= 2 ? 2 : s.size === 3 ? 3 : 4;
    const shareBid = s.cost + (s.ceiling - s.cost) * 0.5;
    const late = s.ordersLeft <= 6 && s.capacityLeft >= s.size ? -1 : 0;
    return clampBid(s, Math.max(s.cost + perUnit * s.size + late, shareBid));
  },
};

export const sniperBot = {
  id: 'sniper', name: 'Sniper', tagline: 'waits, then strikes late orders',
  bid: (s) => {
    if (s.ordersLeft > 10 && s.ceiling - s.cost < 10) return null;
    return clampBid(s, s.cost + Math.max(2, (s.ceiling - s.cost) * (s.ordersLeft <= 10 ? 0.4 : 0.6)));
  },
};

// Mirror: the adaptive bot. It reads the revealed history of this playing
// (rival's past bids and wins), undercuts the rival's typical winning margin
// when losing, relaxes when ahead, and protects capacity under pressure.
export const mirrorBot = {
  id: 'mirror', name: 'Mirror', tagline: 'adaptive: undercuts your revealed margin',
  bid: (s) => {
    if (s.capacityLeft < s.size) return null;
    const margin = s.ceiling - s.cost;
    if (margin < 7 && s.ordersLeft > 8) return null;
    if (margin < 2) return null;
    const hist = s.history || [];
    const oppWins = hist.filter((h) => h.oppWon && h.oppBid !== null);
    const ownWins = hist.filter((h) => h.ownWon).length;
    let share = 0.55;
    if (oppWins.length) {
      const rivalShare = oppWins.reduce((n, h) => n + (h.oppBid - h.cost) / Math.max(1, h.ceiling - h.cost), 0) / oppWins.length;
      share = 0.5 * rivalShare + 0.5 * 0.55;
    }
    const behind = oppWins.length - ownWins;
    share += behind > 2 ? -0.12 : behind > 0 ? -0.06 : behind < -2 ? 0.06 : 0;
    const pace = s.capacityLeft / Math.max(1, s.ordersLeft);
    if (pace < 0.6) share += 0.14; else if (pace > 1.6 && s.ordersLeft <= 8) share -= 0.08;
    if (s.ordersLeft <= 8 && s.oppScore - s.ownScore >= 10) share -= 0.06;
    share = Math.max(0.2, Math.min(0.9, share));
    let bid = s.cost + Math.max(2, Math.round(margin * share));
    const similar = oppWins.filter((h) => Math.abs(h.size - s.size) <= 1);
    if (similar.length) {
      const rivalPrice = Math.min(...similar.map((h) => h.oppBid));
      const floor = s.cost + Math.round(margin * 0.35);
      if (rivalPrice - 1 > s.cost) bid = Math.min(bid, Math.max(rivalPrice - 1, floor));
    }
    return clampBid(s, bid);
  },
};

// Reserve: density gate — only spends capacity when profit per unit clears a
// threshold that falls as orders run out (capacity is worthless at the end).
export const reserveBot = {
  id: 'reserve', name: 'Reserve', tagline: 'density gate, guards capacity for rich orders',
  bid: (s) => {
    const density = (s.ceiling - s.cost) / s.size;
    const threshold = s.ordersLeft > 18 ? 2.6 : s.ordersLeft > 10 ? 2.0 : s.ordersLeft > 5 ? 1.4 : 0.6;
    if (density < threshold) return null;
    return clampBid(s, s.cost + Math.max(2, (s.ceiling - s.cost) * 0.45));
  },
};

// Planner: shadow-price solver bot. Capacity has a price per unit that rises
// as it gets scarce versus orders left; it bids cost + shadow price, with a
// margin-share floor, and passes when the shadow price exceeds the ceiling.
export const plannerBot = {
  id: 'planner', name: 'Planner', tagline: 'shadow-price solver: capacity has a price',
  bid: (s) => {
    const pace = s.capacityLeft / Math.max(1, s.ordersLeft);
    const shadow = pace < 0.6 ? 3.4 : pace < 1 ? 2.8 : pace < 1.5 ? 2.2 : 1.6;
    const want = Math.max(s.cost + shadow * s.size, s.cost + (s.ceiling - s.cost) * 0.55);
    if (want > s.ceiling) return null;
    return clampBid(s, want);
  },
};

// Counter: opponent model — predicts the rival's bid from their revealed
// margin share in this playing and bids one point under the prediction,
// never below a 30%-of-margin profit floor.
export const counterBot = {
  id: 'counter', name: 'Counter', tagline: 'opponent model: bids under your predicted bid',
  bid: (s) => {
    if (s.ceiling - s.cost < 3) return null;
    const opp = (s.history || []).filter((h) => h.oppBid !== null);
    let share = 0.55;
    if (opp.length) {
      share = opp.reduce((n, h) => n + (h.oppBid - h.cost) / Math.max(1, h.ceiling - h.cost), 0) / opp.length;
    }
    const predicted = s.cost + (s.ceiling - s.cost) * share;
    const floor = s.cost + Math.max(2, Math.round((s.ceiling - s.cost) * 0.3));
    return clampBid(s, Math.max(floor, Math.floor(predicted) - 1));
  },
};

// Oracle: exact expected-value solver. It enumerates every valid bid and
// scores it against the rival's revealed margin-share distribution (empirical
// CDF, neutral prior before any reveal), minus the shadow price of the
// capacity the order would spend — the solver advisor, playing for itself.
// Passes when no bid has positive EV, so thin orders go to nobody.
export const oracleBot = {
  id: 'oracle', name: 'Oracle', tagline: 'exact EV solver over your revealed bid distribution',
  bid: (s) => {
    if (s.capacityLeft < s.size || s.ceiling - s.cost < 2) return null;
    const margin = s.ceiling - s.cost;
    const pace = s.capacityLeft / Math.max(1, s.ordersLeft);
    const shadow = pace < 0.6 ? 3.4 : pace < 1 ? 2.8 : pace < 1.5 ? 2.2 : 1.6;
    const shares = (s.history || [])
      .filter((h) => h.oppBid !== null && h.ceiling > h.cost)
      .map((h) => (h.oppBid - h.cost) / (h.ceiling - h.cost));
    let best = null;
    for (let bid = s.cost + 1; bid <= s.ceiling; bid++) {
      const share = (bid - s.cost) / margin;
      // Seat A wins ties, Seat B must stay strictly under: fold that in.
      const tieCredit = s.seat === 'A' ? 1 : 0;
      const pWin = shares.length
        ? (shares.filter((x) => x > share).length
          + tieCredit * shares.filter((x) => Math.abs(x - share) < 1e-9).length) / shares.length
        : Math.max(0, Math.min(1, 1 - share));
      const ev = pWin * (bid - s.cost - shadow * s.size);
      if (!best || ev > best.ev) best = { bid, ev, pWin };
    }
    if (!best || best.ev <= 0) return null;
    // Late with spare capacity the shadow price is fiction: chase volume.
    if (s.ordersLeft <= 5 && pace > 1.2) return clampBid(s, Math.min(best.bid, s.cost + Math.max(2, margin * 0.4)));
    return clampBid(s, best.bid);
  },
};

// Regret: adaptive regret-matching. From the revealed history it totals its
// own counterfactual regret — profit left on the table on orders it won too
// cheap, and steals it missed on orders the rival took — then shifts its
// margin share toward the side that has been costing it more: missed steals
// push it keener (lower share wins), left-on-table profit lets it bid dearer.
export const regretBot = {
  id: 'regret', name: 'Regret', tagline: 'regret-matching: learns from its own what-ifs',
  bid: (s) => {
    if (s.capacityLeft < s.size) return null;
    const margin = s.ceiling - s.cost;
    if (margin < 3) return null;
    let leftOnTable = 0; let missedSteals = 0; let seen = 0;
    for (const h of s.history || []) {
      seen += 1;
      if (h.ownWon && h.ownBid !== null) {
        const cap = h.oppBid !== null && h.oppBid > h.cost
          ? (s.seat === 'A' ? h.oppBid : h.oppBid - 1) : h.ceiling;
        leftOnTable += Math.max(0, Math.min(h.ceiling, cap) - h.ownBid);
      } else if (h.oppWon && h.oppBid !== null) {
        const steal = s.seat === 'A' ? h.oppBid : h.oppBid - 1;
        if (steal > h.cost && steal <= h.ceiling) missedSteals += steal - h.cost;
      }
    }
    let share = 0.52;
    if (seen) share += Math.max(-0.22, Math.min(0.22, (leftOnTable - missedSteals) / (seen * 14)));
    const pace = s.capacityLeft / Math.max(1, s.ordersLeft);
    if (pace < 0.6) share += 0.12; else if (pace > 1.6 && s.ordersLeft <= 8) share -= 0.08;
    if (s.ordersLeft <= 8 && s.oppScore - s.ownScore >= 10) share -= 0.06;
    if (margin < 6 && s.ordersLeft > 10 && pace < 1) return null;
    share = Math.max(0.18, Math.min(0.9, share));
    return clampBid(s, s.cost + Math.max(2, Math.round(margin * share)));
  },
};

export const referenceBots = [sprintBot, margeBot, taktikBot, zufallFixBot, densityBot,
  sniperBot, mirrorBot, reserveBot, plannerBot, counterBot, oracleBot, regretBot];
export const botById = (id) => referenceBots.find((b) => b.id === id) || sprintBot;

// Version-lab variants: Taktik v1 is the shipped capacity pacing; Taktik v3
// is the regret-aware adaptive rewrite (revealed-history undercutting, score
// and capacity pressure — the Mirror strategy family). The lab measures both
// against the same opponents on the same seeds; nothing is hard-coded.
export const taktikVersionX = { ...taktikBot, id: 'taktik-v1', name: 'Taktik v1' };
export const taktikVersionY = { ...mirrorBot, id: 'taktik-v3', name: 'Taktik v3',
  tagline: 'regret-aware adaptive rewrite of Taktik' };
