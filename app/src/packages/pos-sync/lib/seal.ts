/**
 * The POS key, sealed before it reaches the database: AES-256-GCM with a key from the server's environment
 * (POS_KEY_SECRET), so a dump or a leaked backup shows only ciphertext. Format "v1.<iv>.<tag>.<data>",
 * base64url, as for Supplier bank accounts but with its own purpose prefix (a bank key never opens it).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const MIN_POS_SECRET = 32;

const keyOf = (secret: string) => {
  if (secret.length < MIN_POS_SECRET) throw new Error(`Connecting a POS needs POS_KEY_SECRET (at least ${MIN_POS_SECRET} characters) on the server`);
  return createHash("sha256").update(`stockvia-pos-v1:${secret}`).digest();
};

export function sealKey(secret: string, key: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyOf(secret), iv);
  const data = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function openKey(secret: string, sealed: string): string {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("The POS key cannot be read: paste it again");
  const decipher = createDecipheriv("aes-256-gcm", keyOf(secret), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  try {
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("The POS key cannot be read with this server's POS_KEY_SECRET: paste it again");
  }
}
