/**
 * Reading the forecast the Python pipeline writes (`db_forecast_lines.csv`). Strict on purpose: an empty or
 * non-numeric number is an error, never 0. pandas writes NaN as an empty field, and `Number("")` is 0, so a lax
 * reader would turn a broken forecast into "buy nothing" without a word.
 */
import type { ForecastLine } from "./index.js";

const COLUMNS = ["product", "month", "p50", "retail_p50", "safety_stock", "order_up_to", "service_level", "why"] as const;
const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** One CSV line: quoted fields, doubled quotes inside them, no line breaks inside a field. */
function split(line: string, row: number): string[] {
  const out: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  if (quoted) throw new Error(`line ${row}: a quote is not closed`);
  out.push(cur);
  return out;
}

export function parseForecastLines(text: string): ForecastLine[] {
  const lines = text.replace(/^﻿/, "").replace(/\r/g, "").split("\n").filter((l) => l.length);
  if (!lines.length) throw new Error("the forecast file is empty");
  const head = split(lines[0]!, 1);
  const at = Object.fromEntries(COLUMNS.map((c) => [c, head.indexOf(c)])) as Record<(typeof COLUMNS)[number], number>;
  const missing = COLUMNS.filter((c) => at[c] < 0);
  if (missing.length) throw new Error(`the forecast file has no column ${missing.join(", ")}`);
  if (lines.length < 2) throw new Error("the forecast file has no lines");
  return lines.slice(1).map((l, i) => {
    const row = i + 2;
    const f = split(l, row);
    if (f.length !== head.length) throw new Error(`line ${row}: ${f.length} fields, the header has ${head.length}`);
    const num = (c: (typeof COLUMNS)[number]) => {
      const v = f[at[c]]!.trim();
      if (!NUMBER.test(v)) throw new Error(`line ${row} (${f[at.product]}): ${c} must be a number, got "${v}"`);
      return Number(v);
    };
    return {
      product: f[at.product]!, month: f[at.month]!, p50: num("p50"), retailP50: num("retail_p50"),
      safetyStock: num("safety_stock"), orderUpTo: num("order_up_to"), serviceLevel: num("service_level"), why: f[at.why]!,
    };
  });
}
