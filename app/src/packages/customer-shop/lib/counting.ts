import type { Session } from "../../db/index.js";
import { iso, json } from "./read.js";

/** What one matching run did (migration 0032). */
export interface MatchRun {
  /** Orders linked to their POS receipt now: by the order number in the note, or by the one receipt holding all their lines. */
  matched: { order: string; how: "note" | "lines"; late: boolean }[];
  /** Orders whose receipt was not in an import that covers a day past their ring-up: they now count from the online order. */
  unmatched: string[];
  /** Orders with more than one possible receipt: nothing was linked. */
  ambiguous: string[];
}

export interface CountCheck {
  orderNumber: string;
  /** not_in_pos: it counts from the online order. linked_late: its receipt turned up and was linked. choose: pick its receipt. */
  kind: "not_in_pos" | "linked_late" | "choose";
  /** The day it was rung up (Malaysia). */
  rungUpOn: string;
  /** The last day the POS imports cover. */
  salesTo: string | null;
  /** choose: the receipts that hold all of the order's items on that day. */
  candidates: { receiptId: number; posReceipt: string; soldAt: string; lines: number }[];
}

/**
 * Counting each online sale once (spec "Counting each sale once"): the Owner's desk links online orders to
 * the POS receipts that rang them up, after each import and whenever the Owner opens the home page.
 */
export interface Counting {
  match(now: string): Promise<MatchRun>;
  /** The count-check lines for the Owner's home page: each until the Owner taps OK (or picks the receipt). */
  checks(): Promise<CountCheck[]>;
  seen(orderNumber: string, at: string): Promise<void>;
  /** The Owner's choice between candidate receipts. */
  link(orderNumber: string, receiptId: number, now: string): Promise<void>;
}

export function countingFor(session: Session): Counting {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner's desk matches online orders to the POS");
  };
  return {
    async match(now) {
      ownerOnly();
      const [row] = await session.query<{ run: unknown }>(`select match_online_orders($1::timestamptz) as run`, [now]);
      const run = json<{ matched: MatchRun["matched"]; unmatched: string[]; ambiguous: { order: string }[] }>(row!.run);
      return { matched: run.matched, unmatched: run.unmatched, ambiguous: run.ambiguous.map((a) => a.order) };
    },

    async checks() {
      ownerOnly();
      const rows = await session.query<{ order_number: string; id: number; day: string; covered: string | null; receipt: number | null; unmatched: boolean }>(
        `select o.order_number, o.id, (o.rung_up_at at time zone 'Asia/Kuala_Lumpur')::date as day,
                (select max(covers_to) from pos_imports where undone_at is null) as covered,
                o.pos_receipt_id as receipt, o.unmatched_at is not null as unmatched
         from online_orders o
         where o.status in ('picked_up', 'handed_over') and o.rung_up_at is not null and o.count_seen_at is null
           and (o.unmatched_at is not null or o.pos_receipt_id is null)
         order by o.id`,
      );
      const out: CountCheck[] = [];
      for (const r of rows) {
        const base = { orderNumber: r.order_number, rungUpOn: r.day, salesTo: r.covered };
        if (r.receipt !== null) {
          out.push({ ...base, kind: "linked_late", candidates: [] });
          continue;
        }
        const candidates = await session.query<{ id: number; pos: string; sold_at: unknown; lines: number }>(
          `select r.id, r.pos_receipt_id as pos, r.sold_at, (select count(*) from sales_lines s where s.receipt_id = r.id)::int as lines
           from online_order_receipt_candidates($1) c join sales_receipts r on r.id = c.receipt_id order by r.sold_at, r.id`,
          [r.id],
        );
        if (candidates.length > 1) out.push({ ...base, kind: "choose", candidates: candidates.map((c) => ({ receiptId: Number(c.id), posReceipt: c.pos, soldAt: iso(c.sold_at)!, lines: Number(c.lines) })) });
        else if (r.unmatched) out.push({ ...base, kind: "not_in_pos", candidates: [] });
      }
      return out;
    },

    async seen(orderNumber, at) {
      ownerOnly();
      await session.query(`update online_orders set count_seen_at = $2::timestamptz where order_number = $1 and count_seen_at is null`, [orderNumber, at]);
    },

    async link(orderNumber, receiptId, now) {
      ownerOnly();
      await session.query(`select link_online_order_receipt($1::timestamptz, $2, $3)`, [now, orderNumber, receiptId]);
    },
  };
}
