/**
 * The shop's catalog (retail, grilling-log Q37): each product it sells is also the stock item that
 * holds it. One call creates both: what the POS sells (name, selling price) and what the shelf holds
 * (unit, pack size, default Supplier, safety stock). Owner only: the database refuses Staff.
 */
import { BAKERY_TIME_ZONE, type Session } from "../db/index.js";

export interface NewProduct {
  name: string;
  unit: "pcs" | "kg" | "l";
  /** How the Supplier sells it: orders are rounded up to whole packs. */
  packSize: number;
  sellingPrice: number;
  supplierId?: number | null;
  /** Kept on the shelf on top of expected sales until the next delivery. */
  safetyStock?: number;
  /** Other names on invoices and POS exports. */
  aliases?: string[];
  category?: string | null;
  /**
   * The day the shelf count starts (YYYY-MM-DD, default today): POS sales from this day on take
   * the product off the shelf; earlier sales are history only.
   */
  stockStartedOn?: string;
}

export interface CatalogProduct {
  productId: number;
  stockItemId: number;
  name: string;
  unit: string;
  packSize: number;
  sellingPrice: number;
  supplier: string | null;
  safetyStock: number;
}

export interface Catalog {
  addProduct(product: NewProduct): Promise<{ productId: number; stockItemId: number }>;
  list(): Promise<CatalogProduct[]>;
}

export function catalogFor(session: Session): Catalog {
  return {
    async addProduct(p) {
      if (!p.name.trim()) throw new Error("A product needs a name");
      if (!(p.packSize > 0)) throw new Error("The pack size must be more than 0");
      if (!(p.sellingPrice >= 0)) throw new Error("The selling price must be 0 or more");
      return session.transaction(async (tx) => {
        const [item] = await tx.query<{ id: number }>(
          `insert into ingredients (name, unit, pack_size, default_supplier_id, buffer_quantity, aliases)
           values ($1, $2, $3, $4, $5, $6) returning id`,
          [p.name.trim(), p.unit, p.packSize, p.supplierId ?? null, p.safetyStock ?? 0, p.aliases ?? []],
        );
        const [product] = await tx.query<{ id: number }>(
          `insert into products (name, category, price, stock_item_id, stock_started_on)
           values ($1, $2, $3, $4, coalesce($5::date, (now() at time zone '${BAKERY_TIME_ZONE}')::date)) returning id`,
          [p.name.trim(), p.category ?? null, p.sellingPrice, item!.id, p.stockStartedOn ?? null],
        );
        return { productId: product!.id, stockItemId: item!.id };
      });
    },

    list: () =>
      session.query<CatalogProduct>(
        `select p.id as "productId", i.id as "stockItemId", p.name, i.unit, i.pack_size as "packSize", p.price as "sellingPrice",
                s.name as supplier, i.buffer_quantity as "safetyStock"
         from products p join ingredients i on i.id = p.stock_item_id left join suppliers s on s.id = i.default_supplier_id
         order by p.name`,
      ),
  };
}
