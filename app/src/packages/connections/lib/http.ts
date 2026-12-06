/** What every real adapter shares: one timed JSON call that never leaks a key into a reason, and signing. */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Failed } from "./ports.js";

export const TIMEOUT_MS = 10_000;

export type Answer = { ok: true; status: number; body: unknown } | { ok: false; failure: Failed; status: number | null; body: unknown };

/**
 * Calls `url` and parses the JSON answer. A network error, a timeout or a non-2xx status is a failure
 * that names the service and, when the service gave one, its own message; never the request's keys.
 */
export async function call(send: typeof fetch, service: string, url: string, init: RequestInit, describe: (body: unknown) => string | null = () => null): Promise<Answer> {
  let response: Response;
  try {
    response = await send(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const reason = error instanceof DOMException && error.name === "TimeoutError" ? `${service} did not answer within ${TIMEOUT_MS / 1000} s` : `${service} could not be reached`;
    return { ok: false, failure: { kind: "failed", reason }, status: null, body: null };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const said = describe(body);
    return { ok: false, failure: { kind: "failed", reason: said ? `${service} refused: ${said}` : `${service} answered ${response.status}` }, status: response.status, body };
  }
  return { ok: true, status: response.status, body };
}

export const hmacHex = (algorithm: "sha256" | "sha512", key: string, data: string) => createHmac(algorithm, key).update(data, "utf8").digest("hex");

/** Constant-time string comparison; different lengths are simply unequal. */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** A field of an untyped JSON object, as text. */
export const text = (o: unknown, key: string): string | null => {
  const v = o && typeof o === "object" ? (o as Record<string, unknown>)[key] : undefined;
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : null;
};

export const field = (o: unknown, key: string): unknown => (o && typeof o === "object" ? (o as Record<string, unknown>)[key] : undefined);

/** A money amount given as a number or a string ("10.00"); null otherwise. */
export const amount = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
