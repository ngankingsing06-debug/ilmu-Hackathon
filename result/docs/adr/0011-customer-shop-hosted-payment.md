# A customer shop page whose payments go through a hosted payment page; only the gateway's signed webhook marks an order paid

Status: accepted 2026-12-04 by the user (grilling-log Q45; `stockvia-real-shop-spec.md` v7). Designs waiting for approval: `pic/stockvia-shop-1-customer.png`, `pic/stockvia-shop-2-backoffice.png`, `pic/stockvia-shop-3-real-week.png`, `pic/stockvia-shop-4-purchasing.png`.

The real shop gets a customer page on the shop's Vercel project. It has two modes behind one setting, `online_payment_live`: off (this week, almost certainly), customers reserve for pickup and pay at the counter; on (the demo now, the real shop once HitPay is approved and a test payment passes), delivery options and online payment. Customers browse the shop's products and the sets the Owner published from basket mining, enter a postcode, and, with online payment on, choose from up to 3 delivery options that code picks from live carrier quotes (fastest, cheapest, another carrier; EasyParcel couriers and Lalamove same-day), with pickup always shown as its own line. No model call is in the checkout path. The order goes straight to the Staff "Online" tab.

Customers pay on **HitPay's hosted payment page** (DuitNow QR, FPX, e-wallets). Stockvia creates one payment request per order and redirects. **Only HitPay itself, through its signed webhook or a server-side status call to its API, after the signature, the gateway request id, the amount and the currency are checked in code, marks an order paid, through one security-definer database function, `mark_paid`, which only the `rotipilot_payments` role may execute.** The return page never does, and no AI model takes part in deciding it. FPX and card refunds are done by the Owner in HitPay's dashboard; HitPay cannot refund DuitNow payments, so those are refunded by the Owner from the shop's bank app (research note `research/2026-12-04-customer-shop-payment-shipping-hosting.md`). Until the shop's HitPay account is approved, the real shop offers pickup paid at the counter and its own delivery paid at the door (Q46).

## Why

The user wanted customers to pay by DuitNow QR without Staff checking a bank app order by order, and was worried about how much there is to get right. Every large e-commerce platform solves this the same way: a per-order payment request at a payment gateway that reports back with a signed notification. With a hosted page, card and bank data never reach Stockvia (Terms 16.2), the gateway carries the payment licensing and fraud checks, and our code is two small, testable steps.

## Considered options

- **The shop's static DuitNow QR with screenshots checked by Staff**: free, but forged screenshots pass and Staff must check every payment in the bank app. Rejected by the user.
- **Static QR plus reading the bank's incoming-transfer emails, matched by a unique amount**: no gateway fees, but depends on the Owner's bank sending such emails (HLB and HSBC do; Maybank unconfirmed), breaks when the email format changes, and puts bank emails in our mailbox. Dropped by the user as too much to worry about.
- **Reading the bank account directly**: open finance in Malaysia is not available to a small shop yet, and using the Owner's online-banking login is against bank terms and unsafe. Rejected.
- **An existing store platform (EasyStore, Shopify) with its own payments**: least to build, but the mining-based sets and the reasoned delivery shortlist would live inside another platform, and its order API is unconfirmed. Not chosen.
- **WhatsApp ordering from the page**: no personal data stored, but the user wants orders to reach Staff directly.

## Consequences

- The shop now stores online customers' name, phone and address: a privacy notice at checkout and deletion 30 days after the order closes (spec, Security and privacy).
- The Owner must open a HitPay merchant account in the shop's name; HitPay's fees are deducted per payment.
- Stock is counted once: online orders stay reserved until the POS import that contains their ring-up.
- New Postgres roles `rotipilot_customer_web` (the customer page) and `rotipilot_payments` (the only role that may execute `mark_paid`) and new tables (spec, Data model additions); the grants test covers them.
- ADR-0008 (paying Suppliers by DuitNow hand-off) is unchanged: it is about money going out; this ADR is about money coming in.
- HitPay's sandbox takes Singapore sandbox accounts only and cannot test DuitNow or FPX; the demo shows the flow with a test card, labelled.
- The shop's Vercel project goes on Pro (Vercel's free plan is for non-commercial use); a decision for the user.

2026-12-04 addendum (grilling-log Q46–Q47): with online payment off, the real shop also offers **its own delivery, paid at the door** (cash, or DuitNow to the shop's own QR; the driver marks how it was paid; the Owner ticks each DuitNow door payment against the bank app). This money never passes through Stockvia either. Staff screens may show the amount to collect for such orders, and nothing else in money.

2026-12-04 addendum (review round 4): in-person orders are rung up in the POS with the real tender when the money is taken (pickup at handover, door orders on return from the run); only HitPay orders use an "Online" tender. The first door order from a phone is confirmed by a Staff call, and the Owner ticks each DuitNow door payment against the bank app.

2026-12-07 addendum (grilling-log Q57): with online payment on, a **pickup** order may also be paid online first, as the customer chooses ("Pay online now" or "Pay at the counter"); with it off, pickup stays paid at the counter. A prepaid pickup goes through HitPay and `mark_paid` exactly as a delivery does, is rung up in the POS with the "Online" tender at handover, and, if it is never collected, is refunded when its hold ends (FPX and card in HitPay's dashboard, DuitNow from the shop's bank app), the Owner seeing it among the refunds to do. Customers who came from the counter QR and pay cash are not affected.
