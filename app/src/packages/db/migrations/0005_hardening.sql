-- Hardening after the code review of 2026-11-28 (findings 1–5, and 'refunded' from spec US11).
-- Staff keep doing their two jobs (receive goods, confirm production), but only through the
-- functions below; they no longer read or write the stock ledger, Returns or production rows.

-- A temporary table named like a real one would be found first by functions (finding 3).
do $$
begin
  execute format('revoke temporary on database %I from public', current_database());
end $$;

-- ---------------------------------------------------------------------------------------------
-- What Staff lose (findings 1, 2, 5)
-- ---------------------------------------------------------------------------------------------
revoke select, insert on stock_movements from rotipilot_staff;          -- consumption rows give away Recipes
revoke insert on supplier_returns from rotipilot_staff;                 -- only close_delivery creates Return drafts
revoke update (actual_quantity, confirmed_by, confirmed_at) on bake_plans from rotipilot_staff;
revoke update on deliveries from rotipilot_staff;                       -- no reopening or closing by hand
grant update (invoice_photo_ref) on deliveries to rotipilot_staff;

-- consume_for_production is now an internal step of confirm_bake_day.
alter function consume_for_production(date, timestamptz) set search_path = public, pg_temp;
revoke execute on function consume_for_production(date, timestamptz) from rotipilot_owner, rotipilot_staff;

-- ---------------------------------------------------------------------------------------------
-- What stays fixed once it happened
-- ---------------------------------------------------------------------------------------------
create function bake_plans_guard() returns trigger language plpgsql as $$
begin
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
create trigger bake_plans_guard before update or delete on bake_plans for each row execute function bake_plans_guard();

create function deliveries_guard() returns trigger language plpgsql as $$
begin
  if old.status = 'closed' then
    raise exception 'This Delivery is already closed';
  end if;
  return new;
end $$;
create trigger deliveries_guard before update on deliveries for each row execute function deliveries_guard();

create function delivery_lines_guard() returns trigger language plpgsql as $$
begin
  if (select status from deliveries where id = new.delivery_id) = 'closed' then
    raise exception 'This Delivery is already closed';
  end if;
  return new;
end $$;
create trigger delivery_lines_guard before insert or update on delivery_lines for each row execute function delivery_lines_guard();

-- ---------------------------------------------------------------------------------------------
-- The only ways in (security definer, pinned search_path)
-- ---------------------------------------------------------------------------------------------

-- The baker's "done as planned" (with changes per product name). Confirming twice with the
-- same numbers is harmless; different numbers are refused.
create function confirm_bake_day(p_date date, p_at timestamptz, p_changes jsonb, p_by text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_changes jsonb := coalesce(p_changes, '{}'::jsonb);
  v_unknown text;
begin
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
      raise exception 'Production on % is already confirmed; record a stock adjustment instead', p_date;
    end if;
    return;
  end if;

  update bake_plans b
  set actual_quantity = coalesce((v_changes ->> p.name)::int, b.planned_quantity), confirmed_by = p_by, confirmed_at = p_at
  from products p
  where p.id = b.product_id and b.bake_date = p_date;

  perform consume_for_production(p_date, p_at);
end $$;

-- Closing a Delivery: Accepted Quantity into stock, Rejected Quantity into Return drafts, once.
create function close_delivery(p_id bigint) returns void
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

  update deliveries set status = 'closed' where id = p_id;
end $$;

-- Waste: never more than what is on hand.
create function record_waste(p_ingredient bigint, p_qty numeric, p_at timestamptz, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_on_hand numeric;
begin
  if p_qty is null or p_qty <= 0 then
    raise exception 'Waste quantity must be more than 0';
  end if;
  select coalesce(sum(quantity), 0) into v_on_hand from stock_movements where ingredient_id = p_ingredient;
  if p_qty > v_on_hand then
    raise exception 'Cannot record % as Waste: only % on hand', trim_scale(p_qty), trim_scale(v_on_hand);
  end if;
  insert into stock_movements (ingredient_id, quantity, kind, occurred_at, note)
  values (p_ingredient, -p_qty, 'waste', p_at, p_reason);
end $$;

revoke all on function confirm_bake_day(date, timestamptz, jsonb, text) from public;
revoke all on function close_delivery(bigint) from public;
revoke all on function record_waste(bigint, numeric, timestamptz, text) from public;
grant execute on function confirm_bake_day(date, timestamptz, jsonb, text) to rotipilot_owner, rotipilot_staff;
grant execute on function close_delivery(bigint) to rotipilot_owner, rotipilot_staff;
grant execute on function record_waste(bigint, numeric, timestamptz, text) to rotipilot_owner, rotipilot_staff;

-- ---------------------------------------------------------------------------------------------
-- Spec US11: a Return can end as refunded.
-- ---------------------------------------------------------------------------------------------
alter table supplier_returns drop constraint supplier_returns_status_check;
alter table supplier_returns add constraint supplier_returns_status_check
  check (status in ('draft', 'requested', 'replied', 'replaced', 'refunded', 'credited', 'refused'));
