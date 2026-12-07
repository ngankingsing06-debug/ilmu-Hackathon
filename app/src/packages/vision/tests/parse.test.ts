import { describe, expect, test } from "vitest";
import { parseReading } from "../index.js";

describe("reading ILMU replies (S4)", () => {
  test("a condition reply wrapped in a ```json fence is understood", () => {
    const reply =
      '```json\n{"items":[{"name":"Eggs","count_visible":30,"count_defective":2,"status":"spoiled","defects":["cracked"],"evidence":"two shells split"}],"overall":"spoiled","hidden_or_unclear":"","confidence":0.86}\n```';
    const r = parseReading("condition", reply);
    expect(r).toEqual({
      items: [{ name: "Eggs", countVisible: 30, countDefective: 2, status: "spoiled", defects: ["cracked"], evidence: "two shells split" }],
      overall: "spoiled",
      hiddenOrUnclear: "",
      confidence: 0.86,
    });
  });

  // 2026-12-07: ilmu-vision answers "None" when nothing is hidden; that must not send every photo to a person.
  test.each([
    ["None", ""],
    ["None - the entire package is visible in the photo.", ""],
    ["No hidden or unclear areas for the visible items.", ""],
    ["No other items visible in photo", ""],
    ["None, but the back of the tray is not visible", "None, but the back of the tray is not visible"],
    ["The bottom row of eggs is hidden", "The bottom row of eggs is hidden"],
  ])("hidden_or_unclear %j is kept as %j", (said, kept) => {
    const r = parseReading("condition", JSON.stringify({ items: [], overall: "fresh", hidden_or_unclear: said, confidence: 0.9 }));
    expect(r?.hiddenOrUnclear).toBe(kept);
  });

  // 2026-12-08: the model wrote every list item down, the ones not in the photo as "Not visible in photo".
  test("an item written down only to say it is not in the photo is left out", () => {
    const item = (name: string, count: number | null, label: string | null, evidence: string) =>
      ({ name, count_visible: count, count_defective: null, status: "questionable", defects: [], evidence, label_text: label });
    const r = parseReading("condition", JSON.stringify({ overall: "fresh", hidden_or_unclear: "", confidence: 0.9, items: [
      item("Plain flour", 3, "PLAIN FLOUR 12 x 1 kg", "three sealed boxes"),
      item("Cake flour", null, null, "Not visible in photo"),
      item("Loose flour", null, null, "a heap of flour, too much to count"),
    ] }));
    expect(r?.items.map((i) => i.name)).toEqual(["Plain flour", "Loose flour"]);
  });

  test("prose around the JSON object is ignored", () => {
    const r = parseReading(
      "expiry",
      'Here you go: {"product":"Whipping cream","expiry_date":"2026-12-15","date_text_seen":"EXP 15/12/2026","legible":true} Hope it helps',
    );
    expect(r).toEqual({ product: "Whipping cream", expiryDate: "2026-12-15", dateTextSeen: "EXP 15/12/2026", legible: true });
  });

  test("a date that does not exist on the calendar is rejected, so Staff type it (review B3)", () => {
    expect(parseReading("expiry", '{"product":"Cream","expiry_date":"2026-02-30","date_text_seen":"30/02","legible":true}')).toBeNull();
    expect(parseReading("expiry", '{"product":"Cream","expiry_date":"2026-13-01","date_text_seen":"","legible":true}')).toBeNull();
    expect(parseReading("expiry", '{"product":"Cream","expiry_date":"2028-02-29","date_text_seen":"","legible":true}')?.expiryDate).toBe(
      "2028-02-29",
    );
  });

  test("broken JSON is rejected, not guessed", () => {
    expect(parseReading("condition", '{"items":[{"name":"Eggs"')).toBeNull();
  });

  test("a status outside fresh/questionable/spoiled is rejected", () => {
    expect(
      parseReading("condition", '{"items":[{"name":"Eggs","status":"fine","defects":[],"evidence":""}],"overall":"fine","confidence":0.9}'),
    ).toBeNull();
  });

  test("an invoice keeps unreadable numbers as null", () => {
    const r = parseReading(
      "invoice",
      '{"supplier":"Kilang Tepung","date":"2026-12-02","lines":[{"item":"Flour 25kg","quantity":2,"unit":"bag","unit_price":null,"line_total":null}],"total":null}',
    );
    expect(r).toEqual({
      supplier: "Kilang Tepung",
      date: "2026-12-02",
      lines: [{ item: "Flour 25kg", quantity: 2, unit: "bag", unitPrice: null, lineTotal: null }],
      total: null,
    });
  });
});
