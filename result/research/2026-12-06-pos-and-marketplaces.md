# POS direct connection and Shopee/Lazada stock sync

Date: 2026-12-06. Ticket: `app/.scratch/real-shop/issues/21-pos-and-marketplaces-research.md`. Research only: nothing installed, no accounts made, no third-party code run.

Tags: **[S]** read on the vendor's own page (fetched today); **[S3]** third-party page (integrator, SDK, blog), not the vendor; **[I]** our inference; **[U]** unverified (could not open the source).

## Summary

| System | Sales/stock API? | How a third party gets in | Time to access | Cost | Verdict |
|---|---|---|---|---|---|
| **Loyverse** | Yes: REST + webhooks (receipts, inventory) | Owner makes a token in Back Office (self-serve); OAuth app via "Register as developer" | Minutes | API not priced; "Integrations" listed free [S] | **Connect directly**; best case |
| **StoreHub** | Yes, but no public docs | Credentials from StoreHub Customer Care / sales rep | Unknown (a support request) | "Extensive API access" only on **Pro, from RM471/mo** (Starter RM122, Advanced RM235) [S] | Ask; on Pro, connect; else keep CSV or use StoreHub's own marketplace sync |
| **Qashier** | "Connect Qashier to anything via API"; no public docs | Enquiry → Malaysia integrations team scopes it | Scoping call, unknown | Not stated | Keep CSV; ask Qashier |
| **Xilnex** | Yes: public API guide, item sync, Event Hub with sales and stock events | "Request authentication API token from Xilnex Team" | Unknown | Not stated | Possible on request; mid-market and enterprise |
| **EasyStore (POS)** | Yes: public developer platform, OAuth apps, webhooks incl. `order/create`, `inventory_level/...` | Free Partner account → app → Owner installs it | Same day [I] | POS only on **Growth RM899/mo** (Standard RM249, Business RM499) [S] | If the shop uses it, Stockvia becomes an EasyStore app; EasyStore already syncs Shopee/Lazada |
| **iSeller** | No public API found | Malaysia sold through distributor GO-POS [S] | Unknown | Unknown | Keep CSV |
| **Shopee Open Platform** | Yes: v2 product stock, orders, push | Developer account + "Seller In House System" app; Owner authorises the shop | **[U]** official docs refused | Free [U] | Possible; check eligibility first (region rules, minimum orders or seller tier) |
| **Lazada Open Platform** | Yes: sellable quantity update, orders, push | "Personal Self-Developed" (no business licence) or "Enterprise Self-Developed" account + "Seller In-house APP" | "A few hours to a couple of business days" [S3: Odoo] | Free [U] | Possible; lower barrier than Shopee |
| BigSeller (middleware) | Marketplace sync and POS; API "sold separately" [S3] | Owner signs up | Same day | Free up to 1,500 orders/mo, 3 stores [S3: vendor blog] | Fallback if the Owner wants no build |

**Main finding:** the overselling risk comes from the **weekly POS CSV**, more than from the missing marketplace link. Stockvia's stock between imports is a forecast. Pushing that forecast to Shopee and Lazada would spread the error. Step one is getting POS sales within minutes; the marketplace push comes after it.

## 1. POS systems used by small Malaysian shops

**Loyverse**
- Token: Back Office → Access Tokens; "Up to 20 tokens can be created for one account"; "The token gives unlimited access to all resources provided by the Loyverse API" (no scopes) [S: help.loyverse.com/help/loyverse-api].
- Cost: pricing lists Integrations as free; paid add-ons are Unlimited sales history USD 5/store/mo, Employee management USD 5/employee/mo, Advanced inventory USD 25/store/mo [S: loyverse.com/pricing]. Sales history beyond 31 days is paid: the API may then only see 31 days back [I].
- Data: receipts with line items, payments, taxes and refunds; stock levels per variant, with batch update [S3: apis.io, Pipedream]. Webhook types `receipts.update`, `inventory_levels.update`, `items.update`, `customers.update`, `shifts.create` [S3: withone.ai]. OAuth scopes such as `RECEIPTS_READ`, `ITEMS_WRITE` [S3].
- Limits: ~60 requests/min per account [S3, U]; the official reference (developer.loyverse.com/docs) showed only a sign-in page to the fetcher.
- Terms: the general Terms of Use apply; no API-specific terms on the API page [S: loyverse.com/loyverse-pos-api].

**StoreHub**
- No public developer docs. The only API description is an **unofficial** reverse-engineered client: Basic auth `storeName:apiToken`, token "from your StoreHub sales representative", transactions with date filters, inventory per store, products; **3 calls per second** [S3: pyyupsk.github.io/storehub].
- Zetpy (an integrator) connects with "Consumer Username and Consumer Secret" from StoreHub Customer Care, imports products and stock, and posts online orders back as invoices [S3: zetpy.com/storehub]. So partners do use an API.
- Malaysian pricing: Starter from RM122/mo, Advanced from RM235/mo, **Pro from RM471/mo with "Extensive API access"** [S: storehub.com/my/pricing].
- StoreHub has its **own Marketplace Integration**: Shopee, Lazada, TikTok Shop, Zalora, Shopify, WooCommerce; "real-time inventory sync"; price and plan not shown [S: storehub.com/my/marketplace-integration; blog, May 2024].
- Webhooks: none documented [U].

**Qashier**
- "We provide clear API documentation and dedicated onboarding support"; access starts with an enquiry, then "Someone from our Malaysia integrations team gets in touch to scope it" [S: qashier.com/my/api-integration]. No public endpoint list; the only webhook named is a payment webhook.
- E-commerce sync only with Shopify and WooCommerce (one at a time); Shopee and Lazada are not named [S: qashier.com/my/ecommerce-integration; S: support.qashier.com Shopify article via search].

**Xilnex**
- Public "Xilnex API Guide for 3rd party" (updated 2026): headers `appid`, `token`, `auth`; "Request authentication API token from Xilnex Team"; item sync `GET https://api.xilnex.com/apps/v2/sync/items` polled with `lastTimestamp` (examples every 1–5 min); idempotency key valid 120 min; mentions stock balance retrieval without an endpoint [S: support.xilnex.com].
- Event Hub lists Create/Confirm/Complete/Cancel/Update Sales, Complete Stock Adjustment, Goods Receive, Transfer Note events; the page does not say how they are delivered [S].
- Cost, rate limits: not stated [U].

**EasyStore (POS)**
- Free Partner account → development store → app with Client ID/secret → the merchant installs it and the app gets an access token (`EasyStore-Access-Token`) [S: developers.easystore.co/docs/api].
- Webhooks: `order/create|update|paid|cancel`, `refund/create`, `product/update`, `inventory_level/inventory_quantity_update`, and more; HMAC-SHA256 with the client secret; retried for up to 2 days; "Duplicates and out-of-order delivery can happen"; "Webhooks can be missed, so run periodic reconciliation". Inventory webhooks carry `EasyStore-Webhook-Trigger-By-App` so an app can ignore its own changes [S: .../docs/api/webhooks].
- Rate limit: per shop, given in the `X-RateLimit-Limit` / `X-RateLimit-Remaining` headers; no number published [S].
- Pricing (MY): Standard RM249, Business RM499, **Growth RM899 (POS included)**, Success RM1,199; Shopee/Lazada order sync on every plan (2–10 accounts per marketplace) [S: easystore.co/en-my/pricing]. Whether POS sales arrive as `order/create` is not stated [U].

**iSeller**
- No public API or developer portal found. It entered Malaysia through an exclusive partnership with distributor GO-POS [S: isellercommerce.com blog]. Marketplace listing and per-marketplace warehouse stock exist [S: isellercommerce.com/Marketplaces].

**Others found**
- **BigSeller** (marketplace ERP with POS): free up to 1,500 orders/mo, 3 stores [S3: vendor blog]; API sold separately [S3: OneCart comparison].
- **SiteGiant**: Malaysian omnichannel with POS and Shopee/Lazada sync; no open API found [S3].
- **Zetpy**: middleware between StoreHub and the marketplaces [S3].

## 2. Shopee and Lazada for one Malaysian seller

**Shopee Open Platform** (open.shopee.com **refused every fetch**; everything below is [S3] or [U])
- Registration: a Shopee seller account plus an Open Platform account. Requirements "are regionally specific"; "many regions require a minimum number of orders within a specific time frame or a certain seller tier" [S3: Odoo docs]. Guides describe the developer form as "Registered Business Seller" with a business registration number [S3: Qiscus]. Whether an individual seller can register is **not confirmed**.
- App category: **Seller In House System** (for the seller's own tool), distinct from ISV apps [S3: Qiscus, Smartship]. Test and production apps have separate Partner ID/Key [S3: Odoo].
- Tokens: access token 4 hours, refresh token 30 days [S3: Inlinex, community blogs]; shop authorisation term **[U]**.
- APIs: `v2.product.update_stock` (stock per `model_id`), `/api/v2/order/get_order_list`, `/api/v2/logistics/ship_order` [S3]. Push notifications for orders and items exist [S3: API directory]; exact push names [U].
- Limits: "10 requests per second for most endpoints", per shop [S3: Inlinex].
- Stock rules: "Shopee does not allow anyone to update the stock once promotions start"; no updates while the shop is on holiday [S3: Easy Shopee help].
- Terms: partners must follow the Open Platform Partner rules and Data Protection Policy (developer guide pages 32 and 34) [S3: Zetpy]; text not read [U]. **No rule against syncing stock from an external system was found**; ERP sync is the stated purpose of the in-house category [I].
- Penalty for overselling: cancellations for lack of stock count towards the Non-Fulfilment Rate and penalty points; Malaysia thresholds reportedly moving to 10% / 20% from 6 Apr 2026 [S3: Shopdora, BigSeller]. Asking the buyer to cancel still counts against the seller [S3].

**Lazada Open Platform** (open.lazada.com rendered only its title to the fetcher)
- Registration at open.lazada.com: partner type **Personal Self-Developed** (no business licence) or **Enterprise Self-Developed** (upload a business licence); "Approval typically takes a few hours to a couple of business days"; app category **Seller In-house APP**; IP field "The application is cloud-hosted" [S3: Odoo docs].
- Authorisation: the seller grants consent, the code is exchanged for access and refresh tokens; it must be renewed, and sync stops when it lapses [S3: DealPOS]. Exact lifetime [U].
- Stock: sync only merchant-fulfilled (FBM) stock; Fulfilled-by-Lazada stock is Lazada's [S3: Odoo]. Update with Update/Adjust Sellable Quantity. A quantity below units reserved for a campaign is refused ("negative sellable on channel inventory") [S3: OneCart]. Unpaid orders hold stock for 30 min [S3: Zetpy].
- Campaigns: during 11.11 (2025), "Update Price Quantity" and "Update Sellable Quantity" were downgraded for set hours; "The Adjust Sellable Quantity API is still available" [S3: SiteGiant notice].
- Push Mechanism: a callback URL receives updates [S3: laraditz/lazada]; message types [U]. Rate limits: per app and per shop, numbers [U].
- Penalty: seller-fault cancellations (out of stock) raise the cancellation rate, which feeds ratings, campaign eligibility and the daily Order Volume Limit; cancelling as "Out of Stock" can set the SKU to 0 [S3: BigSeller; S: community.lazada.sg].

## 3. Avoiding oversell with one ledger

**What Stockvia already has** (spec + tickets 09, 11):
- One stock ledger (`stock_movements`), updated by POS imports (weekly CSV through the upload-only link, Undo for 24 h).
- **Projected stock** = ledger − forecast sales since the last import − open online holds; one-day forecast **buffer**; the web shop sells only above it, shows bands, never counts.
- `reservations` (30 min unpaid; paid ones until a POS import covers the ring-up day); cap on unpaid holds (half of what can be sold online).
- "Counted once": an online order is matched to its POS receipt (note, else the one receipt holding all lines), so a sale rung up on the POS is not counted twice.
- Webhook receipts kept in Postgres with a unique id (the `payment_events` pattern) and a night job.

**What is missing for marketplaces:** a channel/listing map (Stockvia item ↔ Shopee `item_id`/`model_id`, Lazada `SellerSku`, pack size); marketplace orders as reservations; an outbound stock queue; reconciliation; per-channel buffers.

**Proposed rules** [I, based on the sources above]:
1. **Single writer.** Only one system pushes stock to each marketplace. If the POS's own marketplace sync (StoreHub, EasyStore) or BigSeller is on, Stockvia does not also push; two writers overwrite each other.
2. **Available to sell (ATS)** per item = ledger on hand − open reservations (web holds + marketplace orders not yet shipped or not yet in the ledger) − buffer. The marketplace gets `max(0, ATS − channel buffer)`, as an absolute set and never as a delta, so a repeated push is harmless.
3. **Buffer from the data delay:** channel buffer ≥ the item's sales rate across the other channels × the worst sync delay. With weekly CSV the delay is 7 days, so the buffer would swallow the stock: do not sync marketplaces on a forecast. With a POS webhook or 5-minute polling, 1–2 units is enough for slow items.
4. **The last units go to the counter.** When ATS ≤ buffer, marketplaces drop to 0 first: a marketplace cancellation costs penalty points and order limits, while at the counter Staff can say sorry in person.
5. **Events plus reconciliation.** Push on every ledger change, batched for 30–60 s. Take marketplace orders from push, and still poll the order list every 5–15 min, because pushes can be duplicated, late or lost (EasyStore says so of its own webhooks). Every few hours, read marketplace stock back and flag drift.
6. **Counted once.** Marketplace orders become ledger movements in Stockvia. If Staff also ring them up on the POS, use ticket 11's matching (order number in the note) so they are not deducted twice.
7. **Locked stock.** When a push is refused (Shopee promotion lock, Lazada campaign reservation, holiday mode), mark the listing "locked", treat the campaign quantity as allocated to that channel, and alert the Owner. Do not retry in a loop.
8. **Packs and decimals.** A listing sells packs (for example 6 × 250 g) while the ledger counts units or kg: ATS ÷ pack, rounded down. Weighed items (kg) stay off the marketplaces.

## 4. Questions for the Owner

1. Which POS brand, which plan, and who holds the admin login? (StoreHub: are you on Pro? Has Customer Care ever given API credentials?)
2. Is the POS's own marketplace or online-store sync switched on (StoreHub Marketplace Integration, EasyStore, Qashier–Shopify)?
3. Do you sell on Shopee, Lazada or TikTok Shop now? Shop names, about how many orders a month, how many products listed. Shopee: individual or registered business (SSM no.), Mall or Preferred?
4. Who creates listings and changes stock on the marketplaces today, and with what tool (Seller Centre by hand, BigSeller, SiteGiant, Zetpy)?
5. Are marketplace orders also rung up on the POS? Are they packed from the same shelf stock?
6. Any Fulfilled-by-Lazada or Shopee warehouse stock?
7. Do you join campaigns (9.9, 11.11, 12.12) with reserved campaign stock?
8. Are items listed as packs or bundles different from the POS unit? Any weighed items listed?
9. Rather "shown sold out a bit early" or "risk an occasional cancellation"? (This sets the buffer.)
10. Does the POS run offline at times? (Offline receipts arrive late and widen the delay.)
11. Will you log in to authorise the app, and again when the authorisation must be renewed?

## Recommendation

1. **Now:** ask questions 1–5. Until there is an answer, move the upload-only link from weekly to **daily (end of day)**. It costs the Owner 1 minute and cuts the data delay from 7 days to 1.
2. **POS direct, by brand:** Loyverse → token + `receipts.update` webhook (build first; self-serve and free). EasyStore → Stockvia as an EasyStore app. StoreHub on Pro → request credentials from Customer Care, poll transactions within 3 calls/s. Xilnex → request a token. Qashier, iSeller, StoreHub below Pro → keep the CSV link.
3. **Marketplaces:** if the POS already syncs Shopee/Lazada, **leave it as the writer**; Stockvia reads the POS and subtracts its own web holds. Otherwise, and only after step 2 brings delays down to minutes: build a Lazada Seller In-house app first (personal account allowed, approval in hours to days), then Shopee once eligibility is confirmed. If the Owner wants no build, use BigSeller's free tier as the marketplace writer and keep Stockvia on the POS side.
4. **Do not** push marketplace stock from the forecast-based projection.

Devil's advocate: if the shop has no marketplace shops (the questionnaire has not been answered), all of section 2 is unused. That is why question 3 comes before any build.

## Could not verify

- Every Shopee Open Platform fact: open.shopee.com refused every fetch ("unable to fetch"). Eligibility for an individual seller, approval time, authorisation term, push names, exact limits and the Partner rules text all remain [U].
- Lazada: open.lazada.com returned only its title (rendered by JavaScript). Token lifetimes, rate limits and push message types are [U].
- Loyverse: developer.loyverse.com/docs showed only a sign-in page. The rate limit (~60/min) and webhook names come from third parties.
- StoreHub: no official API docs. The rate limit (3/s) and endpoints come from an unofficial client. Whether Advanced includes any API is unknown.
- Qashier, Xilnex, iSeller: cost, approval time and rate limits not published.
- EasyStore: numeric rate limit not published. Whether POS sales arrive as orders is unknown.
- BigSeller free-tier limits come from the vendor's own blog. help.shopline.com returned 403. bigseller.com/en_US/pricing.htm and one EasyStore URL returned 404.
- The Shopee NFR thresholds and the Lazada cancellation thresholds for Malaysia come from third-party blogs.

## Sources read

Vendor pages: help.loyverse.com/help/loyverse-api; loyverse.com/pricing; loyverse.com/loyverse-pos-api; storehub.com/my/pricing; storehub.com/ph/pricing; storehub.com/my/marketplace-integration; storehub.com/blog/introducing-storehub-marketplace-integration; qashier.com/my/api-integration; qashier.com/my/ecommerce-integration; support.xilnex.com (API Guide for 3rd party; Available Events: Xilnex Event Hub); developers.easystore.co/docs/api, /docs/api/webhooks, /docs/api/getting-started/api-call-limit; easystore.co/en-my/pricing.
Third-party pages: odoo.com documentation (Shopee setup and manage; Lazada setup and features); pyyupsk.github.io/storehub; zetpy.com/storehub; developer.inlinex.com.sg (Shopee API guide); shopee-channel.helpscoutdocs.com (stock syncing); getonecart.com (Lazada negative sellable); sitegiant.my (Lazada 11.11 API downgrade notice); search-result snippets from BigSeller, Shopdora, Qiscus, DealPOS, withone.ai, apis.io and community.lazada.sg.
