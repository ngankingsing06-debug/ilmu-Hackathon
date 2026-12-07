-- The trust ladder (ticket real-shop/19, ADR-0014, design pic/stockvia-shop-9-trust-and-waste.png 44–47 and 53).
-- Per Supplier, the agent earns ordering without the Owner's Yes: readings the Owner confirmed unchanged, in a
-- row; "Stockvia read it wrong" puts the Supplier back to 0; after 5 the Owner may allow the Supplier with one
-- tap. Rules: skills/backend (identity ids, timestamptz, text + check for enums, every FK indexed, nothing
-- granted to PUBLIC). Owner only, like every negotiation table (migration 0024): Staff get no grant.

-- One row per Supplier the ladder has touched (none: 0 in a row, not allowed).
create table supplier_trust (
  supplier_id bigint primary key references suppliers (id),
  -- Readings confirmed unchanged since the last "read wrong" (a delivery that matched its order counts too).
  in_a_row integer not null default 0 check (in_a_row between 0 and 100000),
  -- The Owner let Stockvia order from this Supplier without the Yes (only within both caps, best of the round).
  allowed boolean not null default false,
  allowed_at timestamptz,
  -- Orders Stockvia placed by itself since the last one the Owner said Yes to: every 5th asks the Yes again.
  orders_since_yes integer not null default 0 check (orders_since_yes between 0 and 4),
  -- The last delivery check of an order placed without the Yes.
  last_check_at timestamptz,
  last_check text check (last_check in ('matched', 'read_wrong', 'changed')),
  -- The last time the count went back to 0, and why ("cocoa 1 kg read wrong: RM 25.00, was RM 52.00").
  reset_at timestamptz,
  reset_reason text check (reset_reason is null or length(reset_reason) <= 500),
  check (not allowed or allowed_at is not null),
  check ((last_check is null) = (last_check_at is null))
);

-- The second cap: all of Stockvia's own orders in a week (Mon–Sun, Malaysia), across all Suppliers.
alter table agent_settings add column weekly_order_cap numeric(12,2) not null default 1500 check (weekly_order_cap > 0);

-- Who placed an order: the Owner (every Yes, every order before this ticket) or Stockvia by itself.
alter table purchase_orders add column placed_by text not null default 'owner' check (placed_by in ('owner', 'agent'));
-- The week's total of Stockvia's own orders, without reading every order.
create index purchase_orders_agent_week_idx on purchase_orders (confirmed_at) where placed_by = 'agent';

-- One reply is one reading: each Supplier's part of a round counts at most once on the ladder. `skipped`: the
-- Owner typed what Stockvia could not read, so there was no reading to confirm.
alter table round_suppliers add column counted text check (counted in ('confirmed', 'corrected', 'skipped'));

-- The delivery check of an order placed without the Yes, one row per line: what the Supplier wrote (W), what
-- Stockvia read and ordered (R) and the delivery note (D), side by side, and what the Owner decided.
create table delivery_checks (
  id bigint generated always as identity primary key,
  order_id bigint not null references purchase_orders (id),
  ingredient_id bigint not null references ingredients (id),
  -- RM per unit; `written` is null when the Supplier's words give no single price for it.
  written numeric(12,2) check (written is null or written > 0),
  ordered numeric(12,2) not null check (ordered > 0),
  delivered numeric(12,2) not null check (delivered > 0),
  ordered_quantity numeric(12,3) not null check (ordered_quantity >= 0),
  arrived_quantity numeric(12,3) not null check (arrived_quantity >= 0),
  verdict text not null check (verdict in ('matched', 'read_wrong', 'changed')),
  at timestamptz not null,
  unique (order_id, ingredient_id)
);
create index delivery_checks_ingredient_id_idx on delivery_checks (ingredient_id);

-- The stop switch on again: each waiting message is sent or cancelled by the Owner, never by itself. A cancelled
-- one is released (it waits no more) with no message: `released_at` and `cancelled_at` are set together.
alter table paused_messages add column cancelled_at timestamptz;
alter table paused_messages add constraint paused_messages_cancelled_check check (cancelled_at is null or (released_at is not null and message_id is null));

grant select, insert, update on supplier_trust to rotipilot_owner;
grant select, insert on delivery_checks to rotipilot_owner;
