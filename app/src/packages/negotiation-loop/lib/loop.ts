import { counterOffersMessage, orderMessage, quoteRequestMessage, type MessageLanguage } from "../../agent/index.js";
import { agentEventsFor, type NewAgentEvent } from "../../agent-events/index.js";
import type { Session } from "../../db/index.js";
import { purchasingAssistantFor } from "../../purchasing/assistant.js";
import { ordersFor } from "../../purchasing/orders.js";
import type { QuoteReader } from "../../quote-reader/index.js";
import type { SentMessage, SupplierChat } from "../../supplier-chat/index.js";
import { decideOffer, type Decision } from "./decide.js";
import type { HoldKind, NegotiationLoop, OfferLine, OfferStatus, ReadyToOrder, RoundNote, StartResult, SupplierOrder, SupplierOrderStatus } from "./types.js";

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
}

const money = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const dateOf = (v: unknown) => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const iso = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).toISOString());
const rm = (n: number) => `RM ${n.toFixed(2)}`;
const WAITING: SupplierOrderStatus[] = ["asked", "countered"];

type OfferRow = {
  id: number; ingredient_id: number; item: string; unit: string; quantity: string; need_by: string | Date; max_unit_price: string; first_offer: string | null;
  counter_price: string | null; offer: string | null; arrives_on: string | Date | null; status: OfferStatus; hold_kind: HoldKind | null; hold_reason: string | null;
  hold_values: Record<string, string | number>;
};
type RoundSupplierRow = {
  id: number; round_id: number; supplier_id: number; supplier: string; whatsapp: string; status: SupplierOrderStatus; hold_reason: string | null;
  hold_values: Record<string, string | number>; read_through: string; version: number; order_id: number | null; decided_at: string | null;
  need_by: string | Date; chat_id: string | null; order_message_id: number | null; order_paused_id: number | null;
};

export function loopOn(session: Session, o: LoopOptions): NegotiationLoop {
  const log = (s: Session, event: Omit<NewAgentEvent, "at">) => agentEventsFor(s).record({ ...event, at: o.now() });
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
              rs.order_id, rs.decided_at, r.need_by, c.chat_id, rs.order_message_id, rs.order_paused_id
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
    read: Map<number, { unitPrice: number | null; arrivesOn: string | null; failure: string | null; reading: import("../../quote-reader/index.js").QuoteReading | null }>,
    input: { text: string; by: "agent" | "person" },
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
      const firstRead = o.holdFirstRead === true && input.by === "agent" && !(await tx.query(
        `select 1 from agent_events where kind = 'read' and actor = 'agent' and jsonb_typeof(subject -> 'supplierId') = 'number' and (subject ->> 'supplierId')::bigint = $1 limit 1`,
        [rs.supplier_id],
      )).length;
      for (const row of offers) {
        const r = read.get(Number(row.ingredient_id));
        if (!r) continue;
        let d: Decision;
        const state = { item: row.item, limit: Number(row.max_unit_price), firstOffer: num(row.first_offer), counterPrice: num(row.counter_price), arrivesOn: dateOf(row.arrives_on) };
        if (r.failure !== null) {
          d = { status: "held", kind: "unread", reason: `${row.item}: ${r.failure}`, values: { item: row.item }, firstOffer: state.firstOffer, offer: num(row.offer), arrivesOn: state.arrivesOn };
        } else {
          const other = await assistant.bestRecentPrice({ ingredientId: Number(row.ingredient_id), excludingSupplierId: Number(rs.supplier_id), quantity: Number(row.quantity), today });
          const own = await baseline(tx, Number(rs.supplier_id), Number(row.ingredient_id));
          const targets = [other?.unitPrice ?? null, own].filter((x): x is number => x !== null);
          d = decideOffer({ state, reading: { unitPrice: r.unitPrice, arrivesOn: r.arrivesOn }, needBy: dateOf(row.need_by)!, target: targets.length ? Math.min(...targets) : null, baseline: own });
          // The code reader's first reading from this Supplier: the Owner checks it before anything is countered or proposed.
          if (firstRead && r.unitPrice !== null && d.status !== "held") {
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
      await log(tx, { kind: "read", by: input.by, counts: { replies: 1 }, subject });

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
      if (all.some((x) => x.status === "countered") && countered.length) status = "countered";
      else if (all.some((x) => x.status === "countered" || x.status === "asked")) status = fresh.status;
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
          await note(tx, rs.id, "proposed", { total, lines: all.map((x) => ({ item: x.item, unitPrice: Number(x.offer), limit: Number(x.max_unit_price) })) });
        }
      }
      await tx.query(
        `update round_suppliers set status = $2, hold_reason = $3, hold_values = $4, version = version + 1 where id = $1`,
        [rs.id, status, hold?.reason ?? null, JSON.stringify(hold?.values ?? {})],
      );
      if (!countered.length) return { counter: null };
      const message = counterOffersMessage({
        shop: o.shop, supplier: { name: rs.supplier, whatsapp: rs.whatsapp }, deliverOn: deliverBy(countered.map((x) => x.row)), language: o.language(),
        lines: countered.map(({ row, d }) => ({ item: row.item, unit: row.unit, quantity: Number(row.quantity), unitPrice: d.status === "countered" ? d.counterPrice : 0 })),
      });
      return { counter: message.text };
    });
  }

  /** Reads `text` for every item still open in this order, outside any transaction (the reader may take seconds). */
  async function readItems(rs: RoundSupplierRow, text: string) {
    const offers = (await offersOf(session, rs.id)).filter((x) => x.status === "asked" || x.status === "countered");
    const read = new Map<number, { unitPrice: number | null; arrivesOn: string | null; failure: string | null; reading: import("../../quote-reader/index.js").QuoteReading | null }>();
    for (const x of offers) {
      if (!text.trim()) {
        read.set(Number(x.ingredient_id), { unitPrice: null, arrivesOn: null, failure: "their reply has no text (a photo or a file): type the price from it", reading: null });
        continue;
      }
      const r = await o.reader.read(text, { supplier: rs.supplier, item: x.item, unit: x.unit, quantity: Number(x.quantity), today: o.today() });
      read.set(Number(x.ingredient_id), r.ok
        ? { unitPrice: r.reading.unitPrice, arrivesOn: r.reading.arrivesOn, failure: null, reading: r.reading }
        : { unitPrice: null, arrivesOn: null, failure: r.reason, reading: null });
    }
    return read;
  }

  async function sendCounter(rs: RoundSupplierRow, counter: string | null) {
    if (counter) await o.chat.send(Number(rs.supplier_id), counter, "agent");
  }

  /**
   * Who would be asked for what (`start`'s plan, also `preview`'s): one request per Supplier who sells the
   * items and may be asked; items without the Owner's limit or nobody free to ask are skipped with the reason.
   * `empty`: what to do when the list has no item to buy (start refuses; the preview says none).
   */
  async function planRound({ needBy, lines }: { needBy: string; lines: { ingredientId: number; quantity: number; neededBy?: string }[] }, empty: "refuse" | "none") {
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
      const who = sellers.filter((x) => Number(x.ingredient_id) === Number(item.id));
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
        asked.push({ supplierId, supplier: p.name, items: p.items.map((i) => i.name), status: sent.status, link: sent.link });
      }
      return { roundId: made.roundId, asked, skipped, busy: [...busy] };
    },

    async replied(supplierId) {
      const [waiting] = await session.query<{ id: number }>(`select id from round_suppliers where supplier_id = $1 and status in ('asked', 'countered')`, [supplierId]);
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
        `update round_suppliers set read_through = $3, version = version + 1 where id = $1 and read_through = $2 and status in ('asked', 'countered') returning version`,
        [rs.id, rs.read_through, through],
      );
      if (!claimed) return;
      const text = fresh.map((m) => m.body ?? "").filter((t) => t.trim()).join("\n");
      const read = await readItems(rs, text);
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
      const open = (await offersOf(session, rs.id)).filter((x) => x.status === "asked" || x.status === "countered" || (x.status === "held" && (x.hold_kind === "unread" || x.hold_kind === "no_price")));
      if (!["asked", "countered", "held"].includes(rs.status) || !open.length) throw new Error(`Nothing of ${rs.supplier}'s reply is waiting for your prices`);
      const read = new Map<number, { unitPrice: number | null; arrivesOn: string | null; failure: string | null; reading: import("../../quote-reader/index.js").QuoteReading | null }>();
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
      if (rs.status === "held") {
        await session.query(`update round_suppliers set status = case when exists (select 1 from round_offers where round_supplier_id = $1 and status = 'countered') then 'countered' else 'asked' end, hold_reason = null, hold_values = '{}' where id = $1`, [rs.id]);
      }
      const { counter } = await decide(await part(session, rs.id), claimed.version, read, { text: "(typed by the Owner)", by: "person" });
      await sendCounter(rs, counter);
    },

    async yes(roundSupplierId, options = {}) {
      const rs = await part(session, roundSupplierId);
      const offers = await offersOf(session, rs.id);
      if (rs.status === "ordered") throw new Error(`Already ordered from ${rs.supplier}`);
      const complete = offers.every((x) => x.offer !== null && x.arrives_on !== null && (x.status === "proposed" || x.status === "held"));
      if (!(rs.status === "proposed" || (options.anyway && rs.status === "held" && complete))) {
        throw new Error(rs.status === "held" ? `${rs.supplier}'s order is held: ${rs.hold_reason}` : `${rs.supplier}'s order is not ready: it is ${rs.status}`);
      }
      // An item already ordered from another Supplier in this round is not ordered twice.
      const elsewhere = new Set((await session.query<{ ingredient_id: number }>(
        `select o.ingredient_id from round_offers o join round_suppliers x on x.id = o.round_supplier_id
         where x.round_id = $1 and x.id <> $2 and x.status = 'ordered'`,
        [rs.round_id, rs.id],
      )).map((r) => Number(r.ingredient_id)));
      const lines = offers.filter((x) => !elsewhere.has(Number(x.ingredient_id)));
      if (!lines.length) throw new Error(`Every item of ${rs.supplier}'s order is already ordered from another Supplier`);
      const deliverOn = lines.map((x) => dateOf(x.arrives_on)!).sort().at(-1)!;
      const at = o.now();
      const orderId = await session.transaction(async (tx) => {
        const claimed = await tx.query(`update round_suppliers set version = version + 1 where id = $1 and version = $2 and status = $3 returning id`, [rs.id, rs.version, rs.status]);
        if (!claimed.length) throw new Error("Someone else changed this at the same time: open it again");
        const id = await ordersFor(tx).place({
          supplierId: Number(rs.supplier_id), neededFrom: dateOf(rs.need_by)!, deliverOn, at,
          lines: lines.map((x) => ({
            ingredientId: Number(x.ingredient_id), quantity: Number(x.quantity), unitPrice: Number(x.offer),
            explanation: `Agreed with ${rs.supplier}: ${rm(Number(x.offer))}` + (x.first_offer !== null && Number(x.first_offer) !== Number(x.offer) ? ` (first offer ${rm(Number(x.first_offer))})` : ""),
          })),
        });
        await tx.query(`update round_suppliers set status = 'ordered', order_id = $2, decided_at = $3, hold_reason = null, hold_values = '{}' where id = $1`, [rs.id, id, at]);
        await log(tx, { kind: "owner_tap", by: "person", reason: options.anyway ? "Yes, order anyway" : "Yes, order", subject: { supplierId: Number(rs.supplier_id), orderId: id } });
        return id;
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
        await note(tx, rs.id, "ordered", { orderId, total: money(lines.reduce((s, x) => s + Number(x.offer) * Number(x.quantity), 0)), message: message.status, anyway: options.anyway === true });
      });
      return { orderId, message };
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
          const [po] = await session.query<{ status: string }>(`select status from purchase_orders where id = $1`, [r.order_id]);
          const [m] = r.order_message_id !== null
            ? await session.query<{ status: "sent" | "prepared" | "failed"; link: string | null }>(`select status, link from supplier_messages where id = $1`, [r.order_message_id])
            : r.order_paused_id !== null
              ? await session.query<{ status: "sent" | "prepared" | "failed" | "paused"; link: string | null }>(
                `select coalesce(m.status, 'paused') as status, m.link from paused_messages p left join supplier_messages m on m.id = p.message_id where p.id = $1`,
                [r.order_paused_id],
              )
              : [];
          order = { id: Number(r.order_id), status: po?.status ?? "cancelled", message: m?.status ?? null, link: m?.link ?? null };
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
