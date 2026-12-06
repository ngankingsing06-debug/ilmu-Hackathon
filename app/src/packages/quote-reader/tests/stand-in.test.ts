// Without ILMU_API_KEY the real shop reads no reply by model: the stand-in says so plainly and the
// Owner types the prices (ADR-0012). It never claims to know "the demo replies".
import { expect, test } from "vitest";
import { standInQuoteReader } from "../mock.js";

const CONTEXT = { supplier: "Supplier B", item: "Butter 250 g", unit: "pcs", quantity: 24, today: "2026-12-04" };

test("the stand-in reader leaves every reply to the Owner and says why", async () => {
  const reader = standInQuoteReader();
  expect(await reader.read("Butter RM9.20", CONTEXT)).toEqual({ ok: false, reason: "Reading replies is not connected (ILMU): type the prices from this reply yourself" });
  expect(await reader.readScreenshot("data:image/png;base64,AAAA", CONTEXT)).toEqual({ ok: false, reason: "Reading replies is not connected (ILMU): type the prices from this screenshot yourself" });
});
