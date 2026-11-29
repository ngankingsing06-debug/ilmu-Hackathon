import type { VisionTask } from "./readings.js";

// Proven in result/prototypes/cv-eval/eval.py. The JSON shapes here must match lib/readings.ts.
const CONTEXT = "You are helping a small bakery in Malaysia. Reply with one JSON object only, no prose.";

export const PROMPTS: Record<VisionTask, string> = {
  condition: `${CONTEXT}
Task: inspect this supplier delivery photo (e.g. eggs, fruit, butter, cream, flour bags).
For each distinct ingredient type you can see, judge its visible condition.
- "spoiled" only when a defect is clearly visible (mould, rot, cracked or leaking eggs, torn/wet packaging, crushed fruit).
- "questionable" when something looks off but you are not sure, or the item is partly hidden.
- Never guess about surfaces you cannot see; describe them in hidden_or_unclear.
JSON shape:
{"items":[{"name":str,"count_visible":int|null,"count_defective":int|null,"status":"fresh"|"questionable"|"spoiled","defects":[str],"evidence":str}],
 "overall":"fresh"|"questionable"|"spoiled","hidden_or_unclear":str,"confidence":number between 0 and 1}`,

  expiry: `${CONTEXT}
Task: read the expiry / best-before date on this product label (dairy, cream, butter, chocolate, etc.).
Malaysian labels often use DD/MM/YYYY, DD.MM.YY, "EXP", "Best Before", "Guna Sebelum". Convert to ISO.
If the date is not legible, set expiry_date to null and legible to false. Do not invent a date.
JSON shape: {"product":str,"expiry_date":"YYYY-MM-DD"|null,"date_text_seen":str,"legible":bool}`,

  invoice: `${CONTEXT}
Task: read this supplier invoice / delivery order (may be handwritten, Malay or English, currency RM).
Extract every line. Use null for anything you cannot read; do not invent numbers.
JSON shape: {"supplier":str|null,"date":"YYYY-MM-DD"|null,
 "lines":[{"item":str,"quantity":number|null,"unit":str|null,"unit_price":number|null,"line_total":number|null}],
 "total":number|null}`,
};

/** The task's prompt; for a goods photo, also the names on the Delivery so each item can be matched to its line. */
export function promptFor(task: VisionTask, expect: string[] = []): string {
  if (task !== "condition" || !expect.length) return PROMPTS[task];
  const names = expect.map((n) => JSON.stringify(n)).join(", ");
  return `${PROMPTS[task]}
This Delivery should hold: ${names}. Use exactly these names in "name" for the items you see; name anything else as you see it.`;
}
