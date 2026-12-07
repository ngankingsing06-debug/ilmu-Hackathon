import type { Session } from "../../db/index.js";

/**
 * The retrieval step: what the shop's records say that THIS Supplier may know, as text for the model.
 *
 * Only what is selected here can reach a Supplier, so what must stay inside the shop is simply never selected:
 * the Owner's price limits (agent_item_limits, round_offers.max_unit_price), why something is held, other
 * Suppliers' names and prices, stock, sales and draft orders. Every query below is bound to `supplierId`.
 */
const rm = (value: unknown) => `RM ${Number(value).toFixed(2)}`;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekday = (iso: string) => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
/** A day with its weekday ("2026-12-10 (Thursday)"): the model is never left to work out which weekday a date is. */
const day = (value: string | Date) => {
  const iso = value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
  return `${iso} (${weekday(iso)})`;
};
const qty = (value: unknown) => String(Number(value));
const po = (id: unknown) => `PO-${String(Number(id)).padStart(4, "0")}`;
/** Where a quote request stands, in words a Supplier may read (never the reason something is held). */
const REQUEST_STATUS: Record<string, string> = {
  asked: "we asked for your prices and are waiting for your reply",
  countered: "we sent you a counter-offer and are waiting for your answer",
  proposed: "we have your prices; the shop owner has not confirmed the order yet, so nothing is ordered",
  held: "the shop owner is looking at your reply; nothing is ordered yet",
  ordered: "ordered",
  declined: "the shop owner decided not to order this time",
};
const ORDER_STATUS: Record<string, string> = {
  confirmed: "confirmed by the shop owner; the order message is on its way to you",
  sent: "ordered, waiting for delivery",
  received: "delivered and received",
  cancelled: "cancelled",
};
const PAYMENT_STATUS: Record<string, string> = {
  waiting: "not paid yet", due: "not paid yet", submitting: "payment is being sent", submitted: "payment was sent to the bank and is being processed", paid: "paid",
};

/** Words of 3 letters or more in a message, for matching item names. */
const wordsOf = (text: string) => [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])];

export async function supplierFacts(session: Session, supplierId: number, { today, shop, message }: { today: string; shop: string; message: string }): Promise<string> {
  const [supplier] = await session.query<{ name: string; lead_days: number; delivers: boolean }>(`select name, lead_days, delivers from suppliers where id = $1`, [supplierId]);
  if (!supplier) throw new Error("No such Supplier");
  const [settings] = await session.query<{ business_name: string; address: string; phone: string }>(`select business_name, address, phone from shop_settings where id = 1`);
  const hours = await session.query<{ weekday: number; opens: string; closes: string }>(`select weekday, opens::text, closes::text from shop_hours order by weekday`);

  const lines: string[] = [`Today is ${day(today)}.`];
  lines.push("THE SHOP");
  lines.push(`- Name: ${shop}${settings?.business_name && settings.business_name !== shop ? ` (${settings.business_name})` : ""}`);
  lines.push(`- Delivery address: ${settings?.address || "not on record"}`);
  lines.push(`- Phone: ${settings?.phone || "not on record"}`);
  lines.push(`- Opening hours: ${hours.length ? hours.map((h) => `${WEEKDAYS[Number(h.weekday)]} ${h.opens.slice(0, 5)}-${h.closes.slice(0, 5)}`).join(", ") + " (closed on other days)" : "not on record"}`);
  lines.push(`YOU (${supplier.name})`);
  lines.push(`- ${supplier.delivers ? "You deliver to the shop." : "The shop arranges transport to collect from you."} The shop orders from you ${Number(supplier.lead_days)} day(s) ahead.`);

  // Their part of the newest quote request, with their own prices and our counter (both already said in this chat).
  const [request] = await session.query<{ id: number; status: string; opened_at: string | Date; order_id: number | null }>(
    `select rs.id, rs.status, r.opened_at, rs.order_id from round_suppliers rs join quote_rounds r on r.id = rs.round_id
     where rs.supplier_id = $1 order by rs.id desc limit 1`,
    [supplierId],
  );
  const requested = new Set<string>();
  if (request) {
    const offers = await session.query<{ item: string; unit: string; quantity: string; need_by: string | Date; first_offer: string | null; counter_price: string | null; offer: string | null; arrives_on: string | Date | null }>(
      `select i.name as item, i.unit, o.quantity, o.need_by, o.first_offer, o.counter_price, o.offer, o.arrives_on
       from round_offers o join ingredients i on i.id = o.ingredient_id where o.round_supplier_id = $1 order by i.name`,
      [request.id],
    );
    lines.push(`OUR LATEST QUOTE REQUEST TO YOU (sent ${day(request.opened_at)}): ${REQUEST_STATUS[request.status] ?? request.status}${request.order_id ? ` as ${po(request.order_id)}` : ""}.`);
    for (const o of offers) {
      requested.add(o.item);
      const said = [
        o.offer !== null ? `your price ${rm(o.offer)} per ${o.unit}` : o.first_offer !== null ? `your first price ${rm(o.first_offer)} per ${o.unit}` : "no price from you yet",
        o.counter_price !== null ? `our counter-offer ${rm(o.counter_price)}` : "",
        o.arrives_on ? `you said it arrives ${day(o.arrives_on)}` : "",
      ].filter(Boolean).join("; ");
      lines.push(`- ${o.item}: we want ${qty(o.quantity)} ${o.unit}, needed by ${day(o.need_by)}; ${said}.`);
    }
  } else {
    lines.push("OUR LATEST QUOTE REQUEST TO YOU: none on record.");
  }

  // Orders placed with them (never drafts: a draft is the shop's own plan).
  const orders = await session.query<{ id: number; status: string; deliver_on: string | Date; total: string | null; payment: string | null; paid_at: string | Date | null }>(
    `select o.id, o.status, o.deliver_on, o.total, p.status as payment, p.paid_at
     from purchase_orders o left join supplier_payments p on p.order_id = o.id
     where o.supplier_id = $1 and o.status <> 'draft' order by o.id desc limit 5`,
    [supplierId],
  );
  const ordered = new Set<string>();
  lines.push(orders.length ? "OUR ORDERS WITH YOU (newest first)" : "OUR ORDERS WITH YOU: none on record.");
  if (orders.length) {
    const orderLines = await session.query<{ order_id: number; item: string; unit: string; quantity: string; unit_price: string | null }>(
      `select l.order_id, i.name as item, i.unit, l.quantity, l.unit_price
       from purchase_order_lines l join ingredients i on i.id = l.ingredient_id
       where l.order_id = any($1::bigint[]) and l.quantity > 0 order by l.id`,
      [orders.map((o) => o.id)],
    );
    for (const o of orders) {
      const items = orderLines.filter((l) => Number(l.order_id) === Number(o.id));
      for (const l of items) ordered.add(l.item);
      const payment = o.status === "cancelled" ? "" : ` Payment: ${o.payment ? PAYMENT_STATUS[o.payment] ?? "not paid yet" : "not paid yet"}${o.paid_at ? ` on ${day(o.paid_at)}` : ""}.`;
      lines.push(`- ${po(o.id)}: ${ORDER_STATUS[o.status] ?? o.status}; delivery day ${day(o.deliver_on)}${o.total !== null ? `; total ${rm(o.total)}` : ""}.${payment}`);
      for (const l of items) lines.push(`  - ${l.item}: ${qty(l.quantity)} ${l.unit}${l.unit_price !== null ? ` at ${rm(l.unit_price)} each` : ""}`);
    }
  }

  // Items their message names: whether each is in the request or the orders above. Nothing about who else sells it.
  const words = wordsOf(message);
  if (words.length) {
    const items = await session.query<{ name: string }>(`select name from ingredients order by name`);
    const named = items.filter((i) => words.some((w) => wordsOf(i.name).includes(w))).slice(0, 8);
    if (named.length) {
      lines.push("ITEMS YOUR MESSAGE NAMES (the shop's own names)");
      for (const i of named) {
        const where = [requested.has(i.name) ? "in our latest quote request to you" : "", ordered.has(i.name) ? "in our orders with you above" : ""].filter(Boolean).join(" and ");
        lines.push(`- ${i.name}: ${where || "not in our latest request to you or in the orders above; whether the shop wants it from you is the shop owner's decision"}.`);
      }
    }
  }
  return lines.join("\n").slice(0, 8_000);
}
