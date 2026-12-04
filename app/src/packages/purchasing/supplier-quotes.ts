/**
 * Supplier quotes kept per stock item (grilling-log Q39): from a Supplier's reply (read by ILMU and
 * checked by the Owner), a price list, or a clearly marked sample. The newest quote from each
 * Supplier counts. Owner only: the database refuses Staff.
 */
import type { Session } from "../db/index.js";
import { compareOrder, type OrderComparison, type UnassignedKind } from "./lib/order.js";
import { compareQuotes, type Quote, type QuoteComparison, type QuoteOption } from "./lib/quotes.js";

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export type QuoteSource = "reply" | "price_list" | "sample";

export interface NewQuote {
  supplierId: number;
  ingredientId: number;
  unitPrice: number;
  /** RM per delivery; null when the Supplier did not say. */
  deliveryFee: number | null;
  freeDeliveryFrom?: number | null;
  minimumQuantity?: number;
  /** YYYY-MM-DD. */
  quotedOn: string;
  arrivesOn: string;
  validUntil: string;
  source: QuoteSource;
  /** The Supplier's words, required for a reply. */
  replyText?: string | null;
}

export interface StoredQuote extends Quote {
  id: number;
  supplierId: number;
  ingredientId: number;
  item: string;
  quotedOn: string;
  source: QuoteSource;
  replyText: string | null;
}

export interface ItemComparison extends QuoteComparison {
  item: string;
  unit: string;
  /** The item's default Supplier holds a contract: its price is not compared or negotiated. */
  contract: boolean;
  options: (QuoteOption & { source: QuoteSource; quotedOn: string })[];
}

/** An item bought from its contract Supplier: the price on record, arriving after the Supplier's lead time. */
export interface ContractLine {
  item: string;
  supplier: string;
  quantity: number;
  unitPrice: number | null;
  arrivesOn: string;
}

/**
 * One item to buy. `supplierId` pins it to that Supplier (the Owner chose it): only its quote is used,
 * and the comparison works out every Supplier's delivery fee around that choice.
 */
export interface OrderLineInput {
  ingredientId: number;
  quantity: number;
  neededBy: string;
  supplierId?: number;
}

export interface SupplierQuotes {
  add(quote: NewQuote): Promise<number>;
  /** Quotes that no longer count (a whole-order deal for an order that has since changed). */
  withdraw(quoteIds: number[]): Promise<void>;
  /** The newest quote from each Supplier, for the given items (all when omitted). */
  latest(ingredientIds?: number[]): Promise<StoredQuote[]>;
  /** One item's latest quotes compared for a need (compareQuotes: total with delivery, minimum, arrival). */
  compare(need: { ingredientId: number; quantity: number; neededBy: string; today: string }): Promise<ItemComparison>;
  /**
   * The whole order compared across Suppliers (compareOrder): the latest quotes, the price on record
   * from each item's usual Supplier (supplier_prices; a quote from another Supplier is not a price paid)
   * and the Owner's limit for one order. Items whose default Supplier has a
   * contract are not compared: they are listed apart, to be ordered from that Supplier.
   */
  compareOrder(input: { today: string; lines: OrderLineInput[] }): Promise<
    Omit<OrderComparison, "unassigned"> & {
      contract: ContractLine[];
      /** `onRecord`: bought from its usual Supplier at the price on record (no quote, or every quote dearer). */
      unassigned: { item: string; reason: string; kind: UnassignedKind; onRecord?: boolean }[];
      /**
       * Items the Owner agreed in a negotiation to receive after they are needed (review r5, R5-1): ordered
       * from that Supplier at the agreed price for the agreed day, on an order of their own.
       */
      later: LaterLine[];
    }
  >;
}

/** An item agreed for a later delivery than it is needed (review r5, R5-1). */
export interface LaterLine {
  ingredientId: number;
  item: string;
  unit: string;
  supplier: string;
  supplierId: number;
  quantity: number;
  unitPrice: number;
  neededBy: string;
  arrivesOn: string;
  goods: number;
  deliveryFee: number;
  total: number;
  /** The usual Supplier's price on record, for "price changes" (review r6, F2). */
  lastPaid: { unitPrice: number; supplier: string; paidOn: string } | null;
}

export function supplierQuotesFor(session: Session): SupplierQuotes {
  const columns = `q.id, q.supplier_id as "supplierId", s.name as supplier, q.ingredient_id as "ingredientId", i.name as item,
              q.unit_price as "unitPrice", q.delivery_fee as "deliveryFee", q.free_delivery_from as "freeDeliveryFrom",
              q.minimum_quantity as "minimumQuantity", q.quoted_on as "quotedOn", q.arrives_on as "arrivesOn",
              q.valid_until as "validUntil", q.source, q.reply_text as "replyText"
       from supplier_quotes q join suppliers s on s.id = q.supplier_id join ingredients i on i.id = q.ingredient_id`;

  /** The newest quote from each Supplier per item; a reply held for the Owner does not count. */
  async function latest(ingredientIds?: number[]): Promise<StoredQuote[]> {
    return session.query<StoredQuote>(
      `select distinct on (q.ingredient_id, q.supplier_id) ${columns}
       where not q.held and ($1::bigint[] is null or q.ingredient_id = any($1::bigint[]))
       order by q.ingredient_id, q.supplier_id, q.quoted_on desc, q.id desc`,
      [ingredientIds ?? null],
    );
  }

  /**
   * Each Supplier's best quote per item for a need (review r5, N1): of the quotes not held for the
   * Owner, the cheapest still valid today, arriving in time and within the Owner's item limit; when
   * none is, the newest (so the comparison shows why it cannot be used). A newer quote that is late,
   * over the limit or held never hides an older one that still holds.
   *
   * A price agreed in a negotiation for the need's delivery day is that Supplier's price (review
   * 2026-12-04 r1, B2), on the reply's terms, even above the item limit: the Owner agreed it. A need
   * pinned to a Supplier (`supplierId`) uses only that Supplier's quote.
   */
  async function best(needs: { ingredientId: number; neededBy: string; supplierId?: number }[], today: string) {
    // Agreed in a negotiation, or chosen by the Owner (a pinned need): counted even over the item limit.
    const agreedQuotes = new Set<StoredQuote>();
    if (!needs.length) return { quotes: [] as StoredQuote[], limit: new Map<number, number>(), agreed: agreedQuotes };
    const all = await session.query<StoredQuote>(
      `select ${columns} where not q.held and q.ingredient_id = any($1::bigint[]) order by q.quoted_on desc, q.id desc`,
      [needs.map((n) => n.ingredientId)],
    );
    const limit = new Map(
      (await session.query<{ id: number; max: number }>(`select ingredient_id as id, max_unit_price as max from agent_item_limits where ingredient_id = any($1::bigint[])`,
        [needs.map((n) => n.ingredientId)])).map((r) => [r.id, r.max]),
    );
    const agreed = await session.query<{ supplierId: number; ingredientId: number; deliverOn: string; price: number; replyQuoteId: number | null }>(
      `select supplier_id as "supplierId", ingredient_id as "ingredientId", deliver_on as "deliverOn", agreed_price as price, reply_quote_id as "replyQuoteId"
       from negotiations where status = 'accepted' and ingredient_id = any($1::bigint[]) order by id desc`,
      [needs.map((n) => n.ingredientId)],
    );
    const picked: StoredQuote[] = [];
    for (const need of needs) {
      const max = limit.get(need.ingredientId) ?? Infinity;
      const bySupplier = new Map<number, StoredQuote[]>();
      for (const q of all.filter((q) => q.ingredientId === need.ingredientId && (need.supplierId === undefined || q.supplierId === need.supplierId))) {
        bySupplier.set(q.supplierId, [...(bySupplier.get(q.supplierId) ?? []), q]);
      }
      for (const [supplierId, quotes] of bySupplier) {
        const deal = agreed.find((a) => a.supplierId === supplierId && a.ingredientId === need.ingredientId && a.deliverOn === need.neededBy);
        // An agreed price arriving after the need is ordered for its own later day (compareOrder's `later`):
        // for this day the Supplier's other quotes still hold, so a still-valid price list never disappears
        // because of one reply (review r5, R5-1).
        if (deal && quotes[0]!.arrivesOn <= need.neededBy) {
          // The newest terms from that Supplier (the reply, or a later deal such as free delivery).
          const terms = quotes[0]!;
          const quote = { ...terms, unitPrice: deal.price };
          agreedQuotes.add(quote);
          picked.push(quote);
          continue;
        }
        const pinned = need.supplierId !== undefined;
        const usable = quotes.filter((q) => q.validUntil >= today && q.arrivesOn <= need.neededBy && (pinned || q.unitPrice <= max));
        const pick = usable.length ? usable.reduce((a, b) => (b.unitPrice < a.unitPrice ? b : a)) : quotes[0]!;
        if (pinned) agreedQuotes.add(pick);
        picked.push(pick);
      }
    }
    return { quotes: picked, limit, agreed: agreedQuotes };
  }

  return {
    async add(q) {
      const [row] = await session.query<{ id: number }>(
        `insert into supplier_quotes (supplier_id, ingredient_id, unit_price, delivery_fee, free_delivery_from, minimum_quantity,
                                      quoted_on, arrives_on, valid_until, source, reply_text)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
        [q.supplierId, q.ingredientId, q.unitPrice, q.deliveryFee, q.freeDeliveryFrom ?? null, q.minimumQuantity ?? 0,
          q.quotedOn, q.arrivesOn, q.validUntil, q.source, q.replyText ?? null],
      );
      return row!.id;
    },

    latest,

    async withdraw(quoteIds) {
      if (!quoteIds.length) return;
      await session.query(`update supplier_quotes set held = true where id = any($1::bigint[])`, [quoteIds]);
    },

    async compareOrder({ today, lines: input }) {
      let lines = input;
      const ids = lines.map((l) => l.ingredientId);
      const items = await session.query<{ id: number; name: string; unit: string; supplier: string | null; contract: boolean; lead: number | null; lastPrice: number | null; lastSupplier: string | null; paidOn: string | null }>(
        `select i.id, i.name, i.unit, s.name as supplier, coalesce(s.is_contract, false) as contract, s.lead_days as lead,
                last.unit_price as "lastPrice", last.supplier as "lastSupplier", last.quoted_on as "paidOn"
         from ingredients i left join suppliers s on s.id = i.default_supplier_id
         left join lateral (select p.unit_price, ps.name as supplier, p.quoted_on from supplier_prices p join suppliers ps on ps.id = p.supplier_id
                            where p.ingredient_id = i.id and p.supplier_id = i.default_supplier_id
                            order by p.quoted_on desc, p.id desc limit 1) last on true
         where i.id = any($1::bigint[])`,
        [ids],
      );
      const byId = new Map(items.map((i) => [i.id, i]));
      // Agreed for a later day than needed (review r5, R5-1): ordered as agreed, apart; never compared for
      // the day it is needed. Not when the Owner chose a Supplier for it since (a pinned line).
      const lateDeals = await session.query<{ ingredientId: number; supplierId: number; supplier: string; deliverOn: string; price: number; arrivesOn: string; deliveryFee: number | null; freeFrom: number | null }>(
        `select n.ingredient_id as "ingredientId", n.supplier_id as "supplierId", s.name as supplier, n.deliver_on as "deliverOn", n.agreed_price as price,
                q.arrives_on as "arrivesOn", q.delivery_fee as "deliveryFee", q.free_delivery_from as "freeFrom"
         from negotiations n join supplier_quotes q on q.id = n.reply_quote_id join suppliers s on s.id = n.supplier_id
         where n.status = 'accepted' and q.arrives_on > n.deliver_on and n.ingredient_id = any($1::bigint[]) order by n.id desc`,
        [ids],
      );
      const later: LaterLine[] = [];
      for (const l of lines) {
        const deal = lateDeals.find((d) => d.ingredientId === l.ingredientId && d.deliverOn === l.neededBy);
        const i = byId.get(l.ingredientId);
        if (!deal || !i || i.contract || l.supplierId !== undefined) continue;
        const unitPrice = Number(deal.price);
        const goods = Math.round(l.quantity * unitPrice * 100) / 100;
        const free = deal.freeFrom !== null && goods >= Number(deal.freeFrom);
        const deliveryFee = free ? 0 : Number(deal.deliveryFee ?? 0);
        later.push({
          ingredientId: l.ingredientId, item: i.name, unit: i.unit, supplier: deal.supplier, supplierId: deal.supplierId, quantity: l.quantity, unitPrice,
          neededBy: l.neededBy, arrivesOn: deal.arrivesOn, goods, deliveryFee, total: Math.round((goods + deliveryFee) * 100) / 100,
          lastPaid: i.lastPrice === null ? null : { unitPrice: Number(i.lastPrice), supplier: i.lastSupplier!, paidOn: i.paidOn! },
        });
      }
      lines = lines.filter((l) => !later.some((x) => x.ingredientId === l.ingredientId));
      const contract = lines.flatMap((l) => {
        const i = byId.get(l.ingredientId);
        return i?.contract ? [{ item: i.name, supplier: i.supplier!, quantity: l.quantity, unitPrice: i.lastPrice, arrivesOn: addDays(today, i.lead ?? 1) }] : [];
      });
      const compared = lines.filter((l) => byId.get(l.ingredientId) && !byId.get(l.ingredientId)!.contract);
      const [settings] = await session.query<{ max: number | null }>(`select max_order_total as max from agent_settings where id = 1`);
      const picks = await best(compared.map((l) => ({ ingredientId: l.ingredientId, neededBy: l.neededBy, supplierId: l.supplierId })), today);
      // The usual Supplier's price on record is a candidate too when that Supplier has not quoted (review
      // 2026-12-04 r3, I3): a dearer quote from someone else never takes the item away. Never negotiated.
      const usualId = new Map((await session.query<{ id: number; supplier: number | null }>(
        `select id, default_supplier_id as supplier from ingredients where id = any($1::bigint[])`, [compared.map((l) => l.ingredientId)],
      )).map((r) => [r.id, r.supplier]));
      const records: StoredQuote[] = [];
      for (const l of compared) {
        const i = byId.get(l.ingredientId)!;
        const supplierId = usualId.get(l.ingredientId);
        const arrivesOn = addDays(today, i.lead ?? 1);
        if (supplierId == null || i.lastPrice === null || i.supplier === null || l.supplierId !== undefined || arrivesOn > l.neededBy) continue;
        if (picks.quotes.some((q) => q.ingredientId === l.ingredientId && q.supplierId === supplierId)) continue;
        records.push({
          id: -l.ingredientId, supplierId, supplier: i.supplier, ingredientId: l.ingredientId, item: i.name, unitPrice: Number(i.lastPrice),
          deliveryFee: 0, freeDeliveryFrom: null, minimumQuantity: 0, arrivesOn, validUntil: today, quotedOn: i.paidOn!, source: "price_list", replyText: null,
        });
      }
      const result = compareOrder({
        today,
        maxOrderTotal: settings?.max ?? null,
        lines: compared.map((l) => {
          const i = byId.get(l.ingredientId)!;
          return {
            item: i.name, unit: i.unit, quantity: l.quantity, neededBy: l.neededBy,
            lastPaid: i.lastPrice === null ? null : { unitPrice: i.lastPrice, supplier: i.lastSupplier!, paidOn: i.paidOn! },
          };
        }),
        quotes: [...picks.quotes.filter((q) => picks.agreed.has(q) || q.unitPrice <= (picks.limit.get(q.ingredientId) ?? Infinity)), ...records],
      });
      // An item bought at its price on record stays with its usual Supplier like an item nobody quoted:
      // it leaves the compared orders (fromComparison puts it on that Supplier's order at that price).
      const onRecord: { item: string; reason: string; kind: "on_record" | "no_quote"; onRecord: true }[] = [];
      for (const o of result.orders) {
        for (const l of [...o.lines]) {
          const r = records.find((q) => q.item === l.item && q.supplier === o.supplier && q.unitPrice === l.unitPrice);
          if (!r) continue;
          o.lines.splice(o.lines.indexOf(l), 1);
          o.goods = Math.round((o.goods - l.goods) * 100) / 100;
          o.total = Math.round((o.total - l.goods) * 100) / 100;
          result.total = Math.round((result.total - l.goods) * 100) / 100;
          result.itemByItemTotal = Math.round((result.itemByItemTotal - l.goods) * 100) / 100;
          const quoted = picks.quotes.some((q) => q.item === l.item);
          onRecord.push({ item: l.item, reason: quoted ? "the usual Supplier's price on record is lower" : "no quote yet", kind: quoted ? "on_record" : "no_quote", onRecord: true });
        }
      }
      result.orders = result.orders.filter((o) => o.lines.length > 0);
      result.versusLastPaid.items = result.versusLastPaid.items.filter((i) => !onRecord.some((r) => r.item === i.item));
      // An item whose only usable quotes are over the Owner's limit waits for the Owner (ADR-0007).
      const unassigned = result.unassigned.map((u) => {
        const line = compared.find((l) => byId.get(l.ingredientId)!.name === u.item)!;
        const max = picks.limit.get(line.ingredientId);
        const overLimit = max !== undefined && picks.quotes.some((q) =>
          q.ingredientId === line.ingredientId && q.unitPrice > max && q.validUntil >= today && q.arrivesOn <= line.neededBy);
        return overLimit ? { item: u.item, reason: `every usable quote is over your limit of RM ${max.toFixed(2)}`, kind: "over_limit" as const } : u;
      });
      return { ...result, unassigned: [...onRecord, ...unassigned], contract, later };
    },

    async compare({ ingredientId, quantity, neededBy, today }) {
      const [item] = await session.query<{ name: string; unit: string; contract: boolean }>(
        `select i.name, i.unit, coalesce(s.is_contract, false) as contract
         from ingredients i left join suppliers s on s.id = i.default_supplier_id where i.id = $1`,
        [ingredientId],
      );
      if (!item) throw new Error(`No stock item ${ingredientId}`);
      const quotes = (await best([{ ingredientId, neededBy }], today)).quotes;
      const comparison = compareQuotes({ need: { item: item.name, unit: item.unit, quantity, neededBy, today }, quotes });
      const bySupplier = new Map(quotes.map((q) => [q.supplier, q]));
      const withSource = <T extends QuoteOption>(o: T) => ({ ...o, source: bySupplier.get(o.supplier)!.source, quotedOn: bySupplier.get(o.supplier)!.quotedOn });
      return {
        ...comparison,
        item: item.name,
        unit: item.unit,
        contract: item.contract,
        options: comparison.options.map(withSource),
        recommended: comparison.recommended && withSource(comparison.recommended),
      };
    },
  };
}
