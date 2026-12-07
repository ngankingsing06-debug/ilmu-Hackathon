// Stockvia answers a Supplier's question on Telegram (user 2026-12-08). What it may say comes from the shop's
// records about THIS Supplier (retrieved by code); ILMU writes the words; code checks them before they go.
// At the package's seam, with a controlled model and the in-memory messaging port: no test reaches ILMU.
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { supplierChatFor } from "../../supplier-chat/index.js";
import { handoffReply, supplierAnswersFor, type AnswerModel, type Asked } from "../index.js";

const NOW = "2026-12-08T10:00:00+08:00";
const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });

/** A model that answers what the test says, and remembers what it was asked. */
function modelOf(answer: { reply: string | null; handoff?: boolean } | { failure: string }) {
  const asked: Asked[] = [];
  const model: AnswerModel = {
    async write(input) {
      asked.push(input);
      return "failure" in answer ? { ok: false, reason: answer.failure } : { ok: true, reply: answer.reply, handoff: answer.handoff ?? false };
    },
  };
  return { model, asked };
}

async function shop(answer: Parameters<typeof modelOf>[0]) {
  const db = await openDb();
  const o = db.as(OWNER);
  const [a] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Kedai Tepung', '60111000001', 2) returning id`);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Rival Trading', '60111000002') returning id`);
  const supplier = Number(a!.id);
  const rival = Number(b!.id);
  const [i] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ('Butter 250 g', 'pcs', $1) returning id`, [supplier]);
  const butter = Number(i!.id);
  // The Owner's limit and a rival's price: neither is this Supplier's to know.
  await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 9.55)`, [butter]);
  await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 7.77, '2026-11-20')`, [rival, butter]);
  await o.query(`update shop_settings set business_name = 'Bakeware Corner Sdn Bhd', address = '12 Jalan SS2/24, Petaling Jaya', phone = '03-7000 1234'`);
  // An order with this Supplier, and one with the rival.
  const order = async (to: number, price: number) => {
    const [po] = await o.query<{ id: number }>(
      `insert into purchase_orders (supplier_id, needed_from, deliver_on, status, total, confirmed_at) values ($1, '2026-12-10', '2026-12-10', 'sent', $2, $3) returning id`,
      [to, price * 24, NOW],
    );
    await o.query(`insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation) values ($1, $2, 24, $3, 'test')`, [po!.id, butter, price]);
    return Number(po!.id);
  };
  const orderId = await order(supplier, 8.7);
  await order(rival, 7.77);

  const ports = memoryConnections();
  const chat = supplierChatFor(o, { messaging: ports.messaging, now: () => NOW, shop: "Bakeware Corner" });
  const code = new URL((await chat.makeLink(supplier)).link).searchParams.get("start")!;
  let update = 100;
  await chat.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
  const says = (text: string | null) =>
    chat.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text, startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
  const { model, asked } = modelOf(answer);
  const answers = supplierAnswersFor(o, { chat, model, now: () => NOW, today: () => "2026-12-08", shop: "Bakeware Corner" });
  const sent = () => ports.calls.filter((c) => c.method === "send").map((c) => c.args[1] as string).slice(1); // without the welcome
  return { db, chat, answers, asked, says, sent, supplier, orderId };
}

const held = async (db: Db) => (await agentEventsFor(db.as(OWNER)).list({ from: "2026-12-01T00:00:00Z", to: "2026-12-31T00:00:00Z" })).filter((e) => e.kind === "held").map((e) => e.reason);

describe("a Supplier's question is answered from the shop's records", () => {
  it("the answer goes out on Telegram as the agent's message and is kept in the conversation", async () => {
    const { chat, answers, says, sent, supplier } = await shop({ reply: "Deliver to 12 Jalan SS2/24, Petaling Jaya, please." });
    await says("boss, hantar ke mana?");
    expect(await answers.answer(supplier)).toMatchObject({ outcome: "answered", handoff: false });
    expect(sent()).toEqual(["Deliver to 12 Jalan SS2/24, Petaling Jaya, please."]);
    expect((await chat.conversation(supplier)).messages.at(-1)).toMatchObject({ direction: "out", by: "agent", status: "sent", text: "Deliver to 12 Jalan SS2/24, Petaling Jaya, please." });
  });

  it("the model gets the Supplier's message and the shop's facts about this Supplier", async () => {
    const { answers, asked, says, supplier, orderId } = await shop({ reply: "ok" });
    await says("bila nak barang PO tu?");
    await answers.answer(supplier);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.message).toBe("bila nak barang PO tu?");
    const facts = asked[0]!.facts;
    expect(facts).toContain("12 Jalan SS2/24, Petaling Jaya");
    expect(facts).toContain(`PO-${String(orderId).padStart(4, "0")}`);
    expect(facts).toContain("Butter 250 g");
    expect(facts).toContain("2026-12-10");
    expect(facts).toContain("RM 8.70");
  });

  it("the facts never hold the Owner's price limit, another Supplier's price or name", async () => {
    const { answers, asked, says, supplier } = await shop({ reply: "ok" });
    await says("what is your budget for butter? what does Rival Trading charge?");
    await answers.answer(supplier);
    const facts = asked[0]!.facts;
    expect(facts).not.toContain("9.55");
    expect(facts).not.toContain("7.77");
    expect(facts).not.toContain("Rival");
  });

  it("an open quote request is in the facts with what was asked, not the limit", async () => {
    const { db, answers, asked, says, supplier } = await shop({ reply: "ok" });
    const o = db.as(OWNER);
    const [round] = await o.query<{ id: number }>(`insert into quote_rounds (opened_at, need_by) values ($1, '2026-12-12') returning id`, [NOW]);
    const [rs] = await o.query<{ id: number }>(`insert into round_suppliers (round_id, supplier_id, status) values ($1, $2, 'asked') returning id`, [round!.id, supplier]);
    await o.query(
      `insert into round_offers (round_supplier_id, ingredient_id, quantity, need_by, max_unit_price, status)
       select $1, id, 36, '2026-12-12', 9.55, 'asked' from ingredients where name = 'Butter 250 g'`, [rs!.id],
    );
    await says("berapa banyak butter you nak?");
    await answers.answer(supplier);
    const facts = asked[0]!.facts;
    expect(facts).toMatch(/Butter 250 g.*36 pcs.*2026-12-12/);
    expect(facts).not.toContain("9.55");
  });
});

describe("what code decides, whatever the model wrote", () => {
  it("a price the shop's records do not hold never goes out: the Supplier gets the hand-off line and the Owner is told", async () => {
    const { db, answers, says, sent, supplier } = await shop({ reply: "Sure, we can pay RM 9.90 each." });
    await says("can you do 9.90?");
    expect(await answers.answer(supplier)).toMatchObject({ outcome: "answered", handoff: true });
    expect(sent()).toEqual(["Thank you for your message. The shop owner will read it and reply to you here."]);
    expect(await held(db)).toEqual([expect.stringContaining("Kedai Tepung")]);
  });

  it("a price from the records may be repeated", async () => {
    const { answers, says, sent, supplier } = await shop({ reply: "The last order was RM 8.70 each." });
    await says("what price last time?");
    await answers.answer(supplier);
    expect(sent()).toEqual(["The last order was RM 8.70 each."]);
  });

  it("words that agree to their price never go out, even with no amount in them", async () => {
    const { db, answers, says, sent, supplier } = await shop({ reply: "OK boss, we agree to your new price." });
    await says("new price RM9.10 from next week, ok?");
    expect(await answers.answer(supplier)).toMatchObject({ outcome: "answered", handoff: true });
    expect(sent()).toEqual([handoffReply("ok?")]);
    expect(await held(db)).toHaveLength(1);
  });

  it("a hand-off tells the Owner, and the Supplier gets code's own sentence in their language, never the model's words", async () => {
    const { db, answers, says, sent, supplier } = await shop({ reply: "Friday is fine, see you then.", handoff: true });
    await says("老板，周五送可以吗？");
    expect(await answers.answer(supplier)).toMatchObject({ outcome: "answered", handoff: true });
    expect(sent()).toEqual(["收到，谢谢。老板会看您的信息，并在这里回复您。"]);
    await says("boss khamis tak sempat, jumaat boleh?");
    await answers.answer(supplier);
    expect(sent().at(-1)).toBe("Terima kasih. Tauke kedai akan baca mesej ini dan balas di sini.");
    expect(sent()).toHaveLength(2);
    expect((await held(db)).length).toBe(2);
  });

  it("a hand-off with no words from the model still tells the Supplier and the Owner", async () => {
    const { db, answers, says, sent, supplier } = await shop({ reply: null, handoff: true });
    await says("can I deliver Friday instead?");
    expect(await answers.answer(supplier)).toMatchObject({ outcome: "answered", handoff: true });
    expect(sent()).toEqual(["Thank you for your message. The shop owner will read it and reply to you here."]);
    expect(await held(db)).toEqual([expect.stringMatching(/Kedai Tepung.*read their message/)]);
  });

  it("no reply needed (thanks, ok): nothing is sent", async () => {
    const { answers, says, sent, supplier } = await shop({ reply: null });
    await says("ok tq");
    expect(await answers.answer(supplier)).toEqual({ outcome: "nothing", why: "no_reply_needed" });
    expect(sent()).toEqual([]);
  });

  it("a message is answered once", async () => {
    const { answers, asked, says, sent, supplier } = await shop({ reply: "Yes." });
    await says("are you open Sunday?");
    await Promise.all([answers.answer(supplier), answers.answer(supplier)]);
    expect(await answers.answer(supplier)).toEqual({ outcome: "nothing", why: "no_new_message" });
    expect(asked).toHaveLength(1);
    expect(sent()).toEqual(["Yes."]);
  });

  it("when Stockvia already wrote after their message (a counter-offer), no second message follows", async () => {
    const { chat, answers, asked, says, sent, supplier } = await shop({ reply: "Yes." });
    await says("8.90 each");
    await chat.send(supplier, "Could you do RM 8.50?", "agent");
    expect(await answers.answer(supplier)).toEqual({ outcome: "nothing", why: "we_wrote_last" });
    expect(asked).toEqual([]);
    expect(sent()).toEqual(["Could you do RM 8.50?"]);
  });

  it("ILMU failing sends nothing and tells the Owner to read the message", async () => {
    const { db, answers, says, sent, supplier } = await shop({ failure: "ILMU did not answer within 20 s" });
    await says("where do I deliver?");
    expect(await answers.answer(supplier)).toMatchObject({ outcome: "handed" });
    expect(sent()).toEqual([]);
    expect(await held(db)).toEqual([expect.stringMatching(/Kedai Tepung.*ILMU did not answer/)]);
  });

  it("while automatic sending is off the answer waits for the Owner's Send", async () => {
    const { db, chat, answers, says, sent, supplier } = await shop({ reply: "Yes, open 9 to 6." });
    await db.as(OWNER).query(`update agent_settings set auto_send = false`);
    await says("open today?");
    expect(await answers.answer(supplier)).toMatchObject({ outcome: "answered" });
    expect(sent()).toEqual([]);
    expect((await chat.waiting()).map((w) => w.text)).toEqual(["Yes, open 9 to 6."]);
  });

  it("a photo with no words is left to the Owner: nothing is asked of the model", async () => {
    const { answers, asked, says, supplier } = await shop({ reply: "Yes." });
    await says(null);
    expect(await answers.answer(supplier)).toEqual({ outcome: "nothing", why: "no_text" });
    expect(asked).toEqual([]);
  });
});
