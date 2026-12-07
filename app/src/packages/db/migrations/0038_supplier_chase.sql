-- The 12-hour reminder (spec holds: "no reply after 12 hours"; build review round 2): a Supplier who has not
-- answered our last message in a quote round for 12 hours gets one polite reminder from the agent, through the
-- Supplier chat (where the stop switch is checked), logged as a `chased` agent event and a note in the
-- conversation. `chased_at` keeps it to one reminder per Supplier per round, even when two runs overlap.
alter table round_suppliers add column chased_at timestamptz;

alter table round_notes drop constraint round_notes_kind_check;
alter table round_notes add constraint round_notes_kind_check check (kind in (
  'asked', 'read', 'countered', 'proposed', 'held', 'ordered', 'declined', 'entered', 'chased'
));

-- A price from a chat import that is only for a quantity and up ("RM 204 per ctn if 5 ctn and above"): kept as
-- history with those words, never the baseline (a smaller order costs more). Null: a price for any quantity.
alter table price_history add column tier text check (tier is null or length(tier) between 1 and 60);
