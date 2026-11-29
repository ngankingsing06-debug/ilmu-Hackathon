import { describe, expect, test } from "vitest";
import { OWNER, STAFF } from "../../db/index.js";
import { smallBakery } from "./helpers.js";

const LABEL = { product: "Whipping cream 1L", expiry_date: "2026-12-05", date_text_seen: "EXP 05/12/2026", legible: true };
const GLARE = { product: "", expiry_date: null, date_text_seen: "", legible: false };

describe("expiry dates and the use-first list (S1)", () => {
  test("a legible label fills in the expiry date of the line", async () => {
    const { bakery, supplierId, ingredientId } = await smallBakery({ "label.jpg": LABEL });
    const r = bakery.receiving(STAFF);
    const deliveryId = await r.start({ supplierId, receivedAt: "2026-12-02T08:00:00+08:00" });
    const lineId = await r.addLine(deliveryId, { ingredientId: ingredientId.Cream!, deliveredQuantity: 2 });

    expect(await r.readExpiry(lineId, { ref: "label.jpg" })).toEqual({ legible: true, expiryDate: "2026-12-05", expiredOnArrival: false });
    expect((await r.get(deliveryId)).lines[0]!.expiryDate).toBe("2026-12-05");
  });

  test("an illegible label leaves the date for Staff to type", async () => {
    const { bakery, supplierId, ingredientId } = await smallBakery({ "glare.jpg": GLARE });
    const r = bakery.receiving(STAFF);
    const deliveryId = await r.start({ supplierId, receivedAt: "2026-12-02T08:00:00+08:00" });
    const lineId = await r.addLine(deliveryId, { ingredientId: ingredientId.Cream!, deliveredQuantity: 2 });

    expect(await r.readExpiry(lineId, { ref: "glare.jpg" })).toEqual({ legible: false, expiryDate: null, expiredOnArrival: false });
    expect((await r.get(deliveryId)).lines[0]!.expiryDate).toBeNull();
    await r.setExpiry(lineId, "2026-12-06");
    expect((await r.get(deliveryId)).lines[0]!.expiryDate).toBe("2026-12-06");
  });

  test("the use-first list shows what expires soon, soonest first", async () => {
    const { bakery, receive } = await smallBakery();
    await receive({ ingredient: "Cream", quantity: 3, at: "2026-12-01T08:00:00+08:00", expiry: "2026-12-20" });
    await receive({ ingredient: "Cream", quantity: 2, at: "2026-12-02T08:00:00+08:00", expiry: "2026-12-05" });
    await receive({ ingredient: "Strawberries", quantity: 1, at: "2026-12-02T08:00:00+08:00", expiry: "2026-12-04" });
    await receive({ ingredient: "Eggs", quantity: 60, at: "2026-12-02T08:00:00+08:00" }); // no expiry label

    const list = await bakery.stock(OWNER).useFirst({ today: "2026-12-03", withinDays: 3 });
    expect(list.map((l) => [l.ingredient, l.remaining, l.expiryDate, l.daysLeft])).toEqual([
      ["Strawberries", 1, "2026-12-04", 1],
      ["Cream", 2, "2026-12-05", 2],
    ]);
  });

  test("usable stock on a date leaves out lots that will have expired by then", async () => {
    const { bakery, receive } = await smallBakery();
    await receive({ ingredient: "Cream", quantity: 3, at: "2026-12-01T08:00:00+08:00", expiry: "2026-12-20" });
    await receive({ ingredient: "Cream", quantity: 2, at: "2026-12-02T08:00:00+08:00", expiry: "2026-12-05" });

    const stock = bakery.stock(OWNER);
    expect(await stock.usableOn("2026-12-05")).toEqual({ Cream: 5 }); // the expiry day itself is still usable
    expect(await stock.usableOn("2026-12-06")).toEqual({ Cream: 3 }); // the 2 l lot is gone
  });

  test("what is used comes off the lot that expires first", async () => {
    const { bakery, receive, ingredientId } = await smallBakery();
    await receive({ ingredient: "Cream", quantity: 3, at: "2026-12-01T08:00:00+08:00", expiry: "2026-12-20" });
    await receive({ ingredient: "Cream", quantity: 2, at: "2026-12-02T08:00:00+08:00", expiry: "2026-12-05" });
    const stock = bakery.stock(OWNER);
    await stock.record({ ingredientId: ingredientId.Cream!, quantity: -1.5, kind: "consumed", occurredAt: "2026-12-02T10:00:00+08:00" });

    // 1.5 l used from the lot expiring 5 Dec: 0.5 l of it is left, the 3 l lot is untouched
    expect(await stock.usableOn("2026-12-06")).toEqual({ Cream: 3 });
    expect(await stock.usableOn("2026-12-04")).toEqual({ Cream: 3.5 });
    const list = await stock.useFirst({ today: "2026-12-03", withinDays: 3 });
    expect(list.map((l) => [l.ingredient, l.remaining])).toEqual([["Cream", 0.5]]);
  });
});
