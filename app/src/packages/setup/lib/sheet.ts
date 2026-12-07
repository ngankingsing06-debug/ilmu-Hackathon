/** The setup sheets (CSV) as rows; a sheet with a missing column or a bad value is refused with its line. */
import { parseCsv } from "../../sales/index.js";
import type { ItemRow, StockRow, SupplierRow } from "../index.js";

export function parseSheet(csv: string): { header: string[]; rows: Record<string, string>[]; lines: number[] } {
  const parsed = parseCsv(csv);
  return { header: parsed.header, rows: parsed.rows.map((r) => r.values), lines: parsed.rows.map((r) => r.line) };
}

function read<T>(csv: string, required: string[], row: (get: (column: string) => string, line: number) => T): T[] {
  const { header, rows, lines } = parseSheet(csv);
  const missing = required.filter((c) => !header.includes(c));
  if (missing.length) throw new Error(`The sheet is missing the columns ${missing.join(", ")}`);
  return rows.map((values, i) => row((c) => (values[c] ?? "").trim(), lines[i]!));
}

const number = (text: string, what: string, line: number, min = 0) => {
  const n = Number(text);
  if (text === "" || !Number.isFinite(n) || n < min) throw new Error(`Line ${line}: ${what} "${text}" is not a number of at least ${min}`);
  return n;
};
const yes = (text: string, fallback: boolean) => (text === "" ? fallback : /^(yes|y|true|1|ya)$/i.test(text));

export function parseSuppliersSheet(csv: string): SupplierRow[] {
  return read(csv, ["supplier", "whatsapp", "lead_days", "order_cycle_days"], (get, line) => {
    // A local number ("011-1000 003") is kept as WhatsApp writes it ("60111000003"), so replies find their Supplier (review r1, I-6).
    const whatsapp = get("whatsapp").replace(/[\s+()-]/g, "").replace(/^0/, "60");
    if (!/^[0-9]{8,15}$/.test(whatsapp)) throw new Error(`Line ${line}: WhatsApp number "${get("whatsapp")}" should be 8 to 15 digits, like 60123456789`);
    if (!get("supplier")) throw new Error(`Line ${line}: no Supplier name`);
    // Optional: their Telegram username, as typed ("@kedai", "t.me/kedai"), kept as Telegram writes it ("kedai").
    const telegram = get("telegram").replace(/^(?:https?:\/\/)?t\.me\//i, "").replace(/^@/, "") || null;
    if (telegram !== null && !/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(telegram)) {
      throw new Error(`Line ${line}: Telegram username "${get("telegram")}" should be 5 to 32 letters, digits or _, like @kedaiborong (leave it empty if they have none)`);
    }
    return { name: get("supplier"), whatsapp, telegram, leadDays: number(get("lead_days"), "lead_days", line), orderCycleDays: number(get("order_cycle_days"), "order_cycle_days", line, 1), delivers: yes(get("delivers"), true) };
  });
}

export function parseItemsSheet(csv: string): ItemRow[] {
  return read(csv, ["product", "unit", "pack_size", "supplier", "units_per_pack"], (get, line) => {
    const unit = get("unit").toLowerCase();
    if (unit !== "kg" && unit !== "l" && unit !== "pcs") throw new Error(`Line ${line}: unit "${get("unit")}" should be kg, l or pcs`);
    if (!get("product") || !get("supplier")) throw new Error(`Line ${line}: a row needs a product and a Supplier`);
    return {
      product: get("product"),
      unit,
      packSize: number(get("pack_size"), "pack_size", line, 0.001),
      supplier: get("supplier"),
      supplierNames: get("supplier_names").split("|").map((n) => n.trim()).filter(Boolean).slice(0, 12),
      supplierCode: get("supplier_code") || null,
      unitsPerPack: number(get("units_per_pack"), "units_per_pack", line, 0.001),
      packLabel: get("pack_label") || null,
      contract: yes(get("contract"), false),
      needsExpiry: yes(get("needs_expiry"), true),
      shelfDays: get("shelf_days") ? number(get("shelf_days"), "shelf_days", line, 1) : null,
      safetyStock: get("safety_stock") ? number(get("safety_stock"), "safety_stock", line) : 0,
    };
  });
}

export function parseStockSheet(csv: string): StockRow[] {
  return read(csv, ["product", "quantity"], (get, line) => ({
    product: get("product"),
    quantity: number(get("quantity"), "quantity", line),
    expiry: get("expiry") || null,
  }));
}
