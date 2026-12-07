// The export the Python forecast reads (result/demand-forecast/pipeline.py --data): the same columns as the
// sample shop's POS files, so the model runs on the shop's database as it runs on the files.
import { expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { exportForForecast } from "../export.js";

async function shopWithSales() {
  const db = await openDb();
  const o = db.as(OWNER);
  const [s] = await o.query<{ id: number }>(
    `insert into suppliers (name, whatsapp, lead_days, order_cycle_days) values ('Kilang Tepung', '60100000101', 2, 7) returning id`,
  );
  const [i] = await o.query<{ id: number }>(
    `insert into ingredients (name, unit, pack_size, default_supplier_id, usual_shelf_days) values ('Cake flour 1 kg', 'pcs', 12, $1, 270) returning id`,
    [s!.id],
  );
  await o.query(`insert into supplier_items (supplier_id, ingredient_id, names, code, units_per_pack, pack_label)
                 values ($1, $2, array['tepung kek'], 'SMP-0001', 12, 'carton 12 × 1 kg')`, [s!.id, i!.id]);
  await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 4.10, '2026-10-02'), ($1, $2, 4.21, '2026-11-20')`, [s!.id, i!.id]);
  const [flour, bag] = await o.query<{ id: number }>(
    `insert into products (name, category, price, stock_item_id, stock_started_on)
     values ('Cake flour 1 kg', 'Flour', 5.4, $1, '2026-11-01'), ('Piping bag, "large"', 'Tools', 12, null, null) returning id`,
    [i!.id],
  );
  const [r1, r2, r3] = await o.query<{ id: number }>(
    `insert into sales_receipts (pos_receipt_id, sold_at, trade) values
       ('R1', '2026-12-01T09:00:00+08:00', null), ('T1', '2026-12-01T10:30:00+08:00', 'lines'), ('R1-RF', '2026-12-02T11:00:00+08:00', null)
     returning id`,
  );
  await o.query(
    `insert into sales_lines (receipt_id, product_id, quantity, unit_price, refund_of_receipt_id) values
       ($1, $4, 2, 5.40, null), ($1, $5, 1, 12, null), ($2, $4, 24, 4.86, null), ($3, $4, -1, 5.40, $1)`,
    [r1!.id, r2!.id, r3!.id, flour!.id, bag!.id],
  );
  return db;
}

test("receipts come out in the POS file's columns, trade and refunds marked, in shop time", async () => {
  const db = await shopWithSales();
  const out = await exportForForecast(db.as(OWNER));
  expect(out.receipts).toBe(
    "receipt_id,sold_at,product,quantity,unit_price,customer_type,refund_of\n" +
      "R1,2026-12-01T09:00:00+08:00,Cake flour 1 kg,2,5.4,,\n" +
      "R1,2026-12-01T09:00:00+08:00,\"Piping bag, \"\"large\"\"\",1,12,,\n" +
      "T1,2026-12-01T10:30:00+08:00,Cake flour 1 kg,24,4.86,trade,\n" +
      "R1-RF,2026-12-02T11:00:00+08:00,Cake flour 1 kg,-1,5.4,,R1\n",
  );
  expect(out.lastSaleDay).toBe("2026-12-02");
});

test("every product is in the catalogue; pack, Supplier and cost only where the shop set them up", async () => {
  const db = await shopWithSales();
  const out = await exportForForecast(db.as(OWNER));
  expect(out.catalogue).toBe(
    "sku_code,product,category,price_rm,supplier,pack_units,pack_label,shelf_life_days,chilled,sold_by_weight,festival_only\n" +
      "SMP-0001,Cake flour 1 kg,Flour,5.4,Kilang Tepung,12,carton 12 × 1 kg,270,no,no,\n" +
      "P2,\"Piping bag, \"\"large\"\"\",Tools,12,,1,,,no,no,\n",
  );
  expect(out.suppliers).toBe("supplier,lead_days,order_cycle_days\nKilang Tepung,2,7\n");
  // The newest price per item: 4.21 a unit, 50.52 a carton of 12.
  expect(out.costs).toBe("month,sku_code,unit_cost_rm,pack_cost_rm\n2026-11,SMP-0001,4.21,50.52\n");
});

test("Staff cannot export: it carries prices", async () => {
  const db = await shopWithSales();
  await expect(exportForForecast(db.as(STAFF))).rejects.toThrow(/permission denied/);
});
