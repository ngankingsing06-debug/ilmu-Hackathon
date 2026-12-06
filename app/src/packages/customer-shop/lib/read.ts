import type { OrderDelivery } from "./types.js";

/** Small readers shared by the three faces: what the database's JSON carries, as this package's types. */
export const money = (n: unknown) => Math.round(Number(n) * 100) / 100;
export const iso = (t: unknown): string | null => (t === null || t === undefined ? null : new Date(t instanceof Date ? t : String(t)).toISOString());
export const json = <T>(value: unknown): T => (typeof value === "string" ? JSON.parse(value) : value) as T;
export const text = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

/** The delivery option of an order as the database's JSON carries it (null for pickup and door orders). */
export const orderDelivery = (raw: unknown): OrderDelivery | null => {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  return { kind: d.kind === "lalamove" ? "lalamove" : "courier", carrier: String(d.carrier ?? ""), service: String(d.service ?? ""), price: money(d.price), chilled: d.chilled === true, arrives: d.arrives as OrderDelivery["arrives"] };
};
