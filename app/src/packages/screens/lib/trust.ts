/**
 * The trust ladder's screens (ticket real-shop/19, ADR-0014; design pic/stockvia-shop-9-trust-and-waste.png 44, 45,
 * 47 and 53): each Supplier's count and level, the week's total of Stockvia's own orders, and the delivery check of
 * an order placed without the Yes: what the Supplier wrote (W), what Stockvia read and ordered (R) and the delivery
 * note (D), side by side. Every rule is the trust-ladder package's; this file gathers and checks. Owner only.
 */
import { misreadMessage, priceConfirmationMessage, type MessageLanguage } from "../../agent/index.js";
import { OWNER, type Db } from "../../db/index.js";
import type { QuoteReader } from "../../quote-reader/index.js";
import { chatQuoteReader } from "../../setup/reply-reader.js";
import { stopSwitchFor } from "../../stop-switch/index.js";
import { deliveryVerdict, trustLadderFor, type DeliveryVerdict, type TrustStanding } from "../../trust-ladder/index.js";

export interface TrustContext {
  db: Db;
  now: () => string;
  today: () => string;
  shop: string;
  reader: QuoteReader;
  whatsappBusiness: boolean;
  /** The Telegram bot is connected: a bound chat is a channel Stockvia sends on itself (review r1, N-4). */
  telegram?: boolean;
  language: () => Promise<MessageLanguage>;
}

export interface DeliveryCheckLine {
  ingredientId: number;
  item: string;
  unit: string;
  orderedQuantity: number;
  /** What came (Staff's or the Owner's booking-in); the ordered quantity until it is booked in. */
  arrivedQuantity: number;
  /** R: what Stockvia read and ordered, RM per unit. */
  ordered: number;
  /** W: the price their words give for it, read by Stockvia's own code reader; null when none. */
  written: number | null;
  /**
   * D: before the check, the delivery note's price recorded at booking-in (null when none was read: the Owner types
   * it, never R); after it, what was checked.
   */
  delivered: number | null;
  /** Before the check: pre-selected from W, R and D (null without D, or when they do not tell). After: the Owner's choice. */
  verdict: DeliveryVerdict | null;
}

export interface DeliveryCheck {
  orderId: number;
  /** "PO-0412". */
  number: string;
  supplierId: number;
  supplier: string;
  placedBy: "owner" | "agent";
  deliverOn: string;
  /** Their messages in the round, oldest first: the words beside the note. */
  words: { text: string; at: string }[];
  lines: DeliveryCheckLine[];
  /** Checked before (once per order). */
  checked: boolean;
  /** Why it cannot be checked (not booked in yet, cancelled); null when it can be, or was. */
  refusal: string | null;
  /** After the check: a message ready for the Owner to send (read wrong, or a price to invoice as agreed), also when opened again. */
  message: { supplierId: number; text: string } | null;
}

export interface DeliveryCheckInput {
  lines: { ingredientId: unknown; delivered: unknown; arrived?: unknown; written?: unknown; verdict?: unknown }[];
}

const code = (id: number) => `PO-${String(id).padStart(4, "0")}`;
const dateOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const money = (n: number) => Math.round(n * 100) / 100;
const same = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) < 0.005;
const price = (v: unknown, what: string): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(/^RM\s*/i, "")) : NaN;
  if (!(Number.isFinite(n) && n > 0 && n <= 100_000)) throw new Error(`Enter ${what} in RM`);
  return money(n);
};

export async function trustOf(ctx: TrustContext) {
  const o = ctx.db.as(OWNER);
  const ladder = trustLadderFor(o, { now: ctx.now, whatsappBusiness: ctx.whatsappBusiness, telegram: ctx.telegram });
  const [suppliers, week, limit, automatic] = await Promise.all([
    ladder.list(),
    ladder.week(),
    o.query<{ max: string | null }>(`select max_order_total as max from agent_settings where id = 1`),
    stopSwitchFor(o).automatic(),
  ]);
  const max = limit[0]?.max;
  // Allowed first, then the ones that may be allowed, then by count (screen 44).
  const rank = (s: TrustStanding) => (s.allowed ? 0 : s.canAllow ? 1 : 2);
  return {
    suppliers: suppliers.sort((a, b) => rank(a) - rank(b) || b.inARow - a.inARow || a.supplier.localeCompare(b.supplier)),
    week, maxOrderTotal: max === null || max === undefined ? null : Number(max), automatic,
  };
}

async function load(ctx: TrustContext, orderId: number): Promise<Omit<DeliveryCheck, "message">> {
  const o = ctx.db.as(OWNER);
  const [order] = await o.query<{ id: number; supplier_id: number; name: string; placed_by: "owner" | "agent"; deliver_on: string | Date; confirmed_at: string | Date | null; status: string }>(
    `select po.id, po.supplier_id, s.name, po.placed_by, po.deliver_on, po.confirmed_at, po.status from purchase_orders po join suppliers s on s.id = po.supplier_id where po.id = $1`,
    [orderId],
  );
  if (!order) throw new Error("Unknown order");
  // A line without an ordered price has no R to check against: it is left out (review r2, 15a).
  const lines = await o.query<{ ingredient_id: number; item: string; unit: string; quantity: string; unit_price: string | null }>(
    `select l.ingredient_id, i.name as item, i.unit, l.quantity, l.unit_price from purchase_order_lines l join ingredients i on i.id = l.ingredient_id
     where l.order_id = $1 and l.unit_price is not null and l.unit_price > 0 order by i.name`,
    [orderId],
  );
  // The reading the order was placed on, per item: W when their words give the reader nothing (review r2, 4).
  const placedOn = await o.query<{ ingredient_id: number; offer: string | null; first_offer: string | null }>(
    `select ro.ingredient_id, ro.offer, ro.first_offer from round_offers ro join round_suppliers rs on rs.id = ro.round_supplier_id where rs.order_id = $1`,
    [orderId],
  );
  // What was booked in, and the delivery note's price per unit read at receiving (Owner only).
  const arrived = await o.query<{ ingredient_id: number; delivered: string | null; noted: string | null }>(
    `select dl.ingredient_id, sum(dl.delivered_quantity) as delivered, max(dl.unit_price) as noted from delivery_lines dl join deliveries d on d.id = dl.delivery_id
     where d.purchase_order_id = $1 group by dl.ingredient_id`,
    [orderId],
  );
  const [booked] = await o.query(`select 1 from deliveries where purchase_order_id = $1 and status = 'closed' limit 1`, [orderId]);
  const checks = await o.query<{ ingredient_id: number; written: string | null; ordered: string; delivered: string; arrived_quantity: string; verdict: DeliveryVerdict }>(
    `select ingredient_id, written, ordered, delivered, arrived_quantity, verdict from delivery_checks where order_id = $1`,
    [orderId],
  );
  // Their words in the round that led to this order: from its opening to the order.
  const words = await o.query<{ body: string; at: string | Date }>(
    `select m.body, m.at from supplier_messages m
     join round_suppliers rs on rs.supplier_id = m.supplier_id and rs.order_id = $1
     join quote_rounds q on q.id = rs.round_id
     where m.direction = 'in' and m.body is not null and m.at >= q.opened_at and m.at <= coalesce($2::timestamptz, now()) order by m.at, m.id`,
    [orderId, order.confirmed_at],
  );
  const text = words.map((w) => w.body).join("\n");
  const codeReader = chatQuoteReader(o);
  const out: DeliveryCheckLine[] = [];
  for (const l of lines) {
    const check = checks.find((c) => Number(c.ingredient_id) === Number(l.ingredient_id));
    let written: number | null = check ? (check.written === null ? null : Number(check.written)) : null;
    if (!check && text.trim()) {
      // W is read again by Stockvia's own code reader (through the Supplier's own item names), independent of the
      // reading the order was placed on.
      const read = await codeReader.read(text, { supplier: order.name, item: l.item, unit: l.unit, quantity: Number(l.quantity), today: ctx.today(), alone: lines.length === 1 }).catch(() => null);
      written = read?.ok ? read.reading.unitPrice : null;
    }
    if (!check && written === null) {
      // Nothing read: the price Stockvia read from them when the order was agreed. The Owner may correct it.
      const was = placedOn.find((p) => Number(p.ingredient_id) === Number(l.ingredient_id));
      written = was?.offer != null ? Number(was.offer) : was?.first_offer != null ? Number(was.first_offer) : null;
    }
    const came = arrived.find((a) => Number(a.ingredient_id) === Number(l.ingredient_id));
    // R as ordered: kept with the check (a "read wrong" corrects the order's price to what they wrote).
    const ordered = check ? Number(check.ordered) : Number(l.unit_price);
    const arrivedQuantity = check ? Number(check.arrived_quantity) : came?.delivered !== null && came?.delivered !== undefined ? Number(came.delivered) : Number(l.quantity);
    const noted = came?.noted === null || came?.noted === undefined ? null : Number(came.noted);
    const delivered = check ? Number(check.delivered) : noted;
    out.push({
      ingredientId: Number(l.ingredient_id), item: l.item, unit: l.unit, orderedQuantity: Number(l.quantity), arrivedQuantity, ordered, written, delivered,
      verdict: check ? check.verdict : delivered === null ? null : deliveryVerdict({ written, ordered, delivered, orderedQuantity: Number(l.quantity), arrivedQuantity }),
    });
  }
  const checked = checks.length > 0;
  const refusal = checked ? null
    : order.status === "cancelled" ? "This order is cancelled: there is nothing to check"
    : !booked ? "Book this delivery in first, then check it"
    : null;
  return {
    orderId: Number(order.id), number: code(Number(order.id)), supplierId: Number(order.supplier_id), supplier: order.name, placedBy: order.placed_by,
    deliverOn: dateOf(order.deliver_on), words: words.map((w) => ({ text: w.body, at: new Date(w.at).toISOString() })), lines: out, checked, refusal,
  };
}

/**
 * The message the check made ready, from its kept verdicts (review r1, I-1: the page after Confirm shows it again):
 * read wrong → the apology; changed at another price → the agreed price to invoice; matched → none.
 */
async function messageOf(ctx: TrustContext, check: Omit<DeliveryCheck, "message">): Promise<DeliveryCheck["message"]> {
  if (!check.checked) return null;
  const o = ctx.db.as(OWNER);
  const language = await ctx.language();
  const supplier = { name: check.supplier, whatsapp: (await o.query<{ whatsapp: string | null }>(`select whatsapp from suppliers where id = $1`, [check.supplierId]))[0]?.whatsapp ?? "" };
  if (check.lines.some((l) => l.verdict === "read_wrong")) {
    return { supplierId: check.supplierId, text: misreadMessage({ shop: ctx.shop, supplier, order: check.number, language }).text };
  }
  const priced = check.lines.find((l) => l.verdict === "changed" && l.delivered !== null && Math.abs(l.delivered - l.ordered) >= 0.005);
  if (!priced) return null;
  return {
    supplierId: check.supplierId,
    text: priceConfirmationMessage({ shop: ctx.shop, supplier, order: check.number, item: priced.item, unit: priced.unit, unitPrice: priced.ordered, language }).text,
  };
}

export async function deliveryCheckOf(ctx: TrustContext, orderId: number): Promise<DeliveryCheck> {
  const check = await load(ctx, orderId);
  return { ...check, message: await messageOf(ctx, check) };
}

/**
 * The Owner's choice per line (screen 53). Matched everywhere: one more reading right. Any "read wrong": back to 0,
 * the shop pays what they wrote (the order's price is corrected while nothing is paid yet), and a message is ready.
 * "Changed or sent less": the count is kept, and a message asking for the agreed price is ready. Once per order.
 */
export async function recordDeliveryCheck(ctx: TrustContext, orderId: number, input: DeliveryCheckInput): Promise<DeliveryCheck> {
  const before = await load(ctx, orderId);
  if (before.checked) throw new Error("This delivery is checked already");
  if (before.refusal) throw new Error(before.refusal);
  const rows = Array.isArray(input?.lines) ? input.lines : [];
  const decided = before.lines.map((line) => {
    const given = rows.find((r) => Number(r.ingredientId) === line.ingredientId);
    // D is the delivery note's: typed, or read at booking-in. Never the order's own price (review r1, I-3).
    const typed = given && given.delivered !== undefined && given.delivered !== null && given.delivered !== "" ? given.delivered : line.delivered;
    if (typed === null) throw new Error(`Enter the delivery note's price of ${line.item}`);
    const delivered = price(typed, `the delivery note's price of ${line.item}`);
    const arrived = given?.arrived === undefined || given.arrived === null || given.arrived === "" ? line.arrivedQuantity : Number(given.arrived);
    if (!(Number.isFinite(arrived) && arrived >= 0 && arrived <= 100_000)) throw new Error(`Enter how many ${line.item} came`);
    const written = given?.written === undefined || given.written === null || given.written === "" ? line.written : price(given.written, `the price they wrote for ${line.item}`);
    const suggested = deliveryVerdict({ written, ordered: line.ordered, delivered, orderedQuantity: line.orderedQuantity, arrivedQuantity: arrived });
    const chosen = given?.verdict ?? suggested ?? null;
    if (chosen !== "matched" && chosen !== "read_wrong" && chosen !== "changed") throw new Error(`${line.item}: choose "Stockvia read it wrong" or "they changed it or sent less"`);
    // "Read wrong" only when the note says what they wrote and Stockvia read something else (D = W ≠ R, review r2, 11).
    if (chosen === "read_wrong" && same(delivered, line.ordered)) throw new Error(`${line.item}: the note matches the order, so Stockvia did not read it wrong`);
    if (chosen === "read_wrong" && !(written !== null && same(delivered, written))) throw new Error(`${line.item}: "read wrong" needs the note to match what they wrote. Type the price they wrote`);
    // "Matched" only when the note and the order agree and everything came.
    if (chosen === "matched" && suggested !== "matched") throw new Error(`${line.item}: the delivery differs from the order, so choose what happened`);
    return { line, delivered, arrived, written, verdict: chosen as DeliveryVerdict };
  });
  const o = ctx.db.as(OWNER);
  const ladder = trustLadderFor(o, { now: ctx.now, whatsappBusiness: ctx.whatsappBusiness, telegram: ctx.telegram });
  const at = ctx.now();
  // The ladder's last check is dated by the delivery (review r2, 12).
  const [received] = await o.query<{ at: string | Date }>(`select max(received_at) as at from deliveries where purchase_order_id = $1 and status = 'closed'`, [orderId]);
  const deliveredAt = received?.at ? new Date(received.at).toISOString() : at;
  try {
  await o.transaction(async (tx) => {
    // One check per order, also when two confirms arrive together (review r2, 10).
    await tx.query(`select id from purchase_orders where id = $1 for update`, [orderId]);
    const [already] = await tx.query(`select 1 from delivery_checks where order_id = $1 limit 1`, [orderId]);
    if (already) throw new Error("This delivery is checked already");
    for (const d of decided) {
      await tx.query(
        `insert into delivery_checks (order_id, ingredient_id, written, ordered, delivered, ordered_quantity, arrived_quantity, verdict, at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [orderId, d.line.ingredientId, d.written, d.line.ordered, d.delivered, d.line.orderedQuantity, d.arrived, d.verdict, at],
      );
    }
    // Read wrong: the Supplier's own price is what is owed. Corrected on the order while nothing is paid or due yet.
    const wrong = decided.filter((d) => d.verdict === "read_wrong");
    const [payment] = await tx.query(`select 1 from supplier_payments where order_id = $1`, [orderId]);
    if (wrong.length && !payment) {
      for (const d of wrong) await tx.query(`update purchase_order_lines set unit_price = $3 where order_id = $1 and ingredient_id = $2`, [orderId, d.line.ingredientId, d.delivered]);
      await tx.query(`update purchase_orders set total = (select round(coalesce(sum(quantity * unit_price), 0), 2) from purchase_order_lines where order_id = $1) - discount where id = $1`, [orderId]);
    }
  });
  } catch (e) {
    // The unique key is the last guard: its words are the database's, never shown (review r2, 10).
    if (e instanceof Error && /duplicate key|delivery_checks_order_id_ingredient_id_key/.test(e.message)) throw new Error("This delivery is checked already");
    throw e;
  }
  const wrong = decided.filter((d) => d.verdict === "read_wrong");
  const changed = decided.filter((d) => d.verdict === "changed");
  if (wrong.length) {
    await ladder.readWrong(before.supplierId, {
      reason: wrong.map((d) => `${d.line.item} read wrong: RM ${d.delivered.toFixed(2)}, was RM ${d.line.ordered.toFixed(2)}`).join("; "),
    });
    await ladder.checked(before.supplierId, "read_wrong", deliveredAt);
  } else if (changed.length) {
    await ladder.checked(before.supplierId, "changed", deliveredAt);
  } else {
    // One more reading right, for an order placed without the Yes. An order the Owner said Yes to was counted by
    // that Yes: its matching delivery does not count it twice (review r1, I-2).
    if (before.placedBy === "agent") await ladder.confirmed(before.supplierId, { reason: `Delivery of ${before.number} matched its order`, by: "person" });
    await ladder.checked(before.supplierId, "matched", deliveredAt);
  }
  return deliveryCheckOf(ctx, orderId);
}
