"""Day-by-day inventory simulation of the monthly buy plan: if the shop buys the way README §8 says, how often does it
run out in the target month, what share of demand does it fill, and how much is left on the last day?

    python result/demand-forecast/policy_sim.py OUT RECEIPTS CATALOGUE SUPPLIERS [--shop NAME] [--items CSV] [--summary CSV]

OUT        the pipeline's --out folder (forecast_*.csv, purchase_plan_<month>.csv, features.csv, run_log.json)
RECEIPTS   a receipts CSV or a glob of them holding the target month's real sales (rows outside the month are ignored)
CATALOGUE  catalogue.csv of the same shop (product -> sku)
SUPPLIERS  suppliers.csv of the same shop (festival_lead_days for the late-supplier scenario)
--items    per-item result (default OUT/policy_sim_<month>.csv); --summary: shop x scenario x policy x ABC rows, merged
           into the file if it exists (rows of the same --shop are replaced; default OUT/policy_sim_summary.csv)

The rule simulated (README §8, `plan` in pipeline.py), per item:
  - an order arrives every `cycle_days` (day 1, 1 + cycle, ...), placed `lead_days` before; at the review the order
    fills the inventory position (on hand + on its way) up to the order-up-to level, rounded up to whole packs;
  - opening stock on day 1 = the first order of the plan: the order-up-to level rounded up to whole packs, as if
    December sold the shelf to zero and that first order arrived on the morning of the 1st (the plan's assumption,
    on_hand_jan1 = 0);
  - an item whose whole-month need (P50 + safety stock) is under a quarter of a pack is not stocked (small-need rule);
  - a day's net sales (refunds netted, floored at 0) are the demand; what is not on the shelf is lost, not back-ordered;
  - no supplier minimum order, no shelf life or spoilage, no festival closing days in the month.
Policies (same demand, z, lead, cycle, pack and small-need rule; only the level differs):
  model     this pipeline's P50 and safety stock (the plan as written)
  mean56    the 56-day mean level (rate_last56 x open days, both channels; bundles moved to their parts like the
            model) as P50, with the same safety-stock formula and the same z (z is calibrated on the model's own
            residuals, so this is the same rule, not a re-tuned baseline)
  mean56_matched  mean56 with every order-up-to level scaled by one factor per shop so that its average stock at cost
            over the month equals the model's: the same money on the shelf, which policy fills more?
Scenarios: plan_lead (deliveries take lead_days) and festival_lead (orders are placed as if lead_days, but arrive after
the supplier's festival_lead_days: January is inside the Chinese New Year window).
"""
from __future__ import annotations

import argparse
import glob
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pipeline import MIN_P50_FOR_SAFETY, round_to_packs  # noqa: E402  the plan's own rules, not copies

EPS = 1e-9


def simulate_item(demand, order_up_to: float, pack: float, lead: int, cycle: int, actual_lead: int | None = None,
                  stocked: bool = True) -> dict:
    """One item over len(demand) days (day 1 = index 0). Orders arrive on day 1 + k*cycle and are placed `lead`
    days earlier; they take `actual_lead` days (default `lead`). Returns sold/lost units, stock-out days (a day
    with unmet demand), zero-stock days (closing stock 0), stock left, units received, average closing stock."""
    n = len(demand)
    actual_lead = lead if actual_lead is None else actual_lead
    pack = float(pack) if np.isfinite(pack) and pack >= 1 else 1.0  # a missing pack (NaN) is by the unit
    packs_for = lambda units: pack * math.ceil(units / pack - EPS) if units > EPS else 0.0  # noqa: E731
    on_hand = packs_for(order_up_to) if stocked else 0.0
    received, arriving = on_hand, {}
    reviews = {max(1, 1 + k * cycle - lead) for k in range(1, n // max(cycle, 1) + 2) if 1 + k * cycle - lead <= n}
    sold = lost = stock_sum = 0.0
    stockout_days, zero_days = [], []
    for day in range(1, n + 1):
        got = arriving.pop(day, 0.0)
        on_hand += got
        received += got
        if stocked and day in reviews:
            q = packs_for(order_up_to - on_hand - sum(arriving.values()))
            if q and actual_lead <= 0:  # same-day delivery: on the shelf before the day's sales (review r3 E9)
                on_hand += q
                received += q
            elif q:
                arriving[day + actual_lead] = arriving.get(day + actual_lead, 0.0) + q
        d = max(float(demand[day - 1]), 0.0)
        s = min(on_hand, d)
        on_hand -= s
        sold += s
        lost += d - s
        if d - s > EPS:
            stockout_days.append(day)
        if on_hand <= EPS:
            zero_days.append(day)
        stock_sum += on_hand
    return {"sold": sold, "lost": lost, "stockout_days": stockout_days, "zero_stock_days": zero_days,
            "end_stock": on_hand, "received": received, "on_order_at_end": sum(arriving.values()),
            "avg_stock": stock_sum / n if n else 0.0}


def match_scale(avg_stock, target: float, lo: float = 0.05, hi: float = 20.0, steps: int = 50) -> float:
    """Smallest factor k in [lo, hi] with avg_stock(k) >= target (avg_stock rises with k), by bisection."""
    if avg_stock(hi) < target:
        return hi
    for _ in range(steps):
        mid = (lo + hi) / 2
        lo, hi = (lo, mid) if avg_stock(mid) >= target else (mid, hi)
    return hi


# ----------------------------------------------------------------------------- shop level

def read_receipts(spec: str) -> pd.DataFrame:
    files = sorted(glob.glob(spec)) or [spec]
    return pd.concat([pd.read_csv(f, dtype={"customer_type": str, "refund_of": str}) for f in files], ignore_index=True)


def daily_demand(r: pd.DataFrame, cat: pd.DataFrame, bundles: list, month: pd.Period, skus: list) -> pd.DataFrame:
    """Net units per item and day of `month` (refunds netted, floored at 0). A bundle made in the shop is sold out of
    its parts, so each bundle sold is one unit of every part (as the plan moves its forecast to the parts)."""
    sku = dict(zip(cat["product"], cat.sku_code))
    r = r[r.sold_at.str[:7] == str(month)].copy()
    r["day"] = r.sold_at.str[8:10].astype(int)
    parts = {b["bundle"]: b["parts"] for b in bundles}
    rows = [r[~r["product"].isin(parts)]]
    for b, ps in parts.items():
        rows += [r[r["product"] == b].assign(product=p) for p in ps]
    r = pd.concat(rows, ignore_index=True)
    r["sku"] = r["product"].map(sku)
    unknown = r[~r.sku.isin(skus)].quantity.sum()
    if unknown:
        print(f"  note: {unknown:,.0f} units sold of items not in the plan are left out")
    days = range(1, month.days_in_month + 1)
    net = r.groupby(["sku", "day"]).quantity.sum().clip(lower=0)
    return net.unstack(fill_value=0.0).reindex(index=skus, columns=days, fill_value=0.0).fillna(0.0)


def mean56_level(out: Path, month: pd.Period, last: str, cat: pd.DataFrame, bundles: list) -> pd.Series:
    """The 56-day mean level for the month: rate_last56 x open days, summed over retail and trade, bundles moved."""
    f = pd.read_csv(out / "features.csv", usecols=["sku", "origin", "target", "rate_last56", "open_days_t"])
    f = f[(f.origin == last) & (f.target == str(month))]
    m = (f.rate_last56 * f.open_days_t).groupby(f.sku).sum()
    sku = dict(zip(cat["product"], cat.sku_code))
    for b in bundles:
        add = m.get(sku[b["bundle"]], 0.0)
        for p in b["parts"]:
            m[sku[p]] = m.get(sku[p], 0.0) + add
    return m


def levels(p50: pd.Series, z: pd.Series, cover: pd.Series, days: int, pack: pd.Series) -> pd.DataFrame:
    """README §8: buffer = z sqrt(P50 + 1) (0 under MIN_P50_FOR_SAFETY); safety = buffer sqrt(cover / days);
    order-up-to = P50 cover / days + safety; not stocked when P50 + safety is under a quarter of a pack."""
    buffer = z.clip(lower=0) * np.sqrt(p50 + 1)
    buffer[p50 < MIN_P50_FOR_SAFETY] = 0.0
    safety = buffer * np.sqrt(np.minimum(cover / days, 1.0))
    _, small = round_to_packs(p50 + safety, pack)
    return pd.DataFrame({"p50": p50, "safety_stock": safety, "order_up_to": p50 * cover / days + safety,
                         "stocked": ~small})


def run_policy(items: pd.DataFrame, lv: pd.DataFrame, demand: pd.DataFrame, lead_col: str, scale: float = 1.0) -> pd.DataFrame:
    rows = []
    for s, it in items.iterrows():
        r = simulate_item(demand.loc[s].to_numpy(), lv.at[s, "order_up_to"] * scale, it.pack_units, int(it.lead_days),
                          int(it.cycle_days), int(it[lead_col]), bool(lv.at[s, "stocked"]))
        rows.append({"sku": s, "sold": r["sold"], "lost": r["lost"], "stockout_days": len(r["stockout_days"]),
                     "first_stockout_day": r["stockout_days"][0] if r["stockout_days"] else np.nan,
                     "zero_stock_days": len(r["zero_stock_days"]), "end_stock": r["end_stock"],
                     "received": r["received"], "on_order_at_end": r["on_order_at_end"], "avg_stock": r["avg_stock"]})
    return pd.DataFrame(rows).set_index("sku")


def summarise(res: pd.DataFrame, days: int) -> pd.DataFrame:
    out = []
    for abc, g in [*sorted(res.groupby("abc")), ("all", res)]:
        dem, dem_rm = g.demand.sum(), (g.demand * g.unit_cost).sum()
        end_rm = (g.end_stock * g.unit_cost).sum()
        out.append({"abc": abc, "items": len(g), "items_not_stocked": int((~g.stocked).sum()),
                    "demand_units": dem, "sold_units": g.sold.sum(), "lost_units": g.lost.sum(),
                    "fill_rate_units": g.sold.sum() / dem if dem else np.nan,
                    "fill_rate_rm": (g.sold * g.unit_cost).sum() / dem_rm if dem_rm else np.nan,
                    "lost_rm": (g.lost * g.unit_cost).sum(),
                    "items_with_stockout": int((g.stockout_days > 0).sum()),
                    "share_items_with_stockout": (g.stockout_days > 0).mean(),
                    "stockout_item_days": int(g.stockout_days.sum()),
                    "end_stock_units": g.end_stock.sum(), "end_stock_rm": end_rm,
                    "end_stock_days_units": g.end_stock.sum() / (dem / days) if dem else np.nan,
                    "end_stock_days_rm": end_rm / (dem_rm / days) if dem_rm else np.nan,
                    "avg_stock_rm": (g.avg_stock * g.unit_cost).sum(),
                    "received_rm": (g.received * g.unit_cost).sum(),
                    "plan_order_rm": g.plan_order_rm.sum()})
    return pd.DataFrame(out)


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("out"), ap.add_argument("receipts"), ap.add_argument("catalogue"), ap.add_argument("suppliers")
    ap.add_argument("--shop"), ap.add_argument("--items"), ap.add_argument("--summary")
    a = ap.parse_args(argv)
    out = Path(a.out)
    log = json.load(open(out / "run_log.json", encoding="utf-8"))
    last = log["last_full_month"]
    month = pd.Period(last, "M") + 2
    days = month.days_in_month
    shop = a.shop or out.name
    bundles = log.get("bundles_made_in_shop", [])
    cat = pd.read_csv(a.catalogue)
    plan = pd.read_csv(out / f"purchase_plan_{month}.csv").set_index("sku")
    fc = pd.read_csv(out / f"forecast_{month - 1}_{month}.csv")
    fc = fc[fc.target == str(month)].set_index("sku").reindex(plan.index)
    sup = pd.read_csv(a.suppliers).set_index("supplier")
    items = plan[["abc", "pack_units", "lead_days", "cycle_days"]].copy()
    items["pack_units"] = items.pack_units.fillna(1).clip(lower=1)
    items["unit_cost"] = plan.pack_cost_rm / items.pack_units
    items["festival_lead"] = plan.supplier.map(sup.get("festival_lead_days", pd.Series(dtype=float))).fillna(items.lead_days)
    items["plan_lead"] = items.lead_days
    cover = items.lead_days + items.cycle_days

    model = levels(fc.p50, fc.z, cover, days, items.pack_units)
    # The recomputed levels must be the plan's own: same rule, read back from the files.
    assert np.allclose(model.order_up_to, fc.order_up_to, atol=0.01), "order-up-to differs from the forecast file"
    assert (model.stocked == ~plan.small_need.astype(bool)).all(), "small-need flags differ from the plan"
    m56 = mean56_level(out, month, last, cat, bundles).reindex(plan.index).fillna(0.0)
    base = levels(m56, fc.z, cover, days, items.pack_units)

    r = read_receipts(a.receipts)
    demand = daily_demand(r, cat, bundles, month, list(plan.index))
    target = (run_policy(items, model, demand, "plan_lead").avg_stock * items.unit_cost).sum()
    k = match_scale(lambda x: (run_policy(items, base, demand, "plan_lead", x).avg_stock * items.unit_cost).sum(), target)

    per_item, summary = [], []
    for scen, lead_col in (("plan_lead", "plan_lead"), ("festival_lead", "festival_lead")):
        for pol, lv, scale in (("model", model, 1.0), ("mean56", base, 1.0), ("mean56_matched", base, k)):
            res = run_policy(items, lv, demand, lead_col, scale)
            res = res.join(items[["abc", "unit_cost", "lead_days", "cycle_days"]]).assign(
                actual_lead=items[lead_col], p50=lv.p50, safety_stock=lv.safety_stock,
                order_up_to=lv.order_up_to * scale, stocked=lv.stocked, demand=demand.sum(axis=1),
                plan_order_units=plan.order_units, plan_order_rm=plan.order_cost_rm)
            res["fill_rate"] = res.sold / res.demand.where(res.demand > 0)
            res["end_stock_days"] = res.end_stock / (res.demand / days).where(res.demand > 0)
            per_item.append(res.reset_index().assign(shop=shop, scenario=scen, policy=pol, scale=scale))
            summary.append(summarise(res, days).assign(shop=shop, month=str(month), scenario=scen, policy=pol,
                                                       scale=scale))
    per_item = pd.concat(per_item, ignore_index=True)
    lead = ["shop", "scenario", "policy", "scale", "sku", "abc"]
    per_item = per_item[lead + [c for c in per_item.columns if c not in lead]]
    summary = pd.concat(summary, ignore_index=True)
    lead = ["shop", "month", "scenario", "policy", "scale", "abc"]
    summary = summary[lead + [c for c in summary.columns if c not in lead]]

    items_path = Path(a.items) if a.items else out / f"policy_sim_{month}.csv"
    per_item.round(4).to_csv(items_path, index=False)
    sum_path = Path(a.summary) if a.summary else out / "policy_sim_summary.csv"
    if sum_path.exists():
        old = pd.read_csv(sum_path)
        summary = pd.concat([old[old.shop != shop], summary], ignore_index=True)
    summary.round(4).to_csv(sum_path, index=False)

    show = summary[summary.shop == shop]
    print(f"{shop} {month}: demand {demand.to_numpy().sum():,.0f} units over {len(plan)} items; "
          f"mean56 scaled x{k:.3f} to hold the model's average stock (RM {target:,.0f})")
    cols = ["scenario", "policy", "abc", "fill_rate_units", "fill_rate_rm", "items_with_stockout", "items",
            "stockout_item_days", "end_stock_days_rm", "avg_stock_rm", "received_rm", "plan_order_rm"]
    with pd.option_context("display.width", 200, "display.max_columns", 20):
        print(show[cols].round(3).to_string(index=False))
    print(f"wrote {items_path} and {sum_path}")


if __name__ == "__main__":
    main()
