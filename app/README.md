# Stockvia app and original RotiPilot backend

The Next.js website runs the Stockvia retail demo on top of the original RotiPilot packages. For the current website and environment limits, see the [final delivery report](../result/stockvia-final-delivery-report.md). The original bakery workflows described in the [proposal](../result/proposal.md) remain available in the backend simulation and tests.

## Run it

```bash
npm ci
npm run dev        # Stockvia web app
npm run check      # typecheck + module boundary lint + all tests
npm run simulate   # one full demo day, printed step by step
```

Tests: `npm test`, never bare `npx vitest` (see `scripts/vitest.mjs`).

The Stockvia website uses in-memory PGlite with demo role selection and manual receiving. The original `openPostgres({ url })` adapter can apply the same migrations to a PostgreSQL server. PostgreSQL parity tests require an approved disposable `TEST_POSTGRES_URL`. The original backend simulation uses scripted vision responses. The ILMU adapter remains available for authorized integration testing, and the retail website uses manual inspection.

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

See the [original architecture decisions](../result/docs/adr/) and the [current backend handover](../result/stockvia-backend-integration-handover.md).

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
