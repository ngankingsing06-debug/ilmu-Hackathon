-- Less waste, review round 1 (ticket real-shop/20): a batch takes one way at a time, so nothing is counted twice.
-- A clearance, a set, or a donation waiting for its pickup keeps the others off the same batch (stock item + date).
-- A donation once recorded puts what was not taken back on the list, so it no longer blocks.
-- It stands alone: it needs nothing from ticket 19's migrations.
create function refuse_second_way_for_batch() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Two taps at once on one batch wait for each other here.
  perform pg_advisory_xact_lock(hashtext('waste_rescues'), new.stock_item_id::integer);
  if exists (
    select 1 from waste_rescues r
    where r.stock_item_id = new.stock_item_id and r.expiry_date = new.expiry_date and r.id is distinct from new.id
      and (r.kind in ('clearance', 'set') or r.recorded_at is null)
  ) then
    raise exception 'This batch already has one way (a clearance, a set or a waiting donation)';
  end if;
  return new;
end $$;
revoke all on function refuse_second_way_for_batch() from public;
create trigger waste_rescues_one_way before insert on waste_rescues
for each row execute function refuse_second_way_for_batch();
