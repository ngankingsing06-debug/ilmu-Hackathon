/**
 * `npm run forecast -- <command>`: the monthly demand forecast and buy plan (../result/demand-forecast/README.md).
 * The database is the shop's, opened as the app opens it (DATABASE_URL, else PGlite in STOCKVIA_DATA_DIR, default
 * .data/shop), or the PGlite folder given with --data-dir. Stop `npm run dev` first when it uses the same PGlite
 * folder: two processes must not open one PGlite folder at the same time.
 *
 *   export [--out DIR]
 *       Writes the shop's sales, catalogue, Suppliers and costs in the forecast's input layout
 *       (default ../result/demand-forecast/db-export). Then: python ../result/demand-forecast/pipeline.py --data DIR --out OUT
 *   load [--from OUT] [--allow-unknown]
 *       Saves the forecast the pipeline wrote (OUT/db_forecast_lines.csv + OUT/run_log.json; default
 *       ../result/demand-forecast/out-db) as one forecast run. Refused when more than 5% of its products are not
 *       this shop's, unless --allow-unknown.
 *   retire RUN_ID
 *       Takes a forecast run back (a wrong file); the newest run left for each product counts again.
 *   plan YYYY-MM [--csv FILE] [--today YYYY-MM-DD]
 *       Prints what to buy for the month: newest forecast + safety stock - the stock expected on the 1st (on hand
 *       now - forecast sales until then + confirmed purchase orders), in Supplier packs. --today only matters when
 *       no sales were imported.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openDb, OWNER, type Db } from "../src/packages/db/index.js";
import { buyPlan, retireForecastRun, saveForecastRun } from "../src/packages/monthly-forecast/index.js";
import { parseForecastLines } from "../src/packages/monthly-forecast/csv.js";
import { exportForForecast } from "../src/packages/monthly-forecast/export.js";
import { openShopDb } from "../src/packages/screens/shop.js";

const [command, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const round = (x: number) => Math.round(x * 10) / 10;
const RESULT = path.resolve(import.meta.dirname, "..", "..", "result", "demand-forecast");

async function open(): Promise<Db> {
  const dir = flag("data-dir");
  return dir ? openDb({ dataDir: dir }) : openShopDb(process.env);
}

const db = await open();
try {
  if (command === "export") {
    const out = path.resolve(flag("out") ?? path.join(RESULT, "db-export"));
    const x = await exportForForecast(db.as(OWNER));
    mkdirSync(path.join(out, "receipts"), { recursive: true });
    writeFileSync(path.join(out, "receipts", "receipts-db.csv"), x.receipts, "utf8");
    writeFileSync(path.join(out, "catalogue.csv"), x.catalogue, "utf8");
    writeFileSync(path.join(out, "suppliers.csv"), x.suppliers, "utf8");
    writeFileSync(path.join(out, "supplier-costs.csv"), x.costs, "utf8");
    writeFileSync(path.join(out, "export.json"), JSON.stringify({ lastSaleDay: x.lastSaleDay, exportedAt: new Date().toISOString() }, null, 2), "utf8");
    console.log(`exported to ${out}: ${x.receipts.split("\n").length - 2} sale lines up to ${x.lastSaleDay}`);
  } else if (command === "load") {
    const from = path.resolve(flag("from") ?? path.join(RESULT, "out-db"));
    const log = JSON.parse(readFileSync(path.join(from, "run_log.json"), "utf8")) as Record<string, unknown>;
    const lines = parseForecastLines(readFileSync(path.join(from, "db_forecast_lines.csv"), "utf8"));
    const saved = await saveForecastRun(db.as(OWNER), {
      asOf: String(log.as_of), source: "result/demand-forecast/pipeline.py",
      method: { weights: log.final_weights, gbm: log.gbm_best_params, blendGbm: log.blend_beta_gbm, windows: log.festival_window_weeks },
      backtest: { scores: log.backtest_summary, quantileCoverage: log.quantile_coverage_on_test },
      lines,
    }, { allowUnknown: rest.includes("--allow-unknown") });
    console.log(`forecast run ${saved.runId}: ${saved.lines} lines saved; not in this shop: ${saved.unknownProducts.length ? saved.unknownProducts.join(", ") : "none"}`);
  } else if (command === "plan") {
    const month = rest[0];
    if (!month) throw new Error("usage: npm run forecast -- plan YYYY-MM");
    const plan = await buyPlan(db.as(OWNER), month, { today: flag("today") });
    if (!plan.length) console.log(`no forecast saved for ${month}: run export, the pipeline and load first`);
    const bySupplier = new Map<string, typeof plan>();
    for (const l of plan) bySupplier.set(l.supplier ?? "(no Supplier set up)", [...(bySupplier.get(l.supplier ?? "(no Supplier set up)") ?? []), l]);
    const short = plan.filter((l) => l.shortBefore > 0);
    if (short.length) {
      console.log(`Before ${month}-01: ${short.length} items sell ${round(short.reduce((sum, l) => sum + l.shortBefore, 0))} units more than is on hand and ordered.`
        + " Those orders come first, from the daily Buy list; this plan assumes they arrive.");
    }
    for (const [supplier, lines] of bySupplier) {
      const buying = lines.filter((l) => l.packs > 0);
      console.log(`\n${supplier}: ${buying.length} of ${lines.length} items to buy`);
      for (const l of buying) {
        const stock = l.opening === null
          ? "no stock record"
          : `${round(l.opening)} on the 1st (${round(l.onHand!)} on hand - ${round(l.sellsBefore)} selling before + ${round(l.incoming)} ordered)`;
        console.log(`  ${l.product}: ${l.packs} x ${l.packLabel ?? "unit"} (${l.orderUnits}); expect ${round(l.p50)} + safety ${round(l.safetyStock)}, ${stock}`);
      }
      for (const l of lines.filter((x) => x.smallNeed)) {
        console.log(`  ${l.product}: no pack bought, needs ${round(l.buyUnits)} of a ${l.packLabel ?? `pack of ${l.unitsPerPack}`}; buy one only if a customer asks`);
      }
    }
    const file = flag("csv");
    if (file) {
      const cols = Object.keys(plan[0] ?? {});
      writeFileSync(file, [cols.join(","), ...plan.map((l) => cols.map((c) => JSON.stringify((l as unknown as Record<string, unknown>)[c] ?? "")).join(","))].join("\n") + "\n", "utf8");
      console.log(`\nwritten ${file}`);
    }
  } else if (command === "retire") {
    const id = Number(rest[0]);
    if (!Number.isInteger(id) || id <= 0) throw new Error("usage: npm run forecast -- retire RUN_ID");
    const { lines } = await retireForecastRun(db.as(OWNER), id);
    console.log(`forecast run ${id} retired (${lines} lines); the newest run left counts again`);
  } else {
    console.log("usage: npm run forecast -- export [--out DIR] | load [--from DIR] | plan YYYY-MM [--csv FILE] [--today YYYY-MM-DD] | retire RUN_ID  (all take --data-dir DIR)");
    process.exitCode = 1;
  }
} catch (e) {
  // One sentence for the Owner, not a database stack trace.
  console.error(`forecast ${command ?? ""}: ${(e as Error).message.split("\n")[0]}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
