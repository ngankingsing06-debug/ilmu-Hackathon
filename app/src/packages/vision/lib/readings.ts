import { z } from "zod";

// Real models slip in small ways (review round 5, I-7): "Fresh", "10" for 10, null for "", 90 for
// 0.9. Those are normalised here; anything else still fails, and the verdict rules stay cautious.
const lower = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : v);
const numeric = (v: unknown) => (typeof v === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : v);
const status = z.preprocess(lower, z.enum(["fresh", "questionable", "spoiled"]));
const maybeNumber = z.preprocess(numeric, z.number().nullable().optional()).transform((v) => v ?? null);
const maybeText = z.string().nullable().optional().transform((v) => v ?? null);
/** Text that may come back as null: read as empty. */
const text = z.preprocess((v) => (v === null || v === undefined ? "" : v), z.string());
/** 0–1; a reply of 90 means 90 %. */
const confidence = z.preprocess((v) => {
  const n = numeric(v);
  return typeof n === "number" && n > 1 && n <= 100 ? n / 100 : n;
}, z.number().min(0).max(1));
/** A real calendar day: "2026-02-30" has the right shape but Postgres would refuse it. */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "not a real date");

// Models answer in snake_case (the prompts ask for it); the app speaks camelCase.
const condition = z
  .object({
    items: z.array(
      z.object({
        name: z.string().min(1),
        count_visible: maybeNumber,
        count_defective: maybeNumber,
        status,
        defects: z.preprocess((v) => (v === null ? [] : v), z.array(z.string()).default([])),
        evidence: text,
        // What the package's label says (brand, product, size), read from the photo; null: no readable label.
        // Absent (older replies, the sample readings): no label check at all.
        label_text: z.string().nullable().optional(),
      })
      // More defective than seen is a confused reading, not a count (review round 4, I7).
      .refine((i) => i.count_visible === null || i.count_defective === null || i.count_defective <= i.count_visible),
    ),
    overall: status,
    hidden_or_unclear: text,
    confidence,
  })
  .transform((r) => ({
    // A list item the model wrote down only to say it is not there ("Not visible in photo") was not seen (2026-12-08).
    items: r.items.filter((i) => !(i.count_visible === null && !i.label_text?.trim() && NOT_SEEN.test(i.evidence))).map((i) => ({
      name: i.name,
      countVisible: i.count_visible,
      countDefective: i.count_defective,
      status: i.status,
      defects: i.defects,
      evidence: i.evidence,
      labelText: i.label_text === undefined ? undefined : i.label_text?.trim() || null,
    })),
    overall: r.overall,
    // "None", "No hidden areas": the model saying nothing is hidden, which must not ask a person to check (2026-12-07).
    hiddenOrUnclear: NOTHING_HIDDEN.test(r.hidden_or_unclear) ? "" : r.hidden_or_unclear,
    confidence: r.confidence,
  }));

const NOT_SEEN = /\bnot (visible|present|seen|shown|in (the |this )?(photo|image|picture))\b/i;
const NOTHING_HIDDEN = /^\s*(none|nil|n\/a|nothing|no (hidden|unclear|other (items?|products?)))\b(?!.*\b(but|except|however)\b)/i;

const expiry = z
  .object({
    product: text,
    expiry_date: isoDate.nullable(),
    date_text_seen: text,
    legible: z.boolean(),
  })
  .transform((r) => ({ product: r.product, expiryDate: r.expiry_date, dateTextSeen: r.date_text_seen, legible: r.legible }));

const invoice = z
  .object({
    supplier: maybeText,
    date: isoDate.nullable().optional().transform((v) => v ?? null),
    lines: z.array(
      z.object({
        item: z.string().min(1),
        quantity: maybeNumber,
        unit: maybeText,
        unit_price: maybeNumber,
        line_total: maybeNumber,
      }),
    ),
    total: maybeNumber,
  })
  .transform((r) => ({
    supplier: r.supplier,
    date: r.date,
    lines: r.lines.map((l) => ({ item: l.item, quantity: l.quantity, unit: l.unit, unitPrice: l.unit_price, lineTotal: l.line_total })),
    total: r.total,
  }));

const schemas = { condition, expiry, invoice };

export type VisionTask = keyof typeof schemas;
export type ConditionReading = z.output<typeof condition>;
export type ExpiryReading = z.output<typeof expiry>;
export type InvoiceReading = z.output<typeof invoice>;
export type Reading<T extends VisionTask> = z.output<(typeof schemas)[T]>;

/**
 * Turn a model's raw reply into a validated reading, or null when it cannot be trusted.
 * ILMU docs warn replies may come wrapped in ```json fences or with prose around them.
 */
export function parseReading<T extends VisionTask>(task: T, reply: string): Reading<T> | null {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let json: unknown;
  try {
    json = JSON.parse(reply.slice(start, end + 1));
  } catch {
    return null;
  }
  const parsed = schemas[task].safeParse(json);
  return parsed.success ? (parsed.data as Reading<T>) : null;
}
