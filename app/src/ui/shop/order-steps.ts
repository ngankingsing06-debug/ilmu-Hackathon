// My order's progress (pic/v3-customer/03, screen 9), read from the order's real status and times. Pickup is paid
// at the counter (ADR-0011), so picking up and paying are one step; an order paid online has its own "Paid" step.
import type { MyOrder } from "../../packages/customer-shop/index";

export type StepKey = "placed" | "ready" | "pickedUp" | "call" | "packed" | "onTheWay" | "atDoor" | "paid" | "packing" | "sent" | "delivered";
export interface Step {
  key: StepKey;
  /** English; the screen translates it. */
  label: string;
  done: boolean;
  /** When it happened, if the order knows. */
  at: string | null;
}

export function orderSteps(o: MyOrder): Step[] {
  const placed: Step = { key: "placed", label: "Order placed", done: true, at: o.placedAt };
  if (o.kind === "pickup" && (o.paidOnline || o.status === "awaiting_payment")) {
    // Paid online before pickup (grilling-log Q57): paying is its own step, and picking up is only picking up.
    const pickedUp = o.status === "picked_up";
    return [
      placed,
      { key: "paid", label: "Paid", done: o.paidOnline && o.paidAt !== null, at: o.paidAt },
      { key: "ready", label: "Ready for pickup", done: o.setAsideAt !== null || pickedUp, at: o.setAsideAt },
      { key: "pickedUp", label: "Picked up", done: pickedUp, at: pickedUp ? o.closedAt : null },
    ];
  }
  if (o.kind === "pickup") {
    const pickedUp = o.status === "picked_up";
    return [
      placed,
      { key: "ready", label: "Ready for pickup", done: o.setAsideAt !== null || pickedUp, at: o.setAsideAt },
      { key: "pickedUp", label: "Picked up and paid", done: pickedUp, at: pickedUp ? o.paidAt ?? o.closedAt : null },
    ];
  }
  if (o.kind === "door") {
    const delivered = o.status === "handed_over";
    return [
      placed,
      ...(o.needsCall ? [{ key: "call" as const, label: "The shop calls you to confirm", done: o.calledAt !== null, at: o.calledAt }] : []),
      { key: "packed", label: "Packed", done: o.setAsideAt !== null, at: o.setAsideAt },
      { key: "onTheWay", label: "On the way", done: o.outAt !== null, at: o.outAt },
      { key: "atDoor", label: "Delivered and paid at the door", done: delivered, at: delivered ? o.paidAt : null },
    ];
  }
  const paid = o.paidAt !== null && o.status !== "cancelled";
  return [
    placed,
    { key: "paid", label: "Paid", done: paid, at: o.paidAt },
    { key: "packing", label: "Packing", done: o.packedAt !== null, at: o.packedAt },
    { key: "sent", label: o.delivery?.kind === "lalamove" ? "Rider on the way" : "With the courier", done: o.status === "handed_over", at: null },
    // The carrier does not tell the shop when it arrived.
    { key: "delivered", label: "Delivered", done: false, at: null },
  ];
}
