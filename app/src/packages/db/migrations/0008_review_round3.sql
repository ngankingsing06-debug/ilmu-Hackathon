-- Scoring review of 2026-11-29, round 3 (result/reviews/2026-11-29-backend-r3.md).

-- ---------------------------------------------------------------------------------------------
-- I1, N3: Waste can name the lot it came from (by expiry date); NaN is not a quantity
-- ---------------------------------------------------------------------------------------------
drop function record_waste(bigint, numeric, timestamptz, text);
create function record_waste(p_ingredient bigint, p_qty numeric, p_at timestamptz, p_reason text, p_expiry date default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_on_hand numeric;
begin
  if p_qty is null or p_qty = 'NaN'::numeric or p_qty <= 0 then
    raise exception 'Waste quantity must be more than 0';
  end if;
  select coalesce(sum(quantity), 0) into v_on_hand from stock_movements where ingredient_id = p_ingredient;
  if p_qty > v_on_hand then
    -- On-hand before and after a confirmed day would give a Recipe away, so only the Owner sees it.
    if current_setting('role') = 'rotipilot_owner' then
      raise exception 'Cannot record % as Waste: only % on hand', trim_scale(p_qty), trim_scale(v_on_hand);
    end if;
    raise exception 'Cannot record % as Waste: that is more than is on hand', trim_scale(p_qty);
  end if;
  -- expiry_date on a Waste movement names the lot it came out of (stock/lib/lots.ts).
  insert into stock_movements (ingredient_id, quantity, kind, occurred_at, note, expiry_date)
  values (p_ingredient, -p_qty, 'waste', p_at, p_reason, p_expiry);
end $$;
revoke all on function record_waste(bigint, numeric, timestamptz, text, date) from public;
grant execute on function record_waste(bigint, numeric, timestamptz, text, date) to rotipilot_owner, rotipilot_staff;

-- ---------------------------------------------------------------------------------------------
-- I2: an order is sent, received or cancelled after the Owner's OK
-- ---------------------------------------------------------------------------------------------
alter table purchase_orders add column sent_at timestamptz;

-- Closing a Delivery receives the Supplier's open orders due by that day. It runs as the
-- function's owner because Staff close Deliveries but have no access to purchase orders.
create function receive_orders_on_delivery() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update purchase_orders set status = 'received'
  where supplier_id = new.supplier_id and status in ('confirmed', 'sent')
    and deliver_on <= (new.received_at at time zone 'Asia/Kuala_Lumpur')::date;
  return null;
end $$;
revoke all on function receive_orders_on_delivery() from public;

create trigger deliveries_receive_orders after update of status on deliveries
for each row when (new.status = 'closed' and old.status is distinct from 'closed')
execute function receive_orders_on_delivery();
