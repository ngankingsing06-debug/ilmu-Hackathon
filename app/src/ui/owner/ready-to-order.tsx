import Link from "next/link";
import type { ReactNode } from "react";
import { translate, type Locale } from "../locale";
import { rm } from "./format";
import { dayWeek, timeOf } from "./quote-format";

/** A hold as the backend gives it: which rule, its English reason, and the numbers for the words. */
export interface HoldView {
  kind: string;
  reason: string;
  values: Record<string, string | number>;
}

export interface OfferLineView {
  ingredientId: number;
  item: string;
  unit: string;
  quantity: number;
  limit: number;
  firstOffer: number | null;
  counterPrice: number | null;
  unitPrice: number | null;
  /** Where the Owner's form starts: their price, or the one read under a hold; null when nothing was read. */
  suggested: number | null;
  arrivesOn: string | null;
  status: "asked" | "countered" | "proposed" | "held";
  hold: HoldView | null;
  best: boolean;
  orderedFrom: string | null;
}

export interface SupplierOrderView {
  id: number;
  supplierId: number;
  supplier: string;
  channel: "telegram" | "whatsapp";
  status: "asked" | "countered" | "proposed" | "held" | "ordered" | "declined";
  needBy: string;
  lines: OfferLineView[];
  total: number | null;
  saved: number;
  arrivesOn: string | null;
  replies: number;
  hold: HoldView | null;
  canOrderAnyway: boolean;
  order: { id: number; status: string; message: "sent" | "prepared" | "failed" | "paused" | null; link: string | null } | null;
  lastOut: { status: "sent" | "prepared" | "failed" | "paused"; link: string | null } | null;
}

export interface RoundNoteView {
  id: number;
  at: string;
  kind: "asked" | "read" | "countered" | "proposed" | "held" | "ordered" | "declined" | "entered" | "chased";
  detail: Record<string, unknown>;
  /** The message the note follows (0: before every message). */
  afterMessageId: number;
}

const HOLD_WORDS: Record<string, string> = {
  unread: "{item}: Stockvia could not read the price. Type it from their reply.",
  no_price: "{item}: their reply gives no price",
  over_limit: "{item}: {price} is above your limit of {limit}",
  over_first_offer: "{item}: {price} is more than their first offer of {first}",
  out_of_rounds: "{item}: {price} is still above the best recent price {target}",
  late: "{item} arrives {arrives}, after you need it ({needBy})",
  no_arrival: "{item}: they did not say when it arrives",
  first_price: "{item}: first price from them ({price}), nothing earlier to compare. Decide yourself.",
  baseline: "{item}: {price} is more than 30% from their last price {baseline}",
  order_limit: "The order comes to {total}, over your limit of {limit} for one order",
  // Orders Stockvia would place by itself from an allowed Supplier (ticket real-shop/19, ADR-0014).
  weekly_limit: "This order of {total} would take Stockvia's own orders this week past your weekly total of {cap} ({spent} so far)",
  yes_check: "Every 5th order from {supplier} asks your Yes, so you keep seeing what Stockvia orders",
  agreed_while_stopped: "Agreed while Stockvia was stopped: it waits for your Yes",
  new_message: "{supplier} wrote again after this order was ready. Read their message, then decide.",
  // Found in their words by the reader (quote reader v2); the Owner checks the price on the card's form.
  tiered: "{item}: their price depends on the quantity ({words}). Check it is the price for your order.",
  pack: "{item}: the pack in their reply does not match your list ({words}). Check the price per unit.",
  sst: "{item}: their reply does not say if {price} includes SST. Ordering at this price confirms it for their later replies.",
  disagree: "{item}: ILMU read {model}, Stockvia's own reader {code}. Check their reply.",
};
/** The same holds when a number or the Supplier's words are missing from the values. */
const HOLD_WORDS_SHORT: Record<string, string> = {
  tiered: "{item}: their price depends on the quantity. Check it is the price for your order.",
  pack: "{item}: the pack in their reply does not match your list. Check the price per unit.",
  sst: "{item}: their reply does not say if the price includes SST. Ordering at this price confirms it for their later replies.",
  disagree: "{item}: Stockvia's own reader read {code}, ILMU found no price. Check their reply.",
};

const MONEY = ["price", "limit", "first", "target", "baseline", "total", "model", "code", "spent", "cap"];
const DAYS = ["arrives", "needBy"];

/** A hold in the Owner's language: the rule's words with its numbers; an unknown rule keeps its English reason. */
export function holdWords(hold: HoldView, locale: Locale): string {
  // The code reader's first reading from a Supplier (no ILMU): checked by the Owner before anything is decided.
  let words = hold.kind === "first_price" && hold.values.reader === "code"
    ? "{item}: {price} read by Stockvia's own reader from their first reply. Check it, then decide."
    : HOLD_WORDS[hold.kind];
  // A value the words need is missing (no words kept, ILMU found no price): the shorter words.
  if (words && [...words.matchAll(/\{(\w+)\}/g)].some((m) => hold.values[m[1]!] === undefined || hold.values[m[1]!] === "")) words = HOLD_WORDS_SHORT[hold.kind] ?? words;
  if (!words) return translate(locale, hold.reason);
  const values: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(hold.values)) {
    values[key] = MONEY.includes(key) && typeof value === "number" ? rm(value) : DAYS.includes(key) && typeof value === "string" ? dayWeek(value, locale) : value;
  }
  return translate(locale, words, values);
}

const lineText = (l: OfferLineView, locale: Locale) =>
  l.unitPrice === null
    ? translate(locale, "{item} × {quantity}", { item: l.item, quantity: l.quantity })
    : translate(locale, "{item} × {quantity} at {price}", { item: l.item, quantity: l.quantity, price: rm(l.unitPrice) });

/** One Supplier's order (pic/stockvia-shop-5-negotiation.png, 25): what they offer, why it is good or held, and the Owner's taps. */
export function SupplierOrderCard({ o, locale, actions, tone }: { o: SupplierOrderView; locale: Locale; actions?: ReactNode; tone: "gold" | "amber" | "white" }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const counted = o.lines.filter((l) => l.orderedFrom === null);
  const facts = [
    o.arrivesOn ? t("arrives {day}", { day: dayWeek(o.arrivesOn, locale) }) : null,
    o.channel === "telegram" ? t("on Telegram") : t("Link not tapped"),
  ].filter(Boolean).join(" · ");
  const why = [
    o.saved > 0 ? t("{amount} less than their first offer", { amount: rm(o.saved) }) : o.status === "proposed" ? t("Same as their first offer") : null,
    o.replies > 1 ? t("best of {count} replies", { count: o.replies }) : null,
  ].filter(Boolean).join(" · ");
  return (
    <li className={`card ${tone} ready-card`}>
      <div className="connection-head">
        <b>{o.supplier}</b>
        {o.total !== null && <span className="ready-total">{rm(o.total)}</span>}
      </div>
      <p className="ready-lines">{counted.map((l) => lineText(l, locale)).join(" · ")}{facts ? ` · ${facts}` : ""}</p>
      {o.lines.filter((l) => l.orderedFrom !== null).map((l) => (
        <p key={l.ingredientId} className="caption">{t("{item}: already ordered from {supplier}", { item: l.item, supplier: l.orderedFrom! })}</p>
      ))}
      {o.status === "held" && (
        <ul className="ready-holds">
          {o.hold && ["order_limit", "weekly_limit", "yes_check", "agreed_while_stopped"].includes(o.hold.kind) && <li>{holdWords(o.hold, locale)}</li>}
          {o.lines.filter((l) => l.hold).map((l) => <li key={l.ingredientId}>{holdWords(l.hold!, locale)}</li>)}
        </ul>
      )}
      <p className="caption">
        {why}{why ? " · " : ""}<Link href={`/owner/suppliers/${o.supplierId}`}>{t("See conversation")}</Link>
      </p>
      {actions}
    </li>
  );
}

/** "Fri 9:02 am" for a note. */
const stamp = (at: string, locale: Locale) => timeOf(at, locale);

function list(items: unknown, render: (x: Record<string, unknown>) => string): string {
  return Array.isArray(items) ? items.map((x) => render(x as Record<string, unknown>)).join(", ") : "";
}

/** The agent's note between messages (pic/stockvia-shop-5-negotiation.png, 24): what it read and decided, in the Owner's language. */
export function noteWords(n: RoundNoteView, locale: Locale, reader: "ilmu" | "code" | "stand-in"): string {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const d = n.detail;
  const money = (v: unknown) => (typeof v === "number" ? rm(v) : "–");
  switch (n.kind) {
    case "asked": {
      // What this Supplier was asked for; the others were each asked on their own (build review r2 nit).
      const others = Number(d.suppliers ?? 1) - 1;
      return t(others <= 0 ? "{time} · asked them to quote {items}" : others === 1 ? "{time} · asked them to quote {items} · 1 other Supplier was asked too" : "{time} · asked them to quote {items} · {count} other Suppliers were asked too", {
        time: stamp(n.at, locale), count: others, items: list(d.items, (x) => `${x.quantity} × ${x.item}`),
      });
    }
    case "chased":
      return t("{time} · no reply for 12 hours → reminded them once", { time: stamp(n.at, locale) });
    case "read":
    case "entered": {
      const prices = list(d.prices, (x) => `${x.item} ${x.unitPrice === null ? t("no price") : money(x.unitPrice)}`);
      if (n.kind === "entered") return t("You typed the prices · {prices}", { prices });
      return reader === "ilmu" ? t("Read by ILMU · {prices}", { prices }) : t("Read · {prices}", { prices });
    }
    case "countered":
      return t("Within your limits but above the price to aim for → counter: {lines}", {
        lines: list(d.lines, (x) => t("{item} {offer} → {counter}", { item: String(x.item), offer: money(x.offer), counter: money(x.counter) })),
      });
    case "proposed":
      return t("Within your limits ({limits}) → accepted, waiting for your Yes", { limits: list(d.lines, (x) => `${x.item} ${money(x.limit)}`) });
    case "held":
      return `${t("For you to decide")} · ${holdWords({ kind: String(d.kind ?? ""), reason: String(d.reason ?? ""), values: (d.values ?? {}) as Record<string, string | number> }, locale)}`;
    case "ordered":
      if (d.by === "agent") return t(d.message === "paused" ? "Ordered by Stockvia, no Yes needed · order {total} · waiting: automatic sending is off" : "Ordered by Stockvia, no Yes needed · order {total} sent", { total: money(d.total) });
      return t(d.waitsFor === "link" ? "You said Yes · order {total} · goes out on Telegram when they tap their link" : d.message === "paused" ? "You said Yes · order {total} · waiting: automatic sending is off" : d.message === "prepared" ? "You said Yes · order {total} · prepared for WhatsApp" : "You said Yes · order {total} sent", { total: money(d.total) });
    case "declined":
      return t("You said No · nothing ordered");
  }
}
