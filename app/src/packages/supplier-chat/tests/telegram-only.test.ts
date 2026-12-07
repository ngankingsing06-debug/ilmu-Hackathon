// Suppliers on Telegram only (user 2026-12-07, pic/suppliers-telegram/, ADR-0012). A message to a Supplier who
// has not tapped their link is never a WhatsApp draft: it waits, and goes out on Telegram once they tap.
// Updates are recorded Telegram JSON through the real Telegram adapter, with a recording HTTP stub in place of Telegram.
import { describe, expect, it } from "vitest";
import { connectionsFromEnv } from "../../connections/index.js";
import { recordingFetch, type ScriptedAnswer } from "../../connections/recording-fetch.js";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { stopSwitchFor } from "../../stop-switch/index.js";
import { supplierChatFor } from "../index.js";

const SECRET = "s3cret_token-1";
const TELEGRAM = { TELEGRAM_BOT_TOKEN: "123:ABC", TELEGRAM_BOT_USERNAME: "kedai_bot", TELEGRAM_WEBHOOK_SECRET: SECRET };
const NOW = "2026-12-05T09:00:00+08:00";
const SENT_OK = (id: number): ScriptedAnswer => ({ json: { ok: true, result: { message_id: id } } });

async function shop() {
  const db = await openDb();
  const [c] = await db.as(OWNER).query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Kedai Tepung', '60111000006') returning id`);
  return { db, c: Number(c!.id) };
}

function chatOn(db: Db, ...answers: ScriptedAnswer[]) {
  const http = recordingFetch(...answers);
  const messaging = connectionsFromEnv(TELEGRAM, { fetch: http.fetch }).messaging;
  return { http, chat: supplierChatFor(db.as(OWNER), { messaging, now: () => NOW, shop: "Kedai Ah Hock" }) };
}

const start = (updateId: number, code: string, chatId = 777) => ({
  headers: new Headers({ "X-Telegram-Bot-Api-Secret-Token": SECRET }),
  rawBody: JSON.stringify({
    update_id: updateId,
    message: { message_id: updateId - 9000, from: { id: chatId, is_bot: false, first_name: "Mei" }, chat: { id: chatId, type: "private" }, date: 1796432400, text: `/start ${code}` },
  }),
});
const codeOf = (link: string) => new URL(link).searchParams.get("start")!;
const sentTexts = (calls: { url: string; body: string }[]) => calls.filter((c) => c.url.endsWith("/sendMessage")).map((c) => (JSON.parse(c.body) as { text: string }).text);

describe("Suppliers on Telegram only: messages wait for the link", () => {
  it("a message to a Supplier who has not tapped waits, reaches no port, and is never a WhatsApp draft", async () => {
    const { db, c } = await shop();
    const { chat, http } = chatOn(db);
    const result = await chat.send(c, "Price for 10 × flour 1 kg?", "person");
    expect(result).toMatchObject({ status: "paused", waitsFor: "link", channel: "telegram", link: null });
    expect(http.calls).toHaveLength(0);
    expect((await chat.conversation(c)).messages).toMatchObject([{ direction: "out", status: "paused", waitsFor: "link", by: "owner", channel: "telegram", link: null }]);
    expect((await chat.suppliers())[0]).toMatchObject({ waiting: 1 });
    // Not the stop switch's list: the Owner cannot Send it before they tap.
    expect(await chat.waiting()).toEqual([]);
    await expect(chat.releasePaused(-(await chat.conversation(c)).messages[0]!.id)).rejects.toThrow("no longer waiting");
  });

  it("the link carries no WhatsApp: only the link and the invitation to share any way", async () => {
    const { db, c } = await shop();
    const made = await chatOn(db).chat.makeLink(c);
    expect(made).toEqual({ link: expect.stringMatching(/^https:\/\/t\.me\/kedai_bot\?start=/), invite: expect.stringContaining(made.link) });
  });

  it("when they tap, the welcome goes and then everything waiting for them, oldest first, on Telegram", async () => {
    const { db, c } = await shop();
    const { chat, http } = chatOn(db, SENT_OK(70), SENT_OK(71), SENT_OK(72));
    await chat.send(c, "First: price for flour?", "person");
    await chat.send(c, "Second: and sugar?", "agent");
    const made = await chat.makeLink(c);
    expect(await chat.receive(start(9001, codeOf(made.link)))).toEqual({ ok: true, outcome: "bound", supplierId: c });
    expect(sentTexts(http.calls)).toEqual([expect.stringContaining("Connected."), "First: price for flour?", "Second: and sugar?"]);
    const thread = (await chat.conversation(c)).messages;
    expect(thread.filter((m) => m.status === "paused")).toEqual([]);
    expect(thread.filter((m) => m.direction === "out").map((m) => [m.status, m.by, m.channel])).toEqual([
      ["sent", "agent", "telegram"], ["sent", "owner", "telegram"], ["sent", "agent", "telegram"],
    ]);
    expect((await chat.suppliers())[0]).toMatchObject({ telegram: "connected", waiting: 0 });
  });

  it("when they tap while automatic sending is off, the waiting messages join the Owner's Send-or-Cancel list", async () => {
    const { db, c } = await shop();
    const { chat, http } = chatOn(db);
    await chat.send(c, "Price for flour?", "person");
    await stopSwitchFor(db.as(OWNER)).set(false, NOW);
    const made = await chat.makeLink(c);
    await chat.receive(start(9001, codeOf(made.link)));
    expect(sentTexts(http.calls)).toEqual([]);
    expect(await chat.waiting()).toMatchObject([{ supplierId: c, text: "Price for flour?" }]);
    expect((await chat.conversation(c)).messages).toMatchObject([{ status: "paused", waitsFor: "switch", by: "owner" }]);
  });

  it("the Owner can cancel a message that waits for the link", async () => {
    const { db, c } = await shop();
    const { chat } = chatOn(db);
    await chat.send(c, "Price for flour?", "person");
    await chat.cancelPaused(-(await chat.conversation(c)).messages[0]!.id);
    expect((await chat.conversation(c)).messages).toEqual([]);
    expect((await chat.suppliers())[0]).toMatchObject({ waiting: 0 });
  });

  it("without a bot every message waits too: nothing is prepared for WhatsApp", async () => {
    const { db, c } = await shop();
    const chat = supplierChatFor(db.as(OWNER), { messaging: connectionsFromEnv({}).messaging, now: () => NOW, shop: "Kedai Ah Hock" });
    expect(await chat.send(c, "Hi", "person")).toMatchObject({ status: "paused", waitsFor: "link", link: null });
  });
});
