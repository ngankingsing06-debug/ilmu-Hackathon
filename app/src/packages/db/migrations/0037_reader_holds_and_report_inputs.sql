-- Quote reader v2 (2026-12-06): the reader finds in a Supplier's words what the Owner must decide, and the
-- negotiation loop holds the item with that reason: a tier or two prices for the item (`tiered`), a pack that
-- does not match supplier_items (`pack`), a reply that does not say SST in or out (`sst`), ILMU and the code
-- reader reading different prices (`disagree`).
alter table round_offers drop constraint round_offers_hold_kind_check;
alter table round_offers add constraint round_offers_hold_kind_check check (hold_kind in (
  'unread', 'no_price', 'over_limit', 'over_first_offer', 'out_of_rounds', 'late', 'no_arrival', 'first_price', 'baseline', 'order_limit',
  'tiered', 'pack', 'sst', 'disagree'
));

-- The Owner's reports are cached until something they are computed from changes (screens/lib/report-cache).
-- The cache was keyed on pg_current_snapshot(), which moves on every committed write, so the Owner's own
-- foreground-minutes beacon (an agent_events row every minute) threw the cache away. Each transaction that
-- writes a report input adds one row here; the reports' version is the newest id. Insert-only: concurrent
-- writers never wait on each other, and the row is visible only once its transaction commits.
create table report_input_changes (
  id bigint generated always as identity primary key,
  at timestamptz not null default now()
);
grant select on report_input_changes to rotipilot_owner;

-- One row per writing transaction, whoever writes (Staff receiving moves stock too): security definer, so the
-- app roles need no insert grant. Truncate counts as a change as well.
create or replace function note_report_input_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('rotipilot.report_input_tx', true), '') <> txid_current()::text then
    insert into report_input_changes default values;
    perform set_config('rotipilot.report_input_tx', txid_current()::text, true);
  end if;
  return null;
end $$;
revoke all on function note_report_input_change() from public;

-- The report inputs: sales and their imports (and Undo), products and stock items, stock movements, purchase
-- orders, Suppliers' prices (the catalogue's cost) and the festive factors the forecast reads.
do $$
declare
  t text;
begin
  foreach t in array array['sales_receipts', 'sales_lines', 'pos_imports', 'products', 'ingredients', 'stock_movements',
                           'purchase_orders', 'purchase_order_lines', 'supplier_prices', 'festive_days', 'festive_uplifts'] loop
    execute format('create trigger %I after insert or update or delete on %I for each statement execute function note_report_input_change()', t || '_report_inputs', t);
    execute format('create trigger %I after truncate on %I for each statement execute function note_report_input_change()', t || '_report_inputs_truncate', t);
  end loop;
end $$;
