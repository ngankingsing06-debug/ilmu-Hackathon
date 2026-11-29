-- Scoring review of 2026-11-29, round 5 (result/reviews/2026-11-29-backend-r5.md).

-- I-1: a line the invoice was read wrongly into (not on the truck, read twice) can be removed, so the
-- Delivery can still be closed. Staff cannot delete rows; this function allows only that.
create function remove_delivery_line(p_line bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_line record;
begin
  select l.status, d.status as delivery_status into v_line
  from delivery_lines l join deliveries d on d.id = l.delivery_id where l.id = p_line for update of l;
  if not found then
    raise exception 'Delivery line % does not exist', p_line;
  end if;
  if v_line.delivery_status <> 'open' then
    raise exception 'This Delivery is already closed';
  end if;
  if v_line.status = 'confirmed' then
    raise exception 'This line is already confirmed: change its numbers instead';
  end if;
  delete from delivery_lines where id = p_line;
end $$;
revoke all on function remove_delivery_line(bigint) from public;
grant execute on function remove_delivery_line(bigint) to rotipilot_owner, rotipilot_staff;
