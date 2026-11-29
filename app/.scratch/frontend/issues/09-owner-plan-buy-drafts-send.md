# 09: Owner plan → buy → drafts → send → tracking

**What to build:** The Owner reviews tomorrow's Bake Plan with reasons and consequences, edits What to buy with live totals and formulas, reviews drafted messages, confirms in a sheet without a default button, opens WhatsApp (or Mark as sent in the demo), answers Did it go out?, and lands on Orders tracking.

**Blocked by:** 08

**Status:** done

- [x] Screens as `pic/05` and `pic/06`; wa.me links with encoded text (`/owner/bake-plan`, `/owner/buy`, `/owner/messages`, `/owner/orders`; an edited text rebuilds the link with `agent.whatsappLink`)
- [x] Confirm sheet: tapping the backdrop = Not now (also Escape); neither button is the black primary
- [x] Demo: Mark as sent goes straight to the next message; after the last one, Orders tracking
- [x] AskSent state client-side only until `opened_at` exists in the backend (handoff); labelled here (see below)
- [x] Playwright path 3 with screenshots (`e2e/demo.spec.ts`, `test-results/owner-*.png`)
- [x] `npm run check` green; app run and the flow walked as the user would

## Done (2026-11-29)

Seam tests: `src/packages/screens/tests/owner-evening.test.ts` (14). One real bug found while walking it: sending an order made the same Supplier's price request disappear halfway through the send flow (the agent only drafts it while the order is open). Price requests are now kept until sent; test "survives sending the same Supplier's order first".

### Not saved yet (client-side or screens memory only)
- **AskSent** ("Did that message go out?" Sent / Not sent — try again / Skip / Wrong number) lives in the client only, and only for a real shop (non-demo): it appears when the page becomes visible again after "Open WhatsApp". No `opened_at`, so a PWA restarted by the phone forgets the question. The demo store never reaches it (numbers are made up, so WhatsApp is never opened; the wa.me link is shown under "The WhatsApp link (not opened in the demo)").
- **Wrong number** only tells the Owner that Settings is not built; nothing is saved.
- Kept in the screens' per-sandbox memory, lost on Reset or server restart: the planner's suggested number after an Owner edit ("You changed 45 → 44"), the suggested buy quantity ("you changed 5 kg → 6 kg"), edited message texts, switched-off messages, skipped messages, price requests marked as sent, the Supplier's reply (Agreed / Changed price).

### Differences from the design
- **Order and price request are two messages**, not one "Order + price · Bakers' Mart" message: merging the agent's two texts would mean cutting its paragraphs apart. Order of the send flow: orders, price requests, Returns.
- **Plan screen**: the black card shows the biggest change the planner made vs. last same weekday, with all its reasons; every product has a stepper and one line of "why" (the planner's last sentence). The Owner's edit replaces that line with "You changed 45 → 44 · Tomorrow: 44 Egg tarts · ingredients −RM 1.10". "+ 2 more products, same as last Tuesday" folding is not done (6 products only).
- **What to buy**: delivery for tomorrow only (simulate-day's range), not "Tue–Wed". Total is a sticky bar under the steps instead of a header chip (it changes live on the client). The stepper counts packs; "bags/trays/blocks" names do not exist in the backend, so it says "packs of 25 kg". "1.6× usual" is not shown (no order history to compare). The black card is the backend's `shortBeforeDelivery` warning (stock short before the order arrives), not one highlighted line.
- **Messages**: each text is always editable; it saves on leaving the field ("Send" waits for it). The return photo link (`/r/<id>`, P2) is not in the text: the backend's return message says the photo comes separately.
- **Tracking**: "Changed price" records the reply but asks no new price (no field for it in the backend). "Owner taps have a 6 s Undo" (interaction-design §5) is not built. "Delivered" and "Inspected" both become done when the order is received (the backend has one `received` status). "Partly delivered" is not shown. Returns: Supplier OK → Credited / Replaced; Declined ends it.

### Backend gaps
- `opened_at` and the AskSent answer on messages (above); a table for message drafts/edits/skips.
- No stored negotiation (price request) status; no Supplier reply or agreed price on purchase orders.
- No "suggested quantity" kept on `bake_plans` or `purchase_order_lines` once the Owner edits.
- No API to change a Supplier's WhatsApp number (Wrong number).
- `orders.suggest` replaces all drafts: the screens layer only suggests again when tomorrow's plan changed, so the Owner's buy edits survive going back and forth.

### Needs the user
- Merge order + price request into one WhatsApp message per Supplier (design) or keep two?
- Owner "now" in the demo is fixed at 21:00 on the sample day; Staff "now" stays 07:30.

### Front-end review r5 (2026-11-29)
- What to buy names what was rejected at receiving today ("6 rejected at receiving today · not counted in stock" on the line, or a "Rejected at receiving today" card when nothing buys it): `OwnerBuy.rejectedToday`, from Returns whose Delivery came in today.
- Messages: `maxLength` = `MAX_MESSAGE_LENGTH` (4,000, the same constant the server checks) and saved after 1 s without typing as well as on blur (nit 6).
- Tracking: contract Suppliers get no "New price" reply; the server refuses it too (nit 8).
- Amounts in kg and l show at most 2 decimals (`ui/owner/format.ts amount`, nit 4). The planner's own explanation text (e.g. "3.545 kg") comes from the backend unchanged.

