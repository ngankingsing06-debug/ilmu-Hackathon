# 08: Insights: Substitution, decline, bundles

**What to build:** Substitution (after A sells out, a similar B sells > 1.3x its usual rate in that window, repeated on several days), long-term decline (last 4 weeks vs previous 4, > 15% down, not explained by Sell-outs), bundles (pairs with support >= 2% and lift >= 1.5, top 5).

**Blocked by:** 05

**Status:** done (2026-11-28, npm run check green, mutation-checked)

- [x] Substitution reported only when repeated, not for a single day
- [x] Decline excludes drops caused by Sell-outs
- [x] Bundle support / confidence / lift match a hand-computed basket set
