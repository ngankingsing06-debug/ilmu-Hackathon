// The real shop's store (ticket real-shop/01): a durable database, the real clock, no demo seed, and
// the Owner's memory kept in Postgres so it survives a restart (a Vercel function instance comes and goes).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openShopStore, type ShopStore } from "../shop.js";

const dirs: string[] = [];
const open: ShopStore[] = [];
afterEach(async () => {
  for (const s of open.splice(0)) await s.close().catch(() => undefined);
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const freshDir = () => {
  const d = mkdtempSync(path.join(tmpdir(), "stockvia-shop-"));
  dirs.push(d);
  return d;
};
const shopOn = async (dir: string, now?: () => Date) => {
  const store = await openShopStore({ env: { STOCKVIA_DATA_DIR: dir }, now });
  open.push(store);
  return store;
};

describe("the shop store", () => {
  it("keeps the Owner's memory across a restart", async () => {
    const dir = freshDir();
    const first = await shopOn(dir);
    await first.owner().setLanguage("ms");
    await first.close();
    open.splice(open.indexOf(first), 1);

    const again = await shopOn(dir);
    expect(await again.owner().language()).toBe("ms");
  });

  it("refuses the later of two requests that change the same memory at once, and keeps the first", async () => {
    // Two function instances on one database: each request reads the memory, then writes what it changed.
    const store = await shopOn(freshDir());
    const first = store.owner();
    const second = store.owner();
    expect(await first.language()).toBe("en");
    expect(await second.language()).toBe("en");

    await first.setLanguage("ms");
    await expect(second.setLanguage("zh")).rejects.toThrow(/changed this at the same time/);
    expect(await store.owner().language()).toBe("ms");

    // Again, now that the memory has been written once (a later write, not the first).
    const third = store.owner();
    const fourth = store.owner();
    await Promise.all([third.language(), fourth.language()]);
    await third.setLanguage("zh");
    await expect(fourth.setLanguage("en")).rejects.toThrow(/changed this at the same time/);
    expect(await store.owner().language()).toBe("zh");
  });

  it("runs on Malaysia's clock and starts empty, with no sample shop", async () => {
    // 17:30 UTC on 5 Dec is 01:30 on 6 Dec in Kuala Lumpur.
    const store = await shopOn(freshDir(), () => new Date("2026-12-05T17:30:00Z"));
    expect(store.today).toBe("2026-12-06");
    expect(await store.owner().home()).toEqual({ bakeryName: "Stockvia", today: "2026-12-06" });
    expect(await store.owner().workspace.catalog()).toEqual([]);
    expect((await store.staff("Aina").home()).today).toBe("2026-12-06");
  });

  it("refuses the demo's sample POS export, and lists no import attempt for it", async () => {
    const store = await shopOn(freshDir());
    await expect(store.owner().importSamplePos()).rejects.toThrow("The sample POS export is only in the demo");
    expect((await store.owner().workspace.integration()).attempts).toEqual([]);
  });

  it("lets two requests write the same change at once", async () => {
    const store = await shopOn(freshDir());
    const first = store.owner();
    const second = store.owner();
    await Promise.all([first.language(), second.language()]);

    await first.setLanguage("zh");
    await second.setLanguage("zh");
    expect(await store.owner().language()).toBe("zh");
  });
});
