import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../index.js";

async function bakeryWithOneRecipe() {
  const db = await openDb();
  await db.as(OWNER).query(
    `insert into suppliers (name, whatsapp, is_contract, return_window_hours) values ('Kilang Tepung', '60123456789', false, 24)`,
  );
  await db.as(OWNER).query(`insert into ingredients (name, unit, pack_size) values ('Flour', 'kg', 25)`);
  await db.as(OWNER).query(`insert into products (name, price) values ('Kaya roll', 2.80)`);
  await db.as(OWNER).query(
    `insert into recipes (product_id, ingredient_id, quantity_per_unit)
     select p.id, i.id, 0.060 from products p, ingredients i`,
  );
  await db.as(OWNER).query(
    `insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on)
     select s.id, i.id, 3.20, '2026-11-20' from suppliers s, ingredients i`,
  );
  return db;
}

describe("permissions (S3)", () => {
  test("the Owner can read Recipes", async () => {
    const db = await bakeryWithOneRecipe();
    const rows = await db.as(OWNER).query(`select quantity_per_unit from recipes`);
    expect(rows).toHaveLength(1);
  });

  test("Staff reading Recipes gets no rows", async () => {
    const db = await bakeryWithOneRecipe();
    const rows = await db.as(STAFF).query(`select * from recipes`);
    expect(rows).toHaveLength(0);
  });

  test("Staff cannot read Supplier prices", async () => {
    const db = await bakeryWithOneRecipe();
    await expect(db.as(STAFF).query(`select unit_price from supplier_prices`)).rejects.toThrow(/permission denied/);
  });

  test("Staff can still see what they need to receive goods", async () => {
    const db = await bakeryWithOneRecipe();
    const rows = await db.as(STAFF).query<{ name: string }>(`select name from ingredients`);
    expect(rows.map((r) => r.name)).toEqual(["Flour"]);
  });
});
