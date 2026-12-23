// Seven deterministic reference bots. A bot is a function: bid(visibleState)
// returns an integer bid, or null to pass. Visible state carries only what
// the rules allow: order size, ceiling, cost, own capacity, orders left, seat.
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

export const pasarBot = {
  id: 'pasar', name: 'Pasar', tagline: 'small orders cheap, big orders dear',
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

// Cermin ("mirror"): the adaptive bot. Pure function of the visible state —
// it reads the revealed history of this playing (rival's past bids and wins),
// undercuts the rival's typical winning margin when losing, relaxes when
// ahead, and protects capacity under pressure. No Math.random, no Date:
// same seed + same rival = same bids, so replays reproduce exactly.
export const cerminBot = {
  id: 'cermin', name: 'Cermin', tagline: 'adaptive mirror: undercuts your revealed margin',
  bid: (s) => {
    if (s.capacityLeft < s.size) return null;
    const margin = s.ceiling - s.cost;
    // Selective early: thin-margin orders are not worth the capacity.
    if (margin < 7 && s.ordersLeft > 8) return null;
    if (margin < 2) return null;
    const hist = s.history || [];
    const oppWins = hist.filter((h) => h.oppWon && h.oppBid !== null);
    const ownWins = hist.filter((h) => h.ownWon).length;
    // Rival's typical winning share of the margin (0..1), from revealed bids,
    // blended with a neutral prior so early orders stay sane.
    let share = 0.55;
    if (oppWins.length) {
      const rivalShare = oppWins.reduce((n, h) => n + (h.oppBid - h.cost) / Math.max(1, h.ceiling - h.cost), 0) / oppWins.length;
      share = 0.5 * rivalShare + 0.5 * 0.55;
    }
    // Losing the order count -> bid keener (lower share wins); ahead -> relax.
    const behind = oppWins.length - ownWins;
    share += behind > 2 ? -0.12 : behind > 0 ? -0.06 : behind < -2 ? 0.06 : 0;
    // Capacity pressure: scarce capacity bids dearer, surplus bids keener late.
    const pace = s.capacityLeft / Math.max(1, s.ordersLeft);
    if (pace < 0.6) share += 0.14; else if (pace > 1.6 && s.ordersLeft <= 8) share -= 0.08;
    // Score pressure late: trailing on points, chase volume.
    if (s.ordersLeft <= 8 && s.oppScore - s.ownScore >= 10) share -= 0.06;
    share = Math.max(0.2, Math.min(0.9, share));
    let bid = s.cost + Math.max(2, Math.round(margin * share));
    // Direct undercut: if the rival won a similar order, come in one under
    // their revealed price — but never below a 35%-of-margin profit floor.
    const similar = oppWins.filter((h) => Math.abs(h.size - s.size) <= 1);
    if (similar.length) {
      const rivalPrice = Math.min(...similar.map((h) => h.oppBid));
      const floor = s.cost + Math.round(margin * 0.35);
      if (rivalPrice - 1 > s.cost) bid = Math.min(bid, Math.max(rivalPrice - 1, floor));
    }
    return clampBid(s, bid);
  },
};

export const referenceBots = [sprintBot, margeBot, taktikBot, zufallFixBot, pasarBot, sniperBot, cerminBot];
export const botById = (id) => referenceBots.find((b) => b.id === id) || sprintBot;

// Version-lab variants of Taktik: X is the shipped pacing, Y bids one point
// keener early and protects capacity late — the diff the lab measures.
export const taktikVersionX = { ...taktikBot, id: 'taktik-x', name: 'Taktik X' };
export const taktikVersionY = {
  id: 'taktik-y', name: 'Taktik Y', tagline: 'richer margin share, guards capacity late',
  bid: (s) => {
    const pace = s.capacityLeft / Math.max(1, s.ordersLeft);
    if (s.ordersLeft > 14 && pace < 0.55) return null;
    const share = pace < 0.8 ? 0.45 : pace < 1.4 ? 0.6 : 0.75;
    return clampBid(s, s.cost + Math.max(2, (s.ceiling - s.cost) * share));
  },
};
