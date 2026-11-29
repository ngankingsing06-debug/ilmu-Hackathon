# 10: Review r6 I-4, backend handoff 11–12, nits 1/2/3/7/8/9

**What to build:** Wire the backend's round 5–6 receiving, photo and POS changes into the Staff and Owner screens (`backend-handoff-2026-11-29.md` items 11–12), and fix review r6 nits 1, 2, 3, 7, 8, 9 (`result/reviews/2026-11-29-frontend-r6.md`).

**Blocked by:** 09

**Status:** done

- [x] Receiving: "Other… neither is right" number box on a line where invoice and order differ (`chooseArrived` takes any checked quantity; `decide` confirms with `deliveredQuantity`)
- [x] Receiving: remove a line read wrongly (`receiving(actor).removeLine`), only before it is decided; a line the AI saw as spoiled is refused by the backend and the words are shown
- [x] Return claim photo link: `OwnerContext.photoLink` hook (photos package `link(ref, { days: 7 })`); not wired in the demo store, and the Owner's note on the claim says why (see below)
- [x] POS: "Which column is which" picker when the import says the columns are missing (or every row was skipped); `importPosCsv(csv, { columns, dates })`; the format is kept once per shop in `OwnerMemory.posFormat` and used for the next upload (falls back to the app's own columns for the sample export)
- [x] Handoff 12: `datesWithSales` → Owner Today lists the last 7 days without sales, each with "Upload that day" (`/owner?upload=<day>#pos`)
- [x] Handoff 12: `changedReceipts` shown as "N receipts changed in the POS since they were imported" with the receipt numbers
- [x] Handoff 12: `screens/lib/receiving.ts` mojibake repaired; `KNOWN_BROKEN` in `day/tests/review-round6.test.ts` is empty
- [x] Nit 1: a paid order cannot be recorded as Declined (screens refuses; Tracking hides the button)
- [x] Nit 2: Staff home remembers today's thrown-away lots per Staff member (`StaffMemory.thrown`, `StaffHome.thrownToday`), so a reload inside the Undo window still says "Thrown away · <reason>"
- [x] Nit 3: "Expired" offered (and accepted by the server) only once the lot's date has come (`wasteReasonsFor`)
- [x] Nit 7: "Text seen" is the label's own words: the sample label prints `EXP 06/12/26`, and the mock reading now says the same
- [x] Nit 8: the greyed "Extra batch" button and its "not saved yet" note are gone
- [x] Nit 9: after the last Delivery of the day, the done screen has only "Back to today" (`StaffDelivery.remaining`)
- [x] Seam tests `src/packages/screens/tests/review-r6.test.ts` (16); e2e "Other… 5 l", "Throw away reload", "Owner custom-column CSV"

## Not done, and why
- **Sessions (`auth.currentActor`, handoff 12):** not switched. The demo signs a role cookie (`src/app/session.ts`, `signed.ts`); there are no real accounts, users or PINs in the demo store yet, so there is no `sessionVersion` to check. Do it together with real sign-in.
- **Photo link in the demo:** `diskPhotos`/`supabasePhotos` cannot reasonably serve the demo's photos. The sample photos are drawn as SVG in the browser (`ui/receive/sample-photo.tsx`) and never exist as files; a camera photo stays in the browser as an object URL and only its ref reaches the server; there is no Storage bucket or public base URL for a link a Supplier could open (a localhost link in a WhatsApp message would mislead). So the claim keeps the backend's "I will send a photo in a separate message", and the Owner's note says "no photo link in the demo (sample photos are not kept as files): send the photo from your phone". A real store passes `photoLink: (ref) => photos.link(ref, { days: 7 })`.
- **Missing POS days in the demo:** the sample bakery has every day up to yesterday, so the list is empty there; tested only for that case at the seam.

## Backend gaps
- `demo-bakery` `DEMO_PHOTOS["cream-label.jpg"].date_text_seen` is "EXP 06/12/2026" while the drawn label says "EXP 06/12/26"; screens overrides it (`SAMPLE_READINGS` in `screens/index.ts`). The backend session can fix the seed and the override can go.
- No API to replace a receipt that changed in the POS (`changedReceipts`): the Owner is told, and can only check those sales by hand.

## Still open on the frontend side
- Camera photos are not saved with `photos.save` during receiving (screens passes the sample/camera name as the photo's `ref`), so even a real store has no kept photo to link yet. Needs a photo store chosen for the real deployment (Supabase Storage) first.
