"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import type { StaffEvent, Tender } from "../../../packages/customer-shop/index";
import { wordsFor } from "../../errors";
import { currentRole, currentStaffName, sessionActor } from "../../session";
import { shopOnline } from "../../store";

const EVENTS: StaffEvent[] = ["set_aside", "short", "hand_over", "call_confirmed", "start_run", "paid", "not_home", "ring_up", "staff_cancel", "put_back", "pack", "hand_to_carrier"];

/**
 * Who is working on online orders: a signed-in Staff member, or the Owner serving at the counter. Their
 * name goes on the order's timeline ("Set aside · by Farid").
 */
export async function onlineWorker() {
  const role = await currentRole();
  if (role !== "staff" && role !== "owner") redirect("/");
  const online = await shopOnline();
  const name = role === "staff" ? await currentStaffName() : (await sessionActor())?.name ?? "Owner";
  return { role, name, staff: online.staff(name) };
}

/** One tap on the Online tab. What may happen is decided by the order's transition table in the database. */
export async function staffOnlineAct(form: FormData): Promise<void> {
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const order = field("order");
  const event = field("event") as StaffEvent;
  const back = /^\/staff\/online(\/run)?$/.test(field("back")) ? field("back") : null;
  let ownerReturns = false;
  let problem: string | null = null;
  try {
    const worker = await onlineWorker();
    ownerReturns = worker.role === "owner" && event === "put_back" && field("returnTo") === "returns";
    if (!/^SV-[0-9]{1,8}$/.test(order) || !EVENTS.includes(event)) throw new Error("That cannot be done from here.");
    await worker.staff.act(order, event, { tender: (field("tender") || undefined) as Tender | undefined, rungUp: field("rungUp") === "true", item: field("item") || undefined, tracking: field("tracking").slice(0, 60) || undefined });
    try {
      revalidatePath("/staff", "layout");
      revalidatePath("/owner/orders");
    } catch {
      // Outside a request (tests) there is no page cache to refresh.
    }
  } catch (e) {
    unstable_rethrow(e); // not signed in: the redirect to the entry screen goes through
    problem = wordsFor(e);
  }
  if (ownerReturns) redirect(problem ? `/owner/orders?view=returns&problem=${encodeURIComponent(problem)}` : "/owner/orders?view=returns");
  const done = event === "hand_over" || event === "put_back" || event === "staff_cancel" || event === "hand_to_carrier";
  const safeOrder = /^SV-[0-9]{1,8}$/.test(order) ? order : "";
  const to = back ?? (done && !problem ? "/staff/online" : `/staff/online/${safeOrder}`);
  redirect(problem ? `${to}?problem=${encodeURIComponent(problem)}` : done && !back ? `${to}?done=${encodeURIComponent(safeOrder)}` : to);
}
