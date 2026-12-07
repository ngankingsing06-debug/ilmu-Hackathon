/**
 * Draft purchase orders, one per Supplier, built from the unconfirmed Bake Plans in a date range.
 * The Owner edits quantities, confirms, and records payment status. Nothing here contacts a
 * Supplier or moves money (ADR-0003). Owner only: Staff have no access to these tables.
 */
import type { Session } from "../db/index.js";
import { stockFor } from "../stock/index.js";
import { dealsFor, sameOrder } from "./deals.js";
import { negotiationsFor } from "./negotiations.js";
import { supplierQuotesFor, type ContractLine, type OrderLineInput } from "./supplier-quotes.js";
import { planStockNeeds, repriceOrder, type PurchaseLine } from "./index.js";
import { afterBakes, shortBeforeDelivery, usableAcross, type DayNeed } from "./lib/usable.js";

export type OrderStatus = "draft" | "confirmed" | "sent" | "received" | "cancelled";
export type PaymentStatus = "unpaid" | "paid" | "monthly_terms";

export interface OrderLineView {
  id: number;
  ingredient: string;
  unit: string;
  quantity: number;
  unitPrice: number | null;
  explanation: string;
}

export interface OrderView {
  id: number;
  supplier: string;
  supplierWhatsapp: string;
  supplierIsContract: boolean;
  neededFrom: string;
  deliverOn: string;
  status: OrderStatus;
  total: number | null;
  paymentStatus: PaymentStatus;
  paymentDueOn: string | null;
  /** RM off the whole order from an agreed whole-order deal (0 when none). `total` already has it taken off. */
  discount: number;
  lines: OrderLineView[];
}

export interface Orders {
  /**
   * Work out what to buy for production from `from` to `to` (inclusive) and save it as draft
   * orders, replacing every earlier draft (one set of drafts a night). Planned days after the last
   * confirmed production and before `from` are still to bake: they take stock first.
   * `unassigned` = ingredients to buy that have no default Supplier.
   */
  suggest(input: {
    from: string;
    to: string;
    deliverOn: string;
    /**
     * Retail (Q37): expected sales per product and day, in place of the Bake Plan. Each product is
     * its own stock item (one to one), and no earlier planned days take stock first.
     */
    retailDemand?: RetailDemand[];
    /** When each Supplier would deliver (its own lead time); `deliverOn` for any other. */
    deliverOnFor?: (supplierId: number) => string | undefined;
    /**
     * Retail: forecast sales on the days before `from` that no POS import covers yet. They take stock
     * first, so the order starts from the projected stock, not the ledger (ticket real-shop/08).
     */
    projected?: RetailDemand[];
    /** Said before a line's arithmetic, per stock item (e.g. "10 days (3 to delivery + 7 to the next order), 90% sure"). */
    notes?: Record<string, string>;
    /**
     * Most units of a stock item to have once the order is in (usable stock + on the way + the order), e.g.
     * what sells before a perishable goes off (ticket real-shop/16): a pack that would pass it is not ordered.
     */
    limits?: Record<string, number>;
  }): Promise<{
    orders: OrderView[];
    unassigned: PurchaseLine[];
    /** Bakes up to and including `deliverOn` happen before the goods arrive: what stock alone cannot cover. */
    shortBeforeDelivery: { ingredient: string; unit: string; short: number; firstShortOn: string }[];
    /**
     * Confirmed or sent orders whose delivery day is before `from` and that no Delivery has brought.
     * They are not counted as on the way: the Owner chases the Supplier, or cancels the order.
     */
    overdue: { orderId: number; supplier: string; deliverOn: string }[];
  }>;
  /**
   * Draft orders from the whole-order comparison (the AI Purchasing Assistant), replacing every
   * earlier draft: each Supplier gets the items compareOrder gave it, at the chosen quote's price or
   * the price agreed in a negotiation for that delivery day; a contract item goes to its Supplier at
   * the price on record, arriving after its lead time.
   */
  fromComparison(input: { today: string; lines: OrderLineInput[] }): Promise<{
    orders: OrderView[];
    contract: ContractLine[];
    /** Items no Supplier has quoted yet: kept on their usual Supplier's order at the price on record, never dropped. */
    unquoted: { item: string; supplier: string; reason: string }[];
    /**
     * Items that have quotes, none usable (over the Owner's limit, too late, an unknown fee): not
     * ordered at an old price; the Owner decides.
     */
    held: { item: string; reason: string }[];
  }>;
  /**
   * An order the Owner said Yes to at prices agreed with the Supplier (the negotiation loop, ticket
   * real-shop/06): recorded as confirmed with its lines and total, never a draft (tonight's drafts are
   * remade; this one is not). `markSent` follows once the message went out.
   */
  place(input: {
    supplierId: number;
    neededFrom: string;
    deliverOn: string;
    /** `lineTotal`: RM agreed for the whole line when it was priced by the case; what is owed after receiving follows it. */
    lines: { ingredientId: number; quantity: number; unitPrice: number; explanation: string; lineTotal?: number }[];
    at: string;
    /** RM agreed for the whole order when lines were priced by the case (a manual purchase): the sum of unit prices rounded to sen would drift from it. */
    total?: number;
  }): Promise<number>;
  /** The arrival day agreed later (a manual purchase's "to be confirmed"): only while the order is still on the way. */
  reschedule(orderId: number, deliverOn: string): Promise<void>;
  list(filter?: { status?: OrderStatus }): Promise<OrderView[]>;
  /** Change one line's quantity on a draft; the order total follows. */
  editLine(lineId: number, quantity: number): Promise<OrderView>;
  /** The Owner's OK. The order is then ready to be sent from the Owner's WhatsApp. */
  confirm(orderId: number, input: { at: string }): Promise<void>;
  /**
   * The Owner says the message went out (the system never sends it). A sent order gets no new
   * message. Closing a Delivery from the Supplier on or after the delivery day marks it received.
   */
  markSent(orderId: number, input: { at: string }): Promise<void>;
  /** The Supplier will not deliver it, or the Owner changed their mind: no longer on the way. */
  cancel(orderId: number): Promise<void>;
  recordPayment(orderId: number, input: { status: PaymentStatus; dueOn?: string | null; unsettledOnly?: boolean }): Promise<void>;
}

type RetailDemand = { date: string; productId: number; quantity: number };

const SUGGEST_LOCK = 72_640_002;

export function ordersFor(session: Session): Orders {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner can see or change purchase orders");
  };

  async function read(s: Session, where = "", params: unknown[] = []): Promise<OrderView[]> {
    const orders = await s.query<Omit<OrderView, "lines">>(
      `select o.id, s.name as supplier, s.whatsapp as "supplierWhatsapp", s.is_contract as "supplierIsContract",
              o.needed_from as "neededFrom", o.deliver_on as "deliverOn", o.status, o.total,
              o.payment_status as "paymentStatus", o.payment_due_on as "paymentDueOn", o.discount
       from purchase_orders o join suppliers s on s.id = o.supplier_id ${where} order by s.name, o.id`,
      params,
    );
    const lines = await s.query<OrderLineView & { orderId: number }>(
      `select l.id, l.order_id as "orderId", i.name as ingredient, i.unit, l.quantity, l.unit_price as "unitPrice", l.explanation
       from purchase_order_lines l join ingredients i on i.id = l.ingredient_id order by i.name`,
    );
    return orders.map((o) => ({ ...o, lines: lines.filter((l) => l.orderId === o.id).map(({ orderId: _, ...line }) => line) }));
  }

  return {
    async fromComparison({ today, lines }) {
      ownerOnly();
      const comparison = await supplierQuotesFor(session).compareOrder({ today, lines });
      return session.transaction(async (tx) => {
        // Inside the transaction, on its connection: a second connection would wait for this one.
        const negotiations = negotiationsFor(tx, { shop: "" });
        await tx.query(`select pg_advisory_xact_lock(${SUGGEST_LOCK})`);
        await tx.query(`delete from purchase_orders where status = 'draft'`);
        const ids = new Map((await tx.query<{ id: number; name: string }>(`select id, name from suppliers`)).map((s) => [s.name, s.id]));
        const items = new Map((await tx.query<{ id: number; name: string }>(`select id, name from ingredients`)).map((i) => [i.name, i.id]));
        const neededFrom = lines.map((l) => l.neededBy).sort()[0] ?? today;
        const write = async (supplier: string, deliverOn: string, total: number, rows: { item: string; quantity: number; unitPrice: number | null; explanation: string }[], discount = 0) => {
          const [order] = await tx.query<{ id: number }>(
            `insert into purchase_orders (supplier_id, needed_from, deliver_on, total, discount) values ($1, $2, $3, $4, $5) returning id`,
            [ids.get(supplier), neededFrom, deliverOn, total, discount],
          );
          for (const r of rows) {
            await tx.query(
              `insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation) values ($1, $2, $3, $4, $5)`,
              [order!.id, items.get(r.item), r.quantity, r.unitPrice, r.explanation],
            );
          }
        };
        const rm = (n: number) => `RM ${n.toFixed(2)}`;
        /** "Thu 3 Dec" (review r6 nit: no raw dates on the Buy page). */
        const readable = (date: string) =>
          new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).replace(",", "");
        type Row = { item: string; quantity: number; unitPrice: number | null; explanation: string };
        const plans = new Map<string, { deliverOn: string; fee: number; rows: Row[] }>();
        const plan = (supplier: string, deliverOn: string, fee: number) => {
          const p = plans.get(supplier) ?? { deliverOn, fee: 0, rows: [] };
          p.deliverOn = p.deliverOn > deliverOn ? p.deliverOn : deliverOn;
          p.fee = Math.max(p.fee, fee);
          plans.set(supplier, p);
          return p.rows;
        };
        for (const o of comparison.orders) {
          const agreed = new Map((await negotiations.agreed({ supplierId: ids.get(o.supplier)!, deliverOn: o.arrivesOn })).map((a) => [a.ingredient, a.unitPrice]));
          const first = new Map(
            (await tx.query<{ item: string; first: number }>(
              `select i.name as item, n.first_offer as first from negotiations n join ingredients i on i.id = n.ingredient_id
               where n.supplier_id = $1 and n.deliver_on = $2 and n.status = 'accepted'`,
              [ids.get(o.supplier), o.arrivesOn],
            )).map((r) => [r.item, r.first]),
          );
          plan(o.supplier, o.arrivesOn, o.deliveryFee).push(...o.lines.map((l) => {
            const price = agreed.get(l.item) ?? l.unitPrice;
            const explanation = agreed.has(l.item)
              ? `${l.quantity} × ${rm(price)}, agreed today (first offer ${rm(first.get(l.item)!)})`
              : `${l.quantity} × ${rm(price)}, quote from ${o.supplier}${l.note ? `; ${l.note}` : ""}`;
            return { item: l.item, quantity: l.quantity, unitPrice: price, explanation };
          }));
        }
        for (const c of comparison.contract) {
          plan(c.supplier, c.arrivesOn, 0).push({
            item: c.item, quantity: c.quantity, unitPrice: c.unitPrice,
            explanation: c.unitPrice === null ? `${c.quantity} at the contract price (none on record)` : `${c.quantity} × ${rm(c.unitPrice)}, contract price`,
          });
        }
        // An item no quote covers is never dropped: it stays with its usual Supplier, at the price on record.
        const unquoted: { item: string; supplier: string; reason: string }[] = [];
        const stays = (u: { reason: string; onRecord?: boolean }) => u.onRecord === true || u.reason === "no quote yet";
        const held = comparison.unassigned.filter((u) => !stays(u));
        for (const u of comparison.unassigned.filter(stays)) {
          const [usual] = await tx.query<{ supplier: string | null; price: number | null; lead: number | null }>(
            `select s.name as supplier, s.lead_days as lead,
                    (select p.unit_price from supplier_prices p where p.ingredient_id = i.id and p.supplier_id = i.default_supplier_id
                     order by p.quoted_on desc, p.id desc limit 1) as price
             from ingredients i left join suppliers s on s.id = i.default_supplier_id where i.name = $1`,
            [u.item],
          );
          const line = lines.find((l) => items.get(u.item) === l.ingredientId)!;
          if (!usual?.supplier) {
            unquoted.push({ item: u.item, supplier: "", reason: `${u.reason}, and no usual Supplier` });
            continue;
          }
          unquoted.push({ item: u.item, supplier: usual.supplier, reason: u.reason });
          const arrives = new Date(Date.parse(`${today}T00:00:00Z`) + (usual.lead ?? 1) * 86_400_000).toISOString().slice(0, 10);
          plan(usual.supplier, arrives, 0).push({
            item: u.item, quantity: line.quantity, unitPrice: usual.price,
            explanation: `${line.quantity}${usual.price === null ? "" : ` × ${rm(usual.price)}`}, ${u.reason}: your usual Supplier, price on record`,
          });
        }
        // A whole-order deal applies to exactly the order it was made for (review 2026-12-04 r3, I5): the
        // order is then the agreed total, its lines at the Supplier's own prices; otherwise it no longer holds.
        const deals = dealsFor(tx);
        const live = (await deals.list({ deliverOn: lines.map((l) => l.neededBy).sort()[0] ?? today })).filter((d) => d.status === "agreed");
        for (const [supplier, p] of plans) {
          const goods = Math.round(p.rows.reduce((n, r) => n + r.quantity * (r.unitPrice ?? 0), 0) * 100) / 100;
          const total = Math.round((goods + p.fee) * 100) / 100;
          const deal = live.find((d) => d.supplier === supplier && d.deliverOn === p.deliverOn);
          const holds = deal && Math.abs(deal.askedTotal - total) < 0.005
            && sameOrder(deal.lines, p.rows.map((r) => ({ ingredientId: items.get(r.item)!, quantity: r.quantity })));
          await write(supplier, p.deliverOn, holds ? deal.agreedTotal! : total, p.rows, holds ? deal.discount : 0);
        }
        // Agreed for a later day than needed (review r5, R5-1): an order of its own, for the agreed day.
        for (const x of comparison.later) {
          await write(x.supplier, x.arrivesOn, x.total, [{
            item: x.item, quantity: x.quantity, unitPrice: x.unitPrice,
            explanation: `${x.quantity} × ${rm(x.unitPrice)}, agreed today for delivery on ${readable(x.arrivesOn)} (needed ${readable(x.neededBy)})`,
          }]);
        }
        // A deal whose order already went out stays as it was: nothing tonight changes a sent order (r5, R5-2).
        const placed = new Set((await tx.query<{ supplier: string }>(
          `select distinct s.name as supplier from purchase_orders o join suppliers s on s.id = o.supplier_id
           where o.status not in ('draft', 'cancelled') and o.deliver_on = any($1::date[])`,
          [[...new Set(live.map((d) => d.deliverOn))]],
        )).map((r) => r.supplier));
        for (const d of live) {
          if (placed.has(d.supplier)) continue;
          const p = plans.get(d.supplier);
          const goods = p ? Math.round(p.rows.reduce((n, r) => n + r.quantity * (r.unitPrice ?? 0), 0) * 100) / 100 : 0;
          const total = p ? Math.round((goods + p.fee) * 100) / 100 : 0;
          const holds = p && Math.abs(d.askedTotal - total) < 0.005 && sameOrder(d.lines, p.rows.map((r) => ({ ingredientId: items.get(r.item)!, quantity: r.quantity })));
          if (!holds) await deals.markChanged(d.id);
        }
        return { orders: await read(tx, `where o.status = 'draft'`), contract: comparison.contract, unquoted, held };
      });
    },

    async suggest({ from, to, deliverOn, retailDemand, deliverOnFor, projected = [], notes = {}, limits = {} }) {
      ownerOnly();
      return session.transaction(async (tx) => {
        // Two suggestions at once (a double tap, two tabs, two servers) would each delete the drafts
        // and write their own: one at a time keeps one set of drafts (review round 5, I-3).
        await tx.query(`select pg_advisory_xact_lock(${SUGGEST_LOCK})`);
        let needs: DayNeed[];
        let earlier: DayNeed[] = [];
        if (retailDemand) {
          const linked = await tx.query<{ id: number; item: string }>(
            `select p.id, i.name as item from products p join ingredients i on i.id = p.stock_item_id`,
          );
          const itemOf = new Map(linked.map((row) => [row.id, row.item]));
          // Demand for reordering comes only from linked products (spec "Every POS product known"): a POS
          // product without a stock item is sold and mined, never bought, and never breaks the list.
          const stockNeeds = (lines: RetailDemand[]) => lines.flatMap(({ date, productId, quantity }) => {
            const ingredient = itemOf.get(productId);
            return ingredient ? [{ date, ingredient, quantity }] : [];
          });
          needs = stockNeeds(retailDemand.filter(({ date }) => date >= from && date <= to));
          earlier = stockNeeds(projected.filter(({ date }) => date < from));
        } else {
          // Confirmed days have already consumed their ingredients; only what is still to bake needs buying.
          const daily = await tx.query<{ date: string; product: string; quantity: number }>(
            `select b.bake_date as date, p.name as product, b.planned_quantity as quantity
             from bake_plans b join products p on p.id = b.product_id
             where b.bake_date between $1 and $2 and b.confirmed_at is null`,
            [from, to],
          );
          const recipes = await tx.query<{ product: string; ingredient: string; quantityPerUnit: number }>(
            `select p.name as product, i.name as ingredient, r.quantity_per_unit as "quantityPerUnit"
             from recipes r join products p on p.id = r.product_id join ingredients i on i.id = r.ingredient_id`,
          );
          // Stock counts only for the days it is still good on (review finding 7).
          const needsOf = (days: typeof daily) =>
            days.flatMap((d) =>
              recipes.filter((r) => r.product === d.product).map((r) => ({ date: d.date, ingredient: r.ingredient, quantity: d.quantity * r.quantityPerUnit })),
            );
          needs = needsOf(daily);
          // Days planned but not baked yet, before the window: stock goes to them first (review round 2, R4).
          earlier = needsOf(
            await tx.query<{ date: string; product: string; quantity: number }>(
              `select b.bake_date as date, p.name as product, b.planned_quantity as quantity
               from bake_plans b join products p on p.id = b.product_id
               where b.confirmed_at is null and b.bake_date < $1
                 and b.bake_date > (select coalesce(max(bake_date), '-infinity'::date) from bake_plans where confirmed_at is not null)`,
              [from],
            ),
          );
        }
        const lots = await stockFor(tx).lots();
        const usable = usableAcross(afterBakes(lots, earlier), needs, { from, to });
        // On the way = confirmed orders arriving within the range. One due earlier has arrived (review finding 6).
        const incoming = Object.fromEntries(
          (
            await tx.query<{ ingredient: string; quantity: number }>(
              `select i.name as ingredient, sum(l.quantity) as quantity
               from purchase_order_lines l join purchase_orders o on o.id = l.order_id join ingredients i on i.id = l.ingredient_id
               where o.status in ('confirmed', 'sent') and o.deliver_on between $1 and $2 group by i.name`,
              [from, to],
            )
          ).map((r) => [r.ingredient, r.quantity]),
        );
        const ingredients = await tx.query<{
          id: number; name: string; unit: string; packSize: number; buffer: number; supplierId: number | null; supplier: string | null; unitPrice: number | null;
        }>(
          // The default Supplier's own pack (`supplier_items`, ticket real-shop/09) overrides the item's pack size.
          `select i.id, i.name, i.unit,
                  coalesce((select min(si.units_per_pack) from supplier_items si where si.ingredient_id = i.id and si.supplier_id = i.default_supplier_id),
                           i.pack_size) as "packSize",
                  i.buffer_quantity as buffer,
                  s.id as "supplierId", s.name as supplier,
                  (select p.unit_price from supplier_prices p
                   where p.ingredient_id = i.id and p.supplier_id = i.default_supplier_id order by p.quoted_on desc limit 1) as "unitPrice"
           from ingredients i left join suppliers s on s.id = i.default_supplier_id`,
        );

        const demand = new Map<string, number>();
        for (const line of needs) demand.set(line.ingredient, (demand.get(line.ingredient) ?? 0) + line.quantity);
        const plan = planStockNeeds(demand, ingredients.map((i) => ({
            name: i.name, unit: i.unit, packSize: i.packSize, buffer: i.buffer,
            usable: usable[i.name] ?? 0, incoming: incoming[i.name] ?? 0, supplier: i.supplier, unitPrice: i.unitPrice, limit: limits[i.name],
          })));

        await tx.query(`delete from purchase_orders where status = 'draft'`);
        const ids: number[] = [];
        for (const order of plan.bySupplier) {
          if (order.supplier === null) continue;
          const supplierId = ingredients.find((i) => i.supplier === order.supplier)!.supplierId;
          const [row] = await tx.query<{ id: number }>(
            `insert into purchase_orders (supplier_id, needed_from, deliver_on, total) values ($1, $2, $3, $4) returning id`,
            [supplierId, from, (supplierId != null && deliverOnFor?.(supplierId)) || deliverOn, order.total],
          );
          ids.push(row!.id);
          for (const line of order.lines) {
            await tx.query(
              `insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation) values ($1, $2, $3, $4, $5)`,
              [row!.id, ingredients.find((i) => i.name === line.ingredient)!.id, line.orderQuantity, line.unitPrice, notes[line.ingredient] ? `${notes[line.ingredient]}: ${line.explanation}` : line.explanation],
            );
          }
        }
        const unitOf = new Map(ingredients.map((i) => [i.name, i.unit]));
        const overdue = await tx.query<{ orderId: number; supplier: string; deliverOn: string }>(
          `select o.id as "orderId", s.name as supplier, o.deliver_on as "deliverOn"
           from purchase_orders o join suppliers s on s.id = o.supplier_id
           where o.status in ('confirmed', 'sent') and o.deliver_on < $1 order by o.deliver_on, o.id`,
          [from],
        );
        return {
          orders: ids.length ? await read(tx, `where o.id = any($1::bigint[])`, [ids]) : [],
          unassigned: plan.bySupplier.find((o) => o.supplier === null)?.lines ?? [],
          shortBeforeDelivery: shortBeforeDelivery(lots, [...earlier, ...needs], {
            from: earlier.map((n) => n.date).sort()[0] ?? from,
            deliverOn,
          }).map((s) => ({ ...s, unit: unitOf.get(s.ingredient) ?? "" })),
          overdue,
        };
      });
    },

    async reschedule(orderId, deliverOn) {
      ownerOnly();
      const updated = await session.query(
        `update purchase_orders set deliver_on = $2, needed_from = $2 where id = $1 and status in ('confirmed', 'sent') returning id`,
        [orderId, deliverOn],
      );
      if (!updated.length) throw new Error(`Order ${orderId} is not on the way: its arrival day cannot change`);
    },

    async place({ supplierId, neededFrom, deliverOn, lines, at, total: agreed }) {
      ownerOnly();
      if (!lines.length) throw new Error("An order needs at least one line");
      const total = agreed ?? Math.round(lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0) * 100) / 100;
      return session.transaction(async (tx) => {
        const [order] = await tx.query<{ id: number }>(
          `insert into purchase_orders (supplier_id, needed_from, deliver_on, status, total, confirmed_at) values ($1, $2, $3, 'confirmed', $4, $5) returning id`,
          [supplierId, neededFrom, deliverOn, total, at],
        );
        for (const l of lines) {
          await tx.query(
            `insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation, line_total) values ($1, $2, $3, $4, $5, $6)`,
            [order!.id, l.ingredientId, l.quantity, l.unitPrice, l.explanation, l.lineTotal ?? null],
          );
        }
        return Number(order!.id);
      });
    },

    async list(filter = {}) {
      ownerOnly();
      return filter.status ? read(session, `where o.status = $1`, [filter.status]) : read(session);
    },

    async editLine(lineId, quantity) {
      ownerOnly();
      if (!(quantity >= 0)) throw new Error(`Quantity must be 0 or more`);
      return session.transaction(async (tx) => {
        const [line] = await tx.query<{ orderId: number; status: OrderStatus }>(
          `select l.order_id as "orderId", o.status from purchase_order_lines l join purchase_orders o on o.id = l.order_id where l.id = $1`,
          [lineId],
        );
        if (!line) throw new Error(`Order line ${lineId} does not exist`);
        if (line.status !== "draft") throw new Error(`This order is already ${line.status}: only a draft can be edited`);
        await tx.query(`update purchase_order_lines set quantity = $2 where id = $1`, [lineId, quantity]);
        const [order] = await read(tx, `where o.id = $1`, [line.orderId]);
        const { total } = repriceOrder(order!.lines.map((l) => ({ orderQuantity: l.quantity, unitPrice: l.unitPrice })));
        await tx.query(`update purchase_orders set total = $2 where id = $1`, [line.orderId, total]);
        return { ...order!, total };
      });
    },

    async confirm(orderId, { at }) {
      ownerOnly();
      const updated = await session.query(
        `update purchase_orders set status = 'confirmed', confirmed_at = $2 where id = $1 and status = 'draft' returning id`,
        [orderId, at],
      );
      if (!updated.length) throw new Error(`Order ${orderId} does not exist or is no longer a draft`);
    },

    async markSent(orderId, { at }) {
      ownerOnly();
      const updated = await session.query(
        `update purchase_orders set status = 'sent', sent_at = $2 where id = $1 and status = 'confirmed' returning id`,
        [orderId, at],
      );
      if (!updated.length) throw new Error(`Order ${orderId} does not exist or is not confirmed: confirm it before sending`);
    },

    async cancel(orderId) {
      ownerOnly();
      const updated = await session.query(
        `update purchase_orders set status = 'cancelled' where id = $1 and status in ('draft', 'confirmed', 'sent') returning id`,
        [orderId],
      );
      if (!updated.length) throw new Error(`Order ${orderId} does not exist or is already received or cancelled`);
    },

    async recordPayment(orderId, { status, dueOn = null, unsettledOnly = false }) {
      ownerOnly();
      const updated = await session.query(`update purchase_orders set payment_status = $2, payment_due_on = $3
        where id = $1 and (not $4::boolean or (status <> 'cancelled' and payment_status <> 'paid')) returning id`, [
        orderId,
        status,
        dueOn,
        unsettledOnly,
      ]);
      if (!updated.length) throw new Error(unsettledOnly ? "Payment terms cannot change for a paid or cancelled order" : `Order ${orderId} does not exist`);
    },
  };
}
