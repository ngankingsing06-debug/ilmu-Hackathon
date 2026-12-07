"use server";

import { revalidatePath } from "next/cache";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { shopNegotiation } from "../../store";
import type { ActResult } from "../ready/actions";

/**
 * The trust ladder's taps (ticket real-shop/19, ADR-0014; pic/stockvia-shop-9-trust-and-waste.png 44–47, 53):
 * allow or stop one Supplier, send or cancel what waited, "Read wrong" and "Cancel order" on an order Stockvia
 * placed, the delivery check, and the weekly total. Only in the real shop.
 */
type MessageResult = { error: string } | { done: string; values?: Record<string, string | number>; supplierId: number; text: string } | null;
type CheckResult = { error: string } | { done: string; values?: Record<string, string | number>; message: { supplierId: number; text: string } | null } | null;

const refresh = () => {
  try {
    for (const path of ["/owner/suppliers", "/owner/ready", "/owner", "/owner/orders", "/owner/quotes/limits"]) revalidatePath(path);
    revalidatePath("/owner/orders/[order]", "page");
    revalidatePath("/owner/orders/[order]/check", "page");
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

async function loop() {
  await requireRole("owner");
  const negotiation = await shopNegotiation();
  if (!negotiation) throw new Error("The agent negotiates only in the real shop.");
  return negotiation;
}

const idOf = (form: FormData, name = "id") => Number(form.get(name));

/** Screen 45 "Yes, allow". A refusal (below 5, a channel the Owner sends by hand) is shown, not thrown (review r1, N-9). */
export async function allowSupplier(_previous: ActResult, form: FormData): Promise<ActResult> {
  try {
    await (await loop()).allowSupplier(idOf(form, "supplier"));
    refresh();
    return { done: "Allowed: Stockvia orders the round's best offer from them within your limits. Stop it any time on Suppliers." };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

/** Screen 44 "Stop: every order waits for me". The count is kept. */
export async function stopSupplier(_previous: ActResult, form: FormData): Promise<ActResult> {
  try {
    await (await loop()).stopSupplier(idOf(form, "supplier"));
    refresh();
    return { done: "Stopped: every order from them waits for your Yes. Their count is kept." };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

/** One message that waited while automatic sending was off: sent now, by the Owner's tap. */
export async function sendWaiting(_previous: ActResult, form: FormData): Promise<ActResult> {
  try {
    const sent = await (await loop()).sendWaiting(idOf(form));
    refresh();
    return sent.status === "prepared" ? { done: "Prepared: send it from WhatsApp.", link: sent.link }
      : sent.status === "failed" ? { error: sent.failure ?? "Not sent" }
      : { done: "Sent." };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

/** One message that waited: cancelled (an order whose message never went is cancelled with it). */
export async function cancelWaiting(_previous: ActResult, form: FormData): Promise<ActResult> {
  try {
    await (await loop()).cancelWaiting(idOf(form));
    refresh();
    return { done: "Cancelled: it will not be sent." };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

/** Screen 46 "Read wrong": the Supplier back to 0, and a message to them for the Owner to send. */
export async function readWrongOrder(_previous: MessageResult, form: FormData): Promise<MessageResult> {
  try {
    const made = await (await loop()).readWrong(idOf(form));
    refresh();
    return { done: "Back to 0: every order from them waits for your Yes again. Check the message, then Send.", supplierId: made.supplierId, text: made.text };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

/** Screen 46 "Cancel order": the order cancelled, and a message to them for the Owner to send. */
export async function cancelAutoOrder(_previous: MessageResult, form: FormData): Promise<MessageResult> {
  try {
    const made = await (await loop()).cancelOrder(idOf(form));
    refresh();
    return { done: "Order cancelled. Check the message, then Send.", supplierId: made.supplierId, text: made.text };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

/** Screen 53: the Owner's choice per line. */
export async function checkDelivery(_previous: CheckResult, form: FormData): Promise<CheckResult> {
  try {
    const orderId = idOf(form, "order");
    const lines = form.getAll("line").map((raw) => {
      const id = String(raw);
      return { ingredientId: Number(id), delivered: form.get(`delivered-${id}`), arrived: form.get(`arrived-${id}`), written: form.get(`written-${id}`) ?? undefined, verdict: form.get(`verdict-${id}`) ?? undefined };
    });
    const checked = await (await loop()).checkDelivery(orderId, { lines });
    refresh();
    const verdicts = checked.lines.map((l) => l.verdict);
    const done = verdicts.includes("read_wrong") ? "Checked. Stockvia read it wrong: they are back to 0, and the order now has the price they wrote."
      : verdicts.includes("changed") ? "Checked. They changed it or sent less: their count is kept."
      // Only an order Stockvia placed by itself counts one more reading right; an Owner-Yes order adds nothing (review r2, 11).
      : checked.placedBy === "agent" ? "Checked. It matched: one more reading right." : "Checked. It matched.";
    return { done, message: checked.message };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

/** Limits: Stockvia's own orders this week, all Suppliers together (Mon–Sun). */
export async function setWeeklyCap(_previous: ActResult, form: FormData): Promise<ActResult> {
  try {
    const raw = String(form.get("cap") ?? "").replace(",", ".").replace(/^RM\s*/i, "");
    await (await loop()).setWeeklyCap(raw.trim() === "" ? null : Number(raw));
    refresh();
    return { done: "Saved." };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}
