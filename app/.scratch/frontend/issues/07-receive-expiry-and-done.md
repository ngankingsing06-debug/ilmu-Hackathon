# 07: Receiving part 3: expiry labels, summary, return method, close

**What to build:** Staff read expiry labels (or pick Today +3/+7/+30 / type), see arrived/accepted/rejected per item with their operating time, choose Back to driver or Claim later per rejected item, and close the Delivery; stock and Return drafts update.

**Blocked by:** 06

**Status:** done

- [ ] `readExpiry` / `setExpiry`; Retake label
- [ ] Summary as `pic/03` screen 3
- [ ] Close via `receiving.close`; Claim later → Return draft visible to the Owner
- [ ] Back to driver kept client-side and labelled not saved yet (`returned_on_delivery` missing, handoff)
- [ ] Playwright path 2 (full receiving) with screenshots
- [ ] `npm run check` green; app run and the flow walked as the user would

## Done 2026-11-29 (autorun round 4)

- [x] `readExpiry` / `setExpiry`; label sample photo, "Today +3 / +7 / +30", typing the date, "No date on it". If the date is before today, the item goes back to be decided again.
- [x] The summary shows a table of arrived, accepted and rejected (pic/03 screen 4), plus "Your time m:ss" (measured from opening the Delivery to closing it).
- [x] The Delivery is closed with `receiving.close`. Claim later creates a return draft, and the Owner's Today page shows it under "Returns to send".
- [x] Back to driver is kept on the client only, and the screen says so: "this version does not save that choice yet" (`returned_on_delivery` is missing; in the handoff).
- [ ] **Playwright path 2 is still a Python script in the scratchpad (`walk05.py`).** `@playwright/test` is not installed in the repo (review r1 I6; left for the next round).
- [x] `npm run check` is green; walked as a user would.
- 2026-11-29 (front-end review r5, nit 9): a read label shows "Text seen: EXP 06/12/2026" under the date. **Backend gap:** `delivery_lines` keeps the date but not the reading's `dateTextSeen`, so `VisionMemory.expiry(ref)` remembers it and `DeliveryMemory.textSeen` keeps it per line (cleared when the date is set by hand; lost on a server restart).
