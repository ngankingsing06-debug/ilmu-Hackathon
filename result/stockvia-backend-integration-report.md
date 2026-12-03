# Stockvia Frontend–Backend Integration Report

> **Update 2026-12-02: integrated.** `/api/retail/v1` now runs in this app on the backend packages, with a per-visitor demo shop. Sign-in, session, 30 reads and 13 commands are implemented and checked against `contracts.ts`; features without a backend are left out of the session so the UI hides them. What is built, what is not, and the one decision changed (a POS import now takes sold units off stock) are in [app/docs/retail-api.md](../app/docs/retail-api.md#implementation-in-this-repository-2026-12-02). The report below is the frontend team's state before that.

2026-12-01. Stockvia Retail & Wholesale web workspace. **Real Retail backend integration is blocked at the session gate. Zero durable Retail workflows were connected or verified in this pass.** The frontend transport and UI were tested independently, and a client write-retry defect was fixed.

Evidence and existing requirements are in the [original audit](stockvia-original-repository-audit.md), [backend handover](stockvia-backend-integration-handover.md), [responsive web report](stockvia-mobile-responsive-report.md), and [Retail HTTP contract](../app/docs/retail-api.md). The original audit remains the reference for Bakery-to-Retail compatibility.

## Running environment and service discovery

| Evidence | Verified outcome |
| --- | --- |
| Local Next.js app, `http://127.0.0.1:3103` | `GET /`, `GET /sample`, and `GET /legacy` each returned 200. These are page responses. |
| Unintercepted Retail HTTP probes | `GET /api/retail/v1/session`, `GET /api/retail/v1/sign-in`, and `GET /api/retail/v1/read/products` each returned 404. No authenticated Retail session or business records were obtained. |
| Available source and configuration | This checkout has no Git metadata, configured Retail base-path override or environment file. The existing original ZIP is the Bakery reference. No newer backend archive, checkout, approved staging URL or test login was available in the supplied workspace. The Google Drive connector was disconnected. |
| Actual legacy service boundaries | The checkout contains `/api/commit`, `/api/heartbeat`, and legacy Owner/Staff/Receiving Server Actions for the Bakery sandbox. Their session, IDs, and persistence semantics differ from the Retail interface. These handlers were not used to mutate records during this task. |
| Original modules presently reused | `packages/insights` supplies the pure bundle algorithm in the development sample. `packages/agent` supplies reviewed order/return text and local WhatsApp draft links. Unit and embedded datastore tests exercise original Auth, Stock, Receiving, Sales, Forecast, Purchasing and other modules. No Retail HTTP endpoint was connected to those modules in this pass. |

The desktop, tablet and mobile web render from one `LiveWorkspace`, `RetailService` and session. The service uses same-origin cookies, validates JSON against the existing response schemas, sends the selected language, and uses session CSRF and command idempotency headers. Operational views use the existing `Loading`, `Empty`, permission and unavailable states. Formal mode does not fall back to sample records. The sample remains at `/sample` in development.

## Feature readiness and backend owner actions

**Blocked** in this table means the feature awaits an approved, reachable implementation. The API names identify existing frontend calls or projections. Their presence in TypeScript establishes a contract expectation.

| Feature | Existing frontend contract | Status and evidence required from backend |
| --- | --- | --- |
| Authentication, Owner/Staff, team | `/session`, `/sign-in`, `signOut`, `users`, `roles`, team commands | Blocked. Provide merchant-scoped credentials, cookie lifecycle and capability list. Verify Staff field redaction, signin/revocation, cross-tenant record access and isolated exports. |
| Dashboard | `dashboard` | Blocked. Return authorized aggregates, business date/currency, bounded trends, evidence-backed priorities and freshness. Confirm how partial imports affect totals. |
| Catalog and variants | `products`, `product`, `productOptions`, `productVariants`, `saveProduct` | Blocked. Supply stable tenant SKU, family/barcode/variant identities, canonical stock and versioned edit rights for externally mastered records. |
| Product images | `imageUrl`, `productPhotoCandidates`, `/uploads/product-photo` | Blocked. Need catalog image source, tenant upload/CDN, verified candidate identity and rights. Legacy inspection photos serve a different purpose. |
| Inventory, batches and expiry | `inventory`, `batches`, `movements`, `adjustStock` | Blocked. Provide the authoritative SKU/lot ledger, movement actor/reason, sellable status, expiry/FEFO and versioned, auditable writes. Do not post rejected, held or expired stock as sellable. |
| POS and business database integration | `integrations`, `syncRuns`, `productMappings`, `syncSales`, `saveProductMapping`, `importSales` | Blocked. Provide the POS or business-database test connector, mapping fixtures and durable run diagnostics. Confirm inventory authority. History-only import must produce no stock movement. Deduplicate source/store/receipt/line across retries and channels. |
| Sales analysis | `sales`, `sale`, `salesOverview`, `salesBreakdown` | Blocked. Confirm net/gross semantics, date intervals, time zone, refunds/returns and the coverage assumptions that make sales totals usable. |
| Demand forecasting | `forecast` | Blocked. Need tenant SKU series, expiry and stock availability context, explicit insufficient-data state and versioned observed/predicted evidence. Original forecast algorithm awaits Retail inputs and documented assumptions. |
| Substitution, sell-out/lost sales, long-term decline | `tradingSignals` | Blocked. Supply actual stockout/restock events and timestamps, timed sales and comparable periods. Return match counts and evidence for substitution, estimates separately from recorded sell-outs, and supply-limited flags for decline. |
| Market Basket Analysis | `basket` | Blocked for live records. The sample already uses the original pure pair/bundle analysis. Need tenant receipt-line evidence, direction, support/confidence/lift, threshold policy and eligible SKUs. |
| AI Inventory Actions and risk detection | `risks`, optional risk summary, `stockRecoveryCases`, `stockRecovery`, `approveRecoveryPlan` | Blocked. Need scheduled detection, severity, evidence, versioned decisions, and explicit execution outcomes. Frontend approval and authoritative execution are distinct. |
| Stock optimization and financial impact | `promotionCandidates`, `stockRecovery`, `reports?kind=optimization` | Blocked for live results. The existing what-if is advisory and uses supplied inputs. Provide permissible strategies, recorded costs and outcomes; report estimated and realized impact separately. |
| Proactive notifications | `notifications`, `notificationPreferences`, `updateNotification`, `saveNotificationPreferences` | Blocked. Need durable issue detection and alert versions, user read/dismissed state, tenant/recipient filtering and an independently recorded resolution. Open-view polling is not background delivery. |
| AI recommended purchasing and approval | `replenishment`, `purchasePlans`, `purchasePlanPreview`, `approvePurchasePlan` | Blocked. Expose forecast, expiry-adjusted available stock, confirmed inbound stock, packaging and safety stock. Return a versioned preview and confirmed, fresh quote evidence. Recheck owner authorization, quote expiry and version at submission. |
| Supplier comparison, negotiation and conversation | `suppliers`, `supplier`, `quotes`, `comparison`, `draftMessage`, `supplierConversations` | Blocked for durable data. Return authoritative landed costs and approved contact data. Enforce the contract-supplier exclusion at the server. Separate unsent drafts, supplier replies, confirmed quotations and provider events. Preserve original messages. |
| Purchase orders and tracking | `orders`, `order`, `saveOrder`, `draftOrderFromQuote`, `transitionOrder` | Blocked. Need tenant/order/line versions, allowed transitions and status evidence. Confirm retries and repeated plan approval cannot create duplicate orders. |
| Payment and logistics | `order` execution, payment and shipment projections | Blocked. Return only recorded provider or authorized manual events, payment terms/status/due date, shipment references and source. Stockvia has no Retail payment command in this release. |
| Receiving, manual checks, partial and multiple batches | `order`, `receiveOrder` | Blocked. Current command accepts one clean accepted entry per order line. Multi-batch, rejected, or held intake review remains unposted. Backend must define durable lot-level accepted, rejected, held and remaining quantities, receipt history and transaction-level idempotency. |
| Supplier returns, claims and waste | `order.claims`, `stockRecovery`, `movements`, `adjustStock` | Blocked. Require a verified supplier deadline, receipt/lot provenance, filed claim status, return/replacement and refund/credit references, and posted write-off value. The existing recovery drafting action has no independent claim settlement semantics. |
| Reports and exports | `reports`, `/exports/report`, supported audit projection | Blocked. Need role-scoped aggregation and exports that reconcile against authorized ledger and order events, including actual versus estimated bases and date/time cutoffs. |
| Three languages and AI content | `Accept-Language`, localized analytical projections, optional conversation translation | Interface localization works locally. Live content and account-level language preference remain blocked. Return localized explanations while keeping IDs, business values and original supplier messages intact. |

## Frontend changes

- [Live workspace](../app/src/ui/retail/live-workspace.tsx): preserve unresolved idempotency keys per command and identical payload. An unrelated successful write no longer discards a key after an uncertain result. Clear pending keys and transient UI state on session invalidation. Ignore responses arriving from the invalidated command scope.
- [Retail Playwright regressions](../app/e2e/retail.spec.ts): exercise a 503 for an inventory write, success for a different quantity, then a retry of the first operation. Assert that the first key is reused and the different operation uses a separate key. Requests are intercepted.
- [Backend handover](stockvia-backend-integration-handover.md): record fresh availability checks, remaining owner actions and frontend retry behavior. The same design and route structure apply at all device sizes.

Retry state remains in the active browser session's memory. The backend must persist idempotency results, validate versions and deduplicate source events across tabs, reloads and devices. The client regression verifies the request headers and UI only.

## End-to-end acceptance status

| Stage | Real test status | Approved staging acceptance |
| --- | --- | --- |
| POS sales → inventory and analysis | Blocked at Retail authentication and connector access. | Import a staged receipt twice, verify a durable diagnostic entry and no duplicate transaction or stock deduction. Compare sales, inventory and report projections against the selected stock authority. |
| Risk → notification → AI action | Blocked on live projections and the producer. | Trigger a risk with a seeded SKU/lot. Verify the same issue ID, evidence and totals on desktop and mobile, and confirm user read state leaves the risk unresolved. |
| Owner approval → purchase and tracking | Blocked on real plans, quotes and orders. | Check denial for Staff and stale quotes/versions. Approve a valid version as Owner, replay and confirm there is one order. Check payment, supplier and transport state against their own authoritative events. |
| Receiving → inventory and reports | Blocked on Retail receipt persistence, especially split or exceptional receipts. | Receive a permitted clean partial quantity, replay, and compare the outstanding PO line, lot movement and reporting totals. With backend support, test separate accepted, held and rejected lots. Verify that exactly the accepted sellable quantity posts. |

## Test results

- `npm run check` passed TypeScript, dependency boundaries and the Vitest suite. **486 passed, 8 skipped.** The skipped suite uses an external PostgreSQL test connection. Existing embedded datastore tests ran locally.
- `npm run build` completed the production Webpack build and its TypeScript checks.
- Playwright desktop passed **20** regressions at desktop widths, with one phone-only scenario intentionally skipped in that run. Touch-mode Chromium passed **25** tests, including the same inventory retry command, three languages and the responsive test matrix. Controlled response cases include scoped navigation, POS history-only payloads, stock-risk/notification views, versioned approvals, supplier restrictions, partial receiving, unposted exception intake and movement audit details.
- A separate controlled mobile test delayed a successful write response until after a read returned 401. The signed-out screen remained visible and no success toast appeared. This verified session cleanup and late-response suppression in the browser.
- Without interception at **1440×960** and **390×844**, the formal Inventory route requested the real local session endpoint, showed the unavailable state after its 404 and repeated the request on Retry. In both cases the independent `/sample` route still opened with its demo label. These checks establish UI behavior and endpoint availability. No real POS import, stock action, approval, purchase, payment, supplier communication or receipt was executed.

## Required handoff

1. Provide the late-stage backend checkout/branch or a team-approved Retail staging origin exposing the same-origin API path. Supply startup steps and contract documentation if the routes differ. Set `RETAIL_API_BASE_PATH` to the mounted path where needed. Obtain Owner and Staff test access through the team's approved account process.
2. Supply an isolated test merchant and a second test tenant for verifying cross-tenant denial. Include a repeatable SKU/lot, POS receipts, a known risk and notification, active/expired supplier quotes, and an order for partial receiving. Provide authorized test-provider endpoints and reset procedures before testing writes.
3. Verify session, catalog, stock and read scopes first. Then connect the test POS and complete the sequence above. Keep features unavailable until the corresponding capabilities and durable outcomes are verified.
