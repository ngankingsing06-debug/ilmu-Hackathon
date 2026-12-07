"""Day-by-day inventory simulation (policy_sim.py): a hand-worked case whose stock-out days are known.
Run: python -m pytest result/demand-forecast/tests -q"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import policy_sim as ps  # noqa: E402

# Order-up-to 10, packs of 4, lead 2 days, an order arriving every 5 days (day 1, 6, 11 ...), so orders are placed
# on day 4 and day 9. Worked by hand:
#   day  1  2  3  4  5  6  7  8  9 10
#   in  12  .  .  .  .  8  .  .  .  .     day 1: ceil(10/4) packs = 12; day 4 order: 10 - 3 = 7 -> 2 packs = 8
#   ask  3  3  3  3  0  0  5  5  5  5
#   sold 3  3  3  3  0  0  5  3  0  0     day 9 order: 10 - 0 -> 3 packs = 12, arrives day 11, after the horizon
#   lost 0  0  0  0  0  0  0  2  5  5
#   left 9  6  3  0  0  8  3  0  0  0
DEMAND = np.array([3, 3, 3, 3, 0, 0, 5, 5, 5, 5], dtype=float)


def test_hand_worked_case_runs_out_on_days_8_to_10():
    r = ps.simulate_item(DEMAND, order_up_to=10, pack=4, lead=2, cycle=5)
    assert r["stockout_days"] == [8, 9, 10]
    assert r["sold"] == 20 and r["lost"] == 12
    assert r["end_stock"] == 0
    assert r["received"] == 20                     # 12 opening + 8 on day 6; the day 9 order is still on its way
    assert r["on_order_at_end"] == 12
    assert r["zero_stock_days"] == [4, 5, 8, 9, 10]  # day 5 closes at 0 but nobody asked: not a stock-out day


def test_a_late_supplier_delays_the_delivery_the_order_was_placed_for():
    # Same orders placed (day 4 and day 9) but the supplier takes 4 days: the day 4 order lands on day 8.
    r = ps.simulate_item(DEMAND, order_up_to=10, pack=4, lead=2, cycle=5, actual_lead=4)
    # day 7: 0 on hand, 5 asked -> lost 5; day 8: 8 arrive, 5 sold, 3 left; day 9: 3 sold, 2 lost; day 10: lost 5
    assert r["stockout_days"] == [7, 9, 10]
    assert r["sold"] == 20 and r["lost"] == 12


def test_an_item_the_plan_does_not_stock_loses_every_sale():
    r = ps.simulate_item(np.array([0, 1, 0, 2.0]), order_up_to=0.3, pack=12, lead=10, cycle=30, stocked=False)
    assert r["stockout_days"] == [2, 4]
    assert r["sold"] == 0 and r["received"] == 0


def test_stock_matched_scale_finds_the_multiplier_that_holds_the_same_stock():
    # avg stock of a single item is monotone in its order-up-to level; the search must land on the target.
    def avg_stock(k):
        return ps.simulate_item(DEMAND, order_up_to=10 * k, pack=1, lead=2, cycle=5)["avg_stock"]
    k = ps.match_scale(avg_stock, target=avg_stock(1.5))
    assert abs(avg_stock(k) - avg_stock(1.5)) < 0.05


def test_same_day_delivery_and_missing_pack():
    """Lead 0 (the database allows it): each order is on the shelf the day it is placed; a NaN pack is by the unit."""
    from policy_sim import simulate_item
    r = simulate_item([10] * 30, order_up_to=70, pack=float("nan"), lead=0, cycle=7)
    assert r["lost"] == 0 and r["stockout_days"] == []
    assert r["on_order_at_end"] == 0
