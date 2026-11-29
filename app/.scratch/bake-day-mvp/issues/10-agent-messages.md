# 10: AI agent prepares order, negotiation and Return messages

**What to build:** for each draft purchase order the agent prepares the order message; for Suppliers that are not Contract Suppliers it prepares a negotiation message citing a cheaper past price; for each requested Return it prepares the claim message; every message comes as a wa.me link with pre-filled text. The system never sends anything.

**Blocked by:** 04, 09

**Status:** done (2026-11-28, npm run check green, mutation-checked)

- [x] No negotiation message for a Contract Supplier
- [x] Negotiation cites the cheapest recent price from another Supplier as evidence
- [x] Links are valid wa.me URLs with URL-encoded text; only the Owner can prepare them
