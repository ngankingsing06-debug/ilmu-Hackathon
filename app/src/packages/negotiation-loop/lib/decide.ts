/**
 * What one item of a Supplier's reply becomes, decided by code (ADR-0007): the price move comes from
 * `decideNext` (the negotiation package) within the Owner's limit; the holds the spec lists are checked
 * here (no price, late, no arrival day, the first price from a Supplier with nothing to compare, more than
 * 30% from their last price). The model never decides: it only read the numbers.
 */
import { decideNext } from "../../negotiation/index.js";
import type { HoldKind } from "./types.js";

/** Offers the agent answers for one item: their first, and one after our counter-offer. */
export const ROUNDS = 2;
/** A first price further than this from the Supplier's last price is held (spec "Holds"). */
export const BASELINE_BAND = 0.3;

const rm = (n: number) => `RM ${n.toFixed(2)}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

export interface OfferState {
  item: string;
  /** The Owner's most per unit, when the item was asked. */
  limit: number;
  /** Their offer before our counter-offer; null before any reply with a price. */
  firstOffer: number | null;
  /** Our counter-offer; null before one. */
  counterPrice: number | null;
  /** The arrival day an earlier reply gave. */
  arrivesOn: string | null;
}

export type Decision =
  | { status: "countered"; firstOffer: number; counterPrice: number; offer: number; arrivesOn: string | null }
  | { status: "proposed"; firstOffer: number; offer: number; arrivesOn: string }
  | { status: "held"; kind: HoldKind; reason: string; values: Record<string, string | number>; firstOffer: number | null; offer: number | null; arrivesOn: string | null };

export function decideOffer(input: {
  state: OfferState;
  /**
   * What this reply says for the item (read by the reader, or typed by the Owner). `holds`: what the reader
   * found in the words that the Owner must decide (quote reader v2); none when the Owner typed the price.
   */
  reading: { unitPrice: number | null; arrivesOn: string | null; holds?: { kind: "tiered" | "pack" | "sst" | "disagree"; reason: string; words?: string; values?: Record<string, number> }[] };
  needBy: string;
  /** The price to aim for: the lowest of another Supplier's recent quote and their own last price. */
  target: number | null;
  /** Their own last price for the item (price on record or last quote); null when there is none. */
  baseline: number | null;
  /** False: no counter-offer may go now (the Owner typed prices on a held order while the Supplier is asked again elsewhere); within the limit the price is taken. */
  mayCounter?: boolean;
}): Decision {
  const { state, reading, needBy, target, baseline } = input;
  const arrivesOn = reading.arrivesOn ?? state.arrivesOn;
  const held = (kind: HoldKind, reason: string, values: Record<string, string | number>, offer: number | null): Decision => ({
    status: "held", kind, reason, values: { item: state.item, ...values }, firstOffer: state.firstOffer ?? offer, offer, arrivesOn,
  });
  const price = reading.unitPrice;
  // A tier, an unmatched pack or two readers that disagree: which price it is, is the Owner's call. The price
  // read is no offer yet (nothing is ordered at it): it is kept in the hold, where the Owner's form starts.
  const unclear = reading.holds?.find((h) => h.kind !== "sst");
  if (unclear) {
    const words = (unclear.words ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    return held(unclear.kind, unclear.reason, { ...unclear.values, ...(price !== null ? { price } : {}), ...(words ? { words } : {}) }, null);
  }
  if (price === null || !(Number.isFinite(price) && price > 0)) return held("no_price", `Their reply gives no price for ${state.item}`, {}, null);

  const answered = state.counterPrice !== null;
  const move = decideNext({
    limits: { maxUnitPrice: state.limit, maxRounds: ROUNDS },
    target,
    offer: { unitPrice: price },
    round: answered ? 2 : 1,
    lastCounter: state.counterPrice,
    firstOffer: state.firstOffer,
  });
  if (move.kind === "ask_owner") {
    const values = { price, limit: state.limit, first: state.firstOffer ?? price, target: target ?? price };
    return held(move.why, `${state.item}: ${move.reason}`, values, price);
  }
  if (!answered) {
    if (baseline === null) return held("first_price", `${state.item}: first price from them (${rm(price)}), nothing earlier to compare: decide yourself`, { price }, price);
    if (Math.abs(price - baseline) > BASELINE_BAND * baseline + 1e-9) {
      return held("baseline", `${state.item}: ${rm(price)} is more than 30% from their last price ${rm(baseline)}`, { price, baseline }, price);
    }
  }
  // SST in or out not said: after the limit, first-price and ±30% holds, which already hand it to the Owner.
  const sst = reading.holds?.find((h) => h.kind === "sst");
  if (sst) return held("sst", sst.reason, { price }, price);
  if (arrivesOn !== null && arrivesOn > needBy) {
    return held("late", `${state.item} arrives ${day(arrivesOn)}, after you need it (${day(needBy)})`, { price, arrives: arrivesOn, needBy }, price);
  }
  const firstOffer = state.firstOffer ?? price;
  if (move.kind === "counter" && input.mayCounter !== false) return { status: "countered", firstOffer, counterPrice: move.unitPrice, offer: price, arrivesOn };
  if (arrivesOn === null) return held("no_arrival", `${state.item}: they did not say when it arrives`, { price }, price);
  return { status: "proposed", firstOffer, offer: move.kind === "counter" ? price : move.unitPrice, arrivesOn };
}
