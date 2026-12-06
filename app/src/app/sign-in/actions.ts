"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  isOwnerPhone,
  isStaffPin,
  OWNER_SESSION_HOURS,
  signSession,
  STAFF_SESSION_HOURS,
  type SignedIn,
} from "../../packages/screens/sign-in";
import { wordsFor } from "../errors";
import { appMode } from "../mode";
import {
  DEVICE_COOKIE,
  DEVICE_COOKIE_SECONDS,
  deviceKind,
  SESSION_COOKIE,
  sessionActor,
  sessionSecret,
  shopCookie,
  signInFrom,
} from "../session";
import { shopAlerts, shopAuth } from "../store";

/** Keep the session and this browser's device secret (spec "Accounts": HTTPS-only, httpOnly, Lax). */
async function keep(signed: SignedIn, hours: number) {
  const jar = await cookies();
  const at = new Date().toISOString();
  jar.set(DEVICE_COOKIE, signed.device, shopCookie(DEVICE_COOKIE_SECONDS));
  jar.set(SESSION_COOKIE, signSession(signed, { secret: sessionSecret(), at, hours }), shopCookie(hours * 3600));
}

/** A failed sign-in as words for the form; anything unexpected is not shown as it is. */
const said = (e: unknown) => wordsFor(e);

export async function ownerSignIn(_previous: string, form: FormData): Promise<string> {
  const phone = form.get("phone");
  if (typeof phone !== "string" || phone.length > 32 || !isOwnerPhone(phone)) return "Enter a valid phone number.";
  const password = form.get("password");
  if (typeof password !== "string" || !password || password.length > 1024) return "Enter your password.";
  // The demo's workspaces are seeded sample shops: a merchant account never signs in to one.
  if (appMode(process.env) !== "shop") return "Merchant sign-in is unavailable in this deployment.";
  let signed: SignedIn;
  try {
    signed = await (await shopAuth()).signInOwner({ phone, password, at: new Date().toISOString(), ...(await signInFrom()) });
  } catch (e) {
    return said(e);
  }
  await keep(signed, OWNER_SESSION_HOURS);
  // With the team's starting password, the sign-in screen asks for the Owner's own first.
  redirect(signed.mustChangePassword ? "/sign-in/owner" : "/owner");
}

/** The Owner's first sign-in: their own password replaces the team's (spec "First sign-in"). */
export async function choosePassword(_previous: string, form: FormData): Promise<string> {
  const actor = await sessionActor();
  if (!actor || actor.role !== "owner") redirect("/sign-in/owner");
  const password = form.get("password");
  if (typeof password !== "string") return "Enter a new password.";
  const device = (await cookies()).get(DEVICE_COOKIE)?.value;
  if (!device) redirect("/sign-in/owner");
  let signed: SignedIn;
  try {
    signed = await (await shopAuth()).choosePassword({ userId: actor.userId, password, at: new Date().toISOString(), device });
  } catch (e) {
    return said(e);
  }
  await keep(signed, OWNER_SESSION_HOURS);
  redirect("/owner");
}

export async function staffSignIn(_previous: string, form: FormData): Promise<string> {
  const pin = form.get("pin");
  if (typeof pin !== "string" || !isStaffPin(pin)) return "Enter a four-digit PIN.";
  if (appMode(process.env) !== "shop") return "This device is not registered for staff sign-in.";
  const staff = Number(form.get("staff"));
  if (!Number.isSafeInteger(staff) || staff <= 0) return "Pick your name.";
  let signed: SignedIn;
  try {
    signed = await (await shopAuth()).signInStaff({ userId: staff, pin, at: new Date().toISOString(), ...(await signInFrom()) });
  } catch (e) {
    return said(e);
  }
  await keep(signed, STAFF_SESSION_HOURS);
  redirect("/staff");
}

/** iPhone's installed app: the 6-digit code the Owner's screen shows enrols this browser. */
export async function enrolByCode(_previous: string, form: FormData): Promise<string> {
  if (appMode(process.env) !== "shop") return "This device is not registered for staff sign-in.";
  const code = form.get("code");
  if (typeof code !== "string" || !/^[0-9]{6}$/.test(code.replace(/\s/g, ""))) return "Type the 6 digits the Owner sees.";
  let device: string;
  try {
    ({ device } = await (await shopAuth()).enrolDevice({ code, at: new Date().toISOString(), kind: await deviceKind(), ...(await signInFrom()) }));
  } catch (e) {
    return said(e);
  }
  (await cookies()).set(DEVICE_COOKIE, device, shopCookie(DEVICE_COOKIE_SECONDS));
  redirect("/sign-in/staff");
}

/** The one-time link's page: only the "Enrol this phone" button uses the link, never opening it. */
export async function enrolByLink(token: string): Promise<void> {
  if (appMode(process.env) !== "shop" || typeof token !== "string" || token.length > 100) redirect("/");
  let device: string;
  try {
    ({ device } = await (await shopAuth()).enrolDevice({ token, at: new Date().toISOString(), kind: await deviceKind(), ...(await signInFrom()) }));
  } catch {
    redirect(`/enrol/${encodeURIComponent(token)}?used=1`);
  }
  (await cookies()).set(DEVICE_COOKIE, device, shopCookie(DEVICE_COOKIE_SECONDS));
  redirect("/sign-in/staff");
}

/** Ends the session on this browser; the device stays enrolled (and known). */
export async function signOut(): Promise<void> {
  const actor = await sessionActor();
  const role = actor?.role ?? "owner";
  // A phone that signed out gets no more alerts (ticket real-shop/13).
  if (actor) await (await shopAlerts())?.unsubscribe({ userId: actor.userId, deviceId: actor.deviceId });
  (await cookies()).delete(SESSION_COOKIE);
  redirect(`/sign-in/${role}`);
}
