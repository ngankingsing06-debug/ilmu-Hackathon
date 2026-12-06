import type { FestivalOrder, ItemDemand, Phrase } from "./types.js";

/** Units as the Owner reads them: whole numbers from 10 up, one decimal below. */
export const units = (x: number) => (Math.abs(x) >= 10 ? String(Math.round(x)) : String(Math.round(x * 10) / 10));
const factor = (x: number) => String(Math.round(x * 10) / 10);
const percent = (x: number) => {
  const p = Math.round((x - 1) * 100);
  return p > 0 ? `+${p}%` : `−${-p}%`;
};
/** "Fri 5 Feb": the same short day the Buy list's notes use. */
export const shortDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).replace(",", "");

/**
 * One plain line per item, from code templates (ticket real-shop/16: code computes and explains; a model
 * may rephrase it later). Each phrase is an English template the screens translate; date values are
 * "YYYY-MM-DD" for the screen to write in the reader's language.
 */
export function explainItem(d: ItemDemand, o: FestivalOrder, ctx: { festival: string; unit: string; from: string; until: string; shelfDays: number | null; packSize: number }): { phrases: Phrase[]; text: string } {
  const f = ctx.festival;
  const u = ctx.unit;
  const phrases: Phrase[] = [];
  const say = (key: string, values: Phrase["values"] = {}) => phrases.push({ key, values });

  if (d.source === "item") say("Last {festival} it sold {uplift}× its normal weeks.", { festival: f, uplift: factor(d.uplift!) });
  else if (d.source === "category") say("Too few sales of its own: last {festival} {category} sold {uplift}× normal.", { festival: f, category: d.category ?? "", uplift: factor(d.uplift!) });
  else if (d.source === "festival-only") say("Sells only for {festival}: {sold} {unit} last time.", { festival: f, sold: units(d.lastYearSold), unit: u });
  else if (d.source === "owner") say("{festival} is not in your sales history: your ×{uplift} uplift for {category}.", { festival: f, uplift: factor(d.uplift!), category: d.category ?? "" });
  else say("{festival} is not in your sales history and has no uplift: normal weeks.", { festival: f });
  if (d.trendSource !== "recent") {
    if (Math.round((d.trend - 1) * 100) === 0) say("Sales are level with last year.");
    else say("Sales are {trend} on last year.", { trend: percent(d.trend) });
  }
  if (d.kits > 0) say("Expect about {expected} {unit} from {from} to {date}, {kits} of them in Festival Kits.", { expected: units(d.expected), unit: u, from: ctx.from, date: ctx.until, kits: units(d.kits) });
  else say("Expect about {expected} {unit} from {from} to {date}.", { expected: units(d.expected), unit: u, from: ctx.from, date: ctx.until });
  // The order covers from tomorrow: what sells before the selling weeks start is in it too.
  const before = o.median - d.expected;
  if (before >= 0.5) say("About {before} {unit} more sell before then.", { before: units(before), unit: u });

  if (o.kind === "festival-only" && o.topUp) say("Leftovers are worth little after {festival}: start below the middle estimate and top up.", { festival: f });
  else if (o.kind === "festival-only") say("Leftovers are worth little after {festival}: aim {level}% sure.", { festival: f, level: Math.round(o.level * 100) });
  else if (o.capped) say("It keeps {shelf} days: no more than sells by {date} ({cap} {unit}).", { shelf: ctx.shelfDays ?? 0, date: o.shelfUntil!, cap: units(o.shelfCap!), unit: u });
  else if (o.kind === "perishable") say("It keeps {shelf} days, and this sells within them ({level}% sure).", { shelf: ctx.shelfDays ?? 0, level: Math.round(o.level * 100) });
  else if (o.costKnown) say("It sells all year, so a little extra is safe ({level}% sure).", { level: Math.round(o.level * 100) });
  if (!o.costKnown) say("No cost on record: 90% sure.");

  if (o.orderUnits > 0) say("Order {order} {unit} now ({packs} × {pack}).", { order: units(o.orderUnits), unit: u, packs: o.orderPacks, pack: units(ctx.packSize) });
  else say("Enough in stock and on order for now.");
  if (o.topUp) say("Top up about {quantity} {unit} around {date}.", { quantity: units(o.topUp.quantity), unit: u, date: o.topUp.orderOn });

  const text = phrases.map((p) => fill(p.key, p.values)).join(" ");
  return { phrases, text };
}

/** Every template `explainItem` uses: the screens translate each one (src/app/festival-locale.test.ts). */
export const PHRASES = [
  "Last {festival} it sold {uplift}× its normal weeks.",
  "Too few sales of its own: last {festival} {category} sold {uplift}× normal.",
  "Sells only for {festival}: {sold} {unit} last time.",
  "{festival} is not in your sales history: your ×{uplift} uplift for {category}.",
  "{festival} is not in your sales history and has no uplift: normal weeks.",
  "Sales are level with last year.",
  "Sales are {trend} on last year.",
  "Expect about {expected} {unit} from {from} to {date}, {kits} of them in Festival Kits.",
  "Expect about {expected} {unit} from {from} to {date}.",
  "About {before} {unit} more sell before then.",
  "Leftovers are worth little after {festival}: start below the middle estimate and top up.",
  "Leftovers are worth little after {festival}: aim {level}% sure.",
  "It keeps {shelf} days: no more than sells by {date} ({cap} {unit}).",
  "It keeps {shelf} days, and this sells within them ({level}% sure).",
  "It sells all year, so a little extra is safe ({level}% sure).",
  "No cost on record: 90% sure.",
  "Order {order} {unit} now ({packs} × {pack}).",
  "Enough in stock and on order for now.",
  "Top up about {quantity} {unit} around {date}.",
] as const;

/** An English template with its values filled in (dates as "Fri 5 Feb"). */
export function fill(key: string, values: Phrase["values"]): string {
  return key.replace(/\{(\w+)\}/g, (_, name: string) => {
    const v = values[name];
    if (v === undefined) return `{${name}}`;
    return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? shortDay(v) : String(v);
  });
}
