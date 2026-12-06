/**
 * The agent's log (spec "agent_events", ticket real-shop/04): what Stockvia read, drafted, held and
 * sent, the Owner's taps, and the minutes the Owner spent in Stockvia. Append-only and the Owner's
 * only (Postgres refuses Staff and every change). Other packages log through `record`; the shift
 * report and the burden account are read from it.
 *
 *   agentEventsFor(db.as(OWNER)).record({ kind: "read", by: "agent", at, counts: { replies: 1 }, subject: { supplierId } })
 */
import type { Session } from "../db/index.js";
import { agentEventsOn } from "./lib/log.js";
import type { AgentEvents } from "./lib/types.js";

export { EVENT_KINDS } from "./lib/types.js";
export type { AgentEvent, AgentEvents, EventKind, EventSubject, NewAgentEvent, ShiftReport } from "./lib/types.js";

export function agentEventsFor(session: Session): AgentEvents {
  return agentEventsOn(session);
}
