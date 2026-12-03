# Stockvia final delivery report

Stockvia is a retail and wholesale adaptation of RotiPilot for baking ingredient sellers. The local preview uses a seeded sample shop and runs the existing business modules against in-memory PGlite. [Open the local production preview used for the Owner UI review](http://127.0.0.1:3005/).

## Definitive landing page

The landing page pairs its three-language headline with an original sales trend illustration. The portrait phone composition keeps both demo entries together and uses separate vector artwork. The new discreet merchant sign-in link sits alongside the demo disclosure. [See the original visual review and design references](stockvia-definitive-landing/README.md).

## Final system audit

See the [final system audit](stockvia-final-system-audit.md) for the browser journeys, storefront role boundaries, data reconciliation, device and language matrix, screenshots, and remaining production dependencies. It records the final localisation and readability fixes.

## Owner visual refinement

Manage uses a dedicated section navigation style and a compact report-period selector. Report totals, table headings, numeric columns, export buttons and the Sales intelligence group have distinct visual treatments. Catalog filters and the Replenish, Buy and Messages sequence share the same understated blue and yellow hierarchy.

## Sign-in and product photo completion

- Owner and Staff have dedicated localized sign-in screens with the original phone and PIN validation, masked credentials, keyboard support, and server feedback. Merchant sign-in is blocked in the demo deployment pending an approved PostgreSQL runtime, shared-device enrollment and tenant-aware workspace integration. Both sample roles remain accessible from the homepage without credentials.
- The six fictional demo SKUs now use five openly licensed ingredient-category photos. The two flour SKUs share the same flour picture. No original source image matched the fictional name, brand and pack size. Stock quantities, POS names, receipt mappings and purchase fixtures are unchanged. Browser-local uploads override the default picture. [Photo sources and reuse terms](../app/public/ingredient-photos/credits.txt).
- [Owner, Staff and Product Catalog screenshots](stockvia-auth-images/README.md). The local rollback archive is `../.phase1-tools/stockvia-before-auth-images.zip`, SHA-256 `431576CC4151F5635179CDA849EC537A7574B89CCF4D6A29CE0E74C1DDC7D8A6`.
- The final production build, TypeScript validation and module boundary check passed. All 19 focused tests and three existing Chrome regression cases passed. The auth suite verifies scrypt storage, original Owner credentials, Staff PIN lockout and session token validation in test data. Chrome checked both sign-in routes in three languages and three viewport sizes, failed input feedback, the unregistered-device message, the demo role protections, all six default photos, a failed-image response, browser-local upload persistence and the same upload in Staff shelf check. The standalone PWA manifest resolved. Merchant account-to-workspace sign-in and physical PWA installation remain unverified.

## Final refinement

- The landing page now explains the retail product before the two original demo role entry points. The Owner overview brings together the seven-day POS trend, stock risks and open purchase orders. Desktop links go directly to Catalog, Actions, Reports and Integrations. Phone navigation groups those tools under Manage.
- The Owner's notification bell uses the existing inventory and purchasing rules. The signed Owner session sees unread indicators, a dialog with linked actions and a deduplicated in-app toast for newly detected issues. Near-expiry advice is limited to eligible sellable batches. Expired batches are directed to removal and waste handling.
- Sales intelligence shows seven-day best sellers, forecast baselines, recent trend and holiday factors, repeated early sell-outs, weekday/weekend observations, and the existing support, both confidence directions and lift for the top basket pairs. The highest-ranked sellable pair has a copyable promotion draft.
- The replenishment and purchasing navigation waits for queued edits. The Orders page now uses the original purchasing module to record monthly payment terms and due dates.
- The shared English, Simplified Chinese and Bahasa Melayu dictionary now covers more of the dashboard, stock notifications, purchase arithmetic, replenishment and sell-out explanations, receiving-date guidance, POS feedback, and message controls.
- Browser review caught and corrected a wrapped toolbar on phones, an encoded product-name failure in sell-out details, and horizontal overflow around the basket report on tablets.

See the [feature-by-feature traceability matrix](stockvia-feature-traceability.md) for original rules, retail substitutions, source modules and outstanding items.

### Earlier landing page and catalog image follow-up

- The homepage introduces Stockvia as inventory software. It includes desktop and mobile captures of the existing Owner dashboard with sample data. The desktop image shows the sales trend and purchasing panel. The phone image focuses on the sales trend and best sellers. The page retains the language selector, demo disclosures, and both role entry points. The captured dashboard itself is in English.
- The asset review covered 140 image files in the workspace and checked earlier source snapshots for additional images. The `pic/` folder primarily contains original design screens. Receiving samples and evidence references serve the inspection workflow. None provided a verified match for the exact product, brand and pack size of the six catalog demo items. Original assets were retained.
- The catalog uses a shared placeholder for products with missing or unreadable photos. Users can still upload a verified photo in the existing catalog editor. Uploaded images use the current browser's storage. Desktop and mobile use the same catalog component, and cross-device synchronization still requires backend image storage.
- The production build, TypeScript validation, dependency boundaries, and three targeted tests passed. The current preview rendered successfully and served both WebP sources. The Chinese headline and responsive composition were inspected in desktop Chrome and at a 440 px mobile viewport. The final image framing was adjusted after that review. Windows browser automation stopped before a second screenshot pass, so final framing, role navigation, and the photo upload flow were not retested in the browser during this follow-up.

### Earlier refinement screenshots

- Desktop [landing page](stockvia-refinement/landing-desktop.png), [Owner overview](stockvia-refinement/owner-desktop.png), and [basket analysis](stockvia-refinement/basket-desktop.png).
- Mobile [landing page](stockvia-refinement/landing-mobile.png), [Owner overview](stockvia-refinement/owner-mobile.png), [Staff home](stockvia-refinement/staff-mobile.png), and [notifications](stockvia-refinement/notifications-mobile.png).

## Product scope

| Area | Final behavior |
| --- | --- |
| Original workflows retained | Staff counts and manually inspects deliveries. Accepted dated quantities enter the stock ledger. Rejected goods are tracked as supplier returns, and waste posts separately. The Owner imports POS CSV, reviews replenishment, adjusts quantities in supplier cases, confirms orders and records supplier replies and payment. |
| Retail adaptation | Stock and sales use retail products, brands, pack sizes and variants. Shelf checks replace the visible production workflow. Sellable stock and dated lots feed replenishment and inventory recommendations. The original bakery simulation remains available in the source. |
| Sales intelligence | Existing deterministic modules calculate demand forecasts, sell-out and estimated lost sales, substitution, long-term sales decline, basket associations and bundle suggestions. The app labels insufficient evidence. These calculations use the seeded or imported shop data. |
| UI and additional features | Stockvia navigation adapts to desktop, tablet and mobile. Catalog has search and filters. Actions and notification details share inventory recommendation rules. Reporting preserves CSV export, and Integrations shows POS status and CSV history. The app provides English, Simplified Chinese and Bahasa Melayu with a saved browser preference. |
| Supplier communication | Templates prepare WhatsApp drafts for the Owner. Viewing the draft leaves tracking unsent. The demo records an explicit Owner acknowledgement and simulates the send stage without contacting WhatsApp. Payment status is recorded manually. |
| Demo-only state | Signed demo roles protect the server routes and actions. Staff cannot read Owner monetary or purchasing data or approve a purchase order. The shop data and replay journal live in the local server process. SKU and barcode overrides and uploaded product images are browser-local. |
| External integration | CSV import runs locally. The external POS and business database integrations show their unconfigured state. The retail flow uses manual inspection. ILMU protocol tests use controlled responses. |

## Final refinement verification

- The production build and TypeScript checks passed. The module-boundary check found no violations. The full local Vitest run passed 464 tests with 8 PostgreSQL parity cases skipped. The final targeted retail, workspace, purchasing and complete-day rerun passed 32 tests. Five additional language checks verified that translations retained the original counts and formula inputs.
- All 20 distinct Chrome regression scenarios passed across the regression runs and final targeted retests. Coverage included same-shop receiving, duplicate CSV and stock movements, sell-out detail, replenishment saved before Today navigation, monthly terms and manual payment, return and waste reporting, notification read state and links, permission denial, and copying a stock-eligible bundle draft.
- The visual review checked the major Owner and Staff routes at 1440 px, 768 px and 360 px, plus mobile language switching. A 768 px report overflow was reproduced, fixed and retested. The app serves its standalone PWA manifest. Physical-device installation and offline action replay remain unverified.

## Phase 6 baseline verification

- Type checking, module boundary checking and the production build passed. The local unit and integration suite passed 464 tests in 54 files. Eight PostgreSQL parity tests were skipped because an approved disposable `TEST_POSTGRES_URL` was unavailable.
- All 19 Chrome regression scenarios passed across the full run and a targeted rerun. Eighteen passed in the full run. The expanded workflow passed after correcting its test locator to read the payment timeline's accessible “Paid: done” status.
- Browser regression covers the Owner and Staff flows, role restrictions, receiving, CSV mapping and invalid inputs, report exports, return and waste records, and draft and order tracking. The expanded same-shop workflow checks that flour stock moved from 72 to 16 after sample sales, then to 15 after a new receipt. Replaying that receipt left 15 packs. The later delivery accepted 22 and rejected 2, leaving 37 packs. The purchase report reflected the manually recorded payment, and the waste report reflected the Staff disposal.
- Responsive checks cover desktop at 1440 px, tablet at 768 px and touch-enabled mobile at 360 px. The landing, Staff and Owner routes checked showed no page-level horizontal overflow. The mobile smoke checked nine role routes in all three locales and confirmed the saved language and retail terminology. Wide report tables scroll inside their own labelled region. Dialog dismissal and focus restoration, validation and async interaction states were checked through the browser suite.
- The older bakery production routes returned 404. The checked retail routes used Stockvia branding and retail terms. Original RotiPilot names remain in historical project material, internal identifiers and the original bakery simulation.
- The production page links the Stockvia manifest. The manifest specifies standalone display, its three icons returned HTTP 200, and Chrome reported no installability errors in a fresh regular profile. Actual home-screen installation on physical devices was not tested. The app has no offline service worker.
- A touch-browser smoke check verified the pending role-selection state, empty orders, and visible invalid-CSV feedback. Live PostgreSQL, external POS and business database sync, live ILMU, WhatsApp delivery and push were outside local verification because their approved environments or credentials were unavailable.

## Known limits and backend ownership

Production authentication, durable merchant PostgreSQL, cross-device catalog and image storage, durable idempotency and lot accounting, partial deliveries, external POS and business database connectors, background notifications, and an authorized ILMU retail run remain open. The foreground alert read state is scoped to the demo browser tab. Some supplier draft text and less common backend or legacy messages can remain in English. Reports retain current ledger snapshots and reference costs. Merchant promotion pricing, historical valuation and margin would require approved cost and demand evidence. See the [backend integration handover](stockvia-backend-integration-handover.md) for priorities and acceptance criteria.

## Run from a clean checkout

Use Node.js 22 or newer and npm. From the project root:

```sh
cd app
npm ci
npm run build
npm run start -- -H 127.0.0.1 -p 3001
```

Open [Stockvia on port 3001](http://127.0.0.1:3001/), then choose Staff or Owner. Switch roles from the entry page in the same browser to share the sample shop. The production build uses the existing Google Fonts build dependency. For development use `npm run dev`. For checks use `npm run typecheck`, `npm run lint:boundaries`, and `npm test -- --maxWorkers=3` from `app/`. For the repository browser runner, install Playwright Chromium with `npx playwright install chromium`, then run `npm run e2e`.

## Pre-upload review

- The candidate source, tests and delivery documentation were scanned for common API-key patterns, private keys, credentialed connection strings and secret assignments. Findings were in historical PostgreSQL test notes for localhost. Treat credential-like examples as internal material for the first upload.
- Keep `app/src/`, `app/public/`, the app lockfile and build configuration, SQL and bundled migrations, tests, and reviewed documentation. Exclude environment files and runtime data, `node_modules/`, `.next/`, logs, caches, `coverage/`, `test-results/`, `playwright-report/`, local editor and agent settings, `.phase1-tools/`, source rollback ZIPs and `app/.scratch/`.
- Review `result/reviews/`, `result/research/`, `result/prototypes/`, `result/stockvia-phase3/` and `pic/` before including them. These contain internal working notes, sample assets, and historical screenshots. The localhost connection-string matches were in `result/research/2026-11-29-supabase-adapter.md` and `result/reviews/2026-11-29-backend-r4.md` through `result/reviews/2026-11-29-backend-r7.md`. Inspect any future merchant-supplied data or imagery separately before sharing.
- This delivery comes from the original ZIP. Upload should use the team's confirmed repository and branch workflow. The Phase 5 source rollback is `.phase1-tools/stockvia-phase5-source.zip` in the parent workspace. SHA-256 `4DA17F277F62E23F4429681F0139E0A576D71938A0E65F7AA17471A50F0236A2`.
- The pre-refinement Phase 6 baseline is `.phase1-tools/stockvia-phase6-source.zip` in the parent workspace. SHA-256 `1F17BBBB30AB10331A076E465102F6392E4CA76BE71C1B548FF6873FF62CF6FE`. It contains source, lockfile and documentation, with local environments and generated files excluded.
