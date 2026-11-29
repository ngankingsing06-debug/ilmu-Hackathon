# 04: Returns lifecycle and Waste

**What to build:** Return drafts from rejected lines carry photo, quantity, Delivery and remedy; within the Supplier's return window they can be requested, outside it they are not suggested; the Owner moves status requested -> replied -> replaced | credited | refused. Ingredients that go bad in the shop are recorded as Waste (a stock movement), never as a Return.

**Blocked by:** 02

**Status:** done (2026-11-28, tests green, mutation-checked)

- [x] Return not suggested after the return window
- [x] Illegal status transitions are refused
- [x] Waste lowers on-hand stock and is reported with its value
- [x] Only the Owner can request or update a Return
