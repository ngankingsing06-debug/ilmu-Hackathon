import { createDemoState } from "./seed";
import { DEMO_TODAY, roundMoney, roundQuantity, shiftDate } from "./retail-types";
import type {
  Batch, DemoState, OrderStatus, Product, PurchaseOrder, Quote, RecommendationAction,
  Sale, SaleLine, StockMovement, Supplier, User,
} from "./retail-types";

export { createDemoState };
export { DEMO_TODAY, UNITS, shiftDate } from "./retail-types";
export type {
  Batch, DemoState, OrderStatus, Product, PurchaseOrder, PurchaseOrderLine, Quote,
  RecommendationAction, RecommendationEvent, Role, Sale, SaleLine, StockMovement, StockMovementType, Supplier, User,
} from "./retail-types";

const currency = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" });
export const money = (amount: number) => currency.format(amount);

type OptionalId<T extends { id: string }> = Omit<T, "id"> & { id?: string };

function find<T extends { id: string }>(items: T[], id: string, label: string): T {
  const item = items.find((item) => item.id === id);
  if (!item) throw new Error(`${label} could not be found.`);
  return item;
}

function idFor(state: DemoState, prefix: string) {
  return `${prefix}-${state.sequence + 1}`;
}

function required(value: string, label: string) {
  if (!value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}

function amount(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000_000) throw new Error(`${label} must be a valid non-negative amount.`);
  return roundMoney(value);
}

function quantity(value: number, label: string, allowZero = false) {
  if (!Number.isFinite(value) || value < 0 || (!allowZero && value === 0) || value > 1_000_000_000 || Math.abs(value - roundQuantity(value)) > 1e-8) {
    throw new Error(`${label} must be ${allowZero ? "non-negative" : "positive"} with up to three decimal places.`);
  }
  return roundQuantity(value);
}

function checkDate(date: string, label: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || shiftDate(date, 0) !== date) {
    throw new Error(`${label} must be a valid date in YYYY-MM-DD format.`);
  }
  return date;
}

function upsert<T extends { id: string }>(items: T[], item: T) {
  return items.some(({ id }) => id === item.id)
    ? items.map((previous) => previous.id === item.id ? item : previous)
    : [item, ...items];
}

function isExpired(batch: Batch) {
  return !!batch.expiry && batch.expiry < DEMO_TODAY;
}

export function stockOf(state: DemoState, productId: string) {
  return roundQuantity(state.batches.reduce((sum, batch) => (
    batch.productId === productId && !isExpired(batch) ? sum + batch.quantity : sum
  ), 0));
}

export const incomingStatuses: ReadonlySet<OrderStatus> = new Set(["Confirmed", "Ordered", "In Transit", "Partially Received"]);

export interface InventoryRow {
  product: Product;
  stock: number;
  status: "In stock" | "Low stock" | "Out of stock" | "Overstock";
  expiring: number;
  expired: number;
  value: number;
  incoming: number;
  batches: Batch[];
}

export function inventoryRows(state: DemoState): InventoryRow[] {
  const expiryLimit = shiftDate(DEMO_TODAY, 7);
  return state.products.map((product) => {
    const batches = state.batches.filter((batch) => batch.productId === product.id && batch.quantity > 0);
    const stock = stockOf(state, product.id);
    const expired = roundQuantity(batches.filter(isExpired).reduce((sum, batch) => sum + batch.quantity, 0));
    const expiring = roundQuantity(batches.filter((batch) => batch.expiry && !isExpired(batch) && batch.expiry <= expiryLimit).reduce((sum, batch) => sum + batch.quantity, 0));
    const incoming = roundQuantity(state.orders.filter((order) => incomingStatuses.has(order.status)).reduce((sum, order) => {
      const line = order.lines.find((line) => line.productId === product.id);
      return sum + (line ? line.quantity - line.received : 0);
    }, 0));
    const status = stock === 0 ? "Out of stock" : stock <= product.minStock ? "Low stock" : stock > product.maxStock ? "Overstock" : "In stock";
    return { product, stock, status, expiring, expired, value: roundMoney(stock * product.cost), incoming, batches };
  });
}

export function saveProduct(state: DemoState, input: OptionalId<Product>): DemoState {
  if (input.id) find(state.products, input.id, "Product");
  const sku = required(input.sku, "SKU").toUpperCase();
  const barcode = input.barcode.trim();
  if (state.products.some((item) => item.id !== input.id && item.sku.toUpperCase() === sku)) throw new Error("A product with this SKU already exists.");
  if (barcode && state.products.some((item) => item.id !== input.id && item.barcode === barcode)) throw new Error("A product with this barcode already exists.");
  const minStock = quantity(input.minStock, "Minimum stock", true);
  const maxStock = quantity(input.maxStock, "Maximum stock", true);
  if (maxStock < minStock) throw new Error("Maximum stock must be at least the minimum stock.");
  const product = {
    ...input, id: input.id ?? idFor(state, "product"),
    name: required(input.name, "Product name"), category: required(input.category, "Category"),
    brand: input.brand.trim(), unit: required(input.unit, "Unit"), sku, barcode,
    price: amount(input.price, "Selling price"), cost: amount(input.cost, "Cost price"), minStock, maxStock,
  };
  return { ...state, products: upsert(state.products, product), sequence: state.sequence + (input.id ? 0 : 1) };
}

export function archiveProduct(state: DemoState, id: string): DemoState {
  const product = find(state.products, id, "Product");
  return { ...state, products: upsert(state.products, { ...product, active: false }) };
}

function consumeStock(batches: Batch[], product: Product, count: number, batchId?: string, expiredOnly = false): Batch[] {
  const candidates = batches.filter((batch) => batch.productId === product.id && (!batchId || batch.id === batchId) && isExpired(batch) === expiredOnly)
    .sort((a, b) => (a.expiry ?? "9999").localeCompare(b.expiry ?? "9999") || a.receivedOn.localeCompare(b.receivedOn));
  if (roundQuantity(candidates.reduce((sum, batch) => sum + batch.quantity, 0)) < count) {
    throw new Error(`Not enough ${expiredOnly ? "expired" : "available"} stock for ${product.name}.`);
  }
  let remaining = count;
  const updated = new Map<string, number>();
  for (const batch of candidates) {
    if (remaining <= 0) break;
    const taken = Math.min(remaining, batch.quantity);
    updated.set(batch.id, roundQuantity(batch.quantity - taken));
    remaining = roundQuantity(remaining - taken);
  }
  return batches.map((batch) => updated.has(batch.id) ? { ...batch, quantity: updated.get(batch.id)! } : batch);
}

interface Adjustment {
  productId: string;
  type: "stock-in" | "stock-out" | "adjustment" | "damaged" | "expired";
  quantity: number;
  batchId?: string;
  expiry?: string;
  code?: string;
  note?: string;
}

export function adjustStock(state: DemoState, input: Adjustment): DemoState {
  const product = find(state.products, input.productId, "Product");
  const units = quantity(input.type === "adjustment" ? Math.abs(input.quantity) : input.quantity, "Quantity");
  const adds = input.type === "stock-in" || (input.type === "adjustment" && input.quantity > 0);
  const movement: StockMovement = {
    id: idFor(state, "move"), productId: product.id, type: input.type,
    quantity: adds ? units : -units, date: DEMO_TODAY, note: input.note?.trim() ?? "",
  };
  let batches: Batch[];
  if (adds && input.batchId) {
    const batch = find(state.batches, input.batchId, "Batch");
    if (batch.productId !== product.id || isExpired(batch)) throw new Error("Choose an unexpired batch for this product.");
    batches = upsert(state.batches, { ...batch, quantity: roundQuantity(batch.quantity + units) });
  } else if (adds) {
    const expiry = input.expiry ? checkDate(input.expiry, "Expiry date") : undefined;
    if (expiry && expiry < DEMO_TODAY) throw new Error("Incoming stock must have a current or future expiry date.");
    const batch: Batch = { id: idFor(state, "batch"), productId: product.id, quantity: units, expiry, code: input.code?.trim() || idFor(state, "LOT"), receivedOn: DEMO_TODAY };
    batches = [batch, ...state.batches];
  } else {
    batches = consumeStock(state.batches, product, units, input.batchId, input.type === "expired");
  }
  return { ...state, batches, movements: [movement, ...state.movements], sequence: state.sequence + 1 };
}

function checkout(state: DemoState, sale: Sale, reduceStock: boolean): DemoState {
  if (state.sales.some(({ id }) => id === sale.id)) throw new Error("This transaction already exists.");
  let batches = state.batches;
  const movements: StockMovement[] = [];
  if (reduceStock) {
    for (const [index, line] of sale.lines.entries()) {
      const product = find(state.products, line.productId, "Product");
      batches = consumeStock(batches, product, line.quantity);
      movements.push({ id: `${sale.id}-${index}`, productId: line.productId, type: "sale", quantity: -line.quantity, date: sale.date, note: sale.id });
    }
  }
  return { ...state, batches, movements: [...movements, ...state.movements], sales: [sale, ...state.sales] };
}

function saleTotal(lines: SaleLine[], discount: number) {
  const subtotal = roundMoney(lines.reduce((sum, line) => sum + roundMoney(line.quantity * line.unitPrice), 0));
  if (discount > subtotal) throw new Error("Discount cannot exceed the transaction subtotal.");
  return roundMoney(subtotal - discount);
}

export function completeSale(state: DemoState, input: {
  lines: { productId: string; quantity: number }[];
  discount: number;
  channel?: Sale["channel"];
}): DemoState {
  if (!input.lines.length) throw new Error("Add a product before completing the sale.");
  const combined = new Map<string, number>();
  for (const line of input.lines) {
    const units = quantity(line.quantity, "Sale quantity");
    combined.set(line.productId, roundQuantity((combined.get(line.productId) ?? 0) + units));
  }
  const lines = Array.from(combined, ([productId, units]) => {
    const product = find(state.products, productId, "Product");
    if (!product.active) throw new Error(`${product.name} is archived.`);
    return { productId, quantity: units, unitPrice: product.price, unitCost: product.cost };
  });
  const discount = amount(input.discount, "Discount");
  const sale: Sale = { id: idFor(state, "TX"), date: DEMO_TODAY, lines, discount, total: saleTotal(lines, discount), channel: input.channel ?? "POS" };
  return { ...checkout(state, sale, true), sequence: state.sequence + 1 };
}

function csvCells(text: string, separator: string) {
  const fields: string[] = [];
  let quoted = false;
  let cell = "";
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        cell += '"';
        index++;
      } else quoted = !quoted;
    } else if (character === separator && !quoted) {
      fields.push(cell.trim());
      cell = "";
    } else cell += character;
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  return [...fields, cell.trim()];
}

export function importSalesCsv(state: DemoState, text: string, mode: "history-only" | "deduct-current" = "deduct-current"): DemoState {
  const [heading, ...rows] = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  if (!heading || !rows.some((row) => row.trim())) throw new Error("CSV must include a header and at least one sales row.");
  const separator = heading.includes(";") ? ";" : ",";
  const headers = csvCells(heading, separator).map((header) => header.toLowerCase());
  const keys = ["transaction_id", "date", "sku", "quantity", "unit_price"] as const;
  if (!keys.every((key) => headers.includes(key)) || new Set(headers).size !== headers.length) {
    throw new Error("Use unique CSV headers including transaction_id, date, sku, quantity and unit_price.");
  }
  const transactions = new Map<string, Sale>();
  for (const [index, row] of rows.entries()) {
    if (!row.trim()) continue;
    try {
      const cells = csvCells(row, separator);
      if (cells.length !== headers.length) throw new Error("The number of fields does not match the header.");
      const value = (field: string) => cells[headers.indexOf(field)] ?? "";
      const id = `CSV-${required(value("transaction_id"), "Transaction ID")}`;
      const date = checkDate(value("date"), "Transaction date");
      if (date > DEMO_TODAY) throw new Error("Transaction date is after the demo date.");
      const sku = required(value("sku"), "SKU").toUpperCase();
      const product = state.products.find((product) => product.sku.toUpperCase() === sku);
      if (!product) throw new Error(`SKU ${sku} does not exist.`);
      if (mode === "deduct-current" && date === DEMO_TODAY && !product.active) throw new Error(`SKU ${sku} is archived.`);
      const units = quantity(Number(required(value("quantity"), "Quantity")), "Quantity");
      const unitPrice = amount(Number(required(value("unit_price"), "Unit price")), "Unit price");
      const discount = value("discount") ? amount(Number(value("discount")), "Discount") : undefined;
      const line: SaleLine = { productId: product.id, quantity: units, unitPrice, unitCost: product.cost };
      const existing = transactions.get(id);
      if (existing) {
        if (existing.date !== date || (discount !== undefined && existing.discount !== 0 && existing.discount !== discount)) throw new Error("Rows for the same transaction must have matching dates and discounts.");
        existing.lines.push(line);
        if (discount !== undefined) existing.discount = discount;
      } else transactions.set(id, { id, date, discount: discount ?? 0, total: 0, lines: [line], channel: "CSV import" });
    } catch (error) {
      throw new Error(`CSV row ${index + 2}: ${error instanceof Error ? error.message : "Invalid row."}`);
    }
  }
  let result = state;
  for (const sale of transactions.values()) {
    sale.total = saleTotal(sale.lines, sale.discount);
    const prior = state.sales.find(({ id }) => id === sale.id);
    if (prior) {
      const compare = (item: Sale) => JSON.stringify([
        item.date, item.discount,
        item.lines.map(({ productId, quantity, unitPrice }) => JSON.stringify([productId, quantity, unitPrice])).sort(),
      ]);
      if (compare(prior) !== compare(sale)) throw new Error(`Transaction ${sale.id} was already imported with different details.`);
    } else result = checkout(result, sale, mode === "deduct-current" && sale.date === DEMO_TODAY);
  }
  if (result === state) throw new Error("All transactions in this file have already been imported.");
  return result;
}

export function saveSupplier(state: DemoState, input: OptionalId<Supplier>): DemoState {
  const previous = input.id ? find(state.suppliers, input.id, "Supplier") : undefined;
  const supplier = { ...previous, ...input, id: input.id ?? idFor(state, "supplier"), name: required(input.name, "Supplier name"), contact: input.contact.trim(), email: input.email.trim(), phone: input.phone.trim() };
  if (state.suppliers.some((item) => item.id !== supplier.id && item.name.toLowerCase() === supplier.name.toLowerCase())) throw new Error("A supplier with this name already exists.");
  return { ...state, suppliers: upsert(state.suppliers, supplier), sequence: state.sequence + (input.id ? 0 : 1) };
}

export function saveQuote(state: DemoState, input: Omit<Quote, "id" | "updatedOn"> & { id?: string }): DemoState {
  const supplier = find(state.suppliers, input.supplierId, "Supplier");
  const product = find(state.products, input.productId, "Product");
  if (!supplier.active || !product.active) throw new Error("Select an active supplier and product.");
  const existing = input.id ? find(state.quotes, input.id, "Quotation") : state.quotes.find((quote) => quote.productId === input.productId && quote.supplierId === input.supplierId);
  if (existing && (existing.productId !== input.productId || existing.supplierId !== input.supplierId)) throw new Error("Create a new quotation to change the product or supplier.");
  if (!Number.isSafeInteger(input.leadTime) || input.leadTime < 0 || input.leadTime > 365) throw new Error("Lead time must be a whole number from 0 to 365 days.");
  const quote: Quote = {
    ...input, id: existing?.id ?? idFor(state, "quote"), updatedOn: DEMO_TODAY,
    unitCost: amount(input.unitCost, "Unit cost"), minimum: quantity(input.minimum, "Minimum order", true),
    packSize: quantity(input.packSize, "Pack size"), deliveryFee: amount(input.deliveryFee, "Delivery fee"),
    discount: amount(input.discount, "Discount"),
  };
  return {
    ...state, quotes: upsert(state.quotes, quote),
    quoteHistory: existing ? [existing, ...state.quoteHistory] : state.quoteHistory,
    sequence: state.sequence + (existing ? 0 : 1),
  };
}

export function createOrder(state: DemoState, input: {
  id?: string; supplierId: string;
  lines: { productId: string; quantity: number; unitCost: number }[];
  expectedOn: string; deliveryFee: number; discount: number; note?: string;
}): DemoState {
  const supplier = find(state.suppliers, input.supplierId, "Supplier");
  if (!supplier.active) throw new Error("Select an active supplier.");
  if (!input.lines.length) throw new Error("Add at least one product to the purchase order.");
  if (new Set(input.lines.map((line) => line.productId)).size !== input.lines.length) throw new Error("Each product may appear only once on the purchase order.");
  const old = input.id ? find(state.orders, input.id, "Purchase order") : undefined;
  if (old && old.status !== "Draft") throw new Error("Only draft purchase orders can be edited.");
  const lines = input.lines.map((line) => {
    const product = find(state.products, line.productId, "Product");
    if (!product.active) throw new Error(`${product.name} is archived.`);
    const units = quantity(line.quantity, "Purchase quantity");
    return { ...line, quantity: units, unitCost: amount(line.unitCost, "Unit cost"), received: 0 };
  });
  const deliveryFee = amount(input.deliveryFee, "Delivery fee");
  const discount = amount(input.discount, "Discount");
  if (discount > roundMoney(lines.reduce((sum, line) => sum + roundMoney(line.quantity * line.unitCost), deliveryFee))) throw new Error("Discount cannot exceed the order subtotal plus delivery.");
  const expectedOn = checkDate(input.expectedOn, "Expected delivery");
  if (expectedOn < DEMO_TODAY) throw new Error("Expected delivery cannot be before the demo date.");
  const order: PurchaseOrder = {
    id: old?.id ?? idFor(state, "PO"), supplierId: supplier.id, status: "Draft",
    createdOn: old?.createdOn ?? DEMO_TODAY, expectedOn, lines, deliveryFee, discount, note: input.note?.trim() ?? "",
  };
  return { ...state, orders: upsert(state.orders, order), sequence: state.sequence + (old ? 0 : 1) };
}

const orderTransitions: Record<OrderStatus, ReadonlyArray<OrderStatus>> = {
  Draft: ["Pending Confirmation", "Cancelled"],
  "Pending Confirmation": ["Confirmed", "Cancelled", "Draft"],
  Confirmed: ["Ordered", "Cancelled"],
  Ordered: ["In Transit", "Cancelled"],
  "In Transit": ["Cancelled"],
  "Partially Received": [],
  Received: [],
  Cancelled: [],
};

export function setOrderStatus(state: DemoState, id: string, status: OrderStatus): DemoState {
  const order = find(state.orders, id, "Purchase order");
  if (!orderTransitions[order.status].includes(status)) throw new Error(`Cannot move an order from ${order.status} to ${status}.`);
  return { ...state, orders: upsert(state.orders, { ...order, status }) };
}

export function receiveOrder(state: DemoState, id: string, received: {
  productId: string; quantity: number; expiry?: string; code?: string;
}[]): DemoState {
  const order = find(state.orders, id, "Purchase order");
  if (!incomingStatuses.has(order.status)) throw new Error("Confirm the order before receiving goods.");
  if (new Set(received.map((line) => line.productId)).size !== received.length) throw new Error("Enter a single receipt quantity for each product.");
  const batches: Batch[] = [];
  const movements: StockMovement[] = [];
  const updates = new Map<string, number>();
  for (const [index, item] of received.entries()) {
    const line = order.lines.find((line) => line.productId === item.productId);
    if (!line) throw new Error("This product is not on the purchase order.");
    const units = quantity(item.quantity, "Received quantity", true);
    if (units === 0) continue;
    if (units > roundQuantity(line.quantity - line.received)) throw new Error("Received quantity cannot exceed the outstanding quantity.");
    const expiry = item.expiry ? checkDate(item.expiry, "Expiry date") : undefined;
    if (expiry && expiry < DEMO_TODAY) throw new Error("Incoming stock must have a current or future expiry date.");
    updates.set(item.productId, roundQuantity(line.received + units));
    batches.push({ id: `${idFor(state, "batch")}-${index}`, productId: item.productId, code: item.code?.trim() || `${order.id}-${state.sequence + 1}-${index + 1}`, quantity: units, expiry, receivedOn: DEMO_TODAY });
    movements.push({ id: `${idFor(state, "move")}-${index}`, productId: item.productId, type: "receipt", quantity: units, date: DEMO_TODAY, note: order.id });
  }
  if (!updates.size) throw new Error("Enter a received quantity for at least one item.");
  const lines = order.lines.map((line) => ({ ...line, received: updates.get(line.productId) ?? line.received }));
  const status = lines.every((line) => line.received === line.quantity) ? "Received" : "Partially Received";
  return { ...state, orders: upsert(state.orders, { ...order, lines, status }), batches: [...batches, ...state.batches], movements: [...movements, ...state.movements], sequence: state.sequence + 1 };
}

export function saveUser(state: DemoState, input: OptionalId<User>): DemoState {
  if (input.id) find(state.users, input.id, "User");
  const name = required(input.name, "Name");
  const email = required(input.email, "Email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
  if (state.users.some((user) => user.id !== input.id && user.email.toLowerCase() === email)) throw new Error("This email is already assigned to a user.");
  const users = upsert(state.users, { ...input, id: input.id ?? idFor(state, "user"), name, email });
  if (!users.some((user) => user.role === "Owner" && user.active)) throw new Error("Keep at least one active owner.");
  return { ...state, users, sequence: state.sequence + (input.id ? 0 : 1) };
}

export function recordRecommendation(state: DemoState, productId: string, action: RecommendationAction, note = ""): DemoState {
  find(state.products, productId, "Product");
  const suggestions = new Set(state.dismissedSuggestions);
  if (action === "Reopened") suggestions.delete(productId);
  if (action === "Dismissed") suggestions.add(productId);
  return { ...state, dismissedSuggestions: [...suggestions], recommendationHistory: [{ productId, action, date: DEMO_TODAY, note }, ...state.recommendationHistory] };
}
