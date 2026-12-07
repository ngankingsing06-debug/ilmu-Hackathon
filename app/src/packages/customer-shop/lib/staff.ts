import type { Session } from "../../db/index.js";
import { iso, json, money, orderDelivery, text } from "./read.js";
import { pickupCode } from "./token.js";
import type { StaffEvent, StaffOrder, Tender } from "./types.js";

/**
 * The Staff "Online" tab (boards 2–4: screens 5, 6, 12, 22). Staff have no grant on the order tables: they
 * read and act through two functions, and the shape below carries one amount only, the amount to collect.
 */
export interface StaffOnline {
  /** Orders to work on now, oldest first. */
  orders(): Promise<StaffOrder[]>;
  order(orderNumber: string): Promise<StaffOrder | null>;
  /**
   * One tap. `hand_over` needs `{ tender, rungUp: true }` (rung up in the POS with the real tender at handover);
   * `paid` needs `{ tender }` (cash or DuitNow at the door); `short` needs `{ item }`. Paid online (ticket 12):
   * `pack` needs `{ rungUp: true }` (rung up as "Online"); `hand_to_carrier` takes the courier's `{ tracking }`.
   */
  act(orderNumber: string, event: StaffEvent, payload?: { tender?: Tender; rungUp?: boolean; item?: string; tracking?: string }): Promise<StaffOrder>;
}

export function staffOnlineFor(session: Session, options: { now: () => string; codeSecret: string }): StaffOnline {
  const allowed = () => {
    if (session.actor.role !== "staff" && session.actor.role !== "owner") throw new Error("Only Staff and the Owner work on online orders");
  };
  const order = (raw: unknown): StaffOrder => {
    const o = json<Record<string, unknown>>(raw);
    const contact = o.contact as StaffOrder["contact"];
    const status = o.status as StaffOrder["status"];
    return {
      orderNumber: String(o.orderNumber), kind: o.kind as StaffOrder["kind"], status, reason: (o.reason as StaffOrder["reason"]) ?? null,
      pickupCode: pickupCode(options.codeSecret, String(o.tokenHash)),
      placedAt: iso(o.placedAt)!, holdUntil: iso(o.holdUntil)!, setAsideAt: iso(o.setAsideAt), setAsideBy: text(o.setAsideBy), shortNote: text(o.shortNote),
      needsCall: o.needsCall === true, callReason: (o.callReason as StaffOrder["callReason"]) ?? null, calledAt: iso(o.calledAt),
      outAt: iso(o.outAt), paidAt: iso(o.paidAt), tender: (o.tender as Tender | null) ?? null, rungUpAt: iso(o.rungUpAt),
      slot: (o.slot as StaffOrder["slot"]) ?? null, zone: text(o.zone),
      lines: (o.lines as { name: string; quantity: number; posKey: string | null; chilled?: boolean }[]).map((l) => ({ name: l.name, quantity: Number(l.quantity), posKey: l.posKey ?? null, chilled: l.chilled === true })),
      delivery: orderDelivery(o.delivery), packedAt: iso(o.packedAt), riderBooked: o.riderBooked === true, riderHeld: o.riderHeld === true,
      riderLink: text(o.riderLink), tracking: text(o.tracking),
      // Paid online: nothing to collect, so no amount at all on Staff's screens (Q47).
      // Q57: a pickup paid online before pickup has nothing to collect either.
      collect: o.kind === "delivery" || o.tender === "online" ? 0 : money(o.total), collectDelivery: o.kind === "delivery" ? 0 : money(o.deliveryFee),
      contact: contact ? { name: contact.name, phone: contact.phone, postcode: contact.postcode ?? null, address: contact.address ?? null } : null,
      putBack: o.putBackAt === null && ((status === "cancelled" && o.setAsideAt !== null) || status === "not_home" || (status === "refunded" && (o.packedAt !== null || o.setAsideAt !== null)
        // Handed over or out with the rider: the goods are with the customer, nothing to put back (review r2 R2-1).
        && o.outAt === null && !(o.kind === "pickup" && o.rungUpAt !== null))),
    };
  };

  const staff: StaffOnline = {
    async orders() {
      allowed();
      const [row] = await session.query<{ orders: unknown }>(`select staff_online_orders($1::timestamptz) as orders`, [options.now()]);
      return json<unknown[]>(row!.orders).map(order);
    },
    async order(orderNumber) {
      return (await staff.orders()).find((o) => o.orderNumber === orderNumber) ?? null;
    },
    async act(orderNumber, event, payload = {}) {
      allowed();
      const [row] = await session.query<{ after: unknown }>(
        `select staff_online_event($1::timestamptz, $2, $3, $4::jsonb) as after`,
        [options.now(), orderNumber, event, JSON.stringify(payload)],
      );
      return order(row!.after);
    },
  };
  return staff;
}
