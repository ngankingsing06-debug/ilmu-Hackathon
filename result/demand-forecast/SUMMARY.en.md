# How much to buy in January 2027: monthly demand forecast and buy plan

One-page summary of `README.md` (Chinese, full detail). Made 2026-12-07 on the sample bakery-supply shop (163 products, sales 2024-10-01 to 2026-12-04), checked on real data (UCI Online Retail II).

## The answer

- **January 2027: about 42,800 units expected (P50), RM 434k at the latest supplier prices.**
- **Buy plan if the shelves were empty on 1 January: RM 576k.** This adds safety stock and rounds up to supplier packs.
- **The live plan subtracts the stock expected on 1 January.** That is on hand now, minus what the forecast says sells in the rest of December, plus confirmed purchase orders. The plan is grouped by supplier, with the date the first order must go (the tools supplier: 22 December).
- **January is the Chinese New Year stock-up month** (CNY is 6 Feb 2027; buying starts 6 weeks before). Some retail items sell 2–6× their usual rate. Bulk trade orders rise about 22%.
- **Checked against months the model never saw**: the sample shop's generator was run forward to 2027-01-31.
  - Sample shop (looked at while the model was built, so not independent): December +3.6%, January −2.5% (WAPE 0.213). P50 plus the monthly buffer covered 97% / 95% / 93% of A / B / C items in January; the targets are 95 / 90 / 80%.
  - Two held-out shops (other generator seeds, scored once after the model was final): average WAPE 0.289 against 0.338 for the 56-day mean. One of the four months was worse than the 56-day mean (seed 23, December +38%).

## How

1. **Cleaning.**
   - The foreign-layout export is a duplicate; it is read once.
   - Trade receipts are found from line counts: 1,445, all of the generator's.
   - Refunds go to the channel of the receipt they give back; voids are netted out.
   - Closed days count as unknown, not as zero sales.
   - Runs of zero sales are imputed for training only. Sales alone cannot prove a stock-out: only 2 of the 22 runs flagged are real.
2. **Features, one row per item × channel × origin month × horizon.**
   - Retail and trade are modelled separately.
   - Monthly rates are de-festivalised.
   - Festival windows are measured from the data (CNY 6 weeks, Raya 4, Mid-Autumn 4, Deepavali 3, Christmas 3).
   - Each item's festival lift is shrunk towards the shop's pooled lift. Each past window is compared with ordinary days within half a year of it, so growth does not shrink older windows.
   - The shop's growth trend is a feature.
   - A test proves that no feature looks past its origin month.
3. **Weights.**
   - Seven candidate forecasts (including a festival-extra term) are mixed with non-negative weights. A linear programme fits them to minimise total absolute error (WAPE), per channel.
   - Learned weights:
     - Retail ≈ 1.04 × its 12-month level × the item's festival lift, plus a small festival extra (0.05).
     - Trade ≈ 0.75 × its 12-month level + 0.23 × the growth-adjusted level + 0.03 × the 3-month level, × the shop's festival lift, plus festival extra 0.11.
   - Gradient boosting (16 settings) was tried. It did not lower validation error, so the blend gives it weight 0.
4. **Backtest.** Rolling origin over 15 months, with every model refitted on what was known at the time. Test months Mar–Nov 2026 were never used for tuning.

| Method | WAPE 1 month ahead | WAPE 2 months ahead |
|---|---|---|
| **This model** | **0.244** | **0.238** |
| 56-day mean (the app's daily level, without its festival uplift) | 0.320 | 0.325 |
| 3-month moving average | 0.276 | 0.302 |
| Same month last year × growth | 0.346 | 0.350 |

- **Error:** about 25% lower than the 56-day mean.
- **Calibration:** forecast intervals were calibrated separately for festival and ordinary months. On the test months they cover 78% / 91% / 95% (P80 / P90 / P95).
- **Real data (UCI, UK gift wholesaler):** the same pipeline is best on the test months, but only 1–4% ahead of the 56-day mean. The weights it learns are very different, so each shop must fit its own.
- **Festival months still run low:** −15% on the validation festival months, −3% on the test ones (ordinary months −1%). Festival-month safety stock is sized from festival-month errors to cover this.
- **Post-Christmas January:** every method misses by more than 100%.

## In the app's database

- **Round trip:** `npm run forecast -- export | load | plan YYYY-MM`.
  - The export writes the database's sales to the pipeline's input layout.
  - `load` saves the result as a forecast run (tables `forecast_runs`, `forecast_lines`; Owner only).
  - `plan` computes the buy plan when it is read, against live stock. Quantities to buy are never stored.
- **Guards:**
  - The pipeline's file is read strictly: an empty or non-numeric number is an error, never 0.
  - A need under a quarter of a pack buys no pack and is flagged.
  - A bundle made in the shop is bought as its parts.
  - Each product uses its newest forecast line; `retire RUN_ID` takes back a wrong run.
  - `load` refuses a future cut-off date, duplicates, and files whose products are not this shop's.
  - A month that has started (by the sales imported or by the calendar) is refused: the daily Buy list orders for it. The December gap is shown first: with all 162 bought products set up, 96 items sell 27,801 units more before 1 January than is on hand.
- **The live plan on the sample database (run 6, 7 Dec):** 122 items to buy, 2,896 packs, RM 527k for the whole of January. Each Supplier's first order fills only up to the sales before its next delivery plus safety stock; for example, cream cheese is 9 cartons first and 35 over the month.
- **Tests:** 27 app tests for the forecast module, 6 for the screen, and 11 Python tests.

## Limits and next steps

- **Data.** The shop is generated. A real shop's POS export should be run through the same loop.
- **In the app, read-only.** The Owner reads the plan at `/owner/buy/month`, by supplier, ordered by the day the first order must go. It shows:
  - the first order and the whole month in packs and RM;
  - the December gap and the backtest error;
  - warnings when an order is late, when the sales imports stopped, or when a Supplier's delivery days changed after the forecast. Draft orders from it are not built yet; ordering stays in the daily Buy list.
- **Setup.** The judges' copy sets up 23 chat-quoted products. `npm run sample-shop -- setup-rest` sets up the other 139, with an assumed opening count of 2 packs each and the sample's price list.
- **Day-by-day check.** Buying by this plan through January, with deliveries every order cycle and lost sales on a stock-out, fills 98.2% / 98.7% / 95.6% of units on the three shops. With the 56-day mean in the same rule, it fills 92.7% / 94.3% / 88.0%; scaled to the same stock value, it fills 94.7% / 95.6% / 91.0% (`policy_sim.py`). With festival lead times, the plan fills 96.0% / 98.2% / 91.5%.
- **Trade orders are the main risk.** A month can run 30% over by chance. Asking trade customers to pre-order two weeks ahead is worth more than further modelling.
