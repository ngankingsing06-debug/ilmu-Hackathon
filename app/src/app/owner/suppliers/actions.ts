"use server";

import { revalidatePath } from "next/cache";
import { qrModules } from "../../../ui/shop/qr";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { appStore } from "../../store";

/**
 * A one-time Telegram link for one Supplier, shown once (only its hash is kept): the link, the invitation to share
 * any way, and its QR code (side in modules, one SVG path) to scan face to face (pic/suppliers-telegram/01, 02).
 */
export type SupplierLinkResult = { link: string; invite: string; qr: { size: number; path: string } } | { error: string } | null;
/** What happened to the Owner's message: sent on Telegram, or waiting (for their tap, or automatic sending). */
export type SendResult = { status: "sent" | "prepared" | "failed" | "paused"; waitsFor: "link" | "switch" | null; failure: string | null } | { error: string } | null;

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
    const { size, path } = qrModules(made.link);
    return { link: made.link, invite: made.invite, qr: { size, path } };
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
    return { status: sent.status, waitsFor: sent.waitsFor ?? null, failure: sent.failure };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}
