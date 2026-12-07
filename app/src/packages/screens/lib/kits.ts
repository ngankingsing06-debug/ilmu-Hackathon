/**
 * Festival Kits in the store (ticket real-shop/15): the festival calendar with the Owner's confirmations and the
 * 8-week alert, the 3 kits suggested for the chosen festival (recipes from the search port, or the team library
 * when no search key is set), the Owner's customising (batch, swap, remove, confirm a proposed match), publishing
 * and taking off, and the customer page's kits. Code does every number; the model only reads recipe pages.
 */
import { OWNER, type Db } from "../../db/index.js";
import type { Bakery } from "../../day/index.js";
import { festivalAlerts, upcomingFestivals, type FestivalAlert, type FestivalDay, type FestivalKey } from "../../festival-kits/calendar.js";
import { kitFrontFor, type ShopKit } from "../../festival-kits/front.js";
import { festivalKitsFor, kitAvailability, kitPrice, planKit, recommendKits, type KitPlan, type PublishedKit, type ShopItem } from "../../festival-kits/index.js";
import type { Recipe } from "../../festival-kits/recipes.js";
import { findFestivalRecipes, recipeReaderFromEnv, recipeSearchFromEnv, type FoundRecipes } from "../../festival-kits/search.js";

export type { FestivalAlert, FestivalDay, KitPlan, PublishedKit, Recipe, ShopKit };

/** The Owner's choices for one kit, as the page's form carries them. */
export interface KitDraft {
  recipe: string;
  batch?: number;
  /** ingredient → product id */
  swaps?: Record<string, number>;
  removed?: string[];
  confirmed?: string[];
}

export interface KitSuggestion {
  recipe: Recipe;
  plan: KitPlan;
  /** At the Owner's limit. */
  price: { total: number; price: number; saving: number };
  availability: { offered: boolean; short: { productId: number; name: string }[] };
  /** Model proposals for names code could not match (web recipes only). */
  proposals: Record<string, number>;
}

export interface OwnerKitsPage {
  today: string;
  /** Upcoming festivals (this year and next), soonest first, with days left. */
  festivals: (FestivalDay & { id: string; daysLeft: number; alert: boolean; live: number })[];
  /** The festival shown; null when no festival is coming that has recipes. */
  festival: (FestivalDay & { id: string; daysLeft: number }) | null;
  search: { using: "web" | "library"; note: string };
  suggestions: KitSuggestion[];
  /** The kit being customised (?recipe=…). */
  draft: KitSuggestion | null;
  cap: number;
  /** Every product the shop sells, for a swap to another product. */
  catalogue: ShopItem[];
  live: (PublishedKit & { offeredNow: boolean })[];
}

export interface OwnerKits {
  page(input?: { festival?: string; draft?: KitDraft }): Promise<OwnerKitsPage>;
  publish(input: { festival: string; draft: KitDraft; discountPercent: number; posKey: string | null; expectedKits: number }): Promise<PublishedKit>;
  unpublish(id: number): Promise<void>;
  confirmDate(input: { festival: "raya" | "haji" | "deepavali"; year: number; day1: string }): Promise<void>;
  /** The Today card: festivals inside the 8 weeks, with how many kits are live for each. */
  alerts(): Promise<(FestivalAlert & { id: string; live: number })[]>;
  /** One live kit (shelf card). */
  kit(id: number): Promise<PublishedKit | null>;
  /** The kit's page on the customer shop. */
  link(id: number): string;
  /** "Share this kit": one ready message for the Owner's own WhatsApp (Stockvia sends nothing). */
  share(kit: PublishedKit, locale: "en" | "zh" | "ms"): { text: string; whatsapp: string };
}

const FESTIVAL_WORDS: Record<FestivalKey, Record<"en" | "zh" | "ms", string>> = {
  cny: { en: "Chinese New Year", zh: "农历新年", ms: "Tahun Baru Cina" },
  raya: { en: "Hari Raya", zh: "开斋节", ms: "Hari Raya" },
  haji: { en: "Hari Raya Haji", zh: "哈芝节", ms: "Hari Raya Haji" },
  "mid-autumn": { en: "Mid-Autumn", zh: "中秋节", ms: "Pesta Kuih Bulan" },
  deepavali: { en: "Deepavali", zh: "屠妖节", ms: "Deepavali" },
  christmas: { en: "Christmas", zh: "圣诞节", ms: "Krismas" },
};

const MONEY = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The kit's share message: festival, batch, price, saving and the kit's link. Names no customer, sends nothing. */
export function kitShareText(kit: Pick<PublishedKit, "festival" | "title" | "batch" | "batchUnit" | "price" | "saving">, link: string, locale: "en" | "zh" | "ms"): string {
  const rm = (n: number) => `RM ${MONEY.format(n)}`;
  const festival = FESTIVAL_WORDS[kit.festival][locale];
  const save = kit.saving > 0;
  if (locale === "zh") return `${festival}快到了：${kit.title}材料包，可做 ${kit.batch}${kit.batchUnit === "cakes" ? " 个蛋糕" : " 个"}，${rm(kit.price)}${save ? `（省 ${rm(kit.saving)}）` : ""}。已经有的材料可以不选，价格跟着变：
${link}`;
  if (locale === "ms") return `${festival} semakin dekat: kit ${kit.title} untuk ${kit.batch} ${kit.batchUnit === "cakes" ? "biji kek" : "biji"}, ${rm(kit.price)}${save ? ` (jimat ${rm(kit.saving)})` : ""}. Nyahtanda bahan yang anda sudah ada, harga ikut berubah:
${link}`;
  return `${festival} is coming: our ${kit.title} kit for ${kit.batch} ${kit.batchUnit}, ${rm(kit.price)}${save ? ` (save ${rm(kit.saving)})` : ""}. Untick what you already have and the price follows:
${link}`;
}

const idOf = (f: { festival: FestivalKey; year: number }) => `${f.festival}-${f.year}`;
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Web recipes are read once per festival per process for 6 hours (each page costs a search and a model call). */
const found = new Map<string, { at: number; value: FoundRecipes }>();

export function kitsScreens(bakery: Bakery, db: Db, options: { now: () => string; today: () => string; env: Record<string, string | undefined>; fetch?: typeof fetch; shopLink: string; refresh?: () => Promise<unknown> }): OwnerKits {
  const store = festivalKitsFor(db.as(OWNER));
  const log = bakery.events(OWNER);

  async function recipesFor(festival: FestivalKey, catalogue: ShopItem[]): Promise<FoundRecipes> {
    const search = recipeSearchFromEnv(options.env, { fetch: options.fetch });
    const key = `${search.service}:${festival}`;
    const hit = found.get(key);
    if (hit && Date.now() - hit.at < 6 * 3_600_000) return hit.value;
    const value = await findFestivalRecipes({ festival, search, reader: recipeReaderFromEnv(options.env, { fetch: options.fetch }), products: catalogue.map((p) => p.name), fetch: options.fetch });
    if (value.using === "web") found.set(key, { at: Date.now(), value });
    return value;
  }

  async function festivalsNow() {
    // The availability snapshot (ticket 11) is brought up to date before any kit is checked against it.
    await options.refresh?.();
    const today = options.today();
    const confirmations = await store.confirmations();
    const live = await store.live();
    const alerts = new Set(festivalAlerts(today, confirmations).map(idOf));
    const festivals = upcomingFestivals(today, confirmations).map((f) => ({
      ...f, id: idOf(f), daysLeft: days(today, f.day1), alert: alerts.has(idOf(f)),
      live: live.filter((k) => k.festival === f.festival && k.festivalDay === f.day1).length,
    }));
    return { today, festivals, live, confirmations };
  }

  async function suggest(festival: FestivalKey, catalogue: ShopItem[], cap: number) {
    const recipes = await recipesFor(festival, catalogue);
    const availability = await store.availability(options.now());
    const byName = new Map(catalogue.map((p) => [p.name, p.id]));
    const proposalsOf = (recipe: Recipe) => Object.fromEntries(Object.entries(recipes.proposals[recipe.key] ?? {}).flatMap(([k, name]) => (byName.has(name) ? [[k, byName.get(name)!]] : [])));
    const shape = (recipe: Recipe, plan: KitPlan): KitSuggestion => ({
      recipe, plan,
      price: plan.lines.length ? kitPrice({ lines: plan.lines.map((l) => ({ productId: l.product.id, packs: l.packs, unitPrice: l.product.price })), discountPercent: cap }) : { total: 0, price: 0, saving: 0 },
      availability: kitAvailability(plan.lines, availability),
      proposals: proposalsOf(recipe),
    });
    const suggestions = recommendKits(recipes.recipes, festival, { catalogue }).map((k) => shape(k.recipe, planKit(k.recipe, { batch: k.recipe.batch.size, catalogue, proposals: proposalsOf(k.recipe) })));
    const customise = (draft: KitDraft): KitSuggestion => {
      const recipe = recipes.recipes.find((r) => r.key === draft.recipe);
      if (!recipe) throw new Error("That recipe is not offered for this festival now");
      const plan = planKit(recipe, { batch: draft.batch ?? recipe.batch.size, catalogue, swaps: draft.swaps, removed: draft.removed, proposals: proposalsOf(recipe), confirmed: draft.confirmed });
      return shape(recipe, plan);
    };
    return { recipes, suggestions, customise };
  }

  const pick = (festivals: Awaited<ReturnType<typeof festivalsNow>>["festivals"], id?: string) =>
    festivals.find((f) => f.id === id) ?? festivals.find((f) => f.alert && f.festival !== "haji") ?? festivals.find((f) => f.festival !== "haji") ?? null;

  return {
    async page(input = {}) {
      const { today, festivals, live } = await festivalsNow();
      const [cap, catalogue] = await Promise.all([store.cap(), store.catalogue()]);
      const festival = pick(festivals, input.festival);
      const availability = await store.availability(options.now());
      const liveNow = live.map((k) => ({ ...k, offeredNow: kitAvailability(k.items.map((i) => ({ product: { id: i.productId, name: i.name }, packs: i.packs })), availability).offered }));
      if (!festival) return { today, festivals, festival: null, search: { using: "library", note: "" }, suggestions: [], draft: null, cap, catalogue, live: liveNow };
      const { recipes, suggestions, customise } = await suggest(festival.festival, catalogue, cap);
      const draft = input.draft?.recipe ? customise(input.draft) : null;
      return { today, festivals, festival, search: { using: recipes.using, note: recipes.note }, suggestions, draft, cap, catalogue, live: liveNow };
    },

    async publish(input) {
      const { festivals } = await festivalsNow();
      const festival = festivals.find((f) => f.id === input.festival);
      if (!festival) throw new Error("That festival is not coming up");
      const [cap, catalogue] = await Promise.all([store.cap(), store.catalogue()]);
      const { customise } = await suggest(festival.festival, catalogue, cap);
      const draft = customise(input.draft);
      const kit = await store.publish({
        festival: festival.festival, festivalDay: festival.day1, plan: draft.plan, source: draft.recipe.source,
        discountPercent: input.discountPercent, posKey: input.posKey, expectedKits: input.expectedKits, at: options.now(),
      });
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Published the Festival Kit ${kit.title} (${kit.batch} ${kit.batchUnit}) for ${festival.name} at RM ${kit.price.toFixed(2)}` });
      return kit;
    },

    async unpublish(id) {
      await store.unpublish(id, options.now());
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: "Took a Festival Kit off the shop" });
    },

    async confirmDate(input) {
      await store.confirmDate({ ...input, at: options.now() });
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Confirmed ${input.festival} ${input.year}: ${input.day1}` });
    },

    async alerts() {
      const today = options.today();
      const confirmations = await store.confirmations();
      const live = await store.live();
      return festivalAlerts(today, confirmations).filter((a) => a.festival !== "haji").map((a) => ({ ...a, id: idOf(a), live: live.filter((k) => k.festival === a.festival && k.festivalDay === a.day1).length }));
    },

    async kit(id) {
      return (await store.live()).find((k) => k.id === id) ?? null;
    },

    link: (id) => `${options.shopLink}/kit/${id}`,

    share(kit, locale) {
      const text = kitShareText(kit, `${options.shopLink}/kit/${kit.id}`, locale);
      return { text, whatsapp: `https://wa.me/?text=${encodeURIComponent(text)}` };
    },
  };
}

/** The customer page's kits, with the availability snapshot refreshed first (`refresh`: the online shop's catalogue read). */
export function kitFront(db: Db, options: { now: () => string; refresh: () => Promise<unknown> }) {
  const front = kitFrontFor(db, { now: options.now });
  return {
    async kits(): Promise<ShopKit[]> {
      await options.refresh();
      return front.kits();
    },
    async kit(id: number): Promise<ShopKit | null> {
      await options.refresh();
      return front.kit(id);
    },
  };
}

