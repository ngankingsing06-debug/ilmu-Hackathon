/**
 * "Right product?" (UI polish 2026-12-07): the label the AI read on a package, against the Delivery line it should be.
 * - match: every word of the line's name (brand, product) is on the label, and the size, when both show one, agrees;
 * - wrong: the label is the same kind of product but another brand, product or size ("Kristal Caster sugar 1 kg"
 *   where the order says "Manis Jaya Caster sugar 1 kg");
 * - other: the label shares no product word with the line (it is not this line at all);
 * - unreadable: no label could be read, so a person looks.
 * Packaging and weighing words ("tub", "per", "weighed") never decide: suppliers and labels write them differently.
 */
export type LabelVerdict = "match" | "wrong" | "other" | "unreadable";

const IGNORED = new Set(["weighed", "per", "tub", "jar", "sack", "block", "pack", "packet", "bottle", "box", "tin", "can", "bag", "carton", "x", "net", "wt", "weight", "berat", "bersih",
  // A unit on its own ("per kg") is how it is sold, not which product it is.
  "kg", "g", "gm", "mg", "l", "ml", "ltr", "pc", "pcs", "unit"]);
const UNIT = /^(\d+(?:\.\d+)?)(kg|g|gm|gram|grams|mg|l|ltr|litre|liter|ml|cl|m|cm|pc|pcs|inch|sheet|sheets)$/;
const BASE: Record<string, [string, number]> = {
  kg: ["g", 1000], g: ["g", 1], gm: ["g", 1], gram: ["g", 1], grams: ["g", 1], mg: ["g", 0.001],
  l: ["ml", 1000], ltr: ["ml", 1000], litre: ["ml", 1000], liter: ["ml", 1000], ml: ["ml", 1], cl: ["ml", 10],
  m: ["cm", 100], cm: ["cm", 1], pc: ["pc", 1], pcs: ["pc", 1], inch: ["inch", 1], sheet: ["sheet", 1], sheets: ["sheet", 1],
};

function singular(word: string): string {
  if (word.length <= 3 || /\d/.test(word)) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** Words, with "1 kg", "1KG" and "1-kg" all as "1kg". */
function tokens(text: string): string[] {
  return text.toLowerCase()
    .replace(/(\d)\s*-?\s*(kg|gm|grams?|mg|ml|ltr|litre|liter|cl|cm|pcs?|inch|sheets?|g|l|m)\b/g, "$1$2")
    .replace(/[^a-z0-9.]+/g, " ").split(" ").filter((w) => w && w !== ".").map(singular);
}

/** "1kg" → "1000g", so 1 kg and 1000 g agree. */
function size(token: string): string | null {
  const m = UNIT.exec(token);
  if (!m) return null;
  const [unit, factor] = BASE[m[2]!]!;
  return `${Math.round(Number(m[1]) * factor * 1000) / 1000}${unit}`;
}

function parts(text: string) {
  // The sample shop marks its names "SMP-" (screens hide it); it is never on a real label.
  const all = tokens(text.replace(/^\s*SMP-/i, ""));
  return {
    sizes: new Set(all.map(size).filter((s): s is string => s !== null)),
    words: all.filter((w) => size(w) === null && !IGNORED.has(w) && !/^\d+(\.\d+)?$/.test(w)),
  };
}

/** One letter added, dropped or changed: the model's reading slips ("BMINTANG" for "BINTANG") in longer words only. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}
const onLabelNear = (word: string, label: string[]) => label.some((w) => near(word, w));

export function labelCheck(lineName: string, labelText: string | null): LabelVerdict {
  if (labelText === null || !labelText.trim()) return "unreadable";
  // "SMP-" is only in our own names: a label reading it was copied from the list, not read off a package (2026-12-07, a blurred photo).
  if (/^\s*SMP-/i.test(labelText)) return "unreadable";
  const line = parts(lineName);
  const label = parts(labelText);
  const shared = line.words.filter((w) => onLabelNear(w, label.words));
  if (shared.length === 0) return "other";
  const sizeDiffers = line.sizes.size > 0 && label.sizes.size > 0 && ![...line.sizes].some((s) => label.sizes.has(s));
  return shared.length === line.words.length && !sizeDiffers ? "match" : "wrong";
}

/**
 * The line a label most likely stood in for: the one sharing the most product words with it (at least half of the
 * line's words), for a package no line's name matched ("Kristal Caster sugar" when the order says "Manis Jaya
 * Caster sugar"). Undefined when no line is close.
 */
export function closestLine<T extends { name: string }>(labelText: string, lines: T[]): T | undefined {
  const onLabel = parts(labelText).words;
  let best: { line: T; score: number } | undefined;
  for (const line of lines) {
    const own = parts(line.name).words;
    const score = own.filter((w) => onLabelNear(w, onLabel)).length;
    if (score > 0 && score * 2 >= own.length && (!best || score > best.score)) best = { line, score };
  }
  return best?.line;
}

/** "12 x 1 kg", "24×500g" on a case: how many packs it holds (null: not a case). */
export function packsPerCase(label: string | null | undefined): number | null {
  const m = /\b(\d{1,3})\s*[x×]\s*\d/i.exec(label ?? "");
  return m && Number(m[1]) > 1 ? Number(m[1]) : null;
}
