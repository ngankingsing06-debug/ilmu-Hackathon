/**
 * Receiving a Delivery: photograph the invoice (lines pre-fill), photograph the goods (each
 * line gets a suggestion), a person confirms every line, then close. Closing is the only moment
 * stock changes: the Accepted Quantity is received, the Rejected Quantity becomes a Return draft.
 */
import type { Session } from "../db/index.js";
import type { Photo, Vision } from "../vision/index.js";
import { receivingOn } from "./lib/receiving.js";

export { closestLine, labelCheck, packsPerCase, type LabelVerdict } from "./lib/label-check.js";

export type LineStatus = "pending" | "accept_suggested" | "needs_inspection" | "reject_suggested" | "confirmed";

export interface DeliveryLineView {
  id: number;
  ingredient: string;
  invoiceItem: string | null;
  deliveredQuantity: number | null;
  acceptedQuantity: number | null;
  rejectedQuantity: number | null;
  expiryDate: string | null;
  aiStatus: "fresh" | "questionable" | "spoiled" | null;
  aiConfidence: number | null;
  aiDefects: string | null;
  status: LineStatus;
  /** Present only for the Owner. */
  unitPrice?: number | null;
}

export interface DeliveryView {
  id: number;
  supplier: string;
  receivedAt: Date;
  status: "open" | "closed";
  lines: DeliveryLineView[];
}

export interface InvoiceOutcome {
  /** Invoice items that matched no known ingredient; Staff add them by hand. */
  unmatched: string[];
  /** Lines not taken at all, such as a negative refund or discount line. */
  skipped: { item: string; reason: string }[];
  /** Lines in a unit the ingredient is not counted in ("10 tray" of eggs counted in pcs): the quantity is left for Staff. */
  checkQuantity: { item: string; invoiceQuantity: number; invoiceUnit: string; ingredientUnit: string; invoiceUnitPrice: number | null }[];
  /** Set when the photo could not be read at all. */
  unreadable?: string;
}

export interface Receiving {
  /** `purchaseOrderId`: the order this Delivery brings, when known (closing it receives that order). */
  start(input: { supplierId: number; receivedAt: string; purchaseOrderId?: number | null }): Promise<number>;
  readInvoice(deliveryId: number, photo: Photo): Promise<InvoiceOutcome>;
  addLine(deliveryId: number, input: { ingredientId: number; deliveredQuantity: number }): Promise<number>;
  /**
   * Each item the photo shows updates the line it names. `unmatchedItems`: items no line matched;
   * Staff check them (the photo is kept on the lines still waiting, as evidence).
   */
  inspectGoods(deliveryId: number, photo: Photo): Promise<{ unmatchedItems: string[] }>;
  /**
   * Forget what every goods photo said on the lines not yet decided (a photo was taken off): they wait for a
   * photo again. Goods that arrived expired stay a suggested rejection. Decided lines are untouched.
   */
  clearInspection(deliveryId: number): Promise<void>;
  /**
   * Read the expiry label of one line. An illegible label leaves the date for Staff to type with `setExpiry`.
   * A date before the day the Delivery arrived (`expiredOnArrival`) turns the line into a suggested rejection,
   * even if it was confirmed: a person decides again.
   */
  readExpiry(lineId: number, photo: Photo): Promise<{ legible: boolean; expiryDate: string | null; expiredOnArrival: boolean }>;
  setExpiry(lineId: number, expiryDate: string): Promise<{ expiredOnArrival: boolean }>;
  /** The person's decision for one line. Accepted Quantity = delivered − rejected. */
  confirmLine(lineId: number, input: { rejectedQuantity: number; deliveredQuantity?: number }): Promise<void>;
  /** Remove a line read wrongly (not on the truck, read twice). Only before it is confirmed, on an open Delivery. */
  removeLine(lineId: number): Promise<void>;
  close(deliveryId: number): Promise<void>;
  get(deliveryId: number): Promise<DeliveryView>;
}

export function receivingFor(session: Session, vision: Vision): Receiving {
  return receivingOn(session, vision);
}
