/**
 * ILMU's recipes (grilling-log Q60, Q61; design pic/ilmu-agent/): a whole job as a fixed run of real clicks.
 * ILMU only picks the recipe; the cursor moves to each marked button or field (`data-ilmu="…"`, or the rail's
 * `nav:<href>`) and clicks it, so the same thing runs as when the Owner taps it. A recipe stops where only the
 * Owner can act: their secret key, the import that removes the sample data, price limits, sending to Suppliers, and Yes.
 * `ilmu-recipes.test.ts` checks every mark here is on a page.
 */

export type RecipeName = "connect_data" | "order_tomorrow" | "review_quotes";

export type RecipeAct =
  /** The cursor clicks it. `to`: the page the click opens. `settle`: wait until the button is no longer busy. */
  | { do: "click"; mark: string; to?: string; settle?: boolean }
  /** The cursor rests on it; ILMU asks in the panel first and clicks only after the Owner says yes. */
  | { do: "ask"; mark: string; ask: "quotes" }
  /** The Owner does it. The cursor rests on it with `say`; the step ends when `until` is met (a field filled, a mark
   * appearing or going) or the Owner taps Continue. */
  | { do: "you"; mark: string; say: string; until?: { filled?: string; appears?: string; gone?: string }; missing?: string }
  /** Wait for a mark to appear (a preview after a check). */
  | { do: "wait"; mark: string; seconds: number; missing: string };

export interface RecipeStep {
  label: string;
  acts: RecipeAct[];
  /** Skipped when any of these marks is on the page already (the key was accepted before). */
  skipIf?: string[];
  /** Skipped unless one of these marks is on the page (price limits to approve). */
  onlyIf?: string[];
}

export interface Recipe {
  title: string;
  steps: RecipeStep[];
  /** Said when the last step is done. */
  done: string;
}

// The words, in one place so the locale guard finds them.
const RECIPE_WORDS = {
  connectTitle: "Connect the shop's data",
  openConnect: "Open Setup › Connect",
  openPos: "Open POS sales history",
  pasteKey: "Paste your Loyverse key",
  pasteKeySay: "Paste your Loyverse access key here. Only you have it, so I will not type it. I go on by myself once it is in.",
  checkKey: "Check the key and preview the sales",
  noPreview: "The preview did not come. Read the message on the page, fix it, then ask me again.",
  importIt: "Import, after you check it",
  importSay: "Check what comes in. If it is right, tick Remove the starter data and tap Import yourself. I go on once it is in.",
  openItems: "Open the items sheets",
  fillSheets: "Add your Suppliers and items",
  fillSheetsSay: "Fill in the Suppliers template and the items sheet, then upload them here. Tap Continue when you are done.",
  connectDone: "Your shop's sales are in. Supplier chats (step 3) are optional; I can open them when you ask.",
  orderTitle: "Order for tomorrow",
  openBuy: "Open What to buy",
  setLimits: "Approve the price limits",
  setLimitsSay: "Items without a price limit are not asked. A limit is the most you pay, so you set it: tap Approve limits for the suggested ones (last price + 10%), or Edit limits. I go on once they are set.",
  askQuotes: "Ask Suppliers for quotes, after you say yes",
  orderDone: "Quote requests sent. Replies come in over minutes or hours; say 'show the quotes' when you want to choose.",
  reviewTitle: "Choose from the quotes",
  openReview: "Open Review order",
  tapYes: "Tap Yes on the offers you want",
  tapYesSay: "Each offer has its own Yes. Nothing is ordered until you tap it. Tap Continue when you are done.",
  noOffers: "No offers to choose yet: the Suppliers have not replied.",
  reviewDone: "Done. Orders you said Yes to are under Orders › Purchases.",
} as const;
const w = RECIPE_WORDS;

const toConnect: RecipeAct[] = [
  { do: "click", mark: "nav:/owner/setup", to: "/owner/setup" },
  { do: "click", mark: "setup.connect", to: "/owner/setup/connect" },
];
const toBuy: RecipeAct[] = [
  { do: "click", mark: "nav:/owner/replenishment", to: "/owner/replenishment" },
  { do: "click", mark: "restock.next", to: "/owner/buy" },
];

export const RECIPES: Record<RecipeName, Recipe> = {
  connect_data: {
    title: w.connectTitle,
    done: w.connectDone,
    steps: [
      { label: w.openConnect, acts: toConnect },
      { label: w.openPos, acts: [{ do: "click", mark: "connect.pos", to: "/owner/setup/connect/pos" }] },
      { label: w.pasteKey, skipIf: ["pos.accepted", "pos.connected"], acts: [{ do: "you", mark: "pos.key", say: w.pasteKeySay, until: { filled: "pos.key" } }] },
      { label: w.checkKey, skipIf: ["pos.accepted", "pos.connected"], acts: [{ do: "click", mark: "pos.check" }, { do: "wait", mark: "pos.import", seconds: 45, missing: w.noPreview }] },
      { label: w.importIt, skipIf: ["pos.connected"], acts: [{ do: "you", mark: "pos.import", say: w.importSay, until: { appears: "pos.connected" } }] },
      { label: w.openItems, acts: [...toConnect, { do: "click", mark: "connect.items", to: "/owner/setup/connect/items" }] },
      { label: w.fillSheets, acts: [{ do: "you", mark: "items.suppliers", say: w.fillSheetsSay }] },
    ],
  },
  order_tomorrow: {
    title: w.orderTitle,
    done: w.orderDone,
    steps: [
      { label: w.openBuy, acts: toBuy },
      { label: w.setLimits, onlyIf: ["buy.limits"], acts: [{ do: "you", mark: "buy.approve-limits", say: w.setLimitsSay, until: { gone: "buy.limits" } }] },
      { label: w.askQuotes, acts: [{ do: "ask", mark: "buy.get-quotes", ask: "quotes" }] },
    ],
  },
  review_quotes: {
    title: w.reviewTitle,
    done: w.reviewDone,
    steps: [
      { label: w.openReview, acts: [...toBuy, { do: "click", mark: "buy.next", to: "/owner/ready" }] },
      { label: w.tapYes, acts: [{ do: "you", mark: "ready.yes", say: w.tapYesSay, missing: w.noOffers }] },
    ],
  },
};

/** Every mark the recipes use (for the guard test). */
export function recipeMarks(): string[] {
  const marks = Object.values(RECIPES).flatMap((r) => r.steps.flatMap((s) => [...(s.skipIf ?? []), ...(s.onlyIf ?? []), ...s.acts.flatMap((a) =>
    a.do === "you" ? [a.mark, a.until?.filled, a.until?.appears, a.until?.gone] : [a.mark])]));
  return [...new Set(marks.filter((m): m is string => Boolean(m)))];
}
