import { describe, expect, test } from "vitest";

// ADR-0003: the agent prepares, a human presses send.
describe("the agent package prepares messages and never sends them", () => {
  test("exports no function whose name starts with 'send'", async () => {
    const names = Object.keys(await import("../index.js"));
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => name.toLowerCase().startsWith("send"))).toEqual([]);
  });

  test("exports exactly the preparing functions (each returns text and a wa.me link, nothing more)", async () => {
    const names = Object.keys(await import("../index.js"));
    expect(names.sort()).toEqual([
      "chaseMessage", "combinedOrderMessage", "counterOfferMessage", "counterOffersMessage", "misreadMessage", "negotiationMessage", "orderCancelMessage", "orderMessage", "priceConfirmationMessage", "quoteRequestMessage", "returnMessage", "whatsappLink",
    ]);
  });
});
