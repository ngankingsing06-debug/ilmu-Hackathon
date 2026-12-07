# Review: Reports → Sales trend design (2026-12-07)

Deliverable: `pic/reports-trend/01-reports-trend.png`, source `result/prototypes/reports-trend/`. The user asked for the Reports trend chart to look like a "Funding Overview" dashboard screenshot. Reviewers are fresh read-only subagents (CLAUDE.md "Review: the champion standard").

## Round 1: 72/100, not passed

Screenshots: `pic/reviews/2026-12-07-reports-trend-r1/`

| Criterion | Score | 80% line |
|---|---|---|
| Working product | 30/40 | 32 |
| Real-world usefulness | 21/30 | 24 |
| Creativity | 13/20 | 16 |
| Demo | 8/10 | 8 |

**Verified first-hand.** The reviewer recomputed the main chart from the CSV and found every number correct:
- totals for 10 Nov – 7 Dec: RM 327,549.89, 1,259 receipts, 27,757 packs;
- change over matched days: −9.5% / −10.5% / −9.4%;
- highest, lowest, daily average and the 30 Nov hover values.

**Gaps, by impact:**
1. **important**: the category cards' change compares 25 days with 28. Over matched days only it is −15.7% / −4.6% / −8.7% / −14.7%, not −19.9% / −13.8% / −11.9% / −18.0%.
2. **important**: no phone mockup, although the Owner app is phone-first. On a phone, SVG text scales down to about 3–4 px.
3. **important**: the "Lowest" callout covers the 17 Nov axis tick. Labels need a rule that keeps them out of each other's way, including when the highest and lowest are on neighbouring days.
4. **important**: the daily values swing so much that the trend is hard to read. Suggested fix: make a 7-day average the main line and show the days faintly.
5. **important**: no forecast, though the reference has a "Prediction" label and the app has a forecast module. Also no one-line reading of what changed.
6. **important**: only one state is drawn. Missing:
   - compare turned on;
   - Receipts or Packs selected;
   - a category selected;
   - 56 days;
   - no data, and one day of data.
7. **nit**: the category cards act as a second filter. They should set the existing product-scope dropdown instead.
8. **nit**: several labels are 11 px; the minimum is 12 px.
9. **nit**: the sparklines:
   - each uses its own scale;
   - the gap with no data is not shown;
   - all cards use one tint.
10. **nit**:
    - the gradient is heavy (62%);
    - large numbers use tabular figures;
    - the vertical guides should be lighter.
11. **nit**: "Selling packs" adds pieces and kilograms together. This is app-wide and recorded only, not changed in this design.
12. **nit**: "No sell-outs recorded" is not something the app says. Use the app's evidence states instead.

Unverified by the reviewer: that the mockup matches what port 3000 shows (the reviewer was told not to touch ports).

## Round 2: 80/100, not passed (Creativity 15/20, below 16)

Screenshots: `pic/reviews/2026-12-07-reports-trend-r2/`

| Criterion | Score | 80% line |
|---|---|---|
| Working product | 33/40 | 32 |
| Real-world usefulness | 24/30 | 24 |
| Creativity | 15/20 | 16 |
| Demo | 8/10 | 8 |

**Verified first-hand.** The reviewer recomputed every number from the CSVs, independently of data.js:
- the main chart's totals and change;
- the category cards, whose change now uses matched days;
- the receipts, 56-day and one-day states.

Round 1 gaps 1, 2 and 6–8 are fixed.

**Gaps, by impact:**
1. **important**: the leader lines run straight up from the dots, so after the pills are moved apart they end in the wrong pill. Seen on desktop, in states 1 and 4, and on the phone.
2. **important**: the floating readout covers the high dot (state 1) and other dots.
3. **important**: the metric switch differs across the boards (tap a KPI on 01, segmented buttons on 02 and 03).
4. **important**: the forecast:
   - it is drawn flat and below the recent trend, with no explanation;
   - the range label does not match how the range is computed;
   - it uses 4 weeks, but the forecast package uses 8;
   - there is no rule for when it is shown;
   - there is no "today" marker.
5. **important**: phone body text is 13 px; DESIGN.md asks for 14 px or more.
6. **nit**: the empty gold "Estimated lost revenue —" tile.
7. **nit**: the 56-day ticks fall on irregular days.
8. **nit**: the pill wording differs between boards, and some pills have no date.
9. **nit**: the summary line always says "Biggest drop", even when nothing dropped.
10. **nit**: the first category card's default tint looks like it is selected.
11. **nit**: the empty state logs NaN.
12. **nit**: on a 7-day range the forecast takes half the chart.
13. **nit**: an idea: explain peaks with trade orders (`customer_type=trade`).
14. **nit**:
    - big numbers should use tabular figures;
    - the previous-period line is too close in colour to the daily line.

Unverified: tablet widths; what the forecast package would output.

## Round 3: 76/100, not passed

Working product 31/40 · Real-world usefulness 22/30 · Creativity 15/20 · Demo 8/10. Six important issues are left. Screenshots: `pic/reviews/2026-12-07-reports-trend-r3/`.

**Verified first-hand.** The reviewer recomputed these from the receipts CSV, not from data.js, and every one is correct:
- the 28-day totals and the matched-day changes;
- the high and low days, with their reasons;
- the category changes;
- the 56-day state;
- the forecast sum and range;
- the Receipts high and low.

**Gaps, by impact:**
1. **important**: the summary hides the split between trade and walk-in sales. Trade fell 25.4% (RM 47.1k less) and walk-in rose 7.2% (RM 12.7k more), but the summary only says revenue is down 9.5%. Lead with that split, and let the owner switch the chart between All, Walk-in and Trade.
2. **important**: the gold forecast band is the weekly range divided by 7, yet its legend says "Forecast range". 2 of the 7 forecast dots fall outside it. Fix the meaning of the band, and write down how the app will compute the range.
3. **important**: the Receipts forecast cannot come from the forecast package, which only forecasts quantities. Name its source.
4. **important**: there is no design for the 7-day and This-month presets. At 7 days the chart is broken: one x tick, and a 7-day average drawn across only 7 days.
5. **important**: the high and low labels fail on flat data. When every day is 0, the chart labels the same day both Highest and Lowest. When most days are 0, it names an arbitrary one of them Lowest.
6. **important**: on the phone, the chips and segmented buttons are under 48 px tall, and the range chips are cut off. DESIGN.md lines 101 and 170 require both.
7. **nit**: the "Today" text sits on top of low forecast dots, and on the phone it spills out of the chart.
8. **nit**: the main chart has too many vertical lines; the leader from the lowest dot runs the full height of the plot.
9. **nit**: the not-imported hatch spills half a slot past the Today line.
10. **nit**: the "Estimated lost revenue" tile is empty.
11. **nit**: there is no table view of the chart.
12. **nit**: category titles wrap on the phone.
13. **nit**: the Today line is 1.5 px; DESIGN.md line 117 asks for 3 px.
14. **nit**: the readout could compare the day with the usual same weekday.

**Unverified**: whether port 3000 shows the same numbers; what the forecast package would output; tablet layout.

## Round 4: 76/100, not passed

Working product 30/40 · Real-world usefulness 22/30 · Creativity 16/20 · Demo 8/10. Three important issues are left. Screenshots: `pic/reviews/2026-12-07-reports-trend-r4/`.

**Verified first-hand** (recomputed from the receipts CSV):
- the totals and packs;
- the matched-day changes;
- the forecast per day, its sum and its range;
- "usual Mon";
- the category totals;
- 18 and 19 Nov.

There is one count gap: receipts are 1,258 without the one refund receipt, and the board shows 1,259.

**Gaps, by impact:**
1. **important (new)**: the board splits trade and walk-in by the POS flag alone. The app also counts any receipt with more than 15 products as trade (`TRADE_LINES` in `packages/sales/index.ts`), and only 60% of trade orders are flagged in the sample data. By the app's rule:
   - walk-in fell 14.7% (RM 8,492 less);
   - trade fell 8.5% (RM 25,926 less), which is ¾ of the drop.

   So the headline, the readout split, "(1 trade)" on 19 Nov and the Walk-in state are all wrong. Fix: regenerate the data with the app's rule, say how many unmarked trade orders were found, and rename Walk-in to "Shop customers".
2. **important**: tick labels overlap at 14 days on a narrow chart and at 7 days on the phone. Lay labels out by their real width, and add a phone 7-day state.
3. **important**: with no earlier period to compare, the summary says "up 0.0%". It should say there is nothing to compare with yet, and warn when few days match.
4. **nit**: the phone's metric segments are 42 px tall.
5. **nit**: it is unclear whether the customer switch also filters the category cards.
6. **nit**: the readout is undefined for non-revenue metrics, a picked category, or one customer type.
7. **nit**: the forecast is stated both in the chart pill and in the forecast tile.
8. **nit**: tabular-nums on the big numbers (DESIGN.md says yes, dataviz says no).
9. **nit**: the forecast method differs from the plan (企划书 line 160: median × trend factor × festival factor).
10. **nit**: receipts include one refund receipt.

**Unverified**: what port 3000 shows; the tablet layout; what the forecast package itself outputs.

## Round 5: 79/100, not passed. Stopped here: 5 rounds done, total above 75 (CLAUDE.md)

Working product 32/40 · Real-world usefulness 23/30 · Creativity 16/20 · Demo 8/10. Two important issues are left. Screenshots: `pic/reviews/2026-12-07-reports-trend-r5/`.

**Verified first-hand.** The reviewer recomputed the data from the receipts CSV with the app's rules: refunds, voids, and trade = marked or more than 15 products.
- data.js matches the CSV on every day and every category, with 0 mismatches.
- Every number on board 01 is correct, and so are the 7-day, 56-day and last-month states.
- 88 stress combinations of width, range, compare, metric, customer type and category showed no overlap or clipping.
- "Nothing to compare" and "read this loosely" appear when they should.

**Gaps still open, by impact:**
1. **important**: the phone has no forecast tile (range, shop/trade split, "Plan restock"), no Compare, no Chart/Table switch, no unmarked-trade note and no reason row. The 7-day phone has no summary, and its change line is 12 px where 14 px is required.
2. **important**: the forecast range contradicts its own notes.
   - The board computes variance on the shop total, but the notes say the app sums per-product variance. Products on trade orders move together, so that sum gives an over-confident band (reviewer's estimate RM 88k–109k).
   - "Same as the forecast module now" is not true either. The module uses Croston/SBA for sparse weekdays, which gives a flat line, corrects for stock-outs, and gives only a 90% upper level.
   - Fix: define the range on the series the chart shows (as drawn), and draw a flat Croston line for sparse categories.
3. **nit (near important)**: the empty state for a category hides a −100% fall. Bundles sold RM 25.80 in the previous 28 days, so the empty state should say so and point to stock.
4. **nit**: "Nothing to compare" is wrong when the current range has no import but the previous one does.
5. **nit**: some side notes contradict their boards:
   - 56-day ticks are weekly on wide charts, not every 2 weeks;
   - 1 Dec is a Tuesday, not "Mon 1";
   - the label rule is stated wrongly;
   - the phone board's list numbering is out of order.
6. **nit**: "vs October" is really the previous 30 days.
7. **nit**: the hover dot covers the gold high dot.
8. **nit**: the customer switch sits inside the chart card but also filters the category cards. Move it to the top filter row.
9. **nit**: there is no lost-revenue line state, and the summary is not defined for other metrics, categories or customer types.
10. **nit**: in short ranges the forecast takes half or more of the plot, and its leader ends in empty space.
11. **nit**: there is no tablet (768 px) layout.
12. **nit**:
    - the faint daily dots have 1.95:1 contrast;
    - tabular-nums on the big numbers;
    - the segment shadows break the DESIGN.md shadow rule;
    - the month shows as "Sept";
    - the forecast total is repeated.
13. **nit (creativity)**: forecast accuracy look-back, booked trade orders in the forecast, "sells every N days" for sparse categories.

**Unverified**: port 3000; what the forecast module itself outputs; tablet layout.

## Decisions after round 5 (user, 2026-12-07)

- The design is approved. The 2 important issues and the easy nits are fixed while it is built into the app, and the app is reviewed again.
- This session builds it. Only the Reports page changes; the Today page's small chart keeps its look (`app/src/ui/owner/sales-trends.tsx` is not touched).
- Tests sit at two seams: the pure trend model (`app/src/ui/owner/sales-trend-model.test.ts`: summary, high/low and ties, forecast and its 10%–90% range, tick labels) and the Reports data query on the sample shop (`app/src/packages/screens/tests/report-trend.test.ts`, checked against the receipts CSV). Screens are checked by running the app and taking screenshots, not by pixel tests.
- Reviews of the build: at most 2 rounds, aimed at finding errors and fixing them (user, 2026-12-07). Results: `result/reviews/2026-12-07-reports-trend-app.md`.

How the round-5 gaps are handled in the app (`app/src/ui/owner/report-trend.tsx`):
- **important 1** (phone): one component at every width. The phone has the forecast tile with "Plan restock for next week", Compare, the Chart/Table switch, the reason row, the summary (one short line) and 14 px change text.
- **important 2** (forecast range): the forecast is made from the series on screen (metric × products × customers). Each day is the same weekday's mean over the last 8 weeks. A series sold on fewer than 1 day in 4 gets a flat line at the 8-week daily mean. "Likely" is the 10%–90% range of the 7-day total, sum ∓ 1.28 × √Σ variance, and the note under the chart states this. It is no longer described as Σ product forecast × price.
- **nits fixed**:
  - the empty state shows what the previous period sold and its change;
  - "nothing to compare" has 3 cases (no import in the range, no import before it, no matched day);
  - the KPI says "vs previous N days";
  - the day being read gets a ring, not a covering dot;
  - the daily dots use `--gray-500` (4.69:1);
  - month names come from Intl, so "Sep" not "Sept";
  - the chart's forecast pill says "Next 7 days" (the total is only in the tile);
  - a lost-revenue line appears under the summary when there were early sell-outs;
  - there is a tablet breakpoint at 900 px.
- **nit kept**: the customer switch stays at the top of the chart card, not the page's filter row: it only changes the chart, the tiles and the category cards, not the tables below.
