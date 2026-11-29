# 05: Receiving part 1: pick Delivery, invoice photo or skip, mismatches

**What to build:** Staff pick a Delivery, take or choose the invoice photo (or skip), see invoice vs order with amber mismatch rows and equal choice buttons, add an item, and Next unlocks only when every mismatch is chosen.

**Blocked by:** 02

**Status:** done

- [ ] Native `<input capture="environment">` + gallery input; demo shows sample photo grid (`pic/07` screen 2)
- [ ] Mismatch row amber with `!`, two equal 56 px buttons; Next disabled with reason text
- [ ] No prices on any Staff screen (existing no-price test covers it)
- [ ] Progress kept as Draft when leaving
- [ ] `npm run check` green; app run and the flow walked as the user would

## Done 2026-11-29 (autorun round 4)

- [x] Native camera input (`capture="environment"`) + gallery input; the demo also shows a sample photo grid (`pic/07` screen 2). The person's own photo stays in the browser; only a ref goes to the server, where the mock Vision reads it as unreadable, so it becomes a manual path (pic/07 "Use my camera" is still the user's decision).
- [x] The mismatch row is amber with "!"; there are two equal 56 px buttons ("6 l arrived" / "7 l arrived"); Next stays disabled, with a line of text saying what is missing.
- [x] No prices: the `screens` test serialises the Delivery and checks that it contains neither "price" nor "RM"; the walk found no "RM" on any Staff page.
- [x] The Draft is kept: the open Delivery lives in the database, and the choices are in the screens memory; the list shows "Draft · continue", and coming back resumes at the step where the person left off.
- [x] `npm run check` is green; the walk script `walk05.py` / `walk06.py` (in the scratchpad) ran end to end.

**Deviations and gaps**
- **"Deliveries expected today" is demo data inside `screens` (`lib/demo-deliveries.ts`).** The seed has no purchase order arriving today, and Staff may not read `purchase_orders`. Backend gap: a Staff-safe "expected today" view.
- **The arrived quantity Staff pick is held in screens memory until the item is decided, then saved via `confirmLine(deliveredQuantity)`.**
