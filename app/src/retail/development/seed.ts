import { DEMO_TODAY, roundMoney, shiftDate } from "./retail-types";
import type { Batch, DemoState, Product, PurchaseOrder, Quote, Sale, SaleLine, Supplier } from "./retail-types";

export const sampleShop = {
  name: "Northline Supply",
  initials: "NS",
  businessType: "Independent retail & wholesale",
  currencyLabel: "MYR · Malaysian ringgit",
  quoteBenchmark: { productId: "flour", quantity: 100 },
};

const samplePackages: Record<string, { packaging: string; photo?: string; familyId?: string }> = {
  flour: { packaging: "5 kg bag", photo: "wheat-flour" },
  butter: { packaging: "250 g pack", photo: "lurpak" },
  cheese: { packaging: "28.3 g packet", photo: "philadelphia" },
  cream: { packaging: "1 L bottle" },
  chips: { packaging: "340 g bag", photo: "guittard" },
  cocoa: { packaging: "250 g pack" },
  sugar: { packaging: "1 kg", familyId: "mill-field-sugar" },
  "sugar-small": { packaging: "500 g bag", familyId: "mill-field-sugar" },
  biscuits: { packaging: "400 g pack" },
  "baking-powder": { packaging: "230 g tin", photo: "rumford" },
  "oat-milk": { packaging: "Barista Edition · 1 L", photo: "oatly" },
};

const item = (id: string, name: string, sku: string, category: string, brand: string, unit: string, price: number, cost: number, minStock: number, maxStock: number): Product => ({
  id, name, sku, barcode: `95587610${String(parseInt(sku.slice(-3), 10)).padStart(4, "0")}`, category, brand, unit, price, cost, minStock, maxStock, active: true,
  packaging: samplePackages[id]?.packaging,
  familyId: samplePackages[id]?.familyId,
  image: samplePackages[id]?.photo ? `/sample-products/${samplePackages[id].photo}.webp` : undefined,
});

const products = [
  item("flour", "Wheat Flour", "PAN-101", "Pantry", "Pride of the West", "pack", 5.9, 3.2, 30, 180),
  item("butter", "Unsalted Butter", "DAI-102", "Chilled", "Lurpak", "pack", 12.9, 8.45, 24, 130),
  item("cheese", "Cream Cheese", "DAI-103", "Chilled", "Philadelphia", "pack", 15.8, 9.4, 18, 100),
  item("cream", "Whipping Cream", "DAI-104", "Chilled", "Dairy Coast", "bottle", 19.9, 12.8, 18, 80),
  item("chips", "Semisweet Chocolate Chips", "PAN-105", "Pantry", "Guittard", "pack", 13.6, 7.95, 12, 75),
  item("cocoa", "Cocoa Powder", "PAN-106", "Pantry", "Cocoa Lane", "pack", 18.5, 10.5, 10, 52),
  item("sugar", "Fine Granulated Sugar", "PAN-107", "Pantry", "Mill & Field", "kg", 4.75, 2.55, 25, 145),
  item("biscuits", "Digestive Biscuits", "SNA-108", "Snacks", "Grove & Grain", "pack", 6.8, 3.8, 12, 115),
  item("baking-powder", "Baking Powder", "PAN-109", "Pantry", "Rumford", "pack", 5.3, 2.4, 8, 65),
  item("tools", "Baking Tools Set", "TOL-110", "Housewares", "Good Measure", "box", 24.9, 14.9, 2, 20),
  item("storage", "Reusable Storage Box", "TOL-111", "Housewares", "Good Measure", "piece", 11.5, 6.4, 4, 28),
  item("oat-milk", "Oat Milk", "BEV-112", "Beverages", "Oatly", "carton", 9.2, 5.1, 6, 48),
  item("sugar-small", "Fine Granulated Sugar", "PAN-113", "Pantry", "Mill & Field", "pack", 2.8, 1.4, 4, 75),
];

const suppliers: Supplier[] = [
  { id: "mill-direct", name: "Mill Direct Supply", contact: "Maya Tan", email: "maya@milldirect.example", phone: "+60 12-555 4101", active: true, isContract: true },
  { id: "harvest", name: "Harvest Trade Co.", contact: "Daniel Lim", email: "daniel@harvest.example", phone: "+60 12-555 4102", active: true, isContract: false },
  { id: "north-dairy", name: "North Dairy Supply", contact: "Aina Rahman", email: "aina@northdairy.example", phone: "+60 12-555 4103", active: true, isContract: false },
  { id: "coast", name: "Coastline Wholesale", contact: "Sara Lee", email: "sara@coastline.example", phone: "+60 12-555 4104", active: true, isContract: false },
];

const quote = (id: string, supplierId: string, productId: string, unitCost: number, minimum: number, packSize: number, deliveryFee: number, leadTime: number, discount = 0): Quote => ({
  id, supplierId, productId, unitCost, minimum, packSize, deliveryFee, leadTime, discount, updatedOn: shiftDate(DEMO_TODAY, -2),
});

const quotes = [
  quote("q-flour-mill", "mill-direct", "flour", 3.2, 40, 10, 30, 1),
  quote("q-flour-harvest", "harvest", "flour", 3.4, 20, 5, 0, 1),
  quote("q-flour-coast", "coast", "flour", 3.05, 100, 25, 22, 5),
  quote("q-butter-dairy", "north-dairy", "butter", 8.45, 24, 12, 25, 1),
  quote("q-butter-harvest", "harvest", "butter", 8.7, 12, 12, 0, 2),
  quote("q-butter-coast", "coast", "butter", 7.9, 48, 12, 20, 5, 12),
  quote("q-cheese-dairy", "north-dairy", "cheese", 9.4, 12, 6, 0, 2),
  quote("q-cheese-harvest", "harvest", "cheese", 9.8, 12, 6, 0, 1),
  quote("q-cream-dairy", "north-dairy", "cream", 12.8, 12, 6, 15, 2),
  quote("q-cream-harvest", "harvest", "cream", 13.2, 12, 6, 0, 1),
  quote("q-chips-harvest", "harvest", "chips", 7.95, 10, 5, 0, 2),
  quote("q-cocoa-harvest", "harvest", "cocoa", 10.5, 10, 5, 0, 2),
  quote("q-sugar-mill", "mill-direct", "sugar", 2.55, 25, 5, 15, 2),
  quote("q-biscuits-harvest", "harvest", "biscuits", 3.8, 16, 8, 8, 1),
  quote("q-biscuits-coast", "coast", "biscuits", 3.5, 32, 8, 14, 5),
  quote("q-powder-mill", "mill-direct", "baking-powder", 2.4, 20, 5, 15, 2),
  quote("q-tools-coast", "coast", "tools", 14.9, 4, 2, 14, 4),
  quote("q-storage-harvest", "harvest", "storage", 6.4, 12, 6, 0, 3),
  quote("q-milk-dairy", "north-dairy", "oat-milk", 5.1, 12, 6, 0, 3),
];

const batch = (productId: string, quantity: number, index: number, expiryDays?: number): Batch => ({
  id: `seed-batch-${productId}-${index}`, productId, quantity,
  code: `LOT-${products.find((product) => product.id === productId)?.sku.slice(-3)}${index}`,
  receivedOn: shiftDate(DEMO_TODAY, index === 1 ? -10 : -3),
  expiry: expiryDays === undefined ? undefined : shiftDate(DEMO_TODAY, expiryDays),
});

const batches = [
  batch("flour", 28, 1, 125), batch("butter", 18, 1, 21), batch("cheese", 12, 1, 3),
  batch("cheese", 23, 2, 40), batch("cream", 8, 1, 2), batch("cream", 8, 2, 24),
  batch("cream", 4, 3, -1), batch("chips", 56, 1, 142), batch("cocoa", 94, 1, 182),
  batch("sugar", 81, 1, 265), batch("sugar-small", 20, 1, 212), batch("biscuits", 44, 1, 108),
  batch("baking-powder", 42, 1, 260), batch("tools", 37, 1), batch("storage", 32, 1),
];

const orders: PurchaseOrder[] = [
  {
    id: "PO-1003", supplierId: "north-dairy", createdOn: shiftDate(DEMO_TODAY, -2), expectedOn: shiftDate(DEMO_TODAY, 3),
    status: "In Transit", deliveryFee: 15, discount: 0, note: "Check chilled items on arrival.",
    lines: [{ productId: "butter", quantity: 24, unitCost: 8.45, received: 0 }, { productId: "cream", quantity: 12, unitCost: 12.8, received: 0 }],
  },
  {
    id: "PO-1002", supplierId: "harvest", createdOn: shiftDate(DEMO_TODAY, -1), expectedOn: shiftDate(DEMO_TODAY, 2),
    status: "Pending Confirmation", deliveryFee: 0, discount: 0, note: "Regular pantry top-up.",
    lines: [{ productId: "flour", quantity: 40, unitCost: 3.4, received: 0 }, { productId: "biscuits", quantity: 24, unitCost: 3.8, received: 0 }],
  },
  {
    id: "PO-1001", supplierId: "mill-direct", createdOn: shiftDate(DEMO_TODAY, -9), expectedOn: shiftDate(DEMO_TODAY, -3),
    status: "Received", deliveryFee: 15, discount: 0, note: "",
    lines: [{ productId: "sugar", quantity: 80, unitCost: 2.55, received: 80 }],
  },
];

function historicalSales() {
  const sales: Sale[] = [];
  const lookup = Object.fromEntries(products.map((product) => [product.id, product]));
  const makeLines = (items: [productId: string, quantity: number][]) => items.map<SaleLine>(([productId, quantity]) => {
    const product = lookup[productId]!;
    return { productId, quantity, unitPrice: product.price, unitCost: product.cost };
  });
  for (let offset = -55; offset <= 0; offset++) {
    const date = shiftDate(DEMO_TODAY, offset);
    const variation = (Math.abs(offset) * 137) % 13;
    const busierDay = new Date(`${date}T00:00:00Z`).getUTCDay() === 6;
    const recent = offset >= -6;
    const baskets: [string, number][][] = [
      [["flour", 4 + (variation % 4) + (recent ? 8 : 2)], ["sugar", 2 + variation % 5]],
      [["butter", 5 + (variation % 4) + (recent ? 7 : 1)], ["flour", 2 + variation % 3]],
      [["cheese", (variation % 3) + 1], ["cream", (variation % 2) + 1], ["biscuits", 1 + variation % 3]],
      [["chips", 2 + variation % 4], ["baking-powder", 1 + variation % 3]],
      [["sugar", 1 + variation % 3], ["flour", 2 + variation % 6]],
    ];
    if (variation % 3 !== 0) baskets.push([["cheese", 1], ["cream", 1], ["biscuits", 2]]);
    if (busierDay || variation > 8) baskets.push([["butter", 1 + variation % 3], ["chips", 2], ["flour", 10]]);
    if (variation % 4 === 0) baskets.push([["cream", 2 + variation % 3], ["biscuits", 1], ["chips", 1]]);
    if (variation % 4 === 1) baskets.push([["cocoa", 2 + variation % 3], ["sugar", 4.5]]);
    if (offset <= -32 && variation % 4 === 0) baskets.push([["tools", 1], ["storage", 1]]);
    if (offset === -17) baskets.push([["storage", 2]]);
    if (offset <= -40 && variation % 5 === 0) baskets.push([["oat-milk", 2]]);
    for (const [index, items] of baskets.entries()) {
      const lines = makeLines(items);
      const subtotal = lines.reduce((sum, line) => sum + roundMoney(line.quantity * line.unitPrice), 0);
      const discount = variation === 7 && index === 1 ? 3 : 0;
      sales.push({ id: `TX-${900 + sales.length}`, date, lines, discount, total: roundMoney(subtotal - discount), channel: index === 0 && offset < 0 ? "CSV import" : "POS" });
    }
  }
  return sales.reverse();
}

export function createDemoState(): DemoState {
  const sales = historicalSales();
  return {
    sequence: 2000,
    products: products.map((product) => ({ ...product })),
    suppliers: suppliers.map((supplier) => ({ ...supplier })),
    batches: batches.map((batch) => ({ ...batch })),
    orders: orders.map((order) => ({ ...order, lines: order.lines.map((line) => ({ ...line })) })),
    quotes: quotes.map((quote) => ({ ...quote })),
    quoteHistory: quotes.filter(({ productId }) => ["flour", "butter", "cheese"].includes(productId)).map((entry) => ({ ...entry, unitCost: roundMoney(entry.unitCost - 0.15), updatedOn: shiftDate(DEMO_TODAY, -24) })),
    sales,
    movements: [
      ...sales.filter(({ date }) => date >= shiftDate(DEMO_TODAY, -2)).flatMap((sale) => sale.lines.map((line, index) => ({
        id: `seed-sale-${sale.id}-${index}`, type: "sale" as const, productId: line.productId, quantity: -line.quantity, date: sale.date, note: sale.id,
      }))),
      { id: "seed-receipt", type: "receipt", productId: "sugar", quantity: 80, date: shiftDate(DEMO_TODAY, -3), note: "PO-1001" },
      { id: "seed-damaged", type: "damaged", productId: "cream", quantity: -2, date: shiftDate(DEMO_TODAY, -5), note: "Damaged bottle caps" },
      { id: "seed-expired", type: "expired", productId: "cheese", quantity: -3, date: shiftDate(DEMO_TODAY, -6), note: "Expiry write-off" },
      { id: "seed-in", type: "stock-in", productId: "flour", quantity: 55, date: shiftDate(DEMO_TODAY, -7), note: "Opening delivery" },
    ],
    users: [
      { id: "demo-owner", name: "Alex Tan", email: "alex@demo.example", role: "Owner", active: true },
      { id: "demo-staff", name: "Jamie Lee", email: "jamie@demo.example", role: "Staff", active: true },
    ],
    dismissedSuggestions: [],
    recommendationHistory: [],
  };
}
