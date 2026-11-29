# 03: Expiry dates and the use-first list

**What to build:** photographing an expiry label records the expiry date on the Delivery line (illegible -> Staff types it); stock lots carry expiry; the Owner gets a use-first list and usable stock excludes lots that expire before they would be used.

**Blocked by:** 02

**Status:** done (2026-11-28, tests green, mutation-checked)

- [x] Legible label fills expiry; illegible leaves it for Staff
- [x] Use-first list ordered by expiry, flags lots expiring within N days
- [x] Usable stock at a date excludes lots expired by that date
