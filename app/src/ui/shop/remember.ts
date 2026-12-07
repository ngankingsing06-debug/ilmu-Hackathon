// "Remember on this phone" at checkout (pic/v3-customer/03, screen 8). Only in this browser's storage: the server
// never keeps a customer's name or phone beyond the order (privacy notice: deleted 30 days after it is done).

export const REMEMBER_KEY = "stockvia-shop-me";

type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };
export interface Me {
  name: string;
  phone: string;
}

/**
 * This browser's storage, or null where there is none: on the server, and in Safari with every cookie blocked,
 * where even reading window.localStorage throws (review 2026-12-07 r1). Pass it to the functions below.
 */
export function phoneStorage(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const fits = (v: unknown, most: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= most;

/** The name and phone this phone remembers, or null. */
export function rememberedMe(store: Store | null): Me | null {
  if (!store) return null;
  try {
    const raw = JSON.parse(store.getItem(REMEMBER_KEY) ?? "null") as { name?: unknown; phone?: unknown } | null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    return fits(raw.name, 80) && fits(raw.phone, 30) ? { name: raw.name.trim(), phone: raw.phone.trim() } : null;
  } catch {
    return null;
  }
}

export function rememberMe(store: Store | null, me: Me): void {
  if (!store) return;
  const name = me.name.trim().slice(0, 80);
  const phone = me.phone.trim().slice(0, 30);
  if (!name || !phone) return;
  try {
    store.setItem(REMEMBER_KEY, JSON.stringify({ name, phone }));
  } catch {
    // Private mode: nothing is remembered.
  }
}

export function forgetMe(store: Store | null): void {
  if (!store) return;
  try {
    store.removeItem(REMEMBER_KEY);
  } catch {
    // Nothing was kept.
  }
}
