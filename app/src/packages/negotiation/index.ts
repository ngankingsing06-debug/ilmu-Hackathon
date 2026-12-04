/**
 * Negotiation: the AI agent's next move with a Supplier, decided by code within the limits the
 * Owner set (ADR-0007). The language model only reads the Supplier's reply into an offer and writes
 * the next message; whether to accept, counter or stop is decided here, so the agent can never
 * agree to more than the Owner allowed.
 */

export interface AgentLimits {
  /** The most the Owner will pay per unit of this ingredient (RM). */
  maxUnitPrice: number;
  /** Supplier offers the agent may answer before it hands over to the Owner. */
  maxRounds: number;
}

/** What the Supplier offered, as read from their reply; null when the reply gave no price. */
export type Offer = { unitPrice: number } | null;

export type NextMove =
  | { kind: "accept"; unitPrice: number }
  | { kind: "counter"; unitPrice: number }
  | { kind: "ask_owner"; reason: string; why: AskOwnerWhy };

/** Why a move went to the Owner, for screens to sort by (review r4): never parsed from `reason`'s words. */
export type AskOwnerWhy = "no_price" | "over_limit" | "over_first_offer" | "out_of_rounds";

const rm = (n: number) => `RM ${n.toFixed(2)}`;
/** Prices move in 10 sen steps in a message a person reads. */
const toTenSen = (n: number) => Math.round(n * 10) / 10;

/**
 * The next move after the Supplier's offer number `round` (1 = their first reply).
 * - Above the Owner's limit, or no price at all: the Owner decides.
 * - At or below `target` (the best price another Supplier quoted lately), or no target: accept.
 * - Between target and limit: counter once, halfway; the next offer within the limit is accepted
 *   if it is no more than their first offer (more than that: the Owner decides).
 * - Out of rounds before agreeing: the Owner decides.
 */
export function decideNext(input: {
  limits: AgentLimits;
  target: number | null;
  offer: Offer;
  round: number;
  lastCounter: number | null;
  /** The Supplier's offer before our counter-offer; null before any counter. */
  firstOffer: number | null;
}): NextMove {
  const { limits, target, offer, round, lastCounter, firstOffer } = input;
  if (!offer || !(Number.isFinite(offer.unitPrice) && offer.unitPrice > 0)) {
    return { kind: "ask_owner", reason: "The Supplier's reply did not give a price", why: "no_price" };
  }
  const price = offer.unitPrice;
  if (price > limits.maxUnitPrice) {
    return { kind: "ask_owner", reason: `${rm(price)} is above your limit of ${rm(limits.maxUnitPrice)}`, why: "over_limit" };
  }
  if (lastCounter !== null && firstOffer !== null && price > firstOffer) {
    return { kind: "ask_owner", reason: `${rm(price)} is more than their first offer of ${rm(firstOffer)}`, why: "over_first_offer" };
  }
  if (target === null || price <= target || lastCounter !== null) return { kind: "accept", unitPrice: price };
  if (round >= limits.maxRounds) {
    return {
      kind: "ask_owner",
      reason: `${rm(price)} is within your limit but above the best recent price ${rm(target)}, and the agent has used its ${limits.maxRounds} round${limits.maxRounds === 1 ? "" : "s"}`,
      why: "out_of_rounds",
    };
  }
  const counter = Math.max(target, toTenSen((target + price) / 2));
  // Nothing to gain from a counter that is not below the offer: take the offer.
  return counter < price ? { kind: "counter", unitPrice: counter } : { kind: "accept", unitPrice: price };
}

/** Ask about the whole order when it is this close to free delivery (RM), or at least this big (RM). */
export const FREE_DELIVERY_GAP = 30;
export const BIG_ORDER = 300;
/** The most a whole-order discount the assistant takes on its own may be (15%). */
export const MAX_DISCOUNT = 0.15;

/**
 * Whether to ask a Supplier about its whole order (grilling Q39, design review N6): short of its
 * free delivery by at most FREE_DELIVERY_GAP, or paying a fee on an order of BIG_ORDER or more → ask
 * for free delivery; free delivery already on an order of BIG_ORDER or more → ask for a discount.
 */
export function combinedOrderAsk(order: { goods: number; deliveryFee: number; freeDeliveryFrom: number | null }):
  { kind: "free_delivery"; short: number | null } | { kind: "discount"; short: null } | null {
  if (order.deliveryFee > 0) {
    const short = order.freeDeliveryFrom === null ? null : Math.round((order.freeDeliveryFrom - order.goods) * 100) / 100;
    if (short !== null && short > 0 && short <= FREE_DELIVERY_GAP) return { kind: "free_delivery", short };
    if (order.goods >= BIG_ORDER) return { kind: "free_delivery", short: null };
    return null;
  }
  return order.goods >= BIG_ORDER ? { kind: "discount", short: null } : null;
}

/**
 * Their answer to a whole-order ask, decided by code: free delivery offered, or a lower total within
 * the Owner's limit for one order, is taken; anything else goes to the Owner.
 */
export function decideCombinedReply(input: {
  ask: "free_delivery" | "discount";
  order: { goods: number; deliveryFee: number; total: number };
  /** What the reply gives: the delivery fee (0 = free), or the new total for the whole order. */
  offered: { deliveryFee: number | null; total: number | null };
  maxOrderTotal: number | null;
}): { kind: "accept"; total: number } | { kind: "ask_owner"; reason: string } {
  const { ask, order, offered, maxOrderTotal } = input;
  let total: number;
  if (ask === "free_delivery") {
    if (offered.deliveryFee !== 0) return { kind: "ask_owner", reason: "The reply does not give free delivery" };
    total = offered.total ?? order.goods;
  } else {
    if (offered.total === null) return { kind: "ask_owner", reason: "The reply gives no new total for the order" };
    total = offered.total;
  }
  if (total >= order.total) return { kind: "ask_owner", reason: `${rm(total)} is not less than the order's ${rm(order.total)}` };
  // A total far below the order is more likely a misread or a typo than a discount (review r3, I4).
  if (total < order.total * (1 - MAX_DISCOUNT) - 1e-9) {
    return { kind: "ask_owner", reason: `${rm(total)} is ${Math.round((1 - total / order.total) * 100)}% less than the order: check the reply` };
  }
  if (maxOrderTotal !== null && total > maxOrderTotal) return { kind: "ask_owner", reason: `${rm(total)} is over your limit of ${rm(maxOrderTotal)} for one order` };
  return { kind: "accept", total: Math.round(total * 100) / 100 };
}
