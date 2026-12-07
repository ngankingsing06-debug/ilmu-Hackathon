import { createHmac, timingSafeEqual } from "node:crypto";
import { checkShopSecrets } from "./mode";

/**
 * Signed cookie values (r5 I-E, backend handoff 8): "value.signature". A hand-typed value has no valid
 * signature and counts as no cookie. Signed with COOKIE_SECRET, which must be set (mode.ts): every function
 * instance must sign alike.
 */
const key = () => {
  checkShopSecrets(process.env);
  return process.env.COOKIE_SECRET!.trim();
};

/**
 * Every MAC here starts with this purpose, and the merchant session's (packages/auth) with its own, so
 * a value signed for one use is never valid for the other, even under the same key (spec "Separate keys").
 */
const PURPOSE = "stockvia/app-cookie/v2\n";
const signature = (value: string) => createHmac("sha256", key()).update(PURPOSE + value).digest("base64url");

export function sign(value: string): string {
  return `${value}.${signature(value)}`;
}

/** The value inside a signed cookie, or null when it is missing or was not signed here. */
export function unsign(signed: string | undefined): string | null {
  if (!signed) return null;
  const dot = signed.lastIndexOf(".");
  if (dot <= 0) return null;
  const value = signed.slice(0, dot);
  const given = Buffer.from(signed.slice(dot + 1));
  const expected = Buffer.from(signature(value));
  return given.length === expected.length && timingSafeEqual(given, expected) ? value : null;
}
