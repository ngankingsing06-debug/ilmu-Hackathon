/**
 * Festival Kits on the customer page (ticket real-shop/15), as `rotipilot_customer_web`: live kits up to their
 * festival, each item at today's price with whether it can be ordered now (never a count). A kit with any item
 * below its availability buffer is not offered. The customer unticks what they already have; `shopKitPrice`
 * (pure, also used in the browser) gives the price, and the order function prices it again from the database.
 */
import { CUSTOMER_WEB, type Db } from "../db/index.js";
import type { FestivalKey } from "./calendar.js";
import { shopKitPrice } from "./price.js";

export interface ShopKitItem {
  productId: number;
  name: string;
  ingredient: string;
  role: "ingredient" | "tool" | "packaging";
  need: { amount: number; unit: "g" | "ml" | "pc" };
  packs: number;
  price: number;
  available: boolean;
}

export interface ShopKit {
  id: number;
  festival: FestivalKey;
  festivalDay: string;
  title: string;
  source: { label: string; url: string | null };
  batch: number;
  batchUnit: "pieces" | "cakes";
  alsoNeed: { name: string; amount: number; unit: "g" | "ml" | "pc" }[];
  discountPercent: number;
  /** It has a POS key: Staff can ring it up, so it can be reserved for pickup or the door. */
  atCounter: boolean;
  items: ShopKitItem[];
  /** With every item ticked. */
  total: number;
  price: number;
  saving: number;
}

export { shopKitPrice };

const money = (n: unknown) => Math.round(Number(n) * 100) / 100;

export function kitFrontFor(db: Db, options: { now: () => string }) {
  const web = db.as(CUSTOMER_WEB);
  async function all(): Promise<ShopKit[]> {
    const [row] = await web.query<{ kits: unknown }>(`select web_festival_kits($1::timestamptz) as kits`, [options.now()]);
    const raw = (typeof row!.kits === "string" ? JSON.parse(row!.kits) : row!.kits) as Record<string, unknown>[];
    return raw.flatMap((k): ShopKit[] => {
      const items = ((k.items as Record<string, unknown>[] | null) ?? []).map((i): ShopKitItem => ({
        productId: Number(i.productId), name: String(i.name), ingredient: String(i.ingredient), role: i.role as ShopKitItem["role"],
        need: { amount: Number(i.needAmount), unit: i.needUnit as ShopKitItem["need"]["unit"] }, packs: Number(i.packs), price: money(i.price), available: i.available === true,
      }));
      // Not offered when any item is below its buffer (or off the page).
      if (!items.length || items.some((i) => !i.available)) return [];
      const kit = {
        id: Number(k.id), festival: k.festival as FestivalKey, festivalDay: String(k.festivalDay).slice(0, 10), title: String(k.title),
        source: { label: String(k.sourceLabel), url: (k.sourceUrl as string | null) ?? null }, batch: Number(k.batch), batchUnit: k.batchUnit as ShopKit["batchUnit"],
        alsoNeed: (k.alsoNeed as ShopKit["alsoNeed"]) ?? [], discountPercent: Number(k.discountPercent), atCounter: k.atCounter === true, items,
      };
      return [{ ...kit, ...shopKitPrice(kit) }];
    });
  }
  return {
    /** Kits offered now, soonest festival first. */
    kits: all,
    async kit(id: number): Promise<ShopKit | null> {
      return (await all()).find((k) => k.id === id) ?? null;
    },
  };
}

export type KitFront = ReturnType<typeof kitFrontFor>;
