import { formatDate, formatQuantity } from "./format.js";
import { prepare, type PreparedMessage } from "./whatsapp.js";

/** How the Owner asks for each remedy, in words a Supplier reads on a phone. */
const REMEDY_REQUEST = {
  replace: "Please send a replacement for this quantity.",
  refund: "Please arrange a refund for this quantity.",
  credit: "Please give us a credit against the next invoice for this quantity.",
} as const;

/**
 * The Return the agent prepares for a Supplier: which ingredient, how much, why, which
 * Delivery (by date, plus the invoice reference when there is one) and the remedy the Owner
 * chose. A wa.me link cannot carry a photo: with `photoLink` (a signed link to the kept photo) the
 * text shows it; without one it says the Owner sends the photo separately.
 * Throws when the quantity is not a positive number, `deliveredOn` is not a real YYYY-MM-DD
 * date, or the Supplier's WhatsApp number is not valid for `whatsappLink`.
 */
export function returnMessage(input: {
  bakery: string;
  supplier: { name: string; whatsapp: string };
  ingredient: string;
  quantity: number;
  unit: string;
  reason: string;
  /** YYYY-MM-DD */
  deliveredOn: string;
  remedy: "replace" | "refund" | "credit";
  invoiceRef?: string;
  photoLink?: string;
}): PreparedMessage {
  const invoiceRef = input.invoiceRef?.trim();
  const delivery = `your delivery on ${formatDate(input.deliveredOn, "Delivery date")}${invoiceRef ? ` (invoice ${invoiceRef})` : ""}`;
  const text = [
    `Hello ${input.supplier.name},`,
    `This is ${input.bakery}. Some items from ${delivery} were not in good condition, and we would like to return them.`,
    [
      `Item: ${input.ingredient}`,
      `Quantity: ${formatQuantity(input.quantity, `Quantity of ${input.ingredient}`)} ${input.unit}`,
      `Reason: ${input.reason}`,
    ].join("\n"),
    input.photoLink ? `Photo: ${input.photoLink}` : "I will send a photo in a separate message.",
    `${REMEDY_REQUEST[input.remedy]} Thank you.`,
  ].join("\n\n");
  return prepare(input.supplier.whatsapp, text);
}
