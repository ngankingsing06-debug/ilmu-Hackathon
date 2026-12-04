// Props of the Owner's client components. src/ui may not import the screens package (dependency rule),
// so these mirror the screen types structurally; a mismatch fails the typecheck where the route passes them.

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export interface PosImport {
  receipts: number;
  lines: number;
  duplicates: number;
  changedReceipts: string[];
  unknownProducts: string[];
  skipped: { line: number; reason: string }[];
}

export type PosColumn = "receipt_id" | "sold_at" | "time" | "product" | "quantity" | "unit_price" | "line_total";
export interface PosFormat {
  columns: Partial<Record<PosColumn, string>>;
  dates: "iso" | "dmy";
}

export interface PlanItem {
  product: string;
  planned: number;
  suggested: number;
  lastWeek: number | null;
  reason: string;
  costPerUnit: number | null;
}
export interface Plan {
  date: string;
  items: PlanItem[];
}

export interface BuyLine {
  id: number;
  ingredient: string;
  unit: string;
  quantity: number;
  suggested: number;
  packSize: number;
  unitPrice: number | null;
  explanation: string;
}
export interface Buy {
  deliverOn: string;
  total: number | null;
  orders: { id: number; supplier: string; contract: boolean; total: number | null; lines: BuyLine[] }[];
  unassigned: { ingredient: string; unit: string; quantity: number; explanation: string }[];
  short: { ingredient: string; unit: string; short: number; firstShortOn: string }[];
  sentTonight: number;
  rejectedToday: { supplier: string; ingredient: string; quantity: number; unit: string }[];
}

export interface Message {
  id: string;
  kind: "order" | "price" | "return";
  supplier: string;
  on: boolean;
  text: string;
  link: string;
  amount: number | null;
  summary?:
    | { kind: "order"; deliverOn: string; contract: boolean; lines: { ingredient: string; quantity: number; unit: string }[] }
    | { kind: "price"; ingredient: string; currentPrice: number; quotedPrice: number }
    | { kind: "return"; ingredient: string; quantity: number; unit: string; windowEnds: string };
  note: string;
  skipped: boolean;
}
export interface Messages {
  messages: Message[];
  demo: boolean;
}

export type Reply = "agreed" | "changed" | "declined";
export type Outcome = "ok" | "declined" | "credited" | "replaced";
export interface Tracking {
  sentTonight: number;
  skippedTonight: number;
  orders: { id: number; supplier: string; deliverOn: string; total: number | null; status: "confirmed" | "sent" | "received" | "cancelled"; contract: boolean; reply: Reply | null; paid: boolean; monthly: boolean; paymentDueOn: string | null }[];
  returns: {
    id: number;
    supplier: string;
    ingredient: string;
    quantity: number;
    unit: string;
    value: number | null;
    status: "draft" | "requested" | "replied" | "replaced" | "refunded" | "credited" | "refused";
    windowEnds: string;
    onDelivery: boolean;
  }[];
}
