-- The agent negotiates and the Owner says Yes (ticket real-shop/06, ADR-0007, ADR-0012). For the items the
-- Owner sends to quote, the agent asks each Supplier who sells them (one request per Supplier, on Telegram
-- or prepared for WhatsApp), reads each reply into offers, and code decides: counter once within the
-- Owner's limits, propose a price within them for the Owner's Yes, or hold it with the reason. Only the
-- Owner's Yes orders. The stop switch pauses every automatic send.
--
-- Owner only (ADR-0006): these rows carry buying prices and limits. Staff get no grant at all.

-- The stop switch: "Automatic sending" on Manage → Suppliers. Off: nothing Stockvia would send on its own
-- reaches a port; the message waits in `paused_messages` until the Owner turns it back on.
alter table agent_settings add column auto_send boolean not null default true;
alter table agent_settings add column auto_send_changed_at timestamptz;

-- A message the agent would have sent while automatic sending was off. Released (sent through the port,
-- which keeps it in supplier_messages) when the switch goes back on; `message_id` is what it became.
create table paused_messages (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id),
  body text not null check (length(body) between 1 and 4096),
  at timestamptz not null,
  released_at timestamptz,
  message_id bigint references supplier_messages (id),
  check (message_id is null or released_at is not null)
);
create index paused_messages_supplier_id_idx on paused_messages (supplier_id);
create index paused_messages_message_id_idx on paused_messages (message_id);
create index paused_messages_waiting_idx on paused_messages (id) where released_at is null;

-- A Supplier on the stand-in (no Telegram) answers on WhatsApp; the Owner pastes that reply in. It is kept
-- as their message on WhatsApp, without a Telegram update id.
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'supplier_messages'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%update_id IS NOT NULL%'
  loop
    execute format('alter table supplier_messages drop constraint %I', c);
  end loop;
end $$;
alter table supplier_messages add constraint supplier_messages_in_has_source
  check (direction = 'out' or update_id is not null or channel = 'whatsapp');

-- One time the Owner sent items to quote: what was asked, needed by which day.
create table quote_rounds (
  id bigint generated always as identity primary key,
  opened_at timestamptz not null,
  need_by date not null
);

-- One Supplier's part of a round: the order being negotiated with them.
--   asked      the request went out, no reply read yet
--   countered  our counter-offer went out (at most one), waiting for their answer
--   proposed   every item within the Owner's limits: waiting for the Owner's Yes
--   held       something the agent will not decide (`hold_reason`): the Owner decides
--   ordered    the Owner said Yes; `order_id` is the purchase order
--   declined   the Owner said No
-- `read_through`: the newest of their messages already read (a reply is read once). `version` guards
-- two requests deciding the same order at once. `hold_values`: the numbers of a hold for the screen's words.
-- The order message after the Yes is `order_message_id` once it reached the port, or `order_paused_id`
-- while it waits for automatic sending.
create table round_suppliers (
  id bigint generated always as identity primary key,
  round_id bigint not null references quote_rounds (id) on delete cascade,
  supplier_id bigint not null references suppliers (id),
  status text not null check (status in ('asked', 'countered', 'proposed', 'held', 'ordered', 'declined')),
  hold_reason text check (length(hold_reason) <= 500),
  hold_values jsonb not null default '{}'::jsonb,
  read_through bigint not null default 0 check (read_through >= 0),
  version integer not null default 0 check (version >= 0),
  order_id bigint references purchase_orders (id) on delete set null,
  decided_at timestamptz,
  order_message_id bigint references supplier_messages (id),
  order_paused_id bigint references paused_messages (id),
  unique (round_id, supplier_id),
  check ((status = 'held') = (hold_reason is not null)),
  check (status <> 'ordered' or decided_at is not null)
);
create index round_suppliers_supplier_id_idx on round_suppliers (supplier_id);
create index round_suppliers_order_id_idx on round_suppliers (order_id);
create index round_suppliers_order_message_id_idx on round_suppliers (order_message_id);
create index round_suppliers_order_paused_id_idx on round_suppliers (order_paused_id);
-- A reply maps to one conversation: a Supplier is waited on in one round at a time.
create unique index round_suppliers_one_waiting on round_suppliers (supplier_id) where status in ('asked', 'countered');

-- One item in a Supplier's part: the Owner's limit when it was asked, what they offered first, our counter,
-- their latest offer, and where it stands (`hold_kind` says which rule held it, for the screens).
create table round_offers (
  id bigint generated always as identity primary key,
  round_supplier_id bigint not null references round_suppliers (id) on delete cascade,
  ingredient_id bigint not null references ingredients (id),
  quantity numeric(12,3) not null check (quantity > 0),
  -- The day this item is needed by (the shop's reorder: today + its Supplier's lead days).
  need_by date not null,
  max_unit_price numeric(12,2) not null check (max_unit_price > 0),
  first_offer numeric(12,2) check (first_offer > 0),
  counter_price numeric(12,2) check (counter_price > 0),
  offer numeric(12,2) check (offer > 0),
  arrives_on date,
  status text not null check (status in ('asked', 'countered', 'proposed', 'held')),
  hold_kind text check (hold_kind in ('unread', 'no_price', 'over_limit', 'over_first_offer', 'out_of_rounds', 'late', 'no_arrival', 'first_price', 'baseline', 'order_limit')),
  hold_reason text check (length(hold_reason) <= 500),
  hold_values jsonb not null default '{}'::jsonb,
  unique (round_supplier_id, ingredient_id),
  check ((status = 'held') = (hold_kind is not null and hold_reason is not null)),
  check (status <> 'countered' or counter_price is not null),
  check (status <> 'proposed' or (offer is not null and arrives_on is not null))
);
create index round_offers_ingredient_id_idx on round_offers (ingredient_id);

-- The agent's notes between the messages (screen 24): asked, read, countered, proposed, held, ordered,
-- declined. `detail` holds the numbers the screen words; append-only by grants.
create table round_notes (
  id bigint generated always as identity primary key,
  round_supplier_id bigint not null references round_suppliers (id) on delete cascade,
  at timestamptz not null,
  kind text not null check (kind in ('asked', 'read', 'countered', 'proposed', 'held', 'ordered', 'declined', 'entered')),
  detail jsonb not null default '{}'::jsonb
);
create index round_notes_round_supplier_id_idx on round_notes (round_supplier_id);

-- agent_settings: the Owner already selects and updates it (0018).
grant select, insert, update on paused_messages, quote_rounds, round_suppliers, round_offers to rotipilot_owner;
grant select, insert on round_notes to rotipilot_owner;
