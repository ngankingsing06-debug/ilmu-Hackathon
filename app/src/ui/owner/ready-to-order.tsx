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
  kind: "asked" | "read" | "countered" | "proposed" | "held" | "ordered" | "declined" | "entered";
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
};

const MONEY = ["price", "limit", "first", "target", "baseline", "total"];
const DAYS = ["arrives", "needBy"];

/** A hold in the Owner's language: the rule's words with its numbers; an unknown rule keeps its English reason. */
export function holdWords(hold: HoldView, locale: Locale): string {
  // The code reader's first reading from a Supplier (no ILMU): checked by the Owner before anything is decided.
  const words = hold.kind === "first_price" && hold.values.reader === "code"
    ? "{item}: {price} read by Stockvia's own reader from their first reply. Check it, then decide."
    : HOLD_WORDS[hold.kind];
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
    o.channel === "telegram" ? t("on Telegram") : t("on WhatsApp (you send)"),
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
          {o.hold?.kind === "order_limit" && <li>{holdWords(o.hold, locale)}</li>}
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
    case "asked":
      return t(Number(d.suppliers ?? 1) === 1 ? "{time} · asked 1 Supplier for {items}" : "{time} · asked {count} Suppliers for {items}", {
        time: stamp(n.at, locale), count: Number(d.suppliers ?? 1), items: list(d.items, (x) => `${x.quantity} × ${x.item}`),
      });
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
      return t(d.message === "paused" ? "You said Yes · order {total} · waiting: automatic sending is off" : d.message === "prepared" ? "You said Yes · order {total} · prepared for WhatsApp" : "You said Yes · order {total} sent", { total: money(d.total) });
    case "declined":
      return t("You said No · nothing ordered");
  }
}
