# PROTOTYPE: hands-on test of the ILMU vision models (throwaway code, not part of the competition repo)

**The question to answer**: when phone photos of a bakery's ingredients are taken, are the ILMU vision models accurate enough, fast enough and cheap enough to be the core of the product? The measured results decide Q10, "which CV features the bakery gets", and which model is the main one.

## What is tested

| task | Photos go in | What the model must answer | What to put in `expected` in labels.csv |
|---|---|---|---|
| `condition` | `photos/condition/` | Ingredient condition: eggs (cracked/dirty), fruit (mouldy/rotten), packaging (torn/wet) | `fresh` / `questionable` / `spoiled` |
| `expiry` | `photos/expiry/` | The expiry date on the label | `2026-12-15`; `null` if it cannot be read |
| `invoice` | `photos/invoice/` | Supplier documents: items, quantities, unit prices, total | The total, for example `86.50` |
| `shelf` | `photos/shelf/` | How many breads are left in the display case at closing | The total count, for example `23` |
| `scale` | `photos/scale/` | The reading on the scale's display | The reading, for example `2.35` |

Models: `ilmu-mini-v3.3` (cheap), `ilmu-v3.1` (flagship, reasons first), `ilmu-vision-v1.3` (good at OCR, no JSON mode).

## How to run

1. Copy `.env.example` to `.env` and fill in `ILMU_API_KEY` (apply for one at https://console.ilmu.ai). Do not commit `.env` anywhere.
2. Put the photos in the matching folders. Put at least 5 photos in each task, with both good and bad samples: one or two cracked eggs in a tray, a strawberry with a mould spot, a scale face with glare, and so on.
3. Fill in the correct answers in `labels.csv` (optional; accuracy can only be computed when they are filled in).
4. First run `python eval.py --dry-run` to check that the photos and labels are in the right place, then run `python eval.py`.

The results are in `results/run-<time>.md` (summary table) and `.jsonl` (the raw reply for each photo).

## How to read the results

- **schema ok** low: the model does not keep to the JSON format; the real product needs retries or a different model.
- **correct** low: the AI cannot be left to judge this task on its own; it can only be a "hint" that a person then confirms. If it is too low, drop it from the MVP.
- **latency** above about 8 seconds: Staff cannot wait that long while receiving; switch to photographing first and judging slowly in the background.
- The most important thing to judge is **whether spoiled is judged as fresh** (spoiled goods missed). That is far more serious than "good goods judged as questionable", which only adds one manual confirmation.
