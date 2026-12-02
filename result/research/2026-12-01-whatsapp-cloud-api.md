# WhatsApp Cloud API for the negotiating agent (2026-12-01)

Question: can the agent in ADR-0007 send order and price messages to Suppliers over WhatsApp, read their replies and answer, and can this be ready for the hackathon demo in about a week? Sources are Meta's own pages, read on 2026-12-01. Meta moved its docs from `developers.facebook.com/docs/whatsapp/...` to `developers.facebook.com/documentation/business-messaging/whatsapp/...`; the URLs below are the new ones (each page also has a `.md` version, which is what I read).

Short form used below: `DOCS` = `https://developers.facebook.com/documentation/business-messaging/whatsapp`.

Markers: **[unverified]** = I could not confirm it from a Meta page. **[inference]** = my own reasoning from the sourced facts, not a statement by Meta.

---

## 1. Accounts and steps

What Meta's Get Started guide asks for (DOCS/get-started):
- A Facebook account or managed Meta account, plus developer registration.
- A Meta app created in the App Dashboard with the use case "Connect with customers through WhatsApp". During creation you pick or create a **business portfolio**.
- In API Setup, connect the app to a **Messaging account** (Meta's new name for the WhatsApp Business Account; it holds templates and billing). A separate **WhatsApp account** holds the phone numbers and display name. Both belong to the business portfolio (DOCS/about-the-platform, "WhatsApp accounts and Messaging accounts").
- "Generate access token" gives a **temporary token** that "expires quickly and is not suitable for development purposes". For real use, create a **system user** in Business Settings, give it the app and the WhatsApp account, and generate a long-lived token with `business_management`, `whatsapp_business_messaging`, `whatsapp_business_management` (DOCS/get-started, Step 5; DOCS/access-tokens).
- A webhook endpoint to receive messages and statuses (DOCS/get-started, Step 4).
- A direct developer (a business using its own account) grants the webhook permissions through its own system user. **App Review is only needed by partners** who serve other businesses (DOCS/webhooks/overview, "Permissions").

When you create the app, Meta automatically creates a test WhatsApp account, a test Messaging account and a **test business phone number** (DOCS/about-the-platform, "Test resources").

Only for production (a real bakery number):
- **Add and register a real phone number**: it must be owned by you and have a country and area code; it is verified by a code sent by SMS or voice call; you must set a two-step verification PIN; you must give a display name. "Numbers already in use with WhatsApp cannot be registered unless they are deleted first." (DOCS/business-phone-numbers/phone-numbers)
- A number that stays on the WhatsApp Business app *and* uses Cloud API ("coexistence") is onboarded through Embedded Signup, and the developer doing it "must already be a Solution Partner or Tech Provider"; such numbers are fixed at 20 messages per second (DOCS/embedded-signup/onboarding-business-app-users).
- **Business verification is not a precondition for sending.** It is one of three ways to raise the messaging limit from 250 to 2,000 (DOCS/messaging-limits), and it raises the phone number cap from 2 to 20 (DOCS/business-phone-numbers/phone-numbers).
- **Display name verification** runs automatically when you reach a higher messaging limit (DOCS/display-names).
- **A payment method in Billing Hub**: without one, Meta delivers service messages only within the free tier (DOCS/pricing, "Free tier of monthly service messages"). Test numbers "don't require a payment method on file in order to send template messages" (DOCS/about-the-platform).

How long reviews take:
- Template review: "It can take up to 24 hours for an approval decision to be made." (DOCS/templates/template-review)
- Automatic messaging-limit increases happen within 6 hours of meeting the criteria (DOCS/messaging-limits).
- How long **business verification** takes: **[unverified]**. Meta's help article (https://www.facebook.com/business/help/2058515294227817) did not return its body to my fetch.

## 2. The free test phone number

- Created for you automatically. Test resources "have relaxed messaging limits and don't require a payment method on file in order to send template messages" (DOCS/about-the-platform).
- The Get Started guide sends the pre-approved `hello_world` template from it, then you reply from your phone, which opens a 24-hour window, and then you can send free-form text (DOCS/get-started, Steps 3, 5, 6).
- **It can receive replies by webhook**: Step 4 shows the webhook payload produced when you "respond in the WhatsApp chat thread you created with yourself" (DOCS/get-started).
- **Recipient list, verification, how many**: Meta's sandbox page says a test number "can only exchange messages and calls with phone numbers on its recipient list"; you add a number and "enter the verification code you receive"; "You can add up to 5 recipient phone numbers"; a number not on the list gets error `131030` (DOCS/calling/sandbox, Step 4). That page is about the partner sandbox. The current Get Started page for the ordinary test number only says "Add a To phone number" and gives no count. Meta's older Get Started text said the same 5-number limit (seen only as a search snippet). So: **5 verified recipients is very likely but [unverified] for the ordinary test number**; check the "To" list in the API Setup panel.
- Whether the test number expires, and what display name recipients see: **[unverified]**.
- Whether Meta charges for messages from the test number: not stated on the pricing page **[unverified]**. Without a payment method, at most the 1,000 free service messages a month go through anyway (DOCS/pricing).

**Can the demo run entirely on it?** **[inference]** Yes, for the main path: up to 5 team phones are added as "Suppliers"; each team phone messages the test number first (or receives `hello_world`), which opens a 24-hour window; inside that window the agent can send any free-form text and read replies through the webhook. What it cannot show: a business-started order with a custom template (the test account would need its own template approved, up to 24 hours, and whether the test account can create custom templates is [unverified]), a real Supplier who is not on the list, or the bakery's own number and name.

## 3. Receiving replies (webhook)

From DOCS/webhooks/create-webhook-endpoint unless noted:
- **Public HTTPS**: the server "must have a valid TLS or SSL digital security certificate ... Self-signed certificates are not supported." mTLS is optional.
- **Verification handshake (GET)**: when you save the Callback URL and Verify token in App Dashboard > WhatsApp > Configuration, Meta calls `GET <url>?hub.mode=subscribe&hub.challenge=<random>&hub.verify_token=<your string>`. If the token matches, answer HTTP 200 with the `hub.challenge` value as the body; otherwise any non-200. Then subscribe to the `messages` field.
- **Signature (POST)**: each event comes with header `X-Hub-Signature-256: sha256=<hash>`. Compute HMAC-SHA256 over the request body with your **app secret** as the key and compare it with the part after `sha256=`. Answer 200 when valid.
- **Retries and duplicates**: a failed delivery is retried "with decreasing frequency over the next 7 days"; the server "should handle deduplication". Events can come batched (up to 1,000 updates per POST). "There are no APIs for fetching historical webhook data", so store what arrives.
- **Identity of the sender**: besides the phone number (`from`, `wa_id`), webhooks carry a business-scoped user ID (`from_user_id`, `user_id`). "If the user has adopted a username, phone number fields such as `wa_id` and `from` may be omitted, so use the BSUID to identify users." (DOCS/webhooks/overview)
- Meta offers a test endpoint (an Express app on Render that logs payloads) for trying it out, "Only use this app for testing purposes." (DOCS/webhooks/set-up-whatsapp-echo-bot)

A text reply looks like this (DOCS/webhooks/overview; full field list in DOCS/webhooks/reference/messages/text):

```json
{
  "object": "whatsapp_business_account",
  "entry": [{
    "id": "102290129340398",
    "changes": [{
      "field": "messages",
      "value": {
        "messaging_product": "whatsapp",
        "metadata": { "display_phone_number": "15550783881", "phone_number_id": "106540352242922" },
        "contacts": [{ "profile": { "name": "Sheena Nelson" }, "wa_id": "16505551234", "user_id": "US.13491208655302741918" }],
        "messages": [{
          "from": "16505551234",
          "from_user_id": "US.13491208655302741918",
          "id": "wamid.HBgL...",
          "timestamp": "1749416383",
          "type": "text",
          "text": { "body": "Does it come in another color?" }
        }]
      }
    }]
  }]
}
```

Delivery and read statuses of our own messages arrive on the same `messages` field (DOCS/webhooks/overview, "Fields").

**[inference]** For our Next.js app: a route handler at e.g. `/api/whatsapp/webhook` must read the **raw** body (`await req.text()`) before parsing, or the HMAC will not match; key messages on `messages[].id` (the `wamid`) to drop duplicates; store the BSUID with each Supplier. A Vercel deployment gives a public HTTPS URL with a valid certificate (my knowledge of Vercel, not checked here). Local development would need a tunnel, which means installing a tool (not done).

## 4. Messaging rules

**24-hour customer service window** (DOCS/messages/send-messages, "Customer service windows"):
- "When a WhatsApp user messages you or calls you, a 24-hour timer called a customer service window starts. If the user messages or calls you again before the timer expires, the timer resets to 24 hours."
- While it is open you can send any free-form ("service") message. "When the window closes, you can only send pre-approved template messages."
- Templates "are also the only type of message that can be sent to WhatsApp users outside of a customer service window" (DOCS/about-the-platform).
- Inside the window you can also send interactive reply buttons, up to 3 per message; a tap comes back as a webhook (DOCS/messages/interactive-reply-buttons-messages). [inference] Useful for "Accept RM 17 / Counter / Call me".

**Template categories** (DOCS/templates/template-categorization):
- Marketing, Utility, Authentication.
- Utility must be "non-promotional" AND "specific to or requested by the user (clearly related to their order, account, services, or transactions)" or essential/critical. Listed utility objectives include **Order Management**: "Confirm, update, or cancel an order or transaction ... using specific order or transaction details in the body", with no upsell or offers.
- "Templates with mixed content" and "Templates where contents are unclear (for example, where contents are only "{{1}}" ...)" are categorized marketing.
- Since 9 April 2025, if you choose UTILITY and WhatsApp decides MARKETING, "the template is approved as MARKETING". WhatsApp also re-checks approved templates and can move utility to marketing later, normally with 1 day of notice.
- Review is automated plus manual, up to 24 hours. Common rejections: variables that start or end the text, too many variables for the length, non-sequential variables, duplicates (DOCS/templates/template-review).
- Templates need recipient opt-in, and the opt-in must name the business (DOCS/about-the-platform, "User opt-in").

**Does a Supplier order or price message fit Utility?** Meta's guidelines are written for a business messaging *its customers* about *their* orders; there is no example of a business messaging *its supplier*. **[inference]**
- A purchase-order template with concrete details ("Order {{1}} from {{2}}: {{3}}. Please confirm price and delivery for {{4}}.") is non-promotional and about a specific transaction between the two businesses, so it has a reasonable chance to be approved as Utility. Not guaranteed: Meta decides, and can re-categorize later.
- A price-negotiation *opener* ("Can you do a better price?") is not one of the listed utility objectives. It is not a promotion either, but it is the kind of message most at risk of being classed as Marketing.
- The agent's free-form, AI-written negotiation can only go out **inside** a window. Outside it, only fixed template text with filled-in variables. A template that is just `{{1}}` (to pass AI text through) is classed Marketing by the guidelines and is likely to be rejected.
- Practical design: the business-started message is one short Utility template (the order with its details, plus a question that invites a reply); the Supplier's reply opens the window, and all negotiation happens inside it as service messages.

## 5. Pricing for Malaysia (now)

From DOCS/pricing:
- **Per message, not per conversation.** Meta "charges on a per-message basis"; only **delivered** messages are charged; messages from users to the business are not charged. Conversation-based pricing is deprecated.
- Current rates are "effective as of October 1, 2026". Meta changes prices only on 1 Jan, 1 Apr, 1 Jul or 1 Oct.
- **Service messages** (free-form inside the window, "powered by a 3rd-party AI solution or people"): each business phone number gets **1,000 free per month**, no roll-over; charged from the 1,001st. Without a payment method, Meta stops delivering them after the free 1,000.
- **Utility templates sent inside an open window**: free from July 2025, **charged again from 1 October 2026**.
- Marketing, utility and authentication templates are charged at the market rate. Volume discounts apply only to utility and authentication.
- Free entry point: after a user arrives from a Click-to-WhatsApp ad, everything except Meta Business Agent messages is free for up to 7 days (not relevant to Suppliers).

Malaysia (+60) is its own market on the rate card. Rates from Meta's **"MYR list rates"** and **"USD list rates"** files, linked from the Rate cards section of DOCS/pricing ("Cost per message ... effective October 1, 2026"):

| Category | MYR per delivered message | USD per delivered message |
|---|---|---|
| Marketing | 0.3467 | 0.0860 |
| Utility | 0.0564 | 0.0140 |
| Authentication | 0.0564 | 0.0140 |
| Authentication-international | 0.1685 | 0.0418 |
| Service (after the free 1,000 / month) | 0.0564 | 0.0140 |

Malaysia's utility list rate applies from 0 to 150,000 messages a month; lower tiers above that (Meta's "MYR volume tiers" file).

Conflict: the marketing page https://whatsappbusiness.com/products/platform-pricing/ still says "we do not charge for service messages". The developer pricing page (DOCS/pricing) is newer and gives the October 2026 change in detail, so I follow it.

**[inference] Cost for one bakery**: 10 Suppliers, about 5 business-started orders a day as Utility templates = about 150 a month × RM 0.0564 ≈ **RM 8.50 / month**. The negotiation replies are service messages and stay inside the free 1,000. If Meta classes the template as Marketing: 150 × RM 0.3467 ≈ RM 52 / month.

## 6. Policy limits

- **AI use**: Meta's terms (section 4.7, "AI Providers", last updated 23 September 2026) strictly prohibit providers of AI technologies from using the platform when such technology is "the primary functionality" offered, except in listed countries. You may use an AI provider as your Solution Provider, but you may not let WhatsApp Business Platform data be used to train or improve AI models (other than fine-tuning for your exclusive use) (https://www.facebook.com/legal/Meta-Terms-for-WhatsApp-Business-Platform). DOCS/pricing/ai-providers repeats that this applies to AI providers, not to other businesses. **[inference]** A bakery whose agent orders flour is a business using AI for its own trade, not a general-purpose AI assistant, so the ban does not apply. The LLM vendor we send Supplier messages to must not train on them; check that vendor's API terms.
- **Automation**: "You may use automation when responding during the 24-hour window", but it must come with "prompt, clear, and direct escalation paths" (for example, hand-over to a human, phone, email). No explicit rule that the bot must say it is AI (WhatsApp Business Messaging Policy, section 2, last updated 23 September 2026, https://whatsappbusiness.com/policy/). **[inference]** ADR-0007's "stop and ask the Owner" plus the Owner taking over the chat covers the escalation path. Saying "this is the bakery's ordering assistant" in the first message is still wise.
- **Opt-in**: businesses must have opt-in before messaging; it "can be general and not specifically for WhatsApp"; the person must have given their number and agreed to receive messages from that named business; opt-in can be in person or on paper; opt-outs must be honoured (DOCS/getting-opt-in; Policy section 1). **[inference]** For each Supplier, record when and how they agreed to receive WhatsApp orders from the bakery (a field in Supplier settings).
- **Messaging limit**: a new business portfolio can start conversations (outside a window) with **250 unique users per 24 hours**. Verification, or 2,000 good messages in 30 days, raises it to 2,000, then automatically higher (DOCS/messaging-limits). Far above what one bakery needs.
- **Throughput**: 80 messages/second per number by default (DOCS/throughput).
- **Pair rate limit**: 1 message every 6 seconds to the same user (about 10/minute); bursts of up to 45 are borrowed from later; exceeding gives error `131056` (DOCS/about-the-platform, "Pair rate limits"). **[inference]** The agent must send one well-formed message per turn, not several quick ones.
- **API request limit** for management endpoints (templates, phone numbers): 200 requests/hour, 5,000 once a number is registered (DOCS/about-the-platform, "Rate limits"). Sending messages is governed by throughput, not this.
- **Quality**: users can block or report a business, and low quality for a sustained period leads to rate limits (DOCS/getting-opt-in; Policy section 7).
- **Payments**: the policy and template review apply the WhatsApp Commerce Policy to messages with prices; templates may not ask for card or bank numbers (DOCS/templates/template-review). Consistent with keeping payment out of scope.

## 7. If the Cloud API is not ready for the demo

| Option | What it does | Trade-off |
|---|---|---|
| **A. wa.me links (what the app does now)** | `https://wa.me/<number>?text=<url-encoded>` opens the chat with the text typed in (WhatsApp Help Center, "How to use click to chat", https://faq.whatsapp.com/5913398998672934). Already in `app/src/packages/agent/lib/whatsapp.ts`. | No account, no cost, no review, works today. But a person must press send, and **the app never sees the reply**: the Owner would paste it back. So it cannot show the agent negotiating by itself, which is ADR-0007's point. |
| **B. Cloud API test number (recommended for the demo)** **[inference]** | Real send and real webhook replies with up to 5 team phones as Suppliers (section 2). | Needs a Meta app, a webhook on a public HTTPS URL (so the Vercel deploy from ADR-0004 must happen first), and a system user token. All free. Template-started messages outside a window are limited to `hello_world` unless a custom template gets approved (up to 24 h). |
| **C. Simulated Supplier inside the app** **[inference]** | A "Supplier" chat panel in the app, fed through the same parser and limit checks as a real webhook. | Fully under our control and repeatable on stage; judges see the negotiation logic. It is visibly not real WhatsApp, so it should be a fallback or a "replay" behind B, not instead of it. |
| D. Unofficial WhatsApp Web libraries | Automate a personal WhatsApp account. | Against "Using unauthorized third-party tools is prohibited" (DOCS/about-the-platform, "Terms and policies"), and the number can be banned. Do not use. |
| E. A Business Solution Provider (BSP) sandbox | Partners resell the same API with their own sandbox. | Another account and terms, usually paid after a trial; adds nothing over B for a one-week demo. Not researched further. |

---

## What this means for our demo

1. **Run the demo on Meta's free test number** (option B). Nothing in it needs a business verification, payment or a real number. The only wait is a custom template's review, up to 24 hours, and the demo can avoid it: each team phone messages the test number first, which opens the 24-hour window, and then the agent negotiates with free-form text. Keep the C fallback (simulated Supplier) for when the venue's network or Meta fails.
2. **Deploy first.** Replies arrive only at a public HTTPS webhook, so the Vercel + Supabase deployment (ADR-0004) is now on the critical path. The webhook must check `X-Hub-Signature-256` against the raw body, answer the GET handshake, and drop duplicate `wamid`s.
3. **The design must respect the window.** Outside 24 hours the agent can only send a fixed Utility template (the order with its details); the AI-written negotiation happens only after the Supplier replies. A pure `{{1}}` template for AI text will be classed Marketing or rejected. One message per turn (pair rate limit: 1 per 6 s).
4. **Cost is small** for a real bakery: about RM 0.056 per Utility template and the first 1,000 replies a month free, roughly RM 10 a month; RM 0.35 per message if Meta calls the template Marketing.
5. **For a real bakery later**: its number must leave the WhatsApp app (or go through a partner for coexistence), it needs a payment method, an opt-in record per Supplier, and an escalation path to the Owner. Business verification is optional at first (250 new conversations a day is plenty).
6. ADR-0007's line "Account review can take days" is too pessimistic for the demo: nothing in the demo path needs a review. It still holds for business verification (time [unverified]).

## Unverified

- The 5-recipient limit and code verification for the *ordinary* test number (confirmed on Meta's sandbox page only).
- Whether the test number expires; what name recipients see; whether messages from it are charged.
- Whether a test Messaging account can create and get approval for custom templates.
- How long business verification takes.
- Whether Meta will approve a bakery-to-Supplier purchase order template as Utility (no example in the guidelines).
- That Vercel's default domain satisfies the TLS requirement (my knowledge, not checked).

## Sources

Meta for Developers (DOCS = https://developers.facebook.com/documentation/business-messaging/whatsapp):
- DOCS/get-started
- DOCS/about-the-platform
- DOCS/access-tokens
- DOCS/business-phone-numbers/phone-numbers
- DOCS/display-names
- DOCS/calling/sandbox
- DOCS/embedded-signup/onboarding-business-app-users
- DOCS/webhooks/overview
- DOCS/webhooks/create-webhook-endpoint
- DOCS/webhooks/set-up-whatsapp-echo-bot
- DOCS/webhooks/reference/messages/text
- DOCS/messages/send-messages
- DOCS/messages/interactive-reply-buttons-messages
- DOCS/templates/overview
- DOCS/templates/template-categorization
- DOCS/templates/template-review
- DOCS/messaging-limits
- DOCS/upcoming-messaging-limits-changes
- DOCS/throughput
- DOCS/getting-opt-in
- DOCS/pricing (and its "MYR list rates", "USD list rates", "MYR volume tiers" rate-card files, effective 1 Oct 2026)
- DOCS/pricing/ai-providers

Other Meta and WhatsApp pages:
- Meta Terms for WhatsApp Business Platform, section 4.7: https://www.facebook.com/legal/Meta-Terms-for-WhatsApp-Business-Platform
- WhatsApp Business Messaging Policy: https://whatsappbusiness.com/policy/
- WhatsApp pricing (marketing site): https://whatsappbusiness.com/products/platform-pricing/
- Click to chat: https://faq.whatsapp.com/5913398998672934
- Business verification help article (body not readable): https://www.facebook.com/business/help/2058515294227817

Nothing was installed, signed up for or paid for. Downloaded only public pages and Meta's public rate-card files into the session scratchpad.
