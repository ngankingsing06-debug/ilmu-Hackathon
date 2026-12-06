/**
 * The Owner's Quotes step and the AI Purchasing Assistant's screens (pic/stockvia-quotes-1…6, grilling
 * Q43): tonight's draft lines compared as one order, a counter-offer drafted by code and sent by the
 * Owner, the Supplier's reply read (ILMU or the demo's sample reader) and checked, the Owner's OK,
 * "Needs you", the Owner's limits, and "Use this comparison" before the Messages step.
 *
 * Every rule is the backend's (purchasing, negotiation); this file only gathers what each screen
 * shows and checks what a form sends. Owner only: Staff screens have none of it.
 */
import { combinedOrderMessage, quoteRequestMessage, whatsappLink } from "../../agent/index.js";
import type { EventSubject, NewAgentEvent } from "../../agent-events/index.js";
import { OWNER } from "../../db/index.js";
import type { Bakery } from "../../day/index.js";
import { combinedOrderAsk, decideCombinedReply, decideNext } from "../../negotiation/index.js";
import type { QuoteReading } from "../../quote-reader/index.js";
import { applyComparison, draftLines, orderCode, orderInput, outstanding, pinned, placedOrders, type QuoteLine } from "./apply-quotes.js";
import { sameOrder } from "../../purchasing/deals.js";
import { MAX_MESSAGE_LENGTH } from "./types.js";
import { MAX_DATA_URI } from "./vision-route.js";
import {
  amount, belowFloor, canAcceptHeld, heldReason, caseOf, checkedValues, choiceOf, daysBetween, excludedKind, MAX_REASON, money, optional, replyText, wholeId,
} from "./purchasing-checks.js";
import type {
  OwnerNegotiation, OwnerNegotiationSupplier, OwnerNeedsYouItem, OwnerPlaced, OwnerPurchasing, OwnerQuoteItem, OwnerQuoteOption, OwnerQuotes, OwnerReader, PurchasingContext,
} from "./purchasing-types.js";

export * from "./purchasing-types.js";
export { choiceOf } from "./purchasing-checks.js";

export function purchasingScreens(bakery: Bakery, ctx: PurchasingContext): OwnerPurchasing {
  const { today, tomorrow, memory } = ctx;
  const quotes = () => bakery.quotes(OWNER);
  const assistant = () => bakery.assistant(OWNER);
  const negotiations = () => bakery.negotiations(OWNER);
  const reader: OwnerReader = { using: ctx.reader.using, model: ctx.reader.model };
  /** Record what just happened in the agent's log (ticket real-shop/04), at the store's clock. */
  const log = (event: Omit<NewAgentEvent, "at">) => bakery.events(OWNER).record({ ...event, at: ctx.now() });
  /** A price the Owner must confirm is a hold: logged with its reason before the Owner is asked. */
  async function checkPriceHeld(subject: EventSubject, ingredientId: number, unitPrice: number, confirmed: boolean) {
    try {
      await checkPrice(ingredientId, unitPrice, confirmed);
    } catch (error) {
      await log({ kind: "held", by: "agent", reason: error instanceof Error ? error.message : null, subject });
      throw error;
    }
  }

  // Tonight's drafts first (suggested now if the plan or stock changed): a sandbox rebuilt from its log
  // replays only changes, never the Quotes page that made the drafts.
  const lines = async () => {
    await ctx.whatToBuy();
    // Once the comparison is tonight's orders, it works from what the Buy step needed (review r3, I2):
    // an item not ordered (over its limit) stays needed and comes back when the limit goes up.
    // Orders sent since come off it, so a change after sending orders only the difference (r5, R5-2).
    const base = memory.useQuotes && memory.quoteLines
      ? outstanding(memory.quoteLines, await placedOrders(bakery, tomorrow, ctx.ingredientId), memory.quoteBase)
      : await draftLines(bakery, tomorrow, ctx.ingredientId, { ownDelivery: ctx.leadTimeReorder === true });
    return pinned(bakery, base, tomorrow);
  };
  const deals = () => bakery.deals(OWNER);

  /**
   * Once the comparison is tonight's orders, anything that changes a price or a choice makes them
   * again (review 2026-12-04 r1, B1): the drafts, the Messages summary and Quotes stay one amount.
   */
  async function reapply() {
    if (!memory.useQuotes) return;
    const { suggested, applied } = await applyComparison(bakery, today, await lines());
    memory.buySuggested = suggested;
    memory.applied = applied;
  }

  async function sellingPrice(ingredientId: number) {
    return (await bakery.catalog(OWNER).list()).find((p) => p.stockItemId === ingredientId)?.sellingPrice ?? null;
  }

  async function supplierList(): Promise<OwnerNegotiationSupplier[]> {
    return (await ctx.reads.suppliers()).map((s) => ({ id: s.id, name: s.name, contract: s.contract, sample: s.sample, mayNegotiate: !s.contract && s.rule !== false }));
  }

  async function known(id: unknown) {
    const n = wholeId(id, "negotiation");
    if (!(await ctx.reads.negotiationIds()).includes(n)) throw new Error("Unknown negotiation");
    return negotiations().get(n);
  }

  /** A reply is read and saved only for a counter-offer that went out and is still open (review r1, B5, B7). */
  function replyable(n: { status: string; messages: { direction: string; sentAt: string | null }[] }) {
    if (n.status === "closed" || n.status === "accepted" || n.status === "owner" || n.status === "ready") {
      const what = n.status === "closed" ? "closed" : "decided";
      throw new Error(`This negotiation was ${what} in another tab or window: their reply was not saved. Open the negotiation to see where it stands.`);
    }
    if (!n.messages.some((m) => m.direction === "out" && m.sentAt !== null)) throw new Error("Mark the counter-offer as sent first: there is no reply to a message that did not go out");
  }

  async function threads(): Promise<Awaited<ReturnType<ReturnType<typeof negotiations>["get"]>>[]> {
    return Promise.all((await ctx.reads.negotiationIds()).map((id) => negotiations().get(id)));
  }

  async function view(id: number): Promise<OwnerNegotiation> {
    const n = await negotiations().get(id);
    const [suppliers, maxOrderTotal, selling, reply, all] = await Promise.all([
      ctx.reads.suppliers(), ctx.reads.maxOrderTotal(), sellingPrice(n.ingredientId), ctx.reads.replyQuote(id), quotes().latest([n.ingredientId]),
    ]);
    const supplier = suppliers.find((s) => s.id === n.supplierId);
    const out = n.messages.find((m) => m.direction === "out");
    return {
      id: n.id,
      supplier: n.supplier,
      supplierId: n.supplierId,
      ingredientId: n.ingredientId,
      item: n.item,
      unit: n.unit,
      quantity: n.quantity,
      deliverOn: n.deliverOn,
      status: n.status,
      firstOffer: n.firstOffer,
      firstQuote: memory.firstQuotes.get(id) ?? null,
      target: n.target && { ...n.target, arrivesOn: all.find((q) => q.supplier === n.target!.supplier)?.arrivesOn ?? null },
      maxUnitPrice: n.maxUnitPrice,
      maxOrderTotal,
      sellingPrice: selling,
      counterOffer: n.counterOffer,
      proposedPrice: n.proposedPrice,
      agreedPrice: n.agreedPrice,
      ownerReason: n.ownerReason,
      saved: n.saved,
      case: caseOf(n.status, n.ownerCase),
      reply,
      messages: n.messages,
      link: out && supplier ? whatsappLink(supplier.whatsapp, out.text) : null,
      demo: ctx.demo,
      reader,
      ...(await (async () => {
        const fallback = n.status === "owner" ? await fallbackFor(n) : null;
        const placed = await placedFor(n.ingredientId);
        return { fallback, placed, choice: n.status === "owner" ? choiceOf(reply, fallback, n.quantity, n.deliverOn, placed ? 0 : await separateFee(n.id, reply, n.quantity)) : null };
      })()),
      sampleReplies: ctx.reader.using === "sample" ? ctx.sampleReplies : [],
      suppliers: suppliers.map((s) => ({ id: s.id, name: s.name, contract: s.contract, sample: s.sample, mayNegotiate: !s.contract && s.rule !== false })),
    };
  }

  async function compare(): Promise<OwnerQuotes> {
    const buy = await ctx.whatToBuy();
    const draft = await lines();
    const [dealList, choices] = await Promise.all([deals().list({ deliverOn: tomorrow }), deals().choices({ deliverOn: tomorrow })]);
    const input = orderInput(draft);
    const [c, suppliers, maxOrderTotal, catalog, open, latest] = await Promise.all([
      quotes().compareOrder({ today, lines: input }),
      ctx.reads.suppliers(),
      ctx.reads.maxOrderTotal(),
      bakery.catalog(OWNER).list(),
      threads(),
      quotes().latest(draft.map((l) => l.ingredientId)),
    ]);
    const supplierId = new Map(suppliers.map((s) => [s.name, s.id]));
    const idOf = new Map(draft.map((l) => [l.item, l.ingredientId]));
    const orderLines = (o: { lines: { item: string; quantity: number }[] }) => o.lines.map((l) => ({ ingredientId: idOf.get(l.item)!, quantity: l.quantity }));
    const stays = (u: { reason: string; onRecord?: boolean }) => u.onRecord === true || u.reason === "no quote yet";
    const onRecord = new Map(c.versusLastPaid.items.map((i) => [i.item, { unitPrice: i.lastPaid, supplier: i.lastSupplier, on: i.paidOn }]));
    const freeFrom = (supplier: string) => {
      const t = latest.filter((q) => q.supplier === supplier && q.freeDeliveryFrom != null).map((q) => q.freeDeliveryFrom!);
      return t.length ? Math.min(...t) : null;
    };
    const contractItems = new Set(c.contract.map((x) => x.item));
    const unassigned = new Set(c.unassigned.map((u) => u.item));

    const items: OwnerQuoteItem[] = [];
    for (const line of draft.filter((l) => !contractItems.has(l.item))) {
      const one = await quotes().compare({ ingredientId: line.ingredientId, quantity: line.quantity, neededBy: line.neededBy, today });
      if (!one.options.length) continue;
      const order = c.orders.find((o) => o.lines.some((l) => l.item === line.item));
      const inOrder = order?.lines.find((l) => l.item === line.item);
      const anyId = supplierId.get(one.options[0]!.supplier)!;
      const limits = await assistant().limits({ ingredientId: line.ingredientId, supplierId: anyId });
      const options: OwnerQuoteOption[] = one.options.map((o) => {
        const goods = money(o.quantity * o.unitPrice);
        const free = o.freeDeliveryFrom != null && goods >= o.freeDeliveryFrom;
        const chosen = order?.supplier === o.supplier;
        return {
          supplier: o.supplier,
          supplierId: supplierId.get(o.supplier)!,
          source: o.source,
          quotedOn: o.quotedOn,
          validUntil: o.validUntil,
          unitPrice: o.unitPrice,
          quantity: o.quantity,
          total: o.total,
          deliveryFee: o.deliveryFee,
          freeDeliveryFrom: o.freeDeliveryFrom ?? null,
          arrivesOn: o.arrivesOn,
          mustBuyMinimum: o.quantity > line.quantity,
          freeAlone: free || o.deliveryFee === 0,
          excluded: excludedKind(o.excluded),
          overLimit: limits.maxUnitPrice !== null && o.unitPrice > limits.maxUnitPrice,
          inOrder: chosen,
          orderGoods: chosen && inOrder ? inOrder.goods : null,
          aloneFee: free || o.deliveryFee === 0 ? null : o.deliveryFee,
        };
      });
      const rank = (o: OwnerQuoteOption) => (o.inOrder ? 0 : o.excluded === null && !o.overLimit ? 1 : 2);
      options.sort((a, b) => rank(a) - rank(b));

      const thread = open.filter((n) => n.ingredientId === line.ingredientId && n.deliverOn === line.neededBy).at(-1) ?? null;
      let room: OwnerQuoteItem["room"] = null;
      let overLimit: OwnerQuoteItem["overLimit"] = null;
      const pick = options.find((o) => o.inOrder);
      // After a whole-order deal with that Supplier, its items are not countered one by one.
      const dealt = pick ? dealList.some((d) => d.supplier === pick.supplier && d.status === "agreed") : false;
      if (pick && !thread && !dealt) {
        const own = await assistant().limits({ ingredientId: line.ingredientId, supplierId: pick.supplierId });
        if (own.mayNegotiate && pick.source !== "sample") {
          const target = await assistant().bestRecentPrice({ ingredientId: line.ingredientId, excludingSupplierId: pick.supplierId, quantity: line.quantity, today });
          const move = decideNext({ limits: { maxUnitPrice: own.maxUnitPrice!, maxRounds: 2 }, target: target?.unitPrice ?? null, offer: { unitPrice: pick.unitPrice }, round: 1, lastCounter: null, firstOffer: null });
          if (move.kind === "counter" && target) {
            room = {
              supplier: pick.supplier, supplierId: pick.supplierId, offer: pick.unitPrice, maxUnitPrice: own.maxUnitPrice!,
              sellingPrice: catalog.find((p) => p.stockItemId === line.ingredientId)?.sellingPrice ?? null,
              target: { ...target, arrivesOn: one.options.find((o) => o.supplier === target.supplier)?.arrivesOn ?? null },
              counter: move.unitPrice,
            };
          } else if (move.kind === "ask_owner" && own.maxUnitPrice !== null && pick.unitPrice > own.maxUnitPrice) {
            overLimit = { offer: pick.unitPrice, maxUnitPrice: own.maxUnitPrice };
          }
        }
      }
      items.push({
        ingredientId: line.ingredientId,
        item: line.item,
        unit: line.unit,
        quantity: line.quantity,
        neededBy: line.neededBy,
        options,
        onRecord: onRecord.get(line.item) ?? null,
        room,
        overLimit,
        thread: thread && {
          id: thread.id, supplier: thread.supplier, status: thread.status, counterOffer: thread.counterOffer,
          proposedPrice: thread.proposedPrice, agreedPrice: thread.agreedPrice, sent: thread.messages.some((m) => m.direction === "out" && m.sentAt !== null),
        },
        samples: [...new Set(options.filter((o) => o.source === "sample").map((o) => o.supplier))],
        chosenByYou: choices.has(line.ingredientId),
        limit: limits.maxUnitPrice,
      });
    }

    const askable = suppliers.filter((s) => !s.contract && !s.sample);
    const biggest = [...c.orders].sort((a, b) => b.total - a.total)[0]?.supplier;
    const unquoted = draft
      .filter((l) => unassigned.has(l.item) && stays(c.unassigned.find((u) => u.item === l.item)!))
      .map((l) => ({
        ingredientId: l.ingredientId,
        item: l.item,
        unit: l.unit,
        quantity: l.quantity,
        supplier: l.supplier,
        unitPrice: l.unitPrice,
        total: l.unitPrice === null ? null : money(l.quantity * l.unitPrice),
        // The Supplier with tonight's biggest order first: one more item may ride on its delivery.
        askSuppliers: askable
          .filter((s) => s.name !== l.supplier)
          .sort((a, b) => Number(b.name === biggest) - Number(a.name === biggest) || a.name.localeCompare(b.name))
          .map((s) => ({ supplierId: s.id, name: s.name })),
        asked: memory.quoteRequests.get(l.ingredientId) ?? [],
        // Quoted, but dearer than the price on record (review r3, I3): kept with the usual Supplier.
        dearerQuotes: c.unassigned.find((u) => u.item === l.item)!.reason !== "no quote yet",
      }));
    const held = [];
    for (const u of c.unassigned.filter((u) => !stays(u))) {
      const line = draft.find((l) => l.item === u.item)!;
      const one = await quotes().compare({ ingredientId: line.ingredientId, quantity: line.quantity, neededBy: line.neededBy, today });
      const limit = (await assistant().limits({ ingredientId: line.ingredientId, supplierId: supplierId.get(one.options[0]?.supplier ?? "") ?? 0 }).catch(() => null))?.maxUnitPrice ?? null;
      const usable = one.options.filter((o) => o.excluded === null && o.source !== "sample");
      const cheapest = usable.sort((a, b) => a.total - b.total)[0];
      held.push({
        item: u.item, ingredientId: line.ingredientId, quantity: line.quantity, unit: line.unit, reason: u.reason, kind: u.kind,
        anyway: cheapest && limit !== null && cheapest.unitPrice > limit
          ? { supplierId: supplierId.get(cheapest.supplier)!, supplier: cheapest.supplier, unitPrice: cheapest.unitPrice, limit, total: cheapest.total }
          : null,
      });
    }
    // Each compared order, with its whole-order ask and, when a deal holds for exactly this order, its
    // discount (review r3, I5, I7): lines keep the Supplier's own prices; the order is the agreed total.
    const orders = c.orders.map((o) => {
      const s = suppliers.find((x) => x.name === o.supplier);
      const deal = dealList.filter((d) => d.supplier === o.supplier).at(-1);
      const live = deal && deal.status !== "changed" ? deal : undefined;
      const holds = live?.status === "agreed" && Math.abs(live.askedTotal - o.total) < 0.005 && sameOrder(live.lines, orderLines(o));
      const rule = s && !s.contract && !s.sample && s.rule !== false ? combinedOrderAsk({ goods: o.goods, deliveryFee: o.deliveryFee, freeDeliveryFrom: freeFrom(o.supplier) }) : null;
      // A deal made for another order (it changed since) no longer holds: ask again.
      const asked = live && (live.status !== "agreed" || holds) ? live : undefined;
      const kind = asked?.kind ?? rule?.kind;
      const discount = holds ? live!.discount : 0;
      return {
        supplier: o.supplier, supplierId: supplierId.get(o.supplier)!, total: money(o.total - discount), discount, goods: o.goods, deliveryFee: o.deliveryFee, freeDelivery: o.freeDelivery,
        freeDeliveryFrom: freeFrom(o.supplier), overLimit: o.overLimit && money(o.total - discount) > (maxOrderTotal ?? Infinity), arrivesOn: o.arrivesOn,
        items: o.lines.map((l) => ({ item: l.item, quantity: l.quantity, unitPrice: l.unitPrice, goods: l.goods })),
        ask: kind
          ? {
              kind,
              short: rule?.short ?? null,
              state: !asked ? "none" : asked.status === "agreed" ? "agreed" : asked.status === "owner" ? "owner" : asked.status === "closed" ? "closed" : asked.status === "sent" ? "sent" : "drafted",
              byOwner: asked?.byOwner ?? false,
              offeredTotal: asked?.offeredTotal ?? null,
              canAccept: asked?.status === "owner" && canAcceptHeld(asked, maxOrderTotal),
              text: asked?.askedText ?? null,
              link: asked && s ? whatsappLink(s.whatsapp, asked.askedText) : null,
              sentAt: asked?.sentAt ?? null,
              reply: asked?.replyText ?? null,
              askedTotal: asked?.askedTotal ?? null,
              total: asked?.status === "agreed" ? asked.agreedTotal : null,
              reason: asked?.status === "owner" ? heldReason(asked, maxOrderTotal) : null,
              belowFloor: asked?.status === "owner" ? belowFloor(asked) : false,
              changed: !asked && dealList.some((d) => d.supplier === o.supplier && (d.status === "changed" || d.status === "agreed")),
            } as const
          : null,
      };
    });
    const dealDiscount = money(orders.reduce((n, o) => n + o.discount, 0));
    const contract = c.contract.map((x) => ({ ...x, total: x.unitPrice === null ? null : money(x.quantity * x.unitPrice), leadDays: daysBetween(today, x.arrivesOn) }));

    const later = c.later.map((x) => ({ ...x, daysLate: daysBetween(x.neededBy, x.arrivesOn) }));
    const parts = [c.total - dealDiscount, ...contract.map((x) => x.total), ...unquoted.map((u) => u.total), ...later.map((x) => x.total)];
    const suppliersTonight = new Set([...c.orders.map((o) => o.supplier), ...contract.map((x) => x.supplier), ...unquoted.map((u) => u.supplier)]);
    const days = [...c.orders.map((o) => o.arrivesOn), ...contract.map((x) => x.arrivesOn), ...(unquoted.length ? [tomorrow] : []), ...later.map((x) => x.arrivesOn)].sort();

    return {
      today,
      deliverOn: tomorrow,
      needs: draft.map((l) => ({ ingredientId: l.ingredientId, item: l.item, unit: l.unit, quantity: l.quantity })),
      sent: await (async () => {
        const placed = await placedOrders(bakery, tomorrow, ctx.ingredientId);
        return placed.length ? { at: await ctx.reads.sentAt(placed.map((o) => o.id)), orders: placed.map(({ supplier, deliverOn, lines }) => ({ supplier, deliverOn, lines })) } : null;
      })(),
      total: parts.some((p) => p === null) ? null : money(parts.reduce<number>((n, p) => n + (p ?? 0), 0)),
      // A later delivery is an order of its own (review r5, R5-1).
      orderCount: suppliersTonight.size + later.length,
      arrivesBy: days.at(-1) ?? tomorrow,
      itemByItemTotal: c.itemByItemTotal,
      // A later delivery agreed apart pays its own fee: what combining saved is net of it (review r5, R5-1).
      savedByCombining: Math.max(0, money(c.savedByCombining - later.reduce((n, x) => n + x.total - money(x.quantity * x.unitPrice), 0))),
      moved: c.moved,
      buyList: { total: buy.total, pricedOn: c.versusLastPaid.items[0]?.paidOn ?? null },
      priceChanges: c.versusLastPaid.items
        .filter((i) => i.saved !== 0)
        .map((i) => ({ item: i.item, supplier: c.orders.find((o) => o.lines.some((l) => l.item === i.item))?.supplier ?? "", lastSupplier: i.lastSupplier, lastPaid: i.lastPaid, now: i.now, change: money(-i.saved) })),
      pricedOn: c.versusLastPaid.items[0]?.paidOn ?? null,
      orders: orders,
      maxOrderTotal,
      items,
      unquoted,
      held,
      contract,
      later,
      // Negotiations and whole-order answers handed to the Owner (review r4, B3).
      needsYou: (await negotiations().needsYou({ now: ctx.now() })).length + dealList.filter((d) => d.status === "owner").length,
      applied: memory.useQuotes,
    };
  }

  /**
   * Read a Supplier's message (text, or a screenshot read in two steps) with the reader, and what the
   * message does not say kept from the Supplier's last quote for the item.
   */
  async function readWith(
    about: { supplier: string; supplierId: number; ingredientId: number; item: string; unit: string; quantity: number },
    input: { text?: string; screenshot?: string },
  ) {
    const context = { supplier: about.supplier, item: about.item, unit: about.unit, quantity: about.quantity, today };
    let text: string;
    let result: { ok: true; reading: QuoteReading } | { ok: false; reason: string };
    if (input?.screenshot !== undefined) {
      const shot = input.screenshot;
      if (typeof shot !== "string" || !shot.startsWith("data:image/jpeg;base64,") || shot.length > MAX_DATA_URI) throw new Error("That screenshot could not be sent. Try again, or paste the text.");
      const read = await ctx.reader.reader.readScreenshot(shot, context);
      if (!read.ok) return { ok: false as const, text: "", reason: read.reason };
      text = read.text;
      result = read;
    } else {
      text = replyText(input?.text);
      result = await ctx.reader.reader.read(text, context);
    }
    if (!result.ok) return { ok: false as const, text, reason: result.reason };
    const r = result.reading;
    const last = (await quotes().latest([about.ingredientId])).find((q) => q.supplierId === about.supplierId);
    const silent = r.deliveryFee === null && r.freeDeliveryFrom === null;
    const kept = last && (silent || r.minimumQuantity === null)
      ? { deliveryFee: silent ? last.deliveryFee : r.deliveryFee, freeDeliveryFrom: silent ? (last.freeDeliveryFrom ?? null) : r.freeDeliveryFrom, minimumQuantity: r.minimumQuantity ?? last.minimumQuantity, quotedOn: last.quotedOn, source: last.source }
      : null;
    return { ok: true as const, text, r, kept, last, silent };
  }

  /** The sent order an item is already on for tonight's need, if any (review r6, F1). */
  async function placedFor(ingredientId: number): Promise<OwnerPlaced | null> {
    const o = (await placedOrders(bakery, tomorrow, ctx.ingredientId)).find((x) => x.lines.some((l) => l.ingredientId === ingredientId));
    if (!o) return null;
    return { order: orderCode(o.id), supplier: o.supplier, unitPrice: o.lines.find((l) => l.ingredientId === ingredientId)!.unitPrice, deliverOn: o.deliverOn };
  }

  /** The delivery fee a late reply's separate order would pay on its own (review r6, F2). */
  async function separateFee(negotiationId: number, reply: { unitPrice: number } | null, quantity: number): Promise<number> {
    const terms = reply ? await ctx.reads.replyFee(negotiationId) : null;
    if (!reply || !terms) return 0;
    const goods = money(reply.unitPrice * quantity);
    return terms.freeDeliveryFrom !== null && goods >= terms.freeDeliveryFrom ? 0 : terms.deliveryFee ?? 0;
  }

  /** The whole-order answer handed to the Owner for this Supplier tonight. */
  async function heldDeal(supplierId: unknown) {
    const s = await supplierOf(supplierId);
    const deal = (await deals().list({ deliverOn: tomorrow })).filter((d) => d.supplierId === s.id && d.status === "owner").at(-1);
    if (!deal) throw new Error(`No answer from ${s.name} is waiting for you`);
    return deal;
  }

  /** The quote to order instead of the reply the assistant handed over (r2, N5). */
  async function fallbackFor(n: { supplierId: number; supplier: string; ingredientId: number; quantity: number; deliverOn: string }) {
    const [one, suppliers] = await Promise.all([
      quotes().compare({ ingredientId: n.ingredientId, quantity: n.quantity, neededBy: n.deliverOn, today }),
      ctx.reads.suppliers(),
    ]);
    // The reply held for the Owner is not among these: held quotes never count.
    const usable = one.options.filter((o) => o.excluded === null && o.source !== "sample");
    const pick = usable.find((o) => o.supplier === n.supplier) ?? usable[0];
    const s = pick && suppliers.find((x) => x.name === pick.supplier);
    return pick && s ? { supplierId: s.id, supplier: pick.supplier, unitPrice: pick.unitPrice, source: pick.source, total: pick.total, arrivesOn: pick.arrivesOn } : null;
  }

  /**
   * A price far from what the shop knows needs the Owner's OK before it is saved (review r3, I3): above
   * what the shop sells the item for, or more than 3× the price on record. A misread or a typo
   * ("1,234.50" for 12.35) never becomes an order on its own.
   */
  async function checkPrice(ingredientId: number, unitPrice: number, confirmed: boolean) {
    if (confirmed) return;
    const [record, selling] = await Promise.all([ctx.reads.recordPrice(ingredientId), sellingPrice(ingredientId)]);
    if (record !== null && unitPrice > 3 * Number(record)) {
      throw new Error(`Check the price: RM ${unitPrice.toFixed(2)} is ${Math.round(unitPrice / Number(record))}× the price on record (RM ${Number(record).toFixed(2)}): confirm to save it`);
    }
    if (selling !== null && unitPrice > selling) {
      throw new Error(`Check the price: RM ${unitPrice.toFixed(2)} is more than you sell it for (RM ${selling.toFixed(2)}): confirm to save it`);
    }
  }

  async function lineOf(ingredientId: number): Promise<QuoteLine> {
    const line = (await lines()).find((l) => l.ingredientId === ingredientId);
    if (!line) {
      // Already on an order that went out: changing it here would order it twice (review r5, R5-2).
      const sent = (await placedOrders(bakery, tomorrow, ctx.ingredientId)).find((o) => o.lines.some((l) => l.ingredientId === ingredientId));
      if (sent) {
        const item = sent.lines.find((l) => l.ingredientId === ingredientId)!.item;
        throw new Error(`${item} was already ordered from ${sent.supplier} tonight: a change here would order it twice. If it must change, tell ${sent.supplier} yourself`);
      }
      throw new Error("That item is not in tonight's orders");
    }
    return line;
  }

  async function supplierOf(supplierId: unknown) {
    const id = wholeId(supplierId, "Supplier");
    const s = (await ctx.reads.suppliers()).find((x) => x.id === id);
    if (!s) throw new Error("Unknown Supplier");
    return s;
  }

  const screens: OwnerPurchasing = {
    compare,

    async chooseSupplier(ingredientId, supplierId) {
      const line = await lineOf(wholeId(ingredientId, "item"));
      if (supplierId === null) {
        await deals().choose({ ingredientId: line.ingredientId, deliverOn: line.neededBy, supplierId: null });
      } else {
        const s = await supplierOf(supplierId);
        const option = (await quotes().compare({ ingredientId: line.ingredientId, quantity: line.quantity, neededBy: line.neededBy, today })).options.find((o) => o.supplier === s.name);
        if (!option) throw new Error(`${s.name} has not quoted ${line.item}`);
        const limit = (await assistant().limits({ ingredientId: line.ingredientId, supplierId: s.id })).maxUnitPrice;
        if (option.excluded) throw new Error(`${s.name}'s quote cannot be used: ${option.excluded}`);
        // Over the item limit is allowed here: the Owner chooses it ("order anyway", r2 n4).
        void limit;
        await deals().choose({ ingredientId: line.ingredientId, deliverOn: line.neededBy, supplierId: s.id });
      }
      await log({ kind: "owner_tap", by: "person", reason: "Chose a Supplier", subject: { ingredientId: line.ingredientId, ...(supplierId === null ? {} : { supplierId: Number(supplierId) }) } });
      await reapply();
      return compare();
    },

    async askForQuote(ingredientId, supplierId) {
      const line = await lineOf(wholeId(ingredientId, "item"));
      const s = await supplierOf(supplierId);
      if (s.contract) throw new Error(`${s.name} has a contract: its price is never asked for`);
      const m = quoteRequestMessage({ language: memory.language, shop: ctx.shop, supplier: { name: s.name, whatsapp: s.whatsapp }, deliverOn: tomorrow, items: [{ item: line.item, quantity: line.quantity, unit: line.unit }] });
      await log({ kind: "drafted", by: "agent", counts: { requests: 1 }, subject: { supplierId: s.id, ingredientId: line.ingredientId } });
      return { supplier: s.name, text: m.text, link: m.link, demo: ctx.demo };
    },

    async draftOrderAsk(supplierId) {
      const s = await supplierOf(supplierId);
      const q = await compare();
      const order = q.orders.find((o) => o.supplier === s.name);
      if (!order?.ask) throw new Error(`Nothing to ask ${s.name} about tonight's order`);
      if (order.ask.state === "agreed" || order.ask.state === "owner") throw new Error(`${s.name} already answered about this order`);
      const m = combinedOrderMessage({ language: memory.language, shop: ctx.shop, supplier: { name: s.name, whatsapp: s.whatsapp }, deliverOn: tomorrow, items: order.items.length, total: order.total, ask: order.ask.kind });
      const idOf = new Map(q.needs.map((n) => [n.item, n.ingredientId]));
      await deals().draft({
        supplierId: s.id, deliverOn: order.arrivesOn, kind: order.ask.kind, text: m.text, askedTotal: order.total,
        lines: order.items.map((i) => ({ ingredientId: idOf.get(i.item)!, quantity: i.quantity })),
      });
      await log({ kind: "drafted", by: "agent", counts: { requests: 1 }, subject: { supplierId: s.id } });
      return { supplier: s.name, text: m.text, link: m.link, demo: ctx.demo };
    },

    async markOrderAskSent(supplierId) {
      const s = await supplierOf(supplierId);
      const deal = (await deals().list({ deliverOn: tomorrow })).filter((d) => d.supplierId === s.id && d.status !== "changed").at(-1);
      if (!deal) throw new Error(`Draft the message to ${s.name} first`);
      await deals().markSent(deal.id, ctx.clock?.sent ?? ctx.now());
      await log({ kind: "sent", by: "person", subject: { supplierId: s.id } });
      return compare();
    },

    async answerOrderAsk(supplierId, input) {
      const s = await supplierOf(supplierId);
      const deal = (await deals().list({ deliverOn: tomorrow })).filter((d) => d.supplierId === s.id && d.status !== "changed").at(-1);
      if (!deal?.sentAt) throw new Error(`Mark the message to ${s.name} as sent first`);
      if (deal.status !== "sent") throw new Error(`${s.name}'s answer is already saved`);
      const text = replyText(input?.text);
      const deliveryFee = optional(input.deliveryFee, (x) => amount(x, "the delivery fee", { allowZero: true }));
      const total = optional(input.total, (x) => amount(x, "the new total"));
      const q = await compare();
      const order = q.orders.find((o) => o.supplier === s.name);
      if (!order) throw new Error(`${s.name} has no order tonight`);
      // Decided on the order as it was asked about (no discount yet).
      const decision = decideCombinedReply({
        ask: deal.kind, order: { goods: order.goods, deliveryFee: order.deliveryFee, total: deal.askedTotal },
        offered: { deliveryFee, total }, maxOrderTotal: await ctx.reads.maxOrderTotal(),
      });
      // Free delivery takes the fee off; a discount makes the order exactly the total they agreed (I5).
      const outcome = decision.kind === "accept"
        ? { kind: "accept" as const, total: deal.kind === "free_delivery" ? money(deal.askedTotal - order.deliveryFee) : decision.total }
        : decision;
      // Kept with an answer handed to the Owner, so they may agree it themselves (review r4, B3).
      const offeredTotal = deal.kind === "discount" ? total : deliveryFee === 0 ? money(deal.askedTotal - order.deliveryFee) : null;
      await deals().answer(deal.id, { text, outcome, offeredTotal });
      await log({ kind: "confirmed", by: "person", counts: { replies: 1 }, subject: { supplierId: s.id } });
      if (outcome.kind === "ask_owner") await log({ kind: "held", by: "agent", reason: outcome.reason, subject: { supplierId: s.id } });
      await reapply();
      return compare();
    },

    async quoteEntry(ingredientId) {
      await ctx.whatToBuy();
      const line = await lineOf(wholeId(ingredientId, "item"));
      const [suppliers, latest] = await Promise.all([ctx.reads.suppliers(), quotes().latest([line.ingredientId])]);
      const sample = ctx.reader.using === "sample" ? ctx.sampleQuotes.find((x) => x.item === line.item) : undefined;
      const sampleSupplier = sample && suppliers.find((s) => s.name === sample.supplier);
      return {
        ingredientId: line.ingredientId,
        item: line.item,
        unit: line.unit,
        quantity: line.quantity,
        neededBy: line.neededBy,
        usual: line.supplier,
        suppliers: suppliers.filter((s) => !s.contract).map((s) => {
          const q = latest.find((x) => x.supplierId === s.id);
          return {
            id: s.id, name: s.name, sample: s.sample,
            last: q ? { source: q.source, quotedOn: q.quotedOn, unitPrice: q.unitPrice, deliveryFee: q.deliveryFee, freeDeliveryFrom: q.freeDeliveryFrom ?? null, minimumQuantity: q.minimumQuantity, validUntil: q.validUntil, arrivesOn: q.arrivesOn } : null,
          };
        }),
        asked: memory.quoteRequests.get(line.ingredientId) ?? [],
        reader,
        sample: sample && sampleSupplier ? { supplier: sample.supplier, supplierId: sampleSupplier.id, text: sample.text } : null,
        demo: ctx.demo,
      };
    },

    async readQuote(ingredientId, supplierId, input) {
      const line = await lineOf(wholeId(ingredientId, "item"));
      const s = await supplierOf(supplierId);
      const got = await readWith({ supplier: s.name, supplierId: s.id, ingredientId: line.ingredientId, item: line.item, unit: line.unit, quantity: line.quantity }, input);
      if (!got.ok) return { reader, ...got };
      await log({ kind: "read", by: "agent", counts: { replies: 1 }, subject: { supplierId: s.id, ingredientId: line.ingredientId } });
      const r = got.r;
      return {
        reader,
        ok: true,
        text: got.text,
        reading: { unitPrice: r.unitPrice, arrivesOn: r.arrivesOn, validUntil: r.validUntil, deliveryFee: r.deliveryFee, freeDeliveryFrom: r.freeDeliveryFrom, minimumQuantity: r.minimumQuantity, quantity: r.quantity },
        evidence: r.evidence,
        missing: r.missing,
        kept: got.kept,
      };
    },

    async addQuote(ingredientId, supplierId, input) {
      const line = await lineOf(wholeId(ingredientId, "item"));
      const s = await supplierOf(supplierId);
      if (s.contract) throw new Error(`${s.name} has a contract: its price is never compared`);
      const source = input?.source;
      if (source !== "reply" && source !== "price_list") throw new Error("Pick whether this is their reply or a price list");
      const values = checkedValues(input.values, today);
      if (values.unitPrice === null || values.arrivesOn === null) throw new Error("Enter the unit price and the day it arrives");
      await checkPriceHeld({ supplierId: s.id, ingredientId: line.ingredientId }, line.ingredientId, values.unitPrice, input.confirmed === true);
      const last = (await quotes().latest([line.ingredientId])).find((q) => q.supplierId === s.id);
      const feeKnown = values.deliveryFee !== null || values.freeDeliveryFrom !== null;
      if (source === "reply") {
        if (!feeKnown && !last) throw new Error(`Enter the delivery fee (0 if free): ${s.name} has no earlier quote for ${line.item}`);
        await assistant().saveReply({ supplierId: s.id, ingredientId: line.ingredientId, today, text: replyText(input.text), reading: values });
      } else {
        if (values.deliveryFee === null) throw new Error("Enter the delivery fee (0 if free)");
        const text = typeof input.text === "string" && input.text.trim() ? input.text.trim().slice(0, MAX_MESSAGE_LENGTH) : null;
        await quotes().add({
          supplierId: s.id, ingredientId: line.ingredientId, unitPrice: values.unitPrice, deliveryFee: values.deliveryFee, freeDeliveryFrom: values.freeDeliveryFrom,
          minimumQuantity: values.minimumQuantity ?? 0, quotedOn: today, arrivesOn: values.arrivesOn, validUntil: values.validUntil ?? today, source: "price_list", replyText: text,
        });
      }
      await log({ kind: "confirmed", by: "person", counts: { quotes: 1 }, subject: { supplierId: s.id, ingredientId: line.ingredientId } });
      await reapply();
      return compare();
    },

    async markQuoteRequestSent(ingredientId, supplierId) {
      const line = await lineOf(wholeId(ingredientId, "item"));
      const s = await supplierOf(supplierId);
      const asked = memory.quoteRequests.get(line.ingredientId) ?? [];
      if (!asked.includes(s.name)) memory.quoteRequests.set(line.ingredientId, [...asked, s.name]);
      await log({ kind: "sent", by: "person", subject: { supplierId: s.id, ingredientId: line.ingredientId } });
    },

    async draftCounterOffer(ingredientId, supplierId) {
      const line = await lineOf(wholeId(ingredientId, "item"));
      const s = await supplierOf(supplierId);
      const quote = (await quotes().latest([line.ingredientId])).find((q) => q.supplierId === s.id);
      const { negotiation } = await negotiations().open({ supplierId: s.id, ingredientId: line.ingredientId, quantity: line.quantity, deliverOn: line.neededBy, today, language: memory.language });
      if (quote) {
        const { source, quotedOn, unitPrice, deliveryFee, minimumQuantity, validUntil, arrivesOn } = quote;
        memory.firstQuotes.set(negotiation.id, { source, quotedOn, unitPrice, deliveryFee, freeDeliveryFrom: quote.freeDeliveryFrom ?? null, minimumQuantity, validUntil, arrivesOn });
      }
      await log({ kind: "countered", by: "agent", subject: { supplierId: s.id, ingredientId: line.ingredientId, negotiationId: negotiation.id } });
      return { id: negotiation.id };
    },

    async negotiation(id) {
      return view((await known(id)).id);
    },

    async markCounterSent(id) {
      const n = await known(id);
      if (n.status !== "countered") throw new Error("This negotiation is already decided");
      await negotiations().markSent(n.id, ctx.clock?.sent ?? ctx.now());
      await log({ kind: "sent", by: "person", subject: { supplierId: n.supplierId, ingredientId: n.ingredientId, negotiationId: n.id } });
      return view(n.id);
    },

    async readReply(id, input) {
      const n = await known(id);
      replyable(n);
      const head = { reader, sampleReplies: ctx.reader.using === "sample" ? ctx.sampleReplies : [] };
      const got = await readWith({ supplier: n.supplier, supplierId: n.supplierId, ingredientId: n.ingredientId, item: n.item, unit: n.unit, quantity: n.quantity }, input);
      if (!got.ok) return { ...head, ...got };
      await log({ kind: "read", by: "agent", counts: { replies: 1 }, subject: { supplierId: n.supplierId, ingredientId: n.ingredientId, negotiationId: n.id } });
      const { text, r, kept, last, silent } = got;
      const freeFrom = silent ? (last?.freeDeliveryFrom ?? null) : r.freeDeliveryFrom;
      const total = r.unitPrice === null ? null : money(n.quantity * r.unitPrice);
      const was = money(n.quantity * n.firstOffer);
      const order = (await quotes().compareOrder({ today, lines: orderInput(await lines()) }))
        .orders.find((o) => o.supplier === n.supplier);
      const inOrder = order?.lines.find((l) => l.item === n.item);
      const orderGoods = order && total !== null ? money(order.goods - (inOrder?.goods ?? 0) + total) : null;
      return {
        ...head,
        ok: true,
        text,
        reading: { unitPrice: r.unitPrice, arrivesOn: r.arrivesOn, validUntil: r.validUntil, deliveryFee: r.deliveryFee, freeDeliveryFrom: r.freeDeliveryFrom, minimumQuantity: r.minimumQuantity, quantity: r.quantity },
        evidence: r.evidence,
        missing: r.missing,
        kept,
        preview: { quantity: n.quantity, unitPrice: r.unitPrice, total, was, orderGoods, freeDeliveryFrom: freeFrom, staysFree: orderGoods === null || freeFrom === null ? null : orderGoods >= freeFrom },
      };
    },

    async saveReply(id, input) {
      const n = await known(id);
      const text = replyText(input?.text);
      const reading = checkedValues(input?.values, today);
      replyable(n);
      const subject = { supplierId: n.supplierId, ingredientId: n.ingredientId, negotiationId: n.id };
      if (reading.unitPrice !== null) await checkPriceHeld(subject, n.ingredientId, reading.unitPrice, input?.confirmed === true);
      const after = await negotiations().reply(n.id, { text, reading, today, at: ctx.clock?.reply ?? ctx.now(), entered: input?.entered === true });
      await log({ kind: "confirmed", by: "person", counts: { replies: 1 }, subject });
      if (after.status === "owner") await log({ kind: "held", by: "agent", reason: after.ownerReason, subject });
      await reapply();
      return view(n.id);
    },

    async accept(id) {
      const n = await known(id);
      await negotiations().accept(n.id);
      await log({ kind: "accepted", by: "person", subject: { supplierId: n.supplierId, ingredientId: n.ingredientId, negotiationId: n.id } });
      await reapply();
      return view(n.id);
    },

    async decideMyself(id) {
      const n = await known(id);
      await negotiations().decideMyself(n.id);
      await log({ kind: "owner_tap", by: "person", reason: "Decided myself", subject: { supplierId: n.supplierId, ingredientId: n.ingredientId, negotiationId: n.id } });
      return view(n.id);
    },

    async agreeAsOwner(id) {
      const n = await known(id);
      await negotiations().agreeAsOwner(n.id);
      await log({ kind: "accepted", by: "person", subject: { supplierId: n.supplierId, ingredientId: n.ingredientId, negotiationId: n.id } });
      await reapply();
      return view(n.id);
    },

    async close(id, reason) {
      const n = await known(id);
      const words = typeof reason === "string" ? reason.trim().slice(0, MAX_REASON) : "";
      await negotiations().close(n.id, words || "No deal");
      await log({ kind: "owner_tap", by: "person", reason: `Closed: ${words || "No deal"}`, subject: { supplierId: n.supplierId, ingredientId: n.ingredientId, negotiationId: n.id } });
      await reapply();
      return view(n.id);
    },

    async needsYou() {
      const list = await negotiations().needsYou({ now: ctx.now() });
      const out: OwnerNeedsYouItem[] = [];
      for (const n of list) {
        const noReply = n.status === "countered";
        const reply = await ctx.reads.replyQuote(n.id);
        const fallback = await fallbackFor(n);
        out.push({
          id: n.id,
          case: caseOf(n.status, n.ownerCase, noReply)!,
          supplier: n.supplier,
          item: n.item,
          why: n.why,
          firstOffer: n.firstOffer,
          counterOffer: n.counterOffer,
          proposedPrice: n.proposedPrice,
          deliverOn: n.deliverOn,
          reply,
          last: n.messages.at(-1) ?? null,
          canAgree: n.status === "owner" && reply !== null,
          quantity: n.quantity,
          fallback,
          ...(await (async () => {
            const placed = await placedFor(n.ingredientId);
            return { placed, choice: choiceOf(reply, fallback, n.quantity, n.deliverOn, placed ? 0 : await separateFee(n.id, reply, n.quantity)) };
          })()),
        });
      }
      return out;
    },

    async heldOrderAsks() {
      const [list, max] = await Promise.all([deals().list({ deliverOn: tomorrow }), ctx.reads.maxOrderTotal()]);
      return list.filter((d) => d.status === "owner").map((d) => ({
        supplierId: d.supplierId, supplier: d.supplier, kind: d.kind, askedTotal: d.askedTotal, offeredTotal: d.offeredTotal,
        reply: d.replyText, reason: heldReason(d, max), sentAt: d.sentAt,
        canAccept: canAcceptHeld(d, max), belowFloor: belowFloor(d),
      }));
    },

    async reenterOrderAsk(supplierId) {
      const deal = await heldDeal(supplierId);
      await deals().reopen(deal.id);
      return compare();
    },

    async acceptOrderAskAsOwner(supplierId, options) {
      const deal = await heldDeal(supplierId);
      const max = await ctx.reads.maxOrderTotal();
      if (deal.offeredTotal === null) throw new Error("Their answer gave no total to agree to: enter it again, or say no discount");
      if (deal.offeredTotal >= deal.askedTotal) throw new Error("That total is not less than the order: nothing to agree");
      if (max !== null && deal.offeredTotal > max) throw new Error(`RM ${deal.offeredTotal.toFixed(2)} is over your limit of RM ${max.toFixed(2)} for one order`);
      // Far below the order, a misread is likelier than a discount: the Owner says yes explicitly (r5, R5-3).
      if (belowFloor(deal) && options?.confirmed !== true) {
        throw new Error(`Check the total: RM ${deal.offeredTotal.toFixed(2)} is ${Math.round((1 - deal.offeredTotal / deal.askedTotal) * 100)}% less than the order (RM ${deal.askedTotal.toFixed(2)}): confirm to accept it`);
      }
      await deals().acceptAsOwner(deal.id, deal.offeredTotal);
      await reapply();
      return compare();
    },

    async declineOrderAsk(supplierId) {
      const deal = await heldDeal(supplierId);
      await deals().decline(deal.id);
      await reapply();
      return compare();
    },

    async orderAtFallback(id) {
      const n = await known(id);
      const fallback = await fallbackFor(n);
      if (!fallback) throw new Error("No other quote arrives in time: agree to theirs, or close this");
      if (n.status !== "closed" && n.status !== "accepted") await negotiations().close(n.id, `Ordered at ${fallback.supplier}'s RM ${fallback.unitPrice.toFixed(2)}`);
      if (fallback.supplierId !== n.supplierId) await deals().choose({ ingredientId: n.ingredientId, deliverOn: n.deliverOn, supplierId: fallback.supplierId });
      await reapply();
      return compare();
    },

    negotiationSuppliers: supplierList,

    async limits() {
      await ctx.whatToBuy();
      const [catalog, items, maxOrderTotal, suppliers, tonight, prices] = await Promise.all([
        bakery.catalog(OWNER).list(), ctx.reads.items(), ctx.reads.maxOrderTotal(), supplierList(), lines(), assistant().suggestedLimits(),
      ]);
      const byId = new Map(items.map((i) => [i.id, i]));
      const list = catalog
        .map((p) => {
          const maxUnitPrice = byId.get(p.stockItemId)?.limit ?? null;
          const contract = byId.get(p.stockItemId)?.contract ?? false;
          const price = prices.get(p.stockItemId) ?? null;
          return {
            ingredientId: p.stockItemId, item: p.name, unit: p.unit, maxUnitPrice, sellingPrice: p.sellingPrice,
            contract, tonight: tonight.some((l) => l.ingredientId === p.stockItemId),
            suggested: maxUnitPrice === null && !contract && price ? price.suggested : null, lastPrice: price?.lastPrice ?? null,
          };
        })
        .sort((a, b) => Number(b.tonight) - Number(a.tonight) || a.item.localeCompare(b.item));
      return {
        items: list,
        unpriced: list.filter((i) => !i.contract && i.maxUnitPrice === null && i.lastPrice === null).map((i) => i.item),
        maxOrderTotal,
        suppliers,
      };
    },

    async confirmSuggestedLimits() {
      const { items, unpriced } = await screens.limits();
      const due = items.filter((i) => i.suggested !== null);
      for (const i of due) await assistant().setItemLimit(i.ingredientId, i.suggested);
      if (due.length) await reapply();
      return { set: due.length, unpriced };
    },

    async setItemLimit(ingredientId, maxUnitPrice) {
      const id = wholeId(ingredientId, "item");
      if (!(await lines()).some((l) => l.ingredientId === id) && !(await bakery.catalog(OWNER).list()).some((p) => p.stockItemId === id)) throw new Error("Unknown item");
      const max = maxUnitPrice === null ? null : amount(maxUnitPrice, "the limit");
      await assistant().setItemLimit(id, max);
      await reapply();
    },

    async setOrderLimit(maxOrderTotal) {
      await assistant().setOrderLimit(maxOrderTotal === null ? null : amount(maxOrderTotal, "the order limit"));
      await reapply();
    },

    async setMayNegotiate(supplierId, may) {
      const s = await supplierOf(supplierId);
      if (typeof may !== "boolean") throw new Error("Switch it on or off");
      if (s.contract) throw new Error(`${s.name} has a contract: its price is never negotiated`);
      await assistant().setMayNegotiate(s.id, may);
      await reapply();
    },

    async useComparison() {
      // The Buy step's drafts first (suggested now if the plan or stock changed), then compared.
      await ctx.whatToBuy();
      // What tonight needs, from the Buy step's drafts: kept so nothing not ordered is ever dropped (r3, I2).
      if (!memory.useQuotes || !memory.quoteLines) {
        memory.quoteLines = await draftLines(bakery, tomorrow, ctx.ingredientId, { ownDelivery: ctx.leadTimeReorder === true });
        memory.quoteBase = (await placedOrders(bakery, tomorrow, ctx.ingredientId)).map((o) => o.id);
      }
      memory.useQuotes = true;
      const { suggested, applied } = await applyComparison(bakery, today, await lines());
      // The Buy step keeps these drafts: they are suggested again only when the plan or stock changes,
      // and then compared again (owner.ts whatToBuy).
      memory.useQuotes = true;
      memory.buySuggested = suggested;
      memory.applied = applied;
    },

    async summary() {
      if (!memory.useQuotes) return null;
      const buy = await ctx.whatToBuy();
      const draft = await lines();
      const input = orderInput(draft);
      const [c, maxOrderTotal, open] = await Promise.all([quotes().compareOrder({ today, lines: input }), ctx.reads.maxOrderTotal(), threads()]);
      // A saving counts only for a line ordered at the agreed price (review r5: savingsOnlyOrderedLines).
      const ordered = buy.orders.flatMap((o) => o.lines.map((l) => ({ ...l, supplier: o.supplier })));
      const agreed = open.filter((n) => n.status === "accepted" && n.deliverOn === tomorrow
        && ordered.some((l) => l.ingredient === n.item && l.supplier === n.supplier && l.unitPrice === n.agreedPrice));
      const totals = buy.orders.map((o) => o.total);
      const q = await compare();
      // A price agreed for a later delivery is not a saving: its separate order pays a fee (review r6, F2).
      const isLater = (a: { item: string; supplier: string }) => q.later.some((x) => x.item === a.item && x.supplier === a.supplier);
      const onTime = agreed.filter((a) => !isLater(a));
      const laterCost = money(q.later.reduce((n, x) => {
        const fee = money(x.total - money(x.quantity * x.unitPrice));
        const deal = agreed.find((a) => a.item === x.item && a.supplier === x.supplier);
        return n + fee - Math.max(0, deal?.saved ?? 0);
      }, 0));
      return {
        orders: buy.orders.length,
        total: totals.some((t) => t === null) ? null : money(totals.reduce<number>((n, t) => n + (t ?? 0), 0)),
        maxOrderTotal,
        largest: totals.some((t) => t === null) || !totals.length ? null : Math.max(...(totals as number[])),
        // Net of a later delivery's own fee, as on Quotes (review r5, R5-1).
        savedByCombining: q.savedByCombining,
        // Only what a counter-offer saved; one agreed above the first offer is shown apart (perUnit < 0).
        counterSaved: money(onTime.reduce((n, a) => n + Math.max(0, a.saved), 0)),
        counters: onTime.map((a) => ({ item: a.item, quantity: a.quantity, perUnit: money(a.firstOffer - a.agreedPrice!) })),
        laterCost,
        pricedOn: c.versusLastPaid.items[0]?.paidOn ?? null,
        // The whole-order discount each order carries (review r3, I7): its own line, never negative.
        orderDeals: buy.orders.filter((o) => o.discount > 0).map((o) => ({ supplier: o.supplier, saved: o.discount })),
        notOrdered: q.held.map((h) => ({ item: h.item, quantity: h.quantity, unit: h.unit, reason: h.reason })),
        laterFees: money(q.later.reduce((n, x) => n + x.total - money(x.quantity * x.unitPrice), 0)),
        priceChanges: [
          ...c.versusLastPaid.items.filter((i) => i.saved !== 0).map((i) => {
            const a = agreed.find((x) => x.item === i.item);
            return { item: i.item, change: money(-i.saved), before: a ? money((a.firstOffer - i.lastPaid) * a.quantity) : null };
          }),
          // A later order's items change price too (review r6, F2).
          ...q.later.filter((x) => x.lastPaid !== null && x.unitPrice !== x.lastPaid.unitPrice)
            .map((x) => ({ item: x.item, change: money((x.unitPrice - x.lastPaid!.unitPrice) * x.quantity), before: null })),
        ],
      };
    },
  };
  return screens;
}
