import { redirect } from "next/navigation";
import { appMode } from "../mode";

/**
 * The demo's purchasing path (Compare quotes, a negotiation per item, Needs you, purchase-order drafts sent by
 * hand) is not the real shop's: there the agent asks every Supplier and the Owner says Yes on Ready to order.
 * Two paths at once ordered twice in build review round 3 (important 3), so in shop mode these pages go to
 * Ready to order, and an order draft cannot be marked sent.
 */
export function oldPurchasingPage(to = "/owner/ready"): void {
  if (appMode(process.env) === "shop") redirect(to);
}

/** In shop mode only Returns are sent from Messages: a purchase-order draft is refused. */
export function refuseOrderDraftInShop(id: string): void {
  if (appMode(process.env) === "shop" && id.startsWith("order:")) {
    throw new Error("In the shop, orders go out from Ready to order after your Yes");
  }
}
