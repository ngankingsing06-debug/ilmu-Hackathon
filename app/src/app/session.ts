import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import type { Role } from "../packages/screens/index";
import { wordsFor } from "./errors";
import { unsign } from "./signed";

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

export async function currentRole(): Promise<Role | null> {
  // Signed (r5 I-E): a hand-typed "owner" is no role at all.
  const value = unsign((await cookies()).get(ROLE_COOKIE)?.value);
  return value === "staff" || value === "owner" ? value : null;
}

/** For pages of one role: anyone else goes back to the entry screen. */
export async function requireRole(role: Role): Promise<void> {
  const current = await currentRole();
  if (current === role) return;
  // Someone in the other role goes to their own home, which says why (review r4 nit); no role: the entry.
  redirect(current === "staff" ? "/staff?only=owner" : current === "owner" ? "/owner?only=staff" : "/");
}

export async function currentStaffName(): Promise<string> {
  const value = (await cookies()).get(STAFF_COOKIE)?.value;
  return DEMO_STAFF.find((n) => n === value) ?? DEMO_STAFF[0];
}

/** A Staff screen to go back to: only paths inside /staff (never another site). */
export function staffPath(back: unknown): string {
  return typeof back === "string" && /^\/staff(\/[\w-]*)*$/.test(back) && !back.startsWith("/staff/switch") ? back : "/staff";
}
