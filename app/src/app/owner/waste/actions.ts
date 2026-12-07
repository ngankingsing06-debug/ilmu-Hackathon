"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { shopWaste } from "../../store";

/** Less waste (ticket real-shop/20, design 48–51). Every action is the Owner's and only in the real shop. */
async function waste() {
  await requireRole("owner");
  const w = await shopWaste();
  if (!w) throw new Error("Less waste is in the real shop.");
  return w;
}

const refresh = () => {
  try {
    for (const path of ["/owner/waste", "/owner", "/staff", "/shop", "/owner/sets"]) revalidatePath(path);
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const batchOf = (form: FormData) => {
  const productId = Number(field(form, "product"));
  const date = field(form, "date");
  if (!Number.isInteger(productId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Reload the page and try again");
  return { productId, date };
};
const back = (problem: string | null, ok: string) => redirect(problem ? `/owner/waste?problem=${encodeURIComponent(problem)}` : ok);

/** "Clear all N": every pack of the date at one price above cost; the page then shows the POS key and the labels. */
export async function clearBatch(form: FormData): Promise<void> {
  let problem: string | null = null;
  try {
    const { productId, date } = batchOf(form);
    await (await waste()).clear(productId, date);
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  back(problem, "/owner/waste?done=clear");
}

export async function notNowBatch(form: FormData): Promise<void> {
  let problem: string | null = null;
  try {
    const { productId, date } = batchOf(form);
    await (await waste()).notNow(productId, date);
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  back(problem, "/owner/waste");
}

/** "Make the set": a clearance set on the shop page through the date (it may pass the 5% limit, never below cost). */
export async function makeClearanceSet(form: FormData): Promise<void> {
  let problem: string | null = null;
  try {
    const { productId, date } = batchOf(form);
    await (await waste()).makeSet(productId, date);
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  back(problem, "/owner/waste?done=set");
}

const donatePath = (productId: number, date: string) => `/owner/waste/donate/${productId}/${date}`;

export async function saveFoodBank(form: FormData): Promise<void> {
  const { productId, date } = batchOf(form);
  let problem: string | null = null;
  try {
    await (await waste()).saveFoodBank({ name: field(form, "name"), whatsapp: field(form, "whatsapp") || null, leadDays: Number(field(form, "leadDays")) });
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  redirect(`${donatePath(productId, date)}${problem ? `?problem=${encodeURIComponent(problem)}` : ""}`);
}

/** "Send from my WhatsApp": the donation now waits for the pickup (Staff get the task), then WhatsApp opens with the message. */
export async function sendDonation(form: FormData): Promise<void> {
  const { productId, date } = batchOf(form);
  let link: string | null = null;
  let problem: string | null = null;
  try {
    link = (await (await waste()).offerDonation(productId, date)).link;
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  redirect(link ?? `${donatePath(productId, date)}?problem=${encodeURIComponent(problem ?? "")}`);
}

/** "Took N of M" → "Donated ✓" (N = 0: not collected, back on the list). */
export async function recordDonation(form: FormData): Promise<void> {
  const { productId, date } = batchOf(form);
  let problem: string | null = null;
  try {
    await (await waste()).recordDonation(productId, date, Number(field(form, "taken")));
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  redirect(problem ? `${donatePath(productId, date)}?problem=${encodeURIComponent(problem)}` : "/owner/waste?done=donated");
}
