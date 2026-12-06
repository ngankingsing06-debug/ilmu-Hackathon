-- Reorder numbers a shop can trust (ticket real-shop/08, spec M1a). Owner only: Staff and the customer page
-- get no grant on any of these (the Buy list carries buying decisions; uplifts are the Owner's answers).

-- Each POS import records the days its file covers (first to last sale day in the file). The forecast
-- counts a covered day without a sale of an item as 0; a covered day with no receipt at all is a closed
-- day and stays missing. "Based on sales to Tue": the projected stock starts after the last covered day.
create table pos_imports (
  id bigint generated always as identity primary key,
  imported_at timestamptz not null default now(),
  covers_from date not null,
  covers_to date not null,
  receipts integer not null check (receipts >= 0),
  lines integer not null check (lines >= 0),
  constraint pos_imports_range check (covers_from <= covers_to)
);
create index pos_imports_covers_to_idx on pos_imports (covers_to);
grant select, insert on pos_imports to rotipilot_owner;

-- The days between two orders to a Supplier, set at setup (default 7). The Buy list covers lead days
-- plus this cycle, replacing the fixed one review day.
alter table suppliers add column order_cycle_days integer not null default 7 check (order_cycle_days between 1 and 90);

-- A festive uplift for one product category (setup day 8): festive_days has one factor per day for
-- every product, so it cannot raise CNY jams while flour stays normal. `festival` names the season for
-- the Buy list's banner and the season buy ("CNY"); the season buy covers up to `to_day`.
create table festive_uplifts (
  id bigint generated always as identity primary key,
  festival text not null check (length(trim(festival)) between 1 and 40),
  category text not null check (length(trim(category)) between 1 and 100),
  from_day date not null,
  to_day date not null,
  factor numeric(4,2) not null check (factor > 0 and factor <= 20),
  constraint festive_uplifts_range check (from_day <= to_day),
  constraint festive_uplifts_once unique (festival, category, from_day)
);
create index festive_uplifts_to_day_idx on festive_uplifts (to_day);
grant select, insert, update, delete on festive_uplifts to rotipilot_owner;
