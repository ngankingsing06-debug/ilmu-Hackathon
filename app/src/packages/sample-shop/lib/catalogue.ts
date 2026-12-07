/**
 * The sample shop's Suppliers and catalogue. Every name starts "SMP-" and every brand is invented,
 * so sample rows can never pass for a real shop's or a real brand's, and can be removed by name.
 * Prices: retail RM per kg of a PriceCatcher-style anchor item × kg × a variant factor, or a stated
 * assumption for items no anchor covers (tools, packaging, chocolate). Costs = price × (1 − margin).
 */
import type { FestivalKey } from "../festivals.js";

export type SupplierCode = "FLOUR" | "DAIRY" | "CHOC" | "PACK" | "TOOLS" | "JAM";
export type ChatShape = "whatsapp-ios" | "whatsapp-android" | "telegram-json";

export interface Supplier {
  code: SupplierCode;
  name: string;
  kind: string;
  contact: string;
  /** Fictional number in the shape the app stores (no real line). */
  whatsapp: string;
  language: "ms" | "en" | "zh" | "zh+en";
  leadDays: number;
  /** Lead time in the weeks before a festival, when it differs. */
  festivalLeadDays: number | null;
  orderCycle: string;
  /** Minimum order in RM. */
  minimumOrder: number;
  freeDeliveryAbove: number;
  deliveryFee: number;
  chat: ChatShape;
}

export const SUPPLIERS: Supplier[] = [
  { code: "FLOUR", name: "SMP-Kilang Tepung Seri Jaya", kind: "flour, sugar and dry goods distributor", contact: "Encik Rahim SMP-Seri Jaya", whatsapp: "60100000101", language: "ms", leadDays: 2, festivalLeadDays: 4, orderCycle: "weekly, order by Monday", minimumOrder: 300, freeDeliveryAbove: 500, deliveryFee: 25, chat: "whatsapp-ios" },
  { code: "DAIRY", name: "SMP-Sejuk Dairy Supplies", kind: "cold-chain dairy and fats", contact: "Kevin SMP-Sejuk Dairy", whatsapp: "60100000102", language: "en", leadDays: 1, festivalLeadDays: null, orderCycle: "twice a week, Tuesday and Friday", minimumOrder: 0, freeDeliveryAbove: 800, deliveryFee: 30, chat: "whatsapp-android" },
  { code: "CHOC", name: "SMP-Kakao Prima Trading", kind: "chocolate, cocoa, decorations and essences importer", contact: "Priya SMP-Kakao Prima", whatsapp: "60100000103", language: "en", leadDays: 5, festivalLeadDays: 7, orderCycle: "every two weeks", minimumOrder: 500, freeDeliveryAbove: 1000, deliveryFee: 40, chat: "telegram-json" },
  { code: "PACK", name: "SMP-Kotak Ceria Packaging", kind: "boxes, boards and festive packaging", contact: "陈老板 SMP-Kotak Ceria", whatsapp: "60100000104", language: "zh", leadDays: 3, festivalLeadDays: 5, orderCycle: "weekly, order by Wednesday", minimumOrder: 200, freeDeliveryAbove: 300, deliveryFee: 20, chat: "whatsapp-ios" },
  { code: "TOOLS", name: "SMP-Alat Bakeri Global", kind: "tins, moulds and tools importer", contact: "Ah Seng SMP-Alat Bakeri", whatsapp: "60100000105", language: "zh+en", leadDays: 10, festivalLeadDays: 14, orderCycle: "monthly", minimumOrder: 400, freeDeliveryAbove: 600, deliveryFee: 35, chat: "whatsapp-android" },
  { code: "JAM", name: "SMP-Jem Nanas Mak Teh", kind: "local jam and paste maker", contact: "Kak Teh SMP-Jem Nanas", whatsapp: "60100000106", language: "ms", leadDays: 3, festivalLeadDays: 7, orderCycle: "weekly, order by Thursday", minimumOrder: 150, freeDeliveryAbove: 400, deliveryFee: 15, chat: "whatsapp-ios" },
];

/** Price anchors: retail RM per kg. Keys match PriceCatcher item names in pricecatcher.ts. */
export type AnchorKey = "flour" | "sugar" | "butter" | "margarine" | "condensed" | "evaporated" | "rice-flour" | "corn-flour";

/** Without PriceCatcher: assumed Klang Valley retail RM/kg, 2024-2026 (team's estimate, not checked). */
export const FALLBACK_ANCHORS: Record<AnchorKey, number> = {
  flour: 3.0,
  sugar: 2.85,
  butter: 52.0,
  margarine: 14.0,
  condensed: 7.6,
  evaporated: 7.5,
  "rice-flour": 5.0,
  "corn-flour": 9.0,
};

/** Named roles the planted patterns use (ground truth refers to SKUs by these). */
export type Role =
  | "tin8" | "board8" | "pipingBags" | "nozzleSet" | "tartMould" | "jamTub" | "lotusTub" | "cookieJar"
  | "butter" | "caster" | "rareA" | "rareB" | "fondant" | "smoother" | "shortening" | "improver"
  | "bundle" | "bundleMould" | "bundleTapioca" | "matcha" | "whiteCompound" | "roseEssence"
  | "cream" | "cakeFlour" | "ghee" | "melonSeeds" | "mooncakeMould" | "logTin" | "riceFlour";

export interface Sku {
  code: string;
  name: string;
  category: string;
  variant: string;
  brand: string;
  size: string;
  /** Tins, boards and boxes: 6, 8, 9 or 10 (inch). */
  sizeInch: number | null;
  /** Retail unit: "pcs", or "kg" for fillings weighed at the counter (decimal quantities). */
  unit: "pcs" | "kg";
  byWeight: boolean;
  /** Retail RM per unit at the start of the period. */
  price: number;
  /** Supplier cost RM per retail unit at the start of the period. */
  cost: number;
  supplier: SupplierCode;
  pack: { units: number; label: string };
  shelfLifeDays: number | null;
  chilled: boolean;
  /** Sold only in this festival's window (null: all year). */
  festivalOnly: FestivalKey | null;
  /** Chance a home baker's receipt has this item, before festival uplift. */
  p: number;
  /** Relative weight of this item among walk-in single-item receipts. */
  walkIn: number;
  /** May appear on trade receipts. */
  trade: boolean;
  priceSource: string;
  role: Role | null;
}

interface Def {
  category: string;
  variant: string;
  brand: string;
  size: string;
  kg?: number;
  inch?: number;
  anchor?: AnchorKey;
  factor?: number;
  price?: number;
  margin: number;
  supplier: SupplierCode;
  pack: [number, string];
  shelf: number | null;
  chilled?: boolean;
  festivalOnly?: FestivalKey;
  p: number;
  walkIn?: number;
  trade?: boolean;
  byWeight?: boolean;
  role?: Role;
}

const tenSen = (n: number) => Math.round(n * 10) / 10;

function defs(): Def[] {
  const d: Def[] = [];
  const add = (x: Def) => d.push(x);
  const FL = { supplier: "FLOUR" as const, margin: 0.22, trade: true };
  // Flour and starches
  for (const brand of ["Mawar", "Bintang Gandum"]) {
    add({ ...FL, category: "Flour", variant: "Cake flour", brand, size: "1 kg", kg: 1, anchor: "flour", factor: brand === "Mawar" ? 1.6 : 1.5, pack: [12, "carton 12 × 1 kg"], shelf: 270, p: 0.05, role: brand === "Mawar" ? "cakeFlour" : undefined });
    add({ ...FL, category: "Flour", variant: "Bread flour", brand, size: "1 kg", kg: 1, anchor: "flour", factor: brand === "Mawar" ? 1.55 : 1.45, pack: [12, "carton 12 × 1 kg"], shelf: 270, p: 0.04 });
    add({ ...FL, category: "Flour", variant: "Plain flour", brand, size: "1 kg", kg: 1, anchor: "flour", factor: brand === "Mawar" ? 1.1 : 1.0, pack: [12, "carton 12 × 1 kg"], shelf: 270, p: 0.05 });
  }
  add({ ...FL, category: "Flour", variant: "Plain flour", brand: "Bintang Gandum", size: "25 kg sack", kg: 25, anchor: "flour", factor: 0.85, pack: [1, "sack 25 kg"], shelf: 270, p: 0.003 });
  add({ ...FL, category: "Flour", variant: "Self-raising flour", brand: "Mawar", size: "1 kg", kg: 1, anchor: "flour", factor: 1.45, pack: [12, "carton 12 × 1 kg"], shelf: 270, p: 0.02 });
  add({ ...FL, category: "Flour", variant: "Hong Kong flour", brand: "Mawar", size: "1 kg", kg: 1, anchor: "flour", factor: 1.7, pack: [12, "carton 12 × 1 kg"], shelf: 270, p: 0.02 });
  add({ ...FL, category: "Flour", variant: "Wholemeal flour", brand: "Bintang Gandum", size: "1 kg", kg: 1, anchor: "flour", factor: 2.0, pack: [12, "carton 12 × 1 kg"], shelf: 180, p: 0.012 });
  add({ ...FL, category: "Flour", variant: "Pau flour premix", brand: "Mawar", size: "1 kg", kg: 1, anchor: "flour", factor: 2.3, pack: [12, "carton 12 × 1 kg"], shelf: 270, p: 0.015 });
  add({ ...FL, category: "Flour", variant: "Rice flour", brand: "Bintang Gandum", size: "500 g", kg: 0.5, anchor: "rice-flour", factor: 1.0, pack: [20, "carton 20 × 500 g"], shelf: 365, p: 0.02, role: "riceFlour" });
  add({ ...FL, category: "Flour", variant: "Glutinous rice flour", brand: "Bintang Gandum", size: "500 g", kg: 0.5, anchor: "rice-flour", factor: 1.2, pack: [20, "carton 20 × 500 g"], shelf: 365, p: 0.015 });
  add({ ...FL, category: "Flour", variant: "Tapioca starch", brand: "Bintang Gandum", size: "500 g", kg: 0.5, anchor: "corn-flour", factor: 0.5, pack: [20, "carton 20 × 500 g"], shelf: 365, p: 0.015 });
  add({ ...FL, category: "Flour", variant: "Tapioca starch", brand: "Bintang Gandum", size: "1 kg", kg: 1, anchor: "corn-flour", factor: 0.45, pack: [12, "carton 12 × 1 kg"], shelf: 365, p: 0.012, role: "bundleTapioca" });
  add({ ...FL, category: "Flour", variant: "Corn flour", brand: "Mawar", size: "400 g", kg: 0.4, anchor: "corn-flour", factor: 1.0, pack: [24, "carton 24 × 400 g"], shelf: 365, p: 0.02 });
  add({ ...FL, category: "Flour", variant: "Custard powder", brand: "Mawar", size: "300 g", price: 7.9, margin: 0.3, pack: [24, "carton 24 × 300 g"], shelf: 540, p: 0.01, supplier: "FLOUR", trade: false });

  // Sugars
  for (const brand of ["Manis Jaya", "Kristal"]) {
    add({ ...FL, category: "Sugar", variant: "Caster sugar", brand, size: "1 kg", kg: 1, anchor: "sugar", factor: brand === "Manis Jaya" ? 1.45 : 1.35, pack: [20, "bale 20 × 1 kg"], shelf: 720, p: brand === "Manis Jaya" ? 0.16 : 0.03, role: brand === "Manis Jaya" ? "caster" : undefined });
  }
  add({ ...FL, category: "Sugar", variant: "Icing sugar", brand: "Manis Jaya", size: "1 kg", kg: 1, anchor: "sugar", factor: 1.9, pack: [20, "bale 20 × 1 kg"], shelf: 720, p: 0.04 });
  add({ ...FL, category: "Sugar", variant: "Icing sugar", brand: "Manis Jaya", size: "500 g", kg: 0.5, anchor: "sugar", factor: 2.1, pack: [24, "carton 24 × 500 g"], shelf: 720, p: 0.03 });
  add({ ...FL, category: "Sugar", variant: "Brown sugar", brand: "Kristal", size: "1 kg", kg: 1, anchor: "sugar", factor: 1.7, pack: [20, "bale 20 × 1 kg"], shelf: 720, p: 0.03 });
  add({ ...FL, category: "Sugar", variant: "Fine granulated sugar", brand: "Kristal", size: "1 kg", kg: 1, anchor: "sugar", factor: 1.0, pack: [20, "bale 20 × 1 kg"], shelf: 720, p: 0.04 });
  add({ ...FL, category: "Sugar", variant: "Gula melaka block", brand: "Kampung Manis", size: "500 g", price: 8.9, margin: 0.3, pack: [20, "carton 20 × 500 g"], shelf: 365, p: 0.015 });
  add({ ...FL, category: "Sugar", variant: "Rock sugar", brand: "Kristal", size: "500 g", kg: 0.5, anchor: "sugar", factor: 2.6, pack: [24, "carton 24 × 500 g"], shelf: 720, p: 0.008 });
  add({ ...FL, category: "Sugar", variant: "Golden syrup", brand: "Manis Jaya", size: "500 g", price: 9.5, margin: 0.28, pack: [12, "carton 12 × 500 g"], shelf: 540, p: 0.01 });
  add({ ...FL, category: "Sugar", variant: "Glucose syrup", brand: "Manis Jaya", size: "1 kg", price: 11.9, margin: 0.28, pack: [12, "carton 12 × 1 kg"], shelf: 540, p: 0.006 });

  // Fats (cold chain)
  const DA = { supplier: "DAIRY" as const, margin: 0.21, trade: true };
  add({ ...DA, category: "Butter and fats", variant: "Unsalted butter", brand: "Lembu Emas", size: "250 g", kg: 0.25, anchor: "butter", factor: 1.0, pack: [40, "carton 40 × 250 g"], shelf: 60, chilled: true, p: 0.18, role: "butter" });
  add({ ...DA, category: "Butter and fats", variant: "Unsalted butter", brand: "Padang Hijau", size: "250 g", kg: 0.25, anchor: "butter", factor: 1.12, pack: [40, "carton 40 × 250 g"], shelf: 60, chilled: true, p: 0.04 });
  add({ ...DA, category: "Butter and fats", variant: "Salted butter", brand: "Lembu Emas", size: "250 g", kg: 0.25, anchor: "butter", factor: 1.0, pack: [40, "carton 40 × 250 g"], shelf: 60, chilled: true, p: 0.04 });
  add({ ...DA, category: "Butter and fats", variant: "Unsalted butter block", brand: "Lembu Emas", size: "1 kg", kg: 1, anchor: "butter", factor: 0.92, pack: [20, "carton 20 × 1 kg"], shelf: 60, chilled: true, p: 0.01 });
  add({ ...DA, category: "Butter and fats", variant: "Ghee", brand: "Sri Wangi", size: "400 g", price: 18.9, margin: 0.25, pack: [24, "carton 24 × 400 g"], shelf: 365, p: 0.025, role: "ghee" });
  add({ ...DA, category: "Butter and fats", variant: "Ghee", brand: "Sri Wangi", size: "800 g", price: 34.9, margin: 0.25, pack: [12, "carton 12 × 800 g"], shelf: 365, p: 0.012 });
  add({ ...DA, category: "Butter and fats", variant: "Margarine", brand: "Mentari", size: "1 kg", kg: 1, anchor: "margarine", factor: 1.0, pack: [12, "carton 12 × 1 kg"], shelf: 180, p: 0.04 });
  add({ ...DA, category: "Butter and fats", variant: "Margarine", brand: "Mentari", size: "500 g", kg: 0.5, anchor: "margarine", factor: 1.1, pack: [24, "carton 24 × 500 g"], shelf: 180, p: 0.03 });
  add({ ...DA, category: "Butter and fats", variant: "Shortening", brand: "Mentari", size: "1 kg", kg: 1, anchor: "margarine", factor: 0.95, pack: [12, "carton 12 × 1 kg"], shelf: 270, p: 0.015, role: "shortening" });
  add({ ...DA, category: "Butter and fats", variant: "Pastry margarine", brand: "Mentari", size: "1 kg", kg: 1, anchor: "margarine", factor: 1.3, pack: [12, "carton 12 × 1 kg"], shelf: 180, p: 0.01 });
  add({ ...DA, category: "Butter and fats", variant: "Butter blend", brand: "Padang Hijau", size: "1 kg", kg: 1, anchor: "butter", factor: 0.55, pack: [12, "carton 12 × 1 kg"], shelf: 120, chilled: true, p: 0.012 });

  // Dairy
  add({ ...DA, category: "Dairy and cream", variant: "Whipping cream", brand: "Susu Sejuk", size: "1 L", price: 24.9, margin: 0.2, pack: [12, "carton 12 × 1 L"], shelf: 90, chilled: true, p: 0.05, role: "cream" });
  add({ ...DA, category: "Dairy and cream", variant: "Cooking cream", brand: "Susu Sejuk", size: "1 L", price: 21.9, margin: 0.2, pack: [12, "carton 12 × 1 L"], shelf: 90, chilled: true, p: 0.02 });
  add({ ...DA, category: "Dairy and cream", variant: "Cream cheese", brand: "Susu Sejuk", size: "250 g", price: 12.9, margin: 0.2, pack: [24, "carton 24 × 250 g"], shelf: 120, chilled: true, p: 0.035 });
  add({ ...DA, category: "Dairy and cream", variant: "Cream cheese block", brand: "Susu Sejuk", size: "1 kg", price: 45.9, margin: 0.2, pack: [12, "carton 12 × 1 kg"], shelf: 120, chilled: true, p: 0.01 });
  add({ ...DA, category: "Dairy and cream", variant: "Mascarpone", brand: "Susu Sejuk", size: "250 g", price: 18.9, margin: 0.2, pack: [12, "carton 12 × 250 g"], shelf: 45, chilled: true, p: 0.008 });
  add({ ...DA, category: "Dairy and cream", variant: "Non-dairy whipping cream", brand: "Awan Putih", size: "1 kg", price: 16.9, margin: 0.22, pack: [12, "carton 12 × 1 kg"], shelf: 365, chilled: true, p: 0.02 });
  add({ ...DA, category: "Dairy and cream", variant: "Sweetened condensed milk", brand: "Awan Putih", size: "500 g", kg: 0.5, anchor: "condensed", factor: 1.0, pack: [48, "carton 48 × 500 g"], shelf: 365, p: 0.03 });
  add({ ...DA, category: "Dairy and cream", variant: "Evaporated milk", brand: "Awan Putih", size: "390 g", kg: 0.39, anchor: "evaporated", factor: 1.0, pack: [48, "carton 48 × 390 g"], shelf: 365, p: 0.02 });
  add({ ...DA, category: "Dairy and cream", variant: "Full cream milk powder", brand: "Awan Putih", size: "500 g", price: 19.9, margin: 0.22, pack: [24, "carton 24 × 500 g"], shelf: 540, p: 0.012 });
  add({ ...DA, category: "Dairy and cream", variant: "Coconut milk UHT", brand: "Kampung Manis", size: "1 L", price: 11.9, margin: 0.22, pack: [12, "carton 12 × 1 L"], shelf: 270, p: 0.015 });

  // Chocolate, cocoa, decorations
  const CH = { supplier: "CHOC" as const, margin: 0.25, trade: true };
  add({ ...CH, category: "Chocolate and cocoa", variant: "Cocoa powder", brand: "Kakao Mas", size: "500 g", price: 24.9, pack: [20, "carton 20 × 500 g"], shelf: 540, p: 0.03 });
  add({ ...CH, category: "Chocolate and cocoa", variant: "Cocoa powder", brand: "Kakao Mas", size: "1 kg", price: 45.9, pack: [12, "carton 12 × 1 kg"], shelf: 540, p: 0.015 });
  add({ ...CH, category: "Chocolate and cocoa", variant: "Dark compound chocolate", brand: "Kakao Mas", size: "1 kg", price: 32.9, pack: [10, "carton 10 × 1 kg"], shelf: 365, p: 0.03 });
  add({ ...CH, category: "Chocolate and cocoa", variant: "Milk compound chocolate", brand: "Kakao Mas", size: "1 kg", price: 33.9, pack: [10, "carton 10 × 1 kg"], shelf: 365, p: 0.015 });
  add({ ...CH, category: "Chocolate and cocoa", variant: "White compound chocolate", brand: "Kakao Mas", size: "1 kg", price: 34.9, pack: [10, "carton 10 × 1 kg"], shelf: 365, p: 0.015, role: "whiteCompound" });
  add({ ...CH, category: "Chocolate and cocoa", variant: "Dark couverture 55%", brand: "Kakao Mas", size: "500 g", price: 39.9, pack: [20, "carton 20 × 500 g"], shelf: 365, p: 0.01 });
  add({ ...CH, category: "Chocolate and cocoa", variant: "Chocolate chips", brand: "Kakao Mas", size: "200 g", price: 8.9, pack: [30, "carton 30 × 200 g"], shelf: 365, p: 0.03 });
  add({ ...CH, category: "Chocolate and cocoa", variant: "Chocolate chips", brand: "Kakao Mas", size: "1 kg", price: 36.9, pack: [10, "carton 10 × 1 kg"], shelf: 365, p: 0.01 });
  add({ ...CH, category: "Chocolate and cocoa", variant: "Chocolate rice", brand: "Kakao Mas", size: "200 g", price: 5.9, pack: [30, "carton 30 × 200 g"], shelf: 365, p: 0.012 });
  add({ ...CH, category: "Chocolate and cocoa", variant: "Rainbow sprinkles", brand: "Pelangi", size: "200 g", price: 6.9, pack: [30, "carton 30 × 200 g"], shelf: 540, p: 0.015 });
  add({ ...CH, category: "Chocolate and cocoa", variant: "Cocoa butter", brand: "Kakao Mas", size: "500 g", price: 49.9, pack: [10, "carton 10 × 500 g"], shelf: 540, p: 0.004 });
  add({ ...CH, category: "Chocolate and cocoa", variant: "Matcha powder", brand: "Daun Hijau", size: "100 g", price: 19.9, pack: [24, "carton 24 × 100 g"], shelf: 365, p: 0.01, role: "matcha", trade: false });
  add({ ...CH, category: "Decorating", variant: "Fondant white", brand: "Pelangi", size: "1 kg", price: 29.9, pack: [10, "carton 10 × 1 kg"], shelf: 365, p: 0, walkIn: 0, role: "fondant", trade: false });
  add({ ...CH, category: "Decorating", variant: "Edible gold leaf 10 sheets", brand: "Pelangi", size: "10 sheets", price: 59.9, pack: [10, "box 10 × 10 sheets"], shelf: 720, p: 0, walkIn: 0, role: "rareA", trade: false });

  // Fillings (local jam maker); some weighed at the counter
  const JM = { supplier: "JAM" as const, margin: 0.3, trade: true };
  add({ ...JM, category: "Fillings and pastes", variant: "Pineapple jam (weighed)", brand: "Mak Teh", size: "per kg", price: 18.0, pack: [5, "tub 5 kg"], shelf: 60, chilled: true, p: 0.012, byWeight: true });
  add({ ...JM, category: "Fillings and pastes", variant: "Pineapple jam", brand: "Mak Teh", size: "500 g tub", price: 10.9, pack: [24, "carton 24 × 500 g"], shelf: 60, chilled: true, p: 0.015, role: "jamTub" });
  add({ ...JM, category: "Fillings and pastes", variant: "White lotus paste (weighed)", brand: "Mak Teh", size: "per kg", price: 32.0, pack: [5, "tub 5 kg"], shelf: 45, chilled: true, p: 0.008, byWeight: true });
  add({ ...JM, category: "Fillings and pastes", variant: "Lotus paste", brand: "Mak Teh", size: "500 g tub", price: 18.9, pack: [24, "carton 24 × 500 g"], shelf: 45, chilled: true, p: 0.012, role: "lotusTub" });
  add({ ...JM, category: "Fillings and pastes", variant: "Red bean paste (weighed)", brand: "Mak Teh", size: "per kg", price: 16.0, pack: [5, "tub 5 kg"], shelf: 45, chilled: true, p: 0.01, byWeight: true });
  add({ ...JM, category: "Fillings and pastes", variant: "Mung bean paste (weighed)", brand: "Mak Teh", size: "per kg", price: 15.0, pack: [5, "tub 5 kg"], shelf: 45, chilled: true, p: 0.006, byWeight: true });
  add({ ...JM, category: "Fillings and pastes", variant: "Pandan kaya", brand: "Mak Teh", size: "500 g jar", price: 9.9, pack: [24, "carton 24 × 500 g"], shelf: 30, chilled: true, p: 0.015 });
  add({ ...JM, category: "Fillings and pastes", variant: "Coconut kaya", brand: "Mak Teh", size: "500 g jar", price: 9.5, pack: [24, "carton 24 × 500 g"], shelf: 30, chilled: true, p: 0.01 });
  add({ ...JM, category: "Fillings and pastes", variant: "Date paste", brand: "Mak Teh", size: "1 kg", price: 14.9, pack: [12, "carton 12 × 1 kg"], shelf: 180, p: 0.006 });

  // Nuts and dried fruit, 100 g packs
  const NU = { supplier: "FLOUR" as const, margin: 0.3, trade: false, shelf: 180, pack: [50, "carton 50 × 100 g"] as [number, string] };
  for (const [variant, price, p, role] of [
    ["Almond slices", 6.9, 0.02], ["Almond nibs", 6.5, 0.015], ["Ground almond", 7.5, 0.02], ["Cashew nuts", 8.9, 0.012],
    ["Walnuts", 8.5, 0.012], ["Pecans", 11.9, 0.006], ["Raisins", 3.9, 0.015], ["Dried cranberries", 5.9, 0.012],
    ["Melon seeds", 5.5, 0.008, "melonSeeds"], ["White sesame", 2.9, 0.01], ["Candied fruit mix", 4.9, 0.006],
  ] as [string, number, number, Role?][]) {
    add({ ...NU, category: "Nuts and dried fruit", variant, brand: "Kebun Raya", size: "100 g", price, p, role });
  }
  add({ ...NU, category: "Nuts and dried fruit", variant: "Roasted peanuts", brand: "Kebun Raya", size: "500 g", price: 9.9, pack: [20, "carton 20 × 500 g"], p: 0.008 });
  add({ ...NU, category: "Nuts and dried fruit", variant: "Desiccated coconut", brand: "Kampung Manis", size: "250 g", price: 4.5, pack: [40, "carton 40 × 250 g"], p: 0.012 });

  // Leavening and additives
  const LV = { supplier: "FLOUR" as const, margin: 0.35, trade: true, shelf: 365 };
  for (const [variant, size, price, units, p, role] of [
    ["Baking powder", "100 g", 3.5, 48, 0.03], ["Baking powder", "500 g", 12.9, 24, 0.012], ["Baking soda", "100 g", 2.5, 48, 0.02],
    ["Instant yeast", "500 g", 14.9, 20, 0.02], ["Instant yeast", "3 × 11 g", 3.9, 48, 0.02], ["Cream of tartar", "50 g", 5.9, 48, 0.006],
    ["Gelatine powder", "50 g", 6.9, 48, 0.008], ["Agar-agar powder", "10 g × 10", 9.9, 24, 0.008],
    ["Bread improver", "500 g", 11.9, 20, 0.006, "improver"], ["Ammonium bicarbonate", "100 g", 3.9, 48, 0.004],
  ] as [string, string, number, number, number, Role?][]) {
    add({ ...LV, category: "Leavening and additives", variant, brand: "Ragi Mas", size, price, pack: [units, `carton ${units} × ${size}`], p, role });
  }

  // Essences and colours
  const ES = { supplier: "CHOC" as const, margin: 0.38, trade: false, shelf: 720 };
  for (const [variant, size, price, p, role] of [
    ["Vanilla essence", "30 ml", 4.9, 0.025], ["Pure vanilla extract", "100 ml", 29.9, 0.006], ["Pandan paste", "25 ml", 4.5, 0.015],
    ["Rose essence", "30 ml", 4.9, 0, "roseEssence"], ["Butter vanilla flavour", "30 ml", 4.9, 0.01], ["Ube paste", "25 ml", 5.9, 0.006],
    ["Almond essence", "30 ml", 4.9, 0.006], ["Red velvet emulsion", "30 ml", 7.9, 0.006],
  ] as [string, string, number, number, Role?][]) {
    add({ ...ES, category: "Essences and colours", variant, brand: "Wangi", size, price, pack: [24, `box 24 × ${size}`], p, walkIn: role === "roseEssence" ? 0 : undefined, role });
  }
  for (const colour of ["red", "green", "yellow", "blue", "black", "pink", "purple"]) {
    add({ ...ES, category: "Essences and colours", variant: `Gel colour ${colour}`, brand: "Pelangi", size: "20 g", price: 5.5, pack: [24, "box 24 × 20 g"], p: 0.006 });
  }

  // Tools (importer)
  const TL = { supplier: "TOOLS" as const, margin: 0.4, trade: false, shelf: null };
  const tool = (variant: string, price: number, units: number, p: number, extra: Partial<Def> = {}) =>
    add({ ...TL, category: "Tools", variant, brand: "Dapur Ayu", size: "1 pc", price, pack: [units, `box of ${units}`], p, ...extra });
  tool("Pineapple tart mould", 7.9, 12, 0.004, { role: "tartMould" });
  tool("Pineapple tart mould large", 9.9, 12, 0.002);
  tool("Cookie press", 39.9, 6, 0.002);
  tool("Kuih bangkit mould", 6.9, 12, 0.001, { role: "bundleMould" });
  tool("Dahlia cookie mould", 8.9, 12, 0.001);
  for (const [size, price, role] of [["50 g", 14.9], ["100 g", 16.9, "mooncakeMould"], ["150 g", 18.9]] as [string, number, Role?][]) {
    add({ ...TL, category: "Tools", variant: "Mooncake mould", brand: "Dapur Ayu", size, price, pack: [6, "box of 6"], p: 0.02, festivalOnly: "mid-autumn", role });
  }
  tool("Murukku press", 29.9, 6, 0.02, { festivalOnly: "deepavali" });
  tool("Piping bags 100 pcs", 12.9, 20, 0.02, { size: "100 pcs", role: "pipingBags" });
  tool("Nozzle set 24 pcs", 24.9, 12, 0.012, { size: "24 pcs", role: "nozzleSet" });
  tool("Silicone spatula", 9.9, 12, 0.006);
  tool("Balloon whisk", 12.9, 12, 0.005);
  tool("Rolling pin", 14.9, 12, 0.004);
  tool("Dough scraper", 3.9, 24, 0.006);
  tool("Cake turntable", 39.9, 6, 0, { walkIn: 0 });
  tool("Offset spatula", 11.9, 12, 0, { walkIn: 0 });
  tool("Cooling rack", 19.9, 12, 0, { walkIn: 0 });
  tool("Digital kitchen scale", 49.9, 6, 0, { walkIn: 0 });
  tool("Pastry brush", 5.9, 24, 0.005);
  tool("Fondant smoother", 8.9, 12, 0, { walkIn: 0, role: "smoother" });
  tool("Gold dust brush", 12.9, 12, 0, { walkIn: 0, role: "rareB" });

  // Tins (attribute sizes)
  for (const inch of [6, 8, 9, 10]) {
    add({ ...TL, category: "Tins and trays", variant: "Round cake tin", brand: "Dapur Ayu", size: `${inch}-inch`, inch, price: 13.9 + (inch - 6) * 3, pack: [24, "carton of 24"], p: inch === 8 ? 0.02 : 0.008, role: inch === 8 ? "tin8" : undefined });
  }
  for (const inch of [6, 8, 9, 10]) {
    add({ ...TL, category: "Tins and trays", variant: "Square cake tin", brand: "Dapur Ayu", size: `${inch}-inch`, inch, price: 15.9 + (inch - 6) * 3.5, pack: [24, "carton of 24"], p: 0.006 });
  }
  add({ ...TL, category: "Tins and trays", variant: "Log cake tin", brand: "Dapur Ayu", size: "12-inch", price: 22.9, pack: [12, "carton of 12"], p: 0.02, festivalOnly: "christmas", role: "logTin" });
  add({ ...TL, category: "Tins and trays", variant: "Cupcake tray 12-hole", brand: "Dapur Ayu", size: "12-hole", price: 25.9, pack: [12, "carton of 12"], p: 0.006 });
  add({ ...TL, category: "Tins and trays", variant: "Tart tins set of 6", brand: "Dapur Ayu", size: "4-inch", price: 17.9, pack: [12, "carton of 12"], p: 0.005 });

  // Boards, boxes and packaging
  const PK = { supplier: "PACK" as const, margin: 0.45, trade: true, shelf: null };
  for (const inch of [6, 8, 9, 10]) {
    add({ ...PK, category: "Boards and boxes", variant: "Cake board round", brand: "Ceria", size: `${inch}-inch`, inch, price: 1.2 + (inch - 6) * 0.3, pack: [50, "pack of 50"], p: inch === 8 ? 0.0214 : 0.01, role: inch === 8 ? "board8" : undefined });
  }
  for (const inch of [6, 8, 9, 10]) {
    add({ ...PK, category: "Boards and boxes", variant: "Cake box", brand: "Ceria", size: `${inch}-inch`, inch, price: 2.5 + (inch - 6) * 0.5, pack: [50, "bundle of 50"], p: 0.012 });
  }
  add({ ...PK, category: "Boards and boxes", variant: "Cupcake box 4-hole", brand: "Ceria", size: "4-hole", price: 2.2, pack: [50, "bundle of 50"], p: 0.01 });
  add({ ...PK, category: "Boards and boxes", variant: "Cupcake box 6-hole", brand: "Ceria", size: "6-hole", price: 2.6, pack: [50, "bundle of 50"], p: 0.01 });
  add({ ...PK, category: "Festive packaging", variant: "Tart box 20 pcs", brand: "Ceria", size: "20 pcs", price: 3.9, pack: [100, "carton of 100"], p: 0.02, festivalOnly: "cny" });
  add({ ...PK, category: "Festive packaging", variant: "Cookie jar", brand: "Ceria", size: "500 ml", price: 3.5, pack: [48, "carton 48 × 500 ml"], p: 0.015, role: "cookieJar" });
  add({ ...PK, category: "Festive packaging", variant: "Cookie jar", brand: "Ceria", size: "1 L", price: 4.9, pack: [48, "carton 48 × 1 L"], p: 0.004 });
  add({ ...PK, category: "Festive packaging", variant: "Mooncake box 4 pcs", brand: "Ceria", size: "4 pcs", price: 4.5, pack: [100, "carton of 100"], p: 0.03, festivalOnly: "mid-autumn" });
  add({ ...PK, category: "Festive packaging", variant: "Christmas cookie tin", brand: "Ceria", size: "1 pc", price: 8.9, pack: [24, "carton of 24"], p: 0.02, festivalOnly: "christmas" });
  add({ ...PK, category: "Packaging", variant: "Muffin cases 100 pcs", brand: "Ceria", size: "100 pcs", price: 3.9, pack: [50, "carton of 50"], p: 0.02 });
  add({ ...PK, category: "Packaging", variant: "Cupcake cases 100 pcs", brand: "Ceria", size: "100 pcs", price: 3.5, pack: [50, "carton of 50"], p: 0.02 });
  add({ ...PK, category: "Packaging", variant: "Baking paper roll", brand: "Ceria", size: "10 m", price: 6.9, pack: [24, "carton of 24"], p: 0.02 });
  add({ ...PK, category: "Packaging", variant: "Baking paper roll", brand: "Ceria", size: "50 m", price: 24.9, pack: [12, "carton of 12"], p: 0.004 });
  add({ ...PK, category: "Packaging", variant: "Plastic container 500 ml 50 pcs", brand: "Ceria", size: "50 pcs", price: 14.9, pack: [20, "carton of 20"], p: 0.008 });

  // The POS bundle code: one line for the kit, then its two parts at RM 0.00.
  add({ supplier: "TOOLS", margin: 0.35, trade: false, shelf: null, category: "Bundles", variant: "Kuih Bangkit Set (mould + tapioca 1 kg)", brand: "BND", size: "set", price: 12.9, pack: [1, "made in the shop"], p: 0.001, walkIn: 0, role: "bundle" });
  return d;
}

const sampleDefinitions = defs();
const alreadySized = ({ variant, size }: Def) => variant.trim().toLowerCase().endsWith(size.trim().toLowerCase());

function sampleProductName(d: Def): string {
  const sized = alreadySized(d) ? d.variant : `${d.variant} ${d.size}`;
  return `SMP-${d.brand} ${sized}`.replace(/\s+/g, " ").trim();
}

const catalogDetails = new Map(sampleDefinitions.map((d) => {
  const size = d.size.trim();
  const variant = alreadySized(d) ? d.variant.trim().slice(0, -size.length).trimEnd() : d.variant;
  return [sampleProductName(d), { brand: d.brand, variant: variant || d.variant, packaging: variant ? size : "" }] as const;
}));

/** The label from the sample catalogue, keyed by the stored product name. */
export const sampleCatalogDetails = (name: string) => catalogDetails.get(name);

/** Every sample brand as it starts an item's name ("SMP-Bintang Gandum"), longest first so a brand that starts another wins. */
export const SAMPLE_BRANDS: readonly string[] = [...new Set(sampleDefinitions.map((d) => `SMP-${d.brand}`))].sort((a, b) => b.length - a.length);

/** A sample item's name split into its brand and the rest ("Tapioca starch 1 kg"); null for a name that is not a sample item's. */
export function splitSampleName(name: string): { brand: string; item: string } | null {
  const brand = SAMPLE_BRANDS.find((b) => name.startsWith(b + " "));
  return brand ? { brand, item: name.slice(brand.length + 1) } : null;
}

/** The catalogue at the start of the period, priced from `anchors` (RM per kg). */
export function buildCatalogue(anchors: Record<AnchorKey, { rmPerKg: number; source: string }>): Sku[] {
  return sampleDefinitions.map((d, index): Sku => {
    const fromAnchor = d.anchor && d.kg !== undefined ? anchors[d.anchor].rmPerKg * d.kg * (d.factor ?? 1) : null;
    const price = tenSen(fromAnchor ?? d.price ?? 0);
    return {
      code: `SMP-${String(index + 1).padStart(4, "0")}`,
      name: sampleProductName(d),
      category: d.category,
      variant: d.variant,
      brand: `SMP-${d.brand}`,
      size: d.size,
      sizeInch: d.inch ?? null,
      unit: d.byWeight ? "kg" : "pcs",
      byWeight: d.byWeight ?? false,
      price,
      cost: Math.round(price * (1 - d.margin) * 100) / 100,
      supplier: d.supplier,
      pack: { units: d.pack[0], label: d.pack[1] },
      shelfLifeDays: d.shelf,
      chilled: d.chilled ?? false,
      festivalOnly: d.festivalOnly ?? null,
      p: d.p,
      walkIn: d.walkIn ?? d.p,
      trade: d.trade ?? false,
      priceSource: fromAnchor !== null ? `${d.anchor} anchor × ${d.kg} kg × ${d.factor ?? 1} (${anchors[d.anchor!].source})` : "assumed shelf price (team estimate)",
      role: d.role ?? null,
    };
  });
}
