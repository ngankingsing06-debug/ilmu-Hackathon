# Original plan (team discussion draft, provided by the user on 2026-11-28; original text kept, not modified)

Smart Ingredient Inspection, Stock Planning and Purchasing System for Restaurants

This system helps a restaurant owner answer three daily questions: How much of today's delivery can we actually use? How much food should the kitchen prepare for tomorrow's lunch and dinner? Once we account for what we already have, what do we still need to order?

## 1. Check ingredient quality when deliveries arrive
When a supplier delivers fresh produce, the system reads the ingredient type and expected quantity from the purchase order. A camera at the receiving station uses computer vision to check for visible issues such as mould, rotten patches or damaged vegetables. For ingredients sold by weight, a digital scale records the quantity.

For example, a restaurant orders 12 kg of tomatoes. The full order arrives, but some tomatoes show visible signs of spoilage. After the affected tomatoes are separated and weighed, the system records 12 kg delivered, 10 kg accepted and 2 kg rejected. Only the accepted 10 kg is added to the stock available for cooking. The owner can also send the supplier a photo and a record of the rejected quantity.

The camera checks the surfaces it can see. If an item is hidden or its condition is unclear, the system marks it for inspection before counting it as usable stock.

## 2. Automatically record sales, ingredient usage and remaining stock
During service, the system collects two kinds of information:
- Sales from the point-of-sale (POS) system. Each transaction records the dish, quantity and time of sale. For example, the system might record that the restaurant sold 40 portions of tomato and egg stir-fry at lunch and 25 at dinner. Staff only need to enter the order once, through their usual POS.
- Stock readings from cameras and scales. Cameras count packaged items, while scales track loose produce and ingredients in opened containers. If a chef moves a tray of tomatoes from the storeroom to the kitchen, the system updates its location. Any tomatoes left on the tray at closing still count as available stock.

At the end of the day, the owner can see what arrived, how much was rejected, which dishes sold, how much of each ingredient was used and how much remains. The kitchen staff do not need to carry out a manual closing stock count. The system can also compare expected usage from recipes with actual stock changes without deducting the same ingredients twice.

## 3. Generate a preparation plan and a purchasing list after closing
Once the restaurant closes its POS for the day, the system uses today's actual sales and remaining stock, together with recent trends and confirmed bookings, to generate two outputs.

| Output | How it works | Example |
|---|---|---|
| Preparation plan for the kitchen | Estimates portions of each dish for lunch and dinner from today's sales, the past 7–14 days and comparable days (e.g. previous Saturdays), then uses recipes to calculate ingredient quantities. | Expected 60 portions of tomato and egg stir-fry for lunch and 40 for dinner, 150 g tomatoes each → prepare 9 kg for lunch and 6 kg for dinner. |
| Purchasing list for the owner | Adds up ingredients needed across all dishes, includes an adjustable buffer, then deducts usable stock and deliveries already due before preparation begins. | Need 15 kg tomatoes + 1 kg buffer − 6 kg remaining − 2 kg due in the morning → order 8 kg. |

When the restaurant first starts using the system, it can use that day's actual figures as an initial estimate. As more records become available, it can account for patterns such as busier weekend lunches. The owner can see which figures led to each recommendation.

## 4. Let the owner adjust the list and confirm the purchase in one click
The purchasing list first appears as an editable draft. The owner can change an ingredient, quantity, supplier or delivery time and see the updated cost before confirming. For example, if the system recommends 8 kg of tomatoes but the owner has just accepted a large group booking, they can increase the order to 10 kg.

Once the owner selects Confirm Order and Pay, the system can:
1. Create the purchase orders. Group items by supplier and include the final quantities, prices and requested delivery times.
2. Contact each supplier. Send the order through a connected supplier platform, WhatsApp Business or email, and track whether the supplier has confirmed it.
3. Process payment. Pay through the connected payment service. For suppliers that bill monthly, record the amount owed and its due date.
4. Update the accounts. Record the amount paid, payment status and transaction reference. If payment fails, retain the existing order so the owner can retry without placing a duplicate order.

When the next delivery arrives, the system matches it to the original order. The owner can then see what was ordered, what was paid for, what arrived and how much was actually usable in one place.

## References
- Screenshot: a table of competition-winning entries compiled by the user (PetPoojaAI, SavEat, AuraQSR and others)
- Devpost ReStock: https://devpost.com/software/restock-v3pkq8 (the page refuses automated fetching and returns 403; its content was not read)
