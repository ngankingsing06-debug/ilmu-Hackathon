# Stockvia final cleanup report

The cleanup uses the latest local Stockvia source, including the approved landing page and Owner UI polish from delivery commit `8f133bdb063a91b1a6341776c1f01e4370e02df0`. The [local production preview](http://127.0.0.1:3006/) runs from an isolated build copy checked byte-for-byte against the cleaned workspace source, tests, scripts and assets. The previous preview on port 3005 served as the comparison baseline.

## Recovery

The pre-cleanup backup is `../.phase1-tools/stockvia-before-final-cleanup.zip` relative to the project root. It includes all 566 source, asset, documentation and working-note files present at the start. Every ZIP entry was compared with its on-disk original. SHA-256 is `71ef767aeadc515686301ab92bb9a582c388937314bb6491aab6cd83951367fd`. Restore into a separate directory to compare or recover files. Installed dependencies, environment secrets, runtime data and generated build and test output are outside the source archive.

## Files removed

| Paths | Files | Reason |
| --- | ---: | --- |
| `result/prototypes/ui-design/`, `ui-design-bakery/`, `ui-design-options/`, `ui-design-v3/` under `result/prototypes/` | 38 | Retired HTML, CSS and JS UI prototypes, including two vendored animation bundles. The original design screenshots and decisions remain under `pic/` and `result/`. |
| `result/stockvia-auth-images/`, `result/stockvia-definitive-landing/`, `result/stockvia-phase3/`, `result/stockvia-refinement/`, `result/stockvia-system-audit/` | 75 | Earlier Stockvia screenshot sets and two screenshot indexes. The final audit and delivery report retain their verification findings. |
| `app/public/stockvia-ingredients.webp`, `app/public/stockvia-dashboard-desktop.webp`, `app/public/stockvia-dashboard-mobile.webp` | 3 | Superseded hero photo and dashboard captures. Current landing and sign-in artwork use the two retained SVGs. |
| `app/.scratch/` | 26 | Completed implementation tickets, scratch specifications and review notes captured in the recovery ZIP. |
| `app/docs/stockvia-phase4-backend-requirements.md` | 1 | Superseded by the current backend handover, which now carries the remaining rollout details. |
| `app/test-results/` | 9 | Generated screenshots from an earlier Playwright run. The source tests that produce them remain. |

The rollback ZIP contains all 143 removed project files. The nine regenerated-on-demand test screenshots were outside the source count. The clean tree retains the original team proposal, research, review notes, architecture decisions, design references, and the CV evaluation prototype.

## Code and documentation consolidation

- Removed 39 unused translation entries, mostly earlier landing copy, demo text and replaced report or status labels. Kept current English, Simplified Chinese and Bahasa Melayu strings and dynamic backend message templates.
- Removed the unused `rowsFor` helper in `app/src/ui/owner/messages-flow.tsx` and unused `POS_COLUMNS` constant in `app/src/packages/sales/index.ts`. The live message layouts and POS parsing paths retain their existing implementations.
- Removed four orphaned CSS rules and eliminated redundant catalog filter declarations while keeping the effective layout values. Component review traced UI imports, including the Staff shelf check's reused form, undo controls and live report tables.
- Reviewed the direct dependencies and their runtime, build or test entry points. Next.js, React, PGlite, PostgreSQL, ILMU response validation and all existing development tools are still used. The lockfile is unchanged.
- Consolidated outstanding Phase 4 rollout details into the [backend handover](stockvia-backend-integration-handover.md). Updated the README, [delivery report](stockvia-final-delivery-report.md), [system audit](stockvia-final-system-audit.md), and [traceability matrix](stockvia-feature-traceability.md) to point to the current material.
- Removed credential fields from five historical localhost connection examples. The remaining project files returned zero matches for the key and credential patterns checked. The ignore rules cover dependency and build directories, caches, test output, local settings, secrets and recovery ZIPs.

## Retained implementation

The approved landing and PWA manifest match the recovery snapshot byte-for-byte. The build's page and API map matches the prior preview. All working Owner and Staff routes, authentication, database schema and migrations, original RotiPilot backend packages and bakery simulation, Computer Vision and ILMU adapters, forecasting, Market Basket Analysis, inventory, purchasing, supplier drafts and existing tests remain. The catalog keeps the five credited ingredient photos, shared placeholder and browser-local photo override.

## Before and after

| Scope | Before | After |
| --- | ---: | ---: |
| Project files excluding local generated or private files, including this report | 566 | 424 |
| Files under `app/src/` | 221 | 221 |
| TypeScript, TSX, CSS and SQL under `app/src/` | 217 | 217 |
| Page, layout and API route files | 20 | 20 |
| Existing tests and E2E helpers, including those under `app/src/` | 62 | 62 |
| Files under `app/public/` | 14 | 11 |

## Verification

- TypeScript passed both the repository check and an additional unused-local and unused-parameter check. Dependency Cruiser passed for 218 modules and 671 dependencies. A clean offline dependency install and production build succeeded. The build used the existing Google Fonts download.
- Five targeted Vitest files passed all 37 tests, covering tokens, catalog and reports, retail stock and POS behavior, and ILMU protocol handling through controlled responses.
- Four existing Chrome E2E scenarios passed. They cover catalog search and image upload, report export, POS import, permissions, purchasing navigation, stock alerts, bundle evidence and language persistence.
- Compared 18 screenshot pairs with the approved preview at 1440, 768 and 360 px. The landing was checked in all three languages. Owner sign-in, Catalog and Reports were checked in English. All pairs were pixel-identical after retesting a transient tablet artwork paint difference on fresh fixed-width loads. No page-level horizontal overflow or browser exceptions were observed during comparison.
- All six demo catalog cards rendered their ingredient photos. The standalone PWA manifest and 13 retained asset URLs responded with HTTP 200. The three removed WebP URLs returned HTTP 404. All 52 checked local Markdown links in the README and authoritative Stockvia documents resolved.

## Remaining limitations

The preview uses demo authentication, transient PGlite data and browser-local catalog overrides. Production PostgreSQL, external POS and business database integration, live ILMU, live WhatsApp delivery, scheduled push and physical PWA installation remain outside this cleanup. See the [backend handover](stockvia-backend-integration-handover.md) for the outstanding requirements. This work was performed locally.
