-- Manual purchases (user 2026-12-08): the Owner picks the Supplier, the items and the quantities themselves, also
-- for an item the system suggests 0 of, without ILMU's suggestion, quote requests or the quote review.
-- Rules: skills/backend (identity ids, timestamptz, text + check for enums, every FK indexed, nothing granted to
-- PUBLIC). Owner only (ADR-0006): Staff get no grant, so Postgres refuses them.
--
-- A draft lives here, not in purchase_orders: tonight's suggested drafts there are remade every night, and a draft
-- must not count as on the way, to receive or to pay. Sending it on Telegram (after the message went out) or
-- recording it as already ordered makes the purchase order; this row then keeps what was agreed about arrival,
-- transport and payment, which the Owner may still fill in on the order's page.
create table manual_purchases (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id) on delete cascade,
  -- sending: claimed by one Send, the message is going out. failed: the channel refused it. unknown: no answer
  -- came back, so it may or may not have reached the Supplier; the Owner checks the conversation before resending.
  state text not null default 'draft' check (state in ('draft', 'sending', 'failed', 'unknown', 'placed')),
  placed_as text check (placed_as in ('telegram', 'recorded')),
  order_id bigint references purchase_orders (id) on delete cascade,
  -- Agreed with the Supplier, each optional ("to be confirmed" until filled in). Payment is the agreed way to pay;
  -- it never says the order is paid.
  expected_on date,
  transport text check (transport in ('supplier_delivers', 'self_pickup', 'lalamove', 'other')),
  payment text check (payment in ('bank_transfer', 'cash_on_delivery', 'credit_terms', 'ewallet', 'other')),
  note text check (note is null or length(note) between 1 and 500),
  failure text check (failure is null or length(failure) between 1 and 500),
  sending_since timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  constraint manual_purchases_placed_has_order check ((state = 'placed') = (order_id is not null)),
  constraint manual_purchases_placed_says_how check ((state = 'placed') = (placed_as is not null)),
  constraint manual_purchases_sending_since check ((state = 'sending') = (sending_since is not null))
);
create index manual_purchases_supplier_id_idx on manual_purchases (supplier_id);
create unique index manual_purchases_order_id_idx on manual_purchases (order_id) where order_id is not null;
create index manual_purchases_open_idx on manual_purchases (updated_at desc) where state <> 'placed';

-- One line per item. What the Owner typed is kept as typed (by stock unit, or by case with the case size at that
-- time), so the line's amount is exact; the purchase order's line is in stock units.
create table manual_purchase_lines (
  id bigint generated always as identity primary key,
  purchase_id bigint not null references manual_purchases (id) on delete cascade,
  ingredient_id bigint not null references ingredients (id) on delete cascade,
  entered_as text not null check (entered_as in ('unit', 'case')),
  entered_quantity numeric(12,3) not null check (entered_quantity > 0 and entered_quantity <= 100000),
  -- RM for one of what was entered: one stock unit, or one case.
  entered_price numeric(12,2) not null check (entered_price >= 0 and entered_price <= 1000000),
  -- Stock units in one case when entered by case; 1 when entered by stock unit.
  case_size numeric(12,3) not null check (case_size > 0),
  position integer not null check (position >= 0),
  constraint manual_purchase_lines_one_per_item unique (purchase_id, ingredient_id),
  constraint manual_purchase_lines_unit_has_no_case check (entered_as = 'case' or case_size = 1)
);
create index manual_purchase_lines_ingredient_id_idx on manual_purchase_lines (ingredient_id);

grant select, insert, update, delete on manual_purchases, manual_purchase_lines to rotipilot_owner;
