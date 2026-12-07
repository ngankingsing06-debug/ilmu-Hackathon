-- The amount agreed for a purchase order's line (review 2026-12-08, D1). A manual purchase typed by the case
-- (3 cases at RM 100.01) keeps a unit price rounded to sen (RM 2.50 a piece), so what is owed after receiving,
-- worked out as accepted quantity x unit price, drifted from the agreed total (RM 300.00 instead of RM 300.03).
-- With the line's own amount, what is owed is that amount for the share accepted. Null on every other order:
-- they keep quantity x unit price.
alter table purchase_order_lines add column line_total numeric(12,2) check (line_total is null or line_total >= 0);
