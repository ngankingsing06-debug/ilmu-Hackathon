"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { shopSets } from "../../store";

/** "New set found" (ticket real-shop/10). Every action is the Owner's and only in the real shop. */
async function sets() {
  await requireRole("owner");
  const s = await shopSets();
  if (!s) throw new Error("Sets are in the real shop.");
  return s;
}

const refresh = () => {
  try {
    for (const path of ["/owner/sets", "/owner/workspace"]) revalidatePath(path);
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** Publish: the price is computed on the server from the catalogue and the discount chosen (0 or the limit). */
export async function publishSet(form: FormData): Promise<void> {
  let problem: string | null = null;
  try {
    const s = await sets();
    const discount = Number(field(form, "discount"));
    await s.publish({ a: field(form, "a"), b: field(form, "b"), discountPercent: Number.isFinite(discount) ? discount : 0, posKey: field(form, "posKey") || null });
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  redirect(problem ? `/owner/sets?problem=${encodeURIComponent(problem)}` : "/owner/sets?published=1");
}

export async function notNowSet(form: FormData): Promise<void> {
  await (await sets()).notNow(field(form, "a"), field(form, "b"));
  refresh();
  redirect("/owner/sets");
}

export async function unpublishSet(id: number): Promise<void> {
  await (await sets()).unpublish(id);
  refresh();
}

export async function saveSetLimit(form: FormData): Promise<void> {
  let problem: string | null = null;
  try {
    await (await sets()).setCap(Number(field(form, "cap")));
    refresh();
  } catch (e) {
    problem = wordsFor(e);
  }
  redirect(problem ? `/owner/sets?problem=${encodeURIComponent(problem)}` : "/owner/sets");
}
