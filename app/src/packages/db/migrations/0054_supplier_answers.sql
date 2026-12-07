-- Stockvia answers a Supplier's question on Telegram (supplier-answer, user 2026-12-08). `answered_through` is
-- the newest of their messages an answer was already decided for: a message is answered at most once, even when
-- two webhooks arrive together (the same claim as round_suppliers.read_through).
alter table supplier_chats add column answered_through bigint not null default 0;
alter table supplier_chats add constraint supplier_chats_answered_through_check check (answered_through >= 0);
-- Messages that came before this existed are history: they are never answered now.
update supplier_chats c
   set answered_through = coalesce((select max(m.id) from supplier_messages m where m.supplier_id = c.supplier_id and m.direction = 'in'), 0);
