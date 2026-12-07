/**
 * Product labels (UI polish 2026-12-07): brand on its own small line, then "Full cream milk powder · 500 g".
 * Single-line places use "Awan Putih Full cream milk powder (500 g)".
 *
 * The shop's data keeps one name ("Awan Putih Full cream milk powder 500 g"), so the parts are read back from it:
 * - size: the trailing amount and unit ("500 g", "1 kg", "500 g tub", "per kg"), written as number, space, unit;
 * - brand: the run of capitalised words before the sentence-case product name ("Awan Putih" | "Full cream…").
 *   When that run looks one word too long ("Mawar Hong" | "Kong flour"), a shorter brand that other products
 *   share wins ("Mawar" | "Hong Kong flour").
 * A name that does not fit is shown whole, never cut wrongly.
 */
export type ProductName = { brand: string; product: string; size: string };

const UNIT = "kg|g|mg|ml|l|m|cm|pcs|pc|sheets";
const SIZE = new RegExp(`\\s+(per\\s+kg|\\d+-inch|\\d+(?:[.,]\\d+)?(?:\\s*[x×]\\s*\\d+)?\\s*(?:${UNIT})(?:\\s+(?:tub|jar|sack|block|pack|bottle|tin|box))?)$`, "i");
const capital = (word: string) => /^\p{Lu}/u.test(word);

/** "500G" → "500 g", "1 L" stays "1 L" (a lowercase l reads as the digit 1). */
function tidySize(size: string): string {
  return size.replace(/^(\d+(?:[.,]\d+)?(?:\s*[x×]\s*\d+)?)\s*([a-z]+)/i, (_, n: string, unit: string) =>
    `${n} ${unit.toLowerCase() === "l" ? "L" : unit.toLowerCase()}`).replace(/^per\s+kg$/i, "per kg");
}

function sizeOf(name: string): { rest: string; size: string } {
  const m = SIZE.exec(name);
  return m ? { rest: name.slice(0, m.index), size: tidySize(m[1]!) } : { rest: name, size: "" };
}

/** The capitalised words before the product name, or "" when the name has no such run. */
function brandGuess(rest: string): string {
  const words = rest.split(/\s+/);
  let run = 0;
  while (run < words.length && capital(words[run]!)) run++;
  // The last capitalised word starts the product ("Full" in "Awan Putih Full cream"); need a brand left over.
  return run >= 2 ? words.slice(0, run - 1).join(" ") : "";
}

/** Splits every name in a list, using the brands the list shares to settle unclear cases. */
export function productNames(names: string[], brands: Record<string, string> = {}): Map<string, ProductName> {
  const parts = names.map((name) => ({ name, ...sizeOf(name) }));
  const guesses = parts.map(({ name, rest }) => brands[name] || brandGuess(rest));
  const count = new Map<string, number>();
  for (const g of guesses) if (g) count.set(g, (count.get(g) ?? 0) + 1);
  const result = new Map<string, ProductName>();
  parts.forEach(({ name, rest, size }, i) => {
    let brand = guesses[i]!;
    if (!brands[name] && brand && count.get(brand) === 1) {
      const words = brand.split(" ");
      for (let n = words.length - 1; n >= 1; n--) {
        const shorter = words.slice(0, n).join(" ");
        if (count.has(shorter)) { brand = shorter; break; }
      }
    }
    const product = brand && rest.startsWith(`${brand} `) ? rest.slice(brand.length + 1) : rest;
    result.set(name, product ? { brand: product === rest ? "" : brand, product, size } : { brand: "", product: name, size: "" });
  });
  return result;
}

/** One line, for dropdowns and messages: "Awan Putih Full cream milk powder (500 g)". */
export function productOneLine({ brand, product, size }: ProductName): string {
  return `${brand ? `${brand} ` : ""}${product}${size ? ` (${size})` : ""}`;
}
