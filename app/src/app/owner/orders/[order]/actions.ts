"use server";

import { revalidatePath } from "next/cache";
import { money } from "../../../../ui/owner/format";
import { wordsFor } from "../../../errors";
import { requireRole } from "../../../session";
import { shopFulfilment } from "../../../store";
import type { ActResult } from "../../ready/actions";

/**
 * The taps on an order after the Owner's Yes (ticket real-shop/07): Booked (a trip booked by hand), Arrived as
 * ordered, Differences, Paid, and a Supplier's bank details once Billplz payouts are on.
 */
const refresh = (order: number) => {
  try {
    revalidatePath(`/owner/orders/${order}`);
    revalidatePath("/owner/orders");
    revalidatePath("/owner/ready");
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

async function orders() {
  await requireRole("owner");
  const f = await shopFulfilment();
  if (!f) throw new Error("Transport and payment are only in the real shop.");
  return f;
}

const orderOf = (form: FormData) => Number(form.get("order"));

async function act(form: FormData, run: (order: number) => Promise<Exclude<ActResult, null | { error: string }>>): Promise<ActResult> {
  const order = orderOf(form);
  try {
    const done = await run(order);
    refresh(order);
    return done;
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

/** Use-by dates the form sends as `expiry-<item id>`. */
const datesOf = (form: FormData) =>
  Object.fromEntries([...form.keys()].filter((k) => k.startsWith("expiry-")).map((k) => [k.slice(7), String(form.get(k) ?? "")]));

const bookedIn = (r: { due: number; again: boolean; payment: { status: string } | null }): Exclude<ActResult, null | { error: string }> =>
  r.again ? { done: "Already booked in: nothing changed." }
    : r.payment?.status === "submitted" ? { done: "Booked in. Billplz is paying RM {due}.", values: { due: money(r.due) } }
    : !r.payment ? { done: "Booked in. More arrived than you ordered: keep it or send it back, then payment follows." }
    : { done: "Booked in. RM {due} is due for what you accepted.", values: { due: money(r.due) } };

export async function bookedByHand(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(form, async (order) => {
    await (await orders()).bookedByHand(order);
    return { done: "Marked as booked." };
  });
}

export async function arrivedAsOrdered(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(form, async (order) => bookedIn(await (await orders()).arrivedAsOrdered(order, datesOf(form))));
}

export async function arrivedWithDifferences(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(form, async (order) => {
    const lines = [...form.keys()].filter((k) => k.startsWith("arrived-")).map((k) => {
      const id = k.slice(8);
      return { ingredientId: Number(id), arrived: String(form.get(k) ?? ""), rejected: String(form.get(`rejected-${id}`) ?? "") };
    });
    return bookedIn(await (await orders()).differences(order, { lines, expiry: datesOf(form) }));
  });
}

/** "Keep at the agreed price" / "Send back" for what came beyond the order. */
export async function decideExtra(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(form, async (order) => {
    const keep = form.get("decision") === "keep";
    const r = await (await orders()).decideExtra(order, Number(form.get("item")), keep ? "keep" : "return");
    const due = { due: money(r.due) };
    if (!r.payment) return { done: keep ? "Kept. Decide the other extra items, then payment follows." : "Sending it back. Decide the other extra items, then payment follows." };
    return r.payment.status === "submitted"
      ? { done: keep ? "Kept. Billplz is paying RM {due}." : "Sending it back. Billplz is paying RM {due}.", values: due }
      : { done: keep ? "Kept. RM {due} is due." : "Sending it back: a Return claim was drafted. RM {due} is due.", values: due };
  });
}

export async function markPaid(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(form, async (order) => {
    await (await orders()).markPaid(order, form.get("reference"));
    return { done: "Paid. Nothing more to do for this order." };
  });
}

export async function saveBankAccount(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(form, async () => {
    await (await orders()).setBankAccount(Number(form.get("supplier")), {
      bankCode: form.get("bankCode"), accountNumber: form.get("accountNumber"), accountName: form.get("accountName"),
    });
    return { done: "Bank details saved. Only the last 4 digits are shown." };
  });
}
