"use server";

import { revalidatePath } from "next/cache";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { appStore, shopNegotiation } from "../../store";

/**
 * What a negotiation form shows after the tap: an error, or what happened (`done`, an English text the
 * screen translates with `values`), with the wa.me link of a message prepared for WhatsApp.
 */
export type ActResult =
  | { error: string }
  | { done: string; values?: Record<string, string | number>; link?: string | null; lines?: { text: string; values: Record<string, string | number> }[] }
  | null;

const refresh = () => {
  try {
    for (const path of ["/owner/ready", "/owner/suppliers", "/owner/buy", "/owner"]) revalidatePath(path);
    revalidatePath("/owner/suppliers/[supplier]", "page");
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

const idOf = (form: FormData) => Number(form.get("id"));

async function act(run: () => Promise<Exclude<ActResult, null | { error: string }>>): Promise<ActResult> {
  try {
    const done = await run();
    refresh();
    return done;
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

/** "Confirm suggested limits" on the Buy list (spec story 23): last price + 10% for every item without a limit. */
export async function confirmLimits(_previous: ActResult, _form: FormData): Promise<ActResult> {
  return act(async () => {
    await requireRole("owner");
    const { set, unpriced } = await (await appStore()).owner().purchasing.confirmSuggestedLimits();
    const lines = unpriced.length ? [{ text: "No price on record, so no limit: {items}", values: { items: unpriced.join(", ") } }] : [];
    return { done: set === 1 ? "1 limit confirmed." : "{count} limits confirmed.", values: { count: set }, lines };
  });
}

/** "Ask Suppliers for quotes" on the Buy list: one tap, one request per Supplier. */
export async function askForQuotes(_previous: ActResult, _form: FormData): Promise<ActResult> {
  return act(async () => {
    const started = await (await loop()).askForQuotes();
    const lines = [
      ...started.skipped.map((s) => ({ text: "{item}: not asked. {reason}", values: { item: s.item, reason: s.reason } })),
      ...started.asked.filter((a) => a.status !== "sent").map((a) => ({
        text: a.status === "prepared" ? "{supplier} is not on Telegram: send the request from WhatsApp" : a.status === "paused" ? "{supplier}: waiting, automatic sending is off" : "{supplier}: the request could not be sent",
        values: { supplier: a.supplier },
      })),
    ];
    const n = started.asked.length;
    return { done: n === 1 ? "Asked 1 Supplier. Replies are read as they come in." : "Asked {count} Suppliers. Replies are read as they come in.", values: { count: n }, lines };
  });
}

export async function sayYes(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(async () => {
    const { message, transport } = await (await loop()).yes(idOf(form), { anyway: form.get("anyway") === "1" });
    // Transport follows the Yes (ticket real-shop/07): one line on what happened to it.
    const lines = !transport ? [{ text: "Transport could not be arranged: open the order", values: {} }]
      : transport.status === "booked" ? [{ text: "Lalamove booked: {price}", values: { price: `RM ${(transport.price ?? 0).toFixed(2)}` } }]
      : transport.status === "to_book" ? [{ text: "Book the Lalamove yourself: open the order", values: {} }]
      : transport.status === "waiting" ? [{ text: "Transport waits: automatic sending is off", values: {} }]
      : [{ text: "The Supplier delivers: no transport to book", values: {} }];
    if (message.status === "sent") return { done: "Ordered. The order went to them on Telegram.", lines };
    if (message.status === "prepared") return { done: "Ordered. Send the order from WhatsApp, then tap I sent it.", link: message.link, lines };
    if (message.status === "paused") return { done: "Ordered. The message waits: automatic sending is off.", lines };
    return { done: "Ordered, but the message could not be sent: open the conversation.", lines };
  });
}

export async function sayNo(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(async () => {
    await (await loop()).no(idOf(form));
    return { done: "Not ordered. Nothing was sent." };
  });
}

export async function pasteReply(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(async () => {
    await (await loop()).paste(idOf(form), form.get("text"));
    return { done: "Their reply is in. Stockvia read it." };
  });
}

export async function enterPrices(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(async () => {
    const prices = [...form.keys()].filter((k) => k.startsWith("price-")).map((k) => {
      const raw = String(form.get(k) ?? "").trim();
      return { ingredientId: Number(k.slice(6)), unitPrice: raw === "" ? null : Number(raw.replace(/^RM\s*/i, "")) };
    });
    const arrivesOn = String(form.get("arrivesOn") ?? "").trim();
    await (await loop()).enter(idOf(form), { prices, arrivesOn: arrivesOn === "" ? null : arrivesOn });
    return { done: "Prices saved. Stockvia decided from them." };
  });
}

export async function markOrderSent(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(async () => {
    await (await loop()).markOrderSent(idOf(form));
    return { done: "Marked as sent." };
  });
}

/** "Automatic sending" (screen 23): the Owner's stop switch. */
export async function setAutomaticSending(_previous: ActResult, form: FormData): Promise<ActResult> {
  return act(async () => {
    const on = form.get("on") === "1";
    const { waiting } = await (await loop()).setAutomaticSending(on);
    // On again, nothing that waited goes by itself (ADR-0014): the Owner sends or cancels each.
    return on
      ? { done: waiting ? "Automatic sending is on. {count} waiting: choose Send or Cancel for each." : "Automatic sending is on.", values: { count: waiting } }
      : { done: "Automatic sending is off. Nothing goes out until you turn it on." };
  });
}
