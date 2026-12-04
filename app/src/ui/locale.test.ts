// Guard: every string the Quotes step and the AI Purchasing Assistant's screens show is in the
// dictionary in Simplified Chinese and Bahasa Melayu, so a new English-only string fails here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { explain, isTranslated, translate } from "./locale";

const ROOT = join(import.meta.dirname, "..");
const FILES = [
  "ui/owner/quotes-compare.tsx",
  "ui/owner/negotiation-view.tsx",
  "ui/owner/reply-reader.tsx",
  "ui/owner/needs-you.tsx",
  "ui/owner/held-order-ask.tsx",
  "ui/owner/buy-form.tsx",
  "ui/owner/evening-steps.tsx",
  "ui/owner/messages-flow.tsx",
  "app/owner/quotes/page.tsx",
  "app/owner/quotes/[negotiation]/page.tsx",
  "app/owner/quotes/[negotiation]/reply/page.tsx",
  "app/owner/needs-you/page.tsx",
  "ui/owner/limits-panel.tsx",
  "ui/owner/quote-entry.tsx",
  "app/owner/quotes/limits/page.tsx",
  "app/owner/quotes/add/[item]/page.tsx",
];

/** The English texts a file passes to t(…) / translate(locale, …), its TITLES map and PageHeader props. */
export function shownStrings(source: string): string[] {
  const found = new Set<string>();
  const literal = /"([^"]*)"/g;
  for (const call of source.matchAll(/\bt\(\s*|\btranslate\(locale,\s*/g)) {
    let depth = 0;
    let end = call.index! + call[0].length;
    for (; end < source.length; end++) {
      const c = source[end]!;
      if (c === '"') { end = source.indexOf('"', end + 1); continue; }
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) { if (depth === 0) break; depth--; }
      else if (c === "," && depth === 0) break;
    }
    const arg = source.slice(call.index! + call[0].length, end);
    for (const m of arg.matchAll(literal)) {
      if (/[!=]==\s*$/.test(arg.slice(0, m.index))) continue;
      found.add(m[1]!);
    }
  }
  const titles = /const TITLES[^{]*\{([\s\S]*?)\};/.exec(source);
  if (titles) for (const m of titles[1]!.matchAll(/:\s*"([^"]+)"/g)) found.add(m[1]!);
  for (const m of source.matchAll(/\b(?:title|subtitle)="([^"]+)"/g)) found.add(m[1]!);
  for (const m of source.matchAll(/const steps = \[([^\]]+)\]/g)) for (const s of m[1]!.matchAll(literal)) found.add(s[1]!);
  return [...found].filter((s) => /[A-Za-z]/.test(s));
}

describe("the Quotes screens' strings are translated", () => {
  it("finds the strings a screen shows", () => {
    expect(shownStrings(`t("Room to negotiate.") + t(a === "reply" ? "reply" : "price list", { x: "y" })`)).toEqual(["Room to negotiate.", "reply", "price list"]);
  });

  it.each(FILES)("%s", (file) => {
    const missing = shownStrings(readFileSync(join(ROOT, file), "utf8")).filter((s) => !isTranslated(s));
    expect(missing).toEqual([]);
  });

  it("keeps the placeholders of each translation", () => {
    for (const file of FILES) {
      for (const s of shownStrings(readFileSync(join(ROOT, file), "utf8")).filter(isTranslated)) {
        const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        expect([file, s, names(translate("zh", s))]).toEqual([file, s, names(s)]);
        expect([file, s, names(translate("ms", s))]).toEqual([file, s, names(s)]);
      }
    }
  });
});

describe("a retail shop's replenishment reasons are explained in zh and ms (review r4 nit)", () => {
  it.each([
    "Ran out early on 3 of the last 4 Tuesdays: the usual 48 on the shelf goes up 20% to 58.",
    "Demand 72 is above the usual 48 on the shelf, but it ran out early on only 2 of the last 4 Tuesdays: kept at 48.",
    "Demand 40 is below the usual 48 on the shelf: lowered to 40.",
  ])("%s", (sentence) => {
    for (const locale of ["zh", "ms"] as const) {
      const out = explain(locale, sentence);
      expect(out).not.toBe(sentence);
      expect(out).toContain("48");
    }
  });
});

describe("whole-order answers handed to the Owner are explained in zh and ms (review r4, B3)", () => {
  it.each([
    "RM 314.80 is not less than the order's RM 314.80",
    "RM 30.00 is 90% less than the order: check the reply",
    "RM 305.00 is over your limit of RM 300.00 for one order",
    "No answer from Penang Baking Supply is waiting for you",
  ])("%s", (reason) => {
    for (const locale of ["zh", "ms"] as const) expect(explain(locale, reason)).not.toBe(reason);
  });
});
