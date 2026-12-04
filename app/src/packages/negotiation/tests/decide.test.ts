// The agent's next move in a price negotiation, decided by code within the Owner's limits (ADR-0007).
import { describe, expect, test } from "vitest";
import { decideNext } from "../index.js";

const limits = { maxUnitPrice: 20, maxRounds: 3 };

describe("deciding the next move", () => {
  test("an offer at or below the target is accepted", () => {
    expect(decideNext({ limits, target: 17, offer: { unitPrice: 17 }, round: 1, lastCounter: null, firstOffer: null })).toEqual({ kind: "accept", unitPrice: 17 });
  });

  test("an offer between the target and the limit gets one counter-offer halfway, rounded to 10 sen", () => {
    expect(decideNext({ limits, target: 17, offer: { unitPrice: 19.5 }, round: 1, lastCounter: null, firstOffer: null })).toEqual({ kind: "counter", unitPrice: 18.3 });
  });

  test("after one counter-offer, an offer within the limit is accepted", () => {
    expect(decideNext({ limits, target: 17, offer: { unitPrice: 18.8 }, round: 2, lastCounter: 18.3, firstOffer: 19.5 })).toEqual({ kind: "accept", unitPrice: 18.8 });
  });

  test("after a counter-offer, a price higher than the Supplier's first offer goes to the Owner, even within the limit", () => {
    expect(decideNext({ limits, target: 17, offer: { unitPrice: 19.8 }, round: 2, lastCounter: 18.3, firstOffer: 19.5 })).toEqual({
      kind: "ask_owner",
      reason: "RM 19.80 is more than their first offer of RM 19.50",
      why: "over_first_offer",
    });
  });

  test("an offer above the Owner's limit goes to the Owner, whatever the round", () => {
    expect(decideNext({ limits, target: 17, offer: { unitPrice: 21 }, round: 1, lastCounter: null, firstOffer: null })).toEqual({
      kind: "ask_owner",
      reason: "RM 21.00 is above your limit of RM 20.00",
      why: "over_limit",
    });
  });

  test("a reply the agent could not read as a price goes to the Owner", () => {
    expect(decideNext({ limits, target: 17, offer: null, round: 1, lastCounter: null, firstOffer: null })).toEqual({
      kind: "ask_owner",
      reason: "The Supplier's reply did not give a price",
      why: "no_price",
    });
  });

  test("the agent never goes past the last round: it asks the Owner instead of countering again", () => {
    expect(decideNext({ limits: { maxUnitPrice: 20, maxRounds: 1 }, target: 17, offer: { unitPrice: 19.5 }, round: 1, lastCounter: null, firstOffer: null })).toEqual({
      kind: "ask_owner",
      reason: "RM 19.50 is within your limit but above the best recent price RM 17.00, and the agent has used its 1 round",
      why: "out_of_rounds",
    });
  });

  test("a counter-offer is never higher than what the Supplier already offered, nor lower than the target", () => {
    for (const [target, offer] of [[17, 17.05], [10, 19.99], [0.4, 0.45]] as const) {
      const next = decideNext({ limits, target, offer: { unitPrice: offer }, round: 1, lastCounter: null, firstOffer: null });
      if (next.kind === "counter") {
        expect(next.unitPrice).toBeLessThan(offer);
        expect(next.unitPrice).toBeGreaterThanOrEqual(target);
      } else expect(next).toEqual({ kind: "accept", unitPrice: offer });
    }
  });

  test("with no other quote to aim at, an offer within the limit is accepted", () => {
    expect(decideNext({ limits, target: null, offer: { unitPrice: 19 }, round: 1, lastCounter: null, firstOffer: null })).toEqual({ kind: "accept", unitPrice: 19 });
  });
});
