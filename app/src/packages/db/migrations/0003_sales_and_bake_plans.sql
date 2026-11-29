-- POS Sales Receipts, Bake Plans, and consumption of ingredients by Recipe.

create table sales_receipts (
  id bigint generated always as identity primary key,
  pos_receipt_id text not null unique, -- the POS's own id: importing the same export twice does not double count
  sold_at timestamptz not null
);
create index sales_receipts_sold_at_idx on sales_receipts (sold_at);

create table sales_lines (
  id bigint generated always as identity primary key,
  receipt_id bigint not null references sales_receipts (id) on delete cascade,
  product_id bigint not null references products (id),
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0)
);
create index sales_lines_receipt_id_idx on sales_lines (receipt_id);
create index sales_lines_product_id_idx on sales_lines (product_id);

create table bake_plans (
  bake_date date not null,
  product_id bigint not null references products (id),
  planned_quantity integer not null check (planned_quantity >= 0),
  actual_quantity integer check (actual_quantity >= 0),
  reason text,
  confirmed_by text,
  confirmed_at timestamptz,
  primary key (bake_date, product_id)
);
create index bake_plans_product_id_idx on bake_plans (product_id);

-- A day's production of a product consumes each ingredient exactly once.
alter table stock_movements add column production_date date;
alter table stock_movements add column product_id bigint references products (id);
create index stock_movements_product_id_idx on stock_movements (product_id);
create unique index stock_movements_one_consumption_per_production
  on stock_movements (production_date, product_id, ingredient_id) where kind = 'consumed' and production_date is not null;

-- Bakers confirm production but may not read Recipes, so consumption runs as the definer:
-- Staff can make stock fall by Recipe without ever seeing a Recipe row.
create function consume_for_production(p_date date, p_at timestamptz) returns integer
language plpgsql security definer set search_path = public as $$
declare
  written integer;
begin
  insert into stock_movements (ingredient_id, quantity, kind, occurred_at, production_date, product_id, note)
  select r.ingredient_id, -(b.actual_quantity * r.quantity_per_unit), 'consumed', p_at, b.bake_date, b.product_id, 'production'
  from bake_plans b
  join recipes r on r.product_id = b.product_id
  where b.bake_date = p_date and b.actual_quantity > 0
  on conflict do nothing;
  get diagnostics written = row_count;
  return written;
end $$;
revoke all on function consume_for_production(date, timestamptz) from public;
grant execute on function consume_for_production(date, timestamptz) to rotipilot_owner, rotipilot_staff;

grant select, insert, update, delete on sales_receipts, sales_lines, bake_plans to rotipilot_owner;
grant select on sales_receipts, sales_lines, bake_plans to rotipilot_staff;
grant update (actual_quantity, confirmed_by, confirmed_at) on bake_plans to rotipilot_staff;
grant usage on all sequences in schema public to rotipilot_owner, rotipilot_staff;
