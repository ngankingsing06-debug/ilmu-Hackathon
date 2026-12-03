-- Add retail linkage while keeping Phase 1 products and production usable.
alter table products
  add column stock_item_id bigint unique references ingredients (id),
  add column stock_started_on date,
  add constraint products_stock_link_complete check ((stock_item_id is null) = (stock_started_on is null));

alter table stock_movements drop constraint stock_movements_kind_check;
alter table stock_movements drop constraint stock_movements_sign;
alter table stock_movements
  add column sale_line_id bigint unique references sales_lines (id),
  add constraint stock_movements_kind_check check (kind in ('received', 'consumed', 'waste', 'adjustment', 'sold')),
  add constraint stock_movements_sign check (
    (kind = 'received' and quantity > 0)
    or (kind in ('consumed', 'waste', 'sold') and quantity < 0)
    or (kind = 'adjustment' and quantity <> 0)
  ),
  add constraint stock_movements_sale_source check ((kind = 'sold') = (sale_line_id is not null));

-- Historical counts of sellable units offered, when known independently of POS sales.
create table retail_availability (
  product_id bigint not null references products (id),
  day date not null,
  available int not null check (available >= 0),
  primary key (product_id, day)
);
grant select, insert, update, delete on retail_availability to rotipilot_owner;

-- Keep the same receiving transaction and reject undated receipts for mapped food SKUs.
create function require_retail_expiry() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from products where stock_item_id = new.ingredient_id) then
    raise exception 'Enter an expiry date for every accepted retail item';
  end if;
  return new;
end $$;
revoke all on function require_retail_expiry() from public;

create trigger retail_receipt_requires_expiry before insert on stock_movements
for each row when (new.kind = 'received' and new.expiry_date is null)
execute function require_retail_expiry();
