// Type-only: the screens package's data shapes (erased at build time, nothing from the backend ships).
import type { ReturnMethod, StaffDelivery, StaffDeliveryLine } from "../../packages/screens/index";

export type { ReturnMethod, StaffDelivery, StaffDeliveryLine };

/** One thing Staff do while receiving; the route's Server Action runs it through `screens`. */
export type ReceiveOp =
  | { kind: "open" }
  | { kind: "readInvoice"; photoRef: string; dataUri?: string }
  | { kind: "skipInvoice" }
  | { kind: "chooseArrived"; lineId: number; arrived: number }
  | { kind: "removeLine"; lineId: number }
  | { kind: "addItem"; ingredient: string; quantity: number }
  | { kind: "photographGoods"; photoRef: string; dataUri?: string }
  | { kind: "removeGoodsPhoto"; photoRef: string }
  | { kind: "decide"; lineId: number; rejected: number }
  | { kind: "readLabel"; lineId: number; photoRef: string; dataUri?: string }
  | { kind: "setExpiry"; lineId: number; date: string }
  | { kind: "close"; returnMethods: Record<number, ReturnMethod> };

/** Errors come back as values: Next hides thrown Server Action messages in production. */
export type ReceiveResult = { ok: true; delivery: StaffDelivery; legible?: boolean } | { ok: false; error: string };

export type Act = (key: string, op: ReceiveOp) => Promise<ReceiveResult>;

/** Goods photos one Delivery keeps (screens keeps the last 5). */
export const GOODS_PHOTO_LIMIT = 5;

export type Step = "invoice" | "goods" | "check" | "labels" | "confirm" | "done";

/** "300" or "6 l" or "2.5 kg": pieces carry no unit word. */
export const qty = (n: number | null, unit: string) => (n === null ? "—" : unit === "pcs" || unit === "" ? `${n}` : `${n} ${unit}`);
