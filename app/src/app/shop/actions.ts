"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { DoorOptions } from "../../packages/customer-shop/index";
import { wordsFor } from "../errors";
import { shopOriginFrom } from "../mode";
import { shopOnline } from "../store";
import { addedBack } from "./back";
import { capCart, lineMost, readCart, shopperId, shopperIp, writeCart } from "./cart";

/**
 * The customer page's actions (ticket real-shop/11). Nobody is signed in: anyone on the internet can call
 * these, so each one takes ids and quantities only, and the order itself is priced and checked by the
 * database's order function. Only in the real shop.
 */
async function front() {
  const online = await shopOnline();
  if (!online) throw new Error("The shop page is only in the real shop.");
  return online.front;
}

const refresh = () => {
  try {
    revalidatePath("/shop", "layout");
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

const whole = (form: FormData, name: string) => {
  const n = Number(String(form.get(name) ?? "").trim());
  return Number.isInteger(n) && n >= 0 && n <= 999 ? n : null;
};
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** The cart, capped to what one order may take, written back (review 2026-12-07 r2: the order refused it only at the end). */
async function saveCapped(cart: Parameters<typeof writeCart>[0]): Promise<void> {
  const { lineLimit } = await (await front()).info();
  await writeCart(capCart(cart, lineMost(lineLimit)));
}

/** Add an item (or more of it), up to what one order may take. */
export async function addToCart(form: FormData): Promise<void> {
  await front();
  const productId = whole(form, "productId");
  const quantity = whole(form, "quantity") ?? 1;
  if (productId && quantity > 0) {
    const cart = await readCart();
    const line = cart.items.find((l) => l.productId === productId);
    if (line) line.quantity = Math.min(999, line.quantity + quantity);
    else cart.items.push({ productId, quantity });
    await saveCapped(cart);
    refresh();
  }
  redirect(addedBack(text(form, "back")));
}

export async function addSetToCart(form: FormData): Promise<void> {
  await front();
  const setId = whole(form, "setId");
  if (setId) {
    const cart = await readCart();
    const line = cart.sets.find((l) => l.setId === setId);
    if (line) line.quantity = Math.min(999, line.quantity + 1);
    else cart.sets.push({ setId, quantity: 1 });
    await saveCapped(cart);
    refresh();
  }
  redirect(addedBack(text(form, "back")));
}

/** A Festival Kit less the items the customer already has (ticket real-shop/15). Adding it again replaces those choices. */
export async function addKitToCart(form: FormData): Promise<void> {
  await front();
  const kitId = whole(form, "kitId");
  const without = form.getAll("without").map((v) => Number(String(v))).filter((n) => Number.isInteger(n) && n > 0).slice(0, 60);
  if (kitId) {
    const cart = await readCart();
    const kits = cart.kits ?? [];
    const line = kits.find((l) => l.kitId === kitId);
    const same = line && [...line.without].sort().join() === [...without].sort().join();
    // "change" from the cart (pic/v3-customer/03, screen 7) keeps how many kits there were; adding again adds one.
    const changing = text(form, "change") === "1" && line;
    cart.kits = [...kits.filter((l) => l.kitId !== kitId), { kitId, quantity: changing ? line.quantity : same ? Math.min(20, line.quantity + 1) : 1, without }];
    await saveCapped(cart);
    refresh();
  }
  redirect("/shop/cart");
}

/** Change a cart line's quantity; 0 removes it. */
export async function setCartQuantity(form: FormData): Promise<void> {
  await front();
  const id = whole(form, "id");
  const quantity = whole(form, "quantity");
  if (id && quantity !== null) {
    const cart = await readCart();
    if (text(form, "kind") === "kit") cart.kits = (cart.kits ?? []).flatMap((l) => (l.kitId !== id ? [l] : quantity ? [{ ...l, quantity: Math.min(20, quantity) }] : []));
    else if (text(form, "kind") === "set") cart.sets = cart.sets.flatMap((l) => (l.setId !== id ? [l] : quantity ? [{ ...l, quantity }] : []));
    else cart.items = cart.items.flatMap((l) => (l.productId !== id ? [l] : quantity ? [{ ...l, quantity }] : []));
    await saveCapped(cart);
    refresh();
  }
  redirect("/shop/cart");
}

/** The shop's own delivery for a postcode: the fee and the open slots, or null outside the area. */
export async function doorOptionsFor(postcode: string): Promise<DoorOptions | null> {
  return (await front()).doorOptions(String(postcode).slice(0, 10));
}

/** `payUrl`: an order paid online (ticket 12) goes on to HitPay's page. */
export type PlaceAnswer = { ok: true; token: string; orderNumber: string; payUrl?: string } | { ok: false; error: string } | null;

/**
 * "Reserve for pickup" / "Order for delivery, pay at the door". The answer carries the order's private token
 * once; the page keeps it after `#` in the My order link, so it never travels in an address the server logs.
 */
export async function placeOrder(_before: PlaceAnswer, form: FormData): Promise<PlaceAnswer> {
  try {
    const shop = await front();
    const cart = await readCart();
    if (text(form, "kind") === "delivery") return await placeDelivery(form);
    if (text(form, "kind") === "pickup" && text(form, "payOnline") === "1") return await placePaidPickup(form);
    const kind = text(form, "kind") === "door" ? "door" : "pickup";
    const placed = await shop.place({
      kind, cart, name: text(form, "name").slice(0, 80), phone: text(form, "phone").slice(0, 30),
      door: kind === "door" ? { postcode: text(form, "postcode").slice(0, 10), address: text(form, "address").slice(0, 300), slotDate: text(form, "slotDate").slice(0, 10), slotStarts: text(form, "slotStarts").slice(0, 5) } : undefined,
      device: await shopperId(), ip: await shopperIp(),
    });
    await writeCart({ items: [], sets: [] });
    refresh();
    return { ok: true, token: placed.token, orderNumber: placed.orderNumber };
  } catch (e) {
    return { ok: false, error: wordsFor(e) };
  }
}

/** A pickup paid online now (grilling-log Q57): the order, then HitPay's page. The cart is emptied only once HitPay made the page. */
async function placePaidPickup(form: FormData): Promise<PlaceAnswer> {
  const online = await shopOnline();
  if (!online) throw new Error("The shop page is only in the real shop.");
  const { placed, payUrl } = await online.checkout.pickupAndPay({
    cart: await readCart(), name: text(form, "name").slice(0, 80), phone: text(form, "phone").slice(0, 30),
    device: await shopperId(), ip: await shopperIp(), origin: shopOriginFrom(process.env),
  });
  await writeCart({ items: [], sets: [] });
  refresh();
  return { ok: true, token: placed.token, orderNumber: placed.orderNumber, payUrl };
}

/**
 * Delivery by Lalamove or a courier, paid online (ticket real-shop/12): the order on the quoted option the page
 * shows (its key, never a price), then HitPay's payment page. The cart is emptied only once HitPay made the page.
 */
async function placeDelivery(form: FormData): Promise<PlaceAnswer> {
  const online = await shopOnline();
  if (!online) throw new Error("The shop page is only in the real shop.");
  const { placed, payUrl } = await online.checkout.placeAndPay({
    cart: await readCart(), name: text(form, "name").slice(0, 80), phone: text(form, "phone").slice(0, 30),
    quoteId: text(form, "quoteId").slice(0, 64), postcode: text(form, "postcode").slice(0, 10), address: text(form, "address").slice(0, 300),
    device: await shopperId(), ip: await shopperIp(), origin: shopOriginFrom(process.env),
  });
  await writeCart({ items: [], sets: [] });
  refresh();
  return { ok: true, token: placed.token, orderNumber: placed.orderNumber, payUrl };
}
