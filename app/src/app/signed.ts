import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Signed cookie values (r5 I-E, backend handoff 8): "value.signature". A hand-typed role or sandbox
 * id has no valid signature and counts as no cookie. The key is SESSION_SECRET; without one (local
 * demo) a random key per server process, which only signs out visitors when the server restarts,
 * and a restart drops the in-memory sandboxes anyway.
 */
const holder = globalThis as typeof globalThis & { rotipilotCookieKey?: string };
/** A SESSION_SECRET shorter than this is not used (the auth package asks for the same). */
const MIN_SECRET = 32;
const key = () => {
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret && secret.length >= MIN_SECRET) return secret;
  if (secret && !holder.rotipilotCookieKey) console.warn(`SESSION_SECRET is shorter than ${MIN_SECRET} characters: using a random key until the server restarts`);
  return (holder.rotipilotCookieKey ??= randomBytes(32).toString("hex"));
};

const signature = (value: string) => createHmac("sha256", key()).update(value).digest("base64url");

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
