/**
 * Screens: the data each screen of the app needs, per Actor. Routes and Server Actions call only
 * this package (dependency-cruiser enforces it), so every screen rule is tested here.
 *
 * The demo store is the sample bakery judges try: Roti Kita Bakery seed on an in-memory PGlite,
 * mock Vision answering the sample photos; the person's own camera photos go to the real model only
 * when `env` has ILMU_API_KEY (lib/vision-route.ts). `reset()` throws the data away and seeds again.
 *
 * Staff screen types carry no price fields, and Staff screens read and write through the Staff
 * Actor, so a price can reach a Staff screen neither by type nor by database (ADR-0003). Staff
 * screens never read as the Owner (tests/review-r5.test.ts checks lib/staff.ts and lib/receiving.ts).
 */
import { salesFor } from "../sales/index.js";
import { addDays, openBakery, type Bakery } from "../day/index.js";
import { openDb, OWNER, type Db } from "../db/index.js";
import { DEMO, DEMO_PHOTOS, demoPosCsvForToday, seedDemoBakery, type DemoBakeryIds } from "../demo-bakery/index.js";
import { visionFromEnv } from "../vision/ilmu.js";
import { mockVision } from "../vision/mock.js";
import { routedVision } from "./lib/vision-route.js";
import { DEFAULT_QUOTE_MODEL, quoteReaderFromEnv } from "../quote-reader/ilmu.js";
import { sampleQuoteReader } from "../quote-reader/mock.js";
import { purchasingScreens, type OwnerPurchasing } from "./lib/purchasing.js";
import { reportCache } from "./lib/report-cache.js";
import { buyInputsVersion, own, purchasingReads, readCosts, type Costs } from "./lib/store-core.js";
import { RETAIL_DELIVERIES, RETAIL_NAME, RETAIL_OTHER_REPLIES, RETAIL_QUOTE_SAMPLES, RETAIL_REPLY, RETAIL_REPLY_SAMPLES, RETAIL_SHELF, retailPosCsvForToday, seedRetailDemo } from "./lib/retail-demo.js";
import { DEMO_DELIVERIES } from "./lib/demo-deliveries.js";
import type { DeliveryMemory, ReceivingContext } from "./lib/receiving.js";
import { newOwnerMemory, ownerScreens, type OwnerMemory } from "./lib/owner.js";
import { newStaffMemory, staffScreens, type StaffMemory } from "./lib/staff.js";
import { rememberingVision, type VisionMemory } from "./lib/vision-memory.js";

import { workspaceFor, type Workspace } from "./lib/workspace.js";
export { bellAlerts } from "./lib/workspace.js";
import { supplierScreens, type OwnerSuppliers } from "./lib/suppliers.js";
export type { Alerts, CatalogRow, Reports } from "./lib/workspace.js";
export type {
  OwnerChatFile, OwnerChatMessage, OwnerConversation, OwnerKeptFile, OwnerSentMessage, OwnerSupplier, OwnerSupplierLink, OwnerSuppliers,
} from "./lib/suppliers.js";

export type Role = "staff" | "owner";

export { BAKE_CHANGE_REASONS, SHELF_CHANGE_REASONS, MAX_MESSAGE_LENGTH, POS_COLUMNS, RETURN_METHODS, RETURN_OUTCOMES, SUPPLIER_REPLIES, WASTE_REASONS, wasteReasonsFor } from "./lib/types.js";
/** How own camera photos reach the model in the demo (and the hourly limit on it). */
export { CAMERA_READS_PER_HOUR, routedVision } from "./lib/vision-route.js";
export type {
  BakeChangeReason,
  ExpectedDelivery,
  OwnerBuy,
  OwnerBuyLine,
  OwnerMessage,
  OwnerMessageKind,
  OwnerMessages,
  OwnerPlan,
  OwnerPlanItem,
  OwnerPosColumn,
  OwnerPosFormat,
  OwnerPosImport,
  OwnerReturnToSend,
  OwnerScreens,
  OwnerSellOut,
  OwnerSellOutRow,
  OwnerStaffChange,
  OwnerToday,
  OwnerTracking,
  ReturnMethod,
  ReturnOutcome,
  SamplePhoto,
  StaffBakePlan,
  StaffDelivery,
  StaffDeliveryLine,
  StaffHome,
  StaffReceiving,
  StaffScreens,
  SupplierReply,
  WasteInput,
} from "./lib/types.js";
import type { OwnerScreens, OwnerStaffChange, StaffScreens } from "./lib/types.js";
export type {
  NeedsYouCase,
  OwnerLimits,
  OwnerQuoteEntry,
  OwnerReadQuote,
  OwnerNeedsYouItem,
  OwnerNegotiation,
  OwnerNegotiationSupplier,
  OwnerPurchaseSummary,
  OwnerPurchasing,
  OwnerQuoteItem,
  OwnerQuoteOption,
  OwnerQuotes,
  OwnerReadReply,
  OwnerReader,
  OwnerReplyValues,
} from "./lib/purchasing.js";
/** Every line template festival stock explains an item with (ticket real-shop/16): the screens translate each one. */
export { PHRASES as FESTIVAL_PHRASES } from "../festival-stock/index.js";
export type { OwnerFestival, OwnerFestivalItem, OwnerFestivalStock, OwnerFirstQuote, OwnerOrderNote, OwnerSeason, OwnerShift } from "./lib/types.js";

export interface DemoStore {
  readonly today: string;
  staff(name: string): StaffScreens;
  owner(): OwnerScreens & { workspace: Workspace; purchasing: OwnerPurchasing; suppliers: OwnerSuppliers };
  /** Throw every change away and start again from the seed. Concurrent calls share one reset. */
  reset(): Promise<void>;
  /** When the current data was seeded (ms since epoch). */
  readonly seededAt: number;
  /** The hourly reset: reset when the data is older than `maxAgeMs` at `nowMs`. True if it did. */
  resetIfOlderThan(maxAgeMs: number, nowMs?: number): Promise<boolean>;
  /** Free the database (a sandbox nobody uses any more). The store must not be used afterwards. */
  close(): Promise<void>;
}

interface Seeded {
  db: Db;
  bakery: Bakery;
  ids: DemoBakeryIds;
  vision: VisionMemory;
  cameraAi: boolean;
  units: Record<string, string>;
  /** Owner-only prices and pack sizes for the evening screens (read once: the demo's prices never change). */
  costs: Costs;
  owner: OwnerMemory;
  staff: StaffMemory;
  /** Receiving progress the backend cannot hold yet; thrown away with the data on reset. */
  deliveries: Map<string, DeliveryMemory>;
}

/** Owner only: a confirmed day's changed products with Staff's reason (backend gap: bakePlan().get has no change_reason). */
async function bakeChanges(db: Db, date: string): Promise<OwnerStaffChange[]> {
  return db.as(OWNER).query<OwnerStaffChange>(
    `select p.name as product, b.planned_quantity as planned, b.actual_quantity as actual, b.change_reason as reason, b.confirmed_by as by
     from bake_plans b join products p on p.id = b.product_id
     where b.bake_date = $1 and b.confirmed_at is not null and b.actual_quantity is distinct from b.planned_quantity
     order by p.name`,
    [date],
  );
}

/**
 * The retail demo shop as a judge finds it in the evening (review 2026-12-04 r3, I1): today's sales are
 * already in, so Today → Replenishment → Buy → Quotes tells the whole story without importing first.
 * "Use the sample shop's export" stays harmless: its receipts are already in, so nothing changes.
 */
async function seedRetailShop(db: Db): Promise<DemoBakeryIds> {
  const ids = await seedRetailDemo(db);
  await salesFor(db.as(OWNER), { retail: true }).importPosCsv(retailPosCsvForToday());
  return ids;
}

/**
 * The seeded sample bakery, made once per process: seeding 8 weeks of sales takes seconds of CPU,
 * cloning the seeded database a fraction of that (frontend r6 I-2). Never queried itself, only cloned.
 */
const seededTemplates = new Map<boolean, Promise<{ db: Db; ids: DemoBakeryIds }>>();

function template(retail: boolean) {
  let pending = seededTemplates.get(retail);
  if (!pending) {
    pending = (async () => {
      const db = await openDb();
      try {
        return { db, ids: await (retail ? seedRetailShop : seedDemoBakery)(db) };
      } catch (error) {
        await db.close();
        throw error;
      }
    })().catch((error) => {
      seededTemplates.delete(retail);
      throw error;
    });
    seededTemplates.set(retail, pending);
  }
  return pending;
}

/**
 * The mock Vision's answers for the sample photos. The cream label is drawn (ui/receive/sample-photo)
 * with a two-digit year, "EXP 06/12/26", and "Text seen" repeats the label word for word (r6 nit 7).
 * Backend gap: demo-bakery's DEMO_PHOTOS says "EXP 06/12/2026"; the backend session owns that file.
 */
const SAMPLE_READINGS: typeof DEMO_PHOTOS = {
  ...DEMO_PHOTOS,
  "cream-label.jpg": { ...(DEMO_PHOTOS["cream-label.jpg"] as object), date_text_seen: "EXP 06/12/26" },
};

/** A fresh copy of the seeded sample bakery: a clone of the template, or seeded on its own. */
async function freshSample(retail: boolean): Promise<{ db: Db; ids: DemoBakeryIds }> {
  const t = await template(retail);
  if (t.db.clone) return { db: await t.db.clone(), ids: t.ids };
  const db = await openDb();
  return { db, ids: await (retail ? seedRetailShop : seedDemoBakery)(db) };
}

async function seeded(env: Record<string, string | undefined>, retail: boolean): Promise<Seeded> {
  const { db, ids } = await freshSample(retail);
  const samples = mockVision(retail ? {} : SAMPLE_READINGS);
  const live = visionFromEnv(retail ? {} : env, samples);
  const cameraAi = live.using === "ilmu";
  const vision = rememberingVision(routedVision(samples, cameraAi ? live.vision : null));
  const units = Object.fromEntries(
    (await db.as(OWNER).query<{ name: string; unit: string }>(`select name, unit from ingredients order by name`)).map((r) => [r.name, r.unit]),
  );
  const costs = await readCosts(db, retail);
  return { db, bakery: openBakery({ db, vision, name: retail ? RETAIL_NAME : DEMO.bakeryName, retail }), ids, vision, cameraAi, units, costs, owner: newOwnerMemory(), staff: newStaffMemory(), deliveries: new Map() };
}

/** `env`: where ILMU_API_KEY may be (the server's process.env); none means no model is ever called. */
export async function openDemoStore(options: { env?: Record<string, string | undefined>; retail?: boolean } = {}): Promise<DemoStore> {
  const env = options.env ?? {};
  const retail = options.retail ?? false;
  const name = retail ? RETAIL_NAME : DEMO.bakeryName;
  const expected = retail ? RETAIL_DELIVERIES : DEMO_DELIVERIES;
  let data = await seeded(env, retail);
  let seededAt = Date.now();
  const today = DEMO.today;
  // Supplier replies: ILMU when ILMU_API_KEY is set, else the sample reader that knows the demo's reply.
  const replies = quoteReaderFromEnv(env, sampleQuoteReader(RETAIL_REPLY_SAMPLES));
  const replyModel = replies.using === "ilmu" ? env.ILMU_TEXT_MODEL?.trim() || DEFAULT_QUOTE_MODEL : null;
  /** The demo bakery lives on its sample day; the clock is that day's morning. */
  const now = () => `${today}T07:30:00+08:00`;

  // One reset at a time (anyone may press Reset, and the hourly reset races with requests); the old
  // database is closed, or every reset would keep a whole PGlite instance in memory.
  let resetting: Promise<void> | null = null;
  const reset = () =>
    (resetting ??= (async () => {
      const old = data;
      data = await seeded(env, retail);
      seededAt = Date.now();
      await old.db.close();
    })().finally(() => {
      resetting = null;
    }));

  return {
    today,
    get seededAt() {
      return seededAt;
    },
    staff(staffName) {
      const { bakery, ids, vision, cameraAi, units, deliveries, staff } = data;
      const receiving: ReceivingContext = {
        deliveries: expected,
        manual: retail,
        memory: deliveries,
        vision,
        cameraAi,
        today,
        now,
        supplierId: (n) => own(ids.supplierId, n),
        ingredientId: (n) => own(ids.ingredientId, n),
        units,
      };
      return staffScreens(bakery, { role: "staff", name: staffName }, { today, now, bakeryName: name, shelf: retail ? RETAIL_SHELF : undefined, ingredientId: (n) => own(ids.ingredientId, n), units, receiving, memory: staff });
    },
    owner() {
      const { db, bakery, units, costs, deliveries, owner, ids } = data;
      const ingredientId = (n: string) => own(ids.ingredientId, n);
      const { actionableReturns, ...screens } = ownerScreens(bakery, {
        today,
        // The Owner's evening on the sample day: after closing, when the POS export is in.
        now: () => `${today}T21:00:00+08:00`,
        bakeryName: name,
        demo: true,
        units,
        packSizes: costs.packSizes,
        products: costs.products,
        productCost: costs.productCost,
        supplierPrice: (supplier, ingredient) => costs.prices.get(`${supplier}|${ingredient}`) ?? null,
        deliveries,
        expectedDeliveries: expected.length,
        samplePosCsv: retail ? retailPosCsvForToday : demoPosCsvForToday,
        memory: owner,
        ingredientId,
        bakeChanges: (date) => retail ? Promise.resolve(data.staff.shelfCheck?.changes ?? []) : bakeChanges(db, date),
        retailStockVersion: retail ? () => buyInputsVersion(db) : undefined,
        reportCache: retail ? () => reportCache(db, bakery, today) : undefined,
      });
      const purchasing = purchasingScreens(bakery, {
        today,
        tomorrow: addDays(today, 1),
        now: () => `${today}T21:00:00+08:00`,
        shop: name,
        // The demo's evening: the counter-offer goes out at 8:41 pm, the reply comes in at 9:20 pm.
        clock: { sent: `${today}T20:41:00+08:00`, reply: `${today}T21:20:00+08:00` },
        demo: true,
        memory: owner,
        ingredientId,
        whatToBuy: screens.whatToBuy,
        reader: { reader: replies.reader, using: replies.using, model: replyModel },
        sampleReplies: [RETAIL_REPLY, ...RETAIL_OTHER_REPLIES],
        sampleQuotes: [...RETAIL_QUOTE_SAMPLES],
        reads: purchasingReads(db),
      });
      // The demo has no bot: every Supplier message is prepared for WhatsApp, as before.
      const suppliers = supplierScreens(bakery, () => `${today}T21:00:00+08:00`);
      return { ...screens, purchasing, workspace: workspaceFor(db, bakery, today, owner, actionableReturns), suppliers };
    },
    reset,
    async close() {
      await resetting;
      await data.db.close();
    },
    async resetIfOlderThan(maxAgeMs, nowMs = Date.now()) {
      if (nowMs - seededAt <= maxAgeMs) return false;
      await reset();
      return true;
    },
  };
}
