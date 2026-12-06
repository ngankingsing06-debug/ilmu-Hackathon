import { createHash, createHmac, randomBytes } from "node:crypto";

/** An order's private token: 32 random bytes, shown once to the customer (after `#` in their link). */
export const newOrderToken = () => randomBytes(32).toString("base64url");
export const ORDER_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/**
 * The 4-digit pickup code (spec "Pickup code"): an HMAC of the order's token hash, mod 10 000. Not stored:
 * My order works it out from the token, the Staff tab from the stored hash. It is not a secret beyond the
 * order; it stops someone collecting an order by guessing its sequential number.
 */
export function pickupCode(secret: string, tokenHash: string): string {
  const mac = createHmac("sha256", secret).update(`pickup-code:${tokenHash}`).digest();
  return String(mac.readUInt32BE(0) % 10_000).padStart(4, "0");
}
