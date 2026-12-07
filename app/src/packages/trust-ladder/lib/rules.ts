/**
 * The trust ladder's rules, decided by code (ADR-0014). Pure: the state comes in, the decision goes out.
 */

/** Readings in a row before the Owner may allow a Supplier. */
export const READINGS_TO_ALLOW = 5;
/** Every 5th order of an allowed Supplier still asks the Owner's Yes. */
export const YES_CHECK_EVERY = 5;
/** A round closes when every Supplier asked replied, or this many hours after asking (the reminders' clock). */
export const ROUND_HOURS = 12;
/** The weekly total of Stockvia's own orders, all Suppliers together, unless the Owner set another. */
export const DEFAULT_WEEKLY_CAP = 1500;

/**
 * How Stockvia reaches a Supplier. Only a channel Stockvia sends on by itself can be allowed: Telegram (a bound
 * chat), or WhatsApp Business once that adapter is connected. `manual`: the Owner sends from their own WhatsApp.
 */
export type TrustChannel = "telegram" | "whatsapp_business" | "manual";

const rm = (n: number) => `RM ${n.toFixed(2)}`;
const same = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) < 0.005;

export type AutoOrderDecision =
  | { go: true }
  /** `owner`: it waits for the Owner's Yes as usual (no hold). `hold`: it is held with the reason ("Yes, order anyway"). `later`: decided again later. */
  | { go: false; wait: "owner" | "hold" | "later"; kind: AutoOrderWait; reason: string; values: Record<string, string | number> };

export type AutoOrderWait =
  | "not_allowed" | "channel" | "stopped" | "held_line" | "round_open" | "not_best" | "no_order_limit" | "order_limit" | "weekly_limit" | "yes_check"
  | "agreed_while_stopped";

/**
 * May this Supplier's agreed order be placed without the Owner's Yes? Only for an allowed Supplier on a channel
 * Stockvia sends on itself, with automatic sending on, when the round is closed and it is the round's best offer,
 * no line held, within the Owner's limit for one order and the week's total, and not the 5th order since a Yes.
 */
export function mayOrderAlone(input: {
  supplier: string;
  allowed: boolean;
  channel: TrustChannel;
  /** The stop switch: off, nothing goes out. */
  automatic: boolean;
  /** Any line held (the whole order waits). */
  held: boolean;
  roundClosed: boolean;
  /** For every line, no Supplier in the round offered less. */
  best: boolean;
  total: number;
  /** `agent_settings.max_order_total`; null: the Owner set no limit for one order. */
  maxOrderTotal: number | null;
  /** Stockvia's own orders this week (Mon–Sun), all Suppliers, RM. */
  weekSpent: number;
  weeklyCap: number;
  /** Orders Stockvia placed by itself from this Supplier since the Owner's last Yes to one. */
  ordersSinceYes: number;
}): AutoOrderDecision {
  const s = input.supplier;
  const wait = (w: "owner" | "hold" | "later", kind: AutoOrderWait, reason: string, values: Record<string, string | number> = {}): AutoOrderDecision =>
    ({ go: false, wait: w, kind, reason, values: { supplier: s, ...values } });
  if (!input.allowed) return wait("owner", "not_allowed", `${s} is not allowed to be ordered from without your Yes`);
  if (input.channel === "manual") return wait("owner", "channel", `${s} gets messages you send yourself: Stockvia cannot order from them alone`);
  if (!input.automatic) return wait("owner", "stopped", "Automatic sending is off: nothing goes out");
  if (input.held) return wait("owner", "held_line", `One line of ${s}'s order is held: the whole order waits for you`);
  if (!input.roundClosed) return wait("later", "round_open", `The round is still open: waiting for the other replies`);
  if (!input.best) return wait("owner", "not_best", `${s} is not the best offer of the round`);
  if (input.maxOrderTotal === null) return wait("owner", "no_order_limit", "Set your limit for one order first (Manage → Limits)");
  if (input.total > input.maxOrderTotal + 1e-9) {
    return wait("hold", "order_limit", `The order comes to ${rm(input.total)}, over your limit of ${rm(input.maxOrderTotal)} for one order`, { total: input.total, limit: input.maxOrderTotal });
  }
  if (input.weekSpent + input.total > input.weeklyCap + 1e-9) {
    return wait("hold", "weekly_limit", `Stockvia's orders this week would come to ${rm(input.weekSpent + input.total)}, over your weekly total of ${rm(input.weeklyCap)}`, {
      total: input.total, spent: input.weekSpent, cap: input.weeklyCap,
    });
  }
  if (input.ordersSinceYes >= YES_CHECK_EVERY - 1) return wait("hold", "yes_check", `Every ${YES_CHECK_EVERY}th order from ${s} asks your Yes`, { every: YES_CHECK_EVERY });
  return { go: true };
}

/** A round is closed when nobody asked is still to reply, or ROUND_HOURS after it was opened. */
export function roundClosed(input: { openedAt: string; now: string; stillWaiting: number }): boolean {
  if (input.stillWaiting === 0) return true;
  return Date.parse(input.now) - Date.parse(input.openedAt) >= ROUND_HOURS * 3_600_000;
}

/**
 * The delivery check of one line ordered without the Yes (ADR-0014, design 53): W what the Supplier wrote, R what
 * Stockvia read and ordered, D the delivery note. D = R (and all came): it matched, one more reading. D = W ≠ R:
 * Stockvia read it wrong (back to 0). R = W ≠ D, or fewer came: the Supplier changed it or sent less (count
 * kept). Anything else: null, the Owner decides. What is returned is only pre-selected; the Owner confirms.
 */
export type DeliveryVerdict = "matched" | "read_wrong" | "changed";

export function deliveryVerdict(input: { written: number | null; ordered: number; delivered: number; orderedQuantity: number; arrivedQuantity: number }): DeliveryVerdict | null {
  const { written, ordered, delivered } = input;
  const short = input.arrivedQuantity < input.orderedQuantity - 1e-9;
  if (same(delivered, ordered)) return short ? "changed" : "matched";
  if (same(delivered, written) && !same(written, ordered)) return "read_wrong";
  if (same(ordered, written) && !same(written, delivered)) return "changed";
  return null;
}

/** Orders left until the next one that asks the Owner's Yes (1: the next one asks). */
export function nextYesCheckIn(ordersSinceYes: number): number {
  return Math.max(1, YES_CHECK_EVERY - ordersSinceYes);
}

/** Monday 00:00 in Malaysia (UTC+8, no daylight saving) of the week `at` is in: the ISO time and the day. */
export function weekOf(at: string): { from: string; to: string; monday: string } {
  const MYT = 8 * 3_600_000;
  const local = new Date(Date.parse(at) + MYT);
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const monday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceMonday);
  return { from: new Date(monday - MYT).toISOString(), to: new Date(monday - MYT + 7 * 86_400_000).toISOString(), monday: new Date(monday).toISOString().slice(0, 10) };
}
