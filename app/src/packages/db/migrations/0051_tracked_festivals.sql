-- Festivals tracked from the public-holiday list (user 2026-12-07: "这些都不要 hard code ... 要用 ilmu 的 ai 去追踪日期
-- 然后去生成"; research result/research/2026-12-07-festival-date-sources.md). Rules: skills/backend (identity ids,
-- timestamptz, text + check for enums, every FK indexed, nothing granted to PUBLIC). Owner only (ADR-0006).
--
-- Once a week the night job reads Google's "Holidays in Malaysia" calendar, ILMU picks the festivals a baking shop
-- sells for and writes each card's words; code checks every date against the list (ILMU never makes a date up)
-- and saves them here. A date that moves (moon sighting) is saved with the date it moved from, for the Owner to see.

-- One weekly run: where the list came from, what was saved or why nothing was.
create table festival_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null,
  source text not null check (source in ('google-api', 'google-ics')),
  model text check (model is null or length(model) between 1 and 80),
  outcome text not null check (outcome in ('saved', 'refused')),
  reason text check (reason is null or length(reason) between 1 and 500),
  saved integer not null default 0 check (saved >= 0),
  constraint festival_runs_refused_says_why check (outcome = 'saved' or reason is not null)
);
create index festival_runs_ran_at_idx on festival_runs (ran_at desc);

-- One festival in one year, as the newest good run saw it.
create table tracked_festivals (
  -- A short code ("cny", "raya", "valentines"): the six the code knows keep their own codes.
  key text not null check (key ~ '^[a-z][a-z0-9-]{1,39}$'),
  year integer not null check (year between 2020 and 2100),
  name text not null check (length(name) between 1 and 80),
  day1 date not null,
  -- Home bakers buy in the weeks before day 1: the selling window is [day1 - 7 * selling_weeks, day1 - 1].
  selling_weeks integer not null check (selling_weeks between 1 and 8),
  icon text not null check (icon in ('tree', 'lantern', 'moon', 'lamp', 'heart', 'cake', 'gift', 'star', 'calendar')),
  blurb_en text not null check (length(blurb_en) between 1 and 160),
  blurb_zh text not null check (length(blurb_zh) between 1 and 160),
  blurb_ms text not null check (length(blurb_ms) between 1 and 160),
  -- The list says the date may still change (moon sighting).
  tentative boolean not null,
  -- The list's own event the date came from, or 'computed' (Mid-Autumn: from the lunar calendar in code).
  source_event text not null check (length(source_event) between 1 and 120),
  -- The date before the last run moved it; null when it never moved.
  moved_from date,
  -- The Owner's tick that a new or moved date is right; null until then.
  confirmed_at timestamptz,
  run_id bigint not null references festival_runs (id),
  updated_at timestamptz not null,
  primary key (key, year),
  constraint tracked_festivals_in_its_year check (extract(year from day1)::integer = year)
);
create index tracked_festivals_run_id_idx on tracked_festivals (run_id);
create index tracked_festivals_day1_idx on tracked_festivals (day1);

grant select, insert on festival_runs to rotipilot_owner;
grant select, insert, update on tracked_festivals to rotipilot_owner;
