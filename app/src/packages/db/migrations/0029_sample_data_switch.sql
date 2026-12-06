-- Switching from the sample shop to the shop's own data (ticket real-shop/18, grilling-log Q53). The team
-- proves the system on a generated sample shop whose every name starts with `SMP-` (ticket 17); the Owner
-- connects the shop's own data alone, and the sample data goes in one confirmed step before the first real
-- import is saved, so the two never mix.
--
-- `remove_sample_data()` removes every row named SMP- (products, Suppliers, stock items, sales receipts) and
-- every row made from them, found by following the foreign keys (lines, stock movements, prices, chat
-- imports, orders, quotes…), plus the import records whose receipts were all sample and the agent's log
-- lines about those rows. Nothing else: a row that no sample row leads to stays. Set-null foreign keys are
-- not followed (the database empties them). It returns how many rows went per table.
--
-- Owner only. Security definer because several of those tables are append-only for the Owner (imports,
-- chat imports, price history, the agent's log): this function is the one way to remove sample rows from
-- them. Run it inside a transaction that is rolled back to preview the counts.
--
-- Rules: skills/backend (pinned search_path, nothing granted to PUBLIC, identity-free work table keyed by
-- table and id, no temp tables: PUBLIC has no TEMPORARY on this database since 0005).

-- The rows one call is removing. Empty between calls (the call clears it at both ends); only the function
-- touches it. Serialised with the POS import by the same advisory lock.
create table sample_rows (
  tbl text not null,
  id bigint not null,
  primary key (tbl, id)
);
revoke all on sample_rows from public;

create function remove_sample_data() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  fk record;
  t record;
  n bigint;
  added bigint;
  counts jsonb;
  moved boolean;
begin
  perform pg_advisory_xact_lock(72640003);
  delete from sample_rows;

  -- The sample rows themselves: everything named SMP-.
  insert into sample_rows select 'products', id from products where name like 'SMP-%';
  insert into sample_rows select 'suppliers', id from suppliers where name like 'SMP-%';
  insert into sample_rows select 'ingredients', id from ingredients where name like 'SMP-%';
  insert into sample_rows select 'sales_receipts', id from sales_receipts where pos_receipt_id like 'SMP-%';

  -- Everything made from them: rows that point at a sample row (any foreign key that is not set-null),
  -- again and again until nothing new is found. Import records and quote rounds point the other way: they
  -- go when every receipt (every Supplier's part) they hold is sample.
  loop
    added := 0;
    for fk in
      select c.conrelid::regclass::text as child, a.attname as col, c.confrelid::regclass::text as parent
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      join pg_attribute p on p.attrelid = c.confrelid and p.attnum = c.confkey[1] and p.attname = 'id'
      where c.contype = 'f' and cardinality(c.conkey) = 1 and c.confdeltype <> 'n'
        and c.connamespace = 'public'::regnamespace
        and exists (select 1 from pg_attribute x where x.attrelid = c.conrelid and x.attname = 'id' and x.attnum > 0 and not x.attisdropped)
    loop
      execute format(
        'insert into sample_rows select %L, c.id from %I c join sample_rows s on s.tbl = %L and s.id = c.%I on conflict do nothing',
        fk.child, fk.child, fk.parent, fk.col);
      get diagnostics n = row_count;
      added := added + n;
    end loop;
    insert into sample_rows
      select 'pos_imports', i.id from pos_imports i
      where exists (select 1 from sales_receipts r join sample_rows s on s.tbl = 'sales_receipts' and s.id = r.id where r.import_id = i.id)
        and not exists (select 1 from sales_receipts r where r.import_id = i.id
                          and not exists (select 1 from sample_rows s where s.tbl = 'sales_receipts' and s.id = r.id))
    on conflict do nothing;
    get diagnostics n = row_count;
    added := added + n;
    insert into sample_rows
      select 'quote_rounds', q.id from quote_rounds q
      where exists (select 1 from round_suppliers r join sample_rows s on s.tbl = 'round_suppliers' and s.id = r.id where r.round_id = q.id)
        and not exists (select 1 from round_suppliers r where r.round_id = q.id
                          and not exists (select 1 from sample_rows s where s.tbl = 'round_suppliers' and s.id = r.id))
    on conflict do nothing;
    get diagnostics n = row_count;
    added := added + n;
    exit when added = 0;
  end loop;

  select coalesce(jsonb_object_agg(tbl, rows), '{}'::jsonb) into counts
  from (select tbl, count(*) as rows from sample_rows group by tbl) x;

  -- The agent's log lines about sample rows (subjects are ids, not foreign keys) or naming them.
  delete from agent_events e
  where e.reason like '%SMP-%' or e.subject::text like '%SMP-%'
     or exists (
       select 1 from (values ('supplierId', 'suppliers'), ('ingredientId', 'ingredients'), ('productId', 'products'),
                             ('orderId', 'purchase_orders'), ('negotiationId', 'negotiations'), ('importId', 'pos_imports'),
                             ('chatImportId', 'chat_imports'), ('returnId', 'supplier_returns'), ('roundId', 'quote_rounds'),
                             ('deliveryId', 'deliveries')) k(key, tbl)
       join sample_rows s on s.tbl = k.tbl
       where e.subject ->> k.key ~ '^[0-9]{1,18}$' and s.id = (e.subject ->> k.key)::bigint);
  get diagnostics n = row_count;
  if n > 0 then counts := counts || jsonb_build_object('agent_events', n); end if;

  -- Rows with no id of their own that hang off a sample row (a Supplier's bank account): they go first.
  for fk in
    select c.conrelid::regclass::text as child, a.attname as col, c.confrelid::regclass::text as parent
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and cardinality(c.conkey) = 1 and c.confdeltype <> 'n'
      and c.connamespace = 'public'::regnamespace
      and not exists (select 1 from pg_attribute x where x.attrelid = c.conrelid and x.attname = 'id' and x.attnum > 0 and not x.attisdropped)
  loop
    execute format('delete from %I c using sample_rows s where s.tbl = %L and s.id = c.%I', fk.child, fk.parent, fk.col);
    get diagnostics n = row_count;
    if n > 0 then counts := counts || jsonb_build_object(fk.child, coalesce((counts ->> fk.child)::bigint, 0) + n); end if;
  end loop;

  -- Then table by table, each once nothing left to remove points at it.
  loop
    exit when not exists (select 1 from sample_rows);
    moved := false;
    for t in
      select distinct s.tbl from sample_rows s
      where not exists (
        select 1 from pg_constraint c
        where c.contype = 'f' and c.confrelid = s.tbl::regclass and c.conrelid <> c.confrelid and c.confdeltype <> 'n'
          and exists (select 1 from sample_rows r where r.tbl = c.conrelid::regclass::text))
    loop
      execute format('delete from %I c using sample_rows s where s.tbl = %L and s.id = c.id', t.tbl, t.tbl);
      delete from sample_rows where tbl = t.tbl;
      moved := true;
    end loop;
    if not moved then
      raise exception 'The sample data could not be removed: rows of % still point at each other', (select string_agg(distinct tbl, ', ') from sample_rows);
    end if;
  end loop;
  return counts;
end $$;

revoke all on function remove_sample_data() from public;
grant execute on function remove_sample_data() to rotipilot_owner;
-- Supabase grants EXECUTE on new functions to its API roles by default: not this one.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke execute on function remove_sample_data() from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke execute on function remove_sample_data() from authenticated; end if;
end $$;
