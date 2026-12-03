"use server";

import { isOwnerPhone, isStaffPin } from "../../packages/screens/sign-in";

export async function ownerSignIn(_previous: string, form: FormData): Promise<string> {
  const phone = form.get("phone");
  if (typeof phone !== "string" || phone.length > 32 || !isOwnerPhone(phone)) return "Enter a valid phone number.";
  const password = form.get("password");
  if (typeof password !== "string" || !password || password.length > 1024) return "Enter your password.";
  // All current workspaces resolve a seeded demo store. A verified merchant account must
  // never be issued a demo cookie or routed into a store that cannot enforce its tenant.
  return "Merchant sign-in is unavailable in this deployment.";
}

export async function staffSignIn(_previous: string, form: FormData): Promise<string> {
  const pin = form.get("pin");
  if (typeof pin !== "string" || !isStaffPin(pin)) return "Enter a four-digit PIN.";
  // Device enrollment and staff resolution must precede any account lookup or PIN attempt.
  return "This device is not registered for staff sign-in.";
}
