import { chaseMessage, counterOffersMessage, misreadMessage, orderCancelMessage, orderMessage, quoteRequestMessage, type MessageLanguage } from "../../agent/index.js";
import { stopSwitchFor } from "../../stop-switch/index.js";
import { agentEventsFor, type NewAgentEvent } from "../../agent-events/index.js";
import type { Session } from "../../db/index.js";
import { purchasingAssistantFor } from "../../purchasing/assistant.js";
import { ordersFor } from "../../purchasing/orders.js";
import type { QuoteReader, QuoteReading } from "../../quote-reader/index.js";
import type { SentMessage, SupplierChat } from "../../supplier-chat/index.js";
import { mayOrderAlone, roundClosed, trustLadderFor } from "../../trust-ladder/index.js";
import { decideOffer, type Decision } from "./decide.js";
import type { HoldKind, NegotiationLoop, OfferLine, OfferStatus, ReadyToOrder, RoundInput, RoundNote, StartResult, SupplierOrder, SupplierOrderStatus } from "./types.js";

export interface LoopOptions {
  /** The Supplier chat on the shop's channel (its `send` is where the stop switch is checked). */
  chat: SupplierChat;
  /** Reads a reply into numbers (ILMU, or the stand-in that reads nothing and asks the Owner to type). */
  reader: QuoteReader;
  /** The store's clock: a time with its zone ("2026-12-05T09:00:00+08:00"). */
  now: () => string;
  /** Today in the shop's time zone (YYYY-MM-DD). */
  today: () => string;
  shop: string;
  language: () => MessageLanguage;
  /**
   * The reader is the deterministic chat reader (no ILMU): the first reply it reads from a Supplier is held for
   * the Owner to check, whatever the prices (build review round 1, gap 5).
   */
  holdFirstRead?: boolean;
  /**
   * Hold a price whose reply does not say whether it includes SST (spec holds; default on). Off for a shop
   * whose Suppliers' prices are all SST-inclusive or exempt: a decision for the Owner (quote reader v2).
   */
  sstHold?: boolean;
  /** The WhatsApp Business adapter is connected: a Supplier with a number is reached by Stockvia itself (ADR-0014). */
  whatsappBusiness?: boolean;
  /** The Telegram bot is connected (default true); without it a bound chat only gets prepared messages. */
  telegram?: boolean;
}

const money = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const dateOf = (v: unknown) => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const iso = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).toISOString());
const rm = (n: number) => `RM ${n.toFixed(2)}`;
const WAITING: SupplierOrderStatus[] = ["asked", "countered"];
/** In `round_suppliers.hold_values` of a proposed order: it was agreed while the stop switch was off. */
const AGREED_WHILE_STOPPED = "agreedWhileStopped";
/** The 12-hour reminder goes only in shop hours, 9:00 to 18:59 in the shop's clock. */
const CHASE_FROM_HOUR = 9;
const CHASE_UNTIL_HOUR = 19;
type ReadItem = { unitPrice: number | null; arrivesOn: string | null; failure: string | null; reading: QuoteReading | null };

type OfferRow = {
  id: number; ingredient_id: number; item: string; unit: string; quantity: string; need_by: string | Date; max_unit_price: string; first_offer: string | null;
  counter_price: string | null; offer: string | null; arrives_on: string | Date | null; status: OfferStatus; hold_kind: HoldKind | null; hold_reason: string | null;
  hold_values: Record<string, string | number>;
};
type RoundSupplierRow = {
  id: number; round_id: number; supplier_id: number; supplier: string; whatsapp: string; status: SupplierOrderStatus; hold_reason: string | null;
  hold_values: Record<string, string | number>; read_through: string; version: number; order_id: number | null; decided_at: string | null;
  need_by: string | Date; chat_id: string | null; order_message_id: number | null; order_paused_id: number | null;
  counted: "confirmed" | "corrected" | "skipped" | null;
};

/** Placing it would take Stockvia's own orders this week past the weekly total (checked under a lock). */
class OverWeeklyTotal extends Error {
  constructor(readonly total: number, readonly spent: number, readonly cap: number) {
    super("Over the weekly total");
  }
}

export function loopOn(session: Session, o: LoopOptions): NegotiationLoop {
  const log = (s: Session, event: Omit<NewAgentEvent, "at">) => agentEventsFor(s).record({ ...event, at: o.now() });
  const ladder = () => trustLadderFor(session, { now: o.now, whatsappBusiness: o.whatsappBusiness, telegram: o.telegram });
  /**
   * One reply is one reading (ADR-0014): a Supplier's part of a round counts once on the ladder. Confirmed: +1;
   * corrected ("read wrong"): back to 0, also after it was confirmed; skipped: no reading to count.
   */
  async function count(rs: { id: number; supplier_id: number; supplier: string }, outcome: "confirmed" | "corrected" | "skipped", reason: string) {
    const [claimed] = await session.query(
      `update round_suppliers set counted = $2 where id = $1 and (counted is null or ($2 = 'corrected' and counted <> 'corrected')) returning id`,
      [rs.id, outcome],
    );
    if (!claimed) return;
    if (outcome === "confirmed") await ladder().confirmed(Number(rs.supplier_id), { reason, by: "person" });
    if (outcome === "corrected") await ladder().readWrong(Number(rs.supplier_id), { reason });
  }
  /** A note keeps the newest message of the conversation at that moment, so screens place it right after that message. */
  const note = (s: Session, roundSupplierId: number, kind: RoundNote["kind"], detail: Record<string, unknown>) =>
    s.query(
      `insert into round_notes (round_supplier_id, at, kind, detail)
       select $1, $2, $3, $4::jsonb || jsonb_build_object('after', coalesce((select max(m.id) from supplier_messages m where m.supplier_id = rs.supplier_id), 0))
       from round_suppliers rs where rs.id = $1`,
      [roundSupplierId, o.now(), kind, JSON.stringify(detail)],
    );

  async function part(s: Session, id: number): Promise<RoundSupplierRow> {
    const [row] = await s.query<RoundSupplierRow>(
      `select rs.id, rs.round_id, rs.supplier_id, s.name as supplier, s.whatsapp, rs.status, rs.hold_reason, rs.hold_values, rs.read_through, rs.version,
              rs.order_id, rs.decided_at, r.need_by, c.chat_id, rs.order_message_id, rs.order_paused_id, rs.counted
       from round_suppliers rs join quote_rounds r on r.id = rs.round_id join suppliers s on s.id = rs.supplier_id
       left join supplier_chats c on c.supplier_id = s.id where rs.id = $1`,
      [id],
    );
    if (!row) throw new Error("No such quote request");
    return row;
  }

  const offersOf = (s: Session, roundSupplierId: number) =>
    s.query<OfferRow>(
      `select o.id, o.ingredient_id, i.name as item, i.unit, o.quantity, o.need_by, o.max_unit_price, o.first_offer, o.counter_price, o.offer, o.arrives_on, o.status,
              o.hold_kind, o.hold_reason, o.hold_values
       from round_offers o join ingredients i on i.id = o.ingredient_id where o.round_supplier_id = $1 order by i.name`,
      [roundSupplierId],
    );

  /** Their own last price for the item: the price on record or their last quote that counts, whichever is newer. */
  async function baseline(s: Session, supplierId: number, ingredientId: number): Promise<number | null> {
    const [row] = await s.query<{ price: string }>(
      `select price from (
         select unit_price as price, quoted_on as on_day, 0 as rank from supplier_prices where supplier_id = $1 and ingredient_id = $2
         union all
         select unit_price, quoted_on, 1 from supplier_quotes where supplier_id = $1 and ingredient_id = $2 and not held and source <> 'sample'
       ) p order by on_day desc, rank desc limit 1`,
      [supplierId, ingredientId],
    );
    return row ? Number(row.price) : null;
  }

  /**
   * Decides the items of one reply and writes it all in one transaction, if nobody else decided this order
   * since `version`. Returns the counter-offer to send (after the commit), if any.
   */
  async function decide(
    rs: RoundSupplierRow,
    version: number,
    read: Map<number, ReadItem>,
    input: { text: string; by: "agent" | "person"; mayCounter?: boolean },
  ): Promise<{ counter: string | null }> {
    const today = o.today();
    const needBy = dateOf(rs.need_by)!;
    /** The latest day the given items are needed by: what our messages ask the delivery for. */
    const deliverBy = (rows: OfferRow[]) => rows.map((x) => dateOf(x.need_by)!).sort().at(-1) ?? needBy;
    return session.transaction(async (tx) => {
      const [fresh] = await tx.query<{ version: number; status: SupplierOrderStatus }>(`select version, status from round_suppliers where id = $1 for update`, [rs.id]);
      if (!fresh || fresh.version !== version) return { counter: null };
      const offers = await offersOf(tx, rs.id);
      const assistant = purchasingAssistantFor(tx);
      const decided: { row: OfferRow; d: Decision }[] = [];
      // The code reader's first reading from this Supplier (no ILMU, or ILMU failed and the code reader read it alone).
      const codeOnly = [...read.values()].some((r) => r.reading?.readBy === "code");
      // First *price*: a first message with no price in it ("ok boss, I check") does not count (build review r3).
      const firstRead = (o.holdFirstRead === true || codeOnly) && input.by === "agent" && !(await tx.query(
        `select 1 from agent_events where kind = 'read' and actor = 'agent' and jsonb_typeof(subject -> 'supplierId') = 'number' and (subject ->> 'supplierId')::bigint = $1
           and coalesce((counts ->> 'prices')::numeric, 1) > 0 limit 1`,
        [rs.supplier_id],
      )).length;
      // SST is confirmed once per Supplier: what they said in this reply (the latest wins), else what is on record.
      const said = [...read.values()].map((r) => r.reading?.sst).find((x) => x === "included" || x === "excluded");
      if (said) await tx.query(`update suppliers set sst_basis = $2 where id = $1 and sst_basis is distinct from $2`, [rs.supplier_id, said]);
      const [basis] = await tx.query<{ sst_basis: string | null }>(`select sst_basis from suppliers where id = $1`, [rs.supplier_id]);
      const sstKnown = basis?.sst_basis !== null && basis?.sst_basis !== undefined;
      for (const row of offers) {
        const r = read.get(Number(row.ingredient_id));
        if (!r) continue;
        let d: Decision;
        // The Owner typing a price before any counter corrects the reading of their offer: it is their first offer,
        // so a misread never shows as "less than their first offer" (build review r3).
        const typedFirst = input.by === "person" && row.counter_price === null;
        const state = { item: row.item, limit: Number(row.max_unit_price), firstOffer: typedFirst ? null : num(row.first_offer), counterPrice: num(row.counter_price), arrivesOn: dateOf(row.arrives_on) };
        if (r.failure !== null) {
          d = { status: "held", kind: "unread", reason: `${row.item}: ${r.failure}`, values: { item: row.item }, firstOffer: state.firstOffer, offer: num(row.offer), arrivesOn: state.arrivesOn };
        } else if (row.status === "proposed" && r.unitPrice !== null) {
          // An agreed item they price again (readItems reads it only when the price changed): lower is taken as it
          // stands; higher, or words that need the Owner (a tier, a pack), go to the Owner. Nothing is countered.
          const agreed = num(row.offer)!;
          const unclear = r.reading?.holds?.find((h) => h.kind !== "sst");
          if (r.unitPrice > agreed) {
            d = {
              status: "held", kind: "over_first_offer", reason: `${row.item}: they now ask ${rm(r.unitPrice)}, more than the ${rm(agreed)} agreed`,
              values: { item: row.item, price: r.unitPrice, first: agreed, limit: state.limit }, firstOffer: state.firstOffer, offer: r.unitPrice, arrivesOn: r.arrivesOn ?? state.arrivesOn,
            };
          } else if (unclear) {
            d = { status: "held", kind: unclear.kind, reason: unclear.reason, values: { item: row.item, price: r.unitPrice }, firstOffer: state.firstOffer, offer: null, arrivesOn: r.arrivesOn ?? state.arrivesOn };
          } else {
            d = { status: "proposed", firstOffer: state.firstOffer ?? agreed, offer: r.unitPrice, arrivesOn: r.arrivesOn ?? state.arrivesOn! };
          }
          if (d.offer !== null && d.arrivesOn !== null && d.arrivesOn >= today && r.reading) {
            await assistant.saveReply({
              supplierId: Number(rs.supplier_id), ingredientId: Number(row.ingredient_id), today, text: input.text,
              reading: { ...r.reading, unitPrice: d.offer, arrivesOn: d.arrivesOn }, held: d.status === "held",
            });
          }
        } else {
          const other = await assistant.bestRecentPrice({ ingredientId: Number(row.ingredient_id), excludingSupplierId: Number(rs.supplier_id), quantity: Number(row.quantity), today });
          const own = await baseline(tx, Number(rs.supplier_id), Number(row.ingredient_id));
          const targets = [other?.unitPrice ?? null, own].filter((x): x is number => x !== null);
          const holds = (r.reading?.holds ?? []).filter((h) => h.kind !== "sst" || (o.sstHold !== false && !sstKnown));
          d = decideOffer({ state, reading: { unitPrice: r.unitPrice, arrivesOn: r.arrivesOn, holds }, needBy: dateOf(row.need_by)!, target: targets.length ? Math.min(...targets) : null, baseline: own, mayCounter: input.mayCounter });
          // The code reader's first reading from this Supplier: the Owner checks it before anything is countered or proposed.
          if (firstRead && (o.holdFirstRead === true || r.reading?.readBy === "code") && r.unitPrice !== null && (d.status !== "held" || d.kind === "sst")) {
            d = {
              status: "held", kind: "first_price", reason: `${row.item}: ${rm(r.unitPrice)} read by Stockvia's own reader from their first reply: check it, then decide`,
              values: { item: row.item, price: r.unitPrice, reader: "code" }, firstOffer: state.firstOffer ?? r.unitPrice, offer: r.unitPrice, arrivesOn: r.arrivesOn ?? state.arrivesOn,
            };
          }
          // A reply with a price and a day is a quote: it feeds later comparisons (held ones never count).
          if (d.offer !== null && d.arrivesOn !== null && d.arrivesOn >= today && r.reading) {
            await assistant.saveReply({
              supplierId: Number(rs.supplier_id), ingredientId: Number(row.ingredient_id), today, text: input.text,
              reading: { ...r.reading, unitPrice: d.offer, arrivesOn: d.arrivesOn }, held: d.status === "held",
            });
          }
        }
        decided.push({ row, d });
        await tx.query(
          `update round_offers set status = $2, first_offer = $3, counter_price = $4, offer = $5, arrives_on = $6, hold_kind = $7, hold_reason = $8, hold_values = $9 where id = $1`,
          [
            row.id, d.status, d.firstOffer, d.status === "countered" ? d.counterPrice : num(row.counter_price), d.offer, d.arrivesOn,
            d.status === "held" ? d.kind : null, d.status === "held" ? d.reason.slice(0, 500) : null, JSON.stringify(d.status === "held" ? d.values : {}),
          ],
        );
      }
      const subject = { supplierId: Number(rs.supplier_id) };
      await note(tx, rs.id, input.by === "agent" ? "read" : "entered", {
        prices: decided.map(({ row, d }) => ({ item: row.item, unitPrice: read.get(Number(row.ingredient_id))!.unitPrice, read: read.get(Number(row.ingredient_id))!.failure === null })),
      });
      // How many prices the reply gave: a reply without one is not the "first reading" the Owner checks.
      const prices = [...read.values()].filter((r) => r.unitPrice !== null).length;
      await log(tx, { kind: "read", by: input.by, counts: { replies: 1, prices }, subject });

      const countered = decided.filter((x) => x.d.status === "countered");
      const proposed = decided.filter((x) => x.d.status === "proposed");
      for (const { row, d } of decided) {
        if (d.status === "held") {
          await note(tx, rs.id, "held", { kind: d.kind, reason: d.reason, values: d.values });
          await log(tx, { kind: "held", by: "agent", reason: d.reason, subject: { ...subject, ingredientId: Number(row.ingredient_id) } });
        }
      }
      if (countered.length) {
        await note(tx, rs.id, "countered", { lines: countered.map(({ row, d }) => ({ item: row.item, offer: d.offer, counter: d.status === "countered" ? d.counterPrice : null, limit: Number(row.max_unit_price) })) });
        await log(tx, { kind: "countered", by: "agent", counts: { items: countered.length }, subject });
      }
      if (proposed.length) await log(tx, { kind: "accepted", by: "agent", counts: { items: proposed.length }, subject });

      // Where the whole order stands now.
      const all = await offersOf(tx, rs.id);
      let status: SupplierOrderStatus;
      let hold: { reason: string; values: Record<string, string | number> } | null = null;
      // Agreed while the stop switch is off: kept with the order, so it is never placed by itself, also once the
      // switch is on again (user decision, code review r2 item 8; ADR-0014). Agreed again later, it is read again.
      let agreed: Record<string, string | number> = {};
      if (all.some((x) => x.status === "countered") && countered.length) status = "countered";
      else if (all.some((x) => x.status === "countered" || x.status === "asked")) status = fresh.status === "held" ? (all.some((x) => x.status === "countered") ? "countered" : "asked") : fresh.status;
      else if (all.some((x) => x.status === "held")) {
        status = "held";
        const held = all.filter((x) => x.status === "held");
        hold = { reason: held.map((x) => x.hold_reason).join("; ").slice(0, 500), values: { kind: "items" } };
      } else {
        const total = money(all.reduce((sum, x) => sum + Number(x.offer) * Number(x.quantity), 0));
        const [limit] = await tx.query<{ max: string | null }>(`select max_order_total as max from agent_settings where id = 1`);
        const max = num(limit?.max);
        if (max !== null && total > max) {
          status = "held";
          hold = { reason: `The order comes to ${rm(total)}, over your limit of ${rm(max)} for one order`, values: { kind: "order_limit", total, limit: max } };
          await note(tx, rs.id, "held", { kind: "order_limit", reason: hold.reason, values: hold.values });
          await log(tx, { kind: "held", by: "agent", reason: hold.reason, subject });
        } else {
          status = "proposed";
          if (!(await stopSwitchFor(tx).automatic())) agreed = { [AGREED_WHILE_STOPPED]: 1 };
          await note(tx, rs.id, "proposed", { total, lines: all.map((x) => ({ item: x.item, unitPrice: Number(x.offer), limit: Number(x.max_unit_price) })) });
        }
      }
      await tx.query(
        `update round_suppliers set status = $2, hold_reason = $3, hold_values = $4, version = version + 1 where id = $1`,
        [rs.id, status, hold?.reason ?? null, JSON.stringify(hold?.values ?? agreed)],
      );
      if (!countered.length) return { counter: null };
      const message = counterOffersMessage({
        shop: o.shop, supplier: { name: rs.supplier, whatsapp: rs.whatsapp }, deliverOn: deliverBy(countered.map((x) => x.row)), language: o.language(),
        lines: countered.map(({ row, d }) => ({ item: row.item, unit: row.unit, quantity: Number(row.quantity), unitPrice: d.status === "countered" ? d.counterPrice : 0 })),
      });
      return { counter: message.text };
    });
  }

  /**
   * Reads `text` for every item still open in this order, outside any transaction (the reader may take seconds).
   * On a held order (nothing left waiting for their reply), the held items are read too: a later message may give
   * what held them (the day, a new price, SST in or out). Each is
   * decided again only when the message brings a price, or the day for a price already known; the price and day
   * it had stand unless the message changes them, and a hold the message does not answer is kept. The code
   * reader's first reading from a Supplier stays with the Owner whatever follows.
   */
  async function readItems(rs: RoundSupplierRow, text: string) {
    const waiting = rs.status === "asked" || rs.status === "countered";
    const all = await offersOf(session, rs.id);
    const offers = all.filter((x) => x.status === "asked" || x.status === "countered"
      || (rs.status === "held" && x.status === "held" && !(x.hold_kind === "first_price" && x.hold_values?.reader === "code")));
    // Items already agreed in an order still waiting on others: their answer to our counter may change one
    // ("and cocoa I can do 44.00", build review round 2). Read only for a price they name; never a bare price.
    // A proposed order (waiting for the Owner's Yes) is read the same way: a new price they name is decided again.
    const agreed = waiting || rs.status === "proposed" ? all.filter((x) => x.status === "proposed") : [];
    const read = new Map<number, ReadItem>();
    for (const x of agreed) {
      if (!text.trim()) continue;
      const r = await o.reader.read(text, { supplier: rs.supplier, item: x.item, unit: x.unit, quantity: Number(x.quantity), today: o.today(), alone: false });
      if (!r.ok || r.reading.unitPrice === null || r.reading.unitPrice === num(x.offer)) continue;
      read.set(Number(x.ingredient_id), { unitPrice: r.reading.unitPrice, arrivesOn: r.reading.arrivesOn, failure: null, reading: r.reading });
    }
    for (const x of offers) {
      const held = x.status === "held";
      if (!text.trim()) {
        if (!held) read.set(Number(x.ingredient_id), { unitPrice: null, arrivesOn: null, failure: "their reply has no text (a photo or a file): type the price from it", reading: null });
        continue;
      }
      const r = await o.reader.read(text, { supplier: rs.supplier, item: x.item, unit: x.unit, quantity: Number(x.quantity), today: o.today(), alone: offers.length === 1 });
      if (!held) {
        read.set(Number(x.ingredient_id), r.ok
          ? { unitPrice: r.reading.unitPrice, arrivesOn: r.reading.arrivesOn, failure: null, reading: r.reading }
          : { unitPrice: null, arrivesOn: null, failure: r.reason, reading: null });
        continue;
      }
      if (!r.ok) continue;
      const known = num(x.offer) ?? (typeof x.hold_values?.price === "number" ? x.hold_values.price : null);
      const price = r.reading.unitPrice ?? known;
      const arrivesOn = r.reading.arrivesOn ?? dateOf(x.arrives_on);
      if (price === null || (r.reading.unitPrice === null && r.reading.arrivesOn === null)) continue;
      // Without a new price, what held the old one still holds unless this message answers it (SST said now).
      const kind = x.hold_kind!;
      const carried = r.reading.unitPrice === null && (kind === "tiered" || kind === "pack" || kind === "disagree" || (kind === "sst" && (r.reading.sst ?? "not_stated") === "not_stated"))
        ? [{ kind, reason: x.hold_reason!, words: typeof x.hold_values?.words === "string" ? x.hold_values.words : "" }]
        : [];
      const holds = r.reading.unitPrice === null ? carried : r.reading.holds ?? [];
      const reading: QuoteReading = { ...r.reading, unitPrice: price, arrivesOn, holds };
      if (!holds.length) delete reading.holds;
      read.set(Number(x.ingredient_id), { unitPrice: price, arrivesOn, failure: null, reading });
    }
    return read;
  }

  /** Holds a proposed order because they wrote again with nothing Stockvia could read as a new price. */
  async function holdForMessage(rs: RoundSupplierRow, version: number) {
    await session.transaction(async (tx) => {
      const [fresh] = await tx.query<{ version: number; status: SupplierOrderStatus }>(`select version, status from round_suppliers where id = $1 for update`, [rs.id]);
      if (!fresh || fresh.version !== version || fresh.status !== "proposed") return;
      const reason = `${rs.supplier} wrote again after this order was ready: read their message, then decide`;
      const values = { kind: "new_message", supplier: rs.supplier };
      await tx.query(`update round_suppliers set status = 'held', hold_reason = $2, hold_values = $3, version = version + 1 where id = $1`, [rs.id, reason, JSON.stringify(values)]);
      await note(tx, rs.id, "held", { kind: "new_message", reason, values });
      await log(tx, { kind: "held", by: "agent", reason, subject: { supplierId: Number(rs.supplier_id) } });
    });
  }

  async function sendCounter(rs: RoundSupplierRow, counter: string | null) {
    if (counter) await o.chat.send(Number(rs.supplier_id), counter, "agent");
  }

  /**
   * Who would be asked for what (`start`'s plan, also `preview`'s): one request per Supplier who sells the
   * items and may be asked; items without the Owner's limit or nobody free to ask are skipped with the reason.
   * `empty`: what to do when the list has no item to buy (start refuses; the preview says none).
   */
  async function planRound({ needBy, lines, suppliers }: RoundInput, empty: "refuse" | "none") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(needBy) || needBy < o.today()) throw new Error("Pick the day you need the goods: today or later");
    const wanted = new Map<number, number>();
    const neededBy = new Map<number, string>();
    for (const l of lines) {
      if (!Number.isSafeInteger(l.ingredientId) || !(Number.isFinite(l.quantity) && l.quantity > 0)) continue;
      if (l.neededBy !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(l.neededBy) || l.neededBy < o.today())) throw new Error("Pick the day you need the goods: today or later");
      wanted.set(l.ingredientId, (wanted.get(l.ingredientId) ?? 0) + l.quantity);
      // Several lines of one item: the earliest day wins.
      const day = l.neededBy ?? needBy;
      neededBy.set(l.ingredientId, [neededBy.get(l.ingredientId) ?? day, day].sort()[0]!);
    }
    if (!wanted.size && empty === "refuse") throw new Error("Nothing to ask for: the list has no items to buy");
    const ids = [...wanted.keys()];
    const items = await session.query<{ id: number; name: string; unit: string; limit: string | null }>(
      `select i.id, i.name, i.unit, l.max_unit_price as limit from ingredients i left join agent_item_limits l on l.ingredient_id = i.id where i.id = any($1::bigint[]) order by i.name`,
      [ids],
    );
    // Who may be asked for each item: Suppliers who sell it, never a contract Supplier, never one ruled out.
    const sellers = await session.query<{ ingredient_id: number; supplier_id: number; name: string; whatsapp: string; busy: boolean }>(
      `select i.id as ingredient_id, s.id as supplier_id, s.name, s.whatsapp,
              exists (select 1 from round_suppliers w where w.supplier_id = s.id and w.status in ('asked', 'countered')) as busy
       from ingredients i cross join suppliers s left join agent_supplier_rules r on r.supplier_id = s.id
       where i.id = any($1::bigint[]) and not s.is_contract and coalesce(r.may_negotiate, true)
         and (i.default_supplier_id = s.id
              or exists (select 1 from supplier_prices p where p.supplier_id = s.id and p.ingredient_id = i.id)
              or exists (select 1 from supplier_quotes q where q.supplier_id = s.id and q.ingredient_id = i.id and q.source <> 'sample'))
       order by s.name`,
      [ids],
    );
    const skipped: StartResult["skipped"] = [];
    const busy = new Set<string>();
    const plan = new Map<number, { name: string; whatsapp: string; items: typeof items }>();
    for (const item of items) {
      if (item.limit === null) {
        skipped.push({ item: item.name, reason: `Set the most you would pay for ${item.name} first` });
        continue;
      }
      // `suppliers`: the Owner asked only these (ILMU "buy from Alat Bakeri", grilling-log Q63); the rest are not asked.
      const who = sellers.filter((x) => Number(x.ingredient_id) === Number(item.id) && (!suppliers || suppliers.includes(Number(x.supplier_id))));
      const free = who.filter((x) => !x.busy);
      for (const b of who.filter((x) => x.busy)) busy.add(b.name);
      if (!free.length) {
        skipped.push({ item: item.name, reason: who.length ? `Still waiting for ${who.map((x) => x.name).join(", ")} to reply to an earlier request` : `No Supplier you may ask sells ${item.name}` });
        continue;
      }
      for (const s of free) {
        const p = plan.get(Number(s.supplier_id)) ?? { name: s.name, whatsapp: s.whatsapp, items: [] };
        p.items.push(item);
        plan.set(Number(s.supplier_id), p);
      }
    }
    return { wanted, neededBy, plan, skipped, busy };
  }

  /**
   * Places a Supplier's order: the Owner's Yes (`person`), or Stockvia by itself for an allowed Supplier (`agent`,
   * ADR-0014: only a proposed order, after `autoOrder` checked every rule). The order message goes through the chat,
   * where the stop switch is checked.
   */
  async function place(roundSupplierId: number, options: { anyway: boolean; by: "person" | "agent"; why?: string }): Promise<{ orderId: number; message: SentMessage }> {
      let rs = await part(session, roundSupplierId);
      if (rs.status === "ordered") throw new Error(`Already ordered from ${rs.supplier}`);
      // Never past a message of theirs that no order of theirs has read yet: it is read first, and the Owner sees
      // what it changed (build review r3: Yes ordered at a price they had withdrawn).
      const [unread] = await session.query(
        `select 1 from supplier_messages where supplier_id = $1 and direction = 'in'
           and id > (select max(read_through) from round_suppliers where supplier_id = $1) limit 1`,
        [rs.supplier_id],
      );
      if (unread) {
        await loop.replied(Number(rs.supplier_id));
        throw new Error(`${rs.supplier} wrote again: read their message on the card, then decide`);
      }
      rs = await part(session, roundSupplierId);
      const offers = await offersOf(session, rs.id);
      const complete = offers.every((x) => x.offer !== null && x.arrives_on !== null && (x.status === "proposed" || x.status === "held"));
      if (!(rs.status === "proposed" || (options.by === "person" && options.anyway && rs.status === "held" && complete))) {
        throw new Error(rs.status === "held" ? `${rs.supplier}'s order is held: ${rs.hold_reason}` : `${rs.supplier}'s order is not ready: it is ${rs.status}`);
      }
      const at = o.now();
      const { orderId, lines, deliverOn } = await session.transaction(async (tx) => {
        // One Yes at a time in a round: a Yes to another Supplier's order of the same round waits for this one, so
        // the check below sees it (build review r2: the check ran outside the transaction).
        await tx.query(`select id from quote_rounds where id = $1 for update`, [rs.round_id]);
        const claimed = await tx.query(`update round_suppliers set version = version + 1 where id = $1 and version = $2 and status = $3 returning id`, [rs.id, rs.version, rs.status]);
        if (!claimed.length) throw new Error("Someone else changed this at the same time: open it again");
        // An item already ordered from another Supplier in this round is not ordered twice.
        const elsewhere = new Set((await tx.query<{ ingredient_id: number }>(
          `select o.ingredient_id from round_offers o join round_suppliers x on x.id = o.round_supplier_id
           where x.round_id = $1 and x.id <> $2 and x.status = 'ordered'`,
          [rs.round_id, rs.id],
        )).map((r) => Number(r.ingredient_id)));
        const lines = offers.filter((x) => !elsewhere.has(Number(x.ingredient_id)));
        if (!lines.length) throw new Error(`Every item of ${rs.supplier}'s order is already ordered from another Supplier`);
        if (options.by === "agent") {
          // The weekly total is checked again here, one placement at a time: a webhook's reply and the hourly run
          // may both have passed the check before either placed (review r1, N-5).
          await tx.query(`select pg_advisory_xact_lock(190019)`);
          const week = await trustLadderFor(tx, { now: o.now }).week();
          const total = money(lines.reduce((sum, x) => sum + Number(x.offer) * Number(x.quantity), 0));
          if (week.spent + total > week.cap + 1e-9) throw new OverWeeklyTotal(total, week.spent, week.cap);
        }
        const deliverOn = lines.map((x) => dateOf(x.arrives_on)!).sort().at(-1)!;
        const id = await ordersFor(tx).place({
          supplierId: Number(rs.supplier_id), neededFrom: dateOf(rs.need_by)!, deliverOn, at,
          lines: lines.map((x) => ({
            ingredientId: Number(x.ingredient_id), quantity: Number(x.quantity), unitPrice: Number(x.offer),
            explanation: `Agreed with ${rs.supplier}: ${rm(Number(x.offer))}` + (x.first_offer !== null && Number(x.first_offer) !== Number(x.offer) ? ` (first offer ${rm(Number(x.first_offer))})` : ""),
          })),
        });
        await tx.query(`update round_suppliers set status = 'ordered', order_id = $2, decided_at = $3, hold_reason = null, hold_values = '{}' where id = $1`, [rs.id, id, at]);
        // Ordering at a price held only because their reply did not say SST is the Owner's one tap that confirms
        // how this Supplier prices: their later replies are not held for it.
        if (options.anyway && lines.some((x) => x.status === "held" && x.hold_kind === "sst")) {
          await tx.query(`update suppliers set sst_basis = 'confirmed' where id = $1 and sst_basis is null`, [rs.supplier_id]);
        }
        if (options.by === "agent") {
          await tx.query(`update purchase_orders set placed_by = 'agent' where id = $1`, [id]);
          const total = money(lines.reduce((sum, x) => sum + Number(x.offer) * Number(x.quantity), 0));
          await log(tx, { kind: "auto_ordered", by: "agent", counts: { amount: total }, reason: options.why ?? "Best of the round, within your limits", subject: { supplierId: Number(rs.supplier_id), orderId: id } });
        } else {
          await log(tx, { kind: "owner_tap", by: "person", reason: options.anyway ? "Yes, order anyway" : "Yes, order", subject: { supplierId: Number(rs.supplier_id), orderId: id } });
        }
        return { orderId: id, lines, deliverOn };
      });
      const text = orderMessage({
        bakery: o.shop, supplier: { name: rs.supplier, whatsapp: rs.whatsapp }, deliverOn, withPrices: true, language: o.language(),
        lines: lines.map((x) => ({ ingredient: x.item, quantity: Number(x.quantity), unit: x.unit, unitPrice: Number(x.offer) })),
      }).text;
      // The order message is the agent's send: the stop switch pauses it like any other.
      const message = await o.chat.send(Number(rs.supplier_id), text, "agent");
      await session.transaction(async (tx) => {
        await tx.query(`update round_suppliers set order_message_id = $2, order_paused_id = $3 where id = $1`, [rs.id, message.status === "paused" ? null : message.id, message.status === "paused" ? message.id : null]);
        if (message.status === "sent") await ordersFor(tx).markSent(orderId, { at: o.now() });
        await note(tx, rs.id, "ordered", { orderId, total: money(lines.reduce((s, x) => s + Number(x.offer) * Number(x.quantity), 0)), message: message.status, waitsFor: message.waitsFor ?? null, anyway: options.anyway === true, by: options.by });
      });
      // The ladder (ADR-0014): the Owner's Yes to a reading unchanged counts it, and starts the Yes check again.
      if (options.by === "person") {
        await count(rs, "confirmed", `Yes to ${rs.supplier}'s reading`);
        await ladder().saidYes(Number(rs.supplier_id));
      } else {
        await ladder().placedAlone(Number(rs.supplier_id));
      }
      return { orderId, message };
  }


  const loop: NegotiationLoop = {
    async preview(input) {
      const { plan, skipped, busy } = await planRound(input, "none");
      return { requests: [...plan].map(([supplierId, p]) => ({ supplierId, supplier: p.name, items: p.items.map((i) => i.name) })), skipped, busy: [...busy] };
    },

    async start(input) {
      const { needBy } = input;
      const { wanted, neededBy, plan, skipped, busy } = await planRound(input, "refuse");
      if (!plan.size) return { roundId: null, asked: [], skipped, busy: [...busy] };

      const at = o.now();
      const made = await session.transaction(async (tx) => {
        const [round] = await tx.query<{ id: number }>(`insert into quote_rounds (opened_at, need_by) values ($1, $2) returning id`, [at, needBy]);
        const parts: { id: number; supplierId: number }[] = [];
        for (const [supplierId, p] of plan) {
          const [last] = await tx.query<{ id: string | null }>(`select max(id) as id from supplier_messages where supplier_id = $1 and direction = 'in'`, [supplierId]);
          const [rs] = await tx.query<{ id: number }>(
            `insert into round_suppliers (round_id, supplier_id, status, read_through) values ($1, $2, 'asked', $3) returning id`,
            [round!.id, supplierId, last?.id ?? 0],
          );
          for (const item of p.items) {
            await tx.query(`insert into round_offers (round_supplier_id, ingredient_id, quantity, need_by, max_unit_price, status) values ($1, $2, $3, $4, $5, 'asked')`, [
              rs!.id, item.id, wanted.get(Number(item.id)), neededBy.get(Number(item.id)), item.limit,
            ]);
          }
          await note(tx, Number(rs!.id), "asked", { suppliers: plan.size, needBy, items: p.items.map((i) => ({ item: i.name, quantity: wanted.get(Number(i.id)), unit: i.unit })) });
          parts.push({ id: Number(rs!.id), supplierId });
        }
        await log(tx, { kind: "drafted", by: "agent", counts: { requests: plan.size } });
        return { roundId: Number(round!.id), parts };
      });

      const asked: StartResult["asked"] = [];
      for (const { supplierId } of made.parts) {
        const p = plan.get(supplierId)!;
        const text = quoteRequestMessage({
          shop: o.shop, supplier: { name: p.name, whatsapp: p.whatsapp }, language: o.language(),
          deliverOn: p.items.map((i) => neededBy.get(Number(i.id))!).sort().at(-1)!,
          items: p.items.map((i) => ({ item: i.name, quantity: wanted.get(Number(i.id))!, unit: i.unit })),
        }).text;
        const sent = await o.chat.send(supplierId, text, "agent");
        asked.push({ supplierId, supplier: p.name, items: p.items.map((i) => i.name), status: sent.status, link: sent.link, waitsFor: sent.waitsFor ?? null });
      }
      return { roundId: made.roundId, asked, skipped, busy: [...busy] };
    },

    async replied(supplierId) {
      // The order waiting for their reply; else the one waiting for the Owner's Yes (they may change what they
      // agreed: build review r3); else their latest held one (a later message may give what held it).
      const [waiting] = await session.query<{ id: number }>(
        `select id from round_suppliers where supplier_id = $1 and status in ('asked', 'countered', 'proposed', 'held')
         order by case status when 'held' then 2 when 'proposed' then 1 else 0 end, id desc limit 1`,
        [supplierId],
      );
      if (!waiting) return;
      const rs = await part(session, Number(waiting.id));
      const fresh = await session.query<{ id: string; body: string | null }>(
        `select id, body from supplier_messages where supplier_id = $1 and direction = 'in' and id > $2 order by id`,
        [supplierId, rs.read_through],
      );
      if (!fresh.length) return;
      const through = fresh.at(-1)!.id;
      // Claimed before it is read: a reply is read once, even when two webhooks arrive together.
      const [claimed] = await session.query<{ version: number }>(
        `update round_suppliers set read_through = $3, version = version + 1 where id = $1 and read_through = $2 and status = $4 returning version`,
        [rs.id, rs.read_through, through, rs.status],
      );
      if (!claimed) return;
      const text = fresh.map((m) => m.body ?? "").filter((t) => t.trim()).join("\n");
      const read = await readItems(rs, text);
      // A message on a held order that answers nothing of it changes nothing: it stays as the Owner saw it.
      if (rs.status === "held" && !read.size) return;
      // A message on an order waiting for the Yes that names no new price (out of stock, a new day, a photo):
      // the Owner reads it before anything is ordered.
      if (rs.status === "proposed" && !read.size) {
        await holdForMessage(rs, claimed.version);
        return;
      }
      const { counter } = await decide(rs, claimed.version, read, { text: text || "(no text)", by: "agent" });
      await sendCounter(rs, counter);
    },

    async paste(roundSupplierId, text) {
      const rs = await part(session, roundSupplierId);
      if (!WAITING.includes(rs.status)) throw new Error(`${rs.supplier}'s order is no longer waiting for a reply`);
      await o.chat.paste(Number(rs.supplier_id), text);
      await loop.replied(Number(rs.supplier_id));
    },

    async enter(roundSupplierId, { prices, arrivesOn }) {
      const rs = await part(session, roundSupplierId);
      const today = o.today();
      if (arrivesOn !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(arrivesOn) || arrivesOn < today)) throw new Error("Pick a real day for the arrival: today or later");
      // Every item still open: waiting for their reply, or held for the Owner whatever the rule (build review r2).
      const open = (await offersOf(session, rs.id)).filter((x) => x.status === "asked" || x.status === "countered" || x.status === "held");
      if (!["asked", "countered", "held"].includes(rs.status) || !open.length) throw new Error(`Nothing of ${rs.supplier}'s reply is waiting for your prices`);
      const read = new Map<number, ReadItem>();
      for (const x of open) {
        const typed = prices.find((p) => p.ingredientId === Number(x.ingredient_id));
        if (!typed) continue;
        const price = typed.unitPrice;
        if (price !== null && !(Number.isFinite(price) && price > 0 && price <= 100_000)) throw new Error(`Enter the price of ${x.item} in RM`);
        const value = price === null ? null : money(price);
        read.set(Number(x.ingredient_id), {
          unitPrice: value, arrivesOn, failure: null,
          reading: value === null ? null : { unitPrice: value, quantity: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null, arrivesOn, validUntil: null, evidence: {}, missing: [] },
        });
      }
      if (!read.size) throw new Error("Type at least one price");
      // The Owner typing the prices is their reading of the reply: code decides from here as for a read one.
      const [claimed] = await session.query<{ version: number }>(`update round_suppliers set version = version + 1 where id = $1 and version = $2 returning version`, [rs.id, rs.version]);
      if (!claimed) throw new Error("Someone else changed this at the same time: open it again");
      // A held order of a Supplier who is already asked again in a later round: one conversation waits at a time,
      // so the Owner's prices here are decided without a counter-offer (within the limit they are taken).
      const busy = rs.status === "held" && (await session.query(
        `select 1 from round_suppliers where supplier_id = $1 and id <> $2 and status in ('asked', 'countered')`, [rs.supplier_id, rs.id],
      )).length > 0;
      // The Owner's prices on a held reading are their check of it (ADR-0014): the price Stockvia read, unchanged,
      // confirms it; another price means Stockvia read it wrong. Prices typed where nothing was read confirm nothing.
      const checked = open.filter((x) => x.status === "held" && read.get(Number(x.ingredient_id))?.unitPrice != null).map((x) => ({
        item: x.item, typed: read.get(Number(x.ingredient_id))!.unitPrice!,
        was: num(x.offer) ?? (typeof x.hold_values?.price === "number" ? x.hold_values.price : null),
      })).filter((c) => c.was !== null);
      const wrong = checked.filter((c) => Math.abs(c.typed - c.was!) >= 0.005);
      const { counter } = await decide(await part(session, rs.id), claimed.version, read, { text: "(typed by the Owner)", by: "person", mayCounter: !busy });
      await sendCounter(rs, counter);
      if (wrong.length) await count(rs, "corrected", wrong.map((c) => `${c.item} read wrong: ${rm(c.typed)}, Stockvia read ${rm(c.was!)}`).join("; "));
      else if (checked.length) await count(rs, "confirmed", `${rs.supplier}: you confirmed the reading unchanged`);
      else await count(rs, "skipped", "Typed where Stockvia read nothing");
    },

    yes: (roundSupplierId, options = {}) => place(roundSupplierId, { anyway: options.anyway === true, by: "person" }),

    async autoOrder() {
      const result: { ordered: { roundSupplierId: number; orderId: number; supplierId: number; message: SentMessage["status"] }[]; held: number } = { ordered: [], held: 0 };
      // Off means nothing goes out: every agreed order waits for the Owner's Yes, as before (ADR-0014).
      if (!(await stopSwitchFor(session).automatic())) return result;
      // Orders go to Suppliers in shop hours only, like reminders; the hourly job places what waited in the morning.
      const hour = Number(o.now().slice(11, 13));
      if (!(hour >= CHASE_FROM_HOUR && hour < CHASE_UNTIL_HOUR)) return result;
      // Agreed orders of allowed Suppliers. Stopping a Supplier covers rounds already being negotiated: it is read now.
      const candidates = await session.query<{ id: number; round_id: number; supplier_id: number; supplier: string; opened_at: string | Date }>(
        `select rs.id, rs.round_id, rs.supplier_id, s.name as supplier, q.opened_at
         from round_suppliers rs join quote_rounds q on q.id = rs.round_id join suppliers s on s.id = rs.supplier_id
         join supplier_trust t on t.supplier_id = rs.supplier_id and t.allowed
         where rs.status = 'proposed' order by rs.id`,
      );
      if (!candidates.length) return result;
      const [limit] = await session.query<{ max: string | null }>(`select max_order_total as max from agent_settings where id = 1`);
      for (const c of candidates) {
        // One candidate that cannot be placed (they wrote again, a change at the same time) is logged and left for
        // the Owner; the others are still decided (review r2, 7).
        try {
        const rs = await part(session, Number(c.id));
        if (rs.status !== "proposed") continue;
        const standing = await ladder().standing(Number(c.supplier_id));
        const round = await session.query<{ id: number; status: SupplierOrderStatus }>(`select id, status from round_suppliers where round_id = $1`, [c.round_id]);
        const offers = await offersOf(session, rs.id);
        // Every offer of the round for the same items, whatever its state: a lower one anywhere means comparing is the Owner's.
        const rivals = await session.query<{ round_supplier_id: number; ingredient_id: number; offer: string | null; status: SupplierOrderStatus }>(
          `select o.round_supplier_id, o.ingredient_id, o.offer, x.status from round_offers o join round_suppliers x on x.id = o.round_supplier_id
           where x.round_id = $1 and x.id <> $2 and x.status <> 'declined'`,
          [c.round_id, rs.id],
        );
        // An item the Owner already ordered from another Supplier of the round: this order is no longer the plan.
        const orderedElsewhere = offers.some((line) => rivals.some((r) => r.status === "ordered" && Number(r.ingredient_id) === Number(line.ingredient_id)));
        const best = !orderedElsewhere && offers.every((line) => rivals
          .filter((r) => Number(r.ingredient_id) === Number(line.ingredient_id) && r.offer !== null)
          .every((r) => Number(r.offer) >= Number(line.offer) - 0.005));
        const replies = new Set(rivals.filter((r) => r.offer !== null).map((r) => Number(r.round_supplier_id))).size + 1;
        const total = money(offers.reduce((sum, x) => sum + Number(x.offer) * Number(x.quantity), 0));
        const week = await ladder().week();
        const decision: ReturnType<typeof mayOrderAlone> = rs.hold_values?.[AGREED_WHILE_STOPPED]
          ? { go: false, wait: "hold", kind: "agreed_while_stopped", reason: "Agreed while Stockvia was stopped: it waits for your Yes", values: { supplier: rs.supplier } }
          : mayOrderAlone({
          supplier: rs.supplier, allowed: standing.allowed, channel: standing.channel, automatic: true,
          held: offers.some((x) => x.status !== "proposed"),
          roundClosed: roundClosed({ openedAt: new Date(c.opened_at).toISOString(), now: o.now(), stillWaiting: round.filter((x) => x.status === "asked" || x.status === "countered").length }),
          best, total, maxOrderTotal: num(limit?.max), weekSpent: week.spent, weeklyCap: week.cap, ordersSinceYes: standing.ordersSinceYes,
        });
        let held = decision.go ? null : decision;
        if (decision.go) {
          try {
            const placed = await place(rs.id, { anyway: false, by: "agent", why: replies === 1 ? "The only reply of the round, within your limits" : `Best of ${replies} replies, within your limits` });
            result.ordered.push({ roundSupplierId: rs.id, orderId: placed.orderId, supplierId: Number(rs.supplier_id), message: placed.message.status });
          } catch (error) {
            if (!(error instanceof OverWeeklyTotal)) throw error;
            held = {
              go: false, wait: "hold", kind: "weekly_limit",
              reason: `Stockvia's orders this week would come to ${rm(error.spent + error.total)}, over your weekly total of ${rm(error.cap)}`,
              values: { supplier: rs.supplier, total: error.total, spent: error.spent, cap: error.cap },
            };
          }
        }
        if (held && held.wait === "hold") {
          const decision = held;
          await session.transaction(async (tx) => {
            const [claimed] = await tx.query(
              `update round_suppliers set status = 'held', hold_reason = $3, hold_values = $4, version = version + 1 where id = $1 and version = $2 and status = 'proposed' returning id`,
              [rs.id, rs.version, decision.reason.slice(0, 500), JSON.stringify({ kind: decision.kind, ...decision.values })],
            );
            if (!claimed) return;
            await note(tx, rs.id, "held", { kind: decision.kind, reason: decision.reason, values: decision.values });
            await log(tx, { kind: "held", by: "agent", reason: decision.reason, subject: { supplierId: Number(rs.supplier_id) } });
            result.held++;
          });
        }
        } catch (error) {
          const reason = `Could not order from ${c.supplier} by itself: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 500);
          await log(session, { kind: "held", by: "agent", reason, subject: { supplierId: Number(c.supplier_id) } }).catch(() => undefined);
        }
      }
      return result;
    },

    async readWrong(roundSupplierId) {
      const rs = await part(session, roundSupplierId);
      if (rs.status !== "ordered" || rs.order_id === null) throw new Error(`Nothing was ordered from ${rs.supplier} here`);
      await count(rs, "corrected", `${rs.supplier}: you said Stockvia read the order wrong`);
      await log(session, { kind: "owner_tap", by: "person", reason: "Read wrong", subject: { supplierId: Number(rs.supplier_id), orderId: Number(rs.order_id) } });
      return {
        supplierId: Number(rs.supplier_id),
        text: misreadMessage({ shop: o.shop, supplier: { name: rs.supplier, whatsapp: rs.whatsapp }, order: `PO-${String(rs.order_id).padStart(4, "0")}`, language: o.language() }).text,
      };
    },

    async cancelOrder(roundSupplierId) {
      const rs = await part(session, roundSupplierId);
      if (rs.status !== "ordered" || rs.order_id === null) throw new Error(`Nothing was ordered from ${rs.supplier} here`);
      await session.transaction(async (tx) => {
        await ordersFor(tx).cancel(Number(rs.order_id));
        await log(tx, { kind: "owner_tap", by: "person", reason: "Cancel order", subject: { supplierId: Number(rs.supplier_id), orderId: Number(rs.order_id) } });
      });
      // A cancelled order placed without the Yes does not count toward the 5th-order Yes (review r1, N-9).
      const [placed] = await session.query<{ placed_by: string }>(`select placed_by from purchase_orders where id = $1`, [rs.order_id]);
      if (placed?.placed_by === "agent") await ladder().unplaced(Number(rs.supplier_id));
      return {
        supplierId: Number(rs.supplier_id),
        text: orderCancelMessage({ shop: o.shop, supplier: { name: rs.supplier, whatsapp: rs.whatsapp }, order: `PO-${String(rs.order_id).padStart(4, "0")}`, language: o.language() }).text,
      };
    },

    async no(roundSupplierId) {
      const rs = await part(session, roundSupplierId);
      if (rs.status === "ordered" || rs.status === "declined") throw new Error(`${rs.supplier}'s order is already ${rs.status}`);
      await session.transaction(async (tx) => {
        const [claimed] = await tx.query(`update round_suppliers set status = 'declined', hold_reason = null, hold_values = '{}', decided_at = $3, version = version + 1 where id = $1 and version = $2 returning id`, [rs.id, rs.version, o.now()]);
        if (!claimed) throw new Error("Someone else changed this at the same time: open it again");
        // Their quotes from this round no longer count: the Owner did not take them.
        await tx.query(
          `update supplier_quotes set held = true where supplier_id = $1 and source = 'reply' and quoted_on >= (select opened_at::date from quote_rounds where id = $2)
             and ingredient_id in (select ingredient_id from round_offers where round_supplier_id = $3)`,
          [rs.supplier_id, rs.round_id, rs.id],
        );
        await note(tx, rs.id, "declined", {});
        await log(tx, { kind: "owner_tap", by: "person", reason: "No to this order", subject: { supplierId: Number(rs.supplier_id) } });
      });
    },

    async markOrderSent(roundSupplierId) {
      const rs = await part(session, roundSupplierId);
      if (rs.status !== "ordered" || rs.order_id === null) throw new Error(`Nothing was ordered from ${rs.supplier} here`);
      await session.transaction(async (tx) => {
        await ordersFor(tx).markSent(Number(rs.order_id), { at: o.now() });
        await log(tx, { kind: "sent", by: "person", counts: { orders: 1 }, subject: { supplierId: Number(rs.supplier_id), orderId: Number(rs.order_id) } });
      });
    },

    async settle() {
      await session.query(
        `update purchase_orders po set status = 'sent', sent_at = m.at
         from round_suppliers rs join paused_messages p on p.id = rs.order_paused_id join supplier_messages m on m.id = p.message_id
         where po.id = rs.order_id and po.status = 'confirmed' and m.status = 'sent'`,
      );
    },

    async chase() {
      const now = o.now();
      // Shop hours in the shop's own clock ("2026-12-05T09:30:00+08:00"): never a reminder at night.
      const hour = Number(now.slice(11, 13));
      if (!(hour >= CHASE_FROM_HOUR && hour < CHASE_UNTIL_HOUR)) return { chased: 0 };
      // Off means nothing goes out: no reminder is queued to go hours later either.
      if (!(await stopSwitchFor(session).automatic())) return { chased: 0 };
      // Waiting for their reply, not reminded yet, nothing new from them, and our last message of the round went
      // out (Telegram: sent; a message prepared for WhatsApp may never have been sent) 12 hours ago or more.
      const due = await session.query<{ id: number }>(
        `select rs.id from round_suppliers rs join quote_rounds q on q.id = rs.round_id
         cross join lateral (
           select m.status, m.at from supplier_messages m
           where m.supplier_id = rs.supplier_id and m.direction = 'out' and m.at >= q.opened_at order by m.at desc, m.id desc limit 1
         ) last
         where rs.status in ('asked', 'countered') and rs.chased_at is null and last.status = 'sent'
           and last.at <= $1::timestamptz - interval '12 hours'
           and not exists (select 1 from supplier_messages m where m.supplier_id = rs.supplier_id and m.direction = 'in' and m.id > rs.read_through)
         order by rs.id`,
        [now],
      );
      let chased = 0;
      for (const { id } of due) {
        // Claimed first: two runs at once remind them once.
        const [claimed] = await session.query(`update round_suppliers set chased_at = $2 where id = $1 and chased_at is null and status in ('asked', 'countered') returning id`, [id, now]);
        if (!claimed) continue;
        const rs = await part(session, Number(id));
        const deliverOn = (await offersOf(session, rs.id)).map((x) => dateOf(x.need_by)!).sort().at(-1) ?? dateOf(rs.need_by)!;
        const text = chaseMessage({ shop: o.shop, supplier: { name: rs.supplier, whatsapp: rs.whatsapp }, deliverOn, language: o.language() }).text;
        const message = await o.chat.send(Number(rs.supplier_id), text, "agent");
        await session.transaction(async (tx) => {
          await note(tx, rs.id, "chased", { message: message.status });
          await log(tx, { kind: "chased", by: "agent", reason: `No reply for 12 hours: one reminder to ${rs.supplier}`, subject: { supplierId: Number(rs.supplier_id) } });
        });
        chased++;
      }
      return { chased };
    },

    async board() {
      const rows = await session.query<RoundSupplierRow & { channel_bound: boolean }>(
        `select rs.id, rs.round_id, rs.supplier_id, s.name as supplier, s.whatsapp, rs.status, rs.hold_reason, rs.hold_values, rs.read_through, rs.version,
                rs.order_id, rs.decided_at, r.need_by, c.chat_id, rs.order_message_id, rs.order_paused_id
         from round_suppliers rs join quote_rounds r on r.id = rs.round_id join suppliers s on s.id = rs.supplier_id
         left join supplier_chats c on c.supplier_id = s.id
         where rs.status in ('asked', 'countered', 'proposed', 'held') or rs.decided_at >= $1::timestamptz - interval '3 days'
         order by rs.id`,
        [o.now()],
      );
      const cards: SupplierOrder[] = [];
      const allOffers = new Map<number, OfferRow[]>();
      for (const r of rows) allOffers.set(Number(r.id), await offersOf(session, Number(r.id)));
      for (const r of rows) {
        const offers = allOffers.get(Number(r.id))!;
        const sameRound = rows.filter((x) => Number(x.round_id) === Number(r.round_id));
        const lines: OfferLine[] = offers.map((x) => {
          const rivals = sameRound.flatMap((y) => allOffers.get(Number(y.id))!.filter((z) => Number(z.ingredient_id) === Number(x.ingredient_id) && z.offer !== null).map((z) => ({ y, z })));
          const lowest = rivals.length ? Math.min(...rivals.map(({ z }) => Number(z.offer))) : null;
          const orderedAt = sameRound.find((y) => y.id !== r.id && y.status === "ordered" && allOffers.get(Number(y.id))!.some((z) => Number(z.ingredient_id) === Number(x.ingredient_id)));
          return {
            ingredientId: Number(x.ingredient_id), item: x.item, unit: x.unit, quantity: Number(x.quantity), needBy: dateOf(x.need_by)!, limit: Number(x.max_unit_price),
            firstOffer: num(x.first_offer), counterPrice: num(x.counter_price), unitPrice: num(x.offer), arrivesOn: dateOf(x.arrives_on), status: x.status,
            suggested: num(x.offer) ?? (x.status === "held" && typeof x.hold_values?.price === "number" ? x.hold_values.price : null),
            hold: x.status === "held" ? { kind: x.hold_kind!, reason: x.hold_reason!, values: x.hold_values } : null,
            best: x.offer !== null && lowest !== null && Number(x.offer) <= lowest,
            orderedFrom: r.status === "ordered" ? null : orderedAt?.supplier ?? null,
          };
        });
        const counted = lines.filter((l) => l.orderedFrom === null);
        const priced = counted.every((l) => l.unitPrice !== null);
        const replies = new Set(sameRound.filter((y) => allOffers.get(Number(y.id))!.some((z) => z.offer !== null && lines.some((l) => l.ingredientId === Number(z.ingredient_id)))).map((y) => y.id)).size;
        let order: SupplierOrder["order"] = null;
        if (r.order_id !== null) {
          const [po] = await session.query<{ status: string; placed_by: "owner" | "agent" }>(`select status, placed_by from purchase_orders where id = $1`, [r.order_id]);
          const [m] = r.order_message_id !== null
            ? await session.query<{ status: "sent" | "prepared" | "failed"; link: string | null }>(`select status, link from supplier_messages where id = $1`, [r.order_message_id])
            : r.order_paused_id !== null
              ? await session.query<{ status: "sent" | "prepared" | "failed" | "paused"; link: string | null }>(
                `select coalesce(m.status, 'paused') as status, m.link from paused_messages p left join supplier_messages m on m.id = p.message_id where p.id = $1`,
                [r.order_paused_id],
              )
              : [];
          order = { id: Number(r.order_id), status: po?.status ?? "cancelled", message: m?.status ?? null, link: m?.link ?? null, placedBy: po?.placed_by ?? "owner" };
        }
        let lastOut: SupplierOrder["lastOut"] = null;
        if (r.status === "asked" || r.status === "countered") {
          const [waiting] = await session.query<{ id: number }>(`select id from paused_messages where supplier_id = $1 and released_at is null order by id desc limit 1`, [r.supplier_id]);
          const [m] = await session.query<{ status: "sent" | "prepared" | "failed"; link: string | null }>(
            `select m.status, m.link from supplier_messages m join quote_rounds q on q.id = $2
             where m.supplier_id = $1 and m.direction = 'out' and m.at >= q.opened_at order by m.at desc, m.id desc limit 1`,
            [r.supplier_id, r.round_id],
          );
          lastOut = waiting ? { status: "paused", link: null } : m ? { status: m.status, link: m.link } : null;
        }
        cards.push({
          lastOut,
          id: Number(r.id), roundId: Number(r.round_id), needBy: dateOf(r.need_by)!, supplierId: Number(r.supplier_id), supplier: r.supplier,
          channel: r.chat_id ? "telegram" : "whatsapp", status: r.status, lines,
          total: priced && counted.length ? money(counted.reduce((s, l) => s + l.unitPrice! * l.quantity, 0)) : null,
          saved: money(counted.reduce((s, l) => s + (l.firstOffer !== null && l.unitPrice !== null ? (l.firstOffer - l.unitPrice) * l.quantity : 0), 0)),
          arrivesOn: lines.map((l) => l.arrivesOn).filter((d): d is string => d !== null).sort().at(-1) ?? null,
          replies,
          hold: r.status === "held" ? { kind: (r.hold_values?.kind as HoldKind | "items") ?? "items", reason: r.hold_reason!, values: r.hold_values } : null,
          canOrderAnyway: r.status === "held" && offers.every((x) => x.offer !== null && x.arrives_on !== null && (x.status === "proposed" || x.status === "held")) && counted.length > 0,
          order,
          decidedAt: iso(r.decided_at),
        });
      }
      const bestFirst = (a: SupplierOrder, b: SupplierOrder) =>
        b.lines.filter((l) => l.best).length - a.lines.filter((l) => l.best).length || (a.total ?? Infinity) - (b.total ?? Infinity);
      const out: ReadyToOrder = {
        ready: cards.filter((c) => c.status === "proposed").sort(bestFirst),
        held: cards.filter((c) => c.status === "held"),
        waiting: cards.filter((c) => c.status === "asked" || c.status === "countered"),
        done: cards.filter((c) => c.status === "ordered" || c.status === "declined").reverse(),
      };
      return out;
    },

    async notes(supplierId) {
      const rows = await session.query<{ id: number; round_supplier_id: number; at: string; kind: RoundNote["kind"]; detail: Record<string, unknown> }>(
        `select n.id, n.round_supplier_id, n.at, n.kind, n.detail from round_notes n join round_suppliers rs on rs.id = n.round_supplier_id
         where rs.supplier_id = $1 order by n.at, n.id`,
        [supplierId],
      );
      return rows.map((n) => ({ id: Number(n.id), roundSupplierId: Number(n.round_supplier_id), at: iso(n.at)!, kind: n.kind, detail: n.detail, afterMessageId: Number(n.detail.after ?? 0) }));
    },
  };
  return loop;
}

export type { SentMessage };
