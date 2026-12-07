# Review: monthly demand forecast and January 2027 buy plan (result/demand-forecast), 2026-12-07

What was reviewed:
- Report and Python: `result/demand-forecast/README.md`, `pipeline.py`, `uci_prepare.py`
- Outputs: `out/`, `out-db/`, `out-uci/`, `db-export/`
- App side: migration `0042_monthly_forecast.sql`, `app/src/packages/monthly-forecast/` and `app/scripts/forecast.ts`
- Records: ADR-0013 and the three new GLOSSARY entries

Compared with: `result/企划书.md`, `result/track-card.md`, ADRs 0004/0006, the app's daily Reorder code (`day/lib/planning.ts`, `forecast/lib/retail.ts`) and the sample-shop generator.

## Round 1: not passed, 66/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-demand-forecast-r1/`.

| Criterion | Score | Pass line (>80%) |
|---|---|---|
| Working product | 28/40 | 32 |
| Real-world usefulness | 17/30 | 24 |
| Creativity | 15/20 | 16 |
| Demo | 6/10 | 8 |

### What I ran myself

- **`npm run check`**: passes. Typecheck is clean, the boundary lint found no violations (680 modules), and 201 test files passed (1,585 tests, 9 skipped). The 11 new monthly-forecast tests are among them.
- **`npm run simulate`**: exit 0. It does not touch the forecast.
- **Full rerun of the pipeline** (`--data data/sample-shop --out <scratchpad>`): it is bit-for-bit reproducible. The run log (weights, β, backtest, coverage, plan totals) is identical, and `purchase_plan_2027-01.csv`, `db_forecast_lines.csv` and the forecast CSV are equal to the committed ones. The rerun does **not** produce `10_nnls_weights.png`, so that file in `out/figures/` is stale.
- **`forecast export`** on a copy of `.data/forecast-sample`: byte-identical to `db-export/`. **`forecast plan 2027-01`**: identical to `out-db/buy_plan_db_2027-01.csv`.
- **Bad inputs to `load` and `plan`** (all against the copy):
  - Caught correctly: NaN p50, missing `as_of`, months `2027-13` and `2027-1`, an empty month, and a SQL-injection month string. A month with no forecast prints "no forecast saved".
  - A duplicate line is rolled back, but the user sees a raw pg stack trace.
  - Blank numeric fields **load silently as 0** (Important 5).
- **Leakage test**: I tripled every sale after 2026-06-30. The features for every origin up to 2026-06 did not change, so there is no look-ahead in feature building (festival window lengths held fixed).
- **True out-of-sample check that the authors did not do**:
  - I took the committed (HEAD) generator, kept the same seed and PriceCatcher calibration, and extended `PERIOD.to` to 2027-01-31.
  - The history reproduces: 125,290 lines become 125,337 (about 0.6% unit difference, from the global random number streams).
  - I then scored December 2026 and January 2027. Chart: `review_future_jan2027.png`.
- I looked at all 12 figures.

### README numbers checked against the outputs

Match:
- RM 53.1万 / 40.3万 and 39,751 units.
- The supplier table.
- Test WAPE 0.244 / 0.242 and the rehearsal 0.314.
- Coverage 89 / 96 / 98%.
- The UCI table and UCI weights.
- The out-db figures 0.245 / 0.243 / 0.315, 838 → 793 cartons, and 11 tests.

Do not match:
- "共 15,648 行": the run log has 31,296 rows (15,648 per channel).
- "15 个起点 × 18 个模型": it is 21 fits per origin (4 baselines + the weighted model + 16 GBM).
- "整体偏低 3.4%" is the 1-month-ahead bias; the plan is 2 months ahead, where the bias is −4.3%.
- "只有 5 个商品在数据库里有进货价" is wrong; 21 do (Important 3).

### Important

1. **The buy plan subtracts today's stock from January's need.**
   - `buyPlan` computes p50 + safety stock − `sum(stock_movements)` now, on 7 Dec. Most of today's stock will be sold in December.
   - Purchase orders already `confirmed`/`sent` (`purchase_orders.status`) are ignored.
   - The December forecast lines are stored but never used.
   - README §1 says to subtract the 1 January stock; §9 and the code subtract the live stock.
   - The app already projects stock (`planning.ts` `projectedStock`: onHand − soldSince); the monthly plan does not reuse it.
   - Fix (API layer): opening stock = on hand − remaining December P50 (pro rata from today) + open purchase-order lines due before 1 Jan. Add a test with a fast seller.
2. **Systematic under-forecast in the CNY / January months, and the README understates it.**
   - Backtest, 2 months ahead: January 2026 is −26% (trade −29%) and February 2026 is −25%. Ten of 14 months are negative.
   - Future check for January 2027: demand 43,951 against P50 39,751, so −9.6%.
   - Against P50 + safety stock, 27 of 163 items are short: 2,277 units, about RM 15k.
   - In-month coverage is 79.5% for A items (target 95%) and 68% for B items (target 90%).
   - README §2 says January loses about 1,400 units and the safety stock covers it.
   - Root cause: README §1 and the GLOSSARY say trade orders are unrelated to festivals. The generator multiplies the trade receipt rate by festival traffic (CNY ×1.35, Raya ×1.3, Christmas ×1.15; `sample-shop/lib/receipts.ts:188`).
   - The data alone show trade 6–20% higher inside the windows (measured against a 91-day mean of days outside the windows).
   - Per-item trade lifts are shrunk to about 1, so trade gets no festival effect. The 12-month mean also lags growth.
   - Fix: a pooled, shop-level traffic factor per festival for trade, plus a growth term. Report bias per month and re-run the rehearsal.
3. **The database path loses 16 of its 21 Supplier prices.**
   - `pipeline.py:853` keeps only the costs whose month equals the newest month overall (2026-11).
   - The export already gives the newest price per item, so its months run from 2025-12 to 2026-11.
   - So "RM 45,232 → 42,309 for 5 items" is wrong. At the live pack counts, the 21 priced items come to **RM 166,276**.
   - Fix: take the newest row per SKU, and add a test with mixed months.
4. **The stock-out detector is about 90% false alarms, and the figure shows one.**
   - Only 2 of the 22 flagged runs overlap the 3 stock-outs the generator planted (precision 2/22).
   - `06_stockout_example.png` (cake flour, 2025-03-18/19) is one of the false positives.
   - The README presents "找到 22 段" as a success.
   - The effect on the forecast is small (1,098 imputed units), but a real Owner shown these alerts would stop trusting the tool.
   - Fix: correct for multiple testing or use an overdispersed model with day-of-week; require the stock ledger. Report precision against the generator's record, and show the planted 2026-02-09 run instead.
5. **Blank numbers load silently as 0.**
   - `forecast.ts` uses `Number(r.p50)`, and `Number("")` is 0.
   - Tested: blanked p50, retail, safety and order-up-to for Mawar Cake flour, an A item. Run 4 saved 326 lines, and the plan bought 0 with no warning.
   - pandas writes NaN as an empty field, so any NaN in the pipeline would turn into "buy nothing".
   - Fix (check layer): a strict parser that rejects empty or non-numeric fields, with a test.
6. **The Owner cannot use it in the product.**
   - It is a command-line tool plus CSV and PNG files, and loading means stopping `npm run dev`.
   - In the database demo, 140 of 163 products appear as "(no Supplier set up)" and are bought by the unit. `data/sample-shop/setup/items.csv` has only 23 items, although `catalogue.csv` has the Supplier and pack for all 163.
   - Fix: give the sample setup all 163 items. Put an Owner screen "January buy plan" through design-first in `pic/` (by Supplier, first-order date, the reason, a draft order into the existing purchasing flow). Replace the command line with a job or route.
7. **Plan lines a real Owner would reject.**
   - With zero opening stock (the sample run): 1 carton of 100 mooncake boxes (RM 248) for an expected 0.6 in January; gold leaf, a box for RM 473, for an expected 0.05; a box of 12 gold-dust brushes for an expected 0.05.
   - "Kuih Bangkit Set – made in the shop" is listed under Alat Bakeri as 10 packs with no cost. A bundle should be broken down into its mould and tapioca.
   - Pack rounding alone costs RM 16.7k.
   - Fix: a minimum-probability or out-of-season rule before rounding up to a pack, and breaking bundles into their parts.

### Nits

- The stored `why` text holds the zero-stock pack count ("40 x carton … over 5 orders") while the live plan says 38. That goes against ADR-0013's "what to buy is not stored". Remove the pack clause from the stored reason.
- The "app's method" baseline is a 56-day mean without the app's own festival uplifts (`festive_days`, `upliftOn`), so "24–26% better than the app" overstates the gain in festival months. Rename the baseline or add the uplift.
- `10_nnls_weights.png` is a stale least-squares result (last month 0.50, same month last year 0.83) that contradicts README §6. Delete it.
- `03_weekday.png` counts receipts, so trade is invisible. "批发集中在周一到周五" cannot be read from it; plot units.
- Some design choices looked at the test period or the generator's answers (least squares rejected because of its test-period overestimate; the window rule and the trade-order line threshold, 16 = the generator's `tradeLines.min`, tuned while looking at the manifest; window lengths measured on all the data). So the test WAPE is slightly optimistic. Say so, or hold out properly.
- The kdense `leakage_audit.json` status is "potential_leakage_detected" (163 SKUs across splits, which is expected for a global time-series model), but it is reported as clean. Explain it.
- "SELLING_WEEKS 与测量一致" is circular: the generator plants the windows from the same assumption.
- `FESTIVALS` in `pipeline.py` duplicates the app's `festival-dates`. Read it from the export.
- UCI products are chosen by sales through 2011-11, which includes the test months (survivorship).
- GLOSSARY says trade orders have 16–25 lines, but the code also counts 12–15-line receipts.
- `first_order_by` ignores Supplier order days ("order by Thursday").
- "Newest" means `max(run_id)`, not the latest `as_of`. A bad run can only be retired with SQL.
- The validation period is written as 2025-10..2026-02, but the 1-month-ahead targets start in 2025-09.
- The report is Chinese only, but submission material must be English or Malay (track card 9.3).
- The Python pipeline has no tests. The leakage property, newest cost per item, and CSV parsing should all be tests.

### Verified strengths

- The pipeline runs end to end and is fully reproducible.
- No look-ahead in features (perturbation test).
- Rolling-origin backtest with refits at every origin.
- The gain over the app is real on unseen data. In the future check, January 2027 WAPE is 0.213 against the app's 0.310, and December 2026 is 0.239 against 0.268.
- The measured festival windows equal the planted ones, and the lift Spearman is 0.78.
- An honest UCI section, including the January loss.
- Good database design: only the forecast is stored; range checks on every number; Owner-only grants, which pass the Staff tests; a bad line saves nothing.
- The README reframes the question, compares 3 options and argues against itself.

### Scoring reasons

- **Working product 28/40.** Runs and reproduces, checks pass. Deductions: wrong opening stock −4, database cost bug −3, blank fields load as 0 −2, January under-forecast against the claims −2, stock-out false positives −1.
- **Real-world usefulness 17/30.** Answers the Owner's real question (how much, from whom, first order by when). No real shop or user data −6, the database plan covers 23 of 163 products and is not in the app −4, absurd lines and the bundle −2, A/B coverage under target −1.
- **Creativity 15/20.** Measured windows, empirical-Bayes lifts, LP-fitted WAPE weights, retail/trade split, de-festivalised levels, storing the forecast not the quantities. But the central "trade is festival-blind" insight is wrong −2; standard methods, the wholesale pre-order lever only suggested −3.
- **Demo 6/10.** Clear figures and a good rehearsal chart. No screen −2, stale or misleading figures −1, Chinese only −1.

### What a first-place entry would have that this does not (by impact)

1. **Important.** The Owner sees the January plan in the app, with per-Supplier draft orders in the existing purchasing flow. Design first in `pic/`.
2. **Important.** Correct opening stock: on hand − remaining December demand + open purchase orders.
3. **Important.** A calibrated January: a pooled trade festival factor plus growth, checked with the generator-future test, with bias per month published.
4. **Important.** One real POS export from the Real User run through export → pipeline → load, with before/after numbers.
5. **Important.** A complete database demo (163 items with Supplier, pack and cost) and the cost bug fixed.
6. **Important.** Plan sanity rules: no out-of-season cartons, bundles broken into their parts.
7. **Important.** Machine-checked gates: a strict CSV parser; a Python test for no look-ahead; a test for the newest cost per item; a test for the projected opening stock.
8. **Nit.** An English one-page summary and one demo chart.

Reviewer's evidence (scratchpad, not in the repo): full rerun, plan on a database copy, bad-input files, `future_check.py` and `future_actuals.csv` (generator run forward to 2027-01-31; a single realisation, evidence not proof), `leak_test.py`.

---

## Round 2: not passed, 78/100 (model estimate)

Screenshots: `pic/reviews/2026-12-07-demand-forecast-r2/`. The user then set this task to two review rounds, focused on finding and fixing errors; the fixes after this round are listed under "After round 2".

| Criterion | Score | Pass line (>80%) |
|---|---|---|
| Working product | 34/40 | 32 ✔ |
| Real-world usefulness | 21/30 | 24 ✘ |
| Creativity | 16/20 | >16 ✘ (on the line) |
| Demo | 7/10 | 8 ✘ |

### What the reviewer ran
- `npm run check` exit 0 (1,594 tests); `npm run simulate` exit 0; `pytest` 6 passed.
- Full pipeline rerun (20 min): bit-for-bit identical to the committed outputs.
- Database copy: `plan 2027-01 --today 2026-12-07` byte-identical to `out-db/buy_plan_db_2027-01.csv`; every README §9 number recomputed and matching.
- Open purchase orders (drafts set to confirmed): opening stock rises correctly; units consistent.
- Bad files to `load`: blank, `nan`, `-5`, `1e400`, `"1,234.5"`, month `2027-13`, service level 95, `as_of` `07/12/2026` all rejected. A duplicate line and p50 = 99999999999999 give raw pg stack traces. All-unknown product names save an empty run and exit 0. An `as_of` in the future is accepted and pins every later plan.
- A newer 2-line run makes `plan 2027-01` list 2 products instead of 162, with no warning.
- `plan 2026-12` on 7 Dec uses the full December P50 and calls today's stock "on the 1st".
- A fresh shop (generator seed 7, run to 2027-01-31, cut at 2026-12-04): December 36,501 actual vs 38,150 (+4.5%, WAPE 0.251); January 48,160 vs 44,487 (−7.6%, WAPE 0.191; 56-day mean 0.337 / −25.7%; same month last year 0.261 / −6.3%). Coverage of P50 + monthly buffer A 92.7% B 89.5% C 92.8%; of P50 + safety stock A 71% B 60% C 92%.
- Every README / SUMMARY number checked matches its source; ADR-0013 ("0.95 ×", "140 of 163") and the GLOSSARY ("+9%") are stale.

### Round-1 items
Opening stock, database costs, blank fields, the bundle, the stock-out framing and the round-1 nits are fixed and verified. January under-forecast partly fixed. The in-app screen and the 23-of-163 database setup are not fixed.

### Important
1. The Owner still cannot use it in the product (command line + CSV). Mockup in `pic/` first, then wait for approval.
2. The database demo is mostly unusable: 139 of 162 products have no Supplier and are bought by the unit, though `catalogue.csv` has Supplier, pack and cost for all 163. Extend the sample setup.
3. Festive months are still under-forecast systematically: all 6 festive target months negative in the backtest (mean −11.3%, trade −13.5%), ordinary months ~0%. The bias is learnable, so "no method can foresee these months" does not hold. The −4.0% January check was used as feedback for the round-2 changes, so it is no longer held out; a fresh seed gives −7.6%. Fix: festive calibration per channel or a separate LP weight on the uplift; multi-seed held-out evaluation.
4. A newer partial run silently hides the rest of the plan (buyPlan picks one newest run; salesBefore picks newest per product). Also a load with mostly unknown names saves 0–2 lines and exits 0. Fix: newest line per product; fail loads with many unknown names; never commit an empty run; tests.
5. The plan's quantities are not validated as an ordering policy; README's "A 97% / B 92% / C 94%" is P50 + monthly buffer, while the plan buys P50 + safety stock (A 82%, B 74%, C 89% of whole-month demand on the committed shop; A 71%, B 60% on the fresh shop). Fix: day-by-day policy simulation; quote the plan's own coverage.
6. No real shop's data through the loop (needs the user).

### Nits
- Planning a started month overbuys the elapsed days.
- Run hygiene: future `as_of` accepted; no way to retire a run; duplicate line or overflow shows a raw pg trace; `assert` for unknown products in `pipeline.py`.
- The safety-stock floor (`sqrt(p50+1)`) buys dead and out-of-season items (mooncake moulds, murukku press, log cake tin, gold leaf).
- The December gap is hidden: the 23 set-up items need 9,693 units before 1 Jan against 1,134 on hand.
- `06_stockout_example.png` shows a false positive and its title is cut off.
- Stale ADR-0013 and GLOSSARY numbers.
- About 75 MB of outputs incl. `backtest_cache.pkl` ×3; `.pytest_cache` not git-ignored.
- Pack rounding + safety stock are RM 143k of the RM 570k zero-stock plan; worth one line for cash planning.

### Verified strengths
Reproducible bit-for-bit; every README number matches; opening stock and confirmed POs correct on a database copy; strict, Owner-only load storing only the forecast; generalises on a fresh shop (January WAPE 0.191 vs 0.337 for the 56-day mean); honest self-critique; English summary; Python tests.

### Scoring reasons
- Working product 34/40: partial run hides products −2, festive under-forecast −2, run hygiene −1, started month and dead items −1.
- Real-world usefulness 21/30: no real data −4, not in the app and 23 of 162 set up −3, policy not validated and December gap hidden −2.
- Creativity 16/20: standard techniques, pre-order lever only suggested −3; festive bias left unmodelled −1.
- Demo 7/10: no screen −2; stock-out figure −1.

Reviewer's evidence (scratchpad, not in the repo): full rerun, fresh seed-7 shop and its outputs, `seed_check.py`, database edge-case copies, plan outputs.

## After round 2: fixes (no round 3, by the user's two-round rule)

Fixed, each with a test or a rerun as evidence:

| Round-2 finding | Fix | Evidence |
|---|---|---|
| 4. A newer partial run hides the rest of the plan | `buyPlan` takes the newest line **per product** (`as_of` desc, then run id desc) | test "a partial newer run does not hide other products" |
| 4. All-unknown or mostly-unknown load saves an empty run, exit 0 | `saveForecastRun` refuses zero known products, and more than 5% unknown unless `--allow-unknown`; `pipeline.py` raises `ValueError` (no `assert`) | tests "unknown and empty runs" |
| Nit: future `as_of` accepted | refused | test |
| Nit: duplicate line / overflow show raw pg traces | checked before insert (duplicate product+month, `MAX_UNITS`); the script prints one line per error | tests |
| Nit: no way to retire a run | `retireForecastRun` / `npm run forecast -- retire RUN_ID` | test "retire" |
| Nit: planning a started month overbuys | `buyPlan` refuses a month whose first day is before the first unsold day, pointing to the daily Buy list | test; `plan 2026-12` on the copy refused |
| Nit: December gap hidden | `shortBefore` per line; `plan` prints "Before 2027-01-01: 19 items sell 8940.6 units more than is on hand and ordered" first; opening clamps at 0 | test (opening 0, short 220); `out-db/buy_plan_db_2027-01.txt` |
| Nit: safety stock for dead items | no safety stock when P50 < 0.5 | Python test "small need" and the plan |
| 3. Festive months under-forecast | partly: a seventh candidate `festival_extra` (weights retail 0.05, trade 0.11); festive-month residual quantiles size the buffer | festive bias at h=2: validation −15.2% (4 months), test −3.0% (2 months), ordinary −1.0%; stated in README §2 and §10 as only partly fixed |
| 3. The January check was no longer held out | two new held-out shops (seeds 11, 23), scored once after the model was final; the committed shop is marked "consulted" | `heldout_check.py`; average WAPE 0.289 vs 0.338 for the 56-day mean; seed 23 December +38% is a loss, reported |
| 5. The plan's own coverage not quoted | README gives coverage for both P50 + monthly buffer and P50 + safety stock (committed shop A/B/C 85/71/88%) | README §1 coverage table |
| Nit: stock-out figure shows a false positive | the figure plots a planted run when the manifest exists; title fits | `out/figures/06_stockout_example.png` |
| Nit: stale ADR-0013, GLOSSARY | updated (+22% trade, festival-month safety stock, 140 of 163) | files |
| Nit: `.pytest_cache`, caches not ignored | `.gitignore` covers `.pytest_cache/`, `backtest_cache.pkl`, `features.csv`, `daily_clean.csv` | `.gitignore` |
| Nit: pack rounding + safety stock in cash terms | README §1: RM 143k of RM 576k | README §1 |
| Bundle came back from an older run once lines were per product | the pipeline writes zero lines for bundles ("made in the shop from ... : bought as its parts") | database run 5: 326 lines, bundle p50 0, not bought |

Final numbers (database copy, run 5, `plan 2027-01 --today 2026-12-07`): 904 packs, RM 193,572 for the 21 priced of 23 set-up products; 862 packs under the version-1 method. Test WAPE 0.244 / 0.238 (h1 / h2) against 0.320 / 0.325 for the 56-day mean.

Not fixed, and why:
- 1. No Owner screen: app rule is mockups in `pic/` first and the user's approval.
- 2. Only 23 of 163 products set up in the sample database: changing the sample shop's setup is a scope decision for the user.
- 5. No day-by-day policy simulation: coverage is quoted for whole months only; listed in README §10.
- 6. No real shop data: needs the user's POS export.
- Festive months: still low on the validation festival months (−15%); only partly fixed.
- Writing into the dev database `.data/shop-sample`: `npm run dev` holds it; not stopped because it was not started by this session.

## Round 3 (the parts added after "finish the rest"): not passed, 71/100 (model estimate)

Scope: the Owner screen `/owner/buy/month`, `npm run sample-shop -- setup-rest`, the day-by-day policy simulation (`policy_sim.py`), README §8–§11 and `SUMMARY.en.md`. A fresh read-only review subagent. Screenshots: `pic/reviews/2026-12-07-demand-forecast-r3/`.

| Criterion | Score |
|---|---|
| Working product | 29/40 |
| Real-world usefulness | 20/30 |
| Creativity | 15/20 |
| Demo | 7/10 |

What the reviewer checked:
- **The page against the plan files**: every number on the page matched `npm run forecast -- plan` (run 5 + setup-rest).
- **Run 6 against the repository**: a copy of run 6 was byte-identical to the repository's `out-db/buy_plan_db_2027-01.csv`, and the README §9 numbers recomputed.
- **`setup-rest`**: idempotent; refuses a database without the sample shop; refuses one mixed with a real product.
- **Layout**: no horizontal overflow at 390 px.
- **Tests**: pytest 10 passed; the targeted app tests passed. Failures elsewhere in `npm run check` (boundary lint in `api/shop/order/route.ts`, raw hex in `pos.css`, untranslated strings in the auto-sending / trust screens, timeouts) are in files another session is editing.

Errors found, and what was done:

| # | Finding | Fix | Evidence |
|---|---|---|---|
| E1 important | With the sales imports stopped, a started month (clock 10 Jan, sales to 4 Dec) got a full-month plan | `buyPlan` refuses a month when today is past its 1st as well as when the sales are; the page also says when imports are more than 3 days old | test "a started month is refused by the calendar too"; screen test "the sales imports stopped" |
| E2 important | Past the order-by day the page silently said "order by today", no word that it arrives late | `orderBy` keeps the real day; `late` + `arrives` (today + lead days) shown in red; sorted by the real day | screen test "past the day the first order should go" |
| E3 important | The page listed the whole month's packs under "order by", e.g. 752 cartons of dairy at once, though the rule (and the simulation) fills to the order-up-to level each cycle | each line and Supplier show the first order (order-up-to − stock on the 1st, in packs) and the month's total; the hero says "the whole month" | screen test (tin: 2 cartons first, 3 in the month); `pic/demand-forecast/monthly-plan-zh-first-order.png` (cream cheese 9 first, 35 in the month) |
| E4 important | Safety stock is frozen at the Supplier settings of the export; run 5 on the page mixed "3+7" and "10+30" under one Supplier | data: run 6 re-exported after setup-rest. Mechanism: the screen reads the cover the forecast used back from its own numbers (order-up-to − safety stock) × days ÷ p50, compares it with the Supplier's lead + cycle now, and flags the items ("run the forecast again") | screen test "a Supplier's delivery days changed after the forecast" |
| E5 important | README cited screenshots that did not exist | `pic/demand-forecast/` holds 5 screenshots of the run-6 page | files |
| E6 nit | SUMMARY still had run-5 gap and old test counts | updated (96 items / 27,801; run 6 RM 527k; 27 + 6 app tests, 11 Python) | file |
| E7 nit | A past month said "no forecast yet" | "This month is over." | screen test |
| E8 nit | "missed by 24% per item" misdescribes WAPE | "total error was 24% of sales" | page |
| E9 nit | `policy_sim.py`: lead 0 orders never arrived; NaN pack crashed | same-day delivery goes on the shelf; NaN pack is by the unit | new Python test; published results unaffected (no Supplier has lead 0) |
| E10 nit | setup-rest: rerun message overstated; a mistyped `--data-dir` created a database; price list split on commas | message says "written or refreshed"; missing folder refused first; parsed with the setup sheet parser (quotes) | rerun on a scratch copy: "0 new products … price-list cost for 0"; missing folder refused |
| E11 nit | "0/1 days to arrive"; units of kg and pieces added together; reasons in English | "Same-day / Next-day delivery"; the rest stated in README §10 | page |

Not fixed, and why:
- **No draft orders from the plan**: ordering stays in What to buy. Building drafts means changing the purchasing package's order flow, which another session is editing now.
- **The opening count of the 139 extra products is assumed** (2 packs each): a real shop counts its shelves.
- **The reasons stay in English**: they are written by the Python pipeline.
- **Pages and units**: the totals add packs, tubs and bags, and kg with pieces, as one count.
- **No design mockup in `pic/` before the page**: the user asked to finish without waiting ("直接把还没做的部分做完掉，没时间了"). The screenshots of the built page are in `pic/demand-forecast/` for the user to judge.
- **No round 4**, by the user's two-round rule and the time limit.
