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
import { authFor, type Auth } from "../auth/index.js";
import { bakePlanFor, type BakePlan } from "../bake-plan/index.js";
import { OWNER, type Actor, type Db } from "../db/index.js";
import { ordersFor, type Orders } from "../purchasing/orders.js";
import { receivingFor, type Receiving } from "../receiving/index.js";
import { returnsFor, type Returns } from "../returns/index.js";
import { salesFor, type Sales, type SalesEvidence } from "../sales/index.js";
import { stockFor, type Stock } from "../stock/index.js";
import type { Vision } from "../vision/index.js";
import { agentFor, type AgentDesk } from "./lib/messages.js";
import { insightsFor, planningFor, type Insights, type Planning } from "./lib/planning.js";

export type { AgentDesk } from "./lib/messages.js";
export type { Insights, InsightsReport, LostSale, PlannedProduct, Planning } from "./lib/planning.js";
export { addDays } from "./lib/planning.js";
export type { SalesEvidence } from "../sales/index.js";

export interface Bakery {
  /** Signing in: the Owner with phone and password, Staff with a PIN (no Actor needed yet). */
  auth: Auth;
  receiving(actor: Actor): Receiving;
  stock(actor: Actor): Stock;
  returns(actor: Actor): Returns;
  sales(actor: Actor): Sales;
  bakePlan(actor: Actor): BakePlan;
  planning(actor: Actor, evidence?: SalesEvidence): Planning;
  insights(actor: Actor, evidence?: SalesEvidence): Insights;
  orders(actor: Actor): Orders;
  agent(actor: Actor): AgentDesk;
}

export interface BakeryOptions {
  db: Db;
  vision: Vision;
  /** How the bakery signs its messages to Suppliers. */
  name?: string;
  retail?: boolean;
  /** Closing time in minutes after midnight (default 20:00). */
  closeMinute?: number;
}

export function openBakery({ db, vision, name = "Our bakery", retail = false, closeMinute = 20 * 60 }: BakeryOptions): Bakery {
  return {
    auth: authFor(db),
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
    agent: (actor) => agentFor(db.as(actor), { bakeryName: name }),
  };
}
