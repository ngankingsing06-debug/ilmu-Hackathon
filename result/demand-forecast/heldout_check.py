"""Grade a forecast against months the model never saw: a generated shop run past the cut-off date.

    python result/demand-forecast/heldout_check.py OUT FUTURE.csv CATALOGUE.csv

OUT is the pipeline's --out folder for the shop cut at 2026-12-04; FUTURE.csv holds that shop's receipts after the
cut (same columns as receipts/*.csv). Prints, per month: actual vs P50, WAPE and bias, the same for the 56-day-mean
level (what the app's daily list starts from, without its festival uplift), and for January the share of items whose
whole-month sales stayed within P50 + monthly buffer (the service level the buffer is sized for) and within
P50 + safety stock (what the plan buys before the next orders), by ABC class.
The held-out shops were made with the sample-shop generator, period extended to 2027-01-31, seeds 11 and 23; they
were scored once, after the model was final.
"""
import json
import sys

import numpy as np
import pandas as pd


def main(out: str, future: str, catalogue: str) -> None:
    f = pd.read_csv(f"{out}/forecast_2026-12_2027-01.csv")
    r = pd.read_csv(future, dtype={"customer_type": str, "refund_of": str})
    sku = dict(zip(pd.read_csv(catalogue)["product"], pd.read_csv(catalogue).sku_code))
    r["target"], r["sku"] = r.sold_at.str[:7], r["product"].map(sku)
    actual = r.groupby(["sku", "target"]).quantity.sum().rename("actual").reset_index()
    m = f.merge(actual, on=["sku", "target"], how="left").fillna({"actual": 0.0})
    feats = pd.read_csv(f"{out}/features.csv", usecols=["sku", "origin", "target", "h", "rate_last56", "open_days_t"])
    last = json.load(open(f"{out}/run_log.json", encoding="utf-8"))["last_full_month"]
    base = feats[feats.origin == last].assign(m56=lambda x: x.rate_last56 * x.open_days_t).groupby(["sku", "target"]).m56.sum()
    m["m56"] = m.set_index(["sku", "target"]).index.map(base)
    for t, g in m.groupby("target"):
        y = g.actual.sum()
        print(f"{t}: actual {y:,.0f}, P50 {g.p50.sum():,.0f}, WAPE {np.abs(g.actual - g.p50).sum() / y:.3f}, "
              f"bias {(g.p50.sum() - y) / y:+.1%} | 56-day mean WAPE {np.abs(g.actual - g.m56).sum() / y:.3f}, "
              f"bias {(g.m56.sum() - y) / y:+.1%}")
    j = m[m.target == "2027-01"]
    for label, cap in (("P50 + monthly buffer", j.p50 + j.buffer_month), ("P50 + safety stock", j.p50 + j.safety_stock)):
        ok = j.actual <= cap + 1e-9
        print(f"  January within {label}: {ok.groupby(j.abc).mean().round(3).to_dict()}; "
              f"{int((~ok).sum())} items short by {(j.actual - cap).clip(lower=0).sum():,.0f} units")


if __name__ == "__main__":
    main(*sys.argv[1:4])
