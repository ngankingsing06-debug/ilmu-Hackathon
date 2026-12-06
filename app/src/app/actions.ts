"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "../packages/screens/index";
import { DEMO_COOKIE, demoStore, newVisitor, visitorId } from "./demo-store";
import { demoOnly } from "./mode";
import { SandboxesBusy } from "./sandboxes";
import { COOKIE_OPTIONS, ROLE_COOKIE, STAFF_COOKIE } from "./session";
import { sign } from "./signed";

/** The entry screen: the only place a visitor's sample bakery is made (r5 I-E). */
export async function chooseRole(role: Role): Promise<void> {
  // The real shop signs people in (ticket real-shop/02); a role picked on a button is the demo's.
  demoOnly("Choosing a role");
  if (role !== "staff" && role !== "owner") redirect("/");
  const jar = await cookies();
  const id = (await visitorId()) ?? crypto.randomUUID();
  try {
    await newVisitor(id); // made now, so the first screen opens ready
  } catch (e) {
    if (e instanceof SandboxesBusy) redirect("/?busy=1");
    throw e;
  }
  jar.set(DEMO_COOKIE, sign(id), COOKIE_OPTIONS);
  jar.set(ROLE_COOKIE, sign(role), COOKIE_OPTIONS);
  redirect(role === "staff" ? "/staff" : "/owner");
}

export async function resetDemo(): Promise<void> {
  demoOnly("Resetting");
  const jar = await cookies();
  // A visitor with no sandbox yet has nothing to reset: making one just to reset it would take a
  // place another judge is using (r4 nit 4).
  if (await visitorId()) await (await demoStore()).reset();
  jar.delete(ROLE_COOKIE);
  jar.delete(STAFF_COOKIE);
  redirect("/");
}
