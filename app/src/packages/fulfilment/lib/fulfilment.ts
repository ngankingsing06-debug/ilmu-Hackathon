import { createHash } from "node:crypto";
import { agentEventsFor, type NewAgentEvent } from "../../agent-events/index.js";
import type { Place } from "../../connections/index.js";
import type { Session } from "../../db/index.js";
import { PERISHABLE_DAYS } from "../../festival-stock/index.js";
import { receivingFor } from "../../receiving/index.js";
import { PAUSED_REASON, stopSwitchFor } from "../../stop-switch/index.js";
import type { Vision } from "../../vision/index.js";
import { openAccount, sealAccount } from "./bank.js";
import type {
  DateWord, ExpectedOrder, Fulfilment, FulfilmentOptions, HookResult, JourneyLine, JourneyStep, JourneySummary, OrderJourney, PaymentStatus, PaymentView,
  TransportStatus, TransportView,
} from "./types.js";

const money = (n: number) => Math.round(n * 100) / 100;
const MONEY = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "RM 4,727.60": with thousands separators, as the screens write it (review r2 nit). */
const rm = (n: number) => `RM ${MONEY.format(n)}`;
/** Why a payment went to the bank app: the reasons that saving the Supplier's bank details takes away. */
const missingBank = (supplier: string) => `${supplier}'s bank details are not saved`;
const MISSING_KEY = "the bank details key is not set (SUPPLIER_BANK_KEY)";
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const iso = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).toISOString());
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const cut = (text: string, max = 500) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
/** "0412": an order's number as the Owner and the Supplier see it. */
/**
 * What booking-in says about an item's date. Perishable only when it keeps PERISHABLE_DAYS or fewer (the
 * festival stock's own rule); flour and sugar carry a date but keep for months (build review r2 nit).
 */
export function dateWord(line: { needsExpiry: boolean; usualShelfDays: number | null }): DateWord {
  if (!line.needsExpiry) return "no date needed";
  return line.usualShelfDays !== null && line.usualShelfDays <= PERISHABLE_DAYS ? "perishable" : "date on the pack";
}

export const orderNumber = (id: number) => String(id).padStart(4, "0");
const referenceOf = (id: number) => `PO-${orderNumber(id)}`;

/** Booking-in has no photos: the Owner counts what arrived. */
const NO_PHOTOS: Vision = { read: async () => ({ ok: false, reason: "Booked in by hand: no photo" }) };

/** Lalamove's order statuses → a trip's state here. Driver assignment and the like change nothing. */
const LALAMOVE_STATUS: Record<string, TransportStatus> = {
  ASSIGNING_DRIVER: "booked", ON_GOING: "booked", PICKED_UP: "picked_up", COMPLETED: "delivered",
  CANCELED: "cancelled", CANCELLED: "cancelled", REJECTED: "cancelled", EXPIRED: "cancelled",
};
/** A trip only moves forward: a late webhook never takes a delivered trip back to picked up. */
const NEXT: Partial<Record<TransportStatus, TransportStatus[]>> = {
  booked: ["picked_up", "delivered", "cancelled"],
  picked_up: ["delivered", "cancelled"],
};

/** The 10 am pickup on the day the goods are due, in Malaysia (UTC+8), or now when that is today or past. */
const pickupTime = (deliverOn: string, today: string) => (deliverOn > today ? `${deliverOn}T02:00:00.000Z` : null);

type OrderRow = {
  id: number; status: string; deliver_on: string; total: string | null; confirmed_at: string | null; sent_at: string | null;
  supplier_id: number; supplier: string; whatsapp: string; delivers: boolean;
  pickup_address: string | null; pickup_lat: string | null; pickup_lng: string | null;
};
type TransportRow = {
  status: TransportStatus; by_hand: boolean; price: string | null; share_link: string | null; instructions: string | null; reason: string | null;
  pickup_at: string | null; booked_at: string | null; external_id: string | null;
};
type PaymentRow = {
  id: number; order_id: number; status: PaymentStatus; method: "billplz" | "bank_app"; amount: string; reference: string; external_id: string | null;
  instructions: string | null; reason: string | null; bank_reference: string | null; paid_at: string | null;
};

const transportView = (t: TransportRow): TransportView => ({
  status: t.status, byHand: t.by_hand, price: num(t.price), shareLink: t.share_link, instructions: t.instructions, reason: t.reason,
  pickupAt: iso(t.pickup_at), bookedAt: iso(t.booked_at),
});
const paymentView = (p: PaymentRow): PaymentView => ({
  status: p.status, method: p.method, amount: Number(p.amount), reference: p.reference, instructions: p.instructions, reason: p.reason,
  bankReference: p.bank_reference, paidAt: iso(p.paid_at),
});

const TRANSPORT_COLUMNS = `status, by_hand, price, share_link, instructions, reason, pickup_at, booked_at, external_id`;
const PAYMENT_COLUMNS = `id, order_id, status, method, amount, reference, external_id, instructions, reason, bank_reference, paid_at`;

export function fulfilmentOn(session: Session, o: FulfilmentOptions): Fulfilment {
  if (session.actor.role !== "owner") throw new Error("Only the Owner can see or change orders, transport and payments");
  const log = (s: Session, event: Omit<NewAgentEvent, "at"> & { at?: string }) =>
    agentEventsFor(s).record({ ...event, at: event.at ?? o.now(), reason: event.reason == null ? event.reason : cut(event.reason) });
  const automatic = () => stopSwitchFor(session).automatic();
  const logHeld = (order: { id: number; supplier: string; supplier_id: number }, held: { item: string; extra: string }[]) =>
    log(session, {
      kind: "held", by: "agent", counts: { items: held.length },
      reason: `${order.supplier} brought more than ordered (${held.map((h) => `${Number(h.extra)} ${h.item}`).join(", ")}): keep it at the agreed price or send it back. Payment waits.`,
      subject: { supplierId: order.supplier_id, orderId: order.id },
    });

  async function orderOf(s: Session, orderId: number, lock = false): Promise<OrderRow> {
    if (!Number.isSafeInteger(orderId) || orderId <= 0) throw new Error("Unknown order");
    const [row] = await s.query<OrderRow>(
      `select o.id, o.status, o.deliver_on::text as deliver_on, o.total::text as total, o.confirmed_at, o.sent_at,
              s.id as supplier_id, s.name as supplier, s.whatsapp, s.delivers, s.pickup_address, s.pickup_lat::text as pickup_lat, s.pickup_lng::text as pickup_lng
       from purchase_orders o join suppliers s on s.id = o.supplier_id where o.id = $1 ${lock ? "for update of o" : ""}`,
      [orderId],
    );
    if (!row) throw new Error("Unknown order");
    return { ...row, id: Number(row.id), supplier_id: Number(row.supplier_id) };
  }
  const transportOf = async (s: Session, orderId: number) =>
    (await s.query<TransportRow>(`select ${TRANSPORT_COLUMNS} from order_transport where order_id = $1`, [orderId]))[0] ?? null;
  const paymentOf = async (s: Session, orderId: number) =>
    (await s.query<PaymentRow>(`select ${PAYMENT_COLUMNS} from supplier_payments where order_id = $1`, [orderId]))[0] ?? null;

  // --- Transport ----------------------------------------------------------------------------------------------

  async function pinned(address: string, lat: number | null, lng: number | null): Promise<Place> {
    if (lat !== null && lng !== null) return { address, lat, lng };
    if (!o.geocoder) return { address };
    const found = await o.geocoder.geocode(address);
    return found.kind === "found" ? { address, lat: found.lat, lng: found.lng } : { address };
  }

  /** Books the trip for an order whose transport row this caller has claimed (status `booking`). */
  async function book(order: OrderRow): Promise<TransportView> {
    const at = o.now();
    const pickupAddress = order.pickup_address ?? `${order.supplier} (ask them for the pickup address)`;
    const dropAddress = o.shop.address ?? `${o.shop.name}`;
    const byHand = `Book a Lalamove in your app: pickup ${pickupAddress}, drop ${dropAddress}, then tap Booked.`;
    const pickupAt = pickupTime(order.deliver_on, o.today());
    const settle = async (fields: { status: TransportStatus; instructions?: string | null; reason?: string | null; quotationId?: string; price?: number; externalId?: string; shareLink?: string | null }) => {
      const [row] = await session.query<TransportRow>(
        `update order_transport set status = $2, instructions = $3, reason = $4, quotation_id = $5, price = $6, external_id = $7, share_link = $8,
                pickup_at = $9, booked_at = case when $2 = 'booked' then $10::timestamptz else booked_at end, updated_at = $10
         where order_id = $1 returning ${TRANSPORT_COLUMNS}`,
        [order.id, fields.status, fields.instructions ?? null, fields.reason ? cut(fields.reason) : null, fields.quotationId ?? null, fields.price ?? null,
          fields.externalId ?? null, fields.shareLink ?? null, pickupAt, at],
      );
      return transportView(row!);
    };
    const handOver = async (reason: string | null, instructions = byHand) => {
      await log(session, { kind: "held", by: "agent", reason: reason ? `Transport not booked: ${reason}` : instructions, subject: { supplierId: order.supplier_id, orderId: order.id } });
      return settle({ status: "to_book", instructions, reason });
    };
    try {
      if (!order.pickup_address) {
        // Without the Supplier's address no carrier can be asked; the stand-in still tells the Owner what to do.
        const manual = await o.transport.quote({ pickup: { address: pickupAddress }, dropoff: { address: dropAddress }, serviceType: "CAR" });
        if (manual.kind === "manual") return handOver(null, manual.instructions);
        return handOver(`${order.supplier}'s pickup address is not set`);
      }
      const trip = {
        pickup: await pinned(order.pickup_address, num(order.pickup_lat), num(order.pickup_lng)),
        dropoff: await pinned(dropAddress, o.shop.lat, o.shop.lng),
        serviceType: "CAR",
        ...(pickupAt ? { scheduleAt: pickupAt } : {}),
      };
      const quote = await o.transport.quote(trip);
      if (quote.kind === "manual") return handOver(null, quote.instructions);
      if (quote.kind === "failed") return handOver(quote.reason);
      if (!o.shop.phone) return handOver("the shop's phone number is not set (STOCKVIA_SHOP_PHONE)");
      const booked = await o.transport.book({
        quote,
        sender: { name: order.supplier, phone: `+${order.whatsapp}` },
        recipient: { name: o.shop.name, phone: o.shop.phone },
        remarks: `${o.shop.name} order ${referenceOf(order.id)}`,
      });
      if (booked.kind === "manual") return handOver(null, booked.instructions);
      if (booked.kind === "failed") return handOver(booked.reason);
      await log(session, { kind: "booked", by: "agent", counts: { trips: 1, price: quote.price }, reason: `Lalamove booked: ${rm(quote.price)}`, subject: { supplierId: order.supplier_id, orderId: order.id } });
      return settle({ status: "booked", quotationId: quote.quotationId, price: quote.price, externalId: booked.orderId, shareLink: booked.shareLink });
    } catch (error) {
      return handOver(error instanceof Error ? error.message : "the carrier could not be reached");
    }
  }

  /** Claim an order's transport for booking: a new row, or one that waited for the stop switch. */
  async function claimBooking(orderId: number): Promise<boolean> {
    const at = o.now();
    const made = await session.query(
      `insert into order_transport (order_id, status, created_at, updated_at) values ($1, 'booking', $2, $2) on conflict (order_id) do nothing returning order_id`,
      [orderId, at],
    );
    if (made.length) return true;
    const again = await session.query(`update order_transport set status = 'booking', updated_at = $2 where order_id = $1 and status = 'waiting' returning order_id`, [orderId, at]);
    return again.length > 0;
  }

  async function afterOrder(orderId: number): Promise<TransportView> {
    const order = await orderOf(session, orderId);
    if (order.status !== "confirmed" && order.status !== "sent") throw new Error(`This order is ${order.status}: nothing to book`);
    const existing = await transportOf(session, order.id);
    if (existing && existing.status !== "waiting") return transportView(existing);
    const at = o.now();
    if (order.delivers) {
      const [row] = await session.query<TransportRow>(
        `insert into order_transport (order_id, status, created_at, updated_at) values ($1, 'not_needed', $2, $2) on conflict (order_id) do nothing returning ${TRANSPORT_COLUMNS}`,
        [order.id, at],
      );
      if (!row) return transportView((await transportOf(session, order.id))!);
      await log(session, { kind: "booked", by: "agent", counts: { trips: 0 }, reason: `No transport: ${order.supplier} delivers`, subject: { supplierId: order.supplier_id, orderId: order.id } });
      return transportView(row);
    }
    if (!(await automatic())) {
      if (!existing) {
        const [row] = await session.query<TransportRow>(
          `insert into order_transport (order_id, status, reason, created_at, updated_at) values ($1, 'waiting', $3, $2, $2) on conflict (order_id) do nothing returning ${TRANSPORT_COLUMNS}`,
          [order.id, at, PAUSED_REASON],
        );
        if (row) await log(session, { kind: "held", by: "agent", reason: `Transport waits: ${PAUSED_REASON}`, subject: { supplierId: order.supplier_id, orderId: order.id } });
      }
      return transportView((await transportOf(session, order.id))!);
    }
    if (!(await claimBooking(order.id))) return transportView((await transportOf(session, order.id))!);
    return book(order);
  }

  // --- Payment ------------------------------------------------------------------------------------------------

  async function dueOf(s: Session, orderId: number): Promise<number | null> {
    const [row] = await s.query<{ closed: boolean; due: string | null }>(
      `select d.status = 'closed' as closed,
              -- A line with its own agreed amount (a manual purchase priced by the case) is owed that amount for
              -- the share accepted; the unit price there is rounded to sen and would drift (review 2026-12-08, D1).
              (select coalesce(sum(case when pl.line_total is not null and pl.quantity > 0
                                        then round(pl.line_total * dl.accepted_quantity / pl.quantity, 2)
                                        else dl.accepted_quantity * pl.unit_price end), 0)::text from delivery_lines dl
               join purchase_order_lines pl on pl.order_id = d.purchase_order_id and pl.ingredient_id = dl.ingredient_id
               where dl.delivery_id = d.id) as due
       from deliveries d where d.purchase_order_id = $1`,
      [orderId],
    );
    return row?.closed ? money(Number(row.due ?? 0)) : null;
  }

  /** Items that came beyond the order and wait for the Owner's Keep / Send back: payment waits for them. */
  const heldExtras = (s: Session, orderId: number) =>
    s.query<{ line_id: number; ingredient_id: number; item: string; extra: string }>(
      `select dl.id as line_id, dl.ingredient_id, i.name as item, dl.extra_quantity::text as extra
       from delivery_lines dl join deliveries d on d.id = dl.delivery_id join ingredients i on i.id = dl.ingredient_id
       where d.purchase_order_id = $1 and dl.extra_decision = 'held' order by dl.id`,
      [orderId],
    );

  /** Billplz for a payment this caller claimed (status `submitting`). */
  async function submit(order: OrderRow, payment: PaymentRow): Promise<PaymentView> {
    const amount = Number(payment.amount);
    const byHand = `Pay ${rm(amount)} to ${order.supplier} in your bank app (reference ${payment.reference}), then tap Paid.`;
    const fallBack = async (reason: string) => {
      await log(session, { kind: "held", by: "agent", reason: `Payment by hand: ${reason}`, subject: { supplierId: order.supplier_id, orderId: order.id } });
      const [row] = await session.query<PaymentRow>(
        `update supplier_payments set status = 'due', method = 'bank_app', instructions = $2, reason = $3 where id = $1 returning ${PAYMENT_COLUMNS}`,
        [payment.id, byHand, cut(reason)],
      );
      return paymentView(row!);
    };
    const [bank] = await session.query<{ bank_code: string; account_name: string; account_ciphertext: string }>(
      `select bank_code, account_name, account_ciphertext from supplier_bank_accounts where supplier_id = $1`,
      [order.supplier_id],
    );
    if (!bank) return fallBack(missingBank(order.supplier));
    if (!o.bankKey) return fallBack(MISSING_KEY);
    try {
      const result = await o.payout.pay({
        supplier: order.supplier, bankCode: bank.bank_code, accountNumber: openAccount(o.bankKey, bank.account_ciphertext), accountName: bank.account_name,
        amount, reference: payment.reference, description: cut(`${o.shop.name} order ${payment.reference}`, 200),
      });
      if (result.kind === "failed") return fallBack(result.reason);
      if (result.kind === "manual") return fallBack(result.instructions);
      const [row] = await session.query<PaymentRow>(
        `update supplier_payments set status = 'submitted', external_id = $2, submitted_at = $3 where id = $1 returning ${PAYMENT_COLUMNS}`,
        [payment.id, result.id, o.now()],
      );
      await log(session, { kind: "sent", by: "agent", counts: { payouts: 1, amount }, reason: `Billplz Payment Order ${rm(amount)}`, subject: { supplierId: order.supplier_id, orderId: order.id } });
      return paymentView(row!);
    } catch (error) {
      return fallBack(error instanceof Error ? error.message : "Billplz could not be reached");
    }
  }

  async function pay(orderId: number): Promise<PaymentView> {
    const order = await orderOf(session, orderId);
    const due = await dueOf(session, order.id);
    if (due === null) throw new Error("Not signed for yet: payment follows the signed receipt");
    const held = await heldExtras(session, order.id);
    if (held.length) throw new Error(`${held.map((h) => h.item).join(", ")}: more than ordered arrived. Keep the extra or send it back first`);
    const existing = await paymentOf(session, order.id);
    if (existing && existing.status !== "waiting") return paymentView(existing);
    const at = o.now();
    const reference = referenceOf(order.id);
    const subject = { supplierId: order.supplier_id, orderId: order.id };
    const insert = async (status: PaymentStatus, method: "billplz" | "bank_app", fields: { instructions?: string; reason?: string; paidAt?: string } = {}) =>
      (await session.query<PaymentRow>(
        `insert into supplier_payments (order_id, amount, reference, status, method, instructions, reason, created_at, paid_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (order_id) do nothing returning ${PAYMENT_COLUMNS}`,
        [order.id, due, reference, status, method, fields.instructions ?? null, fields.reason ?? null, at, fields.paidAt ?? null],
      ))[0] ?? null;
    if (due === 0) {
      const row = await insert("paid", "bank_app", { reason: "Nothing was accepted: nothing to pay", paidAt: at });
      if (row) {
        await session.query(`update purchase_orders set payment_status = 'paid' where id = $1`, [order.id]);
        await log(session, { kind: "paid", by: "agent", counts: { amount: 0 }, reason: "Nothing accepted: nothing to pay", subject });
      }
      return paymentView(row ?? (await paymentOf(session, order.id))!);
    }
    if (!o.payoutsOn) {
      // The stand-in says what to do by hand; nothing is sent anywhere.
      const step = await o.payout.pay({ supplier: order.supplier, bankCode: "", accountNumber: "", accountName: order.supplier, amount: due, reference, description: `${o.shop.name} order ${reference}` });
      const instructions = step.kind === "manual" ? step.instructions : `Pay ${rm(due)} to ${order.supplier} in your bank app (reference ${reference}), then tap Paid.`;
      const row = await insert("due", "bank_app", { instructions });
      if (row) await log(session, { kind: "held", by: "agent", counts: { amount: due }, reason: instructions, subject });
      return paymentView(row ?? (await paymentOf(session, order.id))!);
    }
    if (!(await automatic())) {
      const row = existing ?? (await insert("waiting", "billplz", { reason: PAUSED_REASON }));
      if (row && !existing) await log(session, { kind: "held", by: "agent", counts: { amount: due }, reason: `Payment waits: ${PAUSED_REASON}`, subject });
      return paymentView(row ?? (await paymentOf(session, order.id))!);
    }
    // Claim before calling Billplz: a Payment Order cannot be reversed, so a second caller never reaches it.
    const claimed = existing
      ? (await session.query<PaymentRow>(`update supplier_payments set status = 'submitting', reason = null where id = $1 and status = 'waiting' returning ${PAYMENT_COLUMNS}`, [existing.id]))[0] ?? null
      : await insert("submitting", "billplz");
    if (!claimed) return paymentView((await paymentOf(session, order.id))!);
    return submit(order, claimed);
  }

  async function markPaid(orderId: number, input: { bankReference?: string | null } = {}) {
    const order = await orderOf(session, orderId);
    const reference = input.bankReference?.trim() || null;
    if (reference && reference.length > 60) throw new Error("Keep the bank reference under 60 characters");
    const at = o.now();
    await session.transaction(async (tx) => {
      const [row] = await tx.query<PaymentRow>(
        `update supplier_payments set status = 'paid', method = 'bank_app', paid_at = $2, bank_reference = $3
         where order_id = $1 and status in ('due', 'waiting') returning ${PAYMENT_COLUMNS}`,
        [order.id, at, reference],
      );
      if (!row) {
        const existing = await paymentOf(tx, order.id);
        if (!existing) throw new Error(await dueOf(tx, order.id) === null ? "Not signed for yet: pay after the goods arrive" : "Payment is not ready yet: open the order again");
        if (existing.status === "paid") throw new Error("Already paid: paying twice is refused");
        throw new Error("Billplz is paying this order: wait for its confirmation");
      }
      await tx.query(`update purchase_orders set payment_status = 'paid' where id = $1`, [order.id]);
      await log(tx, { kind: "paid", by: "person", at, counts: { amount: Number(row.amount) }, reason: `Paid in the bank app${reference ? ` (${reference})` : ""}`, subject: { supplierId: order.supplier_id, orderId: order.id } });
    });
  }

  // --- Booking-in ---------------------------------------------------------------------------------------------

  type LineRow = { ingredient_id: number; item: string; unit: string; quantity: string; unit_price: string; needs_expiry: boolean; usual_shelf_days: number | null };
  const linesOf = (s: Session, orderId: number) =>
    s.query<LineRow>(
      `select l.ingredient_id, i.name as item, i.unit, l.quantity::text as quantity, l.unit_price::text as unit_price, i.needs_expiry, i.usual_shelf_days
       from purchase_order_lines l join ingredients i on i.id = l.ingredient_id where l.order_id = $1 and l.quantity > 0 order by l.id`,
      [orderId],
    );

  const fulfilment: Fulfilment = {
    afterOrder,

    async bookedByHand(orderId) {
      const order = await orderOf(session, orderId);
      const at = o.now();
      const [row] = await session.query(
        `update order_transport set status = 'booked', by_hand = true, booked_at = $2, updated_at = $2, reason = null
         where order_id = $1 and status in ('to_book', 'cancelled', 'waiting') returning order_id`,
        [order.id, at],
      );
      if (!row) {
        const t = await transportOf(session, order.id);
        if (!t) throw new Error("No transport to book for this order");
        if (t.status === "not_needed") throw new Error(`${order.supplier} delivers: nothing to book`);
        throw new Error("Already booked");
      }
      await log(session, { kind: "booked", by: "person", at, counts: { trips: 1 }, reason: "Booked by hand in the Lalamove app", subject: { supplierId: order.supplier_id, orderId: order.id } });
    },

    async transportHook(request): Promise<HookResult> {
      const verified = o.transport.verifyWebhook(request);
      if (!verified.ok) return { ok: false, reason: verified.reason };
      const e = verified.event;
      const eventId = e.eventId || `sha256:${sha256(request.rawBody)}`;
      return session.transaction(async (tx) => {
        const [t] = e.orderId
          ? await tx.query<TransportRow & { order_id: number }>(`select order_id, ${TRANSPORT_COLUMNS} from order_transport where external_id = $1 for update`, [e.orderId])
          : [];
        const next = e.status ? LALAMOVE_STATUS[e.status.toUpperCase()] : undefined;
        const moves = !!t && !!next && (NEXT[t.status] ?? []).includes(next);
        const outcome = !t ? "unknown trip" : !next ? "ignored" : moves ? next : "kept";
        const kept = await tx.query(
          `insert into transport_events (event_id, external_id, event_type, status, at, body_sha256, outcome) values ($1, $2, $3, $4, $5, $6, $7)
           on conflict (event_id) do nothing returning event_id`,
          [cut(eventId, 200), e.orderId, e.eventType || null, e.status, o.now(), sha256(request.rawBody), outcome],
        );
        if (!kept.length) return { ok: true, duplicate: true, outcome: "duplicate" };
        if (t && next && moves) {
          await tx.query(`update order_transport set status = $2, updated_at = $3 where order_id = $1`, [t.order_id, next, o.now()]);
          await log(tx, {
            kind: "tracked", by: "agent",
            reason: next === "picked_up" ? "Lalamove: the driver picked the goods up" : next === "delivered" ? "Lalamove: delivered to the shop" : `Lalamove: the trip was cancelled (${e.status}): book again`,
            subject: { orderId: Number(t.order_id) },
          });
        }
        return { ok: true, duplicate: false, outcome };
      });
    },

    async bookIn(orderId, input = {}) {
      const result = await session.transaction(async (tx) => {
        const order = await orderOf(tx, orderId, true);
        const [delivery] = await tx.query<{ id: number; status: string }>(`select id, status from deliveries where purchase_order_id = $1`, [order.id]);
        if (delivery?.status === "closed") return { deliveryId: Number(delivery.id), again: true, order };
        if (delivery) throw new Error("Staff are receiving this delivery now: finish it on their screen");
        if (order.status !== "confirmed" && order.status !== "sent") throw new Error(`This order is ${order.status}: nothing to book in`);
        const lines = await linesOf(tx, order.id);
        const today = o.today();
        const changes = new Map<number, { arrived: number; rejected: number }>();
        for (const c of input.lines ?? []) {
          if (!lines.some((l) => Number(l.ingredient_id) === c.ingredientId)) throw new Error("That item is not on this order");
          if (!(Number.isFinite(c.arrived) && c.arrived >= 0 && c.arrived <= 100_000)) throw new Error("Enter how many arrived (0 or more)");
          if (!(Number.isFinite(c.rejected) && c.rejected >= 0 && c.rejected <= c.arrived)) throw new Error("Turned away must be between 0 and what arrived");
          changes.set(c.ingredientId, c);
        }
        const plan = lines.map((l) => {
          const ordered = Number(l.quantity);
          const c = changes.get(Number(l.ingredient_id)) ?? { arrived: ordered, rejected: 0 };
          return { l, arrived: c.arrived, rejected: c.rejected, accepted: c.arrived - c.rejected };
        });
        if (!plan.some((p) => p.arrived > 0)) throw new Error("Nothing arrived: tell the Supplier, or cancel the order");
        const dated = new Map<number, string>();
        for (const p of plan.filter((x) => x.accepted > 0 && x.l.needs_expiry)) {
          const id = Number(p.l.ingredient_id);
          const typed = input.expiry?.[id]?.trim();
          const date = typed || (p.l.usual_shelf_days === null ? null : addDays(today, Number(p.l.usual_shelf_days)));
          if (!date) throw new Error(`Enter the use-by date for ${p.l.item}`);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error(`${p.l.item}: enter a real date`);
          if (date < today) throw new Error(`${p.l.item}: that date is before today. Turn it away, or fix the date`);
          if (date > addDays(today, 3 * 366)) throw new Error(`${p.l.item}: that date is years away. Check the label again`);
          dated.set(id, date);
        }
        const receiving = receivingFor(tx, NO_PHOTOS);
        const deliveryId = await receiving.start({ supplierId: order.supplier_id, receivedAt: o.now(), purchaseOrderId: order.id });
        for (const p of plan.filter((x) => x.arrived > 0)) {
          const lineId = await receiving.addLine(deliveryId, { ingredientId: Number(p.l.ingredient_id), deliveredQuantity: p.arrived });
          const date = dated.get(Number(p.l.ingredient_id));
          if (date) await receiving.setExpiry(lineId, date);
          await receiving.confirmLine(lineId, { rejectedQuantity: p.rejected });
        }
        // The same ledger rules as Staff receiving: stock up by what was accepted, rejections become Return drafts.
        await receiving.close(deliveryId);
        await log(tx, {
          kind: "arrived", by: "person",
          counts: { lines: plan.filter((x) => x.arrived > 0).length, rejected: plan.filter((x) => x.rejected > 0 || x.arrived < Number(x.l.quantity)).length },
          reason: changes.size ? "Arrived with differences" : "Arrived as ordered",
          subject: { supplierId: order.supplier_id, orderId: order.id },
        });
        return { deliveryId, again: false, order };
      });
      const due = (await dueOf(session, result.order.id))!;
      const held = await heldExtras(session, result.order.id);
      if (!result.again && held.length) await logHeld(result.order, held);
      const payment = result.again || held.length
        ? await paymentOf(session, result.order.id).then((p) => (p ? paymentView(p) : null))
        : await pay(result.order.id);
      return { deliveryId: result.deliveryId, due, payment, again: result.again };
    },

    pay,
    markPaid,

    async decideExtra(orderId, ingredientId, decision) {
      if (decision !== "keep" && decision !== "return") throw new Error("Keep it or send it back");
      const order = await orderOf(session, orderId);
      const line = (await heldExtras(session, order.id)).find((h) => Number(h.ingredient_id) === ingredientId);
      if (!line) throw new Error("Nothing extra is waiting on this item");
      await session.transaction(async (tx) => {
        await tx.query(`select decide_extra($1, $2)`, [line.line_id, decision === "keep"]);
        await log(tx, {
          kind: "owner_tap", by: "person",
          reason: `${line.item}: ${Number(line.extra)} more than ordered ${decision === "keep" ? "kept at the agreed price" : "sent back"}`,
          subject: { supplierId: order.supplier_id, orderId: order.id },
        });
      });
      // The last decision lets payment go: the Owner chose what the extra costs.
      const waiting = (await heldExtras(session, order.id)).length > 0;
      const payment = waiting ? null : await pay(order.id);
      return { due: (await dueOf(session, order.id))!, payment };
    },

    async payoutHook(request): Promise<HookResult> {
      const verified = o.payout.verifyWebhook(request);
      if (!verified.ok) return { ok: false, reason: verified.reason };
      const e = verified.event;
      return session.transaction(async (tx) => {
        const [p] = await tx.query<PaymentRow & { supplier_id: number }>(
          `select p.id, p.order_id, p.status, p.method, p.amount, p.reference, p.external_id, p.instructions, p.reason, p.bank_reference, p.paid_at, o.supplier_id
           from supplier_payments p join purchase_orders o on o.id = p.order_id where p.external_id = $1 for update of p`,
          [e.id],
        );
        const status = e.status.toLowerCase();
        const sameAmount = !!p && Math.abs(Number(p.amount) - e.amount) < 0.005;
        const outcome = !p ? "unknown payment" : p.status !== "submitted" ? "kept" : status === "completed" ? (sameAmount ? "paid" : "amount differs") : status === "refunded" ? "refunded" : "ignored";
        const kept = await tx.query(
          `insert into payout_events (external_id, status, amount, at, body_sha256, outcome) values ($1, $2, $3, $4, $5, $6) on conflict (body_sha256) do nothing returning id`,
          [e.id, cut(e.status, 40), e.amount, o.now(), sha256(request.rawBody), outcome],
        );
        if (!kept.length) return { ok: true, duplicate: true, outcome: "duplicate" };
        if (!p) return { ok: true, duplicate: false, outcome };
        const subject = { supplierId: Number(p.supplier_id), orderId: Number(p.order_id) };
        if (outcome === "paid") {
          await tx.query(`update supplier_payments set status = 'paid', paid_at = $2 where id = $1`, [p.id, o.now()]);
          await tx.query(`update purchase_orders set payment_status = 'paid' where id = $1`, [p.order_id]);
          await log(tx, { kind: "paid", by: "agent", counts: { amount: e.amount }, reason: `Paid by Billplz: ${rm(e.amount)}`, subject });
        } else if (outcome === "amount differs" || outcome === "refunded") {
          const reason = outcome === "refunded" ? "Billplz returned the payment" : `Billplz paid ${rm(e.amount)}, not ${rm(Number(p.amount))}`;
          await tx.query(
            `update supplier_payments set status = 'due', method = 'bank_app', reason = $2, instructions = $3 where id = $1`,
            [p.id, reason, outcome === "refunded" ? `Pay ${rm(Number(p.amount))} in your bank app (reference ${p.reference}), then tap Paid.` : `Check with the Supplier what was received (reference ${p.reference}).`],
          );
          await log(tx, { kind: "held", by: "agent", reason, subject });
        }
        return { ok: true, duplicate: false, outcome };
      });
    },

    async afterReceipts() {
      const rows = await session.query<{ id: number; held: boolean }>(
        `select o.id, exists (select 1 from delivery_lines dl where dl.delivery_id = d.id and dl.extra_decision = 'held') as held
         from purchase_orders o join deliveries d on d.purchase_order_id = o.id
         where d.status = 'closed' and o.status = 'received' and not exists (select 1 from supplier_payments p where p.order_id = o.id) order by o.id`,
      );
      let paid = 0;
      for (const r of rows) {
        // Over-delivery is never paid automatically: the Owner keeps or sends back the extra first.
        if (r.held) {
          const order = await orderOf(session, Number(r.id));
          const held = await heldExtras(session, order.id);
          const told = await session.query(`select 1 from agent_events where kind = 'held' and (subject ->> 'orderId')::bigint = $1 and reason like '%more than ordered%' limit 1`, [order.id]);
          if (!told.length) await logHeld(order, held);
          continue;
        }
        await pay(Number(r.id));
        paid++;
      }
      return paid;
    },

    async resume() {
      if (!(await automatic())) return { booked: 0, paid: 0 };
      const trips = await session.query<{ order_id: number }>(`select order_id from order_transport where status = 'waiting' order by order_id`);
      let booked = 0;
      for (const t of trips) if ((await afterOrder(Number(t.order_id))).status === "booked") booked++;
      const payments = await session.query<{ order_id: number }>(`select order_id from supplier_payments where status = 'waiting' order by order_id`);
      let paid = 0;
      for (const p of payments) if ((await pay(Number(p.order_id))).status === "submitted") paid++;
      return { booked, paid };
    },

    async journey(orderId) {
      const order = await orderOf(session, orderId);
      if (order.status === "draft") throw new Error("Unknown order");
      const [lines, transport, payment, due] = await Promise.all([linesOf(session, order.id), transportOf(session, order.id), paymentOf(session, order.id), dueOf(session, order.id)]);
      const [delivery] = await session.query<{ id: number; status: "open" | "closed"; received_at: string; received_by: string }>(
        `select id, status, received_at, received_by from deliveries where purchase_order_id = $1`,
        [order.id],
      );
      const got = delivery
        ? await session.query<{ ingredient_id: number; item: string; unit: string; needs_expiry: boolean; delivered: string | null; accepted: string | null; rejected: string | null; extra: string; expiry: string | null }>(
          `select l.ingredient_id, i.name as item, i.unit, i.needs_expiry, sum(l.delivered_quantity)::text as delivered, sum(l.accepted_quantity)::text as accepted,
                  sum(l.rejected_quantity)::text as rejected, sum(case when l.extra_decision = 'held' then l.extra_quantity else 0 end)::text as extra, min(l.expiry_date)::text as expiry
           from delivery_lines l join ingredients i on i.id = l.ingredient_id where l.delivery_id = $1 group by l.ingredient_id, i.name, i.unit, i.needs_expiry order by min(l.id)`,
          [delivery.id],
        )
        : [];
      const today = o.today();
      const closed = delivery?.status === "closed";
      const journeyLines: JourneyLine[] = lines.map((l) => {
        const g = got.find((x) => Number(x.ingredient_id) === Number(l.ingredient_id));
        return {
          ingredientId: Number(l.ingredient_id), item: l.item, unit: l.unit, ordered: Number(l.quantity), unitPrice: Number(l.unit_price), needsExpiry: l.needs_expiry,
          usualShelfDays: l.usual_shelf_days === null ? null : Number(l.usual_shelf_days),
          dateWord: dateWord({ needsExpiry: l.needs_expiry, usualShelfDays: l.usual_shelf_days === null ? null : Number(l.usual_shelf_days) }),
          expiryDefault: l.needs_expiry && l.usual_shelf_days !== null ? addDays(today, Number(l.usual_shelf_days)) : null,
          arrived: closed ? num(g?.delivered) ?? 0 : null, accepted: closed ? num(g?.accepted) ?? 0 : null, rejected: closed ? num(g?.rejected) ?? 0 : null,
          expiryDate: closed ? g?.expiry ?? null : null,
          extraHeld: closed ? Number(g?.extra ?? 0) : 0,
        };
      });
      // Items that came although they were not on the order: shown with nothing ordered and no agreed price.
      for (const g of closed ? got.filter((x) => !lines.some((l) => Number(l.ingredient_id) === Number(x.ingredient_id))) : []) {
        journeyLines.push({
          ingredientId: Number(g.ingredient_id), item: g.item, unit: g.unit, ordered: 0, unitPrice: 0, needsExpiry: g.needs_expiry, usualShelfDays: null, dateWord: dateWord({ needsExpiry: g.needs_expiry, usualShelfDays: null }), expiryDefault: null,
          arrived: num(g.delivered) ?? 0, accepted: num(g.accepted) ?? 0, rejected: num(g.rejected) ?? 0, expiryDate: g.expiry, extraHeld: Number(g.extra),
        });
      }
      const [bank] = await session.query<{ bank_code: string; account_name: string; account_last4: string }>(
        `select bank_code, account_name, account_last4 from supplier_bank_accounts where supplier_id = $1`,
        [order.supplier_id],
      );
      const steps: JourneyStep[] = [
        { step: "yes", at: iso(order.confirmed_at) },
        { step: "sent", at: iso(order.sent_at) },
        { step: "transport", status: transport?.status ?? null, at: iso(transport?.booked_at) },
        { step: "arrives", on: order.deliver_on, at: null },
        { step: "signed", at: closed ? iso(delivery!.received_at) : null },
        { step: "paid", at: iso(payment?.paid_at) },
      ];
      return {
        orderId: order.id, number: orderNumber(order.id), supplierId: order.supplier_id, supplier: order.supplier, supplierDelivers: order.delivers,
        status: order.status as OrderJourney["status"], deliverOn: order.deliver_on, total: Number(order.total ?? 0), lines: journeyLines, steps,
        transport: transport ? transportView(transport) : null,
        delivery: delivery ? { id: Number(delivery.id), status: delivery.status, at: iso(delivery.received_at)!, by: delivery.received_by } : null,
        due, payment: payment ? paymentView(payment) : null, payoutsOn: o.payoutsOn,
        bankAccount: bank ? { bankCode: bank.bank_code, accountName: bank.account_name, last4: bank.account_last4 } : null,
      };
    },

    async journeys(page): Promise<JourneySummary[]> {
      const rows = await session.query<{
        id: number; supplier: string; deliver_on: string; total: string | null; status: OrderJourney["status"];
        delivers: boolean; transport: TransportStatus | null; payment: PaymentStatus | null; method: PaymentView["method"] | null;
        payment_status: "unpaid" | "paid" | "monthly_terms"; payment_due_on: string | null; received_at: unknown;
        lines: JourneySummary["lines"];
      }>(
        `select o.id, s.name as supplier, s.delivers, o.deliver_on::text, o.total::text, o.status, t.status as transport,
                p.status as payment, p.method, o.payment_status, o.payment_due_on::text,
                (select max(d.received_at) from deliveries d where d.purchase_order_id = o.id and d.status = 'closed') as received_at,
                (select coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'item', i.name, 'quantity', l.quantity, 'unit', i.unit)
                                           order by l.id), '[]'::jsonb)
                 from purchase_order_lines l join ingredients i on i.id = l.ingredient_id where l.order_id = o.id) as lines
         from purchase_orders o join suppliers s on s.id = o.supplier_id
         left join order_transport t on t.order_id = o.id left join supplier_payments p on p.order_id = o.id
         where o.status <> 'draft'
           and ($3::boolean or (o.status <> 'cancelled' and (o.confirmed_at is null or o.confirmed_at > now() - interval '60 days')
                and (p.status is null or p.status <> 'paid' or p.paid_at > now() - interval '7 days')))
           and ($5::int = 0 or (coalesce(o.sent_at, o.confirmed_at) at time zone 'Asia/Kuala_Lumpur')::date >= $7::date - greatest($5::int - 1, 0))
           and ($4 = '' or position(lower($4) in lower(s.name)) > 0
             or position(lower($4) in 'po-' || lpad(o.id::text, greatest(4, length(o.id::text)), '0')) > 0
             or exists (select 1 from purchase_order_lines l join ingredients i on i.id = l.ingredient_id
                        where l.order_id = o.id and position(lower($4) in lower(i.name)) > 0))
           and ($6 = 'all'
             or ($6 = 'incoming' and o.status in ('confirmed', 'sent'))
             or ($6 = 'active' and o.status <> 'cancelled' and coalesce(p.status, o.payment_status) <> 'paid')
             or ($6 = 'closed' and (o.status = 'cancelled' or coalesce(p.status, o.payment_status) = 'paid')))
         order by o.deliver_on desc, o.id desc limit $1 offset $2`,
        [page?.limit ?? 50, page?.offset ?? 0, page !== undefined, page?.search ?? "", page?.days ?? 0, page?.status ?? "all", o.today()],
      );
      return rows.map((r) => ({
        orderId: Number(r.id), number: orderNumber(Number(r.id)), supplier: r.supplier, deliverOn: r.deliver_on, total: Number(r.total ?? 0),
        receivedAt: iso(r.received_at), supplierDelivers: r.transport ? r.transport === "not_needed" : r.delivers,
        lines: r.lines, paymentMethod: r.method ?? (r.payment_status === "monthly_terms" ? "monthly_terms" : null), paymentDueOn: r.payment_due_on,
        stage: r.status === "cancelled" ? "cancelled" : (r.payment ?? r.payment_status) === "paid" ? "paid"
          : r.received_at != null || r.status === "received" ? "signed"
          : r.transport === "to_book" || r.transport === "waiting" || r.transport === "cancelled" ? "transport_to_book" : r.status === "confirmed" ? "ordered" : "on_its_way",
      }));
    },

    async orderCounts() {
      const [counts] = await session.query<{ total: number; today: number; incoming: number; next: string | null }>(
        `select count(*)::int as total,
                count(*) filter (where (coalesce(sent_at, confirmed_at) at time zone 'Asia/Kuala_Lumpur')::date = $1::date)::int as today,
                count(*) filter (where status in ('confirmed', 'sent'))::int as incoming,
                (min(deliver_on) filter (where status in ('confirmed', 'sent') and deliver_on >= $1::date))::text as next
         from purchase_orders where status <> 'draft'`,
        [o.today()],
      );
      return counts!;
    },

    async expectedBy(day): Promise<ExpectedOrder[]> {
      const orders = await session.query<{ id: number; supplier: string; done: boolean }>(
        `select o.id, s.name as supplier,
                exists (select 1 from deliveries d where d.purchase_order_id = o.id and d.status = 'closed') as done
         from purchase_orders o join suppliers s on s.id = o.supplier_id
         where o.deliver_on <= $1
           and ((o.status in ('confirmed', 'sent') and not exists (select 1 from deliveries d where d.purchase_order_id = o.id and d.status = 'closed'))
                -- Signed for today: still on today's list, as done.
                or exists (select 1 from deliveries d where d.purchase_order_id = o.id and (d.received_at at time zone 'Asia/Kuala_Lumpur')::date = $1::date))
         order by o.deliver_on, o.id`,
        [day],
      );
      const out: ExpectedOrder[] = [];
      for (const r of orders) {
        const lines = await linesOf(session, Number(r.id));
        out.push({ orderId: Number(r.id), supplier: r.supplier, items: lines.map((l) => ({ ingredient: l.item, ordered: Number(l.quantity), needsExpiry: l.needs_expiry })), done: r.done });
      }
      return out;
    },

    async setBankAccount(supplierId, input) {
      if (!o.payoutsOn) throw new Error("Bank details are kept only once Billplz payouts are connected. Until then you pay in your bank app.");
      if (!o.bankKey) throw new Error("The bank details key (SUPPLIER_BANK_KEY) is not set: nothing was saved");
      const bankCode = input.bankCode.trim().toUpperCase();
      const accountNumber = input.accountNumber.replace(/[\s-]/g, "");
      const accountName = input.accountName.trim();
      if (!/^[A-Z0-9]{4,11}$/.test(bankCode)) throw new Error("Pick the Supplier's bank");
      if (!/^\d{6,20}$/.test(accountNumber)) throw new Error("An account number is 6 to 20 digits");
      if (!accountName || accountName.length > 120) throw new Error("Enter the account holder's name as the bank has it");
      const [supplier] = await session.query<{ name: string }>(`select name from suppliers where id = $1`, [supplierId]);
      if (!supplier) throw new Error("Unknown Supplier");
      const at = o.now();
      await session.transaction(async (tx) => {
        await tx.query(
          `insert into supplier_bank_accounts (supplier_id, bank_code, account_name, account_ciphertext, account_last4, saved_at) values ($1, $2, $3, $4, $5, $6)
           on conflict (supplier_id) do update set bank_code = excluded.bank_code, account_name = excluded.account_name,
             account_ciphertext = excluded.account_ciphertext, account_last4 = excluded.account_last4, saved_at = excluded.saved_at`,
          [supplierId, bankCode, accountName, sealAccount(o.bankKey!, accountNumber), accountNumber.slice(-4), at],
        );
        await log(tx, { kind: "owner_tap", by: "person", at, reason: `Bank details saved for ${supplier.name}`, subject: { supplierId } });
      });
      // A payment that fell back to the bank app only because these details were missing is judged again: it
      // goes to Billplz now (or waits, with automatic sending off), and its old reason goes (review r2 I-6).
      // One the Owner already marked paid is never touched.
      const stale = await session.query<{ order_id: number }>(
        `update supplier_payments p set status = 'waiting', method = 'billplz', instructions = null, reason = null
         from purchase_orders o
         where o.id = p.order_id and o.supplier_id = $1 and p.status = 'due' and p.method = 'bank_app' and p.reason = any($2::text[])
         returning p.order_id`,
        [supplierId, [missingBank(supplier.name), MISSING_KEY]],
      );
      for (const row of stale) await pay(Number(row.order_id));
    },
  };
  return fulfilment;
}
