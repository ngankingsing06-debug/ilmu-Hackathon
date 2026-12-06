-- Setup import and the upload-only link (ticket real-shop/09, spec "Decimal sales quantities", "Every POS
-- product known", "Per-Supplier packs", "Upload-only device link", "Backfill quotes", "Price baseline").
-- Owner only, except the sales columns Staff already read. Rules: skills/backend (identity ids, numeric
-- money, text + check for enums, every FK indexed, nothing granted to PUBLIC).

-- Every import is kept with where it came from, so it can be listed on the Owner home page and undone
-- for 24 hours. `undone_at`: the import was taken back; its receipts, lines, stock movements and the
-- products it added are gone, the row stays as the record.
alter table pos_imports
  add column source text not null default 'owner' check (source in ('owner', 'upload_link', 'setup')),
  add column refunds integer not null default 0 check (refunds >= 0),
  add column voids integer not null default 0 check (voids >= 0),
  add column new_products integer not null default 0 check (new_products >= 0),
  add column undone_at timestamptz;
-- The counts are written once the import's lines are in (the row exists first: products it adds point to it).
grant update (receipts, lines, refunds, voids, new_products, undone_at) on pos_imports to rotipilot_owner;

-- Sold by weight: 0.5 kg is a sale. A refund is a negative line (its own receipt, or an exchange);
-- a void that cancels a line on the same receipt is netted before anything is stored.
alter table sales_lines drop constraint sales_lines_quantity_check;
alter table sales_lines alter column quantity type numeric(12,3);
alter table sales_lines
  add constraint sales_lines_quantity_not_zero check (quantity <> 0),
  -- The receipt a refund line gives back (the POS's `refund_of` column), when the export names it.
  add column refund_of_receipt_id bigint references sales_receipts (id) on delete set null,
  add column import_id bigint references pos_imports (id),
  add constraint sales_lines_refund_of_negative check (refund_of_receipt_id is null or quantity < 0);
create index sales_lines_refund_of_receipt_id_idx on sales_lines (refund_of_receipt_id);
create index sales_lines_import_id_idx on sales_lines (import_id);

-- A trade (wholesale) receipt: marked by the POS (`customer_type = trade`), or more than 15 distinct
-- products on one receipt. Basket mining keeps them apart (spec "Wholesale receipts apart").
alter table sales_receipts
  add column trade text check (trade in ('marked', 'lines')),
  add column import_id bigint references pos_imports (id);
create index sales_receipts_import_id_idx on sales_receipts (import_id);

-- Every POS product is a catalogue entry; the import adds the ones it has not seen (no stock link).
alter table products add column added_by_import bigint references pos_imports (id);
create index products_added_by_import_idx on products (added_by_import);

-- A refund of a linked product goes back to stock.
alter table stock_movements drop constraint stock_movements_kind_check;
alter table stock_movements drop constraint stock_movements_sign;
alter table stock_movements drop constraint stock_movements_sale_source;
alter table stock_movements
  add constraint stock_movements_kind_check check (kind in ('received', 'consumed', 'waste', 'adjustment', 'sold', 'refunded')),
  add constraint stock_movements_sign check (
    (kind in ('received', 'refunded') and quantity > 0)
    or (kind in ('consumed', 'waste', 'sold') and quantity < 0)
    or (kind = 'adjustment' and quantity <> 0)
  ),
  add constraint stock_movements_sale_source check ((kind in ('sold', 'refunded')) = (sale_line_id is not null));

-- Per-Supplier packs and names (spec "supplier_items"): what one Supplier calls an item, its code, how many
-- of the shop's units one of their packs holds (1 bag = 25 kg; 1 case = 50 boxes), and the Contract flag.
-- `names`: the Supplier's own words for the item, which the chat reader matches; a line it cannot match is
-- never guessed.
create table supplier_items (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id) on delete cascade,
  ingredient_id bigint not null references ingredients (id) on delete cascade,
  names text[] not null check (cardinality(names) between 1 and 12),
  code text check (length(trim(code)) between 1 and 60),
  units_per_pack numeric(12,3) not null check (units_per_pack > 0),
  pack_label text check (length(trim(pack_label)) between 1 and 80),
  contract boolean not null default false,
  constraint supplier_items_once unique (supplier_id, ingredient_id, units_per_pack)
);
create index supplier_items_ingredient_id_idx on supplier_items (ingredient_id);
grant select, insert, update, delete on supplier_items to rotipilot_owner;

-- The upload-only link for the POS computer: only the sha256 of its token is kept. Revoked by the Owner.
create table upload_links (
  id bigint generated always as identity primary key,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  label text not null check (length(trim(label)) between 1 and 60),
  created_at timestamptz not null,
  revoked_at timestamptz
);
grant select, insert on upload_links to rotipilot_owner;
grant update (revoked_at) on upload_links to rotipilot_owner;

-- Every upload through a link, refused or not: the 10-an-hour limit counts them.
create table link_uploads (
  id bigint generated always as identity primary key,
  link_id bigint not null references upload_links (id),
  at timestamptz not null,
  outcome text not null check (outcome in ('imported', 'refused')),
  reason text check (char_length(reason) <= 300),
  import_id bigint references pos_imports (id)
);
create index link_uploads_link_id_at_idx on link_uploads (link_id, at);
create index link_uploads_import_id_idx on link_uploads (import_id);
grant select, insert on link_uploads to rotipilot_owner;
alter table pos_imports add column link_id bigint references upload_links (id);
create index pos_imports_link_id_idx on pos_imports (link_id);

-- A Supplier chat export read into price history (spec "Backfill quotes"). The file itself is never stored:
-- it is read in memory and dropped; `file_deleted_at` records when.
create table chat_imports (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id),
  file_name text not null check (char_length(file_name) between 1 and 200),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  imported_at timestamptz not null,
  messages integer not null check (messages >= 0),
  prices integer not null check (prices >= 0),
  matched integer not null check (matched >= 0),
  held integer not null check (held >= 0),
  file_deleted_at timestamptz not null
);
create index chat_imports_supplier_id_idx on chat_imports (supplier_id);
grant select, insert on chat_imports to rotipilot_owner;

-- One price read from a Supplier's chat, with the words and the line it came from. `kept` prices are price
-- history and baselines; `held` ones wait for the Owner (unclear pack, no item); `superseded` ones were
-- corrected later in the chat. A kept price newer than the price on record also becomes the price on record
-- (`supplier_prices`, `price_id`), so it is the baseline the agent's holds compare with.
create table price_history (
  id bigint generated always as identity primary key,
  chat_import_id bigint not null references chat_imports (id),
  supplier_id bigint not null references suppliers (id),
  supplier_item_id bigint references supplier_items (id) on delete set null,
  ingredient_id bigint references ingredients (id),
  quoted_at timestamptz not null,
  stated_price numeric(12,2) not null check (stated_price > 0),
  per text not null check (per in ('pack', 'unit', 'kg')),
  units_per_pack numeric(12,3) check (units_per_pack > 0),
  unit_price numeric(12,4) check (unit_price > 0),
  valid_until date,
  source_line integer check (source_line > 0),
  source_message integer check (source_message > 0),
  source_words text not null check (char_length(source_words) between 1 and 2000),
  status text not null check (status in ('kept', 'held', 'superseded')),
  hold_reason text check (char_length(hold_reason) <= 300),
  supersedes bigint references price_history (id),
  price_id bigint references supplier_prices (id),
  constraint price_history_kept_is_priced check (status = 'held' or (ingredient_id is not null and unit_price is not null)),
  constraint price_history_held_has_reason check ((status = 'held') = (hold_reason is not null))
);
create index price_history_chat_import_id_idx on price_history (chat_import_id);
create index price_history_supplier_id_idx on price_history (supplier_id);
create index price_history_supplier_item_id_idx on price_history (supplier_item_id);
create index price_history_ingredient_id_idx on price_history (ingredient_id);
create index price_history_supersedes_idx on price_history (supersedes);
create index price_history_price_id_idx on price_history (price_id);
grant select, insert on price_history to rotipilot_owner;
