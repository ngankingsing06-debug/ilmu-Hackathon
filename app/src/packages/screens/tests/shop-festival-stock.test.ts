// Ticket real-shop/16 at the store seam: the Buy list shows the festivals coming up; "CNY: what to stock"
// lists every stocked item with its plain line; opening the season buy orders exactly those quantities
// (the drafts the agent's quote round reads), and the choice survives a restart.
import { describe, expect, test } from "vitest";
import { addDays, openBakery } from "../../day/index.js";
import { openDb, OWNER } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
/** Saturday 5 Dec 2026, 9 pm in Malaysia: the Owner's evening. */
const EVENING = () => new Date("2026-12-05T21:00:00+08:00");
const inCny2026 = (d: string) => d >= "2026-01-06" && d <= "2026-02-16";

async function cnyShop() {
  const db = await openDb();
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const owner = db.as(OWNER);
  const [supplier] = await owner.query<{ id: number }>(`insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ('Kedai Bekal', '60123456789', 24, 3) returning id`);
  const add = async (name: string, category: string, pack: number, cost: number, shelf: number | null) => {
    const p = await bakery.catalog(OWNER).addProduct({ name, category, unit: "pcs", packSize: pack, sellingPrice: cost * 1.4, supplierId: supplier!.id, stockStartedOn: "2026-12-05" });
    await owner.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, $3, '2026-11-01')`, [supplier!.id, p.stockItemId, cost]);
    if (shelf !== null) await owner.query(`update ingredients set usual_shelf_days = $1 where id = $2`, [shelf, p.stockItemId]);
  };
  await add("Butter 250g", "Butter", 40, 9.48, 60);
  await add("Tart mould", "Tools", 12, 4.74, null);
  await add("CNY cookie jar", "Festive packaging", 1, 1.93, null);
  await add("Plain flour 1kg", "Flour", 10, 2.4, 365);
  const units: [string, (d: string) => number][] = [
    ["Butter 250g", (d) => (inCny2026(d) ? 27 : 10)],
    ["Tart mould", (d) => (inCny2026(d) ? 10 : 2)],
    ["CNY cookie jar", (d) => (inCny2026(d) ? 4 : 0)],
    ["Plain flour 1kg", () => 5],
  ];
  let csv = HEAD;
  for (let d = "2024-12-01"; d <= "2026-12-04"; d = addDays(d, 1)) units.forEach(([p, u], i) => { if (u(d) > 0) csv += `R${i}-${d},${d}T12:00:00+08:00,${p},${u(d)},10.00\n`; });
  await bakery.sales(OWNER).importPosCsv(csv);
  return { db, bakery, open: () => openShopStore({ db, now: EVENING }) };
}

const lines = (buy: { orders: { lines: { ingredient: string; quantity: number }[] }[] }) => Object.fromEntries(buy.orders.flatMap((o) => o.lines).map((l) => [l.ingredient, Number(l.quantity)]));

describe("CNY: what to stock, and the season buy it feeds", () => {
  test("the Buy list names the festivals coming up; the list explains every item; the season buy orders the same", async () => {
    const s = await cnyShop();
    const owner = (await s.open()).owner();
    const usual = await owner.whatToBuy();
    expect(usual.festivals!.map((f) => [f.festival, f.key, f.inHistory, f.open])).toEqual([["Christmas", "christmas", true, false], ["CNY", "cny", true, false]]);

    const cny = (await owner.festivalStock("CNY"))!;
    expect([cny.festival, cny.window, cny.inHistory, cny.open]).toEqual(["CNY", { from: "2026-12-26", to: "2027-02-05" }, true, false]);
    expect(cny.items.map((i) => [i.product, i.raised])).toEqual([["Butter 250g", true], ["Tart mould", true], ["CNY cookie jar", true], ["Plain flour 1kg", false]]);
    for (const i of cny.items) expect(i.text).toMatch(/^Last CNY|^Sells only for CNY|^Too few sales/);
    expect(cny.items[0]!.phrases[0]).toEqual({ key: "Last {festival} it sold {uplift}× its normal weeks.", values: { festival: "CNY", uplift: "2.7" } });

    const season = await owner.setSeasonBuy("CNY");
    const ordered = lines(season);
    for (const i of cny.items.filter((x) => x.raised)) expect(ordered[i.product], i.product).toBe(i.orderUnits);
    // Flour is not raised: the same line as without the season buy.
    expect(ordered["Plain flour 1kg"]).toBe(lines(usual)["Plain flour 1kg"]);
    expect(season.festivals!.find((f) => f.key === "cny")!.open).toBe(true);
    expect((await owner.festivalStock("cny"))!.open).toBe(true);

    // After a restart the season buy is still open, and the drafts (what the agent's quote round asks for) keep the festival's quantities.
    const again = (await s.open()).owner();
    expect(lines(await again.whatToBuy())).toEqual(ordered);
  }, 120_000);

  test("a festival not coming up has no list; a bad name is refused; the season buy refuses an unknown season", async () => {
    const s = await cnyShop();
    const owner = (await s.open()).owner();
    expect(await owner.festivalStock("Raya")).toBeNull();
    await expect(owner.festivalStock(5)).rejects.toThrow(/Pick a festival/);
    await expect(owner.setSeasonBuy("Raya")).rejects.toThrow(/no season to buy for/);
  }, 120_000);
});
