/**
 * Which column of a shop's own POS export is which (ticket real-shop/18, grilling-log Q53): the Owner connects
 * the shop's data alone, so Stockvia recognises the columns it is sure of and asks only about the rest.
 *
 * Sure = the header is a known name for the column (English, Malay, Chinese) AND the values fit it (dates
 * are dates, quantities are numbers, the product is text). A column found only by its values, a name whose
 * values do not fit, or a date that reads both ways (02/11) is a question, with sample values to choose by.
 * A mapping the Owner confirmed before (`remembered`) that fits the file's header asks nothing.
 *
 * The result is a `PosFormat`, the sales import's own description of a shop's export.
 */
import { csvHeader, parseCsv, type PosColumn, type PosFormat } from "../sales/index.js";

/** What the Owner may be asked: one required column, or the order of the date's day and month. */
export type ColumnField = "receipt_id" | "sold_at" | "product" | "quantity" | "price" | "dates";

export interface ColumnQuestion {
  field: ColumnField;
  /** The preselected answer, when Stockvia has one. */
  guess: string | null;
  /** `value`: a header (for `price`: "unit_price:<header>" or "line_total:<header>"; for `dates`: dmy/mdy). */
  options: { value: string; samples: string[] }[];
}

export interface ColumnGuess {
  /** The file's header row, as written. */
  header: string[];
  /** Columns recognised for sure: our column → the file's header. */
  found: Partial<Record<PosColumn, string>>;
  questions: ColumnQuestion[];
  /** The format with the sure columns and every question's guess; complete when there is no question. */
  format: PosFormat;
  /** The Owner's saved mapping fitted this file, so nothing was guessed. */
  remembered: boolean;
  /** Up to 3 different values per header (the questions show them). */
  samples: Record<string, string[]>;
}

/** Known names, compared after `normal` (lower case, punctuation as spaces). */
const NAMES: Record<Exclude<PosColumn, "time"> | "time", string[]> = {
  receipt_id: [
    "receipt id", "receipt", "receipt no", "receipt number", "bill", "bill no", "bill number", "invoice", "invoice no", "invoice number",
    "transaction id", "transaction no", "transaction number", "order no", "order id", "order number", "sales no", "doc no", "document no",
    "no resit", "resit", "nombor resit", "no bil", "bil", "no invois", "单号", "收据号", "小票号", "订单号", "收据编号", "单据号",
  ],
  sold_at: [
    "sold at", "date", "date time", "datetime", "date and time", "transaction date", "transaction time", "sale date", "sales date",
    "created at", "tarikh", "tarikh masa", "tarikh dan masa", "日期", "日期时间", "交易时间", "销售时间", "销售日期",
  ],
  time: ["time", "masa", "waktu", "jam", "时间"],
  product: [
    "product", "product name", "item", "item name", "description", "item description", "name", "nama", "nama item", "nama produk",
    "nama barang", "produk", "barang", "商品", "品名", "商品名称", "产品", "名称",
  ],
  quantity: ["quantity", "qty", "kuantiti", "kuantiti jualan", "units", "unit sold", "units sold", "数量", "销量"],
  unit_price: ["unit price", "price", "price each", "selling price", "harga", "harga seunit", "harga unit", "harga jualan", "单价", "售价", "价格"],
  line_total: ["line total", "amount", "total", "subtotal", "sub total", "net amount", "nett amount", "gross sales", "net sales", "jumlah", "amaun", "金额", "小计", "总额"],
  customer_type: ["customer type", "customer group", "customer category", "trade", "jenis pelanggan", "kumpulan pelanggan", "客户类型", "客户类别"],
  refund_of: ["refund of", "original receipt", "original receipt no", "refund receipt", "resit asal", "原单号", "原收据"],
  note: ["note", "notes", "remark", "remarks", "comment", "comments", "nota", "catatan", "备注", "备注说明"],
};

const normal = (h: string) => h.toLowerCase().replace(/\(rm\)|\brm\b/g, " ").replace(/[_\-./#:()[\]]+/g, " ").replace(/\s+/g, " ").trim();

const ISO = /^\d{4}-\d{2}-\d{2}[ T]\d{1,2}:\d{2}/;
const SLASHED = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/;
const NUMBER = /^-?(rm\s*)?\d{1,3}(,\d{3})*(\.\d+)?$|^-?(rm\s*)?\d+(\.\d+)?$/i;

/** Do the values (non-empty ones) fit the column? */
const fits: Record<"receipt_id" | "sold_at" | "product" | "quantity" | "price", (values: string[], withTime: boolean) => boolean> = {
  receipt_id: (v) => v.length > 0 && v.every((x) => x.length <= 64),
  sold_at: (v, withTime) => v.length > 0 && v.every((x) => ISO.test(x) || (SLASHED.test(x) && (withTime || /\d{1,2}:\d{2}/.test(x))) || (withTime && /^\d{4}-\d{2}-\d{2}$/.test(x))),
  product: (v) => v.length > 0 && v.some((x) => /\p{L}/u.test(x)) && !v.every((x) => NUMBER.test(x)),
  quantity: (v) => v.length > 0 && v.every((x) => /^-?\d+(\.\d+)?$/.test(x)),
  price: (v) => v.length > 0 && v.every((x) => NUMBER.test(x.replace(/\s/g, ""))),
};

/** Day first, month first, ISO, or both readings possible ("either"); null when the values are not dates. */
function dateOrder(values: string[]): "iso" | "dmy" | "mdy" | "either" | null {
  if (values.length && values.every((v) => ISO.test(v) || /^\d{4}-\d{2}-\d{2}$/.test(v))) return "iso";
  const parts = values.map((v) => v.match(SLASHED)).filter((m): m is RegExpMatchArray => m !== null);
  if (!parts.length) return null;
  if (parts.some((m) => Number(m[1]) > 12)) return "dmy";
  if (parts.some((m) => Number(m[2]) > 12)) return "mdy";
  return "either";
}

export function recognisePosColumns(csv: string, remembered: PosFormat | null = null): ColumnGuess {
  const header = csvHeader(csv);
  const { rows } = parseCsv(csv);
  const column = (h: string) => rows.map((r) => (r.values[h.toLowerCase()] ?? "").trim()).filter((v) => v !== "");
  const samples: Record<string, string[]> = {};
  for (const h of header) samples[h] = [...new Set(column(h))].slice(0, 3);
  const byLower = new Map(header.map((h) => [h.toLowerCase(), h]));

  // A saved mapping whose columns are all in this file: the Owner already answered.
  if (remembered?.columns) {
    const columns = Object.entries(remembered.columns).filter(([, h]) => h);
    if (columns.length && columns.every(([, h]) => byLower.has(h!.toLowerCase()))) {
      const format: PosFormat = {
        columns: Object.fromEntries(columns.map(([c, h]) => [c, byLower.get(h!.toLowerCase())!])) as PosFormat["columns"],
        dates: remembered.dates ?? "iso",
      };
      return { header, found: { ...format.columns }, questions: [], format, remembered: true, samples };
    }
  }

  const named = (c: PosColumn) => header.filter((h) => NAMES[c].includes(normal(h)));
  const taken = new Set<string>();
  const found: Partial<Record<PosColumn, string>> = {};
  const questions: ColumnQuestion[] = [];
  const pick = (c: PosColumn, h: string) => {
    found[c] = h;
    taken.add(h);
  };

  // Optional columns, by name only (never asked): a separate time, the trade mark, the refunded receipt.
  const timeColumn = named("time").find((h) => column(h).every((v) => /^\d{1,2}:\d{2}(:\d{2})?(\s*[ap]m)?$/i.test(v)) && column(h).length > 0);

  // Sure: a known name whose values fit. First the columns whose values say most.
  const order: ("sold_at" | "quantity" | "product" | "receipt_id")[] = ["sold_at", "quantity", "product", "receipt_id"];
  for (const c of order) {
    const h = named(c).find((x) => !taken.has(x) && x !== timeColumn && fits[c](column(x), Boolean(timeColumn)));
    if (h) pick(c, h);
  }
  const unitPrice = named("unit_price").find((x) => !taken.has(x) && fits.price(column(x), false));
  const lineTotal = named("line_total").find((x) => !taken.has(x) && fits.price(column(x), false));
  if (unitPrice) pick("unit_price", unitPrice);
  else if (lineTotal) pick("line_total", lineTotal);
  if (timeColumn && found.sold_at && !column(found.sold_at).some((v) => /\d:\d{2}/.test(v))) pick("time", timeColumn);
  for (const c of ["customer_type", "refund_of", "note"] as const) {
    const h = named(c).find((x) => !taken.has(x));
    if (h) pick(c, h);
  }

  // Not sure: ask, with every column left as an option and the best one by its values preselected.
  const open = () => header.filter((h) => !taken.has(h));
  const option = (h: string) => ({ value: h, samples: samples[h] ?? [] });
  const ask = (field: Exclude<ColumnField, "price" | "dates">, likely: (h: string) => boolean) => {
    const options = open();
    const guess = options.find((h) => named(field).includes(h)) ?? options.find(likely) ?? null;
    questions.push({ field, guess, options: options.map(option) });
  };
  if (!found.sold_at) ask("sold_at", (h) => dateOrder(column(h)) !== null);
  if (!found.quantity) ask("quantity", (h) => fits.quantity(column(h), false));
  if (!found.product) ask("product", (h) => fits.product(column(h), false));
  if (!found.receipt_id) {
    // A receipt number repeats over its lines and is not a plain small count.
    const repeats = (h: string) => new Set(column(h)).size < column(h).length;
    ask("receipt_id", (h) => repeats(h) && column(h).some((v) => /\D/.test(v) || v.length >= 3));
    const q = questions.at(-1)!;
    if (!q.guess) q.guess = open().find(repeats) ?? null;
  }
  if (!found.unit_price && !found.line_total) {
    const options = open().flatMap((h) => [
      { value: `unit_price:${h}`, samples: samples[h] ?? [] },
      { value: `line_total:${h}`, samples: samples[h] ?? [] },
    ]);
    const numeric = open().find((h) => fits.price(column(h), false) && h !== found.quantity);
    questions.push({ field: "price", guess: numeric ? `unit_price:${numeric}` : null, options });
  }

  // The date order: from the values when they tell; asked when 02/11 could be either.
  const dateValues = found.sold_at ? column(found.sold_at) : [];
  const read = dateOrder(dateValues);
  let dates: PosFormat["dates"] = read === "mdy" ? "mdy" : read === "dmy" || read === "either" ? "dmy" : "iso";
  if (read === "either") {
    const shown = (samples[found.sold_at!] ?? []).slice(0, 1);
    questions.push({ field: "dates", guess: "dmy", options: [{ value: "dmy", samples: shown }, { value: "mdy", samples: shown }] });
  }
  if (!found.sold_at) dates = "dmy";

  const format: PosFormat = { columns: { ...found }, dates };
  for (const q of questions) if (q.guess) applyAnswer(format, q.field, q.guess);
  return { header, found, questions, format, remembered: false, samples };
}

function applyAnswer(format: PosFormat, field: ColumnField, value: string) {
  const columns = (format.columns ??= {});
  if (field === "dates") format.dates = value as PosFormat["dates"];
  else if (field === "price") {
    const [kind, ...rest] = value.split(":");
    delete columns.unit_price;
    delete columns.line_total;
    columns[kind as "unit_price" | "line_total"] = rest.join(":");
  } else columns[field] = value;
}

/** Whole sentences, so the Owner's screen can translate them. */
const UNANSWERED: Record<ColumnField, string> = {
  receipt_id: "Pick which column is the receipt number",
  sold_at: "Pick which column is the date and time",
  product: "Pick which column is the product",
  quantity: "Pick which column is the quantity",
  price: "Pick which column is the price",
  dates: "Pick how dates are written",
};
const NOT_AN_OPTION = "Pick one of the columns Stockvia showed for each question";

/**
 * The Owner's answers (field → one of that question's option values) on top of what was found for sure.
 * Every question needs an answer; an answer that is not one of its options is refused.
 */
export function answerColumns(guess: ColumnGuess, answers: Partial<Record<ColumnField, string>>): PosFormat {
  const format: PosFormat = { columns: { ...guess.found }, dates: guess.format.dates };
  for (const q of guess.questions) {
    const answer = answers[q.field];
    if (answer === undefined || answer === "") throw new Error(UNANSWERED[q.field]);
    if (!q.options.some((o) => o.value === answer)) throw new Error(NOT_AN_OPTION);
    applyAnswer(format, q.field, answer);
  }
  const used = Object.values(format.columns ?? {});
  if (new Set(used).size !== used.length) throw new Error("One column was picked twice: each column is one thing");
  return format;
}
