# Public datasets for proving Stockvia, round 2: Kaggle and other dataset sites (2026-12-06)

Question: beyond the first round (`2026-12-05-datasets.md`), which public datasets on Kaggle, Hugging Face, UCI, Zenodo, Mendeley Data, data.gov.my/OpenDOSM, GitHub and similar sites can test Stockvia's features (POS import, demand forecast and reorder, festival uplift, basket mining, Croston/SBA, catalogue and pack sizes, Supplier price moves, quote reading, delivery options)? And may a hackathon entry that a real baking-supplies shop will keep using rely on them?

Method: dataset pages, licence fields and documentation read with WebSearch/WebFetch on 2026-12-06. Kaggle pages need JavaScript, so Kaggle was read through its **public API metadata endpoints without login** (`/api/v1/datasets/list?search=…` and `/api/v1/datasets/view/<owner>/<slug>`). Kaggle **competition** rules pages could not be read (JavaScript; the competitions API answers 401). Mendeley Data was read through its public API (`/public-api/datasets/<id>`). Zenodo through `/api/records/<id>`. No dataset file was downloaded (one 3 KB README was read as documentation), no account created, no third-party code run. `[S]` = seen on a source page today; `[I]` = inference or prior knowledge, not checked today.

Not repeated here (see round 1): UCI Online Retail II ✅, PriceCatcher and CPI ✅, dunnhumby ❌, Instacart ❌, French bakery ❌, Bread Basket ⚠️, RecipeNLG ❌, Food.com ❌, Square-format synthetic POS (Mendeley) ✅ as a reference, the gazetted holiday table, the generator plan.

Ratings: ✅ usable (licence allows commercial use and redistribution, attribution at most); ⚠️ usable with conditions (stated in the row); ❌ not usable for a product a real shop will run.

A licence label that a **re-uploader** puts on Kaggle or Hugging Face does not override the original owner's terms. Every "CC0" or "MIT" on a mirror of competition data or scraped web data is treated that way below.

## Recommended shortlist

| Group | Dataset | What it tests in Stockvia | Licence verdict | Link |
|---|---|---|---|---|
| 1 Receipt lines | **IRPD: Indonesian Retail Pharmacy Sales and Stock Transactions 2023–2025** (Binus University) | Importer on a real Southeast Asian POS export; 3 years with **Eid al-Fitr closure days**; the stock ledger (sales, purchases from anonymised Suppliers, transfers, stocktakes, returns); slow movers | ✅ CC BY 4.0 `[S]` | https://data.mendeley.com/datasets/w6zjtdjk9m |
| 1 Receipt lines | UCI Online Retail II (round 1) | Basket mining and importer at 1M lines | ✅ CC BY 4.0 | https://archive.ics.uci.edu/dataset/502/online+retail+ii |
| 2 Sales with holidays | **Daily sales of two supermarkets in western Paraná, Brazil, 2019–2024** | Forecast and **holiday uplift** on 6 years × ~2,000 product series, with daily **price, cost and promotion** flags | ✅ CC BY 4.0 `[S]` | https://data.mendeley.com/datasets/48xv8626yv |
| 2 Sales with holidays | **FreshRetailNet-50K** (Dingdong, China) | **Censored demand**: hourly stock status lets us test "stock-out day ≠ zero demand"; holiday, promotion, weather flags | ✅ CC BY 4.0 `[S]` | https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K |
| 3 Intermittent | **Synthetic Spare-Parts Demand Benchmark v1** (Zenodo) | Croston/SBA vs naive on 5,000 monthly series that pass Syntetos–Boylan class audits; includes an order log, unit prices and the generator | ✅ CC BY 4.0 `[S]` | https://zenodo.org/records/20405841 |
| 3 Intermittent | Car Parts (Monash repository copy) | The classic 2,674-series intermittent benchmark, so our Croston/SBA numbers can be compared with published results | ⚠️ CC BY 4.0 on Zenodo, but the original R package is GPL-3 and the repository site says "research purpose" `[S]` | https://zenodo.org/records/4656022 |
| 4 Catalogue | **USDA FoodData Central** (Branded Foods + portion weights) | Pack sizes and household measures (cup → grams) for converting recipe quantities to retail packs | ✅ CC0 `[S]` | https://fdc.nal.usda.gov/download-datasets |
| 4 Catalogue | Open Food Facts (round 1) | Real Malaysian product names and pack sizes as naming reference | ⚠️ ODbL: attribution; share-alike if a derived database is published | https://world.openfoodfacts.org/data |
| 5 Prices | **World Bank Pink Sheet** (monthly commodity prices) | Cost shocks behind Supplier quotes: cocoa, sugar, wheat, palm oil | ⚠️ page links CC BY terms; exact licence line not seen `[S partial]` | https://www.worldbank.org/en/research/commodity-markets |
| 5 Prices | **DOSM PPI by SITC section** (data.gov.my) | Malaysian producer-price trend for "Food & live animals" to sanity-check Supplier price rises | ✅ CC BY 4.0 `[S]` | https://data.gov.my/data-catalogue/ppi_sitc |
| 6 Holidays | **vacanza/holidays** Malaysia module | Cross-check of the festival calendar: national + 16 state subdivisions, Islamic/Deepavali lookup tables confirmed to 2027 | ✅ MIT `[S]` | https://github.com/vacanza/holidays/blob/dev/holidays/countries/malaysia.py |
| 7 Recipes and ontologies | **NYT ingredient-phrase-tagger snapshot** | ~180k hand-tagged "quantity / unit / name / comment" phrases: test data for parsing "250g × 40 ctn" style quantities in quotes and recipes | ✅ Apache 2.0 (repo archived 2019) `[S]` | https://github.com/nytimes/ingredient-phrase-tagger |
| 7 Recipes and ontologies | FoodOn | Ingredient ontology for mapping synonyms (butter, mentega, 黄油 via synonyms) | ✅ CC BY 4.0 `[S]` | https://github.com/FoodOntology/foodon |
| 8 Quote and receipt text | **SROIE** (ICDAR 2019) | ~1,000 **Malaysian** scanned receipts (company, date, address, total) for the document reader | ⚠️ official licence not readable today (site down); HF mirror says CC BY 4.0; use for internal evaluation only, do not ship the images | https://huggingface.co/datasets/jsdnrs/ICDAR2019-SROIE |
| 8 Quote and receipt text | **CORD v2** (Naver Clova) | 1,000 Indonesian receipts with **line items: name, count, unit price**: the closest public test for extracting item lines | ✅ CC BY 4.0 `[S]` | https://github.com/clovaai/cord |
| 9 Delivery | **MCMC postcode list** (data.gov.my) + **GeoNames MY postal codes** | Postcode → city/state validation, plus lat/lon for distance-band delivery fees | ✅ both CC BY 4.0 `[S]` | https://data.gov.my/data-catalogue/poskod ; https://download.geonames.org/export/zip/ |

Still no public Malaysian baking-supplies receipts, Supplier quote chats or courier rate tables exist; round 1's generator remains the main demo data. The datasets above test the methods on data nobody planted.

## 1. Retail transactions at receipt-line level

| Candidate | Site | Contents | Fit for Stockvia | Licence → may we use it? | Access | Mapping effort | Rating |
|---|---|---|---|---|---|---|---|
| **IRPD: Indonesian Retail Pharmacy Sales and Stock Transactions (2023–2025)** v3 | Mendeley Data, DOI 10.17632/w6zjtdjk9m.3, Binus University, published 2026-12-02 | POS export of one retail pharmacy in Central Java; 2 Jan 2023 – 31 Dec 2025; sales raw 649,656 rows × 35 columns, stock raw 804,027 rows × 15 columns; stock types normalised to 9 (Penjualan, Pembelian, Mutasi, Stokopname, Retur, …); purchases carry anonymised Supplier codes, **no purchase cost**; days without records include New Year and **Eid al-Fitr**; 85.6 MB zip `[S]` | Best real Southeast Asian retail data found: 3 years so Lebaran appears 3 times; tests import, closed days vs zero days, stock ledger reconciliation (sales vs stock movements), Supplier purchase cadence, slow-moving items. "Transaction-level" but receipt grouping not confirmed `[S]`. Pharmacy, not baking | **CC BY 4.0** `[S]`. Yes, with attribution | Direct download, no account `[I: Mendeley public files]` | 2–4 h: columns map for sales; separate stock-ledger mapping |
| Anonymous Transactional Dataset (Indonesian F&B MSME, several outlets) v2 | Mendeley Data, DOI 10.17632/kcgf45y24m.2 | Real POS sales Jan–Sep 2025; Transactions.csv 5.4 MB (11 fields after cleaning), Products.csv (id, name, variant, category, price, description) `[S]` | Real Southeast Asian POS export with product variants: good importer and basket test. Only 9 months (< 14), so no yearly festival repeat | **CC BY 4.0** `[S]`. Yes | Direct download | 1–2 h |
| UCI Online Retail (first version) | UCI, DOI 10.24432/C5BW33 | 541,909 lines, 01/12/2010–09/12/2011, same 8 columns as Online Retail II `[S]` | A subset of Online Retail II; only useful if a smaller file is wanted | **CC BY 4.0** `[S]`. Yes | Direct download | 1 h (same map as II) |
| Ta Feng Grocery | Kaggle re-upload `chiranjivdas09/ta-feng-grocery-dataset` | Chinese (Taiwan) grocery transactions Nov 2000 – Feb 2001; 63.6 MB `[S]` | Real Asian grocery baskets with dates, but 4 months only | Uploader says CC0 `[S]`; original source not stated on the page `[S]`. Use for basket statistics only, do not ship | Kaggle account to download `[I]` | 1 h | ⚠️ |
| Groceries dataset | Kaggle `heeraldedhia/groceries-dataset` | 38,765 purchase rows `[S]`; member, date, item, about 2014–2015 `[I]` | Classic Apriori teaching set; no prices, origin unclear | Uploader says GPL 2 `[S]`; origin not stated. Teaching only | Kaggle account | 1 h | ⚠️ |
| Super market Grocery Sales Malaysia | Kaggle `otnworld/…` | Described as **fictional** grocery-app orders, 927 KB `[S]` | Fictional, not documented | Licence "Unknown" `[S]` | — | — | ❌ |
| Bakery Sales in Malaysia | Kaggle `aimicona/bakery-sales-in-malaysia` | 12 KB, **no description, no file list** `[S]` | Unknown content | Licence "Unknown" `[S]` | — | — | ❌ |
| Shopee Sales Data Apr–May 2023 | Kaggle `yoongsin/shopee-sample-data` | Daily crawl of Shopee listings (category, price, sales), interview exercise `[S]` | Listing-level, not receipts; 2 months | "Other": only "EDA exercise material" `[S]`; crawled from Shopee | — | — | ❌ |
| Supermarket (simulated chain) | Kaggle `datascikhan/supermarket` | 120,000 line rows, Jan 2023 – Dec 2024, 250+ columns, generated with seed 42 `[S]` | Synthetic; only a design reference for our generator | **CC0** `[S]` | Kaggle account | not mapped | ✅ (reference only) |
| 300k French Grocery Market Transactions | Kaggle `youcefelomari/…` | 300,000 **synthetic** baskets of 2–8 items, no dates stated `[S]` | No dates: cannot test windows | CC BY-SA 4.0 `[S]` | — | — | ⚠️ (adds nothing) |

Kaggle searches "malaysia sales", "bakery transactions", "lazada", "shopee malaysia" and Mendeley searches found **no real Malaysian receipt-level retail data** with a usable licence `[S: search results]`.

## 2. Retail sales time series with holidays

| Candidate | Site | Contents | Fit | Licence | Access | Effort | Rating |
|---|---|---|---|---|---|---|---|
| **Daily sales of products in two medium-sized supermarkets, western Paraná (2019–2024)** | Mendeley Data, DOI 10.17632/48xv8626yv.1, 2025-04-17 | One CSV per product (top 1,000 per market, 2 markets), named `<barcode>_<category>.csv`; columns Date, Quantity (0 on no-sale days), UnitValue (median price), OnPromotion, **ProductCost**, **Holiday** (Brazilian national/local); 01 Jan 2019 (or first sale) – 31 Dec 2024; 13 categories (basic grocery, dairy, sweets & snacks, …); 16 MB zip `[S: README]` | The best licence-clean forecast set found: 6 years daily, holiday flag, price **and cost** (margin checks), promotions. Tests holiday-uplift estimation and reorder on many SKUs. Not Malaysian festivals: Brazil's holidays | **CC BY 4.0** `[S]`. Yes | Direct download | 2–3 h (daily per-product files → `sold_at` daily totals; holiday flag as a calendar input) | ✅ |
| **FreshRetailNet-50K** | Hugging Face `Dingdong-Inc/FreshRetailNet-50K`; paper arXiv 2505.16319 | 50,000 store × product series, 898 stores, 18 cities, 863 perishable SKUs; **hourly sales and hourly stock status**; discount, holiday_flag, activity_flag, weather; 2024-03-28 – 2024-06-25 (90 days); ~4.85M rows `[S]` | Unique: stock-out annotations, so "a stock-out day is missing demand, not zero" (ticket 08) can be tested on real data. Too short for yearly festival repeats | **CC BY 4.0** `[S]` | Direct download (Parquet) | 2–3 h | ✅ |
| Hierarchical Sales Data (Italian grocery, pasta) | UCI 611, DOI 10.17632/njdkntcpc9.1 | 118 daily SKU series, 4 pasta brands, 01/01/2014–31/12/2018, quantity + promo flag per SKU `[S]` | 5 years daily, promo; no holiday flag (Italian holidays can be joined) | **CC BY 4.0** `[S]` | Direct download | 1–2 h | ✅ |
| Sales Transactions Weekly | UCI 396, DOI 10.24432/C5XS4Q | ~800 products × 52 weeks `[S]` | One year only: cannot validate a yearly festival | **CC BY 4.0** `[S]` | Direct download | 1 h | ✅ (weak fit) |
| "sales dataset" | Mendeley, DOI 10.17632/sv3vg8g755.1 | Product ID, Product Code, Date, Order Demand, Promo, State Holiday, School Holiday; period, region and real-vs-synthetic **not stated** `[S]` | Columns look like a merge of Kaggle sets `[I]`; provenance unclear | CC BY 4.0 as labelled `[S]` | Direct download | — | ⚠️ (provenance) |
| M5 (Walmart) | Kaggle competition; mirrors on Kaggle (MIT/Apache labels by uploaders) | 42,840 hierarchical daily series, CA/TX/WI, prices, events (Super Bowl, Easter, …) `[S]` | The standard intermittent + event benchmark | Competition rules not readable today. AutoGluon's `fev_datasets` card, which redistributes it, says "Unless otherwise specified, the datasets are provided only for research purposes" `[S, secondary]`. Uploader MIT labels do not override. **Not for a shipped product**; at most a private method check | Kaggle account + rules acceptance `[I]` | — | ⚠️/❌ |
| Corporación Favorita "Store Sales – Time Series Forecasting" (Ecuador) | Kaggle competition | Store × family daily sales, oil price, **holidays_events** file `[I]` | Best holiday-rich grocery set | Same as M5 (research only per `fev_datasets` `[S, secondary]`) | Kaggle account | — | ⚠️/❌ |
| Rossmann, Walmart Recruiting, Rohlik Sales/Orders, Store Item Demand | Kaggle competitions | Store-day sales with holiday flags; Store Item Demand is synthetic `[I]` | Same | Same (research only per `fev_datasets` `[S, secondary]`) | Kaggle account | — | ⚠️/❌ |
| Dominick's (Monash copy) | Zenodo 4654802 | 115,704 weekly series `[S]` | US grocery, weekly | Monash copy is on Zenodo; original Kilts Center data is for academic use `[I]` | Direct download | — | ⚠️ |

No Malaysian or other Southeast Asian store × item × day series with a clean licence was found; IRPD (group 1) is the nearest, and Lebaran closures are visible in it.

## 3. Intermittent / slow-moving demand (Croston, SBA)

| Candidate | Site | Contents | Fit | Licence | Access | Effort | Rating |
|---|---|---|---|---|---|---|---|
| **Synthetic Spare-Parts Demand Benchmark v1** | Zenodo 20405841, 2026-06-02 | 5,000 monthly series × 60 periods; each passed a fidelity audit against a confidential real panel (Syntetos–Boylan class, zero share, ADI, CV², zero-run lengths); multi-item order log, unit prices, generator and reproduction guide; 1.8 MB `[S]` | Directly tests Croston/SBA/TSB and the "which method per class" rule; the order log also gives a multi-item test | **CC BY 4.0** `[S]` | Direct download | 1–2 h | ✅ |
| Car Parts | Zenodo 4656022 / 4656021 (Monash Forecasting Repository) | 2,674 monthly intermittent series, Jan 1998 – Mar 2002, 40 KB zip `[S]` | The textbook intermittent set, so results can be compared with the literature | Zenodo record says **CC BY 4.0** `[S]`; but data were extracted from the R package `expsmooth` (**GPL-3**) `[S]` and forecastingdata.org says datasets are "intended to use only for research purpose" `[S]`. Use for internal benchmarking; do not ship the file | Direct download | 1 h | ⚠️ |
| RAF spare parts (5,000 series, 1996–2002) | R package `fable.intermittent` (LGPL ≥ 3) | 5,000 monthly series, ~90% zeros `[S: papers]` | Very intermittent benchmark | Package LGPL `[S]`; original data owner's terms not found | CRAN | 1 h (R export) | ⚠️ |
| M5 bottom-level items | see group 2 | Mostly intermittent daily item series `[S]` | Good but licence | Research only `[S, secondary]` | — | — | ⚠️/❌ |
| IRPD slow movers | see group 1 | Pharmacy SKUs over 3 years | Real slow movers in Southeast Asia `[I]` | CC BY 4.0 | — | inside group 1 mapping | ✅ |

## 4. Product catalogues (categories, pack sizes, prices)

| Candidate | Site | Contents | Fit | Licence | Access | Effort | Rating |
|---|---|---|---|---|---|---|---|
| **USDA FoodData Central** (Branded Foods, Foundation, SR Legacy) | fdc.nal.usda.gov | Branded Foods and Foundation Foods updated Apr/Oct (latest Oct 2026); SR Legacy final (2018); JSON/CSV `[S]`. Branded rows carry package/serving sizes and SR Legacy carries household portion weights `[I: field PDF not read]` | Converting recipe measures (cup, tbsp) to grams and packs for festival kits; plausible pack sizes for flour, butter, sugar, chocolate. US products, not Malaysian brands | **CC0 1.0**, "no permission is needed", citation requested `[S]` | Direct download | 2–3 h (filter baking ingredients) | ✅ |
| Open Food Facts | world.openfoodfacts.org (round 1) | See round 1. Today the search API returned **HTTP 503**, so Malaysian baking coverage is still unchecked `[S]` | Malaysian product names and quantities | ODbL / DbCL `[S, round 1]` | Exports | 2 h | ⚠️ |
| Open Products Facts | world.openproductsfacts.org | Non-food sister database; same ODbL/DbCL/CC BY-SA terms and export formats `[S]` | Could hold bakeware/tools, coverage not checked | ODbL `[S]` | Exports | — | ⚠️ (coverage unknown) |
| Indonesian Wholesale Grocery E-Commerce (Lotte Grosir Online snapshot) | Mendeley, Telkom University, 2026-09 | Product catalogue and details, categories, retail prices, store availability; 10.4 MB `[S]` | Real Southeast Asian wholesale catalogue structure | **CC BY-NC 4.0** `[S]`: non-commercial | Direct download | — | ❌ |
| BigBasket product lists (several uploads) | Kaggle | Indian grocery catalogue scraped from BigBasket; uploaders label CC0, MIT, Apache or CC BY-NC-SA `[S]` | Category/pack-size structure | Scraped from a commercial site; uploader labels do not grant the site's rights `[I]` | — | — | ❌ |
| Lazada / Shopee listing datasets | Kaggle (`rebrowser/shopee-dataset`, `octoparsedataservice/…`, Lazada uploads) | Scraped listings; Shopee sets labelled **CC BY-NC 4.0**, many Lazada sets "Unknown" `[S]` | Malaysian marketplace prices would be ideal | NC or unknown, and scraped against marketplace terms `[I]` | — | — | ❌ |
| Amazon Reviews 2023 (McAuley Lab) metadata | Hugging Face | Home & Kitchen 3.7M items, Grocery 603K items; title, price, categories, details incl. package dimensions; to Sep 2023 `[S]` | Rich bakeware attributes (tin sizes) | No licence stated on the card `[S]`; crawled from Amazon `[I]` | — | — | ❌ |
| PriceCatcher `lookup_item` | data.gov.my | Official Malay item names and units `[S, round 1]`; **still not verified** whether flour, butter, sugar are listed (the lookup is not in the data.gov.my API; file not downloaded by rule) `[S]` | Naming reference | CC BY 4.0 | Direct file | 0.5 h | ✅ |

## 5. Malaysian prices and commodity prices

| Candidate | Site | Contents | Fit | Licence | Access | Effort | Rating |
|---|---|---|---|---|---|---|---|
| **World Bank Pink Sheet** (CMO historical data, monthly) | worldbank.org/commodities | Monthly prices; latest file "December 2026" `CMO-Historical-Data-Monthly.xlsx` `[S]`; cocoa and sugar in $/kg seen in the PDFs `[S]`; wheat and palm oil expected `[I]` | Explains a Supplier's rise (cocoa 2024 spike → chocolate quote) and gives the negotiation agent a fact to cite | The page links "Data Access and Licensing" at `datacatalog.worldbank.org/public-licenses#cc-by` and the World Bank dataset terms `[S]`; a CC BY 4.0 line specific to the Pink Sheet was not seen | Direct XLSX | 1 h | ⚠️ (likely ✅) |
| **DOSM PPI by SITC section** `ppi_sitc` | data.gov.my | Monthly producer price index (2010 = 100), sections incl. "Food & live animals", abs/yoy/mom series, seasonally adjusted index; to Oct 2026 `[S]` | Malaysian cost trend to sanity-check Supplier price changes | **CC BY 4.0** `[S]` | `https://storage.dosm.gov.my/ppi/ppi_sitc.csv` `[S]` | 0.5 h | ✅ |
| Other DOSM series: `ppi_3d`, `trade_sitc_1d`, `tradeidx`, `trade_enduse_bec` | data.gov.my | PPI by 3-digit group; monthly trade and trade indices by SITC; retained imports by end use `[S: catalogue list]` | Import price trend for food inputs | CC BY 4.0 on data.gov.my `[I: per-dataset pages not opened]` | Direct files | 1 h | ✅ |
| FAOSTAT (consumer price indices, producer prices) | FAO | Country-level food price data incl. Malaysia `[I]` | Annual/monthly food inflation context | Since 1 July 2024 FAO statistical databases are **CC BY 4.0** unless the metadata says otherwise `[S: search of FAO terms]` | Direct download | 1 h | ✅ |
| IMF Primary Commodity Prices | imf.org | Monthly commodity prices `[S]` | Same as Pink Sheet | Redistribution allowed with conditions, but **commercial reuse needs permission** from copyright@imf.org; no LLM training `[S]` | Direct download | — | ❌ (use World Bank instead) |
| Fuel prices `fuelprice` | data.gov.my | Weekly RON95/RON97/diesel retail prices `[S: catalogue list]` | Delivery cost input | CC BY 4.0 `[I]` | Direct file | 0.5 h | ✅ |

## 6. Malaysian public holidays and festival calendars

| Candidate | Site | Contents | Fit | Licence | Access | Effort | Rating |
|---|---|---|---|---|---|---|---|
| **vacanza/holidays**, Malaysia module | GitHub | National holidays plus 16 subdivisions (states and federal territories) with state-specific days (Thaipusam, Gawai, Kaamatan, Sultan's birthdays, …); Islamic holidays and Deepavali/Vesak/Thaipusam as **lookup tables confirmed 2001–2027**; estimated dates labelled "(anggaran)"; state weekend rules (Kedah, Johor, Kelantan, Terengganu) `[S]` | Test oracle for the festival calendar and state weekends; covers 2027 | **MIT** `[S]`. Use as a cross-check; copying its date table into our fixtures needs the MIT notice `[I]` | GitHub | 1 h | ✅ |
| Public Holidays by Country and Region 2026–2028 | Kaggle `polystash/…` | 10,657 rows, 224 countries; columns country, region, year, date, name_en, name_local, types, is_national; built from Nager.Date and `date-holidays`; **Malaysia flagged "partial"** `[S]` | Only 2026–2028, partial MY | **CC BY 3.0** `[S]` (+ ATTRIBUTION.md) | Kaggle account | 1 h | ⚠️ (partial) |
| Nager.Date API | date.nager.at | Public holiday API | **Malaysia is not in its country list** `[S]` | MIT `[S, via polystash notes]` | — | — | ❌ (no MY) |
| data.gov.my / OpenDOSM | — | No holiday dataset found again today `[S: catalogue]` | — | — | — | — | — |
| Calendarific, timeanddate, holidaydb, Tallyfy | Commercial sites | Holiday lists and APIs; counts disagree (Calendarific 62 vs 69 for 2026) `[S]` | Secondary checks only | Commercial terms `[I]` | — | — | ❌ |
| COVID-19 Holidays of countries | Kaggle `vbmokin/…` | Holidays by country to 2021 `[S]` | Too old | CC BY 4.0 `[S]` | — | — | ⚠️ (outdated) |

Round 1's table (gazetted list + HKO lunar API) stays the source of truth; vacanza is the second, independent check.

## 7. Recipes with quantities, food and ingredient ontologies

| Candidate | Site | Contents | Fit | Licence | Access | Effort | Rating |
|---|---|---|---|---|---|---|---|
| **NYT ingredient-phrase-tagger** (`nyt-ingredients-snapshot-2015.csv`) | GitHub, archived 2019-03-06 | ~180k ingredient phrases tagged by people into quantity, unit, name, comment `[S]` | Test set for the quantity/unit parser shared by festival kits and the quote reader (English only) | **Apache 2.0** `[S]` | GitHub | 1–2 h | ✅ |
| **FoodOn** | GitHub `FoodOntology/foodon` | Food ontology (from LanguaL, with UBERON, ChEBI, NCBITaxon); OWL files and `foodon-synonyms.tsv` `[S]` | Synonym and category backbone for ingredient matching | **CC BY 4.0** `[S]` | GitHub | 2 h | ✅ |
| USDA FoodData Central | see group 4 | Portion weights | cup → g for recipe scaling | CC0 `[S]` | — | — | ✅ |
| Open Food Facts ingredients taxonomy | GitHub `openfoodfacts` (taxonomies/ingredients.txt, ~80,000 lines) | Multilingual ingredient hierarchy; translations via Crowdin `[S]`; Malay and Chinese coverage **not verified** | Multilingual names for butter/mentega/牛油 | **ODbL** `[S]` | GitHub | 2 h | ⚠️ (share-alike) |
| Indonesian Food Recipes | Kaggle `canggih/indonesian-food-recipes` (also HF `Sultannn/id_recipe`, MIT label) | 14,000 recipes taken **from Cookpad** on 2018-02-23; savoury dishes by main ingredient `[S]` | No kuih/cake coverage seen | Uploader says CC0 / MIT `[S]`, but content was scraped from Cookpad `[S]`; uploader cannot grant Cookpad users' rights `[I]` | — | — | ❌ |
| Recipe Dataset (over 2M), 3A2M Cooking Recipes | Kaggle | Large recipe sets `[S]` | — | **CC BY-NC-SA 4.0** `[S]` | — | — | ❌ |
| Food Recipes (recipes3k) | Kaggle `crispen5gar/recipes3k` | ~1.6 MB recipes `[S]` | Source not checked | GFDL 1.3 as labelled `[S]` | — | — | ⚠️ (unverified origin) |
| Malaysian Food Composition Database (MyFCD) | myfcd.moh.gov.my (IMR, Ministry of Health) | Nutrient composition of Malaysian foods, browsable listing `[S]` | Malaysian ingredient names | **No terms found** `[S: search]` | Web | — | ⚠️ (ask before use) |
| Malaysian food image sets (HF `ychwodhrey/malaysian-cuisine`, Roboflow nasi lemak, IEEE MF-150) | various | Images/ingredient detection, not recipes `[S]` | Not needed | various | — | — | ❌ (no fit) |

The round-1 decision stands: the 6–8 festival recipes are team-curated ingredient lists with links. The datasets above give parsing tests and synonyms, not Malaysian festive recipes.

## 8. Multilingual business text, quotes, invoices, receipts

| Candidate | Site | Contents | Fit | Licence | Access | Effort | Rating |
|---|---|---|---|---|---|---|---|
| **SROIE** (ICDAR 2019 Scanned Receipt OCR and Information Extraction) | Original rrc.cvc.uab.es (**DNS failure today**); HF `jsdnrs/ICDAR2019-SROIE` (987 rows, 626 train / 361 test); many Kaggle copies | **Malaysian** receipts (Johor Bahru, Selangor; RM; GST IDs) with words, boxes and 4 entities: company, date, address, total `[S]` | Real Malaysian business documents for the document reader (dates, RM amounts, company names). No line items, no Chinese/Malay chat | Official licence **not verified**. HF mirror says CC BY 4.0; Kaggle copies say CC0, MIT, "Other", "Unknown" `[S]`. Receipts show real businesses. Use for **internal accuracy tests only**; do not ship or show the images | HF download, no account `[I]` | 2 h | ⚠️ |
| **CORD v2** | GitHub `clovaai/cord`, HF `naver-clova-ix/cord-v2` | 1,000 published (of 11,000+) **Indonesian** receipts; 800/100/100 split; 42 sub-labels incl. `menu.nm`, `menu.cnt`, `menu.price`, `total.total_price`; store info removed `[S]` | Closest public test for "item, count, price" line extraction, in a language close to Malay | **CC BY 4.0** `[S]` | Direct (HF Parquet 2.3 GB) | 2 h | ✅ |
| OCR Invoice (Indonesian receipts) | Mendeley, DOI 10.17632/5n3jwggcjk.1, 2026-08-05 | 800 train + 90 test noisy OCR texts from restaurants, cafés, **bakeries**, retail; verified JSON "items" (name, quantity, price) and "charge" (tax, service, discount) `[S]` | Text-only test of item extraction from messy OCR, small | **CC BY 4.0** `[S]` | Direct (311 KB) | 1 h | ✅ |
| FATURA | Zenodo 10371464 | 10,000 synthetic invoice images × 2 backgrounds, 50 templates, 24 field classes `[S]` | English invoices from Suppliers (layout variety) | **CC BY 4.0** on Zenodo `[S]` (a secondary mirror says CC BY-NC-SA; Zenodo wins) | Direct (690 MB) | 2 h | ✅ |
| Malaysian Semantic Transaction Dataset | Kaggle `lowlevelexe/…` | Short informal Malaysian spending texts in **Malay, English and mixed** ("nasi kandar rm14", "grab ke office"), categories; 1.3 MB; generation method not stated `[S]` | Mixed BM-EN tokens with RM amounts: a small robustness test for the quote reader's amount parsing | **CDLA-Permissive 1.0** `[S]` | Kaggle account | 1 h | ✅ |
| XFUND | GitHub `doc-analysis/XFUND` | Forms in 7 languages incl. Chinese (no Malay) `[S]` | Chinese key-value forms | **CC BY-NC-SA 4.0** `[S]` | — | — | ❌ |
| WildReceipt | MMOCR / HF mirrors | ~1,765 receipt photos, 25 classes `[S]` | English receipts | Official licence not found; mirror says Apache 2.0 `[S]` | — | — | ⚠️ |
| Chinese invoice sets (SCID, VATI, SIBR) | davar-lab and papers | Chinese invoices/bills `[S]` | Chinese text | No licence stated `[S]` | — | — | ⚠️ (unverified) |
| Mesolitica / malaysia-ai corpora | Hugging Face | Malaysian text corpora, some generated with ChatGPT `[S]` | Malay text, not business quotes | Per-repo licences not read `[S]` | — | — | not assessed |

Supplier quote chats in BM/EN/ZH: **still none public**. Generate them (round 1); use CORD, OCR Invoice and SROIE to measure the reader on real document text.

## 9. Delivery and logistics in Malaysia

| Candidate | Site | Contents | Fit | Licence | Access | Effort | Rating |
|---|---|---|---|---|---|---|---|
| **Postcode Dataset** `poskod` | data.gov.my (source MCMC) | state, city, postcode; yearly, last updated 2026-08-02; CSV/Parquet at `storage.data.gov.my/dictionaries/postcodes.csv` `[S]` | Validate the customer's postcode and fill city/state at checkout; East vs West Malaysia rule | **CC BY 4.0** `[S]` | Direct | 0.5 h | ✅ |
| **GeoNames postal codes, MY** | download.geonames.org/export/zip/MY.zip | Postal code, place, admin names, **lat/lon** (estimated), accuracy code `[S]` | Distance from shop to postcode centroid → delivery fee bands, "self-pickup is cheaper" hints | **CC BY 4.0**, credit GeoNames `[S]` | Direct | 1 h (join with `poskod`) | ✅ |
| datahub.io Malaysia postal codes | datahub.io | The same MCMC + GeoNames join, 2,931 rows; blanks where a code has no single point `[S]` | Ready-made join | Inputs CC BY 4.0 `[S]`; full file costs **USD 39.92** `[S]` | Paid | — | ⚠️ (do the free join ourselves) |
| AsyrafHussin/malaysia-postcodes | GitHub | JSON: state → city → postcodes, no coordinates; last change 2025-12-28 `[S]` | Same as `poskod` | **MIT** `[S]`; upstream source not named `[S]` | GitHub | 0.5 h | ✅ (prefer `poskod`) |
| Population by district `population_district` | data.gov.my | date, state, district, sex, age, ethnicity, population ('000), 2020–2026 annual `[S]` | Size of delivery zones; which districts to offer same-day delivery | **CC BY 4.0** `[S]` | `storage.dosm.gov.my/population/population_district.csv` `[S]` | 0.5 h | ✅ |
| OpenStreetMap extract Malaysia-Singapore-Brunei | Geofabrik | 243 MB `.osm.pbf`, daily `[S]` | Road distance via a router instead of straight-line distance | **ODbL** `[S]`: attribution; share-alike for a published derived database | Direct | 4+ h (needs a router) | ⚠️ (only if road distance is needed) |
| Courier rates (Pos Laju, J&T, Lalamove, DHL) | Carrier and aggregator pages | No open dataset. Public calculators and blog figures disagree (e.g. J&T "from RM5.42", Pos Laju "from RM5.84"; East Malaysia much higher) `[S]`; a DHL domestic rate card PDF exists `[S]` | Delivery option prices | Carrier terms `[I]` | Manual | 1–2 h to record a small rate table by weight × zone, dated and cited | ⚠️ (hand-collected, label as "as of") |
| LaDe last-mile delivery (Cainiao) | Hugging Face `Cainiao-AI/LaDe` | 10.7M packages, 21k couriers, 6 months, 5 Chinese cities; time windows, GPS `[S]` | Delivery-time modelling, far beyond our need | Tagged Apache-2.0 but card says "can be used for research purposes" `[S]` | HF | — | ⚠️ (not needed) |

## How these fit the round-1 plan

1. Generated sample shop stays the demo's data (round 1).
2. New real-data checks, each a test or a pitch line, not shipped data: IRPD (import + stock ledger + Lebaran closures, 3 years in Southeast Asia), Paraná (holiday uplift and margin on 6 years), FreshRetailNet-50K (stock-out ≠ zero demand), Synthetic Spare-Parts Benchmark (Croston/SBA), CORD + OCR Invoice + SROIE (reader accuracy), MCMC + GeoNames (delivery bands).
3. Attribution lines to add wherever these are shown: "Nugroho et al. (2026), IRPD, Mendeley Data, CC BY 4.0"; "Paraná supermarkets dataset, Mendeley Data 10.17632/48xv8626yv.1, CC BY 4.0"; "FreshRetailNet-50K, Dingdong Inc., CC BY 4.0"; "Synthetic Spare-Parts Demand Benchmark v1, Zenodo, CC BY 4.0"; "CORD, Naver Clova, CC BY 4.0"; "Postcodes: MCMC via data.gov.my, CC BY 4.0; coordinates: GeoNames, CC BY 4.0"; "USDA FoodData Central (CC0)".
4. Do not use for anything shown or shipped: Kaggle competition data (M5, Favorita, Rossmann, Walmart, Rohlik), scraped marketplace/recipe sets, NC-licensed sets, IMF prices.

## Could not verify

- **Kaggle competition rules** for M5, Favorita Store Sales, Rossmann, Walmart, Rohlik, Store Item Demand: rules pages need JavaScript and the competitions API returns 401. The "research purposes only" statement comes from AutoGluon's `fev_datasets` card, a redistributor, not from Kaggle.
- **SROIE's official licence** (rrc.cvc.uab.es did not resolve today).
- World Bank Pink Sheet: the exact licence line for this dataset (only the linked CC BY licensing page was seen) and the full commodity list (wheat, palm oil not seen today).
- IRPD: whether rows group into receipts; product counts; how far `generate_raw.py` transforms the POS export.
- Indonesian F&B MSME dataset: number of receipts and whether rows are receipt lines.
- Paraná dataset: currency of UnitValue/ProductCost (README does not say; Brazil implies BRL `[I]`).
- Ta Feng and Groceries datasets' original sources.
- Open Food Facts Malaysian baking coverage (API returned 503 today); Open Products Facts coverage of bakeware; Malay/Chinese coverage of OFF taxonomies.
- PriceCatcher `lookup_item` items (flour, butter, sugar): still unchecked; needs the small CSV download that the rule forbade.
- USDA FDC field names for package size and portion weight (field PDF not read).
- MyFCD terms of use; WildReceipt and Chinese invoice licences; FAOSTAT Malaysia series detail; data.gov.my licences of datasets whose own page was not opened (`ppi_3d`, `trade_*`, `fuelprice`).
- Car Parts licence conflict (Zenodo CC BY 4.0 vs GPL-3 source package vs "research purpose" note).

## Sources

Kaggle API metadata (no login): `https://www.kaggle.com/api/v1/datasets/list?search=` with `malaysia%20sales`, `sroie`, `malaysia%20holidays`, `favorita`, `m5%20forecasting`, `ta%20feng%20grocery`, `lazada`, `bigbasket%20products`, `baking%20ingredients`, `shopee%20malaysia`, `bakery%20transactions`; `…/datasets/view/` for `otnworld/super-market-grocery-sales-malaysia`, `aimicona/bakery-sales-in-malaysia`, `polystash/public-holidays-by-country-and-region-2026-2028`, `jamesbarren/malaysia-mobile-order-dataset-2023-sample-data`, `marcogorelli/m5-forecasting-data`, `heeraldedhia/groceries-dataset`, `chiranjivdas09/ta-feng-grocery-dataset`, `yoongsin/shopee-sample-data`, `lowlevelexe/malaysian-semantic-transaction-dataset`, `canggih/indonesian-food-recipes`, `youcefelomari/300k-french-grocery-market-transactions`, `datascikhan/supermarket`.

- IRPD: https://data.mendeley.com/public-api/datasets/w6zjtdjk9m
- Indonesian F&B MSME: https://data.mendeley.com/public-api/datasets/kcgf45y24m
- Paraná supermarkets: https://data.mendeley.com/public-api/datasets/48xv8626yv and its README (Mendeley public file 6ad653d1-…)
- Mendeley "sales dataset": https://data.mendeley.com/datasets/sv3vg8g755
- Indonesian wholesale grocery: https://data.mendeley.com/public-api/datasets/gn6bc65zxs
- OCR Invoice: https://data.mendeley.com/public-api/datasets/5n3jwggcjk
- UCI: https://archive.ics.uci.edu/dataset/352/online+retail ; https://archive.ics.uci.edu/dataset/611/hierarchical+sales+data ; Sales Transactions Weekly https://archive.ics.uci.edu/dataset/396
- FreshRetailNet-50K: https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K ; https://arxiv.org/abs/2505.16319
- Monash repository: https://forecastingdata.org/ ; Car Parts https://zenodo.org/api/records/4656022 ; expsmooth https://cran.r-project.org/web/packages/expsmooth/index.html
- Synthetic spare parts: https://zenodo.org/api/records/20405841 ; fable.intermittent https://cran.r-project.org/web/packages/fable.intermittent/index.html
- M5: https://www.unic.ac.cy/iff/research/forecasting/m5-competition/ ; fev_datasets card https://huggingface.co/datasets/autogluon/fev_datasets/raw/main/README.md
- Zenodo 17773288 (fictional grocery, CC BY 4.0): https://zenodo.org/api/records/17773288
- USDA FDC: https://fdc.nal.usda.gov/download-datasets/ ; CC0 statement via https://fdc.nal.usda.gov/
- Open (Products/Food) Facts: https://world.openproductsfacts.org/data ; OFF taxonomies https://wiki.openfoodfacts.org/Global_taxonomies
- Amazon Reviews 2023: https://huggingface.co/datasets/McAuley-Lab/Amazon-Reviews-2023
- World Bank: https://www.worldbank.org/en/research/commodity-markets ; https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/world-bank-commodities-price-data-the-pink-sheet
- IMF terms: https://www.imf.org/en/About/copyright-and-terms ; FAO terms: https://www.fao.org/contact-us/terms/db-terms-of-use
- data.gov.my: https://data.gov.my/data-catalogue ; https://data.gov.my/data-catalogue/ppi_sitc ; https://data.gov.my/data-catalogue/poskod ; https://data.gov.my/data-catalogue/population_district ; https://open.dosm.gov.my/ms-MY/data-catalogue/lookup_item
- Holidays: https://github.com/vacanza/holidays/blob/dev/holidays/countries/malaysia.py ; https://date.nager.at/api/v3/AvailableCountries
- Recipes/ontologies: https://github.com/nytimes/ingredient-phrase-tagger ; https://github.com/FoodOntology/foodon ; https://huggingface.co/datasets/Sultannn/id_recipe ; https://myfcd.moh.gov.my/
- Documents: https://github.com/clovaai/cord ; https://huggingface.co/datasets/naver-clova-ix/cord-v2 ; https://huggingface.co/datasets/jsdnrs/ICDAR2019-SROIE ; https://zenodo.org/api/records/10371464 ; https://github.com/doc-analysis/XFUND ; https://davar-lab.github.io/dataset/scid.html
- Delivery: https://download.geonames.org/export/zip/readme.txt ; https://datahub.io/logistics/postal-codes-my ; https://github.com/AsyrafHussin/malaysia-postcodes ; http://download.geofabrik.de/asia/malaysia-singapore-brunei/index.html ; https://huggingface.co/datasets/Cainiao-AI/LaDe ; courier figures https://blog.easyparcel.com/my/delivery-in-malaysia/
