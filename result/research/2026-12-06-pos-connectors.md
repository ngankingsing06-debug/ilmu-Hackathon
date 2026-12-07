# POS connectors: field-level detail per brand

Date: 2026-12-06 (finished 12-07). Follows `2026-12-06-pos-and-marketplaces.md`, which covers access and cost. This note gives what an adapter needs: endpoints, auth, verbatim field names, refunds, paging, and the CSV route where there is no API. Research only: nothing installed, no accounts made, nothing paid. Third-party code was read as text (curl to a scratch folder), not run.

Tags: **[S]** read today on the vendor's own page or vendor-published file (URL given); **[S, snippet]** vendor page seen only as a search-result excerpt; **[S3]** third-party page or code (integrator, SDK, mirror); **[I]** our inference; **[U]** unverified, could not see it.

Target row for every adapter: `receipt_id, sold_at (ISO with offset), product, quantity, unit_price | line_total, kind (sale | refund | void), sku/barcode?`.

## Summary

| # | Brand | Route | Auth | Sales endpoint | Test access without the Owner | Field confidence |
|---|---|---|---|---|---|---|
| 1 | **StoreHub** | CSV export now; API only on Pro, credentials from a sales rep | HTTP Basic `storeName:apiToken` [S3] | `GET https://api.storehubhq.com/transactions` [S3] | No (token only from StoreHub) | API: medium (unofficial typed client). CSV: low (some column names only) |
| 2 | **Qashier** | XLSX export (Transactions → EXPORT → Transaction Details) | API by enquiry, no public docs | none public | Free plan exists [S3]; API no | Low: export columns [U] |
| 3 | **Loyverse** | **API + webhook** (build first) | Bearer personal token from Back Office → Access Tokens [S]; or OAuth | `GET https://api.loyverse.com/v1.0/receipts` [S3] | **Yes**: free Loyverse account, make a token, create test receipts by API | **High** (3 independent third-party sources agree; official reference behind sign-in) |
| 4 | **AutoCount** (OneSales POS cloud; AutoCount POS on-prem) | Excel export; maybe AutoCount Accounting via AOTG API or SQL Server read | OneSales "API Keys" tab [S, snippet]; AOTG [S, snippet] | [U] | No | Low |
| 5 | **SQL Account + SQL POS** (eStream) | SQL POS posts Cash Sales into SQL Account; read SQL Account REST API or the Firebird DB | AWS SigV4 (`execute-api`, `ap-southeast-1`), keys from support@sql.com.my [S] | `https://api.sql.my/...`; `/salesinvoice` seen, a Cash Sales endpoint [U] | No (keys from vendor, setup fee) | Low–medium |
| 6 | **EasyStore** (POS on Growth plan only) | **API + webhook** (Stockvia as an EasyStore app) | OAuth app, header `EasyStore-Access-Token` [S] | `GET https://{shop}/api/3.0/orders.json` [S] | **Yes**: free Partner account + development store [S] | **High** for orders; whether POS sales arrive as orders [U] |
| 7 | **Xilnex** | API on request; Event Hub sales events | headers `Appid`, `token`, `auth` [S] | read endpoint for sales [U] (public guide only shows *creating* F&B sales) | No | Low |
| 8 | **Shopify POS** | **API + webhook** | Dev Dashboard app (client credentials or OAuth); scopes `read_orders` (+ `read_all_orders` for >60 days) [S] | GraphQL `orders(query: "source_name:pos ...")` [S] | **Yes**: free dev store via Partner account [S] | **High**, but few Malaysian retail shops use it [S3] |

Dropped: **Square**: card processing only in US, Canada, Australia, Japan, UK, Ireland, France, Spain; "We currently don't support payment card processing outside of these countries" [S: squareup.com/help/gb/article/4956]. **iSeller**: no API or export docs found; sold in Malaysia only through distributor GO-POS (earlier note). **Slurp!**: F&B focus [S3]. **OrderEase / Qubeapps / BizCount / Bukku**: no Malaysian retail-POS evidence came up in any search; not researched further [U].

Watch: **MyInvois e-POS**, a free POS from LHDN (HASiL) for businesses with annual sales up to RM5 million, with sales and inventory, on phone or tablet [S3: says.com, sponsored by LHDN, 30 Apr 2026]. Export or API not mentioned [U]. Small shops may move to it for e-invoicing; ask the Owner.

## 1. Which brands, and on what evidence

No independent Malaysian market-share data was found (no IDC/Statista figure; 6sense gives StoreHub 0.03% worldwide, useless for Malaysia [S3]). Ranking is therefore **[I]**, built from vendor claims and how often a brand appears in Malaysian buyer guides:

- StoreHub: "18,000+ restaurants, retailers, and service-based businesses", "#1 POS System in Malaysia" (no basis given) [S, snippet: storehub.com/my]; 20,000+ merchant locations across MY, PH, TH, JP [S3: FinTech Global 2026].
- Qashier: "more than 20,000 merchants across Singapore, Malaysia, Thailand and the Philippines", US$1 bn annualised payment volume [S3: Utusan/Kosmo reprint of press release, 2026]; Malaysia alone: "thousands" [S, snippet]. Essential plan from RM158/month, forever-free plan [S3: HitPay, competitor].
- Loyverse: named in Malaysian guides as the free option for micro shops, "local support is described as limited" [S3: niagawan.com snippet].
- AutoCount OneSales POS: from RM130/month per counter, free trial 200 transactions, "less suitable if you don't already use other AutoCount products" [S3: HitPay comparison, updated 13 Oct 2026].
- SQL Account: large Malaysian accounting base (vendor claim [U]); SQL POS needs SQL Accounting and Firebird on Windows [S: wiki.sql.com.my/wiki/Pos].
- EasyStore: "Over 50,000 brands" [S3: EasyStore's own blog]; POS only on Growth RM899/mo (earlier note).
- Xilnex: appears in vendor top-5 lists for retail [S3]; mid-market.
- Shopify POS: listed 2nd in SiteGiant's "10 Best Retail POS 2026" [S3], but Shopify Payments is not available to Malaysian merchants and the POS card reader depends on it [S3: Airwallex, HitPay, Shopify community]. Low real use [I].

**For a baking-supplies shop** the likely set is StoreHub, Qashier, Loyverse, or an accounting-linked POS (AutoCount, SQL) if the shop already keeps books there [I]. Question 1 to the Owner stays: which POS and which plan.

## 2. Brands with an API

### 2.1 Loyverse (build first)

Official reference `developer.loyverse.com/docs/` shows only "Loyverse API reference" and a Sign in link to a fetcher [S]. Field names below come from three third-party sources that agree: the withone.ai mirror of the docs (field list + example response), the apis.io OpenAPI file, and Pipedream's component source with a sample `receipts.update` event. All [S3].

- **Base URL**: `https://api.loyverse.com/v1.0` [S3: apis.io, Pipedream `loyverse.app.mjs`].
- **Auth**: `Authorization: Bearer <token>`. Owner: Back Office → "Access Tokens" → "+ Add access token", optional expiry; "Up to 20 tokens can be created for one account"; "The token gives unlimited access to all resources provided by the Loyverse API" [S: help.loyverse.com/help/loyverse-api]. OAuth: authorize `https://api.loyverse.com/oauth/authorize`, token `https://api.loyverse.com/oauth/token`, scopes incl. `RECEIPTS_READ`, `ITEMS_READ`, `INVENTORY_READ`, `STORES_READ`, `MERCHANT_READ` [S3: apis.io].
- **List receipts**: `GET /receipts`. Query: `receipt_numbers` (comma list), `since_receipt_number`, `before_receipt_number`, `store_id`, `order`, `source`, `updated_at_min`, `updated_at_max`, `created_at_min`, `created_at_max`, `limit`, `cursor` [S3: withone.ai; same list in matteobe/loyverse Python wrapper]. `limit` 1–250, default 50 [S3: apis.io + matteobe wrapper]. Results "sorted by `created_at` descending"; response `{ "receipts": [...], "cursor": "..." }` [S3]. Example date filter value `2020-03-30T18:30:00.000Z` [S3].
- **One receipt**: `GET /receipts/{receipt_number}` [S3].
- **Receipt fields** (verbatim): `receipt_number`, `note`, `receipt_type` (`SALE` | `REFUND`), `refund_for`, `order`, `created_at`, `receipt_date`, `updated_at`, `cancelled_at`, `source`, `total_money`, `total_tax`, `points_earned`, `points_deducted`, `points_balance`, `customer_id`, `total_discount`, `employee_id`, `store_id`, `pos_device_id`, `dining_option`, `tip`, `surcharge`, `total_discounts[]` (`id`, `type`, `name`, `percentage`, `money_amount`), `total_taxes[]` (`id`, `type` `INCLUDED`|`ADDED`, `name`, `rate`, `money_amount`), `line_items[]`, `payments[]` [S3: withone.ai; identical keys in the Pipedream sample].
- **Line item fields**: `id`, `item_id`, `variant_id`, `item_name`, `variant_name`, `sku`, `quantity`, `price`, `gross_total_money`, `total_money`, `cost`, `cost_total`, `line_note`, `total_discount`, `line_taxes[]`, `line_discounts[]`, `line_modifiers[]` (`id`, `modifier_option_id`, `name`, `option`, `price`, `money_amount`) [S3].
- **Payments**: `payment_type_id`, `name`, `type` (e.g. `NONINTEGRATEDCARD`), `money_amount`, `paid_at`, `payment_details` [S3].
- **Refunds / voids**: a refund is its own receipt with `receipt_type: "REFUND"` and `refund_for` = the sale's `receipt_number` (docs example: refund `1-1002` with `"refund_for": "1-1001"`) [S3: apis.io/withone search excerpts]. A cancelled receipt keeps its number and gets `cancelled_at` (null when active) [S3]; "cancelled receipts are excluded from all reports" [S, snippet: help.loyverse.com/help/how-cancel-receipts]. Sign of `quantity` on refund lines [U]: test with a free account.
- **Time**: all timestamps UTC with `Z`, e.g. `"created_at": "2020-06-23T08:35:47.047Z"` [S3]. `receipt_date` can be backdated and is what Back Office reports use [S3]. Use `receipt_date` as `sold_at`, convert to `+08:00` (Malaysia has no DST) [I].
- **Example** (Pipedream sample `receipts.update` delivery, shortened) [S3: github.com/PipedreamHQ/pipedream components/loyverse/sources/receipt-updated-instant/test-event.mjs]:

```json
{
  "merchant_id": "7e2daef3-...",
  "type": "receipts.update",
  "created_at": "2024-03-23T20:18:58.546Z",
  "receipts": [{
    "receipt_number": "1001", "receipt_type": "SALE", "refund_for": null,
    "created_at": "2024-03-23T20:18:53.000Z", "receipt_date": "2024-03-23T20:18:53.000Z",
    "updated_at": "2024-03-23T20:18:53.000Z", "cancelled_at": null,
    "source": "Pipedream", "total_money": 0, "total_discount": 0,
    "store_id": "c3930770-...", "pos_device_id": null,
    "line_items": [{
      "id": "9553152a-...", "item_id": "e90d11be-...", "variant_id": "9de08ad3-...",
      "item_name": "name 2", "variant_name": null, "sku": "10001",
      "quantity": 1, "price": 0, "gross_total_money": 0, "total_money": 0,
      "cost": 20, "cost_total": 20, "total_discount": 0,
      "line_taxes": [], "line_discounts": [], "line_modifiers": []
    }],
    "payments": [{ "payment_type_id": "958a8756-...", "name": "Card",
      "type": "NONINTEGRATEDCARD", "money_amount": 0,
      "paid_at": "2024-03-23T20:18:53.000Z", "payment_details": null }]
  }]
}
```

  The withone.ai doc example: `receipt_number` `2-1008`, line `quantity` 2, `price` 10, `gross_total_money` 24, `total_money` 17.52, `total_discount` 7.4, `sku` `10010` [S3]. So `total_money` is after discounts and taxes; use it as `line_total` and `price` as list unit price [I].
- **Webhooks**: `POST /webhooks` with `url`, `type`, `status` (`ENABLED`|`DISABLED`); types `inventory_levels.update`, `items.update`, `customers.update`, `receipts.update`, `shifts.create`; `DELETE /webhooks/{id}` [S3: withone.ai, Pipedream]. Payload carries full receipts (sample above). **Signature header: none found [U]**. Pipedream verifies nothing. Safe design: treat a delivery as a hint and re-fetch `GET /receipts?receipt_numbers=...` with the token [I].
- **Incremental poll**: `updated_at_min` = last sync − overlap, so cancellations (which change `updated_at`, [I]) are caught; upsert by `receipt_number` [I].
- **Rate limit**: not published anywhere we could read [U]; earlier note's ~60/min is [S3, U].
- **Items / stock**: `GET /items`, `GET /variants`, `GET /inventory` → `inventory_levels[]` with `variant_id`, `store_id`, `in_stock` (example `125.5`, so decimals exist) [S3: withone.ai]; `POST /inventory` batch update (write field `stock_after` vs `in_stock` disputed between sources [U]); `GET /stores`, `GET /payment_types`, `GET /employees` [S3: Pipedream].
- **History limit**: "Unlimited sales history" is a paid add-on (USD 5/store/mo) [S, earlier note]; whether the API sees more than 31 days on the free plan [U].
- **Test access**: Loyverse POS is free to sign up; tokens are self-serve [S]. Create sales with `POST /receipts`, refunds with `POST /receipts/{receipt_number}/refund` (needs `line_items[].id` and `quantity`; not for receipts paid by integrated iZettle/SumUp) [S3: mindcloud, apis.io excerpt]. Enough to record real fixtures without the Owner.
- **CSV fallback**: Back Office → Reports → Receipts → Export, types "Receipts" and "Receipts by item" ("a detailed view of each item at the ticket") [S: help.loyverse.com/help/exporting-data-from-loyverse-account]. Column headers not published [U].

### 2.2 Shopify POS

- **API**: GraphQL Admin, `https://{store}.myshopify.com/admin/api/2026-10/graphql.json` [S: shopify.dev/docs/api/admin-graphql/latest/queries/orders].
- **Access**: new admin-created custom apps can no longer be made since 1 Jan 2026; use a Dev Dashboard app (client credentials grant when app and store are in the same organisation, else OAuth) [S, snippet: shopify.dev legacy/admin-custom-apps; S3: community.shopify.dev]. Order access "Requires `read_orders` access scope…"; "Only the last 60 days' worth of orders… by default", older needs `read_all_orders` [S: Order object page].
- **Query**: `orders(first, after, query, sortKey, reverse)`, default `sortKey` `PROCESSED_AT`; filter keys include `created_at`, `updated_at`, `processed_at`, `source_name`, `location_id`, `sku`, `status`, `test` [S]. POS orders have `source_name` `pos` [S3: Shopify dev forum / EZ Exporter]. Page size max [U] (input arrays cap at 250 [S: shopify.dev/docs/api/usage/limits]); rate limit is "Calculated query cost, by plan" [S], numbers [U].
- **Order fields**: `id` (GID), `name` (e.g. "#1001", not unique across stores), `createdAt`, `processedAt`, `updatedAt`, `cancelledAt`, `cancelReason`, `sourceName`, `sourceIdentifier`, `retailLocation`, `lineItems`, `refunds`, `currencyCode`, `test`, `staffMember` [S: objects/Order].
- **LineItem**: `id`, `name`, `title`, `variantTitle`, `sku`, `quantity` (`Int!`, includes refunded and removed units), `currentQuantity`, `originalUnitPriceSet`, `discountedUnitPriceSet`, `originalTotalSet`, `discountedTotalSet`, `totalDiscountSet`, `variant`, `product` [S: objects/LineItem]. Integer quantities only.
- **Refunds**: `Refund` `id`, `createdAt`, `note`, `refundLineItems`, `totalRefundedSet` [S]; `RefundLineItem` `createdAt`, `lineItem`, `quantity` (`Int!`), `priceSet`, `subtotalSet`, `totalTaxSet`, `restocked`, `restockType`, `location` [S].
- **Webhooks**: HTTPS delivery signed with `X-Shopify-Hmac-SHA256` = base64 HMAC-SHA256 of the raw body with the app's client secret; dedupe with `X-Shopify-Webhook-Id`; 8 retries over 4 hours, subscription deleted after 8 failures; 5-second total timeout [S: shopify.dev/docs/apps/build/webhooks/subscribe/https]. Topic names `orders/create`, `refunds/create` [U, not opened today].
- **Test access**: dev stores from a Partner account or a store with developer permissions, 250 per organisation, test payment gateway [S: shopify.dev .../development-stores]. Whether the POS app works on a dev store [U].

### 2.3 EasyStore (POS on Growth plan)

From EasyStore's own Postman collection for API 3.0 (`documenter.getpostman.com/view/4311545/2sBYPv2sYt`, read as JSON) [S].

- **Auth**: OAuth app from a free Partner account; header `EasyStore-Access-Token` [S: developers.easystore.co/docs/api]. Scope `read_orders` (orders, transactions, checkouts, returns), `read_products` (incl. inventory levels in 4.0), `read_locations` [S: .../getting-started/scopes].
- **List orders**: `GET /api/3.0/orders.json`. Query: `page`, `limit` ("maximum: 50"), `sort` (e.g. `processed_at.desc`), `ids`, `since_id`, `financial_status`, `fulfillment_status`, `processed_at_min|max`, `created_at_min|max`, `updated_at_min|max` (format `2014-04-25 16:15:47`), `customer_id`, `fields` (`items`, `refunds`, `transactions`, `fulfillments`, `discounts`, `taxes`, … ) [S]. The docs page says to send ISO with offset, e.g. `2026-10-01T00:00:00+08:00`, read in the store's time zone; response has `total_count`, `page_count`, `page`, `limit`; stop when `page` = `page_count` [S: .../popular-apis]. The two pages disagree on date format [I]: try ISO with offset first.
- **Order fields seen** (example): `id`, `number`, `order_number` ("#1239"), `name`, `currency_code` ("MYR"), `subtotal_price`, `total_discount`, `total_tax`, `total_rounding`, `total_amount`, `taxes_included`, `financial_status`, `fulfillment_status`, `line_items[]`, `refunds[]`, `location_id`, `source_name`, `source_type`, `cancelled_at`, `is_cancelled`, `created_at` ("2024-07-24T11:56:50+08:00"), `processed_at`, `updated_at`, `paid_at`, `sales_attributions.location[]` (`location_id`, `location_name`), `sales_attributions.staff[]` [S]. Money values are strings ("10.0").
- **Line item fields seen**: `id`, `order_id`, `product_id`, `variant_id`, `product_name`, `variant_name`, `sku`, `barcode`, `price`, `cost_price`, `total_discount`, `quantity` (integer in example), `total_tax`, `total_amount`, `subtotal`, `original_line_price`, `final_line_price`, `restocked_quantity`, `returned_quantity`, `line_level_total_discount` [S]. Decimal quantities [U].
- **Refunds**: `POST /orders/{id}/refund.json` body `amount`, `type`, `restock_items[]` (`order_item_id`, `quantity`) [S]; shape of `refunds[]` on an order [U] (example array was empty). Webhooks `refund/create`, `refund/cancel` [S].
- **Webhooks**: `POST /api/3.0/webhooks.json` `{ "webhook": { "topic", "url" } }`; topics `order/create|update|paid|partially_paid|cancel`, `refund/create|cancel`, `product/*`, `inventory_level/inventory_quantity_update`, `location/*` and more; header `Easystore-Hmac-Sha256` = **hex** HMAC-SHA256 of raw body with client secret; `Easystore-Topic`, `Easystore-Shop-Domain`; retries for up to 2 days; duplicates and out-of-order possible [S: .../docs/api/webhooks].
- **POS sales as orders**: "orders from the online store, marketplaces, social channels and point of sale all arrive in the same store" [S: popular-apis]; the POS `source_name` value [U]. June 2025: "all POS orders … will now use a newly formatted order number" [S, snippet: blog.easystore.co].
- **Items / stock**: `GET /api/3.0/products.json`, `/products/{id}/variants.json`, `GET /api/3.0/locations.json` [S].
- **Test access**: free Partner signup at partners.easystore.co/signup, development store, app with Client ID/secret [S: .../getting-started]. Whether a dev store can ring POS sales [U].
- Privacy: order JSON includes customer name, phone and address; the adapter should drop them [I].

### 2.4 StoreHub (API on Pro only)

No official docs. Source: the unofficial MIT TypeScript client `github.com/pyyupsk/storehub` ("based on reverse-engineering", last commit 2026-05-08, 1 star), read as text [S3].

- **Base URL** `https://api.storehubhq.com`; **auth** `Authorization: Basic base64(storeName:apiToken)`; token "from your StoreHub sales representative"; **3 calls per second** [S3].
- **Endpoints**: `GET /transactions` (query passed through; docs example `startDate`, `endDate` as `2024-01-01`; real parameter names [U]), `GET /products`, `GET /products/{id}`, `GET /inventory/{storeId}`, `GET /stores`, `GET /customers`, `GET /employees`, `GET /timesheets` [S3]. Response is a plain JSON array; pagination [U].
- **Transaction fields** (verbatim): `refId`, `invoiceNumber`, `storeId`, `registerId`, `employeeId`, `transactionType` (`"Sale" | "Return"`), `transactionTime`, `total`, `subTotal`, `tax`, `discount`, `roundedAmount`, `serviceCharge`, `promotions[]`, `items[]`, `payments[]` (`paymentMethod`, `amount`), `isCancelled`, `terminalNumber`, `channel`, `customerRefId?`, `cancelledTime?`, `cancelledBy?`, `returnReason?`, `saleInvoiceNumber?` [S3]. Format and zone of `transactionTime` [U].
- **Item fields**: `productId`, `quantity` (number), `total`, `subTotal`, `tax?`, `taxCode`, `discount`, `unitPrice?`, `itemType`, `notes`, `deductedTax`, `promotions[]`, `selectedOptions?` [S3]. **No product name or SKU on the line**: join `productId` to `GET /products` (`id`, `name`, `sku?`, `barcode?`, `unitPrice?`, `parentProductId?`, `variationValues?`) [S3].
- **Refund / void**: `transactionType: "Return"` with `saleInvoiceNumber` pointing to the sale [S3, I]; void = `isCancelled: true` + `cancelledTime` [S3].
- **Stock**: `GET /inventory/{storeId}` → `productId`, `quantityOnHand`, `warningStock?` [S3].
- **Webhooks**: none known [U].
- **CSV route (all plans)**: BackOffice → "Offline Transactions" → date range → "Export CSV" [S: care.storehub.com article 15898099]. Columns named in StoreHub's own reconciliation guide: "Is_Cancelled" ("True" = cancelled), "Transaction Type" (value "Return"), "Customer", "Total", payment columns starting at "Cash" [S]. The guide treats one row as one transaction [S]; **line items in this export [U]**. Over 5,000 records → emailed as zip; data kept 2 years [S, snippet]. Product catalogue: Products → "Export to CSV" [S, snippet]. Need a real export from the Owner.

### 2.5 Xilnex

- Public "Xilnex API Guide for 3rd party" (2026): headers `Appid`, `token`, `auth`, optional `Idempotency_Key` (120 min), `X-Origin`; envelope `ok`, `status`, `warning`, `error`, `data` [S: support.xilnex.com].
- Read endpoints shown: `GET https://api.xilnex.com/apps/v2/sync/items` (incremental by `data.lastTimestamp`, hex, passed back as `starttimestamp`), `GET .../logic/v2/outlets`, `.../logic/v2/clients/query` [S].
- Sales endpoints shown only **create** F&B sales: `.../logic/v2/sales/fnbOrders`, `.../fnbOrders/total`, `.../sales/paymentsv2`; sales response fields `salesNo`, `salesStatus`, `totalAmount`, `salesDateTime`, `businessDate`, `salesItemId`, `subTotal`, `discountAmount` [S]. A GET for sales and how Event Hub sales events are delivered [U]. Developer portal `developers.xilnex.com` (Stoplight) renders nothing to a fetcher [S].
- Route: ask Xilnex for the sales-read endpoint or Event Hub delivery along with the token [I].

## 3. Brands without a public API

### Qashier
- QashierHQ → Transactions → EXPORT → "Transaction Details" / "Transaction Summary" / "Monthly Transactions" (Malaysia also "Consolidated E-Invoice"); format **XLSX** [S: intercom.help/qashier article 4200216]. The on-screen list has one row per transaction with "the date, receipt number, order number, total, payment method and status"; statuses Completed, Voided, Refunded, Unpaid; "(Voided)", "(Partially Refunded)" appended to the receipt number [S]. Whether "Transaction Details" has one row per item, and its headers [U].
- Full Report → CSV, totals or day-by-day; "column headings follow the language you use in QashierHQ" [S, snippet: support.qashier.com 8009744], so the adapter must accept English and Malay headers [I]. Sales by Product view exists [S, snippet], but is a per-period total, not per receipt [I].
- support.qashier.com returned 403 to the fetcher.

### AutoCount
- **OneSales POS** (cloud): API key for "POS front end synchronize" under gear → Settings → API Keys [S, snippet: wiki.autocountsoft.com]; posts to AutoCount Cloud Accounting or AutoCount Accounting via plugin; syncs Shopee/Lazada [S, snippet: autocount.freshdesk.com]. No public sales API [U].
- **AutoCount Accounting**: AOTG API, "Web API methods call to create, update, delete and get data of AutoCount Accounting", through an AOTG Client installed beside the accounting server [S, snippet: wiki.autocountsoft.com/wiki/Introduction_to_AOTG_API]. If POS sales are posted there as Cash Sales, that is a read route, but daily totals may be consolidated [I].
- **Classic AutoCount POS** (SQL Server, on-prem): table names not published [U]. Reports: right-click a column header → "Export to Excel", only in Detail Listing Report [S, snippet]. wiki.autocountsoft.com returned 403 to the fetcher.

### SQL POS / SQL Account (eStream)
- SQL POS: Windows + Firebird + SQL Accounting, on-prem; "Export Cash Sales" on by default; posting by Transaction Date (default), Open Counter or Close Counter date [S: wiki.sql.com.my/wiki/Pos]. Sales report export, API: not described [U].
- SQL Account REST API: base `https://api.sql.my`, AWS SigV4, service `execute-api`, region `ap-southeast-1`, keys from support@sql.com.my, needs SQL Accounting 5.2025.1038.875+, setup fee applies; endpoints seen `/salesinvoice`, `/purchaseinvoice`, `/customer`, `/stockitem`, `/journalentry`, `/stockadjustment`, `/stocktransfer`, `/customerpayment`, `/agent`; list with `?offset=N`; fields `dockey`, `docno`, `code`, `docdate`, `postdate`, `lastmodified`, `docamt` [S: sql.com.my/api, wiki.sql.com.my/wiki/Restful_API]. **A Cash Sales endpoint was not in the parts read [U]**.
- `SL_CS` is the Cash Sales business object [S, snippet: wiki.sql.com.my/wiki/SQL_Accounting_Linking]; the guide groups simplified invoices into one Doc No (e.g. "POS-00001") [S, snippet], so per-receipt detail may be lost in the accounting copy [I]. Detail table `SL_CSDTL` and its columns [U]. Reading Firebird directly means software on the shop's PC [I].

## 4. What this means for the adapters [I]

1. **Loyverse first.** Make a free account, create receipts and a refund and a cancel through the API, save the JSON as fixtures. Poll `updated_at_min`, upsert by `receipt_number`; `REFUND` rows → negative quantity linked by `refund_for`; `cancelled_at` set → void the whole receipt.
2. **One generic "receipt JSON → rows" core** with per-brand field maps; Loyverse, EasyStore and Shopify fit it now.
3. **StoreHub API adapter** can be drafted from the typed client, but must be checked against one real response before use (date params, `transactionTime` format, pagination).
4. **CSV/XLSX adapters** (StoreHub, Qashier, Loyverse "Receipts by item", AutoCount) need one real export each: header names are not published. Use header matching that tolerates English and Malay.
5. **AutoCount / SQL**: ask first whether the shop uses them; the accounting copy may hold daily totals only.

## Could not verify

- Loyverse: the official reference (sign-in wall); webhook signature; rate limit; refund quantity sign; API history limit on the free plan; write field for stock (`stock_after` vs `in_stock`).
- Shopify: webhook topic names; max page size; rate-limit numbers; POS on a dev store.
- EasyStore: `refunds[]` shape; POS `source_name`; decimal quantities; which date format the list filter accepts.
- StoreHub: everything API-side is from an unofficial client; transaction date parameter names, pagination, time format; whether the Offline Transactions CSV has item lines; its full header.
- Qashier: all export column headers (support.qashier.com 403).
- Xilnex: a sales read endpoint; Event Hub delivery.
- AutoCount: OneSales API docs; POS database tables (wiki 403).
- SQL: Cash Sales API endpoint; `SL_CSDTL` columns; SQL POS export format.
- Malaysian market share for any brand; OrderEase, Qubeapps, BizCount, Bukku; iSeller export; MyInvois e-POS export.

## Sources read

Vendor (today): help.loyverse.com/help/loyverse-api; help.loyverse.com/help/exporting-data-from-loyverse-account; help.loyverse.com/help/receipts-section-reports-back; developer.loyverse.com/docs/ (sign-in only); shopify.dev: admin-graphql/latest/queries/orders, objects/Order, objects/LineItem, objects/Refund, objects/RefundLineItem, apps/build/webhooks/subscribe/https, apps/build/dev-dashboard/development-stores, api/usage/limits; developers.easystore.co/docs/api, /popular-apis, /webhooks, /getting-started, /getting-started/scopes; EasyStore API 3.0 Postman collection JSON (documenter.gw.postman.com/api/collections/4311545/2sBYPv2sYt); care.storehub.com articles 15898099, 5726814 (13457844 returned 404); intercom.help/qashier article 4200216; support.xilnex.com Xilnex API Guide for 3rd party (15-5-2026); developers.xilnex.com (empty); sql.com.my/api; wiki.sql.com.my/wiki/Restful_API; wiki.sql.com.my/wiki/Pos; squareup.com/help/gb/article/4956.
Vendor, search excerpt only: storehub.com/my; support.qashier.com 7894422, 8009744 (both 403 when fetched); help.loyverse.com/help/how-cancel-receipts; wiki.autocountsoft.com (AOTG, OneSales API key, Export to Excel; Integration_Methods 403); autocount.freshdesk.com OneSales; wiki.sql.com.my/wiki/SQL_Accounting_Linking; shopify.dev legacy admin-custom-apps; blog.easystore.co June 2025 update.
Third party: withone.ai Loyverse "List Receipts" and "Create or Update a Webhook" pages; apis.io Loyverse Receipts API + OpenAPI YAML; loyverse.readthedocs.io (matteobe/loyverse); github.com/PipedreamHQ/pipedream components/loyverse (app, sources, test-event); mindcloud.co Loyverse refund action (excerpt); github.com/pyyupsk/storehub (src, docs) and pyyupsk.github.io/storehub; sitegiant.my 10 best retail POS 2026; hitpayapp.com POS comparison (Malaysia) and small-business guide; blog.easystore.co top POS Malaysia; says.com MyInvois e-POS; Utusan/Kosmo Qashier release (excerpt); FinTech Global, 6sense, TechCrunch StoreHub (excerpts); community.shopify.dev threads (excerpts); Airwallex/HitPay Shopify Malaysia (excerpts).
