/**
 * Draft purchase orders, one per Supplier, built from the unconfirmed Bake Plans in a date range.
 * The Owner edits quantities, confirms, and records payment status. Nothing here contacts a
 * Supplier or moves money (ADR-0003). Owner only: Staff have no access to these tables.
 */
import type { Session } from "../db/index.js";
import { stockFor } from "../stock/index.js";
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
              o.payment_status as "paymentStatus", o.payment_due_on as "paymentDueOn"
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
    async suggest({ from, to, deliverOn, retailDemand, deliverOnFor }) {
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
          needs = retailDemand.filter(({ date }) => date >= from && date <= to).map(({ date, productId, quantity }) => {
            const ingredient = itemOf.get(productId);
            if (!ingredient) throw new Error(`Retail product ${productId} needs a stock item before it can be replenished`);
            return { date, ingredient, quantity };
          });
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
          `select i.id, i.name, i.unit, i.pack_size as "packSize", i.buffer_quantity as buffer,
                  s.id as "supplierId", s.name as supplier,
                  (select p.unit_price from supplier_prices p
                   where p.ingredient_id = i.id and p.supplier_id = i.default_supplier_id order by p.quoted_on desc limit 1) as "unitPrice"
           from ingredients i left join suppliers s on s.id = i.default_supplier_id`,
        );

        const demand = new Map<string, number>();
        for (const line of needs) demand.set(line.ingredient, (demand.get(line.ingredient) ?? 0) + line.quantity);
        const plan = planStockNeeds(demand, ingredients.map((i) => ({
            name: i.name, unit: i.unit, packSize: i.packSize, buffer: i.buffer,
            usable: usable[i.name] ?? 0, incoming: incoming[i.name] ?? 0, supplier: i.supplier, unitPrice: i.unitPrice,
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
              [row!.id, ingredients.find((i) => i.name === line.ingredient)!.id, line.orderQuantity, line.unitPrice, line.explanation],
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
