/**
 * supplier-answer: Stockvia answers a Supplier's question on Telegram (user 2026-12-08).
 *
 * Retrieval, then generation, then a check, in that order:
 *   1. code retrieves what the shop's records say that THIS Supplier may know (lib/facts.ts): the delivery
 *      address and hours, the latest quote request to them, the orders with them and their payment. The Owner's
 *      price limits, other Suppliers, stock and sales are never selected, so no wording can leak them;
 *   2. the model (ILMU, ilmu.ts) writes the words from those facts only, or hands off to the Owner;
 *   3. code checks the words (lib/check.ts): an amount of money the records do not hold, or words that agree to
 *      something, never go out. A hand-off's sentence is code's own, in the Supplier's language.
 * The model decides nothing (ADR-0007): prices are read and decided by the negotiation loop; an answer here only
 * tells, or says the Owner will reply. A hand-off is logged as held, so the Owner sees it.
 *
 *   const answers = supplierAnswersFor(db.as(OWNER), { chat, model, now, today, shop });
 *   await answers.answer(supplierId)   → answered | nothing | handed
 *
 * Owner only: it reads orders and prices (Postgres refuses Staff those tables).
 */
import type { Session } from "../db/index.js";
import { answersOn, type Options } from "./lib/answers.js";
import type { SupplierAnswers } from "./lib/types.js";

export type { AnswerModel, Answered, Asked, SupplierAnswers, Written } from "./lib/types.js";
export type { Options as SupplierAnswerOptions } from "./lib/answers.js";
export { handoffReply } from "./lib/check.js";

export function supplierAnswersFor(session: Session, options: Options): SupplierAnswers {
  return answersOn(session, options);
}
