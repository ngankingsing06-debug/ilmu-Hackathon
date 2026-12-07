/**
 * The sample shop: a generated, labelled baking-supplies shop with known answers (ticket 17;
 * plan in result/research/2026-12-05-datasets.md). `generateSampleShop({ seed })` returns every file
 * as text (same seed → byte-identical files); `scripts/sample-shop.ts` writes them to a git-ignored
 * folder. Everything here is "Starter data": all names start "SMP-", all brands are invented. The
 * shop's own data replaces it; it is never mixed in (see load.ts).
 */
import type { PosFormat } from "../sales/index.js";
import { buildCatalogue, SUPPLIERS, type Sku } from "./lib/catalogue.js";
import { buildChats } from "./lib/chats.js";
import { csvFile, csvLine, splitBySize } from "./lib/csv.js";
import { CLOSED, COSTS, INTERMITTENT, PAIRS, PERIOD, RATES, STOCK_OUTS, TRUE_ZERO, WINDOWS } from "./lib/model.js";
import { calibrateFromPriceCatcher, fallbackCalibration } from "./lib/pricecatcher.js";
import { costOn, monthIndex, monthOf } from "./lib/prices.js";
import { generateReceipts, type Receipt } from "./lib/receipts.js";
import { buildTruth, type TruthItem } from "./lib/truth.js";

export { GROUND_TRUTH_CHECKS } from "./lib/truth.js";
export { sampleCatalogDetails, splitSampleName } from "./lib/catalogue.js";
export type { CheckId, Ticket, TruthItem } from "./lib/truth.js";
export type { QuoteTruth } from "./lib/chats.js";

export const DEFAULT_SEED = 20261205;
export const SAMPLE_LABEL = "Sample data: a generated baking-supplies shop, not a real one";
/** The app's POS upload limit is 4 MB; each receipt file stays under it. */
export const MAX_FILE_BYTES = 4_000_000;
export const GENERATOR_VERSION = 1;

export interface SampleShopOptions {
  seed?: number;
  /** Optional PriceCatcher files the user downloaded from data.gov.my (nothing is downloaded here). */
  priceCatcher?: { lookupItemCsv: string; pricesCsv: string; pricesFileName: string };
  maxFileBytes?: number;
}

export interface KnownSkip {
  file: string;
  line: number;
  receipt: string;
  product: string;
  quantity: string;
  /** Why today's import skips it: the line itself, or held back with a skipped line of its receipt. */
  reason: "decimal" | "refund" | "void" | "held-with-receipt";
}

export interface SampleShop {
  /** Relative path → file text. */
  files: Record<string, string>;
  /** Receipt files in this module's import columns, in import order. */
  receiptParts: string[];
  /** The same receipts in a "foreign POS" layout (number on the first row only, dd/mm/yyyy, line totals). */
  foreignParts: string[];
  foreignFormat: PosFormat;
  /** What the shop's catalogue needs for the import to know every product. */
  products: { name: string; category: string; price: number }[];
  knownSkips: KnownSkip[];
  manifest: Record<string, unknown>;
  groundTruth: { label: string; seed: number; items: TruthItem[] };
}

const HEADER = ["receipt_id", "sold_at", "product", "quantity", "unit_price", "customer_type", "refund_of"];
const FOREIGN_HEADER = ["Receipt No", "Date", "Item", "Qty", "Amount"];
export const FOREIGN_FORMAT: PosFormat = {
  columns: { receipt_id: "Receipt No", sold_at: "Date", product: "Item", quantity: "Qty", line_total: "Amount" },
  dates: "dmy",
};

const two = (n: number) => String(n).padStart(2, "0");
const clock = (second: number) => `${two(Math.floor(second / 3600))}:${two(Math.floor(second / 60) % 60)}:${two(second % 60)}`;
const qty = (n: number) => String(Math.round(n * 1000) / 1000);
const ringgit = (n: number) => {
  const [whole, sen] = Math.abs(n).toFixed(2).split(".");
  return `${n < 0 ? "-" : ""}RM${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${sen}`;
};

export function generateSampleShop(options: SampleShopOptions = {}): SampleShop {
  const seed = options.seed ?? DEFAULT_SEED;
  const maxBytes = options.maxFileBytes ?? MAX_FILE_BYTES;
  const calibration = options.priceCatcher ? calibrateFromPriceCatcher(options.priceCatcher) : fallbackCalibration();
  const catalogue = buildCatalogue(calibration.anchors);
  const generated = generateReceipts(seed, catalogue);
  const { files: chatFiles, quotes, names: supplierNames } = buildChats(catalogue);
  const files: Record<string, string> = {};

  // Receipts, in this module's columns, split at month boundaries under the upload limit.
  const rows: { text: string; boundary: boolean; receipt: Receipt; lineIndex: number }[] = [];
  let lastMonth = "";
  for (const r of generated.receipts) {
    const boundary = r.date.slice(0, 7) !== lastMonth;
    lastMonth = r.date.slice(0, 7);
    r.lines.forEach((l, i) => {
      rows.push({
        text: csvLine([r.id, `${r.date}T${clock(r.second)}+08:00`, l.sku.name, qty(l.quantity), l.unitPrice.toFixed(2), r.tradeFlag ? "trade" : "", r.refundOf ?? ""]),
        boundary: boundary && i === 0,
        receipt: r,
        lineIndex: i,
      });
    });
  }
  const receiptParts: string[] = [];
  const knownSkips: KnownSkip[] = [];
  const partInfo: { path: string; from: string; to: string; lines: number; receipts: number; bytes: number }[] = [];
  for (const part of splitBySize(csvLine(HEADER), rows, maxBytes)) {
    const partRows = rows.slice(part.first, part.first + part.lines.length);
    const from = partRows[0]!.receipt.date, to = partRows[partRows.length - 1]!.receipt.date;
    const path = `receipts/receipts-${from}_to_${to}.csv`;
    files[path] = [csvLine(HEADER), ...part.lines].join("\n") + "\n";
    receiptParts.push(path);
    partInfo.push({ path, from, to, lines: partRows.length, receipts: new Set(partRows.map((x) => x.receipt.id)).size, bytes: Buffer.byteLength(files[path]!, "utf8") });
  }

  // The same receipts as a "foreign" POS writes them: number and time on the first row only.
  const foreignRows: { text: string; boundary: boolean }[] = [];
  lastMonth = "";
  for (const r of generated.receipts) {
    r.lines.forEach((l, i) => {
      const month = r.date.slice(0, 7);
      const first = i === 0;
      foreignRows.push({
        text: csvLine([
          first ? r.id : "",
          first ? `${r.date.slice(8, 10)}/${r.date.slice(5, 7)}/${r.date.slice(0, 4)} ${clock(r.second).slice(0, 5)}` : "",
          l.sku.name, qty(l.quantity), ringgit(Math.round(l.quantity * l.unitPrice * 100) / 100),
        ]),
        boundary: first && month !== lastMonth,
      });
      if (first) lastMonth = month;
    });
  }
  const foreignParts: string[] = [];
  splitBySize(csvLine(FOREIGN_HEADER), foreignRows, maxBytes).forEach((part, i) => {
    const path = `receipts-foreign-layout/export-part-${i + 1}.csv`;
    files[path] = [csvLine(FOREIGN_HEADER), ...part.lines].join("\n") + "\n";
    foreignParts.push(path);
  });

  files["known-skips.csv"] = csvFile(["file", "line", "receipt_id", "product", "quantity", "reason"], knownSkips.map((k) => [k.file, k.line, k.receipt, k.product, k.quantity, k.reason]));

  files["catalogue.csv"] = csvFile(
    ["sku_code", "product", "category", "variant", "brand", "size", "size_inch", "unit", "sold_by_weight", "price_rm", "cost_rm", "supplier", "pack_units", "pack_label", "shelf_life_days", "chilled", "festival_only", "price_source"],
    catalogue.map((s) => [s.code, s.name, s.category, s.variant, s.brand, s.size, s.sizeInch ?? "", s.unit, s.byWeight ? "yes" : "no", s.price.toFixed(2), s.cost.toFixed(2), SUPPLIERS.find((x) => x.code === s.supplier)!.name, s.pack.units, s.pack.label, s.shelfLifeDays ?? "", s.chilled ? "yes" : "no", s.festivalOnly ?? "", s.priceSource]),
  );
  files["suppliers.csv"] = csvFile(
    ["supplier", "code", "kind", "contact", "whatsapp", "language", "lead_days", "festival_lead_days", "order_cycle", "minimum_order_rm", "free_delivery_above_rm", "delivery_fee_rm", "chat_export"],
    SUPPLIERS.map((s) => [s.name, s.code, s.kind, s.contact, s.whatsapp, s.language, s.leadDays, s.festivalLeadDays ?? "", s.orderCycle, s.minimumOrder, s.freeDeliveryAbove, s.deliveryFee, s.chat]),
  );
  const months = Array.from({ length: monthIndex(PERIOD.to) + 1 }, (_, i) => monthOf(i));
  files["supplier-costs.csv"] = csvFile(
    ["month", "supplier", "sku_code", "product", "pack_label", "pack_units", "unit_cost_rm", "pack_cost_rm"],
    months.flatMap((m) => catalogue.filter((s) => s.role !== "bundle").map((s) => {
      const unit = costOn(s, m);
      return [m, SUPPLIERS.find((x) => x.code === s.supplier)!.name, s.code, s.name, s.pack.label, s.pack.units, unit.toFixed(2), (unit * s.pack.units).toFixed(2)];
    })),
  );
  for (const chat of chatFiles) files[chat.path] = chat.text;

  // The setup sheets (ticket 09, app/src/packages/setup): Suppliers with numeric order cycles, the managed
  // items (those the chats quote) with each Supplier's pack and own names, and an opening count the day
  // after the history ends.
  const cycleDays = (text: string) => /twice a week/.test(text) ? 3 : /two weeks/.test(text) ? 14 : /monthly/.test(text) ? 30 : 7;
  files["setup/suppliers.csv"] = csvFile(
    ["supplier", "whatsapp", "lead_days", "order_cycle_days", "delivers"],
    SUPPLIERS.map((s) => [s.name, s.whatsapp, s.leadDays, cycleDays(s.orderCycle), "yes"]),
  );
  const managed = catalogue.filter((s) => supplierNames.has(s.code));
  const food = (s: Sku) => !/^(Tools|Tins and trays|Boards and boxes|Festive packaging|Moulds)/.test(s.category);
  files["setup/items.csv"] = csvFile(
    ["product", "unit", "pack_size", "supplier", "supplier_names", "supplier_code", "units_per_pack", "pack_label", "contract", "needs_expiry", "shelf_days", "safety_stock"],
    managed.map((s) => [s.name, s.unit, s.pack.units, SUPPLIERS.find((x) => x.code === s.supplier)!.name, supplierNames.get(s.code)!.join("|"), s.code, s.pack.units, s.pack.label, "no", food(s) ? "yes" : "no", s.shelfLifeDays ?? "", 0]),
  );
  const countDay = "2026-12-05";
  const expiryAfter = (days: number) => new Date(Date.parse(`${countDay}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  files["setup/opening-stock.csv"] = csvFile(
    ["product", "quantity", "expiry"],
    managed.map((s) => [s.name, s.pack.units * 2, food(s) && s.shelfLifeDays ? expiryAfter(Math.round(s.shelfLifeDays / 2)) : ""]),
  );
  // The rest of what the shop buys (every product but the bundles made in the shop), on the same sheets: a shop
  // that sets all of them up gets a whole monthly buy plan (result/demand-forecast/README.md §9). Separate files,
  // so the judges' copy and its story keep the chat-quoted items only; `npm run sample-shop -- setup-rest` adds them.
  const rest = catalogue.filter((s) => s.role !== "bundle" && !supplierNames.has(s.code));
  files["setup/items-rest.csv"] = csvFile(
    ["product", "unit", "pack_size", "supplier", "supplier_names", "supplier_code", "units_per_pack", "pack_label", "contract", "needs_expiry", "shelf_days", "safety_stock"],
    rest.map((s) => [s.name, s.unit, s.pack.units, SUPPLIERS.find((x) => x.code === s.supplier)!.name, s.name, s.code, s.pack.units, s.pack.label, "no", food(s) ? "yes" : "no", s.shelfLifeDays ?? "", 0]),
  );
  files["setup/opening-stock-rest.csv"] = csvFile(
    ["product", "quantity", "expiry"],
    rest.map((s) => [s.name, s.pack.units * 2, food(s) && s.shelfLifeDays ? expiryAfter(Math.round(s.shelfLifeDays / 2)) : ""]),
  );

  const truthItems = buildTruth({ seed, catalogue, generated, quotes, festivals: generated.festivals });
  const groundTruth = { label: SAMPLE_LABEL, seed, items: truthItems, quotes, festivals: generated.festivals };
  files["ground-truth.json"] = JSON.stringify(groundTruth, null, 1) + "\n";

  const receipts = generated.receipts;
  const manifest = {
    label: SAMPLE_LABEL,
    generator: { module: "app/src/packages/sample-shop", version: GENERATOR_VERSION, plan: "result/research/2026-12-05-datasets.md", ticket: "app/.scratch/real-shop/issues/17-sample-shop-dataset.md" },
    seed,
    period: PERIOD,
    counts: {
      skus: catalogue.length,
      suppliers: SUPPLIERS.length,
      receipts: receipts.length,
      receiptLines: rows.length,
      homeBakerReceipts: receipts.filter((r) => r.type === "home").length,
      walkInReceipts: receipts.filter((r) => r.type === "walk-in" || r.type === "intermittent" || r.type === "true-zero").length,
      tradeReceipts: receipts.filter((r) => r.type === "trade").length,
      tradeReceiptsMarked: receipts.filter((r) => r.type === "trade" && r.tradeFlag).length,
      refundReceipts: receipts.filter((r) => r.type === "refund").length,
      receiptsWithAVoid: receipts.filter((r) => r.tags.includes("void")).length,
      decimalLines: receipts.reduce((n, r) => n + r.lines.filter((l) => !Number.isInteger(l.quantity)).length, 0),
      closedDays: [...generated.days.values()].filter((d) => d.closed).length,
      chats: chatFiles.length,
      quotes: quotes.length,
    },
    receiptFiles: partInfo,
    columns: {
      receipt_id: "POS receipt number (SMP-yymmdd-nnnn; refunds SMP-yymmdd-Rnnnn)",
      sold_at: "ISO time with +08:00",
      product: "catalogue name (SMP-…)",
      quantity: "whole units; weighed fillings in kg with decimals; negative = refund or void",
      unit_price: "RM per unit (per kg when weighed)",
      customer_type: "\"trade\" when the POS marked a trade customer; empty otherwise",
      refund_of: "on a refund line: the receipt number it gives back; empty otherwise",
    },
    foreignLayout: { files: foreignParts, format: FOREIGN_FORMAT, note: "Receipt number and time on the first row of each receipt only; dd/mm/yyyy; Amount = line total with RM and thousands separators" },
    knownSkipsToday: {
      file: "known-skips.csv",
      count: knownSkips.length,
      byReason: Object.fromEntries(["decimal", "refund", "void", "held-with-receipt"].map((k) => [k, knownSkips.filter((s) => s.reason === k).length])),
      why: "Empty: since ticket 09 the POS import takes decimal (weighed) lines, refunds and voids, so no line is skipped.",
    },
    parameters: {
      rates: { ...RATES, source: "assumption: a small Klang Valley baking-supplies shop; re-fit on the shop's own export (basket size, trade share, festival uplift)" },
      basketModel: "home bakers: each item independently with chance p × festival uplift (catalogue.csv has no p; see the generator's catalogue); walk-ins: one item each; trade: 16-24 distinct items, carton quantities, 0.9 × shelf price",
      festivalWindows: Object.fromEntries(Object.entries(WINDOWS).map(([k, w]) => [k, { weeksBefore: w.weeks, traffic: w.traffic, uplift: w.uplift.map((u) => ({ items: u.label, factor: u.factor })) }])),
      closedDays: CLOSED,
      pairs: PAIRS,
      intermittent: INTERMITTENT,
      trueZero: TRUE_ZERO,
      stockOuts: STOCK_OUTS,
      costs: { foodDriftPerMonth: COSTS.foodDriftPerMonth, foodDriftSource: "assumption standing in for DOSM CPI 5-digit (not downloaded)", steps: COSTS.steps.map((s) => ({ what: s.label, from: s.from, factor: s.factor })), shelfLagMonths: COSTS.shelfLagMonths },
    },
    prices: {
      calibrated: calibration.calibrated,
      source: calibration.calibrated
        ? "Price levels from KPDN PriceCatcher (where its items cover the product); the rest assumed. Source: KPDN PriceCatcher via data.gov.my, CC BY 4.0."
        : "PriceCatcher not supplied: price levels are the team's assumed Klang Valley shelf prices (research note fallback). Download lookup_item.csv and a pricecatcher_YYYY-MM.csv to calibrate.",
      anchors: calibration.notes,
      skippedItems: calibration.skippedItems,
    },
    chats: { files: chatFiles.map((c) => c.path), note: "WhatsApp (iOS and Android) text exports and a Telegram Desktop result.json; line shapes from memory, not checked against a real export" },
    groundTruth: truthItems.map((t) => ({ id: t.id, tickets: t.tickets, check: t.check })),
    credits: [
      "Festival dates: gazetted list (BKPP) via reproductions; CNY and Mid-Autumn computed (research note section 5)",
      calibration.calibrated ? "Source: KPDN PriceCatcher via data.gov.my, CC BY 4.0" : null,
    ].filter(Boolean),
    replaceWith: "The shop's own POS export, catalogue and Supplier chats replace these files; sample rows are never mixed with the shop's (app/README.md, \"Sample shop\").",
  };
  files["manifest.json"] = JSON.stringify(manifest, null, 1) + "\n";

  return {
    files,
    receiptParts,
    foreignParts,
    foreignFormat: FOREIGN_FORMAT,
    products: catalogue.map((s: Sku) => ({ name: s.name, category: s.category, price: s.price })),
    knownSkips,
    manifest,
    groundTruth: { label: SAMPLE_LABEL, seed, items: truthItems },
  };
}
