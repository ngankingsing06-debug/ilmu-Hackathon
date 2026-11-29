-- Scoring review of 2026-11-29, round 7 (result/reviews/2026-11-29-backend-r7.md).

-- I-4: two people confirming the same day at once (Postgres, several connections) both passed the
-- "already confirmed" check, so production said 50 and stock was consumed for 70. The day's rows are
-- now locked first; the second waits, sees the first, and is refused when its numbers differ.
create or replace function confirm_bake_day(p_date date, p_at timestamptz, p_changes jsonb, p_by text) returns text[]
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_changes jsonb := coalesce(p_changes, '{}'::jsonb);
  v_unknown text;
  v_today date := (p_at at time zone 'Asia/Kuala_Lumpur')::date;
begin
  if p_date > v_today then
    raise exception 'Production on % cannot be confirmed before % (it is still % in the bakery)', p_date, p_date, v_today;
  end if;
  perform 1 from bake_plans where bake_date = p_date for update;
  if not found then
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
  where p.id = b.product_id and b.bake_date = p_date and b.confirmed_at is null;

  perform consume_for_production(p_date, p_at);
  return production_shortages(p_date);
end $$;

-- N-3: eggs and other goods counted in pieces are thrown away in whole pieces.
create or replace function record_waste(p_ingredient bigint, p_qty numeric, p_at timestamptz, p_reason text, p_expiry date default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_on_hand numeric;
  v_name text;
  v_unit text;
begin
  -- One Waste or check per ingredient at a time (READ COMMITTED would let two see the same stock).
  select name, unit into v_name, v_unit from ingredients where id = p_ingredient for update;
  if v_name is null then
    raise exception 'Ingredient % does not exist', p_ingredient;
  end if;
  -- The ledger keeps 3 decimals: less than 0.001 would be recorded as 0.
  if p_qty is null or p_qty = 'NaN'::numeric or p_qty < 0.001 then
    raise exception 'Waste quantity must be more than 0';
  end if;
  if v_unit = 'pcs' and p_qty <> trunc(p_qty) then
    raise exception '% are counted in whole pcs: enter a whole number', v_name;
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
