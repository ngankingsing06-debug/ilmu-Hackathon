// The stop switch (ticket real-shop/06, ADR-0012): "Automatic sending" off pauses every message Stockvia
// would send on its own, checked where a message reaches the port. The Owner's own messages still go.
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { stopSwitchFor } from "../../stop-switch/index.js";
import { supplierChatFor } from "../index.js";

const NOW = "2026-12-05T09:00:00+08:00";
const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });

async function shop() {
  const db = await openDb();
  const [b] = await db.as(OWNER).query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Bake Mart KL', '60111000005') returning id`);
  // They tapped their Telegram link already: until then every message waits for the tap (telegram-only.test.ts).
  await db.as(OWNER).query(`insert into supplier_chats (supplier_id, chat_id, tapped_by, bound_at) values ($1, '41', 'Ah Seng', $2)`, [b!.id, NOW]);
  const ports = memoryConnections();
  const chat = supplierChatFor(db.as(OWNER), { messaging: ports.messaging, now: () => NOW, shop: "Kedai Ah Hock" });
  return { db, b: Number(b!.id), ports, chat, sends: () => ports.calls.filter((c) => c.method === "send") };
}

describe("the stop switch at the send point", () => {
  it("is on by default; off, the agent's message reaches no port and waits, and the hold is logged", async () => {
    const { db, b, chat, sends } = await shop();
    const stop = stopSwitchFor(db.as(OWNER));
    expect(await stop.state()).toEqual({ automatic: true, changedAt: null });
    await stop.set(false, NOW);

    const sent = await chat.send(b, "Price for 24 butter?", "agent");
    expect(sent.status).toBe("paused");
    expect(sends()).toEqual([]);
    expect((await chat.conversation(b)).messages).toMatchObject([{ direction: "out", status: "paused", by: "agent", text: "Price for 24 butter?" }]);
    const log = await agentEventsFor(db.as(OWNER)).list({ from: "2026-12-01T00:00:00Z", to: "2026-12-31T00:00:00Z" });
    expect(log.map((e) => [e.kind, e.actor, e.reason])).toEqual([
      ["owner_tap", "owner", "Automatic sending off"],
      ["held", "agent", "Automatic sending is off: this message waits until you turn it on"],
    ]);
  });

  it("off, the Owner's own message still goes; on again, nothing goes by itself: each waiting message is Send or Cancel", async () => {
    const { db, b, chat, sends } = await shop();
    const stop = stopSwitchFor(db.as(OWNER));
    await stop.set(false, NOW);
    const first = await chat.send(b, "first", "agent");
    const second = await chat.send(b, "second", "agent");
    expect((await chat.send(b, "From the Owner", "person")).status).toBe("sent");
    expect(sends().map((c) => c.args[1])).toEqual(["From the Owner"]);

    await stop.set(true, NOW);
    // On again (ADR-0014): the waiting messages are listed for the Owner, and none went out by itself.
    expect((await chat.waiting()).map((w) => [w.id, w.supplier, w.text])).toEqual([[first.id, "Bake Mart KL", "first"], [second.id, "Bake Mart KL", "second"]]);
    expect(sends().map((c) => c.args[1])).toEqual(["From the Owner"]);

    expect((await chat.releasePaused(first.id)).status).toBe("sent");
    await expect(chat.releasePaused(first.id)).rejects.toThrow("no longer waiting");
    await chat.cancelPaused(second.id);
    await expect(chat.releasePaused(second.id)).rejects.toThrow("no longer waiting");
    expect(await chat.waiting()).toEqual([]);
    expect(sends().map((c) => c.args[1])).toEqual(["From the Owner", "first"]);
    const thread = (await chat.conversation(b)).messages;
    expect(thread.map((m) => [m.text, m.status])).toEqual([["From the Owner", "sent"], ["first", "sent"]]);
  });

  it("while off, releasing sends nothing, and the bot does not answer a tap by itself", async () => {
    const { db, b, chat, sends } = await shop();
    await stopSwitchFor(db.as(OWNER)).set(false, NOW);
    const waiting = await chat.send(b, "waiting", "agent");
    await expect(chat.releasePaused(waiting.id)).rejects.toThrow("Automatic sending is off");
    const code = new URL((await chat.makeLink(b)).link).searchParams.get("start")!;
    expect(await chat.receive(hook({ updateId: 1, chatId: "42", messageId: "1", text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] })))
      .toEqual({ ok: true, outcome: "bound", supplierId: b });
    expect(sends()).toEqual([]);
  });

  it("is the Owner's: Staff can neither read nor change it", async () => {
    const { db } = await shop();
    await expect(stopSwitchFor(db.as(STAFF)).state()).rejects.toThrow(/permission denied/);
    await expect(stopSwitchFor(db.as(STAFF)).set(false, NOW)).rejects.toThrow(/permission denied/);
  });
});
