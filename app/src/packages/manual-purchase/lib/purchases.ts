import type { Session } from "../../db/index.js";
import { ordersFor } from "../../purchasing/orders.js";
import { manualOrderMessage } from "./message.js";
import { PAYMENT_WAYS, TRANSPORT_WAYS, type ManualChoices, type ManualLine, type ManualPurchase, type ManualPurchaseOptions, type ManualPurchases, type ManualState, type ManualTerms, type SendOutcome } from "./types.js";

const MAX_LINES = 60;
const MAX_QUANTITY = 100_000;
const MAX_PRICE = 1_000_000;
const MAX_TOTAL = 10_000_000;
/** supplier-chat keeps a message to 4,000 characters (Telegram's own limit is 4,096). */
const MAX_MESSAGE = 4_000;
/** A send claimed this long ago with no result (the server stopped mid-send) counts as unknown. */
const STALE_SEND_MS = 2 * 60_000;

const money = (value: number) => Math.round(value * 100) / 100;
const thousandths = (value: number) => Math.round(value * 1000) / 1000;
const isDay = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function wholeId(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new Error(`Unknown ${what}`);
  return value;
}

/** What was agreed, from outside: each field is absent, blank or one of the known values. */
function termsOf(value: unknown, today: string, saved: string | null = null): ManualTerms {
  const input = (value ?? {}) as Record<string, unknown>;
  const blank = (v: unknown) => v === undefined || v === null || v === "";
  const expectedOn = blank(input.expectedOn) ? null : input.expectedOn;
  // `saved`: the day already on the order. A late order keeps its past day while the Owner changes the rest (review r2, 5).
  if (expectedOn !== null && expectedOn !== saved && (!isDay(expectedOn) || expectedOn < today)) throw new Error("Pick an arrival day that is today or later, or leave it to be confirmed");
  const transport = blank(input.transport) ? null : input.transport;
  if (transport !== null && !TRANSPORT_WAYS.includes(transport as never)) throw new Error("Pick how the goods are transported, or leave it to be confirmed");
  const payment = blank(input.payment) ? null : input.payment;
  if (payment !== null && !PAYMENT_WAYS.includes(payment as never)) throw new Error("Pick how the order is paid, or leave it to be confirmed");
  const note = typeof input.note === "string" ? input.note.trim() : blank(input.note) ? "" : null;
  if (note === null || note.length > 500) throw new Error("Keep the note under 500 characters");
  return { expectedOn: expectedOn as string | null, transport: transport as ManualTerms["transport"], payment: payment as ManualTerms["payment"], note: note || null };
}

type Row = {
  id: number; supplier_id: number; supplier: string; telegram: boolean; state: ManualState; failure: string | null; order_id: number | null;
  placed_as: "telegram" | "recorded" | null; expected_on: string | null; transport: ManualTerms["transport"]; payment: ManualTerms["payment"];
  note: string | null; sending_since: string | Date | null; updated_at: string | Date; lead_days: number;
};

export function manualPurchasesFor(session: Session, o: ManualPurchaseOptions): ManualPurchases {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner can make or see manual purchases");
  };

  async function read(s: Session, where: string, params: unknown[] = []): Promise<(ManualPurchase & { leadDays: number })[]> {
    const rows = await s.query<Row>(
      `select m.id, m.supplier_id, s.name as supplier, s.lead_days, exists (select 1 from supplier_chats c where c.supplier_id = s.id) as telegram,
              m.state, m.failure, m.order_id, m.placed_as, m.expected_on::text as expected_on, m.transport, m.payment, m.note, m.sending_since, m.updated_at
       from manual_purchases m join suppliers s on s.id = m.supplier_id ${where} order by m.updated_at desc, m.id desc`, params);
    if (!rows.length) return [];
    const lines = await s.query<{ purchase_id: number; ingredient_id: number; item: string; unit: string; entered_as: "unit" | "case"; entered_quantity: string; entered_price: string; case_size: string }>(
      `select l.purchase_id, l.ingredient_id, coalesce((select p.name from products p where p.stock_item_id = i.id order by p.id limit 1), i.name) as item, i.unit,
              l.entered_as, l.entered_quantity, l.entered_price, l.case_size
       from manual_purchase_lines l join ingredients i on i.id = l.ingredient_id
       where l.purchase_id = any($1::bigint[]) order by l.position, l.id`, [rows.map((r) => Number(r.id))]);
    const stale = Date.parse(o.now()) - STALE_SEND_MS;
    return rows.map((r) => {
      const mine: ManualLine[] = lines.filter((l) => Number(l.purchase_id) === Number(r.id)).map((l) => {
        const quantity = Number(l.entered_quantity), price = Number(l.entered_price), caseSize = Number(l.case_size);
        return { ingredientId: Number(l.ingredient_id), item: l.item, unit: l.unit, enteredAs: l.entered_as, quantity, price, caseSize, units: thousandths(quantity * caseSize), amount: money(quantity * price) };
      });
      // A send that was claimed and never finished: nobody knows whether the message went out.
      const state: ManualState = r.state === "sending" && r.sending_since !== null && new Date(r.sending_since).getTime() < stale ? "unknown" : r.state;
      return {
        id: Number(r.id), supplierId: Number(r.supplier_id), supplier: r.supplier, telegram: r.telegram, state, failure: r.failure,
        orderId: r.order_id === null ? null : Number(r.order_id), placedAs: r.placed_as, expectedOn: r.expected_on, transport: r.transport, payment: r.payment, note: r.note,
        lines: mine, total: money(mine.reduce((sum, l) => sum + l.amount, 0)), updatedAt: new Date(r.updated_at).toISOString(), leadDays: Number(r.lead_days),
      };
    });
  }

  const view = ({ leadDays: _, ...purchase }: ManualPurchase & { leadDays: number }): ManualPurchase => purchase;

  async function one(s: Session, id: number) {
    const [purchase] = await read(s, `where m.id = $1`, [id]);
    if (!purchase) throw new Error("Unknown manual purchase");
    return purchase;
  }

  /** The purchase order of a manual purchase: lines in stock units, the total as agreed. Runs inside the caller's transaction. */
  async function place(tx: Session, purchase: ManualPurchase & { leadDays: number }, how: "telegram" | "recorded", sent: boolean): Promise<number> {
    const at = o.now();
    // No arrival day agreed yet: the Supplier's usual lead time stands in until the Owner fills it in.
    const deliverOn = purchase.expectedOn ?? addDays(o.today(), purchase.leadDays);
    const orders = ordersFor(tx);
    const orderId = await orders.place({
      supplierId: purchase.supplierId, neededFrom: deliverOn, deliverOn, at, total: purchase.total,
      lines: purchase.lines.map((l) => ({
        ingredientId: l.ingredientId, quantity: l.units, unitPrice: money(l.amount / l.units), lineTotal: l.amount,
        explanation: l.enteredAs === "case"
          ? `Manual purchase: ${l.quantity} case(s) of ${l.caseSize} ${l.unit} at RM ${l.price.toFixed(2)} per case`
          : `Manual purchase: ${l.quantity} ${l.unit} at RM ${l.price.toFixed(2)} per ${l.unit}`,
      })),
    });
    if (sent) await orders.markSent(orderId, { at });
    await tx.query(
      `update manual_purchases set state = 'placed', placed_as = $2, order_id = $3, failure = null, sending_since = null, updated_at = $4 where id = $1`,
      [purchase.id, how, orderId, at],
    );
    return orderId;
  }

  const settle = (id: number, state: "failed" | "unknown", failure: string | null) => session.query(
    `update manual_purchases set state = $2, failure = $3, sending_since = null, updated_at = $4 where id = $1 and state = 'sending'`,
    [id, state, failure?.slice(0, 500) || null, o.now()],
  );

  /** The rows a name means: the exact name first, else every row holding each of its words. */
  function named<T extends { name: string }>(rows: T[], query: string): T[] {
    const key = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
    const exact = rows.filter((row) => key(row.name) === key(query));
    if (exact.length) return exact;
    const words = key(query).split(" ").filter(Boolean);
    return words.length ? rows.filter((row) => words.every((word) => key(row.name).includes(word))) : [];
  }

  const api: ManualPurchases = {
    async choices(): Promise<ManualChoices> {
      ownerOnly();
      const [suppliers, items, prices] = await Promise.all([
        session.query<{ id: number; name: string; telegram: boolean; lead_days: number }>(
          `select s.id, s.name, s.lead_days, exists (select 1 from supplier_chats c where c.supplier_id = s.id) as telegram from suppliers s order by s.name`),
        session.query<{ id: number; name: string; category: string | null; unit: string; pack_size: string; default_supplier_id: number | null }>(
          `select i.id, coalesce(p.name, i.name) as name, p.category, i.unit, i.pack_size, i.default_supplier_id
           from ingredients i left join lateral (select name, category from products where stock_item_id = i.id order by id limit 1) p on true
           order by 2`),
        session.query<{ supplier_id: number; ingredient_id: number; unit_price: string }>(
          `select distinct on (supplier_id, ingredient_id) supplier_id, ingredient_id, unit_price from supplier_prices order by supplier_id, ingredient_id, quoted_on desc, id desc`),
      ]);
      return {
        suppliers: suppliers.map((s) => ({ id: Number(s.id), name: s.name, telegram: s.telegram, leadDays: Number(s.lead_days) })),
        items: items.map((i) => ({ ingredientId: Number(i.id), name: i.name, category: i.category, unit: i.unit, caseSize: Number(i.pack_size), defaultSupplierId: i.default_supplier_id === null ? null : Number(i.default_supplier_id) })),
        prices: Object.fromEntries(prices.map((p) => [`${Number(p.supplier_id)}:${Number(p.ingredient_id)}`, Number(p.unit_price)])),
      };
    },

    async drafts() {
      ownerOnly();
      return (await read(session, `where m.state <> 'placed'`)).map(view);
    },

    async get(id) {
      ownerOnly();
      return view(await one(session, wholeId(id, "manual purchase")));
    },

    async save(value, id) {
      ownerOnly();
      const input = (value ?? {}) as Record<string, unknown>;
      const supplierId = wholeId(input.supplierId, "Supplier");
      const terms = termsOf(input, o.today());
      const given = Array.isArray(input.lines) ? (input.lines as Record<string, unknown>[]) : [];
      if (!given.length) throw new Error("Add at least one item");
      if (given.length > MAX_LINES) throw new Error(`A purchase has at most ${MAX_LINES} items`);
      const existing = id === undefined || id === null ? null : wholeId(id, "manual purchase");
      return session.transaction(async (tx) => {
        if (!(await tx.query(`select 1 from suppliers where id = $1`, [supplierId])).length) throw new Error("Unknown Supplier");
        const ids = given.map((l) => wholeId(l?.ingredientId, "item"));
        if (new Set(ids).size !== ids.length) throw new Error("Each item goes on one line: change its quantity instead of adding it twice");
        const known = new Map((await tx.query<{ id: number; name: string; unit: string; pack_size: string }>(
          `select i.id, coalesce((select p.name from products p where p.stock_item_id = i.id order by p.id limit 1), i.name) as name, i.unit, i.pack_size
           from ingredients i where i.id = any($1::bigint[])`, [ids])).map((i) => [Number(i.id), i]));
        let total = 0;
        const lines = given.map((l, position) => {
          const item = known.get(ids[position]!);
          if (!item) throw new Error("Unknown item");
          const enteredAs = l.enteredAs === "case" ? "case" : l.enteredAs === "unit" ? "unit" : null;
          if (!enteredAs) throw new Error(`Enter ${item.name} by ${item.unit} or by case`);
          const packSize = Number(item.pack_size);
          if (enteredAs === "case" && !(packSize > 1)) throw new Error(`${item.name} has no case size: enter it by ${item.unit}`);
          const caseSize = enteredAs === "case" ? packSize : 1;
          const quantity = l.quantity, price = l.price;
          if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_QUANTITY || thousandths(quantity) !== quantity) throw new Error(`Enter a quantity above 0 for ${item.name}`);
          // Cases are whole, and so are pieces: half a tin cannot be ordered.
          if ((enteredAs === "case" || item.unit === "pcs") && !Number.isInteger(quantity)) throw new Error(`Enter a whole number for ${item.name}`);
          if (typeof price !== "number" || !Number.isFinite(price) || price < 0 || price > MAX_PRICE || money(price) !== price) throw new Error(`Enter the price of ${item.name} as an amount in RM`);
          total += money(quantity * price);
          return { ingredientId: ids[position]!, enteredAs, quantity, price, caseSize, position };
        });
        if (total > MAX_TOTAL) throw new Error(`A purchase is at most RM ${MAX_TOTAL.toLocaleString("en-MY")}`);
        const at = o.now();
        let purchaseId: number;
        if (existing === null) {
          const [row] = await tx.query<{ id: number }>(
            `insert into manual_purchases (supplier_id, expected_on, transport, payment, note, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $6) returning id`,
            [supplierId, terms.expectedOn, terms.transport, terms.payment, terms.note, at]);
          purchaseId = Number(row!.id);
        } else {
          // An edit makes it a plain draft again: what failed or was unclear belonged to the message as it was.
          const updated = await tx.query(
            `update manual_purchases set supplier_id = $2, expected_on = $3, transport = $4, payment = $5, note = $6, state = 'draft', failure = null, sending_since = null, updated_at = $7
             where id = $1 and (state in ('draft', 'failed', 'unknown') or (state = 'sending' and sending_since < $8)) returning id`,
            [existing, supplierId, terms.expectedOn, terms.transport, terms.payment, terms.note, at, new Date(Date.parse(at) - STALE_SEND_MS).toISOString()]);
          if (!updated.length) throw new Error("This purchase is being sent or is already ordered: it can no longer be edited");
          await tx.query(`delete from manual_purchase_lines where purchase_id = $1`, [existing]);
          purchaseId = existing;
        }
        for (const l of lines) {
          await tx.query(
            `insert into manual_purchase_lines (purchase_id, ingredient_id, entered_as, entered_quantity, entered_price, case_size, position) values ($1, $2, $3, $4, $5, $6, $7)`,
            [purchaseId, l.ingredientId, l.enteredAs, l.quantity, l.price, l.caseSize, l.position]);
        }
        return view(await one(tx, purchaseId));
      });
    },

    async draft(value) {
      ownerOnly();
      const request = (value ?? {}) as Record<string, unknown>;
      const asked = Array.isArray(request.items) ? (request.items as Record<string, unknown>[]) : [];
      if (!asked.length) throw new Error("Say which item and how many");
      const choices = await api.choices();
      const items = asked.map((line) => {
        const query = typeof line?.query === "string" ? line.query.trim().slice(0, 200) : "";
        const found = named(choices.items, query);
        if (!found.length) throw new Error(`No item you stock matches ${query || "that"}`);
        if (found.length > 1) throw new Error(`Which item do you mean by ${query}: ${found.slice(0, 6).map((i) => i.name).join(", ")}?`);
        return { item: found[0]!, quantity: line.quantity, enteredAs: line.by === "case" ? "case" as const : "unit" as const };
      });
      let supplier;
      if (typeof request.supplier === "string" && request.supplier.trim()) {
        const name = request.supplier.trim().slice(0, 120);
        const found = named(choices.suppliers, name);
        if (!found.length) throw new Error(`No Supplier is called ${name}`);
        if (found.length > 1) throw new Error(`Which Supplier do you mean: ${found.slice(0, 6).map((s) => s.name).join(", ")}?`);
        supplier = found[0]!;
      } else {
        supplier = choices.suppliers.find((s) => s.id === items[0]!.item.defaultSupplierId);
        if (!supplier) throw new Error(`Say which Supplier to buy ${items[0]!.item.name} from`);
      }
      const unpriced: string[] = [];
      const lines = items.map(({ item, quantity, enteredAs }) => {
        const perUnit = choices.prices[`${supplier.id}:${item.ingredientId}`];
        if (perUnit === undefined) unpriced.push(item.name);
        return { ingredientId: item.ingredientId, enteredAs, quantity, price: money((perUnit ?? 0) * (enteredAs === "case" ? item.caseSize : 1)) };
      });
      const purchase = await api.save({ supplierId: supplier.id, lines, expectedOn: request.expectedOn, note: request.note });
      return { purchase, unpriced };
    },

    async remove(id) {
      ownerOnly();
      // A send that was claimed and never finished reads as unknown (see `read`): it can be deleted like one.
      const removed = await session.query(
        `delete from manual_purchases where id = $1 and (state in ('draft', 'failed', 'unknown') or (state = 'sending' and sending_since < $2)) returning id`,
        [wholeId(id, "manual purchase"), new Date(Date.parse(o.now()) - STALE_SEND_MS).toISOString()]);
      if (!removed.length) throw new Error("This purchase is being sent or is already ordered: it cannot be deleted");
    },

    async send(id, options = {}): Promise<SendOutcome> {
      ownerOnly();
      const purchaseId = wholeId(id, "manual purchase");
      const at = o.now();
      const stale = new Date(Date.parse(at) - STALE_SEND_MS).toISOString();
      // Checked before anything is claimed: an order at RM 0 never goes to a Supplier by mistake (review D8), and a
      // message Telegram would refuse for its length fails here with the reason, not as "no answer" (N2).
      const before = await one(session, purchaseId);
      if (before.state !== "placed" && before.state !== "sending") {
        const free = before.lines.find((l) => l.price === 0);
        if (free) throw new Error(`Type the price of ${free.item} before sending it on Telegram`);
        if (manualOrderMessage(view(before), o.shop, o.language()).length > MAX_MESSAGE) throw new Error("This purchase is too long for one Telegram message: split it into two purchases");
      }
      // One claim per send: a second tap, a refresh or another tab finds it taken and sends nothing.
      const claimed = await session.query(
        `update manual_purchases m set state = 'sending', sending_since = $2, failure = null, updated_at = $2
         where m.id = $1 and exists (select 1 from supplier_chats c where c.supplier_id = m.supplier_id)
           and exists (select 1 from manual_purchase_lines l where l.purchase_id = m.id)
           and (m.state in ('draft', 'failed') or ($3::boolean and (m.state = 'unknown' or (m.state = 'sending' and m.sending_since < $4))))
         returning m.id`, [purchaseId, at, options.again === true, stale]);
      if (!claimed.length) {
        const now = await one(session, purchaseId);
        if (now.state === "placed") throw new Error("This purchase is already ordered");
        if (now.state === "sending") throw new Error("This purchase is being sent: wait a moment");
        if (now.state === "unknown") throw new Error("The last send got no answer: check the conversation with the Supplier first, then send again");
        if (!now.telegram) throw new Error(`${now.supplier} is not connected on Telegram: record the order as already ordered instead`);
        throw new Error("Add at least one item");
      }
      const purchase = await one(session, purchaseId);
      let sent;
      try {
        sent = await o.chat.send(purchase.supplierId, manualOrderMessage(view(purchase), o.shop, o.language()), "person");
      } catch {
        await settle(purchaseId, "unknown", null);
        return { status: "unknown" };
      }
      if (sent.status !== "sent") {
        // A message that only waits (the chat was unbound in between) must not go out later on its own.
        if (sent.status === "paused") await o.chat.cancelPaused(sent.id).catch(() => undefined);
        const reason = sent.failure ?? (sent.status === "paused" ? `${purchase.supplier} is not connected on Telegram` : "The message could not be sent");
        await settle(purchaseId, "failed", reason);
        return { status: "failed", reason };
      }
      try {
        const orderId = await session.transaction((tx) => place(tx, purchase, "telegram", true));
        return { status: "sent", orderId };
      } catch {
        // The message is out but the order was not saved: the Owner must look before anything is sent again.
        await settle(purchaseId, "unknown", "The message was sent, but the order could not be saved. Record it as already ordered.");
        return { status: "unknown" };
      }
    },

    async record(id) {
      ownerOnly();
      const purchaseId = wholeId(id, "manual purchase");
      return session.transaction(async (tx) => {
        // Locked first, so two taps (or a Send going on) cannot both make an order.
        const [row] = await tx.query<{ state: ManualState; sending_since: string | Date | null }>(`select state, sending_since from manual_purchases where id = $1 for update`, [purchaseId]);
        if (!row) throw new Error("Unknown manual purchase");
        if (row.state === "placed") throw new Error("This purchase is already ordered");
        if (row.state === "sending" && new Date(row.sending_since!).getTime() >= Date.parse(o.now()) - STALE_SEND_MS) throw new Error("This purchase is being sent: wait a moment");
        const purchase = await one(tx, purchaseId);
        if (!purchase.lines.length) throw new Error("Add at least one item");
        return { orderId: await place(tx, purchase, "recorded", true) };
      });
    },

    async ofOrder(orderId) {
      ownerOnly();
      const [purchase] = await read(session, `where m.order_id = $1`, [wholeId(orderId, "order")]);
      return purchase ? view(purchase) : null;
    },

    async setTerms(orderId, value) {
      ownerOnly();
      const order = wholeId(orderId, "order");
      await session.transaction(async (tx) => {
        const [row] = await tx.query<{ id: number; expected_on: string | null }>(`select id, expected_on::text as expected_on from manual_purchases where order_id = $1 for update`, [order]);
        if (!row) throw new Error("This order was not made by hand: its details cannot be changed here");
        const terms = termsOf(value, o.today(), row.expected_on);
        const [open] = await tx.query(`select 1 from purchase_orders where id = $1 and status in ('confirmed', 'sent')`, [order]);
        if (!open) throw new Error("This order is received or cancelled: its details can no longer change");
        // An arrival day already agreed stays unless a new one is given: clearing it would leave the order without one.
        const expectedOn = terms.expectedOn ?? row.expected_on;
        if (terms.expectedOn && terms.expectedOn !== row.expected_on) await ordersFor(tx).reschedule(order, terms.expectedOn);
        await tx.query(`update manual_purchases set expected_on = $2, transport = $3, payment = $4, note = $5, updated_at = $6 where id = $1`,
          [row.id, expectedOn, terms.transport, terms.payment, terms.note, o.now()]);
      });
    },
  };
  return api;
}
