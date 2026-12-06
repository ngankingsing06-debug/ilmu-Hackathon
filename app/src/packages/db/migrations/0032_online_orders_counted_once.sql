-- Counting each online sale once, in stock and in baskets (ticket real-shop/11, slice 5; spec "Counting each
-- sale once"). An online order is rung up in the POS when the money is taken, with the order number in the
-- POS note. Until the POS import that contains that receipt arrives, the order's items stay reserved, so
-- stock is reduced exactly once: by the reservation before the import, by the POS line after it.
--
--   * The import now keeps the receipt's note (sales_receipts.note).
--   * match_online_orders(): for every order that was rung up and has no receipt yet, the receipt whose note
--     names the order, else the one receipt of the ring-up day that contains all of the order's lines (it may
--     have more). Two or more possible receipts: nothing is linked, the Owner chooses. A linked order's
--     reservation is released (the POS line counts now).
--   * No receipt once the imports cover a day past the ring-up: the order is marked unmatched. Its
--     reservation STAYS, so it goes on counting from the online order; a receipt that turns up later is
--     still linked (and only then is the reservation released), so the sale is never counted twice.
--   * An import undone after it was matched: the order is held in the count again.
--
-- Rules: skills/backend (FK indexed, nothing granted to PUBLIC, pinned search_path). Owner only; Staff and the
-- customer role get nothing here.

alter table sales_receipts add column note text check (note is null or length(note) <= 200);

alter table online_orders
  add column pos_receipt_id bigint references sales_receipts (id) on delete set null,
  add column matched_at timestamptz,
  add column matched_how text check (matched_how in ('note', 'lines', 'owner')),
  -- The imports reached a day past the ring-up without this order's receipt: it counts from the online order.
  add column unmatched_at timestamptz,
  -- The Owner read the count-check line for this order.
  add column count_seen_at timestamptz,
  add constraint online_orders_matched_together check ((matched_at is null) = (matched_how is null));
-- A POS receipt is one order's at most; also the index of the foreign key.
create unique index online_orders_pos_receipt_id_idx on online_orders (pos_receipt_id) where pos_receipt_id is not null;
grant update (count_seen_at) on online_orders to rotipilot_owner;

-- The receipts that could be this order's when its note does not say: on the ring-up day, not another
-- order's, holding every one of the order's items in at least the ordered quantity (the total is ignored: a
-- customer may add items at the counter).
create function online_order_receipt_candidates(p_order_id bigint) returns table (receipt_id bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  with o as (
    select (x.rung_up_at at time zone 'Asia/Kuala_Lumpur')::date as day from online_orders x where x.id = p_order_id and x.rung_up_at is not null
  ), need as (
    select l.product_id, sum(l.quantity) as quantity from online_order_lines l where l.order_id = p_order_id group by l.product_id
  ), have as (
    select r.id as receipt_id, s.product_id, sum(s.quantity) as quantity
    from o join sales_receipts r on (r.sold_at at time zone 'Asia/Kuala_Lumpur')::date = o.day
    join sales_lines s on s.receipt_id = r.id
    where not exists (select 1 from online_orders taken where taken.pos_receipt_id = r.id)
    group by r.id, s.product_id
  )
  select h.receipt_id
  from have h join need n on n.product_id = h.product_id and h.quantity >= n.quantity
  group by h.receipt_id
  having count(*) = (select count(*) from need)
$$;
revoke all on function online_order_receipt_candidates(bigint) from public;
grant execute on function online_order_receipt_candidates(bigint) to rotipilot_owner;

create function match_online_orders(p_now timestamptz) returns jsonb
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
  -- One at a time with placing orders (the same lock): availability is read while reservations change here.
  perform pg_advisory_xact_lock(72640011);

  -- A matched receipt is gone (its import was undone): the order is held in the count again.
  for o in select * from online_orders where matched_at is not null and pos_receipt_id is null loop
    update reservations set released_at = null where order_id = o.id and released_at = o.matched_at;
    update online_orders set matched_at = null, matched_how = null where id = o.id;
  end loop;

  select max(covers_to) into v_covered from pos_imports where undone_at is null;

  -- Only orders the money was taken for and that were rung up: a "not home" or a cancelled order has no
  -- POS line to look for, and a door order is not rung up until the driver is back.
  for o in
    select * from online_orders
    where status in ('picked_up', 'handed_over') and rung_up_at is not null and pos_receipt_id is null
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
      -- The POS line reduces the ledger now: the reservation has done its part.
      update reservations set released_at = p_now where order_id = o.id and released_at is null;
      v_matched := v_matched || jsonb_build_object('order', o.order_number, 'how', v_how, 'late', o.unmatched_at is not null);
    elsif coalesce(cardinality(v_ids), 0) > 1 then
      -- More than one receipt could be it: no guess. The Owner gets one line with the candidates.
      v_ambiguous := v_ambiguous || jsonb_build_object('order', o.order_number, 'candidates', to_jsonb(v_ids));
    elsif o.unmatched_at is null and v_covered is not null
          and v_covered > (o.rung_up_at at time zone 'Asia/Kuala_Lumpur')::date then
      update online_orders set unmatched_at = p_now where id = o.id;
      v_unmatched := v_unmatched || to_jsonb(o.order_number);
    end if;
  end loop;
  return jsonb_build_object('matched', v_matched, 'unmatched', v_unmatched, 'ambiguous', v_ambiguous);
end $$;
revoke all on function match_online_orders(timestamptz) from public;
grant execute on function match_online_orders(timestamptz) to rotipilot_owner;

-- The Owner's choice between candidate receipts. Only a receipt that could be the order's is accepted.
create function link_online_order_receipt(p_now timestamptz, p_order text, p_receipt bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint;
begin
  perform pg_advisory_xact_lock(72640011);
  select id into v_id from online_orders
  where order_number = p_order and status in ('picked_up', 'handed_over') and rung_up_at is not null and pos_receipt_id is null;
  if not found then raise exception 'That order is not waiting for a receipt'; end if;
  if not exists (select 1 from online_order_receipt_candidates(v_id) c where c.receipt_id = p_receipt) then
    raise exception 'That receipt cannot be this order''s: it does not hold all of its items on that day';
  end if;
  update online_orders set pos_receipt_id = p_receipt, matched_at = p_now, matched_how = 'owner' where id = v_id;
  update reservations set released_at = p_now where order_id = v_id and released_at is null;
end $$;
revoke all on function link_online_order_receipt(timestamptz, text, bigint) from public;
grant execute on function link_online_order_receipt(timestamptz, text, bigint) to rotipilot_owner;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on all functions in schema public from %I', api_role);
    end if;
  end loop;
end $$;
