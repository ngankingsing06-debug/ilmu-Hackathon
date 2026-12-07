-- Suppliers on Telegram only (user 2026-12-07, design pic/suppliers-telegram/, ADR-0012 updated).
-- A message to a Supplier who has not tapped their Telegram link is no longer prepared for WhatsApp: it waits
-- here until they tap (waits_for = 'link'), then goes out on Telegram. A message the stop switch holds waits
-- for the Owner's Send or Cancel as before (waits_for = 'switch', ADR-0014).
alter table paused_messages add column waits_for text not null default 'switch';
alter table paused_messages add constraint paused_messages_waits_for_check check (waits_for in ('switch', 'link'));
-- Who wrote it: the agent, or the Owner's own message to a Supplier who has not tapped yet.
alter table paused_messages add column sent_by text not null default 'agent';
alter table paused_messages add constraint paused_messages_sent_by_check check (sent_by in ('agent', 'owner'));
create index paused_messages_link_idx on paused_messages (supplier_id) where released_at is null and waits_for = 'link';
