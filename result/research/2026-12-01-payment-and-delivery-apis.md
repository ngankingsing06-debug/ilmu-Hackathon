# Paying Suppliers and booking transport by API in Malaysia (2026-12-01)

Question: after the Owner reviews a negotiated deal and taps "Order", can the system (1) pay the Supplier and (2) book transport from the Supplier to the bakery? Context: ADR-0007 (`docs/adr/0007-semi-autonomous-agent-within-owner-limits.md`) currently keeps payment as a status and arranges no transport; competition rule 16.2 forbids collecting financial account data (`track-card.md`).

How to read this file:
- **[fetched]** = I read the page itself on 2026-12-01.
- **[search excerpt]** = I saw the claim only in a search-result summary of that official page, because the page itself would not load (JS-rendered, 403 or 404). Treat as unverified until someone opens it in a browser.
- **[unverified]** = no primary source found.
- Nothing was signed up for, installed or paid for.

---

## Part 1. Payment: the bakery sends money to a Supplier

### Summary table

| Provider | Sends money out (payout)? | Pay to DuitNow mobile number? | Test without KYC? | Fee per transfer |
|---|---|---|---|---|
| **Billplz** (Payment Order) | Yes | Only in V6, which is beta for selected merchants | Yes: free sandbox, dummy details | MYR 1.25 (Basic, free plan) / MYR 0.75 (Standard) |
| **CHIP** (CHIP Send) | Yes | Not stated | Staging, but credentials come from CHIP | RM 1 one-time per new recipient; other fees not read |
| **Xendit** | Yes (MYR, local RPP) | Not confirmed | Test Mode right after sign-up | Not published in docs read |
| **Curlec by Razorpay** | Claimed, but the API page reads as India's | Not confirmed | Not confirmed for Malaysia | Not listed on pricing page |
| **Stripe** | Not from a Malaysian sender | No | n/a | n/a |
| **HitPay** | Docs read describe only settlement to the merchant | DuitNow payouts "coming soon" (2023) | n/a | n/a |
| **iPay88** | No payout product found | No | n/a | n/a |
| **PayNet** (DuitNow operator) | API is for participants (banks, acquirers) | Yes, at network level | Sandbox via project request | n/a |

### 1.1 Billplz: Payment Order (best fit for a demo)

- Payment Order sends money from the Billplz account to Malaysian bank accounts. V5: "Payment Orders allow you to disburse funds to any bank account registered in Malaysia." Endpoints `POST /api/v5/payment_order_collections`, `POST /api/v5/payment_orders`, `GET /api/v5/payment_orders/{id}`, `GET /api/v5/payment_order_limit`. Required fields for a V5 order: `payment_order_collection_id`, `bank_code`, `bank_account_number`, `name`, `description`, `total`, `epoch`, `checksum` (HMAC-SHA512 with the X Signature key). Source [fetched]: https://support.billplz.com/api
- **V6 (beta, selected merchants only)** adds DuitNow IDs: "Payment Orders allow you to disburse funds to any bank account, e-wallet or DuitNow ID registered in Malaysia." Mobile numbers use `mode` `DN` with `id_type` `MBNO`; the recipient must have registered the ID with their bank or e-wallet first. V6 has its own Payment Order Limit, separate from V5. Callback is sent when status becomes `completed` or `refunded`; your endpoint must return HTTP 200 within 20 seconds, with 2 retries an hour apart. Source [fetched]: https://support.billplz.com/api
- **Pre-funding:** an order above the Payment Order Limit fails with HTTP 422 "You do not have enough payments"; the limit is topped up in the dashboard before calling the API. Source [search excerpt]: https://support.billplz.com/api and https://www.billplz.com/agreement
- **Sandbox:** base URL `https://www.billplz-sandbox.com/api/`; use `bank_code` `DUMMYBANKVERIFIED` for a successful Payment Order, "Any other bank code results in a failed transaction." Source [fetched]: https://support.billplz.com/api and https://support.billplz.com/guide/testing-in-sandbox-best-practices
- **Sandbox sign-up** takes about five minutes with dummy individual, organisation and bank details ("DUMMY BANK VERIFIED"); no real KYC. Source [search excerpt]: https://support.billplz.com/guide/create-a-sandbox-account
- **Fees:** Payment Order (DuitNow Transfer) MYR 1.25 per transaction on the free Basic plan, MYR 0.75 on Standard (MYR 999/year), payout "real-time". Source [fetched]: https://main.billplz.com/pricing
- **Production KYC and how long it takes:** [unverified]. The terms define Authorized Users as people who have gone through Billplz KYC ([search excerpt] https://www.billplz.com/agreement); no published timeline found.

### 1.2 CHIP: CHIP Send

- "Securely send money to businesses and individuals in real-time", "across all banks in Malaysia"; aimed at uses such as supplier payments. "A one-time verification fee of RM1 applies when adding a new recipient." Staging: "Need to experiment? Just request staging credentials." Source [fetched]: https://chip-in.asia/control/send
- Flow: allocate balance (Send Limit) → add the recipient's bank account → create a Send Instruction (`bank_account_id`, `amount`, `email`, `description`, `reference`). Staging base `https://staging-api.chip-in.asia/api`, production `https://api.chip-in.asia/api`; auth is Bearer token plus epoch and HMAC-SHA512 checksum; staging credentials come from the CHIP Account Manager; staging has a RM 1,000 daily limit. Source [search excerpt]: https://docs.chip-in.asia/chip-send/api-reference/test-integration and https://docs.chip-in.asia/openapi/chip-send.yaml
- DuitNow ID support: not mentioned [unverified]. Full payout pricing and onboarding requirements: not read [unverified].

### 1.3 Xendit

- Malaysia payouts: scheme "Local - RPP", currency MYR, estimated arrival "15 minutes", no cut-off, limit 10,000,000, use cases "B2B, B2C". The list of supported banks and e-wallets is an embedded table that did not load. Source [fetched]: https://docs.xendit.co/docs/payouts-malaysia and https://docs.xendit.co/docs/payouts-coverage-malaysia.md
- API: `POST https://api.xendit.co/v3/payouts`, header `api-version: 2025-09-01`, secret key with MONEY-OUT permission; `routing_type_1` enum includes `MOBILE_NO`, but the page does not tie it to DuitNow or Malaysia. Source [fetched]: https://docs.xendit.co/apidocs/create-payout-v3.md. **Paying a DuitNow mobile number via Xendit is [unverified].**
- Test Mode: sign-up gives "immediate access to our dashboard in Test Mode" with virtual funds; payout simulation "is only available in Test Mode" with a Development API key. Live Mode needs business verification; "we will verify your details within 14 working days". Source [fetched]: https://docs.xendit.co/docs/create-account and https://docs.xendit.co/docs/test-scenarios-payouts.md
- Malaysia entity rule: "Applications for Individuals and Sole Proprietors are only allowed for sub-accounts." Source [fetched]: https://docs.xendit.co/docs/malaysia-business-documents.md
- Fees: the docs point to a pricing page that returned 403. Payout fee amount [unverified]. Source [fetched]: https://docs.xendit.co/docs/transaction-fees.md

### 1.4 Curlec by Razorpay

- Curlec's docs site hosts the RazorpayX Payouts API, and the bank-account payout page lists Malaysia as a region, but its body only shows India's modes (`NEFT`, `RTGS`, `IMPS`), currency `INR` and amounts "in paise". Malaysian payout modes (DuitNow/IBG), currency handling and test mode are **[unverified]**. Source [fetched]: https://curlec.com/docs/api/x/payouts/create/bank-account/
- DuitNow at Curlec is documented as a **collection** method (DuitNow QR live, DuitNow Pay early access). Source [search excerpt]: https://curlec.com/docs/payments/payment-methods/duitnow
- Pricing page shows a "Payouts" tab with no fees. Source [fetched]: https://curlec.com/pricing/

### 1.5 Stripe

- Global Payouts can send to Malaysia (MYR), but "This list applies to all supported sender countries (US and UK)." A Malaysian bakery cannot be the sender. Source [fetched]: https://docs.stripe.com/global-payouts/recipient-countries

### 1.6 HitPay and iPay88

- HitPay's docs page on payouts describes settlement to the merchant: "A payout is the transfer of funds from HitPay to your bank account." No transfer-to-third-party API on that page. Source [fetched]: https://docs.hitpayapp.com/getting-started/payouts
- HitPay's 2023 payout-API announcement says Malaysian payouts use RTGS and "support for DuitNow payouts is coming soon". Source [search excerpt]: https://hitpayapp.com/sg/blog/payout-apis-disbursements. Current status [unverified].
- iPay88: no payout or disbursement API found; Bank Negara lists iPay88 (M) Sdn Bhd as a registered merchant acquirer (collection side). Source [search excerpt]: https://www.bnm.gov.my/-/ipay88-m-sdn-bhd. Absence of a payout product is [unverified].

### 1.7 PayNet (operator of DuitNow) and banks' own APIs

- PayNet's developer portal documents DuitNow Transfer "pay by proxy" (mobile number, NRIC, passport, army/police number, business registration number) and a proxy resolution enquiry to check a proxy before paying. Source [search excerpt]: https://docs.developer.paynet.my/docs/duitnow-transfer/integration/pay-by-proxy and https://docs.developer.paynet.my/docs/duitnow-transfer/integration/mapping-tables
- Sandbox access is requested per project in the Developer Portal, and the API uses PKI certificates uploaded to RPP. Source [search excerpt]: https://docs.developer.paynet.my/docs/donbawa-API-standards/PKI-management. This is built for participating institutions, not a small app [inference: who may join is on a knowledge-base page that returned 403].
- Bank corporate APIs (Maybank, CIMB, etc.): not researched in depth; these normally need a corporate banking relationship [unverified].

### 2. Paying to a DuitNow mobile number; paying a DuitNow QR by API

- **DuitNow ID as payee:** only **Billplz Payment Order V6** documents it (`mode` `DN`, `id_type` `MBNO`), and V6 is beta for selected merchants. Source [fetched]: https://support.billplz.com/api. Xendit's `MOBILE_NO` routing type is not documented as DuitNow [unverified].
- Each DuitNow ID links to one bank account at a time; only the receiver needs to register. Source [search excerpt]: https://paynet.my/faq/personal-duitnow.html and https://paynet.my/business-solutions/duitnow-transfer.html. Businesses can register their Business Registration Number (BRN) as a DuitNow ID. Source [fetched]: https://paynet.my/business-solutions/duitnow-transfer.html
- **"Pay this QR" by API:** every provider read treats DuitNow QR as a way to **collect** (Curlec, HitPay, Billplz "DuitNow QR (wallet) 1.5%"). No provider documents an API that pays someone else's DuitNow QR. Absence [unverified]. Sources: https://main.billplz.com/pricing [fetched], https://curlec.com/docs/payments/payment-methods/duitnow [search excerpt].
- **DuitNow Request** lets a merchant or biller send a payment request into the payer's e-banking inbox. Source [search excerpt]: https://docs.developer.paynet.my/docs/duitNow-request/introduction/overview. It is the Supplier who would request, through their own bank; not something our app can start [inference].

### 3. No gateway: "pay in your own banking app"

What the handoff can look like:
1. The order screen shows the Supplier's DuitNow ID (their mobile number or BRN), the amount, and a payment reference (e.g., the order number), with copy buttons.
2. The Owner opens their own banking app, pays by DuitNow Transfer to that ID; the bank shows the registered name before confirming [unverified: the name check is described for the API proxy enquiry, not confirmed from a consumer-facing page].
3. Or the app shows the Supplier's own DuitNow QR image (the Supplier provides it). Maybank MAE lets users "scan, be scanned or upload from gallery to make payment" ([search excerpt] https://www.maybank2u.com.my/maybank2u/malaysia/en/personal/services/digital_banking/mae_scan-and-pay.page); a CIMB FAQ says the QR can be uploaded from the gallery ([search excerpt] https://cimb.com.my/en/personal/help-support/faq/mobile-banking/the-new-cimb-clicks-app/qr-pay/can-i-use-qr-pay-to-transfer-money-to-my-friends-or-family.html). Other apps [unverified].
4. The Owner taps "Paid" (or uploads the receipt) and the order's payment status changes.

Limits:
- Fees: PayNet says sending and receiving is free for consumers up to RM 5,000; above that a fee "of RM0.50 may apply"; businesses should ask their bank. Sources [search excerpt]: https://paynet.my/faq/personal-duitnow.html and https://www.bnm.gov.my/documents/20124/943361/pd_IFTF_June2026.pdf
- Per-transaction limits are set by each bank [unverified: no central figure found].
- **Deep links** into bank apps to pre-fill a DuitNow transfer: no public, documented scheme found [unverified]. Plan on copy-and-paste or a QR image, not a deep link.
- The app cannot confirm the money arrived; status depends on the Owner (or the Supplier) confirming [inference].

---

## Part 2. Transport: Supplier → bakery, same city

### 4. Lalamove API (Malaysia)

- **Access:** register at the Partner Portal (partnerportal.lalamove.com); keys are in the Developers tab. Sandbox: "No additional credentials or approvals are required." Production keys need a Lalamove Wallet top-up. Sandbox keys start `pk_test`/`sk_test`, production `pk_prod`/`sk_prod`. Source [fetched]: https://developers.lalamove.com/
- Marketing page: "Easy self registration to use our API"; "You will need to top up real money as actual credits to generate the Production API Keys." No top-up amount and no onboarding time stated. Source [fetched]: https://www.lalamove.com/en-my/business/api-solutions
- **Base URLs:** sandbox `https://rest.sandbox.lalamove.com/v3`, production `https://rest.lalamove.com/v3`. **Auth:** HMAC-SHA256, `Authorization: hmac <token>`, plus `Market: MY` and `Request-ID` headers. Source [fetched]: https://developers.lalamove.com/
- **Malaysian cities:** Kuala Lumpur; Johor Bahru; Penang & Northern States; East Coast Malaysia. Prices to 1 decimal place. Phone numbers in E.164 (+60). Source [fetched]: https://developers.lalamove.com/
- **Endpoints:** `GET /v3/cities` (services per city with dimensions, load and special requests), `POST /v3/quotations` (`serviceType`, 2 to 16 `stops`, `language`; optional `scheduleAt`, `specialRequests`, `item`), `POST /v3/orders` (`quotationId`, sender, recipients), `GET /v3/orders/{id}`, `GET /v3/orders/{orderId}/drivers/{driverId}`, `DELETE /v3/orders/{orderId}`, `POST /v3/orders/{orderId}/priority-fee` (a tip, only before a driver accepts), `PATCH /v3/webhook`. Source [fetched]: https://developers.lalamove.com/
- **Quotes:** "Lalamove will honor the quotations for 5 minutes even when the price has changed"; if the price drops, the lower price applies; older quotes must be renewed. **Sandbox prices are "mock values for testing purposes only."** Source [fetched]: https://developers.lalamove.com/
- **Cancellation (API):** allowed while `ASSIGNING_DRIVER`, or within 5 minutes after a driver is matched; otherwise `ERR_CANCELLATION_FORBIDDEN`. Source [fetched]: https://developers.lalamove.com/
- **Webhooks:** `ORDER_STATUS_CHANGED`, `DRIVER_ASSIGNED`, `ORDER_AMOUNT_CHANGED`, `ORDER_REPLACED`, `WALLET_BALANCE_CHANGED`, `ORDER_EDITED`, `POD_STATUS_CHANGED`, `POP_STATUS_CHANGED`, `DELIVERY_CODE_STATUS_CHANGED`, `ORDER_CREATED`. Whether sandbox orders fire webhooks or progress through statuses is not stated [unverified]. Source [fetched]: https://developers.lalamove.com/
- **Food:** the `item.categories` field (e.g., `FOOD_DELIVERY`) "is currently only available in Thailand, Vietnam, and Hong Kong", so not Malaysia. Source [fetched]: https://developers.lalamove.com/
- **Vehicles in Malaysia (consumer site):** Motorcycle (≤10 kg, 0.4 m cube), Car (40 kg), Pickup 4x4 (250 kg), Van 7-ft (500 kg), Large Van 9-ft (800 kg), Small Lorry 10-ft (1,000 kg), Medium Lorry 14-ft (2,500 kg), Large Lorry 17-ft (4,000 kg), Large Lorry 20-ft (5,000 kg), plus open-lorry versions. No refrigerated vehicle on this page. Prices: "Please refer to our app/web app for accurate pricing." Source [fetched]: https://www.lalamove.com/en-my/
- **Refrigerated:** a Lalamove Malaysia blog post describes refrigerated Small 10-ft, Medium 14-ft and Large 17-ft lorries, priced in the app. Source [search excerpt; page returned 404]: https://www.lalamove.com/en-my/blog/lalamove-refrigerated-truck. Whether this is bookable through the API (as a `specialRequest` or service type) is **[unverified]**; check `GET /v3/cities` in sandbox.
- **Fees (Klang Valley):** cancellation after driver matched: Motorcycle RM 5, Car RM 8, 4x4 RM 10, Van RM 20, Small Lorry RM 30, Medium/Large Lorry RM 50; base fare charged if cancelled 20 minutes after matching or after the driver arrives. Extra stop RM 2 (motorcycle) to RM 12 (lorry). Waiting: car/motorcycle first 10 min free then RM 2 per 5 min. Source [fetched]: https://www.lalamove.com/en-my/all-vehicle-pricing-detail. Base fares and per-km rates are not published.

### 5. Other options

| Option | API | Sandbox | Access | Fit for fresh goods, same day |
|---|---|---|---|---|
| **EasyParcel** (aggregator) | Yes, incl. on-demand | Yes, free, self-serve | Self-serve developer account | Good for a demo; Lalamove and PandaGo bikes in sample responses |
| **GrabExpress** | Yes (Express API) | Staging, after agreement | Business development + commercial agreement | Same-city instant; not self-serve |
| **Pickupp** | Yes | Simulation tools in Merchant Portal | Contact api.support@pickupp.io | Same-day in West Malaysia; sandbox details unclear |

- **EasyParcel:** on-demand endpoints `POST /open_api/2026-09/ondemand/quotation` (the code samples say `/ondemand/quotations`), `POST /open_api/2026-09/ondemand/order`, `POST /open_api/2026-09/ondemand/list`. Quotes need ≥2 waypoints with coordinates. The sample response (Penang, MY) returns Lalamove options (Bike, Car, 4X4, Van, Large Van, Lorry 10-ft, Lorry 14-ft) and PandaGo Bike. Orders return a `tracking_url`; no webhooks described; no on-demand cancel endpoint documented. Sandbox: register a developer account, create an app, add a Sandbox connection; "The sandbox environment and test credits are completely free." Sandbox limits: "Shipment status will not update." Whether on-demand quotes work in sandbox is not stated [unverified]. GrabExpress is not in the on-demand sample [unverified whether offered]. Source [fetched]: https://easyparcel.github.io/OpenAPI
- **GrabExpress Express API:** four endpoints (quotes, deliveries, status, cancel) and a tracking webhook. Integration is not self-serve: contact Grab, commercial discussion and agreement with business development, give a webhook URL, test in staging, then production. Source [search excerpt; the page is JS-rendered]: https://developer.grab.com/products/express-api. Onboarding time [unverified]. Malaysian terms cap GrabExpress Bike at 43×43×43 cm and 10 kg. Source [search excerpt]: https://www.grab.com/my/terms-policies/transport-delivery-logistics/
- **Pickupp:** API docs with webhooks; "The Merchant Portal has tools to simulate the order lifecycle"; support at api.support@pickupp.io. Source [fetched]: https://api-docs.pickupp.io/. Malaysia coverage "all over West Malaysia" [search excerpt]: https://my.pickupp.io/en/. Sandbox URL, service types and onboarding time [unverified].
- **Cold chain:** none of the API docs read offers a temperature-controlled option in Malaysia [unverified]. For flour, sugar, butter in small amounts over a short city trip, a car or van may be enough; for cream, dairy and frozen dough this is a real gap [inference].

---

## What this means for us

### Can be demonstrated in sandbox within a week, with no approval
- **Transport: Lalamove sandbox.** Self-registration, sandbox keys with no approval; real quotation and order API with mock prices. We can show: quote several vehicle types → pick the cheapest that fits the load → place order → show order and cancel. Risk: sandbox may not advance statuses or fire webhooks [unverified]; plan to simulate driver progress ourselves if not. Production would need a wallet top-up (real money): not for this week.
- **Transport alternative: EasyParcel sandbox.** Free, self-serve, returns Lalamove and PandaGo options side by side, which suits "compare and choose". Status never updates in sandbox.
- **Payment: Billplz sandbox Payment Order (V5).** Free sandbox with dummy details; `DUMMYBANKVERIFIED` gives a successful transfer and a callback. It requires a bank code and account number field, but in sandbox it is a dummy value.
- **Payment: Xendit Test Mode** opens right after sign-up, but the Malaysian channel list and DuitNow support could not be confirmed; second choice.
- **No-gateway handoff** needs nothing: show DuitNow ID + amount + reference (+ the Supplier's QR image), Owner pays in their bank app and taps "Paid".
- Signing up for any sandbox is still a signup: per the brief, I did not do it; the user should decide.

### Needs signup and approval (not realistic for this week's demo)
- **Real payouts:** Billplz production (KYC, timeline unpublished [unverified]; must pre-fund the Payment Order Limit); Billplz V6 DuitNow ID (beta, selected merchants only); Xendit Live (up to 14 working days, and a sole proprietor only as a sub-account); CHIP Send (account manager, even for staging); Curlec (Malaysian payout details unconfirmed).
- **Real deliveries:** Lalamove production (top-up real money); GrabExpress (business agreement, staging after that, time unknown); Pickupp (contact support).
- **All real-money flows need a real bakery as the account holder** (the business does the KYC, owns the balance, and bears the fees). No bakery has signed up yet.

### What touches rule 16.2 ("no sensitive personal data, including financial accounts")
- **Storing a Supplier's bank account number** (needed by Billplz V5, CHIP Send, Xendit) is financial account data. For a sole-proprietor Supplier it is also personal. Avoid in the demo; use sandbox dummy values only.
- **DuitNow ID = mobile number or BRN** is not an account number, but a mobile number is personal data and it resolves to a bank account at the network. Lower risk than an account number; we already hold Supplier WhatsApp numbers for ADR-0007. A Supplier's BRN is business data, not personal [inference].
- **No-gateway handoff** keeps all banking inside the Owner's own banking app; we store only the payment status (and optionally the reference). This is what `track-card.md` already recommends ("record the payment status").
- **Transport APIs** need sender and recipient names, phone numbers and addresses (Lalamove `POST /v3/orders`). These are contact data, not 16.2's sensitive categories [inference]; the Supplier's and bakery's business addresses only.
- **KYC documents** for any live account go from the bakery to the provider, not through our app; our app should never upload or store them.

### Suggested shape (inference, for the user to decide)
1. Payment for the demo: the no-gateway handoff with DuitNow ID + reference + "Paid" button, plus (optional) a Billplz sandbox Payment Order to show "one tap pays" with a clear "sandbox" label.
2. Transport for the demo: Lalamove sandbox (or EasyParcel sandbox) quote comparison, with code choosing the cheapest vehicle that fits the load and a cap set by the Owner, matching ADR-0007's "code decides, not the model".
3. Both changes amend ADR-0007 ("Payment stays a status only, and the system arranges no transport"); a new ADR is needed if the user goes ahead.
