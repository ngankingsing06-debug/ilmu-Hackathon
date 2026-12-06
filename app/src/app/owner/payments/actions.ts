"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { shopOnline } from "../../store";

/**
 * The Owner's taps for online payment (ticket real-shop/12): the test payment and the switch in Manage →
 * Connections, "I've refunded", "Book it anyway", and "OK" on a payment that matched no order. Only in the real shop.
 */
async function payments() {
  await requireRole("owner");
  const online = await shopOnline();
  if (!online) throw new Error("Online payment is in the real shop.");
  return online.payments();
}

const refresh = () => {
  try {
    revalidatePath("/owner", "layout");
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

async function origin(): Promise<string> {
  const configured = process.env.STOCKVIA_SHOP_URL?.trim();
  if (configured) return new URL(configured).origin;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

const CONNECTIONS = "/owner/workspace?view=connections";

/** "Make a test payment (RM 1.00)": on to HitPay's page; it comes back to Connections. */
export async function startTestPayment(): Promise<void> {
  let to: string;
  try {
    to = (await (await payments()).startTest(await origin())).url;
  } catch (e) {
    unstable_rethrow(e);
    to = `${CONNECTIONS}&problem=${encodeURIComponent(wordsFor(e))}`;
  }
  redirect(to);
}

/** The switch: on only while HitPay is connected and after HitPay confirmed the test payment. */
export async function setOnlinePayment(form: FormData): Promise<void> {
  let problem: string | null = null;
  try {
    await (await payments()).setLive(String(form.get("on") ?? "") === "true");
    refresh();
  } catch (e) {
    unstable_rethrow(e);
    problem = wordsFor(e);
  }
  redirect(problem ? `${CONNECTIONS}&problem=${encodeURIComponent(problem)}` : CONNECTIONS);
}

/** "I've refunded RM 6.90": the Owner did it in HitPay's dashboard or the bank app; now the customer's page says so. */
export async function refundOnline(form: FormData): Promise<void> {
  const order = String(form.get("order") ?? "");
  const amount = Number(form.get("amount") ?? "");
  let problem: string | null = null;
  try {
    if (!/^SV-[0-9]{1,8}$/.test(order) || !(amount > 0)) throw new Error("That cannot be done from here.");
    await (await payments()).refund(order, amount);
    refresh();
  } catch (e) {
    unstable_rethrow(e);
    problem = wordsFor(e);
  }
  redirect(problem ? `/owner?problem=${encodeURIComponent(problem)}#online` : "/owner#online");
}

/** "Book it anyway": Lalamove at its new price for a packed order. */
export async function bookRiderAnyway(form: FormData): Promise<void> {
  const order = String(form.get("order") ?? "");
  let problem: string | null = null;
  try {
    if (!/^SV-[0-9]{1,8}$/.test(order)) throw new Error("That cannot be done from here.");
    const result = await (await payments()).bookRiderAnyway(order);
    if (result.kind === "failed") problem = result.reason;
    if (result.kind === "manual") problem = result.instructions;
    refresh();
  } catch (e) {
    unstable_rethrow(e);
    problem = wordsFor(e);
  }
  redirect(problem ? `/owner?problem=${encodeURIComponent(problem)}#online` : "/owner#online");
}

/** "OK" on a HitPay payment that matched no order (or another amount): the Owner has looked at it. */
export async function paymentProblemSeen(form: FormData): Promise<void> {
  const id = Number(form.get("id") ?? "");
  if (Number.isInteger(id) && id > 0) {
    await (await payments()).problemSeen(id);
    refresh();
  }
  redirect("/owner#online");
}
