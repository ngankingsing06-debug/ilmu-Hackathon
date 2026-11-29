Status: ready-for-agent

# Spec: RotiPilot frontend (mobile-first PWA on the existing backend)

Sources: `../result/企划书.md`, `../result/interaction-design.md` (v3.1: state diagrams, P0/P1 in §9), `../result/DESIGN.md` (tokens and components), `../pic/01–07` (approved direction C mockups), ADR-0004 (Next.js + Supabase + Vercel). Written 2026-11-29 by the autorun session (grilling-log Q25: the user asked for the production frontend now, aware of Terms 8.3).

## Problem Statement

The backend can already run one full bakery day (receiving with AI photo inspection, stock, POS import, Bake Plan, forecast, insights, purchase orders, Supplier messages), but nobody can use it: there is no screen. Staff at the back door need to check a Delivery with one hand while the driver waits; the Owner needs to see today's exceptions and send tomorrow's orders from a phone in the evening; judges need a live URL they can try in three minutes without an account and without seeing a real shop's prices.

## Solution

A Next.js (App Router) PWA in the same project as the backend. Every screen is drawn from `DESIGN.md` tokens (black and white; red only for spoiled/reject; amber only for Needs Inspection; English UI). Server code calls the backend only through the `day` module's `openBakery` and the packages' entry points, always as an Actor, so the database decides what Staff may see. The first version runs as the demo store (Roti Kita Bakery seed data, mock Vision, Reset), which is also what judges use; real-shop login comes after the user's backend decisions.

## User Stories

Demo store and roles
1. As a judge, I want to open the URL and pick "I'm the staff" or "I'm the owner" without logging in, so that I can try the product in three minutes.
2. As a judge, I want a black banner on every screen saying "Demo store · sample data · resets every hour", so that I never mistake the data for a real shop.
3. As a judge, I want a "Reset now" link, so that I can start the story again after someone else changed it.
4. As a judge on a desktop browser, I want the phone layout centred at 480 px max, so that I see what Staff see on a phone.
5. As Staff, I want to switch the person on the shared phone ("Not Aina? Switch"), so that my confirmations carry my name.

Staff home and Bake Plan
6. As Staff, I want a home screen with today's Bake Plan total, today's Deliveries and the use-first list, so that I know what to do this morning.
7. As Staff, I want to open today's Bake Plan with every product at its planned number, so that "done as planned" is one tap.
8. As Staff, I want to change only the products that differed, with a stepper whose keys are at least 48 px, so that I can do it with floury hands.
9. As Staff, I want a reason to be required for every change (Ran out of ingredient, Machine problem, Sold out early, Other), so that the Owner knows why.
10. As Staff, I want a 6-second Undo after Done, so that a wrong tap costs nothing.
11. As Staff, I want to mark a use-first ingredient as thrown away with a quantity and a reason, so that Waste is recorded without a form.
12. As Staff, I never want to see a price anywhere, so that supplier prices stay with the Owner.

Receiving (Staff)
13. As Staff, I want to pick today's Delivery from the list, so that the system knows which order it should match.
14. As Staff, I want to take the invoice photo with the phone's own camera or choose it from the gallery, so that it works on every phone.
15. As Staff, I want to skip the invoice when the driver didn't bring one, so that receiving never blocks.
16. As Staff, I want the invoice lines compared with the order, with mismatches in amber and two equal buttons ("5 arrived" / "6 arrived"), so that I count instead of trusting the paper.
17. As Staff, I want Next to stay disabled until every mismatch is chosen, so that I can't skip a check by accident.
18. As Staff, I want to add an item that wasn't on the invoice, so that unexpected goods still enter stock correctly.
19. As Staff, I want to photograph the goods and keep going while the AI checks, so that I don't stand waiting.
20. As Staff, I want each item to show its own state (waiting, checking, ready, failed), so that one slow photo doesn't block the rest.
21. As Staff, I want an item whose AI check failed or timed out to become a manual card, so that I can still finish.
22. As Staff, I want each item card to show the photo, the AI's words and the numbered locations of problems under the photo (no boxes), so that I know where to look.
23. As Staff, I want a spoiled item pre-filled with the AI's Rejected Quantity, so that confirming it is one tap.
24. As Staff, I want Needs Inspection items to have equal Accept and Reject buttons and no default, so that the AI doesn't decide for me.
25. As Staff, I want one random "looks fresh" item per Delivery as a Spot Check whose buttons unlock only after I open the photo, so that I don't tap Accept blindly.
26. As Staff, I want Retake on every card, so that I can replace a bad photo.
27. As Staff, I want a 6-second Undo bar after each decision and a fixed 72 px Next that unlocks when all items are decided, so that the list layout stays fast and safe.
28. As Staff, I want to photograph expiry labels and, when unreadable, pick Today +3 / +7 / +30 or type the date, so that dates get recorded either way.
29. As Staff, I want a summary of arrived / accepted / rejected per item and to choose for each rejected item "Back to driver" or "Claim later", so that returns follow what really happened.
30. As Staff, I want my own operating time shown on the summary, so that the shop can compare with the old way.
31. As Staff, I want my progress kept as a Draft if I leave the flow, so that a phone call doesn't lose the Delivery.

Owner evening
32. As the Owner, I want Today to show exceptions first (Return to send with its window, today's checks, Sell-outs) and the numbers after, so that I act on what matters.
33. As the Owner, I want to upload the POS CSV when there is no sync, so that today's sales are in.
34. As the Owner, I want a Sell-out card that shows the estimated real demand with its formula, so that I trust the raised plan.
35. As the Owner, I want tomorrow's Bake Plan with a reason card for every change and the real consequence of my edit ("Tomorrow: 60 egg tarts · ingredients −RM 3.10"), so that I see what my change does.
36. As the Owner, I want What to buy with the formula on every line (need + buffer − in stock − on the way → packs) and a live total, so that I can check the maths.
37. As the Owner, I want the drafted order, negotiation and return messages, each editable and switchable off, so that I stay in charge of what Suppliers read.
38. As the Owner, I want a confirm sheet listing who gets what and for how much, with no default button, so that nothing leaves by accident.
39. As the Owner, I want each message to open WhatsApp with the text filled in, from my own number, so that suppliers see a normal chat.
40. As the Owner, I want the app to ask "Did that message go out?" when I come back, with Sent / Not sent — try again / Skip this one / Wrong number, so that the order status is true.
41. As the Owner, I want Orders tracking (Sent → Supplier replied → Delivered → Inspected → Paid; returns Sent → Supplier OK/Declined → Credited/replaced), so that I know what is still owed.
42. As the Owner in the demo store, I want "Mark as sent" instead of opening WhatsApp, going straight to the next message, so that judges see the whole flow.

Quality
43. As anyone, I want every state to have text + icon + shape, not colour alone, so that the app works for colour-blind users and in sunlight.
44. As anyone, I want animations off when my phone asks for reduced motion, so that the app respects my settings.

## Implementation Decisions

- **Same project, new top layers.** Next.js App Router is added to the existing `app/` project. Routes and React components live outside `src/packages/` in two top-level areas: the route tree and a UI component area. Backend packages stay deep modules and are imported only through their entry points (existing dependency-cruiser rules already enforce this for "app/root code").
- **One server seam: a `screens` package.** A new deep module turns backend views into the exact data each screen needs, per Actor: `staffScreens(bakery, actor)` and `ownerScreens(bakery, actor)` with functions like `home(today)`, `bakePlan(date)`, `delivery(id)`, `ownerToday(today)`, `whatToBuy(…)`, `drafts(…)`. Server Components and Server Actions call only this package (plus `day` to open the bakery). It is the place every screen rule is tested.
- **Staff types cannot carry prices.** The staff screen types have no price fields at all, and the staff functions read through the Staff Actor, so a price can reach a Staff screen neither by type nor by database (ADR-0003, RLS). A test serialises every staff screen and asserts no `price`, `RM` or `unitPrice` appears.
- **Client components never import backend packages.** A dependency-cruiser rule forbids the UI component area and any `"use client"` module from importing `src/packages/**` except type-only imports from `screens`. Mutations go through Server Actions.
- **Design tokens are the only colours.** One CSS file holds the `DESIGN.md` tokens as CSS variables (including `--red-ink` and `--gray-500`). A check fails if a hex colour appears anywhere else in UI code. Green is not a token.
- **Database for the first version.** The demo store runs on the existing PGlite database with migrations applied, seeded by `demo-bakery`, held in one server-side instance (`dataDir` on disk locally). "Reset now" re-creates it from the seed. Moving to Supabase is a later ticket; the decision on demo isolation (separate demo database vs. per-session schema) is the user's (handoff A1).
- **Demo store, not login, in P0 of this spec.** The entry screen offers the two demo roles. Staff PIN login needs backend columns (`pin_hash`, `failed_attempts`, `locked_until`, registered devices) that are the user's decision; it is a later ticket.
- **Vision.** The demo uses the mock Vision with `DEMO_PHOTOS`; sample photos are picked from a grid. A real camera photo goes to the ILMU adapter only when `ILMU_API_KEY` is set.
- **Per-item AI state lives in the client during a Delivery** (`waiting → checking → done / failed`), with a 15 s timeout per item that turns the card manual.
- **Undo.** Every decision that has an Undo is applied after the 6 s window or reverted inside it; the bar sits above the fixed Next.
- **Components follow `DESIGN.md` §4**: pill buttons (primary 72 px in receiving, 56 px elsewhere; card buttons 56 px), 16 px cards without shadow, chips with icon first, stepper keys ≥ 48 px, bottom sheet with no default button.
- **Libraries** (from `result/research/interaction-tools.md`; each install is recorded in the handoff with size): Next.js, React; later as needed Base UI NumberField and Drawer, sonner, compressorjs. No swipe library, no motion library in P0.
- **Backend gaps found while specifying** (not changed here; listed in the handoff for the user):
  - `receiving.inspectGoods` applies one photo to every open line and clears lines the photo does not show, so one-photo-per-item needs an `inspectLine(lineId, photo)`.
  - `returns` has no `returned_on_delivery`; no `opened_at` / AskSent answer on messages; no extra-batch table; no store of `viewed_photo` / Spot Check; `bake_plans_guard` locks confirmed plans for every role.
  - Until those exist, the UI keeps those states client-side and marks them "not saved yet" in the ticket, never silently.

## Testing Decisions

- A good test checks what a user or a screen sees through a public seam, never component internals or CSS classes.
- **Seam 1 — `screens` (vitest, PGlite + demo seed + mock Vision):** every screen's data for Staff and Owner, including the no-price rule, Bake Plan change reasons, Delivery item states, Spot Check selection, What to buy formulas and totals. Prior art: `src/packages/day/tests/` and `receiving` tests that open a seeded database.
- **Seam 2 — running app (Playwright, 375×812 viewport):** 5–6 hand-written paths from `interaction-design.md` §10.1: Staff bake plan with a change and Undo; full receiving with a rejection, a Needs Inspection item, the Spot Check and an expiry label; Owner Today → plan → buy → drafts → Mark as sent → Tracking; Reset. Each path saves screenshots as verification artefacts.
- **Deterministic guards (part of `npm run check`):** the dependency rule for client code, the token-only colour check, the staff no-price test, typecheck.

## Out of Scope

- Real-shop login (PIN, Owner password, registered devices) — needs backend columns and the user's decision.
- Supabase and Vercel deployment, the photo link page `/r/<id>`, Bundle and Slowing down cards (P1 pending the user's decision), Quick Confirm and calibration (P1), offline outbox (P1), i18n beyond English.
- Any change inside `src/packages/` other than adding the new `screens` package.

## Further Notes

- The demo seed's names (Roti Kita Bakery, Ladang Telur, Dairy Segar) differ from the mockups' illustrative names; the UI shows whatever the backend holds.
- Seams were chosen without asking the user (autorun, no interview). If the user prefers another seam, change the tickets before implementation goes far.
