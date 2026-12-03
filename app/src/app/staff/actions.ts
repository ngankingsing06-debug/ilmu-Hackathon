"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { WasteInput } from "../../packages/screens/index";
import { demoStore } from "../demo-store";
import { asResult, COOKIE_OPTIONS, currentStaffName, DEMO_STAFF, requireRole, STAFF_COOKIE, staffPath } from "../session";

/** Null when saved, else what went wrong in words (see asResult). */
export async function confirmBakePlan(changes: Record<string, { actual: number; reason: string }>): Promise<string | null> {
  await requireRole("staff");
  const result = await asResult(async () => (await demoStore()).staff(await currentStaffName()).confirmBakePlan(changes));
  revalidatePath("/staff", "layout");
  return result.ok ? null : result.error;
}

export async function throwAway(input: WasteInput): Promise<string | null> {
  await requireRole("staff");
  if (typeof input?.operationId !== "string") return "Reload the page before recording waste.";
  const result = await asResult(async () => (await demoStore()).staff(await currentStaffName()).throwAway(input));
  revalidatePath("/staff", "layout");
  return result.ok ? null : result.error;
}

export async function switchStaff(name: string, back?: string): Promise<void> {
  await requireRole("staff");
  if (!DEMO_STAFF.some((n) => n === name)) throw new Error("Unknown staff name");
  (await cookies()).set(STAFF_COOKIE, name, COOKIE_OPTIONS);
  redirect(staffPath(back));
}
