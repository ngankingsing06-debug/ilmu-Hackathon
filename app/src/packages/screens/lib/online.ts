/**
 * The customer shop in the store (ticket real-shop/11): the customer page's calls with the availability
 * snapshot kept fresh and the new-order alert sent, Staff's "Online" tab, and the Owner's side (settings,
 * the evening list of door payments, "share the shop", the night clean-up). The rules themselves are in the
 * customer-shop package and the database functions of migration 0031; this file wires the clock, the
 * projected stock and the alerts to them.
 */
import { kitFrontFor } from "../../festival-kits/front.js";
import type { Bakery } from "../../day/index.js";
import { OWNER, type Db } from "../../db/index.js";
import { parsePushSubscription } from "../../push/index.js";
import { sampleDataFor } from "../../sample-data/index.js";
import type { ConnectionStatus, WebhookRequest } from "../../connections/index.js";
import {
  bookRider, onlineCheckoutFor, ownerPaymentsFor, type CheckoutPorts, type OnlineCheckout, type OwnerPayments, type RiderResult, type ShopOrigin,
  countingFor, ownerOnlineFor, shareMessage, shopFrontFor, staffOnlineFor,
  type CountCheck, type DoorPayment, type MatchRun, type OnlineOrderRow, type OnlineOrdersQuery, type OwnerOnline, type ShareLocale, type ShareMessage, type ShopFront, type ShopProduct, type ShopSettings, type StaffOnline, type StaffEvent, type StaffOrder,
} from "../../customer-shop/index.js";

export interface OwnerOnlineHome {
  /** "Share your shop page": the ready-made message; null until the page can take an order (hours set, items listed). */
  share: ShareMessage | null;
  /** Paid at the door: today's stops and any DuitNow stop still to tick. */
  door: { stops: DoorPayment[]; cashToHandIn: number };
  /** Orders nobody has set aside 30 minutes after they came in, with the shop open. */
  waiting: { orderNumber: string; placedAt: string }[];
  /**
   * Count check: an order that was not in the POS export (it counts from the online order), one whose
   * receipt turned up later (linked, not counted twice), or one with several possible receipts to choose from.
   */
  count: CountCheck[];
}

export interface OwnerOnlineScreens {
  /** The cards on the Owner's home page. */
  home(locale: ShareLocale): Promise<OwnerOnlineHome>;
  /** The shop page's settings screen: the settings and what is on the page with its availability band. */
  page(): Promise<{ settings: ShopSettings; products: ShopProduct[]; unlisted: { id: number; name: string }[]; link: string }>;
  orders(query: OnlineOrdersQuery): Promise<OnlineOrderRow[]>;
  orderCounts(): ReturnType<OwnerOnline["orderCounts"]>;
  saveSettings: OwnerOnline["saveSettings"];
  setHours: OwnerOnline["setHours"];
  setZones: OwnerOnline["setZones"];
  setSlots: OwnerOnline["setSlots"];
  setListed: OwnerOnline["setListed"];
  /** The Owner saw this DuitNow door payment in the bank app. */
  tickDoorPayment(orderNumber: string): Promise<void>;
  /** "OK" on a count-check line. */
  okCount(orderNumber: string): Promise<void>;
  /** The Owner's choice between receipts that could be the order's. */
  pickReceipt(orderNumber: string, receiptId: number): Promise<void>;
}

/**
 * The Owner's side of online payment (ticket real-shop/12): the switch in Manage → Connections with its test
 * payment, refunds to make by hand, notifications that matched no order, riders held for a price rise.
 */
export interface OwnerPaymentScreens {
  state(): Promise<Awaited<ReturnType<OwnerPayments["state"]>> & { hitpay: ConnectionStatus["state"]; sandbox: boolean }>;
  startTest(origin: string): Promise<{ url: string }>;
  /** Back from HitPay's page with the test's nonce: asks HitPay (rate-limited) whether it went through. */
  checkTest(nonce: string, ip: string): Promise<"paid" | "pending" | "wait" | "none">;
  setLive(on: boolean): Promise<void>;
  refunds: OwnerPayments["refunds"];
  refund(orderNumber: string, amount: number): Promise<void>;
  problems: OwnerPayments["problems"];
  problemSeen(id: number): Promise<void>;
  today(): Promise<{ orders: number; total: number }>;
  ridersHeld: OwnerPayments["ridersHeld"];
  /** "Book it anyway" for a rider dearer than quoted. */
  bookRiderAnyway(orderNumber: string): Promise<RiderResult>;
}

/** Checkout with online payment on, as the customer page uses it (no session). */
export type ShopCheckout = Pick<OnlineCheckout, "quotes" | "placeAndPay" | "pickupAndPay" | "payLink" | "check">;

export interface OnlineShop {
  /** The customer page: no session; every read and the order itself run as the customer role. */
  readonly front: Omit<ShopFront, "alerts"> & {
    /** The customer's order alerts (Q56): the browser's subscription as it sent it, checked here (known push services only). */
    alerts(token: string, action: "state" | "on" | "off", subscription: unknown, locale: string): Promise<boolean>;
  };
  /** Delivery options and HitPay (ticket 12): no model call anywhere in it. */
  readonly checkout: ShopCheckout;
  /** HitPay's signed notification (api/hooks/hitpay): the only other way an order becomes paid. */
  hitpayHook(request: WebhookRequest): Promise<{ ok: boolean; outcome: string }>;
  payments(): OwnerPaymentScreens;
  staff(name: string): StaffOnline;
  owner(): OwnerOnlineScreens;
  /** The night job's part: holds that ended closed as no-shows, customer data past 30 days deleted. */
  night(): Promise<{ closed: number; customersDeleted: number }>;
  /**
   * Links online orders to the POS receipts that rang them up (after every sales import, and when the Owner
   * opens the home page), so each sale is counted once in stock and in baskets.
   */
  matchPos(): Promise<MatchRun>;
}

/**
 * Which customer alert a Staff tap means (Q56): set aside for a pickup is "ready"; a door run starting, a parcel
 * handed to the courier, or a Lalamove rider booked after packing is "on its way". Anything else: none.
 */
export function customerAlertFor(event: StaffEvent, after: StaffOrder): "ready" | "on_the_way" | null {
  if (event === "set_aside" && after.kind === "pickup") return "ready";
  if (event === "start_run" && after.status === "on_run") return "on_the_way";
  if (event === "hand_to_carrier") return "on_the_way";
  if (event === "pack" && after.delivery?.kind === "lalamove" && after.riderBooked) return "on_the_way";
  return null;
}

export function onlineShop(
  bakery: Bakery,
  db: Db,
  options: {
    now: () => string;
    today: () => string;
    /** Signs the 4-digit pickup code (not a secret beyond the order). */
    codeSecret: string;
    /** The shop page's public address, for the Owner's "share" message. */
    link: string;
    /** The new-order alert to the Owner and enrolled Staff phones: the order's kind, number and item count only. */
    newOrder: (input: { kind: "pickup" | "door" | "delivery"; orderNumber: string; items: number }) => Promise<unknown>;
    /**
     * The customer's own alert (grilling-log Q56), only to browsers that turned it on for this order: ready for
     * pickup, or on its way. The order's number and what happened only.
     */
    customerAlert?: (input: { kind: "ready" | "on_the_way"; orderNumber: string }) => Promise<unknown>;
    /** Online payment and delivery (ticket 12): the ports, where parcels start, HitPay's currency and mode. */
    ports: CheckoutPorts;
    shop: ShopOrigin;
    currency: string;
    sandbox: boolean;
    /** HitPay's line on Manage → Connections (connected, test, not yet, needs setup). */
    hitpay: ConnectionStatus["state"];
    /**
     * STOCKVIA_SAMPLE_ORDERS (the judges' copy only): the sample shop takes pickup and door orders, each marked
     * sample by the database (migration 0039). Online payment stays shut. Off: the sample shop takes no order.
     */
    sampleOrders?: boolean;
  },
): OnlineShop {
  const owner = () => ownerOnlineFor(db.as(OWNER));
  const face = { now: options.now, codeSecret: options.codeSecret };
  const front = shopFrontFor(db, face);
  const isSample = () => sampleDataFor(db.as(OWNER)).present();
  /**
   * While the sample shop is loaded the page can be looked at, never ordered from (build review round 1), except
   * in the judges' copy (`sampleOrders`): there pickup and door orders go through, never online payment.
   */
  const realShopOnly = async (what: "order" | "payment") => {
    if ((what === "payment" || !options.sampleOrders) && (await isSample())) {
      throw new Error("You can look around, but orders open once the shop's own data is in.");
    }
  };

  /**
   * The judges' sample shop opens with its own page settings the first time anyone looks: every day 9 am to
   * 9 pm, one delivery area for every postcode at RM 8, slots 11 am–1 pm and 4–6 pm. Only while the shop has no
   * hours and no delivery area of its own, so nothing the Owner set is ever replaced.
   */
  let sampleOpened = false;
  async function openSampleShop(): Promise<void> {
    if (!options.sampleOrders || sampleOpened) return;
    if (!(await isSample())) return;
    const o = owner();
    const settings = await o.settings();
    if (settings.hours.length === 0 && settings.zones.length === 0) {
      const days = [0, 1, 2, 3, 4, 5, 6];
      await o.setHours(days.map((weekday) => ({ weekday, opens: "09:00", closes: "21:00" })));
      await o.setZones([{ name: "Sample delivery area", from: "00000", to: "99999", fee: 8 }]);
      await o.setSlots(days.flatMap((weekday) => [
        { weekday, starts: "11:00", ends: "13:00", orderBy: "09:00" },
        { weekday, starts: "16:00", ends: "18:00", orderBy: "14:00" },
      ]));
    }
    sampleOpened = true;
  }

  /**
   * The availability snapshot (spec "Availability"): the projected stock and one day's forecast per item,
   * computed in code as the Owner and stored; the database turns it into bands and subtracts open holds live.
   * Recomputed only when what it was computed from changed (the day, stock movements, an import, a sent order).
   */
  async function fresh(): Promise<void> {
    const o = owner();
    await o.listManaged();
    const today = options.today();
    const basis = await o.availabilityBasis(today);
    if (basis.stored === basis.current) return;
    const rows = await bakery.planning(OWNER).projectedStock({ today });
    await o.saveAvailability(rows.map((r) => ({ productId: r.productId, projected: r.projected, buffer: r.buffer })), { basis: basis.current, today, at: options.now() });
  }

  const log = bakery.events(OWNER);
  const checkout = onlineCheckoutFor(db, { ports: options.ports, now: options.now, codeSecret: options.codeSecret, shop: options.shop, currency: options.currency, sandbox: options.sandbox });
  const payments = () => ownerPaymentsFor(db.as(OWNER), { payment: options.ports.payment, now: options.now, currency: options.currency });
  const note = (reason: string) => log.record({ kind: "payment", by: "agent", at: options.now(), reason: reason.slice(0, 500) }).catch(() => undefined);

  /** After HitPay said paid: the log, a mismatch held for the Owner, and the new-order alert (Staff pack it now). */
  async function afterPayment(source: string, result: { outcome: string; orderNumber?: string | null }) {
    const order = result.orderNumber ?? "a payment with no order of ours";
    await note(`HitPay ${source}: ${result.outcome.replace(/_/g, " ")} (${order})`);
    if (["wrong_amount", "wrong_currency", "unknown_request", "second_payment", "paid_item_short", "paid_cancelled"].includes(result.outcome)) {
      await log.record({ kind: "held", by: "agent", at: options.now(), reason: `HitPay payment for ${order}: ${result.outcome.replace(/_/g, " ")}. Held for the Owner.` }).catch(() => undefined);
    }
    if ((result.outcome === "paid" || result.outcome === "paid_item_short") && result.orderNumber) {
      // A delivery, or (Q57) a pickup paid online: the Owner's phones hear of it once it is paid.
      const [row] = await db.as(OWNER).query<{ units: number; kind: "pickup" | "delivery" }>(
        `select coalesce(sum(l.quantity), 0)::int as units, min(o.kind) as kind from online_order_lines l join online_orders o on o.id = l.order_id where o.order_number = $1`, [result.orderNumber]);
      await options.newOrder({ kind: row?.kind === "pickup" ? "pickup" : "delivery", orderNumber: result.orderNumber, items: Number(row?.units ?? 0) }).catch(async (error: unknown) => {
        await log.record({ kind: "held", by: "agent", at: options.now(), reason: `The alert for ${result.orderNumber} was not sent: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 500) }).catch(() => undefined);
      });
    }
  }

  /** "Packed · book rider": Lalamove booked as the Owner's desk; a failure is logged and Staff book it by hand. */
  async function rider(orderNumber: string, allowRise = false): Promise<RiderResult> {
    const result = await bookRider(db.as(OWNER), options.ports.transport, { orderNumber, shop: options.shop, now: options.now(), allowRise })
      .catch((error: unknown): RiderResult => ({ kind: "failed", reason: error instanceof Error ? error.message : "unknown error" }));
    if (result.kind === "booked") await log.record({ kind: "booked", by: "agent", at: options.now(), reason: `Lalamove booked for ${orderNumber}` }).catch(() => undefined);
    if (result.kind === "held") await log.record({ kind: "held", by: "agent", at: options.now(), reason: `Lalamove asks RM ${result.asked.toFixed(2)} for ${orderNumber}, more than the RM ${result.paid.toFixed(2)} the customer paid` }).catch(() => undefined);
    if (result.kind === "failed") await log.record({ kind: "held", by: "agent", at: options.now(), reason: `Lalamove not booked for ${orderNumber}: ${result.reason}`.slice(0, 500) }).catch(() => undefined);
    return result;
  }
  const counting = () => countingFor(db.as(OWNER));

  async function matchPos(): Promise<MatchRun> {
    const run = await counting().match(options.now());
    const salesTo = run.unmatched.length ? await bakery.sales(OWNER).coveredUntil() : null;
    for (const order of run.unmatched) {
      await log.record({ kind: "held", by: "agent", at: options.now(), reason: `${order} was not in the POS export to ${salesTo}; it now counts from the online order` }).catch(() => undefined);
    }
    return run;
  }

  return {
    front: {
      async info() {
        await openSampleShop();
        return front.info();
      },
      async pickupHold() {
        await openSampleShop();
        return front.pickupHold();
      },
      async doorOptions(postcode) {
        await openSampleShop();
        return front.doorOptions(postcode);
      },
      order: (token) => front.order(token),
      cancel: (token) => front.cancel(token),
      // async: a refused address is a rejected promise, as the type says (review r1 I-1).
      alerts: async (token, action, subscription, locale) => front.alerts(token, action, parsePushSubscription(subscription), locale),
      async catalogue() {
        await fresh();
        return front.catalogue();
      },
      async cartView(cart) {
        await fresh();
        return front.cartView(cart);
      },
      async place(input) {
        await realShopOnly("order");
        await openSampleShop();
        await fresh();
        const placed = await front.place(input);
        // Every new order: a push to the Owner and the enrolled Staff phones, with no name, phone or address.
        // A push that fails never fails the order: it is on the Staff tab either way.
        await options.newOrder({ kind: placed.kind, orderNumber: placed.orderNumber, items: placed.units }).catch(async (error: unknown) => {
          await log.record({ kind: "held", by: "agent", at: options.now(), reason: `The alert for ${placed.orderNumber} was not sent: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 500) }).catch(() => undefined);
        });
        return placed;
      },
    },

    checkout: {
      async quotes(input) {
        await fresh();
        return checkout.quotes(input);
      },
      async placeAndPay(input) {
        await realShopOnly("payment");
        await fresh();
        const paying = await checkout.placeAndPay(input).catch(async (error: unknown) => {
          await note(`Payment request not made: ${error instanceof Error ? error.message : "unknown error"}`);
          throw error;
        });
        await note(`Payment request for ${paying.placed.orderNumber}, RM ${paying.placed.total.toFixed(2)}, made on HitPay`);
        return paying;
      },
      async pickupAndPay(input) {
        await realShopOnly("payment");
        await fresh();
        const paying = await checkout.pickupAndPay(input).catch(async (error: unknown) => {
          await note(`Payment request not made: ${error instanceof Error ? error.message : "unknown error"}`);
          throw error;
        });
        await note(`Payment request for pickup ${paying.placed.orderNumber}, RM ${paying.placed.total.toFixed(2)}, made on HitPay`);
        return paying;
      },
      payLink: (token) => checkout.payLink(token),
      async check(input) {
        const result = await checkout.check(input);
        if (result.outcome) await afterPayment("status check", { outcome: result.outcome, orderNumber: result.orderNumber });
        else if (result.state === "pending") await note("HitPay asked for a payment's status: not paid yet");
        return result;
      },
    },

    async hitpayHook(request) {
      const result = await checkout.webhook(request);
      if (result.ok && result.outcome !== "ignored") await afterPayment("notification", result);
      return result;
    },

    payments() {
      const p = payments();
      return {
        async state() {
          return { ...(await p.state()), hitpay: options.hitpay, sandbox: options.sandbox };
        },
        async startTest(origin) {
          const test = await p.startTest(origin);
          await note("Test payment of RM 1.00 made on HitPay");
          return { url: test.url };
        },
        async checkTest(nonce, ip) {
          const result = await checkout.check({ nonce, ip });
          if (result.outcome) await afterPayment("status check", { outcome: result.outcome, orderNumber: result.orderNumber });
          return result.state;
        },
        async setLive(on) {
          await p.setLive(on, options.hitpay);
          await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: on ? "Switched online payment and delivery on" : "Switched online payment and delivery off" });
        },
        refunds: () => p.refunds(),
        async refund(orderNumber, amount) {
          await p.refund(orderNumber, amount);
          await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Refunded RM ${amount.toFixed(2)} for ${orderNumber}` });
        },
        problems: () => p.problems(),
        problemSeen: (id) => p.problemSeen(id),
        today: () => p.today(options.today()),
        ridersHeld: () => p.ridersHeld(),
        async bookRiderAnyway(orderNumber) {
          await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Book the rider for ${orderNumber} at Lalamove's new price` });
          const booked = await rider(orderNumber, true);
          // The customer's "on its way" (Q56) also when the Owner books the dearer rider (review r1 I-9).
          if (booked.kind === "booked" && options.customerAlert) {
            await options.customerAlert({ kind: "on_the_way", orderNumber }).catch(() => undefined);
          }
          return booked;
        },
      };
    },

    staff(name) {
      const base = staffOnlineFor(db.as({ role: "staff", name }), face);
      return {
        ...base,
        async act(orderNumber, event, payload) {
          let after = await base.act(orderNumber, event, payload);
          // Packed: a Lalamove order gets its rider at once (booked as the Owner's desk, never by Staff).
          if (event === "pack" && after.delivery?.kind === "lalamove") {
            await rider(orderNumber);
            after = (await base.order(orderNumber)) ?? after;
          }
          // The customer's alert, if they asked for one (Q56). It never fails Staff's tap.
          const tell = customerAlertFor(event, after);
          if (tell && options.customerAlert) {
            await options.customerAlert({ kind: tell, orderNumber }).catch(async (error: unknown) => {
              await log.record({ kind: "held", by: "agent", at: options.now(), reason: `The customer's alert for ${orderNumber} was not sent: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 500) }).catch(() => undefined);
            });
          }
          return after;
        },
      };
    },

    owner() {
      const o = owner();
      return {
        async home(locale) {
          await matchPos();
          await fresh();
          const [settings, { sets, products }, door, waiting, count] = await Promise.all([o.settings(), front.catalogue(), o.doorPayments(options.today()), o.notSetAside(options.now()), counting().checks()]);
          const ready = settings.hours.length > 0 && products.some((p) => p.orderable);
          return {
            share: ready ? shareMessage({ link: options.link, locale, areas: [...new Set(settings.zones.map((z) => z.name))], sets, kits: await kitFrontFor(db, { now: options.now }).kits() }) : null,
            door, waiting, count,
          };
        },
        async page() {
          await fresh();
          const [settings, { products }, unlisted] = await Promise.all([o.settings(), front.catalogue(), o.unlisted()]);
          return { settings, products, unlisted, link: options.link };
        },
        orders: (query) => o.recentOrders(query, options.now()),
        orderCounts: () => o.orderCounts(options.today()),
        saveSettings: (input) => o.saveSettings(input),
        setHours: (rows) => o.setHours(rows),
        setZones: (rows) => o.setZones(rows),
        setSlots: (rows) => o.setSlots(rows),
        setListed: (productId, listed) => o.setListed(productId, listed),
        async tickDoorPayment(orderNumber) {
          await o.tickDoorPayment(orderNumber, options.now());
          await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Ticked the DuitNow door payment of ${orderNumber} against the bank app` });
        },
        okCount: (orderNumber) => counting().seen(orderNumber, options.now()),
        async pickReceipt(orderNumber, receiptId) {
          await counting().link(orderNumber, receiptId, options.now());
          await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Chose the POS receipt of ${orderNumber}` });
        },
      };
    },

    async night() {
      const done = await owner().nightCleanup(options.now());
      // Quotes nobody ordered on hold a drop-off point: gone with the night (ticket 12).
      await db.as(OWNER).query(`select delete_expired_delivery_data($1::timestamptz)`, [options.now()]);
      return done;
    },

    matchPos,
  };
}
