# 09: Purchase suggestions and draft purchase orders

**What to build:** ingredient need = sum of planned production until the next delivery x Recipe; suggestion = need + buffer - usable stock - incoming, rounded up to pack size; grouped into one editable draft purchase order per Supplier with totals; payment status recorded (paid, unpaid, monthly terms + due date), no money moved.

**Blocked by:** 03, 07

**Status:** done (2026-11-28, npm run check green, mutation-checked)

- [x] Flour: need 38, buffer 5, stock 12, incoming 0 -> 31 kg -> 2 x 25 kg
- [x] Editing a quantity updates the order total
- [x] Lots expiring before use are not counted as usable
