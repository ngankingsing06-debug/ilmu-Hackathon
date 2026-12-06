// The Owner's memory in Postgres (ticket real-shop/01): every kind comes back as it was saved, with
// Maps (number and string keys) and Sets intact, so the screens read it exactly as the demo's process memory.
import { describe, expect, it } from "vitest";
import { openDb, STAFF } from "../../db/index.js";
import { loadOwnerMemory, newOwnerMemory } from "../owner-memory.js";

describe("the Owner's memory in the database", () => {
  it("comes back as saved, field by field", async () => {
    const db = await openDb();
    const { memory, save } = await loadOwnerMemory(db);
    expect(memory).toEqual(newOwnerMemory());

    memory.planSuggested = new Map([["Flour 1 kg", 12]]);
    memory.planEdited = true;
    memory.planVersion = 3;
    memory.retailPlan = [{ productId: 7, product: "Flour 1 kg", planned: 14, reason: "Busy Saturday." }];
    memory.buyStockVersion = "42";
    memory.buyVersion = 3;
    memory.buySuggested = new Map([[101, 25]]);
    memory.buyExtras = { unassigned: [], short: [] };
    memory.texts = new Map([["order:5", "Hi, 2 bags please"]]);
    memory.off = new Set(["return:2"]);
    memory.skipped = new Set(["order:6"]);
    memory.sent = new Set(["order:5"]);
    memory.posFormat = { columns: { receipt_id: "Bill No" }, dates: "dmy" };
    memory.posAttempts = [{ at: "2026-12-05T13:00:00.000Z", source: "csv", error: "That file is empty" }];
    memory.quoteRequests = new Map([[9, ["Kilang Tepung"]]]);
    memory.useQuotes = true;
    memory.quoteBase = [1, 2];
    memory.language = "zh";
    await save();

    const again = await loadOwnerMemory(db);
    expect(again.memory).toEqual(memory);
    expect(again.memory.buySuggested.get(101)).toBe(25);
    expect(again.memory.sent.has("order:5")).toBe(true);
    await db.close();
  });

  it("is the Owner's only: Staff can neither read nor write it", async () => {
    const db = await openDb();
    await (await loadOwnerMemory(db)).save();
    const { memory, save } = await loadOwnerMemory(db);
    memory.language = "ms";
    await save();
    await expect(db.as(STAFF).query(`select doc from owner_memory`)).rejects.toThrow(/permission denied/);
    await expect(db.as(STAFF).query(`update owner_memory set doc = '{}'`)).rejects.toThrow(/permission denied/);
    await db.close();
  });
});
