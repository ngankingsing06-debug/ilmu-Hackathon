# Grilling log (requirements breakdown record)

The conclusion of every round of questions and answers is recorded here; it is where the next session picks up. For terms see `GLOSSARY.md`; for decisions that are hard to reverse see `docs/adr/`.

## Decided

| # | Decision | Source |
|---|---|---|
| Q2 | Team name Chill chill, 4 people; each person's skills are not yet known | Round 1 |
| Q3 | The one-week version builds the closed loop "Inspection → simple stock → purchasing suggestions"; no POS connection and no automatic camera stock count for now | Round 1 (the payment part was raised again by Q6, see Open) |
| Q4 | Use only phone cameras and the scales the shop already has; install no hardware → ADR-0001 | Round 1 |
| Q5 | A mobile-first PWA at an online URL; the interface uses the shop's language, the submission materials are in English | Round 1 |
| Q7 | CV uses the ILMU VLM plus human confirmation, with no model training; if it works poorly, fall back to "photos as evidence + a manual checklist" → ADR-0002 | Round 2 |
| Q6 | The AI agent prepares everything: purchase orders, price-negotiation messages, Return requests; at the end the Owner presses confirm and sends them from their own WhatsApp. Payment only records a status and never handles money → ADR-0003 | Round 2 |
| Q9 | The bakery's 4 conditions: the Owner is willing to use it every day on 5–8 Dec and agrees to screen recording; it has a POS that can export its history; it receives perishable ingredients every week; it has at least one Supplier that is not a Contract Supplier. To be settled before 30 Nov | Round 2 |
| Q10 | The core CV features are the three on the receiving page: photograph the invoice, photograph the condition of the ingredients, photograph the expiry date. "Photograph the display case at closing" was felt by the user to add to Staff workload; it is replaced by working it out from POS data (see Round 3) | Round 2 |
| Q10+ | New feature: when a bad ingredient is photographed, ask "Did this arrive today?"; if yes, the agent prepares a Return request and follows it up | Round 2 (raised by the user) |
| Q11 | "Bill" means the customer's Sales Receipt (the POS sales record, with line-by-line detail for every transaction), used to analyse how much was sold, how much is left, what sells best and what runs short | Round 2 |
| Q13 | 4 roles: frontend, backend plus data, AI, and the person responsible for the bakery relationship | Round 2 |
| Q12 | Forecast: median of the same weekday × recent trend × holiday adjustment, adding back sales held down by Sell-outs; slowing down: last 4 weeks compared with the 4 weeks before; bundles: association rules (support/confidence/lift) computed from the line items of each transaction. All numbers are computed by code; ILMU only explains them and writes the promotion copy | Round 3 |
| Q14 | Every morning the baker presses "Done as planned" and changes only the items that differ | Round 3 |
| Q15 | Recipes are a one-time setup: photographed or dictated, then organised by ILMU and confirmed by the Owner; the first 10 products are entered first. **Only the Owner has permission to see Recipes** | Round 3 |
| Q16 | Returns: when bad goods are photographed on the receiving page, they are linked automatically to today's Delivery; goods that did not just arrive are recorded as Waste; each Supplier has a Return time limit; the Owner updates the status by tapping | Round 3 |
| Q17 | No cameras watching customers (→ ADR-0005). The Sell-out time is worked out from the POS; suggest baking more only when, for the same weekday, at least 3 of the last 4 times sold out early, and by at most +10–20% each time; Substitution is worked out from the POS; **no "the customer's product was sold out" button** | Round 4 |
| Q18 | The Owner logs in with phone number and password and can see everything; Staff use a 4-digit PIN and cannot see Recipes or prices; permissions are enforced on the server and in the database's RLS layer | Round 4 |
| Q19 | Daily flow: in the morning the baker confirms the Bake Plan → when deliveries come, Staff photograph the invoice, the goods and the labels → after closing, the POS syncs automatically → in the evening the Owner reads the summary, presses OK and sends the orders by WhatsApp. If the POS has an API, sync through it; if not, upload a CSV | Round 4 |
| Q20 | TypeScript + Next.js PWA + Supabase + Vercel; ILMU is called only from the server → ADR-0004 | Round 4 |
| Q21 | The proposal is written as two complete versions, Chinese and English (some team members read only English) | Round 4 |
| Q22 | Schedule: 29–30 Nov preparation → 1–5 Dec development, handed to the bakery on the evening of 5 Dec → 6–7 Dec real use and video filming → submission on the morning of 8 Dec | Round 4 |
| Q23 | The UI design is set to the bakery version (`pic/01–06`, source files in `prototypes/ui-design-bakery/`): dark with fluorescent lime, mobile-first, ordered by the daily flow, Owner and Staff separate. The three points added during design are all adopted: Return photos are sent as a link, Kaya is treated as made in-house by the shop, and Staff changing a Bake Plan quantity must choose a reason | 2026-11-28 confirmed by the user |
| Q24 | The visuals switch to direction C (strong black and white, based on the Uber DESIGN.md from awesome-design-md), with two functional colours added as an exception: red only for bad goods and rejections, amber only for items awaiting inspection; the interface is in English for now | 2026-11-28 confirmed by the user |
| Q25 | Scheduled automatic run at 2026-11-29 00:33: redo the 6 design images → put them into `pic/` without waiting for confirmation → write the real frontend in `app/` straight away. The user knows the risk under Terms 8.3 (substantial code to be written 1–8 Dec) and still chose to write early. The first commit still requires asking the user first (commit times stay in the history forever, and it would also carry the backend session's code) | 2026-11-28 confirmed by the user |
| Q26 | The competition-rule risks (Terms 8.3 writing code early, 8.2 building with ILMUcode) are carried by the user; **do not ask about them again or treat them as blockers**. The user's words: 「如果取消资格但是我的产品有人要就可以」 [If we are disqualified but someone wants my product, that is fine] — a real bakery wanting to use it matters more than the ranking. The user has asked the organiser in person and will not seek written confirmation | 2026-11-29 confirmed by the user |
| Q27 | The Staff "use first" list shows only the ingredient name, the expiry date and how many days are left, **not the quantity** (subtracting quantities before and after would reveal the Recipe) | 2026-11-29 confirmed by the user |
| Q28 | Staff only see how many of each product sold, how many are left and what time it sold out; revenue and "sales lost" are visible only to the Owner | 2026-11-29 confirmed by the user |
| Q29 | The real shop has no production history: during shop setup the Owner fills in "how many we usually make a day" for each product, which is used to work out past Sell-outs, with "estimate" marked in the reason; from the day they start using it, real production is used | 2026-11-29 confirmed by the user |
| Q30 | Deploy on the free tiers of Supabase + Vercel (per ADR-0004). The user registers the accounts; connection strings go only in `.env` | 2026-11-29 confirmed by the user |
| Q31 | The shop is still being found and will be settled before 30 Nov; once it is, ask the shop to export a POS sales record for us to import. The user applies for the ILMU key at console.ilmu.ai, and it goes only in `app/.env`; the user takes the test photos themselves (eggs, strawberries, cream, receipts and so on) and puts them in `result/prototypes/cv-eval/photos/` | 2026-11-29 confirmed by the user |
| Q32 | Ask decisions one question at a time, each with a recommendation; when the previous step is done, go straight on to the next, without waiting for planned dates | 2026-11-29 requested by the user |
| Q33 | The backend scoring review pauses after round 7 is complete (reviewed and fixed), instead of continuing under "keep reviewing until above 75". Start a new round when the live URL, a real shop and the frontend wiring are in place and the score has a chance of rising a lot; in between, only fix clear problems, without scoring. Reason: each round costs about 300k tokens, and rounds 4–6 each gained only 2–5 points (48 → 53 → 55); most of the remaining gap is not backend code | 2026-11-29 confirmed by the user |
| Q8 | Start the CV test prototype now (`prototypes/cv-eval/`). The user says the organiser allows starting early, but Terms 8.3 says the substantial code must be written 1–8 Dec, so getting written confirmation is recommended; until then, make no early commits to the real product's repo | Round 2 |

## Open

| # | Question | Status |
|---|---|---|
| Q1 | Real User: the direction is **a bakery**; which one is still being found; the requirement is that it can be used in a real business | Waiting for the user |
| Q6 | The limits of the AI's authority. In Round 1 the user added: bill trend analysis (holidays, weekends, products in long-term decline), product association mining (bundle promotions), predictive restocking, the AI agent paying, ordering and arranging logistics after OK is pressed, and also negotiating prices with Suppliers that have no Contract price | Follow-up in Round 2 |
| Q1 | Which bakery to choose (by the 4 conditions in Q9), to be settled before 30 Nov | Waiting for the user (fact) |
| — | What POS that shop uses, and whether it has an API or CSV export | To confirm after choosing the shop |
| — | Which role each of the 4 team members takes | Waiting for the user |

Every branch of the decision tree has been asked (2026-11-28); for the proposal see `企划书.md` / `proposal.md`.
| — | An ILMU API key (console.ilmu.ai) is needed to run cv-eval | Waiting for the user |
| — | Whether to design a laptop version of the Owner overview and the photo link page (the interface language is set to English, see Q24) | Waiting for the user |
