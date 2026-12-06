// Ticket real-shop/11, slice 5 (spec "Counting each sale once"; "Testing Decisions → Customer shop"): an
// online order reduces the stock Stockvia counts exactly once, by its reservation before the POS import that
// contains its ring-up and by the POS line after it. Matched by the order number in the POS note, or by the
// one receipt that holds all its lines; two possible receipts go to the Owner; an order is released to
// "counts from the online order" only after an import that covers a day past its ring-up, and a receipt that
// turns up later is linked, not counted twice. Baskets count each online order once.
import { describe, expect, it } from "vitest";
import { addDays, openBakery } from "../../day/index.js";
import { OWNER, openDb } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price,note\n";
const TIN = "8in round tin", BOARD = "8in cake board 5 pcs", BUTTER = "Butter 250 g";

/**
 * Mon 7 Dec 2026, 1:12 pm. Three managed items, 100 of each counted on Sat 5 Dec after closing; sales are
 * imported up to Sat 5 Dec. Open every day 9 am to 7 pm.
 */
async function shop() {
  let clock = new Date("2026-12-07T05:12:00Z");
  const db = await openDb();
  const o = db.as(OWNER);
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const [supplier] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Kedai Bekal', '60123456789', 3) returning id`);
  const ids: Record<string, { productId: number; stockItemId: number }> = {};
  for (const [name, price] of [[TIN, 24.9], [BOARD, 6.9], [BUTTER, 9.9]] as const) {
    ids[name] = await bakery.catalog(OWNER).addProduct({ name, category: "Baking", unit: "pcs", packSize: 1, sellingPrice: price, supplierId: supplier!.id, stockStartedOn: "2026-12-06" });
  }
  let history = "receipt_id,sold_at,product,quantity,unit_price\n";
  for (let d = "2026-10-11"; d <= "2026-12-05"; d = addDays(d, 1)) for (const name of [TIN, BOARD, BUTTER]) history += `H-${name.slice(0, 3)}-${d},${d}T12:00:00+08:00,${name},5,10.00\n`;
  await bakery.sales(OWNER).importPosCsv(history);
  for (const name of [TIN, BOARD, BUTTER]) {
    await bakery.stock(OWNER).record({ ingredientId: ids[name]!.stockItemId, quantity: 100, kind: "received", occurredAt: "2026-12-05T20:00:00+08:00", expiryDate: "2027-12-31" });
  }
  const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" } });
  const owner = store.online.owner();
  await owner.setHours([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "19:00" })));
  await owner.setZones([{ name: "PJ", from: "46000", to: "47999", fee: 8 }]);
  await owner.setSlots([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "16:00", ends: "18:00", orderBy: "14:00" })));
  const staff = store.online.staff("Farid");
  const at = (time: string) => void (clock = new Date(time));
  let n = 0;
  const cart = (items: [string, number][]) => ({ items: items.map(([name, quantity]) => ({ productId: ids[name]!.productId, quantity })), sets: [] });
  /** A pickup order handed over (and rung up) at `handover`. */
  const pickedUp = async (items: [string, number][], handover: string) => {
    n += 1;
    const placed = await store.online.front.place({ kind: "pickup", cart: cart(items), name: "Aisyah", phone: `012-345 ${6000 + n}`, device: `d${n}`, ip: `203.0.113.${n}` });
    at(handover);
    await staff.act(placed.orderNumber, "hand_over", { tender: "cash", rungUp: true });
    return placed.orderNumber;
  };
  const door = async (items: [string, number][]) => {
    n += 1;
    const placed = await store.online.front.place({
      kind: "door", cart: cart(items), name: "Mei Ling", phone: `016-222 ${1000 + n}`, device: `d${n}`, ip: `203.0.113.${n}`,
      door: { postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya", slotDate: "2026-12-07", slotStarts: "16:00" },
    });
    await staff.act(placed.orderNumber, "call_confirmed");
    await staff.act(placed.orderNumber, "start_run");
    return placed.orderNumber;
  };
  /** The POS export uploaded by the Owner: the real import, with what runs after every upload. */
  const upload = (rows: string[]) => store.setup().importPosFile(HEAD + rows.join("\n") + "\n", {}, { switchFromSample: false });
  /** What Stockvia counts for an item: the ledger less what is held for online orders. */
  const counted = async (name: string) => {
    const [row] = await o.query<{ ledger: number; held: number }>(
      `select (select coalesce(sum(m.quantity), 0) from stock_movements m where m.ingredient_id = p.stock_item_id) as ledger,
              coalesce((select r.held from online_reserved($2::timestamptz) r where r.product_id = p.id), 0) as held
       from products p where p.name = $1`,
      [name, clock.toISOString()],
    );
    return { ledger: Number(row!.ledger), held: Number(row!.held), counted: Number(row!.ledger) - Number(row!.held) };
  };
  const link = async (order: string) => (await o.query<{ receipt: string | null; how: string | null; unmatched: boolean }>(
    `select r.pos_receipt_id as receipt, o.matched_how as how, o.unmatched_at is not null as unmatched
     from online_orders o left join sales_receipts r on r.id = o.pos_receipt_id where o.order_number = $1`, [order]))[0]!;
  const checks = async () => (await store.online.owner().home("en")).count;
  return { db, o, bakery, store, staff, at, pickedUp, door, upload, counted, link, checks, ids };
}

describe("an online order is counted once in stock", () => {
  it("by its reservation before the POS import, by the POS line after it: matched by the order number in the note", async () => {
    const s = await shop();
    const order = await s.pickedUp([[TIN, 2]], "2026-12-07T07:02:00Z"); // handed over 3:02 pm
    // Before the import: nothing in the ledger yet, 2 held.
    expect(await s.counted(TIN)).toEqual({ ledger: 100, held: 2, counted: 98 });
    // The evening's POS export: the order's ring-up with its number in the note, and a walk-in sale of 3.
    s.at("2026-12-07T13:00:00Z");
    await s.upload([
      `R-501,2026-12-07T15:02:00+08:00,${TIN},2,24.90,Online ${order} pickup`,
      `R-502,2026-12-07T16:10:00+08:00,${TIN},3,24.90,`,
    ]);
    // After it: the POS line is in the ledger and the hold is released. Still reduced by 2, once.
    expect(await s.link(order)).toEqual({ receipt: "R-501", how: "note", unmatched: false });
    expect(await s.counted(TIN)).toEqual({ ledger: 95, held: 0, counted: 95 });
    expect(await s.checks()).toEqual([]);
    // The same export again changes nothing.
    await s.upload([`R-501,2026-12-07T15:02:00+08:00,${TIN},2,24.90,Online ${order} pickup`]);
    expect(await s.counted(TIN)).toEqual({ ledger: 95, held: 0, counted: 95 });
  });

  it("the note must name this order exactly: SV-104 is not SV-1041", async () => {
    const s = await shop();
    const order = await s.pickedUp([[TIN, 1], [BOARD, 1]], "2026-12-07T07:02:00Z");
    expect(order).toBe("SV-1041");
    s.at("2026-12-07T13:00:00Z");
    await s.upload([`R-600,2026-12-07T10:00:00+08:00,${BUTTER},1,9.90,SV-104 and SV-10411`]);
    expect(await s.link(order)).toEqual({ receipt: null, how: null, unmatched: false });
    expect((await s.counted(TIN)).held).toBe(1);
  });

  it("the Buy list starts from stock less what is held for online orders", async () => {
    const s = await shop();
    const tinOrder = async () => (await s.bakery.planning(OWNER).reorder({ today: "2026-12-07", now: "2026-12-07T13:12:00+08:00" })).orders.flatMap((x) => x.lines).find((l) => l.ingredient === TIN)!.quantity;
    // 10 days × 5 = 50 needed from Tue; 100 on the shelf less Sun's and Mon's forecast (10) = 90: nothing to buy.
    await s.o.query(`update stock_movements set quantity = 40 where ingredient_id = $1`, [s.ids[TIN]!.stockItemId]);
    const before = Number(await tinOrder()); // 50 − (40 − 10) = 20
    expect(before).toBe(20);
    await s.store.online.front.place({ kind: "pickup", cart: { items: [{ productId: s.ids[TIN]!.productId, quantity: 4 }], sets: [] }, name: "Aisyah", phone: "012-345 6789", device: "d", ip: "i" });
    expect(Number(await tinOrder())).toBe(24); // the 4 held are not on the shelf to sell
  });
});

describe("matching without a note", () => {
  it("the one receipt of the ring-up day that holds all the order's lines is its receipt, even with extra items", async () => {
    const s = await shop();
    const order = await s.pickedUp([[TIN, 1], [BOARD, 1]], "2026-12-07T07:02:00Z");
    s.at("2026-12-07T13:00:00Z");
    await s.upload([
      // The customer added butter and a second tin at the counter.
      `R-701,2026-12-07T15:03:00+08:00,${TIN},2,24.90,`,
      `R-701,2026-12-07T15:03:00+08:00,${BOARD},1,6.90,`,
      `R-701,2026-12-07T15:03:00+08:00,${BUTTER},2,9.90,`,
      // Other receipts that day hold only part of the order.
      `R-702,2026-12-07T11:00:00+08:00,${TIN},1,24.90,`,
      `R-703,2026-12-07T12:00:00+08:00,${BOARD},3,6.90,`,
    ]);
    expect(await s.link(order)).toEqual({ receipt: "R-701", how: "lines", unmatched: false });
    expect(await s.counted(TIN)).toEqual({ ledger: 97, held: 0, counted: 97 });
    expect(await s.counted(BOARD)).toEqual({ ledger: 96, held: 0, counted: 96 });

    // Baskets: the online order is mined once as its own basket; only its lines come off the receipt, the
    // rest of the receipt (the second tin, the butter) stays a normal receipt.
    const baskets = (await s.bakery.insights(OWNER).baskets({ asOf: "2026-12-08" })).filter((b) => b.date === "2026-12-07");
    expect(baskets.map((b) => [b.id, [...b.products].sort()]).sort()).toEqual([
      ["R-701", [TIN, BUTTER].sort()],
      ["R-702", [TIN]],
      ["R-703", [BOARD]],
      [order, [TIN, BOARD].sort()],
    ].sort());
  });

  it("a receipt with fewer of an item than the order is not its receipt", async () => {
    const s = await shop();
    const order = await s.pickedUp([[TIN, 2]], "2026-12-07T07:02:00Z");
    s.at("2026-12-07T13:00:00Z");
    await s.upload([
      `R-711,2026-12-07T11:00:00+08:00,${TIN},1,24.90,`, // one tin: a walk-in, not the order of two
      `R-712,2026-12-07T15:02:00+08:00,${TIN},2,24.90,`,
    ]);
    expect(await s.link(order)).toEqual({ receipt: "R-712", how: "lines", unmatched: false });
    expect(await s.checks()).toEqual([]);
  });

  it("two receipts could be it: nothing is guessed, the Owner gets one line with the candidates and picks", async () => {
    const s = await shop();
    const order = await s.pickedUp([[BUTTER, 1]], "2026-12-07T07:02:00Z");
    s.at("2026-12-07T13:00:00Z");
    await s.upload([
      `R-801,2026-12-07T15:02:00+08:00,${BUTTER},1,9.90,`,
      `R-802,2026-12-07T15:40:00+08:00,${BUTTER},2,9.90,`,
      `R-802,2026-12-07T15:40:00+08:00,${TIN},1,24.90,`,
      `R-803,2026-12-07T16:00:00+08:00,${TIN},1,24.90,`,
    ]);
    expect(await s.link(order)).toEqual({ receipt: null, how: null, unmatched: false });
    const [check] = await s.checks();
    expect(check).toMatchObject({ orderNumber: order, kind: "choose", rungUpOn: "2026-12-07" });
    expect(check!.candidates.map((c) => [c.posReceipt, c.lines])).toEqual([["R-801", 1], ["R-802", 2]]);
    // A receipt that cannot be the order's is refused; the Owner's pick is linked and the hold released.
    const [other] = await s.o.query<{ id: number }>(`select id from sales_receipts where pos_receipt_id = 'R-803'`);
    await expect(s.store.online.owner().pickReceipt(order, Number(other!.id))).rejects.toThrow("That receipt cannot be this order's");
    await s.store.online.owner().pickReceipt(order, check!.candidates[0]!.receiptId);
    expect(await s.link(order)).toEqual({ receipt: "R-801", how: "owner", unmatched: false });
    expect(await s.counted(BUTTER)).toEqual({ ledger: 97, held: 0, counted: 97 });
    expect(await s.checks()).toEqual([]);
  });
});

describe("an order the POS export does not have", () => {
  it("is released only after an import that covers a day past its ring-up; a receipt that turns up later is linked, not counted twice", async () => {
    const s = await shop();
    const order = await s.pickedUp([[TIN, 1]], "2026-12-07T07:02:00Z");
    // Monday's export without it (Staff forgot the ring-up): Monday is covered, a day past it is not yet.
    s.at("2026-12-07T13:00:00Z");
    await s.upload([`R-901,2026-12-07T10:00:00+08:00,${BOARD},1,6.90,`]);
    expect(await s.link(order)).toEqual({ receipt: null, how: null, unmatched: false });
    expect(await s.checks()).toEqual([]);
    expect(await s.counted(TIN)).toEqual({ ledger: 100, held: 1, counted: 99 });

    // Tuesday's export: sales now reach a day past the ring-up, still no receipt. One line for the Owner.
    s.at("2026-12-08T13:00:00Z");
    await s.upload([`R-902,2026-12-08T10:00:00+08:00,${BOARD},1,6.90,`]);
    expect(await s.link(order)).toEqual({ receipt: null, how: null, unmatched: true });
    expect(await s.checks()).toEqual([{ orderNumber: order, kind: "not_in_pos", rungUpOn: "2026-12-07", salesTo: "2026-12-08", candidates: [] }]);
    // It counts from the online order: the hold stays, so stock is still reduced by 1, once.
    expect(await s.counted(TIN)).toEqual({ ledger: 100, held: 1, counted: 99 });
    const held = await s.o.query<{ reason: string }>(`select reason from agent_events where kind = 'held' and reason like $1`, [`${order} was not in the POS export%`]);
    expect(held).toEqual([{ reason: `${order} was not in the POS export to 2026-12-08; it now counts from the online order` }]);
    // Opening the page again does not release or log it a second time.
    await s.checks();
    expect((await s.o.query(`select 1 from agent_events where kind = 'held' and reason like $1`, [`${order} was not in the POS export%`]))).toHaveLength(1);

    // Wednesday: the receipt turns up after all (rung up late, with the number in the note). It is linked,
    // the hold is released, and the tin is still counted once.
    s.at("2026-12-09T13:00:00Z");
    await s.upload([`R-950,2026-12-07T18:55:00+08:00,${TIN},1,24.90,${order}`]);
    expect(await s.link(order)).toEqual({ receipt: "R-950", how: "note", unmatched: true });
    expect(await s.counted(TIN)).toEqual({ ledger: 99, held: 0, counted: 99 });
    expect(await s.checks()).toEqual([{ orderNumber: order, kind: "linked_late", rungUpOn: "2026-12-07", salesTo: "2026-12-08", candidates: [] }]);
    await s.store.online.owner().okCount(order);
    expect(await s.checks()).toEqual([]);
    // In the baskets it is one sale: the online order, and nothing left of the late receipt.
    const baskets = (await s.bakery.insights(OWNER).baskets({ asOf: "2026-12-10" })).filter((b) => b.date === "2026-12-07").map((b) => b.id).sort();
    expect(baskets).toEqual(["R-901", order].sort());
  });

  it("'Not home' expects no POS line, and a door order is looked for only once it is rung up on return", async () => {
    const s = await shop();
    const gone = await s.door([[TIN, 1]]);
    const paid = await s.door([[BOARD, 2]]);
    s.at("2026-12-07T09:00:00Z");
    await s.staff.act(gone, "not_home");
    await s.staff.act(paid, "paid", { tender: "duitnow_at_door" });
    // The driver has not rung it up yet. Exports for Monday and Tuesday arrive.
    s.at("2026-12-08T13:00:00Z");
    await s.upload([`R-1001,2026-12-07T10:00:00+08:00,${BUTTER},1,9.90,`, `R-1002,2026-12-08T10:00:00+08:00,${BUTTER},1,9.90,`]);
    expect(await s.checks()).toEqual([]); // nothing is expected in the POS for either yet
    expect(await s.link(paid)).toEqual({ receipt: null, how: null, unmatched: false });
    expect(await s.counted(TIN)).toEqual({ ledger: 100, held: 0, counted: 100 }); // back on the shelf
    expect(await s.counted(BOARD)).toEqual({ ledger: 100, held: 2, counted: 98 }); // delivered, not in the POS yet
    // Rung up on return (late, Tuesday evening); Wednesday's export has it with the number in the note.
    await s.staff.act(paid, "ring_up");
    s.at("2026-12-09T13:00:00Z");
    await s.upload([`R-1003,2026-12-08T21:05:00+08:00,${BOARD},2,6.90,${paid} delivery`, `R-1004,2026-12-09T10:00:00+08:00,${BUTTER},1,9.90,`]);
    expect(await s.link(paid)).toEqual({ receipt: "R-1003", how: "note", unmatched: false });
    expect(await s.counted(BOARD)).toEqual({ ledger: 98, held: 0, counted: 98 });
    // The not-home order never asks for a receipt, however far the exports reach.
    expect(await s.link(gone)).toEqual({ receipt: null, how: null, unmatched: false });
    expect(await s.checks()).toEqual([]);
  });

  it("an import that was matched and then undone puts the order back in the count", async () => {
    const s = await shop();
    const order = await s.pickedUp([[TIN, 2]], "2026-12-07T07:02:00Z");
    s.at("2026-12-07T13:00:00Z");
    const imported = await s.upload([`R-501,2026-12-07T15:02:00+08:00,${TIN},2,24.90,${order}`]);
    expect(await s.counted(TIN)).toEqual({ ledger: 98, held: 0, counted: 98 });
    await s.store.setup().undoImport(imported.importId!);
    await s.checks(); // the Owner opens the home page
    expect(await s.link(order)).toEqual({ receipt: null, how: null, unmatched: false });
    expect(await s.counted(TIN)).toEqual({ ledger: 100, held: 2, counted: 98 });
  });
});
