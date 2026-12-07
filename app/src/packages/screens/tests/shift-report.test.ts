// The Owner's screens log what the clerk and the Owner do (ticket real-shop/04), and the home page's shift
// report counts it: the sales import, the counter-offer, the reply read and held, the Owner's taps, and the
// minutes the Owner's pages were in the foreground.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDemoStore } from "../demo-store.js";
import { openShopStore, type ShopStore } from "../shop.js";

const choc = "Cocoa House Dark Chocolate 500 g";

const dirs: string[] = [];
const open: ShopStore[] = [];
afterEach(async () => {
  for (const s of open.splice(0)) await s.close().catch(() => undefined);
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("the shift report on the Owner's screens", () => {
  it("counts the evening the Owner and the clerk had", async () => {
    const store = await openDemoStore({ retail: true });
    const owner = store.owner();
    const imported = await owner.importSamplePos();
    const p = owner.purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    const read = await p.readReply(id, { text: "RM17.90 boss. Can send Tuesday." });
    expect(read.ok).toBe(true);
    // Over their first offer: the clerk holds it for the Owner, who agrees to it.
    await p.saveReply(id, { text: "RM17.90 boss. Can send Tuesday.", values: { unitPrice: 17.9, arrivesOn: "2026-12-01", validUntil: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null } });
    await p.agreeAsOwner(id);
    await owner.recordForeground(130, "/owner/quotes");

    const shift = await owner.shift();
    expect(shift.since).toBeNull();
    expect(shift.imported).toEqual({ files: 1, lines: imported.lines });
    expect(shift.countered).toBe(1);
    expect(shift.read).toBe(1);
    expect(shift.held).toMatchObject({ count: 1, items: [{ supplier: "Penang Baking Supply", item: choc, reason: "RM 17.90 is more than their first offer of RM 17.60" }] });
    expect(shift.sent).toBe(1);
    // The import, "sent", the reply the Owner saved, and "agree": four taps; 130 s on the Quotes page = 3 min.
    expect(shift.week).toMatchObject({ taps: 4, measuredMinutes: 3, minutes: 3, baseline: null, cap: 15 });
    await store.close();
  });

  it("logs a price far from the record as held, and the Owner's confirmation of it", async () => {
    const store = await openDemoStore({ retail: true });
    const p = store.owner().purchasing;
    const b = (await p.compare()).items.find((i) => i.item === "Dairy Segar Unsalted Butter 250 g")!;
    const dairy = b.options.find((o) => o.supplier === "Dairy Segar")!.supplierId;
    // RM 95.00 for a 250 g pack: a misread or a typo for RM 9.50.
    const values = { unitPrice: 95, arrivesOn: "2026-12-01", validUntil: "2026-12-06", deliveryFee: 0, freeDeliveryFrom: null, minimumQuantity: null };
    await expect(p.addQuote(b.ingredientId, dairy, { source: "price_list", text: null, values })).rejects.toThrow(/Check the price/);
    const held = (await store.owner().shift()).held;
    expect(held.count).toBe(1);
    expect(held.items[0]).toMatchObject({ supplier: "Dairy Segar", item: "Dairy Segar Unsalted Butter 250 g" });
    expect(held.items[0]!.reason).toMatch(/^Check the price: RM 95.00/);

    await p.addQuote(b.ingredientId, dairy, { source: "price_list", text: null, values, confirmed: true });
    expect((await store.owner().shift()).week.taps).toBe(1);
    await store.close();
  });

  it("keeps the Owner's stated baseline and measures the week against it", async () => {
    const store = await openDemoStore({ retail: true });
    const owner = store.owner();
    await owner.recordForeground(300, "/owner");
    const shift = await owner.setBaseline(47);
    expect(shift.week).toMatchObject({ baseline: 47, minutes: 5, cap: 15, saved: 42 });
    await expect(owner.setBaseline(0)).rejects.toThrow(/minutes/);
    await expect(owner.setBaseline(10_081)).rejects.toThrow(/minutes/);
    await expect(owner.recordForeground(-5, "/owner")).rejects.toThrow(/seconds/);
    await expect(owner.recordForeground(5, "https://elsewhere.example")).rejects.toThrow(/page/);
    await store.close();
  });

  it("keeps the log in the real shop across a restart", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stockvia-shift-"));
    dirs.push(dir);
    let clock = new Date("2026-12-04T00:00:00Z"); // Fri 08:00 in Kuala Lumpur
    const first = await openShopStore({ env: { STOCKVIA_DATA_DIR: dir }, now: () => clock });
    open.push(first);
    await first.owner().recordForeground(90, "/owner");
    await first.owner().setBaseline(40);
    expect((await first.owner().shift()).week).toMatchObject({ measuredMinutes: 2, baseline: 40 });
    await first.close();
    open.splice(open.indexOf(first), 1);

    clock = new Date("2026-12-04T04:00:00Z"); // 12:00, after being away
    const again = await openShopStore({ env: { STOCKVIA_DATA_DIR: dir }, now: () => clock });
    open.push(again);
    const shift = await again.owner().shift();
    expect(shift.since).toBe("2026-12-04T00:00:00.000Z");
    expect(shift.week).toMatchObject({ from: "2026-11-30", measuredMinutes: 2, baseline: 40, saved: 38 });
  });
});
