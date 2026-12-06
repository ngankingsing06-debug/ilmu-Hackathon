"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { wordsFor } from "../../errors";
import { requireRole, sessionActor } from "../../session";
import { shopAuth } from "../../store";

/** The Owner, signed in to the real shop (the demo has no accounts to manage). */
async function owner() {
  await requireRole("owner");
  const actor = await sessionActor();
  if (!actor) redirect("/sign-in/owner");
  return { actor, auth: await shopAuth() };
}

const refresh = () => {
  try {
    revalidatePath("/owner/staff");
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

export async function addStaff(_previous: string, form: FormData): Promise<string> {
  const { actor, auth } = await owner();
  const name = form.get("name");
  const pin = form.get("pin");
  if (typeof name !== "string" || typeof pin !== "string") return "Enter a name and a 4-digit PIN.";
  try {
    await auth.addStaff(actor, { name, pin });
  } catch (e) {
    return wordsFor(e);
  }
  refresh();
  return "";
}

/** A new PIN for a Staff member: also lifts their daily block and signs them out everywhere. */
export async function setStaffPin(_previous: string, form: FormData): Promise<string> {
  const { actor, auth } = await owner();
  const pin = form.get("pin");
  const userId = Number(form.get("who"));
  if (typeof pin !== "string" || !Number.isSafeInteger(userId)) return "Enter a 4-digit PIN.";
  try {
    await auth.setStaffPin(actor, { userId, pin });
  } catch (e) {
    return wordsFor(e);
  }
  refresh();
  return "PIN changed.";
}

export type Enrolment = { link: string; code: string; label: string; expiresAt: string } | { error: string } | null;

/** A one-time link and 6-digit code for one Staff phone (`who`) or a shared device (`who` = "shared"). */
export async function startEnrolment(_previous: Enrolment, form: FormData): Promise<Enrolment> {
  const { actor, auth } = await owner();
  const who = form.get("who");
  const staffUserId = who === "shared" ? null : Number(who);
  if (staffUserId !== null && !Number.isSafeInteger(staffUserId)) return { error: "Pick who the phone is for." };
  const name = form.get("name");
  try {
    const made = await auth.startEnrolment(actor, { staffUserId, name: typeof name === "string" ? name : undefined, at: new Date().toISOString() });
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    return { link: `${proto}://${host}/enrol/${made.token}`, code: made.code, label: made.label, expiresAt: made.expiresAt };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

export async function removeDevice(deviceId: number): Promise<void> {
  const { actor, auth } = await owner();
  if (!Number.isSafeInteger(deviceId)) return;
  await auth.removeDevice(actor, deviceId);
  refresh();
}

/** The Owner signs out every device they are signed in on, this one included. */
export async function signOutEverywhere(): Promise<void> {
  const { actor, auth } = await owner();
  await auth.signOutEverywhere({ userId: actor.userId });
  redirect("/sign-in/owner");
}
