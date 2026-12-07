/**
 * What words in a Supplier's message say, decided by code: which item a price names, what it is per, which
 * pack, whether a date is an arrival or a price's last day, whether SST is stated, whether a price is a tier.
 * Malay, English and Chinese, as Malaysian Suppliers write on WhatsApp.
 */

const CJK = /[㐀-鿿]/;

/** Lower case, full-width folded, CJK punctuation as spaces, a number joined to its unit ("1 kg" → "1kg", "8 inch" → "8inch"). */
export function normalise(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(\d),(\d{3})(?!\d)/g, "$1$2")
    .replace(/[，,。；;：:！!？?（）()【】“”"'‘’]/g, " ")
    .replace(/(\d)\s+(kg|g|gm|ml|l|liter|litre|inch|in|cm|寸)(?![a-z])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** A typo in a word ("tepong" for "tepung"); never in numbers or sizes, never in short words. */
function close(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || /\d/.test(a) || /\d/.test(b) || Math.abs(a.length - b.length) > 1) return false;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length]![b.length]! <= 1;
}

export interface NameHit { start: number; end: number; name: string }

/** Where `names` occur in normalised `text` (a one-letter typo allowed in long Latin words). */
export function findNames(text: string, names: string[]): NameHit[] {
  const out: NameHit[] = [];
  const tokens = [...text.matchAll(/[a-z0-9]+(?:\.\d+)?/g)].map((m) => ({ word: m[0], start: m.index!, end: m.index! + m[0].length }));
  for (const raw of names) {
    const name = normalise(raw);
    if (!name) continue;
    if (CJK.test(name)) {
      const pattern = new RegExp(name.split(" ").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*"), "g");
      for (const m of text.matchAll(pattern)) out.push({ start: m.index!, end: m.index! + m[0].length, name });
      continue;
    }
    const words = name.split(/[^a-z0-9.]+/).filter(Boolean);
    if (!words.length) continue;
    for (let i = 0; i + words.length <= tokens.length; i++) {
      if (words.every((w, k) => close(tokens[i + k]!.word, w))) out.push({ start: tokens[i]!.start, end: tokens[i + words.length - 1]!.end, name });
    }
  }
  return out.sort((a, b) => a.start - b.start || b.end - a.end);
}

/**
 * The hits of `own` in `text` that are not part of a longer name of another item ("饼干罐" inside "饼干罐 1l"
 * when the shop asked for the 500 ml jar is the other jar).
 */
export function ownHits(text: string, own: string[], others: string[][]): NameHit[] {
  const mine = findNames(text, own);
  const theirs = others.flatMap((names) => findNames(text, names.filter((n) => !own.some((o) => normalise(o) === normalise(n)))));
  return mine.filter((h) => !theirs.some((t) => t.start <= h.start && t.end >= h.end && t.end - t.start > h.end - h.start));
}

/** Other items' names that are not also this item's. */
export function otherHits(text: string, own: string[], others: string[][]): NameHit[] {
  const mine = findNames(text, own);
  return others
    .flatMap((names) => findNames(text, names.filter((n) => !own.some((o) => normalise(o) === normalise(n)))))
    .filter((t) => !mine.some((h) => h.start <= t.start && h.end >= t.end && h.end - h.start >= t.end - t.start));
}

/** Dates written with "/" or "-" ("5/12", "05-12-2026"): their digits are never a price. */
const SLASH_DATE = /\b(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?\b/g;

/** The numbers written in some words: "RM1,234.50" → 1234.5, "RM9.60/pcs" → 9.6, "8.90" → 8.9; dates left out. */
export function numbersIn(text: string): number[] {
  return (text.normalize("NFKC").replace(SLASH_DATE, " ").replace(/(\d),(\d{3})/g, "$1$2").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

/** Where in normalised `words` the amount `value` is written, or -1. */
export function amountAt(words: string, value: number): number {
  for (const m of words.replace(SLASH_DATE, (s) => " ".repeat(s.length)).matchAll(/\d+(?:\.\d+)?/g)) {
    if (Math.abs(Number(m[0]) - value) < 0.005) return m.index!;
  }
  return -1;
}

// ---- what a price is per ----

/** Right after the amount: per kg. */
const PER_KG = /^\s*(\/\s?kg|per\s?kg|sekilo|se\s?kg|a kg|一公斤|每公斤|一kg)/;
/** Right after the amount: per piece (a packet sold singly is the piece). */
const PER_UNIT = /^\s*(\/\s?(pc|pcs|piece|unit|biji|tin|jar)\b|per\s?(pc|pcs|piece|unit|biji)\b|each\b|ea\b|satu\b|sebiji|seunit|一个|每个|一片|每片|一罐|一粒|个)/;
/** Right after the amount: per packet. A packet is the unit ("可可粉 1kg RM44.50 一包"), unless the words give the packet a count ("一包50片"). */
const PER_PACKET = /^\s*(\/\s?(pkt|pek)\b|per\s?(pkt|pek|packet)\b|sepek|sebungkus|一包)/;
const PACKET_COUNT = /(?:一包|sepek|pek|pkt|packet|bungkus)\s?(?:of\s?)?(\d{1,4})(?!\d|\.\d|kg|g\b|ml|l\b)/g;
/** The counts a packet is said to hold ("一包50片" → 50). */
export const packetCounts = (segment: string) => new Set([...segment.matchAll(PACKET_COUNT)].map((m) => Number(m[1])));
/** Right after the amount: per outer pack. */
const PER_PACK = /^\s*(\/\s?(ctn|carton|box|kotak|karung|bal|bale|sack|bag|bundle|tub|case)\b|per\s?(ctn|carton|box|kotak|bal|bale|sack|bag|karung|bundle|tub|case)\b|sekotak|sebal|sekarung|sebekas|一箱|一捆|一盒|一袋|一桶|每箱)/;
/** An outer pack named near the price: the price is for the pack when no count says otherwise. */
const PACK_WORDS = ["ctn", "carton", "kotak", "sekotak", "box", "bal", "sebal", "bale", "karung", "sekarung", "sack", "bundle", "bekas", "sebekas", "tub", "case", "箱", "捆", "盒", "袋", "桶"];
/** The words of the shop's own item name: a pack word among them is the unit itself ("…jam 500 g tub"). */
const unitWordsOf = (item: string) => new Set(normalise(item).split(/[^a-z0-9㐀-鿿]+/).filter(Boolean));
/** A pack's count of units: "ctn 40pcs", "sekotak 12 pek", "10 per ctn", "一箱 48 个", "of 12", "一包 50 片". */
const COUNTS = [
  /(?<!min\s?|minimum\s)\b(\d{1,4})\s?(?:pek|pcs|pc|pieces|biji|blocks?|units?|pkt|packets?|tins?|个|片|粒|包)(?![a-z])/g,
  /(?:ctn|carton|box|kotak|sekotak|sebal|bal|bale|bundle|一箱|一捆|一包|一盒|一袋|of)\s?(\d{1,4})(?!\d|\.\d|kg|g\b|ml|l\b|inch)/g,
  /\b(\d{1,4})\s?(?:per|se|\/)\s?(?:ctn|carton|box|kotak)/g,
];
const WEIGHT = /(\d+(?:\.\d+)?)(kg|g)(?![a-z])/g;

export type Per = "unit" | "pack" | "kg" | "packet" | "unstated";

export function perAfter(after: string): Per {
  if (PER_KG.test(after)) return "kg";
  if (PER_PACK.test(after)) return "pack";
  if (PER_PACKET.test(after)) return "packet";
  if (PER_UNIT.test(after)) return "unit";
  return "unstated";
}

/** Counts of units in a pack that `clause` states (amounts never count: "RM45.40 sekotak" says nothing about 40). */
export function packCounts(clause: string): Set<number> {
  const words = clause.replace(/rm\s?\d[\d.,]*/g, " ");
  const out = new Set<number>();
  for (const pattern of COUNTS) for (const m of words.matchAll(pattern)) out.add(Number(m[1]));
  return out;
}

/**
 * The clause names an outer pack. A word in the shop's own item name is the unit, not a pack: "per tub" for
 * "Pineapple jam 500 g tub" is one tub; "satu karung" for "Plain flour 25 kg sack" is one sack.
 */
export function hasPackWord(clause: string, item = ""): boolean {
  const unit = unitWordsOf(item);
  return PACK_WORDS.some((w) => !unit.has(w) && (/[a-z]/.test(w) ? new RegExp(`\\b${w}s?\\b`).test(clause) : clause.includes(w)));
}

/** What the words right after an amount say it is per, with the item's own unit words ("per tub") as per unit. */
export function perAfterFor(after: string, item = ""): Per {
  const per = perAfter(after);
  if (per !== "pack") return per;
  const word = /^\s*(?:\/\s?|per\s?)?([a-z]+)/.exec(after)?.[1] ?? "";
  const unit = unitWordsOf(item);
  return unit.has(word) || unit.has(word.replace(/^se/, "")) ? "unit" : "pack";
}

export function kgIn(clause: string): number[] {
  return [...clause.matchAll(WEIGHT)].map((m) => Number(m[1]) / (m[2] === "g" ? 1000 : 1));
}

// ---- which price ----

/** Words before an amount that say it is not the price now. */
export const NEGATED = /(bukan|not|instead of|不是)\s*(rm)?\s*$/;
export const STALE = /(last time|previous|previously|before this|dulu|sebelum ini|harga lama|old price|之前|以前|原价|上次|旧价)/;
export const CORRECTION = /\b(silap|salah|sorry|typo|correction|should be|wrong)\b|打错|应该是|更正|搞错/;
/** Words just before an amount that make it a term, not an item's price. */
export const TERM_BEFORE = /(min\.?|minimum|order|above|atas|over|满|melebihi|lebih|delivery|hantar|transport|caj|运费)\s*(rm)?\s*$/;

/** A quantity tier: "for 40pcs and above", "5 ctn ke atas", "kalau ambil bawah 5kg", "10件以上", "if 5 ctn and above". */
export const TIER = /(and above|or more|ke atas|keatas|dan ke atas|\bbelow\b|\bunder\b|bawah|kurang dari|less than|kalau ambil|if (you )?(take|order|buy)|\bfor \d+\s?(pcs|pc|ctn|kg|units?)?\s?\+|以上|以下|不到|起订)/;

/** "5 ctn and above", "40pcs and above", "10 以上": the least quantity a conditional price is for, in its own words. */
export function tierFloor(clause: string): { quantity: number; per: "pack" | "unit" | "kg" } | null {
  const m = /(\d+(?:\.\d+)?)\s?(ctn|carton|box|kotak|bal|karung|pcs|pc|biji|kg|个|件|箱)?\s*(and above|or more|ke atas|keatas|dan ke atas|\+|以上|起)/.exec(clause);
  if (!m) return null;
  const unit = m[2] ?? "";
  return { quantity: Number(m[1]), per: /kg/.test(unit) ? "kg" : /pcs|pc|biji|个|件/.test(unit) ? "unit" : unit ? "pack" : "unit" };
}

// ---- SST ----

const SST_OUT = /(excl\.?|excluding|exclusive|exclude|tak termasuk|tidak termasuk|belum termasuk|before|\+|plus|add)\s*(sst|tax|cukai)|(sst|tax|cukai)\s*(excl|excluded|not included|extra|belum|tak termasuk|tidak termasuk)|不含税|未含税|没含税|另加税|税另计|另加sst|\+\s*sst/;
const SST_IN = /(incl\.?|including|inclusive|include|included|termasuk|dah masuk|sudah masuk|with|no|tiada|tanpa)\s*(sst|tax|cukai)|(sst|tax|cukai)\s*(incl|included|inclusive|termasuk|sudah|dah)|含税|已含税|包税|含sst|免税/;

/** Whether the message says the price includes SST, excludes it, or does not say. */
export function sstIn(text: string): "included" | "excluded" | "not_stated" {
  const t = normalise(text);
  if (SST_OUT.test(t)) return "excluded";
  if (SST_IN.test(t)) return "included";
  return "not_stated";
}

// ---- dates ----

/** Words that say when goods arrive or are delivered. */
const ARRIVAL = /hantar|send|deliver|delivery|arrive|sampai|tiba|dapat|ready|ship|lori|eta|lead time|boleh ambil|pick ?up|送|到货|可以到|能到|会到|交货|发货|送到|到$|到。/;
/** Words that say how long a price holds. */
const VALIDITY = /valid|till|until|sah|berlaku|harga (sampai|hingga|sehingga)|price (until|till|valid|good)|good (till|until)|expire|tamat|有效|价格到|价钱到|为止|截止/;

export const saysArrival = (words: string) => { const w = normalise(words); return ARRIVAL.test(w) && !VALIDITY.test(w); };
export const saysValidity = (words: string) => VALIDITY.test(normalise(words));
export const saysMinimum = (words: string) => /\bmin\b|\bmin\.|minimum|moq|at least|sekurang|paling kurang|最少|至少|起订|起码/.test(normalise(words));
export const saysDelivery = (words: string) => /deliver|delivery|hantar|penghantaran|transport|lori|shipping|postage|caj|运费|送货|运输|邮费/.test(normalise(words));
export const saysFree = (words: string) => /free|percuma|免/.test(normalise(words));
