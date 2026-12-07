// SST is checked once per Supplier, not on every reply (build review round 2 nit: 31 of 45 replies were held for
// SST because Suppliers rarely say it). The spec's hold stays: a price whose reply does not say whether it includes
// SST is held while nobody knows how that Supplier prices. It is known once the Supplier says it in any reply
// ("harga termasuk SST", "+SST", "含税"), or once the Owner orders at the price on an SST-held card (the one tap
// the spec asks for). After that, their replies that do not mention SST are decided as usual. At the shop store's
// seam, with Stockvia's own reader (no ILMU key); Suppliers write on Telegram.
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { openDb, OWNER } from "../../db/index.js";
import { openShopStore } from "../shop.js";

/** Fri 4 Dec 2026, 9:02 in Malaysia. */
const START = new Date("2026-12-04T01:02:00Z");
let clock = START;

async function shop() {
  clock = START;
  const db = await openDb();
  const o = db.as(OWNER);
  const ports = memoryConnections();
  const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" }, messaging: ports.messaging });
  let update = 100;
  const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
  const suppliers: Record<string, { id: number; butter: number; chat: string }> = {};
  for (const [k, name] of [["B", "Supplier B"], ["C", "Supplier C"]] as const) {
    const [s] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ($1, $2, 2) returning id`, [name, `6011100000${k === "B" ? 2 : 3}`]);
    const [i] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ($1, 'pcs', $2) returning id`, [`Butter 250 g (${k})`, s!.id]);
    await o.query(`insert into supplier_items (supplier_id, ingredient_id, names, units_per_pack) values ($1, $2, $3, 40)`, [s!.id, i!.id, ["butter unsalted 250g", "butter"]]);
    await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 8.7, '2026-11-20')`, [s!.id, i!.id]);
    await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 9.5)`, [i!.id]);
    // Stockvia's reader has read a reply from them before: no first-reading hold here.
    await agentEventsFor(o).record({ kind: "read", by: "agent", at: "2026-11-20T10:00:00+08:00", counts: { replies: 1 }, subject: { supplierId: Number(s!.id) } });
    const chat = k === "B" ? "42" : "43";
    const code = new URL((await store.owner().suppliers.makeLink(Number(s!.id))).link).searchParams.get("start")!;
    await store.telegram.receive(hook({ updateId: ++update, chatId: chat, messageId: String(update), text: `/start ${code}`, startCode: code, from: name, sentAt: null, files: [] }));
    suppliers[k] = { id: Number(s!.id), butter: Number(i!.id), chat };
  }
  const says = async (k: "B" | "C", text: string) => {
    clock = new Date(clock.getTime() + 5 * 60_000);
    await store.telegram.receive(hook({ updateId: ++update, chatId: suppliers[k]!.chat, messageId: String(update), text, startCode: null, from: k, sentAt: null, files: [] }));
  };
  const loop = store.negotiation();
  /** A new round asking one Supplier for their butter. */
  const ask = (k: "B" | "C") => loop.start({ needBy: "2026-12-10", lines: [{ ingredientId: suppliers[k]!.butter, quantity: 24 }] });
  const cardOf = async (k: "B" | "C") => {
    const board = await loop.board();
    const name = k === "B" ? "Supplier B" : "Supplier C";
    return [...board.ready, ...board.held].filter((c) => c.supplier === name).at(-1)!;
  };
  return { loop, says, ask, cardOf };
}

const PLAIN = "butter unsalted 250g RM8.70/pc. Hantar Rabu.";

describe("SST is confirmed once per Supplier", () => {
  it("a Supplier's first reply that does not say SST is held; once the Owner orders at that price, their later replies are not held for it", async () => {
    const { loop, says, ask, cardOf } = await shop();
    await ask("B");
    await says("B", PLAIN);
    const first = await cardOf("B");
    expect(first.lines[0]!.hold?.kind).toBe("sst");
    // The Owner's one tap: order at these prices.
    await loop.yes(first.id, { anyway: true });

    await ask("B");
    await says("B", PLAIN);
    const second = await cardOf("B");
    expect(second.id).not.toBe(first.id);
    expect(second.lines[0]).toMatchObject({ status: "proposed", unitPrice: 8.7, hold: null });

    // Another Supplier is not known yet: still held.
    await ask("C");
    await says("C", PLAIN);
    expect((await cardOf("C")).lines[0]!.hold?.kind).toBe("sst");
  });

  it("a Supplier who said SST in a reply is known: their next reply without it is not held", async () => {
    const { loop, says, ask, cardOf } = await shop();
    await ask("B");
    await says("B", "butter unsalted 250g RM8.70/pc, harga termasuk SST. Hantar Rabu.");
    const first = await cardOf("B");
    expect(first.lines[0]).toMatchObject({ status: "proposed", hold: null });
    await loop.yes(first.id);

    await ask("B");
    await says("B", PLAIN);
    expect((await cardOf("B")).lines[0]).toMatchObject({ status: "proposed", unitPrice: 8.7, hold: null });
  });

  it("saying No to an SST-held card confirms nothing: the next reply without SST is held again", async () => {
    const { loop, says, ask, cardOf } = await shop();
    await ask("B");
    await says("B", PLAIN);
    const first = await cardOf("B");
    expect(first.lines[0]!.hold?.kind).toBe("sst");
    await loop.no(first.id);

    await ask("B");
    await says("B", PLAIN);
    expect((await cardOf("B")).lines[0]!.hold?.kind).toBe("sst");
  });
});
