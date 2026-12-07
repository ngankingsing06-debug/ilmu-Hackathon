// Build review round 1, gap 5: without ILMU_API_KEY the shop still reads Supplier replies, with the deterministic
// chat reader built for the setup backfill (ticket 09), mapped through `supplier_items`. What it cannot read is
// held as before, and the first reply it reads from a Supplier is held for the Owner to check. At the shop
// store's seam: no reply reader is injected, the environment has no ILMU key, the Supplier writes on Telegram.
import { describe, expect, it } from "vitest";
import { memoryConnections } from "../../connections/memory.js";
import { openDb, OWNER } from "../../db/index.js";
import { openShopStore } from "../shop.js";

let clock = new Date("2026-12-04T01:02:00Z");
const NEED_BY = "2026-12-10";

async function shop(env: Record<string, string> = {}) {
  clock = new Date("2026-12-04T01:02:00Z");
  const db = await openDb();
  const o = db.as(OWNER);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Supplier B', '60111000002', 2) returning id`);
  const supplier = Number(b!.id);
  const item = async (name: string, says: string, last: number, limit: number) => {
    const [row] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ($1, 'pcs', $2) returning id`, [name, supplier]);
    await o.query(`insert into supplier_items (supplier_id, ingredient_id, names, units_per_pack) values ($1, $2, $3, 1)`, [supplier, row!.id, [says]]);
    await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, $3, '2026-11-20')`, [supplier, row!.id, last]);
    await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, $2)`, [row!.id, limit]);
    return Number(row!.id);
  };
  const butter = await item("Butter 250 g", "butter 250g", 12, 13);
  const cream = await item("Whipping cream 1 L", "whipping cream 1l", 20.5, 22);
  const ports = memoryConnections();
  // No ILMU_API_KEY and no injected reader: the shop's own choice of reader is under test.
  const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner", ...env }, messaging: ports.messaging });
  let update = 100;
  const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
  const code = new URL((await store.owner().suppliers.makeLink(supplier)).link).searchParams.get("start")!;
  await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
  const says = async (text: string, minutes = 5) => {
    clock = new Date(clock.getTime() + minutes * 60_000);
    return store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text, startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
  };
  const ask = () => store.negotiation().start({ needBy: NEED_BY, lines: [{ ingredientId: butter, quantity: 24 }, { ingredientId: cream, quantity: 6 }] });
  return { store, says, ask };
}

const holds = (lines: { item: string; hold: { kind: string; values: Record<string, unknown> } | null; offer?: number | null }[]) =>
  lines.map((l) => [l.item, l.hold?.kind ?? null, l.hold?.values.price ?? null, l.hold?.values.reader ?? null]);

describe("replies are read without ILMU", () => {
  it("reads 'butter 250g RM12.20/pc, whipping cream 1L RM21.00' through supplier_items; the first reading is held for the Owner", async () => {
    const { store, says, ask } = await shop();
    const loop = store.negotiation();
    await ask();
    await says("butter 250g RM12.20/pc, whipping cream 1L RM21.00");
    const board = await loop.board();
    expect(board.reader).toBe("code");
    expect(board.held).toHaveLength(1);
    expect(holds(board.held[0]!.lines)).toEqual([["Butter 250 g", "first_price", 12.2, "code"], ["Whipping cream 1 L", "first_price", 21, "code"]]);

    // The Owner declines; the next reply from them is decided by code as usual: within the limits, above their
    // last price, so one counter-offer goes out. It says SST is included; one that does not say is held.
    await loop.no(board.held[0]!.id);
    await ask();
    await says("butter 250g RM12.20/pc, whipping cream 1L RM21.00, harga termasuk SST");
    const next = await loop.board();
    expect(next.held).toEqual([]);
    expect(next.waiting).toMatchObject([{ supplier: "Supplier B", status: "countered" }]);
  });

  it("a price whose reply does not say SST in or out is held (spec holds), unless the shop switched that rule off", async () => {
    for (const [env, kind] of [[{}, "sst"], [{ STOCKVIA_SST_HOLD: "off" }, null]] as const) {
      const { store, says, ask } = await shop(env);
      const loop = store.negotiation();
      await ask();
      await says("butter 250g RM12.20/pc, whipping cream 1L RM21.00");
      await loop.no((await loop.board()).held[0]!.id);
      await ask();
      await says("butter 250g RM12.20/pc, whipping cream 1L RM21.00");
      const board = await loop.board();
      if (kind === null) expect(board.waiting).toMatchObject([{ status: "countered" }]);
      else expect(holds(board.held[0]!.lines)).toEqual([["Butter 250 g", "sst", 12.2, null], ["Whipping cream 1 L", "sst", 21, null]]);
    }
  });

  it("a reply it cannot read is held as before, with the reason", async () => {
    const { store, says, ask } = await shop();
    await ask();
    await says("Ok boss, I check stock first");
    const board = await store.negotiation().board();
    expect(holds(board.held[0]!.lines)).toEqual([["Butter 250 g", "unread", null, null], ["Whipping cream 1 L", "unread", null, null]]);
    expect(board.held[0]!.lines[0]!.hold!).toMatchObject({ reason: expect.stringContaining("no price") });
  });
});
