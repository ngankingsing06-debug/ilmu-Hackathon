// The counter poster (grilling-log Q55, Q59; pic/v3-customer/04): printed once and left on the counter for years,
// so it promises only what checkout offers today. Pickup is paid at the counter, or online once HitPay is live (Q57); delivery shows only when
// checkout has a way to deliver (checkout.tsx: a delivery area with times, or courier delivery once HitPay is live).

/** The poster's payment and delivery lines, as English keys to translate. */
export function posterPromises(info: { zones: unknown[]; slots: unknown[]; onlinePaymentLive: boolean }): string[] {
  const delivers = (info.zones.length > 0 && info.slots.length > 0) || info.onlinePaymentLive;
  // Q57: with the shop's HitPay live, a pickup can also be paid online at checkout.
  const pay = info.onlinePaymentLive ? "Pay online, or at the counter when you pick up" : "Pay at the counter when you pick up";
  return [pay, ...(delivers ? ["We deliver too"] : [])];
}

/** The poster's three steps, as English keys to translate. */
export const POSTER_STEPS = ["Scan", "Pick items or a recipe kit", "Show your pickup code"] as const;
