/**
 * An order after the Owner's Yes (pic/stockvia-shop-5-negotiation.png 26–27, pic/stockvia-shop-4-purchasing.png
 * 19, ticket real-shop/07): the timeline, "Booked" for a trip booked by hand, "Arrived as ordered" /
 * "Differences", "Paid", and a Supplier's bank details once Billplz payouts are on. Every rule is the
 * fulfilment package's; this file checks what a form sends. Owner only.
 */
import type { BookInInput, Fulfilment, OrderJourney, PaymentView } from "../../fulfilment/index.js";
import { realDay, wholeId } from "./purchasing-checks.js";

export type {
  JourneyLine as OwnerJourneyLine, JourneyStep as OwnerJourneyStep, JourneySummary as OwnerJourneySummary, OrderJourney as OwnerOrderJourney,
  PaymentView as OwnerPaymentView, TransportView as OwnerTransportView,
} from "../../fulfilment/index.js";

export interface OwnerBookedIn {
  /** RM due for what was accepted. */
  due: number;
  payment: PaymentView | null;
  /** It was already booked in: nothing changed. */
  again: boolean;
}

export interface OwnerFulfilment {
  journey(orderId: unknown): Promise<OrderJourney>;
  journeys: Fulfilment["journeys"];
  orderCounts: Fulfilment["orderCounts"];
  bookedByHand(orderId: unknown): Promise<void>;
  /** `expiry`: use-by dates by item id, as the form sends them ("" = the pre-filled date). */
  arrivedAsOrdered(orderId: unknown, expiry?: Record<string, unknown>): Promise<OwnerBookedIn>;
  differences(orderId: unknown, input: { lines: { ingredientId: unknown; arrived: unknown; rejected: unknown }[]; expiry?: Record<string, unknown> }): Promise<OwnerBookedIn>;
  markPaid(orderId: unknown, bankReference?: unknown): Promise<void>;
  /** More arrived than was ordered: keep the extra at the agreed price, or send it back. */
  decideExtra(orderId: unknown, ingredientId: unknown, decision: unknown): Promise<{ due: number; payment: PaymentView | null }>;
  setBankAccount(supplierId: unknown, input: { bankCode: unknown; accountNumber: unknown; accountName: unknown }): Promise<void>;
}

const quantity = (value: unknown, what: string) => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value.trim()) : Number.NaN;
  if (!(Number.isFinite(n) && n >= 0 && n <= 100_000)) throw new Error(`Enter ${what} as a number (0 or more)`);
  return Math.round(n * 1000) / 1000;
};

function dates(expiry: Record<string, unknown> | undefined): BookInInput["expiry"] {
  const out: Record<number, string> = {};
  for (const [key, value] of Object.entries(expiry ?? {})) {
    const text = typeof value === "string" ? value.trim() : "";
    if (text) out[wholeId(Number(key), "item")] = realDay(text, "the use-by date");
  }
  return out;
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max + 1) : "");

export function fulfilmentScreens(f: () => Fulfilment): OwnerFulfilment {
  const bookIn = async (orderId: unknown, input: BookInInput): Promise<OwnerBookedIn> => {
    const { due, payment, again } = await f().bookIn(wholeId(orderId, "order"), input);
    return { due, payment, again };
  };
  return {
    journey: (orderId) => f().journey(wholeId(orderId, "order")),
    journeys: (page) => f().journeys(page),
    orderCounts: () => f().orderCounts(),
    bookedByHand: (orderId) => f().bookedByHand(wholeId(orderId, "order")),
    arrivedAsOrdered: (orderId, expiry) => bookIn(orderId, { expiry: dates(expiry) }),
    differences(orderId, input) {
      const lines = (Array.isArray(input?.lines) ? input.lines : []).map((l) => ({
        ingredientId: wholeId(l.ingredientId, "item"),
        arrived: quantity(l.arrived, "how many arrived"),
        rejected: l.rejected === "" || l.rejected === undefined || l.rejected === null ? 0 : quantity(l.rejected, "how many you turned away"),
      }));
      if (!lines.length) throw new Error("Enter what arrived");
      return bookIn(orderId, { lines, expiry: dates(input.expiry) });
    },
    decideExtra(orderId, ingredientId, decision) {
      if (decision !== "keep" && decision !== "return") throw new Error("Keep it or send it back");
      return f().decideExtra(wholeId(orderId, "order"), wholeId(ingredientId, "item"), decision);
    },
    markPaid: (orderId, bankReference) => f().markPaid(wholeId(orderId, "order"), { bankReference: text(bankReference, 60) || null }),
    setBankAccount: (supplierId, input) =>
      f().setBankAccount(wholeId(supplierId, "Supplier"), { bankCode: text(input.bankCode, 11), accountNumber: text(input.accountNumber, 30), accountName: text(input.accountName, 120) }),
  };
}
