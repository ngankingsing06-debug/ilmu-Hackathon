> **2026-12-04: superseded in direction.** The project became Stockvia for a baking-supplies shop (grilling-log Q41–Q45). The current plan is `stockvia-real-shop-spec.md` (v7.5): purchasing clerk, basket mining, a customer shop page with hosted payment (ADR-0011), on Vercel + Supabase. This proposal is kept as the original record.

# Project Proposal: RotiPilot (working name)
### An AI assistant for bakery receiving inspection, stock, bake planning and purchasing

Team: Chill chill (4 members) | Hackathon: ILMUcode: Jom Bina Hackathon (YTL AI Labs) | Version: 2026-11-28
Chinese version: `企划书.md` | Decision log: `grilling-log.md` | Terms: `GLOSSARY.md` | Architecture decisions: `docs/adr/`

---

## 1. One-liner

Staff take a phone photo of each delivery, and the system knows **how much arrived, how much is usable, and which supplier to send bad goods back to**. Every night it reads the POS sales records and tells the owner **how many of each item to bake tomorrow and which ingredients to buy**. AI drafts the purchase orders, price-negotiation messages and return requests. The owner taps confirm and they are sent on WhatsApp.

## 2. Why this shape: mapping to the judging criteria

The hackathon asks for a **working product** that a **real person we know** actually uses, built in one week (see `track-card.md`).

| Criterion | Weight | How we score |
|---|---|---|
| Working product | 40% | Build only the loop that runs reliably within a week: receiving → stock → sales → plan → order. Every AI judgment has a human confirmation step, so we never overclaim accuracy |
| Real-world usefulness | 30% | The real bakery starts using it on the evening of 5 Dec. No hardware to install, only phones. Each person adds only a few taps a day |
| Creativity | 20% | One CV flow reads three things (supplier invoice, ingredient condition, expiry date). Sell-outs and substitution purchases are inferred from POS data. Bad goods turn into return requests automatically |
| Demo | 10% | One full day told with a real bakery, real photos and real numbers (see §13) |

**Hard requirements checklist:** built with ILMUcode; substantial code written 1–8 Dec; live URL working until 14 Dec; GitHub repo with full commit history; demo video of 2 minutes or less; proof that a Real User used it; submission in English; no sensitive personal data; no API keys in the repo.

## 3. Real User and problem

**Real User:** a small bakery (still being chosen; selection criteria in §14).

A bakery faces three questions every day:
1. **How much of today's delivery can we use?** Cracked eggs, mouldy fruit or cream close to expiry should go back to the supplier.
2. **How many of each item should we bake tomorrow?** Bake too many and it is wasted. Bake too few and it sells out early, which is lost revenue.
3. **What ingredients do we still need to buy,** after the stock on hand and deliveries already on the way?

Today these run on the owner's memory. Bad goods often cannot be returned because there is no evidence, and nobody notices which bread sells out by noon every day.

## 4. Overview: the daily loop

```
 Delivery arrives        During service       After closing            Evening
┌────────────────┐     ┌──────────────┐     ┌────────────────┐     ┌────────────────────────┐
│ ① Receiving     │     │ POS as usual  │     │ ③ Sales analysis│     │ ④ Tomorrow's plan        │
│ Photo invoice   │ →   │ (no extra     │ →   │ sold / left     │ →   │ Bake Plan + purchase list│
│ Photo goods (CV)│     │  steps)       │     │ sell-out times  │     │ ⑤ AI agent drafts msgs   │
│ Photo expiry    │     └──────────────┘     │ substitution    │     │ Owner taps OK → WhatsApp │
│ Bad → Return    │                          │ trends / bundles│     └────────────────────────┘
└────────────────┘                          └────────────────┘
   ↓ only the accepted quantity enters stock   ② stock = received − production × recipe − waste
```

## 5. Modules (one-week MVP)

### M1 Receiving inspection (CV core, see §6)
- **Photo of the supplier invoice** → AI fills in items, quantities and unit prices, and highlights lines that do not match the purchase order.
- **Photo of the goods** → AI rates each ingredient fresh / questionable / spoiled and describes the defects it sees.
- **Photo of the expiry label** → the expiry date is recorded. Items close to expiry appear on a "use first" list.
- After staff confirm each line, the system records **delivered = accepted + rejected**. **Only the accepted quantity enters stock.**
- Any rejection creates a **Return** draft with photo, quantity, the matching delivery and invoice, and the remedy asked for (replace or refund). The owner confirms it and sends it on WhatsApp. Past a supplier's return window, the system stops suggesting a return.

### M2 Stock
- Stock is a **ledger of movements**: received (accepted at inspection), consumed (production × recipe), waste, and count adjustments. **The same ingredient is never deducted twice**, which removes the double-counting concern in the original plan.
- Bakery ingredients are used up **when baking**, so stock is reduced by "today's actual production × Recipe", not by units sold.
- Ingredients that go bad in the shop are recorded as **Waste** (not a Return), and reports show how much money was wasted.

### M3 Sales analysis (from POS)
- Each day the system works out, for every product, **how many sold, how many are left (= produced − sold), and which sold best**.
- **Sell-out detection:** when an item ran out, inferred from the time of its last sale on the POS.
- **Substitution detection:** after A sells out, whether a similar B sells faster than usual.
- **Trends:** weekend and festive patterns, and products in long-term decline.
- **Bundles:** products often bought together, with promotion ideas written by AI.

### M4 Bake Plan and purchase suggestions
- Every night the system produces tomorrow's **Bake Plan**: how many of each product, with the reason.
- It then produces a **purchase suggestion**: ingredient needs from the Recipes, plus a buffer, minus usable stock and deliveries already on the way, rounded up to pack sizes (for example 25 kg flour bags).
- The owner can change any number and sees the new total cost straight away.

### M5 AI agent (ADR-0003: the agent prepares, a human presses send)
- Drafts one **purchase order** per supplier.
- For suppliers that are **not Contract Suppliers**, drafts a **negotiation message** based on past purchase prices. Contract Suppliers are never negotiated with.
- Drafts **return requests**.
- The owner taps OK, then confirms. WhatsApp opens with the message filled in, and it is sent from the owner's own number.
- **Payments are recorded only** (paid, unpaid, monthly terms, due date). The system never moves money.

### M6 Roles and permissions
| | Owner | Staff (counter staff, bakers) |
|---|---|---|
| Login | Phone number + password | Shared shop device, 4-digit PIN |
| Receiving photos and confirmation | ✓ | ✓ |
| Confirm the Bake Plan | ✓ | ✓ |
| See Recipes, costs, purchase prices | ✓ | ✗ (the server and database never return this data to staff) |
| Confirm orders, returns, negotiation | ✓ | ✗ |

## 6. Computer vision design (focus)

### 6.1 Principles (ADR-0002)
- **No model training.** We use the organiser's own **ILMU vision models**. Their docs confirm that `ilmu-v3.1` and `ilmu-mini-v3.3` accept images and support JSON output.
- **AI suggests, a human confirms.** Whenever the AI is unsure, the line goes to **Needs Inspection** and does not count as usable stock until someone confirms it.
- **CV looks at ingredients, documents and labels only, never at customers** (ADR-0005).

### 6.2 Pipeline
```
Phone photo (PWA camera input)
  → client fixes rotation, resizes to 1600 px on the long side (~40 KB)
  → server calls ILMU in JSON mode
  → code validates the JSON (one retry; if it still fails, the line goes to a human)
  → decision rules (6.4)
  → staff confirmation screen: one card per item with the AI verdict, defects and photo
  → writes the inspection result, stock movements and return draft
```

### 6.3 Three CV tasks and the JSON each returns
| Task | What the model returns | Used for |
|---|---|---|
| Invoice | `supplier, date, lines[item, quantity, unit, unit_price, line_total], total` | Pre-fills delivered quantities and prices; the prices back up negotiation |
| Ingredient condition | `items[name, count_visible, count_defective, status, defects, evidence], overall, hidden_or_unclear, confidence` | Accept / reject / Needs Inspection |
| Expiry date | `product, expiry_date, date_text_seen, legible` | Use-first list, near-expiry alerts, preventing Waste |
| (stretch) Scale reading | `weight, unit, legible` | Reads the scale display to fill in weight; type it by hand if unreadable |

The prompts and parsing code are already written in `prototypes/cv-eval/eval.py` and can move into the product.

### 6.4 Decision rules (starting values, tuned from the evaluation)
| AI verdict | What the system does |
|---|---|
| `fresh` with confidence ≥ 0.7 | Accepted by default; staff confirm at a glance |
| `questionable`, or confidence < 0.7, or `hidden_or_unclear` not empty | **Needs Inspection**: staff must check it themselves, then accept or reject |
| `spoiled` | Suggested rejection; staff confirm the rejected count or weight, then a return draft is created |
| Expiry `legible=false` | Staff type the date or retake the photo |
| Any invoice field is null | Left blank for staff to fill in |

**The worst error is calling a bad item good**, so the rules lean cautious: one extra human check is better than missing bad goods.

### 6.5 Weight
Weight is not estimated by vision. Weigh the whole batch, then weigh the rejected items separately: **accepted = delivered − rejected**. Weights are typed in or read from a photo of the scale display, and a person confirms them. Items counted by the piece (such as eggs) use counts.

### 6.6 Acceptance targets (cv-eval run, around 1 Dec)
Tested on 20–30 real photos from the bakery, with both good and bad samples:
| Metric | Target | If missed |
|---|---|---|
| Recall on spoiled items (bad goods caught) | ≥ 90% | Switch model (e.g. `ilmu-v3.1`), or send that ingredient type to manual inspection every time |
| Valid JSON rate | ≥ 95% | Add retries or switch model |
| Invoice total exactly right | ≥ 80% | AI pre-fills items only; people fill in quantities and prices |
| Legible expiry dates read correctly | ≥ 90% | Manual entry, with AI as a hint |
| Median latency | ≤ 8 s | Take photos first and judge them in the background |

If every target fails, use the fallback in ADR-0002: photo evidence plus a manual checklist.

### 6.7 Cost and limits
- Per photo: about RM0.001 on `ilmu-mini-v3.3` and RM0.01–0.03 on `ilmu-v3.1`. At 20 photos a day that is under RM20 a month.
- Rate limit: 60 requests per minute per model, far more than one shop needs.
- All ILMU API data is processed and stored in Malaysia.
- Known weaknesses: the model sees only the surfaces in the photo; counts are approximate; there is no public vision benchmark for these models. That is why we test first and keep human confirmation.

## 7. Data and algorithms (all numbers are computed in code; ILMU only explains them and writes copy)

**① True demand on a sell-out day.** From same-weekday days without a sell-out, find F(T): the share of a day's sales normally sold by time T. Estimated demand on a sell-out day = units sold ÷ F(T).
> Example: kaya rolls normally reach 70% of daily sales by 2 pm. Today they sold out at 35 units at 2 pm → estimated demand ≈ 50, so about 15 sales were lost.

**② Tomorrow's forecast.** Median demand over the last 4–8 same weekdays (sell-out days corrected by ①) × trend factor (last 2 weeks ÷ previous 2 weeks, capped to 0.8–1.2) × festive factor (CNY, Hari Raya, Deepavali, Christmas and so on: from last year's data if available, otherwise set by the owner).

**③ Never decide from one day.** Suggest baking more only if the item sold out early on at least 3 of the last 4 same weekdays. Each increase is at most +10–20% and comes with evidence ("sold out before 2 pm on 3 of the last 4 Tuesdays"). After an increase, watch whether Waste rises.

**④ Substitution.** After A sells out at time T, compare similar product B's sales rate after T with B's normal rate in the same window. A ratio above 1.3, repeated over several days, is reported as "customers who could not get A bought B instead".

**⑤ Long-term decline.** Last 4 weeks vs the previous 4 weeks, a drop of more than 15% that sell-outs do not explain.

**⑥ Bundles.** From the line items of each Sales Receipt, compute support (≥ 2% of receipts), confidence and lift (≥ 1.5) for product pairs. Take the top 5; AI writes the promotion copy.

**⑦ Purchase quantity.**
> Ingredient need = Σ (planned production of each product until the next delivery × Recipe quantity)
> Suggested order = need + buffer − usable stock (excluding stock that expires before it would be used) − deliveries on the way, rounded up to the pack size
>
> Example: 38 kg of flour needed before the next delivery, a 5 kg buffer, 12 kg in stock, nothing on the way → 38 + 5 − 12 = 31 kg → 25 kg bags, **round up to 2 bags (50 kg)**. The owner can change it to 1 bag.

## 8. Daily use
| When | Who | What | Taps |
|---|---|---|---|
| Morning | Baker | Check today's Bake Plan → "Done as planned"; change only items that differ | 1–3 |
| Delivery arrives | Counter staff | Photo invoice → photo goods → photo expiry labels → confirm each line | About 1 minute per delivery |
| After closing | System | Sync POS (automatic once Loyverse, EasyStore or Shopify is connected; for other POS the Staff closing the counter upload the day's export on the counter computer, about 1 minute, not the Owner's time) | 0 |
| Evening | Owner | Review today's summary, tomorrow's plan and the purchase list → OK → send on WhatsApp | About 3 minutes |

## 9. Architecture (ADR-0004)
- **Frontend:** Next.js (TypeScript) PWA, mobile first and installable; photos come from the browser's camera input, which works on Android and iPhone.
- **Backend:** Next.js server routes. Only the server calls the ILMU API; the key lives in environment variables.
- **Data:** Supabase (Postgres, auth, photo storage). Row Level Security makes Recipes, costs and prices readable by the Owner only.
- **Hosting:** Vercel (the live URL).
- **Built with:** ILMUcode (a hard requirement).

**Tables (first draft):** `suppliers` (Contract Supplier flag, return window, WhatsApp number), `ingredients` (unit, pack size), `deliveries` / `delivery_lines` (delivered, accepted, rejected, unit price, expiry, AI verdict, confirmed by), `returns` (quantity, photo, remedy, status), `stock_movements` (received, consumed, waste, adjustment), `products`, `recipes` (Owner only), `bake_plans` (planned, actual, confirmed by), `sales_receipts` / `sales_lines`, `purchase_orders` / `purchase_order_lines` (status, sent at, payment status, due date), `users` (role: owner / staff).

## 10. Out of scope (and roadmap)
| Not in the MVP | Why | Roadmap |
|---|---|---|
| Real automatic payment, logistics, AI negotiating by itself | Real money and KYC; the Terms forbid collecting financial account data; could damage supplier relationships (ADR-0003) | DuitNow/FPX payment gateway, WhatsApp Business API, with limits the owner approves |
| Cameras watching customers to infer purchase intent | Privacy, and not accurate enough (ADR-0005) | Not planned |
| Fixed cameras for stock counting, smart scales | Hardware install; not usable within a week (ADR-0001) | Bluetooth scale (Android) |
| Training our own CV model | Not enough data (ADR-0002) | Fine-tune later on photos the shop has confirmed |
| A "customer asked for a sold-out item" button | Extra work for staff (Q17) | Not planned |

## 11. Roles (4 roles, people to be assigned)
| Role | Owns |
|---|---|
| R1 Frontend | PWA screens, photo flow, confirmation cards, the owner's evening summary |
| R2 Backend + data | Database and RLS, POS import, stock ledger, forecast, sell-out, substitution, bundles, purchase maths |
| R3 AI | ILMU prompts, cv-eval testing, decision rules, the agent's order, negotiation and return messages, AI explanations |
| R4 Real-user lead | Choose the bakery, get consent (Terms 16.1), get POS data, take photos, train the bakery, collect proof of use, edit the demo video |

## 12. Schedule
| Date | Goal | Done when |
|---|---|---|
| 29–30 Nov | Choose the bakery; get POS history; take 20–30 photos; run cv-eval; get written confirmation from the organiser (see §14) | Model and thresholds chosen |
| 1 Dec | Repo, Supabase, Vercel, login and roles | Live URL loads and login works |
| 2 Dec | M1 receiving: three CV tasks, confirmation screen, return draft | One delivery processed end to end with real photos |
| 3 Dec | M3 POS import, sold and left, sell-out; M2 stock ledger | Reports correct on imported history |
| 4 Dec | M4 forecast, Bake Plan, Recipes, purchase suggestion | System matches a hand calculation for one product and one ingredient |
| 5 Dec | M5 WhatsApp orders, negotiation, returns; permission tests → **hand over to the bakery in the evening** | The owner completes the evening flow alone |
| 6–7 Dec | Real use, bug fixes, proof of use, demo video | At least 2 days of real receiving and planning records |
| 8 Dec morning | Submit (deadline 12 pm, 2 hours of buffer) | All 4 submission items in |

## 13. Proof of use and the demo (2 minutes)
**Proof:** screen recordings of the owner using it; a one-line statement from the owner (Chinese or Malay with English subtitles); screenshots of real receiving, return and order records. Everyone shown agrees beforehand; no customers on camera.

**Demo script:**
- 0:00–0:15 Problem: the owner says "I can't return bad goods without proof" and "kaya rolls sell out by noon every day"
- 0:15–0:50 Receiving: photo of the invoice → filled in; photo of the egg tray → AI marks 2 cracked eggs → confirm → return message sent to the supplier in one tap
- 0:50–1:20 After closing: POS sync → "Kaya rolls sold out by 2 pm on 3 of the last 4 Tuesdays, about 15 sales lost (about RM40)"; bundle suggestion
- 1:20–1:45 Evening: tomorrow's Bake Plan and purchase list → owner changes one number → OK → WhatsApp order sent
- 1:45–2:00 Results: days of real use, bad goods caught, money saved; built with ILMUcode + ILMU API

## 14. Risks and mitigations
| Risk | Mitigation |
|---|---|
| No suitable bakery by 30 Nov | Selection criteria: ① the owner will use it daily on 5–8 Dec and agrees to be recorded; ② a POS that exports history; ③ perishable ingredients delivered every week; ④ at least one supplier without contract prices. Without ②, fall back to production and leftovers only, with no bundles |
| The POS has no API | The Staff closing the counter drop the day's export (CSV, Excel or zip) on the counter computer's upload link, about 1 minute; the Staff on shift get an alert 1 hour after closing if nothing came. Which POS the shop uses is still to be confirmed (design: `pic/stockvia-shop-8-pos-connect.png`, 2026-12-07) |
| ILMU vision is not accurate enough | Switch model or send to humans per §6.6; the last resort is the ADR-0002 fallback |
| Writing code early breaks Terms 8.3 | We asked the organiser in person and were told it is allowed. The Terms say substantial code must be written 1–8 Dec; if that is ruled a breach, the team accepts the risk, because a product a real bakery wants matters more than the ranking (decided 2026-11-29) |
| The bakery is too busy to use it much | R4 is at the shop every day on 5–7 Dec; the daily flow takes minutes |
| Not enough time | Priority M1 > M3 > M4 > M5; if M5 runs late, keep only the order message |
| Data and privacy | Collect only what is needed, no customers on camera; keys only in server environment variables |

## 15. Open items
- Which bakery, and which POS (by 30 Nov)
- Who takes which of the 4 roles
- Written confirmation from the organiser about starting early
- ILMU API key and the cv-eval results, which decide the model and thresholds
- Product name (RotiPilot is a working name)

## References
- Hackathon analysis: `track-card.md` | CV research: `research/cv-options.md` | CV test harness: `prototypes/cv-eval/`
- Architecture decisions: `docs/adr/0001`–`0005` | Original plan: `00-original-plan.md`
