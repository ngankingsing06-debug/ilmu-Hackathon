import { openDb, type Db } from "../../packages/db/index";
import { openBakery, type Bakery } from "../../packages/day/index";
import { DEMO_SHOP, seedDemoShop } from "../../packages/demo-shop/index";
import { mockVision } from "../../packages/vision/mock";

/** One record of a POS CSV import, kept for the import history screen. */
export interface ImportRun {
  id: string;
  startedAt: string;
  finishedAt: string;
  imported: number;
  duplicates: number;
  unmapped: number;
  skipped: number;
  changed: number;
  issues: { row?: number; item?: string; reason: string }[];
  coverage?: { from: string; to: string };
}

/** One visitor's demo shop: its own database, cloned from the seeded template. */
export interface ShopStore {
  db: Db;
  store: Bakery;
  today: string;
  runs: ImportRun[];
  /** Answers worth keeping until the next change (the 8-week analyses take a moment). */
  memo: Map<string, Promise<unknown>>;
}

/** Every change clears the memo, so no read shows data from before it. */
export function remember<T>(shop: ShopStore, key: string, compute: () => Promise<T>): Promise<T> {
  let value = shop.memo.get(key) as Promise<T> | undefined;
  if (!value) {
    value = compute();
    shop.memo.set(key, value);
    value.catch(() => shop.memo.delete(key));
  }
  return value;
}

/** All demo shops are in use: try again in a minute. */
export class ShopsBusy extends Error {
  constructor() {
    super("Every demo shop is in use right now. Try again in a minute.");
  }
}

type Box = { shop: Promise<ShopStore>; usedAt: number; inflight: number; dropped: boolean };

const MAX = Math.max(1, Number(process.env.RETAIL_SANDBOXES) || 3);
const IDLE_MS = Math.max(1, Number(process.env.DEMO_IDLE_SECONDS) || 60) * 1000;

const holder = globalThis as typeof globalThis & {
  stockviaTemplate?: Promise<ShopStore>;
  stockviaShops?: Map<string, Box>;
};

const shopOn = (db: Db): ShopStore => ({ db, store: openBakery({ db, vision: mockVision({}), name: DEMO_SHOP.name }), today: DEMO_SHOP.today, runs: [], memo: new Map() });

/**
 * The seeded shop, made once per process and only ever read and cloned, never changed. Its memo is
 * primed with the slow analyses: every clone starts identical, so it starts with the same answers.
 */
function template(prime?: (shop: ShopStore) => Promise<void>): Promise<ShopStore> {
  return (holder.stockviaTemplate ??= (async () => {
    const db = await openDb();
    await seedDemoShop(db);
    const shop = shopOn(db);
    await prime?.(shop).catch(() => shop.memo.clear());
    return shop;
  })().catch((e) => {
    holder.stockviaTemplate = undefined;
    throw e;
  }));
}

/** Seed (and prime) now, so the first visitor does not wait for it. */
export function warmUp(prime?: (shop: ShopStore) => Promise<void>): void {
  void template(prime).catch(() => {});
}

async function fresh(): Promise<ShopStore> {
  const seeded = await template();
  const shop = shopOn(await seeded.db.clone!());
  // The answers are shared read-only: readers build new rows from them and never change them.
  for (const [key, value] of seeded.memo) shop.memo.set(key, value);
  return shop;
}

const shops = () => (holder.stockviaShops ??= new Map());

function closeIfDone(box: Box) {
  if (box.dropped && box.inflight === 0) void box.shop.then((s) => s.db.close()).catch(() => {});
}

/**
 * Run `work` on the visitor's shop. `create`: a new visit from the sign-in page makes one, dropping
 * the shop left alone longest if all places are taken (only after IDLE_MS without a request).
 * Returns null for a visitor without a shop (never signed in, or theirs was dropped).
 */
export async function withShop<T>(visitor: string, work: (shop: ShopStore) => Promise<T>, create = false): Promise<T | null> {
  const all = shops();
  let box = all.get(visitor);
  if (!box) {
    if (!create) return null;
    while (all.size >= MAX) {
      const now = Date.now();
      const idle = [...all.entries()].filter(([, b]) => b.inflight === 0 && now - b.usedAt >= IDLE_MS).sort((a, b) => a[1].usedAt - b[1].usedAt);
      if (!idle.length) throw new ShopsBusy();
      const [id, oldest] = idle[0]!;
      all.delete(id);
      oldest.dropped = true;
      closeIfDone(oldest);
    }
    const made: Box = { shop: fresh(), usedAt: Date.now(), inflight: 0, dropped: false };
    made.shop.catch(() => {
      if (all.get(visitor) === made) all.delete(visitor);
    });
    all.set(visitor, made);
    box = made;
  }
  box.usedAt = Date.now();
  box.inflight++;
  try {
    return await work(await box.shop);
  } finally {
    box.inflight--;
    closeIfDone(box);
  }
}

/** Throw the visitor's changes away: their next request starts from the seed again. */
export async function resetShop(visitor: string): Promise<void> {
  const box = shops().get(visitor);
  if (!box) return;
  shops().delete(visitor);
  box.dropped = true;
  closeIfDone(box);
}
