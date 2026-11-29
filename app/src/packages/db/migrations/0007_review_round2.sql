-- Fixes from the scoring review of 2026-11-29, round 2 (result/reviews/2026-11-29-backend-r2.md).

-- N7: a Delivery with no lines is not a Delivery anyone checked.
-- R6: goods that were already expired when they arrived say so on their Return draft.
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
  if not exists (select 1 from delivery_lines where delivery_id = p_id) then
    raise exception 'This Delivery has no lines: read the invoice or add the lines first';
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
  select id, rejected_quantity,
         coalesce(nullif(concat_ws('; ',
                    nullif(ai_defects, ''),
                    case when expiry_date < (v_received at time zone 'Asia/Kuala_Lumpur')::date
                         then format('expired on %s, before it arrived', expiry_date) end), ''),
                  'rejected at Inspection'),
         photo_ref
  from delivery_lines where delivery_id = p_id and rejected_quantity > 0 order by id;

  -- Purchase orders and negotiation messages price from supplier_prices. A price in a unit the
  -- ingredient is not counted in never reaches a line (receiving leaves it null).
  insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on)
  select d.supplier_id, l.ingredient_id, l.unit_price, (v_received at time zone 'Asia/Kuala_Lumpur')::date
  from delivery_lines l join deliveries d on d.id = l.delivery_id
  where l.delivery_id = p_id and l.unit_price is not null order by l.id;

  update deliveries set status = 'closed' where id = p_id;
end $$;
