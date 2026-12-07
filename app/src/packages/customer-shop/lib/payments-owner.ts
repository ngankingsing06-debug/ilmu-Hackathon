import { randomBytes } from "node:crypto";
import type { ConnectionStatus, CustomerPayment, Transport } from "../../connections/index.js";
import type { Session } from "../../db/index.js";
import { iso, json, money, text } from "./read.js";
import { sha256 } from "./token.js";
import type { ShopOrigin } from "./checkout.js";

/**
 * The Owner's side of online payment (ticket real-shop/12): the switch and its test payment, the payments to
 * refund by hand (FPX and cards in HitPay's dashboard; DuitNow from the bank app, because HitPay cannot refund
 * it), the payment notifications that did not match an order, and the Lalamove booking for a packed order.
 * Stockvia never refunds by API and never messages a customer: the Owner does it, then taps.
 */
export interface RefundCard {
  orderNumber: string;
  /** Paid but an item is short (Staff, or it sold while the payment was late); or paid for a cancelled order. */
  reason: "paid_item_short" | "paid_cancelled";
  amount: number;
  /** "hitpay": refund in HitPay's dashboard; "bank_transfer": from the shop's bank app to the customer's DuitNow. */
  way: "hitpay" | "bank_transfer";
  method: string | null;
  /** The bank app must show this name before the Owner sends (spec). */
  name: string;
  phone: string;
  /** Only for "paid_item_short": a cancelled order's old short note is not why it is refunded (review r2 R2-4). */
  item: string | null;
  /** A prepaid pickup nobody collected by its pickup time (Q57), not a payment that came in after the order was cancelled. */
  noShow: boolean;
  paidAt: string;
}

export interface PaymentProblem {
  id: number;
  at: string;
  outcome: "unknown_request" | "wrong_amount" | "wrong_currency" | "second_payment";
  orderNumber: string | null;
  amount: number | null;
  currency: string | null;
}

export interface OwnerPayments {
  state(): Promise<{ live: boolean; testPassedAt: string | null; badSignaturesThisHour: number }>;
  /** A RM 1.00 payment request for the Owner to pay; it comes back to Manage → Connections. */
  startTest(origin: string): Promise<{ requestId: string; url: string; nonce: string }>;
  /** On only while HitPay is connected (or in test mode) and after HitPay confirmed one test payment. */
  setLive(on: boolean, hitpay: ConnectionStatus["state"]): Promise<void>;
  refunds(): Promise<RefundCard[]>;
  /** "I've refunded RM 6.90": recorded, and only now shown on the customer's page. */
  refund(orderNumber: string, amount: number): Promise<void>;
  problems(): Promise<PaymentProblem[]>;
  problemSeen(id: number): Promise<void>;
  /** Paid online today (Malaysia): how many orders and how much. */
  today(day: string): Promise<{ orders: number; total: number }>;
  /** Orders whose Lalamove costs more now than the customer paid for it (held before booking). */
  ridersHeld(): Promise<{ orderNumber: string; paid: number }[]>;
}

/** DuitNow (and HitPay's other non-refundable methods) go back by bank transfer; the rest in HitPay's dashboard. */
export const refundWay = (method: string | null): RefundCard["way"] => (method && ["duitnow", "atome", "wechat"].includes(method) ? "bank_transfer" : "hitpay");

export function ownerPaymentsFor(session: Session, options: { payment: CustomerPayment; now: () => string; currency: string }): OwnerPayments {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner manages online payment");
  };
  const api: OwnerPayments = {
    async state() {
      ownerOnly();
      const [row] = await session.query<{ live: boolean; passed: unknown; bad: number | null }>(
        `select s.online_payment_live as live, s.test_payment_passed_at as passed,
                (select count from payment_bad_signatures where hour = date_trunc('hour', $1::timestamptz)) as bad
         from shop_settings s where s.id = 1`,
        [options.now()],
      );
      return { live: row!.live === true, testPassedAt: iso(row!.passed), badSignaturesThisHour: Number(row!.bad ?? 0) };
    },

    async startTest(origin) {
      ownerOnly();
      const nonce = randomBytes(24).toString("base64url");
      const request = await options.payment.createRequest({
        amount: 1, currency: options.currency, reference: `TEST-${options.now().slice(0, 16).replace(/[^0-9]/g, "")}`,
        redirectUrl: `${origin.replace(/\/+$/, "")}/owner/workspace?view=connections&test=${nonce}`, expiresAfterMinutes: 30,
      });
      if (request.kind !== "checkout") throw new Error(request.kind === "manual" ? "HitPay is not connected: set its keys on the server first." : request.reason);
      await session.query(`select record_test_payment($1::timestamptz, $2, $3, 1, $4, $5)`, [options.now(), request.id, request.url, options.currency, sha256(nonce)]);
      return { requestId: request.id, url: request.url, nonce };
    },

    async setLive(on, hitpay) {
      ownerOnly();
      if (on) {
        if (hitpay !== "connected" && hitpay !== "test") throw new Error("Connect HitPay first: its keys are not set on the server.");
        if (!(await api.state()).testPassedAt) throw new Error("Make one test payment first: HitPay must confirm it before customers can pay online.");
      }
      await session.query(`update shop_settings set online_payment_live = $1 where id = 1`, [on]);
    },

    async refunds() {
      ownerOnly();
      // A prepaid pickup nobody collected shows here as soon as its pickup time passed, not only after the night job (Q57, review r1 I-6).
      await session.query(`select close_lapsed_online_orders($1::timestamptz)`, [options.now()]);
      const rows = await session.query<{ order_number: string; held_for_owner: RefundCard["reason"]; refund_due: number; payment_method: string | null; name: string | null; phone: string | null; short_note: string | null; cancel_reason: string | null; paid_at: unknown }>(
        `select o.order_number, o.held_for_owner, o.refund_due, o.payment_method, c.name, c.phone, o.short_note, o.cancel_reason, o.paid_at
         from online_orders o left join online_customers c on c.order_id = o.id
         where o.held_for_owner in ('paid_item_short', 'paid_cancelled') and o.refund_due > 0
         order by o.paid_at, o.id`,
      );
      return rows.map((r) => ({
        orderNumber: r.order_number, reason: r.held_for_owner, amount: money(r.refund_due), way: refundWay(r.payment_method), method: r.payment_method,
        name: r.name ?? "", phone: r.phone ?? "", item: r.held_for_owner === "paid_item_short" ? text(r.short_note) : null,
        noShow: r.held_for_owner === "paid_cancelled" && r.cancel_reason === "no_show", paidAt: iso(r.paid_at)!,
      }));
    },

    async refund(orderNumber, amount) {
      ownerOnly();
      if (!(amount > 0)) throw new Error("A refund is more than nothing and at most what the customer paid");
      await session.query(`select owner_online_refund($1::timestamptz, $2, $3)`, [options.now(), orderNumber, money(amount)]);
    },

    async problems() {
      ownerOnly();
      const rows = await session.query<{ id: number; at: unknown; outcome: PaymentProblem["outcome"]; order_number: string | null; amount: number | null; currency: string | null }>(
        `select id, at, outcome, order_number, amount, currency from payment_events
         where outcome in ('unknown_request', 'wrong_amount', 'wrong_currency', 'second_payment') and seen_at is null order by id`,
      );
      return rows.map((r) => ({ id: Number(r.id), at: iso(r.at)!, outcome: r.outcome, orderNumber: r.order_number, amount: r.amount === null ? null : money(r.amount), currency: r.currency }));
    },

    async problemSeen(id) {
      ownerOnly();
      await session.query(`update payment_events set seen_at = $2::timestamptz where id = $1 and seen_at is null`, [id, options.now()]);
    },

    async today(day) {
      ownerOnly();
      const [row] = await session.query<{ n: number; total: number }>(
        `select count(*)::int as n, coalesce(sum(total), 0) as total from online_orders
         where tender = 'online' and paid_at is not null and (paid_at at time zone 'Asia/Kuala_Lumpur')::date = $1::date`,
        [day],
      );
      return { orders: Number(row!.n), total: money(row!.total) };
    },

    async ridersHeld() {
      ownerOnly();
      const rows = await session.query<{ order_number: string; delivery: unknown }>(
        `select order_number, delivery from online_orders where held_for_owner = 'rider_price_rose' and status = 'packed' order by id`,
      );
      return rows.map((r) => ({ orderNumber: r.order_number, paid: money(json<{ carrierPrice?: number }>(r.delivery).carrierPrice ?? 0) }));
    },
  };
  return api;
}

export type RiderResult =
  | { kind: "booked"; shareLink: string | null; price: number }
  /** Lalamove asks more than the customer paid for it: the Owner decides (spec "Lalamove price rises"). */
  | { kind: "held"; asked: number; paid: number }
  /** Lalamove is not connected: book it in Lalamove's app. */
  | { kind: "manual"; instructions: string }
  | { kind: "failed"; reason: string }
  | { kind: "not-lalamove" };

/**
 * "Packed · book rider" (board 2, screen 6): Lalamove is quoted again on the same points (its quotes hold 5
 * minutes, the order was paid earlier) and booked when it costs no more than the customer paid for it; a rise is
 * held for the Owner, who may book anyway (`allowRise`). Run as the Owner's desk: Staff never touch the booking.
 */
export async function bookRider(
  session: Session,
  transport: Transport,
  input: { orderNumber: string; shop: ShopOrigin; now: string; allowRise?: boolean },
): Promise<RiderResult> {
  if (session.actor.role !== "owner") throw new Error("The rider is booked as the Owner");
  const [o] = await session.query<{ status: string; delivery: unknown; rider: unknown; name: string | null; phone: string | null; address: string | null; postcode: string | null; lat: number | null; lng: number | null }>(
    `select o.status, o.delivery, o.rider, c.name, c.phone, c.address, c.postcode, c.lat, c.lng
     from online_orders o left join online_customers c on c.order_id = o.id where o.order_number = $1`,
    [input.orderNumber],
  );
  if (!o) throw new Error("That order was not found");
  const d = json<{ kind?: string; service?: string; carrierPrice?: number } | null>(o.delivery);
  if (!d || d.kind !== "lalamove") return { kind: "not-lalamove" };
  if (o.status !== "packed") throw new Error("Pack the order before booking the rider");
  if (o.rider) return { kind: "booked", shareLink: text(json<{ shareLink?: string }>(o.rider).shareLink), price: money(json<{ price?: number }>(o.rider).price ?? 0) };
  if (!o.name || !o.phone || !o.address || o.lat === null || o.lng === null || input.shop.lat === null || input.shop.lng === null || !input.shop.phone) {
    return { kind: "failed", reason: "The shop's or the customer's address, pin or phone is missing: book it in Lalamove's app" };
  }
  const quote = await transport.quote({
    pickup: { address: input.shop.address, lat: input.shop.lat, lng: input.shop.lng },
    dropoff: { address: `${o.address}, ${o.postcode ?? ""}`.trim(), lat: Number(o.lat), lng: Number(o.lng) },
    serviceType: d.service ?? "MOTORCYCLE",
  });
  if (quote.kind !== "quoted") return quote;
  const paid = money(d.carrierPrice ?? 0);
  if (quote.price > paid && !input.allowRise) {
    await session.query(`select owner_online_rider($1::timestamptz, $2, 'rider_held', null)`, [input.now, input.orderNumber]);
    return { kind: "held", asked: money(quote.price), paid };
  }
  const booked = await transport.book({ quote, sender: { name: input.shop.name, phone: input.shop.phone }, recipient: { name: o.name, phone: `+${o.phone}` }, remarks: input.orderNumber });
  if (booked.kind !== "booked") return booked;
  await session.query(`select owner_online_rider($1::timestamptz, $2, 'rider_booked', $3::jsonb)`, [
    input.now, input.orderNumber, JSON.stringify({ orderId: booked.orderId, shareLink: booked.shareLink, price: quote.price, bookedAt: input.now }),
  ]);
  return { kind: "booked", shareLink: booked.shareLink, price: money(quote.price) };
}
