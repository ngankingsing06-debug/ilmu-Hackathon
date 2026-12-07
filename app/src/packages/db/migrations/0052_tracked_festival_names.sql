-- The festival's name on the Buy page's card in Chinese and Malay, as ILMU wrote it (the English one stays `name`).
-- A new migration, not an edit of 0051: local shops already ran 0051. A row saved before this shows the English
-- name until the next weekly run writes the others.
alter table tracked_festivals add column name_zh text, add column name_ms text;
update tracked_festivals set name_zh = name, name_ms = name;
alter table tracked_festivals
  alter column name_zh set not null,
  alter column name_ms set not null,
  add constraint tracked_festivals_name_zh_length check (length(name_zh) between 1 and 80),
  add constraint tracked_festivals_name_ms_length check (length(name_ms) between 1 and 80);
