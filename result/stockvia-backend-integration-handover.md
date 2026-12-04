# Stockvia Phase 5 Backend Integration Handover

Approved local production preview [Stockvia on port 3016](http://127.0.0.1:3016/). Source paths below are relative to the Stockvia project root. P0 items block a merchant pilot. P1 items complete the existing integration workflows. P2 items can follow core deployment.

## Integration status

The [final system audit](stockvia-final-system-audit.md) records the browser and test evidence for the seeded retail lifecycle. Live merchant and external-service acceptance remain in the environment-dependent work below.

| Category | Current state |
| --- | --- |
| Connected and verified locally | The Next.js routes and Server Actions use the original screen adapters and business modules against a seeded in-memory PGlite shop. Owner and Staff role checks, sales import, stock ledger, receiving, returns, waste, purchasing, manual payment tracking, analysis, alerts and reports use that shop's records. |
| Existing backend awaiting runtime or frontend wiring | The `pg` adapter, account authentication and receiving evidence storage exist. The application entry point still creates a demo shop and issues a signed demo role cookie. |
| Browser-local data | Catalog SKU and barcode overrides and uploaded product images are in browser local storage. The app language preference is stored in a cookie. Neither follows a merchant account across devices. |
| External configuration required | Merchant PostgreSQL, any provider POS or business database feed, and live ILMU are unconfigured. The Integration view keeps CSV import available and shows the external connections as unconfigured. |
| Backend changes required | Persistent catalog metadata and identity, durable operational state and waste idempotency, receiving and PO reconciliation, persistent import audit and provider mapping, notification delivery, and production reporting inputs. Details follow. |

## Locally verified workflows

| Workflow | Source and verified behavior |
| --- | --- |
| Owner and Staff access | `app/src/app/session.ts`, `app/src/app/owner/actions.ts`, `app/src/app/staff/actions.ts`, and the original DB grants. Staff can receive and record waste through the supported routes. Owner-only pages redirect Staff. Staff cannot read supplier cost, ledger quantities, purchase totals, or sales monetary totals through the DB roles, or approve an existing purchase order through the purchasing module. |
| Product catalog and ledger | `app/src/packages/screens/lib/workspace.ts` joins the existing products and stock items. `app/src/packages/stock/index.ts` derives on-hand and sellable quantities and expiry lots from ledger movements. The retail master-data link and sales movements use the existing migration `app/src/packages/db/migrations/0016_retail_stock.sql`. Shelf checks and planning edits do not post stock movements. |
| CSV import and sales | `app/src/app/owner/actions.ts` and `app/src/packages/sales/index.ts` support column mapping and receipt dedupe by POS receipt number and shop-local date. A transaction protects import and a unique sale-line reference protects stock posting. In local tests historical receipts remain sales history, new eligible lines reduce stock once under concurrent replay, and changed receipts are reported for review. |
| Analysis and stock actions | `app/src/packages/forecast/`, `app/src/packages/insights/`, and `app/src/packages/purchasing/` supply deterministic demand forecasts, sell-out and lost-sales estimates, substitution signals, declines, basket associations, and case-rounded replenishment based on sellable stock and qualifying inbound orders. `app/src/packages/screens/lib/workspace.ts` applies rules for low stock, expiry, stock cover, slow movers, bundle suggestions and eligible returns. Sparse evidence is shown explicitly in reports. |
| Orders and supplier communication | `app/src/packages/screens/lib/owner.ts`, `app/src/packages/purchasing/orders.ts` and `app/src/ui/owner/messages-flow.tsx` provide draft, confirmation, sent, supplier reply, receiving and manual payment status. `app/src/packages/agent/` prepares templates and WhatsApp links. The demo displays the link and updates status after the explicit “Mark as sent” action. The live link branch opens a draft for the Owner to send manually. |
| Receiving, returns and waste | `app/src/packages/screens/lib/receiving.ts`, `app/src/packages/receiving/`, `app/src/packages/returns/index.ts` and `app/src/packages/stock/index.ts` retain manual inspection and close. The web path requires valid expiry for accepted packs, posts only accepted quantities, rejects repeated closure and creates return drafts for rejected quantities. Return status transitions leave ledger quantities alone. A retried Staff waste operation posts one deduction within the sandbox. |
| Alerts and reports | `app/src/app/owner/workspace/` presents page-level alerts, integration history and exportable reports from `app/src/packages/screens/lib/workspace.ts`. Alerts derive from current ledger, order and import state. Reports use sales receipts, ledger balances, purchase orders and waste records. Inventory is a current snapshot and quote-based costs are reference values. |

Actual LLM capability is limited to the existing ILMU vision adapter in `app/src/packages/vision/ilmu.ts`. Its request and response contract has local protocol test coverage. The current retail flow uses manual inspection and no live model call was made. Supplier order, price and return drafts are template outputs. Forecasts, sales signals and purchase calculations are deterministic. Recommendations and notifications use business rules.

## Phase 5 changes

- The Staff waste form carries one operation ID across the normal Server Action, the page-exit beacon and an unchanged form retry. The screen adapter coalesces duplicate requests, reports a conflict if the same ID is reused with different details, and lets a failed write retry. Successful IDs survive reconstruction from the bounded in-process sandbox journal. Distinct waste operations still create distinct ledger movements. This is a demo-level guarantee, scoped to the retained sandbox journal.
- After an Owner records that a supplier declined an order, the existing replenishment calculation refreshes even if the ledger is unchanged. Cancelled inbound quantities stop offsetting demand.
- Regression coverage checks Staff cost, revenue and approval protections, accepted receipt quantities and repeated closure, return transitions, waste retries and sandbox replay, and unchanged sent status while viewing a WhatsApp draft.

## Backend team work

### P0 — Merchant authentication and durable PostgreSQL runtime

**Current implementation and status.** The localized `/sign-in/owner` and `/sign-in/staff` forms validate inputs on the server through the original phone and PIN validators. The current runtime serves only per-visitor demo stores. Merchant sign-in fails closed and issues no session. Original account provisioning, scrypt password and PIN verification, the five-attempt lock, versioned session checks and PostgreSQL plumbing remain available in the existing packages.

**Existing modules and paths.** `app/src/app/sign-in/actions.ts`, `app/src/packages/screens/sign-in.ts`, `app/src/app/actions.ts`, `app/src/app/session.ts`, `app/src/app/demo-store.ts`, `app/src/packages/auth/index.ts`, `app/src/packages/db/lib/postgres.ts`.

**Missing requirement and inputs.** Provide an approved staging database, migration and runtime roles, secret references, secure HTTPS session configuration, merchant provisioning, a shop identity and scoping policy, and the business calendar, time zone and opening inventory date. Implement enrollment and revocation for shared store devices. Resolve both merchant and staff identity from the registered device before showing names or calling `authFor.signInStaff`. Use `authFor.signInOwner`, `signSession` and `currentActor` with a separate merchant cookie and a tenant-aware screen adapter for pages and Server Actions. The existing screen factory holds demo fixtures, sample CSV data and process-local state. Decide where shelf checks, plan edits, supplier replies and send acknowledgements persist in the merchant runtime.

**Expected behavior and acceptance.** Staging Owner and Staff accounts reach their existing workspaces with their own store data. Unregistered browsers see no staff identities and cause no PIN attempts. Revoked devices and sessions fail, and repeat credential failures are restricted. Staff cannot read costs, revenue or purchase totals or approve orders. Demo cookies provide access only to sample data. A restart or second server preserves the ledger and order state.

### P0 — Receiving eligibility and partial PO delivery

**Current implementation and status.** The Stockvia server screen checks accepted lines for expiry. The existing DB close transaction requires decided lines and posts only accepted quantities. The retail trigger requires a date for accepted mapped products. Expired-on-arrival validation is currently enforced by the screen. The existing order close trigger can mark an order received when every expected item appears in the delivery, based on positive delivered quantity.

**Existing modules and paths.** `app/src/packages/screens/lib/receiving.ts`, `app/src/packages/receiving/lib/receiving.ts`, `app/src/packages/db/migrations/0007_review_round2.sql`, `app/src/packages/db/migrations/0011_review_round4.sql`, `app/src/packages/db/migrations/0016_retail_stock.sql`.

**Missing requirement and inputs.** Confirm sell-by rules, the PO-to-receipt line reference, accepted and outstanding quantities, and the treatment of partial and rejected shipments. Enforce the agreed expiry rule at the shared receiving transaction before enabling other ingestion paths.

**Expected behavior and acceptance.** Undated or expired accepted food packs fail without a ledger write. In a partial receipt, only accepted quantities enter stock and any agreed outstanding balance remains visible for replenishment. Repeating closure leaves the ledger, supplier returns and PO balance unchanged.

### P0 — Durable waste retries and lot accounting

**Current implementation and status.** Stockvia now deduplicates identified Staff waste writes within the sandbox. `record_waste` locks and checks on-hand by stock item. The existing opening-count fallback records waste without the selected expiry if the lot was not sourced from a delivery. Supplier returns for receiving rejections update an existing claim whose rejected units never entered inventory.

**Existing modules and paths.** `app/src/ui/throw-away.tsx`, `app/src/app/staff/actions.ts`, `app/src/app/api/commit/route.ts`, `app/src/packages/screens/lib/staff.ts`, `app/src/packages/stock/index.ts`, `app/src/packages/db/migrations/0015_review_round7.sql`, `app/src/packages/returns/index.ts`.

**Missing requirement and inputs.** Persist a shop-scoped operation ID and result with the ledger change, and agree on the exact lot identity and remaining-quantity rules for both opening-count and received stock. Preserve receiving-linked return identity and status-only transitions.

**Expected behavior and acceptance.** The same waste ID through two instances or after restart produces one movement and a stable result. The same ID with a conflicting payload is rejected. Separate valid actions post separately. A named lot cannot be overdrawn or silently consume another lot. Retried return outcomes produce no second deduction.

### P1 — Merchant catalog and product media

**Current implementation and status.** Linked product records and balances are server-backed. All six demo SKUs use locally bundled, credited category photographs. Catalog uploads override those defaults in the current browser and follow the same display name across relevant demo screens. SKU and barcode overrides remain browser-local. Treat uploads as browser-specific demo preferences. The original disk and Supabase storage helpers handle receiving evidence separately.

**Existing modules and paths.** `app/src/packages/screens/lib/workspace.ts`, `app/src/packages/screens/lib/retail-demo.ts`, `app/src/ui/catalog.tsx`, `app/src/packages/photos/index.ts`, `app/src/packages/db/migrations/0016_retail_stock.sql`.

**Missing requirement and inputs.** Define Owner-authorized reads and writes on the existing product identity for brand, packaging, variant, SKU, barcode and product image reference. Agree on uniqueness, stable stock-item links and image access, size limits, MIME validation and replacement. Review reusing the existing photo storage implementation with a product-media reference policy.

**Expected behavior and acceptance.** Updating a product on one device appears on a second authenticated device. Two brands or pack sizes remain distinct and keep their stock and sales links. Invalid or conflicting identifiers receive a clear error. Replacing an image preserves the product ID and stock history.

### P1 — External POS and business database imports

**Current implementation and status.** CSV parsing, dedupe and ledger posting are live in the demo backend. Column settings and a recent-attempt list are sandbox memory. The integration panel shows the current product-to-stock link. No provider client or business database connection is configured.

**Existing modules and paths.** `app/src/packages/sales/index.ts`, `app/src/packages/screens/lib/owner.ts`, `app/src/packages/screens/lib/workspace.ts`, `app/src/app/owner/workspace/panels.tsx`, `app/src/packages/db/migrations/0011_review_round4.sql`, `app/src/packages/db/migrations/0016_retail_stock.sql`.

**Missing requirement and inputs.** Obtain the approved provider contract and test account or a documented merchant DB schema and least-privilege staging connection. Agree on fields for source and branch, stable receipt and line IDs, timestamps/time zone, product IDs, quantity, price, tax/discount semantics, corrections, refunds and inventory start boundary. Persist source-to-product mappings, retry checkpoints and sync attempts with redacted errors and server timestamps for staleness. Keep the manual CSV path and reuse the existing normalized import transaction.

**Expected behavior and acceptance.** The integration panel shows actual connection state, last successful sync and a durable error history. The same fixture from CSV and provider, including a concurrent retry, yields one receipt and one eligible sale movement. Different sources or branches cannot collide silently. Unknown products and corrections are reviewable and cause no silent inventory rewrite.

### P1 — Report reconciliation and analytical inputs

**Current implementation and status.** Sales, inventory, order and waste reports and CSV export read the existing local records. Diagnostic demand, sell-out, and lost sales rely on sales and availability evidence, including seeded `retail_availability`. Quote-based cost values and missing-evidence labels are already present.

**Existing modules and paths.** `app/src/packages/screens/lib/workspace.ts`, `app/src/app/owner/workspace/panels.tsx`, `app/src/packages/sales/index.ts`, `app/src/packages/forecast/`, `app/src/packages/insights/`, `app/src/packages/db/migrations/0016_retail_stock.sql`.

**Missing requirement and inputs.** Confirm the real source of dated availability snapshots and retained stock history, the sales and purchase reporting cutoffs, and the transaction-cost source before offering historical valuation or margin. Agree on cost of goods sold, adjustments, refunds and currency handling with the business. Reconcile all views against the same ledger, POS totals and payment status.

**Expected behavior and acceptance.** A closed staging period reconciles to approved POS and ledger totals by shop-local date. Out-of-window orders are treated according to the documented report contract. Missing availability or costs are surfaced rather than estimated as facts. Use an approved staging fixture to compare the screen and exported CSV.

### Report cache and freshness

- [Report cache](../app/src/packages/screens/lib/report-cache.ts) keeps bounded, in-process entries keyed to the demo database and its PostgreSQL snapshot version. [Workspace reads](../app/src/packages/screens/lib/workspace.ts) share receipt-line evidence and fixed forecast and insights results across Reports and the Owner alert feed. Sales totals are cached by product or category scope and date. Extending a date range reads uncovered days. Daily totals distinguish a missing POS day from a day with zero sales for the selected scope.
- Reports check the snapshot before serving cached results and recheck it after assembly. A committed write changes the snapshot and invalidates the cached inputs for that demo database on the next read. This includes historical or current POS imports, corrections and inventory evidence changes. Demo reset replaces the database instance. The existing Owner route and action checks guard access to these reads.
- The cache is process-local. The first read of a new snapshot can still rebuild shared inputs. Local PGlite validation covered current and historical imports, a committed price correction, stock evidence changes, demo reset and isolation between demo stores. Merchant PostgreSQL, multi-instance deployment and provider reconciliation need approved staging validation with tenant authorization and representative merchant volumes.

### P1 — Supplier draft and status persistence

**Current implementation and status.** Most PO status changes already use the purchasing module. Edited drafts, supplier replies and the confirmation prompt shown after returning from WhatsApp include transient state. Demo phone numbers are placeholders. The Owner records monthly terms and due dates using existing purchase fields, or marks an order paid. The due date survives the paid transition.

**Existing modules and paths.** `app/src/packages/agent/`, `app/src/packages/purchasing/orders.ts`, `app/src/packages/screens/lib/owner.ts`, `app/src/ui/owner/messages-flow.tsx`.

**Missing requirement and inputs.** Confirm the source of approved supplier contacts and the durable record for draft, opened and manually confirmed outcomes. Decide how to reconcile retries between the existing confirm and mark-sent writes. Preserve the Owner's explicit confirmation and the manual payment record.

**Expected behavior and acceptance.** Opening a draft, cancelling it or leaving WhatsApp keeps the order unsent. An explicit Owner acknowledgement updates tracking once, with the shop/order and actor recoverable after restart. Payment status changes only through the approved Owner workflow.

### P2 — Background notification delivery

**Current implementation and status.** The Owner bell, unread list and foreground toast now reuse the Owner-only alerts route and the existing ledger/report rules. The UI refreshes on entry, inventory events, focus and every 15 seconds while visible. Known/read state is versioned and stored per demo scope in the current browser tab. Scheduled jobs, post-close delivery and cross-device read state are pending.

**Existing modules and paths.** `app/src/packages/screens/lib/workspace.ts`, `app/src/app/api/owner/alerts/route.ts`, `app/src/ui/owner/notifications.tsx`, `app/src/ui/alert-copy.ts`.

**Missing requirement and inputs.** If background delivery is approved, provide a job runner, approved channel configuration, shop and role recipients, local scheduling policy and a durable dedupe key. Confirm the existing alert thresholds with pilot stores and keep the product or order links. Confirm recipient preferences and consent for any external channel.

**Expected behavior and acceptance.** Repeated job execution never delivers the same alert twice to the same recipient. Recipients receive only authorized details and a usable link, and failed deliveries can be retried without changing the underlying ledger.

### P2 — ILMU and receiving evidence

**Current implementation and status.** The existing ILMU vision client and disk/Supabase receiving photo adapters remain available in source. The retail runtime deliberately uses manual receiving. Protocol tests use controlled responses.

**Existing modules and paths.** `app/src/packages/vision/ilmu.ts`, `app/src/packages/screens/index.ts`, `app/src/packages/screens/lib/vision-route.ts`, `app/src/packages/photos/index.ts`.

**Missing requirement and inputs.** If the team approves a pilot, supply an authorized staging credential via the runtime secret store, the approved model and storage settings, sample non-customer images and a retention policy. Decide which invoice, goods or label reading steps should be enabled.

**Expected behavior and acceptance.** An authorized staging call validates the expected structured output and preserves human inspection and confirmation. Timeout or unreadable output allows manual entry. Evidence links are scoped and expire. A model response alone never posts stock.

### P2 — Dynamic localization

**Current implementation and status.** The Owner and Staff shells use shared English, Simplified Chinese and Bahasa Melayu dictionaries. The language cookie persists on reload. The UI now localizes many forecast and stock explanations, purchase formulas and common validation messages through shared templates. Remaining free text and supplier message templates use their source language.

**Existing modules and paths.** `app/src/app/language.ts`, `app/src/ui/language.tsx`, `app/src/app/owner/workspace/panels.tsx`, `app/src/packages/screens/lib/workspace.ts`, `app/src/packages/screens/lib/owner.ts`.

**Missing requirement and inputs.** Agree on stable response keys and formatting parameters for existing dynamic messages where translation is needed, with an approved glossary. Merchant-provided product and supplier labels stay in their original form.

**Expected behavior and acceptance.** All three locales can render the same alert, error and calculation reason with identical business values. Reload keeps the selected language and missing keys have a readable fallback.

## Verification and recovery

The final refinement also verified the Owner-only in-app alert feed, including permission denial for Staff, a stockout triggered by POS import, and browser-tab notification deduplication. Monthly payment terms, the due date and final paid status were exercised through the existing purchase workflow. Original SQL migrations match the pre-refinement archive byte-for-byte. The [delivery report](stockvia-final-delivery-report.md) records the refreshed verification and recovery archive, and the [traceability matrix](stockvia-feature-traceability.md) records individual legacy and retail capabilities.

Phase 6 reran type checking, dependency boundary checks, the production build and the local unit and integration suite. The delivery check uses the same demo server, manual retail inspection, and existing database schema. The selective user-facing copy fix in `app/src/ui/owner/pos-upload.tsx` corrects the single-duplicate receipt notice. The expanded browser workflow in `app/e2e/demo.spec.ts` exercises receiving, repeat CSV import, purchasing, supplier drafts, manual payment and the waste report in one sample shop. See the [final delivery report](stockvia-final-delivery-report.md) for final browser results, installation status, and release-file exclusions.

- `npm run typecheck`, `npm run lint:boundaries`, and `npm run build` passed.
- `npm test -- --maxWorkers=3` passed 464 tests. The 8 external PostgreSQL cases were skipped because there was no disposable `TEST_POSTGRES_URL`. The final targeted backend rerun passed 33 tests across five files.
- All 19 Playwright Chrome tests passed against the production build. The suite exercised Owner and Staff workflows and the existing desktop (1440 px), tablet (768 px) and mobile (360 px) Manage layouts, including language persistence.
- The production preview root, standalone PWA manifest, and 192 px icon returned HTTP 200. PWA installation on a physical device was outside the local check.

Run PostgreSQL parity tests only with an approved disposable `TEST_POSTGRES_URL`. The test harness creates and drops scratch databases. No merchant database, external provider, live ILMU call, WhatsApp dispatch, or push service was tested.

The Phase 4 rollback archive is `.phase1-tools/stockvia-phase4-source.zip` in the parent workspace. It contains the source, lockfile and migrations. Generated files, dependencies and environment files are excluded. SHA-256 is `57C7D6F3A60B08F20D5B45E6D700F8D71B4D8FA692E4FED61817B46AA89B7C87`.
