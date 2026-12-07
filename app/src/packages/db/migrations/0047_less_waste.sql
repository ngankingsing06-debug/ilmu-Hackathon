-- Less waste (ticket real-shop/20; design pic/stockvia-shop-9-trust-and-waste.png, screens 48–52). Rules:
-- skills/backend (identity ids, timestamptz, numeric money, text + check for enums, every FK indexed, nothing
-- granted to PUBLIC). Owner only (ADR-0006: costs and prices are the Owner's); Staff get no grant, their tasks
-- are read for them without amounts. The suggestions and prices are computed in code; the rules that must never
-- break are checked here again: nothing past its date is cleared, set or donated, and nothing goes below cost.

-- 1. A donation leaves the shelf as its own movement, out of the batch it names, never after the batch's date.
alter table stock_movements drop constraint stock_movements_kind_check;
alter table stock_movements drop constraint stock_movements_sign;
alter table stock_movements
  add constraint stock_movements_kind_check check (kind in ('received', 'consumed', 'waste', 'adjustment', 'sold', 'refunded', 'donated')),
  add constraint stock_movements_sign check (
    (kind in ('received', 'refunded') and quantity > 0)
    or (kind in ('consumed', 'waste', 'sold', 'donated') and quantity < 0)
    or (kind = 'adjustment' and quantity <> 0)
  ),
  add constraint stock_movements_donated_within_date check (
    kind <> 'donated' or (expiry_date is not null and (occurred_at at time zone 'Asia/Kuala_Lumpur')::date <= expiry_date)
  );

-- 2. Clearance sets (web-sets' exception): a near-date item with a partner may take more off than the Owner's
-- set limit, never below the two items' cost, and only through the near item's date.
alter table web_sets
  add column clearance boolean not null default false,
  add column items_cost numeric(12,2) check (items_cost is null or items_cost >= 0),
  add column sell_until date;
alter table web_sets drop constraint web_sets_discount_within_cap;
alter table web_sets
  add constraint web_sets_discount_within_cap check (clearance or discount_percent <= cap_percent),
  add constraint web_sets_clearance_never_below_cost check (
    not clearance or (items_cost is not null and sell_until is not null and price >= items_cost)
  ),
  add constraint web_sets_only_clearance_ends check (clearance or (items_cost is null and sell_until is null));

-- The customer page drops a clearance set by itself the day after its date (the columns are unchanged).
create or replace view web_sets_published as
  select s.id, a.name as item_a, b.name as item_b, s.items_total, s.price, s.items_total - s.price as saving,
         s.discount_percent, s.evidence_text, s.pos_key is not null as at_counter, s.published_at
  from web_sets s
  join products a on a.id = s.item_a
  join products b on b.id = s.item_b
  where s.unpublished_at is null
    and (s.sell_until is null or s.sell_until >= (now() at time zone 'Asia/Kuala_Lumpur')::date);

-- An online order cannot take a clearance set past its date, even from a cart filled before it ended.
create function refuse_ended_clearance_set() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from web_sets where id = new.set_id and sell_until < (now() at time zone 'Asia/Kuala_Lumpur')::date) then
    raise exception 'That set has ended';
  end if;
  return new;
end $$;
revoke all on function refuse_ended_clearance_set() from public;
create trigger online_order_lines_no_ended_clearance_set before insert on online_order_lines
for each row when (new.set_id is not null) execute function refuse_ended_clearance_set();

-- 3. The Owner's food bank, added once (name, WhatsApp typed by the Owner, days it needs before the date).
create table food_banks (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 1 and 100),
  whatsapp text check (whatsapp is null or whatsapp ~ '^\+?[0-9][0-9 -]{5,19}$'),
  lead_days integer not null default 2 check (lead_days between 0 and 14),
  added_at timestamptz not null
);
create unique index food_banks_one on food_banks ((true));
grant select, insert, update on food_banks to rotipilot_owner;

-- 4. What the Owner did for a near-date batch (one stock item, one expiry date): a clearance on every pack of
-- the date at one price, a clearance set, or a donation offered and then recorded. The forecast's expected left
-- is kept as it was when the first one started: "fewer thrown than expected" is counted against it.
create table waste_rescues (
  id bigint generated always as identity primary key,
  stock_item_id bigint not null references ingredients (id),
  product_id bigint not null references products (id),
  expiry_date date not null,
  kind text not null check (kind in ('clearance', 'set', 'donation')),
  started_at timestamptz not null,
  started_by text not null check (length(started_by) between 1 and 100),
  units_at_start numeric(12,3) not null check (units_at_start > 0),
  expected_left numeric(12,3) not null check (expected_left >= 0),
  rate_per_week numeric(12,3) not null check (rate_per_week >= 0),
  shelf_price numeric(12,2) not null check (shelf_price >= 0),
  unit_cost numeric(12,2) check (unit_cost is null or unit_cost >= 0),
  clearance_price numeric(12,2),
  pos_key text check (pos_key is null or (length(pos_key) between 1 and 40 and pos_key ~ '^[A-Za-z0-9][A-Za-z0-9 ._+/-]*$')),
  set_id bigint references web_sets (id),
  food_bank_id bigint references food_banks (id),
  offered numeric(12,3) check (offered is null or offered > 0),
  pickup_by timestamptz,
  -- The Owner's "Took N of M": 0 when nothing was collected (the batch goes back on the list).
  taken numeric(12,3) check (taken is null or taken >= 0),
  recorded_at timestamptz,
  -- Staff: moved every pack of the date to the clearance basket, or handed the donation over.
  staff_done_at timestamptz,
  staff_done_by text check (staff_done_by is null or length(staff_done_by) between 1 and 100),
  constraint waste_rescues_within_date check ((started_at at time zone 'Asia/Kuala_Lumpur')::date <= expiry_date),
  constraint waste_rescues_clearance_above_cost check (
    kind <> 'clearance' or (clearance_price is not null and unit_cost is not null and clearance_price > unit_cost
      and clearance_price < shelf_price and pos_key is not null)
  ),
  constraint waste_rescues_set_named check (kind <> 'set' or set_id is not null),
  constraint waste_rescues_donation_offered check (
    kind <> 'donation' or (food_bank_id is not null and offered is not null and pickup_by is not null)
  ),
  constraint waste_rescues_taken_within_offer check (taken is null or (kind = 'donation' and taken <= offered and recorded_at is not null)),
  constraint waste_rescues_staff_done_together check ((staff_done_at is null) = (staff_done_by is null))
);
create index waste_rescues_stock_item_idx on waste_rescues (stock_item_id, expiry_date);
create index waste_rescues_product_id_idx on waste_rescues (product_id);
create index waste_rescues_set_id_idx on waste_rescues (set_id);
create index waste_rescues_food_bank_id_idx on waste_rescues (food_bank_id);
-- One clearance and one set per batch; one donation waiting at a time (a smaller pickup puts the rest back).
create unique index waste_rescues_one_clearance on waste_rescues (stock_item_id, expiry_date, kind) where kind <> 'donation';
create unique index waste_rescues_one_open_donation on waste_rescues (stock_item_id, expiry_date) where kind = 'donation' and recorded_at is null;
grant select, insert, update on waste_rescues to rotipilot_owner;

-- 5. "Not now" on a batch: not offered again (it still shows when it passes its date, for Staff to pull).
create table waste_dismissals (
  stock_item_id bigint not null references ingredients (id),
  expiry_date date not null,
  dismissed_at timestamptz not null,
  primary key (stock_item_id, expiry_date)
);
grant select, insert on waste_dismissals to rotipilot_owner;
