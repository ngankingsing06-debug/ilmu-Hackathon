// Screen data types. Staff types have no price fields: a price cannot reach a Staff screen by type.
import type { ShiftReport } from "../../agent-events/index.js";

/** The shift report on the Owner's home page (pic/stockvia-shop-4-purchasing.png 17). */
export type OwnerShift = ShiftReport;

/** Why a baked number differed from the plan (pic/01 screen 3). */
export const SHELF_CHANGE_REASONS = ["Shelf gap", "Misplaced stock", "Damaged pack", "Other"] as const;

export const BAKE_CHANGE_REASONS = ["Ran out", "Machine", "Sold out", "Other"] as const;
export type BakeChangeReason = (typeof BAKE_CHANGE_REASONS)[number];

/** Why an ingredient was thrown away (ticket 04). */
export const WASTE_REASONS = ["Expired", "Spoiled in shop", "Dropped", "Other"] as const;

/**
 * The reasons a lot may be thrown away for (review r6 nit 3): "Expired" only once its date has come
 * (on the expiry day itself it is at the end of its life). `throwAway` refuses the same.
 */
export const wasteReasonsFor = (expiryDate: string, today: string): readonly string[] =>
  expiryDate <= today ? WASTE_REASONS : WASTE_REASONS.filter((r) => r !== "Expired");

export interface StaffHome {
  bakeryName: string;
  staffName: string;
  today: string;
  bakePlan: { products: number; total: number; confirmed: boolean };
  /**
   * What to use first: one row per lot (ingredient and expiry date) expiring within 3 days, soonest
   * first; name, expiry and days left, never a quantity (grilling-log Q27: two readings of a quantity
   * give away the recipe). `unit` only sets the Throw away stepper's step.
   */
  useFirst: { ingredient: string; unit: string; expiryDate: string; daysLeft: number }[];
  /**
   * Lots this Staff member threw away today, with the reason (review r6 nit 2): the row keeps saying
   * "Thrown away" after a reload, also when the save went out as a beacon. No quantity (Q27).
   */
  thrownToday: { ingredient: string; expiryDate: string; reason: string }[];
}

export interface StaffBakePlan {
  date: string;
  confirmed: boolean;
  items: { product: string; planned: number; actual: number | null }[];
  /** Once confirmed: ingredients the day's baking took below zero (names only, never quantities), as confirm answered. */
  shortOf: string[];
}

export type WasteInput = {
  ingredient: string;
  quantity: number;
  reason: string;
  expiryDate?: string;
  operationId?: string;
};

export interface StaffScreens {
  home(): Promise<StaffHome>;
  bakePlan(): Promise<StaffBakePlan>;
  /**
   * Today's production. `changes` names only the products that differed from the plan; each needs
   * a reason, kept with the day (bake_plans.change_reason) for the Owner's "Staff changes".
   */
  confirmBakePlan(changes: Record<string, { actual: number; reason: string }>): Promise<{ shortOf: string[] }>;
  /**
   * Record Waste from the use-first list. Never more than what is left; a reason is required.
   * `expiryDate` names the lot (the use-first row's date); the Throw away button always sends it.
   */
  throwAway(input: WasteInput): Promise<void>;
  /** Receiving today's Deliveries (pic/02–03). */
  receiving: StaffReceiving;
}

// ---- Receiving (tickets 05–07, pic/02–03) ----

/** What Staff decide for each rejected item when closing (pic/03 screen 4). */
export const RETURN_METHODS = ["driver", "later"] as const;
export type ReturnMethod = (typeof RETURN_METHODS)[number];

/** A sample photo the demo offers instead of the camera (pic/07 screen 2). `ref` is what the mock Vision knows. */
export interface SamplePhoto {
  ref: string;
  label: string;
}

/** A Delivery expected today, as Staff see it on the home screen and the receiving list. No prices. */
export interface ExpectedDelivery {
  key: string;
  supplier: string;
  items: { ingredient: string; ordered: number; unit: string }[];
  state: "not_started" | "in_progress" | "done";
}

export interface StaffDeliveryLine {
  id: number;
  ingredient: string;
  unit: string;
  /** What the shop ordered (null for an item that was not ordered). */
  ordered: number | null;
  /** False for moulds, tools and boxes: no expiry date is asked (ticket real-shop/07). */
  needsExpiry: boolean;
  /** What the invoice says arrived (null when the invoice was skipped or did not show it). */
  invoiceQuantity: number | null;
  /** What really arrived: Staff's choice when invoice and order differ, otherwise the agreed number. */
  arrived: number | null;
  /** The two numbers Staff choose between when invoice and order differ (empty when there is nothing to choose). */
  choices: number[];
  /** waiting: no goods photo yet · ready: the AI answered · failed: the photo did not tell (manual card). */
  aiState: "waiting" | "ready" | "failed";
  /** The AI's look and its words. `defective` is the AI's count of bad pieces, used to pre-fill a rejection. */
  /** `product`: the "Right product?" check, when the label was the wrong product or could not be read. */
  ai: { status: "fresh" | "questionable" | "spoiled"; defects: string[]; evidence: string; defective: number | null; product?: "wrong" | "unreadable"; /** The goods photo that shows this look (the worst one). */ photo?: string } | null;
  /**
   * How many packs of this line the goods photos show, added up over the photos (2026-12-08). A sealed case
   * whose label prints "12 x 1 kg" counts as 12 packs. Null: no photo counted it, or the line is not sold by the pack.
   */
  counted: { packs: number; cases: number | null; perCase: number | null } | null;
  suggestion: "accept" | "check" | "reject" | null;
  /** One fresh-looking item per Delivery: Staff open its photo before they may decide. */
  spotCheck: boolean;
  decided: { accepted: number; rejected: number } | null;
  expiryDate: string | null;
  /** What the AI read off the label, e.g. "EXP 06/12/2026" (null when the date was set by hand). */
  textSeen: string | null;
  /** The label showed a date before today: decide again. */
  expiredOnArrival: boolean;
}

export interface StaffDelivery {
  key: string;
  /** The shop's today (date shortcuts count from it). */
  today: string;
  supplier: string;
  closed: boolean;
  invoice: { photoRef: string | null; skipped: boolean; unreadable: string | null; unmatched: string[] };
  goodsPhotos: string[];
  /** What the AI saw in each goods photo, in the order taken (2026-12-08). `read` false: it could not read the photo. */
  photoReadings: {
    ref: string;
    read: boolean;
    /** What the AI could not see in this photo ("" when nothing). */
    note: string;
    items: {
      name: string;
      /** False: the photo shows a product this Delivery has no line for. */
      onDelivery: boolean;
      count: number | null;
      defective: number | null;
      status: "fresh" | "questionable" | "spoiled";
      defects: string[];
      evidence: string;
      /** The package label as the AI read it; null when it read none. */
      label: string | null;
    }[];
  }[];
  lines: StaffDeliveryLine[];
  samples: { invoice: SamplePhoto[]; goods: SamplePhoto[]; labels: Record<string, SamplePhoto[]> };
  /** Items in the shop's list Staff may add by hand ("Add item not on the invoice"). */
  addable: string[];
  returnMethods: Record<number, ReturnMethod>;
  /** True when the person's own camera photos are read by the real model (ILMU_API_KEY is set). */
  cameraAi: boolean;
  manual?: boolean;
  /** Staff's own operating time on this Delivery, in seconds (null until closed). */
  operatingSeconds: number | null;
  /** Other Deliveries expected today that are not checked yet: none means there is no "Next delivery" (r6 nit 9). */
  remaining: number;
}

export interface StaffReceiving {
  today(): Promise<ExpectedDelivery[]>;
  /** Opens the Delivery (once) and returns it; leaving and coming back finds the same Draft. */
  open(key: string): Promise<StaffDelivery>;
  readInvoice(key: string, photoRef: string, dataUri?: string): Promise<StaffDelivery>;
  /** No invoice: the lines start from what was ordered. */
  skipInvoice(key: string): Promise<StaffDelivery>;
  /**
   * What really arrived on a line where invoice and order differ: one of `choices`, or the number
   * Staff counted ("Other…", handoff 11). The check step confirms the line with it.
   */
  chooseArrived(key: string, lineId: number, arrived: number): Promise<StaffDelivery>;
  /** Take off a line the invoice was read wrongly for (not on the truck, read twice). Only before it is decided. */
  removeLine(key: string, lineId: number): Promise<StaffDelivery>;
  addItem(key: string, input: { ingredient: string; quantity: number }): Promise<StaffDelivery>;
  photographGoods(key: string, photoRef: string, dataUri?: string): Promise<StaffDelivery>;
  /** Take off one goods photo (blurred, the wrong pallet): the lines show only what the other photos show. */
  removeGoodsPhoto(key: string, photoRef: string): Promise<StaffDelivery>;
  decide(key: string, lineId: number, rejected: number): Promise<StaffDelivery>;
  readLabel(key: string, lineId: number, photoRef: string, dataUri?: string): Promise<{ legible: boolean; delivery: StaffDelivery }>;
  setExpiry(key: string, lineId: number, date: string): Promise<StaffDelivery>;
  close(key: string, returnMethods: Record<number, ReturnMethod>): Promise<StaffDelivery>;
}

// ---- Owner evening (tickets 08–09, pic/04–06). Owner screens may carry prices (RM). ----

/** A Return claim the Owner may still send (inside the Supplier's window). */
export interface OwnerReturnToSend {
  id: number;
  supplier: string;
  ingredient: string;
  quantity: number;
  unit: string;
  reason: string;
  /** quantity × the Supplier's latest price, RM; null when no price is known. */
  value: number | null;
  /** End of the return window in bakery time, e.g. "1 Dec 07:30". */
  windowEnds: string;
}

export interface OwnerSellOutRow {
  product: string;
  date: string;
  /** "HH:MM" bakery time. */
  soldOutAt: string;
  /** Baked = sold (it sold out). */
  sold: number;
  /** Estimated real demand, one decimal. */
  demand: number;
  missed: number;
  /** missed × selling price, RM. */
  missedValue: number;
}

export interface OwnerToday {
  bakeryName: string;
  today: string;
  tomorrow: string;
  /** False until today's POS export is in: then no sales numbers are shown (they would be stale). */
  posSynced: boolean;
  returnsToSend: OwnerReturnToSend[];
  /** Rejected goods Staff handed back to the driver: nothing to send. */
  returnedOnDelivery: { supplier: string; ingredient: string; quantity: number; unit: string }[];
  /** GLOSSARY: Checked by hand, Overruled. */
  checks: { deliveries: number; expected: number; items: number; byHand: number; overruled: number };
  /** Today's products Staff baked differently from the plan, with the reason they picked and who confirmed (Q23). */
  staffChanges: OwnerStaffChange[];
  /** The last POS export imported today (kept so skipped rows and unknown products stay on screen); null before any. */
  posImport: OwnerPosImport | null;
  /** How this shop's POS writes its export, once the Owner picked the columns; null: the app's own columns. */
  posFormat: OwnerPosFormat | null;
  /** Of the last 7 days before today, the ones with no POS receipts imported (handoff 12), oldest first. */
  missingSalesDays: string[];
  /** Tonight's messages: `done` once at least one was handled and none is still waiting (sent or skipped). */
  evening: { sent: number; skipped: number; done: boolean };
  /** Early Sell-outs today; when there were none today, the last 7 days' (scope "recent"). */
  sellOuts: { scope: "today" | "recent"; items: OwnerSellOutRow[] };
  /** Null until the POS is synced. `baked` is null when today's production is not confirmed. */
  sales: { revenue: number; units: number; baked: number | null } | null;
  waste: { value: number; lines: number; unsold: number | null };
}

export interface OwnerStaffChange {
  product: string;
  planned: number;
  actual: number;
  /** Null when the day was confirmed without one (before reasons were kept). */
  reason: string | null;
  /** The Staff member who confirmed the day. */
  by: string | null;
}

export interface OwnerPosImport {
  receipts: number;
  lines: number;
  duplicates: number;
  /** Receipts imported before whose quantities differ in this file: changed in the POS since. The first import is kept. */
  changedReceipts: string[];
  unknownProducts: string[];
  skipped: { line: number; reason: string }[];
}

/** The columns of a POS export the import reads (`line_total` may stand in for `unit_price`; `time` is optional). */
export const POS_COLUMNS = ["receipt_id", "sold_at", "time", "product", "quantity", "unit_price", "line_total", "customer_type", "refund_of", "note"] as const;
export type OwnerPosColumn = (typeof POS_COLUMNS)[number];

/** A shop's own POS export format (handoff 11): its header for each column, and how it writes dates. */
export interface OwnerPosFormat {
  columns: Partial<Record<OwnerPosColumn, string>>;
  /** "iso": 2026-12-02T09:15:00+08:00. "dmy": 02/12/2026 09:15 (also 02/12/26, 3:15 PM). "mdy": 12/02/2026 09:15. */
  dates: "iso" | "dmy" | "mdy";
}

/** The Sell-out card (pic/04 screen 2): demand = sold ÷ share usually sold by that time (proposal §7 ①). */
export interface OwnerSellOut extends OwnerSellOutRow {
  /** Share of a usual day's sales sold by the Sell-out time (0–1). */
  usualShare: number;
  /** Cumulative share of the day's sales, every 30 minutes from opening to closing. */
  curve: { minute: number; day: number; usual: number | null }[];
  openMinute: number;
  closeMinute: number;
  /** What customers bought instead, when the last 8 weeks show it. */
  switchedTo: { product: string; ratio: number; days: number; sellOutDays: number } | null;
  /** Tomorrow's plan for this product, with the planner's reasons. */
  tomorrow: { date: string; planned: number; reason: string } | null;
}

export interface OwnerPlanItem {
  product: string;
  planned: number;
  /** What the planner suggested (before the Owner's edits). */
  suggested: number;
  /** Baked on the same weekday last week (null when not recorded). */
  lastWeek: number | null;
  reason: string;
  /** Ingredients for one, RM, at the default Suppliers' latest prices; null when a price is unknown. */
  costPerUnit: number | null;
  /** A sample item's brand, shown above the rest of its name; null when the name is shown whole. */
  brand: string | null;
}

export interface OwnerPlan {
  date: string;
  items: OwnerPlanItem[];
}

export const MAX_PLANNED = 10_000;

export interface OwnerBuyLine {
  id: number;
  ingredient: string;
  unit: string;
  quantity: number;
  /** What the system suggested (before the Owner's edits). */
  suggested: number;
  packSize: number;
  unitPrice: number | null;
  /** The formula in words: need + buffer − in stock − on the way = shortfall → packs. */
  explanation: string;
}

export interface OwnerBuy {
  deliverOn: string;
  /** Sum of the draft orders; null when a price is unknown. */
  total: number | null;
  /** Items on tonight's drafts with no price on record (then `total` is null). */
  unpriced?: string[];
  /** RM, what the priced lines (and their orders' fees) come to when `total` is null. */
  pricedSoFar?: number;
  /** `discount`: RM off the order from a whole-order deal (`total` already has it taken off). */
  /** `deliverOn`: tomorrow, or a later day agreed with the Supplier (review r5, R5-1). */
  orders: { id: number; supplier: string; deliverOn: string; contract: boolean; total: number | null; discount: number; lines: OwnerBuyLine[] }[];
  /** Ingredients to buy with no Supplier set. */
  unassigned: { ingredient: string; unit: string; quantity: number; explanation: string }[];
  /** Bakes before the order arrives that stock alone cannot cover. */
  short: { ingredient: string; unit: string; short: number; firstShortOn: string }[];
  /** Orders already sent tonight (not drafts any more). */
  sentTonight: number;
  /** Rejected at receiving today: not in stock, so the suggestion already buys around it. */
  rejectedToday: { supplier: string; ingredient: string; quantity: number; unit: string }[];
  /**
   * The shop (ticket real-shop/08): the festival season the banner speaks of (screen 17), when a festive
   * uplift is set for it and not over yet. Absent or null in the demo.
   */
  season?: OwnerSeason | null;
  /** The shop: the last day the POS imports cover; later sales are projected ("based on sales to Tue"). */
  salesTo?: string | null;
  /** The shop (ticket real-shop/16): festivals coming up, each with its "what to stock" list and season buy. */
  festivals?: OwnerFestival[];
}

/** A festival coming up (ticket real-shop/16): its selling weeks, whether last year's are in the sales history. */
export interface OwnerFestival {
  /** As the screens say it ("CNY", or the Owner's own name for an uplift season). */
  festival: string;
  /** "cny", "raya", "mid-autumn", "deepavali", "christmas"; null for a season the calendar does not know. */
  key: string | null;
  day1: string | null;
  from: string;
  until: string;
  inHistory: boolean;
  /** The Owner's uplift answers for it (setup day 8). */
  categories: string[];
  factors: number[];
  /** The season buy is open for it. */
  open: boolean;
  /**
   * What ILMU wrote for it from the holiday list (festival-tracker, user 2026-12-07): its icon, one line in each
   * language, whether the list may still move the date, the date it moved from, and the Owner's tick. Null for a
   * date from the built-in calendar.
   */
  look: { names: { en: string; zh: string; ms: string }; icon: string; blurb: { en: string; zh: string; ms: string }; tentative: boolean; movedFrom: string | null; confirmed: boolean } | null;
}

/** "CNY: what to stock" (ticket real-shop/16): one row per stocked item, computed by code, explained in one line. */
export interface OwnerFestivalStock {
  festival: string;
  key: string;
  day1: string;
  window: { from: string; to: string };
  lastYear: { from: string; to: string } | null;
  inHistory: boolean;
  /** The whole shop against the same weeks last year (1.08 = +8%); null without the history. */
  shopTrend: number | null;
  salesTo: string | null;
  /** The season buy is open: the Buy list orders the raised items' quantities. */
  open: boolean;
  items: OwnerFestivalItem[];
}

export interface OwnerFestivalItem {
  product: string;
  unit: string;
  category: string | null;
  supplier: string | null;
  kind: "perishable" | "festival-only" | "all-year";
  /** Days it keeps; null when it does not go off. */
  shelfDays: number | null;
  /** The festival raises it: the season buy covers it. Otherwise it stays on its usual cycle. */
  raised: boolean;
  source: "item" | "category" | "festival-only" | "owner" | "none";
  uplift: number | null;
  trend: number;
  /** Expected units in the selling weeks (Festival Kits included), and the kits' part. */
  expected: number;
  kits: number;
  stock: number;
  onOrder: number;
  orderUnits: number;
  orderPacks: number;
  packSize: number;
  /** How sure the order aims to be (0–1). */
  level: number;
  /** Held to what sells before it goes off, up to `shelfUntil`. */
  capped: boolean;
  shelfUntil: string | null;
  topUp: { orderOn: string; arrives: string; quantity: number } | null;
  /** The plain line, as phrases the screen translates (values named `date` are "YYYY-MM-DD"), and in English. */
  phrases: { key: string; values: Record<string, string | number> }[];
  text: string;
}

/** "CNY season is not in your sales history": the uplift the Owner gave per category, and the season buy. */
export interface OwnerSeason {
  festival: string;
  /** The season buy covers up to this day (the end of the uplift). */
  until: string;
  categories: string[];
  factors: number[];
  /** The Owner opened the season buy: those categories cover up to `until`. */
  open: boolean;
}

/** The longest message text the Owner may save (the textarea's maxLength uses the same number). */
export const MAX_MESSAGE_LENGTH = 4_000;

export type OwnerMessageKind = "order" | "price" | "return";

export interface OwnerMessage {
  /** "order:12", "price:12:Butter", "return:3". */
  id: string;
  kind: OwnerMessageKind;
  supplier: string;
  /** Off = left out of this send (it stays a draft). */
  on: boolean;
  text: string;
  /** wa.me link with `text` filled in. Opening it only fills the chat: the Owner presses send. */
  link: string;
  /** order: the order total · price: saving per unit · return: the credit asked; RM. */
  amount: number | null;
  /** The draft's facts as a card shows them: an order's lines, a price's two quotes, a return's window. */
  summary?:
    | { kind: "order"; deliverOn: string; contract: boolean; lines: { ingredient: string; quantity: number; unit: string }[] }
    | { kind: "price"; ingredient: string; currentPrice: number; quotedPrice: number }
    | { kind: "return"; ingredient: string; quantity: number; unit: string; windowEnds: string };
  /** One line for the Owner (never in the message), e.g. the cheaper quote and who gave it. */
  note: string;
  /** Skipped earlier tonight: still not sent. */
  skipped: boolean;
  /** An order's facts for its note, in words the screen translates (order messages only). */
  order?: OwnerOrderNote;
}

/** The quote a negotiation started from (kept when the counter-offer is drafted). */
export interface OwnerFirstQuote {
  source: "reply" | "price_list" | "sample";
  quotedOn: string;
  unitPrice: number;
  deliveryFee: number | null;
  freeDeliveryFrom: number | null;
  minimumQuantity: number;
  validUntil: string;
  arrivesOn: string;
}

export interface OwnerOrderNote {
  items: number;
  total: number | null;
  contract: boolean;
  /** Free delivery from this many RM, when the Quotes step's order reaches it. */
  freeDeliveryFrom: number | null;
  /** Items no Supplier quoted: on this order at the usual Supplier's price on record. */
  onRecord: string[];
  /** The day it arrives: tomorrow, or a later day agreed with the Supplier (review r5, R5-1). */
  deliverOn: string;
  /** An add-on to an order sent to this Supplier earlier tonight (review r5, R5-2). */
  addOn: boolean;
}

export interface OwnerMessages {
  messages: OwnerMessage[];
  /** True in the demo store: "Mark as sent" stands in for WhatsApp (the numbers are made up). */
  demo: boolean;
  /** Tonight's quotes are not applied: these are the Buy step's drafts (review r3, I8). */
  quotesNotApplied: boolean;
}

export const SUPPLIER_REPLIES = ["agreed", "changed", "declined"] as const;
export type SupplierReply = (typeof SUPPLIER_REPLIES)[number];
export const RETURN_OUTCOMES = ["ok", "declined", "credited", "replaced"] as const;
export type ReturnOutcome = (typeof RETURN_OUTCOMES)[number];

export interface OwnerTracking {
  sentTonight: number;
  skippedTonight: number;
  orders: {
    id: number;
    supplier: string;
    deliverOn: string;
    total: number | null;
    status: "confirmed" | "sent" | "received" | "cancelled";
    /** A contract Supplier's price is fixed: no "New price" reply. */
    contract: boolean;
    reply: SupplierReply | null;
    paid: boolean;
    monthly: boolean;
    paymentDueOn: string | null;
  }[];
  returns: {
    id: number;
    supplier: string;
    ingredient: string;
    quantity: number;
    unit: string;
    value: number | null;
    status: "draft" | "requested" | "replied" | "replaced" | "refunded" | "credited" | "refused";
    windowEnds: string;
    /** Staff handed it back to the driver at receiving: nothing to claim. */
    onDelivery: boolean;
  }[];
}

export interface OwnerScreens {
  home(): Promise<{ bakeryName: string; today: string }>;
  /** Owner Today (pic/04 screen 1): exceptions first, numbers after. */
  today(): Promise<OwnerToday>;
  /**
   * Today's POS export. Bad rows are skipped and reported; a file without the POS columns is refused.
   * `format`: the shop's own column names and date order, picked by the Owner; kept for the next
   * upload. Without one, the saved format is tried, then the app's own columns.
   */
  importPos(csv: string, format?: OwnerPosFormat, attemptedAt?: string): Promise<OwnerPosImport>;
  /** Demo store: the sample bakery's own export for today. */
  importSamplePos(attemptedAt?: string): Promise<OwnerPosImport>;
  /** The Sell-out card; null when that product did not sell out early that day. */
  sellOut(product: string, date: string): Promise<OwnerSellOut | null>;
  /** Tomorrow's Bake Plan; planned by the system the first time it is asked for. */
  tomorrowPlan(): Promise<OwnerPlan>;
  setPlanned(product: string, planned: number, expected?: { date: string; planned: number }): Promise<OwnerPlan>;
  /** Draft orders for tomorrow; suggested again whenever the plan changed since. */
  whatToBuy(): Promise<OwnerBuy>;
  setBuyQuantity(lineId: number, quantity: number): Promise<OwnerBuy>;
  /**
   * The shop: open the season buy for a festival with an uplift (its categories then cover up to the
   * end of the uplift instead of lead days plus order cycle), or close it with null.
   */
  setSeasonBuy(festival: unknown): Promise<OwnerBuy>;
  /**
   * The shop (ticket real-shop/16): "CNY: what to stock" for a coming festival (its name or key); null when
   * none is coming up or in the demo.
   */
  festivalStock(festival: unknown): Promise<OwnerFestivalStock | null>;
  /** Messages to send tonight, drafted by the agent: orders, price requests, Return claims. */
  messages(): Promise<OwnerMessages>;
  editMessage(id: string, text: string): Promise<OwnerMessages>;
  switchMessage(id: string, on: boolean): Promise<OwnerMessages>;
  /** The Owner says it went out: orders become sent, Returns requested. */
  markSent(id: string): Promise<void>;
  /** Not sent tonight: it stays a draft, marked "Not sent". */
  skipMessage(id: string): Promise<void>;
  tracking(): Promise<OwnerTracking>;
  recordReply(orderId: number, reply: SupplierReply): Promise<OwnerTracking>;
  markPaid(orderId: number): Promise<OwnerTracking>;
  setMonthlyTerms(orderId: number, dueOn: string): Promise<OwnerTracking>;
  returnOutcome(returnId: number, outcome: ReturnOutcome): Promise<OwnerTracking>;
  /** Today's Waste, with its value at the latest known price (null when no price is known). */
  wasteToday(): Promise<{ ingredient: string; quantity: number; unit: string; value: number | null; reasons: string[] }[]>;
  /** Return drafts waiting for the Owner (made when Staff close a Delivery with rejections). */
  returnDrafts(): Promise<{ supplier: string; ingredient: string; quantity: number; unit: string }[]>;
  /** Ingredient name → quantity on hand. */
  onHand(): Promise<Record<string, number>>;
  /** The shop's language for messages to Suppliers (r2, n6): English, Malay or Chinese. */
  setLanguage(language: "en" | "ms" | "zh"): Promise<void>;
  language(): Promise<"en" | "ms" | "zh">;
  /**
   * "While you were away" and "Your time this week" (ticket real-shop/04). Opening it is recorded as a
   * look, so the next visit counts from the end of this one.
   */
  shift(): Promise<OwnerShift>;
  /** How many minutes a week buying takes the Owner now, without Stockvia (the burden account's baseline). */
  setBaseline(minutesPerWeek: number): Promise<OwnerShift>;
  /** Seconds an Owner page was in the foreground (the Page Visibility beacon). */
  recordForeground(seconds: number, page: string): Promise<void>;
}
