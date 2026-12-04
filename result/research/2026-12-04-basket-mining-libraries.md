# Libraries for product-association mining (2026-12-04)

Question: is there a maintained library or agent skill on GitHub for finding which products customers buy together, worth using instead of extending our own `app/src/packages/insights/lib/bundles.ts`?

Searched with `gh search repos`, 5 queries: "fpgrowth language:typescript", "apriori association rules language:typescript", "association rules language:javascript", "market basket analysis skill claude", "market basket analysis agent skill".

## Results

| Repository | What it is | Verdict |
|---|---|---|
| [ourthizet/node-fpgrowth](https://github.com/ourthizet/node-fpgrowth) (MIT, 20 stars) | FP-Growth frequent-itemset mining in TypeScript (`src/fpgrowth.ts`, `fptree.ts`, `fpnode.ts`, about 21 KB). Event-emitter API, minimum support only | **Not used.** The last code push was 2018-05-14 (the 2025 "updated" date is repository metadata), and 2 issues are open. It returns frequent itemsets only: no confidence, lift, minimum count, holdout or rules. We would still write all of the rule logic ourselves |
| Other matches (Apriori in JS/TS) | Student projects and demo apps, 0–10 stars, most without a licence | Not usable as dependencies |
| Agent skills for basket analysis | None found | — |

Local skills: `skills/data/` (pandas-pro, explore-data, exploratory-data-analysis) profile and clean tables. None mines associations. `explore-data` is useful later, to check whether the shop's real POS export has receipt numbers, line items and member IDs.

## Decision [inference]

Extend `bundles.ts` ourselves. A shop's receipts (thousands a year) are small enough that counting pairs and sets of 3–4 items directly is fast. FP-Growth only pays off on large data. Writing it ourselves avoids an unmaintained dependency and keeps the rules (minimum count, lift, holdout, season windows, size and category level) in one tested module.

Nothing was installed or downloaded. Only README and file listings were read through the GitHub API.
