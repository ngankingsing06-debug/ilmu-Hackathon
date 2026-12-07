"""Monthly demand forecast and purchase plan for the sample baking-supplies shop.

Run from the repository root:  python result/demand-forecast/pipeline.py [--data DIR] [--out DIR]
Reads DIR (default data/sample-shop/, read-only) and writes everything to --out (default result/demand-forecast/out/).
The shop's own database comes in through `npm run forecast -- export` (app/scripts/forecast.ts), which writes the
same layout; `npm run forecast -- load` saves the result back. The month to buy for is LAST + 2, where LAST is the
last complete month of sales (data to 4 Dec 2026 -> LAST = Nov 2026 -> buy for Jan 2027; Dec 2026 is forecast too).

Stages
  1 clean     receipts -> net daily units per SKU, split retail / trade, closed days, stock-outs
  2 eda       figures + eda.json (festival windows are measured here, not assumed)
  3 features  one row per (SKU, channel retail|trade, origin month, horizon 1..2), data up to the origin only
  4 backtest  rolling origin: baselines, WAPE-weighted model (linear programme), gradient boosting, blend
  5 forecast  refit on everything, forecast Dec 2026 (h=1) and Jan 2027 (h=2), quantiles
  6 plan      January 2027 purchase plan in supplier packs, per supplier MOQ check

The generator's manifest.json / ground-truth.json are NOT used to build features or fit
anything. They are read once at the end, in `truth_check`, only to grade what was learned.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import os
import warnings
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy.optimize import linprog
from scipy.sparse import csr_matrix, hstack, identity, vstack
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.inspection import permutation_importance

warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data" / "sample-shop"
OUT = Path(__file__).resolve().parent / "out"
FIG = OUT / "figures"
SEED = 20261207

# Public holiday calendar (day 1 of each festival). Gazetted Malaysian holidays; CNY by lunar calendar.
FESTIVALS = {
    "cny": ["2024-02-10", "2025-01-29", "2026-02-17", "2027-02-06"],
    "raya": ["2024-04-10", "2025-03-31", "2026-03-21", "2027-03-10"],
    "haji": ["2024-06-17", "2025-06-07", "2026-05-27", "2027-05-17"],
    "mid-autumn": ["2024-09-17", "2025-10-06", "2026-09-25", "2027-09-15"],
    "deepavali": ["2024-10-31", "2025-10-20", "2026-11-08", "2027-10-28"],
    "christmas": [f"{y}-12-25" for y in range(2009, 2031)],   # fixed date: lets a non-Malaysian shop (UCI) use it
}
# Categorical slots in fixed order (dataviz reference palette, validated: CVD and normal-vision checks pass).
SLOTS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"]
GREY = "#9c9c9c"
# Days the shop is known in advance to close (seen in history: CNY day 1-2, Raya day 1).
# Days the shop closes, seen in its history: CNY day 1 and 2, Raya day 1. Applied to months not yet seen.
CLOSED_AHEAD = sorted({str((pd.Timestamp(d) + pd.Timedelta(days=k)).date()) for f, ks in (("cny", (0, 1)), ("raya", (0,)))
                       for d in FESTIVALS[f] for k in ks})
LAST: pd.Period = pd.Period("2026-11", "M")     # last complete month of sales; set in main() from the data
TRADE_LINES = 16          # a receipt with >= 16 lines is a trade order (gap in the histogram: retail <= 15)
TRADE_LINES_SOFT = 12     # 12-15 lines counts as trade only when its median line quantity >= 6
STOCKOUT_RUN = 2          # a stock-out is >= 2 open days without a sale ...
STOCKOUT_ALPHA = 0.001    # ... that had a < 0.1% chance for this item (see detect_stockouts) ...
STOCKOUT_MAX = 14         # ... and lasted at most 2 weeks (longer = demand stopped, e.g. a festival item off season) ...
STOCKOUT_YEAR_ROUND = 0.7 # ... for an item that sold on >= 70% of open days in the previous year
RESPONSIVE = 1.8         # an item "responds" to a festival when its 2 weeks before day 1 are > 1.8x a usual week
HOT = 1.5                # ... and a week is inside the window while those items still sell > 1.5x usual
DEFAULT_LEAD, DEFAULT_CYCLE = 3, 7  # for an item whose Supplier is not set up yet
SERVICE = {"A": 0.95, "B": 0.90, "C": 0.80}
PRIOR_DAYS = {"retail": 7, "trade": 28}   # festival lift prior: this many ordinary days, centred on the shop's pooled lift
MIN_P50_FOR_SAFETY = 0.5  # under half a unit expected in the month: out of season, no safety stock
SMALL_NEED_SHARE = 0.25  # a need under a quarter of one pack buys no pack (same rule as buyPlan in the app)
LOG: dict = {}
POOLED_LIFTS: dict = {}


# ----------------------------------------------------------------------------- 1 clean
def load_clean():
    cat = pd.read_csv(DATA / "catalogue.csv")
    for col, default in (("shelf_life_days", np.nan), ("chilled", "no"), ("sold_by_weight", "no"), ("festival_only", np.nan),
                         ("pack_units", 1), ("pack_label", ""), ("supplier", np.nan), ("category", "Other")):
        if col not in cat:
            cat[col] = default
    cat["category"] = cat.category.fillna("Other")
    cat["pack_units"] = cat.pack_units.fillna(1)
    sup = pd.read_csv(DATA / "suppliers.csv")
    files = sorted((DATA / "receipts").glob("*.csv"))
    r = pd.concat([pd.read_csv(f, dtype={"customer_type": str, "refund_of": str}) for f in files], ignore_index=True)
    LOG["raw_lines"] = len(r)
    LOG["raw_receipts"] = int(r.receipt_id.nunique())
    LOG["foreign_layout_note"] = ("receipts-foreign-layout/ holds the same 40,974 receipts in another layout: "
                                  "not loaded, it would double every number")
    LOG["exact_duplicate_lines_kept"] = int(r.duplicated().sum())
    unknown = set(r["product"]) - set(cat["product"])
    if unknown:
        raise ValueError(f"products not in catalogue: {sorted(unknown)[:5]}")

    r["date"] = pd.to_datetime(r.sold_at.str[:10])
    r["marked"] = r.customer_type.eq("trade")
    rec = r.groupby("receipt_id").agg(n=("product", "size"), marked=("marked", "any"), q=("quantity", "median"))
    rec["trade"] = rec.marked | (rec.n >= TRADE_LINES) | ((rec.n >= TRADE_LINES_SOFT) & (rec.q >= 6))
    # A refund belongs to the channel of the receipt it gives back.
    refunds = r[r.refund_of.notna()][["receipt_id", "refund_of"]].drop_duplicates("receipt_id")
    rec.loc[refunds.receipt_id, "trade"] = rec.trade.reindex(refunds.refund_of).fillna(False).to_numpy()
    r["channel"] = np.where(r.receipt_id.map(rec.trade), "trade", "retail")
    LOG["trade_receipts"] = int(rec.trade.sum())
    LOG["trade_receipts_marked"] = int(rec.marked.sum())
    LOG["refund_lines"] = int(r.refund_of.notna().sum())
    LOG["void_lines"] = int(((r.quantity < 0) & r.refund_of.isna()).sum())
    LOG["decimal_lines"] = int((r.quantity % 1 != 0).sum())

    sku_of = dict(zip(cat["product"], cat.sku_code))
    r["sku"] = r["product"].map(sku_of)
    r["amount"] = r.quantity * r.unit_price
    # Net units per day: sales minus voids minus refunds (refunds dated on the day they happen).
    daily = (r.groupby(["date", "sku", "channel"]).quantity.sum().unstack("channel", fill_value=0.0)
             .reindex(columns=["retail", "trade"], fill_value=0.0))
    days = pd.date_range(r.date.min(), r.date.max(), freq="D")
    open_days = pd.DatetimeIndex(sorted(r.date.unique()))
    closed = days.difference(open_days)
    LOG["closed_days"] = [d.strftime("%Y-%m-%d") for d in closed]
    grid = pd.MultiIndex.from_product([days, cat.sku_code], names=["date", "sku"])
    d = daily.reindex(grid, fill_value=0.0).reset_index()
    d["open"] = d.date.isin(open_days)
    d.loc[~d.open, ["retail", "trade"]] = np.nan          # closed: unknown, not zero demand
    price = r[r.quantity > 0].groupby([r.date.dt.to_period("M"), "sku"]).apply(
        lambda g: g.amount.sum() / g.quantity.sum(), include_groups=False).rename("price")
    d = detect_stockouts(d)
    return r, d, cat, sup, price


def detect_stockouts(d: pd.DataFrame) -> pd.DataFrame:
    """Flag a run of open days with no sale when such a run is very unlikely for that item; impute it.

    These are SUSPECTED stock-outs, used only so that a run of zeros does not drag the forecast down. Sales alone
    cannot prove a stock-out: on the generated shop 2 of the 22 flagged runs are the 3 planted ones (truth_check).
    The stock ledger can, once a shop keeps it for the item; they are never shown to the Owner as alerts.

    p_zero = share of the previous 56 open days with no sale (floored at 1/57). A run of L empty days has
    chance p_zero**L; below STOCKOUT_ALPHA it is called a likely stock-out (lost sales, not low demand),
    and those days get the item's trailing mean instead of 0. Only year-round sellers and runs up to
    STOCKOUT_MAX days: a slow item's empty week is ordinary, and sales alone cannot tell it from a stock-out.
    """
    d = d.sort_values(["sku", "date"]).reset_index(drop=True)
    d["stockout"] = False
    d["retail_imp"] = d.retail
    d["trade_imp"] = d.trade
    runs = []
    for sku, g in d[d.open].groupby("sku"):
        tot = g.retail + g.trade
        p_zero = (1 - (tot > 0).astype(float).rolling(56, min_periods=28).mean().shift(1)).clip(lower=1 / 57)
        year_share = (tot > 0).astype(float).rolling(365, min_periods=90).mean().shift(1)
        zero = tot <= 0
        run_id = (zero != zero.shift()).cumsum()
        run_len = zero.groupby(run_id).transform("sum")
        pz = p_zero.groupby(run_id).transform("first")
        ys = year_share.groupby(run_id).transform("first")
        flag = (zero & (run_len >= STOCKOUT_RUN) & (run_len <= STOCKOUT_MAX) & (pz ** run_len < STOCKOUT_ALPHA)
                & (ys >= STOCKOUT_YEAR_ROUND))
        if flag.any():
            r_mean = g.retail.rolling(28, min_periods=14).mean().shift(1)
            t_mean = g.trade.rolling(56, min_periods=28).mean().shift(1)
            idx = g.index[flag.to_numpy()]
            d.loc[idx, "stockout"] = True
            d.loc[idx, "retail_imp"] = r_mean[flag].to_numpy()
            d.loc[idx, "trade_imp"] = t_mean[flag].to_numpy()
            chance = (pz ** run_len)[flag]
            for k, rg in g[flag].groupby(run_id[flag]):
                runs.append({"sku": sku, "from": rg.date.min().strftime("%Y-%m-%d"),
                             "to": rg.date.max().strftime("%Y-%m-%d"), "days": len(rg),
                             "chance": float(chance[run_id[flag] == k].iloc[0])})
    LOG["stockout_runs"] = runs
    d["units"] = d.retail_imp + d.trade_imp
    return d


def monthly_panel(d: pd.DataFrame) -> pd.DataFrame:
    d = d.copy()
    d["month"] = d.date.dt.to_period("M")
    m = d.groupby(["sku", "month"]).agg(
        units=("units", "sum"), retail=("retail_imp", "sum"), trade=("trade_imp", "sum"),
        raw_units=("retail", lambda s: s.sum()), open_days=("open", "sum"), stockout_days=("stockout", "sum"),
    ).reset_index()
    m["raw_units"] = m.raw_units + d.groupby(["sku", "month"]).trade.sum().to_numpy()
    return m


# ----------------------------------------------------------------------------- calendar
def window_days(weeks: dict[str, int]) -> pd.DataFrame:
    """One row per date 2024-01..2027-12, one 0/1 column per festival: date lies in its pre-festival window."""
    days = pd.date_range("2000-01-01", "2030-12-31", freq="D")
    cal = pd.DataFrame(index=days)
    for f, dates in FESTIVALS.items():
        cal[f] = 0
        if weeks.get(f, 0) <= 0:
            continue
        for day1 in pd.to_datetime(dates):
            cal.loc[(cal.index >= day1 - pd.Timedelta(days=7 * weeks[f])) & (cal.index < day1), f] = 1
    return cal


# ----------------------------------------------------------------------------- 2 eda
def festival_windows(d: pd.DataFrame) -> tuple[dict[str, int], pd.DataFrame]:
    """Measure, per festival, how many weeks before day 1 its items start selling more (retail only).

    1. Responsive items: in EVERY past occurrence, the mean of the 2 weeks before day 1 is > RESPONSIVE x the
       item's usual week (median week + 0.5). Trade is left out: one bulk order makes almost any item "double".
    2. Profile: for weeks 1..9 before day 1, the median ratio over the responsive items, averaged over occurrences.
    3. Window = the run of weeks from week 1 with ratio > HOT. Fewer than 3 responsive items: no window.
    Weeks 1-2 are high by construction; the measurement is how far back the run continues.
    """
    d = d[d.open].copy()
    wk = d.groupby(["sku", d.date.dt.to_period("W-SUN")]).retail_imp.sum().unstack()
    usual = wk.median(axis=1) + 0.5

    def week_units(day1, w):
        start = day1 - pd.Timedelta(days=7 * w)
        b = d[(d.date >= start) & (d.date < start + pd.Timedelta(days=7))]
        return b.groupby("sku").retail_imp.sum().reindex(usual.index).fillna(0)

    rows, weeks = [], {}
    for f, dates in FESTIVALS.items():
        seen = [x for x in pd.to_datetime(dates)
                if x - pd.Timedelta(days=63) >= d.date.min() and x - pd.Timedelta(days=1) <= d.date.max()]
        if not seen:
            weeks[f] = 0
            continue
        near = pd.concat([(week_units(x, 1) + week_units(x, 2)) / 2 / usual for x in seen], axis=1).min(axis=1)
        items = near[near > RESPONSIVE].index
        for w in range(1, 10):
            ratio = float(np.mean([(week_units(x, w)[items] / usual[items]).median() for x in seen])) if len(items) else np.nan
            rows.append({"festival": f, "weeks_before": w, "responsive_items": len(items), "occurrences": len(seen),
                         "median_ratio": ratio})
        prof = pd.DataFrame([r for r in rows if r["festival"] == f]).set_index("weeks_before").median_ratio
        n = 0
        if len(items) >= 3:
            for w in range(1, 10):
                if prof[w] > HOT:
                    n = w
                else:
                    break
        weeks[f] = n
    LOG["festival_window_weeks"] = weeks
    return weeks, pd.DataFrame(rows)


def demand_class(m: pd.DataFrame) -> pd.DataFrame:
    """Syntetos-Boylan on monthly demand: ADI (months between sales) and CV^2 of non-zero sizes."""
    out = []
    for sku, g in m.groupby("sku"):
        u = g.units.clip(lower=0).to_numpy()
        nz = u[u > 0]
        adi = len(u) / max(len(nz), 1)
        cv2 = (nz.std() / nz.mean()) ** 2 if len(nz) > 1 and nz.mean() > 0 else 0.0
        cls = ("smooth" if cv2 < 0.49 else "erratic") if adi < 1.32 else ("intermittent" if cv2 < 0.49 else "lumpy")
        out.append({"sku": sku, "adi": adi, "cv2": cv2, "class": cls})
    return pd.DataFrame(out)


def eda(r, d, m, cat, weeks, prof, cls):
    FIG.mkdir(parents=True, exist_ok=True)
    plt.rcParams.update({"figure.dpi": 110, "axes.spines.top": False, "axes.spines.right": False,
                         "axes.titleweight": "bold", "font.size": 9})
    cal = window_days(weeks)
    colors = dict(zip(FESTIVALS, SLOTS))          # colour follows the festival, never its rank
    # 1 daily units retail vs trade with festival windows
    day = d.groupby("date")[["retail_imp", "trade_imp"]].sum()
    fig, ax = plt.subplots(2, 1, figsize=(11, 5.5), sharex=True)
    for a, col, title in [(ax[0], "retail_imp", "Retail units per day (home bakers, walk-ins)"),
                          (ax[1], "trade_imp", "Trade units per day (bulk orders)")]:
        a.plot(day.index, day[col], lw=0.5, color="#555")
        a.plot(day.index, day[col].rolling(28, center=True).mean(), lw=1.6, color="#111", label="28-day mean")
        for f in weeks:
            if weeks[f]:
                w = cal[f].reindex(day.index).fillna(0)
                a.fill_between(day.index, 0, day[col].max(), where=w > 0, color=colors[f], alpha=0.15, lw=0,
                               label=f"{f} window ({weeks[f]} wk)")
        a.set_title(title, loc="left")
    ax[0].legend(ncol=4, fontsize=7, frameon=False, loc="upper left")
    fig.tight_layout(); fig.savefig(FIG / "01_daily_units.png"); plt.close(fig)

    # 2 monthly units by category
    mc = m.merge(cat[["sku_code", "category"]], left_on="sku", right_on="sku_code")
    mc = mc[mc.month <= LAST]
    piv = mc.pivot_table(index="month", columns="category", values="units", aggfunc="sum")
    top = piv.sum().sort_values(ascending=False).index[:6]
    piv = pd.concat([piv[top], piv.drop(columns=top).sum(axis=1).rename("Other")], axis=1)
    fig, ax = plt.subplots(figsize=(11, 4))
    piv.index = piv.index.to_timestamp()
    ax.stackplot(piv.index, piv.T.to_numpy(), labels=piv.columns, colors=SLOTS[:len(top)] + [GREY],
                 edgecolor="white", linewidth=1)
    ax.legend(ncol=5, fontsize=7, frameon=False, loc="upper left"); ax.set_title("Monthly units by category", loc="left")
    fig.tight_layout(); fig.savefig(FIG / "02_monthly_by_category.png"); plt.close(fig)

    # 3 weekday profile
    rr = r[r.quantity > 0]
    wd = rr.groupby([rr.date.dt.dayofweek, "channel"]).quantity.sum().unstack() / rr.groupby(
        rr.date.dt.dayofweek).date.nunique().to_numpy()[:, None]
    fig, ax = plt.subplots(figsize=(6, 3))
    wd.index = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][:len(wd)]
    wd.plot.bar(ax=ax, color=SLOTS[:2], rot=0); ax.set_title("Units sold per open day by weekday", loc="left")
    fig.tight_layout(); fig.savefig(FIG / "03_weekday.png"); plt.close(fig)

    # 4 festival window measurement
    fig, ax = plt.subplots(figsize=(8, 3.5))
    for f, g in (prof.groupby("festival") if len(prof) else []):
        n_items = int(g.responsive_items.iloc[0])
        ax.plot(g.weeks_before, g.median_ratio.clip(upper=6), marker="o", color=colors.get(f, "#999"),
                label=f"{f}: {n_items} items → {weeks[f]} wk")
    ax.axhline(1, color="#999", ls="--", lw=1, label="usual week")
    ax.axhline(HOT, color="#999", ls=":", lw=1, label=f"cut-off ({HOT}× usual)")
    ax.set_xlabel("weeks before festival day 1"); ax.set_ylabel("responsive items: week / usual week (median, cap 6)")
    ax.invert_xaxis(); ax.legend(fontsize=7, frameon=False); ax.set_title("How early each festival starts", loc="left")
    fig.tight_layout(); fig.savefig(FIG / "04_festival_windows.png"); plt.close(fig)

    # 5 demand classes
    fig, ax = plt.subplots(figsize=(6, 4))
    for c, g in cls.groupby("class"):
        ax.scatter(g.adi, g.cv2, s=16, color=SLOTS[["smooth", "erratic", "intermittent", "lumpy"].index(c)],
                   edgecolor="white", linewidth=0.5, label=f"{c} ({len(g)})")
    ax.axvline(1.32, color="#999", ls="--", lw=1); ax.axhline(0.49, color="#999", ls="--", lw=1)
    ax.set_xlabel("ADI (months per month with a sale)"); ax.set_ylabel("CV² of monthly units")
    ax.legend(frameon=False, fontsize=7); ax.set_title("Demand classes (Syntetos–Boylan)", loc="left")
    fig.tight_layout(); fig.savefig(FIG / "05_demand_classes.png"); plt.close(fig)

    # 6 stock-out example
    if LOG["stockout_runs"]:
        so = min(LOG["stockout_runs"], key=lambda x: x["chance"])    # the least likely run of zeros
        label = "Suspected stock-out (sales only; most are not real)"
        man = DATA / "manifest.json"
        if man.exists():          # the generated shop records its planted stock-outs: show one that was found
            planted = json.loads(man.read_text(encoding="utf-8"))["parameters"]["stockOuts"]
            hits = [r for r in LOG["stockout_runs"] if any(r["from"] <= q["to"] and r["to"] >= q["from"] for q in planted)]
            if hits:
                so, label = hits[-1], "A planted stock-out the detector found"
        g = d[d.sku == so["sku"]].set_index("date")
        lo, hi = pd.Timestamp(so["from"]) - pd.Timedelta(days=30), pd.Timestamp(so["to"]) + pd.Timedelta(days=20)
        g = g.loc[lo:hi]
        fig, ax = plt.subplots(figsize=(8, 3))
        ax.bar(g.index, g.retail + g.trade, color=GREY, label="recorded")
        ax.bar(g.index[g.stockout], g.units[g.stockout], color=SLOTS[1], label="imputed (suspected stock-out)")
        ax.legend(frameon=False, fontsize=7)
        name = cat.set_index("sku_code").loc[so["sku"], "product"]
        ax.set_title(f"{label}\n{name.replace('SMP-', '')}: {so['days']} days with no sale from {so['from']} "
                     f"(chance {so['chance']:.0e})", loc="left", fontsize=8)
        fig.tight_layout(); fig.savefig(FIG / "06_stockout_example.png"); plt.close(fig)

    # ABC
    rev = r[r.date >= r.date.max() - pd.Timedelta(days=365)].groupby("sku").amount.sum().sort_values(ascending=False)
    cum = rev.cumsum() / rev.sum()
    abc = pd.Series(np.where(cum <= 0.8, "A", np.where(cum <= 0.95, "B", "C")), index=rev.index, name="abc")
    abc = abc.reindex(cat.sku_code).fillna("C")
    fig, ax = plt.subplots(figsize=(6, 3.2))
    ax.plot(np.arange(1, len(cum) + 1), cum.to_numpy(), color="#111")
    ax.axhline(0.8, color="#999", ls="--", lw=1); ax.axhline(0.95, color="#999", ls=":", lw=1)
    ax.set_xlabel("items, by revenue"); ax.set_ylabel("share of 12-month revenue")
    ax.set_title(f"ABC: A={int((abc == 'A').sum())}, B={int((abc == 'B').sum())}, C={int((abc == 'C').sum())} items", loc="left")
    fig.tight_layout(); fig.savefig(FIG / "07_abc.png"); plt.close(fig)

    tot = m[m.month <= LAST].groupby("month")[["units", "retail", "trade"]].sum()
    yoy = (tot.units.loc[str(LAST - 11):str(LAST)].sum() / tot.units.loc[str(LAST - 23):str(LAST - 12)].sum() - 1
           if len(tot) >= 24 else float("nan"))
    LOG["eda"] = {
        "months_full": int(len(tot)), "skus": int(cat.shape[0]),
        "trade_share_units": float(tot.trade.sum() / tot.units.sum()),
        "growth_last12_vs_prev12": float(yoy),
        "classes": cls["class"].value_counts().to_dict(),
        "abc": abc.value_counts().to_dict(),
        "units_imputed_for_stockouts": float((d.units - d.retail.fillna(0) - d.trade.fillna(0))[d.stockout].sum()),
    }
    return abc


# ----------------------------------------------------------------------------- 3 features
CAT_COLS = ["category_code"]
CHANNELS = ("retail", "trade")


def build_features(d, m, cat, sup, price, weeks, channel):
    """Feature rows for one channel. Everything at origin o uses data up to the end of month o only."""
    months = pd.period_range(m.month.min(), LAST + 2, freq="M")
    last_full = LAST
    skus = list(cat.sku_code)
    mi = {p: i for i, p in enumerate(months)}
    n_full = mi[last_full] + 1

    def arr(col):
        return m.pivot(index="sku", columns="month", values=col).reindex(index=skus, columns=months[:n_full]).to_numpy()
    U, RT, TR, ALL = arr(channel), arr("retail"), arr("trade"), arr("units")
    OD = m.groupby("month").open_days.max().reindex(months[:n_full]).to_numpy()
    rate = U / OD                                      # units per open day
    P = price.unstack("sku").reindex(index=months[:n_full], columns=skus).T.to_numpy()

    cal = window_days(weeks)
    cal["month"] = cal.index.to_period("M")
    fest_frac = cal.groupby("month")[list(FESTIVALS)].mean()      # share of each month inside each window
    closed_future = pd.to_datetime(CLOSED_AHEAD).to_period("M")
    open_days = {p: (OD[mi[p]] if mi[p] < n_full else p.days_in_month - int((closed_future == p).sum())) for p in months}

    dd = d[d.open].copy()
    dd["u"] = dd[f"{channel}_imp"]
    in_win = cal[list(FESTIVALS)].reindex(dd.date).to_numpy()
    for j, f in enumerate(FESTIVALS):
        dd[f] = in_win[:, j]
    dd["any_win"] = in_win.sum(axis=1) > 0

    def lifts_at(cutoff: pd.Timestamp) -> pd.DataFrame:
        """Per item and festival: observed / expected units in past windows, shrunk towards the shop's pooled lift.

        Expected = the item's mean day outside any window in the 365 days before the cutoff. Two levels
        (empirical Bayes): the pooled lift is the median item's observed/expected for this festival and channel,
        i.e. the extra traffic every item gets; each item is then pulled towards it by a prior of PRIOR_DAYS
        ordinary days (at least 1 unit). Retail items have their own strong lifts (pineapple jam before Raya);
        trade lines are lumpy, so trade leans on the pooled lift: more customers place bulk orders in a festival
        season, but which items they order is noise.
        """
        h = dd[dd.date <= cutoff]
        base = h[~h.any_win & (h.date > cutoff - pd.Timedelta(days=365))].groupby("sku").u.mean()
        base = base.reindex(skus).fillna(h.groupby("sku").u.mean().reindex(skus)).fillna(0)
        ordinary = h[~h.any_win]
        out, pooled = {}, {}
        for f in FESTIVALS:
            # Each past window is compared with the ordinary days within half a year of it, not with the last
            # year: a growing shop would otherwise make its older windows look smaller than they were.
            obs = pd.Series(0.0, index=skus)
            exp = pd.Series(0.0, index=skus)
            for day1 in pd.to_datetime(FESTIVALS[f]):
                start, end = day1 - pd.Timedelta(days=7 * weeks.get(f, 0)), day1 - pd.Timedelta(days=1)
                w = h[(h[f] == 1) & (h.date >= start) & (h.date <= end)]
                if w.empty:
                    continue
                near = ordinary[(ordinary.date >= start - pd.Timedelta(days=182)) & (ordinary.date <= end + pd.Timedelta(days=182))]
                local = near.groupby("sku").u.mean().reindex(skus).fillna(base)
                obs += w.groupby("sku").u.sum().reindex(skus).fillna(0)
                exp += local * w.date.nunique()
            if channel == "trade":
                # Ratio of sums, shrunk by two weeks of the shop's ordinary trade: one item's trade in a window
                # is 0 or a carton, so an item-level median says ~1 even when the shop gets more bulk orders.
                k = 14 * base.sum()
                pooled[f] = float((obs.sum() + k) / (exp.sum() + k)) if k > 0 else 1.0
            else:
                # Median item: the traffic every retail item gets, untouched by the few items people stock up on.
                enough = exp >= 5
                pooled[f] = float((obs[enough] / exp[enough]).median()) if enough.sum() >= 10 else 1.0
            prior = np.maximum(PRIOR_DAYS[channel] * base, 1.0)
            out[f] = ((obs + prior * pooled[f]) / (exp + prior)).clip(lower=0.2)
        POOLED_LIFTS[(channel, str(cutoff.date()))] = pooled
        return pd.DataFrame(out, index=skus)

    catx = cat.set_index("sku_code").reindex(skus)
    supx = sup.set_index("supplier")
    static = pd.DataFrame({
        "is_trade": int(channel == "trade"),
        "category_code": catx.category.astype("category").cat.codes.to_numpy(),
        "shelf_life_days": catx.shelf_life_days.to_numpy(),
        "chilled": catx.chilled.eq("yes").astype(int).to_numpy(),
        "by_weight": catx.sold_by_weight.eq("yes").astype(int).to_numpy(),
        "festival_only": catx.festival_only.notna().astype(int).to_numpy(),
        "lead_days": catx.supplier.map(supx.lead_days).fillna(3).to_numpy(),
        "log_price": np.log(catx.price_rm.to_numpy()),
    })

    rows = []
    for oi in range(2, n_full):                        # origin = last month whose data is known
        o = months[oi]
        cutoff = o.to_timestamp(how="end").normalize()
        L = lifts_at(cutoff)
        mult_hist = np.ones((len(skus), oi + 1))
        for k in range(oi + 1):
            mult_hist[:, k] = 1 + ((L - 1) * fest_frac.loc[months[k]].to_numpy()).sum(axis=1)
        base = rate[:, :oi + 1] / mult_hist             # de-festivalised daily rate of each past month
        last56 = dd[(dd.date > cutoff - pd.Timedelta(days=56)) & (dd.date <= cutoff)].groupby("sku").u.mean()
        last56 = last56.reindex(skus).fillna(0).to_numpy()

        def roll(a, n):
            return np.nanmean(a[:, max(0, oi - n + 1):oi + 1], axis=1)
        r3, r6, r12 = roll(base, 3), roll(base, 6), roll(base, 12)
        # The channel's growth: log-linear slope of the shop's de-festivalised daily units over the last 12 months.
        # The 12-month mean sits (n-1)/2 months behind the origin, so it lags growth by that much + h.
        n12 = min(12, oi + 1)
        shop = np.log(np.maximum(np.nansum(base[:, oi - n12 + 1:oi + 1], axis=0), 1e-6))
        xs = np.arange(n12) - (n12 - 1) / 2
        g_slope = float((shop * xs).sum() / (xs ** 2).sum()) if n12 >= 6 else 0.0
        yoy = (r3 / np.maximum(np.nanmean(base[:, oi - 14:oi - 11], axis=1), 1e-6)) if oi >= 14 else np.full(len(skus), np.nan)
        seg = np.log1p(np.clip(base[:, max(0, oi - 5):oi + 1], 0, None))
        x = np.arange(seg.shape[1]) - (seg.shape[1] - 1) / 2
        slope = (seg * x).sum(axis=1) / max((x ** 2).sum(), 1e-9)
        share6 = np.nansum(TR[:, max(0, oi - 5):oi + 1], axis=1) / np.maximum(np.nansum(ALL[:, max(0, oi - 5):oi + 1], axis=1), 1e-9)
        price_rel = P[:, oi] / np.nanmean(P[:, max(0, oi - 11):oi + 1], axis=1)
        for h in (1, 2):
            ti = oi + h
            t = months[ti]
            fr_t = fest_frac.loc[t]
            mult_t = 1 + ((L - 1) * fr_t.to_numpy()).sum(axis=1)
            lag12 = rate[:, ti - 12] if 0 <= ti - 12 <= oi else np.full(len(skus), np.nan)
            trend = float(np.clip(math.exp(g_slope * ((n12 - 1) / 2 + h)), 0.85, 1.25))
            feat = pd.DataFrame({
                "sku": skus, "channel": channel, "origin": str(o), "target": str(t), "h": h,
                "y": U[:, ti] if ti < n_full else np.nan,
                "open_days_t": open_days[t],
                "base_lag1": base[:, oi], "base_lag2": base[:, oi - 1], "base_lag3": base[:, oi - 2],
                "base_roll3": r3, "base_roll6": r6, "base_roll12": r12,
                "rate_lag1": rate[:, oi], "rate_last56": last56,
                "other_channel_roll3": np.nanmean((TR if channel == "retail" else RT)[:, max(0, oi - 2):oi + 1], axis=1) / OD[oi],
                "cv6": np.nanstd(base[:, max(0, oi - 5):oi + 1], axis=1) / np.maximum(r6, 1e-6),
                "nonzero12": np.mean(U[:, max(0, oi - 11):oi + 1] > 0, axis=1),
                "lag12_rate": lag12, "yoy": yoy, "slope6": slope, "trade_share6": share6,
                "trend_12m": trend,
                "fest_mult_t": mult_t, "fest_mult_origin": mult_hist[:, oi],
                **{f"lift_{f}": L[f].to_numpy() for f in FESTIVALS},
                **{f"days_{f}_t": np.full(len(skus), fr_t[f] * t.days_in_month) for f in FESTIVALS},
                "month_sin": math.sin(2 * math.pi * t.month / 12), "month_cos": math.cos(2 * math.pi * t.month / 12),
                "price_rel": price_rel,
            })
            rows.append(pd.concat([feat, static], axis=1))
    X = pd.concat(rows, ignore_index=True)
    X["target_p"] = pd.PeriodIndex(X.target, freq="M")
    X["origin_p"] = pd.PeriodIndex(X.origin, freq="M")
    return X


FEATURES: list[str] = []
KEYS = ["sku", "origin", "target", "h"]


def component_matrix(X: pd.DataFrame) -> pd.DataFrame:
    """Candidate forecasts (units in the target month) that the weighted model mixes. All carry the item's
    festival multiplier for the target month, except the same-month-last-year one, which has it built in, and
    festival_extra, which is only the uplift (0 outside festival windows)."""
    od, mult = X.open_days_t, X.fest_mult_t
    snaive = (X.lag12_rate * X.yoy.clip(0.7, 1.5).fillna(1.0)).fillna(X.base_roll3 * mult)
    return pd.DataFrame({
        "last_month": X.base_lag1 * mult * od,
        "avg_3m": X.base_roll3 * mult * od,
        "avg_6m": X.base_roll6 * mult * od,
        "avg_12m": X.base_roll12 * mult * od,
        "avg_12m_trend": X.base_roll12 * X.trend_12m * mult * od,
        # The festival part alone, so the weights can scale the uplift separately from the level: the backtest
        # showed every festive month under-forecast while ordinary months were not.
        "festival_extra": X.base_roll12 * (mult - 1).clip(lower=0) * od,
        "same_month_last_year": snaive * od,
    }).fillna(0).clip(lower=0)


def fit_weights(X: pd.DataFrame) -> dict[str, pd.Series]:
    """Per channel, non-negative weights that minimise total absolute error (= WAPE) — a linear programme."""
    out = {}
    for ch, g in X.groupby("channel"):
        C = component_matrix(g)
        n, k = C.shape
        I, Cs = identity(n, format="csr"), csr_matrix(C.to_numpy())
        A = vstack([hstack([Cs, -I]), hstack([-Cs, -I])]).tocsr()
        y = g.y.to_numpy()
        res = linprog(np.r_[np.zeros(k), np.ones(n)], A_ub=A, b_ub=np.r_[y, -y], bounds=[(0, None)] * (k + n),
                      method="highs")
        out[ch] = pd.Series(res.x[:k], index=C.columns)
    return out


def predict_weighted(W, X):
    pred = pd.Series(0.0, index=X.index)
    for ch, g in X.groupby("channel"):
        pred.loc[g.index] = component_matrix(g).to_numpy() @ W[ch].to_numpy()
    return pred


# ----------------------------------------------------------------------------- 4 backtest
BASELINES = {
    "naive_last_month": lambda X: X.rate_lag1 * X.open_days_t,
    "mean_56d_no_uplift": lambda X: X.rate_last56 * X.open_days_t,
    "moving_avg_3m": lambda X: X.base_roll3 * X.fest_mult_origin * X.open_days_t,
    "seasonal_naive": lambda X: (X.lag12_rate * X.yoy.clip(0.7, 1.5).fillna(1)).fillna(X.rate_lag1) * X.open_days_t,
}
GRID = [dict(learning_rate=lr, max_leaf_nodes=ln, min_samples_leaf=ms, l2_regularization=l2, max_iter=300)
        for lr in (0.04, 0.08) for ln in (15, 31) for ms in (20, 60) for l2 in (0.0, 1.0)]
if os.environ.get("QUICK"):
    GRID = GRID[:2]
METHODS = list(BASELINES) + ["weighted", "gbm", "blend"]


def gbm_matrix(X):
    """Trees split on a sentinel as well as on NaN, and early origins have whole columns missing (no lag12 yet)."""
    return X[FEATURES].replace([np.inf, -np.inf], np.nan).fillna(-1.0)


def fit_gbm(X: pd.DataFrame, params: dict):
    model = HistGradientBoostingRegressor(loss="poisson", random_state=SEED,
                                          categorical_features=[FEATURES.index(c) for c in CAT_COLS], **params)
    model.fit(gbm_matrix(X), (X.y / X.open_days_t).clip(lower=0))   # a daily rate: months differ in open days
    return model


def predict_gbm(model, X):
    return pd.Series(model.predict(gbm_matrix(X)) * X.open_days_t.to_numpy(), index=X.index)


def wape(y, f):
    return float(np.abs(y - f).sum() / np.abs(y).sum())


def bias(y, f):
    return float((f - y).sum() / np.abs(y).sum())


def backtest(X: pd.DataFrame):
    """Expanding window, rolling origin. Every model for origin o is trained on rows whose target <= o."""
    known = X[X.y.notna()]
    preds = []
    for o in sorted(known.origin_p.unique()):
        if o < LAST - 15:
            continue
        train, test = known[known.target_p <= o], known[known.origin_p == o]
        p = test[KEYS + ["channel", "y"]].copy()
        for name, fn in BASELINES.items():
            p[name] = fn(test).clip(lower=0).fillna(0).to_numpy()
        W = fit_weights(train)
        p["weighted"] = predict_weighted(W, test).to_numpy()
        for gi, params in enumerate(GRID):
            p[f"gbm_{gi}"] = predict_gbm(fit_gbm(train, params), test).to_numpy()
        preds.append(p)
        print(f"  origin {o}: {len(train)} training rows; weights retail {W['retail'].round(2).to_dict()} "
              f"trade {W['trade'].round(2).to_dict()}")
    P = pd.concat(preds, ignore_index=True)
    # Validation = the first 6 target months (tuning and blend weights), test = the last 9 (never tuned on).
    P["period"] = np.where(pd.PeriodIndex(P.target, freq="M") <= LAST - 9, "validation", "test")
    return P


def totals(P: pd.DataFrame) -> pd.DataFrame:
    """Retail + trade per item: what is bought is the total."""
    cols = [c for c in P.columns if c not in KEYS + ["channel", "period"]]
    return P.groupby(KEYS + ["period"], as_index=False)[cols].sum()


def choose(P: pd.DataFrame, T: pd.DataFrame):
    v = T[T.period == "validation"]
    scores = {gi: wape(v.y, v[f"gbm_{gi}"]) for gi in range(len(GRID))}
    best = min(scores, key=scores.get)
    for D in (P, T):
        D["gbm"] = D[f"gbm_{best}"]
    v = T[T.period == "validation"]
    bs = {float(b): wape(v.y, b * v.gbm + (1 - b) * v.weighted) for b in np.round(np.arange(0, 1.01, 0.1), 1)}
    beta = min(bs, key=bs.get)
    for D in (P, T):
        D["blend"] = beta * D.gbm + (1 - beta) * D.weighted
    LOG["gbm_grid_validation_wape"] = {str(GRID[k]): round(sc, 4) for k, sc in sorted(scores.items(), key=lambda x: x[1])}
    LOG["gbm_best_params"] = GRID[best]
    LOG["blend_beta_gbm"] = beta
    LOG["blend_validation_wape_by_beta"] = {str(b): round(sc, 4) for b, sc in bs.items()}
    return GRID[best], beta


def score_table(P: pd.DataFrame, T: pd.DataFrame, cost: pd.Series) -> pd.DataFrame:
    rows = []
    T = T.assign(unit_cost=T.sku.map(cost))

    def add(label, h, g, level="total"):
        for mth in METHODS:
            rows.append({"period": label, "h": h, "level": level, "method": mth, "wape": wape(g.y, g[mth]),
                         "bias": bias(g.y, g[mth]),
                         **({"wape_rm": wape(g.y * g.unit_cost, g[mth] * g.unit_cost)} if "unit_cost" in g else {})})
    for (period, h), g in T.groupby(["period", "h"]):
        add(period, h, g)
    for (period, h, ch), g in P.groupby(["period", "h", "channel"]):
        add(period, h, g, ch)
    # Dress rehearsal: the same calendar month a year earlier, forecast from the same point (2 months ahead).
    rt = str(LAST + 2 - 12)
    add(f"rehearsal_{rt}", 2, T[(T.target == rt) & (T.h == 2)])
    add(f"rehearsal_{rt}", 2, P[(P.target == rt) & (P.h == 2) & (P.channel == "retail")], "retail")
    return pd.DataFrame(rows)


def festive_months(weeks: dict[str, int]) -> set[str]:
    """Months with at least half their days inside a festival window: their errors are larger (trade spikes)."""
    cal = window_days(weeks)
    share = (cal[list(FESTIVALS)].sum(axis=1) > 0).groupby(cal.index.to_period("M")).mean()
    return {str(m) for m in share[share >= 0.5].index}


def quantile_model(T: pd.DataFrame, cls: pd.DataFrame, festive: set[str]):
    """Scaled residual z = (y - f) / sqrt(f + 1) per demand class and festive/ordinary month ->
    P80/P90/P95 = f + z_q * sqrt(f + 1). A group with fewer than 40 residuals uses its demand class alone.
    Calibrated on validation months, coverage checked on test months, then refitted on both."""
    c = cls.set_index("sku")["class"]
    T = T.assign(cls=T.sku.map(c), fest=T.target.isin(festive), z=(T.y - T.blend) / np.sqrt(T.blend.clip(lower=0) + 1))
    qs = [0.8, 0.9, 0.95]

    def table(D):
        by_cls = D.groupby("cls").z.quantile(qs).unstack()
        by_both = D.groupby(["cls", "fest"]).z.quantile(qs).unstack()
        n = D.groupby(["cls", "fest"]).size()
        return by_cls, by_both[n.reindex(by_both.index) >= 40]

    def z_for(tab, cl, fe, q, D):
        by_cls, by_both = tab
        if (cl, fe) in by_both.index:
            return by_both.loc[(cl, fe), q]
        return by_cls.loc[cl, q] if cl in by_cls.index else D.z.quantile(q)

    v, t = T[T.period == "validation"], T[T.period == "test"]
    tv = table(v)
    cover = {}
    for q in qs:
        zz = np.array([z_for(tv, cl, fe, q, v) for cl, fe in zip(t.cls, t.fest)])
        hit = t.y <= t.blend + zz * np.sqrt(t.blend.clip(lower=0) + 1)
        cover[str(q)] = float(hit.mean())
    LOG["quantile_coverage_on_test"] = cover
    tab = table(T)
    flat = pd.concat([tab[0].assign(month="any").set_index("month", append=True),
                      tab[1].rename(index={True: "festive", False: "ordinary"}, level=1).rename_axis(["cls", "month"])])
    return lambda cl, fe, q: z_for(tab, cl, fe, q, T), flat


# ----------------------------------------------------------------------------- 5/6 forecast + plan
def importance(known, params):
    """Permutation importance on the last 6 known months, with the model refitted without them."""
    hold = known[known.target_p >= LAST - 5]
    model = fit_gbm(known[known.target_p < LAST - 5], params)
    pi = permutation_importance(model, gbm_matrix(hold), (hold.y / hold.open_days_t).clip(lower=0), n_repeats=8,
                                random_state=SEED, scoring="neg_mean_poisson_deviance")
    imp = pd.Series(pi.importances_mean, index=FEATURES).sort_values(ascending=False)
    imp.to_csv(OUT / "feature_importance.csv", header=["importance"])
    fig, ax = plt.subplots(figsize=(7, 6))
    top = imp.head(20)[::-1]
    ax.barh(top.index, top.values, color=SLOTS[0])
    ax.set_title("Gradient boosting: permutation importance (Poisson deviance)", loc="left")
    fig.tight_layout(); fig.savefig(FIG / "09_feature_importance.png"); plt.close(fig)
    return imp


def plan(X, params, beta, zq, cat, sup, abc, cls, pack_cost, festive):
    known = X[X.y.notna()]
    W = fit_weights(known)
    gbm = fit_gbm(known, params)
    LOG["final_weights"] = {ch: w.round(4).to_dict() for ch, w in W.items()}
    imp = importance(known, params)
    fig, ax = plt.subplots(1, 2, figsize=(9, 2.8), sharey=True)
    for a, ch in zip(ax, CHANNELS):
        a.barh(W[ch].index[::-1], W[ch].values[::-1], color=SLOTS[0]); a.set_title(f"{ch}: learned weights", loc="left")
        for yv, xv in enumerate(W[ch].values[::-1]):
            a.text(xv + 0.02, yv, f"{xv:.2f}", va="center", fontsize=7)
    fig.tight_layout(); fig.savefig(FIG / "10_weights.png"); plt.close(fig)

    F = X[X.origin == str(LAST)].copy()
    F["weighted"] = predict_weighted(W, F)
    F["gbm"] = predict_gbm(gbm, F)
    F["p50"] = (beta * F.gbm + (1 - beta) * F.weighted).clip(lower=0)
    F[KEYS + ["channel", "weighted", "gbm", "p50", "fest_mult_t"]].round(3).to_csv(
        OUT / f"forecast_by_channel_{LAST + 1}_{LAST + 2}.csv", index=False)
    T = F.groupby(["sku", "target"], as_index=False)[["p50", "weighted", "gbm"]].sum()
    T["retail_p50"] = F[F.channel == "retail"].set_index(["sku", "target"]).p50.reindex(
        pd.MultiIndex.from_frame(T[["sku", "target"]])).to_numpy()
    T = explode_bundles(T, cat)
    retail_mult = F[F.channel == "retail"].set_index(["sku", "target"]).fest_mult_t
    T["retail_fest_mult"] = retail_mult.reindex(pd.MultiIndex.from_frame(T[["sku", "target"]])).to_numpy()
    T["cls"] = T.sku.map(cls.set_index("sku")["class"])
    T["abc"] = T.sku.map(abc)
    T["service"] = T.abc.map(SERVICE)
    # Month-level buffer at the item's service level: z_q from out-of-sample residuals of its demand class.
    T["z"] = [zq(c, tg in festive, s) for c, tg, s in zip(T.cls, T.target, T.service)]
    T["buffer_month"] = T.z.clip(lower=0) * np.sqrt(T.p50 + 1)
    # sqrt(p50 + 1) keeps about one unit of buffer when nothing is expected: an item out of season (mooncake
    # moulds in January) would get a box for it. Under half a unit expected, there is no safety stock.
    T.loc[T.p50 < MIN_P50_FOR_SAFETY, "buffer_month"] = 0.0
    catx, supx = cat.set_index("sku_code"), sup.set_index("supplier")
    cycle = (supx.order_cycle_days if "order_cycle_days" in supx else
             pd.read_csv(DATA / "setup" / "suppliers.csv").set_index("supplier").order_cycle_days)
    T["supplier"] = T.sku.map(catx.supplier)
    T["lead_days"] = T.supplier.map(supx.lead_days).fillna(DEFAULT_LEAD)
    T["cycle_days"] = T.supplier.map(cycle).fillna(DEFAULT_CYCLE)
    month_days = pd.PeriodIndex(T.target, freq="M").days_in_month.to_numpy()
    # Safety stock only has to cover the uncertainty until the next delivery can arrive: lead time + cycle.
    T["cover_days"] = T.lead_days + T.cycle_days
    T["safety_stock"] = T.buffer_month * np.sqrt(np.minimum(T.cover_days / month_days, 1.0))
    T["order_up_to"] = T.p50 * T.cover_days / month_days + T.safety_stock
    T.round(3).to_csv(OUT / f"forecast_{LAST + 1}_{LAST + 2}.csv", index=False)
    tm, nm = LAST + 2, LAST + 1
    jan = T[T.target == str(tm)].copy()
    dec = T[T.target == str(nm)].set_index("sku")
    actual = known[known.h == 1].groupby(["sku", "target"]).y.sum()      # each month once (h=1 rows)
    for c in ("product", "category", "pack_units", "pack_label", "shelf_life_days"):
        jan[c] = jan.sku.map(catx[c])
    jan["next_month_p50"] = jan.sku.map(dec.p50)
    jan["actual_1y_ago"] = [actual.get((s, str(tm - 12)), np.nan) for s in jan.sku]
    jan["actual_2y_ago"] = [actual.get((s, str(tm - 24)), np.nan) for s in jan.sku]
    days = tm.days_in_month
    jan["on_hand_jan1"] = 0.0           # unknown here: `npm run forecast -- plan` subtracts the stock ledger
    jan["buy_units"] = (jan.p50 + jan.safety_stock - jan.on_hand_jan1).clip(lower=0)
    jan["pack_units"] = jan.pack_units.fillna(1).clip(lower=1)
    jan["packs"], jan["small_need"] = round_to_packs(jan.buy_units, jan.pack_units)
    jan["orders_in_jan"] = np.ceil(days / jan.cycle_days).astype(int)
    first = (jan.order_up_to - jan.on_hand_jan1).clip(lower=0)
    jan["first_order_packs"] = np.minimum(np.ceil(first / jan.pack_units - 1e-9), jan.packs).astype(int)
    jan["order_units"] = jan.packs * jan.pack_units
    jan["pack_cost_rm"] = jan.sku.map(pack_cost)
    jan["order_cost_rm"] = jan.packs * jan.pack_cost_rm
    jan["p50_cost_rm"] = jan.p50 * jan.pack_cost_rm / jan.pack_units
    jan["first_order_by"] = (tm.to_timestamp() - pd.to_timedelta(jan.lead_days, unit="D")).dt.strftime("%Y-%m-%d")
    jan["why"] = [why(row) for _, row in jan.iterrows()]
    # For the database (npm run forecast -- load): both months, one line per product.
    both = T.copy()
    both["product"] = both.sku.map(catx["product"])
    reason = dict(zip(jan.sku, [why(row, packs=False) for _, row in jan.iterrows()]))   # what to buy is not stored
    both["why"] = [reason.get(s, f"expect {p:.0f} (retail {r:.0f}); safety {ss:.0f}") if t == str(tm) else
                   f"expect {p:.0f} (retail {r:.0f}); safety {ss:.0f} for {int(c)} days cover"
                   for s, t, p, r, ss, c in zip(both.sku, both.target, both.p50, both.retail_p50, both.safety_stock, both.cover_days)]
    both["retail_p50"] = np.minimum(both.retail_p50.fillna(0), both.p50)
    # A bundle made in the shop gets a line of 0 that says why: the database keeps each product's newest line,
    # so leaving the bundle out would bring back what an older run said about it.
    made = [{"product": x["bundle"], "month": mth, "p50": 0.0, "retail_p50": 0.0, "safety_stock": 0.0, "order_up_to": 0.0,
             "service_level": 0.8, "why": "made in the shop from " + " + ".join(q.replace("SMP-", "") for q in x["parts"])
             + ": bought as its parts"} for x in LOG.get("bundles_made_in_shop", []) for mth in (str(nm), str(tm))]
    pd.concat([both.rename(columns={"target": "month", "service": "service_level"})[
        ["product", "month", "p50", "retail_p50", "safety_stock", "order_up_to", "service_level", "why"]], pd.DataFrame(made)],
        ignore_index=True).round(3).to_csv(OUT / "db_forecast_lines.csv", index=False)
    cols = ["sku", "product", "category", "supplier", "abc", "cls", "p50", "retail_p50", "retail_fest_mult",
            "next_month_p50", "actual_1y_ago", "actual_2y_ago", "service", "lead_days", "cycle_days", "safety_stock",
            "order_up_to", "on_hand_jan1", "buy_units", "small_need", "pack_label", "pack_units", "packs", "orders_in_jan",
            "first_order_packs", "first_order_by", "order_units", "pack_cost_rm", "p50_cost_rm", "order_cost_rm", "why"]
    jan = jan[cols].sort_values(["supplier", "order_cost_rm"], ascending=[True, False])
    jan.round(2).to_csv(OUT / f"purchase_plan_{tm}.csv", index=False)
    by_sup = jan.groupby("supplier").agg(items=("sku", "size"), packs=("packs", "sum"), p50_cost_rm=("p50_cost_rm", "sum"),
                                         cost_rm=("order_cost_rm", "sum"), first_order_by=("first_order_by", "min"),
                                         orders_in_jan=("orders_in_jan", "max"))
    by_sup = by_sup.join(supx[[c for c in ("lead_days", "order_cycle", "minimum_order_rm", "free_delivery_above_rm") if c in supx]])
    by_sup["avg_order_rm"] = by_sup.cost_rm / by_sup.orders_in_jan
    if "minimum_order_rm" in by_sup:
        by_sup["each_order_meets_minimum"] = by_sup.avg_order_rm >= by_sup.minimum_order_rm
    by_sup.round(2).to_csv(OUT / f"purchase_by_supplier_{tm}.csv")
    return jan, by_sup, imp, W


def why(row, packs=True) -> str:
    parts = [f"expect {row.p50:.0f} (retail {row.retail_p50:.0f})"]
    if isinstance(row.get("bundle_note"), str):
        parts.append(row.bundle_note)
    if row.retail_fest_mult > 1.1:
        parts.append(f"retail x{row.retail_fest_mult:.2f} for festival buying")
    if row.p50 < MIN_P50_FOR_SAFETY:
        parts.append("out of season: no safety stock")
    if not np.isnan(row.actual_1y_ago):
        parts.append(f"{LAST + 2 - 12} sold {row.actual_1y_ago:.0f}")
    parts.append(f"+ safety {row.safety_stock:.0f} ({int(row.service * 100)}% service, {row.abc}/{row.cls}, "
                 f"{row.lead_days:.0f}+{row.cycle_days:.0f} days cover)")
    if packs and row.small_need:
        parts.append(f"needs {row.buy_units:.0f} of a {row.pack_label}: no pack, buy one only if a customer asks")
    elif packs:
        parts.append(f"{row.packs} x {row.pack_label} over {row.orders_in_jan} orders")
    return "; ".join(parts)


def round_to_packs(buy: pd.Series, pack: pd.Series) -> tuple[pd.Series, pd.Series]:
    """Whole packs, rounded up; but a need under SMALL_NEED_SHARE of a pack buys none (the pack would last four
    months or more) and is flagged instead. The app's buyPlan applies the same rule to the live stock."""
    small = (buy > 0) & (pack > 1) & (buy < SMALL_NEED_SHARE * pack)
    packs = np.where(small | (buy <= 0), 0, np.ceil(buy / pack - 1e-9)).astype(int)
    return pd.Series(packs, index=buy.index), small


def explode_bundles(T: pd.DataFrame, cat: pd.DataFrame) -> pd.DataFrame:
    """A bundle made in the shop ("Kuih Bangkit Set (mould + tapioca 1 kg)") is not bought: its forecast is added
    to the items it is made of, and the bundle leaves the plan. A part is the one non-bundle item whose name holds
    every word of the part, preferring the one sharing most words with the bundle's name."""
    # A bundle: category "Bundles", or (the shop's database has no categories) a name listing its parts as
    # "(part + part)". It is only treated as one when every part is found among the other items.
    named = cat["product"].str.contains(r"\([^)]*\+[^)]*\)", regex=True)
    is_bundle = cat.category.eq("Bundles") | named
    bundles = cat[is_bundle]
    items = cat[~is_bundle]
    names = items["product"].str.lower()
    T = T.copy()
    T["bundle_note"] = None
    made = []
    for _, b in bundles.iterrows():
        inside = re.search(r"\(([^)]*)\)", b["product"])
        if not inside:
            continue
        stem = set(re.findall(r"[a-z]+", b["product"].split("(")[0].lower()))
        parts = []
        for part in inside.group(1).split("+"):
            words = re.findall(r"[a-z0-9]+", part.lower())
            hits = items[names.apply(lambda n: all(re.search(rf"\b{w}\b", n) for w in words))]
            if hits.empty:
                parts = []
                break
            best = max(hits.itertuples(), key=lambda h: len(stem & set(re.findall(r"[a-z]+", h.product.lower()))))
            parts.append(best.sku_code)
        if not parts:
            continue
        made.append({"bundle": b["product"], "parts": [cat.set_index("sku_code").loc[s, "product"] for s in parts]})
        for target, g in T[T.sku == b.sku_code].groupby("target"):
            add = g[["p50", "weighted", "gbm", "retail_p50"]].sum()
            for s in parts:
                k = (T.sku == s) & (T.target == target)
                T.loc[k, ["p50", "weighted", "gbm", "retail_p50"]] += add.to_numpy()
                T.loc[k, "bundle_note"] = f"incl. {add.p50:.0f} for {b['product'].replace('SMP-', '')} (made in the shop)"
        T = T[T.sku != b.sku_code]
    LOG["bundles_made_in_shop"] = made
    return T.reset_index(drop=True)


def truth_check(X, weeks):
    """Grade (never fit) against the generator's planted values in manifest.json."""
    m = json.loads((DATA / "manifest.json").read_text(encoding="utf-8"))
    cat = pd.read_csv(DATA / "catalogue.csv")
    L = X[(X.origin == str(LAST)) & (X.channel == "retail")].drop_duplicates("sku").set_index("sku")
    rows = []
    for f in ("cny", "raya", "christmas", "deepavali", "mid-autumn"):
        win = m["parameters"]["festivalWindows"][f]
        for u in win["uplift"]:
            key = u["items"].lower().replace(" (weighed)", "").replace(" (bundle)", "")
            for a, b in (("moulds", "mould"), ("jars", "jar"), ("nuts", "nut"), ("seeds", "seed"), ("colours", "colour"),
                         ("slices", "slice"), ("nibs", "nib"), ("cranberries", "cranberr"), ("walnuts", "walnut"),
                         ("raisins", "raisin")):
                key = key.replace(a, b)
            hits = cat[cat["product"].str.lower().str.contains(key, regex=False)]
            for _, c in hits.iterrows():
                rows.append({"festival": f, "planted_item": u["items"], "planted_retail_factor": u["factor"] * win["traffic"],
                             "sku": c.sku_code, "product": c["product"], "learned_retail_lift": float(L.loc[c.sku_code, f"lift_{f}"])})
    t = pd.DataFrame(rows)
    t.to_csv(OUT / "truth_check_festival_lifts.csv", index=False)
    so_planted = m["parameters"]["stockOuts"]
    found = LOG["stockout_runs"]

    def overlaps(p):
        return any(r["from"] <= p["to"] and r["to"] >= p["from"] for r in found)
    LOG["truth_check"] = {
        "window_weeks_measured": weeks,
        "window_weeks_planted": {k: v["weeksBefore"] for k, v in m["parameters"]["festivalWindows"].items()},
        "stockouts_planted": so_planted,
        "stockouts_planted_found": [overlaps(p) for p in so_planted],
        "stockout_runs_flagged": len(found),
        "stockout_precision": sum(any(r["from"] <= p["to"] and r["to"] >= p["from"] for p in so_planted) for r in found) / max(len(found), 1),
        "stockout_recall": sum(overlaps(p) for p in so_planted) / max(len(so_planted), 1),
        "lift_matched_items": len(t),
        "lift_spearman": float(t[["planted_retail_factor", "learned_retail_lift"]].corr(method="spearman").iloc[0, 1]) if len(t) > 3 else None,
        "planted_trade_share_of_receipts": m["counts"]["tradeReceipts"] / m["counts"]["receipts"],
        "found_trade_receipts": LOG["trade_receipts"], "planted_trade_receipts": m["counts"]["tradeReceipts"],
    }


def fig_backtest(T, S, cat):
    t = S[(S.period == "test") & (S.level == "total")].pivot_table(index="method", columns="h", values="wape").sort_values(2)
    fig, ax = plt.subplots(figsize=(7, 3.4))
    t.plot.barh(ax=ax, color=SLOTS[:2], edgecolor="white")
    ax.set_xlabel("WAPE, test months Mar–Nov 2026 (lower is better)")
    ax.legend(["1 month ahead", "2 months ahead"], frameon=False, fontsize=7); ax.set_title("Backtest", loc="left")
    fig.tight_layout(); fig.savefig(FIG / "08_backtest_wape.png"); plt.close(fig)
    rt = str(LAST + 2 - 12)
    jan = T[(T.target == rt) & (T.h == 2)].copy()
    jan["product"] = jan.sku.map(cat.set_index("sku_code")["product"])
    top = jan.sort_values("y", ascending=False).head(15).iloc[::-1]
    fig, ax = plt.subplots(figsize=(8, 5))
    yy = np.arange(len(top))
    ax.barh(yy, top.y, color="#e3e3e3", label=f"actual {rt}")
    ax.scatter(top.blend, yy, color=SLOTS[0], s=40, zorder=3, edgecolor="white", label=f"new forecast (made end {LAST - 12})")
    ax.scatter(top.mean_56d_no_uplift, yy, color=SLOTS[1], s=40, marker="D", zorder=3, edgecolor="white",
               label="56-day mean (the app's level, without its festival uplift)")
    ax.set_yticks(yy, [p.replace("SMP-", "")[:40] for p in top["product"]], fontsize=7)
    ax.legend(frameon=False, fontsize=7); ax.set_title(f"Dress rehearsal: {rt}, forecast 2 months ahead from {LAST - 12}", loc="left")
    fig.tight_layout(); fig.savefig(FIG / "11_rehearsal_jan2026.png"); plt.close(fig)


# ----------------------------------------------------------------------------- main
def newest_costs(costs: pd.DataFrame) -> pd.DataFrame:
    """The newest cost row per item. Items are priced in different months (the database exports each item's last
    quote), so keeping only the newest month overall would drop every item not quoted that month."""
    return costs.sort_values("month", kind="stable").groupby("sku_code").tail(1).set_index("sku_code")


def save_log():
    (OUT / "run_log.json").write_text(json.dumps(LOG, indent=2, default=str), encoding="utf-8")


def main():
    global FEATURES, DATA, OUT, FIG, LAST
    ap = argparse.ArgumentParser(description="Monthly demand forecast and purchase plan")
    ap.add_argument("--data", type=Path, default=DATA, help="input folder (default data/sample-shop)")
    ap.add_argument("--out", type=Path, default=OUT, help="output folder (default result/demand-forecast/out)")
    a = ap.parse_args()
    DATA, OUT = a.data.resolve(), a.out.resolve()
    FIG = OUT / "figures"
    OUT.mkdir(parents=True, exist_ok=True)
    FIG.mkdir(parents=True, exist_ok=True)
    print("1 clean")
    r, d, cat, sup, price = load_clean()
    last_day = d.date.max()
    LAST = last_day.to_period("M") if (last_day + pd.Timedelta(days=1)).day == 1 else last_day.to_period("M") - 1
    LOG["data"], LOG["as_of"], LOG["last_full_month"] = str(DATA), last_day.strftime("%Y-%m-%d"), str(LAST)
    print(f"  sales to {last_day.date()}: last complete month {LAST}, buying for {LAST + 2}")
    m = monthly_panel(d)
    m.assign(month=m.month.astype(str)).to_csv(OUT / "monthly_panel.csv", index=False)
    d.assign(date=d.date.dt.strftime("%Y-%m-%d")).to_csv(OUT / "daily_clean.csv", index=False)
    print("2 eda")
    weeks, prof = festival_windows(d)
    prof.to_csv(OUT / "festival_window_profile.csv", index=False)
    cls = demand_class(m[m.month <= LAST])
    cls.to_csv(OUT / "demand_classes.csv", index=False)
    abc = eda(r, d, m, cat, weeks, prof, cls)
    print("  festival windows (weeks):", weeks, "| stock-out runs:", len(LOG["stockout_runs"]))
    print("3 features")
    X = pd.concat([build_features(d, m, cat, sup, price, weeks, ch) for ch in CHANNELS], ignore_index=True)
    FEATURES = [c for c in X.columns if c not in KEYS + ["channel", "y", "target_p", "origin_p"]]
    X.drop(columns=["target_p", "origin_p"]).to_csv(OUT / "features.csv", index=False)
    LOG["feature_rows"], LOG["features"] = int(len(X)), FEATURES
    last = newest_costs(pd.read_csv(DATA / "supplier-costs.csv"))
    LOG["cost_months"] = {"items_priced": int(len(last)), "oldest": str(last.month.min()), "newest": str(last.month.max())}
    save_log()
    print("4 backtest")
    cache = OUT / "backtest_cache.pkl"
    if os.environ.get("REUSE_BACKTEST") and cache.exists():
        P = pd.read_pickle(cache)               # same data and features: skip the ~250 refits
        print("  reused", cache.name)
    else:
        P = backtest(X)
        P.to_pickle(cache)
    T = totals(P)
    params, beta = choose(P, T)
    drop = [c for c in P.columns if c.startswith("gbm_")]
    P.drop(columns=drop).to_csv(OUT / "backtest_predictions_by_channel.csv", index=False)
    T.drop(columns=drop).to_csv(OUT / "backtest_predictions.csv", index=False)
    S = score_table(P, T, last.unit_cost_rm)
    S.to_csv(OUT / "backtest_scores.csv", index=False)
    bm = [{"target": tg, "h": h, "period": g.period.iloc[0], "actual": float(g.y.sum()),
           **{f"bias_{mth}": bias(g.y, g[mth]) for mth in ("blend", "weighted", "mean_56d_no_uplift")},
           "trade_bias_blend": bias(P[(P.target == tg) & (P.h == h) & (P.channel == "trade")].y,
                                    P[(P.target == tg) & (P.h == h) & (P.channel == "trade")].blend)}
          for (tg, h), g in T.groupby(["target", "h"])]
    pd.DataFrame(bm).round(4).to_csv(OUT / "backtest_bias_by_month.csv", index=False)
    festive = festive_months(weeks)
    LOG["festive_months"] = sorted(festive)
    zq, zq_table = quantile_model(T, cls, festive)
    zq_table.to_csv(OUT / "residual_quantiles.csv")
    fig_backtest(T, S, cat)
    print("5/6 forecast + plan")
    jan, by_sup, imp, W = plan(X, params, beta, zq, cat, sup, abc, cls, last.pack_cost_rm, festive)
    if (DATA / "manifest.json").exists():
        truth_check(X, weeks)
    LOG["backtest_summary"] = {f"{period} h={h}": {r.method: round(r.wape, 4) for r in g.itertuples()}
                               for (period, h), g in S[S.level == "total"].groupby(["period", "h"])}
    LOG["pooled_festival_lift_at_last_origin"] = {ch: POOLED_LIFTS.get((ch, str(LAST.to_timestamp(how="end").date())))
                                                  for ch in CHANNELS}
    LOG["plan_total_rm"] = float(jan.order_cost_rm.sum())
    LOG["plan_small_need_items"] = int(jan.small_need.sum())
    LOG["plan_p50_cost_rm"] = float(jan.p50_cost_rm.sum())
    LOG["same_month_last_year_cost_rm"] = float((jan.actual_1y_ago * jan.pack_cost_rm / jan.pack_units).sum())
    LOG["plan_total_p50_units"] = float(jan.p50.sum())
    save_log()
    show = S[S.level == "total"].pivot_table(index="method", columns=["period", "h"], values="wape").round(3)
    print(show)
    print(S[S.level == "retail"].pivot_table(index="method", columns=["period", "h"], values="wape").round(3))
    print(by_sup.round(0).to_string())
    if "truth_check" in LOG:
        print(json.dumps(LOG["truth_check"], default=str)[:1500])


if __name__ == "__main__":
    main()
