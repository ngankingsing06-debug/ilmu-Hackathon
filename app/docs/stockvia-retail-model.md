# Stockvia inventory and replenishment

The stock ledger is the authority for inventory. The existing stock-item table remains in place for deliveries, lots, waste, adjustments and supplier orders. A nullable one-to-one SKU link on the POS product connects each sellable package to its ledger item. Phase 1 fixtures and production modules remain available for regression testing.

Each newly accepted POS sale line on or after that SKU's opening-count date produces a single negative movement in the same transaction. Earlier receipts are sales history only. Duplicate imports leave the ledger alone. Changed receipts and refunds require reconciliation with the POS and a controlled stock adjustment. A supplier return at receiving excludes rejected units from stock in the first place. Staff shelf checks record observations without posting adjustments.

The retail forecast uses sales history and documented availability. The purchase module receives demand directly by SKU and date. It retains safety stock, lot expiry, confirmed inbound quantities, supplier pack rounding, prices, approvals and tracking. Replenishment edits never move stock.

Demo quantities are counts of sealed selling packages. A supplier case contains multiple selling packages. Mixed units, weighed sales, customer refund restocking and production deployment policies require team confirmation.

## Team decisions before a real-store rollout

- Align the opening-count date with each shop's POS feed. Confirm pack identifiers, refund and restock rules, and support for bulk goods sold by weight. The demo imports whole sealed selling packs and flags changed receipts without overwriting them.
- Historical sell-outs use seeded availability evidence. After the opening count, a sell-out is inferred only where the ledger ends exactly at zero and the final stock movement is a sale. POS-only history supports sales trends but cannot prove shelf availability.
- Staff shelf checks are observations against display targets. The existing Owner-side ledger adjustment operation remains available to the backend; the demo does not expose a new adjustment form. A rejected supplier pack never enters stock, and the preserved supplier claim workflow tracks its outcome separately.
- Confirm how supplier acknowledgement, partial deliveries and outstanding quantities should work with the original confirmed/sent and received order states. The demo's day, expected deliveries and supplier numbers are sample data. Role selection is a demo entry point.
- Retail receiving uses manual counts, packaging checks and expiry dates. Photos chosen in the browser remain on that device in the demo. The original Vision implementation is retained separately from the retail path.
