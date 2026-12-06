import { appMode } from "../mode";

/** Staff tabs whose screens exist so far. */
export const STAFF_READY = ["/staff", "/staff/receive", "/staff/shelf-check"];

/**
 * The Staff tab bar: in the real shop it also has "Online" (ticket real-shop/11: the customer shop's orders)
 * and no shelf check (the retail shop has no shelf list yet); the demo keeps its three tabs.
 */
export const staffReady = () => (appMode(process.env) === "shop" ? ["/staff", "/staff/receive", "/staff/online"] : STAFF_READY);
