import type { Session } from "../../db/index.js";
import { POS_KEY } from "../../web-sets/index.js";
import type { Confirmation, FestivalKey } from "../calendar.js";
import type { RecipeSource } from "../recipes.js";
import { kitAvailability, kitPrice, type AvailabilityRow, type KitPlan, type ShopItem, type Unit } from "./plan.js";

export interface PublishedKitItem {
  position: number;
  productId: number;
  name: string;
  ingredient: string;
  role: "ingredient" | "tool" | "packaging";
  need: { amount: number; unit: Unit };
  packs: number;
  unitPrice: number;
  how: "matched" | "swapped" | "proposed";
}

export interface PublishedKit {
  id: number;
  festival: FestivalKey;
  festivalDay: string;
  title: string;
  recipeKey: string;
  source: RecipeSource;
  batch: number;
  batchUnit: "pieces" | "cakes";
  alsoNeed: { name: string; amount: number; unit: Unit }[];
  discountPercent: number;
  capPercent: number;
  itemsTotal: number;
  price: number;
  saving: number;
  expectedKits: number;
  posKey: string | null;
  items: PublishedKitItem[];
  publishedBy: string;
  publishedAt: string;
  unpublishedAt: string | null;
}

export interface PublishKit {
  festival: FestivalKey;
  festivalDay: string;
  plan: KitPlan;
  source: RecipeSource;
  discountPercent: number;
  posKey: string | null;
  expectedKits: number;
  at: string;
}

export interface FestivalKitStore {
  /** The Owner's confirmed (or entered) dates for moon-sighted festivals. */
  confirmations(): Promise<Confirmation[]>;
  confirmDate(input: { festival: "raya" | "haji" | "deepavali"; year: number; day1: string; at: string }): Promise<void>;
  /** The Owner's discount limit (the same as for sets). */
  cap(): Promise<number>;
  /** What the shop sells: products with a selling price, POS bundles left out. */
  catalogue(): Promise<ShopItem[]>;
  /** Projected stock, buffer and online holds per product (ticket 11's snapshot). */
  availability(now: string): Promise<AvailabilityRow[]>;
  live(): Promise<PublishedKit[]>;
  history(): Promise<PublishedKit[]>;
  /** Re-prices from today's catalogue, checks every item's availability, the cap and the Owner's confirmations. */
  publish(input: PublishKit): Promise<PublishedKit>;
  unpublish(id: number, at: string): Promise<void>;
}

const money = (n: unknown) => Math.round(Number(n) * 100) / 100;
const iso = (t: unknown) => (t instanceof Date ? t.toISOString() : t === null || t === undefined ? null : new Date(String(t)).toISOString());
const date = (t: unknown) => (t instanceof Date ? t.toISOString().slice(0, 10) : String(t).slice(0, 10));
const json = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const dayIn = (at: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date(at));

export function festivalKitsFor(session: Session): FestivalKitStore {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner manages Festival Kits");
  };

  const read = async (where: string): Promise<PublishedKit[]> => {
    ownerOnly();
    const kits = await session.query<Record<string, unknown>>(`select * from festival_kits ${where} order by festival_day, published_at desc, id desc`);
    if (!kits.length) return [];
    const items = await session.query<Record<string, unknown>>(
      `select i.*, p.name from festival_kit_items i join products p on p.id = i.product_id where i.kit_id = any($1::bigint[]) order by i.kit_id, i.position`,
      [kits.map((k) => Number(k.id))],
    );
    return kits.map((k) => ({
      id: Number(k.id), festival: k.festival as FestivalKey, festivalDay: date(k.festival_day), title: String(k.title), recipeKey: String(k.recipe_key),
      source: { kind: k.source_kind as "team" | "web", url: (k.source_url as string | null) ?? null, label: String(k.source_label) },
      batch: Number(k.batch_size), batchUnit: k.batch_unit as "pieces" | "cakes", alsoNeed: json(k.also_need),
      discountPercent: Number(k.discount_percent), capPercent: Number(k.cap_percent), itemsTotal: money(k.items_total), price: money(k.price),
      saving: money(Number(k.items_total) - Number(k.price)), expectedKits: Number(k.expected_kits), posKey: (k.pos_key as string | null) ?? null,
      items: items.filter((i) => Number(i.kit_id) === Number(k.id)).map((i) => ({
        position: Number(i.position), productId: Number(i.product_id), name: String(i.name), ingredient: String(i.ingredient), role: i.role as PublishedKitItem["role"],
        need: { amount: Number(i.need_amount), unit: i.need_unit as Unit }, packs: Number(i.packs), unitPrice: money(i.unit_price), how: i.how as PublishedKitItem["how"],
      })),
      publishedBy: String(k.published_by), publishedAt: iso(k.published_at)!, unpublishedAt: iso(k.unpublished_at),
    }));
  };

  const store: FestivalKitStore = {
    async confirmations() {
      ownerOnly();
      const rows = await session.query<{ festival: FestivalKey; year: number; day1: unknown; confirmed_by: string; confirmed_at: unknown }>(`select * from festival_dates order by year, festival`);
      return rows.map((r) => ({ festival: r.festival, year: Number(r.year), day1: date(r.day1), by: r.confirmed_by, at: iso(r.confirmed_at)! }));
    },

    async confirmDate({ festival, year, day1, at }) {
      ownerOnly();
      if (!["raya", "haji", "deepavali"].includes(festival)) throw new Error("Only Raya, Haji and Deepavali dates are confirmed by hand");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day1) || Number(day1.slice(0, 4)) !== year) throw new Error("Enter a date in that year");
      await session.query(
        `insert into festival_dates (festival, year, day1, confirmed_by, confirmed_at) values ($1, $2, $3::date, $4, $5)
         on conflict (festival, year) do update set day1 = excluded.day1, confirmed_by = excluded.confirmed_by, confirmed_at = excluded.confirmed_at`,
        [festival, year, day1, session.actor.name, at],
      );
    },

    async cap() {
      ownerOnly();
      const [row] = await session.query<{ cap: string }>(`select set_discount_cap as cap from agent_settings where id = 1`);
      return Number(row!.cap);
    },

    async catalogue() {
      ownerOnly();
      const rows = await session.query<{ id: number; name: string; category: string | null; price: string }>(
        `select id, name, category, price from products where price > 0 and coalesce(category, '') <> 'Bundles' order by id`,
      );
      return rows.map((r) => ({ id: Number(r.id), name: r.name, category: r.category, price: money(r.price) }));
    },

    async availability(now) {
      ownerOnly();
      const rows = await session.query<{ product_id: number; projected: string; buffer: string; held: string | null }>(
        `select a.product_id, a.projected, a.buffer, r.held
         from web_availability a join web_products w on w.product_id = a.product_id and w.listed
         left join online_reserved($1::timestamptz) r on r.product_id = a.product_id`,
        [now],
      );
      return rows.map((r) => ({ productId: Number(r.product_id), projected: Number(r.projected), buffer: Number(r.buffer), held: Number(r.held ?? 0) }));
    },

    live: () => read("where unpublished_at is null"),
    history: () => read(""),

    async publish(input) {
      ownerOnly();
      const { plan } = input;
      if (!plan.lines.length) throw new Error("A kit needs at least one item the shop sells");
      const unconfirmed = plan.lines.filter((l) => !l.confirmed).map((l) => l.ingredient);
      if (unconfirmed.length) throw new Error(`Confirm the suggested product for ${unconfirmed.join(", ")} first`);
      if (!(input.festivalDay > dayIn(input.at))) throw new Error("That festival has already started");
      const posKey = input.posKey?.trim() || null;
      if (posKey !== null && !POS_KEY.test(posKey)) throw new Error("A POS key is letters, digits, spaces and . _ + / - (40 at most)");
      if (!(Number.isInteger(input.expectedKits) && input.expectedKits >= 0 && input.expectedKits <= 10_000)) throw new Error("Expected kits is a whole number from 0 to 10000");
      const cap = await store.cap();
      if (!(input.discountPercent >= 0) || input.discountPercent > cap) throw new Error("The discount is above your limit for sets");
      // Today's prices, not the ones the screen had.
      const today = new Map((await store.catalogue()).map((p) => [p.id, p]));
      const lines = plan.lines.map((l) => {
        const p = today.get(l.product.id);
        if (!p) throw new Error(`${l.product.name} is no longer sold`);
        return { ...l, product: p };
      });
      const short = kitAvailability(lines, await store.availability(input.at));
      if (!short.offered) throw new Error(`Not enough above the buffer to offer the kit: ${short.short.map((s) => s.name).join(", ")}`);
      const { total, price } = kitPrice({ lines: lines.map((l) => ({ productId: l.product.id, packs: l.packs, unitPrice: l.product.price })), discountPercent: input.discountPercent });
      const id = await session.transaction(async (tx) => {
        const [row] = await tx.query<{ id: number }>(
          `insert into festival_kits (festival, festival_day, title, recipe_key, source_kind, source_url, source_label, batch_size, batch_unit, also_need,
                                      discount_percent, cap_percent, items_total, price, expected_kits, pos_key, published_by, published_at)
           values ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15, $16, $17, $18) returning id`,
          [input.festival, input.festivalDay, plan.title.slice(0, 80), plan.recipe.slice(0, 60), input.source.kind, input.source.url, input.source.label.slice(0, 100),
           plan.batch, plan.batchUnit, JSON.stringify(plan.alsoNeed), input.discountPercent, cap, total, price, input.expectedKits, posKey, session.actor.name, input.at],
        );
        for (const [n, l] of lines.entries()) {
          await tx.query(
            `insert into festival_kit_items (kit_id, position, product_id, ingredient, role, need_amount, need_unit, packs, unit_price, how)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [row!.id, n + 1, l.product.id, l.ingredient.slice(0, 60), l.role, l.need.amount, l.need.unit, l.packs, l.product.price, l.how],
          );
        }
        return Number(row!.id);
      });
      return (await read(`where id = ${id}`))[0]!;
    },

    async unpublish(id, at) {
      ownerOnly();
      const done = await session.query(`update festival_kits set unpublished_by = $2, unpublished_at = $3 where id = $1 and unpublished_at is null returning id`, [id, session.actor.name, at]);
      if (!done.length) throw new Error("This kit is not on the shop page");
    },
  };
  return store;
}
