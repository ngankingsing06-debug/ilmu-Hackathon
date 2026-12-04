/**
 * Whole-order deals and the Owner's chosen Suppliers, kept in the database (review 2026-12-04 r3, I5,
 * I7, item 9). A deal is an order-level discount: lines keep the Supplier's own prices, and the order
 * comes to exactly the agreed total. It holds only for the order (items and quantities) it was made
 * for; `fromComparison` checks that and marks a deal whose order changed. Owner only.
 */
import type { Session } from "../db/index.js";

export type DealKind = "free_delivery" | "discount";
export type DealStatus = "drafted" | "sent" | "agreed" | "owner" | "changed" | "closed";

export interface DealLine {
  ingredientId: number;
  quantity: number;
}

export interface Deal {
  id: number;
  supplierId: number;
  supplier: string;
  deliverOn: string;
  kind: DealKind;
  askedText: string;
  askedTotal: number;
  lines: DealLine[];
  sentAt: string | null;
  replyText: string | null;
  status: DealStatus;
  agreedTotal: number | null;
  /** The total their answer gave, when it was handed to the Owner. */
  offeredTotal: number | null;
  /** The Owner agreed it themselves. */
  byOwner: boolean;
  ownerReason: string | null;
  /** RM off the order when agreed (asked total − agreed total); 0 otherwise. */
  discount: number;
}

export interface Deals {
  draft(input: { supplierId: number; deliverOn: string; kind: DealKind; text: string; askedTotal: number; lines: DealLine[] }): Promise<number>;
  markSent(id: number, at: string): Promise<void>;
  /** Their answer and what code decided (accept: the order's new total; ask_owner: why not). */
  answer(id: number, input: { text: string; outcome: { kind: "accept"; total: number } | { kind: "ask_owner"; reason: string }; offeredTotal?: number | null }): Promise<void>;
  /** The Owner misread their answer: it waits for the total again (review r4, B3). */
  reopen(id: number): Promise<void>;
  /** The Owner agrees the total code handed over, as their own decision. */
  acceptAsOwner(id: number, total: number): Promise<void>;
  /** No discount: the order stays at the comparison's prices. */
  decline(id: number): Promise<void>;
  /** Every deal for the delivery day that still counts (not `changed`), and the changed ones too. */
  list(input: { deliverOn: string }): Promise<Deal[]>;
  /** The order changed after the deal: it no longer holds; the Owner may ask again. */
  markChanged(id: number): Promise<void>;
  /** The Supplier the Owner chose for an item (null: back to the recommendation). */
  choose(input: { ingredientId: number; deliverOn: string; supplierId: number | null }): Promise<void>;
  choices(input: { deliverOn: string }): Promise<Map<number, number>>;
}

const money = (n: number) => Math.round(n * 100) / 100;

/** The same order: the same items in the same quantities. */
export const sameOrder = (a: DealLine[], b: DealLine[]) => {
  const key = (lines: DealLine[]) => lines.map((l) => `${l.ingredientId}:${Number(l.quantity)}`).sort().join(",");
  return key(a) === key(b);
};

export function dealsFor(session: Session): Deals {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner can see or change deals with Suppliers");
  };
  return {
    async draft({ supplierId, deliverOn, kind, text, askedTotal, lines }) {
      ownerOnly();
      return session.transaction(async (tx) => {
        // A new ask replaces an earlier one for the same order that was never agreed.
        await tx.query(`update order_deals set status = 'changed' where supplier_id = $1 and deliver_on = $2 and status <> 'changed'`, [supplierId, deliverOn]);
        const [row] = await tx.query<{ id: number }>(
          `insert into order_deals (supplier_id, deliver_on, kind, asked_text, asked_total, lines) values ($1, $2, $3, $4, $5, $6::jsonb) returning id`,
          [supplierId, deliverOn, kind, text, askedTotal, JSON.stringify(lines)],
        );
        return row!.id;
      });
    },

    async markSent(id, at) {
      ownerOnly();
      await session.query(`update order_deals set sent_at = coalesce(sent_at, $2), status = case when status = 'drafted' then 'sent' else status end where id = $1`, [id, at]);
    },

    async answer(id, { text, outcome, offeredTotal = null }) {
      ownerOnly();
      const [deal] = await session.query<{ status: string }>(`select status from order_deals where id = $1`, [id]);
      if (!deal) throw new Error("Unknown deal");
      if (deal.status !== "sent") throw new Error(deal.status === "drafted" ? "Mark the message as sent first" : "Their answer is already saved");
      if (outcome.kind === "accept") {
        await session.query(`update order_deals set reply_text = $2, status = 'agreed', agreed_total = $3 where id = $1`, [id, text, money(outcome.total)]);
      } else {
        await session.query(`update order_deals set reply_text = $2, status = 'owner', owner_reason = $3, offered_total = $4 where id = $1`, [id, text, outcome.reason, offeredTotal]);
      }
    },

    async reopen(id) {
      ownerOnly();
      const [d] = await session.query<{ status: string }>(`select status from order_deals where id = $1`, [id]);
      if (d?.status !== "owner") throw new Error("Only an answer handed to you can be entered again");
      await session.query(`update order_deals set status = 'sent', reply_text = null, owner_reason = null, offered_total = null where id = $1`, [id]);
    },

    async acceptAsOwner(id, total) {
      ownerOnly();
      const [d] = await session.query<{ status: string }>(`select status from order_deals where id = $1`, [id]);
      if (d?.status !== "owner") throw new Error("Only an answer handed to you can be agreed here");
      await session.query(`update order_deals set status = 'agreed', agreed_total = $2, by_owner = true where id = $1`, [id, money(total)]);
    },

    async decline(id) {
      ownerOnly();
      const [d] = await session.query<{ status: string }>(`select status from order_deals where id = $1`, [id]);
      if (d?.status !== "owner" && d?.status !== "sent") throw new Error("Nothing to decline");
      await session.query(`update order_deals set status = 'closed' where id = $1`, [id]);
    },

    async list({ deliverOn }) {
      ownerOnly();
      const rows = await session.query<Omit<Deal, "discount">>(
        `select d.id, d.supplier_id as "supplierId", s.name as supplier, d.deliver_on as "deliverOn", d.kind, d.asked_text as "askedText",
                d.asked_total as "askedTotal", d.lines, d.sent_at as "sentAt", d.reply_text as "replyText", d.status,
                d.agreed_total as "agreedTotal", d.offered_total as "offeredTotal", d.by_owner as "byOwner", d.owner_reason as "ownerReason"
         from order_deals d join suppliers s on s.id = d.supplier_id where d.deliver_on = $1 order by d.id`,
        [deliverOn],
      );
      return rows.map((d) => ({
        ...d,
        askedTotal: Number(d.askedTotal),
        agreedTotal: d.agreedTotal === null ? null : Number(d.agreedTotal),
        offeredTotal: d.offeredTotal === null ? null : Number(d.offeredTotal),
        discount: d.status === "agreed" && d.agreedTotal !== null ? money(Number(d.askedTotal) - Number(d.agreedTotal)) : 0,
      }));
    },

    async markChanged(id) {
      ownerOnly();
      await session.query(`update order_deals set status = 'changed' where id = $1`, [id]);
    },

    async choose({ ingredientId, deliverOn, supplierId }) {
      ownerOnly();
      if (supplierId === null) {
        await session.query(`delete from item_choices where ingredient_id = $1 and deliver_on = $2`, [ingredientId, deliverOn]);
        return;
      }
      await session.query(
        `insert into item_choices (ingredient_id, deliver_on, supplier_id) values ($1, $2, $3)
         on conflict (ingredient_id, deliver_on) do update set supplier_id = excluded.supplier_id`,
        [ingredientId, deliverOn, supplierId],
      );
    },

    async choices({ deliverOn }) {
      ownerOnly();
      const rows = await session.query<{ ingredientId: number; supplierId: number }>(
        `select ingredient_id as "ingredientId", supplier_id as "supplierId" from item_choices where deliver_on = $1`,
        [deliverOn],
      );
      return new Map(rows.map((r) => [r.ingredientId, r.supplierId]));
    },
  };
}
