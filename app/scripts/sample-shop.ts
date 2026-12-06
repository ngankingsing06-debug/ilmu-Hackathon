/**
 * `npm run sample-shop -- <command>`: the sample shop and the UCI cross-check (ticket 17).
 *
 *   generate [--seed N] [--out DIR] [--pricecatcher-lookup lookup_item.csv --pricecatcher-prices pricecatcher_YYYY-MM.csv]
 *       Writes the sample shop's files to DIR (default .data/sample-shop, git-ignored).
 *   load [--seed N] [--data-dir DIR]
 *       Imports the sample shop through the real POS import into its own PGlite database
 *       (default .data/sample-shop-db), never the shop's (.data/shop or STOCKVIA_DATA_DIR).
 *   convert-uci FILE.csv [--out DIR] [--dates dmy|mdy]
 *       Converts UCI Online Retail II (one sheet saved as CSV) into import files in DIR
 *       (default .data/uci-online-retail-ii). Nothing is downloaded.
 *   load-uci [--from DIR] [--data-dir DIR]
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
    const out = flag("out") ?? ".data/sample-shop";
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
  } else if (command === "convert-uci") {
    const file = rest[0]?.startsWith("--") ? undefined : rest[0];
    if (!file) throw new Error("Give the UCI file saved as CSV: npm run sample-shop -- convert-uci online_retail_II.csv");
    const out = flag("out") ?? ".data/uci-online-retail-ii";
    const dates = flag("dates") as "dmy" | "mdy" | undefined;
    const converted = convertOnlineRetail(readFileSync(file, "utf8"), dates ? { dates } : {});
    const files: Record<string, string> = Object.fromEntries(converted.parts.map((p) => [path.basename(p.path), p.csv]));
    files["products.json"] = JSON.stringify(converted.products, null, 1) + "\n";
    files["report.json"] = JSON.stringify(converted.report, null, 1) + "\n";
    writeAll(out, files, "report.json");
    console.log(`${converted.report.receipts} receipts, ${converted.report.lines} lines in ${converted.parts.length} files (${converted.report.from} to ${converted.report.to}); ${converted.report.skipped.length} rows left out (report.json).`);
    console.log(converted.report.attribution);
  } else if (command === "load-uci") {
    const from = flag("from") ?? ".data/uci-online-retail-ii";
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
