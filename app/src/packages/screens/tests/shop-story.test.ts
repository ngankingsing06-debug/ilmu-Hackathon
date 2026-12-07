// The real shop's week end to end at the store's seam (build review round 2 nit: no shop-mode end-to-end test;
// `npm run simulate` prints the same story). From the Owner's setup to a paid-by-bank-app order and a customer's
// pickup set aside, with no model and no outside service.
import { describe, expect, it } from "vitest";
import { runShopStory } from "../shop-story.js";

describe("the real shop's week, end to end", () => {
  it("setup → priced Buy list → limits → Telegram quotes → held first reading → Yes → reminder → booked in → customer order set aside", { timeout: 180_000 }, async () => {
    const lines: string[] = [];
    const story = await runShopStory({ log: (line) => lines.push(line) });
    expect(story.receipts).toBeGreaterThan(1000);
    // Priced from the chats: only the jam tub has no price (it is on tonight's list only when its sales need it).
    expect(story.buy.lines).toBeGreaterThan(5);
    expect(story.buy.unpriced.filter((item) => item !== "SMP-Mak Teh Pineapple jam 500 g tub")).toEqual([]);
    expect(story.buy.pricedSoFar).toBeGreaterThan(0);
    expect(story.limitsConfirmed).toBeGreaterThan(10);
    // Every Supplier on the Buy list is asked (the in-memory port stands in for Telegram).
    expect(story.asked.length).toBeGreaterThan(1);
    expect(story.asked.every((a) => a.status === "sent")).toBe(true);
    // Stockvia's own reader's first reading from a Supplier is the Owner's to check.
    expect(story.held.kinds).toContain("first_price");
    expect(story.ordered.total).toBeGreaterThan(0);
    // The one who answered is not reminded; everyone else is, once.
    expect(story.chased).toBe(story.asked.length - 1);
    expect(story.payment).toMatch(/^Pay RM [\d,]+\.\d\d to .+ in your bank app \(reference PO-\d{4}\), then tap Paid\.$/);
    expect(story.customer).toMatchObject({ status: "awaiting_payment_at_pickup", setAside: true });
    expect(lines.length).toBeGreaterThan(8);
  });
});
