/** Hashing and random secrets for signing in. Nothing here touches the database. */
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

const SCRYPT = { N: 16_384, r: 8, p: 1, keylen: 32 };
const derive = (secret: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(secret, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }, (error, key) => (error ? reject(error) : resolve(key))),
  );

/** A password or PIN as stored: scrypt with its own salt. */
export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${SCRYPT.N}$${salt.toString("base64url")}$${(await derive(secret, salt)).toString("base64url")}`;
}

/** Whether `secret` is the stored one. Without a stored hash the work is done anyway, so a wrong phone number takes as long as a wrong password. */
export async function checkSecret(secret: string, stored: string | null): Promise<boolean> {
  const [, , salt, hash] = (stored ?? `scrypt$0$${randomBytes(16).toString("base64url")}$${randomBytes(32).toString("base64url")}`).split("$");
  const key = await derive(secret, Buffer.from(salt ?? "", "base64url"));
  const expected = Buffer.from(hash ?? "", "base64url");
  return stored !== null && expected.length === key.length && timingSafeEqual(expected, key);
}

/** sha256 in hex: device secrets, enrolment links and codes are random, so a fast hash is enough. */
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** A device secret or a one-time link token: 32 random bytes. */
export const randomToken = () => randomBytes(32).toString("base64url");

/** A 6-digit code, "482913". */
export const randomCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

/** The team's starting password, easy to read out on the phone: "k7mq-x3vd-9tph" (no 0/o, 1/l). */
export function startingPassword(): string {
  const letters = "abcdefghijkmnpqrstuvwxyz23456789";
  const group = () => Array.from({ length: 4 }, () => letters[randomInt(0, letters.length)]).join("");
  return `${group()}-${group()}-${group()}`;
}
