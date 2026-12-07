-- Owner pages on a shop of real size (2026-12-07): the Buy list is worked out again after a quote, a delivery or a
-- season buy, and rewrites its draft orders. 0037 noted that as a change to every report, so Today read nine
-- weeks of sales lines again (about a second on the sample shop) though no sale had changed. Each change now
-- says which table it was in: the sales reads (screens/lib/report-cache) are kept until a sale, an import, a
-- product, a stock item or a stock movement changes; the reports that read orders or prices still move on any.

alter table report_input_changes add column source text;
comment on column report_input_changes.source is 'The table written (0041); null on rows noted before 0041.';
-- The newest change per table: max(id) for a few sources, each one step of this index.
create index report_input_changes_source_id on report_input_changes (source, id);

-- One row per writing transaction and table (was one per transaction). Still insert-only and security definer.
create or replace function note_report_input_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  setting text := 'rotipilot.report_input_' || TG_TABLE_NAME;
begin
  if coalesce(current_setting(setting, true), '') <> txid_current()::text then
    insert into report_input_changes (source) values (TG_TABLE_NAME);
    perform set_config(setting, txid_current()::text, true);
  end if;
  return null;
end $$;
revoke all on function note_report_input_change() from public;
