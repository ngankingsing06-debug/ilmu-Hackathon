/**
 * stop-switch: the Owner's "Automatic sending" (ADR-0007, ADR-0012, ticket real-shop/06). Off pauses every
 * message, booking or payment Stockvia would make on its own, on every port. Each port's send point asks
 * `automatic()` right before it calls the port; the Owner's own taps are not paused.
 *
 *   const stop = stopSwitchFor(db.as(OWNER));
 *   if (!(await stop.automatic())) → keep the step waiting, log `held`
 *
 * Owner only: Postgres refuses Staff the setting (agent_settings, migrations 0018 and 0024).
 */
import { agentEventsFor } from "../agent-events/index.js";
import type { Session } from "../db/index.js";

export interface StopSwitch {
  /** True while Stockvia may send on its own. Read at every send point, never cached. */
  automatic(): Promise<boolean>;
  state(): Promise<{ automatic: boolean; changedAt: string | null }>;
  /** The Owner's tap on the switch, logged. `at` is a time with its zone. */
  set(automatic: boolean, at: string): Promise<void>;
}

/** Why a step waits while the switch is off, as the log and the screens say it. */
export const PAUSED_REASON = "Automatic sending is off: this message waits until you turn it on";

export function stopSwitchFor(session: Session): StopSwitch {
  async function state() {
    const [row] = await session.query<{ auto_send: boolean; auto_send_changed_at: string | Date | null }>(
      `select auto_send, auto_send_changed_at from agent_settings where id = 1`,
    );
    if (!row) throw new Error("The shop's agent settings are missing");
    return { automatic: row.auto_send, changedAt: row.auto_send_changed_at === null ? null : new Date(row.auto_send_changed_at).toISOString() };
  }
  return {
    state,
    automatic: async () => (await state()).automatic,
    async set(automatic, at) {
      await session.transaction(async (tx) => {
        await tx.query(`update agent_settings set auto_send = $1, auto_send_changed_at = $2 where id = 1`, [automatic, at]);
        await agentEventsFor(tx).record({ kind: "owner_tap", by: "person", at, reason: automatic ? "Automatic sending on" : "Automatic sending off" });
      });
    },
  };
}
