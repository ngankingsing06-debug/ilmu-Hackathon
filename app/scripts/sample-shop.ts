/**
 * `npm run sample-shop -- <command>`: the sample shop and the UCI cross-check (ticket 17).
 *
 *   generate [--seed N] [--out DIR] [--pricecatcher-lookup lookup_item.csv --pricecatcher-prices pricecatcher_YYYY-MM.csv]
 *       Writes the sample shop's files to DIR (default ../data/sample-shop, the repository's data folder, git-ignored).
 *   load [--seed N] [--data-dir DIR]
 *       Imports the sample shop through the real POS import into its own PGlite database
 *       (default .data/sample-shop-db), never the shop's (.data/shop or STOCKVIA_DATA_DIR).
 *   load-judges
 *       The judges' copy (deploy-checklist §2): loads the whole sample shop into the SHOP's database from the
 *       environment, as the app opens it (DATABASE_URL, else PGlite in STOCKVIA_DATA_DIR, default .data/shop), through
 *       the Owner's own setup steps: Suppliers and items sheets, opening count, every POS receipt, the six Supplier
 *       chats, selling prices. Run `npm run migrate` first. Refuses a database with the shop's own products. Use it
 *       only for the judges' project (with STOCKVIA_SAMPLE_ORDERS=1), never the real shop.
 *   setup-rest [--data-dir DIR]
 *       Sets up the rest of the sample shop's bought products (setup/items-rest.csv: Supplier, pack, opening count on
 *       2026-12-05) through the Owner's own items and stock sheets, and their Suppliers' price-list cost (supplier-costs.csv)
 *       for items with no price yet, in a database that already has the sample shop
 *       (load-judges). The judges' copy keeps only the chat-quoted items; this gives a whole monthly buy plan
 *       (npm run forecast -- plan). Uses the shop's database from the environment, or the PGlite folder given.
 *   convert-uci FILE.csv [--out DIR] [--dates dmy|mdy]
 *       Converts UCI Online Retail II (one sheet saved as CSV) into import files in DIR
 *       (default ../data/uci-import). Nothing is downloaded: data/README.md says where the file comes from.
 *   load-uci [--from DIR] [--data-dir DIR]
 *       Reads the converted files (default ../data/uci-import).
 *       Imports those files into an empty PGlite database (default .data/uci-db).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openDb } from "../src/packages/db/index.js";
import { DEFAULT_SEED, generateSampleShop, SAMPLE_LABEL } from "../src/packages/sample-shop/index.js";
import { loadOnlineRetail, loadSampleShop, type LoadResult } from "../src/packages/sample-shop/load.js";
import { convertOnlineRetail, type ConvertedRetail } from "../src/packages/sample-shop/uci.js";

const [command, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const seed = Number(flag("seed") ?? DEFAULT_SEED);
/** Downloaded and generated datasets live in the repository's data folder (data/README.md); databases stay in .data. */
const DATA = path.resolve(import.meta.dirname, "..", "..", "data");

/** Write files under `dir`, after removing what an earlier run of the same command left there. */
function writeAll(dir: string, files: Record<string, string>, marker: string) {
  if (existsSync(dir)) {
    const ours = existsSync(path.join(dir, marker));
    if (!ours && readdirSync(dir).length) throw new Error(`${dir} is not empty and was not written by this script: choose another --out`);
    rmSync(dir, { recursive: true, force: true });
  }
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(dir, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text, "utf8");
  }
}

function summary(results: LoadResult) {
  for (const { file, result } of results) {
    console.log(`${file}: ${result.receipts} receipts, ${result.lines} lines imported; ${result.skipped.length} lines skipped; unknown products: ${result.unknownProducts.length}`);
  }
}

function refuseShopDir(dir: string) {
  const shop = path.resolve(process.env.STOCKVIA_DATA_DIR?.trim() || ".data/shop");
  if (path.resolve(dir) === shop) throw new Error(`${dir} is the shop's own database: sample data is never loaded there`);
}

const sample = (options: { seed: number; lookup?: string; prices?: string }) =>
  generateSampleShop({
    seed: options.seed,
    ...(options.lookup && options.prices
      ? { priceCatcher: { lookupItemCsv: readFileSync(options.lookup, "utf8"), pricesCsv: readFileSync(options.prices, "utf8"), pricesFileName: path.basename(options.prices) } }
      : {}),
  });

async function main() {
  if (command === "generate") {
    const out = flag("out") ?? path.join(DATA, "sample-shop");
    const lookup = flag("pricecatcher-lookup"), prices = flag("pricecatcher-prices");
    if (Boolean(lookup) !== Boolean(prices)) throw new Error("PriceCatcher needs both --pricecatcher-lookup and --pricecatcher-prices");
    const shop = sample({ seed, lookup, prices });
    writeAll(out, shop.files, "manifest.json");
    const m = shop.manifest as { counts: Record<string, number>; prices: { source: string }; knownSkipsToday: { count: number } };
    console.log(`${SAMPLE_LABEL}\nWrote ${Object.keys(shop.files).length} files to ${out} (seed ${seed}).`);
    console.log(`${m.counts.skus} SKUs, ${m.counts.suppliers} Suppliers, ${m.counts.receipts} receipts, ${m.counts.receiptLines} lines, ${m.counts.quotes} quotes.`);
    console.log(`Prices: ${m.prices.source}`);
    console.log(`Lines the import skips: ${m.knownSkipsToday.count} (known-skips.csv).`);
  } else if (command === "load") {
    const dir = flag("data-dir") ?? ".data/sample-shop-db";
    refuseShopDir(dir);
    const db = await openDb({ dataDir: dir });
    try {
      summary(await loadSampleShop(db, sample({ seed })));
    } finally {
      await db.close();
    }
  } else if (command === "load-judges") {
    const { openShopDb, openShopStore } = await import("../src/packages/screens/shop.js");
    const { loadSampleShopForJudges } = await import("../src/packages/screens/shop-story.js");
    const db = await openShopDb(process.env);
    const store = await openShopStore({ db, env: process.env });
    try {
      const r = await loadSampleShopForJudges(store, db, { receipts: "all", storefront: true });
      console.log(`${SAMPLE_LABEL}\nLoaded into the shop's database: ${r.suppliers} Suppliers, ${r.chats} chats, ${r.receipts} receipts (${r.lines} lines), ${r.kits} recipe kits and ${r.sets} set${r.sets === 1 ? "" : "s"} of 2 published.`);
    } finally {
      await store.close();
    }
  } else if (command === "setup-rest") {
    const { OWNER } = await import("../src/packages/db/index.js");
    const { setupFor, parseItemsSheet, parseSheet, parseStockSheet } = await import("../src/packages/setup/index.js");
    const { openShopDb } = await import("../src/packages/screens/shop.js");
    const dir = flag("data-dir");
    // A mistyped folder would otherwise become a new empty database before the check below refuses it.
    if (dir && !existsSync(dir)) throw new Error(`${dir} does not exist: give the PGlite folder that has the sample shop`);
    const db = dir ? await openDb({ dataDir: dir }) : await openShopDb(process.env);
    try {
      const o = db.as(OWNER);
      const [row] = await o.query<{ n: number }>(`select count(*)::int as n from products where name like 'SMP-%'`);
      if (!row?.n) throw new Error("This database has no sample shop: run load-judges first");
      const shop = sample({ seed: DEFAULT_SEED });
      const setup = setupFor(o);
      const items = await setup.items(parseItemsSheet(shop.files["setup/items-rest.csv"]!), { stockStartedOn: "2026-12-05" });
      const counted = new Set((await o.query<{ name: string }>(
        `select p.name from products p join stock_movements m on m.ingredient_id = p.stock_item_id and m.note = 'opening count'`)).map((r) => r.name));
      const rows = parseStockSheet(shop.files["setup/opening-stock-rest.csv"]!).filter((r) => !counted.has(r.product));
      const stock = await setup.openingStock(rows, { day: "2026-12-05" });
      // Their Suppliers' price list (the sample's supplier-costs.csv, newest month up to the count day), for items
      // with no price yet: the chats only quote the 23 managed items. Marked by its date, the 1st of that month.
      const newest = new Map<string, { month: string; supplier: string; unit: number }>();
      for (const r of parseSheet(shop.files["supplier-costs.csv"]!).rows) {
        const month = r.month!, product = r.product!;
        if (month > "2026-12" || (newest.get(product)?.month ?? "") > month) continue;
        newest.set(product, { month, supplier: r.supplier!, unit: Number(r.unit_cost_rm) });
      }
      const priced = await o.query(
        `insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on)
         select s.id, p.stock_item_id, x.unit, (x.month || '-01')::date
         from unnest($1::text[], $2::text[], $3::numeric[], $4::text[]) x(product, supplier, unit, month)
         join products p on p.name = x.product and p.stock_item_id is not null
         join suppliers s on s.name = x.supplier
         where not exists (select 1 from supplier_prices sp where sp.ingredient_id = p.stock_item_id)
         returning id`,
        [[...newest.keys()], [...newest.values()].map((v) => v.supplier), [...newest.values()].map((v) => v.unit), [...newest.values()].map((v) => v.month)],
      );
      console.log(`${SAMPLE_LABEL}\nSet up ${items.linked} new products (${items.supplierItems} Supplier lines written or refreshed); opening count for ${stock.items}; price-list cost for ${priced.length}.`);
    } finally {
      await db.close();
    }
  } else if (command === "convert-uci") {
    const file = rest[0]?.startsWith("--") ? undefined : rest[0];
    if (!file) throw new Error("Give the UCI file saved as CSV: npm run sample-shop -- convert-uci online_retail_II.csv");
    const out = flag("out") ?? path.join(DATA, "uci-import");
    const dates = flag("dates") as "dmy" | "mdy" | undefined;
    const converted = convertOnlineRetail(readFileSync(file, "utf8"), dates ? { dates } : {});
    const files: Record<string, string> = Object.fromEntries(converted.parts.map((p) => [path.basename(p.path), p.csv]));
    files["products.json"] = JSON.stringify(converted.products, null, 1) + "\n";
    files["report.json"] = JSON.stringify(converted.report, null, 1) + "\n";
    writeAll(out, files, "report.json");
    console.log(`${converted.report.receipts} receipts, ${converted.report.lines} lines in ${converted.parts.length} files (${converted.report.from} to ${converted.report.to}); ${converted.report.skipped.length} rows left out (report.json).`);
    console.log(converted.report.attribution);
  } else if (command === "load-uci") {
    const from = flag("from") ?? path.join(DATA, "uci-import");
    const dir = flag("data-dir") ?? ".data/uci-db";
    refuseShopDir(dir);
    const parts = readdirSync(from).filter((f) => f.endsWith(".csv")).sort().map((f) => ({ path: f, csv: readFileSync(path.join(from, f), "utf8") }));
    const converted: ConvertedRetail = { parts, products: JSON.parse(readFileSync(path.join(from, "products.json"), "utf8")), report: JSON.parse(readFileSync(path.join(from, "report.json"), "utf8")) };
    const db = await openDb({ dataDir: dir });
    try {
      summary(await loadOnlineRetail(db, converted));
    } finally {
      await db.close();
    }
  } else {
    console.log("Commands: generate, load, convert-uci, load-uci (see scripts/sample-shop.ts)");
    process.exit(command ? 1 : 0);
  }
}

main().catch((error) => {
  console.error((error as Error).message);
  process.exit(1);
});
