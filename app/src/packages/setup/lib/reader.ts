/**
 * Reading prices out of a Supplier's chat by code (spec "Quote reader v2": every line is mapped through
 * `supplier_items`, a line that cannot be mapped is returned unmatched, never guessed). A price counts only
 * when the Supplier wrote it next to words that name one of the shop's items for that Supplier; its pack must
 * agree with the shop's list; a correction ("silap taip", "打错了", "sorry … should be") replaces the price it
 * corrects. What is unclear is held for the Owner with the reason. The model is not used here: the backfill
 * is history, read once, and code can show where every number came from.
 */
import type { ChatMessage } from "./export.js";

export interface ItemForReading {
  supplierItemId: number;
  ingredientId: number;
  /** The shop's unit for the item: a price per kg needs to know how many kg one unit is. */
  unit: "kg" | "l" | "pcs";
  names: string[];
  unitsPerPack: number;
}

export interface Reading {
  message: number;
  at: string;
  line: number | null;
  messageId: number | null;
  words: string;
  item: ItemForReading | null;
  statedPrice: number;
  per: "pack" | "unit" | "kg";
  unitsPerPack: number | null;
  /** RM per shop unit; null when held without an item or pack. */
  unitPrice: number | null;
  validUntil: string | null;
  status: "kept" | "held" | "superseded";
  holdReason: string | null;
  /** Index (in the returned list) of the reading this one corrects. */
  supersedes: number | null;
  /**
   * The quantity the price is only for ("5 ctn and above", "10 kotak ke atas", "5箱以上"): a tier is history,
   * never the baseline, because a smaller order costs more.
   */
  tier: string | null;
}

const CJK = /[㐀-鿿]/;
/** Lower case, CJK punctuation as spaces, a number joined to its unit ("1 kg" → "1kg", "8 inch" → "8inch"). */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/(\d),(\d{3})(?!\d)/g, "$1$2")
    .replace(/[，,。；;：:！!？?（）()【】“”"]/g, " ")
    .replace(/(\d)\s+(kg|g|gm|ml|l|liter|litre|inch|in|寸|cm)\b/g, "$1$2")
    .replace(/(\d)\s+(寸)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

function close(a: string, b: string): boolean {
  if (a === b) return true;
  // A typo in a word ("tepong" for "tepung"); never in numbers or sizes.
  if (a.length < 5 || b.length < 5 || /\d/.test(a) || /\d/.test(b) || Math.abs(a.length - b.length) > 1) return false;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length]![b.length]! <= 1;
}

interface Hit { start: number; end: number; items: ItemForReading[] }

/** Where the message names the Supplier's items (longest name wins where two overlap). */
function hits(text: string, items: ItemForReading[]): Hit[] {
  const found: { start: number; end: number; item: ItemForReading }[] = [];
  const tokens = [...text.matchAll(/[a-z0-9]+(?:\.\d+)?/g)].map((m) => ({ word: m[0], start: m.index!, end: m.index! + m[0].length }));
  for (const item of items) {
    for (const raw of item.names) {
      const name = normalise(raw);
      if (!name) continue;
      if (CJK.test(name)) {
        const pattern = new RegExp(name.split(" ").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*"), "g");
        for (const m of text.matchAll(pattern)) found.push({ start: m.index!, end: m.index! + m[0].length, item });
        continue;
      }
      const words = name.split(" ");
      for (let i = 0; i + words.length <= tokens.length; i++) {
        if (words.every((w, k) => close(tokens[i + k]!.word, w))) found.push({ start: tokens[i]!.start, end: tokens[i + words.length - 1]!.end, item });
      }
    }
  }
  found.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const out: Hit[] = [];
  for (const f of found) {
    const same = out.find((h) => h.start === f.start && h.end === f.end);
    if (same) {
      if (!same.items.includes(f.item)) same.items.push(f.item);
      continue;
    }
    if (out.some((h) => f.start < h.end && h.start < f.end)) continue;
    out.push({ start: f.start, end: f.end, items: [f.item] });
  }
  return out.sort((a, b) => a.start - b.start);
}

const SIZE = /^\d+(?:\.\d+)?(?:kg|g|ml|l)$/;
const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * One name, several sizes: "cocoa powder 1kg RM52.00, 500g RM24.50" names the 500 g size only by its size. A size
 * right after another size's price shares the name before it, when this Supplier sells that name in that size
 * ("… RM52.00, cocoa powder 500g RM24.50"); any other bare size is left as it is. Works on the reply as written,
 * so ILMU and the code reader read the same words.
 */
export function withSharedNames(text: string, items: ItemForReading[]): string {
  const sizeKey = (x: string) => x.toLowerCase().replace(/\s+/g, "").replace(/gm$/, "g");
  const sizes = new Map<string, Set<string>>();
  for (const item of items) for (const raw of item.names) {
    const words = normalise(raw).split(" ");
    if (words.length < 2 || !SIZE.test(words.at(-1)!)) continue;
    const base = words.slice(0, -1).join(" ");
    sizes.set(base, (sizes.get(base) ?? new Set()).add(sizeKey(words.at(-1)!)));
  }
  const size = String.raw`\d+(?:\.\d+)?\s*(?:kg|gm|g|ml|l)`;
  let out = text;
  for (const [base, sold] of sizes) {
    if (sold.size < 2) continue;
    const name = base.split(" ").map(escape).join(String.raw`\s+`);
    const pattern = new RegExp(
      String.raw`((${name})\s*${size}(?![a-z])(?:(?!${name})[^\n]){0,40}?rm\s?\d+(?:\.\d{1,2})?\S*\s*(?:(?:,|;|/|-|&|\+|and|dan)\s*)*)(${size})(?![a-z])`,
      "gi",
    );
    for (let pass = 0; pass < 5; pass++) {
      const next = out.replace(pattern, (whole, head: string, named: string, bare: string) => (sold.has(sizeKey(bare)) ? `${head}${named} ${bare}` : whole));
      if (next === out) break;
      out = next;
    }
  }
  return out;
}

const PRICE = /rm\s?(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)/g;
/** Words just before an amount that make it a term, not an item's price. */
const TERM_BEFORE = /(min\.?|minimum|order|above|atas|over|满|melebihi|lebih|delivery|hantar|transport|caj|运费)\s*$/;
/** Words shortly before an amount that make it an old price ("last time RM2.10", "harga lama", "之前"). */
const STALE = /(last time|previous|harga lama|old price|sebelum ini|之前|以前|原价|上次)/;
/** Words just before an amount that say it is the wrong one ("RM 18.50, not RM 19.70"). */
const NEGATED = /(bukan|not|instead of|不是)\s*$/;
const CORRECTION = /\b(silap|salah|sorry|typo|correction|should be|wrong)\b|打错|应该是|更正|搞错/;
/** A pack's count of units: "ctn 40pcs", "sekotak 12 pek", "10 per ctn", "一箱 48 个", "of 12". */
const COUNTS = [
  /(?<!min\s?|minimum\s)\b(\d{1,4})\s?(?:pek|pcs|pc|pieces|biji|blocks?|units?|pkt|packets?|个|片|粒)(?![a-z])/g,
  /(?:ctn|carton|box|kotak|sekotak|sebal|bal|一箱|一捆|一包|一盒|of)\s?(\d{1,4})(?!\d|\.\d|kg|g\b|ml|l\b|inch)/g,
  /\b(\d{1,4})\s?(?:per|se|\/)\s?(?:ctn|carton|box|kotak)/g,
];
/** A price only for a quantity and up, in the words after the amount: "if 5 ctn and above", "10 kotak ke atas", "5箱以上". */
const TIER = /(?:(?:above|over|atas|melebihi|满|买)\s?(\d{1,4})\s?(?:ctn|cartons?|box(?:es)?|kotak|pkt|bags?|beg|pcs|箱|包|件))|(?:(\d{1,4})\s?(?:ctn|cartons?|box(?:es)?|kotak|pkt|bags?|beg|pcs|箱|包|件)\s?(?:and above|& above|or more|and more|\+|ke atas|keatas|dan ke atas|dan lebih|或以上|以上|起))/;
const WEIGHT = /(\d+(?:\.\d+)?)(kg|g)\b/g;

function perOf(after: string): Reading["per"] {
  if (/^\s*(\/|per\s?|se)\s?kg\b/.test(after) || /^\s*(一公斤|每公斤)/.test(after)) return "kg";
  if (/^\s*((\/|per\s?)(pc|pcs|piece|unit|biji)\b|each\b|satu\b|sebiji|seunit|一个|每个)/.test(after)) return "unit";
  return "pack";
}

function counts(text: string): Set<number> {
  const out = new Set<number>();
  // An amount is never a count: "RM45.40 sekotak" says nothing about 40 in a pack.
  const words = text.replace(/rm\s?\d[\d.,]*/g, " ");
  for (const pattern of COUNTS) for (const m of words.matchAll(pattern)) out.add(Number(m[1]));
  return out;
}

function kgIn(text: string): number[] {
  return [...text.matchAll(WEIGHT)].map((m) => Number(m[1]) / (m[2] === "g" ? 1000 : 1));
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "sampai 31/01/2026", "till 31/12/2025", "价格到 2026年1月31日", "9月20日前有效", "harga sampai 30/11" (next one). */
export function validUntilIn(text: string, quotedOn: string): string | null {
  const t = text.toLowerCase();
  const year = Number(quotedOn.slice(0, 4));
  const withYear = (d: number, m: number, y: number | null) => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    let date = `${y ?? year}-${pad(m)}-${pad(d)}`;
    if (y === null && date < quotedOn) date = `${year + 1}-${pad(m)}-${pad(d)}`;
    return date;
  };
  let m = t.match(/(?:sampai|hingga|till|until|valid to|valid till|sah sampai|before|sebelum)\s+(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if (m) return withYear(Number(m[1]), Number(m[2]), m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : null);
  m = t.match(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/);
  if (m && /(到|前|有效|为止)/.test(t)) return withYear(Number(m[3]), Number(m[2]), m[1] ? Number(m[1]) : null);
  return null;
}

/**
 * Every price the Supplier wrote in `messages`. `you`: the shop's own name in the chat (its messages give
 * context to a reply, never a price). `items`: this Supplier's items from `supplier_items`.
 */
export function readPrices(messages: ChatMessage[], you: string, items: ItemForReading[]): Reading[] {
  const out: Reading[] = [];
  const termsByDay = new Map<string, string>();
  const latestFor = (candidates: ItemForReading[], before: string) => {
    const recent = out.filter((r) => r.item && candidates.includes(r.item) && r.status !== "held" && Date.parse(before) - Date.parse(r.at) <= 2 * 86_400_000);
    return recent.at(-1) ?? null;
  };
  messages.forEach((message, index) => {
    const text = normalise(withSharedNames(message.text, items));
    if (message.sender === you) return;
    const day = message.at.slice(0, 10);
    const until = validUntilIn(message.text, day);
    const found = hits(text, items);
    const correction = CORRECTION.test(text);
    // A reply that names no item ("Ok boss RM 205 per ctn if 5 ctn"): the item the shop's message just before named.
    let replyItems: ItemForReading[] | null = null;
    if (!found.length) {
      const previous = messages[index - 1];
      if (previous && previous.sender === you) {
        const named = hits(normalise(previous.text), items);
        if (named.length === 1) replyItems = named[0]!.items;
      }
    }
    const segments = found.length
      ? found.map((h, i) => ({ items: h.items, name: text.slice(h.start, h.end), body: text.slice(h.end, found[i + 1]?.start ?? text.length) }))
      : [{ items: replyItems ?? [], name: "", body: text }];
    let priced = false;
    for (const segment of segments) {
      for (const m of segment.body.matchAll(PRICE)) {
        const before = segment.body.slice(Math.max(0, m.index! - 20), m.index!);
        const abs = (found.length ? found[segments.indexOf(segment)]!.end : 0) + m.index!;
        if (TERM_BEFORE.test(before) || NEGATED.test(before) || STALE.test(text.slice(Math.max(0, abs - 30), abs))) continue;
        priced = true;
        const stated = Number(m[1]!.replace(/,/g, ""));
        const after = segment.body.slice(m.index! + m[0].length, m.index! + m[0].length + 16);
        const per = perOf(after);
        // Until the next amount: "RM 204 per ctn if 5 ctn and above, RM 208 below" puts the tier on the first only.
        const rest = segment.body.slice(m.index! + m[0].length);
        const tierMatch = rest.slice(0, rest.search(/rm\s?\d/) === -1 ? 60 : Math.min(60, rest.search(/rm\s?\d/))).match(TIER);
        const tier = tierMatch ? tierMatch[0].trim() : null;
        const base = { message: index, at: message.at, line: message.line, messageId: message.messageId, words: message.text.slice(0, 2000), statedPrice: stated, per, validUntil: until, supersedes: null as number | null, tier };
        const held = (reason: string, item: ItemForReading | null = null): Reading => ({ ...base, item, unitsPerPack: null, unitPrice: null, status: "held", holdReason: reason });
        if (!(stated > 0)) continue;
        // Which item: one name → that item; a name two items share → the one quoted lately in this chat.
        let item: ItemForReading | null = null;
        if (segment.items.length === 1) item = segment.items[0]!;
        else if (segment.items.length > 1) item = latestFor(segment.items, message.at)?.item ?? null;
        if (!item) {
          out.push(held(segment.items.length > 1 ? "Two of your items match these words" : "No item of yours is named here"));
          continue;
        }
        const earlier = correction || !found.length ? latestFor([item], message.at) : null;
        let unitPrice: number | null = null;
        let unitsPerPack: number | null = null;
        if (per === "unit") unitPrice = stated;
        else if (per === "kg") {
          const kg = item.unit === "kg" ? 1 : kgIn(`${segment.name} ${segment.body.slice(0, m.index!)}`)[0] ?? null;
          if (kg === null) {
            out.push(held("A price per kg, but how many kg one unit is was not said", item));
            continue;
          }
          unitPrice = stated * kg;
        } else {
          const said = counts(segment.body);
          if (item.unit === "kg") for (const kg of kgIn(segment.body.slice(0, m.index!))) said.add(kg);
          if (said.has(item.unitsPerPack) || (!said.size && earlier?.unitsPerPack === item.unitsPerPack)) unitsPerPack = item.unitsPerPack;
          else {
            out.push(held(said.size ? `The pack says ${[...said].join(" or ")}; your list says ${item.unitsPerPack} a pack` : "The pack is not stated", item));
            continue;
          }
          unitPrice = stated / unitsPerPack;
        }
        const reading: Reading = { ...base, item, unitsPerPack, unitPrice: Math.round(unitPrice * 10_000) / 10_000, status: "kept", holdReason: null };
        if (correction && earlier) {
          earlier.status = "superseded";
          reading.supersedes = out.indexOf(earlier);
          reading.validUntil ??= earlier.validUntil;
        }
        out.push(reading);
      }
    }
    // A message of terms only ("Harga sampai 31/01/2026, min order RM300"): its date applies to that day's prices.
    if (!priced && until) termsByDay.set(day, until);
  });
  for (const r of out) if (r.validUntil === null) r.validUntil = termsByDay.get(r.at.slice(0, 10)) ?? null;
  return out;
}
