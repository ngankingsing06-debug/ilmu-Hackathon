-- Suppliers on Telegram (ADR-0012, ticket real-shop/05). A shop bot cannot start a chat: the Owner sends
-- each Supplier a link `t.me/<bot>?start=<code>` once (by WhatsApp), and the Supplier's tap binds their
-- chat to the Supplier. After that every message in and out is kept here, and the Owner reads it as one
-- conversation per Supplier.
--
-- Owner only (ADR-0006): messages carry prices and names. Staff get no grant at all. Messages, files and
-- webhook receipts are append-only by grants (select and insert, nothing else).

-- The links the Owner made. Only the code's sha256 is kept, so the link is shown once, when it is made.
-- A code binds one chat once (`used_at`); making a new link or cancelling it revokes the live one.
create table supplier_link_codes (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id) on delete cascade,
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  check (used_at is null or revoked_at is null)
);
create index supplier_link_codes_supplier_id_idx on supplier_link_codes (supplier_id);
-- At most one live link per Supplier.
create unique index supplier_link_codes_one_live on supplier_link_codes (supplier_id) where used_at is null and revoked_at is null;

-- The chat each Supplier's tap bound. One chat belongs to one Supplier; a new tap (a new phone) replaces it.
create table supplier_chats (
  supplier_id bigint primary key references suppliers (id) on delete cascade,
  -- Telegram chat ids are 64-bit and may be negative (groups); kept as text, as the Bot API port gives them.
  chat_id text not null unique check (chat_id ~ '^-?[0-9]{1,20}$'),
  -- Who tapped, as Telegram named them ("Ah Seng"), for the Owner to recognise.
  tapped_by text check (length(tapped_by) <= 200),
  bound_at timestamptz not null
);

-- Every Telegram update the webhook accepted, once (`update_id` is Telegram's own, unique per bot):
-- a repeated update finds its row and changes nothing. `outcome` is what it did; `answer` is what the bot
-- said back to a chat that is not a Supplier's (a wrong or used link), which has no conversation to go in.
create table telegram_updates (
  update_id bigint primary key,
  received_at timestamptz not null,
  body jsonb not null,
  outcome text not null check (outcome in ('bound', 'refused', 'message', 'stranger')),
  supplier_id bigint references suppliers (id) on delete set null,
  answer text check (length(answer) <= 4096)
);
create index telegram_updates_supplier_id_idx on telegram_updates (supplier_id);

-- One message to or from a Supplier, on whichever channel it went. `status` for ours: sent (Telegram took
-- it), prepared (no bound chat or no bot: the Owner sends it from WhatsApp with `link`), failed (Telegram
-- refused; `failure` says why). Theirs are `received`.
create table supplier_messages (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id),
  direction text not null check (direction in ('in', 'out')),
  channel text not null check (channel in ('telegram', 'whatsapp')),
  status text not null check (status in ('sent', 'prepared', 'failed', 'received')),
  body text check (length(body) <= 4096),
  at timestamptz not null,
  -- agent: Stockvia on its own; owner: the Owner typed it; supplier: theirs.
  sent_by text not null check (sent_by in ('agent', 'owner', 'supplier')),
  telegram_message_id text check (length(telegram_message_id) <= 32),
  update_id bigint unique references telegram_updates (update_id),
  link text check (length(link) <= 8192),
  failure text check (length(failure) <= 500),
  check ((direction = 'in') = (status = 'received')),
  check ((direction = 'in') = (sent_by = 'supplier')),
  check (direction = 'out' or update_id is not null),
  check (status <> 'prepared' or link is not null),
  check (status <> 'failed' or failure is not null)
);
create index supplier_messages_supplier_at_idx on supplier_messages (supplier_id, at);

-- A photo or document a Supplier sent. `content` is the file, downloaded when it came in; null when it
-- could not be kept (too large, or the download failed), and then `note` says why and the Owner opens it
-- in Telegram. `telegram_file_id` lets a later download try again.
create table supplier_message_files (
  id bigint generated always as identity primary key,
  message_id bigint not null references supplier_messages (id) on delete cascade,
  kind text not null check (kind in ('photo', 'document')),
  telegram_file_id text not null check (length(telegram_file_id) between 1 and 300),
  file_name text check (length(file_name) <= 255),
  mime_type text check (length(mime_type) <= 120),
  size_bytes bigint check (size_bytes >= 0),
  content bytea,
  note text check (length(note) <= 300),
  check (content is not null or note is not null)
);
create index supplier_message_files_message_id_idx on supplier_message_files (message_id);

grant select, insert, update on supplier_link_codes to rotipilot_owner;
grant select, insert, update, delete on supplier_chats to rotipilot_owner;
grant select, insert on telegram_updates, supplier_messages, supplier_message_files to rotipilot_owner;
