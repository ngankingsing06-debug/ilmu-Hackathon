-- Monthly demand forecast and buy plan (result/demand-forecast/, 2026-12-07). Rules: skills/backend (identity ids,
-- timestamptz, numeric quantities, every FK indexed, nothing granted to PUBLIC). Owner only, like prices (ADR-0006):
-- what the shop expects to sell and buy is the Owner's.
--
-- The model runs outside the database (Python, on `npm run forecast -- export`) and its result is saved here by
-- `npm run forecast -- load`. Only the forecast is stored: what to buy is worked out when it is read, against the
-- stock ledger as it is then, so stock received or sold after the forecast still counts.

-- One forecast: what it saw and how it was made (the learned weights, the backtest it passed).
create table forecast_runs (
  id bigint generated always as identity primary key,
  made_at timestamptz not null default now(),
  -- The last day of sales the model saw.
  as_of date not null,
  source text not null check (length(source) between 1 and 200),
  method jsonb not null default '{}'::jsonb check (jsonb_typeof(method) = 'object'),
  backtest jsonb not null default '{}'::jsonb check (jsonb_typeof(backtest) = 'object')
);
create index forecast_runs_as_of_idx on forecast_runs (as_of);

-- One product and calendar month of a forecast, in the product's selling units.
create table forecast_lines (
  run_id bigint not null references forecast_runs (id) on delete cascade,
  product_id bigint not null references products (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  -- Middle of the forecast (retail + trade), and the retail part of it.
  p50 numeric(14,3) not null check (p50 >= 0),
  retail_p50 numeric(14,3) not null check (retail_p50 >= 0 and retail_p50 <= p50 + 0.001),
  -- Kept on the shelf against a forecast miss until the next delivery can come (lead days + order cycle).
  safety_stock numeric(14,3) not null check (safety_stock >= 0),
  -- Demand until the next delivery plus the safety stock: the first order of the month fills up to this.
  order_up_to numeric(14,3) not null check (order_up_to >= 0),
  service_level numeric(4,3) not null check (service_level > 0 and service_level < 1),
  why text not null check (length(why) between 1 and 500),
  primary key (run_id, product_id, month)
);
create index forecast_lines_product_id_idx on forecast_lines (product_id);
-- The newest run that covers a month: one step of this index.
create index forecast_lines_month_run_idx on forecast_lines (month, run_id desc);

grant select, insert, delete on forecast_runs, forecast_lines to rotipilot_owner;
