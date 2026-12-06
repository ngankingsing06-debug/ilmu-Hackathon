/**
 * Load sample data into a database through the real POS import: its products first (the import only
 * counts products the shop has), then each receipt file in turn. Never into a shop's own data: the
 * sample shop goes only into a database with nothing but sample products, the UCI cross-check only
 * into an empty one.
 */
import { OWNER, type Db, type Session } from "../db/index.js";
import { salesFor, type ImportResult } from "../sales/index.js";
import type { SampleShop } from "./index.js";
import type { ConvertedRetail } from "./uci.js";

export type LoadResult = { file: string; result: ImportResult }[];

async function addProducts(owner: Session, products: { name: string; category: string; price: number }[]) {
  await owner.query(
    `insert into products (name, category, price) select * from unnest($1::text[], $2::text[], $3::numeric[]) on conflict (name) do nothing`,
    [products.map((p) => p.name), products.map((p) => p.category), products.map((p) => p.price)],
  );
}

async function importAll(owner: Session, files: { file: string; csv: string }[], format = {}): Promise<LoadResult> {
  const sales = salesFor(owner, { retail: true });
  const results: LoadResult = [];
  for (const { file, csv } of files) results.push({ file, result: await sales.importPosCsv(csv, format) });
  return results;
}

export async function loadSampleShop(db: Db, shop: SampleShop, options: { layout?: "own" | "foreign"; parts?: number } = {}): Promise<LoadResult> {
  const owner = db.as(OWNER);
  const others = await owner.query<{ name: string }>(`select name from products where name not like 'SMP-%' order by name limit 3`);
  if (others.length) {
    throw new Error(`This database already has the shop's own products (${others.map((p) => p.name).join(", ")}…): sample data is never mixed with a shop's own. Load it into an empty database.`);
  }
  await addProducts(owner, shop.products);
  const foreign = options.layout === "foreign";
  const parts = (foreign ? shop.foreignParts : shop.receiptParts).slice(0, options.parts);
  return importAll(owner, parts.map((file) => ({ file, csv: shop.files[file]! })), foreign ? shop.foreignFormat : {});
}

export async function loadOnlineRetail(db: Db, converted: ConvertedRetail): Promise<LoadResult> {
  const owner = db.as(OWNER);
  const [{ n }] = (await owner.query<{ n: number }>(`select count(*)::int as n from products`)) as [{ n: number }];
  if (n > 0) throw new Error("The UCI cross-check loads only into an empty database: it is never mixed with a shop's own data or the sample shop");
  await addProducts(owner, converted.products.map((p) => ({ name: p.name, category: "UCI Online Retail II", price: p.price })));
  return importAll(owner, converted.parts.map((p) => ({ file: p.path, csv: p.csv })));
}
