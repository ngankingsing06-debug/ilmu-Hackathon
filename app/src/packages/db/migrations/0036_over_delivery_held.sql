-- Over-delivery is never paid or stocked without the Owner (build review round 1, gap 2: 99,999 arrived against
-- 360 became "Pay RM 1193714.10" and a Billplz payout). For a Delivery that brings a known order:
--   * more than 1.5 × the ordered quantity is refused as a typing error when the line is confirmed;
--   * on closing, what was accepted beyond the order is held (`extra_quantity`, `extra_decision = 'held'`):
--     not in stock, not in the amount due (accepted × agreed price), and payment waits;
--   * the Owner keeps it (stock up, paid at the agreed price) or sends it back (a Return draft), once,
--     through decide_extra.

alter table delivery_lines
  add column extra_quantity numeric(12,3) not null default 0 check (extra_quantity >= 0),
  add column extra_decision text check (extra_decision in ('held', 'kept', 'returned')),
  add constraint delivery_lines_extra_held check ((extra_decision = 'held') = (extra_quantity > 0));

-- delivered = accepted + rejected + held extra.
alter table delivery_lines drop constraint delivery_lines_quantities_add_up;
alter table delivery_lines add constraint delivery_lines_quantities_add_up check (
  status <> 'confirmed'
  or (accepted_quantity >= 0 and rejected_quantity >= 0
      and accepted_quantity + rejected_quantity + extra_quantity = delivered_quantity)
);

-- A closed Delivery stays as it was, except a held extra decided through decide_extra (it runs as the function
-- owner, never as an app role).
create or replace function delivery_lines_guard() returns trigger language plpgsql as $$
begin
  if (select status from deliveries where id = new.delivery_id) = 'closed' then
    if tg_op = 'UPDATE' and old.extra_decision = 'held'
       and current_user not in ('rotipilot_owner', 'rotipilot_staff', 'rotipilot_customer_web') then
      return new;
    end if;
    raise exception 'This Delivery is already closed';
  end if;
  return new;
end $$;

-- "99,999 arrived against 360 ordered" is a slip of the finger, whoever typed it. Security definer: Staff
-- never read order lines (they carry prices), but the check needs the ordered quantity.
create or replace function delivery_lines_against_order() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order bigint;
  v_ordered numeric;
  v_total numeric;
  v_item text;
begin
  if new.status <> 'confirmed' or new.delivered_quantity is null then
    return new;
  end if;
  select purchase_order_id into v_order from deliveries where id = new.delivery_id;
  if v_order is null then
    return new;
  end if;
  select coalesce(sum(quantity), 0) into v_ordered from purchase_order_lines where order_id = v_order and ingredient_id = new.ingredient_id;
  if v_ordered <= 0 then
    return new; -- not on the order: all of it is held for the Owner on closing
  end if;
  select new.delivered_quantity + coalesce(sum(delivered_quantity), 0) into v_total
  from delivery_lines where delivery_id = new.delivery_id and ingredient_id = new.ingredient_id and status = 'confirmed' and id <> new.id;
  if v_total > v_ordered * 1.5 then
    select name into v_item from ingredients where id = new.ingredient_id;
    raise exception '%: % arrived but % were ordered. More than 1.5 × the order is a typing error: count again',
      v_item, trim_scale(v_total), trim_scale(v_ordered);
  end if;
  return new;
end $$;
revoke all on function delivery_lines_against_order() from public;
create trigger delivery_lines_against_order before insert or update on delivery_lines
  for each row execute function delivery_lines_against_order();

create or replace function close_delivery(p_id bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_status text;
  v_received timestamptz;
  v_waiting text;
  v_order bigint;
begin
  select status, received_at, purchase_order_id into v_status, v_received, v_order from deliveries where id = p_id for update;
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

  -- Accepted beyond what was ordered (per item, over all its lines, earliest line first) is held, not received.
  if v_order is not null then
    with l as (
      select dl.id, dl.accepted_quantity as accepted,
             coalesce((select sum(pl.quantity) from purchase_order_lines pl where pl.order_id = v_order and pl.ingredient_id = dl.ingredient_id), 0) as ordered,
             coalesce(sum(dl.accepted_quantity) over (partition by dl.ingredient_id order by dl.id rows between unbounded preceding and 1 preceding), 0) as before
      from delivery_lines dl where dl.delivery_id = p_id
    ), x as (
      select id, accepted, least(accepted, greatest(ordered - before, 0)) as keep from l
    )
    update delivery_lines d set accepted_quantity = x.keep, extra_quantity = x.accepted - x.keep, extra_decision = 'held'
    from x where d.id = x.id and x.accepted > x.keep;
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

-- The Owner's tap on a held extra: keep it (into stock on the same receipt, paid at the agreed price) or send
-- it back (a Return draft). Once.
create or replace function decide_extra(p_line bigint, p_keep boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_line record;
  v_received timestamptz;
begin
  select l.id, l.ingredient_id, l.extra_quantity, l.extra_decision, l.expiry_date, d.received_at
    into v_line
  from delivery_lines l join deliveries d on d.id = l.delivery_id where l.id = p_line for update of l;
  if not found or v_line.extra_decision is distinct from 'held' then
    raise exception 'Nothing extra is waiting on this item';
  end if;
  v_received := v_line.received_at;
  if p_keep then
    update delivery_lines set accepted_quantity = accepted_quantity + extra_quantity, extra_quantity = 0, extra_decision = 'kept' where id = p_line;
    update stock_movements set quantity = quantity + v_line.extra_quantity where delivery_line_id = p_line and kind = 'received';
    if not found then
      insert into stock_movements (ingredient_id, quantity, kind, occurred_at, delivery_line_id, expiry_date)
      values (v_line.ingredient_id, v_line.extra_quantity, 'received', v_received, p_line, v_line.expiry_date);
    end if;
  else
    update delivery_lines set rejected_quantity = rejected_quantity + extra_quantity, extra_quantity = 0, extra_decision = 'returned' where id = p_line;
    insert into supplier_returns (delivery_line_id, quantity, reason) values (p_line, v_line.extra_quantity, 'more than was ordered: sent back');
  end if;
end $$;
revoke all on function decide_extra(bigint, boolean) from public;
grant execute on function decide_extra(bigint, boolean) to rotipilot_owner;
