# DESIGN.md — RotiPilot

RotiPilot's own visual specification, 2026-11-29, version 1.2 (1.1: per design review round 1, revised contrast, the receiving layout and the demo store; 1.2: per round 2, added touch sizes, choice chips, segmented choice, date shortcuts, the tracking line, charts and the buttons on the suspicious-item card). The format follows Google Stitch's DESIGN.md (9 sections), from VoltAgent/awesome-design-md (MIT, commit `fcc7028`). It is based on `design-md/uber/DESIGN.md` from that repository; the rules are in `research/awesome-design-md.md`; the user's choices are recorded in grilling-log Q24. Only the rules are borrowed, not Uber's name, logo or proprietary fonts.

When writing the frontend, colours, font sizes, corner radii and spacing all follow the tokens in this file; interaction behaviour (undo, waiting, state machines) follows `interaction-design.md`. Interface text is in English.

---

## 1. Visual Theme & Atmosphere

- **Like a tool, not like an ad.** Staff receiving at the back door have flour on their hands and a driver waiting, and must see the next step at a glance. So there is only black, white and grey, contrast pushed to the maximum, and only one black primary button per screen.
- **Mainly black and white, with two functional colours as exceptions.** Uber's original specification has no status colours. Ours is food inspection, so two functional colours are added, and they may only be used for these two things:
  - **Red**: suspected spoiled (spoiled) and rejection (Reject, Rejected Quantity, Return).
  - **Amber**: Needs Inspection (the AI isn't sure and a person needs to look), and the same kind of "a person has to look before going on": the line where the invoice and the order don't match.
  - Everything else, including "fresh", "done" and "success", uses black, white and grey, never green.
- **Black blocks and white blocks alternate**, as the focal points of a screen: for example "Tomorrow is ready" on the Owner's Today, and the most important line on the purchasing page.
- Character: crisp, trustworthy, no frills. No illustrations, gradients or glass effects.

## 2. Color Palette & Roles

| Token | Value | Use |
|---|---|---|
| `--black` | `#000000` | Primary buttons, titles, main text, focal black blocks |
| `--white` | `#FFFFFF` | Page background, text on black blocks |
| `--gray-50` | `#F3F3F3` | Card background |
| `--gray-100` | `#E2E2E2` | Dividers, secondary chip background, progress bar track |
| `--gray-400` | `#AFAFAF` | Placeholder text, reference lines in charts (not used on text that must be read) |
| `--gray-500` | `#757575` | Inactive tabs, steps not yet reached on the progress bar (4.61:1 on white) |
| `--gray-600` | `#5E5E5E` | Secondary text (explanations, formulas) |
| `--gray-800` | `#282828` | Button pressed |
| `--red` | `#D92D20` | **Only for** suspected spoiled and rejection: the **borders** of cards and buttons, the background of numbered dots |
| `--red-ink` | `#B42318` | **Only for** the **text and icons** of suspected spoiled and rejection: `×` label text, Reject text, rejected numbers |
| `--red-bg` | `#FEE4E2` | Background of red labels |
| `--amber` | `#B54708` | **Only for** Needs Inspection: the text and icon of the `!` label |
| `--amber-bg` | `#FEF0C7` | Background of Needs Inspection cards and labels |
| `--amber-line` | `#F79009` | The 2px border of Needs Inspection cards |
| `--focus` | `#276EF1` | Only for the keyboard focus ring (accessibility), not used anywhere else |

Stockvia operational palette (since grilling-log Q42; values in `app/src/app/tokens.css`): `--navy` `#172A43` for headers, focus borders and dark chips; `--gold` `#FFD95A` for primary buttons and highlight cards (informational banners use a gold card, never amber, which stays for things that need a person); the grays and functional colours above keep their roles.

Chart colours (Reports sales trend, design `result/prototypes/reports-trend`, 2026-12-07; values in `app/src/app/tokens.css`): `--chart-forecast` `#8F6B00` for the dashed forecast line and its hollow dots (4.92:1 on white, above the 3:1 a graphic needs), `--chart-forecast-ink` `#7A5C00` on `--chart-forecast-bg` `#FFF8DB` for the forecast pill's text (5.87:1), `--chart-grid` `#EEF1F5` for horizontal gridlines (never carries meaning). `--chart-previous` `#D64545` for Compare's previous period, a solid line with small dots (4.38:1 on white; user 2026-12-07, `pic/reports-trend/07`); it is not the spoiled/reject `--red`. The main line is `--navy` over a `--gold` fade, straight from point to point: each day's own number up to 92 days, each week (or month) beyond (`pic/reports-trend/08`), with no 7-day average; a part week is a hollow `--navy` dot on a dashed end. Days with no POS import are hatched in `--gray-400`.

Setup sheet tiles (`pic/setup-sheets/01`, the user's design, 2026-12-07; values in `app/src/app/tokens.css`): the soft square behind each sheet's icon on Manage · Setup. `--tile-gold` `#FFF3CF` with `--tile-gold-ink` `#8A5A00` for Suppliers, `--tile-blue` `#E6EEF8` with `--tile-blue-ink` `#3B5B85` for items, `--tile-mint` `#E8F3EE` with `--tile-mint-ink` `#2F6B52` for the count. The Reports pairs tables (`pic/pairs/01`) reuse the gold and blue pairs for the Watch and New pills (`#8A5A00` on `#FFF3CF` and `#3B5B85` on `#E6EEF8` both pass 4.5:1); Stable uses `--status-good`. The mint is not the completed-stage green.

ILMU sidebar (the user's design image, 2026-12-07; values in `app/src/app/tokens.css`, used only in `app/src/app/owner/ilmu.css`): a white panel with ILMU's own purple. `--ilmu` `#6D4AE0` for the send button, the progress bar, the avatar and the current-step dot (white on it is 5.67:1); `--ilmu-ink` `#5B3CC4` for purple text (7.27:1 on white, 6.33:1 on `--ilmu-bg`); `--ilmu-bg` `#F1EDFE` for the status badge and the current step's row; `--ilmu-line` `#E2DBFB` for the chip and card borders. Finished steps use the completed-stage green (`--status-good` on `--status-good-bg`). Purple is ILMU's identity, never a state: every step also has its word (Done, In progress…, Pending, Waiting for you).

Owner Orders page (`app/src/app/owner/orders/orders.css`, 2026-12-08; values in `app/src/app/tokens.css`, prefix `--ord-`): the summary-card icon pairs (blue, gold, red, violet), the change pills, the table head and opened-row tints, and the status pills (good, blue, amber). The values were moved here unchanged from the page's own stylesheet so the token guard passes; they have not yet been checked against the rules below (red only for spoiled/reject, contrast).

Customer shop palette (pic/v3-customer, grilling-log Q55; values in `app/src/app/tokens.css`, used only under `main.shop` in `app/src/app/shop/v3.css`, so Owner and Staff keep navy + gold): `--cust-ink` `#000000` (buttons, black cards, "+"), `--cust-paper` `#FFFFFF`, `--cust-box` `#F4F4F4` (cards), `--cust-field` `#F2F2F2` (inputs, search), `--cust-line` `#E8E8E8` (row dividers), `--cust-chip-line` `#D6D6D6` (unselected chip border), `--cust-mute` `#6B6B6B` (secondary text; about 5.3:1 on white and 4.9:1 on `--cust-box`), `--cust-off` `#E4E4E4` with `--cust-off-ink` `#767676` (the disabled grey "+"), `--cust-photo` `#F1EDE6` (product picture tile), `--cust-backdrop` `#E6E6E6` (outside the 480px column on wide screens).

Stockvia landing page palette. The original rules above describe RotiPilot’s operational screens.

| Token | Value | Landing usage |
|---|---|---|
| `--landing-paper` | `#F7F7F3` | Header and demo entry surface, display copy on navy |
| `--landing-ink` | `#142740` | Sales-signal background and text on the light surface |
| `--landing-gold` | `#FFDA78` | Owner entry and signal highlight |

Rules:
- Colour never expresses a state on its own. Every state has **text + icon + shape** together: suspected spoiled is `×` + "Looks spoiled" + red border; Needs Inspection is `!` + "Please check" + thick border; fresh is `✓` + "Looks fresh" + a normal card (WCAG 1.4.1).
- Contrast (calculated with the WCAG formula; check again with a tool once the frontend is written):
  - `--red-ink` is 5.45:1 on `--red-bg` and 6.57:1 on white; `--red` is only a border, never small text (on `--red-bg` it is only 4.01:1, which fails).
  - `--amber` is 4.78:1 on `--amber-bg`.
  - `--gray-500` is 4.61:1 on white; `--gray-600` is 6.48:1 on white and 5.84:1 on `--gray-50`.
  - `--gray-400` is only 2.19:1 on white, so it is not used on text that must be read; the same goes for struck-through old numbers and the "0" in tables, which use `--gray-600` instead.
  - `--gray-500` is only 4.15:1 on `--gray-50`: **it must not be placed on the card background**; secondary text inside cards always uses `--gray-600`.
- Amounts and prices appear only on Owner screens; Staff screens never show any `RM`. **One exception (grilling-log Q47, 2026-12-04):** on a Staff screen for a customer's pickup or door-payment order, the amount to collect from that customer may be shown (the selling price the customer already sees), in an element marked as the amount to collect. Costs, revenue, margins and Supplier prices never appear on Staff screens; a test enforces both.

## 3. Typography Rules

Font: **Inter** (the open-source substitute the Uber specification suggests). Numbers use `font-variant-numeric: tabular-nums` so amounts and quantities line up.

| Level | Size / line height | Weight | Used for |
|---|---|---|---|
| Display | 32 / 36 | 700 | Sales on the Owner's Today, big numbers after calibration |
| Title | 20 / 26 | 700 | Screen titles |
| Heading | 15 / 20 | 700 | Card titles |
| Body | 14 / 20 | 400 | General text, the AI's descriptions |
| Body strong | 14 / 20 | 600 | Item names in lists |
| Caption | 12 / 16 | 500 | Explanations, formulas, "why" |
| Button | 16 / 20 | 600 | Primary buttons |
| Chip | 12 / 16 | 600 | Status labels |

- Minimum font size 12px. Main content on phones is no smaller than 14px.
- No all-caps sentences; buttons use sentence case ("Done as planned").
- What the AI says is shown in quotation marks, set apart from the system's own text: "2 eggs cracked, yolk leaking."

## 4. Component Stylings

**Buttons** (all pill-shaped, `border-radius: 999px`)
- Primary: black background, white text, **72px** high (photo, Next and Done at the bottom of the receiving flow, and Done on the Staff Bake Plan, per pic/01) or 56px (other screens), full width. Pressed: `--gray-800`. Only one per screen. When it can't be pressed yet, use 35% opacity and write the reason above it ("Pick 5 or 6 to continue").
- Secondary: white background, black text, 1.5px black border.
- Danger (Reject): white background, 1.5px `--red` border, `--red-ink` text. Once a rejection is confirmed, the number and label use `--red-ink`.
- Quiet: no border or background, `--gray-600` text, used for "Not now" and "Skip".
- Two decision buttons side by side (Accept / Reject) in Needs Inspection and in the spot check are **the same size and neither has a black background**, so no default answer is implied.

**Cards**
- `--gray-50` background, 16px corner radius, no shadow, 16px padding.
- Needs Inspection: `--amber-bg` background + 2px `--amber-line` border.
- Suspected spoiled: white background + 2px `--red` border.
- Focal black block: black background, white text; the buttons inside are reversed, white background with black text.

**Status labels (chip)**: pill-shaped, 12px text, icon first. **They only show status and cannot be tapped**; anything tappable that looks like a chip always uses the choice chips below.
- `✓ Looks fresh`: `--gray-100` background, black text.
- `! Please check`: `--amber-bg` background, `--amber` text.
- `× Looks spoiled`: `--red-bg` background, `--red-ink` text.
- `Spot check`, `Checked by hand 6 of 10`: white background, 1px `--gray-100` border.

**Choice chips** (single choices other than Staff names, reasons, Switch and Retake): pill-shaped, **48px** high, 14px horizontal padding, 14px text; unselected is `--gray-100` background with black text, selected is black background with white text. If a row doesn't fit, wrap to the next line; don't shrink.

**Reason chips** (Bake Plan "Why different?", Throw away "Why?"): a kind of choice chip; unselected is white background + 1.5px `--gray-500` border (placed on a `--gray-50` card), selected is black background with white text; labels use short words (Ran out / Machine / Sold out / Other), so three fit on one line.

**Segmented choice** (each rejected item's "Back to driver / Claim later", Owner / Staff): two segments side by side of equal width, 48px high; selected has a 2px black border, unselected a 1.5px `--gray-500` border (4.61:1 on white, meeting the 3:1 of WCAG 1.4.11), both on a white background.

**Date shortcuts** (shelf life): a row of 4, 48px high, `--gray-50` background: "Today +3" "+7" "+30" "Type".

**Text buttons** (Retake, Change, Change count): no border, `--gray-600` text with an underline, 14px, **tap area 48px high** (visually text, but the hit area is the whole block).

**Suspicious-item card** (suspected spoiled): the photo can be tapped to enlarge (magnifier icon at the bottom right); below the photo, the numbered problem positions; below that, one line "AI: 2 bad · Change count · Retake"; at the very bottom, two 56px buttons of the same size, "× Reject 2" and "Accept all 300". Once pressed, the card collapses into one line "Eggs · Rejected 2 · kept 298 · Change", and the undo bar appears at the bottom.

**Switch**: a 44×26 track, but the whole title row (≥ 48px high) is the tap area.

**Tracking line (追踪条)** (orders, Returns): each stop is a 24px dot with 12px text; done stops are black with a white tick, the current stop is white with a black border, and stops that move forward automatically use a `--gray-500` border and `--gray-600` text.

**Charts (图表)**: today's line is a 3px solid black line, the reference line is a 2px dashed `--gray-400` line (the reference line carries no text that must be read; labels beside it use `--gray-600`); axis text is 12px `--gray-600`.

**Number input**: a "− number +" stepper, pill-shaped, 1.5px black border, each key ≥ 48×48px; a changed value gets a border thickened to 2px. Weights use a text field with a "kg" suffix.

**Undo bar**: at the bottom of the screen, above the primary button, black background with white text; the result on the left ("Rejected 2 eggs"), "Undo" on the right (white text with an underline); it slides out after 6 seconds.

**Bottom panel (confirm sending)**: white background, 24px top corner radius, backdrop `rgba(0,0,0,.5)`. Two buttons stacked vertically, neither a black primary button.

**Photos**: 8px corner radius; problems the AI points out are described by position in a numbered list below the photo, **no boxes drawn on the photo** (`interaction-design.md` §3.2).

**Tab bar**: white background, a 1px `--gray-100` line on top; the selected icon and text are black, the others `--gray-500`. Staff have 3 tabs, the Owner 5.

**Layout for per-item confirmation in receiving** (default approach; the user can change it to "one card at a time"):
- A card list, one card per item; the Accept / Reject / Open photo buttons inside a card are **56px** high, and each stepper key is ≥ 48px.
- A fixed **72px** black Next at the bottom ("Next · expiry labels"), grey (not pressable) until every item has a decision.
- Every card has "Retake".
- After each decision, the undo bar appears above Next for 6 seconds.

## 5. Layout Principles

- Mobile first, design width 375px; 16px of space on the left and right of the content.
- Spacing uses only multiples of 4: 4, 8, 12, 16, 24, 32. 12px between cards.
- Primary actions sit in the bottom third of the screen, fixed at the bottom (above the tab bar).
- Order of information: **exceptions first, numbers after**. The Owner's Today puts Returns, AI Misses and Sell-out first, and sales after.
- Next to every suggested number, one line of "why" or the formula, in the Caption level.
- The top of the receiving flow has a 4-step progress bar: Invoice · Goods · Labels · Confirm.

## 6. Depth & Elevation

- **No shadows** by default; layering comes from background colours (white page → `--gray-50` card → black focal block).
- Only two things have shadows: the bottom panel (`0 -8px 24px rgba(0,0,0,.12)`) and the undo bar (`0 4px 16px rgba(0,0,0,.24)`), because they float above the content.

## 7. Do's and Don'ts

**Do**
- Use text to make the state and the next step clear: "Please check" "Reject 2" "Return window ends 1 Dec 08:43".
- Use red for everything related to rejection; use amber for everything the AI isn't sure about.
- Keep Staff screens completely free of prices.
- The demo store has a persistent black banner at the top, "Demo store · sample data · resets hourly", with "Reset now" on the right (default approach; how the demo is isolated is pending the user's decision, see `handoff-autorun.md`).

**Don't**
- Don't use green for "fresh" or "success".
- Don't use red or amber to decorate or emphasise anything else (for example promotions or announcing new features).
- Don't use a triangle warning icon for neutral notices; `!` (an exclamation mark in a circle) is only for Needs Inspection.
- Don't show the AI's confidence number.
- Don't draw the AI's boxes on photos (not yet measured).
- Don't put two black primary buttons on one screen.
- Don't use swipe gestures as primary actions.

## 8. Responsive Behavior

- Below 375px: card padding drops to 12px; type sizes stay the same.
- Tablet and desktop: content centred, maximum width 480px, grey on both sides (`--gray-50`). Judges will probably open the demo store in a desktop browser and still see the phone layout.
- Touch targets ≥ 48×48px, primary buttons 72px high (receiving) / 56px (elsewhere). This applies to everything tappable, including the back key, names, reasons, Retake and Reset now.
- Minimum font size 12px (the step bar, the tracking line and chart axes too).
- The phone screens in the designs are 312px wide, corresponding to 375px on a real phone: 40px in the design ≈ 48px on the phone, 10px text in the design ≈ 12px on the phone. Use this ratio when measuring the designs.
- Switch off all motion under `prefers-reduced-motion: reduce`.
- Landscape: no special design; the layout just flows downwards as usual.

## 9. Agent Prompt Guide

A paragraph for the agent writing the frontend:

> Build the RotiPilot interface following `result/DESIGN.md`: white background, black text, `#F3F3F3` cards, 16px corner radius, no shadows; all buttons are pill-shaped, and each screen has only one black primary button (72px high in the receiving flow). Font Inter, numbers in tabular-nums. There are only two functional colours: red only for suspected spoiled and rejection (border `#D92D20`, text `#B42318`), amber `#B54708` / `#FEF0C7` / `#F79009` only for Needs Inspection; fresh and success use black, white and grey. Every state must have text, an icon and a shape together. Staff screens show no prices at all. The positions of the AI's problems are written in a numbered list below the photo, never as boxes drawn on the photo.

Quick reference:
- Primary button: `bg #000, text #fff, radius 999px, height 72px, font 16/600`
- Card: `bg #F3F3F3, radius 16px, padding 16px, no shadow`
- Reject button: `bg #fff, border 1.5px #D92D20, text #B42318`
- Buttons inside cards (receiving): `height 56px`; bottom Next: `height 72px, fixed`
- Needs Inspection card: `bg #FEF0C7, border 2px #F79009, label text #B54708`
