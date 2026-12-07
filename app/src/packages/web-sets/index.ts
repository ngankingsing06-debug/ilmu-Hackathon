/**
 * Sets on the customer shop (ticket real-shop/10; spec "Sets on the customer shop"): a pair rule the Owner
 * publishes as a two-item set, with a discount within the Owner's limit and the POS key Staff ring it up
 * with. The price is computed here, never by the model or the browser. Owner only.
 */
import type { Session } from "../db/index.js";

/**
 * The set price: the items' total less the discount, rounded UP to the next 10 sen, so the saving never
 * exceeds the discount (RM 31.80 at 5% → RM 30.30, saving RM 1.50). No discount: the total as it is.
 * Computed in whole sen.
 */
export function setPrice(input: { prices: number[]; discountPercent: number }): { total: number; price: number; saving: number } {
  const totalSen = input.prices.reduce((n, p) => n + Math.round(p * 100), 0);
  const basisPoints = Math.round(input.discountPercent * 100);
  if (basisPoints < 0 || basisPoints > 10_000) throw new Error("A discount is between 0 and 100%");
  // total × (1 − d) in sen, rounded up to 10 sen: ceil(totalSen × (10000 − bp) / 100000) × 10, in integers.
  const scaled = totalSen * (10_000 - basisPoints);
  const priceSen = basisPoints === 0 ? totalSen : Math.min(totalSen, Math.ceil(scaled / 100_000) * 10);
  return { total: totalSen / 100, price: priceSen / 100, saving: (totalSen - priceSen) / 100 };
}

/** A POS bundle or discount key: letters and digits first, then letters, digits, spaces and . _ + / - (40 at most). */
export const POS_KEY = /^[A-Za-z0-9][A-Za-z0-9 ._+/-]{0,39}$/;

export interface WebSet {
  id: number;
  a: string;
  b: string;
  itemsTotal: number;
  price: number;
  saving: number;
  discountPercent: number;
  /** The Owner's limit when it was published. */
  capPercent: number;
  /** The rule's numbers when it was published (computed in code). */
  evidence: Record<string, unknown>;
  evidenceText: string;
  /** null: online payment only (Staff cannot ring it up at the counter). */
  posKey: string | null;
  publishedBy: string;
  publishedAt: string;
  unpublishedBy: string | null;
  unpublishedAt: string | null;
  /** A clearance set (ticket real-shop/20): the two items' cost it never goes below, and the near item's date. */
  clearance: Clearance | null;
}

export interface Clearance {
  itemsCost: number;
  /** YYYY-MM-DD: the near-date item's date, the last day the set is on the shop page. */
  sellUntil: string;
}

export interface PublishSet {
  a: string;
  b: string;
  discountPercent: number;
  posKey: string | null;
  evidence: Record<string, unknown>;
  evidenceText: string;
  at: string;
  /**
   * A clearance set (ticket real-shop/20): it may take more off than the Owner's set limit, but its price never
   * goes below `itemsCost`, and it leaves the shop page after `sellUntil`.
   */
  clearance?: Clearance;
}

export interface WebSets {
  /** The most a set may take off, in percent (default 5). */
  cap(): Promise<number>;
  setCap(percent: number): Promise<void>;
  /** Published and not unpublished, newest first. */
  live(): Promise<WebSet[]>;
  /** Every set ever published, newest first. */
  history(): Promise<WebSet[]>;
  publish(input: PublishSet): Promise<WebSet>;
  unpublish(id: number, at: string): Promise<void>;
  /** "Not now": the pair is not offered as a set again. */
  notNow(a: string, b: string, at: string): Promise<void>;
  /** Pairs the Owner said "Not now" to, each as [name, name] in alphabetical order. */
  dismissed(): Promise<[string, string][]>;
}

const money = (n: unknown) => Math.round(Number(n) * 100) / 100;
const iso = (t: unknown) => (t instanceof Date ? t.toISOString() : t === null ? null : new Date(String(t)).toISOString());

export function webSetsFor(session: Session): WebSets {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner publishes sets");
  };
  const read = async (where: string): Promise<WebSet[]> => {
    ownerOnly();
    const rows = await session.query<Record<string, unknown>>(
      `select s.id, a.name as a, b.name as b, s.items_total, s.price, s.discount_percent, s.cap_percent, s.evidence,
              s.evidence_text, s.pos_key, s.published_by, s.published_at, s.unpublished_by, s.unpublished_at,
              s.clearance, s.items_cost, s.sell_until::text as sell_until
       from web_sets s join products a on a.id = s.item_a join products b on b.id = s.item_b
       ${where} order by s.published_at desc, s.id desc`,
    );
    return rows.map((r) => ({
      id: Number(r.id), a: String(r.a), b: String(r.b),
      itemsTotal: money(r.items_total), price: money(r.price), saving: money(Number(r.items_total) - Number(r.price)),
      discountPercent: Number(r.discount_percent), capPercent: Number(r.cap_percent),
      evidence: (typeof r.evidence === "string" ? JSON.parse(r.evidence) : r.evidence) as Record<string, unknown>,
      evidenceText: String(r.evidence_text), posKey: (r.pos_key as string | null) ?? null,
      publishedBy: String(r.published_by), publishedAt: iso(r.published_at)!,
      unpublishedBy: (r.unpublished_by as string | null) ?? null, unpublishedAt: iso(r.unpublished_at),
      clearance: r.clearance === true ? { itemsCost: money(r.items_cost), sellUntil: String(r.sell_until) } : null,
    }));
  };
  const productIds = async (a: string, b: string) => {
    const rows = await session.query<{ id: number; name: string; price: string }>(`select id, name, price from products where name = any($1::text[])`, [[a, b]]);
    const find = (name: string) => {
      const row = rows.find((r) => r.name === name);
      if (!row) throw new Error(`${name} is not in the catalogue`);
      return { id: Number(row.id), price: Number(row.price) };
    };
    return [find(a), find(b)] as const;
  };

  const sets: WebSets = {
    async cap() {
      ownerOnly();
      const [row] = await session.query<{ cap: string }>(`select set_discount_cap as cap from agent_settings where id = 1`);
      return Number(row!.cap);
    },
    async setCap(percent) {
      ownerOnly();
      if (!(percent >= 0 && percent <= 30)) throw new Error("The set discount limit is between 0 and 30%");
      await session.query(`update agent_settings set set_discount_cap = $1 where id = 1`, [Math.round(percent * 100) / 100]);
    },
    live: () => read("where s.unpublished_at is null"),
    history: () => read(""),
    async publish(input) {
      ownerOnly();
      if (input.a === input.b) throw new Error("A set is two different items");
      const posKey = input.posKey?.trim() || null;
      if (posKey !== null && !POS_KEY.test(posKey)) throw new Error("A POS key is letters, digits, spaces and . _ + / - (40 at most)");
      const cap = await sets.cap();
      const clearance = input.clearance ?? null;
      // A clearance set may pass the limit (ticket real-shop/20); never below cost, checked once the price is known.
      if (!(input.discountPercent >= 0) || (clearance === null && input.discountPercent > cap)) throw new Error("The discount is above your limit for sets");
      const [a, b] = await productIds(input.a, input.b);
      if (a.price <= 0 || b.price <= 0) throw new Error("Both items need a selling price");
      const { total, price } = setPrice({ prices: [a.price, b.price], discountPercent: input.discountPercent });
      if (clearance && !(price >= clearance.itemsCost)) throw new Error("A clearance set never goes below cost");
      if (clearance && !/^\d{4}-\d{2}-\d{2}$/.test(clearance.sellUntil)) throw new Error("A clearance set needs its last day");
      const live = await session.query(`select 1 from web_sets where least(item_a, item_b) = least($1::bigint, $2::bigint) and greatest(item_a, item_b) = greatest($1::bigint, $2::bigint) and unpublished_at is null`, [a.id, b.id]);
      if (live.length) throw new Error("This pair is already published as a set");
      const [row] = await session.query<{ id: number }>(
        `insert into web_sets (item_a, item_b, discount_percent, cap_percent, items_total, price, evidence, evidence_text, pos_key, published_by, published_at, clearance, items_cost, sell_until)
         values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14) returning id`,
        [a.id, b.id, input.discountPercent, cap, total, price, JSON.stringify(input.evidence), input.evidenceText.slice(0, 500), posKey, session.actor.name, input.at,
          clearance !== null, clearance?.itemsCost ?? null, clearance?.sellUntil ?? null],
      );
      return (await read(`where s.id = ${Number(row!.id)}`))[0]!;
    },
    async unpublish(id, at) {
      ownerOnly();
      const done = await session.query(`update web_sets set unpublished_by = $2, unpublished_at = $3 where id = $1 and unpublished_at is null returning id`, [id, session.actor.name, at]);
      if (!done.length) throw new Error("This set is not published");
    },
    async notNow(a, b, at) {
      ownerOnly();
      const [x, y] = await productIds(a, b);
      const [low, high] = x.id < y.id ? [x.id, y.id] : [y.id, x.id];
      await session.query(
        `insert into web_set_dismissals (item_a, item_b, dismissed_by, dismissed_at) values ($1, $2, $3, $4) on conflict (item_a, item_b) do nothing`,
        [low, high, session.actor.name, at],
      );
    },
    async dismissed() {
      ownerOnly();
      const rows = await session.query<{ a: string; b: string }>(
        `select a.name as a, b.name as b from web_set_dismissals d join products a on a.id = d.item_a join products b on b.id = d.item_b order by d.dismissed_at`,
      );
      return rows.map((r) => [r.a, r.b].sort() as [string, string]);
    },
  };
  return sets;
}
