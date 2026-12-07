// The 12-hour reminder (spec holds: "no reply after 12 hours"; build review round 2 nit): a Supplier who has not
// answered our last message for 12 hours gets one polite reminder from the agent, in shop hours, only while
// automatic sending is on; it is logged (`chased`, which the shift report counts) and noted in the conversation.
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { parseQuoteReading, type QuoteReader } from "../../quote-reader/index.js";
import { openShopStore } from "../shop.js";

/** Fri 4 Dec 2026, 9:02 in Malaysia. */
let clock = new Date("2026-12-04T01:02:00Z");
const at = (hours: number) => { clock = new Date(Date.parse("2026-12-04T01:02:00Z") + hours * 3_600_000); };

const REPLY = "Butter RM9.20. Can send Thu.";
const reader: QuoteReader = {
  async read(text, context) {
    if (text !== REPLY) return { ok: false, reason: "unknown" };
    const reading = parseQuoteReading(JSON.stringify({ unitPrice: { value: 9.2, evidence: "Butter RM9.20" }, arrivesOn: { value: "2026-12-10", evidence: "Can send Thu" } }), { text, today: context.today });
    return reading ? { ok: true, reading } : { ok: false, reason: "no" };
  },
  readScreenshot: async () => ({ ok: false, reason: "no" }),
};

async function shop() {
  at(0);
  const db = await openDb();
  const o = db.as(OWNER);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Supplier B', '60111000002', 2) returning id`);
  const supplier = Number(b!.id);
  const [row] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ('Butter 250 g', 'pcs', $1) returning id`, [supplier]);
  await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 8.7, '2026-11-20')`, [supplier, row!.id]);
  await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 9.5)`, [row!.id]);
  const ports = memoryConnections();
  const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" }, messaging: ports.messaging, replyReader: reader });
  let update = 100;
  const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
  const code = new URL((await store.owner().suppliers.makeLink(supplier)).link).searchParams.get("start")!;
  await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
  const says = (text: string) => store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text, startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
  const loop = store.negotiation();
  await loop.start({ needBy: "2026-12-10", lines: [{ ingredientId: Number(row!.id), quantity: 24 }] });
  const sent = () => ports.calls.filter((c) => c.method === "send").map((c) => c.args[1] as string);
  return { db, loop, says, sent, supplier };
}

const chasedEvents = async (db: Db) => (await agentEventsFor(db.as(OWNER)).list({ from: "2026-12-01T00:00:00Z", to: "2026-12-31T00:00:00Z" })).filter((e) => e.kind === "chased");

describe("the 12-hour reminder", () => {
  it("one reminder after 12 hours without a reply, in shop hours, logged and noted; never a second", async () => {
    const { db, loop, sent, supplier } = await shop();
    const asked = sent().length;
    at(11);
    expect(await loop.chase()).toEqual({ chased: 0 });
    // 21:02: 12 hours have passed, but not at night.
    at(12);
    expect(await loop.chase()).toEqual({ chased: 0 });
    expect(sent()).toHaveLength(asked);
    // Sat 9:30.
    at(24.5);
    expect(await loop.chase()).toEqual({ chased: 1 });
    expect(sent()).toHaveLength(asked + 1);
    expect(sent().at(-1)).toContain("This is Bakeware Corner. A gentle reminder about our quote request");
    expect(await chasedEvents(db)).toMatchObject([{ kind: "chased", actor: "agent", subject: { supplierId: supplier } }]);
    expect((await loop.conversation(supplier)).notes.map((n) => n.kind)).toEqual(["asked", "chased"]);
    at(40);
    expect(await loop.chase()).toEqual({ chased: 0 });
    expect(sent()).toHaveLength(asked + 1);
  });

  it("not while automatic sending is off; once it is on again, the reminder goes", async () => {
    const { db, loop, sent } = await shop();
    const asked = sent().length;
    await loop.setAutomaticSending(false);
    at(24.5);
    expect(await loop.chase()).toEqual({ chased: 0 });
    expect(await chasedEvents(db)).toEqual([]);
    await loop.setAutomaticSending(true);
    expect(sent()).toHaveLength(asked);
    expect(await loop.chase()).toEqual({ chased: 1 });
    expect(sent()).toHaveLength(asked + 1);
  });

  it("a Supplier who replied is not reminded; after our counter-offer the 12 hours count from it", async () => {
    const { loop, says, sent } = await shop();
    // Sat 8:02: their reply; our counter-offer goes at once.
    at(23);
    await says(REPLY);
    const countered = sent().length;
    expect((await loop.board()).waiting[0]!.status).toBe("countered");
    // Sat 9:32: a day after the request, but 1.5 hours after the counter-offer.
    at(24.5);
    expect(await loop.chase()).toEqual({ chased: 0 });
    // Sun 9:32.
    at(48.5);
    expect(await loop.chase()).toEqual({ chased: 1 });
    expect(sent()).toHaveLength(countered + 1);
  });
});
