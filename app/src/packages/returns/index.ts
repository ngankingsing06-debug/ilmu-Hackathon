/**
 * Returns: claims against a Supplier for goods rejected at Inspection. A Return starts as a
 * draft when a Delivery is closed with a Rejected Quantity; the Owner requests it within the
 * Supplier's return window and then records what the Supplier did. Staff cannot change a Return
 * (also refused by the database).
 */
import { BAKERY_TIME_ZONE, type Session } from "../db/index.js";

/** "2026-12-03 08:00" in the bakery's own time, for messages people read. */
const bakeryTime = (at: Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: BAKERY_TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(at);

export type ReturnStatus = "draft" | "requested" | "replied" | "replaced" | "refunded" | "credited" | "refused";
export type Remedy = "replace" | "refund" | "credit";

/** What each status may become. `draft` leaves only through `request`. */
const NEXT: Record<ReturnStatus, ReturnStatus[]> = {
  draft: [],
  requested: ["replied", "replaced", "refunded", "credited", "refused"],
  replied: ["replaced", "refunded", "credited", "refused"],
  replaced: [],
  refunded: [],
  credited: [],
  refused: [],
};

export interface ReturnView {
  id: number;
  supplier: string;
  supplierWhatsapp: string;
  ingredient: string;
  unit: string;
  quantity: number;
  reason: string;
  photoRef: string | null;
  remedy: Remedy;
  status: ReturnStatus;
  deliveryId: number;
  receivedAt: Date;
  /** End of the Supplier's return window for this Delivery. */
  requestBy: Date;
}

/** Return drafts are created only by the database when a Delivery closes (close_delivery, migration 0005). */
export interface Returns {
  list(): Promise<ReturnView[]>;
  /** Drafts still inside their Supplier's return window at `at`: the ones worth sending. */
  suggested(input: { at: string }): Promise<ReturnView[]>;
  /** Throws why a Return cannot be sent to its Supplier at `at` (not a draft, or past the return window). */
  assertRequestable(returnId: number, input: { at: string }): Promise<ReturnView>;
  request(returnId: number, input: { at: string; remedy?: Remedy }): Promise<void>;
  updateStatus(returnId: number, status: ReturnStatus): Promise<void>;
}

const VIEW = `select r.id, s.name as supplier, s.whatsapp as "supplierWhatsapp", i.name as ingredient, i.unit, r.quantity, r.reason,
    r.photo_ref as "photoRef", r.remedy, r.status, d.id as "deliveryId", d.received_at as "receivedAt",
    d.received_at + s.return_window_hours * interval '1 hour' as "requestBy"
  from supplier_returns r
  join delivery_lines l on l.id = r.delivery_line_id
  join deliveries d on d.id = l.delivery_id
  join suppliers s on s.id = d.supplier_id
  join ingredients i on i.id = l.ingredient_id`;

export function returnsFor(session: Session): Returns {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner can request or update a Return");
  };
  const one = async (s: Session, returnId: number) => {
    const [row] = await s.query<ReturnView>(`${VIEW} where r.id = $1`, [returnId]);
    if (!row) throw new Error(`Return ${returnId} does not exist`);
    return row;
  };

  const requestable = async (s: Session, returnId: number, at: string) => {
    const r = await one(s, returnId);
    if (r.status !== "draft") throw new Error(`This Return is already ${r.status}`);
    const [{ late }] = (await s.query<{ late: boolean }>(`select $1::timestamptz > $2::timestamptz as late`, [at, r.requestBy])) as [
      { late: boolean },
    ];
    if (late) throw new Error(`The return window for this Delivery closed at ${bakeryTime(r.requestBy)}`);
    return r;
  };

  return {
    list: () => session.query<ReturnView>(`${VIEW} order by r.id`),

    // Times are compared in Postgres, where a time without an offset is bakery time.
    suggested: ({ at }) =>
      session.query<ReturnView>(
        `${VIEW} where r.status = 'draft' and $1::timestamptz <= d.received_at + s.return_window_hours * interval '1 hour' order by r.id`,
        [at],
      ),

    assertRequestable: (returnId, { at }) => requestable(session, returnId, at),

    async request(returnId, { at, remedy }) {
      ownerOnly();
      await session.transaction(async (tx) => {
        await requestable(tx, returnId, at);
        await tx.query(`update supplier_returns set status = 'requested', requested_at = $2, remedy = coalesce($3, remedy) where id = $1`, [
          returnId,
          at,
          remedy ?? null,
        ]);
      });
    },

    async updateStatus(returnId, status) {
      ownerOnly();
      await session.transaction(async (tx) => {
        const r = await one(tx, returnId);
        if (!NEXT[r.status].includes(status)) throw new Error(`A Return that is ${r.status} cannot become ${status}`);
        await tx.query(`update supplier_returns set status = $2 where id = $1`, [returnId, status]);
      });
    },
  };
}
