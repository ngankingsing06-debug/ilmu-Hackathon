/**
 * What can happen, as the log records it. A later ticket adds its kinds here (no migration needed):
 * the shift report counts only the kinds it knows and ignores the rest.
 */
export const EVENT_KINDS = [
  /** A POS export imported: counts {lines, receipts}. */
  "imported",
  /** A Supplier's reply or price list read by the reader: counts {replies}. */
  "read",
  /** A message prepared by the agent (a quote request, a reminder): counts {requests}. */
  "drafted",
  /** Something the agent would not decide, handed to the Owner with a reason. */
  "held",
  /** A message or an order went out (the Owner's "Yes, sent", or the agent within limits). */
  "sent",
  /** A counter-offer drafted within the Owner's limits. */
  "countered",
  /** An offer accepted (by the agent within limits, or by the Owner). */
  "accepted",
  /** A reading the Owner confirmed in Stockvia (what the autonomy ladder counts). */
  "confirmed",
  /** A reading the Owner corrected (resets that Supplier's ladder). */
  "corrected",
  /** A reminder to a Supplier who did not reply. */
  "chased",
  /** A tap by the Owner with no kind of its own (chose a Supplier, decided themselves, closed). */
  "owner_tap",
  /** A Supplier or a delivery paid. */
  "paid",
  /** Transport booked. */
  "booked",
  /** Seconds an Owner page was in the foreground: counts {seconds}, subject {page}. */
  "foreground",
  /** The Owner opened the shift report. */
  "seen",
  /** What the Owner says buying takes them now: counts {minutesPerWeek, outsideImport?, outsidePaste?}. */
  "baseline",
  /** A Supplier tapped the shop's Telegram link: their chat is bound (ticket real-shop/05). */
  "linked",
  /** A message came in on Telegram: counts {messages, files}; no subject when the chat is no Supplier's. */
  "received",
  /** The bot answered by itself: a welcome after a tap, or asking a stranger for the shop's link. */
  "answered",
  /** An order's goods signed for (booked in): counts {lines, rejected}, subject {orderId} (ticket real-shop/07). */
  "arrived",
  /** A transport status from the carrier's webhook (picked up, delivered, cancelled): subject {orderId}. */
  "tracked",
  /**
   * The night run (ticket real-shop/13) worked out the Buy list on the projected stock: counts {items, short,
   * requests}, reason "Based on sales to Tue 1 Dec". It decides and sends nothing.
   */
  "planned",
  /** A phone alert (the morning line, a new order): counts {devices, delivered, failed, gone}, reason its text. */
  "pushed",
  /**
   * A customer payment step on HitPay (ticket real-shop/12): a payment request made, its status asked, a
   * notification applied. The reason says which, with the order number. The shift report does not count it.
   */
  "payment",
  /**
   * An order Stockvia placed without the Owner's Yes (ticket real-shop/19, ADR-0014): counts {amount}, subject
   * {supplierId, orderId}, reason why it could ("best of 3 replies"). The shift report shows them.
   */
  "auto_ordered",
] as const;

export type EventKind = (typeof EVENT_KINDS)[number];

/** What an event is about: ids (not names), so renaming a Supplier never changes the log. */
export interface EventSubject {
  supplierId?: number;
  ingredientId?: number;
  negotiationId?: number;
  orderId?: number;
  returnId?: number;
  /** A POS import, an upload-only link, a Supplier chat import (ticket real-shop/09). */
  importId?: number;
  linkId?: number;
  chatImportId?: number;
  /** A set published on the customer shop (ticket real-shop/10). */
  setId?: number;
  /** The page a foreground beacon came from ("/owner/quotes"). */
  page?: string;
}

export interface NewAgentEvent {
  kind: EventKind;
  /** When it happened, with its zone ("2026-12-04T07:00:00+08:00"): the store's clock. */
  at: string;
  /** `agent`: Stockvia did it on its own. `person`: the session's Owner (or Staff) did it. */
  by: "agent" | "person";
  counts?: Record<string, number>;
  reason?: string | null;
  subject?: EventSubject;
}

export interface AgentEvent {
  id: number;
  /** ISO time in UTC. */
  at: string;
  kind: string;
  actor: "agent" | "owner" | "staff";
  actorName: string;
  counts: Record<string, number>;
  reason: string | null;
  subject: EventSubject;
  /** The subject's Supplier and item by today's names (null when none or since deleted). */
  supplier: string | null;
  item: string | null;
}

export interface AgentEvents {
  /** Add one event. Nothing ever changes or removes it. */
  record(event: NewAgentEvent): Promise<void>;
  /** Events from `from` (inclusive) to `to` (exclusive), oldest first; only `kinds` when given. */
  list(range: { from: string; to: string; kinds?: string[] }): Promise<AgentEvent[]>;
  /** The most recent event of one kind (the Owner's stated baseline). */
  latest(kind: EventKind): Promise<AgentEvent | null>;
  /** The shift report as of `now` (a time with its zone). */
  shift(now: string): Promise<ShiftReport>;
}

/**
 * The top of the Owner's home page (GLOSSARY "Shift Report"): what the clerk did since the Owner last
 * looked, and the burden account for this week.
 */
export interface ShiftReport {
  /** The end of the Owner's previous visit (ISO), or null: the first look, so the last 7 days. */
  since: string | null;
  /** Supplier replies and price lists read. */
  read: number;
  /** Quote requests and reminders the agent prepared. */
  drafted: number;
  countered: number;
  /** Suppliers reminded after no reply. */
  chased: number;
  /** Messages and orders that went out. */
  sent: number;
  imported: { files: number; lines: number };
  /** Orders Stockvia placed without the Owner's Yes (an allowed Supplier, ADR-0014), and their RM. */
  orderedAlone: { count: number; total: number; items: { supplier: string | null; amount: number; reason: string | null; at: string }[] };
  /** Handed to the Owner with a reason; the latest 3 listed. */
  held: { count: number; items: { supplier: string | null; item: string | null; reason: string | null; at: string }[] };
  /** The burden account, Monday to now in Malaysia. */
  week: {
    /** The Monday, "2026-11-30". */
    from: string;
    /** Foreground minutes on the Owner's pages, rounded up. */
    measuredMinutes: number;
    /** Steps outside Stockvia at the allowances timed with the Owner; null when none were timed. */
    estimatedMinutes: number | null;
    /** Measured plus estimated, rounded up. */
    minutes: number;
    /** The Owner's taps (everything they did, not the minutes they read). */
    taps: number;
    /** Orders placed without the Owner's Yes this week: a Yes tap each saved. */
    yesTapsSaved: number;
    /** Minutes a week buying takes the Owner without Stockvia, as they stated it; null until stated. */
    baseline: number | null;
    /** Under 15 minutes and under half the baseline. */
    cap: number;
    /** Baseline minus this week's minutes (negative: more than usual); null without a baseline. */
    saved: number | null;
    over: boolean;
  };
}
