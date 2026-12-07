/**
 * The real shop's store (spec "Runtime and hosting", ticket real-shop/01): the same screens as the demo,
 * on a durable database, with the real clock in Malaysia and no sample data. Beside `openDemoStore`
 * (index.ts), both built from the same screen code, so the two modes share every business rule.
 *
 * - Database: Postgres when `DATABASE_URL` is set (Supabase through its transaction pooler: no
 *   migrations at open, one connection per function instance); otherwise PGlite on disk in
 *   `STOCKVIA_DATA_DIR` (default `.data/shop`) for local runs. `npm run migrate` applies migrations.
 * - Every `owner()` reads the Owner's memory from the database before its first screen call and writes
 *   what changed after each one (compare-and-set, lib/owner-memory-store.ts), so a request may land on
 *   any instance. Every `staff(name)` does the same with that person's memory and the shop's receiving
 *   progress (lib/staff-memory-store.ts); the Owner reads those, never writes them.
 * - What only the demo has is refused: there is no reset, and the sample POS export does not exist.
 */
import { manualPurchasesFor, type ManualPurchases } from "../manual-purchase/index.js";
import { createHash } from "node:crypto";
import type { Auth } from "../auth/index.js";
import { connectionsFromEnv, loyverseFeed, whatsappChallenge, type PosFeed, type CarrierQuotes, type CustomerPayment, type Geocoder, type SupplierMessaging, type SupplierPayout, type Transport, type WebhookRequest } from "../connections/index.js";
import { fulfilmentFor, type Fulfilment, type HookResult } from "../fulfilment/index.js";
import type { Received } from "../supplier-chat/index.js";
import { openBakery } from "../day/index.js";
import { BAKERY_TIME_ZONE, openDb, openPostgres, OWNER, type Db } from "../db/index.js";
import { addDays } from "../day/index.js";
import type { QuoteReader } from "../quote-reader/index.js";
import { standInQuoteReader } from "../quote-reader/mock.js";
import { chatQuoteReader } from "../setup/reply-reader.js";
import { DEFAULT_QUOTE_MODEL, quoteReaderFromEnv } from "../quote-reader/ilmu.js";
import { supplierAnswersFor, type AnswerModel } from "../supplier-answer/index.js";
import { answerModelFromEnv } from "../supplier-answer/ilmu.js";
import { mockVision } from "../vision/mock.js";
import { visionFromEnv } from "../vision/ilmu.js";
import { forgetSampleMemory, loadOwnerMemory } from "./lib/owner-memory-store.js";
import type { OwnerPosFormat } from "./lib/types.js";
import { sampleDataFor } from "../sample-data/index.js";
import { newOwnerMemory, ownerScreens } from "./lib/owner.js";
import { purchasingScreens, type OwnerPurchasing } from "./lib/purchasing.js";
import type { DemoDelivery } from "./lib/demo-deliveries.js";
import type { DeliveryMemory } from "./lib/receiving.js";
import { newStaffMemory, staffScreens } from "./lib/staff.js";
import { loadStaffMemory, readStaffMemory } from "./lib/staff-memory-store.js";
import { reportCache } from "./lib/report-cache.js";
import { buyInputsVersion, own, purchasingReads, readCosts } from "./lib/store-core.js";
import type { OwnerScreens, StaffScreens } from "./lib/types.js";
import { rememberingVision } from "./lib/vision-memory.js";
import { routedVision } from "./lib/vision-route.js";
import { supplierScreens, type OwnerSuppliers } from "./lib/suppliers.js";
import { workspaceFor, type Workspace } from "./lib/workspace.js";
import { setsScreens, type OwnerSets } from "./lib/sets.js";
import { monthlyPlanScreens, type OwnerMonthlyPlan } from "./lib/monthly-plan.js";
import { festivalScreens, type ShopFestivals } from "./lib/festivals.js";
import type { FestivalPicker, HolidayFeed } from "../festival-tracker/index.js";
import { kitFront, kitsScreens, type OwnerKits, type ShopKit } from "./lib/kits.js";
import { negotiationScreens, type OwnerNegotiationLoop } from "./lib/negotiation-loop.js";
import { fulfilmentScreens, type OwnerFulfilment } from "./lib/fulfilment.js";
import { setupScreens, uploadPage, type OwnerSetup, type UploadPage } from "./lib/setup.js";
import { alertsFor, customerAlertsFor, customerOrderAlert, newOrderAlert, type AlertLocale, type Delivery, type OrderKind, type PushSender } from "../push/index.js";
import { pushSenderFromEnv } from "../push/protocol.js";
import { morningFor, type Morning } from "./lib/morning.js";
import { onlineShop, type OnlineShop } from "./lib/online.js";
import { posScreens, type OwnerPos } from "./lib/pos.js";
import { wasteFor, type OwnerWaste, type StaffWaste } from "../waste/index.js";

export { OwnerMemoryConflict } from "./lib/owner-memory-store.js";
export type { Morning, MorningJobResult, MorningLine, MorningPush, NightJobResult } from "./lib/morning.js";
export type { FoundSet, OwnerSets, OwnerSetsPage, PublishedSet } from "./lib/sets.js";
export type { MonthlyPlanLine, MonthlyPlanPage, MonthlyPlanSupplier, OwnerMonthlyPlan } from "./lib/monthly-plan.js";
export type { FestivalAlert, FestivalDay, KitDraft, KitPlan, KitSuggestion, OwnerKits, OwnerKitsPage, PublishedKit, Recipe, ShopKit } from "./lib/kits.js";
export type { OnlineShop, OwnerOnlineHome, OwnerOnlineScreens } from "./lib/online.js";
export type { OnlineOrderRow, OnlineOrdersQuery } from "../customer-shop/index.js";
export type { OwnerJourneySummary } from "./lib/fulfilment.js";
export type { OwnerPos, PosPreview, PosStatus, PosSyncResult } from "./lib/pos.js";
export type {
  ColumnAnswers, ColumnField, ColumnGuess, ConnectStatus, OwnerChatReading, OwnerImport, OwnerImported, OwnerImportPreview, OwnerPosFile,
  OwnerSetup, OwnerSetupCheck, OwnerUploadLink, SampleCounts, UploadPage, UploadPageAnswer,
} from "./lib/setup.js";

type Env = Record<string, string | undefined>;

export interface ShopStore {
  /** Today in Malaysia, by the real clock. */
  readonly today: string;
  owner(): OwnerScreens & { workspace: Workspace; purchasing: OwnerPurchasing; suppliers: OwnerSuppliers };
  staff(name: string): StaffScreens;
  /**
   * The shop's Telegram bot (ticket real-shop/05). `receive`: one webhook request (secret checked, kept once
   * by update id). `setWebhook`: points the bot at `url` with the shop's secret (scripts/telegram-webhook.ts).
   */
  readonly telegram: {
    /**
     * `defer`: where the agent's reading of a reply runs (the route passes Next's `after`, so Telegram gets
     * its answer first); without it the reply is read before `receive` returns.
     */
    receive(request: WebhookRequest, options?: { defer?: (work: () => Promise<void>) => void | Promise<void> }): Promise<Received>;
    setWebhook(url: string): Promise<{ ok: true } | { ok: false; reason: string }>;
  };
  /**
   * The agent's negotiation loop (ticket real-shop/06): the Buy list sent to quote, Ready to order with the
   * Owner's Yes / No, the conversations with the agent's notes, and the "Automatic sending" switch. Owner only.
   */
  negotiation(): OwnerNegotiationLoop;
  /** Purchases the Owner builds by hand (user 2026-12-08). */
  manualPurchases(): Promise<ManualPurchases>;
  /**
   * An order after the Owner's Yes (ticket real-shop/07): transport, "Arrived as ordered / Differences",
   * payment, the timeline. Owner only.
   */
  fulfilment(): OwnerFulfilment;
  /** Carrier and payout webhooks (api/hooks/lalamove, api/hooks/billplz): verified by the port, kept once. */
  readonly hooks: {
    lalamove(request: WebhookRequest): Promise<HookResult>;
    billplz(request: WebhookRequest): Promise<HookResult>;
  };
  /** Signing in: the Owner, Staff on enrolled devices, the locks (ticket real-shop/02). */
  readonly auth: Auth;
  /**
   * Setup and imports (ticket real-shop/09): upload-only links, the imports with Undo, the setup check and
   * sheets, the Supplier chat backfill. Owner only.
   */
  setup(): OwnerSetup;
  /**
   * The shop's connected POS (design 36–43; Loyverse by the Owner's key). The same calls serve the phone and
   * the computer. Needs POS_KEY_SECRET on the server; the sale notification needs STOCKVIA_SHOP_URL (https).
   */
  pos(): OwnerPos;
  /** Less waste (ticket real-shop/20, design 48–51): near-date batches, clearance, sets, donation, the card and ESG export. Owner only. */
  waste(): OwnerWaste;
  /** Staff's tasks from it (design 52): dates and names only, no amounts or prices. */
  staffWaste(name: string): StaffWaste;
  /** "New set found" and the pairs in Sales intelligence (ticket real-shop/10). Owner only. */
  sets(): OwnerSets;
  /** Festival calendar and Festival Kits (ticket real-shop/15). Owner only. */
  kits(): OwnerKits;
  /** The month's buy plan from the saved monthly forecast (result/demand-forecast/README.md §9). Owner only. */
  monthlyPlan(): OwnerMonthlyPlan;
  /** Festivals ILMU tracks from the holiday list (festival-tracker, user 2026-12-07). Owner only. */
  festivals(): ShopFestivals;
  /** The customer page's Festival Kits (no session; as the customer role). */
  readonly kitFront: { kits(): Promise<ShopKit[]>; kit(id: number): Promise<ShopKit | null> };
  /** The POS computer's upload-only page (no session: the link's token is the key). */
  readonly upload: UploadPage;
  /**
   * Whether the shop still shows the sample shop (ticket real-shop/18): every screen then carries the
   * "Starter data" label until the Owner switches to the shop's own data. Says nothing else.
   */
  hasSampleData(): Promise<boolean>;
  /** The sample shop's names (products, Suppliers, items), each with its SMP- prefix; none once the shop has switched to its own data. */
  sampleNames(): Promise<string[]>;
  /**
   * The night run, the morning push and the morning line on the home page (ticket real-shop/13): the same
   * numbers as the Buy page. Run as the Owner's desk (the cron routes check their secret first).
   */
  morning(): Morning;
  /**
   * Phone alerts (Web Push): a signed-in person turns them on or off for their device (Staff only on a phone
   * enrolled for them), a test alert, and ticket 11's new-order alert to the Owner and enrolled Staff phones.
   */
  readonly alerts: ShopAlerts;
  /**
   * The customer shop (ticket real-shop/11): the public shop page and its orders (`front`, no session), Staff's
   * "Online" tab, the Owner's settings and evening list, and the night clean-up of holds and customer data.
   */
  readonly online: OnlineShop;
  /** Resolves when the shop's database answers (the uptime monitor's check, api/heartbeat); throws otherwise. */
  alive(): Promise<void>;
  close(): Promise<void>;
}

/** Who is turning alerts on: the session's person and this browser's device (app/session.ts resolved both). */
export interface AlertsActor {
  userId: number;
  deviceId: number;
}

export interface ShopAlerts {
  /** The VAPID public key the browser subscribes with; null when the server has no keys (alerts cannot be turned on). */
  readonly publicKey: string | null;
  subscribe(actor: AlertsActor, subscription: unknown, locale: AlertLocale): Promise<void>;
  unsubscribe(actor: AlertsActor): Promise<void>;
  isOn(actor: AlertsActor): Promise<boolean>;
  /** "Send a test alert" to this device only (the team checks it on setup day). */
  test(actor: AlertsActor): Promise<Delivery>;
  /** A new customer order (ticket 11): "New pickup order SV-1041 · 2 items", no name, phone or address. */
  newOrder(input: { kind: OrderKind; orderNumber: string; items: number }): Promise<Delivery>;
}

/**
 * The shop page's address for links the Owner shares: the site's origin + /shop, whether STOCKVIA_SHOP_URL names
 * the site or a page on it (it once gave /shop/shop). Relative when it is unset or not a URL.
 */
export function shopPageLink(env: Env): string {
  try {
    return `${new URL(env.STOCKVIA_SHOP_URL?.trim() || "").origin}/shop`;
  } catch {
    return "/shop";
  }
}

/**
 * STOCKVIA_SAMPLE_ORDERS=1 (set only on the judges' copy): the sample shop takes pickup and door orders, so the
 * judges can follow an order from the shop page to Staff setting it aside (review r2 I-2). 1, true or yes.
 */
export function sampleOrdersOn(env: Env): boolean {
  return ["1", "true", "yes"].includes(env.STOCKVIA_SAMPLE_ORDERS?.trim().toLowerCase() ?? "");
}

/** Where local shop data lives when no `DATABASE_URL` is set. */
export const DEFAULT_SHOP_DATA_DIR = ".data/shop";

/**
 * The shop's database from the environment. Postgres (`DATABASE_URL`): `migrate` only from the deploy
 * step (`npm run migrate`), never when a function starts; one connection per instance. Local PGlite on
 * disk migrates itself (one process, no pooler).
 */
export async function openShopDb(env: Env, options: { migrate?: boolean } = {}): Promise<Db> {
  const url = env.DATABASE_URL?.trim();
  if (url) return openPostgres({ url, migrate: options.migrate ?? false, maxConnections: 1 });
  // On Vercel a function's disk is temporary and its own: a PGlite there would lose the shop's data (review r1 of the build).
  if (env.VERCEL?.trim()) throw new Error("Shop mode cannot start on Vercel: DATABASE_URL is missing. Set it to the Supabase transaction pooler's connection string.");
  return openDb({ dataDir: env.STOCKVIA_DATA_DIR?.trim() || DEFAULT_SHOP_DATA_DIR });
}

/**
 * Where the shop's parcels and riders start (ticket 12): STOCKVIA_SHOP_ADDRESS, STOCKVIA_SHOP_POSTCODE (else the
 * last 5-digit number in the address), STOCKVIA_SHOP_LAT/LNG (Lalamove needs the pin), STOCKVIA_SHOP_PHONE.
 */
/**
 * The token in the sale notification's address. Loyverse signs nothing [unverified: no signature found], so the
 * address carries a token only the server can make (from POS_KEY_SECRET); a notification without it is refused.
 * Even with it, a notification is only a hint: its receipts are fetched again with the key.
 */
export function posHookToken(env: Env): string | null {
  const secret = env.POS_KEY_SECRET?.trim() ?? "";
  return secret.length >= 32 ? createHash("sha256").update(`stockvia-pos-hook:${secret}`).digest("base64url").slice(0, 32) : null;
}

/** Meta's webhook check for WhatsApp Business (ticket real-shop/19): the challenge to echo, or null. */
export const whatsappHookChallenge = (env: Env, params: URLSearchParams): string | null => whatsappChallenge(env, params);

/** Where Loyverse posts sale notifications: `<STOCKVIA_SHOP_URL origin>/api/hooks/loyverse?t=<token>`, https only; else none. */
export function posNotifyUrl(env: Env): string | null {
  const token = posHookToken(env);
  if (!token) return null;
  try {
    const url = new URL("/api/hooks/loyverse", env.STOCKVIA_SHOP_URL?.trim() || "");
    url.searchParams.set("t", token);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function shopOrigin(env: Env, name: string) {
  const address = env.STOCKVIA_SHOP_ADDRESS?.trim() || "";
  const postcode = env.STOCKVIA_SHOP_POSTCODE?.trim() || address.match(/\b[0-9]{5}\b/g)?.at(-1) || "";
  const number = (value: string | undefined) => (value?.trim() && Number.isFinite(Number(value)) ? Number(value) : null);
  return { name, address, postcode, lat: number(env.STOCKVIA_SHOP_LAT), lng: number(env.STOCKVIA_SHOP_LNG), phone: env.STOCKVIA_SHOP_PHONE?.trim() || null };
}

/** "2026-12-05" in Malaysia for `at`. */
const dayIn = (at: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: BAKERY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
/** "2026-12-05T21:03:00+08:00": Malaysia is UTC+8 all year. */
const clockIn = (at: Date) => `${new Date(at.getTime() + 8 * 3_600_000).toISOString().slice(0, 19)}+08:00`;

/**
 * Screen functions that first run `before` (load what the screens read) and after each call `after`
 * (save what they changed), also when the call failed: a failed POS import is still listed.
 */
function around<T extends object>(screens: T, before: () => Promise<void>, after: () => Promise<void>): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(screens)) {
    if (typeof value === "function") {
      out[key] = async (...args: unknown[]) => {
        await before();
        let result: unknown;
        try {
          result = await (value as (...a: unknown[]) => unknown)(...args);
        } catch (error) {
          await after().catch(() => undefined);
          throw error;
        }
        await after();
        return result;
      };
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      out[key] = around(value, before, after);
    } else {
      out[key] = value;
    }
  }
  return out as T;
}

/** Run `load` once, the first time anyone needs it. */
const once = (load: () => Promise<void>) => {
  let done: Promise<void> | null = null;
  return () => (done ??= load());
};

/**
 * `env`: the server's environment (DATABASE_URL, STOCKVIA_DATA_DIR, ILMU_API_KEY, STOCKVIA_SHOP_NAME).
 * `db`: a database already open (tests); `now`: the clock (tests); otherwise the real time.
 * `expectedDeliveries`: the Deliveries Staff receive today. None yet in the shop (the shop's own orders
 * arriving will list them, ticket real-shop/07); tests pass them.
 */
export async function openShopStore(
  options: {
    env?: Env; db?: Db; now?: () => Date; expectedDeliveries?: DemoDelivery[]; messaging?: SupplierMessaging; replyReader?: QuoteReader;
    /** Tests: the model reader (an ILMU reader on a fake fetch), combined with the code reader as ILMU is. */
    replyModel?: QuoteReader;
    /** Tests: who writes Stockvia's answers to a Supplier's questions; otherwise ILMU when its key is set, else nobody. */
    answerModel?: AnswerModel;
    /** Transport and payout ports (tests: the in-memory ones); otherwise from the environment (ADR-0012). */
    transport?: Transport; payout?: SupplierPayout; geocoder?: Geocoder;
    /** Tests: the holiday list and ILMU's festival picker; otherwise Google's calendar and ILMU from the environment. */
    festivalFeed?: HolidayFeed; festivalPicker?: FestivalPicker;
    /** Customer payment and courier quotes (ticket 12; tests: the in-memory ones), and HitPay's Connections state then. */
    payment?: CustomerPayment; carriers?: CarrierQuotes; hitpayState?: "connected" | "test" | "not-yet" | "incomplete";
    /** Billplz payouts are on (tests); otherwise when Billplz's keys are set. */
    payoutsOn?: boolean;
    /** The POS feed for a key (tests: the in-memory Loyverse); otherwise the real Loyverse adapter. */
    posFeed?: (key: string) => PosFeed;
    /** The push services (tests: the memory sender); otherwise Web Push with the VAPID keys, or the stand-in. */
    push?: PushSender;
  } = {},
): Promise<ShopStore> {
  const env = options.env ?? {};
  const clock = options.now ?? (() => new Date());
  const db = options.db ?? (await openShopDb(env));
  const name = env.STOCKVIA_SHOP_NAME?.trim() || "Stockvia";
  // Receiving: Staff photos go to ILMU when ILMU_API_KEY is set (the camera check, at most CAMERA_READS_PER_HOUR an
  // hour); without a key it stays by hand. The shop has no sample photos.
  const live = visionFromEnv(env, mockVision({}));
  const cameraAi = live.using === "ilmu";
  const vision = rememberingVision(routedVision(mockVision({}), cameraAi ? live.vision : null));
  // Telegram when its keys are set (ADR-0012), else the stand-in: every message prepared for WhatsApp.
  const ports = connectionsFromEnv(env);
  const messaging = options.messaging ?? ports.messaging;
  const billplz = ports.status.find((s) => s.service === "billplz")?.state;
  const number = (value: string | undefined) => (value?.trim() && Number.isFinite(Number(value)) ? Number(value) : null);
  /** Transport, booking-in and payment (ticket real-shop/07), as the Owner. */
  const fulfilment = (): Fulfilment => fulfilmentFor(db.as(OWNER), {
    transport: options.transport ?? ports.transport,
    payout: options.payout ?? ports.payout,
    geocoder: options.geocoder ?? ports.geocoder,
    payoutsOn: options.payoutsOn ?? (billplz === "connected" || billplz === "test"),
    bankKey: env.SUPPLIER_BANK_KEY?.trim() || null,
    shop: {
      name: env.STOCKVIA_SHOP_NAME?.trim() || "Stockvia",
      address: env.STOCKVIA_SHOP_ADDRESS?.trim() || null,
      phone: env.STOCKVIA_SHOP_PHONE?.trim() || null,
      lat: number(env.STOCKVIA_SHOP_LAT),
      lng: number(env.STOCKVIA_SHOP_LNG),
    },
    now: () => clockIn(clock()),
    today: () => dayIn(clock()),
  });
  /** What Staff receive today: the given list (tests), else the shop's own orders due by today and not signed for. */
  const expectedToday = async (today: string): Promise<DemoDelivery[]> =>
    options.expectedDeliveries ?? (await fulfilment().expectedBy(today)).map((o) => ({
      key: `order-${o.orderId}`, supplier: o.supplier, orderId: o.orderId, items: o.items, done: o.done,
      samples: { invoice: [], goods: [], labels: {} },
    }));
  const bakery = openBakery({ db, vision, name, retail: true, messaging });
  // `replyReader`: tests give a controlled reader; otherwise ILMU when its key is set, else the stand-in.
  const fromEnv = quoteReaderFromEnv(env, standInQuoteReader());
  const replies = options.replyReader ? { reader: options.replyReader, using: "sample" as const } : fromEnv;
  // Quote reader v2: ILMU (when its key is set) and the setup backfill's deterministic reader read every reply
  // through supplier_items and are combined; without ILMU the code reader reads alone (review round 1, gap 5).
  const loopReader = options.replyReader ? { reader: options.replyReader, using: "sample" as const }
    : options.replyModel ? { reader: chatQuoteReader(db.as(OWNER), options.replyModel), using: "ilmu" as const }
    : fromEnv.using === "ilmu" ? { reader: chatQuoteReader(db.as(OWNER), fromEnv.reader), using: "ilmu" as const }
    : { reader: chatQuoteReader(db.as(OWNER)), using: "code" as const };
  // Holding replies that do not say SST in or out is the spec's rule; a shop whose Suppliers' prices are all
  // SST-inclusive or exempt switches it off (STOCKVIA_SST_HOLD=off).
  // A Supplier's question is answered by ILMU from the shop's records (supplier-answer); without its key, by nobody.
  const answerModel = options.answerModel ?? answerModelFromEnv(env);
  const sstHold = env.STOCKVIA_SST_HOLD?.trim().toLowerCase() !== "off";
  const replyModel = replies.using === "ilmu" ? env.ILMU_TEXT_MODEL?.trim() || DEFAULT_QUOTE_MODEL : null;

  /** The shop's items and Suppliers by name, filled in place: screens hold on to these objects. */
  const namesInto = async (into: { units: Record<string, string>; ingredientIds: Record<string, number>; supplierIds: Record<string, number> }) => {
    const o = db.as(OWNER);
    const [items, suppliers] = await Promise.all([
      o.query<{ id: number; name: string; unit: string }>(`select id, name, unit from ingredients order by name`),
      o.query<{ id: number; name: string }>(`select id, name from suppliers order by name`),
    ]);
    for (const i of items) {
      into.units[i.name] = i.unit;
      into.ingredientIds[i.name] = Number(i.id);
    }
    for (const s of suppliers) into.supplierIds[s.name] = Number(s.id);
  };

  const negotiation = (): OwnerNegotiationLoop => {
    const at = () => clockIn(clock());
    return negotiationScreens(bakery, {
      db,
      now: at,
      today: () => dayIn(clock()),
      shop: name,
      reader: loopReader,
      sstHold,
      // Suppliers are on Telegram only (user 2026-12-07): Stockvia sends nothing on WhatsApp, Business keys or not.
      whatsappBusiness: false,
      // A bound Telegram chat counts only while the bot is connected (a test's own messaging port is) (review r1, N-4).
      telegram: Boolean(options.messaging) || ["connected", "test"].includes(ports.status.find((s) => s.service === "telegram")?.state ?? ""),
      language: async () => (await loadOwnerMemory(db)).memory.language,
      async buyList() {
        const buy = await store.owner().whatToBuy();
        const ids = new Map((await db.as(OWNER).query<{ id: number; name: string }>(`select id, name from ingredients`)).map((i) => [i.name, Number(i.id)]));
        // Each item is needed by its draft's delivery day: today + its Supplier's lead days (ticket 08).
        const lines = buy.orders.filter((o) => !o.contract).flatMap((o) => o.lines.map((l) => ({ ...l, neededBy: o.deliverOn })))
          .filter((l) => l.quantity > 0 && ids.has(l.ingredient))
          .map((l) => ({ ingredientId: ids.get(l.ingredient)!, quantity: l.quantity, neededBy: l.neededBy }));
        return { needBy: lines.map((l) => l.neededBy).sort().at(-1) ?? buy.deliverOn, lines };
      },
      fulfilment,
    });
  };

  /**
   * After every committed sales import (the wizard, the upload-only link; ticket real-shop/18): the night run
   * with the new sales (ticket 13: projected stock, quote requests drafted; decides and sends nothing). A
   * failure is logged as held and never undoes or fails the import.
   */
  const afterUpload = async () => {
    // Online orders rung up in the POS are linked to their receipts first (ticket real-shop/11: counted once).
    await store.online.matchPos().catch(async (error: unknown) => {
      await bakery.events(OWNER).record({
        kind: "held", by: "agent", at: clockIn(clock()),
        reason: `Online orders were not matched to the POS after the upload: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 500),
      }).catch(() => undefined);
    });
    await store.morning().night({ trigger: "upload" }).catch(async (error: unknown) => {
      await bakery.events(OWNER).record({
        kind: "held", by: "agent", at: clockIn(clock()),
        reason: `The run after the sales upload did not finish: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 500),
      }).catch(() => undefined);
    });
  };

  const sender = options.push ?? pushSenderFromEnv(env);
  const alerts = () => alertsFor(db.as(OWNER), sender);

  /** Less waste (ticket real-shop/20): a clearance set's partner comes from the basket pairs the sets screen mines (ticket 10). */
  const lessWaste = () => wasteFor(db, {
    now: () => clockIn(clock()),
    today: () => dayIn(clock()),
    shop: name,
    partners: async () => {
      try {
        const { mining } = await store.sets().page();
        return { weeks: mining.weeks, rules: mining.home.rules.map((r) => ({ from: r.from, to: r.to, both: r.both, score: r.score })) };
      } catch {
        return { weeks: 0, rules: [] };
      }
    },
  });

  const store: ShopStore = {
    get today() {
      return dayIn(clock());
    },

    owner() {
      const at = clock();
      const today = dayIn(at);
      const now = () => clockIn(clock());
      const names = { units: {} as Record<string, string>, ingredientIds: {} as Record<string, number>, supplierIds: {} as Record<string, number> };
      const costs = { packSizes: {} as Record<string, number>, products: [] as string[], productCost: {} as Record<string, number | null>, prices: new Map<string, number>() };
      // The screens hold this object; loading fills it in place.
      const memory = newOwnerMemory();
      // What Staff did (receiving progress, the shelf check), read only: the Owner never writes it.
      const deliveries = new Map<string, DeliveryMemory>();
      let shelfCheck: Awaited<ReturnType<typeof readStaffMemory>>["shelfCheck"];
      let save = async () => {};
      let expectedCount = 0;
      const ready = once(async () => {
        const [stored, read, staffDid, , expectedNow] = await Promise.all([loadOwnerMemory(db, memory), readCosts(db, true), readStaffMemory(db, today), namesInto(names), expectedToday(today)]);
        expectedCount = expectedNow.length;
        save = stored.save;
        for (const [key, m] of staffDid.deliveries) deliveries.set(key, m);
        shelfCheck = staffDid.shelfCheck;
        Object.assign(costs.packSizes, read.packSizes);
        Object.assign(costs.productCost, read.productCost);
        costs.products.push(...read.products);
        for (const [key, price] of read.prices) costs.prices.set(key, price);
      });
      const ingredientId = (n: string) => own(names.ingredientIds, n);

      const { actionableReturns, ...screens } = ownerScreens(bakery, {
        today,
        now,
        bakeryName: name,
        demo: false,
        units: names.units,
        packSizes: costs.packSizes,
        products: costs.products,
        productCost: costs.productCost,
        supplierPrice: (supplier, ingredient) => costs.prices.get(`${supplier}|${ingredient}`) ?? null,
        deliveries,
        get expectedDeliveries() {
          return expectedCount;
        },
        memory,
        ingredientId,
        bakeChanges: async () => shelfCheck?.changes ?? [],
        retailStockVersion: () => buyInputsVersion(db),
        reportCache: () => reportCache(db, bakery, today),
        leadTimeReorder: true,
      });
      const purchasing = purchasingScreens(bakery, {
        today,
        tomorrow: addDays(today, 1),
        now,
        shop: name,
        demo: false,
        memory,
        ingredientId,
        whatToBuy: screens.whatToBuy,
        reader: { reader: replies.reader, using: replies.using, model: replyModel },
        sampleReplies: [],
        sampleQuotes: [],
        leadTimeReorder: true,
        reads: purchasingReads(db),
      });
      const all = { ...screens, purchasing, workspace: workspaceFor(db, bakery, today, memory, actionableReturns) };
      // Supplier chats keep their own tables: they need none of the Owner's memory.
      return { ...around(all, ready, () => save()), suppliers: supplierScreens(bakery, now) };
    },

    staff(staffName) {
      const today = dayIn(clock());
      const now = () => clockIn(clock());
      const names = { units: {} as Record<string, string>, ingredientIds: {} as Record<string, number>, supplierIds: {} as Record<string, number> };
      // The screens hold these objects; loading fills them in place.
      const memory = newStaffMemory();
      const deliveries = new Map<string, DeliveryMemory>();
      // Filled in place on first use: the screens hold this list (the shop's own orders due today, ticket 07).
      const expected: DemoDelivery[] = [];
      let save = async () => {};
      const ready = once(async () => {
        expected.push(...(await expectedToday(today)));
        const [stored] = await Promise.all([loadStaffMemory(db, staffName, { today, deliveryKeys: expected.map((d) => d.key), memory, deliveries }), namesInto(names)]);
        save = stored.save;
      });
      const ingredientId = (n: string) => own(names.ingredientIds, n);
      const screens = staffScreens(bakery, { role: "staff", name: staffName }, {
        today,
        now,
        bakeryName: name,
        ingredientId,
        units: names.units,
        memory,
        // A retail shop has no bake plan; its shelf check list starts empty (the demo's is a fixture).
        shelf: [],
        receiving: {
          deliveries: expected,
          manual: !cameraAi,
          memory: deliveries,
          vision,
          cameraAi,
          today,
          now,
          supplierId: (n) => own(names.supplierIds, n),
          ingredientId,
          units: names.units,
        },
      });
      const wrapped = around(screens, ready, () => save());
      const close = wrapped.receiving.close;
      // Payment follows the signed receipt (ticket 07): Staff never see it, the store does it as the Owner.
      wrapped.receiving.close = async (key, methods) => {
        const view = await close(key, methods);
        await fulfilment().afterReceipts().catch(async (error: unknown) => {
          await bakery.events(OWNER).record({
            kind: "held", by: "agent", at: clockIn(clock()),
            reason: `Payment not prepared after receiving: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 500),
          }).catch(() => undefined);
        });
        return view;
      };
      return wrapped;
    },

    auth: bakery.auth,

    sets: () => setsScreens(bakery, db, { now: () => clockIn(clock()), today: () => dayIn(clock()) }),
    waste: () => lessWaste().owner,
    staffWaste: (staffName) => lessWaste().staff(staffName),

    monthlyPlan: () => monthlyPlanScreens(db, { today: () => dayIn(clock()) }),

    festivals: () => festivalScreens(db, { env, now: () => clock().toISOString(), feed: options.festivalFeed, picker: options.festivalPicker }),

    kits: () => kitsScreens(bakery, db, { now: () => clockIn(clock()), today: () => dayIn(clock()), env, shopLink: shopPageLink(env), refresh: () => store.online.front.catalogue() }),

    // The availability snapshot is refreshed by the shop page's catalogue read (ticket 11) before kits are read.
    kitFront: kitFront(db, { now: () => clockIn(clock()), refresh: () => store.online.front.catalogue() }),

    setup: () => setupScreens(bakery, db, {
      now: () => clockIn(clock()),
      today: () => dayIn(clock()),
      posFormat: async () => (await loadOwnerMemory(db)).memory.posFormat,
      async rememberPosFormat(format) {
        const stored = await loadOwnerMemory(db);
        stored.memory.posFormat = { columns: { ...format.columns }, dates: format.dates ?? "iso" } as OwnerPosFormat;
        await stored.save();
      },
      forgetSampleMemory: () => forgetSampleMemory(db),
      afterImport: afterUpload,
    }),

    pos: () => posScreens(bakery, db, {
      now: () => clockIn(clock()),
      feedFor: options.posFeed ?? ((key) => loyverseFeed(key, fetch)),
      secret: env.POS_KEY_SECRET?.trim() ?? "",
      notifyUrl: posNotifyUrl(env),
      switchFromSample: () => store.setup().switchToOwnData(),
      afterImport: afterUpload,
    }),

    hasSampleData: () => sampleDataFor(db.as(OWNER)).present(),
    sampleNames: () => sampleDataFor(db.as(OWNER)).names(),

    upload: uploadPage(bakery, db, { now: () => clockIn(clock()), posFormat: async () => (await loadOwnerMemory(db)).memory.posFormat, afterImport: afterUpload }),

    fulfilment: () => fulfilmentScreens(fulfilment),

    hooks: {
      lalamove: (request) => fulfilment().transportHook(request),
      billplz: (request) => fulfilment().payoutHook(request),
    },

    negotiation,
    /** Purchases the Owner builds by hand (user 2026-12-08): drafts, Send on Telegram, or record as already ordered. */
    manualPurchases: async (): Promise<ManualPurchases> => {
      const language = (await loadOwnerMemory(db)).memory.language;
      return manualPurchasesFor(db.as(OWNER), { chat: bakery.supplierChat(OWNER, () => clockIn(clock())), now: () => clockIn(clock()), today: () => dayIn(clock()), shop: name, language: () => language });
    },

    telegram: {
      async receive(request, options = {}) {
        const received = await bakery.supplierChat(OWNER, () => clockIn(clock())).receive(request);
        // A Supplier's reply: the agent reads it and acts. A failure here must not lose the message (it is
        // kept already): it is logged as held, and the Owner sees the reply in the conversation.
        // A batch (WhatsApp) may hold replies from several Suppliers: each one is read (review r1, I-5).
        const repliedBy = !received.ok ? [] : received.supplierIds ?? (received.outcome === "message" && received.supplierId !== null ? [received.supplierId] : []);
        for (const supplierId of repliedBy) {
          const failed = (what: string) => async (error: unknown) => {
            await bakery.events(OWNER).record({
              kind: "held", by: "agent", at: clockIn(clock()),
              reason: `${what}: ${error instanceof Error ? error.message : "unknown error"}`.slice(0, 500),
              subject: { supplierId },
            }).catch(() => undefined);
          };
          const work = async () => {
            await negotiation().replied(supplierId).catch(failed("Could not act on the reply"));
            // After the loop read it (prices are the loop's): a question is answered from the shop's records, unless
            // the loop already wrote back. Only Telegram: a WhatsApp reply the Owner pasted has no chat to answer in.
            if (!answerModel) return;
            const at = () => clockIn(clock());
            await supplierAnswersFor(db.as(OWNER), { chat: bakery.supplierChat(OWNER, at), model: answerModel, now: at, today: () => dayIn(clock()), shop: name })
              .answer(supplierId).catch(failed("Could not answer their message"));
          };
          await (options.defer ? options.defer(work) : work());
        }
        // A tap sends what waited for the Supplier's link (supplier-chat): an order message among it marks its order sent.
        if (received.ok && received.outcome === "bound") await negotiation().tapped();
        return received;
      },
      setWebhook: (url) => messaging.setWebhook(url),
    },

    morning: () => morningFor({
      db,
      now: () => clockIn(clock()),
      today: () => dayIn(clock()),
      whatToBuy: () => store.owner().whatToBuy(),
      negotiation,
      alerts,
    }),

    alerts: {
      publicKey: sender.configured ? env.VAPID_PUBLIC_KEY?.trim() || null : null,
      subscribe: (actor, subscription, locale) => alerts().subscribe({ userId: actor.userId, deviceId: actor.deviceId, subscription, locale, at: clockIn(clock()) }),
      unsubscribe: (actor) => alerts().unsubscribe({ deviceId: actor.deviceId }),
      isOn: (actor) => alerts().isOn({ deviceId: actor.deviceId }),
      test: (actor) => alerts().send({
        to: { deviceId: actor.deviceId },
        message: (l) => (l === "zh" ? { title: "Stockvia", body: "提醒已开启：每天早上会收到一行补货提醒。", url: "/" }
          : l === "ms" ? { title: "Stockvia", body: "Makluman dihidupkan: anda akan menerima satu baris setiap pagi.", url: "/" }
            : { title: "Stockvia", body: "Alerts are on: the morning line will arrive here each day.", url: "/" }),
        options: { ttlSeconds: 600, urgency: "high" },
        at: clockIn(clock()),
      }),
      newOrder: (input) => alerts().send({ to: "owner-and-staff", message: newOrderAlert(input), options: { ttlSeconds: 3600, urgency: "high" }, at: clockIn(clock()) }),
    },

    online: onlineShop(bakery, db, {
      now: () => clockIn(clock()),
      today: () => dayIn(clock()),
      // In shop mode COOKIE_SECRET is always set (app/mode.ts); local runs and tests get a fixed word.
      codeSecret: env.COOKIE_SECRET?.trim() || "stockvia-pickup-code",
      link: shopPageLink(env),
      newOrder: (input) => store.alerts.newOrder(input),
      customerAlert: (input) => customerAlertsFor(db.as(OWNER), sender).send({ orderNumber: input.orderNumber, message: customerOrderAlert(input), options: { ttlSeconds: 4 * 3600, urgency: "high" }, at: clockIn(clock()) }),
      // Online payment and delivery (ticket 12): HitPay, EasyParcel, Lalamove and the geocoder, or their stand-ins.
      ports: {
        payment: options.payment ?? ports.payment,
        carriers: options.carriers ?? ports.carriers,
        geocoder: options.geocoder ?? ports.geocoder,
        transport: options.transport ?? ports.transport,
      },
      shop: shopOrigin(env, name),
      currency: env.HITPAY_CURRENCY?.trim().toUpperCase() || "MYR",
      sandbox: ["1", "true", "yes"].includes(env.HITPAY_SANDBOX?.trim().toLowerCase() ?? ""),
      hitpay: options.hitpayState ?? ports.status.find((s) => s.service === "hitpay")!.state,
      sampleOrders: sampleOrdersOn(env),
    }),

    async alive() {
      await db.as(OWNER).query(`select 1`);
    },

    close: () => db.close(),
  };
  return store;
}
