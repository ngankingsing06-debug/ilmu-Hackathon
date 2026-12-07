"use server";

import { revalidatePath } from "next/cache";
import { ASSISTANT_PAGES, MAX_PLANNED, askIlmuAssistant, ilmuMessages, ilmuProposal, ilmuRan, ilmuStep, reportIlmuRun, type IlmuAnswer, type IlmuPlanAnswer, type IlmuReport } from "../../packages/screens/assistant";
import { rm } from "../../ui/shop/format";
import { explainShop, translate } from "../../ui/locale";
import { currentLanguage } from "../language";
import { asResult, requireRole, sessionActor } from "../session";
import { appStore, shopFulfilment, shopManualPurchases, shopNegotiation, shopOnline } from "../store";

const keyOf = (name: string) => name.toLowerCase().replace(/\s+/g, "");

function matching<T>(rows: T[], query: string, name: (row: T) => string, aliases: (row: T) => string = name) {
  const exact = rows.filter((row) => keyOf(name(row)) === keyOf(query));
  if (exact.length) return exact;
  const terms = query.toLowerCase().split(/\s+/);
  return rows.filter((row) => terms.every((term) => keyOf(aliases(row)).includes(term)));
}

const money = (value: number | null | undefined) => (value === null || value === undefined ? "no price" : `RM ${value.toFixed(2)}`);
const settled = async <T,>(run: () => Promise<T>): Promise<T | null> => run().catch(() => null);

/**
 * The shop's numbers right now, as text for ILMU (grilling-log Q63): without them it could only open pages. One
 * part failing leaves that part out; ILMU is told to say what is missing, never to guess.
 */
async function shopFacts(): Promise<string> {
  const owner = (await appStore()).owner();
  const [catalog, sold, buy, board, limits] = await Promise.all([
    settled(() => owner.workspace.catalog()), settled(() => owner.workspace.sold()), settled(() => owner.whatToBuy()),
    settled(async () => (await shopNegotiation()).board()), settled(() => owner.purchasing.limits()),
  ]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
  const lines: string[] = [`Today: ${today}.${sold?.to ? ` Sales are in up to ${sold.to}.` : " No sales are in yet."}`];
  if (catalog) {
    const perDay = new Map((sold?.products ?? []).map((p) => [p.product, p.units / (sold!.days || 1)]));
    lines.push("PRODUCTS (name | sellable now | sold per day over the last 28 days of sales | days of stock left | selling price):");
    for (const row of catalog.slice(0, 250)) {
      const rate = perDay.get(row.name) ?? 0;
      const left = rate > 0 ? `${Math.floor(row.available / rate)} days` : "no sales in that time";
      lines.push(`- ${row.name} | ${row.available} | ${rate > 0 ? rate.toFixed(1) : "0"}/day | ${left} | ${money(Number(row.price))}`);
    }
  }
  if (buy) {
    lines.push("BUY LIST (what Stockvia suggests ordering now), by Supplier:");
    for (const order of buy.orders) {
      const items = order.lines.filter((l) => l.quantity > 0).map((l) => `${l.ingredient} x${l.quantity} ${l.unit} at ${money(l.unitPrice)}`);
      if (items.length) lines.push(`- ${order.supplier}${order.contract ? " (contract price, no quotes needed)" : ""}, arrives ${order.deliverOn}: ${items.join("; ")}. Total ${money(order.total)}.`);
    }
    if (!buy.orders.some((o) => o.lines.some((l) => l.quantity > 0))) lines.push("- nothing to buy now.");
    else lines.push(`- Grand total of the buy list: ${buy.total === null ? `${money(buy.pricedSoFar ?? null)} for the priced items; ${(buy.unpriced ?? []).length} items have no price on record` : money(buy.total)}.`);
    if (buy.unassigned.length) lines.push(`- No Supplier set for: ${buy.unassigned.map((u) => `${u.ingredient} x${u.quantity} ${u.unit}`).join("; ")}.`);
    if (buy.short.length) lines.push(`- Runs short before an order can arrive: ${buy.short.map((x) => `${x.ingredient} (short ${x.short} ${x.unit} from ${x.firstShortOn})`).join("; ")}.`);
  }
  // What the Owner made by hand and what is on its way (review 2026-12-08, D3: ILMU said "no drafts" beside ten).
  const [drafts, onTheWay] = await Promise.all([
    settled(async () => (await shopManualPurchases()).drafts()),
    settled(async () => (await shopFulfilment()).journeys({ search: "", days: 0, status: "active", limit: 16, offset: 0 })),
  ]);
  if (drafts) {
    lines.push(`PURCHASE DRAFTS made by hand and NOT sent yet (${drafts.length}):`);
    for (const d of drafts.slice(0, 15)) lines.push(`- draft ${d.id} | ${d.supplier} | ${d.lines.map((l) => `${l.item} x${l.quantity}${l.enteredAs === "case" ? " case(s)" : ` ${l.unit}`}`).join("; ")} | ${money(d.total)} | ${d.state === "draft" ? "not sent" : d.state === "failed" ? "the send failed" : d.state === "unknown" ? "the send got no answer" : "sending"}`);
    if (!drafts.length) lines.push("- none.");
  }
  if (onTheWay) {
    // "Active" holds orders signed for and not paid too: they are a list of their own, never "on the way" (review r2, 2).
    const items = (o: (typeof onTheWay)[number]) => `${o.lines.slice(0, 6).map((l) => `${l.item} x${l.quantity} ${l.unit}`).join("; ")}${o.lines.length > 6 ? `; and ${o.lines.length - 6} more` : ""}`;
    const coming = onTheWay.filter((o) => o.receivedAt === null && o.stage !== "signed" && o.stage !== "paid");
    const unpaid = onTheWay.filter((o) => o.receivedAt !== null || o.stage === "signed");
    lines.push(`PURCHASE ORDERS on the way, not received yet (${coming.length}):`);
    for (const o of coming.slice(0, 15)) lines.push(`- PO-${o.number} | ${o.supplier} | ${items(o)} | ${money(o.total)} | expected ${o.deliverOn}`);
    if (!coming.length) lines.push("- none.");
    lines.push(`PURCHASE ORDERS received and NOT paid yet (${unpaid.length}):`);
    for (const o of unpaid.slice(0, 15)) lines.push(`- PO-${o.number} | ${o.supplier} | ${items(o)} | ordered for ${money(o.total)} | received ${o.receivedAt?.slice(0, 10) ?? ""}`);
    if (!unpaid.length) lines.push("- none.");
  }
  const [customerOrders, customerCounts] = await Promise.all([
    settled(async () => (await shopOnline()).owner().orders({ search: "", days: 0, status: "active", limit: 16, offset: 0 })),
    settled(async () => (await shopOnline()).owner().orderCounts()),
  ]);
  if (customerOrders) {
    lines.push(`CUSTOMER ORDERS still open (${customerOrders.length > 15 ? "more than 15, the first 15" : customerOrders.length}${customerCounts ? `; ${customerCounts.total} customer orders in all, finished ones included` : ""}):`);
    for (const o of customerOrders.slice(0, 15)) lines.push(`- ${o.orderNumber} | ${o.customerName} | ${o.lines.slice(0, 8).map((l) => `${l.name} x${l.quantity}`).join("; ")}${o.lines.length > 8 ? `; and ${o.lines.length - 8} more` : ""} | ${money(o.total)} | ${o.status.replaceAll("_", " ")}`);
    if (!customerOrders.length) lines.push("- none.");
  }
  const suppliers = await settled(async () => (await (await shopManualPurchases()).choices()).suppliers);
  if (suppliers) lines.push(`SUPPLIERS (the owner can buy any item from any of them): ${suppliers.map((s) => `${s.name}${s.telegram ? " (on Telegram)" : " (not on Telegram)"}`).join("; ")}.`);
  if (limits) {
    const pending = limits.items.filter((i) => i.suggested !== null).length;
    if (pending) lines.push(`PRICE LIMITS: ${pending} items have no price limit yet. Items without a limit are not asked; the owner approves the limits on the Buy page.`);
  }
  if (board) {
    const names = (orders: typeof board.ready) => orders.map((o) => `${o.supplier} (${o.lines.length} items, ${money(o.total)})`).join("; ") || "none";
    lines.push(`QUOTES: ready for the owner's Yes: ${names(board.ready)}. Need the owner: ${names(board.held)}. Waiting for the Supplier's reply: ${names(board.waiting)}.`);
  }
  return lines.join("\n").slice(0, 24_000);
}

export async function planWithIlmu(history: unknown, currentPath: unknown): Promise<IlmuPlanAnswer> {
  await requireRole("owner");
  const locale = await currentLanguage();
  const t = (key: string, values?: Record<string, number | string>) => translate(locale, key, values);
  const messages = ilmuMessages.safeParse(history);
  if (!messages.success) return { ok: false, message: t("Could not read that message.") };
  const apiKey = process.env.ILMU_API_KEY?.trim();
  if (!apiKey) return { ok: false, message: t("ILMU is not connected for this shop.") };
  const [path, query] = typeof currentPath === "string" ? currentPath.slice(0, 1024).split("?") : [];
  const params = new URLSearchParams(query);
  const view = params.get("view");
  const activeView = view ? `${path}?view=${view}` : path;
  const pages = Object.values(ASSISTANT_PAGES);
  const purchaseId = path?.match(/^\/owner\/orders\/(\d{1,8})$/)?.[1];
  const openOrder = path === "/owner/orders" ? params.get("open") : null;
  const page = purchaseId ? `Purchase order PO-${purchaseId.padStart(4, "0")}`
    : openOrder && /^SV-\d{1,8}$/.test(openOrder) ? `Customer order ${openOrder}`
    : (pages.find(([href]) => href === activeView) ?? pages.find(([href]) => href === path))?.[1];
  const plan = await askIlmuAssistant(messages.data, {
    apiKey,
    model: process.env.ILMU_ASSISTANT_MODEL?.trim(),
    page,
    facts: await shopFacts(),
  });
  if (!plan) return { ok: false, message: t("ILMU could not answer. Try again.") };
  // It offered to act twice without a step: say so, never show the offer as if it happened.
  if (plan.promised) return { ok: false, message: t("ILMU offered to do this but sent no step, so nothing was done. Say exactly what to open or change.") };
  return { ok: true, plan };
}

type QuotePreview = { ok: true; requests: { supplier: string; items: string[] }[]; skipped: number; only: number[] | null; unknown: string[] } | { ok: false; message: string };

/**
 * Who "Get quotes" would ask, and for what, without sending anything (the question before order_tomorrow sends, Q61).
 * `suppliers`: the names the Owner gave ILMU ("buy from Alat Bakeri"): only they are asked (`only`, their ids, goes
 * back to `ilmuAskQuotes`). A name that matches no Supplier with something to ask comes back in `unknown`.
 */
export async function ilmuQuotePreview(suppliers?: unknown): Promise<QuotePreview> {
  await requireRole("owner");
  const locale = await currentLanguage();
  const names = Array.isArray(suppliers) ? suppliers.filter((n): n is string => typeof n === "string" && n.trim().length > 0).slice(0, 10) : [];
  const result = await asResult(async () => {
    const loop = await shopNegotiation();
    const all = await loop.previewQuotes();
    if (!names.length) return { preview: all, only: null, unknown: [] as string[] };
    const found = names.map((name) => ({ name, hits: matching(all.requests, name, (r) => r.supplier) }));
    const only = [...new Set(found.flatMap((f) => f.hits.map((r) => r.supplierId)))];
    const unknown = found.filter((f) => !f.hits.length).map((f) => f.name);
    return { preview: only.length ? await loop.previewQuotes(only) : { ...all, requests: [] }, only, unknown };
  });
  if (!result.ok) return { ok: false, message: translate(locale, result.error) };
  const { preview, only, unknown } = result.value;
  // With named Suppliers the other items are simply not theirs: "not asked" would read as a problem.
  return { ok: true, requests: preview.requests.map((r) => ({ supplier: r.supplier, items: r.items })), skipped: only ? 0 : preview.skipped.length, only, unknown };
}

/** The Owner's "Send quote requests" in ILMU's panel, for the Suppliers they named only (ids from `ilmuQuotePreview`). */
export async function ilmuAskQuotes(only: unknown): Promise<IlmuAnswer> {
  await requireRole("owner");
  const locale = await currentLanguage();
  const t = (key: string, values?: Record<string, number | string>) => translate(locale, key, values);
  if (!Array.isArray(only) || !only.length) return { ok: false, message: t("ILMU could not read this step.") };
  const result = await asResult(async () => (await shopNegotiation()).askForQuotes(only));
  if (!result.ok) return { ok: false, message: t(result.error) };
  for (const path of ["/owner/ready", "/owner/suppliers", "/owner/buy", "/owner"]) revalidatePath(path);
  const asked = result.value.asked;
  if (!asked.length) return { ok: false, message: t("Nobody to ask now: every item has a quote, a contract, or no price limit.") };
  const waiting = asked.filter((a) => a.status !== "sent").map((a) => a.waitsFor === "link"
    ? t("{supplier}: waiting for them to tap their Telegram link", { supplier: a.supplier })
    : a.status === "paused" ? t("{supplier}: waiting, automatic sending is off", { supplier: a.supplier })
    : t("{supplier}: the request could not be sent", { supplier: a.supplier }));
  const sent = asked.map((a) => t("{supplier}: {items}", { supplier: a.supplier, items: a.items.join(", ") }));
  // Made but not delivered to anyone (every send failed): the step did not do its job, so it is not ticked (review N7).
  const reached = asked.some((a) => a.status === "sent" || a.status === "paused");
  return { ok: reached, message: [t("Quote request made for:"), ...sent, ...waiting].join("\n") };
}

/** ILMU's closing message after a run: what really happened against what the Owner asked (grilling-log Q63). */
export async function reportWithIlmu(ran: unknown): Promise<IlmuReport | null> {
  await requireRole("owner");
  const apiKey = process.env.ILMU_API_KEY?.trim();
  const input = ilmuRan.safeParse(ran);
  if (!apiKey || !input.success) return null;
  return reportIlmuRun(input.data, { apiKey, model: process.env.ILMU_ASSISTANT_MODEL?.trim(), facts: await shopFacts() });
}

const orderHref = (number: string) => `/owner/orders?view=customers&q=${encodeURIComponent(number)}&open=${encodeURIComponent(number)}`;
const restockHref = (product: string) => `${ASSISTANT_PAGES.restock[0]}?focus=${encodeURIComponent(product)}`;

async function customerOrder(number: string) {
  const online = await shopOnline();
  const orders = await online.owner().orders({ search: number, offset: 0, limit: 20, days: 0, status: "all" });
  return orders.find((order) => order.orderNumber === number);
}

export async function runIlmuStep(input: unknown): Promise<IlmuAnswer> {
  await requireRole("owner");
  const locale = await currentLanguage();
  const t = (key: string, values?: Record<string, number | string>) => translate(locale, key, values);
  const step = ilmuStep.safeParse(input);
  if (!step.success) return { ok: false, message: t("ILMU could not read this step.") };
  const request = step.data;
  // Recipes run in the browser with the cursor, on the real buttons; the server has nothing to run for them.
  if (request.action === "recipe") return { ok: false, message: t("ILMU could not read this step.") };
  if (request.action === "navigate") {
    const [href, label] = ASSISTANT_PAGES[request.page];
    return { ok: true, message: t("Opening {page}.", { page: t(label) }), href };
  }
  const result = await asResult(async (): Promise<IlmuAnswer> => {
    if (request.action === "draft_purchase") {
      // Only a draft is made (Q65): the Owner checks it, then sends it on Telegram or records it, on the review page.
      const { purchase, unpriced } = await (await shopManualPurchases()).draft(request);
      for (const path of ["/owner/buy", "/owner"]) revalidatePath(path);
      const lines = purchase.lines.map((l) => t("{item} × {quantity}", { item: l.item, quantity: l.enteredAs === "case" ? t("{count} case(s) of {size} {unit}", { count: l.quantity, size: l.caseSize, unit: l.unit }) : `${l.quantity} ${l.unit}` }));
      const message = [
        t("Purchase draft for {supplier}: {total}", { supplier: purchase.supplier, total: rm(purchase.total) }), ...lines,
        ...(unpriced.length ? [t("No price on record, so RM 0 for now: {items}. Type the price before you send.", { items: unpriced.join(", ") })] : []),
        t(purchase.telegram ? "Not sent yet: check it, then send it on Telegram or record it." : "Not sent yet: this Supplier is not on Telegram, so check it, then record it once you have ordered."),
      ].join("\n");
      // A missing price is typed on the form; a complete draft goes straight to the review.
      return { ok: true, message, href: unpriced.length ? `/owner/buy/manual/${purchase.id}` : `/owner/buy/manual/${purchase.id}/review` };
    }
    if (request.action === "orders") {
      if (request.view === "customers" && request.status === "incoming") return { ok: false, message: t("Incoming deliveries are under Purchases.") };
      const { query = "", days = 0, status = "all" } = request;
      const filters = { search: query, days, status, limit: 11, offset: 0 };
      const read = (f: typeof filters) => request.view === "customers" ? (async () => (await (await shopOnline()).owner().orders(f)).map((o) => `${o.orderNumber} · ${o.customerName} · ${rm(o.total)}`))()
        : (async () => (await (await shopFulfilment()).journeys(f)).map((o) => `PO-${o.number} · ${o.supplier}`))();
      let rows = await read(filters);
      let search = new URLSearchParams({ view: request.view, q: query, days: String(days), status });
      // ILMU narrowed the list (today only, active only, a search) and nothing matched: the Owner asked who ordered,
      // so show every order instead of "0" beside a page that has some (production, 2026-12-08).
      const narrowed = Boolean(query) || days !== 0 || status !== "all";
      if (!rows.length && narrowed) {
        const all = await read({ search: "", days: 0, status: "all", limit: 11, offset: 0 });
        if (all.length) {
          rows = all;
          search = new URLSearchParams({ view: request.view });
          return { ok: true, href: `/owner/orders?${search}`, message: [t("Nothing matched that filter, so here are all of them ({count}):", { count: all.length > 10 ? "10+" : all.length }), ...all.slice(0, 10)].join("\n") };
        }
      }
      return { ok: true, href: `/owner/orders?${search}`, message: [rows.length > 10 ? t("Showing the first 10 matching orders.") : t("Matching orders: {count}", { count: rows.length }), ...rows.slice(0, 10)].join("\n") };
    }
    if (request.action === "order" && request.number.startsWith("PO-")) {
      const id = Number(request.number.slice(3));
      if (!id) return { ok: false, message: t("Enter a valid order number.") };
      const journeys = await (await shopFulfilment()).journeys({ search: `PO-${String(id).padStart(4, "0")}`, limit: 20, offset: 0, days: 0, status: "all" });
      const row = journeys.find((order) => order.orderId === id);
      if (!row) return { ok: false, message: t("Order {order} was not found.", { order: request.number }) };
      return { ok: true, message: t("Opening order {order}.", { order: `PO-${row.number}` }), href: `/owner/orders/${id}` };
    }
    if (request.action === "order" || request.action === "pickup_ready") {
      const row = await customerOrder(request.number);
      if (!row) return { ok: false, message: t("Order {order} was not found.", { order: request.number }) };
      const href = orderHref(row.orderNumber);
      if (request.action === "order") {
        const items = row.lines.slice(0, 5).map((line) => `${line.name} × ${line.quantity}`).join(", ");
        const total = t("{order} · {total}", { order: row.orderNumber, total: rm(row.total) });
        return { ok: true, href, message: items ? `${total}\n${items}` : total };
      }
      if (row.kind !== "pickup" || (row.status !== "awaiting_payment_at_pickup" && row.status !== "paid")) {
        return { ok: false, message: t("Order {order} is not an open pickup.", { order: request.number }) };
      }
      if (row.setAside) return { ok: true, href, message: t("Order {order} is already ready for pickup.", { order: request.number }) };
      return { ok: true, href, message: t("Confirm the items for {order} have been set aside.", { order: request.number }), proposal: { action: "pickup_ready", number: row.orderNumber } };
    }
    const owner = (await appStore()).owner();
    if (request.action === "catalog") {
      const rows = matching(await owner.workspace.catalog(), request.query, (row) => row.name,
        (row) => [row.name, row.brand, row.variant, row.packaging].join(" "));
      if (!rows.length) return { ok: false, message: t("No products found for {query}.", { query: request.query }) };
      const first = rows[0]!;
      const search = rows.length === 1 ? first.name : request.query;
      const href = `/owner/workspace?q=${encodeURIComponent(search)}&updated=${Date.now()}`;
      const stock = rows.slice(0, 5).map((row) => t("{product} · on hand {onHand} · sellable {sellable}", {
        product: row.name, onHand: row.onHand, sellable: row.available,
      })).join("\n");
      const message = rows.length > 5 ? `${t("Showing 5 of {count} matching products.", { count: rows.length })}\n${stock}` : stock;
      return { ok: true, message, href };
    }
    const plan = await owner.tomorrowPlan();
    const rows = matching(plan.items, request.query, (item) => item.product);
    if (!rows.length) return { ok: false, message: t("No product on tomorrow's plan matches {query}.", { query: request.query }) };
    if (rows.length > 1) return { ok: false, message: t("Which product should I change? {products}", {
      products: rows.slice(0, 5).map((item) => item.product).join(", "),
    }) };
    const item = rows[0]!;
    const planned = request.action === "set_restock" ? request.planned : item.planned + request.delta;
    if (planned < 0 || planned > MAX_PLANNED) return { ok: false, message: t("The change must leave between 0 and {max} packs.", { max: MAX_PLANNED }) };
    if (item.planned === planned) return { ok: true, message: t("{product} is already set to {count} packs.", {
      product: item.product, count: item.planned,
    }), href: restockHref(item.product) };
    return {
      ok: true,
      message: t("Review the restock change for {date}.", { date: plan.date }),
      href: restockHref(item.product),
      proposal: { action: "restock", product: item.product, date: plan.date, previous: item.planned, planned },
    };
  });
  // A sentence with an item's or Supplier's name in it is matched by pattern, and names lose the sample prefix (D9).
  return result.ok ? result.value : { ok: false, message: explainShop(locale, result.error.replace(/(^|[\s:,(])SMP-/g, "$1")) };
}

export async function applyIlmuChange(input: unknown): Promise<IlmuAnswer> {
  await requireRole("owner");
  const locale = await currentLanguage();
  const t = (key: string, values?: Record<string, number | string>) => translate(locale, key, values);
  const proposal = ilmuProposal.safeParse(input);
  if (!proposal.success) return { ok: false, message: t("ILMU could not read this step.") };
  if (proposal.data.action === "pickup_ready") {
    const { number } = proposal.data;
    const result = await asResult(async () => {
      const row = await customerOrder(number);
      if (!row || row.kind !== "pickup" || (row.status !== "awaiting_payment_at_pickup" && row.status !== "paid")) return false;
      if (!row.setAside) await (await shopOnline()).staff((await sessionActor())?.name ?? "Owner").act(number, "set_aside");
      return true;
    });
    if (!result.ok) return { ok: false, message: t(result.error) };
    if (!result.value) return { ok: false, message: t("Order {order} is not an open pickup.", { order: number }) };
    revalidatePath("/owner/orders");
    revalidatePath("/staff", "layout");
    return { ok: true, message: t("Order {order} is ready for pickup.", { order: number }), href: orderHref(number) };
  }
  const { product, planned, previous, date } = proposal.data;
  const result = await asResult(async () => (await appStore()).owner().setPlanned(product, planned, { date, planned: previous }));
  if (!result.ok) return { ok: false, message: t(result.error) };
  revalidatePath("/owner/replenishment");
  revalidatePath("/owner/buy");
  return {
    ok: true,
    message: t("Saved {count} packs for {product}.", { count: planned, product }),
    href: `${restockHref(product)}&updated=${Date.now()}`,
  };
}
