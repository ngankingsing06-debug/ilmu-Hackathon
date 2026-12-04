# Can Stockvia help while the shop rests, without adding work? (2026-12-04)

Question: the user wants a system that "keeps helping while the workers rest and gives the owner and staff nothing more to worry about". Which parts of the proposed plan are feasible by the evening of 5 Dec, and what can an AI agent take over?

Sources: a read-only analysis subagent (fresh context) that read the code, ADRs 0003/0004/0007/0008, the WhatsApp and similar-winners research notes, and the vendor pages linked below. I spot-checked its two key code claims myself (see "Checked"). Markers: **[est]** = estimate, **[inference]** = reasoning, **[unverified]** = not confirmed.

## The problem, restated

The measure is **the owner's minutes and taps on purchasing per week, compared with today**. Running overnight is only one way to get there. If data does not flow in by itself (the POS is not connected, and Supplier messages sit in the owner's private WhatsApp), an overnight job has nothing to read. "Automation" then becomes one more CSV to upload and one more message to forward, which is more work, not less.

Real-use window: 6 Dec 2026 is a **Sunday** and 7 Dec a Monday. A baking-supplies shop may make 0–1 real purchasing decisions in it **[inference]**.

## Checked

- The demo store's date is pinned to `DEMO.today` (2026-11-30), and its clock is always 07:30 that morning (`app/src/packages/screens/index.ts:264-269`).
- Sent marks, replies, the POS format, quote requests and choices are kept in process memory in `OwnerMemory` (`app/src/packages/screens/lib/owner.ts:34-73`).
- `app/` has no `.env`, so ILMU has never been called for real from this app.
- There is no cron job, service worker, push or WhatsApp Cloud API code: grep finds none.

## A. The six proposals

| # | Proposal | Already in code | Gap [est] | Limits | Verdict |
|---|---|---|---|---|---|
| 1 | Durable data | `openPostgres` (`db/lib/postgres.ts:49`), migrations, auth package | 10–16 h. More than a database switch: real clock instead of the pinned date, `OwnerMemory` saved (for example as jsonb), the real shop's data instead of seed data, Owner sign-in unblocked | Supabase free tier: 500 MB, 2 projects, paused after 7 days of low activity. Vercel has no persistent disk, so in-memory state is lost across instances **[inference]**. No live URL yet | **Must do, scoped down**: one shop, real clock, Owner sign-in only, no multi-tenancy |
| 2 | One card a day | 4-step evening flow (`ui/owner/evening-steps.tsx`), compare and "Needs you" | 4–6 h plus a design mockup in `pic/` for approval | none | Do: on top of the Owner home page; keep the other pages one level down |
| 3 | Nightly run plus morning push | Draft generation (`day/lib/messages.ts`, `agent/lib/drafts.ts`) | 6–10 h | Vercel Hobby cron: at most once a day, ±59 min. iOS push only for a home-screen PWA (iOS 16.4+). No sales data at night | **Change**: run right after the owner uploads sales. Cron only sends "no sales data today" reminders. The "morning report" is the first card when the app opens |
| 4 | Forwarded quotes read by ILMU | `readQuote`, screenshot → transcribe → read (`quote-reader/ilmu.ts:64`), every number must cite source text | Reads one item per reply. A whole price list needs 4–6 h; an Android share target 3–4 h. Never tested on real messages | iOS PWAs cannot be share targets **[mostly reliable]**. Reading a unit wrongly (per kg vs per 25 kg bag) can pass the source-text check **[inference]** | **Most worth doing**: test on 10–20 real Supplier messages; hold any price ±30% off the last one |
| 5 | Burden meter | "Needs you" count, held-reply records | 2–4 h | In-app time ≠ real burden | Lite version: "read N, handed to you M, taps". Minutes from the owner's before/after account |
| 6 | Scope (hand over 5 Dec evening) | — | 1 + 4 + 2 + 5 ≈ 20–30 h **[est]** | needs 2–3 people in parallel | Tight. Downgrade 3; autonomous WhatsApp only in the demo |

## B. What the AI agent can take over

| Work | Autonomy | Saving [est] | Cost per month [est] | In code | When |
|---|---|---|---|---|---|
| Sales into stock, reading sales | does it | 30 min/week | 0 | yes (CSV upload) | 5 Dec |
| Count differences | flags | 20 min/week | 0 | Staff shelf check | 5 Dec |
| What to reorder | drafts, human taps | 30–60 min/week | 0 | yes | done |
| Ask several Suppliers | drafts, human taps (wa.me) | 20 min/week | 0; Cloud API ≈ RM 8.50 | `agent/lib/drafts.ts` | auto-send after 8 Dec |
| Read Supplier replies | ILMU reads, human confirms | 1–2 min per reply | ≈ RM 0.001 per reply | yes | 5 Dec, needs real test |
| Compare (delivery fee, minimum order) | does it (code) | 15 min each | 0 | `purchasing/lib/quotes.ts` | done |
| Chase no-reply Suppliers | flags after 12 h | — | 0 | `negotiations.ts:247-255` | done |
| Negotiate | drafts within limits; auto-send demo only | a few % per order [unverified] | free within 1,000 service messages | `negotiation/index.ts` | real Suppliers after 8 Dec |
| Order and pay | human taps (money) | — | 0 | orders, DuitNow hand-off | done |
| Receiving check, returns | staff checks, agent drafts the return | 10 min each | 0 | `agent/lib/return.ts` | done |
| Payment due dates | flags | avoids late payment | 0 | `orders.ts` | done |
| Festival stock-up | drafts | large | 0 | holiday factor in planning; 2027 festival dates entered? [unverified] | data only |
| Near-expiry and slow sellers | drafts promotion copy | — | 0 | basket and bundle insights | done |
| Answer customers "in stock?" | do not build now | — | — | none | no: one wrong count loses trust |

**Agent roles ranked by burden removed and credibility to judges:**
1. **Quote reader**: forward or paste a quote and it becomes a comparable offer. Uses ILMU; needs no Meta account.
2. **Reorder drafter**: as soon as sales arrive, it drafts the reorder list and quote requests, with "read N items, M need you".
3. **Price gatekeeper**: shows what it did not do for the owner, and why (the Shopbell rejection-log pattern).
4. **Follow-up clerk**: no replies, late deliveries and payments due, in one list.
5. **Negotiator within limits**: demo only, with the Meta test number and team phones as Suppliers, labelled as such.

## C. Devil's advocate

**Strongest objection**: helping while the shop rests assumes data flows in by itself. It does not yet. To give the system something to work on, the owner must upload and forward, so the burden can rise. And the shop may restock once a week, so over a weekend the card may be empty.

| What breaks it | Fallback |
|---|---|
| The POS cannot export | Photograph the daily Z report for ILMU to read [unverified], or start with the staff count only |
| Suppliers only phone | The existing manual quote entry page |
| iPhone without the PWA installed | No push; the card appears when the app is opened |
| ILMU misreads a unit | The ±30%-from-last-price check |
| Vercel runs several instances | In-memory state is lost: proposal 1 is required |
| Meta test number allows ~5 verified recipients [unverified] | Real Suppliers will not verify a code, so autonomous negotiation cannot run with them this week |

**Safer alternative ("assist mode")**: triggered by events, not a schedule; one durable shop; ILMU reads forwarded quotes; one card; the counter. Autonomous negotiation, Billplz and Lalamove stay in the demo only.

## D. Recommendation

**By the evening of 5 Dec, in order:**
1. A live URL with one durable shop: real clock, Supabase through `openPostgres`, `OwnerMemory` saved, Owner sign-in, the real shop's items, Suppliers and limits.
2. A real ILMU key, tested on 10+ real quotes, plus the price sanity check. Build the Android share target only if the owner uses Android.
3. The "today" card on the Owner home page.
4. The lite counter: "read N, handed to you M", plus the held-back log.
5. Run straight after a sales upload; cron only for reminders.

**Demo only, labelled "Demo · sandbox"**: Cloud API negotiation with team phones as Suppliers, the Billplz and Lalamove sandboxes, AI photo inspection at receiving if it is not tested for real.

**Leave out**: a customer stock-question bot, iOS push, multi-tenancy, any automatic payment.

**Ask the shop owner first:**
1. The POS brand, and whether it exports per-receipt CSV.
2. How Suppliers send prices (text, price-list image, phone call), how many Suppliers, and whether a real purchase will happen between 5 and 8 Dec.
3. iPhone or Android; WhatsApp or WhatsApp Business; whether they will add the app to the home screen.
4. Minutes spent on purchasing each week now, and the most annoying step (the baseline).
5. Consent to screen recording; the highest unit price per item and the maximum per order; whether the system may later send messages in their name.

## External facts checked by the subagent

- Vercel cron on Hobby: https://vercel.com/docs/cron-jobs/usage-and-pricing
- Supabase free plan and pausing: https://supabase.com/docs/guides/platform/billing-on-free-plan and https://supabase.com/docs/guides/platform/free-project-pausing
- Web Push on iOS home-screen apps: https://webkit.org/blog/13878/
- PWA share target on iOS: https://firt.dev/notes/pwa-ios/ (page undated)
