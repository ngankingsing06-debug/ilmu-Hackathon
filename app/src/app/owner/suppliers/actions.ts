"use server";

import { revalidatePath } from "next/cache";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { appStore } from "../../store";

/** A one-time Telegram link for one Supplier, shown once (only its hash is kept). */
export type SupplierLinkResult = { link: string; whatsapp: string | null } | { error: string } | null;
/** What happened to the Owner's message: sent on Telegram, or prepared for WhatsApp (`link`). */
export type SendResult = { status: "sent" | "prepared" | "failed" | "paused"; link: string | null; failure: string | null } | { error: string } | null;

const refresh = (supplier?: number) => {
  try {
    revalidatePath("/owner/suppliers");
    if (supplier) revalidatePath(`/owner/suppliers/${supplier}`);
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

const supplierOf = (form: FormData) => {
  const id = Number(form.get("supplier"));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export async function makeSupplierLink(_previous: SupplierLinkResult, form: FormData): Promise<SupplierLinkResult> {
  await requireRole("owner");
  const supplier = supplierOf(form);
  if (!supplier) return { error: "Pick a Supplier." };
  try {
    const made = await (await appStore()).owner().suppliers.makeLink(supplier);
    refresh(supplier);
    return { link: made.link, whatsapp: made.whatsapp };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

export async function cancelSupplierLink(supplier: number): Promise<void> {
  await requireRole("owner");
  if (!Number.isSafeInteger(supplier)) return;
  await (await appStore()).owner().suppliers.cancelLink(supplier);
  refresh(supplier);
}

export async function sendToSupplier(_previous: SendResult, form: FormData): Promise<SendResult> {
  await requireRole("owner");
  const supplier = supplierOf(form);
  const text = form.get("text");
  if (!supplier || typeof text !== "string" || !text.trim()) return { error: "Type a message first." };
  try {
    const sent = await (await appStore()).owner().suppliers.send(supplier, text);
    refresh(supplier);
    return { status: sent.status, link: sent.link, failure: sent.failure };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}
