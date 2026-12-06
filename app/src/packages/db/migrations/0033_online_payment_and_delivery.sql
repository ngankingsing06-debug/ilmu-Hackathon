-- Online payment and delivery options (ticket real-shop/12; spec "Customer shop (ADR-0011)": "Delivery options
-- (online payment on), decided entirely in code", "Payment (HitPay, hosted page; online payment on)"; ADR-0011).
-- Switched on by shop_settings.online_payment_live, which the Owner can turn on only after one test payment
-- went through (a check below) and while HitPay is connected (checked in code: the keys are not in the database).
--
-- Rules: skills/backend (identity ids, timestamptz, numeric money, text + check for enums, every FK indexed,
-- nothing granted to PUBLIC, pinned search_path on every security definer function).
--
-- Who may do what (ADR-0006):
--   * rotipilot_payments (new): used only by the HitPay webhook route and the payment status check. No table
--     grant. It runs mark_paid(), the ONLY path to 'paid', and the small helpers of those two routes.
--   * rotipilot_customer_web: places a delivery order from a quote the server fetched (the browser sends the
--     option's key, never a price), records the payment request the server created, reads its own pay link.
--   * rotipilot_staff: packs a paid order (rung up as "Online"), hands it to the rider or courier, marks short.
--   * rotipilot_owner: reads payments and their events, refunds (by tapping "Refunded" after doing it in HitPay
--     or the bank app), the test payment. Nobody can update an order's status directly (unchanged from 0031).

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'rotipilot_payments') then
    create role rotipilot_payments nologin;
  end if;
  -- As 0010 and 0031 do: the connecting user switches to it per transaction.
  execute format('grant rotipilot_payments to %I', current_user);
end $$;
grant usage on schema public to rotipilot_payments;

-- ---------------------------------------------------------------------------------------------------------
-- Settings.
alter table shop_settings
  -- Added to every carrier option's price, and the chilled packing fee (insulated bag and ice pack).
  add column handling_fee numeric(12,2) not null default 0 check (handling_fee >= 0),
  add column chilled_fee numeric(12,2) not null default 2.00 check (chilled_fee >= 0),
  -- FPX costs a flat RM 2.50: offered only from this basket total (HitPay pricing page, spec).
  add column fpx_from numeric(12,2) not null default 50 check (fpx_from >= 0),
  -- Set only by mark_paid() when the Owner's test payment is confirmed by HitPay.
  add column test_payment_passed_at timestamptz,
  add constraint shop_settings_live_after_test check (not online_payment_live or test_payment_passed_at is not null);
-- The Owner edits the page's settings, never the test payment's mark: column grants instead of the whole row.
revoke update on shop_settings from rotipilot_owner;
grant update (business_name, registration_number, address, phone, line_limit, door_call_above, availability_basis,
              online_payment_live, handling_fee, chilled_fee, fpx_from) on shop_settings to rotipilot_owner;

create or replace function web_shop() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'onlinePaymentLive', s.online_payment_live,
    'businessName', s.business_name, 'registrationNumber', s.registration_number, 'address', s.address, 'phone', s.phone,
    'lineLimit', s.line_limit,
    'handlingFee', s.handling_fee, 'chilledFee', s.chilled_fee, 'fpxFrom', s.fpx_from,
    'testPaymentPassedAt', s.test_payment_passed_at,
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opens', to_char(h.opens, 'HH24:MI'), 'closes', to_char(h.closes, 'HH24:MI')) order by h.weekday), '[]'::jsonb) from shop_hours h),
    'zones', (select coalesce(jsonb_agg(jsonb_build_object('name', z.name, 'from', z.postcode_from, 'to', z.postcode_to, 'fee', z.fee) order by z.postcode_from), '[]'::jsonb) from delivery_zones z),
    'slots', (select coalesce(jsonb_agg(jsonb_build_object('weekday', d.weekday, 'starts', to_char(d.starts, 'HH24:MI'), 'ends', to_char(d.ends, 'HH24:MI'), 'orderBy', to_char(d.order_by, 'HH24:MI')) order by d.weekday, d.starts), '[]'::jsonb) from delivery_slots d))
  from shop_settings s where s.id = 1
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Orders paid online and sent by a carrier (kind 'delivery').
alter table online_orders drop constraint online_orders_cancel_reason_check;
alter table online_orders add constraint online_orders_cancel_reason_check
  check (cancel_reason in ('customer', 'shop', 'no_show', 'not_home', 'unpaid'));
alter table online_orders
  -- The option the customer chose, as the server quoted it: carrier, service, prices, arrival, Lalamove quotation.
  add column delivery jsonb check (delivery is null or jsonb_typeof(delivery) = 'object'),
  -- How the customer paid on HitPay's page ('duitnow', 'fpx', 'card', ...): it decides how a refund is made.
  add column payment_method text check (payment_method is null or length(payment_method) <= 40),
  -- Something only the Owner can settle: paid but an item is short, paid for a cancelled order, a rider dearer than quoted.
  add column held_for_owner text check (held_for_owner in ('paid_item_short', 'paid_cancelled', 'rider_price_rose')),
  add column refund_due numeric(12,2) check (refund_due >= 0),
  add column refunded_at timestamptz,
  add column refunded_amount numeric(12,2) check (refunded_amount >= 0),
  add column refunded_by text,
  add column packed_at timestamptz,
  add column packed_by text,
  -- Lalamove's booking for this order: {orderId, shareLink, price, bookedAt}.
  add column rider jsonb check (rider is null or jsonb_typeof(rider) = 'object'),
  add column tracking text check (tracking is null or length(tracking) <= 60),
  add constraint online_orders_delivery_kind check ((kind = 'delivery') = (delivery is not null));

alter table online_customers
  add column lat numeric(9,6) check (lat is null or lat between -90 and 90),
  add column lng numeric(9,6) check (lng is null or lng between -180 and 180);

alter table online_order_transitions drop constraint online_order_transitions_who_check;
alter table online_order_transitions add constraint online_order_transitions_who_check
  check (who in ('customer', 'staff', 'system', 'gateway', 'owner'));
insert into online_order_transitions (from_status, event, to_status, who) values
  ('awaiting_payment', 'cancel',          'cancelled',   'customer'),
  ('awaiting_payment', 'lapse',           'cancelled',   'system'),
  ('awaiting_payment', 'payment_failed',  'cancelled',   'system'),
  -- Only mark_paid() acts as the gateway.
  ('awaiting_payment', 'paid_online',     'paid',        'gateway'),
  -- Paid after its 30 minutes lapsed (only an order cancelled for want of payment; checked below).
  ('cancelled',        'paid_online',     'paid',        'gateway'),
  ('paid',             'short',           'paid',        'staff'),
  ('packed',           'short',           'packed',      'staff'),
  ('paid',             'pack',            'packed',      'staff'),
  ('packed',           'rider_booked',    'packed',      'system'),
  ('packed',           'rider_held',      'packed',      'system'),
  ('packed',           'hand_to_carrier', 'handed_over', 'staff'),
  ('paid',             'refund_all',      'refunded',    'owner'),
  ('packed',           'refund_all',      'refunded',    'owner'),
  ('handed_over',      'refund_all',      'refunded',    'owner'),
  ('paid',             'refund_part',     'paid',        'owner'),
  ('packed',           'refund_part',     'packed',      'owner'),
  ('handed_over',      'refund_part',     'handed_over', 'owner'),
  ('refunded',         'put_back',        'refunded',    'staff');

-- ---------------------------------------------------------------------------------------------------------
-- Delivery quotes the server fetched and showed. The browser sends an option's key; the price comes from here.
create table delivery_quotes (
  id bigint generated always as identity primary key,
  option_key text not null unique check (option_key ~ '^[A-Za-z0-9_-]{16,64}$'),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  -- Only the browser that asked can order on it.
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  postcode text not null check (postcode ~ '^[0-9]{5}$'),
  -- What the cart was when it was quoted: an order whose cart became heavier, longer or chilled is quoted again.
  chilled boolean not null,
  weight_band numeric(8,3) not null check (weight_band > 0),
  longest_cm integer check (longest_cm is null or longest_cm > 0),
  -- The drop-off point Lalamove was quoted on (deleted with the quote, or copied to the customer row).
  lat numeric(9,6) check (lat is null or lat between -90 and 90),
  lng numeric(9,6) check (lng is null or lng between -180 and 180),
  fee numeric(12,2) not null check (fee >= 0),
  option jsonb not null check (jsonb_typeof(option) = 'object')
);
create index delivery_quotes_expires_at_idx on delivery_quotes (expires_at);
grant select on delivery_quotes to rotipilot_owner;

-- Quote requests per device and IP (spec "Quote abuse": at most 10 per 10 minutes each).
create table delivery_quote_asks (
  id bigint generated always as identity primary key,
  at timestamptz not null,
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$')
);
create index delivery_quote_asks_device_idx on delivery_quote_asks (device_hash, at);
create index delivery_quote_asks_ip_idx on delivery_quote_asks (ip_hash, at);

-- Carrier answers kept for a while (courier rates 6 hours per postcode and weight band; addresses looked up).
create table delivery_quote_cache (
  key text primary key check (key ~ '^[0-9a-f]{64}$'),
  answer jsonb not null,
  expires_at timestamptz not null
);
create index delivery_quote_cache_expires_at_idx on delivery_quote_cache (expires_at);

-- ---------------------------------------------------------------------------------------------------------
-- HitPay payment requests: one per order (or the Owner's test payment).
create table online_payments (
  id bigint generated always as identity primary key,
  request_id text not null unique check (length(request_id) between 1 and 100),
  purpose text not null check (purpose in ('order', 'test')),
  order_id bigint references online_orders (id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  url text not null check (length(url) between 1 and 1000),
  -- The return address carries a short-lived nonce (hashed here), not the order's status token.
  nonce_hash text not null check (nonce_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  payment_id text unique check (payment_id is null or length(payment_id) between 1 and 100),
  method text check (method is null or length(method) <= 40),
  paid_at timestamptz,
  -- The last status check against HitPay's API (at most one every 10 seconds per payment).
  checked_at timestamptz,
  constraint online_payments_purpose_order check ((purpose = 'order') = (order_id is not null)),
  constraint online_payments_completed check ((status = 'completed') = (paid_at is not null))
);
create index online_payments_order_id_idx on online_payments (order_id);
create index online_payments_nonce_hash_idx on online_payments (nonce_hash);
grant select on online_payments to rotipilot_owner;

-- Every verified notification or status answer that was not a plain repeat, with what it did. A mismatch is
-- held for the Owner here (seen_at: the Owner read it).
create table payment_events (
  id bigint generated always as identity primary key,
  at timestamptz not null,
  source text not null check (source in ('webhook', 'status')),
  request_id text check (request_id is null or length(request_id) <= 100),
  payment_id text check (payment_id is null or length(payment_id) <= 100),
  amount numeric(12,2),
  currency text check (currency is null or length(currency) <= 10),
  method text check (method is null or length(method) <= 40),
  outcome text not null check (outcome in ('paid', 'paid_item_short', 'paid_cancelled', 'test_passed', 'unknown_request', 'wrong_amount', 'wrong_currency', 'second_payment')),
  order_number text,
  seen_at timestamptz
);
create index payment_events_at_idx on payment_events (at);
grant select on payment_events to rotipilot_owner;
grant update (seen_at) on payment_events to rotipilot_owner;

-- Requests with an invalid signature are not stored one by one: one counter per hour (spec).
create table payment_bad_signatures (
  hour timestamptz primary key,
  count integer not null check (count > 0)
);
grant select on payment_bad_signatures to rotipilot_owner;

-- Status checks per IP (at most 30 per 10 minutes), so the route cannot amplify calls to HitPay.
create table payment_status_checks (
  id bigint generated always as identity primary key,
  at timestamptz not null,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$')
);
create index payment_status_checks_ip_idx on payment_status_checks (ip_hash, at);

-- ---------------------------------------------------------------------------------------------------------
-- One order as the customer's page and the Staff tab read it (0031's, with delivery, packing and refunds).
create or replace function online_order_view(p_id bigint, p_now timestamptz, p_staff boolean) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  o online_orders%rowtype;
  v_lapsed boolean;
  v_status text;
  v_open boolean;
  v_lines jsonb;
  v_out jsonb;
  v_delivery jsonb;
begin
  select * into o from online_orders where id = p_id;
  if not found then return null; end if;
  v_lapsed := o.status in ('awaiting_payment', 'awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until <= p_now;
  v_status := case when v_lapsed then 'cancelled' else o.status end;
  v_open := v_status in ('awaiting_payment', 'awaiting_payment_at_pickup', 'awaiting_payment_at_door', 'on_run', 'paid', 'packed');
  select coalesce(jsonb_agg(
           case when p_staff
             then jsonb_build_object('name', p.name, 'quantity', l.quantity, 'posKey', s.pos_key, 'chilled', coalesce(w.chilled, false))
             else jsonb_build_object('name', p.name, 'quantity', l.quantity, 'lineTotal', l.quantity * l.unit_price, 'inSet', l.set_id is not null)
           end order by l.id), '[]'::jsonb)
    into v_lines
  from online_order_lines l join products p on p.id = l.product_id left join web_sets s on s.id = l.set_id
  left join web_products w on w.product_id = l.product_id
  where l.order_id = o.id;
  -- What the page and Staff read of the chosen option: never Lalamove's quotation ids.
  v_delivery := case when o.delivery is null then null else jsonb_build_object(
    'kind', o.delivery ->> 'kind', 'carrier', o.delivery ->> 'carrier', 'service', o.delivery ->> 'service',
    'price', o.delivery -> 'price', 'chilled', coalesce((o.delivery ->> 'chilled')::boolean, false), 'arrives', o.delivery -> 'arrives') end;
  v_out := jsonb_build_object(
    'orderNumber', o.order_number, 'kind', o.kind, 'status', v_status,
    'reason', case when v_lapsed then (case when o.status = 'awaiting_payment' then 'unpaid' else 'no_show' end) else o.cancel_reason end,
    'placedAt', o.placed_at, 'holdUntil', o.hold_until,
    'setAsideAt', o.set_aside_at, 'setAsideBy', o.set_aside_by,
    'shortAt', o.short_at, 'shortNote', o.short_note,
    'needsCall', o.needs_call, 'calledAt', o.called_at,
    'outAt', o.out_at, 'paidAt', o.paid_at, 'closedAt', case when v_lapsed then o.hold_until else o.closed_at end,
    'tender', o.tender, 'rungUpAt', o.rung_up_at,
    'packedAt', o.packed_at, 'delivery', v_delivery, 'tracking', o.tracking,
    'riderLink', o.rider ->> 'shareLink',
    'slot', case when o.slot_date is null then null else jsonb_build_object('date', o.slot_date, 'starts', to_char(o.slot_starts, 'HH24:MI'), 'ends', to_char(o.slot_ends, 'HH24:MI')) end,
    'lines', v_lines,
    'deliveryFee', o.delivery_fee, 'total', o.total);
  if p_staff then
    v_out := v_out || jsonb_build_object(
      'tokenHash', o.token_hash, 'callReason', o.call_reason, 'zone', o.zone_name, 'putBackAt', o.put_back_at,
      'riderBooked', o.rider is not null, 'riderHeld', o.held_for_owner = 'rider_price_rose',
      'contact', (select case when v_open then jsonb_build_object('name', c.name, 'phone', c.phone, 'postcode', c.postcode, 'address', c.address) end
                  from online_customers c where c.order_id = o.id),
      'postcode', (select case when v_open then c.postcode end from online_customers c where c.order_id = o.id));
  else
    -- A refund shows on the customer's page only after the Owner tapped "Refunded" (spec "Refunds").
    v_out := v_out || jsonb_build_object('itemsTotal', o.items_total, 'saving', o.saving,
      'refund', case when o.refunded_at is null then null else jsonb_build_object('amount', o.refunded_amount, 'at', o.refunded_at,
                       'way', case when o.payment_method = 'duitnow' then 'bank_transfer' else 'hitpay' end) end);
  end if;
  return v_out;
end $$;

-- The one place an order changes (0031's, with the online-payment events). `p_who` comes from the wrapper that
-- was called; the grants decide who can call which wrapper.
create or replace function online_order_event(p_now timestamptz, p_order_id bigint, p_event text, p_who text, p_by text, p_payload jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o online_orders%rowtype;
  v_to text;
  v_tender text := p_payload ->> 'tender';
  v_item text := btrim(coalesce(p_payload ->> 'item', ''));
  v_closed timestamptz;
  v_amount numeric(12,2);
  v_short numeric(12,2);
begin
  select * into o from online_orders where id = p_order_id for update;
  if not found then raise exception 'That order was not found'; end if;
  if p_event not in ('lapse', 'paid_online', 'payment_failed')
     and o.status in ('awaiting_payment', 'awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until <= p_now then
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
    -- Paid online: the money for that item goes back to the customer, by the Owner (it is held for them).
    if o.kind = 'delivery' then
      select coalesce(sum(l.quantity * l.unit_price), 0) into v_short
      from online_order_lines l join products p on p.id = l.product_id where l.order_id = o.id and p.name = v_item;
      update online_orders set held_for_owner = 'paid_item_short', refund_due = least(o.total, coalesce(refund_due, 0) + v_short) where id = o.id;
    end if;
  elsif p_event = 'call_confirmed' then
    update online_orders set called_at = coalesce(called_at, p_now), called_by = coalesce(called_by, p_by) where id = o.id;
  elsif p_event = 'start_run' then
    if o.needs_call and o.called_at is null then
      raise exception 'Call the customer to confirm this order before it goes on the run';
    end if;
    update online_orders set out_at = p_now, out_by = p_by where id = o.id;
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
  elsif p_event = 'paid_online' then
    -- Called only by mark_paid(), which checked the payment; it also decides what stays reserved.
    if o.kind <> 'delivery' or (o.status = 'cancelled' and o.cancel_reason is distinct from 'unpaid') then
      raise exception 'This order cannot do that now';
    end if;
    update online_orders set tender = 'online', paid_at = p_now, paid_by = 'HitPay', payment_method = left(p_payload ->> 'method', 40),
                             closed_at = null, cancel_reason = null where id = o.id;
    update online_customers set delete_after = null where order_id = o.id;
  elsif p_event = 'pack' then
    -- HitPay orders are rung up in the POS when packed, with the "Online" tender (spec "Counting each sale once").
    if coalesce(p_payload ->> 'rungUp', '') <> 'true' then
      raise exception 'Ring it up in the POS as "Online" first, with the order number in the note';
    end if;
    update online_orders set packed_at = p_now, packed_by = p_by, rung_up_at = coalesce(rung_up_at, p_now), rung_up_by = coalesce(rung_up_by, p_by) where id = o.id;
  elsif p_event = 'rider_booked' then
    update online_orders set rider = p_payload -> 'rider',
                             held_for_owner = case when held_for_owner = 'rider_price_rose' then null else held_for_owner end where id = o.id;
  elsif p_event = 'rider_held' then
    update online_orders set held_for_owner = coalesce(held_for_owner, 'rider_price_rose') where id = o.id;
  elsif p_event = 'hand_to_carrier' then
    update online_orders set tracking = nullif(left(btrim(coalesce(p_payload ->> 'tracking', '')), 60), ''), out_at = p_now, out_by = p_by, closed_at = p_now where id = o.id;
    update online_customers set delete_after = p_now + interval '30 days' where order_id = o.id;
  elsif p_event in ('refund_all', 'refund_part') then
    v_amount := (p_payload ->> 'amount')::numeric(12,2);
    if v_amount is null or v_amount <= 0 or v_amount > o.total - coalesce(o.refunded_amount, 0) then
      raise exception 'A refund is more than nothing and at most what the customer paid';
    end if;
    update online_orders set refunded_at = p_now, refunded_amount = coalesce(refunded_amount, 0) + v_amount, refunded_by = p_by,
                             held_for_owner = null, refund_due = null where id = o.id;
    if p_event = 'refund_all' then
      update online_orders set closed_at = coalesce(closed_at, p_now) where id = o.id;
      update reservations set released_at = p_now where order_id = o.id and released_at is null;
      update online_customers set delete_after = p_now + interval '30 days' where order_id = o.id;
    end if;
  elsif p_event in ('cancel', 'staff_cancel', 'lapse', 'not_home', 'payment_failed') then
    v_closed := case when p_event = 'lapse' then o.hold_until else p_now end;
    update online_orders
      set closed_at = v_closed,
          cancel_reason = case
            when p_event = 'cancel' then 'customer' when p_event = 'staff_cancel' then 'shop'
            when p_event = 'payment_failed' or (p_event = 'lapse' and o.status = 'awaiting_payment') then 'unpaid'
            when p_event = 'lapse' then 'no_show' else 'not_home' end
      where id = o.id;
    update reservations set released_at = v_closed where order_id = o.id and released_at is null;
    update online_customers set delete_after = v_closed + interval '30 days' where order_id = o.id;
  elsif p_event = 'put_back' then
    update online_orders set put_back_at = coalesce(put_back_at, p_now), put_back_by = coalesce(put_back_by, p_by) where id = o.id;
  else
    raise exception 'This order cannot do that now';
  end if;
  update online_orders set status = v_to where id = o.id;
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- Placing an order (0031's, with 'delivery': paid online, sent by the carrier the customer chose).
--   p_door for 'delivery': {"quoteId": "<option key>", "postcode": "47400", "address": "..."}
create or replace function place_online_order(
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
  v_quote delivery_quotes%rowtype;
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
  v_chilled boolean;
  v_weight numeric;
  v_longest integer;
  v_delivery jsonb;
begin
  perform pg_advisory_xact_lock(72640011);
  select * into v_settings from shop_settings where id = 1;
  if p_kind is null or p_kind not in ('pickup', 'door', 'delivery') then
    raise exception 'Only pickup and the shop''s own delivery can be ordered now';
  end if;
  if p_kind = 'delivery' and not v_settings.online_payment_live then
    raise exception 'Online payment is not open yet. Reserve for pickup, or choose the shop''s own delivery.';
  end if;
  if length(v_name) not between 1 and 80 then raise exception 'Enter your name'; end if;
  if v_phone is null then raise exception 'Enter a Malaysian phone number, like 012-345 6789'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_device is null or p_device !~ '^[0-9a-f]{64}$' or p_ip is null or p_ip !~ '^[0-9a-f]{64}$' then
    raise exception 'That order cannot be placed from this page. Open the shop page again.';
  end if;

  -- Order limits (spec "Abuse"): 5 an hour per phone, device and IP; one open pickup per phone and device;
  -- one open door order per phone; at most 3 unpaid online orders per phone.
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
  if p_kind = 'delivery' and (
       select count(*) from online_orders o join online_customers c on c.order_id = o.id
       where c.phone = v_phone and o.status = 'awaiting_payment' and o.hold_until > p_now) >= 3 then
    raise exception 'You have 3 orders waiting for payment. Pay or cancel one first.';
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

  -- Published sets: both items at the set's price. In person a set needs its POS key (Staff ring it up);
  -- paid online it does not (it is rung up as "Online" when packed).
  for v_entry in
    select e ->> 'setId' as set_id, e ->> 'quantity' as quantity
    from jsonb_array_elements(case when jsonb_typeof(p_cart -> 'sets') = 'array' then p_cart -> 'sets' else '[]'::jsonb end) e
  loop
    if v_entry.set_id is null or v_entry.set_id !~ '^[0-9]{1,15}$' or v_entry.quantity is null or v_entry.quantity !~ '^[0-9]{1,6}$' then
      raise exception 'That cart cannot be read. Open the shop page again.';
    end if;
    select * into v_set from web_sets where id = v_entry.set_id::bigint and unpublished_at is null;
    if not found then raise exception 'A set in your cart is no longer offered. Remove it and try again.'; end if;
    if v_set.pos_key is null and p_kind <> 'delivery' then raise exception 'That set can only be bought with online payment, which is not open yet'; end if;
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
    v_items_total := v_items_total + v_qty * least(v_set.price, v_a.price + v_b.price);
    v_full := v_full + v_qty * (v_a.price + v_b.price);
  end loop;
  if cardinality(v_products) = 0 then raise exception 'Your cart is empty'; end if;

  -- Availability per item, as in 0031.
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
    if exists (select 1 from online_orders o join online_customers c on c.order_id = o.id where c.phone = v_phone and o.kind = 'door' and o.status = 'not_home') then
      v_needs_call := true; v_call_reason := 'not_home_before';
    elsif not exists (select 1 from online_orders o join online_customers c on c.order_id = o.id where c.phone = v_phone and o.kind = 'door' and o.status = 'handed_over') then
      v_needs_call := true; v_call_reason := 'first_order';
    elsif v_items_total + v_fee > v_settings.door_call_above then
      v_needs_call := true; v_call_reason := 'large_order';
    end if;
  elsif p_kind = 'delivery' then
    -- The option the server quoted for this browser: its price is the delivery fee; nothing the browser says is.
    v_postcode := btrim(coalesce(p_door ->> 'postcode', ''));
    v_address := btrim(coalesce(p_door ->> 'address', ''));
    select * into v_quote from delivery_quotes where option_key = p_door ->> 'quoteId' for update;
    if not found or v_quote.device_hash <> p_device or v_quote.used_at is not null then
      raise exception 'That delivery option is no longer offered. Choose one again.';
    end if;
    if v_quote.expires_at <= p_now then raise exception 'The delivery prices have expired. Choose a delivery option again.'; end if;
    if v_postcode <> v_quote.postcode then raise exception 'The postcode changed. Choose a delivery option again.'; end if;
    if length(v_address) not between 5 and 300 then raise exception 'Enter the delivery address'; end if;
    -- The cart must still be what was quoted: not chilled when it was not, not heavier, not longer.
    select bool_or(coalesce(w.chilled, false)),
           sum(t.quantity * coalesce(w.weight_grams, 500)) / 1000.0,
           max(w.length_cm)
      into v_chilled, v_weight, v_longest
    from unnest(v_products, v_quantities) as t(product_id, quantity) left join web_products w on w.product_id = t.product_id;
    if v_chilled <> v_quote.chilled or v_weight > v_quote.weight_band or coalesce(v_longest, 0) > coalesce(v_quote.longest_cm, 0) then
      raise exception 'Your cart changed since the delivery prices. Choose a delivery option again.';
    end if;
    update delivery_quotes set used_at = p_now where id = v_quote.id;
    v_fee := v_quote.fee;
    v_delivery := v_quote.option;
    -- Paid on HitPay's page within 30 minutes (its payment request expires with the hold).
    v_hold := p_now + interval '30 minutes';
  else
    v_hold := online_pickup_hold(p_now);
    if v_hold is null then raise exception 'The shop is not taking pickup orders right now. Call the shop.'; end if;
  end if;

  v_number := 'SV-' || nextval('online_order_number_seq');
  insert into online_orders (order_number, kind, status, token_hash, placed_at, hold_until, items_total, saving, delivery_fee, total,
                             zone_name, slot_date, slot_starts, slot_ends, needs_call, call_reason, delivery)
  values (v_number, p_kind, case p_kind when 'pickup' then 'awaiting_payment_at_pickup' when 'door' then 'awaiting_payment_at_door' else 'awaiting_payment' end,
          p_token_hash, p_now, v_hold, v_items_total, v_full - v_items_total, v_fee, v_items_total + v_fee,
          v_zone_name, v_slot_date, v_slot_starts, v_slot_ends, v_needs_call, v_call_reason, v_delivery)
  returning id into v_order_id;
  insert into online_order_lines (order_id, product_id, quantity, unit_price, set_id)
    select v_order_id, t.product_id, t.quantity, t.price, t.set_id
    from unnest(v_products, v_quantities, v_prices, v_sets) with ordinality as t(product_id, quantity, price, set_id, n) order by t.n;
  insert into online_customers (order_id, name, phone, postcode, address, device_hash, ip_hash, lat, lng)
  values (v_order_id, v_name, v_phone, case when p_kind <> 'pickup' then v_postcode end, case when p_kind <> 'pickup' then v_address end, p_device, p_ip,
          case when p_kind = 'delivery' then v_quote.lat end, case when p_kind = 'delivery' then v_quote.lng end);
  insert into reservations (order_id, product_id, quantity, expires_at)
    select v_order_id, t.product_id, sum(t.quantity), v_hold
    from unnest(v_products, v_quantities) as t(product_id, quantity) group by t.product_id;

  return jsonb_build_object('orderNumber', v_number, 'kind', p_kind, 'total', v_items_total + v_fee, 'units', v_units,
                            'holdUntil', v_hold, 'needsCall', v_needs_call);
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- Delivery quotes: what the customer page may do (as rotipilot_customer_web).

-- One quote request: allowed while this device and this IP each asked fewer than 10 times in 10 minutes.
create function web_quote_ask(p_now timestamptz, p_device text, p_ip text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_device !~ '^[0-9a-f]{64}$' or p_ip !~ '^[0-9a-f]{64}$' then return false; end if;
  perform pg_advisory_xact_lock(72640012);
  if (select count(*) from delivery_quote_asks where device_hash = p_device and at > p_now - interval '10 minutes') >= 10
     or (select count(*) from delivery_quote_asks where ip_hash = p_ip and at > p_now - interval '10 minutes') >= 10 then
    return false;
  end if;
  insert into delivery_quote_asks (at, device_hash, ip_hash) values (p_now, p_device, p_ip);
  return true;
end $$;
revoke all on function web_quote_ask(timestamptz, text, text) from public;
grant execute on function web_quote_ask(timestamptz, text, text) to rotipilot_customer_web;

create function web_quote_cache_get(p_now timestamptz, p_key text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select answer from delivery_quote_cache where key = p_key and expires_at > p_now
$$;
revoke all on function web_quote_cache_get(timestamptz, text) from public;
grant execute on function web_quote_cache_get(timestamptz, text) to rotipilot_customer_web;

create function web_quote_cache_put(p_now timestamptz, p_key text, p_answer jsonb, p_seconds integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_seconds not between 1 and 30 * 86400 then raise exception 'A cached answer is kept between 1 second and 30 days'; end if;
  insert into delivery_quote_cache (key, answer, expires_at) values (p_key, p_answer, p_now + make_interval(secs => p_seconds))
  on conflict (key) do update set answer = excluded.answer, expires_at = excluded.expires_at;
end $$;
revoke all on function web_quote_cache_put(timestamptz, text, jsonb, integer) from public;
grant execute on function web_quote_cache_put(timestamptz, text, jsonb, integer) to rotipilot_customer_web;

-- What a cart weighs and measures for the carriers (unknown weights count 500 g a unit, as the order does), and
-- whether it holds a chilled item. Ids and quantities only; the same reading as place_online_order's.
create function web_cart_facts(p_cart jsonb) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with entries as (
    select 'item' as what, e ->> 'productId' as id, e ->> 'quantity' as quantity
    from jsonb_array_elements(case when jsonb_typeof(p_cart -> 'items') = 'array' then p_cart -> 'items' else '[]'::jsonb end) e
    union all
    select 'set', e ->> 'setId', e ->> 'quantity'
    from jsonb_array_elements(case when jsonb_typeof(p_cart -> 'sets') = 'array' then p_cart -> 'sets' else '[]'::jsonb end) e
  ), clean as (
    select what, id::bigint as id, quantity::integer as quantity from entries
    where coalesce(id, '') ~ '^[0-9]{1,15}$' and coalesce(quantity, '') ~ '^[0-9]{1,6}$'
  ), items as (
    select c.id as product_id, c.quantity from clean c where c.what = 'item'
    union all
    select x.product_id, c.quantity
    from clean c join web_sets s on s.id = c.id and s.unpublished_at is null
    cross join lateral (values (s.item_a), (s.item_b)) as x(product_id)
    where c.what = 'set'
  )
  select jsonb_build_object(
    'units', coalesce(sum(i.quantity), 0),
    'chilled', coalesce(bool_or(w.chilled), false),
    'weightKg', coalesce(sum(i.quantity * coalesce(w.weight_grams, 500)), 0) / 1000.0,
    'longestCm', max(w.length_cm))
  from items i join web_products w on w.product_id = i.product_id and w.listed
$$;
revoke all on function web_cart_facts(jsonb) from public;
grant execute on function web_cart_facts(jsonb) to rotipilot_customer_web;

-- The options shown to this browser, each under its own random key (the page sends the key back to order).
--   p_options: [{"key": "...", "fee": 12.40, "expiresAt": "...", "option": {...}}]
create function web_save_delivery_options(
  p_now timestamptz, p_device text, p_postcode text, p_chilled boolean, p_weight_band numeric, p_longest integer, p_lat numeric, p_lng numeric, p_options jsonb
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v jsonb;
begin
  for v in select * from jsonb_array_elements(case when jsonb_typeof(p_options) = 'array' then p_options else '[]'::jsonb end) loop
    insert into delivery_quotes (option_key, created_at, expires_at, device_hash, postcode, chilled, weight_band, longest_cm, lat, lng, fee, option)
    values (v ->> 'key', p_now, least((v ->> 'expiresAt')::timestamptz, p_now + interval '30 minutes'), p_device, p_postcode, p_chilled, p_weight_band, p_longest,
            p_lat, p_lng, (v ->> 'fee')::numeric, v -> 'option');
  end loop;
end $$;
revoke all on function web_save_delivery_options(timestamptz, text, text, boolean, numeric, integer, numeric, numeric, jsonb) from public;
grant execute on function web_save_delivery_options(timestamptz, text, text, boolean, numeric, integer, numeric, numeric, jsonb) to rotipilot_customer_web;

-- ---------------------------------------------------------------------------------------------------------
-- Payment requests: the customer page records the one the server created, and reads its link again.

create function web_record_payment_request(
  p_now timestamptz, p_token_hash text, p_request_id text, p_url text, p_amount numeric, p_currency text, p_nonce_hash text
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o online_orders%rowtype;
begin
  select * into o from online_orders where token_hash = p_token_hash for update;
  if not found or o.kind <> 'delivery' or o.status <> 'awaiting_payment' or o.hold_until <= p_now then
    raise exception 'That order is not waiting for payment';
  end if;
  if p_amount <> o.total then raise exception 'A payment request must be for the order''s total'; end if;
  if exists (select 1 from online_payments where order_id = o.id) then raise exception 'That order already has a payment request'; end if;
  insert into online_payments (request_id, purpose, order_id, amount, currency, url, nonce_hash, created_at, expires_at)
  values (p_request_id, 'order', o.id, p_amount, upper(p_currency), p_url, p_nonce_hash, p_now, o.hold_until);
end $$;
revoke all on function web_record_payment_request(timestamptz, text, text, text, numeric, text, text) from public;
grant execute on function web_record_payment_request(timestamptz, text, text, text, numeric, text, text) to rotipilot_customer_web;

-- "Pay now" on My order: the payment page again, while the order still waits for payment.
create function web_payment_link(p_now timestamptz, p_token_hash text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('url', p.url, 'until', o.hold_until)
  from online_orders o join online_payments p on p.order_id = o.id
  where o.token_hash = p_token_hash and o.status = 'awaiting_payment' and o.hold_until > p_now and p.status = 'pending'
$$;
revoke all on function web_payment_link(timestamptz, text) from public;
grant execute on function web_payment_link(timestamptz, text) to rotipilot_customer_web;

-- HitPay would not make the payment page: the order is cancelled at once (its items are free again).
create function web_payment_failed(p_now timestamptz, p_token_hash text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint;
begin
  select id into v_id from online_orders o
  where o.token_hash = p_token_hash and o.status = 'awaiting_payment' and not exists (select 1 from online_payments p where p.order_id = o.id);
  if found then perform online_order_event(p_now, v_id, 'payment_failed', 'system', 'Stockvia', '{}'::jsonb); end if;
end $$;
revoke all on function web_payment_failed(timestamptz, text) from public;
grant execute on function web_payment_failed(timestamptz, text) to rotipilot_customer_web;

-- The Owner's test payment (RM 1.00 or so): online payment can be switched on only after HitPay confirms one.
create function record_test_payment(p_now timestamptz, p_request_id text, p_url text, p_amount numeric, p_currency text, p_nonce_hash text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into online_payments (request_id, purpose, amount, currency, url, nonce_hash, created_at, expires_at)
  values (p_request_id, 'test', p_amount, upper(p_currency), p_url, p_nonce_hash, p_now, p_now + interval '30 minutes');
end $$;
revoke all on function record_test_payment(timestamptz, text, text, numeric, text, text) from public;
grant execute on function record_test_payment(timestamptz, text, text, numeric, text, text) to rotipilot_owner;

-- ---------------------------------------------------------------------------------------------------------
-- The payments role: the webhook route and the status check.

-- Which payment request to ask HitPay about: the order's (by its token) or a return address's (by its nonce,
-- for 2 hours). null when there is none.
create function payment_to_check(p_now timestamptz, p_token_hash text, p_nonce_hash text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('requestId', p.request_id, 'status', p.status, 'purpose', p.purpose)
  from online_payments p left join online_orders o on o.id = p.order_id
  where (p_token_hash is not null and o.token_hash = p_token_hash)
     or (p_nonce_hash is not null and p.nonce_hash = p_nonce_hash and p.created_at > p_now - interval '2 hours')
  order by p.id desc limit 1
$$;
revoke all on function payment_to_check(timestamptz, text, text) from public;
grant execute on function payment_to_check(timestamptz, text, text) to rotipilot_payments;

-- One status check against HitPay: at most once every 10 seconds per payment, and 30 per 10 minutes per IP.
create function claim_status_check(p_now timestamptz, p_request_id text, p_ip text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_ip !~ '^[0-9a-f]{64}$' then return false; end if;
  if (select count(*) from payment_status_checks where ip_hash = p_ip and at > p_now - interval '10 minutes') >= 30 then return false; end if;
  update online_payments set checked_at = p_now
  where request_id = p_request_id and status = 'pending' and (checked_at is null or checked_at <= p_now - interval '10 seconds');
  if not found then return false; end if;
  insert into payment_status_checks (at, ip_hash) values (p_now, p_ip);
  return true;
end $$;
revoke all on function claim_status_check(timestamptz, text, text) from public;
grant execute on function claim_status_check(timestamptz, text, text) to rotipilot_payments;

-- A request whose signature was wrong: one more on this hour's counter, never a row of its own.
create function count_bad_signature(p_now timestamptz) returns integer
language sql security definer set search_path = public, pg_temp as $$
  insert into payment_bad_signatures (hour, count) values (date_trunc('hour', p_now), 1)
  on conflict (hour) do update set count = payment_bad_signatures.count + 1
  returning count
$$;
revoke all on function count_bad_signature(timestamptz) from public;
grant execute on function count_bad_signature(timestamptz) to rotipilot_payments;

-- THE ONLY PATH TO 'paid' (ADR-0011). HitPay said this payment request was completed, either in a signed
-- webhook or in its API's status answer; the caller verified the signature or asked the API itself. Here: the
-- request id must be ours, amount and currency must equal what we asked for exactly, and the order must still
-- be waiting for payment (or have lapsed for want of it). A repeat changes nothing. Anything else is stored and
-- held for the Owner.
create function mark_paid(
  p_now timestamptz, p_request_id text, p_payment_id text, p_amount numeric, p_currency text, p_method text, p_source text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  p online_payments%rowtype;
  o online_orders%rowtype;
  v_outcome text;
  v_line record;
  v_available numeric;
  v_short_names text[] := '{}';
  v_short_total numeric(12,2) := 0;
  v_lapsed boolean;
begin
  if p_source not in ('webhook', 'status') then raise exception 'mark_paid is called by the webhook or the status check'; end if;
  perform pg_advisory_xact_lock(72640011);
  select * into p from online_payments where request_id = p_request_id for update;
  if not found then
    insert into payment_events (at, source, request_id, payment_id, amount, currency, method, outcome)
    values (p_now, p_source, left(p_request_id, 100), left(p_payment_id, 100), p_amount, left(p_currency, 10), left(p_method, 40), 'unknown_request');
    return jsonb_build_object('outcome', 'unknown_request');
  end if;
  if p.purpose = 'order' then select * into o from online_orders where id = p.order_id for update; end if;

  if p.status = 'completed' then
    -- The same payment again (a repeated webhook, or the status check after the webhook): nothing changes.
    if p_payment_id is null or p.payment_id is null or p.payment_id = p_payment_id then
      return jsonb_build_object('outcome', 'repeat', 'orderNumber', o.order_number);
    end if;
    insert into payment_events (at, source, request_id, payment_id, amount, currency, method, outcome, order_number)
    values (p_now, p_source, p.request_id, left(p_payment_id, 100), p_amount, left(p_currency, 10), left(p_method, 40), 'second_payment', o.order_number);
    return jsonb_build_object('outcome', 'second_payment', 'orderNumber', o.order_number);
  end if;
  if p_amount is null or p_amount <> p.amount or (p.purpose = 'order' and p_amount <> o.total) then
    v_outcome := 'wrong_amount';
  elsif p_currency is null or upper(p_currency) <> p.currency then
    v_outcome := 'wrong_currency';
  elsif p_payment_id is not null and exists (select 1 from online_payments x where x.payment_id = p_payment_id) then
    return jsonb_build_object('outcome', 'repeat', 'orderNumber', o.order_number);
  end if;
  if v_outcome is not null then
    insert into payment_events (at, source, request_id, payment_id, amount, currency, method, outcome, order_number)
    values (p_now, p_source, p.request_id, left(p_payment_id, 100), p_amount, left(p_currency, 10), left(p_method, 40), v_outcome, o.order_number);
    return jsonb_build_object('outcome', v_outcome, 'orderNumber', o.order_number);
  end if;

  update online_payments set status = 'completed', payment_id = left(p_payment_id, 100), method = left(p_method, 40), paid_at = p_now where id = p.id;

  if p.purpose = 'test' then
    update shop_settings set test_payment_passed_at = coalesce(test_payment_passed_at, p_now) where id = 1;
    v_outcome := 'test_passed';
  elsif o.status = 'awaiting_payment' and o.hold_until > p_now then
    perform online_order_event(p_now, o.id, 'paid_online', 'gateway', 'HitPay', jsonb_build_object('method', p_method));
    -- Paid: held until the POS import that contains its "Online" ring-up (counted once, 0032).
    update reservations set expires_at = null where order_id = o.id and released_at is null;
    v_outcome := 'paid';
  elsif o.status = 'awaiting_payment' or (o.status = 'cancelled' and o.cancel_reason = 'unpaid') then
    -- Paid after its 30 minutes lapsed: what is still available is held again; what sold meanwhile is short.
    v_lapsed := true;
    update reservations set released_at = coalesce(released_at, least(p_now, o.hold_until)) where order_id = o.id;
    for v_line in
      select l.product_id, p2.name, sum(l.quantity) as quantity, sum(l.quantity * l.unit_price) as value,
             a.projected, a.buffer
      from online_order_lines l join products p2 on p2.id = l.product_id left join web_availability a on a.product_id = l.product_id
      where l.order_id = o.id group by l.product_id, p2.name, a.projected, a.buffer
    loop
      select floor(coalesce(v_line.projected, 0) - coalesce(v_line.buffer, 0) - coalesce(sum(r.held), 0)) into v_available
      from online_reserved(p_now) r where r.product_id = v_line.product_id;
      if v_line.projected is not null and coalesce(v_available, floor(v_line.projected - v_line.buffer)) >= v_line.quantity then
        insert into reservations (order_id, product_id, quantity, expires_at) values (o.id, v_line.product_id, v_line.quantity, null);
      else
        v_short_names := v_short_names || v_line.name;
        v_short_total := v_short_total + v_line.value;
      end if;
    end loop;
    perform online_order_event(p_now, o.id, 'paid_online', 'gateway', 'HitPay', jsonb_build_object('method', p_method));
    if cardinality(v_short_names) > 0 then
      -- Nothing left to send: the whole payment goes back, delivery included.
      if v_short_total >= o.items_total then v_short_total := o.total; end if;
      update online_orders set held_for_owner = 'paid_item_short', refund_due = least(o.total, v_short_total), short_at = p_now,
                               short_note = left(array_to_string(v_short_names, ', '), 200), short_by = 'Stockvia'
      where id = o.id;
      v_outcome := 'paid_item_short';
    else
      v_outcome := 'paid';
    end if;
  else
    -- Paid for an order that was cancelled for another reason: the money goes back (held for the Owner).
    update online_orders set held_for_owner = 'paid_cancelled', refund_due = o.total, payment_method = left(p_method, 40) where id = o.id;
    v_outcome := 'paid_cancelled';
  end if;
  insert into payment_events (at, source, request_id, payment_id, amount, currency, method, outcome, order_number)
  values (p_now, p_source, p.request_id, left(p_payment_id, 100), p_amount, upper(p_currency), left(p_method, 40), v_outcome, o.order_number);
  return jsonb_build_object('outcome', v_outcome, 'orderNumber', o.order_number);
end $$;
revoke all on function mark_paid(timestamptz, text, text, numeric, text, text, text) from public;
grant execute on function mark_paid(timestamptz, text, text, numeric, text, text, text) to rotipilot_payments;

-- ---------------------------------------------------------------------------------------------------------
-- Staff and the Owner.

-- 0031's list, with paid orders to pack and send, and refunded ones whose packed items go back on the shelf.
create or replace function staff_online_orders(p_now timestamptz) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(online_order_view(o.id, p_now, true) order by o.placed_at, o.id), '[]'::jsonb)
  from online_orders o
  where (o.status in ('awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until > p_now)
     or o.status in ('on_run', 'paid', 'packed')
     or (o.status = 'handed_over' and o.rung_up_at is null)
     or (o.set_aside_at is not null and o.put_back_at is null
         and (o.status in ('cancelled', 'not_home') or (o.status in ('awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until <= p_now)))
     or (o.status = 'not_home' and o.put_back_at is null)
     or (o.status = 'refunded' and o.packed_at is not null and o.put_back_at is null)
$$;

-- What the store does as the Owner's desk for a paid order: Lalamove booked, or held because it costs more.
create function owner_online_rider(p_now timestamptz, p_order text, p_event text, p_rider jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint;
begin
  if p_event not in ('rider_booked', 'rider_held') then raise exception 'This order cannot do that now'; end if;
  select id into v_id from online_orders where order_number = p_order;
  if not found then raise exception 'That order was not found'; end if;
  perform online_order_event(p_now, v_id, p_event, 'system', 'Stockvia', jsonb_build_object('rider', p_rider));
end $$;
revoke all on function owner_online_rider(timestamptz, text, text, jsonb) from public;
grant execute on function owner_online_rider(timestamptz, text, text, jsonb) to rotipilot_owner;

-- "I've refunded RM 6.90": the Owner did it in HitPay's dashboard or the bank app; this only records it, and
-- only then does the customer's page say so. The whole order refunded closes it.
create function owner_online_refund(p_now timestamptz, p_order text, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o online_orders%rowtype;
  v_by text := left(coalesce(nullif(btrim(current_setting('app.actor_name', true)), ''), 'Owner'), 100);
begin
  select * into o from online_orders where order_number = p_order;
  if not found or o.kind <> 'delivery' or o.paid_at is null then raise exception 'That order was not paid online'; end if;
  if o.status = 'cancelled' then
    -- Paid for a cancelled order: no status to move, the refund is recorded on the order.
    if p_amount is null or p_amount <= 0 or p_amount > o.total - coalesce(o.refunded_amount, 0) then
      raise exception 'A refund is more than nothing and at most what the customer paid';
    end if;
    update online_orders set refunded_at = p_now, refunded_amount = coalesce(refunded_amount, 0) + p_amount, refunded_by = v_by,
                             held_for_owner = null, refund_due = null where id = o.id;
  else
    perform online_order_event(p_now, o.id, case when p_amount >= o.total - coalesce(o.refunded_amount, 0) then 'refund_all' else 'refund_part' end,
                               'owner', v_by, jsonb_build_object('amount', p_amount));
  end if;
  return online_order_view(o.id, p_now, false);
end $$;
revoke all on function owner_online_refund(timestamptz, text, numeric) from public;
grant execute on function owner_online_refund(timestamptz, text, numeric) to rotipilot_owner;

-- Lapsed holds (0031's, with unpaid online orders).
create or replace function close_lapsed_online_orders(p_now timestamptz) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint;
  v_count integer := 0;
begin
  for v_id in select id from online_orders where status in ('awaiting_payment', 'awaiting_payment_at_pickup', 'awaiting_payment_at_door') and hold_until <= p_now order by id loop
    perform online_order_event(p_now, v_id, 'lapse', 'system', 'Stockvia', '{}'::jsonb);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- The night job: quotes nobody ordered on (they hold a drop-off point), old rate-limit rows, expired cache.
create function delete_expired_delivery_data(p_now timestamptz) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_count integer;
begin
  delete from delivery_quotes where used_at is null and expires_at <= p_now;
  get diagnostics v_count = row_count;
  -- A used quote's point was copied to the customer row (deleted after 30 days): keep only the price facts.
  update delivery_quotes set lat = null, lng = null where used_at is not null and lat is not null;
  delete from delivery_quote_asks where at <= p_now - interval '1 day';
  delete from payment_status_checks where at <= p_now - interval '1 day';
  delete from delivery_quote_cache where expires_at <= p_now;
  return v_count;
end $$;
revoke all on function delete_expired_delivery_data(timestamptz) from public;
grant execute on function delete_expired_delivery_data(timestamptz) to rotipilot_owner;

-- Counting once (0032): HitPay orders are rung up when packed, so a packed order is matched too.
create or replace function match_online_orders(p_now timestamptz) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o online_orders%rowtype;
  v_covered date;
  v_ids bigint[];
  v_how text;
  v_matched jsonb := '[]'::jsonb;
  v_unmatched jsonb := '[]'::jsonb;
  v_ambiguous jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(72640011);
  for o in select * from online_orders where matched_at is not null and pos_receipt_id is null loop
    update reservations set released_at = null where order_id = o.id and released_at = o.matched_at;
    update online_orders set matched_at = null, matched_how = null where id = o.id;
  end loop;
  select max(covers_to) into v_covered from pos_imports where undone_at is null;
  for o in
    select * from online_orders
    where status in ('picked_up', 'handed_over', 'packed') and rung_up_at is not null and pos_receipt_id is null
    order by id
  loop
    v_how := 'note';
    select array_agg(r.id order by r.id) into v_ids
    from sales_receipts r
    where r.note is not null and r.note ~* ('(^|[^0-9A-Za-z])' || o.order_number || '([^0-9]|$)')
      and not exists (select 1 from online_orders taken where taken.pos_receipt_id = r.id);
    if v_ids is null then
      v_how := 'lines';
      select array_agg(c.receipt_id order by c.receipt_id) into v_ids from online_order_receipt_candidates(o.id) c;
    end if;
    if coalesce(cardinality(v_ids), 0) = 1 then
      update online_orders set pos_receipt_id = v_ids[1], matched_at = p_now, matched_how = v_how where id = o.id;
      update reservations set released_at = p_now where order_id = o.id and released_at is null;
      v_matched := v_matched || jsonb_build_object('order', o.order_number, 'how', v_how, 'late', o.unmatched_at is not null);
    elsif coalesce(cardinality(v_ids), 0) > 1 then
      v_ambiguous := v_ambiguous || jsonb_build_object('order', o.order_number, 'candidates', to_jsonb(v_ids));
    elsif o.unmatched_at is null and v_covered is not null
          and v_covered > (o.rung_up_at at time zone 'Asia/Kuala_Lumpur')::date then
      update online_orders set unmatched_at = p_now where id = o.id;
      v_unmatched := v_unmatched || to_jsonb(o.order_number);
    end if;
  end loop;
  return jsonb_build_object('matched', v_matched, 'unmatched', v_unmatched, 'ambiguous', v_ambiguous);
end $$;

create or replace function link_online_order_receipt(p_now timestamptz, p_order text, p_receipt bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint;
begin
  perform pg_advisory_xact_lock(72640011);
  select id into v_id from online_orders
  where order_number = p_order and status in ('picked_up', 'handed_over', 'packed') and rung_up_at is not null and pos_receipt_id is null;
  if not found then raise exception 'That order is not waiting for a receipt'; end if;
  if not exists (select 1 from online_order_receipt_candidates(v_id) c where c.receipt_id = p_receipt) then
    raise exception 'That receipt cannot be this order''s: it does not hold all of its items on that day';
  end if;
  update online_orders set pos_receipt_id = p_receipt, matched_at = p_now, matched_how = 'owner' where id = v_id;
  update reservations set released_at = p_now where order_id = v_id and released_at is null;
end $$;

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
