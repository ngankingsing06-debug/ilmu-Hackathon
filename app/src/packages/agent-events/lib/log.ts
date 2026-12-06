import type { Session } from "../../db/index.js";
import { LONGEST_WINDOW, shiftReport, weekStart } from "./report.js";
import { EVENT_KINDS, type AgentEvent, type AgentEvents, type NewAgentEvent } from "./types.js";

/** One database per shop today (migration 0021). */
const SHOP = "main";
const MAX_REASON = 500;
/** "2026-12-04T07:00:00+08:00" or "…Z": a moment, never a wall-clock time without its zone. */
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function checked(event: NewAgentEvent) {
  if (!(EVENT_KINDS as readonly string[]).includes(event.kind)) throw new Error(`Unknown event kind: ${String(event.kind)}`);
  if (event.by !== "agent" && event.by !== "person") throw new Error("An event is by the agent or by a person");
  if (typeof event.at !== "string" || !MOMENT.test(event.at) || Number.isNaN(Date.parse(event.at))) throw new Error(`Not a time with its zone: ${String(event.at)}`);
  const counts = event.counts ?? {};
  for (const [name, value] of Object.entries(counts)) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error(`The count "${name}" must be a number of zero or more`);
  }
  const reason = typeof event.reason === "string" && event.reason.trim() ? event.reason.trim().slice(0, MAX_REASON) : null;
  return { counts, reason, subject: event.subject ?? {} };
}

export function agentEventsOn(session: Session): AgentEvents {
  const events: AgentEvents = {
    async record(event) {
      const { counts, reason, subject } = checked(event);
      const agent = event.by === "agent";
      await session.query(
        `insert into agent_events (shop, at, kind, actor, actor_name, counts, reason, subject) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [SHOP, event.at, event.kind, agent ? "agent" : session.actor.role, agent ? "Stockvia" : session.actor.name, JSON.stringify(counts), reason, JSON.stringify(subject)],
      );
    },

    list: ({ from, to, kinds }) =>
      session.query<AgentEvent>(
        `select e.id, e.at, e.kind, e.actor, e.actor_name as "actorName", e.counts, e.reason, e.subject,
                s.name as supplier, i.name as item
         from agent_events e
         left join suppliers s on s.id = (case when jsonb_typeof(e.subject -> 'supplierId') = 'number' then (e.subject ->> 'supplierId')::bigint end)
         left join ingredients i on i.id = (case when jsonb_typeof(e.subject -> 'ingredientId') = 'number' then (e.subject ->> 'ingredientId')::bigint end)
         where e.shop = $1 and e.at >= $2::timestamptz and e.at < $3::timestamptz and ($4::text[] is null or e.kind = any($4::text[]))
         order by e.at, e.id`,
        [SHOP, from, to, kinds ?? null],
      ).then((rows) => rows.map((r) => ({ ...r, id: Number(r.id), at: new Date(r.at).toISOString() }))),

    async latest(kind) {
      const [row] = await session.query<AgentEvent>(
        `select e.id, e.at, e.kind, e.actor, e.actor_name as "actorName", e.counts, e.reason, e.subject, null as supplier, null as item
         from agent_events e where e.shop = $1 and e.kind = $2 order by e.at desc, e.id desc limit 1`,
        [SHOP, kind],
      );
      return row ? { ...row, id: Number(row.id), at: new Date(row.at).toISOString() } : null;
    },

    async shift(now) {
      const at = Date.parse(now);
      if (!MOMENT.test(now) || Number.isNaN(at)) throw new Error(`Not a time with its zone: ${now}`);
      // The longest window or the week, whichever starts first; to just after now (the list's end is exclusive).
      const from = new Date(Math.min(at - LONGEST_WINDOW, weekStart(at).at)).toISOString();
      const [all, baseline] = await Promise.all([
        events.list({ from, to: new Date(at + 1).toISOString() }),
        events.latest("baseline"),
      ]);
      return shiftReport(all, at, baseline);
    },
  };
  return events;
}
