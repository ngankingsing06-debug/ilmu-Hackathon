// Staff memory and receiving progress in the real shop (ticket real-shop/14): a Vercel function instance
// comes and goes, so what Staff did (a Delivery half received, a lot thrown away) is kept in Postgres
// and is there after a restart, on any instance.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { openShopStore, type ShopStore } from "../shop.js";

const dirs: string[] = [];
const open: ShopStore[] = [];
afterEach(async () => {
  for (const s of open.splice(0)) await s.close().catch(() => undefined);
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const NOW = () => new Date("2026-12-07T02:00:00Z"); // 10:00 on Mon 7 Dec in Kuala Lumpur
const TODAY = "2026-12-07";
const FLOUR = { key: "kilang-tepung-po-12", supplier: "Kilang Tepung", items: [{ ingredient: "Flour", ordered: 10 }], samples: { invoice: [], goods: [], labels: {} } };

/** A shop with one Supplier and one item, on disk, as the setup import would leave it. */
async function shopDir() {
  const dir = mkdtempSync(path.join(tmpdir(), "stockvia-staff-"));
  dirs.push(dir);
  const db = await openDb({ dataDir: dir });
  await db.as(OWNER).query(`insert into suppliers (name, whatsapp, is_contract, return_window_hours) values ('Kilang Tepung', '60123456789', false, 24)`);
  await db.as(OWNER).query(`insert into ingredients (name, unit, pack_size) values ('Flour', 'pcs', 1)`);
  await db.close();
  return dir;
}
const shopOn = async (dir: string, now = NOW) => {
  const store = await openShopStore({ env: { STOCKVIA_DATA_DIR: dir }, now, expectedDeliveries: [FLOUR] });
  open.push(store);
  return store;
};
const restart = async (store: ShopStore, dir: string, now = NOW) => {
  await store.close();
  open.splice(open.indexOf(store), 1);
  return shopOn(dir, now);
};

describe("Staff work in the real shop survives a restart", () => {
  it("a Delivery half received goes on where it stopped, for any Staff member", async () => {
    const dir = await shopDir();
    const first = await shopOn(dir);
    const started = await first.staff("Aina").receiving.skipInvoice(FLOUR.key);
    const lineId = started.lines[0]!.id;
    await first.staff("Aina").receiving.chooseArrived(FLOUR.key, lineId, 9);

    const again = await restart(first, dir);
    expect(await again.staff("Hafiz").receiving.today()).toEqual([expect.objectContaining({ key: FLOUR.key, state: "in_progress" })]);
    const delivery = await again.staff("Hafiz").receiving.open(FLOUR.key);
    expect(delivery.invoice.skipped).toBe(true);
    expect(delivery.lines).toEqual([expect.objectContaining({ id: lineId, ingredient: "Flour", arrived: 9 })]);
  });

  it("a lot thrown away is still listed for the person who threw it, and the same tap is not recorded twice", async () => {
    const dir = await shopDir();
    const first = await shopOn(dir);
    const aina = () => first.staff("Aina").receiving;
    const lineId = (await aina().skipInvoice(FLOUR.key)).lines[0]!.id;
    await aina().chooseArrived(FLOUR.key, lineId, 10);
    await aina().decide(FLOUR.key, lineId, 0);
    await aina().setExpiry(FLOUR.key, lineId, "2026-12-09");
    await aina().close(FLOUR.key, {});
    const tap = { operationId: "a".repeat(32), ingredient: "Flour", quantity: 2, reason: "Dropped", expiryDate: "2026-12-09" };
    await first.staff("Aina").throwAway(tap);

    const again = await restart(first, dir);
    expect((await again.staff("Aina").home()).thrownToday).toEqual([{ ingredient: "Flour", expiryDate: "2026-12-09", reason: "Dropped" }]);
    expect((await again.staff("Hafiz").home()).thrownToday).toEqual([]);
    // The same tap again (a retried beacon) is the one already recorded; changed details are refused.
    await again.staff("Aina").throwAway(tap);
    await expect(again.staff("Aina").throwAway({ ...tap, quantity: 3 })).rejects.toThrow("already submitted with different details");
    expect(await again.staff("Aina").receiving.today()).toEqual([expect.objectContaining({ state: "done" })]);
    // The Owner's day counts the closed Delivery after the restart.
    expect((await again.owner().today()).checks).toMatchObject({ deliveries: 1, items: 1 });
    expect(again.today).toBe(TODAY);

    // Tomorrow, the Owner's day starts with no Delivery checked, and Aina's list of lots is empty.
    const tomorrow = await restart(again, dir, () => new Date("2026-12-08T02:00:00Z"));
    expect((await tomorrow.owner().today()).checks).toMatchObject({ deliveries: 0, items: 0 });
    expect((await tomorrow.staff("Aina").home()).thrownToday).toEqual([]);
  });
});
