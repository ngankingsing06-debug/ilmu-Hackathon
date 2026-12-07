# Review: Reports sales trend built into the app (2026-12-07)

The deliverable is the approved design `result/prototypes/reports-trend/`, built into the app:
- `app/src/ui/owner/sales-trend-model.ts` (+ test)
- `app/src/ui/owner/report-trend.tsx`
- `app/src/app/owner/workspace/report-trend.css`
- the `trend` part of `app/src/packages/screens/lib/workspace.ts` (+ `tests/report-trend.test.ts`)
- `app/src/ui/locale-trend.ts`

Reviews: at most 2 rounds, aimed at finding errors (user, 2026-12-07). Each round is a fresh read-only subagent. Screenshots are in `pic/reviews/2026-12-07-reports-trend-app-r<N>/`.

## Round 1: 81/100, not passed (4 important)

Scores (model estimate):

| Criterion | Score |
|---|---|
| Working product | 33/40 |
| Real-world usefulness | 24/30 |
| Creativity | 16/20 |
| Demo | 8/10 |

**Checked against the CSV by the reviewer, all correct:**
- the 28-day figures:
  - revenue 327,549.89;
  - 1,258 receipts;
  - 27,757 packs;
  - all customers −9.5%, shop customers −14.7%, trade orders −8.5%;
  - trade orders RM 25,926 less (75% of the drop), shop customers RM 8,492 less (25%);
  - 54 trade orders, 28 of them unmarked;
- the high day, 19 Nov, and the low day, 18 Nov, with their reasons;
- the biggest category drop, Butter and fats;
- the 4 Dec readout;
- the forecast, 93,178 (64,266–122,089), split shop 15,112 / trade 78,066, recomputed by the stated method;
- 7 days, 56 days, last month, custom ranges, one product, and the Decorating and Bundles categories.

**Important:**
1. "POS imported to …" is wrong when the range ends before today. Last month shows "30 Nov", but the import runs to 4 Dec. The cause is that the trend window stopped at the range's end.
2. Dates have no year. A 366-day range reads "7 Dec – 7 Dec", and January 2024 reads "1 Jan – 31 Jan".
3. Design states from board 02 are missing:
   - the "Import POS sales" button when nothing is imported;
   - the category title with "Clear ✕";
   - the note for 1 day ("the line needs 2 days…");
   - the "← → each day · Export CSV" footer.
4. With no import in the range, the customer buttons and the tiles say "no earlier data", while the summary says "No POS import in this range yet".

**Nits:**
5. The axis top wastes height: a peak of 39.9k gets an axis to 80k.
6. When there is no forecast, the 4th tile is an empty grey block.
7. Plurals: "1 days", "1 matched days", "1 receipts", "1 were".
8. "Sept" is still shown.
9. The 2nd category card is always gold, so it looks selected.
10. In short ranges the forecast takes half the plot.
11. The Receipts and Packs readouts have no unit.
12. Hovering the forecast shows "No POS import" instead of the forecast day.
13. The legend still shows on an empty chart.
14. Items that sell almost nothing still get a forecast, "Plan restock" and "trade orders RM 0".
15. The empty category state does not point to the stock.
16. Shop-closed days inside an import are drawn as "No POS import".
17. Chinese wording:
    - 收据数 / 小票 and 销售包装单位 / 包 are used for the same things;
    - there are stray spaces in 「。 跌最多」 and 「最高： 6」.
18. The segment buttons have a shadow, which DESIGN.md says not to use.
19. The readout has `role=status`, so a screen reader reads it on every mouse move.
20. The test's CSV oracle does not cancel voids. The results match with today's data.

**Tests:**
- The deliverable's tests passed: 25 files, 242 tests.
- `npm run simulate` exited 0.
- `npm run check` stopped at typecheck. The cause was `scripts/forecast.ts`, another session's unfinished file. With that file left out, tsc and depcruise were clean.
- The other failures are in other sessions' POS-connect files (`pos.css` hex colours), plus 30-second timeouts under load.

Screenshots: `pic/reviews/2026-12-07-reports-trend-app-r1/` (8).

### Fixed after round 1

**Important:**
1. "POS imported to" now shows the last import even when the range ends earlier. The trend data returns `importedTo` across all imports, and the caption appears only when the import ends before the range. Covered by a test: last-month → `importedTo` 2026-12-04.
2. Dates show the year when the range is not in this year. A 1-day range shows one date.
3. The design states from board 02 are built:
   - "Import POS sales ›" in the empty state;
   - the category title "Sales trend: X" with "Clear ✕";
   - the 1–2 day note;
   - the footer with the ← → hint and "Export CSV", hidden when nothing is imported.
4. With no import, the tiles and customer buttons say "not imported", matching the summary.

**Nits:**
- 5: `niceTop` uses finer steps (32k, not 40k), with a test.
- 6: with no forecast, 3 tiles.
- 7: plurals and singular wording.
- 8: "Sep".
- 9: no gold card.
- 10: the forecast takes at most 30% of the plot.
- 11: units in the readout.
- 12: the forecast readout.
- 13: no legend on an empty chart.
- 14: sparse series get a flat forecast with no "Plan restock" and no RM 0 trade split.
- 15: "Check its stock in the Catalog ›".
- 16: closed days are their own state.
- 17: Chinese terms and spacing.
- 18: no shadow.
- 19: no `role=status`.

**Found on my own walk:**
- Large revenue amounts no longer wrap on 366 days.
- The forecast leader drops onto a forecast day.

**Left:** nit 20, voids in the test oracle. Today's data has no voids that change the totals, so the test still checks the real numbers.

## Round 2 (final): 85/100, 1 important

Scores (model estimate):

| Criterion | Score |
|---|---|
| Working product | 36/40 |
| Real-world usefulness | 25/30 |
| Creativity | 16/20 |
| Demo | 8/10 |

**Checked by the reviewer:**
- 9 ranges, recomputed with Python from the 3 receipt CSVs of `data/sample-shop`, all match the page:
  - 28 days, 7, 56, last month, 366, 1 day, this month, the February closed days, 2024;
  - checked figures: revenue, receipts, packs, the shop/trade split and each one's share, unmarked trade orders, high and low days with their reasons, the category that moved most, the forecast, the usual weekday and the 7-day average.
- No console or page errors.
- Odd query parameters fall back to 28 days with a note: `days=abc`, an unknown range, 30 Feb, a start after the end, 367 days, a future date, and a scope with `<script>`.
- All 4 important items from round 1 are fixed.

**Important:**
1. A product that sold nothing in either period said "Revenue is **new**".

**Nits:**
2. Chinese 「Shop」 showed as 「商店」: the customer shop's strings overrode the trend's 「门市」.
3. "RM 0 more, 100% of the rise" and "▲ +0.0%" for tiny changes.
4. On phones, a 1-day range was asked to be "read loosely".
5. Compare kept a picked forecast day.
6. Table gap rows had a fixed `colSpan` of 6, which widened the table at 320 px.
7. Four wordings for "not imported".
8. The low day's reason did not explain why it was low.
9. Short ranges across a month had no month on the ticks; the zh ticks read 「周五 4」.
10. At 366 days the forecast was a sliver at the edge.
11. The all-zero state showed the readout and the ← → hint.
12. For 1 day, the legend showed a line and the sparks were empty.
13. Amounts wrapped as "RM / 78.1k" and 「销售包装单 / 位」.
14. A refund of a trade order would count as the shop's. No such refund exists in the data.
15. The receipts forecast split "361 + 15" did not add up to 375 (rounding).

**Tests (reviewer):**
- The deliverable's tests passed: 17/17 and 1/1.
- Lint passed.
- `simulate` exited 0.
- `check` stopped at typecheck on `scripts/forecast.ts`, which is not part of this deliverable.
- `tokens.test` failed on `pos.css` hex colours, which is not part of this deliverable.
- 11 tests timed out under load and pass when run on their own.

**Not verified by the reviewer:**
- the restock link targets;
- the Malay interface;
- screen readers.

### Fixed after round 2

**Important:**
1. "No sales in this range or the previous N days." (1 day: "No sales on this day or the day before."). Unit test added.

**Nits:**
- 2: the trend uses its own key, "In shop" (门市). A test checks that every trend string shows its own zh and ms translation. A mutation (adding "Shop" back) makes it fail.
- 3: under RM 1 the sen show. A change under 0.05% reads "unchanged" or "no change".
- 4: no "read loosely" for 1 day on phones, with a test.
- 5: Compare clears the picked day.
- 6: `colSpan` counts the real columns.
- 7: "Not imported" everywhere; "Not imported yet" stays for the run up to today.
- 8: the low day says "a usual Fri makes RM 12.7k; …".
- 9: the 1st of a month carries the month ("Thu 1 Jan"); zh reads 「4日周五」.
- 10: over 90 days the forecast is not drawn; the tile keeps the total.
- 11: hint and readout only with a chart of days.
- 12: dot legend and dot spark for 1 day.
- 13: RM uses a no-break space, and the segment buttons do not wrap.
- 14: a refund line takes the trade mark of the receipt it refunds (`refund_of_receipt_id`). A test inserts a refund of a marked trade order and checks that it lowers trade revenue.

**Left:**
- 15, rounding of the split: each part is rounded on its own.
- From round 1, nit 20: the test oracle does not cancel voids.
- Out of scope: the forecast has no festival factor. The reviewer backtested Christmas 2025: −37%, outside the likely range. ADR-0013's festival lift is in the forecast module, not in this chart.

**After the fixes:**
- Port 3000 was restarted and the fixes were re-shot (scratchpad `trend-r2fix/`).
- These tests pass: model tests 20/20, UI 246 together with the trend data test, workspace and retail on their own, and the 4 timed-out suites on their own.
- tsc is clean except for `scripts/forecast.ts`. Lint is clean.

Screenshots: `pic/reviews/2026-12-07-reports-trend-app-r2/` (8).

## Festival factor (user, 2026-12-07: "接上节日系数")

**Back-test before building** (scratchpad `festival_backtest*.py`, the sample shop's 2024–2026 CSVs, every 7-day forecast with all days imported):

| Forecast method | Festival weeks, MAPE |
|---|---|
| Today's same-weekday 8-week mean | 18.0% |
| × last year's window uplift (festival-stock's rule) | 22.9% |
| Base with festival weeks left out × uplift | 23.3% |
| Uplift by position in the window | 27–28% |
| Last year's same day, aligned on day 1, × trend | 21.9% |
| Half that and half today's mean | 18.9% |

Only Christmas improved, for example 22.5% → 13.6%. CNY, Hari Raya, Mid-Autumn and Deepavali got worse.

**Decision: told, not added.** The forecast numbers stay. When the next 7 days fall in a festival's selling weeks, the forecast section says:
- which festival, and that its selling weeks run until a given date;
- how last year's same weeks ran against the 12 normal weeks before them, using `festivalLift`: each weekday weighted the same, as festival-stock does, with other festivals' weeks left out;
- that adding it made most festival weeks less accurate.

If last year is not imported, it says so.

**Checks:**
- On port 3000: "Christmas selling weeks run until Thu 24 Dec. Last year the same weeks ran 40.8% above…". This matches the back-test's independent 1.41.
- Tests: `festivalLift` (1.5, and unknown with too few days), and the workspace's Christmas window and normal weeks with Deepavali 2025 left out.

**Not run:** a review round for this change. The user asked to finish fast.
