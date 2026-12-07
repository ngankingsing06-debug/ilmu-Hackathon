# PROTOTYPE: live ILMU re-run after the SST rule change, 2026-12-07

**The question**: SST is now confirmed once per Supplier (migration `0040_supplier_sst.sql`; `negotiation-loop/lib/loop.ts`: a reply that says SST in or out sets `suppliers.sst_basis`, and the Owner's "order anyway" on a line held only for SST sets it to `confirmed`). On the same 45 replies as the 2026-12-06 run, is the reader still safe (every price correct or held), and how many replies does the SST rule still hold?

**Short answer**: still safe: **0 wrong prices that were not held**, precision 1.000. Recall rose from 0.837 to **0.860** (38 → 39 correct), and arrival days went from 8 of 10 to **10 of 10**. Per reply, the SST hold is the same as before (31 of 45 held at the first reply, because only 1 reply in the set says SST). The difference is what follows: once a Supplier's SST basis is known, that Supplier's later replies are not held for SST. The 22 chat replies held for SST come from 5 Suppliers, so about **5 holds instead of 22** across a shop's weeks **[est]**: one per Supplier.

| | |
|---|---|
| Model | `ilmu-mini-v3.3` (the default) |
| Calls | 45 (no timeout, no HTTP error); tokens 48,650 |
| Latency | median 0.68 s, p90 0.86 s, max 1.13 s |
| Script | `npx tsx scripts/quote-eval.ts --model ilmu-mini-v3.3 --data ../data/sample-shop --out <scratch>` |
| Data | `data/sample-shop` (the PriceCatcher-calibrated sample shop) |
| Raw results | [`2026-12-07-ilmu-live-sst-ilmu-mini-v3.3.json`](./2026-12-07-ilmu-live-sst-ilmu-mini-v3.3.json): every message, raw answer, reading and decision, with and without the SST rule. No key in it (checked). Its internal `date` field says 2026-12-06: the script's `RUN_DATE` is fixed so the chats' relative days stay the same; `ranAt` is the real time (2026-12-06 17:52 UTC = 7 Dec 01:52 MYT). |

## Results, side by side

| | 2026-12-06 (v2 final) | 2026-12-07 (this run) |
|---|---|---|
| Correct | 38 | **39** |
| Held for the Owner | 7 | 6 |
| Wrong and not held | **0** | **0** |
| Precision / recall | 1.000 / 0.837 | 1.000 / **0.860** |
| Hand-written replies correct | 3 of 5 | 4 of 5 |
| Arrival days right | 8 of 10 | **10 of 10** |
| Spec holds met (tier, SST, injection) | 8 of 8 | 8 of 8 |
| Code reader alone, recall | 0.651 | 0.651 |
| Read by both readers / ILMU only | – | 28 / 17 |

The gains come from code changed since the 12-06 run (the arrival-day words in `quote-reader/lib/dates.ts` reached the code reader, and the shared-name sizes in `setup/lib/reader.ts`, 7 Dec); this run does not separate the two **[inferred]**.

## The SST rule

| Decision at a Supplier's first reply | Replies |
|---|---|
| Held for SST (would otherwise be: no arrival 19, counter 10, proposed 2) | 31 |
| Held for something else (tier 6, over limit 4, no price 2, pack 1) | 13 |
| Countered with SST stated | 1 |

- Only 1 of the 45 replies says whether SST is in (`v2:chinese-carton-sst-in`, "含SST"); 44 say nothing.
- In the chats the 22 SST holds belong to 5 Suppliers (flour, dairy, chocolate, packaging, tools). With the rule as built, each Supplier's first price is held once; after their reply says SST, or after the Owner orders anyway on that held price, it is not held again **[est: the eval scores each reply as a first reply; it does not replay a Supplier's later replies with the basis set]**.
- So the remembered basis, not this reader, is what lowers the Owner's load.

## What was not done

- One model only (the user approved about 45 calls). `ilmu-v3.1` and `ilmu-glm-5.3` were not re-run.
- The eval does not yet replay a Supplier's later replies with `sst_basis` set; the "about 5 instead of 22" is an estimate from grouping the held replies by Supplier.
