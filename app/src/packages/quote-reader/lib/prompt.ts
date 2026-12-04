import type { ReplyContext } from "../index.js";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const SYSTEM = `You read a Supplier's WhatsApp reply for a shop in Malaysia and turn it into a quote.
Answer with one JSON object and nothing else. For each field give {"value": ..., "evidence": "..."}:
"evidence" is the exact words copied from the message that the value comes from. If the message does
not say it, give {"value": null, "evidence": null}. Never guess, never compute a value the message does not state.
Fields:
- unitPrice: RM per unit (number)
- quantity: the quantity that price is for (number)
- deliveryFee: RM for delivery (number; 0 only if the message says delivery is free for this order without a condition)
- freeDeliveryFrom: delivery is free when the order is at least this many RM (number)
- minimumQuantity: the least they sell, in units (number)
- arrivesOn: the day the goods would arrive (YYYY-MM-DD)
- validUntil: the last day the price holds (YYYY-MM-DD)
Dates like "5/12" are day/month. Weekdays mean the next such day after today. Messages may mix English, Malay and Chinese.`;

/** Step one for a screenshot: copy the words, nothing else, so the reading can be checked against them. */
export const TRANSCRIBE = `This is a screenshot of a WhatsApp chat with a Supplier. Copy, word for word, the text of the Supplier's
last message (the newest message that is not ours). Do not translate, correct or summarise it. Answer with one
JSON object: {"text": "..."}. If no message from the Supplier can be read, answer {"text": ""}.`;

export function userPrompt(text: string, c: ReplyContext): string {
  const weekday = WEEKDAYS[new Date(`${c.today}T00:00:00Z`).getUTCDay()];
  return `Today is ${weekday} ${c.today}.
We asked ${c.supplier} for ${c.quantity} ${c.unit} of ${c.item}.
Their reply:
"""
${text}
"""`;
}
