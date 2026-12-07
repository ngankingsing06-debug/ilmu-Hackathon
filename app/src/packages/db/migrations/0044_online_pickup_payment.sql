-- Online pickup payment (grilling-log Q57, ADR-0011 addendum 2026-12-07): once the shop's HitPay is live, a pickup
-- may be paid online, as the customer chooses ("Pay online now" or "Pay at the counter"). It uses the delivery
-- order's payment states: placed as a pickup, then 'pay_online' gives it 30 minutes to pay ('awaiting_payment');
-- mark_paid() moves it to 'paid' and holds it again until its pickup time; Staff set it aside and hand it over
-- (rung up as "Online", nothing to collect). Not collected by then: cancelled (no show), back on the shelf, and the
-- whole payment is held for the Owner to refund (the Owner refunds by hand and taps, as for delivery: Stockvia
-- never refunds by API). Rules: skills/backend (pinned search_path on every security definer function, nothing
-- granted to PUBLIC).

-- The pickup time a prepaid pickup had before its 30 minutes to pay.
alter table online_orders add column pickup_hold_until timestamptz;
alter table online_orders add constraint online_orders_pickup_hold_only_pickup check (pickup_hold_until is null or kind = 'pickup');

-- A pickup may now carry the "online" tender (paid on HitPay before pickup).
alter table online_orders drop constraint online_orders_tender_by_kind;
alter table online_orders add constraint online_orders_tender_by_kind check (
  tender is null
  or (kind = 'pickup' and tender in ('cash', 'duitnow_at_counter', 'card_at_counter', 'online'))
  or (kind = 'door' and tender in ('cash', 'duitnow_at_door'))
  or (kind = 'delivery' and tender = 'online'));

insert into online_order_transitions (from_status, event, to_status, who) values
  ('awaiting_payment_at_pickup', 'pay_online', 'awaiting_payment', 'customer'),
  ('paid',                       'set_aside',  'paid',             'staff'),
  ('paid',                       'hand_over',  'picked_up',        'staff'),
  ('paid',                       'lapse',      'cancelled',        'system'),
  -- An item short on a prepaid pickup that was then collected: the Owner records that refund too (review r1 I-2).
  ('picked_up',                  'refund_part', 'picked_up',       'owner'),
  ('picked_up',                  'refund_all',  'refunded',        'owner');

-- 0033's, with a prepaid pickup past its pickup time shown as not collected.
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
  -- A prepaid pickup past its pickup time is shown as not collected at once (Q57), before the night job closes it.
  v_lapsed := (o.status in ('awaiting_payment', 'awaiting_payment_at_pickup', 'awaiting_payment_at_door') or (o.status = 'paid' and o.kind = 'pickup'))
              and o.hold_until <= p_now;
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
                       'way', case when o.payment_method = 'duitnow' then 'bank_transfer' else 'hitpay' end) end,
      -- Paid, but cancelled or not collected: what the shop still owes back, until the Owner taps "Refunded" (review r2 R2-3, R2-5).
      'refundDue', case when o.held_for_owner = 'paid_cancelled' then o.refund_due
                        when v_lapsed and o.status = 'paid' then o.total - coalesce(o.refunded_amount, 0) end);
  end if;
  return v_out;
end $$;

-- 0033's, with prepaid pickup.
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
  -- A prepaid pickup past its pickup time is closed first (as the night job would), so Staff can put it back at once.
  if o.kind = 'pickup' and o.status = 'paid' and o.hold_until <= p_now and p_event <> 'lapse' then
    perform online_order_event(p_now, o.id, 'lapse', 'system', 'Stockvia', '{}'::jsonb);
    select * into o from online_orders where id = p_order_id for update;
  end if;
  if p_event not in ('lapse', 'paid_online', 'payment_failed')
     and o.status in ('awaiting_payment', 'awaiting_payment_at_pickup', 'awaiting_payment_at_door') and o.hold_until <= p_now then
    raise exception 'The hold on this order has ended';
  end if;
  select t.to_status into v_to from online_order_transitions t where t.from_status = o.status and t.event = p_event and t.who = p_who;
  if not found then raise exception 'This order cannot do that now'; end if;
  -- 'paid' is shared by delivery and (Q57) prepaid pickup: each kind keeps to its own steps.
  if (o.kind = 'pickup' and p_event in ('pack', 'hand_to_carrier', 'rider_booked', 'rider_held'))
     or (o.kind <> 'pickup' and o.status = 'paid' and p_event in ('set_aside', 'hand_over', 'lapse')) then
    raise exception 'This order cannot do that now';
  end if;

  if p_event = 'set_aside' then
    update online_orders set set_aside_at = coalesce(set_aside_at, p_now), set_aside_by = coalesce(set_aside_by, p_by) where id = o.id;
  elsif p_event = 'short' then
    if not exists (select 1 from online_order_lines l join products p on p.id = l.product_id where l.order_id = o.id and p.name = v_item) then
      raise exception 'Choose the item that is short';
    end if;
    update online_orders set short_at = p_now, short_note = v_item, short_by = p_by where id = o.id;
    -- Paid online: the money for that item goes back to the customer, by the Owner (it is held for them).
    if o.kind = 'delivery' or o.tender = 'online' then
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
  elsif p_event = 'hand_over' and o.tender = 'online' then
    -- Paid online before pickup (Q57): nothing to collect; rung up in the POS as "Online" at handover.
    if coalesce(p_payload ->> 'rungUp', '') <> 'true' then
      raise exception 'Ring it up in the POS as "Online" first, with the order number in the note';
    end if;
    update online_orders set rung_up_at = p_now, rung_up_by = p_by, closed_at = p_now where id = o.id;
    update reservations set expires_at = null where order_id = o.id and released_at is null;
    update online_customers set delete_after = p_now + interval '30 days' where order_id = o.id;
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
    if o.kind not in ('delivery', 'pickup') or (o.status = 'cancelled' and o.cancel_reason is distinct from 'unpaid') then
      raise exception 'This order cannot do that now';
    end if;
    update online_orders set tender = 'online', paid_at = p_now, paid_by = 'HitPay', payment_method = left(p_payload ->> 'method', 40),
                             closed_at = null, cancel_reason = null,
                             -- A prepaid pickup is held again until the pickup time it had before payment (Q57).
                             hold_until = case when o.kind = 'pickup' then coalesce(o.pickup_hold_until, o.hold_until) else o.hold_until end
    where id = o.id;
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
      -- Only goods still in the shop go back on the shelf: handed over or out with the rider, they stay sold and the POS
      -- refund reconciles them (review r2 R2-1).
      if o.out_at is null and not (o.kind = 'pickup' and o.rung_up_at is not null) then
        update reservations set released_at = p_now where order_id = o.id and released_at is null;
      end if;
      update online_customers set delete_after = p_now + interval '30 days' where order_id = o.id;
    end if;
  elsif p_event = 'pay_online' then
    -- The customer chose "Pay online now" for a pickup (Q57): 30 minutes to pay, then held until its pickup time.
    if not (select online_payment_live from shop_settings where id = 1) or o.sample or o.set_aside_at is not null then
      raise exception 'Online payment is not open yet. Pay at the counter when you pick up.';
    end if;
    -- The same limit as delivery: at most 3 orders waiting for payment per phone (review r1 I-10).
    if (select count(*) from online_orders o2 join online_customers c2 on c2.order_id = o2.id
        where c2.phone = (select phone from online_customers where order_id = o.id)
          and o2.status = 'awaiting_payment' and o2.hold_until > p_now) >= 3 then
      raise exception 'You have 3 orders waiting for payment. Pay or cancel one first.';
    end if;
    update online_orders set pickup_hold_until = o.hold_until, hold_until = least(p_now + interval '30 minutes', o.hold_until) where id = o.id;
    update reservations set expires_at = least(p_now + interval '30 minutes', o.hold_until) where order_id = o.id and released_at is null;
  elsif p_event = 'lapse' and o.status = 'paid' then
    -- A prepaid pickup nobody collected (Q57): back on the shelf, and the whole payment goes back, by the Owner.
    update online_orders set closed_at = o.hold_until, cancel_reason = 'no_show',
                             held_for_owner = 'paid_cancelled', refund_due = o.total - coalesce(o.refunded_amount, 0)
    where id = o.id;
    update reservations set released_at = o.hold_until where order_id = o.id and released_at is null;
    update online_customers set delete_after = o.hold_until + interval '30 days' where order_id = o.id;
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


-- "Pay online now" for a pickup the customer has just placed: the store calls it right after place_online_order (if it
-- refuses, the store cancels that pickup at once), then asks HitPay for the payment page.
create function web_pickup_pay_online(p_now timestamptz, p_token_hash text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint;
begin
  select id into v_id from online_orders where token_hash = p_token_hash and kind = 'pickup';
  if not found then raise exception 'That order was not found'; end if;
  perform online_order_event(p_now, v_id, 'pay_online', 'customer', 'customer', '{}'::jsonb);
end $$;
revoke all on function web_pickup_pay_online(timestamptz, text) from public;
grant execute on function web_pickup_pay_online(timestamptz, text) to rotipilot_customer_web;

-- 0033's, for a prepaid pickup as well.
create or replace function web_record_payment_request(
  p_now timestamptz, p_token_hash text, p_request_id text, p_url text, p_amount numeric, p_currency text, p_nonce_hash text
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o online_orders%rowtype;
begin
  select * into o from online_orders where token_hash = p_token_hash for update;
  if not found or o.kind not in ('delivery', 'pickup') or o.status <> 'awaiting_payment' or o.hold_until <= p_now then
    raise exception 'That order is not waiting for payment';
  end if;
  if p_amount <> o.total then raise exception 'A payment request must be for the order''s total'; end if;
  if exists (select 1 from online_payments where order_id = o.id) then raise exception 'That order already has a payment request'; end if;
  insert into online_payments (request_id, purpose, order_id, amount, currency, url, nonce_hash, created_at, expires_at)
  values (p_request_id, 'order', o.id, p_amount, upper(p_currency), p_url, p_nonce_hash, p_now, o.hold_until);
end $$;

-- 0033's, with prepaid pickups nobody collected.
create or replace function close_lapsed_online_orders(p_now timestamptz) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint;
  v_count integer := 0;
begin
  for v_id in select id from online_orders
              where (status in ('awaiting_payment', 'awaiting_payment_at_pickup', 'awaiting_payment_at_door') or (status = 'paid' and kind = 'pickup'))
                and hold_until <= p_now order by id loop
    perform online_order_event(p_now, v_id, 'lapse', 'system', 'Stockvia', '{}'::jsonb);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- 0033's, for any order paid online (a prepaid pickup too).
create or replace function owner_online_refund(p_now timestamptz, p_order text, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o online_orders%rowtype;
  v_by text := left(coalesce(nullif(btrim(current_setting('app.actor_name', true)), ''), 'Owner'), 100);
begin
  select * into o from online_orders where order_number = p_order;
  -- Paid online: through mark_paid, also when the payment came in after the order was cancelled ('paid_cancelled',
  -- which records no tender on the order: review r1 I-3).
  if not found or not exists (select 1 from online_payments p where p.order_id = o.id and p.status = 'completed') then
    raise exception 'That order was not paid online';
  end if;
  -- A prepaid pickup past its pickup time is closed first, so its refund can be recorded at once (review r1 I-6).
  if o.kind = 'pickup' and o.status = 'paid' and o.hold_until <= p_now then
    perform online_order_event(p_now, o.id, 'lapse', 'system', 'Stockvia', '{}'::jsonb);
    select * into o from online_orders where id = o.id;
  end if;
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

-- 0033's list, with a refunded prepaid pickup whose items were set aside: Staff put them back (review r1 I-4); but not
-- goods already handed over or out with the rider (review r2 R2-1).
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
     or (o.status = 'refunded' and (o.packed_at is not null or o.set_aside_at is not null) and o.put_back_at is null
         and o.out_at is null and not (o.kind = 'pickup' and o.rung_up_at is not null))
$$;
