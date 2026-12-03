export const DEMO_TODAY = "2026-11-30";
export const UNITS = ["piece", "pack", "bottle", "box", "carton", "kg", "L"] as const;

export type Role = "Owner" | "Staff";

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  brand: string;
  unit: string;
  price: number;
  cost: number;
  minStock: number;
  maxStock: number;
  active: boolean;
  image?: string;
  packaging?: string;
  familyId?: string;
}

export interface Batch {
  id: string;
  productId: string;
  quantity: number;
  expiry?: string;
  code: string;
  receivedOn: string;
}

export type StockMovementType = "stock-in" | "stock-out" | "adjustment" | "damaged" | "expired" | "sale" | "receipt";

export interface StockMovement {
  id: string;
  productId: string;
  type: StockMovementType;
  quantity: number;
  date: string;
  note: string;
}

export interface SaleLine {
  productId: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
}

export interface Sale {
  id: string;
  date: string;
  lines: SaleLine[];
  total: number;
  discount: number;
  channel: "POS" | "CSV import";
}

export interface Supplier {
  id: string;
  name: string;
  contact: string;
  email: string;
  phone: string;
  active: boolean;
  isContract?: boolean;
}

export interface Quote {
  id: string;
  supplierId: string;
  productId: string;
  unitCost: number;
  minimum: number;
  packSize: number;
  deliveryFee: number;
  leadTime: number;
  discount: number;
  updatedOn: string;
}

export type OrderStatus =
  | "Draft" | "Pending Confirmation" | "Confirmed" | "Ordered"
  | "In Transit" | "Partially Received" | "Received" | "Cancelled";

export interface PurchaseOrderLine {
  productId: string;
  quantity: number;
  unitCost: number;
  received: number;
}

export interface PurchaseOrder {
  id: string;
  supplierId: string;
  lines: PurchaseOrderLine[];
  status: OrderStatus;
  createdOn: string;
  expectedOn: string;
  deliveryFee: number;
  discount: number;
  note: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
}

export type RecommendationAction = "Dismissed" | "Draft created" | "Reopened";

export interface RecommendationEvent {
  productId: string;
  action: RecommendationAction;
  date: string;
  note: string;
}

export interface DemoState {
  sequence: number;
  products: Product[];
  batches: Batch[];
  movements: StockMovement[];
  sales: Sale[];
  suppliers: Supplier[];
  quotes: Quote[];
  quoteHistory: Quote[];
  orders: PurchaseOrder[];
  users: User[];
  dismissedSuggestions: string[];
  recommendationHistory: RecommendationEvent[];
}

export function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function roundQuantity(value: number) {
  return Math.round(Number((value * 1000).toPrecision(12))) / 1000;
}

export function roundMoney(value: number) {
  return Math.round(Number((value * 100).toPrecision(12))) / 100;
}
