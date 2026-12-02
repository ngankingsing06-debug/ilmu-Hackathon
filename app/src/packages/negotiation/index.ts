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
  | { kind: "ask_owner"; reason: string };

const rm = (n: number) => `RM ${n.toFixed(2)}`;
/** Prices move in 10 sen steps in a message a person reads. */
const toTenSen = (n: number) => Math.round(n * 10) / 10;

/**
 * The next move after the Supplier's offer number `round` (1 = their first reply).
 * - Above the Owner's limit, or no price at all: the Owner decides.
 * - At or below `target` (the best price another Supplier quoted lately), or no target: accept.
 * - Between target and limit: counter once, halfway; the next offer within the limit is accepted.
 * - Out of rounds before agreeing: the Owner decides.
 */
export function decideNext(input: { limits: AgentLimits; target: number | null; offer: Offer; round: number; lastCounter: number | null }): NextMove {
  const { limits, target, offer, round, lastCounter } = input;
  if (!offer || !(Number.isFinite(offer.unitPrice) && offer.unitPrice > 0)) {
    return { kind: "ask_owner", reason: "The Supplier's reply did not give a price" };
  }
  const price = offer.unitPrice;
  if (price > limits.maxUnitPrice) {
    return { kind: "ask_owner", reason: `${rm(price)} is above your limit of ${rm(limits.maxUnitPrice)}` };
  }
  if (target === null || price <= target || lastCounter !== null) return { kind: "accept", unitPrice: price };
  if (round >= limits.maxRounds) {
    return {
      kind: "ask_owner",
      reason: `${rm(price)} is within your limit but above the best recent price ${rm(target)}, and the agent has used its ${limits.maxRounds} round${limits.maxRounds === 1 ? "" : "s"}`,
    };
  }
  const counter = Math.max(target, toTenSen((target + price) / 2));
  // Nothing to gain from a counter that is not below the offer: take the offer.
  return counter < price ? { kind: "counter", unitPrice: counter } : { kind: "accept", unitPrice: price };
}
