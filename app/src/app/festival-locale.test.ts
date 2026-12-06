// Ticket real-shop/16: every line template festival stock explains an item with is in the dictionary, in
// Simplified Chinese and Bahasa Melayu with the same placeholders (the screen translates the phrases).
import { describe, expect, it } from "vitest";
import { FESTIVAL_PHRASES } from "../packages/screens/index";
import { isTranslated, translate } from "../ui/locale";

const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("festival stock's lines are translated", () => {
  it.each([...FESTIVAL_PHRASES])("%s", (phrase) => {
    expect(isTranslated(phrase)).toBe(true);
    for (const locale of ["zh", "ms"] as const) {
      const text = translate(locale, phrase);
      expect(text).not.toBe(phrase);
      expect(names(text)).toEqual(names(phrase));
    }
  });
});
