/**
 * The bakery's day: the one place the API layer and the simulate script talk to.
 * `openBakery` wires the database and the Vision adapter into the operations of a day;
 * every operation is taken as an Actor (Owner or Staff), and what Staff may not do or see
 * is refused by the database, not just by this layer.
 *
 *   morning   bakePlan(STAFF).confirm        production recorded, ingredients consumed by Recipe
 *   delivery  receiving(STAFF).start … close  Accepted Quantity into stock, rejections → Return drafts
 *   closing   sales(OWNER).importPosCsv       sold / left / Sell-out times
 *   evening   planning(OWNER).planBakeDay     tomorrow's Bake Plan with reasons
 *             orders(OWNER).suggest           draft purchase orders per Supplier
 *             agent(OWNER).orderMessages …    messages the Owner sends from WhatsApp
 */
import { agentEventsFor, type AgentEvents } from "../agent-events/index.js";
import { authFor, type Auth } from "../auth/index.js";
import { bakePlanFor, type BakePlan } from "../bake-plan/index.js";
import { catalogFor, type Catalog } from "../catalog/index.js";
import { connectionsFromEnv, type SupplierMessaging } from "../connections/index.js";
import { OWNER, type Actor, type Db } from "../db/index.js";
import { ordersFor, type Orders } from "../purchasing/orders.js";
import { purchasingAssistantFor, type PurchasingAssistant } from "../purchasing/assistant.js";
import { negotiationsFor, type Negotiations } from "../purchasing/negotiations.js";
import { dealsFor, type Deals } from "../purchasing/deals.js";
import { supplierQuotesFor, type SupplierQuotes } from "../purchasing/supplier-quotes.js";
import { receivingFor, type Receiving } from "../receiving/index.js";
import { returnsFor, type Returns } from "../returns/index.js";
import { salesFor, type Sales, type SalesEvidence } from "../sales/index.js";
import { stockFor, type Stock } from "../stock/index.js";
import { supplierChatFor, type SupplierChat } from "../supplier-chat/index.js";
import type { Vision } from "../vision/index.js";
import { agentFor, type AgentDesk } from "./lib/messages.js";
import { insightsFor, planningFor, type Insights, type Planning } from "./lib/planning.js";

export type { AgentDesk } from "./lib/messages.js";
export type { Insights, InsightsReport, LostSale, PlannedProduct, Planning, ProjectedStock } from "./lib/planning.js";
export type { FestivalSeason, FestivalStock, FestivalStockItem, ShopKitDemand } from "./lib/festival.js";
export { addDays } from "./lib/planning.js";
export type { SalesEvidence } from "../sales/index.js";

export interface Bakery {
  /** Signing in: the Owner with phone and password, Staff with a PIN (no Actor needed yet). */
  auth: Auth;
  /** Retail (Q37): the products the shop sells, each its own stock item. */
  catalog(actor: Actor): Catalog;
  receiving(actor: Actor): Receiving;
  stock(actor: Actor): Stock;
  returns(actor: Actor): Returns;
  sales(actor: Actor): Sales;
  bakePlan(actor: Actor): BakePlan;
  planning(actor: Actor, evidence?: SalesEvidence): Planning;
  insights(actor: Actor, evidence?: SalesEvidence): Insights;
  orders(actor: Actor): Orders;
  /** Supplier quotes per item and their comparison (the AI Purchasing Assistant, Q39). Owner only. */
  quotes(actor: Actor): SupplierQuotes;
  /** The assistant's limits and facts (ADR-0007). Owner only. */
  assistant(actor: Actor): PurchasingAssistant;
  /** Negotiations with Suppliers, kept with every message (ADR-0007). Owner only. */
  negotiations(actor: Actor): Negotiations;
  agent(actor: Actor): AgentDesk;
  /** Whole-order deals and the Owner's chosen Suppliers (review 2026-12-04 r3). Owner only. */
  deals(actor: Actor): Deals;
  /** The agent's log: what it read, drafted, held and sent, and the Owner's taps and minutes (ticket real-shop/04). Owner only. */
  events(actor: Actor): AgentEvents;
  /**
   * Suppliers on the shop's own channel (ticket real-shop/05): one-time Telegram links, the webhook, and
   * every message in and out kept and logged. `now` is the store's clock (a time with its zone). Owner only.
   */
  supplierChat(actor: Actor, now: () => string): SupplierChat;
}

export interface BakeryOptions {
  db: Db;
  vision: Vision;
  /** How the bakery signs its messages to Suppliers. */
  name?: string;
  retail?: boolean;
  /** Closing time in minutes after midnight (default 20:00). */
  closeMinute?: number;
  /** How Suppliers are messaged (ADR-0012); default the stand-in: every message prepared for WhatsApp. */
  messaging?: SupplierMessaging;
}

export function openBakery({ db, vision, name = "Our bakery", retail = false, closeMinute = 20 * 60, messaging = connectionsFromEnv({}).messaging }: BakeryOptions): Bakery {
  return {
    auth: authFor(db),
    catalog: (actor) => catalogFor(db.as(actor)),
    receiving: (actor) => receivingFor(db.as(actor), vision),
    // The use-first list reads the ledger as the Owner and hands Staff dates only (Q27).
    stock: (actor) => stockFor(db.as(actor), db.as(OWNER)),
    returns: (actor) => returnsFor(db.as(actor)),
    sales: (actor) => salesFor(db.as(actor), { retail }),
    bakePlan: (actor) => {
      if (retail) throw new Error("Production is unavailable for retail stock");
      return bakePlanFor(db.as(actor));
    },
    planning: (actor, evidence) => planningFor(db.as(actor), { closeMinute, retail }, evidence),
    insights: (actor, evidence) => insightsFor(db.as(actor), { closeMinute, retail }, evidence),
    orders: (actor) => ordersFor(db.as(actor)),
    quotes: (actor) => supplierQuotesFor(db.as(actor)),
    assistant: (actor) => purchasingAssistantFor(db.as(actor)),
    negotiations: (actor) => negotiationsFor(db.as(actor), { shop: name }),
    agent: (actor) => agentFor(db.as(actor), { bakeryName: name }),
    deals: (actor) => dealsFor(db.as(actor)),
    events: (actor) => agentEventsFor(db.as(actor)),
    supplierChat: (actor, now) => supplierChatFor(db.as(actor), { messaging, now, shop: name }),
  };
}
