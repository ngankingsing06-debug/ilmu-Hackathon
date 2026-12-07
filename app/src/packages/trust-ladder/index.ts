/**
 * trust-ladder: per Supplier, the agent earns ordering without the Owner's Yes (ticket real-shop/19, ADR-0014,
 * amends ADR-0010 and ADR-0012; design pic/stockvia-shop-9-trust-and-waste.png 44–47 and 53).
 *
 * A reading counts when the Owner says Yes to it unchanged, or confirms a held reading unchanged; a delivery that
 * matches its order counts one more. "Stockvia read it wrong" puts the Supplier back to 0. Asking a better price,
 * or No, changes nothing. After 5 in a row the Owner may allow the Supplier (only one Stockvia reaches by itself);
 * then the round's best offer is ordered without the Yes once the round closes, within the Owner's limit for one
 * order and the weekly total, no line held, automatic sending on, and every 5th order still asks the Yes.
 *
 *   const ladder = trustLadderFor(db.as(OWNER), { now, whatsappBusiness });
 *   await ladder.list()                → each Supplier's count, level, channel, last check
 *   mayOrderAlone({ ... })              → go, or why it waits
 *   deliveryVerdict({ written, ordered, delivered, ... }) → pre-selected outcome of a delivery check
 *
 * Owner only: Postgres refuses Staff its tables (migration 0046).
 */
import type { Session } from "../db/index.js";
import { ladderOn, type TrustLadder, type TrustLadderOptions } from "./lib/ladder.js";

export type { TrustLadder, TrustLadderOptions, TrustStanding } from "./lib/ladder.js";
export type { AutoOrderDecision, AutoOrderWait, DeliveryVerdict, TrustChannel } from "./lib/rules.js";
export { DEFAULT_WEEKLY_CAP, READINGS_TO_ALLOW, ROUND_HOURS, YES_CHECK_EVERY, deliveryVerdict, mayOrderAlone, nextYesCheckIn, roundClosed, weekOf } from "./lib/rules.js";

export function trustLadderFor(session: Session, options: TrustLadderOptions): TrustLadder {
  return ladderOn(session, options);
}
