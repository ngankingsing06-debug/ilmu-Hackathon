-- The agent's work, recorded (spec "agent_events", ticket real-shop/04): every reply read, quote request
-- drafted, reply held for the Owner, order sent, the Owner's taps, and the minutes the Owner's pages were
-- in the foreground. The shift report, the burden account, the autonomy ladder and the audit trail are
-- queries over it. Events not recorded on the day cannot be rebuilt, so nothing here is derived later.
--
-- Append-only: the Owner may read and add, never change or remove (no update, delete or truncate grant).
-- Owner only (ADR-0006): reasons name Suppliers and prices. Staff get no grant at all.
create table agent_events (
  id bigint generated always as identity primary key,
  -- One database per shop today; the column keeps a shared database possible without a migration.
  shop text not null default 'main' check (shop ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  -- When it happened (the store's clock, injected in tests); recorded_at is when the row was written.
  at timestamptz not null,
  recorded_at timestamptz not null default now(),
  -- read, drafted, held, sent, countered, accepted, confirmed, corrected, chased, owner_tap, paid,
  -- booked, imported, foreground, seen, baseline… The list lives in packages/agent-events so a later
  -- ticket adds a kind without a migration; the check keeps it a plain word.
  kind text not null check (kind ~ '^[a-z][a-z_]{0,39}$'),
  -- Who: the agent (Stockvia, on its own) or the person whose request it was.
  actor text not null check (actor in ('agent', 'owner', 'staff')),
  actor_name text not null check (length(actor_name) between 1 and 80),
  -- How many of what ({"replies": 1}, {"lines": 312, "receipts": 41}, {"seconds": 42}).
  counts jsonb not null default '{}' check (jsonb_typeof(counts) = 'object'),
  reason text check (reason is null or length(reason) <= 500),
  -- What it was about ({"supplierId": 3, "ingredientId": 7, "negotiationId": 12, "orderId": 5, "page": "/owner"}).
  -- Ids, not foreign keys: a log row never blocks deleting a Supplier, and is never changed by one.
  subject jsonb not null default '{}' check (jsonb_typeof(subject) = 'object')
);

-- Every read is "this shop, between two times" (the shift report, the week's minutes).
create index agent_events_shop_at_idx on agent_events (shop, at);
-- "The latest baseline the Owner stated" without scanning the week's events.
create index agent_events_shop_kind_at_idx on agent_events (shop, kind, at);

grant select, insert on agent_events to rotipilot_owner;
