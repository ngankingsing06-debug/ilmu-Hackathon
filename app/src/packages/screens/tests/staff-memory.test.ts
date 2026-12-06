// Staff memory in Postgres (ticket real-shop/14): every field comes back as saved; Staff read and write
// only the shop's documents and their own, the Owner reads all and writes none (ADR-0006); two people
// writing the same document at once is a conflict, except when only the time spent on a Delivery differs.
import { describe, expect, it } from "vitest";
import { openDb, OWNER, type Actor } from "../../db/index.js";
import { loadStaffMemory, readStaffMemory, type DeliveryMemory } from "../staff-memory.js";

const TODAY = "2026-12-07";
const AINA: Actor = { role: "staff", name: "Aina" };
const HAFIZ: Actor = { role: "staff", name: "Hafiz" };
const load = (db: Awaited<ReturnType<typeof openDb>>, name: string) => loadStaffMemory(db, name, { today: TODAY, deliveryKeys: ["kilang-tepung"] });

const delivery = (): DeliveryMemory => ({
  deliveryId: 4,
  day: TODAY,
  startedAt: 1_000,
  closedAt: null,
  activeMs: 0,
  lastAt: 1_000,
  invoice: { photoRef: null, skipped: true, unreadable: null, unmatched: [] },
  origin: new Map([[11, { from: "order" as const }]]),
  arrived: new Map([[11, 9]]),
  goodsPhotos: [],
  returnMethods: { 11: "driver" },
  textSeen: new Map(),
});

describe("Staff memory in the database", () => {
  it("comes back as saved, and the Owner reads the shop's part", async () => {
    const db = await openDb();
    const first = await load(db, "Aina");
    first.memory.thrown.set(`Aina|${TODAY}`, [{ ingredient: "Flour", expiryDate: "2026-12-09", reason: "Dropped" }]);
    first.memory.wasteOperations.set("a".repeat(32), { fingerprint: '["Aina","Flour",2]', result: Promise.resolve() });
    first.memory.shelfCheck = { items: [{ product: "Flour 1 kg", planned: 12, actual: 10 }], changes: [{ product: "Flour 1 kg", planned: 12, actual: 10, reason: "Damaged", by: "Aina" }] };
    first.memory.shortOf.set(TODAY, ["Butter"]);
    first.deliveries.set("kilang-tepung", delivery());
    await first.save();

    const again = await load(db, "Aina");
    expect(again.memory.thrown.get(`Aina|${TODAY}`)).toEqual([{ ingredient: "Flour", expiryDate: "2026-12-09", reason: "Dropped" }]);
    expect(again.memory.wasteOperations.get("a".repeat(32))?.fingerprint).toBe('["Aina","Flour",2]');
    expect(again.memory.shelfCheck).toEqual(first.memory.shelfCheck);
    expect(again.memory.shortOf.get(TODAY)).toEqual(["Butter"]);
    expect(again.deliveries.get("kilang-tepung")).toEqual(delivery());

    // Another person sees the shop's part (the Delivery, the shelf check), not Aina's own.
    const hafiz = await load(db, "Hafiz");
    expect(hafiz.deliveries.get("kilang-tepung")?.arrived.get(11)).toBe(9);
    expect(hafiz.memory.shelfCheck).toEqual(first.memory.shelfCheck);
    expect(hafiz.memory.thrown.size).toBe(0);
    expect(hafiz.memory.wasteOperations.size).toBe(0);

    const owner = await readStaffMemory(db, TODAY);
    expect(owner.deliveries.get("kilang-tepung")).toEqual(delivery());
    expect(owner.shelfCheck?.changes).toEqual([{ product: "Flour 1 kg", planned: 12, actual: 10, reason: "Damaged", by: "Aina" }]);
    // Yesterday's lots thrown away are not today's.
    expect((await loadStaffMemory(db, "Aina", { today: "2026-12-08", deliveryKeys: [] })).memory.thrown.size).toBe(0);
    await db.close();
  });

  it("Staff read and write only the shop's documents and their own; the Owner only reads", async () => {
    const db = await openDb();
    const aina = await load(db, "Aina");
    aina.memory.thrown.set(`Aina|${TODAY}`, [{ ingredient: "Flour", expiryDate: "2026-12-09", reason: "Dropped" }]);
    aina.deliveries.set("kilang-tepung", delivery());
    await aina.save();

    // Hafiz sees no row of Aina's, and cannot write one in her name or change hers.
    expect(await db.as(HAFIZ).query(`select key from staff_memory where staff_name = 'Aina'`)).toEqual([]);
    await expect(db.as(HAFIZ).query(`insert into staff_memory (staff_name, key, doc, version, updated_by) values ('Aina', 'own', '{}', 1, 'Hafiz')`)).rejects.toThrow(/row-level security/);
    expect(await db.as(HAFIZ).query(`update staff_memory set doc = '{}' where staff_name = 'Aina' returning key`)).toEqual([]);
    // Nor sign a shop document with someone else's name.
    await expect(db.as(HAFIZ).query(`update staff_memory set updated_by = 'Aina' where staff_name = ''`)).rejects.toThrow(/row-level security/);
    // Nobody deletes.
    await expect(db.as(AINA).query(`delete from staff_memory`)).rejects.toThrow(/permission denied/);

    // The Owner reads every document and writes none.
    expect((await db.as(OWNER).query<{ key: string }>(`select key from staff_memory order by key`)).map((r) => r.key)).toEqual(["delivery:kilang-tepung", "own"]);
    await expect(db.as(OWNER).query(`update staff_memory set doc = '{}'`)).rejects.toThrow(/permission denied/);
    await expect(db.as(OWNER).query(`insert into staff_memory (staff_name, key, doc, version, updated_by) values ('', 'day:2026-12-07', '{}', 1, 'Owner')`)).rejects.toThrow(/permission denied/);
    await db.close();
  });

  it("refuses the later of two different shelf checks at once, but two people looking at one Delivery is fine", async () => {
    const db = await openDb();
    const start = await load(db, "Aina");
    start.deliveries.set("kilang-tepung", delivery());
    await start.save();

    const aina = await load(db, "Aina");
    const hafiz = await load(db, "Hafiz");
    aina.memory.shelfCheck = { items: [{ product: "Flour 1 kg", planned: 12, actual: 10 }], changes: [] };
    hafiz.memory.shelfCheck = { items: [{ product: "Flour 1 kg", planned: 12, actual: 11 }], changes: [] };
    await aina.save();
    await expect(hafiz.save()).rejects.toThrow(/changed this at the same time/);

    // Both opened the Delivery: only the time spent on it differs. Neither is refused; the first time stays.
    const one = await load(db, "Aina");
    const two = await load(db, "Hafiz");
    Object.assign(one.deliveries.get("kilang-tepung")!, { activeMs: 5_000, lastAt: 6_000 });
    Object.assign(two.deliveries.get("kilang-tepung")!, { activeMs: 7_000, lastAt: 8_000 });
    await one.save();
    await two.save();
    expect((await readStaffMemory(db, TODAY)).deliveries.get("kilang-tepung")?.activeMs).toBe(5_000);

    // A real change against a stale read still is a conflict.
    const three = await load(db, "Hafiz");
    const four = await load(db, "Aina");
    three.deliveries.get("kilang-tepung")!.arrived.set(11, 8);
    four.deliveries.get("kilang-tepung")!.arrived.set(11, 7);
    await three.save();
    await expect(four.save()).rejects.toThrow(/changed this at the same time/);
    await db.close();
  });
});
