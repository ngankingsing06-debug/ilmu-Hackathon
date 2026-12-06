-- The customer shop page with online payment off (ticket real-shop/11; spec "Customer shop (ADR-0011)",
-- "Customer shop tables", "Roles for the customer page"; grilling-log Q46, Q47, Q50): customers reserve for
-- pickup and pay at the counter, or take the shop's own delivery and pay at the door.
--
-- Rules: skills/backend (identity ids, timestamptz, numeric money, text + check for enums, every FK indexed,
-- nothing granted to PUBLIC, pinned search_path on every security definer function).
--
-- Who may do what (ADR-0006):
--   * rotipilot_customer_web (new): the customer page. No table grant at all. It reads the published sets view
--     and runs six functions: the shop's public facts, the catalogue with availability BANDS (never counts),
--     the door-delivery options for a postcode, placing an order, and reading or cancelling one order by the
--     hash of its private token. It cannot read costs, Suppliers, other customers or any other order.
--   * rotipilot_staff: no table grant either. The "Online" tab reads and acts through two functions; a
--     customer's name, phone and address come back only while the order is open.
--   * rotipilot_owner: reads everything here; changes settings, and ticks a door payment. Nobody can update
--     an order's status directly: every status change goes through online_order_event(), which follows the
--     transition table below and refuses anything not in it.
--
-- Time: every function takes the server's clock as p_now. Holds lapse by comparing timestamps with it, with
-- no job running; the customer never sends SQL or a time (the app does, ADR-0006's trust boundary).

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'rotipilot_customer_web') then
    create role rotipilot_customer_web nologin;
  end if;
  -- As 0010 does for the Owner and Staff roles: the connecting user switches to it per transaction.
  execute format('grant rotipilot_customer_web to %I', current_user);
end $$;
grant usage on schema public to rotipilot_customer_web;

-- ---------------------------------------------------------------------------------------------------------
-- The shop's own settings for the page. One row.
create table shop_settings (
  id smallint primary key default 1 check (id = 1),
  -- Off: pickup paid at the counter and the shop's own delivery paid at the door. On (ticket 12, once the
  -- shop's HitPay account is approved): courier and Lalamove delivery and online payment as well.
  online_payment_live boolean not null default false,
  -- Seller disclosures (Consumer Protection (Electronic Trade Transactions) Regulations 2012).
  business_name text not null default '' check (length(business_name) <= 120),
  registration_number text not null default '' check (length(registration_number) <= 40),
  address text not null default '' check (length(address) <= 300),
  phone text not null default '' check (length(phone) <= 30),
  -- The most of one item in one order (an item's own limit in web_products wins).
  line_limit integer not null default 20 check (line_limit between 1 and 999),
  -- A door order above this is confirmed by one Staff call before it goes on the run.
  door_call_above numeric(12,2) not null default 150 check (door_call_above >= 0),
  -- What the availability snapshot was computed from (day, last stock movement, last covered sales day):
  -- the page recomputes it when this changes.
  availability_basis text
);
insert into shop_settings (id) values (1);
grant select, update on shop_settings to rotipilot_owner;

-- Opening hours per weekday (0 = Sunday, as extract(dow)). No row: closed that day.
create table shop_hours (
  weekday smallint primary key check (weekday between 0 and 6),
  opens time not null,
  closes time not null,
  constraint shop_hours_order check (opens < closes)
);
grant select, insert, update, delete on shop_hours to rotipilot_owner;

-- The shop's own delivery area: postcode ranges with the Owner's flat fee.
create table delivery_zones (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) between 1 and 60),
  postcode_from text not null check (postcode_from ~ '^[0-9]{5}$'),
  postcode_to text not null check (postcode_to ~ '^[0-9]{5}$'),
  fee numeric(12,2) not null check (fee >= 0),
  constraint delivery_zones_range check (postcode_from <= postcode_to)
);
grant select, insert, update, delete on delivery_zones to rotipilot_owner;

-- The shop's delivery slots per weekday ("4-6 pm for orders before 2 pm").
create table delivery_slots (
  id bigint generated always as identity primary key,
  weekday smallint not null check (weekday between 0 and 6),
  starts time not null,
  ends time not null,
  order_by time not null,
  constraint delivery_slots_order check (starts < ends and order_by <= starts),
  constraint delivery_slots_once unique (weekday, starts)
);
grant select, insert, update, delete on delivery_slots to rotipilot_owner;

-- Which catalogue items are on the shop page (default: the items the shop manages, i.e. linked to stock).
-- The selling price is the product's own (from the POS product list); it is not copied here.
create table web_products (
  product_id bigint primary key references products (id),
  listed boolean not null default true,
  photo text check (photo is null or length(photo) <= 300),
  weight_grams integer check (weight_grams is null or weight_grams > 0),
  length_cm integer check (length_cm is null or length_cm > 0),
  chilled boolean not null default false,
  fragile boolean not null default false,
  line_limit integer check (line_limit is null or line_limit between 1 and 999)
);
grant select, insert, update, delete on web_products to rotipilot_owner;

-- The projected stock per item, computed in code (the ledger less the forecast sales since the last POS
-- import) with a buffer of one day's forecast. Reservations are NOT in it: they are subtracted live below.
-- Counts never leave the database for the customer page: it gets bands.
create table web_availability (
  product_id bigint primary key references products (id),
  projected numeric(12,3) not null,
  buffer numeric(12,3) not null check (buffer >= 0),
  -- "Back Thu": only from a Supplier order that was sent and has a delivery day.
  back_on date,
  computed_at timestamptz not null
);
grant select, insert, update, delete on web_availability to rotipilot_owner;

-- ---------------------------------------------------------------------------------------------------------
-- Orders.
create sequence online_order_number_seq start with 1041;

create table online_orders (
  id bigint generated always as identity primary key,
  order_number text not null unique check (order_number ~ '^SV-[0-9]{1,8}$'),
  kind text not null check (kind in ('pickup', 'door', 'delivery')),
  status text not null check (status in (
    'awaiting_payment', 'awaiting_payment_at_pickup', 'awaiting_payment_at_door', 'paid', 'packed', 'on_run',
    'handed_over', 'picked_up', 'not_home', 'cancelled', 'refunded_part', 'refunded')),
  -- sha256 of the order's private token (the token itself is only in the customer's link, after '#').
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  placed_at timestamptz not null,
  -- Held in Stockvia's count until then: closing time for a pickup, the end of the slot for a door order.
  hold_until timestamptz not null,
  -- All computed by the server from the catalogue; the browser's prices are never read.
  items_total numeric(12,2) not null check (items_total >= 0),
  saving numeric(12,2) not null default 0 check (saving >= 0),
  delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0),
  total numeric(12,2) not null check (total >= 0),
  zone_name text,
  slot_date date,
  slot_starts time,
  slot_ends time,
  -- A door order Staff confirm with one call before the run (over the limit, a first order, or "not home" before).
  needs_call boolean not null default false,
  call_reason text,
  called_at timestamptz,
  called_by text,
  -- Setting aside is a timestamp, not a status (spec).
  set_aside_at timestamptz,
  set_aside_by text,
  short_at timestamptz,
  short_note text check (short_note is null or length(short_note) <= 200),
  short_by text,
  out_at timestamptz,
  out_by text,
  -- How the money was taken in person. 'online' is only for orders paid on the gateway (ticket 12).
  tender text check (tender in ('cash', 'duitnow_at_counter', 'duitnow_at_door', 'card_at_counter', 'online')),
  paid_at timestamptz,
  paid_by text,
  rung_up_at timestamptz,
  rung_up_by text,
  closed_at timestamptz,
  cancel_reason text check (cancel_reason in ('customer', 'shop', 'no_show', 'not_home')),
  put_back_at timestamptz,
  put_back_by text,
  -- The Owner's tick of a DuitNow door payment against the bank app.
  door_ticked_at timestamptz,
  door_ticked_by text,
  constraint online_orders_total check (total = items_total + delivery_fee),
  constraint online_orders_door_slot check ((kind = 'door') = (slot_date is not null and slot_starts is not null and slot_ends is not null)),
  -- A cash pickup never carries the "online" tender, and nothing is rung up for an order nobody received.
  constraint online_orders_tender_by_kind check (
    tender is null
    or (kind = 'pickup' and tender in ('cash', 'duitnow_at_counter', 'card_at_counter'))
    or (kind = 'door' and tender in ('cash', 'duitnow_at_door'))
    or (kind = 'delivery' and tender = 'online')),
  constraint online_orders_rung_up_only_when_paid check (rung_up_at is null or (tender is not null and status not in ('not_home', 'cancelled')))
);
create index online_orders_status_idx on online_orders (status, hold_until);
create index online_orders_placed_at_idx on online_orders (placed_at);
grant select on online_orders to rotipilot_owner;
grant update (door_ticked_at, door_ticked_by) on online_orders to rotipilot_owner;

create table online_order_lines (
  id bigint generated always as identity primary key,
  order_id bigint not null references online_orders (id) on delete cascade,
  product_id bigint not null references products (id),
  quantity integer not null check (quantity > 0),
  -- The item's selling price when the order was placed.
  unit_price numeric(12,2) not null check (unit_price >= 0),
  -- The published set this line was bought in, if any (its discount is in the order's saving).
  set_id bigint references web_sets (id)
);
create index online_order_lines_order_id_idx on online_order_lines (order_id);
create index online_order_lines_product_id_idx on online_order_lines (product_id);
create index online_order_lines_set_id_idx on online_order_lines (set_id);
grant select on online_order_lines to rotipilot_owner;

-- The person, apart from the order, so the person can be deleted and the sale kept for stock and mining
-- (PDPA; spec "Personal data"). delete_after: 30 days after the order closes; the night job deletes.
create table online_customers (
  order_id bigint primary key references online_orders (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  phone text not null check (phone ~ '^60[0-9]{8,10}$'),
  postcode text check (postcode is null or postcode ~ '^[0-9]{5}$'),
  address text check (address is null or length(address) between 5 and 300),
  -- sha256 of the browser's shop cookie and of the IP: only for the order limits; deleted with the row.
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  delete_after timestamptz
);
create index online_customers_phone_idx on online_customers (phone);
create index online_customers_device_hash_idx on online_customers (device_hash);
create index online_customers_ip_hash_idx on online_customers (ip_hash);
create index online_customers_delete_after_idx on online_customers (delete_after) where delete_after is not null;
grant select on online_customers to rotipilot_owner;

-- Stock held for an order. Active while not released and not past expires_at (null: until released, i.e.
-- from handover until the POS import that contains the ring-up).
create table reservations (
  id bigint generated always as identity primary key,
  order_id bigint not null references online_orders (id) on delete cascade,
  product_id bigint not null references products (id),
  quantity numeric(12,3) not null check (quantity > 0),
  expires_at timestamptz,
  released_at timestamptz
);
create index reservations_order_id_idx on reservations (order_id);
create index reservations_product_id_idx on reservations (product_id) where released_at is null;
grant select on reservations to rotipilot_owner;

-- The status transition table (spec "Customer shop tables"): from, event, to, who. online_order_event()
-- refuses every event that is not a row here. Events that change no status are rows too (from = to), so
-- this one table says when each tap is allowed.
create table online_order_transitions (
  from_status text not null,
  event text not null,
  to_status text not null,
  who text not null check (who in ('customer', 'staff', 'system')),
  primary key (from_status, event, who)
);
insert into online_order_transitions (from_status, event, to_status, who) values
  ('awaiting_payment_at_pickup', 'cancel',        'cancelled',                  'customer'),
  ('awaiting_payment_at_pickup', 'lapse',         'cancelled',                  'system'),
  ('awaiting_payment_at_pickup', 'set_aside',     'awaiting_payment_at_pickup', 'staff'),
  ('awaiting_payment_at_pickup', 'short',         'awaiting_payment_at_pickup', 'staff'),
  ('awaiting_payment_at_pickup', 'hand_over',     'picked_up',                  'staff'),
  ('awaiting_payment_at_pickup', 'staff_cancel',  'cancelled',                  'staff'),
  ('awaiting_payment_at_door',   'cancel',        'cancelled',                  'customer'),
  ('awaiting_payment_at_door',   'lapse',         'cancelled',                  'system'),
  ('awaiting_payment_at_door',   'set_aside',     'awaiting_payment_at_door',   'staff'),
  ('awaiting_payment_at_door',   'short',         'awaiting_payment_at_door',   'staff'),
  ('awaiting_payment_at_door',   'call_confirmed','awaiting_payment_at_door',   'staff'),
  ('awaiting_payment_at_door',   'start_run',     'on_run',                     'staff'),
  ('awaiting_payment_at_door',   'staff_cancel',  'cancelled',                  'staff'),
  ('on_run',                     'paid',          'handed_over',                'staff'),
  ('on_run',                     'not_home',      'not_home',                   'staff'),
  ('handed_over',                'ring_up',       'handed_over',                'staff'),
  ('cancelled',                  'put_back',      'cancelled',                  'staff'),
  ('not_home',                   'put_back',      'not_home',                   'staff');
grant select on online_order_transitions to rotipilot_owner;

-- ---------------------------------------------------------------------------------------------------------
-- Helpers (not granted to anyone: only the functions below call them, as their owner).

-- "012-345 6789" → "60123456789"; null when it is not a Malaysian number.
create function online_phone(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when d ~ '^60[0-9]{8,10}$' then d when d ~ '^0[0-9]{8,10}$' then '6' || d else null end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x
$$;
revoke all on function online_phone(text) from public;

-- What is held per item at p_now: everything (held), and the part of it for orders nobody has paid for yet.
create function online_reserved(p_now timestamptz) returns table (product_id bigint, held numeric, unpaid numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select r.product_id, sum(r.quantity),
         coalesce(sum(r.quantity) filter (where o.status in ('awaiting_payment', 'awaiting_payment_at_pickup', 'awaiting_payment_at_door', 'on_run')), 0)
  from reservations r join online_orders o on o.id = r.order_id
  where r.released_at is null and (r.expires_at is null or r.expires_at > p_now)
  group by r.product_id
$$;
revoke all on function online_reserved(timestamptz) from public;
grant execute on function online_reserved(timestamptz) to rotipilot_owner;

-- A pickup order is held until closing time of the next opening day that still has 2 opening hours left
-- after p_now. null: no opening hours in the next 8 days.
create function online_pickup_hold(p_now timestamptz) returns timestamptz
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_day date := (p_now at time zone 'Asia/Kuala_Lumpur')::date;
  v_hours shop_hours%rowtype;
  v_opens timestamptz;
  v_closes timestamptz;
begin
  for i in 0..7 loop
    select * into v_hours from shop_hours where weekday = extract(dow from v_day + i)::int;
    if found then
      v_opens := ((v_day + i) + v_hours.opens) at time zone 'Asia/Kuala_Lumpur';
      v_closes := ((v_day + i) + v_hours.closes) at time zone 'Asia/Kuala_Lumpur';
      if v_closes - greatest(p_now, v_opens) >= interval '2 hours' then return v_closes; end if;
    end if;
  end loop;
  return null;
end $$;
revoke all on function online_pickup_hold(timestamptz) from public;
-- Public: it says only until when a pickup order placed now would be held.
grant execute on function online_pickup_hold(timestamptz) to rotipilot_customer_web;

-- The door-delivery slots still open at p_now: today's while its order-by time has not passed, then the
-- next delivery days. At most 6.
create function online_door_slots(p_now timestamptz) returns table (slot_date date, starts time, ends time)
language sql stable security definer set search_path = public, pg_temp as $$
  select d.day, s.starts, s.ends
  from generate_series(0, 7) g(i)
  cross join lateral (select (p_now at time zone 'Asia/Kuala_Lumpur')::date + g.i as day) d
  join delivery_slots s on s.weekday = extract(dow from d.day)::int
  where g.i > 0 or (p_now at time zone 'Asia/Kuala_Lumpur')::time <= s.order_by
  order by d.day, s.starts
  limit 6
$$;
revoke all on function online_door_slots(timestamptz) from public;

-- One order as the customer's page and the Staff tab read it. Never the address or phone for the customer;
-- for Staff the contact comes only while the order is open, and no unit price, only the amount to collect.
create function online_order_view(p_id bigint, p_now timestamptz, p_staff boolean) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  o online_orders%rowtype;
  v_lapsed boolean;
  v_status text;
  v_open boolean;
  v_lines jsonb;
  v_out jsonb;
begin
  select * into o from online_orders where id = p_id;
  if not found then return null; end if;
  v_lapsed := o.status in ('awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until <= p_now;
  v_status := case when v_lapsed then 'cancelled' else o.status end;
  v_open := v_status in ('awaiting_payment_at_pickup', 'awaiting_payment_at_door', 'on_run');
  select coalesce(jsonb_agg(
           case when p_staff
             then jsonb_build_object('name', p.name, 'quantity', l.quantity, 'posKey', s.pos_key)
             else jsonb_build_object('name', p.name, 'quantity', l.quantity, 'lineTotal', l.quantity * l.unit_price, 'inSet', l.set_id is not null)
           end order by l.id), '[]'::jsonb)
    into v_lines
  from online_order_lines l join products p on p.id = l.product_id left join web_sets s on s.id = l.set_id
  where l.order_id = o.id;
  v_out := jsonb_build_object(
    'orderNumber', o.order_number, 'kind', o.kind, 'status', v_status,
    'reason', case when v_lapsed then 'no_show' else o.cancel_reason end,
    'placedAt', o.placed_at, 'holdUntil', o.hold_until,
    'setAsideAt', o.set_aside_at, 'setAsideBy', o.set_aside_by,
    'shortAt', o.short_at, 'shortNote', o.short_note,
    'needsCall', o.needs_call, 'calledAt', o.called_at,
    'outAt', o.out_at, 'paidAt', o.paid_at, 'closedAt', case when v_lapsed then o.hold_until else o.closed_at end,
    'tender', o.tender, 'rungUpAt', o.rung_up_at,
    'slot', case when o.slot_date is null then null else jsonb_build_object('date', o.slot_date, 'starts', to_char(o.slot_starts, 'HH24:MI'), 'ends', to_char(o.slot_ends, 'HH24:MI')) end,
    'lines', v_lines,
    'deliveryFee', o.delivery_fee, 'total', o.total);
  if p_staff then
    v_out := v_out || jsonb_build_object(
      'tokenHash', o.token_hash, 'callReason', o.call_reason, 'zone', o.zone_name, 'putBackAt', o.put_back_at,
      'contact', (select case when v_open then jsonb_build_object('name', c.name, 'phone', c.phone, 'postcode', c.postcode, 'address', c.address) end
                  from online_customers c where c.order_id = o.id),
      'postcode', (select case when v_open then c.postcode end from online_customers c where c.order_id = o.id));
  else
    v_out := v_out || jsonb_build_object('itemsTotal', o.items_total, 'saving', o.saving);
  end if;
  return v_out;
end $$;
revoke all on function online_order_view(bigint, timestamptz, boolean) from public;

-- The one place an order changes. `p_who` is given by the wrapper that was called (grants decide who can
-- call which wrapper), `p_by` is the person's name for the timeline.
create function online_order_event(p_now timestamptz, p_order_id bigint, p_event text, p_who text, p_by text, p_payload jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o online_orders%rowtype;
  v_to text;
  v_tender text := p_payload ->> 'tender';
  v_item text := btrim(coalesce(p_payload ->> 'item', ''));
  v_closed timestamptz;
begin
  select * into o from online_orders where id = p_order_id for update;
  if not found then raise exception 'That order was not found'; end if;
  if p_event <> 'lapse' and o.status in ('awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until <= p_now then
    raise exception 'The hold on this order has ended';
  end if;
  select t.to_status into v_to from online_order_transitions t where t.from_status = o.status and t.event = p_event and t.who = p_who;
  if not found then raise exception 'This order cannot do that now'; end if;

  if p_event = 'set_aside' then
    update online_orders set set_aside_at = coalesce(set_aside_at, p_now), set_aside_by = coalesce(set_aside_by, p_by) where id = o.id;
  elsif p_event = 'short' then
    if not exists (select 1 from online_order_lines l join products p on p.id = l.product_id where l.order_id = o.id and p.name = v_item) then
      raise exception 'Choose the item that is short';
    end if;
    update online_orders set short_at = p_now, short_note = v_item, short_by = p_by where id = o.id;
  elsif p_event = 'call_confirmed' then
    update online_orders set called_at = coalesce(called_at, p_now), called_by = coalesce(called_by, p_by) where id = o.id;
  elsif p_event = 'start_run' then
    if o.needs_call and o.called_at is null then
      raise exception 'Call the customer to confirm this order before it goes on the run';
    end if;
    update online_orders set out_at = p_now, out_by = p_by where id = o.id;
    -- On the run the items stay held whatever the clock says, until the driver marks the stop.
    update reservations set expires_at = null where order_id = o.id and released_at is null;
  elsif p_event = 'hand_over' then
    if v_tender is null or v_tender not in ('cash', 'duitnow_at_counter', 'card_at_counter') then
      raise exception 'Choose how the customer paid: cash, DuitNow or card';
    end if;
    if coalesce(p_payload ->> 'rungUp', '') <> 'true' then
      raise exception 'Ring it up in the POS first, with how the customer paid';
    end if;
    update online_orders set tender = v_tender, paid_at = p_now, paid_by = p_by, rung_up_at = p_now, rung_up_by = p_by, closed_at = p_now where id = o.id;
    update reservations set expires_at = null where order_id = o.id and released_at is null;
    update online_customers set delete_after = p_now + interval '30 days' where order_id = o.id;
  elsif p_event = 'paid' then
    if v_tender is null or v_tender not in ('cash', 'duitnow_at_door') then
      raise exception 'Choose how the customer paid: cash or DuitNow';
    end if;
    update online_orders set tender = v_tender, paid_at = p_now, paid_by = p_by, closed_at = p_now where id = o.id;
    update online_customers set delete_after = p_now + interval '30 days' where order_id = o.id;
  elsif p_event = 'ring_up' then
    update online_orders set rung_up_at = coalesce(rung_up_at, p_now), rung_up_by = coalesce(rung_up_by, p_by) where id = o.id;
  elsif p_event in ('cancel', 'staff_cancel', 'lapse', 'not_home') then
    v_closed := case when p_event = 'lapse' then o.hold_until else p_now end;
    update online_orders
      set closed_at = v_closed,
          cancel_reason = case p_event when 'cancel' then 'customer' when 'staff_cancel' then 'shop' when 'lapse' then 'no_show' else 'not_home' end
      where id = o.id;
    -- The hold is released: the items count as on the shelf again, and no POS line is expected.
    update reservations set released_at = v_closed where order_id = o.id and released_at is null;
    update online_customers set delete_after = v_closed + interval '30 days' where order_id = o.id;
  elsif p_event = 'put_back' then
    update online_orders set put_back_at = coalesce(put_back_at, p_now), put_back_by = coalesce(put_back_by, p_by) where id = o.id;
  else
    raise exception 'This order cannot do that now';
  end if;
  update online_orders set status = v_to where id = o.id;
end $$;
revoke all on function online_order_event(timestamptz, bigint, text, text, text, jsonb) from public;

-- ---------------------------------------------------------------------------------------------------------
-- The customer page's functions.

-- The shop's public facts: the seller disclosures, opening hours, the delivery area, fees and slots.
create function web_shop() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'onlinePaymentLive', s.online_payment_live,
    'businessName', s.business_name, 'registrationNumber', s.registration_number, 'address', s.address, 'phone', s.phone,
    'lineLimit', s.line_limit,
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opens', to_char(h.opens, 'HH24:MI'), 'closes', to_char(h.closes, 'HH24:MI')) order by h.weekday), '[]'::jsonb) from shop_hours h),
    'zones', (select coalesce(jsonb_agg(jsonb_build_object('name', z.name, 'from', z.postcode_from, 'to', z.postcode_to, 'fee', z.fee) order by z.postcode_from), '[]'::jsonb) from delivery_zones z),
    'slots', (select coalesce(jsonb_agg(jsonb_build_object('weekday', d.weekday, 'starts', to_char(d.starts, 'HH24:MI'), 'ends', to_char(d.ends, 'HH24:MI'), 'orderBy', to_char(d.order_by, 'HH24:MI')) order by d.weekday, d.starts), '[]'::jsonb) from delivery_slots d))
  from shop_settings s where s.id = 1
$$;
revoke all on function web_shop() from public;
grant execute on function web_shop() to rotipilot_customer_web, rotipilot_owner, rotipilot_staff;

-- The shop page's items with an availability band, never a count:
--   in_stock · few (about a day's sales or less above the buffer) · same_day (a chilled item that can be
--   ordered) · back (out, with a sent Supplier order's delivery day) · out.
create function web_catalogue(p_now timestamptz)
returns table (product_id bigint, name text, category text, price numeric, photo text, chilled boolean, band text, back_on date)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, p.name, p.category, p.price, w.photo, w.chilled,
         case
           when a.product_id is null or floor(a.projected - a.buffer - coalesce(r.held, 0)) < 1
             then case when a.back_on is not null and a.back_on >= (p_now at time zone 'Asia/Kuala_Lumpur')::date then 'back' else 'out' end
           when w.chilled then 'same_day'
           when floor(a.projected - a.buffer - coalesce(r.held, 0)) <= greatest(a.buffer, 2) then 'few'
           else 'in_stock'
         end,
         case when a.back_on >= (p_now at time zone 'Asia/Kuala_Lumpur')::date then a.back_on end
  from web_products w
  join products p on p.id = w.product_id
  left join web_availability a on a.product_id = w.product_id
  left join online_reserved(p_now) r on r.product_id = w.product_id
  where w.listed and p.price > 0
  order by p.category nulls last, p.name
$$;
revoke all on function web_catalogue(timestamptz) from public;
grant execute on function web_catalogue(timestamptz) to rotipilot_customer_web, rotipilot_owner;

-- The shop's own delivery for a postcode: the zone's fee and the open slots; null outside the area.
create function web_delivery_options(p_now timestamptz, p_postcode text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'zone', z.name, 'fee', z.fee,
    'slots', (select coalesce(jsonb_agg(jsonb_build_object('date', s.slot_date, 'starts', to_char(s.starts, 'HH24:MI'), 'ends', to_char(s.ends, 'HH24:MI')) order by s.slot_date, s.starts), '[]'::jsonb)
              from online_door_slots(p_now) s))
  from delivery_zones z
  where p_postcode ~ '^[0-9]{5}$' and p_postcode between z.postcode_from and z.postcode_to
  order by z.fee, z.id
  limit 1
$$;
revoke all on function web_delivery_options(timestamptz, text) from public;
grant execute on function web_delivery_options(timestamptz, text) to rotipilot_customer_web, rotipilot_owner;

-- Placing an order. Every price comes from the catalogue and the published sets here; whatever price the
-- browser sent is not read. Availability, the per-line limit, the cap on unpaid holds and the order limits
-- per phone, device and IP are all checked here, one order at a time.
--   p_cart:     {"items": [{"productId": 12, "quantity": 2}], "sets": [{"setId": 3, "quantity": 1}]}
--   p_customer: {"name": "...", "phone": "..."}
--   p_door:     {"postcode": "47301", "address": "...", "slotDate": "2026-12-07", "slotStarts": "16:00"} (door only)
create function place_online_order(
  p_now timestamptz, p_kind text, p_cart jsonb, p_customer jsonb, p_door jsonb, p_token_hash text, p_device text, p_ip text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_settings shop_settings%rowtype;
  v_name text := btrim(coalesce(p_customer ->> 'name', ''));
  v_phone text := online_phone(p_customer ->> 'phone');
  v_entry record;
  v_product record;
  v_set web_sets%rowtype;
  v_a record;
  v_b record;
  v_need record;
  v_products bigint[] := '{}';
  v_quantities integer[] := '{}';
  v_prices numeric[] := '{}';
  v_sets bigint[] := '{}';
  v_qty integer;
  v_items_total numeric(12,2) := 0;
  v_full numeric(12,2) := 0;
  v_fee numeric(12,2) := 0;
  v_zone delivery_zones%rowtype;
  v_slot_date date;
  v_slot_starts time;
  v_slot_ends time;
  v_zone_name text;
  v_hold timestamptz;
  v_needs_call boolean := false;
  v_call_reason text;
  v_postcode text;
  v_address text;
  v_projected numeric;
  v_buffer numeric;
  v_held numeric;
  v_unpaid numeric;
  v_available numeric;
  v_limit integer;
  v_order_id bigint;
  v_number text;
  v_units integer := 0;
begin
  perform pg_advisory_xact_lock(72640011);
  select * into v_settings from shop_settings where id = 1;
  if p_kind is null or p_kind not in ('pickup', 'door') then
    raise exception 'Only pickup and the shop''s own delivery can be ordered now';
  end if;
  if length(v_name) not between 1 and 80 then raise exception 'Enter your name'; end if;
  if v_phone is null then raise exception 'Enter a Malaysian phone number, like 012-345 6789'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_device is null or p_device !~ '^[0-9a-f]{64}$' or p_ip is null or p_ip !~ '^[0-9a-f]{64}$' then
    raise exception 'That order cannot be placed from this page. Open the shop page again.';
  end if;

  -- Order limits (spec "Abuse"): 5 an hour per phone, device and IP; one open pickup per phone and device;
  -- one open door order per phone.
  if (select count(*) from online_orders o join online_customers c on c.order_id = o.id where o.placed_at > p_now - interval '1 hour' and c.phone = v_phone) >= 5
     or (select count(*) from online_orders o join online_customers c on c.order_id = o.id where o.placed_at > p_now - interval '1 hour' and c.device_hash = p_device) >= 5
     or (select count(*) from online_orders o join online_customers c on c.order_id = o.id where o.placed_at > p_now - interval '1 hour' and c.ip_hash = p_ip) >= 5 then
    raise exception 'Too many orders in the last hour. Try again later, or call the shop.';
  end if;
  if p_kind = 'pickup' and exists (
       select 1 from online_orders o join online_customers c on c.order_id = o.id
       where o.status = 'awaiting_payment_at_pickup' and o.hold_until > p_now and (c.phone = v_phone or c.device_hash = p_device)) then
    raise exception 'You already have an order waiting for pickup. Collect it or cancel it first.';
  end if;
  if p_kind = 'door' and exists (
       select 1 from online_orders o join online_customers c on c.order_id = o.id
       where c.phone = v_phone and (o.status = 'on_run' or (o.status = 'awaiting_payment_at_door' and o.hold_until > p_now))) then
    raise exception 'You already have a delivery order with us. Wait for it or cancel it first.';
  end if;

  -- Single items.
  for v_entry in
    select e ->> 'productId' as product, e ->> 'quantity' as quantity
    from jsonb_array_elements(case when jsonb_typeof(p_cart -> 'items') = 'array' then p_cart -> 'items' else '[]'::jsonb end) e
  loop
    if v_entry.product is null or v_entry.product !~ '^[0-9]{1,15}$' or v_entry.quantity is null or v_entry.quantity !~ '^[0-9]{1,6}$' then
      raise exception 'That cart cannot be read. Open the shop page again.';
    end if;
    select p.id, p.name, p.price, coalesce(w.line_limit, v_settings.line_limit) as line_limit into v_product
    from web_products w join products p on p.id = w.product_id
    where w.listed and p.price > 0 and p.id = v_entry.product::bigint;
    if not found then raise exception 'An item in your cart is no longer on the shop page. Remove it and try again.'; end if;
    v_qty := v_entry.quantity::integer;
    if v_qty < 1 or v_qty > v_product.line_limit then
      raise exception 'One order can take at most % of %', v_product.line_limit, v_product.name;
    end if;
    v_products := v_products || v_product.id;
    v_quantities := v_quantities || v_qty;
    v_prices := v_prices || v_product.price;
    v_sets := v_sets || null::bigint;
    v_items_total := v_items_total + v_qty * v_product.price;
    v_full := v_full + v_qty * v_product.price;
  end loop;

  -- Published sets: both items at the set's price. In person a set needs its POS key (Staff ring it up).
  for v_entry in
    select e ->> 'setId' as set_id, e ->> 'quantity' as quantity
    from jsonb_array_elements(case when jsonb_typeof(p_cart -> 'sets') = 'array' then p_cart -> 'sets' else '[]'::jsonb end) e
  loop
    if v_entry.set_id is null or v_entry.set_id !~ '^[0-9]{1,15}$' or v_entry.quantity is null or v_entry.quantity !~ '^[0-9]{1,6}$' then
      raise exception 'That cart cannot be read. Open the shop page again.';
    end if;
    select * into v_set from web_sets where id = v_entry.set_id::bigint and unpublished_at is null;
    if not found then raise exception 'A set in your cart is no longer offered. Remove it and try again.'; end if;
    if v_set.pos_key is null then raise exception 'That set can only be bought with online payment, which is not open yet'; end if;
    select p.id, p.name, p.price into v_a from web_products w join products p on p.id = w.product_id where w.listed and p.price > 0 and p.id = v_set.item_a;
    if not found then raise exception 'A set in your cart is no longer offered. Remove it and try again.'; end if;
    select p.id, p.name, p.price into v_b from web_products w join products p on p.id = w.product_id where w.listed and p.price > 0 and p.id = v_set.item_b;
    if not found then raise exception 'A set in your cart is no longer offered. Remove it and try again.'; end if;
    v_qty := v_entry.quantity::integer;
    if v_qty < 1 or v_qty > v_settings.line_limit then
      raise exception 'One order can take at most % of %', v_settings.line_limit, v_a.name || ' + ' || v_b.name;
    end if;
    v_products := v_products || v_a.id || v_b.id;
    v_quantities := v_quantities || v_qty || v_qty;
    v_prices := v_prices || v_a.price || v_b.price;
    v_sets := v_sets || v_set.id || v_set.id;
    -- Never more than the two items cost today, whatever the set's stored price.
    v_items_total := v_items_total + v_qty * least(v_set.price, v_a.price + v_b.price);
    v_full := v_full + v_qty * (v_a.price + v_b.price);
  end loop;
  if cardinality(v_products) = 0 then raise exception 'Your cart is empty'; end if;

  -- Availability per item (an item may be in the cart alone and inside a set): above the buffer after what
  -- is already held, and unpaid holds never above half of what the shop can sell online.
  for v_need in
    select t.product_id, sum(t.quantity)::integer as quantity
    from unnest(v_products, v_quantities) as t(product_id, quantity) group by t.product_id
  loop
    select p.name, a.projected, a.buffer, coalesce(w.line_limit, v_settings.line_limit) as line_limit into v_product
    from products p join web_products w on w.product_id = p.id left join web_availability a on a.product_id = p.id
    where p.id = v_need.product_id;
    if v_need.quantity > v_product.line_limit then
      raise exception 'One order can take at most % of %', v_product.line_limit, v_product.name;
    end if;
    select coalesce(sum(r.held), 0), coalesce(sum(r.unpaid), 0) into v_held, v_unpaid from online_reserved(p_now) r where r.product_id = v_need.product_id;
    v_projected := v_product.projected;
    v_buffer := v_product.buffer;
    v_available := floor(v_projected - v_buffer - v_held);
    if v_projected is null or v_available < 1 then
      raise exception '% cannot be ordered online right now. Remove it, or call the shop.', v_product.name;
    end if;
    if v_need.quantity > v_available or v_unpaid + v_need.quantity > ceil((v_projected - v_buffer - (v_held - v_unpaid)) * 0.5) then
      raise exception 'We cannot hold that many of % online. Try fewer, or call the shop.', v_product.name;
    end if;
    v_units := v_units + v_need.quantity;
  end loop;

  if p_kind = 'door' then
    v_postcode := btrim(coalesce(p_door ->> 'postcode', ''));
    v_address := btrim(coalesce(p_door ->> 'address', ''));
    if v_postcode !~ '^[0-9]{5}$' then raise exception 'Enter a 5-digit postcode'; end if;
    select * into v_zone from delivery_zones z where v_postcode between z.postcode_from and z.postcode_to order by z.fee, z.id limit 1;
    if not found then raise exception 'We do not deliver to that postcode. You can reserve for pickup instead.'; end if;
    if length(v_address) not between 5 and 300 then raise exception 'Enter the delivery address'; end if;
    select s.slot_date, s.starts, s.ends into v_slot_date, v_slot_starts, v_slot_ends from online_door_slots(p_now) s
    where s.slot_date::text = p_door ->> 'slotDate' and to_char(s.starts, 'HH24:MI') = p_door ->> 'slotStarts';
    if not found then raise exception 'That delivery time is no longer offered. Choose another.'; end if;
    v_fee := v_zone.fee;
    v_zone_name := v_zone.name;
    v_hold := (v_slot_date + v_slot_ends) at time zone 'Asia/Kuala_Lumpur';
    -- One Staff call before the run: a first door order from this phone, one after "not home", or a large one.
    if exists (select 1 from online_orders o join online_customers c on c.order_id = o.id where c.phone = v_phone and o.kind = 'door' and o.status = 'not_home') then
      v_needs_call := true; v_call_reason := 'not_home_before';
    elsif not exists (select 1 from online_orders o join online_customers c on c.order_id = o.id where c.phone = v_phone and o.kind = 'door' and o.status = 'handed_over') then
      v_needs_call := true; v_call_reason := 'first_order';
    elsif v_items_total + v_fee > v_settings.door_call_above then
      v_needs_call := true; v_call_reason := 'large_order';
    end if;
  else
    v_hold := online_pickup_hold(p_now);
    if v_hold is null then raise exception 'The shop is not taking pickup orders right now. Call the shop.'; end if;
  end if;

  v_number := 'SV-' || nextval('online_order_number_seq');
  insert into online_orders (order_number, kind, status, token_hash, placed_at, hold_until, items_total, saving, delivery_fee, total,
                             zone_name, slot_date, slot_starts, slot_ends, needs_call, call_reason)
  values (v_number, p_kind, case p_kind when 'pickup' then 'awaiting_payment_at_pickup' else 'awaiting_payment_at_door' end,
          p_token_hash, p_now, v_hold, v_items_total, v_full - v_items_total, v_fee, v_items_total + v_fee,
          v_zone_name, v_slot_date, v_slot_starts, v_slot_ends, v_needs_call, v_call_reason)
  returning id into v_order_id;
  insert into online_order_lines (order_id, product_id, quantity, unit_price, set_id)
    select v_order_id, t.product_id, t.quantity, t.price, t.set_id
    from unnest(v_products, v_quantities, v_prices, v_sets) with ordinality as t(product_id, quantity, price, set_id, n) order by t.n;
  insert into online_customers (order_id, name, phone, postcode, address, device_hash, ip_hash)
  values (v_order_id, v_name, v_phone, case when p_kind = 'door' then v_postcode end, case when p_kind = 'door' then v_address end, p_device, p_ip);
  insert into reservations (order_id, product_id, quantity, expires_at)
    select v_order_id, t.product_id, sum(t.quantity), v_hold
    from unnest(v_products, v_quantities) as t(product_id, quantity) group by t.product_id;

  return jsonb_build_object('orderNumber', v_number, 'kind', p_kind, 'total', v_items_total + v_fee, 'units', v_units,
                            'holdUntil', v_hold, 'needsCall', v_needs_call);
end $$;
revoke all on function place_online_order(timestamptz, text, jsonb, jsonb, jsonb, text, text, text) from public;
grant execute on function place_online_order(timestamptz, text, jsonb, jsonb, jsonb, text, text, text) to rotipilot_customer_web;

-- "My order": by the hash of the private token only. null for an unknown token.
create function web_order_status(p_now timestamptz, p_token_hash text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select online_order_view(o.id, p_now, false) from online_orders o where o.token_hash = p_token_hash
$$;
revoke all on function web_order_status(timestamptz, text) from public;
grant execute on function web_order_status(timestamptz, text) to rotipilot_customer_web;

-- "I can't come · cancel": the customer's own order, while it is still waiting.
create function cancel_online_order(p_now timestamptz, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint;
begin
  select id into v_id from online_orders where token_hash = p_token_hash;
  if not found then raise exception 'That order was not found'; end if;
  perform online_order_event(p_now, v_id, 'cancel', 'customer', 'Customer', '{}'::jsonb);
  return online_order_view(v_id, p_now, false);
end $$;
revoke all on function cancel_online_order(timestamptz, text) from public;
grant execute on function cancel_online_order(timestamptz, text) to rotipilot_customer_web;

-- ---------------------------------------------------------------------------------------------------------
-- Staff: the "Online" tab.

-- What Staff work on now: orders waiting (pickup, door), today's run, door orders to ring up on return, and
-- cancelled or not-home orders whose items were set aside and still have to go back on the shelf.
create function staff_online_orders(p_now timestamptz) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(online_order_view(o.id, p_now, true) order by o.placed_at, o.id), '[]'::jsonb)
  from online_orders o
  where (o.status in ('awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until > p_now)
     or o.status = 'on_run'
     or (o.status = 'handed_over' and o.rung_up_at is null)
     or (o.set_aside_at is not null and o.put_back_at is null
         and (o.status in ('cancelled', 'not_home') or (o.status in ('awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until <= p_now)))
     or (o.status = 'not_home' and o.put_back_at is null)
$$;
revoke all on function staff_online_orders(timestamptz) from public;
grant execute on function staff_online_orders(timestamptz) to rotipilot_staff, rotipilot_owner;

-- One Staff tap: set_aside, short {item}, hand_over {tender, rungUp}, call_confirmed, start_run,
-- paid {tender}, not_home, ring_up, staff_cancel, put_back. The transition table decides whether it may happen.
create function staff_online_event(p_now timestamptz, p_order text, p_event text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o online_orders%rowtype;
  v_by text := left(coalesce(nullif(btrim(current_setting('app.actor_name', true)), ''), 'Staff'), 100);
begin
  select * into o from online_orders where order_number = p_order;
  if not found then raise exception 'That order was not found'; end if;
  -- A hold that ended by the clock: the order is closed as a no-show first, so its items can be put back.
  if o.status in ('awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until <= p_now and p_event = 'put_back' then
    perform online_order_event(p_now, o.id, 'lapse', 'system', 'Stockvia', '{}'::jsonb);
  end if;
  perform online_order_event(p_now, o.id, p_event, 'staff', v_by, coalesce(p_payload, '{}'::jsonb));
  return online_order_view(o.id, p_now, true);
end $$;
revoke all on function staff_online_event(timestamptz, text, text, jsonb) from public;
grant execute on function staff_online_event(timestamptz, text, text, jsonb) to rotipilot_staff, rotipilot_owner;

-- ---------------------------------------------------------------------------------------------------------
-- The night job (run as the Owner's desk).

-- Orders whose hold ended are closed as no-shows (their items already stopped counting at that moment).
create function close_lapsed_online_orders(p_now timestamptz) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint;
  v_count integer := 0;
begin
  for v_id in select id from online_orders where status in ('awaiting_payment_at_pickup', 'awaiting_payment_at_door') and hold_until <= p_now order by id loop
    perform online_order_event(p_now, v_id, 'lapse', 'system', 'Stockvia', '{}'::jsonb);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function close_lapsed_online_orders(timestamptz) from public;
grant execute on function close_lapsed_online_orders(timestamptz) to rotipilot_owner;

-- Customer data goes 30 days after its order closed; the order and its lines stay, without the person.
create function delete_expired_online_customers(p_now timestamptz) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_count integer;
begin
  delete from online_customers where delete_after is not null and delete_after <= p_now;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function delete_expired_online_customers(timestamptz) from public;
grant execute on function delete_expired_online_customers(timestamptz) to rotipilot_owner;

-- The customer page reads live sets through ticket 10's view (items, price, saving, the evidence line).
grant select on web_sets_published to rotipilot_customer_web;

-- Supabase grants new functions and tables to its API roles by default: not these.
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on all tables in schema public from %I', api_role);
      execute format('revoke all on all sequences in schema public from %I', api_role);
      execute format('revoke all on all functions in schema public from %I', api_role);
    end if;
  end loop;
end $$;
