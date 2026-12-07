/**
 * The shop's database as the files the Python forecast reads (result/demand-forecast/pipeline.py --data DIR):
 * POS receipts in the sample shop's columns, the catalogue, Suppliers and the newest cost per item. Owner only:
 * it carries prices. Rows that the shop has not set up (no stock item, no Supplier) still come out, with blanks.
 */
import { BAKERY_TIME_ZONE, type Session } from "../db/index.js";

export interface ForecastExport {
  /** receipts/*.csv: receipt_id,sold_at,product,quantity,unit_price,customer_type,refund_of */
  receipts: string;
  catalogue: string;
  suppliers: string;
  costs: string;
  /** YYYY-MM-DD in shop time; null when there are no sales. */
  lastSaleDay: string | null;
}

/** One CSV field: quoted when it holds a comma, a quote or a line break. */
function field(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csv(header: string[], rows: Record<string, unknown>[]): string {
  return [header.join(","), ...rows.map((r) => header.map((h) => field(r[h])).join(","))].join("\n") + "\n";
}

export async function exportForForecast(session: Session): Promise<ForecastExport> {
  return session.transaction(async (tx) => {
    const receipts = await tx.query(
      `select r.pos_receipt_id as receipt_id,
              to_char(r.sold_at at time zone $1, 'YYYY-MM-DD"T"HH24:MI:SS') || '+08:00' as sold_at,
              p.name as product, l.quantity, l.unit_price,
              case when r.trade is not null then 'trade' end as customer_type,
              g.pos_receipt_id as refund_of
       from sales_lines l
       join sales_receipts r on r.id = l.receipt_id
       join products p on p.id = l.product_id
       left join sales_receipts g on g.id = l.refund_of_receipt_id
       order by r.sold_at, r.id, l.id`,
      [BAKERY_TIME_ZONE],
    );
    const [last] = await tx.query<{ day: string | null }>(
      `select to_char(max(sold_at at time zone $1), 'YYYY-MM-DD') as day from sales_receipts`, [BAKERY_TIME_ZONE],
    );
    const catalogue = await tx.query(
      `select coalesce(si.code, 'P' || p.id) as sku_code, p.name as product, p.category, p.price as price_rm,
              s.name as supplier, coalesce(si.units_per_pack, i.pack_size, 1) as pack_units, si.pack_label,
              i.usual_shelf_days as shelf_life_days, 'no' as chilled,
              case when i.unit = 'kg' then 'yes' else 'no' end as sold_by_weight, null as festival_only
       from products p
       left join ingredients i on i.id = p.stock_item_id
       left join suppliers s on s.id = i.default_supplier_id
       left join lateral (
         select x.code, x.units_per_pack, x.pack_label from supplier_items x
         where x.ingredient_id = i.id and x.supplier_id = s.id order by x.id limit 1
       ) si on true
       order by p.id`,
    );
    const suppliers = await tx.query(`select name as supplier, lead_days, order_cycle_days from suppliers order by id`);
    const costs = await tx.query(
      `select distinct on (p.id) to_char(sp.quoted_on, 'YYYY-MM') as month, coalesce(si.code, 'P' || p.id) as sku_code,
              sp.unit_price as unit_cost_rm,
              round(sp.unit_price * coalesce(si.units_per_pack, i.pack_size, 1), 2) as pack_cost_rm
       from products p
       join ingredients i on i.id = p.stock_item_id
       join supplier_prices sp on sp.ingredient_id = i.id
       left join lateral (
         select x.code, x.units_per_pack from supplier_items x
         where x.ingredient_id = i.id and x.supplier_id = sp.supplier_id order by x.id limit 1
       ) si on true
       order by p.id, sp.quoted_on desc, sp.id desc`,
    );
    return {
      receipts: csv(["receipt_id", "sold_at", "product", "quantity", "unit_price", "customer_type", "refund_of"], receipts),
      catalogue: csv(["sku_code", "product", "category", "price_rm", "supplier", "pack_units", "pack_label", "shelf_life_days",
        "chilled", "sold_by_weight", "festival_only"], catalogue),
      suppliers: csv(["supplier", "lead_days", "order_cycle_days"], suppliers),
      costs: csv(["month", "sku_code", "unit_cost_rm", "pack_cost_rm"], costs),
      lastSaleDay: last?.day ?? null,
    };
  });
}
