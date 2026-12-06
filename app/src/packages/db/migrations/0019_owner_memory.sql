-- The Owner's working memory in the real shop (spec "Runtime and hosting", ticket real-shop/01): plan and
-- buy suggestions, edited message texts, sent and skipped marks, replies, prices, the POS format, quote
-- requests and choices. The demo keeps it in the process; a Vercel function instance comes and goes, so
-- the shop keeps it here, one JSON document per kind.
--
-- `version` makes every write a compare-and-set: a request writes only if the row is still the version
-- it read (screens/lib/owner-memory-store.ts), so two requests at once never silently overwrite each other.
-- Owner only: the documents hold prices and Supplier messages. Staff get no grant (ADR-0006).
create table owner_memory (
  kind text primary key check (kind ~ '^[a-z][a-z_]{0,39}$'),
  doc jsonb not null,
  version bigint not null check (version > 0),
  updated_at timestamptz not null default now()
);

grant select, insert, update on owner_memory to rotipilot_owner;
