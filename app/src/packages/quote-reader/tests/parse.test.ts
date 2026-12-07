// Seam S4 (reading a model's reply): what ILMU answered for a Supplier's WhatsApp reply becomes a
// quote only where every number is backed by words that are really in the message.
import { describe, expect, test } from "vitest";
import { parseQuoteReading } from "../index.js";

const PENANG = "Hi boss 👍 butter 250g we can do RM9.60/pcs for 12. Free delivery if order above RM100. Can send Tuesday morning. Price valid until 5/12.";
const today = "2026-11-30";

const answer = (fields: Record<string, unknown>) => JSON.stringify(fields);

describe("a Supplier's reply read into a quote", () => {
  test("each number keeps the words it came from; what the message does not say is listed as missing", () => {
    const reading = parseQuoteReading(
      answer({
        unitPrice: { value: 9.6, evidence: "RM9.60/pcs" },
        quantity: { value: 12, evidence: "for 12" },
        deliveryFee: { value: null, evidence: null },
        freeDeliveryFrom: { value: 100, evidence: "Free delivery if order above RM100" },
        minimumQuantity: { value: null, evidence: null },
        arrivesOn: { value: "2026-12-01", evidence: "Can send Tuesday morning" },
        validUntil: { value: "2026-12-05", evidence: "valid until 5/12" },
      }),
      { text: PENANG, today },
    );
    expect(reading).toEqual({
      unitPrice: 9.6,
      quantity: 12,
      deliveryFee: null,
      freeDeliveryFrom: 100,
      minimumQuantity: null,
      arrivesOn: "2026-12-01",
      validUntil: "2026-12-05",
      evidence: {
        unitPrice: "RM9.60/pcs",
        quantity: "for 12",
        freeDeliveryFrom: "Free delivery if order above RM100",
        arrivesOn: "Can send Tuesday morning",
        validUntil: "valid until 5/12",
      },
      missing: ["deliveryFee", "minimumQuantity"],
      stated: { price: 9.6, per: "unit", unitsPerPack: null },
    });
  });

  test("a number whose words are not in the message is dropped, not trusted", () => {
    const reading = parseQuoteReading(
      answer({ unitPrice: { value: 8.5, evidence: "RM8.50 per pcs" }, arrivesOn: { value: "2026-12-01", evidence: "can SEND tuesday MORNING" } }),
      { text: PENANG, today },
    );
    expect(reading?.unitPrice).toBeNull();
    expect(reading?.missing).toContain("unitPrice");
    // Case and spacing do not matter when finding the words.
    expect(reading?.arrivesOn).toBe("2026-12-01");
  });

  test("the words must hold the number itself: RM 13.70 'from' the words 'RM9.60/pcs' is dropped", () => {
    const reading = parseQuoteReading(
      answer({
        unitPrice: { value: 13.7, evidence: "RM9.60/pcs" },
        freeDeliveryFrom: { value: 100, evidence: "above RM100" },
        deliveryFee: { value: 0, evidence: "Free delivery" },
        quantity: { value: 12, evidence: "for 12" },
      }),
      { text: PENANG, today },
    );
    expect(reading).toMatchObject({ unitPrice: null, freeDeliveryFrom: 100, deliveryFee: 0, quantity: 12 });
    // A fee of RM 5 cannot come from the word "free".
    expect(parseQuoteReading(answer({ deliveryFee: { value: 5, evidence: "Free delivery" } }), { text: PENANG, today })?.deliveryFee).toBeNull();
  });

  test("dates must match their words: 'Tuesday' is the next Tuesday, '5/12' is 5 Dec, and a date's digits are never a price", () => {
    const read = (fields: Record<string, unknown>) => parseQuoteReading(answer(fields), { text: PENANG, today });
    // Today is Monday 30 Nov: "Tuesday" is 1 Dec, not 8 Dec; "5/12" is day/month.
    expect(read({ arrivesOn: { value: "2026-12-08", evidence: "Can send Tuesday" } })?.arrivesOn).toBeNull();
    expect(read({ arrivesOn: { value: "2026-12-01", evidence: "Can send Tuesday" } })?.arrivesOn).toBe("2026-12-01");
    expect(read({ validUntil: { value: "2026-12-15", evidence: "valid until 5/12" } })?.validUntil).toBeNull();
    expect(read({ validUntil: { value: "2026-12-05", evidence: "valid until 5/12" } })?.validUntil).toBe("2026-12-05");
    expect(read({ unitPrice: { value: 12, evidence: "valid until 5/12" } })?.unitPrice).toBeNull();
    // A price written without "RM" ("8.90", "17.30") is a price, not day 8 of month 90 (ticket real-shop/06).
    const bare = "Butter 8.90 last. Choc 17.30 ok.";
    expect(parseQuoteReading(answer({ unitPrice: { value: 8.9, evidence: "Butter 8.90" } }), { text: bare, today })?.unitPrice).toBe(8.9);
    expect(parseQuoteReading(answer({ unitPrice: { value: 17.3, evidence: "Choc 17.30" } }), { text: bare, today })?.unitPrice).toBe(17.3);
    expect(parseQuoteReading(answer({ unitPrice: { value: 30, evidence: "Choc 17.30" } }), { text: bare, today })?.unitPrice).toBeNull();
    // Malay weekdays and month names are read too; words with no date in them hold no date.
    const malay = parseQuoteReading(answer({ arrivesOn: { value: "2026-12-01", evidence: "hantar Selasa" }, validUntil: { value: "2026-12-05", evidence: "harga sampai 5 Dec" } }),
      { text: "Boleh hantar Selasa, harga sampai 5 Dec", today });
    expect([malay?.arrivesOn, malay?.validUntil]).toEqual(["2026-12-01", "2026-12-05"]);
    expect(parseQuoteReading(answer({ arrivesOn: { value: "2026-12-01", evidence: "send soon" } }), { text: "Can send soon", today })?.arrivesOn).toBeNull();
  });

  test("impossible values are dropped: a negative price, a date that does not exist, a date in the past or months away", () => {
    const reading = parseQuoteReading(
      answer({
        unitPrice: { value: -9.6, evidence: "RM9.60/pcs" },
        arrivesOn: { value: "2026-02-30", evidence: "Tuesday" },
        validUntil: { value: "2026-11-01", evidence: "5/12" },
        quantity: { value: 12, evidence: "12" },
      }),
      { text: PENANG, today },
    );
    expect(reading).toMatchObject({ unitPrice: null, arrivesOn: null, validUntil: null, quantity: 12 });
    expect(reading?.missing).toEqual(expect.arrayContaining(["unitPrice", "arrivesOn", "validUntil"]));

    const far = parseQuoteReading(answer({ arrivesOn: { value: "2027-06-01", evidence: "Tuesday" } }), { text: PENANG, today });
    expect(far?.arrivesOn).toBeNull();
  });

  test("an answer that is not a JSON object is no reading at all", () => {
    expect(parseQuoteReading("Sure! The price is RM9.60.", { text: PENANG, today })).toBeNull();
    expect(parseQuoteReading("[1, 2]", { text: PENANG, today })).toBeNull();
  });
});
