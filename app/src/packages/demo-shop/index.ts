/**
 * "Northline Supply": a made-up baking-supplies shop (grilling-log Q41) for the Stockvia web app's
 * demo. The same products, Suppliers, quotations and photos as the frontend's development sample
 * (src/retail/development/seed.ts), but in the real database and moved by the real modules:
 * deliveries are stock movements with lots and expiry dates, and 8 weeks of POS receipts are
 * imported through the sales module, so every sale moves stock.
 *
 * Planted patterns, for the analyses to find:
 *   - weekends sell about 40% more than weekdays;
 *   - flour is often bought with butter and sugar, chocolate chips with cocoa (market basket);
 *   - digestive biscuits sell less and less over the 8 weeks (long-term decline);
 *   - whipping cream and 1 kg sugar are delivered a little short and run out late in the week
 *     (stock-outs); when the 1 kg sugar is gone, customers take two 500 g packs (substitution);
 *   - this Monday's delivery of the items on the open orders did not come: they are low today;
 *   - cocoa is over-delivered (overstock), and one cream lot expired on the shelf (expiry risk).
 * All data is invented. Generation is deterministic (seeded random numbers).
 */
import { OWNER, type Db } from "../db/index.js";
import { salesFor } from "../sales/index.js";
import { stockFor } from "../stock/index.js";

export const DEMO_SHOP = {
  name: "Northline Supply",
  businessType: "Baking supplies · retail & wholesale",
  /** A Wednesday. The POS export of the morning (until 12:30) is already in. */
  today: "2026-12-02",
  historyFrom: "2026-10-07",
  currency: "MYR",
  timeZone: "Asia/Kuala_Lumpur",
} as const;

type Unit = "pcs" | "kg";

interface DemoProduct {
  key: string;
  name: string;
  sku: string;
  category: string;
  brand: string;
  unitLabel: string;
  unit: Unit;
  price: number;
  safety: number;
  packaging?: string;
  photo?: string;
  supplier: string;
  /** Units sold on an ordinary weekday at the start of the history. */
  daily: number;
  /** Shelf life of a delivered lot in days; null = does not expire. */
  shelfLife: number | null;
  /** Weekly delivery as a share of a week's expected sales (below 1 runs out, above 1 piles up). */
  supply: number;
  /** Change of daily sales per week (0.92 = 8% fewer each week). */
  weekly?: number;
  /** Delivered with no buffer on top: what is left counts against the delivery, so it runs out. */
  lean?: boolean;
}

const PRODUCTS: DemoProduct[] = [
  { key: "flour", name: "Wheat Flour", sku: "PAN-101", category: "Pantry", brand: "Pride of the West", unitLabel: "pack", unit: "pcs", price: 5.9, safety: 30, packaging: "5 kg bag", photo: "wheat-flour", supplier: "Harvest Trade Co.", daily: 9, shelfLife: 240, supply: 1.08 },
  { key: "butter", name: "Unsalted Butter", sku: "DAI-102", category: "Chilled", brand: "Lurpak", unitLabel: "pack", unit: "pcs", price: 12.9, safety: 24, packaging: "250 g pack", photo: "lurpak", supplier: "North Dairy Supply", daily: 7, shelfLife: 35, supply: 1.02 },
  { key: "cheese", name: "Cream Cheese", sku: "DAI-103", category: "Chilled", brand: "Philadelphia", unitLabel: "pack", unit: "pcs", price: 15.8, safety: 18, packaging: "28.3 g packet", photo: "philadelphia", supplier: "North Dairy Supply", daily: 4, shelfLife: 45, supply: 1.1 },
  { key: "cream", name: "Whipping Cream", sku: "DAI-104", category: "Chilled", brand: "Dairy Coast", unitLabel: "bottle", unit: "pcs", price: 19.9, safety: 18, packaging: "1 L bottle", supplier: "North Dairy Supply", daily: 5, shelfLife: 12, supply: 0.86, lean: true },
  { key: "chips", name: "Semisweet Chocolate Chips", sku: "PAN-105", category: "Pantry", brand: "Guittard", unitLabel: "pack", unit: "pcs", price: 13.6, safety: 12, packaging: "340 g bag", photo: "guittard", supplier: "Harvest Trade Co.", daily: 3, shelfLife: 300, supply: 1.1 },
  { key: "cocoa", name: "Cocoa Powder", sku: "PAN-106", category: "Pantry", brand: "Cocoa Lane", unitLabel: "pack", unit: "pcs", price: 18.5, safety: 10, packaging: "250 g pack", supplier: "Harvest Trade Co.", daily: 3, shelfLife: 360, supply: 1.6 },
  { key: "sugar", name: "Fine Granulated Sugar", sku: "PAN-107", category: "Pantry", brand: "Mill & Field", unitLabel: "kg", unit: "kg", price: 4.75, safety: 25, packaging: "1 kg", supplier: "Mill Direct Supply", daily: 8, shelfLife: 365, supply: 0.88, lean: true },
  { key: "biscuits", name: "Digestive Biscuits", sku: "SNA-108", category: "Snacks", brand: "Grove & Grain", unitLabel: "pack", unit: "pcs", price: 6.8, safety: 12, packaging: "400 g pack", supplier: "Harvest Trade Co.", daily: 6, shelfLife: 180, supply: 1.05, weekly: 0.9 },
  { key: "baking-powder", name: "Baking Powder", sku: "PAN-109", category: "Pantry", brand: "Rumford", unitLabel: "pack", unit: "pcs", price: 5.3, safety: 8, packaging: "230 g tin", photo: "rumford", supplier: "Mill Direct Supply", daily: 3, shelfLife: 365, supply: 1.15 },
  { key: "tools", name: "Baking Tools Set", sku: "TOL-110", category: "Housewares", brand: "Good Measure", unitLabel: "box", unit: "pcs", price: 24.9, safety: 2, supplier: "Coastline Wholesale", daily: 0.4, shelfLife: null, supply: 1.2 },
  { key: "storage", name: "Reusable Storage Box", sku: "TOL-111", category: "Housewares", brand: "Good Measure", unitLabel: "piece", unit: "pcs", price: 11.5, safety: 4, photo: "storage", supplier: "Harvest Trade Co.", daily: 1.5, shelfLife: null, supply: 1.1 },
  { key: "oat-milk", name: "Oat Milk", sku: "BEV-112", category: "Beverages", brand: "Oatly", unitLabel: "carton", unit: "pcs", price: 9.2, safety: 6, packaging: "Barista Edition · 1 L", photo: "oatly", supplier: "North Dairy Supply", daily: 2.5, shelfLife: 60, supply: 1.05 },
  { key: "sugar-small", name: "Fine Granulated Sugar 500 g", sku: "PAN-113", category: "Pantry", brand: "Mill & Field", unitLabel: "pack", unit: "pcs", price: 2.8, safety: 4, packaging: "500 g bag", supplier: "Mill Direct Supply", daily: 2.5, shelfLife: 365, supply: 1.2 },
];

const SUPPLIERS = [
  { name: "Mill Direct Supply", contact: "Maya Tan", email: "maya@milldirect.example", phone: "+60 12-555 4101", whatsapp: "60125554101", isContract: true, leadDays: 2, returnWindowHours: 48 },
  { name: "Harvest Trade Co.", contact: "Daniel Lim", email: "daniel@harvest.example", phone: "+60 12-555 4102", whatsapp: "60125554102", isContract: false, leadDays: 1, returnWindowHours: 24 },
  { name: "North Dairy Supply", contact: "Aina Rahman", email: "aina@northdairy.example", phone: "+60 12-555 4103", whatsapp: "60125554103", isContract: false, leadDays: 1, returnWindowHours: 24 },
  { name: "Coastline Wholesale", contact: "Sara Lee", email: "sara@coastline.example", phone: "+60 12-555 4104", whatsapp: "60125554104", isContract: false, leadDays: 4, returnWindowHours: 72 },
];

/** [Supplier, product key, unit cost, minimum, pack size, delivery fee, lead days, discount]. Sample quotations, clearly marked as such. */
const QUOTES: [string, string, number, number, number, number, number, number?][] = [
  ["Mill Direct Supply", "flour", 3.2, 40, 10, 30, 2],
  ["Harvest Trade Co.", "flour", 3.4, 20, 5, 0, 1],
  ["Coastline Wholesale", "flour", 3.05, 100, 25, 22, 4],
  ["North Dairy Supply", "butter", 8.45, 24, 12, 25, 1],
  ["Harvest Trade Co.", "butter", 8.7, 12, 12, 0, 2],
  ["Coastline Wholesale", "butter", 7.9, 48, 12, 20, 4, 12],
  ["North Dairy Supply", "cheese", 9.4, 12, 6, 0, 2],
  ["Harvest Trade Co.", "cheese", 9.8, 12, 6, 0, 1],
  ["North Dairy Supply", "cream", 12.8, 12, 6, 15, 1],
  ["Harvest Trade Co.", "cream", 13.2, 12, 6, 0, 1],
  ["Harvest Trade Co.", "chips", 7.95, 10, 5, 0, 2],
  ["Harvest Trade Co.", "cocoa", 10.5, 10, 5, 0, 2],
  ["Mill Direct Supply", "sugar", 2.55, 25, 5, 15, 2],
  ["Harvest Trade Co.", "biscuits", 3.8, 16, 8, 8, 1],
  ["Coastline Wholesale", "biscuits", 3.5, 32, 8, 14, 4],
  ["Mill Direct Supply", "baking-powder", 2.4, 20, 5, 15, 2],
  ["Coastline Wholesale", "tools", 14.9, 4, 2, 14, 4],
  ["Harvest Trade Co.", "storage", 6.4, 12, 6, 0, 3],
  ["North Dairy Supply", "oat-milk", 5.1, 12, 6, 0, 3],
  ["Mill Direct Supply", "sugar-small", 1.4, 20, 10, 15, 2],
];

/** What often goes in the same basket: [with, add, chance]. */
const COMPANIONS: [string, string, number][] = [
  ["flour", "butter", 0.5],
  ["flour", "sugar", 0.45],
  ["chips", "cocoa", 0.45],
  ["cheese", "biscuits", 0.35],
  ["cream", "cheese", 0.25],
];

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Deterministic random numbers in [0, 1) (mulberry32). */
function randomFrom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The Monday before the demo day, and the items whose delivery that day is still on an open order. */
const LAST_MONDAY = "2026-11-30";
const LATE = new Set(["butter", "cream", "flour", "biscuits", "cheese"]);

const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());

export interface DemoShopIds {
  products: Record<string, number>;
  stockItems: Record<string, number>;
  suppliers: Record<string, number>;
}

/** Fill a fresh database with Northline Supply. Takes a few seconds (8 weeks of receipts). */
const trace = (step: string) => {
  if (process.env.SEED_TRACE) console.log(new Date().toISOString(), step);
};

export async function seedDemoShop(db: Db): Promise<DemoShopIds> {
  const owner = db.as(OWNER);
  const random = randomFrom(20261202);
  const ids: DemoShopIds = { products: {}, stockItems: {}, suppliers: {} };

  for (const s of SUPPLIERS) {
    const [row] = await owner.query<{ id: number }>(
      `insert into suppliers (name, whatsapp, is_contract, return_window_hours, lead_days, contact_name, email, phone)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [s.name, s.whatsapp, s.isContract, s.returnWindowHours, s.leadDays, s.contact, s.email, s.phone],
    );
    ids.suppliers[s.name] = row!.id;
  }

  for (const p of PRODUCTS) {
    const quote = QUOTES.find((q) => q[0] === p.supplier && q[1] === p.key);
    const [item] = await owner.query<{ id: number }>(
      `insert into ingredients (name, unit, pack_size, default_supplier_id, buffer_quantity) values ($1, $2, $3, $4, $5) returning id`,
      [p.name, p.unit, quote?.[4] ?? 1, ids.suppliers[p.supplier], p.safety],
    );
    const [product] = await owner.query<{ id: number }>(
      `insert into products (name, category, price, ingredient_id, sku, barcode, brand, packaging, unit_label, image_url)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [p.name, p.category, p.price, item!.id, p.sku, `95587610${p.sku.slice(-3).padStart(4, "0")}`, p.brand, p.packaging ?? null, p.unitLabel,
        p.photo ? `/sample-products/${p.photo}.webp` : null],
    );
    ids.products[p.key] = product!.id;
    ids.stockItems[p.key] = item!.id;
  }

  for (const [supplier, key, unitCost, minimum, packSize, fee, lead, discount] of QUOTES) {
    await owner.query(
      `insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on, minimum_quantity, pack_size, delivery_fee, lead_days, discount, valid_until)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [ids.suppliers[supplier], ids.stockItems[key], unitCost, addDays(DEMO_SHOP.today, -2), minimum, packSize, fee, lead, discount ?? 0, addDays(DEMO_SHOP.today, 12)],
    );
  }

  // Stock and sales day by day: a week's opening stock, a delivery every Monday (cream and butter
  // also on Thursdays), and receipts that sell only what is on the shelf, so running out is real.
  const stock = stockFor(owner);
  const onHand = new Map<string, number>();
  const lots: { key: string; quantity: number; expiry: string | null }[] = [];
  const deliver = async (p: DemoProduct, date: string, quantity: number) => {
    if (quantity <= 0) return;
    const expiry = p.shelfLife === null ? null : addDays(date, p.shelfLife);
    await stock.record({ ingredientId: ids.stockItems[p.key]!, quantity, kind: "received", occurredAt: `${date}T08:00:00+08:00`, expiryDate: expiry, note: "Delivery" });
    onHand.set(p.key, (onHand.get(p.key) ?? 0) + quantity);
    lots.push({ key: p.key, quantity, expiry });
  };
  const rate = (p: DemoProduct, date: string) => {
    const week = Math.floor((Date.parse(date) - Date.parse(DEMO_SHOP.historyFrom)) / (7 * 86_400_000));
    return p.daily * (p.weekly ?? 1) ** week * (isWeekend(date) ? 1.4 : 1);
  };
  for (const p of PRODUCTS) await deliver(p, addDays(DEMO_SHOP.historyFrom, -1), Math.round(p.daily * 8));

  let csv = "receipt_id,sold_at,product,quantity,unit_price\n";
  let receiptNo = 0;
  for (let date: string = DEMO_SHOP.historyFrom; date <= DEMO_SHOP.today; date = addDays(date, 1)) {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    for (const p of PRODUCTS) {
      const twice = p.key === "cream" || p.key === "butter";
      const deliveryDay = weekday === 1 || (twice && weekday === 4);
      if (!deliveryDay) continue;
      const days = twice ? (weekday === 1 ? 3 : 4) : 7;
      let expected = 0;
      for (let k = 0; k < days; k++) expected += rate(p, addDays(date, k));
      if (date === LAST_MONDAY && LATE.has(p.key)) continue;
      const left = onHand.get(p.key) ?? 0;
      const quantity = p.lean ? expected * p.supply - left : expected * p.supply + p.safety * 0.5 - Math.max(0, left - p.safety * 0.5);
      await deliver(p, date, Math.max(0, Math.round(quantity)));
    }
    // The demo day's morning: receipts until 12:30 only (the POS export at lunch).
    const closing = date === DEMO_SHOP.today ? 12 * 60 + 30 : 19 * 60 + 45;
    const wanted = new Map(PRODUCTS.map((p) => [p.key, rate(p, date) * (0.85 + random() * 0.3)]));
    const total = [...wanted.values()].reduce((a, b) => a + b, 0);
    const receipts = Math.max(1, Math.round((total / 1.9) * (closing - 9 * 60) / (10 * 60 + 45)));
    const times = Array.from({ length: receipts }, () => 9 * 60 + Math.floor(random() * (closing - 9 * 60))).sort((a, b) => a - b);
    for (const minute of times) {
      receiptNo++;
      const basket = new Map<string, number>();
      const pick = () => {
        let r = random() * total;
        for (const [key, w] of wanted) if ((r -= w) <= 0) return key;
        return PRODUCTS[0]!.key;
      };
      const first = pick();
      basket.set(first, 1 + (random() < 0.25 ? 1 : 0));
      for (const [withKey, add, chance] of COMPANIONS) if (basket.has(withKey) && random() < chance) basket.set(add, 1);
      if (random() < 0.3) basket.set(pick(), 1);
      // No 1 kg sugar on the shelf: most customers take two 500 g packs instead.
      if (basket.has("sugar") && (onHand.get("sugar") ?? 0) < 1 && random() < 0.7) basket.set("sugar-small", (basket.get("sugar-small") ?? 0) + 2);
      const lines: string[] = [];
      for (const [key, quantity] of basket) {
        const left = onHand.get(key) ?? 0;
        const sold = Math.min(quantity, Math.floor(left));
        if (sold <= 0) continue;
        onHand.set(key, left - sold);
        const p = PRODUCTS.find((x) => x.key === key)!;
        lines.push(`R${String(receiptNo).padStart(5, "0")},${date}T${clock(minute)}:00+08:00,${p.name},${sold},${p.price.toFixed(2)}`);
      }
      csv += lines.map((l) => `${l}\n`).join("");
    }
  }
  trace(`generated ${csv.split(String.fromCharCode(10)).length} sale lines`);
  const imported = await salesFor(owner).importPosCsv(csv);
  trace("imported");
  if (imported.oversold.length || imported.unknownProducts.length || imported.skipped.length) {
    throw new Error(`Demo shop seed is inconsistent: ${JSON.stringify({ oversold: imported.oversold, unknown: imported.unknownProducts, skipped: imported.skipped.slice(0, 3) })}`);
  }

  // Purchase orders in every state the demo walks through.
  const order = async (supplier: string, status: string, createdOn: string, deliverOn: string, note: string, lines: [string, number, number, number][], fee: number) => {
    const total = Math.round((lines.reduce((n, [, q, c]) => n + q * c, 0) + fee) * 100) / 100;
    const [row] = await owner.query<{ id: number }>(
      `insert into purchase_orders (supplier_id, needed_from, deliver_on, created_on, status, total, delivery_fee, note, confirmed_at, sent_at)
       values ($1, $2, $2, $3, $4, $5, $6, $7, case when $4 <> 'draft' then $3::date + time '10:00' end, case when $4 in ('sent', 'received') then $3::date + time '10:05' end)
       returning id`,
      [ids.suppliers[supplier], deliverOn, createdOn, status, total, fee, note],
    );
    for (const [key, quantity, unitCost, received] of lines) {
      await owner.query(
        `insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation, received_quantity) values ($1, $2, $3, $4, 'Sample order', $5)`,
        [row!.id, ids.stockItems[key], quantity, unitCost, received],
      );
    }
  };
  await order("Mill Direct Supply", "received", addDays(DEMO_SHOP.today, -9), addDays(DEMO_SHOP.today, -2), "", [["sugar", 80, 2.55, 80]], 15);
  await order("North Dairy Supply", "sent", addDays(DEMO_SHOP.today, -1), addDays(DEMO_SHOP.today, 1), "Check chilled items on arrival.", [["butter", 24, 8.45, 0], ["cream", 12, 12.8, 0]], 25);
  await order("Harvest Trade Co.", "draft", DEMO_SHOP.today, addDays(DEMO_SHOP.today, 2), "Regular pantry top-up.", [["flour", 40, 3.4, 0], ["biscuits", 24, 3.8, 0]], 0);

  // Last night's shelf count found 4 bottles of cream at the back of the chiller that expired
  // yesterday: an expired lot for the Owner to write off (a correction, so the ledger says why).
  await stock.record({ ingredientId: ids.stockItems.cream!, quantity: 4, kind: "adjustment", occurredAt: `${addDays(DEMO_SHOP.today, -1)}T20:30:00+08:00`, expiryDate: addDays(DEMO_SHOP.today, -1), note: "Shelf count: found at the back of the chiller" });
  return ids;
}
