/**
 * Negotiations kept (ADR-0007, review 2026-12-03 r3): the Supplier's first offer, the one
 * counter-offer, every message in and out, and the outcome. Each move is decided by code
 * (`decideNext`) within the Owner's limits; the drafts only put the numbers into words; the Owner
 * sends them. A saved reply never starts a second counter-offer. Owner only.
 */
import { counterOfferMessage, type MessageLanguage, type PreparedMessage } from "../agent/index.js";
import type { Session } from "../db/index.js";
import { decideNext, type AskOwnerWhy, type NextMove } from "../negotiation/index.js";
import { purchasingAssistantFor, type ReplyValues } from "./assistant.js";

/** Offers the agent answers: the first, and one after its counter-offer (at most one counter). */
const ROUNDS = 2;

export type NegotiationStatus = "countered" | "ready" | "accepted" | "owner" | "closed";

export interface NegotiationView {
  id: number;
  supplierId: number;
  supplier: string;
  ingredientId: number;
  item: string;
  unit: string;
  quantity: number;
  deliverOn: string;
  firstOffer: number;
  target: { unitPrice: number; supplier: string; quotedOn: string } | null;
  maxUnitPrice: number;
  counterOffer: number;
  status: NegotiationStatus;
  /** Their price that passed the rules, waiting for the Owner's OK (status ready). */
  proposedPrice: number | null;
  agreedPrice: number | null;
  ownerReason: string | null;
  /** Why it is the Owner's to decide (status owner), as a kind screens sort by; null otherwise (review r4). */
  ownerCase: OwnerCase | null;
  /** RM less than the first offer for the whole quantity, once agreed. */
  saved: number;
  /** `entered`: the Owner typed or changed the values of this reply, so no reader read them (review r4). */
  messages: { direction: "out" | "in"; text: string; sentAt: string | null; entered: boolean }[];
}

/** The kinds of hand-over to the Owner: the rule's (`AskOwnerWhy`), a late arrival, or the Owner's own "Decide myself". */
export type OwnerCase = AskOwnerWhy | "too_late" | "yours";

export interface Negotiations {
  /**
   * Start with the Supplier's latest quote for the item. When code says counter, a negotiation is
   * kept with its draft (not sent); when it says accept or ask the Owner, nothing is kept and the
   * move says why. Refused for a contract Supplier, an item without a limit, while one is open, and
   * once a price is agreed for the same delivery day.
   */
  open(input: { supplierId: number; ingredientId: number; quantity: number; deliverOn: string; today: string; language?: MessageLanguage }): Promise<{
    move: NextMove;
    negotiation: NegotiationView;
    draft: PreparedMessage | null;
  }>;
  /** The Owner says the counter-offer went out. */
  markSent(negotiationId: number, at: string): Promise<void>;
  /**
   * The Supplier's reply (as read and checked), decided once by code: within the rules it waits for the
   * Owner's OK (ready); without a price or an arrival day, arriving too late, or over a rule, the
   * Owner decides (owner). A reply with a price and an arrival day is saved as a quote.
   */
  reply(negotiationId: number, input: { text: string; reading: ReplyValues; today: string; at: string; entered?: boolean }): Promise<NegotiationView>;
  /** The Owner's OK to the price waiting in a ready negotiation. */
  accept(negotiationId: number): Promise<NegotiationView>;
  /** The Owner takes over: the assistant stops. */
  decideMyself(negotiationId: number): Promise<NegotiationView>;
  /**
   * The Owner agrees to the reply the assistant held for them (over their first offer, too late):
   * its quote counts from now on and its price is agreed.
   */
  agreeAsOwner(negotiationId: number): Promise<NegotiationView>;
  /**
   * What needs the Owner at `now`: a price waiting for their OK, a reply the assistant handed over,
   * and a counter-offer with no reply 12 hours after it went out.
   */
  needsYou(input: { now: string }): Promise<(NegotiationView & { why: string })[]>;
  /** End it without a deal (no reply, refused): the item can be negotiated again later. */
  close(negotiationId: number, reason: string): Promise<NegotiationView>;
  get(negotiationId: number): Promise<NegotiationView>;
  /** Prices agreed with a Supplier for a delivery day, for the order message. */
  agreed(input: { supplierId: number; deliverOn: string }): Promise<{ ingredient: string; unitPrice: number; unit: string }[]>;
  /** Every negotiation agreed for a delivery day, with when its reply said it arrives (review r6, F1). */
  accepted(input: { deliverOn: string }): Promise<{ id: number; supplier: string; ingredient: string; unit: string; unitPrice: number; arrivesOn: string | null }[]>;
}

const money = (n: number) => Math.round(n * 100) / 100;
const rm = (n: number) => `RM ${n.toFixed(2)}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

export function negotiationsFor(session: Session, options: { shop: string }): Negotiations {
  const assistant = purchasingAssistantFor(session);

  async function get(id: number): Promise<NegotiationView> {
    const [n] = await session.query<Omit<NegotiationView, "target" | "saved" | "messages"> & { targetPrice: number | null; openedOn: string }>(
      `select n.id, n.supplier_id as "supplierId", s.name as supplier, n.ingredient_id as "ingredientId", i.name as item, i.unit,
              n.quantity, n.deliver_on as "deliverOn", n.opened_on as "openedOn", n.first_offer as "firstOffer", n.target_price as "targetPrice",
              n.max_unit_price as "maxUnitPrice", n.counter_offer as "counterOffer", n.status, n.proposed_price as "proposedPrice", n.agreed_price as "agreedPrice", n.owner_reason as "ownerReason",
              n.owner_case as "ownerCase"
       from negotiations n join suppliers s on s.id = n.supplier_id join ingredients i on i.id = n.ingredient_id where n.id = $1`,
      [id],
    );
    if (!n) throw new Error(`No negotiation ${id}`);
    const messages = await session.query<NegotiationView["messages"][number]>(
      `select direction, text, sent_at as "sentAt", entered from negotiation_messages where negotiation_id = $1 order by id`,
      [id],
    );
    const target = n.targetPrice === null
      ? null
      : await assistant.bestRecentPrice({ ingredientId: n.ingredientId, excludingSupplierId: n.supplierId, quantity: n.quantity, today: n.openedOn });
    const { targetPrice: _, openedOn: __, ...rest } = n;
    return {
      ...rest,
      target: target && { unitPrice: target.unitPrice, supplier: target.supplier, quotedOn: target.quotedOn },
      saved: n.agreedPrice === null ? 0 : money((n.firstOffer - n.agreedPrice) * n.quantity),
      messages,
    };
  }

  return {
    get,

    async open({ supplierId, ingredientId, quantity, deliverOn, today, language }) {
      const [ctx] = await session.query<{ supplier: string; whatsapp: string; item: string; unit: string; offer: number | null; open: number | null; agreed: number | null; done: boolean }>(
        `select s.name as supplier, s.whatsapp, i.name as item, i.unit,
                (select q.unit_price from supplier_quotes q where q.supplier_id = s.id and q.ingredient_id = i.id and not q.held order by q.quoted_on desc, q.id desc limit 1) as offer,
                (select n.id from negotiations n where n.supplier_id = s.id and n.ingredient_id = i.id and n.status in ('countered', 'ready')) as open,
                (select n.agreed_price from negotiations n where n.supplier_id = s.id and n.ingredient_id = i.id and n.status = 'accepted' and n.deliver_on = $3
                 order by n.id desc limit 1) as agreed,
                exists (select 1 from negotiations n where n.supplier_id = s.id and n.ingredient_id = i.id
                        and n.status in ('owner', 'closed') and n.deliver_on = $3) as done
         from suppliers s cross join ingredients i where s.id = $1 and i.id = $2`,
        [supplierId, ingredientId, deliverOn],
      );
      if (!ctx) throw new Error("No such Supplier or item");
      if (ctx.open !== null) throw new Error(`Already negotiating ${ctx.item} with ${ctx.supplier}`);
      if (ctx.agreed !== null) throw new Error(`${rm(ctx.agreed)} is already agreed with ${ctx.supplier} for ${day(deliverOn)}`);
      // One counter-offer per Supplier, item and delivery: after it was handed over or closed, the Owner decides.
      if (ctx.done) throw new Error(`${ctx.item} was already negotiated with ${ctx.supplier} for ${day(deliverOn)}: decide yourself`);
      if (ctx.offer === null) throw new Error(`No quote from ${ctx.supplier} for ${ctx.item} yet: ask for one first`);
      const limits = await assistant.limits({ ingredientId, supplierId });
      if (!limits.mayNegotiate) throw new Error(limits.why!);
      const target = await assistant.bestRecentPrice({ ingredientId, excludingSupplierId: supplierId, quantity, today });
      const move = decideNext({
        limits: { maxUnitPrice: limits.maxUnitPrice!, maxRounds: ROUNDS },
        target: target?.unitPrice ?? null,
        offer: { unitPrice: ctx.offer },
        round: 1,
        lastCounter: null,
        firstOffer: null,
      });
      if (move.kind !== "counter") throw new Error(move.kind === "accept" ? `${rm(move.unitPrice)} needs no counter-offer: accept it` : move.reason);
      const draft = counterOfferMessage({
        language,
        shop: options.shop, supplier: { name: ctx.supplier, whatsapp: ctx.whatsapp }, item: ctx.item, unit: ctx.unit, quantity, unitPrice: move.unitPrice, deliverOn,
      });
      const id = await session.transaction(async (tx) => {
        const [row] = await tx.query<{ id: number }>(
          `insert into negotiations (supplier_id, ingredient_id, quantity, deliver_on, opened_on, first_offer, target_price, max_unit_price, counter_offer)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
          [supplierId, ingredientId, quantity, deliverOn, today, ctx.offer, target?.unitPrice ?? null, limits.maxUnitPrice, move.unitPrice],
        );
        await tx.query(`insert into negotiation_messages (negotiation_id, direction, text) values ($1, 'out', $2)`, [row!.id, draft.text]);
        return row!.id;
      });
      return { move, negotiation: await get(id), draft };
    },

    async markSent(negotiationId, at) {
      await session.query(
        `update negotiation_messages set sent_at = $2
         where id = (select id from negotiation_messages where negotiation_id = $1 and direction = 'out' and sent_at is null order by id limit 1)`,
        [negotiationId, at],
      );
    },

    async reply(negotiationId, { text, reading, today, at, entered = false }) {
      const n = await get(negotiationId);
      if (n.status !== "countered") throw new Error("This negotiation is already decided");
      const missing = [reading.unitPrice === null ? "no unit price" : null, reading.arrivesOn === null ? "no arrival day" : null].filter(Boolean);
      let status: NegotiationStatus;
      let reason: string | null = null;
      let ownerCase: OwnerCase | null = null;
      let proposed: number | null = null;
      let replyQuote: number | null = null;
      if (missing.length) {
        // Not a quote: kept as a message only, and the Owner reads it.
        status = "owner";
        reason = `The reply gives ${missing.join(", ")}: read it and decide`;
        ownerCase = "no_price";
      } else {
        const move = decideNext({
          limits: { maxUnitPrice: n.maxUnitPrice, maxRounds: ROUNDS },
          target: n.target?.unitPrice ?? null,
          offer: { unitPrice: reading.unitPrice! },
          round: 2,
          lastCounter: n.counterOffer,
          firstOffer: n.firstOffer,
        });
        if (reading.arrivesOn! > n.deliverOn) {
          status = "owner";
          reason = `${rm(reading.unitPrice!)} arrives ${day(reading.arrivesOn!)}, after it is needed (${day(n.deliverOn)})`;
          ownerCase = "too_late";
        } else if (move.kind === "accept") {
          status = "ready";
          proposed = move.unitPrice;
        } else {
          // After one counter-offer the agent never counters again: anything but accept goes to the Owner.
          status = "owner";
          reason = move.kind === "ask_owner" ? move.reason : `${rm(move.unitPrice)} would be a second counter-offer`;
          // A second counter-offer would only be needed for a price over their first offer.
          ownerCase = move.kind === "ask_owner" ? move.why : "over_first_offer";
        }
        // A reply the Owner must decide on is held: it cannot hide a still-valid better quote.
        const saved = await assistant.saveReply({ supplierId: n.supplierId, ingredientId: n.ingredientId, today, text, reading, held: status === "owner" });
        replyQuote = saved.quoteId;
      }
      await session.transaction(async (tx) => {
        await tx.query(`insert into negotiation_messages (negotiation_id, direction, text, sent_at, entered) values ($1, 'in', $2, $3, $4)`, [negotiationId, text, at, entered]);
        await tx.query(`update negotiations set status = $2, owner_reason = $3, owner_case = $6, proposed_price = $4, reply_quote_id = $5 where id = $1`, [negotiationId, status, reason, proposed, replyQuote, ownerCase]);
      });
      return get(negotiationId);
    },

    async accept(negotiationId) {
      const n = await get(negotiationId);
      if (n.status !== "ready") throw new Error(`Nothing to accept: the negotiation is ${n.status}`);
      await session.query(`update negotiations set status = 'accepted', agreed_price = proposed_price where id = $1`, [negotiationId]);
      return get(negotiationId);
    },

    async decideMyself(negotiationId) {
      const n = await get(negotiationId);
      if (n.status === "accepted" || n.status === "closed") throw new Error(`The negotiation is already ${n.status}`);
      // The Owner did not agree to their reply: its price no longer counts (review 2026-12-04 r2, N3b).
      await session.transaction(async (tx) => {
        await tx.query(`update negotiations set status = 'owner', owner_reason = 'You decide', owner_case = 'yours' where id = $1`, [negotiationId]);
        await tx.query(`update supplier_quotes set held = true where id = (select reply_quote_id from negotiations where id = $1)`, [negotiationId]);
      });
      return get(negotiationId);
    },

    async agreeAsOwner(negotiationId) {
      const n = await get(negotiationId);
      if (n.status !== "owner") throw new Error(`Nothing held for you: the negotiation is ${n.status}`);
      const [quote] = await session.query<{ id: number; price: number }>(
        `select q.id, q.unit_price as price from negotiations n join supplier_quotes q on q.id = n.reply_quote_id where n.id = $1`,
        [negotiationId],
      );
      if (!quote) throw new Error("Their reply gave no price to agree to: ask them, or close this");
      await session.transaction(async (tx) => {
        await tx.query(`update supplier_quotes set held = false where id = $1`, [quote.id]);
        await tx.query(`update negotiations set status = 'accepted', agreed_price = $2, owner_reason = $3, owner_case = null where id = $1`, [negotiationId, quote.price, `You agreed to ${rm(quote.price)}`]);
      });
      return get(negotiationId);
    },

    async needsYou({ now }) {
      const rows = await session.query<{ id: number; noReply: boolean }>(
        `select n.id, n.status = 'countered' as "noReply" from negotiations n
         where n.status in ('ready', 'owner')
            or (n.status = 'countered' and exists (select 1 from negotiation_messages m where m.negotiation_id = n.id and m.direction = 'out'
                  and m.sent_at is not null and m.sent_at <= $1::timestamptz - interval '12 hours'))
         order by n.id`,
        [now],
      );
      const list = [];
      for (const r of rows) {
        const n = await get(r.id);
        const why = r.noReply
          ? "No reply 12 hours after you sent it"
          : n.status === "ready" ? `${n.supplier} offers ${rm(n.proposedPrice!)}: waiting for your OK` : n.ownerReason ?? "You decide";
        list.push({ ...n, why });
      }
      return list;
    },

    async close(negotiationId, reason) {
      const n = await get(negotiationId);
      if (n.status === "accepted" || n.status === "closed") throw new Error(`The negotiation is already ${n.status}`);
      // No deal: their reply's price no longer counts; the price list they sent before still does (r2, N3b).
      await session.transaction(async (tx) => {
        await tx.query(`update negotiations set status = 'closed', owner_reason = $2, owner_case = null where id = $1`, [negotiationId, reason.trim() || "Closed"]);
        await tx.query(`update supplier_quotes set held = true where id = (select reply_quote_id from negotiations where id = $1)`, [negotiationId]);
      });
      return get(negotiationId);
    },

    accepted: ({ deliverOn }) =>
      session.query<{ id: number; supplier: string; ingredient: string; unit: string; unitPrice: number; arrivesOn: string | null }>(
        `select n.id, s.name as supplier, i.name as ingredient, i.unit, n.agreed_price as "unitPrice", q.arrives_on as "arrivesOn"
         from negotiations n join suppliers s on s.id = n.supplier_id join ingredients i on i.id = n.ingredient_id
         left join supplier_quotes q on q.id = n.reply_quote_id
         where n.status = 'accepted' and n.deliver_on = $1 order by n.id`,
        [deliverOn],
      ),

    agreed: ({ supplierId, deliverOn }) =>
      session.query<{ ingredient: string; unitPrice: number; unit: string }>(
        // A price agreed with a later arrival holds for that later day only (review r5, R5-1).
        `select i.name as ingredient, n.agreed_price as "unitPrice", i.unit
         from negotiations n join ingredients i on i.id = n.ingredient_id left join supplier_quotes q on q.id = n.reply_quote_id
         where n.supplier_id = $1 and n.deliver_on = $2 and n.status = 'accepted' and (q.arrives_on is null or q.arrives_on <= n.deliver_on)
         order by i.name`,
        [supplierId, deliverOn],
      ),
  };
}
