# 06: Receiving part 2: goods photos, item cards, Spot Check, Undo

**What to build:** Staff photograph goods and keep going while each item shows its own AI state; item cards show photo + numbered problem locations, pre-filled rejection for spoiled, equal buttons for Needs Inspection, one Spot Check that unlocks after opening the photo, Retake, Undo bar, fixed 72 px Next.

**Blocked by:** 05

**Status:** done

- [ ] Per-item state waiting/checking/done/failed with 15 s timeout → manual card
- [ ] Spot Check: one random fresh item per Delivery; Accept/Reject disabled until photo opened
- [ ] Decisions saved via `confirmLine`
- [ ] Backend gap noted: one-photo-per-item needs `inspectLine` (handoff); until then the demo uses one goods photo per Delivery and says so in the ticket
- [ ] `npm run check` green; app run and the flow walked as the user would

## Done 2026-11-29 (autorun round 4)

- [x] Each item has its own state: waiting, checking, ready or failed. If the AI has not answered within 15 s, the item becomes a manual card ("Check by hand"). A blurry sample turns into a "Please check" card.
- [x] Spot Check: one fresh-looking item per Delivery (picked as `deliveryId % count`). Accept and Reject unlock only after Staff open the photo.
- [x] Decisions are saved through `confirmLine` after the 6 s Undo (the shared `useUndoable` hook); Change reopens a decided item.
- [x] Spoiled items are pre-filled with the AI's count ("Reject 6"). There is also "Change count" and Retake, and Needs Inspection items get two equal buttons.
- [x] `npm run check` is green; walked as a user would.

**Gaps**
- **One goods photo per Delivery.** One photo per item needs `inspectLine` (in the handoff).
- **`delivery_lines` does not store the AI's count of defective items.** For now, `screens/lib/vision-memory.ts` remembers the Vision reading (backend gap).
- **No boxes on the photo.** There is a numbered list of defects; the schema has no coordinates, so "top row, 2nd from left" can only appear if the model writes it in `defects`.
- **The Spot Check "opened" state is not stored.** It lives only on the client (backend gap: `viewed_photo`).
