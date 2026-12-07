-- A Supplier's Telegram username, from the Suppliers sheet (user 2026-12-08: some Suppliers are on Telegram and
-- the sheet had nowhere to say so). Kept without "@", as Telegram allows it: 5 to 32 letters, digits or "_",
-- starting with a letter. It only records where the Owner finds them to share the one-time link: a bot cannot
-- write to a username, so the chat is still bound by their tap (supplier_chats, migration 0023).
alter table suppliers add column telegram text;
alter table suppliers add constraint suppliers_telegram_check check (telegram ~ '^[A-Za-z][A-Za-z0-9_]{4,31}$');
