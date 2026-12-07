/**
 * A model's answer → a reading, decided by code (ADR-0007). The model only says which words hold which number;
 * every value is kept only when those words are in the message and mean that field:
 *   - a price must name the item asked for (the Supplier's own name or code, from `supplier_items`), either in
 *     its words or as the item the model gave when that name stands right before the words with no other item
 *     between; a reply that names no item at all is about the item asked when it was asked alone;
 *   - what the price is per (each, kg, a pack) and the pack's count come from the words, and code turns the
 *     price into RM per shop unit with the Supplier's pack; a count that differs from the pack on record is held;
 *   - an old price ("last time", "dulu"), a crossed-out one ("bukan RM46.60") and terms (delivery, minimum
 *     order) are not prices; a correction ("silap taip", "打错了") replaces what it corrects;
 *   - two prices for the item, or one that holds only from a quantity the order does not reach, is a tier:
 *     held for the Owner to pick;
 *   - an arrival date needs arrival words ("hantar Khamis"), a price's last day needs validity words
 *     ("harga sampai 30/11"), a minimum needs minimum words, a fee needs delivery words.
 */
import type { QuoteField, QuoteReading, ReadingHold, ReplyContext } from "../index.js";
import { readAnswer, type Said } from "./answer.js";
import { addDays, realDate, saysDate } from "./dates.js";
import {
  amountAt, CORRECTION, findNames, hasPackWord, kgIn, NEGATED, normalise, numbersIn, otherHits, ownHits, packCounts, packetCounts, perAfterFor,
  saysArrival, saysDelivery, saysFree, saysMinimum, saysValidity, STALE, TERM_BEFORE, TIER, tierFloor, type NameHit, type Per,
} from "./words.js";

/** Fields a Supplier often leaves out on purpose: their absence is not something to ask about. */
const OPTIONAL: QuoteField[] = ["quantity", "freeDeliveryFrom"];
/** How far ahead a delivery or a price can sensibly be (days). */
const HORIZON_DAYS = 60;

/** Normalised, with line breaks as "¦" and clause breaks (",", "。", ". ") as "|". */
function marked(text: string): string {
  return normalise(
    text.normalize("NFKC").replace(/(\d),(\d{3})(?!\d)/g, "$1$2").replace(/\r?\n/g, " ¦ ").replace(/[,，。；;!！?？]+|\.(?=\s|$)/g, " | "),
  );
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where `words` stand in the marked message (spacing and punctuation between words ignored), or null. */
function locate(hay: string, words: string): { start: number; end: number } | null {
  const w = marked(words).replace(/[|¦]/g, " ").replace(/\s+/g, " ").trim();
  if (!w) return null;
  const m = new RegExp(w.split(" ").map(escape).join("[\\s|¦]*")).exec(hay);
  return m ? { start: m.index, end: m.index + m[0].length } : null;
}

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
const rm = (n: number) => `RM ${n.toFixed(2)}`;

function money(value: unknown, field: QuoteField): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const ok = field === "deliveryFee" ? value >= 0 && value <= 10_000
    : field === "freeDeliveryFrom" ? value > 0 && value <= 1_000_000
    : value > 0 && value <= 100_000;
  return ok ? value : null;
}

interface Priced {
  at: number;
  words: string;
  stated: number;
  per: Per;
  unitsPerPack: number | null;
  unitPrice: number | null;
  /** Why its pack cannot be matched, if it cannot. */
  packHold: string | null;
  correction: boolean;
  /** The item's words from its name to the next item: where its pack is written. */
  segment: string;
  /** The price's own clause, and the next one when it has no amount of its own: where a tier is written. */
  tierText: string;
}

export function interpret(reply: string, text: string, context: Partial<ReplyContext> & { today: string }): QuoteReading | null {
  const answer = readAnswer(reply);
  if (!answer) return null;
  const hay = marked(text);
  const reading: QuoteReading = {
    unitPrice: null, quantity: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null, arrivesOn: null, validUntil: null,
    evidence: {},
    missing: [],
  };
  const holds: ReadingHold[] = [];

  // ---- the price ----
  const own = context.own ? [...context.own.names, ...(context.own.code ? [context.own.code] : [])] : null;
  const others = context.others ?? [];
  const mine: NameHit[] = own ? ownHits(hay, own, others) : [];
  const theirs: NameHit[] = own ? otherHits(hay, own, others) : [];
  const allHits = [...mine, ...theirs].sort((a, b) => a.start - b.start);
  const lineStart = (at: number) => hay.lastIndexOf("¦", at) + 1;
  const clauseStart = (at: number) => Math.max(hay.lastIndexOf("|", at), hay.lastIndexOf("¦", at)) + 1;
  const clauseEnd = (at: number) => { const ends = [hay.indexOf("|", at), hay.indexOf("¦", at)].filter((i) => i >= 0); return ends.length ? Math.min(...ends) : hay.length; };
  /** "RM11.80/pc, for 40pcs and above": the tier may sit in the next clause, unless that clause has its own amount (a fee). */
  const tierClause = (at: number) => {
    const end = clauseEnd(at);
    const next = end < hay.length ? hay.slice(end + 1, clauseEnd(end + 1)) : "";
    return hay.slice(clauseStart(at), end) + (/\d+\.\d{2}|rm\s?\d/.test(next) ? "" : ` ${next}`);
  };

  const priced: Priced[] = [];
  /** Prices in this item's own words that the model did not tie to the item: a second price means a tier. */
  const loose: Priced[] = [];
  for (const said of answer.prices) {
    const stated = money(said.price, "unitPrice");
    if (stated === null || !said.words) continue;
    const where = locate(hay, said.words);
    if (!where) continue;
    const inWords = amountAt(hay.slice(where.start, where.end), stated);
    if (inWords < 0) continue;
    const at = where.start + inWords;
    if (priced.some((p) => p.at === at) || loose.some((p) => p.at === at)) continue;
    // Money, not a count: "RM" (or "$", "ringgit", "令吉") at the amount, or written with sen ("8.90"). "一箱12包" is no price.
    const digits = hay.slice(at).match(/^\d+(?:\.\d+)?/)?.[0] ?? "";
    if (!(/(rm|\$|harga|price)\s?$/.test(hay.slice(Math.max(0, at - 7), at)) || /\.\d{2}$/.test(digits) || /^\s?(ringgit|令吉|块|元)/.test(hay.slice(at + digits.length)))) continue;
    // Which item: its name in the words, or the model's item standing right before them with no other item between.
    const before = allHits.filter((h) => h.start <= at && h.start >= lineStart(at)).at(-1) ?? null;
    let tied = true;
    if (own) {
      // The nearest item named before the amount on its line must be this one, and the model must say so too:
      // by quoting its name in the words, or by giving it as the item.
      const bare = allHits.length === 0 && context.alone !== false;
      const ownBefore = before !== null && mine.includes(before);
      const named = mine.some((h) => h.start >= where.start && h.end <= where.end);
      const byItem = said.item !== null && findNames(normalise(said.item), own).length > 0;
      if (!bare && !ownBefore) continue;
      tied = bare || named || byItem;
      // The model said it is another item's ("底板 8寸 RM1.00" after "8寸蛋糕盒"): not this item's, not a second price.
      if (!tied && said.item !== null) continue;
    }
    const segStart = before?.start ?? lineStart(at);
    const nextHit = allHits.find((h) => h.start > at);
    const lineEnd = hay.indexOf("¦", at);
    const segEnd = Math.min(nextHit?.start ?? hay.length, lineEnd < 0 ? hay.length : lineEnd);
    const segment = hay.slice(segStart, segEnd);
    const lead = hay.slice(clauseStart(at), at);
    const close = hay.slice(Math.max(0, at - 24), at);
    if (NEGATED.test(close) || TERM_BEFORE.test(close) || STALE.test(lead)) continue;
    const amountEnd = at + digits.length;
    (tied ? priced : loose).push({
      at, words: said.words.trim(), stated, per: perAfterFor(hay.slice(amountEnd, amountEnd + 24), context.item), unitsPerPack: null, unitPrice: null, packHold: null,
      correction: CORRECTION.test(hay.slice(lineStart(at), at)), segment, tierText: tierClause(at),
    });
  }

  /** RM per shop unit from what the words say it is per and the Supplier's pack. */
  const unitsPerPack = context.own?.unitsPerPack ?? 1;
  const weighed = context.unit === "kg";
  function convert(p: Priced, inherited?: Priced) {
    const beforeAmount = hay.slice(hay.indexOf(p.segment), p.at);
    if (p.per === "kg") {
      const kg = weighed ? 1 : kgIn(beforeAmount)[0] ?? null;
      if (kg === null) p.packHold = `${rm(p.stated)} is per kg, but how many kg one ${context.unit ?? "unit"} is was not said`;
      else p.unitPrice = round(p.stated * kg, 4);
      return;
    }
    if (p.per === "unit") {
      p.unitPrice = p.stated;
      return;
    }
    if (p.per === "packet") {
      // "RM44.50 一包" is per packet, the unit, unless the words give the packet a count ("一包50片 … RM47.00一包").
      const inPacket = packetCounts(p.segment);
      if (inPacket.has(unitsPerPack) && unitsPerPack > 1) {
        p.per = "pack";
        p.unitsPerPack = unitsPerPack;
        p.unitPrice = round(p.stated / unitsPerPack, 4);
      } else if (inPacket.size) {
        p.packHold = `The packet in their words holds ${[...inPacket].join(" or ")}; your list says ${unitsPerPack} a pack`;
      } else {
        p.per = "unit";
        p.unitPrice = p.stated;
      }
      return;
    }
    const counts = packCounts(p.segment);
    if (weighed) for (const kg of kgIn(beforeAmount)) counts.add(kg);
    if (counts.has(unitsPerPack) && unitsPerPack > 1) {
      p.per = "pack";
      p.unitsPerPack = unitsPerPack;
      p.unitPrice = round(p.stated / unitsPerPack, 4);
    } else if (counts.size > 0 && (p.per === "pack" || hasPackWord(p.segment, context.item) || weighed)) {
      p.packHold = `The pack in their words is ${[...counts].join(" or ")}; your list says ${unitsPerPack} a pack`;
    } else if (p.per === "pack" || hasPackWord(p.segment, context.item)) {
      p.per = unitsPerPack > 1 ? "pack" : "unit";
      p.unitsPerPack = unitsPerPack > 1 ? unitsPerPack : null;
      p.unitPrice = round(p.stated / unitsPerPack, 4);
    } else if (inherited && inherited.unitPrice !== null) {
      // A correction with no pack of its own is for the pack of the price it corrects.
      p.per = inherited.per;
      p.unitsPerPack = inherited.unitsPerPack;
      p.unitPrice = round(inherited.unitsPerPack ? p.stated / inherited.unitsPerPack : p.stated, 4);
    } else if (p.correction && unitsPerPack > 1) {
      p.packHold = `${rm(p.stated)} corrects an earlier message: which pack it is for is not said`;
    } else {
      // Nothing about a pack: the price is for the unit we asked in.
      p.unitPrice = p.stated;
    }
  }
  let chosen = priced;
  const corrections = priced.filter((p) => p.correction);
  if (corrections.length) {
    const last = corrections.at(-1)!;
    const earlier = priced.filter((p) => !p.correction && p.at < last.at).at(-1);
    if (earlier) convert(earlier);
    convert(last, earlier);
    chosen = [last];
  } else {
    for (const p of chosen) convert(p);
    // Another price in this item's own words, which the model left untied ("…RM64.90, atau RM14.30/kg kalau…"):
    // the item has two prices.
    for (const p of loose) convert(p);
    if (chosen.length) chosen = [...chosen, ...loose.filter((p) => p.unitPrice !== null)];
  }

  const evidenceOf = (ps: Priced[]) => ps.map((p) => p.words).join(" … ").slice(0, 500);
  const packHolds = chosen.filter((p) => p.packHold);
  const prices = [...new Set(chosen.filter((p) => p.unitPrice !== null).map((p) => round(p.unitPrice!, 2)))];
  if (packHolds.length) {
    holds.push({ kind: "pack", reason: `${context.item ?? "This item"}: ${packHolds[0]!.packHold}`, words: evidenceOf(packHolds) });
  } else if (prices.length > 1) {
    holds.push({ kind: "tiered", reason: `${context.item ?? "This item"}: ${prices.length} prices in their reply (${prices.map(rm).join(", ")}): pick the one for your order`, words: evidenceOf(chosen) });
  } else if (prices.length === 1) {
    const p = chosen.find((x) => x.unitPrice !== null)!;
    const tier = TIER.test(p.tierText);
    const floor = tier ? tierFloor(p.tierText) : null;
    const asked = context.quantity ?? null;
    const reaches = floor !== null && asked !== null
      && (floor.per === "pack" ? asked / unitsPerPack >= floor.quantity - 1e-9 : asked >= floor.quantity - 1e-9);
    if (tier && !reaches) {
      holds.push({ kind: "tiered", reason: `${context.item ?? "This item"}: ${rm(p.stated)} holds only for some quantities: check it is the price for your order`, words: p.words });
    } else {
      reading.unitPrice = round(p.unitPrice!, 4);
      reading.evidence.unitPrice = p.words;
      reading.stated = { price: p.stated, per: p.per === "unstated" || p.per === "packet" ? "unit" : p.per, unitsPerPack: p.unitsPerPack };
    }
  }

  // ---- the other fields ----
  const inMessage = (s: Said | undefined): s is Said & { words: string } => !!s && typeof s.words === "string" && locate(hay, s.words) !== null;
  const keep = (field: QuoteField, value: number | string, words: string) => {
    (reading as unknown as Record<QuoteField, number | string | null>)[field] = value;
    reading.evidence[field] = words.trim();
  };
  const has = (words: string, value: number) => numbersIn(words).some((n) => Math.abs(n - value) < 0.005);
  const f = answer.fields;
  {
    const s = f.quantity;
    const n = inMessage(s) ? money(s.value, "quantity") : null;
    if (n !== null && has(s!.words!, n)) keep("quantity", n, s!.words!);
  }
  {
    const s = f.deliveryFee;
    const n = inMessage(s) ? money(s.value, "deliveryFee") : null;
    if (n !== null && ((n === 0 && saysFree(s!.words!)) || (has(s!.words!, n) && saysDelivery(s!.words!) && !saysFree(s!.words!)))) keep("deliveryFee", n, s!.words!);
  }
  {
    const s = f.freeDeliveryFrom;
    const n = inMessage(s) ? money(s.value, "freeDeliveryFrom") : null;
    if (n !== null && has(s!.words!, n) && (saysFree(s!.words!) || /above|atas|over|满|以上/.test(normalise(s!.words!)))) keep("freeDeliveryFrom", n, s!.words!);
  }
  {
    const s = f.minimumQuantity;
    const n = inMessage(s) ? money(s.value, "minimumQuantity") : null;
    if (n !== null && has(s!.words!, n) && saysMinimum(s!.words!)) keep("minimumQuantity", n, s!.words!);
  }
  for (const field of ["arrivesOn", "validUntil"] as const) {
    const s = f[field];
    if (!inMessage(s) || typeof s.value !== "string") continue;
    const v = s.value;
    const sensible = realDate(v) && v >= context.today && v <= addDays(context.today, HORIZON_DAYS) && saysDate(s.words, v, context.today);
    const meant = field === "arrivesOn" ? saysArrival(s.words) : saysValidity(s.words);
    if (sensible && meant) keep(field, v, s.words);
  }

  for (const field of ["unitPrice", "quantity", "deliveryFee", "freeDeliveryFrom", "minimumQuantity", "arrivesOn", "validUntil"] as QuoteField[]) {
    if ((reading as unknown as Record<string, unknown>)[field] === null && !OPTIONAL.includes(field)) reading.missing.push(field);
  }
  if (holds.length) reading.holds = holds;
  return reading;
}
