-- Core records of the bakery. Rules: skills/backend (bigint identity ids, numeric money,
-- text + check for enums, every FK indexed, RLS enabled + forced on owner-only data).

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'rotipilot_owner') then
    create role rotipilot_owner nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'rotipilot_staff') then
    create role rotipilot_staff nologin;
  end if;
end $$;

revoke all on schema public from public;
grant usage on schema public to rotipilot_owner, rotipilot_staff;

create table users (
  id bigint generated always as identity primary key,
  name text not null,
  role text not null check (role in ('owner', 'staff'))
);

create table suppliers (
  id bigint generated always as identity primary key,
  name text not null unique,
  whatsapp text not null check (whatsapp ~ '^[0-9]{8,15}$'),
  is_contract boolean not null default false,
  return_window_hours integer not null default 24 check (return_window_hours >= 0)
);

create table ingredients (
  id bigint generated always as identity primary key,
  name text not null unique,
  unit text not null check (unit in ('kg', 'l', 'pcs')),
  pack_size numeric(12,3) not null default 1 check (pack_size > 0),
  default_supplier_id bigint references suppliers (id)
);
create index ingredients_default_supplier_id_idx on ingredients (default_supplier_id);

create table products (
  id bigint generated always as identity primary key,
  name text not null unique,
  category text,
  price numeric(12,2) not null check (price >= 0)
);

-- Recipe: trade secret, Owner only (Q15, Q18).
create table recipes (
  product_id bigint not null references products (id) on delete cascade,
  ingredient_id bigint not null references ingredients (id),
  quantity_per_unit numeric(12,4) not null check (quantity_per_unit > 0),
  primary key (product_id, ingredient_id)
);
create index recipes_ingredient_id_idx on recipes (ingredient_id);

-- Prices quoted or paid per Supplier: Owner only.
create table supplier_prices (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id),
  ingredient_id bigint not null references ingredients (id),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  quoted_on date not null
);
create index supplier_prices_supplier_id_idx on supplier_prices (supplier_id);
create index supplier_prices_ingredient_id_idx on supplier_prices (ingredient_id);

-- Owner: everything.
grant select, insert, update, delete on users, suppliers, ingredients, products, recipes, supplier_prices to rotipilot_owner;
grant usage on all sequences in schema public to rotipilot_owner, rotipilot_staff;

-- Staff: what receiving and baking need, nothing about money or Recipes.
grant select on users, suppliers, ingredients, products to rotipilot_staff;
grant select on recipes to rotipilot_staff; -- rows hidden by RLS below

alter table recipes enable row level security;
alter table recipes force row level security;
create policy recipes_owner_only on recipes for all to rotipilot_owner using (true) with check (true);
