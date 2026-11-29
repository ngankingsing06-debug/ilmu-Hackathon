# RotiPilot interaction design

Version: 2026-11-29, version 3 (revised per `reviews/2026-11-28-interaction-design.md` and `reviews/2026-11-29-interaction-design-r2.md`) | Matches: `企划书.md` (English: `proposal.md`), `DESIGN.md` (visual direction C), `pic/01–07` (version 3 designs, source files in `prototypes/ui-design-v3/`)
Based on: `research/interaction-references.md` (called "References" below) and `research/interaction-tools.md` (called "Tools" below). Reference numbers point to sections in those two files. Terms follow `GLOSSARY.md`.

This file answers "**what happens at each tap, what to do while waiting and when something goes wrong, how to test it, and what to build first**". For how the screens look, see the designs and `DESIGN.md`; for the algorithms, see proposal §7. The interface is in English (grilling-log Q24), so buttons and prompts are written in their original English, and the explanations around them were written in Chinese (this file is now an English translation).

**What changed since version 1**:
- Plan C now calibrates by sample count, and was moved down to P1 (§1, §3.4).
- Dead ends in the 4 state diagrams are filled in (§3–§6).
- The demo no longer draws boxes; it uses the photo plus text describing the position (§3.2).
- A return can be handed back to the driver on the spot (§3.6).
- Work is split into P0 / P1 / P2 (§9).
- New judge / demo mode (§8).
- The time target is now "Staff operating time", compared with how the bakery does it today (§0, §11).

**What changed again in version 3** (review round 2):
- Added a navigation map, and the interactions for Insights, Waste, POS upload, Stock and Settings (§0.5).
- Spot Check moved up to P0; "seen with your own eyes" is defined as having opened the large photo (§3.4).
- Every card always has "Retake"; InvoiceReview can "+ Add item" (§3).
- The send flow remembers where it was entered from; after Skip it goes on to the next message; the Orders tab can reach Tracking at any time (§5).
- The demo became one sandbox per browser, sample photos have cached ILMU results, and sending goes straight to AskSent (§8). (Already changed in version 3.1: it is now a separate demo database + Reset, and pressing Mark as sent in the demo does not go through AskSent; see below.)
- Each item in §9 lists the backend changes it needs.

**Version 3.1** (after review round 3; the review has reached 3 rounds, so only fixes, no further review):
- The AskSent state is stored on the server: `opened_at` is recorded before WhatsApp opens, and if the system restarts the app it returns to AskSent (§5, tests in §10.3).
- A Staff PIN only works on a phone the Owner has registered in the shop; the public URL does not list Staff names (§6, §9).
- Demo isolation is rewritten as "default approach, pending the user's decision": a separate demo database + Reset + automatic reset every hour (§8). In the demo, "Mark as sent" goes straight to the next message and no longer asks AskSent.
- Receiving ItemReview is set as "card list + 56 px buttons inside each card + a fixed 72 px Next at the bottom" (§2.4, §3; default approach, the user can change it).
- The state diagrams gain two edges, "retake label" and "Type it instead"; the exceptions area on Today no longer carries the P1 AI Miss notice.

---

## 0. First, reframe the problem

The surface request is "turn the 6 designs into a clickable app". What really decides the competition result is the five things below:

| The real problem | Why it matters | Measurable target (to reach before handing over to the bakery) |
|---|---|---|
| **Staff must not accept the AI's judgement wholesale** (automation bias) | The AI's worst mistake is judging problem goods as fresh (proposal §6.4). When the interface defaults to "accept", people accept everything, and adding explanations does not stop it (References §1.4, Buçinca 2021) | In every Delivery at least one item is seen by a person with their own eyes; every AI Miss (AI says fresh, a person rejects it) is recorded |
| **Receiving must not be slower than today** | 30% of the score is real-world use; Staff are at the back door, with flour on their hands and a driver waiting | **Staff's actual operating time** (taps + photos, not counting waiting for the AI) is shorter than the bakery's current inspection of the same delivery. When choosing the shop, first measure how many minutes it takes now (R4). A delivery of 4 items is estimated at 2–3 minutes (inference) |
| **The Owner must dare to press "Send" within 3 minutes in the evening** | Every number becomes a real order | Every suggestion has a "why" line next to it; from opening to everything sent ≤ 3 minutes |
| **No errors on real phones and real networks** | Working product is 40%; iPhone has limits on camera, vibration and offline use (Tools §2.1, §2.8, §2.9) | The real-device test checklist passes in full (§10.3); not a single photo taken offline is lost |
| **Judges can try it themselves within 30 seconds** | The live URL must be "access and used" (Terms 9.1); scoring is AI-assisted, so an automated process may click through it | With no account, without visiting the shop, on a desktop browser, a judge can complete one receiving run and one evening send (§8) |

From this comes one principle that runs through the whole document: **the AI saves time, people make decisions, and the interface makes people "really look" before deciding.** And another: **what the app cannot do, neither the screens nor the demo claim.**

---

## 0.5 Navigation map and other screens

Bottom tab bar (`DESIGN.md` §4):

| Role | Tabs | What you see inside |
|---|---|---|
| Staff | Today · Receive · Bake plan | Today: today's Bake Plan, today's deliveries, Use first, Draft. Receive: §3. Bake plan: §4 |
| Owner | Today · Receive · Bake plan · Orders · Insights | Today: exceptions and "Tomorrow is ready" (§5). Orders: Tracking for all orders and returns, reachable at any time (§5). Insights: see the table below. The Owner can also receive goods and change the Bake Plan |

The avatar menu at the top right: Switch (Staff), Settings (Owner), Log out.

The screens below have few states, so they get a table instead of a state diagram:

| Screen | Who | Content and actions | Done / where to | Backend | Level |
|---|---|---|---|---|---|
| **Insights** (Owner tab) | Owner | Three cards: Sell-out (what time it sold out, estimated real demand, how much in sales was lost; tap in to see the day's cumulative curve), Slowing down (products in decline), Bundle idea (two products often bought together + promo copy written by ILMU, "Copy text" / "Dismiss"). Under every number a "why" line | Once dismissed, the same pair does not appear again | `insights` (`findSubstitutions`, `findDeclines`, `findBundles`), `sales` | P0: Sell-out card; P1: Slowing down, Bundle |
| **POS upload** | Owner | At the top of Today, "POS not synced · Upload CSV" → choose a file → shows "412 receipts · 30 Nov · 3 rows skipped (why)" → "Import". Uploading the same day again prompts "Replace 30 Nov?" | After import, back to Today with updated numbers | `sales` import | P0 |
| **Waste** (recording Waste) | Staff, Owner | Each row of Use first on Today has "Throw away" → choose a quantity → a required reason (Expired, Spoiled in shop, Dropped, Other) → save, with a 6-second undo. If the goods were received today, one more question, "Arrived bad? Make a return instead", which leads to a return draft | Saved as one waste ledger entry | `stock`, `record_waste` | P0 |
| **Stock** | Owner | A list under Insights: each ingredient's available quantity and nearest expiry date; the Needs Inspection quantity on its own line, not counted in available stock. "Adjust" to change a quantity requires a reason | Saved as one adjustment ledger entry | `stock` | P1 (P0 read-only) |
| **Settings** | Owner | Suppliers (WhatsApp number, return window, whether it is a Contract Supplier), Ingredients (unit conversion `1 tray = 30 eggs`, pack size), Staff (name, reset PIN, unlock) | — | Each table | P0: the team fills it in beforehand, the Owner can only change numbers and unlock Staff; P1: everything editable |

**No Bake Plan in the morning** (the Owner did not run the evening flow the night before, or POS did not sync): Staff's Bake plan tab says "No plan for today yet · Using last Monday's numbers", prefilled with the output of the same day last week, and the baker confirms as usual; a notice line appears at the top of the Owner's Today.

---

## 1. Receiving Inspection: three interaction plans (the most critical flow)

The time for the AI to return a result after a photo: the **target** in proposal §6.6 is a median of ≤ 8 seconds, not yet measured. After that, a person confirms each item. Three approaches:

| | A. AI judges first, a person confirms each item | B. A person judges first, the AI double-checks | C. Triage + spot check |
|---|---|---|---|
| How it works | Wait for the AI result, one card per item, a person taps Accept / Reject | While waiting for the AI, the person taps their own judgement for each item; when results come back, only the disagreements are highlighted | For calibrated ingredients, items the AI judges fresh with confidence are merged into one card and confirmed at once (Quick Confirm); Needs Inspection and suspected-spoiled items are checked one by one; each delivery also picks 1 fresh item at random for a person to see with their own eyes (Spot Check) |
| What the person does while waiting | Weighing, counting (A gets this too) | Judging | Weighing, counting |
| Taps (4 items, 1 with a problem) | 4–5 | 8 or more | 3–4 |
| Guard against wholesale acceptance | Weak: every card defaults to "accept" | Strongest (cognitive forcing) | Medium-strong: suspicious items are always checked one by one, and the spot check makes sure someone also looks at the fresh pile |
| Second-order effects | Staff quickly learn to tap Accept repeatedly, and the cards become a formality | Staff feel tested; References §1.4 says this kind of design gets the lowest subjective ratings and may lower real use (inference) | Spot checks and per-item confirmations measure the AI's miss count as a side effect |
| Third-order effects | Problem goods enter stock → purchasing buys too little → the Owner's trust is lost | Staff use it less → less data → worse forecasts | Once an ingredient has a single miss, it automatically goes back to per-item checking, so the system gets more accurate per ingredient with use |
| Implementation cost | Low | Medium | Medium (grouping, sampling, calibration counts) |

### Devil's-advocate review: assume C is wrong

**Objection 1: the confidence a VLM reports about itself is not calibrated.** Apple's guidelines say that when you don't know how confidence relates to accuracy, you shouldn't show it to people (References §1.3). Grouping by confidence could put items where "the AI is very sure but actually wrong" into the confirm-at-once pile.
→ Response: Quick Confirm is not switched on by confidence but **per ingredient, by the number of human samples** (§3.4). Confidence is only used for sorting, and the number is never shown.

**Objection 2 (missed in version 1): C never appears during the competition.** In version 1 the calibration period was "the first 3 days", but the bakery only starts using it on the evening of 5 Dec, and submission is the morning of 8 Dec. Judges and Real Users would only ever see A.
→ Response:
1. Calibration now goes **by sample count**: an ingredient gets Quick Confirm only after it has been checked one by one 10 times with no AI Miss. The cv-eval photos the team takes in the shop from 29 Nov to 4 Dec, judged by people, also count as samples. The most frequently delivered ingredients (eggs, milk) have a chance to reach Quick Confirm on 6–7 Dec; less frequently delivered ingredients will keep being checked one by one.
2. **Calibration progress is shown right on the card**: "Checked by hand 6 of 10 before quick confirm". Even if no ingredient unlocks during the competition, the demo can honestly explain the rule, and judges can see the count moving.
3. C's merged card and spot check are **P1** (§9). P0 first gets A + weighing while waiting right, so nothing breaks during real use on 6–7 Dec.

**Objection 3: the spot-check sample is too small to measure a miss rate.** With 1 item per delivery, two days give only single digits, not enough for a credible rate.
→ Response: the demo does not claim a rate like "catches ≥ 90%"; it only gives **counts**: "People looked at N items, changed the AI's judgement M times, and stopped K problem goods."

**Objection 4 (review round 2): P0 has only A, with no mechanism against wholesale acceptance.** The Accept on a fresh card is the primary button; tap it repeatedly and you're done.
→ Response: **Spot Check moves up to P0**. Each Delivery picks 1 item at random from the fresh items; the card's two buttons are the same size, neither has a black background, and **the large photo must be opened before either can be pressed**. The cost is very low: one random number plus one card style. It produces real data like "people looked at N items, changed the judgement M times" during the competition itself. "Seen with your own eyes" is defined in the system as: opened that item's large photo before deciding (recorded as a `viewed_photo` event).

Conclusion: **the competition version = A + weighing while waiting + a 1-item spot check per delivery (P0); Quick Confirm opens up ingredient by ingredient (P1)**. B's strength is absorbed as "do something useful while waiting", without forcing Staff to judge first.

---

## 2. Global interaction rules

Every screen follows this section; when writing code these can be used directly as acceptance criteria.

### 2.1 Feedback timing

| Time | Rule | Source |
|---|---|---|
| ≤ 0.1 s | Every tap must cause a visible change: a pressed button turns dark (`#282828`), and a thumbnail appears immediately after a photo | References §4.2 (Nielsen 0.1 s) |
| 0.1–1 s | No spinner, to avoid a flash | Same as above |
| 1–10 s | Show **text specific to this wait**: "Reading invoice…" when reading an invoice; "Checking eggs…" on each card when checking goods; "Reading date…" when reading a label. No skeleton screens | References §4.2, item 4 of the ten |
| 8 s | The text changes to "Still checking — you can weigh the next item", and the person can go do something else; when the result comes back a banner appears at the top | References item 5 of the ten |
| 15 s or model failure | **Only that item** switches to manual: the photo is kept, the AI's part is left blank for a person to fill in; other results that have already come back are shown as usual (the fallback in proposal §6.2). 15 seconds is an inferred value, to be set after measuring on day 1 | References §4.2 |
| No network | Don't wait for the AI: show a manual card straight away; the photo is kept only as evidence, uploaded later, and not sent to the AI (§7) | — |

### 2.2 Confirm or undo

| Action | Approach | Reason |
|---|---|---|
| Accept, Reject, change quantity, complete the Bake Plan, add an Extra Batch | **Takes effect immediately, with a 6-second undo bar at the bottom** "Rejected 2 eggs · Undo"; no confirmation dialog | Frequent and reversible (References §4.3) |
| Send WhatsApp (order, negotiation, Return) | **Confirmation panel**: lists the recipient and the full text, buttons read "Open WhatsApp · Bakers' Mart" and "Not now", **no default button** | Once it's out the door, it can't be taken back |
| Purchase quantity more than 50% above usual | Add "1.6× usual" to that row, no dialog | NN/g's banking example (References §4.3) |
| Leaving the receiving flow midway | No confirmation: progress is saved automatically as a Draft, and the top of the Receive home shows "Continue · Bakers' Mart · 3 of 4 checked" | The back door gets interrupted |

The undo business logic has to be written ourselves: data is first written to a local outbox and committed only after 6 seconds; pressing Undo deletes that record (Tools §2.4).

### 2.3 How states are expressed

Direction C is mainly black and white; **states are expressed by text + icon + shape, with colour only as support** (WCAG 1.4.1, References item 1 of the ten). Per grilling-log Q24, two functional colours are added: red only for suspected spoiled and rejected, amber only for Needs Inspection.

| AI conclusion (proposal §6.4) | Card | Label (English interface) | Default action |
|---|---|---|---|
| fresh, confidence ≥ 0.7, nothing hidden | Normal card; goes into the Quick Confirm group when the ingredient is calibrated | `✓ Looks fresh` | Not calibrated: per item, Accept is the primary button; calibrated: merged confirmation |
| questionable, or confidence < 0.7, or `hidden_or_unclear` not empty | **Needs Inspection**: thick border + amber `!` | `! Please check` | No default, two buttons of the same size |
| spoiled | Red `×` label, expanded per item | `× Looks spoiled · reject suggested` | Rejected quantity prefilled (Rejected Quantity), a person confirms |
| A fresh item picked for the spot check (P0) | Normal card + a small "Spot check" label; the buttons are grey until the large photo is opened, and say "Open the photo first" | `Spot check · look closely` | Two buttons of the same size, neither with a black background |

Needs Inspection items are **not counted in available stock** until a person confirms them (GLOSSARY).

### 2.4 Touch and input

- Everything tappable is at least 48×48 px, with at least 8 px spacing.
- The primary buttons at the bottom of the receiving flow (photo, Next, Done) are **72 px high** and full width; ItemReview is a card list, the Accept / Reject / Open photo buttons inside a card are **56 px high**, and there is a fixed 72 px Next at the bottom that stays grey until every item has a decision (default approach; the user can change it to "one card at a time, with fixed 72 px Accept / Reject at the bottom"). References item 7 of the ten suggests the primary receiving action be about 2 cm; 56 px on an iPhone is about 9 mm (inferred conversion), below NN/g's 1 cm minimum. 72 px is about 1.2 cm (inference); compare 72 and 88 px during the flour test (§10.3).
- Primary actions all sit in the bottom third of the screen, within reach of a one-handed thumb.
- Numbers: counts use a "− number +" stepper (Base UI NumberField, holding it keeps adding or subtracting, Tools §2.5), and the number in the middle can be tapped to type directly. Kilograms use a text field with `inputmode="decimal"` and a "kg" suffix. Do not use `type="number"` (References §4.4).
- Units: the ingredient settings store the conversion (for example `1 tray = 30 eggs`). Confirmation cards show both units: "10 trays (300 eggs)"; rejections are entered as counts; stock is recorded in counts; purchasing buys by the tray.
- PIN: draw our own large 3×4 keypad on screen (each key ≥ 72 px), driving the value of input-otp; don't rely on the system keyboard (Tools §2.11).
- **No swipe gestures as primary actions**: swipes are invisible, wet hands slip, and they conflict with the browser's back gesture (Tools §2.7).

### 2.5 Explanations and tone

- Every suggested number has a "why" line next to it, stating only facts: "Sold out before 2pm on 3 of the last 4 Tuesdays", not "we think" (References item 9 of the ten).
- When the Owner changes a number, the **real consequence** is shown right below: "Tomorrow: 40 Kaya rolls · ingredients +RM 6.20". Don't write "from now on it will use 40": the forecast (proposal §7 ②) is calculated from POS sales and does not change because the Owner changed it once. HAX G16 requires making the effect of an action clear, and the effect here is that only tomorrow changes.
- The first time the AI appears, state its limits clearly: "AI only sees what's in the photo" (HAX G1), and afterwards keep a line of small text under the photo button.
- All text goes into next-intl language files, using variable interpolation, never string concatenation (Tools §2.10). P0 has en only.

### 2.6 Motion and haptics

- Only CSS transitions, all switched off under `prefers-reduced-motion: reduce` (Tools §2.6).
- Only three kinds of motion are allowed: colour change on press, a card collapsing when done, the undo bar sliding in.
- Haptics (P1): on Android, `navigator.vibrate(30)` when an AI result comes back, and `vibrate([30, 60, 30])` when something looks spoiled. iPhone does not support it, so **no alert may rely on vibration alone**: when a result comes back a banner always appears at the top (Tools §2.8).

---

## 3. Flow 1: Receiving Inspection (Staff)

Technology: P0 is written with `useReducer` + TypeScript union types following the diagram below; P1 switches to XState v5 and generates test paths automatically (§10.1). Every edge in the diagram below must have a test.

```mermaid
stateDiagram-v2
  [*] --> PickDelivery
  PickDelivery --> InvoicePhoto: pick a delivery / a delivery without an order
  PickDelivery --> ItemReview: continue a draft
  InvoicePhoto --> ReadingInvoice: invoice photographed or chosen
  InvoicePhoto --> InvoiceReview: skip (no invoice brought) → fill from the order
  ReadingInvoice --> InvoiceReview: AI finished reading
  ReadingInvoice --> InvoiceReview: no reply in 15 s / bad JSON twice / no network → blank for a person to fill in
  ReadingInvoice --> InvoiceReview: tap "Type it instead" → blank for a person to fill in
  ReadingInvoice --> InvoicePhoto: tap Retake
  InvoiceReview --> GoodsPhoto: all quantities confirmed
  GoodsPhoto --> GoodsPhoto: one item photographed → checking starts in the background, photograph the next
  GoodsPhoto --> ItemReview: every item has a photo
  ItemReview --> GoodsPhoto: tap Retake on an item
  ItemReview --> LabelPhoto: every item decided, some items need a label photo
  ItemReview --> Summary: every item decided, no items need a label photo
  LabelPhoto --> LabelReview: photographed → read the date (type it by hand if unreadable)
  LabelReview --> Summary: every item that needs a label has a date
  LabelReview --> LabelPhoto: tap Retake (retake the label)
  Summary --> ItemReview: Edit
  Summary --> Saved: Done (online)
  Summary --> Queued: Done (offline, into the outbox)
  Queued --> Saved: network back / back in the foreground (resuming upload after reopening the app is P1)
  Saved --> PickDelivery: Next delivery
  Saved --> [*]
```

**Any state can be left**: pressing back or switching to another page saves the progress as a Draft (§2.2). Coming back through "Continue" on PickDelivery returns to ItemReview, with the invoice and photos still there. This rule holds for every state, so it is not drawn on the diagram.

**Waiting for the AI is not a state**: each item's photo has its own analysis status (`waiting → checking → done / failed / photo_issue`), shown on that item's card. Staff don't have to wait; they can take photos in a row or go weigh things. Items still being checked when ItemReview opens show "Checking…", and turn into cards ready for a decision automatically when the result comes back. If an item fails, only that item becomes a manual card (quantity and status filled in by a person), and the others carry on as usual.

| State | What is on the screen | What you can do | Done when / where to |
|---|---|---|---|
| PickDelivery | At the top, the Draft (if any); then today's expected deliveries (from the orders sent last night), the nearest first | Tap a delivery; "Delivery without an order"; "Continue" a draft | A delivery is chosen |
| InvoicePhoto | A big "Photo of invoice" button (system camera, `capture="environment"`), small text "Choose from gallery" beside it (a second input without capture, Tools §2.1), "No invoice — skip" | Take / choose / skip | There is a photo, or skipped |
| ReadingInvoice | Photo thumbnail + "Reading invoice…" | "Type it instead" → a blank InvoiceReview; "Retake" | AI returns / 15 s / Retake pressed |
| InvoiceReview | Each invoice line matched against the order; mismatched lines marked in amber, reading "Invoice 5 · ordered 6"; when the invoice is skipped, each line is prefilled with the order quantity; with no order and no invoice, the list is empty, with only "+ Add item" | Choose "5 arrived / 6 arrived"; change the quantity; change it to 0 (did not arrive; the order shows "Partly delivered" in Tracking); "+ Add item" (choose from the ingredient list; items on the invoice that are not on the order are added the same way); **Staff cannot see prices** | At least one line, and every mismatched line has a choice |
| GoodsPhoto | The list of items to photograph; photographed items are ticked, and the card shows that item's analysis status; one item can have several photos ("Add photo") | Photograph an item; photograph the next straight away; weigh (§3.3) | Every item has at least one photo |
| ItemReview | A card list (a fixed 72 px Next at the bottom, grey until everything is decided; a 6-second undo bar after each decision). Per-item card: photo + the AI's conclusion and **the position described in text** (§3.2) + Accept / Reject N; 1 Spot Check card per delivery (§3.4); P1: fresh items of calibrated ingredients merged into one Quick Confirm card | Accept; Reject N (quantity prefilled); change the judgement; tap the photo to enlarge it; **every card has "Retake"** (if the person thinks the photo isn't clear, they retake it; P0) | Every item has a decision |
| LabelPhoto / LabelReview | Lists only items that need a shelf life (butter, milk…) | Photograph the label; type it by hand if unreadable (shortcuts "Today +3 / +7 / +30", References §2 grocy) | Every item has a date |
| Summary | For each item: arrived / accepted / rejected; Staff operating time; when there are rejections, a return method for each item (§3.6) | Done; Edit (back to ItemReview) | Done pressed |
| Queued | A persistent "3 photos waiting to upload · will send when online" at the top | Keep using the app | Becomes "Uploaded ✓" after a successful upload |
| Saved | "Saved · Bakers' Mart · 2 rejected"; when there are other deliveries today, shows "Next delivery · Kilang Tepung" | Next delivery; back to home | — |

### 3.1 Unusable photos (worded the way login.gov does it, References §5)

**P0**: every card has "Retake", and a person decides whether the photo is clear. **P1**: the model prompts automatically. The model's JSON gets a field `photo_issue: "none" | "dark" | "glare" | "blur" | "partial"`, which needs to be added to the cv-eval prompt and schema and measured once (§12). When it is not `none`, that item shows no AI conclusion; the card states the reason and what to do, and the button becomes "Retake":
- dark: "Too dark — move somewhere brighter"
- glare: "Glare on the photo — tilt the phone a little"
- partial: "Can't see the whole tray — step back"
- blur: "Blurry — hold still for a second"

An unusable photo is not sent for analysis again. If two retakes are still unusable, offer "Check by hand" and switch to a manual card.

### 3.2 The AI points out where the problem is: photo + text, no boxes

The version 1 design drew a box around a cracked egg in the camera viewfinder. That can't be built: the system camera has no in-app viewfinder, the model's JSON has no coordinates, and the accuracy of VLM boxes has not been tested (review D1, D3). Changed to:

- Each item in the JSON gets `defect_locations: [str]`, describing the position in text, for example `["top row, 2nd from left", "centre"]`; to be measured in cv-eval (§12).
- The ItemReview card: the whole photo on top (tap to enlarge), and below it a numbered list "1. cracked — top row, 2nd from left" "2. cracked — centre".
- Demo 0:15–0:50 films exactly this screen: photograph the egg tray → the card says "2 cracked · top row, 2nd from left; centre" → Staff enlarge the photo and take a look → Reject 2.
- Boxes are P2: done only if a `boxes` field is added to cv-eval, measured, and the positions are roughly right. Until it has been tested, neither the designs nor the demo show boxes.

### 3.3 Weight and multiple photos (proposal §6.5)

- Weighing does not rely on the AI: two inputs, "Total weight" and "Rejected weight"; Accepted Quantity is calculated automatically = delivered quantity − Rejected Quantity. Items counted by piece (eggs, boxes) use the count directly.
- "Weighing while waiting" is mainly weighing **the whole delivery**. The rejected part can only be picked out after the decision, so "Rejected weight" appears only after Reject is pressed.
- When one item has several photos: `count_defective` is summed, `status` takes the worst photo (spoiled > questionable > fresh), and each photo's `defect_locations` are all listed, marked with which photo they belong to.
- Reading the scale (photographing the scale's display for the AI to read) is P2. The number read is only a placeholder and **is written in only after a person taps it**, so an async result can't overwrite a number the person just entered (InvenTree's approach, References §2).

### 3.4 Spot Check (P0), Quick Confirm and Calibration (P1)

**P0 has only Spot Check**: each Delivery picks 1 item at random from the fresh items (no fresh items, no pick), and the buttons are grey until the large photo is opened. P1 adds the Calibration and Quick Confirm below, as one rule, counted per ingredient:

1. **Calibration**: each ingredient keeps one count: the number of times it was checked one by one with no AI Miss. An **AI Miss** means the AI said fresh and a person rejected it. At 10, that ingredient gets Quick Confirm. The cv-eval photos judged by people from 29 Nov to 4 Dec also count.
2. **Quick Confirm**: items of calibrated ingredients that are fresh, confidence ≥ 0.7, nothing hidden and with a usable photo are merged into one card. The card lays out the thumbnail of every photo, and the "Accept all N" button can always be pressed, without requiring the person to swipe through (swiping through is not the same as looking). Any thumbnail can be opened to change its judgement on its own.
3. **Spot Check**: once Quick Confirm is on, 1 item is taken out of the Quick Confirm group to be checked on its own (in P0 it is picked from all fresh items).
4. **Falling back**: a calibrated ingredient goes back to per-item checking, with the count reset to zero, after a single AI Miss (whether in the spot check or a per-item check). A line appears in the exceptions area of the Owner's Today: "Eggs: AI missed a cracked egg · back to checking each item". No push notification.
5. **The other kind of error**: the AI says spoiled and a person changes it to accept (an AI false alarm); this is only recorded and does not affect Calibration. It only makes Staff take one more look; it can't let problem goods into stock.
6. The card always shows the progress: "Checked by hand 6 of 10 before quick confirm".

### 3.5 "Someone is receiving this delivery" (P2)

When two people open the same Delivery at the same time, the second sees "Aina started this 3 min ago" and can either continue or just watch. **No locking**: a delivery can take several minutes, and a lock would shut out the person coming back from weighing. When both change the same item, the later save wins, and the undo bar appears as usual.

### 3.6 Returns: hand back to the driver on the spot, or claim from the Supplier later

When receiving at the back door, the driver is often still there (inference, to ask the bakery, §12). So on Summary each rejected item chooses one method:

| Option | What it does |
|---|---|
| `Handed back to driver` | Record only: the rejected quantity and photos, optionally one more photo of the delivery note signed by the driver. The Return status is "Returned on delivery" straight away |
| `Claim later` | Creates a Return draft (photos, quantity, the matching Delivery). **It appears on the Owner's Today immediately**, stating the deadline "Return window ends 1 Dec 08:43", without waiting for the evening |

---

## 4. Flow 2: Bake Plan (Staff)

Technology: `useReducer` + TypeScript union types (References §3).

```mermaid
stateDiagram-v2
  [*] --> Plan
  Plan --> PickReason: change an item so it differs from the plan
  PickReason --> Plan: a reason was chosen
  PickReason --> Plan: cancel (quantity goes back to the plan value)
  Plan --> Plan: change an edited item back to the plan value (no reason needed)
  Plan --> Done: "Done as planned" / "Done · 1 change"
  Done --> Plan: Undo within 6 s
  Done --> ExtraBatch: "+ Extra batch"
  ExtraBatch --> Done: choose product, quantity, reason → save
  ExtraBatch --> Done: cancel
```

- By default every item is "as planned"; **only change what is different**. The button text follows: "Done as planned" → "Done · 1 change".
- Changing a quantity pops up a row of reason buttons, and **one must be chosen** (grilling-log Q23): Ran out of ingredient, Machine problem, Sold out early, made more, Other. Choosing Other allows typing, but typing is optional. One tap and it's chosen, so it doesn't slow the baker down.
- After completion, it can be undone within 6 seconds.
- **Extra batches can still be added after completion**: the Bake Plan page always has "+ Extra batch". You can only add, not change the original numbers; each Extra Batch is saved as a new production record (product, quantity, reason, who, what time). When Kaya rolls sell out at noon and 12 more are made, this is where it's recorded, and stock, the Sell-out estimate and tomorrow's forecast all take it into account. Only the Owner can change an already confirmed original number.
- Shared phone: the top right of the Staff home always shows who it is now ("Aina"); tap "Not Aina? Switch" → choose a name → PIN. After 10 minutes of inactivity, it goes back to name selection before the next action. This way the confirming person isn't recorded wrongly. If someone is sent back to name selection halfway through receiving, the same person only needs to enter their PIN to return to where they were, and the Draft is kept the whole time.

---

## 5. Flow 3: the Owner's evening (Owner)

Technology: `useReducer`; the WhatsApp sending part is a small sequential flow.

```mermaid
stateDiagram-v2
  [*] --> Today
  Today --> PlanReview: "Tomorrow is ready · Review"
  Today --> ReturnDraft: return draft (appears during the day)
  Today --> Tracking: Orders tab (any time)
  ReturnDraft --> ConfirmSend: "Send return" (source = return)
  ReturnDraft --> Today: Back
  PlanReview --> BuyReview: Next
  BuyReview --> PlanReview: Back
  BuyReview --> Drafts: Next
  Drafts --> BuyReview: Back
  Drafts --> ConfirmSend: "Send N messages" (source = orders)
  ConfirmSend --> Drafts: Not now (source = orders)
  ConfirmSend --> ReturnDraft: Not now (source = return)
  ConfirmSend --> OpenWhatsApp: open message i
  OpenWhatsApp --> AskSent: back from WhatsApp, or the system restarted the app and the server has a message that was opened but not yet answered
  OpenWhatsApp --> OpenWhatsApp: demo presses "Mark as sent", and there is a next message
  OpenWhatsApp --> Tracking: demo presses "Mark as sent", and it is the last message
  AskSent --> OpenWhatsApp: "Sent" or "Skip this one", and there is a next message
  AskSent --> OpenWhatsApp: "Not sent — try again"
  AskSent --> FixNumber: "Wrong number"
  FixNumber --> OpenWhatsApp: number fixed (saved back to the Supplier settings), reopen this message
  AskSent --> Tracking: "Sent" or "Skip this one", and it is the last message
  Tracking --> Today
```

| Step | Key interaction points |
|---|---|
| Today | Exceptions first: Returns (with deadlines), today's checking by hand ("5 items checked by hand · staff overruled the AI 0 times"; both numbers are defined in GLOSSARY), Sell-out, Waste (the notice that an ingredient went back to per-item checking after an AI Miss is P1); big numbers second. When POS sync fails, the top says "POS not synced · Upload CSV" and no stale numbers are shown |
| PlanReview | Only changed items get a reason card (increases, decreases); other items collapse into one line. Change a number → right below it shows "Tomorrow: 40 Kaya rolls · ingredients +RM 6.20" |
| BuyReview | Each row has its formula (demand + buffer − stock − in transit = suggestion, then rounded to the pack size); changing a quantity updates the total immediately; more than 50% above usual adds "1.6× usual" |
| Drafts | Each message can be expanded to full text, edited directly, or skipped with a switch; messages to a Contract Supplier never include the negotiation part |
| ConfirmSend | The bottom panel lists each message's recipient and amount; **tapping the backdrop or swiping down both count as "Not now"** (Tools §2.3) |
| OpenWhatsApp | **Before opening, write this message's `opened_at` to the server first** (jump only after the write succeeds). Open with `<a href="https://wa.me/<number>?text=...">`, with the message prefilled; photos go in the text as links (`/r/<id>`), because wa.me can only carry text (Tools §2.12) |
| AskSent | When switching back from WhatsApp to the app (`visibilitychange`), ask "Did that message go out?". Four options: Sent / Not sent — try again / Skip this one / Wrong number. The system has no way to know whether you pressed send, so it has to ask (ADR-0003). A skipped message is marked "Not sent" and stays in Drafts, and the flow goes on to open the next one; once everything is handled it goes to Tracking, with "2 sent · 1 skipped" at the top. **The answer is also stored on the server**: an iOS PWA is often restarted by the system after switching to WhatsApp, so whenever the app starts and there is a message with "`opened_at` set, not yet answered", it goes straight to AskSent, so the Owner never re-sends because the state was lost |
| Tracking | The Orders tab, reachable at any time; see the table below |

**Tracking progress**:

| Type | Steps | Who moves it forward |
|---|---|---|
| Order | Sent → Supplier replied → Delivered → Inspected → Paid | Sent: AskSent. Supplier replied: the Owner taps it and chooses "Agreed / Changed price / Declined"; for a changed price, enter the agreed price (for example RM 13.00). Delivered, Inspected: **moved forward automatically by the receiving flow** (a Delivery for this order was chosen, Done was pressed); when items did not arrive it shows "Partly delivered · cream 1 short". Paid: the Owner taps it |
| Return | Sent → Supplier OK / Declined → Credited or replaced | All tapped by the Owner; one handed back to the driver on the spot is "Returned on delivery" straight away |

Every step the Owner taps has a 6-second undo.

---

## 6. Flow 4: Login

```mermaid
stateDiagram-v2
  [*] --> PickRole
  PickRole --> PickName: Staff
  PickRole --> OwnerLogin: Owner
  PickRole --> DemoRole: Try the demo store (§8)
  DemoRole --> Home: as Staff / as Owner (a new demo sandbox)
  DemoRole --> PickRole: Back
  PickName --> PIN
  PIN --> Home: correct
  PIN --> PIN: wrong (remaining attempts −1, the keypad shakes)
  PIN --> Locked: 5 wrong in a row
  PIN --> PickName: Back
  Locked --> PickRole: after 5 minutes, or the Owner unlocks in Settings › Staff
  OwnerLogin --> Home: phone number + password correct
  OwnerLogin --> OwnerLogin: wrong password (shows "Wrong phone or password")
  OwnerLogin --> ResetPassword: Forgot password (P1)
  ResetPassword --> OwnerLogin
```

- **A Staff PIN only works on a registered phone**: the Owner logs in once with the Owner account on the shop's shared phone and presses "Use this phone for staff", and the phone stores a device credential (usable only for Staff login). On a browser without this credential, the Staff entry on PickRole says "This phone isn't set up for staff. Ask the owner." and **does not list Staff names**. So names can't be guessed from the public URL, and nobody can guess PINs remotely or deliberately lock Staff out.
- The backend needs: `users.pin_hash`, `failed_attempts`, `locked_until`; a table of registered devices; Supabase Auth for the Owner (§9).
- The shop's shared phone remembers the name chosen last time, so the next day only the PIN is needed; "Switch" is available at any time (§4).
- Pressing the 4th digit submits automatically, with no need to press "OK".
- Forgotten password in P0: the Owner contacts the team for a reset (there is only one shop); self-service reset comes in P1.

---

## 7. Offline, poor network and errors

| Situation | What the user sees | What the system does |
|---|---|---|
| No network when taking a photo | The photo shows as usual, and that item becomes a manual card straight away, saying "Offline — check by hand" | The compressed photo and the actions are written to an outbox in IndexedDB (idb, P1; in P0 they are kept only in memory, with the prompt "Don't close the app"), each with a client-generated id, and the server deduplicates by id (Tools §2.9). The photo is uploaded later as evidence and **not sent to the AI**, so the AI result and the person's decision can never conflict |
| Network back / back in the foreground / app reopened | The "N photos waiting" number counts down | Retry at these three moments; iPhone has no Background Sync, so nothing uploads while the app is closed |
| The AI's returned JSON is malformed | Not visible; retried automatically once | If the second attempt is still wrong, that item switches to manual (proposal §6.2) |
| AI timeout | See §2.1 | The photo is kept, and that item switches to manual |
| Unusable photo | See §3.1 | Not sent for analysis |
| The camera won't open | "Can't open the camera · Choose from gallery" + settings instructions | Fall back to the file picker without capture |
| Risk of storage being cleared by the system | Not shown | Call `navigator.storage.persist()` once at startup (Tools §2.9, P1) |

---

## 8. Judge / demo mode

Judges must be able to "access and used" this live URL (Terms 9.1), but they have no account, are not in the shop, are probably on a desktop browser, and must not see the real bakery's prices. The judging period is 9–14 Dec, and the team may not be online at all times to fix problems.

| Rule | Approach |
|---|---|
| Entry | At the bottom of the login page, "Try the demo store · no login" → choose "as Staff" or "as Owner" → into that role's Home (the diagram in §6) |
| Kept apart from the real bakery | **Default approach (pending the user's decision)**: the demo uses a **separate demo database** (another Supabase project), with the same migrations and a set of made-up seed data (prices, Suppliers, sales). All judges share this one copy; the top banner has "Reset now", and it also resets automatically every hour. The current backend has no `store_id`; building "one sandbox per person" in the real database would mean changing about 15 tables, all RLS and the definer functions, so it is not done. Another option is one schema per session, at a higher cost |
| Labelling | In demo mode, a persistent black banner at the top "Demo store · sample data · resets hourly" + "Reset now" (`pic/07-demo-store.png`) |
| Sample photos | In the demo, the places to take photos become "Use a sample photo", listing 5: an invoice, a tray of eggs with 2 cracked, a box of strawberries (Needs Inspection), a slightly blurry photo (to demonstrate Retake), and a butter label. **Each sample has a real ILMU result stored in advance**: call live first, and if there is no reply in 8 seconds, an error, or the quota runs out, use the stored result, with the card saying "Saved result from 30 Nov". The demo does not allow uploading arbitrary photos, so it can't be used to get the paid API for free |
| Sending WhatsApp | In the demo, "Open WhatsApp" instead shows the full message text and a line "In the real store this opens WhatsApp", with a "Mark as sent" below; pressing it opens the next message directly, **without asking AskSent** (the demo never really leaves the app, so there is no need to ask); after the last one it goes to Tracking |
| Desktop | On a desktop browser the layout is centred at phone width (`DESIGN.md` §8) |
| Checks during judging | Every day from 9–14 Dec the team opens the demo once and walks through receiving and sending (a shortened version of the checklist in §10.3) |
| Evidence from the real bakery | The real bakery's data is shown only to the team and the bakery. The numbers in the demo video and submission come from the real bakery, with consent obtained before screenshots (Terms 16.1) |

---

## 9. Work levels

Proposal §12 gives receiving only one day (2 Dec), and M3–M5 also have to be done. So every rule is given a level. **If P0 is not finished, don't touch P1.** The "Backend" column is compared against the current state of `app/src/packages/` (2026-11-29) and says what still has to change; any P0 item whose backend can't be changed in time moves down to P1.

| Level | Content | Backend changes needed |
|---|---|---|
| **P0 must-do** (2–5 Dec) | Login (Staff PIN, Owner password, Switch, registering the shop's phone) | `users` currently has only `id, name, role`: add `pin_hash`, `failed_attempts`, `locked_until`, and a table of registered devices; Supabase Auth for the Owner |
| P0 | Receiving main path (the diagram in §3: A + weighing while waiting + a 1-item Spot Check per delivery, per-item cards, photo + text position, Retake, skippable invoice, + Add item, each item fails to manual on its own, Draft, Next delivery) | `receiving`, `inspection`, `vision` exist; add `defect_locations` to `vision/lib/prompts.ts`; add storage for `viewed_photo` and the Spot Check marker |
| P0 | The two return methods | `returns` gains the status `returned_on_delivery`, and allows direct creation from the receiving flow (handed back to the driver on the spot) and from Waste ("Arrived bad? Make a return instead"); currently a draft is only created automatically on `close_delivery`. (The `refunded` check constraint was already fixed in migration 0005) |
| P0 | Bake Plan (required reason, 6-second undo, Extra batch) | A new table for Extra Batches (for example `bake_extra_batches`) and a definer function; currently `bake_plans.actual_quantity` is locked by `bake_plans_guard` for **all roles** after confirmation, so for the Owner to change a confirmed number another new definer function is also needed |
| P0 | Owner Today → PlanReview → BuyReview → Drafts → wa.me → AskSent → Tracking (Orders tab) | `bake-plan`, `purchasing`, `agent` exist; order status must be able to store the three outcomes of "Supplier replied"; each message must store `opened_at` and the AskSent answer |
| P0 | The Insights Sell-out card, POS CSV upload, Waste recording (§0.5) | `insights`, `sales`, `stock`, `record_waste` exist |
| P0 | Demo mode (separate demo database + Reset, sample photos with stored results, Mark as sent); English; undo bar; 5–6 hand-written Playwright paths | `demo-bakery` is currently a seeded test shop, to be used as the seed for the demo database; add a Reset function and an hourly schedule. The isolation method is pending the user's decision |
| **P1 bonus** (during real use on 6–7 Dec, only if there is time) | Quick Confirm + Calibration counts (§3.4); automatic `photo_issue` prompts; IndexedDB outbox (resume uploads after closing and reopening the app) and `storage.persist`; Insights Slowing down and Bundle; Stock adjustment; Settings fully editable; Android vibration; rewrite in XState + `createTestModel`; self-service password reset | Add `photo_issue` to the prompt; storage for Calibration counts |
| **P2 roadmap** | Boxes; reading the scale; "someone is receiving this delivery"; Chinese, Malay; expiry of the photo link page `/r/<id>` | — |

---

## 10. How to test (Working product is 40%)

### 10.1 Flow tests

- P0: 6 hand-written Playwright paths covering every edge in the §3 diagram: normal receiving (with rejections, labels and a Spot Check), no order and the invoice skipped (+ Add item), a delivery with no labels (flour), one item timing out and switching to manual, pressing Retake to retake, leaving midway and then Continue. Plus 2 Owner paths: entering sending from a Return and then pressing Not now; Skip on the middle one of three messages. Plus 1 demo path: enter the demo → receive a delivery with sample photos → Mark as sent.
- P1: after switching to XState, use `createTestModel` and `getShortestPaths` from `xstate/graph` to generate paths that "reach every state at least once" (References §3). Pin the version `xstate@5`; don't install `@xstate/test` or `@xstate/graph`.

### 10.2 Mock data for AI responses

ILMU responses are mocked with fixed JSON files, one for each of: fresh with high confidence, questionable, spoiled (with `defect_locations`), `hidden_or_unclear` not empty, malformed JSON, timeout, `photo_issue: dark`. Each must have a test verifying that the screen reaches the matching state in the §3 table.

### 10.3 Day 1 real-device test checklist

One Android (Chrome) and one iPhone; the iPhone must be tested once in a Safari tab and once as a PWA installed on the home screen (Tools §3):

- [ ] `capture="environment"` opens the rear camera, returns to the app after the photo, and the page state is still there
- [ ] "Choose from gallery" can pick a photo; iPhone HEIC photos are correctly converted to JPEG for upload
- [ ] Orientation is correct after compressing to 1600 px (one portrait shot, one landscape shot)
- [ ] Take 3 photos in airplane mode → network back → all 3 upload, with no duplicates (P0: app not closed; P1: closed and reopened)
- [ ] A `wa.me` link opened from the home-screen PWA goes straight into WhatsApp with the message prefilled
- [ ] Switching back from WhatsApp, the app asks "Did that message go out?"
- [ ] After opening WhatsApp, close the app from the multitasking screen, then open it from the home screen: the app goes straight to AskSent, asks about the same message, and does not re-send
- [ ] The buttons in the bottom panel can be tapped on the text on iPhone too (an old vaul bug; confirm after switching to Base UI)
- [ ] With flour on hands, tap the 72 px and 88 px buttons 20 times each and record the mis-taps (have Staff actually try it)
- [ ] Whether the 8-second and 15-second waiting thresholds are reasonable on the shop's real network
- [ ] Timing: Staff's actual operating time (from pressing the first button to Done, minus time waiting for the AI)

### 10.4 User testing

On the evening of 5 Dec, before handing it to the bakery, have a Staff member actually receive a delivery following the §3 flow, timing it and noting every hesitation.

---

## 11. Numbers to record (for Real User evidence and the demo)

Record only the necessary operating events that involve no personal privacy:

| Number | Where it's used |
|---|---|
| Staff operating time and total time for each Delivery, recorded separately | Compared with the bakery's current inspection time: "X minutes before, Y minutes now" |
| Number of items people looked at, number of times the AI's judgement was changed (split into misses and false alarms, per ingredient) | Talking honestly about the AI's performance in the demo, counts only, no rates |
| Rejected Quantity and amount, Return outcomes (on the spot / claimed later, success or not) | The results numbers in the demo (1:45 in proposal §13) |
| Seconds from the Owner opening to finishing sending in the evening | Proving "3 minutes" |
| Number and reasons of Bake Plan changes, number of Extra batches | Improving the forecast |
| Calibration count for each ingredient | Showing in the demo that the rule is working |

---

## 12. Still open / to be measured

| Item | Status |
|---|---|
| Red, amber | **Decided** (Q24) |
| Interface language | **Decided**: English first (Q24) |
| The two fields `photo_issue` and `defect_locations` | To be added to the ingredient prompt and schema in `prototypes/cv-eval/eval.py`, then measured once (R3). Until tested, §3.1 is shown only when the JSON has this field |
| The 8-second and 15-second thresholds | Inferred values, to be measured on day 1 |
| The Calibration threshold of "10 times" | Inferred value, adjusted by the number of samples photographed from 29 Nov to 4 Dec |
| How the bakery handles returns today (hand back to the driver on the spot? claim later? deadline?), and how long inspecting a delivery takes today | Ask when choosing the shop (R4); `G/productivity/to-questionnaire` can be used to make a questionnaire |
| What the photo link page (`/r/<id>`) looks like and its expiry | Not designed yet (P2) |
