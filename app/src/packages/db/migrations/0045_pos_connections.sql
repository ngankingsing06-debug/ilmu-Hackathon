-- A connected POS (design pic/stockvia-shop-8-pos-connect.png, screens 37–43; Loyverse first). Rules:
-- skills/backend (identity ids, timestamptz, text + check for enums, every FK indexed, nothing granted to
-- PUBLIC). Owner only: the key opens the shop's whole POS account.
--
-- The key is kept sealed (AES-256-GCM, key from the server's POS_KEY_SECRET), so a database dump shows only
-- ciphertext and the key's last 4 characters. One live connection at a time; a disconnected row stays as the
-- record (its key is wiped).

alter table pos_imports drop constraint pos_imports_source_check;
alter table pos_imports add constraint pos_imports_source_check check (source in ('owner', 'upload_link', 'setup', 'pos'));

create table pos_connections (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('loyverse')),
  store_id text check (store_id is null or length(store_id) between 1 and 200),
  store_name text check (store_name is null or length(store_name) between 1 and 200),
  sealed_key text check (sealed_key is null or length(sealed_key) between 1 and 4000),
  key_ends text not null check (length(key_ends) between 1 and 8),
  -- The one sale notification Stockvia added in the POS (removed on disconnect).
  notification_id text check (notification_id is null or length(notification_id) between 1 and 200),
  connected_at timestamptz not null,
  -- The first pull: when it was imported (it may have brought nothing) and its import record (for Undo).
  first_imported_at timestamptz,
  first_import_id bigint references pos_imports (id),
  -- The latest change the POS reported; the next check asks from a little before it.
  synced_until timestamptz,
  last_sale_at timestamptz,
  last_check_at timestamptz,
  state text not null default 'connected' check (state in ('connected', 'retrying', 'refused')),
  failing_since timestamptz,
  -- Set when the trouble reached the Owner's bell (refused twice, or failing for 3 hours); cleared when it works.
  owner_told_at timestamptz,
  refusals integer not null default 0 check (refusals >= 0),
  last_problem text check (last_problem is null or length(last_problem) between 1 and 500),
  disconnected_at timestamptz,
  constraint pos_connections_wiped check (disconnected_at is null or sealed_key is null)
);
create index pos_connections_first_import_id_idx on pos_connections (first_import_id);
create unique index pos_connections_one_live on pos_connections ((true)) where disconnected_at is null;

grant select, insert, update on pos_connections to rotipilot_owner;
