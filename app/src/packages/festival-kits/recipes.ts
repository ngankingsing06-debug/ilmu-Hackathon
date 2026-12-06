/**
 * Recipes for Festival Kits (ticket real-shop/15). A recipe here is only what a kit needs: a batch size, the
 * ingredient list with quantities, the tools and packaging, and where it came from. Never a method or any
 * copied recipe text; no halal or health claims (the shop's own product data says what it says).
 *
 * `STAND_IN_RECIPES` is the stand-in for the web search port (ADR-0012): a library the team wrote from general
 * baking knowledge, used when no search key is set. Quantities are ordinary home-bake proportions, not copied
 * from any page; the team should cross-check each against two public recipe pages before a real festival
 * (research note result/research/2026-12-05-datasets.md, section 6).
 */
import type { FestivalKey } from "./calendar.js";

/**
 * One line of a recipe.
 * - `food`: an amount per batch in g or ml (or pc for eggs and the like), scaled with the batch; matched to the
 *   shop's products by the size in their names.
 * - `count`: a tool (one per kit) or packaging (one per `perPieces` pieces); matched as whole items.
 * `match`: phrases a product's name must all contain (lower case); `avoid`: phrases it must not. A line with no
 * `match` is matched by its name's words. A line nothing in the shop matches is "you also need" (eggs, oil).
 */
export type RecipeLine =
  | { kind: "food"; name: string; amount: number; unit: "g" | "ml" | "pc"; match?: string[]; avoid?: string[] }
  | { kind: "count"; role: "tool" | "packaging"; name: string; perKit?: number; perPieces?: number; match?: string[]; avoid?: string[] };

export interface RecipeSource {
  kind: "team" | "web";
  /** The page the ingredient list was read from (web), shown as the link; null for the team library. */
  url: string | null;
  /** "Stockvia team library", or the site's name. */
  label: string;
}

export interface Recipe {
  key: string;
  title: string;
  festivals: FestivalKey[];
  /** The batch the amounts are for: pieces (cookies, tarts) or cakes. */
  batch: { size: number; unit: "pieces" | "cakes" };
  /** Batch sizes the Owner can pick from. */
  batchChoices: number[];
  lines: RecipeLine[];
  /** 1 easy, 2 takes an afternoon, 3 needs practice. */
  difficulty: 1 | 2 | 3;
  /** 0–1 when known (search rank); null when not (the team library). */
  popularity: number | null;
  source: RecipeSource;
}

const TEAM: RecipeSource = { kind: "team", url: null, label: "Stockvia team library" };
const jar = (perPieces: number): RecipeLine => ({ kind: "count", role: "packaging", name: "Cookie jar 1 L", perPieces, match: ["cookie jar 1 l"] });
const tool = (name: string, match: string[]): RecipeLine => ({ kind: "count", role: "tool", name, perKit: 1, match });

export const STAND_IN_RECIPES: Recipe[] = [
  {
    key: "pineapple-tarts", title: "Pineapple tarts", festivals: ["cny", "raya"],
    batch: { size: 50, unit: "pieces" }, batchChoices: [50, 100, 150, 200], difficulty: 2, popularity: null, source: TEAM,
    lines: [
      { kind: "food", name: "Plain flour", amount: 250, unit: "g", match: ["plain flour"] },
      { kind: "food", name: "Unsalted butter", amount: 170, unit: "g", match: ["unsalted butter"] },
      { kind: "food", name: "Icing sugar", amount: 25, unit: "g", match: ["icing sugar"] },
      { kind: "food", name: "Milk powder", amount: 15, unit: "g", match: ["milk powder"] },
      { kind: "food", name: "Corn flour", amount: 15, unit: "g", match: ["corn flour"] },
      { kind: "food", name: "Egg yolks", amount: 2, unit: "pc", match: ["egg"] },
      { kind: "food", name: "Pineapple jam", amount: 400, unit: "g", match: ["pineapple jam"] },
      tool("Pineapple tart mould", ["pineapple tart mould"]),
      jar(50),
    ],
  },
  {
    key: "kuih-bangkit", title: "Kuih bangkit", festivals: ["cny"],
    batch: { size: 80, unit: "pieces" }, batchChoices: [80, 160, 240], difficulty: 2, popularity: null, source: TEAM,
    lines: [
      { kind: "food", name: "Tapioca starch", amount: 500, unit: "g", match: ["tapioca starch"] },
      { kind: "food", name: "Coconut milk", amount: 200, unit: "ml", match: ["coconut milk"] },
      { kind: "food", name: "Icing sugar", amount: 120, unit: "g", match: ["icing sugar"] },
      { kind: "food", name: "Egg yolks", amount: 2, unit: "pc", match: ["egg"] },
      tool("Kuih bangkit mould", ["kuih bangkit mould"]),
      jar(60),
    ],
  },
  {
    key: "peanut-cookies", title: "Peanut cookies", festivals: ["cny"],
    batch: { size: 80, unit: "pieces" }, batchChoices: [80, 160, 240], difficulty: 1, popularity: null, source: TEAM,
    lines: [
      { kind: "food", name: "Roasted peanuts", amount: 300, unit: "g", match: ["roasted peanuts"] },
      { kind: "food", name: "Plain flour", amount: 250, unit: "g", match: ["plain flour"] },
      { kind: "food", name: "Icing sugar", amount: 120, unit: "g", match: ["icing sugar"] },
      { kind: "food", name: "Cooking oil", amount: 120, unit: "ml", match: ["cooking oil"] },
      { kind: "food", name: "Salt", amount: 3, unit: "g", match: ["fine salt"] },
      { kind: "food", name: "Egg yolk (to glaze)", amount: 1, unit: "pc", match: ["egg"] },
      jar(60),
    ],
  },
  {
    key: "almond-london", title: "Almond London", festivals: ["raya"],
    batch: { size: 80, unit: "pieces" }, batchChoices: [80, 160, 240], difficulty: 2, popularity: null, source: TEAM,
    lines: [
      { kind: "food", name: "Plain flour", amount: 250, unit: "g", match: ["plain flour"] },
      { kind: "food", name: "Unsalted butter", amount: 150, unit: "g", match: ["unsalted butter"] },
      { kind: "food", name: "Caster sugar", amount: 80, unit: "g", match: ["caster sugar"] },
      { kind: "food", name: "Ground almond", amount: 50, unit: "g", match: ["ground almond"] },
      { kind: "food", name: "Whole almonds", amount: 80, unit: "pc", match: ["whole almond"] },
      { kind: "food", name: "Egg", amount: 1, unit: "pc", match: ["egg"] },
      { kind: "food", name: "Dark compound chocolate", amount: 400, unit: "g", match: ["dark compound chocolate"] },
      { kind: "food", name: "Almond nibs", amount: 100, unit: "g", match: ["almond nibs"] },
      jar(60),
    ],
  },
  {
    key: "biskut-semperit", title: "Biskut semperit", festivals: ["raya"],
    batch: { size: 100, unit: "pieces" }, batchChoices: [100, 200, 300], difficulty: 2, popularity: null, source: TEAM,
    lines: [
      { kind: "food", name: "Unsalted butter", amount: 250, unit: "g", match: ["unsalted butter"] },
      { kind: "food", name: "Icing sugar", amount: 100, unit: "g", match: ["icing sugar"] },
      { kind: "food", name: "Custard powder", amount: 40, unit: "g", match: ["custard powder"] },
      { kind: "food", name: "Corn flour", amount: 120, unit: "g", match: ["corn flour"] },
      { kind: "food", name: "Plain flour", amount: 150, unit: "g", match: ["plain flour"] },
      { kind: "food", name: "Milk powder", amount: 30, unit: "g", match: ["milk powder"] },
      { kind: "food", name: "Egg yolk", amount: 1, unit: "pc", match: ["egg"] },
      tool("Cookie press", ["cookie press"]),
      jar(60),
    ],
  },
  {
    key: "baked-mooncake", title: "Baked mooncakes (lotus paste)", festivals: ["mid-autumn"],
    batch: { size: 12, unit: "pieces" }, batchChoices: [12, 24, 36], difficulty: 3, popularity: null, source: TEAM,
    lines: [
      { kind: "food", name: "Hong Kong flour", amount: 200, unit: "g", match: ["hong kong flour"] },
      { kind: "food", name: "Golden syrup", amount: 130, unit: "g", match: ["golden syrup"] },
      { kind: "food", name: "Alkaline (lye) water", amount: 4, unit: "ml", match: ["lye water"] },
      { kind: "food", name: "Peanut oil", amount: 50, unit: "ml", match: ["peanut oil"] },
      { kind: "food", name: "Lotus paste", amount: 900, unit: "g", match: ["lotus paste"] },
      { kind: "food", name: "Melon seeds", amount: 60, unit: "g", match: ["melon seeds"] },
      { kind: "food", name: "Salted egg yolks", amount: 12, unit: "pc", match: ["salted egg"] },
      tool("Mooncake mould 100 g", ["mooncake mould 100 g"]),
      { kind: "count", role: "packaging", name: "Mooncake box (4)", perPieces: 4, match: ["mooncake box"] },
    ],
  },
  {
    key: "murukku", title: "Murukku", festivals: ["deepavali"],
    batch: { size: 60, unit: "pieces" }, batchChoices: [60, 120, 180], difficulty: 2, popularity: null, source: TEAM,
    lines: [
      { kind: "food", name: "Rice flour", amount: 500, unit: "g", match: ["rice flour"], avoid: ["glutinous"] },
      { kind: "food", name: "Urad dal flour", amount: 100, unit: "g", match: ["urad"] },
      { kind: "food", name: "White sesame", amount: 15, unit: "g", match: ["white sesame"] },
      { kind: "food", name: "Cumin seeds", amount: 5, unit: "g", match: ["cumin"] },
      { kind: "food", name: "Ghee", amount: 40, unit: "g", match: ["ghee"] },
      { kind: "food", name: "Oil for frying", amount: 1000, unit: "ml", match: ["cooking oil"] },
      tool("Murukku press", ["murukku press"]),
    ],
  },
  {
    key: "chocolate-log-cake", title: "Chocolate log cake", festivals: ["christmas"],
    batch: { size: 1, unit: "cakes" }, batchChoices: [1, 2, 3], difficulty: 2, popularity: null, source: TEAM,
    lines: [
      { kind: "food", name: "Cake flour", amount: 70, unit: "g", match: ["cake flour"] },
      { kind: "food", name: "Cocoa powder", amount: 30, unit: "g", match: ["cocoa powder"] },
      { kind: "food", name: "Caster sugar", amount: 100, unit: "g", match: ["caster sugar"] },
      { kind: "food", name: "Eggs", amount: 4, unit: "pc", match: ["egg"] },
      { kind: "food", name: "Whipping cream", amount: 300, unit: "ml", match: ["whipping cream"], avoid: ["non-dairy"] },
      { kind: "food", name: "Dark compound chocolate", amount: 200, unit: "g", match: ["dark compound chocolate"] },
      tool("Log cake tin", ["log cake tin"]),
      tool("Baking paper", ["baking paper roll"]),
    ],
  },
];
