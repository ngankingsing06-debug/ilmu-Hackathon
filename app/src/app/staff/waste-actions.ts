"use server";

import { revalidatePath } from "next/cache";
import { currentStaffName, requireRole } from "../session";
import { shopStaffWaste } from "../store";

/** "Done" / "Handed over" on a task from the Owner (design 52; ticket real-shop/20). Only in the real shop. */
export async function wasteTaskDone(form: FormData): Promise<void> {
  await requireRole("staff");
  const tasks = await shopStaffWaste(await currentStaffName());
  if (!tasks) throw new Error("Tasks from the Owner are in the real shop.");
  const id = Number(String(form.get("id") ?? ""));
  if (!Number.isInteger(id) || id <= 0) throw new Error("Reload the page and try again");
  // A second tap (another phone, a reload) finds it done already: nothing to do.
  await tasks.done(id).catch((e: unknown) => {
    if (!(e instanceof Error && /already done/.test(e.message))) throw e;
  });
  try {
    for (const path of ["/staff", "/owner/waste", "/owner"]) revalidatePath(path);
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
}
