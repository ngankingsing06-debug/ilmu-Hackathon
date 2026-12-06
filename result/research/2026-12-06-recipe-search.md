# Web search API for festival recipe lookup

Date: 2026-12-06. Question: which web search API should the shop app use to find popular home-bake recipes before a festival ("pineapple tart recipe", "kuih bangkit", "biskut raya almond london"), so a model can read a few recipe pages and keep only the ingredient list, quantities and the link? Expected load: about 5 to 20 queries per festival, a handful of festivals a year, per shop. Nothing was registered for, paid for or installed; no API was called. All sources below were read on 2026-12-06.

## Sources read

| # | Source | What it settles |
|---|---|---|
| G1 | https://developers.google.com/custom-search/v1/overview | Custom Search JSON API status and price |
| G2 | https://developers.google.com/custom-search/docs/overview | Programmable Search Engine product page (no closure notice on it) |
| G3 | https://aistudio.google.com/docs/google-search (redirect from ai.google.dev/gemini-api/docs/google-search) | Gemini "Grounding with Google Search" price |
| M1 | https://learn.microsoft.com/en-us/lifecycle/announcements/bing-search-api-retirement (ms.date 2025-05-15) | Bing Search API retirement |
| B1 | https://brave.com/search/api/ | Brave plans, free credits, card, storage FAQ |
| B2 | https://api-dashboard.search.brave.com/terms-of-service (last updated 1 Sep 2026) | Brave API terms |
| B3 | https://api-dashboard.search.brave.com/api-reference/web/search/get | Brave country / language values, 429 errors |
| S1 | https://serper.dev/ (pricing section and FAQ) | Serper free queries, packages, QPS |
| S2 | https://serper.dev/terms (updated 29 May 2024) | Serper terms |
| T1 | https://docs.tavily.com/documentation/api-credits | Tavily free credits, card, credit costs, plans |
| T2 | https://docs.tavily.com/documentation/api-reference/endpoint/search | Tavily parameters (country, language, raw content) |
| T3 | https://docs.tavily.com/documentation/rate-limits | Tavily rate limits |
| T4 | https://tavily.com/terms (last updated 4 May 2026) | Tavily terms |
| E1 | https://exa.ai/pricing | Exa free credits and price |
| P1 | https://serpapi.com/pricing | SerpAPI plans |
| L1 | https://blog.google/technology/safety-security/serpapi-lawsuit/ (19 Dec 2025) | Google's lawsuit against SerpApi |

Secondary, used only where no primary source was found: https://docs.litellm.ai/docs/search/serper.md (Serper `gl` / `hl` parameters).

## Comparison

| Service | Open to new customers? | Free tier | Price after free | Card to register? | Rate limit | Malaysia / language |
|---|---|---|---|---|---|---|
| Google Custom Search JSON API | **No.** "The Custom Search JSON API is closed to new customers." Existing customers must move off it by **1 January 2027**; Google points to Vertex AI Search, which searches "up to 50 domains" (G1) | 100 queries/day (existing customers only) (G1) | $5 per 1,000, max 10k/day (existing customers only) (G1) | n/a | 10k/day (G1, G2) | `gl` / `cr` / `lr` exist in the API, but G1 does not document them (unverified, and moot) |
| Bing Web Search API | **No.** Retired 11 August 2025: "decommissioned completely ... no longer be available to be used or new customer signup". Replacement is "Grounding with Bing Search as part of Azure AI Agents" (M1) | n/a | n/a | n/a | n/a | n/a |
| Brave Search API ("Search" plan) | Yes (B1) | $5 of credits every month, applied automatically = about 1,000 requests/month (B1). The hero text says "Up to $20 in free calls every month", which does not match the plan box (B1) | $5 per 1,000 requests (B1) | **Yes.** FAQ: a card is asked "To prevent abuse"; credits are prepaid, not a subscription (B1) | 50 queries/second on Search (B1); 429 `RATE_LIMITED` / `QUOTA_LIMITED` (B3) | `country=MY` allowed; `search_lang` includes `ms`, `en`, `en-gb`, `zh-hans`, `zh-hant`; `ui_lang=en-MY` (B3) |
| Serper.dev (Google results) | Yes (S1) | 2,500 free queries on sign-up (one-off, not monthly) (S1) | Top-up packs: $50 for 50k ($1.00/1k), down to $0.30/1k at the largest pack; credits valid 6 months (S1) | **No**: "No credit card required" (S1) | 50 QPS on the smallest pack (S1) | `gl` (country) and `hl` (language) per LiteLLM's integration docs; Serper's own reference not found (unverified) |
| Tavily | Yes (T1) | 1,000 credits every month (T1) | Pay-as-you-go $0.008/credit; plans $30 (4k credits) to $500 (100k) a month (T1) | **No**: "No credit card required" (T1) | Free plan 100 requests/minute; paid 1,000 RPM (T3) | `country` (boost) list includes `malaysia`; `language` boost with ISO 639-1 code, `filter_by_language: true` to exclude others (T2) |
| Exa (optional) | Yes (E1) | $10 credits at sign-up, reset to $10 on the 1st of each month (up to 2,500 Lite searches) (E1) | $4 per 1,000 Lite searches; $7 per 1,000 auto/fast; contents $1 per 1,000 pages (E1) | No: "No payment method required" (E1) | Not given for free tier (E1) | Not checked (unverified) |
| SerpAPI (optional) | Yes (P1) | 250 searches/month, 50/hour (P1) | $25 for 1,000/month and up (P1) | Not stated (unverified) | Per-plan hourly throughput (P1) | Google `gl` / `hl` / `location` (not read on serpapi.com today: unverified) |

Search cost per query: Tavily basic, fast and ultra-fast cost 1 credit, advanced costs 2 (T1, T2). Tavily Extract costs 1 credit per 5 successful URLs (basic) (T1). Tavily search can return each result page's content directly with `include_raw_content: "markdown"` (T2), so the app does not need its own page fetcher.

Expected use: 20 queries x about 5 festivals = about 100 searches per shop per year, plus a few page reads per query. Every free tier above covers one shop many times over; with one operator key serving several shops, Tavily's 1,000 credits/month or Brave's ~1,000 requests/month still covers dozens of shops (inference from the numbers above).

Also seen, not compared in depth: Gemini "Grounding with Google Search" gives 5,000 free search requests a month on Gemini 3 and newer, then $14 per 1,000; it renders a `search_suggestions` HTML snippet and points to its terms for "full usage requirements" (G3). It only works through a Gemini model, so it does not fit an app that brings its own model (inference).

## Terms relevant to this use

| Question | Brave (B2, B1) | Tavily (T4) | Serper (S2) |
|---|---|---|---|
| May results be stored? | **No**, except "transient storage required for operation of Customer Applications" (§3(b)(i)). Storage needs "a custom plan ... search with storage rights" (B1 FAQ) | Terms are silent on storing Outputs (T4) | Silent; bars mirroring "materials on any other server as-is with no-value-added" (S2) |
| May results be shown to end users? | Licensed "to use the Search Results with the Customer Applications" (§3(a)(ii)); customer is liable for End Users (§4(c)) | Licence is for "internal business purposes, including for integration with Customer Applications" (§2, §3.2) | Not addressed |
| Model input / AI use? | Not addressed directly. Bars "derivative works of ... Search Results" (§3(b)(ii)) and using results to "create, evaluate, train ... fine-tune" or "improve artificial intelligence models" (§3(b)(xiii)) | Built for it. Tavily and its providers may "use, process, analyze, and retain Customer Input ... and Outputs" for training (§6.5); no automated decisions "without human oversight" (§3.2(xvi)) | Not addressed |
| Attribution? | Optional; if shown, "POWERED BY BRAVE" plus logo, conspicuously (§4(d)) | None required | Must not misrepresent or remove source/author attributions (S2 Data License) |
| Other | Free credits are subject to separate "Credit Terms" not read (unverified) | Queries are retained and may train Tavily's models: do not put shop data in queries (inference) | Serper is "not affiliated with or endorsed by Google" (S2). Google sued SerpApi in December 2025 for scraping and reselling Google results (L1); Serper resells Google results too, so the same legal risk may reach it (inference) |

What this means for the app (inference): with any of them, keep search titles and snippets only for the run, then throw them away. Store what the model extracted from the recipe page (ingredients, quantities) and the page's own URL as the source. The URL is the page's address, not a copy of the search result, but under Brave's §3(b)(i) the safer reading is to store the URL the app actually fetched, not the result record.

## Risk of reading third-party recipe pages and keeping ingredient lists

Not legal advice; everything in this section is inference, not from a source read today.

- A list of ingredients and quantities is generally treated as facts, which copyright does not protect in most countries. The recipe's instructions, photos and story text can be protected; the app keeps none of them, and shows the link so the reader goes to the author's page. Malaysia's own Copyright Act 1987 was not read today, so its position is unverified.
- The page's own terms of use may forbid automated reading, and some sites block bots in `robots.txt`. The app should honour `robots.txt`, fetch only a few pages per query, identify itself with a plain User-Agent, and skip a site that refuses. Using Tavily's `include_raw_content` moves the page fetch to Tavily, but the content is still the site's: same rules for what is kept.
- Quantities copied wrong by the model are a product risk, not a legal one: show "check the source" next to every list and keep the link one tap away.

## Recommendation

1. **Primary: Tavily.** No card to register, 1,000 free credits every month, a Malaysia country boost and a language filter (`ms`, `en`, `zh`), and it can return the page text in the same call, so the app has one adapter and no scraper. Its terms are written for feeding results into a model. Watch: Tavily may retain and train on queries, so send only the dish name and festival, never shop data.
2. **Fallback: Brave Search API.** Its own independent index, a hard `country=MY` and `search_lang=ms` / `zh-hans` / `en`, $5 of free credits a month, and clear, current terms. Needs a card at sign-up, and its terms forbid storing results beyond the run, which fits our "keep only the extracted ingredients" rule. The app fetches the pages itself.
3. Not chosen: Google Custom Search (closed to new customers, ends 1 Jan 2027), Bing (retired 11 Aug 2025), Serper and SerpAPI (Google-scraping resellers under the shadow of Google v. SerpApi; Serper's free 2,500 queries are one-off), Exa (fine on price; its terms PDF could not be read today: unverified).
4. Unverified until a key exists: how good each index is for Malay festival recipes (Malaysian blogs such as "resepi biskut raya"). Before choosing finally, run the same 10 festival queries on both and compare.

Environment variables:

- `TAVILY_API_KEY`: when set, recipe search uses Tavily.
- `BRAVE_SEARCH_API_KEY`: used when Tavily is not set, or when a Tavily call fails.
- Neither set: the app uses the team-curated stand-in library of festival recipes (a fixed list of dishes, ingredient lists and source links, chosen and checked by the team), and says so on screen. Tests always use the stand-in.

## Unverified

- Serper's `gl` / `hl` parameters (only LiteLLM's docs read), SerpAPI's card requirement and location parameters, Exa's terms and language options.
- Brave's separate Credit Terms for free credits, and whether the "up to $20" hero figure or the "$5 every month" plan figure is current.
- Search quality for Malay and Chinese recipe queries on Tavily and Brave.
- Malaysian copyright law on recipes.
