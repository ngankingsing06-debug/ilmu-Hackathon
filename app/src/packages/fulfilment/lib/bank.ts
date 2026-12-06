/**
 * Supplier bank account numbers, encrypted before they reach the database (ADR-0012): AES-256-GCM with a key
 * from the server's environment (SUPPLIER_BANK_KEY), so a database dump or a leaked backup shows only
 * ciphertext and the last 4 digits. Format: "v1.<iv>.<tag>.<data>", each base64url.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** At least 32 characters of secret (any text): hashed to the 32-byte AES key. */
export const MIN_BANK_KEY = 32;

const keyOf = (secret: string) => {
  if (secret.length < MIN_BANK_KEY) throw new Error(`The bank details key (SUPPLIER_BANK_KEY) needs at least ${MIN_BANK_KEY} characters`);
  return createHash("sha256").update(`stockvia-bank-v1:${secret}`).digest();
};

export function sealAccount(secret: string, accountNumber: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyOf(secret), iv);
  const data = Buffer.concat([cipher.update(accountNumber, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function openAccount(secret: string, sealed: string): string {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("These bank details cannot be read: save them again");
  const decipher = createDecipheriv("aes-256-gcm", keyOf(secret), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  try {
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("These bank details cannot be read with this key: save them again");
  }
}
