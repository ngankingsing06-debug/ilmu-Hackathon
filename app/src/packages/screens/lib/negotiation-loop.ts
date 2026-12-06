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
import type { Conversation } from "../../supplier-chat/index.js";
import { agentEventsFor } from "../../agent-events/index.js";
import type { Fulfilment, TransportView } from "../../fulfilment/index.js";
import { amount, realDay, wholeId } from "./purchasing-checks.js";

export type { OfferLine as OwnerOfferLine, ReadyToOrder as OwnerReadyToOrder, RoundNote as OwnerRoundNote, StartResult as OwnerStartResult, SupplierOrder as OwnerSupplierOrder } from "../../negotiation-loop/index.js";

export interface OwnerNegotiationLoop {
  /** The Buy list's items to quote, in one tap: each Supplier who sells them gets one request. */
  askForQuotes(): Promise<StartResult>;
  /** The quote requests that one tap would send now, for the same Buy list; nothing is saved or sent. */
  previewQuotes(): Promise<RoundPreview>;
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
  automaticSending(): Promise<{ automatic: boolean; changedAt: string | null }>;
  /** The stop switch (screen 23). On again: the messages that waited go out, and orders among them count as sent. */
  setAutomaticSending(on: unknown): Promise<{ released: number }>;
}

export interface NegotiationContext {
  db: Db;
  now: () => string;
  today: () => string;
  shop: string;
  /** `code`: the deterministic chat reader (no ILMU key): the first reply it reads from a Supplier is held. */
  reader: { reader: QuoteReader; using: "ilmu" | "sample" | "stand-in" | "code" };
  /** The shop's language for messages to Suppliers (the Owner's setting). */
  language: () => Promise<MessageLanguage>;
  /** The Buy list (the draft orders' lines), by ingredient id. */
  buyList: () => Promise<{ needBy: string; lines: { ingredientId: number; quantity: number; neededBy?: string }[] }>;
  /** After the Owner's Yes and after the stop switch goes on again (ticket real-shop/07): transport and payouts. */
  fulfilment?: () => Fulfilment;
}

const MAX_TEXT = 4_000;

export function negotiationScreens(bakery: Bakery, ctx: NegotiationContext): OwnerNegotiationLoop {
  const chat = () => bakery.supplierChat(OWNER, ctx.now);
  const loop = async () => {
    const language = await ctx.language();
    return negotiationLoopFor(ctx.db.as(OWNER), {
      chat: chat(), reader: ctx.reader.reader, now: ctx.now, today: ctx.today, shop: ctx.shop, language: () => language, holdFirstRead: ctx.reader.using === "code",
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

  const screens: OwnerNegotiationLoop = {
    async askForQuotes() {
      const { needBy, lines } = await ctx.buyList();
      return (await loop()).start({ needBy, lines });
    },
    async previewQuotes() {
      const { needBy, lines } = await ctx.buyList();
      return (await loop()).preview({ needBy, lines });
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
      let transport: TransportView | null = null;
      if (ctx.fulfilment) {
        try {
          transport = await ctx.fulfilment().afterOrder(result.orderId);
        } catch (error) {
          // The order stands; the Owner sees "book transport" on the order and the reason in the log.
          await agentEventsFor(ctx.db.as(OWNER)).record({
            kind: "held", by: "agent", at: ctx.now(), subject: { orderId: result.orderId },
            reason: `Transport not arranged: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 500),
          }).catch(() => undefined);
        }
      }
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
    replied: async (supplierId) => (await loop()).replied(supplierId),
    automaticSending: () => stop().state(),
    async setAutomaticSending(on) {
      if (typeof on !== "boolean") throw new Error("Choose on or off");
      await stop().set(on, ctx.now());
      if (!on) return { released: 0 };
      const released = await chat().releasePaused();
      await (await loop()).settle();
      // Bookings and payouts that waited for the switch go too.
      if (ctx.fulfilment) await ctx.fulfilment().resume();
      return { released };
    },
  };
  return screens;
}
