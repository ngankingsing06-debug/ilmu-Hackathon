import type { VisionTask } from "./readings.js";

// Proven in result/prototypes/cv-eval/eval.py. The JSON shapes here must match lib/readings.ts.
const CONTEXT = "You are helping a small bakery in Malaysia. Reply with one JSON object only, no prose.";

export const PROMPTS: Record<VisionTask, string> = {
  condition: `${CONTEXT}
Task: inspect this supplier delivery photo (e.g. eggs, fruit, butter, cream, flour bags).
For each distinct ingredient type you can see, judge its visible condition.
- "spoiled" only when a defect is clearly visible (mould, rot, cracked or leaking eggs, torn/wet packaging, crushed fruit, dented tins, crushed boxes, broken seals).
- Check each package itself: a torn or missing corner, a stain or wet patch, a hole, or powder spilled beside the pack is torn/wet packaging, so "spoiled" with that defect named.
- "questionable" when something looks off but you are not sure, or the item is partly hidden.
- Never guess about surfaces you cannot see; describe them in hidden_or_unclear.
- One entry per product: count_visible is every pack of it you can see (a sealed case or box counts as 1), count_defective how many of those are damaged. Never split one product into a damaged and an intact entry.
- label_text: copy the brand, product name and size exactly as printed on the item's own package label; null when no label is readable or the print is blurred. On a case, include the pack count it prints ("12 x 1 kg"). Never fill it from anything but the label in the photo.
JSON shape:
{"items":[{"name":str,"label_text":str|null,"count_visible":int|null,"count_defective":int|null,"status":"fresh"|"questionable"|"spoiled","defects":[str],"evidence":str}],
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
This Delivery should hold: ${names}. List only the items you can actually see in this photo: leave out every item on this list that is not in it. hidden_or_unclear is only about the items you list (a side or part of them you cannot see); never mention list items that are not in the photo. Use one of these names in \"name\" when the item is that product; when its package label shows a different brand, product or size, name it as the label reads. Never change label_text to fit this list.`;
}
