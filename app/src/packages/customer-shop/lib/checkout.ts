import { randomBytes } from "node:crypto";
import type { CarrierQuotes, CustomerPayment, Geocoder, Transport, TransportQuoted, WebhookRequest } from "../../connections/index.js";
import { CUSTOMER_WEB, PAYMENTS, type Db } from "../../db/index.js";
import { chooseDelivery, isMalaysianPostcode, lalamoveCity, MOTORCYCLE_MAX_CM, MOTORCYCLE_MAX_KG, weightBand, type DeliveryCandidate, type DeliveryNote, type DeliveryOption } from "./delivery.js";
import { shopFrontFor } from "./front.js";
import { iso, json, money } from "./read.js";
import { newOrderToken, ORDER_TOKEN, sha256 } from "./token.js";
import type { Cart, Placed } from "./types.js";

/**
 * Checkout with online payment on (ticket real-shop/12; spec "Delivery options" and "Payment (HitPay, hosted
 * page)"; ADR-0011). Two database roles:
 *   - the customer page (`rotipilot_customer_web`): quotes, the order on a quoted option, HitPay's page;
 *   - `rotipilot_payments`: HitPay's signed notification and the status check, the only callers of mark_paid().
 * No model is called anywhere here: every option and every line on it comes from the carriers' quotes and code.
 */

/** Where the shop's parcels and riders start (the shop's own address, postcode and pin). */
export interface ShopOrigin {
  name: string;
  address: string;
  postcode: string;
  lat: number | null;
  lng: number | null;
  /** E.164, for Lalamove's sender. */
  phone: string | null;
}

export interface CheckoutPorts {
  payment: CustomerPayment;
  carriers: CarrierQuotes;
  geocoder: Geocoder;
  transport: Transport;
}

/** Why Lalamove is or is not among the options (the page words it). */
export type LalamoveState = "quoted" | "needs_address" | "outside_area" | "address_not_found" | "not_connected" | "failed";

export type QuoteAnswer =
  | { kind: "options"; options: (DeliveryOption & { key: string })[]; notes: DeliveryNote[]; lalamove: LalamoveState; quotedAt: string }
  /** No outside call was made: online payment is off, no cart, not a Malaysian postcode, or too many quotes. */
  | { kind: "refused"; reason: "closed" | "no_cart" | "postcode" | "too_many" };

export type CheckState = "paid" | "pending" | "wait" | "none";

export interface OnlineCheckout {
  /** Up to 3 delivery options for this cart and address, each under a key the page sends back to order. */
  quotes(input: { cart: Cart; postcode: string; address: string | null; device: string; ip: string }): Promise<QuoteAnswer>;
  /**
   * The order on a quoted option, then HitPay's payment page for it (30 minutes, like the hold). If HitPay will not
   * make the page, the order is cancelled at once and this throws "Online payment is unavailable…".
   */
  placeAndPay(input: {
    cart: Cart; name: string; phone: string; quoteId: string; postcode: string; address: string; device: string; ip: string;
    /** The shop page's own origin: HitPay sends the customer back to `<origin>/shop/order?paid=<nonce>`. */
    origin: string;
  }): Promise<{ placed: Placed; payUrl: string; requestId: string }>;
  /**
   * A pickup paid online before pickup (grilling-log Q57): the same pickup order, then 30 minutes to pay on HitPay's
   * page; once paid it is held until its pickup time. If HitPay will not make the page the order is cancelled at once
   * and this throws (the customer can still reserve and pay at the counter).
   */
  pickupAndPay(input: { cart: Cart; name: string; phone: string; device: string; ip: string; origin: string }): Promise<{ placed: Placed; payUrl: string; requestId: string }>;
  /** "Pay now" on My order: HitPay's page again while the order still waits for payment; null otherwise. */
  payLink(token: string): Promise<{ url: string; until: string } | null>;
  /**
   * The return page's "Checking payment…": asks HitPay's API (once every 10 s per payment, 30 times in 10 minutes
   * per IP) and marks the order paid only through mark_paid's checks. Never reads the return address's status.
   */
  check(input: { token?: string; nonce?: string; ip: string }): Promise<{ state: CheckState; outcome?: string; orderNumber?: string | null }>;
  /** HitPay's notification: the signature first (a bad one only raises the hourly counter), then mark_paid. */
  webhook(request: WebhookRequest): Promise<{ ok: boolean; outcome: string; orderNumber?: string | null }>;
}

/** Each carrier gets this long to answer before the page goes on without it (spec: 6 seconds). */
export const SOURCE_TIMEOUT_MS = 6_000;
const COURIER_CACHE_S = 6 * 3600;
const GEOCODE_CACHE_S = 30 * 86_400;
/** An option shown on the page can be ordered on for this long. */
const OPTION_VALID_MS = 15 * 60_000;
export const PAYMENT_UNAVAILABLE = "Online payment is unavailable right now. Reserve for pickup, or choose the shop's own delivery: both are paid in person.";
export const PICKUP_PAYMENT_UNAVAILABLE = "Online payment is unavailable right now. Reserve again and pay at the counter when you pick up.";

/** HitPay's Malaysian methods: FPX only from the Owner's threshold (a flat RM 2.50 fee); the sandbox takes test cards only. */
export function paymentMethods(total: number, fpxFrom: number, sandbox: boolean): string[] {
  if (sandbox) return ["card"];
  return total >= fpxFrom ? ["duitnow", "fpx", "touch_n_go", "grabpay_direct", "shopee_pay"] : ["duitnow", "touch_n_go", "grabpay_direct", "shopee_pay"];
}

const PAID_OUTCOMES = new Set(["paid", "paid_item_short", "paid_cancelled", "test_passed", "repeat"]);
const NONCE = /^[A-Za-z0-9_-]{20,64}$/;

async function within<T>(work: Promise<T>, service: string): Promise<T | { kind: "failed"; reason: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<{ kind: "failed"; reason: string }>((resolve) => {
    timer = setTimeout(() => resolve({ kind: "failed", reason: `${service} did not answer within ${SOURCE_TIMEOUT_MS / 1000} s` }), SOURCE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work.catch((e: unknown) => ({ kind: "failed" as const, reason: `${service} failed: ${e instanceof Error ? e.message : "unknown error"}` })), late]);
  } finally {
    clearTimeout(timer);
  }
}

const whole = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n > 0;
const cleanCart = (cart: Cart): Cart => ({
  items: cart.items.filter((l) => whole(l.productId) && whole(l.quantity)).map((l) => ({ productId: l.productId, quantity: l.quantity })),
  sets: cart.sets.filter((l) => whole(l.setId) && whole(l.quantity)).map((l) => ({ setId: l.setId, quantity: l.quantity })),
  // Festival Kits (ticket 15): each is its items less the ones the customer unticked, expanded by the database.
  kits: (cart.kits ?? []).filter((k) => whole(k.kitId) && whole(k.quantity)).map((k) => ({ kitId: k.kitId, quantity: k.quantity, without: (k.without ?? []).filter(whole) })),
});

export function onlineCheckoutFor(
  db: Db,
  options: { ports: CheckoutPorts; now: () => string; codeSecret: string; shop: ShopOrigin; currency: string; sandbox: boolean },
): OnlineCheckout {
  const web = db.as(CUSTOMER_WEB);
  const payments = db.as(PAYMENTS);
  const front = shopFrontFor(db, { now: options.now, codeSecret: options.codeSecret });
  const { shop } = options;
  const device = (d: string) => sha256(`device:${d}`);
  const ipOf = (ip: string) => sha256(`ip:${ip}`);

  async function cached<T>(key: string, seconds: number, fetch: () => Promise<{ keep: T } | { fail: string } | { skip: true }>): Promise<{ keep: T } | { fail: string } | { skip: true }> {
    const [hit] = await web.query<{ answer: unknown }>(`select web_quote_cache_get($1::timestamptz, $2) as answer`, [options.now(), key]);
    if (hit && hit.answer !== null) return { keep: json<T>(hit.answer) };
    const got = await fetch();
    if ("keep" in got) await web.query(`select web_quote_cache_put($1::timestamptz, $2, $3::jsonb, $4)`, [options.now(), key, JSON.stringify(got.keep), seconds]);
    return got;
  }

  return {
    async quotes(input) {
      const info = await front.info();
      if (!info.onlinePaymentLive) return { kind: "refused", reason: "closed" };
      const cart = cleanCart(input.cart);
      if (!cart.items.length && !cart.sets.length && !cart.kits?.length) return { kind: "refused", reason: "no_cart" };
      const postcode = input.postcode.trim();
      if (!isMalaysianPostcode(postcode)) return { kind: "refused", reason: "postcode" };
      // What the carriers carry: the cart's items, its sets' items and its kits' items (weight, size, chilled).
      const [factsRow] = await web.query<{ facts: unknown }>(`select web_cart_facts($1::jsonb) as facts`, [JSON.stringify(await withKitItems(cart))]);
      const facts = json<{ units: number; chilled: boolean; weightKg: number; longestCm: number | null }>(factsRow!.facts);
      if (!Number(facts.units)) return { kind: "refused", reason: "no_cart" };
      const [ask] = await web.query<{ ok: boolean }>(`select web_quote_ask($1::timestamptz, $2, $3) as ok`, [options.now(), device(input.device), ipOf(input.ip)]);
      if (!ask?.ok) return { kind: "refused", reason: "too_many" };

      const weightKg = Number(facts.weightKg);
      const longestCm = facts.longestCm === null ? null : Number(facts.longestCm);
      const band = weightBand(weightKg);
      const candidates: DeliveryCandidate[] = [];
      const quotations = new Map<string, TransportQuoted>();
      const failed: string[] = [];
      const notes: DeliveryNote[] = [];
      let point = null as { lat: number; lng: number } | null;

      // Couriers (EasyParcel): never for a chilled cart, so not even asked.
      const couriers = async () => {
        if (facts.chilled) {
          notes.push("chilled_no_courier");
          return;
        }
        const got = await cached<{ courier: string; service: string; serviceId: string; price: number }[]>(sha256(`easyparcel:${shop.postcode}:${postcode}:${band}`), COURIER_CACHE_S, async () => {
          const r = await within(options.ports.carriers.rates({ fromPostcode: shop.postcode, toPostcode: postcode, weightKg: band, ...(longestCm ? { lengthCm: longestCm } : {}) }), "EasyParcel");
          if (r.kind === "rates") return { keep: r.rates.map((x) => ({ courier: x.courier, service: x.service || x.courier, serviceId: x.serviceId, price: x.price })) };
          return r.kind === "failed" ? { fail: r.reason } : { skip: true };
        });
        if ("fail" in got) failed.push(got.fail);
        if ("keep" in got) for (const r of got.keep) candidates.push({ kind: "courier", carrier: r.courier || r.service, service: r.service, serviceId: r.serviceId, price: r.price });
      };

      // Lalamove: inside one of its cities, with the street address turned into a point (cached per address).
      const lalamove = async (): Promise<LalamoveState> => {
        if (shop.lat === null || shop.lng === null) return "not_connected";
        const city = lalamoveCity(postcode);
        if (!city || city !== lalamoveCity(shop.postcode)) return "outside_area";
        const address = (input.address ?? "").trim().replace(/\s+/g, " ");
        if (address.length < 5) return "needs_address";
        const found = await cached<{ lat: number; lng: number }>(sha256(`geocode:${address.toLowerCase()}|${postcode}`), GEOCODE_CACHE_S, async () => {
          const g = await within(options.ports.geocoder.geocode(`${address}, ${postcode}, Malaysia`), "Address lookup");
          if (g.kind === "found") return { keep: { lat: g.lat, lng: g.lng } };
          return g.kind === "failed" ? { fail: g.reason } : { skip: true };
        });
        if ("fail" in found) {
          failed.push(found.fail);
          return "failed";
        }
        if (!("keep" in found)) return "address_not_found";
        point = found.keep;
        const types = ["MOTORCYCLE", "CAR"].filter((t) => t !== "MOTORCYCLE" || (weightKg <= MOTORCYCLE_MAX_KG && (longestCm ?? 0) <= MOTORCYCLE_MAX_CM));
        let manual = false;
        await Promise.all(types.map(async (serviceType) => {
          const q = await within(options.ports.transport.quote({
            pickup: { address: shop.address, lat: shop.lat!, lng: shop.lng! }, dropoff: { address: `${address}, ${postcode}`, lat: found.keep.lat, lng: found.keep.lng }, serviceType,
          }), "Lalamove");
          if (q.kind === "quoted") {
            quotations.set(serviceType, q);
            candidates.push({ kind: "lalamove", carrier: "Lalamove", service: serviceType, serviceId: serviceType, price: q.price, distanceM: q.distanceM });
          } else if (q.kind === "manual") manual = true;
          else failed.push(q.reason);
        }));
        return quotations.size ? "quoted" : manual ? "not_connected" : "failed";
      };

      const [, lalamoveState] = await Promise.all([couriers(), lalamove()]);
      const choice = chooseDelivery({
        now: options.now(), hours: info.hours, cart: { chilled: facts.chilled, weightKg, longestCm },
        fees: { handling: info.handlingFee, chilled: info.chilledFee }, candidates, failed,
      });
      const at = new Date(options.now()).getTime();
      const keyed = choice.options.map((o) => ({ ...o, key: randomBytes(18).toString("base64url") }));
      await web.query(
        `select web_save_delivery_options($1::timestamptz, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
        [options.now(), device(input.device), postcode, facts.chilled, band, longestCm, point?.lat ?? null, point?.lng ?? null,
          JSON.stringify(keyed.map(({ key, ...o }) => {
            const q = o.kind === "lalamove" ? quotations.get(o.serviceId) : undefined;
            return {
              key, fee: o.price, expiresAt: new Date(at + OPTION_VALID_MS).toISOString(),
              option: { ...o, ...(q ? { quotation: { id: q.quotationId, expiresAt: q.expiresAt, stopIds: q.stopIds, price: q.price } } : {}) },
            };
          }))],
      );
      return { kind: "options", options: keyed, notes: [...new Set([...notes, ...choice.notes])], lalamove: lalamoveState, quotedAt: new Date(at).toISOString() };
    },

    async placeAndPay(input) {
      const info = await front.info();
      if (!info.onlinePaymentLive) throw new Error("Online payment is not open yet. Reserve for pickup, or choose the shop's own delivery.");
      const token = newOrderToken();
      const tokenHash = sha256(token);
      const cart = cleanCart(input.cart);
      const [row] = await web.query<{ placed: unknown }>(
        // With kits, ticket 15's function expands them, calls the current place_online_order and takes the kit saving
        // off: the total it returns is what HitPay is asked for.
        `select ${cart.kits?.length ? "place_online_order_with_kits" : "place_online_order"}($1::timestamptz, 'delivery', $2::jsonb, $3::jsonb, $4::jsonb, $5, $6, $7) as placed`,
        [
          options.now(), JSON.stringify(cart), JSON.stringify({ name: input.name, phone: input.phone }),
          JSON.stringify({ quoteId: input.quoteId, postcode: input.postcode.trim(), address: input.address }),
          tokenHash, device(input.device), ipOf(input.ip),
        ],
      );
      const p = json<{ orderNumber: string; total: number; units: number; holdUntil: string; needsCall: boolean }>(row!.placed);
      const placed: Placed = { orderNumber: p.orderNumber, token, kind: "delivery", total: money(p.total), units: Number(p.units), holdUntil: iso(p.holdUntil)!, needsCall: false };

      return { placed, ...(await payPage(placed, tokenHash, info.fpxFrom, input.origin, PAYMENT_UNAVAILABLE)) };
    },

    async pickupAndPay(input) {
      const info = await front.info();
      if (!info.onlinePaymentLive) throw new Error("Online payment is not open yet. Pay at the counter when you pick up.");
      const placed = await front.place({ kind: "pickup", cart: cleanCart(input.cart), name: input.name, phone: input.phone, device: input.device, ip: input.ip });
      const tokenHash = sha256(placed.token);
      try {
        await web.query(`select web_pickup_pay_online($1::timestamptz, $2)`, [options.now(), tokenHash]);
      } catch (e) {
        // Could not switch it to online payment: the pickup goes, so no unpaid hold is left behind.
        await web.query(`select cancel_online_order($1::timestamptz, $2)`, [options.now(), tokenHash]).catch(() => undefined);
        throw e;
      }
      const [row] = await web.query<{ status: unknown }>(`select web_order_status($1::timestamptz, $2) as status`, [options.now(), tokenHash]);
      const holdUntil = iso(json<{ holdUntil: string }>(row!.status).holdUntil)!;
      return { placed: { ...placed, holdUntil }, ...(await payPage(placed, tokenHash, info.fpxFrom, input.origin, PICKUP_PAYMENT_UNAVAILABLE)) };
    },

    async payLink(token) {
      if (!ORDER_TOKEN.test(token)) return null;
      const [row] = await web.query<{ link: unknown }>(`select web_payment_link($1::timestamptz, $2) as link`, [options.now(), sha256(token)]);
      if (!row || row.link === null) return null;
      const link = json<{ url: string; until: string }>(row.link);
      return { url: link.url, until: iso(link.until)! };
    },

    async check(input) {
      const tokenHash = input.token && ORDER_TOKEN.test(input.token) ? sha256(input.token) : null;
      const nonceHash = input.nonce && NONCE.test(input.nonce) ? sha256(input.nonce) : null;
      if (!tokenHash && !nonceHash) return { state: "none" };
      const [row] = await payments.query<{ found: unknown }>(`select payment_to_check($1::timestamptz, $2, $3) as found`, [options.now(), tokenHash, nonceHash]);
      if (!row || row.found === null) return { state: "none" };
      const found = json<{ requestId: string; status: string }>(row.found);
      if (found.status === "completed") return { state: "paid" };
      const [claim] = await payments.query<{ ok: boolean }>(`select claim_status_check($1::timestamptz, $2, $3) as ok`, [options.now(), found.requestId, ipOf(input.ip)]);
      if (!claim?.ok) return { state: "wait" };
      const answer = await options.ports.payment.status(found.requestId);
      if (answer.kind !== "status" || answer.status !== "completed") return { state: "pending" };
      const outcome = await markPaid(found.requestId, answer.paymentId ?? null, answer.amount, answer.currency, answer.method ?? null, "status");
      return { state: PAID_OUTCOMES.has(outcome.outcome) ? "paid" : "pending", outcome: outcome.outcome, orderNumber: outcome.orderNumber };
    },

    async webhook(request) {
      const verified = options.ports.payment.verifyWebhook(request);
      if (!verified.ok) {
        await payments.query(`select count_bad_signature($1::timestamptz)`, [options.now()]);
        return { ok: false, outcome: "refused" };
      }
      const e = verified.event;
      if (e.status !== "completed") return { ok: true, outcome: "ignored" };
      return { ok: true, ...(await markPaid(e.requestId, e.paymentId ?? null, e.amount, e.currency, e.method ?? null, "webhook")) };
    },
  };

  /** HitPay's page for an order waiting for payment (30 minutes); if HitPay will not make it, the order goes at once. */
  async function payPage(placed: Placed, tokenHash: string, fpxFrom: number, origin: string, unavailable: string): Promise<{ payUrl: string; requestId: string }> {
    const nonce = randomBytes(24).toString("base64url");
    const request = await options.ports.payment.createRequest({
      amount: placed.total, currency: options.currency, reference: placed.orderNumber,
      redirectUrl: `${origin.replace(/\/+$/, "")}/shop/order?paid=${nonce}`, expiresAfterMinutes: 30,
      paymentMethods: paymentMethods(placed.total, fpxFrom, options.sandbox),
    });
    if (request.kind !== "checkout") {
      // HitPay is down or not connected: nothing was paid, so the order goes and its items are free again.
      await web.query(`select web_payment_failed($1::timestamptz, $2)`, [options.now(), tokenHash]);
      throw new Error(unavailable);
    }
    await web.query(`select web_record_payment_request($1::timestamptz, $2, $3, $4, $5, $6, $7)`, [options.now(), tokenHash, request.id, request.url, placed.total, options.currency, sha256(nonce)]);
    return { payUrl: request.url, requestId: request.id };
  }

  /**
   * The cart with each live kit's items added as plain lines (packs × kits, less the unticked ones), as ticket 15's
   * order function will expand them, so the quote is made on what is really sent. A kit no longer live adds nothing
   * (ordering on it is refused by the order function anyway).
   */
  async function withKitItems(cart: Cart): Promise<Cart> {
    if (!cart.kits?.length) return { items: cart.items, sets: cart.sets };
    const [row] = await web.query<{ kits: unknown }>(`select web_festival_kits($1::timestamptz) as kits`, [options.now()]);
    const live = json<{ id: number; items: { productId: number; packs: number }[] | null }[]>(row?.kits ?? "[]");
    const items = [...cart.items];
    for (const entry of cart.kits) {
      const kit = live.find((k) => Number(k.id) === entry.kitId);
      for (const i of kit?.items ?? []) {
        if (!entry.without.includes(Number(i.productId))) items.push({ productId: Number(i.productId), quantity: Number(i.packs) * entry.quantity });
      }
    }
    return { items, sets: cart.sets };
  }

  async function markPaid(requestId: string, paymentId: string | null, amount: number | null, currency: string | null, method: string | null, source: "webhook" | "status") {
    const [row] = await payments.query<{ result: unknown }>(
      `select mark_paid($1::timestamptz, $2, $3, $4, $5, $6, $7) as result`,
      [options.now(), requestId, paymentId, amount, currency, method, source],
    );
    const r = json<{ outcome: string; orderNumber?: string | null }>(row!.result);
    return { outcome: r.outcome, orderNumber: r.orderNumber ?? null };
  }
}
