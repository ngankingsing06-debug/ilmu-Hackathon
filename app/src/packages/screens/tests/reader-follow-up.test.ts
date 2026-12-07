// Stockvia's own reader in the negotiation (no ILMU key; build review round 2, important 1 and 5): it reads the
// arrival day ("hantar Rabu", "星期三送到", "7/12"), reads the Supplier's answer to a counter-offer when the pack
// size sits in the item's name, and reads a later message on a held quote: when it gives what was missing, the
// hold is lifted by itself. At the shop store's seam; the Supplier writes on Telegram.
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { openDb, OWNER } from "../../db/index.js";
import { openShopStore } from "../shop.js";

/** Fri 4 Dec 2026, 9:02 in Malaysia. */
const START = new Date("2026-12-04T01:02:00Z");
let clock = START;

type Item = { name: string; names: string[]; unitsPerPack: number; last: number; limit: number; quantity: number };
const BUTTER: Item = { name: "Butter 250 g", names: ["butter unsalted 250g", "butter"], unitsPerPack: 40, last: 8.7, limit: 9.5, quantity: 24 };
const COCOA: Item = { name: "SMP-Kakao Mas Cocoa powder 500 g", names: ["cocoa powder 500g"], unitsPerPack: 20, last: 23, limit: 26, quantity: 10 };
const DARK: Item = { name: "SMP-Kakao Mas Dark compound chocolate 1 kg", names: ["dark compound 1kg"], unitsPerPack: 10, last: 30, limit: 34, quantity: 5 };

async function shop(items: Item[], needBy = "2026-12-10") {
  clock = START;
  const db = await openDb();
  const o = db.as(OWNER);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Kakao Prima', '60111000003', 2) returning id`);
  const supplier = Number(b!.id);
  const ids: number[] = [];
  for (const i of items) {
    const [row] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ($1, 'pcs', $2) returning id`, [i.name, supplier]);
    ids.push(Number(row!.id));
    await o.query(`insert into supplier_items (supplier_id, ingredient_id, names, units_per_pack) values ($1, $2, $3, $4)`, [supplier, row!.id, i.names, i.unitsPerPack]);
    await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, $3, '2026-11-20')`, [supplier, row!.id, i.last]);
    await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, $2)`, [row!.id, i.limit]);
  }
  // Stockvia's reader has read a reply from them before (and the Owner checked it): no first-reading hold here.
  await agentEventsFor(o).record({ kind: "read", by: "agent", at: "2026-11-20T10:00:00+08:00", counts: { replies: 1 }, subject: { supplierId: supplier } });
  const ports = memoryConnections();
  // No reader and no ILMU key: the code reader reads alone.
  const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" }, messaging: ports.messaging });
  let update = 100;
  const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
  const code = new URL((await store.owner().suppliers.makeLink(supplier)).link).searchParams.get("start")!;
  await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text: `/start ${code}`, startCode: code, from: "Priya", sentAt: null, files: [] }));
  const says = async (text: string) => {
    clock = new Date(clock.getTime() + 5 * 60_000);
    await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text, startCode: null, from: "Priya", sentAt: null, files: [] }));
  };
  const loop = store.negotiation();
  await loop.start({ needBy, lines: items.map((i, k) => ({ ingredientId: ids[k]!, quantity: i.quantity })) });
  const sent = () => ports.calls.filter((c) => c.method === "send").map((c) => c.args[1] as string);
  return { db, loop, says, sent };
}

describe("the code reader reads the arrival day", () => {
  it.each([
    ["butter unsalted 250g RM8.70/pc, harga termasuk SST. Hantar Rabu.", "2026-12-09"],
    ["butter RM8.70/pc 含税，星期三送到", "2026-12-09"],
    ["Butter unsalted 250g RM8.70/pc incl SST, can deliver 8/12", "2026-12-08"],
  ])("%s → arrives %s, ready for the Owner's Yes", async (text, day) => {
    const { loop, says } = await shop([BUTTER]);
    await says(text);
    expect((await loop.board()).ready).toMatchObject([{ arrivesOn: day, lines: [{ unitPrice: 8.7, status: "proposed" }] }]);
  });

  it("two days that disagree are no day: held for the Owner", async () => {
    const { loop, says } = await shop([BUTTER]);
    await says("butter RM8.70/pc termasuk SST, hantar Isnin 8/12");
    expect((await loop.board()).held[0]!.lines[0]!.hold?.kind).toBe("no_arrival");
  });
});

describe("a later message on a held quote is read", () => {
  it("\"hantar Isnin 7/12 pagi ok\" gives the missing day: the hold is lifted by itself, the price kept", async () => {
    const { loop, says } = await shop([BUTTER]);
    await says("butter unsalted 250g RM8.70/pc, harga termasuk SST.");
    const held = (await loop.board()).held;
    expect(held[0]!.lines[0]).toMatchObject({ unitPrice: 8.7, hold: { kind: "no_arrival" } });
    await says("hantar Isnin 7/12 pagi ok");
    const board = await loop.board();
    expect(board.held).toEqual([]);
    expect(board.ready).toMatchObject([{ id: held[0]!.id, arrivesOn: "2026-12-07", total: 208.8, lines: [{ unitPrice: 8.7, status: "proposed" }] }]);
  });

  it("a message that gives nothing new leaves the hold as it was", async () => {
    const { loop, says } = await shop([BUTTER]);
    await says("butter unsalted 250g RM9.80/pc termasuk SST, hantar Rabu");
    const before = (await loop.board()).held[0]!;
    expect(before.lines[0]!.hold?.kind).toBe("over_limit");
    await says("ok boss thank you");
    const after = (await loop.board()).held[0]!;
    expect(after).toMatchObject({ id: before.id, lines: [{ unitPrice: 9.8, arrivesOn: "2026-12-09", hold: { kind: "over_limit" } }] });
  });

  it("a held price the Supplier lowers is decided again", async () => {
    const { loop, says } = await shop([BUTTER]);
    await says("butter unsalted 250g RM9.80/pc termasuk SST, hantar Rabu");
    await says("sorry boss, butter RM8.70/pc termasuk SST");
    expect((await loop.board()).ready).toMatchObject([{ arrivesOn: "2026-12-09", lines: [{ unitPrice: 8.7, status: "proposed" }] }]);
  });
});

describe("the Supplier's answer to a counter-offer", () => {
  it("\"Cocoa powder 500g RM23.60, Dark compound 1kg RM30.80\": the pack in the name is the unit asked, both read, the total recomputed", async () => {
    const { loop, says, sent } = await shop([COCOA, DARK]);
    await says("Cocoa powder 500g RM24.00/pc, Dark compound 1kg RM31.50/pc, harga termasuk SST. Hantar Rabu.");
    expect(sent().at(-1)).toContain("could you do");
    const countered = (await loop.board()).waiting[0]!;
    expect(countered.status).toBe("countered");
    await says("Cocoa powder 500g RM23.60, Dark compound 1kg RM30.80");
    const card = [...(await loop.board()).ready, ...(await loop.board()).held][0]!;
    expect(card.lines.map((l) => [l.item, l.unitPrice])).toEqual([[COCOA.name, 23.6], [DARK.name, 30.8]]);
    for (const l of card.lines) expect(["unread", "no_price"]).not.toContain(l.hold?.kind);
    expect(card.total).toBe(Math.round((23.6 * COCOA.quantity + 30.8 * DARK.quantity) * 100) / 100);
  });
});
