import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { appMode, checkShopSecrets, MIN_SECRET } from "./mode";

/**
 * Signed cookie values (r5 I-E, backend handoff 8): "value.signature". A hand-typed role or sandbox
 * id has no valid signature and counts as no cookie.
 *
 * The real shop (STOCKVIA_MODE=shop) signs with COOKIE_SECRET, which must be set (mode.ts): every
 * function instance must sign alike. The demo uses COOKIE_SECRET or SESSION_SECRET; without either
 * (local demo) a random key per server process, which only signs out visitors when the server
 * restarts, and a restart drops the in-memory sandboxes anyway.
 */
const holder = globalThis as typeof globalThis & { rotipilotCookieKey?: string };
const key = () => {
  if (appMode(process.env) === "shop") {
    checkShopSecrets(process.env);
    return process.env.COOKIE_SECRET!.trim();
  }
  const cookieSecret = process.env.COOKIE_SECRET?.trim();
  if (cookieSecret && cookieSecret.length >= MIN_SECRET) return cookieSecret;
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret && secret.length >= MIN_SECRET) return secret;
  if (secret && !holder.rotipilotCookieKey) console.warn(`SESSION_SECRET is shorter than ${MIN_SECRET} characters: using a random key until the server restarts`);
  return (holder.rotipilotCookieKey ??= randomBytes(32).toString("hex"));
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
