# 02: Receive a Delivery end to end

**What to build:** Staff start a Delivery for a Supplier, photograph the invoice (lines pre-filled), photograph the goods (AI verdict per line via the vision mock), confirm each line with a Rejected Quantity; Accepted Quantity enters stock, Needs Inspection lines stay out of stock until confirmed, rejected lines produce a Return draft.

**Blocked by:** 01

**Status:** done (2026-11-28, npm run check green, mutation-checked)

- [x] Inspection rules: fresh with confidence >= 0.7 accepted by default; questionable / low confidence / hidden -> Needs Inspection; spoiled -> suggested rejection
- [x] delivered = accepted + rejected is enforced
- [x] On-hand stock rises by Accepted Quantity only
- [x] A Delivery cannot be closed while a line is in Needs Inspection
- [x] Vision parsing survives fenced JSON and rejects malformed replies (S4)
