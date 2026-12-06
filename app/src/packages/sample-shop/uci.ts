/**
 * UCI Online Retail II → this app's POS import format, as a real-data cross-check of the importer
 * and the pair statistics (research note, plan step 2).
 *
 * Source: Chen, D. (2012). Online Retail II [Dataset]. UCI Machine Learning Repository.
 * https://doi.org/10.24432/C5CG6D. CC BY 4.0. The user downloads the xlsx and saves each sheet as
 * CSV (or uses pandas' to_csv); this module never downloads anything.
 *
 * Choices: InvoiceDate is UK wall-clock time and is written as the same wall-clock time at +08:00,
 * so each sale keeps its day and hour in the app (the app's days are Malaysia days). Cancellations
 * (invoices starting "C", negative quantities) are kept: they are the refund lines ticket 09 reads.
 * Postage, fees, manual adjustments and rows without a description are left out and reported.
 */
import { csvLine, readCsv } from "./lib/csv.js";

export const UCI_ATTRIBUTION = "Chen, D. (2012). Online Retail II [Dataset]. UCI Machine Learning Repository. https://doi.org/10.24432/C5CG6D. Licensed CC BY 4.0.";

/** Stock codes that are not goods on a shelf. */
const NOT_MERCHANDISE = /^(POST|DOT|M|C2|D|S|B|CRUK|PADS|AMAZONFEE|BANK CHARGES|ADJUST\d*|TEST\d*|GIFT_\d+_\d+)$/i;

const COLUMNS = {
  invoice: ["invoice", "invoiceno"],
  stockCode: ["stockcode"],
  description: ["description"],
  quantity: ["quantity"],
  date: ["invoicedate"],
  price: ["price", "unitprice"],
} as const;

export interface ConvertedRetail {
  parts: { path: string; csv: string }[];
  /** One per description: what the shop's catalogue needs for the import to count it. */
  products: { name: string; stockCodes: string[]; price: number }[];
  report: {
    rows: number;
    lines: number;
    receipts: number;
    cancellations: number;
    from: string;
    to: string;
    dateOrder: "iso" | "dmy" | "mdy";
    skipped: { line: number; reason: string }[];
    attribution: string;
  };
}

const SLASH = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i;
const ISO = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/;

function wallClock(text: string, order: "iso" | "dmy" | "mdy"): string | null {
  const two = (n: string | number) => String(n).padStart(2, "0");
  const iso = text.match(ISO);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}T${iso[4]}:${iso[5]}:${iso[6] ?? "00"}+08:00`;
  const m = text.match(SLASH);
  if (!m || order === "iso") return null;
  const [, a, b, y, h, mi, s, half] = m;
  const [day, month] = order === "dmy" ? [a!, b!] : [b!, a!];
  let hour = Number(h);
  if (half) hour = (hour % 12) + (half.toLowerCase() === "pm" ? 12 : 0);
  return `${y}-${two(month)}-${two(day)}T${two(hour)}:${mi}:${s ?? "00"}+08:00`;
}

function dateOrder(dates: string[], forced?: "dmy" | "mdy"): "iso" | "dmy" | "mdy" {
  if (dates.every((d) => ISO.test(d))) return "iso";
  if (forced) return forced;
  let dayFirst = false, monthFirst = false;
  for (const d of dates) {
    const m = d.match(SLASH);
    if (!m) continue;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  if (dayFirst !== monthFirst) return dayFirst ? "dmy" : "mdy";
  throw new Error("Cannot tell whether the InvoiceDate column is day/month or month/day (no day above 12, or both): pass dates \"dmy\" or \"mdy\"");
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

export function convertOnlineRetail(csv: string, options: { maxBytes?: number; dates?: "dmy" | "mdy" } = {}): ConvertedRetail {
  const maxBytes = options.maxBytes ?? 4_000_000;
  const { header, rows } = readCsv(csv);
  const col = Object.fromEntries(
    Object.entries(COLUMNS).map(([k, names]) => [k, names.find((n) => header.includes(n))]),
  ) as Record<keyof typeof COLUMNS, string | undefined>;
  const missing = Object.entries(col).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`Not an Online Retail file: missing ${missing.join(", ")} (expected Invoice, StockCode, Description, Quantity, InvoiceDate, Price)`);

  const order = dateOrder(rows.map((r) => r.values[col.date!]!), options.dates);
  const skipped: ConvertedRetail["report"]["skipped"] = [];
  const out: { invoice: string; day: string; text: string }[] = [];
  const prices = new Map<string, { codes: Set<string>; prices: number[] }>();
  for (const { line, values } of rows) {
    const code = values[col.stockCode!]!.trim();
    const name = values[col.description!]!.trim().replace(/\s+/g, " ");
    const price = Number(values[col.price!]);
    const quantity = Number(values[col.quantity!]);
    const soldAt = wallClock(values[col.date!]!.trim(), order);
    if (NOT_MERCHANDISE.test(code)) skipped.push({ line, reason: `not merchandise (stock code ${code})` });
    else if (!name) skipped.push({ line, reason: "no description" });
    else if (!(price >= 0) || !Number.isFinite(quantity) || quantity === 0) skipped.push({ line, reason: "no usable price or quantity" });
    else if (!soldAt) skipped.push({ line, reason: `InvoiceDate "${values[col.date!]}" is not a date and time` });
    else {
      const invoice = values[col.invoice!]!.trim();
      out.push({ invoice, day: soldAt.slice(0, 10), text: csvLine([invoice, soldAt, name, String(quantity), price.toFixed(2)]) });
      if (quantity > 0) {
        const p = prices.get(name) ?? { codes: new Set<string>(), prices: [] };
        p.codes.add(code);
        p.prices.push(price);
        prices.set(name, p);
      } else if (!prices.has(name)) prices.set(name, { codes: new Set([code]), prices: [price] });
    }
  }

  const head = "receipt_id,sold_at,product,quantity,unit_price";
  const parts: ConvertedRetail["parts"] = [];
  let current: typeof out = [];
  let bytes = Buffer.byteLength(head + "\n");
  const flush = () => {
    if (!current.length) return;
    const n = String(parts.length + 1).padStart(2, "0");
    parts.push({ path: `uci-online-retail-ii/part-${n}_${current[0]!.day}_to_${current[current.length - 1]!.day}.csv`, csv: [head, ...current.map((r) => r.text)].join("\n") + "\n" });
    current = [];
    bytes = Buffer.byteLength(head + "\n");
  };
  for (let i = 0; i < out.length; ) {
    let j = i + 1;
    while (j < out.length && out[j]!.invoice === out[i]!.invoice) j++;
    const block = out.slice(i, j);
    const size = block.reduce((n, r) => n + Buffer.byteLength(r.text + "\n"), 0);
    if (current.length && bytes + size > maxBytes) flush();
    current.push(...block);
    bytes += size;
    i = j;
  }
  flush();

  const days = out.map((r) => r.day).sort();
  return {
    parts,
    products: [...prices].map(([name, p]) => ({ name, stockCodes: [...p.codes].sort(), price: Math.round(median(p.prices) * 100) / 100 })).sort((a, b) => a.name.localeCompare(b.name)),
    report: {
      rows: rows.length,
      lines: out.length,
      receipts: new Set(out.map((r) => r.invoice)).size,
      cancellations: new Set(out.filter((r) => r.invoice.toUpperCase().startsWith("C")).map((r) => r.invoice)).size,
      from: days[0] ?? "",
      to: days[days.length - 1] ?? "",
      dateOrder: order,
      skipped,
      attribution: UCI_ATTRIBUTION,
    },
  };
}
