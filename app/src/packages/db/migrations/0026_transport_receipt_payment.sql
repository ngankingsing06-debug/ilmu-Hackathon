-- After the Owner's Yes (ticket real-shop/07, ADR-0008, ADR-0012, pic/stockvia-shop-5-negotiation.png 26–27,
-- pic/stockvia-shop-4-purchasing.png 19): transport is booked unless the Supplier delivers, the goods are
-- signed for ("Arrived as ordered / Differences", through close_delivery), and the Supplier is paid for what
-- was accepted. Owner only (ADR-0006): these rows carry prices, addresses and bank details. Staff get nothing
-- new except the order a Delivery belongs to.

-- Expiry only where it matters (spec "Data model additions"): butter asks for a date, moulds and boxes do
-- not. Default on (today's behaviour); setup turns it off for tools and packaging.
alter table ingredients add column needs_expiry boolean not null default true;
alter table ingredients add column usual_shelf_days integer check (usual_shelf_days between 1 and 3650);

create or replace function require_retail_expiry() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from ingredients i where i.id = new.ingredient_id and i.needs_expiry)
     and exists (select 1 from products where stock_item_id = new.ingredient_id) then
    raise exception 'Enter an expiry date for every accepted retail item that needs one';
  end if;
  return new;
end $$;
revoke all on function require_retail_expiry() from public;

-- Whether a Supplier brings the goods (most do: nothing is booked), and where a driver collects them if not.
alter table suppliers add column delivers boolean not null default true;
alter table suppliers add column pickup_address text check (length(pickup_address) between 1 and 300);
alter table suppliers add column pickup_lat numeric(9,6) check (pickup_lat between -90 and 90);
alter table suppliers add column pickup_lng numeric(9,6) check (pickup_lng between -180 and 180);

-- The order a Delivery brings, when it is known (booking-in from the order, or Staff receiving an expected
-- order). One Delivery per order: closing twice changes nothing, two people cannot book the same order in.
alter table deliveries add column purchase_order_id bigint references purchase_orders (id);
create unique index deliveries_one_per_order on deliveries (purchase_order_id) where purchase_order_id is not null;

-- Closing a Delivery receives its own order when it names one; otherwise, as before, the Supplier's earliest
-- open order whose every item it brought.
create or replace function receive_orders_on_delivery() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order bigint;
begin
  if new.purchase_order_id is not null then
    update purchase_orders set status = 'received' where id = new.purchase_order_id and status in ('confirmed', 'sent');
    return null;
  end if;
  select o.id into v_order
  from purchase_orders o
  where o.supplier_id = new.supplier_id and o.status in ('confirmed', 'sent')
    and not exists (select 1 from deliveries d where d.purchase_order_id = o.id)
    and exists (select 1 from purchase_order_lines pl where pl.order_id = o.id and pl.quantity > 0)
    and not exists (
      select 1 from purchase_order_lines pl
      where pl.order_id = o.id and pl.quantity > 0
        and not exists (select 1 from delivery_lines dl
                        where dl.delivery_id = new.id and dl.ingredient_id = pl.ingredient_id and dl.delivered_quantity > 0))
  order by o.deliver_on, o.id
  limit 1;
  if v_order is not null then
    update purchase_orders set status = 'received' where id = v_order;
  end if;
  return null;
end $$;
revoke all on function receive_orders_on_delivery() from public;

-- Transport for one order (screen 26).
--   not_needed  the Supplier delivers: nothing booked
--   waiting     automatic sending is off: booked when it is on again
--   booking     claimed: the carrier is being asked (no second booking can start)
--   to_book     the Owner books it by hand (`instructions`; the stand-in, or Lalamove refused with `reason`)
--   booked      Lalamove booked (`external_id`), or the Owner tapped Booked (`by_hand`)
--   picked_up / delivered / cancelled   from Lalamove's status webhooks (never backwards)
create table order_transport (
  order_id bigint primary key references purchase_orders (id),
  status text not null check (status in ('not_needed', 'waiting', 'booking', 'to_book', 'booked', 'picked_up', 'delivered', 'cancelled')),
  by_hand boolean not null default false,
  quotation_id text,
  price numeric(10,2) check (price >= 0),
  external_id text unique,
  share_link text,
  instructions text check (length(instructions) <= 1000),
  reason text check (length(reason) <= 500),
  pickup_at timestamptz,
  created_at timestamptz not null,
  booked_at timestamptz,
  updated_at timestamptz not null,
  check (status <> 'booked' or by_hand or external_id is not null)
);

-- Every transport webhook accepted, once (`event_id`): a repeated one changes nothing.
create table transport_events (
  event_id text primary key check (length(event_id) between 1 and 200),
  external_id text,
  event_type text,
  status text,
  at timestamptz not null,
  body_sha256 text not null,
  outcome text not null
);
create index transport_events_external_id_idx on transport_events (external_id);

-- Paying the Supplier for one order, once (unique order): accepted quantity × agreed price (screen 27).
--   waiting     automatic payment is off (stop switch): paid when it is on again
--   due         the Owner pays in the bank app and taps Paid (`instructions`), or Billplz refused (`reason`)
--   submitting  claimed: the Billplz call is being made (no second call can start)
--   submitted   Billplz took the Payment Order (`external_id`); its callback says when it completed
--   paid        done: by Billplz's callback, or the Owner's Paid
create table supplier_payments (
  id bigint generated always as identity primary key,
  order_id bigint not null unique references purchase_orders (id),
  amount numeric(12,2) not null check (amount >= 0),
  reference text not null check (length(reference) between 1 and 40),
  status text not null check (status in ('waiting', 'due', 'submitting', 'submitted', 'paid')),
  method text not null check (method in ('billplz', 'bank_app')),
  external_id text unique,
  instructions text check (length(instructions) <= 1000),
  reason text check (length(reason) <= 500),
  bank_reference text check (length(bank_reference) <= 60),
  created_at timestamptz not null,
  submitted_at timestamptz,
  paid_at timestamptz,
  check ((status = 'paid') = (paid_at is not null))
);

-- Every payout callback accepted, once (same body twice changes nothing).
create table payout_events (
  id bigint generated always as identity primary key,
  external_id text not null,
  status text not null,
  amount numeric(12,2),
  at timestamptz not null,
  body_sha256 text not null unique,
  outcome text not null
);
create index payout_events_external_id_idx on payout_events (external_id);

-- A Supplier's bank account, only for Billplz payouts (ADR-0012): stored only once payouts are on, the account
-- number encrypted (AES-256-GCM with a key the database never sees), shown as its last 4 digits.
create table supplier_bank_accounts (
  supplier_id bigint primary key references suppliers (id),
  bank_code text not null check (bank_code ~ '^[A-Z0-9]{4,11}$'),
  account_name text not null check (length(account_name) between 1 and 120),
  account_ciphertext text not null check (length(account_ciphertext) between 1 and 400),
  account_last4 text not null check (account_last4 ~ '^[0-9]{4}$'),
  saved_at timestamptz not null
);

grant select, insert, update on order_transport, supplier_payments to rotipilot_owner;
grant select, insert on transport_events, payout_events to rotipilot_owner;
grant select, insert, update, delete on supplier_bank_accounts to rotipilot_owner;
