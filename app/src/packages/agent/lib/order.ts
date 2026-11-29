import { formatDate, formatQuantity } from "./format.js";
import { prepare, type PreparedMessage } from "./whatsapp.js";

/**
 * The order the agent prepares for one Supplier: every line on its own row ("- Flour: 50 kg"),
 * the bakery, and the day the Delivery is wanted. It never contains prices.
 * Throws when there are no lines, a quantity is not a positive number, `deliverOn` is not a
 * real YYYY-MM-DD date, or the Supplier's WhatsApp number is not valid for `whatsappLink`.
 */
export function orderMessage(input: {
  bakery: string;
  supplier: { name: string; whatsapp: string };
  /** YYYY-MM-DD */
  deliverOn: string;
  lines: { ingredient: string; quantity: number; unit: string }[];
  /** Free text from the Owner, shown after the lines. Left out when blank. */
  note?: string;
}): PreparedMessage {
  if (input.lines.length === 0) {
    throw new Error("An order needs at least one line");
  }
  const rows = input.lines.map(
    (line) => `- ${line.ingredient}: ${formatQuantity(line.quantity, `Quantity of ${line.ingredient}`)} ${line.unit}`,
  );
  const note = input.note?.trim();
  const paragraphs = [
    `Hello ${input.supplier.name},`,
    `This is ${input.bakery}. We would like to order the following for delivery on ${formatDate(input.deliverOn, "Delivery date")}:`,
    rows.join("\n"),
    ...(note ? [`Note: ${note}`] : []),
    "Please confirm that you can deliver. Thank you.",
  ];
  return prepare(input.supplier.whatsapp, paragraphs.join("\n\n"));
}
