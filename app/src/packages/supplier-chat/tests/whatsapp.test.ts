// WhatsApp Business behind the Supplier chat (ticket real-shop/19): a signed webhook from a Supplier's number is
// their message; a forged one keeps nothing; Stockvia's messages go to their number (template first, then text).
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { connectionsFromEnv } from "../../connections/index.js";
import { recordingFetch } from "../../connections/recording-fetch.js";
import { openDb, OWNER } from "../../db/index.js";
import { supplierChatFor } from "../index.js";

const ENV = { WHATSAPP_TOKEN: "EAAG-token", WHATSAPP_PHONE_NUMBER_ID: "1065", WHATSAPP_APP_SECRET: "app-secret-1", WHATSAPP_VERIFY_TOKEN: "v", WHATSAPP_TEMPLATE: "supplier_message" };
const NOW = "2026-12-07T09:00:00+08:00";
const batch = (messages: { id: string; text: string; from?: string }[]) => JSON.stringify({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ field: "messages", value: {
    contacts: [{ profile: { name: "Mei" }, wa_id: messages[0]?.from ?? "60111000003" }],
    messages: messages.map((m, i) => ({ from: m.from ?? "60111000003", id: m.id, timestamp: String(1796605200 + i), type: "text", text: { body: m.text } })),
  } }] }],
});
const body = (id: string, text: string, from = "60111000003") => batch([{ id, text, from }]);
const signed = (raw: string, secret = "app-secret-1") => ({ headers: new Headers({ "X-Hub-Signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` }), rawBody: raw });

async function shop(number = "60111000003") {
  const db = await openDb();
  const [c] = await db.as(OWNER).query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Supplier C', $1) returning id`, [number]);
  const http = recordingFetch({ json: { messages: [{ id: "wamid.OUT" }] } });
  const ports = connectionsFromEnv(ENV, { fetch: http.fetch, now: () => new Date(NOW) });
  const chat = supplierChatFor(db.as(OWNER), { messaging: ports.messaging, now: () => NOW, shop: "Kedai Ah Hock" });
  return { chat, c: Number(c!.id), http };
}

describe("WhatsApp Business in the Supplier chat", () => {
  it("a signed message from a Supplier's number is kept as theirs, once; a forged one keeps nothing", async () => {
    const { chat, c } = await shop();
    expect(await chat.receive(signed(body("wamid.IN1", "Cocoa 1 kg RM 52.00")))).toEqual({ ok: true, outcome: "message", supplierId: c });
    expect(await chat.receive(signed(body("wamid.IN1", "Cocoa 1 kg RM 52.00")))).toMatchObject({ ok: true, outcome: "repeat" });
    expect(await chat.receive(signed(body("wamid.IN2", "Cocoa 1 kg RM 1.00"), "guessed"))).toEqual({ ok: false, reason: "WhatsApp signature is missing or wrong" });
    const thread = (await chat.conversation(c)).messages;
    expect(thread.map((m) => [m.direction, m.channel, m.text])).toEqual([["in", "whatsapp", "Cocoa 1 kg RM 52.00"]]);
  });

  it("a number that is no Supplier's is a stranger and gets no answer", async () => {
    const { chat, http } = await shop();
    expect(await chat.receive(signed(body("wamid.IN9", "hello", "60199999999")))).toEqual({ ok: true, outcome: "stranger", supplierId: null });
    expect(http.calls).toHaveLength(0);
  });

  it("Stockvia's first message goes as the template; after they write, as text", async () => {
    const { chat, c, http } = await shop();
    expect(await chat.send(c, "Hello Supplier C,\n\nCould you quote us?", "agent")).toMatchObject({ status: "sent", channel: "whatsapp" });
    expect(JSON.parse(http.calls[0]!.body).type).toBe("template");
    await chat.receive(signed(body("wamid.IN1", "ok boss")));
    await chat.send(c, "Butter 24?", "agent");
    expect(JSON.parse(http.calls[1]!.body)).toMatchObject({ type: "text", text: { body: "Butter 24?" } });
  });

  it("a signed batch of two messages keeps both, once each (review r1, I-5)", async () => {
    const { chat, c } = await shop();
    const two = batch([{ id: "wamid.A", text: "Butter 8.70" }, { id: "wamid.B", text: "Thu can" }]);
    expect(await chat.receive(signed(two))).toMatchObject({ ok: true, outcome: "message", supplierId: c, supplierIds: [c] });
    expect(await chat.receive(signed(two))).toMatchObject({ ok: true, outcome: "repeat" });
    expect((await chat.conversation(c)).messages.map((m) => m.text)).toEqual(["Butter 8.70", "Thu can"]);
  });

  it("a Supplier saved with a local number (0…) is found from WhatsApp's 60… (review r1, I-6)", async () => {
    const { chat, c } = await shop("0111000003");
    expect(await chat.receive(signed(body("wamid.L1", "Cocoa 52.00")))).toEqual({ ok: true, outcome: "message", supplierId: c });
  });
});
