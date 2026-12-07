import { formatQuantity, formatSen, toSen } from "./format.js";
import { prepare, type PreparedMessage } from "./whatsapp.js";
import { dateIn, perUnitIn, WORDS, type MessageLanguage } from "./words.js";

type Supplier = { name: string; whatsapp: string };

/**
 * Asking for a lower unit price: the price comes from decideNext (a counter-offer), never from the model.
 * Written in the shop's language (`language`, English by default).
 */
export function counterOfferMessage(input: {
  shop: string;
  supplier: Supplier;
  item: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  /** YYYY-MM-DD */
  deliverOn: string;
  language?: MessageLanguage;
}): PreparedMessage {
  const lang = input.language ?? "en";
  const w = WORDS[lang];
  const text = [
    w.hello(input.supplier.name),
    w.counter(input.shop, formatQuantity(input.quantity, "Quantity"), input.unit, input.item, formatSen(toSen(input.unitPrice)), perUnitIn(lang, input.unit), dateIn(lang, input.deliverOn, "Delivery date")),
    w.thanks,
  ].join("\n\n");
  return prepare(input.supplier.whatsapp, text);
}

/**
 * One counter-offer for several items of the same quote (the negotiation loop, ticket real-shop/06): every
 * price comes from decideNext, never from the model. One item reads like `counterOfferMessage`.
 */
export function counterOffersMessage(input: {
  shop: string;
  supplier: Supplier;
  /** YYYY-MM-DD */
  deliverOn: string;
  lines: { item: string; unit: string; quantity: number; unitPrice: number }[];
  language?: MessageLanguage;
}): PreparedMessage {
  if (input.lines.length === 0) throw new Error("A counter-offer needs at least one item");
  if (input.lines.length === 1) return counterOfferMessage({ ...input, ...input.lines[0]! });
  const lang = input.language ?? "en";
  const w = WORDS[lang];
  const rows = input.lines.map((l) => w.counterLine(l.item, formatQuantity(l.quantity, `Quantity of ${l.item}`), l.unit, formatSen(toSen(l.unitPrice)), perUnitIn(lang, l.unit)));
  const text = [w.hello(input.supplier.name), w.counterMany(input.shop, dateIn(lang, input.deliverOn, "Delivery date")), rows.join("\n"), w.thanks].join("\n\n");
  return prepare(input.supplier.whatsapp, text);
}

/** Asking a Supplier for a quote with everything the comparison needs. */
export function quoteRequestMessage(input: {
  shop: string;
  supplier: Supplier;
  deliverOn: string;
  items: { item: string; quantity: number; unit: string }[];
  language?: MessageLanguage;
}): PreparedMessage {
  if (input.items.length === 0) throw new Error("A quote request needs at least one item");
  const lang = input.language ?? "en";
  const w = WORDS[lang];
  const rows = input.items.map((i) => `- ${i.item}: ${formatQuantity(i.quantity, `Quantity of ${i.item}`)} ${i.unit}`);
  const text = [
    w.hello(input.supplier.name),
    w.quoteIntro(input.shop, dateIn(lang, input.deliverOn, "Delivery date")),
    rows.join("\n"),
    w.quoteAsk,
    w.thanks,
  ].join("\n\n");
  return prepare(input.supplier.whatsapp, text);
}

/**
 * One polite reminder to a Supplier who has not answered our quote request or counter-offer for 12 hours (the
 * negotiation loop's chase). Written in the shop's language.
 */
export function chaseMessage(input: { shop: string; supplier: Supplier; deliverOn: string; language?: MessageLanguage }): PreparedMessage {
  const lang = input.language ?? "en";
  const w = WORDS[lang];
  const text = [w.hello(input.supplier.name), w.chase(input.shop, dateIn(lang, input.deliverOn, "Delivery date")), w.thanks].join("\n\n");
  return prepare(input.supplier.whatsapp, text);
}

/** Asking for free delivery or a discount on the whole order from one Supplier (compareOrder's total). */
export function combinedOrderMessage(input: {
  shop: string;
  supplier: Supplier;
  deliverOn: string;
  /** How many items the order holds. */
  items: number;
  total: number;
  ask: "free_delivery" | "discount";
  language?: MessageLanguage;
}): PreparedMessage {
  const lang = input.language ?? "en";
  const w = WORDS[lang];
  const text = [
    w.hello(input.supplier.name),
    w.combined(input.shop, input.items, formatSen(toSen(input.total)), dateIn(lang, input.deliverOn, "Delivery date")),
    input.ask === "free_delivery" ? w.free : w.discount,
    w.thanks,
  ].join("\n\n");
  return prepare(input.supplier.whatsapp, text);
}

/**
 * A price agreed after the order already went out (review r6, F1): a short message asking the Supplier
 * to invoice that line at the agreed price. It changes no quantity and orders nothing.
 */
export function priceConfirmationMessage(input: {
  shop: string;
  supplier: Supplier;
  /** The sent order, as named to the Supplier ("PO-0004"). */
  order: string;
  item: string;
  unit: string;
  unitPrice: number;
  language?: MessageLanguage;
}): PreparedMessage {
  const lang = input.language ?? "en";
  const w = WORDS[lang];
  const text = [
    w.hello(input.supplier.name),
    w.invoiceAt(input.shop, input.order, input.item, formatSen(toSen(input.unitPrice)), perUnitIn(lang, input.unit)),
    w.thanks,
  ].join("\n\n");
  return prepare(input.supplier.whatsapp, text);
}

/** Cancelling an order Stockvia placed without the Owner's Yes (ADR-0014, screen 46): the Owner taps Send. */
export function orderCancelMessage(input: { shop: string; supplier: Supplier; order: string; language?: MessageLanguage }): PreparedMessage {
  const w = WORDS[input.language ?? "en"];
  return prepare(input.supplier.whatsapp, [w.hello(input.supplier.name), w.cancelOrder(input.shop, input.order), w.thanks].join("\n\n"));
}

/** Stockvia read a price of theirs wrong on an order it placed (ADR-0014, screens 46 and 53): the shop pays what they quoted. */
export function misreadMessage(input: { shop: string; supplier: Supplier; order: string; language?: MessageLanguage }): PreparedMessage {
  const w = WORDS[input.language ?? "en"];
  return prepare(input.supplier.whatsapp, [w.hello(input.supplier.name), w.misread(input.shop, input.order), w.thanks].join("\n\n"));
}
