-- What Staff screens remember beyond the business tables, for the real shop (ticket real-shop/14): a
-- Delivery half received (which open Delivery it is, the numbers picked, the return methods), the day's
-- shelf check, and the lots each person threw away today. The demo keeps these in its process; a Vercel
-- function instance comes and goes, so the shop keeps them here as JSON documents, like owner_memory (0019).
--
-- `staff_name` is whose document it is: a Staff member's name for their own (lots they threw away, the
-- waste taps already recorded), or '' for the shop's shared ones (a Delivery any Staff member may carry
-- on with, the day's one shelf check). `version` makes every write a compare-and-set
-- (screens/lib/staff-memory-store.ts).
--
-- Who may do what (ADR-0006, enforced here, not by callers): Staff read and write the shop's documents
-- and their own, never another person's; the Owner reads every document (Today's checks, Returns handed
-- to the driver, the shelf check's changes) and writes none. No delete for anyone.
create table staff_memory (
  staff_name text not null check (length(staff_name) <= 80),
  key text not null check (key ~ '^(own|day:[0-9]{4}-[0-9]{2}-[0-9]{2}|delivery:[A-Za-z0-9._-]{1,80})$'),
  doc jsonb not null,
  version bigint not null check (version > 0),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (staff_name, key),
  -- A person's own document holds only what is theirs; the shop's hold the shared ones.
  check ((staff_name = '') = (key <> 'own'))
);

alter table staff_memory enable row level security;
alter table staff_memory force row level security;

create policy staff_memory_owner_reads on staff_memory for select to rotipilot_owner using (true);
create policy staff_memory_staff_own_and_shop on staff_memory for all to rotipilot_staff
  using (staff_name = '' or staff_name = current_setting('app.actor_name', true))
  with check (
    (staff_name = '' or staff_name = current_setting('app.actor_name', true))
    and updated_by = current_setting('app.actor_name', true)
  );

grant select on staff_memory to rotipilot_owner;
grant select, insert, update on staff_memory to rotipilot_staff;
