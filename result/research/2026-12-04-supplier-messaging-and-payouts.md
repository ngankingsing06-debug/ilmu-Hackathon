# Supplier chat (WhatsApp / Telegram), automatic payouts and Lalamove go-live (2026-12-04)

Question: can Stockvia's AI negotiate with Suppliers in a chat app by itself, then (after the Owner taps Yes) send the order, book Lalamove, and pay the Supplier automatically once the goods are signed for, live by Sun 6 Dec 2026, for a small baking-supplies shop in Malaysia?

How to read this file:
- **[fetched]** = I read the official page itself on 2026-12-04.
- **[search excerpt]** = seen only in a search-result summary of that page.
- **[secondary]** = a vendor/partner or press page, not the owner of the fact.
- **[community]** = a forum post, not an official answer.
- **[unverified]** = no primary source found. **[inference]** = my reasoning.
- Nothing was signed up for, installed, run or paid for. Builds on `2026-12-01-payment-and-delivery-apis.md` (Billplz/CHIP/Xendit payouts, Lalamove API) and `2026-12-04-customer-shop-payment-shipping-hosting.md` (HitPay collection, Lalamove v3 details); facts settled there are referenced, not repeated.

Calendar: today is Fri 4 Dec. Sat 5 and Sun 6 are not business days, which matters for every "business day" review below.

---

## What can be live by Sun 6 Dec

| Channel | Live by Sun 6 Dec? | What it takes, who acts, how long |
|---|---|---|
| **WhatsApp Cloud API, new number (prepaid SIM)** | **Yes, with a new number** | Owner (with a personal Facebook login) creates a Meta business portfolio + developer app with the WhatsApp use case (about 1 hour [inference]); buys a prepaid SIM that has never been on WhatsApp; adds and verifies it by SMS/voice code, sets a 2-step PIN, registers it via API; adds a payment method; submits 1–2 message templates (review "up to 24 hours"). Business verification is **not** required: an unverified portfolio may message **250 unique users per 24 h outside the customer service window** and register 2 numbers. Developer: webhook endpoint on Vercel (HTTPS, verify token, `X-Hub-Signature-256`). Start Fri/Sat so template review finishes before Sunday. |
| **WhatsApp, shop's existing number ("coexistence")** | **No, not by Sunday** [inference] | Exists, keeps the WhatsApp Business app on the same number, but Meta's onboarding page says "You must already be a Solution Partner or Tech Provider". A shop would have to sign up with a Meta partner (BSP) and go through its Embedded Signup; one forum report says self-onboarding with the business's own app is greyed out. Malaysia is not on any unsupported list I found, but Meta's page publishes no country list. |
| **Telegram bot** | **Yes, today** | Free, no approval: create with @BotFather in minutes. But "Bots can't start conversations with users": each Supplier must tap a `t.me/<bot>?start=<code>` link (or message the bot) once. |
| **Telegram Business connected bot (Owner's own account)** | **Yes, if Suppliers use Telegram** | No Premium needed since Bot API 10.0 (8 May 2026). Owner connects the bot in Settings > Telegram Business > Chatbots. Bot replies in the Owner's private chats, but only "in the private chats that had incoming messages in the last 24 hours", so the Supplier must write first (or reply to the Owner's own first message). How many Malaysian Suppliers use Telegram: [unverified]. |
| **Automatic payout to Supplier** | **No.** Earliest Mon 7 / Tue 8 Dec with Billplz [inference] | Billplz Payment Order (V5, bank account + bank) is API-only with no approval step documented, but the shop needs a live Billplz account first: KYC "within one business day", then bank verification "up to 24 business hours". Owner must submit today; Owner pre-funds the Payment Order Limit by FPX/card. HitPay Transfers API does **not** list Malaysia. CHIP Send and Curlec: onboarding times unpublished. For Sunday: keep the "pay in your own bank app + tap Paid" handoff from the 2026-12-01 note. |
| **Lalamove real bookings** | **Probably yes, same day** [unverified] | Owner self-registers at the Partner Portal and tops up the Lalamove Wallet with real money; production keys then appear in the Developers tab. No approval step or review time is documented; Lalamove asks partners to "drop us a note at partner.support@lalamove.com" when ready. Minimum top-up for MY: [unverified]. |

Who must act today: **the Owner** (Meta portfolio + Facebook login + SIM + payment card; Billplz sign-up with MyKad + SSM + bank account; Lalamove Partner Portal + top-up). The developer cannot do these for the shop, because each provider verifies the account holder.

---

## 1. WhatsApp Business Platform (Cloud API)

### 1.1 Fastest path from zero

Steps (official):
1. Register as a Meta developer; create an app in the App Dashboard with the WhatsApp use case ("Connect with customers through WhatsApp"); during creation "Select an existing business portfolio or create a new one." A test WhatsApp account, test Messaging account and **test phone number** are created automatically. Source [fetched]: https://developers.facebook.com/docs/whatsapp/cloud-api/get-started and https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform
2. Create a permanent token (system user): the temporary token "expires quickly and is not suitable for development purposes." Source [fetched]: https://developers.facebook.com/docs/whatsapp/cloud-api/get-started/
3. Add a real business phone number: it must "be able to receive voice calls or SMS" and "be owned by you"; "Numbers already in use with WhatsApp cannot be registered unless they are deleted first"; verified "using a code sent via an SMS/voice call"; "You must set a two-step verification PIN"; adding it in WhatsApp Manager does not register it, "You must also call the register endpoint"; "You must provide display name information when registering". Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers
4. Submit templates: "Review can take up to 24 hours." Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview
5. Payment method: test resources "don't require a payment method on file in order to send template messages" (implying production does). Service messages beyond the free tier "aren't delivered without a payment method on file". Sources [fetched]: about-the-platform page above; https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing

Without business verification:
- "You must have a business portfolio to use the platform"; verification "factors into improved functionality" but is not listed as a prerequisite. Source [fetched]: about-the-platform.
- "Newly created business portfolios have a messaging limit of 250." Limit = "the maximum number of unique WhatsApp user phone numbers your business can deliver messages to" "outside of a customer service window" in "a moving 24-hour period", shared by all numbers in the portfolio. Rises to 2,000 by verifying the business, partner verification, or 2,000 delivered out-of-window messages to unique numbers in 30 days; then automatically to 10k/100k/unlimited. Source [fetched]: https://developers.facebook.com/docs/whatsapp/messaging-limits
- "New business portfolios are initially capped at two registered business phone numbers." Source [fetched]: phone-numbers page.
- Unverified portfolio: up to 250 templates per Messaging account. Source [fetched]: templates overview.
- Display name: "When you reach a higher messaging limit, your business phone number's display name automatically undergoes verification." Whether a number can message before its name is reviewed is not stated [unverified]. Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/display-names
- Business verification time (if wanted later): Meta Business Help says up to 14 business days [search excerpt]: https://www.facebook.com/business/help/2058515294227817. Not needed for 250/day.

Test number: up to **5** recipient numbers, each added and confirmed with a code; error `131030` "Recipient phone number not in allowed list" otherwise. Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/sandbox (Calling sandbox page) and [search excerpt] get-started page. Using the test number with real Suppliers is not forbidden in what I read, but it shows as a test account and each Supplier must hand over a code [inference]; fine for a rehearsal, not for real use.

Time per step: none published except template review (≤24 h) [unverified for the rest; about 1–2 hours of Owner work is my estimate].

Fit for 250/day: a shop with tens of Suppliers never reaches 250 unique out-of-window recipients a day [inference].

### 1.2 Phone number: new SIM vs existing number, and coexistence

- **New prepaid SIM:** simplest. Never install WhatsApp on it (or delete that account first). The shop's existing WhatsApp Business app number stays as it is. Suppliers see a new number; the Owner should tell them in advance, which also covers opt-in (1.5) [inference].
- **Existing number without coexistence:** the WhatsApp account on it must be deleted first (rule above), so the Owner loses the app on that number [fetched rule, inference on effect].
- **Coexistence exists** (Meta: "sometimes referred to as 'Coexistence'"). Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users.md
  - Who can onboard: "You must already be a Solution Partner or Tech Provider." A forum thread reports the business's own portfolio is greyed out ("This Meta Business Account owns the app") when it tries to self-onboard; no Meta staff answer. [community]: https://developers.facebook.com/community/threads/1866465831217430/
  - Limits [fetched, same page]: app version ≥ 2.24.17; throughput fixed at 20 mps; history sync of the last 180 days within 24 hours of onboarding; group chats not supported; broadcast lists disabled; view-once and disappearing messages turned off in 1:1 chats; companions supported except WhatsApp for Windows and WearOS; "messages sent by the business via the WhatsApp Business app will continue to be free", Cloud API messages billed normally.
  - Malaysia: Meta's page has no country list. Vendors' unsupported lists (Nigeria, South Africa; some add Australia, India, Japan, Philippines, Russia, South Korea, Turkey) do not include Malaysia [secondary]: https://chakrahq.com/product/whatsapp/tools/whatsapp-coexistence-support, https://wassenger.com/help/coexistence, https://partner-docs.gupshup.io/docs/co-existence-closed-beta-phase. Gupshup also says the app account should be 3 months old with active messaging [secondary]. **Malaysia availability: [unverified] from Meta.**
  - Verdict: possible later through a partner; not by Sunday [inference].

### 1.3 Business-initiated messages, templates, prices

- Customer service window: "When a WhatsApp user messages you or calls you, a 24-hour timer called a customer service window starts"; any new message resets it; inside it you may send any service message (text, image, document, audio, up to 3 reply buttons); "When the window closes, you can only send pre-approved template messages." Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages
- Template categories: "authentication, marketing, or utility". Source [fetched]: templates overview.
- Utility = "non-promotional", "specific to or requested by the user" or "essential or critical to the user"; mixed or unclear content is marketing; Meta re-categorises utility→marketing automatically with 1-day notice. Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization. A first "please quote for 20 kg flour" to a Supplier is not a user-requested transaction, so it may be classed as marketing [inference]; cheap either way at our volume.
- Pricing model: per delivered message since 1 July 2025; categories marketing, utility, authentication (templates) and service (non-template, in window); 1,000 free service messages per business phone number per month; utility messages inside a window are **charged again since 1 October 2026**; MYR billing available since 1 April 2026; "Meta Business Agent" category (since 1 July 2026) applies only to messages from Meta's own agent platform, "Messages from third-party AI solutions or people are classified as Service". Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing
- **Malaysia rates (effective 1 Oct 2026):** marketing **RM 0.3467**, utility **RM 0.0564**, authentication RM 0.0564, service RM 0.0564 after the 1,000 free. Source [secondary, page modified 5 Nov 2026]: https://respond.io/blog/whatsapp-api-pricing-malaysia. Meta's rate card is a CSV/PDF whose link and the interactive table did not render for me [unverified from Meta]. No Malaysia change is listed for 1 Jan 2027 [fetched: pricing page].
- Cost estimate for a negotiation [inference]: 1 opening template (≤RM 0.35) + service replies (free up to 1,000/month) ≈ under RM 0.50 per Supplier per negotiation.

### 1.4 Webhooks and media (what Stockvia must host)

- Endpoint: valid TLS ("Self-signed certificates are not supported"); GET verification echoes `hub.challenge` when `hub.verify_token` matches; every POST carries `X-Hub-Signature-256` = HMAC-SHA256 of the body with the **app secret**; return 200. Optional mTLS. Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint
- Field `messages` carries inbound messages and statuses of outbound ones; payload up to 3 MB; non-200 is retried "for up to 7 days", so duplicates happen → idempotent on message id [inference]. Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview
- Media: webhook gives a media ID; GET the ID with the access token to get a URL; "Media URLs expire after 5 minutes"; "Media IDs in webhooks expire after 7 days" → download and store in Supabase Storage at once [inference]. Limits: image JPEG/PNG 5 MB; document PDF 100 MB; audio 16 MB, OGG "OPUS codecs only" (voice notes are OGG/Opus [inference]). Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/media
- Vercel fit [inference]: one route handler for GET+POST; respond 200 fast and do the AI work after (queue/`waitUntil`), since retries come on non-200.

### 1.5 AI policy

- Meta Terms for WhatsApp Business Platform, last updated **23 Sep 2026**, s.4.7 "AI Providers": providers of LLMs, generative AI platforms and "general-purpose AI assistants" may not use the platform where that AI is the primary functionality (Meta decides); a business may use an AI Provider as its Solution Provider, but platform data may not be used to create, train or improve AI models, except fine-tuning a model for the business's exclusive use. Source [fetched, English and Malay versions]: https://www.facebook.com/legal/Meta-Terms-for-WhatsApp-Business-Platform. Press dates the rule to 15 Oct 2025 (new users) / 15 Jan 2026 (all) [secondary]: https://techcrunch.com/2025/10/18/whatssapp-changes-its-terms-to-bar-general-purpose-chatbots-from-its-platform
- **Our case:** the shop's own purchasing assistant talking to its own Suppliers about its own orders is a business using AI for its own messaging, not an AI provider offering a general assistant [inference]. Two consequences: do not let the LLM vendor train on the chats (check our model provider's data-use setting [inference]); keep the bot on-task (purchasing only).
- Business Messaging Policy (updated 23 Sep 2026): contact only people who gave a number and "opt-in permission ... confirming that they wish to receive subsequent messages"; "You may use automation when responding during the 24-hour window"; automated responders "must also have available prompt, clear, and direct escalation paths" (human transfer, phone, email etc.). **No rule requiring disclosure that the counterpart is talking to automation** was found. Source [fetched]: https://whatsappbusiness.com/policy/
- Enforcement: warnings, then escalating restrictions up to disablement; removal for "excessive negative feedback from users". Source [fetched]: https://developers.facebook.com/documentation/business-messaging/whatsapp/policy-enforcement
- Practical [inference]: get each Supplier's OK first (the Owner's message on the old number: "our ordering assistant will contact you from +60 ..."); offer "reply OWNER to talk to a person" as the escalation path; Malaysian PDPA and simple honesty argue for a one-line disclosure even though Meta does not require it.

### 1.6 Unofficial libraries (whatsapp-web.js, Baileys): ruled out

- WhatsApp Terms of Service (effective 4 Jan 2021, WhatsApp LLC for users outside the European Region): forbids "bulk messaging, auto-messaging, auto-dialing, and the like"; accessing the service "through automated or other means"; creating accounts "through unauthorized or automated means"; reverse engineering; consequence "disabling or suspending your account". Source [fetched]: https://www.whatsapp.com/legal/terms-of-service
- WhatsApp Help: using unofficial apps "or linking your WhatsApp account to unofficial versions of WhatsApp violates our Terms of Service"; the account "may be temporarily or permanently banned". Source [fetched]: https://faq.whatsapp.com/1217634902127718
- whatsapp-web.js README (Apache-2.0; drives WhatsApp Web with Puppeteer): "WhatsApp does not allow bots or unofficial clients on their platform, so this shouldn't be considered totally safe"; "it is not guaranteed you will not be blocked". Source [fetched]: https://github.com/pedroslopez/whatsapp-web.js
- Baileys README (MIT; WebSocket client for the WhatsApp Web API): "not affiliated, associated, authorized, endorsed by ... WhatsApp"; "We discourage any stalkerware, bulk or automated messaging usage." Source [fetched]: https://github.com/WhiskeySockets/Baileys. Last release dates not visible on either page [unverified].
- Verdict: an automated negotiator on the shop's real number through these libraries breaks the ToS and risks losing the shop's number, which is its customer channel [inference]. Not used; nothing installed or run.

---

## 2. Telegram (fallback)

### 2.1 Bot API
- "Bots can't start conversations with users. A user must either add them to a group or send them a message first." Bots show a "bot" label; the platform "is free for both users and developers". Source [fetched]: https://core.telegram.org/bots
- Deep link `https://t.me/<bot>?start=<param>`, param up to 64 chars of `A-Z a-z 0-9 _ -`; bot receives `/start <param>` → map it to the Supplier's id. Create via @BotFather `/newbot`, username must end in "bot". Source [fetched]: https://core.telegram.org/bots/features
- Limits: avoid >1 message/second in one chat; ~30 messages/s broadcast; groups 20/min; files: download ≤20 MB, upload ≤50 MB. No approval. Source [fetched]: https://core.telegram.org/bots/faq

### 2.2 Telegram Business connected bots
- Added in Bot API 7.2 (31 Mar 2024). Since **Bot API 10.0 (8 May 2026)**: "Allowed Business Bots to manage user accounts without a Telegram Premium subscription." Source [fetched]: https://core.telegram.org/bots/api-changelog. Also "Connecting a business bot does not require Telegram Premium"; one business bot per account; owner picks chats (existing/new/contacts/non-contacts, include/exclude users); bot messages carry `via_business_connection`. Source [fetched]: https://core.telegram.org/api/bots/connected-business-bots
- Rights: `can_reply` = "the bot can send and edit messages in the private chats that had incoming messages in the last 24 hours"; `can_read_messages` marks incoming messages read; send with `business_connection_id`. Source [fetched]: https://core.telegram.org/bots/api (BusinessBotRights, sendMessage).
- Enable "Secretary Mode" in @BotFather; the account owner sees a "Manage Bot" bar in managed chats. Source [fetched]: https://core.telegram.org/bots/features
- So: Suppliers chat with the **Owner's own name**; the bot cannot open a new chat; it can reply only while the Supplier has written within 24 h. A negotiation is back-and-forth, so the window stays open while it is active [inference]. Whether the Supplier's app shows that a bot replied: not stated [unverified].

### 2.3 What a Supplier must do
- Plain bot: install Telegram, tap a link once, press Start [fetched rules, inference on effort].
- Business bot: nothing new, if the Supplier already chats with the Owner on Telegram; must send a message to (re)open the 24-hour reply window [inference].
- Telegram use among Malaysian baking-supply Suppliers: [unverified]; WhatsApp is the norm per the user's brief.

---

## 3. Automatic payment to Suppliers (Malaysia)

| Provider | Third-party payout by API in MY? | Onboarding | Prefund | Fee | Recipient data | Sandbox | Human step? |
|---|---|---|---|---|---|---|---|
| **Billplz Payment Order** | Yes (V5 bank accounts; V6 beta adds e-wallets + DuitNow ID) | KYC "within one business day"; bank verification "up to 24 business hours"; SSM no must match bank records | Yes, Payment Order Limit reloaded by FPX or card | RM 1.25 Basic / RM 0.75 Standard (2026-12-01 note) | Name, bank, account number (V5); DuitNow ID (V6) | Yes, free | None documented: "creation and execution happen through the API only" |
| **CHIP Send** | Yes, "any Malaysian bank account" | Not published | Budget allocated from collections; "Budget allocation requests are emailed to approver" | RM 1.00 per transfer + RM 1.00 per new recipient verification | Name, bank, account number | Staging on request | Yes for budget allocation; per payout not stated |
| **HitPay Transfers API** | **No for MY**: beta, lists Singapore, Philippines, Bangladesh, Indonesia | n/a | Wallet | e.g. SGD 0.50 per PayNow | n/a | n/a | n/a |
| **Curlec (Razorpay MY)** | Marketed, not documented | Unknown | Unknown | Not listed | Unknown | Unknown | Unknown |
| **Xendit** | Yes (from 2026-12-01 note) | Live "within 14 working days"; sole proprietor only as sub-account | Yes | Not published | Bank (DuitNow proxy unconfirmed) | Test Mode | n/a |

Sources:
- Billplz [fetched]: https://support.billplz.com/guide/payment-order ("available to all Billplz membership plans"; "Payment Order V6 is in beta and open to selected merchants"; flow: collect details → reload limit by FPX or card → create collection → create order; settlement over DuitNow Transfer); https://support.billplz.com/guide/understanding-verification (KYC within one business day; bank "up to 24 business hours"; FPX collection after KYC + bank; disbursing not covered); https://support.billplz.com/guide/activate-payments (no review time for KYB; "Billplz may decline an application after risk assessment"). [search excerpt]: https://support.billplz.com/guide/glossary ("Payment Orders cannot be reversed once submitted"; fees from Credit Balance, not the limit). Fees and sandbox: 2026-12-01 note.
- CHIP [fetched]: https://chip-in.asia/control/send, https://chip-in.asia/pricing
- HitPay [fetched]: https://docs.hitpayapp.com/apis/guide/payouts ("This API is currently in beta"; `POST /v1/transfers`; countries listed without Malaysia). A HitPay MY blog claims merchant approval "usually the same day or the next day" for collections [secondary]: https://hitpayapp.com/my/blog/best-payout-api-malaysia
- Curlec [search excerpt]: https://curlec.com (payouts marketed), https://curlec.com/docs/payments/payment-methods/duitnow (DuitNow docs are collection-only).
- Xendit: 2026-12-01 note.

Can it run with no human step? Billplz V5: yes once the limit is funded: Stockvia calls Create Payment Order when the delivery is confirmed [fetched flow; inference on trigger]. Guardrails [inference]: payout only when (a) Owner approved the order, (b) delivery confirmed (Lalamove POD or the Owner's receiving check), (c) amount ≤ approved amount, (d) Supplier's bank details were confirmed by the Owner once; orders are irreversible, so these checks belong in code, not in the model.

### 3.1 One-tap approval in the Owner's bank app
- **DuitNow Request**: "enables Merchants/Billers to send payment requests to Customers"; the request lands in the customer's e-banking inbox to approve or reject. Source [fetched]: https://docs.developer.paynet.my/docs/duitNow-request/introduction/overview. Availability is limited to selected banks/e-wallets; "Please contact your bank/payment provider" [search excerpt]: https://duitnow.my/Request/index.html. It is the **payee** (the Supplier, through its bank) who sends it; I found no gateway API that lets Stockvia send one on the Supplier's behalf [unverified].
- **Near-automatic fallback that does exist** [inference from Billplz docs]: the Owner tops up the Billplz Payment Order Limit by FPX (one approval in the bank app, e.g. once a week or per order); Stockvia then pays each Supplier by API after sign-off. The Owner's money approval is the top-up; the per-order payout is automatic.
- Until Billplz is live: the "pay in your own bank app, then tap Paid" handoff in the 2026-12-01 note.

---

## 4. Lalamove real bookings (Malaysia)

- Production: "you need to top up your Lalamove Wallet in order to get your Production API key and secret"; keys in Partner Portal > Developers, toggle to Production (`pk_prod`/`sk_prod`); when ready, "drop us a note at partner.support@lalamove.com". No approval step or duration, no minimum top-up, no business-registration requirement stated. Source [fetched]: https://developers.lalamove.com/
- MY page: "Register as an API Partner through our Partner Portal"; "Easy self registration to use our API"; "You will need to top up real money as actual credits to generate the Production API Keys"; no time to go live. Source [fetched]: https://www.lalamove.com/en-my/business/api-solutions
- Business account (app/web): "Upgrade to Business" under Settings with business registration or tax ID documents; wallet top-up by "Online Payment"; a missing top-up may take 24 h to reflect. Proof of delivery: the driver may upload a signature or photos; "Enable digital signature" in Settings makes the recipient sign. Source [fetched]: https://www.lalamove.com/en-my/faq. Whether the API order honours that signature setting, and whether `POD_STATUS_CHANGED` (webhook list in the 2026-12-01 note) carries the signature: [unverified].
- Minimum top-up: Singapore blog says S$300 (old) [search excerpt]: https://www.lalamove.com/en-sg/blog/how-to-use-the-lalamove-wallet; MY figure [unverified].
- Live in 1–2 days: likely, since nothing documented needs review beyond the top-up [inference]; risk: a manual check by Lalamove after the top-up [unverified]. Do a first real booking with a cheap motorcycle trip on Saturday to find out [inference].

---

## Could not verify

1. Malaysia-specific WhatsApp Cloud API rates on Meta's own rate card (figures above are respond.io's copy, effective 1 Oct 2026).
2. Whether coexistence is available in Malaysia per Meta, and whether a business can self-onboard it without a partner.
3. Whether a new number can message before its display name is reviewed; time for each Meta setup step other than template review.
4. Whether an RFQ template to a Supplier would be approved as utility or re-categorised as marketing.
5. Whether a Telegram user sees that a connected business bot sent a reply; Telegram adoption among the shop's Suppliers.
6. Billplz: whether Payment Order is enabled immediately after KYC + bank verification, or needs a separate request; V6 (DuitNow ID) access time.
7. CHIP Send onboarding requirements and time; whether API payouts need per-payout approval.
8. Curlec Malaysian payout API (rails, fees, onboarding).
9. Any gateway API for a merchant to send a DuitNow Request on someone else's behalf.
10. Lalamove MY minimum wallet top-up, any manual review before production keys, and whether API orders return proof-of-delivery signature/photo.
11. Release dates of whatsapp-web.js and Baileys (not needed, since both are ruled out).

Note: storing Supplier bank account numbers for Billplz V5 is financial account data (see the rule 16.2 section of the 2026-12-01 note).
