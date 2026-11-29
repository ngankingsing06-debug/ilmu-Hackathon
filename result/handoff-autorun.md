# Automatic run handoff (autorun)

Last updated: 2026-11-29 23:50. All 4 autorun steps are complete; the full plan is in `result/autorun-plan.md`. The next session that takes over the frontend should read this first.

## Outcome

| Step | Result | Output |
|---|---|---|
| 1 Interaction design | 3 full review rounds (61 → 79 → 82) | `result/interaction-design.md` |
| 2 Design images | 3 full review rounds (79 → 80 → 85) | `pic/01–07`, `DESIGN.md` 1.2 |
| 3 Frontend | Tickets 01–10 all complete. 7 review rounds: 59 → 66 → 70 → 71 → 74 → 74 → **76**. Under rule 5 of CLAUDE.md (5 full rounds and a total above 75), the review loop stopped at round 7. The fixes made after round 7 were not reviewed again | `app/src/`, `app/e2e/`; review reports in `result/reviews/2026-11-29-frontend-r1.md` to `-r7.md`, each ending with a fix log; each round's screenshots in `pic/reviews/` |
| 4 Final report | Delivered (the last message of that session) | This file |

**Current state:**
- `npm run check` all green: 52 files, 455 tests passed, 8 skipped.
- `npm run e2e` run 3 times in a row, 16/16 each time (production build, port 3130).
- No commits.

## The two criteria not yet passed in round 7, and why

- **Real-world usefulness 19/30 (needs 24)**:
  - No real shop: −8, needs the user to act;
  - Not online yet: −2;
  - No real login: −0.5.
- **Creativity 15/20 (needs 16)**:
  - No live AI: −2, needs the ILMU key;
  - No Insights, bundle or Slowing down pages: −2;
  - Bad goods have no marked location: −1, needs the backend's Vision to add `location`.

## Key points of the frontend architecture (know these before taking over)

- **`screens`** is the only backend entry point for `src/app`; `src/ui` may not import any packages, and depcruise checks this.
- **Demo sandbox**: the code is in `src/app/sandboxes.ts` and `demo-store.ts`.
  - Each visitor gets an in-memory PGlite, `clone`d from a seeded template, in about 0.55 seconds and about 240 MB.
  - The default limit is 3 (`DEMO_SANDBOXES`); a sandbox gives up its place only after being idle for 60 seconds or more (`DEMO_IDLE_SECONDS`).
  - Open pages send a heartbeat every 30 seconds (`/api/heartbeat`).
  - Every visitor's changes are logged; after a sandbox is pushed out, it is restored by replaying the log.
  - Only the entry page can create a sandbox, and all cookies are signed (`signed.ts`, with `SESSION_SECRET`).
- **Undo**: delayed commit (`ui/use-undoable.ts`); when the page is left, a beacon sends it to `/api/commit`.
- **e2e**: `e2e/enter.ts` retries automatically when it hits busy on entry. The e2e server sets `DEMO_IDLE_SECONDS=8`.

## Problems not fixed

- **r7 I-1**: the sandbox limit should be tuned once the host's memory is settled; returning visitors getting priority and the busy page retrying automatically are not done yet.
- **r7 nit 2–10**:
  - The Add item error message is too far from the form;
  - The POS error message exposes the program's internal column names;
  - The delete button × is only 40 px and cannot be undone;
  - The expiry notice shows an ISO date;
  - The 404 page has no styling;
  - The console reports an error when the heartbeat returns 410;
  - After using your own CSV, you cannot get back to the sample data;
  - The calculations contain decimals;
  - Handoff item 13 (added at 23:04): goods already expired on arrival are rejected as a whole batch by default, Not on the truck, the hint for skipped rows.
- **Left from earlier**:
  - The beacon relies on a timer to refresh;
  - The log stores the whole CSV;
  - Owner Today takes about 2.4 seconds to load;
  - Once, Node ran out of heap midway through e2e; it has never happened again since, cause unknown.

## Backend gaps (for the backend session)

- **Data and interfaces**:
  - `record_waste` does not recognise the date of the opening stock batch;
  - `expiringSoon` leaves behind batches with only a tiny amount left;
  - Staff cannot read `shortOf` after confirmation;
  - `bakePlan().get` does not return the reason for a change or who confirmed it;
  - `dateTextSeen` is not stored; the demo photo should say `EXP 06/12/26`;
  - There is no interface to replace a receipt that was changed in the POS;
  - The real shop's photos are not yet saved with `photos.save`.
- **Text and recognition**:
  - The forecast reason contains decimals like "Demand 37.5";
  - The Vision prompt does not ask for the location of bad goods.
- **Recorded earlier**:
  - Goods due to arrive today;
  - The number of bad items the AI found;
  - One photo for a whole batch;
  - `viewed_photo`;
  - The status of price-negotiation requests;
  - The number the system originally suggested;
  - Changing a Supplier's phone number;
  - An API to read Recipes, packaging and price lists.

  The details of all of these are in tickets 03–10.

## Needs the user's decision (sorted by impact)

1. **Deployment** (worth about 4.5 points):
   - Q30 chose Vercel + Supabase, but the current demo keeps the sandboxes in the memory of a single process, which does not fit on Vercel.
   - Pick one:
     - (a) An always-on host (Fly / Railway / Render / VM), about 1.5 GB of memory;
     - (b) Switch to one schema per visitor in Supabase, a lot of work.
2. **Trial by a real shop** (Real −8): Q31, choosing the shop.
3. **ILMU key** (about 3 points): once it is in `app/.env`, judges taking photos with their own cameras will make real calls, at most 30 per Demo Store per hour.
4. **Whether to build the Insights page** (about 2.5 points, P1 scope).
5. **Whether to merge the order and the price negotiation for the same Supplier into one message** (Demo −0.5).
6. **Listed earlier and still undecided**:
   - The Owner's demo time is fixed at 21:00;
   - How Undo is implemented;
   - Putting Spot Check into P0;
   - The definition of "checked by hand".

## What was installed

`@playwright/test` 1.60.0 (devDependency, pinned version), about 18 MB with its dependencies, Apache-2.0. The browser is the local chromium 1223 that was already there. Nothing was paid for.

## Inferred parts

- The review scores are the model's estimates, not the judges' scores.
- "Does not fit on Vercel" is inferred from the architecture; it has not actually been deployed.
- The beacon has not been verified on iOS Safari.
