# Winners of hackathons like ILMUcode: Jom Bina (2026-12-04)

Question: what did winning projects look like in hackathons that, like ILMUcode: Jom Bina, ask for a working product for a real person or a small business, built in about a week? And what should Stockvia copy in the 4 days left (submission due 8 Dec, 12pm)?

Sources:
1. The team's research ledger: `projects03.json`, `projects04.json` and `projects05.json` (2,651 official Finalists and Winners) and `events.json` (70 events), copied to `C:\Users\User\hackathon-research\` on 2026-12-04.
2. Public pages fetched with Scrapling 0.5.2 on 2026-12-04. Each claim below links to its page.

Markers: **[unverified]** = not confirmed from a page I read. **[inference]** = my own reasoning, not a statement by the source.

---

## 1. What the ledger has, and what it lacks

| | Count |
|---|---|
| Projects (no duplicate ids) | 2,651: 2,547 winners, 104 finalists |
| By platform | ETHGlobal 1,800 · Devfolio 591 · Google Cloud 149 · AWS 111 |
| Tagged `web3` | 2,391 (90%) |
| Not web3 | 260, of which 39 are about a small business, a family or a community |
| Events | 70. ILMUcode: Jom Bina is one of them, but its `submission_deadline` is empty. Only 3 events have results captured |

The ledger has **no event with ILMUcode's format**: a one-week build, proof that a real user used it, and only university students allowed. Most of it is crypto, which says little about how ILMUcode is judged. The useful part is the AWS and Google Cloud subset (`projects04.json`) and two Malaysian events: MUBA Blockchain Hackathon 2026 (30 winners) and DEVMatch 2025 (22 winners).

The ILMU platform itself has no past winners to study. `hackathon.ilmu.ai/works` shows "No projects found", and `competitions/1` returns "Competition not found". The other event listed is WIX1002 FOP Hackathon (UM), and its projects are not public.

## 2. The closest winners

| Project | Event (format) | Award | Who it is for | Why it is close to ILMUcode |
|---|---|---|---|---|
| **Floorline** | Emergent VibeCon SF 2026 (2 days, AI agent writes all the code) | 1st runner-up, $5k | "a real family-run furniture store near Sacramento that priced every item by hand" | One real small shop, built with an AI coding platform. The owner sets her pricing rules once, and every item gets a floor price. [source](https://emergent.sh/news/vibecon-sf-2026-winners) |
| **veTriage** | OpenAI Build Week (8 days, 8,000+ projects) | 1st, Work & Productivity | Paoli Vetcare, which went from three vets to one | Built by the clinic owner (61, no coding background) and "already being piloted by Erin's team". [source](https://developers.openai.com/blog/build-week-winners) |
| **Second Voice** | OpenAI Build Week | 1st, Apps for Your Life | People with dysarthria, inspired by a relative | Started from a family member's need. Its lesson: "The smallest UX decisions carried the most weight." [source](https://developers.openai.com/blog/build-week-winners) |
| **Shopbell** | AWS Agents for Humans (Strands), 2026 | Golden Agent, Professional Agents | An 18-employee independent grocery with a deli | Built around the profile of one specific store, "down to the brand level". "Silence is the product": it read 761 real items and passed 30 to the owner, 4 of which needed a decision that day. A rejection log shows why it held back each of the others. [source](https://devpost.com/software/shopbell) |
| **Tally** | AWS Agents for Humans | Grand Prize | A home child-care provider claiming meal subsidies | Every screenshot caption tells her story: "She feeds twelve kids and files paperwork for every bite." Concrete numbers: $436.92 a month unclaimed on average. [source](https://devpost.com/software/tally-hi3t0w) |
| **Doorstep** | AWS Agents for Humans | Golden Agent, Good Neighbor | Volunteer teams checking on at-risk neighbours in a heatwave | It replays a real June 2021 heat warning: the first call went out 7 seconds after the alert, and all 48 residents were reached or escalated. It interrupts a human "only for the decisions a human must make". [source](https://devpost.com/software/doorstep) |
| **Kintwadi** | H0 (Vercel v0 × AWS), 2026 | Best Design | Families sharing the care of an ageing parent across cities | A family record kept together. Its 13 screenshots each show one screen of the routine. [source](https://devpost.com/software/kintwadi-one-shared-record-for-family-caregiving) |
| **AnyPOS** (team AnyPay, UTM) | PayHack 2025, Malaysia (PayNet × Ant) | Consolation | Malaysian MSMEs | Built after "real-world conversations with MSME operators". Team's lesson: "depth matters more than breadth, it's better to perfect a few impactful features than to build everything at once." [source](https://news.utm.my/2025/08/utms-team-wins-at-payhack25-with-smart-pos-innovation-for-msme/) |
| **Wallaby Markets** | Square Local Community Hackathon | 1st overall | Friends and family running small businesses | Started from "the struggles of friends and family running small businesses". [source](https://developer.squareup.com/blog/announcing-the-winners-of-the-square-local-community-hackathon/) |

Also seen, less close: Square Small Business Hackathon 2020 (Inventory Squared, 2nd in Retail: scan UPC codes to update stock counts; [source](https://developer.squareup.com/blog/the-square-small-business-hackathon-winners/)); Bolt 2025 top 10, mostly general-purpose consumer and developer apps ([source](https://bolt.new/blog/2025-bolt-hackathon-winners)).

### What the judges of the closest event scored

AWS Agents for Humans had the same three tracks ILMUcode's examples point at: everyday life and family, "small-business owners", and local groups. Its criteria ([source](https://agentsforhumans.devpost.com/)):
- **Potential impact**: "a credible, specific case for solving a real problem for a real audience, and does the solution actually address that problem based on what's demonstrated?"
- **Design**: "a complete, coherent product experience and not just a technical proof of concept."
- **Presentation**: "Does the video clearly demonstrate the project working end-to-end? … who it's for, and why it matters?"

These are close to ILMUcode's published weights: working product 40, real-world use 30, creativity 20, demo 10 (`track-card.md`).

### What ILMUcode's judges care about

The judges are YTL AI Labs. At AI Malaysia Takeover 2026, its CEO Foong Chee Mun said compute "is only the starting point. The real opportunity lies in what businesses can build with it." The theme of YTL's Learn-A-Thon was "From AI Users to AI Builders" ([source](https://www.malaysiakini.com/announcement/782326)). **[inference]** A real Malaysian shop owner whose week got better is the story they want to tell, which matches the sponsor angle in `track-card.md`.

## 3. Patterns that repeat across winners

1. **One named person, introduced first.** Every close winner opens with a specific person or business: the furniture-store owner, the vet with no colleagues left, the child-care provider. None opens with a market size.
2. **Numbers from real use, not features.** 761 read, 30 surfaced, 4 decisions (Shopbell). $436.92 a month unclaimed (Tally). 7 seconds, 48 of 48 reached (Doorstep).
3. **AI drafts, a human decides, and the product shows what the AI held back.** Shopbell's rejection log, veTriage leaving the medical decision to staff, and Kazza (VibeCon 3rd): "The AI never approves its own work".
4. **Depth over breadth.** AnyPOS and Second Voice both say that a few finished interactions beat many features.
5. **Real data or a replay of a real event**, rather than invented sample data (Shopbell's five live feeds; Doorstep's replayed 2021 warning).
6. **Screenshots captioned as a story.** In Tally's gallery, every caption is one beat of her day.

## 4. What this means for Stockvia [inference]

1. **Open the video and the submission with the shop owner** (name, shop, one sentence about her week) before showing any screen. Submission line: "For <owner>, who runs <shop> in <town>".
2. **Collect real numbers from 5 to 7 Dec**, as many as can be counted: quotes compared, ringgit saved or overpayment avoided, orders sent, minutes saved per order. Even small numbers count, as long as they are real.
3. **Show what the assistant held back.** The same idea as Shopbell's rejection log: the supplier replies or quotes the agent did not act on, each with a one-line reason, plus the owner's confirm step. **Checked 2026-12-04: this is already built.** The backend holds replies over the first offer, over the owner's item limit, with no price, arriving too late, or unanswered after 12 hours (`held-replies.test.ts`, `negotiations.ts`). The owner sees them with reasons on `/owner/needs-you` (agree / compare again / close) and as amber "not ordered: you decide" cards on `/owner/quotes`. Missing: the demo store seeds no held reply, so the live demo only shows the static examples, and there is no count such as "N replies read, M handed to you".
4. **Cut anything the owner will not touch before 8 Dec.** Judges score "does what it claims" (40%) on what the video and live URL show. A finished loop that one person actually used beats more modules.
5. **Caption the proof-of-use screenshots as a story** (Tally style): one caption per step of the owner's real day, in English.

## 5. Gaps and what was not checked

- **No ILMU precedent**: there are no past ILMUcode winners to learn from, and no rubric beyond the Terms (`track-card.md`).
- **Date mismatch**: the live page now says registration ran "Nov 13, 12 PM – Nov 27, 2026, 10 PM", not 25 Nov as the brief said. Submission is "Dec 1, 11 PM – Dec 8, 2026, 12 PM"; the Terms say 11:59am (see `track-card.md`).
- **Ledger gap**: `events.json` has ILMUcode with an empty `submission_deadline`. Suggested value: `2026-12-08T11:59:00+08:00` (Terms 9.1). The file is the team's own ledger, so I did not edit it.
- **Not fetched**:
  - The Cursor × Anthropic Hackathon Malaysia article (businesstoday.com.my) returned HTTP 403 three times. Bypassing that block was refused, and I did not retry.
  - The full winner lists of UM Hackathon 2026, VHack 2025 and the Great Malaysia AI Hackathon were not looked up.
- **AI Tinkerers KL Hackathon** (26 entries): its entries are mostly healthcare, so I skipped its results.
- **[unverified]** Whether any winner above had a real user sign off on proof of use the way ILMUcode requires. Only veTriage ("being piloted") and Floorline ("built for a real family-run furniture store") say so on the pages I read.

## Method

- **Ledger**: Python scripts (in the session scratchpad) counted the projects by platform, status, tag and event, then filtered them with a Malaysia keyword list and a small-business, family and community keyword list.
- **Search**: Claude's built-in WebSearch found candidate pages, 9 queries in all.
- **Fetching**:
  - Plain HTTP pages: Scrapling `Fetcher` with `markdown()`, which strips scripts, hidden elements and zero-width characters.
  - JS-rendered pages (hackathon.ilmu.ai): Scrapling `StealthyFetcher` with default options, without the Cloudflare solver.
- **Install**: Scrapling went into a separate virtual environment, `C:\Users\User\.venvs\scrapling` (269 MB). `scrapling install` added no new browser folder: it uses the Playwright Chromium already on this computer (installed 2026-11-17).
