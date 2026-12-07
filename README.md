# Stockvia

Stockvia is a stock, purchasing and online-order system for a shop that sells baking ingredients. It forecasts what to buy, tracks every batch to its use-by date, lets an AI agent ask Suppliers for prices on Telegram, checks deliveries from photos, collects online orders, and puts an AI assistant beside every screen. The Owner stays in charge: nothing is ordered, sent or paid without their tap.

Our entry for the [ILMUcode: Jom Bina Hackathon](https://hackathon.ilmu.ai/competitions/2), team Chill chill. Live at <https://stockvia-app.vercel.app>.

## Problem

A shop that sells baking ingredients loses money and time in five places:

1. **Buying by feel.** Too much stock ties up cash; too little loses sales.
2. **Goods expire** on the shelf and become a straight loss.
3. **Asking Suppliers for prices, comparing them, ordering and arranging transport** takes a large part of every day.
4. **Counting deliveries, checking them against the order and keeping the books** is repetitive work where mistakes and omissions creep in.
5. **Online orders arrive on several channels** and are easy to forget.

## Solution

| # | What Stockvia does | Problem it answers | Technique |
|---|---|---|---|
| 1 | **Demand forecast.** Works out how much of each item to buy for tomorrow and for next month. | 1 | Time-series forecasting on POS receipts |
| 2 | **Shelf-life tracking.** Records each batch's use-by date at receiving and flags batches close to it, with a suggestion to clear them, sell them in a set or donate them. | 2 | A stock ledger kept per batch, first-expired-first-out |
| 3 | **The AI asks for quotes.** Asks Suppliers for prices and counters on Telegram, never above the Owner's price limit. Nothing is ordered until the Owner taps Yes. | 3 | A language model reads replies; rules in code decide |
| 4 | **Receiving by photo.** Staff photograph the delivery; the goods and labels are checked. Accepted goods enter stock and the amount owed is worked out; goods with a problem become a return claim. | 4 | Computer vision with a person confirming each line |
| 5 | **Online orders in one place.** Customers order in the shop's own online store; the Owner sees today's orders on opening the system. | 5 | A customer web app on the same database |
| 6 | **The ILMU AI assistant.** The Owner asks or instructs in one sentence ("how many days will the butter last?", "order 10 packs of milk powder from Alat"). It answers from the shop's own data, or prepares the purchase and waits for the Owner. | 3, 4 | A language-model agent grounded in live shop data |
| 7 | **Items bought together.** Finds the items customers often buy together, for sets and promotions. | 1 | Association-rule mining on receipts |

<details>
<summary>中文</summary>

**Problem statement**

1. 进货靠经验：货压太多占资金，货不够又丢生意。
2. 商品过期，直接变成损失。
3. 向供应商问价、比价、下单、安排运输，每天花掉大量时间。
4. 收货点数、对单、记账这些重复工作，容易出错和遗漏。
5. 网上订单分散在各个渠道，容易被忘记。

**Solution**

1. 需求预测：从销售记录里学习每件商品在不同星期、节日的销量规律，算出该进多少货，减少积压和缺货。
2. 保质期追踪：收货时登记每批货的到期日；快到期的货提前提醒，建议清货、搭配成套装或捐出。
3. AI 代为询价：AI 在 Telegram 上向供应商询价、还价，全程不超过店主设的价格上限；店主点 Yes 才下单。
4. 拍照收货：员工给到货拍照，computer vision 核对货物和标签；收下的货自动入库并算出应付金额，有问题的货生成退货申请。
5. 网店订单集中：顾客在店铺自己的网店下单，店主一打开系统就看到今天要处理的订单。
6. ILMU AI 助手：店主用一句话提问或交代工作，例如「牛油还够卖几天」「跟 Alat 订 10 包奶粉」。AI 用店里的真实数据回答，或把采购单准备好，等店主确认。
7. 商品关联分析：从小票里找出常被一起买的商品，用来做套装和促销。

</details>

## Techniques

One rule runs through all of them: **the model reads and writes words; code computes every number and makes every decision; a person confirms anything that leaves the shop.**

### Demand forecasting

- **Daily restock** ([`forecast`](app/src/packages/forecast/)). The base is the median of the last 4 to 8 sales on the same weekday. It is raised when those days sold out early (a sell-out hides demand), scaled by a capped recent-trend factor, and uses a Croston/SBA rate for items that sell on fewer than 1 day in 4. Days with no POS import are left out, so a missing upload does not lower the plan. Every number comes with its reason in words.
- **Monthly buy plan** ([`monthly-forecast`](app/src/packages/monthly-forecast/), method in [`result/demand-forecast/`](result/demand-forecast/README.md)). Seven candidate forecasts (last month, 3/6/12-month means, the same month last year, a festival uplift and others) are combined with non-negative weights fitted by linear programming to minimise total absolute error (WAPE). It gives a median (P50) forecast; safety stock for a 95% service level and rounding to the Supplier's case are added on top. A gradient-boosting model (42 features, Poisson loss) was trained as a benchmark and received weight 0 in validation. Checked by rolling-origin backtests and on two held-out generated shops.
- **Festivals** ([`festival-tracker`](app/src/packages/festival-tracker/)). Dates come from the public-holiday list; the ILMU model picks which festivals matter to a baking shop and writes the card's words; code checks every date.

### Association-rule mining

[`insights`](app/src/packages/insights/) counts item pairs across receipts and keeps those above a minimum **support** and **lift**, with **confidence** in both directions. The Owner can publish a pair as a set with a discount inside their own limit ([`web-sets`](app/src/packages/web-sets/)); a batch near its date can be cleared in a set with its usual partner ([`waste`](app/src/packages/waste/)).

### Computer vision at receiving

[`vision`](app/src/packages/vision/) sends each photo to the ILMU vision model for one of three readings: a Supplier **invoice** (lines pre-fill), the **condition** of the goods, and an **expiry label**. A reading is either validated against a schema or refused; a refusal means "a person must look". Staff can take several photos of one delivery and see what each showed. A person confirms every line, and closing the delivery is the only moment stock changes ([`receiving`](app/src/packages/receiving/)).

### The purchasing agent

- **Reading replies** ([`quote-reader`](app/src/packages/quote-reader/)). The model copies each price together with the words it was read from; a value whose words are not in the Supplier's message is dropped, so a price cannot be invented. The message is treated as untrusted data.
- **Negotiating** ([`negotiation-loop`](app/src/packages/negotiation-loop/)). Code decides per item: counter once, propose the price for the Owner's Yes, or hold it with a reason, always inside the Owner's limit. A stop switch pauses every automatic message.
- **Earned trust** ([`trust-ladder`](app/src/packages/trust-ladder/)). After five readings in a row that the Owner accepted unchanged, the Owner may let Stockvia order from that Supplier by itself, within an amount cap. One wrong reading resets the count.
- **From Yes to paid** ([`fulfilment`](app/src/packages/fulfilment/)). Transport, the delivery check and the amount owed follow the order.

### The ILMU assistant

[`assistant`](app/src/packages/screens/assistant.ts) sends each message to ILMU with the shop's facts as they are at that moment: stock, units sold per day, the buy list by Supplier, drafts, orders on the way, orders received and unpaid, and open customer orders.

- A **question** is answered in words with the real numbers; no page is opened.
- A **job** runs as a recipe: a fixed sequence of the real buttons, clicked by a visible cursor, with a progress card. It stops wherever only the Owner may act (a secret key, a price limit, sending to Suppliers, Yes).
- A **dictated purchase** ("order 10 of X from Y, today") becomes a draft the Owner reviews and sends.
- After a run, ILMU writes the closing message from what really ran and says whether the request is met; the card shows "Not finished yet" when it is not.
- An answer in the wrong shape or the wrong language is sent back once with the reason. Payments, refunds and free-form messages are refused.

### Stock and data integrity

- **Stock is a ledger** ([`stock`](app/src/packages/stock/)): on-hand stock is the sum of movements, per batch and use-by date, so there is no stored "current stock" to drift.
- **Roles are enforced by the database.** Owner, Staff, the customer web page and the payment hook each use their own Postgres role; Staff cannot read prices, costs or Supplier data, whatever the application code does.
- **POS sync** ([`pos-sync`](app/src/packages/pos-sync/)) pulls receipts from Loyverse with an overlap window, so nothing is missed or counted twice; a file upload goes through the same import.

## System architecture

```mermaid
flowchart TB
  subgraph People
    Owner["Owner<br/>web, desktop and phone"]
    Staff["Staff<br/>phone"]
    Customer["Customer<br/>online shop"]
    Supplier["Supplier<br/>Telegram chat"]
  end

  subgraph App["Next.js app on Vercel"]
    UI["Pages and server actions<br/>Owner, Staff, Shop"]
    Hooks["Webhooks and nightly jobs"]
    Agent["ILMU assistant<br/>facts, recipes, cursor"]
  end

  subgraph Packages["Domain packages (deep modules)"]
    Plan["forecast, monthly-forecast,<br/>insights, festival-tracker"]
    Buy["purchasing, negotiation-loop,<br/>quote-reader, trust-ladder,<br/>manual-purchase"]
    Receive["receiving, vision, returns,<br/>fulfilment, stock, waste"]
    Sell["customer-shop, web-sets,<br/>sales, pos-sync"]
    Ports["connections<br/>(ports with stand-ins)"]
  end

  DB[("Postgres on Supabase<br/>one role per actor<br/>PGlite locally")]

  subgraph External["External services"]
    ILMU["ILMU API<br/>text and vision models"]
    TG["Telegram Bot API"]
    POS["Loyverse POS"]
    Others["Lalamove, Billplz, HitPay"]
  end

  Owner --> UI
  Staff --> UI
  Customer --> UI
  Supplier <--> TG
  UI --> Agent
  UI --> Packages
  Hooks --> Packages
  Agent --> Packages
  Packages --> DB
  Agent --> ILMU
  Receive --> ILMU
  Buy --> ILMU
  Ports --> TG
  Ports --> POS
  Ports --> Others
  TG --> Hooks
```

- **Web app.** Next.js (App Router, React server components and server actions) in TypeScript. English, Chinese and Malay.
- **Domain packages.** Each folder under [`app/src/packages/`](app/src/packages/) is one module with a small entry point and private internals; a dependency check fails the build when code reaches into another package's internals.
- **Database.** Postgres on Supabase in production, PGlite (Postgres in-process) for local runs and tests, with the same SQL migrations.
- **Ports.** Telegram, the POS, transport and payment sit behind ports. Each has a real adapter used when its keys are set and an honest stand-in otherwise, so the system runs end to end without every account.
- **Tests.** About 2,000 automated tests run with `npm run check`, with typechecking and the package-boundary check.

## Technology

What is used, and where.

| Area | Technology | Used for |
|---|---|---|
| Language | **TypeScript** 5 on **Node.js** 22 | The whole application: web pages, server actions, domain packages, scripts |
| Web framework | **Next.js** 16 (App Router) with **React** 19 | Owner, Staff and customer screens; server components and server actions; webhooks and scheduled job routes |
| Styling | Plain **CSS** with design tokens ([`tokens.css`](app/src/app/tokens.css)) | One palette for every screen; a test fails on a colour written outside the tokens file |
| Validation | **Zod** 4 | The shape of every answer from the ILMU model and of form input |
| Database | **PostgreSQL** on **Supabase** (production); **PGlite** (Postgres in-process) locally and in tests | All shop data; 54 SQL migrations; one database role per actor; functions for stock movements and orders |
| Database driver | **node-postgres** (`pg`) through Supabase's connection pooler | Queries from serverless functions |
| AI models | **ILMU API**: `ilmu-v3.1` (assistant), `ilmu-mini-v3.3` (reading photos and Supplier replies) | The assistant, computer vision at receiving, reading quotes, festival cards. Answers are requested as JSON and checked before use |
| Messaging | **Telegram Bot API** (webhook) | Quote requests, counter-offers and orders to Suppliers; their replies |
| POS | **Loyverse API** and CSV upload | Sales receipts |
| Other services | **Lalamove** (transport), **Billplz** (payouts), **HitPay** (online payment) | Each behind a port with a stand-in used when its keys are not set |
| Notifications | **Web Push** (VAPID) | Alerts on the Owner's phone |
| Sign-in | Passwords and PINs hashed with **scrypt**; signed session cookies | Owner and Staff accounts, enrolled Staff phones |
| QR codes | **uqr** | The counter QR that opens the customer shop |
| Hosting | **Vercel** (serverless functions and cron jobs) | The web app; nightly planning, morning summary, hourly POS check, festival tracking |
| Data science | **Python** with **pandas**, **NumPy**, **SciPy** (`linprog`), **scikit-learn** (`HistGradientBoostingRegressor`), **matplotlib** | The monthly demand-forecast study in [`result/demand-forecast/`](result/demand-forecast/): fitting the weights, backtests, charts. Its forecast is saved into the app's database |
| Tests | **Vitest** (unit and integration, about 2,000 tests), **Playwright** (browser), **pytest** (the forecast study) | `npm run check` runs typechecking, the boundary check and the tests |
| Architecture check | **dependency-cruiser** | Fails the build when code imports another package's internals |
| Diagrams | **Mermaid** | The diagrams in this file |

Not used: Docker. The app runs on Node.js directly, on Vercel in production and with `npm run dev` locally.

## Use cases

```mermaid
flowchart LR
  Owner(["Owner"])
  Staff(["Staff"])
  Customer(["Customer"])
  Supplier(["Supplier"])
  ILMU(["ILMU AI"])

  subgraph Stockvia
    U1(["See today's numbers and alerts"])
    U2(["Review the restock plan"])
    U3(["Get quotes and say Yes to an order"])
    U4(["Create a purchase by hand"])
    U5(["Ask or instruct the assistant"])
    U6(["Track orders, pay and claim returns"])
    U7(["Clear near-date stock, publish sets"])
    U8(["Connect the POS and import data"])
    U9(["Receive a delivery by photo"])
    U10(["Count the shelf"])
    U11(["Pack and hand over online orders"])
    U12(["Browse the shop and place an order"])
    U13(["Reply to a quote request on Telegram"])
    U14(["Read photos and Supplier replies"])
    U15(["Forecast demand and suggest what to buy"])
  end

  Owner --- U1
  Owner --- U2
  Owner --- U3
  Owner --- U4
  Owner --- U5
  Owner --- U6
  Owner --- U7
  Owner --- U8
  Staff --- U9
  Staff --- U10
  Staff --- U11
  Customer --- U12
  Supplier --- U13
  U3 -. includes .-> U13
  U3 -. includes .-> U14
  U9 -. includes .-> U14
  U2 -. includes .-> U15
  U5 -. uses .-> U14
  ILMU --- U14
```

### One purchase, from need to paid

```mermaid
sequenceDiagram
  actor Owner
  participant S as Stockvia
  participant AI as ILMU model
  actor Sup as Supplier (Telegram)
  actor Staff

  S->>Owner: Buy list from the forecast
  Owner->>S: Get quotes (or "order from Alat" to the assistant)
  S->>Sup: Quote request
  Sup->>S: Reply with prices
  S->>AI: Read the reply
  AI-->>S: Prices, each with the words it came from
  S->>S: Compare with the Owner's limit, counter once if needed
  S->>Owner: Offer ready for Yes
  Owner->>S: Yes
  S->>Sup: Purchase order
  Sup-->>Staff: Goods arrive
  Staff->>S: Photos of the goods and labels
  S->>AI: Read the photos
  Staff->>S: Confirm each line
  S->>S: Stock in, amount owed, return claim for rejects
  Owner->>S: Paid
```

## Where things are

| Folder | What is in it |
|---|---|
| [`app/`](app/) | The system: the domain packages and the Next.js web app. Start with [`app/README.md`](app/README.md). |
| [`result/`](result/) | The plan and its decisions: the proposal ([English](result/proposal.md), [Chinese](result/企划书.md)), [`GLOSSARY.md`](result/GLOSSARY.md), [`grilling-log.md`](result/grilling-log.md), [`DESIGN.md`](result/DESIGN.md), the ADRs in [`docs/adr/`](result/docs/adr/), research notes, the demand-forecast study and the review reports. |
| [`pic/`](pic/) | UI designs and the screenshots kept from each review round. |
| [`data/`](data/) | The generated sample shop and the public datasets used to build and test the system. Sample data is labelled as such. |

## Running it

Inside `app/`, with Node 22 or newer:

```
npm ci
npm run dev        # the web app, on a local database
npm run check      # typecheck, package boundaries and tests
```

Setup, environment variables and the sample shop are described in [`app/README.md`](app/README.md). Third-party software the app uses is credited in [`app/README.md`](app/README.md#credits).

## Background

Stockvia grew out of RotiPilot, the team's first design for a small bakery (receiving by photo, a bake plan, purchase suggestions). The review reports in `result/reviews/` are original team records and stay in Chinese.
