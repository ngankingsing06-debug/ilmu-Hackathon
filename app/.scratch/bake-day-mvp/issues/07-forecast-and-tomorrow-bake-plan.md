# 07: Forecast and tomorrow's Bake Plan

**What to build:** for each product, true demand per past day (Sell-out days corrected by sold / F(T)); forecast = median of the last 4-8 same weekdays x trend (last 2 weeks / previous 2, capped 0.8-1.2) x festive factor; increase only when it sold out early on >= 3 of the last 4 same weekdays, capped at +20%; output tomorrow's Bake Plan with reasons.

**Blocked by:** 06

**Status:** done (2026-11-28, npm run check green, mutation-checked)

- [x] Kaya roll: 35 sold, sold out at 2pm, F(2pm) = 0.7 -> demand 50
- [x] One Sell-out in 4 weeks does not raise the plan; 3 of 4 does, with evidence text
- [x] Trend factor capped to 0.8-1.2; festive factor applied on configured dates
