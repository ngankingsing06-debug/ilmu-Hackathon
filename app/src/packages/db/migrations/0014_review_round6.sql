-- Scoring review of 2026-11-29, round 6 (result/reviews/2026-11-29-backend-r6.md).

-- N-8: an expiry date before arrival suggests rejecting the line; what the line said before is kept,
-- so a date typed again correctly (an OCR year misread) gives it back.
alter table delivery_lines add column status_before_expiry text
  check (status_before_expiry in ('pending', 'accept_suggested', 'needs_inspection', 'reject_suggested', 'confirmed'));
grant select (status_before_expiry), update (status_before_expiry) on delivery_lines to rotipilot_staff;

-- N-9: a line the AI saw as spoiled is evidence for a Return: it can be rejected, not removed.
create or replace function remove_delivery_line(p_line bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_line record;
begin
  select l.status, l.ai_status, d.status as delivery_status into v_line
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
  if v_line.ai_status = 'spoiled' then
    raise exception 'This line cannot be removed because the AI saw it as spoiled: reject it instead, so the Return keeps its evidence';
  end if;
  delete from delivery_lines where id = p_line;
end $$;

-- N-11: changing a PIN or password ends that person's sessions.
alter table users add column session_version integer not null default 0;
