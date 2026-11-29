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
