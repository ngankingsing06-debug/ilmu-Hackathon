// A Supplier's answer to our counter may also lower an item we did not counter (build review round 2, seen while
// walking: "Cocoa powder 1kg RM44.00" in the counter's answer was ignored because that item was already proposed).
// A lower price on a proposed item is taken; a higher one is not taken silently.
import { describe, expect, it } from "vitest";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { memoryConnections } from "../../connections/memory.js";
import type { QuoteReader, QuoteReading } from "../../quote-reader/index.js";
import { openShopStore } from "../shop.js";

const NEED_BY = "2026-12-10";
let clock = new Date("2026-12-04T01:02:00Z");
const reading = (r: Partial<QuoteReading>): QuoteReading => ({
  unitPrice: null, quantity: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null, arrivesOn: null, validUntil: null, evidence: {}, missing: [], ...r,
});

/** Per reply text, per item, what the reader gives; an item a reply does not mention is not read. */
function readerOf(answers: Record<string, Record<string, Partial<QuoteReading>>>): QuoteReader {
  return {
    async read(text, about) {
      const a = answers[text]?.[about.item];
      return a ? { ok: true, reading: reading(a) } : { ok: false, reason: `${about.item} is not in this reply` };
    },
    readScreenshot: async () => ({ ok: false, reason: "no screenshots here" }),
  };
}

async function shopWith(answers: Record<string, Record<string, Partial<QuoteReading>>>) {
  clock = new Date("2026-12-04T01:02:00Z");
  const db = await openDb();
  const o = db.as(OWNER);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Supplier B', '60111000002', 2) returning id`);
  const supplier = Number(b!.id);
  const ids: Record<string, number> = {};
  for (const [name, baseline, limit] of [["Butter 250 g", 8.7, 9.5], ["Cocoa powder 1 kg", 45, 50]] as const) {
    const [row] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ($1, 'pcs', $2) returning id`, [name, supplier]);
    ids[name] = Number(row!.id);
    await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, $3, '2026-11-20')`, [supplier, ids[name], baseline]);
    await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, $2)`, [ids[name], limit]);
  }
  const ports = memoryConnections();
  const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" }, messaging: ports.messaging, replyReader: readerOf(answers) });
  let update = 100;
  const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
  const code = new URL((await store.owner().suppliers.makeLink(supplier)).link).searchParams.get("start")!;
  await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
  const says = async (text: string) => {
    clock = new Date(clock.getTime() + 5 * 60_000);
    await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text, startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
  };
  const loop = store.negotiation();
  await loop.start({ needBy: NEED_BY, lines: [{ ingredientId: ids["Butter 250 g"]!, quantity: 24 }, { ingredientId: ids["Cocoa powder 1 kg"]!, quantity: 6 }] });
  return { db, loop, says };
}

const offers = (db: Db) =>
  db.as(OWNER).query<{ item: string; status: string; offer: string | null }>(
    `select i.name as item, o.status, o.offer::text from round_offers o join ingredients i on i.id = o.ingredient_id order by i.name`,
  );

const FIRST = "butter 9.20, cocoa 45.00, both Wed";
describe("the answer to our counter, for an item we did not counter", () => {
  it("a lower price is taken: the order is proposed at it", async () => {
    const { db, says } = await shopWith({
      [FIRST]: { "Butter 250 g": { unitPrice: 9.2, arrivesOn: "2026-12-09" }, "Cocoa powder 1 kg": { unitPrice: 45, arrivesOn: "2026-12-09" } },
      "ok butter 8.70, and cocoa I can do 44.00": { "Butter 250 g": { unitPrice: 8.7 }, "Cocoa powder 1 kg": { unitPrice: 44 } },
    });
    await says(FIRST);
    expect(await offers(db)).toEqual([
      { item: "Butter 250 g", status: "countered", offer: "9.20" },
      { item: "Cocoa powder 1 kg", status: "proposed", offer: "45.00" },
    ]);
    await says("ok butter 8.70, and cocoa I can do 44.00");
    expect(await offers(db)).toEqual([
      { item: "Butter 250 g", status: "proposed", offer: "8.70" },
      { item: "Cocoa powder 1 kg", status: "proposed", offer: "44.00" },
    ]);
  });

  it("a higher price is not taken silently: the Owner decides", async () => {
    const { db, says } = await shopWith({
      [FIRST]: { "Butter 250 g": { unitPrice: 9.2, arrivesOn: "2026-12-09" }, "Cocoa powder 1 kg": { unitPrice: 45, arrivesOn: "2026-12-09" } },
      "butter 8.70 ok, but cocoa is now 47.00": { "Butter 250 g": { unitPrice: 8.7 }, "Cocoa powder 1 kg": { unitPrice: 47 } },
    });
    await says(FIRST);
    await says("butter 8.70 ok, but cocoa is now 47.00");
    const cocoa = (await offers(db)).find((x) => x.item === "Cocoa powder 1 kg")!;
    expect(cocoa).not.toEqual({ item: "Cocoa powder 1 kg", status: "proposed", offer: "45.00" });
    expect(cocoa.status).toBe("held");
  });

  it("an item the answer does not mention keeps its price and stays proposed", async () => {
    const { db, says } = await shopWith({
      [FIRST]: { "Butter 250 g": { unitPrice: 9.2, arrivesOn: "2026-12-09" }, "Cocoa powder 1 kg": { unitPrice: 45, arrivesOn: "2026-12-09" } },
      "ok 8.70 for butter": { "Butter 250 g": { unitPrice: 8.7 } },
    });
    await says(FIRST);
    await says("ok 8.70 for butter");
    expect(await offers(db)).toEqual([
      { item: "Butter 250 g", status: "proposed", offer: "8.70" },
      { item: "Cocoa powder 1 kg", status: "proposed", offer: "45.00" },
    ]);
  });
});
