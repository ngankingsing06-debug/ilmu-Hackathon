"""Real-data check: put UCI Online Retail II (a UK gift-ware wholesaler, Dec 2009 - Dec 2011, CC BY 4.0) in the
pipeline's input layout, so the same pipeline can be backtested on sales nobody generated.

    python result/demand-forecast/uci_prepare.py            # writes result/demand-forecast/uci-input/
    python result/demand-forecast/pipeline.py --data result/demand-forecast/uci-input --out result/demand-forecast/out-uci

Input: data/uci-import-2009-2010/ and data/uci-import/ (Stockvia's import columns, see data/README.md), read-only.
Kept: the TOP_N products by units before SELECT_BEFORE that sold in at least 12 of those 15 months, so the daily
grid stays small and the test months play no part in choosing them. There are no Suppliers, packs or costs in UCI: every item is bought by the unit from "(UCI: none)",
and the cost is taken as 60% of the median selling price only to weigh errors in money. Malaysian festivals do
not apply to a UK shop. Christmas is in the pipeline's calendar, but with two seasons the window detector finds
no window, so the model has to find the season from last year's same month.
"""
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
SRC = [ROOT / "data" / "uci-import-2009-2010", ROOT / "data" / "uci-import"]
OUT = Path(__file__).resolve().parent / "uci-input"
TOP_N = 300
SELECT_BEFORE = "2011-03"   # first test month of the backtest (last full month 2011-11, minus 8)


def main():
    files = sorted(f for d in SRC for f in d.glob("part-*.csv"))
    r = pd.concat([pd.read_csv(f, dtype={"receipt_id": str}) for f in files], ignore_index=True)
    r = r.drop_duplicates()           # the two years overlap on 1-9 Dec 2010
    r["month"] = r.sold_at.str[:7]
    # Chosen on what was known before the first test month (2011-03), so the test months cannot pick the winners.
    seen = r[r.month < SELECT_BEFORE]
    months_sold = seen[seen.quantity > 0].groupby("product").month.nunique()
    units = seen.groupby("product").quantity.sum()
    keep = units[months_sold.reindex(units.index).fillna(0) >= 12].sort_values(ascending=False).head(TOP_N).index
    r = r[r["product"].isin(keep)].copy()
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "receipts").mkdir(exist_ok=True)
    r["customer_type"] = ""
    r["refund_of"] = ""
    r[["receipt_id", "sold_at", "product", "quantity", "unit_price", "customer_type", "refund_of"]].to_csv(
        OUT / "receipts" / "receipts-uci.csv", index=False)
    price = r[r.quantity > 0].groupby("product").unit_price.median()
    cat = pd.DataFrame({"product": list(keep)})
    cat["sku_code"] = [f"U{i:04d}" for i in range(1, len(cat) + 1)]
    cat["category"] = "UCI gift-ware"
    cat["price_rm"] = cat["product"].map(price)
    cat["supplier"] = "(UCI: none)"
    cat["pack_units"] = 1
    cat["pack_label"] = "unit"
    cat.to_csv(OUT / "catalogue.csv", index=False)
    pd.DataFrame([{"supplier": "(UCI: none)", "lead_days": 7, "order_cycle_days": 7}]).to_csv(OUT / "suppliers.csv", index=False)
    pd.DataFrame({"month": "2011-11", "sku_code": cat.sku_code, "unit_cost_rm": (0.6 * cat.price_rm).round(2),
                  "pack_cost_rm": (0.6 * cat.price_rm).round(2)}).to_csv(OUT / "supplier-costs.csv", index=False)
    print(f"{len(keep)} products, {len(r)} lines, {r.receipt_id.nunique()} receipts, {r.sold_at.min()} .. {r.sold_at.max()}")


if __name__ == "__main__":
    main()
