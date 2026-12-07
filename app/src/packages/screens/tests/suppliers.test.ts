// Manage → Suppliers and a Supplier's conversation at the store seam (ticket real-shop/05). Without a bot no
// Supplier is reachable: a message waits (Telegram only since 2026-12-07, never a WhatsApp draft). The shop
// with a bot (in-memory messaging here) binds a tapped link and shows the conversation, kept across a restart.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { memoryConnections } from "../../connections/memory.js";
import { openDb, OWNER } from "../../db/index.js";
import { openDemoStore } from "../demo-store.js";
import { openShopStore } from "../shop.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const memoryHook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });

describe("the Suppliers screens", () => {
  it("with no bot every Supplier is off Telegram and a message waits, never sent and never a WhatsApp draft", async () => {
    const store = await openDemoStore({ retail: true });
    const { telegram, suppliers } = await store.owner().suppliers.list();
    expect(telegram).toBe(false);
    expect(suppliers.length).toBeGreaterThan(0);
    expect(suppliers.every((s) => s.telegram === "off")).toBe(true);
    const first = suppliers[0]!;
    const sent = await store.owner().suppliers.send(first.id, "Price for flour?");
    expect(sent).toMatchObject({ status: "paused", waitsFor: "link", link: null });
    expect((await store.owner().suppliers.conversation(first.id)).messages).toMatchObject([{ status: "paused", waitsFor: "link", by: "owner", text: "Price for flour?" }]);
    expect((await store.owner().suppliers.list()).suppliers[0]).toMatchObject({ waiting: 1 });
    await expect(store.owner().suppliers.makeLink(first.id)).rejects.toThrow("Telegram is not connected");
    await store.close();
  });

  it("in the shop, a tapped link shows as Telegram ✓ and the conversation survives a restart", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stockvia-suppliers-"));
    dirs.push(dir);
    const first = await openDb({ dataDir: dir });
    const [row] = await first.as(OWNER).query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Bake Mart KL', '60111000005', 3) returning id`);
    const id = Number(row!.id);
    const now = () => new Date("2026-12-05T01:00:00Z");
    const shop = await openShopStore({ db: first, now, messaging: memoryConnections().messaging });
    const made = await shop.owner().suppliers.makeLink(id);
    expect((await shop.owner().suppliers.list()).suppliers).toMatchObject([{ name: "Bake Mart KL", telegram: "link-made", leadDays: 3 }]);
    const code = new URL(made.link).searchParams.get("start")!;
    expect(await shop.telegram.receive(memoryHook({ updateId: 1, chatId: "42", messageId: "1", text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] })))
      .toEqual({ ok: true, outcome: "bound", supplierId: id });
    await shop.telegram.receive(memoryHook({ updateId: 2, chatId: "42", messageId: "2", text: "Butter RM9.20", startCode: null, from: "Ah Seng", sentAt: "2026-12-05T01:05:00Z", files: [] }));
    await shop.close();

    const again = await openShopStore({ db: await openDb({ dataDir: dir }), now, messaging: memoryConnections().messaging });
    expect((await again.owner().suppliers.list()).suppliers).toMatchObject([{ telegram: "connected", tappedBy: "Ah Seng" }]);
    const thread = await again.owner().suppliers.conversation(id);
    expect(thread.messages.map((m) => [m.direction, m.by, m.text])).toEqual([
      ["out", "agent", "Connected. Stockvia will send you quote requests and orders here. Reply here as you would on WhatsApp."],
      ["in", "supplier", "Butter RM9.20"],
    ]);
    await again.close();
  });
});
