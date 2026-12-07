/**
 * A model's answer in any of the shapes ILMU has been seen to give, as one list of prices and one value per
 * field, each with the words it says it came from. Nothing is trusted here: the checks are in `read.ts`.
 *
 *   v2, asked for since 2026-12-06:  {"prices": [{"item", "price", "words"}], "arrivesOn": …, "arrivesOnWords": …}
 *   v1, nested (2 of 59 live answers): {"unitPrice": {"value": 9.6, "evidence": "RM9.60/pcs"}}
 *   v1, flat (55 of 59):              {"unitPrice": 46.2, "evidence": "…", "quantity": 12, "evidence": "…"}
 *   a bare value with no words at all is kept as a value without words: it is refused later.
 */
import { get, isEntries, parseOrdered, type Entries, type Json } from "./json.js";

export const OTHER_FIELDS = ["quantity", "deliveryFee", "freeDeliveryFrom", "minimumQuantity", "arrivesOn", "validUntil"] as const;
export type OtherField = (typeof OTHER_FIELDS)[number];

export interface Said { value: Json; words: string | null }
export interface PriceSaid { item: string | null; price: Json; words: string | null }
export interface Answer { prices: PriceSaid[]; fields: Partial<Record<OtherField, Said>> }

const text = (v: Json | undefined) => (typeof v === "string" && v.trim() ? v : null);
const WORDS = ["words", "evidence", "source", "sourceWords"];

/** `field` in `obj`: nested {value, evidence}, `fieldWords`/`field_evidence` next to it, or a bare value followed by "evidence". */
function said(obj: Entries, field: string): Said | null {
  const at = obj.entries.findIndex(([k]) => k === field);
  if (at < 0) return null;
  const v = obj.entries[at]![1];
  if (isEntries(v)) {
    const value = get(v, "value", "price", "amount");
    return { value: value === undefined ? null : value, words: text(get(v, ...WORDS)) };
  }
  const beside = text(get(obj, ...WORDS.map((w) => `${field}${w}`)));
  if (beside) return { value: v, words: beside };
  const next = obj.entries[at + 1];
  if (next && /^(evidence|words|source)$/i.test(next[0])) return { value: v, words: text(next[1]) };
  return { value: v, words: null };
}

/** The answer's prices and fields; null when it is not a JSON object. */
export function readAnswer(reply: string): Answer | null {
  const parsed = parseOrdered(reply);
  if (!parsed || !isEntries(parsed.value)) return null;
  const obj = parsed.value;
  const prices: PriceSaid[] = [];
  const list = get(obj, "prices", "offers", "items");
  if (Array.isArray(list)) {
    for (const entry of list) {
      if (!isEntries(entry)) continue;
      const price = get(entry, "price", "unitPrice", "value", "amount");
      prices.push({ item: text(get(entry, "item", "name", "product")), price: price === undefined ? null : price, words: text(get(entry, ...WORDS)) });
    }
  }
  const unit = said(obj, "unitPrice");
  if (unit && unit.value !== null) prices.push({ item: null, price: unit.value, words: unit.words });
  const fields: Answer["fields"] = {};
  for (const field of OTHER_FIELDS) {
    const s = said(obj, field);
    if (s) fields[field] = s;
  }
  return { prices, fields };
}
