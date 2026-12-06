import { cookies, headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { cache } from "react";
import type { Role } from "../packages/screens/index";
import type { SessionActor } from "../packages/screens/sign-in";
import { wordsFor } from "./errors";
import { appMode, checkShopSecrets } from "./mode";
import { unsign } from "./signed";
import { shopAuth } from "./store";

export const ROLE_COOKIE = "stockvia-role";
export const STAFF_COOKIE = "stockvia-staff";
/** The sample bakery's staff (made up). Real shops get names from the Owner (later ticket). */
export const DEMO_STAFF = ["Aina", "Hafiz", "Mei Ling"] as const;
/** The demo's cookies last a working day. */
export const COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 12 } as const;

/**
 * Run a screen operation for a client component: errors come back as words, because Next hides
 * the message of an error thrown from a Server Action in production.
 */
export async function asResult<T>(run: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await run() };
  } catch (e) {
    unstable_rethrow(e); // a redirect (busy demo, expired visit) is not an error to show
    return { ok: false, error: wordsFor(e) };
  }
}

// ---- the real shop: who is signed in (ticket real-shop/02) -------------------------------------
/** The merchant session token (signed with SESSION_SECRET by packages/auth). */
export const SESSION_COOKIE = "stockvia-session";
/** This browser's device secret: a device someone signed in on is never locked out; Staff need an enrolled one. */
export const DEVICE_COOKIE = "stockvia-device";
/** Browsers keep a cookie at most 400 days. */
export const DEVICE_COOKIE_SECONDS = 400 * 86_400;
/** The real shop's cookies (spec "Accounts"): HTTPS only, httpOnly, SameSite=Lax. */
export const shopCookie = (maxAge: number) => ({ httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge }) as const;

export const sessionSecret = () => {
  checkShopSecrets(process.env);
  return process.env.SESSION_SECRET!.trim();
};

/**
 * The person signed in on this browser in the real shop, or null (also always null in the demo, which
 * has no accounts). Read once per request.
 */
export const sessionActor = cache(async (): Promise<SessionActor | null> => {
  if (appMode(process.env) !== "shop") return null;
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return (await shopAuth()).currentActor(token, { secret: sessionSecret(), at: new Date().toISOString(), device: jar.get(DEVICE_COOKIE)?.value ?? null });
});

/** Where a sign-in comes from: the client's IP (set by Vercel's edge) and this browser's device secret. */
export async function signInFrom(): Promise<{ ip: string; device: string | null }> {
  const [h, jar] = await Promise.all([headers(), cookies()]);
  const ip = h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return { ip: ip.slice(0, 64), device: jar.get(DEVICE_COOKIE)?.value ?? null };
}

/** What the device list calls this browser: "Android", "iPhone", "iPad" or "Computer". */
export async function deviceKind(): Promise<string> {
  const agent = (await headers()).get("user-agent") ?? "";
  return /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Android/.test(agent) ? "Android" : "Computer";
}

/** The Staff sign-in screen's name list: empty on a browser the Owner did not enrol. */
export async function staffSignInChoices(): Promise<{ enrolled: boolean; staff: { id: number; name: string }[] }> {
  const staff = await (await shopAuth()).staffToPick({ device: (await cookies()).get(DEVICE_COOKIE)?.value ?? null });
  return { enrolled: staff.length > 0, staff };
}

/** Who an enrolment link is for, while it is unused and unexpired; looking uses nothing. */
export async function enrolmentLabel(token: string): Promise<string | null> {
  return (await (await shopAuth()).enrolmentFor({ token, at: new Date().toISOString() }))?.label ?? null;
}

export async function currentRole(): Promise<Role | null> {
  if (appMode(process.env) === "shop") {
    // Never the demo's role cookie: only a merchant session, with the starting password replaced.
    const actor = await sessionActor();
    return actor && !actor.mustChangePassword ? actor.role : null;
  }
  // Signed (r5 I-E): a hand-typed "owner" is no role at all.
  const value = unsign((await cookies()).get(ROLE_COOKIE)?.value);
  return value === "staff" || value === "owner" ? value : null;
}

/** For pages of one role: anyone else goes back to the entry screen (the shop: the sign-in screen). */
export async function requireRole(role: Role): Promise<void> {
  if (appMode(process.env) === "shop") {
    const actor = await sessionActor();
    // The Owner signed in with the team's password: nothing opens until they choose their own.
    if (!actor || actor.mustChangePassword) redirect(actor?.role === "owner" ? "/sign-in/owner" : `/sign-in/${role}`);
  }
  const current = await currentRole();
  if (current === role) return;
  // Someone in the other role goes to their own home, which says why (review r4 nit); no role: the entry.
  redirect(current === "staff" ? "/staff?only=owner" : current === "owner" ? "/owner?only=staff" : "/");
}

export async function currentStaffName(): Promise<string> {
  if (appMode(process.env) === "shop") {
    const actor = await sessionActor();
    return actor?.role === "staff" ? actor.name : "Staff";
  }
  const value = (await cookies()).get(STAFF_COOKIE)?.value;
  return DEMO_STAFF.find((n) => n === value) ?? DEMO_STAFF[0];
}

/** A Staff screen to go back to: only paths inside /staff (never another site). */
export function staffPath(back: unknown): string {
  return typeof back === "string" && /^\/staff(\/[\w-]*)*$/.test(back) && !back.startsWith("/staff/switch") ? back : "/staff";
}
