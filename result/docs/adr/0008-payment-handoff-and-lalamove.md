# After the Owner taps "Order": pay by DuitNow hand-off, deliver by the Supplier or a booked Lalamove van

Status: accepted 2026-12-01 (grilling-log Q36). Follows ADR-0007; replaces its "payment stays a status, no transport".

When the AI agent has agreed a deal within the Owner's limits and the Owner has looked at it and tapped "Order", the system carries the order through:

- **Payment, DuitNow hand-off.** The order screen shows the Supplier's DuitNow ID (their mobile number or business registration number), the amount and a payment reference, and their DuitNow QR image if they gave one. The Owner pays in their own bank app and taps "Paid"; the system records the status and the reference. No bank account number is stored (competition rule 16.2 forbids collecting financial account data), and the bakery needs no merchant account or KYC, so a real bakery can use it on day one.
- **Payment, direct (demo and later).** The same payment interface has a Billplz Payment Order adapter. In the demo it runs on Billplz's free sandbox to show "tap Order, the Supplier is paid". Using it with real money needs the bakery's own Billplz account, KYC, prefunding and the Supplier's bank account details, so it stays off for real bakeries until they choose it.
- **Transport.** The agent first asks the Supplier whether they deliver. If they do (the usual case for a small bakery), nothing is booked. If not, the system asks Lalamove for quotes for the vehicle types that suit the load and picks the cheapest suitable one, then books it after the Owner's tap. "Suitable" is decided in code: weight and volume must fit, eggs and other fragile goods never go by motorcycle, and chilled goods (cream, butter) get the shortest trip and a note to the driver, since Lalamove lists no refrigerated vehicle in Malaysia. The demo uses Lalamove's self-service sandbox; real bookings need the bakery to top up its Lalamove wallet.

Both payment and transport sit behind replaceable interfaces, so a provider can change without changing the flow.

## Why

The user wants one tap from an agreed deal to "paid and on its way". Direct payouts in Malaysia need merchant KYC (days to weeks) and the Supplier's bank account, which the competition rules forbid collecting; the hand-off gives the same one-tap flow with the bank app doing the transfer. Research: `research/2026-12-01-payment-and-delivery-apis.md`.

## Consequences

- The user signs up for free sandbox accounts: Lalamove (self-service sandbox key) and Billplz (sandbox). Keys go only in `app/.env`.
- Lalamove sandbox prices are mock values; quotes are honoured for 5 minutes; cancellation is only possible while a driver is being assigned or within 5 minutes of a match.
- "Paid" in the hand-off is the Owner's word, not a bank confirmation.

## 2026-12-04 addendum (real shop, `stockvia-real-shop-spec.md`)

In the real shop this week, DuitNow IDs are **not stored**. Whether a proxy ID such as a phone or business registration number counts as a "financial account" under Terms 16.2 is unclear. The Owner pays from the Supplier's own invoice and taps "Paid". The hand-off screen with a stored ID stays in the demo.

2026-12-04: customer payments (money coming in) are decided separately in ADR-0011: a hosted HitPay page whose signed webhook marks orders paid. This ADR still covers paying Suppliers.
