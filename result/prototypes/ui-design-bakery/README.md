# RotiPilot UI mockups — bakery version (PROTOTYPE, throwaway)

> **Superseded 2026-11-29** by `../ui-design-v3/` (direction C). Images moved to `pic/v2-dark-lime/`.

Question: what should the app look like for the bakery plan in `result/企划书.md` (2026-11-28), in the dark + lime style the user approved in v1?

Status: **approved by the user on 2026-11-28** ("use this version for now"). This is the reference design for the real frontend; build from it, don't copy its code (prototype rules). Still open: UI language (EN/Chinese/BM), whether to add a laptop owner view, the design of the photo link page `rotipilot.app/r/<id>`.

Layout decision (from the proposal, not new): mobile-first PWA (§9, ADR-0004), two roles (Owner / Staff, §5 M6), screens ordered by the daily flow (§8). Each image is one step of the day: notes on the left (English), 3 phone screens on the right (English UI).

| Image | Who | Screens | Proposal |
|---|---|---|---|
| `pic/01-staff-morning.png` | Staff | Login (PIN) · Staff home · Bake plan "done as planned" | §5 M2/M6, §8 |
| `pic/02-receive-scan.png` | Staff | Scan invoice · Invoice read vs PO · Photograph goods | §5 M1, §6 |
| `pic/03-receive-confirm.png` | Staff | Check each item · Expiry label · Delivery done + return draft | §6.4, §6.5 |
| `pic/04-owner-evening.png` | Owner | Today summary · Sell-out detail · Insights (trend, decline, bundle) | §5 M3, §7 ①④⑤⑥ |
| `pic/05-owner-plan-orders.png` | Owner | Tomorrow's bake plan · What to buy · Agent drafts | §5 M4/M5, §7 ②③⑦ |
| `pic/06-owner-send-track.png` | Owner | Confirm send · WhatsApp prefilled · Orders & payment status | §5 M5, ADR-0003 |

- Open any HTML by double-clicking; anime.js v4.5.0 (MIT, copied from `skills/frontend/graphics-and-motion/anime.js/dist/bundles/`) animates the phones in. `?static=1` skips motion.
- Shared pieces: `style.css` (design tokens), `kit.js` (icons, phone frame, tab bars, SVG drawings of the invoice, egg tray and cream carton).
- All data is made up and kept consistent across images: Kedai Roti Demo, Mon 30 Nov; Bakers' Mart Trading invoice INV-58213 = RM 426.50; return RT-0012 = 2 eggs + 1 punnet = RM 7.90; kaya roll sold out 2pm, ≈ 50 demand, ~15 missed ≈ RM 40; tomorrow's purchase RM 374.50.
- Design choice to check: WhatsApp `wa.me` links can prefill text only, so photos travel as a link (`rotipilot.app/r/RT-0012`). That link page is not designed yet.
- v1 (restaurant, desktop dashboard) is in `../ui-design/` and `pic/v1-restaurant/`, superseded by this version.
