"use server";

import { revalidatePath } from "next/cache";
import {
  RETURN_OUTCOMES,
  type OwnerBuy,
  type OwnerMessages,
  type OwnerPlan,
  type OwnerPosFormat,
  type OwnerPosImport,
  type OwnerTracking,
} from "../../packages/screens/index";
import { appStore, shopFestivals } from "../store";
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

/** The Owner's tick that a festival date from the holiday list is right (festival-tracker, user 2026-12-07). */
export async function confirmFestival(key: string, year: number): Promise<void> {
  if (!isText(key) || !Number.isInteger(year)) return;
  await requireRole("owner");
  await (await shopFestivals()).confirm(key, year);
  revalidatePath("/owner/buy");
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
  // Only Returns are sent from Messages: orders go out from Ready to order after the Owner's Yes (build review r3).
  if (id.startsWith("order:")) return bad("In the shop, orders go out from Ready to order after your Yes");
  return run((o) => o.markSent(id));
}

export async function skipMessage(id: unknown): Promise<Result<void>> {
  if (!isText(id)) return bad("Could not read that message");
  return run((o) => o.skipMessage(id));
}

export async function returnOutcome(returnId: unknown, outcome: unknown): Promise<Result<OwnerTracking>> {
  const known = RETURN_OUTCOMES.find((r) => r === outcome);
  if (!isNumber(returnId) || !known) return bad("Pick what the Supplier did");
  return run((o) => o.returnOutcome(returnId, known));
}

// ---- Quotes step and the AI Purchasing Assistant (pic/stockvia-quotes-1…6). Values are checked again in screens. ----

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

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

/**
 * The Owner's usual minutes a week for buying, without Stockvia (the burden account's baseline,
 * ticket real-shop/04). A form action: the page shows the new numbers after it.
 */
export async function saveBaseline(form: FormData): Promise<void> {
  const minutes = Number(form.get("minutes"));
  if (!Number.isInteger(minutes)) return;
  await run((o) => o.setBaseline(minutes));
}
