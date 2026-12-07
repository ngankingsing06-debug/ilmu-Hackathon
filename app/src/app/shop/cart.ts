import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import type { Cart } from "../../packages/customer-shop/index";

/**
 * The customer's cart and the shop cookie (ticket real-shop/11). No account: the cart is a small cookie of
 * item ids and quantities (prices are never in it: the server prices every page and the order itself), and
 * the shopper cookie is a random id used only for the order limits (hashed before it is stored).
 */
export const CART_COOKIE = "stockvia-cart";
export const SHOPPER_COOKIE = "stockvia-shopper";
const WEEK = 7 * 86_400;
const MAX_LINES = 40;
const MAX_QUANTITY = 999;

const whole = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n > 0 ? Math.min(n, MAX_QUANTITY) : 0);

/** A cart from untrusted text: only positive whole ids and quantities survive. */
export function parseCart(text: string | undefined): Cart {
  const cart: Cart = { items: [], sets: [] };
  if (!text) return cart;
  try {
    const raw = JSON.parse(text) as { i?: unknown; s?: unknown; k?: unknown };
    const read = (value: unknown): [number, number][] =>
      Array.isArray(value)
        ? value.flatMap((e): [number, number][] => (Array.isArray(e) && whole(e[0]) && whole(e[1]) ? [[whole(e[0]), whole(e[1])]] : [])).slice(0, MAX_LINES)
        : [];
    cart.items = read(raw.i).map(([productId, quantity]) => ({ productId, quantity }));
    cart.sets = read(raw.s).map(([setId, quantity]) => ({ setId, quantity }));
    // Festival Kits (ticket real-shop/15): [kit id, quantity, [product ids the customer already has]].
    const kits = Array.isArray(raw.k) ? raw.k : [];
    cart.kits = kits.flatMap((e): NonNullable<Cart["kits"]> => (Array.isArray(e) && whole(e[0]) && whole(e[1])
      ? [{ kitId: whole(e[0]), quantity: Math.min(20, whole(e[1])), without: (Array.isArray(e[2]) ? e[2] : []).map(whole).filter((n: number) => n > 0).slice(0, 60) }]
      : [])).slice(0, 10);
  } catch {
    // An unreadable cookie is an empty cart.
  }
  return cart;
}

/** The most of one item or set one order may take: the shop's own limit, never above 20 (a kit: 20 too). */
export const lineMost = (lineLimit: number) => Math.min(lineLimit, 20);

/** Every line brought down to what one order may take, so the cart never says more than the order will accept. */
export function capCart(cart: Cart, most: number): Cart {
  return {
    items: cart.items.map((l) => ({ ...l, quantity: Math.min(l.quantity, most) })),
    sets: cart.sets.map((l) => ({ ...l, quantity: Math.min(l.quantity, most) })),
    ...(cart.kits ? { kits: cart.kits.map((l) => ({ ...l, quantity: Math.min(l.quantity, 20) })) } : {}),
  };
}

export const cartText = (cart: Cart) => JSON.stringify({
  i: cart.items.map((l) => [l.productId, l.quantity]), s: cart.sets.map((l) => [l.setId, l.quantity]),
  ...(cart.kits?.length ? { k: cart.kits.map((l) => [l.kitId, l.quantity, l.without]) } : {}),
});

export async function readCart(): Promise<Cart> {
  return parseCart((await cookies()).get(CART_COOKIE)?.value);
}

export async function writeCart(cart: Cart): Promise<void> {
  const jar = await cookies();
  if (!cart.items.length && !cart.sets.length && !cart.kits?.length) jar.delete(CART_COOKIE);
  else jar.set(CART_COOKIE, cartText(cart), { httpOnly: true, sameSite: "lax", path: "/", maxAge: WEEK, secure: process.env.NODE_ENV === "production" });
}

/** This browser's shop id, made on first use. */
export async function shopperId(): Promise<string> {
  const jar = await cookies();
  const known = jar.get(SHOPPER_COOKIE)?.value;
  if (known && /^[A-Za-z0-9_-]{20,64}$/.test(known)) return known;
  const made = randomBytes(24).toString("base64url");
  jar.set(SHOPPER_COOKIE, made, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 400 * 86_400, secure: process.env.NODE_ENV === "production" });
  return made;
}

/** The request's IP as Vercel's edge gives it (as for sign-in). */
export async function shopperIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown").slice(0, 64);
}

/** How many things are in the cart (a set counts as one). */
export const cartCount = (cart: Cart) => cart.items.reduce((n, l) => n + l.quantity, 0) + cart.sets.reduce((n, l) => n + l.quantity, 0) + (cart.kits ?? []).reduce((n, l) => n + l.quantity, 0);
