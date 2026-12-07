"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { wordsFor as plainWords } from "../../../errors";
import { explainShop } from "../../../../ui/locale";
import { currentLanguage } from "../../../language";
import { requireRole } from "../../../session";
import { shopManualPurchases } from "../../../store";
import type { ActResult } from "../../ready/actions";

/**
 * Manual purchases (user 2026-12-08): save a draft, delete it, send it on Telegram after the Owner's confirmation,
 * or record it as already ordered. Every action checks the Owner's session here; the package checks the Supplier,
 * the items, the quantities and the amounts.
 */
const refresh = (order?: number) => {
  try {
    for (const path of ["/owner/buy", "/owner/orders", "/owner"]) revalidatePath(path);
    revalidatePath("/owner/buy/manual/[id]", "page");
    revalidatePath("/owner/buy/manual/[id]/review", "page");
    if (order) revalidatePath(`/owner/orders/${order}`);
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

/** What went wrong, in the Owner's language, naming items as the screens do (no sample prefix): review D9. */
async function said(e: unknown): Promise<string> {
  return explainShop(await currentLanguage(), plainWords(e).replace(/(^|[\s:,(])SMP-/g, "$1"));
}

async function manual() {
  await requireRole("owner");
  return shopManualPurchases();
}

const idOf = (form: FormData) => Number(form.get("id"));

export type SaveManualResult = { ok: true; id: number } | { ok: false; error: string };

/** "Save draft" and "Review purchase": the form's values as one object; the draft's id to rewrite it. */
export async function saveManualPurchase(input: unknown, id: number | null): Promise<SaveManualResult> {
  try {
    const saved = await (await manual()).save(input, id ?? undefined);
    refresh();
    return { ok: true, id: saved.id };
  } catch (e) {
    return { ok: false, error: await said(e) };
  }
}

export async function removeManualPurchase(_previous: ActResult, form: FormData): Promise<ActResult> {
  try {
    await (await manual()).remove(idOf(form));
  } catch (e) {
    return { error: await said(e) };
  }
  refresh();
  redirect("/owner/buy");
}

/** "Send via Telegram", after the Owner ticked the confirmation. `again`: they checked the conversation after an unclear send. */
export async function sendManualPurchase(_previous: ActResult, form: FormData): Promise<ActResult> {
  if (form.get("confirm") !== "1") return { error: "Tick the box to confirm before sending" };
  let orderId: number;
  try {
    const outcome = await (await manual()).send(idOf(form), { again: form.get("again") === "1" });
    refresh();
    if (outcome.status === "failed") return { error: "The message was not sent. The draft is kept: try again, or record the order if you placed it another way." };
    if (outcome.status === "unknown") return { error: "No answer came back, so the message may or may not have reached the Supplier. Check your conversation with them before sending again." };
    orderId = outcome.orderId;
  } catch (e) {
    return { error: await said(e) };
  }
  refresh(orderId);
  redirect(`/owner/orders/${orderId}`);
}

/** "Record as already ordered": the purchase order, no message. */
export async function recordManualPurchase(_previous: ActResult, form: FormData): Promise<ActResult> {
  if (form.get("confirm") !== "1") return { error: "Tick the box to confirm before recording" };
  let orderId: number;
  try {
    orderId = (await (await manual()).record(idOf(form))).orderId;
  } catch (e) {
    return { error: await said(e) };
  }
  refresh(orderId);
  redirect(`/owner/orders/${orderId}`);
}

/** The order's page: fill in or change what was agreed while it is on the way. */
export async function setManualTerms(_previous: ActResult, form: FormData): Promise<ActResult> {
  const order = Number(form.get("order"));
  try {
    await (await manual()).setTerms(order, { expectedOn: form.get("expectedOn"), transport: form.get("transport"), payment: form.get("payment"), note: form.get("note") });
    refresh(order);
    return { done: "Saved." };
  } catch (e) {
    return { error: await said(e) };
  }
}
