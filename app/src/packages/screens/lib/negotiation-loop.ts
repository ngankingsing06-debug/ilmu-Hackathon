/**
 * The negotiation loop's screens (pic/stockvia-shop-5-negotiation.png 23–25, ticket real-shop/06): send the
 * Buy list to quote, Ready to order with Yes / No, a Supplier's conversation with the agent's notes, the
 * stand-in's paste and typed prices, and the "Automatic sending" switch. Every rule is the backend's
 * (negotiation-loop, negotiation, stop-switch); this file gathers what each screen shows and checks what a
 * form sends. Owner only.
 */
import type { MessageLanguage } from "../../agent/index.js";
import type { Bakery } from "../../day/index.js";
import { OWNER, type Db } from "../../db/index.js";
import { negotiationLoopFor, type NegotiationLoop, type ReadyToOrder, type RoundNote, type RoundPreview, type StartResult } from "../../negotiation-loop/index.js";
import type { QuoteReader } from "../../quote-reader/index.js";
import { stopSwitchFor } from "../../stop-switch/index.js";
import type { Conversation, SentMessage, WaitingMessage } from "../../supplier-chat/index.js";
import { trustLadderFor, type TrustStanding } from "../../trust-ladder/index.js";
import { deliveryCheckOf, recordDeliveryCheck, trustOf, type DeliveryCheck, type DeliveryCheckInput } from "./trust.js";
import { agentEventsFor } from "../../agent-events/index.js";
import type { Fulfilment, TransportView } from "../../fulfilment/index.js";
import { amount, realDay, wholeId } from "./purchasing-checks.js";

export type { DeliveryCheck as OwnerDeliveryCheck, DeliveryCheckInput as OwnerDeliveryCheckInput } from "./trust.js";
export type { TrustStanding as OwnerTrustStanding } from "../../trust-ladder/index.js";
export type { WaitingMessage as OwnerWaitingMessage } from "../../supplier-chat/index.js";
export type { OfferLine as OwnerOfferLine, ReadyToOrder as OwnerReadyToOrder, RoundNote as OwnerRoundNote, StartResult as OwnerStartResult, SupplierOrder as OwnerSupplierOrder } from "../../negotiation-loop/index.js";

export interface OwnerNegotiationLoop {
  /** The Buy list's items to quote, in one tap: each Supplier who sells them gets one request. */
  askForQuotes(suppliers?: unknown): Promise<StartResult>;
  /** The quote requests that one tap would send now, for the same Buy list; nothing is saved or sent.
   * `suppliers` (both): Supplier ids, to ask only them ("buy from Alat Bakeri", grilling-log Q63). */
  previewQuotes(suppliers?: unknown): Promise<RoundPreview>;
  start(input: { needBy: string; lines: { ingredientId: number; quantity: number; neededBy?: string }[] }): Promise<StartResult>;
  /** Ready to order (screen 25), with the switch's state and whether replies are read by ILMU. */
  board(): Promise<ReadyToOrder & { automatic: boolean; reader: "ilmu" | "code" | "stand-in" }>;
  /** A Supplier's conversation and the agent's notes between the messages (screen 24). */
  conversation(supplierId: number): Promise<Conversation & { notes: RoundNote[]; reader: "ilmu" | "code" | "stand-in" }>;
  /**
   * The Owner's Yes: the order is recorded and sent, then transport follows (ticket real-shop/07): none when
   * the Supplier delivers, else Lalamove or "book it by hand". `transport` is null if that step failed (logged).
   */
  yes(roundSupplierId: unknown, options?: { anyway?: boolean }): Promise<Awaited<ReturnType<NegotiationLoop["yes"]>> & { transport: TransportView | null }>;
  no(roundSupplierId: unknown): Promise<void>;
  paste(roundSupplierId: unknown, text: unknown): Promise<void>;
  enter(roundSupplierId: unknown, input: { prices: { ingredientId: unknown; unitPrice: unknown }[]; arrivesOn: unknown }): Promise<void>;
  markOrderSent(roundSupplierId: unknown): Promise<void>;
  /** A Supplier's new message reached the shop (the webhook kept it): the agent reads it and acts. */
  replied(supplierId: number): Promise<void>;
  /** A Supplier tapped their Telegram link and what waited for them went out: an order among it is sent now. */
  tapped(): Promise<void>;
  /** The 12-hour reminder (the chase job, hourly in shop hours): one polite reminder per order with no reply. */
  chase(): Promise<{ chased: number }>;
  automaticSending(): Promise<{ automatic: boolean; changedAt: string | null }>;
  /**
   * The stop switch (screen 23). On again: nothing that waited goes by itself (ADR-0014); `waiting` says how many
   * messages wait for the Owner's Send or Cancel. Transport and payouts that waited go on (they are not messages).
   */
  setAutomaticSending(on: unknown): Promise<{ waiting: number }>;
  /** The agent's messages (requests, counter-offers, orders) that waited while automatic sending was off. */
  waiting(): Promise<(WaitingMessage & { orderId: number | null })[]>;
  /** Send one waiting message now; an order message marks its order sent. */
  sendWaiting(pausedId: unknown): Promise<SentMessage>;
  /** Cancel one waiting message; an order whose message never went is cancelled with it. */
  cancelWaiting(pausedId: unknown): Promise<void>;
  /**
   * The trust ladder (screens 44, 45, 47): each Supplier's count and level, Stockvia's own orders this week against
   * the weekly total, and the Owner's limit for one order.
   */
  trust(): Promise<{ suppliers: TrustStanding[]; week: { monday: string; spent: number; cap: number; orders: number }; maxOrderTotal: number | null; automatic: boolean }>;
  /** "Let Stockvia order from …" (screen 45): only after 5 in a row, only a Supplier Stockvia reaches itself. */
  allowSupplier(supplierId: unknown): Promise<void>;
  /** "Stop: every order waits for me" (screen 44). The count is kept. */
  stopSupplier(supplierId: unknown): Promise<void>;
  setWeeklyCap(cap: unknown): Promise<void>;
  /** Places the agreed orders of allowed Suppliers that every rule lets go (after each reply and hourly), then transport. */
  autoOrder(): Promise<{ ordered: number; held: number }>;
  /** "Read wrong" on an order Stockvia placed (screen 46): back to 0; the message to the Supplier, for the Owner's Send. */
  readWrong(roundSupplierId: unknown): Promise<{ supplierId: number; text: string }>;
  /** "Cancel order" (screen 46): the order is cancelled; the message to the Supplier, for the Owner's Send. */
  cancelOrder(roundSupplierId: unknown): Promise<{ supplierId: number; text: string }>;
  /** The delivery check of an order Stockvia placed without the Yes (screen 53): W, R and D side by side. */
  deliveryCheck(orderId: unknown): Promise<DeliveryCheck>;
  /** The Owner's choice per line: matched counts one more, read wrong resets, changed or sent less keeps the count. */
  checkDelivery(orderId: unknown, input: DeliveryCheckInput): Promise<DeliveryCheck>;
}

export interface NegotiationContext {
  db: Db;
  now: () => string;
  today: () => string;
  shop: string;
  /** `code`: the deterministic chat reader (no ILMU key): the first reply it reads from a Supplier is held. */
  reader: { reader: QuoteReader; using: "ilmu" | "sample" | "stand-in" | "code" };
  /** Hold prices whose reply does not say SST in or out (default on, the spec's rule). */
  sstHold?: boolean;
  /** The shop's language for messages to Suppliers (the Owner's setting). */
  language: () => Promise<MessageLanguage>;
  /** The Buy list (the draft orders' lines), by ingredient id. */
  buyList: () => Promise<{ needBy: string; lines: { ingredientId: number; quantity: number; neededBy?: string }[] }>;
  /** After the Owner's Yes and after the stop switch goes on again (ticket real-shop/07): transport and payouts. */
  fulfilment?: () => Fulfilment;
  /** The WhatsApp Business adapter is connected (ticket real-shop/19): its Suppliers may be allowed too. */
  whatsappBusiness?: boolean;
  /** The Telegram bot is connected (default true): a bound chat counts as a channel Stockvia sends on itself. */
  telegram?: boolean;
}

const MAX_TEXT = 4_000;

/** Supplier ids from outside (a server action): whole positive numbers only; anything else means "every Supplier". */
function onlyIds(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  if (value.length > 50 || !value.every((v) => Number.isSafeInteger(v) && v > 0)) throw new Error("Pick the Suppliers to ask");
  return value as number[];
}

export function negotiationScreens(bakery: Bakery, ctx: NegotiationContext): OwnerNegotiationLoop {
  const chat = () => bakery.supplierChat(OWNER, ctx.now);
  const loop = async () => {
    const language = await ctx.language();
    return negotiationLoopFor(ctx.db.as(OWNER), {
      chat: chat(), reader: ctx.reader.reader, now: ctx.now, today: ctx.today, shop: ctx.shop, language: () => language, holdFirstRead: ctx.reader.using === "code", sstHold: ctx.sstHold,
      whatsappBusiness: ctx.whatsappBusiness, telegram: ctx.telegram,
    });
  };
  const stop = () => stopSwitchFor(ctx.db.as(OWNER));
  const readerKind = (): "ilmu" | "code" | "stand-in" => (ctx.reader.using === "ilmu" ? "ilmu" : ctx.reader.using === "code" ? "code" : "stand-in");
  const known = async (id: unknown) => {
    const n = wholeId(id, "quote request");
    const [row] = await ctx.db.as(OWNER).query(`select 1 from round_suppliers where id = $1`, [n]);
    if (!row) throw new Error("Unknown quote request");
    return n;
  };

  /** Transport follows an order (ticket real-shop/07): a failure is logged, the order stands. */
  const transportFor = async (orderId: number): Promise<TransportView | null> => {
    if (!ctx.fulfilment) return null;
    try {
      return await ctx.fulfilment().afterOrder(orderId);
    } catch (error) {
      await agentEventsFor(ctx.db.as(OWNER)).record({
        kind: "held", by: "agent", at: ctx.now(), subject: { orderId },
        reason: `Transport not arranged: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 500),
      }).catch(() => undefined);
      return null;
    }
  };
  /** The trust ladder's step (ADR-0014): what every rule lets go is ordered, then transport follows. */
  const autoOrder = async () => {
    const done = await (await loop()).autoOrder();
    for (const o of done.ordered) await transportFor(o.orderId);
    return { ordered: done.ordered.length, held: done.held };
  };
  const bakeryLadder = () => trustLadderFor(ctx.db.as(OWNER), { now: ctx.now, whatsappBusiness: ctx.whatsappBusiness === true, telegram: ctx.telegram });
  const trustCtx = () => ({ db: ctx.db, now: ctx.now, today: ctx.today, shop: ctx.shop, reader: ctx.reader.reader, whatsappBusiness: ctx.whatsappBusiness === true, telegram: ctx.telegram, language: ctx.language });
  const supplierId = async (id: unknown) => {
    const n = wholeId(id, "Supplier");
    const [row] = await ctx.db.as(OWNER).query(`select 1 from suppliers where id = $1`, [n]);
    if (!row) throw new Error("Unknown Supplier");
    return n;
  };

  const screens: OwnerNegotiationLoop = {
    async askForQuotes(suppliers) {
      const { needBy, lines } = await ctx.buyList();
      return (await loop()).start({ needBy, lines, suppliers: onlyIds(suppliers) });
    },
    async previewQuotes(suppliers) {
      const { needBy, lines } = await ctx.buyList();
      return (await loop()).preview({ needBy, lines, suppliers: onlyIds(suppliers) });
    },
    start: async (input) => (await loop()).start({ needBy: realDay(input.needBy, "the delivery"), lines: input.lines }),
    async board() {
      const [ready, state] = await Promise.all([(await loop()).board(), stop().state()]);
      return { ...ready, automatic: state.automatic, reader: readerKind() };
    },
    async conversation(supplierId) {
      const [conversation, notes] = await Promise.all([chat().conversation(supplierId), (await loop()).notes(supplierId)]);
      return { ...conversation, notes, reader: readerKind() };
    },
    async yes(id, options) {
      const result = await (await loop()).yes(await known(id), { anyway: options?.anyway === true });
      // The order stands; when transport fails the Owner sees "book transport" on the order and the reason in the log.
      const transport = await transportFor(result.orderId);
      return { ...result, transport };
    },
    no: async (id) => (await loop()).no(await known(id)),
    async paste(id, text) {
      const body = typeof text === "string" ? text.trim() : "";
      if (!body) throw new Error("Paste their reply first");
      if (body.length > MAX_TEXT) throw new Error(`Keep a reply under ${MAX_TEXT} characters`);
      await (await loop()).paste(await known(id), body);
    },
    async enter(id, input) {
      const prices = (Array.isArray(input?.prices) ? input.prices : []).map((p) => ({
        ingredientId: wholeId(p.ingredientId, "item"),
        unitPrice: p.unitPrice === null || p.unitPrice === undefined || p.unitPrice === "" ? null : amount(p.unitPrice, "the price"),
      }));
      const arrivesOn = input?.arrivesOn === null || input?.arrivesOn === undefined || input?.arrivesOn === "" ? null : realDay(input.arrivesOn, "the arrival");
      await (await loop()).enter(await known(id), { prices, arrivesOn });
    },
    markOrderSent: async (id) => (await loop()).markOrderSent(await known(id)),
    async replied(supplierId) {
      await (await loop()).replied(supplierId);
      // A reply may close the round: what every rule lets go is ordered now (ADR-0014).
      await autoOrder();
    },
    tapped: async () => (await loop()).settle(),
    async chase() {
      const chased = await (await loop()).chase();
      // The hourly job also closes rounds after 12 hours, and places in shop hours what waited overnight.
      await autoOrder();
      return chased;
    },
    automaticSending: () => stop().state(),
    async setAutomaticSending(on) {
      if (typeof on !== "boolean") throw new Error("Choose on or off");
      await stop().set(on, ctx.now());
      if (!on) return { waiting: 0 };
      // Nothing that waited goes by itself (ADR-0014): the Owner sends or cancels each message. Bookings and
      // payouts that waited for the switch go on (they are not messages to a Supplier).
      if (ctx.fulfilment) await ctx.fulfilment().resume();
      return { waiting: (await chat().waiting()).length };
    },
    async waiting() {
      const list = await chat().waiting();
      const orders = await ctx.db.as(OWNER).query<{ order_paused_id: number; order_id: number }>(
        `select order_paused_id, order_id from round_suppliers where order_paused_id = any($1::bigint[])`, [list.map((w) => w.id)],
      );
      return list.map((w) => ({ ...w, orderId: Number(orders.find((x) => Number(x.order_paused_id) === w.id)?.order_id ?? 0) || null }));
    },
    async sendWaiting(id) {
      const sent = await chat().releasePaused(wholeId(id, "message"));
      // An order message that went now marks its order sent.
      await (await loop()).settle();
      return sent;
    },
    async cancelWaiting(id) {
      const pausedId = wholeId(id, "message");
      const [order] = await ctx.db.as(OWNER).query<{ order_id: number }>(`select order_id from round_suppliers where order_paused_id = $1 and order_id is not null`, [pausedId]);
      await chat().cancelPaused(pausedId);
      // An order whose message never went is no order: it is cancelled with its message, its part of the round is
      // no longer "ordered", and (placed without the Yes) it does not count toward the 5th-order Yes (review r1, N-9).
      if (order) {
        const o = ctx.db.as(OWNER);
        const [cancelled] = await o.transaction(async (tx) => {
          const rows = await tx.query<{ supplier_id: number; placed_by: string }>(
            `update purchase_orders set status = 'cancelled' where id = $1 and status = 'confirmed' returning supplier_id, placed_by`, [order.order_id],
          );
          if (rows.length) {
            await tx.query(`update round_suppliers set status = 'declined', version = version + 1 where order_id = $1 and status = 'ordered'`, [order.order_id]);
          }
          return rows;
        });
        if (cancelled?.placed_by === "agent") await bakeryLadder().unplaced(Number(cancelled.supplier_id));
      }
    },
    trust: async () => trustOf(trustCtx()),
    async allowSupplier(id) {
      await bakeryLadder().allow(await supplierId(id));
    },
    async stopSupplier(id) {
      await bakeryLadder().stop(await supplierId(id));
    },
    async setWeeklyCap(cap) {
      await bakeryLadder().setWeeklyCap(amount(cap, "the weekly total"));
    },
    autoOrder,
    readWrong: async (id) => (await loop()).readWrong(await known(id)),
    cancelOrder: async (id) => (await loop()).cancelOrder(await known(id)),
    deliveryCheck: async (id) => deliveryCheckOf(trustCtx(), wholeId(id, "order")),
    checkDelivery: async (id, input) => recordDeliveryCheck(trustCtx(), wholeId(id, "order"), input),
  };
  return screens;
}
