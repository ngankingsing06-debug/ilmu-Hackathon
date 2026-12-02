-- Retail (grilling-log Q37–Q38, .scratch/retail-pivot/spec.md), expand phase: the bakery tables stay
-- until the frontend has switched; retail is added beside them.

-- A product the shop sells points at the stock item that holds it (one to one).
alter table products add column ingredient_id bigint unique references ingredients (id);

-- How many days after an order a Supplier delivers (the Reorder list covers that, plus a day).
alter table suppliers add column lead_days integer not null default 1 check (lead_days between 0 and 60);

-- A POS sale takes the product off the shelf: one `sold` movement per Sales Receipt line, written once.
alter table stock_movements drop constraint stock_movements_kind_check;
alter table stock_movements add constraint stock_movements_kind_check
  check (kind in ('received', 'consumed', 'waste', 'adjustment', 'sold'));
alter table stock_movements drop constraint stock_movements_sign;
alter table stock_movements add constraint stock_movements_sign check (
  (kind = 'received' and quantity > 0)
  or (kind in ('consumed', 'waste', 'sold') and quantity < 0)
  or (kind = 'adjustment' and quantity <> 0)
);
alter table stock_movements add column sales_line_id bigint unique references sales_lines (id) on delete cascade;
