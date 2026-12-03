/**
 * The retail shop's records (Stockvia web app, retail pivot Q37): the catalog as the shop lists it,
 * the Supplier directory, quotations, purchase orders written by hand, and receiving goods against
 * a purchase order. Reads and writes run as the Actor, so Postgres still refuses Staff what they may
 * not see (buying prices, quotations, purchase orders). Nothing here contacts a Supplier (ADR-0003).
 *
 * Every editable record carries `version` (the row's xmin): a save with a stale version is refused
 * with a ShopError of kind "conflict", so two screens never overwrite each other silently.
 */
import type { Session } from "../db/index.js";
import { catalogFor } from "../catalog/index.js";
import { ordersFor } from "../purchasing/orders.js";
import { receivingFor } from "../receiving/index.js";
import type { Vision } from "../vision/index.js";

export type ShopErrorKind = "missing" | "conflict" | "invalid" | "forbidden";

/** A refusal the caller can show as it is: what is wrong, in words. */
export class ShopError extends Error {
  constructor(readonly kind: ShopErrorKind, message: string) {
    super(message);
    this.name = "ShopError";
  }
}

export type StockUnit = "pcs" | "kg" | "l";

export interface ShopProduct {
  id: number;
  stockItemId: number;
  version: string;
  name: string;
  sku: string;
  barcode: string;
  brand: string;
  category: string;
  /** What one sold unit is called ("pack"); the stock unit when none is set. */
  unitLabel: string;
  stockUnit: StockUnit;
  packaging: string | null;
  imageUrl: string | null;
  sellingPrice: number;
  /** Latest buying price from the default Supplier (else any Supplier); Owner only, null for Staff. */
  costPrice: number | null;
  safetyStock: number;
  packSize: number;
  supplierId: number | null;
  supplier: string | null;
  active: boolean;
}

export interface ProductInput {
  name: string;
  sku: string;
  barcode: string;
  brand: string;
  category: string;
  unitLabel: string;
  sellingPrice: number;
  /** Safety stock: the level below which the item is low. */
  minimum: number;
  active: boolean;
  imageUrl?: string | null;
  packaging?: string | null;
  /** A buying price the Owner typed: recorded as the default Supplier's price today, like any quotation. */
  costPrice?: number;
}

export interface ShopSupplier {
  id: number;
  version: string;
  name: string;
  contact: string;
  email: string;
  phone: string;
  whatsapp: string;
  isContract: boolean;
  leadDays: number;
  returnWindowHours: number;
  active: boolean;
}

export interface SupplierInput {
  name: string;
  contact: string;
  email: string;
  phone: string;
  active: boolean;
}

export interface ShopQuote {
  id: number;
  version: string;
  supplierId: number;
  supplier: string;
  supplierIsContract: boolean;
  productId: number;
  product: string;
  unitCost: number;
  minimum: number;
  packSize: number;
  deliveryFee: number;
  discount: number;
  leadDays: number;
  quotedOn: string;
  validUntil: string | null;
}

export interface QuoteInput {
  supplierId: number;
  productId: number;
  unitCost: number;
  minimum: number;
  packSize: number;
  deliveryFee: number;
  discount: number;
  leadDays: number;
}

export type OrderStatus = "draft" | "confirmed" | "sent" | "received" | "cancelled";

export interface ShopOrderLine {
  id: number;
  productId: number | null;
  product: string;
  unit: string;
  ordered: number;
  received: number;
  unitCost: number | null;
}

export interface ShopOrder {
  id: number;
  version: string;
  supplierId: number;
  supplier: string;
  supplierWhatsapp: string;
  status: OrderStatus;
  createdOn: string;
  expectedOn: string;
  deliveryFee: number;
  discount: number;
  note: string;
  total: number | null;
  paymentStatus: string;
  paymentDueOn: string | null;
  lines: ShopOrderLine[];
}

export interface OrderInput {
  supplierId: number;
  expectedOn: string;
  lines: { productId: number; quantity: number; unitCost: number }[];
  deliveryFee: number;
  discount: number;
  note: string;
}

export interface Shop {
  products(): Promise<ShopProduct[]>;
  saveProduct(input: ProductInput, today: string, revision?: { id: number; version: string }): Promise<number>;
  archiveProduct(revision: { id: number; version: string }): Promise<void>;
  suppliers(): Promise<ShopSupplier[]>;
  saveSupplier(input: SupplierInput, revision?: { id: number; version: string }): Promise<number>;
  quotes(): Promise<ShopQuote[]>;
  saveQuote(input: QuoteInput, today: string, revision?: { id: number; version: string }): Promise<number>;
  orders(): Promise<ShopOrder[]>;
  /** A new draft purchase order (or a changed one, with `revision`): only drafts can be edited. */
  saveOrder(input: OrderInput, today: string, revision?: { id: number; version: string }): Promise<number>;
  /** submit/confirm = the Owner's OK; order = the Owner sent it from WhatsApp; cancel; return-to-draft. */
  transition(revision: { id: number; version: string }, action: "confirm" | "order" | "cancel" | "return-to-draft", at: string): Promise<void>;
  /**
   * Goods that came for an ordered (sent) purchase order: one Delivery from its Supplier, every line
   * accepted as counted, with the lot's expiry when given. Only what arrives enters stock; the order
   * is received once every line has all it ordered, and stays open (partially received) until then.
   */
  receive(revision: { id: number; version: string }, lines: { lineId: number; quantity: number; expiresOn?: string }[], at: string): Promise<void>;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function need(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ShopError("invalid", message);
}

function finite(value: number, label: string, { min = 0, max = 1e9 } = {}) {
  need(typeof value === "number" && Number.isFinite(value) && value >= min && value <= max, `${label} must be a number from ${min} to ${max}`);
}

export function shopFor(session: Session, vision: Vision): Shop {
  const owner = session.actor.role === "owner";
  const ownerOnly = (what: string) => {
    if (!owner) throw new ShopError("forbidden", `Only the Owner can ${what}`);
  };

  /** Run `write`; when it changed no row, say whether the record is gone or was changed by someone else. */
  async function checked(tx: Session, table: string, id: number, changed: unknown[]) {
    if (changed.length) return;
    const [exists] = await tx.query(`select 1 from ${table} where id = $1`, [id]);
    throw exists
      ? new ShopError("conflict", "This record was changed by someone else. Refresh it and try again.")
      : new ShopError("missing", "This record no longer exists.");
  }

  async function orders(tx: Session = session): Promise<ShopOrder[]> {
    const rows = await tx.query<Omit<ShopOrder, "lines">>(
      `select o.id, o.xmin::text as version, o.supplier_id as "supplierId", s.name as supplier, s.whatsapp as "supplierWhatsapp",
              o.status, o.created_on as "createdOn", o.deliver_on as "expectedOn", o.delivery_fee as "deliveryFee", o.discount, o.note,
              o.total, o.payment_status as "paymentStatus", o.payment_due_on as "paymentDueOn"
       from purchase_orders o join suppliers s on s.id = o.supplier_id order by o.id desc`,
    );
    const lines = await tx.query<ShopOrderLine & { orderId: number }>(
      `select l.id, l.order_id as "orderId", p.id as "productId", coalesce(p.name, i.name) as product, i.unit,
              l.quantity as ordered, l.received_quantity as received, l.unit_price as "unitCost"
       from purchase_order_lines l join ingredients i on i.id = l.ingredient_id left join products p on p.ingredient_id = i.id
       order by l.id`,
    );
    return rows.map((o) => ({ ...o, lines: lines.filter((l) => l.orderId === o.id).map(({ orderId: _, ...line }) => line) }));
  }

  async function orderFor(tx: Session, { id, version }: { id: number; version: string }): Promise<ShopOrder> {
    const order = (await orders(tx)).find((o) => o.id === id);
    if (!order) throw new ShopError("missing", "This purchase order no longer exists.");
    if (order.version !== version) throw new ShopError("conflict", "This purchase order was changed. Refresh it and try again.");
    return order;
  }

  return {
    async products() {
      return session.query<ShopProduct>(
        `select p.id, i.id as "stockItemId", p.xmin::text as version, p.name, coalesce(p.sku, 'SKU-' || p.id) as sku, p.barcode, p.brand,
                coalesce(p.category, 'General') as category, coalesce(p.unit_label, i.unit) as "unitLabel", i.unit as "stockUnit",
                p.packaging, p.image_url as "imageUrl", p.price as "sellingPrice",
                ${owner
                  ? `(select sp.unit_price from supplier_prices sp where sp.ingredient_id = i.id
                       order by (sp.supplier_id = i.default_supplier_id) desc nulls last, sp.quoted_on desc, sp.id desc limit 1)`
                  : "null::numeric"} as "costPrice",
                i.buffer_quantity as "safetyStock", i.pack_size as "packSize", i.default_supplier_id as "supplierId", s.name as supplier, p.active
         from products p join ingredients i on i.id = p.ingredient_id left join suppliers s on s.id = i.default_supplier_id
         order by p.name, p.id`,
      );
    },

    async saveProduct(input, today, revision) {
      ownerOnly("change the catalog");
      need(input.name?.trim(), "A product needs a name");
      need(input.sku?.trim(), "A product needs a SKU");
      need(input.category?.trim(), "A product needs a category");
      finite(input.sellingPrice, "The selling price");
      finite(input.minimum, "The minimum stock");
      need(!input.imageUrl || /^(https:\/\/|\/)\S*$/.test(input.imageUrl), "The photo must be an https:// address");
      if (input.costPrice !== undefined) finite(input.costPrice, "The cost price");
      const fields = [input.sku.trim(), input.barcode?.trim() ?? "", input.brand?.trim() ?? "", input.unitLabel?.trim() || null, input.imageUrl || null, input.active, input.packaging?.trim() || null];
      try {
        return await session.transaction(async (tx) => {
          if (!revision) {
            const { productId } = await catalogFor(tx).addProduct({
              name: input.name, unit: "pcs", packSize: 1, sellingPrice: input.sellingPrice, safetyStock: input.minimum, category: input.category.trim(),
            });
            await tx.query(
              `update products set sku = $2, barcode = $3, brand = $4, unit_label = $5, image_url = $6, active = $7, packaging = $8 where id = $1`,
              [productId, ...fields],
            );
            return productId;
          }
          const changed = await tx.query<{ ingredientId: number }>(
            `update products set name = $3, category = $4, price = $5, sku = $6, barcode = $7, brand = $8, unit_label = $9, image_url = $10,
                    active = $11, packaging = $12
             where id = $1 and xmin::text = $2 returning ingredient_id as "ingredientId"`,
            [revision.id, revision.version, input.name.trim(), input.category.trim(), input.sellingPrice, ...fields],
          );
          await checked(tx, "products", revision.id, changed);
          const ingredientId = changed[0]!.ingredientId;
          await tx.query(`update ingredients set buffer_quantity = $2, name = $3 where id = $1`, [ingredientId, input.minimum, input.name.trim()]);
          if (input.costPrice !== undefined) {
            // A new price from the default Supplier, on the terms of their latest quotation (or plain terms).
            const [latest] = await tx.query<{ supplierId: number | null; price: number | null }>(
              `select i.default_supplier_id as "supplierId",
                      (select unit_price from supplier_prices where ingredient_id = i.id and supplier_id = i.default_supplier_id order by quoted_on desc, id desc limit 1) as price
               from ingredients i where i.id = $1`,
              [ingredientId],
            );
            if (latest?.supplierId != null && latest.price !== input.costPrice) {
              await tx.query(
                `insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on, delivery_fee, discount, minimum_quantity, pack_size, lead_days, valid_until)
                 select $1, $2, $3, $4, coalesce(q.delivery_fee, 0), coalesce(q.discount, 0), coalesce(q.minimum_quantity, 0), coalesce(q.pack_size, 1), coalesce(q.lead_days, 1), q.valid_until
                 from (select 1) one left join lateral (select * from supplier_prices where ingredient_id = $2 and supplier_id = $1 order by quoted_on desc, id desc limit 1) q on true`,
                [latest.supplierId, ingredientId, input.costPrice, today],
              );
            }
          }
          return revision.id;
        });
      } catch (e) {
        if (e instanceof Error && /unique|duplicate/i.test(e.message)) throw new ShopError("conflict", "Another product already has this name or SKU.");
        throw e;
      }
    },

    async archiveProduct({ id, version }) {
      ownerOnly("change the catalog");
      await session.transaction(async (tx) => {
        await checked(tx, "products", id, await tx.query(`update products set active = false where id = $1 and xmin::text = $2 returning id`, [id, version]));
      });
    },

    suppliers: () =>
      session.query<ShopSupplier>(
        `select id, xmin::text as version, name, contact_name as contact, email, phone, whatsapp, is_contract as "isContract",
                lead_days as "leadDays", return_window_hours as "returnWindowHours", active
         from suppliers order by name`,
      ),

    async saveSupplier(input, revision) {
      ownerOnly("change Suppliers");
      need(input.name?.trim(), "A Supplier needs a name");
      need(!input.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email), "The email address is not valid");
      // WhatsApp is the phone number written as digits with the country code (ADR-0003: the Owner sends from it).
      const digits = (input.phone ?? "").replace(/\D/g, "");
      need(!input.phone || (digits.length >= 8 && digits.length <= 15), "The phone number needs 8 to 15 digits, with the country code");
      const values = [input.name.trim(), input.contact?.trim() ?? "", input.email?.trim() ?? "", input.phone?.trim() ?? "", input.active];
      try {
        return await session.transaction(async (tx) => {
          if (!revision) {
            need(digits, "A new Supplier needs a phone number (it is also their WhatsApp)");
            const [row] = await tx.query<{ id: number }>(
              `insert into suppliers (name, contact_name, email, phone, active, whatsapp) values ($1, $2, $3, $4, $5, $6) returning id`,
              [...values, digits],
            );
            return row!.id;
          }
          const changed = await tx.query(
            `update suppliers set name = $3, contact_name = $4, email = $5, phone = $6, active = $7, whatsapp = coalesce(nullif($8, ''), whatsapp)
             where id = $1 and xmin::text = $2 returning id`,
            [revision.id, revision.version, ...values, digits],
          );
          await checked(tx, "suppliers", revision.id, changed);
          return revision.id;
        });
      } catch (e) {
        if (e instanceof Error && /unique|duplicate/i.test(e.message)) throw new ShopError("conflict", "Another Supplier already has this name.");
        throw e;
      }
    },

    quotes() {
      if (!owner) return Promise.resolve([]);
      return session.query<ShopQuote>(
        `select q.id, q.xmin::text as version, q.supplier_id as "supplierId", s.name as supplier, s.is_contract as "supplierIsContract",
                p.id as "productId", p.name as product, q.unit_price as "unitCost", q.minimum_quantity as minimum, q.pack_size as "packSize",
                q.delivery_fee as "deliveryFee", q.discount, q.lead_days as "leadDays", q.quoted_on as "quotedOn", q.valid_until as "validUntil"
         from supplier_prices q join suppliers s on s.id = q.supplier_id join products p on p.ingredient_id = q.ingredient_id
         order by p.name, q.unit_price, q.id`,
      );
    },

    async saveQuote(input, today, revision) {
      ownerOnly("record quotations");
      finite(input.unitCost, "The unit cost");
      finite(input.minimum, "The minimum order");
      finite(input.packSize, "The pack size", { min: 0.001 });
      finite(input.deliveryFee, "The delivery fee");
      finite(input.discount, "The discount");
      finite(input.leadDays, "The lead time", { max: 60 });
      need(Number.isInteger(input.leadDays), "The lead time is a whole number of days");
      return session.transaction(async (tx) => {
        const [product] = await tx.query<{ ingredientId: number }>(`select ingredient_id as "ingredientId" from products where id = $1`, [input.productId]);
        if (!product) throw new ShopError("missing", "That product does not exist.");
        const [supplier] = await tx.query(`select 1 from suppliers where id = $1`, [input.supplierId]);
        if (!supplier) throw new ShopError("missing", "That Supplier does not exist.");
        const values = [input.supplierId, product.ingredientId, input.unitCost, input.minimum, input.packSize, input.deliveryFee, input.discount, input.leadDays, today];
        if (!revision) {
          const [row] = await tx.query<{ id: number }>(
            `insert into supplier_prices (supplier_id, ingredient_id, unit_price, minimum_quantity, pack_size, delivery_fee, discount, lead_days, quoted_on)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
            values,
          );
          return row!.id;
        }
        const changed = await tx.query(
          `update supplier_prices set supplier_id = $3, ingredient_id = $4, unit_price = $5, minimum_quantity = $6, pack_size = $7,
                  delivery_fee = $8, discount = $9, lead_days = $10, quoted_on = $11
           where id = $1 and xmin::text = $2 returning id`,
          [revision.id, revision.version, ...values],
        );
        await checked(tx, "supplier_prices", revision.id, changed);
        return revision.id;
      });
    },

    orders() {
      if (!owner) return Promise.resolve([]);
      return orders();
    },

    async saveOrder(input, today, revision) {
      ownerOnly("write purchase orders");
      need(ISO_DATE.test(input.expectedOn ?? ""), "Pick the expected delivery date");
      need(input.expectedOn >= today, "The expected delivery date cannot be in the past");
      need(Array.isArray(input.lines) && input.lines.length > 0 && input.lines.length <= 60, "An order needs 1 to 60 lines");
      finite(input.deliveryFee, "The delivery fee");
      finite(input.discount, "The discount");
      for (const line of input.lines) {
        finite(line.quantity, "A line quantity", { min: 0.001 });
        finite(line.unitCost, "A unit cost");
      }
      return session.transaction(async (tx) => {
        const [supplier] = await tx.query(`select 1 from suppliers where id = $1`, [input.supplierId]);
        if (!supplier) throw new ShopError("missing", "That Supplier does not exist.");
        const items = await tx.query<{ productId: number; ingredientId: number; name: string; unit: string }>(
          `select p.id as "productId", i.id as "ingredientId", p.name, i.unit from products p join ingredients i on i.id = p.ingredient_id where p.id = any($1::bigint[])`,
          [input.lines.map((l) => l.productId)],
        );
        const seen = new Set<number>();
        const lines = input.lines.map((l) => {
          const item = items.find((i) => i.productId === l.productId);
          if (!item) throw new ShopError("missing", "A product on this order does not exist.");
          need(!seen.has(l.productId), `${item.name} is on the order twice: put it on one line`);
          need(item.unit !== "pcs" || Number.isInteger(l.quantity), `${item.name} is counted in whole units: enter a whole number`);
          seen.add(l.productId);
          return { ...l, ingredientId: item.ingredientId };
        });
        const total = round2(Math.max(0, lines.reduce((sum, l) => sum + l.quantity * l.unitCost, 0) + input.deliveryFee - input.discount));
        let id: number;
        if (revision) {
          const order = await orderFor(tx, revision);
          need(order.status === "draft", "Only a draft order can be edited");
          await tx.query(
            `update purchase_orders set supplier_id = $2, deliver_on = $3, needed_from = $3, delivery_fee = $4, discount = $5, note = $6, total = $7 where id = $1`,
            [revision.id, input.supplierId, input.expectedOn, input.deliveryFee, input.discount, input.note ?? "", total],
          );
          await tx.query(`delete from purchase_order_lines where order_id = $1`, [revision.id]);
          id = revision.id;
        } else {
          const [row] = await tx.query<{ id: number }>(
            `insert into purchase_orders (supplier_id, needed_from, deliver_on, created_on, delivery_fee, discount, note, total)
             values ($1, $2, $2, $3, $4, $5, $6, $7) returning id`,
            [input.supplierId, input.expectedOn, today, input.deliveryFee, input.discount, input.note ?? "", total],
          );
          id = row!.id;
        }
        for (const l of lines) {
          await tx.query(
            `insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation) values ($1, $2, $3, $4, $5)`,
            [id, l.ingredientId, round3(l.quantity), l.unitCost, "Written by the Owner"],
          );
        }
        return id;
      });
    },

    async transition(revision, action, at) {
      ownerOnly("change purchase orders");
      const order = await orderFor(session, revision);
      const orders = ordersFor(session);
      if (action === "confirm") {
        need(order.status === "draft", "Only a draft order can be confirmed");
        await orders.confirm(order.id, { at });
      } else if (action === "order") {
        need(order.status === "confirmed", "Confirm the order before marking it as ordered");
        await orders.markSent(order.id, { at });
      } else if (action === "cancel") {
        need(order.status !== "received" && order.status !== "cancelled", "A received or cancelled order cannot be cancelled");
        need(order.lines.every((l) => l.received === 0), "Goods already arrived for this order: it cannot be cancelled");
        await orders.cancel(order.id);
      } else {
        need(order.status === "confirmed", "Only a confirmed order that was not sent can go back to draft");
        await session.query(`update purchase_orders set status = 'draft', confirmed_at = null where id = $1`, [order.id]);
      }
    },

    async receive(revision, lines, at) {
      ownerOnly("receive against purchase orders");
      const order = await orderFor(session, revision);
      need(order.status === "sent", "Only an order marked as ordered can be received");
      const counted = lines.filter((l) => l.quantity !== 0);
      need(counted.length > 0, "Enter what arrived on at least one line");
      const plan = counted.map((l) => {
        const line = order.lines.find((o) => o.id === l.lineId);
        if (!line) throw new ShopError("missing", "A line on this receipt is not on the order.");
        finite(l.quantity, `What arrived of ${line.product}`, { min: 0.001 });
        need(round3(line.received + l.quantity) <= line.ordered, `${line.product}: only ${round3(line.ordered - line.received)} ${line.unit} is still due`);
        need(!l.expiresOn || ISO_DATE.test(l.expiresOn), `${line.product}: the expiry date must look like 2026-12-31`);
        return { ...l, line };
      });
      const ingredientIds = new Map<number, number>();
      for (const row of await session.query<{ id: number; ingredientId: number }>(
        `select id, ingredient_id as "ingredientId" from purchase_order_lines where order_id = $1`,
        [order.id],
      )) ingredientIds.set(row.id, row.ingredientId);
      // The bakery's rule (migration 0011) marks a Supplier's earliest open order received when a
      // Delivery brings every item on it. Here the order is named: other orders keep their status.
      const before = await session.query<{ id: number; status: OrderStatus }>(
        `select id, status from purchase_orders where supplier_id = $1 and id <> $2 and status in ('confirmed', 'sent')`,
        [order.supplierId, order.id],
      );
      const receiving = receivingFor(session, vision);
      const deliveryId = await receiving.start({ supplierId: order.supplierId, receivedAt: at });
      for (const p of plan) {
        const lineId = await receiving.addLine(deliveryId, { ingredientId: ingredientIds.get(p.lineId)!, deliveredQuantity: p.quantity });
        if (p.expiresOn) await receiving.setExpiry(lineId, p.expiresOn);
        await receiving.confirmLine(lineId, { rejectedQuantity: 0 });
      }
      await receiving.close(deliveryId);
      await session.transaction(async (tx) => {
        for (const p of plan) {
          await tx.query(`update purchase_order_lines set received_quantity = received_quantity + $2 where id = $1`, [p.lineId, round3(p.quantity)]);
        }
        const [left] = await tx.query<{ open: number }>(
          `select count(*) as open from purchase_order_lines where order_id = $1 and received_quantity < quantity`,
          [order.id],
        );
        await tx.query(`update purchase_orders set status = $2 where id = $1`, [order.id, Number(left!.open) === 0 ? "received" : "sent"]);
        for (const other of before) await tx.query(`update purchase_orders set status = $2 where id = $1`, [other.id, other.status]);
      });
    },
  };
}
