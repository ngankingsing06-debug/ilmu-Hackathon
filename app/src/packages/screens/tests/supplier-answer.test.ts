// A Supplier who asks the shop something on Telegram gets an answer (user 2026-12-08: until now the bot only sent,
// and read replies only for prices). At the shop store's seam: the webhook keeps the message, the negotiation loop
// reads it for prices, then supplier-answer answers from the shop's records unless the loop already wrote back.
import { describe, expect, it } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { memoryConnections } from "../../connections/memory.js";
import type { QuoteReader, QuoteReading } from "../../quote-reader/index.js";
import type { AnswerModel, Asked } from "../../supplier-answer/index.js";
import { openShopStore } from "../shop.js";

const reading = (r: Partial<QuoteReading>): QuoteReading => ({
  unitPrice: null, quantity: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null, arrivesOn: null, validUntil: null, evidence: {}, missing: [], ...r,
});
/** Per reply text, what the reader gives for butter; any other text holds no price. */
const reader: QuoteReader = {
  async read(text) {
    const answers: Record<string, Partial<QuoteReading>> = { "8.70 Wed": { unitPrice: 8.7, arrivesOn: "2026-12-09" }, "9.20 Wed": { unitPrice: 9.2, arrivesOn: "2026-12-09" } };
    const a = answers[text.split("\n").at(-1)!];
    return a ? { ok: true, reading: reading(a) } : { ok: false, reason: "Stockvia could not find a price for this item" };
  },
  readScreenshot: async () => ({ ok: false, reason: "no screenshots here" }),
};

async function shop({ withModel = true } = {}) {
  let clock = new Date("2026-12-04T01:02:00Z");
  const db = await openDb();
  const o = db.as(OWNER);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Supplier B', '60111000002', 2) returning id`);
  const supplier = Number(b!.id);
  const [row] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ('Butter 250 g', 'pcs', $1) returning id`, [supplier]);
  const butter = Number(row!.id);
  await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 8.7, '2026-11-20')`, [supplier, butter]);
  await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 9.5)`, [butter]);
  await o.query(`update shop_settings set address = '12 Jalan SS2/24, Petaling Jaya'`);
  const ports = memoryConnections();
  const asked: Asked[] = [];
  const answerModel: AnswerModel = {
    async write(input) {
      asked.push(input);
      return { ok: true, reply: "Hantar ke 12 Jalan SS2/24, Petaling Jaya.", handoff: false };
    },
  };
  const store = await openShopStore({
    db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" }, messaging: ports.messaging, replyReader: reader, ...(withModel ? { answerModel } : {}),
  });
  let update = 100;
  const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
  const code = new URL((await store.owner().suppliers.makeLink(supplier)).link).searchParams.get("start")!;
  await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
  const says = async (text: string) => {
    clock = new Date(clock.getTime() + 5 * 60_000);
    await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text, startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
  };
  const sent = () => ports.calls.filter((c) => c.method === "send").map((c) => c.args[1] as string);
  return { store, says, sent, asked, supplier, butter };
}

describe("a Supplier's message on Telegram is answered", () => {
  it("a question with no quote request open gets an answer from the shop's records", async () => {
    const { says, sent, asked } = await shop();
    const before = sent().length;
    await says("boss, alamat hantar mana?");
    expect(asked).toHaveLength(1);
    expect(asked[0]!.facts).toContain("12 Jalan SS2/24, Petaling Jaya");
    expect(sent().slice(before)).toEqual(["Hantar ke 12 Jalan SS2/24, Petaling Jaya."]);
  });

  it("prices within the limit: the loop reads them, and the answer is written knowing the Owner has not confirmed yet", async () => {
    const { store, says, sent, asked, butter } = await shop();
    await store.negotiation().start({ needBy: "2026-12-10", lines: [{ ingredientId: butter, quantity: 24 }] });
    const before = sent().length;
    await says("8.70 Wed");
    expect((await store.negotiation().board()).ready).toMatchObject([{ status: "proposed" }]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.facts).toMatch(/we have your prices; the shop owner has not confirmed the order yet/);
    expect(asked[0]!.facts).toContain("your price RM 8.70 per pcs");
    // The Owner's limit never reaches the model.
    expect(asked[0]!.facts).not.toContain("9.5");
    expect(sent().slice(before)).toHaveLength(1);
  });

  it("a price the loop counters: the loop's counter-offer is the only message, the model is not asked", async () => {
    const { store, says, sent, asked, butter } = await shop();
    await store.negotiation().start({ needBy: "2026-12-10", lines: [{ ingredientId: butter, quantity: 24 }] });
    const before = sent().length;
    await says("9.20 Wed");
    expect(asked).toEqual([]);
    expect(sent().slice(before)).toHaveLength(1);
    expect(sent().at(-1)).toMatch(/9\.50|RM/);
  });

  it("without ILMU nothing is answered, as before", async () => {
    const { says, sent } = await shop({ withModel: false });
    const before = sent().length;
    await says("boss, alamat hantar mana?");
    expect(sent().slice(before)).toEqual([]);
  });
});
