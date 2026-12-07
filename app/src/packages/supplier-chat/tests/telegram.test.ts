// Suppliers on Telegram (ticket real-shop/05, ADR-0012). The shop's bot cannot start a chat, so each
// Supplier taps a one-time link once; the tap binds their chat. Every message in and out is kept with the
// Supplier and logged. Updates here are recorded Telegram JSON fed through the real Telegram adapter, with
// a recording HTTP stub in place of Telegram: no test reaches the real service.
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { connectionsFromEnv } from "../../connections/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { recordingFetch, type ScriptedAnswer } from "../../connections/recording-fetch.js";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { supplierChatFor, MAX_KEPT_FILE_BYTES, type Received } from "../index.js";

const SECRET = "s3cret_token-1";
const TELEGRAM = { TELEGRAM_BOT_TOKEN: "123:ABC", TELEGRAM_BOT_USERNAME: "kedai_bot", TELEGRAM_WEBHOOK_SECRET: SECRET };
const NOW = "2026-12-05T09:00:00+08:00";
const SENT_OK = (id: number): ScriptedAnswer => ({ json: { ok: true, result: { message_id: id } } });

async function shop() {
  const db = await openDb();
  const o = db.as(OWNER);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Bake Mart KL', '60111000005') returning id`);
  const [c] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Kedai Tepung', '60111000006') returning id`);
  return { db, b: Number(b!.id), c: Number(c!.id) };
}

/** The chat over the real Telegram adapter; `answers` are what the stubbed Telegram says to each call. */
function chatOn(db: Db, ...answers: ScriptedAnswer[]) {
  const http = recordingFetch(...answers);
  const messaging = connectionsFromEnv(TELEGRAM, { fetch: http.fetch }).messaging;
  return { http, chat: supplierChatFor(db.as(OWNER), { messaging, now: () => NOW, shop: "Kedai Ah Hock" }) };
}

const update = (updateId: number, message: Record<string, unknown>, chatId = 555) => ({
  headers: new Headers({ "X-Telegram-Bot-Api-Secret-Token": SECRET }),
  rawBody: JSON.stringify({
    update_id: updateId,
    message: { message_id: updateId - 9000, from: { id: chatId, is_bot: false, first_name: "Ah Seng" }, chat: { id: chatId, type: "private" }, date: 1796432400, ...message },
  }),
});
const start = (updateId: number, code: string, chatId = 555) => update(updateId, { text: `/start ${code}` }, chatId);
const outcome = (r: Received) => (r.ok ? r.outcome : r.reason);
const codeOf = (link: string) => new URL(link).searchParams.get("start")!;
const sentTexts = (calls: { url: string; body: string }[]) => calls.filter((c) => c.url.endsWith("/sendMessage")).map((c) => JSON.parse(c.body) as { chat_id: string; text: string });
const events = (db: Db) => agentEventsFor(db.as(OWNER)).list({ from: "2026-12-01T00:00:00Z", to: "2026-12-31T00:00:00Z" });

describe("binding a Supplier's chat with their one-time link", () => {
  it("a /start with the Supplier's code binds the chat, and the bot welcomes them", async () => {
    const { db, b } = await shop();
    const { chat, http } = chatOn(db, SENT_OK(70));
    const made = await chat.makeLink(b);
    expect(made.link).toMatch(/^https:\/\/t\.me\/kedai_bot\?start=[A-Za-z0-9_-]{24}$/);
    // The Owner sends it once by WhatsApp, to the Supplier's own number.
    expect(made.whatsapp).toMatch(/^https:\/\/wa\.me\/60111000005\?text=/);
    expect(decodeURIComponent(made.whatsapp!.split("text=")[1]!)).toContain(made.link);
    expect((await chat.suppliers()).find((s) => s.id === b)).toMatchObject({ telegram: "link-made", linkMadeAt: expect.any(String) });

    expect(await chat.receive(start(9001, codeOf(made.link)))).toEqual({ ok: true, outcome: "bound", supplierId: b });
    expect((await chat.suppliers()).find((s) => s.id === b)).toMatchObject({ telegram: "connected", tappedBy: "Ah Seng" });
    expect(sentTexts(http.calls)).toEqual([{ chat_id: "555", text: expect.stringContaining("Connected. Kedai Ah Hock will send you quote requests and orders here") }]);
    // The welcome is the first message of the conversation.
    expect((await chat.conversation(b)).messages.map((m) => [m.direction, m.status, m.by])).toEqual([["out", "sent", "agent"]]);
    expect((await events(db)).map((e) => [e.kind, e.supplier])).toEqual([["owner_tap", "Bake Mart KL"], ["linked", "Bake Mart KL"], ["answered", "Bake Mart KL"]]);
  });

  it("a wrong code binds nothing, and the bot answers politely", async () => {
    const { db, b } = await shop();
    const { chat, http } = chatOn(db, SENT_OK(71));
    await chat.makeLink(b);
    expect(await chat.receive(start(9001, "not-the-code"))).toEqual({ ok: true, outcome: "refused", supplierId: null });
    expect((await chat.suppliers()).find((s) => s.id === b)!.telegram).toBe("link-made");
    expect(sentTexts(http.calls)).toEqual([{ chat_id: "555", text: "Sorry, that link does not work. Please ask Kedai Ah Hock to send you a new one." }]);
    expect((await chat.conversation(b)).messages).toEqual([]);
  });

  it("a link works once: a second chat tapping it binds nothing", async () => {
    const { db, b } = await shop();
    const { chat } = chatOn(db, SENT_OK(72));
    const code = codeOf((await chat.makeLink(b)).link);
    expect(outcome(await chat.receive(start(9001, code, 555)))).toBe("bound");
    expect(await chat.receive(start(9002, code, 777))).toEqual({ ok: true, outcome: "refused", supplierId: null });
    expect((await chat.suppliers()).find((s) => s.id === b)).toMatchObject({ telegram: "connected" });
    // Their messages still come from the first chat only.
    expect(outcome(await chat.receive(update(9003, { text: "Hello" }, 777)))).toBe("stranger");
  });

  it("a new link or a cancelled one revokes the old code", async () => {
    const { db, b } = await shop();
    const { chat } = chatOn(db, SENT_OK(73));
    const first = codeOf((await chat.makeLink(b)).link);
    const second = codeOf((await chat.makeLink(b)).link);
    expect(outcome(await chat.receive(start(9001, first)))).toBe("refused");
    await chat.cancelLink(b);
    expect(outcome(await chat.receive(start(9002, second)))).toBe("refused");
    expect((await chat.suppliers()).find((s) => s.id === b)!.telegram).toBe("not-tapped");
  });

  it("a chat that never tapped a link is asked for it, and nothing is kept with a Supplier", async () => {
    const { db, b } = await shop();
    const { chat, http } = chatOn(db, SENT_OK(74));
    expect(await chat.receive(update(9001, { text: "Hi, price for butter?" }))).toEqual({ ok: true, outcome: "stranger", supplierId: null });
    expect(sentTexts(http.calls)[0]!.text).toBe("Hi! This chat is for Kedai Ah Hock's Suppliers. Please tap the link Kedai Ah Hock sent you to connect.");
    expect((await chat.conversation(b)).messages).toEqual([]);
  });

  // Owner/supplier session task 1: a link opened from WhatsApp arrived as a plain /start, without its code.
  it("a plain /start (the link lost its code) is told to type /start and the code; nothing is linked", async () => {
    const { db, b } = await shop();
    const { chat, http } = chatOn(db, SENT_OK(75));
    expect(await chat.receive(update(9001, { text: "/start" }))).toEqual({ ok: true, outcome: "stranger", supplierId: null });
    const answer = sentTexts(http.calls)[0]!.text;
    expect(answer).toContain("/start");
    expect(answer).toMatch(/code/i);
    expect(answer).not.toBe("Hi! This chat is for Kedai Ah Hock's Suppliers. Please tap the link Kedai Ah Hock sent you to connect.");
    expect((await chat.suppliers()).find((s) => s.id === b)!.telegram).toBe("not-tapped");
  });

  it("the invite also gives the code to type, for when the link opens the chat without it", async () => {
    const { db, b } = await shop();
    const { chat } = chatOn(db);
    const made = await chat.makeLink(b);
    const code = codeOf(made.link);
    expect(made.invite).toContain(made.link);
    expect(made.invite).toContain(`/start ${code}`);
    // The typed line is the same as tapping the link.
    const { chat: again } = chatOn(db, SENT_OK(76));
    expect(outcome(await again.receive(update(9002, { text: `/start ${code}` })))).toBe("bound");
  });
});

describe("messages in and out", () => {
  async function bound() {
    const s = await shop();
    const t = chatOn(s.db, SENT_OK(70), SENT_OK(81));
    await t.chat.receive(start(9001, codeOf((await t.chat.makeLink(s.b)).link)));
    return { ...s, ...t };
  }

  it("an outgoing message goes through the port to the bound chat and is stored and logged", async () => {
    const { db, b, chat, http } = await bound();
    expect(await chat.send(b, "Price for 24 × butter 250 g, delivered by Thu?", "agent")).toMatchObject({ status: "sent", channel: "telegram" });
    expect(sentTexts(http.calls).at(-1)).toEqual({ chat_id: "555", text: "Price for 24 × butter 250 g, delivered by Thu?" });
    const out = (await chat.conversation(b)).messages.at(-1)!;
    expect(out).toMatchObject({ direction: "out", status: "sent", by: "agent", text: "Price for 24 × butter 250 g, delivered by Thu?", at: "2026-12-05T01:00:00.000Z" });
    expect((await events(db)).at(-1)).toMatchObject({ kind: "sent", actor: "agent", counts: { messages: 1 }, supplier: "Bake Mart KL" });
  });

  it("an incoming reply is stored with the Supplier and logged as an event", async () => {
    const { db, b, chat } = await bound();
    expect(await chat.receive(update(9010, { text: "Butter RM9.20, can send Thu." }))).toEqual({ ok: true, outcome: "message", supplierId: b });
    const reply = (await chat.conversation(b)).messages.at(-1)!;
    expect(reply).toMatchObject({ direction: "in", status: "received", by: "supplier", channel: "telegram", text: "Butter RM9.20, can send Thu.", at: "2026-12-05T01:00:00.000Z", files: [] });
    expect((await events(db)).at(-1)).toMatchObject({ kind: "received", actor: "agent", counts: { messages: 1, files: 0 }, supplier: "Bake Mart KL" });
  });

  it("a reply dated ahead of the shop's clock is kept at the time it arrived, so the thread stays in order", async () => {
    const { b, chat } = await bound();
    await chat.receive(update(9011, { text: "From the future", date: Date.parse("2026-12-05T03:00:00Z") / 1000 }));
    expect((await chat.conversation(b)).messages.at(-1)).toMatchObject({ text: "From the future", at: "2026-12-05T01:00:00.000Z" });
    // A retry after an outage keeps the time the Supplier sent it.
    await chat.receive(update(9012, { text: "Sent while you were down", date: Date.parse("2026-12-05T00:30:00Z") / 1000 }));
    expect((await chat.conversation(b)).messages.find((m) => m.text === "Sent while you were down")).toMatchObject({ at: "2026-12-05T00:30:00.000Z" });
  });

  it("a Supplier who has not tapped the link gets the prepared WhatsApp message, stored as prepared", async () => {
    const { db, c, chat, http } = await bound();
    const calls = http.calls.length;
    const result = await chat.send(c, "Price for 10 × flour 1 kg?", "person");
    expect(result).toMatchObject({ status: "prepared", channel: "whatsapp", link: expect.stringMatching(/^https:\/\/wa\.me\/60111000006\?text=/) });
    expect(http.calls).toHaveLength(calls);
    expect((await chat.conversation(c)).messages).toMatchObject([{ direction: "out", status: "prepared", by: "owner", link: result.link }]);
    expect((await events(db)).at(-1)).toMatchObject({ kind: "drafted", actor: "owner", counts: { messages: 1 } });
  });

  it("without a bot token the stand-in prepares the message with a wa.me link, and no link can be made", async () => {
    const { db, b } = await shop();
    const chat = supplierChatFor(db.as(OWNER), { messaging: connectionsFromEnv({}).messaging, now: () => NOW, shop: "Kedai Ah Hock" });
    expect(chat.telegram).toBe(false);
    expect(await chat.send(b, "Hi", "person")).toMatchObject({ status: "prepared", link: "https://wa.me/60111000005?text=Hi" });
    await expect(chat.makeLink(b)).rejects.toThrow("Telegram is not connected");
    expect((await chat.suppliers())[0]).toMatchObject({ telegram: "off" });
  });

  it("Telegram refusing a message is stored as failed with its reason, and held for the Owner", async () => {
    const { db, b, chat } = await bound();
    const refusing = supplierChatFor(db.as(OWNER), {
      messaging: connectionsFromEnv(TELEGRAM, { fetch: recordingFetch({ status: 403, json: { ok: false, description: "Forbidden: bot was blocked by the user" } }).fetch }).messaging,
      now: () => NOW, shop: "Kedai Ah Hock",
    });
    expect(await refusing.send(b, "Hi", "agent")).toMatchObject({ status: "failed", failure: "Telegram refused: Forbidden: bot was blocked by the user" });
    expect((await chat.conversation(b)).messages.at(-1)).toMatchObject({ status: "failed", failure: "Telegram refused: Forbidden: bot was blocked by the user" });
    expect((await events(db)).at(-1)).toMatchObject({ kind: "held", reason: "Telegram refused: Forbidden: bot was blocked by the user" });
  });

  it("a photo is downloaded at once and kept; a document too large is kept as a Telegram reference with a note", async () => {
    const s = await shop();
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9]);
    const t = chatOn(s.db,
      SENT_OK(70),
      { json: { ok: true, result: { file_id: "AgAD-big", file_size: 6, file_path: "photos/file_12.jpg" } } },
      { bytes: photo },
    );
    await t.chat.receive(start(9001, codeOf((await t.chat.makeLink(s.b)).link)));
    await t.chat.receive(update(9020, { caption: "Delivery note", photo: [{ file_id: "AgAD-small", file_unique_id: "s", file_size: 2 }, { file_id: "AgAD-big", file_unique_id: "b", file_size: 6 }] }));
    await t.chat.receive(update(9021, { document: { file_id: "BQAD-doc", file_unique_id: "d", file_name: "pricelist.pdf", mime_type: "application/pdf", file_size: 9_000_000 } }));

    const [, withPhoto, withDocument] = (await t.chat.conversation(s.b)).messages;
    expect(withPhoto).toMatchObject({ text: "Delivery note", files: [{ kind: "photo", kept: true, mimeType: "image/jpeg", note: null }] });
    expect(await t.chat.file(withPhoto!.files[0]!.id)).toEqual({ fileName: null, mimeType: "image/jpeg", bytes: photo });
    expect(withDocument).toMatchObject({ text: null, files: [{ kind: "document", kept: false, fileName: "pricelist.pdf", note: "The file is 8.6 MB, more than the 3.8 MB Stockvia keeps. Open it in Telegram." }] });
    // Too large by what the update said: not even asked for.
    expect(t.http.calls.filter((c) => c.url.endsWith("/getFile"))).toHaveLength(1);
    expect(MAX_KEPT_FILE_BYTES).toBe(4_000_000);
    expect(await t.chat.file(withDocument!.files[0]!.id)).toBeNull();
    expect((await events(s.db)).at(-2)).toMatchObject({ kind: "received", counts: { messages: 1, files: 1 } });
  });

  it("an adapter that cannot download keeps the file as a reference with a note", async () => {
    const { db, b } = await shop();
    const memory = memoryConnections();
    const { download: _none, ...noDownload } = memory.messaging;
    const chat = supplierChatFor(db.as(OWNER), { messaging: noDownload, now: () => NOW, shop: "Kedai Ah Hock" });
    const code = codeOf((await chat.makeLink(b)).link);
    const memoryUpdate = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
    await chat.receive(memoryUpdate({ updateId: 1, chatId: "42", messageId: "1", text: `/start ${code}`, startCode: code, from: "Mei", sentAt: null, files: [] }));
    await chat.receive(memoryUpdate({ updateId: 2, chatId: "42", messageId: "2", text: null, startCode: null, from: "Mei", sentAt: null, files: [{ kind: "photo", fileId: "P1", fileName: null, mimeType: "image/jpeg", size: 100 }] }));
    expect((await chat.conversation(b)).messages.at(-1)!.files).toMatchObject([{ kind: "photo", kept: false, note: "Kept as a Telegram file only. Open it in Telegram." }]);
  });
});

describe("the webhook is safe to repeat and refuses forgeries", () => {
  it("a repeated update changes nothing: no second message, event or answer", async () => {
    const { db, b } = await shop();
    const { chat, http } = chatOn(db, SENT_OK(70));
    const tap = start(9001, codeOf((await chat.makeLink(b)).link));
    await chat.receive(tap);
    const reply = update(9002, { text: "OK noted" });
    expect(outcome(await chat.receive(reply))).toBe("message");
    const before = { messages: (await chat.conversation(b)).messages.length, events: (await events(db)).length, calls: http.calls.length };

    expect(await chat.receive(reply)).toEqual({ ok: true, outcome: "repeat", supplierId: null });
    expect(await chat.receive(tap)).toEqual({ ok: true, outcome: "repeat", supplierId: null });
    expect({ messages: (await chat.conversation(b)).messages.length, events: (await events(db)).length, calls: http.calls.length }).toEqual(before);
  });

  it("the same update arriving twice at once is kept once", async () => {
    const { db, b } = await shop();
    const { chat } = chatOn(db, SENT_OK(70));
    await chat.receive(start(9001, codeOf((await chat.makeLink(b)).link)));
    const reply = update(9002, { text: "OK noted" });
    const outcomes = (await Promise.all([chat.receive(reply), chat.receive(reply)])).map((r) => r.ok && r.outcome).sort();
    expect(outcomes).toEqual(["message", "repeat"]);
    expect((await chat.conversation(b)).messages.filter((m) => m.direction === "in")).toHaveLength(1);
  });

  it("a wrong secret is refused and nothing is kept", async () => {
    const { db, b } = await shop();
    const { chat } = chatOn(db);
    const forged = { headers: new Headers({ "X-Telegram-Bot-Api-Secret-Token": "guess" }), rawBody: start(9001, "x").rawBody };
    expect(await chat.receive(forged)).toEqual({ ok: false, reason: "Telegram secret token is missing or wrong" });
    expect(await db.as(OWNER).query(`select * from telegram_updates`)).toEqual([]);
    expect((await chat.conversation(b)).messages).toEqual([]);
  });
});

describe("Owner only", () => {
  it("Staff can read no link, chat, message or receipt, and cannot use the chat", async () => {
    const { db, b } = await shop();
    const staff = db.as(STAFF);
    for (const table of ["supplier_link_codes", "supplier_chats", "telegram_updates", "supplier_messages", "supplier_message_files"]) {
      await expect(staff.query(`select * from ${table}`)).rejects.toThrow(/permission denied/);
    }
    const chat = supplierChatFor(staff, { messaging: memoryConnections().messaging, now: () => NOW, shop: "Kedai Ah Hock" });
    await expect(chat.makeLink(b)).rejects.toThrow(/permission denied/);
    await expect(chat.send(b, "Hi", "person")).rejects.toThrow(/permission denied/);
  });

  it("the Owner cannot rewrite or delete a kept message or receipt", async () => {
    const { db, b } = await shop();
    const { chat } = chatOn(db, SENT_OK(70));
    await chat.receive(start(9001, codeOf((await chat.makeLink(b)).link)));
    const o = db.as(OWNER);
    await expect(o.query(`update supplier_messages set body = 'changed'`)).rejects.toThrow(/permission denied/);
    await expect(o.query(`delete from supplier_messages`)).rejects.toThrow(/permission denied/);
    await expect(o.query(`delete from telegram_updates`)).rejects.toThrow(/permission denied/);
  });
});
