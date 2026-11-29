-- Planning (festive days) and purchasing (draft orders per Supplier). Owner only.

-- Days the Owner expects to sell more (or less): the forecast is multiplied by `factor`.
create table festive_days (
  day date primary key,
  name text not null,
  factor numeric(4,2) not null check (factor > 0)
);

-- Safety quantity the Owner wants on top of what the Bake Plan needs.
alter table ingredients add column buffer_quantity numeric(12,3) not null default 0 check (buffer_quantity >= 0);

create table purchase_orders (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id),
  needed_from date not null, -- first production day this order is for
  deliver_on date not null,
  status text not null default 'draft' check (status in ('draft', 'confirmed', 'sent', 'received', 'cancelled')),
  total numeric(12,2),
  -- The system records what is owed; it never moves money (ADR-0003).
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid', 'monthly_terms')),
  payment_due_on date,
  confirmed_at timestamptz
);
create index purchase_orders_supplier_id_idx on purchase_orders (supplier_id);

create table purchase_order_lines (
  id bigint generated always as identity primary key,
  order_id bigint not null references purchase_orders (id) on delete cascade,
  ingredient_id bigint not null references ingredients (id),
  quantity numeric(12,3) not null check (quantity >= 0),
  unit_price numeric(12,2),
  explanation text not null
);
create index purchase_order_lines_order_id_idx on purchase_order_lines (order_id);
create index purchase_order_lines_ingredient_id_idx on purchase_order_lines (ingredient_id);

grant select, insert, update, delete on festive_days, purchase_orders, purchase_order_lines to rotipilot_owner;
grant usage on all sequences in schema public to rotipilot_owner, rotipilot_staff;
-- Staff get nothing here: orders carry prices.
