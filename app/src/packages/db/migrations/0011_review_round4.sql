-- Scoring review of 2026-11-29, round 4 (result/reviews/2026-11-29-backend-r4.md).

-- ---------------------------------------------------------------------------------------------
-- I2: many POS number receipts from 1 again every day. A receipt is its number on its day.
-- ---------------------------------------------------------------------------------------------
alter table sales_receipts drop constraint sales_receipts_pos_receipt_id_key;
create unique index sales_receipts_number_per_day on sales_receipts (pos_receipt_id, ((sold_at at time zone 'Asia/Kuala_Lumpur')::date));

-- ---------------------------------------------------------------------------------------------
-- I3, N1: a Delivery receives the Supplier's earliest open order whose every item it brought,
-- whatever the day (early or late). An order whose goods did not all come stays open (overdue).
-- ---------------------------------------------------------------------------------------------
create or replace function receive_orders_on_delivery() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order bigint;
begin
  select o.id into v_order
  from purchase_orders o
  where o.supplier_id = new.supplier_id and o.status in ('confirmed', 'sent')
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

-- ---------------------------------------------------------------------------------------------
-- I6, N2: two Waste records at once cannot both pass the on-hand check; a named lot must exist.
-- ---------------------------------------------------------------------------------------------
create or replace function record_waste(p_ingredient bigint, p_qty numeric, p_at timestamptz, p_reason text, p_expiry date default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_on_hand numeric;
  v_name text;
begin
  -- One Waste or check per ingredient at a time (READ COMMITTED would let two see the same stock).
  select name into v_name from ingredients where id = p_ingredient for update;
  if v_name is null then
    raise exception 'Ingredient % does not exist', p_ingredient;
  end if;
  -- The ledger keeps 3 decimals: less than 0.001 would be recorded as 0.
  if p_qty is null or p_qty = 'NaN'::numeric or p_qty < 0.001 then
    raise exception 'Waste quantity must be more than 0';
  end if;
  if p_expiry is not null and not exists (
    select 1 from stock_movements where ingredient_id = p_ingredient and kind = 'received' and expiry_date = p_expiry) then
    raise exception 'No % expiring on % came in: pick the lot from the use-first list', v_name, p_expiry;
  end if;
  select coalesce(sum(quantity), 0) into v_on_hand from stock_movements where ingredient_id = p_ingredient;
  if p_qty > v_on_hand then
    -- On-hand before and after a confirmed day would give a Recipe away, so only the Owner sees it.
    if current_setting('role') = 'rotipilot_owner' then
      raise exception 'Cannot record % as Waste: only % on hand', trim_scale(p_qty), trim_scale(v_on_hand);
    end if;
    raise exception 'Cannot record % as Waste: that is more than is on hand', trim_scale(p_qty);
  end if;
  insert into stock_movements (ingredient_id, quantity, kind, occurred_at, note, expiry_date)
  values (p_ingredient, -p_qty, 'waste', p_at, p_reason, p_expiry);
end $$;

-- ---------------------------------------------------------------------------------------------
-- I9, Q23: the baker's reason for a number that differs from the plan is kept.
-- ---------------------------------------------------------------------------------------------
alter table bake_plans add column change_reason text;

create function save_change_reasons(p_date date, p_reasons jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_unknown text;
begin
  select string_agg(k, ', ' order by k) into v_unknown
  from jsonb_object_keys(coalesce(p_reasons, '{}'::jsonb)) as k
  where not exists (select 1 from bake_plans b join products p on p.id = b.product_id where b.bake_date = p_date and p.name = k);
  if v_unknown is not null then
    raise exception 'Not in the Bake Plan for %: %', p_date, v_unknown;
  end if;
  update bake_plans b
  set change_reason = nullif(trim(v.reason), '')
  from products p, jsonb_each_text(coalesce(p_reasons, '{}'::jsonb)) as v(name, reason)
  where p.id = b.product_id and b.bake_date = p_date and p.name = v.name
    and b.confirmed_at is not null and b.change_reason is null;
end $$;
revoke all on function save_change_reasons(date, jsonb) from public;
grant execute on function save_change_reasons(date, jsonb) to rotipilot_owner, rotipilot_staff;
