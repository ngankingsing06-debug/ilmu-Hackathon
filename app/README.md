# Stockvia

The desktop frontend opens at `/` and talks to the [retail API](docs/retail-api.md), which this app serves at `/api/retail/v1` on the backend packages: run `npm run dev`, open `/`, choose **Sign in** and pick Owner or Staff to get your own copy of the demo shop. The development workspace at `/sample` uses local fixture records. See the [walkthrough](../result/retail-desktop.md) for sales import, inventory, promotion, procurement and reporting flows.

The original bakery backend remains available through `/legacy`. Its packages cover the stock ledger, photo inspection, POS imports, forecasts, bake plans, and purchasing. Its design is recorded in [the original proposal](../result/proposal.md).

## Run it

```bash
npm install
npm run check      # typecheck + module boundary lint + all tests
npm run simulate   # one full demo day, printed step by step
```

Tests: `npm test`, never bare `npx vitest` (see `scripts/vitest.mjs`).

The database is an in-memory Postgres (PGlite) for development and tests. `openPostgres({ url })` runs the same SQL migrations and Sessions on a Postgres server (Supabase in production); `DATABASE_URL` belongs in `.env` only. Tests against a real server run when `TEST_POSTGRES_URL` is set: see `../result/research/2026-11-29-supabase-adapter.md`. Photos are read by the mock Vision with scripted demo replies: `npm run simulate` and the demo screens always use it, because their photos are file names, not images. The real ILMU adapter is ready and tested (`ilmuVision`; `visionFromEnv` in `src/packages/vision/ilmu.ts` picks it when `ILMU_API_KEY` is set, `ILMU_VISION_MODEL` optional, default `ilmu-mini-v3.3`), but no entry point calls it yet: the API layer that takes real photos will.

## Where things are

Every folder in `src/packages/` is one module, imported only through its root files (rules in `src/packages/README.md`, enforced by `npm run lint:boundaries`).

| Module | What it does |
|---|---|
| `db` | PGlite and Postgres (Supabase) adapters, migrations, Owner/Staff database roles |
| `photos` | Evidence photos (invoice, goods, label): a folder on disk or Supabase Storage; signed links for Return claims |
| `auth` | Signing in: Owner phone + password, Staff 4-digit PIN (scrypt hashes, 5 tries then a 15-minute lock), signed session tokens |
| `vision` | Read invoice / goods / expiry photos; mock and ILMU adapters |
| `inspection` | What to suggest from what the AI saw |
| `receiving` | A Delivery from invoice photo to closed |
| `stock` | The ledger: on hand, usable on a date, use-first list, Waste |
| `returns` | Return drafts, return window, status |
| `sales` | POS CSV import, day summary, Sell-out times, history |
| `bake-plan` | Set and confirm a Bake Plan; consumption by Recipe |
| `forecast` | Demand, trend, festive factor, 3-of-4 rule → planned units |
| `insights` | Substitution, decline, bundles |
| `purchasing` | Purchase maths (`index.ts`) and draft orders (`orders.ts`) |
| `agent` | Order, negotiation and Return messages with WhatsApp links |
| `demo-bakery` | Roti Kita Bakery: invented data with planted patterns |
| `day` | Wires everything into one bakery day: the API and `simulate` call this |

Work is tracked in `.scratch/bake-day-mvp/` (spec + 12 tickets). Decisions: `../result/docs/adr/`.

## Credits

Third-party software this app is built on (versions as installed, licenses from each package):

| Package | Version | License | Used for |
|---|---|---|---|
| [PGlite](https://github.com/electric-sql/pglite) (`@electric-sql/pglite`) | 0.6.1 | Apache-2.0 | In-process Postgres for development, tests and the demo |
| [node-postgres](https://github.com/brianc/node-postgres) (`pg`) | 8.23.1 | MIT | Connecting to Postgres / Supabase |
| [Next.js](https://github.com/vercel/next.js) | 16.4.6 | MIT | Web app |
| [React](https://github.com/facebook/react) (`react`, `react-dom`) | 19.3.1 | MIT | Web app |
| [Zod](https://github.com/colinhacks/zod) | 4.6.7 | MIT | Validating ILMU replies |
| [Vitest](https://github.com/vitest-dev/vitest) | 5.1.2 | MIT | Tests |
| [Playwright](https://github.com/microsoft/playwright) (`@playwright/test`) | 1.60.0 | Apache-2.0 | Browser tests |
| [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) | 18.9.0 | MIT | Module boundary lint |
| [tsx](https://github.com/privatenumber/tsx) | 4.23.15 | MIT | Running TypeScript scripts |
| [TypeScript](https://github.com/microsoft/TypeScript) | 5.9.3 | Apache-2.0 | Language |

The AI that reads photos is the ILMU API (YTL AI Labs), called only from the server with the key in `.env`.
