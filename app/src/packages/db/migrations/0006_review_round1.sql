-- Fixes from the scoring review of 2026-11-29 (result/reviews/2026-11-29-backend.md).

-- ---------------------------------------------------------------------------------------------
-- B1, B5: receiving takes invoices as suppliers write them
-- ---------------------------------------------------------------------------------------------
-- Other names an invoice may use for an ingredient ("Telur" for Eggs).
alter table ingredients add column aliases text[] not null default '{}';

-- Reading the invoice again refreshes lines nobody has confirmed yet. Staff wrote these columns
-- when the line was created, so updating them shows Staff nothing new (they still cannot read unit_price).
grant update (invoice_item, unit_price) on delivery_lines to rotipilot_staff;

-- ---------------------------------------------------------------------------------------------
-- B17: an invoice price becomes the Supplier's latest price when the Delivery closes
-- B12: Staff are told a Waste is too large, but not how much is on hand
-- ---------------------------------------------------------------------------------------------
create or replace function close_delivery(p_id bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_status text;
  v_received timestamptz;
  v_waiting text;
begin
  select status, received_at into v_status, v_received from deliveries where id = p_id for update;
  if not found then
    raise exception 'Delivery % does not exist', p_id;
  end if;
  if v_status <> 'open' then
    raise exception 'This Delivery is already closed';
  end if;
  select string_agg(i.name, ', ' order by l.id) into v_waiting
  from delivery_lines l join ingredients i on i.id = l.ingredient_id
  where l.delivery_id = p_id and l.status <> 'confirmed';
  if v_waiting is not null then
    raise exception 'Still waiting for a person to confirm: %', v_waiting;
  end if;

  insert into stock_movements (ingredient_id, quantity, kind, occurred_at, delivery_line_id, expiry_date)
  select ingredient_id, accepted_quantity, 'received', v_received, id, expiry_date
  from delivery_lines where delivery_id = p_id and accepted_quantity > 0;

  insert into supplier_returns (delivery_line_id, quantity, reason, photo_ref)
  select id, rejected_quantity, coalesce(nullif(ai_defects, ''), 'rejected at Inspection'), photo_ref
  from delivery_lines where delivery_id = p_id and rejected_quantity > 0 order by id;

  -- Purchase orders and negotiation messages price from supplier_prices.
  insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on)
  select d.supplier_id, l.ingredient_id, l.unit_price, (v_received at time zone 'Asia/Kuala_Lumpur')::date
  from delivery_lines l join deliveries d on d.id = l.delivery_id
  where l.delivery_id = p_id and l.unit_price is not null order by l.id;

  update deliveries set status = 'closed' where id = p_id;
end $$;

create or replace function record_waste(p_ingredient bigint, p_qty numeric, p_at timestamptz, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_on_hand numeric;
begin
  if p_qty is null or p_qty <= 0 then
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
  insert into stock_movements (ingredient_id, quantity, kind, occurred_at, note)
  values (p_ingredient, -p_qty, 'waste', p_at, p_reason);
end $$;

-- ---------------------------------------------------------------------------------------------
-- B10: production is confirmed on its own day, shortages are named, and the Owner can correct it
-- ---------------------------------------------------------------------------------------------
-- Ingredients of a day's production whose stock is now below zero (names only: safe for Staff).
create function production_shortages(p_date date) returns text[]
language sql security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(i.name order by i.name), '{}')
  from ingredients i
  where i.id in (select r.ingredient_id from bake_plans b join recipes r on r.product_id = b.product_id
                 where b.bake_date = p_date and b.actual_quantity > 0)
    and (select coalesce(sum(m.quantity), 0) from stock_movements m where m.ingredient_id = i.id) < 0
$$;
revoke all on function production_shortages(date) from public;

drop function confirm_bake_day(date, timestamptz, jsonb, text);
create function confirm_bake_day(p_date date, p_at timestamptz, p_changes jsonb, p_by text) returns text[]
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_changes jsonb := coalesce(p_changes, '{}'::jsonb);
  v_unknown text;
  v_today date := (p_at at time zone 'Asia/Kuala_Lumpur')::date;
begin
  if p_date > v_today then
    raise exception 'Production on % cannot be confirmed before % (it is still % in the bakery)', p_date, p_date, v_today;
  end if;
  if not exists (select 1 from bake_plans where bake_date = p_date) then
    raise exception 'There is no Bake Plan for %', p_date;
  end if;
  select string_agg(k, ', ' order by k) into v_unknown
  from jsonb_object_keys(v_changes) as k
  where not exists (select 1 from bake_plans b join products p on p.id = b.product_id where b.bake_date = p_date and p.name = k);
  if v_unknown is not null then
    raise exception 'Not in the Bake Plan for %: %', p_date, v_unknown;
  end if;

  if exists (select 1 from bake_plans where bake_date = p_date and confirmed_at is not null) then
    if exists (
      select 1 from bake_plans b join products p on p.id = b.product_id
      where b.bake_date = p_date and v_changes ? p.name and (v_changes ->> p.name)::int is distinct from b.actual_quantity) then
      raise exception 'Production on % is already confirmed; the Owner can correct it', p_date;
    end if;
    return production_shortages(p_date);
  end if;

  update bake_plans b
  set actual_quantity = coalesce((v_changes ->> p.name)::int, b.planned_quantity), confirmed_by = p_by, confirmed_at = p_at
  from products p
  where p.id = b.product_id and b.bake_date = p_date;

  perform consume_for_production(p_date, p_at);
  return production_shortages(p_date);
end $$;
revoke all on function confirm_bake_day(date, timestamptz, jsonb, text) from public;
grant execute on function confirm_bake_day(date, timestamptz, jsonb, text) to rotipilot_owner, rotipilot_staff;

-- Every correction is kept, with who, when and why.
create table production_corrections (
  id bigint generated always as identity primary key,
  bake_date date not null,
  product_id bigint not null references products (id),
  from_quantity integer not null,
  to_quantity integer not null check (to_quantity >= 0),
  reason text not null check (length(trim(reason)) > 0),
  corrected_by text not null,
  corrected_at timestamptz not null
);
create index production_corrections_product_id_idx on production_corrections (product_id);
grant select on production_corrections to rotipilot_owner;

-- Confirmed production stays fixed for the app roles; only the database's own functions change it.
create or replace function bake_plans_guard() returns trigger language plpgsql as $$
begin
  if current_user not in ('rotipilot_owner', 'rotipilot_staff') then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.confirmed_at is not null then
      raise exception 'Production on % is already confirmed', old.bake_date;
    end if;
    return old;
  end if;
  if old.confirmed_at is not null and (
       new.actual_quantity is distinct from old.actual_quantity
    or new.planned_quantity is distinct from old.planned_quantity
    or new.confirmed_at is distinct from old.confirmed_at) then
    raise exception 'Production on % is already confirmed', old.bake_date;
  end if;
  return new;
end $$;

-- The Owner's correction: stock moves by the difference × Recipe, as an adjustment with the reason.
create function correct_production(p_date date, p_product bigint, p_actual integer, p_at timestamptz, p_reason text, p_by text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old integer;
begin
  if p_reason is null or length(trim(p_reason)) = 0 then
    raise exception 'A correction needs a reason';
  end if;
  if p_actual is null or p_actual < 0 then
    raise exception 'Production cannot be less than 0';
  end if;
  select actual_quantity into v_old from bake_plans
  where bake_date = p_date and product_id = p_product and confirmed_at is not null for update;
  if not found then
    raise exception 'Production of this product on % is not confirmed yet', p_date;
  end if;
  if v_old = p_actual then
    return;
  end if;
  insert into stock_movements (ingredient_id, quantity, kind, occurred_at, production_date, product_id, note)
  select r.ingredient_id, -((p_actual - v_old) * r.quantity_per_unit), 'adjustment', p_at, p_date, p_product,
         'production correction: ' || trim(p_reason)
  from recipes r where r.product_id = p_product and r.quantity_per_unit <> 0;
  update bake_plans set actual_quantity = p_actual where bake_date = p_date and product_id = p_product;
  insert into production_corrections (bake_date, product_id, from_quantity, to_quantity, reason, corrected_by, corrected_at)
  values (p_date, p_product, v_old, p_actual, trim(p_reason), p_by, p_at);
end $$;
revoke all on function correct_production(date, bigint, integer, timestamptz, text, text) from public;
grant execute on function correct_production(date, bigint, integer, timestamptz, text, text) to rotipilot_owner;
