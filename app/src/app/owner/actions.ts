"use server";

import { revalidatePath } from "next/cache";
import {
  RETURN_OUTCOMES,
  SUPPLIER_REPLIES,
  type OwnerBuy,
  type OwnerMessages,
  type OwnerNegotiation,
  type OwnerPlan,
  type OwnerPosFormat,
  type OwnerPosImport,
  type OwnerQuotes,
  type OwnerReadQuote,
  type OwnerReadReply,
  type OwnerReplyValues,
  type OwnerTracking,
} from "../../packages/screens/index";
import { appStore } from "../store";
import { refuseOrderDraftInShop } from "./old-purchasing";
import { currentLanguage } from "../language";
import { asResult, requireRole } from "../session";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** Every Owner action: Owner only, errors back as words, the Owner's pages refreshed. */
async function run<T>(work: (owner: Awaited<ReturnType<typeof ownerScreens>>) => Promise<T>): Promise<Result<T>> {
  await requireRole("owner");
  const result = await asResult(async () => work(await ownerScreens()));
  revalidatePath("/owner", "layout");
  return result;
}
/** The Owner's screens, writing to Suppliers in the language the Owner reads (r2, n6). */
const ownerScreens = async () => {
  const owner = (await appStore()).owner();
  const locale = await currentLanguage();
  if ((await owner.language()) !== locale) await owner.setLanguage(locale);
  return owner;
};

const bad = (error: string) => ({ ok: false as const, error });
const isText = (v: unknown): v is string => typeof v === "string";
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** `format`: the Owner's column picks for this shop's POS (checked again field by field in screens). */
export async function importPos(csv: unknown, format?: unknown): Promise<Result<OwnerPosImport>> {
  if (!isText(csv)) return bad("Choose the CSV file the POS exported");
  if (format !== undefined && (typeof format !== "object" || format === null)) return bad("Could not read those columns");
  const at = new Date().toISOString();
  return run((o) => o.importPos(csv, format as OwnerPosFormat | undefined, at));
}

export async function importSamplePos(): Promise<Result<OwnerPosImport>> {
  const at = new Date().toISOString();
  return run((o) => o.importSamplePos(at));
}

export async function setPlanned(product: unknown, planned: unknown): Promise<Result<OwnerPlan>> {
  if (!isText(product) || !isNumber(planned)) return bad("Could not read that number");
  return run((o) => o.setPlanned(product, planned));
}

export async function setBuyQuantity(lineId: unknown, quantity: unknown): Promise<Result<OwnerBuy>> {
  if (!isNumber(lineId) || !isNumber(quantity)) return bad("Could not read that number");
  return run((o) => o.setBuyQuantity(lineId, quantity));
}

/** The season buy from the Buy list's banner (ticket real-shop/08): a form action; the page refreshes. */
export async function setSeasonBuy(festival: string | null): Promise<void> {
  if (festival !== null && !isText(festival)) return;
  await run((o) => o.setSeasonBuy(festival));
}

export async function editMessage(id: unknown, text: unknown): Promise<Result<OwnerMessages>> {
  if (!isText(id) || !isText(text)) return bad("Could not read that message");
  return run((o) => o.editMessage(id, text));
}

export async function switchMessage(id: unknown, on: unknown): Promise<Result<OwnerMessages>> {
  if (!isText(id) || typeof on !== "boolean") return bad("Could not read that switch");
  return run((o) => o.switchMessage(id, on));
}

export async function markSent(id: unknown): Promise<Result<void>> {
  if (!isText(id)) return bad("Could not read that message");
  return run((o) => { refuseOrderDraftInShop(id); return o.markSent(id); });
}

export async function skipMessage(id: unknown): Promise<Result<void>> {
  if (!isText(id)) return bad("Could not read that message");
  return run((o) => o.skipMessage(id));
}

export async function recordReply(orderId: unknown, reply: unknown): Promise<Result<OwnerTracking>> {
  const known = SUPPLIER_REPLIES.find((r) => r === reply);
  if (!isNumber(orderId) || !known) return bad("Pick what the Supplier said");
  return run((o) => o.recordReply(orderId, known));
}

export async function markPaid(orderId: unknown): Promise<Result<OwnerTracking>> {
  if (!isNumber(orderId)) return bad("Unknown order");
  return run((o) => o.markPaid(orderId));
}

export async function setMonthlyTerms(orderId: unknown, dueOn: unknown): Promise<Result<OwnerTracking>> {
  return run((o) => {
    if (!isNumber(orderId) || !isText(dueOn)) throw new Error("Enter a real date");
    return o.setMonthlyTerms(orderId, dueOn);
  });
}

export async function returnOutcome(returnId: unknown, outcome: unknown): Promise<Result<OwnerTracking>> {
  const known = RETURN_OUTCOMES.find((r) => r === outcome);
  if (!isNumber(returnId) || !known) return bad("Pick what the Supplier did");
  return run((o) => o.returnOutcome(returnId, known));
}

// ---- Quotes step and the AI Purchasing Assistant (pic/stockvia-quotes-1…6). Values are checked again in screens. ----

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

export async function draftCounterOffer(ingredientId: unknown, supplierId: unknown): Promise<Result<{ id: number }>> {
  if (!isId(ingredientId) || !isId(supplierId)) return bad("Unknown item");
  return run((o) => o.purchasing.draftCounterOffer(ingredientId, supplierId));
}

export async function markCounterSent(id: unknown): Promise<Result<OwnerNegotiation>> {
  if (!isId(id)) return bad("Unknown negotiation");
  return run((o) => o.purchasing.markCounterSent(id));
}

/** `input`: the pasted text, or a screenshot (JPEG data URI) read in two steps by ILMU. */
export async function readReply(id: unknown, input: unknown): Promise<Result<OwnerReadReply>> {
  if (!isId(id) || typeof input !== "object" || input === null) return bad("Could not read that reply");
  const { text, screenshot } = input as { text?: unknown; screenshot?: unknown };
  if (screenshot !== undefined && !isText(screenshot)) return bad("That screenshot could not be sent. Try again, or paste the text.");
  if (screenshot === undefined && !isText(text)) return bad("Paste their reply first");
  return run((o) => o.purchasing.readReply(id, screenshot !== undefined ? { screenshot } : { text: text as string }));
}

/**
 * `confirmed`: the Owner confirmed a price far from what the shop knows (review r3, I3). `entered`: the
 * Owner typed or changed the values, so the thread says "entered by you" (review r4).
 */
export async function saveReply(id: unknown, text: unknown, values: unknown, confirmed?: unknown, entered?: unknown): Promise<Result<OwnerNegotiation>> {
  if (!isId(id) || !isText(text) || typeof values !== "object" || values === null) return bad("Could not read that reply");
  return run((o) => o.purchasing.saveReply(id, { text, values: values as OwnerReplyValues, confirmed: confirmed === true, entered: entered === true }));
}

export async function acceptOffer(id: unknown): Promise<Result<OwnerNegotiation>> {
  if (!isId(id)) return bad("Unknown negotiation");
  return run((o) => o.purchasing.accept(id));
}

export async function decideMyself(id: unknown): Promise<Result<OwnerNegotiation>> {
  if (!isId(id)) return bad("Unknown negotiation");
  return run((o) => o.purchasing.decideMyself(id));
}

export async function agreeAsOwner(id: unknown): Promise<Result<OwnerNegotiation>> {
  if (!isId(id)) return bad("Unknown negotiation");
  return run((o) => o.purchasing.agreeAsOwner(id));
}

export async function closeNegotiation(id: unknown, reason?: unknown): Promise<Result<OwnerNegotiation>> {
  if (!isId(id)) return bad("Unknown negotiation");
  return run((o) => o.purchasing.close(id, isText(reason) ? reason : undefined));
}

export async function askForQuote(ingredientId: unknown, supplierId: unknown): Promise<Result<{ supplier: string; text: string; link: string; demo: boolean }>> {
  if (!isId(ingredientId) || !isId(supplierId)) return bad("Unknown item");
  return run((o) => o.purchasing.askForQuote(ingredientId, supplierId));
}

export async function markQuoteRequestSent(ingredientId: unknown, supplierId: unknown): Promise<Result<void>> {
  if (!isId(ingredientId) || !isId(supplierId)) return bad("Unknown item");
  return run((o) => o.purchasing.markQuoteRequestSent(ingredientId, supplierId));
}

export async function setItemLimit(ingredientId: unknown, max: unknown): Promise<Result<void>> {
  if (!isId(ingredientId) || (max !== null && !isNumber(max))) return bad("Enter the limit as an amount in RM");
  return run((o) => o.purchasing.setItemLimit(ingredientId, max));
}

/** "Confirm all" (spec story 23): every item without a limit gets the last known price + 10%. */
export async function confirmSuggestedLimits(): Promise<Result<{ set: number; unpriced: string[] }>> {
  return run((o) => o.purchasing.confirmSuggestedLimits());
}

export async function setOrderLimit(max: unknown): Promise<Result<void>> {
  if (max !== null && !isNumber(max)) return bad("Enter the limit as an amount in RM");
  return run((o) => o.purchasing.setOrderLimit(max));
}

export async function setMayNegotiate(supplierId: unknown, may: unknown): Promise<Result<void>> {
  if (!isId(supplierId) || typeof may !== "boolean") return bad("Could not read that switch");
  return run((o) => o.purchasing.setMayNegotiate(supplierId, may));
}

/** Needs you → "Order at their price list": close the negotiation and order the fallback (r2, N5). */
export async function orderAtFallback(id: unknown): Promise<Result<OwnerQuotes>> {
  if (!isId(id)) return bad("Unknown negotiation");
  return run((o) => o.purchasing.orderAtFallback(id));
}

/** Buy the item from that Supplier (null: back to the recommendation). */
export async function chooseSupplier(ingredientId: unknown, supplierId: unknown): Promise<Result<OwnerQuotes>> {
  if (!isId(ingredientId) || (supplierId !== null && !isId(supplierId))) return bad("Unknown Supplier");
  return run((o) => o.purchasing.chooseSupplier(ingredientId, supplierId));
}

export async function readQuote(ingredientId: unknown, supplierId: unknown, input: unknown): Promise<Result<OwnerReadQuote>> {
  if (!isId(ingredientId) || !isId(supplierId) || typeof input !== "object" || input === null) return bad("Could not read that quote");
  const { text, screenshot } = input as { text?: unknown; screenshot?: unknown };
  if (screenshot !== undefined && !isText(screenshot)) return bad("That screenshot could not be sent. Try again, or paste the text.");
  if (screenshot === undefined && !isText(text)) return bad("Paste their reply first");
  return run((o) => o.purchasing.readQuote(ingredientId, supplierId, screenshot !== undefined ? { screenshot } : { text: text as string }));
}

export async function addQuote(ingredientId: unknown, supplierId: unknown, source: unknown, text: unknown, values: unknown, confirmed?: unknown): Promise<Result<OwnerQuotes>> {
  if (!isId(ingredientId) || !isId(supplierId)) return bad("Pick the Supplier");
  if (source !== "reply" && source !== "price_list") return bad("Pick whether this is their reply or a price list");
  if (text !== null && !isText(text)) return bad("Could not read that quote");
  if (typeof values !== "object" || values === null) return bad("Could not read that quote");
  return run((o) => o.purchasing.addQuote(ingredientId, supplierId, { source, text, values: values as OwnerReplyValues, confirmed: confirmed === true }));
}

export async function draftOrderAsk(supplierId: unknown): Promise<Result<{ supplier: string; text: string; link: string; demo: boolean }>> {
  if (!isId(supplierId)) return bad("Unknown Supplier");
  return run((o) => o.purchasing.draftOrderAsk(supplierId));
}

export async function markOrderAskSent(supplierId: unknown): Promise<Result<OwnerQuotes>> {
  if (!isId(supplierId)) return bad("Unknown Supplier");
  return run((o) => o.purchasing.markOrderAskSent(supplierId));
}

export async function answerOrderAsk(supplierId: unknown, text: unknown, deliveryFee: unknown, total: unknown): Promise<Result<OwnerQuotes>> {
  if (!isId(supplierId) || !isText(text)) return bad("Paste their reply first");
  if ((deliveryFee !== null && !isNumber(deliveryFee)) || (total !== null && !isNumber(total))) return bad("Enter the new total as an amount in RM");
  return run((o) => o.purchasing.answerOrderAsk(supplierId, { text, deliveryFee, total }));
}

/** A whole-order answer handed to the Owner (review r4, B3): "I misread it", "Accept RM x", "No discount". */
export async function reenterOrderAsk(supplierId: unknown): Promise<Result<OwnerQuotes>> {
  if (!isId(supplierId)) return bad("Unknown Supplier");
  return run((o) => o.purchasing.reenterOrderAsk(supplierId));
}

/** `confirmed`: the Owner said yes to a total far below the order (review r5, R5-3). */
export async function acceptOrderAskAsOwner(supplierId: unknown, confirmed?: unknown): Promise<Result<OwnerQuotes>> {
  if (!isId(supplierId)) return bad("Unknown Supplier");
  return run((o) => o.purchasing.acceptOrderAskAsOwner(supplierId, { confirmed: confirmed === true }));
}

export async function declineOrderAsk(supplierId: unknown): Promise<Result<OwnerQuotes>> {
  if (!isId(supplierId)) return bad("Unknown Supplier");
  return run((o) => o.purchasing.declineOrderAsk(supplierId));
}

/** "Next · messages": tonight's drafts become the whole-order comparison's orders. */
export async function useComparison(): Promise<Result<void>> {
  return run((o) => { refuseOrderDraftInShop("order:"); return o.purchasing.useComparison(); });
}

/**
 * Demo only (review r4 I-D): a judge who opens the Owner first has an empty morning, so the
 * receiving → return → buying loop is invisible. This plays the staff's morning for them through
 * the same Staff screens a person would use for shelf counts and manual receiving. A step already done
 * (the judge did part of it as staff) is skipped.
 */
export async function playMorning(): Promise<Result<null>> {
  await requireRole("owner");
  const result = await asResult(async () => {
    const staff = (await appStore()).staff("Aina");
    const r = staff.receiving;
    const step = async (work: () => Promise<unknown>) => {
      try {
        await work();
      } catch {
        // already done, or not possible from here: leave it as it is
      }
    };
    await step(() => staff.confirmBakePlan({}));
    const states = Object.fromEntries((await r.today()).map((d) => [d.key, d.state]));

    for (const key of ["tepung-maju", "dairy-segar"]) {
      if (states[key] === "done") continue;
      await step(() => r.skipInvoice(key));
      const delivery = await r.open(key);
      for (const line of delivery.lines) {
        if (line.arrived === null && line.ordered !== null) await r.chooseArrived(key, line.id, line.ordered);
        if (!line.decided) await r.decide(key, line.id, key === "tepung-maju" ? 2 : 0);
        if (line.expiryDate === null) await r.setExpiry(key, line.id, key === "tepung-maju" ? "2027-04-30" : "2026-12-06");
      }
      const checked = await r.open(key);
      const methods = Object.fromEntries(checked.lines.filter((line) => (line.decided?.rejected ?? 0) > 0).map((line) => [line.id, "later" as const]));
      await r.close(key, methods);
    }
    return null;
  });
  revalidatePath("/", "layout");
  return result;
}

/**
 * The Owner's usual minutes a week for buying, without Stockvia (the burden account's baseline,
 * ticket real-shop/04). A form action: the page shows the new numbers after it.
 */
export async function saveBaseline(form: FormData): Promise<void> {
  const minutes = Number(form.get("minutes"));
  if (!Number.isInteger(minutes)) return;
  await run((o) => o.setBaseline(minutes));
}
