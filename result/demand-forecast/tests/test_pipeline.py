"""Checks of the forecast pipeline that a change could silently break. Run: python -m pytest result/demand-forecast/tests -q"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pipeline as pl  # noqa: E402


def test_newest_cost_per_item_keeps_items_priced_in_older_months():
    costs = pd.DataFrame({"month": ["2026-11", "2025-12", "2026-03", "2026-11"], "sku_code": ["A", "B", "B", "C"],
                          "unit_cost_rm": [1.0, 2.0, 2.5, 3.0], "pack_cost_rm": [12.0, 24.0, 30.0, 36.0]})
    got = pl.newest_costs(costs)
    assert sorted(got.index) == ["A", "B", "C"]
    assert got.loc["B", "unit_cost_rm"] == 2.5          # the newest of B's two prices


def test_small_need_buys_no_pack():
    packs, small = pl.round_to_packs(pd.Series([0.0, 2.0, 3.0, 13.0, 0.4]), pd.Series([12, 12, 12, 12, 1]))
    assert packs.tolist() == [0, 0, 1, 2, 1]
    assert small.tolist() == [False, True, False, False, False]


def test_bundle_made_in_the_shop_moves_to_its_parts():
    cat = pd.DataFrame({"sku_code": ["M1", "M2", "T1", "T2", "B"],
                        "product": ["Kuih bangkit mould 1 pc", "Pineapple tart mould 1 pc", "Tapioca starch 1 kg",
                                    "Tapioca starch 500 g", "Kuih Bangkit Set (mould + tapioca 1 kg) set"],
                        "category": ["Tools", "Tools", "Flour", "Flour", "Bundles"]})
    T = pd.DataFrame({"sku": ["M1", "M2", "T1", "T2", "B"], "target": "2027-01", "p50": [10.0, 5, 100, 50, 4],
                      "weighted": [10.0, 5, 100, 50, 4], "gbm": [10.0, 5, 100, 50, 4], "retail_p50": [10.0, 5, 20, 10, 4]})
    out = pl.explode_bundles(T, cat).set_index("sku")
    assert "B" not in out.index
    assert out.loc["M1", "p50"] == 14 and out.loc["T1", "p50"] == 104      # the right mould and the right tapioca
    assert out.loc["M2", "p50"] == 5 and out.loc["T2", "p50"] == 50


def _shop(months=30, seed=1):
    """A tiny shop: 4 items, daily sales from 2024-01, Poisson around a seasonal level."""
    rng = np.random.default_rng(seed)
    days = pd.date_range("2024-01-01", periods=months * 30, freq="D")
    skus = ["S1", "S2", "S3", "S4"]
    rows = []
    for i, s in enumerate(skus):
        lam = 2 + i + np.sin(np.arange(len(days)) / 58)
        rows.append(pd.DataFrame({"date": days, "sku": s, "retail": rng.poisson(lam).astype(float),
                                  "trade": rng.poisson(lam * 3).astype(float)}))
    d = pd.concat(rows, ignore_index=True)
    d["open"] = True
    d["retail_imp"], d["trade_imp"], d["stockout"] = d.retail, d.trade, False
    d["units"] = d.retail + d.trade
    cat = pd.DataFrame({"sku_code": skus, "product": skus, "category": "Flour", "shelf_life_days": 100, "chilled": "no",
                        "sold_by_weight": "no", "festival_only": np.nan, "supplier": "X", "price_rm": 5.0})
    sup = pd.DataFrame({"supplier": ["X"], "lead_days": [3]})
    return d, cat, sup


def _features(d, cat, sup, last):
    pl.LAST = last
    m = pl.monthly_panel(d)
    price = pd.Series(5.0, index=pd.MultiIndex.from_product([sorted(m.month.unique()), cat.sku_code], names=["date", "sku"]))
    weeks = {"cny": 4, "raya": 3}
    return pd.concat([pl.build_features(d, m, cat, sup, price, weeks, ch) for ch in pl.CHANNELS], ignore_index=True)


def test_features_never_look_past_the_origin():
    d, cat, sup = _shop()
    last = pd.Period("2026-04", "M")
    before = _features(d, cat, sup, last)
    cut = pd.Timestamp("2025-06-30")
    d2 = d.copy()
    later = d2.date > cut
    d2.loc[later, ["retail", "trade", "retail_imp", "trade_imp"]] *= 3      # triple everything after June 2025
    d2["units"] = d2.retail_imp + d2.trade_imp
    after = _features(d2, cat, sup, last)
    keep = before.origin_p <= pd.Period("2025-06", "M")
    cols = [c for c in before.columns if c not in ("y", "target_p", "origin_p")]
    pd.testing.assert_frame_equal(before.loc[keep, cols].reset_index(drop=True), after.loc[keep, cols].reset_index(drop=True))
    assert not before.loc[~keep, "base_roll3"].equals(after.loc[~keep, "base_roll3"])   # and later origins do see it


def test_strong_trade_season_lifts_trade():
    d, cat, sup = _shop(seed=2)
    win = pl.window_days({"cny": 4, "raya": 0})
    in_cny = win.cny.reindex(d.date).to_numpy() > 0
    d.loc[in_cny, ["trade", "trade_imp"]] *= 1.5
    d["units"] = d.retail_imp + d.trade_imp
    pl.POOLED_LIFTS.clear()
    X = _features(d, cat, sup, pd.Period("2026-04", "M"))
    lift = X[(X.channel == "trade") & (X.origin == "2026-03")].lift_cny
    assert lift.between(1.3, 1.9).all(), lift.tolist()       # true 1.5; the made-up shop also has its own season


def test_bundle_is_found_by_its_name_when_there_are_no_categories():
    cat = pd.DataFrame({"sku_code": ["M1", "T1", "B"], "category": "Other",
                        "product": ["Kuih bangkit mould 1 pc", "Tapioca starch 1 kg", "Kuih Bangkit Set (mould + tapioca 1 kg) set"]})
    T = pd.DataFrame({"sku": ["M1", "T1", "B"], "target": "2027-01", "p50": [10.0, 100, 4], "weighted": [10.0, 100, 4],
                      "gbm": [10.0, 100, 4], "retail_p50": [10.0, 20, 4]})
    out = pl.explode_bundles(T, cat).set_index("sku")
    assert list(out.index) == ["M1", "T1"] and out.loc["T1", "p50"] == 104
