/**
 * Setting the shop up from its own files (ticket real-shop/09, spec "Setup day", grilling-log Q53): the
 * Suppliers sheet, the managed items with each Supplier's packs, names and codes (`supplier_items`), the
 * opening stock, and the setup check (board 4, screen 20: what the POS export allows). The POS history itself
 * goes through the POS import (`sales`), the Supplier chats through `chat.ts`. Owner only.
 *
 * Each step is a small call the Owner's wizard (ticket 18) can drive: read a sheet, see what it would do,
 * then do it.
 *
 * Sheets (CSV, header row; `|` separates several names):
 * - Suppliers: `supplier, whatsapp, lead_days, order_cycle_days[, delivers][, telegram]`
 * - Items: `product, unit, pack_size, supplier, supplier_names, supplier_code, units_per_pack, pack_label,
 *   contract, needs_expiry, shelf_days, safety_stock` (one row per item and Supplier; the first row of an
 *   item makes that Supplier its default)
 * - Opening stock: `product, quantity[, expiry]`
 */
import { BAKERY_TIME_ZONE, type Session } from "../db/index.js";
import { salesFor, type ImportResult, type PosFormat } from "../sales/index.js";
import { refuseMixing } from "../sample-data/index.js";
import { parseSheet } from "./lib/sheet.js";

export interface SupplierRow {
  name: string;
  whatsapp: string;
  /** Their Telegram username without "@"; null or absent: none given (one already on record is kept). */
  telegram?: string | null;
  leadDays: number;
  orderCycleDays: number;
  delivers?: boolean;
}

export interface ItemRow {
  product: string;
  unit: "kg" | "l" | "pcs";
  /** The shop's own pack (used when no Supplier pack applies). */
  packSize: number;
  supplier: string;
  /** The Supplier's own words for the item (the chat reader matches these). */
  supplierNames: string[];
  supplierCode: string | null;
  unitsPerPack: number;
  packLabel: string | null;
  contract: boolean;
  needsExpiry: boolean;
  shelfDays: number | null;
  safetyStock: number;
}

export interface StockRow {
  product: string;
  quantity: number;
  expiry: string | null;
}

export interface SetupCheck {
  /** One row per receipt line (receipt numbers repeat or every row has one): basket mining can work. */
  receiptLines: boolean;
  /** Some quantities are decimals (sold by weight). */
  decimals: boolean;
  /** Refund or void lines are in the export. */
  refunds: boolean;
  /** A column marks trade customers; otherwise the more-than-15-lines rule decides. */
  tradeColumn: boolean;
  /** A column with a member number or customer id. */
  memberNumber: boolean;
  /** A note or remark column (online orders can be found by it). */
  noteField: boolean;
  /** A stock count column, or an opening stock sheet given. */
  stockCounts: "column" | "snapshot" | null;
  productsInPos: number;
  managed: number;
  weeksOfHistory: number;
  covers: { from: string; to: string } | null;
  /** The import's own preview of this file: what it would write and skip. */
  preview: ImportResult;
}

export interface Setup {
  suppliers(rows: SupplierRow[]): Promise<{ added: number; updated: number }>;
  /** Managed items: a stock item per product (linked from `stockStartedOn`), each Supplier's pack and names. */
  items(rows: ItemRow[], options: { stockStartedOn: string }): Promise<{ linked: number; supplierItems: number }>;
  /** The opening count, posted on `day` (with its expiry date when given). Refused for an item already counted. */
  openingStock(rows: StockRow[], options: { day: string }): Promise<{ items: number }>;
  /** What the POS export allows (screen 20), from the file itself and a dry run of the import. Writes nothing. */
  check(csv: string, options?: { format?: PosFormat; stockSheet?: boolean }): Promise<SetupCheck>;
}

export { parseItemsSheet, parseStockSheet, parseSuppliersSheet } from "./lib/sheet.js";
export { parseSheet };

const day = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

export function setupFor(session: Session): Setup {
  if (session.actor.role !== "owner") {
    const refuse = async () => {
      throw new Error("Only the Owner sets the shop up");
    };
    return { suppliers: refuse, items: refuse, openingStock: refuse, check: refuse };
  }
  return {
    async suppliers(rows) {
      return session.transaction(async (tx) => {
        await refuseMixing(tx, rows.map((r) => r.name));
        let added = 0, updated = 0;
        for (const r of rows) {
          const [row] = await tx.query<{ inserted: boolean }>(
            `insert into suppliers (name, whatsapp, lead_days, order_cycle_days, delivers, telegram) values ($1, $2, $3, $4, $5, $6)
             on conflict (name) do update set whatsapp = excluded.whatsapp, lead_days = excluded.lead_days,
               order_cycle_days = excluded.order_cycle_days, delivers = excluded.delivers,
               telegram = coalesce(excluded.telegram, suppliers.telegram)
             returning (xmax = 0) as inserted`,
            [r.name.trim(), r.whatsapp, r.leadDays, r.orderCycleDays, r.delivers ?? true, r.telegram ?? null],
          );
          if (row!.inserted) added++;
          else updated++;
        }
        return { added, updated };
      });
    },

    async items(rows, { stockStartedOn }) {
      if (!day(stockStartedOn)) throw new Error("The day stock counting starts must be a date like 2026-12-07");
      return session.transaction(async (tx) => {
        await refuseMixing(tx, rows.flatMap((r) => [r.product, r.supplier]));
        const suppliers = new Map((await tx.query<{ id: number; name: string }>(`select id, name from suppliers`)).map((s) => [s.name, Number(s.id)]));
        const linkedIds = new Set<number>();
        let supplierItems = 0;
        for (const r of rows) {
          const supplierId = suppliers.get(r.supplier.trim());
          if (supplierId === undefined) throw new Error(`${r.product}: the Supplier "${r.supplier}" is not on the Suppliers sheet`);
          // The product the POS sells (added by an import, or new here) and the stock item that holds it.
          const [product] = await tx.query<{ id: number; itemId: number | null; price: number }>(
            `insert into products (name, price) values ($1, 0) on conflict (name) do update set name = excluded.name
             returning id, stock_item_id as "itemId", price`, [r.product.trim()],
          );
          let itemId = product!.itemId === null ? null : Number(product!.itemId);
          if (itemId === null) {
            const [item] = await tx.query<{ id: number }>(
              `insert into ingredients (name, unit, pack_size, default_supplier_id, buffer_quantity, needs_expiry, usual_shelf_days)
               values ($1, $2, $3, $4, $5, $6, $7)
               on conflict (name) do update set unit = excluded.unit returning id`,
              [r.product.trim(), r.unit, r.packSize, supplierId, r.safetyStock, r.needsExpiry, r.shelfDays],
            );
            itemId = Number(item!.id);
            await tx.query(`update products set stock_item_id = $2, stock_started_on = $3 where id = $1`, [product!.id, itemId, stockStartedOn]);
            linkedIds.add(itemId);
          }
          await tx.query(
            `insert into supplier_items (supplier_id, ingredient_id, names, code, units_per_pack, pack_label, contract)
             values ($1, $2, $3, $4, $5, $6, $7)
             on conflict (supplier_id, ingredient_id, units_per_pack) do update set names = excluded.names, code = excluded.code,
               pack_label = excluded.pack_label, contract = excluded.contract`,
            [supplierId, itemId, r.supplierNames.length ? r.supplierNames : [r.product], r.supplierCode, r.unitsPerPack, r.packLabel, r.contract],
          );
          supplierItems++;
        }
        return { linked: linkedIds.size, supplierItems };
      });
    },

    async openingStock(rows, { day: on }) {
      if (!day(on)) throw new Error("The count day must be a date like 2026-12-07");
      return session.transaction(async (tx) => {
        await refuseMixing(tx, rows.map((r) => r.product));
        let items = 0;
        for (const r of rows) {
          const [p] = await tx.query<{ itemId: number | null }>(`select stock_item_id as "itemId" from products where name = $1`, [r.product.trim()]);
          if (!p || p.itemId === null) throw new Error(`${r.product}: not a managed item (set its Supplier and pack first)`);
          const [counted] = await tx.query(`select 1 from stock_movements where ingredient_id = $1 and note = 'opening count'`, [p.itemId]);
          if (counted) throw new Error(`${r.product}: the opening count is already in`);
          if (!(r.quantity >= 0)) throw new Error(`${r.product}: the count must be 0 or more`);
          if (r.quantity === 0) continue;
          // The count opens the shelf at the start of its day (Malaysia), before that day's sales.
          const at = `${on}T00:00:00+08:00`;
          if (r.expiry) {
            if (!day(r.expiry)) throw new Error(`${r.product}: the expiry must be a date like 2027-01-31`);
            await tx.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, expiry_date, note) values ($1, $2, 'received', $3, $4, 'opening count')`, [p.itemId, r.quantity, at, r.expiry]);
          } else {
            await tx.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, note) values ($1, $2, 'adjustment', $3, 'opening count')`, [p.itemId, r.quantity, at]);
          }
          await tx.query(`update products set stock_started_on = least(stock_started_on, $2::date) where stock_item_id = $1`, [p.itemId, on]);
          items++;
        }
        return { items };
      });
    },

    async check(csv, options = {}) {
      const sheet = parseSheet(csv);
      const header = sheet.header;
      const has = (pattern: RegExp) => header.some((h) => pattern.test(h));
      const preview = await salesFor(session, { retail: true }).importPosCsv(csv, options.format, { dryRun: true });
      const idColumn = (options.format?.columns?.receipt_id ?? "receipt_id").toLowerCase();
      const ids = sheet.rows.map((r) => r[idColumn] ?? "").filter(Boolean);
      const [{ products, managed }] = (await session.query<{ products: number; managed: number }>(
        `select count(*)::int as products, count(stock_item_id)::int as managed from products`,
      )) as [{ products: number; managed: number }];
      const covers = preview.covers;
      const quantityColumn = (options.format?.columns?.quantity ?? "quantity").toLowerCase();
      const quantities = sheet.rows.map((r) => r[quantityColumn] ?? "");
      return {
        receiptLines: ids.length > 0 && new Set(ids).size < ids.length,
        decimals: quantities.some((q) => /^-?\d+\.\d*[1-9]\d*$/.test(q.trim())),
        refunds: preview.refunds > 0 || preview.voids > 0,
        tradeColumn: has(/^(customer_type|customer type|customer group|trade)$/),
        memberNumber: has(/member|customer[ _]?(id|no|number)|loyalty/),
        noteField: has(/note|remark|comment/),
        stockCounts: has(/^(stock|on[ _]?hand|in[ _]stock|qty[ _]on[ _]hand)$/) ? "column" : options.stockSheet ? "snapshot" : null,
        // The products the shop will have once this file is in: those it has now, plus the new ones.
        productsInPos: products + preview.newProducts.length,
        managed,
        weeksOfHistory: covers ? Math.floor((Date.parse(covers.to) - Date.parse(covers.from)) / (7 * 86_400_000)) + 1 : 0,
        covers,
        preview,
      };
    },
  };
}

/** Today in Malaysia, for callers without a clock of their own. */
export const shopToday = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: BAKERY_TIME_ZONE }).format(at);
