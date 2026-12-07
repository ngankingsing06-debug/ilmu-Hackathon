import { openShopStore, type ShopStore } from "../packages/screens/shop";
import { demoStore } from "./demo-store";
import { appMode, checkShopSecrets } from "./mode";
import { sampleDisplay, withoutSamplePrefix, type SampleDisplay } from "./sample-display";

/**
 * The store every page and Server Action uses: the visitor's demo sandbox (STOCKVIA_MODE unset or
 * `demo`), or the real shop's one store (`shop`). Both give the same screens.
 */
export type AppStore = Pick<ShopStore, "owner" | "staff">;

const holder = globalThis as typeof globalThis & { stockviaShop?: Promise<ShopStore> };

/** Parts of the shop's store that carry no screen text (signing in, tokens, webhooks, bytes): never touched. */
const RAW_PARTS = ["auth", "telegram", "hooks", "upload", "alerts", "alive", "close", "hasSampleData", "sampleNames"] as const satisfies readonly (keyof ShopStore)[];
/** How long the sample names are kept before they are read again (they change when the shop switches to its own data). */
const NAMES_FOR_MS = 15_000;

/**
 * The sample names the screens show without SMP- (sample-display.ts), read from the database and kept a
 * while. The first read is waited for; later ones run beside the request, which uses the names it has.
 */
async function keptSampleNames(store: ShopStore): Promise<() => SampleDisplay> {
  let current = sampleDisplay(await store.sampleNames());
  let readAt = Date.now();
  let reading = false;
  return () => {
    if (!reading && Date.now() - readAt > NAMES_FOR_MS) {
      reading = true;
      store.sampleNames()
        .then((names) => void (current = sampleDisplay(names)))
        .catch(() => undefined)
        .finally(() => {
          readAt = Date.now();
          reading = false;
        });
    }
    return current;
  };
}

/**
 * The real shop's store, one per server process (one PGlite on disk locally, or one Postgres
 * connection per function instance). Never opened without both signing secrets. A failed open is
 * forgotten, so the next request tries again. Its screens show sample names without SMP-.
 */
function shopStore(): Promise<ShopStore> {
  return (holder.stockviaShop ??= (async () => {
    checkShopSecrets(process.env);
    const store = await openShopStore({ env: process.env });
    return withoutSamplePrefix(store, await keptSampleNames(store), RAW_PARTS);
  })().catch((error: unknown) => {
    holder.stockviaShop = undefined;
    throw error;
  }));
}

export async function appStore(): Promise<AppStore> {
  return appMode(process.env) === "shop" ? shopStore() : demoStore();
}

/** Signing in to the real shop (ticket real-shop/02). The demo has no accounts: refused there. */
export async function shopAuth(): Promise<ShopStore["auth"]> {
  if (appMode(process.env) !== "shop") throw new Error("Signing in is only in the real shop.");
  return (await shopStore()).auth;
}

/** One Telegram webhook request for the shop's bot (api/hooks/telegram). Only in the real shop. */
export async function shopTelegram(
  request: Parameters<ShopStore["telegram"]["receive"]>[0],
  options?: Parameters<ShopStore["telegram"]["receive"]>[1],
): ReturnType<ShopStore["telegram"]["receive"]> {
  if (appMode(process.env) !== "shop") throw new Error("The Telegram bot is only in the real shop.");
  return (await shopStore()).telegram.receive(request, options);
}

/**
 * The agent's negotiation loop (ticket real-shop/06): only in the real shop, where Suppliers are reached on
 * the shop's own channel. null in the demo, whose Quotes screens keep the prepared-message flow.
 */
export async function shopNegotiation(): Promise<ReturnType<ShopStore["negotiation"]> | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).negotiation();
}

/** The shop's connected POS (design 36–43: Loyverse by the Owner's key). Only in the real shop; null in the demo. */
export async function shopPos(): Promise<ReturnType<ShopStore["pos"]> | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).pos();
}

/**
 * Setup and imports (ticket real-shop/09): upload-only links, the imports with Undo, the setup check and
 * sheets, the Supplier chat backfill. Only in the real shop; null in the demo (its data is the sample).
 */
export async function shopSetup(): Promise<ReturnType<ShopStore["setup"]> | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).setup();
}

/** The month's buy plan from the saved monthly forecast. Only in the real shop; null in the demo (no forecast is saved there). */
export async function shopMonthlyPlan(): Promise<ReturnType<ShopStore["monthlyPlan"]> | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).monthlyPlan();
}

/**
 * "New set found" and the pairs in Sales intelligence (ticket real-shop/10). Only in the real shop; null in
 * the demo (its Sales intelligence keeps the basket table on its sample weeks).
 */
export async function shopSets(): Promise<ReturnType<ShopStore["sets"]> | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).sets();
}

/**
 * Whether the real shop still shows the sample shop (ticket real-shop/18): the bar on every screen then says
 * "Sample data". false in the demo (its own bar says so) and when the shop's store cannot open.
 */
export async function shopHasSampleData(): Promise<boolean> {
  if (appMode(process.env) !== "shop") return false;
  try {
    return await (await shopStore()).hasSampleData();
  } catch {
    return false;
  }
}

/** The POS computer's upload-only page (ticket real-shop/09). Only in the real shop. */
export async function shopUpload(): Promise<ShopStore["upload"]> {
  if (appMode(process.env) !== "shop") throw new Error("The upload-only link is only in the real shop.");
  return (await shopStore()).upload;
}

/**
 * An order after the Owner's Yes (ticket real-shop/07): transport, booking-in and payment. Only in the real
 * shop; null in the demo, whose Orders page keeps its own flow.
 */
export async function shopFulfilment(): Promise<ReturnType<ShopStore["fulfilment"]> | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).fulfilment();
}

/** A Lalamove or Billplz webhook (api/hooks/lalamove, api/hooks/billplz). Only in the real shop. */
export async function shopHook(service: keyof ShopStore["hooks"], request: Parameters<ShopStore["hooks"]["lalamove"]>[0]): ReturnType<ShopStore["hooks"]["lalamove"]> {
  if (appMode(process.env) !== "shop") throw new Error("Webhooks are only in the real shop.");
  return (await shopStore()).hooks[service](request);
}

/**
 * The night run, the morning push and the morning line (ticket real-shop/13). Only in the real shop; null in
 * the demo (no jobs run there).
 */
export async function shopMorning(): Promise<ReturnType<ShopStore["morning"]> | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).morning();
}

/** Phone alerts (Web Push): turning them on for a device, the test alert, ticket 11's new-order alert. Only in the real shop. */
export async function shopAlerts(): Promise<ShopStore["alerts"] | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).alerts;
}

/**
 * The customer shop (ticket real-shop/11): the public shop page (`front`), Staff's "Online" tab, the Owner's
 * settings and evening list. Only in the real shop; null in the demo.
 */
export async function shopOnline(): Promise<ShopStore["online"] | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).online;
}

/**
 * The uptime monitor's check (api/heartbeat) in the real shop: true while the shop's store opens and its
 * database answers. A missing secret or an unreachable database is false, so the monitor alerts the team.
 */
export async function shopAnswers(): Promise<boolean> {
  try {
    await (await shopStore()).alive();
    return true;
  } catch {
    return false;
  }
}

/** Close the shop's store (tests, or a server shutting down). */
export async function closeShopStore(): Promise<void> {
  const open = holder.stockviaShop;
  holder.stockviaShop = undefined;
  if (open) await (await open.catch(() => null))?.close();
}

/** Festival calendar and Festival Kits, the Owner's side (ticket real-shop/15). Only in the real shop; null in the demo. */
export async function shopKits(): Promise<ReturnType<ShopStore["kits"]> | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).kits();
}

/** Festival Kits on the customer page (ticket real-shop/15). Only in the real shop; null in the demo. */
export async function shopKitFront(): Promise<ShopStore["kitFront"] | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).kitFront;
}

/** Less waste, the Owner's side (ticket real-shop/20, design 48–51). Only in the real shop; null in the demo. */
export async function shopWaste(): Promise<ReturnType<ShopStore["waste"]> | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).waste();
}

/** Staff's tasks from Less waste (design 52): dates and names only. Only in the real shop; null in the demo. */
export async function shopStaffWaste(name: string): Promise<ReturnType<ShopStore["staffWaste"]> | null> {
  if (appMode(process.env) !== "shop") return null;
  return (await shopStore()).staffWaste(name);
}
