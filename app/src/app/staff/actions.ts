"use server";

import { revalidatePath } from "next/cache";
import type { WasteInput } from "../../packages/screens/index";
import { appStore } from "../store";
import { asResult, currentStaffName, requireRole } from "../session";

/** Null when saved, else what went wrong in words (see asResult). */
export async function confirmBakePlan(changes: Record<string, { actual: number; reason: string }>): Promise<string | null> {
  await requireRole("staff");
  const result = await asResult(async () => (await appStore()).staff(await currentStaffName()).confirmBakePlan(changes));
  revalidatePath("/staff", "layout");
  return result.ok ? null : result.error;
}

export async function throwAway(input: WasteInput): Promise<string | null> {
  await requireRole("staff");
  if (typeof input?.operationId !== "string") return "Reload the page before recording waste.";
  const result = await asResult(async () => (await appStore()).staff(await currentStaffName()).throwAway(input));
  revalidatePath("/staff", "layout");
  return result.ok ? null : result.error;
}

