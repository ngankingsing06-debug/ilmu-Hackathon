# Stockvia final system audit

[Local production preview](http://127.0.0.1:3004/). The sample shop uses per-visitor PGlite. Approval for production credentials, merchant data, and external sends remains with the Backend Team.

## Scope and requirements

Cross-checked the original [proposal](proposal.md), [interaction design](interaction-design.md), [feature traceability matrix](stockvia-feature-traceability.md), [retail model](../app/docs/stockvia-retail-model.md), [delivery report](stockvia-final-delivery-report.md), and [Backend Handover](stockvia-backend-integration-handover.md). The approved landing hero and identity are preserved. M1 uses manual pack inspection and dates. M2 uses a dated retail ledger and shelf observations. M3 retains POS and the original sales evidence. M4 applies the original planning and purchasing logic to cases of sellable goods. M5 prepares supplier messages with human confirmation. M6 enforces demo roles on the server and leaves live sign-in gated. Recipe and bakery production workflows remain outside the retail product.

## Feature inventory and integration

| Feature | UI to data path | Status |
| --- | --- | --- |
| Homepage and demo entry | Role forms → root actions → signed demo cookies and sandbox pool → role page | Local demo |
| Merchant Owner and Staff sign-in | Forms → sign-in Server Actions → existing phone and PIN validators → validation or unavailable/device feedback | Partial. Auth provisioning, hash checking, retry locks, token signing and session checks exist in the auth package. The merchant workspace and registered-device runtime are pending. |
| Catalog, search, stock and expiry | Manage → Catalog → workspace join of products, stock and batches → PGlite | Local demo data. Search and filters run in the browser. |
| Product identifiers and photos | Catalog editor → browser storage → Catalog and shared product image presentation | Browser-local edits. Five bundled, licensed category photos cover six fictional SKUs. |
| Deliveries and closing | Staff count, inspection and expiry forms → Staff actions → receiving screens → close transaction and stock ledger → Owner Catalog and summaries | Local demo. The retail path uses manual inspection. |
| Supplier returns and waste | Staff disposition and waste forms → Staff actions → receiving, returns and stock modules → Owner Messages, Orders, and reports | Local demo. Waste retry protection uses the demo journal. Durable idempotency and lot accounting remain open. |
| Shelf check and staff handoff | Staff count, reason, undo and switch → Staff actions and the commit beacon → sample workspace state → Owner Today | Local demo. A shelf observation is separate from a ledger adjustment. |
| CSV, reconciliation and sales | Today CSV form → Owner actions → sales module and stock linkage → receipts, movements, reports, integrations | Local demo. File mapping, invalid file feedback, receipts and dedupe use real records. External POS sync needs configuration and a connector. |
| Forecast and sell-out evidence | Today and Reports → workspace and day adapters → original forecast and planning code | Local demo. Demand factors, repeated early sell-outs, estimated lost units and value depend on evidence. |
| Substitution, decline and basket analysis | Reports → insights module → transaction and inventory evidence → estimates, support, directional confidence and lift | Local demo. Sparse evidence has an explicit empty state. |
| Bundle draft | Reports → sellable basket pair → clipboard draft | Local demo. Text is a template. |
| Alerts and recommended actions | Owner bell/API and Actions → workspace rules → ledger, receipt and order data | Local foreground. Read and known state are per tab. Browser and background push remain pending. |
| Replenishment and purchasing | Plan and Buy controls → Owner actions → planning, purchasing and persisted sample ledger/inbound orders | Local demo. Case rounding and eligible inbound quantities remain in the original calculation. |
| Messages, orders, supplier replies and payment | Draft and confirm → Owner actions → agent templates and purchasing → Orders and purchasing report | Local demo. Supplier sends are simulated and payment is recorded manually. |
| Reports and export | Owner reports → workspace readers → HTML tables and CSV export | Local demo reports from sample records. Financial totals use current inputs and reference costs. |
| External integrations | Manage → Integrations → import history, record mapping and connection status | Local CSV history. Business DB and external POS sync require configuration and implementation. |
| Model and image storage | Retained camera/ILMU and receiving evidence modules | Existing source. Live retail recognition and durable customer image storage require an approved environment. |
| Language and PWA | Global selector → language cookie → dictionary and dynamic explanations. Existing standalone manifest and icons. | Local Chrome verification. Physical-device installation and offline operation are outside this run. |

## Navigation and UX findings

Desktop Owner uses the sidebar for Today, Replenishment, Orders and direct Management links. Mobile puts the same Management sections behind one bottom tab. Staff has Today, Receive and Shelf check. Order messages follow the existing purchase flow. Notifications open the relevant Catalog, Reports, Orders or replenishment surface. This retains direct desktop navigation and a short mobile bar.

The UX review used the four installed skills for touch targets and overflow, visual hierarchy, semantics and focus, and preserving the existing server/client boundaries. The review fixed off-center counts next to sales thumbnails, split currency amounts in mobile reports, and English-only Owner and Staff headings, summaries, dates, handoff and accessible Back labels. Currency remains plain source data in CSV exports. Supplier drafts, some dates and some backend or legacy messages can still use the source language. Product and supplier names remain record data.

## Browser journeys and data consistency

- **First visit and daily return.** Chrome clicked the merchant entry, confirmed the Owner and masked Staff forms reject malformed inputs, then entered the sample shop without credentials. The flow returned from Staff to the landing page, revisited the same shop and rejected direct Owner routes under the Staff role. Browser tests also confirmed sandbox isolation, reset, replay after idle eviction, and the shared-phone handoff.
- **Staff.** Chrome counted and inspected dairy and flour, chose expiry dates, rejected two flour packs, chose return to driver, confirmed receipts, switched roles, used shelf-count undo and checked refresh recovery. Throw-away reason and stock effects reached Owner views. Staff sees daily receiving, counts and stock rotation. The Owner financial notification centre remains role-restricted.
- **Owner.** Chrome searched the Catalog by local barcode and verified upload persistence, reviewed batches, rejected a malformed CSV, imported the sample and replayed a controlled extra receipt, followed the sell-out estimate, adjusted replenishment and purchase cases, inspected supplier drafts, confirmed simulated sends, skipped a message, recorded a supplier reply, saved monthly terms and marked payment. Orders and waste were visible in reports, sales CSV was downloaded, and integration status and history were checked.
- **Ledger evidence.** Accepting 12 cream packs moved on-hand stock from 24 to 36. Flour moved from 72 to 16 after importing the sample export, then to 15 after an extra receipt. Replaying that receipt left 15. The later receipt accepted 22 flour packs and rejected 2, leaving 37. The purchase report showed the received and paid order, and the waste report showed the cream discrepancy. End-to-end supplier reply and payment were exercised against sample data.
- **Analysis.** Chrome viewed the forecast, lost-sales, substitution, decline, and basket report surfaces and inspected both confidence columns. It copied a stock-eligible bundle draft and checked that forecast factors and fulfilment actions were discoverable. Unit tests cover algorithm thresholds and scenarios beyond the seeded shop.
- **Notifications.** Chrome checked the seeded near-expiry notice, marked the centre read, verified keyboard focus and imported controlled sales that moved sample flour through low stock and out of stock. Each toast opened the relevant notification and Replenishment. Reloading preserved the notification state without replaying its toast. The seeded slow-mover and basket opportunity were visible in the same centre. [Notification screenshot](stockvia-system-audit/owner-alert-mobile.png). Overstock and expired recommendations were reviewed through source and local tests. They were not separately triggered through the browser.
- **Permissions.** Demo signed roles, route redirects, Staff denial at the Owner alerts API and hidden cost/revenue/purchasing information were verified. The original auth and DB tests cover locks, token validation and role grants. Production account lifecycle, multi-instance durability, and integration credentials remain outside the local environment.

## Responsive and language review

The Chrome matrix completed 126 route visits across 14 Owner and Staff surfaces. The English layout pass covered 1920 × 1080, 1440 × 900, 1280 × 800, 768 × 1024, 390 × 844 and 360 × 800. The language pass used the actual selector and revisited those surfaces in English, Simplified Chinese and Bahasa Melayu at 360 px. It detected no page-level horizontal overflow or uncaught page errors. Reports intentionally scroll inside labelled table regions.

On the final production build, Chrome rechecked the translated Owner workflow summaries and Staff handoff, the Malay accessible Back label, the English dashboard alignment, and tablet and phone report containment. The PWA manifest returned standalone display. A physical-device install remains unverified.

[Owner desktop](stockvia-system-audit/owner-owner-1440.png) · [Owner mobile reports](stockvia-system-audit/owner-reports-390.png) · [Staff mobile](stockvia-system-audit/staff-staff-390.png) · [Staff receiving](stockvia-system-audit/staff-tepung-maju-390.png).

## Test results

The complete local unit and integration suite passed 464 tests. Eight PostgreSQL parity tests were skipped because the external database was unavailable. All 20 existing Chrome regression cases passed, including the full Owner and Staff lifecycle and negative-path tests for the sample shop. The final TypeScript check, module-boundary check and production build passed. The approved landing files, authentication files, domain packages and PWA manifest match the rollback archive byte for byte.

## Ownership and recovery

Backend Team priorities remain merchant provisioning, registered Staff devices and revocation, tenant-aware routes and actions, durable PostgreSQL and idempotency, partial PO receipt reconciliation, synchronized catalog media, POS and business DB integration, background notifications, and authorized ILMU verification. See the [handover](stockvia-backend-integration-handover.md) for inputs and acceptance criteria.

The verified local rollback ZIP is `../.phase1-tools/stockvia-before-system-audit.zip` relative to the project. SHA-256 `6606B5C61CD62E79694E3730A3F64D8FB5C681746303FBA73F9091E134504C36`.
