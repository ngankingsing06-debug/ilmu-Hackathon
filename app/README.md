# Stockvia app and original RotiPilot backend

The Next.js website is the Stockvia shop, on top of the original RotiPilot packages. It has one mode, the real shop's; the judges' project runs the same code on the sample shop (`npm run sample-shop -- load-judges`). For the current website and environment limits, see the [final delivery report](../result/stockvia-final-delivery-report.md). The original bakery workflows described in the [proposal](../result/proposal.md) remain available in the backend simulation and tests.

## Run it

```bash
npm ci
npm run dev        # Stockvia web app
npm run check      # typecheck + module boundary lint + all tests
npm run simulate   # the sample shop's week, then the engine on a full day, printed step by step
npm run e2e        # the customer shop on a phone, against a running server (playwright.config.ts)
```

Tests: `npm test`, never bare `npx vitest` (see `scripts/vitest.mjs`).

Local `npm run dev` needs `SESSION_SECRET` and `COOKIE_SECRET` (see below) and keeps its data in PGlite on disk. The original `openPostgres({ url })` adapter can apply the same migrations to a PostgreSQL server. PostgreSQL parity tests require an approved disposable `TEST_POSTGRES_URL`. The original backend simulation uses scripted vision responses. The ILMU adapter remains available for authorized integration testing, and the retail website uses manual inspection.

## Starting the shop

The demo mode (Roti Kita sandboxes, the role chooser, the old Quotes pages) was removed in ticket real-shop/22. `STOCKVIA_MODE` may stay set to `shop` or be left out; any other value, `demo` included, refuses to start. On start:

- the app refuses to start unless `SESSION_SECRET` and `COOKIE_SECRET` are both set, at least 32 characters, and different (`src/app/mode.ts`, checked in `src/instrumentation.ts`);
- a production server (`next start`, Vercel) also refuses to start without `STOCKVIA_SHOP_URL`, the shop's `https://` address: HitPay's return address and the shared shop link use it, never a request's `Host` or `X-Forwarded-Host` header. `next dev` without it uses `http://localhost:<PORT>`;
- the database is Postgres at `DATABASE_URL` (one connection, no migrations at start), or without it PGlite on disk in `STOCKVIA_DATA_DIR` (default `.data/shop`);
- migrations run only as a deploy step: `npm run migrate` (uses `MIGRATION_DATABASE_URL`, Supabase's session pooler, when set; otherwise `DATABASE_URL`);
- the shop's name is `STOCKVIA_SHOP_NAME`.

### Daily jobs and phone alerts (ticket 13)

- `vercel.json` runs two Vercel Cron jobs (times in UTC): the night run `GET /api/jobs/night` at 02:00 Malaysia time (`0 18 * * *`) and the morning push `GET /api/jobs/morning` at 07:30 (`30 23 * * *`; on the Hobby plan Vercel fires within that hour). Both refuse every request without `Authorization: Bearer <CRON_SECRET>`; set `CRON_SECRET` (at least 32 random characters) in the project and Vercel sends it. Without it every job request is refused. Each runs once per Malaysian day (`job_runs`).
- Phone alerts are Web Push, written directly on Node's crypto (no npm package; assessment in `../result/research/2026-12-06-web-push.md`). Run `npm run push:keys` once and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (a secret, Production only) and `VAPID_SUBJECT` (`mailto:` or `https:` contact). Without all three, alerts cannot be turned on and the morning line stays only on the home page.
- The Owner taps "Turn on morning alerts" on Today; Staff tap "Turn on order alerts" on an enrolled phone. On an iPhone this works only in the installed app (Share → Add to Home Screen, iOS 16.4+). "Send a test alert" checks one phone.
- The morning line is the first card on the Owner's Today, with whether this morning's push reached a phone and why not. A phone the push service calls gone is forgotten.

### The customer shop (ticket 11)

- `/shop` is the public shop page (no sign-in): published sets first, then the managed items by category with a price and an availability band, never a count. `/shop/p/<id>`, `/shop/cart` (cart and checkout), `/shop/order` (My order), `/shop/privacy`, `/shop/terms`. Malay, English and Chinese.
- Online payment is off (`shop_settings.online_payment_live`): customers reserve for pickup and pay at the counter, or take the shop's own delivery to its postcodes and pay at the door. `/api/shop/quotes` and `/api/shop/pay` answer 404 while it is off (courier, Lalamove and online payment are ticket 12).
- The page runs as the Postgres role `rotipilot_customer_web`, which has no table grant: it reads the published sets view and calls the functions of migration `0031`. The order function recomputes every price, checks availability (projected stock less one day's forecast and what is already held), the per-line limit, the cap on unpaid holds and the order limits per phone, device and IP. Nobody can update an order's status directly; every change follows the transition table.
- My order is opened by a private link whose token sits after `#`; the page sends it in the `x-order-token` header to `/api/shop/order`. The 4-digit pickup code is an HMAC of the token's hash (keyed with `COOKIE_SECRET`), not stored.
- Staff: the "Online" tab (`/staff/online`): set aside, customer is here (the amount to collect is the only money on a Staff screen), ring-up tick with the tender, something is short, the delivery run (paid cash / DuitNow / not home, ring-up on return). Every new order pushes "New pickup order SV-1041 · 2 items" to the Owner and enrolled Staff phones.
- Owner: `/owner/shop` (seller details, opening hours, the delivery area, fee and slot, items on the page) and cards on Today (share the shop on WhatsApp, door payments to tick, count check). Set `STOCKVIA_SHOP_URL` to the shop's public address so the share message carries the link.
- Each online sale is counted once: its items stay reserved until the POS import that contains its ring-up (matched by the order number in the POS note column, else by the one receipt holding all its lines); migration `0032`.
- Customer name, phone and address are in `online_customers` with `delete_after` (30 days after the order closes); the night job deletes them and closes holds that ended.
- While the sample shop is loaded the page takes no order ("This is a sample shop"). The judges' copy sets `STOCKVIA_SAMPLE_ORDERS=1` (only there, never on the shop's own project): the sample shop then takes pickup and door orders, so a judge can follow an order from `/shop` to Staff's Online tab. Every shop page says "Sample shop: you can try ordering, but nothing is charged or delivered"; online payment stays shut even if HitPay is connected. The first visit gives the sample shop opening hours (every day 9 am–9 pm), one delivery area for every postcode at RM 8 and two slots a day, only while it has no hours and no area of its own. Each such order is marked `online_orders.sample` by the database (migration `0039`), and the switch to the shop's own data removes it with its lines, customer and holds.

### Online payment and delivery options (ticket 12)

- Switched on by the Owner in Manage → Connections ("Online payment and delivery"), only while HitPay is connected (or in test mode) and after one RM 1.00 test payment HitPay confirmed. Pickup and the shop's own delivery stay paid in person; Lalamove and courier delivery are paid on HitPay's hosted page.
- Checkout: postcode → courier prices (EasyParcel) at once; street address → Lalamove (motorcycle, car) through the geocoder. Up to 3 options chosen in code (`customer-shop` `chooseDelivery`: fastest, cheapest, another carrier; chilled carts: no courier, Lalamove only for a trip of 60 minutes or less, plus the chilled fee). No model call anywhere in checkout. `POST /api/shop/quotes` (cart cookie required, Malaysian postcode, 10 per 10 minutes per device and IP, courier rates cached 6 h).
- `mark_paid()` (migration `0033`) is the only path to a paid order and only the role `rotipilot_payments` may run it, from `POST /api/hooks/hitpay` (register this URL once in HitPay's dashboard; its salt is `HITPAY_WEBHOOK_SALT`) and from the return page's status check (`POST /api/shop/pay`, rate-limited). Refunds are done by the Owner (HitPay's dashboard, or the bank app for DuitNow) and then tapped "Refunded".
- Environment: `HITPAY_API_KEY`, `HITPAY_WEBHOOK_SALT`, `HITPAY_SANDBOX=1`, optional `HITPAY_CURRENCY` (default MYR); `EASYPARCEL_CLIENT_ID/SECRET/REFRESH_TOKEN`; `LALAMOVE_API_KEY/SECRET`; `GOOGLE_MAPS_API_KEY` (placeholder geocoder, see `result/research/2026-12-06-geocoder.md`); the shop's origin: `STOCKVIA_SHOP_ADDRESS`, `STOCKVIA_SHOP_POSTCODE` (else read from the address), `STOCKVIA_SHOP_LAT`, `STOCKVIA_SHOP_LNG`, `STOCKVIA_SHOP_PHONE`, `STOCKVIA_SHOP_URL`.

## Sample shop (sample data)

A generated baking-supplies shop with known answers, for proving the system before the real shop's data arrives (ticket 17, plan in `../result/research/2026-12-05-datasets.md`). Every name starts `SMP-`, every brand and Supplier is invented, and every file says "Sample data". The screens show the names without `SMP-` (`src/app/sample-display.ts`, wrapped round the shop's store in `src/app/store.ts`: names going back in, such as a link's product, get it back); the database keeps it, because the switch to the shop's own data finds the sample rows by it. Generated files are not committed; only the generator (`src/packages/sample-shop/`), its small test fixtures and this section are.

```bash
npm run sample-shop -- generate            # writes ../data/sample-shop/ (git-ignored), seed 20261205
npm run sample-shop -- generate --seed 7   # same seed → byte-identical files
npm run sample-shop -- load                # imports it through the real POS import into .data/sample-shop-db
npm run sample-shop -- load-judges         # the judges' copy only: the whole sample shop into the SHOP's database (DATABASE_URL or STOCKVIA_DATA_DIR) through the Owner's setup steps; run `npm run migrate` first
npm run sample-shop -- setup-rest          # after load-judges: sets up the other 139 bought products (Supplier, pack, opening count, price list) for a whole monthly buy plan
npm run forecast -- export | load | plan 2027-01 | retire RUN_ID   # the monthly forecast loop (../result/demand-forecast/README.md §9); the Owner reads it at /owner/buy/month
```

What `generate` writes: `receipts/*.csv` (26 months, 2024-10-01 to 2026-12-04, in the import's columns plus `customer_type` and `refund_of`, each file under the 4 MB upload limit), `receipts-foreign-layout/*.csv` (the same receipts as a POS that writes the number on the first row only, `dd/mm/yyyy` and RM line totals; import format in `manifest.json`), `catalogue.csv` (163 SKUs with categories, sizes, Supplier packs, shelf lives), `suppliers.csv`, `supplier-costs.csv` (monthly cost per SKU), `chats/` (Supplier quote chats in Malay, English and Chinese: WhatsApp text exports and a Telegram `result.json`), `setup/` (the setup sheets: Suppliers, managed items with each Supplier's pack and own names, an opening count), `known-skips.csv` (empty since ticket 09), `manifest.json` (seed, every parameter and its source, counts) and `ground-truth.json` (every planted pattern, its values, and the named check a later ticket turns into a test).

The import takes every row (ticket 09): weighed fillings in decimal kg, refunds (a linked item's goes back to stock; with `refund_of` it is taken off the original receipt's basket) and voids (netted on their receipt), and marks trade receipts (`customer_type=trade` or more than 15 products). The chats go in through Manage · Setup · Supplier chats (or `setup/chat.ts`), after the `setup/` sheets.

Prices: without PriceCatcher the levels are the team's assumptions, and the manifest says so. The downloaded files are in `../data/raw/` (sources, licences and checksums in `../data/README.md`). To calibrate: `npm run sample-shop -- generate --pricecatcher-lookup ../data/raw/pricecatcher/lookup_item.csv --pricecatcher-prices ../data/raw/pricecatcher/pricecatcher_2026-11.csv`.

Real-data cross-check (UCI Online Retail II, CC BY 4.0): each sheet of `online_retail_II.xlsx` saved as CSV is in `../data/csv/`. `npm run sample-shop -- convert-uci ../data/csv/online_retail_II-2010-2011.csv` writes `../data/uci-import/` (add `--dates dmy` or `--dates mdy` if Excel wrote slash dates the converter cannot tell apart), then `npm run sample-shop -- load-uci`. Nothing is downloaded by these scripts.

Replacing it with the shop's own data: the shop's export, catalogue and Supplier chats go into the shop's database (`.data/shop` or Supabase); the sample data is never loaded there (`load` refuses a database that has non-`SMP-` products, `load-uci` refuses any non-empty one). Delete `../data/sample-shop` and `.data/sample-shop-db` when they are no longer needed. On setup day, compare the manifest's parameters (basket size, trade share, festival uplift) with the shop's real export.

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
| `sales` | POS CSV import (decimal, refund and void lines, trade receipts, every product known, preview, Undo for 24 hours), day summary, Sell-out times, history |
| `bake-plan` | Set and confirm a Bake Plan; consumption by Recipe |
| `forecast` | Demand, trend, festive factor, 3-of-4 rule → planned units |
| `insights` | Substitution, decline, bundles |
| `purchasing` | Purchase maths (`index.ts`) and draft orders (`orders.ts`) |
| `agent` | Order, negotiation and Return messages with WhatsApp links |
| `demo-bakery` | Roti Kita Bakery: invented data with planted patterns, for tests and `npm run simulate` (the app never opens it; `screens/demo-store.ts` is a test fixture) |
| `sample-shop` | The sample baking-supplies shop (generated, with ground truth), festival dates, UCI Online Retail II converter |
| `upload-link` | The POS computer's upload-only link: hashed token, 4 MB, 10 uploads an hour, answers only the counts |
| `setup` | Setting the shop up from its files: Suppliers and items sheets (`supplier_items`: each Supplier's pack, names, code), opening count, the setup check; `chat.ts`: Supplier chat exports (WhatsApp .txt/.zip, Telegram JSON) into price history and baselines, the file not kept |
| `customer-shop` | The customer shop with online payment off: the public page as its own database role (`shopFrontFor`), Staff's Online tab (`staffOnlineFor`), the Owner's settings and evening list (`ownerOnlineFor`), counting each sale once (`countingFor`), the share message |
| `push` | Phone alerts by Web Push (RFC 8291/8292, written directly): subscriptions per device (Owner, enrolled Staff), the sender port (real, stand-in, memory), the new-order alert without personal data |
| `day` | Wires everything into one bakery day: the API and `simulate` call this |

See the [original architecture decisions](../result/docs/adr/) and the [current backend handover](../result/stockvia-backend-integration-handover.md).

## Credits

Third-party software this app is built on (versions as installed, licenses from each package):

| Package | Version | License | Used for |
|---|---|---|---|
| [PGlite](https://github.com/electric-sql/pglite) (`@electric-sql/pglite`) | 0.6.1 | Apache-2.0 | In-process Postgres for development and tests |
| [node-postgres](https://github.com/brianc/node-postgres) (`pg`) | 8.23.1 | MIT | Connecting to Postgres / Supabase |
| [Next.js](https://github.com/vercel/next.js) | 16.4.6 | MIT | Web app |
| [React](https://github.com/facebook/react) (`react`, `react-dom`) | 19.3.1 | MIT | Web app |
| [Zod](https://github.com/colinhacks/zod) | 4.6.7 | MIT | Validating ILMU replies |
| [Vitest](https://github.com/vitest-dev/vitest) | 5.1.2 | MIT | Tests |
| [Playwright](https://github.com/microsoft/playwright) (`@playwright/test`) | 1.60.0 | Apache-2.0 | Browser tests |
| [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) | 18.9.0 | MIT | Module boundary lint |
| [tsx](https://github.com/privatenumber/tsx) | 4.23.15 | MIT | Running TypeScript scripts |
| [TypeScript](https://github.com/microsoft/TypeScript) | 5.9.3 | Apache-2.0 | Language |

Datasets the sample-shop scripts read when the user supplies them (never bundled, never downloaded by the scripts): UCI Online Retail II, Chen, D. (2012), UCI Machine Learning Repository, https://doi.org/10.24432/C5CG6D, CC BY 4.0; KPDN PriceCatcher via data.gov.my, CC BY 4.0.

The AI that reads photos is the ILMU API (YTL AI Labs), called only from the server with the key in `.env`.
