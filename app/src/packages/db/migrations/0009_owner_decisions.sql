-- The Owner's decisions of 2026-11-29 (result/grilling-log.md Q28, Q29).

-- Q29: a real bakery has POS history but no record of how many it baked. The Owner enters the
-- usual daily amount once; days before the first Bake Plan use it as an estimate.
alter table products add column usual_daily integer check (usual_daily is null or usual_daily between 0 and 100000);

-- Q28: Staff see units sold, never money. They keep the columns that count units.
revoke select on sales_lines from rotipilot_staff;
grant select (id, receipt_id, product_id, quantity) on sales_lines to rotipilot_staff;
