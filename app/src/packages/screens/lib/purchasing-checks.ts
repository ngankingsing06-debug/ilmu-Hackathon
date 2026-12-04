/**
 * The Quotes screens' pure rules (no database): checking what a form sends, which kind of hand-over a
 * negotiation is, which of the Owner's actions comes first, and when a held total is accepted.
 */
import { decideCombinedReply, MAX_DISCOUNT } from "../../negotiation/index.js";
import type { OwnerCase } from "../../purchasing/negotiations.js";
import type { NeedsYouCase, OwnerChoice, OwnerQuoteOption, OwnerReplyValues } from "./purchasing-types.js";
import { MAX_MESSAGE_LENGTH } from "./types.js";

export function choiceOf(
  reply: { unitPrice: number; arrivesOn?: string } | null, fallback: { unitPrice: number; arrivesOn?: string } | null, quantity: number, neededBy?: string,
  /** The delivery fee a separate later order would pay (review r6, F2): part of what agreeing late costs. */
  separateFee = 0,
): OwnerChoice | null {
  if (!reply && !fallback) return null;
  // A reply arriving after the need is late however cheap: an on-time fallback comes first (review r5, R5-1).
  const late = reply?.arrivesOn && neededBy && reply.arrivesOn > neededBy ? { arrivesOn: reply.arrivesOn, days: daysBetween(neededBy, reply.arrivesOn), fee: separateFee } : null;
  if (!reply) return { primary: "fallback", difference: null, late };
  if (!fallback) return { primary: "agree", difference: null, late };
  const difference = Math.round(((reply.unitPrice - fallback.unitPrice) * quantity + (late ? separateFee : 0)) * 100) / 100;
  const onTime = !fallback.arrivesOn || !neededBy || fallback.arrivesOn <= neededBy;
  return { primary: difference > 0 || (late && onTime) ? "fallback" : "agree", difference, late };
}

/** The Owner may agree a held whole-order total themselves: it is lower than the order and within the order limit. */
/** The held total is far below the order (over the 15% floor): accepting it needs an explicit yes (review r5, R5-3). */
export function belowFloor(d: { offeredTotal: number | null; askedTotal: number }): boolean {
  return d.offeredTotal !== null && d.offeredTotal < d.askedTotal * (1 - MAX_DISCOUNT) - 1e-9;
}

/**
 * Why a whole-order answer waits for the Owner, as of now (review r5 nit): the order limit may have
 * changed since it was handed over, so the reason is worked out again, never kept from then.
 */
export function heldReason(d: { kind: "free_delivery" | "discount"; askedTotal: number; offeredTotal: number | null; ownerReason: string | null }, max: number | null): string | null {
  if (d.offeredTotal === null) return d.ownerReason;
  const now = decideCombinedReply({
    ask: "discount", order: { goods: d.askedTotal, deliveryFee: 0, total: d.askedTotal }, offered: { deliveryFee: null, total: d.offeredTotal }, maxOrderTotal: max,
  });
  if (now.kind === "ask_owner") return now.reason;
  return max === null ? "Now within your limits" : `Now within your limit of RM ${max.toFixed(2)} for one order`;
}

export function canAcceptHeld(d: { offeredTotal: number | null; askedTotal: number }, max: number | null): boolean {
  return d.offeredTotal !== null && d.offeredTotal < d.askedTotal && (max === null || d.offeredTotal <= max);
}

export const money = (n: number) => Math.round(n * 100) / 100;
export const MAX_PRICE = 100_000;
export const MAX_REASON = 200;
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export const wholeId = (value: unknown, what: string) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new Error(`Unknown ${what}`);
  return value;
};

export function realDay(value: unknown, what: string): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Pick a real day for ${what}`);
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new Error(`Pick a real day for ${what}`);
  return value;
}

/** An amount in RM from a form, saying which value is wrong (review r1, B8). */
export function amount(value: unknown, what: string, { allowZero = false } = {}): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error(`Enter ${what} as an amount in RM`);
  if (value > MAX_PRICE) throw new Error(`Enter ${what} of at most RM ${MAX_PRICE.toLocaleString("en-MY")}`);
  if (allowZero && value === 0) return 0;
  if (money(value) < 0.01) throw new Error(`Enter ${what} of at least RM 0.01`);
  return money(value);
}

export const optional = <T>(value: unknown, read: (v: unknown) => T): T | null => (value === null || value === undefined ? null : read(value));

/** The values the Owner checked (from a reader or typed), each checked on its own. */
export function checkedValues(values: unknown, today: string): OwnerReplyValues {
  const v = (values ?? {}) as Partial<OwnerReplyValues>;
  const reading = {
    unitPrice: optional(v.unitPrice, (x) => amount(x, "the unit price")),
    arrivesOn: optional(v.arrivesOn, (x) => realDay(x, "the arrival")),
    validUntil: optional(v.validUntil, (x) => realDay(x, "the price's end")),
    deliveryFee: optional(v.deliveryFee, (x) => amount(x, "the delivery fee", { allowZero: true })),
    freeDeliveryFrom: optional(v.freeDeliveryFrom, (x) => amount(x, "free delivery from")),
    minimumQuantity: optional(v.minimumQuantity, (x) => {
      if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > MAX_PRICE) throw new Error("Enter the minimum order as a number");
      return x;
    }),
  };
  if (reading.arrivesOn !== null && reading.arrivesOn < today) throw new Error("Pick a real day for the arrival: today or later");
  if (reading.validUntil !== null && reading.validUntil < today) throw new Error("Pick a real day for the price's end: today or later");
  return reading;
}

export function replyText(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new Error("Paste their reply first");
  if (text.length > MAX_MESSAGE_LENGTH) throw new Error(`Keep a reply under ${MAX_MESSAGE_LENGTH} characters`);
  return text;
}

/** Which kind of hand-over a negotiation is, from the backend's status and its hand-over kind (review r4). */
export function caseOf(status: string, ownerCase: OwnerCase | null, noReply = false): NeedsYouCase | null {
  if (noReply) return "no_reply";
  if (status === "ready") return "ready";
  if (status !== "owner") return null;
  return ownerCase === null || ownerCase === "out_of_rounds" ? "other" : ownerCase;
}

export const excludedKind = (reason: string | null): OwnerQuoteOption["excluded"] =>
  reason === null ? null : reason.startsWith("the quote expired") ? "expired" : reason.startsWith("arrives") ? "late" : "fee_unknown";
