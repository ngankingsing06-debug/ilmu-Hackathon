import { describe, expect, test } from "vitest";
import { OWNER, STAFF } from "../../db/index.js";
import { smallBakery } from "./helpers.js";

/** 120 eggs delivered on 2 Dec 08:00, 4 rejected. The Supplier's return window is 24 hours. */
async function bakeryWithRejectedEggs() {
  const b = await smallBakery();
  await b.receive({ ingredient: "Eggs", quantity: 120, rejected: 4, at: "2026-12-02T08:00:00+08:00" });
  const [draft] = await b.bakery.returns(OWNER).list();
  return { ...b, returnId: draft!.id };
}

describe("Returns (S1)", () => {
  test("inside the return window the Owner can request the Return", async () => {
    const { bakery, returnId } = await bakeryWithRejectedEggs();
    const returns = bakery.returns(OWNER);
    const stock = bakery.stock(OWNER);
    expect(await stock.onHand()).toEqual({ Eggs: 116 });
    expect((await returns.suggested({ at: "2026-12-02T15:00:00+08:00" })).map((r) => r.id)).toEqual([returnId]);

    await returns.request(returnId, { at: "2026-12-02T15:00:00+08:00", remedy: "credit" });
    const [r] = await returns.list();
    expect([r!.status, r!.remedy]).toEqual(["requested", "credit"]);
    await expect(returns.request(returnId, { at: "2026-12-02T15:00:00+08:00" })).rejects.toThrow(/already requested/);
    await returns.updateStatus(returnId, "credited");
    expect(await stock.onHand()).toEqual({ Eggs: 116 });
  });

  test("after the return window a Return is no longer suggested and cannot be requested", async () => {
    const { bakery, returnId } = await bakeryWithRejectedEggs();
    const returns = bakery.returns(OWNER);
    const dayAfter = "2026-12-03T09:00:00+08:00"; // 25 hours after delivery
    expect(await returns.suggested({ at: dayAfter })).toEqual([]);
    // Said in the bakery's own time: 08:00 on 2 Dec + 24 hours (review B13).
    await expect(returns.request(returnId, { at: dayAfter })).rejects.toThrow("The return window for this Delivery closed at 2026-12-03 08:00");
  });

  test("the agent prepares no claim the Supplier would refuse: none after the window, none twice (review B14)", async () => {
    const { bakery, returnId } = await bakeryWithRejectedEggs();
    const agent = bakery.agent(OWNER);
    await expect(agent.returnMessage(returnId, { at: "2026-12-03T09:00:00+08:00" })).rejects.toThrow(/closed at 2026-12-03 08:00/);
    expect((await agent.returnMessage(returnId, { at: "2026-12-02T15:00:00+08:00" })).text).toContain("Quantity: 4 pcs");
    await bakery.returns(OWNER).request(returnId, { at: "2026-12-02T15:00:00+08:00" });
    await expect(agent.returnMessage(returnId, { at: "2026-12-02T15:05:00+08:00" })).rejects.toThrow(/already requested/);
  });

  test("a Return moves requested → replied → credited, and nowhere after that", async () => {
    const { bakery, returnId } = await bakeryWithRejectedEggs();
    const returns = bakery.returns(OWNER);
    await expect(returns.updateStatus(returnId, "replaced")).rejects.toThrow(/draft/); // not requested yet
    await returns.request(returnId, { at: "2026-12-02T15:00:00+08:00" });
    await returns.updateStatus(returnId, "replied");
    await returns.updateStatus(returnId, "credited");
    expect((await returns.list())[0]!.status).toBe("credited");
    await expect(returns.updateStatus(returnId, "refused")).rejects.toThrow(/credited/);
  });

  test("Staff can neither request nor update a Return, even straight in the database", async () => {
    const { bakery, db, returnId } = await bakeryWithRejectedEggs();
    await expect(bakery.returns(STAFF).request(returnId, { at: "2026-12-02T15:00:00+08:00" })).rejects.toThrow(/Only the Owner/);
    await expect(bakery.returns(STAFF).updateStatus(returnId, "refused")).rejects.toThrow(/Only the Owner/);
    await expect(db.as(STAFF).query(`update supplier_returns set status = 'requested'`)).rejects.toThrow(/permission denied/);
  });
});

describe("Waste (S1)", () => {
  async function bakeryWithCream() {
    const b = await smallBakery();
    await b.receive({ ingredient: "Cream", quantity: 5, at: "2026-12-01T08:00:00+08:00", expiry: "2026-12-05" });
    await b.db.as(OWNER).query(
      `insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 12.50, '2026-11-25')`,
      [b.supplierId, b.ingredientId.Cream],
    );
    return b;
  }

  test("ingredients that went bad in the shop are Waste: stock falls and no Return is created", async () => {
    const { bakery, ingredientId } = await bakeryWithCream();
    await bakery.stock(STAFF).waste({ ingredientId: ingredientId.Cream!, quantity: 2, at: "2026-12-03T21:00:00+08:00", reason: "left out overnight" });
    expect(await bakery.stock(OWNER).onHand()).toEqual({ Cream: 3 });
    expect(await bakery.returns(OWNER).list()).toEqual([]);
  });

  test("the Owner sees what was wasted and what it cost", async () => {
    const { bakery, ingredientId } = await bakeryWithCream();
    await bakery.stock(STAFF).waste({ ingredientId: ingredientId.Cream!, quantity: 2, at: "2026-12-03T21:00:00+08:00", reason: "left out overnight" });
    // 2 l × RM 12.50 = RM 25.00
    expect(await bakery.stock(OWNER).wasteReport({ from: "2026-12-01", to: "2026-12-07" })).toEqual([
      { ingredient: "Cream", quantity: 2, value: 25, reasons: ["left out overnight"] },
    ]);
  });

  test("more than what is on hand cannot be wasted", async () => {
    const { bakery, ingredientId } = await bakeryWithCream();
    const tooMuch = { ingredientId: ingredientId.Cream!, quantity: 6, at: "2026-12-03T21:00:00+08:00", reason: "spilled" };
    await expect(bakery.stock(OWNER).waste(tooMuch)).rejects.toThrow(/only 5/);
    // Staff are told no, but not how much is on hand: before/after numbers would give a Recipe away (review B12).
    const staff = bakery.stock(STAFF).waste(tooMuch);
    await expect(staff).rejects.toThrow(/more than is on hand/);
    await expect(bakery.stock(STAFF).waste(tooMuch)).rejects.not.toThrow(/5/);
  });
});
