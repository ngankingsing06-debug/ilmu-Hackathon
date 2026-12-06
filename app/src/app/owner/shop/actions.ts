"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { shopOnline } from "../../store";

/** The Owner's side of the customer shop (ticket real-shop/11). Every action is the Owner's and only in the real shop. */
async function online() {
  await requireRole("owner");
  const shop = await shopOnline();
  if (!shop) throw new Error("The shop page is in the real shop.");
  return shop.owner();
}

const refresh = () => {
  try {
    for (const path of ["/owner/shop", "/owner", "/shop"]) revalidatePath(path);
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};
const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** Run one save and go back to the settings page with what happened. */
async function save(run: () => Promise<void>, done: string): Promise<never> {
  let problem: string | null = null;
  try {
    await run();
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  redirect(problem ? `/owner/shop?problem=${encodeURIComponent(problem)}` : `/owner/shop?saved=${encodeURIComponent(done)}`);
}

export async function saveShopDetails(form: FormData): Promise<void> {
  await save(async () => {
    await (await online()).saveSettings({
      businessName: field(form, "businessName"), registrationNumber: field(form, "registrationNumber"), address: field(form, "address"), phone: field(form, "phone"),
      lineLimit: Number(field(form, "lineLimit")), doorCallAbove: Number(field(form, "doorCallAbove")),
    });
  }, "details");
}

/** Opening hours: a weekday with both times is open; with neither it is closed. */
export async function saveShopHours(form: FormData): Promise<void> {
  await save(async () => {
    const rows = [];
    for (let weekday = 0; weekday <= 6; weekday++) {
      const opens = field(form, `opens-${weekday}`), closes = field(form, `closes-${weekday}`);
      if (!opens && !closes) continue;
      if (!opens || !closes) throw new Error("Give both an opening and a closing time, or leave both empty for a closed day");
      rows.push({ weekday, opens: opens.slice(0, 5), closes: closes.slice(0, 5) });
    }
    await (await online()).setHours(rows);
  }, "hours");
}

/** The delivery area (one line per area: name, first postcode, last postcode, fee) and the daily slot. */
export async function saveShopDelivery(form: FormData): Promise<void> {
  await save(async () => {
    const zones = field(form, "zones").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
      const [name = "", from = "", to = "", fee = ""] = line.split(",").map((p) => p.trim());
      if (!name || !from || !to || fee === "" || !Number.isFinite(Number(fee))) throw new Error("Write each delivery area as: name, first postcode, last postcode, fee");
      return { name, from, to, fee: Number(fee) };
    });
    const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => form.get(`slot-day-${d}`) === "on");
    const starts = field(form, "starts").slice(0, 5), ends = field(form, "ends").slice(0, 5), orderBy = field(form, "orderBy").slice(0, 5);
    if (days.length && (!starts || !ends || !orderBy)) throw new Error("Give the delivery slot's start, end and order-by time");
    const shop = await online();
    await shop.setZones(zones);
    await shop.setSlots(days.map((weekday) => ({ weekday, starts, ends, orderBy })));
  }, "delivery");
}

export async function setShopListed(form: FormData): Promise<void> {
  await save(async () => {
    await (await online()).setListed(Number(field(form, "productId")), field(form, "listed") === "true");
  }, "items");
}

/** The Owner's tick of a DuitNow door payment against the bank app (the home page's card). */
export async function tickDoorPayment(form: FormData): Promise<void> {
  let problem: string | null = null;
  try {
    await (await online()).tickDoorPayment(field(form, "order"));
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  redirect(problem ? `/owner?problem=${encodeURIComponent(problem)}` : "/owner#online");
}

/** "OK" on a count-check line, or the Owner's pick between receipts that could be the order's (the home page's card). */
export async function okCountCheck(form: FormData): Promise<void> {
  let problem: string | null = null;
  try {
    const shop = await online();
    const receipt = Number(field(form, "receipt"));
    if (field(form, "receipt")) await shop.pickReceipt(field(form, "order"), receipt);
    else await shop.okCount(field(form, "order"));
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  redirect(problem ? `/owner?problem=${encodeURIComponent(problem)}` : "/owner#online");
}
