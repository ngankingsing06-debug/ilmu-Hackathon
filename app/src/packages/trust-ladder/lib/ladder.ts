import { agentEventsFor } from "../../agent-events/index.js";
import type { Session } from "../../db/index.js";
import { DEFAULT_WEEKLY_CAP, READINGS_TO_ALLOW, nextYesCheckIn, weekOf, type DeliveryVerdict, type TrustChannel } from "./rules.js";

export interface TrustLadderOptions {
  /** The store's clock: a time with its zone. */
  now: () => string;
  /** The WhatsApp Business adapter is connected: a Supplier with a WhatsApp number is reached by Stockvia itself. */
  whatsappBusiness?: boolean;
  /**
   * The Telegram bot is connected (default true): a bound chat is then a channel Stockvia sends on itself. False: its
   * messages are only prepared for the Owner, so the Supplier cannot be allowed (review r1, N-4).
   */
  telegram?: boolean;
}

/** One Supplier's place on the ladder (screens 44 and 47). */
export interface TrustStanding {
  supplierId: number;
  supplier: string;
  /** Readings confirmed unchanged in a row (and deliveries that matched). */
  inARow: number;
  allowed: boolean;
  allowedAt: string | null;
  channel: TrustChannel;
  /** The Owner may allow it now: 5 in a row, on a channel Stockvia sends on itself, not allowed yet. */
  canAllow: boolean;
  /** While allowed: orders until the next one that asks the Yes (1: the next one). */
  nextYesCheckIn: number | null;
  ordersSinceYes: number;
  lastCheck: { at: string; verdict: DeliveryVerdict } | null;
  lastReset: { at: string; reason: string | null } | null;
  /** The items they supply, by name. */
  items: string[];
}

export interface TrustLadder {
  list(): Promise<TrustStanding[]>;
  standing(supplierId: number): Promise<TrustStanding>;
  /** One reading confirmed unchanged (the Owner's Yes, a held reading confirmed, a delivery that matched): +1. */
  confirmed(supplierId: number, input: { reason: string; by: "person" | "agent" }): Promise<void>;
  /** "Stockvia read it wrong": back to 0, and no longer allowed. */
  readWrong(supplierId: number, input: { reason: string }): Promise<void>;
  /** The Owner's one tap after 5 in a row. Refused below 5, or on a channel the Owner sends by hand. */
  allow(supplierId: number): Promise<void>;
  /** "Stop: every order waits for me". The count is kept. */
  stop(supplierId: number): Promise<void>;
  /** An order placed without the Yes: one more toward the next Yes check. */
  placedAlone(supplierId: number): Promise<void>;
  /** An order placed without the Yes was cancelled: it no longer counts toward the next Yes check (review r1, N-9). */
  unplaced(supplierId: number): Promise<void>;
  /** The Owner said Yes to an order of this Supplier: the Yes check starts again. */
  saidYes(supplierId: number): Promise<void>;
  /** The delivery check's outcome, shown on screen 44 ("delivery Thu 3 Dec matched ✓"). */
  /** `at`: when the delivery came (default now); screen 44 shows that day. */
  checked(supplierId: number, verdict: DeliveryVerdict, at?: string): Promise<void>;
  /** Stockvia's own orders this week (Mon–Sun, Malaysia), all Suppliers, against the weekly total. */
  week(): Promise<{ monday: string; spent: number; cap: number; orders: number }>;
  setWeeklyCap(cap: number): Promise<void>;
}

type Row = {
  id: number; name: string; whatsapp: string | null; chat_id: string | null; in_a_row: number | null; allowed: boolean | null; allowed_at: string | Date | null;
  orders_since_yes: number | null; last_check: DeliveryVerdict | null; last_check_at: string | Date | null; reset_at: string | Date | null; reset_reason: string | null;
  items: string[] | null;
};

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

export function ladderOn(session: Session, o: TrustLadderOptions): TrustLadder {
  const log = (s: Session) => agentEventsFor(s);

  async function rows(onlyId?: number): Promise<TrustStanding[]> {
    const found = await session.query<Row>(
      `select s.id, s.name, s.whatsapp, c.chat_id, t.in_a_row, t.allowed, t.allowed_at, t.orders_since_yes, t.last_check, t.last_check_at, t.reset_at, t.reset_reason,
              (select array_agg(distinct i.name order by i.name) from ingredients i
                where i.default_supplier_id = s.id
                   or exists (select 1 from supplier_prices p where p.supplier_id = s.id and p.ingredient_id = i.id)
                   or exists (select 1 from supplier_quotes q where q.supplier_id = s.id and q.ingredient_id = i.id and q.source <> 'sample')) as items
       from suppliers s left join supplier_trust t on t.supplier_id = s.id left join supplier_chats c on c.supplier_id = s.id
       where ($1::bigint is null or s.id = $1) and not s.is_contract
       order by s.name`,
      [onlyId ?? null],
    );
    return found.map((r) => {
      const channel: TrustChannel = r.chat_id && o.telegram !== false ? "telegram" : o.whatsappBusiness && r.whatsapp ? "whatsapp_business" : "manual";
      const inARow = Number(r.in_a_row ?? 0);
      const allowed = r.allowed === true;
      const since = Number(r.orders_since_yes ?? 0);
      return {
        supplierId: Number(r.id), supplier: r.name, inARow, allowed, allowedAt: iso(r.allowed_at), channel,
        canAllow: !allowed && inARow >= READINGS_TO_ALLOW && channel !== "manual",
        nextYesCheckIn: allowed ? nextYesCheckIn(since) : null,
        ordersSinceYes: since,
        lastCheck: r.last_check && r.last_check_at ? { at: iso(r.last_check_at)!, verdict: r.last_check } : null,
        lastReset: r.reset_at ? { at: iso(r.reset_at)!, reason: r.reset_reason } : null,
        items: r.items ?? [],
      };
    });
  }

  async function standing(supplierId: number) {
    const [s] = await rows(supplierId);
    if (!s) throw new Error("No such Supplier");
    return s;
  }

  const ensure = (s: Session, supplierId: number) => s.query(`insert into supplier_trust (supplier_id) values ($1) on conflict (supplier_id) do nothing`, [supplierId]);

  const ladder: TrustLadder = {
    list: () => rows(),
    standing,

    async confirmed(supplierId, { reason, by }) {
      await session.transaction(async (tx) => {
        await ensure(tx, supplierId);
        await tx.query(`update supplier_trust set in_a_row = in_a_row + 1 where supplier_id = $1`, [supplierId]);
        await log(tx).record({ kind: "confirmed", by, at: o.now(), counts: { readings: 1 }, reason: reason.slice(0, 500), subject: { supplierId } });
      });
    },

    async readWrong(supplierId, { reason }) {
      await session.transaction(async (tx) => {
        await ensure(tx, supplierId);
        const at = o.now();
        await tx.query(
          `update supplier_trust set in_a_row = 0, allowed = false, allowed_at = null, orders_since_yes = 0, reset_at = $2, reset_reason = $3 where supplier_id = $1`,
          [supplierId, at, reason.slice(0, 500)],
        );
        await log(tx).record({ kind: "corrected", by: "person", at, reason: reason.slice(0, 500), subject: { supplierId } });
      });
    },

    async allow(supplierId) {
      const s = await standing(supplierId);
      if (s.allowed) return;
      if (s.channel === "manual") throw new Error(`${s.supplier} gets messages you send yourself: only a Supplier Stockvia reaches on its own can be allowed`);
      if (s.inARow < READINGS_TO_ALLOW) throw new Error(`${s.supplier} has ${s.inARow} of ${READINGS_TO_ALLOW} readings right in a row: allow them after ${READINGS_TO_ALLOW}`);
      await session.transaction(async (tx) => {
        await ensure(tx, supplierId);
        const at = o.now();
        await tx.query(`update supplier_trust set allowed = true, allowed_at = $2, orders_since_yes = 0 where supplier_id = $1`, [supplierId, at]);
        await log(tx).record({ kind: "owner_tap", by: "person", at, reason: `Let Stockvia order from ${s.supplier}`, subject: { supplierId } });
      });
    },

    async stop(supplierId) {
      const s = await standing(supplierId);
      await session.transaction(async (tx) => {
        await ensure(tx, supplierId);
        const at = o.now();
        await tx.query(`update supplier_trust set allowed = false, allowed_at = null where supplier_id = $1`, [supplierId]);
        await log(tx).record({ kind: "owner_tap", by: "person", at, reason: `Stop: every order from ${s.supplier} waits for your Yes`, subject: { supplierId } });
      });
    },

    async placedAlone(supplierId) {
      await ensure(session, supplierId);
      await session.query(`update supplier_trust set orders_since_yes = least(orders_since_yes + 1, 4) where supplier_id = $1`, [supplierId]);
    },

    async unplaced(supplierId) {
      await session.query(`update supplier_trust set orders_since_yes = greatest(orders_since_yes - 1, 0) where supplier_id = $1`, [supplierId]);
    },

    async saidYes(supplierId) {
      await session.query(`update supplier_trust set orders_since_yes = 0 where supplier_id = $1`, [supplierId]);
    },

    async checked(supplierId, verdict, at) {
      await ensure(session, supplierId);
      await session.query(`update supplier_trust set last_check = $2, last_check_at = $3 where supplier_id = $1`, [supplierId, verdict, at ?? o.now()]);
    },

    async week() {
      const w = weekOf(o.now());
      const [row] = await session.query<{ spent: string | null; orders: string; cap: string }>(
        `select (select coalesce(sum(total), 0) from purchase_orders where placed_by = 'agent' and status <> 'cancelled' and confirmed_at >= $1 and confirmed_at < $2) as spent,
                (select count(*) from purchase_orders where placed_by = 'agent' and status <> 'cancelled' and confirmed_at >= $1 and confirmed_at < $2) as orders,
                (select weekly_order_cap from agent_settings where id = 1) as cap`,
        [w.from, w.to],
      );
      return { monday: w.monday, spent: Number(row?.spent ?? 0), orders: Number(row?.orders ?? 0), cap: row?.cap === undefined || row.cap === null ? DEFAULT_WEEKLY_CAP : Number(row.cap) };
    },

    async setWeeklyCap(cap) {
      if (!(Number.isFinite(cap) && cap > 0 && cap <= 10_000_000)) throw new Error("Enter the weekly total in RM (more than 0)");
      await session.transaction(async (tx) => {
        await tx.query(`update agent_settings set weekly_order_cap = $1 where id = 1`, [Math.round(cap * 100) / 100]);
        await log(tx).record({ kind: "owner_tap", by: "person", at: o.now(), reason: `Weekly total for Stockvia's own orders: RM ${cap.toFixed(2)}` });
      });
    },
  };
  return ladder;
}
