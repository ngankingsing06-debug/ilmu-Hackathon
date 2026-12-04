import { formatDate, formatQuantity, formatSen, toSen } from "./format.js";
import { prepare, type PreparedMessage } from "./whatsapp.js";
import { dateIn, perUnitIn, WORDS, type MessageLanguage } from "./words.js";

/**
 * The order the agent prepares for one Supplier: every line on its own row ("- Flour: 50 kg"),
 * the bakery, and the day the Delivery is wanted. Its lines carry prices only with `withPrices` (a shop
 * that orders from the Suppliers' quotes: "- Chocolate: 8 pcs × RM 17.30", review r4); prices agreed in
 * a negotiation today (`agreed`) are confirmed in one sentence.
 * Throws when there are no lines, a quantity is not a positive number, `deliverOn` is not a
 * real YYYY-MM-DD date, or the Supplier's WhatsApp number is not valid for `whatsappLink`.
 * Written in the shop's language (`language`, English by default).
 */
export function orderMessage(input: {
  bakery: string;
  supplier: { name: string; whatsapp: string };
  /** YYYY-MM-DD */
  deliverOn: string;
  lines: { ingredient: string; quantity: number; unit: string; unitPrice?: number | null }[];
  /** Show each line's unit price (when it has one). */
  withPrices?: boolean;
  /** An add-on to an order sent to this Supplier earlier today (review r5, R5-2): says so first. */
  addOn?: boolean;
  /** Free text from the Owner, shown after the lines. Left out when blank. */
  note?: string;
  /** Unit prices the Supplier agreed to in a negotiation (decideNext accepted them). */
  agreed?: { ingredient: string; unitPrice: number; unit: string; deliverOn?: string }[];
  language?: MessageLanguage;
}): PreparedMessage {
  if (input.lines.length === 0) {
    throw new Error("An order needs at least one line");
  }
  const lang = input.language ?? "en";
  const w = WORDS[lang];
  const rows = input.lines.map(
    (line) => `- ${line.ingredient}: ${formatQuantity(line.quantity, `Quantity of ${line.ingredient}`)} ${line.unit}`
      + (input.withPrices && line.unitPrice != null ? ` × ${formatSen(toSen(line.unitPrice))}` : ""),
  );
  const note = input.note?.trim();
  formatDate(input.deliverOn, "Delivery date");
  const paragraphs = [
    w.hello(input.supplier.name),
    (input.addOn ? w.addOnIntro : w.orderIntro)(input.bakery, dateIn(lang, input.deliverOn, "Delivery date")),
    rows.join("\n"),
    ...(input.agreed?.length
      ? [w.agreed(input.agreed.map((a) => a.deliverOn
        // Agreed with a later delivery than first asked: the day is part of the deal (review r5, R5-1).
        ? w.agreedItemOn(a.ingredient, formatSen(toSen(a.unitPrice)), perUnitIn(lang, a.unit), dateIn(lang, a.deliverOn, "Agreed delivery date"))
        : w.agreedItem(a.ingredient, formatSen(toSen(a.unitPrice)), perUnitIn(lang, a.unit))))]
      : []),
    ...(note ? [w.note(note)] : []),
    w.confirm,
  ];
  return prepare(input.supplier.whatsapp, paragraphs.join("\n\n"));
}
