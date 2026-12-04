# Customer web shop: payment, shipping, hosting and PDPA facts (2026-12-04)

Question: what do HitPay, EasyParcel, Lalamove, Vercel Hobby, Supabase Free and Malaysia's amended PDPA actually allow, for a Stockvia customer shop (browse, postcode, 3 best delivery options, HitPay hosted checkout, signed webhook marks the order paid)?

How to read this file:
- **[fetched]** = I read the official page itself on 2026-12-04.
- **[search excerpt]** = seen only in a search-result summary of that page (page would not load or is a PDF I could not read as text).
- **[secondary]** = a law-firm or third-party summary, not the regulator or vendor.
- **[unverified]** = no primary source found.
- **[inference]** = my reasoning, not a source.
- Nothing was signed up for, installed, run or paid for. Earlier related notes: `result/research/2026-12-01-payment-and-delivery-apis.md` (Lalamove, EasyParcel on-demand, payouts).

---

## Decision-relevant facts (top 10)

1. **DuitNow and FPX cannot be tested in HitPay's sandbox, and the sandbox is a Singapore account.** The sandbox guide says "Choose Singapore as your business country"; simulated methods are cards, PayNow QR, ShopeePay, GrabPay, GrabPay PayLater, Atome. The DuitNow and FPX method pages mark "Sandbox Testing" unsupported. So the demo path is: sandbox with `card` (test card 4242...) and PayNow; real DuitNow/FPX only after the shop's live account is verified. ([sandbox](https://docs.hitpayapp.com/apis/guide/sandbox), [duitnow](https://docs.hitpayapp.com/payment-methods/duitnow), [fpx](https://docs.hitpayapp.com/payment-methods/fpx)) [fetched]
2. **DuitNow payments cannot be refunded through HitPay** ("DuitNow payments cannot be refunded through HitPay"); FPX and cards can (dashboard and `POST /v1/refund`). A refund for a DuitNow order (e.g. an out-of-stock item) must be a manual bank transfer by the shop. ([duitnow](https://docs.hitpayapp.com/payment-methods/duitnow), [refund API](https://docs.hitpayapp.com/apis/refund/refund)) [fetched]
3. **Live HitPay needs an SSM-registered business** (sole proprietor = SSM Business Profile) plus representative ID and selfie; approval time is not published. Start the shop's verification now; it is the longest unknown on the timeline. ([requirements-my](https://docs.hitpayapp.com/onboarding/requirements-my), [business-verification](https://docs.hitpayapp.com/setup/business-verification)) [fetched; time unverified]
4. **Webhook = `Hitpay-Signature` header = hex HMAC-SHA256 of the raw JSON body, keyed with that webhook endpoint's salt** (not the API-key salt). Register endpoints in the dashboard or via `POST /v1/webhook-events`; HTTPS public URL only. The per-request `webhook` field is called deprecated in the guide. Retry policy is not documented, so also verify by `GET` on the payment request after redirect. ([events](https://docs.hitpayapp.com/apis/guide/events), [online-payments](https://docs.hitpayapp.com/apis/guide/online-payments)) [fetched; retries unverified]
5. **HitPay fees (MY pricing page): DuitNow QR 1.2%, FPX RM2.50 flat, local cards 1.2% + RM1, no monthly fee; fees are not returned on refund.** HitPay's own blog pages say FPX 1.8% + RM0.40 (conflict). ([pricing](https://www.hitpayapp.com/my/pricing)) [fetched]
6. **EasyParcel rate check is OAuth 2.0 (Authorization Code) against the shop's EasyParcel account, `POST https://api.easyparcel.com/open_api/2026-09/shipment/quotations`, needs only sender/receiver `postcode` + `country` + `weight`** (dimensions and state optional). Not-topped-up live accounts are capped at 10 quotes/min and 100/day, so the shop must top up before launch. ([OpenAPI](https://easyparcel.github.io/OpenAPI)) [fetched]
7. **Chilled goods: EasyParcel's MY prohibited list bans "perishable foodstuffs that need refrigeration" for normal couriers;** the only chilled option seen is Celsius Express City-Chilled (from RM29.70, drop-off at City-Link branches with freezers, West Malaysia only, Klang Valley next working day). Butter/cream products must either be excluded from parcel delivery or routed to Lalamove same-day / self-pickup. ([prohibited](https://easyparcel.com/my/prohibited/) [search excerpt], [Celsius](https://easyparcel.com/my/couriers/celsius-express/celsius-express-city-chilled/) [fetched])
8. **Vercel Hobby: "only ... for your personal or non-commercial use"; cron only once per day with ±59 min precision; functions max 300 s, 2 GB / 1 vCPU; default region `iad1` (US).** A real shop taking payments is commercial use, so plan on Pro ($20/month) for production. Set the function region to Singapore (`sin1`) next to Supabase. ([terms](https://vercel.com/legal/terms), [cron](https://vercel.com/docs/cron-jobs/usage-and-pricing), [limits](https://vercel.com/docs/functions/limitations), [pricing](https://vercel.com/pricing)) [fetched]
9. **Supabase Free: 500 MB DB, 1 GB storage, 5 GB egress, pause after 7 days of low activity, no automatic backups ("Not included"), Singapore `ap-southeast-1` available.** Use the transaction pooler on port 6543 (no named prepared statements with `pg`); `SET`/`SET LOCAL` must run inside the transaction, which matches our `set local role` pattern. Run our own `supabase db dump` / `pg_dump` off-site. ([pricing](https://supabase.com/pricing), [pausing](https://supabase.com/docs/guides/platform/project-pausing), [backups](https://supabase.com/docs/guides/platform/backups), [connecting](https://supabase.com/docs/guides/database/connecting-to-postgres), [regions](https://supabase.com/docs/guides/platform/regions)) [fetched]
10. **PDPA: privacy notice must be "in the national and English languages" (s.7(3)); breach notification to the Commissioner within 72 hours and to affected customers within 7 days of that, since 1 June 2025; storing data in Singapore is a s.129 cross-border transfer needing a basis** (consent after notice, contract necessity, or a TIA showing substantially similar law) and transfer records. ([s.7](https://lawplayer.com/my/article/act-709/s-7) [secondary], [DBN summary](https://privacymatters.dlapiper.com/2025/03/malaysia-guidelines-issued-on-data-breach-notification-and-data-protection-officer-appointment/) [secondary], [CBPDT summary](https://cms.law/en/int/legal-updates/malaysian-guidelines-on-cross-border-data-transfers) [secondary]; official PDFs could not be read as text)

---

## 1. HitPay (Malaysia)

### Payment Request API
- Endpoint: `POST https://api.hit-pay.com/v1/payment-requests`; sandbox `POST https://api.sandbox.hit-pay.com/v1/payment-requests`. Source [fetched]: https://docs.hitpayapp.com/apis/guide/online-payments
- Auth header `X-BUSINESS-API-KEY` (Settings > API Keys); guide also says send `Content-Type: application/x-www-form-urlencoded` and `X-Requested-With: XMLHttpRequest`. Source [fetched]: same.
- Required fields: the guide says "Mandatory fields are `amount` and `currency`"; the API reference schema marks only `currency` as required, and `amount` "should be greater than 0.3". Treat both as required [inference]. Sources [fetched]: online-payments guide; https://docs.hitpayapp.com/apis/payment-request/create-request
- Other fields: `reference_number` (max 255, "map to your internal reference number"), `redirect_url` (max 1028; payment request id and status appended as query args), `payment_methods[]`, `email`, `name`, `phone` (E.164), `purpose`, `expires_after` (e.g. "5 minutes"), `allow_repeated_payments` (default false), `metadata` (≤50 keys). Response: `id`, `url` (checkout link), `status` ∈ `pending|completed|failed|expired|canceled|inactive`. Source [fetched]: create-request.
- `webhook` field: the guide says it "is **deprecated** and should not be used"; the API reference still lists it without a deprecation mark (conflict). Register endpoints instead. Sources [fetched]: both pages above.
- MY `payment_methods` enums: `duitnow` (online + in-person), `fpx` (online only), `card`, `touch_n_go`, `grabpay_direct`, `shopee_pay`, `razer_maybankqr`. Boost is not listed. Source [fetched]: https://docs.hitpayapp.com/apis/guide/payment-methods-reference
- DuitNow: "automatically available to all business-verified Malaysian merchants"; min MYR 0.01, max MYR 999,999 local. Source [fetched]: https://docs.hitpayapp.com/payment-methods/duitnow

### Webhook
- Events relevant to us: `payment_request.completed`, `payment_request.failed`; also `charge.created` (payment completed) and `charge.updated` ("when a payment is refunded or partially refunded"; no separate refund event listed). Source [fetched]: https://docs.hitpayapp.com/apis/guide/events
- Headers: `Hitpay-Signature`, `Hitpay-Event-Type` (e.g. `completed`), `Hitpay-Event-Object` (e.g. `payment_request`), `User-Agent: HitPay v2.0`. Source [fetched]: online-payments guide.
- Signature: "HMAC-SHA256 of the raw JSON body, using that webhook endpoint's salt", hex digest, constant-time compare. The API-key salt is for legacy callbacks that carry an `hmac` field. The guide's Node sample re-serialises `req.body`, which may not match raw bytes; verify on the raw body. Sources [fetched]: events page, online-payments guide.
- Registration: dashboard (page names both "API Keys" and "Developers → Webhooks"), or `POST /v1/webhook-events`, `PUT /v1/webhook-events/{id}`. "The URL must use HTTPS and resolve to a public destination." Source [fetched]: events page.
- Retries, success status code, event-id idempotency: **not documented** [unverified]. Each payload has an `id`, but the docs do not say whether it is the event or the object. Idempotency to use [inference]: key the order update on the payment request `id` (and `reference_number` = our order id), make "mark paid" a no-op if already paid, and on redirect call `GET /v1/payment-requests/{id}` as a fallback.
- Sandbox webhook source IP `54.179.156.147`. Source [fetched]: https://docs.hitpayapp.com/apis/guide/sandbox

### Sandbox
- Base `https://api.sandbox.hit-pay.com`; register at https://dashboard.sandbox.hit-pay.com/register with test details, enable methods in Settings > Payment Methods, keys in Settings > API Keys. "Choose **Singapore** as your business country." No verification needed. Sandbox and production are "completely separate accounts". Test cards: 4242 4242 4242 4242 (success), 4000 0000 0000 0002 (declined). QR methods: scan with a phone camera to auto-simulate success. Source [fetched]: https://docs.hitpayapp.com/apis/guide/sandbox
- DuitNow and FPX: "Sandbox Testing" marked unsupported. Sources [fetched]: duitnow and fpx method pages. Whether MYR is accepted in a Singapore sandbox account [unverified].

### Merchant onboarding (Malaysia)
- Entity types: Sole Proprietor (SSM Business Profile), Company (SSM Company Profile), LLP (LLP Profile from SSM), Club/Society/Charity. Exception: "Business License for Sabah-based businesses not registered with SSM". Unregistered individuals are not listed. Representative does ID verification + selfie; LOA if the representative is not in the SSM document. Sole proprietors may use a personal bank account in the owner's name; companies need a corporate account. Source [fetched]: https://docs.hitpayapp.com/onboarding/requirements-my
- Approval time: not stated. Payments are enabled "Upon successful completion of the verification process". Source [fetched]: https://docs.hitpayapp.com/setup/business-verification
- Settlement: docs say HitPay Balance (DuitNow, e-wallets) "T + 2 Calendar Days", cards via Stripe "T + 1 Business Day", minimum payout RM 5, payout schedule Daily/Weekly/Monthly; first card payout "held for 7–14 days". The pricing page says FPX T+1 business day, DuitNow and e-wallets T+2 **business** days (calendar vs business conflict). Sources [fetched]: https://docs.hitpayapp.com/getting-started/payouts, https://www.hitpayapp.com/my/pricing

### Fees (Malaysia)
| Method | Pricing page | Note |
|---|---|---|
| DuitNow QR | 1.2% | same in-person |
| FPX | RM2.50 flat | HitPay blog pages say 1.8% + RM0.40 [search excerpt] (conflict) |
| Local cards | 1.2% + RM1 | |
| International cards | 3% + RM1, +2% FX | |
| Touch 'n Go | 1.9% | |
| GrabPay | 2% | |
| ShopeePay | 2.2% | |
| Setup / monthly | none | |

Source [fetched]: https://www.hitpayapp.com/my/pricing. Conflicting FPX figure: [search excerpt] https://hitpayapp.com/my/blog/payment-processing-fees-malaysia-2026

### Refunds
- Dashboard: Transactions > transaction > Refund > Confirm; empty amount = full refund; partial allowed. "fees are not refunded". Time limit per method is in a table that did not load [unverified]. MY chargeback fee 200 MYR. Source [fetched]: https://docs.hitpayapp.com/payments/refund
- API: `POST /v1/refund` with `amount`, `payment_id`; optional `Idempotency-Key` header ("Repeating the same request with the same key within 24 hours returns the first response"; rolling out sandbox first). Source [fetched]: https://docs.hitpayapp.com/apis/refund/refund
- Not refundable: DuitNow ("cannot be refunded through HitPay"), Atome (MY), WeChatPay (MY). FPX: "Refund Supported" and "Refund API Support" ticked. Sources [fetched]: duitnow, fpx, refund pages.

### HitPay MCP server
- Hosted at `https://mcp.hit-pay.com/`, OAuth with HitPay login, owners/admins only, one business per connection. 24 tools: 20 read (transactions e.g. `list_charges`, sales, payouts, balances) and 4 create (payment links, invoices, products, recurring plans).
- Cannot: refunds, cancel/modify transactions, payouts/transfers, bills, settings, payment methods, team.
- Sandbox: "Not yet. The MCP Server is currently available for live accounts ... only."
- Source [fetched]: https://docs.hitpayapp.com/apis/guide/mcp-server
- Use for us [inference]: an owner-side reporting aid at most; it cannot be the shop's payment path and cannot be used in the demo.

---

## 2. EasyParcel (Malaysia) API

- Rate check: `POST https://api.easyparcel.com/open_api/2026-09/shipment/quotations`, `Authorization: Bearer <access token>`. Source [fetched]: https://easyparcel.github.io/OpenAPI
- Auth: OAuth 2.0 Authorization Code; authorize `https://api.easyparcel.com/oauth/login`, token `https://api.easyparcel.com/oauth/token` with `Basic base64(app_client_id:app_secret)`. Sandbox vs live is decided by which EasyParcel account authorises the app, not by a different host. Source [fetched]: same.
- Inputs: `shipment[]` (≤50 per request); per shipment `sender` and `receiver` each with `postcode` (required), `country` (required), `subdivision_code` (optional, "some rates depend on the state"); `weight` kg (required); `length`/`width`/`height` cm (optional); `parcel_value` (optional). Source [fetched]: same.
- Response per quotation: `courier.service_id`, `service_name`, `courier_id`, `courier_name`, `courier_logo`, `delivery_duration` (string, example `null`), `service_tag`, `is_pickup`, `is_dropoff`, `is_deliver_to_point`; `pricing.currency`, `total_amount`, `shipment_price`, `shipment_tax`, plus add-on prices. ETA is therefore often missing [inference from the `null` example]. Source [fetched]: same.
- Rate limits (counted per shipment): live 120/min; **not topped up: 10/min, 50 at once, 100/day**; sandbox 60/min; 240/min per login. Source [fetched]: same.
- Cost of API use: no per-call fee stated; shipments are paid from the account's credit wallet. Source [fetched]: same.
- Sandbox: free with test credits; "Shipment status will not update"; no tracking notifications; prices not live. Developer account → app → Sandbox connection (from 2026-12-01 note). Source [fetched]: same.
- Same-day option: separate on-demand quotation endpoint needs ≥2 waypoints **with coordinates** and returns Lalamove/PandaGo options (see 2026-12-01 note). So a postcode-only form gives parcel couriers; same-day needs geocoding [inference].
- Chilled/perishable:
  - MY prohibited list includes "perishable foodstuffs that need refrigeration", meat, poultry, seafood, milk, dairy; also "Non-perishable food products not meeting shipping criteria" (criteria undefined). Flour/sugar not named for domestic. Source: https://easyparcel.com/my/prohibited/ [fetched for the non-perishable line; the dairy/refrigeration lines are search excerpt].
  - Celsius Express City-Chilled: West Malaysia only, Klang Valley "1 working day after collection", elsewhere 2–3 working days, from RM29.70, max 20 kg, drop-off at City-Link branches with freezers before 12pm; page says pickup not available but its FAQ mentions pickup (conflict). Bookable via API [unverified]. Source [fetched]: https://easyparcel.com/my/couriers/celsius-express/celsius-express-city-chilled/
  - EasyCover insurance excludes perishables. Source [search excerpt]: https://helpcentre-my.easyparcel.com/support/solutions/articles/9000196016-easycover

---

## 3. Lalamove API v3 (Malaysia)

- Market `MY`; cities: Kuala Lumpur; Johor Bahru; Penang & Northern States (Perak, Kedah, Perlis); East Coast Malaysia (Pahang, Terengganu, Kelantan). Languages `en_MY`, `ms_MY`. Source [fetched]: https://developers.lalamove.com/
- `POST /v3/quotations`: required `serviceType`, `stops` (2–16, each `coordinates.lat`/`lng` as strings + `address` text), `language`; optional `scheduleAt` (UTC ISO 8601), `specialRequests`, `isRouteOptimized`, `item`. Response `quotationId`, `expiresAt`, `priceBreakdown`, `distance` (m). Source [fetched]: same.
- Service types: not listed per market in the docs; use `GET /v3/cities`. Consumer site: Motorcycle ≤10 kg, Car 40 kg (from 2026-12-01 note, https://www.lalamove.com/en-my/). Exact API enum strings for MY [unverified].
- Validity: "Lalamove will honor the quotations for 5 minutes even when the price has changed." Source [fetched]: same. So the shop must re-quote at checkout and again before booking [inference].
- Auth: `Authorization: hmac <KEY>:<TIMESTAMP>:<SIGNATURE>`, signature = lowercase hex HMAC-SHA256 (secret) of `timestamp\r\nMETHOD\r\npath\r\n\r\nbody`; headers `Market`, `Request-ID`. Source [fetched]: same.
- Sandbox `https://rest.sandbox.lalamove.com/v3`: "No additional credentials or approvals are required"; sandbox prices are mock values (2026-12-01 note). Keys from partnerportal.lalamove.com Developers tab. Production: "top up your Lalamove Wallet in order to get your Production API key and secret"; email partner.support@lalamove.com before go-live. Approval time and minimum top-up [unverified]. Source [fetched]: same.
- Food category field not available in MY; no refrigerated vehicle bookable via API seen (2026-12-01 note).

---

## 4. Vercel Hobby

- Cron: 100 per project; Hobby minimum interval "Once per day", precision "Per-hour (±59 min)"; more frequent expressions "will fail deployment". Cron Jobs are now "a legacy feature and will be migrated to Schedules". Source [fetched]: https://vercel.com/docs/cron-jobs/usage-and-pricing
- Functions (Fluid): Hobby max duration 300 s (default = max); memory 2 GB / 1 vCPU (fixed); bundle 250 MB uncompressed; request and response body 4.5 MB; 1,024 file descriptors per instance; default region `iad1`, changeable. Source [fetched]: https://vercel.com/docs/functions/limitations
- Fluid reuse: "multiple invocations can share the same physical instance (a global state/process) concurrently"; "prioritize existing idle resources before allocating new ones"; enabled by default for new projects since 2025-04-23. Reuse is not guaranteed, so in-memory PGlite sandboxes (~270 MB each) can vanish between requests and at most ~7 fit in 2 GB [inference]. Source [fetched]: https://vercel.com/docs/fluid-compute
- Hobby included per month: 1M invocations, 4 CPU-hrs active CPU, 360 GB-hrs provisioned memory, 100 GB transfer. If exceeded, "you will have to wait until 30 days have passed". Runtime logs 1 hour. Source [fetched]: https://vercel.com/docs/plans/hobby
- Commercial use: Terms s.4 "You shall only use the Services under a Hobby plan for your personal or non-commercial use." Source [fetched]: https://vercel.com/legal/terms. The fair-use page's definition of commercial usage did not render; community posts quote it as "any Deployment that is used for the purpose of financial gain of anyone involved in any part of the production of the project" and as including requesting or processing payment from visitors [search excerpt, community]: https://community.vercel.com/t/question-about-commercial-usage/23321
- Pro: "$20/mo." per developer seat, $20 included credit, 800 s max duration, per-minute cron. Source [fetched]: https://vercel.com/pricing, https://vercel.com/docs/plans/hobby

---

## 5. Supabase Free

- Limits: 500 MB DB per project, 1 GB file storage, 50 MB max upload, 5 GB egress, 50,000 MAU, 2 active projects, 1-day log retention, automatic backups "Not included". Pro "from $25/month". Source [fetched]: https://supabase.com/pricing
- Pausing: "pauses Free Plan projects that show low activity over a 7-day period"; "a few user requests to the database each day" avoids it; warning email ~1 week before; restore "for up to 1 year after it was paused". Source [fetched]: https://supabase.com/docs/guides/platform/project-pausing
- Backups: daily backups only for Pro/Team/Enterprise; "We recommend that free tier plan projects regularly export their data using the" Supabase CLI `db dump`. No downloadable backups on Free [inference from the plan table]. Source [fetched]: https://supabase.com/docs/guides/platform/backups
- Pooler: port 6543 = transaction mode, 5432 = session mode / direct. "The shared pooler doesn't support prepared statements in transaction mode"; for node-postgres, "Omit the "name" value in a query definition". Serverless: use transaction mode, pool size 1, client at module scope. Direct connection is IPv6-only on Free (IPv4 add-on Pro+). Dedicated PgBouncer only Pro+. Sources [fetched]: https://supabase.com/docs/guides/database/connecting-to-postgres, https://supabase.com/docs/guides/troubleshooting/disabling-prepared-statements-qL8lEL
- `SET LOCAL ROLE` in a transaction: docs say session state "covers `set` and `reset`" and to "Run them inside the transaction that needs them". So `begin; set local role owner; ...; commit;` on 6543 fits [inference from docs + Postgres semantics; `SET LOCAL ROLE` is not named explicitly]. The pooler login role must be a member of `owner`/`staff` [inference]. Source [fetched]: connecting page.
- Regions: Southeast Asia (Singapore) `ap-southeast-1`; no Malaysia region. Region choice on Free not stated [unverified]. Source [fetched]: https://supabase.com/docs/guides/platform/regions
- pg_cron: Supabase Cron runs "every second to once a year", ≤8 concurrent jobs, each ≤10 min recommended. pg_net: async, ~200 req/s, responses kept 6 h, only GET/POST/DELETE, sends after commit. Plan availability on Free not stated [unverified; nothing found restricting it]. A paused project runs no jobs [inference]. Sources [fetched]: https://supabase.com/docs/guides/cron, https://supabase.com/docs/guides/database/extensions/pg_net
- Stop Data API exposure: (1) Integrations > Data API > Overview, turn "Enable Data API" off ("none of the auto-generated REST endpoints respond, regardless of grants or RLS"); (2) Data API settings, disable "Automatically expose new tables"; (3) `revoke all on table public.x from anon, authenticated, service_role;` plus `alter default privileges` revokes; (4) enable RLS. `public` "is automatically exposed on data APIs"; the "Exposed schemas" setting is in API settings. Sources [fetched]: https://supabase.com/docs/guides/api/securing-your-api, https://supabase.com/docs/guides/api/using-custom-schemas. For us (we use `pg` directly, not supabase-js): disabling the Data API is the simplest guard [inference].

---

## 6. Malaysia PDPA (as amended by Act A1727, 2024)

The Commissioner's PDFs (Act A1727, Guideline 3/2025 on cross-border transfer, DBN Guideline) downloaded as compressed PDFs that I could not read as text. The rules below therefore come from the Commissioner's web pages plus law-firm summaries; confirm against the PDFs before publishing a privacy notice.
- Official sources located: Act A1727 https://www.pdp.gov.my/wp-content/uploads/2024/11/Act-A1727.pdf; Cross Border Guideline https://www.pdp.gov.my/wp-content/uploads/2025/08/GP_CBPDT_EN-1.pdf; DBN Guideline https://www.pdp.gov.my/wp-content/uploads/2025/08/GP_DBN_ENG.pdf; DBN reporting page https://www.pdp.gov.my/pelaporan-pemberitahuan-pelanggaran-data-dbn/ [fetched pages; PDF text unread].

### Transfer outside Malaysia (s.129), e.g. Supabase Singapore
- Bases (any one): substantially similar law; adequate protection; explicit consent after a personal data protection notice naming the class of third parties and purpose; transfer necessary for a contract with or requested by the data subject; legal proceedings; avoid adverse action; reasonable precautions and due diligence (contract clauses e.g. ASEAN MCCs); vital interests. Source [secondary]: https://cms.law/en/int/legal-updates/malaysian-guidelines-on-cross-border-data-transfers
- TIA optional route for the first two bases; reassess every 3 years [secondary, Hogan Lovells via search excerpt]: https://ca.hoganlovells.com/en/publications/malaysias-groundbreaking-cross-border-data-transfer-guidelines-explained
- Records: receiver, country, data type, purpose, evidence of the s.129 basis. Source [secondary]: CMS above.
- Guideline issued 29 April 2025; amended s.129 in force 1 April 2025 [secondary, dates differ by source].
- Whether hosting with a processor abroad counts as a transfer is not addressed in what I read [unverified]. Practical path [inference]: name Supabase (Singapore) and Vercel in the notice, rely on contract necessity plus consent at checkout, keep a transfer record.

### Breach notification (s.12B, in force 1 June 2025)
- Commissioner: "as soon as practicable and within 72 hours" of the breach if it causes or is likely to cause significant harm (includes monetary loss, misuse, identity fraud) or affects >1,000 people. Data subjects: "without unnecessary delay and within seven days of notifying the Commissioner" where significant harm. Register of breaches kept ≥2 years. Controllers must contractually require processors to report breaches promptly. Source [secondary]: https://privacymatters.dlapiper.com/2025/03/malaysia-guidelines-issued-on-data-breach-notification-and-data-protection-officer-appointment/
- The Commissioner's form asks whether filing is within 72 hours, with 30 days for phased follow-up [search excerpt]: https://www.pdp.gov.my/wp-content/uploads/2025/03/PDPC_DBN_Form_BI_07032025.pdf. Effective date 1 June 2025 [search excerpt]: https://www.pdp.gov.my/ppdpv1/wp-content/uploads/2026/02/Manual_Pengguna_DBN_English_ver1.pdf
- Penalties [unverified].

### Privacy notice language
- s.7(3): "A notice under subsection (1) shall be in the national and English languages", and the means to exercise choice likewise. Source [secondary, statute reproduction]: https://lawplayer.com/my/article/act-709/s-7. Whether A1727 changed s.7(3) [unverified; none of the summaries mention a change].
- So the shop needs a privacy notice in **Bahasa Malaysia and English** [inference from s.7(3)].

---

## Could not verify

1. HitPay webhook retry count, intervals, required response code, and whether payload `id` is an event id.
2. HitPay merchant verification turnaround for a Malaysian sole proprietor.
3. Whether a Singapore-country HitPay sandbox accepts `currency=MYR`.
4. HitPay FPX fee: RM2.50 flat (pricing page) vs 1.8% + RM0.40 (blog); refund time limits per method.
5. HitPay settlement: T+2 calendar (docs) vs business days (pricing page).
6. EasyParcel: whether Celsius Express chilled services appear in API quotations; meaning/population of `delivery_duration`; whether dry baking goods (flour, sugar) count as "non-perishable food ... not meeting shipping criteria".
7. Lalamove MY `serviceType` enum strings, production go-live time, minimum wallet top-up.
8. Vercel's official commercial-use definition text (fair-use page section did not render).
9. Supabase: pg_cron/pg_net and region choice explicitly on Free; `SET LOCAL ROLE` named explicitly for Supavisor.
10. PDPA: official text of s.12B, s.129 and the two Guidelines (PDFs unreadable here), penalties, whether cloud hosting abroad is a "transfer", whether s.7(3) was amended.
