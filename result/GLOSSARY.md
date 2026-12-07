# Bakery stock & purchasing

Helps a small bakery answer three questions: how much of today's delivery is usable, how much to bake tomorrow, and what still needs to be bought.

## Language

**Real User (真实用户)**:
A person outside the team who really uses this product in day-to-day business. At present this is the owner or the receiving person of one bakery.
_Avoid_: customer, test user

**Owner (店长)**:
The person in charge of the bakery, and the only one who can see Recipes and costs and confirm orders and Returns.
_Avoid_: boss, admin, user

**Recipe (配方)**:
How much of each ingredient one unit of a product uses. It is a trade secret: only the Owner can see it.
_Avoid_: cooking recipe, BOM

**Bake Plan (烘焙计划)**:
How many of each product to make on a given day, as suggested by the system the night before. Once the baker confirms it, it becomes that day's actual production.
_Avoid_: prep plan, production order

**Staff (店员)**:
The people in the shop who receive deliveries and make the bread. They log in with a PIN and cannot see Recipes or prices.
_Avoid_: employee, user

**Sell-out (售罄)**:
A product sells out before closing time. The time of the Sell-out is worked out from the last sale on the POS.
_Avoid_: out of stock, stockout

**Substitution (替代购买)**:
The product a customer wanted has had a Sell-out, so they buy another product of the same kind instead.
_Avoid_: switching, lost sale

**Waste (报废)**:
An ingredient or product that was already in stock but went bad or expired in the shop and was thrown away. Unlike a Return, a Waste is not charged back to the Supplier.
_Avoid_: shrinkage, bad goods

**Supplier (供应商)**:
A business that delivers ingredients to the bakery.
_Avoid_: seller, vendor

**Contract Supplier (合同价供应商)**:
A Supplier that has already agreed a fixed price with the bakery in advance. The system must not negotiate prices with it.
_Avoid_: long-term supplier, fixed vendor

**Delivery (送货批次)**:
One batch of goods that a Supplier brings to the shop on one occasion.
_Avoid_: order, stock purchase

**Inspection (验收)**:
Checking a Delivery item by item when it is received, and deciding for each item how much to accept and how much to reject.
_Avoid_: quality check, check

**Accepted Quantity (接受量) / Rejected Quantity (拒收量)**:
The quantity in a Delivery that passes Inspection and is counted as usable stock; and the quantity that fails Inspection and is returned or written off. The two add up to the quantity delivered.
_Avoid_: good goods, bad goods, passed quantity

**Return (退货)**:
A request to a Supplier to replace, refund or credit against the next payment goods found to be bad at Inspection (or on the day of the Delivery). It carries photos, the quantity, and the Delivery it belongs to.
_Avoid_: return order, complaint

**Sales Receipt (销售单)**:
One customer transaction on the POS, with line-by-line detail (which products, how many of each, and what time they were sold).
_Avoid_: bill (easily confused with the Supplier's invoice)

**Needs Inspection (待人工检查)**:
The state of an item the AI cannot see clearly or is not sure about. Until a person confirms it, it is not counted as usable stock.
_Avoid_: uncertain, suspicious

**AI Miss (AI 漏判)**:
The AI judges an item fresh, but the person doing the Inspection rejects it. This is the most serious error: it sends that ingredient back to item-by-item checking (see Calibration). The opposite case, where the AI judges an item spoiled and the person accepts it, is called an AI false alarm and is only recorded.
_Avoid_: wrong call, mistake

**Calibration (校准)**:
An ingredient must be checked item by item a set number of times (10 to start with), with no AI Miss, before Quick Confirm is allowed for it. It is counted per ingredient, not per day; a single AI Miss resets it to zero.
_Avoid_: trial period, learning period

**Quick Confirm (合并确认)**:
For a calibrated ingredient, the items the AI judges fresh and is confident about are grouped on one card and accepted in one go.
_Avoid_: accept all in one tap, bulk pass

**Spot Check (抽查)**:
For each Delivery, 1 item is picked at random from the items the AI judged fresh; the Accept / Reject buttons on its card cannot be pressed until a person has opened the large photo (P0). Once Quick Confirm is turned on (P1), the pick is made from the Quick Confirm group instead.
_Avoid_: re-check, random check

**Checked by hand (人工确认数)**:
The "N items checked by hand" on the Owner's Today: the number of line items, across all of today's Deliveries, for which a member of Staff pressed Accept / Reject themselves (or pressed accept on a Quick Confirm card). It is counted per line item, not per photo. Normally it equals the total number of line items received today; if it is lower, something went into stock without anyone confirming it, and that needs looking into.
_Avoid_: seen by hand, looked at by a person

**Overruled (推翻 AI)**:
The number of times a Staff member's decision was the opposite of the AI's suggestion: the AI judged an item fresh and it was Rejected, or the AI judged it spoiled and it was Accepted. Needs Inspection items have no suggestion, so they do not count; changing only the quantity (for example, the AI says 2 are bad and the Staff member changes it to 3) does not count either.
_Avoid_: changed the AI's answer, re-judged

**Extra Batch (加做)**:
An extra batch of a product made after the Bake Plan was confirmed. It is recorded as a new production record; the original planned numbers are not changed.
_Avoid_: restock, added plan

**Production Correction (产量更正)**:
The Owner corrects a production number that was confirmed but entered wrongly. A reason must be given; stock is adjusted by the difference × the Recipe, and the original number and the reason are both kept. It differs from an Extra Batch: an Extra Batch means an extra batch really was made, while a Production Correction fixes a number that was recorded wrongly.
_Avoid_: edit production, undo confirmation

**Demo Store (demo 店)**:
A separate store for judges and visitors to try out. All its data is made up and kept apart from the Real User's data.
_Avoid_: test store, sample store

**Customer (顾客)**:
A person who buys from the shop, in the shop or on the customer shop page. Has no account; online customers' name, phone and address are kept only until 30 days after their order closes.
_Avoid_: user, member (unless the POS records a member number)

**Online Order (网上订单)**:
An order placed on the customer shop page. With online payment it is paid only when HitPay confirms it (its signed webhook or a server-side status check, through `mark_paid`); this week the real shop takes pay-at-pickup orders, labelled "Not paid" for Staff.
_Avoid_: web sale, e-order

**Reservation (预留)**:
Stock held in Stockvia's count for an Online Order: 30 minutes while unpaid online, until closing time for a pickup order, then until the POS import that contains the order's ring-up, so a sale is counted once. The POS does not know about it; items are physically safe only after Staff tap "Set aside".
_Avoid_: hold (a hold is something waiting for the Owner's decision)

**Set (套装)**:
Items the Owner published together on the customer shop page from a strong basket rule, with an optional discount within the Owner's limit.
_Avoid_: bundle (a bundle is the shop's own POS bundle, which basket mining excludes)

**Shift Report (值班报告)**:
The top of the Owner home page: what the clerk read, prepared and held since the Owner last looked, the Owner's taps, and minutes saved against the Owner's own stated baseline. Built from the agent event log.
_Avoid_: dashboard, daily report

**Projected Stock (推算库存)**:
Stock as Stockvia believes it is now: the ledger as of the last POS import, minus the forecast sales since then, minus open reservations and online orders not yet seen in a POS import. Replaced by real numbers at each import.
_Avoid_: live stock, real-time stock

**Autonomy Ladder (信任阶梯)**:
Per Supplier, the count of replies read right in a row (one reply is one reading; it counts when the Owner says Yes to it unchanged, or a delivery matches the order). After 5, the Owner may allow that Supplier: Stockvia then orders the round's best offer from them without the Yes, inside the per-order limit and the weekly total, when nothing is held. "Stockvia read it wrong" puts the Supplier back to 0 (ADR-0010, amended by ADR-0014).
_Avoid_: auto mode

**Upload-only Link (只能上传的链接)**:
A revocable link for the POS computer that can only post a POS export and answer how many lines arrived; it cannot read anything.
_Avoid_: kiosk login, POS account

**Burden Account (负担账)**:
The weekly minutes the Owner spends with Stockvia, measured against their own stated baseline; capped at under 15 minutes a week and under half the baseline.
_Avoid_: time saved (unless measured)

**Pickup Code (取货码)**:
A 4-digit code on the customer's order page that Staff check before handing over a pickup order or leaving a door delivery.
_Avoid_: order number (which is sequential and guessable)

**Festival Kit (节日套装)**:
A set of shop products sized to bake one festival recipe in a given batch (for example "pineapple tarts, 100 pieces"), proposed by the AI from recipes found online, chosen or customised by the Owner, priced within the discount cap; customers can untick items they already have.
_Avoid_: recipe (a Recipe is the bakery's secret product formula), bundle (the shop's own POS bundle)

**Festival Calendar (节日日历)**:
The year's festivals with dates: lunar festivals computed, others from the official gazetted list, confirmed by the Owner once; drives kit suggestions and festival stock prediction.
On the Buy page (2026-12-07) the calendar is tracked once a week: ILMU picks the festivals a baking shop stocks for from Google's "Holidays in Malaysia" list and writes each card's name and line; code takes every date from that list (Mid-Autumn from the lunar calendar) and the Owner ticks "Date is right" on a new or moved one. Festival Kits still read the built-in calendar.

**Trade Order (批发单)**:
A bulk order from a business customer: many lines of 6–48 units each. Marked by the POS on only part of them; the forecast also counts a receipt with 16 or more lines, or 12–15 lines whose middle line quantity is 6 or more. About 84% of the sample shop's units, and the main source of forecast error: a few bulk orders a day, so one month can be 30% above the next by chance. Festival seasons bring more of them (about +22% in the Chinese New Year window on the sample shop), not the 2–6× that some retail items get.
_Avoid_: wholesale price (a trade order is about who buys, not the price list)

**Monthly Forecast (月度预测)**:
How much of each product the shop expects to sell in a calendar month (P50, the middle), retail and trade forecast separately and added, made by `result/demand-forecast/pipeline.py` and saved in the database as a forecast run.
_Avoid_: Bake Plan (one day, one product to bake), Buy list (one order)

**Safety Stock (安全库存)**:
Stock kept against a forecast miss until the next delivery can arrive (the Supplier's lead days + order cycle), sized for the item's service level (A items 95%, B 90%, C 80%) from past forecast errors of items like it, larger in festival months. It does not cover a whole month: the next order can correct.
_Avoid_: buffer (the ingredient's fixed `buffer_quantity` set by hand)

**Batch (批次)**:
One stock item with one expiry date, however many deliveries brought it. What a full-price sale came from is worked out first-expired-first-out; Waste and a Donation name their batch.
_Avoid_: lot (the ledger's word for one delivery line)

**Clearance (清货)**:
Every pack of a batch at one lower price, from 4 days before its date, always above what the shop paid (20% off, rounded up to 10 sen). Rung up on a CLR key the Owner adds in the POS; Staff move the packs to the clearance basket. A clearance set pairs the batch with an item bought with it and may pass the set limit, never cost (ADR-0015).
_Avoid_: markdown, discount, promotion

**Donation (捐赠)**:
A batch still within its date, with 3 or more days left, given to the Owner's food bank: Stockvia prepares the message, the Owner sends it from their own WhatsApp, Staff hand it over, the Owner records how many were taken. Never anything past its date.
_Avoid_: write-off

**Less waste (减少浪费)**:
The monthly card and ESG export of how many fewer packs were thrown away than the forecast expected (expected left on the date minus thrown), in kg and RM at what the shop paid, split by clearance, sets and donation. Clearance sales are shown apart and never counted whole; no CO2e without a cited factor.
_Avoid_: saved sales, profit saved

**Delivery Check (送货核对)**:
The Owner's check of a delivery against the Supplier's own words (ticket 19, design 53): what they wrote (W), what Stockvia read and ordered (R), and the delivery note (D). D = W but not R: Stockvia read it wrong, the Supplier goes back to 0 and the shop pays what they wrote. R = W but not D: the Supplier changed it or sent less, the count is kept. D = R: one more reading right. Pre-selected by these rules; the Owner confirms. Owner only.
_Avoid_: receiving check (that is the Staff's count on Receive)

**Weekly Total (每周上限)**:
The most all of Stockvia's own orders (those placed without the Yes) may come to in one week, Monday to Sunday in Malaysia, all Suppliers together; default RM 1,500, set in Limits. Over it, the order waits for "Yes, order anyway" (ADR-0014).
_Avoid_: budget
