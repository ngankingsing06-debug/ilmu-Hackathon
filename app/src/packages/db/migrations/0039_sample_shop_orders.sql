-- Orders in the sample shop (review r2 of the build, I-2). The judges' copy runs the sample shop, and with
-- STOCKVIA_SAMPLE_ORDERS=1 it takes pickup and door orders on it, so the judges see "customer orders → Staff
-- set it aside" (the app refuses online payment and every order in the sample shop without that setting).
--
-- An order is sample when it holds a sample product (named SMP-): the shop's own data and the sample shop never
-- mix, so such an order holds nothing else. `sample` is set by the database when its lines go in, so no path
-- that places an order can forget it, and `remove_sample_data()` (0029) now removes these orders too: before,
-- their lines went with the sample products and the orders stayed behind, empty.
--
-- Rules: skills/backend (boolean not null with a default, pinned search_path on the security definer trigger
-- function, nothing granted to PUBLIC).

alter table online_orders add column sample boolean not null default false;

-- After each line goes in: the order is sample if this line's product is. Security definer: the customer
-- page's role places orders through 0031's functions and has no grant on the table.
create function online_order_line_sample() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from products where id = new.product_id and name like 'SMP-%') then
    update online_orders set sample = true where id = new.order_id and not sample;
  end if;
  return null;
end $$;
revoke all on function online_order_line_sample() from public;
create trigger online_order_lines_sample after insert on online_order_lines
  for each row execute function online_order_line_sample();

-- The switch to the shop's own data, as 0029 wrote it, with the sample shop's orders added to what it removes.
create or replace function remove_sample_data() returns jsonb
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
  -- Orders placed in the sample shop (migration 0039): they go with their lines, customer and holds.
  insert into sample_rows select 'online_orders', id from online_orders where sample;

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
