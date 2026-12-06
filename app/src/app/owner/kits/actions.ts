"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { shopKits } from "../../store";
import { draftFrom } from "./draft";

/** Festival Kits (ticket real-shop/15). Every action is the Owner's and only in the real shop. */
async function kits() {
  await requireRole("owner");
  const k = await shopKits();
  if (!k) throw new Error("Festival Kits are in the real shop.");
  return k;
}

const refresh = () => {
  try {
    for (const path of ["/owner/kits", "/owner", "/shop"]) revalidatePath(path);
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const festivalOf = (form: FormData) => field(form, "f").replace(/[^a-z0-9-]/g, "").slice(0, 20);

/** Publish: the kit is planned again on the server from the same choices, priced and checked there. */
export async function publishKit(form: FormData): Promise<void> {
  const f = festivalOf(form);
  let problem: string | null = null;
  try {
    const k = await kits();
    const draft = draftFrom(form);
    if (!draft) throw new Error("Choose a kit first");
    const discount = Number(field(form, "discount"));
    const expected = Number(field(form, "expected") || "0");
    await k.publish({ festival: f, draft, discountPercent: Number.isFinite(discount) ? discount : 0, posKey: field(form, "posKey") || null, expectedKits: expected });
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  redirect(problem ? `/owner/kits?f=${f}&problem=${encodeURIComponent(problem)}` : `/owner/kits?f=${f}&published=1`);
}

export async function unpublishKit(id: number): Promise<void> {
  await (await kits()).unpublish(id);
  refresh();
}

export async function confirmFestivalDate(form: FormData): Promise<void> {
  const f = festivalOf(form);
  let problem: string | null = null;
  try {
    const festival = field(form, "festival");
    if (festival !== "raya" && festival !== "haji" && festival !== "deepavali") throw new Error("Only Raya, Haji and Deepavali dates are confirmed by hand");
    await (await kits()).confirmDate({ festival, year: Number(field(form, "year")), day1: field(form, "day1") });
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  const back = field(form, "back") === "home" ? "/owner" : `/owner/kits?f=${f}`;
  redirect(problem ? `${back}${back.includes("?") ? "&" : "?"}problem=${encodeURIComponent(problem)}` : back);
}
