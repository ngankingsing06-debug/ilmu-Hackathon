import { CUSTOMER_WEB, type Db } from "../../db/index.js";
import { kitFrontFor, shopKitPrice } from "../../festival-kits/front.js";
import { iso, json, money, orderDelivery, text } from "./read.js";
import { newOrderToken, ORDER_TOKEN, pickupCode, sha256 } from "./token.js";
import type { Band, Cart, CartLine, CartView, DoorOptions, MyOrder, Placed, PlaceOrder, ShopInfo, ShopProduct, ShopSet } from "./types.js";

/**
 * The customer page's side (ticket real-shop/11). Every statement runs as `rotipilot_customer_web`, which has
 * no table grant: it reads the published sets view and calls the functions of migration 0031. So even a bug
 * here cannot read a cost, a Supplier, another customer or another order.
 */
export interface ShopFront {
  info(): Promise<ShopInfo>;
  catalogue(): Promise<{ products: ShopProduct[]; sets: ShopSet[] }>;
  /** The cart as the page shows it (for display: the order function prices it again). Unknown entries are dropped. */
  cartView(cart: Cart): Promise<CartView>;
  /** Until when a pickup order placed now is held ("7:00 pm today"); null when the shop has no opening hours soon. */
  pickupHold(): Promise<string | null>;
  /** The shop's own delivery for a postcode; null outside its area. */
  doorOptions(postcode: string): Promise<DoorOptions | null>;
  place(input: PlaceOrder): Promise<Placed>;
  /** My order, by the private token. null for a token that names no order. */
  order(token: string): Promise<MyOrder | null>;
  cancel(token: string): Promise<MyOrder>;
  /**
   * The customer's order alerts (grilling-log Q56) for one browser, by the order's token: "state", "on" or "off".
   * `subscription` was already checked as a known push service's (packages/push parsePushSubscription). Returns on/off.
   */
  alerts(token: string, action: "state" | "on" | "off", subscription: { endpoint: string; p256dh: string; auth: string }, locale: string): Promise<boolean>;
}

const ORDERABLE: Band[] = ["in_stock", "few", "same_day"];

export function shopFrontFor(db: Db, options: { now: () => string; codeSecret: string }): ShopFront {
  const web = db.as(CUSTOMER_WEB);

  const myOrder = (raw: unknown, tokenHash: string): MyOrder => {
    const o = json<Record<string, unknown>>(raw);
    const slot = o.slot as MyOrder["slot"];
    return {
      orderNumber: String(o.orderNumber), kind: o.kind as MyOrder["kind"], status: o.status as MyOrder["status"],
      reason: (o.reason as MyOrder["reason"]) ?? null, pickupCode: pickupCode(options.codeSecret, tokenHash),
      placedAt: iso(o.placedAt)!, holdUntil: iso(o.holdUntil)!, setAsideAt: iso(o.setAsideAt), setAsideBy: text(o.setAsideBy),
      shortNote: text(o.shortNote), needsCall: o.needsCall === true, calledAt: iso(o.calledAt), outAt: iso(o.outAt),
      paidAt: iso(o.paidAt), closedAt: iso(o.closedAt), slot: slot ?? null, paidOnline: o.tender === "online",
      lines: (o.lines as { name: string; quantity: number; lineTotal: number; inSet: boolean }[]).map((l) => ({ name: l.name, quantity: Number(l.quantity), lineTotal: money(l.lineTotal), inSet: l.inSet === true })),
      itemsTotal: money(o.itemsTotal), saving: money(o.saving), deliveryFee: money(o.deliveryFee), total: money(o.total),
      delivery: orderDelivery(o.delivery), packedAt: iso(o.packedAt), riderLink: text(o.riderLink), tracking: text(o.tracking),
      refund: o.refund ? { amount: money((o.refund as { amount: unknown }).amount), at: iso((o.refund as { at: unknown }).at)!, way: (o.refund as { way: "hitpay" | "bank_transfer" }).way } : null,
      refundDue: o.refundDue == null ? null : money(o.refundDue),
    };
  };

  const front: ShopFront = {
    async info() {
      const [row] = await web.query<{ shop: unknown }>(`select web_shop() as shop`);
      const s = json<ShopInfo>(row!.shop);
      return { ...s, zones: s.zones.map((z) => ({ ...z, fee: money(z.fee) })) };
    },

    async catalogue() {
      const [rows, published] = await Promise.all([
        web.query<{ product_id: number; name: string; category: string | null; price: number; photo: string | null; chilled: boolean; band: Band; back_on: string | null }>(
          `select * from web_catalogue($1::timestamptz)`, [options.now()]),
        web.query<{ id: number; item_a: string; item_b: string; items_total: number; price: number; evidence_text: string; at_counter: boolean }>(
          `select id, item_a, item_b, items_total, price, evidence_text, at_counter from web_sets_published order by published_at desc, id desc`),
      ]);
      const products = rows.map((r): ShopProduct => ({
        id: Number(r.product_id), name: r.name, category: r.category, price: money(r.price), photo: r.photo, chilled: r.chilled === true,
        band: r.band, backOn: r.back_on, orderable: ORDERABLE.includes(r.band),
      }));
      const byName = new Map(products.map((p) => [p.name, p]));
      // A set is shown only when both its items are on the page; its price never above today's item prices.
      const sets = published.flatMap((s): ShopSet[] => {
        const a = byName.get(s.item_a), b = byName.get(s.item_b);
        if (!a || !b) return [];
        const itemsTotal = money(a.price + b.price);
        const price = Math.min(money(s.price), itemsTotal);
        return [{ id: Number(s.id), a, b, itemsTotal, price, saving: money(itemsTotal - price), evidenceText: s.evidence_text, atCounter: s.at_counter === true, orderable: a.orderable && b.orderable && s.at_counter === true }];
      });
      return { products, sets };
    },

    async cartView(cart) {
      const { products, sets } = await front.catalogue();
      const lines: CartLine[] = [];
      for (const entry of cart.sets) {
        const set = sets.find((s) => s.id === entry.setId);
        if (set) lines.push({ kind: "set", id: set.id, name: `${set.a.name} + ${set.b.name}`, quantity: entry.quantity, total: money(set.price * entry.quantity), fullTotal: money(set.itemsTotal * entry.quantity), orderable: set.orderable });
      }
      // Festival Kits (ticket real-shop/15): at today's prices, less the items the customer already has.
      const kits = cart.kits?.length ? await kitFrontFor(db, { now: options.now }).kits() : [];
      for (const entry of cart.kits ?? []) {
        const kit = kits.find((k) => k.id === entry.kitId);
        const kept = kit?.items.filter((i) => !entry.without.includes(i.productId)) ?? [];
        if (!kit || !kept.length) continue;
        const p = shopKitPrice(kit, entry.without);
        lines.push({ kind: "kit", id: kit.id, name: `${kit.title} (${kept.length})`, quantity: entry.quantity, total: money(p.price * entry.quantity), fullTotal: money(p.total * entry.quantity), orderable: kit.atCounter });
      }
      for (const entry of cart.items) {
        const p = products.find((x) => x.id === entry.productId);
        if (p) lines.push({ kind: "item", id: p.id, name: p.name, quantity: entry.quantity, total: money(p.price * entry.quantity), fullTotal: money(p.price * entry.quantity), orderable: p.orderable });
      }
      const itemsTotal = money(lines.reduce((n, l) => n + l.total, 0));
      const kitUnits = (id: number) => { const e = cart.kits?.find((k) => k.kitId === id); const k = kits.find((x) => x.id === id); return k && e ? k.items.filter((i) => !e.without.includes(i.productId)).reduce((n, i) => n + i.packs, 0) : 1; };
      return { lines, units: lines.reduce((n, l) => n + l.quantity * (l.kind === "set" ? 2 : l.kind === "kit" ? kitUnits(l.id) : 1), 0), itemsTotal, saving: money(lines.reduce((n, l) => n + l.fullTotal, 0) - itemsTotal) };
    },

    async pickupHold() {
      const [row] = await web.query<{ hold: unknown }>(`select online_pickup_hold($1::timestamptz) as hold`, [options.now()]);
      return iso(row?.hold);
    },

    async doorOptions(postcode) {
      if (!/^[0-9]{5}$/.test(postcode.trim())) return null;
      const [row] = await web.query<{ options: unknown }>(`select web_delivery_options($1::timestamptz, $2) as options`, [options.now(), postcode.trim()]);
      if (!row || row.options === null) return null;
      const o = json<DoorOptions>(row.options);
      return { zone: o.zone, fee: money(o.fee), slots: o.slots };
    },

    async place(input) {
      const token = newOrderToken();
      // With Festival Kits (ticket real-shop/15) the kit function expands them and calls this same order function.
      const kits = input.cart.kits ?? [];
      const fn = kits.length ? "place_online_order_with_kits" : "place_online_order";
      const [row] = await web.query<{ placed: unknown }>(
        `select ${fn}($1::timestamptz, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6, $7, $8) as placed`,
        [
          options.now(), input.kind,
          // Only ids and quantities go in: a price in the browser's request is not even passed on.
          JSON.stringify({
            items: input.cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
            sets: input.cart.sets.map((s) => ({ setId: s.setId, quantity: s.quantity })),
            ...(kits.length ? { kits: kits.map((k) => ({ kitId: k.kitId, quantity: k.quantity, without: k.without })) } : {}),
          }),
          JSON.stringify({ name: input.name, phone: input.phone }),
          JSON.stringify(input.door ?? {}),
          sha256(token), sha256(`device:${input.device}`), sha256(`ip:${input.ip}`),
        ],
      );
      const p = json<{ orderNumber: string; kind: Placed["kind"]; total: number; units: number; holdUntil: string; needsCall: boolean }>(row!.placed);
      return { orderNumber: p.orderNumber, token, kind: p.kind, total: money(p.total), units: Number(p.units), holdUntil: iso(p.holdUntil)!, needsCall: p.needsCall === true };
    },

    async order(token) {
      if (!ORDER_TOKEN.test(token)) return null;
      const hash = sha256(token);
      const [row] = await web.query<{ status: unknown }>(`select web_order_status($1::timestamptz, $2) as status`, [options.now(), hash]);
      return row && row.status !== null ? myOrder(row.status, hash) : null;
    },

    async cancel(token) {
      if (!ORDER_TOKEN.test(token)) throw new Error("That order was not found");
      const hash = sha256(token);
      const [row] = await web.query<{ status: unknown }>(`select cancel_online_order($1::timestamptz, $2) as status`, [options.now(), hash]);
      return myOrder(row!.status, hash);
    },

    async alerts(token, action, subscription, locale) {
      if (!ORDER_TOKEN.test(token)) throw new Error("That order was not found");
      const [row] = await web.query<{ alerts_on: boolean }>(
        `select web_order_alerts($1::timestamptz, $2, $3, $4, $5, $6, $7) as alerts_on`,
        [options.now(), sha256(token), action, subscription.endpoint, subscription.p256dh, subscription.auth, locale],
      );
      return row?.alerts_on === true;
    },
  };
  return front;
}
