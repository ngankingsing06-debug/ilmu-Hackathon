# The monthly forecast is made in Python outside the app, saved in the shop's database, and turned into a buy plan when it is read

Status: proposed 2026-12-07 (the user asked for preprocessing, EDA, feature engineering and tuned feature weights to predict next month's buying, then for it to be connected to the database). Adds to ADR-0004 (TypeScript, Next.js, Supabase); does not replace the daily Buy list.

The monthly forecast (`result/demand-forecast/pipeline.py`) needs pandas, scikit-learn's gradient boosting and a linear programme, and a backtest that refits about 250 models. That is a batch job of minutes, not a request. It runs in Python on an **export** of the shop's database (`npm run forecast -- export`), and its result is saved back as one **forecast run** (`npm run forecast -- load`, tables `forecast_runs` and `forecast_lines`, migration 0042).

- Only the forecast is stored: per product and month, the middle (P50), the retail part, the **safety stock**, the order-up-to level and the reason in words (without pack counts). **What to buy is not stored.** `buyPlan(month)` works it out when it is read, for the stock expected on the 1st of the month: on hand from the stock ledger now − what the stored forecasts say sells between the last imported sale and the 1st + purchase orders already confirmed or sent and due by the end of the month. Buy = P50 + safety stock − that, rounded up to the Supplier's pack. Stock received or sold after the forecast still counts.
- A need under a quarter of one pack buys no pack (the pack would last four months or more); the plan lists it as "buy one only if a customer asks". Python's plan applies the same rule.
- A bundle made in the shop is not bought: the pipeline adds its forecast to the items it is made of and leaves it out of the stored lines.
- Per product and month, the line from the run with the latest sales (`as_of`) wins: a newer run that covers only some products does not hide the others. Older runs stay as history (what was expected, to compare with what sold); `npm run forecast -- retire RUN_ID` takes a wrong run back.
- The plan also says what sells before the 1st beyond on hand + incoming (the December gap): those orders come first, from the daily Buy list. A month that has started is refused: the daily Buy list orders for it.
- The pipeline's file is read strictly: an empty or non-numeric number stops the load (pandas writes NaN as an empty field, which would otherwise read as 0 and buy nothing). Also refused, with one sentence and nothing saved: an `as_of` after today, a product twice in a month, a number above 10⁹, and a file whose products are more than 5% unknown to the shop (`--allow-unknown` saves the rest); an empty run is never saved.
- Owner only, like prices (ADR-0006): Staff can neither read nor write forecasts. The export carries prices, so it is Owner only too.
- The daily Buy list (lead days + order cycle, `purchasing`) stays the tool for each order. The monthly plan answers the question before it: how much stock and money January needs, by Supplier, and when the first order must go.

## Considered options

- **Port the model to TypeScript inside the app.** No gradient boosting or LP solver worth trusting in the app's dependencies; the backtest would run in a request. Rejected for now; the learned result is simple enough to port later if the Python step becomes a burden (retail: about 1.05 × the de-festivalised 12-month average × the item's festival lift; trade: about 1.0 × its 12-month average, partly growth-adjusted, × the shop's festival lift; both with a small extra weight on the festival uplift).
- **Python writes straight to Postgres.** Works on Supabase, not on the local PGlite folder (it lives inside the Node process). The export/load pair works on both, and keeps every write going through the app's roles.
- **Store the buy quantities.** They go stale with the first delivery. Rejected.

## Consequences

- Two processes must not open one PGlite folder at once: stop `npm run dev` before `npm run forecast` on the same folder (on Supabase this does not apply).
- The judges' copy of the sample shop sets up only the 23 chat-quoted products; the other 140 have no stock item or Supplier, so their plan has no stock to subtract and is in single units, under "(no Supplier set up)". `npm run sample-shop -- setup-rest` sets up the other 139 bought products through the Owner's own items and stock sheets, with the sample's price list; the bundle stays unset (made in the shop). Its opening count (2 packs each) is an assumption, so the sample's December gap is large.
- The Owner reads the plan in the app at `/owner/buy/month` (linked from What to buy, real shop only): by Supplier, ordered by the day the first order must go, with packs, RM at the newest Supplier price, the December gap and the forecast's backtest error. It is read-only; ordering stays in What to buy.
- Stock-outs cannot be told from ordinary quiet days by sales alone: on the sample shop only 2 of the 22 runs of zeros the pipeline flags are the 3 planted stock-outs. They are used only so that zeros do not drag a forecast down, never shown as alerts. The stock ledger can tell, once it is kept for those items (the sample database's ledger starts on 2026-12-05, after its last sale, so it cannot yet).
