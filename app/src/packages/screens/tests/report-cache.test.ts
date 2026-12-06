// The Owner's reports are cached per database snapshot (screens/lib/report-cache, merged from the Stockvia UI
// branch): a POS import and its Undo change what Reports say on the next read, and the shop's decimal
// quantities are not rounded to whole packs on the way.
import { describe, expect, test } from "vitest";
import { openDb } from "../../db/index.js";
import { openShopStore } from "../shop.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
const CSV = `${HEAD}R1,2026-12-06T10:00:00+08:00,SMP-Glaze,1.5,6.00\nR2,2026-12-06T11:00:00+08:00,SMP-Glaze,2.25,6.00\n`;

describe("the report cache in the shop store", () => {
  test("an import shows at once, decimals kept, and Undo takes it back out", async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: () => new Date("2026-12-06T21:00:00+08:00") });
    const reports = () => store.owner().workspace.reports(7);
    expect((await reports()).daily).toEqual([]);
    // A second read with nothing changed is served from the same snapshot and says the same.
    expect((await reports()).daily).toEqual([]);

    const { token } = await store.setup().makeLink("POS computer");
    await store.upload.send(token, CSV);
    expect((await reports()).daily).toEqual([{ date: "2026-12-06", units: 3.75, revenue: 22.5, receipts: 2 }]);
    expect((await store.owner().workspace.overview()).bestSellers).toEqual([{ product: "SMP-Glaze", units: 3.75 }]);

    const [listed] = await store.setup().imports();
    await store.setup().undoImport(listed!.id);
    expect((await reports()).daily).toEqual([]);
  });
});
