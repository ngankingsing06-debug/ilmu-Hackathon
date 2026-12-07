import type { Session } from "../../db/index.js";
import { iso, json, money } from "./read.js";
import type { DoorPayment, ShopSettings } from "./types.js";

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const POSTCODE = /^[0-9]{5}$/;

export interface AvailabilityRow {
  productId: number;
  projected: number;
  buffer: number;
}

export interface OnlineOrderRow {
  orderNumber: string;
  kind: "pickup" | "door";
  status: string;
  placedAt: string;
  total: number;
  units: number;
}

/**
 * The Owner's side of the customer shop: the page's settings (hours, the delivery area and slots, the seller
 * disclosures), which items are on the page, the availability snapshot, the evening list of door payments,
 * and the night job's clean-up. Owner only (the grants say so too).
 */
export interface OwnerOnline {
  settings(): Promise<ShopSettings>;
  saveSettings(input: { businessName: string; registrationNumber: string; address: string; phone: string; lineLimit: number; doorCallAbove: number }): Promise<void>;
  /** Replaces the opening hours: one row per open weekday (0 = Sunday). */
  setHours(rows: { weekday: number; opens: string; closes: string }[]): Promise<void>;
  setZones(rows: { name: string; from: string; to: string; fee: number }[]): Promise<void>;
  setSlots(rows: { weekday: number; starts: string; ends: string; orderBy: string }[]): Promise<void>;
  /** Puts every item the shop manages (linked to stock) on the page, once; chilled by its category. Returns how many were added. */
  listManaged(): Promise<number>;
  setListed(productId: number, listed: boolean): Promise<void>;
  /** Items taken off the page (still managed): the Owner can put them back. */
  unlisted(): Promise<{ id: number; name: string }[]>;
  /** What the availability snapshot would be computed from now, and what it was computed from. */
  availabilityBasis(today: string): Promise<{ stored: string | null; current: string }>;
  saveAvailability(rows: AvailabilityRow[], input: { basis: string; today: string; at: string }): Promise<void>;
  /** Paid at the door: every stop paid today, and every DuitNow stop not ticked yet (chased the next morning). */
  doorPayments(today: string): Promise<{ stops: DoorPayment[]; cashToHandIn: number }>;
  /** The Owner saw this DuitNow payment in the bank app. */
  tickDoorPayment(orderNumber: string, at: string): Promise<void>;
  /** Orders waiting more than 30 minutes with the shop open and nobody has set them aside. */
  notSetAside(now: string): Promise<{ orderNumber: string; placedAt: string }[]>;
  recentOrders(limit?: number): Promise<OnlineOrderRow[]>;
  /** The night job: holds that ended are closed as no-shows; customer data past its 30 days is deleted. */
  nightCleanup(now: string): Promise<{ closed: number; customersDeleted: number }>;
}

export function ownerOnlineFor(session: Session): OwnerOnline {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner manages the shop page");
  };
  const weekday = (n: number) => {
    if (!Number.isInteger(n) || n < 0 || n > 6) throw new Error("A weekday is Sunday to Saturday");
  };
  const time = (t: string, what: string) => {
    if (!TIME.test(t)) throw new Error(`${what} is a time like 09:00`);
  };

  return {
    async settings() {
      ownerOnly();
      const [row] = await session.query<{ shop: unknown; call: number }>(`select web_shop() as shop, (select door_call_above from shop_settings where id = 1) as call`);
      const s = json<ShopSettings>(row!.shop);
      return { ...s, zones: s.zones.map((z) => ({ ...z, fee: money(z.fee) })), doorCallAbove: money(row!.call) };
    },

    async saveSettings(input) {
      ownerOnly();
      if (!Number.isInteger(input.lineLimit) || input.lineLimit < 1 || input.lineLimit > 999) throw new Error("The most of one item in an order is between 1 and 999");
      if (!(input.doorCallAbove >= 0)) throw new Error("The amount above which Staff call first cannot be negative");
      await session.query(
        `update shop_settings set business_name = $1, registration_number = $2, address = $3, phone = $4, line_limit = $5, door_call_above = $6 where id = 1`,
        [input.businessName.trim().slice(0, 120), input.registrationNumber.trim().slice(0, 40), input.address.trim().slice(0, 300), input.phone.trim().slice(0, 30), input.lineLimit, money(input.doorCallAbove)],
      );
    },

    async setHours(rows) {
      ownerOnly();
      for (const r of rows) {
        weekday(r.weekday);
        time(r.opens, "Opening time");
        time(r.closes, "Closing time");
        if (r.opens >= r.closes) throw new Error("Closing time is after opening time");
      }
      if (new Set(rows.map((r) => r.weekday)).size !== rows.length) throw new Error("Each weekday has one pair of opening hours");
      await session.transaction(async (tx) => {
        await tx.query(`delete from shop_hours`);
        for (const r of rows) await tx.query(`insert into shop_hours (weekday, opens, closes) values ($1, $2::time, $3::time)`, [r.weekday, r.opens, r.closes]);
      });
    },

    async setZones(rows) {
      ownerOnly();
      for (const r of rows) {
        if (!r.name.trim()) throw new Error("Name each delivery area");
        if (!POSTCODE.test(r.from) || !POSTCODE.test(r.to) || r.from > r.to) throw new Error("A delivery area is a range of 5-digit postcodes, like 46000 to 47999");
        if (!(r.fee >= 0)) throw new Error("A delivery fee cannot be negative");
      }
      await session.transaction(async (tx) => {
        await tx.query(`delete from delivery_zones`);
        for (const r of rows) await tx.query(`insert into delivery_zones (name, postcode_from, postcode_to, fee) values ($1, $2, $3, $4)`, [r.name.trim().slice(0, 60), r.from, r.to, money(r.fee)]);
      });
    },

    async setSlots(rows) {
      ownerOnly();
      for (const r of rows) {
        weekday(r.weekday);
        time(r.starts, "A slot's start");
        time(r.ends, "A slot's end");
        time(r.orderBy, "The order-by time");
        if (r.starts >= r.ends) throw new Error("A delivery slot ends after it starts");
        if (r.orderBy > r.starts) throw new Error("Orders for a slot close before it starts");
      }
      if (new Set(rows.map((r) => `${r.weekday} ${r.starts}`)).size !== rows.length) throw new Error("Two delivery slots start at the same time on one day");
      await session.transaction(async (tx) => {
        await tx.query(`delete from delivery_slots`);
        for (const r of rows) await tx.query(`insert into delivery_slots (weekday, starts, ends, order_by) values ($1, $2::time, $3::time, $4::time)`, [r.weekday, r.starts, r.ends, r.orderBy]);
      });
    },

    async listManaged() {
      ownerOnly();
      const added = await session.query(
        `insert into web_products (product_id, chilled)
         select p.id, coalesce(p.category, '') ~* '(butter|dairy|cream|cheese|chill|fresh|mentega|susu)'
         from products p where p.stock_item_id is not null
         on conflict (product_id) do nothing returning product_id`,
      );
      return added.length;
    },

    async setListed(productId, listed) {
      ownerOnly();
      await session.query(`update web_products set listed = $2 where product_id = $1`, [productId, listed]);
    },

    async unlisted() {
      ownerOnly();
      const rows = await session.query<{ id: number; name: string }>(`select p.id, p.name from web_products w join products p on p.id = w.product_id where not w.listed order by p.name`);
      return rows.map((r) => ({ id: Number(r.id), name: r.name }));
    },

    async availabilityBasis(today) {
      ownerOnly();
      const [row] = await session.query<{ stored: string | null; current: string }>(
        `select (select availability_basis from shop_settings where id = 1) as stored,
                jsonb_build_array(
                  $1::text,
                  (select coalesce(max(id), 0) from stock_movements),
                  (select max(covers_to) from pos_imports where undone_at is null),
                  (select count(*) from sales_receipts),
                  (select count(*) from web_products),
                  (select coalesce(string_agg(o.id || ':' || o.deliver_on, ',' order by o.id), '') from purchase_orders o where o.status = 'sent' and o.deliver_on >= $1::date)
                )::text as current`,
        [today],
      );
      return { stored: row!.stored, current: row!.current };
    },

    async saveAvailability(rows, input) {
      ownerOnly();
      await session.transaction(async (tx) => {
        await tx.query(`delete from web_availability where not (product_id = any($1::bigint[]))`, [rows.map((r) => r.productId)]);
        // "Back Thu" only from a Supplier order that was sent and has a delivery day, never from a draft.
        await tx.query(
          `insert into web_availability (product_id, projected, buffer, back_on, computed_at)
           select t.product_id, t.projected, t.buffer,
                  (select min(o.deliver_on) from purchase_orders o
                   join purchase_order_lines l on l.order_id = o.id
                   join products p on p.stock_item_id = l.ingredient_id
                   where p.id = t.product_id and o.status = 'sent' and o.deliver_on >= $4::date),
                  $5::timestamptz
           from unnest($1::bigint[], $2::numeric[], $3::numeric[]) as t(product_id, projected, buffer)
           on conflict (product_id) do update set projected = excluded.projected, buffer = excluded.buffer, back_on = excluded.back_on, computed_at = excluded.computed_at`,
          [rows.map((r) => r.productId), rows.map((r) => Math.round(r.projected * 1000) / 1000), rows.map((r) => Math.max(0, Math.round(r.buffer * 1000) / 1000)), input.today, input.at],
        );
        await tx.query(`update shop_settings set availability_basis = $1 where id = 1`, [input.basis]);
      });
    },

    async doorPayments(today) {
      ownerOnly();
      const rows = await session.query<{ order_number: string; tender: "cash" | "duitnow_at_door"; total: number; paid_at: unknown; paid_by: string | null; rung_up_at: unknown; door_ticked_at: unknown; today: boolean }>(
        `select order_number, tender, total, paid_at, paid_by, rung_up_at, door_ticked_at,
                (paid_at at time zone 'Asia/Kuala_Lumpur')::date = $1::date as today
         from online_orders
         where kind = 'door' and tender is not null
           and ((paid_at at time zone 'Asia/Kuala_Lumpur')::date = $1::date or (tender = 'duitnow_at_door' and door_ticked_at is null))
         order by paid_at, id`,
        [today],
      );
      return {
        stops: rows.map((r) => ({ orderNumber: r.order_number, tender: r.tender, amount: money(r.total), paidAt: iso(r.paid_at)!, paidBy: r.paid_by, rungUpAt: iso(r.rung_up_at), tickedAt: iso(r.door_ticked_at) })),
        cashToHandIn: money(rows.filter((r) => r.tender === "cash" && r.today).reduce((n, r) => n + Number(r.total), 0)),
      };
    },

    async tickDoorPayment(orderNumber, at) {
      ownerOnly();
      const done = await session.query(
        `update online_orders set door_ticked_at = $2::timestamptz, door_ticked_by = $3
         where order_number = $1 and kind = 'door' and tender = 'duitnow_at_door' and door_ticked_at is null returning id`,
        [orderNumber, at, session.actor.name],
      );
      if (!done.length) throw new Error("That stop is not a DuitNow payment waiting for your tick");
    },

    async notSetAside(now) {
      ownerOnly();
      const rows = await session.query<{ order_number: string; placed_at: unknown }>(
        `select o.order_number, o.placed_at from online_orders o
         where o.status in ('awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until > $1::timestamptz
           and o.set_aside_at is null and o.placed_at <= $1::timestamptz - interval '30 minutes'
           and exists (select 1 from shop_hours h
                       where h.weekday = extract(dow from $1::timestamptz at time zone 'Asia/Kuala_Lumpur')::int
                         and ($1::timestamptz at time zone 'Asia/Kuala_Lumpur')::time between h.opens and h.closes)
         order by o.placed_at`,
        [now],
      );
      return rows.map((r) => ({ orderNumber: r.order_number, placedAt: iso(r.placed_at)! }));
    },

    async recentOrders(limit = 20) {
      ownerOnly();
      const rows = await session.query<{ order_number: string; kind: "pickup" | "door"; status: string; placed_at: unknown; total: number; units: number }>(
        `select o.order_number, o.kind, o.status, o.placed_at, o.total,
                (select coalesce(sum(l.quantity), 0) from online_order_lines l where l.order_id = o.id)::int as units
         from online_orders o order by o.placed_at desc, o.id desc limit $1`,
        [limit],
      );
      return rows.map((r) => ({ orderNumber: r.order_number, kind: r.kind, status: r.status, placedAt: iso(r.placed_at)!, total: money(r.total), units: Number(r.units) }));
    },

    async nightCleanup(now) {
      ownerOnly();
      const [row] = await session.query<{ closed: number; deleted: number }>(
        `select close_lapsed_online_orders($1::timestamptz) as closed, delete_expired_online_customers($1::timestamptz) as deleted`,
        [now],
      );
      // Q56: a finished order's browsers are forgotten the same night (review r1: not only at the next alert).
      await session.query(`delete from customer_order_alerts a using online_orders o where o.id = a.order_id and o.closed_at is not null`);
      return { closed: Number(row!.closed), customersDeleted: Number(row!.deleted) };
    },
  };
}
